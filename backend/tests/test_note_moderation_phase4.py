from __future__ import annotations

from datetime import datetime, timedelta, timezone
from pathlib import Path

from cryptography.hazmat.primitives.asymmetric import rsa
from fastapi.testclient import TestClient
import jwt

from app import main as app_main
from app.auth import FirebaseVerifier
from app.config import Settings
from app.db import Database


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
        hard_delete_cooloff_hours=24,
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


def _upload_note(client: TestClient, token: str, *, topic: str, subject_id: str = "maths", section: str = "CSE 1") -> dict:
    res = client.post(
        "/api/v1/notes",
        headers={"Authorization": f"Bearer {token}"},
        data={"subjectId": subject_id, "moduleNumber": "1", "topic": topic, "section": section},
        files={"file": ("note.pdf", _sample_pdf(topic), "application/pdf")},
    )
    assert res.status_code == 201, res.text
    return res.json()["note"]


def test_soft_delete_and_cooling_off_permanent_delete_rules(tmp_path: Path, monkeypatch) -> None:
    priv, pub = _generate_rsa_pair()
    cfg = _make_settings(tmp_path, hard_delete_cooloff_hours=24)
    verifier = FirebaseVerifier(cfg.firebase_project_id, fixed_keys={"test-kid": pub})
    client = TestClient(app_main.create_app(cfg, verifier=verifier))
    db = Database(cfg.data_dir)

    now_dt = datetime.now(timezone.utc)
    now_ts = int(now_dt.timestamp())
    stale_ts = now_ts - 3600

    super_tok = _mint_id_token(priv, project_id=cfg.firebase_project_id, uid="uid_super_1", email="admin@tint.edu.in", name="Admin One", auth_time=now_ts)
    author_tok = _mint_id_token(priv, project_id=cfg.firebase_project_id, uid="uid_author", email="author@tint.edu.in", name="Author One", auth_time=now_ts)
    fac_maths_tok = _mint_id_token(priv, project_id=cfg.firebase_project_id, uid="uid_fac_maths", email="prof.maths@tict.edu.in", name="Prof Maths", auth_time=now_ts)
    fac_maths_stale_tok = _mint_id_token(priv, project_id=cfg.firebase_project_id, uid="uid_fac_maths", email="prof.maths@tict.edu.in", name="Prof Maths", auth_time=stale_ts)
    fac_phys_tok = _mint_id_token(priv, project_id=cfg.firebase_project_id, uid="uid_fac_phys", email="prof.phys@tict.edu.in", name="Prof Phys", auth_time=now_ts)

    _onboard_student(client, author_tok, name="Author One", student_id="24100601", section="CSE 1")
    _confirm_age(client, fac_maths_tok)
    _confirm_age(client, fac_phys_tok)

    assert client.post(
        "/api/v1/admin/roles/grant",
        headers={"Authorization": f"Bearer {super_tok}"},
        json={"userId": "uid_fac_maths", "role": "faculty", "scopeType": "subject", "scopeValue": "maths"},
    ).status_code == 200
    assert client.post(
        "/api/v1/admin/roles/grant",
        headers={"Authorization": f"Bearer {super_tok}"},
        json={"userId": "uid_fac_phys", "role": "faculty", "scopeType": "subject", "scopeValue": "physics"},
    ).status_code == 200

    note = _upload_note(client, author_tok, topic="Fourier Series Notes", subject_id="maths", section="CSE 1")
    note_id = note["id"]

    # Out-of-scope faculty cannot permanently delete; stale auth rejected; missing confirm/reason rejected.
    assert client.post(
        f"/api/v1/moderation/notes/{note_id}/permanent-delete",
        headers={"Authorization": f"Bearer {fac_phys_tok}"},
        json={"confirm": "PERMANENT_DELETE", "reason": "Wrong subject", "reasonCategory": "standard"},
    ).status_code == 403
    assert client.post(
        f"/api/v1/moderation/notes/{note_id}/permanent-delete",
        headers={"Authorization": f"Bearer {fac_maths_stale_tok}"},
        json={"confirm": "PERMANENT_DELETE", "reason": "Stale login", "reasonCategory": "standard"},
    ).status_code == 403
    assert client.post(
        f"/api/v1/moderation/notes/{note_id}/permanent-delete",
        headers={"Authorization": f"Bearer {fac_maths_tok}"},
        json={"confirm": "WRONG", "reason": "Missing typed confirmation", "reasonCategory": "standard"},
    ).status_code == 400
    assert client.post(
        f"/api/v1/moderation/notes/{note_id}/permanent-delete",
        headers={"Authorization": f"Bearer {fac_maths_tok}"},
        json={"confirm": "PERMANENT_DELETE", "reason": "no", "reasonCategory": "standard"},
    ).status_code == 400

    # Standard permanent delete blocked while note is still visible (must soft delete first).
    vis_block = client.post(
        f"/api/v1/moderation/notes/{note_id}/permanent-delete",
        headers={"Authorization": f"Bearer {fac_maths_tok}"},
        json={"confirm": "PERMANENT_DELETE", "reason": "Outdated notes", "reasonCategory": "standard"},
    )
    assert vis_block.status_code == 409

    # Soft delete sets visibility=hidden, hiddenReason, and softDeletedAt; reversible by restore.
    soft_res = client.post(
        f"/api/v1/moderation/notes/{note_id}/moderate",
        headers={"Authorization": f"Bearer {fac_maths_tok}"},
        json={"action": "hide", "reason": "Incomplete derivations"},
    )
    assert soft_res.status_code == 200
    assert soft_res.json()["note"]["visibility"] == "hidden"
    assert soft_res.json()["note"]["hiddenReason"] == "Incomplete derivations"
    assert soft_res.json()["note"]["softDeletedAt"] != ""

    # During 24h cooling-off period, standard permanent delete is blocked with 409.
    cooloff_block = client.post(
        f"/api/v1/moderation/notes/{note_id}/permanent-delete",
        headers={"Authorization": f"Bearer {fac_maths_tok}"},
        json={"confirm": "PERMANENT_DELETE", "reason": "Incomplete derivations", "reasonCategory": "standard"},
    )
    assert cooloff_block.status_code == 409
    assert "cooling-off" in cooloff_block.json().get("error", "").lower()

    # Restore clears softDeletedAt & hiddenReason cleanly.
    restored = client.post(
        f"/api/v1/moderation/notes/{note_id}/moderate",
        headers={"Authorization": f"Bearer {fac_maths_tok}"},
        json={"action": "restore", "reason": ""},
    )
    assert restored.status_code == 200
    assert restored.json()["note"]["visibility"] == "visible"
    assert restored.json()["note"]["softDeletedAt"] == ""

    # Re-hide and age soft_deleted_at past 24h -> storage failure preserves DB, retry deletes storage + DB.
    assert client.post(
        f"/api/v1/moderation/notes/{note_id}/moderate",
        headers={"Authorization": f"Bearer {fac_maths_tok}"},
        json={"action": "hide", "reason": "Confirmed obsolete"},
    ).status_code == 200

    past_iso = (now_dt - timedelta(hours=25)).isoformat().replace("+00:00", "Z")
    with db.connect() as conn:
        conn.execute("UPDATE notes SET soft_deleted_at = ? WHERE id = ?", (past_iso, note_id))
        rel_path = conn.execute("SELECT storage_rel_path FROM notes WHERE id = ?", (note_id,)).fetchone()["storage_rel_path"]

    def failing_delete(_cfg, _path: str) -> None:
        raise RuntimeError("Storage offline")

    monkeypatch.setattr(app_main, "delete_note_pdf", failing_delete)
    fail_res = client.post(
        f"/api/v1/moderation/notes/{note_id}/permanent-delete",
        headers={"Authorization": f"Bearer {fac_maths_tok}"},
        json={"confirm": "PERMANENT_DELETE", "reason": "Past 24h cooling-off", "reasonCategory": "standard"},
    )
    assert fail_res.status_code == 502
    assert (cfg.uploads_dir / rel_path).exists()
    with db.connect() as conn:
        assert conn.execute("SELECT id FROM notes WHERE id = ?", (note_id,)).fetchone() is not None

    monkeypatch.undo()
    ok_res = client.post(
        f"/api/v1/moderation/notes/{note_id}/permanent-delete",
        headers={"Authorization": f"Bearer {fac_maths_tok}"},
        json={"confirm": "PERMANENT_DELETE", "reason": "Past 24h cooling-off", "reasonCategory": "standard"},
    )
    assert ok_res.status_code == 200
    assert not (cfg.uploads_dir / rel_path).exists()
    with db.connect() as conn:
        assert conn.execute("SELECT id FROM notes WHERE id = ?", (note_id,)).fetchone() is None
        audit = conn.execute(
            "SELECT action, actor_role, scope FROM audit_log WHERE target_id = ? ORDER BY created_at DESC LIMIT 1",
            (note_id,),
        ).fetchone()
        assert audit["action"] == "note_permanent_delete"
        assert audit["actor_role"] == "faculty"
        assert audit["scope"] == "maths"


def test_copyright_illegal_bypass_requires_second_confirm_and_cooloff_zero_disables(tmp_path: Path) -> None:
    priv, pub = _generate_rsa_pair()
    cfg = _make_settings(tmp_path, hard_delete_cooloff_hours=24)
    verifier = FirebaseVerifier(cfg.firebase_project_id, fixed_keys={"test-kid": pub})
    client = TestClient(app_main.create_app(cfg, verifier=verifier))

    now_ts = int(datetime.now(timezone.utc).timestamp())
    super_tok = _mint_id_token(priv, project_id=cfg.firebase_project_id, uid="uid_super_1", email="admin@tint.edu.in", name="Admin One", auth_time=now_ts)
    author_tok = _mint_id_token(priv, project_id=cfg.firebase_project_id, uid="uid_author", email="author@tint.edu.in", name="Author One", auth_time=now_ts)
    fac_tok = _mint_id_token(priv, project_id=cfg.firebase_project_id, uid="uid_fac", email="prof.alpha@tict.edu.in", name="Prof Alpha", auth_time=now_ts)

    _onboard_student(client, author_tok, name="Author One", student_id="24100602", section="CSE 1")
    _confirm_age(client, fac_tok)
    assert client.post(
        "/api/v1/admin/roles/grant",
        headers={"Authorization": f"Bearer {super_tok}"},
        json={"userId": "uid_fac", "role": "faculty", "scopeType": "global", "scopeValue": "*"},
    ).status_code == 200

    note = _upload_note(client, author_tok, topic="Scanned Commercial Textbook", subject_id="maths", section="CSE 1")

    # Copyright/illegal without secondConfirm fails with 400.
    assert client.post(
        f"/api/v1/moderation/notes/{note['id']}/permanent-delete",
        headers={"Authorization": f"Bearer {fac_tok}"},
        json={
            "confirm": "PERMANENT_DELETE",
            "reason": "DMCA copyright infringement",
            "reasonCategory": "copyright_illegal",
            "secondConfirm": "",
        },
    ).status_code == 400

    # With secondConfirm=CONFIRM_IMMEDIATE_DELETE, bypasses 24h cooling-off immediately.
    immediate = client.post(
        f"/api/v1/moderation/notes/{note['id']}/permanent-delete",
        headers={"Authorization": f"Bearer {fac_tok}"},
        json={
            "confirm": "PERMANENT_DELETE",
            "reason": "DMCA copyright infringement",
            "reasonCategory": "copyright_illegal",
            "secondConfirm": "CONFIRM_IMMEDIATE_DELETE",
        },
    )
    assert immediate.status_code == 200
    assert immediate.json()["deleted"] is True

    # HARD_DELETE_COOLOFF_HOURS=0 disables cooling-off requirement completely.
    cfg_zero = _make_settings(tmp_path / "zero", hard_delete_cooloff_hours=0)
    verifier_zero = FirebaseVerifier(cfg_zero.firebase_project_id, fixed_keys={"test-kid": pub})
    client_zero = TestClient(app_main.create_app(cfg_zero, verifier=verifier_zero))
    _onboard_student(client_zero, author_tok, name="Author One", student_id="24100603", section="CSE 1")
    n2 = _upload_note(client_zero, author_tok, topic="Immediate Delete Disabled Cooloff")
    res_zero = client_zero.post(
        f"/api/v1/moderation/notes/{n2['id']}/permanent-delete",
        headers={"Authorization": f"Bearer {super_tok}"},
        json={"confirm": "PERMANENT_DELETE", "reason": "Cooloff disabled in config", "reasonCategory": "standard"},
    )
    assert res_zero.status_code == 200
    assert res_zero.json()["deleted"] is True
