"use client";

import { ArrowLeft, Moon, ShieldCheck, Sun } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState, type ReactNode } from "react";
import { useAuth } from "@/components/AuthContext";
import EqualizerLoader from "@/components/EqualizerLoader";
import { fetchAdminMe } from "@/lib/api";
import { cn } from "@/lib/utils";

const ADMIN_TABS = [
  { label: "Overview", href: "/admin" },
  { label: "Moderation", href: "/admin/moderation" },
  { label: "Users", href: "/admin/users" },
  { label: "Roles", href: "/admin/roles" },
  { label: "Audit Log", href: "/admin/audit" },
];

interface AdminShellProps {
  title: string;
  subtitle?: string;
  children: ReactNode;
}

/**
 * Static-export-safe admin shell. Renders nothing privileged until
 * GET /api/v1/admin/me explicitly returns { is_admin: true }; non-admins and
 * logged-out visitors see a plain "not found" screen.
 */
export function AdminShell({ title, subtitle, children }: AdminShellProps) {
  const { firebaseUser, loading: authLoading } = useAuth();
  const pathname = usePathname();
  const [verifiedAdmin, setVerifiedAdmin] = useState<boolean | null>(null);
  const [dark, setDark] = useState(false);

  useEffect(() => {
    const saved = localStorage.getItem("batchnotes_theme") === "dark";
    setDark(saved);
    document.documentElement.classList.toggle("dark", saved);
  }, []);

  useEffect(() => {
    if (authLoading) return;
    if (!firebaseUser) {
      setVerifiedAdmin(false);
      return;
    }

    let active = true;
    setVerifiedAdmin(null);
    fetchAdminMe(firebaseUser).then((res) => {
      if (!active) return;
      setVerifiedAdmin(Boolean(res.ok && res.is_admin));
    });
    return () => {
      active = false;
    };
  }, [authLoading, firebaseUser]);

  const toggleTheme = () => {
    const next = !dark;
    setDark(next);
    document.documentElement.classList.toggle("dark", next);
    localStorage.setItem("batchnotes_theme", next ? "dark" : "light");
  };

  if (authLoading || verifiedAdmin === null) {
    return <EqualizerLoader fullScreen size="lg" label="Loading page…" />;
  }

  if (!firebaseUser || !verifiedAdmin) {
    return (
      <main className="flex min-h-screen flex-col items-center justify-center bg-bg px-4 py-12 text-center text-fg">
        <p className="font-mono text-xs font-bold tracking-widest text-fg-subtle">404</p>
        <h1 className="mt-2 font-display text-2xl font-bold text-fg">Page not found</h1>
        <p className="mt-2 max-w-sm text-sm text-fg-muted">
          The page you requested could not be found.
        </p>
        <Link
          href="/"
          className="mt-6 inline-flex min-h-11 items-center rounded-lg border border-border-strong bg-surface px-4 py-2 text-sm font-semibold text-fg hover:bg-sunken"
        >
          Go home
        </Link>
      </main>
    );
  }

  return (
    <div className="min-h-screen bg-bg text-fg">
      <header className="sticky top-0 z-30 border-b border-border bg-chrome/90 backdrop-blur-md">
        <div className="mx-auto flex h-14 max-w-6xl items-center justify-between gap-4 px-4 sm:px-6">
          <div className="flex min-w-0 items-center gap-3">
            <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-primary text-on-primary shadow-xs">
              <ShieldCheck className="size-4" aria-hidden="true" />
            </span>
            <div className="min-w-0">
              <p className="truncate font-display text-sm font-bold text-fg">BatchNotes Admin</p>
              <p className="truncate text-[11px] text-fg-subtle">Allowlisted Operator Workspace</p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={toggleTheme}
              aria-label={dark ? "Switch to light mode" : "Switch to dark mode"}
              className="inline-flex h-10 w-10 items-center justify-center rounded-lg border border-border bg-surface text-fg-muted hover:bg-sunken hover:text-fg"
            >
              {dark ? <Sun className="size-4" aria-hidden="true" /> : <Moon className="size-4" aria-hidden="true" />}
            </button>
            <Link
              href="/dashboard"
              className="inline-flex h-10 items-center gap-1.5 rounded-lg border border-border-strong bg-surface px-3 text-xs font-bold text-fg hover:bg-sunken"
            >
              <ArrowLeft className="size-3.5" aria-hidden="true" />
              <span>Workspace</span>
            </Link>
          </div>
        </div>

        <nav aria-label="Admin sections" className="border-t border-border bg-surface/80">
          <div className="mx-auto flex max-w-6xl gap-1 overflow-x-auto px-4 py-1.5 sm:px-6">
            {ADMIN_TABS.map((tab) => {
              const active = pathname === tab.href || pathname === `${tab.href}/`;
              return (
                <Link
                  key={tab.href}
                  href={tab.href}
                  className={cn(
                    "inline-flex min-h-9 items-center rounded-lg px-3 py-1.5 text-xs font-bold whitespace-nowrap transition-colors",
                    active
                      ? "bg-primary-soft text-primary ring-1 ring-primary/20"
                      : "text-fg-muted hover:bg-sunken hover:text-fg",
                  )}
                >
                  {tab.label}
                </Link>
              );
            })}
          </div>
        </nav>
      </header>

      <main className="mx-auto max-w-6xl space-y-6 px-4 py-6 sm:px-6">
        <div className="border-b border-border pb-4">
          <h1 className="font-display text-2xl font-bold text-fg sm:text-3xl">{title}</h1>
          {subtitle && <p className="mt-1 text-sm text-fg-muted">{subtitle}</p>}
        </div>
        {children}
      </main>
    </div>
  );
}
