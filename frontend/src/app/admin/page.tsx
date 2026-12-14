"use client";

import { ShieldCheck } from "lucide-react";
import { AdminShell } from "@/components/AdminShell";
import { useAuth } from "@/components/AuthContext";

export default function AdminOverviewPage() {
  const { user } = useAuth();

  return (
    <AdminShell
      title="Admin Console"
      subtitle="Allowlisted operator workspace verified cryptographically via Firebase ID tokens."
    >
      <section className="rounded-xl border border-border bg-surface p-6 shadow-xs">
        <div className="flex items-start gap-3">
          <span className="grid size-10 shrink-0 place-items-center rounded-lg bg-primary-soft text-primary">
            <ShieldCheck className="size-5" aria-hidden="true" />
          </span>
          <div>
            <h2 className="font-display text-lg font-bold text-fg">Authorization Active</h2>
            <p className="mt-1 text-sm text-fg-muted">
              Signed in as <strong className="text-fg">{user?.fullName || "Admin"}</strong> (
              <span className="font-mono text-xs text-fg">{user?.id || "verified UID"}</span>).
            </p>
            <p className="mt-2 text-xs text-fg-subtle">
              Moderation queue, upload analytics, user management, and audit log tools will appear here as subsequent phases are completed.
            </p>
          </div>
        </div>
      </section>
    </AdminShell>
  );
}
