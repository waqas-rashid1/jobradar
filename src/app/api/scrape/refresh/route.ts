import { NextResponse } from "next/server";
import { authed } from "@/lib/auth/api";
import { AUTO_REFRESH_MIN_INTERVAL_MS, runServerScrape } from "@/lib/scrape/scheduled";

export const maxDuration = 60;
export const dynamic = "force-dynamic";

/**
 * Called by the app while someone has it open. Scrapes into the shared database only when the last good run
 * is older than 15 minutes and none is in progress, so the list stays fresh without a scheduler.
 */
export const POST = authed(async () => NextResponse.json(await runServerScrape({ trigger: "auto", minIntervalMs: AUTO_REFRESH_MIN_INTERVAL_MS })));
