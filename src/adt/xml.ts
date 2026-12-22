export function escapeXml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

export function extractTag(xml: string, tagName: string): string | undefined {
  const re = new RegExp(`<(?:[a-zA-Z0-9_-]+:)?${tagName}(?:\\s[^>]*)?>([\\s\\S]*?)</(?:[a-zA-Z0-9_-]+:)?${tagName}>`, "i");
  return xml.match(re)?.[1]?.trim();
}

export function extractAttr(tag: string, attrName: string): string | undefined {
  const re = new RegExp(`${attrName}="([^"]*)"`, "i");
  return tag.match(re)?.[1];
}

export function parseObjectReferences(xml: string): Array<{ name: string; type: string; uri: string; packageName?: string; description?: string }> {
  const out: Array<{ name: string; type: string; uri: string; packageName?: string; description?: string }> = [];
  const re = /<adtcore:objectReference\b([^>]*?)\/?\s*>/gi;
  let m: RegExpExecArray | null;
  while ((m = re.exec(xml)) !== null) {
    const attrs = m[1];
    const name = extractAttr(attrs, "adtcore:name") ?? "";
    const type = extractAttr(attrs, "adtcore:type") ?? "";
    const uri = extractAttr(attrs, "adtcore:uri") ?? "";
    if (!name && !uri) continue;
    out.push({
      name,
      type,
      uri,
      packageName: extractAttr(attrs, "adtcore:packageName"),
      description: extractAttr(attrs, "adtcore:description"),
    });
  }
  return out;
}

export function buildCreateClassXml(name: string, description: string, pkg: string, user: string): string {
  const n = escapeXml(name.toUpperCase());
  const d = escapeXml(description);
  const p = escapeXml(pkg.toUpperCase());
  const u = escapeXml(user.toUpperCase());
  return `<?xml version="1.0" encoding="UTF-8"?>
<class:abapClass xmlns:class="http://www.sap.com/adt/oo/classes" xmlns:adtcore="http://www.sap.com/adt/core"
  adtcore:description="${d}" adtcore:name="${n}" adtcore:type="CLAS/OC" adtcore:masterLanguage="EN" adtcore:responsible="${u}">
  <adtcore:packageRef adtcore:name="${p}"/>
</class:abapClass>`;
}

export function buildCreateProgramXml(name: string, description: string, pkg: string, user: string): string {
  const n = escapeXml(name.toUpperCase());
  const d = escapeXml(description);
  const p = escapeXml(pkg.toUpperCase());
  const u = escapeXml(user.toUpperCase());
  return `<?xml version="1.0" encoding="UTF-8"?>
<program:abapProgram xmlns:program="http://www.sap.com/adt/programs/programs" xmlns:adtcore="http://www.sap.com/adt/core"
  adtcore:description="${d}" adtcore:name="${n}" adtcore:type="PROG/P" adtcore:masterLanguage="EN" adtcore:responsible="${u}">
  <adtcore:packageRef adtcore:name="${p}"/>
</program:abapProgram>`;
}

export function buildCreateIncludeXml(name: string, description: string, pkg: string, user: string): string {
  const n = escapeXml(name.toUpperCase());
  const d = escapeXml(description);
  const p = escapeXml(pkg.toUpperCase());
  const u = escapeXml(user.toUpperCase());
  return `<?xml version="1.0" encoding="UTF-8"?>
<include:abapInclude xmlns:include="http://www.sap.com/adt/programs/includes" xmlns:adtcore="http://www.sap.com/adt/core"
  adtcore:description="${d}" adtcore:name="${n}" adtcore:type="PROG/I" adtcore:masterLanguage="EN" adtcore:responsible="${u}">
  <adtcore:packageRef adtcore:name="${p}"/>
</include:abapInclude>`;
}

export function buildCreateFunctionGroupXml(name: string, description: string, pkg: string, user: string): string {
  const n = escapeXml(name.toUpperCase());
  const d = escapeXml(description);
  const p = escapeXml(pkg.toUpperCase());
  const u = escapeXml(user.toUpperCase());
  return `<?xml version="1.0" encoding="UTF-8"?>
<group:abapFunctionGroup xmlns:group="http://www.sap.com/adt/functions/groups" xmlns:adtcore="http://www.sap.com/adt/core"
  adtcore:description="${d}" adtcore:name="${n}" adtcore:type="FUGR/F" adtcore:masterLanguage="EN" adtcore:responsible="${u}">
  <adtcore:packageRef adtcore:name="${p}"/>
</group:abapFunctionGroup>`;
}

export function buildCreateFunctionModuleXml(name: string, groupName: string, description: string): string {
  const n = escapeXml(name.toUpperCase());
  const g = escapeXml(groupName.toUpperCase());
  const d = escapeXml(description);
  return `<?xml version="1.0" encoding="UTF-8"?>
<fmodule:abapFunctionModule xmlns:fmodule="http://www.sap.com/adt/functions/fmodules" xmlns:adtcore="http://www.sap.com/adt/core"
  adtcore:description="${d}" adtcore:name="${n}" adtcore:type="FUGR/FF">
  <adtcore:containerRef adtcore:name="${g}" adtcore:type="FUGR/F" adtcore:uri="/sap/bc/adt/functions/groups/${g.toLowerCase()}"/>
</fmodule:abapFunctionModule>`;
}

export function buildCreateDdlSourceXml(name: string, description: string, pkg: string, user: string): string {
  const n = escapeXml(name.toUpperCase());
  const d = escapeXml(description);
  const p = escapeXml(pkg.toUpperCase());
  const u = escapeXml(user.toUpperCase());
  return `<?xml version="1.0" encoding="UTF-8"?>
<ddl:ddlSource xmlns:ddl="http://www.sap.com/adt/ddic/ddlsources" xmlns:adtcore="http://www.sap.com/adt/core"
  adtcore:description="${d}" adtcore:name="${n}" adtcore:type="DDLS/DF" adtcore:masterLanguage="EN" adtcore:responsible="${u}">
  <adtcore:packageRef adtcore:name="${p}"/>
</ddl:ddlSource>`;
}

export function buildCreateTableXml(name: string, description: string, pkg: string, user: string): string {
  const n = escapeXml(name.toUpperCase());
  const d = escapeXml(description);
  const p = escapeXml(pkg.toUpperCase());
  const u = escapeXml(user.toUpperCase());
  return `<?xml version="1.0" encoding="UTF-8"?>
<blue:blueSource xmlns:blue="http://www.sap.com/wbobj/blue" xmlns:adtcore="http://www.sap.com/adt/core"
  adtcore:description="${d}" adtcore:name="${n}" adtcore:type="TABL/DT" adtcore:masterLanguage="EN" adtcore:responsible="${u}">
  <adtcore:packageRef adtcore:name="${p}"/>
</blue:blueSource>`;
}

export function buildCreateBehaviorDefinitionXml(name: string, description: string, pkg: string, user: string): string {
  const n = escapeXml(name.toUpperCase());
  const d = escapeXml(description);
  const p = escapeXml(pkg.toUpperCase());
  const u = escapeXml(user.toUpperCase());
  return `<?xml version="1.0" encoding="UTF-8"?>
<blue:blueSource xmlns:blue="http://www.sap.com/wbobj/blue" xmlns:adtcore="http://www.sap.com/adt/core"
  adtcore:description="${d}" adtcore:name="${n}" adtcore:type="BDEF/BDO" adtcore:masterLanguage="EN" adtcore:responsible="${u}">
  <adtcore:packageRef adtcore:name="${p}"/>
</blue:blueSource>`;
}

export function buildCreateMetadataExtensionXml(name: string, description: string, pkg: string, user: string): string {
  const n = escapeXml(name.toUpperCase());
  const d = escapeXml(description);
  const p = escapeXml(pkg.toUpperCase());
  const u = escapeXml(user.toUpperCase());
  return `<?xml version="1.0" encoding="UTF-8"?>
<ddlxs:metadataExtension xmlns:ddlxs="http://www.sap.com/adt/ddic/ddlx/sources" xmlns:adtcore="http://www.sap.com/adt/core"
  adtcore:description="${d}" adtcore:name="${n}" adtcore:type="DDLX/EX" adtcore:masterLanguage="EN" adtcore:responsible="${u}">
  <adtcore:packageRef adtcore:name="${p}"/>
</ddlxs:metadataExtension>`;
}

export function buildCreateDclXml(name: string, description: string, pkg: string, user: string): string {
  const n = escapeXml(name.toUpperCase());
  const d = escapeXml(description);
  const p = escapeXml(pkg.toUpperCase());
  const u = escapeXml(user.toUpperCase());
  return `<?xml version="1.0" encoding="UTF-8"?>
<dcl:dclSource xmlns:dcl="http://www.sap.com/adt/acm/dcl/sources" xmlns:adtcore="http://www.sap.com/adt/core"
  adtcore:description="${d}" adtcore:name="${n}" adtcore:type="DCLS/DL" adtcore:masterLanguage="EN" adtcore:responsible="${u}">
  <adtcore:packageRef adtcore:name="${p}"/>
</dcl:dclSource>`;
}

export function buildCreateServiceDefinitionXml(name: string, description: string, pkg: string, user: string): string {
  const n = escapeXml(name.toUpperCase());
  const d = escapeXml(description);
  const p = escapeXml(pkg.toUpperCase());
  const u = escapeXml(user.toUpperCase());
  return `<?xml version="1.0" encoding="UTF-8"?>
<srvd:srvdSource xmlns:srvd="http://www.sap.com/adt/ddic/srvdsources" xmlns:adtcore="http://www.sap.com/adt/core"
  adtcore:description="${d}" adtcore:name="${n}" adtcore:type="SRVD/SRV" adtcore:masterLanguage="EN" adtcore:responsible="${u}" srvd:srvdSourceType="S">
  <adtcore:packageRef adtcore:name="${p}"/>
</srvd:srvdSource>`;
}

export function buildCreateServiceBindingXml(
  name: string,
  description: string,
  pkg: string,
  serviceDefinition: string,
  bindingType = "ODATA",
  version = "V4",
): string {
  const n = escapeXml(name.toUpperCase());
  const d = escapeXml(description);
  const p = escapeXml(pkg.toUpperCase());
  const sd = escapeXml(serviceDefinition.toUpperCase());
  const sdUri = `/sap/bc/adt/ddic/srvd/sources/${encodeURIComponent(serviceDefinition.toLowerCase())}`;
  const isV2 = bindingType.toUpperCase().includes("V2") || version.toUpperCase() === "V2";
  const ver = isV2 ? "V2" : "V4";
  const isWebApi = /WEB[_\s-]?API|\bAPI\b/i.test(bindingType);
  const category = isWebApi ? "1" : "0";
  return `<?xml version="1.0" encoding="UTF-8"?>
<srvb:serviceBinding xmlns:srvb="http://www.sap.com/adt/ddic/ServiceBindings" xmlns:adtcore="http://www.sap.com/adt/core"
  adtcore:description="${d}" adtcore:name="${n}" adtcore:type="SRVB/SVB" adtcore:masterLanguage="EN">
  <adtcore:packageRef adtcore:name="${p}"/>
  <srvb:services srvb:name="${n}">
    <srvb:content srvb:version="0001">
      <srvb:serviceDefinition adtcore:uri="${sdUri}" adtcore:type="SRVD/SRV" adtcore:name="${sd}"/>
    </srvb:content>
  </srvb:services>
  <srvb:binding srvb:type="ODATA" srvb:version="${ver}" srvb:category="${category}">
    <srvb:implementation adtcore:name="${n}"/>
  </srvb:binding>
</srvb:serviceBinding>`;
}

export function buildCreateDomainXml(name: string, description: string, pkg: string): string {
  return `<?xml version="1.0" encoding="UTF-8"?>
<doma:domain xmlns:doma="http://www.sap.com/dictionary/domain" xmlns:adtcore="http://www.sap.com/adt/core"
  adtcore:description="${escapeXml(description)}" adtcore:name="${escapeXml(name.toUpperCase())}" adtcore:type="DOMA/DD">
  <adtcore:packageRef adtcore:name="${escapeXml(pkg.toUpperCase())}"/>
</doma:domain>`;
}

export function buildCreateDataElementXml(name: string, description: string, pkg: string): string {
  return `<?xml version="1.0" encoding="UTF-8"?>
<dtel:dataElement xmlns:dtel="http://www.sap.com/adt/ddic/dataelements" xmlns:adtcore="http://www.sap.com/adt/core"
  adtcore:description="${escapeXml(description)}" adtcore:name="${escapeXml(name.toUpperCase())}" adtcore:type="DTEL/DE">
  <adtcore:packageRef adtcore:name="${escapeXml(pkg.toUpperCase())}"/>
</dtel:dataElement>`;
}

export function buildCreateStructureXml(name: string, description: string, pkg: string): string {
  return `<?xml version="1.0" encoding="UTF-8"?>
<blue:blueSource xmlns:blue="http://www.sap.com/wbobj/blue" xmlns:adtcore="http://www.sap.com/adt/core"
  adtcore:description="${escapeXml(description)}" adtcore:name="${escapeXml(name.toUpperCase())}" adtcore:type="TABL/DS">
  <adtcore:packageRef adtcore:name="${escapeXml(pkg.toUpperCase())}"/>
</blue:blueSource>`;
}

export function buildCreateTableTypeXml(name: string, description: string, pkg: string): string {
  return `<?xml version="1.0" encoding="UTF-8"?>
<ttyp:tableType xmlns:ttyp="http://www.sap.com/dictionary/tabletype" xmlns:adtcore="http://www.sap.com/adt/core"
  adtcore:description="${escapeXml(description)}" adtcore:name="${escapeXml(name.toUpperCase())}" adtcore:type="TTYP/DA">
  <adtcore:packageRef adtcore:name="${escapeXml(pkg.toUpperCase())}"/>
</ttyp:tableType>`;
}

export function buildCheckRunXml(objectUri: string): string {
  return `<?xml version="1.0" encoding="UTF-8"?>
<chkrun:checkObjectList xmlns:chkrun="http://www.sap.com/adt/checkrun" xmlns:adtcore="http://www.sap.com/adt/core">
  <chkrun:checkObject adtcore:uri="${escapeXml(objectUri)}" chkrun:version="active"/>
</chkrun:checkObjectList>`;
}

export function buildActivationXml(objectUris: string[]): string {
  const refs = objectUris
    .map((uri) => `  <adtcore:objectReference adtcore:uri="${escapeXml(uri)}"/>`)
    .join("\n");
  return `<?xml version="1.0" encoding="UTF-8"?>
<adtcore:objectReferences xmlns:adtcore="http://www.sap.com/adt/core">
${refs}
</adtcore:objectReferences>`;
}

export function buildDeletionCheckXml(objectUri: string): string {
  return `<?xml version="1.0" encoding="UTF-8"?>
<del:checkRequest xmlns:del="http://www.sap.com/adt/deletion" xmlns:adtcore="http://www.sap.com/adt/core">
  <del:object adtcore:uri="${escapeXml(objectUri)}"/>
</del:checkRequest>`;
}

export function buildDeletionXml(objectUri: string, transport?: string): string {
  const tr = transport ? `<del:transportNumber>${escapeXml(transport)}</del:transportNumber>` : "<del:transportNumber/>";
  return `<?xml version="1.0" encoding="UTF-8"?>
<del:deletionRequest xmlns:del="http://www.sap.com/adt/deletion" xmlns:adtcore="http://www.sap.com/adt/core">
  <del:object adtcore:uri="${escapeXml(objectUri)}">
    ${tr}
  </del:object>
</del:deletionRequest>`;
}

export function buildTransportCreateXml(description: string, pkg: string, user: string, type = "K"): string {
  return `<?xml version="1.0" encoding="UTF-8"?>
<tm:root xmlns:tm="http://www.sap.com/cts/adt/tm" tm:useraction="newrequest">
  <tm:request tm:desc="${escapeXml(description)}" tm:type="${escapeXml(type)}" tm:owner="${escapeXml(user.toUpperCase())}">
    <tm:abap_object tm:name="${escapeXml(pkg.toUpperCase())}"/>
  </tm:request>
</tm:root>`;
}

export function buildCreatePackageXml(params: {
  name: string;
  description: string;
  user: string;
  superPackage?: string;
  softwareComponent?: string;
  transportLayer?: string;
  packageType?: string;
  recordChanges?: boolean;
}): string {
  const name = params.name.toUpperCase();
  const isLocal = name.startsWith("$");
  const swc = params.softwareComponent || (isLocal ? "LOCAL" : "HOME");
  const pkgType = params.packageType || "development";
  const record = isLocal ? "false" : (params.recordChanges === false ? "false" : "true");
  const tlAttr = params.transportLayer ? ` pak:transportLayer="${escapeXml(params.transportLayer.toUpperCase())}"` : "";
  const superXml = params.superPackage
    ? `\n  <pak:superPackage adtcore:name="${escapeXml(params.superPackage.toUpperCase())}" adtcore:type="DEVC/K"/>`
    : `\n  <pak:superPackage/>`;
  return `<?xml version="1.0" encoding="UTF-8"?>
<pak:package xmlns:pak="http://www.sap.com/adt/packages" xmlns:adtcore="http://www.sap.com/adt/core" adtcore:description="${escapeXml(params.description)}" adtcore:name="${escapeXml(name)}" adtcore:type="DEVC/K" adtcore:language="EN" adtcore:responsible="${escapeXml(params.user.toUpperCase())}">
  <pak:attributes pak:packageType="${escapeXml(pkgType)}" pak:softwareComponent="${escapeXml(swc.toUpperCase())}"${tlAttr} pak:recordChanges="${record}"/>${superXml}
</pak:package>`;
}

export function formatTableContents(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return "(no data returned)";
  if (trimmed.startsWith("{") || trimmed.startsWith("[")) {
    return trimmed;
  }
  const cols = [...trimmed.matchAll(/<dataPreview:metadata[^>]*dataPreview:name="([^"]+)"/gi)].map((m) => m[1]);
  const dataSets = [...trimmed.matchAll(/<dataPreview:columns>[\s\S]*?<dataPreview:dataSet>([\s\S]*?)<\/dataPreview:dataSet>/gi)].map(
    (m) => [...m[1].matchAll(/<dataPreview:data>([\s\S]*?)<\/dataPreview:data>/gi)].map((d) => d[1]),
  );
  if (cols.length === 0 || dataSets.length === 0) {
    return raw.slice(0, 12000);
  }
  const rowCount = dataSets[0]?.length ?? 0;
  const lines: string[] = [cols.join(" | "), cols.map(() => "---").join(" | ")];
  for (let r = 0; r < rowCount; r++) {
    lines.push(dataSets.map((c) => c[r] ?? "").join(" | "));
  }
  return lines.join("\n");
}
