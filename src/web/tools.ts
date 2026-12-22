// MCP tools that do NOT touch the SAP system: SAP documentation / community search, web page fetch,
// ABAP feature matrix, and local abaplint linting. Always visible (also in --lean mode).
import type { ToolDefinition, ToolResult } from "../types.js";
import { fetchText } from "./http.js";
import { htmlToMarkdown, truncateText } from "./html.js";
import { searchSapHelp, fetchSapHelpPage } from "./sapHelp.js";
import { searchCommunity } from "./community.js";
import { searchFeatureMatrix } from "./featureMatrix.js";
import { lintAbap } from "./lint.js";

const DEFAULT_MAX_CHARS = 30_000;

export const WEB_TOOLS: ToolDefinition[] = [
  {
    name: "SapHelpSearch",
    description:
      "Search the official SAP Help Portal (ABAP keyword docs, ABAP Cloud / RAP / CDS / ADT guides). Use BEFORE writing or explaining ABAP syntax you are not certain about, or when a question depends on the release. Returns titles, URLs and snippets; pass a URL to SapHelpFetch for the full text.",
    inputSchema: {
      type: "object",
      properties: {
        query: { type: "string", description: "Search terms, e.g. 'CORRESPONDING addition', 'RAP managed behavior'" },
        product: { type: "string", enum: ["standard", "cloud"], description: "standard = ABAP Platform (on-premise/S4 classic), cloud = ABAP Environment (ABAP Cloud). Default standard." },
        version: { type: "string", description: "Optional SAP Help version id to pin (advanced)." },
        maxResults: { type: "number", description: "1-20 (default 10)." },
      },
      required: ["query"],
    },
  },
  {
    name: "SapHelpFetch",
    description:
      "Fetch one SAP Help Portal topic (help.sap.com/docs/... URL from SapHelpSearch) and return it as Markdown. Use to ground answers in the official text.",
    inputSchema: {
      type: "object",
      properties: {
        url: { type: "string", description: "https://help.sap.com/docs/... URL from SapHelpSearch results" },
        maxChars: { type: "number", description: "Character budget for the returned text (default 30000)." },
      },
      required: ["url"],
    },
  },
  {
    name: "SapCommunitySearch",
    description:
      "Search SAP Community posts (error messages, dumps, workarounds, known issues). Use when a SAP Help search does not explain an error or behavior. Returns subjects, snippets and URLs.",
    inputSchema: {
      type: "object",
      properties: {
        query: { type: "string", description: "Error text, object name or symptom, e.g. 'DBIF_RSQL_SQL_ERROR'" },
        limit: { type: "number", description: "1-50 (default 10)." },
        subjectOnly: { type: "boolean", description: "Match subject lines only (default false)." },
      },
      required: ["query"],
    },
  },
  {
    name: "WebFetch",
    description:
      "Fetch a public documentation page and return it as Markdown. Only https hosts on the allowlist are reachable: help.sap.com, community.sap.com, software-heroes.com, api.sap.com, github.com, raw.githubusercontent.com, abaplint.org, docs.abaplint.org.",
    inputSchema: {
      type: "object",
      properties: {
        url: { type: "string", description: "Absolute https URL on an allowed host." },
        maxChars: { type: "number", description: "Character budget (default 30000)." },
      },
      required: ["url"],
    },
  },
  {
    name: "AbapFeatureMatrix",
    description:
      "Look up whether an ABAP language feature is available in a given release (software-heroes ABAP feature matrix). Use before recommending syntax such as NEW, VALUE, FOR, string templates, or RAP features, to avoid suggesting code the target release does not support.",
    inputSchema: {
      type: "object",
      properties: {
        query: { type: "string", description: "Feature name, e.g. 'VALUE', 'string templates', 'CDS view entity'" },
        maxResults: { type: "number", description: "1-50 (default 10)." },
      },
      required: ["query"],
    },
  },
  {
    name: "AbapLint",
    description:
      "Statically check ABAP source locally with abaplint (syntax, naming, unused variables, ABAP Cloud rules). No SAP system needed. Run it on code you generated before presenting or writing it, and fix error findings. Max 50KB.",
    inputSchema: {
      type: "object",
      properties: {
        code: { type: "string", description: "ABAP source to check" },
        filename: { type: "string", description: "Optional, e.g. zcl_demo.clas.abap (detected from code if omitted)" },
        version: { type: "string", enum: ["Cloud", "Standard"], description: "Default Cloud (ABAP for Cloud Development rules)." },
      },
      required: ["code"],
    },
  },
];

export const WEB_TOOL_NAMES: string[] = WEB_TOOLS.map((t) => t.name);

function text(body: string): ToolResult {
  return { content: [{ type: "text", text: body }] };
}

function fail(message: string): ToolResult {
  return { content: [{ type: "text", text: message }], isError: true };
}

function str(args: Record<string, unknown>, key: string): string {
  const v = args[key];
  if (typeof v !== "string" || !v.trim()) throw new Error(`'${key}' is required`);
  return v.trim();
}

function num(args: Record<string, unknown>, key: string, fallback: number): number {
  const v = args[key];
  return typeof v === "number" && Number.isFinite(v) ? v : fallback;
}

export function isWebTool(name: string): boolean {
  return WEB_TOOL_NAMES.includes(name);
}

export async function dispatchWebTool(name: string, args: Record<string, unknown>): Promise<ToolResult> {
  try {
    switch (name) {
      case "SapHelpSearch": {
        const product = args.product === "cloud" ? "cloud" : "standard";
        const version = typeof args.version === "string" ? args.version : "";
        const hits = await searchSapHelp(str(args, "query"), product, version, num(args, "maxResults", 10));
        if (!hits.length) return text("No SAP Help results. Try broader terms or the other product scope.");
        return text(
          hits
            .map((h, i) => `${i + 1}. ${h.title}\n   ${h.url}\n   ${h.product} ${h.version}${h.deliverableTitle ? ` — ${h.deliverableTitle}` : ""}\n   ${h.snippet}`)
            .join("\n\n"),
        );
      }
      case "SapHelpFetch": {
        const page = await fetchSapHelpPage(str(args, "url"));
        return text(truncateText(page.markdown, num(args, "maxChars", DEFAULT_MAX_CHARS)).text);
      }
      case "SapCommunitySearch": {
        const hits = await searchCommunity(str(args, "query"), num(args, "limit", 10), args.subjectOnly === true);
        if (!hits.length) return text("No SAP Community posts found.");
        return text(hits.map((h, i) => `${i + 1}. ${h.subject}\n   ${h.url}${h.postTime ? ` (${h.postTime})` : ""}\n   ${h.snippet}`).join("\n\n"));
      }
      case "WebFetch": {
        const page = await fetchText(str(args, "url"), { accept: "text/html,text/plain,text/markdown,*/*;q=0.5" });
        const isHtml = /html/i.test(page.contentType) || /<html|<body/i.test(page.text.slice(0, 500));
        const body = isHtml ? htmlToMarkdown(page.text) : page.text;
        return text(`Source: ${page.finalUrl}\n\n${truncateText(body, num(args, "maxChars", DEFAULT_MAX_CHARS)).text}`);
      }
      case "AbapFeatureMatrix": {
        const rows = await searchFeatureMatrix(str(args, "query"), num(args, "maxResults", 10));
        if (!rows.length) return text("No matching ABAP feature in the matrix. Try a different keyword.");
        return text(
          rows
            .map((r) => {
              const releases = Object.entries(r.releases).map(([k, v]) => `${k}: ${v || "-"}`).join("; ");
              return `- [${r.section}] ${r.feature}${r.link ? ` (${r.link})` : ""}\n  ${releases}`;
            })
            .join("\n"),
        );
      }
      case "AbapLint": {
        const result = await lintAbap(
          str(args, "code"),
          typeof args.filename === "string" ? args.filename : undefined,
          args.version === "Standard" ? "Standard" : "Cloud",
        );
        if (!result.success) return fail(result.error ?? "Lint failed");
        const head = `abaplint: ${result.errorCount} error(s), ${result.warningCount} warning(s), ${result.infoCount} info`;
        if (!result.findings.length) return text(`${head}\nNo findings.`);
        const lines = result.findings
          .slice(0, 200)
          .map((f) => `${f.line}:${f.column} ${f.severity} [${f.ruleKey}] ${f.message}`);
        return text(`${head}\n${lines.join("\n")}`);
      }
      default:
        return fail(`Unknown web tool: ${name}`);
    }
  } catch (err) {
    return fail(`${name} failed: ${err instanceof Error ? err.message : String(err)}`);
  }
}
