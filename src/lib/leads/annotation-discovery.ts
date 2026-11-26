import * as cheerio from "cheerio";
import type {
  AnnotationLead,
  AnnotationModality,
  JobListing,
  LeadSignalType,
} from "@/types";
import { fetchJsonSafe } from "@/lib/connectors/http-utils";
import { fetchPublicText } from "@/lib/net/public-fetch";
import { detectAnnotationNeed } from "@/lib/classifiers/role-and-skills";
import { companyKey } from "@/lib/dedup";
import { computeLeadUrgency, isPlatformHost, mergeLeads } from "@/lib/leads/merge";
import { parseSourceTimestamp } from "@/lib/freshness";
import { safeHttpUrl } from "@/lib/net/safe-url";
import { isPlaceholderCompany, stripHtml } from "@/lib/normalizer";

export { computeLeadUrgency, isPlatformHost, mergeLeads };

function normalizeDomain(rawUrlOrDomain: string): string {
  try {
    const withProto = rawUrlOrDomain.startsWith("http")
      ? rawUrlOrDomain
      : `https://${rawUrlOrDomain}`;
    return new URL(withProto).hostname.replace(/^www\./, "").toLowerCase();
  } catch {
    return rawUrlOrDomain.toLowerCase().replace(/^www\./, "").replace(/\/.*$/, "");
  }
}

export function extractLeadsFromJobs(jobs: JobListing[]): AnnotationLead[] {
  const out: AnnotationLead[] = [];
  const nowIso = new Date().toISOString();

  for (const job of jobs) {
    if (isPlaceholderCompany(job.company) || job.company === "Company not listed") continue;
    const full = `${job.title} ${job.descriptionFull || job.descriptionSnippet}`;
    const check = detectAnnotationNeed(job.title, full);
    const isOpsLead = /\b(head of data operations|data operations (?:lead|manager)|ml data (?:lead|manager|ops)|annotation (?:lead|manager)|labeling (?:lead|manager)|ground truth (?:lead|manager))\b/i.test(
      job.title
    );
    if (!check.isAnnotationRelated && !isOpsLead && job.roleCategory !== "annotation_labeling") {
      continue;
    }

    // Only a real company website counts as the domain; an ATS or board URL is not the company.
    const ownDomain = job.companyDomain ? normalizeDomain(job.companyDomain) : "";
    const domain = ownDomain && !isPlatformHost(ownDomain) ? ownDomain : "";
    const signals: LeadSignalType[] = [
      isOpsLead ? "ml_data_ops_leadership" : "active_annotator_hiring",
    ];
    const emails = Array.from(
      new Set((full.match(/[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/g) || []).slice(0, 3))
    );

    out.push({
      id: `lead_${domain || "co"}_${companyKey(job.company)}`,
      companyName: job.company,
      companyDomain: domain,
      websiteUrl: domain ? `https://${domain}` : "",
      careersUrl: safeHttpUrl(job.applyUrl) || undefined,
      publicEmails: emails,
      country: job.country,
      industry: job.roleCategory === "medical_aapc" ? "Healthcare / Clinical AI" : "AI & Data Operations",
      companyStage: job.companyStage,
      companySize: job.companySize,
      modalities: check.modalities,
      signalTypes: signals,
      signalEvidence: [
        `Hiring "${job.title}" on ${job.sourceLabel} (${job.locationRaw})`,
      ],
      urgencyScore: computeLeadUrgency(signals, job.publishedAt, check.modalities),
      activeRoles: [
        {
          title: job.title,
          url: safeHttpUrl(job.applyUrl),
          source: job.sourceLabel,
          postedAt: job.publishedAt,
        },
      ],
      publishedAt: job.publishedAt,
      timestampPrecision: job.timestampPrecision,
      firstSeenAt: job.firstSeenAt || nowIso,
      pipelineStatus: "new",
    });
  }
  return mergeLeads(out);
}

const hfOrgCache = new Map<string, boolean>();

/** Hugging Face model authors are often individuals; only organizations are companies. */
async function isHuggingFaceOrganization(name: string): Promise<boolean> {
  const cached = hfOrgCache.get(name);
  if (cached !== undefined) return cached;
  const res = await fetchJsonSafe<Record<string, unknown>>(
    `https://huggingface.co/api/organizations/${encodeURIComponent(name)}/overview`,
    5_000
  );
  const isOrg = res.ok && Boolean(res.data);
  if (res.ok || res.status === 404) hfOrgCache.set(name, isOrg);
  return isOrg;
}

export async function discoverHuggingFaceLeads(
  modalityFilter?: AnnotationModality[]
): Promise<AnnotationLead[]> {
  const tagMap: Array<{ tag: string; modality: AnnotationModality }> = [
    { tag: "image-segmentation", modality: "image_video_cv" },
    { tag: "object-detection", modality: "image_video_cv" },
    { tag: "automatic-speech-recognition", modality: "audio_speech" },
    { tag: "document-question-answering", modality: "ocr_document" },
    { tag: "text-generation", modality: "text_nlp_rlhf" },
  ];

  const chosen = modalityFilter?.length
    ? tagMap.filter((t) => modalityFilter.includes(t.modality))
    : tagMap.slice(0, 3);

  const nowIso = new Date().toISOString();
  const leads: AnnotationLead[] = [];

  const settled = await Promise.allSettled(
    chosen.map((c) =>
      fetchJsonSafe<Array<Record<string, unknown>>>(
        `https://huggingface.co/api/models?pipeline_tag=${c.tag}&sort=lastModified&direction=-1&limit=25`,
        8_000
      ).then((r) => ({ tag: c, data: r.data || [] }))
    )
  );

  const candidates: Array<{ org: string; fullId: string; tag: (typeof tagMap)[number]; model: Record<string, unknown> }> = [];
  for (const res of settled) {
    if (res.status !== "fulfilled") continue;
    const { tag, data } = res.value;
    for (const model of data) {
      const fullId = String(model.id || "");
      const [org] = fullId.split("/");
      if (!org || org.length < 3 || /^(user|test|demo)/i.test(org)) continue;
      const downloads = Number(model.downloads || 0);
      const likes = Number(model.likes || 0);
      if (downloads < 50 && likes < 3) continue;
      candidates.push({ org, fullId, tag, model });
    }
  }
  const uniqueOrgs = Array.from(new Set(candidates.map((c) => c.org))).slice(0, 40);
  const orgChecks = await Promise.all(uniqueOrgs.map((o) => isHuggingFaceOrganization(o)));
  const verifiedOrgs = new Set(uniqueOrgs.filter((_, i) => orgChecks[i]));

  for (const { org, fullId, tag, model } of candidates) {
    if (!verifiedOrgs.has(org)) continue;
    const downloads = Number(model.downloads || 0);
    const likes = Number(model.likes || 0);

    const ts = parseSourceTimestamp(model.lastModified as string);
    const signals: LeadSignalType[] = ["huggingface_active_dataset_model"];
    const modalities: AnnotationModality[] = [tag.modality];

    leads.push({
      id: `lead_hf_${org.toLowerCase()}`,
      companyName: org,
      // The Hugging Face profile is the only verified web presence we have for this org.
      companyDomain: `huggingface.co/${org}`,
      websiteUrl: `https://huggingface.co/${org}`,
      huggingfaceUrl: `https://huggingface.co/${org}`,
      publicEmails: [],
      industry: "AI model / dataset organization (Hugging Face)",
      modalities,
      signalTypes: signals,
      signalEvidence: [
        `Updated ${tag.tag} model "${fullId}" on Hugging Face (${downloads} downloads, ${likes} likes)`,
      ],
      urgencyScore: computeLeadUrgency(signals, ts.publishedAt, modalities),
      activeRoles: [],
      publishedAt: ts.publishedAt,
      timestampPrecision: ts.precision,
      firstSeenAt: nowIso,
      pipelineStatus: "new",
    });
  }

  return mergeLeads(leads).slice(0, 25);
}

/** HN job posts are titled like "Acme (YC W24) Is Hiring ..." or "Acme is hiring a ...". */
export function companyFromHnJobTitle(title: string): string {
  const m =
    title.match(/^(.{2,60}?)\s*\((?:YC|S\d|W\d)[^)]*\)/i) ||
    title.match(/^(.{2,60}?)\s+(?:is|are)\s+hiring\b/i);
  if (!m) return "";
  const name = m[1].replace(/^\s*(?:hiring|launch hn|show hn)\s*:?\s*/i, "").trim();
  return name.length >= 2 && !isPlaceholderCompany(name) ? name : "";
}

export async function discoverHackerNewsLeads(): Promise<AnnotationLead[]> {
  const nowIso = new Date().toISOString();
  const jobIdsRes = await fetchJsonSafe<number[]>(
    "https://hacker-news.firebaseio.com/v0/jobstories.json",
    6_000
  );
  const ids = (jobIdsRes.data || []).slice(0, 40);
  if (ids.length === 0) return [];

  const items = await Promise.allSettled(
    ids.map((id) =>
      fetchJsonSafe<Record<string, unknown>>(
        `https://hacker-news.firebaseio.com/v0/item/${id}.json`,
        5_000
      )
    )
  );

  const leads: AnnotationLead[] = [];
  for (const r of items) {
    if (r.status !== "fulfilled" || !r.value.data) continue;
    const item = r.value.data;
    if (item.type !== "job" || item.dead || item.deleted) continue;
    const title = String(item.title || "");
    const text = stripHtml(String(item.text || ""));
    const combined = `${title} ${text}`;

    if (
      !/\b(ai|ml|machine learning|computer vision|annotat\w*|label(?:ing|ling)|rlhf|evals?|llms?|speech|audio|voice|ocr|robotics|autonomous|dataset|data\s+ops)\b/i.test(
        combined
      )
    ) {
      continue;
    }

    const companyName = companyFromHnJobTitle(title);
    if (!companyName) continue;

    const hnUrl = `https://news.ycombinator.com/item?id=${String(item.id)}`;
    const postUrl = safeHttpUrl(item.url) || hnUrl;
    const postDomain = item.url ? normalizeDomain(String(item.url)) : "";
    const domain = postDomain && !isPlatformHost(postDomain) ? postDomain : "";
    const check = detectAnnotationNeed(title, text);
    const ts = parseSourceTimestamp(item.time as number);
    const signals: LeadSignalType[] = ["hackernews_live_hiring_launch"];
    const emails = Array.from(
      new Set((combined.match(/[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/g) || []).slice(0, 3))
    );

    leads.push({
      id: `lead_hn_${String(item.id)}`,
      companyName,
      companyDomain: domain,
      websiteUrl: domain ? `https://${domain}` : "",
      careersUrl: postUrl,
      publicEmails: emails,
      industry: "Tech / AI startup (HN job post)",
      modalities: check.modalities,
      signalTypes: signals,
      signalEvidence: [`HN job post: "${title.slice(0, 120)}"`],
      urgencyScore: computeLeadUrgency(signals, ts.publishedAt, check.modalities),
      activeRoles: [{ title, url: postUrl, source: "Hacker News Jobs", postedAt: ts.publishedAt }],
      publishedAt: ts.publishedAt,
      timestampPrecision: ts.precision,
      firstSeenAt: nowIso,
      pipelineStatus: "new",
    });
  }

  return mergeLeads(leads);
}

export async function discoverGitHubAiLeads(): Promise<AnnotationLead[]> {
  const nowIso = new Date().toISOString();
  const url =
    "https://api.github.com/search/repositories?q=(data-annotation+OR+rlhf+OR+computer-vision+OR+speech-recognition+OR+document-ocr)+stars:>25&sort=updated&order=desc&per_page=20";
  const res = await fetchJsonSafe<{ items?: Array<Record<string, unknown>> }>(url, 8_000, {
    Accept: "application/vnd.github+json",
  });
  if (!res.ok || !res.data?.items) return [];

  const leads: AnnotationLead[] = [];
  for (const repo of res.data.items) {
    const owner = (repo.owner as { login?: string; type?: string; html_url?: string } | undefined) || {};
    if (owner.type !== "Organization" || !owner.login) continue;
    const desc = String(repo.description || "");
    const check = detectAnnotationNeed(String(repo.name || ""), desc);
    const modalities: AnnotationModality[] = check.modalities;
    const homepage = safeHttpUrl(repo.homepage);
    const homeDomain = homepage ? normalizeDomain(homepage) : "";
    const domain =
      homeDomain && !isPlatformHost(homeDomain) ? homeDomain : `github.com/${owner.login}`;
    const ts = parseSourceTimestamp((repo.pushed_at as string) || (repo.updated_at as string));
    const signals: LeadSignalType[] = ["github_ai_vision_repo"];

    leads.push({
      id: `lead_gh_${owner.login.toLowerCase()}`,
      companyName: owner.login,
      companyDomain: domain,
      websiteUrl: homepage || String(owner.html_url || ""),
      githubUrl: String(owner.html_url || ""),
      publicEmails: [],
      industry: "AI / Open-Source / ML Infra",
      modalities,
      signalTypes: signals,
      signalEvidence: [
        `Active GitHub org "${owner.login}" updated "${String(repo.full_name)}" (${String(
          repo.stargazers_count || 0
        )} stars): ${desc.slice(0, 100)}`,
      ],
      urgencyScore: computeLeadUrgency(signals, ts.publishedAt, modalities),
      activeRoles: [],
      publishedAt: ts.publishedAt,
      timestampPrecision: ts.precision,
      firstSeenAt: nowIso,
      pipelineStatus: "new",
    });
  }

  return mergeLeads(leads);
}

export async function discoverYcStartupLeads(): Promise<AnnotationLead[]> {
  const nowIso = new Date().toISOString();
  const res = await fetchJsonSafe<Array<Record<string, unknown>>>(
    "https://yc-oss.github.io/api/companies/all.json",
    10_000
  );
  if (!res.ok || !Array.isArray(res.data)) return [];

  const targets = res.data
    .filter((c) => {
      if (String(c.status || "").toLowerCase() !== "active") return false;
      const hay = `${c.one_liner || ""} ${c.long_description || ""} ${(c.tags as string[] || []).join(" ")}`.toLowerCase();
      return /\b(computer vision|annotation|labeling|rlhf|autonomous|robotics|medical imaging|speech|ocr|multimodal|ai agent|evaluation|synthetic data)\b/.test(
        hay
      );
    })
    .slice(0, 35);

  return targets.map((c) => {
    const website = safeHttpUrl(c.website);
    const ycProfile = `ycombinator.com/companies/${String(c.slug || "")}`;
    const domain = website ? normalizeDomain(website) : ycProfile;
    const fullDesc = `${String(c.one_liner || "")} ${String(c.long_description || "")}`;
    const check = detectAnnotationNeed(String(c.name || ""), fullDesc);
    const modalities: AnnotationModality[] = check.modalities;
    // YC's "isHiring" covers any role, so it is not evidence of annotator hiring.
    const signals: LeadSignalType[] = ["yc_ai_startup"];

    return {
      id: `lead_yc_${String(c.id || c.slug)}`,
      companyName: String(c.name || ""),
      companyDomain: domain,
      websiteUrl: website || `https://www.${ycProfile}`,
      publicEmails: [],
      country: String(c.all_locations || ""),
      industry: String(c.industry || "AI / YC Startup"),
      companyStage: `YC ${String(c.batch || "")}`.trim(),
      companySize: c.team_size ? `${String(c.team_size)} employees` : undefined,
      modalities,
      signalTypes: signals,
      signalEvidence: [
        `YC ${String(c.batch || "")}${c.isHiring ? " (Actively Hiring)" : ""}: ${String(
          c.one_liner || ""
        )}`,
      ],
      urgencyScore: computeLeadUrgency(signals, null, modalities),
      activeRoles: [],
      publishedAt: null,
      timestampPrecision: "unknown",
      firstSeenAt: nowIso,
      pipelineStatus: "new",
    };
  });
}

export async function enrichCompanyDomain(rawUrlOrDomain: string): Promise<AnnotationLead | null> {
  const domain = normalizeDomain(rawUrlOrDomain);
  if (!domain || !domain.includes(".")) return null;
  const baseUrl = rawUrlOrDomain.startsWith("http")
    ? rawUrlOrDomain
    : `https://${domain}`;
  const nowIso = new Date().toISOString();

  let origin: string;
  try {
    origin = new URL(baseUrl).origin;
  } catch {
    return null;
  }
  const pages = [baseUrl, `${origin}/contact`, `${origin}/careers`];
  const fetched = await Promise.allSettled(pages.map((p) => fetchPublicText(p, 6_500)));

  let combinedText = "";
  let careersUrl: string | undefined;
  let contactUrl: string | undefined;
  let linkedinUrl: string | undefined;
  let githubUrl: string | undefined;
  const emails = new Set<string>();
  let titleGuess = domain;

  for (let i = 0; i < fetched.length; i++) {
    const r = fetched[i];
    if (r.status !== "fulfilled" || !r.value.ok) continue;
    const html = r.value.text;
    const $ = cheerio.load(html);
    if (i === 0) {
      titleGuess =
        $('meta[property="og:site_name"]').attr("content") ||
        $("title").text().split(/[|\-–]/)[0]?.trim() ||
        domain;
    }
    $("a[href]").each((_, el) => {
      const href = ($(el).attr("href") || "").trim();
      if (href.startsWith("mailto:")) {
        const email = href.replace(/^mailto:/i, "").split("?")[0].trim();
        if (email.includes("@")) emails.add(email);
      } else if (/linkedin\.com\/company\//i.test(href) && !linkedinUrl) {
        linkedinUrl = safeHttpUrl(href) || undefined;
      } else if (/github\.com\//i.test(href) && !githubUrl) {
        githubUrl = safeHttpUrl(href) || undefined;
      } else if (/\/careers|\/jobs/i.test(href) && !careersUrl) {
        try {
          careersUrl = new URL(href, baseUrl).toString();
        } catch {
          // ignore
        }
      } else if (/\/contact/i.test(href) && !contactUrl) {
        try {
          contactUrl = new URL(href, baseUrl).toString();
        } catch {
          // ignore
        }
      }
    });

    const bodyText = $("body").text().replace(/\s+/g, " ");
    combinedText += ` ${bodyText.slice(0, 4000)}`;
    const bodyEmails = bodyText.match(/[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/g) || [];
    for (const e of bodyEmails.slice(0, 4)) {
      if (!/\.(png|jpg|svg|webp)$/i.test(e)) emails.add(e);
    }
  }

  if (!combinedText.trim()) return null;

  const check = detectAnnotationNeed(titleGuess, combinedText);
  const modalities: AnnotationModality[] = check.modalities;
  const signals: LeadSignalType[] = ["direct_domain_crawl"];

  return {
    id: `lead_domain_${domain}`,
    companyName: titleGuess.slice(0, 60),
    companyDomain: domain,
    websiteUrl: baseUrl,
    careersUrl,
    contactUrl,
    linkedinUrl,
    githubUrl,
    publicEmails: Array.from(emails).slice(0, 5),
    industry: "Direct Company Analysis",
    modalities,
    signalTypes: signals,
    signalEvidence: [
      `Direct domain scan on ${domain}: ${
        modalities.length ? `detected ${modalities.join(", ")} signals` : "no clear data-modality signals"
      }${
        emails.size > 0 ? ` (${emails.size} public email(s) found)` : ""
      }`,
    ],
    urgencyScore: computeLeadUrgency(signals, null, modalities),
    activeRoles: [],
    // A crawl has no publication date; firstSeenAt records when we looked.
    publishedAt: null,
    timestampPrecision: "unknown",
    firstSeenAt: nowIso,
    pipelineStatus: "new",
  };
}
