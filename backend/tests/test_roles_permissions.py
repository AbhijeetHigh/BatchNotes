from __future__ import annotations

from datetime import datetime, timedelta, timezone
from pathlib import Path
import sqlite3

from cryptography.hazmat.primitives.asymmetric import rsa
from fastapi.testclient import TestClient
import jwt
import pytest

from app import main as app_main
from app.auth import FirebaseVerifier
from app.config import Settings
from app.db import Database
from app.permissions import can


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
        super_admin_emails=("super.ops@example.com",),
        contact_email="support@example.org",
        role_cache_ttl_seconds=60,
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


def _actor(profile: str) -> dict:
    actors = {
        "student": {"id": "uid_actor", "role": "student", "roleScopeType": "none", "roleScopeValue": "", "suspended": False},
        "cr": {"id": "uid_actor", "role": "cr", "roleScopeType": "section", "roleScopeValue": "CSE 1", "suspended": False},
        "faculty_subj": {"id": "uid_actor", "role": "faculty", "roleScopeType": "subject", "roleScopeValue": "maths", "suspended": False},
        "faculty_subj_sec": {"id": "uid_actor", "role": "faculty", "roleScopeType": "subject", "roleScopeValue": "maths:CSE 1", "suspended": False},
        "faculty_sec": {"id": "uid_actor", "role": "faculty", "roleScopeType": "section", "roleScopeValue": "CSE 1", "suspended": False},
        "faculty_global": {"id": "uid_actor", "role": "faculty", "roleScopeType": "global", "roleScopeValue": "*", "suspended": False},
        "super_admin": {"id": "uid_actor", "role": "super_admin", "roleScopeType": "global", "roleScopeValue": "*", "suspended": False},
        "suspended_super": {"id": "uid_actor", "role": "super_admin", "roleScopeType": "global", "roleScopeValue": "*", "suspended": True},
        "unknown_role": {"id": "uid_actor", "role": "dean", "roleScopeType": "global", "roleScopeValue": "*", "suspended": False},
    }
    return dict(actors[profile])


def _resource(kind: str) -> dict | None:
    resources: dict[str, dict | None] = {
        "none": None,
        "in_scope_note": {
            "id": "note_1",
            "subjectId": "maths",
            "contributorSection": "CSE 1",
            "contributorId": "uid_other",
            "reporterUserId": "uid_third",
            "visibility": "visible",
        },
        "out_scope_sec_note": {
            "id": "note_2",
            "subjectId": "maths",
            "contributorSection": "CSE 2",
            "contributorId": "uid_other",
            "reporterUserId": "uid_third",
            "visibility": "visible",
        },
        "out_scope_subj_note": {
            "id": "note_3",
            "subjectId": "physics",
            "contributorSection": "CSE 1",
            "contributorId": "uid_other",
            "reporterUserId": "uid_third",
            "visibility": "visible",
        },
        "own_note": {
            "id": "note_own",
            "subjectId": "maths",
            "contributorSection": "CSE 1",
            "contributorId": "uid_actor",
            "reporterUserId": "uid_third",
            "visibility": "visible",
        },
        "own_report": {
            "id": "rep_own",
            "subjectId": "maths",
            "contributorSection": "CSE 1",
            "contributorId": "uid_other",
            "reporterUserId": "uid_actor",
            "visibility": "visible",
        },
        "hidden_in_scope_note": {
            "id": "note_hidden",
            "subjectId": "maths",
            "contributorSection": "CSE 1",
            "contributorId": "uid_other",
            "visibility": "hidden",
        },
        "in_scope_user": {"id": "uid_target", "section": "CSE 1", "isEnvSuperAdmin": False},
        "out_scope_user": {"id": "uid_target", "section": "CSE 2", "isEnvSuperAdmin": False},
        "self_user": {"id": "uid_actor", "section": "CSE 1", "isEnvSuperAdmin": False},
        "env_super_user": {"id": "uid_env_super", "section": "", "isEnvSuperAdmin": True},
    }
    return resources[kind]


PERMISSION_MATRIX = [
    # Upload & report basics
    ("student", "note:upload", "none", True),
    ("cr", "note:upload", "none", True),
    ("faculty_subj_sec", "note:upload", "none", True),
    ("super_admin", "note:upload", "none", True),
    ("suspended_super", "note:upload", "none", False),
    ("unknown_role", "note:upload", "none", False),

    # Normal library views & owner self-edit/delete
    ("student", "note:view", "in_scope_note", True),
    ("student", "note:view", "hidden_in_scope_note", False),
    ("cr", "note:view", "out_scope_sec_note", True),
    ("faculty_subj_sec", "note:view", "in_scope_note", True),
    ("faculty_subj_sec", "note:view", "out_scope_sec_note", False),
    ("faculty_subj_sec", "note:view", "out_scope_subj_note", False),
    ("super_admin", "note:view", "out_scope_subj_note", True),
    ("student", "note:owner_edit", "own_note", True),
    ("student", "note:owner_edit", "in_scope_note", False),
    ("student", "note:owner_delete", "own_note", True),
    ("student", "note:owner_delete", "in_scope_note", False),

    # Submitting reports (nobody may report own note)
    ("student", "report:submit", "in_scope_note", True),
    ("student", "report:submit", "own_note", False),
    ("cr", "report:submit", "own_note", False),
    ("super_admin", "report:submit", "own_note", False),

    # Report confirm / reject (CR + Faculty + Super Admin in scope, never own note or own report)
    ("student", "report:confirm", "in_scope_note", False),
    ("cr", "report:confirm", "in_scope_note", True),
    ("cr", "report:reject", "in_scope_note", True),
    ("cr", "report:confirm", "out_scope_sec_note", False),
    ("cr", "report:confirm", "own_note", False),
    ("cr", "report:confirm", "own_report", False),
    ("faculty_subj_sec", "report:confirm", "in_scope_note", True),
    ("faculty_subj_sec", "report:confirm", "out_scope_sec_note", False),
    ("faculty_subj_sec", "report:confirm", "out_scope_subj_note", False),
    ("faculty_subj_sec", "report:reject", "own_note", False),
    ("faculty_subj_sec", "report:reject", "own_report", False),
    ("super_admin", "report:confirm", "out_scope_subj_note", True),
    ("super_admin", "report:confirm", "own_note", False),
    ("super_admin", "report:confirm", "own_report", False),

    # Report resolve/dismiss & Note soft_delete/restore/permanent_delete/takedown (CR FORBIDDEN)
    ("student", "note:soft_delete", "in_scope_note", False),
    ("cr", "report:resolve", "in_scope_note", False),
    ("cr", "report:dismiss", "in_scope_note", False),
    ("cr", "note:soft_delete", "in_scope_note", False),
    ("cr", "note:restore", "hidden_in_scope_note", False),
    ("cr", "note:permanent_delete", "in_scope_note", False),
    ("cr", "note:takedown", "in_scope_note", False),
    ("cr", "note:view_hidden", "hidden_in_scope_note", False),

    ("faculty_subj", "report:resolve", "in_scope_note", True),
    ("faculty_subj", "report:resolve", "out_scope_sec_note", True),
    ("faculty_subj", "report:resolve", "out_scope_subj_note", False),
    ("faculty_subj_sec", "note:soft_delete", "in_scope_note", True),
    ("faculty_subj_sec", "note:soft_delete", "out_scope_sec_note", False),
    ("faculty_subj_sec", "note:soft_delete", "own_note", False),
    ("faculty_subj_sec", "note:restore", "hidden_in_scope_note", True),
    ("faculty_subj_sec", "note:permanent_delete", "in_scope_note", True),
    ("faculty_subj_sec", "note:permanent_delete", "own_note", False),
    ("faculty_sec", "note:soft_delete", "out_scope_subj_note", True),  # same section CSE 1
    ("faculty_sec", "note:soft_delete", "out_scope_sec_note", False),
    ("faculty_global", "note:permanent_delete", "out_scope_subj_note", True),
    ("super_admin", "note:soft_delete", "out_scope_subj_note", True),
    ("super_admin", "note:soft_delete", "own_note", False),
    ("super_admin", "note:restore", "hidden_in_scope_note", True),
    ("super_admin", "note:permanent_delete", "own_note", False),

    # Faculty limited student list, flagging, and synthesis
    ("student", "user:list_limited", "none", False),
    ("cr", "user:list_limited", "none", False),
    ("faculty_subj_sec", "user:list_limited", "none", True),
    ("super_admin", "user:list_limited", "none", True),
    ("student", "user:flag", "in_scope_user", False),
    ("cr", "user:flag", "in_scope_user", False),
    ("faculty_subj_sec", "user:flag", "in_scope_user", True),
    ("faculty_subj_sec", "user:flag", "out_scope_user", False),
    ("faculty_subj", "user:flag", "out_scope_user", True),
    ("faculty_subj", "user:flag", "self_user", False),
    ("super_admin", "user:flag", "out_scope_user", True),
    ("super_admin", "user:flag", "self_user", False),
    ("student", "ai:synthesize", "in_scope_note", False),
    ("cr", "ai:synthesize", "in_scope_note", False),
    ("faculty_subj_sec", "ai:synthesize", "in_scope_note", True),
    ("faculty_subj_sec", "ai:synthesize", "out_scope_subj_note", False),
    ("super_admin", "ai:synthesize", "out_scope_subj_note", True),

    # Super Admin exclusive actions (Student/CR/Faculty ALL denied)
    ("student", "admin:access", "none", False),
    ("cr", "admin:access", "none", False),
    ("faculty_global", "admin:access", "none", False),
    ("faculty_global", "audit:view", "none", False),
    ("faculty_global", "user:view_emails", "none", False),
    ("faculty_global", "user:suspend", "in_scope_user", False),
    ("faculty_global", "user:delete", "in_scope_user", False),
    ("faculty_global", "role:grant", "in_scope_user", False),
    ("faculty_global", "role:revoke", "in_scope_user", False),

    ("super_admin", "admin:access", "none", True),
    ("super_admin", "audit:view", "none", True),
    ("super_admin", "user:view_emails", "none", True),
    ("super_admin", "user:suspend", "in_scope_user", True),
    ("super_admin", "user:suspend", "self_user", False),
    ("super_admin", "user:suspend", "env_super_user", False),
    ("super_admin", "user:delete", "in_scope_user", True),
    ("super_admin", "user:delete", "self_user", False),
    ("super_admin", "user:delete", "env_super_user", False),
    ("super_admin", "role:grant", "in_scope_user", True),
    ("super_admin", "role:grant", "self_user", False),
    ("super_admin", "role:grant", "env_super_user", False),
    ("super_admin", "role:revoke", "env_super_user", False),
    ("super_admin", "note:correct_role_label", "in_scope_note", True),
    ("super_admin", "note:correct_role_label", "own_note", False),
    ("super_admin", "unknown:action", "none", False),
]


@pytest.mark.parametrize("actor_profile,action,resource_kind,expected", PERMISSION_MATRIX)
def test_permission_matrix(actor_profile: str, action: str, resource_kind: str, expected: bool) -> None:
    assert can(_actor(actor_profile), action, _resource(resource_kind)) is expected


def test_role_grant_revoke_expiry_one_active_and_immediate_cache_invalidation(tmp_path: Path) -> None:
    priv, pub = _generate_rsa_pair()
    cfg = _make_settings(tmp_path)
    verifier = FirebaseVerifier(cfg.firebase_project_id, fixed_keys={"test-kid": pub})
    app = app_main.create_app(cfg, verifier=verifier)
    client = TestClient(app)

    now_dt = datetime.now(timezone.utc)
    now_ts = int(now_dt.timestamp())
    future_iso = (now_dt + timedelta(days=30)).isoformat().replace("+00:00", "Z")
    past_iso = (now_dt - timedelta(minutes=5)).isoformat().replace("+00:00", "Z")

    super_uid_tok = _mint_id_token(
        priv, project_id=cfg.firebase_project_id, uid="uid_super_1", email="anyone@tint.edu.in", name="Super UID", auth_time=now_ts
    )
    super_email_tok = _mint_id_token(
        priv, project_id=cfg.firebase_project_id, uid="uid_super_gmail", email="super.ops@example.com", name="Super Gmail", auth_time=now_ts
    )
    alice_tok = _mint_id_token(
        priv, project_id=cfg.firebase_project_id, uid="uid_alice", email="alice@tint.edu.in", name="Alice Roy", auth_time=now_ts
    )
    prof_tok = _mint_id_token(
        priv, project_id=cfg.firebase_project_id, uid="uid_prof", email="prof.roy@tict.edu.in", name="Prof Roy", auth_time=now_ts
    )

    _onboard_student(client, alice_tok, name="Alice Roy", student_id="24CSE101", section="CSE 1")

    # Public config exposes ONLY CONTACT_EMAIL, never super admin emails/UIDs.
    pub_cfg = client.get("/api/v1/public-config")
    assert pub_cfg.status_code == 200
    assert pub_cfg.json()["contactEmail"] == "support@example.org"
    assert "super.ops@example.com" not in pub_cfg.text
    assert "uid_super_1" not in pub_cfg.text

    # Env super admin by email signs in without student onboarding and is always super_admin.
    sup_me = client.get("/api/v1/auth/me", headers={"Authorization": f"Bearer {super_email_tok}"})
    assert sup_me.status_code == 200
    assert sup_me.json()["user"]["role"] == "super_admin"
    assert sup_me.json()["needsProfileCompletion"] is False

    # @tict.edu.in user starts as default 'student' (no automatic faculty powers until DB grant).
    prof_consent = client.post(
        "/api/v1/auth/age-consent",
        headers={"Authorization": f"Bearer {prof_tok}"},
        json={"ageConfirmed": True},
    )
    assert prof_consent.status_code == 200
    assert prof_consent.json()["user"]["role"] == "student"
    assert (
        client.post(
            "/api/v1/ai/synthesize",
            headers={"Authorization": f"Bearer {prof_tok}"},
            json={"subjectId": "maths", "moduleNumber": 1},
        ).status_code
        == 403
    )

    # Non-super-admin cannot list or grant roles.
    assert client.get("/api/v1/admin/roles", headers={"Authorization": f"Bearer {alice_tok}"}).status_code == 403

    # CR validation: requires expiresAt (in future) and scopeType='section' with one section.
    assert (
        client.post(
            "/api/v1/admin/roles/grant",
            headers={"Authorization": f"Bearer {super_email_tok}"},
            json={"userId": "uid_alice", "role": "cr", "scopeType": "section", "scopeValue": "CSE 1", "expiresAt": ""},
        ).status_code
        == 400
    )
    assert (
        client.post(
            "/api/v1/admin/roles/grant",
            headers={"Authorization": f"Bearer {super_email_tok}"},
            json={"userId": "uid_alice", "role": "cr", "scopeType": "section", "scopeValue": "CSE 1", "expiresAt": past_iso},
        ).status_code
        == 400
    )
    assert (
        client.post(
            "/api/v1/admin/roles/grant",
            headers={"Authorization": f"Bearer {super_email_tok}"},
            json={"userId": "uid_alice", "role": "cr", "scopeType": "global", "scopeValue": "*", "expiresAt": future_iso},
        ).status_code
        == 400
    )

    # Grant CR to Alice -> role cache invalidated immediately (do NOT wait 60s).
    grant_cr = client.post(
        "/api/v1/admin/roles/grant",
        headers={"Authorization": f"Bearer {super_email_tok}"},
        json={"userId": "uid_alice", "role": "cr", "scopeType": "section", "scopeValue": "CSE 1", "expiresAt": future_iso, "reason": "Section CR"},
    )
    assert grant_cr.status_code == 200, grant_cr.text
    alice_me_after = client.get("/api/v1/auth/me", headers={"Authorization": f"Bearer {alice_tok}"})
    assert alice_me_after.json()["user"]["role"] == "cr"
    assert alice_me_after.json()["user"]["roleScopeType"] == "section"
    assert alice_me_after.json()["user"]["roleScopeValue"] == "CSE 1"

    # Re-granting Alice as scoped faculty revokes prior CR row cleanly (one active role invariant).
    grant_fac = client.post(
        "/api/v1/admin/roles/grant",
        headers={"Authorization": f"Bearer {super_uid_tok}"},
        json={"userId": "uid_alice", "role": "faculty", "scopeType": "subject", "scopeValue": "maths:CSE 1", "reason": "TA scope"},
    )
    assert grant_fac.status_code == 200
    assert client.get("/api/v1/auth/me", headers={"Authorization": f"Bearer {alice_tok}"}).json()["user"]["role"] == "faculty"

    db: Database = app.state.database
    with db.connect() as conn:
        active_rows = conn.execute("SELECT * FROM user_roles WHERE user_id = ? AND revoked_at = ''", ("uid_alice",)).fetchall()
        assert len(active_rows) == 1
        assert active_rows[0]["role"] == "faculty"
        # DB unique index guarantees two un-revoked rows cannot coexist even via direct SQL.
        with pytest.raises(sqlite3.IntegrityError):
            conn.execute(
                "INSERT INTO user_roles (id, user_id, role, scope_type, scope_value, granted_by, granted_at, expires_at, revoked_at) VALUES ('r_dup', 'uid_alice', 'cr', 'section', 'CSE 1', 'uid_super_1', ?, ?, '')",
                (now_dt.isoformat(), future_iso),
            )

    # Immediate revoke drops Alice back to student without waiting for cache TTL.
    revoke_res = client.post(
        "/api/v1/admin/roles/revoke",
        headers={"Authorization": f"Bearer {super_email_tok}"},
        json={"userId": "uid_alice", "reason": "Term ended"},
    )
    assert revoke_res.status_code == 200
    assert client.get("/api/v1/auth/me", headers={"Authorization": f"Bearer {alice_tok}"}).json()["user"]["role"] == "student"

    # Cannot revoke env super_admin.
    assert (
        client.post(
            "/api/v1/admin/roles/revoke",
            headers={"Authorization": f"Bearer {super_uid_tok}"},
            json={"userId": "uid_super_gmail", "reason": "Try revoking env super admin"},
        ).status_code
        == 403
    )

    # Audit log recorded actorUserId, actorRole, scope on grant and revoke.
    audit = client.get("/api/v1/admin/audit", headers={"Authorization": f"Bearer {super_uid_tok}"})
    assert audit.status_code == 200
    actions = {item["action"]: item for item in audit.json()["items"]}
    assert "role_grant" in actions
    assert "role_revoke" in actions
    assert actions["role_grant"]["actorRole"] == "super_admin"
    assert actions["role_grant"]["scope"] != ""

    # Grant Prof Roy subject scope 'maths:CSE 1' -> can view/synthesize CSE 1 Maths, NOT CSE 2 Maths.
    _onboard_student(client, alice_tok, name="Alice Roy", student_id="24CSE101", section="CSE 1")
    bob_tok = _mint_id_token(
        priv, project_id=cfg.firebase_project_id, uid="uid_bob", email="bob@tint.edu.in", name="Bob", auth_time=now_ts
    )
    _onboard_student(client, bob_tok, name="Bob", student_id="24CSE201", section="CSE 2")
    n_cse1 = _upload_note(client, alice_tok, topic="CSE1 Maths", subject_id="maths", section="CSE 1")
    n_cse2 = _upload_note(client, bob_tok, topic="CSE2 Maths", subject_id="maths", section="CSE 2")

    assert (
        client.post(
            "/api/v1/admin/roles/grant",
            headers={"Authorization": f"Bearer {super_email_tok}"},
            json={"userId": "uid_prof", "role": "faculty", "scopeType": "subject", "scopeValue": "maths:CSE 1"},
        ).status_code
        == 200
    )
    prof_notes = client.get("/api/v1/notes", headers={"Authorization": f"Bearer {prof_tok}"}).json()["notes"]
    assert [n["id"] for n in prof_notes] == [n_cse1["id"]]
    assert client.get(f"/api/v1/notes/{n_cse2['id']}", headers={"Authorization": f"Bearer {prof_tok}"}).status_code == 404
    assert (
        client.post(
            "/api/v1/ai/synthesize",
            headers={"Authorization": f"Bearer {prof_tok}"},
            json={"subjectId": "physics", "moduleNumber": 1},
        ).status_code
        == 403
    )

    # Expired DB role falls back immediately to student even when warm in cache.
    app.state.role_cache.set(
        "uid_alice",
        {
            "role": "cr",
            "roleScopeType": "section",
            "roleScopeValue": "CSE 1",
            "roleExpiresAt": past_iso,
            "roleId": "r_exp",
            "isEnvSuperAdmin": False,
        },
    )
    assert client.get("/api/v1/auth/me", headers={"Authorization": f"Bearer {alice_tok}"}).json()["user"]["role"] == "student"
