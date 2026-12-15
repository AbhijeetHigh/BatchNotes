"use client";

import {
  BarChart3,
  BookOpen,
  FileText,
  Flag,
  HardDrive,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  Users,
} from "lucide-react";
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { AdminShell } from "@/components/AdminShell";
import EqualizerLoader from "@/components/EqualizerLoader";
import { fetchAdminStats } from "@/lib/api";
import type { AdminStats } from "@/lib/subjects";
import { cn, formatDate } from "@/lib/utils";

const CORE_SECTIONS = new Set(["CSE 1", "CSE 2", "CSE 3", "CSE 4", "CSE 5"]);

function AdminStatsSkeleton() {
  return (
    <div className="space-y-6" aria-label="Loading admin analytics">
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {Array.from({ length: 4 }, (_, i) => (
          <div
            key={i}
            className="h-28 animate-pulse rounded-2xl border border-border bg-surface p-4"
          >
            <div className="h-3 w-24 rounded bg-sunken" />
            <div className="mt-4 h-7 w-16 rounded bg-sunken" />
            <div className="mt-3 h-3 w-32 rounded bg-sunken" />
          </div>
        ))}
      </div>
      <div className="h-64 animate-pulse rounded-2xl border border-border bg-surface p-5">
        <div className="h-4 w-48 rounded bg-sunken" />
        <div className="mt-6 h-40 rounded-xl bg-sunken/70" />
      </div>
      <div className="grid gap-5 lg:grid-cols-2">
        <div className="h-72 animate-pulse rounded-2xl border border-border bg-surface p-5" />
        <div className="h-72 animate-pulse rounded-2xl border border-border bg-surface p-5" />
      </div>
    </div>
  );
}

export default function AdminOverviewPage() {
  const [stats, setStats] = useState<AdminStats | null>(null);
  const [meta, setMeta] = useState<{
    cached: boolean;
    generatedAt: string;
    cacheTtlSeconds: number;
  } | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [hoveredDay, setHoveredDay] = useState<{ date: string; count: number } | null>(null);

  const loadStats = useCallback(async () => {
    setLoading(true);
    setError("");
    const res = await fetchAdminStats();
    if (!res.ok) {
      setError(res.error);
      setLoading(false);
      return;
    }
    setStats(res.stats);
    setMeta({
      cached: res.cached,
      generatedAt: res.generatedAt,
      cacheTtlSeconds: res.cacheTtlSeconds,
    });
    setLoading(false);
  }, []);

  useEffect(() => {
    loadStats();
  }, [loadStats]);

  const maxDailyCount = stats
    ? Math.max(1, ...stats.uploadsPerDay.map((d) => d.count))
    : 1;
  const total30dUploads = stats
    ? stats.uploadsPerDay.reduce((sum, d) => sum + d.count, 0)
    : 0;

  const subjectRows = stats ? [...stats.uploadsPerSubject].sort((a, b) => b.count - a.count) : [];
  const maxSubjectCount = Math.max(1, ...subjectRows.map((s) => s.count));

  const sectionRows = stats
    ? stats.uploadsPerSection.filter((s) => CORE_SECTIONS.has(s.section) || s.count > 0)
    : [];
  const maxSectionCount = Math.max(1, ...sectionRows.map((s) => s.count));

  const outcomeTotal = stats
    ? stats.aiOutcomes.verified +
      stats.aiOutcomes.correctionSuggested +
      stats.aiOutcomes.needsReview +
      stats.aiOutcomes.pending
    : 0;
  const modeTotal = stats
    ? stats.aiModes.liveAi + stats.aiModes.heuristic + stats.aiModes.unreviewed
    : 0;

  return (
    <AdminShell
      title="Admin Analytics & Overview"
      subtitle="Platform usage, 30-day upload velocity, AI verification coverage, and storage footprint."
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2 text-xs text-fg-muted">
          <span className="inline-flex items-center gap-1.5 rounded-full border border-border bg-surface px-3 py-1 font-medium">
            <ShieldCheck className="size-3.5 text-primary" aria-hidden="true" />
            {meta
              ? meta.cached
                ? `Cached snapshot (${meta.cacheTtlSeconds}s TTL)`
                : "Freshly computed"
              : "Connecting…"}
          </span>
          {meta?.generatedAt && (
            <span className="text-fg-subtle">
              Updated {formatDate(meta.generatedAt)}
            </span>
          )}
        </div>

        <button
          type="button"
          onClick={loadStats}
          disabled={loading}
          className="inline-flex min-h-10 min-w-32 items-center justify-center gap-1.5 rounded-lg border border-border bg-surface px-3.5 py-1.5 text-xs font-semibold text-fg hover:bg-sunken disabled:opacity-50"
        >
          {loading ? (
            <EqualizerLoader size="sm" label="Refreshing" />
          ) : (
            <>
              <RefreshCw className="size-3.5" aria-hidden="true" />
              <span>Refresh Stats</span>
            </>
          )}
        </button>
      </div>

      {loading && !stats ? (
        <div className="space-y-4">
          <div className="rounded-xl border border-border bg-surface px-4 py-3">
            <EqualizerLoader
              size="sm"
              label="Loading platform analytics…"
              slowHint="The server is waking up. This can take up to a minute."
            />
          </div>
          <AdminStatsSkeleton />
        </div>
      ) : error && !stats ? (
        <div
          role="alert"
          className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-danger/30 bg-danger-soft p-5 text-sm text-danger"
        >
          <div>
            <p className="font-bold">Could not load platform analytics</p>
            <p className="mt-0.5 text-xs opacity-90">{error}</p>
          </div>
          <button
            type="button"
            onClick={loadStats}
            className="min-h-10 rounded-lg border border-danger/30 bg-surface px-4 py-1.5 text-xs font-bold text-danger hover:bg-danger/10"
          >
            Retry
          </button>
        </div>
      ) : stats ? (
        <div className="space-y-6">
          {/* Top KPI Summary Cards */}
          <section aria-label="Platform totals" className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <article className="rounded-2xl border border-border bg-surface p-4 shadow-xs">
              <div className="flex items-center justify-between gap-2 text-fg-subtle">
                <span className="text-[11px] font-bold uppercase tracking-wider">Registered Users</span>
                <Users className="size-4 text-primary" aria-hidden="true" />
              </div>
              <p className="mt-2 font-display text-3xl font-bold tabular-nums text-fg">
                {stats.totals.users}
              </p>
              <p className="mt-1 text-xs text-fg-muted">
                {stats.totals.students} students · {stats.totals.teachers} faculty
              </p>
            </article>

            <article className="rounded-2xl border border-border bg-surface p-4 shadow-xs">
              <div className="flex items-center justify-between gap-2 text-fg-subtle">
                <span className="text-[11px] font-bold uppercase tracking-wider">Uploaded Notes</span>
                <FileText className="size-4 text-accent" aria-hidden="true" />
              </div>
              <p className="mt-2 font-display text-3xl font-bold tabular-nums text-fg">
                {stats.totals.notes}
              </p>
              <p className="mt-1 text-xs text-fg-muted">
                {stats.totals.visibleNotes} visible · {stats.totals.hiddenNotes} hidden · {stats.totals.removedNotes} removed
              </p>
            </article>

            <article className="rounded-2xl border border-border bg-surface p-4 shadow-xs">
              <div className="flex items-center justify-between gap-2 text-fg-subtle">
                <span className="text-[11px] font-bold uppercase tracking-wider">PDF Storage</span>
                <HardDrive className="size-4 text-teal" aria-hidden="true" />
              </div>
              <p className="mt-2 font-display text-3xl font-bold tabular-nums text-fg">
                {stats.totals.storageMb.toFixed(2)} <span className="text-base font-semibold text-fg-muted">MB</span>
              </p>
              <p className="mt-1 text-xs text-fg-muted">
                Across stored PDF uploads
              </p>
            </article>

            <Link
              href="/admin/moderation"
              className="group rounded-2xl border border-border bg-surface p-4 shadow-xs transition-colors hover:border-warning/40 hover:bg-warning-soft/20"
            >
              <div className="flex items-center justify-between gap-2 text-fg-subtle">
                <span className="text-[11px] font-bold uppercase tracking-wider">Open Reports</span>
                <Flag className="size-4 text-warning" aria-hidden="true" />
              </div>
              <p className="mt-2 font-display text-3xl font-bold tabular-nums text-warning">
                {stats.totals.openReports}
              </p>
              <p className="mt-1 text-xs font-medium text-primary group-hover:underline">
                Review moderation queue →
              </p>
            </Link>
          </section>

          {/* 30-Day Uploads Bar Chart (Pure SVG, zero dependencies) */}
          <section className="rounded-2xl border border-border bg-surface p-5 shadow-xs">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="flex items-center gap-2 font-display text-base font-bold text-fg">
                  <BarChart3 className="size-4 text-primary" aria-hidden="true" />
                  <span>Uploads Per Day (Last 30 Days)</span>
                </h2>
                <p className="mt-0.5 text-xs text-fg-muted">
                  {total30dUploads} total uploads in the past 30 days (UTC). Hover or focus a bar to inspect a day.
                </p>
              </div>
              <div className="rounded-lg border border-border bg-sunken px-3 py-1.5 text-xs tabular-nums text-fg-muted">
                {hoveredDay ? (
                  <>
                    <span className="font-mono font-bold text-fg">{hoveredDay.date}</span>:{" "}
                    <strong className="text-primary">{hoveredDay.count}</strong> upload{hoveredDay.count === 1 ? "" : "s"}
                  </>
                ) : (
                  <span>Peak: {stats.totals.notes === 0 ? 0 : maxDailyCount} uploads / day</span>
                )}
              </div>
            </div>

            {stats.totals.notes === 0 ? (
              <div className="mt-5 rounded-xl border border-dashed border-border bg-sunken/50 py-10 text-center text-xs text-fg-muted">
                No PDF notes have been uploaded yet. Daily upload bars will populate as students contribute notes.
              </div>
            ) : (
              <div className="mt-4">
                <svg
                  viewBox="0 0 600 140"
                  role="img"
                  aria-label="Bar chart of note uploads per day over the last 30 days"
                  className="h-44 w-full overflow-visible"
                >
                  {/* Baseline & Midline guides */}
                  <line x1="0" y1="20" x2="600" y2="20" className="stroke-border" strokeDasharray="3 3" strokeWidth="1" />
                  <line x1="0" y1="70" x2="600" y2="70" className="stroke-border" strokeDasharray="3 3" strokeWidth="1" />
                  <line x1="0" y1="120" x2="600" y2="120" className="stroke-border-strong" strokeWidth="1" />

                  {stats.uploadsPerDay.map((bucket, idx) => {
                    const slotW = 600 / Math.max(1, stats.uploadsPerDay.length);
                    const barW = Math.max(8, slotW - 5);
                    const x = idx * slotW + 2.5;
                    const barH = bucket.count === 0 ? 3 : Math.max(8, Math.round((bucket.count / maxDailyCount) * 100));
                    const y = 120 - barH;
                    const active = hoveredDay?.date === bucket.date;

                    return (
                      <g
                        key={bucket.date}
                        tabIndex={0}
                        aria-label={`${bucket.date}: ${bucket.count} uploads`}
                        onMouseEnter={() => setHoveredDay(bucket)}
                        onMouseLeave={() => setHoveredDay(null)}
                        onFocus={() => setHoveredDay(bucket)}
                        onBlur={() => setHoveredDay(null)}
                        className="cursor-pointer focus:outline-none"
                      >
                        <rect
                          x={x}
                          y={y}
                          width={barW}
                          height={barH}
                          rx={3}
                          className={cn(
                            "transition-opacity",
                            bucket.count === 0
                              ? "fill-sunken"
                              : active
                                ? "fill-accent"
                                : "fill-primary opacity-85 hover:opacity-100",
                          )}
                        >
                          <title>{`${bucket.date}: ${bucket.count} upload${bucket.count === 1 ? "" : "s"}`}</title>
                        </rect>
                      </g>
                    );
                  })}
                </svg>
                <div className="mt-1 flex justify-between font-mono text-[11px] text-fg-subtle">
                  <span>{stats.uploadsPerDay[0]?.date}</span>
                  <span>{stats.uploadsPerDay[Math.floor(stats.uploadsPerDay.length / 2)]?.date}</span>
                  <span>{stats.uploadsPerDay[stats.uploadsPerDay.length - 1]?.date}</span>
                </div>
              </div>
            )}
          </section>

          {/* AI Verification Outcomes & Mode Split */}
          <section className="grid gap-5 lg:grid-cols-2">
            <article className="rounded-2xl border border-border bg-surface p-5 shadow-xs space-y-4">
              <div>
                <h2 className="flex items-center gap-2 font-display text-base font-bold text-fg">
                  <Sparkles className="size-4 text-indigo" aria-hidden="true" />
                  <span>AI Review Outcomes</span>
                </h2>
                <p className="mt-0.5 text-xs text-fg-muted">
                  Status classification across all {outcomeTotal} stored contributions.
                </p>
              </div>

              {outcomeTotal === 0 ? (
                <p className="rounded-xl border border-dashed border-border bg-sunken/50 py-8 text-center text-xs text-fg-muted">
                  No contributions analyzed yet.
                </p>
              ) : (
                <>
                  <div className="flex h-3 w-full overflow-hidden rounded-full bg-sunken" aria-hidden="true">
                    {[
                      { count: stats.aiOutcomes.verified, cls: "bg-success" },
                      { count: stats.aiOutcomes.correctionSuggested, cls: "bg-warning" },
                      { count: stats.aiOutcomes.needsReview, cls: "bg-danger" },
                      { count: stats.aiOutcomes.pending, cls: "bg-fg-subtle/40" },
                    ].map((seg, i) => (
                      <div
                        key={i}
                        className={seg.cls}
                        style={{ width: `${(seg.count / Math.max(1, outcomeTotal)) * 100}%` }}
                      />
                    ))}
                  </div>
                  <dl className="grid grid-cols-2 gap-3 text-xs">
                    {[
                      { label: "Verified", value: stats.aiOutcomes.verified, dot: "bg-success" },
                      { label: "Correction Suggested", value: stats.aiOutcomes.correctionSuggested, dot: "bg-warning" },
                      { label: "Needs Review", value: stats.aiOutcomes.needsReview, dot: "bg-danger" },
                      { label: "Pending AI Analysis", value: stats.aiOutcomes.pending, dot: "bg-fg-subtle/50" },
                    ].map((row) => (
                      <div key={row.label} className="flex items-center justify-between rounded-xl border border-border bg-bg px-3 py-2.5">
                        <dt className="flex items-center gap-2 text-fg-muted">
                          <span className={cn("size-2.5 rounded-full", row.dot)} aria-hidden="true" />
                          <span>{row.label}</span>
                        </dt>
                        <dd className="font-mono font-bold tabular-nums text-fg">{row.value}</dd>
                      </div>
                    ))}
                  </dl>
                </>
              )}
            </article>

            <article className="rounded-2xl border border-border bg-surface p-5 shadow-xs space-y-4">
              <div>
                <h2 className="flex items-center gap-2 font-display text-base font-bold text-fg">
                  <ShieldCheck className="size-4 text-primary" aria-hidden="true" />
                  <span>Live AI vs Heuristic Fallback</span>
                </h2>
                <p className="mt-0.5 text-xs text-fg-muted">
                  Tracks whether notes received live LLM verification or deterministic server fallback checks.
                </p>
              </div>

              {modeTotal === 0 ? (
                <p className="rounded-xl border border-dashed border-border bg-sunken/50 py-8 text-center text-xs text-fg-muted">
                  No AI verification runs recorded yet.
                </p>
              ) : (
                <>
                  <div className="flex h-3 w-full overflow-hidden rounded-full bg-sunken" aria-hidden="true">
                    {[
                      { count: stats.aiModes.liveAi, cls: "bg-indigo" },
                      { count: stats.aiModes.heuristic, cls: "bg-warning" },
                      { count: stats.aiModes.unreviewed, cls: "bg-fg-subtle/40" },
                    ].map((seg, i) => (
                      <div
                        key={i}
                        className={seg.cls}
                        style={{ width: `${(seg.count / Math.max(1, modeTotal)) * 100}%` }}
                      />
                    ))}
                  </div>
                  <dl className="space-y-2.5 text-xs">
                    {[
                      {
                        label: "Live AI (Gemini / OpenAI)",
                        value: stats.aiModes.liveAi,
                        dot: "bg-indigo",
                      },
                      {
                        label: "Auto-checked (Server Heuristic Fallback)",
                        value: stats.aiModes.heuristic,
                        dot: "bg-warning",
                      },
                      {
                        label: "Not Yet Analyzed",
                        value: stats.aiModes.unreviewed,
                        dot: "bg-fg-subtle/50",
                      },
                    ].map((row) => {
                      const pct = Math.round((row.value / Math.max(1, modeTotal)) * 100);
                      return (
                        <div key={row.label} className="flex items-center justify-between rounded-xl border border-border bg-bg px-3.5 py-2.5">
                          <dt className="flex items-center gap-2 text-fg-muted">
                            <span className={cn("size-2.5 rounded-full", row.dot)} aria-hidden="true" />
                            <span>{row.label}</span>
                          </dt>
                          <dd className="font-mono font-bold tabular-nums text-fg">
                            {row.value} <span className="text-[11px] font-normal text-fg-subtle">({pct}%)</span>
                          </dd>
                        </div>
                      );
                    })}
                  </dl>
                </>
              )}
            </article>
          </section>

          {/* Subject & Section Breakdown */}
          <section className="grid gap-5 lg:grid-cols-2">
            <article className="rounded-2xl border border-border bg-surface p-5 shadow-xs">
              <h2 className="flex items-center gap-2 font-display text-base font-bold text-fg">
                <BookOpen className="size-4 text-primary" aria-hidden="true" />
                <span>Uploads by Course (14 Subjects)</span>
              </h2>
              <p className="mt-0.5 text-xs text-fg-muted">
                Sorted by contribution volume across MAKAUT courses.
              </p>
              <div className="mt-4 space-y-2.5">
                {subjectRows.map((sub) => (
                  <div key={sub.subjectId} className="space-y-1">
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <span className="truncate font-medium text-fg">
                        <span className="mr-1.5 font-mono text-[11px] text-primary">{sub.code}</span>
                        {sub.shortName}
                      </span>
                      <span className="font-mono font-bold tabular-nums text-fg">{sub.count}</span>
                    </div>
                    <div className="h-2 w-full overflow-hidden rounded-full bg-sunken">
                      <div
                        className="h-full rounded-full bg-primary transition-all"
                        style={{
                          width: sub.count === 0 ? "0%" : `${Math.max(4, Math.round((sub.count / maxSubjectCount) * 100))}%`,
                        }}
                      />
                    </div>
                  </div>
                ))}
              </div>
            </article>

            <article className="rounded-2xl border border-border bg-surface p-5 shadow-xs">
              <h2 className="flex items-center gap-2 font-display text-base font-bold text-fg">
                <Users className="size-4 text-teal" aria-hidden="true" />
                <span>Uploads by Section</span>
              </h2>
              <p className="mt-0.5 text-xs text-fg-muted">
                Core CSE 1–5 sections plus any other active section with uploads.
              </p>
              <div className="mt-4 space-y-3">
                {sectionRows.map((sec) => (
                  <div key={sec.section} className="space-y-1">
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <span className="font-mono font-semibold text-fg">{sec.section}</span>
                      <span className="font-mono font-bold tabular-nums text-fg">{sec.count}</span>
                    </div>
                    <div className="h-2.5 w-full overflow-hidden rounded-full bg-sunken">
                      <div
                        className="h-full rounded-full bg-teal transition-all"
                        style={{
                          width: sec.count === 0 ? "0%" : `${Math.max(4, Math.round((sec.count / maxSectionCount) * 100))}%`,
                        }}
                      />
                    </div>
                  </div>
                ))}
              </div>
            </article>
          </section>
        </div>
      ) : null}
    </AdminShell>
  );
}
