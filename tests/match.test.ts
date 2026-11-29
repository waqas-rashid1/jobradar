import { describe, expect, it } from "vitest";
import { parseSkills, scoreJob } from "@/lib/work/match";
import { DEFAULT_JOB_FILTERS, filterAndSortJobs } from "@/lib/filters";
import { normalizeRawJob } from "@/lib/normalizer";

const job = (title: string, skills: string[], desc = "") => ({ title, skills, descriptionSnippet: desc, descriptionFull: "" });

describe("skill match", () => {
  it("parses a messy skills list", () => {
    expect(parseSkills("SQL, Excel;  Power  BI\npython,, sql, a")).toEqual(["sql", "excel", "power bi", "python"]);
    expect(parseSkills("")).toEqual([]);
  });

  it("scores nothing without skills or without overlap", () => {
    expect(scoreJob(job("Analyst", ["sql"]), []).score).toBe(0);
    expect(scoreJob(job("Welder", ["steel"], "metal work"), ["sql", "excel"])).toEqual({ score: 0, matched: [] });
  });

  it("matches whole words only", () => {
    expect(scoreJob(job("JavaScript Developer", ["javascript"]), ["java"]).score).toBe(0);
    expect(scoreJob(job("Engineer", ["react"]), ["c"]).score).toBe(0);
    expect(scoreJob(job("C++ Engineer", []), ["c++"]).matched).toEqual(["c++"]);
  });

  it("scores a stronger fit higher", () => {
    const skills = parseSkills("sql, excel, power bi, python");
    const strong = scoreJob(job("Business Analyst", ["sql", "excel", "power bi"], "Build reports in Power BI"), skills);
    const weak = scoreJob(job("Office Assistant", ["scheduling", "filing"], "Uses excel sometimes"), skills);
    expect(strong.score).toBeGreaterThan(weak.score);
    expect(strong.score).toBeLessThanOrEqual(100);
    expect(weak.score).toBeGreaterThan(0);
    expect(strong.matched).toEqual(expect.arrayContaining(["sql", "excel", "power bi"]));
  });

  it("sorts the list by fit when asked", () => {
    const mk = (title: string, _skills: string[], desc: string) =>
      normalizeRawJob({ title, company: "Co", source: "greenhouse", sourceLabel: "G", sourceUrl: `https://x.example/${title}`, applyUrl: `https://x.example/${title}`, locationRaw: "Remote Worldwide", descriptionHtmlOrText: desc, verificationTier: "direct_ats" });
    const jobs = [mk("Cook", ["pans"], "kitchen"), mk("Data Analyst", ["sql", "python"], "Analyse data with SQL and Python"), mk("Clerk", ["excel"], "excel")];
    const sorted = filterAndSortJobs(jobs, { ...DEFAULT_JOB_FILTERS, timestampMode: "either", sortBy: "my_match" }, Date.now(), "sql, python");
    expect(sorted[0].title).toBe("Data Analyst");
    // Without skills the sort falls back to the normal order and keeps every job.
    expect(filterAndSortJobs(jobs, { ...DEFAULT_JOB_FILTERS, timestampMode: "either", sortBy: "my_match" }, Date.now(), "").length).toBe(3);
  });
});
