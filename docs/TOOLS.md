# ABAPKIT MCP tool reference

Generated from the tool catalog (`src/tools/catalog.ts`, `src/web/tools.ts`) for this release. Regenerate after changing a catalog entry; do not edit by hand.

- SAP ADT tools: **139** in the full catalog; **59** core tools plus **3** meta tools in lean mode (`--lean` or `ABAPKIT_LEAN_TOOLS=true`).
- Documentation, web and lint tools: **6**, no SAP connection needed, visible in both modes.
- Full mode exposes **145** tools; lean mode exposes **68** (core + meta + web).

Columns: **read/write** says whether the tool changes SAP (write) or only reads it. Write tools that change SAP objects take `transport` where the object is not local, and deletes require `confirm: true`. **Required args** are the fields that must be present; optional arguments are listed in the tool's `inputSchema` (`DescribeSapTool` in lean mode).

Lean mode: call a non-core tool with `CallSapTool { name, args }` after finding it with `ListSapTools` and `DescribeSapTool`.

## Contents

- [Search, navigation and object metadata](#search-navigation-and-object-metadata)
- [ABAP source objects (classes, programs, interfaces, function groups, includes)](#abap-source-objects-classes-programs-interfaces-function-groups-includes)
- [DDIC (tables, domains, data elements, structures)](#ddic-tables-domains-data-elements-structures)
- [Services (RAP, CDS, OData, DCL)](#services-rap-cds-odata-dcl)
- [Transports and packages](#transports-and-packages)
- [Runtime diagnostics and debugging](#runtime-diagnostics-and-debugging)
- [Quality checks and tests](#quality-checks-and-tests)
- [Messages and text elements](#messages-and-text-elements)
- [Enhancements](#enhancements)
- [Meta tools (lean mode)](#meta-tools-lean-mode)
- [Documentation, web and lint tools](#documentation-web-and-lint-tools)

## Search, navigation and object metadata

| Tool | Purpose | read/write | Access | Required args |
|---|---|---|---|---|
| `SearchObject` | Search for ABAP objects (classes, programs, interfaces, function modules, tables, etc.) | read | core | query |
| `CodeSearch` | Search ABAP SOURCE CODE for a term (the RS_ABAP_SOURCE_SCAN / ADT Code Search equivalent). | read | core | searchTerm |
| `GetObjectPackage` | Resolve the devclass (package) of a specific ABAP object via a TADIR lookup. | read | core | object_name |
| `GetTypeInfo` | Get type/data element information | read | lean via CallSapTool | type_name |
| `GetTransaction` | Get transaction code information | read | core | transaction_code |
| `WhereUsed` | Where-Used List — return every object that references the given class / interface / method / function module / table / structure / CDS view / data element / domain. | read | core | object_name |
| `GetDependencies` | Walk referenced custom Z*/Y* dependencies starting from an ABAP object to build context. | read | lean via CallSapTool | object_name |
| `GetNavigationTarget` | Resolve ADT Go-to-Definition (F3 / Ctrl+Click) navigation target for a symbol at line/column in source. | read | lean via CallSapTool | source_url, source, line |
| `GetElementInfo` | Retrieve ADT Element Info (F2 hover documentation & signature) for a symbol at line/column. | read | lean via CallSapTool | source_url, source, line |
| `GetCodeCompletion` | Retrieve ADT code completion proposals (Ctrl+Space) at line/column in ABAP/CDS/BDEF source. | read | lean via CallSapTool | source_url, source, line |
| `FormatSource` | Run SAP ABAP Pretty Printer (/sap/bc/adt/abapsource/prettyprinter/formatting) on source text (Shift+F1). | read | lean via CallSapTool | source |
| `GetAbapHelp` | Fetch ABAP Language Help (F1) HTML documentation for a keyword. | read | lean via CallSapTool | keyword |
| `GetInactiveObjects` | List all inactive ABAP repository objects for the current user (/sap/bc/adt/activation/inactiveobjects). | read | lean via CallSapTool | none |
| `GetObjectRevisions` | Fetch revision/version history feed for an ADT object URI. | read | lean via CallSapTool | object_uri |
| `GetActiveSource` | Fetch the active (?version=active) source code of an ADT object for Active vs. | read | lean via CallSapTool | object_uri |
| `GetObjectProperties` | Fetch full ADT object properties/attributes XML (name, type, description, package, owner, dates, language, version, software component, transport layer). | read | lean via CallSapTool | object_uri |
| `DiscoverObjectTypes` | Query /sap/bc/adt/discovery to list available ADT creation collections (href, title, accepted Content-Types) supported by this SAP system. | read | lean via CallSapTool | none |
| `CreateGenericAdtObject` | Create any ABAP Repository Object via a discovered /sap/bc/adt/... | write | lean via CallSapTool | collection_uri, content_type, body |
| `GetPackageContents` | [navigation] List the direct children of a package (subpackages and repository objects) via the ADT repository node structure. | read | lean via CallSapTool | package_name |
| `GetPackageTree` | [navigation] Recursive package tree: lists subpackages and their objects down to max_depth levels (1..3, default 2). | read | lean via CallSapTool | package_name |
| `GetObjectStructure` | [navigation] Object structure outline of one ADT object (classes: sections, methods, attributes, events; programs: forms, includes and their elements). | read | lean via CallSapTool | object_uri |
| `ListObjectsByType` | [navigation] List repository objects of one ADT object type matching a name pattern, optionally limited to one package. | read | lean via CallSapTool | object_type |
| `GetObjectVersionSource` | [navigation] Read one historical source version of an object. | read | lean via CallSapTool | version_uri |
| `GetSessionInfo` | [session] Show the current SAP session context: configured user, client, language, auth mode, host (no password), transport mode, and the HTTP status of one discovery probe. | read | lean via CallSapTool | none |

## ABAP source objects (classes, programs, interfaces, function groups, includes)

| Tool | Purpose | read/write | Access | Required args |
|---|---|---|---|---|
| `GetClass` | Retrieve ABAP class source code | read | core | class_name |
| `GetClassLocals` | Retrieve ABAP class local implementations (lcl_*), test classes, macros, or definitions | read | lean via CallSapTool | class_name |
| `GetProgram` | Retrieve ABAP program/report source code | read | core | program_name |
| `GetFunction` | Retrieve ABAP function module source code | read | core | function_name |
| `ModifyFunctionSource` | Modify the source code of an existing function module. | write | lean via CallSapTool | function_name, function_group, source_code |
| `GetInterface` | Retrieve ABAP interface source code | read | lean via CallSapTool | interface_name |
| `GetInclude` | Retrieve ABAP include source code | read | core | include_name |
| `GetFunctionGroup` | Retrieve function group information | read | lean via CallSapTool | function_group |
| `CreateClass` | Create a new ABAP class | write | core | class_name, description, package |
| `CreateClassFull` | Create a complete ABAP class with global class, local classes (lcl_*), and test classes (ltc_*). | write | lean via CallSapTool | class_name, source_code, description, package |
| `ModifyClassWithLocals` | Modify an existing ABAP class in ONE atomic operation: update BOTH the global class (source/main) AND the local classes (includes/implementations). | write | lean via CallSapTool | class_name, main_source, local_source |
| `ModifyClassSource` | Modify an ABAP class in ONE atomic call — replace the global class source (source/main) end-to-end. | write | lean via CallSapTool | class_name, source_code |
| `ModifyProgramSource` | Modify ABAP program OR include source code. | write | lean via CallSapTool | program_name, source_code |
| `ModifyInclude` | Modify an ABAP include source. | write | core | include_name, source_code |
| `ActivateClass` | Activate an ABAP class | write | core | class_name |
| `ActivateProgram` | Activate an ABAP program | write | core | program_name |
| `ActivateFunction` | Activate a function module | write | core | function_name |
| `ActivateObjects` | Activate multiple ABAP objects | write | core | object_uris |
| `DeleteObject` | Delete an ABAP object (USE WITH CAUTION) | write | lean via CallSapTool | object_uri, confirm |
| `PatchClassSource` | Apply find/replace patches to a class source WITHOUT round-tripping the full source. | write | core | class_name, patches |
| `SmartModifyClass` | Smart modify: Lock Modify Syntax Check Activate Unlock. | write | core | class_name, source_code |
| `SmartModifyProgram` | Smart modify: Lock Modify Syntax Check Activate Unlock. | write | core | program_name, source_code |
| `ReleaseLock` | Release a lock on an object (use after fixing errors returned by SmartModify) | write | core | object_uri |
| `ProposeAndDeploy` | Propose ABAP code changes and deploy after user confirmation. | write | lean via CallSapTool | object_type, object_name, source_code, package, description |
| `GetDeploymentStatus` | Check the status of an object (active version, last modified, etc.) | read | core | object_type, object_name |
| `GetClassMethod` | Get the source code of a single method from a class. | read | core | class_name, method_name |
| `ModifyClassMethod` | Modify ONE existing method inside a class — read-modify-write at method granularity, leaves the rest of the class untouched. | write | core | class_name, method_name, new_implementation |
| `ApplyHelperUpgrade` | Install / upgrade a single ABAP helper class on this SAP landscape. | write | lean via CallSapTool | name, source, version |
| `CreateFunctionGroup` | SAP ADT tool: CreateFunctionGroup | write | lean via CallSapTool | name, description, package |
| `CreateFunctionModule` | SAP ADT tool: CreateFunctionModule | write | lean via CallSapTool | function_name, function_group, description |
| `CreateProgram` | SAP ADT tool: CreateProgram | write | core | program_name, description, package |
| `CreateInclude` | SAP ADT tool: CreateInclude | write | core | include_name, description, package |
| `CreateInterface` | Create an ABAP interface (ZIF_*) in a package, optionally with its initial source. | write | lean via CallSapTool | interface_name, description, package |
| `ModifyInterfaceSource` | Replace the full source of an existing ABAP interface. | write | lean via CallSapTool | interface_name, source_code |

## DDIC (tables, domains, data elements, structures)

| Tool | Purpose | read/write | Access | Required args |
|---|---|---|---|---|
| `GetTable` | Retrieve database table definition. | read | core | table_name |
| `GetTableSource` | Retrieve database table DDL source (DEFINE TABLE ... | read | lean via CallSapTool | table_name |
| `GetTableContents` | Retrieve data from a database table | read | core | table_name |
| `QueryTable` | Read table rows with an optional WHERE filter and column list via ADT Data Preview freestyle SQL (READ-ONLY SELECT). | read | core | table_name |
| `GetStructure` | Get DDIC structure or class/interface structure. | read | lean via CallSapTool | object_name |
| `CreateDdicDomain` | Create + activate a DDIC domain in $TMP via the ZCL_AK_CREATE_DOMAIN helper (auto-installed on demand). | write | core | name, description, datatype, length |
| `CreateDdicDataElement` | Create + activate a DDIC data element in $TMP via ZCL_AK_CREATE_DATA_ELEMENT helper. | write | core | name, domain, description |
| `CreateDdicStructure` | Create + activate a DDIC structure in $TMP via ZCL_AK_CREATE_STRUCTURE helper. | write | core | name, description, fields |
| `CreateDdicTableType` | Create + activate a DDIC table type in $TMP via ZCL_AK_CREATE_TABLE_TYPE helper. | write | core | name, rowtype, description |
| `CreateDdicDbTable` | Create + activate a transparent DB table in $TMP via ZCL_AK_CREATE_DB_TABLE helper. | write | core | name, description, fields |
| `CreateDataElement` | Create a new data element (DDIC) | write | lean via CallSapTool | name, description, package |
| `CreateDomain` | Create a new domain (DDIC) | write | lean via CallSapTool | name, description, package, data_type |
| `ActivateDomain` | Activate a domain after creation | write | lean via CallSapTool | name |
| `ActivateDataElement` | Activate a data element after creation | write | lean via CallSapTool | name |
| `ActivateTable` | Activate a table after creation | write | lean via CallSapTool | name |
| `CreateStructure` | Create a new structure (DDIC) | write | lean via CallSapTool | name, description, package, components |
| `GetDomain` | Retrieve domain DDL source (DDIC) | read | lean via CallSapTool | name |
| `GetDataElement` | Retrieve data element DDL source (DDIC) | read | lean via CallSapTool | name |
| `GetDdicStructure` | Retrieve DDIC structure DDL source | read | lean via CallSapTool | name |
| `GetTableType` | Retrieve table type DDL source (DDIC) | read | lean via CallSapTool | name |
| `CreateTableType` | Create a new table type (DDIC) with line type reference | write | lean via CallSapTool | name, description, package, line_type |
| `CreateTable` | SAP ADT tool: CreateTable | write | core | table_name, description, package |
| `ModifyTable` | SAP ADT tool: ModifyTable | write | core | table_name |

## Services (RAP, CDS, OData, DCL)

| Tool | Purpose | read/write | Access | Required args |
|---|---|---|---|---|
| `PreviewCdsData` | Preview data from a CDS view. | read | lean via CallSapTool | cds_view |
| `TestServiceBinding` | Test a RAP service binding's OData V4 endpoint end-to-end. | read (executes code or checks) | lean via CallSapTool | binding_name |
| `CreateBehaviorImplementation` | Create a complete RAP behavior implementation class for a given BDEF in ONE call. | write | core | bdef_name |
| `ActivateCDS` | Activate a CDS view after creation | write | lean via CallSapTool | name |
| `GetCDS` | Get the DDL source code of an existing CDS view. | read | core | name |
| `GetBehaviorDefinition` | Get behavior definition (BDEF) source for a CDS view | read | core | cds_name |
| `GetServiceDefinition` | Get service definition source | read | core | service_name |
| `GetServiceBinding` | Get service binding metadata | read | core | binding_name |
| `ModifyCdsSource` | SAP ADT tool: ModifyCdsSource | write | core | name, source_code |
| `CreateCDS` | SAP ADT tool: CreateCDS | write | core | name, description, package, ddl_source |
| `ModifyServiceDefinition` | SAP ADT tool: ModifyServiceDefinition | write | core | name, source |
| `ModifyBehaviorDefinition` | SAP ADT tool: ModifyBehaviorDefinition | write | core | name, source |
| `CreateBehaviorDefinition` | SAP ADT tool: CreateBehaviorDefinition | write | core | name, description, package |
| `CreateServiceDefinition` | SAP ADT tool: CreateServiceDefinition | write | core | name, description, package, sdef_source |
| `CreateServiceBinding` | SAP ADT tool: CreateServiceBinding | write | core | name, description, package, service_definition |
| `PublishServiceBinding` | Publish an active OData V4 or V2 Service Binding locally (auto-detects V4/V2). | write | core | binding_name |
| `UnpublishServiceBinding` | Unpublish an OData V4 or V2 Service Binding locally (auto-detects V4/V2). | write | lean via CallSapTool | binding_name |
| `DeleteServiceBinding` | Unpublish (if published) and delete a Service Binding. | write | lean via CallSapTool | binding_name, confirm |
| `CreateMetadataExtension` | Create a CDS Metadata Extension (DDLX/EX) for separating @UI annotations from projection views. | write | core | name, description, package |
| `ModifyMetadataExtension` | Update source code of an existing CDS Metadata Extension (DDLX/EX). | write | core | name, source_code |
| `GetMetadataExtension` | Read source code of a CDS Metadata Extension (DDLX/EX). | read | core | name |
| `CreateDcl` | Create an Access Control (DCLS/DL) for CDS authorization. | write | core | name, description, package |
| `ModifyDcl` | Update source code of an existing Access Control (DCLS/DL). | write | core | name, source_code |
| `GetDcl` | Read source code of an Access Control (DCLS/DL). | read | core | name |

## Transports and packages

| Tool | Purpose | read/write | Access | Required args |
|---|---|---|---|---|
| `GetPackage` | Retrieve package contents (list objects in package). | read | core | package_name |
| `GetTransports` |  | read | core | none |
| `CreateTransport` | Create a new transport request — workbench (K) or customizing (W). | write | core | description |
| `ReleaseTransport` | Release a modifiable transport request or task. | write | lean via CallSapTool | transport |
| `DeleteTransport` | Delete an empty/modifiable transport request or task. | write | lean via CallSapTool | transport |
| `CreatePackage` | Create a new ABAP package (DEVC/K) — local ($*) or transportable. | write | lean via CallSapTool | package_name |

## Runtime diagnostics and debugging

| Tool | Purpose | read/write | Access | Required args |
|---|---|---|---|---|
| `CreateRunnerClass` | Create a RUNNABLE ABAP Cloud class (executable via F9 in Eclipse). | write | core | class_name, description, package |
| `RunClass` | Execute a class that implements IF_OO_ADT_CLASSRUN — the ADT F9 equivalent. | read (executes code or checks) | core | class_name |
| `ListBreakpoints` | List active ADT debugger breakpoints for the current SAP user. | read | lean via CallSapTool | none |
| `GetDumpDetail` | Fetch recent ST22 short dumps (exception class, title, summary) from SAP. | read | lean via CallSapTool | none |
| `SetBreakpoint` | Set an ADT debugger line breakpoint with an optional condition. | write | lean via CallSapTool | object_uri, line |
| `DeleteBreakpoint` | Delete an active ADT debugger breakpoint by ID. | write | lean via CallSapTool | breakpoint_id |
| `GetCallStack` | Fetch the active ADT debugger call stack frames. | read | lean via CallSapTool | none |
| `InspectVariables` | Inspect debugger variable values for an active ADT debug session. | read | lean via CallSapTool | none |
| `GetDumpFullDetail` | Fetch full ST22 short dump details (exception class, failing line, stack trace, text) for a recent dump. | read | lean via CallSapTool | none |
| `GetDebugSession` | List active or waiting ADT debugger listener sessions. | read | lean via CallSapTool | none |
| `StepDebugger` | Control an active ADT debugger session (stepInto, stepOver, stepReturn, continue, terminate). | write | lean via CallSapTool | action |
| `AnalyzeRuntimeError` | Run a combined runtime error diagnostic (latest ST22 dump detail + active breakpoints + optional CheckSyntax). | read | lean via CallSapTool | none |
| `ListRuntimeDumps` | [runtime] List ABAP short dumps (ST22) from the ADT runtime dump feed, newest first. | read | lean via CallSapTool | none |
| `GetRuntimeDumpById` | [runtime] Fetch the full ST22 short dump text for one dump id (as returned by ListRuntimeDumps). | read | lean via CallSapTool | dump_id |
| `ListRuntimeSystemMessages` | [runtime] List system messages from the ADT runtime feed (SAP system-wide announcements such as downtime or maintenance notices) with id, title, category, author and timestamp. | read | lean via CallSapTool | none |

## Quality checks and tests

| Tool | Purpose | read/write | Access | Required args |
|---|---|---|---|---|
| `CheckSyntax` | Check syntax of an ABAP object | read (executes code or checks) | core | object_uri |
| `RunAtcCheck` | Run ABAP Test Cockpit (ATC) checks on an ABAP object URI and return findings XML. | read (executes code or checks) | lean via CallSapTool | object_uri |
| `RunUnitTests` | Run ABAP Unit tests on an object URI and return test verdicts. | read (executes code or checks) | lean via CallSapTool | object_uri |
| `BuildAndVerify` | Closed-loop build & verify pipeline: Lock -> PUT -> Activate -> (?version=active diff) -> CheckSyntax -> RunAtcCheck -> RunUnitTests. | write | lean via CallSapTool | object_name, source_code |
| `CheckReleaseContract` | Check an SAP object's ABAP language versions and Clean Core release contract (C1/C2/VDM lifecycle). | read | lean via CallSapTool | object_name |
| `ValidateObjectName` | [name check] Check whether an object name is valid and available before creating it (ADT name validation: name rules, existence, package and description). | read | lean via CallSapTool | object_type, name |

## Messages and text elements

| Tool | Purpose | read/write | Access | Required args |
|---|---|---|---|---|
| `GetTextElements` | Read Text Elements (text symbols / selection texts) XML for a Class or Program. | read | lean via CallSapTool | object_type, name |
| `ModifyTextElements` | Update Text Elements XML for a Class or Program using ADT lock/PUT/unlock. | write | lean via CallSapTool | object_type, name, body |
| `GetMessageClass` | Read an ABAP Message Class (MSAG) XML definition. | read | lean via CallSapTool | name |
| `CreateMessageClass` | Create an ABAP Message Class (MSAG/N). | write | lean via CallSapTool | name, description, package |
| `ModifyMessageClass` | Update an ABAP Message Class (MSAG) XML definition. | write | lean via CallSapTool | name, body |

## Enhancements

| Tool | Purpose | read/write | Access | Required args |
|---|---|---|---|---|
| `GetEnhancementSpot` | [enhancement] Read an enhancement spot definition (ADT enhancement spot XML: spot name, enhancement sections and their metadata). | read | lean via CallSapTool | spot_name |
| `GetEnhancementImplementation` | [enhancement] Read the source of an enhancement implementation inside an enhancement spot (ADT source main). | read | lean via CallSapTool | spot_name, implementation_name |

## Meta tools (lean mode)

| Tool | Purpose | read/write | Access | Required args |
|---|---|---|---|---|
| `ListSapTools` | List the full SAP ADT tool catalog (names + descriptions). | read | meta (always visible in lean mode) | none |
| `DescribeSapTool` | Return the input parameters (JSON schema) for a named SAP ADT tool. | read | meta (always visible in lean mode) | name |
| `CallSapTool` | Invoke any SAP ADT tool by name with its arguments. | read | meta (always visible in lean mode) | name |

## Documentation, web and lint tools

| Tool | Purpose | read/write | Access | Required args |
|---|---|---|---|---|
| `SapHelpSearch` | Search the official SAP Help Portal (ABAP keyword docs, ABAP Cloud / RAP / CDS / ADT guides). | read (no SAP connection) | web/doc (always visible) | query |
| `SapHelpFetch` | Fetch one SAP Help Portal topic (help.sap.com/docs/... | read (no SAP connection) | web/doc (always visible) | url |
| `SapCommunitySearch` | Search SAP Community posts (error messages, dumps, workarounds, known issues). | read (no SAP connection) | web/doc (always visible) | query |
| `WebFetch` | Fetch a public documentation page and return it as Markdown. | read (no SAP connection) | web/doc (always visible) | url |
| `AbapFeatureMatrix` | Look up whether an ABAP language feature is available in a given release (software-heroes ABAP feature matrix). | read (no SAP connection) | web/doc (always visible) | query |
| `AbapLint` | Statically check ABAP source locally with abaplint (syntax, naming, unused variables, ABAP Cloud rules). | read (no SAP connection) | web/doc (always visible) | code |
