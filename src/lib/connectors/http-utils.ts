import * as cheerio from "cheerio";
import type { PlatformId, VerificationTier } from "@/types";
import { normalizeRawJob, type RawJobInput } from "@/lib/normalizer";
import { fetchPublicText } from "@/lib/net/public-fetch";
import type { JobListing } from "@/types";

const BROWSER_HEADERS = {
  "User-Agent":
    "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
  Accept: "text/html,application/xhtml+xml,application/json;q=0.9,*/*;q=0.8",
  "Accept-Language": "en-US,en;q=0.9",
};

export async function fetchTextSafe(
  url: string,
  timeoutMs: number = 8_500,
  extraHeaders?: Record<string, string>
): Promise<{ ok: boolean; status: number; text: string; finalUrl: string }> {
  try {
    const res = await fetch(url, {
      headers: { ...BROWSER_HEADERS, ...extraHeaders },
      redirect: "follow",
      signal: AbortSignal.timeout(timeoutMs),
    });
    const text = await res.text();
    return { ok: res.ok, status: res.status, text, finalUrl: res.url || url };
  } catch {
    return { ok: false, status: 0, text: "", finalUrl: url };
  }
}

export async function fetchJsonSafe<T = unknown>(
  url: string,
  timeoutMs: number = 8_500,
  extraHeaders?: Record<string, string>
): Promise<{ ok: boolean; status: number; data: T | null }> {
  try {
    const res = await fetch(url, {
      headers: {
        ...BROWSER_HEADERS,
        Accept: "application/json,text/plain,*/*",
        ...extraHeaders,
      },
      redirect: "follow",
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (!res.ok) return { ok: false, status: res.status, data: null };
    const data = (await res.json()) as T;
    return { ok: true, status: res.status, data };
  } catch {
    return { ok: false, status: 0, data: null };
  }
}

interface JsonLdJobPosting {
  "@type"?: string | string[];
  title?: string;
  name?: string;
  description?: string;
  datePosted?: string;
  validThrough?: string;
  employmentType?: string | string[];
  jobLocationType?: string;
  url?: string;
  hiringOrganization?: {
    name?: string;
    sameAs?: string;
  };
  jobLocation?:
    | {
        address?: {
          addressLocality?: string;
          addressRegion?: string;
          addressCountry?: string | { name?: string };
        };
      }
    | Array<{
        address?: {
          addressLocality?: string;
          addressRegion?: string;
          addressCountry?: string | { name?: string };
        };
      }>;
  applicantLocationRequirements?:
    | { name?: string }
    | Array<{ name?: string }>;
  baseSalary?: {
    currency?: string;
    value?: {
      minValue?: number;
      maxValue?: number;
      value?: number;
      unitText?: string;
    };
  };
}

function collectJobPostings(node: unknown, out: JsonLdJobPosting[]): void {
  if (!node || typeof node !== "object") return;
  if (Array.isArray(node)) {
    for (const item of node) collectJobPostings(item, out);
    return;
  }
  const obj = node as Record<string, unknown>;
  const t = obj["@type"];
  const isJob =
    t === "JobPosting" || (Array.isArray(t) && t.includes("JobPosting"));
  if (isJob) {
    out.push(obj as unknown as JsonLdJobPosting);
  }
  if (obj["@graph"]) collectJobPostings(obj["@graph"], out);
  if (obj.itemListElement) collectJobPostings(obj.itemListElement, out);
}

export function extractJsonLdJobs(
  html: string,
  pageUrl: string,
  source: PlatformId,
  sourceLabel: string,
  verificationTier: VerificationTier = "official_board"
): JobListing[] {
  const $ = cheerio.load(html);
  const postings: JsonLdJobPosting[] = [];

  $('script[type="application/ld+json"]').each((_, el) => {
    const raw = $(el).contents().text().trim();
    if (!raw) return;
    try {
      const parsed = JSON.parse(raw);
      collectJobPostings(parsed, postings);
    } catch {
      // Ignore malformed script blocks
    }
  });

  const jobs: JobListing[] = [];
  for (const p of postings) {
    const title = p.title || p.name;
    if (!title) continue;
    // A job board's own hostname is not the employer; only a direct career site can stand in.
    const company =
      p.hiringOrganization?.name ||
      (source === "direct_website" ? new URL(pageUrl).hostname.replace(/^www\./, "") : "");
    const locObj = Array.isArray(p.jobLocation) ? p.jobLocation[0] : p.jobLocation;
    const countryVal = locObj?.address?.addressCountry;
    const countryStr =
      typeof countryVal === "string" ? countryVal : countryVal?.name || "";
    const locParts = [
      locObj?.address?.addressLocality,
      locObj?.address?.addressRegion,
      countryStr,
    ].filter(Boolean);

    const applicantReqs = Array.isArray(p.applicantLocationRequirements)
      ? p.applicantLocationRequirements.map((a) => a.name).filter(Boolean).join(", ")
      : p.applicantLocationRequirements?.name || "";

    const isTelecommute =
      (p.jobLocationType || "").toUpperCase() === "TELECOMMUTE";
    const locationRaw = [
      isTelecommute ? "Remote" : "",
      locParts.join(", "),
      applicantReqs ? `Eligible: ${applicantReqs}` : "",
    ]
      .filter(Boolean)
      .join(" • ");

    const salaryVal = p.baseSalary?.value;
    const unit = (salaryVal?.unitText || "").toLowerCase();
    const period: JobListing["salaryPeriod"] = unit.includes("hour")
      ? "hour"
      : unit.includes("month")
      ? "month"
      : unit.includes("year")
      ? "year"
      : undefined;

    jobs.push(
      normalizeRawJob({
        title,
        company,
        companyDomain: p.hiringOrganization?.sameAs,
        source,
        sourceLabel,
        sourceUrl: p.url || pageUrl,
        applyUrl: p.url || pageUrl,
        locationRaw: locationRaw || (isTelecommute ? "Remote" : ""),
        country: countryStr || undefined,
        explicitWorkplace: isTelecommute ? "Remote" : null,
        employmentTypeHint: Array.isArray(p.employmentType)
          ? p.employmentType[0]
          : p.employmentType,
        salaryMin: salaryVal?.minValue ?? salaryVal?.value,
        salaryMax: salaryVal?.maxValue ?? salaryVal?.value,
        salaryCurrency: p.baseSalary?.currency,
        salaryPeriod: period,
        descriptionHtmlOrText: p.description || "",
        publishedRaw: p.datePosted,
        verificationTier,
      })
    );
  }
  return jobs;
}

export async function scrapeDirectCareerUrl(targetUrl: string): Promise<{
  jobs: JobListing[];
  detectedAtsLinks: string[];
  error?: string;
}> {
  const res = await fetchPublicText(targetUrl, 10_000);
  if (!res.ok || !res.text) return { jobs: [], detectedAtsLinks: [], error: res.error || `HTTP ${res.status}` };

  const hostname = new URL(res.finalUrl).hostname.replace(/^www\./, "");
  const jsonLdJobs = extractJsonLdJobs(
    res.text,
    res.finalUrl,
    "direct_website",
    `Direct (${hostname})`,
    "direct_ats"
  );

  const $ = cheerio.load(res.text);
  const detectedAtsLinks = new Set<string>();
  const linkJobs: RawJobInput[] = [];

  $("a[href]").each((_, el) => {
    const href = ($(el).attr("href") || "").trim();
    if (!href) return;
    let absUrl = href;
    try {
      absUrl = new URL(href, res.finalUrl).toString();
    } catch {
      return;
    }

    if (
      /(boards\.greenhouse\.io|jobs\.lever\.co|jobs\.ashbyhq\.com|apply\.workable\.com|jobs\.smartrecruiters\.com)/i.test(
        absUrl
      )
    ) {
      detectedAtsLinks.add(absUrl);
    }

    const linkText = $(el).text().replace(/\s+/g, " ").trim();
    if (
      jsonLdJobs.length === 0 &&
      linkText.length >= 6 &&
      linkText.length <= 120 &&
      /\/(jobs?|careers?|openings?|positions?|roles?)\//i.test(absUrl) &&
      !/\b(login|sign in|privacy|terms|cookie|about|contact)\b/i.test(linkText)
    ) {
      linkJobs.push({
        title: linkText,
        company: hostname,
        companyDomain: `https://${hostname}`,
        source: "direct_website",
        sourceLabel: `Direct (${hostname})`,
        sourceUrl: absUrl,
        applyUrl: absUrl,
        locationRaw: "",
        descriptionHtmlOrText: $(el).closest("li,div,tr,article").text().slice(0, 500),
        verificationTier: "direct_ats",
      });
    }
  });

  const combined =
    jsonLdJobs.length > 0
      ? jsonLdJobs
      : linkJobs.slice(0, 40).map((r) => normalizeRawJob(r));

  return {
    jobs: combined,
    detectedAtsLinks: Array.from(detectedAtsLinks),
  };
}
