import type {
  AnnotationLead,
  JobFilterState,
  JobListing,
  LLMProviderId,
  LLMRuntimeConfig,
} from "@/types";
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

export async function runWithLLMRouter(
  prompt: string,
  config: LLMRuntimeConfig
): Promise<{ text: string; providerUsed: LLMProviderId; modelUsed: string; fallbackReason?: string }> {
  const resolvedKeys = {
    groq: config.keys.groq || process.env.GROQ_API_KEY || "",
    gemini: config.keys.gemini || process.env.GEMINI_API_KEY || "",
    openrouter: config.keys.openrouter || process.env.OPENROUTER_API_KEY || "",
    ollamaBaseUrl:
      config.keys.ollamaBaseUrl || process.env.OLLAMA_BASE_URL || "http://127.0.0.1:11434",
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
    } catch (err) {
      lastError = err instanceof Error ? err.message : String(err);
      if (!config.autoFallback) break;
    }
  }

  return {
    text: "",
    providerUsed: "deterministic",
    modelUsed: "rule-nlp-v1",
    fallbackReason: lastError || "Switched to Zero-Key Deterministic Engine",
  };
}

export async function translateNaturalQueryToFilters(
  query: string,
  config: LLMRuntimeConfig
): Promise<{
  patch: Partial<JobFilterState>;
  providerUsed: LLMProviderId;
  summary: string;
}> {
  const deterministicPatch: Partial<JobFilterState> = {};
  const lower = query.toLowerCase();

  if (/\bpakistan\b|\bworldwide\b|\bno\s+country\b|\banywhere\b|\bglobal\b/.test(lower)) {
    deterministicPatch.onlyPakistanFriendly = true;
    deterministicPatch.workplaceTypes = ["remote"];
  }
  if (/\bremote\b/.test(lower)) deterministicPatch.workplaceTypes = ["remote"];
  if (/\bbusiness\s+analyst\b|\btech\s+analyst\b/.test(lower)) {
    deterministicPatch.roleCategories = ["business_analyst", "tech_analyst"];
  } else if (/\bannotat|\blabel|\brlhf\b/.test(lower)) {
    deterministicPatch.onlyAnnotationRelated = true;
  } else if (/\baapc\b|\bmedical\s+cod/.test(lower)) {
    deterministicPatch.roleCategories = ["medical_aapc"];
  }
  const freshnessHit = parseFreshnessFromText(query);
  if (freshnessHit) deterministicPatch.freshness = freshnessHit.window;
  const salMatch = lower.match(/(?:>|above|min(?:imum)?)\s*\$?\s*(\d{2,3})\s*k/);
  if (salMatch) {
    deterministicPatch.salaryMin = Number(salMatch[1]) * 1000;
    deterministicPatch.onlyWithSalary = true;
  }

  const withoutFreshness = freshnessHit
    ? query.replace(new RegExp(freshnessHit.matched.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "i"), " ")
    : query;
  const cleanedSearch = withoutFreshness
    .replace(
      /\b(remote|worldwide|global|anywhere|pakistan(?:i)?|friendly|eligible|no country restriction|jobs?|from|posted|uploaded|published|added|newly|new|latest|recent|recently)\b/gi,
      ""
    )
    .replace(/[,;]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (cleanedSearch) deterministicPatch.search = cleanedSearch;

  if (config.provider === "deterministic") {
    return {
      patch: deterministicPatch,
      providerUsed: "deterministic",
      summary: "Parsed filters locally with Zero-Key NLP Engine.",
    };
  }

  const prompt = `Convert this job search prompt into strict JSON with optional keys: search (string), onlyPakistanFriendly (boolean), onlyWithSalary (boolean), salaryMin (number), workplaceTypes (array of "remote"|"hybrid"|"onsite"), roleCategories (array of "business_analyst"|"tech_analyst"|"data_ai"|"annotation_labeling"|"medical_aapc"), freshness ("lt_1s"|"lt_10s"|"lt_1m"|"lt_5m"|"lt_1h"|"lt_24h"|"all"). Respond ONLY with JSON.\nPrompt: ${query}`;
  const res = await runWithLLMRouter(prompt, config);
  if (res.providerUsed !== "deterministic" && res.text) {
    try {
      const jsonMatch = res.text.match(/\{[\s\S]*\}/);
      if (jsonMatch) {
        const parsed = JSON.parse(jsonMatch[0]);
        return {
          patch: { ...deterministicPatch, ...parsed },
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

  const prompt = `Audit whether a candidate residing in Pakistan can legitimately apply for this remote job with zero country restriction. Return ONLY JSON: {"geoEligibility":"worldwide"|"pakistan_explicit"|"emea_apac_friendly"|"country_restricted"|"unclear","pakistanEligible":boolean,"evidence":"short quote or reason"}.\nTitle: ${job.title}\nLocation: ${job.locationRaw}\nDescription: ${(job.descriptionFull || job.descriptionSnippet).slice(0, 2000)}`;
  const res = await runWithLLMRouter(prompt, config);
  if (res.providerUsed !== "deterministic" && res.text) {
    try {
      const m = res.text.match(/\{[\s\S]*\}/);
      if (m) {
        const parsed = JSON.parse(m[0]);
        return {
          geoEligibility: parsed.geoEligibility || baseline.geoEligibility,
          pakistanEligible: Boolean(parsed.pakistanEligible),
          evidence: parsed.evidence || baseline.geoEvidence,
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

  const prompt = `Write a concise, genuine B2B outreach email (Subject + body under 130 words) and a short LinkedIn DM (under 55 words) offering data annotation/labeling services to ${lead.companyName} (${lead.websiteUrl}). Cite ONLY this observed signal: "${topEvidence}". Focus modalities: ${focus}. Return ONLY JSON: {"email":"...","linkedinDm":"..."}.`;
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
