from __future__ import annotations

from datetime import datetime, timezone
from pathlib import Path

from cryptography.hazmat.primitives.asymmetric import rsa
from fastapi import Depends
from fastapi.testclient import TestClient
import jwt

from app import main as app_main
from app.auth import FirebaseVerifier
from app.config import Settings


def _generate_rsa_pair():
    private_key = rsa.generate_private_key(public_exponent=65537, key_size=2048)
    return private_key, private_key.public_key()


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
    base = Settings(
        port=8000,
        data_dir=tmp_path / "data",
        uploads_dir=tmp_path / "uploads",
        firebase_project_id="batchnotes-test",
        gemini_api_key="",
        open_ai_api_key="",
        cors_origins=("http://localhost:3000",),
        admin_uids=("uid_admin_1", "uid_admin_2"),
        admin_reauth_max_age_seconds=1800,
    )
    if not overrides:
        return base
    return Settings(**{**base.__dict__, **overrides})


def test_admin_endpoints_enforce_401_403_200_and_hide_route_existence(tmp_path: Path) -> None:
    priv, pub = _generate_rsa_pair()
    cfg = _make_settings(tmp_path)
    verifier = FirebaseVerifier(cfg.firebase_project_id, fixed_keys={"test-kid": pub})
    app = app_main.create_app(cfg, verifier=verifier)
    client = TestClient(app)

    now = int(datetime.now(timezone.utc).timestamp())
    user_tok = _mint_id_token(
        priv,
        project_id=cfg.firebase_project_id,
        uid="uid_regular_student",
        email="student@tint.edu.in",
        name="Regular Student",
        auth_time=now,
    )
    admin_tok = _mint_id_token(
        priv,
        project_id=cfg.firebase_project_id,
        uid="uid_admin_1",
        email="admin@tint.edu.in",
        name="Admin User",
        auth_time=now,
    )

    # 1. No token -> 401 on /admin/me, existing admin routes, and nonexistent admin routes identically.
    assert client.get("/api/v1/admin/me").status_code == 401
    anon_real = client.get("/api/v1/admin/status")
    anon_fake = client.get("/api/v1/admin/does-not-exist")
    assert anon_real.status_code == 401
    assert anon_fake.status_code == 401
    assert anon_real.json() == anon_fake.json()

    # 2. Normal user -> {is_admin: false} on /admin/me, and identical 403 on real vs non-existent admin paths.
    me_user = client.get("/api/v1/admin/me", headers={"Authorization": f"Bearer {user_tok}"})
    assert me_user.status_code == 200
    assert me_user.json()["is_admin"] is False

    user_real = client.get("/api/v1/admin/status", headers={"Authorization": f"Bearer {user_tok}"})
    user_fake = client.get("/api/v1/admin/does-not-exist", headers={"Authorization": f"Bearer {user_tok}"})
    user_bad_post = client.post(
        "/api/v1/admin/does-not-exist",
        headers={"Authorization": f"Bearer {user_tok}"},
        content="{broken-json",
    )
    assert user_real.status_code == 403
    assert user_fake.status_code == 403
    assert user_bad_post.status_code == 403
    assert user_real.json() == user_fake.json() == user_bad_post.json()

    # 3. Allowlisted admin -> {is_admin: true} on /admin/me and 200 on /admin/status (and 404 on unknown route).
    me_admin = client.get("/api/v1/admin/me", headers={"Authorization": f"Bearer {admin_tok}"})
    assert me_admin.status_code == 200
    assert me_admin.json()["is_admin"] is True

    admin_status = client.get("/api/v1/admin/status", headers={"Authorization": f"Bearer {admin_tok}"})
    assert admin_status.status_code == 200
    assert admin_status.json()["is_admin"] is True
    assert admin_status.json()["adminUid"] == "uid_admin_1"
    assert client.get("/api/v1/admin/does-not-exist", headers={"Authorization": f"Bearer {admin_tok}"}).status_code == 404


def test_admin_allowlist_fail_closed_when_empty(tmp_path: Path) -> None:
    priv, pub = _generate_rsa_pair()
    cfg = _make_settings(tmp_path, admin_uids=())
    verifier = FirebaseVerifier(cfg.firebase_project_id, fixed_keys={"test-kid": pub})
    app = app_main.create_app(cfg, verifier=verifier)
    client = TestClient(app)

    now = int(datetime.now(timezone.utc).timestamp())
    tok = _mint_id_token(
        priv,
        project_id=cfg.firebase_project_id,
        uid="uid_admin_1",
        email="admin@tint.edu.in",
        name="Admin User",
        auth_time=now,
    )
    me_res = client.get("/api/v1/admin/me", headers={"Authorization": f"Bearer {tok}"})
    assert me_res.status_code == 200
    assert me_res.json()["is_admin"] is False
    assert client.get("/api/v1/admin/status", headers={"Authorization": f"Bearer {tok}"}).status_code == 403


def test_admin_destructive_action_requires_fresh_auth_within_30_minutes(tmp_path: Path) -> None:
    priv, pub = _generate_rsa_pair()
    cfg = _make_settings(tmp_path, admin_reauth_max_age_seconds=1800)
    verifier = FirebaseVerifier(cfg.firebase_project_id, fixed_keys={"test-kid": pub})
    app = app_main.create_app(cfg, verifier=verifier)

    @app.post("/api/v1/admin/destructive-probe")
    async def destructive_probe(admin_user: dict = Depends(app.state.require_fresh_admin)) -> dict:
        return {"ok": True, "adminUid": admin_user["id"]}

    client = TestClient(app)
    now = int(datetime.now(timezone.utc).timestamp())

    stale_admin_tok = _mint_id_token(
        priv,
        project_id=cfg.firebase_project_id,
        uid="uid_admin_1",
        email="admin@tint.edu.in",
        name="Admin User",
        auth_time=now - 1900,
    )
    missing_auth_time_tok = _mint_id_token(
        priv,
        project_id=cfg.firebase_project_id,
        uid="uid_admin_1",
        email="admin@tint.edu.in",
        name="Admin User",
        auth_time=None,
    )
    fresh_admin_tok = _mint_id_token(
        priv,
        project_id=cfg.firebase_project_id,
        uid="uid_admin_1",
        email="admin@tint.edu.in",
        name="Admin User",
        auth_time=now - 1200,  # 20 minutes ago (within 30-minute threshold)
    )
    normal_tok = _mint_id_token(
        priv,
        project_id=cfg.firebase_project_id,
        uid="uid_user",
        email="user@tint.edu.in",
        name="Normal User",
        auth_time=now,
    )

    assert client.post("/api/v1/admin/destructive-probe").status_code == 401
    assert client.post("/api/v1/admin/destructive-probe", headers={"Authorization": f"Bearer {normal_tok}"}).status_code == 403
    assert client.post("/api/v1/admin/destructive-probe", headers={"Authorization": f"Bearer {stale_admin_tok}"}).status_code == 403
    assert client.post("/api/v1/admin/destructive-probe", headers={"Authorization": f"Bearer {missing_auth_time_tok}"}).status_code == 401
    ok_res = client.post("/api/v1/admin/destructive-probe", headers={"Authorization": f"Bearer {fresh_admin_tok}"})
    assert ok_res.status_code == 200
    assert ok_res.json()["adminUid"] == "uid_admin_1"
