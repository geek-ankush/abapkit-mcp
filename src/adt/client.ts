import {
  buildClassRunSource,
  buildEphemeralRunnerName,
  parseRunnerOutput,
  type ParsedRunnerOutput,
} from "../abap/helpers.js";
import { hintForException, parseShortDumpAtom } from "../abap/hints.js";
import {
  convertLegacyFmSourceToInline,
  diffActiveVsPut,
  injectRequiredDraftActions,
  normalizeTableDdlForCloud,
  stripStrictModeFromBdef,
} from "../abap/rewriters.js";
import type { Logger } from "../logger.js";
import { SapHttpClient } from "../transport/httpClient.js";
import { RfcAdtClient } from "../transport/rfcClient.js";
import type { HttpResponse, RetryTrackerState, SapConfig, ShortDumpInfo } from "../types.js";
import { parseDiscoveryAcceptTypes } from "./discovery.js";
import {
  parseAbapUnitResults,
  parseAtcFindings,
  parseBreakpoints,
  parseCallStack,
  parseCheckRunMessages,
  parseCodeSearchResults,
  parseNameCheckMessages,
  parseNodeStructure,
  parseObjectStructure,
  parseRuntimeFeed,
  parseVariables,
  type ObjectStructureNode,
  type PackageNode,
  type RuntimeFeedEntry,
} from "./parsers.js";
import {
  buildActivationXml,
  buildCheckRunXml,
  buildCreateBehaviorDefinitionXml,
  buildCreateClassXml,
  buildCreateDataElementXml,
  buildCreateDclXml,
  buildCreateDdlSourceXml,
  buildCreateDomainXml,
  buildCreateFunctionGroupXml,
  buildCreateFunctionModuleXml,
  buildCreateIncludeXml,
  buildCreateMetadataExtensionXml,
  buildCreateProgramXml,
  buildCreateServiceBindingXml,
  buildCreateServiceDefinitionXml,
  buildCreateStructureXml,
  buildCreateTableTypeXml,
  buildCreateTableXml,
  buildDeletionCheckXml,
  buildDeletionXml,
  buildTransportCreateXml,
  buildCreatePackageXml,
  escapeXml,
  extractAttr,
  formatTableContents,
  parseObjectReferences,
} from "./xml.js";

/** Host part of a configured SAP URL for display (no credentials, no path). */
function hostOf(url: string | undefined): string {
  if (!url) return "(not set)";
  try {
    return new URL(url).host;
  } catch {
    return "(invalid URL)";
  }
}

/** Plain text from an HTML/XML dump document: drops style/script, tags and collapses whitespace. */
function htmlToPlainText(body: string): string {
  return body
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&amp;/g, "&")
    .replace(/\s+/g, " ")
    .trim();
}

export interface LockResult {
  lockHandle: string;
  corrNr?: string;
}

export class ADTClient {
  private readonly httpClient: SapHttpClient;
  private readonly rfcClient: RfcAdtClient;
  private readonly activeLocks = new Map<string, string>();
  private readonly retryStateByKey = new Map<string, RetryTrackerState>();
  private readonly sessionCreatedShells = new Set<string>();
  private readonly installedHelpers = new Map<string, number>();

  constructor(
    public readonly config: SapConfig,
    private readonly logger: Logger,
  ) {
    this.httpClient = new SapHttpClient(config, logger);
    this.rfcClient = new RfcAdtClient(config, logger);
  }

  getTransportStatus(): { mode: string; rfcConnected: boolean; rfcReason: string | null; sysnr: string } {
    return {
      mode: this.rfcClient.isAvailable() && this.config.preferRfc ? "rfc" : "http",
      rfcConnected: this.rfcClient.isAvailable(),
      rfcReason: this.rfcClient.getUnavailableReason(),
      sysnr: this.rfcClient.getActiveSysnr() ?? this.config.sysnr,
    };
  }

  recordRetryError(key: string, errText: string): RetryTrackerState {
    const fingerprint = errText.trim().toLowerCase().slice(0, 160);
    const prev = this.retryStateByKey.get(key) ?? { attempts: 0, lastFingerprint: "", sameErrorStreak: 0 };
    const next: RetryTrackerState = {
      attempts: prev.attempts + 1,
      lastFingerprint: fingerprint,
      sameErrorStreak: prev.lastFingerprint === fingerprint ? prev.sameErrorStreak + 1 : 1,
    };
    this.retryStateByKey.set(key, next);
    return next;
  }

  clearRetryKey(key: string): void {
    this.retryStateByKey.delete(key);
  }

  shouldBreakRetryLoop(key: string): boolean {
    return (this.retryStateByKey.get(key)?.sameErrorStreak ?? 0) >= 3;
  }

  markHelperInstalled(name: string, version: number): void {
    this.installedHelpers.set(name.toUpperCase(), version);
  }

  isHelperInstalled(name: string, minVersion: number): boolean {
    return (this.installedHelpers.get(name.toUpperCase()) ?? 0) >= minVersion;
  }

  async initialize(): Promise<void> {
    if (this.config.preferRfc && !this.config.forceHttpOnly) {
      await this.rfcClient.connect();
    }
    if (!this.config.skipBootProbe && this.config.url && !this.rfcClient.isAvailable()) {
      try {
        await this.httpClient.fetchCsrfToken();
        this.logger.log("[ADT] Boot CSRF probe succeeded");
      } catch (err) {
        this.logger.debug(`[ADT] Boot probe warning: ${err instanceof Error ? err.message : String(err)}`);
      }
    }
  }

  async request(
    method: string,
    path: string,
    body?: string,
    headers?: Record<string, string>,
    forceTransport?: "http" | "rfc",
  ): Promise<HttpResponse> {
    const useRfc =
      forceTransport === "rfc" ||
      (forceTransport !== "http" && this.config.preferRfc && !this.config.forceHttpOnly && this.rfcClient.isAvailable());

    if (useRfc) {
      return this.rfcClient.request(method, path, body, headers);
    }
    return this.httpClient.request({ method, path, body, headers });
  }

  private assertOk(resp: HttpResponse, context: string): void {
    if (resp.status >= 200 && resp.status < 300) return;
    const hint = hintForException("", resp.body);
    throw new Error(`${context} failed (HTTP ${resp.status} ${resp.statusText}): ${resp.body.slice(0, 1000)}\nHint: ${hint}`);
  }

  // --- Discovery & Search ---

  async searchObject(query: string, maxResults = 100): Promise<string> {
    const uri = `/sap/bc/adt/repository/informationsystem/search?operation=quickSearch&query=${encodeURIComponent(query)}&maxResults=${maxResults}`;
    const resp = await this.request("GET", uri, undefined, { Accept: "application/xml" });
    this.assertOk(resp, `SearchObject(${query})`);
    const refs = parseObjectReferences(resp.body);
    if (refs.length === 0) return `No objects found matching "${query}".`;
    return refs
      .map((r) => `${r.name} | ${r.type} | ${r.packageName ?? ""} | ${r.uri}${r.description ? ` — ${r.description}` : ""}`)
      .join("\n");
  }

  async codeSearch(params: {
    searchTerm: string;
    objectNamePattern?: string;
    packageName?: string;
    objectType?: string;
    maxResults?: number;
    caseSensitive?: boolean;
  }): Promise<string> {
    const qs = new URLSearchParams();
    qs.set("searchString", params.searchTerm);
    qs.set("maxResults", String(params.maxResults ?? 100));
    qs.set("ignoreCase", String(!(params.caseSensitive ?? false)));
    if (params.objectNamePattern) qs.set("objectName", params.objectNamePattern);
    if (params.packageName) qs.set("packageName", params.packageName.toUpperCase());
    if (params.objectType) qs.set("objectType", params.objectType);

    const resp = await this.request("GET", `/sap/bc/adt/codesearch/searchResults?${qs.toString()}`, undefined, {
      Accept: "application/xml, application/json",
    });
    this.assertOk(resp, `CodeSearch(${params.searchTerm})`);
    return parseCodeSearchResults(resp.body).summary;
  }

  async whereUsed(objectName: string, objectType?: string, maxResults = 100): Promise<string> {
    const cleanName = objectName.trim().toUpperCase();
    const search = await this.request(
      "GET",
      `/sap/bc/adt/repository/informationsystem/search?operation=quickSearch&query=${encodeURIComponent(cleanName)}&maxResults=10`,
      undefined,
      { Accept: "application/xml" },
    );
    this.assertOk(search, `WhereUsed search(${cleanName})`);
    const refs = parseObjectReferences(search.body);
    const target =
      refs.find((r) => r.name.toUpperCase() === cleanName && (!objectType || r.type === objectType)) ??
      refs[0];

    let adtError: string | null = null;
    if (target) {
      const resp = await this.request(
        "POST",
        `/sap/bc/adt/repository/informationsystem/usageReferences?uri=${encodeURIComponent(target.uri)}`,
        `<?xml version="1.0" encoding="UTF-8"?><usageReferences:usageReferenceRequest xmlns:usageReferences="http://www.sap.com/adt/ris/usageReferences"><affectedObjects/></usageReferences:usageReferenceRequest>`,
        {
          "Content-Type": "application/vnd.sap.adt.repository.usagereferences.request.v1+xml",
          Accept: "application/vnd.sap.adt.repository.usagereferences.result.v1+xml, application/xml",
        },
      );
      if (resp.status >= 200 && resp.status < 300) {
        const hits = parseObjectReferences(resp.body).slice(0, maxResults);
        if (hits.length > 0) {
          return hits
            .map((h) => `${h.name} | ${h.type} | ${h.packageName ?? ""} | ${h.uri}`)
            .join("\n");
        }
      } else {
        adtError = `usageReferences HTTP ${resp.status}`;
      }
    } else {
      adtError = `Object "${cleanName}" not found in quickSearch`;
    }

    // Fallback to CodeSearch when ADT usageReferences fails or returns no hits
    // (common for custom Z*/Y* objects, DDIC/CDS artifacts, or older SAP releases).
    try {
      const pattern = /^[ZY]/i.test(cleanName) ? `${cleanName[0]}*` : "Z*";
      const codeHits = await this.codeSearch({
        searchTerm: cleanName,
        objectNamePattern: pattern,
        maxResults,
        caseSensitive: false,
      });
      const header = adtError
        ? `WhereUsed(${cleanName}) fell back to CodeSearch (${adtError}):\n`
        : `WhereUsed(${cleanName}) found 0 ADT usage references; CodeSearch fallback results:\n`;
      return `${header}${codeHits}`;
    } catch (err) {
      const fallbackErr = err instanceof Error ? err.message : String(err);
      return `No references found for "${cleanName}" (${adtError ?? "0 ADT hits"}; CodeSearch fallback failed: ${fallbackErr}).`;
    }
  }

  // --- Read operations ---

  async getSource(uri: string, label: string): Promise<string> {
    const resp = await this.request("GET", uri, undefined, { Accept: "text/plain, application/xml, */*" });
    this.assertOk(resp, label);
    return resp.body;
  }

  getClass(name: string, version?: "active" | "inactive"): Promise<string> {
    const q = version ? `?version=${version}` : "";
    return this.getSource(`/sap/bc/adt/oo/classes/${encodeURIComponent(name.toLowerCase())}/source/main${q}`, `GetClass(${name})`);
  }

  getClassLocals(name: string, includeType = "implementations"): Promise<string> {
    return this.getSource(
      `/sap/bc/adt/oo/classes/${encodeURIComponent(name.toLowerCase())}/includes/${encodeURIComponent(includeType)}`,
      `GetClassLocals(${name}, ${includeType})`,
    );
  }

  getProgram(name: string): Promise<string> {
    return this.getSource(`/sap/bc/adt/programs/programs/${encodeURIComponent(name.toLowerCase())}/source/main`, `GetProgram(${name})`);
  }

  getInclude(name: string): Promise<string> {
    return this.getSource(`/sap/bc/adt/programs/includes/${encodeURIComponent(name.toLowerCase())}/source/main`, `GetInclude(${name})`);
  }

  getInterface(name: string): Promise<string> {
    return this.getSource(`/sap/bc/adt/oo/interfaces/${encodeURIComponent(name.toLowerCase())}/source/main`, `GetInterface(${name})`);
  }

  getFunctionGroup(name: string): Promise<string> {
    return this.getSource(`/sap/bc/adt/functions/groups/${encodeURIComponent(name.toLowerCase())}`, `GetFunctionGroup(${name})`);
  }

  async getFunction(functionName: string): Promise<string> {
    const search = await this.request(
      "GET",
      `/sap/bc/adt/repository/informationsystem/search?operation=quickSearch&query=${encodeURIComponent(functionName)}&objectType=FUGR/FF&maxResults=5`,
      undefined,
      { Accept: "application/xml" },
    );
    this.assertOk(search, `GetFunction search(${functionName})`);
    const ref = parseObjectReferences(search.body).find((r) => r.name.toUpperCase() === functionName.toUpperCase());
    if (!ref) throw new Error(`Function module ${functionName} not found`);
    return this.getSource(`${ref.uri}/source/main`, `GetFunction(${functionName})`);
  }

  async getTable(tableName: string): Promise<string> {
    const lower = encodeURIComponent(tableName.toLowerCase());
    const resp = await this.request("GET", `/sap/bc/adt/ddic/tables/${lower}`, undefined, { Accept: "application/xml" });
    if (resp.status >= 200 && resp.status < 300) return resp.body;

    // Legacy fallback chain: GetTableSource -> QueryTable metadata
    const srcResp = await this.request("GET", `/sap/bc/adt/ddic/tables/${lower}/source/main`, undefined, { Accept: "text/plain" });
    if (srcResp.status >= 200 && srcResp.status < 300) return srcResp.body;

    return this.queryTable(tableName, undefined, undefined, 1);
  }

  getTableSource(tableName: string): Promise<string> {
    return this.getSource(`/sap/bc/adt/ddic/tables/${encodeURIComponent(tableName.toLowerCase())}/source/main`, `GetTableSource(${tableName})`);
  }

  private static validateSqlIdentifier(value: string, label: string): string {
    const clean = value.trim().toUpperCase();
    if (!/^[A-Z0-9_/]+$/.test(clean)) {
      throw new Error(`Invalid ${label}: "${value}". Expected ABAP identifier characters only.`);
    }
    return clean;
  }

  async getTableContents(tableName: string, maxRows = 100): Promise<string> {
    const safeTable = ADTClient.validateSqlIdentifier(tableName, "table_name");
    const safeRows = Math.max(1, Math.min(100000, Math.floor(maxRows)));
    const sql = `SELECT * FROM ${safeTable}`;
    const resp = await this.request(
      "POST",
      `/sap/bc/adt/datapreview/freestyle?rowNumber=${safeRows}`,
      sql,
      { "Content-Type": "text/plain", Accept: "application/vnd.sap.adt.datapreview.table.v1+xml, application/xml" },
    );
    this.assertOk(resp, `GetTableContents(${safeTable})`);
    return formatTableContents(resp.body);
  }

  async queryTable(tableName: string, whereClause?: string, columns?: string, maxRows = 100): Promise<string> {
    const safeTable = ADTClient.validateSqlIdentifier(tableName, "table_name");
    const safeRows = Math.max(1, Math.min(100000, Math.floor(maxRows)));
    const rawCols = columns?.trim() || "*";
    const cols = rawCols === "*"
      ? "*"
      : rawCols
          .split(",")
          .map((c) => ADTClient.validateSqlIdentifier(c, "column"))
          .join(", ");
    const where = whereClause?.trim() ? ` WHERE ${whereClause.trim()}` : "";
    const sql = `SELECT ${cols} FROM ${safeTable}${where}`;
    const resp = await this.request(
      "POST",
      `/sap/bc/adt/datapreview/freestyle?rowNumber=${safeRows}`,
      sql,
      { "Content-Type": "text/plain", Accept: "application/vnd.sap.adt.datapreview.table.v1+xml, application/xml" },
    );
    this.assertOk(resp, `QueryTable(${safeTable})`);
    return formatTableContents(resp.body);
  }

  async previewCdsData(cdsView: string, maxRows = 100): Promise<string> {
    const safeView = ADTClient.validateSqlIdentifier(cdsView, "cds_view");
    const safeRows = Math.max(1, Math.min(100000, Math.floor(maxRows)));
    const resp = await this.request(
      "POST",
      `/sap/bc/adt/datapreview/cds?ddlSourceName=${encodeURIComponent(safeView)}&rowNumber=${safeRows}`,
      `SELECT * FROM ${safeView}`,
      { "Content-Type": "text/plain", Accept: "application/vnd.sap.adt.datapreview.table.v1+xml, application/xml" },
    );
    if (resp.status >= 200 && resp.status < 300) {
      return formatTableContents(resp.body);
    }
    // Fallback to freestyle Open SQL preview (works for CDS View Entities & aliases on all S/4 releases)
    try {
      return await this.queryTable(safeView, undefined, "*", safeRows);
    } catch {
      this.assertOk(resp, `PreviewCdsData(${safeView})`);
      return "";
    }
  }

  getPackage(packageName: string): Promise<string> {
    return this.getSource(`/sap/bc/adt/packages/${encodeURIComponent(packageName.toLowerCase())}`, `GetPackage(${packageName})`);
  }

  async getObjectPackage(objectName: string): Promise<string> {
    const resp = await this.request(
      "GET",
      `/sap/bc/adt/repository/informationsystem/search?operation=quickSearch&query=${encodeURIComponent(objectName)}&maxResults=10`,
      undefined,
      { Accept: "application/xml" },
    );
    this.assertOk(resp, `GetObjectPackage(${objectName})`);
    const ref = parseObjectReferences(resp.body).find((r) => r.name.toUpperCase() === objectName.toUpperCase());
    if (!ref) return `Object "${objectName}" not found.`;
    return `${ref.name} (${ref.type}) -> package: ${ref.packageName ?? "unknown"} (${ref.uri})`;
  }

  getTransaction(tcode: string): Promise<string> {
    return this.getSource(`/sap/bc/adt/vit/wb/object_type/TRAN/object_name/${encodeURIComponent(tcode.toUpperCase())}`, `GetTransaction(${tcode})`);
  }

  getDomain(name: string): Promise<string> {
    return this.getSource(`/sap/bc/adt/ddic/domains/${encodeURIComponent(name.toLowerCase())}`, `GetDomain(${name})`);
  }

  getDataElement(name: string): Promise<string> {
    return this.getSource(`/sap/bc/adt/ddic/dataelements/${encodeURIComponent(name.toLowerCase())}`, `GetDataElement(${name})`);
  }

  getDdicStructure(name: string): Promise<string> {
    return this.getSource(`/sap/bc/adt/ddic/structures/${encodeURIComponent(name.toLowerCase())}`, `GetDdicStructure(${name})`);
  }

  getTableType(name: string): Promise<string> {
    return this.getSource(`/sap/bc/adt/ddic/tabletypes/${encodeURIComponent(name.toLowerCase())}`, `GetTableType(${name})`);
  }

  getCds(name: string): Promise<string> {
    return this.getSource(`/sap/bc/adt/ddic/ddl/sources/${encodeURIComponent(name.toLowerCase())}/source/main`, `GetCDS(${name})`);
  }

  getBehaviorDefinition(name: string): Promise<string> {
    return this.getSource(`/sap/bc/adt/bo/behaviordefinitions/${encodeURIComponent(name.toLowerCase())}/source/main`, `GetBehaviorDefinition(${name})`);
  }

  getServiceDefinition(name: string): Promise<string> {
    return this.getSource(`/sap/bc/adt/ddic/srvd/sources/${encodeURIComponent(name.toLowerCase())}/source/main`, `GetServiceDefinition(${name})`);
  }

  async getServiceBinding(name: string): Promise<string> {
    const resp = await this.request(
      "GET",
      `/sap/bc/adt/businessservices/bindings/${encodeURIComponent(name.toLowerCase())}`,
      undefined,
      { Accept: "application/vnd.sap.adt.businessservices.servicebinding.v2+xml, application/xml, */*" },
    );
    this.assertOk(resp, `GetServiceBinding(${name})`);
    return resp.body;
  }

  private async resolveBindingVersion(name: string, hint?: string): Promise<"V2" | "V4"> {
    if (hint && hint.toUpperCase().includes("V2")) return "V2";
    if (hint && hint.toUpperCase().includes("V4")) return "V4";
    try {
      const meta = await this.getServiceBinding(name);
      if (/srvb:version="V2"/i.test(meta)) return "V2";
    } catch {
      // Default to V4
    }
    return "V4";
  }

  private async runBindingPublishJob(name: string, action: "publish" | "unpublish", versionHint?: string): Promise<string> {
    const upper = name.trim().toUpperCase();
    const version = await this.resolveBindingVersion(upper, versionHint);
    const segment = version === "V2" ? "odatav2" : "odatav4";
    const job = action === "publish" ? "publishjobs" : "unpublishjobs";
    const typeAttr = version === "V2" ? "SRVB/SVB" : "SCGR";
    const payload = `<?xml version="1.0" encoding="UTF-8"?>
<adtcore:objectReferences xmlns:adtcore="http://www.sap.com/adt/core">
  <adtcore:objectReference adtcore:type="${typeAttr}" adtcore:name="${escapeXml(upper)}"/>
</adtcore:objectReferences>`;
    const resp = await this.request(
      "POST",
      `/sap/bc/adt/businessservices/${segment}/${job}`,
      payload,
      {
        "Content-Type": "application/xml",
        Accept: "application/xml, application/vnd.sap.as+xml;charset=UTF-8;dataname=com.sap.adt.StatusMessage, */*",
      },
    );
    this.assertOk(resp, `${action === "publish" ? "PublishServiceBinding" : "UnpublishServiceBinding"}(${upper})`);
    return `${action === "publish" ? "Published" : "Unpublished"} Service Binding ${upper} (ODATA ${version}).${resp.body ? `\n${resp.body.slice(0, 600)}` : ""}`;
  }

  publishServiceBinding(name: string, version?: string): Promise<string> {
    return this.runBindingPublishJob(name, "publish", version);
  }

  unpublishServiceBinding(name: string, version?: string): Promise<string> {
    return this.runBindingPublishJob(name, "unpublish", version);
  }

  async deleteServiceBinding(name: string, transport?: string): Promise<string> {
    const upper = name.trim().toUpperCase();
    const notes: string[] = [];
    // Best-effort unpublish first (SAP blocks deletion of published bindings)
    try {
      const meta = await this.getServiceBinding(upper);
      if (/srvb:published="true"/i.test(meta)) {
        notes.push(await this.unpublishServiceBinding(upper));
      }
    } catch {
      // Proceed to delete attempt even if metadata lookup fails
    }
    const delMsg = await this.deleteObject(`/sap/bc/adt/businessservices/bindings/${encodeURIComponent(upper.toLowerCase())}`, transport);
    notes.push(delMsg);
    return notes.join("\n");
  }

  async getTransports(pkg?: string, objectUri?: string): Promise<string> {
    const user = encodeURIComponent(this.config.user.toUpperCase());
    if (objectUri) {
      const checkResp = await this.request(
        "POST",
        `/sap/bc/adt/cts/transportchecks`,
        `<?xml version="1.0" encoding="UTF-8"?><asx:abap xmlns:asx="http://www.sap.com/abapxml" version="1.0"><asx:values><DATA><PGMID/><OBJECT/><OBJECTNAME/><DEVCLASS>${pkg?.toUpperCase() ?? ""}</DEVCLASS><OPERATION>I</OPERATION><URI>${objectUri}</URI></DATA></asx:values></asx:abap>`,
        { "Content-Type": "application/vnd.sap.as+xml; charset=utf-8", Accept: "application/xml" },
      );
      if (checkResp.status >= 200 && checkResp.status < 300) return checkResp.body;
    }
    const resp = await this.request(
      "GET",
      `/sap/bc/adt/cts/transportrequests?user=${user}&status=D&targets=true`,
      undefined,
      { Accept: "application/vnd.sap.adt.transportorganizertree.v1+xml, application/vnd.sap.adt.transportorganizer.v1+xml, application/xml, */*" },
    );
    this.assertOk(resp, "GetTransports");
    return resp.body.slice(0, 24_000);
  }

  // --- Locking ---

  private static extractLockOwnerMessage(body: string): string | null {
    const clean = body.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
    if (/locked|enqueue|currently edited|being edited/i.test(clean)) {
      return clean.slice(0, 300);
    }
    return null;
  }

  async lockObject(objectUri: string): Promise<LockResult> {
    // Release any stale lock handle held by this MCP session before re-locking
    if (this.activeLocks.has(objectUri)) {
      await this.unlockObject(objectUri).catch(() => {});
    }

    const doLock = () =>
      this.request("POST", `${objectUri}?_action=LOCK&accessMode=MODIFY`, undefined, {
        "X-sap-adt-sessiontype": "stateful",
        Accept: "application/vnd.sap.as+xml;charset=UTF-8;dataname=com.sap.adt.lock.result;q=0.8, application/xml",
      });

    let resp = await doLock();
    if ((resp.status === 403 || resp.status === 423) && this.activeLocks.has(objectUri)) {
      await this.unlockObject(objectUri).catch(() => {});
      resp = await doLock();
    }

    if (resp.status === 403 || resp.status === 423) {
      const ownerMsg = ADTClient.extractLockOwnerMessage(resp.body);
      if (ownerMsg) {
        throw new Error(
          `LOCK ${objectUri} blocked — object is locked (${ownerMsg}). ` +
            `Close it in Eclipse ADT or check SM12, then retry.`,
        );
      }
    }

    this.assertOk(resp, `LOCK ${objectUri}`);
    const lockHandle = resp.body.match(/<LOCK_HANDLE>([^<]+)<\/LOCK_HANDLE>/i)?.[1]?.trim();
    const corrNr = resp.body.match(/<CORRNR>([^<]+)<\/CORRNR>/i)?.[1]?.trim();
    if (!lockHandle) {
      throw new Error(`LOCK ${objectUri} succeeded without LOCK_HANDLE: ${resp.body.slice(0, 500)}`);
    }
    this.activeLocks.set(objectUri, lockHandle);
    return { lockHandle, corrNr };
  }

  async unlockObject(objectUri: string, lockHandle?: string): Promise<void> {
    const handle = lockHandle ?? this.activeLocks.get(objectUri);
    if (!handle) return;
    try {
      await this.request(
        "POST",
        `${objectUri}?_action=UNLOCK&lockHandle=${encodeURIComponent(handle)}`,
        undefined,
        {
          "X-sap-adt-sessiontype": "stateful",
          Accept: "application/xml, text/plain, */*",
        },
      );
    } finally {
      this.activeLocks.delete(objectUri);
    }
  }

  async releaseAllLocks(): Promise<void> {
    const entries = [...this.activeLocks.entries()];
    for (const [uri, handle] of entries) {
      try {
        await this.unlockObject(uri, handle);
      } catch (err) {
        this.logger.debug(`[ADT] Failed releasing lock on ${uri}: ${err instanceof Error ? err.message : String(err)}`);
      }
    }
  }

  // --- Create / Modify / Check / Activate / Delete ---

  async putSourceWithLock(
    lockUri: string,
    sourceUri: string,
    source: string,
    contentType = "text/plain; charset=utf-8",
    transport?: string,
  ): Promise<void> {
    for (let attempt = 1; attempt <= 2; attempt++) {
      const lock = await this.lockObject(lockUri);
      try {
        const qs = new URLSearchParams({ lockHandle: lock.lockHandle });
        const tr = transport || lock.corrNr;
        if (tr) qs.set("corrNr", tr);
        const resp = await this.request("PUT", `${sourceUri}?${qs.toString()}`, source, {
          "Content-Type": contentType,
          Accept: "text/plain, application/xml, */*",
          "X-sap-adt-sessiontype": "stateful",
        });
        if (
          attempt === 1 &&
          (resp.status === 403 || resp.status === 423) &&
          /lock|handle|enqueue/i.test(resp.body)
        ) {
          this.logger.debug(`[ADT] PUT ${sourceUri} hit stale/invalid lock on attempt 1; re-locking and retrying.`);
          continue;
        }
        this.assertOk(resp, `PUT ${sourceUri}`);
        return;
      } finally {
        await this.unlockObject(lockUri, lock.lockHandle).catch((err) => {
          this.logger.debug(`[ADT] Best-effort UNLOCK failed for ${lockUri}: ${err instanceof Error ? err.message : String(err)}`);
        });
      }
    }
  }

  async createInterface(name: string, description: string, pkg: string, source?: string, transport?: string): Promise<string> {
    const upper = name.trim().toUpperCase();
    const uri = `/sap/bc/adt/oo/interfaces${transport ? `?corrNr=${encodeURIComponent(transport)}` : ""}`;
    const body = `<?xml version="1.0" encoding="UTF-8"?>` +
      `<intf:abapInterface xmlns:intf="http://www.sap.com/adt/oo/interfaces" xmlns:adtcore="http://www.sap.com/adt/core" ` +
      `adtcore:description="${description.replace(/"/g, "&quot;")}" adtcore:language="EN" adtcore:name="${upper}" adtcore:type="INTF/OI" ` +
      `adtcore:masterLanguage="EN" adtcore:responsible="${this.config.user.toUpperCase()}">` +
      `<adtcore:packageRef adtcore:name="${pkg.trim().toUpperCase()}"/></intf:abapInterface>`;
    const resp = await this.request("POST", uri, body, {
      "Content-Type": "application/vnd.sap.adt.oo.interfaces.v5+xml",
      Accept: "application/vnd.sap.adt.oo.interfaces.v5+xml, application/xml, */*",
    });
    if (!ADTClient.isAlreadyExistsError(resp)) {
      this.assertOk(resp, `CreateInterface(${name})`);
    }
    if (source) {
      await this.modifyInterfaceSource(name, source, transport);
    }
    return `Created interface ${upper} in ${pkg.toUpperCase()}.`;
  }

  async modifyInterfaceSource(name: string, source: string, transport?: string): Promise<string> {
    const base = `/sap/bc/adt/oo/interfaces/${encodeURIComponent(name.toLowerCase())}`;
    await this.putSourceWithLock(base, `${base}/source/main`, source, "text/plain; charset=utf-8", transport);
    return `Updated interface ${name.toUpperCase()}.`;
  }

  async createClass(name: string, description: string, pkg: string, transport?: string): Promise<string> {
    const uri = `/sap/bc/adt/oo/classes${transport ? `?corrNr=${encodeURIComponent(transport)}` : ""}`;
    const resp = await this.request("POST", uri, buildCreateClassXml(name, description, pkg, this.config.user), {
      "Content-Type": "application/vnd.sap.adt.oo.classes.v4+xml",
      Accept: "application/vnd.sap.adt.oo.classes.v4+xml, application/xml",
    });
    this.assertOk(resp, `CreateClass(${name})`);
    this.sessionCreatedShells.add(`/sap/bc/adt/oo/classes/${name.toLowerCase()}`);
    return `Created class ${name.toUpperCase()} in ${pkg.toUpperCase()}.`;
  }

  async modifyClassSource(name: string, source: string, transport?: string, includeType = "main"): Promise<string> {
    const base = `/sap/bc/adt/oo/classes/${encodeURIComponent(name.toLowerCase())}`;
    const sourceUri = includeType === "main" ? `${base}/source/main` : `${base}/includes/${encodeURIComponent(includeType)}`;
    await this.putSourceWithLock(base, sourceUri, source, "text/plain; charset=utf-8", transport);
    return `Updated class ${name.toUpperCase()} (${includeType}).`;
  }

  async createProgram(name: string, description: string, pkg: string, transport?: string): Promise<string> {
    const uri = `/sap/bc/adt/programs/programs${transport ? `?corrNr=${encodeURIComponent(transport)}` : ""}`;
    const resp = await this.request("POST", uri, buildCreateProgramXml(name, description, pkg, this.config.user), {
      "Content-Type": "application/vnd.sap.adt.programs.programs.v2+xml",
      Accept: "application/xml",
    });
    this.assertOk(resp, `CreateProgram(${name})`);
    this.sessionCreatedShells.add(`/sap/bc/adt/programs/programs/${name.toLowerCase()}`);
    return `Created program ${name.toUpperCase()} in ${pkg.toUpperCase()}.`;
  }

  async modifyProgramSource(name: string, source: string, transport?: string): Promise<string> {
    const base = `/sap/bc/adt/programs/programs/${encodeURIComponent(name.toLowerCase())}`;
    await this.putSourceWithLock(base, `${base}/source/main`, source, "text/plain; charset=utf-8", transport);
    return `Updated program ${name.toUpperCase()}.`;
  }

  async createInclude(name: string, description: string, pkg: string, transport?: string): Promise<string> {
    const uri = `/sap/bc/adt/programs/includes${transport ? `?corrNr=${encodeURIComponent(transport)}` : ""}`;
    const resp = await this.request("POST", uri, buildCreateIncludeXml(name, description, pkg, this.config.user), {
      "Content-Type": "application/vnd.sap.adt.programs.includes.v2+xml",
      Accept: "application/xml",
    });
    this.assertOk(resp, `CreateInclude(${name})`);
    return `Created include ${name.toUpperCase()} in ${pkg.toUpperCase()}.`;
  }

  async modifyInclude(name: string, source: string, transport?: string): Promise<string> {
    const base = `/sap/bc/adt/programs/includes/${encodeURIComponent(name.toLowerCase())}`;
    await this.putSourceWithLock(base, `${base}/source/main`, source, "text/plain; charset=utf-8", transport);
    return `Updated include ${name.toUpperCase()}.`;
  }

  async createFunctionGroup(name: string, description: string, pkg: string, transport?: string): Promise<string> {
    const uri = `/sap/bc/adt/functions/groups${transport ? `?corrNr=${encodeURIComponent(transport)}` : ""}`;
    const resp = await this.request("POST", uri, buildCreateFunctionGroupXml(name, description, pkg, this.config.user), {
      "Content-Type": "application/vnd.sap.adt.functions.groups.v3+xml",
      Accept: "application/xml",
    });
    this.assertOk(resp, `CreateFunctionGroup(${name})`);
    return `Created function group ${name.toUpperCase()} in ${pkg.toUpperCase()}.`;
  }

  async createFunctionModule(
    fnName: string,
    groupName: string,
    description: string,
    source?: string,
    transport?: string,
  ): Promise<string> {
    const uri = `/sap/bc/adt/functions/groups/${encodeURIComponent(groupName.toLowerCase())}/fmodules${transport ? `?corrNr=${encodeURIComponent(transport)}` : ""}`;
    const resp = await this.request("POST", uri, buildCreateFunctionModuleXml(fnName, groupName, description), {
      "Content-Type": "application/vnd.sap.adt.functions.fmodules.v3+xml",
      Accept: "application/xml",
    });
    this.assertOk(resp, `CreateFunctionModule(${fnName})`);
    if (source) {
      await this.modifyFunctionSource(fnName, groupName, source, transport);
    }
    return `Created function module ${fnName.toUpperCase()} in ${groupName.toUpperCase()}.`;
  }

  async modifyFunctionSource(fnName: string, groupName: string, source: string, transport?: string): Promise<string> {
    const rewritten = convertLegacyFmSourceToInline(source);
    const base = `/sap/bc/adt/functions/groups/${encodeURIComponent(groupName.toLowerCase())}/fmodules/${encodeURIComponent(fnName.toLowerCase())}`;
    await this.putSourceWithLock(base, `${base}/source/main`, rewritten.source, "text/plain; charset=utf-8", transport);
    const note = rewritten.changes.length ? ` (${rewritten.changes.join("; ")})` : "";
    return `Updated function module ${fnName.toUpperCase()}${note}.`;
  }

  private static isAlreadyExistsError(resp: HttpResponse): boolean {
    return (
      (resp.status === 400 || resp.status === 409) &&
      /(?:already\s+exists?|does\s+already\s+exist|ExceptionResourceAlreadyExists)/i.test(resp.body)
    );
  }

  async createTable(name: string, description: string, pkg: string, transport?: string): Promise<string> {
    const uri = `/sap/bc/adt/ddic/tables${transport ? `?corrNr=${encodeURIComponent(transport)}` : ""}`;
    const resp = await this.request("POST", uri, buildCreateTableXml(name, description, pkg, this.config.user), {
      "Content-Type": "application/vnd.sap.adt.tables.v2+xml",
      Accept: "application/vnd.sap.adt.tables.v2+xml, application/xml, */*",
    });
    if (!ADTClient.isAlreadyExistsError(resp)) {
      this.assertOk(resp, `CreateTable(${name})`);
    }
    return `Created table ${name.toUpperCase()} in ${pkg.toUpperCase()}.`;
  }

  async modifyTableSource(name: string, source: string, transport?: string): Promise<string> {
    const normalized = normalizeTableDdlForCloud(source);
    const base = `/sap/bc/adt/ddic/tables/${encodeURIComponent(name.toLowerCase())}`;
    await this.putSourceWithLock(base, `${base}/source/main`, normalized.source, "text/plain; charset=utf-8", transport);
    return `Updated table ${name.toUpperCase()}${normalized.changes.length ? ` (${normalized.changes.join("; ")})` : ""}.`;
  }

  async createCds(name: string, description: string, pkg: string, ddlSource: string, transport?: string): Promise<string> {
    const uri = `/sap/bc/adt/ddic/ddl/sources${transport ? `?corrNr=${encodeURIComponent(transport)}` : ""}`;
    const body = buildCreateDdlSourceXml(name, description, pkg, this.config.user);
    const attempts: Array<{ contentType: string; accept: string }> = [
      {
        contentType: "application/vnd.sap.adt.ddlSource+xml",
        accept: "application/vnd.sap.adt.ddlSource.v2+xml, application/vnd.sap.adt.ddlSource+xml, application/xml, */*",
      },
      {
        contentType: "application/vnd.sap.adt.ddlSource.v2+xml",
        accept: "application/vnd.sap.adt.ddlSource.v2+xml, application/vnd.sap.adt.ddlSource+xml, application/xml, */*",
      },
      {
        contentType: "application/vnd.sap.adt.ddlsource.v2+xml",
        accept: "application/vnd.sap.adt.ddlsource.v2+xml, application/vnd.sap.adt.ddlsource.v1+xml, application/xml, */*",
      },
      {
        contentType: "application/vnd.sap.adt.ddlsource.v1+xml",
        accept: "application/vnd.sap.adt.ddlsource.v2+xml, application/vnd.sap.adt.ddlsource.v1+xml, application/xml, */*",
      },
      {
        contentType: "application/xml",
        accept: "application/vnd.sap.adt.ddlSource.v2+xml, application/vnd.sap.adt.ddlSource+xml, application/xml, */*",
      },
    ];
    let resp: HttpResponse | null = null;
    for (const a of attempts) {
      resp = await this.request("POST", uri, body, {
        "Content-Type": a.contentType,
        Accept: a.accept,
      });
      if (resp.status !== 415 && resp.status !== 406) break;
    }
    if (!resp) throw new Error(`CreateCDS(${name}) failed: no response received.`);
    if (!ADTClient.isAlreadyExistsError(resp)) {
      this.assertOk(resp, `CreateCDS(${name})`);
    }
    await this.modifyCdsSource(name, ddlSource, transport);
    return `Created CDS ${name.toUpperCase()} in ${pkg.toUpperCase()}.`;
  }

  async modifyCdsSource(name: string, source: string, transport?: string): Promise<string> {
    const base = `/sap/bc/adt/ddic/ddl/sources/${encodeURIComponent(name.toLowerCase())}`;
    await this.putSourceWithLock(base, `${base}/source/main`, source, "text/plain; charset=utf-8", transport);
    return `Updated CDS ${name.toUpperCase()}.`;
  }

  async createBehaviorDefinition(
    name: string,
    description: string,
    pkg: string,
    bdefSource?: string,
    transport?: string,
  ): Promise<string> {
    const uri = `/sap/bc/adt/bo/behaviordefinitions${transport ? `?corrNr=${encodeURIComponent(transport)}` : ""}`;
    const resp = await this.request("POST", uri, buildCreateBehaviorDefinitionXml(name, description, pkg, this.config.user), {
      "Content-Type": "application/vnd.sap.adt.blues.v1+xml",
      Accept: "application/vnd.sap.adt.blues.v1+xml, application/xml, */*",
    });
    if (!ADTClient.isAlreadyExistsError(resp)) {
      this.assertOk(resp, `CreateBehaviorDefinition(${name})`);
    }
    if (bdefSource) {
      await this.modifyBehaviorDefinition(name, bdefSource, transport);
    }
    return `Created Behavior Definition ${name.toUpperCase()} in ${pkg.toUpperCase()}.`;
  }

  async modifyBehaviorDefinition(name: string, source: string, transport?: string): Promise<string> {
    const stripped = stripStrictModeFromBdef(source);
    const drafted = injectRequiredDraftActions(stripped.source);
    const base = `/sap/bc/adt/bo/behaviordefinitions/${encodeURIComponent(name.toLowerCase())}`;
    await this.putSourceWithLock(base, `${base}/source/main`, drafted.source, "text/plain; charset=utf-8", transport);
    const changes = [...stripped.changes, ...drafted.changes];
    return `Updated Behavior Definition ${name.toUpperCase()}${changes.length ? ` (${changes.join("; ")})` : ""}.`;
  }

  async createMetadataExtension(
    name: string,
    description: string,
    pkg: string,
    source?: string,
    transport?: string,
  ): Promise<string> {
    const uri = `/sap/bc/adt/ddic/ddlx/sources${transport ? `?corrNr=${encodeURIComponent(transport)}` : ""}`;
    const body = buildCreateMetadataExtensionXml(name, description, pkg, this.config.user);
    const attempts = [
      "application/vnd.sap.adt.ddic.ddlx.v1+xml",
      "application/vnd.sap.adt.ddlxsource.v1+xml",
      "application/vnd.sap.adt.ddlx.source.v1+xml",
      "application/vnd.sap.adt.ddlx+xml",
      "application/vnd.sap.adt.ddlSource+xml",
      "application/xml",
    ];
    let resp: HttpResponse | null = null;
    for (const ct of attempts) {
      resp = await this.request("POST", uri, body, {
        "Content-Type": ct,
        Accept: `${ct}, application/vnd.sap.adt.ddic.ddlx.v1+xml, application/xml, */*`,
      });
      if (resp.status !== 415 && resp.status !== 406) break;
    }
    if (!resp) throw new Error(`CreateMetadataExtension(${name}) failed: no response received.`);
    if (!ADTClient.isAlreadyExistsError(resp)) {
      this.assertOk(resp, `CreateMetadataExtension(${name})`);
    }
    if (source) {
      await this.modifyMetadataExtension(name, source, transport);
    }
    return `Created Metadata Extension ${name.toUpperCase()} in ${pkg.toUpperCase()}.`;
  }

  async modifyMetadataExtension(name: string, source: string, transport?: string): Promise<string> {
    const base = `/sap/bc/adt/ddic/ddlx/sources/${encodeURIComponent(name.toLowerCase())}`;
    await this.putSourceWithLock(base, `${base}/source/main`, source, "text/plain; charset=utf-8", transport);
    return `Updated Metadata Extension ${name.toUpperCase()}.`;
  }

  getMetadataExtension(name: string): Promise<string> {
    return this.getSource(
      `/sap/bc/adt/ddic/ddlx/sources/${encodeURIComponent(name.toLowerCase())}/source/main`,
      `GetMetadataExtension(${name})`,
    );
  }

  async createDcl(
    name: string,
    description: string,
    pkg: string,
    source?: string,
    transport?: string,
  ): Promise<string> {
    const uri = `/sap/bc/adt/acm/dcl/sources${transport ? `?corrNr=${encodeURIComponent(transport)}` : ""}`;
    const body = buildCreateDclXml(name, description, pkg, this.config.user);
    const guessed = [
      "application/vnd.sap.adt.acm.dcl.source.v1+xml",
      "application/vnd.sap.adt.acm.dclsource.v1+xml",
      "application/vnd.sap.adt.dcl.source.v1+xml",
      "application/xml",
    ];
    // Ask the system which media types the DCL collection accepts before falling back to guesses.
    // Systems that reject every guess (415/406) advertise the right one in ADT discovery.
    const discovered = await this.discoverPostMediaTypes("acm/dcl");
    const attempts = [...new Set([...discovered, ...guessed])];
    let resp: HttpResponse | null = null;
    for (const ct of attempts) {
      resp = await this.request("POST", uri, body, {
        "Content-Type": ct,
        Accept: `${ct}, application/xml, */*`,
      });
      if (resp.status !== 415 && resp.status !== 406) break;
    }
    if (!resp) throw new Error(`CreateDcl(${name}) failed: no response received.`);
    if (!ADTClient.isAlreadyExistsError(resp)) {
      this.assertOk(resp, `CreateDcl(${name})`);
    }
    if (source) {
      await this.modifyDcl(name, source, transport);
    }
    return `Created Access Control (DCL) ${name.toUpperCase()} in ${pkg.toUpperCase()}.`;
  }

  /** Media types the ADT discovery document lists for POST on the collection matching hrefHint. */
  private async discoverPostMediaTypes(hrefHint: string): Promise<string[]> {
    try {
      const resp = await this.request("GET", "/sap/bc/adt/discovery", undefined, {
        Accept: "application/atomsvc+xml, application/xml, */*",
      });
      if (resp.status < 200 || resp.status >= 300) return [];
      return parseDiscoveryAcceptTypes(resp.body, hrefHint);
    } catch {
      return [];
    }
  }

  async modifyDcl(name: string, source: string, transport?: string): Promise<string> {
    const base = `/sap/bc/adt/acm/dcl/sources/${encodeURIComponent(name.toLowerCase())}`;
    await this.putSourceWithLock(base, `${base}/source/main`, source, "text/plain; charset=utf-8", transport);
    return `Updated Access Control (DCL) ${name.toUpperCase()}.`;
  }

  getDcl(name: string): Promise<string> {
    return this.getSource(
      `/sap/bc/adt/acm/dcl/sources/${encodeURIComponent(name.toLowerCase())}/source/main`,
      `GetDcl(${name})`,
    );
  }

  async checkReleaseContract(objectNameOrUri: string): Promise<string> {
    const raw = objectNameOrUri.trim();
    if (!raw) throw new Error("checkReleaseContract requires an object name or ADT URI.");
    let targetUri = raw;
    if (!raw.startsWith("/sap/bc/adt/")) {
      const search = await this.request(
        "GET",
        `/sap/bc/adt/repository/informationsystem/search?operation=quickSearch&query=${encodeURIComponent(raw.toUpperCase())}&maxResults=5`,
        undefined,
        { Accept: "application/xml" },
      );
      this.assertOk(search, `CheckReleaseContract search(${raw})`);
      const ref = parseObjectReferences(search.body).find((r) => r.name.toUpperCase() === raw.toUpperCase())
        ?? parseObjectReferences(search.body)[0];
      if (!ref) return `Object "${raw}" not found in SAP repository.`;
      targetUri = ref.uri;
    }
    const resp = await this.request(
      "GET",
      `/sap/bc/adt/repository/informationsystem/abaplanguageversions?uri=${encodeURIComponent(targetUri)}`,
      undefined,
      { Accept: "application/vnd.sap.adt.nameditems.v1+xml, application/xml, */*" },
    );
    const lines = [`Release Contract Check for ${raw} (${targetUri}):`];
    if (resp.status >= 200 && resp.status < 300) {
      const versions = [...resp.body.matchAll(/<nameditem:name>([^<]+)<\/nameditem:name>/gi)].map((m) => m[1]);
      lines.push(versions.length ? `- Allowed language versions: ${versions.join(", ")}` : "- Language versions: (standard)");
    } else {
      lines.push(`- Language version endpoint returned HTTP ${resp.status}`);
    }
    const metaResp = await this.request("GET", targetUri, undefined, { Accept: "application/xml, */*" });
    if (metaResp.status >= 200 && metaResp.status < 300) {
      const contract = metaResp.body.match(/(?:releaseState|contract)="([^"]+)"/i)?.[1];
      const vdm = metaResp.body.match(/lifecycle\.contract\.type\s*:\s*(#[A-Z0-9_]+)/i)?.[1];
      if (contract) lines.push(`- ADT release/contract attribute: ${contract}`);
      if (vdm) lines.push(`- VDM lifecycle contract: ${vdm}`);
    }
    lines.push("- Reference: https://api.sap.com (SAP Business Accelerator Hub)");
    return lines.join("\n");
  }

  async testServiceBindingSmoke(bindingName: string, topPerEntity = 3): Promise<string> {
    const upper = bindingName.trim().toUpperCase();
    const meta = await this.getServiceBinding(upper);
    const published = /srvb:published="true"/i.test(meta);
    const version = /srvb:version="V2"/i.test(meta) ? "V2" : "V4";
    const category = /srvb:category="1"/i.test(meta) ? "Web API" : "UI";
    const report: string[] = [
      `Service Binding ${upper} (${version} · ${category})`,
      `- Published: ${published ? "YES" : "NO (run PublishServiceBinding first)"}`,
    ];
    if (!published) return report.join("\n");

    const odataUrl = meta.match(/href="(\/sap\/opu\/odata[^"]*)"/i)?.[1];
    if (odataUrl) {
      report.push(`- Runtime URL: ${odataUrl}`);
      try {
        const svcDoc = await this.request("GET", odataUrl, undefined, { Accept: "application/json, application/xml" });
        report.push(`- Service doc HTTP ${svcDoc.status}`);
        if (svcDoc.status >= 200 && svcDoc.status < 300) {
          const entityMatch = svcDoc.body.match(/"name"\s*:\s*"([^"]+)"/) ?? svcDoc.body.match(/<collection href="([^"]+)"/i);
          if (entityMatch) {
            const set = entityMatch[1];
            const safeTop = Math.max(1, Math.min(20, topPerEntity));
            const rows = await this.request("GET", `${odataUrl.replace(/\/$/, "")}/${set}?$top=${safeTop}`, undefined, {
              Accept: "application/json",
            });
            report.push(`- Sample GET ${set}?$top=${safeTop}: HTTP ${rows.status} (${rows.body.length} bytes)`);
          }
        }
      } catch (err) {
        report.push(`- Runtime probe error: ${err instanceof Error ? err.message : String(err)}`);
      }
    } else {
      report.push("- Metadata fetched successfully; no /sap/opu/odata runtime link exposed yet.");
    }
    return report.join("\n");
  }

  async createServiceDefinition(
    name: string,
    description: string,
    pkg: string,
    sdefSource: string,
    transport?: string,
  ): Promise<string> {
    const uri = `/sap/bc/adt/ddic/srvd/sources${transport ? `?corrNr=${encodeURIComponent(transport)}` : ""}`;
    const resp = await this.request("POST", uri, buildCreateServiceDefinitionXml(name, description, pkg, this.config.user), {
      "Content-Type": "application/vnd.sap.adt.ddic.srvd.v1+xml",
      Accept: "application/vnd.sap.adt.ddic.srvd.v1+xml, application/xml, */*",
    });
    if (!ADTClient.isAlreadyExistsError(resp)) {
      this.assertOk(resp, `CreateServiceDefinition(${name})`);
    }
    await this.modifyServiceDefinition(name, sdefSource, transport);
    return `Created Service Definition ${name.toUpperCase()} in ${pkg.toUpperCase()}.`;
  }

  async modifyServiceDefinition(name: string, source: string, transport?: string): Promise<string> {
    const base = `/sap/bc/adt/ddic/srvd/sources/${encodeURIComponent(name.toLowerCase())}`;
    await this.putSourceWithLock(base, `${base}/source/main`, source, "text/plain; charset=utf-8", transport);
    return `Updated Service Definition ${name.toUpperCase()}.`;
  }

  async createServiceBinding(
    name: string,
    description: string,
    pkg: string,
    serviceDefinition: string,
    bindingType = "ODATA_V4",
    transport?: string,
  ): Promise<string> {
    const version = bindingType.toUpperCase().includes("V2") ? "V2" : "V4";
    const uri = `/sap/bc/adt/businessservices/bindings${transport ? `?corrNr=${encodeURIComponent(transport)}` : ""}`;
    const resp = await this.request(
      "POST",
      uri,
      buildCreateServiceBindingXml(name, description, pkg, serviceDefinition, bindingType, version),
      {
        "Content-Type": "application/vnd.sap.adt.businessservices.servicebinding.v2+xml",
        Accept: "application/vnd.sap.adt.businessservices.servicebinding.v2+xml, application/xml, */*",
      },
    );
    if (!ADTClient.isAlreadyExistsError(resp)) {
      this.assertOk(resp, `CreateServiceBinding(${name})`);
    }
    return `Created Service Binding ${name.toUpperCase()} (${bindingType}) for ${serviceDefinition.toUpperCase()}.`;
  }

  async createDomain(name: string, description: string, pkg: string, transport?: string): Promise<string> {
    const uri = `/sap/bc/adt/ddic/domains${transport ? `?corrNr=${encodeURIComponent(transport)}` : ""}`;
    const resp = await this.request("POST", uri, buildCreateDomainXml(name, description, pkg), {
      "Content-Type": "application/vnd.sap.adt.domains.v2+xml",
      Accept: "application/xml",
    });
    this.assertOk(resp, `CreateDomain(${name})`);
    return `Created Domain ${name.toUpperCase()} in ${pkg.toUpperCase()}.`;
  }

  async createDataElement(name: string, description: string, pkg: string, transport?: string): Promise<string> {
    const uri = `/sap/bc/adt/ddic/dataelements${transport ? `?corrNr=${encodeURIComponent(transport)}` : ""}`;
    const resp = await this.request("POST", uri, buildCreateDataElementXml(name, description, pkg), {
      "Content-Type": "application/vnd.sap.adt.dataelements.v2+xml",
      Accept: "application/xml",
    });
    this.assertOk(resp, `CreateDataElement(${name})`);
    return `Created Data Element ${name.toUpperCase()} in ${pkg.toUpperCase()}.`;
  }

  async createStructure(name: string, description: string, pkg: string, transport?: string): Promise<string> {
    const uri = `/sap/bc/adt/ddic/structures${transport ? `?corrNr=${encodeURIComponent(transport)}` : ""}`;
    const resp = await this.request("POST", uri, buildCreateStructureXml(name, description, pkg), {
      "Content-Type": "application/vnd.sap.adt.blues.v1+xml",
      Accept: "application/xml",
    });
    this.assertOk(resp, `CreateStructure(${name})`);
    return `Created Structure ${name.toUpperCase()} in ${pkg.toUpperCase()}.`;
  }

  async createTableType(name: string, description: string, pkg: string, transport?: string): Promise<string> {
    const uri = `/sap/bc/adt/ddic/tabletypes${transport ? `?corrNr=${encodeURIComponent(transport)}` : ""}`;
    const resp = await this.request("POST", uri, buildCreateTableTypeXml(name, description, pkg), {
      "Content-Type": "application/vnd.sap.adt.tabletypes.v2+xml",
      Accept: "application/xml",
    });
    this.assertOk(resp, `CreateTableType(${name})`);
    return `Created Table Type ${name.toUpperCase()} in ${pkg.toUpperCase()}.`;
  }

  async createTransport(description: string, pkg = "$TMP", requestType = "K"): Promise<string> {
    const resp = await this.request(
      "POST",
      `/sap/bc/adt/cts/transports`,
      buildTransportCreateXml(description, pkg, this.config.user, requestType),
      { "Content-Type": "application/vnd.sap.adt.transportorganizer.v1+xml", Accept: "application/xml" },
    );
    this.assertOk(resp, "CreateTransport");
    const tr = extractAttr(resp.body, "tm:number") ?? resp.body.slice(0, 500);
    return `Created transport: ${tr}`;
  }

  async releaseTransport(transportNumber: string): Promise<string> {
    const tr = transportNumber.trim().toUpperCase();
    // Preferred ADT endpoint for releasing a transport request or task
    const jobResp = await this.request(
      "POST",
      `/sap/bc/adt/cts/transportrequests/${encodeURIComponent(tr)}/newreleasejobs`,
      "",
      { Accept: "application/vnd.sap.adt.transportorganizer.v1+xml, application/xml, */*" },
    );
    if (jobResp.status >= 200 && jobResp.status < 300) {
      return `Released transport ${tr}.`;
    }
    const fallbackXml = `<?xml version="1.0" encoding="UTF-8"?><tm:root xmlns:tm="http://www.sap.com/cts/adt/tm" tm:useraction="release"><tm:request tm:number="${tr}"/></tm:root>`;
    const fb = await this.request("POST", `/sap/bc/adt/cts/transports`, fallbackXml, {
      "Content-Type": "application/vnd.sap.adt.transportorganizer.v1+xml",
      Accept: "application/xml, */*",
    });
    this.assertOk(fb, `ReleaseTransport(${tr})`);
    return `Released transport ${tr}.`;
  }

  async deleteTransport(transportNumber: string): Promise<string> {
    const tr = transportNumber.trim().toUpperCase();
    const resp = await this.request(
      "DELETE",
      `/sap/bc/adt/cts/transportrequests/${encodeURIComponent(tr)}`,
      undefined,
      { Accept: "application/xml, */*" },
    );
    this.assertOk(resp, `DeleteTransport(${tr})`);
    return `Deleted transport ${tr}.`;
  }

  async createPackage(params: {
    name: string;
    description: string;
    superPackage?: string;
    softwareComponent?: string;
    transportLayer?: string;
    packageType?: string;
    transport?: string;
    recordChanges?: boolean;
  }): Promise<string> {
    const upper = params.name.trim().toUpperCase();
    const qs = params.transport && !upper.startsWith("$")
      ? `?corrNr=${encodeURIComponent(params.transport.trim().toUpperCase())}`
      : "";
    const payload = buildCreatePackageXml({
      name: upper,
      description: params.description || upper,
      user: this.config.user,
      superPackage: params.superPackage,
      softwareComponent: params.softwareComponent,
      transportLayer: params.transportLayer,
      packageType: params.packageType,
      recordChanges: params.recordChanges,
    });
    const contentTypes = [
      "application/vnd.sap.adt.packages.v2+xml",
      "application/vnd.sap.adt.packages.v1+xml",
      "application/xml",
    ];
    let lastResp: { status: number; body: string } | undefined;
    for (const ct of contentTypes) {
      const resp = await this.request("POST", `/sap/bc/adt/packages${qs}`, payload, {
        "Content-Type": ct,
        Accept: "application/vnd.sap.adt.packages.v2+xml, application/vnd.sap.adt.packages.v1+xml, application/xml, */*",
      });
      if (resp.status >= 200 && resp.status < 300) {
        return `Created package ${upper}.`;
      }
      if (ADTClient.isAlreadyExistsError(resp)) {
        return `Package ${upper} already exists.`;
      }
      lastResp = resp;
      if (resp.status !== 415 && resp.status !== 406) {
        break;
      }
    }
    this.assertOk(lastResp as any, `CreatePackage(${upper})`);
    return `Created package ${upper}.`;
  }

  async getObjectProperties(objectUri: string): Promise<string> {
    const clean = objectUri.trim().replace(/\/+$/, "").replace(/\/source\/main$/i, "");
    const resp = await this.request("GET", clean, undefined, {
      Accept: "application/xml, application/vnd.sap.adt.packages.v2+xml, application/vnd.sap.adt.packages.v1+xml, */*",
    });
    this.assertOk(resp, `GetObjectProperties(${clean})`);
    const xml = resp.body;
    const attr = (key: string): string => {
      const m = new RegExp(`\\b${key}="([^"]*)"`, "i").exec(xml);
      return m ? m[1] : "";
    };
    const pkgRefMatch = /<adtcore:packageRef[^>]*adtcore:name="([^"]*)"/i.exec(xml);
    const superMatch = /<pak:superPackage[^>]*adtcore:name="([^"]*)"/i.exec(xml);
    const props = {
      uri: clean,
      name: attr("adtcore:name"),
      type: attr("adtcore:type"),
      description: attr("adtcore:description"),
      packageName: pkgRefMatch ? pkgRefMatch[1] : attr("adtcore:packageName"),
      superPackage: superMatch ? superMatch[1] : "",
      responsible: attr("adtcore:responsible"),
      masterLanguage: attr("adtcore:masterLanguage") || attr("adtcore:language"),
      language: attr("adtcore:language"),
      createdBy: attr("adtcore:createdBy"),
      createdAt: attr("adtcore:createdAt"),
      changedBy: attr("adtcore:changedBy"),
      changedAt: attr("adtcore:changedAt"),
      version: attr("adtcore:version"),
      abapLanguageVersion: attr("adtcore:abapLanguageVersion"),
      softwareComponent: attr("pak:softwareComponent"),
      transportLayer: attr("pak:transportLayer"),
      packageType: attr("pak:packageType"),
      recordChanges: attr("pak:recordChanges"),
      rawXml: xml.slice(0, 12000),
    };
    return JSON.stringify(props, null, 2);
  }

  async discoverObjectTypes(filter = ""): Promise<string> {
    const resp = await this.request("GET", "/sap/bc/adt/discovery", undefined, {
      Accept: "application/atomsvc+xml, application/xml, */*",
    });
    this.assertOk(resp, "DiscoverObjectTypes");
    const q = filter.trim().toLowerCase();
    const out: Array<{ title: string; href: string; accept: string[] }> = [];
    const colRe = /<app:collection\s+href="([^"]+)"[^>]*>([\s\S]*?)<\/app:collection>/gi;
    let m: RegExpExecArray | null;
    while ((m = colRe.exec(resp.body)) !== null) {
      const href = m[1];
      const inner = m[2];
      const title = /<atom:title[^>]*>([^<]*)<\/atom:title>/i.exec(inner)?.[1]?.trim() || "";
      const accept = [...inner.matchAll(/<app:accept[^>]*>([^<]*)<\/app:accept>/gi)].map((a) => a[1].trim()).filter(Boolean);
      if (!q || title.toLowerCase().includes(q) || href.toLowerCase().includes(q) || accept.some((a) => a.toLowerCase().includes(q))) {
        out.push({ title, href, accept });
      }
    }
    return JSON.stringify({ count: out.length, collections: out.slice(0, 200) }, null, 2);
  }

  async createGenericAdtObject(params: {
    collectionUri: string;
    contentType: string;
    body: string;
    accept?: string;
    transport?: string;
  }): Promise<string> {
    const clean = params.collectionUri.trim();
    if (!clean.startsWith("/sap/bc/adt/")) {
      throw new Error(`Invalid ADT collection URI '${clean}' (must start with /sap/bc/adt/).`);
    }
    const qs = params.transport
      ? `${clean.includes("?") ? "&" : "?"}corrNr=${encodeURIComponent(params.transport.trim().toUpperCase())}`
      : "";
    const resp = await this.request("POST", `${clean}${qs}`, params.body, {
      "Content-Type": params.contentType,
      Accept: params.accept || `${params.contentType}, application/xml, */*`,
    });
    if (ADTClient.isAlreadyExistsError(resp)) {
      return `Object already exists at ${clean}.`;
    }
    this.assertOk(resp, `CreateGenericAdtObject(${clean})`);
    return resp.body || `Created object at ${clean}.`;
  }

  async checkSyntax(objectUri: string, format: "text" | "json" = "text"): Promise<string> {
    const resp = await this.request(
      "POST",
      `/sap/bc/adt/checkruns?reporters=abapCheckRun`,
      buildCheckRunXml(objectUri),
      { "Content-Type": "application/vnd.sap.adt.checkobjects+xml", Accept: "application/vnd.sap.adt.checkmessages+xml, application/xml" },
    );
    this.assertOk(resp, `CheckSyntax(${objectUri})`);
    const parsed = parseCheckRunMessages(resp.body);
    return format === "json" ? JSON.stringify(parsed) : parsed.summary;
  }

  async activateObjects(objectUris: string[]): Promise<string> {
    const payload = buildActivationXml(objectUris);
    this.logger.traceActivation(objectUris.join("_"), `REQUEST:\n${payload}\n`);
    const resp = await this.request(
      "POST",
      `/sap/bc/adt/activation?method=activate&preauditRequested=true`,
      payload,
      { "Content-Type": "application/xml", Accept: "application/xml" },
    );
    this.logger.traceActivation(objectUris.join("_"), `STATUS=${resp.status}\n${resp.body}\n`);
    this.assertOk(resp, `ActivateObjects(${objectUris.join(", ")})`);
    return resp.body || `Activated ${objectUris.length} object(s).`;
  }

  async activateClassAndVerify(className: string, expectedSource?: string): Promise<string> {
    const uri = `/sap/bc/adt/oo/classes/${encodeURIComponent(className.toLowerCase())}`;
    const result = await this.activateObjects([uri]);
    if (!expectedSource) return result;

    const activeSource = await this.getClass(className, "active");
    let diff = diffActiveVsPut(expectedSource, activeSource);

    if (!diff.identical && this.rfcClient.isAvailable()) {
      this.logger.debug(`[ADT] Active version of ${className} differs after HTTP activation; retrying via RFC`);
      await this.request(
        "POST",
        `/sap/bc/adt/activation?method=activate&preauditRequested=true`,
        buildActivationXml([uri]),
        { "Content-Type": "application/xml", Accept: "application/xml" },
        "rfc",
      );
      const activeAfterRfc = await this.getClass(className, "active");
      diff = diffActiveVsPut(expectedSource, activeAfterRfc);
    }

    if (!diff.identical) {
      return `${result}\n\nWARNING: ACTIVATION DID NOT PROPAGATE for class ${className.toUpperCase()}. Active version (?version=active) still differs from PUT source at line ${diff.firstDivergentLine}.\nExpected: ${diff.expectedLine}\nActive:   ${diff.actualLine}`;
    }
    return `${result}\nVerified: ?version=active matches PUT source.`;
  }

  async deleteObject(objectUri: string, transport?: string): Promise<string> {
    const checkResp = await this.request(
      "POST",
      `/sap/bc/adt/deletion/check`,
      buildDeletionCheckXml(objectUri),
      {
        "Content-Type": "application/vnd.sap.adt.deletion.check.request.v1+xml",
        Accept: "application/vnd.sap.adt.deletion.check.response.v1+xml, application/xml, */*",
      },
    );
    if (checkResp.status >= 400) {
      throw new Error(`Deletion check failed (HTTP ${checkResp.status}): ${checkResp.body.slice(0, 800)}`);
    }
    const delResp = await this.request(
      "POST",
      `/sap/bc/adt/deletion/delete`,
      buildDeletionXml(objectUri, transport),
      {
        "Content-Type": "application/vnd.sap.adt.deletion.request.v1+xml",
        Accept: "application/vnd.sap.adt.deletion.response.v1+xml, application/xml, */*",
      },
    );
    this.assertOk(delResp, `DeleteObject(${objectUri})`);
    return `Deleted ${objectUri}.`;
  }

  async runClass(className: string): Promise<string> {
    const resp = await this.request(
      "POST",
      `/sap/bc/adt/oo/classrun/${encodeURIComponent(className.toUpperCase())}`,
      undefined,
      { Accept: "text/plain" },
    );
    if (resp.status >= 400) {
      const dump = await this.tryFetchLatestShortDump();
      const dumpNote = dump ? `\nLatest ST22 Dump: ${dump.title} (${dump.exceptionClass ?? "unknown"}) ${dump.message ?? ""}` : "";
      throw new Error(`RunClass(${className}) failed (HTTP ${resp.status}): ${resp.body.slice(0, 1000)}${dumpNote}`);
    }
    return resp.body;
  }

  async runEphemeralAbap(tag: string, abapBodyLines: string): Promise<ParsedRunnerOutput> {
    const className = buildEphemeralRunnerName(tag);
    const src = buildClassRunSource(className, abapBodyLines);
    await this.createClass(className, `Ephemeral runner (${tag})`, "$TMP");
    await this.modifyClassSource(className, src);
    await this.activateObjects([`/sap/bc/adt/oo/classes/${className.toLowerCase()}`]);
    const raw = await this.runClass(className);
    const parsed = parseRunnerOutput(raw);

    if (this.config.cleanupEphemeralRunners) {
      try {
        await this.deleteObject(`/sap/bc/adt/oo/classes/${className.toLowerCase()}`);
      } catch (err) {
        this.logger.debug(`[ADT] Runner cleanup skipped for ${className}: ${err instanceof Error ? err.message : String(err)}`);
      }
    }
    return parsed;
  }

  async tryFetchLatestShortDump(): Promise<ShortDumpInfo | null> {
    try {
      const resp = await this.request("GET", `/sap/bc/adt/runtime/dumps`, undefined, { Accept: "application/atom+xml, application/xml" });
      if (resp.status < 200 || resp.status >= 300) return null;
      return parseShortDumpAtom(resp.body);
    } catch (err) {
      this.logger.debug(`[ADT] tryFetchLatestShortDump failed: ${err instanceof Error ? err.message : String(err)}`);
      return null;
    }
  }

  async runAtcCheck(objectUri: string, variant = "DEFAULT"): Promise<string> {
    const body = `<?xml version="1.0" encoding="UTF-8"?>
<atc:run xmlns:atc="http://www.sap.com/adt/atc" maximumVerdicts="100">
  <objectSets xmlns:adtcore="http://www.sap.com/adt/core">
    <objectSet kind="inclusive">
      <adtcore:objectReferences>
        <adtcore:objectReference adtcore:uri="${escapeXml(objectUri)}"/>
      </adtcore:objectReferences>
    </objectSet>
  </objectSets>
</atc:run>`;
    const resp = await this.request(
      "POST",
      `/sap/bc/adt/atc/runs?worklistId=&variant=${encodeURIComponent(variant)}`,
      body,
      { "Content-Type": "application/xml", Accept: "application/xml" },
    );
    this.assertOk(resp, `RunAtcCheck(${objectUri})`);
    return parseAtcFindings(resp.body).summary;
  }

  async runUnitTests(objectUri: string): Promise<string> {
    const body = `<?xml version="1.0" encoding="UTF-8"?>
<aunit:runConfiguration xmlns:aunit="http://www.sap.com/adt/aunit">
  <external>
    <coverage active="false"/>
  </external>
  <options>
    <uriType value="semantic"/>
    <testDeterminationStrategy sameProgram="true" assignedTests="false" appendAssignedTestsPreview="true"/>
    <testRiskLevels harmless="true" dangerous="true" critical="true"/>
    <testDurations short="true" medium="true" long="true"/>
  </options>
  <adtcore:objectSets xmlns:adtcore="http://www.sap.com/adt/core">
    <objectSet kind="inclusive">
      <adtcore:objectReferences>
        <adtcore:objectReference adtcore:uri="${escapeXml(objectUri)}"/>
      </adtcore:objectReferences>
    </objectSet>
  </adtcore:objectSets>
</aunit:runConfiguration>`;
    const resp = await this.request(
      "POST",
      `/sap/bc/adt/abapunit/testruns`,
      body,
      { "Content-Type": "application/vnd.sap.adt.abapunit.testruns.config.v4+xml", Accept: "application/vnd.sap.adt.abapunit.testruns.result.v1+xml, application/xml" },
    );
    this.assertOk(resp, `RunUnitTests(${objectUri})`);
    return parseAbapUnitResults(resp.body).summary;
  }

  /**
   * Closed-loop build & verification:
   * Lock -> PUT -> Activate -> (?version=active diff for classes) -> CheckSyntax -> RunAtcCheck -> RunUnitTests
   */
  async buildAndVerify(params: {
    objectType: "CLAS" | "PROG" | "INCL";
    objectName: string;
    sourceCode: string;
    transport?: string;
    atcVariant?: string;
    runAtc?: boolean;
    runTests?: boolean;
  }): Promise<string> {
    const name = params.objectName.trim().toUpperCase();
    const lower = encodeURIComponent(name.toLowerCase());
    const uri =
      params.objectType === "PROG"
        ? `/sap/bc/adt/programs/programs/${lower}`
        : params.objectType === "INCL"
          ? `/sap/bc/adt/programs/includes/${lower}`
          : `/sap/bc/adt/oo/classes/${lower}`;

    const steps: string[] = [];
    let overall: "PASS" | "WARN" | "FAIL" = "PASS";

    // 1. Lock + PUT
    if (params.objectType === "CLAS") {
      steps.push(`PUT: ${await this.modifyClassSource(name, params.sourceCode, params.transport)}`);
    } else if (params.objectType === "PROG") {
      steps.push(`PUT: ${await this.modifyProgramSource(name, params.sourceCode, params.transport)}`);
    } else {
      steps.push(`PUT: ${await this.modifyInclude(name, params.sourceCode, params.transport)}`);
    }

    // 2. Activate + active version check
    if (params.objectType === "CLAS") {
      const actMsg = await this.activateClassAndVerify(name, params.sourceCode);
      steps.push(`ACTIVATE: ${actMsg.split("\n").slice(-1)[0]}`);
      if (actMsg.includes("WARNING: ACTIVATION DID NOT PROPAGATE")) overall = "WARN";
    } else {
      await this.activateObjects([uri]);
      steps.push(`ACTIVATE: Activated ${uri}`);
    }

    // 3. Syntax check
    const syntax = await this.checkSyntax(uri);
    steps.push(syntax);
    if (syntax.includes("CheckSyntax: FAIL")) overall = "FAIL";
    else if (syntax.includes("CheckSyntax: WARN") && overall === "PASS") overall = "WARN";

    // 4. ATC check (optional, default true)
    if (params.runAtc !== false) {
      try {
        const atc = await this.runAtcCheck(uri, params.atcVariant ?? "DEFAULT");
        steps.push(atc);
        if (atc.includes("ATC: FAIL")) overall = "FAIL";
        else if (atc.includes("ATC: WARN") && overall === "PASS") overall = "WARN";
      } catch (err) {
        steps.push(`ATC: SKIPPED (${err instanceof Error ? err.message : String(err)})`);
      }
    }

    // 5. ABAP Unit tests (optional, default true for classes)
    if (params.runTests !== false) {
      try {
        const tests = await this.runUnitTests(uri);
        steps.push(tests);
        if (tests.includes("ABAP Unit: FAIL")) overall = "FAIL";
      } catch (err) {
        steps.push(`ABAP Unit: SKIPPED (${err instanceof Error ? err.message : String(err)})`);
      }
    }

    return `BuildAndVerify ${name} (${params.objectType}): ${overall}\n\n${steps.join("\n\n")}`;
  }

  async getDependencies(objectName: string, objectType?: string, maxDepth = 2): Promise<string> {
    const root = objectName.trim().toUpperCase();
    const depthLimit = Math.max(1, Math.min(4, maxDepth));
    const visited = new Set<string>();
    const edges: string[] = [];

    const readSourceBestEffort = async (name: string, type?: string): Promise<string | null> => {
      const t = (type ?? "").toUpperCase();
      try {
        if (t.includes("CLAS") || name.startsWith("ZCL_") || name.startsWith("YCL_")) return await this.getClass(name);
        if (t.includes("INTF") || name.startsWith("ZIF_") || name.startsWith("YIF_")) return await this.getInterface(name);
        if (t.includes("PROG") || name.startsWith("ZREP")) return await this.getProgram(name);
        if (t.includes("DDLS") || name.startsWith("ZI_") || name.startsWith("ZC_")) return await this.getCds(name);
        if (t.includes("TABL") || name.startsWith("ZTBL")) return await this.getTableSource(name);
        return await this.getClass(name);
      } catch {
        return null;
      }
    };

    const extractRefs = (source: string, selfName: string): string[] => {
      const found = new Set<string>();
      const re = /\b([ZY][A-Z0-9_]{2,29})\b/gi;
      let m: RegExpExecArray | null;
      while ((m = re.exec(source)) !== null) {
        const tok = m[1].toUpperCase();
        if (tok === selfName || tok === "ZERO" || tok === "ZONE") continue;
        if (tok.includes("_") || /^Z(CL|IF|BP|FM|TAB|STR)/.test(tok) || /\d/.test(tok)) {
          found.add(tok);
        }
        if (found.size >= 25) break;
      }
      return [...found];
    };

    const walk = async (name: string, type: string | undefined, depth: number): Promise<void> => {
      if (visited.has(name) || depth > depthLimit || visited.size >= 40) return;
      visited.add(name);
      const src = await readSourceBestEffort(name, type);
      if (!src) {
        edges.push(`${"  ".repeat(depth - 1)}- ${name} (source unreadable)`);
        return;
      }
      const refs = extractRefs(src, name);
      edges.push(`${"  ".repeat(depth - 1)}- ${name}${refs.length ? ` -> [${refs.join(", ")}]` : ""}`);
      if (depth < depthLimit) {
        for (const r of refs.slice(0, 10)) {
          await walk(r, undefined, depth + 1);
        }
      }
    };

    await walk(root, objectType, 1);
    return `Dependency graph for ${root} (maxDepth=${depthLimit}, visited=${visited.size}):\n${edges.join("\n")}`;
  }

  async listBreakpoints(): Promise<string> {
    const resp = await this.request(
      "GET",
      `/sap/bc/adt/debugger/breakpoints`,
      undefined,
      { Accept: "application/xml" },
    );
    this.assertOk(resp, "ListBreakpoints");
    return parseBreakpoints(resp.body).summary;
  }

  async setBreakpoint(objectUri: string, line: number, condition?: string): Promise<string> {
    const safeLine = Math.max(1, Math.floor(line));
    const condAttr = condition?.trim() ? ` condition="${escapeXml(condition.trim())}"` : "";
    const targetUri = objectUri.includes("#start=") ? objectUri : `${objectUri}#start=${safeLine}`;
    const body = `<?xml version="1.0" encoding="UTF-8"?>
<dbg:breakpoints xmlns:dbg="http://www.sap.com/adt/debugger">
  <dbg:breakpoint kind="line" clientId="abapkit-${Date.now()}" uri="${escapeXml(targetUri)}"${condAttr}/>
</dbg:breakpoints>`;
    const resp = await this.request(
      "POST",
      `/sap/bc/adt/debugger/breakpoints`,
      body,
      { "Content-Type": "application/xml", Accept: "application/xml" },
    );
    this.assertOk(resp, `SetBreakpoint(${targetUri})`);
    return parseBreakpoints(resp.body).summary;
  }

  async deleteBreakpoint(breakpointId: string): Promise<string> {
    const id = breakpointId.trim();
    if (!id) throw new Error("deleteBreakpoint requires a non-empty breakpoint_id.");
    const resp = await this.request(
      "DELETE",
      `/sap/bc/adt/debugger/breakpoints/${encodeURIComponent(id)}`,
      undefined,
      { Accept: "application/xml, */*" },
    );
    this.assertOk(resp, `DeleteBreakpoint(${id})`);
    return `Deleted breakpoint ${id}.`;
  }

  async getCallStack(): Promise<string> {
    const resp = await this.request(
      "GET",
      `/sap/bc/adt/debugger/stack`,
      undefined,
      { Accept: "application/xml", "X-sap-adt-sessiontype": "stateful" },
    );
    this.assertOk(resp, "GetCallStack");
    return parseCallStack(resp.body);
  }

  async inspectVariables(variableIds: string[] = []): Promise<string> {
    const ids = variableIds.map((v) => v.trim()).filter(Boolean);
    const body = `<?xml version="1.0" encoding="UTF-8"?>
<dbg:variables xmlns:dbg="http://www.sap.com/adt/debugger">
  ${ids.map((id) => `<dbg:variable id="${escapeXml(id)}"/>`).join("\n  ")}
</dbg:variables>`;
    const resp = await this.request(
      "POST",
      `/sap/bc/adt/debugger/variables`,
      body,
      { "Content-Type": "application/xml", Accept: "application/xml", "X-sap-adt-sessiontype": "stateful" },
    );
    this.assertOk(resp, "InspectVariables");
    return parseVariables(resp.body);
  }

  async getDebugSession(): Promise<string> {
    const resp = await this.request(
      "GET",
      `/sap/bc/adt/debugger/listeners`,
      undefined,
      { Accept: "application/xml, */*", "X-sap-adt-sessiontype": "stateful" },
    );
    this.assertOk(resp, "GetDebugSession");
    const trimmed = resp.body.trim();
    if (!trimmed) return "No active ADT debugger listeners.";
    const listeners = [...trimmed.matchAll(/<[^>]*listener\b([^>]*?)\/?\s*>/gi)];
    if (listeners.length === 0) return `Debug listeners:\n${trimmed.slice(0, 2000)}`;
    return listeners
      .map((l, i) => `#${i + 1} ${l[1].replace(/\s+/g, " ").trim()}`)
      .join("\n");
  }

  async stepDebugger(action: "stepInto" | "stepOver" | "stepReturn" | "continue" | "terminate"): Promise<string> {
    const valid = new Set(["stepInto", "stepOver", "stepReturn", "continue", "terminate"]);
    if (!valid.has(action)) {
      throw new Error(`Invalid debugger action "${action}". Expected stepInto, stepOver, stepReturn, continue, or terminate.`);
    }
    const resp = await this.request(
      "POST",
      `/sap/bc/adt/debugger?method=${encodeURIComponent(action)}`,
      undefined,
      { Accept: "application/xml, */*", "X-sap-adt-sessiontype": "stateful" },
    );
    this.assertOk(resp, `StepDebugger(${action})`);
    return `Debugger action '${action}' executed.\n${parseCallStack(resp.body)}`;
  }

  async getDumpFullDetail(index = 1): Promise<string> {
    const feedResp = await this.request(
      "GET",
      `/sap/bc/adt/runtime/dumps`,
      undefined,
      { Accept: "application/atom+xml, application/xml" },
    );
    this.assertOk(feedResp, "GetDumpFullDetail");
    const entries = [...feedResp.body.matchAll(/<atom:entry[\s\S]*?<\/atom:entry>/gi)];
    if (entries.length === 0) return "No recent ST22 short dumps found.";
    const idx = Math.max(0, Math.min(entries.length - 1, Math.floor(index) - 1));
    const entry = entries[idx][0];
    const parsed = parseShortDumpAtom(entry);
    const linkMatch =
      entry.match(/<atom:link[^>]*rel="alternate"[^>]*href="([^"]+)"/i) ??
      entry.match(/<atom:link[^>]*href="(\/sap\/bc\/adt\/runtime\/dumps\/[^"]+)"/i);
    const lines = [
      `ST22 Dump #${idx + 1}: ${parsed?.title ?? "Dump"}`,
      `- Exception: ${parsed?.exceptionClass ?? "unknown"}`,
      `- Summary: ${parsed?.message ?? "(none)"}`,
    ];
    if (linkMatch) {
      const detailUrl = linkMatch[1].replace(/&amp;/g, "&");
      try {
        const detailResp = await this.request("GET", detailUrl, undefined, {
          Accept: "text/plain, text/html, application/xml, */*",
        });
        if (detailResp.status >= 200 && detailResp.status < 300) {
          const textOnly = detailResp.body
            .replace(/<style[\s\S]*?<\/style>/gi, " ")
            .replace(/<script[\s\S]*?<\/script>/gi, " ")
            .replace(/<[^>]+>/g, " ")
            .replace(/&lt;/g, "<")
            .replace(/&gt;/g, ">")
            .replace(/&amp;/g, "&")
            .replace(/\s+/g, " ")
            .trim();
          lines.push(`- Detail URL: ${detailUrl}`);
          lines.push(`\n${textOnly.slice(0, 6000)}`);
        } else {
          lines.push(`- Detail fetch HTTP ${detailResp.status} (${detailUrl})`);
        }
      } catch (err) {
        lines.push(`- Detail fetch error: ${err instanceof Error ? err.message : String(err)}`);
      }
    }
    return lines.join("\n");
  }

  async analyzeRuntimeError(objectName?: string): Promise<string> {
    const sections: string[] = ["=== ABAP Runtime Error Diagnostic ==="];
    try {
      sections.push("\n[ST22 Latest Dump]\n" + (await this.getDumpFullDetail(1)));
    } catch (err) {
      sections.push("\n[ST22 Latest Dump] unavailable: " + (err instanceof Error ? err.message : String(err)));
    }
    try {
      sections.push("\n[Active Breakpoints]\n" + (await this.listBreakpoints()));
    } catch (err) {
      sections.push("\n[Active Breakpoints] unavailable: " + (err instanceof Error ? err.message : String(err)));
    }
    if (objectName && objectName.trim()) {
      const name = objectName.trim().toUpperCase();
      try {
        const uri = name.startsWith("ZCL_") || name.startsWith("CL_")
          ? `/sap/bc/adt/oo/classes/${encodeURIComponent(name.toLowerCase())}`
          : name.startsWith("ZIF_") || name.startsWith("IF_")
            ? `/sap/bc/adt/oo/interfaces/${encodeURIComponent(name.toLowerCase())}`
            : `/sap/bc/adt/programs/programs/${encodeURIComponent(name.toLowerCase())}`;
        sections.push("\n[CheckSyntax " + name + "]\n" + (await this.checkSyntax(uri)));
      } catch (err) {
        sections.push("\n[CheckSyntax " + name + "] unavailable: " + (err instanceof Error ? err.message : String(err)));
      }
    }
    return sections.join("\n");
  }

  async getDumpDetail(maxDumps = 5): Promise<string> {
    const resp = await this.request(
      "GET",
      `/sap/bc/adt/runtime/dumps`,
      undefined,
      { Accept: "application/atom+xml, application/xml" },
    );
    this.assertOk(resp, "GetDumpDetail");
    const entries = [...resp.body.matchAll(/<atom:entry[\s\S]*?<\/atom:entry>/gi)].slice(0, maxDumps);
    if (entries.length === 0) return "No recent ST22 short dumps found.";
    return entries.map((e, i) => {
      const parsed = parseShortDumpAtom(e[0]);
      return `#${i + 1}: ${parsed?.title ?? "Dump"} | ${parsed?.exceptionClass ?? "unknown"} | ${parsed?.message ?? ""}`;
    }).join("\n");
  }

  // --- ADT Editor Intelligence, Text Elements, Message Classes, Lifecycle ---

  async getNavigationTarget(sourceUrl: string, source: string, line: number, column: number): Promise<string> {
    const uri = `/sap/bc/adt/navigation/target?uri=${encodeURIComponent(`${sourceUrl}#start=${Math.max(1, line)},${Math.max(0, column)}`)}`;
    const resp = await this.request("POST", uri, source, {
      "Content-Type": "text/plain; charset=utf-8",
      Accept: "application/vnd.sap.adt.objectreference.v1+xml, application/xml, */*",
    });
    this.assertOk(resp, `GetNavigationTarget(${sourceUrl}:${line}:${column})`);
    return resp.body;
  }

  async getElementInfo(sourceUrl: string, source: string, line: number, column: number): Promise<string> {
    const uri = `/sap/bc/adt/repository/informationsystem/elementinfo?uri=${encodeURIComponent(`${sourceUrl}#start=${Math.max(1, line)},${Math.max(0, column)}`)}`;
    const resp = await this.request("POST", uri, source, {
      "Content-Type": "text/plain; charset=utf-8",
      Accept: "application/vnd.sap.adt.elementinfo+xml, application/xml, text/html, */*",
    });
    this.assertOk(resp, `GetElementInfo(${sourceUrl}:${line}:${column})`);
    return resp.body;
  }

  async getCodeCompletion(sourceUrl: string, source: string, line: number, column: number): Promise<string> {
    const uri = `/sap/bc/adt/abapsource/codecompletion/proposal?uri=${encodeURIComponent(`${sourceUrl}#start=${Math.max(1, line)},${Math.max(0, column)}`)}&signalCompleteness=true`;
    const resp = await this.request("POST", uri, source, {
      "Content-Type": "text/plain; charset=utf-8",
      Accept: "application/xml, application/vnd.sap.adt.abapsource.codecompletion+xml, */*",
    });
    this.assertOk(resp, `GetCodeCompletion(${sourceUrl}:${line}:${column})`);
    return resp.body;
  }

  async formatSource(source: string): Promise<string> {
    const resp = await this.request(
      "POST",
      `/sap/bc/adt/abapsource/prettyprinter/formatting`,
      source,
      { "Content-Type": "text/plain; charset=utf-8", Accept: "text/plain, */*" },
    );
    this.assertOk(resp, "FormatSource");
    return resp.body;
  }

  async getTextElements(objectType: "CLAS" | "PROG", name: string): Promise<string> {
    const slug = encodeURIComponent(name.toLowerCase());
    const base = objectType === "CLAS"
      ? `/sap/bc/adt/oo/classes/${slug}/textelements`
      : `/sap/bc/adt/programs/programs/${slug}/textelements`;
    const resp = await this.request("GET", base, undefined, {
      Accept: "application/vnd.sap.adt.textelements.v1+xml, application/xml, text/plain, */*",
    });
    this.assertOk(resp, `GetTextElements(${objectType}:${name})`);
    return resp.body;
  }

  async modifyTextElements(objectType: "CLAS" | "PROG", name: string, body: string, transport?: string): Promise<string> {
    const slug = encodeURIComponent(name.toLowerCase());
    const base = objectType === "CLAS"
      ? `/sap/bc/adt/oo/classes/${slug}`
      : `/sap/bc/adt/programs/programs/${slug}`;
    await this.putSourceWithLock(base, `${base}/textelements`, body, "application/vnd.sap.adt.textelements.v1+xml", transport);
    return `Updated text elements for ${objectType} ${name.toUpperCase()}.`;
  }

  async getMessageClass(name: string): Promise<string> {
    const uri = `/sap/bc/adt/messageclass/${encodeURIComponent(name.toLowerCase())}`;
    const resp = await this.request("GET", uri, undefined, {
      Accept: "application/vnd.sap.adt.mc.messageclass+xml, application/xml, */*",
    });
    this.assertOk(resp, `GetMessageClass(${name})`);
    return resp.body;
  }

  async createMessageClass(name: string, description: string, pkg: string, transport?: string): Promise<string> {
    const upper = name.trim().toUpperCase();
    const uri = `/sap/bc/adt/messageclass${transport ? `?corrNr=${encodeURIComponent(transport)}` : ""}`;
    const body = `<?xml version="1.0" encoding="UTF-8"?>` +
      `<mc:messageClass xmlns:mc="http://www.sap.com/adt/MessageClass" xmlns:adtcore="http://www.sap.com/adt/core" ` +
      `adtcore:name="${upper}" adtcore:type="MSAG/N" adtcore:description="${description.replace(/"/g, "&quot;")}" ` +
      `adtcore:responsible="${this.config.user.toUpperCase()}">` +
      `<adtcore:packageRef adtcore:name="${pkg.trim().toUpperCase()}"/></mc:messageClass>`;
    const resp = await this.request("POST", uri, body, {
      "Content-Type": "application/vnd.sap.adt.mc.messageclass+xml",
      Accept: "application/vnd.sap.adt.mc.messageclass+xml, application/xml, */*",
    });
    if (!ADTClient.isAlreadyExistsError(resp)) {
      this.assertOk(resp, `CreateMessageClass(${name})`);
    }
    return `Created Message Class ${upper} in ${pkg.toUpperCase()}.`;
  }

  async modifyMessageClass(name: string, body: string, transport?: string): Promise<string> {
    const base = `/sap/bc/adt/messageclass/${encodeURIComponent(name.toLowerCase())}`;
    await this.putSourceWithLock(base, base, body, "application/vnd.sap.adt.mc.messageclass+xml", transport);
    return `Updated Message Class ${name.toUpperCase()}.`;
  }

  async getAbapHelp(keyword: string): Promise<string> {
    const q = encodeURIComponent(keyword.trim().toLowerCase());
    const resp = await this.request("GET", `/sap/bc/adt/docu/abap/langu?object=${q}&format=html`, undefined, {
      Accept: "text/html, text/plain, application/xml, */*",
    });
    this.assertOk(resp, `GetAbapHelp(${keyword})`);
    return resp.body;
  }

  async getInactiveObjects(): Promise<string> {
    const resp = await this.request("GET", `/sap/bc/adt/activation/inactiveobjects`, undefined, {
      Accept: "application/vnd.sap.adt.inactivectsobjects.v1+xml, application/xml, */*",
    });
    this.assertOk(resp, "GetInactiveObjects");
    return resp.body;
  }

  async getObjectRevisions(objectUri: string): Promise<string> {
    const clean = objectUri.replace(/\/+$/, "");
    const resp = await this.request("GET", `${clean}/versions`, undefined, {
      Accept: "application/atom+xml, application/xml, */*",
    });
    this.assertOk(resp, `GetObjectRevisions(${objectUri})`);
    return resp.body;
  }

  async getActiveSource(objectUri: string): Promise<string> {
    const clean = objectUri.replace(/\/+$/, "").replace(/\/source\/main$/i, "");
    const resp = await this.request("GET", `${clean}/source/main?version=active`, undefined, {
      Accept: "text/plain, */*",
    });
    this.assertOk(resp, `GetActiveSource(${objectUri})`);
    return resp.body;
  }

  // --- Runtime diagnostics, navigation, enhancements, name check, session (read-only) ---

  async listRuntimeDumps(params: { user?: string; top?: number; to?: string } = {}): Promise<{
    entries: RuntimeFeedEntry[];
    nextTo: string | null;
  }> {
    const parts: string[] = [];
    if (params.user) parts.push(`$query=${encodeURIComponent(`and( equals( user, ${params.user} ) )`)}`);
    if (params.top) parts.push(`$top=${params.top}`);
    if (params.to) parts.push(`to=${params.to}`);
    const path = `/sap/bc/adt/runtime/dumps${parts.length ? `?${parts.join("&")}` : ""}`;
    const resp = await this.request("GET", path, undefined, { Accept: "application/atom+xml;type=feed" });
    this.assertOk(resp, "ListRuntimeDumps");
    return parseRuntimeFeed(resp.body);
  }

  async getRuntimeDumpById(dumpId: string): Promise<string> {
    const resp = await this.request("GET", `/sap/bc/adt/runtime/dump/${encodeURIComponent(dumpId)}`, undefined, {
      Accept: "text/html, text/plain, application/xml, */*",
    });
    this.assertOk(resp, `GetRuntimeDumpById(${dumpId})`);
    return htmlToPlainText(resp.body).slice(0, 20000);
  }

  async listRuntimeSystemMessages(): Promise<RuntimeFeedEntry[]> {
    const resp = await this.request("GET", "/sap/bc/adt/runtime/systemmessages", undefined, {
      Accept: "application/atom+xml;type=feed",
    });
    this.assertOk(resp, "ListRuntimeSystemMessages");
    return parseRuntimeFeed(resp.body).entries;
  }

  /** Direct children of a repository node (DEVC/K = package): subpackages and objects. */
  async getNodeChildren(parentType: string, parentName: string): Promise<PackageNode[]> {
    const path =
      `/sap/bc/adt/repository/nodestructure?parent_type=${encodeURIComponent(parentType)}` +
      `&parent_name=${encodeURIComponent(parentName)}&withShortDescriptions=true`;
    const resp = await this.request("POST", path, "", { Accept: "application/xml, */*", "Content-Type": "application/xml" });
    this.assertOk(resp, `GetPackageContents(${parentName})`);
    return parseNodeStructure(resp.body);
  }

  async getObjectStructure(objectUri: string): Promise<ObjectStructureNode[]> {
    const clean = objectUri.replace(/\/+$/, "");
    const resp = await this.request("GET", `${clean}/objectstructure`, undefined, { Accept: "application/xml, */*" });
    this.assertOk(resp, `GetObjectStructure(${objectUri})`);
    return parseObjectStructure(resp.body);
  }

  /** Object search filtered by ADT object type (e.g. CLAS/OC, PROG/P); the query is a name pattern. */
  async listObjectsByType(objectType: string, query: string, maxResults: number): Promise<Array<{ name: string; type: string; uri: string; packageName?: string; description?: string }>> {
    const uri =
      `/sap/bc/adt/repository/informationsystem/search?operation=quickSearch` +
      `&query=${encodeURIComponent(query)}&objectType=${encodeURIComponent(objectType)}&maxResults=${maxResults}`;
    const resp = await this.request("GET", uri, undefined, { Accept: "application/xml, */*" });
    this.assertOk(resp, `ListObjectsByType(${objectType})`);
    return parseObjectReferences(resp.body);
  }

  /** Reads one historical source version from the content link of GetObjectRevisions. */
  async getObjectVersionSource(versionUri: string): Promise<string> {
    const resp = await this.request("GET", versionUri, undefined, { Accept: "text/plain, */*" });
    this.assertOk(resp, `GetObjectVersionSource(${versionUri})`);
    return resp.body;
  }

  async getEnhancementSpot(spotName: string): Promise<string> {
    const resp = await this.request("GET", `/sap/bc/adt/enhancements/enhsxsb/${encodeURIComponent(spotName)}`, undefined, {
      Accept: "application/vnd.sap.adt.enhancements.v1+xml, application/xml, */*",
    });
    this.assertOk(resp, `GetEnhancementSpot(${spotName})`);
    return resp.body;
  }

  async getEnhancementImplementation(spotName: string, implName: string): Promise<string> {
    const resp = await this.request(
      "GET",
      `/sap/bc/adt/enhancements/${encodeURIComponent(spotName)}/${encodeURIComponent(implName)}/source/main`,
      undefined,
      { Accept: "text/plain, application/xml, */*" },
    );
    this.assertOk(resp, `GetEnhancementImplementation(${spotName}/${implName})`);
    return resp.body;
  }

  /** ADT name check before creation. Returns validity plus the checklist messages. */
  async validateObjectName(params: {
    objectType: "CLAS" | "INTF" | "PROG";
    name: string;
    packageName?: string;
    description?: string;
  }): Promise<{ valid: boolean; messages: Array<{ type: string; text: string }>; httpStatus: number }> {
    const q = new URLSearchParams({ objname: params.name.toUpperCase() });
    if (params.packageName) q.set("packagename", params.packageName.toUpperCase());
    if (params.description) q.set("description", params.description);
    const base = params.objectType === "PROG" ? "/sap/bc/adt/programs/validation" : "/sap/bc/adt/oo/validation/objectname";
    if (params.objectType !== "PROG") q.set("objtype", params.objectType === "INTF" ? "INTF/OI" : "CLAS/OC");
    const resp = await this.request("GET", `${base}?${q.toString()}`, undefined, {
      Accept: "application/xml, application/vnd.sap.adt.checklist+xml, */*",
    });
    const parsed = parseNameCheckMessages(resp.body);
    if (resp.status >= 200 && resp.status < 300) return { ...parsed, httpStatus: resp.status };
    if (parsed.messages.length === 0) {
      return { valid: false, messages: [{ type: "E", text: `HTTP ${resp.status}: ${resp.body.slice(0, 300)}` }], httpStatus: resp.status };
    }
    return { ...parsed, valid: false, httpStatus: resp.status };
  }

  /** Current session context. Never returns the password. Probes the discovery endpoint once. */
  async getSessionInfo(): Promise<string> {
    const lines = [
      `User: ${this.config.user}`,
      `Client: ${this.config.client}`,
      `Language: ${this.config.language}`,
      `Auth mode: ${this.config.authMode}`,
      `Host: ${hostOf(this.config.url)}`,
    ];
    const transport = this.getTransportStatus();
    lines.push(`Transport: ${transport.mode}${transport.rfcConnected ? " (RFC connected)" : ""}`);
    try {
      const resp = await this.request("GET", "/sap/bc/adt/discovery", undefined, { Accept: "application/xml, */*" });
      lines.push(`Session probe (/sap/bc/adt/discovery): HTTP ${resp.status}`);
    } catch (err) {
      lines.push(`Session probe failed: ${err instanceof Error ? err.message : String(err)}`);
    }
    return lines.join("\n");
  }

  async cleanup(): Promise<void> {
    await this.releaseAllLocks();
    await this.rfcClient.close();
    this.httpClient.close();
  }
}
