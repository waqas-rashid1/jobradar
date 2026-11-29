"use client";

import React, { useEffect } from "react";
import { X } from "lucide-react";
import { STATUS_LABELS, type AppStatus } from "@/types/work";

export const STATUS_STYLE: Record<AppStatus, { badge: string; dot: string; bar: string }> = {
  saved: { badge: "bg-slate-800 text-slate-300", dot: "bg-slate-500", bar: "bg-slate-500" },
  applied: { badge: "bg-cyan-500/15 text-cyan-300", dot: "bg-cyan-400", bar: "bg-cyan-500" },
  interview: { badge: "bg-amber-500/15 text-amber-300", dot: "bg-amber-400", bar: "bg-amber-500" },
  offer: { badge: "bg-violet-500/15 text-violet-300", dot: "bg-violet-400", bar: "bg-violet-500" },
  joined: { badge: "bg-emerald-500/15 text-emerald-300", dot: "bg-emerald-400", bar: "bg-emerald-500" },
  rejected: { badge: "bg-rose-500/15 text-rose-300", dot: "bg-rose-400", bar: "bg-rose-500" },
  dropped: { badge: "bg-slate-800 text-slate-400", dot: "bg-slate-600", bar: "bg-slate-600" },
};

export function StatusBadge({ status }: { status: AppStatus }) {
  return (
    <span className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[11px] font-medium ${STATUS_STYLE[status].badge}`}>
      <span className={`h-1.5 w-1.5 rounded-full ${STATUS_STYLE[status].dot}`} />
      {STATUS_LABELS[status]}
    </span>
  );
}

export const inputClass =
  "w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-slate-100 placeholder:text-slate-500 focus:border-cyan-400 focus:outline-none disabled:opacity-60";
export const primaryButton =
  "inline-flex items-center justify-center gap-1.5 rounded-lg bg-cyan-500 px-4 py-2 text-xs font-semibold text-white transition hover:bg-cyan-400 disabled:cursor-not-allowed disabled:opacity-50";
export const ghostButton =
  "inline-flex items-center justify-center gap-1.5 rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-xs font-medium text-slate-200 transition hover:bg-slate-800 disabled:cursor-not-allowed disabled:opacity-50";
export const dangerButton =
  "inline-flex items-center justify-center gap-1.5 rounded-lg border border-rose-500/40 bg-rose-500/10 px-3 py-2 text-xs font-medium text-rose-300 transition hover:bg-rose-500/20 disabled:cursor-not-allowed disabled:opacity-50";

export function Panel({ className = "", children }: { className?: string; children: React.ReactNode }) {
  return <div className={`rounded-2xl border border-slate-800 bg-panel p-5 shadow-sm ${className}`}>{children}</div>;
}

export function Field({ label, hint, children }: { label: string; hint?: string; children: React.ReactNode }) {
  return (
    <label className="block">
      <span className="mb-1 block text-[11px] font-medium text-slate-400">{label}</span>
      {children}
      {hint && <span className="mt-1 block text-[11px] text-slate-500">{hint}</span>}
    </label>
  );
}

export function Notice({ tone, children }: { tone: "error" | "ok" | "info"; children: React.ReactNode }) {
  const style =
    tone === "error"
      ? "border-rose-500/30 bg-rose-500/10 text-rose-300"
      : tone === "ok"
        ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-300"
        : "border-cyan-500/30 bg-cyan-500/10 text-cyan-300";
  return (
    <div role={tone === "error" ? "alert" : "status"} className={`rounded-lg border px-3 py-2 text-xs ${style}`}>
      {children}
    </div>
  );
}

export function Modal({
  title,
  onClose,
  children,
  wide = false,
}: {
  title: string;
  /** Omit to make the dialog impossible to dismiss (used for the forced password change). */
  onClose?: () => void;
  children: React.ReactNode;
  wide?: boolean;
}) {
  useEffect(() => {
    if (!onClose) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-sm" onMouseDown={(e) => e.target === e.currentTarget && onClose?.()}>
      <div role="dialog" aria-modal="true" aria-label={title} className={`max-h-[90vh] w-full overflow-y-auto rounded-2xl border border-slate-800 bg-panel shadow-2xl ${wide ? "max-w-2xl" : "max-w-md"}`}>
        <div className="flex items-center justify-between border-b border-slate-800 px-5 py-3.5">
          <h2 className="text-sm font-semibold text-slate-50">{title}</h2>
          {onClose && (
            <button type="button" onClick={onClose} aria-label="Close" className="rounded-lg p-1 text-slate-400 hover:bg-slate-800 hover:text-slate-50">
              <X className="h-4 w-4" />
            </button>
          )}
        </div>
        <div className="p-5">{children}</div>
      </div>
    </div>
  );
}

export function formatDay(value: string | null | undefined): string {
  if (!value) return "-";
  const d = new Date(value.length === 10 ? `${value}T00:00:00Z` : value);
  if (Number.isNaN(d.getTime())) return value;
  return d.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: value.length === 10 ? "UTC" : undefined });
}

export function formatWhen(value: string | null | undefined): string {
  if (!value) return "never";
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return value;
  const mins = Math.round((Date.now() - d.getTime()) / 60_000);
  if (mins < 1) return "just now";
  if (mins < 60) return `${mins} min ago`;
  if (mins < 60 * 24) return `${Math.round(mins / 60)} h ago`;
  if (mins < 60 * 24 * 14) return `${Math.round(mins / 60 / 24)} d ago`;
  return formatDay(value);
}

export function deadlineTone(days: number): string {
  if (days < 0) return "bg-rose-500/15 text-rose-300";
  if (days <= 3) return "bg-amber-500/15 text-amber-300";
  return "bg-slate-800 text-slate-300";
}

export function deadlineLabel(days: number): string {
  if (days < 0) return `${Math.abs(days)} d overdue`;
  if (days === 0) return "due today";
  return `${days} d left`;
}

export function daysUntil(day: string): number {
  const today = new Date().toISOString().slice(0, 10);
  return Math.round((Date.parse(day) - Date.parse(today)) / 86_400_000);
}
