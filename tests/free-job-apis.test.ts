import { afterEach, describe, expect, it } from "vitest";
import {
  configuredKeyedSources,
  jobsFromAdzuna,
  jobsFromJooble,
  jobsFromUsaJobs,
  jobsFromWorkingNomads,
} from "@/lib/connectors/free-job-apis";

describe("free job APIs", () => {
  afterEach(() => {
    delete process.env.ADZUNA_APP_ID;
    delete process.env.ADZUNA_APP_KEY;
    delete process.env.USAJOBS_API_KEY;
    delete process.env.USAJOBS_EMAIL;
    delete process.env.JOOBLE_API_KEY;
  });

  it("maps Working Nomads records with their posted date and tags", () => {
    const jobs = jobsFromWorkingNomads([
      {
        url: "https://www.workingnomads.com/job/go/2054343/",
        title: "Senior Back-end Developer",
        company_name: "Lemon.io",
        description: "<p>Build things</p>",
        tags: "back-end,python",
        location: "Anywhere in the world",
        pub_date: "2026-11-27T11:15:47-05:00",
      },
    ]);
    expect(jobs).toHaveLength(1);
    expect(jobs[0].source).toBe("workingnomads");
    expect(jobs[0].company).toBe("Lemon.io");
    expect(jobs[0].publishedAt).toBe("2026-11-27T16:15:47.000Z");
    expect(jobs[0].skills).toContain("python");
    expect(jobs[0].workplaceType).toBe("remote");
  });

  it("maps Adzuna results and drops estimated pay", () => {
    const base = {
      id: "123",
      title: "Data Analyst",
      company: { display_name: "Acme" },
      location: { display_name: "Austin, Texas" },
      redirect_url: "https://www.adzuna.com/land/ad/123",
      created: "2026-11-27T10:00:00Z",
      description: "Analyse data",
      contract_time: "full_time",
    };
    const [stated] = jobsFromAdzuna(
      { results: [{ ...base, salary_min: 80000, salary_max: 95000, salary_is_predicted: "0" }] },
      "us"
    );
    expect(stated.salaryMin).toBe(80000);
    expect(stated.salaryCurrency).toBe("USD");
    const [guessed] = jobsFromAdzuna(
      { results: [{ ...base, salary_min: 80000, salary_max: 95000, salary_is_predicted: "1" }] },
      "us"
    );
    expect(guessed.salaryMin).toBeUndefined();
    expect(guessed.company).toBe("Acme");
  });

  it("maps USAJobs results with pay and apply link", () => {
    const jobs = jobsFromUsaJobs({
      SearchResult: {
        SearchResultItems: [
          {
            MatchedObjectDescriptor: {
              PositionID: "ABC-1",
              PositionTitle: "IT Specialist",
              OrganizationName: "Department of Energy",
              PositionURI: "https://www.usajobs.gov/job/1",
              ApplyURI: ["https://www.usajobs.gov/job/1/apply"],
              PositionLocationDisplay: "Remote, United States",
              PublicationStartDate: "2026-11-20T00:00:00.0000",
              QualificationSummary: "Experience in IT",
              PositionRemuneration: [{ MinimumRange: "90000", MaximumRange: "120000", RateIntervalCode: "Per Year" }],
            },
          },
        ],
      },
    });
    expect(jobs).toHaveLength(1);
    expect(jobs[0].salaryMin).toBe(90000);
    expect(jobs[0].salaryPeriod).toBe("year");
    expect(jobs[0].salaryCurrency).toBe("USD");
    expect(jobs[0].applyUrl).toBe("https://www.usajobs.gov/job/1/apply");
    expect(jobs[0].workplaceType).toBe("remote");
  });

  it("maps Jooble results and keeps pay as text", () => {
    const jobs = jobsFromJooble({
      jobs: [
        {
          id: 99,
          title: "Customer <b>Support</b> Agent",
          company: "Globex",
          location: "Remote",
          link: "https://jooble.org/desc/99",
          snippet: "Help customers",
          type: "Full-time",
          salary: "$20 - $25 per hour",
          updated: "2026-11-26T08:00:00.0000000",
        },
      ],
    });
    expect(jobs[0].title).toBe("Customer Support Agent");
    expect(jobs[0].source).toBe("jooble");
    expect(jobs[0].salaryMin).toBe(20);
  });

  it("ignores malformed responses instead of throwing", () => {
    expect(jobsFromWorkingNomads({ error: true })).toEqual([]);
    expect(jobsFromAdzuna(null, "us")).toEqual([]);
    expect(jobsFromUsaJobs({})).toEqual([]);
    expect(jobsFromJooble("nope")).toEqual([]);
  });

  it("runs a keyed source only when its keys are set", () => {
    expect(configuredKeyedSources()).toEqual([]);
    process.env.ADZUNA_APP_ID = "id";
    expect(configuredKeyedSources()).toEqual([]);
    process.env.ADZUNA_APP_KEY = "secret";
    process.env.JOOBLE_API_KEY = "key";
    expect(configuredKeyedSources()).toEqual(["adzuna", "jooble"]);
    process.env.USAJOBS_API_KEY = "k";
    expect(configuredKeyedSources()).not.toContain("usajobs");
    process.env.USAJOBS_EMAIL = "me@example.com";
    expect(configuredKeyedSources()).toContain("usajobs");
  });
});
