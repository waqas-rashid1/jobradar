import { XMLParser } from "fast-xml-parser";
import type { JobListing } from "@/types";
import { fetchJsonSafe, fetchTextSafe } from "@/lib/connectors/http-utils";
import { normalizeRawJob } from "@/lib/normalizer";

export async function fetchHimalayas(query: string): Promise<JobListing[]> {
  const q = encodeURIComponent(query || "analyst");
  const url = `https://himalayas.app/jobs/api/search?q=${q}&worldwide=true`;
  const res = await fetchJsonSafe<{ jobs?: Array<Record<string, unknown>> }>(url, 9_000);
  if (!res.ok || !res.data?.jobs) return [];

  return res.data.jobs.map((j) => {
    const restrictions = Array.isArray(j.locationRestrictions)
      ? (j.locationRestrictions as string[])
      : [];
    const explicitWorldwide = restrictions.length === 0;
    return normalizeRawJob({
      id: `himalayas_${String(j.guid || j.slug || j.title)}`,
      title: String(j.title || ""),
      company: String(j.companyName || "Unknown"),
      source: "himalayas",
      sourceLabel: "Himalayas",
      sourceUrl: String(j.guid || "https://himalayas.app/jobs"),
      applyUrl: String(j.applicationLink || j.guid || "https://himalayas.app/jobs"),
      locationRaw:
        restrictions.length > 0 ? `Remote (${restrictions.join(", ")})` : "Remote • Worldwide",
      explicitWorkplace: "Remote",
      explicitWorldwide,
      employmentTypeHint: String(j.employmentType || ""),
      salaryMin: typeof j.minSalary === "number" ? j.minSalary : undefined,
      salaryMax: typeof j.maxSalary === "number" ? j.maxSalary : undefined,
      salaryCurrency: String(j.currency || "USD"),
      salaryPeriod: "year",
      descriptionHtmlOrText: String(j.description || j.excerpt || ""),
      publishedRaw: (j.pubDate as string | number) ?? null,
      verificationTier: "official_board",
      extraSkills: Array.isArray(j.categories) ? (j.categories as string[]) : [],
    });
  });
}

export async function fetchArbeitnow(query: string): Promise<JobListing[]> {
  const res = await fetchJsonSafe<{ data?: Array<Record<string, unknown>> }>(
    "https://www.arbeitnow.com/api/job-board-api?page=1",
    9_000
  );
  if (!res.ok || !res.data?.data) return [];

  const qTokens = query.toLowerCase().split(/\s+/).filter(Boolean);
  return res.data.data
    .filter((j) => {
      if (qTokens.length === 0) return true;
      const hay = `${j.title || ""} ${j.company_name || ""} ${j.description || ""} ${(j.tags as string[] || []).join(" ")}`.toLowerCase();
      return qTokens.some((t) => hay.includes(t));
    })
    .slice(0, 60)
    .map((j) =>
      normalizeRawJob({
        id: `arbeitnow_${String(j.slug || j.url)}`,
        title: String(j.title || ""),
        company: String(j.company_name || "Unknown"),
        source: "arbeitnow",
        sourceLabel: "Arbeitnow",
        sourceUrl: String(j.url || "https://www.arbeitnow.com"),
        applyUrl: String(j.url || "https://www.arbeitnow.com"),
        locationRaw: j.remote ? `Remote • ${String(j.location || "Europe/Global")}` : String(j.location || ""),
        explicitWorkplace: j.remote ? "Remote" : null,
        employmentTypeHint: Array.isArray(j.job_types) ? String(j.job_types[0] || "") : "",
        descriptionHtmlOrText: String(j.description || ""),
        publishedRaw: (j.created_at as number | string) ?? null,
        verificationTier: "official_board",
        extraSkills: Array.isArray(j.tags) ? (j.tags as string[]) : [],
      })
    );
}

export async function fetchRemoteOk(query: string): Promise<JobListing[]> {
  const res = await fetchJsonSafe<Array<Record<string, unknown>>>(
    "https://remoteok.com/api",
    9_000
  );
  if (!res.ok || !Array.isArray(res.data)) return [];

  const rows = res.data.slice(1); // Skip legal notice element
  const qTokens = query.toLowerCase().split(/\s+/).filter(Boolean);

  return rows
    .filter((j) => {
      if (!j.position) return false;
      if (qTokens.length === 0) return true;
      const hay = `${j.position} ${j.company} ${j.description || ""} ${(j.tags as string[] || []).join(" ")}`.toLowerCase();
      return qTokens.some((t) => hay.includes(t));
    })
    .slice(0, 50)
    .map((j) =>
      normalizeRawJob({
        id: `remoteok_${String(j.id || j.slug)}`,
        title: String(j.position || ""),
        company: String(j.company || "Unknown"),
        source: "remoteok",
        sourceLabel: "Remote OK",
        sourceUrl: String(j.url || "https://remoteok.com"),
        applyUrl: String(j.apply_url || j.url || "https://remoteok.com"),
        locationRaw: String(j.location || "Worldwide"),
        explicitWorkplace: "Remote",
        explicitWorldwide:
          !j.location || /worldwide|anywhere|remote|global/i.test(String(j.location)),
        salaryMin: typeof j.salary_min === "number" && j.salary_min > 0 ? j.salary_min : undefined,
        salaryMax: typeof j.salary_max === "number" && j.salary_max > 0 ? j.salary_max : undefined,
        salaryCurrency: "USD",
        salaryPeriod: "year",
        descriptionHtmlOrText: String(j.description || ""),
        publishedRaw: (j.date as string) || (j.epoch as number) || null,
        verificationTier: "official_board",
        extraSkills: Array.isArray(j.tags) ? (j.tags as string[]) : [],
      })
    );
}

export async function fetchJobicy(query: string): Promise<JobListing[]> {
  const tag = encodeURIComponent(query.split(/\s+/)[0] || "");
  const url = `https://jobicy.com/api/v2/remote-jobs?count=50${tag ? `&tag=${tag}` : ""}`;
  const res = await fetchJsonSafe<{ jobs?: Array<Record<string, unknown>> }>(url, 9_000);
  if (!res.ok || !res.data?.jobs) return [];

  return res.data.jobs.map((j) =>
    normalizeRawJob({
      id: `jobicy_${String(j.id || j.url)}`,
      title: String(j.jobTitle || ""),
      company: String(j.companyName || "Unknown"),
      source: "jobicy",
      sourceLabel: "Jobicy",
      sourceUrl: String(j.url || "https://jobicy.com"),
      applyUrl: String(j.url || "https://jobicy.com"),
      locationRaw: String(j.jobGeo || "Anywhere"),
      explicitWorkplace: "Remote",
      explicitWorldwide: /anywhere|worldwide|global/i.test(String(j.jobGeo || "Anywhere")),
      employmentTypeHint: Array.isArray(j.jobType) ? String(j.jobType[0] || "") : String(j.jobType || ""),
      salaryMin: Number(j.annualSalaryMin) || undefined,
      salaryMax: Number(j.annualSalaryMax) || undefined,
      salaryCurrency: String(j.salaryCurrency || "USD"),
      salaryPeriod: "year",
      descriptionHtmlOrText: String(j.jobDescription || j.jobExcerpt || ""),
      publishedRaw: (j.pubDate as string) ?? null,
      verificationTier: "official_board",
    })
  );
}

export async function fetchRemotive(query: string): Promise<JobListing[]> {
  const q = encodeURIComponent(query || "");
  const res = await fetchJsonSafe<{ jobs?: Array<Record<string, unknown>> }>(
    `https://remotive.com/api/remote-jobs${q ? `?search=${q}` : ""}`,
    9_000
  );
  if (!res.ok || !res.data?.jobs) return [];

  return res.data.jobs.slice(0, 40).map((j) =>
    normalizeRawJob({
      id: `remotive_${String(j.id)}`,
      title: String(j.title || ""),
      company: String(j.company_name || "Unknown"),
      source: "remotive",
      sourceLabel: "Remotive",
      sourceUrl: String(j.url || "https://remotive.com"),
      applyUrl: String(j.url || "https://remotive.com"),
      locationRaw: String(j.candidate_required_location || "Worldwide"),
      explicitWorkplace: "Remote",
      explicitWorldwide: /worldwide|anywhere/i.test(String(j.candidate_required_location || "")),
      employmentTypeHint: String(j.job_type || ""),
      salaryRaw: String(j.salary || ""),
      descriptionHtmlOrText: String(j.description || ""),
      publishedRaw: (j.publication_date as string) ?? null,
      verificationTier: "official_board",
      extraSkills: Array.isArray(j.tags) ? (j.tags as string[]) : [],
    })
  );
}

export async function fetchWeWorkRemotely(query: string): Promise<JobListing[]> {
  const res = await fetchTextSafe("https://weworkremotely.com/remote-jobs.rss", 9_000);
  if (!res.ok || !res.text) return [];

  try {
    const parser = new XMLParser({ ignoreAttributes: false });
    const parsed = parser.parse(res.text);
    const items = parsed?.rss?.channel?.item;
    if (!Array.isArray(items)) return [];

    const qTokens = query.toLowerCase().split(/\s+/).filter(Boolean);
    return items
      .filter((it: Record<string, unknown>) => {
        if (qTokens.length === 0) return true;
        const hay = `${it.title || ""} ${it.description || ""} ${it.region || ""}`.toLowerCase();
        return qTokens.some((t) => hay.includes(t));
      })
      .slice(0, 40)
      .map((it: Record<string, unknown>) => {
        const rawTitle = String(it.title || "");
        const colonIdx = rawTitle.indexOf(":");
        const company = colonIdx > 0 ? rawTitle.slice(0, colonIdx).trim() : "Remote Employer";
        const title = colonIdx > 0 ? rawTitle.slice(colonIdx + 1).trim() : rawTitle;
        return normalizeRawJob({
          id: `wwr_${String(it.guid || it.link || title)}`,
          title,
          company,
          source: "weworkremotely",
          sourceLabel: "We Work Remotely",
          sourceUrl: String(it.link || "https://weworkremotely.com"),
          applyUrl: String(it.link || "https://weworkremotely.com"),
          locationRaw: String(it.region || "Anywhere in the World"),
          explicitWorkplace: "Remote",
          explicitWorldwide: /anywhere|worldwide/i.test(String(it.region || "Anywhere")),
          descriptionHtmlOrText: String(it.description || ""),
          publishedRaw: (it.pubDate as string) ?? null,
          verificationTier: "official_board",
        });
      });
  } catch {
    return [];
  }
}
