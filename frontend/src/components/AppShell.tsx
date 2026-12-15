"use client";

import { AnimatePresence, motion } from "motion/react";
import {
  BookOpen,
  LayoutDashboard,
  Library,
  LogOut,
  Menu,
  Moon,
  PanelLeftClose,
  PanelLeftOpen,
  Plus,
  ShieldCheck,
  Sparkles,
  Flag,
  ScrollText,
  Sun,
  Upload,
  User,
  Users,
  X,
} from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useState, type ReactNode } from "react";
import { CommandPalette } from "@/components/CommandPalette";
import { cn } from "@/lib/utils";
import { AgeConsentGate } from "./AgeConsentGate";
import { useAuth } from "./AuthContext";
import EqualizerLoader from "./EqualizerLoader";
import { fetchModerationSummary } from "@/lib/api";

const STUDENT_NAV_GROUPS = [
  {
    heading: "Workspace",
    items: [
      { label: "Overview", href: "/dashboard", icon: LayoutDashboard },
      { label: "Notes Library", href: "/library", icon: Library },
      { label: "Contribute Notes", href: "/contribute", icon: Upload },
      { label: "Subjects & Modules", href: "/subjects", icon: BookOpen },
    ],
  },
  { heading: "Account", items: [{ label: "My Profile", href: "/profile", icon: User }] },
];

function initials(name?: string): string {
  const parts = String(name || "ST").trim().split(/\s+/);
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0] ?? ""}${parts[parts.length - 1][0] ?? ""}`.toUpperCase();
}

export function AppShell({ title, children }: { title: string; children: ReactNode }) {
  const {
    user,
    firebaseUser,
    loading,
    needsProfileCompletion,
    needsAgeConfirmation,
    isAdmin,
    backendError,
    signOut,
    refreshProfile,
  } = useAuth();
  const pathname = usePathname();
  const router = useRouter();
  const [sidebarOpen, setSidebarOpen] = useState(true);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [dark, setDark] = useState(false);
  const [retrying, setRetrying] = useState(false);
  const [moderationBadge, setModerationBadge] = useState(0);
  const isStaffModerator =
    user?.role === "cr" || user?.role === "faculty" || user?.role === "super_admin";
  const isFacultyLike = user?.role === "faculty" || user?.role === "super_admin" || user?.role === "teacher";

  const baseNavGroups = (() => {
    if (isFacultyLike) {
      return [
        {
          heading: "Faculty workspace",
          items: [
            { label: "Overview", href: "/dashboard", icon: LayoutDashboard },
            { label: "Notes Library", href: "/library", icon: Library },
            { label: "Contribute Notes", href: "/contribute", icon: Upload },
            { label: "Module Synthesis", href: "/ai-desk", icon: Sparkles },
            { label: "Moderation Queue", href: "/moderation", icon: Flag, badge: moderationBadge },
            { label: "Subjects & Modules", href: "/subjects", icon: BookOpen },
          ],
        },
        { heading: "Account", items: [{ label: "My Profile", href: "/profile", icon: User }] },
      ];
    }
    if (user?.role === "cr") {
      return [
        {
          heading: "Workspace",
          items: [
            ...STUDENT_NAV_GROUPS[0].items,
            { label: "Section Reports", href: "/moderation", icon: Flag, badge: moderationBadge },
          ],
        },
        STUDENT_NAV_GROUPS[1],
      ];
    }
    return STUDENT_NAV_GROUPS;
  })();

  const navGroups: Array<{
    heading: string;
    items: Array<{ label: string; href: string; icon: typeof LayoutDashboard; badge?: number }>;
  }> = isAdmin
    ? [
        ...baseNavGroups,
        {
          heading: "Admin",
          items: [
            { label: "Admin Console", href: "/admin", icon: ShieldCheck },
            { label: "Moderation", href: "/admin/moderation", icon: Flag },
            { label: "Users", href: "/admin/users", icon: Users },
            { label: "Audit Log", href: "/admin/audit", icon: ScrollText },
          ],
        },
      ]
    : baseNavGroups;

  useEffect(() => {
    if (!isStaffModerator) {
      setModerationBadge(0);
      return;
    }
    let active = true;
    fetchModerationSummary().then((res) => {
      if (active && res.ok) {
        setModerationBadge(res.badgeCount || 0);
      }
    });
    return () => {
      active = false;
    };
  }, [isStaffModerator, pathname]);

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

  useEffect(() => {
    if (loading) return;
    if (!firebaseUser) {
      router.replace("/");
    } else if (user && needsProfileCompletion) {
      router.replace("/complete-profile");
    }
  }, [loading, firebaseUser, user, needsProfileCompletion, router]);

  useEffect(() => {
    if (!user) return;
    if (
      pathname.startsWith("/ai-desk") &&
      user.role !== "faculty" &&
      user.role !== "super_admin" &&
      user.role !== "teacher"
    ) {
      router.replace("/dashboard");
    }
  }, [pathname, user, router]);

  useEffect(() => {
    setMobileOpen(false);
  }, [pathname]);

  if (loading || (!user && !backendError)) {
    return (
      <EqualizerLoader
        fullScreen
        size="lg"
        label="Loading your BatchNotes workspace…"
        slowHint="The server is waking up. This can take up to a minute."
      />
    );
  }

  if (backendError && !user) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-bg p-4">
        <div className="w-full max-w-md rounded-xl border border-danger/30 bg-surface p-6 text-center shadow-sm">
          <h1 className="font-display text-xl font-bold text-fg">Backend Unavailable</h1>
          <p className="mt-2 text-sm text-fg-muted">{backendError}</p>
          {retrying && (
            <div className="mt-4">
              <EqualizerLoader
                size="md"
                label="Reconnecting to server…"
                slowHint="The server is waking up. This can take up to a minute."
                slowAfterMs={3000}
              />
            </div>
          )}
          <div className="mt-5 flex justify-center gap-2.5">
            <button
              type="button"
              disabled={retrying}
              onClick={async () => {
                setRetrying(true);
                try {
                  await refreshProfile();
                } finally {
                  setRetrying(false);
                }
              }}
              className="inline-flex min-h-10 min-w-28 items-center justify-center rounded-lg bg-primary px-4 py-2 text-sm font-medium text-on-primary disabled:opacity-60"
            >
              {retrying ? <EqualizerLoader size="sm" label="Retrying…" /> : "Retry"}
            </button>
            <button
              type="button"
              disabled={retrying}
              onClick={() => signOut()}
              className="inline-flex min-h-10 items-center justify-center rounded-lg border border-border px-4 py-2 text-sm font-medium text-fg hover:bg-sunken disabled:opacity-50"
            >
              Sign Out
            </button>
          </div>
        </div>
      </div>
    );
  }

  if (!user || needsProfileCompletion) return null;

  if (needsAgeConfirmation) {
    return <AgeConsentGate />;
  }

  const sidebarContent = (
    <div className="flex h-full flex-col bg-chrome p-3.5">
      <Link href="/dashboard" className="mb-5 flex items-center gap-3 px-2 py-1.5">
        <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-primary font-display text-sm font-bold text-on-primary shadow-xs">
          BN
        </span>
        <div className="min-w-0">
          <p className="font-display text-base font-bold leading-none text-fg">BatchNotes</p>
          <p className="mt-1 truncate text-xs text-fg-subtle">College Academic Hub</p>
        </div>
      </Link>

      <nav aria-label="Primary navigation" className="flex-1 space-y-5 overflow-y-auto">
        {navGroups.map((group) => (
          <div key={group.heading}>
            <p className="mb-1.5 px-2.5 text-xs font-semibold text-fg-subtle">{group.heading}</p>
            <div className="space-y-0.5">
              {group.items.map((item) => {
                const active = pathname === item.href;
                const Icon = item.icon;
                return (
                  <Link
                    key={item.href}
                    href={item.href}
                    className={cn(
                      "relative flex items-center gap-2.5 rounded-lg px-2.5 py-2 text-sm transition-colors",
                      active ? "font-bold text-primary" : "text-fg-muted hover:bg-sunken hover:text-fg",
                    )}
                  >
                    {active && (
                      <motion.span
                        layoutId="appShellActiveNav"
                        transition={{ type: "spring", bounce: 0.18, visualDuration: 0.24 }}
                        className="absolute inset-0 rounded-lg bg-primary-soft ring-1 ring-primary/15"
                        aria-hidden="true"
                      />
                    )}
                    <Icon className="relative z-10 size-4 shrink-0" strokeWidth={1.75} aria-hidden="true" />
                    <span className="relative z-10 flex-1 truncate">{item.label}</span>
                    {typeof item.badge === "number" && item.badge > 0 && (
                      <span
                        aria-label={`${item.badge} pending moderation items`}
                        className="relative z-10 inline-flex min-w-5 items-center justify-center rounded-full bg-warning px-1.5 py-0.5 font-mono text-[10px] font-bold leading-none text-on-warning"
                      >
                        {item.badge > 99 ? "99+" : item.badge}
                      </span>
                    )}
                  </Link>
                );
              })}
            </div>
          </div>
        ))}
      </nav>

      <div className="mt-4 space-y-2.5 border-t border-border pt-3.5">
        <div className="flex items-center gap-2.5 rounded-lg border border-border bg-surface px-2.5 py-2 shadow-xs">
          <div className="grid size-8 shrink-0 place-items-center rounded-full bg-primary-soft font-mono text-xs font-bold text-primary">
            {initials(user.fullName)}
          </div>
          <div className="min-w-0 flex-1">
            <p className="truncate text-xs font-bold text-fg">{user.fullName}</p>
            <p className="truncate font-mono text-xs text-fg-subtle">
              {user.role === "super_admin"
                ? "Super Admin"
                : user.role === "faculty" || user.role === "teacher"
                  ? "Faculty"
                  : user.role === "cr"
                    ? `CR · ${user.roleScopeValue || user.section}, ${user.studentId}`
                    : `${user.section}, ${user.studentId}`}
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={() => signOut()}
          className="flex min-h-10 w-full items-center justify-center gap-2 rounded-lg border border-border bg-surface px-3 py-1.5 text-xs font-medium text-fg-muted transition-colors hover:bg-sunken hover:text-fg"
        >
          <LogOut className="size-3.5" aria-hidden="true" />
          Sign Out
        </button>
      </div>
    </div>
  );

  return (
    <div className="flex min-h-screen bg-bg text-fg">
      {sidebarOpen && (
        <aside className="hidden w-64 shrink-0 border-r border-border bg-chrome md:block">
          <div className="sticky top-0 h-screen w-64">{sidebarContent}</div>
        </aside>
      )}

      <AnimatePresence>
        {mobileOpen && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.16 }}
            className="fixed inset-0 z-50 flex md:hidden"
          >
            <div className="fixed inset-0 bg-backdrop" onClick={() => setMobileOpen(false)} />
            <motion.aside
              initial={{ x: -260 }}
              animate={{ x: 0 }}
              exit={{ x: -260 }}
              transition={{ duration: 0.22, ease: [0.32, 0.72, 0, 1] }}
              className="relative z-10 h-full w-64 border-r border-border bg-chrome shadow-lg"
            >
              <button
                type="button"
                aria-label="Close navigation menu"
                onClick={() => setMobileOpen(false)}
                className="absolute right-3 top-3 rounded-md p-1 text-fg-muted hover:bg-sunken"
              >
                <X className="size-4" aria-hidden="true" />
              </button>
              {sidebarContent}
            </motion.aside>
          </motion.div>
        )}
      </AnimatePresence>

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-30 flex h-14 items-center justify-between border-b border-border bg-chrome/90 px-4 backdrop-blur-md md:px-6">
          <div className="flex min-w-0 items-center gap-2.5">
            <button
              type="button"
              aria-label="Open navigation menu"
              onClick={() => setMobileOpen(true)}
              className="rounded-md p-1.5 text-fg-muted hover:bg-sunken hover:text-fg md:hidden"
            >
              <Menu className="size-5" aria-hidden="true" />
            </button>
            <button
              type="button"
              aria-label={sidebarOpen ? "Collapse sidebar" : "Expand sidebar"}
              onClick={() => setSidebarOpen((v) => !v)}
              className="hidden rounded-md p-1.5 text-fg-muted hover:bg-sunken hover:text-fg md:inline-flex"
            >
              {sidebarOpen ? (
                <PanelLeftClose className="size-4" aria-hidden="true" />
              ) : (
                <PanelLeftOpen className="size-4" aria-hidden="true" />
              )}
            </button>
            <div className="flex items-center gap-2 truncate text-sm">
              <span className="hidden text-fg-subtle sm:inline">BatchNotes</span>
              <span className="hidden text-fg-subtle sm:inline">/</span>
              <span className="truncate font-bold text-fg">{title}</span>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <CommandPalette />
            <span className="hidden rounded-full border border-primary/20 bg-primary-soft px-2.5 py-0.5 font-mono text-xs font-semibold text-primary lg:inline-block">
              {user.section}
            </span>
            <button
              type="button"
              onClick={toggleTheme}
              aria-label={dark ? "Switch to light mode" : "Switch to dark mode"}
              className="rounded-lg border border-border bg-surface p-1.5 text-fg-muted hover:bg-sunken hover:text-fg"
            >
              {dark ? <Sun className="size-4" aria-hidden="true" /> : <Moon className="size-4" aria-hidden="true" />}
            </button>
            <Link
              href="/contribute"
              className="inline-flex items-center gap-1.5 rounded-lg bg-primary px-3 py-1.5 text-xs font-bold whitespace-nowrap text-on-primary shadow-xs transition-opacity hover:opacity-90"
            >
              <Plus className="size-3.5" aria-hidden="true" />
              <span>Contribute</span>
            </Link>
          </div>
        </header>

        <main className="mx-auto w-full max-w-6xl flex-1 p-4 md:p-6">{children}</main>
      </div>
    </div>
  );
}
