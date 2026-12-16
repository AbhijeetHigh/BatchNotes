# BatchNotes Performance Baseline (Step 0)

**Branch:** `perf/load-time` (branched from `main` at `047bc76`)  
**Date:** 2026-12-16

---

## 1. Frontend Build (`STATIC_EXPORT=true npm --prefix frontend run build`)

- **Shared First Load JS:** `103 kB` (`chunks/1255` `46.4 kB`, `chunks/4bd1b696` `54.2 kB`, other `2.15 kB`)
- **Per-route First Load JS (`19/19` static pages):**

| Route | Route Size | First Load JS |
|---|---:|---:|
| `/` | 19.5 kB | 223 kB |
| `/_not-found` | 1 kB | 104 kB |
| `/account-deletion` | 2.35 kB | 156 kB |
| `/admin` | 7.39 kB | 161 kB |
| `/admin/audit` | 5.12 kB | 159 kB |
| `/admin/moderation` | 11.2 kB | 171 kB |
| `/admin/roles` | 8.14 kB | 162 kB |
| `/admin/users` | 10.8 kB | 168 kB |
| `/ai-desk` | 5.84 kB | 224 kB |
| `/complete-profile` | 3.63 kB | 158 kB |
| `/contribute` | 9.43 kB | 229 kB |
| `/dashboard` | 6.97 kB | 225 kB |
| `/library` | 6.43 kB | 230 kB |
| `/moderation` | 9 kB | 222 kB |
| `/privacy` | 2.35 kB | 156 kB |
| `/profile` | 5.07 kB | 223 kB |
| `/subjects` | 5.74 kB | 220 kB |

- **Lighthouse Mobile (`/`, `/library` — LCP, TBT, transfer size):** `UNMEASURED` (Chrome / Lighthouse CLI not installed in this environment).

---

## 2. Backend Import Time & Memory

Command: `.\backend\.venv\Scripts\python.exe -X importtime -c "import sys; sys.path.insert(0, 'backend'); import app.main"`  
**Process RSS after `app.main.create_app()`:** **`89.7 MB`**

Top 15 slowest cumulative imports:

| Module | Self (us) | Cumulative (us) |
|---|---:|---:|
| `app.main` | 196,489 | 4,222,771 |
| `fastapi` | 6,537 | 1,185,418 |
| `fastapi.applications` | 5,953 | 1,103,806 |
| `fastapi.routing` | 31,130 | 1,025,154 |
| `app.auth` | 10,890 | 860,356 |
| `cryptography.x509` | 3,763 | 780,588 |
| `app.object_storage` | 1,994 | 769,360 |
| `boto3` | 5,100 | 767,367 |
| `fastapi.params` | 7,154 | 713,475 |
| `cryptography.x509.certificate_transparency` | 3,885 | 655,211 |
| `cryptography.hazmat.bindings._rust` | 591,850 | 649,034 |
| `fastapi.exceptions` | 195,166 | 528,210 |
| `boto3.compat` | 2,430 | 474,824 |
| `s3transfer.manager` | 7,580 | 426,495 |
| `app.pdf_utils` | 3,883 | 355,029 |

- **Docker image size:** `UNMEASURED` (not built in Step 0).

---

## 3. Backend Endpoint Timings & Payload Sizes (500-Note Seeded SQLite DB)

Seeded 500 notes with ~9 KB `extracted_pdf_text` each; measured locally against `uvicorn` (`127.0.0.1`) with `curl.exe -w`:

| Case | HTTP | `time_total` | `size_download` (plain) | `size_download` (`Accept-Encoding: gzip`) |
|---|---:|---:|---:|---:|
| `/api/v1/health` | 200 | 0.0384s | 146 B | `UNMEASURED` (under min gzip size) |
| `/api/v1/auth/me` | 200 | 0.0122s | 703 B | `UNMEASURED` |
| `/api/v1/notes?limit=20` | 200 | 0.0155s | 16,548 B | 16,548 B (no gzip) |
| `/api/v1/notes?query=Calculus&limit=20` | 200 | 0.0163s | 16,548 B | 16,548 B (no gzip) |
| `/api/v1/notes?limit=200` | 200 | 0.0271s | 164,238 B | 164,238 B (no gzip) |

*Note: Plain and gzip download sizes are identical (`16,548 B` and `164,238 B`) because `GZipMiddleware` is not currently enabled on FastAPI.*

---

## 4. Verification of Known Findings

1. **`AuthContext.tsx` / `app/page.tsx`:** **Partially corrected** — `AuthContext.tsx` sets `loading=true` and awaits `fetchMe` (`/auth/me`), and `AppShell.tsx` blocks protected pages behind `<EqualizerLoader fullScreen />` while `loading=true`; however `app/page.tsx` (`/`) already renders immediately during `loading=true` and only shows the full-screen loader once `firebaseUser && user` are resolved.
2. **`api.ts` `apiRequest` & `prewarmBackend()`:** **Confirmed** — `apiRequest` has no `AbortController`/timeout and no retry on network error/`502`/`503`/`504` (only a single `401` token-refresh retry). `prewarmBackend()` is only called inside `app/page.tsx`, and `layout.tsx` has no `<link rel="preconnect">`.
3. **`backend/requirements.txt`:** **Confirmed** — `sentence-transformers>=6.3.0`, `spacy>=3.8.21`, `pytextrank>=3.3.0`, `keybert>=0.9.0`, `rapidfuzz>=3.14.7`, and `pytest>=8.3.0` are in `backend/requirements.txt`, while none of the first five are imported under `backend/app/`.
4. **`GET /api/v1/notes` & GZip:** **Confirmed** — runs `SELECT * FROM notes` (reading `source_text` and `extracted_pdf_text` only to discard them), searches 9 columns with `LOWER(col) LIKE '%q%'`, uses `LOWER(contributor_section)` / `LOWER(ai_status)` (defeating indexes), and has no `GZipMiddleware`.
5. **`create_note` / `async def` blocking DB / `/health`:** **Confirmed** — `create_note` calls `extract_pdf_text(raw_bytes)` synchronously inside `async def`; most `async def` routes run synchronous `db.connect()` calls directly on the event loop; `/api/v1/health` currently opens a DB connection (`SELECT 1`) and runs `mkdir`.
6. **3D Scenes (`HeroScene` / `ScrollArchitectureScene`):** **Confirmed** — both pass `antialias: true`, cap DPR at `2` (`Math.min(window.devicePixelRatio || 1, 2)`), run continuous `requestAnimationFrame` loops with no `IntersectionObserver` or `visibilitychange` pause, and `useCanRender3D.ts` does not check `deviceMemory` or `hardwareConcurrency`.

---

## 5. Repo Hygiene (`git status` & `git ls-files`)

- Working tree before `docs/PERF_BASELINE.md`: clean.
- Confirmed `out/`, `.next/`, `.env`, `*.db`, and `backend/data/` are **not tracked** (`git ls-files` only matched `backend/.env.example` and `frontend/.env.example`).
