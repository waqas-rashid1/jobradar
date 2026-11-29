import { randomUUID } from "node:crypto";
import { runUnifiedScrape } from "@/lib/connectors/orchestrator";
import { getSql, type Row } from "@/lib/db/sql";
import { DEFAULT_SCRAPE_PLATFORMS } from "@/lib/scrape/defaults";
import { getServerDb } from "@/lib/storage/server-db";
import type { JobListing, ScrapeRunResult } from "@/types";
import type { ScrapeRunInfo } from "@/types/work";

/** A visit only triggers a scrape when the shared list is older than this. */
export const AUTO_REFRESH_MIN_INTERVAL_MS = 15 * 60_000;
/** A run that started this recently blocks another from starting, so visitors cannot pile up scrapes. */
const LOCK_MS = 4 * 60_000;
const KEEP_RUNS_MS = 7 * 86_400_000;

export interface ScrapeDeps {
  scrape?: () => Promise<ScrapeRunResult>;
  store?: { count: () => Promise<number>; upsert: (jobs: JobListing[]) => Promise<void> };
  now?: () => number;
}

function toRun(row: Row): ScrapeRunInfo {
  return {
    id: String(row.id),
    trigger: row.trigger === "cron" ? "cron" : "auto",
    status: row.status === "ok" ? "ok" : row.status === "error" ? "error" : "running",
    startedAt: String(row.started_at),
    finishedAt: row.finished_at ? String(row.finished_at) : null,
    found: Number(row.found ?? 0),
    added: Number(row.added ?? 0),
    sourcesOk: Number(row.sources_ok ?? 0),
    sourcesTotal: Number(row.sources_total ?? 0),
    error: row.error ? String(row.error) : null,
  };
}

/** The most recent run that finished, successful or not. */
export async function lastScrapeRun(): Promise<ScrapeRunInfo | null> {
  const db = await getSql();
  const rows = await db.query(`SELECT * FROM scrape_runs WHERE status <> 'running' ORDER BY started_at DESC LIMIT 1`);
  return rows[0] ? toRun(rows[0]) : null;
}

async function defaultStore() {
  const db = await getServerDb();
  return {
    count: () => db.countJobs(),
    upsert: async (jobs: JobListing[]) => {
      await db.upsertJobs(jobs);
    },
  };
}

export interface ServerScrapeOutcome {
  ran: boolean;
  /** Why nothing ran: another run is in progress, or the shared list is still fresh. */
  reason?: "busy" | "fresh";
  run: ScrapeRunInfo | null;
}

/**
 * Scrape the default platforms on the server and save the jobs to the shared database, recording the run.
 * `minIntervalMs` skips the run when a successful one finished more recently (used for visit-triggered
 * refreshes). Only one run happens at a time.
 */
export async function runServerScrape(
  opts: { trigger: "cron" | "auto"; minIntervalMs?: number },
  deps: ScrapeDeps = {}
): Promise<ServerScrapeOutcome> {
  const db = await getSql();
  const now = deps.now?.() ?? Date.now();
  const lockSince = new Date(now - LOCK_MS).toISOString();

  const activeRun = () =>
    db.query(`SELECT id FROM scrape_runs WHERE status = 'running' AND started_at > ? ORDER BY started_at, id LIMIT 1`, [lockSince]);

  if ((await activeRun()).length > 0) return { ran: false, reason: "busy", run: await lastScrapeRun() };

  if (opts.minIntervalMs) {
    const last = await db.query(`SELECT started_at FROM scrape_runs WHERE status = 'ok' ORDER BY started_at DESC LIMIT 1`);
    if (last[0] && now - Date.parse(String(last[0].started_at)) < opts.minIntervalMs) {
      return { ran: false, reason: "fresh", run: await lastScrapeRun() };
    }
  }

  const id = randomUUID();
  await db.query(`INSERT INTO scrape_runs (id, trigger, status, started_at) VALUES (?, ?, 'running', ?)`, [id, opts.trigger, new Date(now).toISOString()]);
  // Two requests can pass the check above together; the earliest row wins and the other backs out.
  const winner = await activeRun();
  if (winner[0] && String(winner[0].id) !== id) {
    await db.query(`DELETE FROM scrape_runs WHERE id = ?`, [id]);
    return { ran: false, reason: "busy", run: await lastScrapeRun() };
  }
  await db.query(`DELETE FROM scrape_runs WHERE started_at < ?`, [new Date(now - KEEP_RUNS_MS).toISOString()]);

  try {
    const store = deps.store ?? (await defaultStore());
    const before = await store.count();
    const result = await (deps.scrape ?? (() => runUnifiedScrape({ query: "", platforms: DEFAULT_SCRAPE_PLATFORMS })))();
    if (result.jobs.length > 0) await store.upsert(result.jobs);
    const after = await store.count();
    await db.query(
      `UPDATE scrape_runs SET status = 'ok', finished_at = ?, found = ?, added = ?, sources_ok = ?, sources_total = ? WHERE id = ?`,
      [
        new Date(deps.now?.() ?? Date.now()).toISOString(),
        result.jobs.length,
        Math.max(0, after - before),
        result.connectorDiagnostics.filter((d) => d.ok && d.count > 0).length,
        result.connectorDiagnostics.length,
        id,
      ]
    );
  } catch (err) {
    await db.query(`UPDATE scrape_runs SET status = 'error', finished_at = ?, error = ? WHERE id = ?`, [
      new Date(deps.now?.() ?? Date.now()).toISOString(),
      (err instanceof Error ? err.message : "Scrape failed").slice(0, 300),
      id,
    ]);
  }
  return { ran: true, run: await lastScrapeRun() };
}
