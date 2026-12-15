import { MIN_AGE, formatMinimumAgeLabel } from "@/lib/agePolicy";

export interface PolicySection {
  id: string;
  title: string;
  paragraphs: string[];
  bullets?: Array<{ label: string; detail: string }>;
  note?: string;
}

export interface PolicyPlaceholder {
  token: string;
  meaning: string;
}

export const PRIVACY_POLICY_META = {
  lastUpdated: "2026-12-15",
  draftNotice:
    `Draft Disclosure Notice: This privacy policy was drafted to match the BatchNotes codebase at the time of writing. Self-declaration via a ${formatMinimumAgeLabel()} confirmation checkbox is not verifiable parental consent, and this draft does not claim compliance with India's DPDP Act children's provisions (TODO_LEGAL_REVIEW).`,
  operatorName: "Samriddha Majumder, Ashmit Samanta",
  address: "Techno International New Town",
  privacyOfficer: "Samriddha Majumder, Ashmit Samanta",
} as const;

export const PRIVACY_POLICY_SECTIONS: PolicySection[] = [
  {
    id: "data-we-collect",
    title: "1. What Data We Collect",
    paragraphs: [
      `BatchNotes collects only the information needed to authenticate verified college users, check ${formatMinimumAgeLabel()} eligibility without collecting date of birth, organize uploaded study PDFs by syllabus module, and power optional study verification and synthesis.`,
      "Based on the application codebase, BatchNotes runs zero third-party analytics SDKs, zero advertising trackers, and zero cross-site tracking cookies, and performs no behavioural profiling or targeted advertising regardless of user age.",
    ],
    bullets: [
      {
        label: "Google Identity, Profile & Consent Data",
        detail:
          `Firebase user ID (UID), verified college Google email address (@tint.edu.in for students or @tict.edu.in for faculty), email verification status, Google display name, account role (student, cr, faculty, or super_admin) and role scope/expiry metadata, normalized uppercase Student ID, academic section (CSE 1–5 and supported engineering programmes), onboarding status, confirmed minimum-age integer (age_confirmed_min >= ${MIN_AGE}), confirmation timestamp (age_confirmed_at), accepted privacy policy version (policy_version_accepted), and account timestamps. We do not collect your date of birth.`,
      },
      {
        label: "Contributed Study Notes & PDF Files",
        detail:
          "Course/module tags, topic title, optional note description, optional source text excerpt, uploaded .pdf file bytes (up to 25 MB), file name, file size, MIME type, extracted text (up to 12,000 characters parsed with PyMuPDF or OCR output), and contributor attribution (UID, name, Student ID, and section).",
      },
      {
        label: "AI Verification & Module Synthesis Records",
        detail:
          "AI review status (Pending AI Analysis, Verified, Correction Suggested, Needs Review), structured AI review outputs (summary, rectification note, synthesized topic note, references, source preview, analyzer mode, timestamp), and faculty-generated module guides (Markdown text, generated PDF, creator/reviewer UIDs).",
      },
      {
        label: "Browser Storage & Standard Network Metadata",
        detail:
          "Browser theme preference (localStorage key batchnotes_theme), short-lived client caches (sessionStorage keys for notes, stats, and subjects), Firebase Web SDK session tokens, and standard HTTP request headers/IP addresses handled transiently by web/API hosting and CDN infrastructure.",
      },
      {
        label: "Moderation Reports, Contests, Faculty Flags, Suspension & Audit Logs",
        detail:
          "When users flag notes, we store report records (reporter UID, target note ID, reason category such as copyright/spam, optional details, CR verification status/reason, and resolution notes/resolver UID). Uploaders may submit appeal reasons (note_contests), and faculty may escalate users to super admins (user_flags). Notes track visibility state (visible, hidden, removed), soft_deleted_at cooling-off timestamp, and hidden_reason; user accounts track suspended status, suspension reason, and timestamp. Every privileged action and super-admin user-detail view writes an entry (actor_user_id, actor_role, action, target type/ID, scope, short summary, timestamp) to audit_log.",
      },
    ],
  },
  {
    id: "why-we-collect",
    title: "2. Why We Collect It",
    paragraphs: [
      "Every data field collected by BatchNotes maps directly to a core academic collaboration or compliance workflow:",
    ],
    bullets: [
      {
        label: `Campus & ${formatMinimumAgeLabel()} Access Control`,
        detail:
          `Verifying Google ID tokens and college email domains limits access to authorized campus users, while recording age_confirmed_min (>= ${MIN_AGE}) and policy_version_accepted enforces our minimum-age rule without requesting or storing birthdates.`,
      },
      {
        label: "Uniqueness & Minor-Safe Attribution",
        detail:
          "Student IDs are normalized and checked for uniqueness across accounts. Shared note views and moderation queues display only academic identifiers (Student ID / section) rather than publicly displaying full legal names or email addresses.",
      },
      {
        label: "Protected View-Only Previewing",
        detail:
          "When previewing PDFs on the built-in canvas viewer, your Student ID (or a generic viewer label if unset) is rendered as a visual watermark overlay; email addresses are never shown on watermarks.",
      },
      {
        label: "Ownership & Account Controls",
        detail:
          "Contributor IDs enforce owner-only editing/deletion of uploaded notes and let you export your data (Export JSON) or permanently delete your account.",
      },
    ],
  },
  {
    id: "how-data-is-used-and-ai",
    title: "3. How Data Is Used (No Tracking/Ads & AI Review Rules)",
    paragraphs: [
      "BatchNotes never uses your personal data or notes for advertising, ad targeting, data brokerage, or behavioural profiling. Your profile and uploaded notes are displayed only to authenticated BatchNotes users within the authorized campus hub (faculty accounts are scoped by subject/section permissions). Original uploaded PDF files are preserved unmodified.",
      "When a user runs AI verification (/api/v1/ai/analyze) or when a faculty member runs module synthesis (/api/v1/ai/synthesize), note metadata, descriptions, optional source excerpts, and extracted PDF text are transmitted server-side to an external AI provider only if that provider's API key is configured on the backend:",
    ],
    bullets: [
      {
        label: "Google Gemini API (Primary when GEMINI_API_KEY is configured)",
        detail:
          "Receives note topic/module metadata and combined text for verification or Markdown synthesis. For scanned/image-only PDFs with no embedded text, up to 30 PDF pages are rendered as PNG images and sent to Gemini OCR to transcribe text and diagram descriptions.",
      },
      {
        label: "OpenAI API (Fallback when GEMINI_API_KEY is unset and OPENAI_API_KEY is set)",
        detail:
          "Receives note metadata and combined text (via gpt-4o-mini) for verification or synthesis. OpenAI is not used for scanned-image PDF OCR in the current code.",
      },
      {
        label: "Server-Side Heuristic Fallback",
        detail:
          "If neither GEMINI_API_KEY nor OPENAI_API_KEY is configured (or if live provider calls fail), BatchNotes falls back to deterministic local server heuristics without sending note contents to external AI services.",
      },
    ],
  },
  {
    id: "third-party-processors",
    title: "4. Third-Party Processors",
    paragraphs: [
      "Depending on deployment environment configuration, the following infrastructure and AI services process requests or data for BatchNotes:",
    ],
    bullets: [
      {
        label: "Google Firebase Authentication",
        detail:
          "Provides Google OAuth login and signs Firebase ID tokens. The backend downloads Google public X.509 certificates to verify ID tokens and calls Firebase Identity Toolkit Admin APIs (accounts:update for account suspension/re-enablement and accounts:delete during account removal).",
      },
      {
        label: "Role-Based Platform Moderators & Super Admins (SUPER_ADMIN_UIDS / user_roles)",
        detail:
          "Designated administrators configured server-side via environment variables (SUPER_ADMIN_UIDS / SUPER_ADMIN_EMAILS) and database-scoped moderators (CRs and faculty assigned in user_roles) may inspect reported notes within their authorized scope (without public full-name or email display on moderation queues). Super admins may view user details on an audited basis, grant or revoke elevated CR/faculty roles, apply moderation/takedown or suspension actions, and view server-computed aggregate totals (/api/v1/admin/stats) without individual tracking or behavioural profiling.",
      },
      {
        label: "Render (Backend API Hosting)",
        detail:
          "Hosts the FastAPI Docker container (configured in render.yaml / https://batchnotes-1.onrender.com), processing authenticated API requests, uploads, and PDF streams.",
      },
      {
        label: "Vercel / Frontend Static Hosting",
        detail:
          "Serves the Next.js web application and proxies /api/* requests to the backend (or serves static exported assets where configured — TODO_VERIFY).",
      },
      {
        label: "Managed PostgreSQL (When DATABASE_URL is set)",
        detail:
          "Stores students, notes, module_documents, faculty_assignments, and temporary storage_cleanup_jobs rows (provider: TODO_POSTGRES_PROVIDER; local/non-Postgres deployments use SQLite on server disk).",
      },
      {
        label: "Hugging Face S3-Compatible Storage (When HF_S3_* is configured)",
        detail:
          "Stores uploaded student note PDFs and generated module PDFs at the configured S3 endpoint (default https://sam-r1ddha02.s3.hf.co when enabled; otherwise stored on local container disk).",
      },
      {
        label: "Google Gemini & OpenAI APIs (When Keys Configured)",
        detail:
          "Process note text and/or rendered scanned-PDF page images for AI verification, OCR, and module synthesis as described in Section 3.",
      },
      {
        label: "Cloudflare CDN (cdnjs.cloudflare.com)",
        detail:
          "Serves the pdf.js (v3.11.174) client script and web worker loaded by the browser during PDF previews. Cloudflare receives standard browser HTTP metadata/IP but does not receive PDF file contents or student profiles.",
      },
    ],
  },
  {
    id: "storage-locations",
    title: "5. Storage and Hosting Locations",
    paragraphs: [
      "Data may be processed in the cloud regions configured for our hosting and storage providers:",
    ],
    bullets: [
      {
        label: "Authentication Infrastructure",
        detail: "Google Firebase Authentication region: TODO_FIREBASE_REGION (TODO_VERIFY).",
      },
      {
        label: "Backend Compute & SQLite/Disk Fallback",
        detail: "Render web service region: TODO_HOSTING_REGION (TODO_VERIFY).",
      },
      {
        label: "PostgreSQL & Object Storage",
        detail:
          "PostgreSQL region: TODO_DATABASE_REGION (TODO_VERIFY). Hugging Face S3 client defaults to region us-east-1 unless overridden by HF_S3_REGION (TODO_VERIFY).",
      },
      {
        label: "Browser Local Storage",
        detail:
          "Theme preferences and temporary session caches are stored locally inside your own web browser until signed out, cleared, or account deletion completes.",
      },
    ],
  },
  {
    id: "retention",
    title: "6. Data Retention, Backups & Non-Recallable Data",
    paragraphs: [
      `We retain your profile, minimum-age (${formatMinimumAgeLabel()}) consent record, uploaded notes, PDFs, and linked AI review data for as long as your BatchNotes account remains active, or until you delete individual contributions or your entire account.`,
      "When you delete your account (either self-service or via super-admin deletion using the same pipeline), your profile record, active/historical user_roles rows (while prior granted_by references are pseudonymized), uploaded note rows (including AI review JSON), uploaded PDFs in object storage/disk, faculty assignment rows, user_flags rows, moderation reports and note_contests you filed or targeting your deleted notes, and Firebase Auth login are removed. If object-storage deletion temporarily fails, a transient cleanup record (storage_cleanup_jobs) retains only the user UID and storage path until the retry finishes, and the account is not marked deleted until stored files are deleted.",
    ],
    bullets: [
      {
        label: "Moderation Audit Trail & Copyright Takedowns",
        detail:
          "To preserve accountability, non-PII audit_log entries are retained for TODO_AUDIT_RETENTION, and any direct reference to a deleted user's UID in audit_log is replaced with a one-way SHA-256 pseudonym (deleted:<hash>) upon account deletion. Records for copyright takedowns or legal notices in hidden_reason (before permanent deletion) are retained per TODO_TAKEDOWN_RETENTION.",
      },
      {
        label: "Infrastructure Backups & Server Logs",
        detail:
          "Automated database/storage snapshots may persist for up to TODO_BACKUP_RETENTION, and standard HTTP/runtime logs on hosting infrastructure may persist for up to TODO_LOG_RETENTION. Backend account-deletion logs themselves record only anonymous counts/outcomes (no email, name, Student ID, or UID).",
      },
      {
        label: "Faculty-Synthesized Module Documents",
        detail:
          "Multi-contributor module guides (module_documents) combine material from several students without per-line contributor pointers. Deleting an account clears creator/reviewer UID attribution on generated documents, while previously synthesized study guides stay available unless discarded by faculty.",
      },
      {
        label: "Copies Exported or Shared Outside Control",
        detail:
          "JSON backups downloaded with Export JSON, or screenshots/manual copies created by viewers on their own devices, cannot be remotely recalled.",
      },
      {
        label: "External AI Provider Processing",
        detail:
          "Text or page images previously sent to Gemini or OpenAI remain subject to those providers' API data retention policies.",
      },
    ],
  },
  {
    id: "your-rights",
    title: "7. Your Rights (Access, Correction & Deletion)",
    paragraphs: [
      "You can exercise the following controls directly in BatchNotes or by contacting Samriddha Majumder or Ashmit Samanta:",
    ],
    bullets: [
      {
        label: "Access & Data Portability",
        detail:
          "Inspect your account details and uploaded notes under My Profile (/profile), and click Export JSON to download a machine-readable backup (batchnotes-backup.json).",
      },
      {
        label: "Correction",
        detail:
          "Update your Full Name, Student ID, or Section on My Profile, or edit topic/module/description fields on your notes inside Notes Library (or delete and re-upload PDFs).",
      },
      {
        label: "Deletion",
        detail:
          `Delete individual notes anytime via Notes Library / Contribute, or permanently delete your entire account in My Profile → Danger zone → Delete my account (requires typing DELETE and fresh re-authentication). If you decline our ${formatMinimumAgeLabel()} confirmation gate or cannot sign in, you can still delete your account in-app or write to the maintainer contact address listed in Section 11 and on /account-deletion.`,
      },
    ],
  },
  {
    id: "children-age",
    title: `8. Minimum Age (${formatMinimumAgeLabel()}), Underage Protections & Legal Review`,
    paragraphs: [
      `BatchNotes is restricted to users aged ${MIN_AGE} or older (${formatMinimumAgeLabel()}). The service is not directed at anyone under ${MIN_AGE}, and we do not knowingly collect or process personal data from individuals under ${MIN_AGE}.`,
      `During signup, onboarding, and confirmation prompts (including existing users or whenever the required minimum age increases), users must explicitly check an unchecked box confirming they are ${MIN_AGE} or older and have read this Privacy Policy. We do not collect dates of birth. Protected backend routes block note access and uploads until age_confirmed_min is at least ${MIN_AGE}.`,
      `If we discover or are notified that an account belongs to someone under ${MIN_AGE}, we will promptly delete the account, uploaded PDFs, reports, and profile records.`,
      `Important DPDP Act Notice: Self-declaration via checkbox is not verifiable parental consent. Under India's Digital Personal Data Protection (DPDP) Act, all individuals under the statutory adult age threshold (including users aged ${MIN_AGE} who are below majority age, with the Act's children's consent rules scheduled to take effect on 13 May 2027) remain legally classified as children. BatchNotes makes no claim of compliance with the DPDP Act's children's provisions and has not obtained verifiable parental consent; a mandatory review deadline of 1 April 2027 is set to raise the threshold or adopt verifiable parental consent.`,
      "Minor Protections Applied Regardless of Age: BatchNotes includes no third-party tracking SDKs, no behavioural profiling, and no targeted advertisements. Shared note displays and moderation workflows treat user-generated content as potentially contributed by minors and do not publicly display full names or email addresses.",
    ],
    bullets: [
      {
        label: `How to Report an Account Under Age ${MIN_AGE}`,
        detail:
          `Parents, guardians, faculty, or students who believe someone under ${MIN_AGE} created a BatchNotes account should write to the contact address configured for BatchNotes (shown below) with the subject 'Report Underage Account — BatchNotes' and identifying account details (such as the college email or Student ID) for prompt deletion.`,
      },
    ],
    note:
      `TODO_LEGAL_REVIEW: Legal counsel must review self-declared ${formatMinimumAgeLabel()} access against India's DPDP Act (children's consent rules take effect 13 May 2027) before the 1 April 2027 decision deadline. See docs/AGE_POLICY_DECISION.md.`,
  },
  {
    id: "security",
    title: "9. Security Measures in Place",
    paragraphs: [
      "BatchNotes implements technical safeguards directly in the application code, while recognizing that no online service can guarantee absolute security:",
    ],
    bullets: [
      {
        label: "Cryptographic Token & Domain Verification",
        detail:
          `Protected backend routes verify Firebase RS256 ID tokens against Google's X.509 certificates, enforce Google provider verification, restrict access strictly to verified @tint.edu.in, @tict.edu.in, or allowlisted admin Google accounts, and require age_confirmed_min >= ${MIN_AGE} before returning or modifying notes.`,
      },
      {
        label: "Ownership & Deletion Protections",
        detail:
          "Only the original contributor can modify or delete a note (HTTP 403 otherwise). Account deletion ignores client-supplied IDs, requires fresh re-authentication within 5 minutes (auth_time check), and is rate-limited.",
      },
      {
        label: "Role-Based Access & Destructive Operation Guards",
        detail:
          "All privileged endpoints route through centralized deny-by-default permission checks (permissions.py) separating student, CR (section-scoped), faculty (subject/section-scoped), and super_admin capabilities while blocking self-review/moderation on own notes or reports. Super admin routes verify server-side SUPER_ADMIN_UIDS / SUPER_ADMIN_EMAILS config before handling requests, block suspended accounts across all authenticated endpoints while disabling their Firebase login, record actor UID/role/scope to audit_log for privileged actions and user-detail views, and require a recent sign-in within 30 minutes for destructive admin actions.",
      },
      {
        label: "File Upload & Viewer Controls",
        detail:
          "Uploads enforce .pdf extension + %PDF- header validation, a 25 MB limit, path-traversal checks, and sanitized filenames. Previews render onto HTML5 canvas with dynamic Student ID/email watermarks and private no-store cache headers (note: screenshots and physical camera capture cannot be blocked by browsers).",
      },
    ],
  },
  {
    id: "changes",
    title: "10. Changes to This Policy",
    paragraphs: [
      "When this Privacy Policy is updated, we revise the \"Last updated\" date and policy version identifier (currently 2026-12-15). Material changes will be communicated via TODO_POLICY_NOTICE_METHOD (TODO_VERIFY).",
    ],
  },
  {
    id: "contact",
    title: "11. Contact Information",
    paragraphs: [
      `For privacy questions, data access/correction help, under-${MIN_AGE} account reports, or email-based account deletion requests, contact the BatchNotes maintainers:`,
    ],
    bullets: [
      { label: "Maintainers Operating BatchNotes", detail: "Samriddha Majumder, Ashmit Samanta" },
      { label: "Campus / Mailing Address", detail: "Techno International New Town" },
      {
        label: "Privacy Contact Address",
        detail: "Served from backend/environment CONTACT_EMAIL configuration below (never hardcoded in source files).",
      },
      { label: "Named Privacy Contact Persons", detail: "Samriddha Majumder, Ashmit Samanta" },
    ],
  },
];

export const POLICY_PLACEHOLDERS: PolicyPlaceholder[] = [
  { token: "TODO_LEGAL_REVIEW", meaning: `Legal review of self-declared ${formatMinimumAgeLabel()} minimum age vs India DPDP Act children's consent rules (effective 13 May 2027; internal review deadline 1 April 2027)` },
  { token: "TODO_BACKUP_RETENTION", meaning: "Actual snapshot retention window of Render / PostgreSQL / object storage backups" },
  { token: "TODO_LOG_RETENTION", meaning: "Actual retention window for Render HTTP and server runtime logs" },
  { token: "TODO_DELETION_RESPONSE_DAYS", meaning: "Response SLA (e.g. 7 business days) for manual email deletion requests" },
  { token: "TODO_AUDIT_RETENTION / TODO_TAKEDOWN_RETENTION / TODO_USER_FLAG_RETENTION", meaning: "Retention period for non-PII admin audit_log entries, copyright claimant takedown records, and resolved user_flags" },
  { token: "TODO_POSTGRES_PROVIDER", meaning: "Managed PostgreSQL vendor name (if DATABASE_URL is enabled in production)" },
  { token: "TODO_FIREBASE_REGION / TODO_HOSTING_REGION / TODO_DATABASE_REGION", meaning: "Exact cloud deployment regions configured in Firebase, Render, PostgreSQL, and S3" },
  { token: "TODO_POLICY_NOTICE_METHOD / TODO_VERIFY", meaning: "Verify deployment host (Vercel vs static export) and notice channel for policy updates" },
];
