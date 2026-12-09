"use client";

import { motion, AnimatePresence } from "motion/react";
import {
  createUserWithEmailAndPassword,
  deleteUser,
  GoogleAuthProvider,
  signInWithEmailAndPassword,
  signInWithPopup,
  updateProfile,
} from "firebase/auth";
import { Loader2, LogIn, UserPlus } from "lucide-react";
import { useState, type FormEvent } from "react";
import { useAuth } from "@/components/AuthContext";
import { useToast } from "@/components/ToastProvider";
import { AnimatedTitleSwap } from "@/components/TypeMotion";
import { saveProfile } from "@/lib/api";
import { auth, firebaseErrorMessage, firebaseInitError } from "@/lib/firebase";
import { SECTIONS } from "@/lib/subjects";
import { cn } from "@/lib/utils";

type AuthMode = "signin" | "register";
type Section = (typeof SECTIONS)[number];

interface AuthCardProps {
  id?: string;
  embedded?: boolean;
}

/** Firebase Email/Password and Google authentication panel with duplicate-ID rollback. */
export function AuthCard({ id = "auth-panel", embedded = false }: AuthCardProps) {
  const { syncProfile, setAuthSyncPaused } = useAuth();
  const { showToast } = useToast();

  const [mode, setMode] = useState<AuthMode>("signin");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const [fullName, setFullName] = useState("");
  const [studentId, setStudentId] = useState("");
  const [section, setSection] = useState<Section>("CSE 1");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");

  const handleGoogleSignIn = async () => {
    if (!auth) {
      setError(firebaseInitError || "Firebase is not configured.");
      return;
    }
    setError("");
    setBusy(true);
    try {
      const provider = new GoogleAuthProvider();
      provider.setCustomParameters({ prompt: "select_account" });

      // A popup keeps the current page alive, so we can synchronize the
      // exact Firebase user returned by Google immediately.
      const credential = await signInWithPopup(auth, provider);
      const token = await credential.user.getIdToken();
      if (!token) throw new Error("Google sign-in succeeded, but Firebase did not provide an ID token.");
      const syncRes = await syncProfile();
      if (syncRes.error) throw new Error(syncRes.error);
    } catch (err) {
      setError(firebaseErrorMessage(err));
      setBusy(false);
    }
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!auth) {
      setError(firebaseInitError || "Firebase is not configured.");
      return;
    }
    setError("");

    const cleanEmail = email.trim();
    if (!cleanEmail || !cleanEmail.includes("@")) {
      setError("Please enter a valid email address.");
      return;
    }
    if (password.length < 6) {
      setError("Password must be at least 6 characters.");
      return;
    }

    if (mode === "register") {
      if (fullName.trim().length < 2) {
        setError("Enter your full name (at least 2 characters).");
        return;
      }
      if (studentId.trim().length < 3) {
        setError("Student ID must be at least 3 characters.");
        return;
      }
    }

    setBusy(true);
    setAuthSyncPaused(true);
    try {
      if (mode === "signin") {
        await signInWithEmailAndPassword(auth, cleanEmail, password);
        const syncRes = await syncProfile();
        if (syncRes.error) {
          setError(syncRes.error);
        }
      } else {
        const cred = await createUserWithEmailAndPassword(auth, cleanEmail, password);
        try {
          await updateProfile(cred.user, { displayName: fullName.trim() });
          const profileRes = await saveProfile({
            fullName: fullName.trim(),
            studentId: studentId.trim().toUpperCase(),
            section,
          });
          if (!profileRes.ok) {
            throw new Error(profileRes.error);
          }
          const syncRes = await syncProfile();
          if (syncRes.error) {
            throw new Error(syncRes.error);
          }
          showToast("Account created for BatchNotes.", "success");
        } catch (backendErr) {
          try {
            await deleteUser(cred.user);
          } catch {
            await auth.signOut().catch(() => {});
          }
          await syncProfile().catch(() => {});
          throw backendErr;
        }
      }
    } catch (err) {
      setError(
        err instanceof Error && !("code" in err) ? err.message : firebaseErrorMessage(err),
      );
    } finally {
      setAuthSyncPaused(false);
      setBusy(false);
    }
  };

  return (
    <section
      id={id}
      aria-label="Account sign in and student registration"
      className={cn(
        embedded
          ? "p-1"
          : "rounded-2xl border border-border bg-surface p-6 shadow-md sm:p-7",
      )}
    >
      <div className="mb-5 flex items-baseline justify-between gap-4 border-b border-border pb-4">
        <div>
          <AnimatedTitleSwap
            valueKey={mode}
            as="h2"
            text={mode === "signin" ? "Student Sign In" : "Create Student Account"}
            className="font-display text-2xl font-bold text-fg"
          />
          <p className="mt-1 text-xs text-fg-muted">
            Access your CSE section hub with Google or academic email.
          </p>
        </div>
      </div>

      <div
        className="mb-5 grid grid-cols-2 rounded-xl border border-border bg-bg p-1"
        role="tablist"
        aria-label="Authentication mode"
      >
        {(
          [
            { key: "signin", label: "Sign In", Icon: LogIn },
            { key: "register", label: "Register", Icon: UserPlus },
          ] as const
        ).map((tab) => {
          const active = mode === tab.key;
          const TabIcon = tab.Icon;
          return (
            <button
              key={tab.key}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => {
                setMode(tab.key);
                setError("");
              }}
              className={cn(
                "relative flex h-10 items-center justify-center gap-2 rounded-lg text-xs font-bold transition-colors",
                active ? "text-on-primary" : "text-fg-muted hover:text-fg",
              )}
            >
              {active && (
                <motion.span
                  layoutId={`${id}-authModePill`}
                  transition={{ type: "spring", bounce: 0.2, visualDuration: 0.3 }}
                  className="absolute inset-0 rounded-lg bg-primary shadow-xs"
                  aria-hidden="true"
                />
              )}
              <TabIcon className="relative z-10 size-3.5" aria-hidden="true" />
              <span className="relative z-10 whitespace-nowrap">{tab.label}</span>
            </button>
          );
        })}
      </div>

      {(error || firebaseInitError) && (
        <div
          role="alert"
          className="mb-4 rounded-xl border border-danger/40 bg-danger-soft px-3.5 py-2.5 text-xs font-medium text-danger"
        >
          {error || firebaseInitError}
        </div>
      )}

      <button
        type="button"
        onClick={handleGoogleSignIn}
        disabled={busy}
        className="flex h-11 w-full items-center justify-center gap-2.5 rounded-xl border border-border bg-bg px-4 text-sm font-bold text-fg transition-colors hover:bg-sunken disabled:opacity-50"
      >
        <svg className="size-4 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
          <path
            fill="#4285F4"
            d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"
          />
          <path
            fill="#34A853"
            d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"
          />
          <path
            fill="#FBBC05"
            d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z"
          />
          <path
            fill="#EA4335"
            d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z"
          />
        </svg>
        Continue with Google
      </button>

      <div className="my-4 flex items-center gap-3 text-xs text-fg-subtle">
        <span className="h-px flex-1 bg-border" />
        <span>or use email</span>
        <span className="h-px flex-1 bg-border" />
      </div>

      <form onSubmit={handleSubmit} noValidate className="space-y-3.5">
        <AnimatePresence initial={false} mode="popLayout">
          {mode === "register" && (
            <motion.div
              key="register-fields"
              initial={{ opacity: 0, y: -6 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -6 }}
              transition={{ duration: 0.2 }}
              className="space-y-3.5"
            >
              <div>
                <label htmlFor="auth-name" className="mb-1 block text-xs font-bold text-fg-muted">
                  Full Name
                </label>
                <input
                  id="auth-name"
                  type="text"
                  required
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  placeholder="Aarav Sen"
                  className="h-11 w-full rounded-xl border border-border bg-bg px-3 text-sm text-fg placeholder:text-fg-subtle"
                />
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label htmlFor="auth-sid" className="mb-1 block text-xs font-bold text-fg-muted">
                    Student ID
                  </label>
                  <input
                    id="auth-sid"
                    type="text"
                    required
                    value={studentId}
                    onChange={(e) => setStudentId(e.target.value.toUpperCase())}
                    placeholder="26CSE1042"
                    className="h-11 w-full rounded-xl border border-border bg-bg px-3 font-mono text-sm text-fg placeholder:text-fg-subtle"
                  />
                </div>
                <div>
                  <label htmlFor="auth-section" className="mb-1 block text-xs font-bold text-fg-muted">
                    Section
                  </label>
                  <select
                    id="auth-section"
                    value={section}
                    onChange={(e) => setSection(e.target.value as Section)}
                    className="h-11 w-full rounded-xl border border-border bg-bg px-3 text-sm font-medium text-fg"
                  >
                    {SECTIONS.map((s) => (
                      <option key={s} value={s}>
                        {s}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
            </motion.div>
          )}
        </AnimatePresence>

        <div>
          <label htmlFor="auth-email" className="mb-1 block text-xs font-bold text-fg-muted">
            Email Address
          </label>
          <input
            id="auth-email"
            type="email"
            required
            autoComplete="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="you@college.edu"
            className="h-11 w-full rounded-xl border border-border bg-bg px-3 text-sm text-fg placeholder:text-fg-subtle"
          />
        </div>

        <div>
          <label htmlFor="auth-password" className="mb-1 block text-xs font-bold text-fg-muted">
            Password
          </label>
          <input
            id="auth-password"
            type="password"
            required
            minLength={6}
            autoComplete={mode === "signin" ? "current-password" : "new-password"}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            placeholder="Minimum 6 characters"
            className="h-11 w-full rounded-xl border border-border bg-bg px-3 text-sm text-fg placeholder:text-fg-subtle"
          />
        </div>

        <button
          type="submit"
          disabled={busy}
          className="inline-flex h-11 w-full items-center justify-center gap-2 rounded-xl bg-primary px-4 text-sm font-bold text-on-primary shadow-xs transition-opacity hover:opacity-90 disabled:opacity-50"
        >
          {busy && <Loader2 className="size-4 animate-spin motion-reduce:animate-none" aria-hidden="true" />}
          {mode === "signin" ? "Sign In to Workspace" : "Create Account & Continue"}
        </button>
      </form>
    </section>
  );
}
