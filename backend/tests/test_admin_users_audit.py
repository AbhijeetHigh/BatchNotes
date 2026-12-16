from __future__ import annotations

import asyncio
from datetime import datetime, timezone
import json
from pathlib import Path

from cryptography.hazmat.primitives import serialization
from cryptography.hazmat.primitives.asymmetric import rsa
from fastapi.testclient import TestClient
import httpx
import jwt

from app import main as app_main
from app.auth import FirebaseVerifier, set_firebase_user_disabled
from app.config import Settings
from app.db import Database


def _generate_rsa_pair():
    private_key = rsa.generate_private_key(public_exponent=65537, key_size=2048)
    return private_key, private_key.public_key()


def _private_key_pem(private_key) -> str:
    return private_key.private_bytes(
        encoding=serialization.Encoding.PEM,
        format=serialization.PrivateFormat.PKCS8,
        encryption_algorithm=serialization.NoEncryption(),
    ).decode("utf-8")


def _mint_id_token(
    private_key,
    *,
    project_id: str,
    uid: str,
    email: str,
    name: str,
    auth_time: int | None = None,
) -> str:
    now = int(datetime.now(timezone.utc).timestamp())
    payload = {
        "iss": f"https://securetoken.google.com/{project_id}",
        "aud": project_id,
        "sub": uid,
        "iat": now,
        "exp": now + 3600,
        "auth_time": now if auth_time is None else auth_time,
        "email": email,
        "email_verified": True,
        "name": name,
        "firebase": {"sign_in_provider": "google.com"},
    }
    return jwt.encode(payload, private_key, algorithm="RS256", headers={"kid": "test-kid"})


def _make_settings(tmp_path: Path, **overrides) -> Settings:
    base = Settings(
        port=8000,
        data_dir=tmp_path / "data",
        uploads_dir=tmp_path / "uploads",
        firebase_project_id="batchnotes-test",
        gemini_api_key="",
        open_ai_api_key="",
        cors_origins=("http://localhost:3000",),
        firebase_web_api_key="test-web-api-key",
        policy_version="2026-12-15",
        super_admin_uids=("uid_admin_1",),
        admin_reauth_max_age_seconds=1800,
    )
    if not overrides:
        return base
    return Settings(**{**base.__dict__, **overrides})


def _sample_pdf(label: str) -> bytes:
    return f"%PDF-1.4\n1 0 obj <<>> endobj\n% Sample: {label}\n%%EOF\n".encode("utf-8")


def _onboard_student(client: TestClient, token: str, full_name: str, student_id: str, section: str) -> None:
    res = client.put(
        "/api/v1/auth/me",
        headers={"Authorization": f"Bearer {token}"},
        json={
            "fullName": full_name,
            "studentId": student_id,
            "section": section,
            "ageConfirmed": True,
        },
    )
    assert res.status_code == 200, res.text


def _upload_note(client: TestClient, token: str, topic: str, section: str = "CSE 1") -> dict:
    res = client.post(
        "/api/v1/notes",
        headers={"Authorization": f"Bearer {token}"},
        data={
            "subjectId": "maths",
            "moduleNumber": "1",
            "topic": topic,
            "section": section,
        },
        files={"file": ("note.pdf", _sample_pdf(topic), "application/pdf")},
    )
    assert res.status_code == 201, res.text
    return res.json()["note"]


def test_admin_users_list_detail_audit_suspend_and_delete(tmp_path: Path, monkeypatch) -> None:
    priv, pub = _generate_rsa_pair()
    cfg = _make_settings(tmp_path)
    verifier = FirebaseVerifier(cfg.firebase_project_id, fixed_keys={"test-kid": pub})

    deleted_firebase_calls: list[tuple[str, str]] = []
    disable_calls: list[tuple[str, bool]] = []

    async def fake_deleter(_cfg, uid: str, raw_tok: str) -> None:
        deleted_firebase_calls.append((uid, raw_tok))

    async def fake_disabler(_cfg, uid: str, disabled: bool) -> None:
        disable_calls.append((uid, disabled))

    app = app_main.create_app(
        cfg,
        verifier=verifier,
        firebase_deleter=fake_deleter,
        firebase_disabler=fake_disabler,
    )
    client = TestClient(app)

    now = int(datetime.now(timezone.utc).timestamp())
    admin_tok = _mint_id_token(
        priv, project_id=cfg.firebase_project_id, uid="uid_admin_1", email="admin@tint.edu.in", name="Admin", auth_time=now
    )
    stale_admin_tok = _mint_id_token(
        priv,
        project_id=cfg.firebase_project_id,
        uid="uid_admin_1",
        email="admin@tint.edu.in",
        name="Admin",
        auth_time=now - 1900,
    )
    alice_tok = _mint_id_token(
        priv, project_id=cfg.firebase_project_id, uid="uid_alice", email="alice@tint.edu.in", name="Alice Roy"
    )
    bob_tok = _mint_id_token(
        priv, project_id=cfg.firebase_project_id, uid="uid_bob", email="bob@tint.edu.in", name="Bob Sen"
    )

    assert (
        client.post(
            "/api/v1/auth/age-consent",
            headers={"Authorization": f"Bearer {admin_tok}"},
            json={"ageConfirmed": True},
        ).status_code
        == 200
    )
    _onboard_student(client, alice_tok, "Alice Roy", "24100101", "CSE 1")
    _onboard_student(client, bob_tok, "Bob Sen", "24100202", "CSE 2")

    alice_note = _upload_note(client, alice_tok, "Alice Limits", section="CSE 1")
    bob_note = _upload_note(client, bob_tok, "Bob Matrices", section="CSE 2")

    # Normal users blocked on all Phase 4 admin routes
    for method, path in [
        ("GET", "/api/v1/admin/users"),
        ("GET", "/api/v1/admin/users/uid_alice"),
        ("POST", "/api/v1/admin/users/uid_alice/suspend"),
        ("DELETE", "/api/v1/admin/users/uid_alice?confirm=PERMANENT_DELETE"),
        ("GET", "/api/v1/admin/audit"),
    ]:
        assert client.request(method, path, headers={"Authorization": f"Bearer {alice_tok}"}).status_code == 403

    # Paginated list omits email and returns notesCount
    list_res = client.get(
        "/api/v1/admin/users?page=1&limit=2",
        headers={"Authorization": f"Bearer {admin_tok}"},
    )
    assert list_res.status_code == 200
    list_body = list_res.json()
    assert list_body["total"] == 3
    assert list_body["totalPages"] == 2
    assert len(list_body["items"]) == 2
    for row in list_body["items"]:
        assert "email" not in row

    search_res = client.get(
        "/api/v1/admin/users?q=alice@tint",
        headers={"Authorization": f"Bearer {admin_tok}"},
    )
    assert search_res.status_code == 200
    assert len(search_res.json()["items"]) == 1
    assert search_res.json()["items"][0]["id"] == "uid_alice"
    assert search_res.json()["items"][0]["notesCount"] == 1
    assert "email" not in search_res.json()["items"][0]

    # User detail view returns email + notes without extractedPdfText, and logs user_detail_view in audit_log
    detail = client.get("/api/v1/admin/users/uid_alice", headers={"Authorization": f"Bearer {admin_tok}"})
    assert detail.status_code == 200
    assert detail.json()["user"]["email"] == "alice@tint.edu.in"
    assert len(detail.json()["notes"]) == 1
    assert "extractedPdfText" not in detail.json()["notes"][0]

    # Suspend requires fresh auth and rejects self-suspension
    assert (
        client.post(
            "/api/v1/admin/users/uid_admin_1/suspend",
            headers={"Authorization": f"Bearer {admin_tok}"},
            json={"action": "suspend", "reason": "self test"},
        ).status_code
        == 403
    )
    assert (
        client.post(
            "/api/v1/admin/users/uid_alice/suspend",
            headers={"Authorization": f"Bearer {stale_admin_tok}"},
            json={"action": "suspend", "reason": "Spam uploads"},
        ).status_code
        == 403
    )

    susp = client.post(
        "/api/v1/admin/users/uid_alice/suspend",
        headers={"Authorization": f"Bearer {admin_tok}"},
        json={"action": "suspend", "reason": "Repeated spam uploads"},
    )
    assert susp.status_code == 200
    assert susp.json()["user"]["suspended"] is True
    assert disable_calls[-1] == ("uid_alice", True)

    # All authenticated endpoints blocked while suspended
    assert client.get("/api/v1/auth/me", headers={"Authorization": f"Bearer {alice_tok}"}).status_code == 403
    assert client.get("/api/v1/notes", headers={"Authorization": f"Bearer {alice_tok}"}).status_code == 403
    assert client.get("/api/v1/notes/stats", headers={"Authorization": f"Bearer {alice_tok}"}).status_code == 403
    assert client.get("/api/v1/admin/me", headers={"Authorization": f"Bearer {alice_tok}"}).status_code == 403

    # Status filter finds suspended user
    susp_list = client.get("/api/v1/admin/users?status=suspended", headers={"Authorization": f"Bearer {admin_tok}"})
    assert [u["id"] for u in susp_list.json()["items"]] == ["uid_alice"]

    # Unsuspend restores Firebase user and endpoint access
    unsusp = client.post(
        "/api/v1/admin/users/uid_alice/suspend",
        headers={"Authorization": f"Bearer {admin_tok}"},
        json={"action": "unsuspend", "reason": "Appeal accepted"},
    )
    assert unsusp.status_code == 200
    assert unsusp.json()["user"]["suspended"] is False
    assert disable_calls[-1] == ("uid_alice", False)
    assert client.get("/api/v1/auth/me", headers={"Authorization": f"Bearer {alice_tok}"}).status_code == 200

    # Delete user via shared deletion pipeline requires confirm + fresh auth + cannot delete self
    assert (
        client.delete(
            "/api/v1/admin/users/uid_alice",
            headers={"Authorization": f"Bearer {admin_tok}"},
        ).status_code
        == 400
    )
    assert (
        client.delete(
            "/api/v1/admin/users/uid_admin_1?confirm=PERMANENT_DELETE&reason=Self+delete+test",
            headers={"Authorization": f"Bearer {admin_tok}"},
        ).status_code
        == 403
    )
    assert (
        client.delete(
            "/api/v1/admin/users/uid_alice?confirm=PERMANENT_DELETE&reason=Stale+test",
            headers={"Authorization": f"Bearer {stale_admin_tok}"},
        ).status_code
        == 403
    )

    # Storage failure stops before deleting Firebase user or student row so admin can retry
    def fail_delete(_cfg, _rel_path: str) -> None:
        raise RuntimeError("S3 unavailable")

    monkeypatch.setattr(app_main, "delete_note_pdf", fail_delete)
    assert (
        client.delete(
            "/api/v1/admin/users/uid_alice?confirm=PERMANENT_DELETE&reason=Storage+fail+test",
            headers={"Authorization": f"Bearer {admin_tok}"},
        ).status_code
        == 502
    )
    assert deleted_firebase_calls == []

    # Retry succeeds and deletes Firebase user (with empty raw token -> admin path) + leaves Bob untouched
    monkeypatch.undo()
    del_ok = client.delete(
        "/api/v1/admin/users/uid_alice?confirm=PERMANENT_DELETE&reason=Policy+violation",
        headers={"Authorization": f"Bearer {admin_tok}"},
    )
    assert del_ok.status_code == 200
    assert deleted_firebase_calls == [("uid_alice", "")]

    # Bob's profile & note remain completely untouched
    assert client.get("/api/v1/admin/users/uid_bob", headers={"Authorization": f"Bearer {admin_tok}"}).status_code == 200
    assert (
        client.get("/api/v1/notes", headers={"Authorization": f"Bearer {bob_tok}"}).json()["notes"][0]["id"]
        == bob_note["id"]
    )

    # Audit log contains paginated entries and NO raw deleted UID ('uid_alice') or email PII
    audit_res = client.get("/api/v1/admin/audit?page=1&limit=20", headers={"Authorization": f"Bearer {admin_tok}"})
    assert audit_res.status_code == 200
    audit_items = audit_res.json()["items"]
    actions = [a["action"] for a in audit_items]
    assert "user_detail_view" in actions
    assert "user_suspend" in actions
    assert "user_unsuspend" in actions
    assert "user_deleted_by_admin" in actions

    serialized = json.dumps(audit_items)
    assert "uid_alice" not in serialized
    assert "alice@tint.edu.in" not in serialized
    assert "bob@tint.edu.in" not in serialized

    anon_ref = Database.anonymize_user_reference("uid_alice")
    assert all(
        item["targetId"] == anon_ref
        for item in audit_items
        if item["targetType"] == "user" and item["targetId"] != "uid_bob"
    )

    # Filter audit log by action
    filtered = client.get(
        "/api/v1/admin/audit?action=user_deleted_by_admin",
        headers={"Authorization": f"Bearer {admin_tok}"},
    )
    assert filtered.status_code == 200
    assert len(filtered.json()["items"]) == 1
    assert filtered.json()["items"][0]["targetId"] == anon_ref

    # Missing config without injected hooks -> fail closed with 503
    app_no_sa = app_main.create_app(cfg, verifier=verifier)
    c_no_sa = TestClient(app_no_sa)
    assert (
        c_no_sa.post(
            "/api/v1/admin/users/uid_bob/suspend",
            headers={"Authorization": f"Bearer {admin_tok}"},
            json={"action": "suspend", "reason": "No service account configured"},
        ).status_code
        == 503
    )
    assert (
        c_no_sa.delete(
            "/api/v1/admin/users/uid_bob?confirm=PERMANENT_DELETE&reason=No+service+account",
            headers={"Authorization": f"Bearer {admin_tok}"},
        ).status_code
        == 503
    )


def test_set_firebase_user_disabled_identity_toolkit_rest(tmp_path: Path) -> None:
    sa_priv, _ = _generate_rsa_pair()
    sa_json = json.dumps(
        {
            "project_id": "batchnotes-test",
            "client_email": "firebase-admin@batchnotes-test.iam.gserviceaccount.com",
            "private_key": _private_key_pem(sa_priv),
            "token_uri": "https://oauth2.googleapis.com/token",
        }
    )
    cfg = _make_settings(tmp_path, firebase_service_account_json=sa_json)

    recorded: list[tuple[str, dict]] = []

    def handler(request: httpx.Request) -> httpx.Response:
        if str(request.url) == "https://oauth2.googleapis.com/token":
            return httpx.Response(200, json={"access_token": "sa-token-xyz"})
        if str(request.url) == "https://identitytoolkit.googleapis.com/v1/projects/batchnotes-test/accounts:update":
            assert request.headers.get("Authorization") == "Bearer sa-token-xyz"
            payload = json.loads(request.content.decode("utf-8"))
            recorded.append(("update", payload))
            return httpx.Response(200, json={"localId": payload["localId"]})
        raise AssertionError(f"Unexpected URL: {request.url}")

    transport = httpx.MockTransport(handler)
    asyncio.run(set_firebase_user_disabled(cfg, "uid_target", True, transport=transport))
    asyncio.run(set_firebase_user_disabled(cfg, "uid_target", False, transport=transport))
    assert recorded == [
        ("update", {"localId": "uid_target", "disableUser": True}),
        ("update", {"localId": "uid_target", "disableUser": False}),
    ]
