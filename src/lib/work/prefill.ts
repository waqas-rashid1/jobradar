import * as cheerio from "cheerio";
import { fetchPublicText } from "@/lib/net/public-fetch";

export interface PrefillResult {
  title: string;
  company: string;
  location: string;
  deadline: string | null;
  source: string;
  applyUrl: string;
}

type Json = Record<string, unknown>;

function collectPostings(node: unknown, out: Json[]) {
  if (Array.isArray(node)) return node.forEach((n) => collectPostings(n, out));
  if (!node || typeof node !== "object") return;
  const obj = node as Json;
  const type = obj["@type"];
  if (type === "JobPosting" || (Array.isArray(type) && type.includes("JobPosting"))) out.push(obj);
  if (obj["@graph"]) collectPostings(obj["@graph"], out);
}

const text = (v: unknown): string => (typeof v === "string" ? v.replace(/\s+/g, " ").trim() : "");

function locationOf(posting: Json): string {
  const raw = posting.jobLocation;
  const first = (Array.isArray(raw) ? raw[0] : raw) as Json | undefined;
  const address = (first?.address ?? {}) as Json;
  const parts = [text(address.addressLocality), text(address.addressRegion), text(address.addressCountry)].filter(Boolean);
  if (parts.length) return parts.join(", ");
  if (text(posting.jobLocationType) === "TELECOMMUTE") return "Remote";
  return "";
}

/** Friendly name from a hostname: "boards.greenhouse.io" -> "Greenhouse". */
export function sourceFromUrl(url: string): string {
  try {
    const host = new URL(url).hostname.replace(/^www\./, "");
    const parts = host.split(".");
    const name = parts.length > 2 && ["boards", "jobs", "careers", "apply", "job-boards"].includes(parts[0]) ? parts[1] : parts[0];
    return name.charAt(0).toUpperCase() + name.slice(1);
  } catch {
    return "";
  }
}

/** Reads the job's title, company, location and deadline from a public posting page. */
export function parsePostingHtml(html: string, finalUrl: string): PrefillResult {
  const $ = cheerio.load(html);
  const postings: Json[] = [];
  $('script[type="application/ld+json"]').each((_, el) => {
    try {
      collectPostings(JSON.parse($(el).contents().text()), postings);
    } catch {
      /* ignore malformed JSON-LD */
    }
  });
  const posting = postings[0];
  const org = (posting?.hiringOrganization ?? {}) as Json;
  const validThrough = text(posting?.validThrough).slice(0, 10);

  const title =
    text(posting?.title) ||
    text($('meta[property="og:title"]').attr("content")) ||
    text($("h1").first().text()) ||
    text($("title").text());
  const company =
    text(org.name) || text($('meta[property="og:site_name"]').attr("content")) || sourceFromUrl(finalUrl);

  return {
    title: title.slice(0, 300),
    company: company.slice(0, 200),
    location: posting ? locationOf(posting).slice(0, 300) : "",
    deadline: /^\d{4}-\d{2}-\d{2}$/.test(validThrough) ? validThrough : null,
    source: sourceFromUrl(finalUrl),
    applyUrl: finalUrl,
  };
}

export async function prefillFromUrl(url: string): Promise<PrefillResult> {
  const res = await fetchPublicText(url, 10_000);
  if (!res.ok || !res.text) {
    throw new Error(res.error ? `Could not open that link: ${res.error}` : `The site answered with HTTP ${res.status}.`);
  }
  return parsePostingHtml(res.text, res.finalUrl);
}
