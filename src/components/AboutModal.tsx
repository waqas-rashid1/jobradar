"use client";

import React, { useEffect, useMemo, useState } from "react";
import { ExternalLink } from "lucide-react";
import { api } from "@/lib/work/client";
import { CONNECTOR_GROUPS, connectorGroup, type ConnectorGroup } from "@/lib/connectors/status";
import type { ConnectorStatusInfo, JobListing } from "@/types";
import type { ScrapeRunInfo } from "@/types/work";
import { formatWhen, Modal, Notice } from "@/components/work/ui";

interface ConnectorsResponse {
  connectors: ConnectorStatusInfo[];
  keyedSources: string[];
  configuredKeyedSources: string[];
  livePulseSources: string[];
  lastRun: ScrapeRunInfo | null;
  environment: string;
}

const GROUP_STYLE: Record<ConnectorGroup, string> = {
  live: "bg-emerald-500/15 text-emerald-300",
  best_effort: "bg-amber-500/15 text-amber-300",
  browser: "bg-violet-500/15 text-violet-300",
  needs_key: "bg-slate-700/60 text-slate-300",
};
const GROUP_BADGE: Record<ConnectorGroup, string> = {
  live: "Live",
  best_effort: "Best effort",
  browser: "Browser",
  needs_key: "Needs key",
};

/** Every platform attached to JobsRadar and how many of the jobs on screen came from each. */
export function AboutModal({ jobs, onClose }: { jobs: JobListing[]; onClose: () => void }) {
  const [data, setData] = useState<ConnectorsResponse | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let live = true;
    api<ConnectorsResponse>("/api/connectors")
      .then((d) => live && setData(d))
      .catch((e) => live && setError(e instanceof Error ? e.message : "Could not load the platform list."));
    return () => {
      live = false;
    };
  }, []);

  const counts = useMemo(() => {
    const m = new Map<string, number>();
    for (const j of jobs) m.set(j.source, (m.get(j.source) ?? 0) + 1);
    return m;
  }, [jobs]);

  const grouped = useMemo(() => {
    const out = new Map<ConnectorGroup, ConnectorStatusInfo[]>();
    if (!data) return out;
    for (const c of data.connectors) {
      const g = connectorGroup(c, data);
      out.set(g, [...(out.get(g) ?? []), c]);
    }
    for (const list of out.values()) list.sort((a, b) => (counts.get(b.id) ?? 0) - (counts.get(a.id) ?? 0) || a.name.localeCompare(b.name));
    return out;
  }, [data, counts]);

  const platformsWithJobs = data ? data.connectors.filter((c) => (counts.get(c.id) ?? 0) > 0).length : 0;

  return (
    <Modal title="About JobsRadar: where jobs come from" onClose={onClose} wide>
      <div className="space-y-5">
        <p className="text-xs leading-relaxed text-slate-300">
          JobsRadar gathers public job listings from the platforms below, keeps the ones a Pakistan-based candidate can apply to, and lets your team
          track every application. The list is built from the connector catalog, so a platform appears here as soon as it is added.
        </p>

        {error && <Notice tone="error">{error}</Notice>}
        {!data && !error && <p className="py-6 text-center text-xs text-slate-500">Loading platforms...</p>}

        {data && (
          <>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
              {[
                ["Platforms attached", String(data.connectors.length)],
                ["Sending jobs now", String(platformsWithJobs)],
                ["Jobs on screen", String(jobs.length)],
                ["Need setup", String((grouped.get("browser")?.length ?? 0) + (grouped.get("needs_key")?.length ?? 0))],
              ].map(([label, value]) => (
                <div key={label} className="rounded-xl border border-slate-800 bg-slate-950/40 px-3 py-2.5">
                  <div className="text-[11px] text-slate-400">{label}</div>
                  <div className="text-lg font-semibold text-slate-50 tabular-nums">{value}</div>
                </div>
              ))}
            </div>

            {CONNECTOR_GROUPS.map((g) => {
              const list = grouped.get(g.id) ?? [];
              if (list.length === 0) return null;
              return (
                <section key={g.id}>
                  <div className="mb-2 flex flex-wrap items-baseline gap-x-2">
                    <h3 className="text-xs font-semibold text-slate-100">
                      {g.title} <span className="font-normal text-slate-500">({list.length})</span>
                    </h3>
                    <p className="text-[11px] text-slate-500">{g.blurb}</p>
                  </div>
                  <ul className="divide-y divide-slate-800/70 rounded-xl border border-slate-800">
                    {list.map((c) => {
                      const n = counts.get(c.id) ?? 0;
                      return (
                        <li key={c.id} className="flex items-start justify-between gap-3 px-3 py-2.5">
                          <div className="min-w-0">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <a href={c.url} target="_blank" rel="noopener noreferrer" className="flex items-center gap-1 text-xs font-medium text-slate-50 hover:text-cyan-300">
                                {c.name} <ExternalLink className="h-3 w-3 opacity-60" />
                              </a>
                              <span className={`rounded-full px-1.5 py-0.5 text-[10px] font-semibold ${GROUP_STYLE[g.id]}`}>{GROUP_BADGE[g.id]}</span>
                              {data.livePulseSources.includes(c.id) && <span className="rounded-full bg-cyan-500/15 px-1.5 py-0.5 text-[10px] font-semibold text-cyan-300">Live Pulse</span>}
                            </div>
                            <p className="mt-0.5 text-[11px] leading-snug text-slate-400">{c.notes}</p>
                          </div>
                          <div className="shrink-0 text-right">
                            <div className={`text-sm font-semibold tabular-nums ${n > 0 ? "text-slate-50" : "text-slate-600"}`}>{n}</div>
                            <div className="text-[10px] text-slate-500">on screen</div>
                          </div>
                        </li>
                      );
                    })}
                  </ul>
                </section>
              );
            })}

            <section className="rounded-xl border border-slate-800 bg-slate-950/40 px-3 py-2.5">
              <h3 className="text-xs font-semibold text-slate-100">Background collection</h3>
              <p className="mt-1 text-[11px] leading-relaxed text-slate-400">
                {data.lastRun?.finishedAt ? (
                  data.lastRun.status === "ok" ? (
                    <>
                      The server last collected jobs <span className="text-slate-200">{formatWhen(data.lastRun.finishedAt)}</span>: {data.lastRun.found} found,{" "}
                      <span className="text-slate-200">{data.lastRun.added} new</span>, {data.lastRun.sourcesOk} of {data.lastRun.sourcesTotal} platforms answered (
                      {data.lastRun.trigger === "cron" ? "scheduled run" : "started by a visit"}).
                    </>
                  ) : (
                    <>The last server run ({formatWhen(data.lastRun.finishedAt)}) failed: {data.lastRun.error || "unknown error"}. The next visit will try again.</>
                  )
                ) : (
                  "The server has not collected jobs on its own yet."
                )}{" "}
                It runs once a day on a schedule, and again whenever someone opens JobsRadar and the shared list is more than 15 minutes old. Those jobs are saved for everyone.
              </p>
            </section>

            <p className="text-[11px] text-slate-500">
              "On screen" counts the jobs currently loaded in your list. The Live Pulse tag marks platforms the live stream checks while this page is open.
            </p>
          </>
        )}
      </div>
    </Modal>
  );
}
