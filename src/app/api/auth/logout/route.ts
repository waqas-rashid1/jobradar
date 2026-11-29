import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { currentToken, SESSION_COOKIE, toErrorResponse } from "@/lib/auth/api";
import { forbidden, isSameOriginRequest } from "@/lib/net/request-guard";
import { destroySession } from "@/lib/work/users";

export async function POST(req: Request) {
  if (!isSameOriginRequest(req)) return forbidden();
  try {
    const token = await currentToken();
    if (token) await destroySession(token);
    (await cookies()).delete(SESSION_COOKIE);
    return NextResponse.json({ ok: true });
  } catch (err) {
    return toErrorResponse(err);
  }
}
