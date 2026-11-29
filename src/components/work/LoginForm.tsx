"use client";

import React, { useState } from "react";
import { LogIn } from "lucide-react";
import { JobsRadarMark } from "@/components/JobsRadarMark";
import { ThemeToggle } from "@/components/ThemeToggle";
import { api } from "@/lib/work/client";
import { inputClass, Notice, primaryButton } from "@/components/work/ui";
import { safeNext } from "@/lib/work/safe-next";

export function LoginForm({ next }: { next?: string }) {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await api("/api/auth/login", { method: "POST", json: { email, password } });
      window.location.assign(safeNext(next));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not sign in.");
      setBusy(false);
    }
  }

  return (
    <div className="flex min-h-screen items-center justify-center px-4 py-10">
      <div className="absolute top-4 right-4">
        <ThemeToggle />
      </div>
      <div className="w-full max-w-sm">
        <div className="mb-6 flex flex-col items-center text-center">
          <JobsRadarMark className="h-12 w-12 shadow-lg shadow-cyan-500/20" />
          <h1 className="mt-4 text-xl font-semibold tracking-tight text-slate-50">Sign in to JobsRadar</h1>
          <p className="mt-1 text-xs text-slate-400">Find jobs, track every application, and see how the team is doing.</p>
        </div>
        <form onSubmit={submit} className="space-y-4 rounded-2xl border border-slate-800 bg-panel p-6 shadow-lg">
          {error && <Notice tone="error">{error}</Notice>}
          <label className="block">
            <span className="mb-1 block text-[11px] font-medium text-slate-400">Email</span>
            <input
              type="email"
              autoComplete="username"
              required
              autoFocus
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className={inputClass}
              placeholder="you@company.com"
            />
          </label>
          <label className="block">
            <span className="mb-1 block text-[11px] font-medium text-slate-400">Password</span>
            <input
              type="password"
              autoComplete="current-password"
              required
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className={inputClass}
            />
          </label>
          <button type="submit" disabled={busy} className={`${primaryButton} w-full`}>
            <LogIn className="h-3.5 w-3.5" /> {busy ? "Signing in..." : "Sign in"}
          </button>
        </form>
        <p className="mt-4 text-center text-[11px] text-slate-500">
          Accounts are created by your admin. Ask them if you need access or a password reset.
        </p>
      </div>
    </div>
  );
}
