# BatchNotes

Collaborative academic study-notes hub for **CSE sections 1–5** (`CSE 1` through `CSE 5`) covering the **14 MAKAUT First-Year (2026–27)** courses. Built with **Next.js (App Router, TypeScript, Tailwind CSS, Three.js, Motion)** on the frontend and **Python (FastAPI, SQLite, PyMuPDF)** on the backend.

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

## Features & Capabilities

### Student Experience & UI (`frontend/`)
- **Interactive 3D & Motion Architecture:** Landing page pairs `Three.js` WebGL scenes (`HeroScene`, `ScrollArchitectureScene`) with `Motion` (`motion/react`) scroll choreography, kinetic masked typography (`TypeMotion`), 3D perspective course cards, and light/dark themes.
- **Self-Hosted Variable Typography:** Bundles `Rethink Sans`, `Figtree`, and `JetBrains Mono` locally in `frontend/src/app/fonts/` via `next/font/local` so CI/offline builds never depend on Google Fonts network access.
- **Command Quick Jump (`Ctrl+K` / `⌘K`):** `CommandPalette` in `AppShell` lets students jump directly to any workspace route or any of the 14 courses.
- **Authenticated Workspace Routes:**
  - `/` — Landing showcase, 3D curriculum/pipeline explorers, inline auth section, and modal sign-in/registration drawer (`AuthModal`, `AuthCard`)
  - `/complete-profile` — Onboarding flow requiring a globally unique uppercase Student ID (min 3 chars) and Section (`CSE 1`–`CSE 5`)
  - `/dashboard` — Real-time stats, core theory grid, recent uploads, and animated `CSE 1`–`CSE 5` section coverage bars
  - `/library` — Debounced search with stale-request cancellation, subject/module/section/AI-status filters, authenticated in-app PDF preview modal (`PdfPreviewModal`), PDF download, and contributor-only edit/delete
  - `/contribute` — Subject + dynamic module/experiment picker, accessible drag-and-drop `.pdf` uploader (`FileDropzone`, max 25 MB), and key excerpt helper
  - `/ai-desk` — Side-by-side comparison of unmodified original submission vs. AI verification outcome, `.md` download, and cross-section (`CSE 1`–`CSE 5`) module synthesis map
  - `/subjects` — Category-tabbed catalog across all 14 MAKAUT courses and per-module syllabus table
  - `/profile` — Update name/Student ID/section, inspect personal upload history, and export JSON backup

### Identity, Storage & AI Backend (`backend/`)
- **Firebase Auth + Server Verification:** Modular Firebase Auth (`Email/Password` + `Google`) on the client with automatic Firebase user rollback if registration fails server validation; FastAPI verifies `Authorization: Bearer <token>` signatures against Google X.509 certificates in `auth.py`.
- **SQLite Persistence & Safe File Storage:** Enforces unique uppercase Student IDs (`409 Conflict` on duplicates), validates uploads by `.pdf` extension, 25 MB limit, and `%PDF-` magic header, stores sanitized PDFs under `backend/uploads/`, and extracts full text with **PyMuPDF (`fitz`)**.
- **Non-Blocking Async AI Verification & Synthesis:** Uses `httpx` asynchronously with `GEMINI_API_KEY` (`gemini-2.0-flash` via `x-goog-api-key`) or `OPENAI_API_KEY` (`gpt-4o-mini`). When keys are unset or upstream calls fail, returns structured server-heuristic previews and explicit warnings while preserving original PDFs unmodified.

### MAKAUT First-Year (2026–27) Curriculum (14 Courses)
- **Theory (5):** Mathematics – I (`26-BS-M101`), Physics (`26-BS-PH101`), Chemistry (`26-BS-CH101`), Basic Electrical and Electronics Engineering (`26-ES-EE101`), English for Communication Skills (`26-AEC-101`).
- **Practical / Lab (5):** Physics Lab (`26-BS-PH191`), Chemistry Lab (`26-BS-CH191`), BEEE Lab (`26-ES-EE191`), Engineering Graphics and Design (`26-ES-ME191`), Workshop Practice (`26-ES-ME192`).
- **Mandatory (Non-Credit) (2):** Indian Constitution (`26-MC-181`), Indian Knowledge System (`26-MC-182`).
- **Sessional (2):** NCC / NSS / Yoga and Sports (`26-VAC-181`), Skill Enhancement Course — MOOCs / Skills (`26-SEC-181`).

## Quick Start (Local Development)

### Windows One-Click Launcher

Run **`start-batchnotes.bat`** (double-click or `.\start-batchnotes.bat` in PowerShell). It bootstraps `backend/.venv` and `frontend/node_modules` if needed, starts FastAPI on `:8000` and Next.js on `:3000`, and opens `http://localhost:3000`.

### 1. Python FastAPI Backend

```bash
cd backend
cp .env.example .env   # set FIREBASE_PROJECT_ID and optional GEMINI_API_KEY / OPENAI_API_KEY
python -m venv .venv
# Windows: .venv\Scripts\activate  |  macOS/Linux: source .venv/bin/activate
pip install -r requirements.txt
uvicorn app.main:app --reload --port 8000
```

Run backend tests:

```bash
cd backend
pytest tests -v
```

### 2. Next.js Frontend

```bash
cd frontend
cp .env.example .env.local   # fill in NEXT_PUBLIC_FIREBASE_* values
npm install
npm run dev
```

Open `http://localhost:3000/`. In local development, `frontend/next.config.ts` proxies `/api/v1/*` to `BACKEND_URL` (`http://127.0.0.1:8000` by default).

Verify types and production build:

```bash
cd frontend
npm run typecheck
npm run build
```

## Project Structure

```text
batchnotes/
├── frontend/
│   ├── src/app/               # App Router routes (/, /complete-profile, /dashboard, /library, /contribute, /ai-desk, /subjects, /profile)
│   │   ├── fonts/             # Self-hosted RethinkSans, Figtree, and JetBrainsMono variable .woff2 files
│   │   ├── globals.css
│   │   └── layout.tsx
│   ├── src/components/        # AppShell, AuthCard, AuthContext, AuthModal, CommandPalette, ConfirmDialog,
│   │                          # FileDropzone, FormErrorSummary, HeroScene, LandingSections, MotionRoot,
│   │                          # PdfPreviewModal, ScrollArchitectureScene, ScrollVerificationChapter,
│   │                          # StatusBadge, SubjectSelect, ToastProvider, TypeMotion, WorkspaceMotion
│   ├── src/lib/               # api.ts, firebase.ts, subjects.ts, utils.ts
│   ├── next.config.ts
│   ├── vercel.json            # Vercel API rewrite (/api/* -> Render backend)
│   └── package.json
├── backend/
│   ├── app/                   # main.py, config.py, auth.py, db.py, pdf_utils.py, ai.py, subjects.py
│   ├── tests/test_api.py
│   ├── requirements.txt
│   └── pytest.ini
├── start-batchnotes.bat       # Windows one-click frontend + backend launcher
├── Dockerfile                 # FastAPI container build
├── render.yaml                # Render Docker web service config
└── netlify.toml               # Netlify static-export config & /api/v1/* proxy
```

## Environment Variables

### Backend (`backend/.env`)

| Variable | Default | Purpose |
|---|---|---|
| `PORT` | `8000` | HTTP port for Uvicorn |
| `FIREBASE_PROJECT_ID` | `batchnotes-c3d9f` | Expected `aud` / `iss` when verifying Firebase ID tokens |
| `CORS_ORIGINS` | `*` | Comma-separated allowed frontend origins |
| `GEMINI_API_KEY` | _(unset)_ | Enables live Gemini (`gemini-2.0-flash`) verification & synthesis |
| `OPENAI_API_KEY` | _(unset)_ | Enables OpenAI (`gpt-4o-mini`) verification & synthesis if Gemini is unset |
| `BATCHNOTES_BACKEND_DIR` | `./backend` | Overrides location of `data/` and `uploads/` |

### Frontend (`frontend/.env.local`)

| Variable | Default | Purpose |
|---|---|---|
| `BACKEND_URL` | `http://127.0.0.1:8000` | Server-side Next.js rewrite destination for `/api/v1/*` |
| `NEXT_PUBLIC_API_BASE_URL` | `/api/v1` | Optional direct browser API base URL |
| `NEXT_PUBLIC_FIREBASE_*` | `batchnotes-c3d9f` defaults | Firebase Web SDK client credentials (`NEXT_PUBLIC_FIREBASE_API_KEY` required at runtime) |

## Deploying the Backend on Render

The repository includes a root-level `Dockerfile` and `render.yaml`. Create a Render **Web Service** from this repository and select **Docker** (or use the Blueprint flow to read `render.yaml`). Keep the Docker build context at the repository root because the Dockerfile copies files from `backend/`.

After deployment, test these public URLs:

- `https://YOUR-SERVICE.onrender.com/` — returns a small JSON welcome response.
- `https://YOUR-SERVICE.onrender.com/api/v1/health` — Render health check; should return `ok: true` and `storageReady: true`.
- `https://YOUR-SERVICE.onrender.com/docs` — FastAPI interactive API documentation.

A browser showing `{"detail":"Not Found"}` at the root URL previously meant that the API had no `/` route; it did not, by itself, prove that the container deployment had failed. Use the health URL and Render deploy logs to distinguish a route-level 404 from a failed build or startup.

### Required Render environment variables

- `FIREBASE_PROJECT_ID=batchnotes-c3d9f` (must match the Firebase project used by the frontend).
- `CORS_ORIGINS=https://YOUR-FRONTEND-DOMAIN` (comma-separated exact origins if there are multiple).
- `GEMINI_API_KEY` (optional; add a secret value to enable Gemini).
- `OPENAI_API_KEY` (optional; used if Gemini is not configured).

Do not put AI provider keys in any `NEXT_PUBLIC_*` frontend variable.

### Connect the deployed frontend

For a Vercel deployment, set the server-side environment variable `BACKEND_URL=https://YOUR-SERVICE.onrender.com` and redeploy the frontend. The Next.js rewrite forwards `/api/v1/*` requests to Render.

For the static Netlify deployment configured by `netlify.toml`, the existing `/api/v1/*` redirect proxies requests to `https://batchnotes.onrender.com`. If your Render service has a different hostname, update that target in `netlify.toml` before deploying. Alternatively, set `NEXT_PUBLIC_API_BASE_URL=https://YOUR-SERVICE.onrender.com/api/v1` and add the frontend origin to Render's `CORS_ORIGINS`.

### Important: persistent data

The current backend stores SQLite and uploaded PDFs on the local filesystem. Render's free web-service filesystem is ephemeral: a redeploy, restart, or instance replacement can erase this data. Do not treat this configuration as production-safe for real student contributions. Before relying on it, attach a persistent disk on a paid Render plan and set `BATCHNOTES_BACKEND_DIR` to its mount path (for example `/var/data`), or migrate the database to managed PostgreSQL and uploaded originals to object storage. The app currently uses SQLite, so a persistent disk is the minimal short-term preservation option; it is not a multi-instance scaling solution.

## API Endpoints

Protected endpoints require `Authorization: Bearer <firebase-id-token>`.

| Method & Path | Access | Purpose |
|---|---|---|
| `GET /api/v1/health` | Public | Backend health & status check |
| `GET /api/v1/subjects` | Public | Returns all 14 MAKAUT First-Year courses & modules |
| `GET /api/v1/ai/status` | Public | Reports active AI provider / heuristic fallback mode |
| `GET /api/v1/auth/me` | Auth | Fetches current student profile |
| `PUT /api/v1/auth/me` | Auth | Creates or updates student profile (`409` on duplicate Student ID) |
| `GET /api/v1/notes/stats` | Auth | Aggregate counts across subjects, sections (`CSE 1–5`), and AI statuses |
| `GET /api/v1/notes` | Auth | Searches/filters contributions (omits full extracted text for fast lists) |
| `POST /api/v1/notes` | Auth | Uploads `.pdf` (`<= 25 MB`), validates header, and extracts text via PyMuPDF |
| `GET /api/v1/notes/{id}` | Auth | Fetches full contribution detail & extracted preview |
| `PATCH /api/v1/notes/{id}` | Owner | Edits note metadata (`403` for non-contributors) |
| `GET /api/v1/notes/{id}/download` | Auth | Streams original preserved PDF file (`attachment` or `inline` preview) |
| `DELETE /api/v1/notes/{id}` | Owner | Permanently removes contribution & PDF file (`403` for non-contributors) |
| `POST /api/v1/ai/analyze` | Auth | Runs AI verification/rectification against source content |
| `POST /api/v1/ai/synthesize` | Auth | Generates cross-section (`CSE 1`–`CSE 5`) module Markdown study guide |

## Deployment

- **Backend (Render / Docker):** Deploy via [render.yaml](render.yaml) and [Dockerfile](Dockerfile). Health check runs at `/api/v1/health`; configure `GEMINI_API_KEY` / `OPENAI_API_KEY`, `FIREBASE_PROJECT_ID`, and `CORS_ORIGINS` in environment variables.
- **Frontend (Vercel):** Uses [frontend/vercel.json](frontend/vercel.json) to rewrite `/api/*` requests to `https://batchnotes-1.onrender.com/api/:path*`.
- **Frontend (Netlify):** Uses [netlify.toml](netlify.toml) (`STATIC_EXPORT=true` publishing `frontend/out` and proxying `/api/v1/*` to Render).

## License

See [LICENSE](LICENSE).
