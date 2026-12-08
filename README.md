# BatchNotes

Collaborative study-notes hub for **CSE sections 1–5**, built with **Next.js (App Router, TypeScript, Tailwind CSS)** on the frontend and **Python (FastAPI + SQLite + PyMuPDF)** on the backend.

## Stack & Features

- **Next.js Frontend (`frontend/`):** App Router with TypeScript, Tailwind CSS v4, `lucide-react` icons, and Firebase modular Auth (`Email/Password` + `Google` sign-in), styled around a clean Swiss Modernism academic theme with light/dark mode support.
- **FastAPI Backend (`backend/`):** Verifies Firebase RS256 ID tokens against Google's X.509 certificates, stores student profiles & note metadata in SQLite (`backend/data/batchnotes.db`) with unique Student ID enforcement, saves PDFs under `backend/uploads/`, and extracts text using **PyMuPDF**.
- **MAKAUT 2026 Syllabus:** All 14 First-Year courses (`Theory`, `Practical / Lab`, `Mandatory (Non-Credit)`, and `Sessional`) with module/experiment filtering.
- **AI Study Desk:** Non-blocking async Gemini (`GEMINI_API_KEY` via `x-goog-api-key`) or OpenAI (`OPENAI_API_KEY`) verification and cross-section module synthesis, with heuristic fallback and original PDF preservation.

## Quick Start (Local Development)

### Windows (One-Click)

Double-click **`start-batchnotes.bat`** (or run `.\start-batchnotes.bat` in PowerShell). It sets up `.venv` / `node_modules` if missing, launches both FastAPI (`:8000`) and Next.js (`:3000`), and opens `http://localhost:3000`.

### 1. Python FastAPI Backend

```bash
cd backend
cp .env.example .env   # then set FIREBASE_PROJECT_ID (and optional GEMINI_API_KEY / OPENAI_API_KEY)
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
cp .env.example .env.local   # fill in your NEXT_PUBLIC_FIREBASE_* config
npm install
npm run dev
```

Open `http://localhost:3000/`. By default, `frontend/next.config.ts` proxies `/api/v1/*` to `http://127.0.0.1:8000` (override with `BACKEND_URL` or `NEXT_PUBLIC_API_BASE_URL`).

Verify TypeScript & production build:

```bash
cd frontend
npm run typecheck
npm run build
```

## Project Structure

```text
batchnotes/
├── frontend/
│   ├── src/app/               # App Router pages (/, /complete-profile, /dashboard, /library, /contribute, /ai-desk, /subjects, /profile)
│   ├── src/components/        # AppShell, FileDropzone, AuthContext, ConfirmDialog, FormErrorSummary, StatusBadge, SubjectSelect, ToastProvider
│   ├── src/lib/               # firebase.ts, api.ts, subjects.ts, utils.ts
│   ├── next.config.ts
│   └── package.json
├── backend/
│   ├── app/                   # main.py, config.py, auth.py, db.py, pdf_utils.py, ai.py, subjects.py
│   ├── tests/test_api.py
│   ├── requirements.txt
│   └── pytest.ini
├── Dockerfile                 # FastAPI backend container
├── render.yaml                # Render backend deployment config
└── netlify.toml               # Netlify Next.js frontend config + /api/v1/* proxy
```

## Environment Variables

### Backend (`backend/`)

| Variable | Default | Purpose |
|---|---|---|
| `PORT` | `8000` | HTTP port for Uvicorn |
| `FIREBASE_PROJECT_ID` | `batchnotes-c3d9f` | Expected `aud` / `iss` when verifying Firebase ID tokens |
| `CORS_ORIGINS` | `*` | Comma-separated allowed frontend origins |
| `GEMINI_API_KEY` | _(unset)_ | Enables live Gemini verification & synthesis (`gemini-2.0-flash`) |
| `OPENAI_API_KEY` | _(unset)_ | Enables live OpenAI verification & synthesis (`gpt-4o-mini`) if Gemini key is unset |
| `BATCHNOTES_BACKEND_DIR` | `./backend` | Overrides location of `data/` and `uploads/` |

### Frontend (`frontend/`)

| Variable | Default | Purpose |
|---|---|---|
| `BACKEND_URL` | `http://127.0.0.1:8000` | Server rewrite target for `/api/v1/*` |
| `NEXT_PUBLIC_API_BASE_URL` | `/api/v1` | Direct browser API base URL if not proxied |
| `NEXT_PUBLIC_FIREBASE_*` | `batchnotes-c3d9f` values | Optional Firebase client overrides |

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

- `GET /api/v1/health` (public)
- `GET /api/v1/subjects` (public)
- `GET /api/v1/ai/status` (public)
- `GET /api/v1/auth/me`, `PUT /api/v1/auth/me`
- `GET /api/v1/notes`, `GET /api/v1/notes/stats`, `POST /api/v1/notes`
- `GET /api/v1/notes/{id}`, `GET /api/v1/notes/{id}/download`, `DELETE /api/v1/notes/{id}`
- `POST /api/v1/ai/analyze`, `POST /api/v1/ai/synthesize`

## License

See [LICENSE](LICENSE).
