"use client";

import { ArrowRight, BookOpen, CheckCircle2, FileText, Layers, Upload } from "lucide-react";
import Link from "next/link";
import { useEffect, useState } from "react";
import { AppShell } from "@/components/AppShell";
import { useAuth } from "@/components/AuthContext";
import { StatusBadge } from "@/components/StatusBadge";
import { AnimatedHeadline } from "@/components/TypeMotion";
import { CoverageBarList, PageEnter, StatTile } from "@/components/WorkspaceMotion";
import { fetchNotes, fetchStats, fetchSubjects } from "@/lib/api";
import { SECTIONS, type NoteContribution, type NoteStats, type Subject } from "@/lib/subjects";
import { formatDate } from "@/lib/utils";

export default function DashboardPage() {
  const { user } = useAuth();
  const [stats, setStats] = useState<NoteStats | null>(null);
  const [subjects, setSubjects] = useState<Subject[]>([]);
  const [recent, setRecent] = useState<NoteContribution[]>([]);

  useEffect(() => {
    if (!user) return;
    Promise.all([fetchStats(), fetchSubjects(), fetchNotes()]).then(([s, subs, notesRes]) => {
      if (s) setStats(s);
      setSubjects(subs);
      if (notesRes.ok) setRecent(notesRes.notes.slice(0, 4));
    });
  }, [user]);

  const theorySubjects = subjects.filter((s) => !s.category || s.category === "Theory");

  return (
    <AppShell title="Overview Dashboard">
      <PageEnter className="space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-border pb-5">
          <div>
            <AnimatedHeadline
              as="h1"
              scrollTriggered={false}
              text={`Welcome, ${user?.fullName ?? "Student"}`}
              className="font-display text-3xl font-bold text-fg"
            />
            <p className="mt-1 text-sm text-fg-muted">
              Section {user?.section}, Student ID{" "}
              <span className="font-mono font-medium text-fg">{user?.studentId}</span> (MAKAUT
              First-Year Hub)
            </p>
          </div>
          <div className="flex gap-2.5">
            <Link
              href="/library"
              className="rounded-lg border border-border bg-surface px-4 py-2 text-sm font-medium text-fg transition-colors hover:bg-sunken"
            >
              Browse Library
            </Link>
            <Link
              href="/contribute"
              className="rounded-lg bg-primary px-4 py-2 text-sm font-bold text-on-primary transition-opacity hover:opacity-90"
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
            tone="success"
          />
          <StatTile
            label="Courses & Sections"
            value={`${stats?.subjectCount ?? subjects.length} / ${stats?.sectionCount ?? 5}`}
            meta="CSE 1 through CSE 5"
            icon={Layers}
            tone="primary"
          />
        </section>

        <section className="rounded-xl border border-border bg-surface p-5 shadow-xs">
          <div className="mb-4 flex items-center justify-between gap-3">
            <div>
              <h2 className="font-display text-xl font-bold text-fg">Core Theory Courses (MAKAUT 2026)</h2>
              <p className="text-xs text-fg-muted">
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
              return (
                <div
                  key={sub.id}
                  className="flex flex-col justify-between rounded-xl border border-border bg-bg p-4 transition-colors hover:border-primary/50"
                >
                  <div>
                    <div className="mb-2 flex items-center justify-between">
                      <span className="rounded bg-primary/10 px-2 py-0.5 font-mono text-xs font-bold text-primary">
                        {sub.code}
                      </span>
                      <span className="rounded-full bg-sunken px-2.5 py-0.5 text-xs font-medium text-fg-muted">
                        {count} note{count === 1 ? "" : "s"}
                      </span>
                    </div>
                    <h3 className="font-display text-lg font-bold text-fg">{sub.name}</h3>
                    <p className="mt-1 text-xs leading-relaxed text-fg-muted">{sub.description}</p>
                  </div>
                  <div className="mt-4 flex items-center justify-between border-t border-border pt-3 text-xs">
                    <span className="inline-flex items-center gap-1 text-fg-subtle">
                      <BookOpen className="size-3.5" aria-hidden="true" />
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
          <div className="rounded-xl border border-border bg-surface p-5 shadow-xs">
            <div className="mb-4 flex items-center justify-between">
              <div>
                <h2 className="font-display text-xl font-bold text-fg">Recent Contributions</h2>
                <p className="text-xs text-fg-muted">Latest verified and pending PDFs across CSE 1–5.</p>
              </div>
              <Link href="/library" className="text-xs font-bold text-primary hover:underline">
                Open Library
              </Link>
            </div>
            {recent.length === 0 ? (
              <div className="rounded-xl border border-dashed border-border-strong bg-bg p-8 text-center">
                <p className="font-display text-base font-bold text-fg">No notes uploaded yet</p>
                <p className="mt-1 text-xs text-fg-muted">Upload your first lecture PDF to start the batch archive.</p>
                <Link
                  href="/contribute"
                  className="mt-4 inline-block rounded-lg bg-primary px-4 py-2 text-xs font-bold text-on-primary"
                >
                  Contribute First Note
                </Link>
              </div>
            ) : (
              <div className="space-y-3">
                {recent.map((n) => (
                  <div key={n.id} className="rounded-lg border border-border bg-bg p-3.5">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <p className="text-sm font-bold text-fg">{n.topic}</p>
                        <p className="mt-0.5 text-xs text-fg-muted">
                          {n.subjectName}, Module {n.moduleNumber}, {n.contributorSection}
                        </p>
                      </div>
                      <StatusBadge status={n.aiStatus} />
                    </div>
                    <div className="mt-2.5 flex items-center justify-between text-xs text-fg-subtle">
                      <span>
                        By {n.contributorName} ({formatDate(n.createdAt)})
                      </span>
                      <Link href={`/ai-desk?noteId=${encodeURIComponent(n.id)}`} className="font-bold text-primary hover:underline">
                        Inspect in AI Desk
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
              <Link href="/ai-desk" className="text-xs font-bold text-primary hover:underline">
                AI Study Desk
              </Link>
            </div>

            <CoverageBarList
              items={SECTIONS.map((sec) => ({
                label: sec,
                count: stats?.bySection?.[sec] ?? 0,
                tone: "primary",
              }))}
            />

            <div className="mt-5 grid grid-cols-2 gap-2.5 border-t border-border pt-4 text-xs sm:grid-cols-4">
              <Link
                href="/library?section=CSE+1"
                className="rounded-lg bg-bg px-3 py-2 text-fg-muted transition-colors hover:bg-sunken hover:text-fg"
              >
                Pending: <strong className="tabular-nums text-fg">{stats?.pendingCount ?? 0}</strong>
              </Link>
              <div className="rounded-lg bg-bg px-3 py-2 text-fg-muted">
                Verified: <strong className="tabular-nums text-success">{stats?.verifiedCount ?? 0}</strong>
              </div>
              <div className="rounded-lg bg-bg px-3 py-2 text-fg-muted">
                Corrections: <strong className="tabular-nums text-warning">{stats?.correctionCount ?? 0}</strong>
              </div>
              <div className="rounded-lg bg-bg px-3 py-2 text-fg-muted">
                Review: <strong className="tabular-nums text-danger">{stats?.reviewCount ?? 0}</strong>
              </div>
            </div>
          </div>
        </section>
      </PageEnter>
    </AppShell>
  );
}
