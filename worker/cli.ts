import type { PlatformId } from "@/types";
import { runPlaywrightForPlatforms } from "./playwright-runner";

function parseArgs(argv: string[]) {
  const out: Record<string, string> = {};
  for (let i = 0; i < argv.length; i++) {
    if (argv[i].startsWith("--")) {
      const k = argv[i].slice(2);
      const v = argv[i + 1] && !argv[i + 1].startsWith("--") ? argv[i + 1] : "true";
      out[k] = v;
      if (v !== "true") i++;
    }
  }
  return out;
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const query = args.query || "business analyst remote";
  const syncUrl = args.sync || "http://localhost:3000";
  const secret = args.secret || process.env.INGEST_SECRET || "";
  const platforms = (
    args.platforms ||
    "hiring_cafe,simplyhired,aapc,workforgood,indeed,ziprecruiter,glassdoor,monster,careerbuilder,jobright,idealist,powertofly,aquent,theladders"
  )
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean) as PlatformId[];

  console.log(`[GlobalPulse Worker] Scraping ${platforms.length} Tier-2 boards for "${query}"...`);
  const res = await runPlaywrightForPlatforms(platforms, query, {
    headless: args.headed !== "true",
  });

  for (const d of res.diagnostics) {
    console.log(
      `  • ${d.source.padEnd(14)} -> ${d.ok ? "OK" : "BLOCKED/EMPTY"} (${d.count} jobs)${
        d.message ? ` — ${d.message}` : ""
      }`
    );
  }

  if (res.jobs.length > 0) {
    const endpoint = `${syncUrl.replace(/\/$/, "")}/api/ingest`;
    console.log(`[GlobalPulse Worker] Syncing ${res.jobs.length} jobs -> ${endpoint}`);
    const push = await fetch(endpoint, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        ...(secret ? { "x-ingest-secret": secret } : {}),
      },
      body: JSON.stringify({ jobs: res.jobs }),
    });
    const text = await push.text();
    console.log(`[GlobalPulse Worker] Ingest response (${push.status}): ${text}`);
  } else {
    console.log("[GlobalPulse Worker] No jobs extracted in this run.");
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
