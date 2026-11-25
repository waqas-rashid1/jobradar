"use client";

import type { AnnotationLead, JobListing, LLMRuntimeConfig } from "@/types";

const DB_NAME = "globalpulse_scout_db";
const DB_VERSION = 1;
const STORE_JOBS = "jobs";
const STORE_LEADS = "leads";
const STORE_META = "meta";

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === "undefined") {
      reject(new Error("IndexedDB unavailable"));
      return;
    }
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_JOBS)) {
        db.createObjectStore(STORE_JOBS, { keyPath: "id" });
      }
      if (!db.objectStoreNames.contains(STORE_LEADS)) {
        db.createObjectStore(STORE_LEADS, { keyPath: "id" });
      }
      if (!db.objectStoreNames.contains(STORE_META)) {
        db.createObjectStore(STORE_META, { keyPath: "key" });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export async function saveJobsToBrowser(jobs: JobListing[]): Promise<void> {
  try {
    const db = await openDb();
    const tx = db.transaction(STORE_JOBS, "readwrite");
    const store = tx.objectStore(STORE_JOBS);
    for (const j of jobs) store.put(j);
  } catch {
    // Ignore private browsing quota errors gracefully
  }
}

export async function loadJobsFromBrowser(): Promise<JobListing[]> {
  try {
    const db = await openDb();
    return await new Promise((resolve) => {
      const tx = db.transaction(STORE_JOBS, "readonly");
      const req = tx.objectStore(STORE_JOBS).getAll();
      req.onsuccess = () => resolve((req.result as JobListing[]) || []);
      req.onerror = () => resolve([]);
    });
  } catch {
    return [];
  }
}

export async function saveLeadsToBrowser(leads: AnnotationLead[]): Promise<void> {
  try {
    const db = await openDb();
    const tx = db.transaction(STORE_LEADS, "readwrite");
    const store = tx.objectStore(STORE_LEADS);
    for (const l of leads) store.put(l);
  } catch {
    // Ignore
  }
}

export async function loadLeadsFromBrowser(): Promise<AnnotationLead[]> {
  try {
    const db = await openDb();
    return await new Promise((resolve) => {
      const tx = db.transaction(STORE_LEADS, "readonly");
      const req = tx.objectStore(STORE_LEADS).getAll();
      req.onsuccess = () => resolve((req.result as AnnotationLead[]) || []);
      req.onerror = () => resolve([]);
    });
  } catch {
    return [];
  }
}

export async function clearBrowserStore(): Promise<void> {
  try {
    const db = await openDb();
    const tx = db.transaction([STORE_JOBS, STORE_LEADS], "readwrite");
    tx.objectStore(STORE_JOBS).clear();
    tx.objectStore(STORE_LEADS).clear();
  } catch {
    // Ignore
  }
}

export function loadSavedLLMConfig(): LLMRuntimeConfig {
  const defaults: LLMRuntimeConfig = {
    provider: "deterministic",
    model: "rule-nlp-v1",
    autoFallback: true,
    keys: {},
  };
  if (typeof window === "undefined") return defaults;
  try {
    const raw = window.localStorage.getItem("globalpulse_llm_config");
    return raw ? { ...defaults, ...JSON.parse(raw) } : defaults;
  } catch {
    return defaults;
  }
}

export function saveLLMConfig(config: LLMRuntimeConfig): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem("globalpulse_llm_config", JSON.stringify(config));
  } catch {
    // Ignore
  }
}
