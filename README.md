# BatchNotes — Segregated Frontend & Java 21 Backend

**One department. Five sections (CSE 1–CSE 5). AI-verified topic notes.**

## Folder Structure

```text
batchnotes-frontend/
├── frontend/                   # Multi-page Minimal Academic frontend (HTML/CSS/JS)
│   ├── index.html              # Auth gateway (Google onboarding & Email/Password register/login)
│   ├── complete-profile.html   # Mandatory post-Google Student ID & Section (CSE 1–5) step
│   ├── dashboard.html          # Overview dashboard
│   ├── library.html            # Searchable/filterable Notes Library + PDF download
│   ├── contribute.html         # Collaborative PDF upload portal (any student CSE 1–5)
│   ├── ai-desk.html            # AI Study Desk (verification, rectification & module synthesis)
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
│   ├── data/                   # Persistent JSON stores (users.json, sessions.json, notes.json)
│   └── uploads/                # Uploaded PDFs organized by subject/module/section
├── legacy-unused/              # Archived leftover files from earlier single-page starter
└── run-backend.bat             # One-click Windows compile & run launcher
```

## Quick Start (Windows)

1. Double-click `run-backend.bat` (or run from PowerShell):
   ```powershell
   .\run-backend.bat
   ```
2. Open **http://localhost:8080/** in your browser.
   The Java server serves both the segregated `frontend/` pages and the `/api/v1/*` REST API on port `8080`.

### Optional: Live AI Verification (`GEMINI_API_KEY` or `OPENAI_API_KEY`)
Without an API key, `AiAnalysisService` runs server-side text inspection/previews on extracted PDF text and snippets. To enable live LLM verification and topic synthesis, set an environment variable before running `run-backend.bat`:
```powershell
$env:GEMINI_API_KEY="your-key-here"
.\run-backend.bat
```
(Or `$env:OPENAI_API_KEY="your-key-here"`.) Keys stay strictly on the Java backend.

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
