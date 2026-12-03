# BatchNotes — CSE Collaborative Academic Hub

BatchNotes is a multi-page academic collaboration app for CSE sections 1–5. The frontend uses HTML, CSS and vanilla JavaScript. The optional Java 21 backend provides notes, PDF upload/download, subject and AI endpoints.

## Project structure

```text
BatchNotes/
├── frontend/                  # The only website frontend; Netlify publishes this folder
│   ├── index.html             # Firebase email/password + Google sign-in
│   ├── complete-profile.html  # Student ID and CSE section onboarding
│   ├── dashboard.html
│   ├── library.html
│   ├── contribute.html
│   ├── ai-desk.html
│   ├── subjects.html
│   ├── profile.html
│   ├── architecture.html
│   ├── css/styles.css
│   └── js/
│       ├── layout.js
│       ├── services/
│       │   ├── firebase-config.js
│       │   ├── auth.js
│       │   ├── api.js
│       │   └── data.js
│       └── pages/
├── backend/                   # Optional Java 21 REST API
├── Dockerfile
├── render.yaml
├── netlify.toml               # Netlify publishes frontend/
└── run-backend.bat
```

There is deliberately one canonical frontend directory: `frontend/`. Root-level compatibility pages now redirect into `frontend/`; they no longer contain the old Google prototype. Netlify is explicitly configured to publish only `frontend/`.

## Authentication — current phase

Firebase Authentication is configured for the Firebase project `batchnotes-c3d9f`.

Implemented in the frontend:
- Email/password account registration and sign-in.
- Google popup sign-in using Firebase Authentication (not the old local Google prototype).
- Firebase-managed authentication session.
- First-time profile completion requiring Student ID and section CSE 1–5.
- Protected page redirects and sign-out.
- Student profile details temporarily stored in browser `localStorage`.
- Local duplicate Student ID check (only within the current browser).

**Important limitations of this phase:**
- Student ID, section and profile edits are local to one browser/device. They are not authoritative and do not sync across devices.
- Firebase Authentication is the identity provider for the frontend.
- The Java backend still uses its own legacy session-token authentication. It does not yet verify Firebase ID tokens. Do not treat localStorage profile values or Firebase client-side checks as backend authorization.
- Notes, uploads, downloads and AI endpoints require the Java backend and its own session authorization. The separate Firebase-to-Java token verification/linking phase has not been implemented yet.
- Netlify hosts the static frontend only; it does not run the Java backend.

## Firebase Console setup

In Firebase Console for `batchnotes-c3d9f`:

1. Open **Authentication → Sign-in method**.
2. Enable **Email/Password**.
3. Enable **Google**.
4. Open **Authentication → Settings → Authorized domains**.
5. Add `localhost` for local development and your Netlify custom/default domain for production.

The Firebase browser config is public client configuration. Never place Firebase service-account private keys or Admin SDK credentials in frontend files.

The Firebase compat SDK 11.10.0 is loaded from Google's CDN. Keep the SDK scripts before `firebase-config.js`, `auth.js`, `api.js`, `data.js`, and page scripts in that order.

## Deploy the frontend to Netlify

The root `netlify.toml` sets the publish directory to `frontend`; no build command is required.

1. Push the repository to GitHub.
2. In Netlify, import the GitHub repository.
3. Netlify should detect the `netlify.toml` settings. Confirm **Publish directory = `frontend`**.
4. Deploy.
5. Add the deployed Netlify domain under Firebase Authentication → Authorized domains.
6. Test Google sign-in and email/password registration on the deployed HTTPS site.

Do not set the publish directory to `.` or the repository root. That would publish the wrong project files.

## Run the full Java app locally

On Windows, run `run-backend.bat` from the repository root and open `http://localhost:8080/`. The Java server serves `frontend/` and the `/api/v1/*` endpoints.

The backend can also be deployed using the included Dockerfile and Render blueprint. Netlify and Render are separate deployments: Netlify serves static pages; Render runs the Java API.

## Backend API connection status

The frontend API transport is in `frontend/js/services/api.js`. It supports a configurable API base URL and gracefully reports backend failures. The backend currently expects its own legacy session token; Firebase ID tokens are intentionally **not** sent as legacy tokens. Consequently, backend-protected notes and AI actions are not fully connected to Firebase accounts yet.

For local Java serving on port 8080, the API base defaults to the same origin at `/api/v1`. If the backend is hosted separately, set `window.BATCHNOTES_API_BASE_URL` before `firebase-config.js` loads on each page to the backend API base URL (for example, `https://YOUR-BACKEND.example.com/api/v1`). Configure CORS on the backend for the frontend domain. This sets the API location only; it does not solve backend authentication.

## Optional AI provider keys

Set `GEMINI_API_KEY` or `OPENAI_API_KEY` as backend environment variables. Keep these keys on the backend only.

## API endpoints

- `GET /api/v1/health`
- `POST /api/v1/auth/register`
- `POST /api/v1/auth/login`
- `POST /api/v1/auth/google`
- `POST /api/v1/auth/complete-profile`
- `GET /api/v1/auth/me`
- `PUT /api/v1/auth/me`
- `POST /api/v1/auth/logout`
- `GET /api/v1/subjects`
- `GET /api/v1/notes`
- `GET /api/v1/notes/stats`
- `POST /api/v1/notes` (multipart PDF upload)
- `GET /api/v1/notes/{id}`
- `GET /api/v1/notes/{id}/download`
- `DELETE /api/v1/notes/{id}`
- `POST /api/v1/ai/analyze`
- `POST /api/v1/ai/synthesize`
- `GET /api/v1/ai/status`
