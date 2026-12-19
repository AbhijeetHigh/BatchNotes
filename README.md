# BatchNotes

![Next.js](https://img.shields.io/badge/Next.js-15.x-000000?style=flat-square&logo=nextdotjs&logoColor=white)
![React](https://img.shields.io/badge/React-19.x-087EA4?style=flat-square&logo=react&logoColor=white)
![TypeScript](https://img.shields.io/badge/TypeScript-5.8-3178C6?style=flat-square&logo=typescript&logoColor=white)
![Tailwind CSS](https://img.shields.io/badge/Tailwind_CSS-4.x-06B6D4?style=flat-square&logo=tailwindcss&logoColor=white)
![Three.js](https://img.shields.io/badge/Three.js-0.187-111827?style=flat-square&logo=threedotjs&logoColor=white)
![Motion](https://img.shields.io/badge/Motion-12.x-FFF312?style=flat-square&logo=framer&logoColor=black)
![Firebase](https://img.shields.io/badge/Firebase-11.x-DD2C00?style=flat-square&logo=firebase&logoColor=white)

![Python](https://img.shields.io/badge/Python-3.12-3776AB?style=flat-square&logo=python&logoColor=white)
![FastAPI](https://img.shields.io/badge/FastAPI-0.115%2B-009688?style=flat-square&logo=fastapi&logoColor=white)
![PostgreSQL](https://img.shields.io/badge/PostgreSQL-psycopg3-4169E1?style=flat-square&logo=postgresql&logoColor=white)
![SQLite](https://img.shields.io/badge/SQLite-Local%20%2F%20Test-003B57?style=flat-square&logo=sqlite&logoColor=white)
![PyMuPDF](https://img.shields.io/badge/PyMuPDF-1.25%2B-D97706?style=flat-square&logo=pypi&logoColor=white)
![Gemini](https://img.shields.io/badge/Gemini-2.5_Flash-4285F4?style=flat-square&logo=googlegemini&logoColor=white)
![Hugging Face](https://img.shields.io/badge/Hugging_Face-S3_Storage-FFD21E?style=flat-square&logo=huggingface&logoColor=black)
![Docker](https://img.shields.io/badge/Docker-3.12--slim-2496ED?style=flat-square&logo=docker&logoColor=white)
![Vercel](https://img.shields.io/badge/Vercel-Frontend-000000?style=flat-square&logo=vercel&logoColor=white)
![Render](https://img.shields.io/badge/Render-Backend-46E3B7?style=flat-square&logo=render&logoColor=black)
![pytest](https://img.shields.io/badge/pytest-8.3%2B-0A9EDC?style=flat-square&logo=pytest&logoColor=white)

Collaborative academic study-notes hub for **CSE sections 1–5** (`CSE 1` through `CSE 5`) covering all **14 MAKAUT First-Year (2026–27)** courses. Built with **Next.js (App Router, TypeScript, Tailwind CSS v4, Three.js, Motion)** on the frontend and **Python (FastAPI, PostgreSQL/SQLite, Hugging Face S3/Local PDF storage, PyMuPDF)** on the backend.

[Architecture](#architecture-overview) · [Features](#features--capabilities) · [Quick Start](#quick-start-local-development) · [Project Structure](#project-structure) · [Environment Variables](#environment-variables) · [API Reference](#api-endpoints) · [Deployment](#deploying-the-backend-on-render)

---

## Architecture Overview

```mermaid
flowchart TD

subgraph group_frontend["Student & Staff Experience"]
  node_landing["Landing<br/>[page.tsx]"]
  node_workspace["Dashboard<br/>[page.tsx]"]
  node_profile_page["Profile<br/>[page.tsx]"]
  node_complete_profile["Profile setup<br/>[page.tsx]"]
  node_moderation["Moderation & Admin<br/>[moderation / admin/*]"]
end

subgraph group_identity["Identity, Consent & RBAC"]
  node_auth_context["Auth context<br/>[AuthContext.tsx]"]
  node_firebase_client["Firebase Auth<br/>[firebase.ts]"]
  node_token_verify["Token & Deletion<br/>[auth.py]"]
  node_permissions["Role RBAC<br/>[permissions.py]"]
end

subgraph group_notes["Notes & PDF Workflow"]
  node_library["Note library<br/>[page.tsx]"]
  node_contribute["Contribute notes<br/>[page.tsx]"]
  node_preview["PDF preview<br/>[PdfPreviewModal.tsx]"]
  node_pdf_processing["PDF processing<br/>[pdf_utils.py]"]
  node_object_storage["PDF storage<br/>[object_storage.py]"]
end

subgraph group_learning["Syllabus and AI"]
  node_ai_desk["AI Study Desk<br/>[page.tsx]"]
  node_subjects_page["Subjects<br/>[page.tsx]"]
  node_subject_catalog["MAKAUT syllabus<br/>[subjects.ts]"]
  node_backend_syllabus["Syllabus rules<br/>[subjects.py]"]
  node_ai_engine["AI analysis<br/>[ai.py]"]
end

subgraph group_backend["API and Persistence"]
  node_api_client["API client<br/>[api.ts]"]
  node_api["FastAPI routes<br/>[main.py]"]
  node_settings["Backend settings<br/>[config.py]"]
  node_notes_store[("PostgreSQL / SQLite<br/>[db.py]")]
end

node_student(("Student / Staff"))
node_google_certs["Google X.509 Certs"]
node_gemini["Gemini API"]
node_openai["OpenAI API"]

node_student -->|"opens"| node_landing
node_student -->|"uses"| node_workspace
node_student -->|"browses"| node_library
node_student -->|"uploads"| node_contribute
node_student -->|"requests synthesis"| node_ai_desk
node_student -->|"browses syllabus"| node_subjects_page
node_student -->|"moderates / administers"| node_moderation
node_auth_context -->|"observes session"| node_firebase_client
node_auth_context -->|"fetches profile"| node_api_client
node_auth_context -.->|"supports setup"| node_complete_profile
node_landing -.->|"uses identity"| node_auth_context
node_workspace -.->|"requests data"| node_api_client
node_profile_page -.->|"updates / deletes"| node_api_client
node_complete_profile -.->|"updates profile"| node_api_client
node_moderation -.->|"reviews / audits"| node_api_client
node_library -.->|"fetches & reports"| node_api_client
node_contribute -.->|"uploads PDF"| node_api_client
node_preview -->|"fetches PDF"| node_api_client
node_ai_desk -.->|"requests analysis"| node_api_client
node_subjects_page -.->|"uses catalog"| node_subject_catalog
node_api_client -->|"gets ID token"| node_firebase_client
node_api_client -.->|"sends API requests"| node_api
node_api -->|"verifies bearer token"| node_token_verify
node_api -->|"enforces scope & roles"| node_permissions
node_token_verify -->|"fetches keys"| node_google_certs
node_api -->|"configures service"| node_settings
node_api -->|"reads and writes"| node_notes_store
node_api -->|"validates and extracts"| node_pdf_processing
node_api -->|"stores / streams PDF"| node_object_storage
node_api -->|"validates subjects"| node_backend_syllabus
node_api -->|"runs analysis"| node_ai_engine
node_ai_engine -->|"selects provider"| node_settings
node_ai_engine -->|"uses syllabus rules"| node_backend_syllabus
node_ai_engine -.->|"calls when configured"| node_gemini
node_ai_engine -.->|"fallback provider"| node_openai

classDef toneBlue fill:#dbeafe,stroke:#2563eb,stroke-width:1.5px,color:#172554
classDef toneAmber fill:#fef3c7,stroke:#d97706,stroke-width:1.5px,color:#78350f
classDef toneMint fill:#dcfce7,stroke:#16a34a,stroke-width:1.5px,color:#14532d
classDef toneRose fill:#ffe4e6,stroke:#e11d48,stroke-width:1.5px,color:#881337
classDef toneIndigo fill:#e0e7ff,stroke:#4f46e5,stroke-width:1.5px,color:#312e81
class node_landing,node_workspace,node_profile_page,node_complete_profile,node_moderation toneBlue
class node_auth_context,node_firebase_client,node_token_verify,node_permissions toneAmber
class node_library,node_contribute,node_preview,node_pdf_processing,node_object_storage,node_gemini,node_openai toneMint
class node_ai_desk,node_subjects_page,node_subject_catalog,node_backend_syllabus,node_ai_engine toneRose
class node_api_client,node_api,node_settings,node_notes_store,node_student,node_google_certs toneIndigo
```

---

## Features & Capabilities

### Student & Staff Experience (`frontend/`)
- **Interactive 3D & Motion Architecture:** Landing page pairs `Three.js` WebGL scenes (`HeroScene`, `ScrollArchitectureScene`) with `Motion` (`motion/react`) scroll choreography, kinetic masked typography (`TypeMotion`), persistent light/dark themes, and `EqualizerLoader` indeterminate states.
- **Self-Hosted Variable Typography:** Bundles `Rethink Sans`, `Figtree`, and `JetBrains Mono` locally in `frontend/src/app/fonts/` via `next/font/local` so offline and CI builds require zero external font fetches.
- **Command Quick Jump (`Ctrl+K` / `⌘K`):** `CommandPalette` in `AppShell` lets users jump directly to any workspace route or any of the 14 courses.
- **Public & Compliance Routes:**
  - `/` — Landing showcase, 3D curriculum/pipeline explorers, inline auth section, and modal sign-in drawer (`AuthModal`, `AuthCard`)
  - `/privacy` — Public Privacy Policy with age-eligibility disclosures (`MIN_AGE`), processor inventory, and table of contents
  - `/account-deletion` — Public account-deletion instructions and contact links
- **Authenticated Workspace Routes:**
  - `/complete-profile` — Onboarding flow requiring a globally unique uppercase Student ID (min 3 chars), Section (`CSE 1`–`CSE 5`), and age/policy consent
  - `/dashboard` — Real-time batch summary metrics, core theory grid, recent uploads, `TeacherDashboard` view for faculty, and `CSE 1`–`CSE 5` section coverage bars
  - `/library` — Debounced search with stale-request cancellation, subject/module/section/AI-status filters, server-side **Recommended / Newest / Most helpful** sorting, `RoleBadge` & `StatusBadge` indicators, in-app `PdfPreviewModal`, PDF download, note reporting (`ReportNoteModal`), and contributor metadata editing/deletion
  - `/contribute` — Subject + dynamic module/experiment picker, accessible drag-and-drop `.pdf` uploader (`FileDropzone`, max 25 MB), and key excerpt helper
  - `/ai-desk` — Side-by-side comparison of unmodified original submission vs. AI verification outcome, `.md` download, and cross-section (`CSE 1`–`CSE 5`) module synthesis map
  - `/subjects` — Category-tabbed catalog across all 14 MAKAUT courses and per-module syllabus breakdown
  - `/profile` — Update name/Student ID/section, view personal upload history & moderation notices (`MyModerationNotices`), export JSON backup, or permanently delete account (`DeleteAccountModal`)
  - `/moderation` — Scoped moderation queue for **CR** (section-level report triage) and **Faculty** (assigned subjects/sections report decisions, soft-hide/restore, cooling-off permanent deletion, contest reviews, student list, and user flagging)
- **Super Admin Panel (`/admin/*`):**
  - `/admin` — Platform analytics & 30-day upload/AI-outcome breakdown
  - `/admin/moderation` — Global report queue, copyright takedowns, and permanent note deletion
  - `/admin/users` — Searchable user directory, suspension/unsuspension, and account deletion
  - `/admin/roles` — Grant/revoke scoped `cr` and `faculty` roles with expiry tracking
  - `/admin/audit` — Paginated read-only audit log of all privileged actions

### Identity, RBAC, Storage & AI Backend (`backend/`)
- **College Google Auth + Age Consent Gate:** Google Sign-In via Firebase Auth with domain verification (`@tint.edu.in` for students/CRs, `@tict.edu.in` for faculty; any domain for env-configured `super_admin`s), Google X.509 JWT verification in `auth.py`, and enforced `MIN_AGE` consent tracking (`age_confirmed_min`, `policy_version_accepted`).
- **Role-Based Access Control (`permissions.py`):** Deny-by-default `can(user, action, resource)` matrix across `student`, `cr`, `faculty`, and `super_admin`, with env-configured allowlists (`SUPER_ADMIN_UIDS`, `SUPER_ADMIN_EMAILS`, `FACULTY_ADMIN_EMAILS`, `CR_ADMIN_EMAILS`) and a 60s `RoleCache` invalidated immediately on role/suspension changes.
- **Dual Persistence & PDF Object Storage:**
  - **Relational DB (`db.py`):** Uses **PostgreSQL** via `psycopg` when `DATABASE_URL` is configured, or falls back seamlessly to **SQLite** (`backend/data/batchnotes.db`) for local development and tests.
  - **PDF Storage (`object_storage.py` & `pdf_utils.py`):** Validates `.pdf` extension, 25 MB size limit, and `%PDF-` magic header, extracts text via **PyMuPDF (`fitz`)**, and stores originals in **Hugging Face S3-compatible Buckets (`hf://...` via `boto3`)** when `HF_S3_*` credentials are provided — otherwise falling back transparently to local disk (`backend/uploads/`).
- **Non-Blocking Async AI Verification & Synthesis (`ai.py` & `AI_pipeline_batchnotes/`):** Uses `httpx` asynchronously with `GEMINI_API_KEY` or `OPENAI_API_KEY` (with OCR/preprocessing helpers in `AI_pipeline_batchnotes/PipelineComp/`). When keys are unset or upstream calls fail, returns structured server-heuristic previews while preserving original PDFs unmodified.

### MAKAUT First-Year (2026–27) Curriculum (14 Courses)
| Category | Courses & Codes |
|---|---|
| **Theory (5)** | Mathematics – I (`26-BS-M101`), Physics (`26-BS-PH101`), Chemistry (`26-BS-CH101`), Basic Electrical and Electronics Engineering (`26-ES-EE101`), English for Communication Skills (`26-AEC-101`) |
| **Practical / Lab (5)** | Physics Lab (`26-BS-PH191`), Chemistry Lab (`26-BS-CH191`), BEEE Lab (`26-ES-EE191`), Engineering Graphics and Design (`26-ES-ME191`), Workshop Practice (`26-ES-ME192`) |
| **Mandatory (Non-Credit) (2)** | Indian Constitution (`26-MC-181`), Indian Knowledge System (`26-MC-182`) |
| **Sessional (2)** | NCC / NSS / Yoga and Sports (`26-VAC-181`), Skill Enhancement Course — MOOCs / Skills (`26-SEC-181`) |

---

## Quick Start (Local Development)

### Windows One-Click Launcher

Run **`start-batchnotes.bat`** (double-click or `.\start-batchnotes.bat` in PowerShell). It copies missing `.env` / `.env.local` templates, bootstraps `backend/.venv` and `frontend/node_modules` if needed, starts FastAPI on `:8000` and Next.js on `:3000`, and opens `http://localhost:3000`.

### 1. Python FastAPI Backend

```bash
cd backend
cp .env.example .env   # set FIREBASE_PROJECT_ID and optional GEMINI_API_KEY / OPENAI_API_KEY
python -m venv .venv
# Windows: .venv\Scripts\activate  |  macOS/Linux: source .venv/bin/activate
pip install -r requirements.txt
uvicorn app.main:app --reload --port 8000
```

Run backend automated tests:

```bash
cd backend
pytest tests -v
```

### 2. Next.js Frontend

```bash
cd frontend
cp .env.example .env.local   # fill in NEXT_PUBLIC_FIREBASE_* values
```

> [!TIP]
> When running Next.js against your local FastAPI backend on port `8000`, set `NEXT_PUBLIC_API_BASE_URL=/api/v1` in `frontend/.env.local` (alongside `BACKEND_URL=http://127.0.0.1:8000`) before starting `npm run dev`. Otherwise, `frontend/src/lib/api.ts` defaults to `https://batchnotes-1.onrender.com/api/v1` when `NEXT_PUBLIC_API_BASE_URL` is unset.

```bash
npm install
npm run dev
```

Open `http://localhost:3000/`. In local development, `frontend/next.config.ts` proxies `/api/v1/*` requests to `BACKEND_URL` (`http://127.0.0.1:8000` by default).

Verify TypeScript types and production build:

```bash
cd frontend
npm run typecheck
npm run build
```

---

## Project Structure

```text
batchnotes/
├── .dockerignore                                 # Excludes local caches, git history, and node_modules from Docker builds
├── .github/
│   └── workflows/
│       └── ci.yml                                # CI checks (backend pytest, frontend typecheck & build)
├── .gitignore                                    # Ignores .env secrets, SQLite DBs, uploads/, .venv/, .next/, and node_modules
├── Dockerfile                                    # Python 3.12-slim Docker image building FastAPI from backend/app/
├── LICENSE                                       # Repository license file
├── README.md                                     # Project documentation, architecture diagram, and setup guide
├── render.yaml                                   # Render Blueprint config (Docker runtime, health check, env defaults)
├── start-batchnotes.bat                          # Windows one-click bootstrapper launching FastAPI (:8000) & Next.js (:3000)
│
├── docs/
│   ├── AGE_POLICY_DECISION.md                    # Recorded MIN_AGE policy rationale & DPDP Act review timeline
│   └── PERF_BASELINE.md                          # Measured frontend bundle & backend latency/GZip performance baseline
│
├── backend/
│   ├── .dockerignore                             # Excludes backend local caches, .venv, data/, and uploads/ from Docker context
│   ├── .env.example                              # Template for Firebase, CORS, AI keys, roles, age consent, and DB/S3 config
│   ├── pytest.ini                                # Pytest discovery settings targeting tests/
│   ├── requirements.txt                          # Runtime Python dependencies (FastAPI, Uvicorn, PyMuPDF, PyJWT, httpx, boto3, psycopg)
│   ├── requirements-dev.txt                      # Development & test Python dependencies (pytest)
│   ├── app/
│   │   ├── __init__.py                           # Marks backend/app as a Python package
│   │   ├── ai.py                                 # Async Gemini/OpenAI verification & module synthesis + heuristic fallback
│   │   ├── auth.py                               # Firebase JWT verifier (Google X.509), age consent checks, and account deletion
│   │   ├── config.py                             # Immutable Settings dataclass loaded from environment / backend/.env
│   │   ├── db.py                                 # Dual Database layer (PostgreSQL psycopg adapter + local SQLite schema/queries)
│   │   ├── main.py                               # FastAPI app factory, admin/rate-limit middleware, and all /api/v1 endpoints
│   │   ├── object_storage.py                     # Dual PDF storage router (Hugging Face S3 buckets hf:// via boto3 + disk fallback)
│   │   ├── pdf_utils.py                          # PDF extension/%PDF- header validation, filename sanitization, PyMuPDF text extraction
│   │   ├── permissions.py                        # Centralized RBAC engine (student/cr/faculty/super_admin), scope SQL, and RoleCache
│   │   ├── subjects.py                           # Official 14 MAKAUT First-Year courses, modules/experiments, sections, AI statuses
│   │   └── AI_pipeline_batchnotes/
│   │       └── PipelineComp/
│   │           ├── __init__.py                   # Marks PipelineComp as a Python package
│   │           ├── api.py                        # FastAPI pipeline entry helpers
│   │           ├── extract.py                    # Title, keyword, and summary extraction helpers
│   │           ├── ocr.py                        # LLM-backed OCR text transcription for scanned pages
│   │           ├── pipeline.py                   # Main PDF/page processing pipeline orchestration
│   │           ├── preprocess.py                 # Page image cleanup and normalization before OCR/LLM
│   │           ├── schemas.py                    # Pydantic validation models for pipeline I/O
│   │           └── validate.py                   # Quality scoring and validation helpers
│   ├── tests/
│   │   ├── test_account_deletion.py              # Self-serve account deletion, re-auth freshness, storage failure & idempotency
│   │   ├── test_admin_auth.py                    # Admin authorization allowlist and non-admin 403/401 tests
│   │   ├── test_admin_moderation.py              # Reporting, moderation hide/remove/restore, copyright takedown & cleanup
│   │   ├── test_admin_stats.py                   # Admin analytics breakdown and 60s cache behavior
│   │   ├── test_admin_users_audit.py             # Admin user list, detail PII audit logging, suspend & delete
│   │   ├── test_age_consent.py                   # MIN_AGE gating, re-consent on age bump, and legacy SQLite migration
│   │   ├── test_env_roles.py                     # Env role allowlists & domain rules (@tint.edu.in / @tict.edu.in)
│   │   ├── test_improvements.py                  # Nullable int student_id lock, Firebase delete retry, auth rate limits & stats cache
│   │   ├── test_note_moderation_phase4.py        # Soft-delete cooling-off period and permanent delete confirmation tests
│   │   ├── test_notes_perf_fts_gzip.py           # FTS5/tsvector search, slim list columns, and GZip compression tests
│   │   ├── test_report_flow.py                   # Student -> CR -> Faculty report lifecycle and contest flow
│   │   ├── test_roles_permissions.py             # Parametrized role x action x scope RBAC matrix and RoleCache invalidation
│   │   ├── test_roles_ui_phase6.py               # Super-admin role grant/revoke/expiry endpoints and candidate search
│   │   ├── test_upload_labels_ranking.py         # Server-side uploadedAsRole snapshot, Faculty name hiding & Recommended sort
│   │   └── test_users_phase5.py                  # Faculty limited student list, user flagging & last super-admin safeguard
│   ├── data/                                     # (Runtime generated) Local SQLite batchnotes.db storage
│   └── uploads/                                  # (Runtime generated) Local disk fallback directory for preserved PDFs
│
└── frontend/
    ├── .env.example                              # Template for NEXT_PUBLIC_FIREBASE_*, NEXT_PUBLIC_MIN_AGE, API URL, and BACKEND_URL
    ├── next.config.ts                            # Next.js rewrite (/api/v1/* -> BACKEND_URL) or static export config
    ├── package.json                              # Scripts (dev, build, start, typecheck) and UI/Three.js/Motion/Firebase deps
    ├── package-lock.json                         # Locked npm dependency graph
    ├── postcss.config.mjs                        # PostCSS integration for Tailwind CSS v4
    ├── tsconfig.json                             # TypeScript compiler configuration (@/* -> src/* path alias)
    ├── vercel.json                               # Vercel production rewrite (/api/* -> Render backend)
    ├── public/
    │   └── favicon.svg                           # BatchNotes SVG app icon
    └── src/
        ├── app/
        │   ├── globals.css                       # Design tokens (light/dark themes), Tailwind v4 theme mapping, equalizer keyframes
        │   ├── layout.tsx                        # Root layout loading local variable fonts, MotionRoot, AuthProvider, ToastProvider
        │   ├── page.tsx                          # Public landing page (3D hero, scroll chapter, syllabus explorer, inline/modal auth)
        │   ├── account-deletion/page.tsx         # Public account deletion guide & contact route
        │   ├── privacy/page.tsx                  # Public Privacy Policy page with TOC & age disclosures
        │   ├── complete-profile/page.tsx         # First-time student onboarding (Student ID, CSE 1–5 section, age consent)
        │   ├── dashboard/page.tsx                # Authenticated overview metrics, core theory grid, recent uploads, section coverage
        │   ├── library/page.tsx                  # Debounced search, cascading filters, preview, report, edit, delete
        │   ├── contribute/page.tsx               # PDF contribution form with dynamic module selection, dropzone, and recent uploads
        │   ├── ai-desk/page.tsx                  # Side-by-side original vs. AI review comparison, .md export, CSE 1–5 module synthesis
        │   ├── subjects/page.tsx                 # Category-filtered curriculum browser & per-module Library/Upload quick actions
        │   ├── profile/page.tsx                  # Student account settings, upload history, notices, JSON export, account deletion
        │   ├── moderation/page.tsx               # Scoped CR & Faculty moderation queue, contest reviews, and student directory
        │   └── admin/
        │       ├── page.tsx                      # Super-admin overview stats & charts
        │       ├── audit/page.tsx                # Super-admin read-only paginated audit log
        │       ├── moderation/page.tsx           # Super-admin global moderation queue & takedowns
        │       ├── roles/page.tsx                # Super-admin role grant/revoke/expiry manager
        │       └── users/page.tsx                # Super-admin user directory, suspension & deletion
        │   └── fonts/
        │       ├── Figtree-Variable.woff2        # Self-hosted Figtree UI body variable font
        │       ├── JetBrainsMono-Variable.woff2  # Self-hosted JetBrains Mono code/ID variable font
        │       └── RethinkSans-Variable.woff2    # Self-hosted Rethink Sans display heading variable font
        ├── components/
        │   ├── AdminShell.tsx                    # Super-admin navigation shell & authorization gate
        │   ├── AgeConsentGate.tsx                # Blocking one-time age & privacy confirmation modal for unconfirmed sessions
        │   ├── AppShell.tsx                      # Authenticated sidebar + sticky header shell, responsive mobile drawer, theme toggle
        │   ├── AuthCard.tsx                      # College Google Sign-In card with age/privacy confirmation checkbox
        │   ├── AuthContext.tsx                   # React context syncing Firebase Auth state with FastAPI /api/v1/auth/me profile
        │   ├── AuthModal.tsx                     # Modal dialog wrapper hosting AuthCard from the landing page
        │   ├── CommandPalette.tsx                # Keyboard-driven (Ctrl+K / Cmd+K) quick navigation across pages and 14 courses
        │   ├── ConfirmDialog.tsx                 # Accessible confirmation modal for destructive actions
        │   ├── DeleteAccountModal.tsx            # Re-authenticated permanent account deletion modal
        │   ├── EqualizerLoader.tsx               # CSS-only equalizer-bars loading indicator with slow-server hint
        │   ├── FileDropzone.tsx                  # Accessible drag-and-drop .pdf file input (25 MB & MIME/extension validation)
        │   ├── FormErrorSummary.tsx              # Scroll/focusable form validation summary banner
        │   ├── HeroScene.tsx                     # Three.js interactive 3D academic lattice & orbital CSE section beacons
        │   ├── LandingSections.tsx               # Syllabus explorer, course cards, verification showcase, workflow steps
        │   ├── MotionRoot.tsx                    # Top-level MotionConfig wrapper respecting OS prefers-reduced-motion
        │   ├── MyModerationNotices.tsx           # Private uploader notices for reported/hidden notes & contest submission
        │   ├── PdfPreviewModal.tsx               # Authenticated Blob-URL PDF preview dialog (prevents exposing tokens in URLs)
        │   ├── PermanentDeleteNoteModal.tsx      # Two-step cooling-off/copyright confirmation dialog for permanent note deletion
        │   ├── PublicContactLinks.tsx            # Contact email links loaded from public config
        │   ├── PublicLegalLayout.tsx             # Shared accessible layout for /privacy and /account-deletion
        │   ├── ReportNoteModal.tsx               # Student note reporting dialog with reason & details
        │   ├── RoleBadge.tsx                     # Accessible "Faculty" / "CR · {section}" badge component
        │   ├── ScrollArchitectureScene.tsx       # Scroll-synchronized Three.js three-layer pipeline visualization
        │   ├── ScrollVerificationChapter.tsx     # Sticky scroll-driven chapter controller paired with ScrollArchitectureScene
        │   ├── StatusBadge.tsx                   # Accessible AI review status pill (Verified, Correction Suggested, Needs Review, Pending)
        │   ├── SubjectSelect.tsx                 # Grouped <optgroup> selector for the 14 MAKAUT subjects
        │   ├── TeacherDashboard.tsx              # Faculty-focused dashboard summary & assigned-subject quick actions
        │   ├── ToastProvider.tsx                 # Global accessible toast notification context & UI stack
        │   ├── TypeMotion.tsx                    # Masked word-reveal headlines, animated stat counters, underline nav links
        │   └── WorkspaceMotion.tsx               # Page transitions, animated KPI stat tiles, category tabs, coverage bar charts
        ├── content/
        │   └── privacyPolicy.ts                  # Centralized Privacy Policy sections & disclosure copy
        └── lib/
            ├── agePolicy.ts                      # MIN_AGE constant and shared consent copy helpers
            ├── api.ts                            # Typed fetch/XHR API client with Firebase Bearer tokens, 401 refresh retry, downloads
            ├── firebase.ts                       # Modular Firebase Web App & Auth initialization + friendly auth error mapper
            ├── subjects.ts                       # Shared TypeScript interfaces & 14-course fallback catalog
            ├── useCanRender3D.ts                 # Capability gate & post-paint WebGL check for landing 3D scenes
            └── utils.ts                          # Classname merge helper, byte/date formatters, and Blob file download helper
```

---

## Environment Variables

### Backend (`backend/.env`)

| Variable | Default | Purpose |
|---|---|---|
| `PORT` | `8000` | HTTP port for Uvicorn |
| `FIREBASE_PROJECT_ID` | `batchnotes-c3d9f` | Expected `aud` / `iss` when verifying Firebase ID tokens |
| `FIREBASE_WEB_API_KEY` | _(unset)_ | Enables self-serve Firebase user deletion (`DELETE /api/v1/account`) |
| `FIREBASE_SERVICE_ACCOUNT_JSON` | _(unset)_ | Enables admin-initiated user suspension and deletion via Firebase Admin |
| `CORS_ORIGINS` | `*` | Comma-separated allowed frontend origins (e.g. `http://localhost:3000,https://batch-notes.vercel.app`) |
| `DATABASE_URL` | _(unset)_ | PostgreSQL connection string (`psycopg`); uses local SQLite `backend/data/batchnotes.db` when unset |
| `GEMINI_API_KEY` | _(unset)_ | Enables live Gemini verification & synthesis via `x-goog-api-key` |
| `GEMINI_MODEL` | `gemini-2.5-flash` | Configurable Gemini model ID |
| `OPENAI_API_KEY` | _(unset)_ | Enables OpenAI (`gpt-4o-mini`) verification & synthesis when `GEMINI_API_KEY` is unset |
| `SUPER_ADMIN_UIDS` / `SUPER_ADMIN_EMAILS` | _(unset)_ | Env-only allowlists for global `super_admin` access |
| `FACULTY_ADMIN_EMAILS` | _(unset)_ | Optional `@tict.edu.in` faculty role allowlist (`email` or `email\|subject1,subject2`) |
| `CR_ADMIN_EMAILS` | _(unset)_ | Optional `@tint.edu.in` CR role allowlist (`email\|CSE 1`) |
| `MIN_AGE` / `POLICY_VERSION` | `16` / `2026-12-15` | Minimum self-declared age and active privacy policy version |
| `CONTACT_EMAIL` | _(unset)_ | Public maintainer contact email(s) exposed via `/api/v1/public-config` |
| `SHOW_FACULTY_NAME` | `false` | Controls whether faculty uploader names appear alongside `RoleBadge` |
| `HARD_DELETE_COOLOFF_HOURS` | `24` | Waiting period after soft-hide before permanent note deletion (non-copyright) |
| `AUTH_RATE_LIMIT` / `UPLOAD_RATE_LIMIT` / `AI_RATE_LIMIT` | `30` / `20` / `15` | Per-60s sliding-window rate limits for auth, note uploads, and AI endpoints |
| `BATCHNOTES_BACKEND_DIR` | `./backend` | Overrides root directory used for SQLite `data/` and local `uploads/` |
| `HF_S3_*` (`ENDPOINT`, `BUCKET`, `REGION`, `ACCESS_KEY`, `SECRET_KEY`) | _(unset)_ | Optional Hugging Face S3-compatible bucket config for PDF storage |

### Frontend (`frontend/.env.local`)

| Variable | Default | Purpose |
|---|---|---|
| `BACKEND_URL` | `http://127.0.0.1:8000` | Server-side Next.js rewrite destination for `/api/v1/*` |
| `NEXT_PUBLIC_API_BASE_URL` | `https://batchnotes-1.onrender.com/api/v1` | Browser API base URL (set to `/api/v1` for local dev proxy or same-origin deployment rewrites) |
| `NEXT_PUBLIC_MIN_AGE` | `16` | Minimum self-declared age displayed in UI & Privacy Policy (match backend `MIN_AGE`) |
| `NEXT_PUBLIC_FIREBASE_*` | `batchnotes-c3d9f` defaults | Firebase Web SDK client credentials (`NEXT_PUBLIC_FIREBASE_API_KEY` required at runtime) |

---

## Deploying the Backend on Render

The repository includes a root-level [Dockerfile](Dockerfile) and [render.yaml](render.yaml). Create a Render **Web Service** from this repository and select **Docker** (or use the Blueprint flow to read `render.yaml`). Keep the Docker build context at the repository root because the Dockerfile copies files from `backend/`.

After deployment, test these public endpoints:

- `https://YOUR-SERVICE.onrender.com/` — returns a JSON status summary (`message`, `health`, `docs`).
- `https://YOUR-SERVICE.onrender.com/api/v1/health` — Render health check returning `ok`, `liveAiConfigured`, `storageReady`, `database` (`postgresql` or `sqlite`), and `fileStorage` (`huggingface` or `local-fallback`).
- `https://YOUR-SERVICE.onrender.com/docs` — FastAPI interactive API documentation.

### Required Render environment variables

- `FIREBASE_PROJECT_ID=batchnotes-c3d9f` (must match the Firebase project used by the frontend).
- `FIREBASE_WEB_API_KEY` (required for self-serve account deletion; optionally `FIREBASE_SERVICE_ACCOUNT_JSON` for admin user management).
- `CORS_ORIGINS=https://YOUR-FRONTEND-DOMAIN` (comma-separated exact origins, e.g. `https://batch-notes.vercel.app,http://localhost:3000`).
- `GEMINI_API_KEY` / `GEMINI_MODEL` / `OPENAI_API_KEY` (optional; enable live AI verification).
- `DATABASE_URL` and `HF_S3_*` (optional; strongly recommended for production persistence across redeploys).

Do not put AI, Firebase Admin, or storage secrets in any `NEXT_PUBLIC_*` frontend variable.

### Persistent storage in production vs. local dev

- Without `DATABASE_URL` and `HF_S3_*` configured, FastAPI stores SQLite (`backend/data/batchnotes.db`) and uploaded PDFs (`backend/uploads/`) on the container filesystem, which is ephemeral on Render free instances.
- For production persistence, configure `DATABASE_URL` (managed PostgreSQL via `psycopg`) and `HF_S3_BUCKET` / `HF_S3_ACCESS_KEY` / `HF_S3_SECRET_KEY` (Hugging Face S3 bucket storage in [backend/app/object_storage.py](backend/app/object_storage.py)).

---

## API Endpoints

Protected endpoints require `Authorization: Bearer <firebase-id-token>`.

| Method & Path | Access | Purpose |
|---|---|---|
| `GET /` | Public | Root status check & documentation pointers |
| `GET /api/v1/health` | Public | Backend health check reporting active DB & PDF storage mode |
| `GET /api/v1/subjects` | Public | Returns all 14 MAKAUT First-Year courses & modules |
| `GET /api/v1/public-config` | Public | Returns `minAge`, `policyVersion`, and `contactEmail` |
| `GET /api/v1/ai/status` | Public | Reports active AI provider (`gemini`, `openai`, or heuristic) & configured model |
| `GET /api/v1/auth/me` | Auth | Fetches current profile, role/scope, onboarding & age-consent status |
| `POST /api/v1/auth/age-consent` | Auth | Records `MIN_AGE` and Privacy Policy version confirmation |
| `PUT /api/v1/auth/me` | Auth | Creates or updates student profile (`409` on duplicate Student ID) |
| `DELETE /api/v1/account` | Auth (Fresh) | Deletes user notes, stored PDFs, profile, and Firebase Auth user |
| `GET /api/v1/notes/stats` | Confirmed | Aggregate counts across subjects, sections (`CSE 1–5`), and AI statuses |
| `GET /api/v1/notes` | Confirmed | Searches/filters visible contributions with `recommended`/`newest`/`helpful` sort |
| `POST /api/v1/notes` | Confirmed | Uploads `.pdf` (`<= 25 MB`), validates header, and extracts text via PyMuPDF |
| `GET /api/v1/notes/my-notices` | Confirmed | Returns private moderation/report notices for the current uploader |
| `GET /api/v1/notes/{id}` | Confirmed | Fetches full contribution detail & extracted preview |
| `PATCH /api/v1/notes/{id}` | Owner | Edits note metadata (`403` for non-contributors) |
| `GET /api/v1/notes/{id}/preview` | Confirmed | Streams original preserved PDF inline for authenticated preview |
| `GET /api/v1/notes/{id}/download` | Confirmed | Streams original preserved PDF file (`attachment` or `inline`) |
| `POST /api/v1/notes/{id}/helpful` | Confirmed | Toggles helpful vote on a visible note |
| `POST /api/v1/notes/{id}/report` | Confirmed | Submits a report against another user's note (rate-limited) |
| `POST /api/v1/notes/{id}/contest` | Owner | Submits an appeal/contest when a user's note is hidden/removed |
| `DELETE /api/v1/notes/{id}` | Owner | Permanently removes contribution & stored PDF (`403` for non-contributors) |
| `POST /api/v1/ai/analyze` | Confirmed | Runs AI verification/rectification against source content |
| `POST /api/v1/ai/synthesize` | Faculty / Admin | Generates cross-section (`CSE 1`–`CSE 5`) module Markdown study guide |
| `GET /api/v1/moderation/*` & `POST /api/v1/moderation/*` | CR / Faculty / Admin | Scoped moderation queue, CR triage, faculty decisions, contest reviews & permanent delete |
| `GET /api/v1/faculty/*` & `POST /api/v1/faculty/users/{id}/flag` | Faculty / Admin | Scoped student directory and user-flag escalation to super admin |
| `GET/POST/PATCH/DELETE /api/v1/admin/*` | Super Admin | Global analytics, user management, role grant/revoke, global moderation & audit log |

---

## Deployment Summary

- **Backend (Render / Docker):** Deploy via [render.yaml](render.yaml) and [Dockerfile](Dockerfile). Health check runs at `/api/v1/health`.
- **Frontend (Vercel):** Uses [frontend/vercel.json](frontend/vercel.json) to rewrite `/api/*` requests to `https://batchnotes-1.onrender.com/api/:path*`. Optionally set `NEXT_PUBLIC_API_BASE_URL=/api/v1` in Vercel to route browser requests cleanly through this same-origin rewrite.

## License

See [LICENSE](LICENSE).
