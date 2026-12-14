"use client";

import { ArrowLeft, Moon, Sun } from "lucide-react";
import Link from "next/link";
import { useEffect, useState, type ReactNode } from "react";
import { useAuth } from "@/components/AuthContext";

interface PublicLegalLayoutProps {
  badge: string;
  title: string;
  subtitle: string;
  lastUpdated?: string;
  children: ReactNode;
}

/** Shared public, auth-free wrapper for static-export legal and compliance pages. */
export function PublicLegalLayout({
  badge,
  title,
  subtitle,
  lastUpdated,
  children,
}: PublicLegalLayoutProps) {
  const { firebaseUser, user } = useAuth();
  const [dark, setDark] = useState(false);

  useEffect(() => {
    const saved = localStorage.getItem("batchnotes_theme") === "dark";
    setDark(saved);
    document.documentElement.classList.toggle("dark", saved);
  }, []);

  const toggleTheme = () => {
    const next = !dark;
    setDark(next);
    document.documentElement.classList.toggle("dark", next);
    localStorage.setItem("batchnotes_theme", next ? "dark" : "light");
  };

  return (
    <div className="min-h-screen bg-bg text-fg">
      <header className="sticky top-0 z-30 border-b border-border bg-chrome/90 backdrop-blur-md print:hidden">
        <div className="mx-auto flex h-16 max-w-5xl items-center justify-between gap-4 px-4 sm:px-6 lg:px-8">
          <Link href="/" className="flex items-center gap-2.5 whitespace-nowrap">
            <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-primary font-mono text-xs font-bold text-on-primary shadow-xs">
              BN
            </span>
            <span className="font-display text-lg font-bold tracking-tight text-fg">BatchNotes</span>
          </Link>

          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={toggleTheme}
              aria-label={dark ? "Switch to light mode" : "Switch to dark mode"}
              className="inline-flex h-11 w-11 items-center justify-center rounded-xl border border-border bg-surface text-fg-muted transition-colors hover:bg-sunken hover:text-fg"
            >
              {dark ? <Sun className="size-4" aria-hidden="true" /> : <Moon className="size-4" aria-hidden="true" />}
            </button>
            <Link
              href={firebaseUser && user ? "/dashboard" : "/"}
              className="inline-flex h-11 items-center gap-2 rounded-xl border border-border-strong bg-surface px-4 text-sm font-bold text-fg transition-colors hover:bg-sunken"
            >
              <ArrowLeft className="size-4" aria-hidden="true" />
              <span>{firebaseUser && user ? "Back to Workspace" : "Home / Sign In"}</span>
            </Link>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-5xl px-4 py-10 sm:px-6 lg:px-8 lg:py-14">
        <div className="border-b border-border pb-6">
          <span className="inline-flex items-center rounded-full border border-primary/20 bg-primary-soft px-3 py-1 font-mono text-xs font-bold text-primary">
            {badge}
          </span>
          <h1 className="mt-3 font-display text-3xl font-bold tracking-tight text-fg sm:text-4xl">
            {title}
          </h1>
          <p className="mt-2 max-w-[65ch] text-base leading-relaxed text-fg-muted">{subtitle}</p>
          {lastUpdated && (
            <p className="mt-3 font-mono text-xs text-fg-subtle">
              Last updated: <span className="font-semibold text-fg">{lastUpdated}</span>
            </p>
          )}
        </div>

        <div className="mt-8">{children}</div>
      </main>

      <footer className="border-t border-border bg-chrome/50 py-8 print:hidden">
        <div className="mx-auto flex max-w-5xl flex-col items-start justify-between gap-4 px-4 text-xs text-fg-muted sm:flex-row sm:items-center sm:px-6 lg:px-8">
          <p>BatchNotes — MAKAUT First-Year Academic Notes Hub</p>
          <nav aria-label="Legal and account links" className="flex flex-wrap gap-5 font-semibold">
            <Link href="/" className="hover:text-fg">
              Home
            </Link>
            <Link href="/privacy" className="hover:text-fg">
              Privacy Policy
            </Link>
            <Link href="/account-deletion" className="hover:text-fg">
              Account Deletion
            </Link>
          </nav>
        </div>
      </footer>
    </div>
  );
}

export function AccountDeletionQuickAction() {
  const { firebaseUser, user } = useAuth();
  if (firebaseUser && user) {
    return (
      <Link
        href="/profile"
        className="mt-4 inline-flex min-h-11 items-center justify-center rounded-lg bg-danger px-4 py-2 text-sm font-bold text-on-danger transition-opacity hover:opacity-90"
      >
        Open My Profile &rarr; Danger zone
      </Link>
    );
  }
  return (
    <Link
      href="/"
      className="mt-4 inline-flex min-h-11 items-center justify-center rounded-lg bg-primary px-4 py-2 text-sm font-bold text-on-primary transition-opacity hover:opacity-90"
    >
      Sign In to Delete In-App
    </Link>
  );
}
