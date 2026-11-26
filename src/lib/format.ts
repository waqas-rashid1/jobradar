import type { JobListing } from "@/types";

const PERIOD_SUFFIX: Record<string, string> = { year: "/yr", month: "/mo", hour: "/hr" };

/** Fixed locale so the same salary renders identically on every machine and during SSR. */
const NUMBER_FORMAT = new Intl.NumberFormat("en-US", { maximumFractionDigits: 2 });

export function formatSalary(
  job: Pick<JobListing, "salaryMin" | "salaryMax" | "salaryCurrency" | "salaryPeriod">
): string {
  const { salaryMin: min, salaryMax: max } = job;
  if (!min && !max) return "";
  const range =
    min && max && min !== max
      ? `${NUMBER_FORMAT.format(min)}–${NUMBER_FORMAT.format(max)}`
      : min && !max
        ? `from ${NUMBER_FORMAT.format(min)}`
        : !min && max
          ? `up to ${NUMBER_FORMAT.format(max)}`
          : NUMBER_FORMAT.format((min || max) as number);
  const currency = job.salaryCurrency || "(currency not stated)";
  const suffix = PERIOD_SUFFIX[job.salaryPeriod || ""] || "";
  return `${currency} ${range}${suffix}`;
}
