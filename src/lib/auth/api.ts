import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { ZodError } from "zod";
import { forbidden, isSameOriginRequest } from "@/lib/net/request-guard";
import { HttpError } from "@/lib/work/errors";
import { userFromToken } from "@/lib/work/users";
import type { PublicUser, Role } from "@/types/work";

export const SESSION_COOKIE = "jobsradar_session";

export async function currentUser(): Promise<PublicUser | null> {
  const store = await cookies();
  return userFromToken(store.get(SESSION_COOKIE)?.value);
}

export async function currentToken(): Promise<string | undefined> {
  return (await cookies()).get(SESSION_COOKIE)?.value;
}

export function clientIp(req: Request): string {
  return req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || req.headers.get("x-real-ip") || "local";
}

const MUTATING = new Set(["POST", "PUT", "PATCH", "DELETE"]);

export function toErrorResponse(err: unknown): NextResponse {
  if (err instanceof HttpError) return NextResponse.json({ error: err.message }, { status: err.status });
  if (err instanceof ZodError) {
    const detail = err.issues
      .slice(0, 3)
      .map((i) => (i.path.length ? `${i.path.join(".")}: ${i.message}` : i.message))
      .join("; ");
    return NextResponse.json({ error: detail || "Invalid request" }, { status: 400 });
  }
  if (err instanceof SyntaxError) return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  console.error("[JobsRadar] request failed:", err);
  return NextResponse.json({ error: "Something went wrong. Please try again." }, { status: 500 });
}

type Handler<C> = (args: { req: Request; user: PublicUser; ctx: C }) => Promise<Response>;

/**
 * Wraps a route handler: rejects cross-site writes, requires a signed-in user (optionally with one of
 * the given roles), and turns thrown HttpError / validation errors into JSON responses.
 */
export function authed<C = unknown>(handler: Handler<C>, opts: { roles?: Role[] } = {}) {
  return async (req: Request, ctx: C): Promise<Response> => {
    try {
      if (MUTATING.has(req.method) && !isSameOriginRequest(req)) return forbidden();
      const user = await currentUser();
      if (!user) return NextResponse.json({ error: "Please sign in" }, { status: 401 });
      if (opts.roles && !opts.roles.includes(user.role)) {
        return NextResponse.json({ error: "You do not have access to that" }, { status: 403 });
      }
      return await handler({ req, user, ctx });
    } catch (err) {
      return toErrorResponse(err);
    }
  };
}

/** Guard for the older job-search routes, which only need "is someone signed in". */
export async function requireSignedIn(req: Request): Promise<NextResponse | PublicUser> {
  if (MUTATING.has(req.method) && !isSameOriginRequest(req)) return forbidden();
  const user = await currentUser();
  if (!user) return NextResponse.json({ error: "Please sign in" }, { status: 401 });
  return user;
}
