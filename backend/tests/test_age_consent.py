from __future__ import annotations

from datetime import datetime, timezone
from pathlib import Path
import sqlite3
import time

from cryptography.hazmat.primitives.asymmetric import rsa
from fastapi.testclient import TestClient
import jwt

from app import main as app_main
from app.auth import FirebaseVerifier
from app.config import MIN_AGE, Settings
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
    )
    if not overrides:
        return base
    return Settings(**{**base.__dict__, **overrides})


def _sample_pdf(label: str) -> bytes:
    return f"%PDF-1.4\n1 0 obj <<>> endobj\n% Sample: {label}\n%%EOF\n".encode("utf-8")


def test_unconfirmed_users_blocked_from_protected_endpoints_until_confirmed(tmp_path: Path) -> None:
    priv, pub = _generate_rsa_pair()
    cfg = _make_settings(tmp_path)
    verifier = FirebaseVerifier(cfg.firebase_project_id, fixed_keys={"test-kid": pub})

    async def fake_deleter(_cfg, _uid: str, _tok: str) -> None:
        return None

    app = app_main.create_app(cfg, verifier=verifier, firebase_deleter=fake_deleter)
    client = TestClient(app)

    # First create one confirmed student who uploads a note to target in read/preview/analyze checks.
    seed_tok = _mint_id_token(
        priv, project_id=cfg.firebase_project_id, uid="uid_seed", email="seed@tint.edu.in", name="Seed User"
    )
    assert (
        client.put(
            "/api/v1/auth/me",
            headers={"Authorization": f"Bearer {seed_tok}"},
            json={"fullName": "Seed User", "studentId": "24CSE900", "section": "CSE 1", "ageConfirmed": True},
        ).status_code
        == 200
    )
    created = client.post(
        "/api/v1/notes",
        headers={"Authorization": f"Bearer {seed_tok}"},
        data={
            "subjectId": "maths",
            "moduleNumber": "1",
            "topic": "Limits and Continuity",
            "section": "CSE 1",
        },
        files={"file": ("limits.pdf", _sample_pdf("limits"), "application/pdf")},
    )
    assert created.status_code == 201
    existing_note_id = created.json()["note"]["id"]

    # New student attempting onboarding without ageConfirmed=True is rejected with 403.
    new_tok = _mint_id_token(
        priv, project_id=cfg.firebase_project_id, uid="uid_new", email="new.user@tint.edu.in", name="New User"
    )
    no_consent_prof = client.put(
        "/api/v1/auth/me",
        headers={"Authorization": f"Bearer {new_tok}"},
        json={"fullName": "New User", "studentId": "24CSE901", "section": "CSE 2", "ageConfirmed": False},
    )
    assert no_consent_prof.status_code == 403

    # Pre-existing completed student row with age_confirmed=0 (migrated legacy account)
    db: Database = app.state.database
    with db.connect() as conn:
        conn.execute(
            """
            INSERT INTO students (id, provider, full_name, email, role, student_id, section, profile_completed, age_confirmed, created_at, updated_at)
            VALUES ('uid_legacy', 'google', 'Legacy Student', 'legacy@tint.edu.in', 'student', '24CSE777', 'CSE 3', 1, 0, '2026-12-01T00:00:00Z', '2026-12-01T00:00:00Z')
            """
        )

    legacy_tok = _mint_id_token(
        priv,
        project_id=cfg.firebase_project_id,
        uid="uid_legacy",
        email="legacy@tint.edu.in",
        name="Legacy Student",
    )
    legacy_headers = {"Authorization": f"Bearer {legacy_tok}"}

    me_res = client.get("/api/v1/auth/me", headers=legacy_headers)
    assert me_res.status_code == 200
    assert me_res.json()["needsProfileCompletion"] is False
    assert me_res.json()["needsAgeConfirmation"] is True
    assert me_res.json()["user"]["ageConfirmed"] is False

    # Every protected read/write/AI endpoint must reject with 403 while unconfirmed.
    assert client.get("/api/v1/notes", headers=legacy_headers).status_code == 403
    assert client.get("/api/v1/notes/stats", headers=legacy_headers).status_code == 403
    assert client.get(f"/api/v1/notes/{existing_note_id}", headers=legacy_headers).status_code == 403
    assert client.get(f"/api/v1/notes/{existing_note_id}/preview", headers=legacy_headers).status_code == 403
    assert client.get("/api/v1/module-documents", headers=legacy_headers).status_code == 403
    assert client.post("/api/v1/ai/analyze", headers=legacy_headers, json={"noteId": existing_note_id}).status_code == 403
    assert (
        client.post(
            "/api/v1/notes",
            headers=legacy_headers,
            data={"subjectId": "maths", "moduleNumber": "1", "topic": "Blocked Upload", "section": "CSE 3"},
            files={"file": ("blocked.pdf", _sample_pdf("blocked"), "application/pdf")},
        ).status_code
        == 403
    )

    # Unconfirmed faculty is also blocked from synthesis and library access.
    fac_tok = _mint_id_token(
        priv, project_id=cfg.firebase_project_id, uid="uid_fac", email="prof.sen@tict.edu.in", name="Prof Sen"
    )
    fac_headers = {"Authorization": f"Bearer {fac_tok}"}
    assert client.get("/api/v1/notes", headers=fac_headers).status_code == 403
    assert client.post("/api/v1/ai/synthesize", headers=fac_headers, json={"subjectId": "maths", "moduleNumber": 1}).status_code == 403

    # False consent payload must be rejected with 400 and leave user unconfirmed.
    bad_consent = client.post("/api/v1/auth/age-consent", headers=legacy_headers, json={"ageConfirmed": False})
    assert bad_consent.status_code == 400
    assert client.get("/api/v1/notes", headers=legacy_headers).status_code == 403

    # Confirming unlocks protected endpoints and stores timestamp + policy version cleanly.
    ok_consent = client.post("/api/v1/auth/age-consent", headers=legacy_headers, json={"ageConfirmed": True})
    assert ok_consent.status_code == 200, ok_consent.text
    user_after = ok_consent.json()["user"]
    assert user_after["ageConfirmed"] is True
    assert user_after["ageConfirmedMin"] == MIN_AGE
    assert user_after["minAge"] == MIN_AGE
    assert user_after["ageConfirmedAt"] != ""
    assert user_after["policyVersionAccepted"] == "2026-12-15"
    assert client.get("/api/v1/notes", headers=legacy_headers).status_code == 200
    assert (
        client.post(
            "/api/v1/notes",
            headers=legacy_headers,
            data={"subjectId": "maths", "moduleNumber": "1", "topic": "Allowed Upload", "section": "CSE 3"},
            files={"file": ("allowed.pdf", _sample_pdf("allowed"), "application/pdf")},
        ).status_code
        == 201
    )


def test_age_confirmation_stored_once_with_policy_version_and_survives_profile_edits(tmp_path: Path) -> None:
    priv, pub = _generate_rsa_pair()
    cfg = _make_settings(tmp_path, policy_version="2026-12-15")
    verifier = FirebaseVerifier(cfg.firebase_project_id, fixed_keys={"test-kid": pub})
    app = app_main.create_app(cfg, verifier=verifier)
    client = TestClient(app)

    tok = _mint_id_token(
        priv, project_id=cfg.firebase_project_id, uid="uid_once", email="once@tint.edu.in", name="Once User"
    )
    headers = {"Authorization": f"Bearer {tok}"}

    first_res = client.put(
        "/api/v1/auth/me",
        headers=headers,
        json={"fullName": "Once User", "studentId": "24CSE123", "section": "CSE 1", "ageConfirmed": True},
    )
    assert first_res.status_code == 200
    first_user = first_res.json()["user"]
    first_at = first_user["ageConfirmedAt"]
    assert first_user["ageConfirmed"] is True
    assert first_at != ""
    assert first_user["policyVersionAccepted"] == "2026-12-15"

    # Wait briefly and repeat age-consent + edit profile; original confirmation timestamp/version must remain unchanged.
    time.sleep(0.02)
    repeat_consent = client.post("/api/v1/auth/age-consent", headers=headers, json={"ageConfirmed": True})
    assert repeat_consent.status_code == 200
    assert repeat_consent.json()["user"]["ageConfirmedAt"] == first_at
    assert repeat_consent.json()["user"]["policyVersionAccepted"] == "2026-12-15"

    edit_prof = client.put(
        "/api/v1/auth/me",
        headers=headers,
        json={"fullName": "Once User", "studentId": "24CSE123", "section": "CSE 2", "ageConfirmed": False},
    )
    assert edit_prof.status_code == 200
    assert edit_prof.json()["user"]["section"] == "CSE 2"
    assert edit_prof.json()["user"]["ageConfirmed"] is True
    assert edit_prof.json()["user"]["ageConfirmedAt"] == first_at
    assert edit_prof.json()["user"]["policyVersionAccepted"] == "2026-12-15"


def test_unconfirmed_user_can_still_decline_and_delete_account(tmp_path: Path) -> None:
    priv, pub = _generate_rsa_pair()
    cfg = _make_settings(tmp_path)
    verifier = FirebaseVerifier(cfg.firebase_project_id, fixed_keys={"test-kid": pub})
    deleted: list[str] = []

    async def fake_deleter(_cfg, uid: str, _tok: str) -> None:
        deleted.append(uid)

    app = app_main.create_app(cfg, verifier=verifier, firebase_deleter=fake_deleter)
    client = TestClient(app)

    db: Database = app.state.database
    with db.connect() as conn:
        conn.execute(
            """
            INSERT INTO students (id, provider, full_name, email, role, student_id, section, profile_completed, age_confirmed, created_at, updated_at)
            VALUES ('uid_decline', 'google', 'Minor User', 'minor@tint.edu.in', 'student', '24CSE888', 'CSE 4', 1, 0, '2026-12-01T00:00:00Z', '2026-12-01T00:00:00Z')
            """
        )

    tok = _mint_id_token(
        priv, project_id=cfg.firebase_project_id, uid="uid_decline", email="minor@tint.edu.in", name="Minor User"
    )
    res = client.delete("/api/v1/account", headers={"Authorization": f"Bearer {tok}"})
    assert res.status_code == 200
    assert res.json()["deleted"] is True
    assert deleted == ["uid_decline"]


def test_legacy_sqlite_schema_migrates_age_columns_cleanly(tmp_path: Path) -> None:
    data_dir = tmp_path / "data"
    data_dir.mkdir(parents=True, exist_ok=True)
    db_path = data_dir / "batchnotes.db"
    conn = sqlite3.connect(db_path)
    conn.execute(
        """
        CREATE TABLE students (
            id TEXT PRIMARY KEY,
            provider TEXT NOT NULL,
            full_name TEXT NOT NULL,
            email TEXT NOT NULL,
            role TEXT NOT NULL DEFAULT 'student',
            student_id TEXT NOT NULL DEFAULT '',
            section TEXT NOT NULL DEFAULT '',
            profile_completed INTEGER NOT NULL DEFAULT 0,
            created_at TEXT NOT NULL,
            updated_at TEXT NOT NULL
        )
        """
    )
    conn.execute(
        "INSERT INTO students VALUES ('u1', 'google', 'Old Student', 'old@tint.edu.in', 'student', '24CSE010', 'CSE 1', 1, '2026-12-01T00:00:00Z', '2026-12-01T00:00:00Z')"
    )
    conn.commit()
    conn.close()

    migrated = Database(data_dir)
    with migrated.connect() as mconn:
        mconn.execute("ALTER TABLE students ADD COLUMN age_confirmed_old_only INTEGER")
        row = mconn.execute("SELECT * FROM students WHERE id = 'u1'").fetchone()
    d = migrated.student_row_to_dict(row)
    assert d["ageConfirmed"] is False
    assert d["ageConfirmedMin"] == 0
    assert d["ageConfirmedAt"] == ""
    assert d["policyVersionAccepted"] == ""


def test_legacy_boolean_confirmed_without_age_confirmed_min_prompts_reconsent(tmp_path: Path) -> None:
    # Simulate an existing DB from the previous boolean-only age_confirmed release (without age_confirmed_min).
    data_dir = tmp_path / "data"
    data_dir.mkdir(parents=True, exist_ok=True)
    db_path = data_dir / "batchnotes.db"
    conn = sqlite3.connect(db_path)
    conn.execute(
        """
        CREATE TABLE students (
            id TEXT PRIMARY KEY,
            provider TEXT NOT NULL,
            full_name TEXT NOT NULL,
            email TEXT NOT NULL,
            role TEXT NOT NULL DEFAULT 'student',
            student_id TEXT NOT NULL DEFAULT '',
            section TEXT NOT NULL DEFAULT '',
            profile_completed INTEGER NOT NULL DEFAULT 0,
            age_confirmed INTEGER NOT NULL DEFAULT 0,
            age_confirmed_at TEXT NOT NULL DEFAULT '',
            policy_version_accepted TEXT NOT NULL DEFAULT '',
            created_at TEXT NOT NULL,
            updated_at TEXT NOT NULL
        )
        """
    )
    conn.execute(
        """
        INSERT INTO students VALUES (
            'uid_pre_min', 'google', 'Existing User', 'existing@tint.edu.in',
            'student', '24CSE099', 'CSE 1', 1, 1, '2026-12-01T00:00:00Z',
            '2026-12-01', '2026-12-01T00:00:00Z', '2026-12-01T00:00:00Z'
        )
        """
    )
    conn.commit()
    conn.close()

    priv, pub = _generate_rsa_pair()
    cfg = _make_settings(tmp_path)
    verifier = FirebaseVerifier(cfg.firebase_project_id, fixed_keys={"test-kid": pub})
    app = app_main.create_app(cfg, verifier=verifier)
    client = TestClient(app)
    tok = _mint_id_token(
        priv, project_id=cfg.firebase_project_id, uid="uid_pre_min", email="existing@tint.edu.in", name="Existing User"
    )
    h = {"Authorization": f"Bearer {tok}"}

    me = client.get("/api/v1/auth/me", headers=h)
    assert me.status_code == 200
    assert me.json()["needsAgeConfirmation"] is True
    assert me.json()["user"]["ageConfirmedMin"] == 0
    assert client.get("/api/v1/notes", headers=h).status_code == 403


def test_raising_min_age_blocks_lower_confirmed_users_until_reconfirmed(tmp_path: Path) -> None:
    priv, pub = _generate_rsa_pair()
    cfg_16 = _make_settings(tmp_path, min_age=16, policy_version="2026-12-15")
    verifier = FirebaseVerifier(cfg_16.firebase_project_id, fixed_keys={"test-kid": pub})
    app_16 = app_main.create_app(cfg_16, verifier=verifier)
    client_16 = TestClient(app_16)

    tok = _mint_id_token(
        priv, project_id=cfg_16.firebase_project_id, uid="uid_raise", email="raise@tint.edu.in", name="Raise User"
    )
    headers = {"Authorization": f"Bearer {tok}"}

    # Confirm under MIN_AGE = 16
    prof_res = client_16.put(
        "/api/v1/auth/me",
        headers=headers,
        json={"fullName": "Raise User", "studentId": "24CSE444", "section": "CSE 1", "ageConfirmed": True},
    )
    assert prof_res.status_code == 200
    assert prof_res.json()["user"]["ageConfirmedMin"] == 16
    assert prof_res.json()["user"]["minAge"] == 16
    assert prof_res.json()["user"]["ageConfirmed"] is True
    assert client_16.get("/api/v1/notes", headers=headers).status_code == 200

    # Raise threshold cleanly to MIN_AGE = 19 (verifying both re-consent and dynamic age text in errors)
    cfg_19 = _make_settings(tmp_path, min_age=19, policy_version="2027-04-01")
    app_19 = app_main.create_app(cfg_19, verifier=verifier)
    client_19 = TestClient(app_19)

    me_19 = client_19.get("/api/v1/auth/me", headers=headers)
    assert me_19.status_code == 200
    assert me_19.json()["needsAgeConfirmation"] is True
    assert me_19.json()["minAge"] == 19
    assert me_19.json()["user"]["ageConfirmed"] is False
    assert me_19.json()["user"]["ageConfirmedMin"] == 16

    blocked_notes = client_19.get("/api/v1/notes", headers=headers)
    assert blocked_notes.status_code == 403
    assert "19 or older" in blocked_notes.json()["error"]
    assert (
        client_19.post(
            "/api/v1/notes",
            headers=headers,
            data={"subjectId": "maths", "moduleNumber": "1", "topic": "Blocked", "section": "CSE 1"},
            files={"file": ("blocked.pdf", _sample_pdf("blocked"), "application/pdf")},
        ).status_code
        == 403
    )

    bad_consent = client_19.post("/api/v1/auth/age-consent", headers=headers, json={"ageConfirmed": False})
    assert bad_consent.status_code == 400
    assert "19 or older" in bad_consent.json()["error"]

    reconfirmed = client_19.post("/api/v1/auth/age-consent", headers=headers, json={"ageConfirmed": True})
    assert reconfirmed.status_code == 200
    assert reconfirmed.json()["needsAgeConfirmation"] is False
    assert reconfirmed.json()["user"]["ageConfirmedMin"] == 19
    assert reconfirmed.json()["user"]["ageConfirmed"] is True
    assert reconfirmed.json()["user"]["policyVersionAccepted"] == "2027-04-01"
    assert client_19.get("/api/v1/notes", headers=headers).status_code == 200
