from __future__ import annotations

from datetime import datetime, timezone
from pathlib import Path

from cryptography.hazmat.primitives.asymmetric import rsa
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
) -> str:
    now = int(datetime.now(timezone.utc).timestamp())
    payload = {
        "iss": f"https://securetoken.google.com/{project_id}",
        "aud": project_id,
        "sub": uid,
        "iat": now,
        "exp": now + 3600,
        "auth_time": now,
        "email": email,
        "email_verified": True,
        "name": name,
        "firebase": {"sign_in_provider": "google.com"},
    }
    return jwt.encode(payload, private_key, algorithm="RS256", headers={"kid": "test-kid"})


def test_env_role_domain_rules_super_any_faculty_tict_cr_student_tint(tmp_path: Path, monkeypatch) -> None:
    monkeypatch.setenv("SUPER_ADMIN_EMAILS", "super.external@gmail.com")
    monkeypatch.setenv(
        "FACULTY_ADMIN_EMAILS",
        "fac.global@tict.edu.in,fac.maths@tict.edu.in|subject:maths,bad.fac@gmail.com,wrong.fac@tint.edu.in",
    )
    monkeypatch.setenv(
        "CR_ADMIN_EMAILS",
        "cr.cse1@tint.edu.in|CSE 1,cr.auto@tint.edu.in,bad.cr@gmail.com,wrong.cr@tict.edu.in",
    )

    cfg = Settings.from_env(tmp_path)
    priv, pub = _generate_rsa_pair()
    verifier = FirebaseVerifier(cfg.firebase_project_id, fixed_keys={"test-kid": pub})
    client = TestClient(app_main.create_app(cfg, verifier=verifier))

    super_tok = _mint_id_token(priv, project_id=cfg.firebase_project_id, uid="u_sup", email="super.external@gmail.com", name="Super Any")
    fac_tok = _mint_id_token(priv, project_id=cfg.firebase_project_id, uid="u_fac", email="fac.global@tict.edu.in", name="Faculty Global")
    fac_maths_tok = _mint_id_token(priv, project_id=cfg.firebase_project_id, uid="u_fac_m", email="fac.maths@tict.edu.in", name="Faculty Maths")
    bad_fac_gmail = _mint_id_token(priv, project_id=cfg.firebase_project_id, uid="u_bf1", email="bad.fac@gmail.com", name="Bad Fac")
    wrong_fac_tint = _mint_id_token(priv, project_id=cfg.firebase_project_id, uid="u_bf2", email="wrong.fac@tint.edu.in", name="Wrong Fac")

    cr1_tok = _mint_id_token(priv, project_id=cfg.firebase_project_id, uid="u_cr1", email="cr.cse1@tint.edu.in", name="CR One")
    cr_auto_tok = _mint_id_token(priv, project_id=cfg.firebase_project_id, uid="u_cr2", email="cr.auto@tint.edu.in", name="CR Auto")
    bad_cr_gmail = _mint_id_token(priv, project_id=cfg.firebase_project_id, uid="u_bc1", email="bad.cr@gmail.com", name="Bad CR")
    wrong_cr_tict = _mint_id_token(priv, project_id=cfg.firebase_project_id, uid="u_bc2", email="wrong.cr@tict.edu.in", name="Wrong CR")

    # 1. Super Admin allows any domain (@gmail.com).
    sup_me = client.get("/api/v1/auth/me", headers={"Authorization": f"Bearer {super_tok}"})
    assert sup_me.status_code == 200
    assert sup_me.json()["user"]["role"] == "super_admin"
    assert client.get("/api/v1/admin/me", headers={"Authorization": f"Bearer {super_tok}"}).json()["is_admin"] is True

    # 2. Faculty Admin allows @tict.edu.in only; @gmail.com is blocked (403) and @tint.edu.in stays student.
    fac_me = client.get("/api/v1/auth/me", headers={"Authorization": f"Bearer {fac_tok}"})
    assert fac_me.status_code == 200
    assert fac_me.json()["user"]["role"] == "faculty"
    assert fac_me.json()["user"]["roleScopeType"] == "global"

    fac_m_me = client.get("/api/v1/auth/me", headers={"Authorization": f"Bearer {fac_maths_tok}"})
    assert fac_m_me.status_code == 200
    assert fac_m_me.json()["user"]["role"] == "faculty"
    assert fac_m_me.json()["user"]["roleScopeValue"] == "maths"

    assert client.get("/api/v1/auth/me", headers={"Authorization": f"Bearer {bad_fac_gmail}"}).status_code == 403
    assert client.put(
        "/api/v1/auth/me",
        headers={"Authorization": f"Bearer {wrong_fac_tint}"},
        json={"fullName": "Wrong Fac", "studentId": "24CSE910", "section": "CSE 1", "ageConfirmed": True},
    ).status_code == 200
    assert client.get("/api/v1/auth/me", headers={"Authorization": f"Bearer {wrong_fac_tint}"}).json()["user"]["role"] == "student"

    # 3. CR Admin allows @tint.edu.in only; @gmail.com is blocked (403) and @tict.edu.in cannot become CR.
    cr1_me = client.get("/api/v1/auth/me", headers={"Authorization": f"Bearer {cr1_tok}"})
    assert cr1_me.status_code == 200
    assert cr1_me.json()["user"]["role"] == "cr"
    assert cr1_me.json()["user"]["roleScopeValue"] == "CSE 1"

    assert client.put(
        "/api/v1/auth/me",
        headers={"Authorization": f"Bearer {cr_auto_tok}"},
        json={"fullName": "CR Auto", "studentId": "24CSE911", "section": "CSE 3", "ageConfirmed": True},
    ).status_code == 200
    cr_auto_me = client.get("/api/v1/auth/me", headers={"Authorization": f"Bearer {cr_auto_tok}"})
    assert cr_auto_me.status_code == 200
    assert cr_auto_me.json()["user"]["role"] == "cr"
    assert cr_auto_me.json()["user"]["roleScopeValue"] == "CSE 3"

    assert client.get("/api/v1/auth/me", headers={"Authorization": f"Bearer {bad_cr_gmail}"}).status_code == 403
    wrong_cr_me = client.get("/api/v1/auth/me", headers={"Authorization": f"Bearer {wrong_cr_tict}"})
    assert wrong_cr_me.status_code == 200
    assert wrong_cr_me.json()["user"]["role"] == "student"
