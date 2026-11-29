"use client";

import React, { useState } from "react";
import { api } from "@/lib/work/client";
import type { PublicUser } from "@/types/work";
import { Field, ghostButton, inputClass, Modal, Notice, primaryButton } from "@/components/work/ui";

interface Props {
  user: PublicUser;
  /** When true the person must set a new password before using the app and cannot close this. */
  forced?: boolean;
  onClose: () => void;
  onUser: (user: PublicUser) => void;
}

export function AccountModal({ user, forced = false, onClose, onUser }: Props) {
  const [name, setName] = useState(user.name);
  const [skills, setSkills] = useState(user.skills);
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [confirm, setConfirm] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [ok, setOk] = useState<string | null>(null);

  async function saveProfile(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setOk(null);
    try {
      const res = await api<{ user: PublicUser }>("/api/profile", { method: "PATCH", json: { name, skills } });
      onUser(res.user);
      setOk("Profile saved. Jobs are now scored against your skills.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not save.");
    } finally {
      setBusy(false);
    }
  }

  async function savePassword(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setOk(null);
    if (next !== confirm) return setError("The two new passwords do not match.");
    setBusy(true);
    try {
      await api("/api/auth/password", { method: "POST", json: { current, next } });
      onUser({ ...user, mustChangePassword: false });
      setCurrent("");
      setNext("");
      setConfirm("");
      setOk("Password changed. Other devices were signed out.");
      if (forced) onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not change the password.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal title={forced ? "Choose your own password" : "Your account"} onClose={forced ? undefined : onClose} wide={!forced}>
      <div className="space-y-6">
        {error && <Notice tone="error">{error}</Notice>}
        {ok && <Notice tone="ok">{ok}</Notice>}
        {forced && <Notice tone="info">Your admin gave you a one-time password. Pick a new one (10+ characters) to continue.</Notice>}

        {!forced && (
          <form onSubmit={saveProfile} className="space-y-3">
            <h3 className="text-xs font-semibold text-slate-200">Profile</h3>
            <Field label="Name">
              <input value={name} onChange={(e) => setName(e.target.value)} required minLength={2} maxLength={100} className={inputClass} />
            </Field>
            <Field label="Email">
              <input value={user.email} disabled className={inputClass} />
            </Field>
            <Field label="My skills" hint="Separate with commas. Jobs get a match score from these, and you can sort by My match.">
              <textarea value={skills} onChange={(e) => setSkills(e.target.value)} rows={3} maxLength={2000} placeholder="sql, excel, power bi, stakeholder management, python" className={inputClass} />
            </Field>
            <button type="submit" disabled={busy} className={primaryButton}>
              Save profile
            </button>
          </form>
        )}

        <form onSubmit={savePassword} className="space-y-3">
          {!forced && <h3 className="text-xs font-semibold text-slate-200">Change password</h3>}
          <Field label={forced ? "One-time password" : "Current password"}>
            <input type="password" autoComplete="current-password" required value={current} onChange={(e) => setCurrent(e.target.value)} className={inputClass} />
          </Field>
          <Field label="New password">
            <input type="password" autoComplete="new-password" required minLength={10} value={next} onChange={(e) => setNext(e.target.value)} className={inputClass} />
          </Field>
          <Field label="Repeat new password">
            <input type="password" autoComplete="new-password" required minLength={10} value={confirm} onChange={(e) => setConfirm(e.target.value)} className={inputClass} />
          </Field>
          <div className="flex gap-2">
            <button type="submit" disabled={busy} className={primaryButton}>
              Change password
            </button>
            {!forced && (
              <button type="button" onClick={onClose} className={ghostButton}>
                Close
              </button>
            )}
          </div>
        </form>
      </div>
    </Modal>
  );
}
