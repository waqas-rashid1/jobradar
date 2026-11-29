"use client";

import React, { useState } from "react";
import { Wand2 } from "lucide-react";
import { api, type TrackResult } from "@/lib/work/client";
import { APP_STATUSES, STATUS_LABELS, type AppStatus } from "@/types/work";
import { Field, ghostButton, inputClass, Modal, Notice, primaryButton } from "@/components/work/ui";

interface Props {
  onClose: () => void;
  onCreate: (input: Record<string, unknown>) => Promise<TrackResult>;
}

export function AddApplicationModal({ onClose, onCreate }: Props) {
  const [url, setUrl] = useState("");
  const [title, setTitle] = useState("");
  const [company, setCompany] = useState("");
  const [location, setLocation] = useState("");
  const [source, setSource] = useState("");
  const [deadline, setDeadline] = useState("");
  const [status, setStatus] = useState<AppStatus>("applied");
  const [notes, setNotes] = useState("");
  const [busy, setBusy] = useState(false);
  const [reading, setReading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);

  async function readLink() {
    setReading(true);
    setError(null);
    setInfo(null);
    try {
      const data = await api<{ title: string; company: string; location: string; deadline: string | null; source: string; applyUrl: string }>(
        `/api/jobs/prefill?url=${encodeURIComponent(url.trim())}`
      );
      setTitle((v) => v || data.title);
      setCompany((v) => v || data.company);
      setLocation((v) => v || data.location);
      setSource((v) => v || data.source);
      if (data.deadline) setDeadline((v) => v || data.deadline!);
      setUrl(data.applyUrl);
      setInfo("Filled in what the page told us. Check it before saving.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not read that link. Fill the form by hand.");
    } finally {
      setReading(false);
    }
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const result = await onCreate({
        title, company, location, source, applyUrl: url.trim(), status,
        deadline: deadline || null, notes,
      });
      if (!result.created) {
        setError("You already track this job. It is in your pipeline.");
        setBusy(false);
        return;
      }
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not save.");
      setBusy(false);
    }
  }

  return (
    <Modal title="Add an application" onClose={onClose} wide>
      <form onSubmit={submit} className="space-y-4">
        {error && <Notice tone="error">{error}</Notice>}
        {info && <Notice tone="info">{info}</Notice>}
        <Field label="Job link (optional)" hint="Paste the link and press Read link to fill in the rest. We use it to spot jobs a teammate already applied to.">
          <div className="flex gap-2">
            <input value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://..." className={inputClass} inputMode="url" />
            <button type="button" onClick={readLink} disabled={reading || !/^https?:\/\//i.test(url.trim())} className={`${ghostButton} shrink-0`}>
              <Wand2 className="h-3.5 w-3.5" /> {reading ? "Reading..." : "Read link"}
            </button>
          </div>
        </Field>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <Field label="Job title">
            <input required value={title} onChange={(e) => setTitle(e.target.value)} className={inputClass} maxLength={300} />
          </Field>
          <Field label="Company">
            <input required value={company} onChange={(e) => setCompany(e.target.value)} className={inputClass} maxLength={200} />
          </Field>
          <Field label="Location">
            <input value={location} onChange={(e) => setLocation(e.target.value)} className={inputClass} maxLength={300} />
          </Field>
          <Field label="Found on">
            <input value={source} onChange={(e) => setSource(e.target.value)} placeholder="LinkedIn, Indeed, referral..." className={inputClass} maxLength={100} />
          </Field>
          <Field label="Status">
            <select value={status} onChange={(e) => setStatus(e.target.value as AppStatus)} className={inputClass}>
              {APP_STATUSES.map((s) => (
                <option key={s} value={s}>
                  {STATUS_LABELS[s]}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Apply by (deadline)">
            <input type="date" value={deadline} onChange={(e) => setDeadline(e.target.value)} className={inputClass} />
          </Field>
        </div>
        <Field label="Notes">
          <textarea value={notes} onChange={(e) => setNotes(e.target.value)} rows={3} maxLength={10000} className={inputClass} />
        </Field>
        <div className="flex justify-end gap-2">
          <button type="button" onClick={onClose} className={ghostButton}>
            Cancel
          </button>
          <button type="submit" disabled={busy} className={primaryButton}>
            {busy ? "Saving..." : "Save application"}
          </button>
        </div>
      </form>
    </Modal>
  );
}
