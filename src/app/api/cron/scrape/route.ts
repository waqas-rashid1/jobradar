import { createHash, timingSafeEqual } from "node:crypto";
import { NextResponse } from "next/server";
import { runServerScrape } from "@/lib/scrape/scheduled";

export const maxDuration = 60;
export const dynamic = "force-dynamic";

const digest = (v: string) => createHash("sha256").update(v).digest();

/**
 * Scheduled collection. Vercel Cron calls this daily with `Authorization: Bearer $CRON_SECRET`; any other
 * scheduler can call it more often the same way. Without CRON_SECRET set it refuses every request.
 */
export async function GET(req: Request) {
  const secret = process.env.CRON_SECRET || "";
  const given = (req.headers.get("authorization") || "").replace(/^Bearer\s+/i, "");
  if (!secret || !timingSafeEqual(digest(given), digest(secret))) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const outcome = await runServerScrape({ trigger: "cron" });
  return NextResponse.json(outcome);
}
