"use client";

import {
  AlertTriangle,
  Clock,
  RefreshCw,
  Search,
  ShieldCheck,
  UserPlus,
  X,
} from "lucide-react";
import { useCallback, useEffect, useState, type FormEvent } from "react";
import { AdminShell } from "@/components/AdminShell";
import EqualizerLoader from "@/components/EqualizerLoader";
import { useToast } from "@/components/ToastProvider";
import {
  fetchAdminRoles,
  grantAdminRole,
  revokeAdminRole,
  searchRoleCandidates,
} from "@/lib/api";
import { reauthenticateCurrentUser, requiresPasswordForReauth } from "@/lib/firebase";
import {
  MAKAUT_2026_FALLBACK,
  SECTIONS,
  type AdminRoleCandidate,
  type AdminRoleEntry,
} from "@/lib/subjects";
import { cn, formatDate } from "@/lib/utils";

function defaultCrExpiryInput(): string {
  const d = new Date(Date.now() + 90 * 24 * 60 * 60 * 1000);
  return d.toISOString().slice(0, 10);
}

export default function AdminRolesPage() {
  const { showToast } = useToast();

  const [roles, setRoles] = useState<AdminRoleEntry[]>([]);
  const [includeInactive, setIncludeInactive] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  // Candidate search & grant form
  const [searchInput, setSearchInput] = useState("");
  const [candidates, setCandidates] = useState<AdminRoleCandidate[]>([]);
  const [searching, setSearching] = useState(false);
  const [selectedCandidate, setSelectedCandidate] = useState<AdminRoleCandidate | null>(null);
  const [grantRole, setGrantRole] = useState<"cr" | "faculty">("cr");
  const [scopeType, setScopeType] = useState<"section" | "subject" | "global">("section");
  const [scopeValue, setScopeValue] = useState<string>(SECTIONS[0]);
  const [expiresDate, setExpiresDate] = useState<string>(defaultCrExpiryInput());
  const [grantReason, setGrantReason] = useState("");
  const [grantSubmitting, setGrantSubmitting] = useState(false);
  const [grantError, setGrantError] = useState("");
  const [needsReauth, setNeedsReauth] = useState(false);
  const [reauthPassword, setReauthPassword] = useState("");

  // Revoke dialog
  const [revokeTarget, setRevokeTarget] = useState<AdminRoleEntry | null>(null);
  const [revokeReason, setRevokeReason] = useState("");
  const [revokeSubmitting, setRevokeSubmitting] = useState(false);
  const [revokeError, setRevokeError] = useState("");

  const loadRoles = useCallback(async () => {
    setLoading(true);
    setError("");
    const res = await fetchAdminRoles(includeInactive);
    if (!res.ok) {
      setError(res.error);
      setLoading(false);
      return;
    }
    setRoles(res.items || []);
    setLoading(false);
  }, [includeInactive]);

  useEffect(() => {
    void loadRoles();
  }, [loadRoles]);

  useEffect(() => {
    const timer = window.setTimeout(async () => {
      setSearching(true);
      const res = await searchRoleCandidates(searchInput);
      setSearching(false);
      if (res.ok) {
        setCandidates(res.items || []);
      }
    }, 250);
    return () => window.clearTimeout(timer);
  }, [searchInput]);

  useEffect(() => {
    if (grantRole === "cr") {
      setScopeType("section");
      if (!SECTIONS.includes(scopeValue as (typeof SECTIONS)[number])) {
        setScopeValue(selectedCandidate?.section || SECTIONS[0]);
      }
      if (!expiresDate) setExpiresDate(defaultCrExpiryInput());
    }
  }, [grantRole, scopeValue, selectedCandidate, expiresDate]);

  const handleScopeTypeChange = (nextType: "section" | "subject" | "global") => {
    setScopeType(nextType);
    if (nextType === "global") {
      setScopeValue("*");
    } else if (nextType === "section") {
      setScopeValue(selectedCandidate?.section || SECTIONS[0]);
    } else {
      setScopeValue(MAKAUT_2026_FALLBACK[0].id);
    }
  };

  const handleReauth = async () => {
    try {
      await reauthenticateCurrentUser(requiresPasswordForReauth() ? reauthPassword : undefined);
      setNeedsReauth(false);
      setReauthPassword("");
      setGrantError("");
      setRevokeError("");
      showToast("Session refreshed. Submit your role change again.", "success");
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Re-authentication failed.";
      setGrantError(msg);
      setRevokeError(msg);
    }
  };

  const handleGrantSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!selectedCandidate || grantSubmitting) return;
    if (grantRole === "cr" && !expiresDate) {
      setGrantError("CR roles require an expiration date.");
      return;
    }

    setGrantError("");
    setGrantSubmitting(true);
    const expiresAtIso = expiresDate ? `${expiresDate}T23:59:59Z` : "";
    const res = await grantAdminRole({
      userId: selectedCandidate.id,
      role: grantRole,
      scopeType,
      scopeValue,
      expiresAt: expiresAtIso,
      reason: grantReason.trim(),
    });
    setGrantSubmitting(false);

    if (!res.ok) {
      if (res.status === 403 && /30 minutes|recent|fresh/i.test(res.error)) {
        setNeedsReauth(true);
      }
      setGrantError(res.error);
      return;
    }

    showToast(`Granted ${grantRole.toUpperCase()} role to ${selectedCandidate.fullName}.`, "success");
    setSelectedCandidate(null);
    setGrantReason("");
    await loadRoles();
  };

  const handleRevokeSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!revokeTarget || revokeSubmitting) return;
    setRevokeError("");
    setRevokeSubmitting(true);
    const res = await revokeAdminRole({
      userId: revokeTarget.userId,
      reason: revokeReason.trim() || "Revoked from super admin role manager",
    });
    setRevokeSubmitting(false);

    if (!res.ok) {
      if (res.status === 403 && /30 minutes|recent|fresh/i.test(res.error)) {
        setNeedsReauth(true);
      }
      setRevokeError(res.error);
      return;
    }

    showToast(`Revoked ${revokeTarget.role.toUpperCase()} role for ${revokeTarget.fullName || revokeTarget.userId}.`, "success");
    setRevokeTarget(null);
    setRevokeReason("");
    await loadRoles();
  };

  const activeFacultyCount = roles.filter((r) => !r.revokedAt && r.role === "faculty").length;
  const activeCrCount = roles.filter((r) => !r.revokedAt && r.role === "cr").length;
  const expiringSoonCount = roles.filter((r) => r.expiringSoon).length;

  return (
    <AdminShell
      title="Role Management"
      subtitle="Grant or revoke scoped CR and Faculty roles, inspect upcoming expiries, and search users by name (super admin only)."
    >
      {/* Summary */}
      <section className="grid gap-3 sm:grid-cols-3">
        <div className="rounded-xl border border-border bg-surface p-4">
          <p className="text-xs font-semibold text-fg-muted">Active Faculty</p>
          <p className="mt-1 font-display text-2xl font-bold text-primary">{activeFacultyCount}</p>
        </div>
        <div className="rounded-xl border border-border bg-surface p-4">
          <p className="text-xs font-semibold text-fg-muted">Active CRs</p>
          <p className="mt-1 font-display text-2xl font-bold text-teal">{activeCrCount}</p>
        </div>
        <div className="rounded-xl border border-border bg-surface p-4">
          <p className="text-xs font-semibold text-fg-muted">Expiring Within 7 Days</p>
          <p className="mt-1 font-display text-2xl font-bold text-warning">{expiringSoonCount}</p>
        </div>
      </section>

      {needsReauth && (
        <div className="rounded-2xl border border-warning/40 bg-warning-soft/45 p-4 space-y-2.5 text-xs">
          <p className="font-bold text-fg">
            Recent sign-in (within 30 minutes) is required to grant or revoke roles.
          </p>
          <div className="flex flex-wrap items-center gap-2">
            {requiresPasswordForReauth() && (
              <input
                type="password"
                value={reauthPassword}
                onChange={(e) => setReauthPassword(e.target.value)}
                placeholder="Current password"
                className="min-h-10 rounded-lg border border-border bg-surface px-3 py-1.5 text-sm text-fg"
              />
            )}
            <button
              type="button"
              onClick={() => void handleReauth()}
              className="min-h-10 rounded-lg bg-primary px-4 py-2 font-bold text-on-primary"
            >
              Re-authenticate Now
            </button>
          </div>
        </div>
      )}

      {/* Grant Role Card */}
      <section className="rounded-2xl border border-border bg-surface p-5 space-y-4">
        <div className="flex items-center gap-2">
          <UserPlus className="size-4 text-primary" aria-hidden="true" />
          <h2 className="font-display text-base font-bold text-fg">Grant Scoped Role</h2>
        </div>

        <div className="space-y-2">
          <label htmlFor="role-candidate-search" className="block text-xs font-bold text-fg">
            1. Find User by Name (emails shown to super admin only)
          </label>
          <div className="relative">
            <Search
              className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-fg-subtle"
              aria-hidden="true"
            />
            <input
              id="role-candidate-search"
              type="search"
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
              placeholder="Search display name…"
              className="min-h-10 w-full rounded-xl border border-border bg-bg pl-9 pr-3 py-2 text-sm text-fg focus:border-primary focus:outline-none"
            />
          </div>

          {searching ? (
            <p className="text-xs text-fg-muted">Searching users…</p>
          ) : candidates.length > 0 ? (
            <div className="grid max-h-56 gap-1.5 overflow-y-auto rounded-xl border border-border bg-bg p-2">
              {candidates.map((cand) => {
                const isSelected = selectedCandidate?.id === cand.id;
                const blocked = cand.isEnvSuperAdmin || cand.suspended;
                return (
                  <button
                    key={cand.id}
                    type="button"
                    disabled={blocked}
                    onClick={() => {
                      setSelectedCandidate(cand);
                      if (grantRole === "cr" && cand.section) setScopeValue(cand.section);
                    }}
                    className={cn(
                      "flex flex-wrap items-center justify-between gap-2 rounded-lg border px-3 py-2 text-left text-xs transition-colors",
                      isSelected
                        ? "border-primary bg-primary-soft/60"
                        : "border-transparent hover:bg-sunken disabled:opacity-45",
                    )}
                  >
                    <div className="min-w-0">
                      <p className="font-semibold text-fg">{cand.fullName || "Unnamed User"}</p>
                      <p className="font-mono text-[11px] text-fg-muted">
                        {cand.email} · {cand.studentId || "No ID"} · {cand.section || "—"}
                      </p>
                    </div>
                    <span className="rounded-full border border-border bg-surface px-2 py-0.5 text-[11px] font-bold uppercase text-fg-muted">
                      {cand.isEnvSuperAdmin ? "Env Super Admin" : cand.suspended ? "Suspended" : cand.role}
                    </span>
                  </button>
                );
              })}
            </div>
          ) : (
            <p className="text-xs text-fg-muted">No users matched.</p>
          )}
        </div>

        {selectedCandidate && (
          <form onSubmit={handleGrantSubmit} className="space-y-3 rounded-xl border border-primary/25 bg-bg p-4 text-xs">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="font-bold text-fg">
                Selected: {selectedCandidate.fullName}{" "}
                <span className="font-mono font-normal text-fg-muted">({selectedCandidate.email})</span>
              </p>
              <button
                type="button"
                onClick={() => setSelectedCandidate(null)}
                className="text-fg-muted hover:text-fg"
              >
                Clear
              </button>
            </div>

            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <div>
                <label htmlFor="grant-role" className="mb-1 block font-bold text-fg">
                  Role
                </label>
                <select
                  id="grant-role"
                  value={grantRole}
                  onChange={(e) => setGrantRole(e.target.value as "cr" | "faculty")}
                  className="min-h-10 w-full rounded-lg border border-border bg-surface px-3 py-2 text-sm text-fg"
                >
                  <option value="cr">CR (Section Moderator)</option>
                  <option value="faculty">Faculty</option>
                </select>
              </div>

              <div>
                <label htmlFor="grant-scope-type" className="mb-1 block font-bold text-fg">
                  Scope Type
                </label>
                <select
                  id="grant-scope-type"
                  value={scopeType}
                  disabled={grantRole === "cr"}
                  onChange={(e) => handleScopeTypeChange(e.target.value as "section" | "subject" | "global")}
                  className="min-h-10 w-full rounded-lg border border-border bg-surface px-3 py-2 text-sm text-fg disabled:opacity-60"
                >
                  <option value="section">Section</option>
                  {grantRole === "faculty" && <option value="subject">Subject</option>}
                  {grantRole === "faculty" && <option value="global">Global (*)</option>}
                </select>
              </div>

              <div>
                <label htmlFor="grant-scope-value" className="mb-1 block font-bold text-fg">
                  Scope Target
                </label>
                {scopeType === "global" ? (
                  <input
                    id="grant-scope-value"
                    type="text"
                    readOnly
                    value="*"
                    className="min-h-10 w-full rounded-lg border border-border bg-sunken px-3 py-2 font-mono text-sm text-fg-muted"
                  />
                ) : scopeType === "section" ? (
                  <select
                    id="grant-scope-value"
                    value={scopeValue}
                    onChange={(e) => setScopeValue(e.target.value)}
                    className="min-h-10 w-full rounded-lg border border-border bg-surface px-3 py-2 text-sm text-fg"
                  >
                    {SECTIONS.map((sec) => (
                      <option key={sec} value={sec}>
                        {sec}
                      </option>
                    ))}
                  </select>
                ) : (
                  <select
                    id="grant-scope-value"
                    value={scopeValue}
                    onChange={(e) => setScopeValue(e.target.value)}
                    className="min-h-10 w-full rounded-lg border border-border bg-surface px-3 py-2 text-sm text-fg"
                  >
                    {MAKAUT_2026_FALLBACK.map((sub) => (
                      <option key={sub.id} value={sub.id}>
                        {sub.code} — {sub.shortName}
                      </option>
                    ))}
                  </select>
                )}
              </div>

              <div>
                <label htmlFor="grant-expires" className="mb-1 block font-bold text-fg">
                  Expires On {grantRole === "cr" ? <span className="text-danger">*</span> : "(Optional)"}
                </label>
                <input
                  id="grant-expires"
                  type="date"
                  required={grantRole === "cr"}
                  value={expiresDate}
                  onChange={(e) => setExpiresDate(e.target.value)}
                  className="min-h-10 w-full rounded-lg border border-border bg-surface px-3 py-2 text-sm text-fg"
                />
              </div>
            </div>

            <div>
              <label htmlFor="grant-reason" className="mb-1 block font-bold text-fg">
                Audit Note (Optional)
              </label>
              <input
                id="grant-reason"
                type="text"
                value={grantReason}
                onChange={(e) => setGrantReason(e.target.value)}
                placeholder="e.g., Spring semester CR appointment"
                className="min-h-10 w-full rounded-lg border border-border bg-surface px-3 py-2 text-sm text-fg"
              />
            </div>

            {grantError && (
              <div role="alert" className="rounded-lg border border-danger/35 bg-danger-soft/50 p-2.5 text-danger">
                {grantError}
              </div>
            )}

            <div className="flex justify-end">
              <button
                type="submit"
                disabled={grantSubmitting}
                className="inline-flex min-h-10 items-center gap-1.5 rounded-xl bg-primary px-4 py-2 font-bold text-on-primary hover:opacity-90 disabled:opacity-50"
              >
                {grantSubmitting ? (
                  <EqualizerLoader size="sm" label="Granting…" />
                ) : (
                  <>
                    <ShieldCheck className="size-4" aria-hidden="true" />
                    Grant Role
                  </>
                )}
              </button>
            </div>
          </form>
        )}
      </section>

      {/* Current Role Holders & Upcoming Expiries */}
      <section className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="font-display text-base font-bold text-fg">Role Holders & Upcoming Expiries</h2>
          <div className="flex flex-wrap items-center gap-3 text-xs">
            <label className="flex cursor-pointer items-center gap-2 text-fg-muted">
              <input
                type="checkbox"
                checked={includeInactive}
                onChange={(e) => setIncludeInactive(e.target.checked)}
                className="size-4 accent-primary"
              />
              Show revoked & expired history
            </label>
            <button
              type="button"
              onClick={() => void loadRoles()}
              disabled={loading}
              className="inline-flex min-h-9 items-center gap-1.5 rounded-lg border border-border bg-surface px-3 py-1.5 font-semibold text-fg hover:bg-sunken"
            >
              <RefreshCw className={cn("size-3.5", loading && "animate-spin")} aria-hidden="true" />
              Refresh
            </button>
          </div>
        </div>

        {error && (
          <div role="alert" className="rounded-xl border border-danger/35 bg-danger-soft px-4 py-3 text-xs text-danger">
            {error}
          </div>
        )}

        {loading ? (
          <div className="py-10">
            <EqualizerLoader size="md" label="Loading role assignments…" />
          </div>
        ) : roles.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-border-strong bg-surface p-8 text-center text-xs text-fg-muted">
            No role assignments found.
          </div>
        ) : (
          <>
            <div className="hidden overflow-x-auto rounded-2xl border border-border bg-surface lg:block">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-border bg-sunken/70 text-[11px] font-bold uppercase tracking-wider text-fg-muted">
                  <tr>
                    <th className="px-4 py-3">User & Email</th>
                    <th className="px-4 py-3">Role</th>
                    <th className="px-4 py-3">Scope</th>
                    <th className="px-4 py-3">Expires</th>
                    <th className="px-4 py-3">Status</th>
                    <th className="px-4 py-3 text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {roles.map((r) => {
                    const isRevoked = Boolean(r.revokedAt);
                    return (
                      <tr key={r.id} className="hover:bg-sunken/35">
                        <td className="px-4 py-3">
                          <div className="font-semibold text-fg">{r.fullName || r.userId}</div>
                          <div className="font-mono text-[11px] text-fg-muted">
                            {r.email || "—"} {r.studentId ? `· ${r.studentId}` : ""}
                          </div>
                        </td>
                        <td className="px-4 py-3">
                          <span className="rounded-full bg-primary-soft px-2 py-0.5 font-bold uppercase text-primary">
                            {r.role}
                          </span>
                        </td>
                        <td className="px-4 py-3 font-mono text-fg-muted">
                          {r.scopeType}: {r.scopeValue || "*"}
                        </td>
                        <td className="px-4 py-3 text-fg-muted">
                          {r.expiresAt ? (
                            <span className="inline-flex items-center gap-1">
                              {r.expiringSoon && <Clock className="size-3.5 text-warning" aria-hidden="true" />}
                              {formatDate(r.expiresAt)}
                            </span>
                          ) : (
                            "No expiry"
                          )}
                        </td>
                        <td className="px-4 py-3">
                          {isRevoked ? (
                            <span className="rounded-full bg-sunken px-2 py-0.5 font-bold text-fg-subtle">
                              Revoked
                            </span>
                          ) : r.expiringSoon ? (
                            <span className="rounded-full bg-warning-soft px-2 py-0.5 font-bold text-warning">
                              Expiring soon
                            </span>
                          ) : (
                            <span className="rounded-full bg-success-soft px-2 py-0.5 font-bold text-success">
                              Active
                            </span>
                          )}
                        </td>
                        <td className="px-4 py-3 text-right">
                          {!isRevoked && (
                            <button
                              type="button"
                              onClick={() => {
                                setRevokeTarget(r);
                                setRevokeReason("");
                                setRevokeError("");
                              }}
                              className="min-h-8 rounded-lg border border-danger/35 bg-danger-soft px-3 py-1 font-bold text-danger"
                            >
                              Revoke
                            </button>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            <div className="space-y-2.5 lg:hidden">
              {roles.map((r) => {
                const isRevoked = Boolean(r.revokedAt);
                return (
                  <div key={r.id} className="rounded-xl border border-border bg-surface p-4 text-xs space-y-2">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <p className="font-semibold text-fg">{r.fullName || r.userId}</p>
                        <p className="font-mono text-[11px] text-fg-muted">{r.email || "—"}</p>
                      </div>
                      <span className="rounded-full bg-primary-soft px-2 py-0.5 font-bold uppercase text-primary">
                        {r.role}
                      </span>
                    </div>
                    <p className="font-mono text-fg-muted">
                      Scope: {r.scopeType} ({r.scopeValue || "*"})
                    </p>
                    <div className="flex items-center justify-between pt-1">
                      <span className="text-fg-muted">
                        {r.expiresAt ? `Expires ${formatDate(r.expiresAt)}` : "No expiry"}
                      </span>
                      {!isRevoked && (
                        <button
                          type="button"
                          onClick={() => {
                            setRevokeTarget(r);
                            setRevokeReason("");
                            setRevokeError("");
                          }}
                          className="min-h-9 rounded-lg border border-danger/35 bg-danger-soft px-3 py-1 font-bold text-danger"
                        >
                          Revoke
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </>
        )}
      </section>

      {revokeTarget && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="revoke-role-title"
          onClick={() => !revokeSubmitting && setRevokeTarget(null)}
          className="fixed inset-0 z-50 flex items-center justify-center bg-backdrop p-4 backdrop-blur-[2px]"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md rounded-2xl border border-border-strong bg-raised p-6 shadow-xl"
          >
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-2">
                <AlertTriangle className="size-5 text-danger" aria-hidden="true" />
                <h2 id="revoke-role-title" className="font-display text-base font-bold text-fg">
                  Revoke {revokeTarget.role.toUpperCase()} Role
                </h2>
              </div>
              <button
                type="button"
                disabled={revokeSubmitting}
                onClick={() => setRevokeTarget(null)}
                aria-label="Close revoke dialog"
                className="grid size-8 place-items-center rounded-lg text-fg-muted hover:bg-sunken"
              >
                <X className="size-4" aria-hidden="true" />
              </button>
            </div>
            <p className="mt-2 text-xs text-fg-muted">
              Immediately revokes elevated access for <strong>{revokeTarget.fullName || revokeTarget.userId}</strong>{" "}
              and clears cached permissions.
            </p>
            <form onSubmit={handleRevokeSubmit} className="mt-4 space-y-3 text-xs">
              <input
                type="text"
                value={revokeReason}
                onChange={(e) => setRevokeReason(e.target.value)}
                placeholder="Reason (optional)"
                className="min-h-10 w-full rounded-xl border border-border bg-surface px-3 py-2 text-sm text-fg"
              />
              {revokeError && (
                <div role="alert" className="rounded-lg border border-danger/35 bg-danger-soft/50 p-2 text-danger">
                  {revokeError}
                </div>
              )}
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  disabled={revokeSubmitting}
                  onClick={() => setRevokeTarget(null)}
                  className="min-h-10 rounded-xl border border-border px-4 py-2 font-semibold text-fg"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={revokeSubmitting}
                  className="inline-flex min-h-10 items-center rounded-xl bg-danger px-4 py-2 font-bold text-white disabled:opacity-50"
                >
                  {revokeSubmitting ? <EqualizerLoader size="sm" label="Revoking…" /> : "Confirm Revoke"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </AdminShell>
  );
}
