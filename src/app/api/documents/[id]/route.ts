import { NextResponse } from "next/server";
import { authed } from "@/lib/auth/api";
import { deleteDocument, readDocument } from "@/lib/work/documents";

type Ctx = { params: Promise<{ id: string }> };

export const GET = authed<Ctx>(async ({ user, ctx }) => {
  const { id } = await ctx.params;
  const { meta, bytes } = await readDocument(user, id);
  return new Response(new Uint8Array(bytes), {
    headers: {
      "Content-Type": meta.mime,
      "Content-Length": String(bytes.length),
      "Content-Disposition": `attachment; filename="${meta.filename.replace(/"/g, "")}"`,
      "X-Content-Type-Options": "nosniff",
      "Cache-Control": "private, no-store",
    },
  });
});

export const DELETE = authed<Ctx>(async ({ user, ctx }) => {
  const { id } = await ctx.params;
  await deleteDocument(user, id);
  return NextResponse.json({ ok: true });
});
