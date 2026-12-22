export interface RewriteResult {
  source: string;
  changes: string[];
}

export interface DiffResult {
  identical: boolean;
  firstDivergentLine?: number;
  expectedLine?: string;
  actualLine?: string;
}

/** Normalize ABAP table DDL for ABAP Cloud / modern ADT acceptance. */
export function normalizeTableDdlForCloud(source: string): RewriteResult {
  const changes: string[] = [];
  let out = source;

  if (!/@EndUserText\.label\s*:/i.test(out)) {
    out = `@EndUserText.label : 'Generated table'\n${out}`;
    changes.push("Added missing @EndUserText.label annotation");
  }
  if (!/@AbapCatalog\.tableCategory\s*:/i.test(out)) {
    out = out.replace(/(@EndUserText\.label[^\n]*\n)/i, `$1@AbapCatalog.tableCategory : #TRANSPARENT\n`);
    changes.push("Added @AbapCatalog.tableCategory : #TRANSPARENT");
  }
  if (!/@AbapCatalog\.deliveryClass\s*:/i.test(out)) {
    out = out.replace(/(@EndUserText\.label[^\n]*\n)/i, `$1@AbapCatalog.deliveryClass : #A\n`);
    changes.push("Added @AbapCatalog.deliveryClass : #A");
  }
  if (!/@AbapCatalog\.enhancement\.category\s*:/i.test(out)) {
    out = out.replace(/(@EndUserText\.label[^\n]*\n)/i, `$1@AbapCatalog.enhancement.category : #NOT_EXTENSIBLE\n`);
    changes.push("Added @AbapCatalog.enhancement.category : #NOT_EXTENSIBLE");
  }
  if (!/@AbapCatalog\.dataMaintenance\s*:/i.test(out)) {
    out = out.replace(/(@EndUserText\.label[^\n]*\n)/i, `$1@AbapCatalog.dataMaintenance : #RESTRICTED\n`);
    changes.push("Added @AbapCatalog.dataMaintenance : #RESTRICTED");
  }

  return { source: out, changes };
}

/** Convert legacy `*"` parameter comment blocks into modern inline FUNCTION signatures. */
export function convertLegacyFmSourceToInline(source: string): RewriteResult {
  if (!/^\s*\*""?\s/m.test(source) && !/^\s*\*"/m.test(source)) {
    return { source, changes: [] };
  }
  const lines = source.split(/\r?\n/);
  const funcMatchIdx = lines.findIndex((l) => /^\s*FUNCTION\s+\S+/i.test(l));
  if (funcMatchIdx === -1) return { source, changes: [] };

  const importing: string[] = [];
  const exporting: string[] = [];
  const changing: string[] = [];
  const tables: string[] = [];
  const exceptions: string[] = [];
  type FmSection = "IMPORTING" | "EXPORTING" | "CHANGING" | "TABLES" | "EXCEPTIONS" | null;
  let section: FmSection = null;
  let endCommentIdx = funcMatchIdx;

  for (let i = funcMatchIdx + 1; i < lines.length; i++) {
    const line = lines[i];
    if (!/^\s*\*"/.test(line)) break;
    endCommentIdx = i;
    const stripped = line.replace(/^\s*\*""?\s?/, "").trim();
    if (/^-{2,}/.test(stripped) || stripped.length === 0) continue;
    const secMatch = stripped.match(/^(IMPORTING|EXPORTING|CHANGING|TABLES|EXCEPTIONS)\b/i);
    if (secMatch) {
      section = secMatch[1].toUpperCase() as FmSection;
      continue;
    }
    const cleanParam = stripped.replace(/\s+DEFAULT\s+.*$/i, "").trim();
    if (section === "IMPORTING" && cleanParam) importing.push(`  ${cleanParam}`);
    if (section === "EXPORTING" && cleanParam) exporting.push(`  ${cleanParam}`);
    if (section === "CHANGING" && cleanParam) changing.push(`  ${cleanParam}`);
    if (section === "TABLES" && cleanParam) tables.push(`  ${cleanParam}`);
    if (section === "EXCEPTIONS" && cleanParam) exceptions.push(`  ${cleanParam}`);
  }

  if (endCommentIdx === funcMatchIdx) {
    return { source, changes: [] };
  }

  const funcHeader = lines[funcMatchIdx].replace(/\.\s*$/, "").trim();
  const sigParts: string[] = [funcHeader];
  if (importing.length) sigParts.push("  IMPORTING", ...importing);
  if (exporting.length) sigParts.push("  EXPORTING", ...exporting);
  if (changing.length) sigParts.push("  CHANGING", ...changing);
  if (tables.length) sigParts.push("  TABLES", ...tables);
  if (exceptions.length) sigParts.push("  EXCEPTIONS", ...exceptions);
  sigParts[sigParts.length - 1] = `${sigParts[sigParts.length - 1]}.`;

  const rebuilt = [...lines.slice(0, funcMatchIdx), ...sigParts, ...lines.slice(endCommentIdx + 1)].join("\n");
  return {
    source: rebuilt,
    changes: ["Converted legacy *\" parameter comment block to inline FUNCTION signature"],
  };
}

/** Strip strict(2)/strict(...) clause from Behavior Definition when rejected by older releases. */
export function stripStrictModeFromBdef(source: string): RewriteResult {
  const updated = source.replace(/^\s*strict\s*\([^)]*\)\s*;\s*$/gim, "").replace(/^\s*strict\s*;\s*$/gim, "");
  return {
    source: updated,
    changes: updated !== source ? ["Stripped strict mode declaration from BDEF"] : [],
  };
}

/** Inject required RAP draft actions (Edit, Activate, Discard, Resume, Prepare) if missing in a draft BDEF. */
export function injectRequiredDraftActions(source: string): RewriteResult {
  if (!/\bwith\s+draft\b/i.test(source)) {
    return { source, changes: [] };
  }
  const required = ["Edit", "Activate", "Discard", "Resume", "Prepare"];
  const missing = required.filter((act) => !new RegExp(`\\bdraft\\s+action\\s+${act}\\b`, "i").test(source));
  if (missing.length === 0) {
    return { source, changes: [] };
  }
  const injection = missing.map((act) => {
    if (act === "Prepare") return "  draft determine action Prepare;";
    return `  draft action ${act};`;
  });
  const m = source.match(/\bdefine\s+behavior\s+for\b[\s\S]*?\{/i);
  if (!m || m.index === undefined) return { source, changes: [] };
  const insertAt = m.index + m[0].length;
  const updated = `${source.slice(0, insertAt)}\n${injection.join("\n")}${source.slice(insertAt)}`;
  return {
    source: updated,
    changes: [`Injected missing draft actions: ${missing.join(", ")}`],
  };
}

/** Strip authorization master (instance) declarations from BDEF when unsupported or causing errors. */
export function stripInstanceAuthFromBdef(source: string): RewriteResult {
  const updated = source.replace(/authorization\s+master\s*\(\s*instance\s*\)/gi, "authorization master ( global )");
  return {
    source: updated,
    changes: updated !== source ? ["Replaced instance authorization master with global"] : [],
  };
}

/** Strip client field mappings from BDEF mapping block. */
export function stripClientMappingFromBdef(source: string): RewriteResult {
  const updated = source.replace(/^\s*client\s*=\s*client\s*;\s*$/gim, "");
  return {
    source: updated,
    changes: updated !== source ? ["Stripped client = client mapping from BDEF"] : [],
  };
}

/** Strip explicit mandt/client selection from CDS view DDL source. */
export function stripClientFieldFromCds(source: string): RewriteResult {
  const updated = source.replace(/^\s*(?:key\s+)?(?:mandt|client)\s*,?\s*$/gim, "");
  return {
    source: updated,
    changes: updated !== source ? ["Stripped explicit client/mandt field from CDS view"] : [],
  };
}

/** Check that selected fields in a CDS DDL source exist in a table definition text. */
export function validateDdlFieldsAgainstTable(cdsSource: string, tableSource: string): string[] {
  const missing: string[] = [];
  const tableLower = tableSource.toLowerCase();
  const selectMatch = cdsSource.match(/\bselect\s+from\s+\S+[\s\S]*?\{([\s\S]*?)\}/i);
  if (!selectMatch) return missing;

  const body = selectMatch[1];
  for (const rawLine of body.split(/[\r\n,]+/)) {
    const line = rawLine.replace(/\/\/.*$/, "").trim();
    if (!line || line.startsWith("@") || line.startsWith("_")) continue;
    const fieldMatch = line.match(/^(?:key\s+)?([a-zA-Z0-9_]+)(?:\s+as\s+[a-zA-Z0-9_]+)?/i);
    if (!fieldMatch) continue;
    const field = fieldMatch[1];
    if (/^(association|composition|virtual)$/i.test(field)) continue;
    if (!new RegExp(`\\b${field.toLowerCase()}\\b`).test(tableLower)) {
      missing.push(field);
    }
  }
  return [...new Set(missing)];
}

/**
 * Legacy helper: inserts permissive TODO authorization handler stubs into RAP local classes
 * when a BDEF requires get_global_authorizations / get_instance_authorizations.
 */
export function injectAuthHandlersInLocals(localSource: string): RewriteResult {
  const changes: string[] = [];
  let out = localSource;
  if (!/\bget_global_authorizations\b/i.test(out)) {
    const defHook = /(METHODS\s+\w+\s+FOR\s+MODIFY[\s\S]*?\.)/i;
    if (defHook.test(out)) {
      out = out.replace(
        defHook,
        `$1\n    METHODS get_global_authorizations FOR GLOBAL AUTHORIZATION\n      IMPORTING REQUEST requested_authorizations FOR \\#entity RESULT result.`,
      );
      changes.push("Declared TODO get_global_authorizations stub");
    }
    const implHook = /(ENDCLASS\.\s*)$/i;
    if (implHook.test(out) && /IMPLEMENTATION/i.test(out)) {
      out = out.replace(
        implHook,
        `  METHOD get_global_authorizations.\n    " TODO: Replace permissive stub with real authorization checks\n  ENDMETHOD.\n$1`,
      );
      changes.push("Inserted TODO get_global_authorizations implementation stub");
    }
  }
  return { source: out, changes };
}

/** Compare PUT source against `?version=active` source line-by-line. */
export function diffActiveVsPut(expected: string, actual: string): DiffResult {
  const normalize = (s: string) => s.replace(/\r\n/g, "\n").replace(/\r/g, "\n").trimEnd();
  const expLines = normalize(expected).split("\n");
  const actLines = normalize(actual).split("\n");
  const maxLen = Math.max(expLines.length, actLines.length);

  for (let i = 0; i < maxLen; i++) {
    const e = (expLines[i] ?? "").trimEnd();
    const a = (actLines[i] ?? "").trimEnd();
    if (e !== a) {
      return {
        identical: false,
        firstDivergentLine: i + 1,
        expectedLine: e,
        actualLine: a,
      };
    }
  }
  return { identical: true };
}
