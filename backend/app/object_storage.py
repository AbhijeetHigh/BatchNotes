from __future__ import annotations

from urllib.parse import quote

import boto3
from botocore.config import Config
from botocore.exceptions import ClientError

from .config import Settings
from .pdf_utils import resolve_pdf, store_pdf

HF_PATH_PREFIX = "hf://"


def huggingface_storage_enabled(cfg: Settings) -> bool:
    return bool(cfg.hf_s3_access_key and cfg.hf_s3_secret_key and cfg.hf_s3_bucket)


def _s3_client(cfg: Settings):
    if not huggingface_storage_enabled(cfg):
        raise RuntimeError("Hugging Face storage credentials are not configured.")
    return boto3.client(
        "s3",
        endpoint_url=cfg.hf_s3_endpoint,
        aws_access_key_id=cfg.hf_s3_access_key,
        aws_secret_access_key=cfg.hf_s3_secret_key,
        config=Config(
            region_name=cfg.hf_s3_region,
            s3={"addressing_style": "path"},
            request_checksum_calculation="when_required",
            response_checksum_validation="when_required",
        ),
    )


def store_note_pdf(cfg: Settings, subject_id: str, module_number: int, section: str,
                   note_id: str, clean_name: str, data: bytes) -> str:
    if not huggingface_storage_enabled(cfg):
        return store_pdf(cfg.uploads_dir, subject_id, module_number, section, note_id, clean_name, data)

    safe_section = "".join(ch if ch.isalnum() or ch in "._-" else "_" for ch in section)
    safe_name = "".join(ch if ch.isalnum() or ch in "._-" else "_" for ch in clean_name)
    key = f"notes/{subject_id}/module-{module_number}/{safe_section}/{note_id}-{safe_name}"
    _s3_client(cfg).put_object(Bucket=cfg.hf_s3_bucket, Key=key, Body=data, ContentType="application/pdf")
    return f"{HF_PATH_PREFIX}{key}"


def read_note_pdf(cfg: Settings, storage_path: str) -> bytes | None:
    if storage_path.startswith(HF_PATH_PREFIX):
        key = storage_path[len(HF_PATH_PREFIX):]
        try:
            response = _s3_client(cfg).get_object(Bucket=cfg.hf_s3_bucket, Key=key)
            return response["Body"].read()
        except ClientError as exc:
            code = str(exc.response.get("Error", {}).get("Code", ""))
            if code in {"NoSuchKey", "404", "NotFound"}:
                return None
            raise
    path = resolve_pdf(cfg.uploads_dir, storage_path)
    return path.read_bytes() if path else None


def delete_note_pdf(cfg: Settings, storage_path: str) -> None:
    if storage_path.startswith(HF_PATH_PREFIX):
        key = storage_path[len(HF_PATH_PREFIX):]
        _s3_client(cfg).delete_object(Bucket=cfg.hf_s3_bucket, Key=key)
        return
    path = resolve_pdf(cfg.uploads_dir, storage_path)
    if path:
        path.unlink(missing_ok=True)


def download_filename_header(filename: str, inline: bool = False) -> str:
    disposition = "inline" if inline else "attachment"
    return f"{disposition}; filename*=UTF-8''{quote(filename)}"
