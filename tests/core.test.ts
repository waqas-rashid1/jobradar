import { describe, expect, it } from "vitest";
import { classifyGeoEligibility } from "@/lib/classifiers/geo-eligibility";
import { parseSalaryRange, detectAnnotationNeed } from "@/lib/classifiers/role-and-skills";
import { deduplicateJobs } from "@/lib/dedup";
import { filterAndSortJobs, DEFAULT_JOB_FILTERS, jobsToCsv } from "@/lib/filters";
import { matchesFreshnessWindow, parseSourceTimestamp } from "@/lib/freshness";
import { normalizeRawJob } from "@/lib/normalizer";

describe("Freshness & Timestamp Parsing", () => {
  const now = Date.UTC(2026, 10, 26, 12, 0, 0, 500);

  it("parses exact ISO milliseconds and evaluates < 1s window genuinely", () => {
    const halfSecAgo = new Date(now - 500).toISOString();
    const parsed = parseSourceTimestamp(halfSecAgo, now);
    expect(parsed.precision).toBe("millisecond");
    expect(
      matchesFreshnessWindow(
        { publishedAt: parsed.publishedAt, firstSeenAt: halfSecAgo },
        "lt_1s",
        "published",
        now
      )
    ).toBe(true);

    const fiveSecAgo = new Date(now - 5000).toISOString();
    expect(
      matchesFreshnessWindow(
        { publishedAt: fiveSecAgo, firstSeenAt: halfSecAgo },
        "lt_1s",
        "published",
        now
      )
    ).toBe(false);
    expect(
      matchesFreshnessWindow(
        { publishedAt: fiveSecAgo, firstSeenAt: halfSecAgo },
        "lt_1s",
        "detected",
        now
      )
    ).toBe(true);
  });

  it("parses relative timestamps like 8m, Today, and Nov 25, 2026 accurately", () => {
    expect(parseSourceTimestamp("8m", now).precision).toBe("minute");
    expect(parseSourceTimestamp("Today", now).precision).toBe("day");
    expect(parseSourceTimestamp("Nov 25, 2026", now).publishedAt).toBe("2026-11-25T00:00:00.000Z");
  });
});

describe("Geo-Eligibility & Pakistan/Global Filter Classifier", () => {
  it("flags hidden US-only traps despite Remote tag", () => {
    const res = classifyGeoEligibility({
      title: "Senior Business Analyst (Remote)",
      locationRaw: "Remote",
      description: "Fully remote role. Must be authorized to work in the United States without visa sponsorship. W2 only.",
    });
    expect(res.workplaceType).toBe("remote");
    expect(res.geoEligibility).toBe("country_restricted");
    expect(res.pakistanEligible).toBe(false);
  });

  it("detects Worldwide / Anywhere + Pakistan explicitly", () => {
    const worldwide = classifyGeoEligibility({
      title: "Technical Business Analyst",
      locationRaw: "Remote - Work from anywhere",
      description: "100% distributed global team hiring worldwide via Deel.",
    });
    expect(worldwide.geoEligibility).toBe("worldwide");
    expect(worldwide.pakistanEligible).toBe(true);

    const pk = classifyGeoEligibility({
      title: "AI Data Analyst",
      locationRaw: "Remote (Pakistan / EMEA)",
      description: "Open to candidates in Pakistan (Lahore, Karachi, Islamabad).",
    });
    expect(pk.geoEligibility).toBe("pakistan_explicit");
    expect(pk.pakistanEligible).toBe(true);
  });
});

describe("Normalization, Deduplication, Salary & Annotation Detection", () => {
  it("clusters duplicate postings preferring direct ATS over aggregator", () => {
    const agg = normalizeRawJob({
      title: "Business Analyst",
      company: "Acme AI Inc.",
      source: "simplyhired",
      sourceLabel: "SimplyHired",
      sourceUrl: "https://simplyhired.com/job/1",
      locationRaw: "Remote Worldwide",
      descriptionHtmlOrText: "Work from anywhere. SQL and Power BI required.",
      verificationTier: "aggregator",
    });

    const ats = normalizeRawJob({
      title: "Business Analyst",
      company: "Acme AI",
      source: "greenhouse",
      sourceLabel: "Greenhouse",
      sourceUrl: "https://boards.greenhouse.io/acme/jobs/99",
      locationRaw: "Remote Worldwide",
      salaryMin: 90000,
      salaryMax: 120000,
      salaryCurrency: "USD",
      descriptionHtmlOrText: "Global remote Business Analyst.",
      verificationTier: "direct_ats",
    });

    const deduped = deduplicateJobs([agg, ats]);
    expect(deduped).toHaveLength(1);
    expect(deduped[0].source).toBe("greenhouse");
    expect(deduped[0].alsoFoundOn).toContain("SimplyHired");
    expect(deduped[0].salaryMax).toBe(120000);
  });

  it("parses salaries and detects annotation/labeling signals", () => {
    const sal = parseSalaryRange("$75k - $110k/yr");
    expect(sal.salaryMin).toBe(75000);
    expect(sal.salaryMax).toBe(110000);
    expect(sal.salaryPeriod).toBe("year");

    const ann = detectAnnotationNeed(
      "RLHF Data Annotation Specialist",
      "Label computer vision bounding box images and LLM prompt evaluation datasets."
    );
    expect(ann.isAnnotationRelated).toBe(true);
    expect(ann.modalities).toContain("text_nlp_rlhf");
    expect(ann.modalities).toContain("image_video_cv");
  });

  it("filters across every field and exports valid CSV", () => {
    const job = normalizeRawJob({
      title: "Technical Business Analyst",
      company: "GlobalTech",
      source: "ashby",
      sourceLabel: "Ashby",
      sourceUrl: "https://jobs.ashbyhq.com/globaltech/1",
      locationRaw: "Worldwide",
      explicitWorkplace: "Remote",
      explicitWorldwide: true,
      salaryMin: 80000,
      salaryMax: 100000,
      salaryCurrency: "USD",
      descriptionHtmlOrText: "SQL, Python, Jira, Agile. Work from anywhere.",
      verificationTier: "direct_ats",
    });

    const matched = filterAndSortJobs([job], {
      ...DEFAULT_JOB_FILTERS,
      onlyPakistanFriendly: true,
      requiredSkills: ["SQL", "Python"],
      onlyWithSalary: true,
      salaryMin: 70000,
    });
    expect(matched).toHaveLength(1);
    const csv = jobsToCsv(matched);
    expect(csv).toContain("Technical Business Analyst");
    expect(csv).toContain("GlobalTech");
  });
});
