"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { normalizeUrlKey } from "@/lib/work/url-key";
import type { AppStatus, ApplicationRecord } from "@/types/work";

/** JSON fetch for the work APIs. Throws an Error whose message is safe to show the person. */
export async function api<T>(path: string, init: RequestInit & { json?: unknown } = {}): Promise<T> {
  const { json, headers, ...rest } = init;
  const res = await fetch(path, {
    ...rest,
    headers: { ...(json !== undefined ? { "Content-Type": "application/json" } : {}), ...headers },
    body: json !== undefined ? JSON.stringify(json) : rest.body,
    credentials: "same-origin",
  });
  if (res.status === 401 && !path.startsWith("/api/auth/")) {
    window.location.href = `/login?next=${encodeURIComponent(window.location.pathname)}`;
    throw new Error("Please sign in again.");
  }
  let data: unknown = null;
  try {
    data = await res.json();
  } catch {
    /* non-JSON body */
  }
  if (!res.ok) {
    const message = (data as { error?: string } | null)?.error;
    throw new Error(message || `Request failed (HTTP ${res.status})`);
  }
  return data as T;
}

export interface TrackJobInput {
  title: string;
  company: string;
  location?: string;
  source?: string;
  sourceUrl?: string;
  applyUrl?: string;
  jobId?: string;
  status?: AppStatus;
}

export interface TrackResult {
  application: ApplicationRecord;
  created: boolean;
  othersCount: number;
  others: { userId: string; userName: string; status: AppStatus }[];
}

/** The signed-in person's own applications, plus quick lookups used by the job cards. */
export function useMyApplications() {
  const [apps, setApps] = useState<ApplicationRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const reload = useCallback(async () => {
    try {
      const data = await api<{ applications: ApplicationRecord[] }>("/api/applications");
      setApps(data.applications);
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not load your applications.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void reload();
  }, [reload]);

  const byKey = useMemo(() => {
    const map = new Map<string, ApplicationRecord>();
    for (const a of apps) if (a.urlKey) map.set(a.urlKey, a);
    return map;
  }, [apps]);

  const upsertLocal = useCallback((app: ApplicationRecord) => {
    setApps((prev) => (prev.some((a) => a.id === app.id) ? prev.map((a) => (a.id === app.id ? app : a)) : [app, ...prev]));
  }, []);

  const track = useCallback(
    async (input: TrackJobInput): Promise<TrackResult> => {
      const result = await api<TrackResult>("/api/applications", { method: "POST", json: input });
      upsertLocal(result.application);
      return result;
    },
    [upsertLocal]
  );

  const update = useCallback(
    async (id: string, patch: Record<string, unknown>) => {
      const { application } = await api<{ application: ApplicationRecord }>(`/api/applications/${id}`, { method: "PATCH", json: patch });
      upsertLocal(application);
      return application;
    },
    [upsertLocal]
  );

  const remove = useCallback(async (id: string) => {
    await api(`/api/applications/${id}`, { method: "DELETE" });
    setApps((prev) => prev.filter((a) => a.id !== id));
  }, []);

  /** The application for a job link, if the person already tracks it. */
  const find = useCallback(
    (applyUrl: string | undefined, sourceUrl?: string) => byKey.get(normalizeUrlKey(applyUrl) || normalizeUrlKey(sourceUrl)) ?? null,
    [byKey]
  );

  return { apps, loading, error, reload, track, update, remove, find, upsertLocal };
}
