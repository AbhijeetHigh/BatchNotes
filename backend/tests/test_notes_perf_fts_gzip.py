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


def _mint_id_token(private_key, *, project_id: str, uid: str, email: str, name: str) -> str:
    now = int(datetime.now(timezone.utc).timestamp())
    return jwt.encode(
        {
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
        },
        private_key,
        algorithm="RS256",
        headers={"kid": "test-kid"},
    )


def _make_settings(tmp_path: Path, **overrides) -> Settings:
    base = Settings(
        port=8000,
        data_dir=tmp_path / "data",
        uploads_dir=tmp_path / "uploads",
        firebase_project_id="batchnotes-test",
        gemini_api_key="",
        open_ai_api_key="",
        cors_origins=("http://localhost:3000",),
        firebase_web_api_key="test-web-key",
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


def test_notes_fts5_search_explicit_columns_filters_and_scope(tmp_path: Path) -> None:
    priv, pub = _generate_rsa_pair()
    cfg = _make_settings(tmp_path)
    verifier = FirebaseVerifier(cfg.firebase_project_id, fixed_keys={"test-kid": pub})
    client = TestClient(app_main.create_app(cfg, verifier=verifier))
    db = Database(cfg.data_dir)

    super_tok = _mint_id_token(priv, project_id=cfg.firebase_project_id, uid="uid_super_1", email="admin@tint.edu.in", name="Admin One")
    s1_tok = _mint_id_token(priv, project_id=cfg.firebase_project_id, uid="uid_s1", email="s1@tint.edu.in", name="SecretName Alpha")
    fac_tok = _mint_id_token(priv, project_id=cfg.firebase_project_id, uid="uid_fac", email="prof.maths@tict.edu.in", name="Prof Maths")

    _onboard_student(client, s1_tok, name="SecretName Alpha", student_id="24100101", section="CSE 1")
    assert client.post("/api/v1/auth/age-consent", headers={"Authorization": f"Bearer {fac_tok}"}, json={"ageConfirmed": True}).status_code == 200
    assert client.post(
        "/api/v1/admin/roles/grant",
        headers={"Authorization": f"Bearer {super_tok}"},
        json={"userId": "uid_fac", "role": "faculty", "scopeType": "subject", "scopeValue": "maths"},
    ).status_code == 200

    res1 = client.post(
        "/api/v1/notes",
        headers={"Authorization": f"Bearer {s1_tok}"},
        data={
            "subjectId": "maths",
            "moduleNumber": "1",
            "topic": "Eigenvalues and Matrix Diagonalization",
            "section": "CSE 1",
            "description": "Covers Cayley Hamilton theorem",
            "sourceText": "Spectral decomposition proof excerpt",
        },
        files={"file": ("eigen.pdf", _sample_pdf("eigen"), "application/pdf")},
    )
    assert res1.status_code == 201
    n1 = res1.json()["note"]

    res2 = client.post(
        "/api/v1/notes",
        headers={"Authorization": f"Bearer {s1_tok}"},
        data={
            "subjectId": "physics",
            "moduleNumber": "1",
            "topic": "Quantum Tunneling",
            "section": "CSE 1",
            "description": "Wavefunction barrier penetration",
        },
        files={"file": ("quantum.pdf", _sample_pdf("quantum"), "application/pdf")},
    )
    assert res2.status_code == 201
    n2 = res2.json()["note"]

    # Backfill extracted_pdf_text + test visibility exclusion
    with db.connect() as conn:
        conn.execute(
            "UPDATE notes SET extracted_pdf_text = ? WHERE id = ?",
            ("Orthogonal eigenvectors and characteristic polynomial details", n1["id"]),
        )

    # List endpoint omits sourceText & extractedPdfText, while detail endpoint returns them.
    list_res = client.get("/api/v1/notes", headers={"Authorization": f"Bearer {s1_tok}"})
    assert list_res.status_code == 200
    by_id = {n["id"]: n for n in list_res.json()["notes"]}
    assert by_id[n1["id"]]["sourceText"] == ""
    assert "extractedPdfText" not in by_id[n1["id"]]

    detail_res = client.get(f"/api/v1/notes/{n1['id']}", headers={"Authorization": f"Bearer {s1_tok}"})
    assert detail_res.status_code == 200
    assert detail_res.json()["note"]["sourceText"] == "Spectral decomposition proof excerpt"
    assert "Orthogonal eigenvectors" in detail_res.json()["note"]["extractedPdfText"]

    # FTS5 searches topic, description, sourceText, and extractedPdfText; handles partial prefixes.
    for q in ("Eigen", "Cayley", "Spectral", "Orthogonal"):
        hits = client.get(f"/api/v1/notes?query={q}", headers={"Authorization": f"Bearer {s1_tok}"}).json()["notes"]
        assert [n["id"] for n in hits] == [n1["id"]], f"Expected FTS hit for {q}"

    # FTS5 special syntax characters do NOT raise 500 and hidden contributor_name is NOT matched when SHOW_FACULTY_NAME=False.
    assert client.get('/api/v1/notes?query="OR" * : - ( )', headers={"Authorization": f"Bearer {s1_tok}"}).status_code == 200
    name_leak = client.get("/api/v1/notes?query=SecretName", headers={"Authorization": f"Bearer {s1_tok}"}).json()["notes"]
    assert name_leak == []

    # Index-friendly section (lowercase input) & aiStatus (lowercase input) filters work identically.
    sec_hits = client.get("/api/v1/notes?section=cse+1&aiStatus=pending+ai+analysis", headers={"Authorization": f"Bearer {s1_tok}"}).json()["notes"]
    assert len(sec_hits) == 2

    # Faculty scope filtering still applies alongside FTS5 search.
    fac_hits = client.get("/api/v1/notes?query=Tunneling", headers={"Authorization": f"Bearer {fac_tok}"}).json()["notes"]
    assert fac_hits == []

    # Hidden note excluded even when FTS matches.
    assert client.post(
        f"/api/v1/moderation/notes/{n1['id']}/moderate",
        headers={"Authorization": f"Bearer {fac_tok}"},
        json={"action": "hide", "reason": "Test hide"},
    ).status_code == 200
    hidden_hits = client.get("/api/v1/notes?query=Eigenvalues", headers={"Authorization": f"Bearer {s1_tok}"}).json()["notes"]
    assert hidden_hits == []
    assert n2["id"] is not None


def test_gzip_middleware_compresses_large_json_but_skips_pdf_endpoints(tmp_path: Path) -> None:
    priv, pub = _generate_rsa_pair()
    cfg = _make_settings(tmp_path)
    verifier = FirebaseVerifier(cfg.firebase_project_id, fixed_keys={"test-kid": pub})
    client = TestClient(app_main.create_app(cfg, verifier=verifier))

    s1_tok = _mint_id_token(priv, project_id=cfg.firebase_project_id, uid="uid_s1", email="s1@tint.edu.in", name="Student One")
    _onboard_student(client, s1_tok, name="Student One", student_id="24100102", section="CSE 1")

    for i in range(4):
        assert client.post(
            "/api/v1/notes",
            headers={"Authorization": f"Bearer {s1_tok}"},
            data={"subjectId": "maths", "moduleNumber": "1", "topic": f"Large JSON Payload Note {i} " + ("X" * 120), "section": "CSE 1"},
            files={"file": (f"note_{i}.pdf", _sample_pdf(f"pdf-{i}") * 40, "application/pdf")},
        ).status_code == 201

    notes_res = client.get(
        "/api/v1/notes",
        headers={"Authorization": f"Bearer {s1_tok}", "Accept-Encoding": "gzip"},
    )
    assert notes_res.status_code == 200
    assert notes_res.headers.get("content-encoding") == "gzip"
    nid = notes_res.json()["notes"][0]["id"]

    # PDF preview bypasses GZipMiddleware.
    prev_res = client.get(
        f"/api/v1/notes/{nid}/preview",
        headers={"Authorization": f"Bearer {s1_tok}", "Accept-Encoding": "gzip"},
    )
    assert prev_res.status_code == 200
    assert "gzip" not in (prev_res.headers.get("content-encoding") or "").lower()
