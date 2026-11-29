"use client";

import React, { useMemo, useState } from "react";
import { CalendarClock, ExternalLink, FileText, LayoutGrid, List, Plus, Search } from "lucide-react";
import { safeHref } from "@/lib/net/safe-url";
import { APP_STATUSES, STATUS_LABELS, type AppStatus, type ApplicationRecord } from "@/types/work";
import { daysUntil, deadlineLabel, deadlineTone, formatDay, ghostButton, inputClass, primaryButton, StatusBadge, STATUS_STYLE } from "@/components/work/ui";

interface Props {
  apps: ApplicationRecord[];
  loading?: boolean;
  /** True when looking at someone else's work: no drag-and-drop, no status changes. */
  readOnly?: boolean;
  showOwner?: boolean;
  onOpen: (app: ApplicationRecord) => void;
  onChangeStatus?: (app: ApplicationRecord, status: AppStatus) => void;
  onAdd?: () => void;
}

function AppCard({ app, readOnly, showOwner, onOpen, onChangeStatus }: { app: ApplicationRecord } & Pick<Props, "readOnly" | "showOwner" | "onOpen" | "onChangeStatus">) {
  const days = app.deadline && app.status === "saved" ? daysUntil(app.deadline) : null;
  return (
    <article
      draggable={!readOnly}
      onDragStart={(e) => e.dataTransfer.setData("text/plain", app.id)}
      onClick={() => onOpen(app)}
      className={`group rounded-xl border border-slate-800 bg-slate-950 p-3 shadow-sm transition hover:border-cyan-500/40 hover:shadow-md ${readOnly ? "cursor-pointer" : "cursor-grab active:cursor-grabbing"}`}
    >
      <div className="flex items-start justify-between gap-2">
        <h4 className="line-clamp-2 text-[13px] leading-snug font-semibold text-slate-50 group-hover:text-cyan-300">{app.title}</h4>
        {app.applyUrl && (
          <a
            href={safeHref(app.applyUrl)}
            target="_blank"
            rel="noopener noreferrer"
            onClick={(e) => e.stopPropagation()}
            aria-label="Open job link"
            className="shrink-0 rounded p-0.5 text-slate-500 hover:text-cyan-300"
          >
            <ExternalLink className="h-3.5 w-3.5" />
          </a>
        )}
      </div>
      <p className="mt-0.5 truncate text-xs text-slate-400">{app.company}{app.location ? ` • ${app.location}` : ""}</p>
      <div className="mt-2 flex flex-wrap items-center gap-1.5 text-[10px]">
        {app.source && <span className="rounded-full bg-slate-900 px-2 py-0.5 text-slate-300">{app.source}</span>}
        {app.appliedOn && <span className="rounded-full bg-slate-900 px-2 py-0.5 text-slate-400">Applied {formatDay(app.appliedOn)}</span>}
        {days !== null && (
          <span className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 ${deadlineTone(days)}`}>
            <CalendarClock className="h-3 w-3" /> {deadlineLabel(days)}
          </span>
        )}
        {app.documentId && (
          <span className="inline-flex items-center gap-1 rounded-full bg-slate-900 px-2 py-0.5 text-slate-300">
            <FileText className="h-3 w-3" /> CV
          </span>
        )}
        {showOwner && <span className="rounded-full bg-violet-500/15 px-2 py-0.5 text-violet-300">{app.userName}</span>}
      </div>
      {!readOnly && onChangeStatus && (
        <select
          aria-label={`Status of ${app.title}`}
          value={app.status}
          onClick={(e) => e.stopPropagation()}
          onChange={(e) => onChangeStatus(app, e.target.value as AppStatus)}
          className="mt-2.5 w-full rounded-md border border-slate-800 bg-slate-900 px-2 py-1 text-[11px] text-slate-300"
        >
          {APP_STATUSES.map((s) => (
            <option key={s} value={s}>
              {STATUS_LABELS[s]}
            </option>
          ))}
        </select>
      )}
    </article>
  );
}

export function PipelineWorkspace({ apps, loading, readOnly, showOwner, onOpen, onChangeStatus, onAdd }: Props) {
  const [view, setView] = useState<"board" | "table">("board");
  const [query, setQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState<AppStatus | "all">("all");
  const [dragOver, setDragOver] = useState<AppStatus | null>(null);

  const shown = useMemo(() => {
    const q = query.trim().toLowerCase();
    return apps.filter(
      (a) =>
        (statusFilter === "all" || a.status === statusFilter) &&
        (!q || `${a.title} ${a.company} ${a.source} ${a.userName}`.toLowerCase().includes(q))
    );
  }, [apps, query, statusFilter]);

  const byStatus = useMemo(() => {
    const map = new Map<AppStatus, ApplicationRecord[]>(APP_STATUSES.map((s) => [s, []]));
    for (const a of shown) map.get(a.status)!.push(a);
    return map;
  }, [shown]);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2 rounded-2xl border border-slate-800 bg-panel p-3">
        <div className="relative min-w-[200px] flex-1">
          <Search className="pointer-events-none absolute top-2.5 left-3 h-4 w-4 text-slate-500" />
          <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search title, company, source..." className={`${inputClass} pl-9`} />
        </div>
        {view === "table" && (
          <select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value as AppStatus | "all")} className={`${inputClass} w-auto`} aria-label="Filter by status">
            <option value="all">All statuses</option>
            {APP_STATUSES.map((s) => (
              <option key={s} value={s}>
                {STATUS_LABELS[s]}
              </option>
            ))}
          </select>
        )}
        <div className="flex rounded-lg border border-slate-700 bg-slate-900 p-0.5">
          {(["board", "table"] as const).map((v) => (
            <button
              key={v}
              type="button"
              onClick={() => setView(v)}
              aria-pressed={view === v}
              className={`flex items-center gap-1 rounded-md px-2.5 py-1 text-xs font-medium ${view === v ? "bg-cyan-500 text-white" : "text-slate-400 hover:text-slate-100"}`}
            >
              {v === "board" ? <LayoutGrid className="h-3.5 w-3.5" /> : <List className="h-3.5 w-3.5" />} {v === "board" ? "Board" : "Table"}
            </button>
          ))}
        </div>
        {onAdd && (
          <button type="button" onClick={onAdd} className={primaryButton}>
            <Plus className="h-3.5 w-3.5" /> Add application
          </button>
        )}
      </div>

      {loading ? (
        <p className="py-10 text-center text-xs text-slate-500">Loading applications...</p>
      ) : apps.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-slate-800 bg-panel p-12 text-center">
          <p className="text-sm font-medium text-slate-200">{readOnly ? "No applications yet." : "You have not tracked any jobs yet."}</p>
          {!readOnly && (
            <p className="mt-1 text-xs text-slate-400">
              Open Jobs, press <span className="font-semibold">Save</span> or <span className="font-semibold">Applied</span> on a job, or add one by hand.
            </p>
          )}
        </div>
      ) : view === "board" ? (
        <div className="grid auto-cols-[minmax(240px,1fr)] grid-flow-col gap-3 overflow-x-auto pb-2">
          {APP_STATUSES.map((status) => {
            const list = byStatus.get(status) ?? [];
            return (
              <section
                key={status}
                aria-label={`${STATUS_LABELS[status]} column`}
                onDragOver={(e) => {
                  if (readOnly) return;
                  e.preventDefault();
                  setDragOver(status);
                }}
                onDragLeave={() => setDragOver((s) => (s === status ? null : s))}
                onDrop={(e) => {
                  setDragOver(null);
                  if (readOnly || !onChangeStatus) return;
                  const app = apps.find((a) => a.id === e.dataTransfer.getData("text/plain"));
                  if (app && app.status !== status) onChangeStatus(app, status);
                }}
                className={`flex min-h-[200px] flex-col rounded-2xl border bg-panel p-2.5 transition ${dragOver === status ? "border-cyan-400" : "border-slate-800"}`}
              >
                <header className="mb-2 flex items-center justify-between px-1">
                  <span className="flex items-center gap-1.5 text-xs font-semibold text-slate-200">
                    <span className={`h-2 w-2 rounded-full ${STATUS_STYLE[status].dot}`} />
                    {STATUS_LABELS[status]}
                  </span>
                  <span className="rounded-full bg-slate-900 px-2 py-0.5 text-[10px] font-medium text-slate-400">{list.length}</span>
                </header>
                <div className="flex flex-1 flex-col gap-2">
                  {list.map((a) => (
                    <AppCard key={a.id} app={a} readOnly={readOnly} showOwner={showOwner} onOpen={onOpen} onChangeStatus={onChangeStatus} />
                  ))}
                  {list.length === 0 && <p className="px-1 py-6 text-center text-[11px] text-slate-600">{readOnly ? "Nothing here" : "Drop a card here"}</p>}
                </div>
              </section>
            );
          })}
        </div>
      ) : (
        <div className="overflow-x-auto rounded-2xl border border-slate-800 bg-panel">
          <table className="w-full border-collapse text-left text-xs">
            <thead className="border-b border-slate-800 text-[11px] tracking-wider text-slate-400 uppercase">
              <tr>
                {showOwner && <th className="p-3">Person</th>}
                <th className="p-3">Role</th>
                <th className="p-3">Company</th>
                <th className="p-3">Source</th>
                <th className="p-3">Applied</th>
                <th className="p-3">Deadline</th>
                <th className="p-3">Status</th>
              </tr>
            </thead>
            <tbody>
              {shown.map((a) => (
                <tr key={a.id} onClick={() => onOpen(a)} className="cursor-pointer border-b border-slate-800/70 hover:bg-panel-hover">
                  {showOwner && <td className="p-3 text-slate-300">{a.userName}</td>}
                  <td className="p-3 font-medium text-slate-100">{a.title}</td>
                  <td className="p-3 text-slate-300">{a.company}</td>
                  <td className="p-3 text-slate-400">{a.source || "-"}</td>
                  <td className="p-3 text-slate-400">{formatDay(a.appliedOn)}</td>
                  <td className="p-3 text-slate-400">{formatDay(a.deadline)}</td>
                  <td className="p-3">
                    <StatusBadge status={a.status} />
                  </td>
                </tr>
              ))}
              {shown.length === 0 && (
                <tr>
                  <td colSpan={showOwner ? 7 : 6} className="p-8 text-center text-slate-500">
                    No applications match.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      )}
      {!loading && apps.length > 0 && view === "board" && shown.length === 0 && (
        <button type="button" onClick={() => setQuery("")} className={ghostButton}>
          Clear search
        </button>
      )}
    </div>
  );
}
