"use client";

import { AlertTriangle, CheckCircle2, LogOut, ShieldCheck, Trash2 } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { useAuth } from "@/components/AuthContext";
import { DeleteAccountModal } from "@/components/DeleteAccountModal";
import EqualizerLoader from "@/components/EqualizerLoader";
import { useToast } from "@/components/ToastProvider";
import { PRIVACY_POLICY_META } from "@/content/privacyPolicy";
import { MIN_AGE, formatAgeValidationError, formatMinimumAgeLabel } from "@/lib/agePolicy";
import { acceptAgeConsent, clearBrowserStorageForAccountDeletion } from "@/lib/api";

/**
 * Blocking one-time confirmation gate shown on login for existing accounts or when
 * the required minimum age threshold increases beyond what the user previously confirmed.
 * Declining lets the user sign out or immediately delete their account without being blocked.
 */
export function AgeConsentGate() {
  const { user, refreshProfile, signOut } = useAuth();
  const { showToast } = useToast();
  const router = useRouter();
  const requiredAge = user?.minAge ?? MIN_AGE;

  const [confirmed, setConfirmed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [declining, setDeclining] = useState(false);
  const [error, setError] = useState("");
  const [deleteOpen, setDeleteOpen] = useState(false);

  const handleAccept = async (event: FormEvent) => {
    event.preventDefault();
    if (busy) return;
    if (!confirmed) {
      setError(formatAgeValidationError(requiredAge));
      return;
    }

    setBusy(true);
    setError("");
    const res = await acceptAgeConsent(true);
    setBusy(false);

    if (!res.ok) {
      setError(res.error);
      return;
    }
    await refreshProfile();
    showToast("Age eligibility and Privacy Policy confirmation recorded.", "success");
  };

  const handleDeclineSignOut = async () => {
    setBusy(true);
    try {
      await signOut();
    } catch {
      // Ignore client sign-out error cleanly
    }
    clearBrowserStorageForAccountDeletion();
    showToast(`You have been signed out. BatchNotes requires users to be ${requiredAge} or older.`, "info");
    router.replace("/");
  };

  const handleAccountDeleted = async () => {
    setDeleteOpen(false);
    showToast("Your BatchNotes account and uploaded data have been permanently deleted.", "success");
    try {
      await signOut();
    } catch {
      // Ignore client sign-out error cleanly
    }
    clearBrowserStorageForAccountDeletion();
    router.replace("/");
  };

  return (
    <div className="flex min-h-screen items-center justify-center bg-bg px-4 py-10">
      <div className="w-full max-w-lg rounded-2xl border border-border-strong bg-surface p-6 shadow-md sm:p-7">
        <div className="flex items-center gap-3 border-b border-border pb-4">
          <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-primary-soft text-primary">
            <ShieldCheck className="size-5" aria-hidden="true" />
          </span>
          <div>
            <p className="font-mono text-xs font-bold uppercase tracking-wider text-primary">
              One-Time Account Confirmation
            </p>
            <h1 className="font-display text-xl font-bold text-fg sm:text-2xl">
              Confirm {formatMinimumAgeLabel(requiredAge)} Eligibility &amp; Privacy Policy
            </h1>
          </div>
        </div>

        <div className="mt-4 rounded-xl border border-border bg-bg px-3.5 py-2.5 text-xs text-fg-muted">
          Signed in as <strong className="text-fg">{user?.fullName || "User"}</strong> (
          <span className="font-mono text-fg">{user?.email || "campus account"}</span>)
        </div>

        <p className="mt-4 text-sm leading-relaxed text-fg-muted">
          BatchNotes is restricted to users aged <strong className="text-fg">{requiredAge} or older</strong> and is not
          directed at anyone under {requiredAge}. We do not collect your date of birth, track you across websites,
          or show ads. Before accessing notes or uploading PDFs, confirm our{" "}
          <Link href="/privacy" className="font-bold text-primary underline underline-offset-2 hover:opacity-80">
            Privacy Policy (version {PRIVACY_POLICY_META.lastUpdated})
          </Link>
          .
        </p>

        {error && (
          <div
            role="alert"
            className="mt-4 flex items-start gap-2 rounded-xl border border-danger/35 bg-danger-soft px-3.5 py-2.5 text-xs font-medium text-danger"
          >
            <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
            <span>{error}</span>
          </div>
        )}

        <form onSubmit={handleAccept} noValidate className="mt-5 space-y-4">
          <label
            htmlFor="age-gate-confirm"
            className="flex min-h-11 cursor-pointer items-start gap-3 rounded-xl border border-border bg-bg p-3.5 text-sm text-fg transition-colors hover:bg-sunken/60"
          >
            <input
              id="age-gate-confirm"
              type="checkbox"
              checked={confirmed}
              disabled={busy}
              onChange={(e) => {
                setConfirmed(e.target.checked);
                if (error) setError("");
              }}
              className="mt-0.5 size-5 shrink-0 accent-primary"
            />
            <span className="leading-snug">
              I confirm I am <strong>{requiredAge} or older</strong> and have read the{" "}
              <Link href="/privacy" className="font-bold text-primary underline underline-offset-2 hover:opacity-80">
                Privacy Policy
              </Link>
              .
            </span>
          </label>

          <div className="flex flex-col gap-2.5 sm:flex-row">
            <button
              type="submit"
              disabled={busy}
              className="inline-flex min-h-11 min-w-52 flex-1 items-center justify-center gap-2 rounded-xl bg-primary px-4 py-2.5 text-sm font-bold text-on-primary transition-opacity hover:opacity-90 disabled:opacity-50"
            >
              {busy ? (
                <EqualizerLoader size="sm" label="Saving confirmation…" />
              ) : (
                <>
                  <CheckCircle2 className="size-4" aria-hidden="true" />
                  <span>Confirm &amp; Continue</span>
                </>
              )}
            </button>

            <button
              type="button"
              disabled={busy}
              onClick={() => {
                setDeclining((prev) => !prev);
                setError("");
              }}
              className="inline-flex min-h-11 items-center justify-center rounded-xl border border-border-strong bg-surface px-4 py-2.5 text-sm font-semibold text-fg-muted transition-colors hover:bg-sunken hover:text-fg disabled:opacity-50"
            >
              Decline / Under {requiredAge}
            </button>
          </div>
        </form>

        {declining && (
          <div className="mt-4 rounded-xl border border-warning/40 bg-warning-soft/50 p-4 text-xs leading-relaxed text-fg">
            <p className="font-bold text-warning">If you are under {requiredAge} or choose not to accept:</p>
            <p className="mt-1 text-fg-muted">
              You cannot access BatchNotes content. You may sign out right now or permanently delete your account and uploaded files.
            </p>
            <div className="mt-3 flex flex-wrap gap-2.5">
              <button
                type="button"
                disabled={busy}
                onClick={handleDeclineSignOut}
                className="inline-flex min-h-11 items-center gap-1.5 rounded-lg border border-border bg-surface px-3.5 py-2 text-xs font-bold text-fg hover:bg-sunken disabled:opacity-50"
              >
                <LogOut className="size-3.5" aria-hidden="true" />
                Sign Out
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => setDeleteOpen(true)}
                className="inline-flex min-h-11 items-center gap-1.5 rounded-lg bg-danger px-3.5 py-2 text-xs font-bold text-on-danger hover:opacity-90 disabled:opacity-50"
              >
                <Trash2 className="size-3.5" aria-hidden="true" />
                Delete My Account
              </button>
              <Link
                href="/account-deletion"
                className="inline-flex min-h-11 items-center rounded-lg px-2 text-xs font-semibold text-primary underline underline-offset-2 hover:opacity-80"
              >
                Deletion guide
              </Link>
            </div>
          </div>
        )}
      </div>

      <DeleteAccountModal
        open={deleteOpen}
        onClose={() => setDeleteOpen(false)}
        onDeleted={handleAccountDeleted}
      />
    </div>
  );
}
