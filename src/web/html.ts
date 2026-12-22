// Small dependency-free HTML -> Markdown converter for documentation pages.
// Targets doc-style HTML (headings, paragraphs, lists, code, tables, links); it is not a full HTML parser.

const NAMED_ENTITIES: Record<string, string> = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  nbsp: " ",
  ndash: "-",
  mdash: "--",
  hellip: "...",
  copy: "(c)",
  reg: "(R)",
};

export function decodeEntities(text: string): string {
  return text.replace(/&(#x[0-9a-fA-F]+|#\d+|[a-zA-Z]+);/g, (match, body: string) => {
    if (body[0] === "#") {
      const code = body[1] === "x" || body[1] === "X" ? parseInt(body.slice(2), 16) : parseInt(body.slice(1), 10);
      if (!Number.isFinite(code) || code < 0 || code > 0x10ffff) return match;
      return String.fromCodePoint(code);
    }
    return NAMED_ENTITIES[body.toLowerCase()] ?? match;
  });
}

function stripTags(html: string): string {
  return decodeEntities(html.replace(/<[^>]+>/g, ""));
}

/** Pick the main content region when present, otherwise the body (or whole input). */
function mainRegion(html: string): string {
  for (const tag of ["main", "article"]) {
    const m = html.match(new RegExp(`<${tag}[^>]*>([\\s\\S]*?)</${tag}>`, "i"));
    if (m && m[1].trim().length > 200) return m[1];
  }
  const body = html.match(/<body[^>]*>([\s\S]*?)<\/body>/i);
  return body ? body[1] : html;
}

function convertTable(tableHtml: string): string {
  const rows: string[][] = [];
  for (const row of tableHtml.matchAll(/<tr[^>]*>([\s\S]*?)<\/tr>/gi)) {
    const cells = [...row[1].matchAll(/<t[hd][^>]*>([\s\S]*?)<\/t[hd]>/gi)].map((c) =>
      stripTags(c[1]).replace(/\s+/g, " ").trim().replace(/\|/g, "\\|"),
    );
    if (cells.length) rows.push(cells);
  }
  if (!rows.length) return "\n";
  const width = Math.max(...rows.map((r) => r.length));
  const pad = (r: string[]) => Array.from({ length: width }, (_, i) => r[i] ?? "");
  const lines = [`| ${pad(rows[0]).join(" | ")} |`, `| ${Array(width).fill("---").join(" | ")} |`];
  for (const r of rows.slice(1)) lines.push(`| ${pad(r).join(" | ")} |`);
  return `\n\n${lines.join("\n")}\n\n`;
}

export function htmlToMarkdown(html: string): string {
  let s = mainRegion(html);

  // Drop non-content blocks entirely.
  s = s.replace(/<!--[\s\S]*?-->/g, "");
  s = s.replace(/<(script|style|noscript|template|svg|head|nav|footer)\b[^>]*>[\s\S]*?<\/\1>/gi, "");

  // Code blocks and inline code are converted before generic tag handling.
  s = s.replace(/<pre[^>]*>([\s\S]*?)<\/pre>/gi, (_, inner: string) => `\n\n\`\`\`\n${stripTags(inner).replace(/\n+$/, "")}\n\`\`\`\n\n`);
  s = s.replace(/<code[^>]*>([\s\S]*?)<\/code>/gi, (_, inner: string) => `\`${stripTags(inner)}\``);

  s = s.replace(/<table[^>]*>([\s\S]*?)<\/table>/gi, (_, inner: string) => convertTable(inner));

  s = s.replace(/<h([1-6])[^>]*>([\s\S]*?)<\/h\1>/gi, (_, level: string, inner: string) =>
    `\n\n${"#".repeat(Number(level))} ${stripTags(inner).replace(/\s+/g, " ").trim()}\n\n`,
  );

  s = s.replace(/<a\b[^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/gi, (_, href: string, inner: string) => {
    const text = stripTags(inner).replace(/\s+/g, " ").trim();
    return text ? `[${text}](${decodeEntities(href)})` : "";
  });

  s = s.replace(/<li[^>]*>/gi, "\n- ");
  s = s.replace(/<\/(ul|ol)>/gi, "\n");
  s = s.replace(/<br\s*\/?>/gi, "\n");
  s = s.replace(/<\/(p|div|section|article|tr|dt|dd|blockquote)>/gi, "\n\n");
  s = s.replace(/<(p|div|section|article|tr|dt|dd|blockquote)\b[^>]*>/gi, "\n\n");
  s = s.replace(/<(strong|b)\b[^>]*>([\s\S]*?)<\/\1>/gi, (_, __, inner: string) => `**${stripTags(inner).trim()}**`);
  s = s.replace(/<(em|i)\b[^>]*>([\s\S]*?)<\/\1>/gi, (_, __, inner: string) => `*${stripTags(inner).trim()}*`);

  s = stripTags(s);
  s = s.replace(/[ \t]+\n/g, "\n").replace(/\n{3,}/g, "\n\n");
  return s.trim();
}

/** Truncate to a character budget, cutting at a line boundary where possible. */
export function truncateText(text: string, maxChars: number): { text: string; truncated: boolean } {
  if (text.length <= maxChars) return { text, truncated: false };
  const cut = text.lastIndexOf("\n", maxChars);
  const at = cut > maxChars * 0.8 ? cut : maxChars;
  return { text: `${text.slice(0, at)}\n\n[truncated: ${text.length - at} characters omitted]`, truncated: true };
}
