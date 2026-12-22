import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { WEB_TOOLS, WEB_TOOL_NAMES, dispatchWebTool } from "../src/web/tools.js";
import { assertAllowedUrl, isAllowedHost } from "../src/web/http.js";
import { htmlToMarkdown, truncateText, decodeEntities } from "../src/web/html.js";
import { buildCommunityLiql } from "../src/web/community.js";
import { parseFeatureMatrix } from "../src/web/featureMatrix.js";
import { detectAbaplintFilename, lintAbap } from "../src/web/lint.js";
import { parseSapHelpDocUrl } from "../src/web/sapHelp.js";

describe("web tool catalog", () => {
  it("exposes six named tools with schemas", () => {
    assert.deepEqual(WEB_TOOL_NAMES, ["SapHelpSearch", "SapHelpFetch", "SapCommunitySearch", "WebFetch", "AbapFeatureMatrix", "AbapLint"]);
    for (const t of WEB_TOOLS) assert.equal(t.inputSchema.type, "object");
  });
});

describe("host allowlist and URL policy", () => {
  it("allows listed hosts and their subdomains only", () => {
    assert.ok(isAllowedHost("help.sap.com"));
    assert.ok(isAllowedHost("software-heroes.com"));
    assert.equal(isAllowedHost("evil-help.sap.com.attacker.net"), false);
    assert.equal(isAllowedHost("169.254.169.254"), false);
  });
  it("rejects http, unlisted hosts and invalid URLs", () => {
    assert.throws(() => assertAllowedUrl("http://help.sap.com/x"), /Only https/);
    assert.throws(() => assertAllowedUrl("https://example.com/x"), /Host not allowed/);
    assert.throws(() => assertAllowedUrl("not a url"), /Invalid URL/);
  });
  it("dispatch returns an error result for a blocked WebFetch without network access", async () => {
    const res = await dispatchWebTool("WebFetch", { url: "https://example.com/" });
    assert.equal(res.isError, true);
    assert.match(res.content[0].text, /Host not allowed/);
  });
});

describe("HTML to Markdown", () => {
  it("converts headings, links, lists, code and tables", () => {
    const md = htmlToMarkdown(`<html><body><main>
      <h2>CORRESPONDING</h2><p>Use <a href="/docs/x.html">the addition</a> with <code>MAPPING</code>.</p>
      <ul><li>one</li><li>two &amp; three</li></ul>
      <pre>DATA(x) = 1.\n  WRITE x.</pre>
      <table><tr><th>A</th><th>B</th></tr><tr><td>1</td><td>2 | 3</td></tr></table>
      <script>alert(1)</script></main></body></html>`);
    assert.match(md, /^## CORRESPONDING/m);
    assert.match(md, /\[the addition\]\(\/docs\/x\.html\)/);
    assert.match(md, /`MAPPING`/);
    assert.match(md, /- one\n- two & three/);
    assert.match(md, /```\nDATA\(x\) = 1\.\n {2}WRITE x\.\n```/);
    assert.match(md, /\| A \| B \|\n\| --- \| --- \|\n\| 1 \| 2 \\\| 3 \|/);
    assert.doesNotMatch(md, /alert/);
  });
  it("decodes numeric and named entities", () => {
    assert.equal(decodeEntities("&lt;&#65;&#x42;&amp;&nbsp;x"), "<AB& x");
  });
  it("truncates at a line boundary with a notice", () => {
    const r = truncateText("aaaa\nbbbb\ncccc\ndddd", 12);
    assert.equal(r.truncated, true);
    assert.match(r.text, /truncated/);
  });
});

describe("SAP Help URL parsing", () => {
  it("extracts product, deliverable and topic from a docs URL", () => {
    const p = parseSapHelpDocUrl("https://help.sap.com/docs/ABAP_PLATFORM_NEW/c238d694b825421f940829321ffa326a/a61adf1385434756949deae426684051.html?locale=en-US");
    assert.deepEqual(p, { product: "ABAP_PLATFORM_NEW", deliverable: "c238d694b825421f940829321ffa326a", topic: "a61adf1385434756949deae426684051" });
  });
  it("rejects non-docs URLs", () => {
    assert.throws(() => parseSapHelpDocUrl("https://help.sap.com/viewer/x"), /Not a SAP Help topic/);
    assert.throws(() => parseSapHelpDocUrl("https://github.com/docs/a/b/c.html"), /only accepts help.sap.com/);
  });
});

describe("community LiQL", () => {
  it("doubles quotes, clamps limit and keeps depth-0 filter", () => {
    const q = buildCommunityLiql("it's a 'dump'", 500, true);
    assert.match(q, /subject MATCHES 'it''s a ''dump'''/);
    assert.match(q, /depth = 0/);
    assert.match(q, /LIMIT 50$/);
    assert.match(buildCommunityLiql("x", -3), /LIMIT 10$/);
  });
});

describe("feature matrix parser", () => {
  it("reads section headings, feature rows and per-release cells", () => {
    const html = `<h2>ABAP SQL</h2><table><tr><th>Feature</th><th>7.40</th><th>7.57</th></tr>
      <tr><td><a href="/x/values.html">VALUE operator</a></td><td>❌</td><td>✅</td></tr></table>`;
    const rows = parseFeatureMatrix(html);
    assert.equal(rows.length, 1);
    assert.equal(rows[0].section, "ABAP SQL");
    assert.equal(rows[0].feature, "VALUE operator");
    assert.equal(rows[0].releases["7.57"], "✅");
    assert.equal(rows[0].link, "https://software-heroes.com/x/values.html");
  });
});

describe("abaplint integration", () => {
  it("detects file types from the source", () => {
    assert.equal(detectAbaplintFilename("CLASS zcl_demo DEFINITION PUBLIC."), "zcl_demo.clas.abap");
    assert.equal(detectAbaplintFilename("REPORT zdemo."), "zdemo.prog.abap");
    assert.equal(detectAbaplintFilename("x", "zfoo.intf.abap"), "zfoo.intf.abap");
  });
  it("reports an error for unparseable ABAP and nothing for clean code", async () => {
    const bad = await lintAbap("REPORT zbad.\nDATA lv_x TYPE i\nWRITE lv_x.\n");
    assert.equal(bad.success, true);
    assert.ok(bad.errorCount + bad.warningCount > 0);
    const clean = await lintAbap("REPORT zok.\nDATA lv_x TYPE i.\nlv_x = 1.\n");
    assert.equal(clean.success, true);
  });
  it("rejects oversized input", async () => {
    const r = await lintAbap("* ".repeat(40 * 1024));
    assert.equal(r.success, false);
    assert.match(r.error ?? "", /limit is 50KB/);
  });
});
