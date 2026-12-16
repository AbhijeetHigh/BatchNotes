from collections import defaultdict
from datetime import datetime, timedelta, timezone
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
from fastapi.middleware.gzip import GZipMiddleware
from fastapi.responses import JSONResponse, Response
from pydantic import BaseModel

from .ai import analyze_note_content, build_combined_source, build_heuristic_review, ocr_pdf_bytes, synthesize_module_notes
from .auth import (
    FirebaseDeletionConfigError,
    FirebaseDeletionError,
    FirebaseVerifier,
    delete_firebase_user,
    extract_provider,
    has_firebase_admin_config,
    has_firebase_delete_config,
    is_fresh_auth,
    needs_age_confirmation,
    needs_profile_completion,
    set_firebase_user_disabled,
)
from .config import Settings
from .db import Database, NOTE_LIST_COLUMNS
from .pdf_utils import extract_pdf_text, read_upload_limited, render_markdown_pdf, validate_pdf_upload
from .permissions import (
    ROLE_RANK_TIER,
    RoleCache,
    authorize,
    build_faculty_note_scope_sql,
    build_moderation_note_scope_sql,
    can,
    faculty_allowed_sections_for_subject,
    faculty_assigned_subject_ids,
    get_env_cr_role,
    get_env_faculty_role,
    is_env_role_allowlisted,
    is_env_super_admin,
    resolve_effective_role,
    validate_role_assignment,
)
from .subjects import (
    SECTIONS,
    STATUS_CORRECTION,
    STATUS_NEEDS_REVIEW,
    STATUS_PENDING,
    STATUS_VERIFIED,
    SUBJECTS,
    SUBJECT_BY_ID,
    get_module,
)

AI_STATUS_CANONICAL = {
    s.lower(): s
    for s in (STATUS_PENDING, STATUS_VERIFIED, STATUS_CORRECTION, STATUS_NEEDS_REVIEW)
}


class _JsonGZipMiddleware(GZipMiddleware):
    """Compress JSON responses >= minimum_size while bypassing binary PDF/download routes."""

    async def __call__(self, scope, receive, send) -> None:
        if scope.get("type") == "http":
            path = str(scope.get("path") or "")
            if path.endswith(("/pdf", "/preview", "/download")):
                await self.app(scope, receive, send)
                return
        await super().__call__(scope, receive, send)
from .object_storage import delete_note_pdf, download_filename_header, huggingface_storage_enabled, read_note_pdf, store_note_pdf


class ProfileUpdateBody(BaseModel):
    fullName: str = ""
    studentId: int | str = ""
    section: str = ""
    ageConfirmed: bool = False


class AdminStudentIdBody(BaseModel):
    studentId: int | str | None = None
    reason: str = ""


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


ALLOWED_REPORT_REASONS = ("copyright", "wrong/misleading", "inappropriate", "spam", "other")
ACTIVE_REPORT_STATUSES = ("open", "cr_confirmed", "cr_rejected")


class ReportNoteBody(BaseModel):
    reason: str = ""
    details: str = ""


class CrReportReviewBody(BaseModel):
    action: str = ""
    reason: str = ""


class ModerationDecisionBody(BaseModel):
    action: str = ""
    reason: str = ""


class ContestNoteBody(BaseModel):
    reason: str = ""


class ContestReviewBody(BaseModel):
    action: str = ""
    reviewNote: str = ""


class ModerateNoteBody(BaseModel):
    action: str = ""
    reason: str = ""


class PermanentDeleteNoteBody(BaseModel):
    confirm: str = ""
    reason: str = ""
    reasonCategory: str = "standard"
    secondConfirm: str = ""


class ResolveReportBody(BaseModel):
    action: str = ""
    resolutionNote: str = ""


class TakedownNoteBody(BaseModel):
    claimantName: str = ""
    claimantContact: str = ""
    reason: str = ""


class SuspendUserBody(BaseModel):
    action: str = ""
    reason: str = ""


class FlagUserBody(BaseModel):
    reason: str = ""


class ResolveUserFlagBody(BaseModel):
    action: str = ""
    resolutionNote: str = ""


class RoleGrantBody(BaseModel):
    userId: str = ""
    role: str = ""
    scopeType: str = ""
    scopeValue: str = ""
    expiresAt: str = ""
    reason: str = ""


class RoleRevokeBody(BaseModel):
    userId: str = ""
    reason: str = ""


ALLOWED_NOTE_SORTS = ("recommended", "newest", "helpful")
ALLOWED_UPLOAD_ROLES = ("student", "cr", "faculty")


class CorrectRoleLabelBody(BaseModel):
    uploadedAsRole: str = ""
    reason: str = ""


privacy_logger = logging.getLogger("batchnotes.privacy")
FirebaseDeleter = Callable[[Settings, str, str], Awaitable[None]]
FirebaseDisabler = Callable[[Settings, str, bool], Awaitable[None]]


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
    firebase_disabler: FirebaseDisabler | None = None,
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
    report_rate_limiter = _SlidingWindowRateLimiter(
        max_requests=cfg.report_rate_limit,
        window_seconds=cfg.report_rate_window_seconds,
    )
    auth_rate_limiter = _SlidingWindowRateLimiter(
        max_requests=cfg.auth_rate_limit,
        window_seconds=cfg.auth_rate_window_seconds,
    )
    upload_rate_limiter = _SlidingWindowRateLimiter(
        max_requests=cfg.upload_rate_limit,
        window_seconds=cfg.upload_rate_window_seconds,
    )
    ai_rate_limiter = _SlidingWindowRateLimiter(
        max_requests=cfg.ai_rate_limit,
        window_seconds=cfg.ai_rate_window_seconds,
    )
    admin_stats_lock = threading.Lock()
    admin_stats_cache: dict[str, object] = {
        "expiresAt": 0.0,
        "generatedAt": "",
        "payload": None,
    }
    ttl_cache_lock = threading.Lock()
    notes_stats_cache: dict[str, tuple[float, dict]] = {}
    moderation_summary_cache: dict[str, tuple[float, dict]] = {}

    def _invalidate_read_caches() -> None:
        with ttl_cache_lock:
            notes_stats_cache.clear()
            moderation_summary_cache.clear()
        with admin_stats_lock:
            admin_stats_cache["payload"] = None
            admin_stats_cache["expiresAt"] = 0.0
    role_cache = RoleCache(ttl_seconds=cfg.role_cache_ttl_seconds)

    app = FastAPI(title="BatchNotes API", version="2.0.0")
    app.add_middleware(_JsonGZipMiddleware, minimum_size=1000)
    app.state.database = db
    app.state.role_cache = role_cache

    def _note_dict(
        row,
        include_extracted_text: bool = True,
        *,
        user_has_voted: bool | None = None,
    ) -> dict:
        return db.note_row_to_dict(
            row,
            include_extracted_text=include_extracted_text,
            show_faculty_name=cfg.show_faculty_name,
            user_has_voted=user_has_voted,
        )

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

    def _client_ip(request: Request) -> str:
        forwarded = request.headers.get("x-forwarded-for", "").split(",")[0].strip()
        if forwarded:
            return forwarded
        return request.client.host if request.client else "unknown"

    def _authenticate_request(
        request: Request,
        auto_provision_teacher: bool = True,
    ) -> tuple[dict, dict, str]:
        client_ip = _client_ip(request)
        if request.url.path.startswith("/api/v1/auth/"):
            if not auth_rate_limiter.allow(f"ip:{client_ip}"):
                raise HTTPException(
                    status_code=429,
                    detail="Too many authentication attempts. Please wait a minute before trying again.",
                )
        auth = request.headers.get("authorization", "")
        if not auth.lower().startswith("bearer "):
            raise HTTPException(status_code=401, detail="Authentication required. Please sign in.")
        token = auth[7:].strip()
        claims = fb_verifier.verify(token)
        if not claims:
            if not auth_rate_limiter.allow(f"fail:{client_ip}"):
                raise HTTPException(
                    status_code=429,
                    detail="Too many failed authentication attempts. Please wait a minute.",
                )
            raise HTTPException(status_code=401, detail="Invalid or expired Firebase session. Please sign in again.")

        uid = str(claims["sub"]).strip()
        email = str(claims.get("email") or "").strip().lower()
        name = str(claims.get("name") or "").strip() or (email.split("@")[0] if "@" in email else "College User")

        firebase_claims = claims.get("firebase")
        sign_in_provider = firebase_claims.get("sign_in_provider") if isinstance(firebase_claims, dict) else None
        email_verified = claims.get("email_verified") is True
        if sign_in_provider != "google.com":
            raise HTTPException(status_code=403, detail="BatchNotes access requires Google sign-in with a verified college account.")
        if not email_verified or "@" not in email:
            raise HTTPException(status_code=403, detail="Use a verified college Google account to access BatchNotes.")
        email_domain = email.rsplit("@", 1)[1]
        env_allowlisted = is_env_role_allowlisted(cfg, uid, email, email_verified, sign_in_provider)
        if not env_allowlisted and email_domain not in (cfg.student_email_domain, cfg.teacher_email_domain):
            raise HTTPException(status_code=403, detail="Only authorised @tint.edu.in student and @tict.edu.in faculty accounts can access BatchNotes.")

        now = _now_iso()
        role_info = resolve_effective_role(
            db, cfg, role_cache, uid, email, email_verified, sign_in_provider, now_iso=now
        )
        effective_role = role_info["role"]
        skip_profile = (
            effective_role in ("faculty", "super_admin")
            or email_domain == cfg.teacher_email_domain
        )

        with db.connect() as conn:
            row = conn.execute("SELECT * FROM students WHERE id = ?", (uid,)).fetchone()
            if row:
                if role_info["role"] == "cr" and not role_info.get("roleScopeValue") and row["section"]:
                    role_info["roleScopeValue"] = row["section"]
                conn.execute(
                    "UPDATE students SET role = ?, full_name = CASE WHEN ? != '' THEN ? ELSE full_name END, email = CASE WHEN ? != '' THEN ? ELSE email END, updated_at = ? WHERE id = ?",
                    (effective_role, name, name, email, email, now, uid),
                )
                row = conn.execute("SELECT * FROM students WHERE id = ?", (uid,)).fetchone()
            elif skip_profile and auto_provision_teacher:
                conn.execute(
                    """
                    INSERT INTO students (id, provider, full_name, email, role, student_id, section, profile_completed, created_at, updated_at)
                    VALUES (?, ?, ?, ?, ?, NULL, '', TRUE, ?, ?)
                    """,
                    (uid, extract_provider(claims), name, email, effective_role, now, now),
                )
                row = conn.execute("SELECT * FROM students WHERE id = ?", (uid,)).fetchone()

        if row:
            if bool(row["suspended"]):
                raise HTTPException(
                    status_code=403,
                    detail="Your BatchNotes account has been suspended. Contact batchnotes maintainers if you believe this is an error.",
                )
            account = db.student_row_to_dict(row, min_age=cfg.min_age)
            account.update(role_info)
            account["skipProfileCompletion"] = skip_profile
            if skip_profile:
                account["profileCompleted"] = True
            if not account["email"] and email:
                account["email"] = email
            if not account["fullName"] and name:
                account["fullName"] = name
            return claims, account, token

        fallback = {
            "id": uid,
            "provider": extract_provider(claims),
            "fullName": name,
            "email": email,
            "studentId": "",
            "section": "",
            "profileCompleted": skip_profile,
            "skipProfileCompletion": skip_profile,
            "ageConfirmedMin": 0,
            "ageConfirmed": False,
            "minAge": cfg.min_age,
            "ageConfirmedAt": "",
            "policyVersionAccepted": "",
            "suspended": False,
            "createdAt": "",
            "updatedAt": "",
        }
        fallback.update(role_info)
        return claims, fallback, token

    def require_user(request: Request) -> dict:
        return _authenticate_request(request, auto_provision_teacher=True)[1]

    def require_confirmed_user(user: dict = Depends(require_user)) -> dict:
        if needs_age_confirmation(user, cfg.min_age):
            raise HTTPException(
                status_code=403,
                detail=f"Confirm that you are {cfg.min_age} or older and have read the Privacy Policy before accessing BatchNotes.",
            )
        return user

    def _require_admin_from_request(request: Request) -> tuple[dict, dict, str]:
        claims, user, raw_token = _authenticate_request(request, auto_provision_teacher=False)
        authorize(user, "admin:access", detail="Access denied.")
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

    @app.get("/")
    def root() -> dict:
        """Friendly root response so opening the Render service URL is not a 404."""
        return {
            "ok": True,
            "service": "BatchNotes API",
            "message": "The BatchNotes backend is running.",
            "health": "/api/v1/health",
            "docs": "/docs",
        }

    @app.get("/api/v1/health")
    def health() -> dict:
        """Render warm-up & liveness check without hitting the database."""
        return {
            "ok": True,
            "service": "batchnotes-fastapi-backend",
            "liveAiConfigured": cfg.has_live_ai_key,
            "storageReady": True,
            "database": db.backend,
            "fileStorage": "huggingface" if huggingface_storage_enabled(cfg) else "local-fallback",
        }

    @app.get("/api/v1/subjects")
    def list_subjects(response: Response) -> dict:
        response.headers["Cache-Control"] = "public, max-age=300"
        return {"ok": True, "subjects": SUBJECTS}

    @app.get("/api/v1/public-config")
    def get_public_config() -> dict:
        """Public non-sensitive site config; never exposes admin UIDs or admin emails."""
        return {
            "ok": True,
            "contactEmail": cfg.contact_email,
            "minAge": cfg.min_age,
            "policyVersion": cfg.policy_version,
        }

    @app.get("/api/v1/ai/status")
    def ai_status() -> dict:
        return {
            "ok": True,
            "liveAiConfigured": cfg.has_live_ai_key,
            "provider": cfg.ai_provider,
            "model": cfg.gemini_model if cfg.ai_provider == "gemini" else cfg.ai_provider,
        }

    @app.get("/api/v1/auth/me")
    def get_me(user: dict = Depends(require_user)) -> dict:
        return {
            "ok": True,
            "user": user,
            "needsProfileCompletion": needs_profile_completion(user),
            "needsAgeConfirmation": needs_age_confirmation(user, cfg.min_age),
            "minAge": cfg.min_age,
            "policyVersion": cfg.policy_version,
        }

    @app.get("/api/v1/admin/me")
    def get_admin_me(request: Request) -> dict:
        _claims, user, _raw_token = _authenticate_request(request, auto_provision_teacher=False)
        return {
            "ok": True,
            "is_admin": can(user, "admin:access"),
            "role": user["role"],
            "roleScopeType": user.get("roleScopeType", "none"),
            "roleScopeValue": user.get("roleScopeValue", ""),
            "roleExpiresAt": user.get("roleExpiresAt", ""),
        }

    @app.get("/api/v1/admin/status")
    def get_admin_status(admin_user: dict = Depends(require_admin)) -> dict:
        authorize(admin_user, "admin:access")
        return {"ok": True, "is_admin": True, "adminUid": admin_user["id"], "role": admin_user["role"]}

    @app.get("/api/v1/admin/stats")
    def get_admin_stats(admin_user: dict = Depends(require_admin)) -> dict:
        authorize(admin_user, "stats:view")
        now_mono = time.monotonic()
        with admin_stats_lock:
            cached_payload = admin_stats_cache.get("payload")
            expires_at = float(admin_stats_cache.get("expiresAt") or 0.0)
            if cached_payload is not None and now_mono < expires_at:
                return {
                    "ok": True,
                    "cached": True,
                    "generatedAt": admin_stats_cache.get("generatedAt", ""),
                    "cacheTtlSeconds": cfg.admin_stats_cache_ttl_seconds,
                    "stats": cached_payload,
                }

        computed = db.get_admin_stats()
        generated_at = _now_iso()
        with admin_stats_lock:
            admin_stats_cache["payload"] = computed
            admin_stats_cache["generatedAt"] = generated_at
            admin_stats_cache["expiresAt"] = time.monotonic() + cfg.admin_stats_cache_ttl_seconds

        return {
            "ok": True,
            "cached": False,
            "generatedAt": generated_at,
            "cacheTtlSeconds": cfg.admin_stats_cache_ttl_seconds,
            "stats": computed,
        }

    @app.post("/api/v1/auth/age-consent")
    def accept_age_consent(body: AgeConsentBody, user: dict = Depends(require_user)) -> dict:
        if not body.ageConfirmed:
            raise HTTPException(
                status_code=400,
                detail=f"You must confirm that you are {cfg.min_age} or older and have read the Privacy Policy.",
            )
        now = _now_iso()
        uid = user["id"]
        with db.connect() as conn:
            existing = conn.execute(
                "SELECT created_at, age_confirmed_min, age_confirmed_at, policy_version_accepted FROM students WHERE id = ?",
                (uid,),
            ).fetchone()
            if existing:
                already_confirmed = (
                    int(existing["age_confirmed_min"] or 0) >= cfg.min_age
                    and bool(existing["age_confirmed_at"])
                )
                next_min = int(existing["age_confirmed_min"] or 0) if already_confirmed else cfg.min_age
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
                        age_confirmed_min = ?,
                        age_confirmed_at = ?,
                        policy_version_accepted = ?,
                        updated_at = ?
                    WHERE id = ?
                    """,
                    (next_min, next_at, next_version, now, uid),
                )
            else:
                conn.execute(
                    """
                    INSERT INTO students (
                        id, provider, full_name, email, role, student_id, section,
                        profile_completed, age_confirmed, age_confirmed_min, age_confirmed_at, policy_version_accepted,
                        created_at, updated_at
                    ) VALUES (?, ?, ?, ?, ?, NULL, '', ?, TRUE, ?, ?, ?, ?, ?)
                    """,
                    (
                        uid,
                        user["provider"],
                        user["fullName"],
                        user["email"],
                        user["role"],
                        bool(user.get("skipProfileCompletion")),
                        cfg.min_age,
                        now,
                        cfg.policy_version,
                        now,
                        now,
                    ),
                )
            row = conn.execute("SELECT * FROM students WHERE id = ?", (uid,)).fetchone()
        updated = db.student_row_to_dict(row, min_age=cfg.min_age)
        updated["role"] = user["role"]
        updated["roleScopeType"] = user.get("roleScopeType", "none")
        updated["roleScopeValue"] = user.get("roleScopeValue", "")
        updated["roleExpiresAt"] = user.get("roleExpiresAt", "")
        updated["skipProfileCompletion"] = bool(user.get("skipProfileCompletion"))
        return {
            "ok": True,
            "user": updated,
            "needsProfileCompletion": needs_profile_completion(updated),
            "needsAgeConfirmation": needs_age_confirmation(updated, cfg.min_age),
            "minAge": cfg.min_age,
        }

    def _parse_student_id_int(raw_value: int | str | None, *, allow_empty: bool = False) -> int | None:
        if raw_value is None:
            if allow_empty:
                return None
            raise HTTPException(status_code=400, detail="Please enter a valid numeric Student ID (3 to 15 digits).")
        if isinstance(raw_value, bool):
            raise HTTPException(status_code=400, detail="Student ID must be a numeric integer.")
        if isinstance(raw_value, int):
            text = str(raw_value)
        else:
            text = raw_value.strip()
        if not text:
            if allow_empty:
                return None
            raise HTTPException(status_code=400, detail="Please enter a valid numeric Student ID (3 to 15 digits).")
        if not text.isdigit() or len(text) < 3 or len(text) > 15:
            raise HTTPException(
                status_code=400,
                detail="Student ID must be a numeric integer (digits only, 3 to 15 digits).",
            )
        parsed = int(text)
        if parsed <= 0:
            raise HTTPException(status_code=400, detail="Student ID must be a positive integer.")
        return parsed

    @app.put("/api/v1/auth/me")
    def put_me(body: ProfileUpdateBody, user: dict = Depends(require_user)) -> dict:
        if user.get("role") in ("faculty", "super_admin") or user.get("skipProfileCompletion"):
            raise HTTPException(status_code=403, detail="Faculty and super admin accounts do not use student profile registration.")
        clean_name = user["fullName"].strip()
        submitted_name = body.fullName.strip()
        if submitted_name and submitted_name.casefold() != clean_name.casefold():
            raise HTTPException(status_code=400, detail="Your name must match the name on your verified Google account.")
        if not _looks_like_plausible_name(clean_name):
            raise HTTPException(status_code=400, detail="The Google account name looks incomplete or invalid. Update your Google profile with your real name and try again.")
        clean_id = _parse_student_id_int(body.studentId, allow_empty=False)
        clean_section = body.section.strip()

        if len(clean_name) < 2:
            raise HTTPException(status_code=400, detail="Please enter your full name.")
        if clean_section not in SECTIONS:
            raise HTTPException(status_code=400, detail="Please select a valid section (CSE 1 to CSE 5).")

        now = _now_iso()
        try:
            with db.connect() as conn:
                existing = conn.execute(
                    "SELECT student_id, created_at, age_confirmed_min, age_confirmed_at, policy_version_accepted FROM students WHERE id = ?",
                    (user["id"],),
                ).fetchone()
                if (
                    existing
                    and existing["student_id"] is not None
                    and int(existing["student_id"]) != clean_id
                ):
                    raise HTTPException(
                        status_code=403,
                        detail="Student ID is locked after onboarding. Contact a super admin to change or clear it.",
                    )
                already_confirmed = bool(
                    existing
                    and int(existing["age_confirmed_min"] or 0) >= cfg.min_age
                    and existing["age_confirmed_at"]
                )
                if not already_confirmed and not body.ageConfirmed:
                    raise HTTPException(
                        status_code=403,
                        detail=f"Please confirm that you are {cfg.min_age} or older and have read the Privacy Policy.",
                    )
                created_at = existing["created_at"] if existing else now
                confirmed_min = int(existing["age_confirmed_min"] or 0) if already_confirmed else cfg.min_age
                confirmed_at = existing["age_confirmed_at"] if already_confirmed else now
                accepted_version = (
                    existing["policy_version_accepted"]
                    if already_confirmed and existing["policy_version_accepted"]
                    else cfg.policy_version
                )
                conn.execute(
                    """
                    INSERT INTO students (
                        id, provider, full_name, email, role, student_id, section,
                        profile_completed, age_confirmed, age_confirmed_min, age_confirmed_at, policy_version_accepted,
                        created_at, updated_at
                    )
                    VALUES (?, ?, ?, ?, ?, ?, ?, TRUE, TRUE, ?, ?, ?, ?, ?)
                    ON CONFLICT(id) DO UPDATE SET
                        full_name = excluded.full_name,
                        email = CASE WHEN excluded.email != '' THEN excluded.email ELSE students.email END,
                        student_id = excluded.student_id,
                        section = excluded.section,
                        profile_completed = TRUE,
                        age_confirmed = TRUE,
                        age_confirmed_min = excluded.age_confirmed_min,
                        age_confirmed_at = excluded.age_confirmed_at,
                        policy_version_accepted = excluded.policy_version_accepted,
                        updated_at = excluded.updated_at
                    """,
                    (
                        user["id"],
                        user["provider"],
                        clean_name,
                        user["email"],
                        user.get("role", "student"),
                        clean_id,
                        clean_section,
                        confirmed_min,
                        confirmed_at,
                        accepted_version,
                        created_at,
                        now,
                    ),
                )
                row = conn.execute("SELECT * FROM students WHERE id = ?", (user["id"],)).fetchone()
        except db.integrity_error:
            raise HTTPException(status_code=409, detail="This Student ID is already registered to another student.")

        updated = db.student_row_to_dict(row, min_age=cfg.min_age)
        updated["roleScopeType"] = user.get("roleScopeType", "none")
        updated["roleScopeValue"] = user.get("roleScopeValue", "")
        updated["roleExpiresAt"] = user.get("roleExpiresAt", "")
        return {
            "ok": True,
            "user": updated,
            "needsProfileCompletion": False,
            "needsAgeConfirmation": False,
            "minAge": cfg.min_age,
        }

    async def _execute_account_deletion(
        uid: str,
        *,
        raw_token: str = "",
        admin_actor_uid: str | None = None,
        admin_reason: str = "",
    ) -> dict:
        deleter = firebase_deleter or delete_firebase_user
        if firebase_deleter is None:
            if admin_actor_uid is not None and not has_firebase_admin_config(cfg):
                raise HTTPException(
                    status_code=503,
                    detail="Firebase service-account credentials (FIREBASE_SERVICE_ACCOUNT_JSON) are required to delete another user account.",
                )
            if admin_actor_uid is None and not has_firebase_delete_config(cfg):
                raise HTTPException(
                    status_code=503,
                    detail="Account deletion is not configured on the server.",
                )

        now = _now_iso()
        anon_ref = db.anonymize_user_reference(uid)
        with db.connect() as conn:
            note_rows = conn.execute(
                "SELECT id, storage_rel_path FROM notes WHERE contributor_id = ?",
                (uid,),
            ).fetchall()
            queued_rows = conn.execute(
                "SELECT id, storage_rel_path FROM storage_cleanup_jobs WHERE user_id = ?",
                (uid,),
            ).fetchall()
            voted_other_rows = conn.execute(
                "SELECT DISTINCT note_id FROM note_votes WHERE user_id = ?",
                (uid,),
            ).fetchall()
            conn.execute("DELETE FROM note_votes WHERE user_id = ?", (uid,))
            conn.execute(
                "DELETE FROM note_votes WHERE note_id IN (SELECT id FROM notes WHERE contributor_id = ?)",
                (uid,),
            )
            for vrow in voted_other_rows:
                conn.execute(
                    "UPDATE notes SET helpful_count = (SELECT COUNT(*) FROM note_votes WHERE note_id = ?) WHERE id = ?",
                    (vrow["note_id"], vrow["note_id"]),
                )
            conn.execute(
                "DELETE FROM note_contests WHERE uploader_id = ? OR note_id IN (SELECT id FROM notes WHERE contributor_id = ?)",
                (uid, uid),
            )
            conn.execute(
                "DELETE FROM reports WHERE reporter_user_id = ? OR note_id IN (SELECT id FROM notes WHERE contributor_id = ?)",
                (uid, uid),
            )
            conn.execute("DELETE FROM notes WHERE contributor_id = ?", (uid,))
            conn.execute("DELETE FROM faculty_assignments WHERE faculty_id = ?", (uid,))
            conn.execute("DELETE FROM user_flags WHERE target_user_id = ? OR flagged_by = ?", (uid, uid))
            conn.execute("DELETE FROM user_roles WHERE user_id = ?", (uid,))
            conn.execute("UPDATE user_roles SET granted_by = ? WHERE granted_by = ?", (anon_ref, uid))
            conn.execute(
                """
                UPDATE module_documents
                SET generated_by = CASE WHEN generated_by = ? THEN '' ELSE generated_by END,
                    reviewed_by = CASE WHEN reviewed_by = ? THEN '' ELSE reviewed_by END
                WHERE generated_by = ? OR reviewed_by = ?
                """,
                (uid, uid, uid, uid),
            )
            conn.execute(
                "UPDATE audit_log SET target_id = ? WHERE target_type = 'user' AND target_id = ?",
                (anon_ref, uid),
            )
            conn.execute(
                "UPDATE audit_log SET actor_user_id = ?, admin_uid = ? WHERE actor_user_id = ? OR admin_uid = ?",
                (anon_ref, anon_ref, uid, uid),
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

        try:
            await deleter(cfg, uid, "" if admin_actor_uid else raw_token)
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

        with db.connect() as conn:
            conn.execute("DELETE FROM students WHERE id = ?", (uid,))
            if admin_actor_uid:
                reason_suffix = f" ({admin_reason})" if admin_reason else ""
                db.write_audit_log(
                    conn,
                    admin_actor_uid,
                    "user_deleted_by_admin",
                    "user",
                    anon_ref,
                    actor_role="super_admin",
                    scope="global",
                    reason=f"Deleted user via account deletion pipeline (notes={len(note_rows)}, files={deleted_files_count}){reason_suffix}"[:200],
                    created_at=now,
                )
        role_cache.invalidate(uid)
        _invalidate_read_caches()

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
        return await _execute_account_deletion(uid, raw_token=raw_token)

    @app.get("/api/v1/admin/users")
    def admin_list_users(
        q: str = Query(default=""),
        status: str = Query(default="all"),
        page: int = Query(default=1, ge=1),
        limit: int = Query(default=20, ge=1, le=100),
        admin_user: dict = Depends(require_admin),
    ) -> dict:
        authorize(admin_user, "user:list_full")
        status_filter = status.strip().lower() or "all"
        if status_filter not in ("all", "active", "suspended"):
            raise HTTPException(status_code=400, detail="status must be one of: all, active, suspended.")

        clauses: list[str] = []
        args: list[object] = []
        search_term = q.strip().lower()
        if search_term:
            like = f"%{search_term}%"
            clauses.append("(LOWER(s.full_name) LIKE ? OR LOWER(s.student_id) LIKE ? OR LOWER(s.email) LIKE ? OR LOWER(s.id) LIKE ?)")
            args.extend([like, like, like, like])
        if status_filter == "active":
            clauses.append("NOT s.suspended" if db.backend == "postgresql" else "s.suspended = 0")
        elif status_filter == "suspended":
            clauses.append("s.suspended" if db.backend == "postgresql" else "s.suspended = 1")

        where_sql = f"WHERE {' AND '.join(clauses)}" if clauses else ""
        offset = (page - 1) * limit

        with db.connect() as conn:
            total = int(
                conn.execute(f"SELECT COUNT(*) AS cnt FROM students s {where_sql}", args).fetchone()["cnt"]
            )
            rows = conn.execute(
                f"""
                SELECT
                    s.id, s.full_name, s.role, s.student_id, s.section,
                    s.suspended, s.created_at,
                    COUNT(n.id) AS notes_count
                FROM students s
                LEFT JOIN notes n ON n.contributor_id = s.id
                {where_sql}
                GROUP BY s.id, s.full_name, s.role, s.student_id, s.section, s.suspended, s.created_at
                ORDER BY s.created_at DESC
                LIMIT ? OFFSET ?
                """,
                [*args, limit, offset],
            ).fetchall()

        total_pages = max(1, (total + limit - 1) // limit)
        items = [
            {
                "id": row["id"],
                "fullName": row["full_name"],
                "role": row["role"],
                "studentId": row["student_id"],
                "section": row["section"],
                "suspended": bool(row["suspended"]),
                "notesCount": int(row["notes_count"]),
                "createdAt": row["created_at"],
            }
            for row in rows
        ]
        return {
            "ok": True,
            "items": items,
            "total": total,
            "page": page,
            "pageSize": limit,
            "totalPages": total_pages,
        }

    @app.get("/api/v1/admin/users/{user_id}")
    def admin_get_user_detail(
        user_id: str,
        admin_user: dict = Depends(require_admin),
    ) -> dict:
        authorize(admin_user, "user:view_detail")
        authorize(admin_user, "user:view_emails")
        now = _now_iso()
        with db.connect() as conn:
            user_row = conn.execute("SELECT * FROM students WHERE id = ?", (user_id,)).fetchone()
            if not user_row:
                raise HTTPException(status_code=404, detail="User account not found.")
            note_rows = conn.execute(
                "SELECT * FROM notes WHERE contributor_id = ? ORDER BY created_at DESC",
                (user_id,),
            ).fetchall()
            db.write_audit_log(
                conn,
                admin_user["id"],
                "user_detail_view",
                "user",
                user_id,
                actor_role=admin_user["role"],
                scope="global",
                reason="Viewed user account detail",
                created_at=now,
            )

        target_role = resolve_effective_role(
            db, cfg, role_cache, user_row["id"], user_row["email"], True, "google.com", now_iso=now
        )
        detail = db.student_row_to_dict(user_row, min_age=cfg.min_age)
        detail.update(target_role)
        return {
            "ok": True,
            "user": detail,
            "notes": [_note_dict(r, include_extracted_text=False) for r in note_rows],
        }

    def _is_last_super_admin(conn, target_uid: str) -> bool:
        now = _now_iso()
        active_rows = conn.execute(
            "SELECT id, email, provider FROM students WHERE NOT suspended"
            if db.backend == "postgres"
            else "SELECT id, email, provider FROM students WHERE suspended = 0"
        ).fetchall()
        db_super_rows = conn.execute(
            """
            SELECT user_id FROM user_roles
            WHERE role = 'super_admin' AND revoked_at = '' AND (expires_at = '' OR expires_at > ?)
            """,
            (now,),
        ).fetchall()
        db_super_ids = {r["user_id"] for r in db_super_rows}
        active_super_ids = {
            r["id"]
            for r in active_rows
            if r["id"] in db_super_ids
            or is_env_super_admin(cfg, r["id"], r["email"], True, r["provider"] or "google.com")
        }
        return target_uid in active_super_ids and len(active_super_ids) <= 1

    @app.post("/api/v1/admin/users/{user_id}/suspend")
    async def admin_suspend_user(
        user_id: str,
        request: Request,
        body: SuspendUserBody,
    ) -> dict:
        action = body.action.strip().lower()
        if action not in ("suspend", "unsuspend"):
            raise HTTPException(status_code=400, detail="action must be one of: suspend, unsuspend.")

        admin_user = require_fresh_admin(request)

        with db.connect() as conn:
            target_row = conn.execute("SELECT * FROM students WHERE id = ?", (user_id,)).fetchone()
            last_super = _is_last_super_admin(conn, user_id) if target_row and action == "suspend" else False
        if not target_row:
            raise HTTPException(status_code=404, detail="User account not found.")

        target_is_env_super = is_env_super_admin(cfg, user_id, target_row["email"], True, "google.com")
        authorize(
            admin_user,
            f"user:{action}",
            {"id": user_id, "isEnvSuperAdmin": target_is_env_super},
            detail="You cannot suspend or unsuspend your own account or an environment super admin.",
        )
        if last_super:
            raise HTTPException(status_code=409, detail="Cannot suspend the last active super admin.")

        reason = body.reason.strip()[:300]
        if len(reason) < 3:
            raise HTTPException(status_code=400, detail=f"Enter a reason to {action} (at least 3 characters).")

        should_disable = action == "suspend"
        disabler = firebase_disabler or set_firebase_user_disabled
        try:
            await disabler(cfg, user_id, should_disable)
        except FirebaseDeletionConfigError as exc:
            raise HTTPException(status_code=503, detail=str(exc))
        except FirebaseDeletionError as exc:
            raise HTTPException(status_code=exc.status_code, detail=exc.message)
        except Exception as exc:
            raise HTTPException(
                status_code=502,
                detail="Could not update Firebase account status. No database suspension state was changed.",
            ) from exc

        now = _now_iso()
        stored_reason = reason if should_disable else ""
        stored_at = now if should_disable else ""
        audit_reason = reason

        with db.connect() as conn:
            conn.execute(
                """
                UPDATE students
                SET suspended = ?, suspended_reason = ?, suspended_at = ?, updated_at = ?
                WHERE id = ?
                """,
                (should_disable, stored_reason, stored_at, now, user_id),
            )
            db.write_audit_log(
                conn,
                admin_user["id"],
                f"user_{action}",
                "user",
                user_id,
                actor_role=admin_user["role"],
                scope="global",
                reason=audit_reason[:200],
                created_at=now,
            )
            updated = conn.execute("SELECT * FROM students WHERE id = ?", (user_id,)).fetchone()
        role_cache.invalidate(user_id)

        return {"ok": True, "user": db.student_row_to_dict(updated, min_age=cfg.min_age)}

    @app.patch("/api/v1/admin/users/{user_id}/student-id")
    def admin_update_student_id(
        user_id: str,
        body: AdminStudentIdBody,
        admin_user: dict = Depends(require_fresh_admin),
    ) -> dict:
        authorize(admin_user, "user:manage", detail="Super admin access required to manage Student IDs.")
        clean_reason = body.reason.strip()[:300]
        if len(clean_reason) < 3:
            raise HTTPException(status_code=400, detail="A reason of at least 3 characters is required.")
        parsed_id = _parse_student_id_int(body.studentId, allow_empty=True)
        now = _now_iso()
        try:
            with db.connect() as conn:
                target = conn.execute("SELECT * FROM students WHERE id = ?", (user_id,)).fetchone()
                if not target:
                    raise HTTPException(status_code=404, detail="User not found.")
                conn.execute(
                    """
                    UPDATE students
                    SET student_id = ?,
                        profile_completed = CASE WHEN ? IS NULL THEN FALSE ELSE profile_completed END,
                        updated_at = ?
                    WHERE id = ?
                    """,
                    (parsed_id, parsed_id, now, user_id),
                )
                if parsed_id is not None:
                    conn.execute(
                        "UPDATE notes SET contributor_student_id = ?, updated_at = ? WHERE contributor_id = ?",
                        (str(parsed_id), now, user_id),
                    )
                action = "user_student_id_cleared" if parsed_id is None else "user_student_id_updated"
                db.write_audit_log(
                    conn,
                    admin_user["id"],
                    action,
                    "user",
                    user_id,
                    actor_role=admin_user["role"],
                    scope="global",
                    reason=clean_reason[:200],
                    created_at=now,
                )
                updated = conn.execute("SELECT * FROM students WHERE id = ?", (user_id,)).fetchone()
        except db.integrity_error:
            raise HTTPException(status_code=409, detail="This Student ID is already assigned to another student.")
        role_cache.invalidate(user_id)
        return {"ok": True, "user": db.student_row_to_dict(updated, min_age=cfg.min_age)}

    @app.delete("/api/v1/admin/users/{user_id}")
    async def admin_delete_user(
        user_id: str,
        confirm: str = Query(default=""),
        reason: str = Query(default=""),
        admin_user: dict = Depends(require_fresh_admin),
    ) -> dict:
        if confirm != "PERMANENT_DELETE":
            raise HTTPException(
                status_code=400,
                detail="Explicit confirmation (?confirm=PERMANENT_DELETE) is required to delete a user account.",
            )
        clean_reason = reason.strip()[:300]
        if len(clean_reason) < 3:
            raise HTTPException(
                status_code=400,
                detail="A mandatory deletion reason (at least 3 characters) is required.",
            )

        with db.connect() as conn:
            existing = conn.execute("SELECT id, email FROM students WHERE id = ?", (user_id,)).fetchone()
            last_super = _is_last_super_admin(conn, user_id) if existing else False
        if not existing:
            raise HTTPException(status_code=404, detail="User account not found.")

        target_is_env_super = is_env_super_admin(cfg, user_id, existing["email"], True, "google.com")
        authorize(
            admin_user,
            "user:delete",
            {"id": user_id, "isEnvSuperAdmin": target_is_env_super},
            detail="Cannot delete your own account from user management or an environment super admin.",
        )
        if last_super:
            raise HTTPException(status_code=409, detail="Cannot delete the last active super admin.")

        return await _execute_account_deletion(
            user_id,
            admin_actor_uid=admin_user["id"],
            admin_reason=clean_reason,
        )

    @app.get("/api/v1/faculty/students")
    def faculty_list_students(
        q: str = Query(default=""),
        section: str = Query(default=""),
        page: int = Query(default=1, ge=1),
        limit: int = Query(default=20, ge=1, le=100),
        user: dict = Depends(require_confirmed_user),
    ) -> dict:
        """Limited student directory for faculty/super_admin: no email, studentId, or auth fields."""
        authorize(user, "user:list_limited")
        search = q.strip()
        clauses: list[str] = []
        args: list[object] = []

        if user.get("role") == "faculty" and user.get("roleScopeType") == "section" and user.get("roleScopeValue"):
            clauses.append("s.section = ?")
            args.append(user["roleScopeValue"])
        elif section.strip() and section.strip() != "ALL":
            clauses.append("s.section = ?")
            args.append(section.strip())

        if search:
            clauses.append("LOWER(s.full_name) LIKE LOWER(?)")
            args.append(f"%{search}%")

        where_sql = f"WHERE {' AND '.join(clauses)}" if clauses else ""
        offset = (page - 1) * limit
        now = _now_iso()

        with db.connect() as conn:
            total = int(
                conn.execute(f"SELECT COUNT(*) AS cnt FROM students s {where_sql}", args).fetchone()["cnt"]
            )
            rows = conn.execute(
                f"""
                SELECT s.id, s.full_name, s.section, s.role, s.email, s.provider,
                       s.suspended, s.created_at, COUNT(n.id) AS notes_count
                FROM students s
                LEFT JOIN notes n ON n.contributor_id = s.id
                {where_sql}
                GROUP BY s.id, s.full_name, s.section, s.role, s.email, s.provider, s.suspended, s.created_at
                ORDER BY s.created_at DESC
                LIMIT ? OFFSET ?
                """,
                [*args, limit, offset],
            ).fetchall()
            role_rows = conn.execute(
                """
                SELECT user_id, role FROM user_roles
                WHERE revoked_at = '' AND (expires_at = '' OR expires_at > ?)
                """,
                (now,),
            ).fetchall()

        active_roles = {r["user_id"]: r["role"] for r in role_rows}
        items = []
        for row in rows:
            uid_val = row["id"]
            row_provider = row["provider"] or "google.com"
            if is_env_super_admin(cfg, uid_val, row["email"], True, row_provider):
                eff_role = "super_admin"
            elif get_env_faculty_role(cfg, row["email"], True, row_provider) is not None:
                eff_role = "faculty"
            elif get_env_cr_role(cfg, row["email"], True, row_provider) is not None:
                eff_role = "cr"
            elif uid_val in active_roles:
                eff_role = active_roles[uid_val]
            else:
                eff_role = row["role"] or "student"
            items.append(
                {
                    "id": uid_val,
                    "fullName": row["full_name"],
                    "section": row["section"] or "",
                    "role": eff_role,
                    "joinedAt": row["created_at"],
                    "notesCount": int(row["notes_count"] or 0),
                    "status": "suspended" if bool(row["suspended"]) else "active",
                }
            )

        total_pages = max(1, (total + limit - 1) // limit)
        return {
            "ok": True,
            "items": items,
            "total": total,
            "page": page,
            "pageSize": limit,
            "totalPages": total_pages,
        }

    @app.post("/api/v1/faculty/users/{user_id}/flag", status_code=201)
    def faculty_flag_user(
        user_id: str,
        body: FlagUserBody,
        user: dict = Depends(require_confirmed_user),
    ) -> dict:
        authorize(
            user,
            "user:flag",
            {"id": user_id},
            detail="You cannot flag yourself or you lack permission to flag users.",
        )
        reason = body.reason.strip()[:400]
        if len(reason) < 5:
            raise HTTPException(
                status_code=400,
                detail="Please describe why this user is being flagged (at least 5 characters).",
            )

        now = _now_iso()
        flag_id = f"uflag_{secrets.token_hex(8)}"
        with db.connect() as conn:
            target = conn.execute("SELECT id FROM students WHERE id = ?", (user_id,)).fetchone()
            if not target:
                raise HTTPException(status_code=404, detail="User account not found.")
            try:
                conn.execute(
                    """
                    INSERT INTO user_flags (
                        id, target_user_id, flagged_by, reason, status, created_at, reviewed_by, reviewed_at, resolution_note
                    ) VALUES (?, ?, ?, ?, 'open', ?, '', '', '')
                    """,
                    (flag_id, user_id, user["id"], reason, now),
                )
            except Exception as exc:
                err_text = str(exc).lower()
                if "unique" in err_text or "constraint" in err_text:
                    raise HTTPException(
                        status_code=409,
                        detail="You already have an open flag on this user pending super admin review.",
                    ) from exc
                raise
            db.write_audit_log(
                conn,
                user["id"],
                "user_flagged",
                "user",
                user_id,
                actor_role=user["role"],
                scope=user.get("roleScopeValue") or user.get("roleScopeType") or "",
                reason=reason[:200],
                created_at=now,
            )
            created = conn.execute("SELECT * FROM user_flags WHERE id = ?", (flag_id,)).fetchone()
        return {"ok": True, "flag": db.user_flag_row_to_dict(created)}

    @app.get("/api/v1/admin/user-flags")
    def admin_list_user_flags(
        status: str = Query(default="open"),
        admin_user: dict = Depends(require_admin),
    ) -> dict:
        authorize(admin_user, "admin:access", detail="Not found.")
        status_filter = status.strip().lower()
        if status_filter not in ("open", "all"):
            raise HTTPException(status_code=400, detail="status must be 'open' or 'all'.")
        where_sql = "WHERE f.status = 'open'" if status_filter == "open" else ""
        with db.connect() as conn:
            rows = conn.execute(
                f"""
                SELECT f.*,
                       t.full_name AS target_name, t.email AS target_email, t.section AS target_section, t.suspended AS target_suspended,
                       fl.full_name AS flagger_name, fl.role AS flagger_role
                FROM user_flags f
                LEFT JOIN students t ON t.id = f.target_user_id
                LEFT JOIN students fl ON fl.id = f.flagged_by
                {where_sql}
                ORDER BY f.created_at DESC
                """
            ).fetchall()
        items = []
        for row in rows:
            item = db.user_flag_row_to_dict(row)
            item["targetName"] = row["target_name"] or "Unknown User"
            item["targetEmail"] = row["target_email"] or ""
            item["targetSection"] = row["target_section"] or ""
            item["targetSuspended"] = bool(row["target_suspended"]) if row["target_suspended"] is not None else False
            item["flaggerName"] = row["flagger_name"] or row["flagged_by"]
            item["flaggerRole"] = row["flagger_role"] or "faculty"
            items.append(item)
        return {"ok": True, "items": items}

    @app.post("/api/v1/admin/user-flags/{flag_id}/resolve")
    def admin_resolve_user_flag(
        flag_id: str,
        body: ResolveUserFlagBody,
        admin_user: dict = Depends(require_admin),
    ) -> dict:
        authorize(admin_user, "admin:access", detail="Not found.")
        action = body.action.strip().lower()
        if action not in ("reviewed", "dismissed"):
            raise HTTPException(status_code=400, detail="action must be 'reviewed' or 'dismissed'.")
        note = body.resolutionNote.strip()[:300]
        now = _now_iso()
        with db.connect() as conn:
            existing = conn.execute("SELECT * FROM user_flags WHERE id = ?", (flag_id,)).fetchone()
            if not existing:
                raise HTTPException(status_code=404, detail="User flag not found.")
            conn.execute(
                """
                UPDATE user_flags
                SET status = ?, reviewed_by = ?, reviewed_at = ?, resolution_note = ?
                WHERE id = ?
                """,
                (action, admin_user["id"], now, note, flag_id),
            )
            db.write_audit_log(
                conn,
                admin_user["id"],
                f"user_flag_{action}",
                "user",
                existing["target_user_id"],
                actor_role=admin_user["role"],
                scope="global",
                reason=(note or f"Flag {action}")[:200],
                created_at=now,
            )
            updated = conn.execute("SELECT * FROM user_flags WHERE id = ?", (flag_id,)).fetchone()
        return {"ok": True, "flag": db.user_flag_row_to_dict(updated)}

    @app.get("/api/v1/admin/roles")
    def admin_list_roles(
        includeInactive: bool = Query(default=False),
        admin_user: dict = Depends(require_admin),
    ) -> dict:
        authorize(admin_user, "role:list")
        now_dt = datetime.now(timezone.utc)
        now = now_dt.isoformat().replace("+00:00", "Z")
        soon_cutoff = (now_dt + timedelta(days=7)).isoformat().replace("+00:00", "Z")
        with db.connect() as conn:
            if includeInactive:
                rows = conn.execute(
                    """
                    SELECT r.*, s.full_name, s.email, s.student_id, s.section
                    FROM user_roles r
                    LEFT JOIN students s ON s.id = r.user_id
                    ORDER BY r.granted_at DESC
                    """
                ).fetchall()
            else:
                rows = conn.execute(
                    """
                    SELECT r.*, s.full_name, s.email, s.student_id, s.section
                    FROM user_roles r
                    LEFT JOIN students s ON s.id = r.user_id
                    WHERE r.revoked_at = '' AND (r.expires_at = '' OR r.expires_at > ?)
                    ORDER BY r.granted_at DESC
                    """,
                    (now,),
                ).fetchall()

        items = []
        for row in rows:
            entry = db.user_role_row_to_dict(row)
            entry["fullName"] = row["full_name"] or ""
            entry["email"] = row["email"] or ""
            entry["studentId"] = row["student_id"] or ""
            entry["userSection"] = row["section"] or ""
            exp = entry.get("expiresAt") or ""
            entry["expiringSoon"] = bool(
                not entry.get("revokedAt") and exp and now < exp <= soon_cutoff
            )
            items.append(entry)
        return {"ok": True, "items": items}

    @app.get("/api/v1/admin/roles/candidates")
    def admin_search_role_candidates(
        q: str = Query(default=""),
        admin_user: dict = Depends(require_admin),
    ) -> dict:
        authorize(admin_user, "role:list")
        search = q.strip()
        now = _now_iso()
        with db.connect() as conn:
            if search:
                rows = conn.execute(
                    """
                    SELECT id, full_name, email, student_id, section, role, suspended, provider
                    FROM students
                    WHERE LOWER(full_name) LIKE LOWER(?)
                    ORDER BY full_name ASC
                    LIMIT 15
                    """,
                    (f"%{search}%",),
                ).fetchall()
            else:
                rows = conn.execute(
                    """
                    SELECT id, full_name, email, student_id, section, role, suspended, provider
                    FROM students
                    ORDER BY created_at DESC
                    LIMIT 15
                    """
                ).fetchall()
            active_roles = {
                r["user_id"]: r["role"]
                for r in conn.execute(
                    """
                    SELECT user_id, role FROM user_roles
                    WHERE revoked_at = '' AND (expires_at = '' OR expires_at > ?)
                    """,
                    (now,),
                ).fetchall()
            }

        items = []
        for row in rows:
            uid_val = row["id"]
            row_provider = row["provider"] or "google.com"
            env_super = is_env_super_admin(cfg, uid_val, row["email"], True, row_provider)
            env_fac = get_env_faculty_role(cfg, row["email"], True, row_provider)
            env_cr = get_env_cr_role(cfg, row["email"], True, row_provider)
            resolved_role = (
                "super_admin"
                if env_super
                else (
                    "faculty"
                    if env_fac is not None
                    else (
                        "cr"
                        if env_cr is not None
                        else (active_roles.get(uid_val) or row["role"] or "student")
                    )
                )
            )
            items.append(
                {
                    "id": uid_val,
                    "fullName": row["full_name"] or "",
                    "email": row["email"] or "",
                    "studentId": row["student_id"] or "",
                    "section": row["section"] or "",
                    "role": resolved_role,
                    "suspended": bool(row["suspended"]),
                    "isEnvSuperAdmin": env_super,
                    "activeRole": active_roles.get(uid_val, ""),
                }
            )
        return {"ok": True, "items": items}

    @app.post("/api/v1/admin/roles/grant")
    def admin_grant_role(
        body: RoleGrantBody,
        admin_user: dict = Depends(require_fresh_admin),
    ) -> dict:
        target_uid = body.userId.strip()
        if not target_uid:
            raise HTTPException(status_code=400, detail="userId is required.")

        with db.connect() as conn:
            target_row = conn.execute("SELECT * FROM students WHERE id = ?", (target_uid,)).fetchone()
        if not target_row:
            raise HTTPException(status_code=404, detail="Target user account not found.")

        target_is_env_super = is_env_super_admin(cfg, target_uid, target_row["email"], True, "google.com")
        authorize(
            admin_user,
            "role:grant",
            {"id": target_uid, "isEnvSuperAdmin": target_is_env_super},
            detail="Cannot grant roles to yourself or an environment super admin.",
        )
        if bool(target_row["suspended"]):
            raise HTTPException(status_code=400, detail="Cannot grant an elevated role to a suspended user.")

        clean_role, clean_scope_type, clean_scope_value, clean_expires = validate_role_assignment(
            body.role, body.scopeType, body.scopeValue, body.expiresAt
        )
        now = _now_iso()
        role_id = f"role_{secrets.token_hex(8)}"
        reason = body.reason.strip()[:300] or f"Granted {clean_role} ({clean_scope_type}:{clean_scope_value})"

        with db.connect() as conn:
            conn.execute(
                "UPDATE user_roles SET revoked_at = ? WHERE user_id = ? AND revoked_at = ''",
                (now, target_uid),
            )
            conn.execute(
                """
                INSERT INTO user_roles (id, user_id, role, scope_type, scope_value, granted_by, granted_at, expires_at, revoked_at)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, '')
                """,
                (role_id, target_uid, clean_role, clean_scope_type, clean_scope_value, admin_user["id"], now, clean_expires),
            )
            conn.execute("UPDATE students SET role = ?, updated_at = ? WHERE id = ?", (clean_role, now, target_uid))
            db.write_audit_log(
                conn,
                admin_user["id"],
                "role_grant",
                "user",
                target_uid,
                actor_role=admin_user["role"],
                scope=f"{clean_scope_type}:{clean_scope_value}",
                reason=f"{clean_role} — {reason}"[:200],
                created_at=now,
            )
            created = conn.execute("SELECT * FROM user_roles WHERE id = ?", (role_id,)).fetchone()

        role_cache.invalidate(target_uid)
        return {"ok": True, "role": db.user_role_row_to_dict(created)}

    @app.post("/api/v1/admin/roles/revoke")
    def admin_revoke_role(
        body: RoleRevokeBody,
        admin_user: dict = Depends(require_fresh_admin),
    ) -> dict:
        target_uid = body.userId.strip()
        if not target_uid:
            raise HTTPException(status_code=400, detail="userId is required.")

        with db.connect() as conn:
            target_row = conn.execute("SELECT * FROM students WHERE id = ?", (target_uid,)).fetchone()
        if not target_row:
            raise HTTPException(status_code=404, detail="Target user account not found.")

        target_is_env_super = is_env_super_admin(cfg, target_uid, target_row["email"], True, "google.com")
        authorize(
            admin_user,
            "role:revoke",
            {"id": target_uid, "isEnvSuperAdmin": target_is_env_super},
            detail="Environment super admin roles cannot be revoked.",
        )

        now = _now_iso()
        reason = body.reason.strip()[:300] or "Revoked elevated role"
        with db.connect() as conn:
            active_row = conn.execute(
                "SELECT * FROM user_roles WHERE user_id = ? AND revoked_at = ''",
                (target_uid,),
            ).fetchone()
            conn.execute(
                "UPDATE user_roles SET revoked_at = ? WHERE user_id = ? AND revoked_at = ''",
                (now, target_uid),
            )
            conn.execute("UPDATE students SET role = 'student', updated_at = ? WHERE id = ?", (now, target_uid))
            prev_scope = f"{active_row['scope_type']}:{active_row['scope_value']}" if active_row else ""
            db.write_audit_log(
                conn,
                admin_user["id"],
                "role_revoke",
                "user",
                target_uid,
                actor_role=admin_user["role"],
                scope=prev_scope or "global",
                reason=reason[:200],
                created_at=now,
            )

        role_cache.invalidate(target_uid)
        return {"ok": True, "revoked": True, "userId": target_uid}

    @app.get("/api/v1/admin/audit")
    def admin_list_audit_log(
        page: int = Query(default=1, ge=1),
        limit: int = Query(default=25, ge=1, le=100),
        action: str = Query(default=""),
        targetType: str = Query(default=""),
        admin_user: dict = Depends(require_admin),
    ) -> dict:
        authorize(admin_user, "audit:view")
        clauses: list[str] = []
        args: list[object] = []
        action_filter = action.strip()
        target_filter = targetType.strip()
        if action_filter:
            clauses.append("action = ?")
            args.append(action_filter)
        if target_filter:
            clauses.append("target_type = ?")
            args.append(target_filter)

        where_sql = f"WHERE {' AND '.join(clauses)}" if clauses else ""
        offset = (page - 1) * limit

        with db.connect() as conn:
            total = int(
                conn.execute(f"SELECT COUNT(*) AS cnt FROM audit_log {where_sql}", args).fetchone()["cnt"]
            )
            rows = conn.execute(
                f"SELECT * FROM audit_log {where_sql} ORDER BY created_at DESC LIMIT ? OFFSET ?",
                [*args, limit, offset],
            ).fetchall()
            action_rows = conn.execute("SELECT DISTINCT action FROM audit_log ORDER BY action ASC").fetchall()
            target_rows = conn.execute("SELECT DISTINCT target_type FROM audit_log ORDER BY target_type ASC").fetchall()

        total_pages = max(1, (total + limit - 1) // limit)
        return {
            "ok": True,
            "items": [db.audit_row_to_dict(r) for r in rows],
            "total": total,
            "page": page,
            "pageSize": limit,
            "totalPages": total_pages,
            "filters": {
                "actions": [r["action"] for r in action_rows if r["action"]],
                "targetTypes": [r["target_type"] for r in target_rows if r["target_type"]],
            },
        }

    @app.get("/api/v1/notes/stats")
    def note_stats(user: dict = Depends(require_confirmed_user)) -> dict:
        uid = user["id"]
        now_mono = time.monotonic()
        with ttl_cache_lock:
            cached = notes_stats_cache.get(uid)
            if cached is not None and now_mono < cached[0]:
                return {"ok": True, "stats": cached[1], "cached": True}
        stats_payload = db.get_stats(uid)
        with ttl_cache_lock:
            if len(notes_stats_cache) > 512:
                notes_stats_cache.clear()
            notes_stats_cache[uid] = (time.monotonic() + cfg.notes_stats_cache_ttl_seconds, stats_payload)
        return {"ok": True, "stats": stats_payload, "cached": False}

    @app.get("/api/v1/notes")
    def list_notes(
        query: str | None = None,
        subjectId: str | None = None,
        section: str | None = None,
        module: int = Query(default=0),
        aiStatus: str | None = None,
        contributorId: str | None = None,
        sort: str = Query(default="recommended"),
        page: int = Query(default=1, ge=1),
        limit: int = Query(default=20, ge=1, le=200),
        user: dict = Depends(require_confirmed_user),
    ) -> dict:
        sort_mode = sort.strip().lower() or "recommended"
        if sort_mode not in ALLOWED_NOTE_SORTS:
            raise HTTPException(
                status_code=400,
                detail="sort must be one of: recommended, newest, helpful.",
            )

        clauses: list[str] = ["visibility = 'visible'"]
        args: list[object] = []
        if user.get("role") == "faculty":
            scope_clause, scope_args = build_faculty_note_scope_sql(user)
            clauses.append(scope_clause)
            args.extend(scope_args)

        if subjectId and subjectId.strip():
            clauses.append("subject_id = ?")
            args.append(subjectId.strip().lower())
        if section and section.strip():
            clauses.append("contributor_section = ?")
            args.append(section.strip().upper())
        if module > 0:
            clauses.append("module_number = ?")
            args.append(module)
        if aiStatus and aiStatus.strip():
            raw_status = aiStatus.strip()
            clauses.append("ai_status = ?")
            args.append(AI_STATUS_CANONICAL.get(raw_status.lower(), raw_status))
        if contributorId and contributorId.strip():
            clauses.append("contributor_id = ?")
            args.append(contributorId.strip())

        clean_q = (query or "").strip().lower()
        if clean_q:
            tokens = re.findall(r"[\w]+", clean_q)
            if not tokens:
                clauses.append("1 = 0")
            elif db.backend == "postgres":
                clauses.append("search_tsv @@ plainto_tsquery('simple', ?)")
                args.append(" ".join(tokens))
            else:
                fts_cols = (
                    "topic subject_name module_title description file_name "
                    "contributor_student_id contributor_section source_text extracted_pdf_text"
                )
                if cfg.show_faculty_name:
                    fts_cols += " contributor_name"
                match_terms = " ".join(f'"{tok}"*' for tok in tokens)
                clauses.append("id IN (SELECT note_id FROM notes_fts WHERE notes_fts MATCH ?)")
                args.append(f"{{{fts_cols}}} : {match_terms}")

        if sort_mode == "newest":
            order_sql = "ORDER BY created_at DESC, id DESC"
        elif sort_mode == "helpful":
            order_sql = "ORDER BY helpful_count DESC, created_at DESC, id DESC"
        else:
            order_sql = "ORDER BY role_tier DESC, helpful_count DESC, created_at DESC, id DESC"

        where_sql = " WHERE " + " AND ".join(clauses)
        offset = (page - 1) * limit

        with db.connect() as conn:
            total = int(conn.execute(f"SELECT COUNT(*) AS cnt FROM notes{where_sql}", args).fetchone()["cnt"])
            rows = conn.execute(
                f"SELECT {NOTE_LIST_COLUMNS} FROM notes{where_sql} {order_sql} LIMIT ? OFFSET ?",
                [*args, limit, offset],
            ).fetchall()
            voted_ids: set[str] = set()
            if rows:
                note_ids = [r["id"] for r in rows]
                placeholders = ", ".join("?" for _ in note_ids)
                vote_rows = conn.execute(
                    f"SELECT note_id FROM note_votes WHERE user_id = ? AND note_id IN ({placeholders})",
                    [user["id"], *note_ids],
                ).fetchall()
                voted_ids = {vr["note_id"] for vr in vote_rows}

        total_pages = max(1, (total + limit - 1) // limit)
        notes = [
            _note_dict(r, include_extracted_text=False, user_has_voted=(r["id"] in voted_ids))
            for r in rows
        ]
        return {
            "ok": True,
            "notes": notes,
            "total": total,
            "page": page,
            "pageSize": limit,
            "totalPages": total_pages,
            "sort": sort_mode,
        }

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
        authorize(user, "note:upload", detail="You do not have permission to upload contributions.")
        if not upload_rate_limiter.allow(user["id"]):
            raise HTTPException(
                status_code=429,
                detail="Too many note uploads. Please wait a minute before uploading again.",
            )
        if user.get("role") in ("student", "cr") and needs_profile_completion(user):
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
        if user.get("role") in ("student", "cr"):
            if requested_section and requested_section != user["section"]:
                raise HTTPException(status_code=403, detail="You can upload contributions only under your registered section.")
            clean_section = user["section"]
        else:
            clean_section = requested_section or user.get("section") or SECTIONS[0]
        if clean_section not in SECTIONS:
            raise HTTPException(status_code=400, detail="Please select a valid section (CSE 1 to CSE 5).")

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
        rel_path = await asyncio.to_thread(
            store_note_pdf,
            cfg,
            subject["id"],
            module["number"],
            clean_section,
            note_id,
            clean_name,
            raw_bytes,
        )
        extracted = await asyncio.to_thread(extract_pdf_text, raw_bytes)
        now = _now_iso()
        active_role = str(user.get("role") or "student").lower()
        uploaded_as_role = active_role if active_role in ALLOWED_UPLOAD_ROLES else "student"
        role_tier = ROLE_RANK_TIER[uploaded_as_role]

        try:
            with db.connect() as conn:
                conn.execute(
                    """
                    INSERT INTO notes (
                        id, subject_id, subject_code, subject_name, module_number, module_title,
                        topic, description, source_text, extracted_pdf_text,
                        file_name, file_size_bytes, file_type, storage_rel_path,
                        contributor_id, contributor_name, contributor_student_id, contributor_section,
                        ai_status, ai_review_json, uploaded_as_role, role_tier, helpful_count, created_at, updated_at
                    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, ?, ?, 0, ?, ?)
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
                        uploaded_as_role,
                        role_tier,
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

        return {"ok": True, "note": _note_dict(row, include_extracted_text=True)}

    @app.get("/api/v1/notes/my-notices")
    def get_my_moderation_notices(user: dict = Depends(require_confirmed_user)) -> dict:
        """Private uploader notices: neutral while pending review; shows reason & contest action once hidden/removed."""
        uid = user["id"]
        with db.connect() as conn:
            note_rows = conn.execute(
                "SELECT * FROM notes WHERE contributor_id = ? ORDER BY updated_at DESC",
                (uid,),
            ).fetchall()
            if not note_rows:
                return {"ok": True, "notices": []}

            note_ids = [r["id"] for r in note_rows]
            placeholders = ", ".join("?" for _ in note_ids)
            active_report_rows = conn.execute(
                f"""
                SELECT DISTINCT note_id
                FROM reports
                WHERE note_id IN ({placeholders})
                  AND status IN ('open', 'cr_confirmed', 'cr_rejected')
                """,
                note_ids,
            ).fetchall()
            active_flagged_ids = {r["note_id"] for r in active_report_rows}

            contest_rows = conn.execute(
                f"""
                SELECT * FROM note_contests
                WHERE note_id IN ({placeholders})
                ORDER BY created_at DESC
                """,
                note_ids,
            ).fetchall()

        latest_contest_by_note: dict[str, dict] = {}
        for crow in contest_rows:
            if crow["note_id"] not in latest_contest_by_note:
                latest_contest_by_note[crow["note_id"]] = db.contest_row_to_dict(crow)

        notices: list[dict] = []
        for nrow in note_rows:
            nid = nrow["id"]
            vis = nrow["visibility"] or "visible"
            latest_contest = latest_contest_by_note.get(nid)
            if vis in ("hidden", "removed"):
                contest_locked = bool(
                    latest_contest
                    and (
                        latest_contest["status"] == "open"
                        or (
                            latest_contest["status"] == "dismissed"
                            and latest_contest["createdAt"] >= (nrow["updated_at"] or "")
                        )
                    )
                )
                notices.append(
                    {
                        "noteId": nid,
                        "topic": nrow["topic"],
                        "subjectCode": nrow["subject_code"],
                        "moduleNumber": nrow["module_number"],
                        "kind": "moderated",
                        "visibility": vis,
                        "reason": nrow["hidden_reason"] or "Hidden during moderation review.",
                        "updatedAt": nrow["updated_at"],
                        "contest": latest_contest,
                        "canContest": not contest_locked,
                    }
                )
            elif nid in active_flagged_ids:
                # Neutral private notice only: do not expose CR verification status, report counts, or reporters.
                notices.append(
                    {
                        "noteId": nid,
                        "topic": nrow["topic"],
                        "subjectCode": nrow["subject_code"],
                        "moduleNumber": nrow["module_number"],
                        "kind": "under_review",
                        "visibility": "visible",
                        "reason": "This contribution is under moderation review. It remains visible until a reviewer decides.",
                        "updatedAt": nrow["updated_at"],
                        "contest": None,
                        "canContest": False,
                    }
                )

        return {"ok": True, "notices": notices}

    @app.get("/api/v1/notes/{note_id}")
    def get_note(note_id: str, user: dict = Depends(require_confirmed_user)) -> dict:
        with db.connect() as conn:
            row = conn.execute(
                "SELECT * FROM notes WHERE id = ? AND visibility = 'visible'", (note_id,)
            ).fetchone()
            voted = False
            if row:
                voted = (
                    conn.execute(
                        "SELECT 1 FROM note_votes WHERE note_id = ? AND user_id = ?",
                        (note_id, user["id"]),
                    ).fetchone()
                    is not None
                )
        if not row:
            raise HTTPException(status_code=404, detail="Contribution not found.")
        note_dict = _note_dict(row, include_extracted_text=True, user_has_voted=voted)
        if not can(user, "note:view", note_dict):
            raise HTTPException(status_code=404, detail="Contribution not found.")
        return {"ok": True, "note": note_dict}

    @app.post("/api/v1/notes/{note_id}/helpful")
    def toggle_note_helpful(
        note_id: str,
        user: dict = Depends(require_confirmed_user),
    ) -> dict:
        with db.connect() as conn:
            row = conn.execute(
                "SELECT * FROM notes WHERE id = ? AND visibility = 'visible'",
                (note_id,),
            ).fetchone()
            if not row:
                raise HTTPException(status_code=404, detail="Contribution not found.")
            note_dict = _note_dict(row, include_extracted_text=False)
            if not can(user, "note:view", note_dict):
                raise HTTPException(status_code=404, detail="Contribution not found.")
            if row["contributor_id"] == user["id"]:
                raise HTTPException(status_code=403, detail="You cannot mark your own contribution as helpful.")

            existing_vote = conn.execute(
                "SELECT 1 FROM note_votes WHERE note_id = ? AND user_id = ?",
                (note_id, user["id"]),
            ).fetchone()
            if existing_vote:
                conn.execute(
                    "DELETE FROM note_votes WHERE note_id = ? AND user_id = ?",
                    (note_id, user["id"]),
                )
                user_has_voted = False
            else:
                conn.execute(
                    "INSERT INTO note_votes (note_id, user_id, created_at) VALUES (?, ?, ?)",
                    (note_id, user["id"], _now_iso()),
                )
                user_has_voted = True

            helpful_count = int(
                conn.execute(
                    "SELECT COUNT(*) AS cnt FROM note_votes WHERE note_id = ?",
                    (note_id,),
                ).fetchone()["cnt"]
            )
            conn.execute(
                "UPDATE notes SET helpful_count = ? WHERE id = ?",
                (helpful_count, note_id),
            )
        return {
            "ok": True,
            "noteId": note_id,
            "helpfulCount": helpful_count,
            "userHasVoted": user_has_voted,
        }

    @app.patch("/api/v1/notes/{note_id}")
    def update_note(note_id: str, body: NoteUpdateBody, user: dict = Depends(require_confirmed_user)) -> dict:
        with db.connect() as conn:
            row = conn.execute(
                "SELECT * FROM notes WHERE id = ? AND visibility = 'visible'", (note_id,)
            ).fetchone()
            if not row:
                raise HTTPException(status_code=404, detail="Contribution not found.")
            note_dict = _note_dict(row, include_extracted_text=False)
            authorize(user, "note:owner_edit", note_dict, detail="Only the original contributor can edit this note.")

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
            if user.get("role") in ("student", "cr") and next_section != user["section"]:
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

        return {"ok": True, "note": _note_dict(updated, include_extracted_text=True)}

    @app.get("/api/v1/notes/{note_id}/preview")
    def preview_note(
        note_id: str,
        user: dict = Depends(require_confirmed_user),
    ) -> Response:
        with db.connect() as conn:
            row = conn.execute(
                "SELECT * FROM notes WHERE id = ? AND visibility = 'visible'",
                (note_id,),
            ).fetchone()
        if not row or not can(user, "note:download", _note_dict(row, include_extracted_text=False)):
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
    def delete_note(note_id: str, user: dict = Depends(require_confirmed_user)) -> dict:
        with db.connect() as conn:
            row = conn.execute(
                "SELECT * FROM notes WHERE id = ? AND visibility = 'visible'",
                (note_id,),
            ).fetchone()
        if not row:
            raise HTTPException(status_code=404, detail="Contribution not found.")
        authorize(
            user,
            "note:owner_delete",
            _note_dict(row, include_extracted_text=False),
            detail="Only the original contributor can delete this note.",
        )

        # Delete the object first. If cloud storage fails, preserve the database row.
        try:
            delete_note_pdf(cfg, row["storage_rel_path"])
        except Exception:
            raise HTTPException(status_code=502, detail="Cloud file storage is temporarily unavailable; the note was not deleted.")

        with db.connect() as conn:
            conn.execute("DELETE FROM note_contests WHERE note_id = ?", (note_id,))
            conn.execute("DELETE FROM note_votes WHERE note_id = ?", (note_id,))
            conn.execute("DELETE FROM reports WHERE note_id = ?", (note_id,))
            conn.execute("DELETE FROM notes WHERE id = ?", (note_id,))
        return {"ok": True, "deleted": True, "id": note_id}

    @app.post("/api/v1/notes/{note_id}/contest", status_code=201)
    def contest_moderated_note(
        note_id: str,
        body: ContestNoteBody,
        user: dict = Depends(require_confirmed_user),
    ) -> dict:
        reason = body.reason.strip()[:1000]
        if len(reason) < 5:
            raise HTTPException(
                status_code=400,
                detail="Please explain why this note should be restored (at least 5 characters).",
            )
        now = _now_iso()
        contest_id = f"cnt_{secrets.token_hex(8)}"

        with db.connect() as conn:
            row = conn.execute("SELECT * FROM notes WHERE id = ?", (note_id,)).fetchone()
            if not row:
                raise HTTPException(status_code=404, detail="Contribution not found.")
            note_dict = _note_dict(row, include_extracted_text=False)
            authorize(
                user,
                "note:contest",
                note_dict,
                detail="Only the original uploader can contest a hidden or removed contribution.",
            )
            latest_contest = conn.execute(
                "SELECT id, status, created_at FROM note_contests WHERE note_id = ? ORDER BY created_at DESC LIMIT 1",
                (note_id,),
            ).fetchone()
            if latest_contest:
                if latest_contest["status"] == "open":
                    raise HTTPException(
                        status_code=409,
                        detail="An open review contest already exists for this note.",
                    )
                if latest_contest["status"] == "dismissed" and latest_contest["created_at"] >= (row["updated_at"] or ""):
                    raise HTTPException(
                        status_code=409,
                        detail="Your appeal for this moderation decision has already been reviewed.",
                    )
            try:
                conn.execute(
                    """
                    INSERT INTO note_contests (
                        id, note_id, uploader_id, reason, status, created_at, reviewed_by, reviewed_at, review_note
                    ) VALUES (?, ?, ?, ?, 'open', ?, '', '', '')
                    """,
                    (contest_id, note_id, user["id"], reason, now),
                )
            except Exception as exc:
                err_text = str(exc).lower()
                if "unique" in err_text or "constraint" in err_text:
                    raise HTTPException(
                        status_code=409,
                        detail="An open review contest already exists for this note.",
                    ) from exc
                raise
            created = conn.execute("SELECT * FROM note_contests WHERE id = ?", (contest_id,)).fetchone()
        return {"ok": True, "contest": db.contest_row_to_dict(created)}

    @app.post("/api/v1/notes/{note_id}/report", status_code=201)
    def report_note(
        note_id: str,
        body: ReportNoteBody,
        user: dict = Depends(require_confirmed_user),
    ) -> dict:
        if not report_rate_limiter.allow(user["id"]):
            raise HTTPException(
                status_code=429,
                detail="Too many report submissions. Please wait a minute before trying again.",
            )

        reason = body.reason.strip().lower()
        if reason not in ALLOWED_REPORT_REASONS:
            raise HTTPException(
                status_code=400,
                detail=f"Invalid report reason. Choose one of: {', '.join(ALLOWED_REPORT_REASONS)}.",
            )
        details = body.details.strip()[:1000]
        now = _now_iso()
        report_id = f"rep_{secrets.token_hex(8)}"

        with db.connect() as conn:
            note_row = conn.execute(
                "SELECT * FROM notes WHERE id = ? AND visibility = 'visible'",
                (note_id,),
            ).fetchone()
            if not note_row:
                raise HTTPException(status_code=404, detail="Contribution not found.")
            note_dict = _note_dict(note_row, include_extracted_text=False)
            if not can(user, "note:view", note_dict):
                raise HTTPException(status_code=404, detail="Contribution not found.")
            authorize(user, "report:submit", note_dict, detail="You cannot report your own contribution.")

            existing_open = conn.execute(
                "SELECT id FROM reports WHERE note_id = ? AND reporter_user_id = ? AND status IN ('open', 'cr_confirmed', 'cr_rejected')",
                (note_id, user["id"]),
            ).fetchone()
            if existing_open:
                raise HTTPException(
                    status_code=409,
                    detail="You already have an open report for this contribution.",
                )

            try:
                conn.execute(
                    """
                    INSERT INTO reports (
                        id, note_id, reporter_user_id, reason, details,
                        status, cr_reviewed_by, cr_reviewed_at, cr_decision, cr_reason,
                        created_at, resolved_by, resolved_at, resolution_note
                    ) VALUES (?, ?, ?, ?, ?, 'open', '', '', '', '', ?, '', '', '')
                    """,
                    (report_id, note_id, user["id"], reason, details, now),
                )
            except Exception as exc:
                err_text = str(exc).lower()
                if "unique" in err_text or "constraint" in err_text:
                    raise HTTPException(
                        status_code=409,
                        detail="You already have an open report for this contribution.",
                    ) from exc
                raise

            created = conn.execute("SELECT * FROM reports WHERE id = ?", (report_id,)).fetchone()
        return {"ok": True, "report": db.report_row_to_dict(created)}

    def _moderation_scope_sql(actor_user: dict, prefix: str = "") -> tuple[str, list[object]]:
        p = f"{prefix}." if prefix else ""
        scope_sql, scope_args = build_moderation_note_scope_sql(
            actor_user,
            subject_col=f"{p}subject_id",
            section_col=f"{p}contributor_section",
        )
        return f"({scope_sql}) AND {p}contributor_id != ?", [*scope_args, actor_user["id"]]

    def _compute_moderation_summary(actor_user: dict) -> dict:
        authorize(actor_user, "moderation:view_queue")
        role = str(actor_user.get("role") or "student").lower()
        joined_scope_sql, note_scope_args = _moderation_scope_sql(actor_user, prefix="n")
        actor_id = actor_user["id"]

        with db.connect() as conn:
            if role == "cr":
                open_reports = int(
                    conn.execute(
                        f"""
                        SELECT COUNT(*) AS cnt
                        FROM reports r
                        JOIN notes n ON n.id = r.note_id
                        WHERE n.visibility = 'visible'
                          AND r.status = 'open'
                          AND r.reporter_user_id != ?
                          AND ({joined_scope_sql})
                        """,
                        [actor_id, *note_scope_args],
                    ).fetchone()["cnt"]
                )
                return {
                    "ok": True,
                    "role": role,
                    "badgeCount": open_reports,
                    "openReports": open_reports,
                    "crConfirmedCount": 0,
                    "openContests": 0,
                }

            active_reports = int(
                conn.execute(
                    f"""
                    SELECT COUNT(*) AS cnt
                    FROM reports r
                    JOIN notes n ON n.id = r.note_id
                    WHERE r.status IN ('open', 'cr_confirmed', 'cr_rejected')
                      AND r.reporter_user_id != ?
                      AND ({joined_scope_sql})
                    """,
                    [actor_id, *note_scope_args],
                ).fetchone()["cnt"]
            )
            cr_confirmed_count = int(
                conn.execute(
                    f"""
                    SELECT COUNT(*) AS cnt
                    FROM reports r
                    JOIN notes n ON n.id = r.note_id
                    WHERE r.status = 'cr_confirmed'
                      AND r.reporter_user_id != ?
                      AND ({joined_scope_sql})
                    """,
                    [actor_id, *note_scope_args],
                ).fetchone()["cnt"]
            )
            open_contests = int(
                conn.execute(
                    f"""
                    SELECT COUNT(*) AS cnt
                    FROM note_contests c
                    JOIN notes n ON n.id = c.note_id
                    WHERE c.status = 'open'
                      AND ({joined_scope_sql})
                    """,
                    note_scope_args,
                ).fetchone()["cnt"]
            )
            return {
                "ok": True,
                "role": role,
                "badgeCount": active_reports + open_contests,
                "openReports": active_reports,
                "crConfirmedCount": cr_confirmed_count,
                "openContests": open_contests,
            }

    def _build_moderation_queue(actor_user: dict, view_mode: str) -> dict:
        authorize(actor_user, "moderation:view_queue")
        role = str(actor_user.get("role") or "student").lower()
        clean_view = (view_mode or "open").strip().lower() or "open"
        if clean_view not in ("open", "hidden", "contests", "all"):
            raise HTTPException(status_code=400, detail="view must be one of: open, hidden, contests, all.")
        if role == "cr" and clean_view != "open":
            raise HTTPException(status_code=403, detail="Class representatives can only review active open reports in their section.")

        actor_id = actor_user["id"]
        note_scope_sql, note_scope_args = _moderation_scope_sql(actor_user)
        joined_scope_sql, joined_scope_args = _moderation_scope_sql(actor_user, prefix="n")

        with db.connect() as conn:
            open_reports_count = int(
                conn.execute(
                    f"""
                    SELECT COUNT(*) AS cnt
                    FROM reports r
                    JOIN notes n ON n.id = r.note_id
                    WHERE r.status IN ('open', 'cr_confirmed', 'cr_rejected')
                      AND r.reporter_user_id != ?
                      AND ({joined_scope_sql})
                      {"AND n.visibility = 'visible'" if role == "cr" else ""}
                    """,
                    [actor_id, *joined_scope_args],
                ).fetchone()["cnt"]
            )
            flagged_notes_count = int(
                conn.execute(
                    f"""
                    SELECT COUNT(DISTINCT r.note_id) AS cnt
                    FROM reports r
                    JOIN notes n ON n.id = r.note_id
                    WHERE r.status IN ('open', 'cr_confirmed', 'cr_rejected')
                      AND r.reporter_user_id != ?
                      AND ({joined_scope_sql})
                      {"AND n.visibility = 'visible'" if role == "cr" else ""}
                    """,
                    [actor_id, *joined_scope_args],
                ).fetchone()["cnt"]
            )
            cr_confirmed_notes_count = int(
                conn.execute(
                    f"""
                    SELECT COUNT(DISTINCT r.note_id) AS cnt
                    FROM reports r
                    JOIN notes n ON n.id = r.note_id
                    WHERE r.status = 'cr_confirmed'
                      AND r.reporter_user_id != ?
                      AND ({joined_scope_sql})
                      {"AND n.visibility = 'visible'" if role == "cr" else ""}
                    """,
                    [actor_id, *joined_scope_args],
                ).fetchone()["cnt"]
            )

            if role == "cr":
                hidden_notes_count = 0
                removed_notes_count = 0
                open_contests_count = 0
            else:
                hidden_notes_count = int(
                    conn.execute(
                        f"SELECT COUNT(*) AS cnt FROM notes WHERE visibility = 'hidden' AND ({note_scope_sql})",
                        note_scope_args,
                    ).fetchone()["cnt"]
                )
                removed_notes_count = int(
                    conn.execute(
                        f"SELECT COUNT(*) AS cnt FROM notes WHERE visibility = 'removed' AND ({note_scope_sql})",
                        note_scope_args,
                    ).fetchone()["cnt"]
                )
                open_contests_count = int(
                    conn.execute(
                        f"""
                        SELECT COUNT(*) AS cnt
                        FROM note_contests c
                        JOIN notes n ON n.id = c.note_id
                        WHERE c.status = 'open' AND ({joined_scope_sql})
                        """,
                        joined_scope_args,
                    ).fetchone()["cnt"]
                )

            if clean_view == "open":
                if role == "cr":
                    note_rows = conn.execute(
                        f"""
                        SELECT * FROM notes
                        WHERE visibility = 'visible'
                          AND ({note_scope_sql})
                          AND EXISTS (
                              SELECT 1 FROM reports r
                              WHERE r.note_id = notes.id
                                AND r.status IN ('open', 'cr_confirmed', 'cr_rejected')
                                AND r.reporter_user_id != ?
                          )
                        ORDER BY updated_at DESC
                        """,
                        [*note_scope_args, actor_id],
                    ).fetchall()
                else:
                    note_rows = conn.execute(
                        f"""
                        SELECT * FROM notes
                        WHERE ({note_scope_sql})
                          AND (
                              EXISTS (
                                  SELECT 1 FROM reports r
                                  WHERE r.note_id = notes.id
                                    AND r.status IN ('open', 'cr_confirmed', 'cr_rejected')
                                    AND r.reporter_user_id != ?
                              )
                              OR EXISTS (
                                  SELECT 1 FROM note_contests c
                                  WHERE c.note_id = notes.id AND c.status = 'open'
                              )
                          )
                        ORDER BY updated_at DESC
                        """,
                        [*note_scope_args, actor_id],
                    ).fetchall()
            elif clean_view == "hidden":
                note_rows = conn.execute(
                    f"SELECT * FROM notes WHERE visibility IN ('hidden', 'removed') AND ({note_scope_sql}) ORDER BY updated_at DESC",
                    note_scope_args,
                ).fetchall()
            elif clean_view == "contests":
                note_rows = conn.execute(
                    f"""
                    SELECT * FROM notes
                    WHERE ({note_scope_sql})
                      AND EXISTS (
                          SELECT 1 FROM note_contests c WHERE c.note_id = notes.id AND c.status = 'open'
                      )
                    ORDER BY updated_at DESC
                    """,
                    note_scope_args,
                ).fetchall()
            else:
                note_rows = conn.execute(
                    f"""
                    SELECT * FROM notes
                    WHERE ({note_scope_sql})
                      AND (
                          visibility != 'visible'
                          OR EXISTS (SELECT 1 FROM reports r WHERE r.note_id = notes.id AND r.reporter_user_id != ?)
                          OR EXISTS (SELECT 1 FROM note_contests c WHERE c.note_id = notes.id)
                      )
                    ORDER BY updated_at DESC
                    """,
                    [*note_scope_args, actor_id],
                ).fetchall()

            note_ids = [r["id"] for r in note_rows]
            reports_by_note: dict[str, list[dict]] = defaultdict(list)
            contests_by_note: dict[str, list[dict]] = defaultdict(list)
            if note_ids:
                placeholders = ", ".join("?" for _ in note_ids)
                report_rows = conn.execute(
                    f"""
                    SELECT r.*, s.student_id AS reporter_student_id
                    FROM reports r
                    LEFT JOIN students s ON s.id = r.reporter_user_id
                    WHERE r.note_id IN ({placeholders})
                      AND r.reporter_user_id != ?
                    ORDER BY
                        CASE r.status WHEN 'cr_confirmed' THEN 0 WHEN 'open' THEN 1 WHEN 'cr_rejected' THEN 2 ELSE 3 END,
                        r.created_at ASC
                    """,
                    [*note_ids, actor_id],
                ).fetchall()
                for rep in report_rows:
                    item = db.report_row_to_dict(rep)
                    item["reporterStudentId"] = (
                        str(rep["reporter_student_id"])
                        if rep["reporter_student_id"] is not None
                        else ""
                    )
                    reports_by_note[rep["note_id"]].append(item)

                if role != "cr":
                    contest_rows = conn.execute(
                        f"""
                        SELECT * FROM note_contests
                        WHERE note_id IN ({placeholders})
                        ORDER BY CASE WHEN status = 'open' THEN 0 ELSE 1 END, created_at DESC
                        """,
                        note_ids,
                    ).fetchall()
                    for crow in contest_rows:
                        contests_by_note[crow["note_id"]].append(db.contest_row_to_dict(crow))

        grouped_items: list[dict] = []
        for nrow in note_rows:
            note_dict = _note_dict(nrow, include_extracted_text=False)
            reps = reports_by_note.get(nrow["id"], [])
            contests = contests_by_note.get(nrow["id"], []) if role != "cr" else []
            active_reps = [r for r in reps if r["status"] in ACTIVE_REPORT_STATUSES]
            cr_confirmed_reps = [r for r in active_reps if r["status"] == "cr_confirmed"]
            cr_rejected_reps = [r for r in active_reps if r["status"] == "cr_rejected"]
            open_contests = [c for c in contests if c["status"] == "open"]

            reason_source = active_reps if active_reps else reps
            unique_reasons: list[str] = []
            for r in reason_source:
                if r["reason"] not in unique_reasons:
                    unique_reasons.append(r["reason"])
            latest_report_at = max((r["createdAt"] for r in reps), default=note_dict["updatedAt"])
            oldest_active_at = min((r["createdAt"] for r in active_reps), default=note_dict["updatedAt"])

            grouped_items.append(
                {
                    "note": note_dict,
                    "openReportCount": len(active_reps),
                    "totalReportCount": len(reps),
                    "crConfirmedCount": len(cr_confirmed_reps),
                    "crRejectedCount": len(cr_rejected_reps),
                    "crVerified": len(cr_confirmed_reps) > 0,
                    "openContestCount": len(open_contests),
                    "contests": contests,
                    "reasons": unique_reasons,
                    "latestReportAt": latest_report_at,
                    "oldestActiveReportAt": oldest_active_at,
                    "reports": reps,
                }
            )

        # Faculty queue priority: CR-confirmed first, then highest report count, then oldest unresolved report age.
        grouped_items.sort(
            key=lambda item: (
                -int(item["crVerified"]),
                -item["crConfirmedCount"],
                -item["openReportCount"],
                -item["openContestCount"],
                -item["totalReportCount"],
                item["oldestActiveReportAt"],
            )
        )

        return {
            "ok": True,
            "view": clean_view,
            "role": role,
            "counts": {
                "openReports": open_reports_count,
                "flaggedNotes": flagged_notes_count,
                "crConfirmedNotes": cr_confirmed_notes_count,
                "hiddenNotes": hidden_notes_count,
                "removedNotes": removed_notes_count,
                "openContests": open_contests_count,
            },
            "hardDeleteCooloffHours": cfg.hard_delete_cooloff_hours,
            "items": grouped_items,
        }

    def _apply_note_moderation_action(
        actor_user: dict,
        claims: dict,
        note_id: str,
        body: ModerateNoteBody,
    ) -> dict:
        action = body.action.strip().lower()
        if action not in ("hide", "remove", "restore"):
            raise HTTPException(status_code=400, detail="action must be one of: hide, remove, restore.")
        if action == "remove":
            fresh, err_status, err_msg = is_fresh_auth(claims, cfg.admin_reauth_max_age_seconds)
            if not fresh:
                raise HTTPException(status_code=err_status, detail=err_msg)

        reason = body.reason.strip()[:400]
        if action in ("hide", "remove") and len(reason) < 3:
            raise HTTPException(status_code=400, detail="Please enter a moderation reason (at least 3 characters).")

        visibility = "hidden" if action == "hide" else ("removed" if action == "remove" else "visible")
        stored_reason = reason if action in ("hide", "remove") else ""
        audit_reason = reason if action in ("hide", "remove") else "Restored note visibility"
        now = _now_iso()

        with db.connect() as conn:
            existing = conn.execute("SELECT * FROM notes WHERE id = ?", (note_id,)).fetchone()
            if not existing:
                raise HTTPException(status_code=404, detail="Contribution not found.")
            perm_action = "note:restore" if action == "restore" else "note:soft_delete"
            authorize(
                actor_user,
                perm_action,
                _note_dict(existing, include_extracted_text=False),
                detail="You cannot moderate your own contribution or notes outside your scope.",
            )
            next_soft_deleted_at = (
                ""
                if action == "restore"
                else (
                    existing["soft_deleted_at"]
                    if existing["visibility"] in ("hidden", "removed") and existing["soft_deleted_at"]
                    else now
                )
            )
            conn.execute(
                "UPDATE notes SET visibility = ?, hidden_reason = ?, soft_deleted_at = ?, updated_at = ? WHERE id = ?",
                (visibility, stored_reason, next_soft_deleted_at, now, note_id),
            )
            if action == "restore":
                conn.execute(
                    """
                    UPDATE note_contests
                    SET status = 'resolved', reviewed_by = ?, reviewed_at = ?, review_note = ?
                    WHERE note_id = ? AND status = 'open'
                    """,
                    (actor_user["id"], now, audit_reason[:200], note_id),
                )
            db.write_audit_log(
                conn,
                actor_user["id"],
                f"note_{action}",
                "note",
                note_id,
                actor_role=actor_user["role"],
                scope=actor_user.get("roleScopeValue") or "global",
                reason=audit_reason[:200],
                created_at=now,
            )
            updated = conn.execute("SELECT * FROM notes WHERE id = ?", (note_id,)).fetchone()
        return {"ok": True, "note": _note_dict(updated, include_extracted_text=False)}

    @app.get("/api/v1/moderation/summary")
    def moderation_summary(user: dict = Depends(require_confirmed_user)) -> dict:
        cache_key = f"{user['id']}:{user.get('role', 'student')}:{user.get('roleScopeValue', '')}"
        now_mono = time.monotonic()
        with ttl_cache_lock:
            cached = moderation_summary_cache.get(cache_key)
            if cached is not None and now_mono < cached[0]:
                return cached[1]
        summary_payload = _compute_moderation_summary(user)
        with ttl_cache_lock:
            if len(moderation_summary_cache) > 512:
                moderation_summary_cache.clear()
            moderation_summary_cache[cache_key] = (
                time.monotonic() + cfg.moderation_summary_cache_ttl_seconds,
                summary_payload,
            )
        return summary_payload

    @app.get("/api/v1/moderation/queue")
    def moderation_queue(
        view: str = Query(default="open"),
        user: dict = Depends(require_confirmed_user),
    ) -> dict:
        return _build_moderation_queue(user, view)

    @app.get("/api/v1/moderation/notes/{note_id}/preview")
    def moderation_preview_note(
        note_id: str,
        user: dict = Depends(require_confirmed_user),
    ) -> Response:
        with db.connect() as conn:
            row = conn.execute("SELECT * FROM notes WHERE id = ?", (note_id,)).fetchone()
        if not row:
            raise HTTPException(status_code=404, detail="Contribution not found.")
        authorize(
            user,
            "note:view_hidden",
            _note_dict(row, include_extracted_text=False),
            detail="You cannot preview hidden or moderated notes outside your scope.",
        )
        if not row["storage_rel_path"]:
            raise HTTPException(status_code=404, detail="No PDF file stored for this contribution.")
        try:
            pdf_bytes = read_note_pdf(cfg, row["storage_rel_path"])
        except FileNotFoundError as exc:
            raise HTTPException(status_code=404, detail="PDF file is missing from storage.") from exc
        except Exception as exc:
            raise HTTPException(status_code=502, detail="Could not read PDF file from storage.") from exc
        return Response(
            content=pdf_bytes,
            media_type="application/pdf",
            headers={
                "Content-Disposition": download_filename_header(row["file_name"], inline=True),
                "X-Content-Type-Options": "nosniff",
                "Cache-Control": "private, no-store, max-age=0",
            },
        )

    @app.post("/api/v1/moderation/reports/{report_id}/cr-review")
    def moderation_cr_review_report(
        report_id: str,
        body: CrReportReviewBody,
        user: dict = Depends(require_confirmed_user),
    ) -> dict:
        action = body.action.strip().lower()
        if action not in ("confirm", "reject"):
            raise HTTPException(status_code=400, detail="action must be one of: confirm, reject.")
        reason = body.reason.strip()[:300]
        if len(reason) < 3:
            raise HTTPException(status_code=400, detail="A short verification reason is required (at least 3 characters).")

        next_status = "cr_confirmed" if action == "confirm" else "cr_rejected"
        now = _now_iso()

        with db.connect() as conn:
            existing = conn.execute(
                """
                SELECT r.*, n.subject_id, n.contributor_section, n.contributor_id, n.visibility, n.soft_deleted_at
                FROM reports r
                JOIN notes n ON n.id = r.note_id
                WHERE r.id = ?
                """,
                (report_id,),
            ).fetchone()
            if not existing:
                raise HTTPException(status_code=404, detail="Report not found.")
            authorize(
                user,
                f"report:{action}",
                {
                    "id": existing["id"],
                    "noteId": existing["note_id"],
                    "subjectId": existing["subject_id"],
                    "contributorSection": existing["contributor_section"],
                    "contributorId": existing["contributor_id"],
                    "reporterUserId": existing["reporter_user_id"],
                    "visibility": existing["visibility"],
                },
                detail="You cannot confirm or reject reports outside your scope or on your own note/report.",
            )
            if existing["status"] != "open":
                raise HTTPException(status_code=400, detail="This report has already been reviewed or resolved.")

            conn.execute(
                """
                UPDATE reports
                SET status = ?, cr_reviewed_by = ?, cr_reviewed_at = ?, cr_decision = ?, cr_reason = ?
                WHERE id = ?
                """,
                (next_status, user["id"], now, next_status, reason, report_id),
            )
            db.write_audit_log(
                conn,
                user["id"],
                f"report_{next_status}",
                "report",
                report_id,
                actor_role=user["role"],
                scope=user.get("roleScopeValue") or user.get("roleScopeType") or "",
                reason=f"note:{existing['note_id']} — {reason}"[:200],
                created_at=now,
            )
            updated = conn.execute("SELECT * FROM reports WHERE id = ?", (report_id,)).fetchone()
        return {"ok": True, "report": db.report_row_to_dict(updated)}

    @app.post("/api/v1/moderation/reports/{report_id}/decision")
    def moderation_faculty_decision(
        report_id: str,
        request: Request,
        body: ModerationDecisionBody,
    ) -> dict:
        claims, user, _raw_token = _authenticate_request(request, auto_provision_teacher=True)
        if needs_age_confirmation(user, cfg.min_age):
            raise HTTPException(
                status_code=403,
                detail=f"Confirm that you are {cfg.min_age} or older and have read the Privacy Policy before accessing BatchNotes.",
            )

        action = body.action.strip().lower()
        if action not in ("hide", "remove", "dismiss", "resolve"):
            raise HTTPException(status_code=400, detail="action must be one of: hide, remove, dismiss, resolve.")

        reason = body.reason.strip()[:400]
        if action in ("hide", "remove") and len(reason) < 3:
            raise HTTPException(status_code=400, detail="Please enter a moderation reason (at least 3 characters).")
        if action == "remove":
            fresh, err_status, err_msg = is_fresh_auth(claims, cfg.admin_reauth_max_age_seconds)
            if not fresh:
                raise HTTPException(status_code=err_status, detail=err_msg)

        now = _now_iso()
        with db.connect() as conn:
            existing = conn.execute(
                """
                SELECT r.*, n.subject_id, n.contributor_section, n.contributor_id, n.visibility, n.soft_deleted_at
                FROM reports r
                JOIN notes n ON n.id = r.note_id
                WHERE r.id = ?
                """,
                (report_id,),
            ).fetchone()
            if not existing:
                raise HTTPException(status_code=404, detail="Report not found.")

            resource = {
                "id": existing["id"],
                "noteId": existing["note_id"],
                "subjectId": existing["subject_id"],
                "contributorSection": existing["contributor_section"],
                "contributorId": existing["contributor_id"],
                "reporterUserId": existing["reporter_user_id"],
                "visibility": existing["visibility"],
            }
            perm = "note:soft_delete" if action in ("hide", "remove") else f"report:{action}"
            authorize(
                user,
                perm,
                resource,
                detail="You cannot decide reports or moderate notes outside your scope or on your own note/report.",
            )

            if action in ("hide", "remove"):
                next_vis = "hidden" if action == "hide" else "removed"
                next_soft_deleted_at = (
                    existing["soft_deleted_at"]
                    if existing["visibility"] in ("hidden", "removed") and existing["soft_deleted_at"]
                    else now
                )
                conn.execute(
                    "UPDATE notes SET visibility = ?, hidden_reason = ?, soft_deleted_at = ?, updated_at = ? WHERE id = ?",
                    (next_vis, reason, next_soft_deleted_at, now, existing["note_id"]),
                )
                conn.execute(
                    """
                    UPDATE reports
                    SET status = 'resolved', resolved_by = ?, resolved_at = ?, resolution_note = ?
                    WHERE note_id = ? AND status IN ('open', 'cr_confirmed', 'cr_rejected')
                    """,
                    (user["id"], now, reason, existing["note_id"]),
                )
                db.write_audit_log(
                    conn,
                    user["id"],
                    f"report_decision_{action}",
                    "note",
                    existing["note_id"],
                    actor_role=user["role"],
                    scope=user.get("roleScopeValue") or user.get("roleScopeType") or "",
                    reason=f"report:{report_id} — {reason}"[:200],
                    created_at=now,
                )
            else:
                next_rep_status = "dismissed" if action == "dismiss" else "resolved"
                conn.execute(
                    """
                    UPDATE reports
                    SET status = ?, resolved_by = ?, resolved_at = ?, resolution_note = ?
                    WHERE id = ?
                    """,
                    (next_rep_status, user["id"], now, reason, report_id),
                )
                db.write_audit_log(
                    conn,
                    user["id"],
                    f"report_{action}",
                    "report",
                    report_id,
                    actor_role=user["role"],
                    scope=user.get("roleScopeValue") or user.get("roleScopeType") or "",
                    reason=f"note:{existing['note_id']} — {reason}"[:200],
                    created_at=now,
                )

            updated_rep = conn.execute("SELECT * FROM reports WHERE id = ?", (report_id,)).fetchone()
            updated_note = conn.execute("SELECT * FROM notes WHERE id = ?", (existing["note_id"],)).fetchone()
        return {
            "ok": True,
            "report": db.report_row_to_dict(updated_rep),
            "note": _note_dict(updated_note, include_extracted_text=False),
        }

    @app.post("/api/v1/moderation/notes/{note_id}/moderate")
    def moderation_moderate_note(
        note_id: str,
        request: Request,
        body: ModerateNoteBody,
    ) -> dict:
        claims, user, _raw_token = _authenticate_request(request, auto_provision_teacher=True)
        if needs_age_confirmation(user, cfg.min_age):
            raise HTTPException(
                status_code=403,
                detail=f"Confirm that you are {cfg.min_age} or older and have read the Privacy Policy before accessing BatchNotes.",
            )
        return _apply_note_moderation_action(user, claims, note_id, body)

    @app.post("/api/v1/moderation/contests/{contest_id}/review")
    def moderation_review_contest(
        contest_id: str,
        body: ContestReviewBody,
        user: dict = Depends(require_confirmed_user),
    ) -> dict:
        action = body.action.strip().lower()
        if action not in ("restore", "dismiss"):
            raise HTTPException(status_code=400, detail="action must be one of: restore, dismiss.")
        review_note = body.reviewNote.strip()[:400]
        now = _now_iso()

        with db.connect() as conn:
            crow = conn.execute(
                """
                SELECT c.*, n.subject_id, n.contributor_section, n.contributor_id, n.visibility
                FROM note_contests c
                JOIN notes n ON n.id = c.note_id
                WHERE c.id = ?
                """,
                (contest_id,),
            ).fetchone()
            if not crow:
                raise HTTPException(status_code=404, detail="Contest item not found.")

            resource = {
                "id": crow["note_id"],
                "noteId": crow["note_id"],
                "subjectId": crow["subject_id"],
                "contributorSection": crow["contributor_section"],
                "contributorId": crow["contributor_id"],
                "visibility": crow["visibility"],
            }
            authorize(
                user,
                "contest:review",
                resource,
                detail="You cannot review contests outside your scope or on your own note.",
            )
            if action == "restore":
                conn.execute(
                    "UPDATE notes SET visibility = 'visible', hidden_reason = '', soft_deleted_at = '', updated_at = ? WHERE id = ?",
                    (now, crow["note_id"]),
                )
                next_contest_status = "resolved"
            else:
                next_contest_status = "dismissed"

            conn.execute(
                """
                UPDATE note_contests
                SET status = ?, reviewed_by = ?, reviewed_at = ?, review_note = ?
                WHERE id = ?
                """,
                (next_contest_status, user["id"], now, review_note, contest_id),
            )
            db.write_audit_log(
                conn,
                user["id"],
                f"contest_{action}",
                "note",
                crow["note_id"],
                actor_role=user["role"],
                scope=user.get("roleScopeValue") or user.get("roleScopeType") or "",
                reason=(review_note or f"Contest {next_contest_status}")[:200],
                created_at=now,
            )
            updated_contest = conn.execute("SELECT * FROM note_contests WHERE id = ?", (contest_id,)).fetchone()
            updated_note = conn.execute("SELECT * FROM notes WHERE id = ?", (crow["note_id"],)).fetchone()
        return {
            "ok": True,
            "contest": db.contest_row_to_dict(updated_contest),
            "note": _note_dict(updated_note, include_extracted_text=False),
        }

    @app.get("/api/v1/admin/moderation")
    def admin_moderation_queue(
        view: str = Query(default="open"),
        admin_user: dict = Depends(require_admin),
    ) -> dict:
        return _build_moderation_queue(admin_user, view)

    @app.get("/api/v1/admin/notes/{note_id}/preview")
    def admin_preview_note(
        note_id: str,
        admin_user: dict = Depends(require_admin),
    ) -> Response:
        with db.connect() as conn:
            row = conn.execute(
                "SELECT * FROM notes WHERE id = ?",
                (note_id,),
            ).fetchone()
        if not row:
            raise HTTPException(status_code=404, detail="Contribution not found.")
        authorize(admin_user, "note:view_hidden", _note_dict(row, include_extracted_text=False))
        if not row["storage_rel_path"]:
            raise HTTPException(status_code=404, detail="No PDF file stored for this contribution.")
        try:
            pdf_bytes = read_note_pdf(cfg, row["storage_rel_path"])
        except FileNotFoundError as exc:
            raise HTTPException(status_code=404, detail="PDF file is missing from storage.") from exc
        except Exception as exc:
            raise HTTPException(status_code=502, detail="Could not read PDF file from storage.") from exc
        return Response(
            content=pdf_bytes,
            media_type="application/pdf",
            headers={
                "Content-Disposition": download_filename_header(row["file_name"], inline=True),
                "X-Content-Type-Options": "nosniff",
                "Cache-Control": "no-store",
            },
        )

    @app.post("/api/v1/admin/notes/{note_id}/moderate")
    def admin_moderate_note(
        note_id: str,
        request: Request,
        body: ModerateNoteBody,
    ) -> dict:
        claims, admin_user, _raw_token = _require_admin_from_request(request)
        return _apply_note_moderation_action(admin_user, claims, note_id, body)

    @app.patch("/api/v1/admin/notes/{note_id}/role-label")
    def admin_correct_note_role_label(
        note_id: str,
        body: CorrectRoleLabelBody,
        admin_user: dict = Depends(require_admin),
    ) -> dict:
        next_role = body.uploadedAsRole.strip().lower()
        if next_role not in ALLOWED_UPLOAD_ROLES:
            raise HTTPException(status_code=400, detail="uploadedAsRole must be one of: student, cr, faculty.")

        reason = body.reason.strip()[:300] or f"Updated upload role label to {next_role}"
        now = _now_iso()
        with db.connect() as conn:
            existing = conn.execute("SELECT * FROM notes WHERE id = ?", (note_id,)).fetchone()
            if not existing:
                raise HTTPException(status_code=404, detail="Contribution not found.")
            authorize(
                admin_user,
                "note:correct_role_label",
                _note_dict(existing, include_extracted_text=False),
                detail="You cannot edit upload labels on your own note.",
            )
            prev_role = existing["uploaded_as_role"] or "student"
            conn.execute(
                "UPDATE notes SET uploaded_as_role = ?, role_tier = ?, updated_at = ? WHERE id = ?",
                (next_role, ROLE_RANK_TIER[next_role], now, note_id),
            )
            db.write_audit_log(
                conn,
                admin_user["id"],
                "note_role_label_update",
                "note",
                note_id,
                actor_role=admin_user["role"],
                scope="global",
                reason=f"{prev_role} -> {next_role}: {reason}"[:200],
                created_at=now,
            )
            updated = conn.execute("SELECT * FROM notes WHERE id = ?", (note_id,)).fetchone()
        return {"ok": True, "note": _note_dict(updated, include_extracted_text=False)}

    @app.post("/api/v1/admin/reports/{report_id}/resolve")
    def admin_resolve_report(
        report_id: str,
        body: ResolveReportBody,
        admin_user: dict = Depends(require_admin),
    ) -> dict:
        action = body.action.strip().lower()
        if action not in ("resolve", "dismiss"):
            raise HTTPException(status_code=400, detail="action must be one of: resolve, dismiss.")
        status = "resolved" if action == "resolve" else "dismissed"
        resolution_note = body.resolutionNote.strip()[:500]
        now = _now_iso()

        with db.connect() as conn:
            existing = conn.execute(
                """
                SELECT r.*, n.subject_id, n.contributor_section, n.contributor_id
                FROM reports r
                JOIN notes n ON n.id = r.note_id
                WHERE r.id = ?
                """,
                (report_id,),
            ).fetchone()
            if not existing:
                raise HTTPException(status_code=404, detail="Report not found.")
            authorize(
                admin_user,
                f"report:{action}",
                {
                    "id": existing["id"],
                    "noteId": existing["note_id"],
                    "subjectId": existing["subject_id"],
                    "contributorSection": existing["contributor_section"],
                    "contributorId": existing["contributor_id"],
                    "reporterUserId": existing["reporter_user_id"],
                },
                detail="You cannot resolve or dismiss your own report or notes outside your scope.",
            )
            conn.execute(
                """
                UPDATE reports
                SET status = ?, resolved_by = ?, resolved_at = ?, resolution_note = ?
                WHERE id = ?
                """,
                (status, admin_user["id"], now, resolution_note, report_id),
            )
            audit_reason = f"note:{existing['note_id']}"
            if resolution_note:
                audit_reason = f"{audit_reason} — {resolution_note[:140]}"
            db.write_audit_log(
                conn,
                admin_user["id"],
                f"report_{action}",
                "report",
                report_id,
                actor_role=admin_user["role"],
                scope="global",
                reason=audit_reason[:200],
                created_at=now,
            )
            updated = conn.execute("SELECT * FROM reports WHERE id = ?", (report_id,)).fetchone()
        return {"ok": True, "report": db.report_row_to_dict(updated)}

    @app.post("/api/v1/admin/notes/{note_id}/takedown")
    def admin_copyright_takedown(
        note_id: str,
        body: TakedownNoteBody,
        admin_user: dict = Depends(require_fresh_admin),
    ) -> dict:
        claimant_name = body.claimantName.strip()[:120]
        claimant_contact = body.claimantContact.strip()[:200]
        reason = body.reason.strip()[:400]
        if len(claimant_name) < 2:
            raise HTTPException(status_code=400, detail="Claimant name is required.")
        if len(claimant_contact) < 3:
            raise HTTPException(status_code=400, detail="Claimant contact is required.")
        if len(reason) < 3:
            raise HTTPException(status_code=400, detail="Takedown reason is required (at least 3 characters).")

        now = _now_iso()
        stored_hidden_reason = (
            f"Copyright takedown: {reason} (Claimant: {claimant_name} | {claimant_contact})"
        )

        with db.connect() as conn:
            existing = conn.execute("SELECT * FROM notes WHERE id = ?", (note_id,)).fetchone()
            if not existing:
                raise HTTPException(status_code=404, detail="Contribution not found.")
            authorize(
                admin_user,
                "note:takedown",
                _note_dict(existing, include_extracted_text=False),
                detail="You cannot take down your own note.",
            )
            next_soft_deleted_at = (
                existing["soft_deleted_at"]
                if existing["visibility"] in ("hidden", "removed") and existing["soft_deleted_at"]
                else now
            )
            conn.execute(
                "UPDATE notes SET visibility = 'hidden', hidden_reason = ?, soft_deleted_at = ?, updated_at = ? WHERE id = ?",
                (stored_hidden_reason, next_soft_deleted_at, now, note_id),
            )
            conn.execute(
                """
                UPDATE reports
                SET status = 'resolved', resolved_by = ?, resolved_at = ?, resolution_note = ?
                WHERE note_id = ? AND status IN ('open', 'cr_confirmed', 'cr_rejected')
                """,
                (admin_user["id"], now, f"Copyright takedown applied: {reason[:160]}", note_id),
            )
            db.write_audit_log(
                conn,
                admin_user["id"],
                "note_copyright_takedown",
                "note",
                note_id,
                actor_role=admin_user["role"],
                scope="global",
                reason=f"Copyright takedown: {reason[:160]}",
                created_at=now,
            )
            updated = conn.execute("SELECT * FROM notes WHERE id = ?", (note_id,)).fetchone()
        return {"ok": True, "note": _note_dict(updated, include_extracted_text=False)}

    def _execute_permanent_delete_note(
        actor_user: dict,
        claims: dict,
        note_id: str,
        *,
        confirm: str,
        reason: str,
        reason_category: str,
        second_confirm: str,
    ) -> dict:
        fresh, err_status, err_msg = is_fresh_auth(claims, cfg.admin_reauth_max_age_seconds)
        if not fresh:
            raise HTTPException(status_code=err_status, detail=err_msg)

        if confirm.strip() != "PERMANENT_DELETE":
            raise HTTPException(
                status_code=400,
                detail="Typed confirmation (PERMANENT_DELETE) is required for permanent deletion.",
            )

        clean_reason = reason.strip()[:400]
        if len(clean_reason) < 5:
            raise HTTPException(
                status_code=400,
                detail="A mandatory deletion reason (at least 5 characters) is required.",
            )

        clean_category = reason_category.strip().lower() or "standard"
        if clean_category not in ("standard", "copyright_illegal"):
            raise HTTPException(
                status_code=400,
                detail="reasonCategory must be 'standard' or 'copyright_illegal'.",
            )

        with db.connect() as conn:
            row = conn.execute("SELECT * FROM notes WHERE id = ?", (note_id,)).fetchone()
        if not row:
            raise HTTPException(status_code=404, detail="Contribution not found.")

        note_dict = _note_dict(row, include_extracted_text=False)
        authorize(
            actor_user,
            "note:permanent_delete",
            note_dict,
            detail="You cannot permanently delete your own note or notes outside your scope.",
        )

        if cfg.hard_delete_cooloff_hours > 0:
            if clean_category == "copyright_illegal":
                if second_confirm.strip() != "CONFIRM_IMMEDIATE_DELETE":
                    raise HTTPException(
                        status_code=400,
                        detail=(
                            "Second confirmation (CONFIRM_IMMEDIATE_DELETE) is required to permanently "
                            "delete copyright/illegal content before the cooling-off period ends."
                        ),
                    )
            else:
                if row["visibility"] not in ("hidden", "removed"):
                    raise HTTPException(
                        status_code=409,
                        detail=(
                            "Soft-delete (hide) this note first, or select Copyright / Illegal "
                            "with second confirmation to delete immediately."
                        ),
                    )
                cooloff_anchor = row["soft_deleted_at"] or row["updated_at"] or row["created_at"]
                try:
                    anchor_dt = datetime.fromisoformat(cooloff_anchor.replace("Z", "+00:00"))
                    if anchor_dt.tzinfo is None:
                        anchor_dt = anchor_dt.replace(tzinfo=timezone.utc)
                except ValueError:
                    anchor_dt = datetime.now(timezone.utc)
                elapsed_seconds = (datetime.now(timezone.utc) - anchor_dt).total_seconds()
                required_seconds = cfg.hard_delete_cooloff_hours * 3600
                if elapsed_seconds < required_seconds:
                    remaining_h = max(0.1, (required_seconds - elapsed_seconds) / 3600)
                    raise HTTPException(
                        status_code=409,
                        detail=(
                            f"Permanent deletion is locked during the {cfg.hard_delete_cooloff_hours}h "
                            f"cooling-off period ({remaining_h:.1f}h remaining)."
                        ),
                    )

        rel_path = row["storage_rel_path"] or ""
        scope_val = actor_user.get("roleScopeValue") or "global"
        if rel_path:
            try:
                delete_note_pdf(cfg, rel_path)
            except Exception as exc:
                with db.connect() as conn:
                    db.write_audit_log(
                        conn,
                        actor_user["id"],
                        "note_permanent_delete_failed",
                        "note",
                        note_id,
                        actor_role=actor_user["role"],
                        scope=scope_val,
                        reason=f"[{clean_category}] Storage deletion failed; note preserved",
                    )
                raise HTTPException(
                    status_code=502,
                    detail="Could not delete PDF file from storage. The note record has been preserved so you can retry.",
                ) from exc

        now = _now_iso()
        with db.connect() as conn:
            conn.execute("DELETE FROM note_contests WHERE note_id = ?", (note_id,))
            conn.execute("DELETE FROM note_votes WHERE note_id = ?", (note_id,))
            conn.execute("DELETE FROM reports WHERE note_id = ?", (note_id,))
            conn.execute("DELETE FROM notes WHERE id = ?", (note_id,))
            db.write_audit_log(
                conn,
                actor_user["id"],
                "note_permanent_delete",
                "note",
                note_id,
                actor_role=actor_user["role"],
                scope=scope_val,
                reason=f"[{clean_category}] {clean_reason}"[:200],
                created_at=now,
            )
        return {"ok": True, "deleted": True, "id": note_id}

    @app.post("/api/v1/moderation/notes/{note_id}/permanent-delete")
    def moderation_permanent_delete_note(
        note_id: str,
        request: Request,
        body: PermanentDeleteNoteBody,
    ) -> dict:
        claims, user, _raw_token = _authenticate_request(request, auto_provision_teacher=True)
        if user.get("role") != "super_admin" and needs_age_confirmation(user, cfg.min_age):
            raise HTTPException(
                status_code=403,
                detail=f"Confirm that you are {cfg.min_age} or older and have read the Privacy Policy before accessing BatchNotes.",
            )
        return _execute_permanent_delete_note(
            user,
            claims,
            note_id,
            confirm=body.confirm,
            reason=body.reason,
            reason_category=body.reasonCategory,
            second_confirm=body.secondConfirm,
        )

    @app.delete("/api/v1/admin/notes/{note_id}")
    def admin_permanent_delete_note(
        note_id: str,
        request: Request,
        confirm: str = Query(default=""),
        reason: str = Query(default=""),
        reasonCategory: str = Query(default="standard"),
        secondConfirm: str = Query(default=""),
    ) -> dict:
        claims, admin_user, _raw_token = _authenticate_request(request)
        authorize(admin_user, "admin:access", detail="Not found.")
        return _execute_permanent_delete_note(
            admin_user,
            claims,
            note_id,
            confirm=confirm,
            reason=reason,
            reason_category=reasonCategory,
            second_confirm=secondConfirm,
        )

    @app.post("/api/v1/ai/analyze")
    async def analyze_note(body: AnalyzeBody, user: dict = Depends(require_confirmed_user)) -> dict:
        if not ai_rate_limiter.allow(user["id"]):
            raise HTTPException(
                status_code=429,
                detail="Too many AI analysis requests. Please wait a minute before trying again.",
            )
        note_id = body.noteId.strip()
        if not note_id:
            raise HTTPException(status_code=400, detail="noteId is required.")

        with db.connect() as conn:
            row = conn.execute(
                "SELECT * FROM notes WHERE id = ? AND visibility = 'visible'", (note_id,)
            ).fetchone()
        if not row:
            raise HTTPException(status_code=404, detail="Contribution not found.")

        note = _note_dict(row, include_extracted_text=True)
        if not can(user, "ai:analyze", note):
            raise HTTPException(status_code=404, detail="Contribution not found.")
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
            "note": _note_dict(updated_row, include_extracted_text=True),
            "liveAiConfigured": cfg.has_live_ai_key,
        }
        if warnings:
            response["warning"] = " ".join(warnings)
        return response

    @app.post("/api/v1/ai/synthesize")
    async def synthesize(body: SynthesizeBody, user: dict = Depends(require_confirmed_user)) -> dict:
        if not ai_rate_limiter.allow(user["id"]):
            raise HTTPException(
                status_code=429,
                detail="Too many AI synthesis requests. Please wait a minute before trying again.",
            )
        subject = SUBJECT_BY_ID.get(body.subjectId.strip().lower())
        if not subject:
            raise HTTPException(status_code=400, detail="Valid subjectId is required.")
        module = get_module(subject, body.moduleNumber)
        if not module:
            raise HTTPException(status_code=400, detail=f"Valid moduleNumber is required for {subject['name']}.")

        authorize(
            user,
            "ai:synthesize",
            {"subjectId": subject["id"]},
            detail="Only scoped faculty or super admin accounts can start module-level synthesis.",
        )

        allowed_sections = faculty_allowed_sections_for_subject(user, subject["id"])
        query = "SELECT * FROM notes WHERE subject_id = ? AND module_number = ? AND visibility = 'visible'"
        query_args: list[object] = [subject["id"], module["number"]]
        if allowed_sections is not None:
            if not allowed_sections:
                raise HTTPException(status_code=403, detail="You are not assigned sections for this subject.")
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
            note = _note_dict(source_row, include_extracted_text=True)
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
    def list_module_documents(
        subjectId: str | None = None,
        moduleNumber: int = Query(default=0),
        user: dict = Depends(require_confirmed_user),
    ) -> dict:
        clauses = []
        args: list[object] = []
        if not can(user, "module_document:manage"):
            clauses.append("status = 'published'")
        else:
            assigned_subjects = faculty_assigned_subject_ids(user)
            if assigned_subjects is not None:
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
    def review_module_document(
        document_id: str,
        body: ModuleDocumentReviewBody,
        user: dict = Depends(require_confirmed_user),
    ) -> dict:
        authorize(
            user,
            "module_document:manage",
            detail="Only faculty or super admin accounts can publish or discard generated module notes.",
        )
        status = body.status.strip().lower()
        if status not in {"published", "discarded"}:
            raise HTTPException(status_code=400, detail="Status must be either 'published' or 'discarded'.")
        now = _now_iso()
        with db.connect() as conn:
            row = conn.execute("SELECT * FROM module_documents WHERE id = ?", (document_id,)).fetchone()
            if not row or not can(user, "module_document:manage", {"subjectId": row["subject_id"]}):
                raise HTTPException(status_code=404, detail="Generated module document not found.")
            conn.execute(
                "UPDATE module_documents SET status = ?, reviewed_by = ?, reviewed_at = ?, updated_at = ? WHERE id = ?",
                (status, user["id"], now, now, document_id),
            )
            updated = conn.execute("SELECT * FROM module_documents WHERE id = ?", (document_id,)).fetchone()
        return {"ok": True, "document": db.module_document_row_to_dict(updated)}

    return app


app = create_app()
