const TRACKING_PARAMS = new Set([
  "ref", "referrer", "source", "src", "fbclid", "gclid", "gh_src", "lever-source", "lever-origin",
  "trk", "trackingid", "refid", "mc_cid", "mc_eid", "campaign", "cmpid", "utm",
]);

/**
 * A stable key for "the same job", so two people tracking one posting are noticed even when the
 * links differ by tracking junk, `www.`, a trailing slash, or letter case in the host.
 * Returns "" when the value is not a usable http(s) link.
 */
export function normalizeUrlKey(raw: string | null | undefined): string {
  if (!raw) return "";
  let url: URL;
  try {
    url = new URL(raw.trim());
  } catch {
    return "";
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") return "";
  const host = url.hostname.toLowerCase().replace(/^www\./, "");
  const path = url.pathname.replace(/\/+$/, "") || "";
  const params = [...url.searchParams.entries()]
    .filter(([k]) => {
      const key = k.toLowerCase();
      return !key.startsWith("utm_") && !TRACKING_PARAMS.has(key);
    })
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([k, v]) => `${k}=${v}`)
    .join("&");
  return `${host}${path}${params ? `?${params}` : ""}`;
}
