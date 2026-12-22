/**
 * Parses an ADT discovery document (atomsvc) and returns the media types a collection accepts on POST.
 * Systems differ in the exact Content-Type they expect for the same object type, so callers use this
 * instead of guessing when a create call returns 415/406.
 *
 * @param discoveryXml body of GET /sap/bc/adt/discovery
 * @param hrefHint    substring of the collection href, e.g. "acm/dcl"
 * @returns accepted media types of the first matching collection (empty when none match)
 */
export function parseDiscoveryAcceptTypes(discoveryXml: string, hrefHint: string): string[] {
  const hint = hrefHint.trim().toLowerCase();
  if (!hint) return [];
  const colRe = /<app:collection\s+href="([^"]+)"[^>]*>([\s\S]*?)<\/app:collection>/gi;
  let m: RegExpExecArray | null;
  while ((m = colRe.exec(discoveryXml)) !== null) {
    if (m[1].toLowerCase().includes(hint)) {
      return [...m[2].matchAll(/<app:accept[^>]*>([^<]*)<\/app:accept>/gi)]
        .map((a) => a[1].trim())
        .filter((a) => a.length > 0);
    }
  }
  return [];
}
