import { NextResponse } from "next/server";
import { z } from "zod";
import { deduplicateJobs } from "@/lib/dedup";
import { normalizeRawJob } from "@/lib/normalizer";
import { getServerDb } from "@/lib/storage/server-db";
import type { AnnotationLead, JobListing, PlatformId } from "@/types";

const RawCaptureSchema = z.object({
  title: z.string().min(2),
  company: z.string().optional(),
  sourceUrl: z.string().url(),
  applyUrl: z.string().optional(),
  locationRaw: z.string().optional(),
  descriptionHtmlOrText: z.string().optional(),
  publishedRaw: z.union([z.string(), z.number()]).nullable().optional(),
});

function inferPlatform(host?: string): PlatformId {
  const h = (host || "").toLowerCase();
  if (h.includes("indeed")) return "indeed";
  if (h.includes("ziprecruiter")) return "ziprecruiter";
  if (h.includes("linkedin")) return "linkedin";
  if (h.includes("glassdoor")) return "glassdoor";
  if (h.includes("monster")) return "monster";
  if (h.includes("careerbuilder")) return "careerbuilder";
  if (h.includes("jobright")) return "jobright";
  if (h.includes("wellfound")) return "wellfound";
  if (h.includes("dice")) return "dice";
  if (h.includes("simplyhired")) return "simplyhired";
  if (h.includes("aapc")) return "aapc";
  if (h.includes("idealist")) return "idealist";
  if (h.includes("powertofly")) return "powertofly";
  if (h.includes("aquent")) return "aquent";
  if (h.includes("theladders")) return "theladders";
  return "direct_website";
}

export async function POST(req: Request) {
  const expectedSecret = process.env.INGEST_SECRET;
  if (expectedSecret) {
    const provided = req.headers.get("x-ingest-secret");
    if (provided !== expectedSecret) {
      return NextResponse.json({ error: "Unauthorized ingest secret" }, { status: 401 });
    }
  }

  try {
    const body = await req.json();
    const db = await getServerDb();

    let jobsToSave: JobListing[] = Array.isArray(body.jobs) ? body.jobs : [];
    if (Array.isArray(body.rawItems)) {
      const host = String(body.originHost || "");
      const source = inferPlatform(host);
      const parsed = z.array(RawCaptureSchema).parse(body.rawItems);
      const normalized = parsed.map((item) =>
        normalizeRawJob({
          title: item.title,
          company: item.company || host || "Captured Employer",
          source,
          sourceLabel: `${source} (Browser Capture)`,
          sourceUrl: item.sourceUrl,
          applyUrl: item.applyUrl || item.sourceUrl,
          locationRaw: item.locationRaw || "Remote",
          descriptionHtmlOrText: item.descriptionHtmlOrText || "",
          publishedRaw: item.publishedRaw ?? null,
          verificationTier: "browser_capture",
        })
      );
      jobsToSave = [...jobsToSave, ...normalized];
    }

    const deduped = deduplicateJobs(jobsToSave);
    if (deduped.length > 0) {
      await db.upsertJobs(deduped);
    }

    const leadsToSave: AnnotationLead[] = Array.isArray(body.leads) ? body.leads : [];
    if (leadsToSave.length > 0) {
      await db.upsertLeads(leadsToSave);
    }

    return NextResponse.json(
      {
        ok: true,
        savedJobs: deduped.length,
        savedLeads: leadsToSave.length,
        storage: db.kind,
      },
      {
        headers: {
          "Access-Control-Allow-Origin": "*",
        },
      }
    );
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Ingest failed" },
      { status: 400 }
    );
  }
}

export async function OPTIONS() {
  return new NextResponse(null, {
    status: 204,
    headers: {
      "Access-Control-Allow-Origin": "*",
      "Access-Control-Allow-Methods": "POST, OPTIONS",
      "Access-Control-Allow-Headers": "Content-Type, x-ingest-secret",
    },
  });
}
