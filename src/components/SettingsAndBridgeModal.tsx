"use client";

import React, { useEffect, useRef, useState } from "react";
import {
  Bookmark,
  CheckCircle2,
  Cpu,
  Globe,
  Terminal,
  X,
} from "lucide-react";
import type { LLMProviderId, LLMRuntimeConfig, ScrapeRunResult } from "@/types";
import { CONNECTOR_CATALOG } from "@/lib/connectors/catalog";
import { LLM_PROVIDER_CATALOG } from "@/lib/llm/router";
import { buildBrowserBookmarklet } from "@/lib/bookmarklet";

interface SettingsAndBridgeModalProps {
  open: boolean;
  initialTab?: "llm" | "bridge" | "connectors";
  llmConfig: LLMRuntimeConfig;
  onSaveLlmConfig: (cfg: LLMRuntimeConfig) => void;
  diagnostics: ScrapeRunResult["connectorDiagnostics"];
  isVercelEnv: boolean;
  onClose: () => void;
}

export function SettingsAndBridgeModal({
  open,
  initialTab = "llm",
  llmConfig,
  onSaveLlmConfig,
  diagnostics,
  isVercelEnv,
  onClose,
}: SettingsAndBridgeModalProps) {
  const [tab, setTab] = useState<"llm" | "bridge" | "connectors">(initialTab);
  const [draft, setDraft] = useState<LLMRuntimeConfig>(llmConfig);
  const [serverEnvStatus, setServerEnvStatus] = useState<{
    groq?: boolean;
    gemini?: boolean;
    openrouter?: boolean;
    ollamaOnline?: boolean;
  }>({});
  const [originUrl, setOriginUrl] = useState("");
  const bookmarkletRef = useRef<HTMLAnchorElement>(null);

  useEffect(() => {
    if (open) setTab(initialTab);
  }, [open, initialTab]);

  useEffect(() => {
    setDraft(llmConfig);
    if (typeof window !== "undefined") {
      setOriginUrl(window.location.origin);
    }
    if (open) {
      fetch("/api/llm")
        .then((r) => r.json())
        .then((d) => {
          if (d.envKeysConfigured) setServerEnvStatus(d.envKeysConfigured);
        })
        .catch(() => {});
    }
  }, [open, llmConfig]);

  // React 19 refuses to render javascript: URLs, so the bookmarklet href is set on the DOM node.
  useEffect(() => {
    if (open && tab === "bridge" && originUrl && bookmarkletRef.current) {
      bookmarkletRef.current.setAttribute("href", buildBrowserBookmarklet(originUrl));
    }
  }, [open, tab, originUrl]);

  if (!open) return null;

  const diagMap = new Map(diagnostics.map((d) => [d.source, d]));
  const selectedPreset = LLM_PROVIDER_CATALOG.find((x) => x.id === draft.provider);
  const draftKey =
    draft.provider === "groq"
      ? draft.keys.groq
      : draft.provider === "gemini"
        ? draft.keys.gemini
        : draft.provider === "openrouter"
          ? draft.keys.openrouter
          : undefined;
  const envKey =
    draft.provider === "groq"
      ? serverEnvStatus.groq
      : draft.provider === "gemini"
        ? serverEnvStatus.gemini
        : draft.provider === "openrouter"
          ? serverEnvStatus.openrouter
          : false;
  const saveBlockedReason =
    selectedPreset?.requiresKey && !draftKey?.trim() && !envKey
      ? `${selectedPreset.label} needs an API key before it can be activated.`
      : draft.provider === "ollama" && isVercelEnv
        ? "Ollama only works when you run JobsRadar on your own computer."
        : null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-xs">
      <div className="flex max-h-[88vh] w-full max-w-4xl flex-col rounded-2xl border border-slate-800 bg-[#0b101b] shadow-2xl">
        <div className="flex items-center justify-between border-b border-slate-800 px-5 py-4">
          <div className="flex items-center gap-2">
            {(
              [
                ["llm", "Multi-LLM Switcher (Free)", Cpu],
                ["bridge", "Playwright & Bookmarklet Bridge", Terminal],
                ["connectors", "20+ Connectors Matrix", Globe],
              ] as const
            ).map(([id, label, Icon]) => (
              <button
                key={id}
                type="button"
                onClick={() => setTab(id)}
                className={`flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium ${
                  tab === id
                    ? "bg-cyan-500/20 text-cyan-200 ring-1 ring-cyan-400/40"
                    : "text-slate-400 hover:bg-slate-800 hover:text-slate-200"
                }`}
              >
                <Icon className="h-3.5 w-3.5" /> {label}
              </button>
            ))}
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1 text-slate-400 hover:bg-slate-800 hover:text-white"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-5">
          {tab === "llm" && (
            <div className="space-y-4">
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                {LLM_PROVIDER_CATALOG.map((p) => {
                  const selected = draft.provider === p.id;
                  return (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() =>
                        setDraft({
                          ...draft,
                          provider: p.id as LLMProviderId,
                          model: p.defaultModel,
                        })
                      }
                      className={`rounded-xl border p-3.5 text-left transition ${
                        selected
                          ? "border-cyan-400/60 bg-cyan-500/10"
                          : "border-slate-800 bg-slate-950/60 hover:border-slate-700"
                      }`}
                    >
                      <div className="flex items-center justify-between">
                        <span className="text-sm font-semibold text-slate-100">{p.label}</span>
                        <span className="rounded bg-slate-800 px-2 py-0.5 text-[10px] text-emerald-300">
                          {p.badge}
                        </span>
                      </div>
                      <p className="mt-1 text-xs text-slate-400">{p.notes}</p>
                      {p.id === "ollama" && (
                        <p className="mt-1 text-[11px] text-cyan-300">
                          Local Ollama status:{" "}
                          {serverEnvStatus.ollamaOnline ? "Online" : "Not detected on :11434"}
                        </p>
                      )}
                    </button>
                  );
                })}
              </div>

              <div className="grid grid-cols-1 gap-3 rounded-xl border border-slate-800 bg-slate-950/60 p-4 sm:grid-cols-2">
                <label className="text-xs text-slate-300">
                  Active Model
                  <select
                    value={draft.model}
                    onChange={(e) => setDraft({ ...draft, model: e.target.value })}
                    className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-2 text-xs text-slate-100"
                  >
                    {(
                      LLM_PROVIDER_CATALOG.find((x) => x.id === draft.provider)?.models || [
                        draft.model,
                      ]
                    ).map((m) => (
                      <option key={m} value={m}>
                        {m}
                      </option>
                    ))}
                  </select>
                </label>

                <label className="flex cursor-pointer items-center justify-between rounded-lg border border-slate-800 bg-slate-900/60 px-3 py-2 text-xs text-slate-200">
                  <span>Auto-Fallback across Free Providers on Quota/Error</span>
                  <input
                    type="checkbox"
                    checked={draft.autoFallback}
                    onChange={(e) => setDraft({ ...draft, autoFallback: e.target.checked })}
                    className="accent-cyan-400"
                  />
                </label>

                <label className="text-xs text-slate-300">
                  Groq Free API Key {serverEnvStatus.groq ? "(Configured via .env)" : ""}
                  <input
                    type="password"
                    placeholder="gsk_..."
                    value={draft.keys.groq || ""}
                    onChange={(e) =>
                      setDraft({ ...draft, keys: { ...draft.keys, groq: e.target.value } })
                    }
                    className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1.5 text-xs text-slate-100"
                  />
                </label>

                <label className="text-xs text-slate-300">
                  Google Gemini Free API Key{" "}
                  {serverEnvStatus.gemini ? "(Configured via .env)" : ""}
                  <input
                    type="password"
                    placeholder="AIza..."
                    value={draft.keys.gemini || ""}
                    onChange={(e) =>
                      setDraft({ ...draft, keys: { ...draft.keys, gemini: e.target.value } })
                    }
                    className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1.5 text-xs text-slate-100"
                  />
                </label>

                <label className="text-xs text-slate-300">
                  OpenRouter Free Key{" "}
                  {serverEnvStatus.openrouter ? "(Configured via .env)" : ""}
                  <input
                    type="password"
                    placeholder="sk-or-v1-..."
                    value={draft.keys.openrouter || ""}
                    onChange={(e) =>
                      setDraft({
                        ...draft,
                        keys: { ...draft.keys, openrouter: e.target.value },
                      })
                    }
                    className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1.5 text-xs text-slate-100"
                  />
                </label>

                <label className="text-xs text-slate-300">
                  Local Ollama URL
                  <input
                    type="text"
                    placeholder="http://127.0.0.1:11434"
                    value={draft.keys.ollamaBaseUrl || ""}
                    disabled={isVercelEnv}
                    onChange={(e) =>
                      setDraft({
                        ...draft,
                        keys: { ...draft.keys, ollamaBaseUrl: e.target.value },
                      })
                    }
                    className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1.5 text-xs text-slate-100"
                  />
                </label>
              </div>

              <p className="text-[11px] text-slate-500">
                Keys are stored only in this browser and sent to this app&apos;s server per request (in a
                header) to call the provider. Nothing is saved server-side.
              </p>
              <div className="flex items-center justify-end gap-3">
                {saveBlockedReason && (
                  <span className="text-[11px] text-amber-300">{saveBlockedReason}</span>
                )}
                <button
                  type="button"
                  disabled={Boolean(saveBlockedReason)}
                  onClick={() => {
                    const trimmedKeys = Object.fromEntries(
                      Object.entries(draft.keys).map(([k, v]) => [k, typeof v === "string" ? v.trim() : v])
                    );
                    onSaveLlmConfig({ ...draft, keys: trimmedKeys });
                    onClose();
                  }}
                  className="flex items-center gap-1.5 rounded-lg bg-cyan-500 px-4 py-2 text-xs font-semibold text-slate-950 hover:bg-cyan-400 disabled:cursor-not-allowed disabled:opacity-40"
                >
                  <CheckCircle2 className="h-4 w-4" /> Save & Activate LLM
                </button>
              </div>
            </div>
          )}

          {tab === "bridge" && (
            <div className="space-y-4 text-xs text-slate-300">
              <div className="rounded-xl border border-cyan-500/30 bg-cyan-500/10 p-4">
                <h3 className="flex items-center gap-2 text-sm font-semibold text-cyan-200">
                  <Bookmark className="h-4 w-4" /> 1-Click Browser Bookmarklet (Works on Vercel & Localhost!)
                </h3>
                <p className="mt-1 text-slate-300">
                  Drag this button to your bookmarks bar. On a job search page, click it: it reads the job cards
                  you can see, opens this app in a tab, and hands them over. If you dragged it before, drag it
                  again so the bookmark picks up the latest reader. Captured jobs are saved in this browser.
                </p>
                <div className="mt-3 flex flex-wrap items-center gap-3">
                  <a
                    ref={bookmarkletRef}
                    className="inline-flex cursor-grab items-center gap-1.5 rounded-lg bg-cyan-500 px-3.5 py-2 font-semibold text-slate-950 shadow"
                    onClick={(e) => e.preventDefault()}
                  >
                    ⚡ JobsRadar Clip (Drag to Bookmarks)
                  </a>
                  <span className="text-[11px] text-slate-400">
                    Sends to: <code>{originUrl || "…"}</code> (allow pop-ups on the job site)
                  </span>
                </div>
              </div>

              <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-4">
                <h3 className="text-sm font-semibold text-emerald-200">JobsRadar Collector extension (all boards, one click)</h3>
                <p className="mt-1 text-slate-300">
                  Open <code>chrome://extensions</code>, turn on Developer mode, click Load unpacked, and choose the{" "}
                  <code>extension</code> folder of this project. Click its icon, press Collect jobs, and it visits each
                  board in your browser and sends the cards here. If a board shows a human check, complete it and the
                  run continues.
                </p>
              </div>

              <div className="rounded-xl border border-slate-800 bg-slate-950/70 p-4">
                <h3 className="flex items-center gap-2 text-sm font-semibold text-slate-100">
                  <Terminal className="h-4 w-4 text-emerald-400" /> Local Playwright Stealth Companion CLI
                </h3>
                <p className="mt-1 text-slate-400">
                  {isVercelEnv
                    ? "On the hosted app, worker sync needs INGEST_SECRET set in the Vercel project (and a DATABASE_URL so jobs persist). Run from your computer:"
                    : "Running on Localhost: toggle 'Local Playwright' directly on the search bar OR run the standalone CLI worker to push jobs:"}
                </p>
                <pre className="mt-2 overflow-x-auto rounded-lg border border-slate-800 bg-[#070a11] p-3 text-[11px] text-emerald-300">
                  {`npx playwright install chromium\n${isVercelEnv ? "INGEST_SECRET=<your secret> " : ""}npm run worker -- --sync ${originUrl || "<app url>"}\n# add --query "your role" to narrow; omit it to pull every role`}
                </pre>
              </div>
            </div>
          )}

          {tab === "connectors" && (
            <div className="space-y-2">
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                {CONNECTOR_CATALOG.map((c) => {
                  const diag = diagMap.get(c.id);
                  return (
                    <div
                      key={c.id}
                      className="rounded-xl border border-slate-800 bg-slate-950/60 p-3 text-xs"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-semibold text-slate-100">{c.name}</span>
                        <span
                          className={`rounded px-1.5 py-0.5 text-[10px] font-medium ${
                            c.cloudMode === "live_cloud"
                              ? "bg-emerald-500/15 text-emerald-300"
                              : c.cloudMode === "best_effort_cloud"
                              ? "bg-amber-500/15 text-amber-300"
                              : "bg-violet-500/15 text-violet-300"
                          }`}
                        >
                          {c.cloudMode === "live_cloud"
                            ? "Live Cloud"
                            : c.cloudMode === "best_effort_cloud"
                            ? "Best-effort Cloud"
                            : "Local Playwright / Clip"}
                        </span>
                      </div>
                      <p className="mt-1 text-[11px] text-slate-400">{c.notes}</p>
                      {diag ? (
                        <div className="mt-1.5 border-t border-slate-800/80 pt-1 text-[10px]">
                          <div className="flex items-center justify-between">
                            <span
                              className={
                                diag.ok
                                  ? "text-emerald-300"
                                  : diag.modeUsed === "skipped"
                                    ? "text-slate-400"
                                    : "text-amber-300"
                              }
                            >
                              Last run:{" "}
                              {diag.ok
                                ? `OK, ${diag.count} matching jobs`
                                : diag.modeUsed === "skipped"
                                  ? "skipped"
                                  : "no matching jobs (blocked, rate-limited or none for this query)"}
                            </span>
                            <span className="tabular-nums text-slate-500">{diag.durationMs}ms</span>
                          </div>
                          {diag.message && <p className="mt-0.5 text-slate-500">{diag.message}</p>}
                        </div>
                      ) : (
                        <div className="mt-1.5 border-t border-slate-800/80 pt-1 text-[10px] text-slate-500">
                          Not run in this session yet
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
