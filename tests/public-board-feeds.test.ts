import { describe, expect, it } from "vitest";
import { jobsFromAquentRss, jobsFromPowerToFlyPayload } from "@/lib/connectors/public-board-feeds";

describe("public board feeds", () => {
  it("maps a PowerToFly API page and keeps the detail URL", () => {
    const jobs = jobsFromPowerToFlyPayload(
      {
        data: [
          {
            id: 1502923,
            title: "Senior Business Intelligence Analyst",
            description: "<p>Remote analyst role</p>",
            location: "Remote",
            employment_type: "Full-time",
            company: { name: "AbbVie" },
            country: { title: "Mexico" },
            required_skills: [{ title: "SQL" }],
            published: true,
          },
        ],
      },
      "analyst"
    );
    expect(jobs).toHaveLength(1);
    expect(jobs[0].source).toBe("powertofly");
    expect(jobs[0].company).toBe("AbbVie");
    expect(jobs[0].sourceUrl).toBe("https://powertofly.com/jobs/detail/1502923");
    expect(jobs[0].workplaceType).toBe("remote");
    expect(jobs[0].publishedAt).toBeNull();
    expect(jobs[0].skills).toContain("SQL");
  });

  it("does not treat PowerToFly's published boolean as a timestamp", () => {
    const jobs = jobsFromPowerToFlyPayload(
      { data: [{ id: 1, title: "Analyst", company: { name: "Acme" }, location: "Onsite", published: true }] },
      "analyst"
    );
    expect(jobs[0].publishedAt).toBeNull();
    expect(jobs[0].timestampPrecision).toBe("unknown");
  });

  it("parses Aquent RSS items, strips the id suffix, and keeps pubDate", () => {
    const xml = `<?xml version="1.0"?>
      <rss><channel>
        <item>
          <job_id>214775</job_id>
          <title><![CDATA[Head of Communications [214775]]]></title>
          <location><city><![CDATA[Amsterdam]]></city><state></state><country>NL</country></location>
          <company>Aquent</company>
          <placement_type>Temporary</placement_type>
          <remotetype>Hybrid remote</remotetype>
          <description><![CDATA[<p>Communications lead</p>]]></description>
          <url>https://aquent.com/find-work/214775</url>
          <pubDate>Thu, 26 Nov 2026 09:21:53 GMT</pubDate>
          <salary><![CDATA[Temp contract until 31st May 2027]]></salary>
        </item>
      </channel></rss>`;
    const jobs = jobsFromAquentRss(xml, "communications");
    expect(jobs).toHaveLength(1);
    expect(jobs[0].title).toBe("Head of Communications");
    expect(jobs[0].company).toBe("Aquent");
    expect(jobs[0].sourceUrl).toBe("https://aquent.com/find-work/214775");
    expect(jobs[0].workplaceType).toBe("hybrid");
    expect(jobs[0].locationRaw).toContain("Amsterdam");
    expect(jobs[0].publishedAt).toBeTruthy();
    expect(jobs[0].salaryMin).toBeUndefined();
  });
});
