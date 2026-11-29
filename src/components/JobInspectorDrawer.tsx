"use client";

import React, { useState } from "react";
import {
  CheckCircle2,
  Clock,
  ExternalLink,
  Globe,
  ShieldAlert,
  Sparkles,
  X,
} from "lucide-react";
import type { JobListing, LLMRuntimeConfig } from "@/types";
import { formatSalary } from "@/lib/format";
import { formatLiveAge, formatPostedAge } from "@/lib/freshness";
import { postLlm } from "@/lib/llm/client";
import { safeHref } from "@/lib/net/safe-url";
import { TrackButtons } from "@/components/work/TrackButtons";
import type { AppStatus, ApplicationRecord } from "@/types/work";

interface JobInspectorDrawerProps {
  job: JobListing | null;
  /** The signed-in person's application for this job, if any. */
  tracked: ApplicationRecord | null;
  onTrack: (job: JobListing, status: AppStatus) => void;
  /** 0-100 fit with the person's skills, when they have set skills. */
  match?: number;
  nowMs: number;
  llmConfig: LLMRuntimeConfig;
  onClose: () => void;
  onUpdateJob: (updated: JobListing) => void;
}

export function JobInspectorDrawer({
  job,
  tracked,
  onTrack,
  match,
  nowMs,
  llmConfig,
  onClose,
  onUpdateJob,
}: JobInspectorDrawerProps) {
  const [auditing, setAuditing] = useState(false);
  const [auditNote, setAuditNote] = useState<string | null>(null);

  if (!job) return null;

  async function handleLlmAudit() {
    if (!job) return;
    setAuditing(true);
    setAuditNote(null);
    try {
      const res = await postLlm("audit_geo", llmConfig, {
        job: {
          title: job.title,
          locationRaw: job.locationRaw,
          descriptionFull: (job.descriptionFull || "").slice(0, 20_000),
          descriptionSnippet: (job.descriptionSnippet || "").slice(0, 5_000),
          workplaceType: job.workplaceType,
        },
      });
      const data = await res.json();
      if (!res.ok) {
        setAuditNote(`Audit failed: ${data.error || `HTTP ${res.status}`}`);
      } else if (data.providerUsed === "deterministic") {
        // No model answered; keep the existing rule-based result instead of relabelling it as audited.
        setAuditNote(
          llmConfig.provider === "deterministic"
            ? "Pick an LLM provider in settings to run an AI audit; showing the rule-based result."
            : "No LLM answered (missing key, quota or error); kept the rule-based result."
        );
      } else {
        onUpdateJob({
          ...job,
          geoEligibility: data.geoEligibility,
          pakistanEligible: data.pakistanEligible,
          geoEvidence: data.evidence,
        });
        setAuditNote(`Audited via ${data.providerUsed}`);
      }
    } catch (err) {
      setAuditNote(`Audit failed: ${err instanceof Error ? err.message : "network error"}`);
    } finally {
      setAuditing(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-black/60 backdrop-blur-xs">
      <div className="flex h-full w-full max-w-2xl flex-col border-l border-slate-800 bg-panel shadow-2xl">
        <div className="flex items-start justify-between border-b border-slate-800 p-5">
          <div>
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <span className="rounded bg-cyan-500/15 px-2 py-0.5 font-medium text-cyan-300">
                {job.sourceLabel}
              </span>
              <span className="rounded bg-slate-800 px-2 py-0.5 text-slate-300">
                {job.verificationTier.replace("_", " ")}
              </span>
              {job.alsoFoundOn && job.alsoFoundOn.length > 0 && (
                <span className="rounded bg-slate-800/80 px-2 py-0.5 text-slate-400">
                  +{job.alsoFoundOn.length} more boards ({job.alsoFoundOn.join(", ")})
                </span>
              )}
            </div>
            <h2 className="mt-2 text-lg font-bold text-slate-50">{job.title}</h2>
            <p className="text-sm text-slate-400">
              {job.company} • {job.locationRaw}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-800 hover:text-slate-50"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="flex-1 space-y-4 overflow-y-auto p-5">
          {/* Geo Eligibility Audit Box */}
          <div
            className={`rounded-xl border p-4 ${
              job.pakistanEligible
                ? "border-emerald-500/40 bg-emerald-500/10"
                : job.geoEligibility === "country_restricted"
                ? "border-rose-500/40 bg-rose-500/10"
                : "border-amber-500/30 bg-amber-500/10"
            }`}
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-sm font-semibold">
                {job.pakistanEligible ? (
                  <CheckCircle2 className="h-4 w-4 text-emerald-400" />
                ) : job.geoEligibility === "country_restricted" ? (
                  <ShieldAlert className="h-4 w-4 text-rose-400" />
                ) : (
                  <Globe className="h-4 w-4 text-amber-400" />
                )}
                <span>
                  {job.pakistanEligible
                    ? "Worldwide / Pakistan Eligible"
                    : job.geoEligibility === "country_restricted"
                    ? "Country / Residency Restricted"
                    : job.geoEligibility === "emea_apac_friendly"
                    ? "Regional (EMEA) — Pakistan not confirmed"
                    : job.workplaceType === "remote"
                    ? "Remote — Country Scope Unclear"
                    : "Location Eligibility Unclear"}
                </span>
                <span className="text-xs opacity-75">
                  ({Math.round(job.geoConfidence * 100)}% confidence)
                </span>
              </div>
              <button
                type="button"
                disabled={auditing}
                onClick={handleLlmAudit}
                className="flex items-center gap-1 rounded-md border border-slate-700 bg-slate-900 px-2.5 py-1 text-xs font-medium text-cyan-300 hover:bg-slate-800 disabled:opacity-50"
              >
                <Sparkles className="h-3.5 w-3.5" />
                {auditing ? "Auditing..." : "Re-Audit with LLM"}
              </button>
            </div>
            <p className="mt-2 text-xs leading-relaxed text-slate-200">{job.geoEvidence}</p>
            {auditNote && <p className="mt-1 text-[11px] text-cyan-300">{auditNote}</p>}
          </div>

          {/* Genuine Timestamp Provenance */}
          <div className="grid grid-cols-1 gap-3 rounded-xl border border-slate-800 bg-slate-950/60 p-4 sm:grid-cols-2">
            <div>
              <div className="flex items-center gap-1.5 text-[11px] uppercase tracking-wider text-slate-400">
                <Clock className="h-3.5 w-3.5 text-cyan-400" /> Source Publish Time
              </div>
              <div className="mt-1 text-sm font-semibold tabular-nums text-slate-100">
                {job.publishedAt
                  ? formatPostedAge(job.publishedAt, job.timestampPrecision, nowMs)
                  : "Not published by source"}
              </div>
              <div className="text-[11px] text-slate-500">
                {job.publishedAt || "N/A"} • Precision: {job.timestampPrecision}
              </div>
            </div>
            <div>
              <div className="flex items-center gap-1.5 text-[11px] uppercase tracking-wider text-slate-400">
                <Clock className="h-3.5 w-3.5 text-emerald-400" /> Live Detected (First Seen)
              </div>
              <div className="mt-1 text-sm font-semibold tabular-nums text-emerald-300">
                {formatLiveAge(job.firstSeenAt, nowMs)}
              </div>
              <div className="text-[11px] text-slate-500">{job.firstSeenAt}</div>
            </div>
          </div>

          {/* Metadata Grid */}
          <div className="grid grid-cols-2 gap-3 text-xs sm:grid-cols-4">
            <div className="rounded-lg border border-slate-800 bg-slate-900/50 p-2.5">
              <div className="text-slate-500">Workplace</div>
              <div className="mt-0.5 font-medium capitalize text-slate-200">{job.workplaceType}</div>
            </div>
            <div className="rounded-lg border border-slate-800 bg-slate-900/50 p-2.5">
              <div className="text-slate-500">Type</div>
              <div className="mt-0.5 font-medium capitalize text-slate-200">
                {job.employmentType.replace("_", " ")}
              </div>
            </div>
            <div className="rounded-lg border border-slate-800 bg-slate-900/50 p-2.5">
              <div className="text-slate-500">Seniority</div>
              <div className="mt-0.5 font-medium capitalize text-slate-200">{job.seniority}</div>
            </div>
            <div className="rounded-lg border border-slate-800 bg-slate-900/50 p-2.5">
              <div className="text-slate-500">Compensation</div>
              <div className="mt-0.5 font-medium tabular-nums text-emerald-300">
                {formatSalary(job) || job.salaryRaw || "Undisclosed"}
              </div>
            </div>
          </div>

          {/* Skills */}
          {job.skills.length > 0 && (
            <div>
              <div className="mb-1.5 text-xs font-semibold uppercase tracking-wider text-slate-400">
                Extracted Skills & Tags
              </div>
              <div className="flex flex-wrap gap-1.5">
                {job.skills.map((s) => (
                  <span
                    key={s}
                    className="rounded-md border border-slate-700 bg-slate-900 px-2 py-0.5 text-xs text-slate-200"
                  >
                    {s}
                  </span>
                ))}
              </div>
            </div>
          )}

          {/* Description */}
          <div>
            <div className="mb-1.5 text-xs font-semibold uppercase tracking-wider text-slate-400">
              Full Extracted Description
            </div>
            <div className="whitespace-pre-wrap rounded-xl border border-slate-800 bg-slate-950/70 p-4 text-xs leading-relaxed text-slate-300">
              {job.descriptionFull || job.descriptionSnippet || "No extended description returned."}
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-800 p-4">
          {match !== undefined && (
            <span className="rounded-full bg-emerald-500/15 px-2.5 py-1 text-xs font-semibold text-emerald-300">{match}% match with your skills</span>
          )}
          <TrackButtons size="md" tracked={tracked} onSave={() => job && onTrack(job, "saved")} onApplied={() => job && onTrack(job, "applied")} />
          <a
            href={safeHref(job.sourceUrl)}
            target="_blank"
            rel="noopener noreferrer"
            className="flex items-center gap-1.5 rounded-lg border border-slate-700 px-3 py-2 text-xs font-medium text-slate-300 hover:bg-slate-800"
          >
            Source Listing <ExternalLink className="h-3.5 w-3.5" />
          </a>
          <a
            href={safeHref(job.applyUrl)}
            target="_blank"
            rel="noopener noreferrer"
            className="flex items-center gap-1.5 rounded-lg bg-cyan-500 px-4 py-2 text-xs font-semibold text-white hover:bg-cyan-400"
          >
            Apply Directly <ExternalLink className="h-3.5 w-3.5" />
          </a>
        </div>
      </div>
    </div>
  );
}
