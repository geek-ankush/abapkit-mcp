import { ALL_TOOLS, META_TOOLS } from "./catalog.js";

const ABBREVIATION_RULES: Array<[RegExp, string]> = [
  [/\bbdef\b/gi, "BehaviorDefinition"],
  [/\bsrvd\b/gi, "ServiceDefinition"],
  [/\bsrvb\b/gi, "ServiceBinding"],
  [/\bddls\b/gi, "Cds"],
  [/\bddl\b/gi, "Cds"],
  [/\bfm\b/gi, "FunctionModule"],
  [/\bfugr\b/gi, "FunctionGroup"],
  [/\bfg\b/gi, "FunctionGroup"],
  [/\bcls\b/gi, "Class"],
  [/\bclas\b/gi, "Class"],
  [/\bprog\b/gi, "Program"],
  [/\bintf\b/gi, "Interface"],
  [/\btabl\b/gi, "Table"],
  [/\bdtel\b/gi, "DataElement"],
  [/\bdoma\b/gi, "Domain"],
  [/\bmde\b/gi, "MetadataExtension"],
];

const INLINE_ABBREV_RULES: Array<[RegExp, string]> = [
  [/(bdef)/gi, "BehaviorDefinition"],
  [/(srvd)/gi, "ServiceDefinition"],
  [/(srvb)/gi, "ServiceBinding"],
  [/(ddls|ddl)/gi, "Cds"],
  [/(fugr|fg$)/gi, "FunctionGroup"],
  [/(clas|cls)/gi, "Class"],
  [/(prog)/gi, "Program"],
  [/(intf)/gi, "Interface"],
  [/(tabl)/gi, "Table"],
  [/(dtel)/gi, "DataElement"],
  [/(doma)/gi, "Domain"],
];

const NORMALIZED_MAP = new Map<string, string>();
for (const tool of [...ALL_TOOLS, ...META_TOOLS]) {
  NORMALIZED_MAP.set(tool.name.toLowerCase(), tool.name);
  NORMALIZED_MAP.set(`mcp${tool.name.toLowerCase()}`, tool.name);
  NORMALIZED_MAP.set(tool.name.toLowerCase().replace(/[^a-z0-9]/g, ""), tool.name);
}

export function expandAbbreviations(input: string): string {
  let out = input;
  for (const [pattern, replacement] of ABBREVIATION_RULES) {
    out = out.replace(pattern, replacement);
  }
  return out;
}

export function normalizeToolName(rawName: string): string {
  const trimmed = rawName.trim();
  if (NORMALIZED_MAP.has(trimmed.toLowerCase())) {
    return NORMALIZED_MAP.get(trimmed.toLowerCase())!;
  }
  const stripped = trimmed.toLowerCase().replace(/^mcp[_-]?/, "").replace(/[^a-z0-9]/g, "");
  if (NORMALIZED_MAP.has(stripped)) {
    return NORMALIZED_MAP.get(stripped)!;
  }
  const expanded = expandAbbreviations(trimmed).toLowerCase().replace(/[^a-z0-9]/g, "");
  if (NORMALIZED_MAP.has(expanded)) {
    return NORMALIZED_MAP.get(expanded)!;
  }
  let inlineExpanded = stripped;
  for (const [pattern, replacement] of INLINE_ABBREV_RULES) {
    inlineExpanded = inlineExpanded.replace(pattern, replacement.toLowerCase());
  }
  if (NORMALIZED_MAP.has(inlineExpanded)) {
    return NORMALIZED_MAP.get(inlineExpanded)!;
  }
  return trimmed;
}
