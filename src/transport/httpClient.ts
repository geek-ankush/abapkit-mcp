import fs from "node:fs";
import http from "node:http";
import https from "node:https";
import type { Logger } from "../logger.js";
import type { HttpResponse, SapConfig } from "../types.js";

export interface HttpRequestOptions {
  method: string;
  path: string;
  body?: string;
  headers?: Record<string, string>;
  skipCsrf?: boolean;
  timeoutMs?: number;
}

interface TokenCache {
  accessToken: string;
  expiresAt: number;
}

export class SapHttpClient {
  private readonly httpsAgent: https.Agent;
  private readonly httpAgent: http.Agent;
  private readonly cookies = new Map<string, string>();
  private csrfToken: string | null = null;
  private oauthToken: TokenCache | null = null;

  constructor(
    private readonly config: SapConfig,
    private readonly logger: Logger,
  ) {
    const agentOpts: https.AgentOptions = {
      keepAlive: true,
      maxSockets: 1,
      rejectUnauthorized: config.rejectUnauthorized,
    };
    if (config.caFile) {
      agentOpts.ca = fs.readFileSync(config.caFile, "utf8");
    }
    if (config.clientCertFile) {
      agentOpts.cert = fs.readFileSync(config.clientCertFile, "utf8");
    }
    if (config.clientKeyFile) {
      agentOpts.key = fs.readFileSync(config.clientKeyFile, "utf8");
      if (config.clientKeyPassphrase) {
        agentOpts.passphrase = config.clientKeyPassphrase;
      }
    }
    this.httpsAgent = new https.Agent(agentOpts);
    this.httpAgent = new http.Agent({
      keepAlive: true,
      maxSockets: 1,
    });

    if (config.authCookies) {
      this.ingestCookieHeaderString(config.authCookies);
    }
  }

  hasCsrfToken(): boolean {
    return Boolean(this.csrfToken);
  }

  getCsrfToken(): string | null {
    return this.csrfToken;
  }

  clearSession(): void {
    this.csrfToken = null;
    this.cookies.clear();
    if (this.config.authCookies) {
      this.ingestCookieHeaderString(this.config.authCookies);
    }
  }

  close(): void {
    this.httpsAgent.destroy();
    this.httpAgent.destroy();
  }

  private ingestCookieHeaderString(raw: string): void {
    for (const part of raw.split(";")) {
      const idx = part.indexOf("=");
      if (idx <= 0) continue;
      const name = part.slice(0, idx).trim();
      const value = part.slice(idx + 1).trim();
      if (name) this.cookies.set(name, value);
    }
  }

  private ingestSetCookies(setCookie: string | string[] | undefined): void {
    if (!setCookie) return;
    const list = Array.isArray(setCookie) ? setCookie : [setCookie];
    for (const entry of list) {
      const first = entry.split(";")[0];
      const idx = first.indexOf("=");
      if (idx <= 0) continue;
      const name = first.slice(0, idx).trim();
      const value = first.slice(idx + 1).trim();
      if (name) this.cookies.set(name, value);
    }
  }

  private buildCookieHeader(): string | undefined {
    if (this.cookies.size === 0) return undefined;
    return [...this.cookies.entries()].map(([k, v]) => `${k}=${v}`).join("; ");
  }

  private appendSapClient(reqPath: string): string {
    if (!this.config.client || /[?&]sap-client=/i.test(reqPath)) {
      return reqPath;
    }
    const sep = reqPath.includes("?") ? "&" : "?";
    return `${reqPath}${sep}sap-client=${encodeURIComponent(this.config.client)}`;
  }

  private async fetchOAuthToken(): Promise<string> {
    if (this.oauthToken && Date.now() < this.oauthToken.expiresAt - 30_000) {
      return this.oauthToken.accessToken;
    }
    if (!this.config.tokenUrl || !this.config.clientId || !this.config.clientSecret) {
      throw new Error("OAuth auth mode requires SAP_TOKEN_URL, SAP_CLIENT_ID, and SAP_CLIENT_SECRET");
    }

    const params = new URLSearchParams();
    if (this.config.authMode === "sso" && this.config.ssoPasscode) {
      params.set("grant_type", "password");
      params.set("passcode", this.config.ssoPasscode);
    } else if (this.config.user && this.config.password) {
      params.set("grant_type", "password");
      params.set("username", this.config.user);
      params.set("password", this.config.password);
      if (this.config.totpCode) {
        params.set("totp_code", this.config.totpCode);
      }
    } else {
      params.set("grant_type", "client_credentials");
    }

    const basic = Buffer.from(`${this.config.clientId}:${this.config.clientSecret}`, "utf8").toString("base64");
    const resp = await this.rawRequest(this.config.tokenUrl, {
      method: "POST",
      headers: {
        Authorization: `Basic ${basic}`,
        "Content-Type": "application/x-www-form-urlencoded",
        Accept: "application/json",
      },
      body: params.toString(),
      timeoutMs: this.config.apiTimeoutMs,
    });

    if (resp.status < 200 || resp.status >= 300) {
      throw new Error(`OAuth token request failed with HTTP ${resp.status}: ${resp.body.slice(0, 300)}`);
    }
    const json = JSON.parse(resp.body) as { access_token?: string; expires_in?: number };
    if (!json.access_token) {
      throw new Error("OAuth token response missing access_token");
    }
    const expiresInSec = typeof json.expires_in === "number" ? json.expires_in : 3600;
    this.oauthToken = {
      accessToken: json.access_token,
      expiresAt: Date.now() + expiresInSec * 1000,
    };
    return json.access_token;
  }

  private async buildAuthHeaders(): Promise<Record<string, string>> {
    const headers: Record<string, string> = {};
    if (this.config.authMode === "oauth") {
      const token = await this.fetchOAuthToken();
      headers.Authorization = `Bearer ${token}`;
    } else if (this.config.authMode === "sso") {
      if (this.config.tokenUrl && this.config.clientId && this.config.clientSecret && this.config.ssoPasscode) {
        const token = await this.fetchOAuthToken();
        headers.Authorization = `Bearer ${token}`;
      } else if (this.config.ssoPasscode) {
        headers["X-SAP-Passcode"] = this.config.ssoPasscode;
      }
    } else if (this.config.authMode === "basic") {
      if (this.config.user || this.config.password) {
        const creds = Buffer.from(`${this.config.user}:${this.config.password}`, "utf8").toString("base64");
        headers.Authorization = `Basic ${creds}`;
      }
    }
    const cookieHeader = this.buildCookieHeader();
    if (cookieHeader) {
      headers.Cookie = cookieHeader;
    }
    return headers;
  }

  async fetchCsrfToken(): Promise<string> {
    const resp = await this.request({
      method: "GET",
      path: `/sap/bc/adt/discovery`,
      headers: {
        "X-CSRF-Token": "Fetch",
        Accept: "application/atomsvc+xml, application/xml, */*",
      },
      skipCsrf: true,
    });
    const token = resp.headers["x-csrf-token"];
    if (!token || token.toLowerCase() === "required") {
      // Secondary fallback via sessions endpoint
      const sResp = await this.request({
        method: "GET",
        path: `/sap/bc/adt/core/http/sessions?sap-client=${encodeURIComponent(this.config.client)}`,
        headers: {
          "X-CSRF-Token": "Fetch",
          Accept: "application/vnd.sap.adt.core.http.session.v3+xml, application/xml, */*",
        },
        skipCsrf: true,
      });
      const fallbackToken = sResp.headers["x-csrf-token"];
      if (!fallbackToken || fallbackToken.toLowerCase() === "required") {
        throw new Error(`Failed to fetch CSRF token from SAP (HTTP ${resp.status}/${sResp.status})`);
      }
      this.csrfToken = fallbackToken;
      return fallbackToken;
    }
    this.csrfToken = token;
    return token;
  }

  async request(options: HttpRequestOptions): Promise<HttpResponse> {
    if (!this.config.url) {
      throw new Error("SAP_URL is not configured");
    }
    const method = options.method.toUpperCase();
    const isMutating = method === "POST" || method === "PUT" || method === "DELETE" || method === "PATCH";

    if (isMutating && !options.skipCsrf && !this.csrfToken) {
      await this.fetchCsrfToken();
    }

    const reqPath = this.appendSapClient(options.path);
    const fullUrl = reqPath.startsWith("http://") || reqPath.startsWith("https://")
      ? reqPath
      : `${this.config.url}${reqPath.startsWith("/") ? "" : "/"}${reqPath}`;

    const authHeaders = await this.buildAuthHeaders();
    const headers: Record<string, string> = {
      ...authHeaders,
      ...(options.headers ?? {}),
    };
    if (this.config.language && !headers["Accept-Language"]) {
      headers["Accept-Language"] = this.config.language;
    }
    if (isMutating && !options.skipCsrf && this.csrfToken && !headers["X-CSRF-Token"]) {
      headers["X-CSRF-Token"] = this.csrfToken;
    }
    if (options.body !== undefined && !headers["Content-Length"]) {
      headers["Content-Length"] = String(Buffer.byteLength(options.body, "utf8"));
    }

    const started = Date.now();
    const resp = await this.rawRequest(fullUrl, {
      method,
      headers,
      body: options.body,
      timeoutMs: options.timeoutMs ?? this.config.apiTimeoutMs,
    });

    this.logger.traceWire({
      transport: "http",
      method,
      path: reqPath,
      status: resp.status,
      duration_ms: Date.now() - started,
      headers_names: Object.keys(headers),
      body: resp.body,
    });

    // Retry once on CSRF failure for mutating requests
    if (
      isMutating &&
      !options.skipCsrf &&
      resp.status === 403 &&
      resp.headers["x-csrf-token"]?.toLowerCase() === "required"
    ) {
      this.logger.debug("[ADT] CSRF token expired/required; re-fetching and retrying once");
      await this.fetchCsrfToken();
      const retryHeaders: Record<string, string> = {
        ...headers,
        "X-CSRF-Token": this.csrfToken ?? "",
      };
      const cookieHeader = this.buildCookieHeader();
      if (cookieHeader) retryHeaders.Cookie = cookieHeader;
      const retryStarted = Date.now();
      const retryResp = await this.rawRequest(fullUrl, {
        method,
        headers: retryHeaders,
        body: options.body,
        timeoutMs: options.timeoutMs ?? this.config.apiTimeoutMs,
      });
      this.logger.traceWire({
        transport: "http",
        method,
        path: reqPath,
        status: retryResp.status,
        duration_ms: Date.now() - retryStarted,
        headers_names: Object.keys(retryHeaders),
        body: retryResp.body,
      });
      return retryResp;
    }

    const returnedCsrf = resp.headers["x-csrf-token"];
    if (returnedCsrf && returnedCsrf.toLowerCase() !== "required") {
      this.csrfToken = returnedCsrf;
    }

    return resp;
  }

  private rawRequest(
    fullUrl: string,
    opts: { method: string; headers: Record<string, string>; body?: string; timeoutMs: number },
  ): Promise<HttpResponse> {
    return new Promise((resolve, reject) => {
      const parsed = new URL(fullUrl);
      const isHttps = parsed.protocol === "https:";
      const transport = isHttps ? https : http;

      const req = transport.request(
        {
          protocol: parsed.protocol,
          hostname: parsed.hostname,
          port: parsed.port || (isHttps ? 443 : 80),
          path: `${parsed.pathname}${parsed.search}`,
          method: opts.method,
          headers: opts.headers,
          agent: isHttps ? this.httpsAgent : this.httpAgent,
          rejectUnauthorized: isHttps ? this.config.rejectUnauthorized : undefined,
          timeout: opts.timeoutMs,
        },
        (res) => {
          this.ingestSetCookies(res.headers["set-cookie"]);
          const chunks: Buffer[] = [];
          res.on("data", (chunk: Buffer) => chunks.push(chunk));
          res.on("end", () => {
            const headers: Record<string, string> = {};
            for (const [k, v] of Object.entries(res.headers)) {
              if (v === undefined) continue;
              headers[k.toLowerCase()] = Array.isArray(v) ? v.join("; ") : v;
            }
            resolve({
              status: res.statusCode ?? 0,
              statusText: res.statusMessage ?? "",
              headers,
              body: Buffer.concat(chunks).toString("utf8"),
            });
          });
        },
      );

      req.on("timeout", () => {
        req.destroy(new Error(`SAP HTTP request timed out after ${opts.timeoutMs}ms: ${opts.method} ${parsed.pathname}`));
      });
      req.on("error", reject);

      if (opts.body !== undefined) {
        req.write(opts.body, "utf8");
      }
      req.end();
    });
  }
}
