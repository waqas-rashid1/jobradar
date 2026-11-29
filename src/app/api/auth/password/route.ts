import { NextResponse } from "next/server";
import { z } from "zod";
import { authed, currentToken } from "@/lib/auth/api";
import { changeOwnPassword } from "@/lib/work/users";

const Body = z.object({ current: z.string().max(200), next: z.string().max(200) });

export const POST = authed(async ({ req, user }) => {
  const body = Body.parse(await req.json());
  await changeOwnPassword(user, body.current, body.next, await currentToken());
  return NextResponse.json({ ok: true });
});
