import type { Metadata } from "next";
import Link from "next/link";
import { Mail, ShieldCheck, Trash2 } from "lucide-react";
import { AccountDeletionQuickAction, PublicLegalLayout } from "@/components/PublicLegalLayout";
import { MIN_AGE, formatMinimumAgeLabel } from "@/lib/agePolicy";

export const metadata: Metadata = {
  title: "Account Deletion — BatchNotes",
  description:
    "How to permanently delete your BatchNotes account, uploaded PDFs, and AI reviews in-app or by email request.",
};

export default function AccountDeletionPage() {
  return (
    <PublicLegalLayout
      badge="Account & Data Removal"
      title="How to Delete Your BatchNotes Account"
      subtitle="Instructions for permanently deleting your BatchNotes profile, uploaded notes, PDF files, and Firebase sign-in access — either self-service in the app or by email if you can no longer sign in."
      lastUpdated="2026-12-15"
    >
      <div className="space-y-8">
        <div className="grid gap-6 md:grid-cols-2">
          <section
            aria-labelledby="in-app-deletion-heading"
            className="flex flex-col justify-between rounded-2xl border border-border bg-surface p-6 shadow-xs"
          >
            <div>
              <div className="flex items-center gap-2.5">
                <span className="grid size-9 place-items-center rounded-lg bg-danger-soft text-danger">
                  <Trash2 className="size-4" aria-hidden="true" />
                </span>
                <h2 id="in-app-deletion-heading" className="font-display text-xl font-bold text-fg">
                  Option 1: Delete in the app (Immediate)
                </h2>
              </div>
              <p className="mt-3 text-sm leading-relaxed text-fg-muted">
                If you still have access to your registered college Google account (<span className="font-mono">@tint.edu.in</span> or{" "}
                <span className="font-mono">@tict.edu.in</span>), you can delete your account immediately:
              </p>
              <ol className="mt-4 list-decimal space-y-2 pl-5 text-sm leading-relaxed text-fg-muted">
                <li>
                  Sign in to BatchNotes and open <strong className="text-fg">My Profile</strong> (<span className="font-mono">/profile</span>).
                </li>
                <li>
                  Scroll to the <strong className="text-fg">Danger zone</strong> section and select{" "}
                  <strong className="text-fg">Delete my account</strong>.
                </li>
                <li>
                  Review what will be removed, type <span className="rounded bg-danger-soft px-1.5 py-0.5 font-mono text-xs font-bold text-danger">DELETE</span>, and complete fresh Google re-authentication (required within 5 minutes of deletion).
                </li>
                <li>
                  Once deletion finishes, you are signed out, device caches are cleared, and you return to the home page.
                </li>
              </ol>
            </div>

            <div>
              <AccountDeletionQuickAction />
            </div>
          </section>

          <section
            aria-labelledby="email-deletion-heading"
            className="flex flex-col justify-between rounded-2xl border border-border bg-surface p-6 shadow-xs"
          >
            <div>
              <div className="flex items-center gap-2.5">
                <span className="grid size-9 place-items-center rounded-lg bg-primary-soft text-primary">
                  <Mail className="size-4" aria-hidden="true" />
                </span>
                <h2 id="email-deletion-heading" className="font-display text-xl font-bold text-fg">
                  Option 2: Request deletion by email
                </h2>
              </div>
              <p className="mt-3 text-sm leading-relaxed text-fg-muted">
                {`If you graduated, lost access to your college Google account, want to report an account below the minimum age (${MIN_AGE}), or cannot complete in-app re-authentication, email your request to our privacy maintainers (Samriddha Majumder & Ashmit Samanta, Techno International New Town):`}
              </p>

              <div className="mt-3 flex flex-col gap-2 rounded-xl border border-border bg-sunken px-4 py-3 font-mono text-xs font-bold text-fg sm:text-sm">
                <a
                  href="mailto:majumder.kol54@gmail.com?subject=BatchNotes%20Account%20Deletion%20Request"
                  className="text-primary underline underline-offset-2 hover:opacity-80"
                >
                  majumder.kol54@gmail.com
                </a>
                <a
                  href="mailto:ashmitsamanta2007@gmail.com?subject=BatchNotes%20Account%20Deletion%20Request"
                  className="text-primary underline underline-offset-2 hover:opacity-80"
                >
                  ashmitsamanta2007@gmail.com
                </a>
              </div>

              <p className="mt-4 text-sm font-semibold text-fg">Include these details so we can verify ownership:</p>
              <ul className="mt-2 list-disc space-y-1.5 pl-5 text-sm leading-relaxed text-fg-muted">
                <li>
                  Subject line: <span className="font-mono text-fg">BatchNotes Account Deletion Request</span>
                </li>
                <li>Your registered college email address (<span className="font-mono">@tint.edu.in</span> or <span className="font-mono">@tict.edu.in</span>)</li>
                <li>Your registered Student ID (if a student account) and Section</li>
                <li>Confirmation that you want your account, uploaded PDFs, and AI reviews permanently deleted</li>
              </ul>
            </div>

            <p className="mt-5 rounded-xl border border-info/25 bg-info-soft px-3.5 py-2.5 text-xs leading-relaxed text-info">
              Expected processing time: <strong>TODO_DELETION_RESPONSE_DAYS</strong> after ownership verification.
            </p>
          </section>
        </div>

        <section
          aria-labelledby="deletion-scope-heading"
          className="rounded-2xl border border-border bg-surface p-6 shadow-xs"
        >
          <div className="flex items-center gap-2.5">
            <span className="grid size-9 place-items-center rounded-lg bg-success-soft text-success">
              <ShieldCheck className="size-4" aria-hidden="true" />
            </span>
            <h2 id="deletion-scope-heading" className="font-display text-xl font-bold text-fg">
              What gets deleted vs. what cannot be removed
            </h2>
          </div>

          <div className="mt-5 grid gap-6 md:grid-cols-2">
            <div>
              <h3 className="text-sm font-bold text-fg">Permanently deleted</h3>
              <ul className="mt-2 list-disc space-y-1.5 pl-5 text-sm leading-relaxed text-fg-muted">
                <li>{`Your profile record (name, college email, Student ID, section, role, minimum-age (${formatMinimumAgeLabel()}) confirmation record, timestamps)`}</li>
                <li>Every note contribution you created, extracted PDF/OCR text, and AI review outputs</li>
                <li>Moderation reports you submitted and reports targeting notes you uploaded</li>
                <li>All PDF files you uploaded from server disk or Hugging Face S3 object storage</li>
                <li>Any faculty assignment entries and your creator/reviewer UID references on generated module documents</li>
                <li>Your Firebase Authentication account for BatchNotes and browser caches on your signed-in device</li>
              </ul>
            </div>

            <div>
              <h3 className="text-sm font-bold text-fg">Retained or outside remote recall</h3>
              <ul className="mt-2 list-disc space-y-1.5 pl-5 text-sm leading-relaxed text-fg-muted">
                <li>JSON backups you previously exported or screenshots/copies saved by other viewers</li>
                <li>Concepts already merged into published multi-contributor module study guides</li>
                <li>Non-PII security/moderation audit log timeline with user UID references pseudonymized using a one-way SHA-256 hash (<span className="font-mono text-fg">deleted:&lt;hash&gt;</span>)</li>
                <li>Text or page images already sent to external AI/OCR providers (Gemini or OpenAI) when enabled</li>
                <li>
                  Infrastructure database backups (retained up to <span className="font-mono text-fg">TODO_BACKUP_RETENTION</span>) and
                  host runtime logs (retained up to <span className="font-mono text-fg">TODO_LOG_RETENTION</span>)
                </li>
              </ul>
            </div>
          </div>
        </section>

        <section
          aria-labelledby="deletion-todos-heading"
          className="rounded-xl border border-warning/35 bg-warning-soft/50 p-5 text-xs leading-relaxed text-fg"
        >
          <h2 id="deletion-todos-heading" className="font-bold text-warning">
            Maintainer Placeholders to Fill Before Publication
          </h2>
          <p className="mt-1 text-fg-muted">
            Replace the following placeholders in this page before store submission: <span className="font-mono text-fg">TODO_DELETION_RESPONSE_DAYS</span>,{" "}
            <span className="font-mono text-fg">TODO_BACKUP_RETENTION</span>, and{" "}
            <span className="font-mono text-fg">TODO_LOG_RETENTION</span>. This page is informational draft copy and not legal advice. For full data processing details, review our{" "}
            <Link href="/privacy" className="font-bold text-primary underline underline-offset-2 hover:opacity-80">
              Privacy Policy
            </Link>
            .
          </p>
        </section>
      </div>
    </PublicLegalLayout>
  );
}
