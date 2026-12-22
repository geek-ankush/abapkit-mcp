import type { ToolDefinition } from "../types.js";

/** All 119 SAP ADT tools matching the analyzed abap-mcp-server catalog plus BuildAndVerify, deep debugger, ServiceBinding, DDLX, DCLS & Clean Core tools. */
export const ALL_TOOLS: ToolDefinition[] = [
  {
    "name": "SearchObject",
    "description": "Search for ABAP objects (classes, programs, interfaces, function modules, tables, etc.)",
    "inputSchema": {
      "type": "object",
      "properties": {
        "query": {
          "type": "string",
          "description": "Search query (e.g., ZCL_*, Z_REPORT, CL_ABAP_*)"
        },
        "maxResults": {
          "type": "number",
          "description": "Maximum number of results (default: 100)"
        }
      },
      "required": [
        "query"
      ]
    }
  },
  {
    "name": "CodeSearch",
    "description": "Search ABAP SOURCE CODE for a term (the RS_ABAP_SOURCE_SCAN / ADT Code Search equivalent). Unlike SearchObject (which matches object names), this scans inside source code — e.g. find every \"CALL FUNCTION ... DESTINATION\" across a set of classes. Returns only matching lines with object name + line number. Scope it with objectNamePattern and/or packageName to keep it fast.",
    "inputSchema": {
      "type": "object",
      "properties": {
        "searchTerm": {
          "type": "string",
          "description": "Text or regex to find in source code (e.g. \"DESTINATION\", \"CALL FUNCTION\", \"GET_EXISTENCE_FOR_VIEW\"). ALIAS-TOLERANT: also accepted as `term`, `pattern`, `query`, or `q`."
        },
        "objectNamePattern": {
          "type": "string",
          "description": "Restrict to objects whose name matches this pattern (e.g. \"Z*IMPL\", \"ZCL_*\"). Defaults to \"Z*\" in fallback mode. Also accepts `namePattern`."
        },
        "packageName": {
          "type": "string",
          "description": "Restrict to a development package (e.g. \"ZCRM_BSP\"). Also accepts `package`, `devclass`, `pkg`."
        },
        "objectType": {
          "type": "string",
          "description": "Restrict to an ADT object type (e.g. \"CLAS/OC\", \"PROG/P\")."
        },
        "maxResults": {
          "type": "number",
          "description": "Maximum number of matching lines to return (default: 100)."
        },
        "caseSensitive": {
          "type": "boolean",
          "description": "Case-sensitive match (default: false)."
        }
      },
      "required": [
        "searchTerm"
      ]
    }
  },
  {
    "name": "GetClass",
    "description": "Retrieve ABAP class source code",
    "inputSchema": {
      "type": "object",
      "properties": {
        "class_name": {
          "type": "string",
          "description": "Name of the ABAP class (e.g., ZCL_MY_CLASS)"
        }
      },
      "required": [
        "class_name"
      ]
    }
  },
  {
    "name": "GetClassLocals",
    "description": "Retrieve ABAP class local implementations (lcl_*), test classes, macros, or definitions",
    "inputSchema": {
      "type": "object",
      "properties": {
        "class_name": {
          "type": "string",
          "description": "Name of the ABAP class (e.g., ZCL_MY_CLASS)"
        },
        "include_type": {
          "type": "string",
          "enum": [
            "implementations",
            "testclasses",
            "macros",
            "definitions"
          ],
          "description": "Type of local includes to retrieve (default: implementations)"
        }
      },
      "required": [
        "class_name"
      ]
    }
  },
  {
    "name": "GetProgram",
    "description": "Retrieve ABAP program/report source code",
    "inputSchema": {
      "type": "object",
      "properties": {
        "program_name": {
          "type": "string",
          "description": "Name of the ABAP program (e.g., Z_MY_REPORT)"
        }
      },
      "required": [
        "program_name"
      ]
    }
  },
  {
    "name": "GetFunction",
    "description": "Retrieve ABAP function module source code",
    "inputSchema": {
      "type": "object",
      "properties": {
        "function_name": {
          "type": "string",
          "description": "Name of the function module"
        }
      },
      "required": [
        "function_name"
      ]
    }
  },
  {
    "name": "ModifyFunctionSource",
    "description": "Modify the source code of an existing function module. Use modern inline parameter syntax: `FUNCTION name\\\n  IMPORTING VALUE(p) TYPE t\\\n  EXPORTING VALUE(p) TYPE t.\\\n  body.\\\nENDFUNCTION.` Do NOT use `*\"` comment blocks — ABAP Cloud-Ready systems reject them with \"Parameter comment blocks are not allowed\". To preserve an existing parameter: include it in the inline signature.",
    "inputSchema": {
      "type": "object",
      "properties": {
        "function_name": {
          "type": "string",
          "description": "Name of the function module"
        },
        "function_group": {
          "type": "string",
          "description": "Function group name"
        },
        "source_code": {
          "type": "string",
          "description": "New ABAP source code"
        },
        "transport": {
          "type": "string",
          "description": "Transport request number"
        }
      },
      "required": [
        "function_name",
        "function_group",
        "source_code"
      ]
    }
  },
  {
    "name": "GetInterface",
    "description": "Retrieve ABAP interface source code",
    "inputSchema": {
      "type": "object",
      "properties": {
        "interface_name": {
          "type": "string",
          "description": "Name of the interface (e.g., ZIF_MY_INTERFACE)"
        }
      },
      "required": [
        "interface_name"
      ]
    }
  },
  {
    "name": "GetTable",
    "description": "Retrieve database table definition. 2026-08-02: auto-falls-back to GetTableSource then to QueryTable metadata if the ADT metadata endpoint 404s (some TABL/DT and customizing tables have no direct endpoint). Callers should NEVER need to retry with a different tool — this one will return the best available shape or explain what was tried.",
    "inputSchema": {
      "type": "object",
      "properties": {
        "table_name": {
          "type": "string",
          "description": "Name of the table (e.g., MARA, ZMY_TABLE)"
        }
      },
      "required": [
        "table_name"
      ]
    }
  },
  {
    "name": "GetTableSource",
    "description": "Retrieve database table DDL source (DEFINE TABLE ... clause). Use this when you need the editable text source rather than the metadata returned by GetTable. 2026-08-02: auto-falls-back to GetTable metadata then to QueryTable metadata if the source endpoint 404s.",
    "inputSchema": {
      "type": "object",
      "properties": {
        "table_name": {
          "type": "string",
          "description": "Name of the table (e.g., ZMY_TABLE)"
        }
      },
      "required": [
        "table_name"
      ]
    }
  },
  {
    "name": "GetTableContents",
    "description": "Retrieve data from a database table",
    "inputSchema": {
      "type": "object",
      "properties": {
        "table_name": {
          "type": "string",
          "description": "Name of the table"
        },
        "max_rows": {
          "type": "number",
          "description": "Maximum rows to return (default: 100)"
        }
      },
      "required": [
        "table_name"
      ]
    }
  },
  {
    "name": "QueryTable",
    "description": "Read table rows with an optional WHERE filter and column list via ADT Data Preview freestyle SQL (READ-ONLY SELECT). Use this when GetTableContents is not enough — i.e. to filter to specific rows or read fields it omits. Example: table_name=\"BSPC_DL_XMLCONT\", where_clause=\"crm_appl_name = 'ZFACTSHEET_N'\" reads the CRM WebClient UI configuration XML for that application.",
    "inputSchema": {
      "type": "object",
      "properties": {
        "table_name": {
          "type": "string",
          "description": "Table name"
        },
        "where_clause": {
          "type": "string",
          "description": "Optional OpenSQL WHERE condition, e.g. crm_appl_name = 'ZFACTSHEET_N'"
        },
        "columns": {
          "type": "string",
          "description": "Optional comma-separated column list (default: *)"
        },
        "max_rows": {
          "type": "number",
          "description": "Maximum rows (default: 100)"
        }
      },
      "required": [
        "table_name"
      ]
    }
  },
  {
    "name": "PreviewCdsData",
    "description": "Preview data from a CDS view. Use this to see actual data rows from CDS views (e.g., /DMO/I_Travel_ANA, ZI_MyEntity). This is the CDS equivalent of Data Preview in Eclipse ADT.",
    "inputSchema": {
      "type": "object",
      "properties": {
        "cds_view": {
          "type": "string",
          "description": "CDS view name (e.g., /DMO/I_Travel_ANA, ZI_FLIGHT)"
        },
        "max_rows": {
          "type": "number",
          "description": "Maximum rows to return (default: 100)"
        }
      },
      "required": [
        "cds_view"
      ]
    }
  },
  {
    "name": "GetPackage",
    "description": "Retrieve package contents (list objects in package). If you need to find the package OF A SPECIFIC OBJECT you are editing, use GetObjectPackage instead — that queries TADIR by object name and returns the exact devclass. GetPackage is for browsing what is IN a package, not resolving one.",
    "inputSchema": {
      "type": "object",
      "properties": {
        "package_name": {
          "type": "string",
          "description": "Name of the package (e.g., $TMP, ZMY_PACKAGE)"
        }
      },
      "required": [
        "package_name"
      ]
    }
  },
  {
    "name": "GetObjectPackage",
    "description": "Resolve the devclass (package) of a specific ABAP object via a TADIR lookup. Deterministic — pass the object name (any Z-prefixed ABAP object: program, class, include, function group, table, structure, etc.) and receive back { devclass, author, object_type_hint }. Use this instead of guessing package names with GetPackage. Returns { found: false } when the object does not exist in TADIR.",
    "inputSchema": {
      "type": "object",
      "properties": {
        "object_name": {
          "type": "string",
          "description": "Exact object name, e.g. ZMCT_ZPCI_UPLOAD_FRM or ZCL_MY_CLASS"
        }
      },
      "required": [
        "object_name"
      ]
    }
  },
  {
    "name": "GetStructure",
    "description": "Get DDIC structure or class/interface structure. 2026-08-02: auto-falls-back to GetTable then QueryTable metadata if the primary endpoint 404s.",
    "inputSchema": {
      "type": "object",
      "properties": {
        "object_name": {
          "type": "string",
          "description": "Name of the structure/class/interface"
        }
      },
      "required": [
        "object_name"
      ]
    }
  },
  {
    "name": "GetInclude",
    "description": "Retrieve ABAP include source code",
    "inputSchema": {
      "type": "object",
      "properties": {
        "include_name": {
          "type": "string",
          "description": "Name of the include"
        }
      },
      "required": [
        "include_name"
      ]
    }
  },
  {
    "name": "GetFunctionGroup",
    "description": "Retrieve function group information",
    "inputSchema": {
      "type": "object",
      "properties": {
        "function_group": {
          "type": "string",
          "description": "Name of the function group"
        }
      },
      "required": [
        "function_group"
      ]
    }
  },
  {
    "name": "GetTypeInfo",
    "description": "Get type/data element information",
    "inputSchema": {
      "type": "object",
      "properties": {
        "type_name": {
          "type": "string",
          "description": "Name of the type or data element"
        }
      },
      "required": [
        "type_name"
      ]
    }
  },
  {
    "name": "GetTransaction",
    "description": "Get transaction code information",
    "inputSchema": {
      "type": "object",
      "properties": {
        "transaction_code": {
          "type": "string",
          "description": "Transaction code (e.g., SE80, MM01)"
        }
      },
      "required": [
        "transaction_code"
      ]
    }
  },
  {
    "name": "GetTransports",
    "description": "",
    "inputSchema": {
      "type": "object",
      "properties": {
        "package": {
          "type": "string",
          "description": "Target package / devclass (e.g., ZCA, ZTEST). If omitted, the tool auto-discovers a Z* package."
        },
        "object_uri": {
          "type": "string",
          "description": "Optional ADT object URI for context (e.g., /sap/bc/adt/oo/classes/zcl_test/source/main)."
        }
      }
    }
  },
  {
    "name": "CreateTransport",
    "description": "Create a new transport request — workbench (K) or customizing (W).\nOnly `description` is required.\n\nTYPE — pass `request_type` to control what SAP creates:\n    'K' = workbench request (default). Use for CODE, CLASSES, DDIC objects,\n    ABAP programs, includes, function groups, CDS, RAP artifacts.\n    'W' = customizing request. Use for SPRO table content, IMG activities,\n    CRMC_/T-table/TV*/TC* customizing writes, any table-content change\n    routed through customizing (not workbench).\n\nWhen called from a customizing operation (via sap-onprem apply_customizing_entry\nor any SPRO write), you MUST pass `request_type: 'W'` — a workbench request\nwill fail or transport inconsistently for customizing tables.\n\nPackage is OPTIONAL — defaults to $TMP (creates a valid transport on the\nuser's default layer). Only pass `package` when routing to a specific\ncustomer package layer is required.",
    "inputSchema": {
      "type": "object",
      "properties": {
        "description": {
          "type": "string",
          "description": "Description for the transport request. REQUIRED."
        },
        "request_type": {
          "type": "string",
          "enum": [
            "K",
            "W"
          ],
          "description": "'K' = workbench (default, for code/DDIC). 'W' = customizing (REQUIRED for SPRO / table-content writes)."
        },
        "package": {
          "type": "string",
          "description": "Optional SAP package name (e.g., ZCRM7, ZTEST). If omitted, defaults to $TMP — usually fine. Only specify to route to a particular customer layer."
        },
        "object_ref": {
          "type": "string",
          "description": "Optional ADT URI reference to the object being transported (e.g., /sap/bc/adt/oo/classes/zcl_test)"
        },
        "transport_layer": {
          "type": "string",
          "description": "Optional transport layer"
        }
      },
      "required": [
        "description"
      ]
    }
  },
  {
    "name": "CreateDdicDomain",
    "description": "Create + activate a DDIC domain in $TMP via the ZCL_AK_CREATE_DOMAIN helper (auto-installed on demand).\nBypasses ADT's DDIC-create REST endpoints which are unreliable on ECC / CRM 7.0 / older on-prem.\nCalls SAP-blessed DDIF_DOMA_PUT + DDIF_DOMA_ACTIVATE via runner-class. Optional fixed values with VALPOS auto-sequenced.",
    "inputSchema": {
      "type": "object",
      "properties": {
        "name": {
          "type": "string",
          "description": "Domain name (Z-prefix), e.g. ZORI_STATUS"
        },
        "description": {
          "type": "string"
        },
        "datatype": {
          "type": "string",
          "description": "DDIC data type: CHAR, NUMC, DEC, INT4, DATS, TIMS, STRG, RAW, etc."
        },
        "length": {
          "type": "integer",
          "description": "Domain length in characters/digits"
        },
        "decimals": {
          "type": "integer",
          "description": "Decimals (only for DEC/QUAN/CURR)"
        },
        "fixed_values": {
          "type": "array",
          "items": {
            "type": "object",
            "properties": {
              "value": {
                "type": "string"
              },
              "text": {
                "type": "string"
              }
            },
            "required": [
              "value",
              "text"
            ]
          },
          "description": "Optional fixed-value list; VALPOS auto-sequenced. Sets VALEXI=X."
        }
      },
      "required": [
        "name",
        "description",
        "datatype",
        "length"
      ]
    }
  },
  {
    "name": "CreateDdicDataElement",
    "description": "Create + activate a DDIC data element in $TMP via ZCL_AK_CREATE_DATA_ELEMENT helper. Wraps DDIF_DTEL_PUT + DDIF_DTEL_ACTIVATE. Data element MUST reference an existing domain.",
    "inputSchema": {
      "type": "object",
      "properties": {
        "name": {
          "type": "string",
          "description": "Data element name (Z-prefix)"
        },
        "domain": {
          "type": "string",
          "description": "Referenced domain name (must exist + be active)"
        },
        "description": {
          "type": "string"
        },
        "short_label": {
          "type": "string",
          "description": "SCRTEXT_S (up to 10 chars)"
        },
        "med_label": {
          "type": "string",
          "description": "SCRTEXT_M (up to 15 chars)"
        },
        "long_label": {
          "type": "string",
          "description": "SCRTEXT_L (up to 20 chars)"
        }
      },
      "required": [
        "name",
        "domain",
        "description"
      ]
    }
  },
  {
    "name": "CreateDdicStructure",
    "description": "Create + activate a DDIC structure in $TMP via ZCL_AK_CREATE_STRUCTURE helper. Wraps DDIF_TABL_PUT (TABCLASS=INTTAB) + DDIF_TABL_ACTIVATE with EXCOMMIT=' '. Fields can reference existing data elements OR carry inline primitive types.",
    "inputSchema": {
      "type": "object",
      "properties": {
        "name": {
          "type": "string",
          "description": "Structure name (Z-prefix)"
        },
        "description": {
          "type": "string"
        },
        "fields": {
          "type": "array",
          "items": {
            "type": "object",
            "properties": {
              "fieldname": {
                "type": "string"
              },
              "keyflag": {
                "type": "boolean",
                "description": "Key field (not typical for structures)"
              },
              "rollname": {
                "type": "string",
                "description": "Data element reference (recommended)"
              },
              "datatype": {
                "type": "string",
                "description": "Inline: CHAR/NUMC/DEC etc. Only if no rollname."
              },
              "leng": {
                "type": "integer"
              },
              "decimals": {
                "type": "integer"
              }
            },
            "required": [
              "fieldname"
            ]
          }
        }
      },
      "required": [
        "name",
        "description",
        "fields"
      ]
    }
  },
  {
    "name": "CreateDdicTableType",
    "description": "Create + activate a DDIC table type in $TMP via ZCL_AK_CREATE_TABLE_TYPE helper. Wraps DDIF_TTYP_PUT + DDIF_TTYP_ACTIVATE. Rowtype must reference an existing structure or table.",
    "inputSchema": {
      "type": "object",
      "properties": {
        "name": {
          "type": "string",
          "description": "Table type name (Z-prefix)"
        },
        "rowtype": {
          "type": "string",
          "description": "Structure or table name for row type"
        },
        "description": {
          "type": "string"
        },
        "key_kind": {
          "type": "string",
          "enum": [
            "N",
            "U"
          ],
          "description": "N=non-unique (default), U=unique"
        },
        "access_mode": {
          "type": "string",
          "enum": [
            "S",
            "T",
            "H"
          ],
          "description": "S=standard (default), T=sorted, H=hashed"
        }
      },
      "required": [
        "name",
        "rowtype",
        "description"
      ]
    }
  },
  {
    "name": "CreateDdicDbTable",
    "description": "Create + activate a transparent DB table in $TMP via ZCL_AK_CREATE_DB_TABLE helper. Wraps DDIF_TABL_PUT (TABCLASS=TRANSP) with technical settings (DD09L) + DDIF_TABL_ACTIVATE with EXCOMMIT=' '.\nAuto-prepends MANDT as first key field if not provided.",
    "inputSchema": {
      "type": "object",
      "properties": {
        "name": {
          "type": "string",
          "description": "Table name (Z-prefix)"
        },
        "description": {
          "type": "string"
        },
        "fields": {
          "type": "array",
          "items": {
            "type": "object",
            "properties": {
              "fieldname": {
                "type": "string"
              },
              "keyflag": {
                "type": "boolean"
              },
              "rollname": {
                "type": "string"
              },
              "datatype": {
                "type": "string"
              },
              "leng": {
                "type": "integer"
              },
              "decimals": {
                "type": "integer"
              }
            },
            "required": [
              "fieldname"
            ]
          }
        },
        "data_class": {
          "type": "string",
          "description": "APPL0=master (default), APPL1=trans, APPL2=org+cust"
        },
        "size_cat": {
          "type": "string",
          "description": "Size category 0-N (default 0)"
        },
        "buffered": {
          "type": "boolean",
          "description": "Allow table buffering (default false)"
        }
      },
      "required": [
        "name",
        "description",
        "fields"
      ]
    }
  },
  {
    "name": "CreateClass",
    "description": "Create a new ABAP class",
    "inputSchema": {
      "type": "object",
      "properties": {
        "class_name": {
          "type": "string",
          "description": "Name of the class (e.g., ZCL_MY_CLASS)"
        },
        "description": {
          "type": "string",
          "description": "Short description of the class"
        },
        "package": {
          "type": "string",
          "description": "Package name (e.g., $TMP, ZMY_PACKAGE)"
        },
        "transport": {
          "type": "string",
          "description": "Transport request number (required for non-$TMP)"
        }
      },
      "required": [
        "class_name",
        "description",
        "package"
      ]
    }
  },
  {
    "name": "CreateRunnerClass",
    "description": "Create a RUNNABLE ABAP Cloud class (executable via F9 in Eclipse). ABAP Cloud has no classic REPORT/PROGRAM — runnable code lives in classes that implement IF_OO_ADT_CLASSRUN. This tool generates the correct boilerplate (INTERFACES if_oo_adt_classrun + METHOD if_oo_adt_classrun~main with full interface-prefixed name) every time, so F9 always works. Use this whenever the user asks for a \"program\", \"script\", \"test runner\", \"data inserter\", or any executable code that needs to be run via F9 — NEVER use mcp_create_class_full for runnable scripts (the AI gets the interface-binding wrong).",
    "inputSchema": {
      "type": "object",
      "properties": {
        "class_name": {
          "type": "string",
          "description": "Name of the runner class (e.g., ZCL_INSERT_DEMO_DATA)"
        },
        "description": {
          "type": "string",
          "description": "Short description (max 60 chars)"
        },
        "package": {
          "type": "string",
          "description": "Package name"
        },
        "run_logic": {
          "type": "string",
          "description": "ABAP code for the body of the main method. Has access to `out` (cl_demo_output) for console output. Optional — defaults to a smoke-test stub."
        },
        "transport": {
          "type": "string",
          "description": "Transport request"
        },
        "language_version": {
          "type": "string",
          "enum": [
            "cloudDevelopment",
            "standard",
            "keyUser"
          ],
          "description": "ABAP language version (default: cloudDevelopment for ABAP Cloud envs, standard otherwise)"
        }
      },
      "required": [
        "class_name",
        "description",
        "package"
      ]
    }
  },
  {
    "name": "RunClass",
    "description": "Execute a class that implements IF_OO_ADT_CLASSRUN — the ADT F9 equivalent. Returns the class's WRITE-line output verbatim as plain text. USE THIS to trigger seed/data-generation classes after CreateRunnerClass, so the full \"prompt   live seeded app\" flow completes with zero manual F9 in Eclipse. Class MUST implement IF_OO_ADT_CLASSRUN (CreateRunnerClass always does; CreateClass may not). On failure surfaces CLASSRUN_FAILED with the SAP-native error. Works on ABAP Cloud, on-prem NW ABAP, and S/4 identically.",
    "inputSchema": {
      "type": "object",
      "properties": {
        "class_name": {
          "type": "string",
          "description": "Name of the class to execute (must implement IF_OO_ADT_CLASSRUN)"
        }
      },
      "required": [
        "class_name"
      ]
    }
  },
  {
    "name": "TestServiceBinding",
    "description": "Test a RAP service binding's OData V4 endpoint end-to-end. Reads the SRVB metadata to derive the runtime URL, fetches the service document and $metadata, and reads sample rows from each entity set. Returns a human-readable summary with results, sample data, and clear error guidance (e.g., \"publish via /IWFND/V4_ADMIN\" for unpublished services). Call this AFTER CreateServiceBinding to verify the service is reachable and live.",
    "inputSchema": {
      "type": "object",
      "properties": {
        "binding_name": {
          "type": "string",
          "description": "Name of the service binding to test (e.g., ZSB_ORI_DEMO)"
        },
        "top_per_entity": {
          "type": "number",
          "description": "Max rows to fetch per entity set (default 3)"
        }
      },
      "required": [
        "binding_name"
      ]
    }
  },
  {
    "name": "CreateBehaviorImplementation",
    "description": "Create a complete RAP behavior implementation class for a given BDEF in ONE call. Reads the BDEF, parses its declarations (alias, auth, determinations, managed/unmanaged), and generates the matching class with: behavior pool header (ABSTRACT FINAL FOR BEHAVIOR OF <view>), correct abapLanguageVersion, lhc_<alias> with method declarations + permissive stubs for auth/determinations, lsc_<alias> saver for managed+persistent BDEFs. Activates the class and re-activates the BDEF. This is the celebrity-grade single-call generator — call this AFTER CreateBehaviorDefinition instead of trying to write the class source manually.",
    "inputSchema": {
      "type": "object",
      "properties": {
        "bdef_name": {
          "type": "string",
          "description": "Name of the existing BDEF (e.g., ZI_ORI_DEMO)"
        },
        "package": {
          "type": "string",
          "description": "Target package for the class. Optional — derived from BDEF if omitted."
        },
        "transport": {
          "type": "string",
          "description": "Transport request (optional)"
        }
      },
      "required": [
        "bdef_name"
      ]
    }
  },
  {
    "name": "CreateClassFull",
    "description": "Create a complete ABAP class with global class, local classes (lcl_*), and test classes (ltc_*).\n\nAutomatically handles the full workflow:\n1. Creates the class shell in SAP\n2. Deploys global class to /source/main\n3. Deploys local classes (lcl_*) to /includes/implementations\n4. Deploys test classes (ltc_*) to /includes/testclasses\n5. Activates the complete class\n\nJust send ALL code - backend auto-splits by type and deploys in correct order.",
    "inputSchema": {
      "type": "object",
      "properties": {
        "class_name": {
          "type": "string",
          "description": "Name of the class (e.g., ZCL_MY_CLASS)"
        },
        "source_code": {
          "type": "string",
          "description": "Complete source code including global class, local classes (lcl_*), and test classes (ltc_*). Backend will auto-split."
        },
        "description": {
          "type": "string",
          "description": "Short description of the class"
        },
        "package": {
          "type": "string",
          "description": "Package name (e.g., $TMP, ZMY_PACKAGE)"
        },
        "transport": {
          "type": "string",
          "description": "Transport request number (required for non-$TMP)"
        }
      },
      "required": [
        "class_name",
        "source_code",
        "description",
        "package"
      ]
    }
  },
  {
    "name": "CreateDataElement",
    "description": "Create a new data element (DDIC)",
    "inputSchema": {
      "type": "object",
      "properties": {
        "name": {
          "type": "string",
          "description": "Name of the data element (e.g., ZDE_MY_FIELD)"
        },
        "description": {
          "type": "string",
          "description": "Short description"
        },
        "package": {
          "type": "string",
          "description": "Package name"
        },
        "domain_name": {
          "type": "string",
          "description": "Domain to reference (optional if data_type specified)"
        },
        "data_type": {
          "type": "string",
          "description": "Built-in type like CHAR, NUMC, INT4 (optional if domain specified)"
        },
        "length": {
          "type": "number",
          "description": "Length for CHAR/NUMC types"
        },
        "decimals": {
          "type": "number",
          "description": "Decimals for DEC type"
        },
        "transport": {
          "type": "string",
          "description": "Transport request"
        }
      },
      "required": [
        "name",
        "description",
        "package"
      ]
    }
  },
  {
    "name": "CreateDomain",
    "description": "Create a new domain (DDIC)",
    "inputSchema": {
      "type": "object",
      "properties": {
        "name": {
          "type": "string",
          "description": "Name of the domain (e.g., ZDO_MY_DOMAIN)"
        },
        "description": {
          "type": "string",
          "description": "Short description"
        },
        "package": {
          "type": "string",
          "description": "Package name"
        },
        "data_type": {
          "type": "string",
          "description": "Built-in type: CHAR, NUMC, INT4, DEC, DATS, TIMS, etc."
        },
        "length": {
          "type": "number",
          "description": "Length for CHAR/NUMC types"
        },
        "decimals": {
          "type": "number",
          "description": "Decimals for DEC type"
        },
        "transport": {
          "type": "string",
          "description": "Transport request"
        }
      },
      "required": [
        "name",
        "description",
        "package",
        "data_type"
      ]
    }
  },
  {
    "name": "ActivateDomain",
    "description": "Activate a domain after creation",
    "inputSchema": {
      "type": "object",
      "properties": {
        "name": {
          "type": "string",
          "description": "Name of the domain to activate"
        }
      },
      "required": [
        "name"
      ]
    }
  },
  {
    "name": "ActivateDataElement",
    "description": "Activate a data element after creation",
    "inputSchema": {
      "type": "object",
      "properties": {
        "name": {
          "type": "string",
          "description": "Name of the data element to activate"
        }
      },
      "required": [
        "name"
      ]
    }
  },
  {
    "name": "ActivateTable",
    "description": "Activate a table after creation",
    "inputSchema": {
      "type": "object",
      "properties": {
        "name": {
          "type": "string",
          "description": "Name of the table to activate"
        }
      },
      "required": [
        "name"
      ]
    }
  },
  {
    "name": "ActivateCDS",
    "description": "Activate a CDS view after creation",
    "inputSchema": {
      "type": "object",
      "properties": {
        "name": {
          "type": "string",
          "description": "Name of the CDS view to activate"
        }
      },
      "required": [
        "name"
      ]
    }
  },
  {
    "name": "CreateStructure",
    "description": "Create a new structure (DDIC)",
    "inputSchema": {
      "type": "object",
      "properties": {
        "name": {
          "type": "string",
          "description": "Name of the structure (e.g., ZST_MY_STRUCTURE)"
        },
        "description": {
          "type": "string",
          "description": "Short description"
        },
        "package": {
          "type": "string",
          "description": "Package name"
        },
        "components": {
          "type": "array",
          "description": "Structure components",
          "items": {
            "type": "object",
            "properties": {
              "name": {
                "type": "string",
                "description": "Component name"
              },
              "type": {
                "type": "string",
                "description": "Data element or built-in type"
              }
            }
          }
        },
        "transport": {
          "type": "string",
          "description": "Transport request"
        }
      },
      "required": [
        "name",
        "description",
        "package",
        "components"
      ]
    }
  },
  {
    "name": "GetDomain",
    "description": "Retrieve domain DDL source (DDIC)",
    "inputSchema": {
      "type": "object",
      "properties": {
        "name": {
          "type": "string",
          "description": "Name of the domain (e.g., ZDO_MY_DOMAIN)"
        }
      },
      "required": [
        "name"
      ]
    }
  },
  {
    "name": "GetDataElement",
    "description": "Retrieve data element DDL source (DDIC)",
    "inputSchema": {
      "type": "object",
      "properties": {
        "name": {
          "type": "string",
          "description": "Name of the data element (e.g., ZDE_MY_FIELD)"
        }
      },
      "required": [
        "name"
      ]
    }
  },
  {
    "name": "GetDdicStructure",
    "description": "Retrieve DDIC structure DDL source",
    "inputSchema": {
      "type": "object",
      "properties": {
        "name": {
          "type": "string",
          "description": "Name of the structure (e.g., ZST_MY_STRUCTURE)"
        }
      },
      "required": [
        "name"
      ]
    }
  },
  {
    "name": "GetTableType",
    "description": "Retrieve table type DDL source (DDIC)",
    "inputSchema": {
      "type": "object",
      "properties": {
        "name": {
          "type": "string",
          "description": "Name of the table type (e.g., ZTT_MY_TYPE)"
        }
      },
      "required": [
        "name"
      ]
    }
  },
  {
    "name": "CreateTableType",
    "description": "Create a new table type (DDIC) with line type reference",
    "inputSchema": {
      "type": "object",
      "properties": {
        "name": {
          "type": "string",
          "description": "Name of the table type (e.g., ZTT_MY_TYPE)"
        },
        "description": {
          "type": "string",
          "description": "Short description"
        },
        "package": {
          "type": "string",
          "description": "Package name"
        },
        "line_type": {
          "type": "string",
          "description": "Line type (structure or data element name, e.g., ZST_MY_STRUCTURE)"
        },
        "transport": {
          "type": "string",
          "description": "Transport request (required for non-$TMP)"
        }
      },
      "required": [
        "name",
        "description",
        "package",
        "line_type"
      ]
    }
  },
  {
    "name": "GetCDS",
    "description": "Get the DDL source code of an existing CDS view. Use this BEFORE calling ModifyCdsSource so you can preserve existing annotations, fields, and associations — read current source   make targeted change   write back.",
    "inputSchema": {
      "type": "object",
      "properties": {
        "name": {
          "type": "string",
          "description": "CDS view name (e.g., ZI_MY_VIEW)"
        }
      },
      "required": [
        "name"
      ]
    }
  },
  {
    "name": "GetBehaviorDefinition",
    "description": "Get behavior definition (BDEF) source for a CDS view",
    "inputSchema": {
      "type": "object",
      "properties": {
        "cds_name": {
          "type": "string",
          "description": "Name of the CDS view"
        }
      },
      "required": [
        "cds_name"
      ]
    }
  },
  {
    "name": "GetServiceDefinition",
    "description": "Get service definition source",
    "inputSchema": {
      "type": "object",
      "properties": {
        "service_name": {
          "type": "string",
          "description": "Service definition name"
        }
      },
      "required": [
        "service_name"
      ]
    }
  },
  {
    "name": "GetServiceBinding",
    "description": "Get service binding metadata",
    "inputSchema": {
      "type": "object",
      "properties": {
        "binding_name": {
          "type": "string",
          "description": "Service binding name"
        }
      },
      "required": [
        "binding_name"
      ]
    }
  },
  {
    "name": "ModifyClassWithLocals",
    "description": "[PREFERRED for classes WITH local helpers] Modify an existing ABAP class in ONE atomic operation: update BOTH the global class (source/main) AND the local classes (includes/implementations).\n\nUse this when adding or updating local classes (lcl_*, lcx_*) on an existing class —\nModifyClassSource alone won't touch the local includes. Single atomic call, no chunking.\n\nWhen to pick something else:\n    Class has no local helpers   ModifyClassSource (simpler).\n    Targeted single-method edit   ModifyClassMethod.",
    "inputSchema": {
      "type": "object",
      "properties": {
        "class_name": {
          "type": "string",
          "description": "Name of the existing class to modify"
        },
        "main_source": {
          "type": "string",
          "description": "Complete global class source (CLASS...DEFINITION + IMPLEMENTATION)"
        },
        "local_source": {
          "type": "string",
          "description": "Complete local classes source (all lcl_* definitions + implementations)"
        },
        "transport": {
          "type": "string",
          "description": "Transport request number (not needed for $TMP or Cloud)"
        }
      },
      "required": [
        "class_name",
        "main_source",
        "local_source"
      ]
    }
  },
  {
    "name": "ModifyClassSource",
    "description": "[PREFERRED] Modify an ABAP class in ONE atomic call — replace the global class source (source/main) end-to-end.\n\nUse this for any class size you can emit in a single tool-call output. Modern Claude models\n(Sonnet 4.6, Opus 4.8) can emit ~30-60K character classes in one tool call, which covers\nvirtually every real-world class. Single atomic PUT to ADT (or RFC fallback if the on-prem\nsystem needs it) — no chunk assembly, no session state, no recalibration.\n\nWhen to pick something else:\n    Need to add/update local classes (lcl_*)   use ModifyClassWithLocals.\n    Targeted small edit to one method only   use ModifyClassMethod (faster + safer).\n    You CANNOT emit the full source in one tool call (extremely large class, model output\n    budget exhausted)   use PatchClassSource for a diff-based partial edit.",
    "inputSchema": {
      "type": "object",
      "properties": {
        "class_name": {
          "type": "string",
          "description": "Name of the class to modify"
        },
        "source_code": {
          "type": "string",
          "description": "New source code for the class"
        },
        "package": {
          "type": "string",
          "description": "Optional — auto-derived from the object metadata on modify. Pass only to override."
        },
        "transport": {
          "type": "string",
          "description": "Transport request number (not needed for $TMP; falls back to the lock CORRNR when omitted)"
        },
        "include_type": {
          "type": "string",
          "description": "Optional. 'implementations' | 'definitions' | 'testclasses' | 'macros' to target a local include instead of the main source. Omit for main class source."
        },
        "allow_method_deletions": {
          "type": "array",
          "items": {
            "type": "string"
          },
          "description": "Method-preservation safety guard. By default this call is REFUSED if your source_code omits any method that currently exists in the class (ADT does a full source-replace with no server-side merge — omitted methods are deleted on activation). To intentionally remove specific methods, list their names here. To bypass entirely (only when your tooling has its own diff safeguards), pass [\"*\"]. Default: strict — no unexplained deletions permitted."
        }
      },
      "required": [
        "class_name",
        "source_code"
      ]
    }
  },
  {
    "name": "ModifyProgramSource",
    "description": "Modify ABAP program OR include source code. PREFERRED tool for either type — the server auto-routes: if the name resolves to a REPORT/EXEC/MODULE-POOL, it modifies the program; if it resolves to an include (form-include, top-include, etc.), it transparently delegates to ModifyInclude. You do NOT need to know the object type in advance. Package is auto-derived from the existing object — only pass it if you need to override. For $TMP objects, no transport is needed.",
    "inputSchema": {
      "type": "object",
      "properties": {
        "program_name": {
          "type": "string",
          "description": "Name of the program to modify"
        },
        "source_code": {
          "type": "string",
          "description": "New source code for the program"
        },
        "package": {
          "type": "string",
          "description": "Optional — auto-derived from the object metadata on modify. Pass only to override."
        },
        "transport": {
          "type": "string",
          "description": "Transport request number (not needed for $TMP; falls back to the lock CORRNR when omitted)"
        }
      },
      "required": [
        "program_name",
        "source_code"
      ]
    }
  },
  {
    "name": "ModifyInclude",
    "description": "Modify an ABAP include source. Use this for form-includes / top-includes / event-includes referenced from a report via INCLUDE X. Modifying the parent program via ModifyProgramSource does NOT touch include source — includes are separate ADT objects. Same lock/PUT/RFC-fallback flow as ModifyProgramSource.",
    "inputSchema": {
      "type": "object",
      "properties": {
        "include_name": {
          "type": "string",
          "description": "Name of the include to modify (e.g. ZMCT_ZPCI_UPLOAD_FRM)"
        },
        "source_code": {
          "type": "string",
          "description": "New complete source code for the include"
        },
        "package": {
          "type": "string",
          "description": "Optional — auto-derived from the object metadata on modify. Pass only to override."
        },
        "transport": {
          "type": "string",
          "description": "Transport request number (not needed for $TMP; falls back to the lock CORRNR when omitted)"
        }
      },
      "required": [
        "include_name",
        "source_code"
      ]
    }
  },
  {
    "name": "ActivateClass",
    "description": "Activate an ABAP class",
    "inputSchema": {
      "type": "object",
      "properties": {
        "class_name": {
          "type": "string",
          "description": "Name of the class to activate"
        }
      },
      "required": [
        "class_name"
      ]
    }
  },
  {
    "name": "ActivateProgram",
    "description": "Activate an ABAP program",
    "inputSchema": {
      "type": "object",
      "properties": {
        "program_name": {
          "type": "string",
          "description": "Name of the program to activate"
        }
      },
      "required": [
        "program_name"
      ]
    }
  },
  {
    "name": "ActivateFunction",
    "description": "Activate a function module",
    "inputSchema": {
      "type": "object",
      "properties": {
        "function_name": {
          "type": "string",
          "description": "Name of the function module to activate"
        }
      },
      "required": [
        "function_name"
      ]
    }
  },
  {
    "name": "ActivateObjects",
    "description": "Activate multiple ABAP objects",
    "inputSchema": {
      "type": "object",
      "properties": {
        "object_uris": {
          "type": "array",
          "items": {
            "type": "string"
          },
          "description": "Array of object URIs to activate"
        }
      },
      "required": [
        "object_uris"
      ]
    }
  },
  {
    "name": "DeleteObject",
    "description": "Delete an ABAP object (USE WITH CAUTION)",
    "inputSchema": {
      "type": "object",
      "properties": {
        "object_uri": {
          "type": "string",
          "description": "URI of the object to delete"
        },
        "transport": {
          "type": "string",
          "description": "Transport request number"
        },
        "confirm": {
          "type": "boolean",
          "description": "Must be true to confirm deletion"
        }
      },
      "required": [
        "object_uri",
        "confirm"
      ]
    }
  },
  {
    "name": "CheckSyntax",
    "description": "Check syntax of an ABAP object",
    "inputSchema": {
      "type": "object",
      "properties": {
        "object_uri": {
          "type": "string",
          "description": "URI of the object to check (e.g., /sap/bc/adt/oo/classes/zcl_my_class)"
        }
      },
      "required": [
        "object_uri"
      ]
    }
  },
  {
    "name": "PatchClassSource",
    "description": "Apply find/replace patches to a class source WITHOUT round-tripping the full source. Server-side: getClass -> apply patches -> modifyClassSource -> syntax check -> activate. Use this for large classes (>50KB) where sending the full source_code arg would exceed payload limits. Each patch is applied in order.",
    "inputSchema": {
      "type": "object",
      "properties": {
        "class_name": {
          "type": "string",
          "description": "Name of the class to patch"
        },
        "patches": {
          "type": "array",
          "description": "Array of find/replace patches applied in order to the current class source",
          "items": {
            "type": "object",
            "properties": {
              "find": {
                "type": "string",
                "description": "Exact substring to find. NOT a regex — literal match. Case-sensitive."
              },
              "replace": {
                "type": "string",
                "description": "Replacement string (may be empty to delete the found text)."
              },
              "replace_all": {
                "type": "boolean",
                "description": "true = replace every occurrence; false (default) = replace ONLY the first occurrence. If false and there are multiple matches, the tool fails with a count so the caller can either set replace_all or make find more specific."
              },
              "expected_count": {
                "type": "number",
                "description": "Optional: fail-fast if the number of matches differs. Guards against accidental over-replacement."
              }
            },
            "required": [
              "find",
              "replace"
            ]
          }
        },
        "package": {
          "type": "string",
          "description": "Optional — auto-derived from the object metadata on modify. Pass only to override."
        },
        "transport": {
          "type": "string",
          "description": "Transport request (falls back to the lock CORRNR when omitted; not needed for $TMP)"
        },
        "activate": {
          "type": "boolean",
          "description": "Whether to activate after successful syntax check (default: true)"
        }
      },
      "required": [
        "class_name",
        "patches"
      ]
    }
  },
  {
    "name": "SmartModifyClass",
    "description": "Smart modify: Lock   Modify   Syntax Check   Activate   Unlock. Package is auto-derived on modify — only pass it to override. Returns syntax errors if any for AI to fix.",
    "inputSchema": {
      "type": "object",
      "properties": {
        "class_name": {
          "type": "string",
          "description": "Name of the class to modify"
        },
        "source_code": {
          "type": "string",
          "description": "New source code for the class"
        },
        "package": {
          "type": "string",
          "description": "Optional — auto-derived from the object metadata on modify. Pass only to override."
        },
        "transport": {
          "type": "string",
          "description": "Transport request (falls back to the lock CORRNR when omitted; not needed for $TMP)"
        },
        "activate": {
          "type": "boolean",
          "description": "Whether to activate after successful syntax check (default: true)"
        }
      },
      "required": [
        "class_name",
        "source_code"
      ]
    }
  },
  {
    "name": "SmartModifyProgram",
    "description": "Smart modify: Lock   Modify   Syntax Check   Activate   Unlock. Package is auto-derived on modify — only pass it to override. Returns syntax errors if any for AI to fix.",
    "inputSchema": {
      "type": "object",
      "properties": {
        "program_name": {
          "type": "string",
          "description": "Name of the program to modify"
        },
        "source_code": {
          "type": "string",
          "description": "New source code for the program"
        },
        "package": {
          "type": "string",
          "description": "Optional — auto-derived from the object metadata on modify. Pass only to override."
        },
        "transport": {
          "type": "string",
          "description": "Transport request (falls back to the lock CORRNR when omitted; not needed for $TMP)"
        },
        "activate": {
          "type": "boolean",
          "description": "Whether to activate after successful syntax check (default: true)"
        }
      },
      "required": [
        "program_name",
        "source_code"
      ]
    }
  },
  {
    "name": "ReleaseLock",
    "description": "Release a lock on an object (use after fixing errors returned by SmartModify)",
    "inputSchema": {
      "type": "object",
      "properties": {
        "object_uri": {
          "type": "string",
          "description": "URI of the object to unlock (e.g., /sap/bc/adt/oo/classes/zcl_my_class)"
        }
      },
      "required": [
        "object_uri"
      ]
    }
  },
  {
    "name": "WhereUsed",
    "description": "Where-Used List — return every object that references the given class / interface / method / function module / table / structure / CDS view / data element / domain. This is the SE80 / Eclipse ADT \"Shift+F3\" answer. 2026-08-02.\n\nUsage:\n  - Simple: WhereUsed({ object_name: \"ZCL_MY_CLASS\" }) — auto-resolves via searchObjects\n  - Typed:  WhereUsed({ object_name: \"ZCL_MY_CLASS\", object_type: \"CLAS\" })\n  - URI:    WhereUsed({ object_name: \"/sap/bc/adt/oo/classes/zcl_my_class\" })\n\nFor method-level where-used, pass the fully-qualified URI including #type/name/subty/subna anchor. Returns { total, references: [{ name, type, uri, parent_uri, description }] } — up to maxResults.",
    "inputSchema": {
      "type": "object",
      "properties": {
        "object_name": {
          "type": "string",
          "description": "Object name (e.g. ZCL_MY_CLASS) or full ADT URI"
        },
        "object_type": {
          "type": "string",
          "description": "Optional ADT object type filter for name resolution (e.g. CLAS, INTF, PROG, FUGR/FF, TABL, DTEL, DOMA, DDLS)"
        },
        "maxResults": {
          "type": "number",
          "description": "Max references to return (default 200)"
        }
      },
      "required": [
        "object_name"
      ]
    }
  },
  {
    "name": "ProposeAndDeploy",
    "description": "Propose ABAP code changes and deploy after user confirmation. Use this for production deployments. Returns a proposal for user review, then deploys if confirmed.",
    "inputSchema": {
      "type": "object",
      "properties": {
        "object_type": {
          "type": "string",
          "enum": [
            "class",
            "program"
          ],
          "description": "Type of object to deploy"
        },
        "object_name": {
          "type": "string",
          "description": "Name of the object (e.g., ZCL_MY_CLASS or Z_MY_REPORT)"
        },
        "source_code": {
          "type": "string",
          "description": "The proposed source code"
        },
        "package": {
          "type": "string",
          "description": "Target package name"
        },
        "transport": {
          "type": "string",
          "description": "Transport request number (required for non-$TMP packages)"
        },
        "description": {
          "type": "string",
          "description": "Description of the changes being made"
        },
        "user_confirmed": {
          "type": "boolean",
          "description": "Set to true ONLY after user has reviewed and approved the code"
        }
      },
      "required": [
        "object_type",
        "object_name",
        "source_code",
        "package",
        "description"
      ]
    }
  },
  {
    "name": "GetDeploymentStatus",
    "description": "Check the status of an object (active version, last modified, etc.)",
    "inputSchema": {
      "type": "object",
      "properties": {
        "object_type": {
          "type": "string",
          "enum": [
            "class",
            "program"
          ],
          "description": "Type of object"
        },
        "object_name": {
          "type": "string",
          "description": "Name of the object"
        }
      },
      "required": [
        "object_type",
        "object_name"
      ]
    }
  },
  {
    "name": "GetClassMethod",
    "description": "Get the source code of a single method from a class. Use for targeted modifications.",
    "inputSchema": {
      "type": "object",
      "properties": {
        "class_name": {
          "type": "string",
          "description": "Name of the class"
        },
        "method_name": {
          "type": "string",
          "description": "Name of the method to retrieve"
        }
      },
      "required": [
        "class_name",
        "method_name"
      ]
    }
  },
  {
    "name": "ModifyClassMethod",
    "description": "[PREFERRED for single-method edits] Modify ONE existing method inside a class — read-modify-write at method granularity, leaves the rest of the class untouched.\n\nUse this when:\n    You only need to change one method's implementation\n    The method already exists (this tool does NOT add new methods; for new methods use\n    ModifyClassSource with the full class body)\n    You want to minimize blast radius (fewer activation conflicts, faster transport)\n\nFaster + safer than rewriting the whole class for a one-line fix.",
    "inputSchema": {
      "type": "object",
      "properties": {
        "class_name": {
          "type": "string",
          "description": "Name of the class"
        },
        "method_name": {
          "type": "string",
          "description": "Name of the method to modify"
        },
        "new_implementation": {
          "type": "string",
          "description": "The new method implementation code (just the METHOD...ENDMETHOD block)"
        },
        "package": {
          "type": "string",
          "description": "Optional — auto-derived from the class metadata on modify. Pass only to override."
        },
        "transport": {
          "type": "string",
          "description": "Transport request (falls back to the lock CORRNR when omitted; not needed for $TMP)"
        }
      },
      "required": [
        "class_name",
        "method_name",
        "new_implementation"
      ]
    }
  },
  {
    "name": "ApplyHelperUpgrade",
    "description": "Install / upgrade a single ABAP helper class on this SAP landscape.\n\nTakes a helper name, its canonical ABAP source (from SyncHelpers response), and\nits version number. Installs via SmartModifyClass if the class already exists,\nor CreateClass if new. Activates. Records the (name, version) in an in-memory\nsession cache so subsequent SyncHelpers calls in the same MCP session don't\npropose the same upgrade again.\n\nReturns a short summary line: SUCCESS / FAILED with error detail.\n\nCalled by the plugin per-helper after the consultant approves the proposal card.\nSee [[abapkit_helpers_registry]].",
    "inputSchema": {
      "type": "object",
      "properties": {
        "name": {
          "type": "string",
          "description": "Helper class name (e.g. ZCL_AK_RUNNER_ADD_CUST_OBJ)"
        },
        "source": {
          "type": "string",
          "description": "Full ABAP source (with placeholders) from the SyncHelpers upgrade payload"
        },
        "version": {
          "type": "integer",
          "description": "Version number being installed (recorded in Z_AK_HELPERS_INSTALLED)"
        }
      },
      "required": [
        "name",
        "source",
        "version"
      ]
    }
  },
  {
    "name": "CreateFunctionGroup",
    "description": "SAP ADT tool: CreateFunctionGroup",
    "inputSchema": {
      "type": "object",
      "properties": {
        "name": {
          "type": "string",
          "description": "Name of the function group (e.g., ZTEST_FG)"
        },
        "description": {
          "type": "string",
          "description": "Short description"
        },
        "package": {
          "type": "string",
          "description": "Package name (e.g., ZTEST)"
        },
        "transport": {
          "type": "string",
          "description": "Transport request number"
        }
      },
      "required": [
        "name",
        "description",
        "package"
      ]
    }
  },
  {
    "name": "CreateFunctionModule",
    "description": "SAP ADT tool: CreateFunctionModule",
    "inputSchema": {
      "type": "object",
      "properties": {
        "function_name": {
          "type": "string",
          "description": "Name of the function module (e.g., Z_MY_FUNCTION)"
        },
        "function_group": {
          "type": "string",
          "description": "Existing function group name (e.g., ZTEST_FG)"
        },
        "description": {
          "type": "string",
          "description": "Short description"
        },
        "source_code": {
          "type": "string",
          "description": "ABAP source with modern inline parameter syntax: FUNCTION name\\\\n  IMPORTING VALUE(p) TYPE t\\\\n  EXPORTING VALUE(p) TYPE t.\\\\n  body.\\\\nENDFUNCTION. Do NOT use `*\"` comment blocks   they are rejected on ABAP Cloud-Ready systems."
        },
        "transport": {
          "type": "string",
          "description": "Transport request number"
        }
      },
      "required": [
        "function_name",
        "function_group",
        "description"
      ]
    }
  },
  {
    "name": "CreateProgram",
    "description": "SAP ADT tool: CreateProgram",
    "inputSchema": {
      "type": "object",
      "properties": {
        "program_name": {
          "type": "string",
          "description": "Name of the program (e.g., Z_MY_REPORT)"
        },
        "description": {
          "type": "string",
          "description": "Short description of the program"
        },
        "package": {
          "type": "string",
          "description": "Package name (e.g., $TMP, ZMY_PACKAGE)"
        },
        "transport": {
          "type": "string",
          "description": "Transport request number (required for non-$TMP)"
        }
      },
      "required": [
        "program_name",
        "description",
        "package"
      ]
    }
  },
  {
    "name": "CreateInclude",
    "description": "SAP ADT tool: CreateInclude",
    "inputSchema": {
      "type": "object",
      "properties": {
        "include_name": {
          "type": "string",
          "description": "Name of the include (e.g., ZMY_INC_TOP, ZMY_INC_F01)"
        },
        "description": {
          "type": "string",
          "description": "Short description of the include (max 60 chars)"
        },
        "package": {
          "type": "string",
          "description": "Package name (e.g., $TMP, ZMY_PACKAGE)"
        },
        "transport": {
          "type": "string",
          "description": "Transport request number (required for non-$TMP)"
        }
      },
      "required": [
        "include_name",
        "description",
        "package"
      ]
    }
  },
  {
    "name": "CreateTable",
    "description": "SAP ADT tool: CreateTable",
    "inputSchema": {
      "type": "object",
      "properties": {
        "table_name": {
          "type": "string",
          "description": "Name of the table (e.g., ZTMY_TABLE)"
        },
        "description": {
          "type": "string",
          "description": "Short description (max 60 chars)"
        },
        "package": {
          "type": "string",
          "description": "Package name"
        },
        "fields": {
          "type": "array",
          "description": "OPTIONAL: Field definitions. If provided, MCP runs both steps (shell + DDL + activate). If omitted, only the shell is created   call ModifyTable to add fields.",
          "items": {
            "type": "object",
            "properties": {
              "name": {
                "type": "string",
                "description": "Field name (e.g., ID, NAME)"
              },
              "type": {
                "type": "string",
                "description": "Field type: abap.clnt, abap.char (with length), abap.numc, abap.int4, abap.dec, utclong, etc."
              },
              "length": {
                "type": "number",
                "description": "Length for CHAR/NUMC types"
              },
              "decimals": {
                "type": "number",
                "description": "Decimals for DEC type"
              },
              "key": {
                "type": "boolean",
                "description": "Key field?"
              },
              "notNull": {
                "type": "boolean",
                "description": "NOT NULL?"
              }
            },
            "required": [
              "name",
              "type"
            ]
          }
        },
        "transport": {
          "type": "string",
          "description": "Transport request (required for non-$TMP)"
        }
      },
      "required": [
        "table_name",
        "description",
        "package"
      ]
    }
  },
  {
    "name": "ModifyTable",
    "description": "SAP ADT tool: ModifyTable",
    "inputSchema": {
      "type": "object",
      "properties": {
        "table_name": {
          "type": "string",
          "description": "Name of the existing table to modify (e.g., ZTORI_DEMO)"
        },
        "source": {
          "type": "string",
          "description": "Full DDL text   `@AbapCatalog... define table ... { ... }`. If provided, used as-is."
        },
        "description": {
          "type": "string",
          "description": "Short description (used when generating DDL from fields). Max 60 chars."
        },
        "fields": {
          "type": "array",
          "description": "Field definitions (alternative to `source`). MCP generates DDL from these, same shape as CreateTable.",
          "items": {
            "type": "object",
            "properties": {
              "name": {
                "type": "string",
                "description": "Field name"
              },
              "type": {
                "type": "string",
                "description": "Field type: abap.char, abap.numc, abap.int4, abap.dec, abap.clnt, utclong, etc."
              },
              "length": {
                "type": "number",
                "description": "Length for CHAR/NUMC types"
              },
              "decimals": {
                "type": "number",
                "description": "Decimals for DEC type"
              },
              "key": {
                "type": "boolean",
                "description": "Key field? (default false)"
              },
              "notNull": {
                "type": "boolean",
                "description": "NOT NULL? (default false)"
              }
            },
            "required": [
              "name",
              "type"
            ]
          }
        },
        "transport": {
          "type": "string",
          "description": "Transport request (optional   falls back to lock-handle CORRNR)"
        }
      },
      "required": [
        "table_name"
      ]
    }
  },
  {
    "name": "ModifyCdsSource",
    "description": "SAP ADT tool: ModifyCdsSource",
    "inputSchema": {
      "type": "object",
      "properties": {
        "name": {
          "type": "string",
          "description": "Name of the CDS view to modify"
        },
        "source_code": {
          "type": "string",
          "description": "New DDL source code for the CDS view"
        },
        "transport": {
          "type": "string",
          "description": "Transport request number (not needed for $TMP)"
        }
      },
      "required": [
        "name",
        "source_code"
      ]
    }
  },
  {
    "name": "CreateCDS",
    "description": "SAP ADT tool: CreateCDS",
    "inputSchema": {
      "type": "object",
      "properties": {
        "name": {
          "type": "string",
          "description": "CDS view name (e.g., ZI_MY_VIEW)"
        },
        "description": {
          "type": "string",
          "description": "Short description"
        },
        "package": {
          "type": "string",
          "description": "Package name"
        },
        "ddl_source": {
          "type": "string",
          "description": "DDL source code (define root view entity / define view entity ...). Do NOT include CLIENT or MANDT as fields   client is implicit on view entities."
        },
        "transport": {
          "type": "string",
          "description": "Transport request"
        }
      },
      "required": [
        "name",
        "description",
        "package",
        "ddl_source"
      ]
    }
  },
  {
    "name": "ModifyServiceDefinition",
    "description": "SAP ADT tool: ModifyServiceDefinition",
    "inputSchema": {
      "type": "object",
      "properties": {
        "name": {
          "type": "string",
          "description": "SRVD name"
        },
        "source": {
          "type": "string",
          "description": "New SRVD source (define service ...)"
        },
        "transport": {
          "type": "string",
          "description": "Transport request"
        }
      },
      "required": [
        "name",
        "source"
      ]
    }
  },
  {
    "name": "ModifyBehaviorDefinition",
    "description": "SAP ADT tool: ModifyBehaviorDefinition",
    "inputSchema": {
      "type": "object",
      "properties": {
        "name": {
          "type": "string",
          "description": "BDEF name"
        },
        "source": {
          "type": "string",
          "description": "New BDEF source code"
        },
        "transport": {
          "type": "string",
          "description": "Transport request"
        }
      },
      "required": [
        "name",
        "source"
      ]
    }
  },
  {
    "name": "CreateBehaviorDefinition",
    "description": "SAP ADT tool: CreateBehaviorDefinition",
    "inputSchema": {
      "type": "object",
      "properties": {
        "name": {
          "type": "string",
          "description": "BDEF name (same as root CDS view)"
        },
        "description": {
          "type": "string",
          "description": "Short description"
        },
        "package": {
          "type": "string",
          "description": "Package name"
        },
        "bdef_source": {
          "type": "string",
          "description": "OPTIONAL. Behavior definition source. Omit for auto-generated Managed+draft template. Custom source RULES: avoid `strict ( 2 )` unless explicitly requested; if strict+draft, MUST include: draft action Edit; draft action Resume; draft determine action Prepare;"
        },
        "transport": {
          "type": "string",
          "description": "Transport request"
        }
      },
      "required": [
        "name",
        "description",
        "package"
      ]
    }
  },
  {
    "name": "CreateServiceDefinition",
    "description": "SAP ADT tool: CreateServiceDefinition",
    "inputSchema": {
      "type": "object",
      "properties": {
        "name": {
          "type": "string",
          "description": "Service definition name (e.g., ZSD_MY_SERVICE)"
        },
        "description": {
          "type": "string",
          "description": "Short description"
        },
        "package": {
          "type": "string",
          "description": "Package name"
        },
        "sdef_source": {
          "type": "string",
          "description": "Service definition source (expose ... as ...)"
        },
        "transport": {
          "type": "string",
          "description": "Transport request"
        }
      },
      "required": [
        "name",
        "description",
        "package",
        "sdef_source"
      ]
    }
  },
  {
    "name": "CreateServiceBinding",
    "description": "SAP ADT tool: CreateServiceBinding",
    "inputSchema": {
      "type": "object",
      "properties": {
        "name": {
          "type": "string",
          "description": "Service binding name (e.g., ZSB_MY_SERVICE_O4)"
        },
        "description": {
          "type": "string",
          "description": "Short description"
        },
        "package": {
          "type": "string",
          "description": "Package name"
        },
        "service_definition": {
          "type": "string",
          "description": "Service definition to bind"
        },
        "binding_type": {
          "type": "string",
          "enum": [
            "ODATA_V2",
            "ODATA_V4"
          ],
          "description": "OData version (default: ODATA_V4)"
        },
        "transport": {
          "type": "string",
          "description": "Transport request"
        }
      },
      "required": [
        "name",
        "description",
        "package",
        "service_definition"
      ]
    }
  },
  {
    "name": "RunAtcCheck",
    "description": "Run ABAP Test Cockpit (ATC) checks on an ABAP object URI and return findings XML.",
    "inputSchema": {
      "type": "object",
      "properties": {
        "object_uri": {
          "type": "string",
          "description": "ADT URI of the object (e.g. /sap/bc/adt/oo/classes/zcl_demo)"
        },
        "variant": {
          "type": "string",
          "description": "Optional ATC check variant (default: DEFAULT)"
        }
      },
      "required": [
        "object_uri"
      ]
    }
  },
  {
    "name": "RunUnitTests",
    "description": "Run ABAP Unit tests on an object URI and return test verdicts.",
    "inputSchema": {
      "type": "object",
      "properties": {
        "object_uri": {
          "type": "string",
          "description": "ADT URI of the class/program/package to test"
        }
      },
      "required": [
        "object_uri"
      ]
    }
  },
  {
    "name": "GetDependencies",
    "description": "Walk referenced custom Z*/Y* dependencies starting from an ABAP object to build context.",
    "inputSchema": {
      "type": "object",
      "properties": {
        "object_name": {
          "type": "string",
          "description": "Starting ABAP object name (e.g. ZCL_MAIN)"
        },
        "object_type": {
          "type": "string",
          "description": "Optional ADT type (e.g. CLAS/OC, PROG/P, DDLS/DF)"
        },
        "max_depth": {
          "type": "number",
          "description": "Max traversal depth 1..4 (default: 2)"
        }
      },
      "required": [
        "object_name"
      ]
    }
  },
  {
    "name": "ListBreakpoints",
    "description": "List active ADT debugger breakpoints for the current SAP user.",
    "inputSchema": {
      "type": "object",
      "properties": {}
    }
  },
  {
    "name": "GetDumpDetail",
    "description": "Fetch recent ST22 short dumps (exception class, title, summary) from SAP.",
    "inputSchema": {
      "type": "object",
      "properties": {
        "max_dumps": {
          "type": "number",
          "description": "Maximum number of recent dumps to return (default: 5)"
        }
      }
    }
  },
  {
    "name": "BuildAndVerify",
    "description": "Closed-loop build & verify pipeline: Lock -> PUT -> Activate -> (?version=active diff) -> CheckSyntax -> RunAtcCheck -> RunUnitTests. Returns a single concise PASS/WARN/FAIL report.",
    "inputSchema": {
      "type": "object",
      "properties": {
        "object_type": {
          "type": "string",
          "enum": ["CLAS", "PROG", "INCL"],
          "description": "Object type (default: CLAS)"
        },
        "object_name": {
          "type": "string",
          "description": "ABAP object name (e.g. ZCL_MY_CLASS)"
        },
        "source_code": {
          "type": "string",
          "description": "Full updated ABAP source code"
        },
        "transport": {
          "type": "string",
          "description": "Optional transport request number"
        },
        "atc_variant": {
          "type": "string",
          "description": "Optional ATC check variant (default: DEFAULT)"
        },
        "run_atc": {
          "type": "boolean",
          "description": "Run ATC check (default: true)"
        },
        "run_tests": {
          "type": "boolean",
          "description": "Run ABAP Unit tests (default: true)"
        }
      },
      "required": ["object_name", "source_code"]
    }
  },
  {
    "name": "SetBreakpoint",
    "description": "Set an ADT debugger line breakpoint with an optional condition.",
    "inputSchema": {
      "type": "object",
      "properties": {
        "object_uri": {
          "type": "string",
          "description": "ADT object source URI (e.g. /sap/bc/adt/oo/classes/zcl_foo/source/main)"
        },
        "line": {
          "type": "number",
          "description": "1-based line number"
        },
        "condition": {
          "type": "string",
          "description": "Optional breakpoint condition"
        }
      },
      "required": ["object_uri", "line"]
    }
  },
  {
    "name": "DeleteBreakpoint",
    "description": "Delete an active ADT debugger breakpoint by ID.",
    "inputSchema": {
      "type": "object",
      "properties": {
        "breakpoint_id": {
          "type": "string",
          "description": "Breakpoint ID from ListBreakpoints"
        }
      },
      "required": ["breakpoint_id"]
    }
  },
  {
    "name": "GetCallStack",
    "description": "Fetch the active ADT debugger call stack frames.",
    "inputSchema": {
      "type": "object",
      "properties": {}
    }
  },
  {
    "name": "InspectVariables",
    "description": "Inspect debugger variable values for an active ADT debug session.",
    "inputSchema": {
      "type": "object",
      "properties": {
        "variable_ids": {
          "type": "array",
          "items": { "type": "string" },
          "description": "Variable IDs or names to inspect"
        }
      }
    }
  },
  {
    "name": "PublishServiceBinding",
    "description": "Publish an active OData V4 or V2 Service Binding locally (auto-detects V4/V2).",
    "inputSchema": {
      "type": "object",
      "properties": {
        "binding_name": { "type": "string", "description": "Service Binding name (e.g. ZAPI_AK_SO_TP_O4)" },
        "version": { "type": "string", "enum": ["V4", "V2"], "description": "Optional OData version override" }
      },
      "required": ["binding_name"]
    }
  },
  {
    "name": "UnpublishServiceBinding",
    "description": "Unpublish an OData V4 or V2 Service Binding locally (auto-detects V4/V2).",
    "inputSchema": {
      "type": "object",
      "properties": {
        "binding_name": { "type": "string", "description": "Service Binding name (e.g. ZAPI_AK_SO_TP_O4)" },
        "version": { "type": "string", "enum": ["V4", "V2"], "description": "Optional OData version override" }
      },
      "required": ["binding_name"]
    }
  },
  {
    "name": "DeleteServiceBinding",
    "description": "Unpublish (if published) and delete a Service Binding. Requires confirm: true.",
    "inputSchema": {
      "type": "object",
      "properties": {
        "binding_name": { "type": "string", "description": "Service Binding name" },
        "transport": { "type": "string", "description": "Optional transport request" },
        "confirm": { "type": "boolean", "description": "Must be true to confirm deletion" }
      },
      "required": ["binding_name", "confirm"]
    }
  },
  {
    "name": "CreateMetadataExtension",
    "description": "Create a CDS Metadata Extension (DDLX/EX) for separating @UI annotations from projection views.",
    "inputSchema": {
      "type": "object",
      "properties": {
        "name": { "type": "string", "description": "Metadata extension name" },
        "description": { "type": "string" },
        "package": { "type": "string" },
        "source_code": { "type": "string", "description": "Optional DDLX source" },
        "transport": { "type": "string" }
      },
      "required": ["name", "description", "package"]
    }
  },
  {
    "name": "ModifyMetadataExtension",
    "description": "Update source code of an existing CDS Metadata Extension (DDLX/EX).",
    "inputSchema": {
      "type": "object",
      "properties": {
        "name": { "type": "string" },
        "source_code": { "type": "string" },
        "transport": { "type": "string" }
      },
      "required": ["name", "source_code"]
    }
  },
  {
    "name": "GetMetadataExtension",
    "description": "Read source code of a CDS Metadata Extension (DDLX/EX).",
    "inputSchema": {
      "type": "object",
      "properties": { "name": { "type": "string" } },
      "required": ["name"]
    }
  },
  {
    "name": "CreateDcl",
    "description": "Create an Access Control (DCLS/DL) for CDS authorization.",
    "inputSchema": {
      "type": "object",
      "properties": {
        "name": { "type": "string", "description": "DCL name" },
        "description": { "type": "string" },
        "package": { "type": "string" },
        "source_code": { "type": "string", "description": "Optional DCL source" },
        "transport": { "type": "string" }
      },
      "required": ["name", "description", "package"]
    }
  },
  {
    "name": "ModifyDcl",
    "description": "Update source code of an existing Access Control (DCLS/DL).",
    "inputSchema": {
      "type": "object",
      "properties": {
        "name": { "type": "string" },
        "source_code": { "type": "string" },
        "transport": { "type": "string" }
      },
      "required": ["name", "source_code"]
    }
  },
  {
    "name": "GetDcl",
    "description": "Read source code of an Access Control (DCLS/DL).",
    "inputSchema": {
      "type": "object",
      "properties": { "name": { "type": "string" } },
      "required": ["name"]
    }
  },
  {
    "name": "CheckReleaseContract",
    "description": "Check an SAP object's ABAP language versions and Clean Core release contract (C1/C2/VDM lifecycle).",
    "inputSchema": {
      "type": "object",
      "properties": {
        "object_name": { "type": "string", "description": "Object name (e.g. I_SalesOrderTP) or ADT URI" }
      },
      "required": ["object_name"]
    }
  },
  {
    "name": "GetDumpFullDetail",
    "description": "Fetch full ST22 short dump details (exception class, failing line, stack trace, text) for a recent dump.",
    "inputSchema": {
      "type": "object",
      "properties": {
        "index": { "type": "number", "description": "1-based index of recent dump (default: 1 = latest)" }
      }
    }
  },
  {
    "name": "GetDebugSession",
    "description": "List active or waiting ADT debugger listener sessions.",
    "inputSchema": { "type": "object", "properties": {} }
  },
  {
    "name": "StepDebugger",
    "description": "Control an active ADT debugger session (stepInto, stepOver, stepReturn, continue, terminate).",
    "inputSchema": {
      "type": "object",
      "properties": {
        "action": {
          "type": "string",
          "enum": ["stepInto", "stepOver", "stepReturn", "continue", "terminate"],
          "description": "Debugger step command"
        }
      },
      "required": ["action"]
    }
  },
  {
    "name": "AnalyzeRuntimeError",
    "description": "Run a combined runtime error diagnostic (latest ST22 dump detail + active breakpoints + optional CheckSyntax).",
    "inputSchema": {
      "type": "object",
      "properties": {
        "object_name": { "type": "string", "description": "Optional ABAP class, interface, or program name" }
      }
    }
  },
  {
    "name": "GetNavigationTarget",
    "description": "Resolve ADT Go-to-Definition (F3 / Ctrl+Click) navigation target for a symbol at line/column in source.",
    "inputSchema": {
      "type": "object",
      "properties": {
        "source_url": { "type": "string", "description": "ADT source URI (e.g. /sap/bc/adt/oo/classes/zcl_demo/source/main)" },
        "source": { "type": "string", "description": "Current buffer source text" },
        "line": { "type": "number", "description": "1-based line number" },
        "column": { "type": "number", "description": "0-based column number" }
      },
      "required": ["source_url", "source", "line"]
    }
  },
  {
    "name": "GetElementInfo",
    "description": "Retrieve ADT Element Info (F2 hover documentation & signature) for a symbol at line/column.",
    "inputSchema": {
      "type": "object",
      "properties": {
        "source_url": { "type": "string" },
        "source": { "type": "string" },
        "line": { "type": "number" },
        "column": { "type": "number" }
      },
      "required": ["source_url", "source", "line"]
    }
  },
  {
    "name": "GetCodeCompletion",
    "description": "Retrieve ADT code completion proposals (Ctrl+Space) at line/column in ABAP/CDS/BDEF source.",
    "inputSchema": {
      "type": "object",
      "properties": {
        "source_url": { "type": "string" },
        "source": { "type": "string" },
        "line": { "type": "number" },
        "column": { "type": "number" }
      },
      "required": ["source_url", "source", "line"]
    }
  },
  {
    "name": "FormatSource",
    "description": "Run SAP ABAP Pretty Printer (/sap/bc/adt/abapsource/prettyprinter/formatting) on source text (Shift+F1).",
    "inputSchema": {
      "type": "object",
      "properties": {
        "source": { "type": "string" }
      },
      "required": ["source"]
    }
  },
  {
    "name": "GetTextElements",
    "description": "Read Text Elements (text symbols / selection texts) XML for a Class or Program.",
    "inputSchema": {
      "type": "object",
      "properties": {
        "object_type": { "type": "string", "description": "CLAS or PROG" },
        "name": { "type": "string" }
      },
      "required": ["object_type", "name"]
    }
  },
  {
    "name": "ModifyTextElements",
    "description": "Update Text Elements XML for a Class or Program using ADT lock/PUT/unlock.",
    "inputSchema": {
      "type": "object",
      "properties": {
        "object_type": { "type": "string" },
        "name": { "type": "string" },
        "body": { "type": "string" },
        "transport": { "type": "string" }
      },
      "required": ["object_type", "name", "body"]
    }
  },
  {
    "name": "GetMessageClass",
    "description": "Read an ABAP Message Class (MSAG) XML definition.",
    "inputSchema": {
      "type": "object",
      "properties": {
        "name": { "type": "string" }
      },
      "required": ["name"]
    }
  },
  {
    "name": "CreateMessageClass",
    "description": "Create an ABAP Message Class (MSAG/N).",
    "inputSchema": {
      "type": "object",
      "properties": {
        "name": { "type": "string" },
        "description": { "type": "string" },
        "package": { "type": "string" },
        "transport": { "type": "string" }
      },
      "required": ["name", "description", "package"]
    }
  },
  {
    "name": "ModifyMessageClass",
    "description": "Update an ABAP Message Class (MSAG) XML definition.",
    "inputSchema": {
      "type": "object",
      "properties": {
        "name": { "type": "string" },
        "body": { "type": "string" },
        "transport": { "type": "string" }
      },
      "required": ["name", "body"]
    }
  },
  {
    "name": "GetAbapHelp",
    "description": "Fetch ABAP Language Help (F1) HTML documentation for a keyword.",
    "inputSchema": {
      "type": "object",
      "properties": {
        "keyword": { "type": "string" }
      },
      "required": ["keyword"]
    }
  },
  {
    "name": "GetInactiveObjects",
    "description": "List all inactive ABAP repository objects for the current user (/sap/bc/adt/activation/inactiveobjects).",
    "inputSchema": {
      "type": "object",
      "properties": {}
    }
  },
  {
    "name": "GetObjectRevisions",
    "description": "Fetch revision/version history feed for an ADT object URI.",
    "inputSchema": {
      "type": "object",
      "properties": {
        "object_uri": { "type": "string" }
      },
      "required": ["object_uri"]
    }
  },
  {
    "name": "GetActiveSource",
    "description": "Fetch the active (?version=active) source code of an ADT object for Active vs. Inactive diff comparison.",
    "inputSchema": {
      "type": "object",
      "properties": {
        "object_uri": { "type": "string" }
      },
      "required": ["object_uri"]
    }
  },
  {
    "name": "ReleaseTransport",
    "description": "Release a modifiable transport request or task.",
    "inputSchema": {
      "type": "object",
      "properties": {
        "transport": { "type": "string", "description": "Transport request or task number (e.g. A4HK900123)" }
      },
      "required": ["transport"]
    }
  },
  {
    "name": "DeleteTransport",
    "description": "Delete an empty/modifiable transport request or task.",
    "inputSchema": {
      "type": "object",
      "properties": {
        "transport": { "type": "string", "description": "Transport request or task number (e.g. A4HK900123)" }
      },
      "required": ["transport"]
    }
  },
  {
    "name": "CreatePackage",
    "description": "Create a new ABAP package (DEVC/K) — local ($*) or transportable.",
    "inputSchema": {
      "type": "object",
      "properties": {
        "package_name": { "type": "string", "description": "Package name (e.g. ZMY_PKG or $MY_LOCAL)" },
        "description": { "type": "string", "description": "Short description" },
        "super_package": { "type": "string", "description": "Optional superpackage name" },
        "software_component": { "type": "string", "description": "Software component (default: LOCAL for $*, HOME otherwise)" },
        "transport_layer": { "type": "string", "description": "Optional transport layer (e.g. ZSAP)" },
        "package_type": { "type": "string", "description": "Package type (default: development)" },
        "transport": { "type": "string", "description": "Transport request (required for non-local packages)" }
      },
      "required": ["package_name"]
    }
  },
  {
    "name": "GetObjectProperties",
    "description": "Fetch full ADT object properties/attributes XML (name, type, description, package, owner, dates, language, version, software component, transport layer).",
    "inputSchema": {
      "type": "object",
      "properties": {
        "object_uri": { "type": "string", "description": "ADT object URI (e.g. /sap/bc/adt/oo/classes/zcl_demo or /sap/bc/adt/packages/zpkg)" }
      },
      "required": ["object_uri"]
    }
  },
  {
    "name": "DiscoverObjectTypes",
    "description": "Query /sap/bc/adt/discovery to list available ADT creation collections (href, title, accepted Content-Types) supported by this SAP system.",
    "inputSchema": {
      "type": "object",
      "properties": {
        "filter": { "type": "string", "description": "Optional substring filter (e.g. auth, nrob, badi, transformation, fior, job)" }
      }
    }
  },
  {
    "name": "CreateGenericAdtObject",
    "description": "Create any ABAP Repository Object via a discovered /sap/bc/adt/... collection URI, Content-Type, and XML payload. Use DiscoverObjectTypes first to find the exact endpoint and media type.",
    "inputSchema": {
      "type": "object",
      "properties": {
        "collection_uri": { "type": "string", "description": "ADT POST collection URI starting with /sap/bc/adt/" },
        "content_type": { "type": "string", "description": "Accepted media type from DiscoverObjectTypes" },
        "body": { "type": "string", "description": "XML payload for the new ADT object" },
        "accept": { "type": "string", "description": "Optional Accept header" },
        "transport": { "type": "string", "description": "Optional transport request number (corrNr)" }
      },
      "required": ["collection_uri", "content_type", "body"]
    }
  },
  {
    "name": "CreateInterface",
    "description": "Create an ABAP interface (ZIF_*) in a package, optionally with its initial source. Implemented in the dispatcher but was missing from the catalog until now.",
    "inputSchema": {
      "type": "object",
      "properties": {
        "interface_name": { "type": "string", "description": "Interface name, e.g. ZIF_ORDER_SERVICE" },
        "description": { "type": "string", "description": "Short description" },
        "package": { "type": "string", "description": "Target package, e.g. $TMP or a Z* package" },
        "source_code": { "type": "string", "description": "Optional initial interface source" },
        "transport": { "type": "string", "description": "Transport request (not needed for $TMP)" }
      },
      "required": ["interface_name", "description", "package"]
    }
  },
  {
    "name": "ModifyInterfaceSource",
    "description": "Replace the full source of an existing ABAP interface. Read it with GetInterface first.",
    "inputSchema": {
      "type": "object",
      "properties": {
        "interface_name": { "type": "string", "description": "Interface name" },
        "source_code": { "type": "string", "description": "New full interface source" },
        "transport": { "type": "string", "description": "Transport request (not needed for $TMP)" }
      },
      "required": ["interface_name", "source_code"]
    }
  },
  {
    "name": "ListRuntimeDumps",
    "description": "[read-only][runtime] List ABAP short dumps (ST22) from the ADT runtime dump feed, newest first. Optional user filter, page size and cursor. Returns id, title, exception category, timestamp and author per dump. Use GetRuntimeDumpById for the full text of one dump. Feed paging uses the `to` cursor returned as next_to (the feed does not support $skip).",
    "inputSchema": {
      "type": "object",
      "properties": {
        "user": {
          "type": "string",
          "description": "Optional ABAP user name filter (letters, digits, _ and / only)."
        },
        "top": {
          "type": "number",
          "description": "Maximum entries to return (1..200, default 50)."
        },
        "to": {
          "type": "string",
          "description": "Paging cursor: 14-digit timestamp (YYYYMMDDHHMMSS) taken from next_to of a previous call."
        }
      },
      "required": []
    }
  },
  {
    "name": "GetRuntimeDumpById",
    "description": "[read-only][runtime] Fetch the full ST22 short dump text for one dump id (as returned by ListRuntimeDumps). Returns plain text, clamped to 20000 characters.",
    "inputSchema": {
      "type": "object",
      "properties": {
        "dump_id": {
          "type": "string",
          "description": "Dump id from ListRuntimeDumps, e.g. a 32-character SAP dump id."
        }
      },
      "required": [
        "dump_id"
      ]
    }
  },
  {
    "name": "ListRuntimeSystemMessages",
    "description": "[read-only][runtime] List system messages from the ADT runtime feed (SAP system-wide announcements such as downtime or maintenance notices) with id, title, category, author and timestamp.",
    "inputSchema": {
      "type": "object",
      "properties": {},
      "required": []
    }
  },
  {
    "name": "GetPackageContents",
    "description": "[read-only][navigation] List the direct children of a package (subpackages and repository objects) via the ADT repository node structure. Optional object_type filter (e.g. CLAS/OC, PROG/P, DEVC/K) applied to the result.",
    "inputSchema": {
      "type": "object",
      "properties": {
        "package_name": {
          "type": "string",
          "description": "Package name, e.g. ZMY_PACKAGE or $TMP."
        },
        "object_type": {
          "type": "string",
          "description": "Optional ADT object type filter, e.g. CLAS/OC, PROG/P, DEVC/K."
        }
      },
      "required": [
        "package_name"
      ]
    }
  },
  {
    "name": "GetPackageTree",
    "description": "[read-only][navigation] Recursive package tree: lists subpackages and their objects down to max_depth levels (1..3, default 2). Stops after 500 nodes and reports truncation. Read-only.",
    "inputSchema": {
      "type": "object",
      "properties": {
        "package_name": {
          "type": "string",
          "description": "Root package name, e.g. ZMY_PACKAGE."
        },
        "max_depth": {
          "type": "number",
          "description": "Levels to expand (1..3, default 2)."
        }
      },
      "required": [
        "package_name"
      ]
    }
  },
  {
    "name": "GetObjectStructure",
    "description": "[read-only][navigation] Object structure outline of one ADT object (classes: sections, methods, attributes, events; programs: forms, includes and their elements). Returns a depth-indented list of name, type, visibility and URI.",
    "inputSchema": {
      "type": "object",
      "properties": {
        "object_uri": {
          "type": "string",
          "description": "ADT object URI, e.g. /sap/bc/adt/oo/classes/zcl_my_class or /sap/bc/adt/programs/programs/zmy_report."
        }
      },
      "required": [
        "object_uri"
      ]
    }
  },
  {
    "name": "ListObjectsByType",
    "description": "[read-only][navigation] List repository objects of one ADT object type matching a name pattern, optionally limited to one package. Uses the ADT quick search with an object type filter. Examples: CLAS/OC with query ZCL_*, PROG/P with query Z*, DDLS/DF with query ZI_*.",
    "inputSchema": {
      "type": "object",
      "properties": {
        "object_type": {
          "type": "string",
          "description": "ADT object type, e.g. CLAS/OC, PROG/P, INTF/OI, FUGR/F, DDLS/DF, DEVC/K."
        },
        "query": {
          "type": "string",
          "description": "Name pattern (default *), e.g. ZCL_* or ZI_*."
        },
        "package_name": {
          "type": "string",
          "description": "Optional package filter applied to the results."
        },
        "max_results": {
          "type": "number",
          "description": "Maximum results (1..1000, default 100)."
        }
      },
      "required": [
        "object_type"
      ]
    }
  },
  {
    "name": "GetObjectVersionSource",
    "description": "[read-only][navigation] Read one historical source version of an object. Pass the version content URI exactly as listed by GetObjectRevisions (must start with /sap/bc/adt/). Returns the source text.",
    "inputSchema": {
      "type": "object",
      "properties": {
        "version_uri": {
          "type": "string",
          "description": "Version content URI from GetObjectRevisions, e.g. /sap/bc/adt/programs/programs/zmy_report/source/main/versions/1/20260101120000/content."
        }
      },
      "required": [
        "version_uri"
      ]
    }
  },
  {
    "name": "GetEnhancementSpot",
    "description": "[read-only][enhancement] Read an enhancement spot definition (ADT enhancement spot XML: spot name, enhancement sections and their metadata).",
    "inputSchema": {
      "type": "object",
      "properties": {
        "spot_name": {
          "type": "string",
          "description": "Enhancement spot name, e.g. ES_SAPMV45A."
        }
      },
      "required": [
        "spot_name"
      ]
    }
  },
  {
    "name": "GetEnhancementImplementation",
    "description": "[read-only][enhancement] Read the source of an enhancement implementation inside an enhancement spot (ADT source main).",
    "inputSchema": {
      "type": "object",
      "properties": {
        "spot_name": {
          "type": "string",
          "description": "Enhancement spot name, e.g. ES_SAPMV45A."
        },
        "implementation_name": {
          "type": "string",
          "description": "Enhancement implementation name."
        }
      },
      "required": [
        "spot_name",
        "implementation_name"
      ]
    }
  },
  {
    "name": "ValidateObjectName",
    "description": "[read-only][name check] Check whether an object name is valid and available before creating it (ADT name validation: name rules, existence, package and description). Supports CLAS, INTF and PROG. Returns valid true/false plus the checklist messages. Does not create anything.",
    "inputSchema": {
      "type": "object",
      "properties": {
        "object_type": {
          "type": "string",
          "enum": [
            "CLAS",
            "INTF",
            "PROG"
          ],
          "description": "Object type to validate."
        },
        "name": {
          "type": "string",
          "description": "Proposed object name, e.g. ZCL_MY_CLASS."
        },
        "package_name": {
          "type": "string",
          "description": "Optional target package (e.g. ZMY_PACKAGE or $TMP)."
        },
        "description": {
          "type": "string",
          "description": "Optional description to validate."
        }
      },
      "required": [
        "object_type",
        "name"
      ]
    }
  },
  {
    "name": "GetSessionInfo",
    "description": "[read-only][session] Show the current SAP session context: configured user, client, language, auth mode, host (no password), transport mode, and the HTTP status of one discovery probe.",
    "inputSchema": {
      "type": "object",
      "properties": {},
      "required": []
    }
  }
];

/** Exact 52 core tool names exposed when ABAPKIT_LEAN_TOOLS=true or --lean is passed. */
export const CORE_TOOL_NAMES: string[] = [
  "SearchObject",
  "CodeSearch",
  "GetClass",
  "GetProgram",
  "GetInclude",
  "GetFunction",
  "GetTable",
  "GetTableContents",
  "QueryTable",
  "GetPackage",
  "GetObjectPackage",
  "GetTransaction",
  "GetClassMethod",
  "CheckSyntax",
  "GetTransports",
  "CreateTransport",
  "CreateDdicDomain",
  "CreateDdicDataElement",
  "CreateDdicStructure",
  "CreateDdicTableType",
  "CreateDdicDbTable",
  "CreateProgram",
  "CreateInclude",
  "CreateClass",
  "ModifyClassMethod",
  "ModifyInclude",
  "PatchClassSource",
  "SmartModifyClass",
  "SmartModifyProgram",
  "ActivateClass",
  "ActivateProgram",
  "ActivateFunction",
  "ActivateObjects",
  "GetDeploymentStatus",
  "ReleaseLock",
  "WhereUsed",
  "CreateTable",
  "ModifyTable",
  "CreateCDS",
  "GetCDS",
  "ModifyCdsSource",
  "CreateBehaviorDefinition",
  "GetBehaviorDefinition",
  "ModifyBehaviorDefinition",
  "CreateBehaviorImplementation",
  "CreateServiceDefinition",
  "GetServiceDefinition",
  "ModifyServiceDefinition",
  "CreateServiceBinding",
  "GetServiceBinding",
  "CreateRunnerClass",
  "RunClass",
  "CreateMetadataExtension",
  "GetMetadataExtension",
  "ModifyMetadataExtension",
  "CreateDcl",
  "GetDcl",
  "ModifyDcl",
  "PublishServiceBinding"
];

/** Exact 3 meta-tools exposed alongside CORE_TOOL_NAMES in lean mode. */
export const META_TOOLS: ToolDefinition[] = [
  {
    "name": "ListSapTools",
    "description": "List the full SAP ADT tool catalog (names + descriptions). Optionally filter by keyword (e.g. create/cds/rap/ddic/transport). Use to discover a tool not in your visible set, then DescribeSapTool + CallSapTool to use it.",
    "inputSchema": {
      "type": "object",
      "properties": {
        "category": {
          "type": "string",
          "description": "Optional keyword filter, e.g. create/cds/rap/ddic/transport"
        }
      }
    }
  },
  {
    "name": "DescribeSapTool",
    "description": "Return the input parameters (JSON schema) for a named SAP ADT tool. Call this before CallSapTool for any tool not already in your visible set.",
    "inputSchema": {
      "type": "object",
      "properties": {
        "name": {
          "type": "string",
          "description": "Exact tool name, e.g. CreateBehaviorDefinition"
        }
      },
      "required": [
        "name"
      ]
    }
  },
  {
    "name": "CallSapTool",
    "description": "Invoke any SAP ADT tool by name with its arguments. Use for tools not in your visible set (discover via ListSapTools, params via DescribeSapTool). Example: CallSapTool(name=\"CreateCDS\", args={ name, package, transport, ddl_source }).",
    "inputSchema": {
      "type": "object",
      "properties": {
        "name": {
          "type": "string",
          "description": "Tool name to invoke"
        },
        "args": {
          "type": "object",
          "description": "Arguments object for that tool"
        }
      },
      "required": [
        "name"
      ]
    }
  }

];

export const TOOL_BY_NAME = new Map<string, ToolDefinition>(
  ALL_TOOLS.map((t) => [t.name, t]),
);
