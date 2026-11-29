"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Activity,
  Briefcase,
  CheckCircle2,
  Cpu,
  Download,
  ExternalLink,
  LayoutGrid,
  Link2,
  List,
  Pause,
  Play,
  Radar,
  RefreshCw,
  Search,
  ShieldAlert,
  Sparkles,
  Terminal,
  KanbanSquare,
  LayoutDashboard,
  FileText,
  Users,
  ShieldCheck,
  Info,
} from "lucide-react";
import type {
  AnnotationLead,
  JobFilterState,
  JobListing,
  LLMRuntimeConfig,
  PlatformId,
  ScrapeRunResult,
} from "@/types";
import { DEFAULT_JOB_FILTERS, filterAndSortJobs, jobsToCsv } from "@/lib/filters";
import { deduplicateJobs } from "@/lib/dedup";
import { CLIP_ACK, CLIP_READY } from "@/lib/bookmarklet";
import { parseClipMessage } from "@/lib/clip-receiver";
import { formatSalary } from "@/lib/format";
import { formatLiveAge, formatPostedAge } from "@/lib/freshness";
import { postLlm } from "@/lib/llm/client";
import { safeHref } from "@/lib/net/safe-url";
import {
  isBrowserStorageAvailable,
  loadJobsFromBrowser,
  loadLeadsFromBrowser,
  loadSavedLLMConfig,
  saveJobsToBrowser,
  saveLeadsToBrowser,
  saveLLMConfig,
} from "@/lib/storage/browser-db";
import { mergeLeads } from "@/lib/leads/merge";
import { JobsRadarMark } from "@/components/JobsRadarMark";
import { FilterSidebar } from "@/components/FilterSidebar";
import { JobInspectorDrawer } from "@/components/JobInspectorDrawer";
import { LeadsWorkspace } from "@/components/LeadsWorkspace";
import { SettingsAndBridgeModal } from "@/components/SettingsAndBridgeModal";
import { ThemeToggle } from "@/components/ThemeToggle";
import { AboutModal } from "@/components/AboutModal";
import { AccountModal } from "@/components/work/AccountModal";
import { AddApplicationModal } from "@/components/work/AddApplicationModal";
import { AdminWorkspace } from "@/components/work/AdminWorkspace";
import { ApplicationDrawer } from "@/components/work/ApplicationDrawer";
import { DashboardWorkspace } from "@/components/work/DashboardWorkspace";
import { DocumentsWorkspace } from "@/components/work/DocumentsWorkspace";
import { PipelineWorkspace } from "@/components/work/PipelineWorkspace";
import { TeamWorkspace } from "@/components/work/TeamWorkspace";
import { TrackButtons } from "@/components/work/TrackButtons";
import { api, useMyApplications } from "@/lib/work/client";
import type { ScrapeRunInfo } from "@/types/work";
import { parseSkills, scoreJob } from "@/lib/work/match";
import { ROLE_LABELS, type AppStatus, type ApplicationRecord, type PublicUser } from "@/types/work";

const DEFAULT_SCRAPE_PLATFORMS: PlatformId[] = [
  "greenhouse",
  "lever",
  "ashby",
  "himalayas",
  "remoteok",
  "arbeitnow",
  "jobicy",
  "dice",
  "flexa",
  "diversityjobs",
  "linkedin",
  "wellfound",
  "weworkremotely",
  "powertofly",
  "aquent",
  "workingnomads",
  "remotefirstjobs",
  "jobspresso",
  "nodesk",
  "larajobs",
  "hn_hiring",
];

// These boards reject server requests, so they only work through a real local browser.
const TIER2_PLAYWRIGHT_PLATFORMS: PlatformId[] = [
  "hiring_cafe",
  "simplyhired",
  "aapc",
  "workforgood",
  "indeed",
  "ziprecruiter",
  "glassdoor",
  "monster",
  "careerbuilder",
  "jobright",
  "idealist",
  "theladders",
];

/** Keeps memory and IndexedDB bounded during long live-stream sessions. */
const MAX_JOBS_IN_MEMORY = 1500;
const MAX_LEADS_IN_MEMORY = 600;

function newestFirst(a: JobListing, b: JobListing): number {
  return (
    Date.parse(b.publishedAt || b.firstSeenAt) - Date.parse(a.publishedAt || a.firstSeenAt)
  );
}

function downloadTextFile(filename: string, content: string, mime: string) {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

type WorkTab = "jobs" | "pipeline" | "dashboard" | "documents" | "leads" | "team" | "admin";

export function GlobalPulseApp({ user: initialUser }: { user: PublicUser }) {
  const [user, setUser] = useState<PublicUser>(initialUser);
  const [activeTab, setActiveTab] = useState<WorkTab>("jobs");
  const work = useMyApplications();
  const [appsVersion, setAppsVersion] = useState(0);
  const [accountOpen, setAccountOpen] = useState(false);
  const [aboutOpen, setAboutOpen] = useState(false);
  const [addOpen, setAddOpen] = useState(false);
  const [drawerAppId, setDrawerAppId] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [jobs, setJobs] = useState<JobListing[]>([]);
  const jobsRef = useRef<JobListing[]>([]);
  useEffect(() => {
    jobsRef.current = jobs;
  }, [jobs]);
  const [leads, setLeads] = useState<AnnotationLead[]>([]);
  const [filters, setFilters] = useState<JobFilterState>({
    ...DEFAULT_JOB_FILTERS,
    onlyPakistanFriendly: true,
    workplaceTypes: ["remote"],
  });
  const [scrapeQuery, setScrapeQuery] = useState("");
  // The query that was actually submitted. Empty means every role. The live stream follows this.
  const [activeQuery, setActiveQuery] = useState("");
  const [customUrlsInput, setCustomUrlsInput] = useState("");
  const [naturalPrompt, setNaturalPrompt] = useState("");
  const [viewMode, setViewMode] = useState<"cards" | "table">("cards");
  const [selectedJob, setSelectedJob] = useState<JobListing | null>(null);

  const [scraping, setScraping] = useState(false);
  const [liveStreaming, setLiveStreaming] = useState(true);
  const [streamLatencyMs, setStreamLatencyMs] = useState<number | null>(null);
  // Live Pulse health: when the last check landed, how many jobs it brought that were new to this list.
  const [lastPulseAt, setLastPulseAt] = useState<number | null>(null);
  const [streamState, setStreamState] = useState<"connecting" | "live" | "reconnecting">("connecting");
  const [newThisSession, setNewThisSession] = useState({ total: 0, fresh: 0 });
  // The most recent server-side scrape into the shared database (scheduled or visit-triggered).
  const [serverRun, setServerRun] = useState<ScrapeRunInfo | null>(null);
  const [usePlaywrightLocal, setUsePlaywrightLocal] = useState(false);
  const [isVercelEnv, setIsVercelEnv] = useState(false);
  const [storageKind, setStorageKind] = useState<string>("initializing");
  const [diagnostics, setDiagnostics] = useState<ScrapeRunResult["connectorDiagnostics"]>([]);
  const [statusBanner, setStatusBanner] = useState<string | null>(null);
  const [hydrated, setHydrated] = useState(false);
  const [browserStorageOk, setBrowserStorageOk] = useState(true);

  const [llmConfig, setLlmConfig] = useState<LLMRuntimeConfig>({
    provider: "deterministic",
    model: "rule-nlp-v1",
    autoFallback: true,
    keys: {},
  });
  const [modalOpen, setModalOpen] = useState(false);
  const [modalTab, setModalTab] = useState<"llm" | "bridge" | "connectors">("llm");

  useEffect(() => {
    setLlmConfig(loadSavedLLMConfig());
  }, []);

  // Live ticking clock: 250ms when inspecting sub-minute windows, 1s otherwise
  const [nowMs, setNowMs] = useState(() => Date.now());
  useEffect(() => {
    const step =
      filters.freshness === "lt_1s" || filters.freshness === "lt_10s" || filters.freshness === "lt_1m"
        ? 250
        : 1000;
    const id = setInterval(() => setNowMs(Date.now()), step);
    return () => clearInterval(id);
  }, [filters.freshness]);

  const mergeIncomingJobs = useCallback((incoming: JobListing[]) => {
    if (incoming.length === 0) return;
    setJobs((prev) => {
      const merged = deduplicateJobs([...prev, ...incoming]);
      return merged.length > MAX_JOBS_IN_MEMORY
        ? merged.sort(newestFirst).slice(0, MAX_JOBS_IN_MEMORY)
        : merged;
    });
  }, []);

  // Known leads go first so their ids and the user's pipeline status/notes win the merge.
  const mergeIncomingLeads = useCallback((incoming: AnnotationLead[]) => {
    if (incoming.length === 0) return;
    setLeads((prev) => mergeLeads([...prev, ...incoming]).slice(0, MAX_LEADS_IN_MEMORY));
  }, []);

  // Persist after hydration only, so the empty initial state never overwrites the saved store.
  useEffect(() => {
    if (!hydrated) return;
    const t = setTimeout(() => {
      saveJobsToBrowser(jobs).then((ok) => {
        if (!ok) setBrowserStorageOk(false);
      });
    }, 600);
    return () => clearTimeout(t);
  }, [jobs, hydrated]);

  useEffect(() => {
    if (!hydrated) return;
    const t = setTimeout(() => {
      saveLeadsToBrowser(leads).then((ok) => {
        if (!ok) setBrowserStorageOk(false);
      });
    }, 600);
    return () => clearTimeout(t);
  }, [leads, hydrated]);

  // Bookmarklet hand-off: the clip opens this app with ?clip=1 and posts the captured cards.
  useEffect(() => {
    if (typeof window === "undefined") return;
    const params = new URLSearchParams(window.location.search);

    // The browser extension runs scans in other tabs and posts each batch into this one.
    // Only messages this page sends to itself (same window, same origin) are accepted.
    if (params.get("clip") === "ext") {
      const onExtensionMessage = (ev: MessageEvent) => {
        if (ev.source !== window || ev.origin !== window.location.origin) return;
        const clip = parseClipMessage(ev.data);
        if (!clip) return;
        mergeIncomingJobs(clip.jobs);
        const captured = clip.jobs.map((j) => j.source);
        setFilters((prev) => ({
          ...prev,
          search: "",
          freshness: "all",
          timestampMode: "either",
          // The person chose these pages, so show what was captured instead of hiding unclear
          // locations. Captured cards carry no posted date and would sort below older jobs, so the
          // list narrows to the sources of this run (Reset brings everything back).
          onlyPakistanFriendly: false,
          workplaceTypes: [],
          sources: Array.from(new Set([...prev.sources, ...captured])),
        }));
        setStatusBanner(`Extension captured ${clip.jobs.length} jobs from ${clip.host} (saved in this browser)`);
      };
      window.addEventListener("message", onExtensionMessage);
      return () => window.removeEventListener("message", onExtensionMessage);
    }

    const opener = window.opener as Window | null;
    if (params.get("clip") !== "1" || !opener) return;

    let received = false;
    const onMessage = (ev: MessageEvent) => {
      if (ev.source !== opener) return;
      const clip = parseClipMessage(ev.data);
      if (!clip) return;
      received = true;
      mergeIncomingJobs(clip.jobs);
      const captured = clip.jobs.map((j) => j.source);
      setFilters((prev) => ({
        ...prev,
        search: "",
        freshness: "all",
        timestampMode: "either",
        onlyPakistanFriendly: false,
        workplaceTypes: [],
        sources: Array.from(new Set([...prev.sources, ...captured])),
      }));
      setStatusBanner(`Captured ${clip.jobs.length} jobs from ${clip.host} (saved in this browser)`);
      opener.postMessage({ type: CLIP_ACK, count: clip.jobs.length }, ev.origin);
    };
    window.addEventListener("message", onMessage);
    // The opener's origin is unknown here; the ready ping carries no data, so "*" is safe.
    const ping = setInterval(() => {
      if (received || opener.closed) {
        clearInterval(ping);
        return;
      }
      opener.postMessage({ type: CLIP_READY }, "*");
    }, 400);
    return () => {
      clearInterval(ping);
      window.removeEventListener("message", onMessage);
    };
  }, [mergeIncomingJobs]);

  const runLiveScrape = useCallback(
    async (overrideQuery?: string, applySearch: boolean = true) => {
      setScraping(true);
      const q = (overrideQuery ?? scrapeQuery).trim();
      setActiveQuery(q);
      if (applySearch) {
        // The list must show what was searched, not every job ever scraped.
        setFilters((prev) => ({
          ...prev,
          search: q,
          sortBy: q ? "relevance" : prev.sortBy === "relevance" ? "newest" : prev.sortBy,
        }));
      }
      const customUrls = customUrlsInput
        .split(/[\n,\s]+/)
        .map((s) => s.trim())
        .filter((s) => /^https?:\/\//i.test(s))
        .slice(0, 8);

      const platforms = [...DEFAULT_SCRAPE_PLATFORMS];
      if (customUrls.length > 0) platforms.push("direct_website");
      if (usePlaywrightLocal) platforms.push(...TIER2_PLAYWRIGHT_PLATFORMS);

      try {
        const res = await fetch("/api/scrape", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            query: q,
            platforms,
            customUrls,
            usePlaywrightOnLocal: usePlaywrightLocal,
          }),
        });
        const data = await res.json();
        if (!res.ok) {
          setStatusBanner(`Scrape failed: ${data.error || `HTTP ${res.status}`}`);
          return;
        }
        if (Array.isArray(data.jobs)) {
          mergeIncomingJobs(data.jobs);
          const total = data.connectorDiagnostics?.length || 0;
          const okCount = data.connectorDiagnostics?.filter((d: { ok: boolean }) => d.ok).length || 0;
          setStatusBanner(
            `${q || "All roles"}: ${data.jobs.length} matching listings from ${okCount} of ${total} sources`
          );
        }
        if (Array.isArray(data.connectorDiagnostics)) {
          setDiagnostics(data.connectorDiagnostics);
        }
        if (data.storage) setStorageKind(data.storage);
        if (typeof data.isVercel === "boolean") setIsVercelEnv(data.isVercel);
      } catch (err) {
        setStatusBanner(
          `Scrape warning: ${err instanceof Error ? err.message : "Network error"}`
        );
      } finally {
        setScraping(false);
      }
    },
    [scrapeQuery, customUrlsInput, usePlaywrightLocal, mergeIncomingJobs]
  );

  // Initial hydrate from IndexedDB + Server DB + auto initial live scrape if empty
  useEffect(() => {
    let cancelled = false;
    (async () => {
      const [storageOk, localJobs, localLeads] = await Promise.all([
        isBrowserStorageAvailable(),
        loadJobsFromBrowser(),
        loadLeadsFromBrowser(),
      ]);
      if (cancelled) return;
      setBrowserStorageOk(storageOk);
      if (localJobs.length > 0) mergeIncomingJobs(localJobs);
      if (localLeads.length > 0) mergeIncomingLeads(localLeads);
      setHydrated(true);

      try {
        const [srvJobsRes, srvLeadsRes] = await Promise.all([
          fetch("/api/scrape").then((r) => r.json()),
          fetch("/api/leads").then((r) => r.json()),
        ]);
        if (cancelled) return;
        if (srvJobsRes.storage) setStorageKind(srvJobsRes.storage);
        if (typeof srvJobsRes.isVercel === "boolean") setIsVercelEnv(srvJobsRes.isVercel);
        if (srvJobsRes.lastRun) setServerRun(srvJobsRes.lastRun);
        if (Array.isArray(srvJobsRes.jobs) && srvJobsRes.jobs.length > 0) {
          mergeIncomingJobs(srvJobsRes.jobs);
        } else if (localJobs.length === 0) {
          await runLiveScrape("");
        }
        if (Array.isArray(srvLeadsRes.leads) && srvLeadsRes.leads.length > 0) {
          mergeIncomingLeads(srvLeadsRes.leads);
        }
      } catch {
        if (!cancelled && localJobs.length === 0) {
          await runLiveScrape("");
        }
      }
    })();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // SSE Live Real-Time Stream (< 1s detection)
  const eventSourceRef = useRef<EventSource | null>(null);
  useEffect(() => {
    if (!liveStreaming) {
      eventSourceRef.current?.close();
      eventSourceRef.current = null;
      return;
    }

    const url = `/api/stream/live?query=${encodeURIComponent(activeQuery)}&intervalMs=2200`;
    const es = new EventSource(url);
    eventSourceRef.current = es;

    es.onopen = () => setStreamState("live");
    es.onerror = () => setStreamState("reconnecting");

    es.addEventListener("jobs", (ev) => {
      try {
        const parsed = JSON.parse((ev as MessageEvent).data);
        if (Array.isArray(parsed.jobs)) {
          // "New" means not already in the list, so the counter shows what this session actually added.
          const known = new Set(jobsRef.current.map((j) => j.dedupKey));
          const fresh = new Map<string, JobListing>();
          for (const j of parsed.jobs as JobListing[]) if (!known.has(j.dedupKey)) fresh.set(j.dedupKey, j);
          if (fresh.size > 0) {
            const dayAgo = Date.now() - 86_400_000;
            const recent = [...fresh.values()].filter((j) => j.publishedAt && Date.parse(j.publishedAt) >= dayAgo).length;
            setNewThisSession((c) => ({ total: c.total + fresh.size, fresh: c.fresh + recent }));
          }
          mergeIncomingJobs(parsed.jobs);
        }
      } catch {
        // ignore
      }
    });

    es.addEventListener("leads", (ev) => {
      try {
        const parsed = JSON.parse((ev as MessageEvent).data);
        if (Array.isArray(parsed.leads)) mergeIncomingLeads(parsed.leads);
      } catch {
        // ignore
      }
    });

    es.addEventListener("pulse", (ev) => {
      try {
        const parsed = JSON.parse((ev as MessageEvent).data);
        setLastPulseAt(Date.now());
        setStreamState("live");
        if (typeof parsed.latencyMs === "number") setStreamLatencyMs(parsed.latencyMs);
      } catch {
        // ignore
      }
    });

    return () => {
      es.close();
      eventSourceRef.current = null;
    };
  }, [liveStreaming, activeQuery, mergeIncomingJobs, mergeIncomingLeads]);

  const filteredJobs = useMemo(
    () => filterAndSortJobs(jobs, filters, nowMs, user.skills),
    [jobs, filters, nowMs, user.skills]
  );

  // How well each visible job fits this person's skills (only the first screens are scored).
  const matchById = useMemo(() => {
    const skills = parseSkills(user.skills);
    const map = new Map<string, number>();
    if (skills.length === 0) return map;
    for (const job of filteredJobs.slice(0, 150)) {
      const { score } = scoreJob(job, skills);
      if (score > 0) map.set(job.id, score);
    }
    return map;
  }, [filteredJobs, user.skills]);

  const showToast = useCallback((message: string) => {
    setToast(message);
    window.setTimeout(() => setToast((t) => (t === message ? null : t)), 6000);
  }, []);

  const bumpApps = useCallback(() => setAppsVersion((v) => v + 1), []);

  // Keep the shared list fresh while someone has the app open: the server scrapes only when its last good
  // run is more than 15 minutes old, so this costs nothing when the data is already current.
  useEffect(() => {
    if (!hydrated) return;
    let cancelled = false;
    const refresh = async () => {
      try {
        const res = await api<{ ran: boolean; run: ScrapeRunInfo | null }>("/api/scrape/refresh", { method: "POST" });
        if (cancelled) return;
        if (res.run) setServerRun(res.run);
        if (res.ran && res.run?.status === "ok" && res.run.added > 0) {
          const srv = await api<{ jobs: JobListing[] }>("/api/scrape");
          if (cancelled) return;
          mergeIncomingJobs(srv.jobs);
          showToast(`The server just collected ${res.run.added} new job${res.run.added === 1 ? "" : "s"}.`);
        }
      } catch {
        // a failed background refresh must never disturb the page
      }
    };
    void refresh();
    const id = window.setInterval(refresh, 15 * 60_000);
    return () => {
      cancelled = true;
      window.clearInterval(id);
    };
  }, [hydrated, mergeIncomingJobs, showToast]);

  const pulseAgeS = lastPulseAt === null ? null : Math.max(0, Math.round((nowMs - lastPulseAt) / 1000));
  const pulseStale = streamState === "reconnecting" || (pulseAgeS !== null && pulseAgeS > 20);
  const pulseTitle = [
    "Live Pulse checks Hacker News, Jobicy, Himalayas, Remote OK, LinkedIn and a rotating company board every couple of seconds while this page is open.",
    streamLatencyMs !== null ? `The last check took ${streamLatencyMs} ms.` : "",
    `${newThisSession.total} job${newThisSession.total === 1 ? "" : "s"} new to your list this session (${newThisSession.fresh} posted in the last 24 hours).`,
    serverRun?.finishedAt
      ? `Server scrape ${serverRun.status === "ok" ? `added ${serverRun.added} new` : "failed"} at ${new Date(serverRun.finishedAt).toLocaleTimeString()}.`
      : "",
  ]
    .filter(Boolean)
    .join(" ");

  /** Save a job to the pipeline, or mark it applied. Safe to press twice. */
  const trackJob = useCallback(
    async (job: JobListing, status: AppStatus) => {
      try {
        const existing = work.find(job.applyUrl, job.sourceUrl);
        if (existing) {
          if (status === "applied" && existing.status === "saved") {
            await work.update(existing.id, { status: "applied" });
            showToast("Marked as applied.");
          } else {
            showToast("This job is already in your pipeline.");
          }
        } else {
          const result = await work.track({
            title: job.title,
            company: job.company,
            location: job.locationRaw,
            source: job.sourceLabel,
            sourceUrl: job.sourceUrl,
            applyUrl: job.applyUrl,
            jobId: job.id,
            status,
          });
          const who =
            result.others.length > 0
              ? result.others.map((o) => o.userName).join(", ")
              : `${result.othersCount} teammate${result.othersCount === 1 ? "" : "s"}`;
          showToast(
            `${status === "applied" ? "Tracked as applied." : "Saved to your pipeline."}${
              result.othersCount > 0 ? ` Heads up: ${who} already track${result.othersCount === 1 && result.others.length <= 1 ? "s" : ""} this job.` : ""
            }`
          );
        }
        bumpApps();
      } catch (err) {
        showToast(err instanceof Error ? err.message : "Could not save that job.");
      }
    },
    [work, showToast, bumpApps]
  );

  const changeStatus = useCallback(
    async (app: ApplicationRecord, status: AppStatus) => {
      try {
        await work.update(app.id, { status });
        bumpApps();
      } catch (err) {
        showToast(err instanceof Error ? err.message : "Could not change the status.");
      }
    },
    [work, showToast, bumpApps]
  );

  async function signOut() {
    try {
      await api("/api/auth/logout", { method: "POST" });
    } finally {
      window.location.assign("/login");
    }
  }

  // Pills describe the list on screen, not everything ever scraped.
  const postedLastHourCount = useMemo(
    () =>
      filteredJobs.filter((j) =>
        j.publishedAt && j.timestampPrecision !== "day"
          ? nowMs - Date.parse(j.publishedAt) <= 3_600_000
          : false
      ).length,
    [filteredJobs, nowMs]
  );

  const pakistanEligibleCount = useMemo(
    () => filteredJobs.filter((j) => j.pakistanEligible).length,
    [filteredJobs]
  );

  // How many extra jobs would show if undated postings were allowed in the time window.
  const hiddenUndatedCount = useMemo(() => {
    if (filters.freshness === "all" || filters.timestampMode !== "published") return 0;
    const withUndated = filterAndSortJobs(jobs, { ...filters, timestampMode: "either" }, nowMs);
    return Math.max(0, withUndated.length - filteredJobs.length);
  }, [jobs, filters, nowMs, filteredJobs.length]);

  async function handleNaturalLlmFilter() {
    const prompt = naturalPrompt.trim();
    if (!prompt) return;
    try {
      const res = await postLlm("translate_query", llmConfig, { query: prompt.slice(0, 500) });
      const data = await res.json();
      if (!res.ok) {
        setStatusBanner(`Auto-Filter failed: ${data.error || `HTTP ${res.status}`}`);
        return;
      }
      if (data.patch) {
        setFilters((prev) => ({
          ...prev,
          // A new prompt replaces the previous prompt's constraints instead of stacking on them.
          excludeKeywords: "",
          locationQuery: undefined,
          salaryMin: undefined,
          salaryMax: undefined,
          salaryCurrency: undefined,
          ...data.patch,
        }));
        setStatusBanner(data.summary);
        if (data.patch.search) {
          setScrapeQuery(data.patch.search);
          runLiveScrape(data.patch.search, false);
        }
      }
    } catch (err) {
      setStatusBanner(`Auto-Filter failed: ${err instanceof Error ? err.message : "network error"}`);
    }
  }

  function applyQuickPreset(
    preset:
      | "ba_global"
      | "realtime_1m"
      | "ai_ml"
      | "annotation"
      | "aapc"
      | "all_remote"
  ) {
    if (preset === "ba_global") {
      setScrapeQuery("business analyst");
      setActiveQuery("business analyst");
      setFilters({
        ...DEFAULT_JOB_FILTERS,
        search: "business analyst",
        onlyPakistanFriendly: true,
        workplaceTypes: ["remote"],
        roleCategories: ["business_analyst", "tech_analyst"],
      });
    } else if (preset === "realtime_1m") {
      setFilters({
        ...DEFAULT_JOB_FILTERS,
        freshness: "lt_1m",
        timestampMode: "published",
      });
    } else if (preset === "ai_ml") {
      setScrapeQuery("machine learning");
      setFilters({
        ...DEFAULT_JOB_FILTERS,
        onlyPakistanFriendly: true,
        roleCategories: ["data_ai", "annotation_labeling"],
      });
      runLiveScrape("machine learning", false);
    } else if (preset === "annotation") {
      setScrapeQuery("annotation");
      setFilters({
        ...DEFAULT_JOB_FILTERS,
        onlyAnnotationRelated: true,
      });
      runLiveScrape("annotation", false);
    } else if (preset === "aapc") {
      setScrapeQuery("medical coding");
      setFilters({
        ...DEFAULT_JOB_FILTERS,
        roleCategories: ["medical_aapc"],
      });
      runLiveScrape("medical coding", false);
    } else if (preset === "all_remote") {
      setFilters({
        ...DEFAULT_JOB_FILTERS,
        onlyPakistanFriendly: true,
        workplaceTypes: ["remote"],
      });
    }
  }

  return (
    <div className="min-h-screen bg-canvas text-slate-100">
      {/* Top Bar */}
      <header className="sticky top-0 z-40 border-b border-slate-800/90 bg-canvas/75 backdrop-blur-md">
        <div className="mx-auto flex max-w-[1600px] flex-wrap items-center justify-between gap-3 px-4 py-3">
          <div className="flex items-center gap-3">
            <JobsRadarMark className="h-9 w-9 shrink-0 shadow-lg shadow-cyan-500/20" />
            <div>
              <div className="flex items-center gap-2">
                <h1 className="text-base font-bold tracking-tight text-slate-50">JobsRadar</h1>
                <span className="rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2 py-0.5 text-[10px] font-semibold text-emerald-300">
                  {isVercelEnv ? "Vercel Cloud" : "Localhost"} ({storageKind})
                </span>
              </div>
              <p className="text-[11px] text-slate-400">Find jobs, track every application, keep the team on target</p>
            </div>
          </div>

          {/* Live Stream, tools and the signed-in person */}
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setLiveStreaming((s) => !s)}
              title={pulseTitle}
              className={`flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-medium ${
                liveStreaming
                  ? "border-emerald-500/40 bg-emerald-500/10 text-emerald-300"
                  : "border-slate-700 bg-slate-900 text-slate-400"
              }`}
            >
              <span
                className={`h-2 w-2 rounded-full ${
                  liveStreaming ? "animate-pulse bg-emerald-400" : "bg-slate-500"
                }`}
              />
              {liveStreaming ? <Pause className="h-3 w-3" /> : <Play className="h-3 w-3" />}
              <span>Live Pulse</span>
              {liveStreaming ? (
                <span className={`tabular-nums ${pulseStale ? "text-amber-300" : "opacity-75"}`}>
                  {streamState === "reconnecting" ? "reconnecting..." : pulseAgeS === null ? "connecting..." : `checked ${pulseAgeS}s ago`}
                </span>
              ) : (
                <span className="opacity-75">paused</span>
              )}
              {newThisSession.total > 0 && (
                <span className="rounded-full bg-emerald-500/25 px-1.5 py-0.5 text-[10px] font-semibold tabular-nums text-emerald-200">
                  +{newThisSession.total} new
                </span>
              )}
            </button>

            <button
              type="button"
              onClick={() => {
                setModalTab("llm");
                setModalOpen(true);
              }}
              className="flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1.5 text-xs font-medium text-cyan-300 hover:bg-slate-800"
            >
              <Cpu className="h-3.5 w-3.5" /> LLM: {llmConfig.provider}
            </button>

            <button
              type="button"
              onClick={() => {
                setModalTab("bridge");
                setModalOpen(true);
              }}
              className="flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1.5 text-xs font-medium text-slate-200 hover:bg-slate-800"
            >
              <Terminal className="h-3.5 w-3.5 text-amber-400" /> Playwright & Clip
            </button>

            <button
              type="button"
              onClick={() => setAboutOpen(true)}
              aria-label="About: platforms jobs come from"
              title="About: which platforms jobs come from"
              className="flex h-8 w-8 items-center justify-center rounded-lg border border-slate-700 bg-slate-900 text-slate-300 hover:bg-slate-800 hover:text-slate-50"
            >
              <Info className="h-4 w-4" />
            </button>

            <ThemeToggle />

            <div className="flex items-center gap-1 rounded-xl border border-slate-700 bg-slate-900 py-1 pr-1 pl-2.5">
              <button
                type="button"
                onClick={() => setAccountOpen(true)}
                className="flex items-center gap-2 text-left"
                aria-label="Open your account"
                title="Your account and skills"
              >
                <span className="flex h-7 w-7 items-center justify-center rounded-full bg-cyan-500 text-xs font-semibold text-white">
                  {user.name.trim().charAt(0).toUpperCase() || "?"}
                </span>
                <span className="hidden leading-tight sm:block">
                  <span className="block max-w-[140px] truncate text-xs font-medium text-slate-100">{user.name}</span>
                  <span className="block text-[10px] text-slate-400">{ROLE_LABELS[user.role]}</span>
                </span>
              </button>
              <button
                type="button"
                onClick={signOut}
                className="rounded-lg px-2 py-1.5 text-xs font-medium text-slate-400 hover:bg-slate-800 hover:text-slate-100"
              >
                Sign out
              </button>
            </div>
          </div>
        </div>

        {/* Workspaces */}
        <nav aria-label="Workspaces" className="mx-auto flex max-w-[1600px] gap-1 overflow-x-auto px-4 pb-2">
          {(
            [
              ["jobs", `Jobs (${filteredJobs.length})`, Briefcase, true],
              ["pipeline", `My Pipeline (${work.apps.length})`, KanbanSquare, true],
              ["dashboard", "My Dashboard", LayoutDashboard, true],
              ["documents", "Documents", FileText, true],
              ["leads", `Annotation Leads (${leads.length})`, Radar, true],
              ["team", "Team", Users, user.role !== "member"],
              ["admin", "Admin", ShieldCheck, user.role === "admin"],
            ] as const
          )
            .filter(([, , , visible]) => visible)
            .map(([id, label, Icon]) => (
              <button
                key={id}
                type="button"
                onClick={() => setActiveTab(id)}
                aria-current={activeTab === id ? "page" : undefined}
                className={`flex shrink-0 items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                  activeTab === id
                    ? id === "leads"
                      ? "bg-violet-500 text-white"
                      : "bg-cyan-500 text-white"
                    : "text-slate-300 hover:bg-slate-800"
                }`}
              >
                <Icon className="h-3.5 w-3.5" /> {label}
              </button>
            ))}
        </nav>
      </header>

      <main className="mx-auto max-w-[1600px] px-4 py-4">
        {activeTab === "jobs" && (
          <div className="space-y-4">
            {/* Search, Natural Language LLM Filter, Direct URLs & Presets */}
            <div className="rounded-2xl border border-slate-800 bg-panel p-5 shadow-lg">
              <div className="grid grid-cols-1 gap-3 lg:grid-cols-12">
                <div className="flex items-center gap-2 lg:col-span-5">
                  <div className="relative flex-1">
                    <Search className="pointer-events-none absolute top-2.5 left-3 h-4 w-4 text-slate-500" />
                    <input
                      type="text"
                      placeholder="Any role, or leave empty for every job"
                      value={scrapeQuery}
                      maxLength={200}
                      onChange={(e) => {
                        setScrapeQuery(e.target.value);
                        if (!e.target.value.trim()) setFilters((prev) => ({ ...prev, search: "" }));
                      }}
                      onKeyDown={(e) => {
                        if (e.key === "Enter") runLiveScrape();
                      }}
                      className="w-full rounded-lg border border-slate-700 bg-slate-950 py-2 pr-3 pl-9 text-xs text-slate-100 placeholder:text-slate-500 focus:border-cyan-400 focus:outline-none"
                    />
                  </div>
                  <button
                    type="button"
                    disabled={scraping}
                    onClick={() => runLiveScrape()}
                    className="flex shrink-0 items-center gap-1.5 rounded-lg bg-cyan-500 px-4 py-2 text-xs font-semibold text-white hover:bg-cyan-400 disabled:opacity-50"
                  >
                    <RefreshCw className={`h-3.5 w-3.5 ${scraping ? "animate-spin" : ""}`} />
                    {scraping ? "Scraping..." : "Scrape 20+ Sources"}
                  </button>
                </div>

                <div className="flex items-center gap-2 lg:col-span-4">
                  <div className="relative flex-1">
                    <Sparkles className="pointer-events-none absolute top-2.5 left-3 h-4 w-4 text-violet-400" />
                    <input
                      type="text"
                      placeholder="Ask AI filter: e.g. remote BA worldwide > 80k < 1m"
                      value={naturalPrompt}
                      maxLength={500}
                      onChange={(e) => setNaturalPrompt(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter") handleNaturalLlmFilter();
                      }}
                      className="w-full rounded-lg border border-slate-700 bg-slate-950 py-2 pr-3 pl-9 text-xs text-slate-100 placeholder:text-slate-500 focus:border-violet-400 focus:outline-none"
                    />
                  </div>
                  <button
                    type="button"
                    onClick={handleNaturalLlmFilter}
                    className="shrink-0 rounded-lg border border-violet-500/40 bg-violet-500/15 px-3 py-2 text-xs font-medium text-violet-200 hover:bg-violet-500/25"
                  >
                    Auto-Filter
                  </button>
                </div>

                <div className="flex items-center gap-2 lg:col-span-3">
                  <div className="relative flex-1">
                    <Link2 className="pointer-events-none absolute top-2.5 left-3 h-4 w-4 text-emerald-400" />
                    <input
                      type="text"
                      placeholder="Direct Career URL(s) to extract..."
                      value={customUrlsInput}
                      onChange={(e) => setCustomUrlsInput(e.target.value)}
                      className="w-full rounded-lg border border-slate-700 bg-slate-950 py-2 pr-3 pl-9 text-xs text-slate-100 placeholder:text-slate-500"
                    />
                  </div>
                </div>
              </div>

              {/* Quick Intent Presets + Stats + Export */}
              <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-slate-800/80 pt-3">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="text-[11px] font-medium text-slate-400">Presets:</span>
                  {(
                    [
                      ["ba_global", "Tech & Business Analysts (Global / PK)"],
                      ["realtime_1m", "⚡ Real-Time (< 1m / < 1s)"],
                      ["ai_ml", "AI / ML / Data"],
                      ["annotation", "Annotation / RLHF Jobs"],
                      ["aapc", "AAPC Medical Coding"],
                      ["all_remote", "All Worldwide Remote"],
                    ] as const
                  ).map(([id, label]) => (
                    <button
                      key={id}
                      type="button"
                      onClick={() => applyQuickPreset(id)}
                      className="rounded-md border border-slate-800 bg-slate-900/90 px-2.5 py-1 text-[11px] text-slate-200 hover:border-cyan-500/40 hover:text-cyan-200"
                    >
                      {label}
                    </button>
                  ))}

                  {!isVercelEnv && (
                    <label className="ml-2 flex cursor-pointer items-center gap-1.5 rounded-md border border-amber-500/30 bg-amber-500/10 px-2.5 py-1 text-[11px] text-amber-200">
                      <input
                        type="checkbox"
                        checked={usePlaywrightLocal}
                        onChange={(e) => setUsePlaywrightLocal(e.target.checked)}
                        className="accent-amber-400"
                      />
                      Local Playwright (Indeed, Glassdoor, Zip, Hiring Cafe, SimplyHired, AAPC…)
                    </label>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-2 text-xs">
                  <span className="flex items-center gap-1 rounded bg-emerald-500/10 px-2 py-1 text-[11px] tabular-nums text-emerald-300">
                    <Activity className="h-3 w-3" /> {postedLastHourCount} shown posted &lt; 1h
                  </span>
                  <span
                    className="rounded bg-cyan-500/10 px-2 py-1 text-[11px] tabular-nums text-cyan-300"
                    title="Shown jobs a Pakistan-based candidate can apply to (worldwide, Pakistan-listed or APAC-friendly)"
                  >
                    {pakistanEligibleCount} of {filteredJobs.length} shown open to PK
                  </span>
                  <button
                    type="button"
                    onClick={() => setViewMode((m) => (m === "cards" ? "table" : "cards"))}
                    className="flex items-center gap-1 rounded border border-slate-700 bg-slate-900 px-2 py-1 text-[11px] text-slate-300 hover:bg-slate-800"
                  >
                    {viewMode === "cards" ? (
                      <>
                        <List className="h-3.5 w-3.5" /> Table
                      </>
                    ) : (
                      <>
                        <LayoutGrid className="h-3.5 w-3.5" /> Cards
                      </>
                    )}
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      downloadTextFile(
                        `jobsradar-${Date.now()}.csv`,
                        jobsToCsv(filteredJobs, ","),
                        "text/csv;charset=utf-8;"
                      )
                    }
                    className="flex items-center gap-1 rounded border border-slate-700 bg-slate-900 px-2 py-1 text-[11px] text-slate-200 hover:bg-slate-800"
                  >
                    <Download className="h-3 w-3" /> CSV
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      downloadTextFile(
                        `jobsradar-${Date.now()}.tsv`,
                        jobsToCsv(filteredJobs, "\t"),
                        "text/tab-separated-values;charset=utf-8;"
                      )
                    }
                    className="flex items-center gap-1 rounded border border-slate-700 bg-slate-900 px-2 py-1 text-[11px] text-slate-200 hover:bg-slate-800"
                  >
                    <Download className="h-3 w-3" /> Excel TSV
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      downloadTextFile(
                        `jobsradar-${Date.now()}.json`,
                        JSON.stringify(filteredJobs, null, 2),
                        "application/json"
                      )
                    }
                    className="flex items-center gap-1 rounded border border-slate-700 bg-slate-900 px-2 py-1 text-[11px] text-slate-200 hover:bg-slate-800"
                  >
                    <Download className="h-3 w-3" /> JSON
                  </button>
                </div>
              </div>

              {/* Filter Input inside Main Search + Diagnostics Link */}
              <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
                <input
                  type="text"
                  maxLength={200}
                  placeholder="Instant client filter across titles, companies, skills, descriptions..."
                  value={filters.search}
                  onChange={(e) => setFilters({ ...filters, search: e.target.value })}
                  className="min-w-[260px] flex-1 rounded-lg border border-slate-800 bg-slate-950/70 px-3 py-1.5 text-xs text-slate-200"
                />
                {statusBanner && <span className="text-[11px] text-cyan-300">{statusBanner}</span>}
                {hiddenUndatedCount > 0 && (
                  <span className="text-[11px] text-amber-300">
                    {hiddenUndatedCount} more jobs have no posted date from their source (set Timestamp to
                    &quot;Either&quot; to include them by first-seen time)
                  </span>
                )}
                {filters.freshness !== "all" && filters.freshness !== "custom" && (
                  <span className="text-[11px] text-slate-500">
                    Time windows move with the clock, so jobs drop off as they age past the window.
                  </span>
                )}
                <button
                  type="button"
                  onClick={() => {
                    setModalTab("connectors");
                    setModalOpen(true);
                  }}
                  className="text-[11px] text-slate-400 underline hover:text-cyan-300"
                >
                  View 30+ Connector Diagnostics
                </button>
              </div>
            </div>

            {/* Split Filter Sidebar + Results */}
            <div className="flex flex-col gap-4 lg:flex-row">
              <FilterSidebar
                filters={filters}
                onChange={setFilters}
                allJobs={jobs}
                filteredCount={filteredJobs.length}
              />

              <section className="min-w-0 flex-1 space-y-3">
                {!browserStorageOk && (
                  <div className="rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-[11px] text-amber-200">
                    This browser is blocking local storage (private mode or storage disabled), so jobs and
                    lead statuses will be lost when you close the tab.
                  </div>
                )}
                {filteredJobs.length === 0 ? (
                  <div className="rounded-xl border border-dashed border-slate-800 bg-panel p-12 text-center">
                    <p className="text-sm font-medium text-slate-200">
                      {jobs.length === 0
                        ? scraping
                          ? "Scraping sources…"
                          : "No jobs loaded yet. Run a scrape to fetch listings."
                        : filters.search
                          ? `None of the ${jobs.length} loaded jobs match "${filters.search}" with the current filters.`
                          : `None of the ${jobs.length} loaded jobs match the current filters.`}
                    </p>
                    <p className="mt-1 text-xs text-slate-400">
                      Try a wider time window, turn off the Pakistan/worldwide-only filter, clear the search box, or
                      run a new scrape.
                    </p>
                  </div>
                ) : viewMode === "cards" ? (
                  <div className="grid grid-cols-1 gap-3 xl:grid-cols-2">
                    {filteredJobs.slice(0, 120).map((job) => (
                      <article
                        key={job.id}
                        onClick={() => setSelectedJob(job)}
                        className="group cursor-pointer rounded-2xl border border-slate-800 bg-panel p-5 shadow-sm transition duration-200 hover:-translate-y-0.5 hover:border-cyan-500/40 hover:bg-panel-hover hover:shadow-lg"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                              <span className="rounded-full bg-cyan-500/15 px-1.5 py-0.5 font-medium text-cyan-300">
                                {job.sourceLabel}
                              </span>
                              {job.pakistanEligible ? (
                                <span className="flex items-center gap-1 rounded-full bg-emerald-500/15 px-1.5 py-0.5 font-medium text-emerald-300">
                                  <CheckCircle2 className="h-3 w-3" /> Global / PK
                                </span>
                              ) : job.geoEligibility === "country_restricted" ? (
                                <span className="flex items-center gap-1 rounded-full bg-rose-500/15 px-1.5 py-0.5 font-medium text-rose-300">
                                  <ShieldAlert className="h-3 w-3" /> Restricted
                                </span>
                              ) : (
                                <span className="rounded-full bg-amber-500/15 px-1.5 py-0.5 text-amber-300">
                                  Check Geo
                                </span>
                              )}
                              {job.isAnnotationRelated && (
                                <span className="rounded-full bg-violet-500/20 px-1.5 py-0.5 text-violet-300">
                                  Annotation/RLHF
                                </span>
                              )}
                              {matchById.has(job.id) && (
                                <span
                                  title="How well this job fits the skills in your profile"
                                  className="rounded-full bg-emerald-500/15 px-1.5 py-0.5 font-semibold text-emerald-300"
                                >
                                  {matchById.get(job.id)}% match
                                </span>
                              )}
                            </div>
                            <h3 className="mt-2 truncate text-[15px] font-semibold tracking-tight text-slate-50 group-hover:text-cyan-300">
                              {job.title}
                            </h3>
                            <p className="truncate text-xs text-slate-400">{job.locationRaw}</p>
                          </div>

                          <div className="shrink-0 text-right">
                            <div className="mb-1 max-w-[220px] truncate text-xs font-semibold text-slate-100" title={job.company || undefined}>
                              {job.company || <span className="font-normal text-slate-500">Company not stated</span>}
                            </div>
                            {job.publishedAt ? (
                              <>
                                <div className="rounded-full bg-slate-900 px-2.5 py-0.5 text-[11px] font-semibold tabular-nums text-emerald-300">
                                  Posted {formatPostedAge(job.publishedAt, job.timestampPrecision, nowMs)}
                                </div>
                                <div className="mt-0.5 text-[10px] text-slate-500">
                                  {job.timestampPrecision === "day" ? "source gives date only" : "source timestamp"}
                                </div>
                              </>
                            ) : (
                              <>
                                <div className="rounded-full bg-slate-900 px-2.5 py-0.5 text-[11px] font-semibold text-amber-300">
                                  Posted date unknown
                                </div>
                                <div className="mt-0.5 text-[10px] text-slate-500">
                                  first seen {formatLiveAge(job.firstSeenAt, nowMs)}
                                </div>
                              </>
                            )}
                          </div>
                        </div>

                        <p className="mt-2 line-clamp-2 text-xs text-slate-400">
                          {job.descriptionSnippet || job.geoEvidence}
                        </p>

                        <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-slate-800/80 pt-2.5">
                          <div className="flex flex-wrap gap-1">
                            {job.skills.slice(0, 5).map((s) => (
                              <span
                                key={s}
                                className="rounded-full bg-slate-900 px-1.5 py-0.5 text-[10px] text-slate-300"
                              >
                                {s}
                              </span>
                            ))}
                          </div>
                          <div className="flex items-center gap-2">
                            {(job.salaryMin || job.salaryMax) && (
                              <span className="text-xs font-semibold tabular-nums text-emerald-300">
                                {formatSalary(job)}
                              </span>
                            )}
                            <TrackButtons
                              tracked={work.find(job.applyUrl, job.sourceUrl)}
                              onSave={() => void trackJob(job, "saved")}
                              onApplied={() => void trackJob(job, "applied")}
                            />
                            <a
                              href={safeHref(job.applyUrl)}
                              target="_blank"
                              rel="noopener noreferrer"
                              onClick={(e) => e.stopPropagation()}
                              className="flex items-center gap-1 rounded-lg bg-cyan-500/15 px-3 py-1.5 text-[11px] font-semibold text-cyan-300 transition hover:bg-cyan-500 hover:text-white"
                            >
                              Apply <ExternalLink className="h-3 w-3" />
                            </a>
                          </div>
                        </div>
                      </article>
                    ))}
                  </div>
                ) : (
                  <div className="overflow-x-auto rounded-2xl border border-slate-800 bg-panel">
                    <table className="w-full border-collapse text-left text-xs">
                      <thead className="border-b border-slate-800 bg-slate-950 text-[11px] uppercase tracking-wider text-slate-400">
                        <tr>
                          <th className="p-3">Role & Company</th>
                          <th className="p-3">Source</th>
                          <th className="p-3">Geo / Pakistan</th>
                          <th className="p-3">Salary</th>
                          <th className="p-3">Age / Seen</th>
                          <th className="p-3 text-right">Apply</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-800/70">
                        {filteredJobs.slice(0, 150).map((job) => (
                          <tr
                            key={job.id}
                            onClick={() => setSelectedJob(job)}
                            className="cursor-pointer hover:bg-slate-900/70"
                          >
                            <td className="p-3">
                              <div className="font-semibold text-slate-100">{job.title}</div>
                              <div className="text-[11px] text-slate-400">
                                {job.company} • {job.locationRaw}
                              </div>
                            </td>
                            <td className="p-3 text-cyan-300">{job.sourceLabel}</td>
                            <td className="p-3">
                              {job.pakistanEligible ? (
                                <span className="rounded bg-emerald-500/15 px-2 py-0.5 text-[11px] text-emerald-300">
                                  Global / PK
                                </span>
                              ) : job.geoEligibility === "country_restricted" ? (
                                <span className="rounded bg-rose-500/15 px-2 py-0.5 text-[11px] text-rose-300">
                                  Restricted
                                </span>
                              ) : (
                                <span className="rounded bg-amber-500/15 px-2 py-0.5 text-[11px] text-amber-300">
                                  Unclear
                                </span>
                              )}
                            </td>
                            <td className="p-3 tabular-nums text-emerald-300">
                              {formatSalary(job) || "—"}
                            </td>
                            <td className="p-3 tabular-nums text-slate-300">
                              {job.publishedAt
                                ? formatPostedAge(job.publishedAt, job.timestampPrecision, nowMs)
                                : `unknown (seen ${formatLiveAge(job.firstSeenAt, nowMs)})`}
                            </td>
                            <td className="p-3 text-right">
                              <div className="flex items-center justify-end gap-2">
                              <TrackButtons
                                tracked={work.find(job.applyUrl, job.sourceUrl)}
                                onSave={() => void trackJob(job, "saved")}
                                onApplied={() => void trackJob(job, "applied")}
                              />
                              <a
                                href={safeHref(job.applyUrl)}
                                target="_blank"
                                rel="noopener noreferrer"
                                onClick={(e) => e.stopPropagation()}
                                className="inline-flex items-center gap-1 text-cyan-300 hover:underline"
                              >
                                Apply <ExternalLink className="h-3 w-3" />
                              </a>
                              </div>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </section>
            </div>
          </div>
        )}

        {activeTab === "pipeline" && (
          <PipelineWorkspace
            apps={work.apps}
            loading={work.loading}
            onOpen={(a) => setDrawerAppId(a.id)}
            onChangeStatus={changeStatus}
            onAdd={() => setAddOpen(true)}
          />
        )}
        {activeTab === "dashboard" && <DashboardWorkspace refreshKey={appsVersion} user={user} />}
        {activeTab === "documents" && <DocumentsWorkspace />}
        {activeTab === "team" && user.role !== "member" && (
          <TeamWorkspace actor={user} refreshKey={appsVersion} onOpenApplication={(a) => setDrawerAppId(a.id)} />
        )}
        {activeTab === "admin" && user.role === "admin" && <AdminWorkspace actor={user} />}

        {activeTab === "leads" && (
          <LeadsWorkspace
            leads={leads}
            nowMs={nowMs}
            llmConfig={llmConfig}
            onAddLeads={mergeIncomingLeads}
            onUpdateLead={(updated) => {
              setLeads((prev) => prev.map((l) => (l.id === updated.id ? updated : l)));
            }}
          />
        )}
      </main>

      {aboutOpen && <AboutModal jobs={jobs} onClose={() => setAboutOpen(false)} />}

      {drawerAppId && (
        <ApplicationDrawer
          appId={drawerAppId}
          actor={user}
          onClose={() => setDrawerAppId(null)}
          onChanged={(app) => {
            work.upsertLocal(app);
            bumpApps();
          }}
          onDeleted={(id) => {
            void work.reload();
            bumpApps();
            setDrawerAppId((cur) => (cur === id ? null : cur));
          }}
        />
      )}

      {addOpen && (
        <AddApplicationModal
          onClose={() => setAddOpen(false)}
          onCreate={async (input) => {
            const result = await work.track(input as never);
            bumpApps();
            if (result.othersCount > 0) {
              showToast(
                `Heads up: ${result.others.length > 0 ? result.others.map((o) => o.userName).join(", ") : `${result.othersCount} teammate(s)`} already track this job.`
              );
            }
            return result;
          }}
        />
      )}

      {(accountOpen || user.mustChangePassword) && (
        <AccountModal
          user={user}
          forced={user.mustChangePassword}
          onClose={() => setAccountOpen(false)}
          onUser={setUser}
        />
      )}

      {toast && (
        <div
          role="status"
          className="fixed right-4 bottom-4 z-[60] max-w-sm rounded-xl border border-slate-700 bg-panel px-4 py-3 text-xs text-slate-100 shadow-2xl"
        >
          {toast}
        </div>
      )}

      <JobInspectorDrawer
        job={selectedJob}
        tracked={selectedJob ? work.find(selectedJob.applyUrl, selectedJob.sourceUrl) : null}
        onTrack={trackJob}
        match={selectedJob ? matchById.get(selectedJob.id) : undefined}
        nowMs={nowMs}
        llmConfig={llmConfig}
        onClose={() => setSelectedJob(null)}
        onUpdateJob={(updated) => {
          setSelectedJob(updated);
          setJobs((prev) => prev.map((j) => (j.id === updated.id ? updated : j)));
        }}
      />

      <SettingsAndBridgeModal
        open={modalOpen}
        initialTab={modalTab}
        llmConfig={llmConfig}
        onSaveLlmConfig={(cfg) => {
          setLlmConfig(cfg);
          saveLLMConfig(cfg);
        }}
        diagnostics={diagnostics}
        isVercelEnv={isVercelEnv}
        onClose={() => setModalOpen(false)}
      />
    </div>
  );
}
