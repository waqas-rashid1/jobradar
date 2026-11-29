import { XMLParser } from "fast-xml-parser";
import type { JobListing } from "@/types";
import { fetchJsonSafe, fetchTextSafe } from "@/lib/connectors/http-utils";
import { normalizeRawJob, stripHtml } from "@/lib/normalizer";

/**
 * Free, keyless job sources that publish an API or RSS feed for others to read:
 * Remote First Jobs, Jobspresso, NoDesk, LaraJobs and the monthly Hacker News "Who is hiring" thread.
 * Each source has a pure parser (tested with saved samples) and a small fetcher. Links always point back to the
 * source, as their terms ask.
 */

function matchesQuery(query: string, hay: string): boolean {
  const tokens = query.toLowerCase().split(/\s+/).filter((t) => t.length > 1);
  if (tokens.length === 0) return true;
  const text = hay.toLowerCase();
  return tokens.some((t) => text.includes(t));
}

/** These sources publish feeds for others to read, and some refuse disguised clients, so identify honestly. */
const FEED_HEADERS = {
  "User-Agent": "JobsRadar/1.0 (job search tool; +https://globalpulse-scout.vercel.app)",
  Accept: "application/rss+xml, application/xml, application/json, text/xml, */*",
};

function str(value: unknown): string {
  if (typeof value === "string") return value.trim();
  if (typeof value === "number" && Number.isFinite(value)) return String(value);
  return "";
}

/** Plain text from a feed field: tags removed and entities such as &amp; decoded. */
function clean(value: unknown): string {
  return stripHtml(str(value));
}

function rssItems(xml: string): Array<Record<string, unknown>> {
  const parser = new XMLParser({ ignoreAttributes: true, trimValues: true });
  const parsed = parser.parse(xml) as { rss?: { channel?: { item?: unknown } } };
  const raw = parsed?.rss?.channel?.item;
  return (Array.isArray(raw) ? raw : raw ? [raw] : []) as Array<Record<string, unknown>>;
}

const WORLDWIDE = /\b(anywhere|worldwide|global|work from anywhere)\b/i;

/** "2026-11-28T14:50:40" has no zone; the API publishes UTC. */
function utcIso(value: string): string | null {
  if (!value) return null;
  return /(Z|[+-]\d\d:?\d\d)$/.test(value) ? value : `${value}Z`;
}

// ---------------------------------------------------------------- Remote First Jobs

interface RemoteFirstJob {
  id?: string;
  url?: string;
  company_name?: string;
  title?: string;
  category?: string;
  seniority?: string;
  description?: string;
  locations?: unknown;
  published_at?: string;
}

export function jobsFromRemoteFirstPayload(data: unknown, query: string): JobListing[] {
  const rows = (data as { jobs?: RemoteFirstJob[] } | null)?.jobs;
  if (!Array.isArray(rows)) return [];
  return rows
    .filter((j) => str(j.title) && str(j.url))
    .filter((j) => matchesQuery(query, `${str(j.title)} ${str(j.company_name)} ${str(j.category)}`))
    .slice(0, 150)
    .map((j) => {
      const locations = Array.isArray(j.locations) ? j.locations.map(str).filter(Boolean) : [];
      const locationRaw = locations.join(", ");
      return normalizeRawJob({
        id: `rfj_${str(j.id) || str(j.url)}`,
        title: clean(j.title),
        company: clean(j.company_name),
        source: "remotefirstjobs",
        sourceLabel: "Remote First Jobs",
        sourceUrl: str(j.url),
        applyUrl: str(j.url),
        locationRaw,
        explicitWorkplace: "Remote",
        explicitWorldwide: WORLDWIDE.test(locationRaw),
        descriptionHtmlOrText: str(j.description).slice(0, 2500),
        publishedRaw: utcIso(str(j.published_at)),
        extraSkills: [str(j.category), str(j.seniority)].filter(Boolean),
        verificationTier: "official_board",
      });
    });
}

/** Public JSON API, refreshed every 10 minutes. Jobs appear 24 hours after publication. Credit and link required. */
export async function fetchRemoteFirstJobs(query: string): Promise<JobListing[]> {
  const title = query.trim() ? `&title=${encodeURIComponent(query.trim().slice(0, 100))}` : "";
  const pages = await Promise.all(
    [1, 2].map((page) => fetchJsonSafe(`https://remotefirstjobs.com/api/search-jobs?page=${page}${title}`, 14_000, FEED_HEADERS))
  );
  return pages.flatMap((res) => (res.ok && res.data ? jobsFromRemoteFirstPayload(res.data, query) : []));
}

// ---------------------------------------------------------------- Jobspresso

export function jobsFromJobspressoRss(xml: string, query: string): JobListing[] {
  return rssItems(xml)
    .filter((it) => str(it.title) && str(it.link))
    .map((it) => {
      // The creator field holds "Company<br>⚲ Location".
      const [companyPart = "", locationPart = ""] = str(it["dc:creator"]).split(/<br\s*\/?>/i);
      const company = stripHtml(companyPart);
      const location = stripHtml(locationPart).replace(/^[^\p{L}\p{N}]+/u, "").trim();
      return { it, company, location };
    })
    .filter(({ it, company, location }) => matchesQuery(query, `${str(it.title)} ${company} ${location} ${stripHtml(str(it.description)).slice(0, 1200)}`))
    .slice(0, 40)
    .map(({ it, company, location }) =>
      normalizeRawJob({
        id: `jobspresso_${str(it.guid) || str(it.link)}`,
        title: clean(it.title),
        company,
        source: "jobspresso",
        sourceLabel: "Jobspresso",
        sourceUrl: str(it.link),
        applyUrl: str(it.link),
        locationRaw: location,
        explicitWorkplace: "Remote",
        explicitWorldwide: WORLDWIDE.test(location),
        descriptionHtmlOrText: str(it.description).replace(/The post\s*<a[\s\S]*$/i, "").slice(0, 2500),
        publishedRaw: str(it.pubDate) || null,
        verificationTier: "official_board",
      })
    );
}

/** Hand-picked remote jobs. Public RSS. */
export async function fetchJobspresso(query: string): Promise<JobListing[]> {
  const res = await fetchTextSafe("https://jobspresso.co/feed/?post_type=job_listing", 12_000, FEED_HEADERS);
  if (!res.ok || !res.text.includes("<item")) return [];
  try {
    return jobsFromJobspressoRss(res.text, query);
  } catch {
    return [];
  }
}

// ---------------------------------------------------------------- NoDesk

export function jobsFromNoDeskRss(xml: string, query: string): JobListing[] {
  return rssItems(xml)
    .filter((it) => str(it.title) && str(it.link))
    .map((it) => {
      // "Role at Company"; split on the last " at " so roles like "Lead at Scale, Platform" stay intact.
      const full = clean(it.title);
      const at = full.lastIndexOf(" at ");
      return { it, title: at > 0 ? full.slice(0, at).trim() : full, company: at > 0 ? full.slice(at + 4).trim() : "" };
    })
    .filter(({ it, title, company }) => matchesQuery(query, `${title} ${company} ${str(it.description).slice(0, 1200)}`))
    .slice(0, 40)
    .map(({ it, title, company }) =>
      normalizeRawJob({
        id: `nodesk_${str(it.guid) || str(it.link)}`,
        title,
        company,
        source: "nodesk",
        sourceLabel: "NoDesk",
        sourceUrl: str(it.link),
        applyUrl: str(it.link),
        explicitWorkplace: "Remote",
        descriptionHtmlOrText: str(it.description).slice(0, 2500),
        publishedRaw: str(it.pubDate) || null,
        verificationTier: "official_board",
      })
    );
}

/** Remote jobs listed on nodesk.co. Public RSS. */
export async function fetchNoDesk(query: string): Promise<JobListing[]> {
  const res = await fetchTextSafe("https://nodesk.co/remote-jobs/index.xml", 12_000, FEED_HEADERS);
  if (!res.ok || !res.text.includes("<item")) return [];
  try {
    return jobsFromNoDeskRss(res.text, query);
  } catch {
    return [];
  }
}

// ---------------------------------------------------------------- LaraJobs

export function jobsFromLaraJobsRss(xml: string, query: string): JobListing[] {
  return rssItems(xml)
    .filter((it) => str(it.title) && str(it.link))
    .filter((it) => matchesQuery(query, `${str(it.title)} ${str(it["job:company"])} ${str(it["job:tags"])} ${str(it["job:location"])}`))
    .slice(0, 40)
    .map((it) => {
      const location = str(it["job:location"]);
      const type = str(it["job:job_type"]).replace(/_/g, " ").toLowerCase();
      const link = str(it.link);
      return normalizeRawJob({
        id: `larajobs_${link.split("/").pop() || link}`,
        title: clean(it.title),
        company: clean(it["job:company"]) || clean(it["dc:creator"]),
        source: "larajobs",
        sourceLabel: "LaraJobs",
        sourceUrl: link,
        applyUrl: link,
        locationRaw: location,
        explicitWorkplace: /\bremote\b/i.test(location) ? "Remote" : null,
        explicitWorldwide: WORLDWIDE.test(location),
        employmentTypeHint: type || null,
        salaryRaw: str(it["job:salary"]) || null,
        descriptionHtmlOrText: stripHtml(`${str(it.title)} ${str(it["job:tags"])}`),
        publishedRaw: str(it.pubDate) || null,
        extraSkills: str(it["job:tags"]).split(",").map((t) => t.trim()).filter(Boolean).slice(0, 8),
        verificationTier: "official_board",
      });
    });
}

/** Laravel and PHP jobs. Public RSS from larajobs.com. */
export async function fetchLaraJobs(query: string): Promise<JobListing[]> {
  const res = await fetchTextSafe("https://larajobs.com/feed", 12_000, FEED_HEADERS);
  if (!res.ok || !res.text.includes("<item")) return [];
  try {
    return jobsFromLaraJobsRss(res.text, query);
  } catch {
    return [];
  }
}

// ---------------------------------------------------------------- Hacker News "Who is hiring"

export interface HnComment {
  objectID?: string;
  author?: string | null;
  created_at?: string;
  parent_id?: number | string;
  comment_text?: string | null;
}

const ROLE_WORDS =
  /\b(engineer|developer|designer|manager|analyst|scientist|devops|sre|product|marketing|sales|recruiter|lead|head|director|architect|intern|researcher|support|operations|qa|data|security|writer|specialist|consultant|founder|cto|ceo|vp)\b/i;
const LOCATION_WORDS =
  /\b(remote|onsite|on-site|hybrid|anywhere|worldwide|usa?|u\.s\.|uk|eu|emea|apac|canada|germany|france|spain|portugal|india|pakistan|brazil|mexico|australia|singapore|japan|netherlands|ireland|poland|israel|uae|dubai|london|berlin|paris|new york|nyc|san francisco|sf|seattle|austin|boston|toronto|vancouver|amsterdam|chicago|denver|los angeles|la)\b/i;

function decodeAnchors(html: string): string[] {
  return [...html.matchAll(/href="([^"]+)"/gi)].map((m) => stripHtml(m[1]).replace(/&#x2F;/gi, "/"));
}

/** First line of a post, "Company | Role | Location | REMOTE | ...", is how the thread asks people to format it. */
export function jobsFromHnHiringComments(comments: HnComment[], storyId: string, query: string): JobListing[] {
  const out: JobListing[] = [];
  for (const c of comments) {
    if (!c.comment_text || !c.author || String(c.parent_id) !== storyId) continue;
    const html = c.comment_text;
    const firstLine = stripHtml(html.split(/<p>/i)[0] || "");
    const parts = firstLine.split("|").map((p) => p.trim()).filter(Boolean);
    if (parts.length < 2 || parts[0].length > 80 || firstLine.length > 400) continue;
    if (/\b(seeking|looking for (work|a job)|available for hire|freelanc\w+ available)\b/i.test(firstLine.slice(0, 120))) continue;
    const company = parts[0];
    const rest = parts.slice(1);
    const title = rest.find((p) => ROLE_WORDS.test(p) && p.length <= 100) || rest[0];
    const location = rest
      .filter((p) => p !== title && p.length <= 70 && (LOCATION_WORDS.test(p) || /,\s*[A-Z]{2}\b/.test(p)))
      .slice(0, 3)
      .join(" • ");
    const text = stripHtml(html);
    if (!matchesQuery(query, `${firstLine} ${text.slice(0, 1200)}`)) continue;
    const itemUrl = `https://news.ycombinator.com/item?id=${c.objectID}`;
    const link = decodeAnchors(html).find((u) => /^https?:\/\//i.test(u) && !/news\.ycombinator\.com/i.test(u));
    out.push(
      normalizeRawJob({
        id: `hnhiring_${c.objectID}`,
        title: title.slice(0, 200),
        company,
        source: "hn_hiring",
        sourceLabel: "HN Who is hiring",
        sourceUrl: itemUrl,
        applyUrl: link || itemUrl,
        locationRaw: location,
        explicitWorkplace: /\bhybrid\b/i.test(firstLine) ? "Hybrid" : /\bremote\b/i.test(firstLine) ? "Remote" : /\bon-?site\b/i.test(firstLine) ? "Onsite" : null,
        explicitWorldwide: /\b(remote[^|]*\b(anywhere|worldwide|global)|worldwide|work from anywhere)\b/i.test(firstLine),
        descriptionHtmlOrText: text.slice(0, 2500),
        publishedRaw: c.created_at || null,
        verificationTier: "aggregator",
      })
    );
    if (out.length >= 200) break;
  }
  return out;
}

/** The newest "Ask HN: Who is hiring?" thread, from the free HN search API. */
export async function fetchHnHiring(query: string): Promise<JobListing[]> {
  const threads = await fetchJsonSafe<{ hits?: Array<{ objectID: string; title: string }> }>(
    "https://hn.algolia.com/api/v1/search_by_date?tags=story,author_whoishiring&hitsPerPage=6",
    9_000,
    FEED_HEADERS
  );
  const thread = threads.data?.hits?.find((h) => /who is hiring/i.test(h.title));
  if (!thread) return [];
  const pages = await Promise.all(
    [0, 1, 2, 3].map((page) =>
      fetchJsonSafe<{ hits?: HnComment[] }>(
        `https://hn.algolia.com/api/v1/search_by_date?tags=comment,story_${thread.objectID}&hitsPerPage=100&page=${page}`,
        12_000,
        FEED_HEADERS
      )
    )
  );
  const comments = pages.flatMap((p) => (p.ok && p.data?.hits ? p.data.hits : []));
  return jobsFromHnHiringComments(comments, thread.objectID, query);
}
