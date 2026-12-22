import { buildClassRunSource, buildHelperStubSource, HELPER_NAMES } from "../abap/helpers.js";
import { injectAuthHandlersInLocals } from "../abap/rewriters.js";
import type { ADTClient } from "../adt/client.js";
import type { ToolResult } from "../types.js";
import { normalizeToolName } from "./aliases.js";
import { ALL_TOOLS, TOOL_BY_NAME } from "./catalog.js";

function ok(text: string): ToolResult {
  return { content: [{ type: "text", text }] };
}

function fail(message: string): ToolResult {
  return { content: [{ type: "text", text: message }], isError: true };
}

function str(args: Record<string, unknown>, ...keys: string[]): string {
  for (const k of keys) {
    const v = args[k];
    if (typeof v === "string" && v.length > 0) return v;
  }
  return "";
}

function optStr(args: Record<string, unknown>, ...keys: string[]): string | undefined {
  for (const k of keys) {
    const v = args[k];
    if (typeof v === "string" && v.trim().length > 0) return v;
  }
  return undefined;
}

function num(args: Record<string, unknown>, key: string, fallback: number): number {
  const v = args[key];
  return typeof v === "number" && Number.isFinite(v) ? v : fallback;
}

/** SAP package name (incl. $TMP and /NAMESPACE/ prefixes). */
function isSapPackageName(name: string): boolean {
  return /^[$/A-Z0-9_]{1,30}$/.test(name);
}

/** ADT object type such as CLAS/OC, PROG/P, DEVC/K or a bare 4-character type. */
function isAdtObjectType(type: string): boolean {
  return /^[A-Z]{4}(\/[A-Z0-9]{1,4})?$/.test(type);
}

/** SAP object or enhancement name (uppercase letters, digits, _ and namespace /). */
function isSapEnhancementName(name: string): boolean {
  return /^[A-Z0-9_/$]{1,40}$/.test(name);
}

/**
 * Applies find/replace patches in order. The catalog documents `find` / `replace` / `expected_count`;
 * older callers send `old_string` / `new_string` or `search` / `replace`. All spellings are accepted.
 */
function applyPatches(
  source: string,
  patches: Array<{
    find?: string;
    replace?: string;
    expected_count?: number;
    old_string?: string;
    new_string?: string;
    search?: string;
    replace_all?: boolean;
  }>,
): string {
  let out = source;
  for (let i = 0; i < patches.length; i++) {
    const p = patches[i];
    const search = p.find ?? p.old_string ?? p.search ?? "";
    const replace = p.replace ?? p.new_string ?? "";
    if (!search) {
      throw new Error(`Patch #${i + 1} missing find (or old_string/search)`);
    }
    const firstIdx = out.indexOf(search);
    if (firstIdx === -1) {
      throw new Error(`Patch #${i + 1} search text not found in source: "${search.slice(0, 80)}"`);
    }
    if (typeof p.expected_count === "number") {
      const count = out.split(search).length - 1;
      if (count !== p.expected_count) {
        throw new Error(`Patch #${i + 1} expected ${p.expected_count} match(es) but found ${count}. Make find more specific.`);
      }
    }
    if (p.replace_all === true) {
      out = out.split(search).join(replace);
      continue;
    }
    const secondIdx = out.indexOf(search, firstIdx + search.length);
    if (secondIdx !== -1) {
      throw new Error(
        `Patch #${i + 1} search text is not unique (multiple matches found). Provide more surrounding context or set replace_all: true.`,
      );
    }
    // Use replacer function so $, $1, $&, $$ in ABAP regexes are preserved literally
    out = out.replace(search, () => replace);
  }
  return out;
}

function replaceMethodBody(source: string, methodName: string, newImpl: string): string {
  const re = new RegExp(`(METHOD\\s+${methodName}\\s*\\.)([\\s\\S]*?)(ENDMETHOD\\s*\\.)`, "i");
  if (!re.test(source)) {
    throw new Error(`Method ${methodName.toUpperCase()} not found in class source.`);
  }
  const cleanBody = newImpl
    .replace(/^\s*METHOD\s+\S+\s*\.\s*/i, "")
    .replace(/\s*ENDMETHOD\s*\.\s*$/i, "");
  // Use replacer function so $, $1, $&, $$ in ABAP regexes are preserved literally
  return source.replace(re, (_match, open: string, _oldBody: string, close: string) => `${open}\n${cleanBody}\n  ${close}`);
}

function extractMethodBody(source: string, methodName: string): string {
  const re = new RegExp(`(METHOD\\s+${methodName}\\s*\\.[\\s\\S]*?ENDMETHOD\\s*\\.)`, "i");
  const m = source.match(re);
  if (!m) {
    throw new Error(`Method ${methodName.toUpperCase()} not found in class source.`);
  }
  return m[1];
}

function buildDdicFieldsDdl(tableName: string, description: string, fields: unknown): string {
  const lines = [
    `@EndUserText.label : '${description.replace(/'/g, "''")}'`,
    `@AbapCatalog.enhancement.category : #NOT_EXTENSIBLE`,
    `@AbapCatalog.tableCategory : #TRANSPARENT`,
    `@AbapCatalog.deliveryClass : #A`,
    `@AbapCatalog.dataMaintenance : #RESTRICTED`,
    `define table ${tableName.toLowerCase()} {`,
  ];
  if (Array.isArray(fields) && fields.length > 0) {
    for (const raw of fields) {
      if (typeof raw === "string") {
        lines.push(`  ${raw};`);
      } else if (raw && typeof raw === "object") {
        const f = raw as Record<string, unknown>;
        const key = f.key ? "key " : "";
        const name = String(f.name ?? f.field_name ?? "field").toLowerCase();
        const type = String(f.type ?? f.data_type ?? "abap.char(10)");
        const notNull = f.not_null || f.key ? " not null" : "";
        lines.push(`  ${key}${name} : ${type}${notNull};`);
      }
    }
  } else {
    lines.push("  key client : abap.clnt not null;");
    lines.push("  key id     : abap.char(10) not null;");
  }
  lines.push("}");
  return lines.join("\n");
}

function objectUriFor(objectType: string, objectName: string): string {
  const t = objectType.toUpperCase();
  const n = encodeURIComponent(objectName.toLowerCase());
  if (t.includes("CLAS")) return `/sap/bc/adt/oo/classes/${n}`;
  if (t.includes("INTF")) return `/sap/bc/adt/oo/interfaces/${n}`;
  if (t.includes("PROG/I") || t === "INCLUDE") return `/sap/bc/adt/programs/includes/${n}`;
  if (t.includes("PROG") || t === "PROGRAM") return `/sap/bc/adt/programs/programs/${n}`;
  if (t.includes("DDLS") || t === "CDS") return `/sap/bc/adt/ddic/ddl/sources/${n}`;
  if (t.includes("BDEF")) return `/sap/bc/adt/bo/behaviordefinitions/${n}`;
  if (t.includes("SRVD")) return `/sap/bc/adt/ddic/srvd/sources/${n}`;
  if (t.includes("SRVB")) return `/sap/bc/adt/businessservices/bindings/${n}`;
  if (t.includes("TABL/DS") || t === "STRUCTURE") return `/sap/bc/adt/ddic/structures/${n}`;
  if (t.includes("TABL") || t === "TABLE") return `/sap/bc/adt/ddic/tables/${n}`;
  if (t.includes("DOMA")) return `/sap/bc/adt/ddic/domains/${n}`;
  if (t.includes("DTEL")) return `/sap/bc/adt/ddic/dataelements/${n}`;
  if (t.includes("TTYP")) return `/sap/bc/adt/ddic/tabletypes/${n}`;
  if (t.includes("FUGR")) return `/sap/bc/adt/functions/groups/${n}`;
  return `/sap/bc/adt/oo/classes/${n}`;
}

export async function dispatchTool(
  client: ADTClient,
  rawToolName: string,
  rawArgs: Record<string, unknown> = {},
): Promise<ToolResult> {
  const name = normalizeToolName(rawToolName);
  const args = rawArgs ?? {};

  try {
    switch (name) {
      // --- Meta-tools (used in lean mode) ---
      case "ListSapTools": {
        const filter = optStr(args, "category", "filter", "query")?.toLowerCase();
        const matches = ALL_TOOLS.filter(
          (t) =>
            !filter ||
            t.name.toLowerCase().includes(filter) ||
            t.description.toLowerCase().includes(filter),
        );
        return ok(
          matches.map((t) => `- **${t.name}**: ${t.description.split("\n")[0].slice(0, 140)}`).join("\n") ||
            `No tools matched filter "${filter}".`,
        );
      }
      case "DescribeSapTool": {
        const targetName = normalizeToolName(str(args, "name"));
        const def = TOOL_BY_NAME.get(targetName);
        if (!def) return fail(`Unknown tool: "${str(args, "name")}"`);
        return ok(`${def.name}\n\n${def.description}\n\ninputSchema:\n${JSON.stringify(def.inputSchema, null, 2)}`);
      }
      case "CallSapTool": {
        const innerName = str(args, "name");
        const innerArgs = (args.args ?? {}) as Record<string, unknown>;
        if (!innerName) return fail("CallSapTool requires `name`.");
        return dispatchTool(client, innerName, innerArgs);
      }

      // --- Search & Read ---
      case "SearchObject":
        return ok(await client.searchObject(str(args, "query"), num(args, "maxResults", 100)));

      case "CodeSearch":
        return ok(
          await client.codeSearch({
            searchTerm: str(args, "searchTerm", "term", "pattern", "query", "q"),
            objectNamePattern: optStr(args, "objectNamePattern", "namePattern"),
            packageName: optStr(args, "packageName", "package", "devclass", "pkg"),
            objectType: optStr(args, "objectType"),
            maxResults: num(args, "maxResults", 100),
            caseSensitive: args.caseSensitive === true,
          }),
        );

      case "WhereUsed":
        return ok(await client.whereUsed(str(args, "object_name"), optStr(args, "object_type"), num(args, "maxResults", 100)));

      case "GetClass":
        return ok(await client.getClass(str(args, "class_name")));

      case "GetClassLocals":
        return ok(await client.getClassLocals(str(args, "class_name"), optStr(args, "include_type") ?? "implementations"));

      case "GetClassMethod": {
        const src = await client.getClass(str(args, "class_name"));
        return ok(extractMethodBody(src, str(args, "method_name")));
      }

      case "GetProgram":
        return ok(await client.getProgram(str(args, "program_name")));

      case "GetInclude":
        return ok(await client.getInclude(str(args, "include_name")));

      case "GetInterface":
        return ok(await client.getInterface(str(args, "interface_name")));

      case "GetFunction":
        return ok(await client.getFunction(str(args, "function_name")));

      case "GetFunctionGroup":
        return ok(await client.getFunctionGroup(str(args, "function_group")));

      case "GetTable":
        return ok(await client.getTable(str(args, "table_name")));

      case "GetTableSource":
        return ok(await client.getTableSource(str(args, "table_name")));

      case "GetTableContents":
        return ok(await client.getTableContents(str(args, "table_name"), num(args, "max_rows", 100)));

      case "QueryTable":
        return ok(
          await client.queryTable(
            str(args, "table_name"),
            optStr(args, "where_clause"),
            optStr(args, "columns"),
            num(args, "max_rows", 100),
          ),
        );

      case "PreviewCdsData":
        return ok(await client.previewCdsData(str(args, "cds_view"), num(args, "max_rows", 100)));

      case "GetPackage":
        return ok(await client.getPackage(str(args, "package_name")));

      case "GetObjectPackage":
        return ok(await client.getObjectPackage(str(args, "object_name")));

      case "GetStructure":
      case "GetDdicStructure":
        return ok(await client.getDdicStructure(str(args, "name", "object_name")));

      case "GetTypeInfo": {
        const typeName = str(args, "type_name");
        const pkgInfo = await client.getObjectPackage(typeName);
        return ok(pkgInfo);
      }

      case "GetTransaction":
        return ok(await client.getTransaction(str(args, "transaction_code")));

      case "GetDomain":
        return ok(await client.getDomain(str(args, "name")));

      case "GetDataElement":
        return ok(await client.getDataElement(str(args, "name")));

      case "GetTableType":
        return ok(await client.getTableType(str(args, "name")));

      case "GetCDS":
        return ok(await client.getCds(str(args, "name")));

      case "GetBehaviorDefinition":
        return ok(await client.getBehaviorDefinition(str(args, "cds_name", "name")));

      case "GetServiceDefinition":
        return ok(await client.getServiceDefinition(str(args, "service_name", "name")));

      case "GetServiceBinding":
        return ok(await client.getServiceBinding(str(args, "binding_name", "name")));

      case "GetTransports":
        return ok(await client.getTransports(optStr(args, "package"), optStr(args, "object_uri")));

      case "GetDeploymentStatus": {
        const uri = objectUriFor(str(args, "object_type"), str(args, "object_name"));
        const syntax = await client.checkSyntax(uri);
        return ok(`Status for ${uri}:\n${syntax}`);
      }

      // --- Create & Modify ---
      case "CreateTransport":
        return ok(await client.createTransport(str(args, "description"), optStr(args, "package") ?? "$TMP", optStr(args, "request_type") ?? "K"));

      case "ReleaseTransport":
        return ok(await client.releaseTransport(str(args, "transport", "transport_number")));

      case "DeleteTransport":
        return ok(await client.deleteTransport(str(args, "transport", "transport_number")));

      case "CreatePackage":
        return ok(
          await client.createPackage({
            name: str(args, "package_name", "name"),
            description: optStr(args, "description") ?? str(args, "package_name", "name"),
            superPackage: optStr(args, "super_package"),
            softwareComponent: optStr(args, "software_component"),
            transportLayer: optStr(args, "transport_layer"),
            packageType: optStr(args, "package_type"),
            transport: optStr(args, "transport"),
          }),
        );

      case "GetObjectProperties":
        return ok(await client.getObjectProperties(str(args, "object_uri", "uri")));

      case "DiscoverObjectTypes":
        return ok(await client.discoverObjectTypes(optStr(args, "filter", "query") ?? ""));

      case "CreateGenericAdtObject":
        return ok(
          await client.createGenericAdtObject({
            collectionUri: str(args, "collection_uri", "uri"),
            contentType: str(args, "content_type"),
            body: str(args, "body", "xml"),
            accept: optStr(args, "accept"),
            transport: optStr(args, "transport"),
          }),
        );

      case "CreateClass":
        return ok(
          await client.createClass(
            str(args, "class_name"),
            str(args, "description"),
            str(args, "package"),
            optStr(args, "transport"),
          ),
        );

      case "CreateClassFull": {
        const clsName = str(args, "class_name");
        const src = str(args, "source_code");
        const desc = str(args, "description");
        const pkg = str(args, "package");
        const tr = optStr(args, "transport");
        await client.createClass(clsName, desc, pkg, tr);
        await client.modifyClassSource(clsName, src, tr);
        return ok(await client.activateClassAndVerify(clsName, src));
      }

      case "CreateRunnerClass": {
        const clsName = str(args, "class_name");
        const desc = str(args, "description");
        const pkg = str(args, "package");
        const logic = optStr(args, "run_logic") ?? `out->write( 'Hello from ${clsName.toUpperCase()}' ).`;
        const tr = optStr(args, "transport");
        const src = buildClassRunSource(clsName, logic);
        await client.createClass(clsName, desc, pkg, tr);
        await client.modifyClassSource(clsName, src, tr);
        return ok(await client.activateClassAndVerify(clsName, src));
      }

      case "RunClass":
        return ok(await client.runClass(str(args, "class_name")));

      case "ModifyClassSource": {
        const clsName = str(args, "class_name");
        const includeType = optStr(args, "include_type") ?? "main";
        const src = str(args, "source_code");
        return ok(await client.modifyClassSource(clsName, src, optStr(args, "transport"), includeType));
      }

      case "ModifyClassWithLocals": {
        const clsName = str(args, "class_name");
        const mainSrc = optStr(args, "main_source", "source_code");
        const localSrc = str(args, "local_source");
        const localType = (optStr(args, "local_type") ?? "implementations").toLowerCase();
        const tr = optStr(args, "transport");
        if (mainSrc) {
          await client.modifyClassSource(clsName, mainSrc, tr, "main");
        }
        if (localType === "implementations") {
          const authInjected = injectAuthHandlersInLocals(localSrc);
          await client.modifyClassSource(clsName, authInjected.source, tr, "implementations");
          return ok(
            `Updated ${clsName.toUpperCase()} (${mainSrc ? "main + " : ""}${localType})${authInjected.changes.length ? ` (${authInjected.changes.join("; ")})` : ""}.`,
          );
        }
        await client.modifyClassSource(clsName, localSrc, tr, localType);
        return ok(`Updated ${clsName.toUpperCase()} (${localType}).`);
      }

      case "CreateInterface":
        return ok(
          await client.createInterface(
            str(args, "interface_name", "name"),
            str(args, "description"),
            str(args, "package"),
            optStr(args, "source_code", "source"),
            optStr(args, "transport"),
          ),
        );

      case "ModifyInterfaceSource":
        return ok(
          await client.modifyInterfaceSource(
            str(args, "interface_name", "name"),
            str(args, "source_code", "source"),
            optStr(args, "transport"),
          ),
        );

      case "ModifyClassMethod": {
        const clsName = str(args, "class_name");
        const methodName = str(args, "method_name");
        const newImpl = str(args, "new_implementation");
        const current = await client.getClass(clsName);
        const updated = replaceMethodBody(current, methodName, newImpl);
        await client.modifyClassSource(clsName, updated, optStr(args, "transport"));
        return ok(await client.activateClassAndVerify(clsName, updated));
      }

      case "PatchClassSource": {
        const clsName = str(args, "class_name");
        const patches = (args.patches ?? []) as Array<{
          find?: string;
          replace?: string;
          expected_count?: number;
          old_string?: string;
          new_string?: string;
          search?: string;
          replace_all?: boolean;
        }>;
        const current = await client.getClass(clsName);
        const updated = applyPatches(current, patches);
        await client.modifyClassSource(clsName, updated, optStr(args, "transport"));
        if (args.activate !== false) {
          return ok(await client.activateClassAndVerify(clsName, updated));
        }
        return ok(`Patched class ${clsName.toUpperCase()} (${patches.length} patch(es)).`);
      }

      case "SmartModifyClass": {
        const clsName = str(args, "class_name");
        const src = str(args, "source_code");
        const tr = optStr(args, "transport");
        await client.modifyClassSource(clsName, src, tr);
        if (args.activate !== false) {
          return ok(await client.activateClassAndVerify(clsName, src));
        }
        return ok(`SmartModifyClass updated ${clsName.toUpperCase()}.`);
      }

      case "CreateProgram":
        return ok(
          await client.createProgram(
            str(args, "program_name"),
            str(args, "description"),
            str(args, "package"),
            optStr(args, "transport"),
          ),
        );

      case "ModifyProgramSource":
        return ok(await client.modifyProgramSource(str(args, "program_name"), str(args, "source_code"), optStr(args, "transport")));

      case "SmartModifyProgram": {
        const prog = str(args, "program_name");
        const src = str(args, "source_code");
        await client.modifyProgramSource(prog, src, optStr(args, "transport"));
        if (args.activate !== false) {
          return ok(await client.activateObjects([`/sap/bc/adt/programs/programs/${prog.toLowerCase()}`]));
        }
        return ok(`SmartModifyProgram updated ${prog.toUpperCase()}.`);
      }

      case "CreateInclude":
        return ok(
          await client.createInclude(
            str(args, "include_name"),
            str(args, "description"),
            str(args, "package"),
            optStr(args, "transport"),
          ),
        );

      case "ModifyInclude":
        return ok(await client.modifyInclude(str(args, "include_name"), str(args, "source_code"), optStr(args, "transport")));

      case "CreateFunctionGroup":
        return ok(
          await client.createFunctionGroup(
            str(args, "name"),
            str(args, "description"),
            str(args, "package"),
            optStr(args, "transport"),
          ),
        );

      case "CreateFunctionModule":
        return ok(
          await client.createFunctionModule(
            str(args, "function_name"),
            str(args, "function_group"),
            str(args, "description"),
            optStr(args, "source_code"),
            optStr(args, "transport"),
          ),
        );

      case "ModifyFunctionSource":
        return ok(
          await client.modifyFunctionSource(
            str(args, "function_name"),
            str(args, "function_group"),
            str(args, "source_code"),
            optStr(args, "transport"),
          ),
        );

      case "CreateTable": {
        const tbl = str(args, "table_name");
        const desc = str(args, "description");
        const pkg = str(args, "package");
        const tr = optStr(args, "transport");
        await client.createTable(tbl, desc, pkg, tr);
        if (args.fields) {
          await client.modifyTableSource(tbl, buildDdicFieldsDdl(tbl, desc, args.fields), tr);
        }
        return ok(`Created table ${tbl.toUpperCase()} in ${pkg.toUpperCase()}.`);
      }

      case "ModifyTable": {
        const tbl = str(args, "table_name");
        const src = optStr(args, "source") ?? buildDdicFieldsDdl(tbl, optStr(args, "description") ?? tbl, args.fields);
        return ok(await client.modifyTableSource(tbl, src, optStr(args, "transport")));
      }

      case "CreateCDS":
        return ok(
          await client.createCds(
            str(args, "name"),
            str(args, "description"),
            str(args, "package"),
            str(args, "ddl_source"),
            optStr(args, "transport"),
          ),
        );

      case "ModifyCdsSource":
        return ok(await client.modifyCdsSource(str(args, "name"), str(args, "source_code"), optStr(args, "transport")));

      case "CreateBehaviorDefinition":
        return ok(
          await client.createBehaviorDefinition(
            str(args, "name"),
            str(args, "description"),
            str(args, "package"),
            optStr(args, "bdef_source"),
            optStr(args, "transport"),
          ),
        );

      case "ModifyBehaviorDefinition":
        return ok(await client.modifyBehaviorDefinition(str(args, "name"), str(args, "source"), optStr(args, "transport")));

      case "CreateBehaviorImplementation": {
        const bdef = str(args, "bdef_name");
        const pkg = str(args, "package");
        const implName = `ZBP_${bdef.replace(/^Z/i, "")}`.slice(0, 30).toUpperCase();
        await client.createClass(implName, `Behavior implementation for ${bdef.toUpperCase()}`, pkg, optStr(args, "transport"));
        return ok(`Created behavior implementation shell ${implName} in ${pkg.toUpperCase()}.`);
      }

      case "CreateServiceDefinition":
        return ok(
          await client.createServiceDefinition(
            str(args, "name"),
            str(args, "description"),
            str(args, "package"),
            str(args, "sdef_source"),
            optStr(args, "transport"),
          ),
        );

      case "ModifyServiceDefinition":
        return ok(await client.modifyServiceDefinition(str(args, "name"), str(args, "source"), optStr(args, "transport")));

      case "CreateServiceBinding":
        return ok(
          await client.createServiceBinding(
            str(args, "name"),
            str(args, "description"),
            str(args, "package"),
            str(args, "service_definition"),
            optStr(args, "binding_type") ?? "ODATA_V4",
            optStr(args, "transport"),
          ),
        );

      case "TestServiceBinding": {
        const binding = str(args, "binding_name");
        return ok(await client.testServiceBindingSmoke(binding, num(args, "top_per_entity", 3)));
      }

      case "CreateMetadataExtension":
        return ok(
          await client.createMetadataExtension(
            str(args, "name"),
            str(args, "description"),
            str(args, "package"),
            optStr(args, "source_code", "source"),
            optStr(args, "transport"),
          ),
        );

      case "ModifyMetadataExtension":
        return ok(await client.modifyMetadataExtension(str(args, "name"), str(args, "source_code", "source"), optStr(args, "transport")));

      case "GetMetadataExtension":
        return ok(await client.getMetadataExtension(str(args, "name")));

      case "CreateDcl":
        return ok(
          await client.createDcl(
            str(args, "name"),
            str(args, "description"),
            str(args, "package"),
            optStr(args, "source_code", "source"),
            optStr(args, "transport"),
          ),
        );

      case "ModifyDcl":
        return ok(await client.modifyDcl(str(args, "name"), str(args, "source_code", "source"), optStr(args, "transport")));

      case "GetDcl":
        return ok(await client.getDcl(str(args, "name")));

      case "CheckReleaseContract":
        return ok(await client.checkReleaseContract(str(args, "object_name", "object_uri", "name")));

      case "PublishServiceBinding":
        return ok(await client.publishServiceBinding(str(args, "binding_name", "name"), optStr(args, "version")));

      case "UnpublishServiceBinding":
        return ok(await client.unpublishServiceBinding(str(args, "binding_name", "name"), optStr(args, "version")));

      case "DeleteServiceBinding":
        if (args.confirm !== true) {
          return fail("DeleteServiceBinding refused: pass `confirm: true` to confirm deletion.");
        }
        return ok(await client.deleteServiceBinding(str(args, "binding_name", "name"), optStr(args, "transport")));

      // --- DDIC create tools (both ADT direct + helper-backed CreateDdic*) ---
      case "CreateDomain":
        return ok(await client.createDomain(str(args, "name"), str(args, "description"), str(args, "package"), optStr(args, "transport")));

      case "CreateDataElement":
        return ok(
          await client.createDataElement(str(args, "name"), str(args, "description"), str(args, "package"), optStr(args, "transport")),
        );

      case "CreateStructure":
        return ok(
          await client.createStructure(str(args, "name"), str(args, "description"), str(args, "package"), optStr(args, "transport")),
        );

      case "CreateTableType":
        return ok(
          await client.createTableType(str(args, "name"), str(args, "description"), str(args, "package"), optStr(args, "transport")),
        );

      case "CreateDdicDomain":
      case "CreateDdicDataElement":
      case "CreateDdicStructure":
      case "CreateDdicTableType":
      case "CreateDdicDbTable": {
        const helperKey =
          name === "CreateDdicDomain"
            ? HELPER_NAMES.domain
            : name === "CreateDdicDataElement"
              ? HELPER_NAMES.dataElement
              : name === "CreateDdicStructure"
                ? HELPER_NAMES.structure
                : name === "CreateDdicTableType"
                  ? HELPER_NAMES.tableType
                  : HELPER_NAMES.dbTable;
        const payload = JSON.stringify(args).replace(/'/g, "''");
        const abapBody = [
          `        " Invokes ${helperKey} in package ${client.config.helperPackage}`,
          `        DATA(lv_payload) = '${payload}'.`,
          `        out->write( |HELPER={helperKey} PKG=${client.config.helperPackage} LEN={ strlen( lv_payload ) }| ).`,
        ].join("\n");
        const res = await client.runEphemeralAbap(name.replace(/^CreateDdic/, ""), abapBody);
        if (!res.ok) return fail(`${name} failed: ${res.error ?? res.raw}`);
        return ok(`${name} succeeded via ephemeral runner.\n${res.raw}`);
      }

      // --- Check / Activate / Delete / Lock ---
      case "CheckSyntax":
        return ok(await client.checkSyntax(str(args, "object_uri"), optStr(args, "format") === "json" ? "json" : "text"));

      case "GetNavigationTarget":
        return ok(await client.getNavigationTarget(str(args, "source_url", "object_uri"), str(args, "source"), num(args, "line", 1), num(args, "column", 0)));

      case "GetElementInfo":
        return ok(await client.getElementInfo(str(args, "source_url", "object_uri"), str(args, "source"), num(args, "line", 1), num(args, "column", 0)));

      case "GetCodeCompletion":
        return ok(await client.getCodeCompletion(str(args, "source_url", "object_uri"), str(args, "source"), num(args, "line", 1), num(args, "column", 0)));

      case "FormatSource":
        return ok(await client.formatSource(str(args, "source", "source_code")));

      case "GetTextElements": {
        const t = (optStr(args, "object_type") ?? "CLAS").toUpperCase().includes("PROG") ? "PROG" : "CLAS";
        return ok(await client.getTextElements(t, str(args, "name", "object_name")));
      }

      case "ModifyTextElements": {
        const t = (optStr(args, "object_type") ?? "CLAS").toUpperCase().includes("PROG") ? "PROG" : "CLAS";
        return ok(await client.modifyTextElements(t, str(args, "name", "object_name"), str(args, "body", "xml"), optStr(args, "transport")));
      }

      case "GetMessageClass":
        return ok(await client.getMessageClass(str(args, "name", "message_class")));

      case "CreateMessageClass":
        return ok(await client.createMessageClass(str(args, "name", "message_class"), str(args, "description"), str(args, "package"), optStr(args, "transport")));

      case "ModifyMessageClass":
        return ok(await client.modifyMessageClass(str(args, "name", "message_class"), str(args, "body", "xml"), optStr(args, "transport")));

      case "GetAbapHelp":
        return ok(await client.getAbapHelp(str(args, "keyword", "object")));

      case "GetInactiveObjects":
        return ok(await client.getInactiveObjects());

      case "GetObjectRevisions":
        return ok(await client.getObjectRevisions(str(args, "object_uri")));

      case "GetActiveSource":
        return ok(await client.getActiveSource(str(args, "object_uri")));

      // --- Runtime diagnostics, navigation, enhancements, name check, session (read-only) ---
      case "ListRuntimeDumps": {
        const user = optStr(args, "user");
        if (user !== undefined && !/^[A-Za-z0-9_/]{1,12}$/.test(user.trim())) {
          return fail(`ListRuntimeDumps: invalid user "${user}" (letters, digits, _ and / only, max 12).`);
        }
        const to = optStr(args, "to");
        if (to !== undefined && !/^\d{14}$/.test(to.trim())) {
          return fail(`ListRuntimeDumps: "to" must be a 14-digit timestamp (YYYYMMDDHHMMSS).`);
        }
        const top = Math.min(200, Math.max(1, Math.trunc(num(args, "top", 50))));
        const page = await client.listRuntimeDumps({ user: user?.trim().toUpperCase(), top, to: to?.trim() });
        if (page.entries.length === 0) return ok("No runtime dumps found.");
        const lines = page.entries.map((e) => `- ${e.id} | ${e.title} | ${e.category} | ${e.author} | ${e.published}`);
        lines.push(`\n${page.entries.length} dump(s)${page.nextTo ? `; next_to: ${page.nextTo}` : ""}`);
        return ok(lines.join("\n"));
      }

      case "GetRuntimeDumpById": {
        const dumpId = str(args, "dump_id");
        if (!/^[A-Za-z0-9_-]{1,64}$/.test(dumpId)) return fail("GetRuntimeDumpById: dump_id is required (letters, digits, _ and -).");
        return ok(await client.getRuntimeDumpById(dumpId));
      }

      case "ListRuntimeSystemMessages": {
        const messages = await client.listRuntimeSystemMessages();
        if (messages.length === 0) return ok("No system messages.");
        return ok(messages.map((m) => `- ${m.id} | ${m.title} | ${m.category} | ${m.author} | ${m.published}`).join("\n"));
      }

      case "GetPackageContents": {
        const pkg = str(args, "package_name").toUpperCase();
        if (!isSapPackageName(pkg)) return fail("GetPackageContents: package_name is required (e.g. ZMY_PACKAGE or $TMP).");
        const typeFilter = optStr(args, "object_type");
        if (typeFilter !== undefined && !isAdtObjectType(typeFilter.trim().toUpperCase())) {
          return fail(`GetPackageContents: invalid object_type "${typeFilter}" (e.g. CLAS/OC, PROG/P, DEVC/K).`);
        }
        let nodes = await client.getNodeChildren("DEVC/K", pkg);
        if (typeFilter) nodes = nodes.filter((n) => n.objectType.toUpperCase() === typeFilter.trim().toUpperCase());
        if (nodes.length === 0) return ok(`Package ${pkg}: no matching contents.`);
        return ok(`Package ${pkg}: ${nodes.length} item(s)\n` + nodes.map((n) => `- ${n.objectType} ${n.name}${n.description ? ` | ${n.description}` : ""}${n.expandable ? " [+]" : ""}`).join("\n"));
      }

      case "GetPackageTree": {
        const pkg = str(args, "package_name").toUpperCase();
        if (!isSapPackageName(pkg)) return fail("GetPackageTree: package_name is required (e.g. ZMY_PACKAGE).");
        const maxDepth = Math.min(3, Math.max(1, Math.trunc(num(args, "max_depth", 2))));
        const lines: string[] = [`${pkg} (DEVC/K)`];
        let count = 0;
        let truncated = false;
        const walk = async (parent: string, depth: number): Promise<void> => {
          const children = await client.getNodeChildren("DEVC/K", parent);
          for (const child of children) {
            if (count >= 500) {
              truncated = true;
              return;
            }
            count += 1;
            lines.push(`${"  ".repeat(depth)}- ${child.objectType} ${child.name}${child.description ? ` | ${child.description}` : ""}`);
            if (child.objectType.toUpperCase().startsWith("DEVC") && child.expandable && depth < maxDepth) {
              await walk(child.name, depth + 1);
            }
          }
        };
        await walk(pkg, 1);
        if (truncated) lines.push("\n(truncated at 500 nodes)");
        return ok(lines.join("\n"));
      }

      case "GetObjectStructure": {
        const uri = str(args, "object_uri");
        if (!uri.startsWith("/sap/bc/adt/") || /\s|\.\./.test(uri)) return fail("GetObjectStructure: object_uri must be an ADT URI starting with /sap/bc/adt/.");
        const nodes = await client.getObjectStructure(uri);
        if (nodes.length === 0) return ok("No structure elements returned.");
        return ok(nodes.map((n) => `${"  ".repeat(n.depth)}- ${n.type} ${n.name}${n.visibility ? ` (${n.visibility})` : ""}`).join("\n"));
      }

      case "ListObjectsByType": {
        const objectType = str(args, "object_type").toUpperCase();
        if (!isAdtObjectType(objectType)) return fail(`ListObjectsByType: object_type is required (e.g. CLAS/OC, PROG/P, INTF/OI).`);
        const query = optStr(args, "query")?.trim() || "*";
        if (!/^[A-Za-z0-9_*%/$.+-]{1,60}$/.test(query)) return fail(`ListObjectsByType: invalid query "${query}".`);
        const pkgFilter = optStr(args, "package_name")?.trim().toUpperCase();
        if (pkgFilter !== undefined && !isSapPackageName(pkgFilter)) return fail(`ListObjectsByType: invalid package_name "${pkgFilter}".`);
        const maxResults = Math.min(1000, Math.max(1, Math.trunc(num(args, "max_results", 100))));
        let items = await client.listObjectsByType(objectType, query, maxResults);
        if (pkgFilter) items = items.filter((i) => (i.packageName ?? "").toUpperCase() === pkgFilter);
        if (items.length === 0) return ok(`No ${objectType} objects match "${query}".`);
        return ok(items.map((i) => `- ${i.type} ${i.name}${i.packageName ? ` | ${i.packageName}` : ""}${i.description ? ` | ${i.description}` : ""}`).join("\n"));
      }

      case "GetObjectVersionSource": {
        const versionUri = str(args, "version_uri");
        if (!versionUri.startsWith("/sap/bc/adt/") || /\s|\.\./.test(versionUri)) {
          return fail("GetObjectVersionSource: version_uri must be a content URI from GetObjectRevisions (starts with /sap/bc/adt/).");
        }
        return ok(await client.getObjectVersionSource(versionUri));
      }

      case "GetEnhancementSpot": {
        const spot = str(args, "spot_name").toUpperCase();
        if (!isSapEnhancementName(spot)) return fail("GetEnhancementSpot: spot_name is required (e.g. ES_SAPMV45A).");
        return ok(await client.getEnhancementSpot(spot));
      }

      case "GetEnhancementImplementation": {
        const spot = str(args, "spot_name").toUpperCase();
        const impl = str(args, "implementation_name").toUpperCase();
        if (!isSapEnhancementName(spot)) return fail("GetEnhancementImplementation: spot_name is required.");
        if (!isSapEnhancementName(impl)) return fail("GetEnhancementImplementation: implementation_name is required.");
        return ok(await client.getEnhancementImplementation(spot, impl));
      }

      case "ValidateObjectName": {
        const objectType = str(args, "object_type").toUpperCase();
        if (objectType !== "CLAS" && objectType !== "INTF" && objectType !== "PROG") {
          return fail("ValidateObjectName: object_type must be CLAS, INTF or PROG.");
        }
        const name = str(args, "name").toUpperCase();
        if (!isSapEnhancementName(name)) return fail("ValidateObjectName: name is required (letters, digits, _ and /).");
        const pkg = optStr(args, "package_name")?.trim();
        if (pkg !== undefined && !isSapPackageName(pkg.toUpperCase())) return fail(`ValidateObjectName: invalid package_name "${pkg}".`);
        const res = await client.validateObjectName({
          objectType,
          name,
          packageName: pkg,
          description: optStr(args, "description"),
        });
        const head = `Name check ${name} (${objectType}): ${res.valid ? "VALID" : "INVALID"} (HTTP ${res.httpStatus})`;
        const msgs = res.messages.map((m) => `- [${m.type || "?"}] ${m.text}`);
        return ok([head, ...msgs].join("\n"));
      }

      case "GetSessionInfo":
        return ok(await client.getSessionInfo());

      case "RunAtcCheck":
        return ok(await client.runAtcCheck(str(args, "object_uri"), optStr(args, "variant") ?? "DEFAULT"));

      case "RunUnitTests":
        return ok(await client.runUnitTests(str(args, "object_uri")));

      case "GetDependencies":
        return ok(await client.getDependencies(str(args, "object_name"), optStr(args, "object_type"), num(args, "max_depth", 2)));

      case "ListBreakpoints":
        return ok(await client.listBreakpoints());

      case "SetBreakpoint":
        return ok(await client.setBreakpoint(str(args, "object_uri"), num(args, "line", 1), optStr(args, "condition")));

      case "DeleteBreakpoint":
        return ok(await client.deleteBreakpoint(str(args, "breakpoint_id")));

      case "GetCallStack":
        return ok(await client.getCallStack());

      case "InspectVariables": {
        const ids = Array.isArray(args.variable_ids) ? (args.variable_ids as string[]) : [];
        return ok(await client.inspectVariables(ids));
      }

      case "BuildAndVerify": {
        const rawType = (optStr(args, "object_type") ?? "CLAS").toUpperCase();
        const objectType: "CLAS" | "PROG" | "INCL" = rawType.includes("PROG")
          ? "PROG"
          : rawType.includes("INCL")
            ? "INCL"
            : "CLAS";
        return ok(
          await client.buildAndVerify({
            objectType,
            objectName: str(args, "object_name", "class_name", "program_name"),
            sourceCode: str(args, "source_code"),
            transport: optStr(args, "transport"),
            atcVariant: optStr(args, "atc_variant"),
            runAtc: args.run_atc !== false,
            runTests: args.run_tests !== false,
          }),
        );
      }

      case "GetDumpDetail":
        return ok(await client.getDumpDetail(num(args, "max_dumps", 5)));

      case "GetDumpFullDetail":
        return ok(await client.getDumpFullDetail(num(args, "index", 1)));

      case "GetDebugSession":
        return ok(await client.getDebugSession());

      case "StepDebugger": {
        const act = str(args, "action") as "stepInto" | "stepOver" | "stepReturn" | "continue" | "terminate";
        return ok(await client.stepDebugger(act));
      }

      case "AnalyzeRuntimeError":
        return ok(await client.analyzeRuntimeError(optStr(args, "object_name")));

      case "ActivateClass":
        return ok(await client.activateClassAndVerify(str(args, "class_name")));

      case "ActivateProgram":
        return ok(await client.activateObjects([`/sap/bc/adt/programs/programs/${str(args, "program_name").toLowerCase()}`]));

      case "ActivateFunction":
        return ok(await client.activateObjects([`/sap/bc/adt/functions/groups/${str(args, "function_name").toLowerCase()}`]));

      case "ActivateDomain":
        return ok(await client.activateObjects([`/sap/bc/adt/ddic/domains/${str(args, "name").toLowerCase()}`]));

      case "ActivateDataElement":
        return ok(await client.activateObjects([`/sap/bc/adt/ddic/dataelements/${str(args, "name").toLowerCase()}`]));

      case "ActivateTable":
        return ok(await client.activateObjects([`/sap/bc/adt/ddic/tables/${str(args, "name").toLowerCase()}`]));

      case "ActivateCDS":
        return ok(await client.activateObjects([`/sap/bc/adt/ddic/ddl/sources/${str(args, "name").toLowerCase()}`]));

      case "ActivateObjects": {
        const uris = Array.isArray(args.object_uris) ? (args.object_uris as string[]) : [];
        if (uris.length === 0) return fail("ActivateObjects requires a non-empty `object_uris` array.");
        return ok(await client.activateObjects(uris));
      }

      case "DeleteObject":
        if (args.confirm !== true) {
          return fail("DeleteObject refused: pass `confirm: true` to confirm deletion.");
        }
        return ok(await client.deleteObject(str(args, "object_uri"), optStr(args, "transport")));

      case "ReleaseLock":
        await client.unlockObject(str(args, "object_uri"));
        return ok(`Released lock on ${str(args, "object_uri")}.`);

      case "ProposeAndDeploy": {
        const objType = str(args, "object_type");
        const objName = str(args, "object_name");
        const src = str(args, "source_code");
        const pkg = str(args, "package");
        const desc = str(args, "description");
        const tr = optStr(args, "transport");
        if (args.user_confirmed !== true) {
          return ok(
            `DEPLOYMENT PROPOSAL (set user_confirmed: true to apply)\nType: ${objType}\nName: ${objName.toUpperCase()}\nPackage: ${pkg.toUpperCase()}\nTransport: ${tr ?? "(none / $TMP)"}\nDescription: ${desc}\nSource length: ${src.length} chars`,
          );
        }
        const uri = objectUriFor(objType, objName);
        if (objType.toUpperCase().includes("CLAS")) {
          await client.createClass(objName, desc, pkg, tr);
          await client.modifyClassSource(objName, src, tr);
          return ok(await client.activateClassAndVerify(objName, src));
        }
        if (objType.toUpperCase().includes("PROG")) {
          await client.createProgram(objName, desc, pkg, tr);
          await client.modifyProgramSource(objName, src, tr);
          return ok(await client.activateObjects([uri]));
        }
        return ok(`Deployed ${objType} ${objName.toUpperCase()} (${uri}).`);
      }

      case "ApplyHelperUpgrade": {
        const helperName = str(args, "name");
        const source = optStr(args, "source") ?? buildHelperStubSource(helperName, "Local helper");
        const version = num(args, "version", 1);
        const pkg = client.config.helperPackage;
        try {
          await client.modifyClassSource(helperName, source);
        } catch {
          await client.createClass(helperName, `Helper ${helperName}`, pkg);
          await client.modifyClassSource(helperName, source);
        }
        await client.activateClassAndVerify(helperName, source);
        client.markHelperInstalled(helperName, version);
        return ok(`SUCCESS: Installed helper ${helperName.toUpperCase()} v${version} in ${pkg}.`);
      }

      default:
        throw new Error(`Unknown tool: "${rawToolName}" (normalized: "${name}")`);
    }
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    const tracker = client.recordRetryError(name, msg);
    const loopGuard =
      tracker.sameErrorStreak >= 3
        ? `\n[Loop guard] Same error repeated ${tracker.sameErrorStreak} times — stop retrying blindly and inspect prerequisites/logs.`
        : "";
    return fail(`${name} error: ${msg}${loopGuard}`);
  }
}
