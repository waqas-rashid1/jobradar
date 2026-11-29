import fs from "fs";
import os from "os";
import path from "path";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { getSql, resetSqlForTests } from "@/lib/db/sql";
import { lastScrapeRun, runServerScrape, type ScrapeDeps } from "@/lib/scrape/scheduled";
import type { JobListing, ScrapeRunResult } from "@/types";

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "jobsradar-scrape-"));

beforeAll(() => {
  process.env.DATABASE_URL = `file:${path.join(dir, "test.db")}`;
  resetSqlForTests();
});
afterAll(() => fs.rmSync(dir, { recursive: true, force: true }));
beforeEach(async () => {
  await (await getSql()).query(`DELETE FROM scrape_runs`);
});

const fakeJob = (id: string) => ({ id }) as unknown as JobListing;

function fakeDeps(opts: { start?: number; jobs?: string[]; fail?: boolean; now?: () => number } = {}) {
  const stored = new Set<string>(Array.from({ length: opts.start ?? 0 }, (_, i) => `old${i}`));
  let scrapes = 0;
  const deps: ScrapeDeps = {
    now: opts.now,
    store: {
      count: async () => stored.size,
      upsert: async (jobs) => {
        for (const j of jobs) stored.add(j.id);
      },
    },
    scrape: async () => {
      scrapes++;
      if (opts.fail) throw new Error("source exploded");
      return {
        jobs: (opts.jobs ?? []).map(fakeJob),
        connectorDiagnostics: [
          { source: "greenhouse", sourceLabel: "Greenhouse", ok: true, count: 3, durationMs: 1, modeUsed: "cloud_http" },
          { source: "dice", sourceLabel: "Dice", ok: true, count: 0, durationMs: 1, modeUsed: "cloud_http" },
        ],
        ranAt: new Date().toISOString(),
      } as ScrapeRunResult;
    },
  };
  return { deps, scrapes: () => scrapes, stored };
}

describe("server scrape runs", () => {
  it("saves the jobs, and counts only the ones that were not already stored as added", async () => {
    const f = fakeDeps({ start: 2, jobs: ["old0", "n1", "n2"] });
    const out = await runServerScrape({ trigger: "cron" }, f.deps);
    expect(out.ran).toBe(true);
    expect(out.run).toMatchObject({ status: "ok", trigger: "cron", found: 3, added: 2, sourcesOk: 1, sourcesTotal: 2 });
    expect(f.stored.size).toBe(4);
    expect((await lastScrapeRun())?.added).toBe(2);
  });

  it("skips a visit-triggered run while the last good run is recent, and runs again once it is old", async () => {
    let t = Date.parse("2026-11-29T10:00:00Z");
    const f = fakeDeps({ jobs: ["a"], now: () => t });
    await runServerScrape({ trigger: "cron" }, f.deps);
    t += 5 * 60_000;
    const early = await runServerScrape({ trigger: "auto", minIntervalMs: 15 * 60_000 }, f.deps);
    expect(early).toMatchObject({ ran: false, reason: "fresh" });
    expect(f.scrapes()).toBe(1);
    t += 11 * 60_000;
    const later = await runServerScrape({ trigger: "auto", minIntervalMs: 15 * 60_000 }, f.deps);
    expect(later.ran).toBe(true);
    expect(f.scrapes()).toBe(2);
  });

  it("does not start a second run while one is in progress, but recovers if it died", async () => {
    const db = await getSql();
    const t = Date.parse("2026-11-29T10:00:00Z");
    await db.query(`INSERT INTO scrape_runs (id, trigger, status, started_at) VALUES ('x', 'auto', 'running', ?)`, [new Date(t - 60_000).toISOString()]);
    const f = fakeDeps({ jobs: ["a"], now: () => t });
    expect(await runServerScrape({ trigger: "cron" }, f.deps)).toMatchObject({ ran: false, reason: "busy" });
    expect(f.scrapes()).toBe(0);
    // a run that "started" 10 minutes ago and never finished no longer blocks
    await db.query(`UPDATE scrape_runs SET started_at = ? WHERE id = 'x'`, [new Date(t - 10 * 60_000).toISOString()]);
    expect((await runServerScrape({ trigger: "cron" }, f.deps)).ran).toBe(true);
  });

  it("records a failed run instead of throwing", async () => {
    const f = fakeDeps({ fail: true });
    const out = await runServerScrape({ trigger: "auto" }, f.deps);
    expect(out.run).toMatchObject({ status: "error", error: "source exploded" });
  });

  it("a failed run does not count as fresh, so the next visit retries", async () => {
    let t = Date.parse("2026-11-29T10:00:00Z");
    await runServerScrape({ trigger: "auto" }, fakeDeps({ fail: true, now: () => t }).deps);
    t += 60_000;
    const f = fakeDeps({ jobs: ["a"], now: () => t });
    expect((await runServerScrape({ trigger: "auto", minIntervalMs: 15 * 60_000 }, f.deps)).ran).toBe(true);
  });
});
