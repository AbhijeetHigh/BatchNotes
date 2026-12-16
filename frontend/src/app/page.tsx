"use client";

import { motion, useScroll, useSpring } from "motion/react";
import { Check, Moon, Sun } from "lucide-react";
import dynamic from "next/dynamic";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { AuthCard } from "@/components/AuthCard";
import { useAuth } from "@/components/AuthContext";
import { AuthModal } from "@/components/AuthModal";
import EqualizerLoader from "@/components/EqualizerLoader";
import {
  LandingSyllabusExplorer,
  LandingVerificationShowcase,
  LandingWorkflowRows,
} from "@/components/LandingSections";
import { ScrollVerificationChapter } from "@/components/ScrollVerificationChapter";
import {
  AnimatedFigure,
  AnimatedHeadline,
  NavUnderlineLink,
} from "@/components/TypeMotion";
import { prewarmBackend } from "@/lib/api";
import { firebaseInitError } from "@/lib/firebase";
import { PROGRAMMES } from "@/lib/subjects";
import { use3DCapability } from "@/lib/useCanRender3D";
import { cn } from "@/lib/utils";

function HeroScenePendingStage() {
  return (
    <div
      aria-hidden="true"
      className="h-[340px] w-full rounded-2xl bg-gradient-to-br from-primary-soft/25 via-transparent to-accent-soft/20 sm:h-[440px] lg:h-[520px]"
    />
  );
}

function HeroSceneFallback() {
  return (
    <div
      aria-hidden="true"
      className="flex h-[340px] w-full flex-col justify-between rounded-2xl border border-border bg-gradient-to-br from-primary-soft/60 via-surface to-accent-soft/50 p-6 shadow-xs sm:h-[440px] lg:h-[520px]"
    >
      <div className="flex items-center justify-between text-xs font-mono font-bold text-primary">
        <span>MAKAUT 2026–27</span>
        <span className="rounded-full bg-bg px-2.5 py-0.5 text-fg-muted">CSE 1–5 HUB</span>
      </div>
      <div className="my-auto space-y-3">
        <div className="rounded-xl border border-primary/20 bg-surface/90 p-4">
          <p className="font-mono text-[11px] font-bold text-accent">14 SYLLABUS COURSES</p>
          <p className="mt-1 font-display text-lg font-bold text-fg">
            Theory · Lab · Mandatory · Sessional
          </p>
        </div>
        <div className="grid grid-cols-2 gap-2.5 text-xs">
          <div className="rounded-xl border border-border bg-surface/85 p-3">
            <p className="font-mono font-bold text-primary">PDF VAULT</p>
            <p className="mt-0.5 text-fg-muted">Originals preserved unmodified</p>
          </div>
          <div className="rounded-xl border border-border bg-surface/85 p-3">
            <p className="font-mono font-bold text-accent">AI DESK</p>
            <p className="mt-0.5 text-fg-muted">Module-wise verification</p>
          </div>
        </div>
      </div>
      <p className="text-[11px] text-fg-muted">
        Architectural preview (interactive 3D enabled on WebGL2 devices)
      </p>
    </div>
  );
}

const HeroScene = dynamic(
  () => import("@/components/HeroScene").then((m) => m.HeroScene),
  { ssr: false, loading: () => <HeroScenePendingStage /> },
);

const HERO_FACTS = [
  { figure: "14", num: 14, suffix: "", label: "MAKAUT 2026 courses across 4 categories" },
  { figure: "10", num: 10, suffix: "", label: "Engineering streams represented" },
  { figure: "25 MB", num: 25, suffix: " MB", label: "Validated PDF uploads parsed with PyMuPDF" },
  { figure: "100%", num: 100, suffix: "%", label: "Original contributed PDFs preserved" },
];

const ACCESS_GUARANTEES = [
  "Student identity and programme details verified server-side",
  "Original contributed PDFs remain downloadable unmodified",
  "Google sign-in or academic email registration with instant profile sync",
];

export default function LandingPage() {
  const router = useRouter();
  const { firebaseUser, user, loading, needsProfileCompletion, backendError, refreshProfile, signOut } =
    useAuth();
  const [dark, setDark] = useState(false);
  const [activeProgrammeIndex, setActiveProgrammeIndex] = useState<number | null>(0);
  const [authModalOpen, setAuthModalOpen] = useState(false);
  const threeDCapability = use3DCapability();

  // Use document-level progress here because the hero section is temporarily
  // replaced by the auth-loading screen. A target ref would be unmounted while
  // Motion initializes and can trigger its "target ref is not hydrated" error.
  const { scrollYProgress: pageProgress } = useScroll();
  const smoothPageProgress = useSpring(pageProgress, {
    stiffness: 260,
    damping: 32,
    restDelta: 0.001,
  });

  useEffect(() => {
    const saved = localStorage.getItem("batchnotes_theme");
    const isDark = saved === "dark";
    setDark(isDark);
    document.documentElement.classList.toggle("dark", isDark);
    prewarmBackend();
  }, []);

  useEffect(() => {
    if (loading) return;
    if (firebaseUser && user) {
      router.replace(needsProfileCompletion ? "/complete-profile" : "/dashboard");
    }
  }, [firebaseUser, user, loading, needsProfileCompletion, router]);

  const toggleTheme = () => {
    const next = !dark;
    setDark(next);
    document.documentElement.classList.toggle("dark", next);
    localStorage.setItem("batchnotes_theme", next ? "dark" : "light");
  };

  if (firebaseUser && user) {
    return (
      <EqualizerLoader
        fullScreen
        size="lg"
        label="Opening BatchNotes workspace…"
        slowHint="The server is waking up. This can take up to a minute."
      />
    );
  }

  return (
    <div className="min-h-screen bg-bg text-fg">
      {/* Top Scroll-Synchronized Progress Hairline */}
      <motion.div
        aria-hidden="true"
        style={{ scaleX: smoothPageProgress, transformOrigin: "left" }}
        className="fixed left-0 right-0 top-16 z-40 h-0.5 bg-accent"
      />

      {/* Translucent Sticky Navigation */}
      <header className="sticky top-0 z-40 h-16 border-b border-border bg-chrome/90 backdrop-blur-md">
        <div className="mx-auto flex h-full max-w-7xl items-center justify-between gap-4 px-4 sm:px-6 lg:px-8">
          <a href="#" className="flex items-center gap-2.5 whitespace-nowrap">
            <svg
              width="28"
              height="28"
              viewBox="0 0 28 28"
              fill="none"
              aria-hidden="true"
              className="shrink-0"
            >
              <rect
                x="2"
                y="4"
                width="18"
                height="22"
                rx="3"
                stroke="currentColor"
                strokeWidth="1.75"
                className="text-primary"
              />
              <rect
                x="7"
                y="2"
                width="18"
                height="22"
                rx="3"
                fill="var(--surface)"
                stroke="currentColor"
                strokeWidth="1.75"
                className="text-primary"
              />
              <path
                d="M11 8H21M11 13H21M11 18H17"
                stroke="currentColor"
                strokeWidth="1.75"
                strokeLinecap="round"
                className="text-accent"
              />
            </svg>
            <span className="font-display text-xl font-bold tracking-tight text-fg">BatchNotes</span>
          </a>

          <nav aria-label="Landing navigation" className="hidden items-center gap-7 md:flex">
            <NavUnderlineLink href="#pipeline" label="Pipeline" />
            <NavUnderlineLink href="#syllabus" label="Syllabus" />
            <NavUnderlineLink href="#verification" label="AI Desk" />
            <NavUnderlineLink href="#workflow" label="Workflow" />
          </nav>

          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={toggleTheme}
              aria-label={dark ? "Switch to light mode" : "Switch to dark mode"}
              className="inline-flex h-10 w-10 items-center justify-center rounded-xl border border-border bg-surface text-fg-muted transition-colors hover:bg-sunken hover:text-fg"
            >
              {dark ? (
                <Sun className="size-4" aria-hidden="true" />
              ) : (
                <Moon className="size-4" aria-hidden="true" />
              )}
            </button>
            <button
              type="button"
              onClick={() => setAuthModalOpen(true)}
              className="inline-flex h-10 items-center rounded-xl bg-primary px-4 text-sm font-bold whitespace-nowrap text-on-primary transition-opacity hover:opacity-90"
            >
              Sign In
            </button>
          </div>
        </div>
      </header>

      <main>
        {/* Flagship 3D Architectural Hero */}
        <section
          className="mx-auto max-w-7xl px-4 pb-12 pt-8 sm:px-6 sm:pt-12 lg:px-8 lg:pb-16 lg:pt-14"
        >
          {firebaseInitError && (
            <div className="mb-6 rounded-xl border border-warning/40 bg-warning-soft px-4 py-3 text-xs text-warning">
              {firebaseInitError}
            </div>
          )}

          {firebaseUser && backendError && (
            <div className="mb-6 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-danger/40 bg-danger-soft px-4 py-3 text-xs text-danger">
              <span>Authenticated session could not reach FastAPI: {backendError}</span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => refreshProfile()}
                  className="rounded-md bg-danger px-2.5 py-1 font-bold text-on-primary"
                >
                  Retry
                </button>
                <button
                  type="button"
                  onClick={() => signOut()}
                  className="rounded-md border border-danger/40 bg-surface px-2.5 py-1 font-bold text-danger hover:bg-sunken"
                >
                  Sign Out
                </button>
              </div>
            </div>
          )}

          <div className="grid grid-cols-1 items-center gap-8 lg:grid-cols-[minmax(0,0.94fr)_minmax(0,1.06fr)] lg:gap-10">
            <div className="min-w-0">
              <AnimatedHeadline
                as="h1"
                scrollTriggered={false}
                text="Shared engineering notes, verified together."
                className="font-display text-4xl font-bold leading-[1.04] tracking-tight text-fg sm:text-5xl lg:text-[4.15rem]"
              />
              <p className="mt-5 max-w-[44ch] text-base leading-relaxed text-fg-muted sm:text-xl">
                Share and synthesize notes across all 10 engineering streams.
              </p>

              <div className="mt-7 flex flex-wrap items-center gap-3">
                <button
                  type="button"
                  onClick={() => setAuthModalOpen(true)}
                  className="inline-flex h-12 items-center rounded-xl bg-primary px-6 text-sm font-bold whitespace-nowrap text-on-primary shadow-xs transition-opacity hover:opacity-90"
                >
                  Sign In or Register
                </button>
                <a
                  href="#syllabus"
                  className="inline-flex h-12 items-center rounded-xl border border-border-strong bg-surface px-5 text-sm font-bold whitespace-nowrap text-fg transition-colors hover:bg-sunken"
                >
                  Browse Courses
                </a>
              </div>

              <div className="mt-8 border-t border-border pt-5">
                <p className="mb-2.5 text-xs font-semibold text-fg-muted">
                  Explore your stream in 3D
                </p>
                <div className="flex flex-wrap gap-2" role="group" aria-label="Engineering programme selector">
                  {PROGRAMMES.map((programme, idx) => {
                    const active = activeProgrammeIndex === idx;
                    return (
                      <button
                        key={programme}
                        type="button"
                        onClick={() =>
                          setActiveProgrammeIndex((prev) => (prev === idx ? null : idx))
                        }
                        aria-pressed={active}
                        className={cn(
                          "h-9 rounded-lg border px-3 font-mono text-xs font-semibold transition-colors",
                          active
                            ? "border-accent bg-accent text-on-accent"
                            : "border-border bg-surface text-fg-muted hover:text-fg",
                        )}
                      >
                        {programme}
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>

            <div className="min-w-0">
              {threeDCapability === "yes" ? (
                <HeroScene
                  activeProgrammeIndex={activeProgrammeIndex}
                  scrollProgress={pageProgress}
                  className="h-[340px] w-full sm:h-[440px] lg:h-[520px]"
                />
              ) : threeDCapability === "no" ? (
                <HeroSceneFallback />
              ) : (
                <HeroScenePendingStage />
              )}
            </div>
          </div>
        </section>

        {/* Grounded Figures Strip */}
        <section className="border-y border-border bg-surface">
          <div className="mx-auto grid max-w-7xl grid-cols-1 divide-y divide-border px-4 sm:grid-cols-2 sm:divide-y-0 sm:px-6 lg:grid-cols-4 lg:divide-x lg:px-8">
            {HERO_FACTS.map((item, idx) => (
              <motion.div
                key={item.figure}
                initial={{ opacity: 0.2, y: 12 }}
                whileInView={{ opacity: 1, y: 0 }}
                viewport={{ once: true, amount: 0.35 }}
                transition={{ duration: 0.35, delay: idx * 0.06 }}
                className="px-2 py-8 sm:px-6 lg:first:pl-0 lg:last:pr-0"
              >
                <p className="font-display text-3xl font-bold tabular-nums text-fg sm:text-4xl">
                  {item.num !== null ? (
                    <AnimatedFigure value={item.num} suffix={item.suffix} />
                  ) : (
                    item.figure
                  )}
                </p>
                <p className="mt-2 text-sm text-fg-muted">{item.label}</p>
              </motion.div>
            ))}
          </div>
        </section>

        {/* Scroll-Synchronized 3D Chapter */}
        <ScrollVerificationChapter onOpenAuth={() => setAuthModalOpen(true)} />

        {/* Interactive 3D-Tilt Course Curriculum Matrix */}
        <LandingSyllabusExplorer onOpenAuth={() => setAuthModalOpen(true)} />

        {/* Non-Destructive Side-by-Side AI Inspection */}
        <LandingVerificationShowcase />

        {/* Staggered Student Workflow */}
        <LandingWorkflowRows onOpenAuth={() => setAuthModalOpen(true)} />

        {/* Direct Account Access & Onboarding Band */}
        <motion.section
          id="auth-access"
          initial={{ opacity: 0.2, y: 18 }}
          whileInView={{ opacity: 1, y: 0 }}
          viewport={{ once: true, amount: 0.15 }}
          transition={{ duration: 0.45, ease: "easeOut" }}
          className="border-t border-border bg-sunken/50 py-24 lg:py-28"
        >
          <div className="mx-auto grid max-w-7xl grid-cols-1 items-start gap-12 px-4 sm:px-6 lg:grid-cols-12 lg:px-8">
            <div className="lg:col-span-5">
              <AnimatedHeadline
                as="h2"
                text="Ready for your first-year engineering journey?"
                className="font-display text-3xl font-bold leading-tight text-fg sm:text-4xl lg:text-[2.85rem]"
              />
              <p className="mt-4 max-w-[46ch] text-base leading-relaxed text-fg-muted">
                Sign in with Google or register your uppercase Student ID to access verified module
                PDFs and the AI Study Desk.
              </p>

              <ul className="mt-8 space-y-3.5 border-t border-border pt-6">
                {ACCESS_GUARANTEES.map((line) => (
                  <li key={line} className="flex items-start gap-3 text-sm text-fg-muted">
                    <span className="mt-0.5 grid size-5 shrink-0 place-items-center rounded-full bg-primary/10 text-primary">
                      <Check className="size-3.5" aria-hidden="true" />
                    </span>
                    <span>{line}</span>
                  </li>
                ))}
              </ul>
            </div>

            <div className="lg:col-span-7">
              <AuthCard id="auth-panel" />
            </div>
          </div>
        </motion.section>
      </main>

      <footer className="border-t border-border bg-bg py-12">
        <div className="mx-auto flex max-w-7xl flex-col items-start justify-between gap-6 px-4 sm:flex-row sm:items-center sm:px-6 lg:px-8">
          <div>
            <p className="font-display text-lg font-bold text-fg">BatchNotes</p>
            <p className="mt-1 text-xs text-fg-subtle">
              MAKAUT First-Year 2026-27 Academic Archive across 10 engineering streams.
            </p>
          </div>
          <nav
            aria-label="Footer navigation"
            className="flex flex-wrap gap-6 text-xs font-semibold text-fg-muted"
          >
            <a href="#pipeline" className="hover:text-fg">
              3D Pipeline
            </a>
            <a href="#syllabus" className="hover:text-fg">
              First-Year Courses
            </a>
            <a href="#verification" className="hover:text-fg">
              AI Study Desk
            </a>
            <a href="#workflow" className="hover:text-fg">
              Student Workflow
            </a>
            <a href="#auth-panel" className="hover:text-fg">
              Account Access
            </a>
            <Link href="/privacy" className="hover:text-fg">
              Privacy Policy
            </Link>
            <Link href="/account-deletion" className="hover:text-fg">
              Account Deletion
            </Link>
          </nav>
        </div>
      </footer>

      <AuthModal open={authModalOpen} onClose={() => setAuthModalOpen(false)} />
    </div>
  );
}
