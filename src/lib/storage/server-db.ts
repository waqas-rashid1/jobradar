import fs from "fs";
import path from "path";
import type { AnnotationLead, JobListing } from "@/types";

interface DbDriver {
  kind: "neon" | "turso" | "sqlite_local" | "memory";
  upsertJobs: (jobs: JobListing[]) => Promise<number>;
  listJobs: (limit?: number) => Promise<JobListing[]>;
  upsertLeads: (leads: AnnotationLead[]) => Promise<number>;
  listLeads: (limit?: number) => Promise<AnnotationLead[]>;
  updateLeadStatus: (
    id: string,
    patch: Partial<Pick<AnnotationLead, "pipelineStatus" | "notes" | "draftedEmail" | "draftedLinkedinDm">>
  ) => Promise<boolean>;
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

  return {
    kind,
    async upsertJobs(jobs) {
      for (const job of jobs) {
        await client.execute({
          sql: `INSERT INTO jobs (id, dedup_key, published_at, first_seen_at, payload)
                VALUES (?, ?, ?, ?, ?)
                ON CONFLICT(id) DO UPDATE SET
                  published_at = COALESCE(excluded.published_at, jobs.published_at),
                  payload = json_set(
                    excluded.payload,
                    '$.firstSeenAt',
                    COALESCE(json_extract(jobs.payload, '$.firstSeenAt'), json_extract(excluded.payload, '$.firstSeenAt'))
                  )`,
          args: [
            job.id,
            job.dedupKey,
            job.publishedAt ?? null,
            job.firstSeenAt,
            JSON.stringify(job),
          ],
        });
      }
      return jobs.length;
    },
    async listJobs(limit = 500) {
      const res = await client.execute({
        sql: `SELECT payload FROM jobs ORDER BY COALESCE(published_at, first_seen_at) DESC LIMIT ?`,
        args: [limit],
      });
      return res.rows.map((r) => JSON.parse(String(r.payload)) as JobListing);
    },
    async upsertLeads(incoming) {
      for (const raw of incoming) {
        const prev = await client.execute({ sql: `SELECT payload FROM leads WHERE id = ?`, args: [raw.id] });
        const lead = preserveLeadUserFields(
          raw,
          prev.rows.length ? (JSON.parse(String(prev.rows[0].payload)) as AnnotationLead) : null
        );
        await client.execute({
          sql: `INSERT INTO leads (id, urgency_score, first_seen_at, payload)
                VALUES (?, ?, ?, ?)
                ON CONFLICT(id) DO UPDATE SET
                  urgency_score = MAX(leads.urgency_score, excluded.urgency_score),
                  payload = excluded.payload`,
          args: [lead.id, lead.urgencyScore, lead.firstSeenAt, JSON.stringify(lead)],
        });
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
        args: [JSON.stringify(updated), id],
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

  return {
    kind: "neon",
    async upsertJobs(jobs) {
      for (const job of jobs) {
        await sql`
          INSERT INTO jobs (id, dedup_key, published_at, first_seen_at, payload)
          VALUES (${job.id}, ${job.dedupKey}, ${job.publishedAt}, ${job.firstSeenAt}, ${JSON.stringify(job)}::jsonb)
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
    async listJobs(limit = 500) {
      const rows = await sql`
        SELECT payload FROM jobs ORDER BY COALESCE(published_at, first_seen_at) DESC LIMIT ${limit}
      `;
      return rows.map((r) => r.payload as JobListing);
    },
    async upsertLeads(incoming) {
      for (const raw of incoming) {
        const prev = await sql`SELECT payload FROM leads WHERE id = ${raw.id}`;
        const lead = preserveLeadUserFields(raw, prev.length ? (prev[0].payload as AnnotationLead) : null);
        await sql`
          INSERT INTO leads (id, urgency_score, first_seen_at, payload)
          VALUES (${lead.id}, ${lead.urgencyScore}, ${lead.firstSeenAt}, ${JSON.stringify(lead)}::jsonb)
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
      await sql`UPDATE leads SET payload = ${JSON.stringify(updated)}::jsonb WHERE id = ${id}`;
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
    console.warn("[GlobalPulse DB] Falling back to ephemeral memory store:", err);
  }

  cachedDriver = getMemoryDriver();
  return cachedDriver;
}
