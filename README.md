# BatchNotes

Collaborative study-notes hub for **CSE sections 1–5**. Students sign in with Firebase, upload PDF lecture notes organized by subject and syllabus module, search across sections, and run backend AI verification and module synthesis.

Zero external dependencies on both sides: vanilla HTML/CSS/JS on the frontend and a standard-library **Java 21** HTTP server (`com.sun.net.httpserver`) on the backend.

## Features

- **Firebase Auth + Verified Backend Profiles:** Email/password and Google sign-in via Firebase Authentication (`batchnotes-c3d9f`), paired with server-side RS256 Firebase ID token verification and globally unique Student ID enforcement across `CSE 1`–`CSE 5`.
- **PDF Upload & Text Extraction:** Multipart PDF uploads (up to 25 MB) stored on disk under `backend/uploads/`, with pure-Java uncompressed and `FlateDecode` text extraction.
- **Library Search & Stats:** Filter notes by keyword, all 14 MAKAUT First-Year (2026) Theory, Practical/Lab, Mandatory, and Sessional courses (`26-BS-M101`, `26-BS-PH101`, `26-BS-CH101`, `26-ES-EE101`, `26-AEC-101`, labs, and sessional/mandatory courses), module/experiment, section, and AI status.
- **AI Study Desk:** Verifies note accuracy and synthesizes cross-section module study guides using **Gemini** (`GEMINI_API_KEY`) or **OpenAI** (`OPENAI_API_KEY`), with a deterministic server heuristic fallback when no AI key is configured. Original PDFs are always preserved unmodified.

## Quick Start

### Windows

```bat
run-backend.bat
```

Then open `http://localhost:8080/`.

### macOS / Linux (or manual Windows)

```bash
mkdir -p backend/out
find backend/src -name "*.java" > sources.txt
javac -encoding UTF-8 -d backend/out @sources.txt
rm sources.txt
java -cp backend/out com.batchnotes.BatchNotesServer
```

### Run Backend Self-Test

```bash
mkdir -p /tmp/bn-test
javac -encoding UTF-8 -d /tmp/bn-test $(find backend/src backend/test -name "*.java")
java -cp /tmp/bn-test com.batchnotes.BackendSelfTest
```

## Project Structure

```text
batchnotes/
├── frontend/                  # Static web app (published by Netlify & served by Java)
│   ├── index.html             # Firebase email/password + Google sign-in
│   ├── complete-profile.html  # First-time Student ID & CSE section onboarding
│   ├── dashboard.html         # Overview stats & recent notes
│   ├── library.html           # Search, filter, download, and delete notes
│   ├── contribute.html        # Multipart PDF upload
│   ├── ai-desk.html           # AI note verification & module synthesis
│   ├── subjects.html          # Syllabus breakdown (Modules 1–5)
│   ├── profile.html           # Student profile editor & JSON export
│   ├── css/styles.css
│   └── js/
│       ├── layout.js          # App shell, navigation, toasts, download helper
│       ├── services/          # firebase-config.js, auth.js, api.js, data.js
│       └── pages/             # Per-page controllers
├── backend/
│   ├── src/com/batchnotes/
│   │   ├── BatchNotesServer.java
│   │   ├── config/AppConfig.java
│   │   ├── http/              # AuthHandler, NoteHandler, SubjectHandler, AiHandler, StaticFileHandler, HttpSupport
│   │   ├── model/             # Student, NoteContribution, Subject, ModuleInfo, AiReview
│   │   ├── service/           # AuthService, NoteService, AiAnalysisService
│   │   ├── store/             # FileDataStore (atomic JSON writes + PDF disk storage)
│   │   └── util/              # JsonUtil, MultipartUtil, PdfTextExtractor
│   └── test/com/batchnotes/BackendSelfTest.java
├── Dockerfile                 # Container build for Java backend + frontend
├── render.yaml                # Render web service blueprint
├── netlify.toml               # Netlify static publish (frontend/) + /api/v1/* proxy
└── run-backend.bat            # Windows compile & launch script
```

## Configuration

### Backend Environment Variables

| Variable | Default | Purpose |
|---|---|---|
| `PORT` | `8080` | HTTP port for the Java server |
| `FIREBASE_PROJECT_ID` | `batchnotes-c3d9f` | Expected `aud`/`iss` when verifying Firebase ID tokens |
| `GEMINI_API_KEY` | _(unset)_ | Enables live Gemini analysis & synthesis (`gemini-2.0-flash`) |
| `OPENAI_API_KEY` | _(unset)_ | Enables live OpenAI analysis & synthesis (`gpt-4o-mini`) if `GEMINI_API_KEY` is unset |
| `BATCHNOTES_BACKEND_DIR` | `./backend` | Overrides location of `data/` and `uploads/` |
| `BATCHNOTES_FRONTEND_DIR` | `./frontend` | Overrides location of static frontend assets |

### Firebase Console Setup

In Firebase Console for `batchnotes-c3d9f`:

1. Enable **Email/Password** and **Google** under **Authentication → Sign-in method**.
2. Add `localhost` and your production domain under **Authentication → Settings → Authorized domains**.
3. Keep the script load order in every HTML page: Firebase compat SDK `11.10.0` → `firebase-config.js` → `auth.js` → `api.js` → `data.js` → `layout.js` → page script.

## Deployment

- **Backend (Render / Docker):** Deploy via `Dockerfile` and `render.yaml` (`GET /api/v1/health` health check). Note that Render's free tier uses an ephemeral filesystem unless backed by persistent disk for `backend/data/` and `backend/uploads/`.
- **Frontend (Netlify):** `netlify.toml` publishes `frontend/` with no build step and proxies `/api/v1/*` to `https://batchnotes.onrender.com/api/v1/:splat`. Update the target URL in `netlify.toml` (or set `window.BATCHNOTES_API_BASE_URL` before `firebase-config.js`) if your backend hostname differs.

## API Reference

Protected endpoints require `Authorization: Bearer <firebase-id-token>`.

| Method & Path | Auth | Description |
|---|---|---|
| `GET /api/v1/health` | Public | Server status and AI configuration flag |
| `GET /api/v1/subjects` | Public | List subjects and Modules 1–5 |
| `GET /api/v1/auth/me` | Bearer | Current student profile and `needsProfileCompletion` flag |
| `PUT /api/v1/auth/me` | Bearer | Create/update `fullName`, `studentId` (unique), and `section` |
| `GET /api/v1/notes` | Bearer | List/filter notes (`query`, `subjectId`, `section`, `module`, `aiStatus`, `contributorId`) |
| `GET /api/v1/notes/stats` | Bearer | Counts by status, subject, and section |
| `POST /api/v1/notes` | Bearer | Upload a PDF contribution (`multipart/form-data` or base64 JSON) |
| `GET /api/v1/notes/{id}` | Bearer | Full note details including `extractedPdfText` |
| `GET /api/v1/notes/{id}/download` | Bearer | Download original PDF |
| `DELETE /api/v1/notes/{id}` | Bearer | Delete note and PDF (contributor only) |
| `GET /api/v1/ai/status` | Public | Active AI provider (`gemini`, `openai`, or `server-heuristic-preview`) |
| `POST /api/v1/ai/analyze` | Bearer | Run AI verification on `{ noteId }` |
| `POST /api/v1/ai/synthesize` | Bearer | Synthesize Markdown guide for `{ subjectId, moduleNumber }` |

## License

See [LICENSE](LICENSE).
