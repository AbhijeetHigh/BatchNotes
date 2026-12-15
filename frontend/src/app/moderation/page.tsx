"use client";

import {
  AlertTriangle,
  BadgeCheck,
  CheckCircle2,
  Eye,
  EyeOff,
  Flag,
  MessageSquareWarning,
  RefreshCw,
  RotateCcw,
  ShieldAlert,
  Trash2,
  X,
  XCircle,
} from "lucide-react";
import Link from "next/link";
import { useCallback, useEffect, useState, type FormEvent } from "react";
import { AppShell } from "@/components/AppShell";
import { useAuth } from "@/components/AuthContext";
import EqualizerLoader from "@/components/EqualizerLoader";
import { PdfPreviewModal } from "@/components/PdfPreviewModal";
import { PermanentDeleteNoteModal } from "@/components/PermanentDeleteNoteModal";
import { RoleBadge } from "@/components/RoleBadge";
import { StatusBadge } from "@/components/StatusBadge";
import { useToast } from "@/components/ToastProvider";
import {
  fetchScopedModerationQueue,
  moderateScopedNote,
  permanentDeleteScopedNote,
  reviewNoteContest,
  submitCrReportReview,
  submitModerationDecision,
} from "@/lib/api";
import { reauthenticateCurrentUser, requiresPasswordForReauth } from "@/lib/firebase";
import type {
  ModerationQueueCounts,
  ModerationQueueItem,
  NoteContest,
  NoteContribution,
  NoteReport,
} from "@/lib/subjects";
import { cn, formatDate, formatFileSize } from "@/lib/utils";

type QueueView = "open" | "contests" | "hidden" | "all";

type ModDialog =
  | { kind: "cr_review"; report: NoteReport; noteTopic: string; action: "confirm" | "reject" }
  | {
      kind: "decision";
      report: NoteReport;
      noteTopic: string;
      action: "hide" | "remove" | "dismiss" | "resolve";
    }
  | { kind: "note_moderate"; note: NoteContribution; action: "hide" | "remove" | "restore" }
  | { kind: "contest"; contest: NoteContest; noteTopic: string; action: "restore" | "dismiss" }
  | null;

const REASON_LABELS: Record<string, string> = {
  copyright: "Copyright",
  "wrong/misleading": "Wrong / Misleading",
  inappropriate: "Inappropriate",
  spam: "Spam",
  other: "Other",
};

const REPORT_STATUS_LABELS: Record<string, string> = {
  open: "Open",
  cr_confirmed: "CR Confirmed",
  cr_rejected: "CR Rejected",
  resolved: "Resolved",
  dismissed: "Dismissed",
};

export default function ScopedModerationPage() {
  const { user, loading: authLoading } = useAuth();
  const { showToast } = useToast();

  const role = user?.role || "student";
  const isStaff = role === "cr" || role === "faculty" || role === "super_admin";
  const canFacultyDecide = role === "faculty" || role === "super_admin";

  const [view, setView] = useState<QueueView>("open");
  const [items, setItems] = useState<ModerationQueueItem[]>([]);
  const [counts, setCounts] = useState<ModerationQueueCounts>({
    openReports: 0,
    flaggedNotes: 0,
    crConfirmedNotes: 0,
    hiddenNotes: 0,
    removedNotes: 0,
    openContests: 0,
  });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [previewNote, setPreviewNote] = useState<NoteContribution | null>(null);
  const [cooloffHours, setCooloffHours] = useState(24);
  const [permDeleteNote, setPermDeleteNote] = useState<NoteContribution | null>(null);
  const [permDeleteSubmitting, setPermDeleteSubmitting] = useState(false);
  const [permDeleteError, setPermDeleteError] = useState("");

  const [dialog, setDialog] = useState<ModDialog>(null);
  const [reasonInput, setReasonInput] = useState("");
  const [dialogError, setDialogError] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [needsReauth, setNeedsReauth] = useState(false);
  const [reauthPassword, setReauthPassword] = useState("");

  const loadQueue = useCallback(
    async (targetView: QueueView) => {
      if (!isStaff) {
        setLoading(false);
        return;
      }
      setLoading(true);
      setError("");
      const safeView = canFacultyDecide ? targetView : "open";
      const res = await fetchScopedModerationQueue(safeView);
      if (!res.ok) {
        setError(res.error);
        setLoading(false);
        return;
      }
      setItems(res.items || []);
      if (res.counts) setCounts(res.counts);
      if (typeof res.hardDeleteCooloffHours === "number") {
        setCooloffHours(res.hardDeleteCooloffHours);
      }
      setLoading(false);
    },
    [isStaff, canFacultyDecide],
  );

  useEffect(() => {
    if (!authLoading && isStaff) {
      void loadQueue(view);
    } else if (!authLoading) {
      setLoading(false);
    }
  }, [authLoading, isStaff, view, loadQueue]);

  useEffect(() => {
    if (!dialog) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !submitting) setDialog(null);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [dialog, submitting]);

  const openDialog = (next: ModDialog) => {
    setDialog(next);
    setReasonInput("");
    setDialogError("");
    setNeedsReauth(false);
    setReauthPassword("");
    setSubmitting(false);
  };

  const handleReauth = async () => {
    setDialogError("");
    setSubmitting(true);
    try {
      await reauthenticateCurrentUser(requiresPasswordForReauth() ? reauthPassword : undefined);
      setNeedsReauth(false);
      setReauthPassword("");
      showToast("Session verified. You can submit the action now.", "success");
    } catch (err) {
      setDialogError(err instanceof Error ? err.message : "Re-authentication failed.");
    } finally {
      setSubmitting(false);
    }
  };

  const handleDialogSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!dialog || submitting) return;
    setDialogError("");

    const trimmed = reasonInput.trim();
    if (dialog.kind === "cr_review") {
      if (trimmed.length < 3) {
        setDialogError("Enter a short verification reason (at least 3 characters).");
        return;
      }
      setSubmitting(true);
      const res = await submitCrReportReview(dialog.report.id, {
        action: dialog.action,
        reason: trimmed,
      });
      setSubmitting(false);
      if (!res.ok) {
        setDialogError(res.error);
        return;
      }
      showToast(
        dialog.action === "confirm" ? "Report marked CR-confirmed for faculty." : "Report marked CR-rejected.",
        "success",
      );
      setDialog(null);
      await loadQueue(view);
      return;
    }

    if (dialog.kind === "decision") {
      if ((dialog.action === "hide" || dialog.action === "remove") && trimmed.length < 3) {
        setDialogError("Enter a clear moderation reason (at least 3 characters).");
        return;
      }
      setSubmitting(true);
      const res = await submitModerationDecision(dialog.report.id, {
        action: dialog.action,
        reason: trimmed,
      });
      setSubmitting(false);
      if (!res.ok) {
        if (res.status === 403 && /30 minutes|sign in again|recent|fresh/i.test(res.error)) {
          setNeedsReauth(true);
        }
        setDialogError(res.error);
        return;
      }
      showToast("Moderation decision recorded.", "success");
      setDialog(null);
      await loadQueue(view);
      return;
    }

    if (dialog.kind === "note_moderate") {
      if ((dialog.action === "hide" || dialog.action === "remove") && trimmed.length < 3) {
        setDialogError("Enter a clear moderation reason (at least 3 characters).");
        return;
      }
      setSubmitting(true);
      const res = await moderateScopedNote(dialog.note.id, {
        action: dialog.action,
        reason: trimmed,
      });
      setSubmitting(false);
      if (!res.ok) {
        if (res.status === 403 && /30 minutes|sign in again|recent|fresh/i.test(res.error)) {
          setNeedsReauth(true);
        }
        setDialogError(res.error);
        return;
      }
      showToast(
        dialog.action === "restore" ? "Note restored to public library." : "Note updated.",
        "success",
      );
      setDialog(null);
      await loadQueue(view);
      return;
    }

    if (dialog.kind === "contest") {
      setSubmitting(true);
      const res = await reviewNoteContest(dialog.contest.id, {
        action: dialog.action,
        reviewNote: trimmed,
      });
      setSubmitting(false);
      if (!res.ok) {
        setDialogError(res.error);
        return;
      }
      showToast(
        dialog.action === "restore" ? "Appeal accepted and note restored." : "Appeal dismissed.",
        "success",
      );
      setDialog(null);
      await loadQueue(view);
    }
  };

  if (!authLoading && !isStaff) {
    return (
      <AppShell title="Page not found">
        <div className="flex min-h-[60vh] flex-col items-center justify-center px-4 text-center">
          <p className="font-mono text-xs font-bold tracking-widest text-fg-subtle">404</p>
          <h1 className="mt-2 font-display text-2xl font-bold text-fg">Page not found</h1>
          <p className="mt-2 max-w-sm text-sm text-fg-muted">
            The page you requested could not be found.
          </p>
          <Link
            href="/dashboard"
            className="mt-6 inline-flex min-h-11 items-center rounded-lg border border-border-strong bg-surface px-4 py-2 text-sm font-semibold text-fg hover:bg-sunken"
          >
            Back to Overview
          </Link>
        </div>
      </AppShell>
    );
  }

  return (
    <AppShell title={role === "cr" ? "Section Report Queue" : "Moderation Queue"}>
      <div className="space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-border pb-5">
          <div>
            <p className="text-xs font-bold uppercase tracking-wider text-primary">
              {role === "cr"
                ? `CR Triage · ${user?.roleScopeValue || "Assigned Section"}`
                : role === "faculty"
                  ? `Faculty Moderation · ${user?.roleScopeValue || "Assigned Scope"}`
                  : "Global Moderation Queue"}
            </p>
            <h1 className="mt-1 font-display text-3xl font-bold text-fg">
              {role === "cr" ? "Section Reports" : "Moderation & Appeals"}
            </h1>
            <p className="mt-1 text-sm text-fg-muted">
              {role === "cr"
                ? "Confirm or reject student reports within your section. Notes remain public until faculty review."
                : "Queue prioritizes CR-verified reports first, then report count and oldest age."}
            </p>
          </div>
          <button
            type="button"
            disabled={loading}
            onClick={() => void loadQueue(view)}
            className="inline-flex min-h-11 items-center gap-1.5 rounded-lg border border-border bg-surface px-4 py-2 text-xs font-bold text-fg shadow-xs hover:bg-sunken disabled:opacity-60"
          >
            <RefreshCw className="size-3.5 text-primary" aria-hidden="true" />
            Refresh
          </button>
        </div>

        <section className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <div className="rounded-xl border border-border bg-surface p-4">
            <p className="text-xs font-semibold text-fg-muted">Active Reports</p>
            <p className="mt-1 font-display text-2xl font-bold text-fg">{counts.openReports}</p>
          </div>
          <div className="rounded-xl border border-border bg-surface p-4">
            <p className="text-xs font-semibold text-fg-muted">CR-Verified Notes</p>
            <p className="mt-1 font-display text-2xl font-bold text-teal">{counts.crConfirmedNotes ?? 0}</p>
          </div>
          {canFacultyDecide && (
            <>
              <div className="rounded-xl border border-border bg-surface p-4">
                <p className="text-xs font-semibold text-fg-muted">Open Appeals</p>
                <p className="mt-1 font-display text-2xl font-bold text-warning">{counts.openContests ?? 0}</p>
              </div>
              <div className="rounded-xl border border-border bg-surface p-4">
                <p className="text-xs font-semibold text-fg-muted">Hidden / Removed</p>
                <p className="mt-1 font-display text-2xl font-bold text-fg">
                  {counts.hiddenNotes + counts.removedNotes}
                </p>
              </div>
            </>
          )}
        </section>

        {canFacultyDecide && (
          <div role="tablist" aria-label="Moderation queue filter" className="inline-flex flex-wrap rounded-xl border border-border bg-sunken p-1 gap-1">
            {(
              [
                { id: "open", label: `Open Queue (${counts.flaggedNotes})` },
                { id: "contests", label: `Contests (${counts.openContests ?? 0})` },
                { id: "hidden", label: `Hidden (${counts.hiddenNotes + counts.removedNotes})` },
                { id: "all", label: "All History" },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={view === tab.id}
                onClick={() => setView(tab.id)}
                className={cn(
                  "min-h-10 rounded-lg px-3 py-1.5 text-xs font-bold transition-colors",
                  view === tab.id ? "bg-surface text-fg shadow-xs" : "text-fg-muted hover:text-fg",
                )}
              >
                {tab.label}
              </button>
            ))}
          </div>
        )}

        {error && (
          <div role="alert" className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-danger/35 bg-danger-soft px-4 py-3 text-xs font-medium text-danger">
            <span>{error}</span>
            <button
              type="button"
              onClick={() => void loadQueue(view)}
              className="rounded-lg border border-danger/40 bg-bg px-3 py-1.5 font-bold text-danger"
            >
              Retry
            </button>
          </div>
        )}

        {loading ? (
          <div className="py-12">
            <EqualizerLoader size="md" label="Loading moderation queue…" />
          </div>
        ) : items.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-border-strong bg-surface p-10 text-center">
            <Flag className="mx-auto size-8 text-fg-subtle" aria-hidden="true" />
            <h2 className="mt-3 font-display text-lg font-bold text-fg">Queue is clear</h2>
            <p className="mt-1 text-xs text-fg-muted">
              No active items require attention in your assigned scope right now.
            </p>
          </div>
        ) : (
          <div className="space-y-4">
            {items.map((item) => {
              const n = item.note;
              const openContests = (item.contests || []).filter((c) => c.status === "open");
              return (
                <article key={n.id} className="rounded-2xl border border-border bg-surface p-5 shadow-xs space-y-4">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="rounded bg-primary-soft px-2 py-0.5 font-mono text-xs font-bold text-primary">
                          {n.subjectCode} · M{n.moduleNumber}
                        </span>
                        <span className="rounded-full border border-border bg-sunken px-2 py-0.5 font-mono text-[11px] font-medium text-fg-muted">
                          {n.contributorSection || "—"}
                        </span>
                        <RoleBadge uploadedAsRole={n.uploadedAsRole} section={n.contributorSection} />
                        <StatusBadge status={n.aiStatus} />
                        {item.crVerified && (
                          <span className="inline-flex items-center gap-1 rounded-full border border-teal/35 bg-teal-soft px-2.5 py-0.5 text-[11px] font-bold text-teal">
                            <BadgeCheck className="size-3.5" aria-hidden="true" />
                            CR-verified report
                          </span>
                        )}
                        {n.visibility !== "visible" && (
                          <span className="rounded-full bg-danger-soft px-2.5 py-0.5 text-[11px] font-bold text-danger uppercase">
                            {n.visibility}
                          </span>
                        )}
                      </div>
                      <h2 className="mt-2 font-display text-lg font-bold text-fg">{n.topic}</h2>
                      <p className="mt-0.5 text-xs text-fg-muted">
                        {n.fileName} ({formatFileSize(n.fileSizeBytes)}) · Contributor ID:{" "}
                        <span className="font-mono">{n.contributorStudentId || "Verified"}</span> ·{" "}
                        {item.openReportCount} active report(s)
                      </p>
                      {n.hiddenReason && (
                        <p className="mt-2 rounded-lg border border-warning/25 bg-warning-soft/50 px-3 py-2 text-xs text-fg">
                          <strong>Moderation reason:</strong> {n.hiddenReason}
                        </p>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      {canFacultyDecide && n.hasFileOnDisk && (
                        <button
                          type="button"
                          onClick={() => setPreviewNote(n)}
                          className="inline-flex min-h-10 items-center gap-1.5 rounded-lg border border-border bg-bg px-3 py-1.5 text-xs font-semibold text-fg hover:bg-sunken"
                        >
                          <Eye className="size-3.5" aria-hidden="true" />
                          Preview PDF
                        </button>
                      )}
                      {canFacultyDecide && n.visibility !== "visible" && (
                        <button
                          type="button"
                          onClick={() => openDialog({ kind: "note_moderate", note: n, action: "restore" })}
                          className="inline-flex min-h-10 items-center gap-1.5 rounded-lg border border-success/35 bg-success-soft px-3 py-1.5 text-xs font-bold text-success"
                        >
                          <RotateCcw className="size-3.5" aria-hidden="true" />
                          Restore Note
                        </button>
                      )}
                      {canFacultyDecide && (
                        <button
                          type="button"
                          onClick={() => {
                            setPermDeleteError("");
                            setPermDeleteNote(n);
                          }}
                          className="inline-flex min-h-10 items-center gap-1.5 rounded-lg border border-danger/40 bg-danger-soft/60 px-3 py-1.5 text-xs font-bold text-danger hover:bg-danger-soft"
                        >
                          <Trash2 className="size-3.5" aria-hidden="true" />
                          Permanent Delete
                        </button>
                      )}
                    </div>
                  </div>

                  {canFacultyDecide && openContests.length > 0 && (
                    <div className="space-y-2 rounded-xl border border-warning/35 bg-warning-soft/35 p-3.5">
                      <p className="flex items-center gap-1.5 text-xs font-bold text-warning">
                        <MessageSquareWarning className="size-4" aria-hidden="true" />
                        Uploader Contest / Appeal
                      </p>
                      {openContests.map((c) => (
                        <div key={c.id} className="flex flex-wrap items-start justify-between gap-3 rounded-lg border border-border bg-surface p-3 text-xs">
                          <div className="min-w-0 flex-1 space-y-1">
                            <p className="text-fg">{c.reason}</p>
                            <p className="text-[11px] text-fg-subtle">Submitted {formatDate(c.createdAt)}</p>
                          </div>
                          <div className="flex flex-wrap gap-2">
                            <button
                              type="button"
                              onClick={() =>
                                openDialog({ kind: "contest", contest: c, noteTopic: n.topic, action: "restore" })
                              }
                              className="min-h-9 rounded-lg border border-success/35 bg-success-soft px-3 py-1 font-bold text-success"
                            >
                              Restore Note
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                openDialog({ kind: "contest", contest: c, noteTopic: n.topic, action: "dismiss" })
                              }
                              className="min-h-9 rounded-lg border border-border bg-bg px-3 py-1 font-semibold text-fg-muted hover:text-fg"
                            >
                              Uphold Hide
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}

                  {item.reports.length > 0 && (
                    <div className="space-y-2 rounded-xl border border-border bg-bg p-3.5">
                      <p className="text-[11px] font-bold uppercase tracking-wider text-fg-subtle">
                        Reports ({item.reports.length})
                      </p>
                      {item.reports.map((rep) => {
                        const isActiveRep =
                          rep.status === "open" || rep.status === "cr_confirmed" || rep.status === "cr_rejected";
                        return (
                          <div
                            key={rep.id}
                            className="flex flex-wrap items-start justify-between gap-3 rounded-lg border border-border/80 bg-surface px-3 py-2.5 text-xs"
                          >
                            <div className="min-w-0 flex-1 space-y-1">
                              <div className="flex flex-wrap items-center gap-2">
                                <span className="font-bold text-fg">
                                  {REASON_LABELS[rep.reason] || rep.reason}
                                </span>
                                <span
                                  className={cn(
                                    "rounded-full px-2 py-0.5 text-[10px] font-bold uppercase",
                                    rep.status === "open"
                                      ? "bg-warning-soft text-warning"
                                      : rep.status === "cr_confirmed"
                                        ? "bg-teal-soft text-teal"
                                        : rep.status === "resolved"
                                          ? "bg-success-soft text-success"
                                          : "bg-sunken text-fg-muted",
                                  )}
                                >
                                  {REPORT_STATUS_LABELS[rep.status] || rep.status}
                                </span>
                                <span className="text-fg-subtle">
                                  {rep.reporterStudentId ? `Reporter: ${rep.reporterStudentId} · ` : ""}
                                  {formatDate(rep.createdAt)}
                                </span>
                              </div>
                              {rep.details && <p className="text-fg-muted">{rep.details}</p>}
                              {rep.crReason && (
                                <p className="text-[11px] text-fg-subtle">
                                  <strong>CR Review ({rep.status === "cr_confirmed" ? "Confirmed" : "Rejected"}):</strong>{" "}
                                  {rep.crReason}
                                </p>
                              )}
                              {rep.resolutionNote && (
                                <p className="text-[11px] text-fg-subtle">
                                  <strong>Decision:</strong> {rep.resolutionNote}
                                </p>
                              )}
                            </div>

                            <div className="flex flex-wrap items-center gap-1.5">
                              {rep.status === "open" && (
                                <>
                                  <button
                                    type="button"
                                    onClick={() =>
                                      openDialog({ kind: "cr_review", report: rep, noteTopic: n.topic, action: "confirm" })
                                    }
                                    className="inline-flex min-h-9 items-center gap-1 rounded-lg border border-teal/35 bg-teal-soft px-2.5 py-1 font-semibold text-teal"
                                  >
                                    <CheckCircle2 className="size-3.5" aria-hidden="true" />
                                    Confirm
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() =>
                                      openDialog({ kind: "cr_review", report: rep, noteTopic: n.topic, action: "reject" })
                                    }
                                    className="inline-flex min-h-9 items-center gap-1 rounded-lg border border-border bg-bg px-2.5 py-1 font-semibold text-fg-muted hover:text-fg"
                                  >
                                    <XCircle className="size-3.5" aria-hidden="true" />
                                    Reject
                                  </button>
                                </>
                              )}

                              {canFacultyDecide && isActiveRep && (
                                <>
                                  {n.visibility === "visible" && (
                                    <>
                                      <button
                                        type="button"
                                        onClick={() =>
                                          openDialog({ kind: "decision", report: rep, noteTopic: n.topic, action: "hide" })
                                        }
                                        className="inline-flex min-h-9 items-center gap-1 rounded-lg border border-warning/35 bg-warning-soft px-2.5 py-1 font-semibold text-warning"
                                      >
                                        <EyeOff className="size-3.5" aria-hidden="true" />
                                        Hide Note
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() =>
                                          openDialog({ kind: "decision", report: rep, noteTopic: n.topic, action: "remove" })
                                        }
                                        className="inline-flex min-h-9 items-center gap-1 rounded-lg border border-danger/35 bg-danger-soft px-2.5 py-1 font-semibold text-danger"
                                      >
                                        <Trash2 className="size-3.5" aria-hidden="true" />
                                        Soft Remove
                                      </button>
                                    </>
                                  )}
                                  <button
                                    type="button"
                                    onClick={() =>
                                      openDialog({ kind: "decision", report: rep, noteTopic: n.topic, action: "dismiss" })
                                    }
                                    className="inline-flex min-h-9 items-center gap-1 rounded-lg border border-border bg-bg px-2.5 py-1 font-semibold text-fg-muted hover:text-fg"
                                  >
                                    Dismiss Report
                                  </button>
                                </>
                              )}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </article>
              );
            })}
          </div>
        )}
      </div>

      <PdfPreviewModal
        note={previewNote}
        onClose={() => setPreviewNote(null)}
        previewMode="moderation"
      />

      {dialog && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="scoped-mod-dialog-title"
          onClick={() => !submitting && setDialog(null)}
          className="fixed inset-0 z-50 flex items-center justify-center bg-backdrop p-4 backdrop-blur-[2px]"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md rounded-2xl border border-border-strong bg-raised p-6 shadow-2xl"
          >
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-start gap-2.5">
                <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-primary-soft text-primary">
                  <ShieldAlert className="size-4" aria-hidden="true" />
                </span>
                <div>
                  <h2 id="scoped-mod-dialog-title" className="font-display text-lg font-bold text-fg">
                    {dialog.kind === "cr_review" &&
                      (dialog.action === "confirm" ? "Confirm Report (CR Triage)" : "Reject Report (CR Triage)")}
                    {dialog.kind === "decision" &&
                      (dialog.action === "hide"
                        ? "Hide Note & Resolve Reports"
                        : dialog.action === "remove"
                          ? "Soft Remove Note"
                          : "Dismiss Report")}
                    {dialog.kind === "note_moderate" &&
                      (dialog.action === "restore" ? "Restore Note to Library" : "Update Note Visibility")}
                    {dialog.kind === "contest" &&
                      (dialog.action === "restore" ? "Accept Appeal & Restore Note" : "Dismiss Appeal")}
                  </h2>
                  <p className="mt-0.5 text-xs text-fg-muted">
                    {dialog.kind === "note_moderate" ? dialog.note.topic : dialog.noteTopic}
                  </p>
                </div>
              </div>
              <button
                type="button"
                disabled={submitting}
                onClick={() => setDialog(null)}
                aria-label="Close modal"
                className="rounded-lg border border-border p-1.5 text-fg-muted hover:bg-sunken"
              >
                <X className="size-4" aria-hidden="true" />
              </button>
            </div>

            <form onSubmit={handleDialogSubmit} className="mt-4 space-y-4">
              {dialogError && (
                <div role="alert" className="rounded-lg border border-danger/35 bg-danger-soft px-3 py-2 text-xs font-medium text-danger">
                  {dialogError}
                </div>
              )}

              {needsReauth && (
                <div className="space-y-2.5 rounded-xl border border-warning/35 bg-warning-soft/50 p-3.5 text-xs">
                  <div className="flex items-center gap-2 font-bold text-warning">
                    <AlertTriangle className="size-4" aria-hidden="true" />
                    Recent Sign-In Required
                  </div>
                  {requiresPasswordForReauth() && (
                    <input
                      type="password"
                      value={reauthPassword}
                      onChange={(e) => setReauthPassword(e.target.value)}
                      placeholder="Current password"
                      className="w-full rounded-lg border border-border bg-surface px-3 py-2 text-sm text-fg"
                    />
                  )}
                  <button
                    type="button"
                    disabled={submitting}
                    onClick={handleReauth}
                    className="min-h-10 rounded-lg bg-warning px-3.5 py-1.5 font-bold text-on-warning"
                  >
                    Re-authenticate Now
                  </button>
                </div>
              )}

              <div>
                <label htmlFor="scoped-mod-reason" className="mb-1.5 block text-xs font-bold text-fg">
                  {dialog.kind === "cr_review"
                    ? "Short Verification Reason (Required)"
                    : dialog.kind === "decision" && (dialog.action === "hide" || dialog.action === "remove")
                      ? "Moderation Reason (Visible to Uploader, Required)"
                      : "Note / Reason (Optional)"}
                </label>
                <textarea
                  id="scoped-mod-reason"
                  rows={3}
                  value={reasonInput}
                  onChange={(e) => setReasonInput(e.target.value)}
                  placeholder="Write a clear explanation…"
                  className="w-full rounded-lg border border-border bg-surface px-3 py-2 text-sm text-fg focus:border-primary focus:outline-none"
                />
              </div>

              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  disabled={submitting}
                  onClick={() => setDialog(null)}
                  className="min-h-10 rounded-lg border border-border bg-surface px-4 py-2 text-xs font-semibold text-fg hover:bg-sunken"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="inline-flex min-h-10 min-w-28 items-center justify-center rounded-lg bg-primary px-4 py-2 text-xs font-bold text-on-primary hover:opacity-90 disabled:opacity-50"
                >
                  {submitting ? <EqualizerLoader size="sm" label="Saving…" /> : "Confirm"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {permDeleteNote && (
        <PermanentDeleteNoteModal
          note={permDeleteNote}
          cooloffHours={cooloffHours}
          submitting={permDeleteSubmitting}
          error={permDeleteError}
          onClose={() => !permDeleteSubmitting && setPermDeleteNote(null)}
          onConfirm={async (payload) => {
            setPermDeleteSubmitting(true);
            setPermDeleteError("");
            const res = await permanentDeleteScopedNote(permDeleteNote.id, payload);
            setPermDeleteSubmitting(false);
            if (!res.ok) {
              setPermDeleteError(res.error);
              return;
            }
            showToast("Note and stored PDF permanently deleted.", "success");
            setPermDeleteNote(null);
            await loadQueue(view);
          }}
        />
      )}
    </AppShell>
  );
}
