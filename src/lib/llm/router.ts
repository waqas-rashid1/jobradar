import type {
  AnnotationLead,
  JobFilterState,
  JobListing,
  LLMProviderId,
  LLMRuntimeConfig,
} from "@/types";
import { z } from "zod";
import { classifyGeoEligibility } from "@/lib/classifiers/geo-eligibility";
import { parseFreshnessFromText } from "@/lib/freshness";

export interface ProviderPreset {
  id: LLMProviderId;
  label: string;
  badge: string;
  requiresKey: boolean;
  defaultModel: string;
  models: string[];
  notes: string;
}

export const LLM_PROVIDER_CATALOG: ProviderPreset[] = [
  {
    id: "deterministic",
    label: "Zero-Key Built-In Engine",
    badge: "Always Free • Instant",
    requiresKey: false,
    defaultModel: "rule-nlp-v1",
    models: ["rule-nlp-v1"],
    notes: "Works immediately on Vercel & localhost with zero API keys or rate limits.",
  },
  {
    id: "groq",
    label: "Groq Free Tier",
    badge: "30 RPM • 1K/day Free",
    requiresKey: true,
    defaultModel: "openai/gpt-oss-120b",
    models: ["openai/gpt-oss-120b", "qwen/qwen3.8-27b", "openai/gpt-oss-20b"],
    notes: "Ultra-fast LPU inference. Free API key at console.groq.com (no card).",
  },
  {
    id: "gemini",
    label: "Google Gemini Free Tier",
    badge: "Free AI Studio",
    requiresKey: true,
    defaultModel: "gemini-2.5-flash",
    models: ["gemini-3.8-flash", "gemini-3.6-flash", "gemini-2.5-flash"],
    notes: "Free tier via Google AI Studio (aistudio.google.com). Great for long JD parsing.",
  },
  {
    id: "openrouter",
    label: "OpenRouter :free Models",
    badge: "20 RPM • Free Router",
    requiresKey: true,
    defaultModel: "openrouter/free",
    models: [
      "openrouter/free",
      "google/gemma-4-31b-it:free",
      "nvidia/nemotron-3-nano-30b-a3b:free",
    ],
    notes: "Single key across multiple :free open models via openrouter.ai.",
  },
  {
    id: "ollama",
    label: "Local Ollama",
    badge: "Localhost Only • Private",
    requiresKey: false,
    defaultModel: "qwen3:8b",
    models: ["qwen3:8b", "llama3.3", "gemma4:12b"],
    notes: "Runs 100% locally on your machine via http://127.0.0.1:11434.",
  },
];

async function callGroq(apiKey: string, model: string, prompt: string): Promise<string> {
  const res = await fetch("https://api.groq.com/openai/v1/chat/completions", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${apiKey}`,
    },
    body: JSON.stringify({
      model,
      messages: [
        {
          role: "system",
          content:
            "You are GlobalPulse Scout's precision hiring and B2B annotation intelligence assistant. Be concise, accurate, and never fabricate emails or facts.",
        },
        { role: "user", content: prompt },
      ],
      temperature: 0.2,
      max_tokens: 900,
    }),
    signal: AbortSignal.timeout(15_000),
  });
  if (!res.ok) throw new Error(`Groq HTTP ${res.status}`);
  const json = await res.json();
  return json.choices?.[0]?.message?.content?.trim() || "";
}

async function callOpenRouter(apiKey: string, model: string, prompt: string): Promise<string> {
  const res = await fetch("https://openrouter.ai/api/v1/chat/completions", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${apiKey}`,
      "HTTP-Referer": "https://globalpulse-scout.vercel.app",
      "X-Title": "GlobalPulse Scout",
    },
    body: JSON.stringify({
      model,
      messages: [{ role: "user", content: prompt }],
      temperature: 0.2,
      max_tokens: 900,
    }),
    signal: AbortSignal.timeout(18_000),
  });
  if (!res.ok) throw new Error(`OpenRouter HTTP ${res.status}`);
  const json = await res.json();
  return json.choices?.[0]?.message?.content?.trim() || "";
}

async function callGemini(apiKey: string, model: string, prompt: string): Promise<string> {
  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
    model
  )}:generateContent?key=${encodeURIComponent(apiKey)}`;
  const res = await fetch(endpoint, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      contents: [{ parts: [{ text: prompt }] }],
      generationConfig: { temperature: 0.2, maxOutputTokens: 900 },
    }),
    signal: AbortSignal.timeout(18_000),
  });
  if (!res.ok) throw new Error(`Gemini HTTP ${res.status}`);
  const json = await res.json();
  return json.candidates?.[0]?.content?.parts?.[0]?.text?.trim() || "";
}

async function callOllama(baseUrl: string, model: string, prompt: string): Promise<string> {
  const res = await fetch(`${baseUrl.replace(/\/$/, "")}/api/generate`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ model, prompt, stream: false }),
    signal: AbortSignal.timeout(25_000),
  });
  if (!res.ok) throw new Error(`Ollama HTTP ${res.status}`);
  const json = await res.json();
  return (json.response || "").trim();
}

/**
 * Ollama is reachable only from the user's own machine. A server must never call an arbitrary
 * client-supplied URL, so the deployed app ignores it and local dev accepts loopback hosts only.
 */
function resolveOllamaBaseUrl(clientUrl?: string): string {
  if (process.env.VERCEL) return process.env.OLLAMA_BASE_URL || "";
  const fallback = process.env.OLLAMA_BASE_URL || "http://127.0.0.1:11434";
  if (!clientUrl) return fallback;
  try {
    const u = new URL(clientUrl);
    const loopback = ["localhost", "127.0.0.1", "[::1]"].includes(u.hostname);
    return loopback && /^https?:$/.test(u.protocol) ? u.origin : fallback;
  } catch {
    return fallback;
  }
}

export async function runWithLLMRouter(
  prompt: string,
  config: LLMRuntimeConfig
): Promise<{ text: string; providerUsed: LLMProviderId; modelUsed: string; fallbackReason?: string }> {
  const resolvedKeys = {
    groq: config.keys.groq || process.env.GROQ_API_KEY || "",
    gemini: config.keys.gemini || process.env.GEMINI_API_KEY || "",
    openrouter: config.keys.openrouter || process.env.OPENROUTER_API_KEY || "",
    ollamaBaseUrl: resolveOllamaBaseUrl(config.keys.ollamaBaseUrl),
  };

  const candidates: Array<{ provider: LLMProviderId; model: string }> = [
    { provider: config.provider, model: config.model },
  ];

  if (config.autoFallback) {
    if (resolvedKeys.groq && config.provider !== "groq") {
      candidates.push({ provider: "groq", model: "openai/gpt-oss-120b" });
    }
    if (resolvedKeys.gemini && config.provider !== "gemini") {
      candidates.push({ provider: "gemini", model: "gemini-2.5-flash" });
    }
    if (resolvedKeys.openrouter && config.provider !== "openrouter") {
      candidates.push({ provider: "openrouter", model: "openrouter/free" });
    }
  }

  let lastError = "";
  for (const c of candidates) {
    if (c.provider === "deterministic") {
      return {
        text: "",
        providerUsed: "deterministic",
        modelUsed: "rule-nlp-v1",
        fallbackReason: lastError || undefined,
      };
    }
    try {
      let text = "";
      if (c.provider === "groq") {
        if (!resolvedKeys.groq) throw new Error("Missing Groq API key");
        text = await callGroq(resolvedKeys.groq, c.model, prompt);
      } else if (c.provider === "gemini") {
        if (!resolvedKeys.gemini) throw new Error("Missing Gemini API key");
        text = await callGemini(resolvedKeys.gemini, c.model, prompt);
      } else if (c.provider === "openrouter") {
        if (!resolvedKeys.openrouter) throw new Error("Missing OpenRouter API key");
        text = await callOpenRouter(resolvedKeys.openrouter, c.model, prompt);
      } else if (c.provider === "ollama") {
        if (!resolvedKeys.ollamaBaseUrl) throw new Error("Ollama only runs on a local install");
        text = await callOllama(resolvedKeys.ollamaBaseUrl, c.model, prompt);
      }
      if (text) {
        return {
          text,
          providerUsed: c.provider,
          modelUsed: c.model,
          fallbackReason: lastError || undefined,
        };
      }
      lastError = `${c.provider} returned an empty response`;
    } catch (err) {
      lastError = err instanceof Error ? err.message : String(err);
    }
    if (!config.autoFallback) break;
  }

  return {
    text: "",
    providerUsed: "deterministic",
    modelUsed: "rule-nlp-v1",
    fallbackReason: lastError || "Switched to Zero-Key Deterministic Engine",
  };
}

const CURRENCY_ALIASES: Record<string, string> = {
  pkr: "PKR",
  rs: "PKR",
  "rs.": "PKR",
  inr: "INR",
  lpa: "INR",
  usd: "USD",
  "us$": "USD",
  $: "USD",
  eur: "EUR",
  "€": "EUR",
  gbp: "GBP",
  "£": "GBP",
};

const SALARY_QUERY_RE =
  /(?:\b(above|over|more than|min(?:imum)?|at least|starting(?: at)?|paying|salary(?: of)?|under|below|less than|max(?:imum)?|up to)\s*|(>=?|<=?)\s*)?(pkr|rs\.?|inr|usd|us\$|\$|eur|€|gbp|£)?\s*(\d+(?:[.,]\d+)?)\s*(k|m|lakh|lac|lpa)?\b\s*(\+)?\s*(pkr|inr|usd|eur|gbp)?\b(?:\s*(?:\/|per|a)\s*(month|mo|year|yr|hour|hr)\b|\s*(monthly|yearly|annually|per annum|hourly)\b)?/gi;

const MULTIPLIER: Record<string, number> = { k: 1e3, m: 1e6, lakh: 1e5, lac: 1e5, lpa: 1e5 };

/** Converts a salary phrase to a yearly amount, matching how the job filter annualizes salaries. */
function parseQuerySalary(text: string): {
  amount: number;
  currency: string;
  bound: "min" | "max";
  matched: string;
} | null {
  for (const m of text.matchAll(SALARY_QUERY_RE)) {
    const [matched, word, symbolOp, curPre, rawNum, multRaw, plus, curPost, periodShort, periodWord] = m;
    const mult = multRaw?.toLowerCase();
    const curToken = (curPre || curPost || (mult === "lpa" ? "lpa" : "")).toLowerCase();
    const hasKeyword = Boolean(word || symbolOp);
    const numStr = /,\d{3}\b/.test(rawNum) ? rawNum.replace(/,/g, "") : rawNum.replace(",", ".");
    let value = Number(numStr) * (mult ? MULTIPLIER[mult] : 1);
    if (!Number.isFinite(value) || value <= 0) continue;
    if (!curToken && !mult && !(hasKeyword && value >= 1000) && !plus) continue;
    if (!curToken && !mult && value < 1000) continue;

    const currency = CURRENCY_ALIASES[curToken] || "USD";
    const periodRaw = (periodShort || periodWord || "").toLowerCase();
    let period: "hourly" | "monthly" | "yearly";
    if (/^(hour|hr|hourly)/.test(periodRaw)) period = "hourly";
    else if (/^(month|mo|monthly)/.test(periodRaw)) period = "monthly";
    else if (periodRaw) period = "yearly";
    else if (mult === "lpa") period = "yearly";
    else if (currency === "PKR" && value < 1_500_000) period = "monthly";
    else if (currency === "INR" && value < 200_000) period = "monthly";
    else if (value < 500) period = "hourly";
    else period = "yearly";

    if (period === "monthly") value *= 12;
    if (period === "hourly") value *= 2080;
    const bound = /under|below|less|max|up to|</i.test(word || symbolOp || "") ? "max" : "min";
    return { amount: Math.round(value), currency, bound, matched };
  }
  return null;
}

const NEGATION_RE = /\b(?:not|no|without|exclude|excluding|except|minus)\s+([a-z][\w+#.]*)/gi;
const NOT_A_NEGATION = new Set(["country", "restriction", "restrictions", "more", "less", "later", "older", "than", "experience"]);
const LOCATION_RE =
  /\b(?:based in|located in|near|in)\s+(?:the\s+)?([a-z][a-z.' -]{1,40}?)(?=\s*(?:$|[,;]|\b(?:with|for|posted|paying|salary|above|over|under|below|last|past|this|today|and|or|within|since|from|not|no|without|excluding)\b))/gi;
const NOT_A_PLACE = /^(?:last|past|this|the|a|an|remote|office|person|house|demand|progress|usd|pkr|eur|\d)/i;
const FILLER_RE =
  /\b(remote|worldwide|global|anywhere|pakistan(?:i)?|friendly|eligible|no country restriction|jobs?|roles?|positions?|openings?|from|posted|uploaded|published|added|newly|new|latest|recent|recently|onsite|on-site|on site|in-office|hybrid|in|with|for|and|or|of|at|that|only|please|show|me|find|any|salary|paying|above|over|minimum|min|at least)\b/gi;

/** Rule-based translation of a natural-language search into filters. Exported for tests. */
export function parseQueryDeterministic(query: string, nowMs: number = Date.now()): Partial<JobFilterState> {
  const patch: Partial<JobFilterState> = {};
  let rest = query.slice(0, 500);

  const freshnessHit = parseFreshnessFromText(rest);
  if (freshnessHit) {
    patch.freshness = freshnessHit.window;
    patch.timestampMode = "published";
    if (freshnessHit.window === "custom" && freshnessHit.durationMs) {
      patch.customSinceIso = new Date(nowMs - freshnessHit.durationMs).toISOString();
      patch.customUntilIso = undefined;
    }
    rest = rest.replace(freshnessHit.matched, " ");
  }

  const salary = parseQuerySalary(rest);
  if (salary) {
    if (salary.bound === "max") patch.salaryMax = salary.amount;
    else patch.salaryMin = salary.amount;
    patch.salaryCurrency = salary.currency;
    patch.onlyWithSalary = true;
    rest = rest.replace(salary.matched, " ");
  }

  const lower = rest.toLowerCase();
  const excluded: string[] = [];
  for (const m of lower.matchAll(NEGATION_RE)) {
    if (NOT_A_NEGATION.has(m[1])) continue;
    excluded.push(m[1]);
    rest = rest.replace(new RegExp(m[0].replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "i"), " ");
  }
  const remoteNegated = excluded.includes("remote");
  const keywordsToExclude = excluded.filter((w) => w !== "remote");
  if (keywordsToExclude.length) patch.excludeKeywords = keywordsToExclude.join(", ");

  const wantsOnsite = /\b(on[\s-]?site|in[\s-]office|office[\s-]based)\b/i.test(rest);
  const wantsHybrid = /\bhybrid\b/i.test(rest);
  const wantsRemote = /\bremote\b/i.test(rest) && !remoteNegated;
  const workplaces: JobFilterState["workplaceTypes"] = [];
  if (wantsRemote) workplaces.push("remote");
  if (wantsHybrid) workplaces.push("hybrid");
  if (wantsOnsite) workplaces.push("onsite");

  const inPerson = wantsOnsite || wantsHybrid;
  for (const m of rest.matchAll(LOCATION_RE)) {
    const place = m[1].trim().replace(/\s+/g, " ");
    if (NOT_A_PLACE.test(place)) continue;
    if (!inPerson && /^(pakistan|worldwide|anywhere)$/i.test(place)) continue;
    patch.locationQuery = place;
    rest = rest.replace(m[0], " ");
    break;
  }

  const globalIntent = /\b(pakistan(?:i)?|worldwide|anywhere|global(?:ly)?|no country restrictions?|any country)\b/i.test(rest);
  if (globalIntent && !inPerson && !patch.locationQuery) {
    patch.onlyPakistanFriendly = true;
    if (!remoteNegated && !workplaces.includes("remote")) workplaces.push("remote");
  }
  if (workplaces.length) patch.workplaceTypes = workplaces;

  const roleText = rest.toLowerCase();
  if (/\bbusiness\s+analyst\b|\btech\s+analyst\b/.test(roleText)) {
    patch.roleCategories = ["business_analyst", "tech_analyst"];
  } else if (/\bannotat|\blabel(?:l?ing|ler|er)?\b|\brlhf\b/.test(roleText)) {
    patch.onlyAnnotationRelated = true;
  } else if (/\baapc\b|\bmedical\s+cod/.test(roleText)) {
    patch.roleCategories = ["medical_aapc"];
  }

  const cleanedSearch = rest
    .replace(FILLER_RE, " ")
    .replace(/[,;+]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (cleanedSearch) patch.search = cleanedSearch;
  return patch;
}

const FRESHNESS_VALUES = ["lt_1s", "lt_10s", "lt_1m", "lt_5m", "lt_15m", "lt_1h", "lt_6h", "lt_24h", "lt_7d", "all"] as const;

/** Only these keys, with these shapes, may come back from an LLM; anything else is dropped. */
const LLM_PATCH_FIELDS: Record<string, z.ZodTypeAny> = {
  search: z.string().max(200),
  excludeKeywords: z.string().max(200),
  locationQuery: z.string().max(80),
  onlyPakistanFriendly: z.boolean(),
  onlyWithSalary: z.boolean(),
  onlyAnnotationRelated: z.boolean(),
  salaryMin: z.number().finite().nonnegative().max(1e9),
  salaryMax: z.number().finite().nonnegative().max(1e9),
  salaryCurrency: z.enum(["USD", "EUR", "GBP", "PKR", "INR", "CAD", "AUD"]),
  workplaceTypes: z.array(z.enum(["remote", "hybrid", "onsite"])).max(3),
  roleCategories: z
    .array(z.enum(["business_analyst", "tech_analyst", "data_ai", "annotation_labeling", "medical_aapc", "engineering", "product_ops"]))
    .max(8),
  freshness: z.enum(FRESHNESS_VALUES),
};

export function sanitizeLlmFilterPatch(raw: unknown): Partial<JobFilterState> {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {};
  const out: Record<string, unknown> = {};
  for (const [key, schema] of Object.entries(LLM_PATCH_FIELDS)) {
    const value = (raw as Record<string, unknown>)[key];
    if (value === undefined || value === null) continue;
    const parsed = schema.safeParse(value);
    if (parsed.success) out[key] = parsed.data;
  }
  if (out.freshness && out.freshness !== "all") out.timestampMode = "published";
  return out as Partial<JobFilterState>;
}

export async function translateNaturalQueryToFilters(
  query: string,
  config: LLMRuntimeConfig
): Promise<{
  patch: Partial<JobFilterState>;
  providerUsed: LLMProviderId;
  summary: string;
}> {
  const deterministicPatch = parseQueryDeterministic(query);

  if (config.provider === "deterministic") {
    return {
      patch: deterministicPatch,
      providerUsed: "deterministic",
      summary: "Parsed filters locally with Zero-Key NLP Engine.",
    };
  }

  const prompt = `Convert this job search prompt into strict JSON with optional keys: search (string, only the role/skill words), excludeKeywords (comma-separated string), locationQuery (city or country string), onlyPakistanFriendly (boolean), onlyWithSalary (boolean), salaryMin (yearly number), salaryCurrency ("USD"|"EUR"|"GBP"|"PKR"|"INR"), workplaceTypes (array of "remote"|"hybrid"|"onsite"), roleCategories (array of "business_analyst"|"tech_analyst"|"data_ai"|"annotation_labeling"|"medical_aapc"), freshness ("lt_1s"|"lt_10s"|"lt_1m"|"lt_5m"|"lt_15m"|"lt_1h"|"lt_6h"|"lt_24h"|"lt_7d"|"all"). Omit keys you are not sure about. Respond ONLY with JSON.\nPrompt: ${query.slice(0, 500)}`;
  const res = await runWithLLMRouter(prompt, config);
  if (res.providerUsed !== "deterministic" && res.text) {
    try {
      const jsonMatch = res.text.match(/\{[\s\S]*\}/);
      if (jsonMatch) {
        const llmPatch = sanitizeLlmFilterPatch(JSON.parse(jsonMatch[0]));
        // Rule-parsed time windows and salary maths are exact; the LLM fills the gaps.
        const { search: llmSearch, ...llmRest } = llmPatch;
        return {
          patch: {
            ...llmRest,
            ...deterministicPatch,
            ...(llmSearch ? { search: llmSearch } : {}),
          },
          providerUsed: res.providerUsed,
          summary: `Translated via ${res.providerUsed} (${res.modelUsed}).`,
        };
      }
    } catch {
      // Fall back cleanly
    }
  }

  return {
    patch: deterministicPatch,
    providerUsed: "deterministic",
    summary: res.fallbackReason
      ? `Fallback to Zero-Key Engine (${res.fallbackReason}).`
      : "Parsed via Zero-Key NLP Engine.",
  };
}

const AuditResultSchema = z.object({
  geoEligibility: z.enum(["worldwide", "pakistan_explicit", "emea_apac_friendly", "country_restricted", "unclear"]),
  pakistanEligible: z.boolean(),
  evidence: z.string().trim().min(1).max(400),
});

export const AUDITED_PREFIX = "[Audited]";

export async function auditJobGeoWithLLM(
  job: JobListing,
  config: LLMRuntimeConfig
): Promise<{
  geoEligibility: JobListing["geoEligibility"];
  pakistanEligible: boolean;
  evidence: string;
  providerUsed: LLMProviderId;
}> {
  const baseline = classifyGeoEligibility({
    title: job.title,
    locationRaw: job.locationRaw,
    description: job.descriptionFull || job.descriptionSnippet,
    explicitWorkplace: job.workplaceType,
  });

  if (config.provider === "deterministic") {
    return {
      geoEligibility: baseline.geoEligibility,
      pakistanEligible: baseline.pakistanEligible,
      evidence: baseline.geoEvidence,
      providerUsed: "deterministic",
    };
  }

  const prompt = `Audit whether a candidate residing in Pakistan can legitimately apply for this remote job with zero country restriction. Return ONLY JSON: {"geoEligibility":"worldwide"|"pakistan_explicit"|"emea_apac_friendly"|"country_restricted"|"unclear","pakistanEligible":boolean,"evidence":"short quote or reason"}. If the posting does not say, answer "unclear".\nTitle: ${job.title.slice(0, 300)}\nLocation: ${job.locationRaw.slice(0, 300)}\nDescription: ${(job.descriptionFull || job.descriptionSnippet).slice(0, 2000)}`;
  const res = await runWithLLMRouter(prompt, config);
  if (res.providerUsed !== "deterministic" && res.text) {
    try {
      const m = res.text.match(/\{[\s\S]*\}/);
      const parsed = m ? AuditResultSchema.safeParse(JSON.parse(m[0])) : null;
      if (parsed?.success) {
        const { geoEligibility, evidence } = parsed.data;
        const pakistanEligible =
          geoEligibility === "worldwide" || geoEligibility === "pakistan_explicit"
            ? true
            : geoEligibility === "country_restricted" || geoEligibility === "unclear"
              ? false
              : parsed.data.pakistanEligible;
        return {
          geoEligibility,
          pakistanEligible,
          evidence: `${AUDITED_PREFIX} (${res.providerUsed}) ${evidence}`,
          providerUsed: res.providerUsed,
        };
      }
    } catch {
      // fall back
    }
  }

  return {
    geoEligibility: baseline.geoEligibility,
    pakistanEligible: baseline.pakistanEligible,
    evidence: baseline.geoEvidence,
    providerUsed: "deterministic",
  };
}

export async function draftOutreachForLead(
  lead: AnnotationLead,
  config: LLMRuntimeConfig,
  senderPitch: string = "a specialized, QA-verified data annotation and RLHF evaluation team"
): Promise<{
  email: string;
  linkedinDm: string;
  providerUsed: LLMProviderId;
}> {
  const modalityLabels: Record<string, string> = {
    text_nlp_rlhf: "LLM evaluation, RLHF & text annotation",
    image_video_cv: "computer vision bounding box, segmentation & video labeling",
    audio_speech: "speech transcription, ASR & audio annotation",
    lidar_3d_robotics: "3D LiDAR & robotics sensor annotation",
    medical_clinical_aapc: "HIPAA-aware clinical & medical coding annotation",
    multilingual_urdu: "multilingual / South Asian / Urdu linguistic annotation",
    ocr_document: "OCR & structured document extraction labeling",
  };

  const focus =
    lead.modalities.map((m) => modalityLabels[m] || m).join(", ") ||
    "high-precision dataset curation & evaluation";
  const rawEvidence = lead.signalEvidence[0] || `your active AI/data work at ${lead.companyName}`;
  const topEvidence =
    rawEvidence.length > 140
      ? `${rawEvidence.slice(0, 140).replace(/\s+\S*$/, "")}...`
      : rawEvidence;

  const fallbackEmail = `Subject: Supporting ${lead.companyName} with ${focus}\n\nHi ${lead.companyName} team,\n\nI noticed ${topEvidence} and wanted to reach out directly.\n\nWe operate ${senderPitch} with dedicated domain annotators, multi-stage QA consensus, and rapid turnaround across ${focus}. Instead of scaling an internal labeling queue from scratch, teams use us as an on-demand extension with clear accuracy SLAs and sample benchmark runs.\n\nWould you be open to a quick 10-minute chat or a free 100-item pilot sample to see how we match your guidelines?\n\nBest regards,`;

  const fallbackDm = `Hi ${lead.companyName} team — saw ${topEvidence.slice(0, 120)}. We run ${senderPitch} covering ${focus}. Happy to run a quick free benchmark batch if you ever need overflow or specialized QA labeling capacity!`;

  if (config.provider === "deterministic") {
    return { email: fallbackEmail, linkedinDm: fallbackDm, providerUsed: "deterministic" };
  }

  const prompt = `Write a concise, genuine B2B outreach email (Subject + body under 130 words) and a short LinkedIn DM (under 55 words) offering data annotation/labeling services to ${lead.companyName.slice(0, 120)}${lead.websiteUrl || lead.companyDomain ? ` (${lead.websiteUrl || lead.companyDomain})` : ""}. Cite ONLY this observed signal: "${topEvidence}". Focus modalities: ${focus}. Return ONLY JSON: {"email":"...","linkedinDm":"..."}.`;
  const res = await runWithLLMRouter(prompt, config);
  if (res.providerUsed !== "deterministic" && res.text) {
    try {
      const m = res.text.match(/\{[\s\S]*\}/);
      if (m) {
        const parsed = JSON.parse(m[0]);
        if (parsed.email && parsed.linkedinDm) {
          return {
            email: parsed.email,
            linkedinDm: parsed.linkedinDm,
            providerUsed: res.providerUsed,
          };
        }
      }
    } catch {
      // fall back
    }
  }

  return { email: fallbackEmail, linkedinDm: fallbackDm, providerUsed: "deterministic" };
}
