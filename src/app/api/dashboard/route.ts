import { NextResponse } from "next/server";
import { authed } from "@/lib/auth/api";
import { getDashboard } from "@/lib/work/applications";

export const GET = authed(async ({ req, user }) => {
  const userId = new URL(req.url).searchParams.get("userId") || undefined;
  return NextResponse.json(await getDashboard(user, userId));
});
