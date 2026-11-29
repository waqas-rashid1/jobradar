"use client";

import React, { useCallback, useEffect, useState } from "react";
import { ExternalLink, MessageSquare, Trash2, X } from "lucide-react";
import { safeHref } from "@/lib/net/safe-url";
import { api } from "@/lib/work/client";
import {
  APP_STATUSES,
  STATUS_LABELS,
  type AppStatus,
  type ApplicationEvent,
  type ApplicationRecord,
  type DocumentMeta,
  type PublicUser,
} from "@/types/work";
import { dangerButton, Field, formatDay, formatWhen, ghostButton, inputClass, Notice, primaryButton, StatusBadge } from "@/components/work/ui";

interface Props {
  appId: string;
  actor: PublicUser;
  onClose: () => void;
  /** Called with the saved record so lists can refresh. */
  onChanged: (app: ApplicationRecord) => void;
  onDeleted: (id: string) => void;
}

interface Draft {
  title: string;
  company: string;
  location: string;
  source: string;
  applyUrl: string;
  status: AppStatus;
  appliedOn: string;
  deadline: string;
  notes: string;
  coverLetter: string;
  documentId: string;
}

const toDraft = (a: ApplicationRecord): Draft => ({
  title: a.title,
  company: a.company,
  location: a.location,
  source: a.source,
  applyUrl: a.applyUrl,
  status: a.status,
  appliedOn: a.appliedOn ?? "",
  deadline: a.deadline ?? "",
  notes: a.notes,
  coverLetter: a.coverLetter,
  documentId: a.documentId ?? "",
});

function eventText(e: ApplicationEvent): string {
  if (e.type === "created") return `Added as ${e.toStatus ? STATUS_LABELS[e.toStatus] : "new"}`;
  if (e.type === "status") return `${e.fromStatus ? STATUS_LABELS[e.fromStatus] : "?"} to ${e.toStatus ? STATUS_LABELS[e.toStatus] : "?"}`;
  return e.note;
}

export function ApplicationDrawer({ appId, actor, onClose, onChanged, onDeleted }: Props) {
  const [app, setApp] = useState<ApplicationRecord | null>(null);
  const [events, setEvents] = useState<ApplicationEvent[]>([]);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [docs, setDocs] = useState<DocumentMeta[]>([]);
  const [comment, setComment] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);

  const canEdit = !!app && (actor.role === "admin" || app.userId === actor.id);

  const load = useCallback(async () => {
    try {
      const data = await api<{ application: ApplicationRecord; events: ApplicationEvent[] }>(`/api/applications/${appId}`);
      setApp(data.application);
      setEvents(data.events);
      setDraft(toDraft(data.application));
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not open that application.");
    }
  }, [appId]);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    if (!app || !canEdit) return;
    api<{ documents: DocumentMeta[] }>(`/api/documents?userId=${app.userId}`)
      .then((d) => setDocs(d.documents))
      .catch(() => setDocs([]));
  }, [app, canEdit]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const set = <K extends keyof Draft>(key: K, value: Draft[K]) => {
    setSaved(false);
    setDraft((d) => (d ? { ...d, [key]: value } : d));
  };

  async function save() {
    if (!app || !draft) return;
    setBusy(true);
    setError(null);
    try {
      const { application } = await api<{ application: ApplicationRecord }>(`/api/applications/${app.id}`, {
        method: "PATCH",
        json: {
          title: draft.title,
          company: draft.company,
          location: draft.location,
          source: draft.source,
          applyUrl: draft.applyUrl,
          status: draft.status,
          appliedOn: draft.appliedOn || null,
          deadline: draft.deadline || null,
          notes: draft.notes,
          coverLetter: draft.coverLetter,
          documentId: draft.documentId || null,
        },
      });
      onChanged(application);
      await load();
      setSaved(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not save.");
    } finally {
      setBusy(false);
    }
  }

  async function postComment() {
    if (!app || !comment.trim()) return;
    setBusy(true);
    setError(null);
    try {
      const data = await api<{ events: ApplicationEvent[] }>(`/api/applications/${app.id}/comments`, { method: "POST", json: { note: comment } });
      setEvents(data.events);
      setComment("");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not post the comment.");
    } finally {
      setBusy(false);
    }
  }

  async function remove() {
    if (!app) return;
    setBusy(true);
    try {
      await api(`/api/applications/${app.id}`, { method: "DELETE" });
      onDeleted(app.id);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not delete.");
      setBusy(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-black/50 backdrop-blur-sm" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <aside role="dialog" aria-modal="true" aria-label="Application details" className="flex h-full w-full max-w-xl flex-col border-l border-slate-800 bg-panel shadow-2xl">
        <header className="flex items-start justify-between gap-3 border-b border-slate-800 p-4">
          <div className="min-w-0">
            {app ? (
              <>
                <h2 className="truncate text-base font-semibold text-slate-50">{app.title}</h2>
                <p className="mt-0.5 truncate text-xs text-slate-400">
                  {app.company}
                  {app.userId !== actor.id ? ` • ${app.userName}` : ""}
                </p>
                <div className="mt-2 flex items-center gap-2">
                  <StatusBadge status={app.status} />
                  {app.applyUrl && (
                    <a href={safeHref(app.applyUrl)} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-[11px] text-cyan-300 hover:underline">
                      Open job <ExternalLink className="h-3 w-3" />
                    </a>
                  )}
                </div>
              </>
            ) : (
              <p className="text-xs text-slate-400">{error ?? "Loading..."}</p>
            )}
          </div>
          <button type="button" onClick={onClose} aria-label="Close" className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-800 hover:text-slate-50">
            <X className="h-4 w-4" />
          </button>
        </header>

        {app && draft && (
          <div className="flex-1 space-y-5 overflow-y-auto p-4">
            {error && <Notice tone="error">{error}</Notice>}
            {!canEdit && <Notice tone="info">You can read this and leave comments. Only {app.userName} or an admin can change it.</Notice>}

            <fieldset disabled={!canEdit || busy} className="space-y-3">
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <Field label="Status">
                  <select value={draft.status} onChange={(e) => set("status", e.target.value as AppStatus)} className={inputClass}>
                    {APP_STATUSES.map((s) => (
                      <option key={s} value={s}>
                        {STATUS_LABELS[s]}
                      </option>
                    ))}
                  </select>
                </Field>
                <Field label="Found on">
                  <input value={draft.source} onChange={(e) => set("source", e.target.value)} className={inputClass} maxLength={100} />
                </Field>
                <Field label="Job title">
                  <input value={draft.title} onChange={(e) => set("title", e.target.value)} className={inputClass} maxLength={300} />
                </Field>
                <Field label="Company">
                  <input value={draft.company} onChange={(e) => set("company", e.target.value)} className={inputClass} maxLength={200} />
                </Field>
                <Field label="Location">
                  <input value={draft.location} onChange={(e) => set("location", e.target.value)} className={inputClass} maxLength={300} />
                </Field>
                <Field label="Job link">
                  <input value={draft.applyUrl} onChange={(e) => set("applyUrl", e.target.value)} className={inputClass} inputMode="url" />
                </Field>
                <Field label="Applied on">
                  <input type="date" value={draft.appliedOn} onChange={(e) => set("appliedOn", e.target.value)} className={inputClass} />
                </Field>
                <Field label="Apply by (deadline)">
                  <input type="date" value={draft.deadline} onChange={(e) => set("deadline", e.target.value)} className={inputClass} />
                </Field>
              </div>
              <Field label="CV / document used" hint={docs.length === 0 && canEdit ? "Upload documents in the Documents tab to attach them here." : undefined}>
                <select value={draft.documentId} onChange={(e) => set("documentId", e.target.value)} className={inputClass}>
                  <option value="">None</option>
                  {docs.map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.title} ({d.docType})
                    </option>
                  ))}
                </select>
              </Field>
              <Field label="Notes">
                <textarea value={draft.notes} onChange={(e) => set("notes", e.target.value)} rows={3} maxLength={10000} className={inputClass} />
              </Field>
              <Field label="Cover letter">
                <textarea value={draft.coverLetter} onChange={(e) => set("coverLetter", e.target.value)} rows={4} maxLength={20000} className={inputClass} />
              </Field>
            </fieldset>

            {canEdit && (
              <div className="flex flex-wrap items-center gap-2">
                <button type="button" onClick={save} disabled={busy} className={primaryButton}>
                  {busy ? "Saving..." : "Save changes"}
                </button>
                {saved && <span className="text-xs text-emerald-300">Saved</span>}
                <span className="flex-1" />
                {confirmDelete ? (
                  <>
                    <span className="text-xs text-slate-400">Delete for good?</span>
                    <button type="button" onClick={remove} disabled={busy} className={dangerButton}>
                      Yes, delete
                    </button>
                    <button type="button" onClick={() => setConfirmDelete(false)} className={ghostButton}>
                      Keep
                    </button>
                  </>
                ) : (
                  <button type="button" onClick={() => setConfirmDelete(true)} className={dangerButton}>
                    <Trash2 className="h-3.5 w-3.5" /> Delete
                  </button>
                )}
              </div>
            )}

            <section>
              <h3 className="mb-2 flex items-center gap-1.5 text-xs font-semibold text-slate-200">
                <MessageSquare className="h-3.5 w-3.5" /> History and comments
              </h3>
              <ol className="space-y-2.5 border-l border-slate-800 pl-4">
                {events.map((e) => (
                  <li key={e.id} className="relative">
                    <span className={`absolute top-1.5 -left-[21px] h-2 w-2 rounded-full ${e.type === "comment" ? "bg-violet-400" : "bg-cyan-400"}`} />
                    <p className={`text-xs ${e.type === "comment" ? "rounded-lg border border-slate-800 bg-slate-950 p-2 text-slate-200" : "text-slate-300"}`}>
                      {eventText(e)}
                    </p>
                    <p className="mt-0.5 text-[10px] text-slate-500">
                      {e.actorName} • {formatWhen(e.createdAt)} • {formatDay(e.createdAt)}
                    </p>
                  </li>
                ))}
              </ol>
              <div className="mt-3 flex gap-2">
                <input
                  value={comment}
                  onChange={(e) => setComment(e.target.value)}
                  onKeyDown={(e) => e.key === "Enter" && void postComment()}
                  placeholder={actor.role === "manager" ? "Leave feedback for this person..." : "Add a comment..."}
                  maxLength={2000}
                  className={inputClass}
                />
                <button type="button" onClick={postComment} disabled={busy || !comment.trim()} className={`${ghostButton} shrink-0`}>
                  Post
                </button>
              </div>
            </section>
          </div>
        )}
      </aside>
    </div>
  );
}
