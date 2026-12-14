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
    "Draft Disclosure Notice: This privacy policy was drafted to match the BatchNotes codebase at the time of writing. It is technical documentation awaiting legal and maintainer review — it is not legal advice.",
  operatorName: "TODO_OPERATOR_NAME",
  address: "TODO_ADDRESS",
  contactEmail: "TODO_CONTACT_EMAIL",
  privacyOfficer: "TODO_PRIVACY_OFFICER",
} as const;

export const PRIVACY_POLICY_SECTIONS: PolicySection[] = [
  {
    id: "data-we-collect",
    title: "1. What Data We Collect",
    paragraphs: [
      "BatchNotes collects only the information needed to authenticate verified college users, organize uploaded study PDFs by syllabus module, and power optional study verification and synthesis.",
    ],
    bullets: [
      {
        label: "Google Identity & Profile Data",
        detail:
          "Firebase user ID (UID), verified college Google email address (@tint.edu.in for students or @tict.edu.in for faculty), email verification status, Google display name, authentication provider, derived account role (student or teacher), normalized uppercase Student ID, academic section (CSE 1–5 and supported engineering programmes), onboarding status, and account timestamps.",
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
          "Browser theme preference (localStorage key batchnotes_theme), short-lived client caches (sessionStorage keys for notes, stats, and subjects), Firebase Web SDK session tokens, and standard HTTP request headers/IP addresses processed by web/API hosting and CDN infrastructure. BatchNotes does not load third-party analytics trackers or advertising cookies.",
      },
    ],
  },
  {
    id: "why-we-collect",
    title: "2. Why We Collect It",
    paragraphs: [
      "Every data field collected by BatchNotes maps directly to a core academic collaboration workflow:",
    ],
    bullets: [
      {
        label: "Campus Access Control",
        detail:
          "Verifying Google ID tokens and college email domains ensures only authorized students and faculty access internal notes.",
      },
      {
        label: "Uniqueness & Attribution",
        detail:
          "Student IDs are normalized and checked for uniqueness across accounts so every uploaded note is accurately credited and duplicate registrations are prevented.",
      },
      {
        label: "Protected View-Only Previewing",
        detail:
          "When previewing PDFs on the built-in canvas viewer, your Student ID or registered email is rendered as a visual watermark overlay.",
      },
      {
        label: "Ownership & Account Controls",
        detail:
          "Contributor IDs enforce owner-only editing/deletion of uploaded notes and let you export your data (Export JSON) or delete your account.",
      },
    ],
  },
  {
    id: "how-data-is-used-and-ai",
    title: "3. How Data Is Used (Including AI Review & OCR)",
    paragraphs: [
      "Your profile and uploaded notes are displayed to other authenticated BatchNotes users within the authorized campus hub (faculty accounts are scoped by subject/section permissions). Original uploaded PDF files are preserved unmodified.",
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
      "Depending on deployment environment configuration, the following external services process requests or data on behalf of BatchNotes:",
    ],
    bullets: [
      {
        label: "Google Firebase Authentication",
        detail:
          "Provides Google OAuth login and signs Firebase ID tokens. The backend downloads Google public X.509 certificates to verify ID tokens and calls Firebase Identity Toolkit APIs during account deletion.",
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
      "We retain your profile, uploaded notes, PDFs, and linked AI review data for as long as your BatchNotes account remains active, or until you delete individual contributions or your entire account.",
      "When you delete your account, your DB note rows (including AI review JSON), uploaded PDFs in object storage/disk, your student/teacher profile row, and your Firebase Auth user are deleted. If an object-storage delete temporarily fails, a transient cleanup record (storage_cleanup_jobs) retains only the user UID and storage path until the retry completes, and the account is not marked deleted until all stored files are removed.",
    ],
    bullets: [
      {
        label: "Infrastructure Backups & Server Logs",
        detail:
          "Automated database/storage snapshots may persist for up to TODO_BACKUP_RETENTION, and standard HTTP/runtime logs on hosting infrastructure may persist for up to TODO_LOG_RETENTION. Backend account-deletion logs themselves record only anonymous counts/outcomes (no email, name, Student ID, or UID).",
      },
      {
        label: "Faculty-Synthesized Module Documents",
        detail:
          "Multi-contributor module guides (module_documents) combine material from several students without per-line contributor pointers. Deleting an account removes/clears UID attribution on generated documents, while previously synthesized study guides stay available unless discarded by faculty.",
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
      "You can exercise the following controls directly in BatchNotes or by contacting the maintainer:",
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
          "Delete individual notes anytime via Notes Library / Contribute, or permanently delete your entire account in My Profile → Danger zone → Delete my account (requires typing DELETE and fresh re-authentication). If you cannot log in, follow the email instructions on the Account Deletion page (/account-deletion).",
      },
    ],
  },
  {
    id: "children-age",
    title: "8. Children and Minimum Age Eligibility",
    paragraphs: [
      "BatchNotes enforces campus-only Google login (@tint.edu.in and @tict.edu.in) intended for enrolled engineering students and faculty rather than general audiences or children.",
      "Minimum eligible age statement for this deployment: TODO_MINIMUM_AGE (TODO_VERIFY with institutional/store policy before publishing; do not assume eligibility without maintainer confirmation). If you believe a minor under the applicable minimum age submitted personal data inappropriately, contact TODO_CONTACT_EMAIL for prompt review and removal.",
    ],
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
          "Protected backend routes verify Firebase RS256 ID tokens against Google's X.509 certificates, enforce Google provider verification, and restrict access strictly to verified @tint.edu.in and @tict.edu.in accounts.",
      },
      {
        label: "Ownership & Deletion Protections",
        detail:
          "Only the original contributor can modify or delete a note (HTTP 403 otherwise). Account deletion ignores client-supplied IDs, requires fresh re-authentication within 5 minutes (auth_time check), and is rate-limited.",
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
      "When this Privacy Policy is updated, we revise the \"Last updated\" date at the top of this page. Material changes will be communicated via TODO_POLICY_NOTICE_METHOD (TODO_VERIFY).",
    ],
  },
  {
    id: "contact",
    title: "11. Contact Information",
    paragraphs: [
      "For privacy questions, data access/correction help, or offline account deletion requests when you cannot sign in, reach out using the maintainer contact details below:",
    ],
    bullets: [
      { label: "Operator / Maintainer", detail: "TODO_OPERATOR_NAME" },
      { label: "Mailing / Campus Address", detail: "TODO_ADDRESS" },
      { label: "Privacy Contact Email", detail: "TODO_CONTACT_EMAIL" },
      { label: "Privacy / Data Contact Person", detail: "TODO_PRIVACY_OFFICER" },
    ],
  },
];

export const POLICY_PLACEHOLDERS: PolicyPlaceholder[] = [
  { token: "TODO_CONTACT_EMAIL", meaning: "Monitored email inbox for privacy questions & manual deletion requests" },
  { token: "TODO_OPERATOR_NAME", meaning: "Legal entity, college department, club, or maintainer name operating BatchNotes" },
  { token: "TODO_ADDRESS", meaning: "Physical or institutional mailing address for disclosures" },
  { token: "TODO_PRIVACY_OFFICER", meaning: "Named contact person or role responsible for privacy requests" },
  { token: "TODO_MINIMUM_AGE", meaning: "Verified minimum user age / minor consent statement (e.g. 18+ or regional consent threshold)" },
  { token: "TODO_BACKUP_RETENTION", meaning: "Actual snapshot retention window of Render / PostgreSQL / object storage backups" },
  { token: "TODO_LOG_RETENTION", meaning: "Actual retention window for Render HTTP and server runtime logs" },
  { token: "TODO_DELETION_RESPONSE_DAYS", meaning: "SLA window (e.g. 7 business days) for manual email deletion requests" },
  { token: "TODO_POSTGRES_PROVIDER", meaning: "Managed PostgreSQL vendor name (if DATABASE_URL is enabled in production)" },
  { token: "TODO_FIREBASE_REGION / TODO_HOSTING_REGION / TODO_DATABASE_REGION", meaning: "Exact cloud deployment regions configured in Firebase, Render, PostgreSQL, and S3" },
  { token: "TODO_POLICY_NOTICE_METHOD / TODO_VERIFY", meaning: "Verify deployment host (Vercel vs static export) and notice channel for policy updates" },
];
