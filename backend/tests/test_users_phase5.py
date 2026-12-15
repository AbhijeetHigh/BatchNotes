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
        super_admin_uids=("uid_super_1",),
        admin_reauth_max_age_seconds=1800,
    )
    if not overrides:
        return base
    return Settings(**{**base.__dict__, **overrides})


def _onboard_student(client: TestClient, token: str, *, name: str, student_id: str, section: str) -> None:
    res = client.put(
        "/api/v1/auth/me",
        headers={"Authorization": f"Bearer {token}"},
        json={"fullName": name, "studentId": student_id, "section": section, "ageConfirmed": True},
    )
    assert res.status_code == 200, res.text


def _confirm_age(client: TestClient, token: str) -> None:
    res = client.post(
        "/api/v1/auth/age-consent",
        headers={"Authorization": f"Bearer {token}"},
        json={"ageConfirmed": True},
    )
    assert res.status_code == 200, res.text


def _sample_pdf(label: str) -> bytes:
    return f"%PDF-1.4\n1 0 obj <<>> endobj\n% Sample: {label}\n%%EOF\n".encode("utf-8")


def test_faculty_student_list_and_flag_user_visibility(tmp_path: Path) -> None:
    priv, pub = _generate_rsa_pair()
    cfg = _make_settings(tmp_path)
    verifier = FirebaseVerifier(cfg.firebase_project_id, fixed_keys={"test-kid": pub})
    client = TestClient(app_main.create_app(cfg, verifier=verifier))

    now_dt = datetime.now(timezone.utc)
    now_ts = int(now_dt.timestamp())
    future_iso = (now_dt + timedelta(days=30)).isoformat().replace("+00:00", "Z")

    super_tok = _mint_id_token(priv, project_id=cfg.firebase_project_id, uid="uid_super_1", email="admin@tint.edu.in", name="Admin One", auth_time=now_ts)
    s1_tok = _mint_id_token(priv, project_id=cfg.firebase_project_id, uid="uid_s1", email="ananya@tint.edu.in", name="Ananya Sen", auth_time=now_ts)
    s2_tok = _mint_id_token(priv, project_id=cfg.firebase_project_id, uid="uid_s2", email="rohit@tint.edu.in", name="Rohit Das", auth_time=now_ts)
    cr_tok = _mint_id_token(priv, project_id=cfg.firebase_project_id, uid="uid_cr", email="cr1@tint.edu.in", name="CR Maya", auth_time=now_ts)
    fac_sec1_tok = _mint_id_token(priv, project_id=cfg.firebase_project_id, uid="uid_fac_sec1", email="prof.sec1@tict.edu.in", name="Prof Section One", auth_time=now_ts)
    fac_global_tok = _mint_id_token(priv, project_id=cfg.firebase_project_id, uid="uid_fac_global", email="prof.global@tict.edu.in", name="Prof Global", auth_time=now_ts)

    _onboard_student(client, s1_tok, name="Ananya Sen", student_id="24CSE701", section="CSE 1")
    _onboard_student(client, s2_tok, name="Rohit Das", student_id="24CSE702", section="CSE 2")
    _onboard_student(client, cr_tok, name="CR Maya", student_id="24CSE703", section="CSE 1")
    _confirm_age(client, fac_sec1_tok)
    _confirm_age(client, fac_global_tok)

    assert client.post(
        "/api/v1/admin/roles/grant",
        headers={"Authorization": f"Bearer {super_tok}"},
        json={"userId": "uid_cr", "role": "cr", "scopeType": "section", "scopeValue": "CSE 1", "expiresAt": future_iso},
    ).status_code == 200
    assert client.post(
        "/api/v1/admin/roles/grant",
        headers={"Authorization": f"Bearer {super_tok}"},
        json={"userId": "uid_fac_sec1", "role": "faculty", "scopeType": "section", "scopeValue": "CSE 1"},
    ).status_code == 200
    assert client.post(
        "/api/v1/admin/roles/grant",
        headers={"Authorization": f"Bearer {super_tok}"},
        json={"userId": "uid_fac_global", "role": "faculty", "scopeType": "global", "scopeValue": "*"},
    ).status_code == 200

    # Upload 1 note for Ananya so notesCount == 1.
    assert client.post(
        "/api/v1/notes",
        headers={"Authorization": f"Bearer {s1_tok}"},
        data={"subjectId": "maths", "moduleNumber": "1", "topic": "Matrices Intro", "section": "CSE 1"},
        files={"file": ("matrices.pdf", _sample_pdf("m"), "application/pdf")},
    ).status_code == 201

    # Students and CR cannot access faculty student list or flag users.
    for tok in (s1_tok, cr_tok):
        assert client.get("/api/v1/faculty/students", headers={"Authorization": f"Bearer {tok}"}).status_code == 403
        assert client.post(
            "/api/v1/faculty/users/uid_s2/flag",
            headers={"Authorization": f"Bearer {tok}"},
            json={"reason": "Should be forbidden"},
        ).status_code == 403

    # Section-scoped faculty only sees CSE 1 users and NEVER sees email or studentId/auth fields.
    sec1_res = client.get("/api/v1/faculty/students", headers={"Authorization": f"Bearer {fac_sec1_tok}"})
    assert sec1_res.status_code == 200
    sec1_items = sec1_res.json()["items"]
    assert all(item["section"] == "CSE 1" for item in sec1_items)
    ananya = next(item for item in sec1_items if item["id"] == "uid_s1")
    assert set(ananya.keys()) == {"id", "fullName", "section", "role", "joinedAt", "notesCount", "status"}
    assert ananya["notesCount"] == 1
    assert ananya["status"] == "active"
    assert "email" not in ananya
    assert "studentId" not in ananya

    # Global faculty can search by name and paginate.
    search_res = client.get(
        "/api/v1/faculty/students?q=Rohit&page=1&limit=1",
        headers={"Authorization": f"Bearer {fac_global_tok}"},
    )
    assert search_res.status_code == 200
    assert search_res.json()["total"] == 1
    assert search_res.json()["items"][0]["fullName"] == "Rohit Das"

    # Faculty cannot flag self; short reason rejected; duplicate open flag -> 409.
    assert client.post(
        "/api/v1/faculty/users/uid_fac_global/flag",
        headers={"Authorization": f"Bearer {fac_global_tok}"},
        json={"reason": "Self flag attempt"},
    ).status_code == 403
    assert client.post(
        "/api/v1/faculty/users/uid_s1/flag",
        headers={"Authorization": f"Bearer {fac_global_tok}"},
        json={"reason": "no"},
    ).status_code == 400

    flag_res = client.post(
        "/api/v1/faculty/users/uid_s1/flag",
        headers={"Authorization": f"Bearer {fac_global_tok}"},
        json={"reason": "Repeatedly uploading unrelated commercial brochures"},
    )
    assert flag_res.status_code == 201
    flag_id = flag_res.json()["flag"]["id"]
    assert client.post(
        "/api/v1/faculty/users/uid_s1/flag",
        headers={"Authorization": f"Bearer {fac_global_tok}"},
        json={"reason": "Duplicate open flag"},
    ).status_code == 409

    # Flags are visible ONLY to super_admin (faculty, cr, student get 403).
    for tok in (s1_tok, cr_tok, fac_global_tok):
        assert client.get("/api/v1/admin/user-flags", headers={"Authorization": f"Bearer {tok}"}).status_code == 403
        assert client.post(
            f"/api/v1/admin/user-flags/{flag_id}/resolve",
            headers={"Authorization": f"Bearer {tok}"},
            json={"action": "reviewed", "resolutionNote": "Trying as non-admin"},
        ).status_code == 403

    flags_admin = client.get("/api/v1/admin/user-flags?status=open", headers={"Authorization": f"Bearer {super_tok}"})
    assert flags_admin.status_code == 200
    assert len(flags_admin.json()["items"]) == 1
    assert flags_admin.json()["items"][0]["targetEmail"] == "ananya@tint.edu.in"

    resolved = client.post(
        f"/api/v1/admin/user-flags/{flag_id}/resolve",
        headers={"Authorization": f"Bearer {super_tok}"},
        json={"action": "reviewed", "resolutionNote": "Warned student via official channel"},
    )
    assert resolved.status_code == 200
    assert resolved.json()["flag"]["status"] == "reviewed"


def test_last_super_admin_and_fresh_reason_safeguards(tmp_path: Path) -> None:
    priv, pub = _generate_rsa_pair()
    cfg = _make_settings(tmp_path)
    verifier = FirebaseVerifier(cfg.firebase_project_id, fixed_keys={"test-kid": pub})

    async def fake_disabler(_cfg, _uid: str, _disabled: bool) -> None:
        return None

    async def fake_deleter(_cfg, _uid: str, _tok: str) -> None:
        return None

    client = TestClient(
        app_main.create_app(cfg, verifier=verifier, firebase_disabler=fake_disabler, firebase_deleter=fake_deleter)
    )

    now_ts = int(datetime.now(timezone.utc).timestamp())
    stale_ts = now_ts - 3600

    super_tok = _mint_id_token(priv, project_id=cfg.firebase_project_id, uid="uid_super_1", email="admin@tint.edu.in", name="Admin One", auth_time=now_ts)
    super_stale_tok = _mint_id_token(priv, project_id=cfg.firebase_project_id, uid="uid_super_1", email="admin@tint.edu.in", name="Admin One", auth_time=stale_ts)
    alice_tok = _mint_id_token(priv, project_id=cfg.firebase_project_id, uid="uid_alice", email="alice@tint.edu.in", name="Alice Student", auth_time=now_ts)

    # Ensure uid_super_1 exists in students table as well.
    _confirm_age(client, super_tok)
    _onboard_student(client, alice_tok, name="Alice Student", student_id="24CSE709", section="CSE 1")

    # Suspend/unsuspend/delete require reason >= 3 chars and fresh auth_time.
    assert client.post(
        "/api/v1/admin/users/uid_alice/suspend",
        headers={"Authorization": f"Bearer {super_tok}"},
        json={"action": "suspend", "reason": "Spam"},
    ).status_code == 200
    assert client.post(
        "/api/v1/admin/users/uid_alice/suspend",
        headers={"Authorization": f"Bearer {super_stale_tok}"},
        json={"action": "unsuspend", "reason": "Stale unsuspend"},
    ).status_code == 403
    assert client.post(
        "/api/v1/admin/users/uid_alice/suspend",
        headers={"Authorization": f"Bearer {super_tok}"},
        json={"action": "unsuspend", "reason": ""},
    ).status_code == 400
    assert client.post(
        "/api/v1/admin/users/uid_alice/suspend",
        headers={"Authorization": f"Bearer {super_tok}"},
        json={"action": "unsuspend", "reason": "Verified appeal"},
    ).status_code == 200

    assert client.delete(
        "/api/v1/admin/users/uid_alice?confirm=PERMANENT_DELETE&reason=",
        headers={"Authorization": f"Bearer {super_tok}"},
    ).status_code == 400

    # Cannot suspend or delete self / last super_admin.
    assert client.post(
        "/api/v1/admin/users/uid_super_1/suspend",
        headers={"Authorization": f"Bearer {super_tok}"},
        json={"action": "suspend", "reason": "Self suspend"},
    ).status_code == 403
    assert client.delete(
        "/api/v1/admin/users/uid_super_1?confirm=PERMANENT_DELETE&reason=Self+delete",
        headers={"Authorization": f"Bearer {super_tok}"},
    ).status_code == 403
