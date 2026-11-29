import type { JobListing } from "@/types";
import { fetchJsonSafe } from "@/lib/connectors/http-utils";
import { normalizeRawJob } from "@/lib/normalizer";

export interface AtsBoardTarget {
  ats: "greenhouse" | "lever" | "ashby" | "workable" | "smartrecruiters";
  slug: string;
  companyName: string;
  domain: string;
  focus: "remote_global" | "ai_annotation" | "enterprise_tech";
}

// Curated registry of verified remote-first, global & AI/annotation ATS boards
export const DEFAULT_ATS_TARGETS: AtsBoardTarget[] = [
  // Remote-first / Global Tech
  { ats: "greenhouse", slug: "gitlab", companyName: "GitLab", domain: "gitlab.com", focus: "remote_global" },
  { ats: "greenhouse", slug: "canonical", companyName: "Canonical", domain: "canonical.com", focus: "remote_global" },
  { ats: "greenhouse", slug: "remotecom", companyName: "Remote", domain: "remote.com", focus: "remote_global" },
  { ats: "greenhouse", slug: "automattic", companyName: "Automattic", domain: "automattic.com", focus: "remote_global" },
  { ats: "greenhouse", slug: "grafanalabs", companyName: "Grafana Labs", domain: "grafana.com", focus: "remote_global" },
  { ats: "greenhouse", slug: "sourcegraph91", companyName: "Sourcegraph", domain: "sourcegraph.com", focus: "remote_global" },
  { ats: "greenhouse", slug: "binance", companyName: "Binance", domain: "binance.com", focus: "remote_global" },
  { ats: "ashby", slug: "deel", companyName: "Deel", domain: "deel.com", focus: "remote_global" },
  { ats: "ashby", slug: "posthog", companyName: "PostHog", domain: "posthog.com", focus: "remote_global" },
  { ats: "ashby", slug: "linear", companyName: "Linear", domain: "linear.app", focus: "remote_global" },
  { ats: "ashby", slug: "supabase", companyName: "Supabase", domain: "supabase.com", focus: "remote_global" },
  { ats: "ashby", slug: "zapier", companyName: "Zapier", domain: "zapier.com", focus: "remote_global" },
  // AI, Annotation, Labeling & Eval leaders
  { ats: "greenhouse", slug: "scaleai", companyName: "Scale AI", domain: "scale.com", focus: "ai_annotation" },
  { ats: "greenhouse", slug: "anthropic", companyName: "Anthropic", domain: "anthropic.com", focus: "ai_annotation" },
  { ats: "greenhouse", slug: "labelbox", companyName: "Labelbox", domain: "labelbox.com", focus: "ai_annotation" },
  { ats: "greenhouse", slug: "snorkelai", companyName: "Snorkel AI", domain: "snorkel.ai", focus: "ai_annotation" },
  { ats: "greenhouse", slug: "invisibletech", companyName: "Invisible Technologies", domain: "invisible.co", focus: "ai_annotation" },
  { ats: "greenhouse", slug: "turing", companyName: "Turing", domain: "turing.com", focus: "ai_annotation" },
  { ats: "greenhouse", slug: "prolific", companyName: "Prolific", domain: "prolific.com", focus: "ai_annotation" },
  { ats: "greenhouse", slug: "appen", companyName: "Appen", domain: "appen.com", focus: "ai_annotation" },
  { ats: "greenhouse", slug: "databricks", companyName: "Databricks", domain: "databricks.com", focus: "enterprise_tech" },
  { ats: "ashby", slug: "openai", companyName: "OpenAI", domain: "openai.com", focus: "ai_annotation" },
  { ats: "ashby", slug: "cohere", companyName: "Cohere", domain: "cohere.com", focus: "ai_annotation" },
  { ats: "ashby", slug: "mercor", companyName: "Mercor", domain: "mercor.com", focus: "ai_annotation" },
  { ats: "ashby", slug: "perplexity", companyName: "Perplexity", domain: "perplexity.ai", focus: "enterprise_tech" },
  { ats: "ashby", slug: "elevenlabs", companyName: "ElevenLabs", domain: "elevenlabs.io", focus: "enterprise_tech" },
  { ats: "lever", slug: "turing", companyName: "Turing", domain: "turing.com", focus: "ai_annotation" },
  { ats: "lever", slug: "invisible", companyName: "Invisible Technologies", domain: "invisible.co", focus: "ai_annotation" },
  { ats: "lever", slug: "palantir", companyName: "Palantir", domain: "palantir.com", focus: "enterprise_tech" },
  { ats: "workable", slug: "huggingface", companyName: "Hugging Face", domain: "huggingface.co", focus: "ai_annotation" },
  { ats: "smartrecruiters", slug: "ServiceNow", companyName: "ServiceNow", domain: "servicenow.com", focus: "enterprise_tech" },
  { ats: "smartrecruiters", slug: "Experian", companyName: "Experian", domain: "experian.com", focus: "enterprise_tech" },
  { ats: "smartrecruiters", slug: "Canva", companyName: "Canva", domain: "canva.com", focus: "remote_global" },
];

export async function fetchGreenhouseBoard(
  slug: string,
  companyName: string,
  domain?: string
): Promise<JobListing[]> {
  const url = `https://boards-api.greenhouse.io/v1/boards/${encodeURIComponent(
    slug
  )}/jobs?content=true&pay_transparency=true`;
  const res = await fetchJsonSafe<{ jobs?: Array<Record<string, unknown>> }>(url, 9_500);
  if (!res.ok || !res.data?.jobs) return [];

  return res.data.jobs.map((j) => {
    const loc = (j.location as { name?: string } | undefined)?.name || "";
    const meta = Array.isArray(j.metadata)
      ? (j.metadata as Array<{ name?: string; value?: unknown }>)
      : [];
    const workplaceMeta = meta.find((m) =>
      /workplace|remote/i.test(String(m.name || ""))
    );
    const payRanges = Array.isArray(j.pay_input_ranges)
      ? (j.pay_input_ranges as Array<{
          min_cents?: number;
          max_cents?: number;
          currency_type?: string;
          title?: string;
          blurb?: string;
        }>)
      : [];
    const pay = payRanges[0];
    const payLabel = `${pay?.title || ""} ${pay?.blurb || ""}`.toLowerCase();
    const payPeriod: JobListing["salaryPeriod"] = /\bhour/.test(payLabel)
      ? "hour"
      : /\bmonth/.test(payLabel)
      ? "month"
      : "year";
    const depts = Array.isArray(j.departments)
      ? (j.departments as Array<{ name?: string }>).map((d) => d.name).filter(Boolean)
      : [];

    return normalizeRawJob({
      id: `greenhouse_${slug}_${String(j.id)}`,
      title: String(j.title || ""),
      company: companyName || slug,
      companyDomain: domain ? `https://${domain}` : undefined,
      source: "greenhouse",
      sourceLabel: `Greenhouse (${companyName})`,
      sourceUrl: String(j.absolute_url || `https://boards.greenhouse.io/${slug}`),
      applyUrl: String(j.absolute_url || `https://boards.greenhouse.io/${slug}`),
      atsType: "greenhouse",
      locationRaw: loc,
      explicitWorkplace: workplaceMeta ? String(workplaceMeta.value) : null,
      salaryMin: pay?.min_cents ? Math.round(pay.min_cents / 100) : undefined,
      salaryMax: pay?.max_cents ? Math.round(pay.max_cents / 100) : undefined,
      salaryCurrency: pay?.currency_type,
      salaryPeriod: payPeriod,
      descriptionHtmlOrText: String(j.content || ""),
      // updated_at changes on every edit, so it is not a posting date.
      publishedRaw: (j.first_published as string) || null,
      verificationTier: "direct_ats",
      extraSkills: depts as string[],
    });
  });
}

export async function fetchLeverBoard(
  slug: string,
  companyName: string,
  domain?: string
): Promise<JobListing[]> {
  const url = `https://api.lever.co/v0/postings/${encodeURIComponent(slug)}?mode=json`;
  const res = await fetchJsonSafe<Array<Record<string, unknown>>>(url, 9_500);
  if (!res.ok || !Array.isArray(res.data)) return [];

  return res.data.map((j) => {
    const cats = (j.categories as Record<string, unknown> | undefined) || {};
    const sal = (j.salaryRange as Record<string, unknown> | undefined) || {};
    const interval = String(sal.interval || "").toLowerCase();
    const period: JobListing["salaryPeriod"] = interval.includes("hour")
      ? "hour"
      : interval.includes("month")
      ? "month"
      : interval.includes("year")
      ? "year"
      : undefined;

    const listsHtml = Array.isArray(j.lists)
      ? (j.lists as Array<{ text?: string; content?: string }>)
          .map((l) => `${l.text || ""} ${l.content || ""}`)
          .join("\n")
      : "";

    return normalizeRawJob({
      id: `lever_${slug}_${String(j.id)}`,
      title: String(j.text || ""),
      company: companyName || slug,
      companyDomain: domain ? `https://${domain}` : undefined,
      source: "lever",
      sourceLabel: `Lever (${companyName})`,
      sourceUrl: String(j.hostedUrl || `https://jobs.lever.co/${slug}`),
      applyUrl: String(j.applyUrl || j.hostedUrl || `https://jobs.lever.co/${slug}`),
      atsType: "lever",
      locationRaw: String(cats.location || ""),
      explicitWorkplace: String(j.workplaceType || ""),
      employmentTypeHint: String(cats.commitment || ""),
      salaryMin: typeof sal.min === "number" ? sal.min : undefined,
      salaryMax: typeof sal.max === "number" ? sal.max : undefined,
      salaryCurrency: sal.currency ? String(sal.currency) : undefined,
      salaryPeriod: period,
      salaryRaw: j.salaryDescriptionPlain ? String(j.salaryDescriptionPlain) : undefined,
      descriptionHtmlOrText: `${String(j.descriptionPlain || j.description || "")}\n${listsHtml}`,
      publishedRaw: (j.createdAt as number) ?? null,
      verificationTier: "direct_ats",
      extraSkills: [cats.team, cats.department].filter(Boolean).map(String),
    });
  });
}

const ashbyBoardStatus = new Map<string, { up: boolean; at: number }>();

async function isAshbyHostedBoardUp(slug: string): Promise<boolean> {
  const cached = ashbyBoardStatus.get(slug);
  if (cached && Date.now() - cached.at < 6 * 3_600_000) return cached.up;
  let up = true;
  try {
    const res = await fetch(`https://jobs.ashbyhq.com/${encodeURIComponent(slug)}`, {
      method: "GET",
      redirect: "follow",
      signal: AbortSignal.timeout(5_000),
      headers: { "User-Agent": "Mozilla/5.0 (compatible; JobsRadar/1.0)" },
    });
    up = res.status !== 404;
    res.body?.cancel().catch(() => {});
  } catch {
    up = true; // network hiccup: keep the API URLs rather than guessing
  }
  ashbyBoardStatus.set(slug, { up, at: Date.now() });
  return up;
}

export async function fetchAshbyBoard(
  slug: string,
  companyName: string,
  domain?: string
): Promise<JobListing[]> {
  const url = `https://api.ashbyhq.com/posting-api/job-board/${encodeURIComponent(
    slug
  )}?includeCompensation=true`;
  const [res, hostedBoardUp] = await Promise.all([
    fetchJsonSafe<{ jobs?: Array<Record<string, unknown>> }>(url, 9_500),
    isAshbyHostedBoardUp(slug),
  ]);
  if (!res.ok || !res.data?.jobs) return [];
  // Some companies (e.g. PostHog) disable the hosted Ashby board, so every jobUrl 404s; their own
  // careers page is the working destination.
  const fallbackUrl = domain ? `https://${domain}/careers` : `https://jobs.ashbyhq.com/${slug}`;

  return res.data.jobs.map((j) => {
    const comp = (j.compensation as Record<string, unknown> | undefined) || {};
    const secondary = Array.isArray(j.secondaryLocations)
      ? (j.secondaryLocations as Array<{ location?: string }>)
          .map((s) => s.location)
          .filter(Boolean)
      : [];
    const locAll = [String(j.location || ""), ...secondary].filter(Boolean).join(" | ");
    return normalizeRawJob({
      id: `ashby_${slug}_${String(j.id || j.jobUrl)}`,
      title: String(j.title || ""),
      company: companyName || slug,
      companyDomain: domain ? `https://${domain}` : undefined,
      source: "ashby",
      sourceLabel: `Ashby (${companyName})`,
      sourceUrl: hostedBoardUp ? String(j.jobUrl || fallbackUrl) : fallbackUrl,
      applyUrl: hostedBoardUp ? String(j.jobUrl || j.applyUrl || fallbackUrl) : fallbackUrl,
      atsType: "ashby",
      locationRaw: locAll,
      explicitWorkplace: String(j.workplaceType || ""),
      employmentTypeHint: String(j.employmentType || ""),
      salaryRaw: String(
        comp.scrapeableCompensationSalarySummary || comp.compensationTierSummary || ""
      ),
      descriptionHtmlOrText: String(j.descriptionPlain || j.descriptionHtml || ""),
      publishedRaw: (j.publishedAt as string) ?? null,
      verificationTier: "direct_ats",
      extraSkills: [j.department, j.team].filter(Boolean).map(String),
    });
  });
}

export async function fetchWorkableBoard(
  slug: string,
  companyName: string,
  domain?: string
): Promise<JobListing[]> {
  const url = `https://apply.workable.com/api/v3/accounts/${encodeURIComponent(slug)}/jobs`;
  try {
    const res = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify({ query: "", location: [], department: [], worktype: [] }),
      signal: AbortSignal.timeout(9_000),
    });
    if (!res.ok) return [];
    const json = (await res.json()) as { results?: Array<Record<string, unknown>> };
    if (!Array.isArray(json.results)) return [];

    return json.results.map((j) => {
      const loc = (j.location as Record<string, unknown> | undefined) || {};
      const locStr = [loc.city, loc.region, loc.country].filter(Boolean).join(", ");
      const shortcode = String(j.shortcode || "");
      const jobUrl = `https://apply.workable.com/${slug}/j/${shortcode}/`;
      return normalizeRawJob({
        id: `workable_${slug}_${shortcode}`,
        title: String(j.title || ""),
        company: companyName || slug,
        companyDomain: domain ? `https://${domain}` : undefined,
        source: "workable",
        sourceLabel: `Workable (${companyName})`,
        sourceUrl: jobUrl,
        applyUrl: jobUrl,
        atsType: "workable",
        locationRaw: j.remote ? ["Remote", locStr].filter(Boolean).join(" • ") : locStr,
        country: loc.country ? String(loc.country) : undefined,
        explicitWorkplace: j.remote ? "Remote" : null,
        employmentTypeHint: String(j.type || ""),
        descriptionHtmlOrText: String(j.department || ""),
        publishedRaw: (j.published as string) ?? null,
        verificationTier: "direct_ats",
      });
    });
  } catch {
    return [];
  }
}

export async function fetchSmartRecruitersBoard(
  slug: string,
  companyName: string,
  domain?: string
): Promise<JobListing[]> {
  const url = `https://api.smartrecruiters.com/v1/companies/${encodeURIComponent(
    slug
  )}/postings?limit=50`;
  const res = await fetchJsonSafe<{ content?: Array<Record<string, unknown>> }>(url, 9_000);
  if (!res.ok || !res.data?.content) return [];

  return res.data.content.map((j) => {
    const loc = (j.location as Record<string, unknown> | undefined) || {};
    const locStr = [loc.city, loc.region, loc.country].filter(Boolean).join(", ");
    const id = String(j.id || "");
    const jobUrl = `https://jobs.smartrecruiters.com/${slug}/${id}`;
    return normalizeRawJob({
      id: `smartrecruiters_${slug}_${id}`,
      title: String(j.name || ""),
      company: companyName || slug,
      companyDomain: domain ? `https://${domain}` : undefined,
      source: "smartrecruiters",
      sourceLabel: `SmartRecruiters (${companyName})`,
      sourceUrl: jobUrl,
      applyUrl: jobUrl,
      atsType: "smartrecruiters",
      locationRaw: loc.remote ? ["Remote", locStr].filter(Boolean).join(" • ") : locStr,
      country: loc.country ? String(loc.country) : undefined,
      explicitWorkplace: loc.remote ? "Remote" : null,
      employmentTypeHint: String((j.typeOfEmployment as { label?: string } | undefined)?.label || ""),
      descriptionHtmlOrText: String((j.department as { label?: string } | undefined)?.label || ""),
      publishedRaw: (j.releasedDate as string) ?? null,
      verificationTier: "direct_ats",
    });
  });
}

export async function fetchAtsTarget(
  target: AtsBoardTarget,
  query: string
): Promise<JobListing[]> {
  let jobs: JobListing[] = [];
  if (target.ats === "greenhouse") {
    jobs = await fetchGreenhouseBoard(target.slug, target.companyName, target.domain);
  } else if (target.ats === "lever") {
    jobs = await fetchLeverBoard(target.slug, target.companyName, target.domain);
  } else if (target.ats === "ashby") {
    jobs = await fetchAshbyBoard(target.slug, target.companyName, target.domain);
  } else if (target.ats === "workable") {
    jobs = await fetchWorkableBoard(target.slug, target.companyName, target.domain);
  } else if (target.ats === "smartrecruiters") {
    jobs = await fetchSmartRecruitersBoard(target.slug, target.companyName, target.domain);
  }

  const tokens = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (tokens.length === 0) return jobs.slice(0, 40);
  return jobs
    .filter((j) => {
      const hay = `${j.title} ${j.descriptionSnippet} ${j.skills.join(" ")}`.toLowerCase();
      return tokens.some((t) => hay.includes(t));
    })
    .slice(0, 40);
}
