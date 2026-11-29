import fs from "fs";
import path from "path";
import type { AnnotationLead, JobListing } from "@/types";

interface DbDriver {
  kind: "neon" | "turso" | "sqlite_local" | "memory";
  upsertJobs: (jobs: JobListing[]) => Promise<number>;
  listJobs: (limit?: number) => Promise<JobListing[]>;
  countJobs: () => Promise<number>;
  upsertLeads: (leads: AnnotationLead[]) => Promise<number>;
  listLeads: (limit?: number) => Promise<AnnotationLead[]>;
  updateLeadStatus: (
    id: string,
    patch: Partial<Pick<AnnotationLead, "pipelineStatus" | "notes" | "draftedEmail" | "draftedLinkedinDm">>
  ) => Promise<boolean>;
}

/**
 * Postgres JSON rejects NUL characters and unpaired surrogates (for example a description cut in the middle
 * of an emoji), which would fail a whole batch of jobs. Replace them before storing; valid text is untouched.
 */
export function toPayload(value: unknown): string {
  return JSON.stringify(value, (_key, v) =>
    typeof v === "string"
      ? v.replace(/\u0000/g, "").replace(/[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/g, "\uFFFD")
      : v
  );
}

type LeadUserFields = Pick<AnnotationLead, "pipelineStatus" | "notes" | "draftedEmail" | "draftedLinkedinDm">;

/** Re-discovering a company must not wipe what the user already did with that lead. */
export function preserveLeadUserFields(incoming: AnnotationLead, existing?: AnnotationLead | null): AnnotationLead {
  if (!existing) return incoming;
  const keep: Partial<LeadUserFields> = {
    pipelineStatus: existing.pipelineStatus !== "new" ? existing.pipelineStatus : incoming.pipelineStatus,
    notes: existing.notes ?? incoming.notes,
    draftedEmail: existing.draftedEmail ?? incoming.draftedEmail,
    draftedLinkedinDm: existing.draftedLinkedinDm ?? incoming.draftedLinkedinDm,
  };
  return { ...incoming, ...keep, firstSeenAt: existing.firstSeenAt || incoming.firstSeenAt };
}

/** Rows per round trip; keeps each request small while avoiding one network call per row. */
const BATCH = 100;

/** Jobs older than this are dropped when a server instance starts, keeping free-tier databases small. */
const JOB_RETENTION_DAYS = 45;
function retentionCutoffIso(): string {
  return new Date(Date.now() - JOB_RETENTION_DAYS * 86_400_000).toISOString();
}

const memJobs = new Map<string, JobListing>();
const memLeads = new Map<string, AnnotationLead>();

let cachedDriver: DbDriver | null = null;

async function initLibsqlDriver(url: string, authToken?: string, kind: "turso" | "sqlite_local" = "sqlite_local"): Promise<DbDriver> {
  const { createClient } = await import("@libsql/client");
  if (url.startsWith("file:")) {
    const dir = path.join(/*turbopackIgnore: true*/ process.cwd(), "data");
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
  }
  const client = createClient({ url, authToken });

  await client.executeMultiple(`
    CREATE TABLE IF NOT EXISTS jobs (
      id TEXT PRIMARY KEY,
      dedup_key TEXT,
      published_at TEXT,
      first_seen_at TEXT,
      payload TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS leads (
      id TEXT PRIMARY KEY,
      urgency_score INTEGER,
      first_seen_at TEXT,
      payload TEXT NOT NULL
    );
  `);

  await client.execute({
    sql: `DELETE FROM jobs WHERE COALESCE(published_at, first_seen_at) < ?`,
    args: [retentionCutoffIso()],
  });

  return {
    kind,
    async upsertJobs(jobs) {
      const stmts = jobs.map((job) => ({
        sql: `INSERT INTO jobs (id, dedup_key, published_at, first_seen_at, payload)
                VALUES (?, ?, ?, ?, ?)
                ON CONFLICT(id) DO UPDATE SET
                  published_at = COALESCE(excluded.published_at, jobs.published_at),
                  payload = json_set(
                    excluded.payload,
                    '$.firstSeenAt',
                    COALESCE(json_extract(jobs.payload, '$.firstSeenAt'), json_extract(excluded.payload, '$.firstSeenAt'))
                  )`,
        args: [job.id, job.dedupKey, job.publishedAt ?? null, job.firstSeenAt, toPayload(job)],
      }));
      for (let i = 0; i < stmts.length; i += BATCH) await client.batch(stmts.slice(i, i + BATCH), "write");
      return jobs.length;
    },
    async countJobs() {
      const res = await client.execute(`SELECT COUNT(*) AS n FROM jobs`);
      return Number(res.rows[0]?.n ?? 0);
    },
    async listJobs(limit = 500) {
      const res = await client.execute({
        sql: `SELECT payload FROM jobs ORDER BY COALESCE(published_at, first_seen_at) DESC LIMIT ?`,
        args: [limit],
      });
      return res.rows.map((r) => JSON.parse(String(r.payload)) as JobListing);
    },
    async upsertLeads(incoming) {
      for (let i = 0; i < incoming.length; i += BATCH) {
        const chunk = incoming.slice(i, i + BATCH);
        const prev = await client.execute({
          sql: `SELECT payload FROM leads WHERE id IN (${chunk.map(() => "?").join(",")})`,
          args: chunk.map((l) => l.id),
        });
        const existing = new Map(
          prev.rows.map((r) => {
            const l = JSON.parse(String(r.payload)) as AnnotationLead;
            return [l.id, l] as const;
          })
        );
        await client.batch(
          chunk.map((raw) => {
            const lead = preserveLeadUserFields(raw, existing.get(raw.id));
            return {
              sql: `INSERT INTO leads (id, urgency_score, first_seen_at, payload)
                VALUES (?, ?, ?, ?)
                ON CONFLICT(id) DO UPDATE SET
                  urgency_score = MAX(leads.urgency_score, excluded.urgency_score),
                  payload = excluded.payload`,
              args: [lead.id, lead.urgencyScore, lead.firstSeenAt, toPayload(lead)],
            };
          }),
          "write"
        );
      }
      return incoming.length;
    },
    async listLeads(limit = 300) {
      const res = await client.execute({
        sql: `SELECT payload FROM leads ORDER BY urgency_score DESC, first_seen_at DESC LIMIT ?`,
        args: [limit],
      });
      return res.rows.map((r) => JSON.parse(String(r.payload)) as AnnotationLead);
    },
    async updateLeadStatus(id, patch) {
      const res = await client.execute({
        sql: `SELECT payload FROM leads WHERE id = ?`,
        args: [id],
      });
      if (res.rows.length === 0) return false;
      const current = JSON.parse(String(res.rows[0].payload)) as AnnotationLead;
      const updated = { ...current, ...patch };
      await client.execute({
        sql: `UPDATE leads SET payload = ? WHERE id = ?`,
        args: [toPayload(updated), id],
      });
      return true;
    },
  };
}

async function initNeonDriver(url: string): Promise<DbDriver> {
  const { neon } = await import("@neondatabase/serverless");
  const sql = neon(url);
  await sql`
    CREATE TABLE IF NOT EXISTS jobs (
      id TEXT PRIMARY KEY,
      dedup_key TEXT,
      published_at TEXT,
      first_seen_at TEXT,
      payload JSONB NOT NULL
    )
  `;
  await sql`
    CREATE TABLE IF NOT EXISTS leads (
      id TEXT PRIMARY KEY,
      urgency_score INTEGER,
      first_seen_at TEXT,
      payload JSONB NOT NULL
    )
  `;

  await sql`DELETE FROM jobs WHERE COALESCE(published_at, first_seen_at) < ${retentionCutoffIso()}`;

  return {
    kind: "neon",
    async upsertJobs(jobs) {
      for (let i = 0; i < jobs.length; i += BATCH) {
        const c = jobs.slice(i, i + BATCH);
        await sql`
          INSERT INTO jobs (id, dedup_key, published_at, first_seen_at, payload)
          SELECT t.id, t.dedup_key, t.published_at, t.first_seen_at, t.payload::jsonb
          FROM unnest(
            ${c.map((j) => j.id)}::text[],
            ${c.map((j) => j.dedupKey)}::text[],
            ${c.map((j) => j.publishedAt ?? null)}::text[],
            ${c.map((j) => j.firstSeenAt)}::text[],
            ${c.map((j) => toPayload(j))}::text[]
          ) AS t(id, dedup_key, published_at, first_seen_at, payload)
          ON CONFLICT (id) DO UPDATE SET
            published_at = COALESCE(EXCLUDED.published_at, jobs.published_at),
            payload = jsonb_set(
              EXCLUDED.payload,
              '{firstSeenAt}',
              COALESCE(jobs.payload->'firstSeenAt', EXCLUDED.payload->'firstSeenAt')
            )
        `;
      }
      return jobs.length;
    },
    async countJobs() {
      const rows = await sql`SELECT COUNT(*)::int AS n FROM jobs`;
      return Number(rows[0]?.n ?? 0);
    },
    async listJobs(limit = 500) {
      const rows = await sql`
        SELECT payload FROM jobs ORDER BY COALESCE(published_at, first_seen_at) DESC LIMIT ${limit}
      `;
      return rows.map((r) => r.payload as JobListing);
    },
    async upsertLeads(incoming) {
      for (let i = 0; i < incoming.length; i += BATCH) {
        const chunk = incoming.slice(i, i + BATCH);
        const prev = await sql`SELECT payload FROM leads WHERE id = ANY(${chunk.map((l) => l.id)}::text[])`;
        const existing = new Map(
          prev.map((r) => {
            const l = r.payload as AnnotationLead;
            return [l.id, l] as const;
          })
        );
        const c = chunk.map((raw) => preserveLeadUserFields(raw, existing.get(raw.id)));
        await sql`
          INSERT INTO leads (id, urgency_score, first_seen_at, payload)
          SELECT t.id, t.urgency_score, t.first_seen_at, t.payload::jsonb
          FROM unnest(
            ${c.map((l) => l.id)}::text[],
            ${c.map((l) => l.urgencyScore)}::int[],
            ${c.map((l) => l.firstSeenAt)}::text[],
            ${c.map((l) => toPayload(l))}::text[]
          ) AS t(id, urgency_score, first_seen_at, payload)
          ON CONFLICT (id) DO UPDATE SET
            urgency_score = GREATEST(leads.urgency_score, EXCLUDED.urgency_score),
            payload = EXCLUDED.payload
        `;
      }
      return incoming.length;
    },
    async listLeads(limit = 300) {
      const rows = await sql`
        SELECT payload FROM leads ORDER BY urgency_score DESC, first_seen_at DESC LIMIT ${limit}
      `;
      return rows.map((r) => r.payload as AnnotationLead);
    },
    async updateLeadStatus(id, patch) {
      const rows = await sql`SELECT payload FROM leads WHERE id = ${id}`;
      if (rows.length === 0) return false;
      const updated = { ...(rows[0].payload as AnnotationLead), ...patch };
      await sql`UPDATE leads SET payload = ${toPayload(updated)}::jsonb WHERE id = ${id}`;
      return true;
    },
  };
}

function getMemoryDriver(): DbDriver {
  return {
    kind: "memory",
    async upsertJobs(jobs) {
      for (const j of jobs) {
        const prev = memJobs.get(j.id);
        memJobs.set(j.id, prev ? { ...j, firstSeenAt: prev.firstSeenAt || j.firstSeenAt } : j);
      }
      return jobs.length;
    },
    async countJobs() {
      return memJobs.size;
    },
    async listJobs(limit = 500) {
      return Array.from(memJobs.values())
        .sort((a, b) => Date.parse(b.publishedAt || b.firstSeenAt) - Date.parse(a.publishedAt || a.firstSeenAt))
        .slice(0, limit);
    },
    async upsertLeads(leads) {
      for (const l of leads) memLeads.set(l.id, preserveLeadUserFields(l, memLeads.get(l.id)));
      return leads.length;
    },
    async listLeads(limit = 300) {
      return Array.from(memLeads.values())
        .sort((a, b) => b.urgencyScore - a.urgencyScore)
        .slice(0, limit);
    },
    async updateLeadStatus(id, patch) {
      const cur = memLeads.get(id);
      if (!cur) return false;
      memLeads.set(id, { ...cur, ...patch });
      return true;
    },
  };
}

export async function getServerDb(): Promise<DbDriver> {
  if (cachedDriver) return cachedDriver;
  const dbUrl = (process.env.DATABASE_URL || "").trim();

  try {
    if (dbUrl.startsWith("postgres://") || dbUrl.startsWith("postgresql://")) {
      cachedDriver = await initNeonDriver(dbUrl);
      return cachedDriver;
    }
    if (dbUrl.startsWith("libsql://") || dbUrl.startsWith("https://")) {
      cachedDriver = await initLibsqlDriver(dbUrl, process.env.TURSO_AUTH_TOKEN, "turso");
      return cachedDriver;
    }
    if (!process.env.VERCEL) {
      cachedDriver = await initLibsqlDriver("file:./data/globalpulse.db", undefined, "sqlite_local");
      return cachedDriver;
    }
  } catch (err) {
    console.warn("[JobsRadar DB] Falling back to ephemeral memory store:", err);
  }

  cachedDriver = getMemoryDriver();
  return cachedDriver;
}
