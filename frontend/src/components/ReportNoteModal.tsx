"use client";

import { Flag, X } from "lucide-react";
import { useEffect, useRef, useState, type FormEvent } from "react";
import EqualizerLoader from "@/components/EqualizerLoader";
import { useToast } from "@/components/ToastProvider";
import { reportNote } from "@/lib/api";
import { REPORT_REASONS, type NoteContribution, type ReportReason } from "@/lib/subjects";

interface ReportNoteModalProps {
  note: NoteContribution | null;
  onClose: () => void;
  onSubmitted?: () => void;
}

export function ReportNoteModal({ note, onClose, onSubmitted }: ReportNoteModalProps) {
  const { showToast } = useToast();
  const [reason, setReason] = useState<ReportReason>("wrong/misleading");
  const [details, setDetails] = useState("");
  const [error, setError] = useState("");
  const [submitting, setSubmitting] = useState(false);

  const selectRef = useRef<HTMLSelectElement>(null);
  const onCloseRef = useRef(onClose);
  const submittingRef = useRef(submitting);
  onCloseRef.current = onClose;
  submittingRef.current = submitting;

  const noteId = note?.id ?? null;

  useEffect(() => {
    if (!noteId) return;
    setReason("wrong/misleading");
    setDetails("");
    setError("");
    setSubmitting(false);

    const timer = window.setTimeout(() => {
      selectRef.current?.focus();
    }, 15);
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !submittingRef.current) {
        onCloseRef.current();
      }
    };
    window.addEventListener("keydown", handleKey);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener("keydown", handleKey);
    };
  }, [noteId]);

  if (!note) return null;

  const selectedReasonMeta = REPORT_REASONS.find((r) => r.value === reason);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (submitting) return;
    setError("");
    setSubmitting(true);

    const res = await reportNote(note.id, {
      reason,
      details: details.trim(),
    });
    setSubmitting(false);

    if (!res.ok) {
      setError(res.error);
      return;
    }

    showToast("Report submitted. Thank you for helping keep BatchNotes accurate.", "success");
    onSubmitted?.();
    onClose();
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="report-note-title"
      onClick={() => !submitting && onClose()}
      className="fixed inset-0 z-[60] flex items-center justify-center bg-backdrop p-4 backdrop-blur-[2px]"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-md rounded-2xl border border-border-strong bg-raised p-6 shadow-xl"
      >
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-start gap-3">
            <span className="grid size-10 shrink-0 place-items-center rounded-lg bg-warning-soft text-warning">
              <Flag className="size-5" aria-hidden="true" />
            </span>
            <div>
              <h2 id="report-note-title" className="font-display text-lg font-bold text-fg">
                Report this note
              </h2>
              <p className="mt-0.5 text-xs text-fg-muted">
                {note.topic} · {note.subjectCode} (Module {note.moduleNumber})
              </p>
            </div>
          </div>
          <button
            type="button"
            disabled={submitting}
            onClick={onClose}
            aria-label="Close report dialog"
            className="min-h-11 min-w-11 grid place-items-center rounded-lg text-fg-muted hover:bg-sunken hover:text-fg disabled:opacity-50"
          >
            <X className="size-4" aria-hidden="true" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="mt-4 space-y-4">
          {error && (
            <div
              role="alert"
              className="rounded-lg border border-danger/30 bg-danger-soft px-3 py-2 text-xs font-medium text-danger"
            >
              {error}
            </div>
          )}

          <div>
            <label htmlFor="report-reason" className="mb-1.5 block text-xs font-bold text-fg">
              Reason
            </label>
            <select
              ref={selectRef}
              id="report-reason"
              value={reason}
              onChange={(e) => setReason(e.target.value as ReportReason)}
              className="min-h-11 w-full rounded-lg border border-border bg-surface px-3 py-2 text-sm text-fg focus:border-primary focus:outline-none"
            >
              {REPORT_REASONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
            {selectedReasonMeta && (
              <p className="mt-1 text-xs text-fg-muted">{selectedReasonMeta.description}</p>
            )}
          </div>

          <div>
            <label htmlFor="report-details" className="mb-1.5 block text-xs font-bold text-fg">
              Additional details <span className="font-normal text-fg-subtle">(optional)</span>
            </label>
            <textarea
              id="report-details"
              rows={3}
              maxLength={1000}
              value={details}
              onChange={(e) => setDetails(e.target.value)}
              placeholder="Share page numbers, missing formulas, or copyright context…"
              className="w-full rounded-lg border border-border bg-surface px-3 py-2 text-sm text-fg placeholder:text-fg-subtle focus:border-primary focus:outline-none"
            />
            <p className="mt-1 text-right text-[11px] tabular-nums text-fg-subtle">
              {details.length}/1000
            </p>
          </div>

          <div className="flex justify-end gap-2.5 pt-1">
            <button
              type="button"
              disabled={submitting}
              onClick={onClose}
              className="min-h-11 rounded-lg border border-border bg-surface px-4 py-2 text-sm font-medium text-fg hover:bg-sunken disabled:opacity-50"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="inline-flex min-h-11 min-w-36 items-center justify-center rounded-lg bg-primary px-4 py-2 text-sm font-bold text-on-primary hover:opacity-90 disabled:opacity-50"
            >
              {submitting ? <EqualizerLoader size="sm" label="Submitting…" /> : "Submit Report"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
