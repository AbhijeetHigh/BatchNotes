"use client";

import { ChevronLeft, ChevronRight, RefreshCw, ScrollText } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { AdminShell } from "@/components/AdminShell";
import EqualizerLoader from "@/components/EqualizerLoader";
import { fetchAdminAuditLog } from "@/lib/api";
import type { AuditLogEntry } from "@/lib/subjects";
import { cn, formatDate } from "@/lib/utils";

export default function AdminAuditPage() {
  const [page, setPage] = useState(1);
  const [actionFilter, setActionFilter] = useState("");
  const [targetFilter, setTargetFilter] = useState("");
  const [items, setItems] = useState<AuditLogEntry[]>([]);
  const [actionsList, setActionsList] = useState<string[]>([]);
  const [targetsList, setTargetsList] = useState<string[]>([]);
  const [total, setTotal] = useState(0);
  const [totalPages, setTotalPages] = useState(1);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const loadAudit = useCallback(async () => {
    setLoading(true);
    setError("");
    const res = await fetchAdminAuditLog({
      page,
      limit: 25,
      action: actionFilter,
      targetType: targetFilter,
    });
    if (!res.ok) {
      setError(res.error);
      setLoading(false);
      return;
    }
    setItems(res.items || []);
    setTotal(res.total || 0);
    setTotalPages(res.totalPages || 1);
    if (res.filters) {
      setActionsList(res.filters.actions || []);
      setTargetsList(res.filters.targetTypes || []);
    }
    setLoading(false);
  }, [page, actionFilter, targetFilter]);

  useEffect(() => {
    loadAudit();
  }, [loadAudit]);

  return (
    <AdminShell
      title="Audit Log"
      subtitle="Read-only ledger of admin moderation actions, takedowns, user inspections, suspensions, and deletions (no PII beyond IDs)."
    >
      {/* Filters & Refresh */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2.5">
          <select
            value={actionFilter}
            onChange={(e) => {
              setPage(1);
              setActionFilter(e.target.value);
            }}
            aria-label="Filter audit events by action"
            className="min-h-11 rounded-xl border border-border bg-surface px-3 py-2 text-sm font-medium text-fg focus:border-primary focus:outline-none"
          >
            <option value="">All actions</option>
            {actionsList.map((act) => (
              <option key={act} value={act}>
                {act}
              </option>
            ))}
          </select>

          <select
            value={targetFilter}
            onChange={(e) => {
              setPage(1);
              setTargetFilter(e.target.value);
            }}
            aria-label="Filter audit events by target type"
            className="min-h-11 rounded-xl border border-border bg-surface px-3 py-2 text-sm font-medium text-fg focus:border-primary focus:outline-none"
          >
            <option value="">All targets</option>
            {targetsList.map((t) => (
              <option key={t} value={t}>
                {t}
              </option>
            ))}
          </select>
        </div>

        <button
          type="button"
          onClick={loadAudit}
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

      {/* Audit Entries */}
      {loading && items.length === 0 ? (
        <div className="rounded-2xl border border-border bg-surface py-12">
          <EqualizerLoader
            size="md"
            label="Loading audit log…"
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
            onClick={loadAudit}
            className="min-h-10 rounded-lg border border-danger/30 bg-surface px-3.5 py-1.5 text-xs font-bold text-danger"
          >
            Retry
          </button>
        </div>
      ) : items.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-border bg-surface/60 px-6 py-12 text-center">
          <ScrollText className="mx-auto size-8 text-fg-subtle" aria-hidden="true" />
          <h2 className="mt-3 font-display text-base font-bold text-fg">No audit log events match</h2>
          <p className="mt-1 text-xs text-fg-muted">
            Admin write operations and user detail inspections are logged automatically here.
          </p>
        </div>
      ) : (
        <div className="space-y-4">
          {/* Desktop Table */}
          <div className="hidden overflow-hidden rounded-2xl border border-border bg-surface lg:block">
            <table className="w-full border-collapse text-left text-sm">
              <thead className="border-b border-border bg-sunken/70 text-[11px] font-bold uppercase tracking-wider text-fg-muted">
                <tr>
                  <th className="px-4 py-3">Timestamp</th>
                  <th className="px-4 py-3">Action</th>
                  <th className="px-4 py-3">Target</th>
                  <th className="px-4 py-3">Actor / Role</th>
                  <th className="px-4 py-3">Scope</th>
                  <th className="px-4 py-3">Reason / Summary</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border text-xs">
                {items.map((entry) => {
                  const isDestructive = /delete|remove|suspend|takedown|failed/i.test(entry.action);
                  return (
                    <tr key={entry.id} className="align-top hover:bg-sunken/35">
                      <td className="px-4 py-3 whitespace-nowrap text-fg-muted">
                        {formatDate(entry.createdAt)}
                      </td>
                      <td className="px-4 py-3">
                        <span
                          className={cn(
                            "inline-flex rounded-md border px-2 py-0.5 font-mono text-[11px] font-bold",
                            isDestructive
                              ? "border-danger/30 bg-danger-soft text-danger"
                              : "border-primary/20 bg-primary-soft text-primary",
                          )}
                        >
                          {entry.action}
                        </span>
                      </td>
                      <td className="px-4 py-3 font-mono text-fg">
                        <span className="text-fg-subtle">{entry.targetType}:</span> {entry.targetId}
                      </td>
                      <td className="px-4 py-3 font-mono text-fg-muted">
                        <div>{entry.actorUserId || entry.adminUid}</div>
                        {entry.actorRole && (
                          <span className="inline-block rounded bg-sunken px-1.5 py-0.5 text-[10px] font-bold uppercase text-fg-subtle">
                            {entry.actorRole}
                          </span>
                        )}
                      </td>
                      <td className="px-4 py-3 font-mono text-fg-muted">{entry.scope || "—"}</td>
                      <td className="px-4 py-3 text-fg-muted">{entry.reason || "—"}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {/* Mobile Cards */}
          <div className="space-y-3 lg:hidden">
            {items.map((entry) => (
              <article key={entry.id} className="rounded-2xl border border-border bg-surface p-4 space-y-2 text-xs">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="rounded-md border border-primary/20 bg-primary-soft px-2 py-0.5 font-mono text-[11px] font-bold text-primary">
                    {entry.action}
                  </span>
                  <span className="text-fg-subtle">{formatDate(entry.createdAt)}</span>
                </div>
                <p className="font-mono text-fg">
                  <span className="text-fg-subtle">{entry.targetType}:</span> {entry.targetId}
                </p>
                <p className="font-mono text-[11px] text-fg-muted">
                  Actor: {entry.actorUserId || entry.adminUid}
                  {entry.actorRole ? ` (${entry.actorRole})` : ""}
                  {entry.scope ? ` · Scope: ${entry.scope}` : ""}
                </p>
                {entry.reason && <p className="text-fg-muted">{entry.reason}</p>}
              </article>
            ))}
          </div>

          {/* Pagination */}
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-surface px-4 py-2.5 text-xs text-fg-muted">
            <span>
              Page <strong className="text-fg">{page}</strong> of <strong className="text-fg">{totalPages}</strong> ({total} total events)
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
    </AdminShell>
  );
}
