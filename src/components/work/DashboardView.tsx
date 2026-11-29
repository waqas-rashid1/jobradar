"use client";

import React from "react";
import { AlarmClock, CalendarClock, Target, TrendingUp } from "lucide-react";
import { APP_STATUSES, STATUS_LABELS, type DashboardStats } from "@/types/work";
import { deadlineLabel, deadlineTone, formatDay, Panel, STATUS_STYLE } from "@/components/work/ui";

const STATUS_HEX: Record<string, string> = {
  saved: "#71717a",
  applied: "#6366f1",
  interview: "#f59e0b",
  offer: "#a855f7",
  joined: "#10b981",
  rejected: "#f43f5e",
  dropped: "#52525b",
};

function Kpi({ label, value, status }: { label: string; value: number | string; status?: (typeof APP_STATUSES)[number] }) {
  return (
    <div className="rounded-2xl border border-slate-800 bg-panel p-4 shadow-sm">
      <div className="flex items-center gap-1.5 text-[11px] font-medium text-slate-400">
        {status && <span className={`h-2 w-2 rounded-full ${STATUS_STYLE[status].dot}`} />}
        {label}
      </div>
      <div className="mt-1 text-2xl font-semibold tracking-tight text-slate-50 tabular-nums">{value}</div>
    </div>
  );
}

function Donut({ stats }: { stats: DashboardStats }) {
  const total = stats.total;
  let acc = 0;
  const stops = APP_STATUSES.filter((s) => stats.byStatus[s] > 0).map((s) => {
    const from = (acc / total) * 100;
    acc += stats.byStatus[s];
    return `${STATUS_HEX[s]} ${from}% ${(acc / total) * 100}%`;
  });
  return (
    <div className="flex items-center gap-5">
      <div
        role="img"
        aria-label="Applications by status"
        className="relative h-32 w-32 shrink-0 rounded-full"
        style={{ background: total > 0 ? `conic-gradient(${stops.join(", ")})` : "var(--n-800)" }}
      >
        <div className="absolute inset-4 flex flex-col items-center justify-center rounded-full bg-panel">
          <span className="text-xl font-semibold text-slate-50 tabular-nums">{total}</span>
          <span className="text-[10px] text-slate-400">total</span>
        </div>
      </div>
      <ul className="grid flex-1 grid-cols-2 gap-x-4 gap-y-1.5 text-xs">
        {APP_STATUSES.map((s) => (
          <li key={s} className="flex items-center justify-between gap-2 text-slate-300">
            <span className="flex items-center gap-1.5">
              <span className={`h-2 w-2 rounded-full ${STATUS_STYLE[s].dot}`} />
              {STATUS_LABELS[s]}
            </span>
            <span className="tabular-nums text-slate-400">{stats.byStatus[s]}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

function Bars({ data, labelEvery = 1 }: { data: { label: string; count: number }[]; labelEvery?: number }) {
  const max = Math.max(1, ...data.map((d) => d.count));
  return (
    <div className="flex h-36 items-end gap-1.5" role="img" aria-label="Applications over time">
      {data.map((d, i) => (
        <div key={`${d.label}-${i}`} className="group flex h-full min-w-0 flex-1 flex-col items-center justify-end gap-1">
          <span className="text-[10px] text-slate-400 tabular-nums opacity-0 transition group-hover:opacity-100">{d.count}</span>
          <div
            className="w-full rounded-t-md bg-cyan-500/80 transition group-hover:bg-cyan-400"
            style={{ height: `${Math.max(d.count > 0 ? 6 : 2, (d.count / max) * 100)}%`, opacity: d.count === 0 ? 0.25 : 1 }}
            title={`${d.label}: ${d.count}`}
          />
          <span className="h-3 text-[9px] text-slate-500">{i % labelEvery === 0 ? d.label : ""}</span>
        </div>
      ))}
    </div>
  );
}

export function DashboardView({ stats, name }: { stats: DashboardStats; name?: string }) {
  const { insights, week } = stats;
  const funnelMax = Math.max(1, stats.funnel[0].count);
  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 xl:grid-cols-8">
        <Kpi label="Total tracked" value={stats.total} />
        {APP_STATUSES.map((s) => (
          <Kpi key={s} label={STATUS_LABELS[s]} value={stats.byStatus[s]} status={s} />
        ))}
      </div>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        <Panel>
          <h3 className="mb-3 flex items-center gap-1.5 text-xs font-semibold text-slate-200">
            <Target className="h-3.5 w-3.5 text-cyan-300" /> Weekly goal{name ? ` • ${name}` : ""}
          </h3>
          <div className="flex items-end justify-between">
            <div>
              <span className="text-3xl font-semibold text-slate-50 tabular-nums">{week.applied}</span>
              <span className="text-sm text-slate-400"> / {week.goal} applications</span>
            </div>
            <span className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${week.percent >= 100 ? "bg-emerald-500/15 text-emerald-300" : "bg-slate-800 text-slate-300"}`}>{week.percent}%</span>
          </div>
          <div className="mt-3 h-2 overflow-hidden rounded-full bg-slate-800" role="progressbar" aria-valuenow={week.percent} aria-valuemin={0} aria-valuemax={100}>
            <div className={`h-full rounded-full ${week.percent >= 100 ? "bg-emerald-500" : "bg-cyan-500"}`} style={{ width: `${week.percent}%` }} />
          </div>
          <p className="mt-2 text-[11px] text-slate-500">Counts applications sent in the last 7 days.</p>
        </Panel>

        <Panel className="lg:col-span-2">
          <h3 className="mb-3 text-xs font-semibold text-slate-200">Status breakdown</h3>
          <Donut stats={stats} />
        </Panel>
      </div>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        <Panel>
          <h3 className="mb-3 flex items-center gap-1.5 text-xs font-semibold text-slate-200">
            <TrendingUp className="h-3.5 w-3.5 text-cyan-300" /> Funnel
          </h3>
          <ul className="space-y-3">
            {stats.funnel.map((f) => (
              <li key={f.label}>
                <div className="mb-1 flex items-center justify-between text-xs">
                  <span className="text-slate-300">{f.label}</span>
                  <span className="text-slate-400 tabular-nums">
                    {f.count}
                    {f.rateFromPrevious !== null && <span className="ml-1.5 text-slate-500">({f.rateFromPrevious}%)</span>}
                  </span>
                </div>
                <div className="h-2 overflow-hidden rounded-full bg-slate-800">
                  <div className="h-full rounded-full bg-cyan-500" style={{ width: `${(f.count / funnelMax) * 100}%` }} />
                </div>
              </li>
            ))}
          </ul>
        </Panel>

        <Panel className="lg:col-span-2">
          <h3 className="mb-3 text-xs font-semibold text-slate-200">Applications sent, last 12 months</h3>
          <Bars data={stats.monthly} />
          <h3 className="mt-5 mb-3 text-xs font-semibold text-slate-200">Last 14 days</h3>
          <Bars data={stats.daily.map((d) => ({ label: d.date.slice(8), count: d.count }))} labelEvery={2} />
        </Panel>
      </div>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        <Panel>
          <h3 className="mb-3 text-xs font-semibold text-slate-200">Insights</h3>
          <dl className="space-y-2.5 text-xs">
            {[
              ["Most active month", insights.mostActiveMonth ?? "Not enough data yet"],
              ["Average time to first reply", insights.avgDaysToFirstReply !== null ? `${insights.avgDaysToFirstReply} days` : "No replies recorded yet"],
              ["Interview rate", insights.interviewRate !== null ? `${insights.interviewRate}% of applications` : "-"],
              ["Offer rate", insights.offerRate !== null ? `${insights.offerRate}% of applications` : "-"],
              [
                "Best source",
                insights.bestSource
                  ? `${insights.bestSource.source} (${insights.bestSource.interviewRate}% interviews from ${insights.bestSource.applications})`
                  : "Needs 3+ applications from one source",
              ],
            ].map(([k, v]) => (
              <div key={k} className="flex items-start justify-between gap-3">
                <dt className="text-slate-400">{k}</dt>
                <dd className="text-right font-medium text-slate-100">{v}</dd>
              </div>
            ))}
          </dl>
        </Panel>

        <Panel>
          <h3 className="mb-3 flex items-center gap-1.5 text-xs font-semibold text-slate-200">
            <CalendarClock className="h-3.5 w-3.5 text-amber-300" /> Deadlines to catch
          </h3>
          {stats.upcomingDeadlines.length === 0 ? (
            <p className="text-xs text-slate-500">No saved jobs with a deadline in the next 14 days.</p>
          ) : (
            <ul className="space-y-2">
              {stats.upcomingDeadlines.map((d) => (
                <li key={d.id} className="flex items-center justify-between gap-2 text-xs">
                  <span className="min-w-0">
                    <span className="block truncate font-medium text-slate-100">{d.title}</span>
                    <span className="block truncate text-slate-400">{d.company} • {formatDay(d.deadline)}</span>
                  </span>
                  <span className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-medium ${deadlineTone(d.daysLeft)}`}>{deadlineLabel(d.daysLeft)}</span>
                </li>
              ))}
            </ul>
          )}
        </Panel>

        <Panel>
          <h3 className="mb-3 flex items-center gap-1.5 text-xs font-semibold text-slate-200">
            <AlarmClock className="h-3.5 w-3.5 text-rose-300" /> Needs a follow-up
          </h3>
          {stats.stale.length === 0 ? (
            <p className="text-xs text-slate-500">Nothing has been waiting more than 14 days.</p>
          ) : (
            <ul className="space-y-2">
              {stats.stale.map((s) => (
                <li key={s.id} className="flex items-center justify-between gap-2 text-xs">
                  <span className="min-w-0">
                    <span className="block truncate font-medium text-slate-100">{s.title}</span>
                    <span className="block truncate text-slate-400">{s.company}</span>
                  </span>
                  <span className="shrink-0 rounded-full bg-amber-500/15 px-2 py-0.5 text-[10px] font-medium text-amber-300">{s.daysSinceUpdate} d quiet</span>
                </li>
              ))}
            </ul>
          )}
        </Panel>
      </div>
    </div>
  );
}
