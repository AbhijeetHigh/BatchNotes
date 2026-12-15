"use client";

import {
  AlertTriangle,
  Ban,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Eye,
  Mail,
  RefreshCw,
  Search,
  ShieldCheck,
  Trash2,
  UserCheck,
  Users,
  X,
} from "lucide-react";
import { useCallback, useEffect, useState, type FormEvent } from "react";
import { AdminShell } from "@/components/AdminShell";
import { useAuth } from "@/components/AuthContext";
import EqualizerLoader from "@/components/EqualizerLoader";
import { PdfPreviewModal } from "@/components/PdfPreviewModal";
import { StatusBadge } from "@/components/StatusBadge";
import { useToast } from "@/components/ToastProvider";
import {
  deleteAdminUser,
  fetchAdminUserDetail,
  fetchAdminUserFlags,
  fetchAdminUsers,
  resolveAdminUserFlag,
  suspendAdminUser,
} from "@/lib/api";
import { MIN_AGE, formatMinimumAgeLabel } from "@/lib/agePolicy";
import { reauthenticateCurrentUser, requiresPasswordForReauth } from "@/lib/firebase";
import type { AdminUserDetail, AdminUserFlagItem, AdminUserListItem, NoteContribution } from "@/lib/subjects";
import { cn, formatDate, formatFileSize } from "@/lib/utils";

type StatusFilter = "all" | "active" | "suspended";

export default function AdminUsersPage() {
  const { user: currentAdmin } = useAuth();
  const { showToast } = useToast();

  const [queryInput, setQueryInput] = useState("");
  const [debouncedQuery, setDebouncedQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("all");
  const [page, setPage] = useState(1);

  const [items, setItems] = useState<AdminUserListItem[]>([]);
  const [total, setTotal] = useState(0);
  const [totalPages, setTotalPages] = useState(1);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  // Detail modal state (fetches email + user notes + writes user_detail_view audit log)
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailError, setDetailError] = useState("");
  const [selectedUser, setSelectedUser] = useState<AdminUserDetail | null>(null);
  const [selectedNotes, setSelectedNotes] = useState<NoteContribution[]>([]);
  const [detailOpen, setDetailOpen] = useState(false);
  const [previewNote, setPreviewNote] = useState<NoteContribution | null>(null);

  // Suspend / Unsuspend / Delete state inside detail view
  const [actionMode, setActionMode] = useState<"none" | "suspend" | "unsuspend" | "delete">("none");
  const [suspendReason, setSuspendReason] = useState("");
  const [deleteChecked, setDeleteChecked] = useState(false);
  const [deleteText, setDeleteText] = useState("");
  const [actionBusy, setActionBusy] = useState(false);
  const [actionError, setActionError] = useState("");
  const [needsReauth, setNeedsReauth] = useState(false);
  const [reauthPassword, setReauthPassword] = useState("");
  const [userFlags, setUserFlags] = useState<AdminUserFlagItem[]>([]);
  const [flagsLoading, setFlagsLoading] = useState(true);
  const [resolvingFlagId, setResolvingFlagId] = useState("");

  useEffect(() => {
    const t = window.setTimeout(() => {
      setPage(1);
      setDebouncedQuery(queryInput);
    }, 250);
    return () => window.clearTimeout(t);
  }, [queryInput]);

  const loadUsers = useCallback(async () => {
    setLoading(true);
    setError("");
    const res = await fetchAdminUsers({
      q: debouncedQuery,
      status: statusFilter,
      page,
      limit: 15,
    });
    if (!res.ok) {
      setError(res.error);
      setLoading(false);
      return;
    }
    setItems(res.items || []);
    setTotal(res.total || 0);
    setTotalPages(res.totalPages || 1);
    setLoading(false);
  }, [debouncedQuery, statusFilter, page]);

  const loadFlags = useCallback(async () => {
    setFlagsLoading(true);
    const res = await fetchAdminUserFlags("open");
    if (res.ok) {
      setUserFlags(res.items || []);
    }
    setFlagsLoading(false);
  }, []);

  useEffect(() => {
    loadUsers();
    void loadFlags();
  }, [loadUsers, loadFlags]);

  const resetActionState = () => {
    setActionMode("none");
    setSuspendReason("");
    setDeleteChecked(false);
    setDeleteText("");
    setActionError("");
    setNeedsReauth(false);
    setReauthPassword("");
    setActionBusy(false);
  };

  const openUserDetail = async (userId: string) => {
    setDetailOpen(true);
    setDetailLoading(true);
    setDetailError("");
    setSelectedUser(null);
    setSelectedNotes([]);
    resetActionState();

    const res = await fetchAdminUserDetail(userId);
    setDetailLoading(false);
    if (!res.ok) {
      setDetailError(res.error);
      return;
    }
    setSelectedUser(res.user);
    setSelectedNotes(res.notes || []);
  };

  const closeDetail = useCallback(() => {
    if (actionBusy) return;
    setDetailOpen(false);
    setSelectedUser(null);
    setSelectedNotes([]);
    resetActionState();
  }, [actionBusy]);

  useEffect(() => {
    if (!detailOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") closeDetail();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [detailOpen, closeDetail]);

  const checkFreshAuthError = (status: number, msg: string) => {
    if (status === 403 && /30 minutes|sign in again|recent|fresh/i.test(msg)) {
      setNeedsReauth(true);
    }
  };

  const handleReauthenticate = async () => {
    setActionError("");
    setActionBusy(true);
    try {
      await reauthenticateCurrentUser(requiresPasswordForReauth() ? reauthPassword : undefined);
      setNeedsReauth(false);
      setReauthPassword("");
      showToast("Session verified. You can submit the action now.", "success");
    } catch (err) {
      setActionError(err instanceof Error ? err.message : "Re-authentication failed.");
    } finally {
      setActionBusy(false);
    }
  };

  const handleActionSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!selectedUser || actionBusy) return;
    setActionError("");

    if (actionMode === "suspend" || actionMode === "unsuspend") {
      if (suspendReason.trim().length < 3) {
        setActionError(`Enter a reason to ${actionMode} (at least 3 characters).`);
        return;
      }
      setActionBusy(true);
      const res = await suspendAdminUser(selectedUser.id, {
        action: actionMode,
        reason: suspendReason.trim(),
      });
      setActionBusy(false);
      if (!res.ok) {
        checkFreshAuthError(res.status, res.error);
        setActionError(res.error);
        return;
      }
      setSelectedUser(res.user);
      resetActionState();
      showToast(
        actionMode === "suspend"
          ? "Account suspended in backend and Firebase."
          : "Account unsuspended and re-enabled.",
        "success",
      );
      await loadUsers();
      return;
    }

    if (actionMode === "delete") {
      if (suspendReason.trim().length < 3) {
        setActionError("Enter a mandatory deletion reason (at least 3 characters).");
        return;
      }
      if (!deleteChecked || deleteText.trim() !== "PERMANENT_DELETE") {
        setActionError('Check the confirmation box and type "PERMANENT_DELETE" exactly.');
        return;
      }
      setActionBusy(true);
      const res = await deleteAdminUser(selectedUser.id, suspendReason.trim());
      setActionBusy(false);
      if (!res.ok) {
        checkFreshAuthError(res.status, res.error);
        setActionError(res.error);
        return;
      }
      showToast("User account, uploaded PDFs, reports, and Firebase login deleted.", "success");
      setDetailOpen(false);
      setSelectedUser(null);
      resetActionState();
      await loadUsers();
      await loadFlags();
    }
  };

  return (
    <AdminShell
      title="User Management"
      subtitle="Search registered users, inspect profile details and uploads, review faculty flags, suspend access, or run account deletion."
    >
      {!flagsLoading && userFlags.length > 0 && (
        <section
          aria-label="Users flagged by faculty"
          className="rounded-2xl border border-warning/40 bg-warning-soft/30 p-4 space-y-3"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="font-display text-sm font-bold text-fg">
                Faculty User Flags ({userFlags.length})
              </h2>
              <p className="text-xs text-fg-muted">
                Escalations created by faculty members — visible to super admins only.
              </p>
            </div>
          </div>
          <div className="space-y-2">
            {userFlags.map((flag) => (
              <div
                key={flag.id}
                className="flex flex-wrap items-start justify-between gap-3 rounded-xl border border-border bg-surface p-3 text-xs"
              >
                <div className="min-w-0 flex-1 space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-bold text-fg">{flag.targetName}</span>
                    {flag.targetEmail && (
                      <span className="font-mono text-fg-muted">{flag.targetEmail}</span>
                    )}
                    <span className="rounded bg-sunken px-1.5 py-0.5 font-mono text-[11px] text-fg-muted">
                      {flag.targetSection || "—"}
                    </span>
                    {flag.targetSuspended && (
                      <span className="rounded-full bg-danger-soft px-2 py-0.5 text-[11px] font-bold text-danger">
                        Suspended
                      </span>
                    )}
                  </div>
                  <p className="text-fg-muted">{flag.reason}</p>
                  <p className="text-[11px] text-fg-subtle">
                    Flagged by {flag.flaggerName} ({flag.flaggerRole}) on {formatDate(flag.createdAt)}
                  </p>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  <button
                    type="button"
                    onClick={() => void openUserDetail(flag.targetUserId)}
                    className="min-h-9 rounded-lg border border-border bg-bg px-2.5 py-1 font-semibold text-fg hover:bg-sunken"
                  >
                    Inspect User
                  </button>
                  <button
                    type="button"
                    disabled={resolvingFlagId === flag.id}
                    onClick={async () => {
                      setResolvingFlagId(flag.id);
                      const res = await resolveAdminUserFlag(flag.id, { action: "reviewed" });
                      setResolvingFlagId("");
                      if (res.ok) {
                        showToast("Flag marked as reviewed.", "success");
                        await loadFlags();
                      } else {
                        showToast(res.error, "danger");
                      }
                    }}
                    className="min-h-9 rounded-lg border border-success/35 bg-success-soft px-2.5 py-1 font-bold text-success disabled:opacity-50"
                  >
                    Mark Reviewed
                  </button>
                  <button
                    type="button"
                    disabled={resolvingFlagId === flag.id}
                    onClick={async () => {
                      setResolvingFlagId(flag.id);
                      const res = await resolveAdminUserFlag(flag.id, { action: "dismissed" });
                      setResolvingFlagId("");
                      if (res.ok) {
                        showToast("Flag dismissed.", "success");
                        await loadFlags();
                      } else {
                        showToast(res.error, "danger");
                      }
                    }}
                    className="min-h-9 rounded-lg border border-border bg-bg px-2.5 py-1 font-semibold text-fg-muted hover:text-fg disabled:opacity-50"
                  >
                    Dismiss
                  </button>
                </div>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Search & Filter Controls */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-1 flex-wrap items-center gap-2.5 min-w-0">
          <div className="relative flex-1 min-w-60 max-w-md">
            <Search
              className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-fg-subtle"
              aria-hidden="true"
            />
            <input
              type="search"
              value={queryInput}
              onChange={(e) => setQueryInput(e.target.value)}
              placeholder="Search name, email, Student ID, or UID…"
              aria-label="Search registered users"
              className="min-h-11 w-full rounded-xl border border-border bg-surface pl-9 pr-3 py-2 text-sm text-fg placeholder:text-fg-subtle focus:border-primary focus:outline-none"
            />
          </div>

          <select
            value={statusFilter}
            onChange={(e) => {
              setPage(1);
              setStatusFilter(e.target.value as StatusFilter);
            }}
            aria-label="Filter users by account status"
            className="min-h-11 rounded-xl border border-border bg-surface px-3 py-2 text-sm font-medium text-fg focus:border-primary focus:outline-none"
          >
            <option value="all">All statuses</option>
            <option value="active">Active only</option>
            <option value="suspended">Suspended only</option>
          </select>
        </div>

        <button
          type="button"
          onClick={loadUsers}
          disabled={loading}
          className="inline-flex min-h-11 min-w-32 items-center justify-center gap-1.5 rounded-xl border border-border bg-surface px-3.5 py-2 text-xs font-semibold text-fg hover:bg-sunken disabled:opacity-50"
        >
          {loading ? (
            <EqualizerLoader size="sm" label="Loading" />
          ) : (
            <>
              <RefreshCw className="size-3.5" aria-hidden="true" />
              <span>Refresh ({total})</span>
            </>
          )}
        </button>
      </div>

      {/* Results List */}
      {loading && items.length === 0 ? (
        <div className="rounded-2xl border border-border bg-surface py-12">
          <EqualizerLoader
            size="md"
            label="Loading registered users…"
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
            onClick={loadUsers}
            className="min-h-10 rounded-lg border border-danger/30 bg-surface px-3.5 py-1.5 text-xs font-bold text-danger"
          >
            Retry
          </button>
        </div>
      ) : items.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-border bg-surface/60 px-6 py-12 text-center">
          <Users className="mx-auto size-8 text-fg-subtle" aria-hidden="true" />
          <h2 className="mt-3 font-display text-base font-bold text-fg">No matching accounts found</h2>
          <p className="mt-1 text-xs text-fg-muted">
            Adjust the search query or status filter to inspect registered students and faculty.
          </p>
        </div>
      ) : (
        <div className="space-y-4">
          {/* Desktop Table (Notice: email is omitted from list view for data minimization) */}
          <div className="hidden overflow-hidden rounded-2xl border border-border bg-surface lg:block">
            <table className="w-full border-collapse text-left text-sm">
              <thead className="border-b border-border bg-sunken/70 text-[11px] font-bold uppercase tracking-wider text-fg-muted">
                <tr>
                  <th className="px-4 py-3">User</th>
                  <th className="px-4 py-3">Student ID / Section</th>
                  <th className="px-4 py-3">Joined</th>
                  <th className="px-4 py-3">Notes</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {items.map((u) => (
                  <tr key={u.id} className="hover:bg-sunken/35">
                    <td className="px-4 py-3">
                      <p className="font-semibold text-fg">{u.fullName || "Unnamed User"}</p>
                      <p className="font-mono text-[11px] text-fg-subtle">{u.id}</p>
                    </td>
                    <td className="px-4 py-3 text-xs">
                      <p className="font-mono font-semibold text-fg">{u.studentId || "—"}</p>
                      <p className="text-fg-muted">
                        {u.role === "super_admin"
                          ? "Super Admin"
                          : u.role === "faculty" || u.role === "teacher"
                            ? "Faculty"
                            : u.role === "cr"
                              ? `CR · ${u.section || "Unassigned"}`
                              : u.section || "Unassigned"}
                      </p>
                    </td>
                    <td className="px-4 py-3 text-xs text-fg-muted">
                      {u.createdAt ? formatDate(u.createdAt) : "—"}
                    </td>
                    <td className="px-4 py-3 font-mono text-xs font-bold tabular-nums text-fg">
                      {u.notesCount}
                    </td>
                    <td className="px-4 py-3">
                      {u.suspended ? (
                        <span className="inline-flex items-center gap-1 rounded-full border border-danger/30 bg-danger-soft px-2.5 py-0.5 text-[11px] font-bold text-danger">
                          <Ban className="size-3" aria-hidden="true" />
                          Suspended
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 rounded-full border border-success/30 bg-success-soft px-2.5 py-0.5 text-[11px] font-bold text-success">
                          <CheckCircle2 className="size-3" aria-hidden="true" />
                          Active
                        </span>
                      )}
                    </td>
                    <td className="px-4 py-3 text-right">
                      <button
                        type="button"
                        onClick={() => openUserDetail(u.id)}
                        className="inline-flex min-h-9 items-center gap-1.5 rounded-lg border border-border bg-bg px-3 py-1 text-xs font-semibold text-fg hover:bg-sunken"
                      >
                        Inspect
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {/* Mobile Cards */}
          <div className="space-y-3 lg:hidden">
            {items.map((u) => (
              <article key={u.id} className="rounded-2xl border border-border bg-surface p-4 space-y-2.5">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <h3 className="font-display text-base font-bold text-fg">{u.fullName || "Unnamed User"}</h3>
                    <p className="font-mono text-xs text-fg-muted">
                      {u.studentId || "No Student ID"} ·{" "}
                      {u.role === "super_admin"
                        ? "Super Admin"
                        : u.role === "faculty" || u.role === "teacher"
                          ? "Faculty"
                          : u.role === "cr"
                            ? `CR · ${u.section || "—"}`
                            : u.section || "—"}
                    </p>
                  </div>
                  {u.suspended ? (
                    <span className="inline-flex items-center gap-1 rounded-full border border-danger/30 bg-danger-soft px-2 py-0.5 text-[11px] font-bold text-danger">
                      Suspended
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1 rounded-full border border-success/30 bg-success-soft px-2 py-0.5 text-[11px] font-bold text-success">
                      Active
                    </span>
                  )}
                </div>
                <div className="flex items-center justify-between text-xs text-fg-subtle">
                  <span>
                    {u.notesCount} note{u.notesCount === 1 ? "" : "s"} · Joined {u.createdAt ? formatDate(u.createdAt) : "—"}
                  </span>
                  <button
                    type="button"
                    onClick={() => openUserDetail(u.id)}
                    className="min-h-10 rounded-lg border border-border bg-bg px-3 py-1.5 font-semibold text-fg"
                  >
                    Inspect
                  </button>
                </div>
              </article>
            ))}
          </div>

          {/* Pagination */}
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-surface px-4 py-2.5 text-xs text-fg-muted">
            <span>
              Page <strong className="text-fg">{page}</strong> of <strong className="text-fg">{totalPages}</strong> ({total} total users)
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={page <= 1 || loading}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                className="inline-flex min-h-9 items-center gap-1 rounded-lg border border-border bg-bg px-2.5 py-1 font-semibold text-fg disabled:opacity-40"
              >
                <ChevronLeft className="size-3.5" aria-hidden="true" />
                Prev
              </button>
              <button
                type="button"
                disabled={page >= totalPages || loading}
                onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                className="inline-flex min-h-9 items-center gap-1 rounded-lg border border-border bg-bg px-2.5 py-1 font-semibold text-fg disabled:opacity-40"
              >
                Next
                <ChevronRight className="size-3.5" aria-hidden="true" />
              </button>
            </div>
          </div>
        </div>
      )}

      {/* User Detail + Actions Modal */}
      {detailOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="user-detail-title"
          onClick={closeDetail}
          className="fixed inset-0 z-50 flex items-center justify-center bg-backdrop p-3 backdrop-blur-[2px] sm:p-6"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="flex max-h-[90vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-border-strong bg-raised shadow-2xl"
          >
            <div className="flex items-center justify-between gap-3 border-b border-border px-5 py-4">
              <div>
                <h2 id="user-detail-title" className="font-display text-lg font-bold text-fg">
                  User Account Detail
                </h2>
                <p className="text-xs text-fg-subtle">
                  Viewing this record logs a non-PII <code className="font-mono">user_detail_view</code> event in the audit log.
                </p>
              </div>
              <button
                type="button"
                onClick={closeDetail}
                disabled={actionBusy}
                aria-label="Close user detail modal"
                className="min-h-10 min-w-10 grid place-items-center rounded-lg text-fg-muted hover:bg-sunken hover:text-fg"
              >
                <X className="size-4" aria-hidden="true" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-5 space-y-5">
              {detailLoading ? (
                <div className="py-10">
                  <EqualizerLoader size="md" label="Loading account detail…" />
                </div>
              ) : detailError ? (
                <div role="alert" className="rounded-xl border border-danger/30 bg-danger-soft p-4 text-xs font-medium text-danger">
                  {detailError}
                </div>
              ) : selectedUser ? (
                <>
                  {/* Profile Info (Email displayed ONLY inside detail view) */}
                  <div className="rounded-xl border border-border bg-surface p-4 space-y-3">
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div>
                        <h3 className="font-display text-base font-bold text-fg">{selectedUser.fullName}</h3>
                        <p className="mt-0.5 flex items-center gap-1.5 text-xs text-fg-muted">
                          <Mail className="size-3.5 text-primary" aria-hidden="true" />
                          <span className="font-mono">{selectedUser.email || "No email"}</span>
                        </p>
                      </div>
                      {selectedUser.suspended ? (
                        <span className="inline-flex items-center gap-1 rounded-full border border-danger/30 bg-danger-soft px-2.5 py-0.5 text-xs font-bold text-danger">
                          <Ban className="size-3.5" aria-hidden="true" />
                          Suspended
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 rounded-full border border-success/30 bg-success-soft px-2.5 py-0.5 text-xs font-bold text-success">
                          <ShieldCheck className="size-3.5" aria-hidden="true" />
                          Active
                        </span>
                      )}
                    </div>

                    <dl className="grid grid-cols-2 gap-2.5 text-xs sm:grid-cols-3">
                      <div>
                        <dt className="text-fg-subtle">Firebase UID</dt>
                        <dd className="font-mono text-fg truncate" title={selectedUser.id}>{selectedUser.id}</dd>
                      </div>
                      <div>
                        <dt className="text-fg-subtle">Student ID</dt>
                        <dd className="font-mono font-semibold text-fg">{selectedUser.studentId || "—"}</dd>
                      </div>
                      <div>
                        <dt className="text-fg-subtle">Section / Role</dt>
                        <dd className="text-fg">
                          {selectedUser.role === "super_admin"
                            ? "Super Admin"
                            : selectedUser.role === "faculty" || selectedUser.role === "teacher"
                              ? "Faculty"
                              : selectedUser.role === "cr"
                                ? `CR · ${selectedUser.roleScopeValue || selectedUser.section || "—"}`
                                : selectedUser.section || "—"}
                        </dd>
                      </div>
                      <div>
                        <dt className="text-fg-subtle">Provider</dt>
                        <dd className="text-fg">{selectedUser.provider}</dd>
                      </div>
                      <div>
                        <dt className="text-fg-subtle">{formatMinimumAgeLabel(selectedUser.minAge ?? MIN_AGE)} Confirmed</dt>
                        <dd className="text-fg">
                          {selectedUser.ageConfirmed
                            ? `Yes (${selectedUser.ageConfirmedMin ?? selectedUser.minAge ?? MIN_AGE}+)`
                            : `No (${selectedUser.ageConfirmedMin ? `confirmed ${selectedUser.ageConfirmedMin}+` : "pending"})`}
                        </dd>
                      </div>
                      <div>
                        <dt className="text-fg-subtle">Joined</dt>
                        <dd className="text-fg">{selectedUser.createdAt ? formatDate(selectedUser.createdAt) : "—"}</dd>
                      </div>
                    </dl>

                    {selectedUser.suspended && selectedUser.suspendedReason && (
                      <div className="rounded-lg border border-danger/25 bg-danger-soft/60 px-3 py-2 text-xs text-danger">
                        <strong>Suspension reason:</strong> {selectedUser.suspendedReason}
                        {selectedUser.suspendedAt ? ` (${formatDate(selectedUser.suspendedAt)})` : ""}
                      </div>
                    )}
                  </div>

                  {/* Admin Account Actions */}
                  {selectedUser.id === currentAdmin?.id ? (
                    <p className="rounded-xl border border-border bg-sunken px-3.5 py-2.5 text-xs text-fg-muted">
                      Self-protection active: you cannot suspend or delete your own currently signed-in admin account from this panel.
                    </p>
                  ) : (
                    <div className="rounded-xl border border-border bg-surface p-4 space-y-3">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <p className="text-xs font-bold uppercase tracking-wider text-fg-subtle">Account Controls</p>
                        <div className="flex flex-wrap gap-2">
                          {selectedUser.suspended ? (
                            <button
                              type="button"
                              onClick={() => {
                                resetActionState();
                                setActionMode("unsuspend");
                              }}
                              className="inline-flex min-h-10 items-center gap-1.5 rounded-lg border border-success/30 bg-success-soft px-3 py-1.5 text-xs font-semibold text-success"
                            >
                              <UserCheck className="size-3.5" aria-hidden="true" />
                              Unsuspend User
                            </button>
                          ) : (
                            <button
                              type="button"
                              onClick={() => {
                                resetActionState();
                                setActionMode("suspend");
                              }}
                              className="inline-flex min-h-10 items-center gap-1.5 rounded-lg border border-warning/30 bg-warning-soft px-3 py-1.5 text-xs font-semibold text-warning"
                            >
                              <Ban className="size-3.5" aria-hidden="true" />
                              Suspend User
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => {
                              resetActionState();
                              setActionMode("delete");
                            }}
                            className="inline-flex min-h-10 items-center gap-1.5 rounded-lg bg-danger px-3 py-1.5 text-xs font-bold text-on-danger"
                          >
                            <Trash2 className="size-3.5" aria-hidden="true" />
                            Delete Account
                          </button>
                        </div>
                      </div>

                      {actionMode !== "none" && (
                        <form onSubmit={handleActionSubmit} className="space-y-3 border-t border-border pt-3">
                          {actionError && (
                            <div
                              role="alert"
                              className="rounded-lg border border-danger/30 bg-danger-soft px-3 py-2 text-xs font-medium text-danger"
                            >
                              {actionError}
                            </div>
                          )}

                          {needsReauth && (
                            <div className="rounded-xl border border-warning/35 bg-warning-soft p-3 space-y-2">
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
                                disabled={actionBusy}
                                onClick={handleReauthenticate}
                                className="inline-flex min-h-9 items-center rounded-lg bg-primary px-3 py-1.5 text-xs font-bold text-on-primary"
                              >
                                Re-authenticate Now
                              </button>
                            </div>
                          )}

                          {(actionMode === "suspend" || actionMode === "unsuspend") && (
                            <div>
                              <label htmlFor="suspend-reason" className="mb-1 block text-xs font-bold text-fg">
                                {actionMode === "suspend"
                                  ? "Suspension Reason (blocks API access and disables Firebase account)"
                                  : "Unsuspension Reason (re-enables BatchNotes & Firebase Authentication)"}
                              </label>
                              <input
                                id="suspend-reason"
                                type="text"
                                required
                                value={suspendReason}
                                onChange={(e) => setSuspendReason(e.target.value)}
                                placeholder={
                                  actionMode === "suspend"
                                    ? "e.g., Repeated copyright/spam uploads"
                                    : "e.g., Appeal verified; restoring access"
                                }
                                className="w-full rounded-lg border border-border bg-bg px-3 py-2 text-sm text-fg"
                              />
                            </div>
                          )}

                          {actionMode === "delete" && (
                            <div className="space-y-2.5">
                              <div className="flex items-start gap-2 rounded-lg border border-danger/35 bg-danger-soft/70 p-3 text-xs text-fg">
                                <AlertTriangle className="mt-0.5 size-4 shrink-0 text-danger" aria-hidden="true" />
                                <p>
                                  This calls the full account deletion pipeline: deletes their profile, uploaded notes & PDFs,
                                  reports, Firebase Auth login, and pseudonymizes prior audit references.
                                </p>
                              </div>
                              <div>
                                <label htmlFor="delete-reason" className="mb-1 block text-xs font-bold text-fg">
                                  Mandatory Deletion Reason
                                </label>
                                <input
                                  id="delete-reason"
                                  type="text"
                                  required
                                  value={suspendReason}
                                  onChange={(e) => setSuspendReason(e.target.value)}
                                  placeholder="e.g., Confirmed severe policy violation"
                                  className="w-full rounded-lg border border-border bg-bg px-3 py-2 text-sm text-fg"
                                />
                              </div>
                              <label className="flex items-start gap-2 text-xs text-fg cursor-pointer">
                                <input
                                  type="checkbox"
                                  checked={deleteChecked}
                                  onChange={(e) => setDeleteChecked(e.target.checked)}
                                  className="mt-0.5 size-4 accent-danger"
                                />
                                <span>I confirm permanent account deletion for {selectedUser.email}.</span>
                              </label>
                              <input
                                type="text"
                                value={deleteText}
                                onChange={(e) => setDeleteText(e.target.value)}
                                placeholder="Type PERMANENT_DELETE"
                                aria-label="Type PERMANENT_DELETE to confirm"
                                className="w-full rounded-lg border border-border bg-bg px-3 py-2 font-mono text-sm text-fg"
                              />
                            </div>
                          )}

                          <div className="flex justify-end gap-2">
                            <button
                              type="button"
                              disabled={actionBusy}
                              onClick={resetActionState}
                              className="min-h-10 rounded-lg border border-border bg-bg px-3.5 py-1.5 text-xs font-medium text-fg"
                            >
                              Cancel
                            </button>
                            <button
                              type="submit"
                              disabled={
                                actionBusy ||
                                (actionMode === "delete" && (!deleteChecked || deleteText.trim() !== "PERMANENT_DELETE"))
                              }
                              className={cn(
                                "inline-flex min-h-10 min-w-36 items-center justify-center rounded-lg px-3.5 py-1.5 text-xs font-bold disabled:opacity-50",
                                actionMode === "delete" || actionMode === "suspend"
                                  ? "bg-danger text-on-danger"
                                  : "bg-primary text-on-primary",
                              )}
                            >
                              {actionBusy ? (
                                <EqualizerLoader size="sm" label="Processing…" />
                              ) : actionMode === "suspend" ? (
                                "Confirm Suspend"
                              ) : actionMode === "unsuspend" ? (
                                "Confirm Unsuspend"
                              ) : (
                                "Delete User Forever"
                              )}
                            </button>
                          </div>
                        </form>
                      )}
                    </div>
                  )}

                  {/* User's Uploaded Notes */}
                  <div className="space-y-2.5">
                    <h4 className="text-xs font-bold uppercase tracking-wider text-fg-subtle">
                      Uploaded Contributions ({selectedNotes.length})
                    </h4>
                    {selectedNotes.length === 0 ? (
                      <p className="rounded-xl border border-dashed border-border bg-surface py-6 text-center text-xs text-fg-muted">
                        This user has not uploaded any PDFs.
                      </p>
                    ) : (
                      <div className="space-y-2">
                        {selectedNotes.map((note) => (
                          <div
                            key={note.id}
                            className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border bg-surface px-3.5 py-2.5 text-xs"
                          >
                            <div className="min-w-0 flex-1">
                              <div className="flex flex-wrap items-center gap-1.5">
                                <span className="rounded bg-primary-soft px-1.5 py-0.5 font-mono text-[11px] font-bold text-primary">
                                  {note.subjectCode} · M{note.moduleNumber}
                                </span>
                                <StatusBadge status={note.aiStatus} />
                                {note.visibility && note.visibility !== "visible" && (
                                  <span className="rounded-full bg-warning-soft px-2 py-0.5 text-[10px] font-bold uppercase text-warning">
                                    {note.visibility}
                                  </span>
                                )}
                              </div>
                              <p className="mt-1 font-semibold text-fg truncate">{note.topic}</p>
                              <p className="text-[11px] text-fg-subtle">
                                {note.fileName} ({formatFileSize(note.fileSizeBytes)}) · {formatDate(note.createdAt)}
                              </p>
                            </div>
                            {note.hasFileOnDisk && (
                              <button
                                type="button"
                                onClick={() => setPreviewNote(note)}
                                className="inline-flex min-h-9 items-center gap-1 rounded-lg border border-border bg-bg px-2.5 py-1 text-xs font-semibold text-fg hover:bg-sunken"
                              >
                                <Eye className="size-3.5" aria-hidden="true" />
                                Preview
                              </button>
                            )}
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </>
              ) : null}
            </div>
          </div>
        </div>
      )}

      <PdfPreviewModal note={previewNote} adminPreview onClose={() => setPreviewNote(null)} />
    </AdminShell>
  );
}
