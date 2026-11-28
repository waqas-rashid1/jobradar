import { XMLParser } from "fast-xml-parser";
import type { JobListing } from "@/types";
import { fetchJsonSafe, fetchTextSafe } from "@/lib/connectors/http-utils";
import { normalizeRawJob } from "@/lib/normalizer";

const AQUENT_FEED = "https://aquent.com/feeds/jobs.xml";
const POWERTOFLY_API = "https://powertofly.com/api/v1/jobs/";

function queryTokens(query: string): string[] {
  return query.toLowerCase().split(/\s+/).filter((t) => t.length > 1);
}

function matchesQuery(query: string, hay: string): boolean {
  const tokens = queryTokens(query);
  if (tokens.length === 0) return true;
  const text = hay.toLowerCase();
  return tokens.some((t) => text.includes(t));
}

function workplaceFrom(raw: string): "Remote" | "Hybrid" | "Onsite" | null {
  const s = raw.toLowerCase();
  if (s.includes("hybrid")) return "Hybrid";
  if (s.includes("remote")) return "Remote";
  if (s.includes("onsite") || s.includes("on-site") || s.includes("on site")) return "Onsite";
  return null;
}

function textOf(value: unknown): string {
  if (typeof value === "string") return value.trim();
  if (typeof value === "number" && Number.isFinite(value)) return String(value);
  if (value && typeof value === "object" && "title" in value) {
    return textOf((value as { title?: unknown }).title);
  }
  return "";
}

function skillTitles(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value.map((item) => textOf(item)).filter(Boolean).slice(0, 8);
}

interface PowerToFlyJob {
  id?: number | string;
  title?: string;
  description?: string;
  headline?: string;
  location?: string;
  employment_type?: unknown;
  company?: { name?: string };
  country?: { title?: string };
  city?: { title?: string };
  required_skills?: unknown;
  bonus_skills?: unknown;
}

export function jobsFromPowerToFlyPayload(data: unknown, query: string): JobListing[] {
  const rows = (data as { data?: PowerToFlyJob[] } | null)?.data;
  if (!Array.isArray(rows)) return [];

  return rows
    .filter((job) => job.title && job.id != null)
    .filter((job) =>
      matchesQuery(
        query,
        `${job.title || ""} ${job.company?.name || ""} ${job.headline || ""} ${textOf(job.location)}`
      )
    )
    .slice(0, 40)
    .map((job) => {
      const place = textOf(job.location);
      const city = textOf(job.city);
      const country = textOf(job.country);
      const locationRaw = [place, city, country].filter(Boolean).join(" • ");
      const detailUrl = `https://powertofly.com/jobs/detail/${job.id}`;
      return normalizeRawJob({
        id: `powertofly_${job.id}`,
        title: String(job.title),
        company: textOf(job.company?.name),
        source: "powertofly",
        sourceLabel: "PowerToFly",
        sourceUrl: detailUrl,
        applyUrl: detailUrl,
        locationRaw,
        explicitWorkplace: workplaceFrom(place),
        employmentTypeHint: textOf(job.employment_type) || null,
        descriptionHtmlOrText: String(job.description || job.headline || "").slice(0, 2500),
        publishedRaw: null,
        verificationTier: "official_board",
        extraSkills: [...skillTitles(job.required_skills), ...skillTitles(job.bonus_skills)],
      });
    });
}

/** Public JSON the PowerToFly jobs page loads. `title` is the parameter that actually filters. */
export async function fetchPowerToFly(query: string): Promise<JobListing[]> {
  const params = new URLSearchParams({ page_size: "50" });
  const title = query.trim();
  if (title) params.set("title", title);
  const res = await fetchJsonSafe<{ data?: PowerToFlyJob[] }>(
    `${POWERTOFLY_API}?${params.toString()}`,
    14_000
  );
  if (!res.ok || !res.data) return [];
  return jobsFromPowerToFlyPayload(res.data, query);
}

interface AquentItem {
  job_id?: string | number;
  title?: string;
  company?: string;
  url?: string;
  pubDate?: string;
  description?: string;
  placement_type?: string;
  remotetype?: string;
  location?: { city?: string; state?: string; country?: string } | string;
}

function aquentLocation(item: AquentItem): string {
  const remote = textOf(item.remotetype);
  const loc = item.location;
  if (loc && typeof loc === "object") {
    const place = [loc.city, loc.state, loc.country].map((part) => textOf(part)).filter(Boolean).join(", ");
    return [remote, place].filter(Boolean).join(" • ");
  }
  return [remote, textOf(loc)].filter(Boolean).join(" • ");
}

export function jobsFromAquentRss(xml: string, query: string): JobListing[] {
  const parser = new XMLParser({ ignoreAttributes: true, trimValues: true });
  const parsed = parser.parse(xml) as { rss?: { channel?: { item?: AquentItem | AquentItem[] } } };
  const rawItems = parsed?.rss?.channel?.item;
  const items = Array.isArray(rawItems) ? rawItems : rawItems ? [rawItems] : [];

  return items
    .filter((item) => textOf(item.title))
    .filter((item) =>
      matchesQuery(
        query,
        `${textOf(item.title)} ${textOf(item.company)} ${aquentLocation(item)} ${textOf(item.description).slice(0, 1500)}`
      )
    )
    .slice(0, 40)
    .map((item) => {
      const id = textOf(item.job_id);
      const url = textOf(item.url) || (id ? `https://aquent.com/find-work/${id}` : "https://aquent.com/find-work/");
      const title = textOf(item.title).replace(/\s*\[\d+\]\s*$/, "");
      const remote = textOf(item.remotetype);
      return normalizeRawJob({
        id: `aquent_${id || url}`,
        title,
        company: textOf(item.company) || "Aquent",
        source: "aquent",
        sourceLabel: "Aquent",
        sourceUrl: url,
        applyUrl: url,
        locationRaw: aquentLocation(item),
        explicitWorkplace: workplaceFrom(remote),
        employmentTypeHint: textOf(item.placement_type) || null,
        descriptionHtmlOrText: textOf(item.description).slice(0, 2500),
        publishedRaw: textOf(item.pubDate) || null,
        verificationTier: "official_board",
      });
    });
}

/** Public RSS linked from aquent.com. About 600 current roles, with a real pubDate. */
export async function fetchAquentJobs(query: string): Promise<JobListing[]> {
  const headers = { Accept: "application/rss+xml, application/xml, text/xml, */*" };
  let res = await fetchTextSafe(AQUENT_FEED, 12_000, headers);
  if (!res.ok || !res.text.includes("<item")) {
    // One retry covers the occasional dropped connection on this large (about 2.5 MB) feed.
    res = await fetchTextSafe(AQUENT_FEED, 7_000, headers);
  }
  if (!res.ok || !res.text.includes("<item")) return [];
  try {
    return jobsFromAquentRss(res.text, query);
  } catch {
    return [];
  }
}
