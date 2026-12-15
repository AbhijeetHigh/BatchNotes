from __future__ import annotations

from datetime import datetime, timezone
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
        policy_version="2026-12-15",
        super_admin_uids=("uid_admin_1",),
        admin_reauth_max_age_seconds=1800,
        report_rate_limit=5,
        report_rate_window_seconds=60,
    )
    if not overrides:
        return base
    return Settings(**{**base.__dict__, **overrides})


def _sample_pdf(label: str) -> bytes:
    return f"%PDF-1.4\n1 0 obj <<>> endobj\n% Sample: {label}\n%%EOF\n".encode("utf-8")


def _onboard_student(
    client: TestClient,
    token: str,
    *,
    full_name: str,
    student_id: str,
    section: str = "CSE 1",
) -> None:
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


def _upload_note(client: TestClient, token: str, topic: str = "Vector Calculus") -> dict:
    res = client.post(
        "/api/v1/notes",
        headers={"Authorization": f"Bearer {token}"},
        data={
            "subjectId": "maths",
            "moduleNumber": "1",
            "topic": topic,
            "section": "CSE 1",
        },
        files={"file": ("notes.pdf", _sample_pdf(topic), "application/pdf")},
    )
    assert res.status_code == 201, res.text
    return res.json()["note"]


def test_user_reporting_validation_duplicate_and_rate_limit(tmp_path: Path) -> None:
    priv, pub = _generate_rsa_pair()
    cfg = _make_settings(tmp_path, report_rate_limit=2, report_rate_window_seconds=60)
    verifier = FirebaseVerifier(cfg.firebase_project_id, fixed_keys={"test-kid": pub})
    app = app_main.create_app(cfg, verifier=verifier)
    client = TestClient(app)

    author_tok = _mint_id_token(
        priv, project_id=cfg.firebase_project_id, uid="uid_author", email="author@tint.edu.in", name="Author"
    )
    reporter_tok = _mint_id_token(
        priv, project_id=cfg.firebase_project_id, uid="uid_reporter", email="rep@tint.edu.in", name="Reporter"
    )
    _onboard_student(client, author_tok, full_name="Author", student_id="24CSE101")
    _onboard_student(client, reporter_tok, full_name="Reporter", student_id="24CSE102")

    note1 = _upload_note(client, author_tok, topic="Fourier Series")
    note2 = _upload_note(client, author_tok, topic="Matrices")

    # Unauthenticated blocked
    assert (
        client.post(
            f"/api/v1/notes/{note1['id']}/report",
            json={"reason": "spam", "details": "spam"},
        ).status_code
        == 401
    )

    # First valid report counts toward limiter (#1) -> note missing invalid reason counts (#2)
    bad = client.post(
        f"/api/v1/notes/{note1['id']}/report",
        headers={"Authorization": f"Bearer {reporter_tok}"},
        json={"reason": "not-valid"},
    )
    assert bad.status_code == 400

    ok1 = client.post(
        f"/api/v1/notes/{note1['id']}/report",
        headers={"Authorization": f"Bearer {reporter_tok}"},
        json={"reason": "wrong/misleading", "details": "Wrong sign on theorem 2"},
    )
    assert ok1.status_code == 201
    assert ok1.json()["report"]["status"] == "open"
    assert ok1.json()["report"]["reason"] == "wrong/misleading"

    # Rate limiter now exhausted (limit=2) -> 429 before duplicate check or new report
    limited = client.post(
        f"/api/v1/notes/{note2['id']}/report",
        headers={"Authorization": f"Bearer {reporter_tok}"},
        json={"reason": "spam"},
    )
    assert limited.status_code == 429

    # Test duplicate open report with higher rate limit
    cfg2 = _make_settings(tmp_path / "dup", report_rate_limit=10)
    app2 = app_main.create_app(cfg2, verifier=verifier)
    client2 = TestClient(app2)
    _onboard_student(client2, author_tok, full_name="Author", student_id="24CSE201")
    _onboard_student(client2, reporter_tok, full_name="Reporter", student_id="24CSE202")
    n = _upload_note(client2, author_tok, topic="Differential Equations")

    assert (
        client2.post(
            f"/api/v1/notes/{n['id']}/report",
            headers={"Authorization": f"Bearer {reporter_tok}"},
            json={"reason": "spam", "details": "first"},
        ).status_code
        == 201
    )
    dup = client2.post(
        f"/api/v1/notes/{n['id']}/report",
        headers={"Authorization": f"Bearer {reporter_tok}"},
        json={"reason": "inappropriate", "details": "second"},
    )
    assert dup.status_code == 409


def test_moderation_hide_remove_restore_hides_from_normal_endpoints(tmp_path: Path) -> None:
    priv, pub = _generate_rsa_pair()
    cfg = _make_settings(tmp_path)
    verifier = FirebaseVerifier(cfg.firebase_project_id, fixed_keys={"test-kid": pub})
    app = app_main.create_app(cfg, verifier=verifier)
    client = TestClient(app)

    now = int(datetime.now(timezone.utc).timestamp())
    author_tok = _mint_id_token(
        priv, project_id=cfg.firebase_project_id, uid="uid_author", email="author@tint.edu.in", name="Author"
    )
    reporter_tok = _mint_id_token(
        priv, project_id=cfg.firebase_project_id, uid="uid_rep", email="rep@tint.edu.in", name="Rep User"
    )
    admin_tok = _mint_id_token(
        priv,
        project_id=cfg.firebase_project_id,
        uid="uid_admin_1",
        email="admin@tint.edu.in",
        name="Admin",
        auth_time=now,
    )
    _onboard_student(client, author_tok, full_name="Author", student_id="24CSE101")
    _onboard_student(client, reporter_tok, full_name="Rep User", student_id="24CSE102")
    note = _upload_note(client, author_tok, topic="Eigenvalues")
    note_id = note["id"]

    rep_res = client.post(
        f"/api/v1/notes/{note_id}/report",
        headers={"Authorization": f"Bearer {reporter_tok}"},
        json={"reason": "inappropriate", "details": "Unrelated meme pages"},
    )
    assert rep_res.status_code == 201
    report_id = rep_res.json()["report"]["id"]

    # Normal users cannot hit any moderation endpoint
    for method, path in [
        ("GET", "/api/v1/admin/moderation"),
        ("GET", f"/api/v1/admin/notes/{note_id}/preview"),
        ("POST", f"/api/v1/admin/notes/{note_id}/moderate"),
        ("POST", f"/api/v1/admin/reports/{report_id}/resolve"),
        ("POST", f"/api/v1/admin/notes/{note_id}/takedown"),
        ("DELETE", f"/api/v1/admin/notes/{note_id}?confirm=PERMANENT_DELETE"),
    ]:
        resp = client.request(method, path, headers={"Authorization": f"Bearer {reporter_tok}"})
        assert resp.status_code == 403

    # Admin moderation queue groups report under note without exposing full names or emails (minor privacy).
    q = client.get("/api/v1/admin/moderation?view=open", headers={"Authorization": f"Bearer {admin_tok}"})
    assert q.status_code == 200
    body = q.json()
    assert body["counts"]["openReports"] == 1
    assert len(body["items"]) == 1
    assert body["items"][0]["note"]["id"] == note_id
    assert body["items"][0]["note"]["contributorName"] == ""
    assert "contributorEmail" not in body["items"][0]["note"]
    assert body["items"][0]["openReportCount"] == 1
    assert body["items"][0]["reasons"] == ["inappropriate"]
    assert body["items"][0]["reports"][0]["reporterStudentId"] == "24CSE102"
    assert "reporterEmail" not in body["items"][0]["reports"][0]
    assert "reporterName" not in body["items"][0]["reports"][0]

    # Hide note
    hide_res = client.post(
        f"/api/v1/admin/notes/{note_id}/moderate",
        headers={"Authorization": f"Bearer {admin_tok}"},
        json={"action": "hide", "reason": "Under review for irrelevant content"},
    )
    assert hide_res.status_code == 200
    assert hide_res.json()["note"]["visibility"] == "hidden"

    # Normal users see NOTHING of hidden note across library, stats, detail, patch, preview, AI analyze/synthesize
    auth_h = {"Authorization": f"Bearer {author_tok}"}
    assert client.get("/api/v1/notes", headers=auth_h).json()["notes"] == []
    assert client.get("/api/v1/notes/stats", headers=auth_h).json()["stats"]["totalNotes"] == 0
    assert client.get(f"/api/v1/notes/{note_id}", headers=auth_h).status_code == 404
    assert (
        client.patch(f"/api/v1/notes/{note_id}", headers=auth_h, json={"topic": "Hacked"}).status_code
        == 404
    )
    assert client.get(f"/api/v1/notes/{note_id}/preview", headers=auth_h).status_code == 404
    assert client.post("/api/v1/ai/analyze", headers=auth_h, json={"noteId": note_id}).status_code == 404

    # Use a faculty-domain account (@tict.edu.in) granted faculty role to verify hidden notes are excluded from /ai/synthesize too.
    teacher_tok = _mint_id_token(
        priv, project_id=cfg.firebase_project_id, uid="uid_teacher", email="prof@tict.edu.in", name="Prof"
    )
    assert (
        client.post(
            "/api/v1/auth/age-consent",
            headers={"Authorization": f"Bearer {teacher_tok}"},
            json={"ageConfirmed": True},
        ).status_code
        == 200
    )
    assert (
        client.post(
            "/api/v1/admin/roles/grant",
            headers={"Authorization": f"Bearer {admin_tok}"},
            json={
                "userId": "uid_teacher",
                "role": "faculty",
                "scopeType": "subject",
                "scopeValue": "maths",
                "reason": "Assign Maths faculty",
            },
        ).status_code
        == 200
    )
    assert (
        client.post(
            "/api/v1/ai/synthesize",
            headers={"Authorization": f"Bearer {teacher_tok}"},
            json={"subjectId": "maths", "moduleNumber": 1},
        ).status_code
        == 400
    )

    # Admin view-only preview STILL works while note is hidden!
    admin_prev = client.get(
        f"/api/v1/admin/notes/{note_id}/preview",
        headers={"Authorization": f"Bearer {admin_tok}"},
    )
    assert admin_prev.status_code == 200
    assert admin_prev.content.startswith(b"%PDF-1.4")

    # Dismiss report
    dis_res = client.post(
        f"/api/v1/admin/reports/{report_id}/resolve",
        headers={"Authorization": f"Bearer {admin_tok}"},
        json={"action": "dismiss", "resolutionNote": "Checked pages"},
    )
    assert dis_res.status_code == 200
    assert dis_res.json()["report"]["status"] == "dismissed"

    # Hidden queue lists the hidden note even though its report is now dismissed
    hq = client.get("/api/v1/admin/moderation?view=hidden", headers={"Authorization": f"Bearer {admin_tok}"})
    assert hq.status_code == 200
    assert len(hq.json()["items"]) == 1

    # Soft remove requires fresh auth (stale > 30 mins fails)
    stale_admin = _mint_id_token(
        priv,
        project_id=cfg.firebase_project_id,
        uid="uid_admin_1",
        email="admin@tint.edu.in",
        name="Admin",
        auth_time=now - 1900,
    )
    stale_rm = client.post(
        f"/api/v1/admin/notes/{note_id}/moderate",
        headers={"Authorization": f"Bearer {stale_admin}"},
        json={"action": "remove", "reason": "Confirmed junk upload"},
    )
    assert stale_rm.status_code == 403

    # Fresh soft remove succeeds, then restore brings it back for normal users
    rm = client.post(
        f"/api/v1/admin/notes/{note_id}/moderate",
        headers={"Authorization": f"Bearer {admin_tok}"},
        json={"action": "remove", "reason": "Confirmed junk upload"},
    )
    assert rm.status_code == 200
    assert rm.json()["note"]["visibility"] == "removed"
    assert client.get(f"/api/v1/notes/{note_id}/preview", headers=auth_h).status_code == 404

    res_restore = client.post(
        f"/api/v1/admin/notes/{note_id}/moderate",
        headers={"Authorization": f"Bearer {admin_tok}"},
        json={"action": "restore", "reason": "False alarm"},
    )
    assert res_restore.status_code == 200
    assert res_restore.json()["note"]["visibility"] == "visible"
    assert client.get("/api/v1/notes", headers=auth_h).json()["notes"][0]["id"] == note_id
    assert client.get(f"/api/v1/notes/{note_id}/preview", headers=auth_h).status_code == 200


def test_copyright_takedown_and_permanent_delete_with_storage_failure_handling(
    tmp_path: Path, monkeypatch
) -> None:
    priv, pub = _generate_rsa_pair()
    cfg = _make_settings(tmp_path)
    verifier = FirebaseVerifier(cfg.firebase_project_id, fixed_keys={"test-kid": pub})
    app = app_main.create_app(cfg, verifier=verifier)
    client = TestClient(app)

    now = int(datetime.now(timezone.utc).timestamp())
    author_tok = _mint_id_token(
        priv, project_id=cfg.firebase_project_id, uid="uid_author", email="author@tint.edu.in", name="Author"
    )
    rep_tok = _mint_id_token(
        priv, project_id=cfg.firebase_project_id, uid="uid_rep", email="rep@tint.edu.in", name="Reporter"
    )
    stale_admin_tok = _mint_id_token(
        priv,
        project_id=cfg.firebase_project_id,
        uid="uid_admin_1",
        email="admin@tint.edu.in",
        name="Admin",
        auth_time=now - 2400,
    )
    fresh_admin_tok = _mint_id_token(
        priv,
        project_id=cfg.firebase_project_id,
        uid="uid_admin_1",
        email="admin@tint.edu.in",
        name="Admin",
        auth_time=now,
    )

    _onboard_student(client, author_tok, full_name="Author", student_id="24CSE301")
    _onboard_student(client, rep_tok, full_name="Reporter", student_id="24CSE302")
    note = _upload_note(client, author_tok, topic="Copyrighted Textbook")
    note_id = note["id"]

    client.post(
        f"/api/v1/notes/{note_id}/report",
        headers={"Authorization": f"Bearer {rep_tok}"},
        json={"reason": "copyright", "details": "Scanned textbook chapters"},
    )

    # Stale admin blocked on takedown
    assert (
        client.post(
            f"/api/v1/admin/notes/{note_id}/takedown",
            headers={"Authorization": f"Bearer {stale_admin_tok}"},
            json={
                "claimantName": "Acme Publishing",
                "claimantContact": "legal@acme.example",
                "reason": "Full textbook scan",
            },
        ).status_code
        == 403
    )

    # Fresh admin takedown hides note immediately & resolves open report, without claimant PII in audit_log
    td = client.post(
        f"/api/v1/admin/notes/{note_id}/takedown",
        headers={"Authorization": f"Bearer {fresh_admin_tok}"},
        json={
            "claimantName": "Acme Publishing",
            "claimantContact": "legal@acme.example",
            "reason": "Full textbook scan",
        },
    )
    assert td.status_code == 200
    assert td.json()["note"]["visibility"] == "hidden"
    assert "Acme Publishing" in td.json()["note"]["hiddenReason"]
    assert client.get("/api/v1/notes", headers={"Authorization": f"Bearer {author_tok}"}).json()["notes"] == []

    db = Database(cfg.data_dir)
    with db.connect() as conn:
        audits = conn.execute(
            "SELECT action, reason FROM audit_log WHERE target_id = ?", (note_id,)
        ).fetchall()
        assert len(audits) == 1
        assert audits[0]["action"] == "note_copyright_takedown"
        assert "Acme Publishing" not in audits[0]["reason"]
        assert "legal@acme.example" not in audits[0]["reason"]
        open_count = conn.execute(
            "SELECT COUNT(*) AS cnt FROM reports WHERE note_id = ? AND status = 'open'", (note_id,)
        ).fetchone()["cnt"]
        assert open_count == 0

    # Permanent delete requires explicit confirmation AND fresh auth
    assert (
        client.delete(
            f"/api/v1/admin/notes/{note_id}",
            headers={"Authorization": f"Bearer {fresh_admin_tok}"},
        ).status_code
        == 400
    )
    assert (
        client.delete(
            f"/api/v1/admin/notes/{note_id}?confirm=PERMANENT_DELETE",
            headers={"Authorization": f"Bearer {stale_admin_tok}"},
        ).status_code
        == 403
    )

    # Storage failure must fail honestly (502) and preserve the DB row + PDF
    def failing_delete(_cfg, _rel_path: str) -> None:
        raise RuntimeError("HF bucket offline")

    monkeypatch.setattr(app_main, "delete_note_pdf", failing_delete)
    fail_del = client.delete(
        f"/api/v1/admin/notes/{note_id}?confirm=PERMANENT_DELETE&reason=Copyright+takedown+cleanup&reasonCategory=copyright_illegal&secondConfirm=CONFIRM_IMMEDIATE_DELETE",
        headers={"Authorization": f"Bearer {fresh_admin_tok}"},
    )
    assert fail_del.status_code == 502

    with db.connect() as conn:
        still_there = conn.execute(
            "SELECT storage_rel_path FROM notes WHERE id = ?", (note_id,)
        ).fetchone()
        assert still_there is not None
        rel_path = still_there["storage_rel_path"]
        assert (cfg.uploads_dir / rel_path).exists()

    # Retry succeeds once storage is healthy, removes file + DB rows + logs permanent delete
    monkeypatch.undo()
    ok_del = client.delete(
        f"/api/v1/admin/notes/{note_id}?confirm=PERMANENT_DELETE&reason=Copyright+takedown+cleanup&reasonCategory=copyright_illegal&secondConfirm=CONFIRM_IMMEDIATE_DELETE",
        headers={"Authorization": f"Bearer {fresh_admin_tok}"},
    )
    assert ok_del.status_code == 200
    assert not (cfg.uploads_dir / rel_path).exists()
    with db.connect() as conn:
        assert conn.execute("SELECT id FROM notes WHERE id = ?", (note_id,)).fetchone() is None
        assert conn.execute("SELECT id FROM reports WHERE note_id = ?", (note_id,)).fetchall() == []
        last_audit = conn.execute(
            "SELECT action FROM audit_log WHERE target_id = ? ORDER BY created_at DESC LIMIT 1",
            (note_id,),
        ).fetchone()
        assert last_audit["action"] == "note_permanent_delete"


def test_account_deletion_removes_user_reports_only(tmp_path: Path) -> None:
    priv, pub = _generate_rsa_pair()
    cfg = _make_settings(tmp_path)
    verifier = FirebaseVerifier(cfg.firebase_project_id, fixed_keys={"test-kid": pub})

    async def fake_deleter(_cfg, _uid: str, _tok: str) -> None:
        return None

    app = app_main.create_app(cfg, verifier=verifier, firebase_deleter=fake_deleter)
    client = TestClient(app)

    alice_tok = _mint_id_token(
        priv, project_id=cfg.firebase_project_id, uid="uid_alice", email="alice@tint.edu.in", name="Alice"
    )
    bob_tok = _mint_id_token(
        priv, project_id=cfg.firebase_project_id, uid="uid_bob", email="bob@tint.edu.in", name="Bob"
    )
    carol_tok = _mint_id_token(
        priv, project_id=cfg.firebase_project_id, uid="uid_carol", email="carol@tint.edu.in", name="Carol"
    )
    _onboard_student(client, alice_tok, full_name="Alice", student_id="24CSE501")
    _onboard_student(client, bob_tok, full_name="Bob", student_id="24CSE502")
    _onboard_student(client, carol_tok, full_name="Carol", student_id="24CSE503")

    bob_note = _upload_note(client, bob_note_tok := bob_tok, topic="Bob Note")
    alice_note = _upload_note(client, alice_tok, topic="Alice Note")

    # Alice reports Bob's note; Carol reports Alice's note; Carol reports Bob's note (unrelated to Alice)
    assert (
        client.post(
            f"/api/v1/notes/{bob_note['id']}/report",
            headers={"Authorization": f"Bearer {alice_tok}"},
            json={"reason": "spam"},
        ).status_code
        == 201
    )
    assert (
        client.post(
            f"/api/v1/notes/{alice_note['id']}/report",
            headers={"Authorization": f"Bearer {carol_tok}"},
            json={"reason": "wrong/misleading"},
        ).status_code
        == 201
    )
    assert (
        client.post(
            f"/api/v1/notes/{bob_note['id']}/report",
            headers={"Authorization": f"Bearer {carol_tok}"},
            json={"reason": "other", "details": "keep this report"},
        ).status_code
        == 201
    )

    assert client.delete("/api/v1/account", headers={"Authorization": f"Bearer {alice_tok}"}).status_code == 200

    db = Database(cfg.data_dir)
    with db.connect() as conn:
        remaining = conn.execute("SELECT note_id, reporter_user_id FROM reports").fetchall()
        assert len(remaining) == 1
        assert remaining[0]["note_id"] == bob_note["id"]
        assert remaining[0]["reporter_user_id"] == "uid_carol"

