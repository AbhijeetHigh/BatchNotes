from dataclasses import dataclass
import os
from pathlib import Path

from dotenv import load_dotenv

MIN_AGE = 16


def _parse_bool_env(raw: str | None, default: bool = False) -> bool:
    if raw is None or not raw.strip():
        return default
    return raw.strip().lower() in ("1", "true", "yes", "on")


@dataclass(frozen=True)
class Settings:
    port: int
    data_dir: Path
    uploads_dir: Path
    firebase_project_id: str
    gemini_api_key: str
    open_ai_api_key: str
    cors_origins: tuple[str, ...]
    max_upload_bytes: int = 25 * 1024 * 1024
    gemini_model: str = "gemini-3.8-flash"
    hf_s3_endpoint: str = "https://sam-r1ddha02.s3.hf.co"
    hf_s3_bucket: str = ""
    hf_s3_region: str = "us-east-1"
    hf_s3_access_key: str = ""
    hf_s3_secret_key: str = ""
    database_url: str = ""
    student_email_domain: str = "tint.edu.in"
    teacher_email_domain: str = "tict.edu.in"
    firebase_web_api_key: str = ""
    firebase_service_account_json: str = ""
    reauth_max_age_seconds: int = 300
    account_delete_rate_limit: int = 5
    account_delete_rate_window_seconds: int = 60
    report_rate_limit: int = 10
    report_rate_window_seconds: int = 60
    auth_rate_limit: int = 30
    auth_rate_window_seconds: int = 60
    upload_rate_limit: int = 20
    upload_rate_window_seconds: int = 60
    ai_rate_limit: int = 15
    ai_rate_window_seconds: int = 60
    policy_version: str = "2026-12-15"
    min_age: int = MIN_AGE
    super_admin_uids: tuple[str, ...] = ()
    super_admin_emails: tuple[str, ...] = ()
    faculty_admin_emails: tuple[str, ...] = ()
    cr_admin_emails: tuple[str, ...] = ()
    contact_email: str = ""
    show_faculty_name: bool = False
    hard_delete_cooloff_hours: int = 24
    role_cache_ttl_seconds: int = 60
    admin_reauth_max_age_seconds: int = 1800
    admin_stats_cache_ttl_seconds: int = 60
    notes_stats_cache_ttl_seconds: int = 30
    moderation_summary_cache_ttl_seconds: int = 30
    profile_cache_ttl_seconds: int = 30

    @property
    def has_live_ai_key(self) -> bool:
        return bool(self.gemini_api_key or self.open_ai_api_key)

    @property
    def ai_provider(self) -> str:
        if self.gemini_api_key:
            return "gemini"
        if self.open_ai_api_key:
            return "openai"
        return "server-heuristic-preview"

    @classmethod
    def from_env(cls, base_dir: Path | None = None) -> "Settings":
        backend_root = Path(
            os.getenv("BATCHNOTES_BACKEND_DIR") or base_dir or Path(__file__).resolve().parent.parent
        ).resolve()
        load_dotenv(backend_root / ".env", override=False)
        raw_origins = os.getenv("CORS_ORIGINS", "*").strip()
        origins = tuple(o.strip() for o in raw_origins.split(",") if o.strip()) or ("*",)
        raw_super_uids = os.getenv("SUPER_ADMIN_UIDS", "").strip() or os.getenv("ADMIN_UIDS", "").strip()
        super_admin_uids = tuple(uid.strip() for uid in raw_super_uids.split(",") if uid.strip())
        raw_super_emails = os.getenv("SUPER_ADMIN_EMAILS", "").strip() or os.getenv("ADMIN_EMAILS", "").strip()
        super_admin_emails = tuple(
            addr.strip().lower() for addr in raw_super_emails.split(",") if addr.strip() and "@" in addr
        )
        raw_faculty_emails = os.getenv("FACULTY_ADMIN_EMAILS", "").strip()
        faculty_admin_emails = tuple(
            entry.strip() for entry in raw_faculty_emails.split(",") if entry.strip() and "@" in entry
        )
        raw_cr_emails = os.getenv("CR_ADMIN_EMAILS", "").strip()
        cr_admin_emails = tuple(
            entry.strip() for entry in raw_cr_emails.split(",") if entry.strip() and "@" in entry
        )
        raw_cache_ttl = max(1, int(os.getenv("ROLE_CACHE_TTL_SECONDS", "60")))
        return cls(
            port=int(os.getenv("PORT", "8000")),
            data_dir=backend_root / "data",
            uploads_dir=backend_root / "uploads",
            firebase_project_id=os.getenv("FIREBASE_PROJECT_ID", "batchnotes-c3d9f").strip(),
            gemini_api_key=os.getenv("GEMINI_API_KEY", "").strip(),
            open_ai_api_key=os.getenv("OPENAI_API_KEY", "").strip(),
            cors_origins=origins,
            gemini_model=os.getenv("GEMINI_MODEL", "gemini-3.8-flash").strip() or "gemini-3.8-flash",
            hf_s3_endpoint=os.getenv("HF_S3_ENDPOINT", "https://sam-r1ddha02.s3.hf.co").strip().rstrip("/"),
            hf_s3_bucket=os.getenv("HF_S3_BUCKET", "").strip(),
            hf_s3_region=os.getenv("HF_S3_REGION", "us-east-1").strip(),
            hf_s3_access_key=os.getenv("HF_S3_ACCESS_KEY", "").strip(),
            hf_s3_secret_key=os.getenv("HF_S3_SECRET_KEY", "").strip(),
            database_url=os.getenv("DATABASE_URL", "").strip(),
            student_email_domain=os.getenv("STUDENT_EMAIL_DOMAIN", "tint.edu.in").strip().lower().lstrip("@"),
            teacher_email_domain=os.getenv("TEACHER_EMAIL_DOMAIN", "tict.edu.in").strip().lower().lstrip("@"),
            firebase_web_api_key=os.getenv("FIREBASE_WEB_API_KEY", "").strip(),
            firebase_service_account_json=os.getenv("FIREBASE_SERVICE_ACCOUNT_JSON", "").strip(),
            reauth_max_age_seconds=max(60, int(os.getenv("REAUTH_MAX_AGE_SECONDS", "300"))),
            account_delete_rate_limit=max(1, int(os.getenv("ACCOUNT_DELETE_RATE_LIMIT", "5"))),
            account_delete_rate_window_seconds=max(10, int(os.getenv("ACCOUNT_DELETE_RATE_WINDOW_SECONDS", "60"))),
            report_rate_limit=max(1, int(os.getenv("REPORT_RATE_LIMIT", "10"))),
            report_rate_window_seconds=max(10, int(os.getenv("REPORT_RATE_WINDOW_SECONDS", "60"))),
            auth_rate_limit=max(1, int(os.getenv("AUTH_RATE_LIMIT", "30"))),
            auth_rate_window_seconds=max(10, int(os.getenv("AUTH_RATE_WINDOW_SECONDS", "60"))),
            upload_rate_limit=max(1, int(os.getenv("UPLOAD_RATE_LIMIT", "20"))),
            upload_rate_window_seconds=max(10, int(os.getenv("UPLOAD_RATE_WINDOW_SECONDS", "60"))),
            ai_rate_limit=max(1, int(os.getenv("AI_RATE_LIMIT", "15"))),
            ai_rate_window_seconds=max(10, int(os.getenv("AI_RATE_WINDOW_SECONDS", "60"))),
            policy_version=os.getenv("POLICY_VERSION", "2026-12-15").strip() or "2026-12-15",
            min_age=max(1, int(os.getenv("MIN_AGE", str(MIN_AGE)))),
            super_admin_uids=super_admin_uids,
            super_admin_emails=super_admin_emails,
            faculty_admin_emails=faculty_admin_emails,
            cr_admin_emails=cr_admin_emails,
            contact_email=os.getenv("CONTACT_EMAIL", "").strip(),
            show_faculty_name=_parse_bool_env(os.getenv("SHOW_FACULTY_NAME"), False),
            hard_delete_cooloff_hours=max(0, int(os.getenv("HARD_DELETE_COOLOFF_HOURS", "24"))),
            role_cache_ttl_seconds=min(60, raw_cache_ttl),
            admin_reauth_max_age_seconds=max(60, int(os.getenv("ADMIN_REAUTH_MAX_AGE_SECONDS", "1800"))),
            admin_stats_cache_ttl_seconds=max(1, int(os.getenv("ADMIN_STATS_CACHE_TTL_SECONDS", "60"))),
            notes_stats_cache_ttl_seconds=max(1, int(os.getenv("NOTES_STATS_CACHE_TTL_SECONDS", "30"))),
            moderation_summary_cache_ttl_seconds=max(1, int(os.getenv("MODERATION_SUMMARY_CACHE_TTL_SECONDS", "30"))),
            profile_cache_ttl_seconds=max(1, int(os.getenv("PROFILE_CACHE_TTL_SECONDS", "30"))),
        )
