"use client";

import { updateProfile as fbUpdateProfile } from "firebase/auth";
import { Download, LogOut, Trash2 } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState, type FormEvent } from "react";
import { AppShell } from "@/components/AppShell";
import { useAuth } from "@/components/AuthContext";
import { DeleteAccountModal } from "@/components/DeleteAccountModal";
import EqualizerLoader from "@/components/EqualizerLoader";
import { FormErrorSummary, type FormErrorItem } from "@/components/FormErrorSummary";
import { MyModerationNotices } from "@/components/MyModerationNotices";
import { StatusBadge } from "@/components/StatusBadge";
import { useToast } from "@/components/ToastProvider";
import { AnimatedHeadline } from "@/components/TypeMotion";
import { PageEnter } from "@/components/WorkspaceMotion";
import { clearBrowserStorageForAccountDeletion, fetchNotes, saveProfile } from "@/lib/api";
import { auth } from "@/lib/firebase";
import { SECTIONS, type NoteContribution } from "@/lib/subjects";
import { downloadBlob, formatDate } from "@/lib/utils";

export default function ProfilePage() {
  const { user, refreshProfile, signOut } = useAuth();
  const { showToast } = useToast();
  const router = useRouter();

  const [fullName, setFullName] = useState("");
  const [studentId, setStudentId] = useState("");
  const [section, setSection] = useState("");
  const [mine, setMine] = useState<NoteContribution[]>([]);
  const [busy, setBusy] = useState(false);
  const [savedMsg, setSavedMsg] = useState("");
  const [errors, setErrors] = useState<FormErrorItem[]>([]);
  const [deleteModalOpen, setDeleteModalOpen] = useState(false);

  useEffect(() => {
    if (!user) return;
    setFullName(user.fullName || "");
    setStudentId(user.studentId || "");
    setSection(user.section || "");
    fetchNotes({ contributorId: user.id, sort: "newest", limit: 200 }).then((res) => {
      if (res.ok) setMine(res.notes);
    });
  }, [user]);

  const handleSave = async (e: FormEvent) => {
    e.preventDefault();
    setSavedMsg("");
    const errs: FormErrorItem[] = [];
    if (fullName.trim().length < 2) errs.push({ fieldId: "prof-name", message: "Enter your full name." });
    if (!/^\d{3,15}$/.test(studentId.trim())) {
      errs.push({
        fieldId: "prof-student-id",
        message: "Enter a valid numeric Student ID (digits only, 3 to 15 digits).",
      });
    }
    if (!section) errs.push({ fieldId: "prof-section", message: "Select a valid section (CSE 1 to CSE 5)." });
    setErrors(errs);
    if (errs.length > 0) return;

    setBusy(true);
    try {
      if (auth?.currentUser && fullName.trim() !== auth.currentUser.displayName) {
        await fbUpdateProfile(auth.currentUser, { displayName: fullName.trim() });
      }
      const res = await saveProfile({
        fullName: fullName.trim(),
        studentId: studentId.trim(),
        section,
      });
      if (!res.ok) {
        setErrors([{ message: res.error }]);
        return;
      }
      await refreshProfile();
      setSavedMsg("Profile saved and synced with the FastAPI backend.");
      showToast("Profile updated.", "success");
    } finally {
      setBusy(false);
    }
  };

  const handleExport = async () => {
    const allNotes: NoteContribution[] = [];
    let currentPage = 1;
    let maxPages = 1;
    do {
      const notesRes = await fetchNotes({ sort: "newest", page: currentPage, limit: 200 });
      if (!notesRes.ok) break;
      allNotes.push(...notesRes.notes);
      maxPages = notesRes.totalPages;
      currentPage += 1;
    } while (currentPage <= maxPages);
    const payload = {
      exportedAt: new Date().toISOString(),
      student: user,
      contributions: allNotes,
    };
    downloadBlob(JSON.stringify(payload, null, 2), "batchnotes-backup.json", "application/json");
    showToast("Exported BatchNotes JSON backup.", "success");
  };

  const handleAccountDeleted = async () => {
    setDeleteModalOpen(false);
    showToast("Your BatchNotes account and uploaded data have been permanently deleted.", "success");
    try {
      await signOut();
    } catch {
      // Ignore Firebase client signOut errors if remote session already terminated.
    }
    clearBrowserStorageForAccountDeletion();
    router.replace("/");
  };

  return (
    <AppShell title="My Profile">
      <PageEnter className="space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border pb-5">
          <div>
            <AnimatedHeadline
              as="h1"
              scrollTriggered={false}
              text="My Profile"
              className="font-display text-3xl font-bold text-fg"
            />
            <p className="mt-1 text-sm text-fg-muted">View and update your student profile synced across devices.</p>
          </div>
          <div className="flex flex-wrap gap-2.5">
            <button
              type="button"
              onClick={handleExport}
              className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-surface px-3.5 py-2 text-xs font-bold text-fg hover:bg-sunken"
            >
              <Download className="size-3.5" aria-hidden="true" />
              Export JSON
            </button>
            <button
              type="button"
              onClick={() => signOut()}
              className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-surface px-3.5 py-2 text-xs font-bold text-fg hover:bg-sunken"
            >
              <LogOut className="size-3.5" aria-hidden="true" />
              Sign Out
            </button>
          </div>
        </div>

        <div className="grid items-start gap-6 lg:grid-cols-2">
          <section className="rounded-xl border border-border bg-surface p-6 shadow-xs">
            <div className="mb-4 flex items-center justify-between gap-2">
              <div>
                <h2 className="font-display text-xl font-bold text-fg">Student Details</h2>
                <p className="text-xs text-fg-muted">Updates verify Student ID uniqueness server-side.</p>
              </div>
              <span className="rounded-full border border-primary/20 bg-primary-soft px-2.5 py-0.5 text-xs font-bold text-primary">
                {user?.provider === "google" ? "Google Account" : "Email & Password"}
              </span>
            </div>

            {savedMsg && (
              <div className="mb-4 rounded-lg border border-success/30 bg-success-soft px-3.5 py-2.5 text-xs font-medium text-success">
                {savedMsg}
              </div>
            )}

            <div className="mb-4">
              <FormErrorSummary errors={errors} />
            </div>

            <form onSubmit={handleSave} noValidate className="space-y-4">
              <div>
                <label htmlFor="prof-name" className="mb-1 block text-xs font-bold text-fg">
                  Full Name
                </label>
                <input
                  id="prof-name"
                  type="text"
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  className="w-full rounded-lg border border-border bg-surface px-3 py-2 text-sm text-fg focus:border-primary focus:outline-none"
                />
              </div>

              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <label htmlFor="prof-student-id" className="mb-1 block text-xs font-bold text-fg">
                    Student ID
                  </label>
                  <input
                    id="prof-student-id"
                    type="text"
                    inputMode="numeric"
                    pattern="[0-9]*"
                    maxLength={15}
                    value={studentId}
                    readOnly={Boolean(user?.studentId)}
                    onChange={(e) => setStudentId(e.target.value.replace(/\D/g, ""))}
                    className={
                      user?.studentId
                        ? "w-full rounded-lg border border-border bg-sunken px-3 py-2 font-mono text-sm text-fg-muted"
                        : "w-full rounded-lg border border-border bg-surface px-3 py-2 font-mono text-sm text-fg focus:border-primary focus:outline-none"
                    }
                  />
                  {user?.studentId && (
                    <p className="mt-1 text-xs text-fg-subtle">
                      Locked after onboarding. Contact a super admin to change or clear it.
                    </p>
                  )}
                </div>
                <div>
                  <label htmlFor="prof-section" className="mb-1 block text-xs font-bold text-fg">
                    Section
                  </label>
                  <select
                    id="prof-section"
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
              </div>

              <div>
                <label htmlFor="prof-email" className="mb-1 block text-xs font-bold text-fg">
                  Email
                </label>
                <input
                  id="prof-email"
                  type="email"
                  value={user?.email || ""}
                  readOnly
                  className="w-full rounded-lg border border-border bg-sunken px-3 py-2 text-sm text-fg-muted"
                />
              </div>

              <button
                type="submit"
                disabled={busy}
                className="inline-flex min-h-10 min-w-44 items-center justify-center rounded-lg bg-primary px-4 py-2 text-sm font-bold text-on-primary transition-opacity hover:opacity-90 disabled:opacity-50"
              >
                {busy ? <EqualizerLoader size="sm" label="Saving profile…" /> : "Save Profile Changes"}
              </button>
            </form>
          </section>

          <section className="rounded-xl border border-border bg-surface p-6 shadow-xs">
            <h2 className="font-display text-xl font-bold text-fg">Your Contribution History</h2>
            <p className="mt-0.5 text-xs text-fg-muted">Notes submitted from your student account.</p>

            {mine.length === 0 ? (
              <div className="mt-4 rounded-xl border border-dashed border-border-strong bg-bg p-8 text-center">
                <p className="font-display text-base font-bold text-fg">No contributions yet</p>
                <p className="mt-1 text-xs text-fg-muted">PDFs you upload will appear here.</p>
                <Link
                  href="/contribute"
                  className="mt-4 inline-block rounded-lg bg-primary px-4 py-2 text-xs font-bold text-on-primary"
                >
                  Contribute Notes
                </Link>
              </div>
            ) : (
              <div className="mt-4 space-y-2.5">
                {mine.map((n) => (
                  <div
                    key={n.id}
                    className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border bg-bg p-3.5"
                  >
                    <div>
                      <p className="text-sm font-bold text-fg">{n.topic}</p>
                      <p className="mt-0.5 text-xs text-fg-muted">
                        {n.subjectName}, Module {n.moduleNumber}, {formatDate(n.createdAt)}
                      </p>
                    </div>
                    <StatusBadge status={n.aiStatus} />
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>

        <MyModerationNotices />

        <section
          aria-labelledby="danger-zone-heading"
          className="rounded-xl border border-danger/35 bg-surface p-6 shadow-xs"
        >
          <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
            <div className="max-w-2xl">
              <h2 id="danger-zone-heading" className="font-display text-xl font-bold text-danger">
                Danger zone
              </h2>
              <p className="mt-1 text-sm text-fg-muted">
                Permanently delete your BatchNotes account, profile record, uploaded note PDFs, and AI verification reviews.
                You will be asked to type <span className="font-mono font-bold text-fg">DELETE</span> and re-authenticate.{" "}
                <Link href="/privacy" className="font-semibold text-primary underline underline-offset-2 hover:opacity-80">
                  Privacy Policy
                </Link>{" "}
                ·{" "}
                <Link href="/account-deletion" className="font-semibold text-primary underline underline-offset-2 hover:opacity-80">
                  Deletion Guide
                </Link>
              </p>
            </div>
            <button
              type="button"
              onClick={() => setDeleteModalOpen(true)}
              className="inline-flex min-h-11 shrink-0 items-center justify-center gap-2 rounded-lg bg-danger px-4 py-2 text-sm font-bold text-on-danger transition-opacity hover:opacity-90"
            >
              <Trash2 className="size-4" aria-hidden="true" />
              Delete my account
            </button>
          </div>
        </section>

        <DeleteAccountModal
          open={deleteModalOpen}
          onClose={() => setDeleteModalOpen(false)}
          onDeleted={handleAccountDeleted}
        />
      </PageEnter>
    </AppShell>
  );
}
