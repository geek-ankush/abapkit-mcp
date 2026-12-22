// SAP Help Portal search + page fetch (public endpoints used by help.sap.com's own search UI).
import { assertAllowedUrl, fetchJson } from "./http.js";
import { htmlToMarkdown } from "./html.js";

const BASE = "https://help.sap.com";

export const ABAP_HELP_PRODUCTS: Record<"standard" | "cloud", string> = {
  standard: "ABAP_PLATFORM_NEW",
  cloud: "ABAP_ENVIRONMENT",
};

export interface SapHelpHit {
  title: string;
  url: string;
  loio: string;
  product: string;
  version: string;
  deliverableTitle: string;
  snippet: string;
}

interface ElasticResponse {
  data?: { results?: Array<Record<string, unknown>> };
}

function qs(params: Record<string, string | number | undefined>): string {
  return Object.entries(params)
    .filter(([, v]) => v !== undefined && v !== "")
    .map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(String(v))}`)
    .join("&");
}

async function elasticSearch(query: string, product: string, version: string, max: number): Promise<SapHelpHit[]> {
  const url = `${BASE}/http.svc/elasticsearch?${qs({
    transtype: "standard,html",
    state: "PRODUCTION,TEST,DRAFT",
    product,
    version,
    q: query,
    to: String(Math.max(0, max - 1)),
    area: "content",
    advancedSearch: "0",
    excludeNotSearchable: "1",
    language: "en-US",
  })}`;
  const data = await fetchJson<ElasticResponse>(url, {
    headers: { Referer: BASE },
  });
  return (data.data?.results ?? []).map((r) => ({
    title: String(r.title ?? ""),
    url: String(r.url ?? "").startsWith("http") ? String(r.url) : `${BASE}${String(r.url ?? "")}`,
    loio: String(r.loio ?? ""),
    product: String(r.product ?? r.productId ?? ""),
    version: String(r.version ?? r.versionId ?? ""),
    deliverableTitle: String(r.deliverableTitle ?? ""),
    snippet: String(r.description ?? r.snippet ?? ""),
  }));
}

/** Search SAP Help. Relaxes the product scope if the scoped search is empty (never the query). */
export async function searchSapHelp(query: string, product: "standard" | "cloud" = "standard", version = "", max = 10): Promise<SapHelpHit[]> {
  const limit = Math.min(Math.max(1, Math.trunc(max)), 20);
  const scope = ABAP_HELP_PRODUCTS[product];
  const first = await elasticSearch(query, scope, version, limit);
  if (first.length) return first;
  return elasticSearch(query, "", version, limit);
}

/** Parse https://help.sap.com/docs/{PRODUCT}/{deliverableLoio}/{topicLoio}.html[?...] */
export function parseSapHelpDocUrl(rawUrl: string): { product: string; deliverable: string; topic: string } {
  const url = assertAllowedUrl(rawUrl);
  if (url.hostname.toLowerCase() !== "help.sap.com") {
    throw new Error("SapHelpFetch only accepts help.sap.com URLs (use the url field from SapHelpSearch results)");
  }
  const m = url.pathname.match(/^\/docs\/([^/]+)\/([^/]+)\/([^/]+?)\.html$/);
  if (!m) throw new Error(`Not a SAP Help topic URL: ${rawUrl}`);
  return { product: m[1], deliverable: m[2], topic: m[3] };
}

interface MetadataResponse {
  data?: { deliverable?: { id?: string; buildNo?: string }; filePath?: string };
}
interface PageContentResponse {
  data?: { currentPage?: { t?: string }; deliverable?: { title?: string }; body?: string };
}

/** Fetch one SAP Help topic and return it as Markdown. */
export async function fetchSapHelpPage(rawUrl: string): Promise<{ title: string; markdown: string; url: string }> {
  const { product, deliverable, topic } = parseSapHelpDocUrl(rawUrl);
  const meta = await fetchJson<MetadataResponse>(
    `${BASE}/http.svc/deliverableMetadata?${qs({
      product_url: product,
      topic_url: `${topic}.html`,
      version: "LATEST",
      loadlandingpageontopicnotfound: "true",
      deliverable_url: deliverable,
      language: "en-US",
      deliverableInfo: "1",
      toc: "1",
    })}`,
    { headers: { Referer: BASE } },
  );
  const deliverableId = meta.data?.deliverable?.id;
  const buildNo = meta.data?.deliverable?.buildNo;
  const filePath = meta.data?.filePath ?? `${topic}.html`;
  if (!deliverableId || !buildNo) throw new Error("SAP Help metadata incomplete for this topic");

  const page = await fetchJson<PageContentResponse>(
    `${BASE}/http.svc/pagecontent?${qs({ deliverableInfo: "1", deliverable_id: deliverableId, buildNo, file_path: filePath })}`,
    { headers: { Referer: BASE } },
  );
  const body = page.data?.body ?? "";
  if (!body) throw new Error("SAP Help returned no content for this topic");
  const title = page.data?.currentPage?.t || page.data?.deliverable?.title || topic;
  return { title, url: rawUrl, markdown: `# ${title}\n\nSource: ${rawUrl}\n\n${htmlToMarkdown(body)}` };
}
