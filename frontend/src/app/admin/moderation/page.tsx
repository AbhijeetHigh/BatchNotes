"use client";

import {
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Copyright,
  Eye,
  EyeOff,
  Flag,
  RefreshCw,
  RotateCcw,
  ShieldAlert,
  Trash2,
  X,
  XCircle,
} from "lucide-react";
import { useCallback, useEffect, useState, type FormEvent } from "react";
import { AdminShell } from "@/components/AdminShell";
import EqualizerLoader from "@/components/EqualizerLoader";
import { PdfPreviewModal } from "@/components/PdfPreviewModal";
import { RoleBadge } from "@/components/RoleBadge";
import { StatusBadge } from "@/components/StatusBadge";
import { useToast } from "@/components/ToastProvider";
import {
  copyrightTakedownNote,
  correctNoteRoleLabel,
  fetchModerationQueue,
  moderateNote,
  permanentDeleteAdminNote,
  resolveReport,
} from "@/lib/api";
import { reauthenticateCurrentUser, requiresPasswordForReauth } from "@/lib/firebase";
import type {
  ModerationQueueCounts,
  ModerationQueueItem,
  NoteContribution,
  NoteReport,
  UploadRoleLabel,
} from "@/lib/subjects";
import { cn, formatDate, formatFileSize } from "@/lib/utils";

type QueueView = "open" | "hidden" | "all";

type ActionDialog =
  | { kind: "moderate"; note: NoteContribution; action: "hide" | "remove" | "restore" }
  | { kind: "resolve"; report: NoteReport; noteTopic: string; action: "resolve" | "dismiss" }
  | { kind: "takedown"; note: NoteContribution }
  | { kind: "delete"; note: NoteContribution }
  | { kind: "role_label"; note: NoteContribution }
  | null;

const REASON_LABELS: Record<string, string> = {
  copyright: "Copyright",
  "wrong/misleading": "Wrong / Misleading",
  inappropriate: "Inappropriate",
  spam: "Spam",
  other: "Other",
};

function VisibilityPill({ visibility }: { visibility?: string }) {
  if (visibility === "hidden") {
    return (
      <span className="inline-flex items-center gap-1 rounded-full border border-warning/30 bg-warning-soft px-2 py-0.5 text-[11px] font-bold text-warning">
        <EyeOff className="size-3" aria-hidden="true" />
        Hidden
      </span>
    );
  }
  if (visibility === "removed") {
    return (
      <span className="inline-flex items-center gap-1 rounded-full border border-danger/30 bg-danger-soft px-2 py-0.5 text-[11px] font-bold text-danger">
        <Trash2 className="size-3" aria-hidden="true" />
        Soft Removed
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1 rounded-full border border-success/30 bg-success-soft px-2 py-0.5 text-[11px] font-bold text-success">
      <CheckCircle2 className="size-3" aria-hidden="true" />
      Visible
    </span>
  );
}

export default function AdminModerationPage() {
  const { showToast } = useToast();
  const [view, setView] = useState<QueueView>("open");
  const [items, setItems] = useState<ModerationQueueItem[]>([]);
  const [counts, setCounts] = useState<ModerationQueueCounts>({
    openReports: 0,
    flaggedNotes: 0,
    hiddenNotes: 0,
    removedNotes: 0,
  });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [expandedNotes, setExpandedNotes] = useState<Record<string, boolean>>({});
  const [previewNote, setPreviewNote] = useState<NoteContribution | null>(null);

  const [dialog, setDialog] = useState<ActionDialog>(null);
  const [reasonInput, setReasonInput] = useState("");
  const [roleLabelInput, setRoleLabelInput] = useState<UploadRoleLabel>("student");
  const [claimantName, setClaimantName] = useState("");
  const [claimantContact, setClaimantContact] = useState("");
  const [deleteStepChecked, setDeleteStepChecked] = useState(false);
  const [deleteConfirmText, setDeleteConfirmText] = useState("");
  const [needsReauth, setNeedsReauth] = useState(false);
  const [reauthPassword, setReauthPassword] = useState("");
  const [dialogError, setDialogError] = useState("");
  const [submitting, setSubmitting] = useState(false);

  const loadQueue = useCallback(async (targetView: QueueView) => {
    setLoading(true);
    setError("");
    const res = await fetchModerationQueue(targetView);
    if (!res.ok) {
      setError(res.error);
      setLoading(false);
      return;
    }
    setItems(res.items || []);
    if (res.counts) setCounts(res.counts);
    setLoading(false);
  }, []);

  useEffect(() => {
    loadQueue(view);
  }, [loadQueue, view]);

  useEffect(() => {
    if (!dialog) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !submitting) setDialog(null);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [dialog, submitting]);

  const openDialog = (next: ActionDialog) => {
    setDialog(next);
    setReasonInput("");
    setRoleLabelInput(
      next && next.kind === "role_label" ? next.note.uploadedAsRole || "student" : "student",
    );
    setClaimantName("");
    setClaimantContact("");
    setDeleteStepChecked(false);
    setDeleteConfirmText("");
    setNeedsReauth(false);
    setReauthPassword("");
    setDialogError("");
    setSubmitting(false);
  };

  const toggleExpand = (noteId: string) => {
    setExpandedNotes((prev) => ({ ...prev, [noteId]: !prev[noteId] }));
  };

  const checkFreshAuthError = (status: number, message: string) => {
    if (status === 403 && /30 minutes|sign in again|recent|fresh/i.test(message)) {
      setNeedsReauth(true);
      return true;
    }
    return false;
  };

  const handleReauthenticate = async () => {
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

    if (dialog.kind === "moderate") {
      if ((dialog.action === "hide" || dialog.action === "remove") && reasonInput.trim().length < 3) {
        setDialogError("Enter a clear reason (at least 3 characters).");
        return;
      }
      setSubmitting(true);
      const res = await moderateNote(dialog.note.id, {
        action: dialog.action,
        reason: reasonInput.trim(),
      });
      setSubmitting(false);
      if (!res.ok) {
        checkFreshAuthError(res.status, res.error);
        setDialogError(res.error);
        return;
      }
      showToast(
        dialog.action === "hide"
          ? "Note hidden from library."
          : dialog.action === "remove"
            ? "Note soft-removed from library."
            : "Note restored to public library.",
        "success",
      );
      setDialog(null);
      await loadQueue(view);
      return;
    }

    if (dialog.kind === "resolve") {
      setSubmitting(true);
      const res = await resolveReport(dialog.report.id, {
        action: dialog.action,
        resolutionNote: reasonInput.trim(),
      });
      setSubmitting(false);
      if (!res.ok) {
        setDialogError(res.error);
        return;
      }
      showToast(
        dialog.action === "resolve" ? "Report marked as resolved." : "Report dismissed.",
        "success",
      );
      setDialog(null);
      await loadQueue(view);
      return;
    }

    if (dialog.kind === "takedown") {
      if (claimantName.trim().length < 2) {
        setDialogError("Enter the claimant's name.");
        return;
      }
      if (claimantContact.trim().length < 3) {
        setDialogError("Enter the claimant's contact email or phone.");
        return;
      }
      if (reasonInput.trim().length < 3) {
        setDialogError("Enter a copyright takedown reason (at least 3 characters).");
        return;
      }
      setSubmitting(true);
      const res = await copyrightTakedownNote(dialog.note.id, {
        claimantName: claimantName.trim(),
        claimantContact: claimantContact.trim(),
        reason: reasonInput.trim(),
      });
      setSubmitting(false);
      if (!res.ok) {
        checkFreshAuthError(res.status, res.error);
        setDialogError(res.error);
        return;
      }
      showToast("Copyright takedown applied. Note hidden and open reports resolved.", "success");
      setDialog(null);
      await loadQueue(view);
      return;
    }

    if (dialog.kind === "role_label") {
      setSubmitting(true);
      const res = await correctNoteRoleLabel(dialog.note.id, {
        uploadedAsRole: roleLabelInput,
        reason: reasonInput.trim(),
      });
      setSubmitting(false);
      if (!res.ok) {
        setDialogError(res.error);
        return;
      }
      showToast(`Upload role label updated to ${roleLabelInput}.`, "success");
      setDialog(null);
      await loadQueue(view);
      return;
    }

    if (dialog.kind === "delete") {
      if (!deleteStepChecked || deleteConfirmText.trim() !== "PERMANENT_DELETE") {
        setDialogError('Check the confirmation box and type "PERMANENT_DELETE" exactly.');
        return;
      }
      setSubmitting(true);
      const res = await permanentDeleteAdminNote(dialog.note.id);
      setSubmitting(false);
      if (!res.ok) {
        checkFreshAuthError(res.status, res.error);
        setDialogError(res.error);
        return;
      }
      showToast("Note and its PDF file were permanently deleted.", "success");
      setDialog(null);
      await loadQueue(view);
    }
  };

  return (
    <AdminShell
      title="Moderation Queue"
      subtitle="Review reported PDFs, apply visibility actions or copyright takedowns, and audit permanent deletions."
    >
      {/* Summary Strip */}
      <section aria-label="Moderation counts" className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <div className="rounded-xl border border-border bg-surface p-3.5">
          <p className="text-[11px] font-bold uppercase tracking-wider text-fg-subtle">Open Reports</p>
          <p className="mt-1 font-display text-2xl font-bold tabular-nums text-warning">{counts.openReports}</p>
        </div>
        <div className="rounded-xl border border-border bg-surface p-3.5">
          <p className="text-[11px] font-bold uppercase tracking-wider text-fg-subtle">Flagged Notes</p>
          <p className="mt-1 font-display text-2xl font-bold tabular-nums text-fg">{counts.flaggedNotes}</p>
        </div>
        <div className="rounded-xl border border-border bg-surface p-3.5">
          <p className="text-[11px] font-bold uppercase tracking-wider text-fg-subtle">Hidden Notes</p>
          <p className="mt-1 font-display text-2xl font-bold tabular-nums text-fg">{counts.hiddenNotes}</p>
        </div>
        <div className="rounded-xl border border-border bg-surface p-3.5">
          <p className="text-[11px] font-bold uppercase tracking-wider text-fg-subtle">Soft Removed</p>
          <p className="mt-1 font-display text-2xl font-bold tabular-nums text-danger">{counts.removedNotes}</p>
        </div>
      </section>

      {/* Queue View Tabs & Refresh */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div role="tablist" aria-label="Moderation queue view" className="inline-flex rounded-xl border border-border bg-sunken p-1">
          {(
            [
              { id: "open", label: `Open Reports (${counts.flaggedNotes})` },
              { id: "hidden", label: `Hidden & Removed (${counts.hiddenNotes + counts.removedNotes})` },
              { id: "all", label: "All History" },
            ] as const
          ).map((tab) => {
            const selected = view === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={selected}
                onClick={() => setView(tab.id)}
                className={cn(
                  "min-h-10 rounded-lg px-3.5 py-1.5 text-xs font-semibold transition-colors",
                  selected
                    ? "bg-surface text-fg shadow-xs"
                    : "text-fg-muted hover:text-fg",
                )}
              >
                {tab.label}
              </button>
            );
          })}
        </div>

        <button
          type="button"
          onClick={() => loadQueue(view)}
          disabled={loading}
          className="inline-flex min-h-10 min-w-36 items-center justify-center gap-1.5 rounded-lg border border-border bg-surface px-3 py-1.5 text-xs font-semibold text-fg hover:bg-sunken disabled:opacity-50"
        >
          {loading ? (
            <EqualizerLoader size="sm" label="Loading" />
          ) : (
            <>
              <RefreshCw className="size-3.5" aria-hidden="true" />
              <span>Refresh Queue</span>
            </>
          )}
        </button>
      </div>

      {/* Queue States */}
      {loading ? (
        <div className="rounded-2xl border border-border bg-surface py-12">
          <EqualizerLoader
            size="md"
            label="Loading moderation queue…"
            slowHint="The server is waking up. This can take up to a minute."
          />
        </div>
      ) : error ? (
        <div
          role="alert"
          className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-danger/30 bg-danger-soft p-5 text-sm text-danger"
        >
          <span>{error}</span>
          <button
            type="button"
            onClick={() => loadQueue(view)}
            className="min-h-10 rounded-lg border border-danger/30 bg-surface px-3.5 py-1.5 text-xs font-bold text-danger hover:bg-danger/10"
          >
            Retry
          </button>
        </div>
      ) : items.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-border bg-surface/60 px-6 py-12 text-center">
          <Flag className="mx-auto size-8 text-fg-subtle" aria-hidden="true" />
          <h2 className="mt-3 font-display text-base font-bold text-fg">
            {view === "open"
              ? "No open reports in the queue"
              : view === "hidden"
                ? "No hidden or removed notes"
                : "No flagged notes recorded"}
          </h2>
          <p className="mt-1 text-xs text-fg-muted">
            When students flag a note or you hide a submission, it appears here for review.
          </p>
        </div>
      ) : (
        <div className="space-y-4">
          {/* Desktop Table Header + Rows */}
          <div className="hidden overflow-hidden rounded-2xl border border-border bg-surface lg:block">
            <table className="w-full border-collapse text-left text-sm">
              <thead className="border-b border-border bg-sunken/70 text-[11px] font-bold uppercase tracking-wider text-fg-muted">
                <tr>
                  <th className="px-4 py-3">Contribution</th>
                  <th className="px-4 py-3">Uploader</th>
                  <th className="px-4 py-3">Reports & Reasons</th>
                  <th className="px-4 py-3">Visibility</th>
                  <th className="px-4 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {items.map((item) => {
                  const n = item.note;
                  const isExpanded = !!expandedNotes[n.id];
                  return (
                    <FragmentRow
                      key={n.id}
                      item={item}
                      isExpanded={isExpanded}
                      onToggleExpand={() => toggleExpand(n.id)}
                      onPreview={() => setPreviewNote(n)}
                      onModerate={(action) => openDialog({ kind: "moderate", note: n, action })}
                      onTakedown={() => openDialog({ kind: "takedown", note: n })}
                      onCorrectRoleLabel={() => openDialog({ kind: "role_label", note: n })}
                      onDeleteForever={() => openDialog({ kind: "delete", note: n })}
                      onResolveReport={(report, action) =>
                        openDialog({ kind: "resolve", report, noteTopic: n.topic, action })
                      }
                    />
                  );
                })}
              </tbody>
            </table>
          </div>

          {/* Mobile Cards */}
          <div className="space-y-3 lg:hidden">
            {items.map((item) => {
              const n = item.note;
              const isExpanded = !!expandedNotes[n.id];
              return (
                <article key={n.id} className="rounded-2xl border border-border bg-surface p-4 space-y-3">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                        <span className="rounded bg-primary-soft px-1.5 py-0.5 font-mono font-bold text-primary">
                          {n.subjectCode} · M{n.moduleNumber}
                        </span>
                        <VisibilityPill visibility={n.visibility} />
                        <RoleBadge uploadedAsRole={n.uploadedAsRole} section={n.contributorSection} />
                        <StatusBadge status={n.aiStatus} />
                      </div>
                      <h3 className="mt-1.5 font-display text-base font-bold text-fg">{n.topic}</h3>
                      <p className="text-xs text-fg-muted">
                        {n.fileName} ({formatFileSize(n.fileSizeBytes)}) ·{" "}
                        <span className="font-mono">{n.contributorStudentId || n.contributorId}</span> ·{" "}
                        {n.contributorSection || "—"}
                      </p>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5">
                    {item.crVerified && (
                      <span className="rounded-full border border-teal/35 bg-teal-soft px-2.5 py-0.5 text-[11px] font-bold text-teal">
                        CR-verified report
                      </span>
                    )}
                    <span className="rounded-full bg-warning-soft px-2.5 py-0.5 text-xs font-bold text-warning">
                      {item.openReportCount} open / {item.totalReportCount} total
                    </span>
                    {item.reasons.map((r) => (
                      <span
                        key={r}
                        className="rounded-full border border-border bg-sunken px-2 py-0.5 text-[11px] font-medium text-fg-muted"
                      >
                        {REASON_LABELS[r] || r}
                      </span>
                    ))}
                  </div>

                  {n.hiddenReason && (
                    <p className="rounded-lg border border-warning/25 bg-warning-soft/50 px-3 py-2 text-xs text-fg">
                      <strong>Reason:</strong> {n.hiddenReason}
                    </p>
                  )}

                  <div className="flex flex-wrap gap-2">
                    {n.hasFileOnDisk && (
                      <button
                        type="button"
                        onClick={() => setPreviewNote(n)}
                        className="inline-flex min-h-11 items-center gap-1.5 rounded-lg border border-border bg-bg px-3 py-1.5 text-xs font-semibold text-fg hover:bg-sunken"
                      >
                        <Eye className="size-3.5" aria-hidden="true" />
                        Preview PDF
                      </button>
                    )}
                    {n.visibility === "visible" ? (
                      <>
                        <button
                          type="button"
                          onClick={() => openDialog({ kind: "moderate", note: n, action: "hide" })}
                          className="inline-flex min-h-11 items-center gap-1.5 rounded-lg border border-warning/30 bg-warning-soft px-3 py-1.5 text-xs font-semibold text-warning"
                        >
                          <EyeOff className="size-3.5" aria-hidden="true" />
                          Hide
                        </button>
                        <button
                          type="button"
                          onClick={() => openDialog({ kind: "moderate", note: n, action: "remove" })}
                          className="inline-flex min-h-11 items-center gap-1.5 rounded-lg border border-danger/30 bg-danger-soft px-3 py-1.5 text-xs font-semibold text-danger"
                        >
                          <Trash2 className="size-3.5" aria-hidden="true" />
                          Soft Remove
                        </button>
                        <button
                          type="button"
                          onClick={() => openDialog({ kind: "takedown", note: n })}
                          className="inline-flex min-h-11 items-center gap-1.5 rounded-lg border border-border bg-bg px-3 py-1.5 text-xs font-semibold text-fg"
                        >
                          <Copyright className="size-3.5" aria-hidden="true" />
                          Takedown
                        </button>
                      </>
                    ) : (
                      <>
                        <button
                          type="button"
                          onClick={() => openDialog({ kind: "moderate", note: n, action: "restore" })}
                          className="inline-flex min-h-11 items-center gap-1.5 rounded-lg border border-success/30 bg-success-soft px-3 py-1.5 text-xs font-semibold text-success"
                        >
                          <RotateCcw className="size-3.5" aria-hidden="true" />
                          Restore
                        </button>
                        {n.visibility === "hidden" && (
                          <button
                            type="button"
                            onClick={() => openDialog({ kind: "moderate", note: n, action: "remove" })}
                            className="inline-flex min-h-11 items-center gap-1.5 rounded-lg border border-danger/30 bg-danger-soft px-3 py-1.5 text-xs font-semibold text-danger"
                          >
                            <Trash2 className="size-3.5" aria-hidden="true" />
                            Soft Remove
                          </button>
                        )}
                      </>
                    )}
                    <button
                      type="button"
                      onClick={() => openDialog({ kind: "role_label", note: n })}
                      className="inline-flex min-h-11 items-center gap-1.5 rounded-lg border border-border bg-bg px-3 py-1.5 text-xs font-semibold text-fg"
                    >
                      Edit Label
                    </button>
                    <button
                      type="button"
                      onClick={() => openDialog({ kind: "delete", note: n })}
                      className="inline-flex min-h-11 items-center gap-1.5 rounded-lg border border-danger/40 bg-danger px-3 py-1.5 text-xs font-bold text-on-danger"
                    >
                      <Trash2 className="size-3.5" aria-hidden="true" />
                      Delete Forever
                    </button>
                    {item.reports.length > 0 && (
                      <button
                        type="button"
                        onClick={() => toggleExpand(n.id)}
                        className="inline-flex min-h-11 items-center gap-1 rounded-lg border border-border px-3 py-1.5 text-xs font-semibold text-fg-muted"
                      >
                        {isExpanded ? "Hide reports" : `Inspect reports (${item.reports.length})`}
                        {isExpanded ? <ChevronUp className="size-3.5" /> : <ChevronDown className="size-3.5" />}
                      </button>
                    )}
                  </div>

                  {isExpanded && item.reports.length > 0 && (
                    <ReportList
                      reports={item.reports}
                      onResolve={(report, action) =>
                        openDialog({ kind: "resolve", report, noteTopic: n.topic, action })
                      }
                    />
                  )}
                </article>
              );
            })}
          </div>
        </div>
      )}

      {/* Admin View-Only PDF Preview */}
      <PdfPreviewModal
        note={previewNote}
        adminPreview
        onClose={() => setPreviewNote(null)}
      />

      {/* Action Dialogs */}
      {dialog && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="moderation-dialog-title"
          onClick={() => !submitting && setDialog(null)}
          className="fixed inset-0 z-50 flex items-center justify-center bg-backdrop p-4 backdrop-blur-[2px]"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-lg rounded-2xl border border-border-strong bg-raised p-6 shadow-2xl"
          >
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-start gap-3">
                <span
                  className={cn(
                    "grid size-10 shrink-0 place-items-center rounded-lg",
                    dialog.kind === "delete" || (dialog.kind === "moderate" && dialog.action === "remove")
                      ? "bg-danger-soft text-danger"
                      : dialog.kind === "takedown" || (dialog.kind === "moderate" && dialog.action === "hide")
                        ? "bg-warning-soft text-warning"
                        : "bg-primary-soft text-primary",
                  )}
                >
                  {dialog.kind === "delete" ? (
                    <AlertTriangle className="size-5" aria-hidden="true" />
                  ) : dialog.kind === "takedown" ? (
                    <Copyright className="size-5" aria-hidden="true" />
                  ) : (
                    <ShieldAlert className="size-5" aria-hidden="true" />
                  )}
                </span>
                <div>
                  <h2 id="moderation-dialog-title" className="font-display text-lg font-bold text-fg">
                    {dialog.kind === "moderate" &&
                      (dialog.action === "hide"
                        ? "Hide Note from Library"
                        : dialog.action === "remove"
                          ? "Soft Remove Note"
                          : "Restore Note Visibility")}
                    {dialog.kind === "resolve" &&
                      (dialog.action === "resolve" ? "Resolve Report" : "Dismiss Report")}
                    {dialog.kind === "takedown" && "Apply Copyright Takedown"}
                    {dialog.kind === "role_label" && "Correct Upload Role Label"}
                    {dialog.kind === "delete" && "Permanently Delete Note & PDF"}
                  </h2>
                  <p className="mt-0.5 text-xs text-fg-muted">
                    {dialog.kind === "resolve" ? dialog.noteTopic : dialog.note.topic}
                  </p>
                </div>
              </div>
              <button
                type="button"
                disabled={submitting}
                onClick={() => setDialog(null)}
                aria-label="Close modal"
                className="min-h-10 min-w-10 grid place-items-center rounded-lg text-fg-muted hover:bg-sunken hover:text-fg"
              >
                <X className="size-4" aria-hidden="true" />
              </button>
            </div>

            <form onSubmit={handleDialogSubmit} className="mt-4 space-y-4">
              {dialogError && (
                <div
                  role="alert"
                  className="rounded-lg border border-danger/30 bg-danger-soft px-3 py-2 text-xs font-medium text-danger"
                >
                  {dialogError}
                </div>
              )}

              {needsReauth && (
                <div className="rounded-xl border border-warning/35 bg-warning-soft p-3.5 space-y-2.5">
                  <p className="text-xs font-semibold text-fg">
                    Recent sign-in required for destructive admin actions (within 30 minutes).
                  </p>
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
                    onClick={handleReauthenticate}
                    className="inline-flex min-h-10 items-center justify-center rounded-lg bg-primary px-3.5 py-1.5 text-xs font-bold text-on-primary"
                  >
                    Re-authenticate Now
                  </button>
                </div>
              )}

              {dialog.kind === "moderate" && (
                <div>
                  <label htmlFor="mod-reason" className="mb-1.5 block text-xs font-bold text-fg">
                    {dialog.action === "restore" ? "Restore Note (optional)" : "Moderation Reason"}
                  </label>
                  <textarea
                    id="mod-reason"
                    rows={3}
                    value={reasonInput}
                    onChange={(e) => setReasonInput(e.target.value)}
                    placeholder={
                      dialog.action === "restore"
                        ? "e.g., Reviewed PDF and verified content matches syllabus."
                        : "Required reason stored in moderation audit log…"
                    }
                    className="w-full rounded-lg border border-border bg-surface px-3 py-2 text-sm text-fg focus:border-primary focus:outline-none"
                  />
                </div>
              )}

              {dialog.kind === "resolve" && (
                <div className="space-y-3">
                  <div className="rounded-lg border border-border bg-sunken/70 px-3 py-2 text-xs text-fg-muted">
                    <strong>Report reason:</strong> {REASON_LABELS[dialog.report.reason] || dialog.report.reason}
                    {dialog.report.details ? ` — ${dialog.report.details}` : ""}
                  </div>
                  <div>
                    <label htmlFor="resolve-note" className="mb-1.5 block text-xs font-bold text-fg">
                      Resolution Note <span className="font-normal text-fg-subtle">(optional)</span>
                    </label>
                    <textarea
                      id="resolve-note"
                      rows={3}
                      value={reasonInput}
                      onChange={(e) => setReasonInput(e.target.value)}
                      placeholder="Document why this report is resolved or dismissed…"
                      className="w-full rounded-lg border border-border bg-surface px-3 py-2 text-sm text-fg focus:border-primary focus:outline-none"
                    />
                  </div>
                </div>
              )}

              {dialog.kind === "role_label" && (
                <div className="space-y-3">
                  <div>
                    <label htmlFor="role-label-select" className="mb-1 block text-xs font-bold text-fg">
                      Upload Role Label
                    </label>
                    <select
                      id="role-label-select"
                      value={roleLabelInput}
                      onChange={(e) => setRoleLabelInput(e.target.value as UploadRoleLabel)}
                      className="w-full rounded-lg border border-border bg-surface px-3 py-2 text-sm text-fg focus:border-primary focus:outline-none"
                    >
                      <option value="student">Student (no badge)</option>
                      <option value="cr">CR (Section Representative)</option>
                      <option value="faculty">Faculty</option>
                    </select>
                  </div>
                  <div>
                    <label htmlFor="role-label-reason" className="mb-1 block text-xs font-bold text-fg">
                      Reason <span className="font-normal text-fg-subtle">(optional)</span>
                    </label>
                    <input
                      id="role-label-reason"
                      type="text"
                      value={reasonInput}
                      onChange={(e) => setReasonInput(e.target.value)}
                      placeholder="e.g. Verified official faculty handout"
                      className="w-full rounded-lg border border-border bg-surface px-3 py-2 text-sm text-fg"
                    />
                  </div>
                </div>
              )}

              {dialog.kind === "takedown" && (
                <div className="space-y-3">
                  <p className="text-xs text-fg-muted">
                    This hides the note immediately from all student views, resolves open reports on it, and records
                    the copyright claim details.
                  </p>
                  <div className="grid gap-3 sm:grid-cols-2">
                    <div>
                      <label htmlFor="td-name" className="mb-1 block text-xs font-bold text-fg">
                        Claimant Name
                      </label>
                      <input
                        id="td-name"
                        type="text"
                        required
                        value={claimantName}
                        onChange={(e) => setClaimantName(e.target.value)}
                        placeholder="Author or Publisher"
                        className="w-full rounded-lg border border-border bg-surface px-3 py-2 text-sm text-fg"
                      />
                    </div>
                    <div>
                      <label htmlFor="td-contact" className="mb-1 block text-xs font-bold text-fg">
                        Claimant Contact
                      </label>
                      <input
                        id="td-contact"
                        type="text"
                        required
                        value={claimantContact}
                        onChange={(e) => setClaimantContact(e.target.value)}
                        placeholder="legal@publisher.org"
                        className="w-full rounded-lg border border-border bg-surface px-3 py-2 text-sm text-fg"
                      />
                    </div>
                  </div>
                  <div>
                    <label htmlFor="td-reason" className="mb-1 block text-xs font-bold text-fg">
                      Takedown Reason / Claim Summary
                    </label>
                    <textarea
                      id="td-reason"
                      rows={3}
                      required
                      value={reasonInput}
                      onChange={(e) => setReasonInput(e.target.value)}
                      placeholder="e.g., Full commercial textbook chapters uploaded without authorization."
                      className="w-full rounded-lg border border-border bg-surface px-3 py-2 text-sm text-fg"
                    />
                  </div>
                </div>
              )}

              {dialog.kind === "delete" && (
                <div className="space-y-3">
                  <div className="rounded-xl border border-danger/35 bg-danger-soft/70 p-3.5 text-xs text-fg space-y-1">
                    <p className="font-bold text-danger">Irreversible Permanent Deletion</p>
                    <p>
                      File <strong>{dialog.note.fileName}</strong>, its database row, AI review, and all linked reports
                      will be permanently destroyed. If storage deletion fails, the database record is preserved so
                      nothing is left orphaned.
                    </p>
                  </div>

                  <label className="flex items-start gap-2.5 rounded-lg border border-border bg-surface p-3 text-xs text-fg cursor-pointer">
                    <input
                      type="checkbox"
                      checked={deleteStepChecked}
                      onChange={(e) => setDeleteStepChecked(e.target.checked)}
                      className="mt-0.5 size-4 rounded border-border accent-danger"
                    />
                    <span>
                      Confirmation Step 1: I have verified this file should be permanently destroyed from object storage
                      and cannot be restored later.
                    </span>
                  </label>

                  <div>
                    <label htmlFor="perm-del-confirm" className="mb-1 block text-xs font-bold text-fg">
                      Confirmation Step 2: Type <code className="font-mono text-danger">PERMANENT_DELETE</code>
                    </label>
                    <input
                      id="perm-del-confirm"
                      type="text"
                      value={deleteConfirmText}
                      onChange={(e) => setDeleteConfirmText(e.target.value)}
                      placeholder="PERMANENT_DELETE"
                      className="w-full rounded-lg border border-border bg-surface px-3 py-2 font-mono text-sm text-fg focus:border-danger focus:outline-none"
                    />
                  </div>
                </div>
              )}

              <div className="flex justify-end gap-2.5 pt-2">
                <button
                  type="button"
                  disabled={submitting}
                  onClick={() => setDialog(null)}
                  className="min-h-11 rounded-lg border border-border bg-surface px-4 py-2 text-sm font-medium text-fg hover:bg-sunken disabled:opacity-50"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={
                    submitting ||
                    (dialog.kind === "delete" &&
                      (!deleteStepChecked || deleteConfirmText.trim() !== "PERMANENT_DELETE"))
                  }
                  className={cn(
                    "inline-flex min-h-11 min-w-36 items-center justify-center rounded-lg px-4 py-2 text-sm font-bold disabled:opacity-50",
                    dialog.kind === "delete" || (dialog.kind === "moderate" && dialog.action === "remove")
                      ? "bg-danger text-on-danger"
                      : "bg-primary text-on-primary",
                  )}
                >
                  {submitting ? (
                    <EqualizerLoader size="sm" label="Applying…" />
                  ) : dialog.kind === "delete" ? (
                    "Delete Forever"
                  ) : dialog.kind === "takedown" ? (
                    "Apply Takedown"
                  ) : dialog.kind === "role_label" ? (
                    "Save Label"
                  ) : dialog.kind === "resolve" ? (
                    dialog.action === "resolve" ? "Mark Resolved" : "Dismiss Report"
                  ) : dialog.action === "hide" ? (
                    "Hide Note"
                  ) : dialog.action === "remove" ? (
                    "Soft Remove"
                  ) : (
                    "Restore Note"
                  )}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </AdminShell>
  );
}

function FragmentRow({
  item,
  isExpanded,
  onToggleExpand,
  onPreview,
  onModerate,
  onTakedown,
  onCorrectRoleLabel,
  onDeleteForever,
  onResolveReport,
}: {
  item: ModerationQueueItem;
  isExpanded: boolean;
  onToggleExpand: () => void;
  onPreview: () => void;
  onModerate: (action: "hide" | "remove" | "restore") => void;
  onTakedown: () => void;
  onCorrectRoleLabel: () => void;
  onDeleteForever: () => void;
  onResolveReport: (report: NoteReport, action: "resolve" | "dismiss") => void;
}) {
  const n = item.note;
  return (
    <>
      <tr className="align-top hover:bg-sunken/35">
        <td className="px-4 py-3.5 max-w-xs">
          <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
            <span className="rounded bg-primary-soft px-1.5 py-0.5 font-mono font-bold text-primary">
              {n.subjectCode} · M{n.moduleNumber}
            </span>
            <RoleBadge uploadedAsRole={n.uploadedAsRole} section={n.contributorSection} />
            <StatusBadge status={n.aiStatus} />
          </div>
          <p className="mt-1 font-semibold text-fg">{n.topic}</p>
          <p className="mt-0.5 text-xs text-fg-muted truncate">
            {n.fileName} ({formatFileSize(n.fileSizeBytes)})
          </p>
          {n.hiddenReason && (
            <p className="mt-1.5 rounded border border-warning/25 bg-warning-soft/50 px-2 py-1 text-[11px] text-fg">
              {n.hiddenReason}
            </p>
          )}
        </td>

        <td className="px-4 py-3.5 text-xs">
          <p className="font-mono font-semibold text-fg">{n.contributorStudentId || n.contributorId}</p>
          <p className="text-fg-subtle">{n.contributorSection || "—"}</p>
        </td>

        <td className="px-4 py-3.5 text-xs">
          <div className="flex flex-wrap items-center gap-1.5">
            {item.crVerified && (
              <span className="rounded-full border border-teal/35 bg-teal-soft px-2 py-0.5 text-[11px] font-bold text-teal">
                CR-verified report
              </span>
            )}
            <span className="rounded-full bg-warning-soft px-2 py-0.5 font-bold text-warning">
              {item.openReportCount} open / {item.totalReportCount} total
            </span>
          </div>
          <div className="mt-1.5 flex flex-wrap gap-1">
            {item.reasons.map((r) => (
              <span
                key={r}
                className="rounded-full border border-border bg-sunken px-2 py-0.5 text-[11px] font-medium text-fg-muted"
              >
                {REASON_LABELS[r] || r}
              </span>
            ))}
          </div>
          {item.reports.length > 0 && (
            <button
              type="button"
              onClick={onToggleExpand}
              className="mt-2 inline-flex items-center gap-1 text-[11px] font-semibold text-primary hover:underline"
            >
              {isExpanded ? "Hide report details" : `View ${item.reports.length} report(s)`}
              {isExpanded ? <ChevronUp className="size-3" /> : <ChevronDown className="size-3" />}
            </button>
          )}
        </td>

        <td className="px-4 py-3.5">
          <VisibilityPill visibility={n.visibility} />
        </td>

        <td className="px-4 py-3.5 text-right">
          <div className="flex flex-wrap justify-end gap-1.5">
            {n.hasFileOnDisk && (
              <button
                type="button"
                onClick={onPreview}
                className="inline-flex min-h-9 items-center gap-1 rounded-lg border border-border bg-surface px-2.5 py-1 text-xs font-semibold text-fg hover:bg-sunken"
              >
                <Eye className="size-3.5" aria-hidden="true" />
                Preview
              </button>
            )}
            {n.visibility === "visible" ? (
              <>
                <button
                  type="button"
                  onClick={() => onModerate("hide")}
                  className="inline-flex min-h-9 items-center gap-1 rounded-lg border border-warning/30 bg-warning-soft px-2.5 py-1 text-xs font-semibold text-warning hover:opacity-85"
                >
                  Hide
                </button>
                <button
                  type="button"
                  onClick={() => onModerate("remove")}
                  className="inline-flex min-h-9 items-center gap-1 rounded-lg border border-danger/30 bg-danger-soft px-2.5 py-1 text-xs font-semibold text-danger hover:opacity-85"
                >
                  Soft Remove
                </button>
                <button
                  type="button"
                  onClick={onTakedown}
                  className="inline-flex min-h-9 items-center gap-1 rounded-lg border border-border bg-surface px-2.5 py-1 text-xs font-semibold text-fg hover:bg-sunken"
                >
                  <Copyright className="size-3.5" aria-hidden="true" />
                  Takedown
                </button>
              </>
            ) : (
              <>
                <button
                  type="button"
                  onClick={() => onModerate("restore")}
                  className="inline-flex min-h-9 items-center gap-1 rounded-lg border border-success/30 bg-success-soft px-2.5 py-1 text-xs font-semibold text-success hover:opacity-85"
                >
                  <RotateCcw className="size-3.5" aria-hidden="true" />
                  Restore
                </button>
                {n.visibility === "hidden" && (
                  <button
                    type="button"
                    onClick={() => onModerate("remove")}
                    className="inline-flex min-h-9 items-center gap-1 rounded-lg border border-danger/30 bg-danger-soft px-2.5 py-1 text-xs font-semibold text-danger hover:opacity-85"
                  >
                    Soft Remove
                  </button>
                )}
              </>
            )}
            <button
              type="button"
              onClick={onCorrectRoleLabel}
              className="inline-flex min-h-9 items-center gap-1 rounded-lg border border-border bg-surface px-2.5 py-1 text-xs font-semibold text-fg hover:bg-sunken"
            >
              Edit Label
            </button>
            <button
              type="button"
              onClick={onDeleteForever}
              className="inline-flex min-h-9 items-center gap-1 rounded-lg bg-danger px-2.5 py-1 text-xs font-bold text-on-danger hover:opacity-90"
            >
              Delete Forever
            </button>
          </div>
        </td>
      </tr>
      {isExpanded && item.reports.length > 0 && (
        <tr className="bg-sunken/30">
          <td colSpan={5} className="px-4 py-3">
            <ReportList reports={item.reports} onResolve={onResolveReport} />
          </td>
        </tr>
      )}
    </>
  );
}

function ReportList({
  reports,
  onResolve,
}: {
  reports: NoteReport[];
  onResolve: (report: NoteReport, action: "resolve" | "dismiss") => void;
}) {
  return (
    <div className="space-y-2 rounded-xl border border-border bg-bg p-3">
      <p className="text-[11px] font-bold uppercase tracking-wider text-fg-subtle">
        Submitted Reports ({reports.length})
      </p>
      {reports.map((rep) => (
        <div
          key={rep.id}
          className="flex flex-wrap items-start justify-between gap-3 rounded-lg border border-border/80 bg-surface px-3 py-2.5 text-xs"
        >
          <div className="min-w-0 flex-1 space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-semibold text-fg">
                {REASON_LABELS[rep.reason] || rep.reason}
              </span>
              <span
                className={cn(
                  "rounded-full px-2 py-0.5 text-[10px] font-bold uppercase",
                  rep.status === "open"
                    ? "bg-warning-soft text-warning"
                    : rep.status === "cr_confirmed"
                      ? "bg-teal-soft text-teal"
                      : rep.status === "cr_rejected"
                        ? "bg-sunken text-fg-muted"
                        : rep.status === "resolved"
                          ? "bg-success-soft text-success"
                          : "bg-sunken text-fg-muted",
                )}
              >
                {rep.status}
              </span>
              <span className="text-fg-subtle">
                by <span className="font-mono">{rep.reporterStudentId || rep.reporterUserId}</span> ·{" "}
                {formatDate(rep.createdAt)}
              </span>
            </div>
            {rep.details && <p className="text-fg-muted">{rep.details}</p>}
            {rep.crReason && (
              <p className="text-[11px] text-fg-subtle">
                <strong>CR Review ({rep.status}):</strong> {rep.crReason}
              </p>
            )}
            {rep.resolutionNote && (
              <p className="text-[11px] text-fg-subtle">
                <strong>Resolution:</strong> {rep.resolutionNote}
              </p>
            )}
          </div>
          {(rep.status === "open" || rep.status === "cr_confirmed" || rep.status === "cr_rejected") && (
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => onResolve(rep, "resolve")}
                className="inline-flex min-h-9 items-center gap-1 rounded-lg border border-success/30 bg-success-soft px-2.5 py-1 text-xs font-semibold text-success"
              >
                <CheckCircle2 className="size-3.5" aria-hidden="true" />
                Resolve
              </button>
              <button
                type="button"
                onClick={() => onResolve(rep, "dismiss")}
                className="inline-flex min-h-9 items-center gap-1 rounded-lg border border-border bg-bg px-2.5 py-1 text-xs font-semibold text-fg-muted hover:text-fg"
              >
                <XCircle className="size-3.5" aria-hidden="true" />
                Dismiss
              </button>
            </div>
          )}
        </div>
      ))}
    </div>
  );
}
