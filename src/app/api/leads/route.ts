import { NextResponse } from "next/server";
import { z } from "zod";
import { getServerDb } from "@/lib/storage/server-db";

export async function GET() {
  const db = await getServerDb();
  const leads = await db.listLeads(300);
  return NextResponse.json({ leads, storage: db.kind });
}

const PatchSchema = z.object({
  id: z.string().min(1),
  pipelineStatus: z
    .enum(["new", "qualified", "pitched", "replied", "partnered", "archived"])
    .optional(),
  notes: z.string().optional(),
  draftedEmail: z.string().optional(),
  draftedLinkedinDm: z.string().optional(),
});

export async function PATCH(req: Request) {
  try {
    const body = PatchSchema.parse(await req.json());
    const db = await getServerDb();
    await db.updateLeadStatus(body.id, {
      pipelineStatus: body.pipelineStatus,
      notes: body.notes,
      draftedEmail: body.draftedEmail,
      draftedLinkedinDm: body.draftedLinkedinDm,
    });
    return NextResponse.json({ ok: true });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to update lead" },
      { status: 400 }
    );
  }
}
