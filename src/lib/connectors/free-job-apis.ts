import type { JobListing, PlatformId } from "@/types";
import { fetchJsonSafe } from "@/lib/connectors/http-utils";
import { normalizeRawJob } from "@/lib/normalizer";

/** Free job APIs. Working Nomads needs nothing; the others switch on when their key is set. */

function str(value: unknown): string {
  if (typeof value === "string") return value.trim();
  if (typeof value === "number" && Number.isFinite(value)) return String(value);
  return "";
}

function num(value: unknown): number | undefined {
  const n = typeof value === "string" ? Number(value.replace(/[^0-9.]/g, "")) : Number(value);
  return Number.isFinite(n) && n > 0 ? n : undefined;
}

// ---------------------------------------------------------------- Working Nomads (no key)

export function jobsFromWorkingNomads(data: unknown): JobListing[] {
  if (!Array.isArray(data)) return [];
  return (data as Array<Record<string, unknown>>)
    .filter((j) => str(j.title) && /^https?:\/\//i.test(str(j.url)))
    .map((j) => {
      const location = str(j.location);
      return normalizeRawJob({
        id: `workingnomads_${str(j.url)}`,
        title: str(j.title),
        company: str(j.company_name),
        source: "workingnomads",
        sourceLabel: "Working Nomads",
        sourceUrl: str(j.url),
        applyUrl: str(j.url),
        locationRaw: location,
        explicitWorkplace: "Remote",
        explicitWorldwide: /\b(anywhere|worldwide|global)\b/i.test(location),
        descriptionHtmlOrText: str(j.description),
        publishedRaw: str(j.pub_date) || null,
        verificationTier: "official_board",
        extraSkills: str(j.tags)
          .split(",")
          .map((t) => t.trim())
          .filter(Boolean)
          .slice(0, 8),
      });
    });
}

export async function fetchWorkingNomads(): Promise<JobListing[]> {
  const res = await fetchJsonSafe<unknown>("https://www.workingnomads.com/api/exposed_jobs/", 12_000);
  return res.ok ? jobsFromWorkingNomads(res.data) : [];
}

// ---------------------------------------------------------------- Adzuna (free key)

const ADZUNA_CURRENCY: Record<string, string> = {
  us: "USD",
  gb: "GBP",
  ca: "CAD",
  au: "AUD",
  nz: "NZD",
  in: "INR",
  sg: "SGD",
  za: "ZAR",
  br: "BRL",
  de: "EUR",
  fr: "EUR",
  nl: "EUR",
  it: "EUR",
  es: "EUR",
  at: "EUR",
  be: "EUR",
  pl: "PLN",
  ch: "CHF",
  mx: "MXN",
};

export function jobsFromAdzuna(data: unknown, country: string): JobListing[] {
  const rows = (data as { results?: Array<Record<string, unknown>> } | null)?.results;
  if (!Array.isArray(rows)) return [];
  const currency = ADZUNA_CURRENCY[country.toLowerCase()];
  return rows
    .filter((j) => str(j.title) && /^https?:\/\//i.test(str(j.redirect_url)))
    .map((j) => {
      // Adzuna fills in estimated pay when a posting has none; that is not the employer's number.
      const stated = str(j.salary_is_predicted) !== "1";
      const company = (j.company as { display_name?: unknown } | undefined)?.display_name;
      const location = (j.location as { display_name?: unknown } | undefined)?.display_name;
      return normalizeRawJob({
        id: `adzuna_${str(j.id)}`,
        title: str(j.title).replace(/<\/?strong>/gi, ""),
        company: str(company),
        source: "adzuna",
        sourceLabel: "Adzuna",
        sourceUrl: str(j.redirect_url),
        applyUrl: str(j.redirect_url),
        locationRaw: str(location),
        employmentTypeHint: [str(j.contract_time), str(j.contract_type)].filter(Boolean).join(" ") || null,
        salaryMin: stated ? num(j.salary_min) : undefined,
        salaryMax: stated ? num(j.salary_max) : undefined,
        salaryCurrency: stated && currency ? currency : undefined,
        salaryPeriod: "year",
        descriptionHtmlOrText: str(j.description),
        publishedRaw: str(j.created) || null,
        verificationTier: "aggregator",
      });
    });
}

export function adzunaConfigured(): boolean {
  return Boolean(process.env.ADZUNA_APP_ID && process.env.ADZUNA_APP_KEY);
}

export async function fetchAdzuna(query: string): Promise<JobListing[]> {
  const country = (process.env.ADZUNA_COUNTRY || "us").toLowerCase();
  const params = new URLSearchParams({
    app_id: process.env.ADZUNA_APP_ID || "",
    app_key: process.env.ADZUNA_APP_KEY || "",
    results_per_page: "50",
    sort_by: "date",
  });
  if (query.trim()) params.set("what", query.trim());
  const res = await fetchJsonSafe<unknown>(
    `https://api.adzuna.com/v1/api/jobs/${encodeURIComponent(country)}/search/1?${params.toString()}`,
    12_000
  );
  return res.ok ? jobsFromAdzuna(res.data, country) : [];
}

// ---------------------------------------------------------------- USAJobs (free key)

export function jobsFromUsaJobs(data: unknown): JobListing[] {
  const items = (data as { SearchResult?: { SearchResultItems?: Array<Record<string, unknown>> } } | null)
    ?.SearchResult?.SearchResultItems;
  if (!Array.isArray(items)) return [];
  return items
    .map((item) => item.MatchedObjectDescriptor as Record<string, unknown> | undefined)
    .filter((d): d is Record<string, unknown> => Boolean(d && str(d.PositionTitle)))
    .map((d) => {
      const pay = (Array.isArray(d.PositionRemuneration) ? d.PositionRemuneration[0] : null) as
        | Record<string, unknown>
        | null;
      const interval = str(pay?.RateIntervalCode).toLowerCase();
      const period: JobListing["salaryPeriod"] = interval.includes("hour")
        ? "hour"
        : interval.includes("month")
          ? "month"
          : interval.includes("year")
            ? "year"
            : "unknown";
      const location = str(d.PositionLocationDisplay);
      const apply = (Array.isArray(d.ApplyURI) ? str(d.ApplyURI[0]) : "") || str(d.PositionURI);
      const link = str(d.PositionURI) || apply;
      return normalizeRawJob({
        id: `usajobs_${str(d.PositionID) || link}`,
        title: str(d.PositionTitle),
        company: str(d.OrganizationName) || str(d.DepartmentName),
        source: "usajobs",
        sourceLabel: "USAJobs",
        sourceUrl: link,
        applyUrl: apply || link,
        locationRaw: location,
        explicitWorkplace: /\b(remote|telework)\b/i.test(location) ? "Remote" : null,
        country: "United States",
        salaryMin: pay ? num(pay.MinimumRange) : undefined,
        salaryMax: pay ? num(pay.MaximumRange) : undefined,
        salaryCurrency: pay ? "USD" : undefined,
        salaryPeriod: period,
        descriptionHtmlOrText: str(d.QualificationSummary),
        publishedRaw: str(d.PublicationStartDate) || null,
        verificationTier: "official_board",
      });
    });
}

export function usaJobsConfigured(): boolean {
  return Boolean(process.env.USAJOBS_API_KEY && process.env.USAJOBS_EMAIL);
}

export async function fetchUsaJobs(query: string): Promise<JobListing[]> {
  const params = new URLSearchParams({ ResultsPerPage: "50", SortField: "opendate", SortDirection: "desc" });
  if (query.trim()) params.set("Keyword", query.trim());
  const res = await fetchJsonSafe<unknown>(`https://data.usajobs.gov/api/search?${params.toString()}`, 12_000, {
    Host: "data.usajobs.gov",
    "User-Agent": process.env.USAJOBS_EMAIL || "",
    "Authorization-Key": process.env.USAJOBS_API_KEY || "",
  });
  return res.ok ? jobsFromUsaJobs(res.data) : [];
}

// ---------------------------------------------------------------- Jooble (free key)

export function jobsFromJooble(data: unknown): JobListing[] {
  const rows = (data as { jobs?: Array<Record<string, unknown>> } | null)?.jobs;
  if (!Array.isArray(rows)) return [];
  return rows
    .filter((j) => str(j.title) && /^https?:\/\//i.test(str(j.link)))
    .map((j) =>
      normalizeRawJob({
        id: `jooble_${str(j.id) || str(j.link)}`,
        title: str(j.title).replace(/<\/?b>/gi, ""),
        company: str(j.company),
        source: "jooble",
        sourceLabel: "Jooble",
        sourceUrl: str(j.link),
        applyUrl: str(j.link),
        locationRaw: str(j.location),
        employmentTypeHint: str(j.type) || null,
        salaryRaw: str(j.salary) || null,
        descriptionHtmlOrText: str(j.snippet),
        publishedRaw: str(j.updated) || null,
        verificationTier: "aggregator",
      })
    );
}

export function joobleConfigured(): boolean {
  return Boolean(process.env.JOOBLE_API_KEY);
}

export async function fetchJooble(query: string): Promise<JobListing[]> {
  try {
    const res = await fetch(`https://jooble.org/api/${encodeURIComponent(process.env.JOOBLE_API_KEY || "")}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ keywords: query.trim(), location: "", page: "1" }),
      signal: AbortSignal.timeout(12_000),
    });
    if (!res.ok) return [];
    return jobsFromJooble(await res.json());
  } catch {
    return [];
  }
}

// ---------------------------------------------------------------- shared

/** Sources that only run once their free API key is configured. Add new keyed sources here too. */
export const KEYED_SOURCES: PlatformId[] = ["adzuna", "usajobs", "jooble"];

/** Keyed sources that run automatically once their environment variables exist. */
export function configuredKeyedSources(): PlatformId[] {
  const out: PlatformId[] = [];
  if (adzunaConfigured()) out.push("adzuna");
  if (usaJobsConfigured()) out.push("usajobs");
  if (joobleConfigured()) out.push("jooble");
  return out;
}
