import { NextResponse } from "next/server";
import { authed } from "@/lib/auth/api";
import { createApplication, listApplications } from "@/lib/work/applications";

/** ?userId=… lists one person's applications (if you may see them); ?scope=team lists everyone you manage. */
export const GET = authed(async ({ req, user }) => {
  const url = new URL(req.url);
  const scope = url.searchParams.get("scope") === "team" ? "team" : "mine";
  const userId = url.searchParams.get("userId") || undefined;
  return NextResponse.json({ applications: await listApplications(user, { userId, scope }) });
});

export const POST = authed(async ({ req, user }) => {
  const body = (await req.json()) as Record<string, unknown>;
  const result = await createApplication(user, body as never);
  return NextResponse.json(result, { status: result.created ? 201 : 200 });
});
