import { NextResponse } from "next/server";
import { z } from "zod";
import { authed } from "@/lib/auth/api";
import { addComment } from "@/lib/work/applications";

type Ctx = { params: Promise<{ id: string }> };
const Body = z.object({ note: z.string().max(2000) });

export const POST = authed<Ctx>(async ({ req, user, ctx }) => {
  const { id } = await ctx.params;
  const { note } = Body.parse(await req.json());
  return NextResponse.json({ events: await addComment(user, id, note) }, { status: 201 });
});
