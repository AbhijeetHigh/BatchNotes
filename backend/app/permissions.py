from __future__ import annotations

from datetime import datetime, timezone
import threading
import time
from typing import Iterable

from fastapi import HTTPException

from .config import Settings
from .subjects import SECTIONS, SUBJECT_BY_ID

ROLE_STUDENT = "student"
ROLE_CR = "cr"
ROLE_FACULTY = "faculty"
ROLE_SUPER_ADMIN = "super_admin"

VALID_ROLES = (ROLE_STUDENT, ROLE_CR, ROLE_FACULTY, ROLE_SUPER_ADMIN)
ELEVATED_DB_ROLES = (ROLE_CR, ROLE_FACULTY)
VALID_SCOPE_TYPES = ("section", "subject", "global")

ROLE_RANK_TIER = {
    ROLE_FACULTY: 3,
    ROLE_SUPER_ADMIN: 3,
    ROLE_CR: 2,
    ROLE_STUDENT: 1,
}

ROLE_CACHE_MAX_TTL_SECONDS = 60

_SECTIONS_BY_LOWER = {sec.lower(): sec for sec in SECTIONS}


def _now_utc_iso() -> str:
    return datetime.now(timezone.utc).isoformat().replace("+00:00", "Z")


def parse_iso_utc(raw: str) -> datetime | None:
    text = (raw or "").strip()
    if not text:
        return None
    if text.endswith("Z"):
        text = text[:-1] + "+00:00"
    try:
        dt = datetime.fromisoformat(text)
    except ValueError:
        return None
    if dt.tzinfo is None:
        dt = dt.replace(tzinfo=timezone.utc)
    return dt.astimezone(timezone.utc)


def normalize_iso_utc(dt: datetime) -> str:
    return dt.astimezone(timezone.utc).isoformat().replace("+00:00", "Z")


class RoleCache:
    """Thread-safe short-lived per-user role cache (TTL capped at 60s)."""

    def __init__(self, ttl_seconds: int = ROLE_CACHE_MAX_TTL_SECONDS) -> None:
        self.ttl_seconds = max(1, min(ROLE_CACHE_MAX_TTL_SECONDS, int(ttl_seconds)))
        self._lock = threading.Lock()
        self._entries: dict[str, tuple[float, dict]] = {}

    def get(self, user_id: str) -> dict | None:
        key = (user_id or "").strip()
        if not key:
            return None
        now_mono = time.monotonic()
        with self._lock:
            item = self._entries.get(key)
            if not item:
                return None
            expires_mono, payload = item
            if now_mono >= expires_mono:
                self._entries.pop(key, None)
                return None
            return dict(payload)

    def set(self, user_id: str, payload: dict) -> None:
        key = (user_id or "").strip()
        if not key:
            return
        with self._lock:
            self._entries[key] = (time.monotonic() + self.ttl_seconds, dict(payload))

    def invalidate(self, user_id: str) -> None:
        key = (user_id or "").strip()
        if not key:
            return
        with self._lock:
            self._entries.pop(key, None)

    def clear(self) -> None:
        with self._lock:
            self._entries.clear()


def _parse_subject_tokens(scope_value: str) -> list[tuple[str, str]]:
    tokens: list[tuple[str, str]] = []
    for raw_part in (scope_value or "").split(","):
        part = raw_part.strip()
        if not part:
            continue
        if ":" in part:
            subj_raw, sec_raw = part.split(":", 1)
            subj = subj_raw.strip().lower()
            sec = _SECTIONS_BY_LOWER.get(sec_raw.strip().lower(), "")
            if subj in SUBJECT_BY_ID and sec:
                entry = (subj, sec)
                if entry not in tokens:
                    tokens.append(entry)
        else:
            subj = part.lower()
            if subj in SUBJECT_BY_ID:
                entry = (subj, "")
                if entry not in tokens:
                    tokens.append(entry)
    return tokens


def _parse_section_tokens(scope_value: str) -> list[str]:
    sections: list[str] = []
    for raw_part in (scope_value or "").split(","):
        part = raw_part.strip().lower()
        canonical = _SECTIONS_BY_LOWER.get(part)
        if canonical and canonical not in sections:
            sections.append(canonical)
    return sections


def validate_role_assignment(
    role: str,
    scope_type: str,
    scope_value: str,
    expires_at: str = "",
) -> tuple[str, str, str, str]:
    """Validate and canonicalize (role, scope_type, scope_value, expires_at_iso) for DB storage."""
    clean_role = (role or "").strip().lower()
    if clean_role not in ELEVATED_DB_ROLES:
        raise HTTPException(
            status_code=400,
            detail="Role must be 'cr' or 'faculty'. Super admin access is managed server-side.",
        )

    clean_scope_type = (scope_type or "").strip().lower()
    if clean_scope_type not in VALID_SCOPE_TYPES:
        raise HTTPException(status_code=400, detail="scopeType must be one of: section, subject, global.")

    clean_expires = ""
    if (expires_at or "").strip():
        parsed_exp = parse_iso_utc(expires_at)
        if parsed_exp is None:
            raise HTTPException(status_code=400, detail="expiresAt must be a valid ISO-8601 timestamp.")
        if parsed_exp <= datetime.now(timezone.utc):
            raise HTTPException(status_code=400, detail="expiresAt must be strictly in the future.")
        clean_expires = normalize_iso_utc(parsed_exp)

    if clean_role == ROLE_CR:
        if clean_scope_type != "section":
            raise HTTPException(status_code=400, detail="CR role requires scopeType 'section'.")
        sections = _parse_section_tokens(scope_value)
        if len(sections) != 1:
            raise HTTPException(status_code=400, detail="CR role requires exactly one valid section.")
        if not clean_expires:
            raise HTTPException(status_code=400, detail="CR roles require an expiration timestamp (expiresAt).")
        return clean_role, "section", sections[0], clean_expires

    # Faculty role validation
    if clean_scope_type == "global":
        return clean_role, "global", "*", clean_expires
    if clean_scope_type == "section":
        sections = _parse_section_tokens(scope_value)
        if not sections:
            raise HTTPException(status_code=400, detail="Faculty section scope requires at least one valid section.")
        return clean_role, "section", ",".join(sections), clean_expires

    subject_tokens = _parse_subject_tokens(scope_value)
    if not subject_tokens:
        raise HTTPException(
            status_code=400,
            detail="Faculty subject scope requires valid subject IDs (optionally subjectId:Section).",
        )
    normalized_tokens = [f"{s}:{sec}" if sec else s for s, sec in subject_tokens]
    return clean_role, "subject", ",".join(normalized_tokens), clean_expires


def is_env_super_admin(
    cfg: Settings,
    uid: str,
    email: str,
    email_verified: bool,
    sign_in_provider: str | None,
) -> bool:
    clean_uid = (uid or "").strip()
    if clean_uid and clean_uid in cfg.super_admin_uids:
        return True
    return (
        sign_in_provider == "google.com"
        and email_verified is True
        and bool(email)
        and email.strip().lower() in cfg.super_admin_emails
    )


def _parse_env_role_entry(raw_entry: str) -> tuple[str, str]:
    """Split an env role entry 'email|optional_scope' into (lowercase_email, scope_spec)."""
    if "|" in raw_entry:
        email_part, scope_part = raw_entry.split("|", 1)
        return email_part.strip().lower(), scope_part.strip()
    return raw_entry.strip().lower(), ""


def _resolve_env_faculty_scope(scope_spec: str) -> tuple[str, str]:
    clean = (scope_spec or "").strip()
    if not clean or clean == "*":
        return "global", "*"
    if ":" in clean:
        kind, val = clean.split(":", 1)
        kind_l = kind.strip().lower()
        val_s = val.strip()
        if kind_l == "section" and val_s.upper() in SECTIONS:
            return "section", val_s.upper()
        if kind_l == "subject":
            tokens = [t.strip().lower() for t in val_s.split("+") if t.strip().lower() in SUBJECT_BY_ID]
            if not tokens:
                tokens = [t.strip().lower() for t in val_s.split(",") if t.strip().lower() in SUBJECT_BY_ID]
            if tokens:
                return "subject", ",".join(tokens)
        if kind_l == "global":
            return "global", "*"
    if clean.upper() in SECTIONS:
        return "section", clean.upper()
    if clean.lower() in SUBJECT_BY_ID:
        return "subject", clean.lower()
    return "global", "*"


def _resolve_env_cr_scope(scope_spec: str, fallback_section: str = "") -> tuple[str, str]:
    clean = (scope_spec or "").strip()
    if clean.lower().startswith("section:"):
        clean = clean.split(":", 1)[1].strip()
    if clean.upper() in SECTIONS:
        return "section", clean.upper()
    fb = (fallback_section or "").strip().upper()
    if fb in SECTIONS:
        return "section", fb
    return "section", ""


def get_env_faculty_role(
    cfg: Settings,
    email: str,
    email_verified: bool,
    sign_in_provider: str | None,
) -> tuple[str, str] | None:
    if sign_in_provider != "google.com" or email_verified is not True or not email or "@" not in email:
        return None
    clean_email = email.strip().lower()
    if clean_email.rsplit("@", 1)[1] != cfg.teacher_email_domain:
        return None
    for entry in cfg.faculty_admin_emails:
        entry_email, scope_spec = _parse_env_role_entry(entry)
        if entry_email == clean_email:
            return _resolve_env_faculty_scope(scope_spec)
    return None


def get_env_cr_role(
    cfg: Settings,
    email: str,
    email_verified: bool,
    sign_in_provider: str | None,
    *,
    fallback_section: str = "",
) -> tuple[str, str] | None:
    if sign_in_provider != "google.com" or email_verified is not True or not email or "@" not in email:
        return None
    clean_email = email.strip().lower()
    if clean_email.rsplit("@", 1)[1] != cfg.student_email_domain:
        return None
    for entry in cfg.cr_admin_emails:
        entry_email, scope_spec = _parse_env_role_entry(entry)
        if entry_email == clean_email:
            return _resolve_env_cr_scope(scope_spec, fallback_section=fallback_section)
    return None


def is_env_role_allowlisted(
    cfg: Settings,
    uid: str,
    email: str,
    email_verified: bool,
    sign_in_provider: str | None,
) -> bool:
    # Only super_admin may use any email domain; faculty uses @tict.edu.in and CR/student use @tint.edu.in.
    return is_env_super_admin(cfg, uid, email, email_verified, sign_in_provider)


def _default_student_role_info() -> dict:
    return {
        "role": ROLE_STUDENT,
        "roleScopeType": "none",
        "roleScopeValue": "",
        "roleExpiresAt": "",
        "roleId": "",
        "isEnvSuperAdmin": False,
    }


def resolve_effective_role(
    db,
    cfg: Settings,
    role_cache: RoleCache,
    uid: str,
    email: str,
    email_verified: bool,
    sign_in_provider: str | None,
    now_iso: str | None = None,
    fallback_section: str = "",
) -> dict:
    """Resolve user's authoritative role from env role lists or active DB user_roles."""
    if is_env_super_admin(cfg, uid, email, email_verified, sign_in_provider):
        return {
            "role": ROLE_SUPER_ADMIN,
            "roleScopeType": "global",
            "roleScopeValue": "*",
            "roleExpiresAt": "",
            "roleId": "",
            "isEnvSuperAdmin": True,
        }

    env_faculty = get_env_faculty_role(cfg, email, email_verified, sign_in_provider)
    if env_faculty is not None:
        return {
            "role": ROLE_FACULTY,
            "roleScopeType": env_faculty[0],
            "roleScopeValue": env_faculty[1],
            "roleExpiresAt": "",
            "roleId": "",
            "isEnvSuperAdmin": False,
        }

    env_cr = get_env_cr_role(
        cfg, email, email_verified, sign_in_provider, fallback_section=fallback_section
    )
    if env_cr is not None:
        return {
            "role": ROLE_CR,
            "roleScopeType": env_cr[0],
            "roleScopeValue": env_cr[1],
            "roleExpiresAt": "",
            "roleId": "",
            "isEnvSuperAdmin": False,
        }

    now_dt = datetime.now(timezone.utc) if not now_iso else (parse_iso_utc(now_iso) or datetime.now(timezone.utc))

    cached = role_cache.get(uid)
    if cached is not None:
        exp_str = str(cached.get("roleExpiresAt") or "")
        exp_dt = parse_iso_utc(exp_str) if exp_str else None
        if exp_dt is not None and exp_dt <= now_dt:
            role_cache.invalidate(uid)
            return _default_student_role_info()
        return cached

    with db.connect() as conn:
        row = conn.execute(
            """
            SELECT id, role, scope_type, scope_value, expires_at
            FROM user_roles
            WHERE user_id = ? AND revoked_at = ''
            ORDER BY granted_at DESC
            LIMIT 1
            """,
            (uid,),
        ).fetchone()

    if row and row["role"] in ELEVATED_DB_ROLES:
        exp_str = str(row["expires_at"] or "").strip()
        exp_dt = parse_iso_utc(exp_str) if exp_str else None
        if exp_dt is None or exp_dt > now_dt:
            resolved = {
                "role": row["role"],
                "roleScopeType": row["scope_type"],
                "roleScopeValue": row["scope_value"],
                "roleExpiresAt": exp_str,
                "roleId": row["id"],
                "isEnvSuperAdmin": False,
            }
            role_cache.set(uid, resolved)
            return resolved

    fallback = _default_student_role_info()
    role_cache.set(uid, fallback)
    return fallback


def _actor_uid(user: dict) -> str:
    return str(user.get("id") or "").strip()


def _resource_section(resource: dict) -> str:
    return str(
        resource.get("contributorSection")
        or resource.get("contributor_section")
        or resource.get("section")
        or ""
    ).strip()


def _resource_subject_id(resource: dict) -> str:
    return str(resource.get("subjectId") or resource.get("subject_id") or "").strip().lower()


def _is_own_resource(actor_id: str, resource: dict | None) -> bool:
    if not actor_id or not resource:
        return False
    owner_fields: Iterable[str] = (
        resource.get("contributorId") or "",
        resource.get("contributor_id") or "",
        resource.get("reporterUserId") or "",
        resource.get("reporter_user_id") or "",
        resource.get("userId") or "",
        resource.get("user_id") or "",
    )
    return any(str(val).strip() == actor_id for val in owner_fields if str(val).strip())


def _is_target_self(actor_id: str, resource: dict | None) -> bool:
    if not actor_id or not resource:
        return False
    target_id = str(resource.get("userId") or resource.get("user_id") or resource.get("id") or "").strip()
    return bool(target_id) and target_id == actor_id


def _note_in_scope(user: dict, resource: dict | None, *, require_section_for_cr: bool = True) -> bool:
    if not resource:
        return False
    role = str(user.get("role") or ROLE_STUDENT).lower()
    if role == ROLE_SUPER_ADMIN:
        return True
    if role == ROLE_CR:
        if user.get("roleScopeType") != "section":
            return False
        cr_section = str(user.get("roleScopeValue") or "").strip().lower()
        res_section = _resource_section(resource).lower()
        if require_section_for_cr:
            return bool(cr_section and res_section and cr_section == res_section)
        return bool(cr_section)

    if role == ROLE_FACULTY:
        scope_type = str(user.get("roleScopeType") or "none").lower()
        scope_value = str(user.get("roleScopeValue") or "").strip()
        if scope_type == "global":
            return True
        res_section = _resource_section(resource).lower()
        res_subject = _resource_subject_id(resource)
        if scope_type == "section":
            allowed_sections = {sec.lower() for sec in _parse_section_tokens(scope_value)}
            return bool(res_section and res_section in allowed_sections)
        if scope_type == "subject":
            tokens = _parse_subject_tokens(scope_value)
            if not tokens or not res_subject:
                return False
            for subj_id, req_sec in tokens:
                if subj_id != res_subject:
                    continue
                if not req_sec or (res_section and req_sec.lower() == res_section):
                    return True
            return False
    return False


def _subject_in_scope(user: dict, subject_id: str) -> bool:
    role = str(user.get("role") or ROLE_STUDENT).lower()
    if role == ROLE_SUPER_ADMIN:
        return True
    if role != ROLE_FACULTY:
        return False
    scope_type = str(user.get("roleScopeType") or "none").lower()
    scope_value = str(user.get("roleScopeValue") or "").strip()
    if scope_type == "global":
        return True
    if scope_type == "section":
        return bool(_parse_section_tokens(scope_value))
    if scope_type == "subject":
        clean_subject = (subject_id or "").strip().lower()
        tokens = _parse_subject_tokens(scope_value)
        if not clean_subject:
            return bool(tokens)
        return any(subj_id == clean_subject for subj_id, _ in tokens)
    return False


def _user_in_scope(user: dict, resource: dict | None) -> bool:
    if not resource:
        return False
    role = str(user.get("role") or ROLE_STUDENT).lower()
    if role == ROLE_SUPER_ADMIN:
        return True
    if role != ROLE_FACULTY:
        return False
    scope_type = str(user.get("roleScopeType") or "none").lower()
    scope_value = str(user.get("roleScopeValue") or "").strip()
    target_section = str(resource.get("section") or "").strip().lower()
    if scope_type == "global":
        return True
    if scope_type == "section":
        allowed = {sec.lower() for sec in _parse_section_tokens(scope_value)}
        return bool(target_section and target_section in allowed)
    if scope_type == "subject":
        tokens = _parse_subject_tokens(scope_value)
        if not tokens:
            return False
        if any(req_sec == "" for _, req_sec in tokens):
            return True
        allowed = {req_sec.lower() for _, req_sec in tokens if req_sec}
        return bool(target_section and target_section in allowed)
    return False


def build_faculty_note_scope_sql(
    user: dict,
    *,
    subject_col: str = "subject_id",
    section_col: str = "contributor_section",
) -> tuple[str, list[object]]:
    """Return SQL WHERE clause fragment and parameters for faculty note scope filtering."""
    role = str(user.get("role") or ROLE_STUDENT).lower()
    if role == ROLE_SUPER_ADMIN:
        return "1 = 1", []
    if role != ROLE_FACULTY:
        return "1 = 0", []

    scope_type = str(user.get("roleScopeType") or "none").lower()
    scope_value = str(user.get("roleScopeValue") or "").strip()
    if scope_type == "global":
        return "1 = 1", []
    if scope_type == "section":
        sections = _parse_section_tokens(scope_value)
        if not sections:
            return "1 = 0", []
        placeholders = ", ".join("?" for _ in sections)
        return f"LOWER({section_col}) IN ({placeholders})", [s.lower() for s in sections]
    if scope_type == "subject":
        tokens = _parse_subject_tokens(scope_value)
        if not tokens:
            return "1 = 0", []
        parts: list[str] = []
        args: list[object] = []
        for subj_id, req_sec in tokens:
            if req_sec:
                parts.append(f"(LOWER({subject_col}) = ? AND LOWER({section_col}) = ?)")
                args.extend([subj_id.lower(), req_sec.lower()])
            else:
                parts.append(f"LOWER({subject_col}) = ?")
                args.append(subj_id.lower())
        return "(" + " OR ".join(parts) + ")", args
    return "1 = 0", []


def faculty_allowed_sections_for_subject(user: dict, subject_id: str) -> list[str] | None:
    """Return None if unrestricted sections for subject, list[str] if section-restricted, or [] if denied."""
    role = str(user.get("role") or ROLE_STUDENT).lower()
    if role == ROLE_SUPER_ADMIN:
        return None
    if role != ROLE_FACULTY:
        return []
    scope_type = str(user.get("roleScopeType") or "none").lower()
    scope_value = str(user.get("roleScopeValue") or "").strip()
    if scope_type == "global":
        return None
    if scope_type == "section":
        return _parse_section_tokens(scope_value)
    if scope_type == "subject":
        clean_subj = (subject_id or "").strip().lower()
        matching = [req_sec for subj, req_sec in _parse_subject_tokens(scope_value) if subj == clean_subj]
        if not matching:
            return []
        if any(sec == "" for sec in matching):
            return None
        return list(dict.fromkeys(matching))
    return []


def faculty_assigned_subject_ids(user: dict) -> list[str] | None:
    """Return None if faculty has all subjects allowed, or list of allowed subject IDs."""
    role = str(user.get("role") or ROLE_STUDENT).lower()
    if role == ROLE_SUPER_ADMIN:
        return None
    if role != ROLE_FACULTY:
        return []
    scope_type = str(user.get("roleScopeType") or "none").lower()
    scope_value = str(user.get("roleScopeValue") or "").strip()
    if scope_type in ("global", "section"):
        return None if scope_type == "global" or _parse_section_tokens(scope_value) else []
    if scope_type == "subject":
        return list(dict.fromkeys(subj for subj, _ in _parse_subject_tokens(scope_value)))
    return []


def build_moderation_note_scope_sql(
    user: dict,
    *,
    subject_col: str = "subject_id",
    section_col: str = "contributor_section",
) -> tuple[str, list[object]]:
    """Return SQL WHERE clause + params restricting moderation queries by active role scope."""
    role = str(user.get("role") or ROLE_STUDENT).lower()
    if role == ROLE_SUPER_ADMIN:
        return "1 = 1", []
    if role == ROLE_CR:
        sec = str(user.get("roleScopeValue") or "").strip().lower()
        if user.get("roleScopeType") != "section" or not sec:
            return "1 = 0", []
        return f"LOWER({section_col}) = ?", [sec]
    if role == ROLE_FACULTY:
        return build_faculty_note_scope_sql(user, subject_col=subject_col, section_col=section_col)
    return "1 = 0", []


# Explicit action registries for clear policy inspection.
_PUBLIC_VISIBLE_NOTE_ACTIONS = frozenset({"note:view", "note:download", "ai:analyze"})
_OWNER_NOTE_ACTIONS = frozenset({"note:owner_edit", "note:owner_delete"})
_REPORT_DECISION_CR_ACTIONS = frozenset({"report:confirm", "report:reject"})
_FACULTY_SCOPED_NOTE_ACTIONS = frozenset(
    {
        "report:resolve",
        "report:dismiss",
        "note:soft_delete",
        "note:restore",
        "note:permanent_delete",
        "note:takedown",
        "note:view_hidden",
        "contest:review",
    }
)
_SUPER_ADMIN_GLOBAL_ACTIONS = frozenset(
    {
        "admin:access",
        "stats:view",
        "audit:view",
        "role:list",
        "user:list_full",
        "user:view_emails",
        "user:view_detail",
        "user:manage",
    }
)
_SUPER_ADMIN_TARGETED_USER_ACTIONS = frozenset(
    {"user:suspend", "user:unsuspend", "user:delete", "role:grant", "role:revoke"}
)


def can(user: dict | None, action: str, resource: dict | None = None) -> bool:
    """Single deny-by-default authorization predicate for BatchNotes."""
    if not user:
        return False
    actor_id = _actor_uid(user)
    if not actor_id or bool(user.get("suspended")):
        return False

    role = str(user.get("role") or ROLE_STUDENT).lower()
    if role not in VALID_ROLES:
        return False

    act = (action or "").strip()
    if not act:
        return False

    # Note upload: allowed for all active roles
    if act == "note:upload":
        return True

    # Normal library/note access: visible notes only, respecting faculty scope if scoped
    if act in _PUBLIC_VISIBLE_NOTE_ACTIONS:
        if resource is not None and resource.get("visibility", "visible") != "visible":
            return False
        if role == ROLE_FACULTY and resource is not None:
            return _note_in_scope(user, resource)
        return True

    # Owner self-service edits/removals on their own visible note
    if act in _OWNER_NOTE_ACTIONS:
        if not resource or resource.get("visibility", "visible") != "visible":
            return False
        owner_id = str(resource.get("contributorId") or resource.get("contributor_id") or "").strip()
        return bool(owner_id) and owner_id == actor_id

    # Owner contest on their own hidden/removed note (opens review item for faculty)
    if act == "note:contest":
        if not resource or resource.get("visibility") not in ("hidden", "removed"):
            return False
        owner_id = str(resource.get("contributorId") or resource.get("contributor_id") or "").strip()
        return bool(owner_id) and owner_id == actor_id

    # Submitting a report: all roles may report someone else's visible note
    if act == "report:submit":
        if not resource:
            return True
        if resource.get("visibility", "visible") != "visible":
            return False
        return not _is_own_resource(actor_id, resource)

    # Queue visibility (CR, faculty, super_admin)
    if act == "moderation:view_queue":
        return role in (ROLE_CR, ROLE_FACULTY, ROLE_SUPER_ADMIN)

    # CR + Faculty + Super Admin report confirmation/rejection (nobody acts on own note/report)
    if act in _REPORT_DECISION_CR_ACTIONS:
        if role not in (ROLE_CR, ROLE_FACULTY, ROLE_SUPER_ADMIN) or not resource:
            return False
        if _is_own_resource(actor_id, resource):
            return False
        return _note_in_scope(user, resource)

    # Faculty + Super Admin moderation, resolve/dismiss, hide/restore/delete/takedown (CR excluded)
    if act in _FACULTY_SCOPED_NOTE_ACTIONS:
        if role not in (ROLE_FACULTY, ROLE_SUPER_ADMIN) or not resource:
            return False
        if _is_own_resource(actor_id, resource):
            return False
        return _note_in_scope(user, resource)

    # Faculty limited student list & user flagging
    if act == "user:list_limited":
        if role == ROLE_SUPER_ADMIN:
            return True
        if role == ROLE_FACULTY:
            return _subject_in_scope(user, "") or bool(_parse_section_tokens(str(user.get("roleScopeValue") or "")))
        return False

    if act == "user:flag":
        if role not in (ROLE_FACULTY, ROLE_SUPER_ADMIN) or not resource:
            return False
        if _is_target_self(actor_id, resource) or _is_own_resource(actor_id, resource):
            return False
        return _user_in_scope(user, resource)

    # Faculty synthesis / module document management
    if act in ("ai:synthesize", "module_document:manage"):
        if role not in (ROLE_FACULTY, ROLE_SUPER_ADMIN):
            return False
        subject_id = _resource_subject_id(resource or {})
        return _subject_in_scope(user, subject_id)

    # Super Admin global powers
    if act in _SUPER_ADMIN_GLOBAL_ACTIONS:
        return role == ROLE_SUPER_ADMIN

    # Super Admin label correction on uploaded_as_role (still disallow acting on own note)
    if act == "note:correct_role_label":
        if role != ROLE_SUPER_ADMIN or not resource:
            return False
        return not _is_own_resource(actor_id, resource)

    # Super Admin user suspension/deletion/role grants (cannot target self or env super_admin)
    if act in _SUPER_ADMIN_TARGETED_USER_ACTIONS:
        if role != ROLE_SUPER_ADMIN or not resource:
            return False
        if _is_target_self(actor_id, resource):
            return False
        if bool(resource.get("isEnvSuperAdmin")):
            return False
        return True

    return False


def authorize(
    user: dict | None,
    action: str,
    resource: dict | None = None,
    *,
    detail: str = "You do not have permission to perform this action.",
) -> None:
    """Enforce `can(user, action, resource)` or raise HTTP 403."""
    if not can(user, action, resource):
        raise HTTPException(status_code=403, detail=detail)
