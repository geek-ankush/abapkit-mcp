import { getRfcParams, SYSNR_PROBE_CANDIDATES } from "../config.js";
import type { Logger } from "../logger.js";
import type { HttpResponse, SapConfig } from "../types.js";

interface NodeRfcClient {
  open(): Promise<void>;
  close(): Promise<void>;
  call(fnName: string, params: Record<string, unknown>): Promise<Record<string, unknown>>;
}

interface NodeRfcModule {
  Client: new (params: Record<string, unknown>) => NodeRfcClient;
}

export class RfcAdtClient {
  private client: NodeRfcClient | null = null;
  private connected = false;
  private unavailableReason: string | null = null;
  private activeSysnr: string | null = null;

  constructor(
    private readonly config: SapConfig,
    private readonly logger: Logger,
  ) {}

  isAvailable(): boolean {
    return this.connected && this.client !== null;
  }

  getUnavailableReason(): string | null {
    return this.unavailableReason;
  }

  getActiveSysnr(): string | null {
    return this.activeSysnr;
  }

  private async loadNodeRfc(): Promise<NodeRfcModule | null> {
    try {
      const moduleName = "node-rfc";
      const mod = (await import(moduleName)) as Partial<NodeRfcModule>;
      if (typeof mod.Client !== "function") {
        this.unavailableReason = "node-rfc module loaded without Client constructor";
        return null;
      }
      return mod as NodeRfcModule;
    } catch (err) {
      this.unavailableReason = `node-rfc not installed or SAP NW RFC SDK missing: ${err instanceof Error ? err.message : String(err)}`;
      return null;
    }
  }

  async connect(): Promise<boolean> {
    if (this.connected && this.client) return true;
    if (this.config.forceHttpOnly) {
      this.unavailableReason = "SAP_FORCE_TRANSPORT=http disables RFC";
      return false;
    }
    const useSnc = this.config.sncMode === "1" || this.config.sncMode?.toLowerCase() === "true";
    if (!this.config.url) {
      this.unavailableReason = "RFC requires SAP_URL";
      return false;
    }
    if (!useSnc && (!this.config.user || !this.config.password)) {
      this.unavailableReason = "RFC requires SAP_USER and SAP_PASSWORD (or enable SNC via SAP_SNC_MODE=1)";
      return false;
    }

    const rfc = await this.loadNodeRfc();
    if (!rfc) return false;

    const candidates =
      !this.config.sysnrExplicit && this.config.sysnr === "00"
        ? [...SYSNR_PROBE_CANDIDATES]
        : [this.config.sysnr];

    let lastErr: unknown = null;
    for (const sysnr of candidates) {
      const params = getRfcParams(this.config, sysnr);
      this.logger.debug(
        `[RFC] Connection params: host=${params.ashost}, sysnr=${params.sysnr}, client=${params.client}, user=${params.user}`,
      );
      try {
        const candidate = new rfc.Client({ ...params });
        await candidate.open();
        this.client = candidate;
        this.connected = true;
        this.activeSysnr = sysnr;
        this.unavailableReason = null;
        this.logger.log("[MCP] RFC connected — primary transport for ALL ADT calls is now SADT_REST_RFC_ENDPOINT");
        return true;
      } catch (err) {
        lastErr = err;
        const msg = err instanceof Error ? err.message : String(err);
        this.logger.debug(`[RFC] sysnr=${sysnr} connect failed: ${msg}`);
        // Avoid probing other sysnr values if SAP rejected credentials
        if (/name or password is incorrect|RFC_LOGON_FAILURE|user is locked/i.test(msg)) {
          break;
        }
      }
    }

    this.unavailableReason = lastErr instanceof Error ? lastErr.message : String(lastErr ?? "RFC connect failed");
    return false;
  }

  async request(
    method: string,
    uri: string,
    body?: string,
    headers?: Record<string, string>,
  ): Promise<HttpResponse> {
    if (!this.connected || !this.client) {
      const ok = await this.connect();
      if (!ok || !this.client) {
        throw new Error(`RFC transport unavailable: ${this.unavailableReason ?? "unknown"}`);
      }
    }

    const headerFields = Object.entries(headers ?? {}).map(([NAME, VALUE]) => ({ NAME, VALUE }));
    const started = Date.now();
    this.logger.debug(`[ADT] RFC-primary: tunneling ${method.toUpperCase()} ${uri} via SADT_REST_RFC_ENDPOINT`);

    const rawResp = (await this.client.call("SADT_REST_RFC_ENDPOINT", {
      REQUEST: {
        REQUEST_LINE: {
          METHOD: method.toUpperCase(),
          URI: uri,
          VERSION: "HTTP/1.1",
        },
        HEADER_FIELDS: headerFields,
        MESSAGE_BODY: Buffer.from(body ?? "", "utf-8"),
      },
    })) as {
      RESPONSE?: {
        STATUS_LINE?: { STATUS_CODE?: string | number; REASON_PHRASE?: string };
        HEADER_FIELDS?: Array<{ NAME?: string; VALUE?: string }>;
        MESSAGE_BODY?: Buffer | string;
      };
    };

    const responseObj = rawResp.RESPONSE ?? {};
    const status = Number.parseInt(String(responseObj.STATUS_LINE?.STATUS_CODE ?? 0), 10) || 0;
    const statusText = String(responseObj.STATUS_LINE?.REASON_PHRASE ?? "").trim();

    const respHeaders: Record<string, string> = {};
    for (const f of responseObj.HEADER_FIELDS ?? []) {
      if (f.NAME) respHeaders[f.NAME.toLowerCase()] = f.VALUE ?? "";
    }

    const rawBody = responseObj.MESSAGE_BODY;
    const respBody = Buffer.isBuffer(rawBody) ? rawBody.toString("utf8") : String(rawBody ?? "");

    this.logger.traceWire({
      transport: "rfc",
      method: method.toUpperCase(),
      path: uri,
      status,
      duration_ms: Date.now() - started,
      headers_names: Object.keys(headers ?? {}),
      body: respBody,
    });

    return { status, statusText, headers: respHeaders, body: respBody };
  }

  async close(): Promise<void> {
    if (this.client && this.connected) {
      try {
        await this.client.close();
      } catch {
        // Ignore close errors during shutdown
      }
    }
    this.client = null;
    this.connected = false;
  }
}
