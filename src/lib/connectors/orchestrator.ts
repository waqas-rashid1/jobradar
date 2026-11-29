import {
  fetchHnHiring,
  fetchJobspresso,
  fetchLaraJobs,
  fetchNoDesk,
  fetchRemoteFirstJobs,
} from "@/lib/connectors/more-boards";
import type { JobListing, PlatformId, ScrapeRunResult } from "@/types";
import { CONNECTOR_MAP } from "@/lib/connectors/catalog";
import {
  fetchBestEffortHtmlBoard,
  fetchDice,
  fetchDiversityJobs,
  fetchFlexa,
  fetchLinkedInGuest,
  fetchWellfoundCloud,
} from "@/lib/connectors/boards-cloud";
import {
  DEFAULT_ATS_TARGETS,
  fetchAtsTarget,
} from "@/lib/connectors/direct-ats";
import { scrapeDirectCareerUrl } from "@/lib/connectors/http-utils";
import {
  fetchArbeitnow,
  fetchHimalayas,
  fetchJobicy,
  fetchRemoteOk,
  fetchRemotive,
  fetchWeWorkRemotely,
} from "@/lib/connectors/open-remote-apis";
import { fetchAquentJobs, fetchPowerToFly } from "@/lib/connectors/public-board-feeds";
import {
  configuredKeyedSources,
  fetchAdzuna,
  fetchJooble,
  fetchUsaJobs,
  fetchWorkingNomads,
} from "@/lib/connectors/free-job-apis";
import { deduplicateJobs } from "@/lib/dedup";
import { jobSearchFields, matchesSearch, parseSearchQuery } from "@/lib/search";

export interface ScrapeRequestParams {
  query: string;
  platforms: PlatformId[];
  customUrls?: string[];
  usePlaywrightOnLocal?: boolean;
}

/** Boards that answer 403 (or render nothing) to server requests; only a real browser works. */
const TIER2_PLAYWRIGHT_IDS = new Set<PlatformId>([
  "hiring_cafe",
  "simplyhired",
  "aapc",
  "workforgood",
  "indeed",
  "ziprecruiter",
  "glassdoor",
  "monster",
  "careerbuilder",
  "jobright",
  "idealist",
  "theladders",
]);

async function runSingleCloudConnector(
  source: PlatformId,
  query: string,
  customUrls: string[]
): Promise<{ jobs: JobListing[]; message?: string }> {
  switch (source) {
    case "linkedin":
      return { jobs: await fetchLinkedInGuest(query) };
    case "dice":
      return { jobs: await fetchDice(query) };
    case "wellfound":
      return { jobs: await fetchWellfoundCloud(query) };
    case "flexa":
      return { jobs: await fetchFlexa(query) };
    case "diversityjobs":
      return { jobs: await fetchDiversityJobs(query) };
    case "idealist":
      return {
        jobs: await fetchBestEffortHtmlBoard(
          "idealist",
          "Idealist",
          `https://www.idealist.org/en/jobs?q=${encodeURIComponent(query)}`,
          query
        ),
      };
    case "powertofly":
      return { jobs: await fetchPowerToFly(query), message: "Public jobs API" };
    case "aquent":
      return { jobs: await fetchAquentJobs(query), message: "Public jobs RSS" };
    case "theladders":
      return {
        jobs: await fetchBestEffortHtmlBoard(
          "theladders",
          "TheLadders",
          "https://www.theladders.com/jobs/search-jobs",
          query
        ),
      };
    case "himalayas":
      return { jobs: await fetchHimalayas(query) };
    case "arbeitnow":
      return { jobs: await fetchArbeitnow(query) };
    case "remoteok":
      return { jobs: await fetchRemoteOk(query) };
    case "jobicy":
      return { jobs: await fetchJobicy(query) };
    case "remotive":
      return { jobs: await fetchRemotive(query) };
    case "weworkremotely":
      return { jobs: await fetchWeWorkRemotely(query) };
    case "workingnomads":
      return { jobs: await fetchWorkingNomads() };
    case "remotefirstjobs":
      return { jobs: await fetchRemoteFirstJobs(query), message: "Public JSON API" };
    case "jobspresso":
      return { jobs: await fetchJobspresso(query), message: "Public RSS" };
    case "nodesk":
      return { jobs: await fetchNoDesk(query), message: "Public RSS" };
    case "larajobs":
      return { jobs: await fetchLaraJobs(query), message: "Public RSS" };
    case "hn_hiring":
      return { jobs: await fetchHnHiring(query), message: "Hacker News hiring thread" };
    case "adzuna":
    case "usajobs":
    case "jooble": {
      const fetchers = { adzuna: fetchAdzuna, usajobs: fetchUsaJobs, jooble: fetchJooble };
      const jobs = await fetchers[source](query);
      return {
        jobs,
        message: jobs.length > 0 ? "Official API" : "Official API returned nothing. Check the key, its quota, and the search.",
      };
    }
    case "greenhouse":
    case "lever":
    case "ashby":
    case "workable":
    case "smartrecruiters": {
      const targets = DEFAULT_ATS_TARGETS.filter((t) => t.ats === source);
      const settled = await Promise.allSettled(
        targets.map((t) => fetchAtsTarget(t, query))
      );
      const jobs = settled.flatMap((r) => (r.status === "fulfilled" ? r.value : []));
      return { jobs, message: `Scanned ${targets.length} verified ${source} boards` };
    }
    case "direct_website": {
      if (customUrls.length === 0) {
        return {
          jobs: [],
          message: "Provide one or more direct career URLs to extract live JSON-LD & ATS links.",
        };
      }
      const resList = await Promise.allSettled(
        customUrls.slice(0, 8).map((u) => scrapeDirectCareerUrl(u))
      );
      const jobs = resList.flatMap((r) => (r.status === "fulfilled" ? r.value.jobs : []));
      const errors = resList
        .map((r, i) => (r.status === "fulfilled" && r.value.error ? `${customUrls[i]}: ${r.value.error}` : ""))
        .filter(Boolean);
      return { jobs, message: errors.length ? `Skipped ${errors.join("; ")}` : undefined };
    }
    default:
      return {
        jobs: [],
        message: "Bot-protected on cloud; enable Local Playwright Worker or Bookmarklet.",
      };
  }
}

/** Keeps the whole run well inside the 60s function limit even if a source hangs. */
const CONNECTOR_DEADLINE_MS = 20_000;
const PLAYWRIGHT_DEADLINE_MS = 120_000;

function withDeadline<T>(work: Promise<T>, ms: number, label: string): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error(`${label} timed out after ${ms / 1000}s`)), ms);
  });
  return Promise.race([work, timeout]).finally(() => clearTimeout(timer));
}

export async function runUnifiedScrape(
  params: ScrapeRequestParams
): Promise<ScrapeRunResult> {
  const startedAt = Date.now();
  const customUrls = params.customUrls ?? [];
  // Keyed APIs (Adzuna, USAJobs, Jooble) join every run once their keys exist.
  const uniquePlatforms = Array.from(new Set([...params.platforms, ...configuredKeyedSources()]));
  const parsedQuery = parseSearchQuery(params.query);

  const cloudPlatforms = uniquePlatforms.filter(
    (p) =>
      !TIER2_PLAYWRIGHT_IDS.has(p) ||
      p === "idealist" ||
      p === "theladders"
  );

  const settled = await Promise.allSettled(
    cloudPlatforms.map(async (source) => {
      const t0 = Date.now();
      const meta = CONNECTOR_MAP.get(source);
      try {
        const res = await withDeadline(
          runSingleCloudConnector(source, params.query, customUrls),
          CONNECTOR_DEADLINE_MS,
          source
        );
        // Strict AND search across title/company/skills/description. Direct career URLs the
        // user pasted explicitly are always kept.
        const matched =
          source === "direct_website"
            ? res.jobs
            : res.jobs.filter((j) => matchesSearch(parsedQuery, jobSearchFields(j)));
        const fetchedNote =
          matched.length !== res.jobs.length
            ? `${matched.length} of ${res.jobs.length} fetched match "${params.query}"`
            : undefined;
        const emptyNote =
          res.jobs.length === 0 && !res.message
            ? "Source returned no listings (blocked, rate-limited or empty)"
            : undefined;
        return {
          source,
          sourceLabel: meta?.name || source,
          ok: matched.length > 0,
          count: matched.length,
          durationMs: Date.now() - t0,
          modeUsed: "cloud_http" as const,
          message: [res.message, fetchedNote, emptyNote].filter(Boolean).join(" • ") || undefined,
          jobs: matched,
        };
      } catch (err) {
        return {
          source,
          sourceLabel: meta?.name || source,
          ok: false,
          count: 0,
          durationMs: Date.now() - t0,
          modeUsed: "error" as const,
          message: err instanceof Error ? err.message : String(err),
          jobs: [] as JobListing[],
        };
      }
    })
  );

  const allJobs: JobListing[] = [];
  const connectorDiagnostics: ScrapeRunResult["connectorDiagnostics"] = [];

  for (const item of settled) {
    if (item.status === "fulfilled") {
      allJobs.push(...item.value.jobs);
      const { jobs: _drop, ...diag } = item.value;
      connectorDiagnostics.push(diag);
    }
  }

  const pwNeeded = uniquePlatforms.filter((p) => TIER2_PLAYWRIGHT_IDS.has(p));
  const isVercel = Boolean(process.env.VERCEL);

  if (pwNeeded.length > 0 && !isVercel && params.usePlaywrightOnLocal) {
    try {
      const { runPlaywrightForPlatforms } = await import(
        /* webpackIgnore: true */ "../../../worker/playwright-runner"
      );
      const pwRes = await withDeadline(
        runPlaywrightForPlatforms(pwNeeded, params.query),
        PLAYWRIGHT_DEADLINE_MS,
        "playwright"
      );
      allJobs.push(
        ...pwRes.jobs.filter((j) => matchesSearch(parsedQuery, jobSearchFields(j)))
      );
      for (const d of pwRes.diagnostics) {
        const meta = CONNECTOR_MAP.get(d.source);
        const existingIdx = connectorDiagnostics.findIndex(
          (x) => x.source === d.source
        );
        const nextDiag = {
          source: d.source,
          sourceLabel: meta?.name || d.source,
          ok: d.ok,
          count: d.count,
          durationMs: Date.now() - startedAt,
          modeUsed: "local_playwright" as const,
          message: d.message,
        };
        if (existingIdx >= 0) {
          if (d.ok || !connectorDiagnostics[existingIdx].ok) {
            connectorDiagnostics[existingIdx] = nextDiag;
          }
        } else {
          connectorDiagnostics.push(nextDiag);
        }
      }
    } catch (err) {
      for (const id of pwNeeded) {
        const meta = CONNECTOR_MAP.get(id);
        connectorDiagnostics.push({
          source: id,
          sourceLabel: meta?.name || id,
          ok: false,
          count: 0,
          durationMs: 0,
          modeUsed: "error",
          message: err instanceof Error ? err.message : String(err),
        });
      }
    }
  } else {
    for (const id of pwNeeded) {
      if (cloudPlatforms.includes(id)) continue;
      const meta = CONNECTOR_MAP.get(id);
      connectorDiagnostics.push({
        source: id,
        sourceLabel: meta?.name || id,
        ok: false,
        count: 0,
        durationMs: 0,
        modeUsed: "skipped",
        message: isVercel
          ? "Bot-protected on cloud; run `npm run worker` locally or use the 1-Click Bookmarklet to sync."
          : "Enable 'Local Playwright Worker' toggle to scrape this bot-protected board locally.",
      });
    }
  }

  return {
    jobs: deduplicateJobs(allJobs),
    connectorDiagnostics,
    ranAt: new Date().toISOString(),
  };
}
