// Local static analysis of ABAP source with abaplint (no SAP system or network needed).

export const MAX_LINT_BYTES = 50 * 1024;
export const LINT_TIMEOUT_MS = 10_000;

export interface LintFinding {
  line: number;
  column: number;
  endLine: number;
  endColumn: number;
  severity: "error" | "warning" | "info";
  ruleKey: string;
  message: string;
}

export interface LintResult {
  success: boolean;
  error?: string;
  errorCount: number;
  warningCount: number;
  infoCount: number;
  findings: LintFinding[];
}

const RULES: Record<string, unknown> = {
  parser_error: true,
  check_syntax: true,
  unknown_types: true,
  "7bit_ascii": true,
  begin_end_names: true,
  cloud_types: true,
  empty_statement: true,
  empty_structure: true,
  exit_or_check: true,
  functional_writing: true,
  if_in_if: true,
  implement_methods: true,
  indentation: true,
  keyword_case: true,
  line_length: { length: 120 },
  max_one_statement: true,
  method_length: { statements: 100 },
  nesting: { depth: 5 },
  obsolete_statement: true,
  prefer_is_not: true,
  prefer_returning_to_exporting: true,
  prefer_xsdbool: true,
  preferred_compare_operator: true,
  sequential_blank: true,
  short_case: true,
  space_before_colon: true,
  space_before_dot: true,
  sql_escape_host_variables: true,
  try_without_catch: true,
  unreachable_code: true,
  unused_variables: true,
  use_bool_expression: true,
  use_new: true,
  when_others_last: true,
  whitespace_end: true,
  class_attribute_names: true,
  local_class_naming: true,
  local_variable_names: true,
  method_parameter_names: true,
  object_naming: true,
  types_naming: true,
};

/** Pick an abaplint file type from the source so the right rules run (class is the common default). */
export function detectAbaplintFilename(code: string, provided?: string): string {
  if (provided && /\.(clas|intf|fugr|prog|ddls|dcls|bdef|srvd|srvb)\.(abap|asddls|asdcls|asbdef|asrvd)$/i.test(provided)) {
    return provided;
  }
  const upper = code.toUpperCase();
  const named = (re: RegExp): string | undefined => code.match(re)?.[1]?.toLowerCase();
  const cls = named(/CLASS\s+(\w+)\s+DEFINITION/i);
  if (cls) return `${cls}.clas.abap`;
  const intf = named(/INTERFACE\s+(\w+)\s*\./i);
  if (intf) return `${intf}.intf.abap`;
  if (upper.includes("FUNCTION-POOL") || upper.includes("FUNCTION ")) return `${named(/FUNCTION\s+(\w+)/i) ?? "code"}.fugr.abap`;
  const prog = named(/REPORT\s+(\w+)/i);
  if (prog) return `${prog}.prog.abap`;
  if (upper.includes("DEFINE VIEW") || upper.includes("@ACCESSCONTROL") || upper.includes("DEFINE TABLE FUNCTION")) {
    return `${named(/DEFINE\s+(?:ROOT\s+)?VIEW\s+(?:ENTITY\s+)?(\w+)/i) ?? "code"}.ddls.asddls`;
  }
  if (upper.includes("DEFINE BEHAVIOR FOR")) return `${named(/DEFINE\s+BEHAVIOR\s+FOR\s+(\w+)/i) ?? "code"}.bdef.asbdef`;
  if (upper.includes("@MAPPINGROLE") || upper.includes("DEFINE ROLE")) return "code.dcls.asdcls";
  return "code.clas.abap";
}

function severityOf(value: unknown): "error" | "warning" | "info" {
  const s = String(value).toLowerCase();
  if (s.includes("error")) return "error";
  if (s.includes("warning")) return "warning";
  return "info";
}

export async function lintAbap(code: string, filename?: string, version: "Cloud" | "Standard" = "Cloud"): Promise<LintResult> {
  const empty = { errorCount: 0, warningCount: 0, infoCount: 0, findings: [] as LintFinding[] };
  if (!code || !code.trim()) return { success: true, ...empty };
  const bytes = Buffer.byteLength(code, "utf8");
  if (bytes > MAX_LINT_BYTES) {
    return { success: false, error: `Code is ${Math.round(bytes / 1024)}KB; limit is ${MAX_LINT_BYTES / 1024}KB`, ...empty };
  }

  let timer: NodeJS.Timeout | undefined;
  try {
    const abaplint = await import("@abaplint/core");
    const config = { global: { files: "/**/*.*" }, syntax: { version, errorNamespace: "^(Z|Y|LCL_|TY_|LIF_)" }, rules: RULES };
    const work = (async () => {
      const reg = new abaplint.Registry(new abaplint.Config(JSON.stringify(config)));
      reg.addFile(new abaplint.MemoryFile(detectAbaplintFilename(code, filename), code));
      await reg.parseAsync();
      return reg.findIssues().map((issue) => ({
        line: issue.getStart().getRow(),
        column: issue.getStart().getCol(),
        endLine: issue.getEnd().getRow(),
        endColumn: issue.getEnd().getCol(),
        severity: severityOf(issue.getSeverity()),
        ruleKey: issue.getKey(),
        message: issue.getMessage(),
      }));
    })();
    const timeout = new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(new Error(`lint timed out after ${LINT_TIMEOUT_MS} ms`)), LINT_TIMEOUT_MS);
    });
    const findings = await Promise.race([work, timeout]);
    return {
      success: true,
      findings,
      errorCount: findings.filter((f) => f.severity === "error").length,
      warningCount: findings.filter((f) => f.severity === "warning").length,
      infoCount: findings.filter((f) => f.severity === "info").length,
    };
  } catch (err) {
    return { success: false, error: `Lint failed: ${err instanceof Error ? err.message : String(err)}`, ...empty };
  } finally {
    if (timer) clearTimeout(timer);
  }
}
