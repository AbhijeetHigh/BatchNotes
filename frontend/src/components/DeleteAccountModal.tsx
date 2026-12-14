"use client";

import {
  EmailAuthProvider,
  GoogleAuthProvider,
  reauthenticateWithCredential,
  reauthenticateWithPopup,
} from "firebase/auth";
import { AlertTriangle, Loader2, RefreshCw, ShieldAlert, X } from "lucide-react";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { useAuth } from "@/components/AuthContext";
import { deleteAccount } from "@/lib/api";
import { auth, firebaseErrorMessage } from "@/lib/firebase";
import { cn } from "@/lib/utils";

interface DeleteAccountModalProps {
  open: boolean;
  onClose: () => void;
  onDeleted: () => Promise<void> | void;
}

const REQUEST_TIMEOUT_MS = 45_000;
const SLOW_SERVER_HINT_MS = 4_500;
const LOCAL_REAUTH_WINDOW_MS = 4 * 60 * 1000;

export function DeleteAccountModal({ open, onClose, onDeleted }: DeleteAccountModalProps) {
  const { firebaseUser, user } = useAuth();
  const [confirmText, setConfirmText] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [phaseLabel, setPhaseLabel] = useState("");
  const [slowServerHint, setSlowServerHint] = useState(false);
  const [error, setError] = useState("");
  const [canRetryApiOnly, setCanRetryApiOnly] = useState(false);

  const dialogRef = useRef<HTMLDivElement>(null);
  const confirmInputRef = useRef<HTMLInputElement>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);
  const freshTokenRef = useRef<{ token: string; obtainedAt: number } | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  const hasPasswordProvider = Boolean(
    firebaseUser?.providerData.some((provider) => provider.providerId === "password"),
  );
  const hasGoogleProvider =
    Boolean(firebaseUser?.providerData.some((provider) => provider.providerId === "google.com")) ||
    !hasPasswordProvider;
  const requiresPasswordInput = hasPasswordProvider && !hasGoogleProvider;

  const isConfirmedTyped = confirmText.trim() === "DELETE";

  useEffect(() => {
    if (!open) {
      abortRef.current?.abort();
      abortRef.current = null;
      return;
    }

    previousFocusRef.current =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;
    setConfirmText("");
    setPassword("");
    setBusy(false);
    setPhaseLabel("");
    setSlowServerHint(false);
    setError("");
    setCanRetryApiOnly(false);
    freshTokenRef.current = null;

    const timer = window.setTimeout(() => {
      confirmInputRef.current?.focus();
    }, 20);

    return () => {
      window.clearTimeout(timer);
      previousFocusRef.current?.focus();
    };
  }, [open]);

  useEffect(() => {
    if (!open) return;

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        if (!busy) {
          event.preventDefault();
          onClose();
        }
        return;
      }

      if (event.key !== "Tab" || !dialogRef.current) return;
      const focusables = Array.from(
        dialogRef.current.querySelectorAll<HTMLElement>(
          'button:not(:disabled), [href], input:not(:disabled), select:not(:disabled), textarea:not(:disabled), [tabindex]:not([tabindex="-1"])',
        ),
      ).filter((el) => el.offsetParent !== null);

      if (focusables.length === 0) return;
      const first = focusables[0];
      const last = focusables[focusables.length - 1];

      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [open, busy, onClose]);

  if (!open) return null;

  const performBackendDeletion = async (token: string) => {
    setPhaseLabel("Removing notes, PDFs, profile, and login...");
    setSlowServerHint(false);

    const slowTimer = window.setTimeout(() => {
      setSlowServerHint(true);
    }, SLOW_SERVER_HINT_MS);

    const controller = new AbortController();
    abortRef.current = controller;
    const timeoutTimer = window.setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);

    try {
      const res = await deleteAccount({ token, signal: controller.signal });
      if (!res.ok) {
        if (res.status === 401 || res.status === 403) {
          freshTokenRef.current = null;
          setCanRetryApiOnly(false);
        } else if (res.status === 0 || res.status === 429 || res.status >= 500) {
          setCanRetryApiOnly(true);
        }
        setError(res.error);
        return;
      }

      await onDeleted();
    } finally {
      window.clearTimeout(slowTimer);
      window.clearTimeout(timeoutTimer);
      abortRef.current = null;
      setSlowServerHint(false);
      setPhaseLabel("");
    }
  };

  const handleConfirmSubmit = async (event: FormEvent) => {
    event.preventDefault();
    if (busy) return;

    if (!isConfirmedTyped) {
      setError('Type "DELETE" exactly in the confirmation box to proceed.');
      confirmInputRef.current?.focus();
      return;
    }

    const currentUser = auth?.currentUser ?? firebaseUser;
    if (!currentUser) {
      setError("No active Firebase session found. Please sign in again.");
      return;
    }

    if (requiresPasswordInput && !password) {
      setError("Enter your current account password to verify deletion.");
      return;
    }

    setError("");
    setBusy(true);

    try {
      const cachedFresh = freshTokenRef.current;
      if (
        canRetryApiOnly &&
        cachedFresh &&
        Date.now() - cachedFresh.obtainedAt < LOCAL_REAUTH_WINDOW_MS
      ) {
        await performBackendDeletion(cachedFresh.token);
        return;
      }

      setPhaseLabel(
        requiresPasswordInput
          ? "Verifying password..."
          : "Waiting for Google re-authentication...",
      );

      if (requiresPasswordInput) {
        const email = currentUser.email || user?.email || "";
        if (!email) {
          throw new Error("Account email is unavailable for password verification.");
        }
        const credential = EmailAuthProvider.credential(email, password);
        await reauthenticateWithCredential(currentUser, credential);
      } else {
        const provider = new GoogleAuthProvider();
        provider.setCustomParameters({
          prompt: "select_account",
          ...(currentUser.email ? { login_hint: currentUser.email } : {}),
        });
        await reauthenticateWithPopup(currentUser, provider);
      }

      const freshToken = await currentUser.getIdToken(true);
      freshTokenRef.current = { token: freshToken, obtainedAt: Date.now() };
      setCanRetryApiOnly(false);
      await performBackendDeletion(freshToken);
    } catch (err) {
      setError(firebaseErrorMessage(err));
    } finally {
      setBusy(false);
      setPhaseLabel("");
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-backdrop p-4 backdrop-blur-[2px]"
      onClick={() => {
        if (!busy) onClose();
      }}
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="delete-account-modal-title"
        aria-describedby="delete-account-modal-desc"
        onClick={(e) => e.stopPropagation()}
        className="max-h-[90svh] w-full max-w-lg overflow-y-auto rounded-2xl border border-border-strong bg-raised p-5 shadow-xl sm:p-6"
      >
        <div className="flex items-start justify-between gap-3 border-b border-border pb-4">
          <div className="flex items-start gap-3">
            <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-danger-soft text-danger">
              <ShieldAlert className="size-5" aria-hidden="true" />
            </span>
            <div>
              <h2 id="delete-account-modal-title" className="font-display text-lg font-bold text-fg sm:text-xl">
                Delete your BatchNotes account
              </h2>
              <p id="delete-account-modal-desc" className="mt-0.5 text-xs font-semibold text-danger">
                This action is permanent and cannot be undone.
              </p>
            </div>
          </div>

          <button
            type="button"
            disabled={busy}
            onClick={onClose}
            aria-label="Close delete account dialog"
            className="inline-flex min-h-11 min-w-11 items-center justify-center rounded-lg text-fg-muted hover:bg-sunken hover:text-fg disabled:opacity-50"
          >
            <X className="size-4" aria-hidden="true" />
          </button>
        </div>

        <div className="mt-4 space-y-4 text-xs leading-relaxed text-fg-muted">
          <div className="rounded-xl border border-danger/30 bg-danger-soft/45 p-3.5">
            <p className="font-bold text-fg">What will be permanently deleted:</p>
            <ul className="mt-1.5 list-disc space-y-1 pl-4 text-fg-muted">
              <li>
                Your profile record (<strong className="text-fg">{user?.fullName || "Account"}</strong>, email{" "}
                <span className="font-mono text-fg">{user?.email || "registered email"}</span>
                {user?.studentId ? (
                  <>
                    , Student ID <span className="font-mono text-fg">{user.studentId}</span>
                  </>
                ) : null}
                {user?.section ? `, section ${user.section}` : ""}).
              </li>
              <li>
                All notes you uploaded, their PDF files in server/cloud storage, extracted PDF/OCR text, and linked AI review results.
              </li>
              <li>
                Any faculty assignment rows and your user ID references on generated module guides.
              </li>
              <li>
                Your Firebase Authentication account for BatchNotes and cached browser storage on this device.
              </li>
            </ul>
          </div>

          <div className="rounded-xl border border-border bg-sunken/70 p-3.5">
            <p className="font-bold text-fg">What cannot be recalled or deleted remotely:</p>
            <ul className="mt-1.5 list-disc space-y-1 pl-4 text-fg-muted">
              <li>
                JSON backups you previously downloaded via Export JSON or screenshots/copies captured on other users&apos; devices.
              </li>
              <li>
                Paraphrased content already compiled into published multi-contributor module study guides.
              </li>
              <li>
                Text or scanned page images previously processed by external AI/OCR providers (Gemini / OpenAI) under their API retention terms.
              </li>
              <li>
                Bounded infrastructure backups and server runtime logs retained temporarily by hosting providers.
              </li>
            </ul>
          </div>
        </div>

        <form onSubmit={handleConfirmSubmit} noValidate className="mt-5 space-y-4">
          <div>
            <label htmlFor="delete-account-confirm" className="mb-1.5 block text-xs font-bold text-fg">
              Type <span className="rounded bg-danger-soft px-1.5 py-0.5 font-mono text-danger">DELETE</span> to confirm
            </label>
            <input
              ref={confirmInputRef}
              id="delete-account-confirm"
              type="text"
              autoComplete="off"
              spellCheck={false}
              disabled={busy}
              value={confirmText}
              onChange={(e) => {
                setConfirmText(e.target.value);
                if (error) setError("");
              }}
              placeholder="DELETE"
              className="min-h-11 w-full rounded-lg border border-border bg-surface px-3 py-2 font-mono text-base text-fg focus:border-danger focus:outline-none disabled:opacity-50 sm:text-sm"
            />
          </div>

          {requiresPasswordInput && (
            <div>
              <label htmlFor="delete-account-password" className="mb-1.5 block text-xs font-bold text-fg">
                Current password (required for re-authentication)
              </label>
              <input
                id="delete-account-password"
                type="password"
                autoComplete="current-password"
                disabled={busy}
                value={password}
                onChange={(e) => {
                  setPassword(e.target.value);
                  if (error) setError("");
                }}
                placeholder="Enter your password"
                className="min-h-11 w-full rounded-lg border border-border bg-surface px-3 py-2 text-base text-fg focus:border-danger focus:outline-none disabled:opacity-50 sm:text-sm"
              />
            </div>
          )}

          {slowServerHint && (
            <div
              role="status"
              className="flex items-start gap-2.5 rounded-xl border border-warning/35 bg-warning-soft px-3.5 py-2.5 text-xs text-warning"
            >
              <Loader2 className="mt-0.5 size-4 shrink-0 animate-spin" aria-hidden="true" />
              <span>
                The BatchNotes server is waking up or cleaning up stored PDFs. Please wait a moment without closing this dialog.
              </span>
            </div>
          )}

          {error && (
            <div
              role="alert"
              className="flex items-start gap-2.5 rounded-xl border border-danger/35 bg-danger-soft px-3.5 py-2.5 text-xs font-medium text-danger"
            >
              <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
              <div className="flex-1">
                <p>{error}</p>
                {canRetryApiOnly && (
                  <p className="mt-1 text-[11px] opacity-90">
                    Your verification is still valid — click Retry Deletion below to try again.
                  </p>
                )}
              </div>
            </div>
          )}

          <div className="flex flex-col-reverse gap-2.5 border-t border-border pt-4 sm:flex-row sm:justify-end">
            <button
              type="button"
              disabled={busy}
              onClick={onClose}
              className="inline-flex min-h-11 items-center justify-center rounded-lg border border-border bg-surface px-4 py-2 text-sm font-semibold text-fg hover:bg-sunken disabled:opacity-50"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={busy || !isConfirmedTyped}
              className={cn(
                "inline-flex min-h-11 items-center justify-center gap-2 rounded-lg bg-danger px-4 py-2 text-sm font-bold text-on-danger transition-opacity hover:opacity-90 disabled:opacity-45",
              )}
            >
              {busy ? (
                <>
                  <Loader2 className="size-4 animate-spin" aria-hidden="true" />
                  <span>{phaseLabel || "Deleting account..."}</span>
                </>
              ) : canRetryApiOnly ? (
                <>
                  <RefreshCw className="size-4" aria-hidden="true" />
                  <span>Retry Deletion</span>
                </>
              ) : (
                <span>
                  {requiresPasswordInput
                    ? "Verify Password & Delete Account"
                    : "Re-authenticate & Delete Account"}
                </span>
              )}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
