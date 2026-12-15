"use client";

import { AlertTriangle, CheckCircle2, Info, MessageSquareWarning, Send, X } from "lucide-react";
import { useCallback, useEffect, useState, type FormEvent } from "react";
import EqualizerLoader from "@/components/EqualizerLoader";
import { useToast } from "@/components/ToastProvider";
import { contestModeratedNote, fetchMyModerationNotices } from "@/lib/api";
import type { ModerationNotice } from "@/lib/subjects";
import { cn, formatDate } from "@/lib/utils";

/**
 * Private moderation notices visible ONLY to the logged-in contributor.
 * Shows a neutral review status before faculty action, or moderation reason + "Contest this" once hidden/removed.
 */
export function MyModerationNotices() {
  const { showToast } = useToast();
  const [notices, setNotices] = useState<ModerationNotice[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [contestTarget, setContestTarget] = useState<ModerationNotice | null>(null);
  const [contestReason, setContestReason] = useState("");
  const [contestError, setContestError] = useState("");
  const [submitting, setSubmitting] = useState(false);

  const loadNotices = useCallback(async () => {
    const res = await fetchMyModerationNotices();
    if (res.ok) {
      setNotices(res.notices || []);
    }
    setLoaded(true);
  }, []);

  useEffect(() => {
    void loadNotices();
  }, [loadNotices]);

  const handleContestSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!contestTarget || submitting) return;
    if (contestReason.trim().length < 5) {
      setContestError("Please write a brief explanation (at least 5 characters) for faculty review.");
      return;
    }
    setContestError("");
    setSubmitting(true);
    const res = await contestModeratedNote(contestTarget.noteId, {
      reason: contestReason.trim(),
    });
    setSubmitting(false);
    if (!res.ok) {
      setContestError(res.error);
      return;
    }
    showToast("Appeal opened. Faculty reviewers in your course scope will inspect it.", "success");
    setContestTarget(null);
    setContestReason("");
    await loadNotices();
  };

  if (!loaded || notices.length === 0) return null;

  return (
    <section
      aria-labelledby="private-mod-notices-heading"
      className="rounded-xl border border-warning/35 bg-surface p-5 shadow-xs"
    >
      <div className="flex items-start gap-2.5">
        <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-warning-soft text-warning">
          <MessageSquareWarning className="size-4" aria-hidden="true" />
        </span>
        <div>
          <h2 id="private-mod-notices-heading" className="font-display text-base font-bold text-fg">
            Private Contribution Notices
          </h2>
          <p className="text-xs text-fg-muted">
            Visible only to you. Review flags stay private until a faculty member or super admin decides.
          </p>
        </div>
      </div>

      <div className="mt-4 space-y-2.5">
        {notices.map((notice) => {
          const isModerated = notice.kind === "moderated";
          return (
            <div
              key={notice.noteId}
              className={cn(
                "flex flex-wrap items-start justify-between gap-3 rounded-xl border p-3.5 text-xs",
                isModerated
                  ? "border-danger/30 bg-danger-soft/35"
                  : "border-info/30 bg-info-soft/35",
              )}
            >
              <div className="min-w-0 flex-1 space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="rounded bg-bg px-1.5 py-0.5 font-mono font-bold text-fg">
                    {notice.subjectCode} · M{notice.moduleNumber}
                  </span>
                  <span className="font-semibold text-fg">{notice.topic}</span>
                  <span
                    className={cn(
                      "inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-bold",
                      isModerated ? "bg-danger-soft text-danger" : "bg-info-soft text-info",
                    )}
                  >
                    {isModerated ? (
                      <>
                        <AlertTriangle className="size-3" aria-hidden="true" />
                        {notice.visibility === "removed" ? "Soft Removed" : "Hidden"}
                      </>
                    ) : (
                      <>
                        <Info className="size-3" aria-hidden="true" />
                        Under Review
                      </>
                    )}
                  </span>
                </div>
                <p className="leading-relaxed text-fg-muted">
                  {isModerated ? (
                    <>
                      <strong className="text-fg">Reason:</strong> {notice.reason}
                    </>
                  ) : (
                    notice.reason
                  )}
                </p>
                {notice.contest && (
                  <div className="mt-1.5 inline-flex flex-wrap items-center gap-1.5 rounded-lg border border-border bg-bg px-2.5 py-1 text-[11px] text-fg-muted">
                    <CheckCircle2 className="size-3.5 text-primary" aria-hidden="true" />
                    <span>
                      Appeal status: <strong className="text-fg uppercase">{notice.contest.status}</strong> (
                      {formatDate(notice.contest.createdAt)})
                      {notice.contest.reviewNote ? ` — ${notice.contest.reviewNote}` : ""}
                    </span>
                  </div>
                )}
              </div>

              {isModerated && notice.canContest && (
                <button
                  type="button"
                  onClick={() => {
                    setContestTarget(notice);
                    setContestReason("");
                    setContestError("");
                  }}
                  className="inline-flex min-h-10 shrink-0 items-center gap-1.5 rounded-lg border border-border-strong bg-surface px-3 py-1.5 font-bold text-fg transition-colors hover:bg-sunken"
                >
                  <Send className="size-3.5 text-primary" aria-hidden="true" />
                  Contest this
                </button>
              )}
            </div>
          );
        })}
      </div>

      {contestTarget && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="contest-modal-title"
          onClick={() => !submitting && setContestTarget(null)}
          className="fixed inset-0 z-50 flex items-center justify-center bg-backdrop p-4 backdrop-blur-[2px]"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md rounded-2xl border border-border-strong bg-raised p-6 shadow-xl"
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3 id="contest-modal-title" className="font-display text-lg font-bold text-fg">
                  Contest Moderation Action
                </h3>
                <p className="mt-0.5 text-xs text-fg-muted">
                  {contestTarget.topic} · {contestTarget.subjectCode}
                </p>
              </div>
              <button
                type="button"
                disabled={submitting}
                onClick={() => setContestTarget(null)}
                aria-label="Close appeal dialog"
                className="rounded-lg border border-border p-1.5 text-fg-muted hover:bg-sunken"
              >
                <X className="size-4" aria-hidden="true" />
              </button>
            </div>

            <p className="mt-3 rounded-lg border border-border bg-sunken/70 px-3 py-2 text-xs text-fg-muted">
              <strong className="text-fg">Moderation reason:</strong> {contestTarget.reason}
            </p>

            <form onSubmit={handleContestSubmit} className="mt-4 space-y-3">
              <div>
                <label htmlFor="contest-reason-input" className="mb-1 block text-xs font-bold text-fg">
                  Why should faculty restore this note?
                </label>
                <textarea
                  id="contest-reason-input"
                  rows={3}
                  required
                  value={contestReason}
                  onChange={(e) => setContestReason(e.target.value)}
                  placeholder="Explain why the material matches the syllabus and guidelines…"
                  className="w-full rounded-lg border border-border bg-surface px-3 py-2 text-sm text-fg focus:border-primary focus:outline-none"
                />
              </div>

              {contestError && (
                <div role="alert" className="rounded-lg border border-danger/35 bg-danger-soft px-3 py-2 text-xs font-medium text-danger">
                  {contestError}
                </div>
              )}

              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  disabled={submitting}
                  onClick={() => setContestTarget(null)}
                  className="min-h-10 rounded-lg border border-border bg-surface px-4 py-2 text-xs font-semibold text-fg hover:bg-sunken"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="inline-flex min-h-10 min-w-32 items-center justify-center rounded-lg bg-primary px-4 py-2 text-xs font-bold text-on-primary hover:opacity-90 disabled:opacity-50"
                >
                  {submitting ? <EqualizerLoader size="sm" label="Sending…" /> : "Submit Appeal"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </section>
  );
}
