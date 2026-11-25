import { NextResponse } from "next/server";
import { z } from "zod";
import {
  auditJobGeoWithLLM,
  draftOutreachForLead,
  LLM_PROVIDER_CATALOG,
  translateNaturalQueryToFilters,
} from "@/lib/llm/router";
import type { AnnotationLead, JobListing, LLMRuntimeConfig } from "@/types";

const ConfigSchema = z.object({
  provider: z.enum(["deterministic", "groq", "gemini", "openrouter", "ollama"]).default("deterministic"),
  model: z.string().default("rule-nlp-v1"),
  autoFallback: z.boolean().default(true),
  keys: z
    .object({
      groq: z.string().optional(),
      gemini: z.string().optional(),
      openrouter: z.string().optional(),
      ollamaBaseUrl: z.string().optional(),
    })
    .default({}),
});

export async function GET() {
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

export async function POST(req: Request) {
  try {
    const body = await req.json();
    const config: LLMRuntimeConfig = ConfigSchema.parse(body.config ?? {});
    const action = String(body.action || "");

    if (action === "translate_query") {
      const res = await translateNaturalQueryToFilters(String(body.query || ""), config);
      return NextResponse.json(res);
    }
    if (action === "audit_geo" && body.job) {
      const res = await auditJobGeoWithLLM(body.job as JobListing, config);
      return NextResponse.json(res);
    }
    if (action === "draft_outreach" && body.lead) {
      const res = await draftOutreachForLead(
        body.lead as AnnotationLead,
        config,
        body.senderPitch ? String(body.senderPitch) : undefined
      );
      return NextResponse.json(res);
    }

    return NextResponse.json({ error: "Unsupported LLM action" }, { status: 400 });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "LLM request failed" },
      { status: 500 }
    );
  }
}
