"use client";

import { CheckCircle2, FileText, Lock, Sparkles, Upload } from "lucide-react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Suspense, useEffect, useState, type FormEvent } from "react";
import { AppShell } from "@/components/AppShell";
import { useAuth } from "@/components/AuthContext";
import { FileDropzone } from "@/components/FileDropzone";
import { FormErrorSummary, type FormErrorItem } from "@/components/FormErrorSummary";
import { SubjectSelect } from "@/components/SubjectSelect";
import { useToast } from "@/components/ToastProvider";
import { AnimatedHeadline } from "@/components/TypeMotion";
import { PageEnter } from "@/components/WorkspaceMotion";
import { fetchSubjects, uploadNote } from "@/lib/api";
import { SECTIONS, type NoteContribution, type Subject } from "@/lib/subjects";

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

  const [busy, setBusy] = useState(false);
  const [errors, setErrors] = useState<FormErrorItem[]>([]);
  const [uploaded, setUploaded] = useState<NoteContribution | null>(null);

  useEffect(() => {
    fetchSubjects().then(setSubjects);
  }, []);

  useEffect(() => {
    if (user?.section && !section) setSection(user.section);
  }, [user, section]);

  const activeSubject = subjects.find((s) => s.id === subjectId);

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
    const res = await uploadNote({
      subjectId,
      moduleNumber,
      topic: topic.trim(),
      section,
      description: description.trim(),
      sourceText: sourceText.trim(),
      file,
    });
    setBusy(false);

    if (!res.ok) {
      setErrors([{ message: res.error }]);
      return;
    }

    setUploaded(res.note);
    setTopic("");
    setDescription("");
    setSourceText("");
    setModuleNumber("");
    setFile(null);
    setErrors([]);
    showToast("PDF uploaded to FastAPI backend.", "success");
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
              Any student across CSE 1–5 can contribute PDF notes. AI verifies content and preserves your original upload.
            </p>
          </div>
          <Link
            href="/library"
            className="rounded-lg border border-border bg-surface px-4 py-2 text-sm font-medium text-fg hover:bg-sunken"
          >
            View Notes Library
          </Link>
        </div>

        <div className="grid items-start gap-6 lg:grid-cols-[1.35fr_1fr]">
          <section className="rounded-xl border border-border bg-surface p-6 shadow-xs">
            <div className="mb-4">
              <h2 className="font-display text-xl font-bold text-fg">Submit Study Material</h2>
              <p className="mt-0.5 text-xs text-fg-muted">
                Uploaded PDFs are extracted with PyMuPDF and stored under <code className="font-mono">backend/uploads/</code>.
              </p>
            </div>

            {uploaded && (
              <div className="mb-4 flex items-start gap-2.5 rounded-lg border border-success/30 bg-success-soft p-3.5 text-sm text-success">
                <CheckCircle2 className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
                <div>
                  <strong>Uploaded!</strong> &ldquo;{uploaded.topic}&rdquo; saved under {uploaded.subjectName} (Module{" "}
                  {uploaded.moduleNumber}).{" "}
                  <Link href={`/ai-desk?noteId=${encodeURIComponent(uploaded.id)}`} className="font-bold underline">
                    Analyze in AI Desk
                  </Link>{" "}
                  or{" "}
                  <Link href="/library" className="font-bold underline">
                    open Library
                  </Link>
                  .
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
                <FileDropzone file={file} onFileChange={setFile} disabled={busy} />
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

              <button
                type="submit"
                disabled={busy}
                className="flex w-full items-center justify-center gap-2 rounded-lg bg-primary px-4 py-2.5 text-sm font-bold text-on-primary transition-opacity hover:opacity-90 disabled:opacity-50"
              >
                <Upload className="size-4" aria-hidden="true" />
                {busy ? "Uploading PDF..." : "Submit Notes for AI Verification"}
              </button>
            </form>
          </section>

          <aside className="space-y-4">
            <div className="rounded-xl border border-border bg-surface p-5 shadow-xs">
              <h2 className="font-display text-lg font-bold text-fg">How Verification Works</h2>
              <div className="mt-3.5 space-y-3.5 text-xs leading-relaxed text-fg-muted">
                <div className="flex gap-2.5">
                  <FileText className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden="true" />
                  <div>
                    <p className="font-bold text-fg">1. PyMuPDF Text Extraction</p>
                    <p>Uploaded PDFs are validated, sanitized, and parsed automatically into searchable module context.</p>
                  </div>
                </div>
                <div className="flex gap-2.5">
                  <Sparkles className="mt-0.5 size-4 shrink-0 text-accent" aria-hidden="true" />
                  <div>
                    <p className="font-bold text-fg">2. Three-Outcome AI Review</p>
                    <p>Submissions receive Verified, Correction Suggested, or Needs Review with textbook guidance.</p>
                  </div>
                </div>
                <div className="flex gap-2.5">
                  <Lock className="mt-0.5 size-4 shrink-0 text-success" aria-hidden="true" />
                  <div>
                    <p className="font-bold text-fg">3. Original File Always Preserved</p>
                    <p>Rectified study notes never overwrite your source PDF — classmates can always download the original.</p>
                  </div>
                </div>
              </div>
            </div>
          </aside>
        </div>
      </PageEnter>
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
