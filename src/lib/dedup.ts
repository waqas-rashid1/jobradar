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

export function computeJobDedupKey(title: string, company: string): string {
  const normTitle = title
    .toLowerCase()
    .replace(/\(.*?\)/g, "")
    .replace(/\b(remote|worldwide|global|urgent|immediate)\b/g, "")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
  const normCompany = normalizeSlug(company);
  return `${normCompany}::${normTitle}`;
}

export function deduplicateJobs(jobs: JobListing[]): JobListing[] {
  const byKey = new Map<string, JobListing>();

  for (const job of jobs) {
    const key = job.dedupKey || computeJobDedupKey(job.title, job.company);
    const existing = byKey.get(key);
    if (!existing) {
      byKey.set(key, { ...job, dedupKey: key, alsoFoundOn: job.alsoFoundOn ?? [] });
      continue;
    }

    const existingWeight = TIER_WEIGHT[existing.verificationTier];
    const incomingWeight = TIER_WEIGHT[job.verificationTier];
    const combinedAlso = Array.from(
      new Set([...(existing.alsoFoundOn ?? []), existing.sourceLabel, job.sourceLabel])
    ).filter((s) => s !== (incomingWeight > existingWeight ? job.sourceLabel : existing.sourceLabel));

    if (incomingWeight > existingWeight) {
      byKey.set(key, {
        ...job,
        dedupKey: key,
        alsoFoundOn: combinedAlso,
        firstSeenAt:
          Date.parse(existing.firstSeenAt) < Date.parse(job.firstSeenAt)
            ? existing.firstSeenAt
            : job.firstSeenAt,
      });
    } else {
      byKey.set(key, {
        ...existing,
        alsoFoundOn: combinedAlso,
        salaryMin: existing.salaryMin ?? job.salaryMin,
        salaryMax: existing.salaryMax ?? job.salaryMax,
        salaryRaw: existing.salaryRaw ?? job.salaryRaw,
        publishedAt: existing.publishedAt ?? job.publishedAt,
      });
    }
  }

  return Array.from(byKey.values());
}
