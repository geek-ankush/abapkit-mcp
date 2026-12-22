import { extractAttr, extractTag } from "./xml.js";

function decodeEntities(value: string): string {
  return value
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, "&");
}

function fallbackTruncate(raw: string, label: string, maxLen = 8000): string {
  const trimmed = raw.trim();
  if (!trimmed) return `${label}: (empty response)`;
  return `${label} (raw fallback):\n${trimmed.slice(0, maxLen)}`;
}

/**
 * Parse ADT checkruns XML (`abapCheckRun`) into concise `E/W/I line:col message` lines.
 */
export function parseCheckRunMessages(xml: string): {
  summary: string;
  errorCount: number;
  warningCount: number;
  infoCount: number;
  parsed: boolean;
} {
  const trimmed = xml.trim();
  if (!trimmed) {
    return { summary: "CheckSyntax: PASS (0 errors, 0 warnings)", errorCount: 0, warningCount: 0, infoCount: 0, parsed: true };
  }

  const msgBlocks = [...trimmed.matchAll(/<chkrun:checkMessage\b([^>]*?)(?:\/>|>([\s\S]*?)<\/chkrun:checkMessage>)/gi)];
  const hasCheckEnvelope = /<chkrun:(?:checkReport|checkRunReports|checkMessageList|checkMessage)\b/i.test(trimmed);
  if (msgBlocks.length === 0) {
    if (hasCheckEnvelope) {
      return { summary: "CheckSyntax: PASS (0 errors, 0 warnings)", errorCount: 0, warningCount: 0, infoCount: 0, parsed: true };
    }
    return { summary: fallbackTruncate(trimmed, "CheckSyntax"), errorCount: 0, warningCount: 0, infoCount: 0, parsed: false };
  }

  let errorCount = 0;
  let warningCount = 0;
  let infoCount = 0;
  const lines: string[] = [];

  for (const m of msgBlocks) {
    const attrs = m[1] ?? "";
    const body = m[2] ?? "";
    const rawType = (extractAttr(attrs, "chkrun:type") ?? extractAttr(attrs, "type") ?? "I").toUpperCase();
    const sev = rawType.startsWith("E") || rawType === "A" || rawType === "X" ? "E" : rawType.startsWith("W") ? "W" : "I";
    if (sev === "E") errorCount++;
    else if (sev === "W") warningCount++;
    else infoCount++;

    const uri = extractAttr(attrs, "chkrun:uri") ?? extractAttr(attrs, "uri") ?? "";
    const posMatch = uri.match(/#start=(\d+),(\d+)/i);
    const lineCol = posMatch ? `${posMatch[1]}:${posMatch[2]}` : "-:-";
    const text = decodeEntities(
      extractAttr(attrs, "chkrun:shortText") ??
        extractTag(body, "shortText") ??
        extractTag(body, "text") ??
        "(no message)",
    );
    lines.push(`[${sev}] ${lineCol} — ${text}`);
  }

  const status = errorCount > 0 ? "FAIL" : warningCount > 0 ? "WARN" : "PASS";
  const header = `CheckSyntax: ${status} (${errorCount} error(s), ${warningCount} warning(s), ${infoCount} info)`;
  return {
    summary: `${header}\n${lines.join("\n")}`,
    errorCount,
    warningCount,
    infoCount,
    parsed: true,
  };
}

/**
 * Parse ADT ATC run XML into concise priority / check title / message / URI lines.
 */
export function parseAtcFindings(xml: string): {
  summary: string;
  p1Count: number;
  p2Count: number;
  p3Count: number;
  totalCount: number;
  parsed: boolean;
} {
  const trimmed = xml.trim();
  if (!trimmed) {
    return { summary: "ATC: PASS (0 findings)", p1Count: 0, p2Count: 0, p3Count: 0, totalCount: 0, parsed: true };
  }

  const findings = [...trimmed.matchAll(/<(?:atc:)?finding\b([^>]*?)(?:\/>|>([\s\S]*?)<\/(?:atc:)?finding>)/gi)];
  const hasAtcEnvelope = /<(?:[a-z0-9_-]+:)?(?:worklistRun|worklist|run|objects|object|findings|finding|infos)\b/i.test(trimmed);
  if (findings.length === 0) {
    if (hasAtcEnvelope) {
      const statsMatch = trimmed.match(/<[^>]*type[^>]*>FINDING_STATS<[^>]*>\s*<[^>]*description[^>]*>(\d+),(\d+),(\d+)</i);
      if (statsMatch) {
        const p1 = Number(statsMatch[1]);
        const p2 = Number(statsMatch[2]);
        const p3 = Number(statsMatch[3]);
        const total = p1 + p2 + p3;
        const status = p1 > 0 ? "FAIL" : p2 > 0 ? "WARN" : "PASS";
        return {
          summary: `ATC: ${status} (${total} finding(s): P1=${p1}, P2=${p2}, P3=${p3})`,
          p1Count: p1,
          p2Count: p2,
          p3Count: p3,
          totalCount: total,
          parsed: true,
        };
      }
      return { summary: "ATC: PASS (0 findings)", p1Count: 0, p2Count: 0, p3Count: 0, totalCount: 0, parsed: true };
    }
    return { summary: fallbackTruncate(trimmed, "ATC"), p1Count: 0, p2Count: 0, p3Count: 0, totalCount: 0, parsed: false };
  }

  let p1Count = 0;
  let p2Count = 0;
  let p3Count = 0;
  const lines: string[] = [];

  for (const f of findings) {
    const attrs = f[1] ?? "";
    const body = f[2] ?? "";
    const prio = extractAttr(attrs, "priority") ?? "3";
    if (prio === "1") p1Count++;
    else if (prio === "2") p2Count++;
    else p3Count++;

    const checkTitle = decodeEntities(extractAttr(attrs, "checkTitle") ?? extractTag(body, "checkTitle") ?? "ATC Check");
    const msg = decodeEntities(extractAttr(attrs, "messageTitle") ?? extractTag(body, "messageTitle") ?? "");
    const uri = extractAttr(attrs, "location") ?? extractAttr(attrs, "uri") ?? "";
    lines.push(`[P${prio}] ${checkTitle}${msg ? ` — ${msg}` : ""}${uri ? ` (${uri})` : ""}`);
  }

  const totalCount = findings.length;
  const status = p1Count > 0 ? "FAIL" : p2Count > 0 ? "WARN" : "PASS";
  const header = `ATC: ${status} (${totalCount} finding(s): P1=${p1Count}, P2=${p2Count}, P3=${p3Count})`;
  return {
    summary: `${header}\n${lines.join("\n")}`,
    p1Count,
    p2Count,
    p3Count,
    totalCount,
    parsed: true,
  };
}

/**
 * Parse ADT ABAP Unit XML into pass/fail counts and failing test method details.
 */
export function parseAbapUnitResults(xml: string): {
  summary: string;
  passedCount: number;
  failedCount: number;
  parsed: boolean;
} {
  const trimmed = xml.trim();
  if (!trimmed) {
    return { summary: "ABAP Unit: PASS (0 tests run)", passedCount: 0, failedCount: 0, parsed: true };
  }

  const methods = [...trimmed.matchAll(/<testMethod\b([^>]*?)(?:\/>|>([\s\S]*?)<\/testMethod>)/gi)];
  const hasAunitEnvelope = /<(?:aunit:)?runResult\b|<testClasses\b|<program\b|<alerts\b/i.test(trimmed);
  if (methods.length === 0) {
    if (hasAunitEnvelope) {
      return { summary: "ABAP Unit: PASS (0 test methods found)", passedCount: 0, failedCount: 0, parsed: true };
    }
    return { summary: fallbackTruncate(trimmed, "ABAP Unit"), passedCount: 0, failedCount: 0, parsed: false };
  }

  let passedCount = 0;
  let failedCount = 0;
  const failures: string[] = [];

  for (const m of methods) {
    const attrs = m[1] ?? "";
    const body = m[2] ?? "";
    const name = extractAttr(attrs, "name") ?? "(unknown)";
    const hasAlert = /<alert\b[^>]*kind="(?:failure|exception|warning)"/i.test(body) || /<alert\b[^>]*severity="(?:fatal|critical|tolerable)"/i.test(body);
    if (hasAlert) {
      failedCount++;
      const title = decodeEntities(extractTag(body, "title") ?? extractAttr(body, "title") ?? "Test assertion failed");
      const details = decodeEntities(extractTag(body, "text") ?? "").replace(/\s+/g, " ").trim().slice(0, 200);
      failures.push(`- FAIL ${name}: ${title}${details ? ` — ${details}` : ""}`);
    } else {
      passedCount++;
    }
  }

  const status = failedCount > 0 ? "FAIL" : "PASS";
  const header = `ABAP Unit: ${status} (${passedCount} passed, ${failedCount} failed)`;
  return {
    summary: failures.length > 0 ? `${header}\n${failures.join("\n")}` : header,
    passedCount,
    failedCount,
    parsed: true,
  };
}

/**
 * Parse ADT CodeSearch XML or JSON into concise `OBJECT:line — snippet` lines.
 */
export function parseCodeSearchResults(raw: string): { summary: string; count: number; parsed: boolean } {
  const trimmed = raw.trim();
  if (!trimmed) return { summary: "CodeSearch: 0 matches.", count: 0, parsed: true };

  if (trimmed.startsWith("{") || trimmed.startsWith("[")) {
    try {
      const data = JSON.parse(trimmed) as Record<string, unknown> | Array<Record<string, unknown>>;
      const items = Array.isArray(data)
        ? data
        : Array.isArray((data as Record<string, unknown>).results)
          ? ((data as Record<string, unknown>).results as Array<Record<string, unknown>>)
          : [];
      if (items.length === 0) return { summary: "CodeSearch: 0 matches.", count: 0, parsed: true };
      const lines = items.slice(0, 100).map((it) => {
        const obj = String(it.objectName ?? it.name ?? it.uri ?? "OBJECT");
        const line = it.line ?? it.lineNumber ?? "?";
        const snippet = String(it.snippet ?? it.match ?? it.text ?? "").trim();
        return `${obj}:${line} — ${snippet}`;
      });
      return { summary: `CodeSearch: ${items.length} match(es)\n${lines.join("\n")}`, count: items.length, parsed: true };
    } catch {
      return { summary: fallbackTruncate(trimmed, "CodeSearch"), count: 0, parsed: false };
    }
  }

  const matches = [...trimmed.matchAll(/<(?:[a-z0-9_-]+:)?(?:searchResult|match|result)\b([^>]*?)(?:\/>|>([\s\S]*?)<\/(?:[a-z0-9_-]+:)?(?:searchResult|match|result)>)/gi)];
  if (matches.length === 0) {
    if (/<(?:[a-z0-9_-]+:)?(?:searchResults|codeSearchResults)\b/i.test(trimmed)) {
      return { summary: "CodeSearch: 0 matches.", count: 0, parsed: true };
    }
    return { summary: fallbackTruncate(trimmed, "CodeSearch"), count: 0, parsed: false };
  }

  const lines: string[] = [];
  for (const m of matches.slice(0, 100)) {
    const attrs = m[1] ?? "";
    const body = m[2] ?? "";
    const name = extractAttr(attrs, "adtcore:name") ?? extractAttr(attrs, "objectName") ?? extractAttr(attrs, "name") ?? extractAttr(attrs, "uri") ?? "OBJECT";
    const lineNo = extractAttr(attrs, "line") ?? extractAttr(attrs, "lineNumber") ?? extractTag(body, "line") ?? "?";
    const snippet = decodeEntities(
      extractAttr(attrs, "snippet") ??
        extractTag(body, "snippet") ??
        extractTag(body, "matchedText") ??
        extractTag(body, "text") ??
        "",
    )
      .replace(/\s+/g, " ")
      .trim();
    lines.push(`${name}:${lineNo} — ${snippet}`);
  }
  return { summary: `CodeSearch: ${matches.length} match(es)\n${lines.join("\n")}`, count: matches.length, parsed: true };
}

/**
 * Parse ADT debugger breakpoints XML into concise ID / URI / line / condition lines.
 */
export function parseBreakpoints(xml: string): { summary: string; count: number; parsed: boolean } {
  const trimmed = xml.trim();
  if (!trimmed) return { summary: "Breakpoints: none active.", count: 0, parsed: true };

  const bps = [...trimmed.matchAll(/<(?:dbg:)?breakpoint\b([^>]*?)(?:\/>|>([\s\S]*?)<\/(?:dbg:)?breakpoint>)/gi)];
  if (bps.length === 0) {
    if (/<(?:dbg:)?breakpoints\b/i.test(trimmed)) {
      return { summary: "Breakpoints: none active.", count: 0, parsed: true };
    }
    return { summary: fallbackTruncate(trimmed, "Breakpoints"), count: 0, parsed: false };
  }

  const lines = bps.map((b) => {
    const attrs = b[1] ?? "";
    const id = extractAttr(attrs, "id") ?? "?";
    const uri = extractAttr(attrs, "uri") ?? "";
    const line = extractAttr(attrs, "line") ?? extractAttr(attrs, "lineNumber") ?? (uri.match(/#start=(\d+)/i)?.[1] ?? "?");
    const cond = extractAttr(attrs, "condition") ?? "";
    return `[${id}] ${uri} (line ${line})${cond ? ` WHEN ${decodeEntities(cond)}` : ""}`;
  });
  return { summary: `Breakpoints (${bps.length}):\n${lines.join("\n")}`, count: bps.length, parsed: true };
}

/**
 * Parse ADT debugger call stack XML into concise frame list.
 */
export function parseCallStack(xml: string): string {
  const trimmed = xml.trim();
  if (!trimmed) return "CallStack: (empty)";
  const frames = [...trimmed.matchAll(/<(?:dbg:)?stackEntry\b([^>]*?)\/?\s*>/gi)];
  if (frames.length === 0) {
    if (/<(?:dbg:)?stack\b/i.test(trimmed)) return "CallStack: (no active frames)";
    return fallbackTruncate(trimmed, "CallStack");
  }
  const lines = frames.map((f, i) => {
    const attrs = f[1] ?? "";
    const prog = extractAttr(attrs, "programName") ?? extractAttr(attrs, "objectName") ?? "?";
    const event = extractAttr(attrs, "eventName") ?? extractAttr(attrs, "eventType") ?? "";
    const line = extractAttr(attrs, "line") ?? "?";
    return `#${i} ${prog}${event ? `->${event}` : ""} (line ${line})`;
  });
  return `CallStack (${frames.length} frame(s)):\n${lines.join("\n")}`;
}

/**
 * Parse ADT debugger variables XML into concise name = value lines.
 */
export function parseVariables(xml: string): string {
  const trimmed = xml.trim();
  if (!trimmed) return "Variables: (empty)";
  const vars = [...trimmed.matchAll(/<(?:dbg:)?variable\b([^>]*?)(?:\/>|>([\s\S]*?)<\/(?:dbg:)?variable>)/gi)];
  if (vars.length === 0) {
    if (/<(?:dbg:)?variables\b/i.test(trimmed)) return "Variables: (none)";
    return fallbackTruncate(trimmed, "Variables");
  }
  const lines = vars.map((v) => {
    const attrs = v[1] ?? "";
    const name = extractAttr(attrs, "NAME") ?? extractAttr(attrs, "name") ?? "?";
    const type = extractAttr(attrs, "TYPE_NAME") ?? extractAttr(attrs, "type") ?? "";
    const val = decodeEntities(extractAttr(attrs, "VALUE") ?? extractAttr(attrs, "value") ?? "");
    return `${name}${type ? ` (${type})` : ""} = ${val}`;
  });
  return `Variables (${vars.length}):\n${lines.join("\n")}`;
}

/** Decode the XML entities that ADT uses in attribute values and text. */
function decodeXmlEntities(value: string): string {
  return value
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, "&");
}

export interface RuntimeFeedEntry {
  id: string;
  title: string;
  published: string;
  author: string;
  category: string;
  link: string;
}

/**
 * Parses an ADT runtime Atom feed (dumps or system messages). Accepts prefixed
 * (`atom:entry`) and default-namespace (`entry`) feeds. `nextTo` is the `to`
 * cursor of the feed's `rel="next"` link (the dump feed pages by time).
 */
export function parseRuntimeFeed(xml: string): { entries: RuntimeFeedEntry[]; nextTo: string | null } {
  const entries: RuntimeFeedEntry[] = [];
  for (const m of xml.matchAll(/<(?:atom:)?entry\b[^>]*>([\s\S]*?)<\/(?:atom:)?entry>/gi)) {
    const body = m[1];
    const links = [...body.matchAll(/<(?:atom:)?link\b([^>]*?)\/?>/gi)].map((l) => l[1]);
    const selfLink = links.find((a) => !/rel="next"/i.test(a)) ?? links[0] ?? "";
    const href = decodeXmlEntities(extractAttr(selfLink, "href") ?? "");
    const rawId = (extractTag(body, "id") ?? "").trim();
    const id = href ? decodeURIComponent(href.replace(/\/+$/, "").split("/").pop() ?? "") : rawId;
    entries.push({
      id: id || rawId,
      title: decodeXmlEntities((extractTag(body, "title") ?? "").replace(/\s+/g, " ").trim()),
      published: (extractTag(body, "published") ?? extractTag(body, "updated") ?? "").trim(),
      author: decodeXmlEntities((extractTag(body, "name") ?? "").trim()),
      category: decodeXmlEntities(extractAttr(body.match(/<(?:atom:)?category\b[^>]*>/i)?.[0] ?? "", "term") ?? ""),
      link: href,
    });
  }
  let nextTo: string | null = null;
  for (const l of xml.matchAll(/<(?:atom:)?link\b([^>]*?)\/?>/gi)) {
    if (!/rel="next"/i.test(l[1])) continue;
    const href = decodeXmlEntities(extractAttr(l[1], "href") ?? "");
    const cursor = /[?&]to=(\d{14})/.exec(href);
    if (cursor) nextTo = cursor[1];
  }
  return { entries, nextTo };
}

export interface PackageNode {
  objectType: string;
  name: string;
  uri: string;
  expandable: boolean;
  description: string;
}

/** Parses the repository node structure (`nodestructure`) into child nodes. */
export function parseNodeStructure(xml: string): PackageNode[] {
  const nodes: PackageNode[] = [];
  for (const m of xml.matchAll(/<SEU_ADT_REPOSITORY_OBJ_NODE>([\s\S]*?)<\/SEU_ADT_REPOSITORY_OBJ_NODE>/g)) {
    const block = m[1];
    const name = decodeXmlEntities(extractTag(block, "OBJECT_NAME") ?? extractTag(block, "TECH_NAME") ?? "");
    if (!name) continue;
    const expandable = (extractTag(block, "EXPANDABLE") ?? "").trim().toUpperCase();
    nodes.push({
      objectType: (extractTag(block, "OBJECT_TYPE") ?? "").trim(),
      name,
      uri: decodeXmlEntities((extractTag(block, "OBJECT_URI") ?? "").trim()),
      expandable: expandable === "X" || expandable === "TRUE",
      description: decodeXmlEntities((extractTag(block, "DESCRIPTION") ?? "").trim()),
    });
  }
  return nodes;
}

export interface ObjectStructureNode {
  name: string;
  type: string;
  visibility: string;
  uri: string;
  depth: number;
}

/**
 * Parses an object structure (`objectstructure`) document. Nested
 * `objectStructureElement` nodes are flattened in document order with a depth.
 */
export function parseObjectStructure(xml: string): ObjectStructureNode[] {
  const out: ObjectStructureNode[] = [];
  let depth = 0;
  const re = /<(\/?)(?:[a-zA-Z0-9_-]+:)?objectStructureElement\b([^>]*?)(\/?)>/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(xml)) !== null) {
    const closing = m[1] === "/";
    if (closing) {
      depth = Math.max(0, depth - 1);
      continue;
    }
    const attrs = m[2];
    out.push({
      name: decodeXmlEntities(extractAttr(attrs, "adtcore:name") ?? extractAttr(attrs, "name") ?? ""),
      type: extractAttr(attrs, "adtcore:type") ?? extractAttr(attrs, "type") ?? "",
      visibility: extractAttr(attrs, "visibility") ?? "",
      uri: decodeXmlEntities(extractAttr(attrs, "adtcore:uri") ?? extractAttr(attrs, "uri") ?? ""),
      depth,
    });
    if (m[3] !== "/") depth += 1;
  }
  return out;
}

/**
 * Parses an ADT name-check (`validation`) checklist response. An `E` message
 * means the name is not usable; warnings and infos do not block it.
 */
export function parseNameCheckMessages(xml: string): { valid: boolean; messages: Array<{ type: string; text: string }> } {
  const messages: Array<{ type: string; text: string }> = [];
  for (const m of xml.matchAll(/<(?:[a-zA-Z0-9_-]+:)?msg\b([^>]*?)>([\s\S]*?)<\/(?:[a-zA-Z0-9_-]+:)?msg>/g)) {
    const type = (extractAttr(m[1], "type") ?? "").toUpperCase();
    const text = decodeXmlEntities((extractTag(m[2], "shortText") ?? extractTag(m[2], "text") ?? "").replace(/\s+/g, " ").trim());
    messages.push({ type, text });
  }
  return { valid: !messages.some((x) => x.type === "E"), messages };
}
