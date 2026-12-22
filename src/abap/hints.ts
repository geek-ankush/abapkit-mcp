import type { ShortDumpInfo } from "../types.js";

export function hintForException(exceptionClass: string, exceptionText: string): string {
  const cls = exceptionClass.toUpperCase();
  const txt = exceptionText.toLowerCase();

  if (cls.includes("CX_SY_ZERODIVIDE")) {
    return "Division by zero: guard the divisor against 0 before dividing.";
  }
  if (cls.includes("CX_SY_ITAB_LINE_NOT_FOUND")) {
    return "Internal table line not found: check `line_exists(...)` or wrap `itab[ ... ]` in `OPTIONAL` / `TRY..CATCH`.";
  }
  if (cls.includes("CX_SY_REF_IS_INITIAL")) {
    return "Null object reference: check `IS BOUND` before dereferencing.";
  }
  if (cls.includes("CX_SY_RANGE_OUT_OF_BOUNDS")) {
    return "Substring/range out of bounds: check `strlen( ... )` before offset/length access.";
  }
  if (cls.includes("CX_SY_CONVERSION_NO_NUMBER")) {
    return "Non-numeric string converted to numeric type: validate input format before assignment.";
  }
  if (txt.includes("not authorized") || txt.includes("no authorization") || cls.includes("AUTHORITY")) {
    return "Authorization failure: verify user roles/authorizations (SU53) for the target object or transport.";
  }
  if (txt.includes("locked") || txt.includes("enqueue")) {
    return "Object is locked by another user or session: use ReleaseLock or check SM12 / SE01.";
  }
  if (txt.includes("transport") || txt.includes("correction")) {
    return "Transport required or invalid: check GetTransports or create a request via CreateTransport.";
  }
  if (txt.includes("inactive")) {
    return "Dependent object is inactive: activate referenced objects first via ActivateObjects.";
  }
  return "Inspect the full exception text and latest ST22 short dump if available.";
}

export function parseShortDumpAtom(xml: string): ShortDumpInfo | null {
  const entryMatch = xml.match(/<atom:entry[\s\S]*?<\/atom:entry>/i) ?? xml.match(/<entry[\s\S]*?<\/entry>/i);
  if (!entryMatch) return null;
  const entry = entryMatch[0];

  const pick = (re: RegExp) => entry.match(re)?.[1]?.trim();
  const title = pick(/<(?:atom:)?title[^>]*>([\s\S]*?)<\/(?:atom:)?title>/i) ?? "Short Dump";
  const summary = pick(/<(?:atom:)?summary[^>]*>([\s\S]*?)<\/(?:atom:)?summary>/i);
  const excMatch = summary?.match(/\b(CX_[A-Z0-9_]+)\b/i);

  return {
    title,
    exceptionClass: excMatch?.[1],
    message: summary,
    raw: entry.slice(0, 2000),
  };
}
