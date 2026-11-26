"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  Building2,
  Copy,
  Download,
  ExternalLink,
  Mail,
  Radar,
  Send,
  Sparkles,
} from "lucide-react";
import type {
  AnnotationLead,
  AnnotationModality,
  FreshnessWindow,
  LeadFilterState,
  LeadSignalType,
  LLMRuntimeConfig,
  PipelineStatus,
} from "@/types";
import { DEFAULT_LEAD_FILTERS, filterAndSortLeads, leadsToCsv } from "@/lib/filters";
import { formatLiveAge } from "@/lib/freshness";
import { postLlm } from "@/lib/llm/client";
import { safeHref } from "@/lib/net/safe-url";

const EMAIL_RE = /^[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}$/;

interface LeadsWorkspaceProps {
  leads: AnnotationLead[];
  nowMs: number;
  llmConfig: LLMRuntimeConfig;
  onAddLeads: (incoming: AnnotationLead[]) => void;
  onUpdateLead: (updated: AnnotationLead) => void;
}

const MODALITY_LABELS: Record<AnnotationModality, string> = {
  text_nlp_rlhf: "Text / RLHF / LLM Evals",
  image_video_cv: "Image / Video / BBox CV",
  audio_speech: "Audio / Speech / ASR",
  lidar_3d_robotics: "3D / LiDAR / Robotics",
  medical_clinical_aapc: "Medical / AAPC Clinical",
  multilingual_urdu: "Multilingual / Urdu",
  ocr_document: "OCR / Document Parsing",
};

const SIGNAL_LABELS: Record<LeadSignalType, string> = {
  active_annotator_hiring: "Active Annotator Hiring",
  ml_data_ops_leadership: "ML Data Ops Leadership",
  huggingface_active_dataset_model: "Hugging Face Active Model",
  hackernews_live_hiring_launch: "HN Live Job / Launch",
  github_ai_vision_repo: "GitHub Vision/AI Org",
  yc_ai_startup: "YC AI Startup",
  direct_domain_crawl: "Direct Domain Crawl",
};

const STATUS_LABEL: Record<PipelineStatus, string> = {
  new: "To review",
  qualified: "Qualified",
  pitched: "Pitched",
  replied: "Replied",
  partnered: "Partnered",
  archived: "Archived",
};

const STATUS_BADGE: Record<PipelineStatus, string> = {
  new: "bg-cyan-500/15 text-cyan-300",
  qualified: "bg-emerald-500/15 text-emerald-300",
  pitched: "bg-violet-500/15 text-violet-300",
  replied: "bg-amber-500/15 text-amber-300",
  partnered: "bg-green-500/20 text-green-300",
  archived: "bg-slate-800 text-slate-400",
};

export function LeadsWorkspace({
  leads,
  nowMs,
  llmConfig,
  onAddLeads,
  onUpdateLead,
}: LeadsWorkspaceProps) {
  const [filters, setFilters] = useState<LeadFilterState>(DEFAULT_LEAD_FILTERS);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [discovering, setDiscovering] = useState(false);
  const [customDomainInput, setCustomDomainInput] = useState("");
  const [enabledSources, setEnabledSources] = useState<string[]>([
    "ats_hiring",
    "hackernews",
    "huggingface",
    "github",
    "yc_ai",
  ]);
  const [drafting, setDrafting] = useState(false);
  const [senderPitch, setSenderPitch] = useState(
    "an agile, QA-verified data annotation, RLHF, and multimodal labeling team"
  );
  const [copiedMsg, setCopiedMsg] = useState<string | null>(null);
  const [discoverNote, setDiscoverNote] = useState<string | null>(null);
  const [draftNote, setDraftNote] = useState<string | null>(null);
  const patchTimers = useRef(new Map<string, ReturnType<typeof setTimeout>>());

  useEffect(() => {
    const timers = patchTimers.current;
    return () => timers.forEach((t) => clearTimeout(t));
  }, []);

  const filtered = useMemo(
    () => filterAndSortLeads(leads, filters, nowMs),
    [leads, filters, nowMs]
  );

  const selectedLead =
    filtered.find((l) => l.id === selectedId) || filtered[0] || null;

  async function runDiscovery() {
    setDiscovering(true);
    try {
      const domains = customDomainInput
        .split(/[,\s]+/)
        .map((s) => s.trim())
        .filter((s) => s.length >= 3)
        .slice(0, 6);
      setDiscoverNote(null);
      const res = await fetch("/api/leads/discover", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          sources: enabledSources,
          modalities: filters.modalities.length ? filters.modalities : undefined,
          customDomains: domains.length ? domains : undefined,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setDiscoverNote(`Discovery failed: ${data.error || `HTTP ${res.status}`}`);
      } else if (Array.isArray(data.leads)) {
        onAddLeads(data.leads);
        setDiscoverNote(`${data.leads.length} companies found in this scan`);
      }
    } catch (err) {
      setDiscoverNote(`Discovery failed: ${err instanceof Error ? err.message : "network error"}`);
    } finally {
      setDiscovering(false);
    }
  }

  // The browser copy is the source of truth; the server copy is a debounced best-effort mirror.
  function persistLeadPatch(lead: AnnotationLead, patch: Partial<AnnotationLead>) {
    const next = { ...lead, ...patch };
    onUpdateLead(next);
    const timers = patchTimers.current;
    clearTimeout(timers.get(lead.id));
    timers.set(
      lead.id,
      setTimeout(() => {
        timers.delete(lead.id);
        fetch("/api/leads", {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            id: lead.id,
            pipelineStatus: next.pipelineStatus,
            notes: next.notes,
            draftedEmail: next.draftedEmail,
            draftedLinkedinDm: next.draftedLinkedinDm,
          }),
        }).catch(() => {});
      }, 700)
    );
  }

  async function generateOutreach(lead: AnnotationLead) {
    setDrafting(true);
    try {
      setDraftNote(null);
      const res = await postLlm("draft_outreach", llmConfig, {
        lead: {
          companyName: lead.companyName,
          websiteUrl: lead.websiteUrl,
          companyDomain: lead.companyDomain,
          modalities: lead.modalities,
          signalEvidence: lead.signalEvidence.slice(0, 5),
        },
        senderPitch: senderPitch.slice(0, 300),
      });
      const data = await res.json();
      if (!res.ok) {
        setDraftNote(`Drafting failed: ${data.error || `HTTP ${res.status}`}`);
      } else if (data.email) {
        persistLeadPatch(lead, {
          draftedEmail: data.email,
          draftedLinkedinDm: data.linkedinDm,
        });
        if (data.providerUsed === "deterministic" && llmConfig.provider !== "deterministic") {
          setDraftNote("No LLM answered (missing key, quota or error); used the built-in template.");
        }
      }
    } catch (err) {
      setDraftNote(`Drafting failed: ${err instanceof Error ? err.message : "network error"}`);
    } finally {
      setDrafting(false);
    }
  }

  function exportLeads() {
    const csv = leadsToCsv(filtered);
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `globalpulse-annotation-leads-${Date.now()}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  return (
    <div className="space-y-4">
      {/* Discovery Control Bar */}
      <div className="rounded-xl border border-slate-800 bg-[#0b101b] p-4">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <div>
            <h2 className="flex items-center gap-2 text-base font-bold text-slate-100">
              <Radar className="h-4 w-4 text-violet-400" />
              Real-Time Companies & Vendors Needing Data Annotation / Labeling
            </h2>
            <p className="mt-0.5 text-xs text-slate-400">
              Extracts genuine companies actively hiring annotators, updating vision/NLP/audio models on Hugging Face & GitHub, launching AI products on HN/YC, or scanned directly by domain.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={exportLeads}
              className="flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-xs font-medium text-slate-200 hover:bg-slate-800"
            >
              <Download className="h-3.5 w-3.5" /> Export Leads CSV ({filtered.length})
            </button>
            <button
              type="button"
              disabled={discovering}
              onClick={runDiscovery}
              className="flex items-center gap-1.5 rounded-lg bg-violet-500 px-4 py-2 text-xs font-semibold text-white hover:bg-violet-400 disabled:opacity-50"
            >
              <Radar className={`h-3.5 w-3.5 ${discovering ? "animate-spin" : ""}`} />
              {discovering ? "Scanning Live Signals..." : "Discover Real-Time Leads"}
            </button>
          </div>
        </div>
        {discoverNote && <p className="mt-2 text-[11px] text-cyan-300">{discoverNote}</p>}

        <div className="mt-3 flex flex-col gap-2 border-t border-slate-800/80 pt-3 lg:flex-row lg:items-center">
          <div className="flex flex-wrap gap-1.5">
            {(
              [
                ["ats_hiring", "ATS Annotator Hiring"],
                ["hackernews", "HN Live Stream"],
                ["huggingface", "Hugging Face Orgs"],
                ["github", "GitHub AI Repos"],
                ["yc_ai", "YC AI Startups"],
              ] as const
            ).map(([id, label]) => {
              const active = enabledSources.includes(id);
              return (
                <button
                  key={id}
                  type="button"
                  onClick={() =>
                    setEnabledSources((prev) =>
                      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
                    )
                  }
                  className={`rounded-md px-2.5 py-1 text-xs ${
                    active
                      ? "bg-violet-500/20 text-violet-200 ring-1 ring-violet-400/40"
                      : "bg-slate-900 text-slate-400"
                  }`}
                >
                  {label}
                </button>
              );
            })}
          </div>
          <input
            type="text"
            placeholder="Analyze specific company domains (e.g. scale.com, roboflow.com)..."
            value={customDomainInput}
            onChange={(e) => setCustomDomainInput(e.target.value)}
            className="flex-1 rounded-lg border border-slate-700 bg-slate-950 px-3 py-1.5 text-xs text-slate-200 placeholder:text-slate-500"
          />
        </div>
      </div>

      {/* Exhaustive Lead Filters */}
      <div className="flex flex-wrap items-center gap-2 rounded-xl border border-slate-800 bg-[#0b101b] p-3 text-xs">
        <input
          type="text"
          placeholder="Filter companies, domains, evidence..."
          value={filters.search}
          onChange={(e) => setFilters({ ...filters, search: e.target.value })}
          className="min-w-[200px] flex-1 rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-xs text-slate-200"
        />
        <select
          value={filters.freshness}
          onChange={(e) =>
            setFilters({ ...filters, freshness: e.target.value as FreshnessWindow })
          }
          className="rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-xs text-slate-200"
        >
          <option value="all">Freshness: All</option>
          <option value="lt_1s">&lt; 1 sec</option>
          <option value="lt_10s">&lt; 10 sec</option>
          <option value="lt_1m">&lt; 1 min</option>
          <option value="lt_1h">&lt; 1 hr</option>
          <option value="lt_24h">&lt; 24 hr</option>
          <option value="lt_7d">&lt; 7 days</option>
        </select>
        <select
          value={filters.modalities[0] || ""}
          onChange={(e) =>
            setFilters({
              ...filters,
              modalities: e.target.value ? [e.target.value as AnnotationModality] : [],
            })
          }
          className="rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-xs text-slate-200"
        >
          <option value="">All Modalities</option>
          {Object.entries(MODALITY_LABELS).map(([k, v]) => (
            <option key={k} value={k}>
              {v}
            </option>
          ))}
        </select>
        <select
          value={filters.signalTypes[0] || ""}
          onChange={(e) =>
            setFilters({
              ...filters,
              signalTypes: e.target.value ? [e.target.value as LeadSignalType] : [],
            })
          }
          className="rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-xs text-slate-200"
        >
          <option value="">All Signal Sources</option>
          {Object.entries(SIGNAL_LABELS).map(([k, v]) => (
            <option key={k} value={k}>
              {v}
            </option>
          ))}
        </select>
        <label className="flex items-center gap-1.5 text-slate-300">
          Urgency ≥ {filters.minUrgency}
          <input
            type="range"
            min={0}
            max={90}
            step={10}
            value={filters.minUrgency}
            onChange={(e) =>
              setFilters({ ...filters, minUrgency: Number(e.target.value) })
            }
            className="w-20 accent-violet-400"
          />
        </label>
        <label className="flex cursor-pointer items-center gap-1.5 text-slate-300">
          <input
            type="checkbox"
            checked={filters.onlyWithPublicEmail}
            onChange={(e) =>
              setFilters({ ...filters, onlyWithPublicEmail: e.target.checked })
            }
            className="accent-violet-400"
          />
          Has Public Email
        </label>
      </div>

      {/* Split Lead List & Outreach CRM */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
        <div className="max-h-[680px] space-y-2 overflow-y-auto pr-1 lg:col-span-5">
          {filtered.length === 0 ? (
            <div className="rounded-xl border border-dashed border-slate-800 p-8 text-center text-xs text-slate-400">
              Click <strong>Discover Real-Time Leads</strong> above or run a job search to populate live companies needing annotation services.
            </div>
          ) : (
            filtered.map((lead) => {
              const active = selectedLead?.id === lead.id;
              return (
                <button
                  key={lead.id}
                  type="button"
                  onClick={() => setSelectedId(lead.id)}
                  className={`w-full rounded-xl border p-3.5 text-left transition ${
                    active
                      ? "border-violet-500/60 bg-violet-500/10"
                      : "border-slate-800/90 bg-[#0b101b] hover:border-slate-700"
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="font-semibold text-slate-100">{lead.companyName}</span>
                        <span
                          className={`rounded px-1.5 py-0.5 text-[10px] font-medium capitalize ${
                            STATUS_BADGE[lead.pipelineStatus]
                          }`}
                        >
                          {STATUS_LABEL[lead.pipelineStatus]}
                        </span>
                      </div>
                      <div className="text-[11px] text-slate-400">
                        {lead.companyDomain || "No company website found"}
                      </div>
                    </div>
                    <div className="text-right">
                      <div className="rounded-md bg-emerald-500/15 px-2 py-0.5 text-xs font-bold tabular-nums text-emerald-300">
                        {lead.urgencyScore}/100
                      </div>
                      <div className="mt-0.5 text-[10px] tabular-nums text-slate-500">
                        {lead.publishedAt
                          ? `signal ${formatLiveAge(lead.publishedAt, nowMs)}`
                          : `found ${formatLiveAge(lead.firstSeenAt, nowMs)}`}
                      </div>
                    </div>
                  </div>
                  <div className="mt-2 flex flex-wrap gap-1">
                    {lead.modalities.length === 0 && (
                      <span className="rounded bg-slate-900 px-1.5 py-0.5 text-[10px] text-slate-500">
                        Modality unclear
                      </span>
                    )}
                    {lead.modalities.map((m) => (
                      <span
                        key={m}
                        className="rounded bg-slate-900 px-1.5 py-0.5 text-[10px] text-slate-300"
                      >
                        {MODALITY_LABELS[m]}
                      </span>
                    ))}
                  </div>
                  <p className="mt-1.5 line-clamp-2 text-[11px] text-slate-400">
                    {lead.signalEvidence[0]}
                  </p>
                </button>
              );
            })
          )}
        </div>

        {/* Selected Lead CRM & Outreach Drafting */}
        <div className="rounded-xl border border-slate-800 bg-[#0b101b] p-5 lg:col-span-7">
          {!selectedLead ? (
            <div className="flex h-64 items-center justify-center text-xs text-slate-500">
              Select a discovered company to inspect signals, contact surfaces, and draft outreach.
            </div>
          ) : (
            <div className="space-y-4">
              <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-800 pb-4">
                <div>
                  <div className="flex items-center gap-2">
                    <Building2 className="h-5 w-5 text-violet-400" />
                    <h3 className="text-lg font-bold text-slate-50">
                      {selectedLead.companyName}
                    </h3>
                  </div>
                  <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-slate-400">
                    <span>{selectedLead.companyDomain || "No company website found"}</span>
                    {selectedLead.industry && <span>• {selectedLead.industry}</span>}
                    {selectedLead.companyStage && <span>• {selectedLead.companyStage}</span>}
                    {selectedLead.companySize && <span>• {selectedLead.companySize}</span>}
                  </div>
                </div>
                <select
                  value={selectedLead.pipelineStatus}
                  onChange={(e) =>
                    persistLeadPatch(selectedLead, {
                      pipelineStatus: e.target.value as PipelineStatus,
                    })
                  }
                  className="rounded-lg border border-slate-700 bg-slate-950 px-3 py-1.5 text-xs font-medium capitalize text-slate-100"
                >
                  {(["new", "qualified", "pitched", "replied", "partnered", "archived"] as const).map(
                    (st) => (
                      <option key={st} value={st}>
                        Status: {STATUS_LABEL[st]}
                      </option>
                    )
                  )}
                </select>
              </div>

              {/* Verified Contact Surfaces */}
              <div className="flex flex-wrap gap-2 text-xs">
                {safeHref(selectedLead.websiteUrl) !== "#" && (
                  <a
                    href={safeHref(selectedLead.websiteUrl)}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="flex items-center gap-1 rounded-md border border-slate-700 bg-slate-900 px-2.5 py-1 text-cyan-300 hover:bg-slate-800"
                  >
                    {/huggingface\.co|github\.com|ycombinator\.com/.test(selectedLead.websiteUrl)
                      ? "Profile"
                      : "Website"}{" "}
                    <ExternalLink className="h-3 w-3" />
                  </a>
                )}
                {selectedLead.careersUrl && (
                  <a
                    href={safeHref(selectedLead.careersUrl)}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="flex items-center gap-1 rounded-md border border-slate-700 bg-slate-900 px-2.5 py-1 text-emerald-300 hover:bg-slate-800"
                  >
                    Careers / Hiring <ExternalLink className="h-3 w-3" />
                  </a>
                )}
                {selectedLead.contactUrl && (
                  <a
                    href={safeHref(selectedLead.contactUrl)}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="flex items-center gap-1 rounded-md border border-slate-700 bg-slate-900 px-2.5 py-1 text-slate-200 hover:bg-slate-800"
                  >
                    Contact Page <ExternalLink className="h-3 w-3" />
                  </a>
                )}
                {selectedLead.linkedinUrl && (
                  <a
                    href={safeHref(selectedLead.linkedinUrl)}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="flex items-center gap-1 rounded-md border border-slate-700 bg-slate-900 px-2.5 py-1 text-sky-300 hover:bg-slate-800"
                  >
                    LinkedIn <ExternalLink className="h-3 w-3" />
                  </a>
                )}
                {selectedLead.huggingfaceUrl && (
                  <a
                    href={safeHref(selectedLead.huggingfaceUrl)}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="flex items-center gap-1 rounded-md border border-slate-700 bg-slate-900 px-2.5 py-1 text-amber-300 hover:bg-slate-800"
                  >
                    Hugging Face <ExternalLink className="h-3 w-3" />
                  </a>
                )}
                {selectedLead.githubUrl && (
                  <a
                    href={safeHref(selectedLead.githubUrl)}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="flex items-center gap-1 rounded-md border border-slate-700 bg-slate-900 px-2.5 py-1 text-slate-200 hover:bg-slate-800"
                  >
                    GitHub <ExternalLink className="h-3 w-3" />
                  </a>
                )}
                {selectedLead.publicEmails.filter((em) => EMAIL_RE.test(em)).map((em) => (
                  <a
                    key={em}
                    href={`mailto:${em}`}
                    className="flex items-center gap-1 rounded-md border border-emerald-500/40 bg-emerald-500/10 px-2.5 py-1 text-emerald-300"
                  >
                    <Mail className="h-3 w-3" /> {em}
                  </a>
                ))}
              </div>

              {/* Signal Evidence */}
              <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-3.5">
                <div className="mb-1.5 text-xs font-semibold uppercase tracking-wider text-slate-400">
                  Real-Time Signal Evidence
                </div>
                <ul className="space-y-1 text-xs text-slate-200">
                  {selectedLead.signalEvidence.map((ev, idx) => (
                    <li key={idx}>• {ev}</li>
                  ))}
                </ul>
                {selectedLead.activeRoles.length > 0 && (
                  <div className="mt-2 border-t border-slate-800 pt-2 text-xs">
                    <span className="text-slate-400">Active Hiring Roles: </span>
                    {selectedLead.activeRoles.map((r, i) => (
                      <a
                        key={i}
                        href={safeHref(r.url)}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="mr-2 text-cyan-300 underline"
                      >
                        {r.title}
                      </a>
                    ))}
                  </div>
                )}
              </div>

              {/* AI Outreach Generator */}
              <div className="space-y-2 rounded-xl border border-slate-800 bg-slate-950/60 p-3.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-violet-300">
                    <Sparkles className="h-3.5 w-3.5" /> Personalized B2B Outreach ({llmConfig.provider})
                  </span>
                  <button
                    type="button"
                    disabled={drafting}
                    onClick={() => generateOutreach(selectedLead)}
                    className="flex items-center gap-1.5 rounded-lg bg-violet-500 px-3 py-1.5 text-xs font-semibold text-white hover:bg-violet-400 disabled:opacity-50"
                  >
                    <Send className="h-3.5 w-3.5" />
                    {drafting ? "Generating..." : "Draft Email & LinkedIn DM"}
                  </button>
                </div>
                <input
                  type="text"
                  value={senderPitch}
                  maxLength={300}
                  onChange={(e) => setSenderPitch(e.target.value)}
                  placeholder="Your service pitch positioning..."
                  className="w-full rounded border border-slate-800 bg-slate-900 px-2.5 py-1.5 text-xs text-slate-200"
                />

                {selectedLead.draftedEmail && (
                  <div className="space-y-2 pt-1">
                    <div className="flex items-center justify-between text-[11px] text-slate-400">
                      <span>Cold Email Draft</span>
                      <button
                        type="button"
                        onClick={() => {
                          navigator.clipboard.writeText(selectedLead.draftedEmail || "");
                          setCopiedMsg("Email copied!");
                          setTimeout(() => setCopiedMsg(null), 1500);
                        }}
                        className="flex items-center gap-1 text-cyan-300 hover:underline"
                      >
                        <Copy className="h-3 w-3" /> Copy
                      </button>
                    </div>
                    <textarea
                      rows={6}
                      value={selectedLead.draftedEmail}
                      onChange={(e) =>
                        persistLeadPatch(selectedLead, { draftedEmail: e.target.value })
                      }
                      className="w-full rounded-lg border border-slate-800 bg-[#070a11] p-2.5 text-xs text-slate-200"
                    />
                  </div>
                )}

                {selectedLead.draftedLinkedinDm && (
                  <div className="space-y-1">
                    <div className="flex items-center justify-between text-[11px] text-slate-400">
                      <span>LinkedIn DM Draft</span>
                      <button
                        type="button"
                        onClick={() => {
                          navigator.clipboard.writeText(selectedLead.draftedLinkedinDm || "");
                          setCopiedMsg("DM copied!");
                          setTimeout(() => setCopiedMsg(null), 1500);
                        }}
                        className="flex items-center gap-1 text-cyan-300 hover:underline"
                      >
                        <Copy className="h-3 w-3" /> Copy
                      </button>
                    </div>
                    <textarea
                      rows={3}
                      value={selectedLead.draftedLinkedinDm}
                      onChange={(e) =>
                        persistLeadPatch(selectedLead, { draftedLinkedinDm: e.target.value })
                      }
                      className="w-full rounded-lg border border-slate-800 bg-[#070a11] p-2.5 text-xs text-slate-200"
                    />
                  </div>
                )}

                {draftNote && <p className="text-[11px] text-amber-300">{draftNote}</p>}
                {copiedMsg && <p className="text-[11px] text-emerald-300">{copiedMsg}</p>}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
