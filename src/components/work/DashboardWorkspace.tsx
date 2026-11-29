"use client";

import React, { useEffect, useState } from "react";
import { api } from "@/lib/work/client";
import type { DashboardStats, PublicUser } from "@/types/work";
import { DashboardView } from "@/components/work/DashboardView";
import { Notice } from "@/components/work/ui";

/** The signed-in person's own dashboard. `refreshKey` changes whenever their applications do. */
export function DashboardWorkspace({ refreshKey, user }: { refreshKey: number; user: PublicUser }) {
  const [stats, setStats] = useState<DashboardStats | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let live = true;
    api<{ stats: DashboardStats }>("/api/dashboard")
      .then((d) => live && (setStats(d.stats), setError(null)))
      .catch((err) => live && setError(err instanceof Error ? err.message : "Could not load the dashboard."));
    return () => {
      live = false;
    };
  }, [refreshKey]);

  if (error) return <Notice tone="error">{error}</Notice>;
  if (!stats) return <p className="py-10 text-center text-xs text-slate-500">Loading your dashboard...</p>;
  return <DashboardView stats={stats} name={user.name} />;
}
