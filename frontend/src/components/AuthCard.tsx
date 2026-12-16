"use client";

import { GoogleAuthProvider, signInWithPopup } from "firebase/auth";
import { ShieldCheck } from "lucide-react";
import Link from "next/link";
import { useRef, useState } from "react";
import { useAuth } from "@/components/AuthContext";
import EqualizerLoader from "@/components/EqualizerLoader";
import { acceptAgeConsent } from "@/lib/api";
import { MIN_AGE, formatAgeValidationError, formatMinimumAgeLabel } from "@/lib/agePolicy";
import { auth, firebaseInitError } from "@/lib/firebase";
import { cn } from "@/lib/utils";

const MAX_SIGNIN_ATTEMPTS = 5;
const SIGNIN_COOLDOWN_MS = 60_000;

interface AuthCardProps {
  id?: string;
  embedded?: boolean;
}

/**
 * BatchNotes uses verified college Google accounts only.
 * The backend independently verifies the Firebase token and email domain;
 * this client-side check is only an early, user-friendly rejection.
 */
export function AuthCard({ id = "auth-panel", embedded = false }: AuthCardProps) {
  const { syncProfile, signOut } = useAuth();
  const [busy, setBusy] = useState(false);
  const [ageConfirmed, setAgeConfirmed] = useState(false);
  const [error, setError] = useState("");
  const [cooldownUntil, setCooldownUntil] = useState(0);
  const failedAttemptsRef = useRef(0);
  const checkboxRef = useRef<HTMLInputElement>(null);
  const checkboxId = `${id}-age-confirm`;

  const handleGoogleSignIn = async () => {
    if (Date.now() < cooldownUntil) {
      const secs = Math.max(1, Math.ceil((cooldownUntil - Date.now()) / 1000));
      setError(`Too many sign-in attempts. Please wait ${secs}s before trying again.`);
      return;
    }
    if (!ageConfirmed) {
      setError(formatAgeValidationError());
      checkboxRef.current?.focus();
      return;
    }
    if (!auth) {
      setError(firebaseInitError || "Firebase is not configured.");
      return;
    }

    setBusy(true);
    setError("");
    try {
      const provider = new GoogleAuthProvider();
      provider.setCustomParameters({ prompt: "select_account" });
      const credential = await signInWithPopup(auth, provider);
      if (!credential.user.emailVerified) {
        await signOut();
        throw new Error("Your Google account email must be verified before signing in.");
      }

      const consentRes = await acceptAgeConsent(true);
      if (!consentRes.ok) {
        if (
          consentRes.error.includes("Only authorised") ||
          consentRes.error.includes("verified college") ||
          consentRes.error.includes("Google sign-in")
        ) {
          await signOut();
        }
        throw new Error(consentRes.error);
      }

      const result = await syncProfile();
      if (result.error) {
        if (
          result.error.includes("Only authorised") ||
          result.error.includes("verified college") ||
          result.error.includes("Google sign-in")
        ) {
          await signOut();
        }
        throw new Error(result.error);
      }
      failedAttemptsRef.current = 0;
      setCooldownUntil(0);
    } catch (err) {
      failedAttemptsRef.current += 1;
      if (failedAttemptsRef.current >= MAX_SIGNIN_ATTEMPTS) {
        setCooldownUntil(Date.now() + SIGNIN_COOLDOWN_MS);
        failedAttemptsRef.current = 0;
      }
      setError(err instanceof Error ? err.message : "Google sign-in failed. Please try again.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <section
      id={id}
      aria-label="College Google account sign in"
      className={cn(
        embedded ? "p-1" : "rounded-2xl border border-border bg-surface p-6 shadow-md sm:p-7",
      )}
    >
      <div className="mb-5 flex items-center gap-3 border-b border-border pb-4">
        <span className="grid size-10 place-items-center rounded-xl bg-primary-soft text-primary">
          <ShieldCheck className="size-5" aria-hidden="true" />
        </span>
        <div>
          <h2 className="font-display text-2xl font-bold text-fg">College Sign In</h2>
          <p className="mt-1 text-xs text-fg-muted">Use your official college Google account.</p>
        </div>
      </div>

      {(error || firebaseInitError) && (
        <div role="alert" className="mb-4 rounded-xl border border-danger/40 bg-danger-soft px-3.5 py-2.5 text-xs font-medium text-danger">
          {error || firebaseInitError}
        </div>
      )}

      <label
        htmlFor={checkboxId}
        className="mb-4 flex min-h-11 cursor-pointer items-start gap-2.5 rounded-xl border border-border bg-bg px-3.5 py-3 text-xs leading-relaxed text-fg transition-colors hover:bg-sunken/60"
      >
        <input
          ref={checkboxRef}
          id={checkboxId}
          type="checkbox"
          required
          checked={ageConfirmed}
          disabled={busy || !auth}
          aria-invalid={Boolean(error && !ageConfirmed)}
          onChange={(e) => {
            setAgeConfirmed(e.target.checked);
            if (error) setError("");
          }}
          className="mt-0.5 size-4 shrink-0 accent-primary"
        />
        <span>
          I confirm I am <strong>{MIN_AGE} or older</strong> and have read the{" "}
          <Link href="/privacy" className="font-semibold text-primary underline underline-offset-2 hover:opacity-80">
            Privacy Policy
          </Link>
          .
        </span>
      </label>

      <button
        type="button"
        onClick={handleGoogleSignIn}
        disabled={busy || !auth}
        className="flex h-12 w-full items-center justify-center gap-2.5 rounded-xl border border-border bg-bg px-4 text-sm font-bold text-fg transition-colors hover:bg-sunken disabled:opacity-50"
      >
        {busy ? (
          <EqualizerLoader size="sm" label="Verifying college account…" />
        ) : (
          <>
            <svg className="size-4 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
              <path fill="#4285F4" d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z" />
              <path fill="#34A853" d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z" />
              <path fill="#FBBC05" d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z" />
              <path fill="#EA4335" d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z" />
            </svg>
            <span>Continue with Google</span>
          </>
        )}
      </button>

      <div className="mt-4 rounded-xl border border-border bg-bg px-3.5 py-3 text-xs leading-relaxed text-fg-muted">
        <p><strong className="text-fg">Students:</strong> @tint.edu.in</p>
        <p className="mt-1"><strong className="text-fg">Faculty:</strong> @tict.edu.in</p>
        <p className="mt-2">
          Personal Gmail and other email domains are not permitted. {formatMinimumAgeLabel()} users only (self-declared; no date of birth is collected).
        </p>
      </div>
    </section>
  );
}
