import { requireSignedIn } from "@/lib/auth/api";
import { NextResponse } from "next/server";
import { z } from "zod";
import {
  auditJobGeoWithLLM,
  draftOutreachForLead,
  LLM_PROVIDER_CATALOG,
  translateNaturalQueryToFilters,
} from "@/lib/llm/router";
import { errorResponse } from "@/lib/net/request-guard";
import type { AnnotationLead, JobListing, LLMRuntimeConfig } from "@/types";

const ConfigSchema = z.object({
  provider: z.enum(["deterministic", "groq", "gemini", "openrouter", "ollama"]).default("deterministic"),
  model: z.string().max(120).default("rule-nlp-v1"),
  autoFallback: z.boolean().default(true),
  keys: z
    .object({
      groq: z.string().max(300).optional(),
      gemini: z.string().max(300).optional(),
      openrouter: z.string().max(300).optional(),
      ollamaBaseUrl: z.string().max(300).optional(),
    })
    .default({}),
});

export async function GET(req: Request) {
  const guard = await requireSignedIn(req);
  if (guard instanceof Response) return guard;
  const isVercel = Boolean(process.env.VERCEL);
  let ollamaOnline = false;
  if (!isVercel) {
    try {
      const baseUrl = process.env.OLLAMA_BASE_URL || "http://127.0.0.1:11434";
      const r = await fetch(`${baseUrl}/api/tags`, { signal: AbortSignal.timeout(800) });
      ollamaOnline = r.ok;
    } catch {
      ollamaOnline = false;
    }
  }

  return NextResponse.json({
    catalog: LLM_PROVIDER_CATALOG,
    envKeysConfigured: {
      groq: Boolean(process.env.GROQ_API_KEY),
      gemini: Boolean(process.env.GEMINI_API_KEY),
      openrouter: Boolean(process.env.OPENROUTER_API_KEY),
      ollamaOnline,
    },
  });
}

const JobForAuditSchema = z.object({
  title: z.string().max(300),
  locationRaw: z.string().max(300).default(""),
  descriptionFull: z.string().max(20_000).default(""),
  descriptionSnippet: z.string().max(5_000).default(""),
  workplaceType: z.enum(["remote", "hybrid", "onsite", "unknown"]).default("unknown"),
});

const LeadForOutreachSchema = z.object({
  companyName: z.string().min(1).max(200),
  websiteUrl: z.string().max(2048).default(""),
  companyDomain: z.string().max(253).default(""),
  modalities: z.array(z.string().max(40)).max(10).default([]),
  signalEvidence: z.array(z.string().max(500)).max(10).default([]),
});

const KeysSchema = ConfigSchema.shape.keys;

/** Keys travel in a header so they are not stored in request-body logs or caches. */
function keysFromHeader(req: Request): LLMRuntimeConfig["keys"] {
  const raw = req.headers.get("x-llm-keys");
  if (!raw || raw.length > 4_000) return {};
  try {
    const parsed = KeysSchema.safeParse(JSON.parse(raw));
    return parsed.success ? parsed.data : {};
  } catch {
    return {};
  }
}

export async function POST(req: Request) {
  const guard = await requireSignedIn(req);
  if (guard instanceof Response) return guard;
  try {
    const body = await req.json();
    const parsedConfig = ConfigSchema.parse(body.config ?? {});
    const config: LLMRuntimeConfig = {
      ...parsedConfig,
      keys: { ...parsedConfig.keys, ...keysFromHeader(req) },
    };
    const action = String(body.action || "");

    if (action === "translate_query") {
      const query = z.string().max(500).parse(String(body.query || ""));
      const res = await translateNaturalQueryToFilters(query, config);
      return NextResponse.json(res);
    }
    if (action === "audit_geo" && body.job) {
      const job = JobForAuditSchema.parse(body.job);
      const res = await auditJobGeoWithLLM(job as unknown as JobListing, config);
      return NextResponse.json(res);
    }
    if (action === "draft_outreach" && body.lead) {
      const lead = LeadForOutreachSchema.parse(body.lead);
      const res = await draftOutreachForLead(
        lead as unknown as AnnotationLead,
        config,
        body.senderPitch ? String(body.senderPitch).slice(0, 300) : undefined
      );
      return NextResponse.json(res);
    }

    return NextResponse.json({ error: "Unsupported LLM action" }, { status: 400 });
  } catch (err) {
    return errorResponse(err, "LLM request failed");
  }
}
