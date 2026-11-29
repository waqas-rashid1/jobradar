import {
  APP_STATUSES,
  type AppStatus,
  type ApplicationEvent,
  type ApplicationRecord,
  type DashboardStats,
} from "@/types/work";

const DAY_MS = 86_400_000;
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const MONTH_NAMES = [
  "January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December",
];

const REACHED_INTERVIEW: AppStatus[] = ["interview", "offer", "joined"];
const REACHED_OFFER: AppStatus[] = ["offer", "joined"];
const REPLIES: AppStatus[] = ["interview", "offer", "joined", "rejected"];

export const emptyStatusCounts = (): Record<AppStatus, number> =>
  Object.fromEntries(APP_STATUSES.map((s) => [s, 0])) as Record<AppStatus, number>;

export function dayKey(date: Date): string {
  return date.toISOString().slice(0, 10);
}

/** Whole days from `from` (YYYY-MM-DD or ISO) to `to`, never negative. */
function daysBetween(from: string, to: string): number {
  return Math.max(0, (Date.parse(to) - Date.parse(from)) / DAY_MS);
}

const pct = (part: number, whole: number): number | null => (whole > 0 ? Math.round((part / whole) * 1000) / 10 : null);

/** True when the application is, or at some point was, at one of the given stages. */
function reached(app: ApplicationRecord, stages: AppStatus[], eventsByApp: Map<string, ApplicationEvent[]>): boolean {
  if (stages.includes(app.status)) return true;
  return (eventsByApp.get(app.id) ?? []).some((e) => e.toStatus && stages.includes(e.toStatus));
}

/** An application counts as sent once it left "saved". */
const wasSent = (a: ApplicationRecord) => a.status !== "saved";

export function appliedDate(a: ApplicationRecord): string {
  return a.appliedOn || a.createdAt.slice(0, 10);
}

export function buildDashboard(
  apps: ApplicationRecord[],
  events: ApplicationEvent[],
  weeklyGoal: number,
  now: Date = new Date()
): DashboardStats {
  const eventsByApp = new Map<string, ApplicationEvent[]>();
  for (const e of events) {
    const list = eventsByApp.get(e.applicationId) ?? [];
    list.push(e);
    eventsByApp.set(e.applicationId, list);
  }

  const byStatus = emptyStatusCounts();
  for (const a of apps) byStatus[a.status] += 1;

  const sent = apps.filter(wasSent);
  const interviews = sent.filter((a) => reached(a, REACHED_INTERVIEW, eventsByApp)).length;
  const offers = sent.filter((a) => reached(a, REACHED_OFFER, eventsByApp)).length;
  const joined = sent.filter((a) => a.status === "joined").length;

  const funnel = [
    { label: "Applied", count: sent.length, rateFromPrevious: null as number | null },
    { label: "Interview", count: interviews, rateFromPrevious: pct(interviews, sent.length) },
    { label: "Offer", count: offers, rateFromPrevious: pct(offers, interviews) },
    { label: "Joined", count: joined, rateFromPrevious: pct(joined, offers) },
  ];

  // Applications sent per month (last 12) and per day (last 14).
  const monthly: DashboardStats["monthly"] = [];
  for (let i = 11; i >= 0; i--) {
    const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - i, 1));
    const month = `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
    monthly.push({ month, label: MONTHS[d.getUTCMonth()], count: 0 });
  }
  const monthIndex = new Map(monthly.map((m, i) => [m.month, i]));
  const daily: DashboardStats["daily"] = [];
  for (let i = 13; i >= 0; i--) daily.push({ date: dayKey(new Date(now.getTime() - i * DAY_MS)), count: 0 });
  const dayIndex = new Map(daily.map((d, i) => [d.date, i]));

  const monthTotals = new Map<string, number>();
  for (const a of sent) {
    const day = appliedDate(a);
    const mi = monthIndex.get(day.slice(0, 7));
    if (mi !== undefined) monthly[mi].count += 1;
    const di = dayIndex.get(day);
    if (di !== undefined) daily[di].count += 1;
    monthTotals.set(day.slice(0, 7), (monthTotals.get(day.slice(0, 7)) ?? 0) + 1);
  }

  // Last 7 days (today and the six before) against the weekly goal.
  const weekStart = dayKey(new Date(now.getTime() - 6 * DAY_MS));
  const appliedWeek = sent.filter((a) => appliedDate(a) >= weekStart).length;

  // Time to first reply, from the status history.
  const replyDays: number[] = [];
  for (const a of sent) {
    const first = (eventsByApp.get(a.id) ?? [])
      .filter((e) => e.type === "status" && e.fromStatus === "applied" && e.toStatus && REPLIES.includes(e.toStatus))
      .sort((x, y) => x.createdAt.localeCompare(y.createdAt))[0];
    if (first) replyDays.push(daysBetween(appliedDate(a), first.createdAt.slice(0, 10)));
  }

  // Best source by interview rate, only counting sources with a meaningful sample.
  const bySource = new Map<string, { total: number; interviews: number }>();
  for (const a of sent) {
    const source = a.source.trim();
    if (!source) continue;
    const row = bySource.get(source) ?? { total: 0, interviews: 0 };
    row.total += 1;
    if (reached(a, REACHED_INTERVIEW, eventsByApp)) row.interviews += 1;
    bySource.set(source, row);
  }
  let bestSource: DashboardStats["insights"]["bestSource"] = null;
  for (const [source, row] of bySource) {
    if (row.total < 3) continue;
    const rate = row.interviews / row.total;
    if (!bestSource || rate > bestSource.interviewRate || (rate === bestSource.interviewRate && row.total > bestSource.applications)) {
      bestSource = { source, interviewRate: Math.round(rate * 1000) / 10, applications: row.total };
    }
  }

  let mostActiveMonth: string | null = null;
  let top = 0;
  for (const [month, count] of monthTotals) {
    if (count > top) {
      top = count;
      mostActiveMonth = `${MONTH_NAMES[Number(month.slice(5, 7)) - 1]} ${month.slice(0, 4)}`;
    }
  }

  const today = dayKey(now);
  const upcomingDeadlines = apps
    .filter((a) => a.status === "saved" && a.deadline && daysBetween(today, a.deadline) <= 14)
    .map((a) => ({
      id: a.id,
      title: a.title,
      company: a.company,
      deadline: a.deadline!,
      daysLeft: Math.round((Date.parse(a.deadline!) - Date.parse(today)) / DAY_MS),
      status: a.status,
    }))
    .filter((d) => d.daysLeft <= 14)
    .sort((a, b) => a.daysLeft - b.daysLeft)
    .slice(0, 6);

  const stale = apps
    .filter((a) => a.status === "applied" && now.getTime() - Date.parse(a.updatedAt) > 14 * DAY_MS)
    .map((a) => ({
      id: a.id,
      title: a.title,
      company: a.company,
      daysSinceUpdate: Math.floor((now.getTime() - Date.parse(a.updatedAt)) / DAY_MS),
    }))
    .sort((a, b) => b.daysSinceUpdate - a.daysSinceUpdate)
    .slice(0, 6);

  return {
    total: apps.length,
    byStatus,
    funnel,
    monthly,
    daily,
    week: {
      applied: appliedWeek,
      goal: weeklyGoal,
      percent: weeklyGoal > 0 ? Math.min(100, Math.round((appliedWeek / weeklyGoal) * 100)) : 0,
    },
    insights: {
      mostActiveMonth,
      avgDaysToFirstReply: replyDays.length ? Math.round((replyDays.reduce((s, d) => s + d, 0) / replyDays.length) * 10) / 10 : null,
      bestSource,
      interviewRate: pct(interviews, sent.length),
      offerRate: pct(offers, sent.length),
    },
    upcomingDeadlines,
    stale,
  };
}
