import { describe, expect, it } from "vitest";
import { normalizeUrlKey } from "@/lib/work/url-key";
import { parsePostingHtml, sourceFromUrl } from "@/lib/work/prefill";
import { buildDashboard } from "@/lib/work/stats";
import type { ApplicationEvent, ApplicationRecord } from "@/types/work";

describe("normalizeUrlKey", () => {
  it("treats tracking noise, www, case and trailing slashes as the same job", () => {
    const a = normalizeUrlKey("https://www.Boards.Greenhouse.io/acme/jobs/123/?utm_source=li&gh_src=abc&ref=x");
    const b = normalizeUrlKey("http://boards.greenhouse.io/acme/jobs/123");
    expect(a).toBe("boards.greenhouse.io/acme/jobs/123");
    expect(a).toBe(b);
  });
  it("keeps parameters that identify the job, in a stable order", () => {
    expect(normalizeUrlKey("https://x.com/jobs?id=9&b=2")).toBe(normalizeUrlKey("https://x.com/jobs?b=2&id=9"));
    expect(normalizeUrlKey("https://x.com/jobs?id=9")).not.toBe(normalizeUrlKey("https://x.com/jobs?id=10"));
  });
  it("returns nothing for unusable values", () => {
    for (const v of ["", null, undefined, "not a url", "javascript:alert(1)", "ftp://x.com/a"]) expect(normalizeUrlKey(v as never)).toBe("");
  });
});

describe("prefill", () => {
  it("reads a JobPosting from JSON-LD", () => {
    const html = `<html><head><title>Ignore me</title><script type="application/ld+json">${JSON.stringify({
      "@context": "https://schema.org",
      "@type": "JobPosting",
      title: "Senior Data Analyst",
      hiringOrganization: { "@type": "Organization", name: "Globex" },
      jobLocation: { address: { addressLocality: "Lahore", addressCountry: "PK" } },
      validThrough: "2026-12-31T23:59:00Z",
    })}</script></head><body></body></html>`;
    expect(parsePostingHtml(html, "https://careers.globex.com/jobs/9")).toEqual({
      title: "Senior Data Analyst",
      company: "Globex",
      location: "Lahore, PK",
      deadline: "2026-12-31",
      source: "Globex",
      applyUrl: "https://careers.globex.com/jobs/9",
    });
  });

  it("falls back to page tags", () => {
    const html = `<html><head><meta property="og:title" content="QA Engineer at Initech"><meta property="og:site_name" content="Initech"></head><body><h1>Other</h1></body></html>`;
    const r = parsePostingHtml(html, "https://initech.com/careers/qa");
    expect(r).toMatchObject({ title: "QA Engineer at Initech", company: "Initech", deadline: null, location: "" });
  });

  it("names the source from the host", () => {
    expect(sourceFromUrl("https://boards.greenhouse.io/x/jobs/1")).toBe("Greenhouse");
    expect(sourceFromUrl("https://www.linkedin.com/jobs/view/1")).toBe("Linkedin");
    expect(sourceFromUrl("nonsense")).toBe("");
  });
});

const NOW = new Date("2026-11-29T12:00:00.000Z");
function app(over: Partial<ApplicationRecord>): ApplicationRecord {
  return {
    id: Math.random().toString(36).slice(2), userId: "u", userName: "U", title: "T", company: "C", location: "", source: "",
    sourceUrl: "", applyUrl: "", urlKey: "", jobId: null, status: "applied", appliedOn: "2026-11-20", deadline: null, notes: "",
    coverLetter: "", documentId: null, createdAt: "2026-11-20T10:00:00.000Z", updatedAt: "2026-11-20T10:00:00.000Z", ...over,
  };
}
function ev(a: ApplicationRecord, from: ApplicationEvent["fromStatus"], to: ApplicationEvent["toStatus"], at: string): ApplicationEvent {
  return { id: Math.random().toString(36).slice(2), applicationId: a.id, actorId: "u", actorName: "", type: "status", fromStatus: from, toStatus: to, note: "", createdAt: at };
}

describe("buildDashboard", () => {
  it("returns zeros and nulls for an empty history", () => {
    const s = buildDashboard([], [], 10, NOW);
    expect(s.total).toBe(0);
    expect(s.funnel.map((f) => f.count)).toEqual([0, 0, 0, 0]);
    expect(s.funnel[1].rateFromPrevious).toBeNull();
    expect(s.insights).toMatchObject({ avgDaysToFirstReply: null, bestSource: null, mostActiveMonth: null, interviewRate: null });
    expect(s.monthly.length).toBe(12);
    expect(s.daily.length).toBe(14);
    expect(s.week).toEqual({ applied: 0, goal: 10, percent: 0 });
  });

  it("counts people who got an interview even if they were later rejected", () => {
    const a = app({ status: "rejected" });
    const b = app({ status: "applied" });
    const s = buildDashboard([a, b], [ev(a, "applied", "interview", "2026-11-25T00:00:00Z"), ev(a, "interview", "rejected", "2026-11-27T00:00:00Z")], 10, NOW);
    expect(s.funnel.map((f) => f.count)).toEqual([2, 1, 0, 0]);
    expect(s.insights.interviewRate).toBe(50);
  });

  it("averages the days to the first reply", () => {
    const a = app({ appliedOn: "2026-11-10" });
    const b = app({ appliedOn: "2026-11-10" });
    const s = buildDashboard([a, b], [ev(a, "applied", "interview", "2026-11-12T00:00:00Z"), ev(b, "applied", "rejected", "2026-11-16T00:00:00Z")], 10, NOW);
    expect(s.insights.avgDaysToFirstReply).toBe(4);
  });

  it("needs three applications before naming a best source", () => {
    const two = [app({ source: "Dice" }), app({ source: "Dice" })];
    expect(buildDashboard(two, [], 10, NOW).insights.bestSource).toBeNull();
    const three = [...two, app({ source: "Dice", status: "offer" })];
    expect(buildDashboard(three, [], 10, NOW).insights.bestSource).toMatchObject({ source: "Dice", applications: 3, interviewRate: 33.3 });
  });

  it("measures the last 7 days against the goal, capped at 100%", () => {
    const apps = [
      app({ appliedOn: "2026-11-29" }), app({ appliedOn: "2026-11-24" }), app({ appliedOn: "2026-11-22" }), // 22nd is outside the 7-day window
      app({ status: "saved", appliedOn: null, createdAt: "2026-11-29T00:00:00Z" }), // saved jobs are not applications sent
    ];
    expect(buildDashboard(apps, [], 4, NOW).week).toEqual({ applied: 2, goal: 4, percent: 50 });
    expect(buildDashboard(apps, [], 1, NOW).week.percent).toBe(100);
    expect(buildDashboard(apps, [], 0, NOW).week.percent).toBe(0);
  });

  it("lists overdue and near deadlines for saved jobs, and stale applications", () => {
    const apps = [
      app({ status: "saved", deadline: "2026-11-27", title: "Overdue" }),
      app({ status: "saved", deadline: "2026-12-05", title: "Soon" }),
      app({ status: "saved", deadline: "2027-02-01", title: "Far" }),
      app({ status: "applied", updatedAt: "2026-11-01T00:00:00Z", title: "Quiet" }),
      app({ status: "applied", updatedAt: "2026-11-28T00:00:00Z", title: "Fresh" }),
    ];
    const s = buildDashboard(apps, [], 10, NOW);
    expect(s.upcomingDeadlines.map((d) => [d.title, d.daysLeft])).toEqual([["Overdue", -2], ["Soon", 6]]);
    expect(s.stale.map((x) => x.title)).toEqual(["Quiet"]);
  });
});
