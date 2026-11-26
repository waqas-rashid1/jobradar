import type { FreshnessWindow, TimestampMode, TimestampPrecision } from "@/types";

export interface ParsedTimestamp {
  publishedAt: string | null;
  precision: TimestampPrecision;
}

const MONTH_INDEX: Record<string, number> = {
  jan: 0,
  feb: 1,
  mar: 2,
  apr: 3,
  may: 4,
  jun: 5,
  jul: 6,
  aug: 7,
  sep: 8,
  oct: 9,
  nov: 10,
  dec: 11,
};

/** Allowed clock skew before a "future" source date is treated as unreliable. */
const FUTURE_TOLERANCE_MS = 10 * 60_000;

/**
 * Source dates in the future come from timezone mistakes on the source side. They are pinned to
 * now with day precision so they can never satisfy a sub-day freshness window.
 */
function clampFuture(parsed: ParsedTimestamp, nowMs: number): ParsedTimestamp {
  if (!parsed.publishedAt) return parsed;
  if (Date.parse(parsed.publishedAt) - nowMs > FUTURE_TOLERANCE_MS) {
    return { publishedAt: new Date(nowMs).toISOString(), precision: "day" };
  }
  return parsed;
}

export function parseSourceTimestamp(
  raw: string | number | Date | null | undefined,
  nowMs: number = Date.now()
): ParsedTimestamp {
  return clampFuture(parseSourceTimestampRaw(raw, nowMs), nowMs);
}

const RELATIVE_RE =
  /\b(\d+|an?|one)\s*\+?\s*(milliseconds?|ms|seconds?|secs?|minutes?|mins?|hours?|hrs?|days?|weeks?|wks?|months?|mos?|years?|yrs?|s|m|h|d|w|y)\b/;

function parseSourceTimestampRaw(
  raw: string | number | Date | null | undefined,
  nowMs: number
): ParsedTimestamp {
  if (raw === null || raw === undefined || raw === "") {
    return { publishedAt: null, precision: "unknown" };
  }

  if (raw instanceof Date) {
    return Number.isNaN(raw.getTime())
      ? { publishedAt: null, precision: "unknown" }
      : { publishedAt: raw.toISOString(), precision: "second" };
  }

  if (typeof raw === "number" && Number.isFinite(raw)) {
    const ms = raw < 10_000_000_000 ? raw * 1000 : raw;
    const precision: TimestampPrecision = raw < 10_000_000_000 ? "second" : "millisecond";
    const d = new Date(ms);
    return Number.isNaN(d.getTime())
      ? { publishedAt: null, precision: "unknown" }
      : { publishedAt: d.toISOString(), precision };
  }

  const text = String(raw).trim();
  if (!text) return { publishedAt: null, precision: "unknown" };

  // Pure numeric string (epoch sec/ms)
  if (/^\d{10,13}$/.test(text)) {
    return parseSourceTimestampRaw(Number(text), nowMs);
  }

  // ISO 8601 full timestamp with time. Without a zone designator JS would use the machine's
  // local zone (PKT on a laptop, UTC on Vercel), so such values are read as UTC everywhere.
  if (/^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}/.test(text)) {
    const hasZone = /(?:Z|[+-]\d{2}:?\d{2})$/i.test(text);
    const d = new Date(hasZone ? text : `${text.replace(" ", "T")}Z`);
    if (!Number.isNaN(d.getTime())) {
      const precision: TimestampPrecision = /:\d{2}\.\d+/.test(text)
        ? "millisecond"
        : /\d{2}:\d{2}:\d{2}/.test(text)
        ? "second"
        : "minute";
      return { publishedAt: d.toISOString(), precision };
    }
  }

  // Date-only ISO string (YYYY-MM-DD)
  if (/^\d{4}-\d{2}-\d{2}$/.test(text)) {
    const d = new Date(`${text}T00:00:00.000Z`);
    if (!Number.isNaN(d.getTime())) {
      return { publishedAt: d.toISOString(), precision: "day" };
    }
  }

  // Month DD, YYYY (e.g., "Nov 25, 2026")
  const mdy = text.match(/^([A-Za-z]{3,9})\s+(\d{1,2}),?\s+(\d{4})$/);
  if (mdy) {
    const mon = MONTH_INDEX[mdy[1].slice(0, 3).toLowerCase()];
    if (mon !== undefined) {
      const d = new Date(Date.UTC(Number(mdy[3]), mon, Number(mdy[2])));
      if (!Number.isNaN(d.getTime())) {
        return { publishedAt: d.toISOString(), precision: "day" };
      }
    }
  }

  const lower = text.toLowerCase();
  if (lower === "just now" || lower === "moments ago" || lower === "now") {
    return { publishedAt: new Date(nowMs).toISOString(), precision: "second" };
  }
  if (lower === "today" || lower.includes("posted today")) {
    return { publishedAt: new Date(nowMs).toISOString(), precision: "day" };
  }
  if (lower === "yesterday") {
    return { publishedAt: new Date(nowMs - 86_400_000).toISOString(), precision: "day" };
  }

  // Absolute dates with a year (RSS pubDate "Wed, 25 Nov 2026 10:00:00 +0000") must not be read
  // as relative tokens ("25 N..."), so they are tried first.
  if (/\b(?:19|20)\d{2}\b/.test(text)) {
    const parsedAbs = Date.parse(text);
    if (!Number.isNaN(parsedAbs)) {
      return {
        publishedAt: new Date(parsedAbs).toISOString(),
        precision: /\d{1,2}:\d{2}/.test(text) ? "second" : "day",
      };
    }
  }

  // Relative tokens: "5s", "8m", "2h", "3d", "1w", "2 days ago", "30+ days ago", "an hour ago"
  const rel = lower.match(RELATIVE_RE);
  if (rel) {
    const val = /^\d+$/.test(rel[1]) ? Number(rel[1]) : 1;
    const unit = rel[2];
    let deltaMs = 0;
    let precision: TimestampPrecision = "hour";
    if (unit === "ms" || unit.startsWith("millisecond")) {
      deltaMs = val;
      precision = "millisecond";
    } else if (unit === "s" || unit.startsWith("sec")) {
      deltaMs = val * 1000;
      precision = "second";
    } else if (unit === "mo" || unit === "mos" || unit.startsWith("month")) {
      deltaMs = val * 30 * 86_400_000;
      precision = "day";
    } else if (unit === "m" || unit.startsWith("min")) {
      deltaMs = val * 60_000;
      precision = "minute";
    } else if (unit === "h" || unit.startsWith("hr") || unit.startsWith("hour")) {
      deltaMs = val * 3_600_000;
      precision = "hour";
    } else if (unit === "d" || unit.startsWith("day")) {
      deltaMs = val * 86_400_000;
      precision = "day";
    } else if (unit === "w" || unit.startsWith("wk") || unit.startsWith("week")) {
      deltaMs = val * 7 * 86_400_000;
      precision = "day";
    } else if (unit === "y" || unit.startsWith("yr") || unit.startsWith("year")) {
      deltaMs = val * 365 * 86_400_000;
      precision = "day";
    }
    return { publishedAt: new Date(nowMs - deltaMs).toISOString(), precision };
  }

  // Fallback general Date.parse
  const parsed = Date.parse(text);
  if (!Number.isNaN(parsed)) {
    const hasTime = /\d{1,2}:\d{2}/.test(text);
    return {
      publishedAt: new Date(parsed).toISOString(),
      precision: hasTime ? "second" : "day",
    };
  }

  return { publishedAt: null, precision: "unknown" };
}

export const FRESHNESS_WINDOW_MS: Record<Exclude<FreshnessWindow, "custom" | "all">, number> = {
  lt_1s: 1_000,
  lt_10s: 10_000,
  lt_1m: 60_000,
  lt_5m: 5 * 60_000,
  lt_15m: 15 * 60_000,
  lt_1h: 3_600_000,
  lt_6h: 6 * 3_600_000,
  lt_24h: 24 * 3_600_000,
  lt_7d: 7 * 24 * 3_600_000,
};

/**
 * How coarse a timestamp is. A "day" precision date ("posted today", "2026-11-25") cannot prove
 * that a job is under an hour old, so it only qualifies for windows at least that wide.
 */
const PRECISION_GRAIN_MS: Record<TimestampPrecision, number> = {
  millisecond: 1,
  second: 1_000,
  minute: 60_000,
  hour: 3_600_000,
  day: 86_400_000,
  unknown: Number.POSITIVE_INFINITY,
};

export function matchesFreshnessWindow(
  item: { publishedAt: string | null; firstSeenAt: string; timestampPrecision?: TimestampPrecision },
  window: FreshnessWindow,
  mode: TimestampMode,
  nowMs: number = Date.now(),
  customSinceIso?: string,
  customUntilIso?: string
): boolean {
  if (window === "all") return true;

  const pubMs = item.publishedAt ? Date.parse(item.publishedAt) : NaN;
  const detMs = Date.parse(item.firstSeenAt);
  // "Either" uses the posted time when the source gave one; first-seen is only a stand-in for
  // jobs without any posted date, so it can never make an old posting look new.
  const ms =
    mode === "published" ? pubMs : mode === "detected" ? detMs : Number.isNaN(pubMs) ? detMs : pubMs;
  const usesPublished = mode === "published" || (mode === "either" && !Number.isNaN(pubMs));

  if (window === "custom") {
    const since = customSinceIso ? Date.parse(customSinceIso) : Number.NEGATIVE_INFINITY;
    const until = customUntilIso ? Date.parse(customUntilIso) : Number.POSITIVE_INFINITY;
    return !Number.isNaN(ms) && ms >= since && ms <= until;
  }

  const maxAgeMs = FRESHNESS_WINDOW_MS[window];
  if (Number.isNaN(ms)) return false;
  if (usesPublished) {
    const grain = PRECISION_GRAIN_MS[item.timestampPrecision ?? "second"];
    if (grain > maxAgeMs) return false;
  }
  const age = nowMs - ms;
  return age <= maxAgeMs && age >= -5_000;
}

export function formatLiveAge(iso: string | null, nowMs: number = Date.now()): string {
  if (!iso) return "Unknown";
  const ts = Date.parse(iso);
  if (Number.isNaN(ts)) return "Unknown";
  const diffMs = Math.max(0, nowMs - ts);
  if (diffMs < 1_000) return `${diffMs}ms ago`;
  if (diffMs < 60_000) return `${(diffMs / 1_000).toFixed(diffMs < 10_000 ? 1 : 0)}s ago`;
  if (diffMs < 3_600_000) return `${Math.floor(diffMs / 60_000)}m ago`;
  if (diffMs < 86_400_000) return `${Math.floor(diffMs / 3_600_000)}h ago`;
  return `${Math.floor(diffMs / 86_400_000)}d ago`;
}

/** Posted age that never shows more precision than the source gave ("today", not "3.2s ago"). */
export function formatPostedAge(
  iso: string | null,
  precision: TimestampPrecision,
  nowMs: number = Date.now()
): string {
  if (!iso) return "Unknown";
  const ts = Date.parse(iso);
  if (Number.isNaN(ts)) return "Unknown";
  const diffMs = Math.max(0, nowMs - ts);
  if (precision === "day") {
    const days = Math.floor(diffMs / 86_400_000);
    return days === 0 ? "today" : days === 1 ? "1d ago" : `${days}d ago`;
  }
  if (precision === "hour" && diffMs < 3_600_000) return "< 1h ago";
  if (precision === "minute" && diffMs < 60_000) return "< 1m ago";
  return formatLiveAge(iso, nowMs);
}

const UNIT_MS: Record<string, number> = {
  s: 1000,
  m: 60_000,
  h: 3_600_000,
  d: 86_400_000,
  w: 604_800_000,
  mo: 30 * 86_400_000,
  y: 365 * 86_400_000,
};

function unitKey(raw: string): keyof typeof UNIT_MS {
  const u = raw.toLowerCase();
  if (u.startsWith("sec") || u === "s") return "s";
  if (u.startsWith("mo")) return "mo";
  if (u.startsWith("min") || u === "m") return "m";
  if (u.startsWith("h")) return "h";
  if (u.startsWith("d")) return "d";
  if (u.startsWith("y")) return "y";
  return "w";
}

/** Smallest preset window that fully covers `ms`, or "all" when it is larger than 7 days. */
export function windowForDuration(ms: number): FreshnessWindow {
  const entries = Object.entries(FRESHNESS_WINDOW_MS) as [FreshnessWindow, number][];
  entries.sort((a, b) => a[1] - b[1]);
  for (const [window, windowMs] of entries) {
    if (ms <= windowMs) return window;
  }
  return "all";
}

export interface FreshnessIntent {
  window: FreshnessWindow;
  matched: string;
  /** Set for spans wider than the presets ("last 2 weeks"); callers turn it into a custom range. */
  durationMs?: number;
}

function intentForDuration(ms: number, matched: string): FreshnessIntent {
  const window = windowForDuration(ms);
  return window === "all" ? { window: "custom", matched, durationMs: ms } : { window, matched };
}

const UNIT_WORDS = "seconds?|secs?|minutes?|mins?|hours?|hrs?|days?|weeks?|months?|years?";

/**
 * Understands natural recency phrases such as "last hour", "past 24 hours",
 * "posted in the last 5 minutes", "< 1 sec", "3 days ago", "last 2 weeks", "today",
 * "this week", "realtime". Returns the matched text so callers can strip it from free-text search.
 */
export function parseFreshnessFromText(text: string): FreshnessIntent | null {
  const lower = text.toLowerCase();

  const realtime = lower.match(/\b(real[\s-]?time|right now|just now|instant(?:ly)?|live)\b/);
  if (realtime) return { window: "lt_1s", matched: realtime[0] };

  const symbolic = lower.match(
    new RegExp(`(?:<|under|less than|within|newer than)\\s*(\\d+(?:\\.\\d+)?)\\s*(${UNIT_WORDS})\\b`)
  );
  const relative = lower.match(
    new RegExp(`\\b(?:in the\\s+|in\\s+)?(?:last|past)\\s+(?:(\\d+(?:\\.\\d+)?|a|one|two|three)\\s*)?(${UNIT_WORDS})\\b`)
  );
  const ago = lower.match(new RegExp(`\\b(\\d+(?:\\.\\d+)?)\\s*(${UNIT_WORDS})\\s+ago\\b`));
  const shortForm = lower.match(/(?:<|under)\s*(\d+)\s*(s|m|h|d|w)\b/);

  const hit = symbolic || relative || ago;
  if (hit) {
    const words: Record<string, number> = { a: 1, one: 1, two: 2, three: 3 };
    const amount = hit[1] ? (words[hit[1]] ?? Number(hit[1])) : 1;
    return intentForDuration(amount * UNIT_MS[unitKey(hit[2])], hit[0]);
  }
  if (shortForm) {
    return intentForDuration(Number(shortForm[1]) * UNIT_MS[shortForm[2]], shortForm[0]);
  }

  const today = lower.match(/\b(today|last day|past day|24\s*h(?:ours?|rs?)?)\b/);
  if (today) return { window: "lt_24h", matched: today[0] };
  const week = lower.match(/\b(this week|last week|past week)\b/);
  if (week) return { window: "lt_7d", matched: week[0] };
  const month = lower.match(/\b(this month|last month|past month)\b/);
  if (month) return intentForDuration(UNIT_MS.mo, month[0]);

  return null;
}
