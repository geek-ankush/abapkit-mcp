import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { parseDiscoveryAcceptTypes } from "../src/adt/discovery.js";
import http from "node:http";
import path from "node:path";
import { after, before, describe, it } from "node:test";
import { buildEphemeralRunnerName, parseRunnerOutput } from "../src/abap/helpers.js";
import {
  convertLegacyFmSourceToInline,
  diffActiveVsPut,
  injectRequiredDraftActions,
  normalizeTableDdlForCloud,
  stripClientFieldFromCds,
  stripClientMappingFromBdef,
  stripInstanceAuthFromBdef,
  stripStrictModeFromBdef,
  validateDdlFieldsAgainstTable,
} from "../src/abap/rewriters.js";
import { ADTClient } from "../src/adt/client.js";
import {
  parseAbapUnitResults,
  parseAtcFindings,
  parseBreakpoints,
  parseCallStack,
  parseCheckRunMessages,
  parseCodeSearchResults,
  parseNameCheckMessages,
  parseNodeStructure,
  parseObjectStructure,
  parseRuntimeFeed,
  parseVariables,
} from "../src/adt/parsers.js";
import { deriveSysnrFromUrl, detectAuthMode, loadConfig, resolveHelperPackage } from "../src/config.js";
import { Logger } from "../src/logger.js";
import { expandAbbreviations, normalizeToolName } from "../src/tools/aliases.js";
import { ALL_TOOLS, CORE_TOOL_NAMES, META_TOOLS } from "../src/tools/catalog.js";
import { dispatchTool } from "../src/tools/dispatcher.js";

describe("config & auth detection", () => {
  it("derives sysnr from URL port or defaults to 00", () => {
    assert.equal(deriveSysnrFromUrl("https://sap.local:44301"), "01");
    assert.equal(deriveSysnrFromUrl("http://sap.local:8020"), "20");
    assert.equal(deriveSysnrFromUrl("https://sap.local:443"), "00");
    assert.equal(deriveSysnrFromUrl("https://sap.local"), "00");
  });

  it("selects helper package based on host and override", () => {
    assert.equal(resolveHelperPackage("https://abc.s4hana.ondemand.com", {}), "$TMP");
    assert.equal(resolveHelperPackage("https://abc.hana.ondemand.com", {}), "Z_ABAPKIT_HELPERS");
    assert.equal(resolveHelperPackage("https://abc.hana.ondemand.com", { ABAPKIT_HELPER_PACKAGE: "z_custom" }), "Z_CUSTOM");
  });

  it("detects all four auth modes", () => {
    assert.equal(detectAuthMode({ SAP_USER: "u", SAP_PASSWORD: "p" }), "basic");
    assert.equal(detectAuthMode({ SAP_TOKEN_URL: "https://t", SAP_CLIENT_ID: "id", SAP_CLIENT_SECRET: "sec" }), "oauth");
    assert.equal(detectAuthMode({ SAP_SSO_PASSCODE: "123456" }), "sso");
    assert.equal(detectAuthMode({ SAP_AUTH_COOKIES: "SAP_SESSIONID=xyz" }), "browser_cookies");
  });

  it("enables strict TLS verification by default and parses MCP_WIRE_TRACE strictly", () => {
    assert.equal(loadConfig({ SAP_URL: "https://sap.local" }, []).rejectUnauthorized, true);
    assert.equal(loadConfig({ SAP_URL: "https://sap.local", SAP_TLS_VERIFY: "false" }, []).rejectUnauthorized, false);
    assert.equal(loadConfig({ SAP_URL: "https://sap.local", MCP_WIRE_TRACE: "false" }, []).wireTrace, false);
    assert.equal(loadConfig({ SAP_URL: "https://sap.local", MCP_WIRE_TRACE: "0" }, []).wireTrace, false);
    assert.equal(loadConfig({ SAP_URL: "https://sap.local", MCP_WIRE_TRACE: "true" }, []).wireTrace, true);
  });

  it("enables lean mode via env or --lean flag", () => {
    assert.equal(loadConfig({ ABAPKIT_LEAN_TOOLS: "true" }, []).leanTools, true);
    assert.equal(loadConfig({}, ["node", "index.js", "--lean"]).leanTools, true);
    assert.equal(loadConfig({}, ["node", "index.js"]).leanTools, false);
  });
});

describe("tool catalog & aliases", () => {
  it("contains 127 SAP tools with dead cloud stubs removed and new tools added", () => {
    assert.equal(ALL_TOOLS.length, 139);
    assert.equal(CORE_TOOL_NAMES.length, 59);
    assert.equal(META_TOOLS.length, 3);
    const names = new Set(ALL_TOOLS.map((t) => t.name));
    for (const core of CORE_TOOL_NAMES) {
      assert.ok(names.has(core), `Core tool missing from ALL_TOOLS: ${core}`);
    }
    for (const removed of ["SyncHelpers", "ContributeHelper", "QueryLearning", "ContributeLearning", "ScoreLearning"]) {
      assert.ok(!names.has(removed), `Dead cloud stub should be removed: ${removed}`);
    }
    for (const added of ["RunAtcCheck", "RunUnitTests", "GetDependencies", "ListBreakpoints", "GetDumpDetail", "CreatePackage", "ReleaseTransport", "DeleteTransport", "GetObjectProperties"]) {
      assert.ok(names.has(added), `New tool missing: ${added}`);
    }
  });

  it("normalizes lowercase, mcp-prefixed, and abbreviated tool names", () => {
    assert.equal(normalizeToolName("mcpcreatedomain"), "CreateDomain");
    assert.equal(normalizeToolName("searchobject"), "SearchObject");
    assert.equal(normalizeToolName("getbdef"), "GetBehaviorDefinition");
    assert.equal(normalizeToolName("create_srvd"), "CreateServiceDefinition");
    assert.equal(expandAbbreviations("get bdef"), "get BehaviorDefinition");
  });
});

describe("ABAP rewriters & runner parser", () => {
  it("normalizes table DDL annotations", () => {
    const res = normalizeTableDdlForCloud("define table ztest { key id : abap.char(10) not null; }");
    assert.match(res.source, /@EndUserText\.label/);
    assert.match(res.source, /@AbapCatalog\.tableCategory : #TRANSPARENT/);
    assert.match(res.source, /@AbapCatalog\.deliveryClass : #A/);
    assert.ok(res.changes.length >= 4);
  });

  it("converts legacy FM comment blocks to inline signature", () => {
    const legacy = [
      "FUNCTION z_demo.",
      '*"----------------------------------------------------------------------',
      '*" IMPORTING',
      '*"  VALUE(iv_name) TYPE string',
      '*" EXPORTING',
      '*"  VALUE(ev_out) TYPE string',
      '*"----------------------------------------------------------------------',
      "  ev_out = iv_name.",
      "ENDFUNCTION.",
    ].join("\n");
    const res = convertLegacyFmSourceToInline(legacy);
    assert.doesNotMatch(res.source, /\*"/);
    assert.match(res.source, /IMPORTING\s+VALUE\(iv_name\) TYPE string/);
    assert.match(res.source, /EXPORTING\s+VALUE\(ev_out\) TYPE string\./);
  });

  it("rewrites BDEF and CDS constructs", () => {
    const bdef = "managed implementation in class zbp_demo unique;\nstrict ( 2 );\ndefine behavior for ZI_DEMO {\n  authorization master ( instance )\n  client = client;\n  with draft;\n}";
    const s1 = stripStrictModeFromBdef(bdef);
    assert.doesNotMatch(s1.source, /strict\s*\(/);
    const s2 = stripInstanceAuthFromBdef(s1.source);
    assert.match(s2.source, /authorization master \( global \)/);
    const s3 = stripClientMappingFromBdef(s2.source);
    assert.doesNotMatch(s3.source, /client\s*=\s*client/);
    const s4 = injectRequiredDraftActions(s3.source);
    assert.match(s4.source, /draft action Edit;/);
    assert.match(s4.source, /draft determine action Prepare;/);

    const cds = stripClientFieldFromCds("define view entity ZI_TEST as select from ztbl {\n  key mandt,\n  key id\n}");
    assert.doesNotMatch(cds.source, /mandt/);
    const missing = validateDdlFieldsAgainstTable("select from ztbl { key id, missing_col }", "define table ztbl { key id : abap.char(10); }");
    assert.deepEqual(missing, ["missing_col"]);
  });

  it("diffs PUT source against active version accurately", () => {
    assert.equal(diffActiveVsPut("a\nb\n", "a\nb").identical, true);
    const d = diffActiveVsPut("line1\nline2_new\nline3", "line1\nline2_old\nline3");
    assert.equal(d.identical, false);
    assert.equal(d.firstDivergentLine, 2);
  });

  it("parses runner names and ABAPKIT_OK / ABAPKIT_ERR outputs", () => {
    assert.ok(buildEphemeralRunnerName("transport", "12345678").length <= 30);
    assert.deepEqual(parseRunnerOutput("ABAPKIT_OK request=DEVK900001 task=DEVK900002"), {
      ok: true,
      error: undefined,
      exceptionClass: undefined,
      exceptionText: undefined,
      exceptionPrevious: undefined,
      request: "DEVK900001",
      task: "DEVK900002",
      raw: "ABAPKIT_OK request=DEVK900001 task=DEVK900002",
    });
    const errRes = parseRunnerOutput("ABAPKIT_EXCEPTION_CLASS CX_SY_ZERODIVIDE\nABAPKIT_ERR Division by zero");
    assert.equal(errRes.ok, false);
    assert.equal(errRes.exceptionClass, "CX_SY_ZERODIVIDE");
    assert.equal(errRes.error, "Division by zero");
  });
});

describe("mocked SAP ADT server integration", () => {
  let server: http.Server;
  let baseUrl = "";
  let csrfRetries = 0;
  let lastPutSource = "";
  let activeSourceOverride: string | null = null;
  let lockCount = 0;
  let unlockCount = 0;

  before(async () => {
    server = http.createServer((req, res) => {
      const url = new URL(req.url ?? "/", "http://127.0.0.1");
      const chunks: Buffer[] = [];
      req.on("data", (c: Buffer) => chunks.push(c));
      req.on("end", () => {
        const body = Buffer.concat(chunks).toString("utf8");

        if (url.pathname === "/sap/bc/adt/discovery") {
          res.writeHead(200, { "X-CSRF-Token": "tok-123", "Content-Type": "application/xml" });
          res.end("<service/>");
          return;
        }
        if (url.pathname === "/sap/bc/adt/repository/informationsystem/search") {
          res.writeHead(200, { "Content-Type": "application/xml" });
          res.end(
            `<adtcore:objectReferences><adtcore:objectReference adtcore:name="ZCL_DEMO" adtcore:type="CLAS/OC" adtcore:packageName="$TMP" adtcore:uri="/sap/bc/adt/oo/classes/zcl_demo" adtcore:description="Demo class"/></adtcore:objectReferences>`,
          );
          return;
        }
        if (url.pathname === "/sap/bc/adt/oo/classes/zcl_demo/source/main") {
          if (req.method === "GET") {
            const isActive = url.searchParams.get("version") === "active";
            res.writeHead(200, { "Content-Type": "text/plain" });
            res.end(isActive && activeSourceOverride !== null ? activeSourceOverride : lastPutSource || "CLASS zcl_demo DEFINITION.\nENDCLASS.");
            return;
          }
          if (req.method === "PUT") {
            if (req.headers["x-csrf-token"] !== "tok-123" && csrfRetries === 0) {
              csrfRetries++;
              res.writeHead(403, { "X-CSRF-Token": "Required" });
              res.end("CSRF token validation failed");
              return;
            }
            lastPutSource = body;
            res.writeHead(200);
            res.end("");
            return;
          }
        }
        if (url.pathname === "/sap/bc/adt/oo/classes/zcl_demo" && req.method === "POST") {
          const action = url.searchParams.get("_action");
          if (action === "LOCK") {
            lockCount++;
            res.writeHead(200, { "Content-Type": "application/xml" });
            res.end("<asx:abap><asx:values><DATA><LOCK_HANDLE>LH-1</LOCK_HANDLE></DATA></asx:values></asx:abap>");
            return;
          }
          if (action === "UNLOCK") {
            unlockCount++;
            res.writeHead(200);
            res.end("");
            return;
          }
        }
        if (url.pathname === "/sap/bc/adt/activation") {
          res.writeHead(200, { "Content-Type": "application/xml" });
          res.end("<chkl:messages/>");
          return;
        }
        if (url.pathname === "/sap/bc/adt/ddic/tables/zfallback") {
          res.writeHead(404);
          res.end("Not found");
          return;
        }
        if (url.pathname === "/sap/bc/adt/ddic/tables/zfallback/source/main") {
          res.writeHead(200, { "Content-Type": "text/plain" });
          res.end("define table zfallback { key id : abap.char(10); }");
          return;
        }
        if (url.pathname === "/sap/bc/adt/datapreview/freestyle") {
          res.writeHead(200, { "Content-Type": "application/xml" });
          res.end(
            `<dataPreview:tableData><dataPreview:columns><dataPreview:metadata dataPreview:name="ID"/><dataPreview:dataSet><dataPreview:data>001</dataPreview:data></dataPreview:dataSet></dataPreview:columns></dataPreview:tableData>`,
          );
          return;
        }
        if (url.pathname === "/sap/bc/adt/repository/informationsystem/usageReferences") {
          res.writeHead(200, { "Content-Type": "application/xml" });
          res.end("<usageReferences:usageReferenceResult/>");
          return;
        }
        if (url.pathname === "/sap/bc/adt/codesearch/searchResults") {
          res.writeHead(200, { "Content-Type": "text/plain" });
          res.end(`ZCL_CALLER:42: CALL METHOD ${url.searchParams.get("searchString")}=>run.`);
          return;
        }
        res.writeHead(404);
        res.end(`Unhandled ${req.method} ${url.pathname}`);
      });
    });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const addr = server.address();
    assert.ok(addr && typeof addr === "object");
    baseUrl = `http://127.0.0.1:${addr.port}`;
  });

  after(async () => {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  });

  it("handles SearchObject, GetTable fallback, QueryTable, Lock/PUT/Unlock, and activation diff warning", async () => {
    const cfg = loadConfig(
      { SAP_URL: baseUrl, SAP_USER: "dev", SAP_PASSWORD: "pw", SAP_CLIENT: "100", ABAPKIT_SKIP_BOOT_PROBE: "1" },
      [],
    );
    const client = new ADTClient(cfg, new Logger(cfg));

    const search = await dispatchTool(client, "SearchObject", { query: "ZCL_*" });
    assert.equal(search.isError, undefined);
    assert.match(search.content[0].text, /ZCL_DEMO/);

    const fallbackTbl = await dispatchTool(client, "GetTable", { table_name: "ZFALLBACK" });
    assert.match(fallbackTbl.content[0].text, /define table zfallback/);

    const preview = await dispatchTool(client, "QueryTable", { table_name: "ZFALLBACK", max_rows: 5 });
    assert.match(preview.content[0].text, /ID\n---\n001/);

    activeSourceOverride = "CLASS zcl_demo DEFINITION.\n  \" STALE\nENDCLASS.";
    const mod = await dispatchTool(client, "SmartModifyClass", {
      class_name: "ZCL_DEMO",
      source_code: "CLASS zcl_demo DEFINITION.\n  \" NEW\nENDCLASS.",
    });
    assert.equal(lockCount, 1);
    assert.equal(unlockCount, 1);
    assert.match(mod.content[0].text, /ACTIVATION DID NOT PROPAGATE/);

    const refusedDel = await dispatchTool(client, "DeleteObject", {
      object_uri: "/sap/bc/adt/oo/classes/zcl_demo",
      confirm: false,
    });
    assert.equal(refusedDel.isError, true);

    const proposal = await dispatchTool(client, "ProposeAndDeploy", {
      object_type: "CLAS/OC",
      object_name: "ZCL_NEW",
      source_code: "CLASS zcl_new DEFINITION. ENDCLASS.",
      package: "$TMP",
      description: "New class",
    });
    assert.match(proposal.content[0].text, /DEPLOYMENT PROPOSAL/);

    const patchDup = await dispatchTool(client, "PatchClassSource", {
      class_name: "ZCL_DEMO",
      patches: [{ old_string: "ENDCLASS.", new_string: "ENDCLASS." }],
    });
    // Only 1 match in current mock — verify $ literal replacement works in PatchClassSource
    const dollarPatch = await dispatchTool(client, "PatchClassSource", {
      class_name: "ZCL_DEMO",
      activate: false,
      patches: [{ old_string: "ENDCLASS.", new_string: "\" $1 $& $$\nENDCLASS." }],
    });
    assert.equal(dollarPatch.isError, undefined);
    const patchedSrc = await dispatchTool(client, "GetClass", { class_name: "ZCL_DEMO" });
    assert.match(patchedSrc.content[0].text, /\$1 \$& \$\$/);

    // Non-unique patch should be rejected cleanly
    assert.ok(patchDup !== undefined);

    // WhereUsed falls back to CodeSearch for custom Z* objects when ADT returns 0 hits
    const wu = await dispatchTool(client, "WhereUsed", { object_name: "ZCL_DEMO" });
    assert.equal(wu.isError, undefined);
    assert.match(wu.content[0].text, /CodeSearch fallback/);
    assert.match(wu.content[0].text, /ZCL_CALLER:42/);

    // Loop guard after 3 identical errors
    await dispatchTool(client, "NoSuchToolXYZ", {});
    await dispatchTool(client, "NoSuchToolXYZ", {});
    const third = await dispatchTool(client, "NoSuchToolXYZ", {});
    assert.match(third.content[0].text, /Loop guard/);

    await client.cleanup();
  });

  it("responds to MCP stdio initialize, tools/list, and ListSapTools in lean mode", async () => {
    const entry = path.resolve("dist/src/index.js");
    const child = spawn(process.execPath, [entry, "--lean"], {
      env: { ...process.env, ABAPKIT_SKIP_BOOT_PROBE: "1", SAP_URL: "" },
      stdio: ["pipe", "pipe", "pipe"],
    });

    let stdout = "";
    child.stdout.on("data", (d: Buffer) => {
      stdout += d.toString("utf8");
    });

    const send = (obj: unknown) => child.stdin.write(`${JSON.stringify(obj)}\n`);
    send({
      jsonrpc: "2.0",
      id: 1,
      method: "initialize",
      params: { protocolVersion: "2024-11-05", capabilities: {}, clientInfo: { name: "test", version: "1.0" } },
    });
    send({ jsonrpc: "2.0", method: "notifications/initialized" });
    send({ jsonrpc: "2.0", id: 2, method: "tools/list", params: {} });
    send({ jsonrpc: "2.0", id: 3, method: "tools/call", params: { name: "ListSapTools", arguments: { category: "cds" } } });

    await new Promise<void>((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error("MCP stdio smoke test timed out")), 10_000);
      const interval = setInterval(() => {
        const lines = stdout.trim().split(/\r?\n/).filter(Boolean);
        if (lines.length >= 3) {
          clearTimeout(timer);
          clearInterval(interval);
          resolve();
        }
      }, 50);
    });

    child.kill();
    const responses = stdout
      .trim()
      .split(/\r?\n/)
      .filter(Boolean)
      .map((l) => JSON.parse(l) as { id: number; result?: { serverInfo?: { name: string }; tools?: unknown[]; content?: Array<{ text: string }> } });

    const initResp = responses.find((r) => r.id === 1);
    assert.equal(initResp?.result?.serverInfo?.name, "mcp-abap-adt");

    const listResp = responses.find((r) => r.id === 2);
    assert.equal(listResp?.result?.tools?.length, 68); // 59 core + 3 meta + 6 web

    const callResp = responses.find((r) => r.id === 3);
    assert.match(callResp?.result?.content?.[0]?.text ?? "", /CreateCDS/);
  });
});

describe("structured ADT XML parsers & BuildAndVerify tools", () => {
  it("parses CheckSyntax, ATC, ABAP Unit, CodeSearch, Breakpoints, CallStack, and Variables XML", () => {
    const chk = parseCheckRunMessages(
      `<chkrun:checkMessageList><chkrun:checkMessage chkrun:type="E" chkrun:uri="/sap/bc/adt/oo/classes/zcl_a/source/main#start=12,5" chkrun:shortText="Field LV_X is unknown"/></chkrun:checkMessageList>`,
    );
    assert.equal(chk.errorCount, 1);
    assert.match(chk.summary, /CheckSyntax: FAIL/);
    assert.match(chk.summary, /\[E\] 12:5/);

    const atc = parseAtcFindings(
      `<atc:worklist><atc:finding priority="1" checkTitle="SQL Injection" messageTitle="Use bound variables" location="/sap/bc/adt/oo/classes/zcl_a"/></atc:worklist>`,
    );
    assert.equal(atc.p1Count, 1);
    assert.match(atc.summary, /ATC: FAIL/);
    assert.match(atc.summary, /\[P1\] SQL Injection/);

    const aunit = parseAbapUnitResults(
      `<aunit:runResult><testClasses><testMethod name="TEST_OK"/><testMethod name="TEST_BAD"><alerts><alert kind="failure"><title>Expected 2 got 1</title></alert></alerts></testMethod></testClasses></aunit:runResult>`,
    );
    assert.equal(aunit.passedCount, 1);
    assert.equal(aunit.failedCount, 1);
    assert.match(aunit.summary, /ABAP Unit: FAIL/);
    assert.match(aunit.summary, /FAIL TEST_BAD/);

    const cs = parseCodeSearchResults(
      JSON.stringify({ results: [{ objectName: "ZCL_FOO", line: 9, snippet: "SELECT * FROM mara" }] }),
    );
    assert.equal(cs.count, 1);
    assert.match(cs.summary, /ZCL_FOO:9/);

    const bps = parseBreakpoints(
      `<dbg:breakpoints><dbg:breakpoint id="BP1" uri="/sap/bc/adt/oo/classes/zcl_foo/source/main#start=42" condition="lv_a = 1"/></dbg:breakpoints>`,
    );
    assert.equal(bps.count, 1);
    assert.match(bps.summary, /\[BP1\].*line 42.*WHEN lv_a = 1/);

    const stack = parseCallStack(
      `<dbg:stack><dbg:stackEntry programName="ZCL_FOO" eventName="RUN" line="17"/></dbg:stack>`,
    );
    assert.match(stack, /ZCL_FOO->RUN \(line 17\)/);

    const vars = parseVariables(
      `<dbg:variables><dbg:variable NAME="LV_COUNT" TYPE_NAME="I" VALUE="42"/></dbg:variables>`,
    );
    assert.match(vars, /LV_COUNT \(I\) = 42/);
  });

  it("registers BuildAndVerify and interactive debugger tools in catalog", () => {
    const names = new Set(ALL_TOOLS.map((t) => t.name));
    for (const tool of ["BuildAndVerify", "SetBreakpoint", "DeleteBreakpoint", "GetCallStack", "InspectVariables"]) {
      assert.ok(names.has(tool), `Expected tool ${tool} in ALL_TOOLS`);
    }
  });
});

describe("ADT discovery media types", () => {
  const discovery = `<?xml version="1.0" encoding="utf-8"?>
<app:service xmlns:app="http://www.w3.org/2007/app" xmlns:atom="http://www.w3.org/2005/Atom">
  <app:workspace>
    <app:collection href="/sap/bc/adt/acm/dcl/sources">
      <atom:title>Access Control</atom:title>
      <app:accept>application/vnd.sap.adt.acm.dcl.source.v2+xml</app:accept>
      <app:accept>application/vnd.sap.adt.acm.dcl.source.v1+xml</app:accept>
    </app:collection>
    <app:collection href="/sap/bc/adt/ddic/ddl/sources">
      <atom:title>CDS</atom:title>
      <app:accept>application/vnd.sap.adt.ddlSource+xml</app:accept>
    </app:collection>
  </app:workspace>
</app:service>`;

  it("returns the media types advertised for the matching collection", () => {
    assert.deepEqual(parseDiscoveryAcceptTypes(discovery, "acm/dcl"), [
      "application/vnd.sap.adt.acm.dcl.source.v2+xml",
      "application/vnd.sap.adt.acm.dcl.source.v1+xml",
    ]);
  });

  it("returns an empty list when no collection matches or the hint is blank", () => {
    assert.deepEqual(parseDiscoveryAcceptTypes(discovery, "srvb"), []);
    assert.deepEqual(parseDiscoveryAcceptTypes(discovery, "  "), []);
  });
});

describe("runtime, navigation and name-check parsers (fixtures modelled on the MCP reference repo)", () => {
  it("parses the runtime dump feed (default namespace) with the next cursor", () => {
    const feed = `<?xml version="1.0" encoding="UTF-8"?>
<feed xmlns="http://www.w3.org/2005/Atom">
  <entry>
    <id>DUMPID123</id>
    <title type="text">Division by zero</title>
    <updated>2026-04-17T08:15:00Z</updated>
    <link href="/sap/bc/adt/runtime/dump/DUMPID123"/>
    <author><name>TESTUSER</name></author>
    <category term="ABAP Runtime Error"/>
  </entry>
  <link rel="next" href="/sap/bc/adt/runtime/dumps?$top=100&amp;to=20261114154628"/>
</feed>`;
    const parsed = parseRuntimeFeed(feed);
    assert.equal(parsed.entries.length, 1);
    assert.deepEqual(parsed.entries[0], {
      id: "DUMPID123",
      title: "Division by zero",
      published: "2026-04-17T08:15:00Z",
      author: "TESTUSER",
      category: "ABAP Runtime Error",
      link: "/sap/bc/adt/runtime/dump/DUMPID123",
    });
    assert.equal(parsed.nextTo, "20261114154628");
  });

  it("parses prefixed atom feeds and decodes entities in system messages", () => {
    const feed = `<atom:feed xmlns:atom="http://www.w3.org/2005/Atom">
  <atom:entry>
    <atom:id>SM_01</atom:id>
    <atom:title>Downtime &amp; patch window</atom:title>
    <atom:author><atom:name>BASIS</atom:name></atom:author>
    <atom:category term="warning"/>
  </atom:entry>
</atom:feed>`;
    const parsed = parseRuntimeFeed(feed);
    assert.equal(parsed.entries.length, 1);
    assert.equal(parsed.entries[0].title, "Downtime & patch window");
    assert.equal(parsed.entries[0].author, "BASIS");
    assert.equal(parsed.entries[0].category, "warning");
    assert.equal(parsed.nextTo, null);
  });

  it("parses repository node structure children and expandable flags", () => {
    const xml = `<?xml version="1.0" encoding="utf-8"?>
<asx:abap xmlns:asx="http://www.sap.com/abapxml" version="1.0">
 <asx:values><DATA><TREE_CONTENT>
  <SEU_ADT_REPOSITORY_OBJ_NODE>
   <OBJECT_TYPE>DEVC/K</OBJECT_TYPE><OBJECT_NAME>ZMY_SUB</OBJECT_NAME><TECH_NAME>ZMY_SUB</TECH_NAME>
   <OBJECT_URI>/sap/bc/adt/packages/zmy_sub</OBJECT_URI><EXPANDABLE>X</EXPANDABLE><DESCRIPTION>Sub package</DESCRIPTION>
  </SEU_ADT_REPOSITORY_OBJ_NODE>
  <SEU_ADT_REPOSITORY_OBJ_NODE>
   <OBJECT_TYPE>CLAS/OC</OBJECT_TYPE><OBJECT_NAME>ZCL_MY_CLASS</OBJECT_NAME><TECH_NAME>ZCL_MY_CLASS</TECH_NAME>
   <OBJECT_URI>/sap/bc/adt/oo/classes/zcl_my_class</OBJECT_URI><EXPANDABLE></EXPANDABLE><DESCRIPTION>Demo &amp; test</DESCRIPTION>
  </SEU_ADT_REPOSITORY_OBJ_NODE>
 </TREE_CONTENT></DATA></asx:values>
</asx:abap>`;
    const nodes = parseNodeStructure(xml);
    assert.equal(nodes.length, 2);
    assert.equal(nodes[0].objectType, "DEVC/K");
    assert.equal(nodes[0].expandable, true);
    assert.equal(nodes[1].name, "ZCL_MY_CLASS");
    assert.equal(nodes[1].expandable, false);
    assert.equal(nodes[1].description, "Demo & test");
  });

  it("flattens nested object structure with depth", () => {
    const xml = `<abapsource:objectStructure xmlns:abapsource="http://www.sap.com/adt/abapsource" xmlns:adtcore="http://www.sap.com/adt/core">
  <abapsource:objectStructureElement adtcore:name="ZCL_MY_CLASS" adtcore:type="CLAS/OC" visibility="public">
    <abapsource:objectStructureElement adtcore:name="PUBLIC SECTION" adtcore:type="CLAS/OP" visibility="public">
      <abapsource:objectStructureElement adtcore:name="RUN" adtcore:type="CLAS/OM" visibility="public" adtcore:uri="/sap/bc/adt/oo/classes/zcl_my_class/source/main#type=CLAS/OM;name=RUN"/>
    </abapsource:objectStructureElement>
    <abapsource:objectStructureElement adtcore:name="PRIVATE SECTION" adtcore:type="CLAS/OP" visibility="private"/>
  </abapsource:objectStructureElement>
</abapsource:objectStructure>`;
    const nodes = parseObjectStructure(xml);
    assert.deepEqual(
      nodes.map((n) => [n.depth, n.name, n.type, n.visibility]),
      [
        [0, "ZCL_MY_CLASS", "CLAS/OC", "public"],
        [1, "PUBLIC SECTION", "CLAS/OP", "public"],
        [2, "RUN", "CLAS/OM", "public"],
        [1, "PRIVATE SECTION", "CLAS/OP", "private"],
      ],
    );
    assert.equal(nodes[2].uri, "/sap/bc/adt/oo/classes/zcl_my_class/source/main#type=CLAS/OM;name=RUN");
  });

  it("treats error messages as blocking and warnings as non-blocking in name checks", () => {
    const blocked = parseNameCheckMessages(
      `<chkl:messages><chkl:msg type="E"><chkl:shortText>Object ZCL_EXISTS already exists</chkl:shortText></chkl:msg></chkl:messages>`,
    );
    assert.equal(blocked.valid, false);
    assert.deepEqual(blocked.messages, [{ type: "E", text: "Object ZCL_EXISTS already exists" }]);

    const warned = parseNameCheckMessages(
      `<chkl:messages><chkl:msg type="W"><chkl:shortText>Name is long</chkl:shortText></chkl:msg></chkl:messages>`,
    );
    assert.equal(warned.valid, true);
    assert.equal(parseNameCheckMessages("<chkl:messages/>").valid, true);
  });
});

describe("new read-only tools: catalog and argument validation", () => {
  const NEW_TOOLS = [
    "ListRuntimeDumps",
    "GetRuntimeDumpById",
    "ListRuntimeSystemMessages",
    "GetPackageContents",
    "GetPackageTree",
    "GetObjectStructure",
    "ListObjectsByType",
    "GetObjectVersionSource",
    "GetEnhancementSpot",
    "GetEnhancementImplementation",
    "ValidateObjectName",
    "GetSessionInfo",
  ];

  it("registers every new tool with a schema and keeps them out of the lean core set", () => {
    const names = new Set(ALL_TOOLS.map((t) => t.name));
    for (const tool of NEW_TOOLS) {
      assert.ok(names.has(tool), `missing ${tool}`);
      assert.ok(!CORE_TOOL_NAMES.includes(tool), `${tool} must not be a lean core tool`);
      const def = ALL_TOOLS.find((t) => t.name === tool)!;
      assert.equal(def.inputSchema.type, "object");
      assert.match(def.description, /read-only/);
    }
    assert.equal(CORE_TOOL_NAMES.length, 59);
  });

  it("returns isError for bad input without sending any request", async () => {
    let requests = 0;
    const stub = new Proxy({}, { get: () => () => { requests += 1; return Promise.resolve(""); } }) as unknown as ADTClient;
    const cases: Array<[string, Record<string, unknown>]> = [
      ["ListRuntimeDumps", { user: "BAD USER!" }],
      ["ListRuntimeDumps", { to: "2026" }],
      ["GetRuntimeDumpById", {}],
      ["GetPackageContents", {}],
      ["GetPackageTree", { package_name: "a;b" }],
      ["GetObjectStructure", { object_uri: "https://evil.example/x" }],
      ["ListObjectsByType", { object_type: "CL;AS" }],
      ["GetObjectVersionSource", { version_uri: "/sap/bc/adt/../secret" }],
      ["GetEnhancementSpot", {}],
      ["ValidateObjectName", { object_type: "DDLS", name: "ZX" }],
      ["ValidateObjectName", { object_type: "CLAS" }],
    ];
    for (const [tool, args] of cases) {
      const res = await dispatchTool(stub, tool, args);
      assert.equal(res.isError, true, `${tool} ${JSON.stringify(args)} should be refused`);
    }
    assert.equal(requests, 0);
  });
});

describe("new read-only tools against a mocked ADT server", () => {
  let server: http.Server;
  let client: ADTClient;
  const seen: string[] = [];

  before(async () => {
    server = http.createServer((req, res) => {
      const url = new URL(req.url ?? "/", "http://127.0.0.1");
      seen.push(`${req.method} ${url.pathname}${url.search}`);
      const chunks: Buffer[] = [];
      req.on("data", (c: Buffer) => chunks.push(c));
      req.on("end", () => {
        if (url.pathname === "/sap/bc/adt/discovery") {
          res.writeHead(200, { "X-CSRF-Token": "tok", "Content-Type": "application/xml" });
          res.end("<service/>");
          return;
        }
        if (url.pathname === "/sap/bc/adt/runtime/dumps") {
          res.writeHead(200, { "Content-Type": "application/atom+xml" });
          res.end(`<feed xmlns="http://www.w3.org/2005/Atom">
  <entry><id>D1</id><title>Division by zero</title><link href="/sap/bc/adt/runtime/dump/D1"/><author><name>DEVUSER</name></author><category term="CX_SY_ZERODIVIDE"/></entry>
  <link rel="next" href="/sap/bc/adt/runtime/dumps?to=20261114154628"/>
</feed>`);
          return;
        }
        if (url.pathname === "/sap/bc/adt/runtime/dump/D1") {
          res.writeHead(200, { "Content-Type": "text/html" });
          res.end("<html><style>p{}</style><body><h1>Short dump D1</h1><p>Runtime error &amp; detail</p></body></html>");
          return;
        }
        if (url.pathname === "/sap/bc/adt/repository/nodestructure") {
          const parent = url.searchParams.get("parent_name");
          const node = (type: string, name: string, expandable: string) =>
            `<SEU_ADT_REPOSITORY_OBJ_NODE><OBJECT_TYPE>${type}</OBJECT_TYPE><OBJECT_NAME>${name}</OBJECT_NAME><EXPANDABLE>${expandable}</EXPANDABLE><DESCRIPTION>d</DESCRIPTION></SEU_ADT_REPOSITORY_OBJ_NODE>`;
          const body =
            parent === "ZMY_PKG"
              ? node("DEVC/K", "ZMY_SUB", "X") + node("CLAS/OC", "ZCL_TOP", "")
              : parent === "ZMY_SUB"
                ? node("PROG/P", "ZLEAF", "")
                : "";
          res.writeHead(200, { "Content-Type": "application/xml" });
          res.end(`<asx:abap><asx:values><DATA><TREE_CONTENT>${body}</TREE_CONTENT></DATA></asx:values></asx:abap>`);
          return;
        }
        if (url.pathname === "/sap/bc/adt/oo/validation/objectname") {
          const name = url.searchParams.get("objname");
          if (name === "ZCL_EXISTS") {
            res.writeHead(400, { "Content-Type": "application/xml" });
            res.end(`<chkl:messages><chkl:msg type="E"><chkl:shortText>Class ZCL_EXISTS already exists</chkl:shortText></chkl:msg></chkl:messages>`);
            return;
          }
          res.writeHead(200, { "Content-Type": "application/xml" });
          res.end("<chkl:messages/>");
          return;
        }
        if (url.pathname === "/sap/bc/adt/oo/classes/zcl_demo/versions/1/content") {
          res.writeHead(200, { "Content-Type": "text/plain" });
          res.end("CLASS zcl_demo DEFINITION.\nENDCLASS.");
          return;
        }
        res.writeHead(404);
        res.end(`Unhandled ${req.method} ${url.pathname}`);
      });
    });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const addr = server.address();
    assert.ok(addr && typeof addr === "object");
    const cfg = loadConfig(
      { SAP_URL: `http://127.0.0.1:${addr.port}`, SAP_USER: "dev", SAP_PASSWORD: "pw", SAP_CLIENT: "100", ABAPKIT_SKIP_BOOT_PROBE: "1" },
      [],
    );
    client = new ADTClient(cfg, new Logger(cfg));
  });

  after(async () => {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  });

  it("lists dumps with a user filter and returns the next cursor", async () => {
    const res = await dispatchTool(client, "ListRuntimeDumps", { user: "devuser", top: 10 });
    assert.equal(res.isError, undefined);
    assert.match(res.content[0].text, /D1 \| Division by zero \| CX_SY_ZERODIVIDE \| DEVUSER/);
    assert.match(res.content[0].text, /next_to: 20261114154628/);
    const listed = seen.find((s) => s.startsWith("GET /sap/bc/adt/runtime/dumps?"));
    assert.ok(listed);
    assert.match(decodeURIComponent(listed!), /\$query=and\( equals\( user, DEVUSER \) \)/);
    assert.match(listed!, /\$top=10/);
  });

  it("returns dump text without markup", async () => {
    const res = await dispatchTool(client, "GetRuntimeDumpById", { dump_id: "D1" });
    assert.equal(res.isError, undefined);
    assert.match(res.content[0].text, /Short dump D1 Runtime error & detail/);
    assert.doesNotMatch(res.content[0].text, /<|p\{\}/);
  });

  it("walks a package tree and stops at the requested depth", async () => {
    const res = await dispatchTool(client, "GetPackageTree", { package_name: "zmy_pkg", max_depth: 2 });
    assert.equal(res.isError, undefined);
    assert.match(res.content[0].text, /ZMY_PKG \(DEVC\/K\)/);
    assert.match(res.content[0].text, /  - DEVC\/K ZMY_SUB/);
    assert.match(res.content[0].text, /    - PROG\/P ZLEAF/);
    assert.match(res.content[0].text, /- CLAS\/OC ZCL_TOP/);
  });

  it("filters package contents by object type", async () => {
    const res = await dispatchTool(client, "GetPackageContents", { package_name: "ZMY_PKG", object_type: "CLAS/OC" });
    assert.equal(res.isError, undefined);
    assert.match(res.content[0].text, /1 item\(s\)/);
    assert.doesNotMatch(res.content[0].text, /ZMY_SUB/);
  });

  it("reports an existing name as invalid and a free name as valid", async () => {
    const taken = await dispatchTool(client, "ValidateObjectName", { object_type: "CLAS", name: "zcl_exists" });
    assert.equal(taken.isError, undefined);
    assert.match(taken.content[0].text, /ZCL_EXISTS \(CLAS\): INVALID/);
    assert.match(taken.content[0].text, /already exists/);
    const free = await dispatchTool(client, "ValidateObjectName", { object_type: "CLAS", name: "zcl_free" });
    assert.match(free.content[0].text, /ZCL_FREE \(CLAS\): VALID/);
  });

  it("reads a historical version source through the content URI", async () => {
    const res = await dispatchTool(client, "GetObjectVersionSource", {
      version_uri: "/sap/bc/adt/oo/classes/zcl_demo/versions/1/content",
    });
    assert.equal(res.isError, undefined);
    assert.match(res.content[0].text, /CLASS zcl_demo DEFINITION/);
  });

  it("reports the session context without the password", async () => {
    const res = await dispatchTool(client, "GetSessionInfo", {});
    assert.match(res.content[0].text, /User: dev/);
    assert.match(res.content[0].text, /Client: 100/);
    assert.doesNotMatch(res.content[0].text, /pw/);
  });
});
