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

export function parseSourceTimestamp(
  raw: string | number | Date | null | undefined,
  nowMs: number = Date.now()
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
    return parseSourceTimestamp(Number(text), nowMs);
  }

  // ISO 8601 full timestamp with time
  if (/^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}/.test(text)) {
    const d = new Date(text);
    if (!Number.isNaN(d.getTime())) {
      const precision: TimestampPrecision = /\.\d+/.test(text)
        ? "millisecond"
        : /:\d{2}(?::\d{2})?/.test(text)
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

  // Relative tokens: "5s", "8m", "2h", "3d", "1w", "2 days ago", "30+ days ago"
  const rel = lower.match(/(\d+)\s*\+?\s*(ms|millisecond|sec|second|s|min|minute|m|hr|hour|h|day|d|wk|week|w|mo|month)\b/);
  if (rel) {
    const val = Number(rel[1]);
    const unit = rel[2];
    let deltaMs = 0;
    let precision: TimestampPrecision = "hour";
    if (unit === "ms" || unit.startsWith("millisecond")) {
      deltaMs = val;
      precision = "millisecond";
    } else if (unit === "s" || unit.startsWith("sec")) {
      deltaMs = val * 1000;
      precision = "second";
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
    } else if (unit === "mo" || unit.startsWith("month")) {
      deltaMs = val * 30 * 86_400_000;
      precision = "day";
    }
    return { publishedAt: new Date(nowMs - deltaMs).toISOString(), precision };
  }

  // Fallback RFC2822 / general Date.parse (e.g., RSS pubDate)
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

export function matchesFreshnessWindow(
  item: { publishedAt: string | null; firstSeenAt: string },
  window: FreshnessWindow,
  mode: TimestampMode,
  nowMs: number = Date.now(),
  customSinceIso?: string,
  customUntilIso?: string
): boolean {
  if (window === "all") return true;

  const pubMs = item.publishedAt ? Date.parse(item.publishedAt) : NaN;
  const detMs = Date.parse(item.firstSeenAt);

  if (window === "custom") {
    const since = customSinceIso ? Date.parse(customSinceIso) : -Infinity;
    const until = customUntilIso ? Date.parse(customUntilIso) : Infinity;
    const check = (ms: number) => !Number.isNaN(ms) && ms >= since && ms <= until;
    if (mode === "published") return check(pubMs);
    if (mode === "detected") return check(detMs);
    return check(pubMs) || check(detMs);
  }

  const maxAgeMs = FRESHNESS_WINDOW_MS[window];
  const within = (ms: number) => !Number.isNaN(ms) && nowMs - ms <= maxAgeMs && nowMs - ms >= -5_000;

  if (mode === "published") return within(pubMs);
  if (mode === "detected") return within(detMs);
  return within(pubMs) || within(detMs);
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

const UNIT_MS: Record<string, number> = {
  s: 1000,
  m: 60_000,
  h: 3_600_000,
  d: 86_400_000,
  w: 604_800_000,
};

function unitKey(raw: string): keyof typeof UNIT_MS {
  const u = raw.toLowerCase();
  if (u.startsWith("sec")) return "s";
  if (u.startsWith("min")) return "m";
  if (u.startsWith("h")) return "h";
  if (u.startsWith("d")) return "d";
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

/**
 * Understands natural recency phrases such as "last hour", "past 24 hours",
 * "posted in the last 5 minutes", "< 1 sec", "3 days ago", "today", "this week",
 * "realtime". Returns the matched text so callers can strip it from free-text search.
 */
export function parseFreshnessFromText(
  text: string
): { window: FreshnessWindow; matched: string } | null {
  const lower = text.toLowerCase();

  const realtime = lower.match(/\b(real[\s-]?time|right now|just now|instant(?:ly)?|live)\b/);
  if (realtime) return { window: "lt_1s", matched: realtime[0] };

  const symbolic = lower.match(
    /(?:<|under|less than|within|newer than)\s*(\d+(?:\.\d+)?)\s*(seconds?|secs?|minutes?|mins?|hours?|hrs?|days?|weeks?)\b/
  );
  const relative = lower.match(
    /\b(?:in the\s+|in\s+)?(?:last|past)\s+(?:(\d+(?:\.\d+)?)\s*)?(seconds?|secs?|minutes?|mins?|hours?|hrs?|days?|weeks?)\b/
  );
  const ago = lower.match(/\b(\d+(?:\.\d+)?)\s*(seconds?|secs?|minutes?|mins?|hours?|hrs?|days?|weeks?)\s+ago\b/);
  const shortForm = lower.match(/(?:<|under)\s*(\d+)\s*(s|m|h|d|w)\b/);

  const hit = symbolic || relative || ago;
  if (hit) {
    const amount = hit[1] ? Number(hit[1]) : 1;
    return { window: windowForDuration(amount * UNIT_MS[unitKey(hit[2])]), matched: hit[0] };
  }
  if (shortForm) {
    return {
      window: windowForDuration(Number(shortForm[1]) * UNIT_MS[shortForm[2]]),
      matched: shortForm[0],
    };
  }

  const today = lower.match(/\b(today|last day|past day|24\s*h(?:ours?|rs?)?)\b/);
  if (today) return { window: "lt_24h", matched: today[0] };
  const week = lower.match(/\b(this week|last week|past week)\b/);
  if (week) return { window: "lt_7d", matched: week[0] };

  return null;
}
