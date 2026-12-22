// Outbound HTTP for the documentation / web tools.
// Security: HTTPS only, host allowlist enforced on every redirect hop, hard timeout, hard size cap.

export const ALLOWED_WEB_HOSTS = [
  "help.sap.com",
  "community.sap.com",
  "software-heroes.com",
  "api.sap.com",
  "github.com",
  "raw.githubusercontent.com",
  "abaplint.org",
  "docs.abaplint.org",
];

const MAX_REDIRECTS = 4;
export const DEFAULT_TIMEOUT_MS = 20_000;
export const MAX_RESPONSE_BYTES = 5 * 1024 * 1024;
const USER_AGENT = "abapkit-mcp/1.0 (docs-tools)";

export function isAllowedHost(hostname: string): boolean {
  const host = hostname.toLowerCase();
  return ALLOWED_WEB_HOSTS.some((allowed) => host === allowed || host.endsWith(`.${allowed}`));
}

/** Parse and validate a URL against the https + allowlist policy. Throws on violation. */
export function assertAllowedUrl(raw: string): URL {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new Error(`Invalid URL: ${raw}`);
  }
  if (url.protocol !== "https:") {
    throw new Error(`Only https URLs are allowed (got ${url.protocol})`);
  }
  if (!isAllowedHost(url.hostname)) {
    throw new Error(`Host not allowed: ${url.hostname}. Allowed: ${ALLOWED_WEB_HOSTS.join(", ")}`);
  }
  return url;
}

export interface FetchTextResult {
  status: number;
  contentType: string;
  finalUrl: string;
  text: string;
}

export interface FetchTextOptions {
  accept?: string;
  timeoutMs?: number;
  headers?: Record<string, string>;
}

/** GET a text resource with redirect re-validation, timeout and size cap. Non-2xx throws. */
export async function fetchText(rawUrl: string, options: FetchTextOptions = {}): Promise<FetchTextResult> {
  let current = assertAllowedUrl(rawUrl);
  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    const response = await fetch(current, {
      method: "GET",
      redirect: "manual",
      headers: {
        "User-Agent": USER_AGENT,
        Accept: options.accept ?? "text/html,application/json;q=0.9,*/*;q=0.5",
        ...(options.headers ?? {}),
      },
      signal: AbortSignal.timeout(options.timeoutMs ?? DEFAULT_TIMEOUT_MS),
    });

    if (response.status >= 300 && response.status < 400 && response.headers.get("location")) {
      current = assertAllowedUrl(new URL(response.headers.get("location")!, current).toString());
      continue;
    }

    if (!response.ok) {
      throw new Error(`HTTP ${response.status} ${response.statusText} from ${current.hostname}`);
    }

    const buffer = Buffer.from(await response.arrayBuffer());
    if (buffer.byteLength > MAX_RESPONSE_BYTES) {
      throw new Error(`Response too large (${buffer.byteLength} bytes; limit ${MAX_RESPONSE_BYTES})`);
    }
    return {
      status: response.status,
      contentType: response.headers.get("content-type") ?? "",
      finalUrl: current.toString(),
      text: buffer.toString("utf8"),
    };
  }
  throw new Error(`Too many redirects (limit ${MAX_REDIRECTS})`);
}

export async function fetchJson<T = unknown>(rawUrl: string, options: FetchTextOptions = {}): Promise<T> {
  const result = await fetchText(rawUrl, { ...options, accept: "application/json" });
  try {
    return JSON.parse(result.text) as T;
  } catch {
    throw new Error(`Expected JSON from ${new URL(rawUrl).hostname}, got ${result.contentType || "unknown content"}`);
  }
}

/** POST a form-encoded body and return the JSON response. Same host policy and limits; no redirects. */
export async function postFormJson<T = unknown>(rawUrl: string, form: Record<string, string>, options: FetchTextOptions = {}): Promise<T> {
  const url = assertAllowedUrl(rawUrl);
  const client = USER_AGENT;
  const response = await fetch(url, {
    method: "POST",
    redirect: "error",
    headers: {
      "Content-Type": "application/x-www-form-urlencoded",
      Accept: "application/json",
      "User-Agent": client,
      "X-Client": client,
      ...(options.headers ?? {}),
    },
    body: new URLSearchParams(form).toString(),
    signal: AbortSignal.timeout(options.timeoutMs ?? DEFAULT_TIMEOUT_MS),
  });
  if (!response.ok) throw new Error(`HTTP ${response.status} ${response.statusText} from ${url.hostname}`);
  const buffer = Buffer.from(await response.arrayBuffer());
  if (buffer.byteLength > MAX_RESPONSE_BYTES) throw new Error(`Response too large (${buffer.byteLength} bytes)`);
  try {
    return JSON.parse(buffer.toString("utf8")) as T;
  } catch {
    throw new Error(`Expected JSON from ${url.hostname}`);
  }
}
