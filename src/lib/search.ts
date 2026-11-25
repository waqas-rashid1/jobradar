/**
 * Shared search matcher used by the server connectors, the live stream and the client filter.
 *
 * Semantics:
 *  - every term must match (AND), not any term (OR), and the terms must be in the
 *    title / company / skills (not just buried in a long description)
 *  - terms match whole words (plus plain inflections such as analyst/analysts), so "ai" does not
 *    match "email", "sql" does not match "mysql" and "product" does not match "productivity"
 *  - "exact phrases" in quotes must appear verbatim
 *  - -term or -"phrase" excludes
 *  - small synonym table (annotation <-> labeling, ba <-> business analyst, ...)
 *  - filler words that are really filters (remote, worldwide, jobs...) are ignored
 */

const IGNORED_TERMS = new Set([
  "job",
  "jobs",
  "and",
  "or",
  "the",
  "a",
  "an",
  "for",
  "in",
  "of",
  "to",
  "with",
  "at",
  "on",
  "remote",
  "remotely",
  "worldwide",
  "global",
  "anywhere",
  "hiring",
  "role",
  "roles",
  "position",
  "positions",
  "opening",
  "openings",
  "work",
]);

const SYNONYMS: Record<string, string[]> = {
  ba: ["business analyst"],
  bi: ["business intelligence"],
  pm: ["product manager", "project manager"],
  qa: ["quality assurance"],
  ai: ["artificial intelligence", "machine learning", "llm"],
  ml: ["machine learning"],
  llm: ["large language model"],
  ux: ["user experience"],
  hr: ["human resources"],
  sre: ["site reliability"],
  annotation: ["annotator", "labeling", "labelling"],
  annotator: ["annotation", "labeling", "labelling"],
  labeling: ["labelling", "annotation", "annotator"],
  labelling: ["labeling", "annotation", "annotator"],
  rlhf: ["reinforcement learning from human feedback", "human feedback"],
  trainer: ["ai tutor", "model trainer"],
  coder: ["coding"],
  coding: ["coder"],
};

export interface ParsedSearch {
  /** each entry is a group of alternative forms; every group must match */
  groups: string[][];
  phrases: string[];
  excluded: string[];
  /** terms for display / relevance, lower-cased */
  terms: string[];
  empty: boolean;
}

function stem(term: string): string {
  if (term.length > 4 && term.endsWith("ies")) return `${term.slice(0, -3)}y`;
  if (term.length > 3 && term.endsWith("s") && !term.endsWith("ss")) return term.slice(0, -1);
  return term;
}

function escapeRegex(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

const regexCache = new Map<string, RegExp>();

const SUFFIX = "(?:s|es|ed|er|ers|r|rs|ing|ion|ions|or|ors|ist|ists)?";

function formRegex(form: string): RegExp {
  const cached = regexCache.get(form);
  if (cached) return cached;
  const alnum = /^[a-z0-9 ]+$/.test(form);
  let re: RegExp;
  if (!alnum) {
    re = new RegExp(escapeRegex(form), "i");
  } else {
    const words = form.split(" ").filter(Boolean).map(escapeRegex);
    const last = words.pop() as string;
    const head = words.length ? `${words.join("\\s+")}\\s+` : "";
    // Whole words only (so "product" does not match "productivity" and "ai" does not match
    // "email"), tolerating plain inflections: analyst/analysts, train/trainer/training.
    const tail = form.length <= 3 ? `${last}s?` : `${last}${SUFFIX}`;
    re = new RegExp(`(?<![a-z0-9])${head}${tail}(?![a-z0-9])`, "i");
  }
  if (regexCache.size > 500) regexCache.clear();
  regexCache.set(form, re);
  return re;
}

export function parseSearchQuery(query: string): ParsedSearch {
  const phrases: string[] = [];
  const excluded: string[] = [];
  const groups: string[][] = [];
  const terms: string[] = [];

  let rest = (query || "").toLowerCase();

  rest = rest.replace(/(-?)"([^"]+)"/g, (_, neg: string, phrase: string) => {
    const p = phrase.trim().replace(/\s+/g, " ");
    if (p) (neg ? excluded : phrases).push(p);
    return " ";
  });

  for (const raw of rest.split(/[\s,;/|]+/)) {
    if (!raw) continue;
    if (raw.startsWith("-") && raw.length > 1) {
      excluded.push(raw.slice(1));
      continue;
    }
    const cleaned = raw.replace(/^[^a-z0-9+#.]+|[^a-z0-9+#]+$/g, "");
    if (!cleaned || IGNORED_TERMS.has(cleaned)) continue;
    const base = stem(cleaned);
    const forms = new Set<string>([cleaned, base]);
    for (const syn of SYNONYMS[cleaned] ?? SYNONYMS[base] ?? []) forms.add(syn);
    groups.push([...forms]);
    terms.push(cleaned);
  }

  return {
    groups,
    phrases,
    excluded,
    terms: [...terms, ...phrases],
    empty: groups.length === 0 && phrases.length === 0 && excluded.length === 0,
  };
}

export interface SearchFields {
  title: string;
  company?: string;
  skills?: string[];
  location?: string;
  description?: string;
}

function hasAnyForm(text: string, forms: string[]): boolean {
  return forms.some((f) => formRegex(f).test(text));
}

export function matchesSearch(parsed: ParsedSearch, fields: SearchFields): boolean {
  if (parsed.empty) return true;
  const corpus = [
    fields.title,
    fields.company ?? "",
    (fields.skills ?? []).join(" "),
    fields.location ?? "",
    fields.description ?? "",
  ]
    .join(" \n ")
    .toLowerCase();

  for (const group of parsed.groups) {
    if (!hasAnyForm(corpus, group)) return false;
  }
  for (const phrase of parsed.phrases) {
    if (!formRegex(phrase).test(corpus)) return false;
  }

  // Relevance gate: terms that only appear in passing inside a long description do not make
  // a match. Every term must be in the title / company / skills; with 3+ terms one may live
  // only in the description (e.g. "python backend fintech").
  const total = parsed.groups.length + parsed.phrases.length;
  if (total > 0) {
    const strong = [fields.title, fields.company ?? "", (fields.skills ?? []).join(" ")]
      .join(" \n ")
      .toLowerCase();
    const strongHits =
      parsed.groups.filter((g) => hasAnyForm(strong, g)).length +
      parsed.phrases.filter((p) => formRegex(p).test(strong)).length;
    const needed = total <= 2 ? total : total - 1;
    if (strongHits < needed) return false;

    // For multi-word searches also anchor on the headline (title/company): skill tags from
    // different places can otherwise combine into a false match, e.g. the tags
    // "Business-Finance-Specialist" + "Financial-Analyst" on a finance role for "business analyst".
    if (total >= 2) {
      const headline = `${fields.title} \n ${fields.company ?? ""}`.toLowerCase();
      const anchored =
        parsed.groups.some((g) => hasAnyForm(headline, g)) ||
        parsed.phrases.some((p) => formRegex(p).test(headline));
      if (!anchored) return false;
    }
  }

  for (const ex of parsed.excluded) {
    if (formRegex(ex).test(corpus)) return false;
  }
  return true;
}

/** Higher is better. Title hits dominate, then skills, company, description. */
export function searchRelevance(parsed: ParsedSearch, fields: SearchFields): number {
  if (parsed.empty) return 0;
  const title = fields.title.toLowerCase();
  const company = (fields.company ?? "").toLowerCase();
  const skills = (fields.skills ?? []).join(" ").toLowerCase();
  const description = (fields.description ?? "").toLowerCase();

  let score = 0;
  for (const group of parsed.groups) {
    if (hasAnyForm(title, group)) score += 10;
    if (hasAnyForm(skills, group)) score += 4;
    if (hasAnyForm(company, group)) score += 3;
    if (hasAnyForm(description, group)) score += 1;
  }
  for (const phrase of parsed.phrases) {
    if (formRegex(phrase).test(title)) score += 15;
    else if (formRegex(phrase).test(description)) score += 3;
  }
  const joinedTerms = parsed.terms.filter((t) => !t.includes(" ")).join(" ");
  if (joinedTerms && title.includes(joinedTerms)) score += 8;
  return score;
}

export function jobSearchFields(job: {
  title: string;
  company: string;
  skills?: string[];
  locationRaw?: string;
  descriptionSnippet?: string;
  descriptionFull?: string;
}): SearchFields {
  return {
    title: job.title,
    company: job.company,
    skills: job.skills,
    location: job.locationRaw,
    description: (job.descriptionFull || job.descriptionSnippet || "").slice(0, 6000),
  };
}
