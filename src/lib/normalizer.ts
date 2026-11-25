import type {
  EmploymentType,
  JobListing,
  PlatformId,
  VerificationTier,
} from "@/types";
import { classifyGeoEligibility } from "@/lib/classifiers/geo-eligibility";
import {
  classifyRoleCategory,
  detectAnnotationNeed,
  detectEmploymentType,
  detectSeniority,
  extractSkills,
  parseSalaryRange,
} from "@/lib/classifiers/role-and-skills";
import { computeJobDedupKey } from "@/lib/dedup";
import { parseSourceTimestamp } from "@/lib/freshness";

export interface RawJobInput {
  id?: string;
  title: string;
  company: string;
  companyDomain?: string;
  source: PlatformId;
  sourceLabel: string;
  sourceUrl: string;
  applyUrl?: string;
  atsType?: string;
  locationRaw?: string;
  country?: string;
  explicitWorkplace?: string | null;
  explicitWorldwide?: boolean;
  employmentTypeHint?: EmploymentType | string | null;
  salaryMin?: number;
  salaryMax?: number;
  salaryCurrency?: string;
  salaryPeriod?: JobListing["salaryPeriod"];
  salaryRaw?: string | null;
  descriptionHtmlOrText?: string;
  publishedRaw?: string | number | Date | null;
  firstSeenAt?: string;
  verificationTier: VerificationTier;
  companyStage?: string;
  companySize?: string;
  hasVisaSponsorship?: boolean;
  extraSkills?: string[];
}

export function stripHtml(raw: string): string {
  return raw
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/\s+/g, " ")
    .trim();
}

function stableHash(input: string): string {
  let hash = 2166136261;
  for (let i = 0; i < input.length; i++) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 0).toString(36);
}

export function normalizeRawJob(raw: RawJobInput, nowMs: number = Date.now()): JobListing {
  const title = raw.title.trim();
  const company = raw.company.trim() || "Unknown Company";
  const locationRaw = (raw.locationRaw || "").trim();
  const descPlain = stripHtml(raw.descriptionHtmlOrText || "");
  const combined = `${title}\n${locationRaw}\n${descPlain}`;

  const geo = classifyGeoEligibility({
    title,
    locationRaw,
    description: descPlain,
    explicitWorkplace: raw.explicitWorkplace,
    explicitWorldwide: raw.explicitWorldwide,
  });

  const ts = parseSourceTimestamp(raw.publishedRaw, nowMs);
  const nowIso = new Date(nowMs).toISOString();
  const firstSeenAt = raw.firstSeenAt || nowIso;

  const parsedSalary =
    raw.salaryMin || raw.salaryMax
      ? {
          salaryMin: raw.salaryMin,
          salaryMax: raw.salaryMax,
          salaryCurrency: raw.salaryCurrency || "USD",
          salaryPeriod: raw.salaryPeriod || "year",
          salaryRaw: raw.salaryRaw || undefined,
        }
      : parseSalaryRange(raw.salaryRaw || descPlain.slice(0, 1200));

  const skills = Array.from(
    new Set([...(raw.extraSkills ?? []), ...extractSkills(combined)])
  ).slice(0, 14);

  const annotationCheck = detectAnnotationNeed(title, descPlain);
  const roleCategory = classifyRoleCategory(title, descPlain);
  const employmentType = detectEmploymentType(combined, raw.employmentTypeHint);
  const seniority = detectSeniority(title, descPlain);
  const dedupKey = computeJobDedupKey(title, company);
  const id =
    raw.id ||
    `${raw.source}_${stableHash(`${raw.source}|${raw.sourceUrl}|${title}|${company}`)}`;

  return {
    id,
    dedupKey,
    title,
    company,
    companyDomain: raw.companyDomain,
    source: raw.source,
    sourceLabel: raw.sourceLabel,
    alsoFoundOn: [],
    sourceUrl: raw.sourceUrl,
    applyUrl: raw.applyUrl || raw.sourceUrl,
    atsType: raw.atsType,
    locationRaw: locationRaw || "Remote / Unspecified",
    country: raw.country,
    workplaceType: geo.workplaceType,
    geoEligibility: geo.geoEligibility,
    geoEvidence: geo.geoEvidence,
    geoConfidence: geo.geoConfidence,
    pakistanEligible: geo.pakistanEligible,
    roleCategory,
    employmentType,
    seniority,
    salaryMin: parsedSalary.salaryMin,
    salaryMax: parsedSalary.salaryMax,
    salaryCurrency: parsedSalary.salaryCurrency,
    salaryPeriod: parsedSalary.salaryPeriod,
    salaryRaw: parsedSalary.salaryRaw,
    skills,
    descriptionSnippet: descPlain.slice(0, 280),
    descriptionFull: descPlain.slice(0, 8000),
    publishedAt: ts.publishedAt,
    timestampPrecision: ts.precision,
    firstSeenAt,
    scrapedAt: nowIso,
    verificationTier: raw.verificationTier,
    companyStage: raw.companyStage,
    companySize: raw.companySize,
    hasVisaSponsorship:
      raw.hasVisaSponsorship ?? /\bvisa\s+sponsorship\b/i.test(descPlain),
    isAnnotationRelated: annotationCheck.isAnnotationRelated,
  };
}
