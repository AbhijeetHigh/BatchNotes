from __future__ import annotations

from datetime import datetime, timezone
import json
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
        admin_stats_cache_ttl_seconds=60,
    )
    if not overrides:
        return base
    return Settings(**{**base.__dict__, **overrides})


def _sample_pdf(padding_kb: int = 1) -> bytes:
    header = b"%PDF-1.4\n1 0 obj <<>> endobj\n"
    pad = b"%" + (b"A" * (padding_kb * 1024)) + b"\n"
    return header + pad + b"%%EOF\n"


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


def _upload_note(
    client: TestClient,
    token: str,
    *,
    subject_id: str,
    section: str,
    topic: str,
    padding_kb: int = 1,
) -> dict:
    res = client.post(
        "/api/v1/notes",
        headers={"Authorization": f"Bearer {token}"},
        data={
            "subjectId": subject_id,
            "moduleNumber": "1",
            "topic": topic,
            "section": section,
        },
        files={"file": ("note.pdf", _sample_pdf(padding_kb), "application/pdf")},
    )
    assert res.status_code == 201, res.text
    return res.json()["note"]


def test_admin_stats_auth_empty_db_breakdown_and_60s_cache(tmp_path: Path, monkeypatch) -> None:
    priv, pub = _generate_rsa_pair()
    cfg = _make_settings(tmp_path)
    verifier = FirebaseVerifier(cfg.firebase_project_id, fixed_keys={"test-kid": pub})
    app = app_main.create_app(cfg, verifier=verifier)
    client = TestClient(app)

    fake_clock = [1000.0]
    monkeypatch.setattr(app_main.time, "monotonic", lambda: fake_clock[0])

    student_tok = _mint_id_token(
        priv, project_id=cfg.firebase_project_id, uid="uid_s1", email="s1@tint.edu.in", name="Student One"
    )
    student2_tok = _mint_id_token(
        priv, project_id=cfg.firebase_project_id, uid="uid_s2", email="s2@tint.edu.in", name="Student Two"
    )
    admin_tok = _mint_id_token(
        priv, project_id=cfg.firebase_project_id, uid="uid_admin_1", email="admin@tint.edu.in", name="Admin"
    )

    assert client.get("/api/v1/admin/stats").status_code == 401
    assert client.get("/api/v1/admin/stats", headers={"Authorization": f"Bearer {student_tok}"}).status_code == 403

    # Empty DB state
    empty_res = client.get("/api/v1/admin/stats", headers={"Authorization": f"Bearer {admin_tok}"})
    assert empty_res.status_code == 200
    empty_body = empty_res.json()
    assert empty_body["cached"] is False
    assert empty_body["stats"]["totals"]["users"] == 0
    assert empty_body["stats"]["totals"]["notes"] == 0
    assert empty_body["stats"]["totals"]["storageMb"] == 0
    assert empty_body["stats"]["totals"]["openReports"] == 0
    assert len(empty_body["stats"]["uploadsPerDay"]) == 30
    assert len(empty_body["stats"]["uploadsPerSubject"]) == 14

    # Populate data while still inside cache window (< 60s): should hit cache until 61s elapse
    _onboard_student(client, student_tok, "Student One", "24CSE101", "CSE 1")
    _onboard_student(client, student2_tok, "Student Two", "24CSE202", "CSE 2")
    n1 = _upload_note(client, student_tok, subject_id="maths", section="CSE 1", topic="Taylor Series", padding_kb=520)
    n2 = _upload_note(client, student2_tok, subject_id="physics", section="CSE 2", topic="Simple Harmonic Motion", padding_kb=520)
    n3 = _upload_note(client, student_tok, subject_id="maths", section="CSE 1", topic="Matrix Rank", padding_kb=10)

    # Set one live-AI outcome and one heuristic outcome directly in DB to verify outcome/mode classification
    db = Database(cfg.data_dir)
    with db.connect() as conn:
        conn.execute(
            "UPDATE notes SET ai_status = ?, ai_review_json = ? WHERE id = ?",
            ("Verified", json.dumps({"outcome": "Verified", "mode": "live-gemini-api"}), n1["id"]),
        )
        conn.execute(
            "UPDATE notes SET ai_status = ?, ai_review_json = ? WHERE id = ?",
            ("Correction Suggested", json.dumps({"outcome": "Correction Suggested", "mode": "server-heuristic-preview"}), n2["id"]),
        )

    # One open report on n2
    assert (
        client.post(
            f"/api/v1/notes/{n2['id']}/report",
            headers={"Authorization": f"Bearer {student_tok}"},
            json={"reason": "wrong/misleading", "details": "Typo on page 2"},
        ).status_code
        == 201
    )

    # Within 60s -> cached result stays active
    fake_clock[0] = 1030.0
    cached_res = client.get("/api/v1/admin/stats", headers={"Authorization": f"Bearer {admin_tok}"})
    assert cached_res.status_code == 200
    assert cached_res.json()["cached"] is True
    assert cached_res.json()["stats"]["totals"]["notes"] == 0

    # After 60s -> recomputes from DB
    fake_clock[0] = 1061.0
    fresh_res = client.get("/api/v1/admin/stats", headers={"Authorization": f"Bearer {admin_tok}"})
    assert fresh_res.status_code == 200
    body = fresh_res.json()
    assert body["cached"] is False
    stats = body["stats"]

    assert stats["totals"]["users"] == 2
    assert stats["totals"]["notes"] == 3
    assert stats["totals"]["visibleNotes"] == 3
    assert stats["totals"]["openReports"] == 1
    assert stats["totals"]["storageMb"] >= 1.0

    today_iso = datetime.now(timezone.utc).date().isoformat()
    today_bucket = next(item for item in stats["uploadsPerDay"] if item["date"] == today_iso)
    assert today_bucket["count"] == 3

    subj_counts = {s["subjectId"]: s["count"] for s in stats["uploadsPerSubject"]}
    assert subj_counts["maths"] == 2
    assert subj_counts["physics"] == 1

    sec_counts = {s["section"]: s["count"] for s in stats["uploadsPerSection"]}
    assert sec_counts["CSE 1"] == 2
    assert sec_counts["CSE 2"] == 1

    assert stats["aiOutcomes"] == {
        "verified": 1,
        "correctionSuggested": 1,
        "needsReview": 0,
        "pending": 1,
    }
    assert stats["aiModes"] == {
        "liveAi": 1,
        "heuristic": 1,
        "unreviewed": 1,
    }
