import { NextResponse } from "next/server";
import { z } from "zod";
import { authed } from "@/lib/auth/api";
import { updateProfile } from "@/lib/work/users";

const Body = z.object({ name: z.string().max(100).optional(), skills: z.string().max(2000).optional() });

export const PATCH = authed(async ({ req, user }) => {
  const body = Body.parse(await req.json());
  return NextResponse.json({ user: await updateProfile(user, body) });
});
