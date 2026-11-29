import type { JobListing } from "@/types";

/**
 * "How well does this job fit my skills?" A 0-100 score from a person's skills list and a job's
 * title, skills and description. Plain word matching: no model, no network, same answer every time.
 */

const STOP = new Set([
  "and", "the", "for", "with", "our", "you", "your", "are", "will", "from", "this", "that", "have", "has", "can",
  "senior", "junior", "lead", "manager", "remote", "team", "work", "role", "job", "experience", "years", "using",
]);

export function parseSkills(raw: string): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const part of raw.split(/[,\n;|]+/)) {
    const skill = part.trim().toLowerCase().replace(/\s+/g, " ");
    if (skill.length < 2 || skill.length > 40 || seen.has(skill)) continue;
    seen.add(skill);
    out.push(skill);
    if (out.length >= 60) break;
  }
  return out;
}

const escapeRegex = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** Whole-word (or whole-phrase) match, so "java" does not match "javascript" and "c" is not found in "react". */
function contains(text: string, phrase: string): boolean {
  return new RegExp(`(^|[^a-z0-9+#])${escapeRegex(phrase)}($|[^a-z0-9+#])`, "i").test(text);
}

export interface MatchResult {
  score: number;
  matched: string[];
}

export function scoreJob(job: Pick<JobListing, "title" | "skills" | "descriptionSnippet" | "descriptionFull">, skills: string[]): MatchResult {
  if (skills.length === 0) return { score: 0, matched: [] };
  const title = job.title.toLowerCase();
  const jobSkills = job.skills.map((s) => s.toLowerCase());
  const body = `${job.descriptionSnippet} ${job.descriptionFull ?? ""}`.toLowerCase();

  const matched: string[] = [];
  let inTitle = 0;
  for (const skill of skills) {
    const hitTitle = contains(title, skill);
    const hitSkills = jobSkills.some((s) => s === skill || contains(s, skill));
    const hitBody = contains(body, skill);
    if (hitTitle || hitSkills || hitBody) matched.push(skill);
    if (hitTitle) inTitle += 1;
  }
  if (matched.length === 0) return { score: 0, matched };

  // What the job asks for (its tagged skills) that the person has.
  const asked = jobSkills.filter((s) => s.length >= 2 && !STOP.has(s));
  const covered = asked.filter((s) => skills.some((k) => k === s || contains(s, k) || contains(k, s)));
  const coverage = asked.length > 0 ? covered.length / asked.length : 0;

  // Breadth: how much of the person's list shows up, saturating at five hits.
  const breadth = Math.min(matched.length, 5) / 5;
  const titleBonus = inTitle > 0 ? 1 : 0;

  const score = Math.round(100 * (asked.length > 0 ? 0.4 * coverage + 0.35 * breadth + 0.25 * titleBonus : 0.6 * breadth + 0.4 * titleBonus));
  return { score: Math.max(1, Math.min(100, score)), matched };
}
