import { NextResponse } from "next/server";
import { authed } from "@/lib/auth/api";
import { deleteApplication, getApplication, updateApplication } from "@/lib/work/applications";

type Ctx = { params: Promise<{ id: string }> };

export const GET = authed<Ctx>(async ({ user, ctx }) => {
  const { id } = await ctx.params;
  return NextResponse.json(await getApplication(user, id));
});

export const PATCH = authed<Ctx>(async ({ req, user, ctx }) => {
  const { id } = await ctx.params;
  const application = await updateApplication(user, id, (await req.json()) as never);
  return NextResponse.json({ application });
});

export const DELETE = authed<Ctx>(async ({ user, ctx }) => {
  const { id } = await ctx.params;
  await deleteApplication(user, id);
  return NextResponse.json({ ok: true });
});
