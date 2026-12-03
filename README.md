# BatchNotes — Segregated Frontend & Java 21 Backend

**One department. Five sections (CSE 1–CSE 5). AI-verified topic notes.**

## Folder Structure

```text
BatchNotes/
├── frontend/                   # Multi-page Minimal Academic frontend (HTML/CSS/JS)
│   ├── index.html              # Auth gateway (Google onboarding & Email/Password register/login)
│   ├── complete-profile.html   # Mandatory post-Google Student ID & Section (CSE 1–5) step
│   ├── dashboard.html          # Overview dashboard
│   ├── library.html            # Searchable/filterable Notes Library + PDF download
│   ├── contribute.html         # Collaborative PDF upload portal (any student CSE 1–5)
│   ├── ai-desk.html            # AI Study Desk (verification, rectification, module synthesis & .md export)
│   ├── subjects.html           # Physics, Maths, English & BEE module explorer
│   ├── profile.html            # Profile editor & personal contribution history
│   ├── architecture.html       # System architecture & API blueprint
│   ├── css/styles.css
│   └── js/
│       ├── layout.js
│       ├── services/           # API adapters talking to /api/v1/*
│       └── pages/
├── backend/                    # Zero-dependency Java 21 backend
│   ├── src/com/batchnotes/
│   │   ├── BatchNotesServer.java
│   │   ├── config/AppConfig.java
│   │   ├── model/              # Student, SessionToken, Subject, ModuleInfo, NoteContribution, AiReview
│   │   ├── store/FileDataStore.java
│   │   ├── service/            # AuthService, NoteService, AiAnalysisService
│   │   ├── http/               # AuthHandler, SubjectHandler, NoteHandler, AiHandler, StaticFileHandler
│   │   └── util/               # JsonUtil, PasswordUtil, MultipartUtil, PdfTextExtractor
│   ├── test/com/batchnotes/BackendSelfTest.java
│   ├── data/                   # Persistent JSON stores (created at runtime)
│   └── uploads/                # Uploaded PDFs organized by subject/module/section
├── Dockerfile                  # Render / container build using Eclipse Temurin JDK 21
├── render.yaml                 # Render Blueprint config
├── .dockerignore
├── .gitignore
└── run-backend.bat             # One-click Windows compile & run launcher
```

## Quick Start (Local Windows)

1. Double-click `run-backend.bat` (or run `.\run-backend.bat` in PowerShell).
2. Open **http://localhost:8080/** in your browser.
   The Java server serves both the `frontend/` pages and the `/api/v1/*` REST API on port `8080`.

### Optional: Live AI Verification (`GEMINI_API_KEY` or `OPENAI_API_KEY`)
Without an API key, `AiAnalysisService` runs server-side text inspection/previews on extracted PDF text and snippets. Set an environment variable on the backend to enable live LLM verification and topic synthesis:
```powershell
$env:GEMINI_API_KEY="your-key-here"
.\run-backend.bat
```
(Or `$env:OPENAI_API_KEY="your-key-here"`.) API keys remain strictly on the backend.

## Hosting on Render

1. Push this repository to GitHub (`majumderkol54-lang/BatchNotes`).
2. In Render, click **New + -> Web Service** (or **New + -> Blueprint** to use `render.yaml`) and connect your repository.
3. Choose **Docker** runtime (uses the root `Dockerfile`) and health check path `/api/v1/health`.
4. Add optional environment variables `GEMINI_API_KEY` or `OPENAI_API_KEY`.
5. **Storage note:** Render's default container disk is ephemeral across restarts/redeploys. For persistent uploads and users on Render, either attach a **Render Persistent Disk** at `/var/data` with `BATCHNOTES_BACKEND_DIR=/var/data` (keeping `BATCHNOTES_FRONTEND_DIR=/app/frontend`), or migrate `FileDataStore` to Firebase Firestore + Storage / PostgreSQL.

## REST API Endpoints

- `GET /api/v1/health` — Server health & AI key status
- `POST /api/v1/auth/register` — Register with Name, Student ID, Section (`CSE 1`–`CSE 5`), Email, Password
- `POST /api/v1/auth/login` — Email/Password login
- `POST /api/v1/auth/google` — Google sign-in flow (`needsProfileCompletion` flag)
- `POST /api/v1/auth/complete-profile` — Mandatory post-Google Student ID & Section completion
- `GET /api/v1/auth/me` · `PUT /api/v1/auth/me` · `POST /api/v1/auth/logout`
- `GET /api/v1/subjects` — Department subjects & Modules 1–5
- `GET /api/v1/notes` · `GET /api/v1/notes/stats` · `POST /api/v1/notes` (multipart PDF upload)
- `GET /api/v1/notes/{id}` · `GET /api/v1/notes/{id}/download` · `DELETE /api/v1/notes/{id}`
- `POST /api/v1/ai/analyze` · `POST /api/v1/ai/synthesize` · `GET /api/v1/ai/status`
