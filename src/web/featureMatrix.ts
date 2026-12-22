// ABAP feature matrix (software-heroes.com): fetch the public page, parse its tables, search rows.
import { postFormJson } from "./http.js";
import { decodeEntities } from "./html.js";

const API_URL = "https://software-heroes.com/api/core";
const PAGE_BASE = "https://software-heroes.com/en/abap-feature-matrix";
const CACHE_TTL_MS = 6 * 60 * 60 * 1000;

export interface FeatureRow {
  section: string;
  feature: string;
  link?: string;
  /** release header -> raw cell text (status emoji/words as published) */
  releases: Record<string, string>;
}

export interface FeatureMatrix {
  rows: FeatureRow[];
  fetchedAt: number;
}

let cached: FeatureMatrix | undefined;

/** Same parameters the software-heroes page sends for the English full matrix. */
const MATRIX_REQUEST = {
  id_user: "",
  id_pass: "",
  id_stay: "X",
  zid_build_navigation: "X",
  zid_build_order: "",
  zid_matrix_mode: "MODE_AFM",
  id_langu: "en",
  id_page: "abap-feature-matrix",
  id_error: "",
  id_hfld_evt: "",
  id_hfld_obj: "",
  id_api_class_name: "zcl_abap_feature_matrix_viewer",
  zid_release: "LATEST",
  zid_area: "ALL",
};

interface MatrixApiResponse {
  status?: boolean;
  msg?: string;
  content?: string;
  data?: unknown;
  screen?: Array<{ id?: string; content?: string }>;
}

/** The HTML may arrive in content, a string data field, or the screen list (id_matrix_out). */
export function matrixHtml(response: MatrixApiResponse): string {
  if (!response.status) throw new Error(`Software Heroes API error: ${response.msg ?? "unknown"}`);
  let html = response.content || (typeof response.data === "string" ? response.data : "") || "";
  if (!html && response.screen?.length) {
    html = response.screen.find((s) => s.id === "id_matrix_out")?.content || response.screen[0]?.content || "";
  }
  if (!html) throw new Error("No content returned from Software Heroes API");
  return html;
}

function cellText(html: string): string {
  return decodeEntities(html.replace(/<[^>]+>/g, "")).replace(/\s+/g, " ").trim();
}

/** Parse every <table> into feature rows; the nearest preceding heading names the section. */
export function parseFeatureMatrix(html: string): FeatureRow[] {
  const rows: FeatureRow[] = [];
  const tableRe = /<table[^>]*>([\s\S]*?)<\/table>/gi;
  let table: RegExpExecArray | null;
  let cursor = 0;
  while ((table = tableRe.exec(html))) {
    const headingsBefore = [...html.slice(cursor, table.index).matchAll(/<h[1-4][^>]*>([\s\S]*?)<\/h[1-4]>/gi)];
    const section = headingsBefore.length ? cellText(headingsBefore[headingsBefore.length - 1][1]) : "General";
    cursor = tableRe.lastIndex;

    const trs = [...table[1].matchAll(/<tr[^>]*>([\s\S]*?)<\/tr>/gi)].map((m) => m[1]);
    if (trs.length < 2) continue;
    const headers = [...trs[0].matchAll(/<t[hd][^>]*>([\s\S]*?)<\/t[hd]>/gi)].map((m) => cellText(m[1]));
    for (const tr of trs.slice(1)) {
      const cells = [...tr.matchAll(/<t[hd][^>]*>([\s\S]*?)<\/t[hd]>/gi)];
      if (!cells.length) continue;
      const feature = cellText(cells[0][1]);
      if (!feature) continue;
      const href = cells[0][1].match(/href="([^"]+)"/i)?.[1];
      const releases: Record<string, string> = {};
      for (let i = 1; i < cells.length && i < headers.length; i++) {
        releases[headers[i] || `col${i}`] = cellText(cells[i][1]);
      }
      rows.push({ section, feature, link: href ? new URL(href, PAGE_BASE).toString() : undefined, releases });
    }
  }
  return rows;
}

async function loadMatrix(): Promise<FeatureMatrix> {
  if (cached && Date.now() - cached.fetchedAt < CACHE_TTL_MS) return cached;
  const response = await postFormJson<MatrixApiResponse>(API_URL, {
    meth: "CUST_API",
    data: JSON.stringify(MATRIX_REQUEST),
  });
  const html = matrixHtml(response);
  const rows = parseFeatureMatrix(html);
  if (!rows.length) throw new Error("Feature matrix page parsed to zero rows (page layout may have changed)");
  cached = { rows, fetchedAt: Date.now() };
  return cached;
}

/** Score rows by how many query terms hit the feature or section name; return best matches. */
export async function searchFeatureMatrix(query: string, max = 10): Promise<FeatureRow[]> {
  const matrix = await loadMatrix();
  const terms = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (!terms.length) return [];
  const scored = matrix.rows
    .map((row) => {
      const hay = `${row.feature} ${row.section}`.toLowerCase();
      const score = terms.reduce((acc, t) => acc + (hay.includes(t) ? (row.feature.toLowerCase().includes(t) ? 2 : 1) : 0), 0);
      return { row, score };
    })
    .filter((x) => x.score > 0)
    .sort((a, b) => b.score - a.score);
  return scored.slice(0, Math.min(Math.max(1, Math.trunc(max)), 50)).map((x) => x.row);
}
