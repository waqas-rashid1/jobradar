import { randomUUID } from "node:crypto";
import { getSql, nowIso, type Row } from "@/lib/db/sql";
import { badRequest, forbiddenError, notFound } from "@/lib/work/errors";
import { canViewUser } from "@/lib/work/users";
import { DOCUMENT_TYPES, type DocumentMeta, type DocumentType, type PublicUser } from "@/types/work";

/** Vercel rejects request bodies over ~4.5 MB, so stay safely under it. */
export const MAX_DOCUMENT_BYTES = 4 * 1024 * 1024;

type Kind = { mime: string; ext: string };

/** What the file really is, judged by its first bytes, not by the name or type the browser claims. */
export function sniffDocument(bytes: Uint8Array): Kind | null {
  const startsWith = (sig: number[]) => sig.every((b, i) => bytes[i] === b);
  if (startsWith([0x25, 0x50, 0x44, 0x46])) return { mime: "application/pdf", ext: "pdf" }; // %PDF
  if (startsWith([0x50, 0x4b, 0x03, 0x04])) {
    return { mime: "application/vnd.openxmlformats-officedocument.wordprocessingml.document", ext: "docx" };
  }
  if (startsWith([0xd0, 0xcf, 0x11, 0xe0])) return { mime: "application/msword", ext: "doc" };
  return null;
}

function toMeta(row: Row): DocumentMeta {
  return {
    id: String(row.id),
    userId: String(row.user_id),
    userName: String(row.user_name ?? ""),
    title: String(row.title),
    docType: String(row.doc_type) as DocumentType,
    companyTag: String(row.company_tag ?? ""),
    roleTag: String(row.role_tag ?? ""),
    filename: String(row.filename),
    mime: String(row.mime),
    size: Number(row.size),
    createdAt: String(row.created_at),
  };
}

const META_COLUMNS = `d.id, d.user_id, d.title, d.doc_type, d.company_tag, d.role_tag, d.filename, d.mime, d.size, d.created_at, u.name AS user_name`;

export interface NewDocument {
  title: string;
  docType: string;
  companyTag?: string;
  roleTag?: string;
  filename: string;
  bytes: Uint8Array;
}

export async function addDocument(actor: PublicUser, input: NewDocument): Promise<DocumentMeta> {
  const title = input.title.trim();
  if (title.length < 2 || title.length > 100) throw badRequest("Give the document a title (2 to 100 characters).");
  if (!DOCUMENT_TYPES.includes(input.docType as DocumentType)) throw badRequest("Pick a document type.");
  if (input.bytes.length === 0) throw badRequest("That file is empty.");
  if (input.bytes.length > MAX_DOCUMENT_BYTES) throw badRequest("Files must be 4 MB or smaller.");
  const kind = sniffDocument(input.bytes);
  if (!kind) throw badRequest("Only PDF, DOC, or DOCX files are allowed.");

  const safeName = input.filename.replace(/[^\w.\- ]+/g, "_").slice(0, 120) || `document.${kind.ext}`;
  const id = randomUUID();
  const db = await getSql();
  await db.query(
    `INSERT INTO documents (id, user_id, title, doc_type, company_tag, role_tag, filename, mime, size, content, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      id, actor.id, title, input.docType, (input.companyTag ?? "").trim().slice(0, 100), (input.roleTag ?? "").trim().slice(0, 100),
      safeName, kind.mime, input.bytes.length, Buffer.from(input.bytes).toString("base64"), nowIso(),
    ]
  );
  const rows = await db.query(`SELECT ${META_COLUMNS} FROM documents d JOIN users u ON u.id = d.user_id WHERE d.id = ?`, [id]);
  return toMeta(rows[0]);
}

export async function listDocuments(actor: PublicUser, userId?: string): Promise<DocumentMeta[]> {
  const targetId = userId ?? actor.id;
  if (!(await canViewUser(actor, targetId))) throw forbiddenError();
  const db = await getSql();
  const rows = await db.query(
    `SELECT ${META_COLUMNS} FROM documents d JOIN users u ON u.id = d.user_id WHERE d.user_id = ? ORDER BY d.created_at DESC`,
    [targetId]
  );
  return rows.map(toMeta);
}

export async function readDocument(actor: PublicUser, id: string): Promise<{ meta: DocumentMeta; bytes: Buffer }> {
  const db = await getSql();
  const rows = await db.query(`SELECT ${META_COLUMNS}, d.content FROM documents d JOIN users u ON u.id = d.user_id WHERE d.id = ?`, [id]);
  if (!rows[0]) throw notFound("That document no longer exists.");
  const meta = toMeta(rows[0]);
  if (!(await canViewUser(actor, meta.userId))) throw forbiddenError();
  return { meta, bytes: Buffer.from(String(rows[0].content), "base64") };
}

export async function deleteDocument(actor: PublicUser, id: string): Promise<void> {
  const db = await getSql();
  const rows = await db.query(`SELECT user_id FROM documents WHERE id = ?`, [id]);
  if (!rows[0]) throw notFound("That document no longer exists.");
  if (actor.role !== "admin" && String(rows[0].user_id) !== actor.id) throw forbiddenError();
  await db.batch([
    { sql: `UPDATE applications SET document_id = NULL WHERE document_id = ?`, args: [id] },
    { sql: `DELETE FROM documents WHERE id = ?`, args: [id] },
  ]);
}
