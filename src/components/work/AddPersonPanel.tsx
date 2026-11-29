"use client";

import React, { useState } from "react";
import { Check, Copy, UserPlus } from "lucide-react";
import { api } from "@/lib/work/client";
import { ROLES, ROLE_LABELS, type PublicUser, type Role } from "@/types/work";
import { Field, ghostButton, inputClass, Notice, Panel, primaryButton } from "@/components/work/ui";

export function Secret({ label, value }: { label: string; value: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <Notice tone="ok">
      <p className="mb-1.5">{label}</p>
      <div className="flex items-center gap-2">
        <code className="rounded-md bg-slate-950 px-2 py-1 font-mono text-sm tracking-wide text-emerald-300 select-all">{value}</code>
        <button
          type="button"
          onClick={() => {
            void navigator.clipboard?.writeText(value);
            setCopied(true);
          }}
          className={ghostButton}
        >
          {copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />} {copied ? "Copied" : "Copy"}
        </button>
      </div>
      <p className="mt-1.5 text-[11px] opacity-80">Shown once. Share it with them privately; they will be asked to choose their own at first sign-in.</p>
    </Notice>
  );
}

interface Props {
  actor: PublicUser;
  /** Active managers, for the admin's "Reports to" choice. Unused for managers. */
  managers?: PublicUser[];
  onCreated: () => void;
}

/**
 * Add a person. Admins pick any role and manager. A manager adds BD / User accounts under themselves only.
 * The server enforces the same rules; this form just hides the choices a manager cannot use.
 */
export function AddPersonPanel({ actor, managers = [], onCreated }: Props) {
  const isAdmin = actor.role === "admin";
  const [email, setEmail] = useState("");
  const [name, setName] = useState("");
  const [role, setRole] = useState<Role>("member");
  const [managerId, setManagerId] = useState("");
  const [goal, setGoal] = useState("10");
  const [creating, setCreating] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [secret, setSecret] = useState<{ label: string; value: string } | null>(null);

  async function create(e: React.FormEvent) {
    e.preventDefault();
    setCreating(true);
    setError(null);
    setSecret(null);
    try {
      const res = await api<{ user: PublicUser; tempPassword: string | null }>("/api/admin/users", {
        method: "POST",
        json: {
          email,
          name,
          role: isAdmin ? role : "member",
          managerId: isAdmin && role === "member" && managerId ? managerId : null,
          weeklyGoal: Number(goal),
        },
      });
      if (res.tempPassword) setSecret({ label: `One-time password for ${res.user.name} (${res.user.email}):`, value: res.tempPassword });
      setEmail("");
      setName("");
      setManagerId("");
      onCreated();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not add that person.");
    } finally {
      setCreating(false);
    }
  }

  return (
    <div className="space-y-4">
      {error && <Notice tone="error">{error}</Notice>}
      {secret && <Secret {...secret} />}
      <Panel>
        <h2 className="mb-3 flex items-center gap-1.5 text-sm font-semibold text-slate-50">
          <UserPlus className="h-4 w-4 text-cyan-300" /> {isAdmin ? "Add a person" : "Add a team member"}
        </h2>
        <form onSubmit={create} className={`grid grid-cols-1 items-end gap-3 sm:grid-cols-2 ${isAdmin ? "lg:grid-cols-6" : "lg:grid-cols-4"}`}>
          <Field label="Name">
            <input required value={name} onChange={(e) => setName(e.target.value)} className={inputClass} maxLength={100} />
          </Field>
          <Field label="Email (their login)">
            <input required type="email" value={email} onChange={(e) => setEmail(e.target.value)} className={inputClass} maxLength={200} />
          </Field>
          {isAdmin && (
            <>
              <Field label="Role">
                <select value={role} onChange={(e) => setRole(e.target.value as Role)} className={inputClass}>
                  {ROLES.map((r) => (
                    <option key={r} value={r}>
                      {ROLE_LABELS[r]}
                    </option>
                  ))}
                </select>
              </Field>
              <Field label="Reports to">
                <select value={managerId} onChange={(e) => setManagerId(e.target.value)} disabled={role !== "member"} className={inputClass}>
                  <option value="">{role === "member" ? "No manager yet" : "Not applicable"}</option>
                  {managers.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.name}
                    </option>
                  ))}
                </select>
              </Field>
            </>
          )}
          <Field label="Weekly goal">
            <input type="number" min={0} max={500} value={goal} onChange={(e) => setGoal(e.target.value)} className={inputClass} />
          </Field>
          <button type="submit" disabled={creating} className={primaryButton}>
            {creating ? "Adding..." : "Add person"}
          </button>
        </form>
        <p className="mt-2 text-[11px] text-slate-500">
          {isAdmin
            ? "A one-time password is generated for them. Nothing is emailed: copy it and send it yourself."
            : `They join your team as a BD / User. A one-time password is generated for them; copy it and send it yourself. Nothing is emailed.`}
        </p>
      </Panel>
    </div>
  );
}
