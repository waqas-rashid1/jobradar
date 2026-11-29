import { requireSignedIn } from "@/lib/auth/api";
import { NextResponse } from "next/server";
import { CONNECTOR_CATALOG } from "@/lib/connectors/catalog";
import { LIVE_PULSE_SOURCES } from "@/lib/connectors/live-pulse";
import { lastScrapeRun } from "@/lib/scrape/scheduled";
import { configuredKeyedSources, KEYED_SOURCES } from "@/lib/connectors/free-job-apis";

export async function GET(req: Request) {
  const guard = await requireSignedIn(req);
  if (guard instanceof Response) return guard;
  return NextResponse.json({
    connectors: CONNECTOR_CATALOG,
    lastRun: await lastScrapeRun().catch(() => null),
    /** Sources that need a free API key, and which of them have one set on this server. */
    keyedSources: KEYED_SOURCES,
    configuredKeyedSources: configuredKeyedSources(),
    /** Platforms the Live Pulse stream checks while a page is open. */
    livePulseSources: LIVE_PULSE_SOURCES,
    environment: process.env.VERCEL ? "vercel_serverless" : "localhost",
    playwrightAvailable: !process.env.VERCEL,
  });
}
