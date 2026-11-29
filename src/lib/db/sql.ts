import fs from "fs";
import path from "path";

/**
 * Small SQL layer for the multi-user tables (users, sessions, applications, documents).
 * One interface over Neon Postgres (hosted) and libSQL/SQLite (local or Turso). Queries are written
 * with `?` placeholders and converted to `$1, $2…` for Postgres, so the same SQL runs on both.
 * Keep the SQL portable: TEXT ids and ISO timestamps, INTEGER flags, no engine-specific functions.
 */

export type Row = Record<string, unknown>;
export interface Statement {
  sql: string;
  args?: unknown[];
}

export interface SqlDb {
  kind: "neon" | "libsql";
  query: (sql: string, args?: unknown[]) => Promise<Row[]>;
  /** Runs the statements in order, atomically. */
  batch: (statements: Statement[]) => Promise<void>;
}

const SCHEMA: string[] = [
  `CREATE TABLE IF NOT EXISTS users (
    id TEXT PRIMARY KEY,
    email TEXT NOT NULL UNIQUE,
    name TEXT NOT NULL,
    role TEXT NOT NULL,
    password_hash TEXT NOT NULL,
    active INTEGER NOT NULL DEFAULT 1,
    manager_id TEXT,
    weekly_goal INTEGER NOT NULL DEFAULT 10,
    skills TEXT NOT NULL DEFAULT '',
    must_change INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL,
    last_login_at TEXT
  )`,
  `CREATE TABLE IF NOT EXISTS sessions (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL,
    created_at TEXT NOT NULL,
    expires_at TEXT NOT NULL
  )`,
  `CREATE INDEX IF NOT EXISTS sessions_user ON sessions(user_id)`,
  `CREATE TABLE IF NOT EXISTS login_failures (
    key TEXT PRIMARY KEY,
    count INTEGER NOT NULL,
    first_at TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS scrape_runs (
    id TEXT PRIMARY KEY,
    trigger TEXT NOT NULL,
    status TEXT NOT NULL,
    started_at TEXT NOT NULL,
    finished_at TEXT,
    found INTEGER NOT NULL DEFAULT 0,
    added INTEGER NOT NULL DEFAULT 0,
    sources_ok INTEGER NOT NULL DEFAULT 0,
    sources_total INTEGER NOT NULL DEFAULT 0,
    error TEXT
  )`,
  `CREATE INDEX IF NOT EXISTS scrape_runs_started ON scrape_runs(started_at)`,
  `CREATE TABLE IF NOT EXISTS applications (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL,
    title TEXT NOT NULL,
    company TEXT NOT NULL,
    location TEXT NOT NULL DEFAULT '',
    source TEXT NOT NULL DEFAULT '',
    source_url TEXT NOT NULL DEFAULT '',
    apply_url TEXT NOT NULL DEFAULT '',
    url_key TEXT,
    job_id TEXT,
    status TEXT NOT NULL,
    applied_on TEXT,
    deadline TEXT,
    notes TEXT NOT NULL DEFAULT '',
    cover_letter TEXT NOT NULL DEFAULT '',
    document_id TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  )`,
  `CREATE UNIQUE INDEX IF NOT EXISTS applications_user_url ON applications(user_id, url_key)`,
  `CREATE INDEX IF NOT EXISTS applications_user ON applications(user_id)`,
  `CREATE INDEX IF NOT EXISTS applications_url ON applications(url_key)`,
  `CREATE TABLE IF NOT EXISTS application_events (
    id TEXT PRIMARY KEY,
    application_id TEXT NOT NULL,
    actor_id TEXT NOT NULL,
    type TEXT NOT NULL,
    from_status TEXT,
    to_status TEXT,
    note TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL
  )`,
  `CREATE INDEX IF NOT EXISTS events_app ON application_events(application_id)`,
  `CREATE TABLE IF NOT EXISTS documents (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL,
    title TEXT NOT NULL,
    doc_type TEXT NOT NULL,
    company_tag TEXT NOT NULL DEFAULT '',
    role_tag TEXT NOT NULL DEFAULT '',
    filename TEXT NOT NULL,
    mime TEXT NOT NULL,
    size INTEGER NOT NULL,
    content TEXT NOT NULL,
    created_at TEXT NOT NULL
  )`,
  `CREATE INDEX IF NOT EXISTS documents_user ON documents(user_id)`,
];

function toPostgresPlaceholders(sql: string): string {
  let n = 0;
  return sql.replace(/\?/g, () => `$${++n}`);
}

async function openNeon(url: string): Promise<SqlDb> {
  const { neon } = await import("@neondatabase/serverless");
  const sql = neon(url);
  return {
    kind: "neon",
    async query(text, args = []) {
      return (await sql.query(toPostgresPlaceholders(text), args as unknown[])) as Row[];
    },
    async batch(statements) {
      if (statements.length === 0) return;
      await sql.transaction(statements.map((s) => sql.query(toPostgresPlaceholders(s.sql), (s.args ?? []) as unknown[])));
    },
  };
}

async function openLibsql(url: string, authToken?: string): Promise<SqlDb> {
  const { createClient } = await import("@libsql/client");
  if (url.startsWith("file:") && !url.includes(":memory:")) {
    const filePath = url.slice("file:".length);
    const dir = path.dirname(path.isAbsolute(filePath) ? filePath : path.join(/*turbopackIgnore: true*/ process.cwd(), filePath));
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
  }
  const client = createClient({ url, authToken });
  return {
    kind: "libsql",
    async query(text, args = []) {
      const res = await client.execute({ sql: text, args: args as never[] });
      return res.rows.map((r) => ({ ...r })) as Row[];
    },
    async batch(statements) {
      if (statements.length === 0) return;
      await client.batch(
        statements.map((s) => ({ sql: s.sql, args: (s.args ?? []) as never[] })),
        "write"
      );
    },
  };
}

type Globals = typeof globalThis & { __jobsradarSql?: Promise<SqlDb> };

async function openDb(): Promise<SqlDb> {
  const url = (process.env.DATABASE_URL || "").trim();
  let db: SqlDb;
  if (url.startsWith("postgres://") || url.startsWith("postgresql://")) {
    db = await openNeon(url);
  } else if (url.startsWith("libsql://") || url.startsWith("https://") || url.startsWith("file:")) {
    db = await openLibsql(url, process.env.TURSO_AUTH_TOKEN);
  } else if (!process.env.VERCEL) {
    db = await openLibsql("file:./data/globalpulse.db");
  } else {
    // Hosted without a database: accounts only live as long as this server instance. Set DATABASE_URL.
    console.warn("[JobsRadar] No DATABASE_URL: accounts and applications are NOT persisted.");
    db = await openLibsql("file::memory:");
  }
  for (const statement of SCHEMA) await db.query(statement);
  return db;
}

/** One connection (and one schema check) per server instance. */
export function getSql(): Promise<SqlDb> {
  const g = globalThis as Globals;
  if (!g.__jobsradarSql) {
    g.__jobsradarSql = openDb().catch((err) => {
      g.__jobsradarSql = undefined;
      throw err;
    });
  }
  return g.__jobsradarSql;
}

/** Test helper: forget the cached connection so a new DATABASE_URL takes effect. */
export function resetSqlForTests(): void {
  (globalThis as Globals).__jobsradarSql = undefined;
}

export function nowIso(): string {
  return new Date().toISOString();
}
