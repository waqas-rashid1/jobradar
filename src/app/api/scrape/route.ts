import { NextResponse } from "next/server";
import { z } from "zod";
import { runUnifiedScrape } from "@/lib/connectors/orchestrator";
import { getServerDb } from "@/lib/storage/server-db";
import type { PlatformId } from "@/types";

export const maxDuration = 60;

const ScrapeBodySchema = z.object({
  query: z.string().default("business analyst"),
  platforms: z.array(z.string()).default([
    "hiring_cafe",
    "greenhouse",
    "lever",
    "ashby",
    "himalayas",
    "remoteok",
    "arbeitnow",
    "jobicy",
    "dice",
    "simplyhired",
    "workforgood",
    "flexa",
    "diversityjobs",
    "aapc",
    "linkedin",
    "wellfound",
  ]),
  customUrls: z.array(z.string()).optional(),
  usePlaywrightOnLocal: z.boolean().optional(),
});

export async function GET() {
  const db = await getServerDb();
  const jobs = await db.listJobs(500);
  return NextResponse.json({
    jobs,
    storage: db.kind,
    isVercel: Boolean(process.env.VERCEL),
  });
}

export async function POST(req: Request) {
  try {
    const json = await req.json();
    const body = ScrapeBodySchema.parse(json);
    const result = await runUnifiedScrape({
      query: body.query,
      platforms: body.platforms as PlatformId[],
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
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Scrape orchestration failed" },
      { status: 500 }
    );
  }
}
