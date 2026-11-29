import type { JobFilterState, JobListing, LeadFilterState, AnnotationLead } from "@/types";
import { matchesFreshnessWindow } from "@/lib/freshness";
import { parseSkills, scoreJob } from "@/lib/work/match";
import { jobSearchFields, matchesSearch, parseSearchQuery, searchRelevance } from "@/lib/search";

export const DEFAULT_JOB_FILTERS: JobFilterState = {
  search: "",
  excludeKeywords: "",
  freshness: "all",
  // "published" = the time the employer/board posted it. "detected" is only when this scraper
  // first saw it, which makes old jobs look brand new right after a scrape.
  timestampMode: "published",
  sources: [],
  geoEligibility: [],
  onlyPakistanFriendly: false,
  workplaceTypes: [],
  roleCategories: [],
  employmentTypes: [],
  seniorities: [],
  onlyWithSalary: false,
  requiredSkills: [],
  verificationTiers: [],
  onlyAnnotationRelated: false,
  sortBy: "newest",
};

export const DEFAULT_LEAD_FILTERS: LeadFilterState = {
  search: "",
  freshness: "all",
  timestampMode: "either",
  modalities: [],
  signalTypes: [],
  minUrgency: 0,
  pipelineStatuses: [],
  onlyWithPublicEmail: false,
  onlyWithCareersOrContact: false,
  sortBy: "urgency_desc",
};

/** Yearly equivalent, or null when the period is unknown and the amount is too small to guess. */
export function annualizeAmount(value: number | undefined, period: JobListing["salaryPeriod"]): number | null {
  if (!value) return null;
  if (period === "hour") return value * 2080;
  if (period === "month") return value * 12;
  if (period === "year") return value;
  return value >= 10_000 ? value : null;
}

function annualizedSalary(job: JobListing): number {
  return annualizeAmount(job.salaryMax ?? job.salaryMin, job.salaryPeriod) ?? 0;
}

function escapeRegex(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

export function filterAndSortJobs(
  jobs: JobListing[],
  f: JobFilterState,
  nowMs: number = Date.now(),
  /** Comma/line separated skills of the signed-in person; enables the "My match" sort. */
  mySkills: string = ""
): JobListing[] {
  const parsedSearch = parseSearchQuery(f.search);
  const excludes = f.excludeKeywords
    .split(",")
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean)
    .map((ex) => new RegExp(`(^|[^a-z0-9])${escapeRegex(ex)}($|[^a-z0-9])`, "i"));
  const locationNeedle = (f.locationQuery || "").trim().toLowerCase();
  const hasSalaryBound = f.salaryMin !== undefined || f.salaryMax !== undefined;
  // Amounts in different currencies are not comparable, so a bound applies to one currency only.
  const boundCurrency = (f.salaryCurrency || "USD").toUpperCase();

  const filtered = jobs.filter((job) => {
    if (
      !matchesFreshnessWindow(
        job,
        f.freshness,
        f.timestampMode,
        nowMs,
        f.customSinceIso,
        f.customUntilIso
      )
    ) {
      return false;
    }
    if (f.sources.length > 0 && !f.sources.includes(job.source)) return false;
    if (f.geoEligibility.length > 0 && !f.geoEligibility.includes(job.geoEligibility)) return false;
    if (f.onlyPakistanFriendly && !job.pakistanEligible) return false;
    if (f.workplaceTypes.length > 0 && !f.workplaceTypes.includes(job.workplaceType)) return false;
    if (f.roleCategories.length > 0 && !f.roleCategories.includes(job.roleCategory)) return false;
    if (f.employmentTypes.length > 0 && !f.employmentTypes.includes(job.employmentType)) {
      return false;
    }
    if (f.seniorities.length > 0 && !f.seniorities.includes(job.seniority)) return false;
    if (f.verificationTiers.length > 0 && !f.verificationTiers.includes(job.verificationTier)) {
      return false;
    }
    if (f.onlyWithSalary && !job.salaryMin && !job.salaryMax) return false;
    if (f.onlyAnnotationRelated && !job.isAnnotationRelated) return false;

    if (f.salaryCurrency && job.salaryCurrency && job.salaryCurrency !== f.salaryCurrency) {
      return false;
    }
    if (hasSalaryBound) {
      if ((job.salaryCurrency || "").toUpperCase() !== boundCurrency) return false;
      const top = annualizeAmount(job.salaryMax ?? job.salaryMin, job.salaryPeriod);
      const bottom = annualizeAmount(job.salaryMin ?? job.salaryMax, job.salaryPeriod);
      if (top === null || bottom === null) return false;
      if (f.salaryMin !== undefined && top < f.salaryMin) return false;
      if (f.salaryMax !== undefined && bottom > f.salaryMax) return false;
    }
    if (locationNeedle) {
      const where = `${job.locationRaw} ${job.country || ""}`.toLowerCase();
      if (!where.includes(locationNeedle)) return false;
    }

    if (f.requiredSkills.length > 0) {
      const lowerSkills = job.skills.map((s) => s.toLowerCase());
      const haystack = `${job.title} ${job.descriptionSnippet}`.toLowerCase();
      const allPresent = f.requiredSkills.every(
        (req) =>
          lowerSkills.includes(req.toLowerCase()) || haystack.includes(req.toLowerCase())
      );
      if (!allPresent) return false;
    }

    if (!parsedSearch.empty && !matchesSearch(parsedSearch, jobSearchFields(job))) return false;
    if (excludes.length > 0) {
      const corpus = `${job.title} ${job.company} ${job.locationRaw} ${job.skills.join(" ")} ${job.descriptionSnippet}`;
      if (excludes.some((ex) => ex.test(corpus))) return false;
    }
    return true;
  });

  const relevance = new Map<string, number>();
  if (f.sortBy === "relevance" && !parsedSearch.empty) {
    for (const job of filtered) {
      relevance.set(job.id, searchRelevance(parsedSearch, jobSearchFields(job)));
    }
  }
  const skillList = f.sortBy === "my_match" ? parseSkills(mySkills) : [];
  const fit = new Map<string, number>();
  if (skillList.length > 0) for (const job of filtered) fit.set(job.id, scoreJob(job, skillList).score);
  const sorted = [...filtered];
  sorted.sort((a, b) => {
    if (fit.size > 0) {
      const diff = (fit.get(b.id) ?? 0) - (fit.get(a.id) ?? 0);
      if (diff !== 0) return diff;
    }
    if (f.sortBy === "relevance" && relevance.size > 0) {
      const diff = (relevance.get(b.id) ?? 0) - (relevance.get(a.id) ?? 0);
      if (diff !== 0) return diff;
    }
    if (f.sortBy === "salary_desc") {
      const diff = annualizedSalary(b) - annualizedSalary(a);
      if (diff !== 0) return diff;
    } else if (f.sortBy === "geo_confidence") {
      const diff = b.geoConfidence - a.geoConfidence;
      if (diff !== 0) return diff;
    } else if (f.sortBy === "company_asc") {
      const diff = a.company.localeCompare(b.company, "en");
      if (diff !== 0) return diff;
    }
    // Rank by the real posted time. Jobs with no posted date go last (their "first seen" time is
    // just when we scraped them, so it must not push them above genuinely new postings).
    const ta = a.publishedAt ? Date.parse(a.publishedAt) : Number.NEGATIVE_INFINITY;
    const tb = b.publishedAt ? Date.parse(b.publishedAt) : Number.NEGATIVE_INFINITY;
    if (ta !== tb) return tb - ta;
    const seen = Date.parse(b.firstSeenAt) - Date.parse(a.firstSeenAt);
    if (seen) return seen;
    // Stable, deterministic order so the list doesn't reshuffle between renders.
    return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
  });
  return sorted;
}

export function filterAndSortLeads(
  leads: AnnotationLead[],
  f: LeadFilterState,
  nowMs: number = Date.now()
): AnnotationLead[] {
  const parsedLeadSearch = parseSearchQuery(f.search);
  const filtered = leads.filter((lead) => {
    if (!matchesFreshnessWindow(lead, f.freshness, f.timestampMode, nowMs)) return false;
    if (f.modalities.length > 0 && !f.modalities.some((m) => lead.modalities.includes(m))) {
      return false;
    }
    if (f.signalTypes.length > 0 && !f.signalTypes.some((s) => lead.signalTypes.includes(s))) {
      return false;
    }
    if (lead.urgencyScore < f.minUrgency) return false;
    if (f.pipelineStatuses.length > 0 && !f.pipelineStatuses.includes(lead.pipelineStatus)) {
      return false;
    }
    if (f.onlyWithPublicEmail && lead.publicEmails.length === 0) return false;
    if (f.onlyWithCareersOrContact && !lead.careersUrl && !lead.contactUrl) return false;
    if (!parsedLeadSearch.empty) {
      const ok = matchesSearch(parsedLeadSearch, {
        title: lead.companyName,
        company: lead.companyDomain,
        skills: lead.modalities,
        location: lead.industry || "",
        description: lead.signalEvidence.join(" "),
      });
      if (!ok) return false;
    }
    return true;
  });

  const sorted = [...filtered];
  sorted.sort((a, b) => {
    let diff = 0;
    if (f.sortBy === "company_asc") diff = a.companyName.localeCompare(b.companyName, "en");
    else if (f.sortBy === "newest") {
      diff =
        Date.parse(b.publishedAt || b.firstSeenAt) - Date.parse(a.publishedAt || a.firstSeenAt);
    } else diff = b.urgencyScore - a.urgencyScore;
    if (diff) return diff;
    return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
  });
  return sorted;
}

function escapeCsvCell(val: unknown): string {
  let str = String(val ?? "");
  // Spreadsheet apps execute cells starting with these characters as formulas.
  if (/^[=+\-@\t\r]/.test(str)) str = `'${str}`;
  if (/[",\n\r]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export function jobsToCsv(jobs: JobListing[], delimiter: "," | "\t" = ","): string {
  const headers = [
    "Title",
    "Company",
    "Source",
    "GeoEligibility",
    "PakistanEligible",
    "WorkplaceType",
    "Location",
    "RoleCategory",
    "EmploymentType",
    "Seniority",
    "SalaryMin",
    "SalaryMax",
    "SalaryCurrency",
    "SalaryPeriod",
    "Skills",
    "PublishedAt",
    "TimestampPrecision",
    "FirstSeenAt",
    "ApplyURL",
    "SourceURL",
    "GeoEvidence",
  ];
  const rows = jobs.map((j) =>
    [
      j.title,
      j.company,
      j.sourceLabel,
      j.geoEligibility,
      j.pakistanEligible ? "Yes" : "No",
      j.workplaceType,
      j.locationRaw,
      j.roleCategory,
      j.employmentType,
      j.seniority,
      j.salaryMin ?? "",
      j.salaryMax ?? "",
      j.salaryCurrency ?? "",
      j.salaryPeriod ?? "",
      j.skills.join("; "),
      j.publishedAt ?? "",
      j.timestampPrecision,
      j.firstSeenAt,
      j.applyUrl,
      j.sourceUrl,
      j.geoEvidence,
    ]
      .map((cell) => (delimiter === "\t" ? String(cell ?? "").replace(/[\t\r\n]+/g, " ") : escapeCsvCell(cell)))
      .join(delimiter)
  );
  return [headers.join(delimiter), ...rows].join("\n");
}

export function leadsToCsv(leads: AnnotationLead[]): string {
  const headers = [
    "Company",
    "Domain",
    "UrgencyScore",
    "Modalities",
    "Signals",
    "PipelineStatus",
    "PublicEmails",
    "WebsiteURL",
    "CareersURL",
    "ContactURL",
    "LinkedInURL",
    "GitHubURL",
    "HuggingFaceURL",
    "Evidence",
    "FirstSeenAt",
  ];
  const rows = leads.map((l) =>
    [
      l.companyName,
      l.companyDomain,
      l.urgencyScore,
      l.modalities.join("; "),
      l.signalTypes.join("; "),
      l.pipelineStatus,
      l.publicEmails.join("; "),
      l.websiteUrl,
      l.careersUrl ?? "",
      l.contactUrl ?? "",
      l.linkedinUrl ?? "",
      l.githubUrl ?? "",
      l.huggingfaceUrl ?? "",
      l.signalEvidence.join(" | "),
      l.firstSeenAt,
    ]
      .map(escapeCsvCell)
      .join(",")
  );
  return [headers.join(","), ...rows].join("\n");
}
