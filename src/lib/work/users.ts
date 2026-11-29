import { createHash, randomBytes, randomUUID } from "node:crypto";
import { getSql, nowIso, type Row } from "@/lib/db/sql";
import {
  generateTempPassword,
  hashPassword,
  passwordProblem,
  verifyAgainstDummy,
  verifyPassword,
} from "@/lib/auth/password";
import { badRequest, conflict, forbiddenError, HttpError, notFound } from "@/lib/work/errors";
import { ROLES, type PublicUser, type Role } from "@/types/work";

const SESSION_DAYS = 14;
const MAX_FAILURES = 8;
const FAILURE_WINDOW_MS = 15 * 60_000;

export function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function toPublicUser(row: Row): PublicUser {
  return {
    id: String(row.id),
    email: String(row.email),
    name: String(row.name),
    role: String(row.role) as Role,
    active: Number(row.active) === 1,
    managerId: row.manager_id ? String(row.manager_id) : null,
    weeklyGoal: Number(row.weekly_goal),
    skills: String(row.skills ?? ""),
    mustChangePassword: Number(row.must_change) === 1,
    createdAt: String(row.created_at),
    lastLoginAt: row.last_login_at ? String(row.last_login_at) : null,
  };
}

/** Runs once per server instance: creates the first admin from ADMIN_EMAIL / ADMIN_PASSWORD. */
type G = typeof globalThis & { __jobsradarReady?: Promise<void> };
export function ensureReady(): Promise<void> {
  const g = globalThis as G;
  if (!g.__jobsradarReady) {
    g.__jobsradarReady = bootstrapAdmin().catch((err) => {
      g.__jobsradarReady = undefined;
      throw err;
    });
  }
  return g.__jobsradarReady;
}

export function resetReadyForTests(): void {
  (globalThis as G).__jobsradarReady = undefined;
}

const BOOTSTRAP_MIN_PASSWORD = 5;

export async function bootstrapAdmin(): Promise<void> {
  const email = normalizeEmail(process.env.ADMIN_EMAIL || "");
  const password = process.env.ADMIN_PASSWORD || "";
  if (!email || !password) return;
  // The env-created admin may use a shorter password than other accounts (set by the site owner).
  if (!EMAIL_RE.test(email) || password.length < BOOTSTRAP_MIN_PASSWORD || password.length > 200) {
    console.warn(`[JobsRadar] ADMIN_EMAIL / ADMIN_PASSWORD are invalid (password needs ${BOOTSTRAP_MIN_PASSWORD}+ characters); admin not created.`);
    return;
  }
  const db = await getSql();
  const existing = await db.query(`SELECT id FROM users WHERE email = ?`, [email]);
  if (existing.length > 0) return; // never overwrite: the admin may have changed the password in the app
  await db.query(
    `INSERT INTO users (id, email, name, role, password_hash, active, weekly_goal, skills, must_change, created_at)
     VALUES (?, ?, ?, 'admin', ?, 1, 10, '', 0, ?)`,
    [randomUUID(), email, (process.env.ADMIN_NAME || "Admin").trim().slice(0, 80) || "Admin", await hashPassword(password), nowIso()]
  );
}

export async function getUserById(id: string): Promise<PublicUser | null> {
  const db = await getSql();
  const rows = await db.query(`SELECT * FROM users WHERE id = ?`, [id]);
  return rows[0] ? toPublicUser(rows[0]) : null;
}

const sha256 = (v: string) => createHash("sha256").update(v).digest("hex");

export async function createSession(userId: string): Promise<{ token: string; expiresAt: Date }> {
  const db = await getSql();
  const token = randomBytes(32).toString("base64url");
  const expiresAt = new Date(Date.now() + SESSION_DAYS * 86_400_000);
  await db.query(`DELETE FROM sessions WHERE expires_at < ?`, [nowIso()]);
  await db.query(`INSERT INTO sessions (id, user_id, created_at, expires_at) VALUES (?, ?, ?, ?)`, [
    sha256(token),
    userId,
    nowIso(),
    expiresAt.toISOString(),
  ]);
  return { token, expiresAt };
}

export async function destroySession(token: string): Promise<void> {
  const db = await getSql();
  await db.query(`DELETE FROM sessions WHERE id = ?`, [sha256(token)]);
}

/** The signed-in person for a session token, or null when it is missing, expired, or deactivated. */
export async function userFromToken(token: string | undefined): Promise<PublicUser | null> {
  if (!token) return null;
  await ensureReady();
  const db = await getSql();
  const rows = await db.query(
    `SELECT u.* FROM sessions s JOIN users u ON u.id = s.user_id
     WHERE s.id = ? AND s.expires_at > ? AND u.active = 1`,
    [sha256(token), nowIso()]
  );
  return rows[0] ? toPublicUser(rows[0]) : null;
}

export async function authenticate(emailInput: string, password: string, ip: string): Promise<PublicUser> {
  await ensureReady();
  const db = await getSql();
  const email = normalizeEmail(emailInput);
  const key = `${email}|${ip}`;

  const failures = await db.query(`SELECT count, first_at FROM login_failures WHERE key = ?`, [key]);
  if (failures[0]) {
    const fresh = Date.now() - Date.parse(String(failures[0].first_at)) < FAILURE_WINDOW_MS;
    if (fresh && Number(failures[0].count) >= MAX_FAILURES) {
      throw new HttpError(429, "Too many failed sign-ins. Wait 15 minutes and try again.");
    }
  }

  const rows = await db.query(`SELECT * FROM users WHERE email = ?`, [email]);
  const row = rows[0];
  const ok = row ? await verifyPassword(password, String(row.password_hash)) : await verifyAgainstDummy(password);

  if (!row || !ok || Number(row.active) !== 1) {
    const stale = !failures[0] || Date.now() - Date.parse(String(failures[0].first_at)) >= FAILURE_WINDOW_MS;
    if (stale) {
      await db.query(`DELETE FROM login_failures WHERE key = ?`, [key]);
      await db.query(`INSERT INTO login_failures (key, count, first_at) VALUES (?, 1, ?)`, [key, nowIso()]);
    } else {
      await db.query(`UPDATE login_failures SET count = count + 1 WHERE key = ?`, [key]);
    }
    // Same message for unknown email, wrong password, and deactivated account.
    throw new HttpError(401, "Email or password is incorrect.");
  }

  await db.query(`DELETE FROM login_failures WHERE key = ?`, [key]);
  await db.query(`UPDATE users SET last_login_at = ? WHERE id = ?`, [nowIso(), String(row.id)]);
  return toPublicUser({ ...row, last_login_at: nowIso() });
}

function requireAdmin(actor: PublicUser) {
  if (actor.role !== "admin") throw forbiddenError("Only an admin can do that");
}

async function activeAdminCount(excludeId?: string): Promise<number> {
  const db = await getSql();
  const rows = await db.query(`SELECT id FROM users WHERE role = 'admin' AND active = 1`);
  return rows.filter((r) => String(r.id) !== excludeId).length;
}

async function assertValidManager(managerId: string | null | undefined, userRole: Role) {
  if (!managerId) return;
  if (userRole !== "member") throw badRequest("Only BD / User accounts report to a manager.");
  const manager = await getUserById(managerId);
  if (!manager || manager.role !== "manager" || !manager.active) throw badRequest("Pick an active manager.");
}

export interface NewUserInput {
  email: string;
  name: string;
  role: Role;
  managerId?: string | null;
  weeklyGoal?: number;
  /** Omit to generate a one-time password. */
  password?: string;
}

export async function createUser(actor: PublicUser, rawInput: NewUserInput): Promise<{ user: PublicUser; tempPassword: string | null }> {
  // Managers add BD / User accounts to their own team. Admins add anyone, under any manager.
  let input = rawInput;
  if (actor.role === "manager") {
    if (rawInput.role !== "member") throw forbiddenError("Managers can add BD / User accounts only.");
    input = { ...rawInput, managerId: actor.id };
  } else {
    requireAdmin(actor);
  }
  const email = normalizeEmail(input.email);
  const name = input.name.trim();
  if (!EMAIL_RE.test(email) || email.length > 200) throw badRequest("Enter a valid email address.");
  if (name.length < 2 || name.length > 100) throw badRequest("Enter the person's name (2 to 100 characters).");
  if (!ROLES.includes(input.role)) throw badRequest("Pick a role.");
  const goal = input.weeklyGoal ?? 10;
  if (!Number.isInteger(goal) || goal < 0 || goal > 500) throw badRequest("Weekly goal must be a whole number from 0 to 500.");
  await assertValidManager(input.managerId, input.role);

  const tempPassword = input.password ? null : generateTempPassword();
  const password = input.password ?? tempPassword!;
  const problem = passwordProblem(password);
  if (problem) throw badRequest(problem);

  const db = await getSql();
  const taken = await db.query(`SELECT id FROM users WHERE email = ?`, [email]);
  if (taken.length > 0) throw conflict("Someone already uses that email.");

  const id = randomUUID();
  await db.query(
    `INSERT INTO users (id, email, name, role, password_hash, active, manager_id, weekly_goal, skills, must_change, created_at)
     VALUES (?, ?, ?, ?, ?, 1, ?, ?, '', 1, ?)`,
    [id, email, name, input.role, await hashPassword(password), input.managerId ?? null, goal, nowIso()]
  );
  return { user: (await getUserById(id))!, tempPassword };
}

export async function listUsers(actor: PublicUser): Promise<PublicUser[]> {
  const db = await getSql();
  let rows: Row[];
  if (actor.role === "admin") {
    rows = await db.query(`SELECT * FROM users ORDER BY created_at`);
  } else if (actor.role === "manager") {
    rows = await db.query(`SELECT * FROM users WHERE id = ? OR manager_id = ? ORDER BY created_at`, [actor.id, actor.id]);
  } else {
    rows = await db.query(`SELECT * FROM users WHERE id = ?`, [actor.id]);
  }
  return rows.map(toPublicUser);
}

export interface UserPatch {
  name?: string;
  role?: Role;
  managerId?: string | null;
  active?: boolean;
  weeklyGoal?: number;
  /** Sets a new password and asks the person to change it at next sign-in. */
  password?: string;
}

export async function updateUser(actor: PublicUser, id: string, patch: UserPatch): Promise<{ user: PublicUser; tempPassword: string | null }> {
  const target = await getUserById(id);
  if (!target) throw notFound("That person no longer exists.");

  // A manager may only change the weekly goal of their own team.
  const onlyGoal = Object.keys(patch).every((k) => k === "weeklyGoal");
  const managerEditingTeamGoal = actor.role === "manager" && onlyGoal && target.managerId === actor.id;
  if (!managerEditingTeamGoal) requireAdmin(actor);

  const sets: string[] = [];
  const args: unknown[] = [];
  let tempPassword: string | null = null;

  const nextRole = patch.role ?? target.role;
  if (patch.name !== undefined) {
    const name = patch.name.trim();
    if (name.length < 2 || name.length > 100) throw badRequest("Enter the person's name (2 to 100 characters).");
    sets.push("name = ?");
    args.push(name);
  }
  if (patch.role !== undefined) {
    if (!ROLES.includes(patch.role)) throw badRequest("Pick a role.");
    if (id === actor.id && patch.role !== "admin") throw badRequest("You cannot remove your own admin role.");
    if (target.role === "admin" && patch.role !== "admin" && (await activeAdminCount(id)) === 0) {
      throw badRequest("There must be at least one active admin.");
    }
    sets.push("role = ?");
    args.push(patch.role);
  }
  if (patch.managerId !== undefined || (patch.role !== undefined && nextRole !== "member")) {
    const managerId = nextRole === "member" ? (patch.managerId ?? target.managerId) : null;
    await assertValidManager(managerId, nextRole);
    sets.push("manager_id = ?");
    args.push(managerId);
  }
  if (patch.active !== undefined) {
    if (id === actor.id && !patch.active) throw badRequest("You cannot deactivate your own account.");
    if (target.role === "admin" && !patch.active && (await activeAdminCount(id)) === 0) {
      throw badRequest("There must be at least one active admin.");
    }
    sets.push("active = ?");
    args.push(patch.active ? 1 : 0);
  }
  if (patch.weeklyGoal !== undefined) {
    if (!Number.isInteger(patch.weeklyGoal) || patch.weeklyGoal < 0 || patch.weeklyGoal > 500) {
      throw badRequest("Weekly goal must be a whole number from 0 to 500.");
    }
    sets.push("weekly_goal = ?");
    args.push(patch.weeklyGoal);
  }
  if (patch.password !== undefined) {
    const password = patch.password === "" ? generateTempPassword() : patch.password;
    if (patch.password === "") tempPassword = password;
    const problem = passwordProblem(password);
    if (problem) throw badRequest(problem);
    sets.push("password_hash = ?", "must_change = 1");
    args.push(await hashPassword(password));
  }

  const db = await getSql();
  if (sets.length > 0) await db.query(`UPDATE users SET ${sets.join(", ")} WHERE id = ?`, [...args, id]);

  // A demoted or moved manager's team must not point at someone who is no longer a manager.
  if (patch.role !== undefined && target.role === "manager" && patch.role !== "manager") {
    await db.query(`UPDATE users SET manager_id = NULL WHERE manager_id = ?`, [id]);
  }
  // Signing someone out everywhere when their access changes.
  if (patch.active === false || patch.password !== undefined || (patch.role !== undefined && patch.role !== target.role)) {
    await db.query(`DELETE FROM sessions WHERE user_id = ?`, [id]);
  }
  return { user: (await getUserById(id))!, tempPassword };
}

export async function deleteUser(actor: PublicUser, id: string): Promise<void> {
  requireAdmin(actor);
  if (id === actor.id) throw badRequest("You cannot delete your own account.");
  const target = await getUserById(id);
  if (!target) throw notFound("That person no longer exists.");
  if (target.role === "admin" && (await activeAdminCount(id)) === 0) {
    throw badRequest("There must be at least one active admin.");
  }
  const db = await getSql();
  await db.batch([
    { sql: `DELETE FROM application_events WHERE application_id IN (SELECT id FROM applications WHERE user_id = ?)`, args: [id] },
    { sql: `DELETE FROM application_events WHERE actor_id = ?`, args: [id] },
    { sql: `DELETE FROM applications WHERE user_id = ?`, args: [id] },
    { sql: `DELETE FROM documents WHERE user_id = ?`, args: [id] },
    { sql: `DELETE FROM sessions WHERE user_id = ?`, args: [id] },
    { sql: `UPDATE users SET manager_id = NULL WHERE manager_id = ?`, args: [id] },
    { sql: `DELETE FROM users WHERE id = ?`, args: [id] },
  ]);
}

export async function changeOwnPassword(actor: PublicUser, current: string, next: string, keepToken?: string): Promise<void> {
  const db = await getSql();
  const rows = await db.query(`SELECT password_hash FROM users WHERE id = ?`, [actor.id]);
  if (!rows[0] || !(await verifyPassword(current, String(rows[0].password_hash)))) {
    throw new HttpError(400, "Your current password is not correct.");
  }
  const problem = passwordProblem(next);
  if (problem) throw badRequest(problem);
  if (next === current) throw badRequest("Pick a password different from the current one.");
  await db.query(`UPDATE users SET password_hash = ?, must_change = 0 WHERE id = ?`, [await hashPassword(next), actor.id]);
  // Other devices must sign in again; this session stays.
  if (keepToken) await db.query(`DELETE FROM sessions WHERE user_id = ? AND id <> ?`, [actor.id, sha256(keepToken)]);
  else await db.query(`DELETE FROM sessions WHERE user_id = ?`, [actor.id]);
}

export async function updateProfile(actor: PublicUser, patch: { name?: string; skills?: string }): Promise<PublicUser> {
  const sets: string[] = [];
  const args: unknown[] = [];
  if (patch.name !== undefined) {
    const name = patch.name.trim();
    if (name.length < 2 || name.length > 100) throw badRequest("Enter your name (2 to 100 characters).");
    sets.push("name = ?");
    args.push(name);
  }
  if (patch.skills !== undefined) {
    if (patch.skills.length > 2000) throw badRequest("Keep skills under 2000 characters.");
    sets.push("skills = ?");
    args.push(patch.skills.trim());
  }
  if (sets.length > 0) {
    const db = await getSql();
    await db.query(`UPDATE users SET ${sets.join(", ")} WHERE id = ?`, [...args, actor.id]);
  }
  return (await getUserById(actor.id))!;
}

/** Ids the person may see work for: everyone for admins, their team for managers, only themselves otherwise. */
export async function visibleUserIds(actor: PublicUser): Promise<string[] | "all"> {
  if (actor.role === "admin") return "all";
  if (actor.role === "member") return [actor.id];
  const db = await getSql();
  const rows = await db.query(`SELECT id FROM users WHERE manager_id = ?`, [actor.id]);
  return [actor.id, ...rows.map((r) => String(r.id))];
}

export async function canViewUser(actor: PublicUser, targetId: string): Promise<boolean> {
  if (actor.id === targetId || actor.role === "admin") return true;
  if (actor.role !== "manager") return false;
  const target = await getUserById(targetId);
  return !!target && target.managerId === actor.id;
}
