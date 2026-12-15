"use client";

import { AnimatePresence, motion } from "motion/react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Suspense, useEffect, useState } from "react";
import { AppShell } from "@/components/AppShell";
import { useAuth } from "@/components/AuthContext";
import EqualizerLoader from "@/components/EqualizerLoader";
import { StatusBadge } from "@/components/StatusBadge";
import { AnimatedHeadline } from "@/components/TypeMotion";
import { AnimatedCategoryTabs, PageEnter } from "@/components/WorkspaceMotion";
import { fetchNotes, fetchStats, fetchSubjects, getCachedNotes, getCachedStats } from "@/lib/api";
import type { NoteContribution, NoteStats, Subject } from "@/lib/subjects";
import { categoryToneClasses, cn } from "@/lib/utils";

function SubjectsContent() {
  const { user } = useAuth();
  const searchParams = useSearchParams();
  const initialSubject = searchParams.get("subject") || "";

  const [subjects, setSubjects] = useState<Subject[]>([]);
  const [stats, setStats] = useState<NoteStats | null>(null);
  const [activeCategory, setActiveCategory] = useState("All");
  const [activeSubjectId, setActiveSubjectId] = useState(initialSubject);
  const [subjectNotes, setSubjectNotes] = useState<NoteContribution[]>([]);

  useEffect(() => {
    if (!user) return;
    const cachedStats = getCachedStats(user.id);
    if (cachedStats) setStats(cachedStats.stats);

    Promise.all([
      fetchSubjects(),
      fetchStats({ forceRefresh: Boolean(cachedStats?.needsRefresh), userId: user.id }),
    ]).then(([subs, st]) => {
      setSubjects(subs);
      if (st) setStats(st);
      setActiveSubjectId((prev) => {
        if (prev && subs.some((s) => s.id === prev)) return prev;
        return subs[0]?.id ?? "";
      });
    });
  }, [user]);

  useEffect(() => {
    if (!user || !activeSubjectId) return;
    const cachedSubNotes = getCachedNotes({ subjectId: activeSubjectId, sort: "recommended", limit: 100 }, user.id);
    if (cachedSubNotes) setSubjectNotes(cachedSubNotes.notes);
    fetchNotes(
      { subjectId: activeSubjectId, sort: "recommended", limit: 100 },
      { forceRefresh: Boolean(cachedSubNotes?.needsRefresh), userId: user.id },
    ).then((res) => {
      if (res.ok) setSubjectNotes(res.notes);
    });
  }, [user, activeSubjectId]);

  const categories = ["All", ...Array.from(new Set(subjects.map((s) => s.category || "Theory")))];
  const visibleSubjects =
    activeCategory === "All" ? subjects : subjects.filter((s) => (s.category || "Theory") === activeCategory);
  const activeSub = subjects.find((s) => s.id === activeSubjectId) ?? subjects[0];

  return (
    <AppShell title="Subjects & Modules">
      <PageEnter className="space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border pb-5">
          <div>
            <AnimatedHeadline
              as="h1"
              scrollTriggered={false}
              text="Subjects & Modules"
              className="font-display text-3xl font-bold text-fg"
            />
            <p className="mt-1 text-sm text-fg-muted">
              MAKAUT First-Year (2026-27) Theory, Practical/Lab, Mandatory, and Sessional courses.
            </p>
          </div>
          {activeSub && (
            <Link
              href={`/contribute?subject=${encodeURIComponent(activeSub.id)}`}
              className="rounded-lg bg-primary px-4 py-2 text-sm font-bold text-on-primary transition-opacity hover:opacity-90"
            >
              + Contribute to {activeSub.shortName}
            </Link>
          )}
        </div>

        <AnimatedCategoryTabs
          ariaLabel="Course categories"
          layoutId="subjectsCategoryTabs"
          value={activeCategory}
          onChange={setActiveCategory}
          options={categories.map((cat) => ({
            value: cat,
            label: cat,
            count:
              cat === "All"
                ? subjects.length
                : subjects.filter((s) => (s.category || "Theory") === cat).length,
          }))}
        />

        <section className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {visibleSubjects.map((s) => {
            const selected = activeSub?.id === s.id;
            const cnt = stats?.bySubject?.[s.id] ?? 0;
            const tone = categoryToneClasses(s.category);
            return (
              <button
                key={s.id}
                type="button"
                onClick={() => setActiveSubjectId(s.id)}
                className={cn(
                  "flex flex-col justify-between rounded-xl border p-4 text-left shadow-xs transition-[border-color,background-color] duration-150",
                  selected
                    ? "border-primary bg-primary-soft ring-1 ring-primary/20"
                    : cn("border-border bg-surface hover:bg-chrome/50", tone.cardHover),
                )}
              >
                <div className="flex w-full items-center justify-between gap-2">
                  <span className={cn("rounded-md border px-2 py-0.5 font-mono text-[11px] font-bold", tone.badge)}>
                    {s.code}
                  </span>
                  <span
                    className={cn(
                      "rounded-full border px-2 py-0.5 font-mono text-xs font-medium tabular-nums",
                      cnt > 0
                        ? "border-teal/25 bg-teal-soft text-teal"
                        : "border-border bg-sunken text-fg-muted",
                    )}
                  >
                    {cnt}
                  </span>
                </div>
                <p className="mt-2.5 font-display text-base font-bold text-fg">{s.shortName}</p>
                <p className="mt-0.5 text-xs text-fg-subtle">
                  {s.category}, {s.modules.length} units
                </p>
              </button>
            );
          })}
        </section>

        <AnimatePresence mode="wait">
          {activeSub && (
            <motion.section
              key={activeSub.id}
              initial={{ opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -6 }}
              transition={{ duration: 0.18 }}
              className="rounded-xl border border-border bg-surface p-5 shadow-xs"
            >
              <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
                <div>
                  <div className="mb-1.5 flex flex-wrap items-center gap-2">
                    <span className={cn("rounded-md border px-2 py-0.5 font-mono text-xs font-bold", categoryToneClasses(activeSub.category).badge)}>
                      {activeSub.code}
                    </span>
                    <span className={cn("rounded-full border px-2.5 py-0.5 text-xs font-medium", categoryToneClasses(activeSub.category).badge)}>
                      {activeSub.category}
                    </span>
                    <span className="rounded-full border border-border bg-sunken px-2.5 py-0.5 text-xs font-medium text-fg-muted">
                      {activeSub.semesterNote}
                    </span>
                  </div>
                  <h2 className="font-display text-2xl font-bold text-fg">{activeSub.name}</h2>
                  <p className="mt-1 text-sm text-fg-muted">{activeSub.description}</p>
                </div>
                <span className="rounded-full bg-accent-soft px-3 py-1 text-xs font-bold tabular-nums text-accent">
                  {subjectNotes.length} submission{subjectNotes.length === 1 ? "" : "s"}
                </span>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full border-collapse text-left text-sm">
                  <thead>
                    <tr className="border-b border-border bg-chrome text-xs font-semibold text-fg-subtle">
                      <th className="px-3 py-2.5 font-bold">Module</th>
                      <th className="px-3 py-2.5 font-bold">Syllabus Focus</th>
                      <th className="px-3 py-2.5 font-bold">Contributions</th>
                      <th className="px-3 py-2.5 font-bold">Action</th>
                    </tr>
                  </thead>
                  <tbody>
                    {activeSub.modules.map((m) => {
                      const modCount = subjectNotes.filter((n) => n.moduleNumber === m.number).length;
                      return (
                        <tr key={m.number} className="border-b border-border/70">
                          <td className="px-3 py-2.5 font-bold text-fg">Module {m.number}</td>
                          <td className="px-3 py-2.5 text-fg-muted">{m.title}</td>
                          <td className="px-3 py-2.5 font-mono text-xs tabular-nums text-fg-muted">
                            {modCount} note{modCount === 1 ? "" : "s"}
                          </td>
                          <td className="px-3 py-2.5">
                            <div className="flex gap-3 text-xs font-bold">
                              <Link
                                href={`/library?subject=${encodeURIComponent(activeSub.id)}&module=${m.number}`}
                                className="text-primary hover:underline"
                              >
                                Library
                              </Link>
                              <Link
                                href={`/contribute?subject=${encodeURIComponent(activeSub.id)}&module=${m.number}`}
                                className="text-accent hover:underline"
                              >
                                Upload
                              </Link>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </motion.section>
          )}
        </AnimatePresence>

        {activeSub && (
          <section className="rounded-xl border border-border bg-surface p-5 shadow-xs">
            <div className="mb-4 flex items-center justify-between">
              <h2 className="font-display text-xl font-bold text-fg">
                {activeSub.name}: Contributed Notes
              </h2>
              <Link
                href={`/library?subject=${encodeURIComponent(activeSub.id)}`}
                className="text-xs font-bold text-primary hover:underline"
              >
                Open in Library
              </Link>
            </div>
            {subjectNotes.length === 0 ? (
              <div className="rounded-xl border border-dashed border-border-strong bg-bg p-8 text-center">
                <p className="font-display text-base font-bold text-fg">No notes for {activeSub.shortName} yet</p>
                <p className="mt-1 text-xs text-fg-muted">
                  Be the first student in CSE 1–5 to upload notes for this subject.
                </p>
                <Link
                  href={`/contribute?subject=${encodeURIComponent(activeSub.id)}`}
                  className="mt-4 inline-block rounded-lg bg-primary px-4 py-2 text-xs font-bold text-on-primary"
                >
                  Upload {activeSub.shortName} Notes
                </Link>
              </div>
            ) : (
              <div className="space-y-3">
                {subjectNotes.map((n) => (
                  <div key={n.id} className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border bg-bg p-3.5">
                    <div>
                      <p className="text-sm font-bold text-fg">
                        Module {n.moduleNumber}: {n.topic}
                      </p>
                      <p className="mt-0.5 text-xs text-fg-muted">
                        {n.contributorSection}, {n.fileName}
                      </p>
                    </div>
                    <StatusBadge status={n.aiStatus} />
                  </div>
                ))}
              </div>
            )}
          </section>
        )}
      </PageEnter>
    </AppShell>
  );
}

export default function SubjectsPage() {
  return (
    <Suspense fallback={<EqualizerLoader fullScreen size="lg" label="Loading Subjects & Modules…" />}>
      <SubjectsContent />
    </Suspense>
  );
}
