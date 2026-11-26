/**
 * Only http(s) URLs may be rendered as links or stored. Anything else (javascript:, data:,
 * vbscript:, relative junk) becomes "" so it can never reach an href.
 */
export function safeHttpUrl(raw: unknown): string {
  if (typeof raw !== "string") return "";
  const value = raw.trim();
  if (!value) return "";
  try {
    const u = new URL(value);
    return u.protocol === "http:" || u.protocol === "https:" ? u.toString() : "";
  } catch {
    return "";
  }
}

/** href helper for components: unsafe or empty URLs render as an inert "#". */
export function safeHref(raw: unknown): string {
  return safeHttpUrl(raw) || "#";
}
