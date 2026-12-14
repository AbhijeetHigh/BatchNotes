from collections import defaultdict
from datetime import datetime, timezone
import asyncio
import json
import logging
import re
import secrets
import threading
import time
from typing import Awaitable, Callable

from fastapi import Depends, FastAPI, File, Form, HTTPException, Query, Request, UploadFile
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse, Response
from pydantic import BaseModel

from .ai import analyze_note_content, build_combined_source, build_heuristic_review, ocr_pdf_bytes, synthesize_module_notes
from .auth import (
    FirebaseDeletionConfigError,
    FirebaseDeletionError,
    FirebaseVerifier,
    delete_firebase_user,
    extract_provider,
    has_firebase_delete_config,
    is_fresh_auth,
    needs_age_confirmation,
    needs_profile_completion,
)
from .config import Settings
from .db import Database
from .pdf_utils import extract_pdf_text, read_upload_limited, render_markdown_pdf, validate_pdf_upload
from .subjects import SECTIONS, STATUS_PENDING, SUBJECTS, SUBJECT_BY_ID, get_module
from .object_storage import delete_note_pdf, download_filename_header, huggingface_storage_enabled, read_note_pdf, store_note_pdf


class ProfileUpdateBody(BaseModel):
    fullName: str = ""
    studentId: str = ""
    section: str = ""
    ageConfirmed: bool = False


class AgeConsentBody(BaseModel):
    ageConfirmed: bool = False


class NoteUpdateBody(BaseModel):
    subjectId: str | None = None
    moduleNumber: int | None = None
    topic: str | None = None
    section: str | None = None
    description: str | None = None
    sourceText: str | None = None


class AnalyzeBody(BaseModel):
    noteId: str = ""


class SynthesizeBody(BaseModel):
    subjectId: str = ""
    moduleNumber: int = 0


class ModuleDocumentReviewBody(BaseModel):
    status: str = ""


privacy_logger = logging.getLogger("batchnotes.privacy")
FirebaseDeleter = Callable[[Settings, str, str], Awaitable[None]]


class _SlidingWindowRateLimiter:
    """Thread-safe in-memory per-key sliding-window rate limiter."""

    def __init__(self, max_requests: int, window_seconds: int) -> None:
        self.max_requests = max_requests
        self.window_seconds = window_seconds
        self._lock = threading.Lock()
        self._hits: dict[str, list[float]] = defaultdict(list)

    def allow(self, key: str) -> bool:
        now = time.monotonic()
        cutoff = now - self.window_seconds
        with self._lock:
            recent = [ts for ts in self._hits[key] if ts > cutoff]
            if len(recent) >= self.max_requests:
                self._hits[key] = recent
                return False
            recent.append(now)
            self._hits[key] = recent
            return True


def _now_iso() -> str:
    return datetime.now(timezone.utc).isoformat().replace("+00:00", "Z")


def _looks_like_plausible_name(value: str) -> bool:
    clean = " ".join(value.split())
    if not 2 <= len(clean) <= 80 or any(char.isdigit() for char in clean):
        return False
    letters = "".join(char.lower() for char in clean if char.isalpha())
    if len(letters) < 2 or len(clean.split()) > 6:
        return False
    if len(letters) >= 5 and len(set(letters)) <= 2:
        return False
    if re.search(r"(.)\1{3,}", letters):
        return False
    if any(sequence in letters for sequence in ("qwerty", "asdfgh", "zxcvbn", "poiuy", "lkjhg", "mnbvc")):
        return False
    return True


def create_app(
    settings: Settings | None = None,
    verifier: FirebaseVerifier | None = None,
    firebase_deleter: FirebaseDeleter | None = None,
) -> FastAPI:
    cfg = settings or Settings.from_env()
    cfg.data_dir.mkdir(parents=True, exist_ok=True)
    cfg.uploads_dir.mkdir(parents=True, exist_ok=True)
    db = Database(cfg.data_dir, cfg.database_url)
    fb_verifier = verifier or FirebaseVerifier(cfg.firebase_project_id)
    delete_rate_limiter = _SlidingWindowRateLimiter(
        max_requests=cfg.account_delete_rate_limit,
        window_seconds=cfg.account_delete_rate_window_seconds,
    )

    app = FastAPI(title="BatchNotes API", version="2.0.0")
    app.state.database = db

    @app.middleware("http")
    async def admin_route_guard(request: Request, call_next):
        path = request.url.path
        if request.method != "OPTIONS" and (path == "/api/v1/admin" or path.startswith("/api/v1/admin/")):
            if path != "/api/v1/admin/me":
                try:
                    _require_admin_from_request(request)
                except HTTPException as exc:
                    return JSONResponse(status_code=exc.status_code, content={"ok": False, "error": exc.detail})
        return await call_next(request)

    app.add_middleware(
        CORSMiddleware,
        allow_origins=list(cfg.cors_origins),
        allow_methods=["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
        allow_headers=["Content-Type", "Authorization"],
    )

    @app.exception_handler(HTTPException)
    async def http_exception_handler(_req: Request, exc: HTTPException) -> JSONResponse:
        return JSONResponse(status_code=exc.status_code, content={"ok": False, "error": exc.detail})

    @app.exception_handler(RequestValidationError)
    async def validation_exception_handler(_req: Request, exc: RequestValidationError) -> JSONResponse:
        first = exc.errors()[0] if exc.errors() else {}
        loc = [str(p) for p in first.get("loc", []) if p not in ("body", "query", "path")]
        field = ".".join(loc)
        msg = first.get("msg") or "Invalid request payload."
        detail = f"{field}: {msg}" if field else str(msg)
        return JSONResponse(status_code=400, content={"ok": False, "error": detail})

    def _authenticate_request(
        request: Request,
        auto_provision_teacher: bool = True,
    ) -> tuple[dict, dict, str]:
        auth = request.headers.get("authorization", "")
        if not auth.lower().startswith("bearer "):
            raise HTTPException(status_code=401, detail="Authentication required. Please sign in.")
        token = auth[7:].strip()
        claims = fb_verifier.verify(token)
        if not claims:
            raise HTTPException(status_code=401, detail="Invalid or expired Firebase session. Please sign in again.")

        uid = str(claims["sub"]).strip()
        email = str(claims.get("email") or "").strip().lower()
        name = str(claims.get("name") or "").strip() or (email.split("@")[0] if "@" in email else "College User")

        # A verified college email is the sole source of the student/faculty role.
        firebase_claims = claims.get("firebase")
        sign_in_provider = firebase_claims.get("sign_in_provider") if isinstance(firebase_claims, dict) else None
        if sign_in_provider != "google.com":
            raise HTTPException(status_code=403, detail="BatchNotes access requires Google sign-in with a verified college account.")
        if claims.get("email_verified") is not True or "@" not in email:
            raise HTTPException(status_code=403, detail="Use a verified college Google account to access BatchNotes.")
        email_domain = email.rsplit("@", 1)[1]
        if email_domain == cfg.student_email_domain:
            role = "student"
        elif email_domain == cfg.teacher_email_domain:
            role = "teacher"
        else:
            raise HTTPException(status_code=403, detail="Only authorised @tint.edu.in student and @tict.edu.in faculty accounts can access BatchNotes.")

        now = _now_iso()
        with db.connect() as conn:
            row = conn.execute("SELECT * FROM students WHERE id = ?", (uid,)).fetchone()
            if row:
                conn.execute(
                    "UPDATE students SET role = ?, full_name = CASE WHEN ? != '' THEN ? ELSE full_name END, email = CASE WHEN ? != '' THEN ? ELSE email END, updated_at = ? WHERE id = ?",
                    (role, name, name, email, email, now, uid),
                )
                row = conn.execute("SELECT * FROM students WHERE id = ?", (uid,)).fetchone()
            elif role == "teacher" and auto_provision_teacher:
                conn.execute(
                    """
                    INSERT INTO students (id, provider, full_name, email, role, student_id, section, profile_completed, created_at, updated_at)
                    VALUES (?, ?, ?, ?, 'teacher', '', '', TRUE, ?, ?)
                    """,
                    (uid, extract_provider(claims), name, email, now, now),
                )
                row = conn.execute("SELECT * FROM students WHERE id = ?", (uid,)).fetchone()

        if row:
            account = db.student_row_to_dict(row)
            account["role"] = role
            if role == "teacher":
                account["profileCompleted"] = True
            if not account["email"] and email:
                account["email"] = email
            if not account["fullName"] and name:
                account["fullName"] = name
            return claims, account, token

        return claims, {
            "id": uid,
            "provider": extract_provider(claims),
            "fullName": name,
            "email": email,
            "role": role,
            "studentId": "",
            "section": "",
            "profileCompleted": role == "teacher",
            "ageConfirmed": False,
            "ageConfirmedAt": "",
            "policyVersionAccepted": "",
            "createdAt": "",
            "updatedAt": "",
        }, token

    def require_user(request: Request) -> dict:
        return _authenticate_request(request, auto_provision_teacher=True)[1]

    def require_confirmed_user(user: dict = Depends(require_user)) -> dict:
        if needs_age_confirmation(user):
            raise HTTPException(
                status_code=403,
                detail="Confirm that you are 18 or older and have read the Privacy Policy before accessing BatchNotes.",
            )
        return user

    def _require_admin_from_request(request: Request) -> tuple[dict, dict, str]:
        claims, user, raw_token = _authenticate_request(request, auto_provision_teacher=False)
        uid = str(claims["sub"]).strip()
        if uid not in cfg.admin_uids:
            raise HTTPException(status_code=403, detail="Access denied.")
        return claims, user, raw_token

    def require_admin(request: Request) -> dict:
        return _require_admin_from_request(request)[1]

    def require_fresh_admin(request: Request) -> dict:
        claims, user, _raw_token = _require_admin_from_request(request)
        fresh, err_status, err_msg = is_fresh_auth(claims, cfg.admin_reauth_max_age_seconds)
        if not fresh:
            raise HTTPException(status_code=err_status, detail=err_msg)
        return user

    app.state.require_admin = require_admin
    app.state.require_fresh_admin = require_fresh_admin

    def _teacher_assignments(user: dict) -> list[dict]:
        """Faculty-domain accounts can access every subject and section; no named roster is required."""
        if user.get("role") != "teacher":
            return []
        return [{"subjectId": subject["id"], "section": ""} for subject in SUBJECTS]

    def _teacher_can_access(user: dict, subject_id: str, section: str = "") -> bool:
        assignments = _teacher_assignments(user)
        return any(
            item["subjectId"].lower() == subject_id.lower()
            and (not item["section"] or item["section"].lower() == section.lower())
            for item in assignments
        )

    def _teacher_can_access_subject(user: dict, subject_id: str) -> bool:
        assignments = _teacher_assignments(user)
        return any(item["subjectId"].lower() == subject_id.lower() for item in assignments)

    def _apply_teacher_scope(user: dict, clauses: list[str], args: list[object]) -> None:
        assignments = _teacher_assignments(user)
        if not assignments:
            clauses.append("1 = 0")
            return
        parts = []
        for item in assignments:
            if item["section"]:
                parts.append("(LOWER(subject_id) = LOWER(?) AND LOWER(contributor_section) = LOWER(?))")
                args.extend([item["subjectId"], item["section"]])
            else:
                parts.append("LOWER(subject_id) = LOWER(?)")
                args.append(item["subjectId"])
        clauses.append("(" + " OR ".join(parts) + ")")

    @app.get("/")
    async def root() -> dict:
        """Friendly root response so opening the Render service URL is not a 404."""
        return {
            "ok": True,
            "service": "BatchNotes API",
            "message": "The BatchNotes backend is running.",
            "health": "/api/v1/health",
            "docs": "/docs",
        }

    @app.get("/api/v1/health")
    async def health() -> dict:
        """Render health check; verify API and configured database availability."""
        try:
            with db.connect() as conn:
                conn.execute("SELECT 1").fetchone()
            cfg.data_dir.mkdir(parents=True, exist_ok=True)
            cfg.uploads_dir.mkdir(parents=True, exist_ok=True)
        except Exception:
            return JSONResponse(
                status_code=503,
                content={"ok": False, "service": "batchnotes-fastapi-backend", "error": "Backend storage is unavailable."},
            )
        return {
            "ok": True,
            "service": "batchnotes-fastapi-backend",
            "liveAiConfigured": cfg.has_live_ai_key,
            "storageReady": True,
            "database": db.backend,
            "fileStorage": "huggingface" if huggingface_storage_enabled(cfg) else "local-fallback",
        }

    @app.get("/api/v1/subjects")
    async def list_subjects() -> dict:
        return {"ok": True, "subjects": SUBJECTS}

    @app.get("/api/v1/ai/status")
    async def ai_status() -> dict:
        return {
            "ok": True,
            "liveAiConfigured": cfg.has_live_ai_key,
            "provider": cfg.ai_provider,
            "model": cfg.gemini_model if cfg.ai_provider == "gemini" else cfg.ai_provider,
        }

    @app.get("/api/v1/auth/me")
    async def get_me(user: dict = Depends(require_user)) -> dict:
        return {
            "ok": True,
            "user": user,
            "needsProfileCompletion": needs_profile_completion(user),
            "needsAgeConfirmation": needs_age_confirmation(user),
            "policyVersion": cfg.policy_version,
        }

    @app.get("/api/v1/admin/me")
    async def get_admin_me(request: Request) -> dict:
        claims, _user, _raw_token = _authenticate_request(request, auto_provision_teacher=False)
        uid = str(claims["sub"]).strip()
        return {"ok": True, "is_admin": uid in cfg.admin_uids}

    @app.get("/api/v1/admin/status")
    async def get_admin_status(admin_user: dict = Depends(require_admin)) -> dict:
        return {"ok": True, "is_admin": True, "adminUid": admin_user["id"]}

    @app.post("/api/v1/auth/age-consent")
    async def accept_age_consent(body: AgeConsentBody, user: dict = Depends(require_user)) -> dict:
        if not body.ageConfirmed:
            raise HTTPException(
                status_code=400,
                detail="You must confirm that you are 18 or older and have read the Privacy Policy.",
            )
        now = _now_iso()
        uid = user["id"]
        with db.connect() as conn:
            existing = conn.execute(
                "SELECT created_at, age_confirmed, age_confirmed_at, policy_version_accepted FROM students WHERE id = ?",
                (uid,),
            ).fetchone()
            if existing:
                already_confirmed = bool(existing["age_confirmed"]) and bool(existing["age_confirmed_at"])
                next_at = existing["age_confirmed_at"] if already_confirmed else now
                next_version = (
                    existing["policy_version_accepted"]
                    if already_confirmed and existing["policy_version_accepted"]
                    else cfg.policy_version
                )
                conn.execute(
                    """
                    UPDATE students
                    SET age_confirmed = TRUE,
                        age_confirmed_at = ?,
                        policy_version_accepted = ?,
                        updated_at = ?
                    WHERE id = ?
                    """,
                    (next_at, next_version, now, uid),
                )
            else:
                conn.execute(
                    """
                    INSERT INTO students (
                        id, provider, full_name, email, role, student_id, section,
                        profile_completed, age_confirmed, age_confirmed_at, policy_version_accepted,
                        created_at, updated_at
                    ) VALUES (?, ?, ?, ?, ?, '', '', ?, TRUE, ?, ?, ?, ?)
                    """,
                    (
                        uid,
                        user["provider"],
                        user["fullName"],
                        user["email"],
                        user["role"],
                        user["role"] == "teacher",
                        now,
                        cfg.policy_version,
                        now,
                        now,
                    ),
                )
            row = conn.execute("SELECT * FROM students WHERE id = ?", (uid,)).fetchone()
        updated = db.student_row_to_dict(row)
        return {
            "ok": True,
            "user": updated,
            "needsProfileCompletion": needs_profile_completion(updated),
            "needsAgeConfirmation": needs_age_confirmation(updated),
        }

    @app.put("/api/v1/auth/me")
    async def put_me(body: ProfileUpdateBody, user: dict = Depends(require_user)) -> dict:
        if user.get("role") != "student":
            raise HTTPException(status_code=403, detail="Faculty accounts do not use student profile registration.")
        clean_name = user["fullName"].strip()
        submitted_name = body.fullName.strip()
        if submitted_name and submitted_name.casefold() != clean_name.casefold():
            raise HTTPException(status_code=400, detail="Your name must match the name on your verified Google account.")
        if not _looks_like_plausible_name(clean_name):
            raise HTTPException(status_code=400, detail="The Google account name looks incomplete or invalid. Update your Google profile with your real name and try again.")
        clean_id = body.studentId.strip().upper()
        clean_section = body.section.strip()

        if len(clean_name) < 2:
            raise HTTPException(status_code=400, detail="Please enter your full name.")
        if len(clean_id) < 3:
            raise HTTPException(status_code=400, detail="Please enter a valid Student ID (at least 3 characters).")
        if clean_section not in SECTIONS:
            raise HTTPException(status_code=400, detail="Please select a valid section (CSE 1 to CSE 5).")

        now = _now_iso()
        try:
            with db.connect() as conn:
                existing = conn.execute(
                    "SELECT created_at, age_confirmed, age_confirmed_at, policy_version_accepted FROM students WHERE id = ?",
                    (user["id"],),
                ).fetchone()
                already_confirmed = bool(existing and existing["age_confirmed"])
                if not already_confirmed and not body.ageConfirmed:
                    raise HTTPException(
                        status_code=403,
                        detail="Please confirm that you are 18 or older and have read the Privacy Policy.",
                    )
                created_at = existing["created_at"] if existing else now
                confirmed_at = (
                    existing["age_confirmed_at"]
                    if already_confirmed and existing["age_confirmed_at"]
                    else now
                )
                accepted_version = (
                    existing["policy_version_accepted"]
                    if already_confirmed and existing["policy_version_accepted"]
                    else cfg.policy_version
                )
                conn.execute(
                    """
                    INSERT INTO students (
                        id, provider, full_name, email, role, student_id, section,
                        profile_completed, age_confirmed, age_confirmed_at, policy_version_accepted,
                        created_at, updated_at
                    )
                    VALUES (?, ?, ?, ?, 'student', ?, ?, TRUE, TRUE, ?, ?, ?, ?)
                    ON CONFLICT(id) DO UPDATE SET
                        full_name = excluded.full_name,
                        email = CASE WHEN excluded.email != '' THEN excluded.email ELSE students.email END,
                        student_id = excluded.student_id,
                        section = excluded.section,
                        profile_completed = TRUE,
                        age_confirmed = TRUE,
                        age_confirmed_at = CASE WHEN students.age_confirmed_at != '' THEN students.age_confirmed_at ELSE excluded.age_confirmed_at END,
                        policy_version_accepted = CASE WHEN students.policy_version_accepted != '' THEN students.policy_version_accepted ELSE excluded.policy_version_accepted END,
                        updated_at = excluded.updated_at
                    """,
                    (
                        user["id"],
                        user["provider"],
                        clean_name,
                        user["email"],
                        clean_id,
                        clean_section,
                        confirmed_at,
                        accepted_version,
                        created_at,
                        now,
                    ),
                )
                row = conn.execute("SELECT * FROM students WHERE id = ?", (user["id"],)).fetchone()
        except db.integrity_error:
            raise HTTPException(status_code=409, detail="This Student ID is already registered to another student.")

        updated = db.student_row_to_dict(row)
        return {
            "ok": True,
            "user": updated,
            "needsProfileCompletion": False,
            "needsAgeConfirmation": False,
        }

    @app.delete("/api/v1/account")
    async def delete_account(request: Request) -> dict:
        claims, user, raw_token = _authenticate_request(request, auto_provision_teacher=False)
        fresh, err_status, err_msg = is_fresh_auth(claims, cfg.reauth_max_age_seconds)
        if not fresh:
            raise HTTPException(status_code=err_status, detail=err_msg)

        uid = user["id"]
        if not delete_rate_limiter.allow(uid):
            raise HTTPException(
                status_code=429,
                detail="Too many account deletion requests. Please wait a minute before trying again.",
            )

        deleter = firebase_deleter or delete_firebase_user
        if firebase_deleter is None and not has_firebase_delete_config(cfg):
            raise HTTPException(
                status_code=503,
                detail="Account deletion is not configured on the server.",
            )

        now = _now_iso()
        with db.connect() as conn:
            note_rows = conn.execute(
                "SELECT id, storage_rel_path FROM notes WHERE contributor_id = ?",
                (uid,),
            ).fetchall()
            queued_rows = conn.execute(
                "SELECT id, storage_rel_path FROM storage_cleanup_jobs WHERE user_id = ?",
                (uid,),
            ).fetchall()
            conn.execute("DELETE FROM notes WHERE contributor_id = ?", (uid,))
            conn.execute("DELETE FROM faculty_assignments WHERE faculty_id = ?", (uid,))
            conn.execute(
                """
                UPDATE module_documents
                SET generated_by = CASE WHEN generated_by = ? THEN '' ELSE generated_by END,
                    reviewed_by = CASE WHEN reviewed_by = ? THEN '' ELSE reviewed_by END
                WHERE generated_by = ? OR reviewed_by = ?
                """,
                (uid, uid, uid, uid),
            )

        existing_jobs = {
            row["storage_rel_path"]: row["id"]
            for row in queued_rows
            if row["storage_rel_path"]
        }
        note_paths = [
            row["storage_rel_path"]
            for row in note_rows
            if row["storage_rel_path"]
        ]
        target_paths = list(dict.fromkeys([*existing_jobs.keys(), *note_paths]))

        succeeded_job_ids: list[str] = []
        failed_paths: list[tuple[str, str]] = []
        deleted_files_count = 0

        for rel_path in target_paths:
            try:
                await asyncio.to_thread(delete_note_pdf, cfg, rel_path)
                deleted_files_count += 1
                if rel_path in existing_jobs:
                    succeeded_job_ids.append(existing_jobs[rel_path])
            except Exception as exc:
                failed_paths.append((rel_path, type(exc).__name__))

        if succeeded_job_ids or failed_paths:
            with db.connect() as conn:
                for job_id in succeeded_job_ids:
                    conn.execute("DELETE FROM storage_cleanup_jobs WHERE id = ?", (job_id,))
                for rel_path, err_name in failed_paths:
                    if rel_path in existing_jobs:
                        conn.execute(
                            """
                            UPDATE storage_cleanup_jobs
                            SET attempts = attempts + 1, last_error = ?, updated_at = ?
                            WHERE id = ?
                            """,
                            (err_name, now, existing_jobs[rel_path]),
                        )
                    else:
                        job_id = f"cleanup_{int(datetime.now(timezone.utc).timestamp() * 1000)}_{secrets.token_hex(4)}"
                        conn.execute(
                            """
                            INSERT INTO storage_cleanup_jobs
                                (id, user_id, storage_rel_path, attempts, last_error, created_at, updated_at)
                            VALUES (?, ?, ?, 1, ?, ?, ?)
                            """,
                            (job_id, uid, rel_path, err_name, now, now),
                        )

        if failed_paths:
            privacy_logger.warning(
                "account_deletion outcome=storage_cleanup_queued failed_files=%d",
                len(failed_paths),
            )
            raise HTTPException(
                status_code=502,
                detail="One or more uploaded PDFs could not be deleted from storage. Retry account deletion to complete cleanup.",
            )

        with db.connect() as conn:
            conn.execute("DELETE FROM students WHERE id = ?", (uid,))

        try:
            await deleter(cfg, uid, raw_token)
        except FirebaseDeletionConfigError as exc:
            privacy_logger.error("account_deletion outcome=firebase_config_error")
            raise HTTPException(status_code=503, detail=str(exc))
        except FirebaseDeletionError as exc:
            privacy_logger.warning("account_deletion outcome=firebase_failed status=%d", exc.status_code)
            raise HTTPException(status_code=exc.status_code, detail=exc.message)
        except Exception:
            privacy_logger.warning("account_deletion outcome=firebase_failed")
            raise HTTPException(
                status_code=502,
                detail="Your notes and profile were removed, but Firebase authentication deletion failed. Please retry account deletion.",
            )

        privacy_logger.info(
            "account_deletion outcome=completed notes_deleted=%d files_deleted=%d",
            len(note_rows),
            deleted_files_count,
        )
        return {
            "ok": True,
            "deleted": True,
            "deletedNotesCount": len(note_rows),
            "deletedFilesCount": deleted_files_count,
        }

    @app.get("/api/v1/notes/stats")
    async def note_stats(user: dict = Depends(require_confirmed_user)) -> dict:
        return {"ok": True, "stats": db.get_stats(user["id"])}

    @app.get("/api/v1/notes")
    async def list_notes(
        query: str | None = None,
        subjectId: str | None = None,
        section: str | None = None,
        module: int = Query(default=0),
        aiStatus: str | None = None,
        contributorId: str | None = None,
        user: dict = Depends(require_confirmed_user),
    ) -> dict:
        clauses: list[str] = []
        args: list[object] = []
        if user.get("role") == "teacher":
            _apply_teacher_scope(user, clauses, args)

        if subjectId and subjectId.strip():
            clauses.append("LOWER(subject_id) = LOWER(?)")
            args.append(subjectId.strip())
        if section and section.strip():
            clauses.append("LOWER(contributor_section) = LOWER(?)")
            args.append(section.strip())
        if module > 0:
            clauses.append("module_number = ?")
            args.append(module)
        if aiStatus and aiStatus.strip():
            clauses.append("LOWER(ai_status) = LOWER(?)")
            args.append(aiStatus.strip())
        if contributorId and contributorId.strip():
            clauses.append("contributor_id = ?")
            args.append(contributorId.strip())

        sql = "SELECT * FROM notes"
        if clauses:
            sql += " WHERE " + " AND ".join(clauses)
        sql += " ORDER BY created_at DESC"

        with db.connect() as conn:
            rows = conn.execute(sql, args).fetchall()

        q = (query or "").strip().lower()
        notes: list[dict] = []
        for r in rows:
            if q:
                haystack = " ".join(
                    [
                        r["topic"],
                        r["subject_name"],
                        r["module_title"],
                        r["description"],
                        r["file_name"],
                        r["contributor_name"],
                        r["contributor_section"],
                        r["source_text"],
                        r["extracted_pdf_text"],
                    ]
                ).lower()
                if q not in haystack:
                    continue
            notes.append(db.note_row_to_dict(r, include_extracted_text=False))
        return {"ok": True, "notes": notes}

    @app.post("/api/v1/notes", status_code=201)
    async def create_note(
        subjectId: str = Form(""),
        moduleNumber: str = Form(""),
        topic: str = Form(""),
        section: str = Form(""),
        description: str = Form(""),
        sourceText: str = Form(""),
        file: UploadFile = File(...),
        user: dict = Depends(require_confirmed_user),
    ) -> dict:
        if user.get("role") != "student":
            raise HTTPException(status_code=403, detail="Only student accounts can upload contributions.")
        if needs_profile_completion(user):
            raise HTTPException(status_code=400, detail="Complete your student profile before uploading notes.")

        subject = SUBJECT_BY_ID.get(subjectId.strip().lower())
        if not subject:
            raise HTTPException(status_code=400, detail="Please choose a valid subject.")
        try:
            parsed_module = int(str(moduleNumber).strip())
        except ValueError:
            parsed_module = 0
        module = get_module(subject, parsed_module)
        if not module:
            raise HTTPException(status_code=400, detail=f"Please select a valid module for {subject['name']}.")

        clean_topic = topic.strip()
        if len(clean_topic) < 3:
            raise HTTPException(status_code=400, detail="Please enter a topic title (at least 3 characters).")
        requested_section = section.strip()
        if requested_section and requested_section != user["section"]:
            raise HTTPException(status_code=403, detail="You can upload contributions only under your registered section.")
        clean_section = user["section"]
        if clean_section not in SECTIONS:
            raise HTTPException(status_code=400, detail="Your registered section is not valid. Contact the college support team.")

        raw_bytes = await read_upload_limited(file, cfg.max_upload_bytes)
        if raw_bytes is None:
            max_mb = cfg.max_upload_bytes // (1024 * 1024)
            raise HTTPException(status_code=413, detail=f"PDF exceeds maximum allowed size ({max_mb} MB).")

        clean_name, err_code, err_msg = validate_pdf_upload(file.filename or "", raw_bytes, cfg.max_upload_bytes)
        if not clean_name:
            raise HTTPException(status_code=err_code, detail=err_msg)

        raw_ct = (file.content_type or "").strip().lower()
        file_type = "application/pdf" if raw_ct in ("", "application/octet-stream") else (file.content_type or "application/pdf")

        note_id = f"note_{int(datetime.now(timezone.utc).timestamp() * 1000)}_{secrets.token_hex(2)}"
        rel_path = store_note_pdf(
            cfg,
            subject["id"],
            module["number"],
            clean_section,
            note_id,
            clean_name,
            raw_bytes,
        )
        extracted = extract_pdf_text(raw_bytes)
        now = _now_iso()

        try:
            with db.connect() as conn:
                conn.execute(
                    """
                    INSERT INTO notes (
                        id, subject_id, subject_code, subject_name, module_number, module_title,
                        topic, description, source_text, extracted_pdf_text,
                        file_name, file_size_bytes, file_type, storage_rel_path,
                        contributor_id, contributor_name, contributor_student_id, contributor_section,
                        ai_status, ai_review_json, created_at, updated_at
                    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, ?, ?)
                    """,
                    (
                        note_id,
                        subject["id"],
                        subject["code"],
                        subject["name"],
                        module["number"],
                        module["title"],
                        clean_topic,
                        description.strip(),
                        sourceText.strip(),
                        extracted,
                        clean_name,
                        len(raw_bytes),
                        file_type,
                        rel_path,
                        user["id"],
                        user["fullName"],
                        user["studentId"],
                        clean_section,
                        STATUS_PENDING,
                        now,
                        now,
                    ),
                )
                row = conn.execute("SELECT * FROM notes WHERE id = ?", (note_id,)).fetchone()
        except Exception:
            try:
                delete_note_pdf(cfg, rel_path)
            except Exception:
                pass
            raise

        return {"ok": True, "note": db.note_row_to_dict(row, include_extracted_text=True)}

    @app.get("/api/v1/notes/{note_id}")
    async def get_note(note_id: str, user: dict = Depends(require_confirmed_user)) -> dict:
        with db.connect() as conn:
            row = conn.execute("SELECT * FROM notes WHERE id = ?", (note_id,)).fetchone()
        if not row or (user.get("role") == "teacher" and not _teacher_can_access(user, row["subject_id"], row["contributor_section"])):
            raise HTTPException(status_code=404, detail="Contribution not found.")
        return {"ok": True, "note": db.note_row_to_dict(row, include_extracted_text=True)}

    @app.patch("/api/v1/notes/{note_id}")
    async def update_note(note_id: str, body: NoteUpdateBody, user: dict = Depends(require_confirmed_user)) -> dict:
        with db.connect() as conn:
            row = conn.execute("SELECT * FROM notes WHERE id = ?", (note_id,)).fetchone()
            if not row:
                raise HTTPException(status_code=404, detail="Contribution not found.")
            if row["contributor_id"] != user["id"]:
                raise HTTPException(status_code=403, detail="Only the original contributor can edit this note.")

            next_subject_id = (body.subjectId if body.subjectId is not None else row["subject_id"]).strip().lower()
            subject = SUBJECT_BY_ID.get(next_subject_id)
            if not subject:
                raise HTTPException(status_code=400, detail="Please choose a valid subject.")

            next_mod_num = body.moduleNumber if body.moduleNumber is not None else row["module_number"]
            module = get_module(subject, next_mod_num)
            if not module:
                raise HTTPException(status_code=400, detail=f"Please select a valid module for {subject['name']}.")

            next_topic = (body.topic if body.topic is not None else row["topic"]).strip()
            if len(next_topic) < 3:
                raise HTTPException(status_code=400, detail="Please enter a topic title (at least 3 characters).")

            next_section = (body.section if body.section is not None else row["contributor_section"]).strip()
            if next_section != user["section"]:
                raise HTTPException(status_code=403, detail="A contribution must remain associated with your registered section.")
            if next_section not in SECTIONS:
                raise HTTPException(status_code=400, detail="Your registered section is not valid. Contact the college support team.")

            next_desc = (body.description if body.description is not None else row["description"]).strip()
            next_source = (body.sourceText if body.sourceText is not None else row["source_text"]).strip()
            now = _now_iso()

            conn.execute(
                """
                UPDATE notes
                SET subject_id = ?, subject_code = ?, subject_name = ?,
                    module_number = ?, module_title = ?, topic = ?,
                    contributor_section = ?, description = ?, source_text = ?, updated_at = ?
                WHERE id = ?
                """,
                (
                    subject["id"],
                    subject["code"],
                    subject["name"],
                    module["number"],
                    module["title"],
                    next_topic,
                    next_section,
                    next_desc,
                    next_source,
                    now,
                    note_id,
                ),
            )
            updated = conn.execute("SELECT * FROM notes WHERE id = ?", (note_id,)).fetchone()

        return {"ok": True, "note": db.note_row_to_dict(updated, include_extracted_text=True)}

    @app.get("/api/v1/notes/{note_id}/preview")
    async def preview_note(
        note_id: str,
        user: dict = Depends(require_confirmed_user),
    ) -> Response:
        with db.connect() as conn:
            row = conn.execute("SELECT file_name, storage_rel_path, subject_id, contributor_section FROM notes WHERE id = ?", (note_id,)).fetchone()
        if not row or (user.get("role") == "teacher" and not _teacher_can_access(user, row["subject_id"], row["contributor_section"])):
            raise HTTPException(status_code=404, detail="PDF file not found on server.")
        try:
            pdf_bytes = read_note_pdf(cfg, row["storage_rel_path"])
        except Exception:
            raise HTTPException(status_code=502, detail="Cloud file storage is temporarily unavailable.")
        if pdf_bytes is None:
            raise HTTPException(status_code=404, detail="PDF file not found in storage.")
        return Response(
            content=pdf_bytes,
            media_type="application/pdf",
            headers={
                "Content-Disposition": download_filename_header(row["file_name"], inline=True),
                "Cache-Control": "private, no-store, max-age=0",
                "Pragma": "no-cache",
                "X-Content-Type-Options": "nosniff",
                "Referrer-Policy": "no-referrer",
            },
        )

    @app.delete("/api/v1/notes/{note_id}")
    async def delete_note(note_id: str, user: dict = Depends(require_confirmed_user)) -> dict:
        with db.connect() as conn:
            row = conn.execute(
                "SELECT contributor_id, storage_rel_path FROM notes WHERE id = ?", (note_id,)
            ).fetchone()
        if not row:
            raise HTTPException(status_code=404, detail="Contribution not found.")
        if row["contributor_id"] != user["id"]:
            raise HTTPException(status_code=403, detail="Only the original contributor can delete this note.")

        # Delete the object first. If cloud storage fails, preserve the database row.
        try:
            delete_note_pdf(cfg, row["storage_rel_path"])
        except Exception:
            raise HTTPException(status_code=502, detail="Cloud file storage is temporarily unavailable; the note was not deleted.")

        with db.connect() as conn:
            conn.execute("DELETE FROM notes WHERE id = ?", (note_id,))
        return {"ok": True, "deleted": True, "id": note_id}

    @app.post("/api/v1/ai/analyze")
    async def analyze_note(body: AnalyzeBody, user: dict = Depends(require_confirmed_user)) -> dict:
        note_id = body.noteId.strip()
        if not note_id:
            raise HTTPException(status_code=400, detail="noteId is required.")

        with db.connect() as conn:
            row = conn.execute("SELECT * FROM notes WHERE id = ?", (note_id,)).fetchone()
        if not row:
            raise HTTPException(status_code=404, detail="Contribution not found.")

        if user.get("role") == "teacher" and not _teacher_can_access(
            user, row["subject_id"], row["contributor_section"]
        ):
            raise HTTPException(status_code=404, detail="Contribution not found.")

        note = db.note_row_to_dict(row, include_extracted_text=True)
        warnings: list[str] = []

        # Use Gemini OCR for scanned/image-only PDFs when native extraction found no text.
        # The original PDF remains unchanged in Hugging Face storage.
        if not (note.get("extractedPdfText") or "").strip() and cfg.gemini_api_key:
            try:
                original_pdf = await asyncio.to_thread(read_note_pdf, cfg, row["storage_rel_path"])
                if original_pdf:
                    ocr_text = await asyncio.to_thread(ocr_pdf_bytes, original_pdf, cfg.gemini_api_key)
                    if ocr_text.strip():
                        note["extractedPdfText"] = ocr_text.strip()
                        with db.connect() as conn:
                            conn.execute(
                                "UPDATE notes SET extracted_pdf_text = ?, updated_at = ? WHERE id = ?",
                                (note["extractedPdfText"], _now_iso(), note_id),
                            )
            except Exception as exc:
                warnings.append(f"PDF text extraction/OCR failed ({type(exc).__name__}).")

        combined_source = build_combined_source(note)
        if combined_source:
            try:
                review, analysis_warning = await analyze_note_content(cfg, note)
                if analysis_warning:
                    warnings.append(analysis_warning)
            except Exception as exc:
                review = build_heuristic_review(note, combined_source)
                warnings.append(f"Live AI analysis failed ({type(exc).__name__}); used the server-side fallback.")
        else:
            review = build_heuristic_review(note, "")
            warnings.append(
                "No readable text was extracted from this PDF. Check Gemini OCR configuration "
                "or provide a text-based PDF before relying on AI verification."
            )

        now = _now_iso()
        with db.connect() as conn:
            conn.execute(
                "UPDATE notes SET ai_status = ?, ai_review_json = ?, updated_at = ? WHERE id = ?",
                (review["outcome"], json.dumps(review, ensure_ascii=False), now, note_id),
            )
            updated_row = conn.execute("SELECT * FROM notes WHERE id = ?", (note_id,)).fetchone()

        response = {
            "ok": True,
            "note": db.note_row_to_dict(updated_row, include_extracted_text=True),
            "liveAiConfigured": cfg.has_live_ai_key,
        }
        if warnings:
            response["warning"] = " ".join(warnings)
        return response

    @app.post("/api/v1/ai/synthesize")
    async def synthesize(body: SynthesizeBody, user: dict = Depends(require_confirmed_user)) -> dict:
        if user.get("role") != "teacher":
            raise HTTPException(status_code=403, detail="Only faculty accounts can start module-level synthesis.")
        subject = SUBJECT_BY_ID.get(body.subjectId.strip().lower())
        if not subject:
            raise HTTPException(status_code=400, detail="Valid subjectId is required.")
        module = get_module(subject, body.moduleNumber)
        if not module:
            raise HTTPException(status_code=400, detail=f"Valid moduleNumber is required for {subject['name']}.")

        assignments = _teacher_assignments(user)
        subject_assignments = [item for item in assignments if item["subjectId"].lower() == subject["id"].lower()]
        if not subject_assignments:
            raise HTTPException(status_code=403, detail="Faculty accounts can access all subjects.")

        query = "SELECT * FROM notes WHERE subject_id = ? AND module_number = ?"
        query_args: list[object] = [subject["id"], module["number"]]
        if not any(not item["section"] for item in subject_assignments):
            allowed_sections = list(dict.fromkeys(item["section"] for item in subject_assignments if item["section"]))
            if not allowed_sections:
                raise HTTPException(status_code=403, detail="Faculty accounts can access all sections.")
            query += " AND contributor_section IN (" + ", ".join("?" for _ in allowed_sections) + ")"
            query_args.extend(allowed_sections)
        query += " ORDER BY created_at DESC"
        with db.connect() as conn:
            rows = conn.execute(query, query_args).fetchall()
        if not rows:
            raise HTTPException(status_code=400, detail="There are no student contributions for this module yet.")

        matching = []
        ocr_warnings = []
        for source_row in rows:
            note = db.note_row_to_dict(source_row, include_extracted_text=True)
            if cfg.gemini_api_key:
                try:
                    original_pdf = await asyncio.to_thread(read_note_pdf, cfg, source_row["storage_rel_path"])
                    if original_pdf:
                        ocr_text = await asyncio.to_thread(ocr_pdf_bytes, original_pdf, cfg.gemini_api_key)
                        if ocr_text:
                            note["extractedPdfText"] = ocr_text
                            with db.connect() as conn:
                                conn.execute(
                                    "UPDATE notes SET extracted_pdf_text = ?, updated_at = ? WHERE id = ?",
                                    (ocr_text, _now_iso(), note["id"]),
                                )
                except Exception as exc:
                    ocr_warnings.append(f"OCR could not process {note['fileName']} ({type(exc).__name__}).")
            elif not note.get("extractedPdfText", "").strip():
                ocr_warnings.append(f"{note['fileName']} appears to need OCR, but GEMINI_API_KEY is not configured.")
            matching.append(note)

        result = await synthesize_module_notes(cfg, subject, module, matching)
        pdf_bytes = await asyncio.to_thread(render_markdown_pdf, result["synthesizedMarkdown"])
        document_id = f"module_{int(datetime.now(timezone.utc).timestamp() * 1000)}_{secrets.token_hex(3)}"
        file_name = f"{subject['id']}-module-{module['number']}-synthesized-notes.pdf"
        storage_path = await asyncio.to_thread(
            store_note_pdf, cfg, subject["id"], module["number"], "faculty-generated", document_id, file_name, pdf_bytes
        )
        now = _now_iso()
        try:
            with db.connect() as conn:
                conn.execute(
                    """
                    INSERT INTO module_documents (
                        id, subject_id, subject_code, subject_name, module_number, module_title,
                        contribution_count, status, file_name, storage_rel_path, synthesized_markdown,
                        generated_by, reviewed_by, reviewed_at, created_at, updated_at
                    ) VALUES (?, ?, ?, ?, ?, ?, ?, 'draft', ?, ?, ?, ?, '', '', ?, ?)
                    """,
                    (
                        document_id, subject["id"], subject["code"], subject["name"], module["number"],
                        module["title"], len(matching), file_name, storage_path,
                        result["synthesizedMarkdown"], user["id"], now, now,
                    ),
                )
                document_row = conn.execute(
                    "SELECT * FROM module_documents WHERE id = ?", (document_id,)
                ).fetchone()
        except Exception:
            try:
                delete_note_pdf(cfg, storage_path)
            except Exception:
                pass
            raise

        warnings = [item for item in [result.get("warning"), *ocr_warnings] if item]
        response = {
            **result,
            "document": db.module_document_row_to_dict(document_row),
            "pdfDownloadUrl": f"/api/v1/module-documents/{document_id}/download",
        }
        if warnings:
            response["warning"] = " ".join(warnings)
        return {"ok": True, **response}

    @app.get("/api/v1/module-documents")
    async def list_module_documents(
        subjectId: str | None = None,
        moduleNumber: int = Query(default=0),
        user: dict = Depends(require_confirmed_user),
    ) -> dict:
        clauses = []
        args: list[object] = []
        if user.get("role") != "teacher":
            clauses.append("status = 'published'")
        else:
            assignments = _teacher_assignments(user)
            assigned_subjects = list(dict.fromkeys(item["subjectId"] for item in assignments))
            if not assigned_subjects:
                clauses.append("1 = 0")
            else:
                clauses.append("subject_id IN (" + ", ".join("?" for _ in assigned_subjects) + ")")
                args.extend(assigned_subjects)
        if subjectId:
            clauses.append("subject_id = ?")
            args.append(subjectId.strip().lower())
        if moduleNumber > 0:
            clauses.append("module_number = ?")
            args.append(moduleNumber)
        sql = "SELECT * FROM module_documents"
        if clauses:
            sql += " WHERE " + " AND ".join(clauses)
        sql += " ORDER BY updated_at DESC"
        with db.connect() as conn:
            rows = conn.execute(sql, args).fetchall()
        return {"ok": True, "documents": [db.module_document_row_to_dict(row) for row in rows]}

    @app.patch("/api/v1/module-documents/{document_id}")
    async def review_module_document(
        document_id: str,
        body: ModuleDocumentReviewBody,
        user: dict = Depends(require_confirmed_user),
    ) -> dict:
        if user.get("role") != "teacher":
            raise HTTPException(status_code=403, detail="Only faculty accounts can publish or discard generated module notes.")
        status = body.status.strip().lower()
        if status not in {"published", "discarded"}:
            raise HTTPException(status_code=400, detail="Status must be either 'published' or 'discarded'.")
        now = _now_iso()
        with db.connect() as conn:
            row = conn.execute("SELECT * FROM module_documents WHERE id = ?", (document_id,)).fetchone()
            if not row or not _teacher_can_access_subject(user, row["subject_id"]):
                raise HTTPException(status_code=404, detail="Generated module document not found.")
            conn.execute(
                "UPDATE module_documents SET status = ?, reviewed_by = ?, reviewed_at = ?, updated_at = ? WHERE id = ?",
                (status, user["id"], now, now, document_id),
            )
            updated = conn.execute("SELECT * FROM module_documents WHERE id = ?", (document_id,)).fetchone()
        return {"ok": True, "document": db.module_document_row_to_dict(updated)}

    return app


app = create_app()
