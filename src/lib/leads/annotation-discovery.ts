import * as cheerio from "cheerio";
import type {
  AnnotationLead,
  AnnotationModality,
  JobListing,
  LeadSignalType,
} from "@/types";
import { fetchJsonSafe, fetchTextSafe } from "@/lib/connectors/http-utils";
import { detectAnnotationNeed } from "@/lib/classifiers/role-and-skills";
import { parseSourceTimestamp } from "@/lib/freshness";
import { stripHtml } from "@/lib/normalizer";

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

export function computeLeadUrgency(signals: LeadSignalType[], publishedAt: string | null, modalities: AnnotationModality[]): number {
  let score = 20;
  if (signals.includes("active_annotator_hiring")) score += 40;
  if (signals.includes("ml_data_ops_leadership")) score += 25;
  if (signals.includes("hackernews_live_hiring_launch")) score += 22;
  if (signals.includes("huggingface_active_dataset_model")) score += 18;
  if (signals.includes("github_ai_vision_repo")) score += 16;
  if (signals.includes("yc_ai_startup")) score += 15;
  if (signals.includes("direct_domain_crawl")) score += 12;

  score += Math.min(12, modalities.length * 4);

  if (publishedAt) {
    const ageHours = (Date.now() - Date.parse(publishedAt)) / 3_600_000;
    if (ageHours <= 1) score += 12;
    else if (ageHours <= 24) score += 8;
    else if (ageHours <= 168) score += 4;
  }

  return Math.min(100, Math.max(10, score));
}

export function mergeLeads(leads: AnnotationLead[]): AnnotationLead[] {
  const byKey = new Map<string, AnnotationLead>();
  for (const lead of leads) {
    const key = (lead.companyDomain || lead.companyName).toLowerCase().trim();
    const cur = byKey.get(key);
    if (!cur) {
      byKey.set(key, lead);
      continue;
    }
    const modalities = Array.from(new Set([...cur.modalities, ...lead.modalities]));
    const signalTypes = Array.from(new Set([...cur.signalTypes, ...lead.signalTypes]));
    const signalEvidence = Array.from(new Set([...cur.signalEvidence, ...lead.signalEvidence])).slice(0, 6);
    const publicEmails = Array.from(new Set([...cur.publicEmails, ...lead.publicEmails]));
    const activeRoles = [...cur.activeRoles, ...lead.activeRoles].slice(0, 8);
    const publishedAt = cur.publishedAt || lead.publishedAt;

    byKey.set(key, {
      ...cur,
      websiteUrl: cur.websiteUrl || lead.websiteUrl,
      careersUrl: cur.careersUrl || lead.careersUrl,
      contactUrl: cur.contactUrl || lead.contactUrl,
      linkedinUrl: cur.linkedinUrl || lead.linkedinUrl,
      githubUrl: cur.githubUrl || lead.githubUrl,
      huggingfaceUrl: cur.huggingfaceUrl || lead.huggingfaceUrl,
      publicEmails,
      modalities,
      signalTypes,
      signalEvidence,
      activeRoles,
      publishedAt,
      urgencyScore: computeLeadUrgency(signalTypes, publishedAt, modalities),
    });
  }
  return Array.from(byKey.values()).sort((a, b) => b.urgencyScore - a.urgencyScore);
}

export function extractLeadsFromJobs(jobs: JobListing[]): AnnotationLead[] {
  const out: AnnotationLead[] = [];
  const nowIso = new Date().toISOString();

  for (const job of jobs) {
    const full = `${job.title} ${job.descriptionFull || job.descriptionSnippet}`;
    const check = detectAnnotationNeed(job.title, full);
    const isOpsLead = /\b(head of data|data operations|ml data|annotation lead|labeling manager|ground truth)\b/i.test(
      job.title
    );
    if (!check.isAnnotationRelated && !isOpsLead && job.roleCategory !== "annotation_labeling") {
      continue;
    }

    const domain = job.companyDomain
      ? normalizeDomain(job.companyDomain)
      : normalizeDomain(job.applyUrl);
    const signals: LeadSignalType[] = [
      isOpsLead ? "ml_data_ops_leadership" : "active_annotator_hiring",
    ];
    const modalities: AnnotationModality[] =
      check.modalities.length > 0 ? check.modalities : ["text_nlp_rlhf"];
    const emails = Array.from(
      new Set((full.match(/[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/g) || []).slice(0, 3))
    );

    out.push({
      id: `lead_${domain}_${job.company.toLowerCase().replace(/[^a-z0-9]+/g, "")}`,
      companyName: job.company,
      companyDomain: domain,
      websiteUrl: job.companyDomain || `https://${domain}`,
      careersUrl: job.applyUrl,
      publicEmails: emails,
      country: job.country,
      industry: job.roleCategory === "medical_aapc" ? "Healthcare / Clinical AI" : "AI & Data Operations",
      companyStage: job.companyStage,
      companySize: job.companySize,
      modalities,
      signalTypes: signals,
      signalEvidence: [
        `Actively hiring "${job.title}" on ${job.sourceLabel} (${job.locationRaw})`,
      ],
      urgencyScore: computeLeadUrgency(signals, job.publishedAt, modalities),
      activeRoles: [
        {
          title: job.title,
          url: job.applyUrl,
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

  for (const res of settled) {
    if (res.status !== "fulfilled") continue;
    const { tag, data } = res.value;
    for (const model of data) {
      const fullId = String(model.id || "");
      const [org] = fullId.split("/");
      if (!org || org.length < 3 || /^(user|test|demo)/i.test(org)) continue;
      // Prefer organizations with multiple downloads/likes or commercial naming
      const downloads = Number(model.downloads || 0);
      const likes = Number(model.likes || 0);
      if (downloads < 5 && likes < 1) continue;

      const ts = parseSourceTimestamp(model.lastModified as string);
      const signals: LeadSignalType[] = ["huggingface_active_dataset_model"];
      const modalities: AnnotationModality[] = [tag.modality];

      leads.push({
        id: `lead_hf_${org.toLowerCase()}`,
        companyName: org,
        companyDomain: `${org.toLowerCase()}.ai`,
        websiteUrl: `https://huggingface.co/${org}`,
        huggingfaceUrl: `https://huggingface.co/${org}`,
        publicEmails: [],
        industry: "AI Model / Dataset Org",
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
  }

  return mergeLeads(leads).slice(0, 25);
}

export async function discoverHackerNewsLeads(): Promise<AnnotationLead[]> {
  const nowIso = new Date().toISOString();
  const jobIdsRes = await fetchJsonSafe<number[]>(
    "https://hacker-news.firebaseio.com/v0/jobstories.json",
    6_000
  );
  const newIdsRes = await fetchJsonSafe<number[]>(
    "https://hacker-news.firebaseio.com/v0/newstories.json",
    6_000
  );

  const ids = [
    ...(jobIdsRes.data || []).slice(0, 25),
    ...(newIdsRes.data || []).slice(0, 20),
  ];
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
    const title = String(item.title || "");
    const text = stripHtml(String(item.text || ""));
    const combined = `${title} ${text}`;

    if (
      !/\b(ai|ml|vision|annotat|label|rlhf|eval|llm|speech|audio|voice|ocr|robotics|autonomous|medical\s+ai|dataset|data\s+ops)\b/i.test(
        combined
      )
    ) {
      continue;
    }

    const url = String(item.url || `https://news.ycombinator.com/item?id=${String(item.id)}`);
    const domain = item.url ? normalizeDomain(String(item.url)) : "news.ycombinator.com";
    const companyMatch = title.match(/^([A-Z][A-Za-z0-9.& -]{1,35}?)\s*(?:\(|is\s+hiring|:|-)/);
    const companyName = companyMatch ? companyMatch[1].trim() : domain.split(".")[0] || "YC/HN Startup";
    const check = detectAnnotationNeed(title, text);
    const modalities: AnnotationModality[] =
      check.modalities.length > 0 ? check.modalities : ["text_nlp_rlhf"];
    const ts = parseSourceTimestamp(item.time as number);
    const signals: LeadSignalType[] = ["hackernews_live_hiring_launch"];
    const emails = Array.from(
      new Set((combined.match(/[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/g) || []).slice(0, 3))
    );

    leads.push({
      id: `lead_hn_${String(item.id)}`,
      companyName,
      companyDomain: domain,
      websiteUrl: url,
      publicEmails: emails,
      industry: "Tech / AI Startup (YC & HN)",
      modalities,
      signalTypes: signals,
      signalEvidence: [`HN Live (${item.type}): "${title.slice(0, 120)}"`],
      urgencyScore: computeLeadUrgency(signals, ts.publishedAt, modalities),
      activeRoles:
        item.type === "job"
          ? [{ title, url, source: "Hacker News Jobs", postedAt: ts.publishedAt }]
          : [],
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
    const modalities: AnnotationModality[] =
      check.modalities.length > 0 ? check.modalities : ["image_video_cv"];
    const homepage = String(repo.homepage || "");
    const domain = homepage ? normalizeDomain(homepage) : `${owner.login.toLowerCase()}.dev`;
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
    const website = String(c.website || "");
    const domain = website ? normalizeDomain(website) : `${String(c.slug || "yc")}.com`;
    const fullDesc = `${String(c.one_liner || "")} ${String(c.long_description || "")}`;
    const check = detectAnnotationNeed(String(c.name || ""), fullDesc);
    const modalities: AnnotationModality[] =
      check.modalities.length > 0 ? check.modalities : ["text_nlp_rlhf"];
    const signals: LeadSignalType[] = ["yc_ai_startup"];
    if (c.isHiring) signals.push("active_annotator_hiring");

    return {
      id: `lead_yc_${String(c.id || c.slug)}`,
      companyName: String(c.name || ""),
      companyDomain: domain,
      websiteUrl: website || `https://www.ycombinator.com/companies/${String(c.slug || "")}`,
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

  const pages = [baseUrl, `${new URL(baseUrl).origin}/contact`, `${new URL(baseUrl).origin}/careers`];
  const fetched = await Promise.allSettled(pages.map((p) => fetchTextSafe(p, 6_500)));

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
        linkedinUrl = href;
      } else if (/github\.com\//i.test(href) && !githubUrl) {
        githubUrl = href;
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
  const modalities: AnnotationModality[] =
    check.modalities.length > 0 ? check.modalities : ["text_nlp_rlhf"];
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
      `Direct domain scan on ${domain}: detected ${modalities.join(", ")} needs${
        emails.size > 0 ? ` (${emails.size} public email(s) found)` : ""
      }`,
    ],
    urgencyScore: computeLeadUrgency(signals, nowIso, modalities),
    activeRoles: [],
    publishedAt: nowIso,
    timestampPrecision: "second",
    firstSeenAt: nowIso,
    pipelineStatus: "new",
  };
}
