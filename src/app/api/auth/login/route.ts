import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { z } from "zod";
import { clientIp, SESSION_COOKIE, toErrorResponse } from "@/lib/auth/api";
import { forbidden, isSameOriginRequest } from "@/lib/net/request-guard";
import { authenticate, createSession } from "@/lib/work/users";

const Body = z.object({ email: z.string().max(200), password: z.string().min(1).max(200) });

export async function POST(req: Request) {
  if (!isSameOriginRequest(req)) return forbidden();
  try {
    const body = Body.parse(await req.json());
    const user = await authenticate(body.email, body.password, clientIp(req));
    const { token, expiresAt } = await createSession(user.id);
    const secure = new URL(req.url).protocol === "https:" || req.headers.get("x-forwarded-proto") === "https";
    (await cookies()).set(SESSION_COOKIE, token, {
      httpOnly: true,
      sameSite: "lax",
      secure,
      path: "/",
      expires: expiresAt,
    });
    return NextResponse.json({ user });
  } catch (err) {
    return toErrorResponse(err);
  }
}
