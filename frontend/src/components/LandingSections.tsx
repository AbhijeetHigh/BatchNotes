"use client";

import {
  AnimatePresence,
  motion,
  useMotionValue,
  useReducedMotion,
  useSpring,
} from "motion/react";
import {
  AlertTriangle,
  ArrowUpRight,
  BookOpen,
  CheckCircle2,
  FileCheck2,
  FileText,
  Layers,
  ShieldCheck,
  Sparkles,
} from "lucide-react";
import { useMemo, useState, type PointerEvent, type ReactNode } from "react";
import { AnimatedHeadline, AnimatedTitleSwap } from "@/components/TypeMotion";
import {
  MAKAUT_2026_FALLBACK,
  type AiStatus,
  type Subject,
} from "@/lib/subjects";
import { categoryToneClasses, cn } from "@/lib/utils";

type SubjectCategory = "Theory" | "Practical / Lab" | "Mandatory (Non-Credit)" | "Sessional";

const CATEGORIES: SubjectCategory[] = [
  "Theory",
  "Practical / Lab",
  "Mandatory (Non-Credit)",
  "Sessional",
];

interface SampleVerificationCase {
  status: AiStatus;
  courseCode: string;
  courseName: string;
  moduleLabel: string;
  section: string;
  fileName: string;
  fileSize: string;
  excerpt: string;
  aiSummary: string;
  rectification: string;
  references: string[];
}

const VERIFICATION_SAMPLES: Record<
  Exclude<AiStatus, "Pending AI Analysis">,
  SampleVerificationCase
> = {
  Verified: {
    status: "Verified",
    courseCode: "26-BS-M101",
    courseName: "Mathematics - I",
    moduleLabel: "Module 2: Matrices",
    section: "CSE 2",
    fileName: "eigenvalues_cayley_hamilton_cse2.pdf",
    fileSize: "1.8 MB",
    excerpt:
      "Every square matrix satisfies its own characteristic equation det(A - lambda I) = 0, used here to express inverse powers systematically.",
    aiSummary:
      "Definitions, characteristic polynomial derivation, and worked inverse matrix steps align with Module 2 of 26-BS-M101.",
    rectification: "No mathematical or conceptual corrections required.",
    references: [
      "Higher Engineering Mathematics, B.S. Grewal",
      "MAKAUT 2026 Module 2 Syllabus",
    ],
  },
  "Correction Suggested": {
    status: "Correction Suggested",
    courseCode: "26-ES-EE101",
    courseName: "Basic Electrical and Electronics Engineering",
    moduleLabel: "Module 1: DC Circuits",
    section: "CSE 4",
    fileName: "thevenin_norton_lecture_notes.pdf",
    fileSize: "2.4 MB",
    excerpt:
      "To find Thevenin equivalent resistance across load terminals, keep independent voltage sources closed and independent current sources closed.",
    aiSummary:
      "Clear worked loop-analysis derivations with one terminology error in step 2 of source deactivation.",
    rectification:
      "Independent current sources must be replaced by an open circuit (not closed or shorted) when computing Thevenin resistance; only independent voltage sources are shorted.",
    references: [
      "Basic Electrical Engineering, D.C. Kulshreshtha",
      "MAKAUT BEEE Module 1 DC Circuits",
    ],
  },
  "Needs Review": {
    status: "Needs Review",
    courseCode: "26-BS-PH101",
    courseName: "Physics",
    moduleLabel: "Module 3: Quantum Mechanics",
    section: "CSE 1",
    fileName: "schrodinger_scanned_board_pages.pdf",
    fileSize: "6.1 MB",
    excerpt:
      "Low-contrast camera scan across 9 whiteboard frames covering potential well boundary conditions and normalization integrals.",
    aiSummary:
      "PDF extraction recovered partial equation fragments because the uploaded pages rely heavily on handwritten photography.",
    rectification:
      "Original file remains preserved and downloadable; contributors may optionally attach a typed summary excerpt for clearer indexing.",
    references: [
      "Quantum Physics of Atoms and Molecules, Eisberg",
      "MAKAUT Physics Module 3 Notes Guide",
    ],
  },
};

/** GPU-only 3D tilt container driven by MotionValues with zero per-frame React re-renders. */
function TiltSurface({
  children,
  className,
}: {
  children: ReactNode;
  className?: string;
}) {
  const prefersReduced = useReducedMotion();
  const rawRx = useMotionValue(0);
  const rawRy = useMotionValue(0);
  const rotateX = useSpring(rawRx, { stiffness: 240, damping: 24 });
  const rotateY = useSpring(rawRy, { stiffness: 240, damping: 24 });

  const handleMove = (e: PointerEvent<HTMLDivElement>) => {
    if (prefersReduced || e.pointerType !== "mouse") return;
    const rect = e.currentTarget.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    const px = (e.clientX - rect.left) / rect.width - 0.5;
    const py = (e.clientY - rect.top) / rect.height - 0.5;
    rawRx.set(-py * 5);
    rawRy.set(px * 6);
  };

  const handleLeave = () => {
    rawRx.set(0);
    rawRy.set(0);
  };

  return (
    <div style={{ perspective: 1100 }} className="h-full">
      <motion.div
        onPointerMove={handleMove}
        onPointerLeave={handleLeave}
        style={{ rotateX, rotateY, transformStyle: "preserve-3d" }}
        className={className}
      >
        {children}
      </motion.div>
    </div>
  );
}

export function LandingSyllabusExplorer({ onOpenAuth }: { onOpenAuth: () => void }) {
  const [activeCategory, setActiveCategory] = useState<SubjectCategory>("Theory");
  const filteredSubjects = useMemo(
    () => MAKAUT_2026_FALLBACK.filter((s) => s.category === activeCategory),
    [activeCategory],
  );
  const [selectedSubjectId, setSelectedSubjectId] = useState<string>(MAKAUT_2026_FALLBACK[0].id);

  const selectedSubject: Subject = useMemo(
    () =>
      filteredSubjects.find((s) => s.id === selectedSubjectId) ?? filteredSubjects[0],
    [filteredSubjects, selectedSubjectId],
  );

  const handleCategoryChange = (cat: SubjectCategory) => {
    setActiveCategory(cat);
    const first = MAKAUT_2026_FALLBACK.find((s) => s.category === cat);
    if (first) setSelectedSubjectId(first.id);
  };

  return (
    <motion.section
      id="syllabus"
      initial={{ opacity: 0.25, y: 18 }}
      whileInView={{ opacity: 1, y: 0 }}
      viewport={{ once: true, amount: 0.15 }}
      transition={{ duration: 0.45, ease: "easeOut" }}
      className="mx-auto max-w-7xl px-4 py-24 sm:px-6 lg:px-8 lg:py-32"
    >
      <div className="mb-12 grid grid-cols-1 gap-6 lg:grid-cols-12 lg:items-end">
        <div className="lg:col-span-6">
          <AnimatedHeadline
            as="h2"
            text="Built around your exact 2026 curriculum."
            className="font-display text-3xl font-bold leading-tight text-fg sm:text-4xl lg:text-[3rem]"
          />
        </div>
        <div className="lg:col-span-6">
          <p className="max-w-[54ch] text-base leading-relaxed text-fg-muted sm:text-lg">
            Every contributed note is tagged to one of the 14 MAKAUT First-Year courses and its
            module or lab experiment across all participating engineering programmes and sections.
          </p>
        </div>
      </div>

      {/* Category Switcher */}
      <div
        role="tablist"
        aria-label="MAKAUT 2026 course categories"
        className="mb-8 inline-flex flex-wrap gap-1.5 rounded-xl border border-border bg-sunken p-1.5"
      >
        {CATEGORIES.map((category) => {
          const active = activeCategory === category;
          const count = MAKAUT_2026_FALLBACK.filter((s) => s.category === category).length;
          return (
            <button
              key={category}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => handleCategoryChange(category)}
              className={cn(
                "relative inline-flex h-10 items-center gap-2 rounded-lg px-4 text-sm font-semibold transition-colors",
                active ? "text-on-primary" : "text-fg-muted hover:text-fg",
              )}
            >
              {active && (
                <motion.span
                  layoutId="landingSyllabusTab"
                  transition={{ type: "spring", bounce: 0.2, visualDuration: 0.3 }}
                  className="absolute inset-0 rounded-lg bg-primary shadow-xs"
                  aria-hidden="true"
                />
              )}
              <span className="relative z-10 whitespace-nowrap">{category}</span>
              <span
                className={cn(
                  "relative z-10 rounded-full px-1.5 py-0.5 font-mono text-[11px] tabular-nums",
                  active ? "bg-on-primary/20 text-on-primary" : "bg-sunken text-fg-subtle",
                )}
              >
                {count}
              </span>
            </button>
          );
        })}
      </div>

      {/* Course Selector + Interactive 3D-Tilt Module Folio Split */}
      <div className="grid grid-cols-1 gap-8 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]">
        <div className="divide-y divide-border overflow-hidden rounded-2xl border border-border bg-surface">
          {filteredSubjects.map((subj) => {
            const isSelected = subj.id === selectedSubject.id;
            return (
              <button
                key={subj.id}
                type="button"
                onClick={() => setSelectedSubjectId(subj.id)}
                aria-pressed={isSelected}
                className={cn(
                  "flex w-full items-start justify-between gap-4 px-5 py-4 text-left transition-colors",
                  isSelected ? "bg-primary-soft text-fg" : "text-fg hover:bg-sunken/70",
                )}
              >
                <div className="min-w-0">
                  <p className="font-mono text-xs font-semibold text-primary">{subj.code}</p>
                  <p className="mt-0.5 text-base font-bold text-fg">{subj.name}</p>
                  <p className="mt-1 text-xs text-fg-muted">
                    {subj.modules.length} structured{" "}
                    {subj.category === "Practical / Lab" ? "experiments" : "modules"}
                  </p>
                </div>
                <span
                  aria-hidden="true"
                  className={cn(
                    "mt-1 size-2.5 shrink-0 rounded-full border transition-colors",
                    isSelected
                      ? "border-accent bg-accent"
                      : "border-border-strong bg-transparent",
                  )}
                />
              </button>
            );
          })}
        </div>

        <TiltSurface className="h-full">
          <AnimatePresence mode="wait">
            <motion.div
              key={selectedSubject.id}
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -8 }}
              transition={{ duration: 0.22 }}
              className="flex h-full flex-col justify-between rounded-2xl border border-border bg-surface p-6 shadow-sm sm:p-8"
            >
              <div>
                <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border pb-4">
                  <div>
                    <span className={cn("inline-block rounded-md border px-2 py-0.5 font-mono text-xs font-semibold", categoryToneClasses(selectedSubject.category).badge)}>
                      {selectedSubject.code}
                    </span>
                    <AnimatedTitleSwap
                      valueKey={selectedSubject.id}
                      as="h3"
                      text={selectedSubject.name}
                      className="mt-1 font-display text-2xl font-bold text-fg sm:text-3xl"
                    />
                  </div>
                  <span className="rounded-lg border border-border bg-bg px-3 py-1.5 text-xs font-semibold text-fg-muted">
                    {selectedSubject.semesterNote}
                  </span>
                </div>

                <ol className="mt-5 grid grid-cols-1 gap-x-6 gap-y-3 sm:grid-cols-2">
                  {selectedSubject.modules.map((mod) => (
                    <li
                      key={mod.number}
                      className="flex items-start gap-3 border-b border-border/60 pb-2.5 text-sm"
                    >
                      <span className="mt-0.5 font-mono text-xs font-bold tabular-nums text-primary">
                        {String(mod.number).padStart(2, "0")}
                      </span>
                      <span className="text-fg-muted">{mod.title}</span>
                    </li>
                  ))}
                </ol>
              </div>

              <div className="mt-8 flex flex-wrap items-center justify-between gap-4 border-t border-border pt-5">
                <p className="text-xs text-fg-subtle">
                  Available across all 10 engineering streams and their respective sections.
                </p>
                <button
                  type="button"
                  onClick={onOpenAuth}
                  className="inline-flex h-10 items-center gap-2 rounded-lg bg-primary px-4 text-xs font-bold text-on-primary transition-opacity hover:opacity-90"
                >
                  <span>Contribute for {selectedSubject.code}</span>
                  <ArrowUpRight className="size-3.5" aria-hidden="true" />
                </button>
              </div>
            </motion.div>
          </AnimatePresence>
        </TiltSurface>
      </div>
    </motion.section>
  );
}

export function LandingVerificationShowcase() {
  const [selectedState, setSelectedState] =
    useState<Exclude<AiStatus, "Pending AI Analysis">>("Correction Suggested");
  const sample = VERIFICATION_SAMPLES[selectedState];

  return (
    <motion.section
      id="verification"
      initial={{ opacity: 0.25, y: 18 }}
      whileInView={{ opacity: 1, y: 0 }}
      viewport={{ once: true, amount: 0.15 }}
      transition={{ duration: 0.45, ease: "easeOut" }}
      className="border-y border-border bg-sunken/65 py-24 lg:py-32"
    >
      <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
        <div className="mb-10 flex flex-col gap-6 lg:flex-row lg:items-end lg:justify-between">
          <div className="max-w-2xl">
            <AnimatedHeadline
              as="h2"
              text="Original PDFs stay untouched."
              className="font-display text-3xl font-bold leading-tight text-fg sm:text-4xl lg:text-[3rem]"
            />
            <p className="mt-3 text-base leading-relaxed text-fg-muted sm:text-lg">
              Compare preserved source files side by side with AI verification checks and textbook
              references before exams.
            </p>
          </div>

          <div
            role="tablist"
            aria-label="Preview AI verification outcomes"
            className="inline-flex flex-wrap gap-1.5 rounded-xl border border-border bg-surface p-1.5"
          >
            {(["Verified", "Correction Suggested", "Needs Review"] as const).map((status) => {
              const active = selectedState === status;
              return (
                <button
                  key={status}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => setSelectedState(status)}
                  className={cn(
                    "relative h-10 rounded-lg px-3.5 text-xs font-bold transition-colors sm:text-sm",
                    active ? "text-on-primary" : "text-fg-muted hover:text-fg",
                  )}
                >
                  {active && (
                    <motion.span
                      layoutId="landingAiStatusTab"
                      transition={{ type: "spring", bounce: 0.2, visualDuration: 0.3 }}
                      className="absolute inset-0 rounded-lg bg-primary shadow-xs"
                      aria-hidden="true"
                    />
                  )}
                  <span className="relative z-10 whitespace-nowrap">{status}</span>
                </button>
              );
            })}
          </div>
        </div>

        <AnimatePresence mode="wait">
          <motion.div
            key={selectedState}
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -10 }}
            transition={{ duration: 0.22 }}
            className="grid grid-cols-1 gap-6 lg:grid-cols-2"
          >
            <TiltSurface>
              <article className="h-full rounded-2xl border border-border bg-surface p-6 shadow-xs sm:p-7">
                <div className="flex items-center justify-between gap-3 border-b border-border pb-4">
                  <div className="flex items-center gap-2.5">
                    <FileText className="size-4 text-primary" aria-hidden="true" />
                    <h3 className="text-sm font-bold text-fg">Original Submission (Preserved)</h3>
                  </div>
                  <span className="rounded-md bg-sunken px-2.5 py-1 font-mono text-xs font-semibold text-primary">
                    {sample.section}
                  </span>
                </div>

                <dl className="mt-4 grid grid-cols-2 gap-4 border-b border-border pb-4 text-xs">
                  <div>
                    <dt className="text-fg-subtle">Course</dt>
                    <dd className="mt-0.5 font-semibold text-fg">
                      {sample.courseCode} {sample.courseName}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-fg-subtle">Target Scope</dt>
                    <dd className="mt-0.5 font-semibold text-fg">{sample.moduleLabel}</dd>
                  </div>
                </dl>

                <p className="mt-4 font-mono text-xs text-fg-subtle">
                  File: {sample.fileName} ({sample.fileSize})
                </p>

                <blockquote className="mt-3 rounded-xl border border-border bg-chrome/55 px-4 py-3 text-sm leading-relaxed text-fg-muted">
                  {sample.excerpt}
                </blockquote>
              </article>
            </TiltSurface>

            <TiltSurface>
              <article className="h-full rounded-2xl border border-border bg-surface p-6 shadow-xs sm:p-7">
                <div className="flex items-center justify-between gap-3 border-b border-border pb-4">
                  <div className="flex items-center gap-2.5">
                    <Sparkles className="size-4 text-accent" aria-hidden="true" />
                    <h3 className="text-sm font-bold text-fg">AI Study Verification</h3>
                  </div>
                  <span
                    className={cn(
                      "inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-bold",
                      selectedState === "Verified"
                        ? "bg-success-soft text-success"
                        : selectedState === "Correction Suggested"
                          ? "bg-warning-soft text-warning"
                          : "bg-danger-soft text-danger",
                    )}
                  >
                    {selectedState === "Verified" ? (
                      <CheckCircle2 className="size-3.5" aria-hidden="true" />
                    ) : (
                      <AlertTriangle className="size-3.5" aria-hidden="true" />
                    )}
                    {sample.status}
                  </span>
                </div>

                <div className="mt-4 space-y-4">
                  <div>
                    <p className="text-xs font-semibold text-fg-subtle">Verification Summary</p>
                    <p className="mt-1 text-sm leading-relaxed text-fg">{sample.aiSummary}</p>
                  </div>

                  <div>
                    <p className="text-xs font-semibold text-fg-subtle">Rectification Note</p>
                    <p
                      className={cn(
                        "mt-1 rounded-xl border px-3.5 py-2.5 text-sm leading-relaxed",
                        selectedState === "Verified"
                          ? "border-success/25 bg-success-soft/50 text-fg"
                          : selectedState === "Correction Suggested"
                            ? "border-warning/30 bg-warning-soft/60 text-fg"
                            : "border-border bg-bg text-fg-muted",
                      )}
                    >
                      {sample.rectification}
                    </p>
                  </div>

                  <div className="border-t border-border pt-3">
                    <p className="text-xs font-semibold text-fg-subtle">Study References</p>
                    <ul className="mt-1.5 space-y-1 text-xs text-fg-muted">
                      {sample.references.map((ref) => (
                        <li key={ref}>{ref}</li>
                      ))}
                    </ul>
                  </div>
                </div>
              </article>
            </TiltSurface>
          </motion.div>
        </AnimatePresence>
      </div>
    </motion.section>
  );
}

const WORKFLOW_STEPS = [
  {
    number: "01",
    title: "Claim your unique Student ID",
    description:
      "Sign in with your college Google account and select your programme and section so every uploaded PDF credits its author.",
    Icon: ShieldCheck,
  },
  {
    number: "02",
    title: "Tag notes to modules or experiments",
    description:
      "Drag and drop validated .pdf files up to 25 MB mapped directly to any Theory module, Lab experiment, Mandatory unit, or Sessional track.",
    Icon: FileCheck2,
  },
  {
    number: "03",
    title: "Inspect rectifications before exams",
    description:
      "Compare extracted text against course topics inside the AI Study Desk without altering your contributor's original uploaded PDF.",
    Icon: BookOpen,
  },
  {
    number: "04",
    title: "Synthesize across programme sections",
    description:
      "Combine approved module notes contributed across the relevant sections of a programme into one structured Markdown revision guide.",
    Icon: Layers,
  },
];

export function LandingWorkflowRows({ onOpenAuth }: { onOpenAuth: () => void }) {
  return (
    <section id="workflow" className="mx-auto max-w-7xl px-4 py-24 sm:px-6 lg:px-8 lg:py-32">
      <div className="grid grid-cols-1 gap-12 lg:grid-cols-12">
        <motion.div
          initial={{ opacity: 0.25, y: 14 }}
          whileInView={{ opacity: 1, y: 0 }}
          viewport={{ once: true, amount: 0.25 }}
          transition={{ duration: 0.4 }}
          className="lg:col-span-4"
        >
          <AnimatedHeadline
            as="h2"
            text="Built for daily lecture workflows."
            className="font-display text-3xl font-bold leading-tight text-fg sm:text-4xl lg:text-[2.75rem]"
          />
          <p className="mt-4 text-base leading-relaxed text-fg-muted">
            Every permission check, PDF upload, and synthesis call runs against verified server
            endpoints.
          </p>
          <button
            type="button"
            onClick={onOpenAuth}
            className="mt-6 inline-flex h-11 items-center gap-2 rounded-xl border border-border-strong bg-surface px-5 text-sm font-bold text-fg transition-colors hover:bg-sunken"
          >
            Sign In or Register
          </button>
        </motion.div>

        <ol className="divide-y divide-border border-y border-border lg:col-span-8">
          {WORKFLOW_STEPS.map(({ number, title, description, Icon }, idx) => (
            <motion.li
              key={number}
              initial={{ opacity: 0.25, y: 14 }}
              whileInView={{ opacity: 1, y: 0 }}
              viewport={{ once: true, amount: 0.3 }}
              transition={{ duration: 0.35, delay: idx * 0.05 }}
              className="grid grid-cols-1 gap-4 py-7 sm:grid-cols-[72px_minmax(0,1fr)] sm:items-start"
            >
              <div className="flex items-center gap-2.5 font-mono text-lg font-bold tabular-nums text-primary">
                <span>{number}</span>
                <Icon className="size-4 text-accent" aria-hidden="true" />
              </div>
              <div>
                <h3 className="text-xl font-bold text-fg">{title}</h3>
                <p className="mt-1.5 max-w-[60ch] text-sm leading-relaxed text-fg-muted sm:text-base">
                  {description}
                </p>
              </div>
            </motion.li>
          ))}
        </ol>
      </div>
    </section>
  );
}
