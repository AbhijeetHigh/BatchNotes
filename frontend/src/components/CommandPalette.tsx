"use client";

import { AnimatePresence, motion } from "motion/react";
import {
  ArrowRight,
  BookOpen,
  LayoutDashboard,
  Library,
  Search,
  Sparkles,
  Upload,
  User,
  X,
} from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import { MAKAUT_2026_FALLBACK } from "@/lib/subjects";
import { cn } from "@/lib/utils";

interface QuickEntry {
  id: string;
  label: string;
  subtitle: string;
  href: string;
  group: "Pages" | "Courses";
}

const PAGE_ENTRIES: QuickEntry[] = [
  { id: "p-dash", label: "Overview Dashboard", subtitle: "Recent notes and section metrics", href: "/dashboard", group: "Pages" },
  { id: "p-lib", label: "Notes Library", subtitle: "Filter PDFs by course, module, or AI status", href: "/library", group: "Pages" },
  { id: "p-sub", label: "Subjects & Modules", subtitle: "Browse all 14 MAKAUT 2026 syllabi", href: "/subjects", group: "Pages" },
  { id: "p-ai", label: "AI Study Desk", subtitle: "Compare original PDFs and rectified notes", href: "/ai-desk", group: "Pages" },
  { id: "p-up", label: "Contribute Notes", subtitle: "Upload a validated course PDF", href: "/contribute", group: "Pages" },
  { id: "p-prof", label: "My Profile", subtitle: "Update Student ID, section, or export JSON", href: "/profile", group: "Pages" },
];

const ALL_ENTRIES: QuickEntry[] = [
  ...PAGE_ENTRIES,
  ...MAKAUT_2026_FALLBACK.map((sub) => ({
    id: `c-${sub.id}`,
    label: `${sub.code} ${sub.name}`,
    subtitle: `${sub.category}, ${sub.modules.length} units`,
    href: `/subjects?subject=${encodeURIComponent(sub.id)}`,
    group: "Courses" as const,
  })),
];

function iconForEntry(entry: QuickEntry) {
  if (entry.href === "/dashboard") return LayoutDashboard;
  if (entry.href === "/library") return Library;
  if (entry.href === "/ai-desk") return Sparkles;
  if (entry.href === "/contribute") return Upload;
  if (entry.href === "/profile") return User;
  return BookOpen;
}

/** Keyboard-accessible Ctrl+K / Cmd+K quick navigation palette for pages and 14 courses. */
export function CommandPalette() {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [activeIdx, setActiveIdx] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setOpen((prev) => !prev);
      } else if (e.key === "Escape") {
        setOpen(false);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  useEffect(() => {
    if (open) {
      setQuery("");
      setActiveIdx(0);
      const timer = setTimeout(() => inputRef.current?.focus(), 40);
      return () => clearTimeout(timer);
    }
  }, [open]);

  const matches = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return ALL_ENTRIES.slice(0, 10);
    return ALL_ENTRIES.filter(
      (item) =>
        item.label.toLowerCase().includes(q) || item.subtitle.toLowerCase().includes(q),
    );
  }, [query]);

  useEffect(() => {
    setActiveIdx(0);
  }, [matches.length, query]);

  const navigate = (href: string) => {
    setOpen(false);
    router.push(href);
  };

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="hidden h-9 items-center gap-2 rounded-lg border border-border bg-bg px-3 text-xs text-fg-muted transition-colors hover:bg-sunken hover:text-fg sm:inline-flex"
        aria-label="Quick search pages and courses"
      >
        <Search className="size-3.5" aria-hidden="true" />
        <span>Quick jump</span>
        <kbd className="rounded border border-border bg-surface px-1.5 py-0.5 font-mono text-[11px] text-fg-subtle">
          Ctrl K
        </kbd>
      </button>

      <AnimatePresence>
        {open && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.15 }}
            className="fixed inset-0 z-50 flex items-start justify-center bg-backdrop px-4 pt-[12svh]"
            onClick={() => setOpen(false)}
          >
            <motion.div
              role="dialog"
              aria-modal="true"
              aria-label="Quick navigation search"
              initial={{ opacity: 0, scale: 0.97, y: -6 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.97, y: -6 }}
              transition={{ duration: 0.16 }}
              onClick={(e) => e.stopPropagation()}
              className="w-full max-w-xl overflow-hidden rounded-2xl border border-border-strong bg-surface shadow-md"
            >
              <div className="flex items-center gap-3 border-b border-border px-4 py-3">
                <Search className="size-4 shrink-0 text-fg-subtle" aria-hidden="true" />
                <input
                  ref={inputRef}
                  type="text"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "ArrowDown") {
                      e.preventDefault();
                      setActiveIdx((i) => Math.min(matches.length - 1, i + 1));
                    } else if (e.key === "ArrowUp") {
                      e.preventDefault();
                      setActiveIdx((i) => Math.max(0, i - 1));
                    } else if (e.key === "Enter" && matches[activeIdx]) {
                      e.preventDefault();
                      navigate(matches[activeIdx].href);
                    }
                  }}
                  placeholder="Jump to page or search course code (e.g. 26-BS-M101)..."
                  className="h-8 flex-1 bg-transparent text-sm text-fg placeholder:text-fg-subtle focus:outline-none"
                />
                <button
                  type="button"
                  aria-label="Close quick jump"
                  onClick={() => setOpen(false)}
                  className="rounded-md p-1 text-fg-subtle hover:bg-sunken hover:text-fg"
                >
                  <X className="size-4" aria-hidden="true" />
                </button>
              </div>

              <div className="max-h-80 overflow-y-auto p-2">
                {matches.length === 0 ? (
                  <p className="px-3 py-8 text-center text-xs text-fg-muted">
                    No matching workspace pages or courses.
                  </p>
                ) : (
                  matches.map((entry, idx) => {
                    const Icon = iconForEntry(entry);
                    const isFocused = idx === activeIdx;
                    return (
                      <button
                        key={entry.id}
                        type="button"
                        onMouseEnter={() => setActiveIdx(idx)}
                        onClick={() => navigate(entry.href)}
                        className={cn(
                          "flex w-full items-center justify-between gap-3 rounded-xl px-3 py-2.5 text-left transition-colors",
                          isFocused ? "bg-primary/10 text-primary" : "text-fg hover:bg-sunken",
                        )}
                      >
                        <div className="flex min-w-0 items-center gap-3">
                          <Icon className="size-4 shrink-0 text-fg-subtle" aria-hidden="true" />
                          <div className="min-w-0">
                            <p className="truncate text-sm font-semibold text-fg">{entry.label}</p>
                            <p className="truncate text-xs text-fg-muted">{entry.subtitle}</p>
                          </div>
                        </div>
                        <ArrowRight className="size-3.5 shrink-0 text-fg-subtle" aria-hidden="true" />
                      </button>
                    );
                  })
                )}
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </>
  );
}
