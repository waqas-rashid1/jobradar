import type { AnnotationLead, AnnotationModality, LeadSignalType } from "@/types";
import { companyKey } from "@/lib/dedup";

/** Hosts that belong to platforms, not to the company being described. */
const PLATFORM_HOSTS =
  /(^|\.)(linkedin\.com|ycombinator\.com|huggingface\.co|github\.com|github\.io|greenhouse\.io|lever\.co|ashbyhq\.com|workable\.com|smartrecruiters\.com|indeed\.com|glassdoor\.com|ziprecruiter\.com|dice\.com|wellfound\.com|himalayas\.app|remoteok\.com|remotive\.com|jobicy\.com|weworkremotely\.com|remotefirstjobs\.com|jobspresso\.co|nodesk\.co|larajobs\.com|arbeitnow\.com|workatastartup\.com|google\.com|youtube\.com|twitter\.com|x\.com|medium\.com|substack\.com|notion\.site|bit\.ly)$/i;

export function isPlatformHost(domain: string): boolean {
  return !domain || PLATFORM_HOSTS.test(domain);
}

function leadKey(lead: AnnotationLead): string {
  const domain = (lead.companyDomain || "").toLowerCase();
  if (domain && !domain.includes("/") && !isPlatformHost(domain)) return `d:${domain}`;
  return `n:${companyKey(lead.companyName)}`;
}

function earliestIso(a: string, b: string): string {
  const ta = Date.parse(a);
  const tb = Date.parse(b);
  if (Number.isNaN(ta)) return b;
  if (Number.isNaN(tb)) return a;
  return ta <= tb ? a : b;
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

/**
 * Merges leads that describe the same company. The first occurrence keeps its id and its
 * user-set fields (pipeline status, notes, drafts), so pass already-known leads first.
 */
export function mergeLeads(leads: AnnotationLead[]): AnnotationLead[] {
  const byKey = new Map<string, AnnotationLead>();
  for (const lead of leads) {
    const key = leadKey(lead);
    const cur = byKey.get(key);
    if (!cur) {
      byKey.set(key, lead);
      continue;
    }
    const modalities = Array.from(new Set([...cur.modalities, ...lead.modalities]));
    const signalTypes = Array.from(new Set([...cur.signalTypes, ...lead.signalTypes]));
    const signalEvidence = Array.from(new Set([...cur.signalEvidence, ...lead.signalEvidence])).slice(0, 6);
    const publicEmails = Array.from(new Set([...cur.publicEmails, ...lead.publicEmails]));
    const roleKeys = new Set<string>();
    const activeRoles = [...cur.activeRoles, ...lead.activeRoles]
      .filter((r) => {
        const k = `${r.title}|${r.url}`;
        if (roleKeys.has(k)) return false;
        roleKeys.add(k);
        return true;
      })
      .slice(0, 8);
    const publishedAt = cur.publishedAt || lead.publishedAt;

    byKey.set(key, {
      ...cur,
      pipelineStatus: cur.pipelineStatus !== "new" ? cur.pipelineStatus : lead.pipelineStatus,
      notes: cur.notes ?? lead.notes,
      draftedEmail: cur.draftedEmail ?? lead.draftedEmail,
      draftedLinkedinDm: cur.draftedLinkedinDm ?? lead.draftedLinkedinDm,
      firstSeenAt: earliestIso(cur.firstSeenAt, lead.firstSeenAt),
      companyDomain: cur.companyDomain || lead.companyDomain,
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
