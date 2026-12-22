export type AuthMode = "basic" | "oauth" | "sso" | "browser_cookies";

export interface SapConfig {
  url: string;
  user: string;
  password: string;
  client: string;
  language: string;
  sysnr: string;
  sysnrExplicit: boolean;
  authMode: AuthMode;
  tokenUrl?: string;
  clientId?: string;
  clientSecret?: string;
  totpCode?: string;
  ssoPasscode?: string;
  authCookies?: string;
  abapWebUrl?: string;
  preferRfc: boolean;
  forceHttpOnly: boolean;
  /** Defaults to true (strict TLS verification). Opt out explicitly with SAP_TLS_VERIFY=false. */
  rejectUnauthorized: boolean;
  caFile?: string;
  clientCertFile?: string;
  clientKeyFile?: string;
  clientKeyPassphrase?: string;
  /** Optional SAP SNC parameters for passwordless RFC login. */
  sncMode?: string;
  sncPartnerName?: string;
  sncQop?: string;
  sncMyName?: string;
  sncLib?: string;
  /** Optional opt-in cleanup for ephemeral ZCL_AK_RT_* runner classes. */
  cleanupEphemeralRunners: boolean;
  helperPackage: string;
  leanTools: boolean;
  skipBootProbe: boolean;
  apiTimeoutMs: number;
  logFile?: string;
  wireTrace: boolean;
  activateTrace: boolean;
  debug: boolean;
}

export interface HttpResponse {
  status: number;
  statusText: string;
  headers: Record<string, string>;
  body: string;
}

export interface RfcConnectionParams {
  ashost: string;
  sysnr: string;
  client: string;
  user?: string;
  passwd?: string;
  lang: string;
  snc_mode?: string;
  snc_partnername?: string;
  snc_qop?: string;
  snc_myname?: string;
  snc_lib?: string;
}

export interface ToolPropertySchema {
  type?: string | string[];
  description?: string;
  enum?: unknown[];
  items?: unknown;
  properties?: Record<string, unknown>;
  required?: string[];
  default?: unknown;
  pattern?: string;
  additionalProperties?: boolean;
  [key: string]: unknown;
}

export interface ToolDefinition {
  name: string;
  description: string;
  inputSchema: {
    type: "object";
    properties: Record<string, ToolPropertySchema>;
    required?: string[];
    additionalProperties?: boolean;
  };
}

export interface ToolResult {
  content: Array<{ type: "text"; text: string }>;
  isError?: boolean;
}

export interface ShortDumpInfo {
  title: string;
  exceptionClass?: string;
  message?: string;
  program?: string;
  line?: string;
  raw?: string;
}

export interface RetryTrackerState {
  attempts: number;
  lastFingerprint: string;
  sameErrorStreak: number;
}
