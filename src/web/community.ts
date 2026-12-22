// SAP Community search via its public LiQL search API (community.sap.com/api/2.0/search).
import { fetchJson } from "./http.js";

const COMMUNITY = "https://community.sap.com";

export interface CommunityHit {
  id: string;
  subject: string;
  snippet: string;
  postTime: string;
  url: string;
}

interface LiqlResponse {
  status?: string;
  data?: { items?: Array<Record<string, unknown>> };
}

/** Build the LiQL statement. Single quotes are doubled per LiQL rules; numbers are coerced to integers. */
export function buildCommunityLiql(query: string, limit = 10, subjectOnly = false): string {
  const escaped = query.replace(/'/g, "''");
  const max = Number.isSafeInteger(Math.trunc(limit)) && limit > 0 ? Math.min(Math.trunc(limit), 50) : 10;
  const match = subjectOnly
    ? `subject MATCHES '${escaped}'`
    : `(subject MATCHES '${escaped}' OR body MATCHES '${escaped}')`;
  return [
    "SELECT id, subject, search_snippet, post_time, view_href, kudos.sum(weight)",
    "FROM messages",
    `WHERE ${match} AND depth = 0`,
    `LIMIT ${max}`,
  ].join(" ");
}

export async function searchCommunity(query: string, limit = 10, subjectOnly = false): Promise<CommunityHit[]> {
  const liql = buildCommunityLiql(query, limit, subjectOnly);
  const data = await fetchJson<LiqlResponse>(
    `${COMMUNITY}/api/2.0/search?q=${encodeURIComponent(liql)}`,
    { headers: { "User-Agent": "abapkit-mcp/1.0 (CommunitySearch)" } },
  );
  if (data.status && data.status !== "success") throw new Error(`SAP Community search status: ${data.status}`);
  return (data.data?.items ?? []).map((item) => {
    const href = String(item.view_href ?? "");
    return {
      id: String(item.id ?? ""),
      subject: String(item.subject ?? ""),
      snippet: String(item.search_snippet ?? "").replace(/<[^>]+>/g, "").slice(0, 400),
      postTime: String(item.post_time ?? ""),
      url: href.startsWith("http") ? href : `${COMMUNITY}${href}`,
    };
  });
}
