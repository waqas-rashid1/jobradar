"use client";

import React, { useCallback, useEffect, useState } from "react";
import { ArrowLeft, Copy, Users } from "lucide-react";
import { api } from "@/lib/work/client";
import {
  APP_STATUSES,
  STATUS_LABELS,
  type ApplicationRecord,
  type DashboardStats,
  type DocumentMeta,
  type DuplicateGroup,
  type PublicUser,
  type TeamMemberSummary,
} from "@/types/work";
import { AddPersonPanel } from "@/components/work/AddPersonPanel";
import { DashboardView } from "@/components/work/DashboardView";
import { PipelineWorkspace } from "@/components/work/PipelineWorkspace";
import { formatDay, formatWhen, ghostButton, inputClass, Notice, Panel, StatusBadge, STATUS_STYLE } from "@/components/work/ui";

interface Overview {
  members: TeamMemberSummary[];
  duplicates: DuplicateGroup[];
  totals: DashboardStats;
}

interface Props {
  actor: PublicUser;
  onOpenApplication: (app: ApplicationRecord) => void;
  /** Bumps when something changed elsewhere (a comment, an edit) so the numbers reload. */
  refreshKey: number;
}

function GoalBar({ percent }: { percent: number }) {
  return (
    <div className="h-1.5 w-24 overflow-hidden rounded-full bg-slate-800" role="progressbar" aria-valuenow={percent} aria-valuemin={0} aria-valuemax={100}>
      <div className={`h-full rounded-full ${percent >= 100 ? "bg-emerald-500" : percent >= 50 ? "bg-cyan-500" : "bg-amber-500"}`} style={{ width: `${percent}%` }} />
    </div>
  );
}

function MemberDetail({ member, actor, onBack, onOpenApplication, refreshKey, onGoalChanged }: {
  member: TeamMemberSummary;
  actor: PublicUser;
  onBack: () => void;
  onOpenApplication: (app: ApplicationRecord) => void;
  refreshKey: number;
  onGoalChanged: () => void;
}) {
  const [stats, setStats] = useState<DashboardStats | null>(null);
  const [apps, setApps] = useState<ApplicationRecord[]>([]);
  const [docs, setDocs] = useState<DocumentMeta[]>([]);
  const [goal, setGoal] = useState(String(member.weeklyGoal));
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);

  useEffect(() => {
    let live = true;
    Promise.all([
      api<{ stats: DashboardStats }>(`/api/dashboard?userId=${member.user.id}`),
      api<{ applications: ApplicationRecord[] }>(`/api/applications?userId=${member.user.id}`),
      api<{ documents: DocumentMeta[] }>(`/api/documents?userId=${member.user.id}`),
    ])
      .then(([d, a, doc]) => live && (setStats(d.stats), setApps(a.applications), setDocs(doc.documents)))
      .catch((err) => live && setError(err instanceof Error ? err.message : "Could not load this person."));
    return () => {
      live = false;
    };
  }, [member.user.id, refreshKey]);

  async function saveGoal() {
    setError(null);
    setSaved(false);
    try {
      await api(`/api/admin/users/${member.user.id}`, { method: "PATCH", json: { weeklyGoal: Number(goal) } });
      setSaved(true);
      onGoalChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not save the goal.");
    }
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-3">
        <button type="button" onClick={onBack} className={ghostButton}>
          <ArrowLeft className="h-3.5 w-3.5" /> Team
        </button>
        <div>
          <h2 className="text-base font-semibold text-slate-50">{member.user.name}</h2>
          <p className="text-xs text-slate-400">
            {member.user.email} • last active {formatWhen(member.lastActivityAt)}
          </p>
        </div>
        <span className="flex-1" />
        <label className="flex items-center gap-2 text-xs text-slate-400">
          Weekly goal
          <input
            type="number"
            min={0}
            max={500}
            value={goal}
            onChange={(e) => {
              setGoal(e.target.value);
              setSaved(false);
            }}
            className={`${inputClass} w-20`}
          />
        </label>
        <button type="button" onClick={saveGoal} className={ghostButton} disabled={goal === String(member.weeklyGoal)}>
          Save goal
        </button>
        {saved && <span className="text-xs text-emerald-300">Saved</span>}
      </div>
      {error && <Notice tone="error">{error}</Notice>}
      {stats && <DashboardView stats={stats} name={member.user.name} />}

      <section>
        <h3 className="mb-2 text-sm font-semibold text-slate-50">
          Their applications <span className="text-xs font-normal text-slate-400">(open one to leave feedback)</span>
        </h3>
        <PipelineWorkspace apps={apps} readOnly={actor.role !== "admin"} onOpen={onOpenApplication} />
      </section>

      <section>
        <h3 className="mb-2 text-sm font-semibold text-slate-50">Documents</h3>
        {docs.length === 0 ? (
          <p className="text-xs text-slate-500">No documents uploaded.</p>
        ) : (
          <ul className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            {docs.map((d) => (
              <li key={d.id} className="flex items-center justify-between gap-2 rounded-xl border border-slate-800 bg-panel px-3 py-2 text-xs">
                <span className="min-w-0 truncate text-slate-200">
                  {d.title} <span className="text-slate-500">• {d.docType}</span>
                </span>
                <a href={`/api/documents/${d.id}`} download className="shrink-0 text-cyan-300 hover:underline">
                  Download
                </a>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}

export function TeamWorkspace({ actor, onOpenApplication, refreshKey }: Props) {
  const [data, setData] = useState<Overview | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [tick, setTick] = useState(0);

  const load = useCallback(async () => {
    try {
      setData(await api<Overview>("/api/team"));
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not load the team.");
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load, refreshKey, tick]);

  if (error) return <Notice tone="error">{error}</Notice>;
  if (!data) return <p className="py-10 text-center text-xs text-slate-500">Loading the team...</p>;

  const selected = data.members.find((m) => m.user.id === selectedId);
  if (selected) {
    return (
      <MemberDetail
        member={selected}
        actor={actor}
        onBack={() => setSelectedId(null)}
        onOpenApplication={onOpenApplication}
        refreshKey={refreshKey + tick}
        onGoalChanged={() => setTick((t) => t + 1)}
      />
    );
  }

  const { members, totals, duplicates } = data;
  return (
    <div className="space-y-4">
      {actor.role === "manager" && <AddPersonPanel actor={actor} onCreated={() => setTick((t) => t + 1)} />}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 xl:grid-cols-8">
        <div className="rounded-2xl border border-slate-800 bg-panel p-4 shadow-sm">
          <div className="flex items-center gap-1.5 text-[11px] font-medium text-slate-400">
            <Users className="h-3 w-3" /> People
          </div>
          <div className="mt-1 text-2xl font-semibold text-slate-50 tabular-nums">{members.length}</div>
        </div>
        <div className="rounded-2xl border border-slate-800 bg-panel p-4 shadow-sm">
          <div className="text-[11px] font-medium text-slate-400">Sent, last 7 days</div>
          <div className="mt-1 text-2xl font-semibold text-slate-50 tabular-nums">{totals.week.applied}</div>
        </div>
        {APP_STATUSES.slice(1, 7).map((s) => (
          <div key={s} className="rounded-2xl border border-slate-800 bg-panel p-4 shadow-sm">
            <div className="flex items-center gap-1.5 text-[11px] font-medium text-slate-400">
              <span className={`h-2 w-2 rounded-full ${STATUS_STYLE[s].dot}`} />
              {STATUS_LABELS[s]}
            </div>
            <div className="mt-1 text-2xl font-semibold text-slate-50 tabular-nums">{totals.byStatus[s]}</div>
          </div>
        ))}
      </div>

      <Panel className="p-0">
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-left text-xs">
            <thead className="border-b border-slate-800 text-[11px] tracking-wider text-slate-400 uppercase">
              <tr>
                <th className="p-3">Person</th>
                <th className="p-3">Tracked</th>
                <th className="p-3">Pipeline</th>
                <th className="p-3">Last 7 days vs goal</th>
                <th className="p-3">Interview rate</th>
                <th className="p-3">Last active</th>
              </tr>
            </thead>
            <tbody>
              {members.map((m) => (
                <tr key={m.user.id} onClick={() => setSelectedId(m.user.id)} className="cursor-pointer border-b border-slate-800/70 hover:bg-panel-hover">
                  <td className="p-3">
                    <div className="font-medium text-slate-50">{m.user.name}</div>
                    <div className="text-[11px] text-slate-500">{m.user.email}</div>
                  </td>
                  <td className="p-3 text-slate-200 tabular-nums">{m.total}</td>
                  <td className="p-3">
                    <div className="flex flex-wrap gap-1">
                      {APP_STATUSES.filter((s) => m.byStatus[s] > 0).map((s) => (
                        <span key={s} className={`rounded-full px-2 py-0.5 text-[10px] font-medium ${STATUS_STYLE[s].badge}`}>
                          {m.byStatus[s]} {STATUS_LABELS[s]}
                        </span>
                      ))}
                      {m.total === 0 && <span className="text-slate-600">-</span>}
                    </div>
                  </td>
                  <td className="p-3">
                    <div className="flex items-center gap-2">
                      <GoalBar percent={m.goalPercent} />
                      <span className="text-slate-300 tabular-nums">
                        {m.appliedThisWeek}/{m.weeklyGoal}
                      </span>
                    </div>
                  </td>
                  <td className="p-3 text-slate-300 tabular-nums">{m.interviewRate !== null ? `${m.interviewRate}%` : "-"}</td>
                  <td className="p-3 text-slate-400">{formatWhen(m.lastActivityAt)}</td>
                </tr>
              ))}
              {members.length === 0 && (
                <tr>
                  <td colSpan={6} className="p-10 text-center text-slate-400">
                    {actor.role === "admin" ? "No BD / User accounts yet. Add people in the Admin tab." : "No one reports to you yet. Ask an admin to assign people to your team."}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </Panel>

      {duplicates.length > 0 && (
        <Panel>
          <h3 className="mb-1 flex items-center gap-1.5 text-sm font-semibold text-slate-50">
            <Copy className="h-4 w-4 text-amber-300" /> Same job, more than one person
          </h3>
          <p className="mb-3 text-xs text-slate-400">These jobs are tracked by several people. Decide who owns each so the company is not applied to twice.</p>
          <ul className="space-y-2">
            {duplicates.map((d) => (
              <li key={d.urlKey} className="rounded-xl border border-slate-800 bg-slate-950 p-3 text-xs">
                <p className="font-medium text-slate-100">
                  {d.title} <span className="text-slate-400">at {d.company}</span>
                </p>
                <div className="mt-1.5 flex flex-wrap gap-2">
                  {d.people.map((p) => (
                    <span key={p.userId} className="inline-flex items-center gap-1.5 text-slate-300">
                      {p.userName} <StatusBadge status={p.status} />
                    </span>
                  ))}
                </div>
              </li>
            ))}
          </ul>
        </Panel>
      )}
      <p className="text-[11px] text-slate-500">Updated {formatDay(new Date().toISOString())}. Click a person to see their dashboard, applications and documents.</p>
    </div>
  );
}
