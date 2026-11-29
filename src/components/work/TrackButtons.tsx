"use client";

import React from "react";
import { Bookmark, CheckCheck } from "lucide-react";
import type { ApplicationRecord } from "@/types/work";
import { StatusBadge } from "@/components/work/ui";

/**
 * Pipeline actions on a job. Untracked: Save / I applied. Tracked: shows where it stands, and a
 * shortcut to mark a saved job as applied.
 */
export function TrackButtons({
  tracked,
  onSave,
  onApplied,
  size = "sm",
}: {
  tracked: ApplicationRecord | null;
  onSave: () => void;
  onApplied: () => void;
  size?: "sm" | "md";
}) {
  const pad = size === "md" ? "px-3 py-2 text-xs" : "px-2.5 py-1.5 text-[11px]";
  const base = `inline-flex items-center gap-1 rounded-lg border font-semibold transition ${pad}`;
  const stop = (fn: () => void) => (e: React.MouseEvent) => {
    e.stopPropagation();
    fn();
  };

  if (tracked) {
    return (
      <span className="inline-flex items-center gap-1.5" onClick={(e) => e.stopPropagation()}>
        <StatusBadge status={tracked.status} />
        {tracked.status === "saved" && (
          <button type="button" onClick={stop(onApplied)} className={`${base} border-emerald-500/40 bg-emerald-500/10 text-emerald-300 hover:bg-emerald-500/20`}>
            <CheckCheck className="h-3 w-3" /> I applied
          </button>
        )}
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1.5">
      <button type="button" onClick={stop(onSave)} className={`${base} border-slate-700 bg-slate-900 text-slate-200 hover:bg-slate-800`}>
        <Bookmark className="h-3 w-3" /> Save
      </button>
      <button type="button" onClick={stop(onApplied)} className={`${base} border-emerald-500/40 bg-emerald-500/10 text-emerald-300 hover:bg-emerald-500/20`}>
        <CheckCheck className="h-3 w-3" /> I applied
      </button>
    </span>
  );
}
