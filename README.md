# BatchNotes

![Next.js](https://img.shields.io/badge/Next.js-15.x-000000?style=flat-square&logo=nextdotjs&logoColor=white)
![React](https://img.shields.io/badge/React-19.x-087EA4?style=flat-square&logo=react&logoColor=white)
![TypeScript](https://img.shields.io/badge/TypeScript-5.8-3178C6?style=flat-square&logo=typescript&logoColor=white)
![Tailwind CSS](https://img.shields.io/badge/Tailwind_CSS-4.x-06B6D4?style=flat-square&logo=tailwindcss&logoColor=white)
![Three.js](https://img.shields.io/badge/Three.js-0.187-111827?style=flat-square&logo=threedotjs&logoColor=white)
![Motion](https://img.shields.io/badge/Motion-15.x-FFF312?style=flat-square&logo=framer&logoColor=black)
![Firebase](https://img.shields.io/badge/Firebase-11.x-DD2C00?style=flat-square&logo=firebase&logoColor=white)

![Python](https://img.shields.io/badge/Python-3.12-3776AB?style=flat-square&logo=python&logoColor=white)
![FastAPI](https://img.shields.io/badge/FastAPI-0.115%2B-009688?style=flat-square&logo=fastapi&logoColor=white)
![PostgreSQL](https://img.shields.io/badge/PostgreSQL-psycopg3-4169E1?style=flat-square&logo=postgresql&logoColor=white)
![SQLite](https://img.shields.io/badge/SQLite-Local%20%2F%20Test-003B57?style=flat-square&logo=sqlite&logoColor=white)
![PyMuPDF](https://img.shields.io/badge/PyMuPDF-1.25%2B-D97706?style=flat-square&logo=pypi&logoColor=white)
![Gemini](https://img.shields.io/badge/Gemini-3.8_Flash-4285F4?style=flat-square&logo=googlegemini&logoColor=white)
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

subgraph group_frontend["Student experience"]
  node_landing["Landing<br/>[page.tsx]"]
  node_workspace["Dashboard<br/>[page.tsx]"]
  node_profile_page["Profile<br/>[page.tsx]"]
  node_complete_profile["Profile setup<br/>[page.tsx]"]
end

subgraph group_identity["Identity and profiles"]
  node_auth_context["Auth context<br/>[AuthContext.tsx]"]
  node_firebase_client["Firebase Auth<br/>[firebase.ts]"]
  node_token_verify["Token verification<br/>[auth.py]"]
end

subgraph group_notes["Notes workflow"]
  node_library["Note library<br/>[page.tsx]"]
  node_contribute["Contribute notes<br/>[page.tsx]"]
  node_preview["PDF preview"]
  node_pdf_processing["PDF processing<br/>[pdf_utils.py]"]
end

subgraph group_learning["Syllabus and AI"]
  node_ai_desk["AI Study Desk<br/>[page.tsx]"]
  node_subjects_page["Subjects<br/>[page.tsx]"]
  node_subject_catalog["MAKAUT syllabus<br/>[subjects.ts]"]
  node_backend_syllabus["Syllabus rules<br/>[subjects.py]"]
  node_ai_engine["AI analysis<br/>[ai.py]"]
end

subgraph group_backend["API and persistence"]
  node_api_client["API client<br/>[api.ts]"]
  node_api["FastAPI routes<br/>[main.py]"]
  node_settings["Backend settings<br/>[config.py]"]
  node_notes_store[("SQLite records<br/>[db.py]")]
end

node_student(("Student"))
node_google_certs["Google certificates"]
node_gemini["Gemini API"]
node_openai["OpenAI API"]

node_student -->|"opens"| node_landing
node_student -->|"uses"| node_workspace
node_student -->|"browses"| node_library
node_student -->|"uploads"| node_contribute
node_student -->|"requests synthesis"| node_ai_desk
node_student -->|"browses syllabus"| node_subjects_page
node_auth_context -->|"observes session"| node_firebase_client
node_auth_context -->|"fetches profile"| node_api_client
node_auth_context -.->|"supports setup"| node_complete_profile
node_landing -.->|"uses identity"| node_auth_context
node_workspace -.->|"requests data"| node_api_client
node_profile_page -.->|"updates profile"| node_api_client
node_complete_profile -.->|"updates profile"| node_api_client
node_library -.->|"fetches notes"| node_api_client
node_contribute -.->|"uploads PDF"| node_api_client
node_preview -->|"fetches PDF"| node_api_client
node_ai_desk -.->|"requests analysis"| node_api_client
node_subjects_page -.->|"uses catalog"| node_subject_catalog
node_api_client -->|"gets ID token"| node_firebase_client
node_api_client -.->|"sends API requests"| node_api
node_api -->|"verifies bearer token"| node_token_verify
node_token_verify -->|"fetches keys"| node_google_certs
node_api -->|"configures service"| node_settings
node_api -->|"reads and writes"| node_notes_store
node_api -->|"validates and extracts"| node_pdf_processing
node_api -->|"validates subjects"| node_backend_syllabus
node_api -->|"runs analysis"| node_ai_engine
node_api -->|"serves subjects"| node_subject_catalog
node_ai_engine -->|"selects provider"| node_settings
node_ai_engine -->|"uses syllabus rules"| node_backend_syllabus
node_ai_engine -.->|"calls when configured"| node_gemini
node_ai_engine -.->|"fallback provider"| node_openai

click node_landing "https://github.com/majumderkol54-lang/batchnotes/blob/main/frontend/src/app/page.tsx"
click node_workspace "https://github.com/majumderkol54-lang/batchnotes/blob/main/frontend/src/app/dashboard/page.tsx"
click node_profile_page "https://github.com/majumderkol54-lang/batchnotes/blob/main/frontend/src/app/profile/page.tsx"
click node_complete_profile "https://github.com/majumderkol54-lang/batchnotes/blob/main/frontend/src/app/complete-profile/page.tsx"
click node_library "https://github.com/majumderkol54-lang/batchnotes/blob/main/frontend/src/app/library/page.tsx"
click node_contribute "https://github.com/majumderkol54-lang/batchnotes/blob/main/frontend/src/app/contribute/page.tsx"
click node_preview "https://github.com/majumderkol54-lang/batchnotes/blob/main/frontend/src/components/PdfPreviewModal.tsx"
click node_ai_desk "https://github.com/majumderkol54-lang/batchnotes/blob/main/frontend/src/app/ai-desk/page.tsx"
click node_subjects_page "https://github.com/majumderkol54-lang/batchnotes/blob/main/frontend/src/app/subjects/page.tsx"
click node_subject_catalog "https://github.com/majumderkol54-lang/batchnotes/blob/main/frontend/src/lib/subjects.ts"
click node_auth_context "https://github.com/majumderkol54-lang/batchnotes/blob/main/frontend/src/components/AuthContext.tsx"
click node_firebase_client "https://github.com/majumderkol54-lang/batchnotes/blob/main/frontend/src/lib/firebase.ts"
click node_api_client "https://github.com/majumderkol54-lang/batchnotes/blob/main/frontend/src/lib/api.ts"
click node_api "https://github.com/majumderkol54-lang/batchnotes/blob/main/backend/app/main.py"
click node_token_verify "https://github.com/majumderkol54-lang/batchnotes/blob/main/backend/app/auth.py"
click node_settings "https://github.com/majumderkol54-lang/batchnotes/blob/main/backend/app/config.py"
click node_pdf_processing "https://github.com/majumderkol54-lang/batchnotes/blob/main/backend/app/pdf_utils.py"
click node_notes_store "https://github.com/majumderkol54-lang/batchnotes/blob/main/backend/app/db.py"
click node_backend_syllabus "https://github.com/majumderkol54-lang/batchnotes/blob/main/backend/app/subjects.py"
click node_ai_engine "https://github.com/majumderkol54-lang/batchnotes/blob/main/backend/app/ai.py"

classDef toneNeutral fill:#f8fafc,stroke:#334155,stroke-width:1.5px,color:#0f172a
classDef toneBlue fill:#dbeafe,stroke:#2563eb,stroke-width:1.5px,color:#172554
classDef toneAmber fill:#fef3c7,stroke:#d97706,stroke-width:1.5px,color:#78350f
classDef toneMint fill:#dcfce7,stroke:#16a34a,stroke-width:1.5px,color:#14532d
classDef toneRose fill:#ffe4e6,stroke:#e11d48,stroke-width:1.5px,color:#881337
classDef toneIndigo fill:#e0e7ff,stroke:#4f46e5,stroke-width:1.5px,color:#312e81
classDef toneTeal fill:#ccfbf1,stroke:#0f766e,stroke-width:1.5px,color:#134e4a
class node_landing,node_workspace,node_profile_page,node_complete_profile toneBlue
class node_auth_context,node_firebase_client,node_token_verify toneAmber
class node_library,node_contribute,node_preview,node_pdf_processing,node_gemini,node_openai toneMint
class node_ai_desk,node_subjects_page,node_subject_catalog,node_backend_syllabus,node_ai_engine toneRose
class node_api_client,node_api,node_settings,node_notes_store,node_student,node_google_certs toneIndigo
```

---

## Features & Capabilities

### Student Experience & UI (`frontend/`)
- **Interactive 3D & Motion Architecture:** Landing page pairs `Three.js` WebGL scenes (`HeroScene`, `ScrollArchitectureScene`) with `Motion` (`motion/react`) scroll choreography, kinetic masked typography (`TypeMotion`), 3D perspective course cards, and persistent light/dark themes.
- **Self-Hosted Variable Typography:** Bundles `Rethink Sans`, `Figtree`, and `JetBrains Mono` locally in `frontend/src/app/fonts/` via `next/font/local` so offline and CI builds require zero external font fetches.
- **Command Quick Jump (`Ctrl+K` / `⌘K`):** `CommandPalette` in `AppShell` lets students jump directly to any workspace route or any of the 14 courses.
- **Authenticated Workspace Routes:**
  - `/` — Landing showcase, 3D curriculum/pipeline explorers, inline auth section, and modal sign-in/registration drawer (`AuthModal`, `AuthCard`)
  - `/complete-profile` — Onboarding flow requiring a globally unique uppercase Student ID (min 3 chars) and Section (`CSE 1`–`CSE 5`)
  - `/dashboard` — Real-time batch summary metrics, core theory grid, recent uploads, and animated `CSE 1`–`CSE 5` section coverage bars
  - `/library` — Debounced search with stale-request cancellation, subject/module/section/AI-status filters, authenticated in-app PDF preview modal (`PdfPreviewModal`), PDF download, and contributor-only metadata editing/deletion
  - `/contribute` — Subject + dynamic module/experiment picker, accessible drag-and-drop `.pdf` uploader (`FileDropzone`, max 25 MB), and key excerpt helper
  - `/ai-desk` — Side-by-side comparison of unmodified original submission vs. AI verification outcome, `.md` download, and cross-section (`CSE 1`–`CSE 5`) module synthesis map
  - `/subjects` — Category-tabbed catalog across all 14 MAKAUT courses and per-module syllabus breakdown
  - `/profile` — Update name/Student ID/section, view personal upload history, and export a JSON backup

### Identity, Storage & AI Backend (`backend/`)
- **Firebase Auth + Server Verification:** Modular Firebase Auth (`Email/Password` + `Google` popup/redirect) on the client with automatic Firebase user rollback if registration fails server validation; FastAPI verifies `Authorization: Bearer <token>` signatures against Google X.509 certificates in `auth.py`.
- **Dual Persistence & PDF Object Storage:**
  - **Relational DB (`db.py`):** Uses **PostgreSQL** via `psycopg` when `DATABASE_URL` is configured, or falls back seamlessly to **SQLite** (`backend/data/batchnotes.db`) for local development and tests. Enforces globally unique uppercase Student IDs (`409 Conflict` on duplicates).
  - **PDF Storage (`object_storage.py` & `pdf_utils.py`):** Validates `.pdf` extension, 25 MB size limit, and `%PDF-` magic header, extracts text via **PyMuPDF (`fitz`)**, and stores originals in **Hugging Face S3-compatible Buckets (`hf://...` via `boto3`)** when `HF_S3_*` credentials are provided — otherwise falling back transparently to local disk (`backend/uploads/`).
- **Non-Blocking Async AI Verification & Synthesis:** Uses `httpx` asynchronously with `GEMINI_API_KEY` (configurable `GEMINI_MODEL`, defaulting to `gemini-3.8-flash` via `x-goog-api-key`) or `OPENAI_API_KEY` (`gpt-4o-mini`). When keys are unset or upstream calls fail, returns structured server-heuristic previews and explicit warnings while preserving original PDFs unmodified.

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
├── .dockerignore                             # Excludes local caches, git history, and node_modules from Docker builds
├── .gitignore                                # Ignores .env secrets, SQLite DBs, uploads/, .venv/, .next/, and node_modules
├── Dockerfile                                # Python 3.12-slim Docker image building FastAPI from backend/app/
├── LICENSE                                   # Repository license file
├── README.md                                 # Project documentation, architecture diagram, and setup guide
├── netlify.toml                              # Netlify static export build (STATIC_EXPORT=true) and /api/v1/* Render proxy
├── render.yaml                               # Render Blueprint config (Docker runtime, health check, env defaults)
├── start-batchnotes.bat                      # Windows one-click bootstrapper launching FastAPI (:8000) & Next.js (:3000)
│
├── backend/
│   ├── .env.example                          # Template for PORT, Firebase, CORS, Gemini/OpenAI, and DATABASE_URL
│   ├── pytest.ini                            # Pytest discovery settings targeting tests/
│   ├── requirements.txt                      # Python dependencies (FastAPI, Uvicorn, PyMuPDF, PyJWT, httpx, boto3, psycopg, pytest)
│   ├── app/
|   |   ├── AI_pipeline_batchnotes/
|   |   |   ├── PipelineComp/
|   |   |   |    ├── __init__.py              # Marks PipelineComp as a Python package
|   |   |   |    ├── api.py                   # Returns result of the pipeline through FastApi
|   |   |   |    ├── extract.py               # Extracts Title,Keywords,Summary
|   |   |   |    ├── ocr.py                   # Transcripts the text from the page using LLM
|   |   |   |    ├── pipline.py               # The main pipeline that processes the page to provide results
|   |   |   |    ├── preprocess.py            # Processes page to make it clean and LLM/NLP readable
|   |   |   |    ├── schemas.py               # Pydantic validation 
|   |   |   |    └── validate.py              # calculates score and results
|   |   |   └── requirements.txt              # Python dependencies for the ai pipeline
│   │   ├── __init__.py                       # Marks backend/app as a Python package
│   │   ├── ai.py                             # Async Gemini/OpenAI verification & module synthesis + heuristic fallback
│   │   ├── auth.py                           # Firebase ID token signature/claim verifier (Google X.509) & onboarding checks
│   │   ├── config.py                         # Immutable Settings dataclass loaded from environment / backend/.env
│   │   ├── db.py                             # Dual Database layer (PostgreSQL psycopg adapter + local SQLite schema/queries)
│   │   ├── main.py                           # FastAPI app factory, CORS middleware, error handlers, and all /api/v1 endpoints
│   │   ├── object_storage.py                 # Dual PDF storage router (Hugging Face S3 buckets hf:// via boto3 + disk fallback)
│   │   ├── pdf_utils.py                      # PDF extension/%PDF- header validation, filename sanitization, PyMuPDF text extraction
│   │   └── subjects.py                       # Official 14 MAKAUT First-Year courses, modules/experiments, sections, AI statuses
│   ├── data/                                 # (Runtime generated) Local SQLite batchnotes.db storage
│   └── uploads/                              # (Runtime generated) Local disk fallback directory for preserved PDFs
│
└── frontend/
    ├── .env.example                          # Template for NEXT_PUBLIC_FIREBASE_*, NEXT_PUBLIC_API_BASE_URL, and BACKEND_URL
    ├── next.config.ts                        # Next.js rewrite (/api/v1/* -> BACKEND_URL) or static export config for Netlify
    ├── package.json                          # Scripts (dev, build, start, typecheck) and UI/Three.js/Motion/Firebase deps
    ├── package-lock.json                     # Locked npm dependency graph
    ├── postcss.config.mjs                    # PostCSS integration for Tailwind CSS v4
    ├── tsconfig.json                         # TypeScript compiler configuration (@/* -> src/* path alias)
    ├── vercel.json                           # Vercel production rewrite (/api/* -> Render backend)
    └── src/
        ├── app/
        │   ├── globals.css                   # Design tokens (light/dark themes), Tailwind v4 theme mapping, base styles
        │   ├── layout.tsx                    # Root layout loading local variable fonts, MotionRoot, AuthProvider, ToastProvider
        │   ├── page.tsx                      # Public landing page (3D hero, scroll chapter, syllabus explorer, inline/modal auth)
        │   ├── complete-profile/page.tsx     # First-time student onboarding (Student ID & CSE 1–5 section assignment)
        │   ├── dashboard/page.tsx            # Authenticated overview metrics, core theory grid, recent uploads, section coverage
        │   ├── library/page.tsx              # Debounced search, cascading module/section/status filters, preview, edit, delete
        │   ├── contribute/page.tsx           # PDF contribution form with dynamic module selection, dropzone, and recent uploads
        │   ├── ai-desk/page.tsx              # Side-by-side original vs. AI review comparison, .md export, CSE 1–5 module synthesis
        │   ├── subjects/page.tsx             # Category-filtered curriculum browser & per-module Library/Upload quick actions
        │   ├── profile/page.tsx              # Student account settings, upload history list, and JSON backup export
        │   └── fonts/
        │       ├── Figtree-Variable.woff2    # Self-hosted Figtree UI body variable font
        │       ├── JetBrainsMono-Variable.woff2 # Self-hosted JetBrains Mono code/ID variable font
        │       └── RethinkSans-Variable.woff2   # Self-hosted Rethink Sans display heading variable font
        ├── components/
        │   ├── AppShell.tsx                  # Authenticated sidebar + sticky header shell, responsive mobile drawer, theme toggle
        │   ├── AuthCard.tsx                  # Email/Password sign-in, batch registration (with Firebase rollback), Google sign-in
        │   ├── AuthContext.tsx               # React context syncing Firebase Auth state with FastAPI /api/v1/auth/me profile
        │   ├── AuthModal.tsx                 # Modal dialog wrapper hosting AuthCard from the landing page
        │   ├── CommandPalette.tsx            # Keyboard-driven (Ctrl+K / Cmd+K) quick navigation across pages and 14 courses
        │   ├── ConfirmDialog.tsx             # Accessible confirmation modal for destructive note deletions
        │   ├── FileDropzone.tsx              # Accessible drag-and-drop .pdf file input (25 MB & MIME/extension validation)
        │   ├── FormErrorSummary.tsx          # Scroll/focusable form validation summary banner
        │   ├── HeroScene.tsx                 # Three.js interactive 3D academic lattice & orbital CSE section beacons
        │   ├── LandingSections.tsx           # Syllabus explorer, 3D-tilt course cards, side-by-side verification showcase, workflow steps
        │   ├── MotionRoot.tsx                # Top-level MotionConfig wrapper respecting OS prefers-reduced-motion
        │   ├── PdfPreviewModal.tsx           # Authenticated Blob-URL PDF preview dialog (prevents exposing tokens in URLs)
        │   ├── ScrollArchitectureScene.tsx   # Scroll-synchronized Three.js three-layer pipeline visualization
        │   ├── ScrollVerificationChapter.tsx # Sticky scroll-driven chapter controller paired with ScrollArchitectureScene
        │   ├── StatusBadge.tsx               # Accessible AI review status pill (Verified, Correction Suggested, Needs Review, Pending)
        │   ├── SubjectSelect.tsx             # Grouped <optgroup> selector for the 14 MAKAUT subjects
        │   ├── ToastProvider.tsx             # Global accessible toast notification context & UI stack
        │   ├── TypeMotion.tsx                # Masked word-reveal headlines, animated stat counters, underline nav links
        │   └── WorkspaceMotion.tsx           # Page transitions, animated KPI stat tiles, category tabs, coverage bar charts
        └── lib/
            ├── api.ts                        # Typed fetch/XHR API client attaching Firebase Bearer tokens, 401 refresh retry, downloads
            ├── firebase.ts                   # Modular Firebase Web App & Auth initialization + friendly auth error mapper
            ├── subjects.ts                   # Shared TypeScript interfaces (StudentProfile, NoteContribution, AiReview) & fallback catalog
            └── utils.ts                      # Classname merge helper, byte/date formatters, and Blob file download helper
```

---

## Environment Variables

### Backend (`backend/.env`)

| Variable | Default | Purpose |
|---|---|---|
| `PORT` | `8000` | HTTP port for Uvicorn |
| `FIREBASE_PROJECT_ID` | `batchnotes-c3d9f` | Expected `aud` / `iss` when verifying Firebase ID tokens |
| `CORS_ORIGINS` | `*` | Comma-separated allowed frontend origins (e.g. `http://localhost:3000,https://batch-notes.vercel.app`) |
| `DATABASE_URL` | _(unset)_ | PostgreSQL connection string (`psycopg`); uses local SQLite `backend/data/batchnotes.db` when unset |
| `GEMINI_API_KEY` | _(unset)_ | Enables live Gemini verification & synthesis via `x-goog-api-key` |
| `GEMINI_MODEL` | `gemini-3.8-flash` | Configurable Gemini model ID (also supports e.g. `gemini-3.5-flash-lite`) |
| `OPENAI_API_KEY` | _(unset)_ | Enables OpenAI (`gpt-4o-mini`) verification & synthesis when `GEMINI_API_KEY` is unset |
| `BATCHNOTES_BACKEND_DIR` | `./backend` | Overrides root directory used for SQLite `data/` and local `uploads/` |
| `HF_S3_ENDPOINT` | `https://sam-r1ddha02.s3.hf.co` | Optional Hugging Face S3-compatible bucket endpoint for PDF storage |
| `HF_S3_BUCKET` | _(unset)_ | Bucket name enabling `hf://` PDF object storage when paired with `HF_S3_ACCESS_KEY` / `HF_S3_SECRET_KEY` |
| `HF_S3_REGION` | `us-east-1` | Region name for the S3 client |
| `HF_S3_ACCESS_KEY` | _(unset)_ | S3 access key for Hugging Face bucket storage |
| `HF_S3_SECRET_KEY` | _(unset)_ | S3 secret key for Hugging Face bucket storage |

### Frontend (`frontend/.env.local`)

| Variable | Default | Purpose |
|---|---|---|
| `BACKEND_URL` | `http://127.0.0.1:8000` | Server-side Next.js rewrite destination for `/api/v1/*` |
| `NEXT_PUBLIC_API_BASE_URL` | `https://batchnotes-1.onrender.com/api/v1` | Browser API base URL (set to `/api/v1` for local dev proxy or same-origin deployment rewrites) |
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
- `CORS_ORIGINS=https://YOUR-FRONTEND-DOMAIN` (comma-separated exact origins, e.g. `https://batch-notes.vercel.app,http://localhost:3000`).
- `GEMINI_API_KEY` / `GEMINI_MODEL` (optional; enable live Gemini verification).
- `OPENAI_API_KEY` (optional fallback if `GEMINI_API_KEY` is unset).
- `DATABASE_URL` and `HF_S3_*` (optional; strongly recommended for production persistence across redeploys).

Do not put AI or storage secrets in any `NEXT_PUBLIC_*` frontend variable.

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
| `GET /api/v1/ai/status` | Public | Reports active AI provider (`gemini`, `openai`, or heuristic) & configured model |
| `GET /api/v1/auth/me` | Auth | Fetches current student profile & onboarding status |
| `PUT /api/v1/auth/me` | Auth | Creates or updates student profile (`409` on duplicate Student ID) |
| `GET /api/v1/notes/stats` | Auth | Aggregate counts across subjects, sections (`CSE 1–5`), and AI statuses |
| `GET /api/v1/notes` | Auth | Searches/filters contributions (omits full extracted text for fast lists) |
| `POST /api/v1/notes` | Auth | Uploads `.pdf` (`<= 25 MB`), validates header, and extracts text via PyMuPDF |
| `GET /api/v1/notes/{id}` | Auth | Fetches full contribution detail & extracted preview |
| `PATCH /api/v1/notes/{id}` | Owner | Edits note metadata (`403` for non-contributors) |
| `GET /api/v1/notes/{id}/download` | Auth | Streams original preserved PDF file (`attachment` or `inline` preview) |
| `DELETE /api/v1/notes/{id}` | Owner | Permanently removes contribution & stored PDF (`403` for non-contributors) |
| `POST /api/v1/ai/analyze` | Auth | Runs AI verification/rectification against source content |
| `POST /api/v1/ai/synthesize` | Auth | Generates cross-section (`CSE 1`–`CSE 5`) module Markdown study guide |

---

## Deployment Summary

- **Backend (Render / Docker):** Deploy via [render.yaml](render.yaml) and [Dockerfile](Dockerfile). Health check runs at `/api/v1/health`.
- **Frontend (Vercel):** Uses [frontend/vercel.json](frontend/vercel.json) to rewrite `/api/*` requests to `https://batchnotes-1.onrender.com/api/:path*`. Optionally set `NEXT_PUBLIC_API_BASE_URL=/api/v1` in Vercel to route browser requests cleanly through this same-origin rewrite.
- **Frontend (Netlify):** Uses [netlify.toml](netlify.toml) (`STATIC_EXPORT=true` publishing `frontend/out` and proxying `/api/v1/*` to Render).

## License

See [LICENSE](LICENSE).
