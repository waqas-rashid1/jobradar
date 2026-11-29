"use client";

import React, { useState } from "react";
import {
  ChevronDown,
  ChevronRight,
  Clock,
  Filter,
  Globe,
  RotateCcw,
  SlidersHorizontal,
} from "lucide-react";
import type {
  EmploymentType,
  FreshnessWindow,
  GeoEligibility,
  JobFilterState,
  JobListing,
  PlatformId,
  RoleCategory,
  SeniorityLevel,
  TimestampMode,
  VerificationTier,
  WorkplaceType,
} from "@/types";
import { CONNECTOR_CATALOG } from "@/lib/connectors/catalog";
import { DEFAULT_JOB_FILTERS } from "@/lib/filters";

interface FilterSidebarProps {
  filters: JobFilterState;
  onChange: (next: JobFilterState) => void;
  allJobs: JobListing[];
  filteredCount: number;
}

const FRESHNESS_OPTIONS: Array<{ id: FreshnessWindow; label: string }> = [
  { id: "lt_1s", label: "< 1 sec" },
  { id: "lt_10s", label: "< 10 sec" },
  { id: "lt_1m", label: "< 1 min" },
  { id: "lt_5m", label: "< 5 min" },
  { id: "lt_15m", label: "< 15 min" },
  { id: "lt_1h", label: "< 1 hr" },
  { id: "lt_6h", label: "< 6 hr" },
  { id: "lt_24h", label: "< 24 hr" },
  { id: "lt_7d", label: "< 7 days" },
  { id: "custom", label: "Custom" },
  { id: "all", label: "All Time" },
];

const GEO_OPTIONS: Array<{ id: GeoEligibility; label: string }> = [
  { id: "worldwide", label: "Worldwide / Anywhere" },
  { id: "pakistan_explicit", label: "Pakistan Explicit" },
  { id: "emea_apac_friendly", label: "EMEA / APAC Friendly" },
  { id: "unclear", label: "Remote (Unspecified)" },
  { id: "country_restricted", label: "Country Restricted" },
];

const ROLE_OPTIONS: Array<{ id: RoleCategory; label: string }> = [
  { id: "business_analyst", label: "Business Analyst" },
  { id: "tech_analyst", label: "Tech / Systems Analyst" },
  { id: "data_ai", label: "Data & AI / ML" },
  { id: "annotation_labeling", label: "Annotation & Labeling" },
  { id: "medical_aapc", label: "Medical Coding (AAPC)" },
  { id: "product_ops", label: "Product / Ops" },
  { id: "engineering", label: "Engineering" },
  { id: "other", label: "Other" },
];

const EMPLOYMENT_OPTIONS: Array<{ id: EmploymentType; label: string }> = [
  { id: "full_time", label: "Full-time" },
  { id: "contract", label: "Contract / C2C" },
  { id: "freelance", label: "Freelance / 1099" },
  { id: "part_time", label: "Part-time" },
  { id: "internship", label: "Internship" },
  { id: "unknown", label: "Unspecified" },
];

const SENIORITY_OPTIONS: Array<{ id: SeniorityLevel; label: string }> = [
  { id: "entry", label: "Entry / Junior" },
  { id: "mid", label: "Mid-Level" },
  { id: "senior", label: "Senior" },
  { id: "lead", label: "Lead / Staff" },
  { id: "executive", label: "Director / VP" },
  { id: "unknown", label: "Unspecified" },
];

const WORKPLACE_OPTIONS: Array<{ id: WorkplaceType; label: string }> = [
  { id: "remote", label: "Remote" },
  { id: "hybrid", label: "Hybrid" },
  { id: "onsite", label: "Onsite" },
  { id: "unknown", label: "Unspecified" },
];

const TIER_OPTIONS: Array<{ id: VerificationTier; label: string }> = [
  { id: "direct_ats", label: "Direct ATS / Career" },
  { id: "official_board", label: "Official Job Board" },
  { id: "browser_capture", label: "Playwright / Bookmarklet" },
  { id: "aggregator", label: "Aggregator" },
];

function toggleArrayItem<T>(arr: T[], val: T): T[] {
  return arr.includes(val) ? arr.filter((x) => x !== val) : [...arr, val];
}

function Section({
  title,
  defaultOpen = true,
  badge,
  children,
}: {
  title: string;
  defaultOpen?: boolean;
  badge?: string | number;
  children: React.ReactNode;
}) {
  const [open, setOpen] = useState(defaultOpen);
  return (
    <div className="border-b border-slate-800/80 py-3">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        className="flex w-full items-center justify-between text-left text-xs font-semibold uppercase tracking-wider text-slate-300 hover:text-cyan-300"
      >
        <span className="flex items-center gap-1.5">
          {open ? <ChevronDown className="h-3.5 w-3.5" /> : <ChevronRight className="h-3.5 w-3.5" />}
          {title}
        </span>
        {badge !== undefined && badge !== 0 && (
          <span className="rounded-full bg-cyan-500/15 px-1.5 py-0.5 text-[10px] font-medium text-cyan-300">
            {badge}
          </span>
        )}
      </button>
      {open && <div className="mt-2.5 space-y-2">{children}</div>}
    </div>
  );
}

/** datetime-local works in the user's local time, so an ISO (UTC) string must be converted. */
function isoToLocalInput(iso?: string): string {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export function FilterSidebar({
  filters,
  onChange,
  allJobs,
  filteredCount,
}: FilterSidebarProps) {
  const [skillInput, setSkillInput] = useState("");

  const sourceCounts = React.useMemo(() => {
    const map = new Map<PlatformId, number>();
    for (const j of allJobs) map.set(j.source, (map.get(j.source) || 0) + 1);
    return map;
  }, [allJobs]);

  const topSkills = React.useMemo(() => {
    const map = new Map<string, number>();
    for (const j of allJobs) {
      for (const s of j.skills) map.set(s, (map.get(s) || 0) + 1);
    }
    return Array.from(map.entries())
      .sort((a, b) => b[1] - a[1])
      .slice(0, 14);
  }, [allJobs]);

  return (
    <aside className="flex h-full w-full flex-col rounded-2xl border border-slate-800 bg-panel p-3.5 lg:w-80 lg:shrink-0">
      <div className="flex items-center justify-between border-b border-slate-800/80 pb-3">
        <div className="flex items-center gap-2">
          <Filter className="h-4 w-4 text-cyan-400" />
          <span className="text-sm font-semibold text-slate-100">Field Filters</span>
          <span className="rounded-full bg-slate-800 px-2 py-0.5 text-xs tabular-nums text-cyan-300">
            {filteredCount} / {allJobs.length}
          </span>
        </div>
        <button
          type="button"
          onClick={() => onChange(DEFAULT_JOB_FILTERS)}
          className="flex items-center gap-1 rounded-md px-2 py-1 text-xs text-slate-400 hover:bg-slate-800 hover:text-slate-100"
        >
          <RotateCcw className="h-3 w-3" /> Reset
        </button>
      </div>

      <div className="mt-1 flex-1 overflow-y-auto pr-1">
        {/* Freshness & Real-Time Window */}
        <Section title="Freshness (< 1s to Custom)" defaultOpen badge={filters.freshness !== "all" ? filters.freshness : undefined}>
          <div className="flex flex-wrap gap-1.5">
            {FRESHNESS_OPTIONS.map((opt) => {
              const active = filters.freshness === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => onChange({ ...filters, freshness: opt.id })}
                  className={`rounded-md px-2 py-1 text-[11px] font-medium transition ${
                    active
                      ? "bg-emerald-500/20 text-emerald-300 ring-1 ring-emerald-400/50"
                      : "bg-slate-900/90 text-slate-400 hover:bg-slate-800 hover:text-slate-200"
                  }`}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>

          {filters.freshness === "custom" && (
            <div className="grid grid-cols-1 gap-1.5 pt-1">
              {!filters.customSinceIso && !filters.customUntilIso && (
                <p className="text-[10px] text-amber-300">
                  Pick a start and/or end time; with both empty every job matches.
                </p>
              )}
              <label className="text-[11px] text-slate-400">
                From (your local time)
                <input
                  type="datetime-local"
                  value={isoToLocalInput(filters.customSinceIso)}
                  onChange={(e) =>
                    onChange({
                      ...filters,
                      customSinceIso: e.target.value ? new Date(e.target.value).toISOString() : undefined,
                    })
                  }
                  className="mt-0.5 w-full rounded border border-slate-700 bg-slate-950 px-2 py-1 text-xs text-slate-200"
                />
              </label>
              <label className="text-[11px] text-slate-400">
                Until
                <input
                  type="datetime-local"
                  value={isoToLocalInput(filters.customUntilIso)}
                  onChange={(e) =>
                    onChange({
                      ...filters,
                      customUntilIso: e.target.value ? new Date(e.target.value).toISOString() : undefined,
                    })
                  }
                  className="mt-0.5 w-full rounded border border-slate-700 bg-slate-950 px-2 py-1 text-xs text-slate-200"
                />
              </label>
            </div>
          )}

          <div className="pt-1">
            <div className="mb-1 flex items-center gap-1 text-[11px] text-slate-400">
              <Clock className="h-3 w-3" /> Time filter is based on
            </div>
            <div className="grid grid-cols-3 gap-1 rounded-lg bg-slate-950 p-1">
              {(
                [
                  ["published", "Posted"],
                  ["detected", "First seen"],
                  ["either", "Either"],
                ] as Array<[TimestampMode, string]>
              ).map(([mode, lbl]) => (
                <button
                  key={mode}
                  type="button"
                  onClick={() => onChange({ ...filters, timestampMode: mode })}
                  className={`rounded px-1.5 py-1 text-[10px] font-medium ${
                    filters.timestampMode === mode
                      ? "bg-cyan-500/20 text-cyan-300"
                      : "text-slate-400 hover:text-slate-200"
                  }`}
                >
                  {lbl}
                </button>
              ))}
            </div>
            <p className="mt-1 text-[10px] leading-snug text-slate-500">
              <b className="text-slate-400">Posted</b> = when the employer published the job.{" "}
              <b className="text-slate-400">First seen</b> = when this scraper found it (new scrape =
              everything looks new).
            </p>
          </div>
        </Section>

        {/* Geo Eligibility & Pakistan */}
        <Section
          title="No-Restriction / Pakistan"
          defaultOpen
          badge={
            filters.onlyPakistanFriendly
              ? "PK/Global"
              : filters.geoEligibility.length || undefined
          }
        >
          <label className="flex cursor-pointer items-center justify-between rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-2.5 py-2 text-xs text-emerald-200">
            <span className="flex items-center gap-2 font-medium">
              <Globe className="h-3.5 w-3.5 text-emerald-400" />
              World / Pakistan Eligible Only
            </span>
            <input
              type="checkbox"
              checked={filters.onlyPakistanFriendly}
              onChange={(e) =>
                onChange({ ...filters, onlyPakistanFriendly: e.target.checked })
              }
              className="h-4 w-4 accent-emerald-400"
            />
          </label>
          <div className="space-y-1">
            {GEO_OPTIONS.map((g) => (
              <label key={g.id} className="flex cursor-pointer items-center gap-2 text-xs text-slate-300">
                <input
                  type="checkbox"
                  checked={filters.geoEligibility.includes(g.id)}
                  onChange={() =>
                    onChange({
                      ...filters,
                      geoEligibility: toggleArrayItem(filters.geoEligibility, g.id),
                    })
                  }
                  className="accent-cyan-400"
                />
                <span>{g.label}</span>
              </label>
            ))}
          </div>
        </Section>

        {/* Workplace & Role */}
        <Section title="Workplace & Role" defaultOpen>
          <div className="flex flex-wrap gap-1.5">
            {WORKPLACE_OPTIONS.map((w) => {
              const active = filters.workplaceTypes.includes(w.id);
              return (
                <button
                  key={w.id}
                  type="button"
                  onClick={() =>
                    onChange({
                      ...filters,
                      workplaceTypes: toggleArrayItem(filters.workplaceTypes, w.id),
                    })
                  }
                  className={`rounded-md px-2 py-1 text-[11px] ${
                    active
                      ? "bg-cyan-500/20 text-cyan-200 ring-1 ring-cyan-400/40"
                      : "bg-slate-900 text-slate-400 hover:text-slate-200"
                  }`}
                >
                  {w.label}
                </button>
              );
            })}
          </div>
          <div className="space-y-1 pt-1">
            {ROLE_OPTIONS.map((r) => (
              <label key={r.id} className="flex cursor-pointer items-center gap-2 text-xs text-slate-300">
                <input
                  type="checkbox"
                  checked={filters.roleCategories.includes(r.id)}
                  onChange={() =>
                    onChange({
                      ...filters,
                      roleCategories: toggleArrayItem(filters.roleCategories, r.id),
                    })
                  }
                  className="accent-cyan-400"
                />
                <span>{r.label}</span>
              </label>
            ))}
          </div>
          <label className="mt-1 flex cursor-pointer items-center gap-2 rounded bg-violet-500/10 px-2 py-1.5 text-xs text-violet-200">
            <input
              type="checkbox"
              checked={filters.onlyAnnotationRelated}
              onChange={(e) =>
                onChange({ ...filters, onlyAnnotationRelated: e.target.checked })
              }
              className="accent-violet-400"
            />
            Annotation / Labeling Roles Only
          </label>
        </Section>

        {/* Platforms / Sources */}
        <Section
          title="Platforms & Sources"
          defaultOpen={false}
          badge={filters.sources.length || undefined}
        >
          <div className="max-h-56 space-y-1 overflow-y-auto pr-1">
            {CONNECTOR_CATALOG.map((c) => {
              const count = sourceCounts.get(c.id) || 0;
              return (
                <label
                  key={c.id}
                  className="flex cursor-pointer items-center justify-between rounded px-1 py-0.5 text-xs text-slate-300 hover:bg-slate-900"
                >
                  <span className="flex items-center gap-2 truncate">
                    <input
                      type="checkbox"
                      checked={filters.sources.includes(c.id)}
                      onChange={() =>
                        onChange({
                          ...filters,
                          sources: toggleArrayItem(filters.sources, c.id),
                        })
                      }
                      className="accent-cyan-400"
                    />
                    <span className="truncate">{c.name}</span>
                  </span>
                  <span className="ml-2 text-[10px] tabular-nums text-slate-500">{count}</span>
                </label>
              );
            })}
          </div>
        </Section>

        {/* Employment & Seniority */}
        <Section title="Employment & Seniority" defaultOpen={false}>
          <div className="space-y-1">
            <div className="text-[11px] font-medium text-slate-400">Type</div>
            {EMPLOYMENT_OPTIONS.map((e) => (
              <label key={e.id} className="flex cursor-pointer items-center gap-2 text-xs text-slate-300">
                <input
                  type="checkbox"
                  checked={filters.employmentTypes.includes(e.id)}
                  onChange={() =>
                    onChange({
                      ...filters,
                      employmentTypes: toggleArrayItem(filters.employmentTypes, e.id),
                    })
                  }
                  className="accent-cyan-400"
                />
                <span>{e.label}</span>
              </label>
            ))}
          </div>
          <div className="space-y-1 pt-2">
            <div className="text-[11px] font-medium text-slate-400">Seniority</div>
            {SENIORITY_OPTIONS.map((s) => (
              <label key={s.id} className="flex cursor-pointer items-center gap-2 text-xs text-slate-300">
                <input
                  type="checkbox"
                  checked={filters.seniorities.includes(s.id)}
                  onChange={() =>
                    onChange({
                      ...filters,
                      seniorities: toggleArrayItem(filters.seniorities, s.id),
                    })
                  }
                  className="accent-cyan-400"
                />
                <span>{s.label}</span>
              </label>
            ))}
          </div>
        </Section>

        {/* Salary Range */}
        <Section title="Salary & Compensation" defaultOpen={false}>
          <label className="flex cursor-pointer items-center gap-2 text-xs text-slate-300">
            <input
              type="checkbox"
              checked={filters.onlyWithSalary}
              onChange={(e) => onChange({ ...filters, onlyWithSalary: e.target.checked })}
              className="accent-cyan-400"
            />
            Disclosed salary only
          </label>
          <p className="text-[10px] leading-snug text-slate-500">
            Yearly amounts in the selected currency (USD if none). Monthly and hourly pay is converted
            to yearly; jobs paying in other currencies are excluded when a min/max is set.
          </p>
          <div className="grid grid-cols-2 gap-1.5">
            <input
              type="number"
              min={0}
              placeholder="Min / year"
              value={filters.salaryMin ?? ""}
              onChange={(e) =>
                onChange({
                  ...filters,
                  salaryMin: e.target.value ? Number(e.target.value) : undefined,
                })
              }
              className="rounded border border-slate-700 bg-slate-950 px-2 py-1 text-xs text-slate-200"
            />
            <input
              type="number"
              min={0}
              placeholder="Max / year"
              value={filters.salaryMax ?? ""}
              onChange={(e) =>
                onChange({
                  ...filters,
                  salaryMax: e.target.value ? Number(e.target.value) : undefined,
                })
              }
              className="rounded border border-slate-700 bg-slate-950 px-2 py-1 text-xs text-slate-200"
            />
          </div>
          <select
            value={filters.salaryCurrency || ""}
            onChange={(e) =>
              onChange({ ...filters, salaryCurrency: e.target.value || undefined })
            }
            className="w-full rounded border border-slate-700 bg-slate-950 px-2 py-1 text-xs text-slate-200"
          >
            <option value="">Any Currency</option>
            <option value="USD">USD</option>
            <option value="EUR">EUR</option>
            <option value="GBP">GBP</option>
            <option value="PKR">PKR</option>
            <option value="INR">INR</option>
          </select>
        </Section>

        {/* Skills & Exclusion Keywords */}
        <Section title="Skills, Tier & Exclusions" defaultOpen={false}>
          <div className="flex gap-1">
            <input
              type="text"
              placeholder="Add skill (e.g. SQL)"
              value={skillInput}
              onChange={(e) => setSkillInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && skillInput.trim()) {
                  onChange({
                    ...filters,
                    requiredSkills: Array.from(
                      new Set([...filters.requiredSkills, skillInput.trim()])
                    ),
                  });
                  setSkillInput("");
                }
              }}
              className="w-full rounded border border-slate-700 bg-slate-950 px-2 py-1 text-xs text-slate-200"
            />
          </div>
          <div className="flex flex-wrap gap-1">
            {topSkills.map(([skill, cnt]) => {
              const active = filters.requiredSkills.includes(skill);
              return (
                <button
                  key={skill}
                  type="button"
                  onClick={() =>
                    onChange({
                      ...filters,
                      requiredSkills: toggleArrayItem(filters.requiredSkills, skill),
                    })
                  }
                  className={`rounded px-1.5 py-0.5 text-[10px] ${
                    active
                      ? "bg-cyan-500/25 text-cyan-200 ring-1 ring-cyan-400/50"
                      : "bg-slate-900 text-slate-400 hover:text-slate-200"
                  }`}
                >
                  {skill} ({cnt})
                </button>
              );
            })}
          </div>
          <div className="space-y-1 pt-2">
            <div className="text-[11px] text-slate-400">Verification Tier</div>
            {TIER_OPTIONS.map((t) => (
              <label key={t.id} className="flex cursor-pointer items-center gap-2 text-xs text-slate-300">
                <input
                  type="checkbox"
                  checked={filters.verificationTiers.includes(t.id)}
                  onChange={() =>
                    onChange({
                      ...filters,
                      verificationTiers: toggleArrayItem(filters.verificationTiers, t.id),
                    })
                  }
                  className="accent-cyan-400"
                />
                <span>{t.label}</span>
              </label>
            ))}
          </div>
          <div className="pt-2">
            <label className="text-[11px] text-slate-400">
              Location contains (city or country)
              <input
                type="text"
                maxLength={80}
                placeholder="e.g. Lahore, Germany"
                value={filters.locationQuery || ""}
                onChange={(e) => onChange({ ...filters, locationQuery: e.target.value || undefined })}
                className="mt-1 w-full rounded border border-slate-700 bg-slate-950 px-2 py-1 text-xs text-slate-200"
              />
            </label>
          </div>
          <div className="pt-2">
            <label className="text-[11px] text-slate-400">
              Exclude keywords (comma-separated)
              <input
                type="text"
                placeholder="e.g. clearance, unpaid, sales"
                value={filters.excludeKeywords}
                onChange={(e) => onChange({ ...filters, excludeKeywords: e.target.value })}
                className="mt-1 w-full rounded border border-slate-700 bg-slate-950 px-2 py-1 text-xs text-slate-200"
              />
            </label>
          </div>
        </Section>

        <div className="pt-3">
          <label className="flex items-center justify-between text-xs text-slate-400">
            <span className="flex items-center gap-1">
              <SlidersHorizontal className="h-3.5 w-3.5" /> Sort by
            </span>
            <select
              value={filters.sortBy}
              onChange={(e) =>
                onChange({
                  ...filters,
                  sortBy: e.target.value as JobFilterState["sortBy"],
                })
              }
              className="rounded border border-slate-700 bg-slate-950 px-2 py-1 text-xs text-slate-200"
            >
              <option value="relevance">Best Match</option>
              <option value="my_match">My Skills Match</option>
              <option value="newest">Newest First</option>
              <option value="salary_desc">Highest Salary</option>
              <option value="geo_confidence">Best Global/PK Confidence</option>
              <option value="company_asc">Company A–Z</option>
            </select>
          </label>
        </div>
      </div>
    </aside>
  );
}
