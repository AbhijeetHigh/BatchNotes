import type { Metadata } from "next";
import Link from "next/link";
import { AlertCircle, ArrowUpRight, Printer, Trash2 } from "lucide-react";
import { PublicLegalLayout } from "@/components/PublicLegalLayout";
import { MIN_AGE } from "@/lib/agePolicy";
import {
  POLICY_PLACEHOLDERS,
  PRIVACY_POLICY_META,
  PRIVACY_POLICY_SECTIONS,
} from "@/content/privacyPolicy";

export const metadata: Metadata = {
  title: "Privacy Policy — BatchNotes",
  description:
    "How BatchNotes collects, stores, verifies, and deletes academic profile data, contributed PDFs, and AI study reviews.",
};

export default function PrivacyPolicyPage() {
  return (
    <PublicLegalLayout
      badge="Privacy Policy"
      title="BatchNotes Privacy Policy"
      subtitle="Transparent documentation of what data BatchNotes collects, which services process it, how AI verification works, and how you can export or permanently delete your account and notes."
      lastUpdated={PRIVACY_POLICY_META.lastUpdated}
    >
      <div className="grid items-start gap-8 lg:grid-cols-[240px_minmax(0,1fr)]">
        {/* Table of Contents (Hidden on Print) */}
        <aside className="rounded-2xl border border-border bg-surface p-4 shadow-xs lg:sticky lg:top-24 print:hidden">
          <p className="text-xs font-bold uppercase tracking-wider text-fg-subtle">
            Contents
          </p>
          <nav aria-label="Privacy policy table of contents" className="mt-3 space-y-1">
            {PRIVACY_POLICY_SECTIONS.map((section) => (
              <a
                key={section.id}
                href={`#${section.id}`}
                className="block rounded-lg px-2.5 py-1.5 text-xs font-medium text-fg-muted transition-colors hover:bg-sunken hover:text-fg"
              >
                {section.title}
              </a>
            ))}
            <a
              href="#maintainer-todos"
              className="block rounded-lg px-2.5 py-1.5 text-xs font-medium text-warning transition-colors hover:bg-warning-soft/50"
            >
              Draft TODO Checklist
            </a>
          </nav>

          <div className="mt-4 space-y-2 border-t border-border pt-4">
            <Link
              href="/account-deletion"
              className="flex min-h-10 items-center justify-between gap-2 rounded-lg border border-danger/30 bg-danger-soft/45 px-3 py-2 text-xs font-bold text-danger transition-opacity hover:opacity-85"
            >
              <span className="inline-flex items-center gap-1.5">
                <Trash2 className="size-3.5" aria-hidden="true" />
                Delete Account Guide
              </span>
              <ArrowUpRight className="size-3.5" aria-hidden="true" />
            </Link>
            <p className="flex items-center gap-1.5 px-1 text-[11px] text-fg-subtle">
              <Printer className="size-3.5 shrink-0" aria-hidden="true" />
              Print-ready page (<span className="font-mono">Ctrl/Cmd+P</span>)
            </p>
          </div>
        </aside>

        {/* Long-Form Policy Content */}
        <article className="min-w-0 space-y-8">
          <div className="rounded-xl border border-info/30 bg-info-soft/55 p-4 text-xs leading-relaxed text-fg">
            <strong className="text-info">Draft Notice:</strong> {PRIVACY_POLICY_META.draftNotice}
          </div>

          {PRIVACY_POLICY_SECTIONS.map((section) => (
            <section
              key={section.id}
              id={section.id}
              aria-labelledby={`${section.id}-title`}
              className="scroll-mt-24 break-inside-avoid rounded-2xl border border-border bg-surface p-6 shadow-xs print:border-border-strong print:shadow-none"
            >
              <h2
                id={`${section.id}-title`}
                className="font-display text-xl font-bold text-fg sm:text-2xl"
              >
                {section.title}
              </h2>

              <div className="mt-3 max-w-[68ch] space-y-3 text-sm leading-relaxed text-fg-muted sm:text-[15px]">
                {section.paragraphs.map((paragraph, index) => (
                  <p key={index}>{paragraph}</p>
                ))}
              </div>

              {section.bullets && (
                <ul className="mt-4 max-w-[68ch] space-y-2.5 border-t border-border/70 pt-4 text-sm leading-relaxed text-fg-muted">
                  {section.bullets.map((bullet) => (
                    <li key={bullet.label} className="flex flex-col gap-0.5">
                      <span className="font-bold text-fg">{bullet.label}</span>
                      <span>{bullet.detail}</span>
                    </li>
                  ))}
                </ul>
              )}

              {section.note && (
                <div className="mt-4 rounded-xl border border-warning/35 bg-warning-soft/50 px-3.5 py-2.5 text-xs leading-relaxed text-fg">
                  {section.note}
                </div>
              )}

              {section.id === "your-rights" && (
                <div className="mt-4 pt-2 print:hidden">
                  <Link
                    href="/account-deletion"
                    className="inline-flex min-h-10 items-center gap-1.5 rounded-lg border border-border-strong bg-bg px-3.5 py-2 text-xs font-bold text-fg transition-colors hover:bg-sunken"
                  >
                    <Trash2 className="size-3.5 text-danger" aria-hidden="true" />
                    View step-by-step Account Deletion instructions
                  </Link>
                </div>
              )}

              {(section.id === "children-age" || section.id === "contact") && (
                <div className="mt-4 flex flex-wrap gap-2.5 pt-1 print:hidden">
                  {PRIVACY_POLICY_META.contactEmails.map((email) => (
                    <a
                      key={email}
                      href={
                        section.id === "children-age"
                          ? `mailto:${email}?subject=${encodeURIComponent(`Report Under-${MIN_AGE} Account — BatchNotes`)}`
                          : `mailto:${email}?subject=${encodeURIComponent("BatchNotes Privacy Inquiry")}`
                      }
                      className="inline-flex min-h-10 items-center rounded-lg border border-border-strong bg-bg px-3 py-1.5 font-mono text-xs font-semibold text-primary transition-colors hover:bg-sunken"
                    >
                      {email}
                    </a>
                  ))}
                </div>
              )}
            </section>
          ))}

          {/* Explicit Draft TODO Checklist */}
          <section
            id="maintainer-todos"
            aria-labelledby="maintainer-todos-title"
            className="scroll-mt-24 break-inside-avoid rounded-2xl border border-warning/40 bg-warning-soft/45 p-6"
          >
            <div className="flex items-start gap-2.5">
              <AlertCircle className="mt-0.5 size-5 shrink-0 text-warning" aria-hidden="true" />
              <div>
                <h2 id="maintainer-todos-title" className="font-display text-lg font-bold text-fg">
                  Maintainer Checklist: Placeholders to Fill Before Publishing
                </h2>
                <p className="mt-1 text-xs leading-relaxed text-fg-muted">
                  This document is a technical draft and not legal advice. Before publishing or submitting to app stores, replace every placeholder below in{" "}
                  <span className="font-mono text-fg">src/content/privacyPolicy.ts</span> with verified operational details and have the final policy reviewed:
                </p>
              </div>
            </div>

            <dl className="mt-4 divide-y divide-border/70 rounded-xl border border-border bg-surface px-4 py-1 text-xs">
              {POLICY_PLACEHOLDERS.map((item) => (
                <div key={item.token} className="grid gap-1 py-2.5 sm:grid-cols-[minmax(0,220px)_minmax(0,1fr)] sm:gap-4">
                  <dt className="font-mono font-bold text-fg">{item.token}</dt>
                  <dd className="text-fg-muted">{item.meaning}</dd>
                </div>
              ))}
            </dl>
          </section>
        </article>
      </div>
    </PublicLegalLayout>
  );
}
