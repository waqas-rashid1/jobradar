import { randomUUID } from "node:crypto";
import { z } from "zod";
import { getSql, nowIso, type Row } from "@/lib/db/sql";
import { badRequest, conflict, forbiddenError, notFound } from "@/lib/work/errors";
import { normalizeUrlKey } from "@/lib/work/url-key";
import { buildDashboard } from "@/lib/work/stats";
import { canViewUser, getUserById, toPublicUser, visibleUserIds } from "@/lib/work/users";
import {
  APP_STATUSES,
  type AppStatus,
  type ApplicationEvent,
  type ApplicationRecord,
  type DashboardStats,
  type DuplicateGroup,
  type EventType,
  type PublicUser,
  type TeamMemberSummary,
} from "@/types/work";

const isoDate = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, "Use the date format YYYY-MM-DD")
  .refine((v) => !Number.isNaN(Date.parse(v)), "That date does not exist");

const httpUrl = z
  .string()
  .max(2048)
  .refine((v) => v === "" || /^https?:\/\//i.test(v), "Links must start with http:// or https://");

export const ApplicationInputSchema = z.object({
  title: z.string().trim().min(2, "Enter the job title").max(300),
  company: z.string().trim().min(1, "Enter the company").max(200),
  location: z.string().trim().max(300).default(""),
  source: z.string().trim().max(100).default(""),
  sourceUrl: httpUrl.default(""),
  applyUrl: httpUrl.default(""),
  jobId: z.string().max(300).nullish(),
  status: z.enum(APP_STATUSES).default("saved"),
  appliedOn: isoDate.nullish(),
  deadline: isoDate.nullish(),
  notes: z.string().max(10_000).default(""),
  coverLetter: z.string().max(20_000).default(""),
  documentId: z.string().max(100).nullish(),
});
export type ApplicationInput = z.input<typeof ApplicationInputSchema>;

/**
 * Same fields, all optional, and no defaults: a default would silently reset every field the caller
 * did not mention (zod applies defaults inside `.partial()`).
 */
export const ApplicationPatchSchema = z.object({
  title: ApplicationInputSchema.shape.title.optional(),
  company: ApplicationInputSchema.shape.company.optional(),
  location: z.string().trim().max(300).optional(),
  source: z.string().trim().max(100).optional(),
  sourceUrl: httpUrl.optional(),
  applyUrl: httpUrl.optional(),
  jobId: z.string().max(300).nullish(),
  status: z.enum(APP_STATUSES).optional(),
  appliedOn: isoDate.nullish(),
  deadline: isoDate.nullish(),
  notes: z.string().max(10_000).optional(),
  coverLetter: z.string().max(20_000).optional(),
  documentId: z.string().max(100).nullish(),
});
export type ApplicationPatch = z.input<typeof ApplicationPatchSchema>;

const today = () => nowIso().slice(0, 10);

function toApplication(row: Row): ApplicationRecord {
  return {
    id: String(row.id),
    userId: String(row.user_id),
    userName: String(row.user_name ?? ""),
    title: String(row.title),
    company: String(row.company),
    location: String(row.location ?? ""),
    source: String(row.source ?? ""),
    sourceUrl: String(row.source_url ?? ""),
    applyUrl: String(row.apply_url ?? ""),
    urlKey: row.url_key ? String(row.url_key) : "",
    jobId: row.job_id ? String(row.job_id) : null,
    status: String(row.status) as AppStatus,
    appliedOn: row.applied_on ? String(row.applied_on) : null,
    deadline: row.deadline ? String(row.deadline) : null,
    notes: String(row.notes ?? ""),
    coverLetter: String(row.cover_letter ?? ""),
    documentId: row.document_id ? String(row.document_id) : null,
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at),
  };
}

function toEvent(row: Row): ApplicationEvent {
  return {
    id: String(row.id),
    applicationId: String(row.application_id),
    actorId: String(row.actor_id),
    actorName: String(row.actor_name ?? ""),
    type: String(row.type) as EventType,
    fromStatus: row.from_status ? (String(row.from_status) as AppStatus) : null,
    toStatus: row.to_status ? (String(row.to_status) as AppStatus) : null,
    note: String(row.note ?? ""),
    createdAt: String(row.created_at),
  };
}

const SELECT_APPS = `SELECT a.*, u.name AS user_name FROM applications a JOIN users u ON u.id = a.user_id`;

async function loadApplication(id: string): Promise<ApplicationRecord> {
  const db = await getSql();
  const rows = await db.query(`${SELECT_APPS} WHERE a.id = ?`, [id]);
  if (!rows[0]) throw notFound("That application no longer exists.");
  return toApplication(rows[0]);
}

async function assertCanSee(actor: PublicUser, app: ApplicationRecord) {
  if (!(await canViewUser(actor, app.userId))) throw forbiddenError();
}

function assertCanEdit(actor: PublicUser, app: ApplicationRecord) {
  if (actor.role !== "admin" && app.userId !== actor.id) {
    throw forbiddenError("Only the owner or an admin can change an application. Managers can leave comments.");
  }
}

async function assertDocumentOwnedBy(documentId: string | null | undefined, ownerId: string) {
  if (!documentId) return;
  const db = await getSql();
  const rows = await db.query(`SELECT id FROM documents WHERE id = ? AND user_id = ?`, [documentId, ownerId]);
  if (rows.length === 0) throw badRequest("That document is not in this person's library.");
}

function eventStatement(app: string, actor: string, type: EventType, from: AppStatus | null, to: AppStatus | null, note = "") {
  return {
    sql: `INSERT INTO application_events (id, application_id, actor_id, type, from_status, to_status, note, created_at)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    args: [randomUUID(), app, actor, type, from, to, note, nowIso()],
  };
}

export interface CreateResult {
  application: ApplicationRecord;
  /** False when this person already tracks that link; the existing record is returned untouched. */
  created: boolean;
  /** How many other people in the company track the same job. */
  othersCount: number;
  /** Who they are. Only filled in for managers and admins. */
  others: { userId: string; userName: string; status: AppStatus }[];
}

async function otherTrackers(actor: PublicUser, urlKey: string): Promise<Pick<CreateResult, "othersCount" | "others">> {
  if (!urlKey) return { othersCount: 0, others: [] };
  const db = await getSql();
  const rows = await db.query(
    `SELECT a.user_id, a.status, u.name AS user_name FROM applications a JOIN users u ON u.id = a.user_id
     WHERE a.url_key = ? AND a.user_id <> ?`,
    [urlKey, actor.id]
  );
  const others =
    actor.role === "member"
      ? []
      : rows.map((r) => ({ userId: String(r.user_id), userName: String(r.user_name), status: String(r.status) as AppStatus }));
  return { othersCount: rows.length, others };
}

export async function createApplication(actor: PublicUser, rawInput: ApplicationInput, ownerId = actor.id): Promise<CreateResult> {
  if (ownerId !== actor.id && actor.role !== "admin") throw forbiddenError();
  const input = ApplicationInputSchema.parse(rawInput);
  const urlKey = normalizeUrlKey(input.applyUrl) || normalizeUrlKey(input.sourceUrl);
  const db = await getSql();

  if (urlKey) {
    const existing = await db.query(`${SELECT_APPS} WHERE a.user_id = ? AND a.url_key = ?`, [ownerId, urlKey]);
    if (existing[0]) {
      return { application: toApplication(existing[0]), created: false, ...(await otherTrackers(actor, urlKey)) };
    }
  }
  await assertDocumentOwnedBy(input.documentId, ownerId);

  const id = randomUUID();
  const now = nowIso();
  const appliedOn = input.status !== "saved" ? (input.appliedOn ?? today()) : (input.appliedOn ?? null);
  try {
    await db.batch([
      {
        sql: `INSERT INTO applications (id, user_id, title, company, location, source, source_url, apply_url, url_key, job_id,
                status, applied_on, deadline, notes, cover_letter, document_id, created_at, updated_at)
              VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        args: [
          id, ownerId, input.title, input.company, input.location, input.source, input.sourceUrl, input.applyUrl,
          urlKey || null, input.jobId ?? null, input.status, appliedOn, input.deadline ?? null, input.notes,
          input.coverLetter, input.documentId ?? null, now, now,
        ],
      },
      eventStatement(id, actor.id, "created", null, input.status),
    ]);
  } catch (err) {
    // Two quick clicks can race past the check above; the unique index is the real guard.
    if (/unique|constraint|duplicate/i.test(String(err))) throw conflict("You already track that job.");
    throw err;
  }
  return { application: await loadApplication(id), created: true, ...(await otherTrackers(actor, urlKey)) };
}

export async function listApplications(
  actor: PublicUser,
  opts: { userId?: string; scope?: "mine" | "team" } = {}
): Promise<ApplicationRecord[]> {
  const db = await getSql();
  if (opts.userId && opts.userId !== actor.id) {
    if (!(await canViewUser(actor, opts.userId))) throw forbiddenError();
    return (await db.query(`${SELECT_APPS} WHERE a.user_id = ? ORDER BY a.updated_at DESC`, [opts.userId])).map(toApplication);
  }
  if (opts.scope === "team") {
    const ids = await visibleUserIds(actor);
    if (ids === "all") return (await db.query(`${SELECT_APPS} ORDER BY a.updated_at DESC`)).map(toApplication);
    return (
      await db.query(`${SELECT_APPS} WHERE a.user_id IN (${ids.map(() => "?").join(",")}) ORDER BY a.updated_at DESC`, ids)
    ).map(toApplication);
  }
  return (await db.query(`${SELECT_APPS} WHERE a.user_id = ? ORDER BY a.updated_at DESC`, [actor.id])).map(toApplication);
}

export async function getApplication(actor: PublicUser, id: string) {
  const app = await loadApplication(id);
  await assertCanSee(actor, app);
  const db = await getSql();
  const events = (
    await db.query(
      `SELECT e.*, u.name AS actor_name FROM application_events e JOIN users u ON u.id = e.actor_id
       WHERE e.application_id = ? ORDER BY e.created_at, e.id`,
      [id]
    )
  ).map(toEvent);
  return { application: app, events };
}

export async function updateApplication(actor: PublicUser, id: string, rawPatch: ApplicationPatch): Promise<ApplicationRecord> {
  const patch = ApplicationPatchSchema.parse(rawPatch);
  const app = await loadApplication(id);
  assertCanEdit(actor, app);

  const sets: string[] = [];
  const args: unknown[] = [];
  const set = (col: string, value: unknown) => {
    sets.push(`${col} = ?`);
    args.push(value);
  };

  if (patch.title !== undefined) set("title", patch.title);
  if (patch.company !== undefined) set("company", patch.company);
  if (patch.location !== undefined) set("location", patch.location);
  if (patch.source !== undefined) set("source", patch.source);
  if (patch.sourceUrl !== undefined) set("source_url", patch.sourceUrl);
  if (patch.applyUrl !== undefined) set("apply_url", patch.applyUrl);
  if (patch.applyUrl !== undefined || patch.sourceUrl !== undefined) {
    const urlKey = normalizeUrlKey(patch.applyUrl ?? app.applyUrl) || normalizeUrlKey(patch.sourceUrl ?? app.sourceUrl);
    if (urlKey !== app.urlKey) {
      if (urlKey) {
        const db = await getSql();
        const clash = await db.query(`SELECT id FROM applications WHERE user_id = ? AND url_key = ? AND id <> ?`, [app.userId, urlKey, id]);
        if (clash.length > 0) throw conflict("That link is already tracked in another application.");
      }
      set("url_key", urlKey || null);
    }
  }
  if (patch.deadline !== undefined) set("deadline", patch.deadline ?? null);
  if (patch.notes !== undefined) set("notes", patch.notes);
  if (patch.coverLetter !== undefined) set("cover_letter", patch.coverLetter);
  if (patch.documentId !== undefined) {
    await assertDocumentOwnedBy(patch.documentId, app.userId);
    set("document_id", patch.documentId ?? null);
  }
  if (patch.appliedOn !== undefined) set("applied_on", patch.appliedOn ?? null);

  const statements: { sql: string; args: unknown[] }[] = [];
  if (patch.status !== undefined && patch.status !== app.status) {
    set("status", patch.status);
    if (patch.status !== "saved" && !app.appliedOn && patch.appliedOn === undefined) set("applied_on", today());
    statements.push(eventStatement(id, actor.id, "status", app.status, patch.status));
  }
  if (sets.length === 0) return app;

  set("updated_at", nowIso());
  statements.unshift({ sql: `UPDATE applications SET ${sets.join(", ")} WHERE id = ?`, args: [...args, id] });
  try {
    await (await getSql()).batch(statements);
  } catch (err) {
    if (/unique|constraint|duplicate/i.test(String(err))) throw conflict("That link is already tracked in another application.");
    throw err;
  }
  return loadApplication(id);
}

export async function deleteApplication(actor: PublicUser, id: string): Promise<void> {
  const app = await loadApplication(id);
  assertCanEdit(actor, app);
  await (await getSql()).batch([
    { sql: `DELETE FROM application_events WHERE application_id = ?`, args: [id] },
    { sql: `DELETE FROM applications WHERE id = ?`, args: [id] },
  ]);
}

export async function addComment(actor: PublicUser, id: string, noteRaw: string): Promise<ApplicationEvent[]> {
  const note = noteRaw.trim();
  if (note.length === 0 || note.length > 2000) throw badRequest("Write a comment of up to 2000 characters.");
  const app = await loadApplication(id);
  await assertCanSee(actor, app);
  const db = await getSql();
  await db.batch([
    eventStatement(id, actor.id, "comment", null, null, note),
    // A new comment is activity: it also keeps the application off the "stale" list.
    { sql: `UPDATE applications SET updated_at = ? WHERE id = ?`, args: [nowIso(), id] },
  ]);
  return (await getApplication(actor, id)).events;
}

async function eventsFor(applicationIds: string[]): Promise<ApplicationEvent[]> {
  if (applicationIds.length === 0) return [];
  const db = await getSql();
  const out: ApplicationEvent[] = [];
  for (let i = 0; i < applicationIds.length; i += 200) {
    const chunk = applicationIds.slice(i, i + 200);
    const rows = await db.query(
      `SELECT e.*, '' AS actor_name FROM application_events e WHERE e.application_id IN (${chunk.map(() => "?").join(",")})`,
      chunk
    );
    out.push(...rows.map(toEvent));
  }
  return out;
}

export async function getDashboard(actor: PublicUser, userId?: string, now = new Date()): Promise<{ user: PublicUser; stats: DashboardStats }> {
  const targetId = userId ?? actor.id;
  if (!(await canViewUser(actor, targetId))) throw forbiddenError();
  const user = await getUserById(targetId);
  if (!user) throw notFound("That person no longer exists.");
  const apps = await listApplications(actor, { userId: targetId });
  const events = await eventsFor(apps.map((a) => a.id));
  return { user, stats: buildDashboard(apps, events, user.weeklyGoal, now) };
}

export async function getTeamOverview(
  actor: PublicUser,
  now = new Date()
): Promise<{ members: TeamMemberSummary[]; duplicates: DuplicateGroup[]; totals: DashboardStats }> {
  if (actor.role === "member") throw forbiddenError("Only managers and admins can see the team.");
  const db = await getSql();
  const ids = await visibleUserIds(actor);
  const userRows =
    ids === "all"
      ? await db.query(`SELECT * FROM users WHERE active = 1 ORDER BY name`)
      : await db.query(`SELECT * FROM users WHERE active = 1 AND id IN (${ids.map(() => "?").join(",")}) ORDER BY name`, ids);
  // The people being tracked: BD / User accounts. A manager's own work is not part of "their team".
  const users = userRows.map(toPublicUser).filter((u) => u.role === "member");

  const apps = await listApplications(actor, { scope: "team" });
  const events = await eventsFor(apps.map((a) => a.id));
  const memberIds = new Set(users.map((u) => u.id));
  const teamApps = apps.filter((a) => memberIds.has(a.userId));

  const eventsByApp = new Map<string, ApplicationEvent[]>();
  for (const e of events) eventsByApp.set(e.applicationId, [...(eventsByApp.get(e.applicationId) ?? []), e]);
  const eventsOf = (list: ApplicationRecord[]) => list.flatMap((a) => eventsByApp.get(a.id) ?? []);

  const members: TeamMemberSummary[] = users.map((user) => {
    const mine = teamApps.filter((a) => a.userId === user.id);
    const mineEvents = eventsOf(mine);
    const stats = buildDashboard(mine, mineEvents, user.weeklyGoal, now);
    const last = mine.map((a) => a.updatedAt).sort().pop() ?? null;
    return {
      user,
      total: mine.length,
      byStatus: stats.byStatus,
      appliedThisWeek: stats.week.applied,
      weeklyGoal: user.weeklyGoal,
      goalPercent: stats.week.percent,
      interviewRate: stats.insights.interviewRate,
      lastActivityAt: last,
    };
  });

  // The same job tracked by more than one person: wasted effort or a conflict worth a look.
  const byKey = new Map<string, ApplicationRecord[]>();
  for (const a of teamApps) {
    if (!a.urlKey) continue;
    byKey.set(a.urlKey, [...(byKey.get(a.urlKey) ?? []), a]);
  }
  const duplicates: DuplicateGroup[] = [];
  for (const [urlKey, list] of byKey) {
    if (new Set(list.map((a) => a.userId)).size < 2) continue;
    duplicates.push({
      urlKey,
      title: list[0].title,
      company: list[0].company,
      people: list.map((a) => ({ userId: a.userId, userName: a.userName, status: a.status })),
    });
  }

  const totals = buildDashboard(teamApps, eventsOf(teamApps), members.reduce((s, m) => s + m.weeklyGoal, 0), now);
  return { members, duplicates, totals };
}
