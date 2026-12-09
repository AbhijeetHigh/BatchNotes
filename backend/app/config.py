from dataclasses import dataclass
import os
from pathlib import Path

from dotenv import load_dotenv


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
        )
