/** Shared types for the multi-user work system (users, applications, documents, team stats). */

export const ROLES = ["admin", "manager", "member"] as const;
export type Role = (typeof ROLES)[number];

export const ROLE_LABELS: Record<Role, string> = {
  admin: "Admin",
  manager: "Manager",
  member: "BD / User",
};

/** Pipeline order. "saved" is the wishlist: found a job, not applied yet. */
export const APP_STATUSES = ["saved", "applied", "interview", "offer", "joined", "rejected", "dropped"] as const;
export type AppStatus = (typeof APP_STATUSES)[number];

export const STATUS_LABELS: Record<AppStatus, string> = {
  saved: "Saved",
  applied: "Applied",
  interview: "Interview",
  offer: "Offer",
  joined: "Joined",
  rejected: "Rejected",
  dropped: "Dropped",
};

export interface PublicUser {
  id: string;
  email: string;
  name: string;
  role: Role;
  active: boolean;
  /** The manager this person reports to (only meaningful for members). */
  managerId: string | null;
  /** Applications a member is expected to send each week. */
  weeklyGoal: number;
  /** Comma or line separated skills used to score job matches. */
  skills: string;
  mustChangePassword: boolean;
  createdAt: string;
  lastLoginAt: string | null;
}

export interface ApplicationRecord {
  id: string;
  userId: string;
  userName: string;
  title: string;
  company: string;
  location: string;
  source: string;
  sourceUrl: string;
  applyUrl: string;
  /** Normalized link used to spot duplicates. Empty for hand-typed entries without a link. */
  urlKey: string;
  /** The JobsRadar listing this came from, when it came from search. */
  jobId: string | null;
  status: AppStatus;
  appliedOn: string | null;
  deadline: string | null;
  notes: string;
  coverLetter: string;
  documentId: string | null;
  createdAt: string;
  updatedAt: string;
}

export type EventType = "created" | "status" | "edited" | "comment";

export interface ApplicationEvent {
  id: string;
  applicationId: string;
  actorId: string;
  actorName: string;
  type: EventType;
  fromStatus: AppStatus | null;
  toStatus: AppStatus | null;
  note: string;
  createdAt: string;
}

export type DocumentType = "Resume" | "Cover Letter" | "Portfolio" | "Other";
export const DOCUMENT_TYPES: DocumentType[] = ["Resume", "Cover Letter", "Portfolio", "Other"];

export interface DocumentMeta {
  id: string;
  userId: string;
  userName: string;
  title: string;
  docType: DocumentType;
  companyTag: string;
  roleTag: string;
  filename: string;
  mime: string;
  size: number;
  createdAt: string;
}

export interface StatusCount {
  status: AppStatus;
  count: number;
}

export interface DashboardStats {
  total: number;
  byStatus: Record<AppStatus, number>;
  /** applied+interview+offer+joined etc. over the whole history. */
  funnel: { label: string; count: number; rateFromPrevious: number | null }[];
  /** Applications created per month for the last 12 months, oldest first. */
  monthly: { month: string; label: string; count: number }[];
  /** Applications sent per day for the last 14 days, oldest first. */
  daily: { date: string; count: number }[];
  week: { applied: number; goal: number; percent: number };
  insights: {
    mostActiveMonth: string | null;
    /** Average days between applying and the first reply (interview, offer, or rejection). */
    avgDaysToFirstReply: number | null;
    /** Source with the best interview rate (needs at least 3 applications there). */
    bestSource: { source: string; interviewRate: number; applications: number } | null;
    interviewRate: number | null;
    offerRate: number | null;
  };
  upcomingDeadlines: { id: string; title: string; company: string; deadline: string; daysLeft: number; status: AppStatus }[];
  stale: { id: string; title: string; company: string; daysSinceUpdate: number }[];
}

export interface TeamMemberSummary {
  user: PublicUser;
  total: number;
  byStatus: Record<AppStatus, number>;
  appliedThisWeek: number;
  weeklyGoal: number;
  goalPercent: number;
  interviewRate: number | null;
  lastActivityAt: string | null;
}

export interface DuplicateGroup {
  urlKey: string;
  title: string;
  company: string;
  people: { userId: string; userName: string; status: AppStatus }[];
}

/** One server-side scrape that saved jobs to the shared database. */
export interface ScrapeRunInfo {
  id: string;
  trigger: "cron" | "auto";
  status: "running" | "ok" | "error";
  startedAt: string;
  finishedAt: string | null;
  /** Jobs the scrape returned. */
  found: number;
  /** Jobs that were not in the shared database before this run. */
  added: number;
  sourcesOk: number;
  sourcesTotal: number;
  error: string | null;
}
