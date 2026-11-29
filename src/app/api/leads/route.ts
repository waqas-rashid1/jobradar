import { requireSignedIn } from "@/lib/auth/api";
import { NextResponse } from "next/server";
import { z } from "zod";
import { errorResponse, forbidden, isSameOriginRequest } from "@/lib/net/request-guard";
import { getServerDb } from "@/lib/storage/server-db";

export async function GET(req: Request) {
  const guard = await requireSignedIn(req);
  if (guard instanceof Response) return guard;
  const db = await getServerDb();
  const leads = await db.listLeads(300);
  return NextResponse.json({ leads, storage: db.kind });
}

const PatchSchema = z.object({
  id: z.string().min(1).max(200),
  pipelineStatus: z
    .enum(["new", "qualified", "pitched", "replied", "partnered", "archived"])
    .optional(),
  notes: z.string().max(10_000).optional(),
  draftedEmail: z.string().max(20_000).optional(),
  draftedLinkedinDm: z.string().max(5_000).optional(),
});

export async function PATCH(req: Request) {
  const guard = await requireSignedIn(req);
  if (guard instanceof Response) return guard;
  if (!isSameOriginRequest(req)) return forbidden();
  try {
    const body = PatchSchema.parse(await req.json());
    const db = await getServerDb();
    const patch = Object.fromEntries(
      Object.entries({
        pipelineStatus: body.pipelineStatus,
        notes: body.notes,
        draftedEmail: body.draftedEmail,
        draftedLinkedinDm: body.draftedLinkedinDm,
      }).filter(([, v]) => v !== undefined)
    );
    const found = await db.updateLeadStatus(body.id, patch);
    if (!found) {
      // The browser copy is still authoritative; the server store may be a fresh serverless instance.
      return NextResponse.json({ ok: false, persisted: false, storage: db.kind }, { status: 404 });
    }
    return NextResponse.json({ ok: true, persisted: true, storage: db.kind });
  } catch (err) {
    return errorResponse(err, "Failed to update lead");
  }
}
