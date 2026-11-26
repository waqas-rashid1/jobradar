import type { JobListing, PlatformId } from "@/types";
import { extractJsonLdJobs } from "@/lib/connectors/http-utils";
import { normalizeRawJob } from "@/lib/normalizer";

export interface PlaywrightTargetConfig {
  id: PlatformId;
  label: string;
  buildUrl: (query: string) => string;
  cardSelector: string;
  titleSelector: string;
  companySelector: string;
  locationSelector: string;
  linkSelector: string;
  timeSelector: string;
}

export const PLAYWRIGHT_TARGETS: Record<string, PlaywrightTargetConfig> = {
  indeed: {
    id: "indeed",
    label: "Indeed",
    buildUrl: (q) =>
      `https://www.indeed.com/jobs?q=${encodeURIComponent(q)}&l=Remote&fromage=1&sort=date`,
    cardSelector: ".job_seen_beacon, [data-jk], .resultContent",
    titleSelector: "h2.jobTitle span, h2 a, a.jcs-JobTitle",
    companySelector: "[data-testid='company-name'], .companyName",
    locationSelector: "[data-testid='text-location'], .companyLocation",
    linkSelector: "a.jcs-JobTitle, h2 a",
    timeSelector: "[data-testid='myJobsStateDate'], .date",
  },
  ziprecruiter: {
    id: "ziprecruiter",
    label: "ZipRecruiter",
    buildUrl: (q) =>
      `https://www.ziprecruiter.com/jobs-search?search=${encodeURIComponent(q)}&location=Remote&days=1`,
    cardSelector: "article.job_result, [data-testid='job-card'], .job_content",
    titleSelector: "h2, a.job_link",
    companySelector: "[data-testid='job-card-company'], .company_name",
    locationSelector: "[data-testid='job-card-location'], .location",
    linkSelector: "a.job_link, h2 a",
    timeSelector: "time, .time_posted",
  },
  glassdoor: {
    id: "glassdoor",
    label: "Glassdoor",
    buildUrl: (q) => {
      const slug = q.trim().toLowerCase().replace(/\s+/g, "-");
      return slug
        ? `https://www.glassdoor.com/Job/remote-${encodeURIComponent(slug)}-jobs-SRCH_IL.0,6_IS11047.htm?fromAge=1`
        : "https://www.glassdoor.com/Job/remote-jobs-SRCH_IL.0,6_IS11047.htm?fromAge=1";
    },
    cardSelector: "[data-test='jobListing'], li.JobsList_jobListItem__wjTHv",
    titleSelector: "[data-test='job-title'], a[data-test='job-link']",
    companySelector: "[data-test='employer-name'], .EmployerProfile_compactEmployerName__LE242",
    locationSelector: "[data-test='emp-location']",
    linkSelector: "a[data-test='job-link'], a[data-test='job-title']",
    timeSelector: "[data-test='job-age']",
  },
  monster: {
    id: "monster",
    label: "Monster",
    buildUrl: (q) =>
      `https://www.monster.com/jobs/search?q=${encodeURIComponent(q)}&where=Remote&recency=last+day`,
    cardSelector: "[data-testid='svx-job-card'], article.job-cardstyle__JobCardComponent",
    titleSelector: "[data-testid='jobTitle'], h2, a",
    companySelector: "[data-testid='company'], span",
    locationSelector: "[data-testid='location']",
    linkSelector: "a[data-testid='jobTitle'], a",
    timeSelector: "time, [data-testid='postedDate']",
  },
  careerbuilder: {
    id: "careerbuilder",
    label: "CareerBuilder",
    buildUrl: (q) =>
      `https://www.careerbuilder.com/jobs?keywords=${encodeURIComponent(q)}&location=Remote&posted=1`,
    cardSelector: "li.data-results-content-parent, .data-results-content",
    titleSelector: ".data-results-title, h2",
    companySelector: ".data-details span:first-child",
    locationSelector: ".data-details span:nth-child(2)",
    linkSelector: "a.data-results-content, a",
    timeSelector: ".data-results-publish-time",
  },
  jobright: {
    id: "jobright",
    label: "Jobright.ai",
    buildUrl: (q) => `https://jobright.ai/jobs?keywords=${encodeURIComponent(q)}`,
    cardSelector: "[class*='job-card'], [class*='JobCard'], article",
    titleSelector: "h2, h3, [class*='title']",
    companySelector: "[class*='company']",
    locationSelector: "[class*='location']",
    linkSelector: "a[href*='/jobs/']",
    timeSelector: "[class*='time'], time",
  },
  idealist: {
    id: "idealist",
    label: "Idealist",
    buildUrl: (q) =>
      `https://www.idealist.org/en/jobs?q=${encodeURIComponent(q)}&locationType=REMOTE`,
    cardSelector: "[data-qa='search-result'], article, [class*='ResultCard']",
    titleSelector: "h3, h2, a[href*='/en/nonprofit-job/']",
    companySelector: "[data-qa='org-name'], h4, span",
    locationSelector: "[data-qa='location']",
    linkSelector: "a[href*='/en/nonprofit-job/'], a",
    timeSelector: "time, [class*='date']",
  },
  powertofly: {
    id: "powertofly",
    label: "PowerToFly",
    buildUrl: (q) => `https://powertofly.com/jobs?keywords=${encodeURIComponent(q)}`,
    cardSelector: ".job-card, [class*='job-item'], article",
    titleSelector: ".title, h2, h3",
    companySelector: ".company, [class*='company']",
    locationSelector: ".location, [class*='location']",
    linkSelector: "a[href*='/jobs/detail/'], a",
    timeSelector: ".date, time",
  },
  aquent: {
    id: "aquent",
    label: "Aquent",
    buildUrl: (q) => `https://aquent.com/find-work/?q=${encodeURIComponent(q)}`,
    cardSelector: "article, .job-listing, [class*='job']",
    titleSelector: "h2, h3, a",
    companySelector: "[class*='client'], [class*='company']",
    locationSelector: "[class*='location']",
    linkSelector: "a[href*='/find-work/']",
    timeSelector: "time, [class*='date']",
  },
  theladders: {
    id: "theladders",
    label: "TheLadders",
    buildUrl: (q) =>
      `https://www.theladders.com/jobs/search-jobs?keywords=${encodeURIComponent(q)}&remote=true`,
    cardSelector: "[class*='job-card'], article, [data-testid*='job']",
    titleSelector: "a[href*='/job/'], h2, h3",
    companySelector: "[class*='company']",
    locationSelector: "[class*='location']",
    linkSelector: "a[href*='/job/'], a",
    timeSelector: "[class*='posted'], time",
  },
  hiring_cafe: {
    id: "hiring_cafe",
    label: "Hiring Cafe",
    buildUrl: (q) => `https://hiring.cafe/?searchState=${encodeURIComponent(JSON.stringify({ searchQuery: q }))}`,
    cardSelector: "article, [class*='job'], div[data-job-id]",
    titleSelector: "h2, h3, strong",
    companySelector: "[class*='company'], span",
    locationSelector: "[class*='location']",
    linkSelector: "a[href*='/job/'], a",
    timeSelector: "span",
  },
  simplyhired: {
    id: "simplyhired",
    label: "SimplyHired",
    buildUrl: (q) => `https://www.simplyhired.com/search?q=${encodeURIComponent(q)}&l=Remote`,
    cardSelector: "li, article",
    titleSelector: "a[href*='/job/'], h2 a",
    companySelector: "[data-testid='companyName']",
    locationSelector: "[data-testid='searchSerpJobLocation']",
    linkSelector: "a[href*='/job/'], h2 a",
    timeSelector: "[data-testid='searchSerpJobDateStamp']",
  },
  aapc: {
    id: "aapc",
    label: "AAPC Job Board",
    buildUrl: () => "https://www.aapc.com/medical-coding-jobs/",
    cardSelector: "article, div[class*='job'], li",
    titleSelector: "a[href*='/job/'], h2, h3",
    companySelector: "[class*='company']",
    locationSelector: "[class*='location']",
    linkSelector: "a[href*='/job/'], a",
    timeSelector: "time, span",
  },
  workforgood: {
    id: "workforgood",
    label: "WorkForGood",
    buildUrl: () => "https://app.workforgood.org/candidate?workplace=remote",
    cardSelector: "article, [class*='listing'], [class*='card']",
    titleSelector: "h3, h2, a",
    companySelector: "h4, [class*='org']",
    locationSelector: "[class*='location']",
    linkSelector: "a",
    timeSelector: "time",
  },
};

export async function runPlaywrightForPlatforms(
  platformIds: PlatformId[],
  query: string,
  options: { headless?: boolean; timeoutMs?: number } = {}
): Promise<{
  jobs: JobListing[];
  diagnostics: Array<{ source: PlatformId; ok: boolean; count: number; message?: string }>;
}> {
  if (process.env.VERCEL) {
    return {
      jobs: [],
      diagnostics: platformIds.map((id) => ({
        source: id,
        ok: false,
        count: 0,
        message: "Playwright worker disabled inside Vercel serverless runtime; run locally via `npm run worker`.",
      })),
    };
  }

  let chromium: typeof import("playwright").chromium;
  try {
    // Dynamic import so Vercel webpack bundling never pulls playwright binaries
    const pw = await import(/* webpackIgnore: true */ "playwright");
    chromium = pw.chromium;
  } catch (err) {
    return {
      jobs: [],
      diagnostics: platformIds.map((id) => ({
        source: id,
        ok: false,
        count: 0,
        message: `Playwright unavailable: ${err instanceof Error ? err.message : String(err)}`,
      })),
    };
  }

  const jobs: JobListing[] = [];
  const diagnostics: Array<{ source: PlatformId; ok: boolean; count: number; message?: string }> = [];

  let browser;
  try {
    browser = await chromium.launch({
      headless: options.headless ?? true,
      args: ["--disable-blink-features=AutomationControlled", "--no-sandbox"],
    });
  } catch (err) {
    return {
      jobs: [],
      diagnostics: platformIds.map((id) => ({
        source: id,
        ok: false,
        count: 0,
        message: `Chromium launch failed (run \`npx playwright install chromium\`): ${
          err instanceof Error ? err.message : String(err)
        }`,
      })),
    };
  }

  try {
    const context = await browser.newContext({
      userAgent:
        "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
      viewport: { width: 1366, height: 860 },
    });

    await context.addInitScript(() => {
      Object.defineProperty(navigator, "webdriver", { get: () => false });
    });

    for (const id of platformIds) {
      const cfg = PLAYWRIGHT_TARGETS[id];
      if (!cfg) {
        diagnostics.push({ source: id, ok: false, count: 0, message: "No Playwright target config" });
        continue;
      }
      const page = await context.newPage();
      const targetUrl = cfg.buildUrl(query.trim());
      try {
        await page.goto(targetUrl, {
          waitUntil: "domcontentloaded",
          timeout: options.timeoutMs ?? 18_000,
        });
        await page.waitForTimeout(2_000);

        const html = await page.content();
        const jsonLd = extractJsonLdJobs(html, targetUrl, cfg.id, cfg.label, "browser_capture");
        if (jsonLd.length > 0) {
          jobs.push(...jsonLd);
          diagnostics.push({ source: id, ok: true, count: jsonLd.length });
          await page.close();
          continue;
        }

        const extracted = await page.evaluate((selectors) => {
          const cards = Array.from(document.querySelectorAll(selectors.cardSelector)).slice(0, 30);
          return cards.map((card) => {
            const titleEl = card.querySelector(selectors.titleSelector);
            const compEl = card.querySelector(selectors.companySelector);
            const locEl = card.querySelector(selectors.locationSelector);
            const linkEl = card.querySelector(selectors.linkSelector) as HTMLAnchorElement | null;
            const timeEl = card.querySelector(selectors.timeSelector);
            return {
              title: titleEl?.textContent?.trim() || "",
              company: compEl?.textContent?.trim() || "",
              location: locEl?.textContent?.trim() || "",
              href: linkEl?.href || "",
              time:
                timeEl?.getAttribute("datetime") ||
                timeEl?.textContent?.trim() ||
                "",
              snippet: card.textContent?.replace(/\s+/g, " ").trim().slice(0, 700) || "",
            };
          });
        }, cfg);

        const valid = extracted.filter((r) => r.title.length >= 3);
        for (const r of valid) {
          jobs.push(
            normalizeRawJob({
              title: r.title,
              company: r.company || `${cfg.label} Employer`,
              source: cfg.id,
              sourceLabel: cfg.label,
              sourceUrl: r.href || targetUrl,
              applyUrl: r.href || targetUrl,
              locationRaw: r.location || "Remote",
              explicitWorkplace: /remote/i.test(`${r.location} ${r.snippet}`) ? "Remote" : null,
              descriptionHtmlOrText: r.snippet,
              publishedRaw: r.time || null,
              verificationTier: "browser_capture",
            })
          );
        }

        diagnostics.push({
          source: id,
          ok: valid.length > 0,
          count: valid.length,
          message: valid.length === 0 ? "Anti-bot wall or no matching cards; try Bookmarklet in logged-in browser." : undefined,
        });
      } catch (err) {
        diagnostics.push({
          source: id,
          ok: false,
          count: 0,
          message: err instanceof Error ? err.message : String(err),
        });
      } finally {
        await page.close().catch(() => {});
      }
    }
  } finally {
    await browser.close().catch(() => {});
  }

  return { jobs, diagnostics };
}
