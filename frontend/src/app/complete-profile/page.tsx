"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState, type FormEvent } from "react";
import { useAuth } from "@/components/AuthContext";
import { MIN_AGE, formatAgeValidationError } from "@/lib/agePolicy";
import EqualizerLoader from "@/components/EqualizerLoader";
import { FormErrorSummary, type FormErrorItem } from "@/components/FormErrorSummary";
import { saveProfile } from "@/lib/api";
import { SECTIONS } from "@/lib/subjects";

export default function CompleteProfilePage() {
  const {
    firebaseUser,
    user,
    loading,
    needsProfileCompletion,
    needsAgeConfirmation,
    refreshProfile,
    signOut,
  } = useAuth();
  const router = useRouter();
  const [studentId, setStudentId] = useState("");
  const [section, setSection] = useState("");
  const [ageConfirmed, setAgeConfirmed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [errors, setErrors] = useState<FormErrorItem[]>([]);

  useEffect(() => {
    if (loading) return;
    if (!firebaseUser) {
      router.replace("/");
    } else if (user && !needsProfileCompletion) {
      router.replace("/dashboard");
    }
  }, [loading, firebaseUser, user, needsProfileCompletion, router]);

  if (loading || !user || !needsProfileCompletion) {
    return (
      <EqualizerLoader
        fullScreen
        size="lg"
        label="Checking onboarding status…"
        slowHint="The server is waking up. This can take up to a minute."
      />
    );
  }

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const errs: FormErrorItem[] = [];
    const trimmedId = studentId.trim();
    if (!/^\d{3,15}$/.test(trimmedId)) {
      errs.push({
        fieldId: "cp-student-id",
        message: "Enter a valid numeric Student ID (digits only, 3 to 15 digits).",
      });
    }
    if (!section) {
      errs.push({ fieldId: "cp-section", message: "Select a valid section (CSE 1 to CSE 5)." });
    }
    if (needsAgeConfirmation && !ageConfirmed) {
      errs.push({
        fieldId: "cp-age-confirm",
        message: formatAgeValidationError(),
      });
    }
    setErrors(errs);
    if (errs.length > 0) return;

    setBusy(true);
    const res = await saveProfile({
      fullName: user.fullName,
      studentId: studentId.trim(),
      section,
      ageConfirmed: true,
    });
    setBusy(false);
    if (!res.ok) {
      setErrors([{ message: res.error }]);
      return;
    }
    await refreshProfile();
    router.replace("/dashboard");
  };

  return (
    <div className="flex min-h-screen items-center justify-center bg-bg px-4 py-10">
      <div className="w-full max-w-md rounded-2xl border border-border bg-surface p-7 shadow-sm">
        <div className="mb-6 flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <span className="grid size-8 place-items-center rounded-md bg-primary font-mono text-xs font-bold text-on-primary">
              BN
            </span>
            <div>
              <p className="font-display text-base font-bold leading-none text-fg">BatchNotes</p>
              <p className="mt-0.5 text-xs text-fg-subtle">Student Onboarding</p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => signOut()}
            className="rounded-lg border border-border px-3 py-1.5 text-xs font-medium text-fg-muted hover:bg-sunken hover:text-fg"
          >
            Switch Account
          </button>
        </div>

        <h1 className="font-display text-2xl font-bold text-fg">Complete your student profile</h1>
        <p className="mt-1.5 text-sm text-fg-muted">
          Before entering the dashboard, verify your unique <strong>Student ID</strong> and <strong>Section</strong>.
        </p>

        <div className="my-4 rounded-lg border border-info/30 bg-info-soft px-3.5 py-2.5 text-xs text-info">
          <strong>Signed in as:</strong> {user.fullName} ({user.email})
        </div>

        <div className="mb-4">
          <FormErrorSummary errors={errors} />
        </div>

        <form onSubmit={handleSubmit} noValidate className="space-y-4">
          <div>
            <label htmlFor="cp-student-id" className="mb-1 block text-xs font-bold text-fg">
              Student ID
            </label>
            <input
              id="cp-student-id"
              type="text"
              inputMode="numeric"
              pattern="[0-9]*"
              maxLength={15}
              placeholder="e.g. 2410010042"
              value={studentId}
              onChange={(e) => setStudentId(e.target.value.replace(/\D/g, ""))}
              className="w-full rounded-lg border border-border bg-surface px-3 py-2 font-mono text-sm text-fg focus:border-primary focus:outline-none"
            />
            <p className="mt-1 text-xs text-fg-subtle">
              Numeric digits only (unique &amp; locked after onboarding).
            </p>
          </div>

          <div>
            <label htmlFor="cp-section" className="mb-1 block text-xs font-bold text-fg">
              Section
            </label>
            <select
              id="cp-section"
              value={section}
              onChange={(e) => setSection(e.target.value)}
              className="w-full rounded-lg border border-border bg-surface px-3 py-2 text-sm text-fg focus:border-primary focus:outline-none"
            >
              <option value="">Select section...</option>
              {SECTIONS.map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </select>
          </div>

          {needsAgeConfirmation && (
            <label
              htmlFor="cp-age-confirm"
              className="flex min-h-11 cursor-pointer items-start gap-2.5 rounded-xl border border-border bg-bg px-3.5 py-3 text-xs leading-relaxed text-fg transition-colors hover:bg-sunken/60"
            >
              <input
                id="cp-age-confirm"
                type="checkbox"
                required
                checked={ageConfirmed}
                onChange={(e) => setAgeConfirmed(e.target.checked)}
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
          )}

          <button
            type="submit"
            disabled={busy}
            className="flex min-h-10 w-full items-center justify-center rounded-lg bg-primary px-4 py-2.5 text-sm font-bold text-on-primary transition-opacity hover:opacity-90 disabled:opacity-50"
          >
            {busy ? <EqualizerLoader size="sm" label="Saving details…" /> : "Save Details & Enter Dashboard"}
          </button>

          <p className="text-center text-xs leading-relaxed text-fg-subtle">
            Under {MIN_AGE} or prefer not to proceed? Use Switch Account above or review{" "}
            <Link href="/account-deletion" className="font-semibold text-primary underline underline-offset-2 hover:opacity-80">
              Account Deletion
            </Link>
            .
          </p>
        </form>
      </div>
    </div>
  );
}
