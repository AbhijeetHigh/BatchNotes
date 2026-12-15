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


def _sample_pdf(label: str) -> bytes:
    return f"%PDF-1.4\n1 0 obj <<>> endobj\n% Sample: {label}\n%%EOF\n".encode("utf-8")


def _upload_note(
    client: TestClient,
    token: str,
    *,
    topic: str,
    subject_id: str = "maths",
    section: str = "CSE 1",
    spoof_role: str | None = None,
) -> dict:
    data = {"subjectId": subject_id, "moduleNumber": "1", "topic": topic, "section": section}
    if spoof_role is not None:
        data["uploadedAsRole"] = spoof_role
    res = client.post(
        "/api/v1/notes",
        headers={"Authorization": f"Bearer {token}"},
        data=data,
        files={"file": ("note.pdf", _sample_pdf(topic), "application/pdf")},
    )
    assert res.status_code == 201, res.text
    return res.json()["note"]


def test_upload_role_snapshot_ignores_client_spoof_and_allows_super_admin_correction(tmp_path: Path) -> None:
    priv, pub = _generate_rsa_pair()
    cfg = _make_settings(tmp_path)
    verifier = FirebaseVerifier(cfg.firebase_project_id, fixed_keys={"test-kid": pub})
    app = app_main.create_app(cfg, verifier=verifier)
    client = TestClient(app)

    now_dt = datetime.now(timezone.utc)
    now_ts = int(now_dt.timestamp())
    future_iso = (now_dt + timedelta(days=30)).isoformat().replace("+00:00", "Z")

    super_tok = _mint_id_token(priv, project_id=cfg.firebase_project_id, uid="uid_super_1", email="admin@tint.edu.in", name="Admin", auth_time=now_ts)
    student_tok = _mint_id_token(priv, project_id=cfg.firebase_project_id, uid="uid_stud", email="s1@tint.edu.in", name="Student Hidden", auth_time=now_ts)
    cr_tok = _mint_id_token(priv, project_id=cfg.firebase_project_id, uid="uid_cr", email="cr@tint.edu.in", name="CR Hidden", auth_time=now_ts)
    fac_tok = _mint_id_token(priv, project_id=cfg.firebase_project_id, uid="uid_fac", email="prof.alpha@tict.edu.in", name="Prof Alpha", auth_time=now_ts)

    _onboard_student(client, student_tok, name="Student Hidden", student_id="24CSE101", section="CSE 1")
    _onboard_student(client, cr_tok, name="CR Hidden", student_id="24CSE102", section="CSE 1")
    assert client.post("/api/v1/auth/age-consent", headers={"Authorization": f"Bearer {fac_tok}"}, json={"ageConfirmed": True}).status_code == 200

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

    # Client spoofing uploadedAsRole='faculty' as a student is completely ignored.
    s_note = _upload_note(client, student_tok, topic="Spoof Attempt", spoof_role="faculty")
    cr_note = _upload_note(client, cr_tok, topic="CR Limits", spoof_role="faculty")
    f_note = _upload_note(client, fac_tok, topic="Faculty Calculus")

    assert s_note["uploadedAsRole"] == "student"
    assert s_note["roleTier"] == 1
    assert s_note["contributorName"] == ""
    assert cr_note["uploadedAsRole"] == "cr"
    assert cr_note["roleTier"] == 2
    assert cr_note["contributorName"] == ""
    assert f_note["uploadedAsRole"] == "faculty"
    assert f_note["roleTier"] == 3
    assert f_note["contributorName"] == ""  # SHOW_FACULTY_NAME defaults to False

    # Revoking CR later preserves snapshot on cr_note, while new uploads get 'student'.
    assert client.post(
        "/api/v1/admin/roles/revoke",
        headers={"Authorization": f"Bearer {super_tok}"},
        json={"userId": "uid_cr", "reason": "Term ended"},
    ).status_code == 200
    after_revoke_note = _upload_note(client, cr_tok, topic="After Revoke")
    assert after_revoke_note["uploadedAsRole"] == "student"
    assert client.get(f"/api/v1/notes/{cr_note['id']}", headers={"Authorization": f"Bearer {student_tok}"}).json()["note"]["uploadedAsRole"] == "cr"

    # Non-super_admin cannot correct role labels; super_admin can correct s_note -> faculty.
    assert client.patch(
        f"/api/v1/admin/notes/{s_note['id']}/role-label",
        headers={"Authorization": f"Bearer {fac_tok}"},
        json={"uploadedAsRole": "faculty"},
    ).status_code == 403

    corr = client.patch(
        f"/api/v1/admin/notes/{s_note['id']}/role-label",
        headers={"Authorization": f"Bearer {super_tok}"},
        json={"uploadedAsRole": "faculty", "reason": "Verified official course pack"},
    )
    assert corr.status_code == 200
    assert corr.json()["note"]["uploadedAsRole"] == "faculty"
    assert corr.json()["note"]["roleTier"] == 3


def test_show_faculty_name_flag_hides_student_cr_names_and_controls_faculty_name(tmp_path: Path) -> None:
    priv, pub = _generate_rsa_pair()
    cfg = _make_settings(tmp_path, show_faculty_name=True)
    verifier = FirebaseVerifier(cfg.firebase_project_id, fixed_keys={"test-kid": pub})
    app = app_main.create_app(cfg, verifier=verifier)
    client = TestClient(app)

    now_dt = datetime.now(timezone.utc)
    now_ts = int(now_dt.timestamp())
    future_iso = (now_dt + timedelta(days=30)).isoformat().replace("+00:00", "Z")

    super_tok = _mint_id_token(priv, project_id=cfg.firebase_project_id, uid="uid_super_1", email="admin@tint.edu.in", name="Admin", auth_time=now_ts)
    stud_tok = _mint_id_token(priv, project_id=cfg.firebase_project_id, uid="uid_stud", email="s1@tint.edu.in", name="Minor Student", auth_time=now_ts)
    cr_tok = _mint_id_token(priv, project_id=cfg.firebase_project_id, uid="uid_cr", email="cr@tint.edu.in", name="Minor CR", auth_time=now_ts)
    fac_tok = _mint_id_token(priv, project_id=cfg.firebase_project_id, uid="uid_fac", email="prof.beta@tict.edu.in", name="Prof Beta", auth_time=now_ts)

    _onboard_student(client, stud_tok, name="Minor Student", student_id="24CSE101", section="CSE 1")
    _onboard_student(client, cr_tok, name="Minor CR", student_id="24CSE102", section="CSE 1")
    assert client.post("/api/v1/auth/age-consent", headers={"Authorization": f"Bearer {fac_tok}"}, json={"ageConfirmed": True}).status_code == 200

    assert client.post(
        "/api/v1/admin/roles/grant",
        headers={"Authorization": f"Bearer {super_tok}"},
        json={"userId": "uid_cr", "role": "cr", "scopeType": "section", "scopeValue": "CSE 1", "expiresAt": future_iso},
    ).status_code == 200
    assert client.post(
        "/api/v1/admin/roles/grant",
        headers={"Authorization": f"Bearer {super_tok}"},
        json={"userId": "uid_fac", "role": "faculty", "scopeType": "subject", "scopeValue": "maths"},
    ).status_code == 200

    s_note = _upload_note(client, stud_tok, topic="Student Matrices")
    cr_note = _upload_note(client, cr_tok, topic="CR Determinants")
    f_note = _upload_note(client, fac_tok, topic="Faculty Vectors")

    assert s_note["contributorName"] == ""
    assert cr_note["contributorName"] == ""
    assert f_note["contributorName"] == "Prof Beta"

    # Student full names are never searchable via ?query= either.
    search_minor = client.get("/api/v1/notes?query=Minor+Student", headers={"Authorization": f"Bearer {stud_tok}"}).json()["notes"]
    assert search_minor == []


def test_library_server_side_sorting_helpful_votes_pagination_and_index(tmp_path: Path) -> None:
    priv, pub = _generate_rsa_pair()
    cfg = _make_settings(tmp_path)
    verifier = FirebaseVerifier(cfg.firebase_project_id, fixed_keys={"test-kid": pub})
    app = app_main.create_app(cfg, verifier=verifier)
    client = TestClient(app)

    now_dt = datetime.now(timezone.utc)
    now_ts = int(now_dt.timestamp())
    future_iso = (now_dt + timedelta(days=30)).isoformat().replace("+00:00", "Z")

    super_tok = _mint_id_token(priv, project_id=cfg.firebase_project_id, uid="uid_super_1", email="admin@tint.edu.in", name="Admin", auth_time=now_ts)
    s1_tok = _mint_id_token(priv, project_id=cfg.firebase_project_id, uid="uid_s1", email="s1@tint.edu.in", name="Student One", auth_time=now_ts)
    s2_tok = _mint_id_token(priv, project_id=cfg.firebase_project_id, uid="uid_s2", email="s2@tint.edu.in", name="Student Two", auth_time=now_ts)
    cr_tok = _mint_id_token(priv, project_id=cfg.firebase_project_id, uid="uid_cr", email="cr@tint.edu.in", name="CR", auth_time=now_ts)
    fac_tok = _mint_id_token(priv, project_id=cfg.firebase_project_id, uid="uid_fac", email="prof@tict.edu.in", name="Prof", auth_time=now_ts)

    _onboard_student(client, s1_tok, name="Student One", student_id="24CSE101", section="CSE 1")
    _onboard_student(client, s2_tok, name="Student Two", student_id="24CSE102", section="CSE 2")
    _onboard_student(client, cr_tok, name="CR", student_id="24CSE103", section="CSE 1")
    assert client.post("/api/v1/auth/age-consent", headers={"Authorization": f"Bearer {fac_tok}"}, json={"ageConfirmed": True}).status_code == 200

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

    # Upload order: Faculty (oldest), then CR, then Student 1, then Student 2 (newest), plus hidden Student note
    n_fac = _upload_note(client, fac_tok, topic="Fac Note")
    n_cr = _upload_note(client, cr_tok, topic="CR Note")
    n_s1 = _upload_note(client, s1_tok, topic="Student Popular")
    n_s2 = _upload_note(client, s2_tok, topic="Student Newest", section="CSE 2")
    n_hidden = _upload_note(client, s1_tok, topic="Hidden Note")

    # Give Student 1's note 2 helpful votes and CR's note 1 helpful vote; self-vote rejected 403.
    assert client.post(f"/api/v1/notes/{n_s1['id']}/helpful", headers={"Authorization": f"Bearer {s1_tok}"}).status_code == 403
    assert client.post(f"/api/v1/notes/{n_s1['id']}/helpful", headers={"Authorization": f"Bearer {s2_tok}"}).json()["helpfulCount"] == 1
    assert client.post(f"/api/v1/notes/{n_s1['id']}/helpful", headers={"Authorization": f"Bearer {cr_tok}"}).json()["helpfulCount"] == 2
    assert client.post(f"/api/v1/notes/{n_cr['id']}/helpful", headers={"Authorization": f"Bearer {s1_tok}"}).json()["helpfulCount"] == 1

    # Hide n_hidden so it never shows up in library or votes.
    assert client.post(
        f"/api/v1/admin/notes/{n_hidden['id']}/moderate",
        headers={"Authorization": f"Bearer {super_tok}"},
        json={"action": "hide", "reason": "Hidden check"},
    ).status_code == 200

    # Recommended (default): tier desc (Faculty > CR > Student), then helpfulness desc, then newest
    rec = client.get("/api/v1/notes?subjectId=maths", headers={"Authorization": f"Bearer {s1_tok}"}).json()
    assert rec["sort"] == "recommended"
    assert [n["id"] for n in rec["notes"]] == [n_fac["id"], n_cr["id"], n_s1["id"], n_s2["id"]]
    assert n_hidden["id"] not in [n["id"] for n in rec["notes"]]

    # Newest: strictly newest first regardless of tier
    newest = client.get("/api/v1/notes?subjectId=maths&sort=newest", headers={"Authorization": f"Bearer {s1_tok}"}).json()
    assert [n["id"] for n in newest["notes"]] == [n_s2["id"], n_s1["id"], n_cr["id"], n_fac["id"]]

    # Most helpful: strictly helpfulCount desc (n_s1=2 > n_cr=1 > n_s2=0, n_fac=0 newest first)
    helpful = client.get("/api/v1/notes?subjectId=maths&sort=helpful", headers={"Authorization": f"Bearer {s1_tok}"}).json()
    assert [n["id"] for n in helpful["notes"]] == [n_s1["id"], n_cr["id"], n_s2["id"], n_fac["id"]]
    assert helpful["notes"][0]["userHasVoted"] is False  # s1 didn't vote own note
    assert helpful["notes"][1]["userHasVoted"] is True   # s1 voted n_cr

    # Stable server-side pagination (page 1 + page 2, limit=2 -> exact full set, no overlap)
    p1 = client.get("/api/v1/notes?subjectId=maths&sort=recommended&page=1&limit=2", headers={"Authorization": f"Bearer {s1_tok}"}).json()
    p2 = client.get("/api/v1/notes?subjectId=maths&sort=recommended&page=2&limit=2", headers={"Authorization": f"Bearer {s1_tok}"}).json()
    assert p1["total"] == 4
    assert p1["totalPages"] == 2
    assert [n["id"] for n in p1["notes"]] == [n_fac["id"], n_cr["id"]]
    assert [n["id"] for n in p2["notes"]] == [n_s1["id"], n_s2["id"]]

    # SQLite index exists and query planner uses index rather than unindexed full table sort when unfiltered by search text.
    db: Database = app.state.database
    with db.connect() as conn:
        plan = conn.execute(
            """
            EXPLAIN QUERY PLAN
            SELECT * FROM notes
            WHERE visibility = 'visible' AND subject_id = 'maths'
            ORDER BY role_tier DESC, helpful_count DESC, created_at DESC, id DESC
            LIMIT 20 OFFSET 0
            """
        ).fetchall()
        plan_text = " ".join(str(tuple(row)) for row in plan)
        assert "idx_notes_" in plan_text
        assert "USE TEMP B-TREE FOR ORDER BY" not in plan_text
