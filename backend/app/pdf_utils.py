from pathlib import Path
import re

import pymupdf

MAX_EXTRACTED_CHARS = 12_000
_UNSAFE_FILENAME_RE = re.compile(r"[\r\n\t\x00-\x1f\"]")
_PATH_SAFE_RE = re.compile(r"[^a-zA-Z0-9._-]")


def sanitize_filename(raw_name: str) -> str:
    name = (raw_name or "").replace("\\", "/").split("/")[-1]
    return _UNSAFE_FILENAME_RE.sub("_", name).strip()


def validate_pdf_upload(raw_name: str, data: bytes, max_bytes: int) -> tuple[str | None, int, str]:
    clean_name = sanitize_filename(raw_name)
    if not clean_name.lower().endswith(".pdf"):
        return None, 400, "Only .pdf files are accepted."
    if not data:
        return None, 400, "Please attach a non-empty PDF file."
    if len(data) > max_bytes:
        return None, 413, f"PDF exceeds maximum allowed size ({max_bytes // (1024 * 1024)} MB)."
    if b"%PDF-" not in data[:1024]:
        return None, 400, "Uploaded file is not a valid PDF document."
    return clean_name, 200, ""


async def read_upload_limited(upload: object, max_bytes: int, chunk_size: int = 65536) -> bytes | None:
    """Read an UploadFile in chunks, returning None immediately if size exceeds max_bytes."""
    chunks: list[bytes] = []
    total = 0
    while True:
        chunk = await upload.read(chunk_size)  # type: ignore[attr-defined]
        if not chunk:
            break
        total += len(chunk)
        if total > max_bytes:
            return None
        chunks.append(chunk)
    return b"".join(chunks)


def extract_pdf_text(data: bytes) -> str:
    if not data:
        return ""
    try:
        chunks: list[str] = []
        total = 0
        with pymupdf.open(stream=data, filetype="pdf") as doc:
            for page in doc:
                text = page.get_text("text") or ""
                if text:
                    chunks.append(text)
                    total += len(text)
                if total >= MAX_EXTRACTED_CHARS:
                    break
        cleaned = " ".join(" ".join(chunks).split())
        return cleaned[:MAX_EXTRACTED_CHARS]
    except Exception:
        return ""


def store_pdf(
    uploads_dir: Path,
    subject_id: str,
    module_number: int,
    section: str,
    note_id: str,
    clean_name: str,
    data: bytes,
) -> str:
    safe_section = _PATH_SAFE_RE.sub("_", section)
    safe_file = _PATH_SAFE_RE.sub("_", clean_name)
    rel_dir = Path(subject_id) / f"module-{module_number}" / safe_section
    target_dir = (uploads_dir / rel_dir).resolve()
    uploads_resolved = uploads_dir.resolve()
    if not target_dir.is_relative_to(uploads_resolved):
        raise ValueError("Invalid storage directory")
    target_dir.mkdir(parents=True, exist_ok=True)
    final_name = f"{note_id}-{safe_file}"
    target_file = (target_dir / final_name).resolve()
    if not target_file.is_relative_to(target_dir):
        raise ValueError("Invalid target filename")
    target_file.write_bytes(data)
    return (rel_dir / final_name).as_posix()


def resolve_pdf(uploads_dir: Path, storage_rel_path: str) -> Path | None:
    if not storage_rel_path:
        return None
    uploads_resolved = uploads_dir.resolve()
    target = (uploads_resolved / storage_rel_path).resolve()
    if not target.is_relative_to(uploads_resolved) or not target.is_file():
        return None
    return target
