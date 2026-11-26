import type { LLMRuntimeConfig } from "@/types";

/** Calls /api/llm with provider keys in a header rather than the JSON body. */
export function postLlm(action: string, config: LLMRuntimeConfig, body: Record<string, unknown>): Promise<Response> {
  const { keys, ...rest } = config;
  const presentKeys = Object.fromEntries(Object.entries(keys || {}).filter(([, v]) => Boolean(v)));
  const headers: Record<string, string> = { "Content-Type": "application/json" };
  if (Object.keys(presentKeys).length > 0) headers["x-llm-keys"] = JSON.stringify(presentKeys);
  return fetch("/api/llm", {
    method: "POST",
    headers,
    body: JSON.stringify({ ...body, action, config: { ...rest, keys: {} } }),
  });
}
