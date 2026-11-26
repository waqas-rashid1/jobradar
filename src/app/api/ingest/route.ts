import { NextResponse } from "next/server";
import { z } from "zod";
import { CONNECTOR_MAP } from "@/lib/connectors/catalog";
import { deduplicateJobs } from "@/lib/dedup";
import { errorResponse } from "@/lib/net/request-guard";
import { normalizeRawJob } from "@/lib/normalizer";
import { getServerDb } from "@/lib/storage/server-db";
import type { JobListing, PlatformId, VerificationTier } from "@/types";

const httpUrl = z
  .string()
  .max(2048)
  .url()
  .refine((u) => /^https?:\/\//i.test(u), "must be http(s)");

/** Long scraped text is truncated rather than failing the whole batch. */
const clipped = (max: number) => z.string().transform((v) => v.slice(0, max));

const RawCaptureSchema = z.object({
  title: z.string().min(2).transform((v) => v.slice(0, 300)),
  company: clipped(200).optional(),
  sourceUrl: httpUrl,
  applyUrl: httpUrl.optional(),
  locationRaw: clipped(300).optional(),
  descriptionHtmlOrText: clipped(60_000).optional(),
  publishedRaw: z.union([z.string().max(100), z.number()]).nullable().optional(),
});

/** Worker payloads are re-normalized server-side; nothing in them is trusted as-is. */
const WorkerJobSchema = z.object({
  title: z.string().min(2).transform((v) => v.slice(0, 300)),
  company: clipped(200).optional().default(""),
  companyDomain: z.string().max(253).optional(),
  source: z.string().max(40),
  sourceLabel: clipped(120).optional(),
  sourceUrl: httpUrl,
  applyUrl: httpUrl.optional(),
  locationRaw: clipped(300).optional(),
  workplaceType: z.string().max(20).optional(),
  employmentType: z.string().max(30).optional(),
  salaryMin: z.number().finite().nonnegative().optional(),
  salaryMax: z.number().finite().nonnegative().optional(),
  salaryCurrency: z.string().max(5).optional(),
  salaryPeriod: z.enum(["year", "month", "hour", "unknown"]).optional(),
  descriptionFull: clipped(60_000).optional(),
  descriptionSnippet: clipped(5_000).optional(),
  publishedAt: z.string().max(60).nullable().optional(),
  firstSeenAt: z.string().max(60).optional(),
  verificationTier: z
    .enum(["direct_ats", "official_board", "aggregator", "browser_capture"])
    .optional(),
});

const IngestSchema = z.object({
  jobs: z.array(WorkerJobSchema).max(1000).optional(),
  rawItems: z.array(RawCaptureSchema).max(200).optional(),
  originHost: z.string().max(253).optional(),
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
  if (h.includes("hiring.cafe") || h.includes("hiringcafe")) return "hiring_cafe";
  if (h.includes("workforgood")) return "workforgood";
  return "direct_website";
}

/**
 * Server-side ingest for the local Playwright worker. On Vercel it is disabled unless
 * INGEST_SECRET is configured, because anyone could otherwise write into the shared store.
 * The bookmarklet does not use this route; it hands captures to the open app tab instead.
 */
export async function POST(req: Request) {
  const expectedSecret = process.env.INGEST_SECRET;
  if (!expectedSecret && process.env.VERCEL) {
    return NextResponse.json(
      { error: "Ingest is disabled on this deployment. Set INGEST_SECRET to enable worker sync." },
      { status: 503 }
    );
  }
  if (expectedSecret && req.headers.get("x-ingest-secret") !== expectedSecret) {
    return NextResponse.json({ error: "Unauthorized ingest secret" }, { status: 401 });
  }

  try {
    const body = IngestSchema.parse(await req.json());
    const db = await getServerDb();

    const fromWorker: JobListing[] = (body.jobs || []).map((j) => {
      const source: PlatformId = CONNECTOR_MAP.has(j.source as PlatformId)
        ? (j.source as PlatformId)
        : "direct_website";
      return normalizeRawJob({
        title: j.title,
        company: j.company,
        companyDomain: j.companyDomain,
        source,
        sourceLabel: j.sourceLabel || CONNECTOR_MAP.get(source)?.name || source,
        sourceUrl: j.sourceUrl,
        applyUrl: j.applyUrl,
        locationRaw: j.locationRaw,
        explicitWorkplace: j.workplaceType === "remote" ? "Remote" : null,
        employmentTypeHint: j.employmentType,
        salaryMin: j.salaryMin,
        salaryMax: j.salaryMax,
        salaryCurrency: j.salaryCurrency,
        salaryPeriod: j.salaryPeriod,
        descriptionHtmlOrText: j.descriptionFull || j.descriptionSnippet || "",
        publishedRaw: j.publishedAt ?? null,
        firstSeenAt: j.firstSeenAt,
        verificationTier: (j.verificationTier || "browser_capture") as VerificationTier,
      });
    });

    const host = body.originHost || "";
    const source = inferPlatform(host);
    const fromCapture = (body.rawItems || []).map((item) =>
      normalizeRawJob({
        title: item.title,
        company: item.company || "",
        source,
        sourceLabel: `${CONNECTOR_MAP.get(source)?.name || source} (Browser Capture)`,
        sourceUrl: item.sourceUrl,
        applyUrl: item.applyUrl || item.sourceUrl,
        locationRaw: item.locationRaw || "",
        descriptionHtmlOrText: item.descriptionHtmlOrText || "",
        publishedRaw: item.publishedRaw ?? null,
        verificationTier: "browser_capture",
      })
    );

    const deduped = deduplicateJobs([...fromWorker, ...fromCapture]);
    if (deduped.length > 0) {
      await db.upsertJobs(deduped);
    }

    return NextResponse.json({ ok: true, savedJobs: deduped.length, storage: db.kind });
  } catch (err) {
    return errorResponse(err, "Ingest failed");
  }
}
