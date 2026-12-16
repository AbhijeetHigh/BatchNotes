from __future__ import annotations

from datetime import datetime, timezone
from pathlib import Path

from cryptography.hazmat.primitives import serialization
from cryptography.hazmat.primitives.asymmetric import rsa
from fastapi.testclient import TestClient
import jwt

from app import main as app_main
from app.auth import FirebaseVerifier
from app.config import Settings


def _generate_rsa_pair():
    private_key = rsa.generate_private_key(public_exponent=65537, key_size=2048)
    public_pem = private_key.public_key().public_bytes(
        encoding=serialization.Encoding.PEM,
        format=serialization.PublicFormat.SubjectPublicKeyInfo,
    )
    return private_key, public_pem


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
        "email": email,
        "email_verified": True,
        "name": name,
        "iat": now,
        "exp": now + 3600,
        "auth_time": auth_time if auth_time is not None else now,
        "firebase": {"sign_in_provider": "google.com"},
    }
    return jwt.encode(payload, private_key, algorithm="RS256", headers={"kid": "test-kid"})


def _make_settings(tmp_path: Path, **overrides) -> Settings:
    defaults = dict(
        port=8000,
        gemini_api_key="",
        open_ai_api_key="",
        cors_origins=("http://localhost:3000",),
        data_dir=tmp_path / "data",
        uploads_dir=tmp_path / "uploads",
        firebase_project_id="batchnotes-test",
        firebase_web_api_key="test-web-api-key",
        super_admin_uids=("uid_super",),
        super_admin_emails=("super@tint.edu.in",),
    )
    defaults.update(overrides)
    return Settings(**defaults)


def test_student_id_is_nullable_unique_int_and_locked_after_onboarding(tmp_path: Path) -> None:
    priv, pub = _generate_rsa_pair()
    cfg = _make_settings(tmp_path)
    verifier = FirebaseVerifier(cfg.firebase_project_id, fixed_keys={"test-kid": pub})
    app = app_main.create_app(cfg, verifier=verifier)
    client = TestClient(app)

    alice_tok = _mint_id_token(
        priv, project_id=cfg.firebase_project_id, uid="uid_alice", email="alice@tint.edu.in", name="Alice Sen"
    )
    bob_tok = _mint_id_token(
        priv, project_id=cfg.firebase_project_id, uid="uid_bob", email="bob@tint.edu.in", name="Bob Roy"
    )
    super_tok = _mint_id_token(
        priv, project_id=cfg.firebase_project_id, uid="uid_super", email="super@tint.edu.in", name="Super Admin"
    )

    # Consent before onboarding inserts NULL student_id (multiple un-onboarded users allowed).
    for tok in (alice_tok, bob_tok):
        res = client.post(
            "/api/v1/auth/age-consent",
            headers={"Authorization": f"Bearer {tok}"},
            json={"ageConfirmed": True},
        )
        assert res.status_code == 200
        assert res.json()["user"]["studentId"] == ""

    # Non-numeric studentId is rejected.
    bad_res = client.put(
        "/api/v1/auth/me",
        headers={"Authorization": f"Bearer {alice_tok}"},
        json={"fullName": "Alice Sen", "studentId": "24CSE001", "section": "CSE 1", "ageConfirmed": True},
    )
    assert bad_res.status_code == 400

    # Valid numeric studentId succeeds.
    ok_res = client.put(
        "/api/v1/auth/me",
        headers={"Authorization": f"Bearer {alice_tok}"},
        json={"fullName": "Alice Sen", "studentId": "241001001", "section": "CSE 1", "ageConfirmed": True},
    )
    assert ok_res.status_code == 200
    assert ok_res.json()["user"]["studentId"] == "241001001"

    # Duplicate studentId for Bob is rejected (409).
    dup_res = client.put(
        "/api/v1/auth/me",
        headers={"Authorization": f"Bearer {bob_tok}"},
        json={"fullName": "Bob Roy", "studentId": "241001001", "section": "CSE 2", "ageConfirmed": True},
    )
    assert dup_res.status_code == 409

    # Student cannot mutate studentId after onboarding (locked -> 403).
    locked_res = client.put(
        "/api/v1/auth/me",
        headers={"Authorization": f"Bearer {alice_tok}"},
        json={"fullName": "Alice Sen", "studentId": "241001999", "section": "CSE 1", "ageConfirmed": True},
    )
    assert locked_res.status_code == 403

    # Super admin can clear Alice's studentId to NULL, freeing 241001001 for Bob.
    clear_res = client.patch(
        "/api/v1/admin/users/uid_alice/student-id",
        headers={"Authorization": f"Bearer {super_tok}"},
        json={"studentId": None, "reason": "Incorrect ID entered during onboarding"},
    )
    assert clear_res.status_code == 200
    assert clear_res.json()["user"]["studentId"] == ""
    assert clear_res.json()["user"]["profileCompleted"] is False

    bob_ok = client.put(
        "/api/v1/auth/me",
        headers={"Authorization": f"Bearer {bob_tok}"},
        json={"fullName": "Bob Roy", "studentId": "241001001", "section": "CSE 2", "ageConfirmed": True},
    )
    assert bob_ok.status_code == 200
    assert bob_ok.json()["user"]["studentId"] == "241001001"


def test_firebase_failure_keeps_student_row_for_retry_then_deletes_cleanly(tmp_path: Path) -> None:
    priv, pub = _generate_rsa_pair()
    cfg = _make_settings(tmp_path)
    verifier = FirebaseVerifier(cfg.firebase_project_id, fixed_keys={"test-kid": pub})
    should_fail = {"value": True}

    async def flaky_deleter(_cfg, _uid: str, _tok: str) -> None:
        if should_fail["value"]:
            raise RuntimeError("Firebase down")

    app = app_main.create_app(cfg, verifier=verifier, firebase_deleter=flaky_deleter)
    client = TestClient(app)
    tok = _mint_id_token(
        priv, project_id=cfg.firebase_project_id, uid="uid_retry", email="retry@tint.edu.in", name="Retry User"
    )
    assert (
        client.put(
            "/api/v1/auth/me",
            headers={"Authorization": f"Bearer {tok}"},
            json={"fullName": "Retry User", "studentId": "24100999", "section": "CSE 1", "ageConfirmed": True},
        ).status_code
        == 200
    )

    fail_del = client.delete("/api/v1/account", headers={"Authorization": f"Bearer {tok}"})
    assert fail_del.status_code == 502

    # Student row still exists so retry succeeds cleanly.
    me_after_fail = client.get("/api/v1/auth/me", headers={"Authorization": f"Bearer {tok}"})
    assert me_after_fail.status_code == 200
    assert me_after_fail.json()["user"]["studentId"] == "24100999"

    should_fail["value"] = False
    ok_del = client.delete("/api/v1/account", headers={"Authorization": f"Bearer {tok}"})
    assert ok_del.status_code == 200
    assert ok_del.json()["deleted"] is True


def test_auth_rate_limiter_and_stats_cache(tmp_path: Path) -> None:
    priv, pub = _generate_rsa_pair()
    cfg = _make_settings(tmp_path, auth_rate_limit=3, auth_rate_window_seconds=60)
    verifier = FirebaseVerifier(cfg.firebase_project_id, fixed_keys={"test-kid": pub})
    app = app_main.create_app(cfg, verifier=verifier)
    client = TestClient(app)

    tok = _mint_id_token(
        priv, project_id=cfg.firebase_project_id, uid="uid_rate", email="rate@tint.edu.in", name="Rate User"
    )
    assert (
        client.post(
            "/api/v1/auth/age-consent",
            headers={"Authorization": f"Bearer {tok}"},
            json={"ageConfirmed": True},
        ).status_code
        == 200
    )

    # Stats endpoint caches on second call (non-/auth/ route).
    s1 = client.get("/api/v1/notes/stats", headers={"Authorization": f"Bearer {tok}"})
    assert s1.status_code == 200
    assert s1.json()["cached"] is False
    s2 = client.get("/api/v1/notes/stats", headers={"Authorization": f"Bearer {tok}"})
    assert s2.status_code == 200
    assert s2.json()["cached"] is True

    # Auth endpoint hits 429 after exceeding auth_rate_limit=3.
    assert client.get("/api/v1/auth/me", headers={"Authorization": f"Bearer {tok}"}).status_code == 200
    assert client.get("/api/v1/auth/me", headers={"Authorization": f"Bearer {tok}"}).status_code == 200
    blocked = client.get("/api/v1/auth/me", headers={"Authorization": f"Bearer {tok}"})
    assert blocked.status_code == 429
