from __future__ import annotations

from datetime import datetime, timedelta, timezone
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


def _make_settings(tmp_path: Path) -> Settings:
    return Settings(
        port=8000,
        data_dir=tmp_path / "data",
        uploads_dir=tmp_path / "uploads",
        firebase_project_id="batchnotes-test",
        gemini_api_key="",
        open_ai_api_key="",
        cors_origins=("http://localhost:3000",),
        firebase_web_api_key="test-web-api-key",
        super_admin_uids=("uid_super_1",),
        admin_reauth_max_age_seconds=1800,
    )


def _onboard_student(client: TestClient, token: str, *, name: str, student_id: str, section: str) -> None:
    res = client.put(
        "/api/v1/auth/me",
        headers={"Authorization": f"Bearer {token}"},
        json={"fullName": name, "studentId": student_id, "section": section, "ageConfirmed": True},
    )
    assert res.status_code == 200, res.text


def test_role_management_endpoints_super_admin_only_and_upcoming_expiries(tmp_path: Path) -> None:
    priv, pub = _generate_rsa_pair()
    cfg = _make_settings(tmp_path)
    verifier = FirebaseVerifier(cfg.firebase_project_id, fixed_keys={"test-kid": pub})
    client = TestClient(app_main.create_app(cfg, verifier=verifier))

    now_dt = datetime.now(timezone.utc)
    now_ts = int(now_dt.timestamp())
    soon_iso = (now_dt + timedelta(days=3)).isoformat().replace("+00:00", "Z")
    later_iso = (now_dt + timedelta(days=30)).isoformat().replace("+00:00", "Z")

    super_tok = _mint_id_token(priv, project_id=cfg.firebase_project_id, uid="uid_super_1", email="admin@tint.edu.in", name="Admin One", auth_time=now_ts)
    s1_tok = _mint_id_token(priv, project_id=cfg.firebase_project_id, uid="uid_s1", email="kiran@tint.edu.in", name="Kiran Roy", auth_time=now_ts)
    s2_tok = _mint_id_token(priv, project_id=cfg.firebase_project_id, uid="uid_s2", email="dev@tint.edu.in", name="Dev Sharma", auth_time=now_ts)
    fac_tok = _mint_id_token(priv, project_id=cfg.firebase_project_id, uid="uid_fac", email="prof.roy@tict.edu.in", name="Prof Roy", auth_time=now_ts)

    _onboard_student(client, s1_tok, name="Kiran Roy", student_id="24CSE801", section="CSE 1")
    _onboard_student(client, s2_tok, name="Dev Sharma", student_id="24CSE802", section="CSE 2")
    assert client.post(
        "/api/v1/auth/age-consent",
        headers={"Authorization": f"Bearer {fac_tok}"},
        json={"ageConfirmed": True},
    ).status_code == 200

    # Grant expiring-soon CR to Kiran, and long-lived faculty to Prof Roy.
    assert client.post(
        "/api/v1/admin/roles/grant",
        headers={"Authorization": f"Bearer {super_tok}"},
        json={"userId": "uid_s1", "role": "cr", "scopeType": "section", "scopeValue": "CSE 1", "expiresAt": soon_iso, "reason": "Spring semester CR"},
    ).status_code == 200
    assert client.post(
        "/api/v1/admin/roles/grant",
        headers={"Authorization": f"Bearer {super_tok}"},
        json={"userId": "uid_fac", "role": "faculty", "scopeType": "subject", "scopeValue": "maths", "expiresAt": later_iso, "reason": "Maths coordinator"},
    ).status_code == 200

    # Students, CRs, and faculty CANNOT list role holders or search role candidates.
    for tok in (s1_tok, s2_tok, fac_tok):
        assert client.get("/api/v1/admin/roles", headers={"Authorization": f"Bearer {tok}"}).status_code == 403
        assert client.get("/api/v1/admin/roles/candidates?q=Kiran", headers={"Authorization": f"Bearer {tok}"}).status_code == 403

    # Super admin sees active role holders with email + expiringSoon flag.
    roles_res = client.get("/api/v1/admin/roles", headers={"Authorization": f"Bearer {super_tok}"})
    assert roles_res.status_code == 200
    by_uid = {item["userId"]: item for item in roles_res.json()["items"]}
    assert by_uid["uid_s1"]["email"] == "kiran@tint.edu.in"
    assert by_uid["uid_s1"]["expiringSoon"] is True
    assert by_uid["uid_fac"]["email"] == "prof.roy@tict.edu.in"
    assert by_uid["uid_fac"]["expiringSoon"] is False

    # Super admin candidate search by name returns email & current role.
    cand_res = client.get("/api/v1/admin/roles/candidates?q=Dev", headers={"Authorization": f"Bearer {super_tok}"})
    assert cand_res.status_code == 200
    assert len(cand_res.json()["items"]) == 1
    assert cand_res.json()["items"][0]["email"] == "dev@tint.edu.in"
    assert cand_res.json()["items"][0]["role"] == "student"

    # Revoke CR role -> audited with actorRole and scope; includeInactive=true retains history.
    assert client.post(
        "/api/v1/admin/roles/revoke",
        headers={"Authorization": f"Bearer {super_tok}"},
        json={"userId": "uid_s1", "reason": "Term ended"},
    ).status_code == 200

    active_only = client.get("/api/v1/admin/roles", headers={"Authorization": f"Bearer {super_tok}"}).json()["items"]
    assert [i["userId"] for i in active_only] == ["uid_fac"]
    with_history = client.get("/api/v1/admin/roles?includeInactive=true", headers={"Authorization": f"Bearer {super_tok}"}).json()["items"]
    assert len(with_history) == 2

    audit_items = client.get("/api/v1/admin/audit?limit=10", headers={"Authorization": f"Bearer {super_tok}"}).json()["items"]
    actions = {a["action"] for a in audit_items}
    assert {"role_grant", "role_revoke"}.issubset(actions)
    assert all(a["actorRole"] == "super_admin" for a in audit_items)
