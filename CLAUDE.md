# CLAUDE.md — ABAPKIT MCP Server (`abapkit-mcp`)

Local-only, clean-room **SAP ADT Model Context Protocol (MCP)** server in TypeScript/Node.js. Exposes **139 SAP ADT tools** (or **59 core + 3 meta-tools** with `--lean` / `ABAPKIT_LEAN_TOOLS=true`) plus **6 documentation / web / lint tools** in `src/web/` that need no SAP connection (SAP Help search and fetch, SAP Community search, generic allowlisted web fetch, ABAP feature matrix, local abaplint lint).

## Git Workflow (always)

- Remote: `origin` = `https://github.com/geek-ankush/abapkit-mcp.git`, branch `main`.
- After every change that is verified (`npm run build && npm test` passes), commit and **push to `origin main`**. Do not leave finished work only in the working tree.
- Never commit secrets (`.env`, credentials, SAP hostnames or passwords).

## Quick Commands

```bash
npm install
npm run build      # compiles TypeScript -> dist/
npm test           # runs node:test suite (dist/test/unit.test.js)
```

Entry point: `dist/src/index.js` (stdio MCP server).

## Architecture

- `src/index.ts` — MCP stdio server bootstrap, graceful lock cleanup, fatal `uncaughtException` handling
- `src/config.ts` — env parsing (`SAP_URL`, `SAP_CLIENT`, `SAP_SYSNR`, `SAP_USER`, `SAP_PASSWORD`, `SAP_TLS_VERIFY`, `SAP_CA_FILE`, mTLS, SNC, strict `MCP_WIRE_TRACE` boolean parsing)
- `src/transport/httpClient.ts` — stateful HTTP/HTTPS ADT client with CSRF token fetch/retry and cookie jar
- `src/transport/rfcClient.ts` — optional `node-rfc` transport with SNC support (`snc_mode=1` drops password requirement)
- `src/adt/xml.ts` — ADT XML builders (classes, programs, includes, DDIC, CDS, BDEF, SRVD with `srvd:srvdSourceType="S"`, SRVB UI `category="0"` / Web API `category="1"`, DDLX, DCLS, `<del:checkRequest>` / `<del:deletionRequest>`)
- `src/adt/parsers.ts` — structured parsers for `CheckSyntax`, `RunAtcCheck` (incl. `worklistRun` + `FINDING_STATS`), `RunUnitTests`, `CodeSearch`, `ListBreakpoints`, `CallStack`, `Variables`
- `src/adt/client.ts` — all ADT operations: discovery (`DiscoverObjectTypes`, `CreateGenericAdtObject`), CRUD (incl. `CreatePackage`, `GetObjectProperties`, `ReleaseTransport`, `DeleteTransport`), `lockObject`/`unlockObject`/`putSourceWithLock` (with `Accept` headers, stale-lock cleanup & auto-retry), `BuildAndVerify`, `Publish`/`Unpublish`/`DeleteServiceBinding`, `CheckReleaseContract`, `GetDumpFullDetail`, `StepDebugger`, `AnalyzeRuntimeError`
- `src/tools/catalog.ts` — JSON schemas for all 139 tools + 59 `CORE_TOOL_NAMES` + 3 `META_TOOLS`; `docs/TOOLS.md` is the generated reference (regenerate after catalog changes)
- `src/tools/dispatcher.ts` — alias normalization, `applyPatches` (literal `$` replacer + uniqueness check), `replaceMethodBody`, loop guard after 3 identical errors

## SAP ADT & Clean Core Conventions

- **Released APIs first:** prefer SAP-released CDS views / RAP BOs (`I_SalesOrderTP`, `I_SalesOrder`, `I_Product`, `I_Customer`, etc.). Verify availability via `SearchObject` / `CheckReleaseContract` / `https://api.sap.com`.
- **Avoid direct DB table hits** on classic tables (`VBAK`, `VBAP`, `MARA`, `MARD`, `EKKO`, `BKPF`, `BSEG`). Create a wrapper CDS view (`ZI_*`) if no released view exists.
- **CreateCDS media type:** always try `application/vnd.sap.adt.ddlSource+xml` first (with `Accept: application/vnd.sap.adt.ddlSource.v2+xml, application/vnd.sap.adt.ddlSource+xml`).
- **DeleteObject contract:** `/sap/bc/adt/deletion/check` requires `<del:checkRequest>` with `application/vnd.sap.adt.deletion.check.request.v1+xml`.
- **Service Bindings:** `category="0"` = UI, `category="1"` = Web API. Always unpublish before deleting (`DeleteServiceBinding` handles this automatically).
- **Always run** `ActivateObjects` → `CheckSyntax` → `RunAtcCheck` after modifying SAP objects.

## Security Rules

- **Never** hard-code or commit SAP passwords, API keys, or personal home paths.
- Keep `SAP_TLS_VERIFY=true` by default; only opt out locally with `SAP_TLS_VERIFY=false` or configure `SAP_CA_FILE`.
- `MCP_WIRE_TRACE` only activates on `"true"` or `"1"` (never non-empty `"false"`).
- Always validate SQL identifiers (`validateSqlIdentifier`) and clamp `maxRows` (`1..100000` in `queryTable`).
- Never call `DeleteObject` or `DeleteServiceBinding` without explicit `confirm: true`.

## Coding Rules

- Keep all naming under **AbapKit** (`ABAPKIT_*` / `ZCL_AK_*` / `Z_AK_*`).
- Do **not** add external proprietary cloud calls or telemetry.
- Update `test/unit.test.ts` and run `npm run build && npm test` after every change. Keep `docs/TOOLS.md` in sync with the catalog.
- See `AGENTS.md` for full AI session memory, known audit bugs, and the pending Eclipse ADT 3.62.1 roadmap (`docs/rea-reference/`).
