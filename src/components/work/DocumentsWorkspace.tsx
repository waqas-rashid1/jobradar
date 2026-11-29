"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import { Download, FileText, Trash2, Upload } from "lucide-react";
import { api } from "@/lib/work/client";
import { DOCUMENT_TYPES, type DocumentMeta, type DocumentType } from "@/types/work";
import { dangerButton, Field, formatDay, ghostButton, inputClass, Notice, Panel, primaryButton } from "@/components/work/ui";

const kb = (bytes: number) => (bytes >= 1024 * 1024 ? `${(bytes / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`);

/** Resumes, cover letters and portfolios, kept per person, tagged by company and role. */
export function DocumentsWorkspace() {
  const [docs, setDocs] = useState<DocumentMeta[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [ok, setOk] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [title, setTitle] = useState("");
  const [docType, setDocType] = useState<DocumentType>("Resume");
  const [companyTag, setCompanyTag] = useState("");
  const [roleTag, setRoleTag] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [filter, setFilter] = useState("");
  const fileInput = useRef<HTMLInputElement>(null);

  const load = useCallback(async () => {
    try {
      setDocs((await api<{ documents: DocumentMeta[] }>("/api/documents")).documents);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not load documents.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  async function upload(e: React.FormEvent) {
    e.preventDefault();
    if (!file) return;
    setBusy(true);
    setError(null);
    setOk(null);
    try {
      const form = new FormData();
      form.set("file", file);
      form.set("title", title);
      form.set("docType", docType);
      form.set("companyTag", companyTag);
      form.set("roleTag", roleTag);
      await api("/api/documents", { method: "POST", body: form });
      setOk("Uploaded.");
      setTitle("");
      setCompanyTag("");
      setRoleTag("");
      setFile(null);
      if (fileInput.current) fileInput.current.value = "";
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Upload failed.");
    } finally {
      setBusy(false);
    }
  }

  async function remove(doc: DocumentMeta) {
    if (!window.confirm(`Delete "${doc.title}"? Applications using it will lose the attachment.`)) return;
    try {
      await api(`/api/documents/${doc.id}`, { method: "DELETE" });
      setDocs((prev) => prev.filter((d) => d.id !== doc.id));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not delete.");
    }
  }

  const shown = docs.filter((d) => `${d.title} ${d.docType} ${d.companyTag} ${d.roleTag}`.toLowerCase().includes(filter.trim().toLowerCase()));

  return (
    <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
      <Panel className="h-fit">
        <h2 className="mb-3 flex items-center gap-1.5 text-sm font-semibold text-slate-50">
          <Upload className="h-4 w-4 text-cyan-300" /> Upload a document
        </h2>
        <form onSubmit={upload} className="space-y-3">
          {error && <Notice tone="error">{error}</Notice>}
          {ok && <Notice tone="ok">{ok}</Notice>}
          <Field label="File" hint="PDF, DOC or DOCX, up to 4 MB.">
            <input
              ref={fileInput}
              type="file"
              required
              accept=".pdf,.doc,.docx,application/pdf,application/msword,application/vnd.openxmlformats-officedocument.wordprocessingml.document"
              onChange={(e) => {
                const f = e.target.files?.[0] ?? null;
                setFile(f);
                if (f && !title) setTitle(f.name.replace(/\.[^.]+$/, ""));
              }}
              className={`${inputClass} file:mr-3 file:rounded-md file:border-0 file:bg-slate-800 file:px-2.5 file:py-1 file:text-xs file:text-slate-200`}
            />
          </Field>
          <Field label="Title">
            <input value={title} onChange={(e) => setTitle(e.target.value)} required minLength={2} maxLength={100} className={inputClass} />
          </Field>
          <Field label="Type">
            <select value={docType} onChange={(e) => setDocType(e.target.value as DocumentType)} className={inputClass}>
              {DOCUMENT_TYPES.map((t) => (
                <option key={t}>{t}</option>
              ))}
            </select>
          </Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Company tag">
              <input value={companyTag} onChange={(e) => setCompanyTag(e.target.value)} maxLength={100} className={inputClass} placeholder="Optional" />
            </Field>
            <Field label="Role tag">
              <input value={roleTag} onChange={(e) => setRoleTag(e.target.value)} maxLength={100} className={inputClass} placeholder="Optional" />
            </Field>
          </div>
          <button type="submit" disabled={busy || !file} className={`${primaryButton} w-full`}>
            {busy ? "Uploading..." : "Upload"}
          </button>
        </form>
      </Panel>

      <div className="space-y-3 lg:col-span-2">
        <input value={filter} onChange={(e) => setFilter(e.target.value)} placeholder="Search by title, type, company or role..." className={inputClass} />
        {loading ? (
          <p className="py-8 text-center text-xs text-slate-500">Loading documents...</p>
        ) : shown.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-slate-800 bg-panel p-10 text-center text-xs text-slate-400">
            {docs.length === 0 ? "No documents yet. Upload your CV and tailor one per role." : "No documents match your search."}
          </div>
        ) : (
          <ul className="space-y-2">
            {shown.map((d) => (
              <li key={d.id} className="flex flex-wrap items-center gap-3 rounded-2xl border border-slate-800 bg-panel p-3.5">
                <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-cyan-500/15 text-cyan-300">
                  <FileText className="h-4 w-4" />
                </span>
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-medium text-slate-50">{d.title}</p>
                  <p className="truncate text-[11px] text-slate-400">
                    {d.docType} • {kb(d.size)} • {formatDay(d.createdAt)}
                    {d.companyTag ? ` • ${d.companyTag}` : ""}
                    {d.roleTag ? ` • ${d.roleTag}` : ""}
                  </p>
                </div>
                <a href={`/api/documents/${d.id}`} className={ghostButton} download>
                  <Download className="h-3.5 w-3.5" /> Download
                </a>
                <button type="button" onClick={() => remove(d)} className={dangerButton} aria-label={`Delete ${d.title}`}>
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
