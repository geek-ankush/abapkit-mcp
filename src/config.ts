import type { AuthMode, RfcConnectionParams, SapConfig } from "./types.js";

/** Probe list mirrored from legacy abap-mcp-server binary when SAP_SYSNR is unset. */
export const SYSNR_PROBE_CANDIDATES = ["00", "01", "02", "10", "20", "21", "30"] as const;

export const ABAPKIT_HELPER_VERSION = "2";
export const ABAPKIT_DDIC_HELPER_VERSION = "1";

export function deriveSysnrFromUrl(rawUrl: string): string {
  try {
    const u = new URL(rawUrl);
    const portStr = u.port || (u.protocol === "http:" ? "80" : "443");
    const port = Number.parseInt(portStr, 10);
    if (port >= 8000 && port < 8100) {
      return String(port - 8000).padStart(2, "0");
    }
    if (port >= 44300 && port < 44400) {
      return String(port - 44300).padStart(2, "0");
    }
  } catch {
    // Fall through to legacy default
  }
  return "00";
}

export function resolveHelperPackage(sapUrl: string, env: NodeJS.ProcessEnv = process.env): string {
  const explicit = env.ABAPKIT_HELPER_PACKAGE?.trim();
  if (explicit) return explicit.toUpperCase();
  if (/\.hana\.ondemand\.com\b/i.test(sapUrl)) {
    return "Z_ABAPKIT_HELPERS";
  }
  return "$TMP";
}

export function detectAuthMode(env: NodeJS.ProcessEnv): AuthMode {
  const forced = env.SAP_AUTH_TYPE?.trim().toLowerCase();
  if (forced === "oauth" || forced === "xsuaa") return "oauth";
  if (forced === "sso" || forced === "passcode") return "sso";
  if (forced === "browser" || forced === "cookies" || forced === "reentrance") return "browser_cookies";
  if (forced === "basic") return "basic";

  if (env.SAP_AUTH_COOKIES?.trim()) return "browser_cookies";
  if (env.SAP_SSO_PASSCODE?.trim()) return "sso";
  if (env.SAP_TOKEN_URL?.trim() && env.SAP_CLIENT_ID?.trim() && env.SAP_CLIENT_SECRET?.trim()) {
    return "oauth";
  }
  return "basic";
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env, argv: string[] = process.argv): SapConfig {
  const url = (env.SAP_URL ?? "").trim().replace(/\/+$/, "");
  const explicitSysnr = env.SAP_SYSNR?.trim() ?? "";
  const sysnr = explicitSysnr || deriveSysnrFromUrl(url);
  const authMode = detectAuthMode(env);

  // Strict TLS verification ON by default. Opt out explicitly with SAP_TLS_VERIFY=false.
  const tlsRaw = env.SAP_TLS_VERIFY?.trim().toLowerCase();
  const rejectUnauthorized = tlsRaw !== "false" && tlsRaw !== "0";

  const timeoutRaw = Number.parseInt(env.ABAPKIT_API_TIMEOUT_MS ?? "", 10);
  const apiTimeoutMs = Number.isFinite(timeoutRaw) && timeoutRaw > 0 ? timeoutRaw : 60_000;

  const wireTraceRaw = env.MCP_WIRE_TRACE?.trim().toLowerCase();
  const wireTrace = wireTraceRaw === "true" || wireTraceRaw === "1";

  return {
    url,
    user: (env.SAP_USER ?? "").trim(),
    password: env.SAP_PASSWORD ?? "",
    client: (env.SAP_CLIENT ?? "100").trim(),
    language: (env.SAP_LANGUAGE ?? "EN").trim().toUpperCase(),
    sysnr,
    sysnrExplicit: explicitSysnr.length > 0,
    authMode,
    tokenUrl: env.SAP_TOKEN_URL?.trim() || undefined,
    clientId: env.SAP_CLIENT_ID?.trim() || undefined,
    clientSecret: env.SAP_CLIENT_SECRET?.trim() || undefined,
    totpCode: env.SAP_TOTP_CODE?.trim() || undefined,
    ssoPasscode: env.SAP_SSO_PASSCODE?.trim() || undefined,
    authCookies: env.SAP_AUTH_COOKIES?.trim() || undefined,
    abapWebUrl: env.SAP_ABAP_WEB_URL?.trim() || undefined,
    preferRfc: env.SAP_PREFER_RFC === "true" || env.SAP_PREFER_RFC === "1",
    forceHttpOnly: env.SAP_FORCE_TRANSPORT?.trim().toLowerCase() === "http",
    rejectUnauthorized,
    caFile: env.SAP_CA_FILE?.trim() || undefined,
    clientCertFile: env.SAP_CLIENT_CERT_FILE?.trim() || undefined,
    clientKeyFile: env.SAP_CLIENT_KEY_FILE?.trim() || undefined,
    clientKeyPassphrase: env.SAP_CLIENT_KEY_PASSPHRASE || undefined,
    sncMode: env.SAP_SNC_MODE?.trim() || undefined,
    sncPartnerName: env.SAP_SNC_PARTNERNAME?.trim() || undefined,
    sncQop: env.SAP_SNC_QOP?.trim() || undefined,
    sncMyName: env.SAP_SNC_MYNAME?.trim() || undefined,
    sncLib: env.SAP_SNC_LIB?.trim() || undefined,
    cleanupEphemeralRunners: env.ABAPKIT_CLEANUP_RUNNERS === "true" || env.ABAPKIT_CLEANUP_RUNNERS === "1",
    helperPackage: resolveHelperPackage(url, env),
    leanTools: env.ABAPKIT_LEAN_TOOLS === "true" || argv.includes("--lean"),
    skipBootProbe: env.ABAPKIT_SKIP_BOOT_PROBE === "true" || env.ABAPKIT_SKIP_BOOT_PROBE === "1",
    apiTimeoutMs,
    logFile: env.MCP_LOG_FILE?.trim() || undefined,
    wireTrace,
    activateTrace: env.ABAPKIT_ACTIVATE_TRACE === "1",
    debug: env.MCP_DEBUG === "1" || env.MCP_DEBUG === "true",
  };
}

export function getRfcParams(config: SapConfig, sysnrOverride?: string): RfcConnectionParams {
  const u = new URL(config.url);
  const useSnc = config.sncMode === "1" || config.sncMode?.toLowerCase() === "true";
  const params: RfcConnectionParams = {
    ashost: u.hostname,
    sysnr: sysnrOverride ?? config.sysnr,
    client: config.client,
    lang: config.language || "EN",
  };
  if (useSnc) {
    params.snc_mode = "1";
    if (config.sncPartnerName) params.snc_partnername = config.sncPartnerName;
    if (config.sncQop) params.snc_qop = config.sncQop;
    if (config.sncMyName) params.snc_myname = config.sncMyName;
    if (config.sncLib) params.snc_lib = config.sncLib;
    if (config.user) params.user = config.user.toUpperCase();
  } else {
    params.user = config.user.toUpperCase();
    params.passwd = config.password;
  }
  return params;
}
