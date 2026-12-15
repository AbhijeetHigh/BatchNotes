from __future__ import annotations

import asyncio
from datetime import datetime, timedelta, timezone
import json
import logging
from pathlib import Path

from cryptography.hazmat.primitives import serialization
from cryptography.hazmat.primitives.asymmetric import rsa
from fastapi.testclient import TestClient
import httpx
import jwt
import pytest

from app import main as app_main
from app.auth import (
    FirebaseDeletionConfigError,
    FirebaseDeletionError,
    FirebaseVerifier,
    delete_firebase_user,
)
from app.config import Settings
from app.db import Database
from app.pdf_utils import resolve_pdf


def _generate_rsa_pair():
    private_key = rsa.generate_private_key(public_exponent=65537, key_size=2048)
    public_key = private_key.public_key()
    pem = private_key.private_bytes(
        encoding=serialization.Encoding.PEM,
        format=serialization.PrivateFormat.PKCS8,
        encryption_algorithm=serialization.NoEncryption(),
    ).decode("utf-8")
    return private_key, public_key, pem


def _mint_id_token(
    private_key,
    *,
    project_id: str,
    uid: str,
    email: str,
    name: str,
    auth_time: int | None,
) -> str:
    now = int(datetime.now(timezone.utc).timestamp())
    payload: dict = {
        "iss": f"https://securetoken.google.com/{project_id}",
        "aud": project_id,
        "sub": uid,
        "iat": now,
        "exp": now + 3600,
        "email": email,
        "email_verified": True,
        "name": name,
        "firebase": {"sign_in_provider": "google.com"},
    }
    if auth_time is not None:
        payload["auth_time"] = auth_time
    return jwt.encode(payload, private_key, algorithm="RS256", headers={"kid": "test-kid"})


def _make_settings(tmp_path: Path, **overrides) -> Settings:
    data_dir = tmp_path / "data"
    uploads_dir = tmp_path / "uploads"
    base = Settings(
        port=8000,
        data_dir=data_dir,
        uploads_dir=uploads_dir,
        firebase_project_id="batchnotes-test",
        gemini_api_key="",
        open_ai_api_key="",
        cors_origins=("http://localhost:3000",),
        firebase_web_api_key="test-web-api-key",
        super_admin_uids=("uid_admin_1",),
        admin_reauth_max_age_seconds=1800,
    )
    if not overrides:
        return base
    return Settings(**{**base.__dict__, **overrides})


def _sample_pdf(label: str) -> bytes:
    return (
        f"%PDF-1.4\n1 0 obj <<>> endobj\n% Sample engineering notes: {label} calculus matrices Ohm law.\n%%EOF\n"
    ).encode("utf-8")


def _register_and_upload(
    client: TestClient,
    token: str,
    *,
    full_name: str,
    student_id: str,
    section: str,
    topic: str,
) -> dict:
    headers = {"Authorization": f"Bearer {token}"}
    prof = client.put(
        "/api/v1/auth/me",
        headers=headers,
        json={"fullName": full_name, "studentId": student_id, "section": section, "ageConfirmed": True},
    )
    assert prof.status_code == 200, prof.text

    upload = client.post(
        "/api/v1/notes",
        headers=headers,
        data={
            "subjectId": "maths",
            "moduleNumber": "1",
            "topic": topic,
            "section": section,
            "description": f"Notes for {topic}",
            "sourceText": "Calculus derivative proof and worked examples with full steps for CSE students.",
        },
        files={"file": (f"{student_id.lower()}-notes.pdf", _sample_pdf(topic), "application/pdf")},
    )
    assert upload.status_code == 201, upload.text
    note = upload.json()["note"]

    analyzed = client.post(
        "/api/v1/ai/analyze",
        headers=headers,
        json={"noteId": note["id"]},
    )
    assert analyzed.status_code == 200, analyzed.text
    return analyzed.json()["note"]


def test_delete_account_unauthenticated_returns_401(tmp_path: Path) -> None:
    _priv, pub, _pem = _generate_rsa_pair()
    cfg = _make_settings(tmp_path)
    verifier = FirebaseVerifier(cfg.firebase_project_id, fixed_keys={"test-kid": pub})
    deleted_uids: list[str] = []

    async def fake_deleter(_cfg, uid: str, _tok: str) -> None:
        deleted_uids.append(uid)

    app = app_main.create_app(cfg, verifier=verifier, firebase_deleter=fake_deleter)
    client = TestClient(app)

    resp = client.delete("/api/v1/account")
    assert resp.status_code == 401
    assert resp.json()["ok"] is False
    assert deleted_uids == []


def test_delete_account_rejects_stale_and_missing_auth_time(tmp_path: Path) -> None:
    priv, pub, _pem = _generate_rsa_pair()
    cfg = _make_settings(tmp_path)
    verifier = FirebaseVerifier(cfg.firebase_project_id, fixed_keys={"test-kid": pub})
    deleted_uids: list[str] = []

    async def fake_deleter(_cfg, uid: str, _tok: str) -> None:
        deleted_uids.append(uid)

    app = app_main.create_app(cfg, verifier=verifier, firebase_deleter=fake_deleter)
    client = TestClient(app)

    now = int(datetime.now(timezone.utc).timestamp())
    fresh_tok = _mint_id_token(
        priv,
        project_id=cfg.firebase_project_id,
        uid="uid_alice",
        email="alice@tint.edu.in",
        name="Alice Sen",
        auth_time=now,
    )
    note = _register_and_upload(
        client,
        fresh_tok,
        full_name="Alice Sen",
        student_id="24CSE001",
        section="CSE 1",
        topic="Rolle Theorem Notes",
    )

    stale_tok = _mint_id_token(
        priv,
        project_id=cfg.firebase_project_id,
        uid="uid_alice",
        email="alice@tint.edu.in",
        name="Alice Sen",
        auth_time=now - 360,
    )
    stale_resp = client.delete("/api/v1/account", headers={"Authorization": f"Bearer {stale_tok}"})
    assert stale_resp.status_code == 403
    assert "re-authenticate" in stale_resp.json()["error"].lower()

    no_auth_time_tok = _mint_id_token(
        priv,
        project_id=cfg.firebase_project_id,
        uid="uid_alice",
        email="alice@tint.edu.in",
        name="Alice Sen",
        auth_time=None,
    )
    missing_resp = client.delete("/api/v1/account", headers={"Authorization": f"Bearer {no_auth_time_tok}"})
    assert missing_resp.status_code == 401
    assert deleted_uids == []

    # Account and notes must remain completely intact.
    check = client.get(f"/api/v1/notes/{note['id']}", headers={"Authorization": f"Bearer {fresh_tok}"})
    assert check.status_code == 200


def test_delete_account_success_isolates_other_users_and_is_idempotent(tmp_path: Path, caplog) -> None:
    priv, pub, _pem = _generate_rsa_pair()
    cfg = _make_settings(tmp_path)
    verifier = FirebaseVerifier(cfg.firebase_project_id, fixed_keys={"test-kid": pub})
    deleted_calls: list[tuple[str, str]] = []

    async def fake_deleter(_cfg, uid: str, raw_token: str) -> None:
        deleted_calls.append((uid, raw_token))

    app = app_main.create_app(cfg, verifier=verifier, firebase_deleter=fake_deleter)
    client = TestClient(app)

    now = int(datetime.now(timezone.utc).timestamp())
    alice_tok = _mint_id_token(
        priv,
        project_id=cfg.firebase_project_id,
        uid="uid_alice_secret",
        email="alice.sen@tint.edu.in",
        name="Alice Sen",
        auth_time=now,
    )
    bob_tok = _mint_id_token(
        priv,
        project_id=cfg.firebase_project_id,
        uid="uid_bob",
        email="bob.roy@tint.edu.in",
        name="Bob Roy",
        auth_time=now,
    )

    alice_note_1 = _register_and_upload(
        client, alice_tok, full_name="Alice Sen", student_id="24CSE101", section="CSE 1", topic="Taylor Series"
    )
    alice_note_2 = _register_and_upload(
        client, alice_tok, full_name="Alice Sen", student_id="24CSE101", section="CSE 1", topic="Mean Value Theorem"
    )
    bob_note = _register_and_upload(
        client, bob_tok, full_name="Bob Roy", student_id="24CSE202", section="CSE 2", topic="Matrix Rank Notes"
    )

    db: Database = app.state.database
    with db.connect() as conn:
        alice_paths = [
            r["storage_rel_path"]
            for r in conn.execute("SELECT storage_rel_path FROM notes WHERE contributor_id = ?", ("uid_alice_secret",)).fetchall()
        ]
        bob_paths = [
            r["storage_rel_path"]
            for r in conn.execute("SELECT storage_rel_path FROM notes WHERE contributor_id = ?", ("uid_bob",)).fetchall()
        ]
    assert len(alice_paths) == 2
    assert len(bob_paths) == 1
    for p in [*alice_paths, *bob_paths]:
        assert resolve_pdf(cfg.uploads_dir, p) is not None

    caplog.set_level(logging.INFO, logger="batchnotes.privacy")

    # Also pass a spoofed userId query param to verify the endpoint ignores client-supplied IDs.
    del_resp = client.delete(
        "/api/v1/account?userId=uid_bob",
        headers={"Authorization": f"Bearer {alice_tok}"},
    )
    assert del_resp.status_code == 200, del_resp.text
    body = del_resp.json()
    assert body["ok"] is True
    assert body["deleted"] is True
    assert body["deletedNotesCount"] == 2
    assert body["deletedFilesCount"] == 2
    assert deleted_calls == [("uid_alice_secret", alice_tok)]

    with db.connect() as conn:
        assert conn.execute("SELECT * FROM students WHERE id = ?", ("uid_alice_secret",)).fetchone() is None
        assert conn.execute("SELECT * FROM notes WHERE contributor_id = ?", ("uid_alice_secret",)).fetchall() == []
        bob_student = conn.execute("SELECT * FROM students WHERE id = ?", ("uid_bob",)).fetchone()
        bob_notes_rows = conn.execute("SELECT * FROM notes WHERE contributor_id = ?", ("uid_bob",)).fetchall()

    assert bob_student is not None
    assert len(bob_notes_rows) == 1
    assert bob_notes_rows[0]["id"] == bob_note["id"]
    assert bob_notes_rows[0]["ai_review_json"] is not None

    for p in alice_paths:
        assert resolve_pdf(cfg.uploads_dir, p) is None
    assert resolve_pdf(cfg.uploads_dir, bob_paths[0]) is not None

    # Repeat call must remain clean and idempotent (no 500, Bob still untouched).
    repeat_resp = client.delete("/api/v1/account", headers={"Authorization": f"Bearer {alice_tok}"})
    assert repeat_resp.status_code == 200
    assert repeat_resp.json()["deleted"] is True
    assert repeat_resp.json()["deletedNotesCount"] == 0

    bob_check = client.get(f"/api/v1/notes/{bob_note['id']}", headers={"Authorization": f"Bearer {bob_tok}"})
    assert bob_check.status_code == 200

    # Ensure privacy audit log contains zero PII or raw identifiers.
    combined_logs = "\n".join(rec.getMessage() for rec in caplog.records if rec.name == "batchnotes.privacy")
    assert "account_deletion" in combined_logs
    for sensitive in ("alice.sen@tint.edu.in", "Alice Sen", "24CSE101", "uid_alice_secret", alice_note_1["id"], alice_note_2["id"]):
        assert sensitive not in combined_logs


def test_delete_account_storage_failure_blocks_completion_and_retries_cleanly(
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    priv, pub, _pem = _generate_rsa_pair()
    cfg = _make_settings(tmp_path)
    verifier = FirebaseVerifier(cfg.firebase_project_id, fixed_keys={"test-kid": pub})
    deleted_uids: list[str] = []

    async def fake_deleter(_cfg, uid: str, _tok: str) -> None:
        deleted_uids.append(uid)

    app = app_main.create_app(cfg, verifier=verifier, firebase_deleter=fake_deleter)
    client = TestClient(app)

    now = int(datetime.now(timezone.utc).timestamp())
    tok = _mint_id_token(
        priv,
        project_id=cfg.firebase_project_id,
        uid="uid_retry",
        email="retry.student@tint.edu.in",
        name="Retry Student",
        auth_time=now,
    )
    _register_and_upload(
        client, tok, full_name="Retry Student", student_id="24CSE303", section="CSE 3", topic="Gauss Divergence"
    )

    real_delete = app_main.delete_note_pdf
    fail_once = {"flag": True}

    def flaky_delete(settings_arg, rel_path: str) -> None:
        if fail_once["flag"]:
            raise OSError("Simulated S3 outage")
        real_delete(settings_arg, rel_path)

    monkeypatch.setattr(app_main, "delete_note_pdf", flaky_delete)

    fail_resp = client.delete("/api/v1/account", headers={"Authorization": f"Bearer {tok}"})
    assert fail_resp.status_code == 502
    assert fail_resp.json()["ok"] is False
    assert deleted_uids == []

    db: Database = app.state.database
    with db.connect() as conn:
        # Profile must still exist, and a retryable cleanup job must be persisted.
        assert conn.execute("SELECT * FROM students WHERE id = ?", ("uid_retry",)).fetchone() is not None
        jobs = conn.execute("SELECT * FROM storage_cleanup_jobs WHERE user_id = ?", ("uid_retry",)).fetchall()
        assert len(jobs) == 1
        rel_path = jobs[0]["storage_rel_path"]
        assert resolve_pdf(cfg.uploads_dir, rel_path) is not None

    # Storage recovers; retrying account deletion completes cleanup, deletes profile, and removes Firebase user.
    fail_once["flag"] = False
    ok_resp = client.delete("/api/v1/account", headers={"Authorization": f"Bearer {tok}"})
    assert ok_resp.status_code == 200
    assert ok_resp.json()["deleted"] is True
    assert ok_resp.json()["deletedFilesCount"] == 1
    assert deleted_uids == ["uid_retry"]

    with db.connect() as conn:
        assert conn.execute("SELECT * FROM students WHERE id = ?", ("uid_retry",)).fetchone() is None
        assert conn.execute("SELECT * FROM storage_cleanup_jobs WHERE user_id = ?", ("uid_retry",)).fetchall() == []
    assert resolve_pdf(cfg.uploads_dir, rel_path) is None


def test_delete_account_rate_limited(tmp_path: Path) -> None:
    priv, pub, _pem = _generate_rsa_pair()
    cfg = _make_settings(tmp_path, account_delete_rate_limit=2, account_delete_rate_window_seconds=60)
    verifier = FirebaseVerifier(cfg.firebase_project_id, fixed_keys={"test-kid": pub})

    async def fake_deleter(_cfg, _uid: str, _tok: str) -> None:
        return None

    app = app_main.create_app(cfg, verifier=verifier, firebase_deleter=fake_deleter)
    client = TestClient(app)

    now = int(datetime.now(timezone.utc).timestamp())
    tok = _mint_id_token(
        priv,
        project_id=cfg.firebase_project_id,
        uid="uid_ratelimit",
        email="rate@tint.edu.in",
        name="Rate Student",
        auth_time=now,
    )

    assert client.delete("/api/v1/account", headers={"Authorization": f"Bearer {tok}"}).status_code == 200
    assert client.delete("/api/v1/account", headers={"Authorization": f"Bearer {tok}"}).status_code == 200
    third = client.delete("/api/v1/account", headers={"Authorization": f"Bearer {tok}"})
    assert third.status_code == 429


def test_delete_account_returns_503_without_firebase_delete_config(tmp_path: Path) -> None:
    priv, pub, _pem = _generate_rsa_pair()
    cfg = _make_settings(tmp_path, firebase_web_api_key="", firebase_service_account_json="")
    verifier = FirebaseVerifier(cfg.firebase_project_id, fixed_keys={"test-kid": pub})
    app = app_main.create_app(cfg, verifier=verifier)
    client = TestClient(app)

    now = int(datetime.now(timezone.utc).timestamp())
    tok = _mint_id_token(
        priv,
        project_id=cfg.firebase_project_id,
        uid="uid_noconfig",
        email="noconfig@tint.edu.in",
        name="Noconfig Student",
        auth_time=now,
    )
    note = _register_and_upload(
        client, tok, full_name="Noconfig Student", student_id="24CSE404", section="CSE 4", topic="OpAmp Inverting"
    )

    resp = client.delete("/api/v1/account", headers={"Authorization": f"Bearer {tok}"})
    assert resp.status_code == 503
    # Fail before wiping user data when deletion cannot complete server-side.
    assert client.get(f"/api/v1/notes/{note['id']}", headers={"Authorization": f"Bearer {tok}"}).status_code == 200


def test_delete_firebase_user_rest_web_api_key_and_service_account(tmp_path: Path) -> None:
    # 1. Missing configuration raises FirebaseDeletionConfigError
    empty_cfg = _make_settings(tmp_path, firebase_web_api_key="", firebase_service_account_json="")
    with pytest.raises(FirebaseDeletionConfigError):
        asyncio.run(delete_firebase_user(empty_cfg, "uid-1", "raw-tok"))

    # 2. Web API key mode: success, idempotent USER_NOT_FOUND, and stale 403
    seen_calls: list[dict] = []

    def web_handler(request: httpx.Request) -> httpx.Response:
        body = json.loads(request.content.decode("utf-8"))
        seen_calls.append({"url": str(request.url), "body": body})
        tok = body["idToken"]
        if tok == "ok-token":
            return httpx.Response(200, json={"kind": "identitytoolkit#DeleteAccountResponse"})
        if tok == "already-gone":
            return httpx.Response(400, json={"error": {"message": "USER_NOT_FOUND"}})
        return httpx.Response(400, json={"error": {"message": "CREDENTIAL_TOO_OLD_LOGIN_AGAIN"}})

    web_cfg = _make_settings(tmp_path, firebase_web_api_key="web-key-123")
    transport = httpx.MockTransport(web_handler)
    asyncio.run(delete_firebase_user(web_cfg, "uid-1", "ok-token", transport=transport))
    asyncio.run(delete_firebase_user(web_cfg, "uid-1", "already-gone", transport=transport))
    with pytest.raises(FirebaseDeletionError) as exc_info:
        asyncio.run(delete_firebase_user(web_cfg, "uid-1", "stale", transport=transport))
    assert exc_info.value.status_code == 403
    assert seen_calls[0]["url"] == "https://identitytoolkit.googleapis.com/v1/accounts:delete?key=web-key-123"

    # 3. Service account JSON mode: OAuth2 exchange + Admin delete + USER_NOT_FOUND idempotency
    _priv, _pub, pem = _generate_rsa_pair()
    sa_json = json.dumps(
        {
            "type": "service_account",
            "project_id": "batchnotes-test",
            "client_email": "firebase-adminsdk@batchnotes-test.iam.gserviceaccount.com",
            "private_key": pem,
            "token_uri": "https://oauth2.googleapis.com/token",
        }
    )
    sa_requests: list[str] = []

    def sa_handler(request: httpx.Request) -> httpx.Response:
        sa_requests.append(str(request.url))
        if str(request.url) == "https://oauth2.googleapis.com/token":
            return httpx.Response(200, json={"access_token": "oauth-access-xyz", "token_type": "Bearer"})
        body = json.loads(request.content.decode("utf-8"))
        assert request.headers["Authorization"] == "Bearer oauth-access-xyz"
        if body["localId"] == "uid-gone":
            return httpx.Response(400, json={"error": {"message": "USER_NOT_FOUND"}})
        assert body["localId"] == "uid-live"
        return httpx.Response(200, json={})

    sa_cfg = _make_settings(tmp_path, firebase_web_api_key="", firebase_service_account_json=sa_json)
    sa_transport = httpx.MockTransport(sa_handler)
    asyncio.run(delete_firebase_user(sa_cfg, "uid-live", "", transport=sa_transport))
    asyncio.run(delete_firebase_user(sa_cfg, "uid-gone", "", transport=sa_transport))
    assert "https://identitytoolkit.googleapis.com/v1/projects/batchnotes-test/accounts:delete" in sa_requests


def test_delete_account_faculty_anonymizes_module_documents_and_stays_gone(tmp_path: Path) -> None:
    priv, pub, _pem = _generate_rsa_pair()
    cfg = _make_settings(tmp_path)
    verifier = FirebaseVerifier(cfg.firebase_project_id, fixed_keys={"test-kid": pub})
    deleted_uids: list[str] = []

    async def fake_deleter(_cfg, uid: str, _tok: str) -> None:
        deleted_uids.append(uid)

    app = app_main.create_app(cfg, verifier=verifier, firebase_deleter=fake_deleter)
    client = TestClient(app)

    now = int(datetime.now(timezone.utc).timestamp())
    student_tok = _mint_id_token(
        priv,
        project_id=cfg.firebase_project_id,
        uid="uid_student_1",
        email="student1@tint.edu.in",
        name="Student One",
        auth_time=now,
    )
    _register_and_upload(
        client, student_tok, full_name="Student One", student_id="24CSE505", section="CSE 5", topic="Fourier Series"
    )

    admin_tok = _mint_id_token(
        priv,
        project_id=cfg.firebase_project_id,
        uid="uid_admin_1",
        email="admin@tint.edu.in",
        name="Super Admin",
        auth_time=now,
    )
    faculty_tok = _mint_id_token(
        priv,
        project_id=cfg.firebase_project_id,
        uid="uid_faculty_1",
        email="prof.das@tict.edu.in",
        name="Prof Das",
        auth_time=now,
    )
    consent = client.post(
        "/api/v1/auth/age-consent",
        headers={"Authorization": f"Bearer {faculty_tok}"},
        json={"ageConfirmed": True},
    )
    assert consent.status_code == 200, consent.text

    # Grant faculty role to Prof Das cleanly via super_admin role API.
    grant = client.post(
        "/api/v1/admin/roles/grant",
        headers={"Authorization": f"Bearer {admin_tok}"},
        json={
            "userId": "uid_faculty_1",
            "role": "faculty",
            "scopeType": "subject",
            "scopeValue": "maths",
            "reason": "Assign Maths I faculty",
        },
    )
    assert grant.status_code == 200, grant.text

    synth = client.post(
        "/api/v1/ai/synthesize",
        headers={"Authorization": f"Bearer {faculty_tok}"},
        json={"subjectId": "maths", "moduleNumber": 1},
    )
    assert synth.status_code == 200, synth.text
    doc_id = synth.json()["document"]["id"]

    pub_res = client.patch(
        f"/api/v1/module-documents/{doc_id}",
        headers={"Authorization": f"Bearer {faculty_tok}"},
        json={"status": "published"},
    )
    assert pub_res.status_code == 200

    del_resp = client.delete("/api/v1/account", headers={"Authorization": f"Bearer {faculty_tok}"})
    assert del_resp.status_code == 200
    assert del_resp.json()["deleted"] is True

    # Repeat call must not recreate the faculty row via auto-provisioning.
    repeat_resp = client.delete("/api/v1/account", headers={"Authorization": f"Bearer {faculty_tok}"})
    assert repeat_resp.status_code == 200

    db: Database = app.state.database
    with db.connect() as conn:
        assert conn.execute("SELECT * FROM students WHERE id = ?", ("uid_faculty_1",)).fetchone() is None
        assert conn.execute("SELECT * FROM user_roles WHERE user_id = ?", ("uid_faculty_1",)).fetchall() == []
        doc_row = conn.execute("SELECT generated_by, reviewed_by, status FROM module_documents WHERE id = ?", (doc_id,)).fetchone()
    assert doc_row is not None
    assert doc_row["generated_by"] == ""
    assert doc_row["reviewed_by"] == ""
    assert doc_row["status"] == "published"
    assert deleted_uids == ["uid_faculty_1", "uid_faculty_1"]

