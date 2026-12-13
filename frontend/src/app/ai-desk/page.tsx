"use client";

import { AnimatePresence, motion } from "motion/react";
import { Download, FileDown, Sparkles } from "lucide-react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Suspense, useCallback, useEffect, useState } from "react";
import { AppShell } from "@/components/AppShell";
import { useAuth } from "@/components/AuthContext";
import { StatusBadge } from "@/components/StatusBadge";
import { useToast } from "@/components/ToastProvider";
import { AnimatedHeadline } from "@/components/TypeMotion";
import { AnimatedCategoryTabs, PageEnter } from "@/components/WorkspaceMotion";
import {
  analyzeNote,
  downloadPdf,
  downloadModulePdf,
  fetchNoteById,
  fetchNotes,
  fetchSubjects,
  getCachedNotes,
  synthesizeModule,
} from "@/lib/api";
import type { NoteContribution, Subject } from "@/lib/subjects";
import { downloadBlob, formatDate, formatFileSize } from "@/lib/utils";

function AiDeskContent() {
  const { user } = useAuth();
  const { showToast } = useToast();
  const searchParams = useSearchParams();
  const requestedId = searchParams.get("noteId") || "";

  const [notes, setNotes] = useState<NoteContribution[]>([]);
  const [subjects, setSubjects] = useState<Subject[]>([]);
  const [selectedId, setSelectedId] = useState("");
  const [selectedNote, setSelectedNote] = useState<NoteContribution | null>(null);
  const [analyzing, setAnalyzing] = useState(false);
  const [deskTab, setDeskTab] = useState<"inspect" | "synthesize">(requestedId ? "inspect" : "synthesize");

  const [synthBusyKey, setSynthBusyKey] = useState("");
  const [synthOutput, setSynthOutput] = useState<{
    subjectId: string;
    subjectName: string;
    moduleNumber: number;
    mode: string;
    markdown: string;
    documentId: string;
    fileName: string;
  } | null>(null);

  const refreshAll = useCallback(async () => {
    if (!user) return;
    const cachedNotes = getCachedNotes({}, user.id);
    if (cachedNotes) {
      setNotes(cachedNotes.notes);
      setSelectedId((prev) => {
        if (requestedId && cachedNotes.notes.some((n) => n.id === requestedId)) return requestedId;
        if (prev && cachedNotes.notes.some((n) => n.id === prev)) return prev;
        return cachedNotes.notes[0]?.id ?? "";
      });
    }
    const [notesRes, subs] = await Promise.all([
      fetchNotes({}, { forceRefresh: Boolean(cachedNotes?.needsRefresh), userId: user.id }),
      fetchSubjects(),
    ]);
    setSubjects(subs);
    if (notesRes.ok) {
      setNotes(notesRes.notes);
      setSelectedId((prev) => {
        if (requestedId && notesRes.notes.some((n) => n.id === requestedId)) return requestedId;
        if (prev && notesRes.notes.some((n) => n.id === prev)) return prev;
        return notesRes.notes[0]?.id ?? "";
      });
    }
  }, [user, requestedId]);

  useEffect(() => {
    refreshAll();
  }, [refreshAll]);

  useEffect(() => {
    if (!selectedId) {
      setSelectedNote(null);
      return;
    }
    fetchNoteById(selectedId).then((res) => {
      if (res.ok) setSelectedNote(res.note);
    });
  }, [selectedId]);

  const handleAnalyze = async () => {
    if (!selectedNote) return;
    setAnalyzing(true);
    const res = await analyzeNote(selectedNote.id);
    setAnalyzing(false);
    if (!res.ok) {
      showToast(res.error, "danger");
      return;
    }
    setSelectedNote(res.note);
    setNotes((prev) => prev.map((n) => (n.id === res.note.id ? res.note : n)));
    if (res.warning) {
      showToast(res.warning, "warning");
    } else {
      showToast("Backend AI analysis completed.", "success");
    }
  };

  const handleSynthesize = async (subId: string, modNum: number) => {
    const key = `${subId}-${modNum}`;
    setSynthBusyKey(key);
    const res = await synthesizeModule(subId, modNum);
    setSynthBusyKey("");
    if (!res.ok) {
      showToast(res.error, "danger");
      return;
    }
    if (res.warning) showToast(res.warning, "warning");
    setSynthOutput({
      subjectId: res.subjectId,
      subjectName: res.subjectName,
      moduleNumber: res.moduleNumber,
      mode: res.mode,
      markdown: res.synthesizedMarkdown,
      documentId: res.document.id,
      fileName: res.document.fileName,
    });
  };

  const downloadAiNote = () => {
    if (!selectedNote?.aiReview) return;
    const slug = selectedNote.topic.toLowerCase().replace(/[^a-z0-9]+/g, "-");
    const md = [
      `# ${selectedNote.topic}`,
      "",
      `- **Subject:** ${selectedNote.subjectName} (${selectedNote.subjectCode})`,
      `- **Module:** ${selectedNote.moduleNumber} — ${selectedNote.moduleTitle}`,
      `- **Contributor:** ${selectedNote.contributorName} (${selectedNote.contributorSection})`,
      `- **AI Status:** ${selectedNote.aiStatus}`,
      "",
      "## Summary",
      selectedNote.aiReview.summary || "",
      "",
      "## Rectification / Notes",
      selectedNote.aiReview.rectificationNote || "",
      "",
      selectedNote.aiReview.synthesizedTopicNote
        ? `## Study Note\n${selectedNote.aiReview.synthesizedTopicNote}\n`
        : "",
      "## References",
      ...(selectedNote.aiReview.references || []).map((r) => `- ${r}`),
    ].join("\n");
    downloadBlob(md, `${slug}-ai-verified.md`, "text/markdown;charset=utf-8");
  };

  return (
    <AppShell title="AI Study Desk">
      <PageEnter className="space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border pb-5">
          <div>
            <AnimatedHeadline
              as="h1"
              scrollTriggered={false}
              text="AI Study Desk"
              className="font-display text-3xl font-bold text-fg"
            />
            <p className="mt-1 text-sm text-fg-muted">
              Combine the student contributions for a completed module into one faculty-reviewed academic guide.
            </p>
          </div>
          <Link
            href="/library"
            className="rounded-lg border border-border bg-surface px-4 py-2 text-sm font-bold text-fg transition-colors hover:bg-sunken"
          >
            Review Contributions
          </Link>
        </div>

        <AnimatedCategoryTabs
          ariaLabel="AI Desk view"
          layoutId="aiDeskWorkspaceTabs"
          value={deskTab}
          onChange={setDeskTab}
          options={[
            { value: "inspect", label: "Individual Note Analysis", count: notes.length },
            { value: "synthesize", label: "Module Synthesis Map", count: subjects.length },
          ]}
        />

        <AnimatePresence mode="wait">
          {deskTab === "inspect" ? (
            <motion.section
              key="inspect-tab"
              initial={{ opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -6 }}
              transition={{ duration: 0.18 }}
              className="rounded-xl border border-border bg-surface p-5 shadow-xs"
            >
          <h2 className="font-display text-xl font-bold text-fg">Inspect a Submitted Note</h2>
          <p className="mt-0.5 text-xs text-fg-muted">
            AI keys remain strictly server-side in FastAPI; original student PDFs are always preserved unmodified.
          </p>

          {notes.length === 0 ? (
            <div className="mt-4 rounded-xl border border-dashed border-border-strong bg-bg p-8 text-center">
              <p className="font-display text-base font-bold text-fg">No contributions to inspect yet</p>
              <p className="mt-1 text-xs text-fg-muted">
                Upload a PDF note first so FastAPI + PyMuPDF can extract text and verify accuracy.
              </p>
              <Link
                href="/contribute"
                className="mt-4 inline-block rounded-lg bg-primary px-4 py-2 text-xs font-bold text-on-primary"
              >
                Contribute Notes
              </Link>
            </div>
          ) : (
            <div className="mt-4 space-y-4">
              <div>
                <label htmlFor="ai-note-select" className="mb-1 block text-xs font-bold text-fg">
                  Select Contribution
                </label>
                <select
                  id="ai-note-select"
                  value={selectedId}
                  onChange={(e) => setSelectedId(e.target.value)}
                  className="w-full rounded-lg border border-border bg-surface px-3 py-2 text-sm text-fg focus:border-primary focus:outline-none"
                >
                  {notes.map((n) => (
                    <option key={n.id} value={n.id}>
                      {n.subjectCode}, Module {n.moduleNumber}, {n.topic} ({n.contributorSection})
                    </option>
                  ))}
                </select>
              </div>

              {selectedNote && (
                <div className="rounded-xl border border-border bg-chrome/45 p-5">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div>
                      <div className="mb-1.5 flex flex-wrap gap-2">
                        <span className="rounded-md border border-primary/20 bg-primary-soft px-2 py-0.5 font-mono text-xs font-bold text-primary">
                          {selectedNote.subjectCode}
                        </span>
                        <span className="rounded-full border border-border bg-surface px-2.5 py-0.5 text-xs font-medium text-fg-muted">
                          Module {selectedNote.moduleNumber}: {selectedNote.moduleTitle}
                        </span>
                        <span className="rounded-full border border-teal/20 bg-teal-soft px-2.5 py-0.5 font-mono text-xs font-medium text-teal">
                          {selectedNote.contributorSection}
                        </span>
                      </div>
                      <h3 className="font-display text-xl font-bold text-fg">{selectedNote.topic}</h3>
                      <p className="mt-0.5 text-xs text-fg-subtle">
                        Uploaded by {selectedNote.contributorName} ({selectedNote.contributorStudentId}),{" "}
                        {formatDate(selectedNote.createdAt)}
                      </p>
                    </div>
                    <StatusBadge status={selectedNote.aiStatus} />
                  </div>

                  {!selectedNote.aiReview ? (
                    <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-info/30 bg-info-soft p-3.5 text-xs text-info">
                      <span>
                        <strong>Pending AI Analysis:</strong> Run backend verification to check concepts and formulas.
                      </span>
                      <button
                        type="button"
                        disabled={analyzing}
                        onClick={handleAnalyze}
                        className="inline-flex items-center gap-1.5 rounded-lg bg-primary px-3.5 py-2 font-bold text-on-primary disabled:opacity-50"
                      >
                        <Sparkles className="size-3.5" aria-hidden="true" />
                        {analyzing ? "Analyzing..." : "Run Backend AI Analysis"}
                      </button>
                    </div>
                  ) : (
                    <div className="mt-4 grid gap-4 md:grid-cols-2">
                      <div className="flex flex-col justify-between rounded-xl border border-border bg-surface p-4">
                        <div>
                          <div className="mb-2 flex items-center justify-between">
                            <span className="text-xs font-bold text-fg">
                              Original Submission (Preserved)
                            </span>
                            <span className="rounded-full bg-sunken px-2 py-0.5 text-[11px] font-medium text-fg-muted">
                              Unmodified Source
                            </span>
                          </div>
                          <p className="text-xs text-fg-muted">
                            File: <strong className="text-fg">{selectedNote.fileName}</strong> (
                            {formatFileSize(selectedNote.fileSizeBytes)})
                          </p>
                          <p className="mt-2 whitespace-pre-wrap text-xs leading-relaxed text-fg-muted">
                            {selectedNote.aiReview.sourcePreview}
                          </p>
                        </div>
                        {selectedNote.hasFileOnDisk && (
                          <button
                            type="button"
                            onClick={async () => {
                              const res = await downloadPdf(selectedNote.id, selectedNote.fileName);
                              if (!res.ok) showToast(res.error || "Download failed.", "danger");
                            }}
                            className="mt-4 inline-flex w-fit items-center gap-1.5 rounded-lg border border-border bg-bg px-3 py-1.5 text-xs font-medium text-fg hover:bg-sunken"
                          >
                            <Download className="size-3.5" aria-hidden="true" />
                            Download Original PDF
                          </button>
                        )}
                      </div>

                      <div className="flex flex-col justify-between rounded-xl border border-indigo/25 bg-surface p-4 shadow-xs">
                        <div>
                          <div className="mb-2 flex items-center justify-between gap-2">
                            <span className="text-xs font-bold text-indigo">
                              AI Verification &amp; Rectified Output
                            </span>
                            <StatusBadge status={selectedNote.aiStatus} />
                          </div>
                          <p className="text-xs leading-relaxed text-fg">{selectedNote.aiReview.summary}</p>
                          <p className="mt-2 text-xs leading-relaxed text-fg-muted">
                            <strong className="text-fg">Rectification / Action:</strong>{" "}
                            {selectedNote.aiReview.rectificationNote}
                          </p>
                          <div className="mt-3 text-xs text-fg-subtle">
                            <strong>References ({selectedNote.aiReview.mode}):</strong>
                            <ul className="mt-1 list-disc space-y-0.5 pl-4">
                              {(selectedNote.aiReview.references || []).map((r, i) => (
                                <li key={i}>{r}</li>
                              ))}
                            </ul>
                          </div>
                        </div>

                        <div className="mt-4 flex flex-wrap gap-2">
                          <button
                            type="button"
                            disabled={analyzing}
                            onClick={handleAnalyze}
                            className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-bg px-3 py-1.5 text-xs font-medium text-fg hover:bg-sunken disabled:opacity-50"
                          >
                            <Sparkles className="size-3.5" aria-hidden="true" />
                            {analyzing ? "Analyzing..." : "Re-run Analysis"}
                          </button>
                          <button
                            type="button"
                            onClick={downloadAiNote}
                            className="inline-flex items-center gap-1.5 rounded-lg bg-primary px-3 py-1.5 text-xs font-bold text-on-primary"
                          >
                            <FileDown className="size-3.5" aria-hidden="true" />
                            Download AI Note (.md)
                          </button>
                        </div>
                      </div>
                    </div>
                  )}
                </div>
              )}
            </div>
          )}
            </motion.section>
          ) : (
            <motion.section
              key="synthesize-tab"
              initial={{ opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -6 }}
              transition={{ duration: 0.18 }}
              className="rounded-xl border border-border bg-surface p-5 shadow-xs"
            >
          <h2 className="font-display text-xl font-bold text-fg">Module-Wise Synthesis Map</h2>
          <p className="mt-0.5 text-xs text-fg-muted">
            Merge all uploaded contributions for a selected subject and module into one unified study document.
          </p>

          <div className="mt-4 overflow-x-auto">
            <table className="w-full border-collapse text-left text-xs">
              <thead>
                <tr className="border-b border-border bg-chrome text-fg-subtle">
                  <th className="px-3 py-2.5 font-bold">Subject</th>
                  <th className="px-3 py-2.5 font-bold">Module / Unit</th>
                  <th className="px-3 py-2.5 font-bold">Submissions</th>
                  <th className="px-3 py-2.5 font-bold">Sections</th>
                  <th className="px-3 py-2.5 font-bold">Action</th>
                </tr>
              </thead>
              <tbody>
                {subjects.flatMap((sub) =>
                  sub.modules.map((mod) => {
                    const matches = notes.filter((n) => n.subjectId === sub.id && n.moduleNumber === mod.number);
                    const secs = Array.from(new Set(matches.map((m) => m.contributorSection)));
                    const key = `${sub.id}-${mod.number}`;
                    return (
                      <tr key={key} className="border-b border-border/60">
                        <td className="px-3 py-2.5">
                          <span className="mr-1.5 rounded-md border border-primary/20 bg-primary-soft px-1.5 py-0.5 font-mono text-[11px] font-bold text-primary">
                            {sub.code}
                          </span>
                          <span className="font-medium text-fg">{sub.shortName}</span>
                        </td>
                        <td className="px-3 py-2.5 text-fg-muted">
                          Module {mod.number}: {mod.title}
                        </td>
                        <td className="px-3 py-2.5 font-mono text-fg">{matches.length}</td>
                        <td className="px-3 py-2.5 text-fg-muted">{secs.length ? secs.join(", ") : "None yet"}</td>
                        <td className="px-3 py-2.5">
                          <button
                            type="button"
                            disabled={synthBusyKey === key}
                            onClick={() => handleSynthesize(sub.id, mod.number)}
                            className="rounded-md border border-border bg-bg px-2.5 py-1 font-medium text-fg hover:bg-sunken disabled:opacity-50"
                          >
                            {synthBusyKey === key ? "Merging..." : "Synthesize"}
                          </button>
                        </td>
                      </tr>
                    );
                  }),
                )}
              </tbody>
            </table>
          </div>

          {synthOutput && (
            <div className="mt-5 rounded-xl border border-border bg-bg p-4">
              <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                <strong className="font-display text-base text-fg">
                  Module Synthesis ({synthOutput.subjectName}, Module {synthOutput.moduleNumber}) · Draft for faculty review
                </strong>
                <div className="flex items-center gap-2">
                  <span className="rounded-full border border-indigo/25 bg-indigo-soft px-2.5 py-0.5 font-mono text-xs font-medium text-indigo">
                    {synthOutput.mode}
                  </span>
                  <button
                    type="button"
                    onClick={async () => {
                      const result = await downloadModulePdf(synthOutput.documentId, synthOutput.fileName);
                      if (!result.ok) showToast(result.error || "PDF download failed.", "danger");
                    }}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-primary px-3 py-1.5 text-xs font-bold text-on-primary"
                  >
                    <FileDown className="size-3.5" aria-hidden="true" />
                    Download Final PDF
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      downloadBlob(
                        synthOutput.markdown,
                        `${synthOutput.subjectId}-module-${synthOutput.moduleNumber}-guide.md`,
                        "text/markdown;charset=utf-8",
                      )
                    }
                    className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-bg px-3 py-1.5 text-xs font-medium text-fg"
                  >
                    Download Source (.md)
                  </button>
                </div>
              </div>
              <pre className="max-h-96 overflow-auto whitespace-pre-wrap rounded-lg border border-border bg-bg p-4 font-mono text-xs leading-relaxed text-fg">
                {synthOutput.markdown}
              </pre>
            </div>
          )}
            </motion.section>
          )}
        </AnimatePresence>
      </PageEnter>
    </AppShell>
  );
}

export default function AiDeskPage() {
  return (
    <Suspense fallback={<div className="p-8 text-sm text-fg-muted">Loading AI Study Desk...</div>}>
      <AiDeskContent />
    </Suspense>
  );
}
