"use client";

import {
  CheckCircle2,
  Download,
  Eye,
  FileText,
  Lock,
  Sparkles,
  Trash2,
  Upload,
} from "lucide-react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Suspense, useCallback, useEffect, useState, type FormEvent } from "react";
import { AppShell } from "@/components/AppShell";
import { useAuth } from "@/components/AuthContext";
import { ConfirmDialog } from "@/components/ConfirmDialog";
import { FileDropzone } from "@/components/FileDropzone";
import { FormErrorSummary, type FormErrorItem } from "@/components/FormErrorSummary";
import { PdfPreviewModal } from "@/components/PdfPreviewModal";
import { StatusBadge } from "@/components/StatusBadge";
import { SubjectSelect } from "@/components/SubjectSelect";
import { useToast } from "@/components/ToastProvider";
import { AnimatedHeadline } from "@/components/TypeMotion";
import { PageEnter } from "@/components/WorkspaceMotion";
import {
  analyzeNote,
  deleteNote,
  downloadPdf,
  fetchNotes,
  fetchStats,
  fetchSubjects,
  getCachedNotes,
  getCachedStats,
  uploadNote,
} from "@/lib/api";
import { SECTIONS, type NoteContribution, type NoteStats, type Subject } from "@/lib/subjects";
import { formatDate, formatFileSize } from "@/lib/utils";

function ContributeContent() {
  const { user } = useAuth();
  const { showToast } = useToast();
  const searchParams = useSearchParams();

  const [subjects, setSubjects] = useState<Subject[]>([]);
  const [subjectId, setSubjectId] = useState(searchParams.get("subject") || "");
  const [moduleNumber, setModuleNumber] = useState(searchParams.get("module") || "");
  const [topic, setTopic] = useState("");
  const [section, setSection] = useState("");
  const [description, setDescription] = useState("");
  const [sourceText, setSourceText] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [autoVerify, setAutoVerify] = useState(true);

  const [busy, setBusy] = useState(false);
  const [uploadPhase, setUploadPhase] = useState<"idle" | "uploading" | "analyzing">("idle");
  const [uploadProgress, setUploadProgress] = useState(0);
  const [errors, setErrors] = useState<FormErrorItem[]>([]);
  const [uploaded, setUploaded] = useState<NoteContribution | null>(null);

  const [myNotes, setMyNotes] = useState<NoteContribution[]>([]);
  const [loadingMine, setLoadingMine] = useState(true);
  const [stats, setStats] = useState<NoteStats | null>(null);
  const [previewNote, setPreviewNote] = useState<NoteContribution | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<NoteContribution | null>(null);
  const [deleting, setDeleting] = useState(false);

  const paramSubject = searchParams.get("subject") || "";
  const paramModule = searchParams.get("module") || "";

  useEffect(() => {
    fetchSubjects().then(setSubjects);
  }, []);

  useEffect(() => {
    if (paramSubject) setSubjectId(paramSubject);
    if (paramModule) setModuleNumber(paramModule);
  }, [paramSubject, paramModule]);

  useEffect(() => {
    if (user?.section && !section) setSection(user.section);
  }, [user, section]);

  const loadMyContributions = useCallback(async () => {
    if (!user) return;
    const cachedMine = getCachedNotes({ contributorId: user.id }, user.id);
    const cachedStats = getCachedStats(user.id);
    if (cachedMine) {
      setMyNotes(cachedMine.notes);
      setLoadingMine(false);
    } else {
      setLoadingMine(true);
    }
    if (cachedStats) setStats(cachedStats.stats);

    const [notesRes, statsRes] = await Promise.all([
      fetchNotes(
        { contributorId: user.id },
        { forceRefresh: Boolean(cachedMine?.needsRefresh), userId: user.id },
      ),
      fetchStats({ forceRefresh: Boolean(cachedStats?.needsRefresh), userId: user.id }),
    ]);
    setLoadingMine(false);
    if (notesRes.ok) setMyNotes(notesRes.notes);
    if (statsRes) setStats(statsRes);
  }, [user]);

  useEffect(() => {
    loadMyContributions();
  }, [loadMyContributions]);

  const activeSubject = subjects.find((s) => s.id === subjectId);
  const fileError = errors.find((e) => e.fieldId === "contrib-dropzone")?.message;

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setUploaded(null);
    const errs: FormErrorItem[] = [];
    if (!subjectId) errs.push({ fieldId: "contrib-subject", message: "Please select a subject." });
    if (!moduleNumber) errs.push({ fieldId: "contrib-module", message: "Please select a module or experiment." });
    if (topic.trim().length < 3) {
      errs.push({ fieldId: "contrib-topic", message: "Enter a topic title (at least 3 characters)." });
    }
    if (!section) errs.push({ fieldId: "contrib-section", message: "Please select your section." });
    if (!file) errs.push({ fieldId: "contrib-dropzone", message: "Attach a .pdf file to upload." });

    setErrors(errs);
    if (errs.length > 0 || !file) return;

    setBusy(true);
    setUploadPhase("uploading");
    setUploadProgress(0);

    const res = await uploadNote(
      {
        subjectId,
        moduleNumber,
        topic: topic.trim(),
        section,
        description: description.trim(),
        sourceText: sourceText.trim(),
        file,
      },
      (pct) => setUploadProgress(pct),
    );

    if (!res.ok) {
      setBusy(false);
      setUploadPhase("idle");
      setUploadProgress(0);
      setErrors([{ message: res.error }]);
      return;
    }

    let finalNote = res.note;

    if (autoVerify) {
      setUploadPhase("analyzing");
      const aiRes = await analyzeNote(res.note.id);
      if (aiRes.ok) {
        finalNote = aiRes.note;
        if (aiRes.warning) {
          showToast(`Saved to backend. ${aiRes.warning}`, "warning");
        } else {
          showToast("PDF stored in backend & AI verification completed.", "success");
        }
      } else {
        showToast("PDF stored in backend (AI verification can be run in AI Desk).", "warning");
      }
    } else {
      showToast("PDF uploaded and stored in FastAPI backend.", "success");
    }

    setBusy(false);
    setUploadPhase("idle");
    setUploadProgress(0);
    setUploaded(finalNote);
    setTopic("");
    setDescription("");
    setSourceText("");
    setModuleNumber("");
    setFile(null);
    setErrors([]);
    await loadMyContributions();
  };

  const confirmDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    const res = await deleteNote(deleteTarget.id);
    setDeleting(false);
    if (res.ok) {
      if (uploaded?.id === deleteTarget.id) setUploaded(null);
      showToast("Contribution removed from backend.", "success");
      setDeleteTarget(null);
      await loadMyContributions();
    } else {
      showToast(res.error, "danger");
    }
  };

  return (
    <AppShell title="Contribute Notes">
      <PageEnter className="space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border pb-5">
          <div>
            <AnimatedHeadline
              as="h1"
              scrollTriggered={false}
              text="Contribute Notes"
              className="font-display text-3xl font-bold text-fg"
            />
            <p className="mt-1 text-sm text-fg-muted">
              Any student across CSE 1–5 can contribute PDF notes. Uploads are stored on the FastAPI backend and
              reflected across the batch library.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2.5">
            {stats && (
              <span className="rounded-full border border-border bg-surface px-3 py-1.5 text-xs font-medium text-fg-muted">
                Backend archive: <strong className="tabular-nums text-fg">{stats.totalNotes}</strong> notes (
                <strong className="tabular-nums text-primary">{stats.myContributions}</strong> yours)
              </span>
            )}
            <Link
              href="/library"
              className="rounded-lg border border-border bg-surface px-4 py-2 text-sm font-medium text-fg hover:bg-sunken"
            >
              View Notes Library
            </Link>
          </div>
        </div>

        <div className="grid items-start gap-6 lg:grid-cols-[1.35fr_1fr]">
          <section className="rounded-xl border border-border bg-surface p-6 shadow-xs">
            <div className="mb-4">
              <h2 className="font-display text-xl font-bold text-fg">Submit Study Material</h2>
              <p className="mt-0.5 text-xs text-fg-muted">
                Uploaded PDFs are extracted with PyMuPDF, indexed in Supabase PostgreSQL, and original files are stored in Hugging Face object storage.
              </p>
            </div>

            {uploaded && (
              <div className="mb-5 rounded-xl border border-success/35 bg-success-soft p-4 text-sm text-fg">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="flex items-start gap-2.5 text-success">
                    <CheckCircle2 className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
                    <div>
                      <strong>Stored in Backend!</strong> &ldquo;{uploaded.topic}&rdquo; saved under{" "}
                      {uploaded.subjectName} (Module {uploaded.moduleNumber}, {uploaded.contributorSection}).
                    </div>
                  </div>
                  <StatusBadge status={uploaded.aiStatus} />
                </div>

                {uploaded.aiReview?.summary && (
                  <p className="mt-2.5 rounded-lg border border-border bg-surface/90 px-3 py-2 text-xs text-fg-muted">
                    <strong className="text-fg">AI Summary:</strong> {uploaded.aiReview.summary}
                  </p>
                )}

                {uploaded.extractedPdfText ? (
                  <details className="mt-2.5 rounded-lg border border-border bg-surface/90 px-3 py-2 text-xs">
                    <summary className="cursor-pointer font-semibold text-fg">
                      Extracted PDF Text Preview ({uploaded.extractedPdfText.length.toLocaleString()} chars indexed)
                    </summary>
                    <p className="mt-2 max-h-32 overflow-y-auto whitespace-pre-wrap font-mono text-[11px] leading-relaxed text-fg-muted">
                      {uploaded.extractedPdfText.slice(0, 600)}
                      {uploaded.extractedPdfText.length > 600 ? "…" : ""}
                    </p>
                  </details>
                ) : (
                  <p className="mt-2 text-xs text-fg-muted">
                    PDF saved cleanly ({formatFileSize(uploaded.fileSizeBytes)}). No selectable text found (scanned PDF
                    or formula-only pages).
                  </p>
                )}

                <div className="mt-3 flex flex-wrap gap-2 text-xs">
                  <button
                    type="button"
                    onClick={() => setPreviewNote(uploaded)}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-surface px-3 py-1.5 font-medium text-fg hover:bg-sunken"
                  >
                    <Eye className="size-3.5" aria-hidden="true" />
                    Preview PDF
                  </button>
                  <button
                    type="button"
                    onClick={async () => {
                      const res = await downloadPdf(uploaded.id, uploaded.fileName);
                      if (!res.ok) showToast(res.error || "Download failed.", "danger");
                    }}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-surface px-3 py-1.5 font-medium text-fg hover:bg-sunken"
                  >
                    <Download className="size-3.5" aria-hidden="true" />
                    Download Original
                  </button>
                  <Link
                    href={`/ai-desk?noteId=${encodeURIComponent(uploaded.id)}`}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-primary px-3 py-1.5 font-bold text-on-primary"
                  >
                    <Sparkles className="size-3.5" aria-hidden="true" />
                    Open in AI Desk
                  </Link>
                  <Link
                    href={`/library?subject=${encodeURIComponent(uploaded.subjectId)}`}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-surface px-3 py-1.5 font-medium text-fg hover:bg-sunken"
                  >
                    View in Library
                  </Link>
                </div>
              </div>
            )}

            <div className="mb-4">
              <FormErrorSummary errors={errors} />
            </div>

            <form onSubmit={handleSubmit} noValidate className="space-y-4">
              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <label htmlFor="contrib-subject" className="mb-1 block text-xs font-bold text-fg">
                    Subject
                  </label>
                  <SubjectSelect
                    id="contrib-subject"
                    subjects={subjects}
                    value={subjectId}
                    onChange={(val) => {
                      setSubjectId(val);
                      setModuleNumber("");
                    }}
                    required
                  />
                </div>
                <div>
                  <label htmlFor="contrib-module" className="mb-1 block text-xs font-bold text-fg">
                    Module / Experiment
                  </label>
                  <select
                    id="contrib-module"
                    value={moduleNumber}
                    onChange={(e) => setModuleNumber(e.target.value)}
                    disabled={!activeSubject}
                    className="w-full rounded-lg border border-border bg-surface px-3 py-2 text-sm text-fg focus:border-primary focus:outline-none disabled:opacity-60"
                  >
                    <option value="">{activeSubject ? "Select module..." : "Select subject first..."}</option>
                    {activeSubject?.modules.map((m) => (
                      <option key={m.number} value={String(m.number)}>
                        Module {m.number}: {m.title}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <label htmlFor="contrib-topic" className="mb-1 block text-xs font-bold text-fg">
                    Topic Name
                  </label>
                  <input
                    id="contrib-topic"
                    type="text"
                    value={topic}
                    onChange={(e) => setTopic(e.target.value)}
                    placeholder="e.g. Thevenin's Theorem & Load Matching"
                    className="w-full rounded-lg border border-border bg-surface px-3 py-2 text-sm text-fg focus:border-primary focus:outline-none"
                  />
                </div>
                <div>
                  <label htmlFor="contrib-section" className="mb-1 block text-xs font-bold text-fg">
                    Section
                  </label>
                  <select
                    id="contrib-section"
                    value={section}
                    onChange={(e) => setSection(e.target.value)}
                    className="w-full rounded-lg border border-border bg-surface px-3 py-2 text-sm text-fg focus:border-primary focus:outline-none"
                  >
                    <option value="">Select section...</option>
                    {SECTIONS.map((s) => (
                      <option key={s} value={s}>
                        {s}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div>
                <label htmlFor="contrib-desc" className="mb-1 block text-xs font-bold text-fg">
                  Notes Summary / Context (Optional)
                </label>
                <input
                  id="contrib-desc"
                  type="text"
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder="e.g. Handwritten lecture derivations from Tuesday's class"
                  className="w-full rounded-lg border border-border bg-surface px-3 py-2 text-sm text-fg focus:border-primary focus:outline-none"
                />
              </div>

              <div>
                <span className="mb-1 block text-xs font-bold text-fg">Attach PDF File</span>
                <FileDropzone
                  file={file}
                  onFileChange={(incoming) => {
                    setFile(incoming);
                    if (incoming) {
                      setErrors((prev) => prev.filter((err) => err.fieldId !== "contrib-dropzone"));
                    }
                  }}
                  disabled={busy}
                  errorMessage={fileError}
                />
              </div>

              <div>
                <label htmlFor="contrib-snippet" className="mb-1 block text-xs font-bold text-fg">
                  Key Excerpt / Formulas (Optional)
                </label>
                <textarea
                  id="contrib-snippet"
                  rows={3}
                  value={sourceText}
                  onChange={(e) => setSourceText(e.target.value)}
                  placeholder="Optional key text or equations (helpful for scanned/handwritten PDFs)."
                  className="w-full rounded-lg border border-border bg-surface px-3 py-2 text-sm text-fg focus:border-primary focus:outline-none"
                />
              </div>

              <label className="flex cursor-pointer items-center gap-2.5 rounded-lg border border-border bg-bg px-3.5 py-2.5 text-xs text-fg">
                <input
                  type="checkbox"
                  checked={autoVerify}
                  onChange={(e) => setAutoVerify(e.target.checked)}
                  disabled={busy}
                  className="size-4 accent-primary"
                />
                <span>
                  <strong>Run AI verification immediately</strong> after saving to the backend
                </span>
              </label>

              {busy && (
                <div className="space-y-1.5 rounded-lg border border-border bg-bg p-3">
                  <div className="flex items-center justify-between text-xs font-medium text-fg">
                    <span>
                      {uploadPhase === "analyzing"
                        ? "Saved to backend · Running AI verification…"
                        : "Uploading PDF to FastAPI backend…"}
                    </span>
                    <span className="font-mono tabular-nums text-primary">
                      {uploadPhase === "analyzing" ? "100%" : `${uploadProgress}%`}
                    </span>
                  </div>
                  <div className="h-2 w-full overflow-hidden rounded-full bg-sunken">
                    <div
                      className="h-full rounded-full bg-primary transition-all duration-200"
                      style={{ width: `${uploadPhase === "analyzing" ? 100 : uploadProgress}%` }}
                    />
                  </div>
                </div>
              )}

              <button
                type="submit"
                disabled={busy}
                className="flex w-full items-center justify-center gap-2 rounded-lg bg-primary px-4 py-2.5 text-sm font-bold text-on-primary transition-opacity hover:opacity-90 disabled:opacity-50"
              >
                <Upload className="size-4" aria-hidden="true" />
                {busy
                  ? uploadPhase === "analyzing"
                    ? "Running AI Verification..."
                    : `Uploading PDF (${uploadProgress}%)...`
                  : "Upload & Contribute Notes"}
              </button>
            </form>
          </section>

          <aside className="space-y-4">
            <div className="rounded-xl border border-border bg-surface p-5 shadow-xs">
              <h2 className="font-display text-lg font-bold text-fg">How Verification Works</h2>
              <div className="mt-3.5 space-y-3.5 text-xs leading-relaxed text-fg-muted">
                <div className="flex gap-2.5">
                  <span className="grid size-7 shrink-0 place-items-center rounded-md bg-primary-soft text-primary">
                    <FileText className="size-3.5" aria-hidden="true" />
                  </span>
                  <div>
                    <p className="font-bold text-fg">1. PyMuPDF Text Extraction</p>
                    <p>Uploaded PDFs are validated, sanitized, and parsed automatically into searchable module context.</p>
                  </div>
                </div>
                <div className="flex gap-2.5">
                  <span className="grid size-7 shrink-0 place-items-center rounded-md bg-indigo-soft text-indigo">
                    <Sparkles className="size-3.5" aria-hidden="true" />
                  </span>
                  <div>
                    <p className="font-bold text-fg">2. Three-Outcome AI Review</p>
                    <p>Submissions receive Verified, Correction Suggested, or Needs Review with textbook guidance.</p>
                  </div>
                </div>
                <div className="flex gap-2.5">
                  <span className="grid size-7 shrink-0 place-items-center rounded-md bg-teal-soft text-teal">
                    <Lock className="size-3.5" aria-hidden="true" />
                  </span>
                  <div>
                    <p className="font-bold text-fg">3. Original File Always Preserved</p>
                    <p>Rectified study notes never overwrite your source PDF — classmates can always download the original.</p>
                  </div>
                </div>
              </div>
            </div>

            <div className="rounded-xl border border-border bg-surface p-5 shadow-xs">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <h2 className="font-display text-lg font-bold text-fg">Your Uploads</h2>
                  <p className="text-xs text-fg-muted">Records in Supabase · PDFs in Hugging Face</p>
                </div>
                <span className="rounded-full bg-sunken px-2.5 py-0.5 font-mono text-xs font-semibold tabular-nums text-fg">
                  {myNotes.length}
                </span>
              </div>

              {loadingMine ? (
                <div className="mt-4 space-y-2.5">
                  <div className="h-16 animate-pulse rounded-lg bg-bg" />
                  <div className="h-16 animate-pulse rounded-lg bg-bg" />
                </div>
              ) : myNotes.length === 0 ? (
                <p className="mt-4 rounded-lg border border-dashed border-border-strong bg-bg p-4 text-center text-xs text-fg-muted">
                  Your uploaded PDFs will appear here immediately after submission.
                </p>
              ) : (
                <div className="mt-4 space-y-2.5">
                  {myNotes.slice(0, 6).map((n) => (
                    <div key={n.id} className="rounded-lg border border-border bg-bg p-3">
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <p className="truncate text-xs font-bold text-fg">{n.topic}</p>
                          <p className="mt-0.5 truncate text-[11px] text-fg-muted">
                            {n.subjectCode} · Mod {n.moduleNumber} · {formatFileSize(n.fileSizeBytes)} ·{" "}
                            {formatDate(n.createdAt)}
                          </p>
                        </div>
                        <StatusBadge status={n.aiStatus} />
                      </div>
                      <div className="mt-2.5 flex flex-wrap items-center gap-2 text-[11px]">
                        {n.hasFileOnDisk && (
                          <>
                            <button
                              type="button"
                              onClick={() => setPreviewNote(n)}
                              className="inline-flex items-center gap-1 rounded border border-border bg-surface px-2 py-1 font-medium text-fg hover:bg-sunken"
                            >
                              <Eye className="size-3" aria-hidden="true" />
                              Preview
                            </button>
                            <button
                              type="button"
                              onClick={async () => {
                                const res = await downloadPdf(n.id, n.fileName);
                                if (!res.ok) showToast(res.error || "Download failed.", "danger");
                              }}
                              className="inline-flex items-center gap-1 rounded border border-border bg-surface px-2 py-1 font-medium text-fg hover:bg-sunken"
                            >
                              <Download className="size-3" aria-hidden="true" />
                              PDF
                            </button>
                          </>
                        )}
                        <Link
                          href={`/ai-desk?noteId=${encodeURIComponent(n.id)}`}
                          className="inline-flex items-center gap-1 rounded border border-indigo/25 bg-indigo-soft px-2 py-1 font-medium text-indigo hover:opacity-90"
                        >
                          <Sparkles className="size-3" aria-hidden="true" />
                          AI Desk
                        </Link>
                        <button
                          type="button"
                          onClick={() => setDeleteTarget(n)}
                          className="ml-auto inline-flex items-center gap-1 rounded border border-danger/30 bg-danger-soft px-2 py-1 font-medium text-danger hover:opacity-85"
                        >
                          <Trash2 className="size-3" aria-hidden="true" />
                          Remove
                        </button>
                      </div>
                    </div>
                  ))}
                  {myNotes.length > 6 && (
                    <Link
                      href="/library?mine=1"
                      className="block pt-1 text-center text-xs font-bold text-primary hover:underline"
                    >
                      View all {myNotes.length} uploads in Library →
                    </Link>
                  )}
                </div>
              )}
            </div>
          </aside>
        </div>
      </PageEnter>

      <PdfPreviewModal note={previewNote} onClose={() => setPreviewNote(null)} />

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

export default function ContributePage() {
  return (
    <Suspense fallback={<div className="p-8 text-sm text-fg-muted">Loading contributor form...</div>}>
      <ContributeContent />
    </Suspense>
  );
}
