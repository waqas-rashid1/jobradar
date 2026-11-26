import type { JobListing, VerificationTier } from "@/types";

const TIER_WEIGHT: Record<VerificationTier, number> = {
  direct_ats: 4,
  official_board: 3,
  browser_capture: 2,
  aggregator: 1,
};

export function normalizeSlug(value: string): string {
  return value
    .toLowerCase()
    .replace(/\b(inc|llc|ltd|corp|co|gmbh|plc|technologies|tech|solutions)\b/g, "")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

/** Company identity that ignores spacing and legal suffixes ("United Media" == "Unitedmedia Inc"). */
export function companyKey(value: string): string {
  return normalizeSlug(value).replace(/\s+/g, "");
}

const PLACE_TOKENS =
  /\b(united states|usa|us|canada|mexico|brazil|argentina|colombia|uk|united kingdom|ireland|germany|france|spain|portugal|italy|netherlands|poland|sweden|india|pakistan|singapore|philippines|australia|japan|europe|emea|apac|latam|americas|worldwide|anywhere)\b/g;

/** Coarse location bucket so "Data Analyst - Germany" and "Data Analyst - Brazil" stay separate. */
function locationBucket(locationRaw: string): string {
  const found = (locationRaw.toLowerCase().match(PLACE_TOKENS) || []).map((t) =>
    t === "usa" || t === "united states" ? "us" : t === "united kingdom" ? "uk" : t
  );
  return Array.from(new Set(found)).sort().join("+");
}

export function computeJobDedupKey(
  title: string,
  company: string,
  locationRaw: string = "",
  sourceUrl: string = ""
): string {
  const normTitle = title
    .toLowerCase()
    .replace(/\(.*?\)/g, "")
    .replace(/\b(remote|worldwide|global|urgent|immediate)\b/g, "")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
  const normCompany = companyKey(company);
  // Without a real company name, identical titles from different employers must not merge.
  const identity = normCompany && normCompany !== "companynotlisted" ? normCompany : `url:${sourceUrl}`;
  return `${identity}::${normTitle}::${locationBucket(locationRaw)}`;
}

function earliest(a: string, b: string): string {
  const ta = Date.parse(a);
  const tb = Date.parse(b);
  if (Number.isNaN(ta)) return b;
  if (Number.isNaN(tb)) return a;
  return ta <= tb ? a : b;
}

function salaryOf(job: JobListing) {
  return {
    salaryMin: job.salaryMin,
    salaryMax: job.salaryMax,
    salaryCurrency: job.salaryCurrency,
    salaryPeriod: job.salaryPeriod,
    salaryRaw: job.salaryRaw,
  };
}

export function deduplicateJobs(jobs: JobListing[]): JobListing[] {
  const byKey = new Map<string, JobListing>();

  for (const job of jobs) {
    const key =
      job.dedupKey && job.dedupKey.split("::").length === 3
        ? job.dedupKey
        : computeJobDedupKey(job.title, job.company, job.locationRaw, job.sourceUrl);
    const existing = byKey.get(key);
    if (!existing) {
      byKey.set(key, { ...job, dedupKey: key, alsoFoundOn: job.alsoFoundOn ?? [] });
      continue;
    }

    const existingWeight = TIER_WEIGHT[existing.verificationTier] ?? 0;
    const incomingWeight = TIER_WEIGHT[job.verificationTier] ?? 0;
    const winner = incomingWeight > existingWeight ? job : existing;
    const loser = winner === job ? existing : job;
    const alsoFoundOn = Array.from(
      new Set([...(existing.alsoFoundOn ?? []), ...(job.alsoFoundOn ?? []), existing.sourceLabel, job.sourceLabel])
    ).filter((s) => s !== winner.sourceLabel);
    const hasSalary = (j: JobListing) => Boolean(j.salaryMin || j.salaryMax);

    byKey.set(key, {
      ...winner,
      dedupKey: key,
      alsoFoundOn,
      // Salary fields travel together so a USD min is never paired with a PKR max.
      ...(hasSalary(winner) ? salaryOf(winner) : hasSalary(loser) ? salaryOf(loser) : {}),
      publishedAt: winner.publishedAt ?? loser.publishedAt,
      timestampPrecision: winner.publishedAt ? winner.timestampPrecision : loser.timestampPrecision,
      // Re-sent copies (stream reconnects, re-scrapes) must not reset when we first saw a job.
      firstSeenAt: earliest(existing.firstSeenAt, job.firstSeenAt),
      // Keep user edits (LLM re-audit) made on the copy that was already on screen.
      ...(existing.geoEvidence.startsWith("[Audited]")
        ? {
            geoEligibility: existing.geoEligibility,
            pakistanEligible: existing.pakistanEligible,
            geoEvidence: existing.geoEvidence,
            geoConfidence: existing.geoConfidence,
          }
        : {}),
    });
  }

  return Array.from(byKey.values());
}
