"use client";

import { useCallback, useEffect, useState } from "react";
import { KeyRound, Trash2 } from "lucide-react";
import { api } from "@/lib/work/client";
import { ROLES, ROLE_LABELS, type PublicUser } from "@/types/work";
import { AddPersonPanel, Secret } from "@/components/work/AddPersonPanel";
import { dangerButton, formatWhen, ghostButton, Notice, Panel } from "@/components/work/ui";

interface Props {
  actor: PublicUser;
}

export function AdminWorkspace({ actor }: Props) {
  const [users, setUsers] = useState<PublicUser[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [secret, setSecret] = useState<{ label: string; value: string } | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      setUsers((await api<{ users: PublicUser[] }>("/api/admin/users")).users);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not load people.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const managers = users.filter((u) => u.role === "manager" && u.active);
  const nameOf = (id: string | null) => users.find((u) => u.id === id)?.name ?? "";

  async function patch(user: PublicUser, body: Record<string, unknown>, after?: (r: { tempPassword: string | null }) => void) {
    setBusyId(user.id);
    setError(null);
    try {
      const res = await api<{ user: PublicUser; tempPassword: string | null }>(`/api/admin/users/${user.id}`, { method: "PATCH", json: body });
      after?.(res);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not save that change.");
    } finally {
      setBusyId(null);
    }
  }

  async function remove(user: PublicUser) {
    if (!window.confirm(`Delete ${user.name} for good? Their applications, comments and documents are deleted too. Deactivating keeps the data instead.`)) return;
    setBusyId(user.id);
    setError(null);
    try {
      await api(`/api/admin/users/${user.id}`, { method: "DELETE" });
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not delete that person.");
    } finally {
      setBusyId(null);
    }
  }

  return (
    <div className="space-y-4">
      {error && <Notice tone="error">{error}</Notice>}
      {secret && <Secret {...secret} />}

      <AddPersonPanel actor={actor} managers={managers} onCreated={load} />

      <Panel className="p-0">
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-left text-xs">
            <thead className="border-b border-slate-800 text-[11px] tracking-wider text-slate-400 uppercase">
              <tr>
                <th className="p-3">Person</th>
                <th className="p-3">Role</th>
                <th className="p-3">Reports to</th>
                <th className="p-3">Weekly goal</th>
                <th className="p-3">Last sign-in</th>
                <th className="p-3">Status</th>
                <th className="p-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody>
              {loading && (
                <tr>
                  <td colSpan={7} className="p-8 text-center text-slate-500">
                    Loading...
                  </td>
                </tr>
              )}
              {users.map((u) => {
                const self = u.id === actor.id;
                const busy = busyId === u.id;
                return (
                  <tr key={u.id} className={`border-b border-slate-800/70 ${u.active ? "" : "opacity-60"}`}>
                    <td className="p-3">
                      <div className="font-medium text-slate-50">
                        {u.name} {self && <span className="text-[10px] text-slate-500">(you)</span>}
                      </div>
                      <div className="text-[11px] text-slate-500">{u.email}</div>
                    </td>
                    <td className="p-3">
                      <select
                        aria-label={`Role of ${u.name}`}
                        value={u.role}
                        disabled={self || busy}
                        onChange={(e) => patch(u, { role: e.target.value })}
                        className="rounded-md border border-slate-700 bg-slate-950 px-2 py-1 text-xs text-slate-200"
                      >
                        {ROLES.map((r) => (
                          <option key={r} value={r}>
                            {ROLE_LABELS[r]}
                          </option>
                        ))}
                      </select>
                    </td>
                    <td className="p-3">
                      {u.role === "member" ? (
                        <select
                          aria-label={`Manager of ${u.name}`}
                          value={u.managerId ?? ""}
                          disabled={busy}
                          onChange={(e) => patch(u, { managerId: e.target.value || null })}
                          className="rounded-md border border-slate-700 bg-slate-950 px-2 py-1 text-xs text-slate-200"
                        >
                          <option value="">No manager</option>
                          {managers.map((m) => (
                            <option key={m.id} value={m.id}>
                              {m.name}
                            </option>
                          ))}
                        </select>
                      ) : (
                        <span className="text-slate-600">{u.managerId ? nameOf(u.managerId) : "-"}</span>
                      )}
                    </td>
                    <td className="p-3">
                      <input
                        aria-label={`Weekly goal of ${u.name}`}
                        type="number"
                        min={0}
                        max={500}
                        defaultValue={u.weeklyGoal}
                        key={`${u.id}-${u.weeklyGoal}`}
                        disabled={busy}
                        onBlur={(e) => {
                          const v = Number(e.target.value);
                          if (v !== u.weeklyGoal && Number.isInteger(v)) void patch(u, { weeklyGoal: v });
                        }}
                        className="w-16 rounded-md border border-slate-700 bg-slate-950 px-2 py-1 text-xs text-slate-200"
                      />
                    </td>
                    <td className="p-3 text-slate-400">{formatWhen(u.lastLoginAt)}</td>
                    <td className="p-3">
                      <span className={`rounded-full px-2 py-0.5 text-[10px] font-medium ${u.active ? "bg-emerald-500/15 text-emerald-300" : "bg-slate-800 text-slate-400"}`}>
                        {u.active ? "Active" : "Deactivated"}
                      </span>
                    </td>
                    <td className="p-3">
                      <div className="flex flex-wrap justify-end gap-1.5">
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() =>
                            patch(u, { password: "" }, (r) => r.tempPassword && setSecret({ label: `New one-time password for ${u.name} (${u.email}):`, value: r.tempPassword }))
                          }
                          className={ghostButton}
                          title="Sets a new one-time password and signs them out"
                        >
                          <KeyRound className="h-3.5 w-3.5" /> Reset password
                        </button>
                        {!self && (
                          <button type="button" disabled={busy} onClick={() => patch(u, { active: !u.active })} className={ghostButton}>
                            {u.active ? "Deactivate" : "Reactivate"}
                          </button>
                        )}
                        {!self && (
                          <button type="button" disabled={busy} onClick={() => remove(u)} className={dangerButton} aria-label={`Delete ${u.name}`}>
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </Panel>
    </div>
  );
}
