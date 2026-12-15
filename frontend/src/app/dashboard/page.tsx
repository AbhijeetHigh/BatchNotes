"use client";

import { ArrowRight, BookOpen, CheckCircle2, FileText, Layers, Upload } from "lucide-react";
import Link from "next/link";
import { useEffect, useState } from "react";
import { AppShell } from "@/components/AppShell";
import { MyModerationNotices } from "@/components/MyModerationNotices";
import { RoleBadge } from "@/components/RoleBadge";
import { TeacherDashboard } from "@/components/TeacherDashboard";
import { useAuth } from "@/components/AuthContext";
import { StatusBadge } from "@/components/StatusBadge";
import { AnimatedHeadline } from "@/components/TypeMotion";
import { CoverageBarList, PageEnter, StatTile } from "@/components/WorkspaceMotion";
import { fetchModuleDocuments, fetchNotes, fetchStats, fetchSubjects, getCachedNotes, getCachedStats } from "@/lib/api";
import { AI_STATUSES, SECTIONS, type ModuleDocument, type NoteContribution, type NoteStats, type Subject } from "@/lib/subjects";
import { categoryToneClasses, cn, formatDate } from "@/lib/utils";

const SECTION_BAR_TONES = ["primary", "teal", "indigo", "accent", "success"] as const;

export default function DashboardPage() {
  const { user } = useAuth();
  const [stats, setStats] = useState<NoteStats | null>(null);
  const [subjects, setSubjects] = useState<Subject[]>([]);
  const [recent, setRecent] = useState<NoteContribution[]>([]);
  const [publishedDocuments, setPublishedDocuments] = useState<ModuleDocument[]>([]);

  useEffect(() => {
    if (!user) return;
    const cachedStats = getCachedStats(user.id);
    if (cachedStats) setStats(cachedStats.stats);
    const cachedNotes = getCachedNotes({ sort: "newest", limit: 12 }, user.id);
    if (cachedNotes) setRecent(cachedNotes.notes.slice(0, 4));

    Promise.all([
      fetchStats({ forceRefresh: Boolean(cachedStats?.needsRefresh), userId: user.id }),
      fetchSubjects(),
      fetchNotes({ sort: "newest", limit: 12 }, { forceRefresh: Boolean(cachedNotes?.needsRefresh), userId: user.id }),
      fetchModuleDocuments(),
    ]).then(([s, subs, notesRes, docsRes]) => {
      if (s) setStats(s);
      setSubjects(subs);
      if (notesRes.ok) setRecent(notesRes.notes.slice(0, 4));
      if (docsRes.ok) setPublishedDocuments(docsRes.documents);
    });
  }, [user]);

  if (user?.role === "faculty" || user?.role === "teacher") {
    return (
      <AppShell title="Faculty Dashboard">
        <TeacherDashboard />
      </AppShell>
    );
  }

  const theorySubjects = subjects.filter((s) => !s.category || s.category === "Theory");

  return (
    <AppShell title="Overview Dashboard">
      <PageEnter className="space-y-7">
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-border pb-5">
          <div>
            <AnimatedHeadline
              as="h1"
              scrollTriggered={false}
              text={`Welcome, ${user?.fullName ?? "Student"}`}
              className="font-display text-3xl font-bold text-fg"
            />
            <p className="mt-1 text-sm text-fg-muted">
              Section{" "}
              <span className="font-semibold text-primary">{user?.section}</span> · Student ID{" "}
              <span className="font-mono font-medium text-fg">{user?.studentId}</span> · MAKAUT
              First-Year Hub
            </p>
          </div>
          <div className="flex flex-wrap gap-2.5">
            <Link
              href="/library"
              className="rounded-lg border border-border bg-surface px-4 py-2 text-sm font-medium text-fg shadow-xs transition-colors hover:bg-sunken"
            >
              Browse Library
            </Link>
            <Link
              href="/contribute"
              className="rounded-lg bg-primary px-4 py-2 text-sm font-bold text-on-primary shadow-xs transition-opacity hover:opacity-90"
            >
              Contribute PDF Notes
            </Link>
          </div>
        </div>

        <section className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <StatTile
            label="Total Notes"
            value={stats?.totalNotes ?? 0}
            meta="Stored on FastAPI backend"
            icon={FileText}
            tone="primary"
          />
          <StatTile
            label="Your Uploads"
            value={stats?.myContributions ?? 0}
            meta={`Contributed as ${user?.section ?? "CSE"}`}
            icon={Upload}
            tone="accent"
          />
          <StatTile
            label="AI Verified"
            value={stats?.verifiedCount ?? 0}
            meta={`${stats?.correctionCount ?? 0} correction(s) suggested`}
            icon={CheckCircle2}
            tone="teal"
          />
          <StatTile
            label="Courses & Sections"
            value={`${stats?.subjectCount ?? subjects.length} / ${stats?.sectionCount ?? 5}`}
            meta="CSE 1 through CSE 5"
            icon={Layers}
            tone="indigo"
          />
        </section>

        <MyModerationNotices />

        <section className="space-y-4">
          <div className="flex flex-wrap items-end justify-between gap-3">
            <div>
              <h2 className="font-display text-xl font-bold text-fg">Published Module Notes</h2>
              <p className="mt-0.5 text-xs text-fg-muted">Faculty-published consolidated PDFs for your subjects.</p>
            </div>
            <Link href="/library" className="text-xs font-bold text-primary hover:underline">Browse all contributions</Link>
          </div>
          {publishedDocuments.length === 0 ? (
            <div className="rounded-xl border border-dashed border-border-strong bg-surface p-5 text-sm text-fg-muted">
              No consolidated module PDFs have been published yet.
            </div>
          ) : (
            <div className="grid gap-3 md:grid-cols-2">
              {publishedDocuments.map((document) => (
                <div key={document.id} className="flex items-center justify-between gap-3 rounded-xl border border-border bg-surface p-4">
                  <div className="min-w-0">
                    <p className="truncate text-sm font-bold text-fg">{document.subjectName} · Module {document.moduleNumber}</p>
                    <p className="mt-1 truncate text-xs text-fg-muted">{document.moduleTitle}</p>
                    <p className="mt-1 text-xs text-fg-subtle">{document.contributionCount} contributions merged</p>
                  </div>
                  <span className="shrink-0 rounded-lg border border-border bg-sunken px-3 py-2 text-xs font-semibold text-fg-muted">View in BatchNotes only</span>
                </div>
              ))}
            </div>
          )}
        </section>

        <MyModerationNotices />

        <section className="space-y-4">
          <div className="flex flex-wrap items-end justify-between gap-3">
            <div>
              <h2 className="font-display text-xl font-bold text-fg">Core Theory Courses (MAKAUT 2026)</h2>
              <p className="mt-0.5 text-xs text-fg-muted">
                Select a theory course or explore all {subjects.length} Theory, Lab, Mandatory, and Sessional subjects.
              </p>
            </div>
            <Link href="/subjects" className="inline-flex items-center gap-1 text-xs font-bold text-primary hover:underline">
              All {subjects.length} Courses <ArrowRight className="size-3.5" aria-hidden="true" />
            </Link>
          </div>
          <div className="grid gap-4 md:grid-cols-2">
            {theorySubjects.map((sub) => {
              const count = stats?.bySubject?.[sub.id] ?? 0;
              const tone = categoryToneClasses(sub.category);
              return (
                <div
                  key={sub.id}
                  className={cn(
                    "flex flex-col justify-between rounded-xl border border-border bg-surface p-5 shadow-xs transition-[border-color,box-shadow] duration-150",
                    tone.cardHover,
                  )}
                >
                  <div>
                    <div className="mb-2.5 flex items-center justify-between gap-2">
                      <span className={cn("rounded-md border px-2 py-0.5 font-mono text-xs font-bold", tone.badge)}>
                        {sub.code}
                      </span>
                      <span
                        className={cn(
                          "rounded-full border px-2.5 py-0.5 font-mono text-xs font-medium tabular-nums",
                          count > 0
                            ? "border-teal/25 bg-teal-soft text-teal"
                            : "border-border bg-sunken text-fg-subtle",
                        )}
                      >
                        {count} note{count === 1 ? "" : "s"}
                      </span>
                    </div>
                    <h3 className="font-display text-lg font-bold text-fg">{sub.name}</h3>
                    <p className="mt-1 text-xs leading-relaxed text-fg-muted">{sub.description}</p>
                  </div>
                  <div className="mt-4 flex items-center justify-between border-t border-border/80 pt-3 text-xs">
                    <span className="inline-flex items-center gap-1.5 text-fg-subtle">
                      <BookOpen className="size-3.5 text-primary/70" aria-hidden="true" />
                      {sub.modules.length} syllabus modules
                    </span>
                    <Link href={`/subjects?subject=${encodeURIComponent(sub.id)}`} className="font-bold text-primary hover:underline">
                      Open Subject
                    </Link>
                  </div>
                </div>
              );
            })}
          </div>
        </section>

        <section className="grid gap-6 lg:grid-cols-2">
          <div className="rounded-xl border border-border bg-surface shadow-xs">
            <div className="flex items-center justify-between border-b border-border px-5 py-4">
              <div>
                <h2 className="font-display text-xl font-bold text-fg">Recent Contributions</h2>
                <p className="text-xs text-fg-muted">Latest verified and pending PDFs across CSE 1–5.</p>
              </div>
              <Link href="/library" className="text-xs font-bold text-primary hover:underline">
                Open Library
              </Link>
            </div>
            {recent.length === 0 ? (
              <div className="m-5 rounded-xl border border-dashed border-border-strong bg-sunken/45 p-8 text-center">
                <p className="font-display text-base font-bold text-fg">No notes uploaded yet</p>
                <p className="mt-1 text-xs text-fg-muted">Upload your first lecture PDF to start the batch archive.</p>
                <Link
                  href="/contribute"
                  className="mt-4 inline-block rounded-lg bg-primary px-4 py-2 text-xs font-bold text-on-primary shadow-xs"
                >
                  Contribute First Note
                </Link>
              </div>
            ) : (
              <div className="divide-y divide-border">
                {recent.map((n) => (
                  <div key={n.id} className="px-5 py-3.5 transition-colors hover:bg-chrome/45">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="truncate text-sm font-bold text-fg">{n.topic}</p>
                        <p className="mt-0.5 text-xs text-fg-muted">
                          <span className="font-mono font-medium text-primary">{n.subjectCode}</span> · Mod{" "}
                          {n.moduleNumber} · {n.contributorSection}
                        </p>
                      </div>
                      <div className="flex shrink-0 flex-wrap items-center gap-1.5">
                        <RoleBadge uploadedAsRole={n.uploadedAsRole} section={n.contributorSection} />
                        <StatusBadge status={n.aiStatus} />
                      </div>
                    </div>
                    <div className="mt-2 flex items-center justify-between text-xs text-fg-subtle">
                      <span>
                        {n.contributorStudentId || n.contributorSection} · {formatDate(n.createdAt)}
                      </span>
                      <Link href="/library" className="font-bold text-primary hover:underline">
                        View Library
                      </Link>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="rounded-xl border border-border bg-surface p-5 shadow-xs">
            <div className="mb-4 flex items-center justify-between">
              <div>
                <h2 className="font-display text-xl font-bold text-fg">Section Coverage</h2>
                <p className="text-xs text-fg-muted">Contributions across CSE 1 through CSE 5.</p>
              </div>
            </div>

            <CoverageBarList
              items={SECTIONS.map((sec, idx) => ({
                label: sec,
                count: stats?.bySection?.[sec] ?? 0,
                tone: SECTION_BAR_TONES[idx % SECTION_BAR_TONES.length],
              }))}
            />

            <div className="mt-5 grid grid-cols-2 gap-2.5 border-t border-border pt-4 text-xs sm:grid-cols-4">
              <Link
                href={`/library?aiStatus=${encodeURIComponent(AI_STATUSES.PENDING)}`}
                className="rounded-lg border border-info/20 bg-info-soft px-3 py-2 text-info transition-opacity hover:opacity-85"
              >
                Pending: <strong className="font-mono tabular-nums">{stats?.pendingCount ?? 0}</strong>
              </Link>
              <Link
                href={`/library?aiStatus=${encodeURIComponent(AI_STATUSES.VERIFIED)}`}
                className="rounded-lg border border-success/20 bg-success-soft px-3 py-2 text-success transition-opacity hover:opacity-85"
              >
                Verified: <strong className="font-mono tabular-nums">{stats?.verifiedCount ?? 0}</strong>
              </Link>
              <Link
                href={`/library?aiStatus=${encodeURIComponent(AI_STATUSES.CORRECTION_SUGGESTED)}`}
                className="rounded-lg border border-warning/20 bg-warning-soft px-3 py-2 text-warning transition-opacity hover:opacity-85"
              >
                Corrections: <strong className="font-mono tabular-nums">{stats?.correctionCount ?? 0}</strong>
              </Link>
              <Link
                href={`/library?aiStatus=${encodeURIComponent(AI_STATUSES.NEEDS_REVIEW)}`}
                className="rounded-lg border border-danger/20 bg-danger-soft px-3 py-2 text-danger transition-opacity hover:opacity-85"
              >
                Review: <strong className="font-mono tabular-nums">{stats?.reviewCount ?? 0}</strong>
              </Link>
            </div>
          </div>
        </section>
      </PageEnter>
    </AppShell>
  );
}
