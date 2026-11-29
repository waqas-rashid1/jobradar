import { runUnifiedScrape } from "../src/lib/connectors/orchestrator";
import type { PlatformId } from "../src/types";

/** Live check that every hosted-scrape platform still returns jobs. Run before each push. */
const PLATFORMS: PlatformId[] = [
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
  "remotefirstjobs",
  "jobspresso",
  "nodesk",
  "larajobs",
  "hn_hiring",
];

async function main() {
  const query = process.argv[2] ?? "";
  const res = await runUnifiedScrape({ query, platforms: PLATFORMS });
  let empty = 0;
  for (const d of res.connectorDiagnostics) {
    if (!d.ok) empty++;
    console.log(`${d.ok ? "OK   " : "EMPTY"} ${d.source.padEnd(15)} ${String(d.count).padStart(3)} jobs  ${d.durationMs}ms`);
  }
  console.log(`\n${res.jobs.length} jobs, ${PLATFORMS.length - empty}/${PLATFORMS.length} sources returned data (query: "${query || "all roles"}")`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
