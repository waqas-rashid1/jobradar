import { describe, expect, it } from "vitest";
import {
  jobsFromHnHiringComments,
  jobsFromJobspressoRss,
  jobsFromLaraJobsRss,
  jobsFromNoDeskRss,
  jobsFromRemoteFirstPayload,
} from "@/lib/connectors/more-boards";

const rss = (ns: string, items: string) =>
  `<?xml version="1.0" encoding="UTF-8"?><rss version="2.0" ${ns}><channel><title>t</title>${items}</channel></rss>`;

describe("Remote First Jobs", () => {
  const payload = {
    page: 1,
    jobs: [
      {
        id: "senior-clinical-research-associate-890383",
        url: "https://remotefirstjobs.com/companies/precision-medicine-group/jobs/senior-clinical-research-associate-890383",
        company_name: "Precision Medicine Group",
        title: "Senior Clinical Research Associate",
        category: "all_others",
        seniority: "senior",
        description: "<p>Join our CRO.</p>",
        locations: ["United Kingdom"],
        published_at: "2026-11-28T06:07:07",
      },
      { id: "x", url: "https://remotefirstjobs.com/x", company_name: "Acme", title: "Backend Engineer", locations: ["Anywhere"], published_at: "2026-11-28T05:00:00" },
      { id: "no-url", title: "Missing link", company_name: "Nope" },
    ],
  };

  it("maps jobs, treats the zoneless time as UTC and links back to the source", () => {
    const jobs = jobsFromRemoteFirstPayload(payload, "");
    expect(jobs).toHaveLength(2);
    const first = jobs[0];
    expect(first.company).toBe("Precision Medicine Group");
    expect(first.source).toBe("remotefirstjobs");
    expect(first.sourceLabel).toBe("Remote First Jobs");
    expect(first.publishedAt).toBe("2026-11-28T06:07:07.000Z");
    expect(first.workplaceType).toBe("remote");
    expect(first.applyUrl.startsWith("https://remotefirstjobs.com/")).toBe(true);
  });

  it("marks worldwide locations and filters by query", () => {
    expect(jobsFromRemoteFirstPayload(payload, "")[1].geoEligibility).toBe("worldwide");
    const filtered = jobsFromRemoteFirstPayload(payload, "backend");
    expect(filtered.map((j) => j.title)).toEqual(["Backend Engineer"]);
  });

  it("returns nothing for a malformed payload", () => {
    expect(jobsFromRemoteFirstPayload(null, "")).toEqual([]);
    expect(jobsFromRemoteFirstPayload({ jobs: "no" }, "")).toEqual([]);
  });
});

describe("Jobspresso", () => {
  const xml = rss(
    'xmlns:dc="http://purl.org/dc/elements/1.1/"',
    `<item><title>Technical Recruiter</title><link>https://jobspresso.co/job/technical-recruiter-prelim/</link>
     <dc:creator><![CDATA[Prelim<br>⚲&nbsp;United States]]></dc:creator><pubDate>Sun, 29 Nov 2026 14:24:13 +0000</pubDate>
     <guid isPermaLink="false">https://jobspresso.co/job/technical-recruiter-prelim/</guid>
     <description><![CDATA[<p>Prelim is hiring.</p> The post <a href="x">Technical Recruiter</a> appeared first on Jobspresso.]]></description></item>
     <item><title>Success Engineer</title><link>https://jobspresso.co/job/success-engineer-metabase/</link>
     <dc:creator><![CDATA[Metabase<br>⚲&nbsp;Worldwide]]></dc:creator><pubDate>Sun, 29 Nov 2026 14:24:10 +0000</pubDate>
     <description><![CDATA[<p>Help customers.</p>]]></description></item>`
  );

  it("splits company and location out of the creator field", () => {
    const jobs = jobsFromJobspressoRss(xml, "");
    expect(jobs).toHaveLength(2);
    expect(jobs[0].company).toBe("Prelim");
    expect(jobs[0].locationRaw).toBe("United States");
    expect(jobs[0].publishedAt).toBe("2026-11-29T14:24:13.000Z");
    expect(jobs[1].company).toBe("Metabase");
    expect(jobs[1].geoEligibility).toBe("worldwide");
  });

  it("drops the WordPress footer from descriptions", () => {
    const [job] = jobsFromJobspressoRss(xml, "recruiter");
    expect(job.descriptionFull ?? job.descriptionSnippet).not.toMatch(/appeared first on/i);
    expect(job.descriptionFull ?? job.descriptionSnippet).toMatch(/Prelim is hiring/);
  });
});

describe("NoDesk", () => {
  const xml = rss(
    "",
    `<item><title>Senior/Lead Software Engineer, Layer1 at Arista Networks</title><link>https://nodesk.co/remote-jobs/arista-networks-senior-lead/</link>
     <description>Company Description Arista.</description><pubDate>Sun, 29 Nov 2026 09:30:45 +0000</pubDate></item>
     <item><title>Lead at Scale, Platform at Acme Corp</title><link>https://nodesk.co/remote-jobs/acme-lead/</link><pubDate>Sun, 29 Nov 2026 09:00:00 +0000</pubDate></item>`
  );

  it("splits the title on the last ' at '", () => {
    const jobs = jobsFromNoDeskRss(xml, "");
    expect(jobs[0].title).toBe("Senior/Lead Software Engineer, Layer1");
    expect(jobs[0].company).toBe("Arista Networks");
    expect(jobs[1].title).toBe("Lead at Scale, Platform");
    expect(jobs[1].company).toBe("Acme Corp");
    expect(jobs[0].workplaceType).toBe("remote");
  });
});

describe("LaraJobs", () => {
  const xml = rss(
    'xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:job="https://larajobs.com"',
    `<item><title>Senior Developer</title><link>https://larajobs.com/job/3958</link><pubDate>Wed, 25 Nov 2026 18:32:27 +0000</pubDate>
     <dc:creator><![CDATA[Feast &amp; Fettle]]></dc:creator><job:location><![CDATA[Providence, RI]]></job:location>
     <job:job_type><![CDATA[FULL_TIME]]></job:job_type><job:salary><![CDATA[$150,000]]></job:salary>
     <job:company><![CDATA[Feast &amp; Fettle]]></job:company><job:tags><![CDATA[Laravel, PHP, Vue]]></job:tags></item>
     <item><title>Product Engineer</title><link>https://larajobs.com/job/3957</link><pubDate>Mon, 16 Nov 2026 16:51:21 +0000</pubDate>
     <job:location><![CDATA[Remote]]></job:location><job:job_type><![CDATA[CONTRACT]]></job:job_type>
     <job:company><![CDATA[Paul Xavier International LLC]]></job:company></item>`
  );

  it("reads company, location, type, salary and decodes entities", () => {
    const jobs = jobsFromLaraJobsRss(xml, "");
    expect(jobs).toHaveLength(2);
    expect(jobs[0].company).toBe("Feast & Fettle");
    expect(jobs[0].locationRaw).toBe("Providence, RI");
    expect(jobs[0].employmentType).toMatch(/full/i);
    expect(jobs[0].salaryRaw).toBe("$150,000");
    expect(jobs[1].workplaceType).toBe("remote");
  });

  it("does not invent a salary when none is stated", () => {
    expect(jobsFromLaraJobsRss(xml, "")[1].salaryRaw).toBeFalsy();
  });
});

describe("HN Who is hiring", () => {
  const STORY = "50000000";
  const comment = (id: string, text: string, extra: Partial<{ author: string; parent_id: string }> = {}) => ({
    objectID: id,
    author: extra.author ?? "poster",
    created_at: "2026-11-16T15:49:35Z",
    parent_id: extra.parent_id ?? STORY,
    comment_text: text,
  });

  const comments = [
    comment("1", 'Acme Robotics | Senior Software Engineer | Berlin, Germany | REMOTE (EU) | <a href="https:&#x2F;&#x2F;acme.example&#x2F;careers">https:&#x2F;&#x2F;acme.example&#x2F;careers</a><p>We build robots.'),
    comment("2", "Globex | Product Designer | REMOTE (worldwide)<p>Design things."),
    comment("3", "SEEKING WORK | Remote | Full-stack developer | Resume on my site"),
    comment("4", "This is a reply that has no pipe format at all."),
    comment("5", "Initech | Data Engineer | Austin, TX | ONSITE<p>Pipelines.", { parent_id: "99" }),
  ];

  it("parses company, role, location and workplace from the first line", () => {
    const jobs = jobsFromHnHiringComments(comments, STORY, "");
    expect(jobs.map((j) => j.company)).toEqual(["Acme Robotics", "Globex"]);
    expect(jobs[0].title).toBe("Senior Software Engineer");
    expect(jobs[0].locationRaw).toMatch(/Berlin/);
    expect(jobs[0].workplaceType).toBe("remote");
    expect(jobs[0].applyUrl).toBe("https://acme.example/careers");
    expect(jobs[0].verificationTier).toBe("aggregator");
    expect(jobs[1].geoEligibility).toBe("worldwide");
  });

  it("links to the HN post when there is no outside link", () => {
    const [, globex] = jobsFromHnHiringComments(comments, STORY, "");
    expect(globex.applyUrl).toBe("https://news.ycombinator.com/item?id=2");
  });

  it("skips job seekers, free text and replies to other threads", () => {
    const titles = jobsFromHnHiringComments(comments, STORY, "").map((j) => j.company);
    expect(titles).not.toContain("SEEKING WORK");
    expect(titles).not.toContain("Initech");
  });

  it("filters by query", () => {
    expect(jobsFromHnHiringComments(comments, STORY, "designer").map((j) => j.company)).toEqual(["Globex"]);
  });
});
