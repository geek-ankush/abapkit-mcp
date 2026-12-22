# AGENTS.md — AI Memory & Architecture Context (`abapkit-mcp`)

Persistent technical memory for AI coding agents working on **`abapkit-mcp`**. Keep this file free of credentials, SAP hostnames, and personal usernames.

## Status & Verification
- TypeScript/Node.js stdio MCP server (`dist/src/index.js`).
- **125 tools** in `ALL_TOOLS` (`52` in `CORE_TOOL_NAMES` + `3` in `META_TOOLS` in `--lean` mode).
- Last verified: `npm run build && npm test` → **16 / 16 passing**.
- Reference specs extracted from Eclipse ADT 3.62.1 live in `docs/rea-reference/` (`eclipse_all_wizards.txt`, `re_ddic_raw.txt`, `re_cds_rap_oo_raw.txt`, `re_blues_raw.txt`).

## Critical ADT Protocol Facts Discovered
1. **`GetTransports` Accept header:** must include `application/vnd.sap.adt.transportorganizertree.v1+xml, application/vnd.sap.adt.transportorganizer.v1+xml, application/xml, */*` (otherwise HTTP 406).
2. **`PreviewCdsData`:** pass `?ddlSourceName=<VIEW>&rowNumber=<N>` (otherwise HTTP 400 `Parameter ddlSourceName could not be found`); falls back to `queryTable()` (`/datapreview/freestyle`).
3. **`queryTable()`:** passes `where_clause` directly to `SELECT ... FROM <table> WHERE ...` and caps `maxRows` at `100000`.
4. **`SearchObject`:** returns pipe-delimited lines (`NAME | TYPE | PKG | URI — DESC`), not raw XML.
5. **`CreateMetadataExtension` / `CreateDcl` / `CreatePackage`:** use multi-attempt `Content-Type` negotiation for HTTP `415`/`406`.
6. **Generic objects (`blues.core`):** Eclipse ADT 3.62.1 uses `GenericObjectWizard` + `ServerDrivenObjectCreationModelDrivenHandler` (`$.name`→`$.metadata.name`, `$.description`→`$.metadata.description`, `$.packageName`→`$.metadata.package`, plus backend `ICheckNameService` validation). `DiscoverObjectTypes` and `CreateGenericAdtObject` are implemented; schema-fetch + dynamic validation are next.

## Known Audit Bugs & Priority Backlog (Fix Next)
From the full `src/` audit against Eclipse ADT 3.62.1:
1. **`PatchClassSource` schema mismatch:** `catalog.ts` defines `patches[].find` and `expected_count`, while `dispatcher.ts` reads `p.old_string ?? p.search` and ignores `expected_count`.
2. **`CreateInterface` / `ModifyInterfaceSource`:** implemented in `dispatcher.ts` and `client.ts` but **missing from `catalog.ts`** (`ALL_TOOLS` & `CORE_TOOL_NAMES`).
3. **DDIC create tools drop attributes / post empty shells:** `CreateDomain`, `CreateDataElement`, `CreateStructure`, and `CreateTableType` silently ignore their schema parameters (`data_type`, `length`, `decimals`, `domain_name`, `components`, `line_type`). Replace with full XML/DDL builders from `docs/rea-reference/re_ddic_raw.txt` + `Modify*` tools using existing `putSourceWithLock()`.
4. **Fake stubbed `CreateDdic*` tools:** `CreateDdicDomain`, `CreateDdicDataElement`, `CreateDdicStructure`, `CreateDdicTableType`, `CreateDdicDbTable` only log payload length via an ephemeral class instead of creating objects.
5. **`buildDdicFieldsDdl` bugs (`dispatcher.ts`):** ignores `f.length`, `f.decimals`, and camelCase `f.notNull`; hardcodes `#TRANSPARENT`/`#A`/`#NOT_EXTENSIBLE`/`#RESTRICTED`; empty `fields: []` writes dummy `client`/`id` fields.
6. **`ActivateFunction` wrong URI (`dispatcher.ts`):** uses `/functions/groups/<fm>` instead of `/functions/groups/<group>/fmodules/<fm>`.
7. **`injectAuthHandlersInLocals` (`rewriters.ts`):** injects literal `\#entity` (invalid ABAP syntax).
8. **`injectRequiredDraftActions` (`rewriters.ts`):** fails to match `draft determine action Prepare;`, causing duplicate injection.
9. **No `/validation` endpoint calls** anywhere in `src/` before `POST` creates.
10. **XML escaping gaps:** `createInterface`, `createMessageClass`, `getTransports`, and `releaseTransport` fallback XML should use `escapeXml()`.
11. **`objectUriFor()` (`dispatcher.ts`):** missing `DDLX`, `DCLS`, `MSAG`, `DEVC`, `FUGR/FF`, `TRAN`.
12. **`SmartModifyClass` / `SmartModifyProgram`:** skip `checkSyntax` despite catalog descriptions.
13. **`DeleteTransport`:** add `confirm: true` safety gate matching `DeleteObject` / `DeleteServiceBinding`.

## Companion Repositories
- `geek-ankush/abapkit-adt-vscode` — Eclipse ADT-style VS Code extension consuming this MCP server
- `geek-ankush/abapkit-vscode` — VS Code BYOK AI Chat sidebar extension
- `geek-ankush/abapkit-eclipse-plugin` — Eclipse OSGi BYOK AI Chat sidebar plugin

## Rules
- Never commit SAP passwords, API keys, tokens, or real SAP hostnames/usernames.
- Do not add proprietary cloud calls or telemetry.
- Run `npm run build && npm test` after every change (keep `ALL_TOOLS.length` assertions in `test/unit.test.ts` updated).
