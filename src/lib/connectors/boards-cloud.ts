import * as cheerio from "cheerio";
import type { JobListing } from "@/types";
import { extractJsonLdJobs, fetchTextSafe } from "@/lib/connectors/http-utils";
import { normalizeRawJob } from "@/lib/normalizer";

function absUrl(href: string | undefined, base: string): string {
  if (!href) return base;
  try {
    return new URL(href, base).toString();
  } catch {
    return base;
  }
}

function matchesQueryTokens(haystack: string, query: string): boolean {
  const tokens = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (tokens.length === 0) return true;
  const h = haystack.toLowerCase();
  return tokens.some((t) => h.includes(t));
}

export async function fetchHiringCafe(query: string): Promise<JobListing[]> {
  const res = await fetchTextSafe("https://hiring.cafe/", 9_500);
  if (!res.ok || !res.text) return [];

  const jsonLd = extractJsonLdJobs(
    res.text,
    "https://hiring.cafe/",
    "hiring_cafe",
    "Hiring Cafe",
    "official_board"
  );
  if (jsonLd.length > 0) {
    return jsonLd.filter((j) => matchesQueryTokens(`${j.title} ${j.descriptionSnippet}`, query));
  }

  const $ = cheerio.load(res.text);
  const jobs: JobListing[] = [];

  // Parse Next.js __NEXT_DATA__ if embedded
  const nextDataRaw = $("#__NEXT_DATA__").text().trim();
  if (nextDataRaw) {
    try {
      const parsed = JSON.parse(nextDataRaw);
      const str = JSON.stringify(parsed);
      if (str.includes("job_information")) {
        const results =
          parsed?.props?.pageProps?.initialJobs ||
          parsed?.props?.pageProps?.jobs ||
          [];
        if (Array.isArray(results)) {
          for (const item of results) {
            const info = item.job_information || item;
            const title = info.title || item.title;
            if (!title) continue;
            const company = item.v5_processed_company_data?.name || item.company || "";
            const applyUrl = item.apply_url || `https://hiring.cafe/job/${item.objectID || ""}`;
            const listing = normalizeRawJob({
              title: String(title),
              company: String(company),
              source: "hiring_cafe",
              sourceLabel: "Hiring Cafe",
              sourceUrl: applyUrl,
              applyUrl,
              locationRaw: String(info.location || item.v5_processed_job_data?.formatted_workplace_location || ""),
              explicitWorkplace: item.v5_processed_job_data?.workplace_type || null,
              descriptionHtmlOrText: String(info.description || ""),
              publishedRaw: item.estimated_publish_date || item.posted_at || null,
              verificationTier: "official_board",
            });
            if (matchesQueryTokens(`${listing.title} ${listing.descriptionSnippet}`, query)) {
              jobs.push(listing);
            }
          }
        }
      }
    } catch {
      // Fallback to DOM extraction
    }
  }

  if (jobs.length === 0) {
    $("a[href*='/job/'], article, [data-job-id]").each((_, el) => {
      const text = $(el).text().replace(/\s+/g, " ").trim();
      if (text.length < 15 || text.length > 1400) return;
      const href = $(el).attr("href") || $(el).find("a").first().attr("href");
      const url = absUrl(href, "https://hiring.cafe/");
      const ageMatch = text.match(/^(\d+\s*[smhd])\b/i);
      const heading = $(el).find("h2, h3, strong").first().text().trim() || text.slice(0, 70);
      if (!heading || !matchesQueryTokens(text, query)) return;
      jobs.push(
        normalizeRawJob({
          title: heading,
          company: "",
          source: "hiring_cafe",
          sourceLabel: "Hiring Cafe",
          sourceUrl: url,
          applyUrl: url,
          locationRaw: /\bremote\b/i.test(text) ? "Remote" : "Check Listing",
          descriptionHtmlOrText: text,
          publishedRaw: ageMatch?.[1] ?? null,
          verificationTier: "official_board",
        })
      );
    });
  }

  return jobs.slice(0, 40);
}

export async function fetchLinkedInGuest(query: string): Promise<JobListing[]> {
  const kw = query.trim();
  // f_WT=2 filters Remote on LinkedIn; sortBy=DD returns newest first. No keyword means every role.
  const url = `https://www.linkedin.com/jobs-guest/jobs/api/seeMoreJobPostings/search?${
    kw ? `keywords=${encodeURIComponent(kw)}&` : ""
  }location=Worldwide&f_WT=2&sortBy=DD&start=0`;
  let res = await fetchTextSafe(url, 8_000);
  if (!res.ok && (res.status === 429 || res.status === 0 || res.status >= 500)) {
    // The guest endpoint rate-limits bursts; one short retry recovers most runs.
    await new Promise((r) => setTimeout(r, 1_200));
    res = await fetchTextSafe(url, 8_000);
  }
  if (!res.ok || !res.text) return [];

  const $ = cheerio.load(res.text);
  const jobs: JobListing[] = [];

  $("li").each((_, el) => {
    const title = $(el).find("h3.base-search-card__title, h3").first().text().trim();
    const company = $(el).find("h4.base-search-card__subtitle, h4").first().text().trim();
    const location = $(el).find(".job-search-card__location").first().text().trim();
    const timeAttr = $(el).find("time").attr("datetime") || $(el).find("time").text().trim();
    const link = $(el).find("a.base-card__full-link, a").first().attr("href");
    if (!title || !link) return;

    jobs.push(
      normalizeRawJob({
        title,
        company,
        source: "linkedin",
        sourceLabel: "LinkedIn",
        sourceUrl: link.split("?")[0],
        applyUrl: link.split("?")[0],
        // The card location is the country/city the remote role is scoped to.
        locationRaw: location,
        // Workplace comes from LinkedIn's own remote filter (f_WT=2) on this search.
        explicitWorkplace: "Remote",
        descriptionHtmlOrText: `${title} at ${company || "an unlisted company"}. Location: ${location || "not listed"}.`,
        publishedRaw: timeAttr || null,
        verificationTier: "official_board",
      })
    );
  });

  return jobs.slice(0, 35);
}

export async function fetchDice(query: string): Promise<JobListing[]> {
  const q = query.trim();
  const url = `https://www.dice.com/jobs?${q ? `q=${encodeURIComponent(q)}&` : ""}filters.workplaceTypes=Remote`;
  const res = await fetchTextSafe(url, 9_500);
  if (!res.ok || !res.text) return [];

  const jsonLd = extractJsonLdJobs(res.text, url, "dice", "Dice", "official_board");
  if (jsonLd.length > 0) return jsonLd.slice(0, 35);

  const $ = cheerio.load(res.text);
  const jobs: JobListing[] = [];
  const seen = new Set<string>();
  $("a[data-testid='job-search-job-detail-link'], a[href*='/job-detail/']").each((_, el) => {
    const href = $(el).attr("href");
    const title = ($(el).attr("aria-label") || $(el).text()).replace(/\s+/g, " ").trim();
    if (!href || !title || title.length < 4 || /^view details/i.test(title) || seen.has(href)) return;
    const card = $(el).closest("div:has([data-testid='job-card-company-name'])");
    if (card.length === 0) return;
    seen.add(href);
    const company = card.find("[data-testid='job-card-company-name']").first().text().trim();
    // "Remote • Yesterday" / "Remote • 3 days ago" / "New York, NY • Today"
    const meta = card
      .find("p")
      .toArray()
      .map((p) => $(p).text().replace(/\s+/g, " ").trim())
      .find((t) => /•/.test(t)) || "";
    const [locPart, agePart] = meta.split("•").map((x) => x.trim());
    jobs.push(
      normalizeRawJob({
        title,
        company,
        source: "dice",
        sourceLabel: "Dice",
        sourceUrl: absUrl(href, url),
        applyUrl: absUrl(href, url),
        locationRaw: locPart || "",
        explicitWorkplace: "Remote",
        descriptionHtmlOrText: card.text().replace(/\s+/g, " ").trim().slice(0, 800),
        publishedRaw: agePart || null,
        verificationTier: "official_board",
      })
    );
  });

  return jobs.slice(0, 35);
}

export async function fetchSimplyHired(query: string): Promise<JobListing[]> {
  const q = query.trim();
  const url = `https://www.simplyhired.com/search?${q ? `q=${encodeURIComponent(q)}&` : ""}l=Remote`;
  const res = await fetchTextSafe(url, 9_500);
  if (!res.ok || !res.text) return [];

  const jsonLd = extractJsonLdJobs(res.text, url, "simplyhired", "SimplyHired", "aggregator");
  if (jsonLd.length > 0) return jsonLd.slice(0, 35);

  const $ = cheerio.load(res.text);
  const jobs: JobListing[] = [];
  $("li, article").each((_, el) => {
    const linkEl = $(el).find("a[href*='/job/'], h2 a, h3 a").first();
    const title = linkEl.text().trim();
    const href = linkEl.attr("href");
    if (!title || !href) return;
    const text = $(el).text().replace(/\s+/g, " ").trim();
    const company = $(el).find("[data-testid='companyName']").first().text().trim();
    const location = $(el).find("[data-testid='searchSerpJobLocation']").first().text().trim();
    const ageMatch = text.match(/\b(\d+\s*[hd])\b/i);
    jobs.push(
      normalizeRawJob({
        title,
        company,
        source: "simplyhired",
        sourceLabel: "SimplyHired",
        sourceUrl: absUrl(href, url),
        applyUrl: absUrl(href, url),
        locationRaw: location || "Remote",
        explicitWorkplace: "Remote",
        descriptionHtmlOrText: text.slice(0, 700),
        publishedRaw: ageMatch?.[1] ?? null,
        verificationTier: "aggregator",
      })
    );
  });

  return jobs.slice(0, 35);
}

export async function fetchAapcJobs(query: string): Promise<JobListing[]> {
  const url = "https://www.aapc.com/medical-coding-jobs/";
  const res = await fetchTextSafe(url, 10_000);
  if (!res.ok || !res.text) return [];

  const jsonLd = extractJsonLdJobs(res.text, url, "aapc", "AAPC Job Board", "official_board");
  if (jsonLd.length > 0) {
    return jsonLd.filter((j) => matchesQueryTokens(`${j.title} ${j.descriptionSnippet}`, query));
  }

  const $ = cheerio.load(res.text);
  const jobs: JobListing[] = [];
  $("a[href*='jobs.aapc.com/job/'], a[href*='/job/']").each((_, el) => {
    const title = $(el).text().replace(/\s+/g, " ").trim();
    const href = $(el).attr("href");
    if (!title || title.length < 4 || !href) return;
    const cardText = $(el).closest("div, li, article").text().replace(/\s+/g, " ").trim();
    const dateMatch = cardText.match(/([A-Z][a-z]{2}\s+\d{1,2},\s+\d{4})/);
    if (!matchesQueryTokens(`${title} ${cardText}`, query)) return;
    jobs.push(
      normalizeRawJob({
        title,
        company: "",
        source: "aapc",
        sourceLabel: "AAPC Job Board",
        sourceUrl: absUrl(href, "https://jobs.aapc.com/"),
        applyUrl: absUrl(href, "https://jobs.aapc.com/"),
        locationRaw: /\bremote\b/i.test(cardText) ? "Remote" : "Check Listing",
        descriptionHtmlOrText: cardText.slice(0, 800),
        publishedRaw: dateMatch?.[1] ?? null,
        verificationTier: "official_board",
      })
    );
  });
  return jobs.slice(0, 35);
}

export async function fetchWorkForGood(query: string): Promise<JobListing[]> {
  const url = "https://app.workforgood.org/candidate?workplace=remote";
  const res = await fetchTextSafe(url, 9_500);
  if (!res.ok || !res.text) return [];

  const jsonLd = extractJsonLdJobs(res.text, url, "workforgood", "WorkForGood", "official_board");
  if (jsonLd.length > 0) {
    return jsonLd.filter((j) => matchesQueryTokens(`${j.title} ${j.descriptionSnippet}`, query));
  }

  const $ = cheerio.load(res.text);
  const jobs: JobListing[] = [];
  $("h3, a[href*='/job/'], a[href*='/candidate/']").each((_, el) => {
    const title = $(el).text().replace(/\s+/g, " ").trim();
    if (!title || title.length < 4 || title.length > 100) return;
    const card = $(el).closest("article, div, li");
    const text = card.text().replace(/\s+/g, " ").trim();
    if (!text.includes("Workplace Remote") && !text.includes("Salary")) return;
    const href = $(el).attr("href") || card.find("a").first().attr("href");
    if (!matchesQueryTokens(`${title} ${text}`, query)) return;
    jobs.push(
      normalizeRawJob({
        title,
        company: "",
        source: "workforgood",
        sourceLabel: "WorkForGood",
        sourceUrl: absUrl(href, url),
        applyUrl: absUrl(href, url),
        locationRaw: text.includes("Workplace Remote") ? "Remote" : "",
        explicitWorkplace: text.includes("Workplace Remote") ? "Remote" : null,
        descriptionHtmlOrText: text.slice(0, 700),
        verificationTier: "official_board",
      })
    );
  });
  return jobs.slice(0, 30);
}

export async function fetchFlexa(query: string): Promise<JobListing[]> {
  const url = "https://flexa.careers/jobs";
  const res = await fetchTextSafe(url, 9_500);
  if (!res.ok || !res.text) return [];

  const jsonLd = extractJsonLdJobs(res.text, url, "flexa", "Flexa Careers", "official_board");
  if (jsonLd.length > 0) {
    return jsonLd.filter((j) => matchesQueryTokens(`${j.title} ${j.descriptionSnippet}`, query));
  }

  const $ = cheerio.load(res.text);
  const jobs: JobListing[] = [];
  const seen = new Set<string>();
  $("a[href*='/jobs/']").each((_, el) => {
    const href = $(el).attr("href");
    if (!href || !/^\/jobs\/.+-[a-f0-9]{24}$/i.test(href) || seen.has(href)) return;
    seen.add(href);
    const card = $(el).closest("article, div, li");
    const cardText = card.text().replace(/\s+/g, " ").trim();
    const title =
      $(el).find("h2, h3").first().text().trim() ||
      $(el).text().replace(/\s+/g, " ").trim();
    if (
      !title ||
      title.length < 6 ||
      title.length > 110 ||
      /^(see all|view all|explore|find a job|remote jobs)$/i.test(title) ||
      /^\/jobs\/?(remote|hybrid|flexible)?$/i.test(href)
    ) {
      return;
    }

    const slugCompany = href.replace(/^\/jobs\//, "").split("-")[0] || "Flexa Employer";
    const remoteFlag = /\bremote\b/i.test(`${cardText} ${title}`);
    const matchQ = matchesQueryTokens(`${title} ${cardText}`, query);
    if (!matchQ) return;

    jobs.push(
      normalizeRawJob({
        title,
        company: slugCompany.toUpperCase() === slugCompany ? slugCompany : slugCompany.charAt(0).toUpperCase() + slugCompany.slice(1),
        source: "flexa",
        sourceLabel: "Flexa Careers",
        sourceUrl: absUrl(href, "https://flexa.careers"),
        applyUrl: absUrl(href, "https://flexa.careers"),
        locationRaw: remoteFlag ? "Remote (Flexa Verified)" : "Flexible",
        explicitWorkplace: remoteFlag ? "Remote" : null,
        descriptionHtmlOrText: cardText.slice(0, 600),
        verificationTier: "official_board",
      })
    );
  });
  return jobs.slice(0, 35);
}

export async function fetchDiversityJobs(query: string): Promise<JobListing[]> {
  const url =
    "https://diversityjobs.com/candidate/job_search/quick/results?sort_field=post_date&sort_dir=desc&f642=8qzstzs5yv&f87=7781&f70=120m";
  const res = await fetchTextSafe(url, 9_500);
  if (!res.ok || !res.text) return [];

  const jsonLd = extractJsonLdJobs(res.text, url, "diversityjobs", "DiversityJobs", "official_board");
  if (jsonLd.length > 0) {
    return jsonLd.filter((j) => matchesQueryTokens(`${j.title} ${j.descriptionSnippet}`, query));
  }

  const $ = cheerio.load(res.text);
  const jobs: JobListing[] = [];
  const seen = new Set<string>();

  $("a[href*='/career/'], a[onclick*='/career/']").each((_, el) => {
    const href = $(el).attr("href") || "";
    const onclick = $(el).attr("onclick") || "";
    let careerPath = href.includes("/career/") ? href : "";
    if (!careerPath && onclick) {
      const m = onclick.match(/(\/career\/[^'"\s)]+)/);
      if (m) careerPath = m[1];
    }
    if (!careerPath || seen.has(careerPath)) return;
    seen.add(careerPath);

    const card = $(el).closest("li, div.job, div[class*='result'], article, td");
    const cardText = card.text().replace(/\s+/g, " ").trim();
    const titleFromOnclick = onclick.match(/title:\s*'([^']+)'/)?.[1];
    const title =
      titleFromOnclick ||
      $(el).text().replace(/\s+/g, " ").trim() ||
      card.find("h2, h3, strong").first().text().trim();
    if (!title || title.length < 4) return;

    const ageMatch = cardText.match(/\b(\d+\s*[hd])\b/i);
    const isRemote = card.find(".remote-pill").length > 0 || /\bremote\b/i.test(cardText);
    if (!matchesQueryTokens(`${title} ${cardText}`, query) && !isRemote) return;

    jobs.push(
      normalizeRawJob({
        title,
        company: $(el).closest("li, div, article, td").find("[class*='company'], .company").first().text().trim(),
        source: "diversityjobs",
        sourceLabel: "DiversityJobs",
        sourceUrl: absUrl(careerPath, "https://diversityjobs.com"),
        applyUrl: absUrl(careerPath, "https://diversityjobs.com"),
        locationRaw: isRemote ? "Remote" : "Check Listing",
        explicitWorkplace: isRemote ? "Remote" : null,
        descriptionHtmlOrText: cardText.slice(0, 700),
        publishedRaw: ageMatch?.[1] ?? null,
        verificationTier: "official_board",
      })
    );
  });
  return jobs.slice(0, 35);
}

interface WellfoundListing {
  id?: string | number;
  title?: string;
  slug?: string;
  remote?: boolean;
  liveStartAt?: number;
  locationNames?: string[];
  acceptedRemoteLocationNames?: string[];
  compensation?: string;
  description?: string;
  jobType?: string;
}

/** Wellfound has no all-roles page, so an empty search samples its broadest role pages. */
const WELLFOUND_BROAD_ROLES = [
  "software-engineer",
  "product-manager",
  "designer",
  "data-analyst",
  "marketing-manager",
  "sales",
];

export async function fetchWellfoundCloud(query: string): Promise<JobListing[]> {
  const slug = query
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
  if (slug) return fetchWellfoundRole(slug);

  const pages = await Promise.allSettled(WELLFOUND_BROAD_ROLES.map((r) => fetchWellfoundRole(r)));
  const seen = new Set<string>();
  const merged: JobListing[] = [];
  for (const page of pages) {
    if (page.status !== "fulfilled") continue;
    for (const job of page.value) {
      if (seen.has(job.id)) continue;
      seen.add(job.id);
      merged.push(job);
    }
  }
  return merged.slice(0, 60);
}

async function fetchWellfoundRole(slug: string): Promise<JobListing[]> {
  const url = `https://wellfound.com/role/r/${encodeURIComponent(slug)}`;
  const res = await fetchTextSafe(url, 9_500);
  if (!res.ok || !res.text) return [];

  const jsonLd = extractJsonLdJobs(res.text, url, "wellfound", "Wellfound", "official_board");
  if (jsonLd.length > 0) return jsonLd.slice(0, 35);

  // Wellfound embeds its search results (company + listing) as Apollo state in __NEXT_DATA__.
  const $ = cheerio.load(res.text);
  const raw = $("#__NEXT_DATA__").text().trim();
  if (!raw) return [];
  let apollo: Record<string, Record<string, unknown>> = {};
  try {
    apollo = JSON.parse(raw)?.props?.pageProps?.apolloState?.data ?? {};
  } catch {
    return [];
  }

  const jobs: JobListing[] = [];
  for (const [key, startup] of Object.entries(apollo)) {
    if (!key.startsWith("StartupResult:")) continue;
    const company = String(startup.name || "");
    const refs = Array.isArray(startup.highlightedJobListings)
      ? (startup.highlightedJobListings as Array<{ __ref?: string }>)
      : [];
    for (const ref of refs) {
      const listing = (ref.__ref ? apollo[ref.__ref] : undefined) as WellfoundListing | undefined;
      if (!listing?.title || !listing.id) continue;
      const jobUrl = `https://wellfound.com/jobs/${listing.id}-${listing.slug || ""}`;
      const accepted = listing.acceptedRemoteLocationNames ?? [];
      const places = accepted.length > 0 ? accepted : listing.locationNames ?? [];
      jobs.push(
        normalizeRawJob({
          id: `wellfound_${listing.id}`,
          title: listing.title,
          company,
          source: "wellfound",
          sourceLabel: "Wellfound",
          sourceUrl: jobUrl,
          applyUrl: jobUrl,
          locationRaw: [listing.remote ? "Remote" : "", places.join(", ")].filter(Boolean).join(" • "),
          explicitWorkplace: listing.remote ? "Remote" : null,
          employmentTypeHint: listing.jobType || null,
          salaryRaw: listing.compensation || null,
          descriptionHtmlOrText: listing.description || "",
          publishedRaw: listing.liveStartAt ?? null,
          verificationTier: "official_board",
        })
      );
    }
  }
  return jobs.slice(0, 35);
}

export async function fetchBestEffortHtmlBoard(
  source: "theladders" | "idealist",
  sourceLabel: string,
  url: string,
  query: string
): Promise<JobListing[]> {
  const res = await fetchTextSafe(url, 9_000);
  if (!res.ok || !res.text) return [];
  const jsonLd = extractJsonLdJobs(res.text, url, source, sourceLabel, "official_board");
  if (jsonLd.length > 0) {
    return jsonLd.filter((j) => matchesQueryTokens(`${j.title} ${j.descriptionSnippet}`, query));
  }
  return [];
}
