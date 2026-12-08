from datetime import datetime, timedelta, timezone
from pathlib import Path

from cryptography.hazmat.primitives.asymmetric import rsa
from fastapi.testclient import TestClient
import pymupdf
import jwt
import pytest

from app import ai as ai_mod
from app.auth import FirebaseVerifier
from app.config import Settings
from app.main import create_app


@pytest.fixture()
def rsa_keys():
    priv = rsa.generate_private_key(public_exponent=65537, key_size=2048)
    return priv, priv.public_key()


def sign_firebase_jwt(
    private_key,
    *,
    kid: str = "test-kid",
    project_id: str = "batchnotes-c3d9f",
    uid: str = "uid-aarav",
    email: str = "aarav@example.com",
    name: str = "Aarav Sen",
    exp_delta_seconds: int = 3600,
) -> str:
    now = datetime.now(timezone.utc)
    payload = {
        "aud": project_id,
        "iss": f"https://securetoken.google.com/{project_id}",
        "sub": uid,
        "email": email,
        "name": name,
        "iat": int((now - timedelta(seconds=10)).timestamp()),
        "exp": int((now + timedelta(seconds=exp_delta_seconds)).timestamp()),
        "firebase": {"sign_in_provider": "password"},
    }
    return jwt.encode(payload, private_key, algorithm="RS256", headers={"kid": kid})


def make_pdf_bytes(text: str) -> bytes:
    doc = pymupdf.open()
    page = doc.new_page()
    page.insert_text((72, 72), text)
    data = doc.tobytes()
    doc.close()
    return data


@pytest.fixture()
def client(tmp_path: Path, rsa_keys) -> tuple[TestClient, object]:
    priv, pub = rsa_keys
    settings = Settings(
        port=8000,
        data_dir=tmp_path / "data",
        uploads_dir=tmp_path / "uploads",
        firebase_project_id="batchnotes-c3d9f",
        gemini_api_key="",
        open_ai_api_key="",
        cors_origins=("*",),
        max_upload_bytes=1024 * 1024,
    )
    verifier = FirebaseVerifier("batchnotes-c3d9f", fixed_keys={"test-kid": pub})
    app = create_app(settings=settings, verifier=verifier)
    return TestClient(app), priv


def test_public_endpoints(client):
    tc, _ = client
    root = tc.get("/")
    assert root.status_code == 200
    assert root.json()["ok"] is True
    assert root.json()["health"] == "/api/v1/health"

    h = tc.get("/api/v1/health")
    assert h.json()["storageReady"] is True
    assert h.status_code == 200
    assert h.json()["ok"] is True

    subs = tc.get("/api/v1/subjects")
    assert subs.status_code == 200
    assert len(subs.json()["subjects"]) == 14

    ai_st = tc.get("/api/v1/ai/status")
    assert ai_st.status_code == 200
    assert ai_st.json()["provider"] == "server-heuristic-preview"


def test_firebase_jwt_validation_and_duplicate_student_id(client):
    tc, priv = client
    assert tc.get("/api/v1/notes").status_code == 401

    expired = sign_firebase_jwt(priv, exp_delta_seconds=-60)
    wrong_aud = sign_firebase_jwt(priv, project_id="other-project")
    valid = sign_firebase_jwt(priv, uid="uid-aarav", email="aarav@example.com", name="Aarav Sen")
    tampered = valid[:-4] + "AAAA"

    for bad in (expired, wrong_aud, tampered):
        assert tc.get("/api/v1/auth/me", headers={"Authorization": f"Bearer {bad}"}).status_code == 401

    me = tc.get("/api/v1/auth/me", headers={"Authorization": f"Bearer {valid}"})
    assert me.status_code == 200
    assert me.json()["needsProfileCompletion"] is True

    # Cannot upload notes before completing profile
    pdf = make_pdf_bytes("Kirchhoff Voltage Law Notes for CSE")
    blocked = tc.post(
        "/api/v1/notes",
        headers={"Authorization": f"Bearer {valid}"},
        data={"subjectId": "bee", "moduleNumber": "1", "topic": "KVL Notes", "section": "CSE 2"},
        files={"file": ("kvl.pdf", pdf, "application/pdf")},
    )
    assert blocked.status_code == 400

    saved = tc.put(
        "/api/v1/auth/me",
        headers={"Authorization": f"Bearer {valid}"},
        json={"fullName": "Aarav Sen", "studentId": "24cse010", "section": "CSE 2"},
    )
    assert saved.status_code == 200
    assert saved.json()["user"]["studentId"] == "24CSE010"
    assert saved.json()["needsProfileCompletion"] is False

    # Second student claiming same Student ID gets 409 Conflict
    meera_tok = sign_firebase_jwt(priv, uid="uid-meera", email="meera@gmail.com", name="Meera Das")
    dup = tc.put(
        "/api/v1/auth/me",
        headers={"Authorization": f"Bearer {meera_tok}"},
        json={"fullName": "Meera Das", "studentId": "24CSE010", "section": "CSE 4"},
    )
    assert dup.status_code == 409


def test_upload_search_download_ai_and_owner_delete(client, tmp_path: Path):
    tc, priv = client
    aarav = sign_firebase_jwt(priv, uid="uid-aarav", email="aarav@example.com", name="Aarav Sen")
    meera = sign_firebase_jwt(priv, uid="uid-meera", email="meera@gmail.com", name="Meera Das")

    assert tc.put(
        "/api/v1/auth/me",
        headers={"Authorization": f"Bearer {aarav}"},
        json={"fullName": "Aarav Sen", "studentId": "24CSE010", "section": "CSE 2"},
    ).status_code == 200
    assert tc.put(
        "/api/v1/auth/me",
        headers={"Authorization": f"Bearer {meera}"},
        json={"fullName": "Meera Das", "studentId": "24CSE011", "section": "CSE 4"},
    ).status_code == 200

    # Validation checks: non-PDF extension, fake PDF bytes, oversized upload
    assert (
        tc.post(
            "/api/v1/notes",
            headers={"Authorization": f"Bearer {aarav}"},
            data={"subjectId": "bee", "moduleNumber": "1", "topic": "Bad Ext", "section": "CSE 2"},
            files={"file": ("notes.txt", b"hello", "text/plain")},
        ).status_code
        == 400
    )
    assert (
        tc.post(
            "/api/v1/notes",
            headers={"Authorization": f"Bearer {aarav}"},
            data={"subjectId": "bee", "moduleNumber": "1", "topic": "Fake PDF", "section": "CSE 2"},
            files={"file": ("fake.pdf", b"not actually a pdf", "application/pdf")},
        ).status_code
        == 400
    )
    assert (
        tc.post(
            "/api/v1/notes",
            headers={"Authorization": f"Bearer {aarav}"},
            data={"subjectId": "bee", "moduleNumber": "1", "topic": "Too Big", "section": "CSE 2"},
            files={"file": ("huge.pdf", b"%PDF-" + b"0" * (1024 * 1024 + 10), "application/pdf")},
        ).status_code
        == 413
    )

    pdf = make_pdf_bytes("Kirchhoff Voltage Law states the algebraic sum of voltages in a closed loop is zero.")
    created = tc.post(
        "/api/v1/notes",
        headers={"Authorization": f"Bearer {aarav}"},
        data={
            "subjectId": "bee",
            "moduleNumber": "2",
            "topic": "KVL & Mesh Analysis",
            "section": "CSE 2",
            "description": "Lecture summary",
        },
        files={"file": ("../../evil\r\nmesh.pdf", pdf, "application/pdf")},
    )
    assert created.status_code == 201
    note = created.json()["note"]
    note_id = note["id"]
    assert "Kirchhoff Voltage Law" in note["extractedPdfText"]
    assert "\r" not in note["fileName"] and "/" not in note["fileName"]

    # List omits extractedPdfText while detail includes it
    listed = tc.get("/api/v1/notes?query=Kirchhoff", headers={"Authorization": f"Bearer {meera}"})
    assert listed.status_code == 200
    assert len(listed.json()["notes"]) == 1
    assert "extractedPdfText" not in listed.json()["notes"][0]

    detail = tc.get(f"/api/v1/notes/{note_id}", headers={"Authorization": f"Bearer {meera}"})
    assert detail.status_code == 200
    assert "Kirchhoff Voltage Law" in detail.json()["note"]["extractedPdfText"]

    dl = tc.get(f"/api/v1/notes/{note_id}/download", headers={"Authorization": f"Bearer {meera}"})
    assert dl.status_code == 200
    assert dl.content == pdf
    assert "attachment" in dl.headers.get("content-disposition", "")

    inline_dl = tc.get(f"/api/v1/notes/{note_id}/download?inline=true", headers={"Authorization": f"Bearer {meera}"})
    assert inline_dl.status_code == 200
    assert inline_dl.content == pdf
    assert "inline" in inline_dl.headers.get("content-disposition", "")

    # Owner can edit metadata; non-owner gets 403
    assert (
        tc.patch(
            f"/api/v1/notes/{note_id}",
            headers={"Authorization": f"Bearer {meera}"},
            json={"topic": "Hijacked Topic"},
        ).status_code
        == 403
    )
    edited = tc.patch(
        f"/api/v1/notes/{note_id}",
        headers={"Authorization": f"Bearer {aarav}"},
        json={"topic": "KVL & Nodal Analysis", "description": "Updated lecture summary"},
    )
    assert edited.status_code == 200
    assert edited.json()["note"]["topic"] == "KVL & Nodal Analysis"
    assert edited.json()["note"]["description"] == "Updated lecture summary"

    # Missing file returns standardized error envelope
    missing_file = tc.post(
        "/api/v1/notes",
        headers={"Authorization": f"Bearer {aarav}"},
        data={"subjectId": "bee", "moduleNumber": "2", "topic": "No PDF", "section": "CSE 2"},
    )
    assert missing_file.status_code == 400
    assert missing_file.json()["ok"] is False
    assert isinstance(missing_file.json()["error"], str) and missing_file.json()["error"]

    # AI analysis ignores any spoofed outcome field
    analyzed = tc.post(
        "/api/v1/ai/analyze",
        headers={"Authorization": f"Bearer {meera}"},
        json={"noteId": note_id, "outcome": "Needs Review"},
    )
    assert analyzed.status_code == 200
    assert analyzed.json()["note"]["aiStatus"] == "Verified"

    synth = tc.post(
        "/api/v1/ai/synthesize",
        headers={"Authorization": f"Bearer {meera}"},
        json={"subjectId": "bee", "moduleNumber": 2},
    )
    assert synth.status_code == 200
    assert synth.json()["contributionCount"] == 1

    # Non-owner delete forbidden (403)
    assert tc.delete(f"/api/v1/notes/{note_id}", headers={"Authorization": f"Bearer {meera}"}).status_code == 403

    # Owner delete succeeds and cleans disk
    assert tc.delete(f"/api/v1/notes/{note_id}", headers={"Authorization": f"Bearer {aarav}"}).status_code == 200
    assert list((tmp_path / "uploads").rglob("*.pdf")) == []


def test_live_ai_failure_returns_explicit_warning(tmp_path: Path, rsa_keys, monkeypatch):
    priv, pub = rsa_keys
    settings = Settings(
        port=8000,
        data_dir=tmp_path / "data",
        uploads_dir=tmp_path / "uploads",
        firebase_project_id="batchnotes-c3d9f",
        gemini_api_key="fake-test-key",
        open_ai_api_key="",
        cors_origins=("*",),
    )
    verifier = FirebaseVerifier("batchnotes-c3d9f", fixed_keys={"test-kid": pub})
    tc = TestClient(create_app(settings=settings, verifier=verifier))
    tok = sign_firebase_jwt(priv)
    tc.put(
        "/api/v1/auth/me",
        headers={"Authorization": f"Bearer {tok}"},
        json={"fullName": "Aarav Sen", "studentId": "24CSE010", "section": "CSE 2"},
    )
    pdf = make_pdf_bytes("Wave Optics interference and diffraction fundamentals for CSE.")
    note_id = tc.post(
        "/api/v1/notes",
        headers={"Authorization": f"Bearer {tok}"},
        data={"subjectId": "physics", "moduleNumber": "2", "topic": "Wave Optics", "section": "CSE 2"},
        files={"file": ("optics.pdf", pdf, "application/pdf")},
    ).json()["note"]["id"]

    async def fake_fail(*_args, **_kwargs):
        return None, "Gemini HTTP 503"

    monkeypatch.setattr(ai_mod, "_call_gemini", fake_fail)
    res = tc.post("/api/v1/ai/analyze", headers={"Authorization": f"Bearer {tok}"}, json={"noteId": note_id})
    assert res.status_code == 200
    assert "warning" in res.json()
    assert "Gemini HTTP 503" in res.json()["warning"]
