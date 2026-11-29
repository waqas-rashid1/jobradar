import { requireSignedIn } from "@/lib/auth/api";
import { NextResponse } from "next/server";
import { z } from "zod";
import { CONNECTOR_MAP } from "@/lib/connectors/catalog";
import { runUnifiedScrape } from "@/lib/connectors/orchestrator";
import { errorResponse, MAX_QUERY_CHARS } from "@/lib/net/request-guard";
import { getServerDb } from "@/lib/storage/server-db";
import type { PlatformId } from "@/types";

export const maxDuration = 60;

const ScrapeBodySchema = z.object({
  query: z.string().trim().max(MAX_QUERY_CHARS).default(""),
  platforms: z
    .array(z.string().max(40))
    .max(60)
    .default([
      "greenhouse",
      "lever",
      "ashby",
      "himalayas",
      "remoteok",
      "arbeitnow",
      "jobicy",
      "dice",
      "flexa",
      "diversityjobs",
      "linkedin",
      "wellfound",
      "weworkremotely",
      "powertofly",
      "aquent",
      "workingnomads",
    ]),
  customUrls: z
    .array(
      z
        .string()
        .max(2048)
        .url()
        .refine((u) => /^https?:\/\//i.test(u), "must be http(s)")
    )
    .max(8)
    .optional(),
  usePlaywrightOnLocal: z.boolean().optional(),
});

export async function GET(req: Request) {
  const guard = await requireSignedIn(req);
  if (guard instanceof Response) return guard;
  const db = await getServerDb();
  const jobs = await db.listJobs(500);
  return NextResponse.json({
    jobs,
    storage: db.kind,
    isVercel: Boolean(process.env.VERCEL),
  });
}

export async function POST(req: Request) {
  const guard = await requireSignedIn(req);
  if (guard instanceof Response) return guard;
  try {
    const body = ScrapeBodySchema.parse(await req.json());
    const platforms = body.platforms.filter((p): p is PlatformId => CONNECTOR_MAP.has(p as PlatformId));
    const result = await runUnifiedScrape({
      query: body.query,
      platforms,
      customUrls: body.customUrls,
      usePlaywrightOnLocal: body.usePlaywrightOnLocal,
    });

    const db = await getServerDb();
    if (result.jobs.length > 0) {
      await db.upsertJobs(result.jobs);
    }

    return NextResponse.json({
      ...result,
      storage: db.kind,
      isVercel: Boolean(process.env.VERCEL),
    });
  } catch (err) {
    return errorResponse(err, "Scrape orchestration failed");
  }
}
