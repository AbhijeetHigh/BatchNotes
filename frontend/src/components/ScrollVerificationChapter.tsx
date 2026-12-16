"use client";

import { motion, useMotionValueEvent, useScroll } from "motion/react";
import { FileCheck2, Layers, ShieldCheck } from "lucide-react";
import dynamic from "next/dynamic";
import { useRef, useState } from "react";
import { AnimatedHeadline } from "@/components/TypeMotion";
import { useCanRender3D } from "@/lib/useCanRender3D";
import { cn } from "@/lib/utils";

function ScrollStageFallback() {
  return (
    <div
      aria-hidden="true"
      className="flex h-[340px] w-full flex-col justify-between rounded-2xl border border-border bg-gradient-to-br from-primary-soft/55 via-surface to-accent-soft/45 p-6 sm:h-[420px]"
    >
      <div className="flex items-center justify-between text-xs font-mono font-bold text-primary">
        <span>01 · PRESERVED PDF</span>
        <span className="rounded bg-bg px-2 py-0.5 text-fg-muted">25 MB MAX</span>
      </div>
      <div className="my-auto space-y-2.5">
        <div className="h-10 rounded-xl border border-primary/25 bg-surface/90 px-4 py-2.5 text-xs font-semibold text-fg">
          03 · Cross-Section Synthesis (CSE 1–5)
        </div>
        <div className="h-10 rounded-xl border border-accent/30 bg-surface/85 px-4 py-2.5 text-xs font-semibold text-fg">
          02 · PyMuPDF Token Verification
        </div>
        <div className="h-10 rounded-xl border border-border-strong bg-surface/80 px-4 py-2.5 text-xs font-semibold text-fg">
          01 · Unmodified Source PDF Vault
        </div>
      </div>
      <p className="text-[11px] font-medium text-fg-muted">
        Architectural 3-layer pipeline preview
      </p>
    </div>
  );
}

const ScrollArchitectureScene = dynamic(
  () => import("@/components/ScrollArchitectureScene").then((m) => m.ScrollArchitectureScene),
  { ssr: false, loading: () => <ScrollStageFallback /> },
);

const PIPELINE_CHAPTERS = [
  {
    index: 0,
    code: "01",
    title: "Preserved Source Ingest",
    summary:
      "Uploaded lecture PDFs (up to 25 MB) are validated via magic-header bytes and stored unmodified on disk so classmates always access the original file.",
    detail: "Bottom 3D plate represents original byte-for-byte PDF archival.",
    Icon: FileCheck2,
  },
  {
    index: 1,
    code: "02",
    title: "PyMuPDF Token Inspection",
    summary:
      "FastAPI extracts page text non-blockingly and compares theorems, circuit laws, and definitions against the selected MAKAUT course module.",
    detail: "Middle 3D wireframe matrix illustrates extracted token verification.",
    Icon: ShieldCheck,
  },
  {
    index: 2,
    code: "03",
    title: "Cross-Section Synthesis",
    summary:
      "Merge verified uploads across CSE 1 through CSE 5 into a unified Markdown study guide sorted by module number and textbook citations.",
    detail: "Upper brass prism aligns the five CSE section nodes into one guide.",
    Icon: Layers,
  },
];

interface ScrollVerificationChapterProps {
  onOpenAuth: () => void;
}

/** Pinned scroll-synchronized 3D pipeline chapter illustrating ingestion, verification, and synthesis. */
export function ScrollVerificationChapter({ onOpenAuth }: ScrollVerificationChapterProps) {
  const sectionRef = useRef<HTMLElement>(null);
  const [activeStage, setActiveStage] = useState(0);
  const canRender3D = useCanRender3D();

  const { scrollYProgress } = useScroll({
    target: sectionRef,
    offset: ["start center", "end center"],
  });

  useMotionValueEvent(scrollYProgress, "change", (latest) => {
    const next = latest < 0.34 ? 0 : latest < 0.72 ? 1 : 2;
    setActiveStage((prev) => (prev === next ? prev : next));
  });

  return (
    <section
      id="pipeline"
      ref={sectionRef}
      className="border-b border-border bg-sunken/55 py-24 lg:py-32"
    >
      <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
        <div className="mb-14 grid grid-cols-1 gap-6 lg:grid-cols-12 lg:items-end">
          <div className="lg:col-span-6">
            <AnimatedHeadline
              as="h2"
              text="Three verified layers, zero lost sources."
              className="font-display text-3xl font-bold leading-tight text-fg sm:text-4xl lg:text-[3rem]"
            />
          </div>
          <div className="lg:col-span-6">
            <p className="max-w-[54ch] text-base leading-relaxed text-fg-muted sm:text-lg">
              Scroll to inspect how every contributed PDF separates into extracted tokens and
              cross-section study notes while keeping original files intact.
            </p>
          </div>
        </div>

        <div className="grid grid-cols-1 gap-10 lg:grid-cols-[minmax(0,6fr)_minmax(0,6fr)] lg:items-start">
          {/* Pinned 3D Stage */}
          <div className="lg:sticky lg:top-24">
            {canRender3D ? (
              <ScrollArchitectureScene
                progress={scrollYProgress}
                activeStage={activeStage}
                className="h-[340px] w-full sm:h-[420px]"
              />
            ) : (
              <ScrollStageFallback />
            )}

            <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-border pt-4">
              <div className="flex gap-1.5" role="group" aria-label="Select 3D architecture layer">
                {PIPELINE_CHAPTERS.map((chap) => {
                  const selected = activeStage === chap.index;
                  return (
                    <button
                      key={chap.code}
                      type="button"
                      onClick={() => setActiveStage(chap.index)}
                      aria-pressed={selected}
                      className={cn(
                        "h-9 rounded-lg border px-3 text-xs font-bold transition-colors",
                        selected
                          ? "border-accent bg-accent text-on-accent"
                          : "border-border bg-surface text-fg-muted hover:text-fg",
                      )}
                    >
                      Layer <span className="font-mono tabular-nums">{chap.code}</span>
                    </button>
                  );
                })}
              </div>
              <button
                type="button"
                onClick={onOpenAuth}
                className="text-xs font-bold text-primary hover:underline"
              >
                Upload a PDF now
              </button>
            </div>
          </div>

          {/* Scroll-Choreographed Chapters */}
          <ol className="divide-y divide-border border-y border-border">
            {PIPELINE_CHAPTERS.map((chap) => {
              const isCurrent = activeStage === chap.index;
              const StepIcon = chap.Icon;
              return (
                <motion.li
                  key={chap.code}
                  initial={{ opacity: 0.35, y: 12 }}
                  whileInView={{ opacity: 1, y: 0 }}
                  viewport={{ once: false, amount: 0.4 }}
                  transition={{ duration: 0.35, ease: "easeOut" }}
                  onClick={() => setActiveStage(chap.index)}
                  className={cn(
                    "cursor-pointer px-4 py-9 transition-colors sm:px-6 lg:min-h-[220px]",
                    isCurrent ? "bg-surface/85" : "hover:bg-surface/50",
                  )}
                >
                  <div className="flex items-center justify-between gap-3">
                    <span className="inline-flex items-center gap-2 text-sm font-bold text-primary">
                      <StepIcon
                        className={cn("size-4", isCurrent ? "text-accent" : "text-primary")}
                        aria-hidden="true"
                      />
                      <span>
                        Stage <span className="font-mono tabular-nums">{chap.code}</span>
                      </span>
                    </span>
                    <span className="text-xs font-medium text-fg-subtle">{chap.detail}</span>
                  </div>

                  <h3 className="mt-4 font-display text-2xl font-bold text-fg">{chap.title}</h3>
                  <p className="mt-2 max-w-[54ch] text-sm leading-relaxed text-fg-muted sm:text-base">
                    {chap.summary}
                  </p>
                </motion.li>
              );
            })}
          </ol>
        </div>
      </div>
    </section>
  );
}
