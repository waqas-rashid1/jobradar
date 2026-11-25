import { describe, expect, it } from "vitest";
import { jobSearchFields, matchesSearch, parseSearchQuery, searchRelevance } from "@/lib/search";
import { DEFAULT_JOB_FILTERS, filterAndSortJobs } from "@/lib/filters";
import { normalizeRawJob } from "@/lib/normalizer";

const NOW = Date.parse("2026-11-26T00:00:00Z");

function job(title: string, opts: { desc?: string; published?: string | null; company?: string } = {}) {
  return normalizeRawJob(
    {
      title,
      company: opts.company ?? "Acme",
      source: "greenhouse",
      sourceLabel: "Greenhouse",
      sourceUrl: `https://example.com/${encodeURIComponent(title)}`,
      descriptionHtmlOrText: opts.desc ?? "",
      publishedRaw: opts.published === undefined ? null : opts.published,
      firstSeenAt: new Date(NOW).toISOString(),
      verificationTier: "direct_ats",
    },
    NOW
  );
}

describe("search matcher", () => {
  const m = (q: string, title: string, desc = "") =>
    matchesSearch(parseSearchQuery(q), { title, description: desc });

  it("requires every term (AND)", () => {
    expect(m("data annotation", "Data Annotation Specialist")).toBe(true);
    expect(m("data annotation", "Data Engineer")).toBe(false);
  });
  it("rejects jobs that only mention the words deep in the description", () => {
    expect(m("data annotation", "Account Executive", "we use data and annotation tools somewhere")).toBe(false);
    expect(m("data annotation", "Data Labeling Associate", "annotation guidelines")).toBe(true);
    expect(m("product manager", "Customer Success Manager", "works with product teams")).toBe(false);
    expect(m("product manager", "Senior Product Manager")).toBe(true);
    expect(m("python backend fintech", "Backend Python Engineer", "we build fintech")).toBe(true);
  });
  it("does not combine unrelated skill tags into a multi-word match", () => {
    const fields = {
      title: "Finance Specialist",
      company: "Growe Talents",
      skills: ["Business-Finance-Specialist", "Financial-Analyst"],
    };
    expect(matchesSearch(parseSearchQuery("business analyst"), fields)).toBe(false);
    expect(
      matchesSearch(parseSearchQuery("python"), { title: "Software Engineer", skills: ["Python"] })
    ).toBe(true);
  });
  it("short terms match whole words only", () => {
    expect(m("ai", "Send email to team")).toBe(false);
    expect(m("ai", "AI Trainer")).toBe(true);
    expect(m("sql", "MySQL admin")).toBe(false);
  });
  it("matches plain inflections but not unrelated longer words", () => {
    expect(m("analysts", "Senior Business Analyst")).toBe(true);
    expect(m("engineer", "Engineering Manager")).toBe(true);
    expect(m("train", "AI Trainer")).toBe(true);
    expect(m("product manager", "Grafana Productivity Manager")).toBe(false);
  });
  it("expands synonyms", () => {
    expect(m("annotation", "Data Labeling Associate")).toBe(true);
    expect(m("ba", "Senior Business Analyst")).toBe(true);
  });
  it("supports quoted phrases and exclusions", () => {
    expect(m('"data annotation"', "Annotation of data")).toBe(false);
    expect(m('"data annotation"', "Data Annotation Lead")).toBe(true);
    expect(m("analyst -senior", "Senior Analyst")).toBe(false);
    expect(m("analyst -senior", "Junior Analyst")).toBe(true);
  });
  it("ignores filler words like remote/jobs", () => {
    expect(m("remote analyst jobs", "Analyst")).toBe(true);
  });
  it("empty query matches everything", () => {
    expect(parseSearchQuery("   ").empty).toBe(true);
    expect(m("", "anything")).toBe(true);
  });
  it("ranks title hits above description hits", () => {
    const p = parseSearchQuery("python");
    const inTitle = searchRelevance(p, { title: "Python Developer", description: "" });
    const inDesc = searchRelevance(p, { title: "Engineer", description: "we use python" });
    expect(inTitle).toBeGreaterThan(inDesc);
  });
});

describe("posted-time filtering", () => {
  const old = job("Old Analyst", { published: "2026-10-20T00:00:00Z" });
  const fresh = job("Fresh Analyst", { published: "2026-11-25T23:30:00Z" });
  const unknown = job("Unknown Date Analyst", { published: null });
  const all = [old, unknown, fresh];

  it("default mode is the posted time, not first seen", () => {
    expect(DEFAULT_JOB_FILTERS.timestampMode).toBe("published");
  });
  it("< 1 sec by posted time returns nothing for month-old jobs", () => {
    const out = filterAndSortJobs(all, { ...DEFAULT_JOB_FILTERS, freshness: "lt_1s" }, NOW);
    expect(out).toHaveLength(0);
  });
  it("< 1 hr by posted time keeps only the genuinely new posting", () => {
    const out = filterAndSortJobs(all, { ...DEFAULT_JOB_FILTERS, freshness: "lt_1h" }, NOW);
    expect(out.map((j) => j.title)).toEqual(["Fresh Analyst"]);
  });
  it("first-seen mode still lets scraper-detected jobs through", () => {
    const out = filterAndSortJobs(
      all,
      { ...DEFAULT_JOB_FILTERS, freshness: "lt_1m", timestampMode: "detected" },
      NOW
    );
    expect(out).toHaveLength(3);
  });
  it("newest sort puts jobs with unknown posted date last", () => {
    const out = filterAndSortJobs(all, { ...DEFAULT_JOB_FILTERS, sortBy: "newest" }, NOW);
    expect(out.map((j) => j.title)).toEqual(["Fresh Analyst", "Old Analyst", "Unknown Date Analyst"]);
  });
  it("best-match sort ranks title matches first", () => {
    const a = job("Engineer", { desc: "python daily" });
    const b = job("Python Developer");
    const out = filterAndSortJobs(
      [a, b],
      { ...DEFAULT_JOB_FILTERS, search: "python", sortBy: "relevance" },
      NOW
    );
    expect(out[0].title).toBe("Python Developer");
    expect(jobSearchFields(b).title).toBe("Python Developer");
  });
});

import { extractSkills, detectAnnotationNeed } from "@/lib/classifiers/role-and-skills";

describe("annotation skill detection", () => {
  it("does not tag sales roles that mention customer/market segmentation", () => {
    const text = "Drive new business. Use customer segmentation and market segmentation to plan territories.";
    expect(extractSkills(text)).not.toContain("Data Annotation");
    expect(detectAnnotationNeed("Account Executive", text).isAnnotationRelated).toBe(false);
  });
  it("still tags real annotation work", () => {
    expect(extractSkills("Perform data annotation and bounding box labeling")).toContain("Data Annotation");
    expect(extractSkills("Image segmentation labeling for CV models")).toContain("Data Annotation");
  });
});
