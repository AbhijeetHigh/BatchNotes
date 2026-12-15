"use client";

import { AnimatePresence, motion } from "motion/react";
import {
  ChevronLeft,
  ChevronRight,
  Eye,
  Flag,
  Pencil,
  RefreshCw,
  RotateCcw,
  Search,
  Sparkles,
  ThumbsUp,
  Trash2,
} from "lucide-react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Suspense, useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { AppShell } from "@/components/AppShell";
import { useAuth } from "@/components/AuthContext";
import { ConfirmDialog } from "@/components/ConfirmDialog";
import EqualizerLoader from "@/components/EqualizerLoader";
import { PdfPreviewModal } from "@/components/PdfPreviewModal";
import { ReportNoteModal } from "@/components/ReportNoteModal";
import { RoleBadge } from "@/components/RoleBadge";
import { StatusBadge } from "@/components/StatusBadge";
import { SubjectSelect } from "@/components/SubjectSelect";
import { useToast } from "@/components/ToastProvider";
import { AnimatedHeadline } from "@/components/TypeMotion";
import { PageEnter } from "@/components/WorkspaceMotion";
import { deleteNote, fetchNotes, fetchSubjects, getCachedNotes, toggleNoteHelpful, updateNote } from "@/lib/api";
import { AI_STATUSES, SECTIONS, type NoteContribution, type NoteSort, type Subject } from "@/lib/subjects";
import { cn, formatDate, formatFileSize } from "@/lib/utils";

function parseSortParam(raw: string | null): NoteSort {
  if (raw === "newest" || raw === "helpful") return raw;
  return "recommended";
}

function parsePageParam(raw: string | null): number {
  const n = Number(raw || "1");
  return Number.isInteger(n) && n >= 1 ? n : 1;
}

function LibraryContent() {
  const { user } = useAuth();
  const { showToast } = useToast();
  const searchParams = useSearchParams();

  const [subjects, setSubjects] = useState<Subject[]>([]);
  const [query, setQuery] = useState(searchParams.get("query") || "");
  const [debouncedQuery, setDebouncedQuery] = useState(searchParams.get("query") || "");
  const [subjectId, setSubjectId] = useState(searchParams.get("subject") || "");
  const [section, setSection] = useState(searchParams.get("section") || "");
  const [aiStatus, setAiStatus] = useState(searchParams.get("aiStatus") || "");
  const [moduleNum, setModuleNum] = useState(searchParams.get("module") || "");
  const [onlyMine, setOnlyMine] = useState(searchParams.get("mine") === "1");
  const [sort, setSort] = useState<NoteSort>(() => parseSortParam(searchParams.get("sort")));
  const [page, setPage] = useState<number>(() => parsePageParam(searchParams.get("page")));

  const [notes, setNotes] = useState<NoteContribution[]>([]);
  const [totalNotes, setTotalNotes] = useState(0);
  const [totalPages, setTotalPages] = useState(1);
  const [loadingList, setLoadingList] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [votingId, setVotingId] = useState("");
  const [previewNote, setPreviewNote] = useState<NoteContribution | null>(null);
  const [editTarget, setEditTarget] = useState<NoteContribution | null>(null);
  const [editTopic, setEditTopic] = useState("");
  const [editDescription, setEditDescription] = useState("");
  const [editSubjectId, setEditSubjectId] = useState("");
  const [editModuleNumber, setEditModuleNumber] = useState("");
  const [editSection, setEditSection] = useState("");
  const [savingEdit, setSavingEdit] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<NoteContribution | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [reportTarget, setReportTarget] = useState<NoteContribution | null>(null);

  const seqRef = useRef(0);
  const lastWrittenQueryRef = useRef<string | null>(null);

  useEffect(() => {
    fetchSubjects().then(setSubjects);
  }, []);

  // Sync external URL navigation changes (e.g. Dashboard "Pending" link or clicking Library while filtered)
  const spString = searchParams.toString();
  useEffect(() => {
    if (lastWrittenQueryRef.current !== null && spString === lastWrittenQueryRef.current) {
      return;
    }
    const nextQ = searchParams.get("query") || "";
    setQuery(nextQ);
    setDebouncedQuery(nextQ);
    setSubjectId(searchParams.get("subject") || "");
    setSection(searchParams.get("section") || "");
    setAiStatus(searchParams.get("aiStatus") || "");
    setModuleNum(searchParams.get("module") || "");
    setOnlyMine(searchParams.get("mine") === "1");
    setSort(parseSortParam(searchParams.get("sort")));
    setPage(parsePageParam(searchParams.get("page")));
    lastWrittenQueryRef.current = spString;
  }, [spString, searchParams]);

  // Keep active Library filters reflected in the URL so a browser page refresh (F5) preserves view + refreshes cleanly
  useEffect(() => {
    if (typeof window === "undefined") return;
    const params = new URLSearchParams();
    if (debouncedQuery.trim()) params.set("query", debouncedQuery.trim());
    if (subjectId) params.set("subject", subjectId);
    if (section) params.set("section", section);
    if (aiStatus) params.set("aiStatus", aiStatus);
    if (moduleNum) params.set("module", moduleNum);
    if (onlyMine) params.set("mine", "1");
    if (sort !== "recommended") params.set("sort", sort);
    if (page > 1) params.set("page", String(page));
    const qs = params.toString();
    lastWrittenQueryRef.current = qs;
    const targetUrl = `${window.location.pathname}${qs ? `?${qs}` : ""}`;
    if (window.location.pathname + window.location.search !== targetUrl) {
      window.history.replaceState(null, "", targetUrl);
    }
  }, [debouncedQuery, subjectId, section, aiStatus, moduleNum, onlyMine, sort, page]);

  useEffect(() => {
    const timer = setTimeout(() => {
      if (debouncedQuery !== query) {
        setPage(1);
        setDebouncedQuery(query);
      }
    }, 250);
    return () => clearTimeout(timer);
  }, [query, debouncedQuery]);

  const loadNotes = useCallback(
    async (forceRefresh = false) => {
      if (!user) return;
      const seq = ++seqRef.current;
      const filters = {
        query: debouncedQuery,
        subjectId,
        section,
        aiStatus,
        moduleNumber: moduleNum,
        contributorId: onlyMine ? user.id : undefined,
        sort,
        page,
        limit: 20,
      };

      const cached = getCachedNotes(filters, user.id);
      if (cached) {
        setNotes(cached.notes);
        setTotalNotes(cached.total);
        setTotalPages(cached.totalPages);
        setLoadingList(false);
        if (!forceRefresh && !cached.needsRefresh) {
          setRefreshing(false);
          return;
        }
        setRefreshing(true);
      } else {
        setLoadingList(true);
        setRefreshing(false);
      }

      const res = await fetchNotes(filters, {
        forceRefresh: forceRefresh || Boolean(cached?.needsRefresh),
        userId: user.id,
      });
      if (seq !== seqRef.current) return;
      setLoadingList(false);
      setRefreshing(false);
      if (res.ok) {
        setNotes(res.notes);
        setTotalNotes(res.total);
        setTotalPages(res.totalPages);
      } else if (!cached) {
        showToast(res.error, "danger");
      } else if (forceRefresh) {
        showToast(`${res.error} Showing cached notes instead.`, "warning");
      }
    },
    [user, debouncedQuery, subjectId, section, aiStatus, moduleNum, onlyMine, sort, page, showToast],
  );

  useEffect(() => {
    loadNotes(false);
  }, [loadNotes]);

  const selectedSubject = subjects.find((s) => s.id === subjectId);
  const editSubject = subjects.find((s) => s.id === editSubjectId);
  const hasFilters = !!(debouncedQuery || subjectId || section || aiStatus || moduleNum || onlyMine);

  const handleReset = () => {
    setQuery("");
    setDebouncedQuery("");
    setSubjectId("");
    setSection("");
    setAiStatus("");
    setModuleNum("");
    setOnlyMine(false);
    setSort("recommended");
    setPage(1);
  };

  const handleToggleHelpful = async (note: NoteContribution) => {
    if (votingId) return;
    setVotingId(note.id);
    const res = await toggleNoteHelpful(note.id);
    setVotingId("");
    if (!res.ok) {
      showToast(res.error, "danger");
      return;
    }
    setNotes((prev) =>
      prev.map((item) =>
        item.id === note.id
          ? { ...item, helpfulCount: res.helpfulCount, userHasVoted: res.userHasVoted }
          : item,
      ),
    );
  };

  const openEditModal = (note: NoteContribution) => {
    setEditTarget(note);
    setEditTopic(note.topic);
    setEditDescription(note.description || "");
    setEditSubjectId(note.subjectId);
    setEditModuleNumber(String(note.moduleNumber));
    setEditSection(note.contributorSection);
  };

  const handleSaveEdit = async (e: FormEvent) => {
    e.preventDefault();
    if (!editTarget) return;
    if (editTopic.trim().length < 3) {
      showToast("Topic title must be at least 3 characters.", "danger");
      return;
    }
    setSavingEdit(true);
    const res = await updateNote(editTarget.id, {
      subjectId: editSubjectId,
      moduleNumber: Number(editModuleNumber),
      topic: editTopic.trim(),
      section: editSection,
      description: editDescription.trim(),
    });
    setSavingEdit(false);
    if (res.ok) {
      showToast("Note metadata updated in backend.", "success");
      setEditTarget(null);
      loadNotes(true);
    } else {
      showToast(res.error, "danger");
    }
  };

  const confirmDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    const res = await deleteNote(deleteTarget.id);
    setDeleting(false);
    if (res.ok) {
      showToast("Contribution removed from server.", "success");
      setDeleteTarget(null);
      loadNotes(true);
    } else {
      showToast(res.error, "danger");
    }
  };

  return (
    <AppShell title="Notes Library">
      <PageEnter className="space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border pb-5">
          <div>
            <AnimatedHeadline
              as="h1"
              scrollTriggered={false}
              text="Notes Library"
              className="font-display text-3xl font-bold text-fg"
            />
            <p className="mt-1 text-sm text-fg-muted">
              Search and filter student-contributed PDFs across CSE 1–5 by course, module, and AI verification status.
            </p>
          </div>
          <button
            type="button"
            disabled={refreshing || loadingList}
            onClick={() => loadNotes(true)}
            className="inline-flex min-w-28 items-center justify-center gap-1.5 rounded-lg border border-border bg-surface px-3.5 py-2 text-xs font-bold text-fg shadow-xs transition-colors hover:bg-sunken disabled:opacity-60"
          >
            {refreshing ? (
              <EqualizerLoader size="sm" label="Refreshing…" />
            ) : (
              <>
                <RefreshCw className="size-3.5 text-primary" aria-hidden="true" />
                <span>Refresh</span>
              </>
            )}
          </button>
        </div>

        <section className="rounded-xl border border-border bg-surface p-4 shadow-xs">
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <div>
              <label htmlFor="lib-search" className="mb-1 block text-xs font-bold text-fg">
                Search
              </label>
              <div className="relative">
                <Search className="pointer-events-none absolute left-3 top-2.5 size-4 text-fg-subtle" aria-hidden="true" />
                <input
                  id="lib-search"
                  type="search"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="Topic, keyword, author, file..."
                  className="w-full rounded-lg border border-border bg-surface py-2 pl-9 pr-3 text-sm text-fg focus:border-primary focus:outline-none"
                />
              </div>
            </div>

            <div>
              <label htmlFor="lib-subject" className="mb-1 block text-xs font-bold text-fg">
                Subject
              </label>
              <SubjectSelect
                id="lib-subject"
                subjects={subjects}
                value={subjectId}
                onChange={(val) => {
                  setPage(1);
                  setSubjectId(val);
                  setModuleNum("");
                }}
                includeAll
              />
            </div>

            <div>
              <label htmlFor="lib-section" className="mb-1 block text-xs font-bold text-fg">
                Section
              </label>
              <select
                id="lib-section"
                value={section}
                onChange={(e) => {
                  setPage(1);
                  setSection(e.target.value);
                }}
                className="w-full rounded-lg border border-border bg-surface px-3 py-2 text-sm text-fg focus:border-primary focus:outline-none"
              >
                <option value="">All Sections (CSE 1–5)</option>
                {SECTIONS.map((s) => (
                  <option key={s} value={s}>
                    {s}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label htmlFor="lib-status" className="mb-1 block text-xs font-bold text-fg">
                AI Status
              </label>
              <select
                id="lib-status"
                value={aiStatus}
                onChange={(e) => {
                  setPage(1);
                  setAiStatus(e.target.value);
                }}
                className="w-full rounded-lg border border-border bg-surface px-3 py-2 text-sm text-fg focus:border-primary focus:outline-none"
              >
                <option value="">All Statuses</option>
                {Object.values(AI_STATUSES).map((st) => (
                  <option key={st} value={st}>
                    {st}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="mt-3.5 flex flex-wrap items-center justify-between gap-3 border-t border-border/70 pt-3">
            <div className="flex flex-wrap items-center gap-2.5">
              <label htmlFor="lib-module" className="text-xs font-bold text-fg">
                Module / Exp:
              </label>
              <select
                id="lib-module"
                value={moduleNum}
                onChange={(e) => {
                  setPage(1);
                  setModuleNum(e.target.value);
                }}
                className="rounded-lg border border-border bg-surface px-3 py-1.5 text-sm text-fg focus:border-primary focus:outline-none"
              >
                <option value="">All Modules / Exp.</option>
                {selectedSubject
                  ? selectedSubject.modules.map((m) => (
                      <option key={m.number} value={String(m.number)}>
                        Module {m.number}: {m.title}
                      </option>
                    ))
                  : Array.from({ length: 12 }, (_, idx) => idx + 1).map((n) => (
                      <option key={n} value={String(n)}>
                        Module / Exp {n}
                      </option>
                    ))}
              </select>

              <label htmlFor="lib-sort" className="text-xs font-bold text-fg">
                Sort:
              </label>
              <select
                id="lib-sort"
                value={sort}
                onChange={(e) => {
                  setPage(1);
                  setSort(parseSortParam(e.target.value));
                }}
                aria-label="Sort notes"
                className="rounded-lg border border-border bg-surface px-3 py-1.5 text-sm text-fg focus:border-primary focus:outline-none"
              >
                <option value="recommended">Recommended</option>
                <option value="newest">Newest</option>
                <option value="helpful">Most helpful</option>
              </select>

              <span className="rounded-full bg-sunken px-2.5 py-0.5 text-xs font-medium text-fg-muted">
                {loadingList
                  ? "Loading..."
                  : refreshing
                    ? `${totalNotes} cached · syncing…`
                    : `${totalNotes} result${totalNotes === 1 ? "" : "s"}`}
              </span>
              <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-border bg-bg px-2.5 py-1 text-xs font-medium text-fg">
                <input
                  type="checkbox"
                  checked={onlyMine}
                  onChange={(e) => {
                    setPage(1);
                    setOnlyMine(e.target.checked);
                  }}
                  className="size-3.5 accent-primary"
                />
                <span>My Uploads Only</span>
              </label>
            </div>

            <button
              type="button"
              onClick={handleReset}
              className="inline-flex items-center gap-1.5 rounded-lg border border-border px-3 py-1.5 text-xs font-medium text-fg-muted hover:bg-sunken hover:text-fg"
            >
              <RotateCcw className="size-3.5" aria-hidden="true" />
              Reset Filters
            </button>
          </div>
        </section>

        {loadingList ? (
          <div className="space-y-3" aria-label="Loading notes">
            {[1, 2, 3].map((idx) => (
              <div
                key={idx}
                className="h-32 animate-pulse rounded-xl border border-border bg-surface p-5"
              />
            ))}
          </div>
        ) : notes.length === 0 ? (
          <div className="rounded-xl border border-dashed border-border-strong bg-surface p-10 text-center">
            <h2 className="font-display text-xl font-bold text-fg">
              {hasFilters ? "No matching notes found" : "The Notes Library is empty"}
            </h2>
            <p className="mx-auto mt-1.5 max-w-md text-sm text-fg-muted">
              {hasFilters
                ? "Try clearing or adjusting your search filters."
                : "Any student from CSE 1–5 can upload PDF lecture notes to populate the library."}
            </p>
            <Link
              href="/contribute"
              className="mt-4 inline-block rounded-lg bg-primary px-4 py-2 text-sm font-bold text-on-primary"
            >
              Contribute Notes
            </Link>
          </div>
        ) : (
          <div className="space-y-3.5">
            <AnimatePresence initial={false}>
              {notes.map((n) => {
                const isOwner = n.contributorId === user?.id;
                return (
                  <motion.article
                    key={n.id}
                    layout
                    initial={{ opacity: 0, y: 6 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, y: -4 }}
                    transition={{ duration: 0.18 }}
                    className="rounded-xl border border-border bg-surface p-5 shadow-xs"
                  >
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div>
                        <div className="mb-1.5 flex flex-wrap items-center gap-2">
                          <span className="rounded-md border border-primary/20 bg-primary-soft px-2 py-0.5 font-mono text-xs font-bold text-primary">
                            {n.subjectCode}
                          </span>
                          <span className="rounded-full border border-border bg-sunken px-2.5 py-0.5 text-xs font-medium text-fg-muted">
                            Module {n.moduleNumber}
                          </span>
                          <span className="rounded-full border border-teal/20 bg-teal-soft px-2.5 py-0.5 font-mono text-xs font-medium text-teal">
                            {n.contributorSection}
                          </span>
                          <RoleBadge uploadedAsRole={n.uploadedAsRole} section={n.contributorSection} />
                        </div>
                        <h2 className="font-display text-xl font-bold text-fg">{n.topic}</h2>
                        <p className="mt-0.5 text-xs text-fg-muted">
                          {n.subjectName}: {n.moduleTitle}
                        </p>
                      </div>
                      <StatusBadge status={n.aiStatus} />
                    </div>

                    {n.description && <p className="mt-3 text-sm text-fg-muted">{n.description}</p>}

                    {n.aiReview?.summary && (
                      <div className="mt-3 rounded-lg border border-indigo/25 bg-indigo-soft px-3.5 py-2.5 text-xs text-fg">
                        <strong className="text-indigo">AI Analysis:</strong> {n.aiReview.summary}
                      </div>
                    )}

                    <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-border/70 pt-3 text-xs text-fg-subtle">
                      <div>
                        PDF: <strong className="text-fg">{n.fileName}</strong> ({formatFileSize(n.fileSizeBytes)}) · Contributor{" "}
                        <span className="font-mono">
                          {n.contributorName || n.contributorStudentId || n.contributorSection || "Verified"}
                        </span>{" "}
                        ({n.contributorSection}), {formatDate(n.createdAt)}
                      </div>
                      <div className="flex flex-wrap gap-2">
                        {!isOwner ? (
                          <button
                            type="button"
                            disabled={votingId === n.id}
                            onClick={() => handleToggleHelpful(n)}
                            aria-pressed={Boolean(n.userHasVoted)}
                            className={cn(
                              "inline-flex min-h-9 items-center gap-1.5 rounded-lg border px-3 py-1.5 font-medium transition-colors disabled:opacity-60",
                              n.userHasVoted
                                ? "border-primary/40 bg-primary-soft text-primary"
                                : "border-border bg-bg text-fg hover:bg-sunken",
                            )}
                          >
                            <ThumbsUp className="size-3.5" aria-hidden="true" />
                            <span>Helpful</span>
                            <span className="font-mono text-[11px]">({n.helpfulCount ?? 0})</span>
                          </button>
                        ) : (
                          (n.helpfulCount ?? 0) > 0 && (
                            <span className="inline-flex min-h-9 items-center gap-1.5 rounded-lg border border-border bg-bg px-3 py-1.5 font-medium text-fg-muted">
                              <ThumbsUp className="size-3.5" aria-hidden="true" />
                              <span className="font-mono text-[11px]">{n.helpfulCount}</span>
                            </span>
                          )
                        )}
                        {n.hasFileOnDisk && (
                          <>
                            <button
                              type="button"
                              onClick={() => setPreviewNote(n)}
                              className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-bg px-3 py-1.5 font-medium text-fg hover:bg-sunken"
                            >
                              <Eye className="size-3.5" aria-hidden="true" />
                              Preview
                            </button>
                          </>
                        )}
                        <Link
                          href={`/ai-desk?noteId=${encodeURIComponent(n.id)}`}
                          className="inline-flex items-center gap-1.5 rounded-lg border border-indigo/25 bg-indigo-soft px-3 py-1.5 font-semibold text-indigo transition-opacity hover:opacity-90"
                        >
                          <Sparkles className="size-3.5" aria-hidden="true" />
                          Open in AI Desk
                        </Link>
                        <button
                          type="button"
                          onClick={() => setReportTarget(n)}
                          className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-bg px-3 py-1.5 font-medium text-fg-muted hover:bg-sunken hover:text-fg"
                        >
                          <Flag className="size-3.5 text-warning" aria-hidden="true" />
                          Report
                        </button>
                        {isOwner && (
                          <>
                            <button
                              type="button"
                              onClick={() => openEditModal(n)}
                              className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-bg px-3 py-1.5 font-medium text-fg hover:bg-sunken"
                            >
                              <Pencil className="size-3.5" aria-hidden="true" />
                              Edit
                            </button>
                            <button
                              type="button"
                              onClick={() => setDeleteTarget(n)}
                              className="inline-flex items-center gap-1.5 rounded-lg border border-danger/30 bg-danger-soft px-3 py-1.5 font-medium text-danger hover:opacity-85"
                            >
                              <Trash2 className="size-3.5" aria-hidden="true" />
                              Remove
                            </button>
                          </>
                        )}
                      </div>
                    </div>
                  </motion.article>
                );
              })}
            </AnimatePresence>

            {totalPages > 1 && (
              <nav
                aria-label="Library pagination"
                className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-surface px-4 py-3 text-xs"
              >
                <p className="text-fg-muted">
                  Page <strong className="text-fg">{page}</strong> of{" "}
                  <strong className="text-fg">{totalPages}</strong> · {totalNotes} notes
                </p>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={page <= 1 || loadingList}
                    onClick={() => setPage((p) => Math.max(1, p - 1))}
                    className="inline-flex min-h-10 items-center gap-1 rounded-lg border border-border bg-bg px-3 py-1.5 font-semibold text-fg hover:bg-sunken disabled:opacity-50"
                  >
                    <ChevronLeft className="size-3.5" aria-hidden="true" />
                    Previous
                  </button>
                  <button
                    type="button"
                    disabled={page >= totalPages || loadingList}
                    onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                    className="inline-flex min-h-10 items-center gap-1 rounded-lg border border-border bg-bg px-3 py-1.5 font-semibold text-fg hover:bg-sunken disabled:opacity-50"
                  >
                    Next
                    <ChevronRight className="size-3.5" aria-hidden="true" />
                  </button>
                </div>
              </nav>
            )}
          </div>
        )}
      </PageEnter>

      <PdfPreviewModal
        note={previewNote}
        onClose={() => setPreviewNote(null)}
        onReport={(n) => setReportTarget(n)}
      />

      <ReportNoteModal
        note={reportTarget}
        onClose={() => setReportTarget(null)}
      />

      {editTarget && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="edit-note-title"
          onClick={() => !savingEdit && setEditTarget(null)}
          className="fixed inset-0 z-50 flex items-center justify-center bg-backdrop p-4 backdrop-blur-[2px]"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-lg rounded-2xl border border-border-strong bg-raised p-6 shadow-xl"
          >
            <h2 id="edit-note-title" className="font-display text-lg font-bold text-fg">
              Edit Contributed Note
            </h2>
            <p className="mt-0.5 text-xs text-fg-muted">
              Update metadata stored in the backend without re-uploading {editTarget.fileName}.
            </p>
            <form onSubmit={handleSaveEdit} className="mt-4 space-y-3.5">
              <div>
                <label htmlFor="edit-topic" className="mb-1 block text-xs font-bold text-fg">
                  Topic Name
                </label>
                <input
                  id="edit-topic"
                  type="text"
                  required
                  value={editTopic}
                  onChange={(e) => setEditTopic(e.target.value)}
                  className="w-full rounded-lg border border-border bg-surface px-3 py-2 text-sm text-fg focus:border-primary focus:outline-none"
                />
              </div>
              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <label htmlFor="edit-subject" className="mb-1 block text-xs font-bold text-fg">
                    Subject
                  </label>
                  <SubjectSelect
                    id="edit-subject"
                    subjects={subjects}
                    value={editSubjectId}
                    onChange={(val) => {
                      setEditSubjectId(val);
                      const nextSub = subjects.find((s) => s.id === val);
                      setEditModuleNumber(nextSub?.modules[0] ? String(nextSub.modules[0].number) : "");
                    }}
                    required
                  />
                </div>
                <div>
                  <label htmlFor="edit-module" className="mb-1 block text-xs font-bold text-fg">
                    Module
                  </label>
                  <select
                    id="edit-module"
                    value={editModuleNumber}
                    onChange={(e) => setEditModuleNumber(e.target.value)}
                    className="w-full rounded-lg border border-border bg-surface px-3 py-2 text-sm text-fg focus:border-primary focus:outline-none"
                  >
                    {editSubject?.modules.map((m) => (
                      <option key={m.number} value={String(m.number)}>
                        Module {m.number}: {m.title}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
              <div>
                <label htmlFor="edit-section" className="mb-1 block text-xs font-bold text-fg">
                  Section
                </label>
                <select
                  id="edit-section"
                  value={editSection}
                  onChange={(e) => setEditSection(e.target.value)}
                  className="w-full rounded-lg border border-border bg-surface px-3 py-2 text-sm text-fg focus:border-primary focus:outline-none"
                >
                  {SECTIONS.map((s) => (
                    <option key={s} value={s}>
                      {s}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label htmlFor="edit-desc" className="mb-1 block text-xs font-bold text-fg">
                  Notes Summary / Context
                </label>
                <input
                  id="edit-desc"
                  type="text"
                  value={editDescription}
                  onChange={(e) => setEditDescription(e.target.value)}
                  className="w-full rounded-lg border border-border bg-surface px-3 py-2 text-sm text-fg focus:border-primary focus:outline-none"
                />
              </div>
              <div className="flex justify-end gap-2.5 pt-2">
                <button
                  type="button"
                  disabled={savingEdit}
                  onClick={() => setEditTarget(null)}
                  className="rounded-lg border border-border bg-surface px-4 py-2 text-sm font-medium text-fg hover:bg-sunken"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={savingEdit}
                  className="inline-flex min-w-32 items-center justify-center rounded-lg bg-primary px-4 py-2 text-sm font-bold text-on-primary hover:opacity-90 disabled:opacity-50"
                >
                  {savingEdit ? <EqualizerLoader size="sm" label="Saving…" /> : "Save Changes"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      <ConfirmDialog
        open={!!deleteTarget}
        title="Remove contributed note?"
        description={`This permanently deletes "${deleteTarget?.topic}" and its PDF from the server.`}
        busy={deleting}
        onCancel={() => setDeleteTarget(null)}
        onConfirm={confirmDelete}
      />
    </AppShell>
  );
}

export default function LibraryPage() {
  return (
    <Suspense fallback={<EqualizerLoader fullScreen size="lg" label="Loading Notes Library…" />}>
      <LibraryContent />
    </Suspense>
  );
}
