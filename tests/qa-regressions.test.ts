import { describe, expect, it } from "vitest";
import { classifyGeoEligibility } from "@/lib/classifiers/geo-eligibility";
import { isAnnotationRole, parseSalaryRange } from "@/lib/classifiers/role-and-skills";
import { parseClipMessage } from "@/lib/clip-receiver";
import { computeJobDedupKey, deduplicateJobs } from "@/lib/dedup";
import { DEFAULT_JOB_FILTERS, filterAndSortJobs, jobsToCsv } from "@/lib/filters";
import { formatSalary } from "@/lib/format";
import {
  formatPostedAge,
  matchesFreshnessWindow,
  parseFreshnessFromText,
  parseSourceTimestamp,
} from "@/lib/freshness";
import { companyFromHnJobTitle } from "@/lib/leads/annotation-discovery";
import { mergeLeads } from "@/lib/leads/merge";
import { parseQueryDeterministic, sanitizeLlmFilterPatch } from "@/lib/llm/router";
import { isPrivateAddress } from "@/lib/net/public-fetch";
import { safeHref, safeHttpUrl } from "@/lib/net/safe-url";
import { normalizeRawJob } from "@/lib/normalizer";
import { preserveLeadUserFields } from "@/lib/storage/server-db";
import type { AnnotationLead, JobListing } from "@/types";

const NOW = Date.parse("2026-11-26T12:00:00Z");

function job(overrides: Partial<Parameters<typeof normalizeRawJob>[0]> = {}): JobListing {
  return normalizeRawJob(
    {
      title: "Business Analyst",
      company: "Acme",
      source: "greenhouse",
      sourceLabel: "Greenhouse",
      sourceUrl: "https://boards.greenhouse.io/acme/jobs/1",
      locationRaw: "Remote - Worldwide",
      descriptionHtmlOrText: "Analyse things.",
      publishedRaw: "2026-11-26T11:30:00Z",
      verificationTier: "direct_ats",
      ...overrides,
    },
    NOW
  );
}

function lead(overrides: Partial<AnnotationLead> = {}): AnnotationLead {
  return {
    id: "lead_a",
    companyName: "Acme AI",
    companyDomain: "acme.ai",
    websiteUrl: "https://acme.ai",
    publicEmails: [],
    modalities: [],
    signalTypes: ["yc_ai_startup"],
    signalEvidence: ["YC W25"],
    urgencyScore: 35,
    activeRoles: [],
    publishedAt: null,
    timestampPrecision: "unknown",
    firstSeenAt: "2026-11-20T00:00:00Z",
    pipelineStatus: "new",
    ...overrides,
  };
}

describe("salary parsing does not invent pay", () => {
  it("ignores funding, headcount, years and percentages", () => {
    expect(parseSalaryRange("We raised $50M in Series B funding").salaryMin).toBeUndefined();
    expect(parseSalaryRange("Join 500+ employees across 30 countries").salaryMin).toBeUndefined();
    expect(parseSalaryRange("Founded in 2019, growing 40% yearly").salaryMin).toBeUndefined();
    expect(parseSalaryRange("ISO 27001 and SOC 2 certified").salaryMin).toBeUndefined();
  });

  it("parses real ranges with a shared k suffix", () => {
    const s = parseSalaryRange("Salary: $80-100k per year");
    expect(s.salaryMin).toBe(80_000);
    expect(s.salaryMax).toBe(100_000);
    expect(s.salaryCurrency).toBe("USD");
    expect(s.salaryPeriod).toBe("year");
  });

  it("treats a PKR figure without a period as monthly", () => {
    const s = parseSalaryRange("Compensation: PKR 250,000 - 350,000");
    expect(s.salaryCurrency).toBe("PKR");
    expect(s.salaryPeriod).toBe("month");
  });

  it("does not default a missing currency to USD", () => {
    const j = job({ salaryMin: 50_000, salaryMax: 70_000 });
    expect(j.salaryCurrency).toBeUndefined();
  });
});

describe("geo eligibility", () => {
  it("does not mark a US-only role as worldwide", () => {
    const g = classifyGeoEligibility({
      title: "Analyst",
      locationRaw: "Remote",
      description: "Remote within the US only. Must reside in the United States.",
    });
    expect(g.pakistanEligible).toBe(false);
  });

  it("treats a named city as restricted rather than worldwide", () => {
    const g = classifyGeoEligibility({ title: "Analyst", locationRaw: "Berlin, Germany", description: "" });
    expect(g.geoEligibility).toBe("country_restricted");
  });

  it("accepts 'Anywhere in the world' as worldwide", () => {
    const g = classifyGeoEligibility({
      title: "Analyst",
      locationRaw: "Anywhere in the world",
      description: "",
    });
    expect(g.geoEligibility).toBe("worldwide");
    expect(g.pakistanEligible).toBe(true);
  });

  it("leaves plain 'Remote' unclear instead of guessing worldwide", () => {
    const g = classifyGeoEligibility({ title: "Analyst", locationRaw: "Remote", description: "Great team." });
    expect(g.geoEligibility).toBe("unclear");
    expect(g.pakistanEligible).toBe(false);
  });

  it("does not count EMEA alone as Pakistan-eligible", () => {
    const g = classifyGeoEligibility({ title: "Analyst", locationRaw: "Remote - EMEA", description: "" });
    expect(g.pakistanEligible).toBe(false);
  });

  it("does not flag 'contact us' as a US restriction", () => {
    const g = classifyGeoEligibility({
      title: "Analyst",
      locationRaw: "Worldwide",
      description: "Questions? contact us only via the form.",
    });
    expect(g.geoEligibility).toBe("worldwide");
  });
});

describe("source timestamps", () => {
  it("parses plural relative ages", () => {
    const r = parseSourceTimestamp("3 days ago", NOW);
    expect(r.publishedAt).toBe(new Date(NOW - 3 * 86_400_000).toISOString());
    expect(parseSourceTimestamp("2 hours ago", NOW).publishedAt).toBe(
      new Date(NOW - 2 * 3_600_000).toISOString()
    );
  });

  it("clamps future dates instead of showing negative ages", () => {
    const r = parseSourceTimestamp("2027-06-01T00:00:00Z", NOW);
    expect(Date.parse(r.publishedAt!)).toBeLessThanOrEqual(NOW);
  });

  it("does not let a day-precision date pass a sub-minute window", () => {
    const item = { publishedAt: new Date(NOW).toISOString(), firstSeenAt: new Date(NOW).toISOString(), timestampPrecision: "day" as const };
    expect(matchesFreshnessWindow(item, "lt_1m", "published", NOW)).toBe(false);
    expect(formatPostedAge(item.publishedAt, "day", NOW)).toBe("today");
  });

  it("does not revive old postings in Either mode", () => {
    const item = {
      publishedAt: new Date(NOW - 30 * 86_400_000).toISOString(),
      firstSeenAt: new Date(NOW - 1_000).toISOString(),
      timestampPrecision: "second" as const,
    };
    expect(matchesFreshnessWindow(item, "lt_1h", "either", NOW)).toBe(false);
  });

  it("understands longer spans as custom windows", () => {
    const f = parseFreshnessFromText("posted in the last 2 weeks");
    expect(f?.window).toBe("custom");
    expect(f?.durationMs).toBe(14 * 86_400_000);
  });
});

describe("Auto-Filter rule parser", () => {
  it("forces posted-time mode and a custom range for long spans", () => {
    const p = parseQueryDeterministic("data analyst last 2 weeks", NOW);
    expect(p.timestampMode).toBe("published");
    expect(p.freshness).toBe("custom");
    expect(p.customSinceIso).toBe(new Date(NOW - 14 * 86_400_000).toISOString());
    expect(p.search).toBe("data analyst");
  });

  it("handles onsite + city without forcing remote", () => {
    const p = parseQueryDeterministic("onsite business analyst in Lahore", NOW);
    expect(p.workplaceTypes).toEqual(["onsite"]);
    expect(p.locationQuery?.toLowerCase()).toBe("lahore");
    expect(p.onlyPakistanFriendly).toBeUndefined();
    expect(p.search).toBe("business analyst");
  });

  it("moves negated words to exclusions", () => {
    const p = parseQueryDeterministic("remote analyst not senior", NOW);
    expect(p.excludeKeywords).toBe("senior");
    expect(p.search).toBe("analyst");
  });

  it("parses PKR salary as a yearly minimum", () => {
    const p = parseQueryDeterministic("remote analyst above PKR 200k", NOW);
    expect(p.salaryCurrency).toBe("PKR");
    expect(p.salaryMin).toBe(200_000 * 12);
    expect(p.search).toBe("analyst");
  });

  it("parses USD salary thresholds", () => {
    const p = parseQueryDeterministic("product analyst > $80k worldwide", NOW);
    expect(p.salaryCurrency).toBe("USD");
    expect(p.salaryMin).toBe(80_000);
    expect(p.onlyPakistanFriendly).toBe(true);
  });

  it("whitelists LLM filter output", () => {
    const patch = sanitizeLlmFilterPatch({
      search: "analyst",
      freshness: "lt_1h",
      sources: ["evil"],
      workplaceTypes: ["remote", "moon"],
      salaryMin: "lots",
      __proto__: { polluted: true },
    });
    expect(patch).toEqual({ search: "analyst", freshness: "lt_1h", timestampMode: "published" });
  });
});

describe("job filters", () => {
  it("compares salary only within the same currency and annualizes monthly pay", () => {
    const pkr = job({ salaryMin: 300_000, salaryMax: 400_000, salaryCurrency: "PKR", salaryPeriod: "month" });
    const usd = job({
      title: "Data Analyst",
      sourceUrl: "https://boards.greenhouse.io/acme/jobs/2",
      salaryMin: 60_000,
      salaryMax: 90_000,
      salaryCurrency: "USD",
      salaryPeriod: "year",
    });
    const res = filterAndSortJobs([pkr, usd], { ...DEFAULT_JOB_FILTERS, salaryMin: 80_000 }, NOW);
    expect(res.map((j) => j.id)).toEqual([usd.id]);
    const pk = filterAndSortJobs(
      [pkr, usd],
      { ...DEFAULT_JOB_FILTERS, salaryMin: 3_000_000, salaryCurrency: "PKR" },
      NOW
    );
    expect(pk.map((j) => j.id)).toEqual([pkr.id]);
  });

  it("filters by location text", () => {
    const lahore = job({ locationRaw: "Lahore, Pakistan" });
    const berlin = job({ title: "Ops Analyst", sourceUrl: "https://x.example/2", locationRaw: "Berlin, Germany" });
    const res = filterAndSortJobs([lahore, berlin], { ...DEFAULT_JOB_FILTERS, locationQuery: "lahore" }, NOW);
    expect(res).toHaveLength(1);
    expect(res[0].locationRaw).toContain("Lahore");
  });

  it("neutralizes spreadsheet formulas in CSV export", () => {
    const evil = job({ title: "=HYPERLINK(\"http://x\")" });
    expect(jobsToCsv([evil])).toContain("'=HYPERLINK");
  });

  it("formats salary with fixed locale and stated period", () => {
    expect(formatSalary({ salaryMin: 80000, salaryMax: 100000, salaryCurrency: "USD", salaryPeriod: "year" })).toBe(
      "USD 80,000–100,000/yr"
    );
    expect(formatSalary({ salaryMin: 50000, salaryPeriod: "unknown" })).toBe("(currency not stated) from 50,000");
  });
});

describe("normalizer and dedup", () => {
  it("blocks javascript: URLs", () => {
    const j = job({ sourceUrl: "javascript:alert(1)", applyUrl: "javascript:alert(1)" });
    expect(j.applyUrl).toBe("");
    expect(safeHref("javascript:alert(1)")).toBe("#");
    expect(safeHttpUrl("https://ok.example/a")).toBe("https://ok.example/a");
  });

  it("does not invent a Remote location or company", () => {
    const j = job({ locationRaw: "", company: "Unknown" });
    expect(j.locationRaw).not.toBe("Remote");
    expect(j.company).toBe("Company not listed");
  });

  it("keeps different cities of the same role apart and keeps earliest first-seen", () => {
    expect(computeJobDedupKey("Analyst", "Acme", "London, UK")).not.toBe(
      computeJobDedupKey("Analyst", "Acme", "Toronto, Canada")
    );
    const a = { ...job(), firstSeenAt: "2026-11-25T00:00:00.000Z" };
    const b = { ...job(), id: "other", firstSeenAt: "2026-11-26T00:00:00.000Z" };
    const merged = deduplicateJobs([b, a]);
    expect(merged).toHaveLength(1);
    expect(merged[0].firstSeenAt).toBe("2026-11-25T00:00:00.000Z");
  });

  it("does not treat a CRM mention as Salesforce or a 'label' word as annotation work", () => {
    const j = job({ descriptionHtmlOrText: "Experience with a CRM such as HubSpot." });
    expect(j.skills).not.toContain("Salesforce");
    expect(isAnnotationRole("Brand Manager", "Own our private label products")).toBe(false);
    expect(isAnnotationRole("Data Annotation Specialist", "")).toBe(true);
  });
});

describe("leads", () => {
  it("keeps user pipeline fields when a company is rediscovered", () => {
    const known = lead({ pipelineStatus: "pitched", notes: "call Tue" });
    const fresh = lead({ id: "lead_b", urgencyScore: 60 });
    const [merged] = mergeLeads([known, fresh]);
    expect(merged.id).toBe("lead_a");
    expect(merged.pipelineStatus).toBe("pitched");
    expect(merged.notes).toBe("call Tue");

    const stored = preserveLeadUserFields(lead({ pipelineStatus: "new" }), known);
    expect(stored.pipelineStatus).toBe("pitched");
  });

  it("does not merge different companies that share a platform domain", () => {
    const a = lead({ companyName: "Org One", companyDomain: "huggingface.co/org-one" });
    const b = lead({ id: "b", companyName: "Org Two", companyDomain: "huggingface.co/org-two" });
    expect(mergeLeads([a, b])).toHaveLength(2);
  });

  it("extracts companies from HN job titles only when stated", () => {
    expect(companyFromHnJobTitle("Acme (YC W24) Is Hiring a Data Labeling Lead")).toBe("Acme");
    expect(companyFromHnJobTitle("Foo Robotics is hiring ML engineers")).toBe("Foo Robotics");
    expect(companyFromHnJobTitle("Ask HN: Who wants to be hired?")).toBe("");
  });
});

describe("network safety", () => {
  it("recognizes private and loopback addresses", () => {
    for (const ip of ["127.0.0.1", "10.1.2.3", "192.168.0.5", "169.254.169.254", "172.16.0.1", "::1", "fd00::1", "::ffff:127.0.0.1"]) {
      expect(isPrivateAddress(ip)).toBe(true);
    }
    expect(isPrivateAddress("8.8.8.8")).toBe(false);
  });
});

describe("bookmarklet hand-off", () => {
  it("normalizes valid clips and rejects malformed ones", () => {
    const res = parseClipMessage({
      type: "globalpulse:clip",
      originHost: "www.linkedin.com",
      items: [
        {
          title: "Business Analyst",
          company: "Acme",
          sourceUrl: "https://www.linkedin.com/jobs/view/1",
          locationRaw: "Remote",
        },
      ],
    });
    expect(res?.jobs[0].source).toBe("linkedin");
    expect(res?.jobs[0].verificationTier).toBe("browser_capture");
    expect(
      parseClipMessage({ type: "globalpulse:clip", originHost: "x", items: [{ title: "Hi", sourceUrl: "javascript:1" }] })
    ).toBeNull();
  });
});
