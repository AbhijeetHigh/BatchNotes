from __future__ import annotations

from datetime import datetime, timedelta, timezone
from pathlib import Path
import time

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
        show_faculty_name=False,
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


def _upload_note(
    client: TestClient,
    token: str,
    *,
    topic: str,
    subject_id: str = "maths",
    section: str = "CSE 1",
) -> dict:
    res = client.post(
        "/api/v1/notes",
        headers={"Authorization": f"Bearer {token}"},
        data={"subjectId": subject_id, "moduleNumber": "1", "topic": topic, "section": section},
        files={"file": ("note.pdf", _sample_pdf(topic), "application/pdf")},
    )
    assert res.status_code == 201, res.text
    return res.json()["note"]


def test_report_submission_rules_duplicate_across_cr_states_and_rate_limit(tmp_path: Path) -> None:
    priv, pub = _generate_rsa_pair()
    cfg = _make_settings(tmp_path, report_rate_limit=3, report_rate_window_seconds=3600)
    verifier = FirebaseVerifier(cfg.firebase_project_id, fixed_keys={"test-kid": pub})
    client = TestClient(app_main.create_app(cfg, verifier=verifier))

    now_dt = datetime.now(timezone.utc)
    now_ts = int(now_dt.timestamp())
    future_iso = (now_dt + timedelta(days=30)).isoformat().replace("+00:00", "Z")

    super_tok = _mint_id_token(priv, project_id=cfg.firebase_project_id, uid="uid_super_1", email="admin@tint.edu.in", name="Admin One", auth_time=now_ts)
    author_tok = _mint_id_token(priv, project_id=cfg.firebase_project_id, uid="uid_author", email="author@tint.edu.in", name="Author One", auth_time=now_ts)
    rep1_tok = _mint_id_token(priv, project_id=cfg.firebase_project_id, uid="uid_rep_one", email="rep1@tint.edu.in", name="Reporter One", auth_time=now_ts)
    rep2_tok = _mint_id_token(priv, project_id=cfg.firebase_project_id, uid="uid_rep_two", email="rep2@tint.edu.in", name="Reporter Two", auth_time=now_ts)
    rep_limit_tok = _mint_id_token(priv, project_id=cfg.firebase_project_id, uid="uid_rep_limit", email="replim@tint.edu.in", name="Reporter Limit", auth_time=now_ts)
    cr_tok = _mint_id_token(priv, project_id=cfg.firebase_project_id, uid="uid_cr_one", email="cr1@tint.edu.in", name="CR Alice", auth_time=now_ts)

    _onboard_student(client, author_tok, name="Author One", student_id="24100101", section="CSE 1")
    _onboard_student(client, rep1_tok, name="Reporter One", student_id="24100102", section="CSE 1")
    _onboard_student(client, rep2_tok, name="Reporter Two", student_id="24100103", section="CSE 1")
    _onboard_student(client, rep_limit_tok, name="Reporter Limit", student_id="24100104", section="CSE 1")
    _onboard_student(client, cr_tok, name="CR Alice", student_id="24100105", section="CSE 1")

    assert client.post(
        "/api/v1/admin/roles/grant",
        headers={"Authorization": f"Bearer {super_tok}"},
        json={"userId": "uid_cr_one", "role": "cr", "scopeType": "section", "scopeValue": "CSE 1", "expiresAt": future_iso},
    ).status_code == 200

    n1 = _upload_note(client, author_tok, topic="Matrices Lecture", section="CSE 1")
    n2 = _upload_note(client, author_tok, topic="Determinants Lecture", section="CSE 1")
    n3 = _upload_note(client, author_tok, topic="Eigenvalues Lecture", section="CSE 1")

    # Self-report is blocked.
    assert client.post(
        f"/api/v1/notes/{n1['id']}/report",
        headers={"Authorization": f"Bearer {author_tok}"},
        json={"reason": "spam", "details": "testing self report"},
    ).status_code == 403

    # Invalid reason is rejected (test with rep2 so rep1 keeps full quota for duplicate tests).
    assert client.post(
        f"/api/v1/notes/{n1['id']}/report",
        headers={"Authorization": f"Bearer {rep2_tok}"},
        json={"reason": "made_up_reason", "details": ""},
    ).status_code == 400

    # Reporter 1 reports n1 -> open.
    r1 = client.post(
        f"/api/v1/notes/{n1['id']}/report",
        headers={"Authorization": f"Bearer {rep1_tok}"},
        json={"reason": "wrong/misleading", "details": "Missing theorem assumptions"},
    )
    assert r1.status_code == 201, r1.text
    rep1_id = r1.json()["report"]["id"]
    assert r1.json()["report"]["status"] == "open"

    # Duplicate while open -> 409.
    assert client.post(
        f"/api/v1/notes/{n1['id']}/report",
        headers={"Authorization": f"Bearer {rep1_tok}"},
        json={"reason": "spam", "details": "again"},
    ).status_code == 409

    # CR confirms r1 -> cr_confirmed. Duplicate by Reporter 1 still blocked with 409.
    assert client.post(
        f"/api/v1/moderation/reports/{rep1_id}/cr-review",
        headers={"Authorization": f"Bearer {cr_tok}"},
        json={"action": "confirm", "reason": "Verified theorem proof is incomplete"},
    ).status_code == 200
    assert client.post(
        f"/api/v1/notes/{n1['id']}/report",
        headers={"Authorization": f"Bearer {rep1_tok}"},
        json={"reason": "spam", "details": "still open upstream"},
    ).status_code == 409

    # Reporter 2 reports n2 -> CR rejects -> duplicate by Reporter 2 still blocked with 409.
    r2 = client.post(
        f"/api/v1/notes/{n2['id']}/report",
        headers={"Authorization": f"Bearer {rep2_tok}"},
        json={"reason": "inappropriate", "details": "Looks fine actually"},
    )
    assert r2.status_code == 201
    rep2_id = r2.json()["report"]["id"]
    assert client.post(
        f"/api/v1/moderation/reports/{rep2_id}/cr-review",
        headers={"Authorization": f"Bearer {cr_tok}"},
        json={"action": "reject", "reason": "Checked PDF and content matches module"},
    ).status_code == 200
    assert client.post(
        f"/api/v1/notes/{n2['id']}/report",
        headers={"Authorization": f"Bearer {rep2_tok}"},
        json={"reason": "spam", "details": "duplicate while cr_rejected"},
    ).status_code == 409

    # Rate limit enforcement (report_rate_limit=3).
    assert client.post(
        f"/api/v1/notes/{n1['id']}/report",
        headers={"Authorization": f"Bearer {rep_limit_tok}"},
        json={"reason": "spam", "details": "1"},
    ).status_code == 201
    assert client.post(
        f"/api/v1/notes/{n2['id']}/report",
        headers={"Authorization": f"Bearer {rep_limit_tok}"},
        json={"reason": "spam", "details": "2"},
    ).status_code == 201
    assert client.post(
        f"/api/v1/notes/{n3['id']}/report",
        headers={"Authorization": f"Bearer {rep_limit_tok}"},
        json={"reason": "spam", "details": "3"},
    ).status_code == 201
    assert client.post(
        f"/api/v1/notes/{n1['id']}/report",
        headers={"Authorization": f"Bearer {rep_limit_tok}"},
        json={"reason": "spam", "details": "4 over limit"},
    ).status_code == 429


def test_cr_review_scope_and_restrictions(tmp_path: Path) -> None:
    priv, pub = _generate_rsa_pair()
    cfg = _make_settings(tmp_path)
    verifier = FirebaseVerifier(cfg.firebase_project_id, fixed_keys={"test-kid": pub})
    client = TestClient(app_main.create_app(cfg, verifier=verifier))

    now_dt = datetime.now(timezone.utc)
    now_ts = int(now_dt.timestamp())
    future_iso = (now_dt + timedelta(days=30)).isoformat().replace("+00:00", "Z")

    super_tok = _mint_id_token(priv, project_id=cfg.firebase_project_id, uid="uid_super_1", email="admin@tint.edu.in", name="Admin One", auth_time=now_ts)
    s1_tok = _mint_id_token(priv, project_id=cfg.firebase_project_id, uid="uid_s1", email="s1@tint.edu.in", name="Student One", auth_time=now_ts)
    s2_tok = _mint_id_token(priv, project_id=cfg.firebase_project_id, uid="uid_s2", email="s2@tint.edu.in", name="Student Two", auth_time=now_ts)
    cr1_tok = _mint_id_token(priv, project_id=cfg.firebase_project_id, uid="uid_cr_s1", email="cr_s1@tint.edu.in", name="CR Section One", auth_time=now_ts)

    _onboard_student(client, s1_tok, name="Student One", student_id="24100201", section="CSE 1")
    _onboard_student(client, s2_tok, name="Student Two", student_id="24100202", section="CSE 2")
    _onboard_student(client, cr1_tok, name="CR Section One", student_id="24100203", section="CSE 1")

    assert client.post(
        "/api/v1/admin/roles/grant",
        headers={"Authorization": f"Bearer {super_tok}"},
        json={"userId": "uid_cr_s1", "role": "cr", "scopeType": "section", "scopeValue": "CSE 1", "expiresAt": future_iso},
    ).status_code == 200

    note_s1 = _upload_note(client, s1_tok, topic="Section One Optics", section="CSE 1")
    note_s2 = _upload_note(client, s2_tok, topic="Section Two Optics", section="CSE 2")
    note_cr_own = _upload_note(client, cr1_tok, topic="CR Own Notes", section="CSE 1")

    rep_s1 = client.post(
        f"/api/v1/notes/{note_s1['id']}/report",
        headers={"Authorization": f"Bearer {s2_tok}"},
        json={"reason": "copyright", "details": "Scanned textbook pages"},
    ).json()["report"]
    rep_s2 = client.post(
        f"/api/v1/notes/{note_s2['id']}/report",
        headers={"Authorization": f"Bearer {s1_tok}"},
        json={"reason": "spam", "details": "Blank pages"},
    ).json()["report"]
    rep_cr_own = client.post(
        f"/api/v1/notes/{note_cr_own['id']}/report",
        headers={"Authorization": f"Bearer {s2_tok}"},
        json={"reason": "wrong/misleading", "details": "Outdated syllabus"},
    ).json()["report"]
    rep_reported_by_cr = client.post(
        f"/api/v1/notes/{note_s1['id']}/report",
        headers={"Authorization": f"Bearer {cr1_tok}"},
        json={"reason": "other", "details": "Also wrong units"},
    ).json()["report"]

    # Normal student has no access to moderation summary or queue.
    assert client.get("/api/v1/moderation/summary", headers={"Authorization": f"Bearer {s1_tok}"}).status_code == 403
    assert client.get("/api/v1/moderation/queue?view=open", headers={"Authorization": f"Bearer {s1_tok}"}).status_code == 403

    # CR queue only includes note_s1 (excludes CSE 2 note_s2 and own note_cr_own).
    cr_queue = client.get("/api/v1/moderation/queue?view=open", headers={"Authorization": f"Bearer {cr1_tok}"})
    assert cr_queue.status_code == 200, cr_queue.text
    queued_ids = [item["note"]["id"] for item in cr_queue.json()["items"]]
    assert queued_ids == [note_s1["id"]]

    # CR cannot inspect hidden/contests/all tabs or privileged PDF preview.
    for view in ("hidden", "contests", "all"):
        assert client.get(f"/api/v1/moderation/queue?view={view}", headers={"Authorization": f"Bearer {cr1_tok}"}).status_code == 403
    assert client.get(f"/api/v1/moderation/notes/{note_s1['id']}/preview", headers={"Authorization": f"Bearer {cr1_tok}"}).status_code == 403

    # CR requires short reason >= 3 chars.
    assert client.post(
        f"/api/v1/moderation/reports/{rep_s1['id']}/cr-review",
        headers={"Authorization": f"Bearer {cr1_tok}"},
        json={"action": "confirm", "reason": "ok"},
    ).status_code == 400

    # CR cannot confirm/reject out-of-scope report, own-note report, or own report.
    assert client.post(
        f"/api/v1/moderation/reports/{rep_s2['id']}/cr-review",
        headers={"Authorization": f"Bearer {cr1_tok}"},
        json={"action": "confirm", "reason": "Trying out of scope"},
    ).status_code == 403
    assert client.post(
        f"/api/v1/moderation/reports/{rep_cr_own['id']}/cr-review",
        headers={"Authorization": f"Bearer {cr1_tok}"},
        json={"action": "reject", "reason": "Trying own note"},
    ).status_code == 403
    assert client.post(
        f"/api/v1/moderation/reports/{rep_reported_by_cr['id']}/cr-review",
        headers={"Authorization": f"Bearer {cr1_tok}"},
        json={"action": "confirm", "reason": "Trying own report"},
    ).status_code == 403

    # CR cannot hide/remove/dismiss/resolve notes or reports.
    assert client.post(
        f"/api/v1/moderation/reports/{rep_s1['id']}/decision",
        headers={"Authorization": f"Bearer {cr1_tok}"},
        json={"action": "hide", "reason": "CR trying to hide"},
    ).status_code == 403
    assert client.post(
        f"/api/v1/moderation/notes/{note_s1['id']}/moderate",
        headers={"Authorization": f"Bearer {cr1_tok}"},
        json={"action": "hide", "reason": "CR trying to hide directly"},
    ).status_code == 403

    # Valid CR confirm succeeds, and re-reviewing is rejected with 400.
    ok_res = client.post(
        f"/api/v1/moderation/reports/{rep_s1['id']}/cr-review",
        headers={"Authorization": f"Bearer {cr1_tok}"},
        json={"action": "confirm", "reason": "Confirmed textbook scan"},
    )
    assert ok_res.status_code == 200
    assert ok_res.json()["report"]["status"] == "cr_confirmed"
    assert client.post(
        f"/api/v1/moderation/reports/{rep_s1['id']}/cr-review",
        headers={"Authorization": f"Bearer {cr1_tok}"},
        json={"action": "reject", "reason": "Already confirmed"},
    ).status_code == 400


def test_cr_verified_tag_isolated_to_moderator_queue_and_private_notices(tmp_path: Path) -> None:
    priv, pub = _generate_rsa_pair()
    cfg = _make_settings(tmp_path)
    verifier = FirebaseVerifier(cfg.firebase_project_id, fixed_keys={"test-kid": pub})
    client = TestClient(app_main.create_app(cfg, verifier=verifier))

    now_dt = datetime.now(timezone.utc)
    now_ts = int(now_dt.timestamp())
    future_iso = (now_dt + timedelta(days=30)).isoformat().replace("+00:00", "Z")

    super_tok = _mint_id_token(priv, project_id=cfg.firebase_project_id, uid="uid_super_1", email="admin@tint.edu.in", name="Admin One", auth_time=now_ts)
    author_tok = _mint_id_token(priv, project_id=cfg.firebase_project_id, uid="uid_author", email="author@tint.edu.in", name="Author One", auth_time=now_ts)
    other_tok = _mint_id_token(priv, project_id=cfg.firebase_project_id, uid="uid_other", email="other@tint.edu.in", name="Other Student", auth_time=now_ts)
    cr_tok = _mint_id_token(priv, project_id=cfg.firebase_project_id, uid="uid_cr", email="cr@tint.edu.in", name="CR One", auth_time=now_ts)
    fac_tok = _mint_id_token(priv, project_id=cfg.firebase_project_id, uid="uid_fac", email="prof.alpha@tict.edu.in", name="Prof Alpha", auth_time=now_ts)

    _onboard_student(client, author_tok, name="Author One", student_id="24100301", section="CSE 1")
    _onboard_student(client, other_tok, name="Other Student", student_id="24100302", section="CSE 1")
    _onboard_student(client, cr_tok, name="CR One", student_id="24100303", section="CSE 1")
    _confirm_age(client, fac_tok)

    assert client.post(
        "/api/v1/admin/roles/grant",
        headers={"Authorization": f"Bearer {super_tok}"},
        json={"userId": "uid_cr", "role": "cr", "scopeType": "section", "scopeValue": "CSE 1", "expiresAt": future_iso},
    ).status_code == 200
    assert client.post(
        "/api/v1/admin/roles/grant",
        headers={"Authorization": f"Bearer {super_tok}"},
        json={"userId": "uid_fac", "role": "faculty", "scopeType": "global", "scopeValue": "*"},
    ).status_code == 200

    note = _upload_note(client, author_tok, topic="Thermodynamics Basics", section="CSE 1")
    rep = client.post(
        f"/api/v1/notes/{note['id']}/report",
        headers={"Authorization": f"Bearer {other_tok}"},
        json={"reason": "wrong/misleading", "details": "Sign error in entropy formula"},
    ).json()["report"]
    assert client.post(
        f"/api/v1/moderation/reports/{rep['id']}/cr-review",
        headers={"Authorization": f"Bearer {cr_tok}"},
        json={"action": "confirm", "reason": "Confirmed sign error"},
    ).status_code == 200

    # Public library & note detail stay completely visible without exposing CR-verified tags or report counts.
    lib = client.get("/api/v1/notes", headers={"Authorization": f"Bearer {other_tok}"}).json()
    lib_note = next(n for n in lib["notes"] if n["id"] == note["id"])
    assert "crVerified" not in lib_note
    assert "reportCount" not in lib_note

    # Uploader sees ONLY a neutral private under_review notice; no CR-verified label, no reporter details.
    author_notices = client.get("/api/v1/notes/my-notices", headers={"Authorization": f"Bearer {author_tok}"})
    assert author_notices.status_code == 200
    notices = author_notices.json()["notices"]
    assert len(notices) == 1
    assert notices[0]["kind"] == "under_review"
    assert notices[0]["reason"] == "This contribution is under moderation review. It remains visible until a reviewer decides."
    assert "cr" not in notices[0]["reason"].lower()
    assert notices[0]["canContest"] is False
    assert "crVerified" not in notices[0]

    # Unrelated student sees no private notice.
    other_notices = client.get("/api/v1/notes/my-notices", headers={"Authorization": f"Bearer {other_tok}"}).json()["notices"]
    assert other_notices == []

    # Moderator queues (CR and Faculty) DO show CR-verified report flag.
    cr_item = client.get("/api/v1/moderation/queue?view=open", headers={"Authorization": f"Bearer {cr_tok}"}).json()["items"][0]
    fac_item = client.get("/api/v1/moderation/queue?view=open", headers={"Authorization": f"Bearer {fac_tok}"}).json()["items"][0]
    assert cr_item["crVerified"] is True
    assert fac_item["crVerified"] is True
    assert fac_item["crConfirmedCount"] == 1


def test_faculty_queue_ordering_badge_and_independent_decision(tmp_path: Path) -> None:
    priv, pub = _generate_rsa_pair()
    cfg = _make_settings(tmp_path)
    verifier = FirebaseVerifier(cfg.firebase_project_id, fixed_keys={"test-kid": pub})
    client = TestClient(app_main.create_app(cfg, verifier=verifier))

    now_dt = datetime.now(timezone.utc)
    now_ts = int(now_dt.timestamp())
    stale_ts = now_ts - 3600
    future_iso = (now_dt + timedelta(days=30)).isoformat().replace("+00:00", "Z")

    super_tok = _mint_id_token(priv, project_id=cfg.firebase_project_id, uid="uid_super_1", email="admin@tint.edu.in", name="Admin One", auth_time=now_ts)
    author_tok = _mint_id_token(priv, project_id=cfg.firebase_project_id, uid="uid_author", email="author@tint.edu.in", name="Author One", auth_time=now_ts)
    r1_tok = _mint_id_token(priv, project_id=cfg.firebase_project_id, uid="uid_r1", email="r1@tint.edu.in", name="Rep One", auth_time=now_ts)
    r2_tok = _mint_id_token(priv, project_id=cfg.firebase_project_id, uid="uid_r2", email="r2@tint.edu.in", name="Rep Two", auth_time=now_ts)
    cr_tok = _mint_id_token(priv, project_id=cfg.firebase_project_id, uid="uid_cr", email="cr@tint.edu.in", name="CR One", auth_time=now_ts)
    fac_maths_tok = _mint_id_token(priv, project_id=cfg.firebase_project_id, uid="uid_fac_maths", email="prof.maths@tict.edu.in", name="Prof Maths", auth_time=now_ts)
    fac_maths_stale_tok = _mint_id_token(priv, project_id=cfg.firebase_project_id, uid="uid_fac_maths", email="prof.maths@tict.edu.in", name="Prof Maths", auth_time=stale_ts)

    _onboard_student(client, author_tok, name="Author One", student_id="24100401", section="CSE 1")
    _onboard_student(client, r1_tok, name="Rep One", student_id="24100402", section="CSE 1")
    _onboard_student(client, r2_tok, name="Rep Two", student_id="24100403", section="CSE 1")
    _onboard_student(client, cr_tok, name="CR One", student_id="24100404", section="CSE 1")
    _confirm_age(client, fac_maths_tok)

    assert client.post(
        "/api/v1/admin/roles/grant",
        headers={"Authorization": f"Bearer {super_tok}"},
        json={"userId": "uid_cr", "role": "cr", "scopeType": "section", "scopeValue": "CSE 1", "expiresAt": future_iso},
    ).status_code == 200
    assert client.post(
        "/api/v1/admin/roles/grant",
        headers={"Authorization": f"Bearer {super_tok}"},
        json={"userId": "uid_fac_maths", "role": "faculty", "scopeType": "subject", "scopeValue": "maths"},
    ).status_code == 200

    note_old = _upload_note(client, author_tok, topic="Old Open Note", subject_id="maths", section="CSE 1")
    note_newer_same_count = _upload_note(client, author_tok, topic="Newer Open Note", subject_id="maths", section="CSE 1")
    note_many = _upload_note(client, author_tok, topic="High Report Count Note", subject_id="maths", section="CSE 1")
    note_cr = _upload_note(client, author_tok, topic="Newest CR Confirmed Note", subject_id="maths", section="CSE 1")
    note_phys = _upload_note(client, author_tok, topic="Physics Out Of Scope", subject_id="physics", section="CSE 1")

    # Submit chronologically so report timestamps reflect age order cleanly.
    rep_old = client.post(
        f"/api/v1/notes/{note_old['id']}/report",
        headers={"Authorization": f"Bearer {r1_tok}"},
        json={"reason": "spam", "details": "oldest"},
    ).json()["report"]
    time.sleep(0.02)

    client.post(
        f"/api/v1/notes/{note_newer_same_count['id']}/report",
        headers={"Authorization": f"Bearer {r1_tok}"},
        json={"reason": "spam", "details": "newer tie"},
    )
    time.sleep(0.02)

    client.post(
        f"/api/v1/notes/{note_many['id']}/report",
        headers={"Authorization": f"Bearer {r1_tok}"},
        json={"reason": "wrong/misleading", "details": "rep 1"},
    )
    client.post(
        f"/api/v1/notes/{note_many['id']}/report",
        headers={"Authorization": f"Bearer {r2_tok}"},
        json={"reason": "wrong/misleading", "details": "rep 2"},
    )
    time.sleep(0.02)

    rep_cr = client.post(
        f"/api/v1/notes/{note_cr['id']}/report",
        headers={"Authorization": f"Bearer {r1_tok}"},
        json={"reason": "copyright", "details": "textbook scan"},
    ).json()["report"]
    # CR confirms the newest note AND rejects note_old's report!
    assert client.post(
        f"/api/v1/moderation/reports/{rep_cr['id']}/cr-review",
        headers={"Authorization": f"Bearer {cr_tok}"},
        json={"action": "confirm", "reason": "Verified scan"},
    ).status_code == 200
    assert client.post(
        f"/api/v1/moderation/reports/{rep_old['id']}/cr-review",
        headers={"Authorization": f"Bearer {cr_tok}"},
        json={"action": "reject", "reason": "Looks fine to CR"},
    ).status_code == 200

    client.post(
        f"/api/v1/notes/{note_phys['id']}/report",
        headers={"Authorization": f"Bearer {r1_tok}"},
        json={"reason": "spam", "details": "physics report"},
    )

    # Scoped summary for Maths Faculty excludes note_phys.
    summary = client.get("/api/v1/moderation/summary", headers={"Authorization": f"Bearer {fac_maths_tok}"})
    assert summary.status_code == 200
    assert summary.json()["openReports"] == 5
    assert summary.json()["crConfirmedCount"] == 1
    assert summary.json()["badgeCount"] == 5

    # Queue ordering: CR-confirmed -> higher report count -> oldest age; out-of-scope note_phys excluded.
    queue = client.get("/api/v1/moderation/queue?view=open", headers={"Authorization": f"Bearer {fac_maths_tok}"}).json()
    ordered_ids = [item["note"]["id"] for item in queue["items"]]
    assert ordered_ids == [
        note_cr["id"],
        note_many["id"],
        note_old["id"],
        note_newer_same_count["id"],
    ]

    # Maths Faculty can preview maths note, blocked from physics note.
    preview_ok = client.get(f"/api/v1/moderation/notes/{note_cr['id']}/preview", headers={"Authorization": f"Bearer {fac_maths_tok}"})
    assert preview_ok.status_code == 200
    assert preview_ok.content.startswith(b"%PDF-")
    assert client.get(f"/api/v1/moderation/notes/{note_phys['id']}/preview", headers={"Authorization": f"Bearer {fac_maths_tok}"}).status_code == 403

    # Faculty decides regardless of CR input: hide note_old even though CR rejected rep_old!
    dec_hide = client.post(
        f"/api/v1/moderation/reports/{rep_old['id']}/decision",
        headers={"Authorization": f"Bearer {fac_maths_tok}"},
        json={"action": "hide", "reason": "Incorrect worked examples despite CR reject"},
    )
    assert dec_hide.status_code == 200
    assert dec_hide.json()["note"]["visibility"] == "hidden"

    # Hidden note vanishes from normal library & direct student view, and its reports are resolved.
    public_notes = client.get("/api/v1/notes", headers={"Authorization": f"Bearer {r1_tok}"}).json()["notes"]
    assert all(n["id"] != note_old["id"] for n in public_notes)
    assert client.get(f"/api/v1/notes/{note_old['id']}", headers={"Authorization": f"Bearer {r1_tok}"}).status_code == 404

    # Soft 'remove' requires fresh auth_time.
    assert client.post(
        f"/api/v1/moderation/reports/{rep_cr['id']}/decision",
        headers={"Authorization": f"Bearer {fac_maths_stale_tok}"},
        json={"action": "remove", "reason": "Copyright violation"},
    ).status_code == 403

    dec_remove = client.post(
        f"/api/v1/moderation/reports/{rep_cr['id']}/decision",
        headers={"Authorization": f"Bearer {fac_maths_tok}"},
        json={"action": "remove", "reason": "Copyright violation"},
    )
    assert dec_remove.status_code == 200
    assert dec_remove.json()["note"]["visibility"] == "removed"


def test_uploader_contest_flow_faculty_review_and_audit_log(tmp_path: Path) -> None:
    priv, pub = _generate_rsa_pair()
    cfg = _make_settings(tmp_path)
    verifier = FirebaseVerifier(cfg.firebase_project_id, fixed_keys={"test-kid": pub})
    client = TestClient(app_main.create_app(cfg, verifier=verifier))

    now_ts = int(datetime.now(timezone.utc).timestamp())
    super_tok = _mint_id_token(priv, project_id=cfg.firebase_project_id, uid="uid_super_1", email="admin@tint.edu.in", name="Admin One", auth_time=now_ts)
    author_tok = _mint_id_token(priv, project_id=cfg.firebase_project_id, uid="uid_author", email="author@tint.edu.in", name="Author One", auth_time=now_ts)
    other_tok = _mint_id_token(priv, project_id=cfg.firebase_project_id, uid="uid_other", email="other@tint.edu.in", name="Other Student", auth_time=now_ts)
    fac_maths_tok = _mint_id_token(priv, project_id=cfg.firebase_project_id, uid="uid_fac_maths", email="prof.maths@tict.edu.in", name="Prof Maths", auth_time=now_ts)
    fac_phys_tok = _mint_id_token(priv, project_id=cfg.firebase_project_id, uid="uid_fac_phys", email="prof.phys@tict.edu.in", name="Prof Phys", auth_time=now_ts)

    _onboard_student(client, author_tok, name="Author One", student_id="24100501", section="CSE 1")
    _onboard_student(client, other_tok, name="Other Student", student_id="24100502", section="CSE 1")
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

    note_restore = _upload_note(client, author_tok, topic="Vector Calculus Notes", subject_id="maths", section="CSE 1")
    note_uphold = _upload_note(client, author_tok, topic="Second Maths Note", subject_id="maths", section="CSE 1")

    # Hide both notes via faculty moderation.
    for nid, msg in (
        (note_restore["id"], "Needs citation check"),
        (note_uphold["id"], "Duplicate copyrighted sheet"),
    ):
        r = client.post(
            f"/api/v1/moderation/notes/{nid}/moderate",
            headers={"Authorization": f"Bearer {fac_maths_tok}"},
            json={"action": "hide", "reason": msg},
        )
        assert r.status_code == 200

    # Uploader receives reason and contest CTA on my-notices.
    notices = client.get("/api/v1/notes/my-notices", headers={"Authorization": f"Bearer {author_tok}"}).json()["notices"]
    by_id = {n["noteId"]: n for n in notices}
    assert by_id[note_restore["id"]]["kind"] == "moderated"
    assert by_id[note_restore["id"]]["reason"] == "Needs citation check"
    assert by_id[note_restore["id"]]["canContest"] is True

    # Non-owner cannot contest; too-short reason rejected with 400.
    assert client.post(
        f"/api/v1/notes/{note_restore['id']}/contest",
        headers={"Authorization": f"Bearer {other_tok}"},
        json={"reason": "Please restore"},
    ).status_code == 403
    assert client.post(
        f"/api/v1/notes/{note_restore['id']}/contest",
        headers={"Authorization": f"Bearer {author_tok}"},
        json={"reason": "no"},
    ).status_code == 400

    # Valid contest opens review item; duplicate contest fails with 409.
    c1 = client.post(
        f"/api/v1/notes/{note_restore['id']}/contest",
        headers={"Authorization": f"Bearer {author_tok}"},
        json={"reason": "All lecture derivations are my own handwritten class notes."},
    )
    assert c1.status_code == 201, c1.text
    c1_id = c1.json()["contest"]["id"]
    assert client.post(
        f"/api/v1/notes/{note_restore['id']}/contest",
        headers={"Authorization": f"Bearer {author_tok}"},
        json={"reason": "Duplicate contest attempt"},
    ).status_code == 409

    c2 = client.post(
        f"/api/v1/notes/{note_uphold['id']}/contest",
        headers={"Authorization": f"Bearer {author_tok}"},
        json={"reason": "Think this was misclassified."},
    )
    assert c2.status_code == 201
    c2_id = c2.json()["contest"]["id"]

    # Faculty summary badgeCount includes open contests in scope; out-of-scope faculty sees 0 and gets 403 on review.
    maths_sum = client.get("/api/v1/moderation/summary", headers={"Authorization": f"Bearer {fac_maths_tok}"}).json()
    phys_sum = client.get("/api/v1/moderation/summary", headers={"Authorization": f"Bearer {fac_phys_tok}"}).json()
    assert maths_sum["openContests"] == 2
    assert phys_sum["openContests"] == 0
    assert client.post(
        f"/api/v1/moderation/contests/{c1_id}/review",
        headers={"Authorization": f"Bearer {fac_phys_tok}"},
        json={"action": "restore", "reviewNote": "Out of scope"},
    ).status_code == 403

    # Faculty restores c1 -> note becomes visible again.
    res_restore = client.post(
        f"/api/v1/moderation/contests/{c1_id}/review",
        headers={"Authorization": f"Bearer {fac_maths_tok}"},
        json={"action": "restore", "reviewNote": "Handwritten originality verified."},
    )
    assert res_restore.status_code == 200
    assert res_restore.json()["note"]["visibility"] == "visible"
    assert res_restore.json()["contest"]["status"] == "resolved"
    assert client.get(f"/api/v1/notes/{note_restore['id']}", headers={"Authorization": f"Bearer {other_tok}"}).status_code == 200

    # Faculty dismisses c2 -> note stays hidden and canContest becomes False.
    res_dismiss = client.post(
        f"/api/v1/moderation/contests/{c2_id}/review",
        headers={"Authorization": f"Bearer {fac_maths_tok}"},
        json={"action": "dismiss", "reviewNote": "Still matches commercial booklet"},
    )
    assert res_dismiss.status_code == 200
    assert res_dismiss.json()["note"]["visibility"] == "hidden"
    assert res_dismiss.json()["contest"]["status"] == "dismissed"

    updated_notices = client.get("/api/v1/notes/my-notices", headers={"Authorization": f"Bearer {author_tok}"}).json()["notices"]
    assert len(updated_notices) == 1
    assert updated_notices[0]["noteId"] == note_uphold["id"]
    assert updated_notices[0]["canContest"] is False
    assert updated_notices[0]["contest"]["status"] == "dismissed"

    # Dismissing the appeal prevents immediate repeat appeal for the same moderation cycle.
    assert client.post(
        f"/api/v1/notes/{note_uphold['id']}/contest",
        headers={"Authorization": f"Bearer {author_tok}"},
        json={"reason": "Second appeal for same hide"},
    ).status_code == 409

    # Audit log recorded review, decision, and contest actions with actorRole & scope.
    audit_entries = client.get("/api/v1/admin/audit?limit=30", headers={"Authorization": f"Bearer {super_tok}"}).json()["items"]
    actions = {entry["action"] for entry in audit_entries}
    assert {"note_hide", "contest_restore", "contest_dismiss"}.issubset(actions)
    contest_restore_entry = next(e for e in audit_entries if e["action"] == "contest_restore")
    assert contest_restore_entry["actorRole"] == "faculty"
    assert contest_restore_entry["scope"] == "maths"
