/**
 * Hourly scrape for GitHub Actions (.github/workflows/scrape.yml). It runs the same server scrape as the
 * Vercel cron and saves into the shared database, so the site keeps fresh jobs without Vercel doing the work.
 *
 *   DATABASE_URL=postgres://... npx tsx --tsconfig tsconfig.json scripts/scheduled-scrape.ts
 */
import { runServerScrape } from "../src/lib/scrape/scheduled";

async function main() {
  if (!process.env.DATABASE_URL?.trim()) {
    console.error("DATABASE_URL is required, so the jobs are saved to the shared database.");
    process.exit(1);
  }
  const outcome = await runServerScrape({ trigger: "cron" });
  if (!outcome.ran) {
    console.log(`Skipped: ${outcome.reason === "busy" ? "another scrape is running" : "the list is still fresh"}.`);
    return;
  }
  const run = outcome.run;
  console.log(
    `Scrape ${run?.status ?? "unknown"}: found ${run?.found ?? 0}, added ${run?.added ?? 0}, sources ok ${run?.sourcesOk ?? 0}/${run?.sourcesTotal ?? 0}.`
  );
  if (run?.status === "error") process.exit(1);
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
