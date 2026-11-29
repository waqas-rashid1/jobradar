import fs from "fs";
import os from "os";
import path from "path";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { resetSqlForTests, getSql } from "@/lib/db/sql";
import { hashPassword, verifyPassword, passwordProblem } from "@/lib/auth/password";
import {
  authenticate,
  canViewUser,
  changeOwnPassword,
  createSession,
  createUser,
  deleteUser,
  destroySession,
  ensureReady,
  getUserById,
  listUsers,
  resetReadyForTests,
  updateProfile,
  updateUser,
  userFromToken,
} from "@/lib/work/users";
import {
  addComment,
  createApplication,
  deleteApplication,
  getApplication,
  getDashboard,
  getTeamOverview,
  listApplications,
  updateApplication,
} from "@/lib/work/applications";
import { addDocument, deleteDocument, listDocuments, readDocument, sniffDocument } from "@/lib/work/documents";
import type { PublicUser } from "@/types/work";

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "jobsradar-work-"));
const ADMIN_EMAIL = "boss@example.com";
const ADMIN_PASSWORD = "correct-horse-battery";

let admin: PublicUser;
let manager: PublicUser;
let otherManager: PublicUser;
let alice: PublicUser; // member of `manager`
let bob: PublicUser; // member of `manager`
let carol: PublicUser; // member of `otherManager`

async function wipe() {
  const db = await getSql();
  for (const t of ["application_events", "applications", "documents", "sessions", "login_failures", "users"]) {
    await db.query(`DELETE FROM ${t}`);
  }
}

async function seed() {
  await wipe();
  resetReadyForTests();
  await ensureReady();
  const adminRow = (await (await getSql()).query(`SELECT id FROM users WHERE email = ?`, [ADMIN_EMAIL]))[0];
  admin = (await getUserById(String(adminRow.id)))!;
  manager = (await createUser(admin, { email: "mia@example.com", name: "Mia Manager", role: "manager" })).user;
  otherManager = (await createUser(admin, { email: "omar@example.com", name: "Omar Manager", role: "manager" })).user;
  alice = (await createUser(admin, { email: "alice@example.com", name: "Alice BD", role: "member", managerId: manager.id })).user;
  bob = (await createUser(admin, { email: "bob@example.com", name: "Bob BD", role: "member", managerId: manager.id })).user;
  carol = (await createUser(admin, { email: "carol@example.com", name: "Carol BD", role: "member", managerId: otherManager.id })).user;
}

beforeAll(async () => {
  process.env.DATABASE_URL = `file:${path.join(dir, "test.db")}`;
  process.env.ADMIN_EMAIL = ADMIN_EMAIL;
  process.env.ADMIN_PASSWORD = ADMIN_PASSWORD;
  resetSqlForTests();
});

afterAll(() => {
  fs.rmSync(dir, { recursive: true, force: true });
});

beforeEach(async () => {
  await seed();
});

const job = (over: Record<string, unknown> = {}) => ({
  title: "Business Analyst",
  company: "Acme",
  applyUrl: "https://boards.greenhouse.io/acme/jobs/1?utm_source=x",
  source: "Greenhouse",
  ...over,
});

describe("passwords", () => {
  it("hashes with a salt and verifies", async () => {
    const a = await hashPassword("a-long-enough-password");
    const b = await hashPassword("a-long-enough-password");
    expect(a).not.toBe(b);
    expect(await verifyPassword("a-long-enough-password", a)).toBe(true);
    expect(await verifyPassword("wrong-password-here", a)).toBe(false);
    expect(await verifyPassword("anything", "garbage")).toBe(false);
  });
  it("rejects short passwords", () => {
    expect(passwordProblem("short")).toMatch(/at least 10/);
    expect(passwordProblem("long-enough-password")).toBeNull();
  });
});

describe("sign-in and sessions", () => {
  it("creates the admin from the environment and signs them in", async () => {
    const user = await authenticate("  BOSS@example.com ", ADMIN_PASSWORD, "1.1.1.1");
    expect(user.role).toBe("admin");
    expect(user.id).toBe(admin.id);
  });

  it("gives the same error for a wrong password and an unknown email", async () => {
    await expect(authenticate(ADMIN_EMAIL, "nope-nope-nope", "1.1.1.1")).rejects.toThrow("Email or password is incorrect.");
    await expect(authenticate("ghost@example.com", "nope-nope-nope", "1.1.1.1")).rejects.toThrow("Email or password is incorrect.");
  });

  it("does not overwrite the admin password on later starts", async () => {
    await changeOwnPassword(admin, ADMIN_PASSWORD, "a-brand-new-password");
    resetReadyForTests();
    await ensureReady();
    await expect(authenticate(ADMIN_EMAIL, ADMIN_PASSWORD, "2.2.2.2")).rejects.toThrow();
    expect((await authenticate(ADMIN_EMAIL, "a-brand-new-password", "2.2.2.2")).id).toBe(admin.id);
  });

  it("locks out after repeated failures from one address", async () => {
    for (let i = 0; i < 8; i++) await expect(authenticate(ADMIN_EMAIL, "bad-password-1", "9.9.9.9")).rejects.toThrow();
    await expect(authenticate(ADMIN_EMAIL, ADMIN_PASSWORD, "9.9.9.9")).rejects.toThrow(/Too many/);
    // A different address is not locked out.
    expect((await authenticate(ADMIN_EMAIL, ADMIN_PASSWORD, "8.8.8.8")).id).toBe(admin.id);
  });

  it("only accepts live sessions of active users", async () => {
    const { token } = await createSession(alice.id);
    expect((await userFromToken(token))?.id).toBe(alice.id);
    expect(await userFromToken("not-a-token")).toBeNull();
    expect(await userFromToken(undefined)).toBeNull();

    await updateUser(admin, alice.id, { active: false });
    expect(await userFromToken(token)).toBeNull();
    await expect(authenticate("alice@example.com", "whatever-password", "1.1.1.1")).rejects.toThrow();

    const second = await createSession(bob.id);
    await destroySession(second.token);
    expect(await userFromToken(second.token)).toBeNull();
  });

  it("expires sessions", async () => {
    const { token } = await createSession(bob.id);
    await (await getSql()).query(`UPDATE sessions SET expires_at = ?`, ["2000-01-01T00:00:00.000Z"]);
    expect(await userFromToken(token)).toBeNull();
  });

  it("signs a person out everywhere when their password is reset", async () => {
    const { token } = await createSession(bob.id);
    const { tempPassword, user } = await updateUser(admin, bob.id, { password: "" });
    expect(tempPassword).toBeTruthy();
    expect(user.mustChangePassword).toBe(true);
    expect(await userFromToken(token)).toBeNull();
    expect((await authenticate("bob@example.com", tempPassword!, "1.1.1.1")).id).toBe(bob.id);
  });
});

describe("user management (admin)", () => {
  it("lets only admins and managers add people, and members only add BD / Users", async () => {
    await expect(createUser(alice, { email: "x@example.com", name: "Xavier", role: "member" })).rejects.toThrow(/admin/i);
    await expect(createUser(manager, { email: "x@example.com", name: "Xavier", role: "manager" })).rejects.toThrow(/BD \/ User/);
    await expect(createUser(manager, { email: "x@example.com", name: "Xavier", role: "admin" })).rejects.toThrow(/BD \/ User/);
  });

  it("puts a manager's new member on their own team, whatever manager was asked for", async () => {
    const { user } = await createUser(manager, { email: "team-new@example.com", name: "Team New", role: "member", managerId: otherManager.id, weeklyGoal: 12 });
    expect(user.managerId).toBe(manager.id);
    expect(user.weeklyGoal).toBe(12);
    expect((await listUsers(manager)).map((u) => u.id)).toContain(user.id);
    expect((await listUsers(otherManager)).map((u) => u.id)).not.toContain(user.id);
    await expect(createUser(manager, { email: "team-new@example.com", name: "Dup", role: "member" })).rejects.toThrow(/already/);
  });

  it("generates a one-time password and flags it for change", async () => {
    const { user, tempPassword } = await createUser(admin, { email: "new@example.com", name: "New Person", role: "member" });
    expect(tempPassword).toMatch(/^[A-Za-z0-9-]{16}$/);
    expect(user.mustChangePassword).toBe(true);
    await changeOwnPassword(user, tempPassword!, "my-own-new-password");
    expect((await getUserById(user.id))!.mustChangePassword).toBe(false);
  });

  it("validates email, duplicates, manager and goal", async () => {
    await expect(createUser(admin, { email: "bad", name: "Xavier", role: "member" })).rejects.toThrow(/valid email/);
    await expect(createUser(admin, { email: "ALICE@example.com", name: "Dup", role: "member" })).rejects.toThrow(/already/);
    await expect(createUser(admin, { email: "n@example.com", name: "N N", role: "member", managerId: alice.id })).rejects.toThrow(/manager/);
    await expect(createUser(admin, { email: "n@example.com", name: "N N", role: "manager", managerId: manager.id })).rejects.toThrow();
    await expect(createUser(admin, { email: "n@example.com", name: "N N", role: "member", weeklyGoal: -1 })).rejects.toThrow(/Weekly goal/);
    await expect(createUser(admin, { email: "n@example.com", name: "N N", role: "member", password: "short" })).rejects.toThrow(/at least 10/);
  });

  it("shows each role the right people", async () => {
    expect((await listUsers(admin)).length).toBe(6);
    expect((await listUsers(manager)).map((u) => u.name).sort()).toEqual(["Alice BD", "Bob BD", "Mia Manager"]);
    expect((await listUsers(alice)).map((u) => u.name)).toEqual(["Alice BD"]);
  });

  it("protects the last admin, and yourself", async () => {
    await expect(updateUser(admin, admin.id, { role: "manager" })).rejects.toThrow(/own admin role/);
    await expect(updateUser(admin, admin.id, { active: false })).rejects.toThrow(/own account/);
    await expect(deleteUser(admin, admin.id)).rejects.toThrow(/own account/);

    const second = (await createUser(admin, { email: "two@example.com", name: "Second Admin", role: "admin" })).user;
    await updateUser(second, admin.id, { role: "manager" }); // fine: another admin remains
    await expect(updateUser(second, second.id, { active: false })).rejects.toThrow();
    // Only one active admin left (second): nobody else can demote or delete them.
    const third = (await createUser(second, { email: "three@example.com", name: "Third Admin", role: "admin" })).user;
    await updateUser(third, second.id, { role: "member" });
    await expect(deleteUser(second, third.id)).rejects.toThrow(); // second is now a member -> not admin
  });

  it("clears the team when a manager is demoted or deleted", async () => {
    await updateUser(admin, manager.id, { role: "member" });
    expect((await getUserById(alice.id))!.managerId).toBeNull();
    expect((await getUserById(manager.id))!.managerId).toBeNull();

    await deleteUser(admin, otherManager.id);
    expect((await getUserById(carol.id))!.managerId).toBeNull();
  });

  it("moving a member to a manager role drops their own manager", async () => {
    const { user } = await updateUser(admin, alice.id, { role: "manager" });
    expect(user.managerId).toBeNull();
  });

  it("deleting a person removes their work and sessions", async () => {
    const { application } = await createApplication(alice, job());
    const { token } = await createSession(alice.id);
    await deleteUser(admin, alice.id);
    expect(await getUserById(alice.id)).toBeNull();
    expect(await userFromToken(token)).toBeNull();
    const db = await getSql();
    expect((await db.query(`SELECT id FROM applications WHERE id = ?`, [application.id])).length).toBe(0);
    expect((await db.query(`SELECT id FROM application_events WHERE application_id = ?`, [application.id])).length).toBe(0);
  });

  it("lets a manager set the weekly goal of their own team only", async () => {
    expect((await updateUser(manager, alice.id, { weeklyGoal: 25 })).user.weeklyGoal).toBe(25);
    await expect(updateUser(manager, carol.id, { weeklyGoal: 25 })).rejects.toThrow(/admin/i);
    await expect(updateUser(manager, alice.id, { role: "admin" })).rejects.toThrow(/admin/i);
    await expect(updateUser(alice, alice.id, { weeklyGoal: 99 })).rejects.toThrow(/admin/i);
  });

  it("scopes who can view whom", async () => {
    expect(await canViewUser(admin, carol.id)).toBe(true);
    expect(await canViewUser(manager, alice.id)).toBe(true);
    expect(await canViewUser(manager, carol.id)).toBe(false);
    expect(await canViewUser(alice, bob.id)).toBe(false);
    expect(await canViewUser(alice, alice.id)).toBe(true);
  });

  it("saves a member's skills", async () => {
    expect((await updateProfile(alice, { skills: " sql, excel " })).skills).toBe("sql, excel");
    await expect(updateProfile(alice, { skills: "x".repeat(2001) })).rejects.toThrow();
  });
});

describe("applications", () => {
  it("tracks a job and records history", async () => {
    const res = await createApplication(alice, job({ status: "applied" }));
    expect(res.created).toBe(true);
    expect(res.application.status).toBe("applied");
    expect(res.application.appliedOn).toBe(new Date().toISOString().slice(0, 10));
    const { events } = await getApplication(alice, res.application.id);
    expect(events.map((e) => e.type)).toEqual(["created"]);
  });

  it("does not create the same job twice for one person", async () => {
    const first = await createApplication(alice, job());
    const again = await createApplication(alice, job({ applyUrl: "https://www.boards.greenhouse.io/acme/jobs/1/" }));
    expect(again.created).toBe(false);
    expect(again.application.id).toBe(first.application.id);
    expect((await listApplications(alice)).length).toBe(1);
  });

  it("allows hand-typed entries without a link, several times", async () => {
    await createApplication(alice, { title: "Analyst", company: "A" });
    await createApplication(alice, { title: "Analyst", company: "B" });
    expect((await listApplications(alice)).length).toBe(2);
  });

  it("warns about teammates on the same job, naming them only to managers and admins", async () => {
    await createApplication(bob, job({ status: "applied" }));
    const forAlice = await createApplication(alice, job());
    expect(forAlice.othersCount).toBe(1);
    expect(forAlice.others).toEqual([]); // members are not told who

    const forAdmin = await createApplication(admin, job());
    expect(forAdmin.othersCount).toBe(2);
    expect(forAdmin.others.map((o) => o.userName).sort()).toEqual(["Alice BD", "Bob BD"]);
  });

  it("moves through statuses, stamping the applied date and keeping a timeline", async () => {
    const { application } = await createApplication(alice, job());
    expect(application.appliedOn).toBeNull();
    const applied = await updateApplication(alice, application.id, { status: "applied" });
    expect(applied.appliedOn).toBe(new Date().toISOString().slice(0, 10));
    await updateApplication(alice, application.id, { status: "interview", notes: "Phone screen Tuesday" });
    const { events, application: now } = await getApplication(alice, application.id);
    expect(now.notes).toBe("Phone screen Tuesday");
    expect(events.map((e) => `${e.fromStatus}>${e.toStatus}`)).toEqual(["null>saved", "saved>applied", "applied>interview"]);
  });

  it("a partial update leaves every other field alone", async () => {
    const { application } = await createApplication(
      alice,
      job({ status: "applied", location: "Remote", notes: "Warm intro from Sam", coverLetter: "Dear team", deadline: "2026-12-20" })
    );
    const after = await updateApplication(alice, application.id, { notes: "Spoke to HR" });
    expect(after).toMatchObject({
      status: "applied", source: "Greenhouse", location: "Remote", coverLetter: "Dear team", deadline: "2026-12-20", notes: "Spoke to HR",
      title: "Business Analyst", company: "Acme",
    });
    expect(after.applyUrl).toBe(application.applyUrl);
    expect(after.urlKey).toBe(application.urlKey);
    const cleared = await updateApplication(alice, application.id, { deadline: null });
    expect(cleared.deadline).toBeNull();
  });

  it("validates input", async () => {
    await expect(createApplication(alice, { title: "x", company: "A" })).rejects.toThrow();
    await expect(createApplication(alice, job({ applyUrl: "javascript:alert(1)" }))).rejects.toThrow(/http/);
    await expect(createApplication(alice, job({ deadline: "2026-13-45" }))).rejects.toThrow();
    await expect(createApplication(alice, job({ status: "hired" }))).rejects.toThrow();
  });

  it("keeps people out of each other's work", async () => {
    const { application } = await createApplication(alice, job());
    await expect(getApplication(bob, application.id)).rejects.toThrow(/access/);
    await expect(updateApplication(bob, application.id, { status: "dropped" })).rejects.toThrow();
    await expect(deleteApplication(bob, application.id)).rejects.toThrow();
    await expect(addComment(bob, application.id, "hi")).rejects.toThrow();
    await expect(listApplications(bob, { userId: alice.id })).rejects.toThrow();
    expect((await listApplications(bob)).length).toBe(0);
    await expect(getApplication(otherManager, application.id)).rejects.toThrow(/access/);
  });

  it("lets a manager watch and comment, but not edit; and an admin do everything", async () => {
    const { application } = await createApplication(alice, job({ status: "applied" }));
    expect((await getApplication(manager, application.id)).application.id).toBe(application.id);
    expect((await listApplications(manager, { userId: alice.id })).length).toBe(1);
    expect((await listApplications(manager, { scope: "team" })).length).toBe(1);
    await expect(updateApplication(manager, application.id, { status: "offer" })).rejects.toThrow(/Managers can leave comments/);
    await expect(deleteApplication(manager, application.id)).rejects.toThrow();

    const events = await addComment(manager, application.id, "Please follow up this week");
    expect(events.at(-1)).toMatchObject({ type: "comment", note: "Please follow up this week", actorName: "Mia Manager" });
    await expect(addComment(manager, application.id, "   ")).rejects.toThrow();

    await updateApplication(admin, application.id, { status: "offer" });
    await deleteApplication(admin, application.id);
    expect((await listApplications(alice)).length).toBe(0);
  });

  it("scopes the team list: managers see their team, admins everyone", async () => {
    await createApplication(alice, job({ applyUrl: "https://a.example/1" }));
    await createApplication(carol, job({ applyUrl: "https://a.example/2" }));
    await createApplication(manager, job({ applyUrl: "https://a.example/3" }));
    expect((await listApplications(manager, { scope: "team" })).map((a) => a.userName).sort()).toEqual(["Alice BD", "Mia Manager"]);
    expect((await listApplications(admin, { scope: "team" })).length).toBe(3);
    await expect(listApplications(manager, { userId: carol.id })).rejects.toThrow();
  });

  it("will not attach someone else's document", async () => {
    const doc = await addDocument(bob, { title: "Bob CV", docType: "Resume", filename: "cv.pdf", bytes: pdf() });
    await expect(createApplication(alice, job({ documentId: doc.id }))).rejects.toThrow(/library/);
    const mine = await addDocument(alice, { title: "Alice CV", docType: "Resume", filename: "cv.pdf", bytes: pdf() });
    const { application } = await createApplication(alice, job({ documentId: mine.id }));
    expect(application.documentId).toBe(mine.id);
    await deleteDocument(alice, mine.id);
    expect((await getApplication(alice, application.id)).application.documentId).toBeNull();
  });

  it("does not let a new link collide with another of your applications", async () => {
    const a = await createApplication(alice, job({ applyUrl: "https://x.example/1" }));
    await createApplication(alice, job({ applyUrl: "https://x.example/2" }));
    await expect(updateApplication(alice, a.application.id, { applyUrl: "https://x.example/2/" })).rejects.toThrow(/already tracked/);
  });
});

describe("dashboards and team", () => {
  it("builds a personal dashboard from real history", async () => {
    const a = await createApplication(alice, job({ applyUrl: "https://h.example/1", status: "applied", source: "Greenhouse" }));
    await createApplication(alice, job({ applyUrl: "https://h.example/2", status: "applied", source: "Greenhouse" }));
    await createApplication(alice, job({ applyUrl: "https://h.example/3", status: "applied", source: "Greenhouse" }));
    await createApplication(alice, job({ applyUrl: "https://h.example/4", status: "saved", deadline: new Date(Date.now() + 2 * 86_400_000).toISOString().slice(0, 10) }));
    await updateApplication(alice, a.application.id, { status: "interview" });

    const { stats, user } = await getDashboard(alice);
    expect(user.id).toBe(alice.id);
    expect(stats.total).toBe(4);
    expect(stats.byStatus).toMatchObject({ saved: 1, applied: 2, interview: 1 });
    expect(stats.funnel.map((f) => f.count)).toEqual([3, 1, 0, 0]);
    expect(stats.funnel[1].rateFromPrevious).toBeCloseTo(33.3, 1);
    expect(stats.week.applied).toBe(3);
    expect(stats.insights.bestSource).toMatchObject({ source: "Greenhouse", applications: 3 });
    expect(stats.insights.avgDaysToFirstReply).toBe(0);
    expect(stats.upcomingDeadlines.length).toBe(1);
    expect(stats.upcomingDeadlines[0].daysLeft).toBe(2);
  });

  it("only shows a dashboard to people allowed to see it", async () => {
    await expect(getDashboard(bob, alice.id)).rejects.toThrow();
    expect((await getDashboard(manager, alice.id)).user.id).toBe(alice.id);
    expect((await getDashboard(admin, carol.id)).user.id).toBe(carol.id);
  });

  it("summarizes the team for a manager and flags duplicate effort", async () => {
    await createApplication(alice, job({ status: "applied" }));
    await createApplication(bob, job({ status: "interview" }));
    await createApplication(alice, job({ applyUrl: "https://u.example/solo", status: "applied" }));
    await createApplication(carol, job({ applyUrl: "https://c.example/1", status: "applied" }));

    const team = await getTeamOverview(manager);
    expect(team.members.map((m) => m.user.name)).toEqual(["Alice BD", "Bob BD"]);
    const aliceRow = team.members.find((m) => m.user.id === alice.id)!;
    expect(aliceRow.total).toBe(2);
    expect(aliceRow.appliedThisWeek).toBe(2);
    expect(aliceRow.goalPercent).toBe(20);
    expect(team.members.find((m) => m.user.id === bob.id)!.byStatus.interview).toBe(1);
    expect(team.totals.total).toBe(3);
    expect(team.duplicates.length).toBe(1);
    expect(team.duplicates[0].people.map((p) => p.userName).sort()).toEqual(["Alice BD", "Bob BD"]);

    expect((await getTeamOverview(admin)).members.length).toBe(3);
    await expect(getTeamOverview(alice)).rejects.toThrow(/managers and admins/);
  });
});

function pdf(extra = 0): Uint8Array {
  return new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d, 0x31, 0x2e, 0x34, ...new Array(extra).fill(0x20)]);
}

describe("documents", () => {
  it("recognizes real PDF/DOC/DOCX by content, not by name", () => {
    expect(sniffDocument(pdf())?.ext).toBe("pdf");
    expect(sniffDocument(new Uint8Array([0x50, 0x4b, 0x03, 0x04, 1]))?.ext).toBe("docx");
    expect(sniffDocument(new Uint8Array([0xd0, 0xcf, 0x11, 0xe0, 1]))?.ext).toBe("doc");
    expect(sniffDocument(new TextEncoder().encode("<html><script>alert(1)</script>"))).toBeNull();
  });

  it("stores, lists, downloads and deletes with ownership rules", async () => {
    const meta = await addDocument(alice, { title: "Resume 2026", docType: "Resume", companyTag: "Acme", filename: "my resume.pdf", bytes: pdf(10) });
    expect(meta).toMatchObject({ title: "Resume 2026", mime: "application/pdf", size: 18, companyTag: "Acme" });
    expect((await listDocuments(alice)).length).toBe(1);
    expect((await listDocuments(manager, alice.id)).length).toBe(1);
    await expect(listDocuments(bob, alice.id)).rejects.toThrow();

    const file = await readDocument(manager, meta.id);
    expect([...file.bytes].slice(0, 4)).toEqual([0x25, 0x50, 0x44, 0x46]);
    await expect(readDocument(bob, meta.id)).rejects.toThrow();
    await expect(deleteDocument(bob, meta.id)).rejects.toThrow();
    await deleteDocument(alice, meta.id);
    expect((await listDocuments(alice)).length).toBe(0);
  });

  it("rejects disguised, empty and oversized files", async () => {
    const html = new TextEncoder().encode("<html>not a pdf</html>");
    await expect(addDocument(alice, { title: "Evil", docType: "Resume", filename: "evil.pdf", bytes: html })).rejects.toThrow(/PDF, DOC/);
    await expect(addDocument(alice, { title: "Empty", docType: "Resume", filename: "e.pdf", bytes: new Uint8Array() })).rejects.toThrow(/empty/);
    await expect(addDocument(alice, { title: "Huge", docType: "Resume", filename: "h.pdf", bytes: pdf(4 * 1024 * 1024) })).rejects.toThrow(/4 MB/);
    await expect(addDocument(alice, { title: "T", docType: "Resume", filename: "h.pdf", bytes: pdf() })).rejects.toThrow(/title/);
    await expect(addDocument(alice, { title: "Title", docType: "Weird", filename: "h.pdf", bytes: pdf() })).rejects.toThrow(/type/);
  });
});
