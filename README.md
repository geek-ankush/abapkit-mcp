<p align="center">
  <img src="assets/abapkit-logo.svg" alt="ABAPKIT Logo" width="110" />
</p>

# ABAPKIT MCP Server (`abapkit-mcp`)

A local-only, clean-room **SAP ADT Model Context Protocol (MCP)** server written in TypeScript/Node.js. Connects Eclipse (**AbapKit AI** BYOK plugin) or **Antigravity** directly to SAP S/4HANA / NetWeaver ADT APIs with zero external proprietary cloud calls.

---

## Features

- **139 SAP ADT Tools** (full reference with purpose, read/write and required args: [docs/TOOLS.md](docs/TOOLS.md)) (or **59 core + 3 meta-tools** in lean mode via `--lean` / `ABAPKIT_LEAN_TOOLS=true`), plus **6 documentation / web / lint tools** that never touch the SAP system (`SapHelpSearch`, `SapHelpFetch`, `SapCommunitySearch`, `WebFetch`, `AbapFeatureMatrix`, `AbapLint`) and are always visible:
  - **Discovery & Reference Tracing:** `SearchObject`, `CodeSearch`, `WhereUsed` (with automatic `CodeSearch` fallback for `Z*`/`Y*`), `GetDependencies` (recursive custom object graph), `CheckReleaseContract` (C1/C2/VDM lifecycle + `api.sap.com` reference).
  - **Source & DDIC CRUD:** Classes, interfaces, programs, includes, function groups/modules, tables, structures, domains, data elements, table types.
  - **Clean Core RAP Stack:** `CreateCDS` / `ModifyCdsSource` / `GetCDS`, `CreateBehaviorDefinition` / `ModifyBehaviorDefinition` / `GetBehaviorDefinition`, `CreateBehaviorImplementation`, `CreateServiceDefinition` / `ModifyServiceDefinition`, `CreateMetadataExtension` (`DDLX/EX`), `CreateDcl` (`DCLS/DL`), `CreateServiceBinding` (**UI** `category="0"` and **Web API** `category="1"`).
  - **Service Binding Lifecycle:** `PublishServiceBinding`, `UnpublishServiceBinding`, `DeleteServiceBinding` (auto-unpublishes before delete, requires `confirm: true`), `TestServiceBinding` (live OData smoke test).
  - **Closed-Loop Build & Quality:** `BuildAndVerify` (`Lock → PUT → Activate → ?version=active diff → CheckSyntax → RunAtcCheck → RunUnitTests`), structured XML parsers for `CheckSyntax`, `RunAtcCheck` (incl. `worklistRun`/`FINDING_STATS`), `RunUnitTests`, `CodeSearch`, and debugger responses.
  - **Interactive Debugging & ST22 Diagnostics:** `ListBreakpoints`, `SetBreakpoint`, `DeleteBreakpoint`, `GetCallStack`, `InspectVariables`, `GetDebugSession`, `StepDebugger`, `GetDumpDetail`, `GetDumpFullDetail`, `AnalyzeRuntimeError`.
- **Reliability & Safety:**
  - Strict TLS verification **enabled by default** (`SAP_TLS_VERIFY=true`), with `SAP_CA_FILE` and mTLS client certificate options.
  - Optional **SNC** support for RFC transport (`SAP_SNC_MODE`, `SAP_SNC_PARTNERNAME`, `SAP_SNC_QOP`, `SAP_SNC_MYNAME`, `SAP_SNC_LIB`).
  - Automatic stale lock cleanup and single retry on invalid lock handles during `LOCK → PUT → UNLOCK`.
  - Literal `$` replacement safety in `PatchClassSource` / `ModifyClassMethod` (with uniqueness checks unless `replace_all: true`).
  - Strict SQL identifier validation and `maxRows` clamping (`1..1000`) on `GetTableContents`, `QueryTable`, and `PreviewCdsData`.
  - Exact ADT deletion contract (`<del:checkRequest>` for `/deletion/check`, `<del:deletionRequest>` for `/deletion/delete`).
  - Idempotent `"does already exist"` handling on RAP create calls.
  - Strict boolean parsing for `MCP_WIRE_TRACE` (`true` / `1` only).

---

## Requirements

- **Node.js** 18+ (tested on Node 26)
- Access to an SAP S/4HANA or NetWeaver system with ADT enabled (`/sap/bc/adt/*`)

---

## Installation & Build

```bash
cd abapkit-mcp
npm install
npm run build
npm test
```

The compiled stdio server entry point is:
```text
dist/src/index.js
```

---

## Usage

### Option 1: Use Inside Antigravity (No Extra LLM Key Needed)

Register the server in your Antigravity MCP config (`<user-home>/.gemini/config/mcp_config.json`):

```json
{
  "mcpServers": {
    "abapkit": {
      "command": "node",
      "args": ["<path-to-abapkit-mcp>/dist/src/index.js", "--lean"],
      "env": {
        "SAP_URL": "https://<sap-host>:44300",
        "SAP_CLIENT": "100",
        "SAP_SYSNR": "00",
        "SAP_USER": "<your-user>",
        "SAP_PASSWORD": "<your-password>",
        "SAP_TLS_VERIFY": "true"
      }
    }
  }
}
```

### Option 2: Use Inside Eclipse via the AbapKit AI Plugin

The Eclipse plugin launches `dist/src/index.js` automatically over stdio and stores SAP passwords securely in **Eclipse Secure Storage**.

---

## Environment Variables

| Variable | Default | Description |
|---|---|---|
| `SAP_URL` | *(required)* | SAP ADT HTTPS/HTTP base URL |
| `SAP_CLIENT` | `100` | SAP client number |
| `SAP_SYSNR` | `00` | Two-digit system number |
| `SAP_USER` | *(required)* | SAP username |
| `SAP_PASSWORD` | — | SAP password (optional when `SAP_SNC_MODE=1`) |
| `SAP_TLS_VERIFY` | `true` | Verify TLS certificates (`false` only for dev/self-signed) |
| `SAP_CA_FILE` | — | Path to custom root CA `.pem` file |
| `SAP_CLIENT_CERT_FILE` | — | Client certificate `.pem` for mTLS |
| `SAP_CLIENT_KEY_FILE` | — | Client private key `.pem` for mTLS |
| `SAP_CLIENT_KEY_PASSPHRASE` | — | Passphrase for encrypted client key |
| `SAP_SNC_MODE` | `0` | Set `1` to enable SNC on RFC transport |
| `SAP_SNC_PARTNERNAME` | — | SNC partner name (`p:CN=...`) |
| `SAP_SNC_QOP` | — | SNC quality of protection (`1`–`9`) |
| `SAP_SNC_MYNAME` | — | Client SNC name |
| `SAP_SNC_LIB` | — | Path to SAP Crypto Library (`sapcrypto.dll` / `.so`) |
| `ABAPKIT_LEAN_TOOLS` | `false` | Set `true` (or pass `--lean`) for 59 core + 3 meta-tools (+ 6 web/doc tools always visible) |
| `ABAPKIT_CLEANUP_RUNNERS` | `true` | Auto-delete ephemeral `ZCL_AK_RT_*` runner classes |
| `MCP_WIRE_TRACE` | `false` | Set `true` or `1` to log wire traces to `~/.abapkit/logs/` |
| `MCP_DEBUG` | `0` | Set `1` for debug logs on stderr |

> **Security:** Never commit SAP passwords, API keys, or `.env` files to source control.

---

## Troubleshooting

- **`unable to verify the first certificate`**: Set `SAP_CA_FILE` to your server's root CA `.pem`, or set `SAP_TLS_VERIFY=false` for local dev/training systems only.
- **`LOCK ... blocked`**: Close the object in any open Eclipse ADT editor or release the lock in `SM12`, then retry.
- **Ghost object in Eclipse Project Explorer after delete**: Right-click the package/folder and press `F5` (Refresh).
- **Updated code not reflected in Eclipse**: Run `/reload` in AbapKit AI Chat or restart Eclipse with `-clean`.

## Credits

Several navigation, runtime-diagnostics, enhancement and name-check tools (see `docs/TOOLS.md`) were ported in spirit from [abap-mcp-adt-powerup](https://github.com/babamba2/abap-mcp-adt-powerup) by Paek Seunghyun (MIT License, Copyright (c) 2026 Paek Seunghyun). Endpoints and response shapes were re-implemented in this project's own style; no code was copied wholesale. Parser tests use fixtures modelled on that project's fixtures.
