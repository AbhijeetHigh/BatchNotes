"use client";

import { AlertTriangle, Clock, ShieldAlert, Trash2, X } from "lucide-react";
import { useState, type FormEvent } from "react";
import EqualizerLoader from "@/components/EqualizerLoader";
import type { NoteContribution } from "@/lib/subjects";

interface PermanentDeleteNoteModalProps {
  note: NoteContribution;
  cooloffHours: number;
  submitting: boolean;
  error: string;
  onClose: () => void;
  onConfirm: (payload: {
    confirm: "PERMANENT_DELETE";
    reason: string;
    reasonCategory: "standard" | "copyright_illegal";
    secondConfirm?: string;
  }) => Promise<void> | void;
}

export function PermanentDeleteNoteModal({
  note,
  cooloffHours,
  submitting,
  error,
  onClose,
  onConfirm,
}: PermanentDeleteNoteModalProps) {
  const [reasonCategory, setReasonCategory] = useState<"standard" | "copyright_illegal">("standard");
  const [reason, setReason] = useState("");
  const [typedConfirm, setTypedConfirm] = useState("");
  const [secondConfirm, setSecondConfirm] = useState("");
  const [acknowledgedIrreversible, setAcknowledgedIrreversible] = useState(false);
  const [localError, setLocalError] = useState("");

  const isSoftDeleted = note.visibility === "hidden" || note.visibility === "removed";
  const anchorIso = note.softDeletedAt || note.updatedAt || note.createdAt;
  const anchorMs = anchorIso ? Date.parse(anchorIso) : NaN;
  const elapsedHours = Number.isFinite(anchorMs) ? Math.max(0, (Date.now() - anchorMs) / 3_600_000) : 0;
  const remainingHours = Math.max(0, cooloffHours - elapsedHours);
  const cooloffSatisfied = cooloffHours <= 0 || (isSoftDeleted && remainingHours <= 0);
  const requiresImmediateSecondConfirm = cooloffHours > 0 && reasonCategory === "copyright_illegal";

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (submitting) return;

    const cleanReason = reason.trim();
    if (cleanReason.length < 5) {
      setLocalError("Please enter a mandatory deletion reason (at least 5 characters).");
      return;
    }
    if (typedConfirm.trim() !== "PERMANENT_DELETE") {
      setLocalError("Type PERMANENT_DELETE exactly to confirm.");
      return;
    }
    if (!acknowledgedIrreversible) {
      setLocalError("Confirm that you understand this deletion is permanent and irreversible.");
      return;
    }
    if (reasonCategory === "standard" && !cooloffSatisfied) {
      setLocalError(
        isSoftDeleted
          ? `Cooling-off lock active (${remainingHours.toFixed(1)}h remaining). Wait or select Copyright / Illegal.`
          : "Soft-delete (hide) this note first, or select Copyright / Illegal with second confirmation.",
      );
      return;
    }
    if (requiresImmediateSecondConfirm && secondConfirm.trim() !== "CONFIRM_IMMEDIATE_DELETE") {
      setLocalError("Type CONFIRM_IMMEDIATE_DELETE in the second confirmation box to bypass cooling-off.");
      return;
    }

    setLocalError("");
    await onConfirm({
      confirm: "PERMANENT_DELETE",
      reason: cleanReason,
      reasonCategory,
      secondConfirm: requiresImmediateSecondConfirm ? secondConfirm.trim() : undefined,
    });
  };

  const displayError = localError || error;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="perm-del-modal-title"
      onClick={() => !submitting && onClose()}
      className="fixed inset-0 z-50 flex items-center justify-center bg-backdrop p-4 backdrop-blur-[2px]"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-2xl border border-danger/45 bg-raised p-6 shadow-xl"
      >
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-danger-soft text-danger">
              <AlertTriangle className="size-4" aria-hidden="true" />
            </span>
            <div>
              <h2 id="perm-del-modal-title" className="font-display text-base font-bold text-fg">
                Permanent Delete (Irreversible)
              </h2>
              <p className="text-xs text-fg-muted">
                {note.subjectCode} · {note.topic}
              </p>
            </div>
          </div>
          <button
            type="button"
            disabled={submitting}
            onClick={onClose}
            aria-label="Close permanent delete modal"
            className="grid size-8 place-items-center rounded-lg text-fg-muted hover:bg-sunken hover:text-fg disabled:opacity-50"
          >
            <X className="size-4" aria-hidden="true" />
          </button>
        </div>

        <div className="mt-4 rounded-xl border border-danger/35 bg-danger-soft/45 p-3 text-xs leading-relaxed text-danger">
          <strong>Irreversible action:</strong> This permanently deletes the stored PDF file, database record,
          reports, votes, and appeals. It cannot be undone or restored.
        </div>

        {cooloffHours > 0 && (
          <div className="mt-3 flex items-start gap-2 rounded-xl border border-border bg-surface p-3 text-xs text-fg-muted">
            <Clock className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden="true" />
            <div>
              {cooloffSatisfied ? (
                <span className="font-medium text-success">
                  {cooloffHours}h cooling-off period after soft delete has elapsed. Standard permanent delete is unlocked.
                </span>
              ) : isSoftDeleted ? (
                <span>
                  <strong className="text-fg">Cooling-off active:</strong> {remainingHours.toFixed(1)}h remaining of{" "}
                  {cooloffHours}h window since soft delete. Use <em>Copyright / Illegal</em> only for urgent legal
                  removals.
                </span>
              ) : (
                <span>
                  <strong className="text-fg">Not yet soft-deleted:</strong> Standard permanent deletion requires
                  soft-deleting (hiding) first and waiting {cooloffHours}h, unless the reason is Copyright / Illegal.
                </span>
              )}
            </div>
          </div>
        )}

        <form onSubmit={handleSubmit} className="mt-4 space-y-3.5 text-xs">
          <div>
            <label htmlFor="perm-reason-cat" className="mb-1 block font-bold text-fg">
              Deletion Category
            </label>
            <select
              id="perm-reason-cat"
              value={reasonCategory}
              onChange={(e) => setReasonCategory(e.target.value as "standard" | "copyright_illegal")}
              className="w-full rounded-xl border border-border bg-surface px-3 py-2 text-sm text-fg focus:border-primary focus:outline-none"
            >
              <option value="standard">Standard moderation cleanup (requires cooling-off)</option>
              <option value="copyright_illegal">Copyright / Illegal content (bypasses cooling-off with 2nd confirm)</option>
            </select>
          </div>

          <div>
            <label htmlFor="perm-reason" className="mb-1 block font-bold text-fg">
              Mandatory Reason <span className="text-danger">*</span>
            </label>
            <textarea
              id="perm-reason"
              rows={3}
              required
              minLength={5}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder="Explain why this note and its PDF file must be permanently deleted..."
              className="w-full rounded-xl border border-border bg-surface px-3 py-2 text-sm text-fg placeholder:text-fg-subtle focus:border-primary focus:outline-none"
            />
          </div>

          <div>
            <label htmlFor="perm-confirm-input" className="mb-1 block font-bold text-fg">
              Typed Confirmation: type <code className="rounded bg-sunken px-1 py-0.5 font-mono">PERMANENT_DELETE</code>
            </label>
            <input
              id="perm-confirm-input"
              type="text"
              required
              value={typedConfirm}
              onChange={(e) => setTypedConfirm(e.target.value)}
              placeholder="PERMANENT_DELETE"
              className="w-full rounded-xl border border-border bg-surface px-3 py-2 font-mono text-sm text-fg focus:border-danger focus:outline-none"
            />
          </div>

          {requiresImmediateSecondConfirm && (
            <div className="rounded-xl border border-warning/40 bg-warning-soft/35 p-3">
              <div className="mb-1.5 flex items-center gap-1.5 font-bold text-warning">
                <ShieldAlert className="size-3.5" aria-hidden="true" />
                Second Confirmation Required (Immediate Copyright / Illegal Removal)
              </div>
              <label htmlFor="perm-second-confirm" className="mb-1 block text-fg-muted">
                Type{" "}
                <code className="rounded bg-bg px-1 py-0.5 font-mono text-fg">CONFIRM_IMMEDIATE_DELETE</code>{" "}
                to bypass the {cooloffHours}h cooling-off lock:
              </label>
              <input
                id="perm-second-confirm"
                type="text"
                required
                value={secondConfirm}
                onChange={(e) => setSecondConfirm(e.target.value)}
                placeholder="CONFIRM_IMMEDIATE_DELETE"
                className="w-full rounded-xl border border-warning/45 bg-surface px-3 py-2 font-mono text-sm text-fg focus:border-danger focus:outline-none"
              />
            </div>
          )}

          <label className="flex cursor-pointer items-start gap-2 rounded-xl border border-border bg-surface p-2.5 text-fg-muted">
            <input
              type="checkbox"
              checked={acknowledgedIrreversible}
              onChange={(e) => setAcknowledgedIrreversible(e.target.checked)}
              className="mt-0.5 size-4 rounded border-border accent-danger"
            />
            <span>
              I understand this permanently deletes the storage file and all database records and{" "}
              <strong className="text-fg">cannot be reversed</strong>.
            </span>
          </label>

          {displayError && (
            <div role="alert" className="rounded-xl border border-danger/35 bg-danger-soft/50 p-2.5 font-medium text-danger">
              {displayError}
            </div>
          )}

          <div className="flex flex-wrap justify-end gap-2 pt-1">
            <button
              type="button"
              disabled={submitting}
              onClick={onClose}
              className="min-h-10 rounded-xl border border-border px-4 py-2 font-semibold text-fg hover:bg-sunken disabled:opacity-50"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="inline-flex min-h-10 items-center gap-1.5 rounded-xl bg-danger px-4 py-2 font-bold text-white transition-opacity hover:opacity-90 disabled:opacity-60"
            >
              {submitting ? (
                <EqualizerLoader size="sm" label="Deleting..." className="text-white" />
              ) : (
                <>
                  <Trash2 className="size-3.5" aria-hidden="true" />
                  Delete Permanently
                </>
              )}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
