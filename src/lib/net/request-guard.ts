import { NextResponse } from "next/server";
import { ZodError } from "zod";

/**
 * True when a browser request comes from this app's own pages. Browsers always send `Origin` on
 * cross-site POST/PATCH and `Sec-Fetch-Site` on modern engines, so a page on another site cannot
 * drive these endpoints with the visitor's browser.
 */
export function isSameOriginRequest(req: Request): boolean {
  const fetchSite = req.headers.get("sec-fetch-site");
  if (fetchSite && fetchSite !== "same-origin" && fetchSite !== "none") return false;

  const origin = req.headers.get("origin");
  const host = req.headers.get("x-forwarded-host") || req.headers.get("host");
  if (origin) {
    try {
      return new URL(origin).host === host;
    } catch {
      return false;
    }
  }
  // No Origin: only acceptable for a same-origin navigation-style request, or local tooling.
  return fetchSite === "same-origin" || !process.env.VERCEL;
}

export function forbidden(message = "Cross-origin request rejected"): NextResponse {
  return NextResponse.json({ error: message }, { status: 403 });
}

/** Maps validation problems to 400 so clients see their own mistake rather than a server error. */
export function errorResponse(err: unknown, fallback: string): NextResponse {
  if (err instanceof ZodError) {
    const detail = err.issues
      .slice(0, 3)
      .map((i) => `${i.path.join(".") || "body"}: ${i.message}`)
      .join("; ");
    return NextResponse.json({ error: `Invalid request: ${detail}` }, { status: 400 });
  }
  if (err instanceof SyntaxError) {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }
  return NextResponse.json({ error: err instanceof Error ? err.message : fallback }, { status: 500 });
}

export const MAX_QUERY_CHARS = 200;
