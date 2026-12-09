from datetime import datetime, timezone
import json
import secrets

from fastapi import Depends, FastAPI, File, Form, HTTPException, Query, Request, UploadFile
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse, Response
from pydantic import BaseModel

from .ai import analyze_note_content, synthesize_module_notes
from .auth import FirebaseVerifier, extract_provider, needs_profile_completion
from .config import Settings
from .db import Database
from .pdf_utils import extract_pdf_text, read_upload_limited, validate_pdf_upload
from .subjects import SECTIONS, STATUS_PENDING, SUBJECTS, SUBJECT_BY_ID, get_module
from .object_storage import delete_note_pdf, download_filename_header, huggingface_storage_enabled, read_note_pdf, store_note_pdf


class ProfileUpdateBody(BaseModel):
    fullName: str = ""
    studentId: str = ""
    section: str = ""


class NoteUpdateBody(BaseModel):
    subjectId: str | None = None
    moduleNumber: int | None = None
    topic: str | None = None
    section: str | None = None
    description: str | None = None
    sourceText: str | None = None


class AnalyzeBody(BaseModel):
    noteId: str = ""


class SynthesizeBody(BaseModel):
    subjectId: str = ""
    moduleNumber: int = 0


def _now_iso() -> str:
    return datetime.now(timezone.utc).isoformat().replace("+00:00", "Z")


def create_app(
    settings: Settings | None = None,
    verifier: FirebaseVerifier | None = None,
) -> FastAPI:
    cfg = settings or Settings.from_env()
    cfg.data_dir.mkdir(parents=True, exist_ok=True)
    cfg.uploads_dir.mkdir(parents=True, exist_ok=True)
    db = Database(cfg.data_dir, cfg.database_url)
    fb_verifier = verifier or FirebaseVerifier(cfg.firebase_project_id)

    app = FastAPI(title="BatchNotes API", version="2.0.0")
    app.add_middleware(
        CORSMiddleware,
        allow_origins=list(cfg.cors_origins),
        allow_methods=["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
        allow_headers=["Content-Type", "Authorization"],
    )

    @app.exception_handler(HTTPException)
    async def http_exception_handler(_req: Request, exc: HTTPException) -> JSONResponse:
        return JSONResponse(status_code=exc.status_code, content={"ok": False, "error": exc.detail})

    @app.exception_handler(RequestValidationError)
    async def validation_exception_handler(_req: Request, exc: RequestValidationError) -> JSONResponse:
        first = exc.errors()[0] if exc.errors() else {}
        loc = [str(p) for p in first.get("loc", []) if p not in ("body", "query", "path")]
        field = ".".join(loc)
        msg = first.get("msg") or "Invalid request payload."
        detail = f"{field}: {msg}" if field else str(msg)
        return JSONResponse(status_code=400, content={"ok": False, "error": detail})

    def require_user(request: Request) -> dict:
        auth = request.headers.get("authorization", "")
        if not auth.lower().startswith("bearer "):
            raise HTTPException(status_code=401, detail="Authentication required. Please sign in.")
        token = auth[7:].strip()
        claims = fb_verifier.verify(token)
        if not claims:
            raise HTTPException(status_code=401, detail="Invalid or expired Firebase session. Please sign in again.")

        uid = str(claims["sub"]).strip()
        email = str(claims.get("email") or "").strip().lower()
        name = str(claims.get("name") or "").strip() or (email.split("@")[0] if "@" in email else "Student")

        with db.connect() as conn:
            row = conn.execute("SELECT * FROM students WHERE id = ?", (uid,)).fetchone()
        if row:
            student = db.student_row_to_dict(row)
            if not student["email"] and email:
                student["email"] = email
            if not student["fullName"] and name:
                student["fullName"] = name
            return student

        return {
            "id": uid,
            "provider": extract_provider(claims),
            "fullName": name,
            "email": email,
            "studentId": "",
            "section": "",
            "profileCompleted": False,
            "createdAt": "",
            "updatedAt": "",
        }

    @app.get("/")
    async def root() -> dict:
        """Friendly root response so opening the Render service URL is not a 404."""
        return {
            "ok": True,
            "service": "BatchNotes API",
            "message": "The BatchNotes backend is running.",
            "health": "/api/v1/health",
            "docs": "/docs",
        }

    @app.get("/api/v1/health")
    async def health() -> dict:
        """Render health check; verify API and configured database availability."""
        try:
            with db.connect() as conn:
                conn.execute("SELECT 1").fetchone()
            cfg.data_dir.mkdir(parents=True, exist_ok=True)
            cfg.uploads_dir.mkdir(parents=True, exist_ok=True)
        except Exception:
            return JSONResponse(
                status_code=503,
                content={"ok": False, "service": "batchnotes-fastapi-backend", "error": "Backend storage is unavailable."},
            )
        return {
            "ok": True,
            "service": "batchnotes-fastapi-backend",
            "liveAiConfigured": cfg.has_live_ai_key,
            "storageReady": True,
            "database": db.backend,
            "fileStorage": "huggingface" if huggingface_storage_enabled(cfg) else "local-fallback",
        }

    @app.get("/api/v1/subjects")
    async def list_subjects() -> dict:
        return {"ok": True, "subjects": SUBJECTS}

    @app.get("/api/v1/ai/status")
    async def ai_status() -> dict:
        return {
            "ok": True,
            "liveAiConfigured": cfg.has_live_ai_key,
            "provider": cfg.ai_provider,
            "model": cfg.gemini_model if cfg.ai_provider == "gemini" else cfg.ai_provider,
        }

    @app.get("/api/v1/auth/me")
    async def get_me(user: dict = Depends(require_user)) -> dict:
        return {"ok": True, "user": user, "needsProfileCompletion": needs_profile_completion(user)}

    @app.put("/api/v1/auth/me")
    async def put_me(body: ProfileUpdateBody, user: dict = Depends(require_user)) -> dict:
        clean_name = body.fullName.strip() or user["fullName"].strip()
        clean_id = body.studentId.strip().upper()
        clean_section = body.section.strip()

        if len(clean_name) < 2:
            raise HTTPException(status_code=400, detail="Please enter your full name.")
        if len(clean_id) < 3:
            raise HTTPException(status_code=400, detail="Please enter a valid Student ID (at least 3 characters).")
        if clean_section not in SECTIONS:
            raise HTTPException(status_code=400, detail="Please select a valid section (CSE 1 to CSE 5).")

        now = _now_iso()
        try:
            with db.connect() as conn:
                existing = conn.execute("SELECT created_at FROM students WHERE id = ?", (user["id"],)).fetchone()
                created_at = existing["created_at"] if existing else now
                conn.execute(
                    """
                    INSERT INTO students (id, provider, full_name, email, student_id, section, profile_completed, created_at, updated_at)
                    VALUES (?, ?, ?, ?, ?, ?, TRUE, ?, ?)
                    ON CONFLICT(id) DO UPDATE SET
                        full_name = excluded.full_name,
                        email = CASE WHEN excluded.email != '' THEN excluded.email ELSE students.email END,
                        student_id = excluded.student_id,
                        section = excluded.section,
                        profile_completed = TRUE,
                        updated_at = excluded.updated_at
                    """,
                    (user["id"], user["provider"], clean_name, user["email"], clean_id, clean_section, created_at, now),
                )
                row = conn.execute("SELECT * FROM students WHERE id = ?", (user["id"],)).fetchone()
        except db.integrity_error:
            raise HTTPException(status_code=409, detail="This Student ID is already registered to another student.")

        updated = db.student_row_to_dict(row)
        return {"ok": True, "user": updated, "needsProfileCompletion": False}

    @app.get("/api/v1/notes/stats")
    async def note_stats(user: dict = Depends(require_user)) -> dict:
        return {"ok": True, "stats": db.get_stats(user["id"])}

    @app.get("/api/v1/notes")
    async def list_notes(
        query: str | None = None,
        subjectId: str | None = None,
        section: str | None = None,
        module: int = Query(default=0),
        aiStatus: str | None = None,
        contributorId: str | None = None,
        _user: dict = Depends(require_user),
    ) -> dict:
        clauses: list[str] = []
        args: list[object] = []

        if subjectId and subjectId.strip():
            clauses.append("LOWER(subject_id) = LOWER(?)")
            args.append(subjectId.strip())
        if section and section.strip():
            clauses.append("LOWER(contributor_section) = LOWER(?)")
            args.append(section.strip())
        if module > 0:
            clauses.append("module_number = ?")
            args.append(module)
        if aiStatus and aiStatus.strip():
            clauses.append("LOWER(ai_status) = LOWER(?)")
            args.append(aiStatus.strip())
        if contributorId and contributorId.strip():
            clauses.append("contributor_id = ?")
            args.append(contributorId.strip())

        sql = "SELECT * FROM notes"
        if clauses:
            sql += " WHERE " + " AND ".join(clauses)
        sql += " ORDER BY created_at DESC"

        with db.connect() as conn:
            rows = conn.execute(sql, args).fetchall()

        q = (query or "").strip().lower()
        notes: list[dict] = []
        for r in rows:
            if q:
                haystack = " ".join(
                    [
                        r["topic"],
                        r["subject_name"],
                        r["module_title"],
                        r["description"],
                        r["file_name"],
                        r["contributor_name"],
                        r["contributor_section"],
                        r["source_text"],
                        r["extracted_pdf_text"],
                    ]
                ).lower()
                if q not in haystack:
                    continue
            notes.append(db.note_row_to_dict(r, include_extracted_text=False))
        return {"ok": True, "notes": notes}

    @app.post("/api/v1/notes", status_code=201)
    async def create_note(
        subjectId: str = Form(""),
        moduleNumber: str = Form(""),
        topic: str = Form(""),
        section: str = Form(""),
        description: str = Form(""),
        sourceText: str = Form(""),
        file: UploadFile = File(...),
        user: dict = Depends(require_user),
    ) -> dict:
        if needs_profile_completion(user):
            raise HTTPException(status_code=400, detail="Complete your student profile before uploading notes.")

        subject = SUBJECT_BY_ID.get(subjectId.strip().lower())
        if not subject:
            raise HTTPException(status_code=400, detail="Please choose a valid subject.")
        try:
            parsed_module = int(str(moduleNumber).strip())
        except ValueError:
            parsed_module = 0
        module = get_module(subject, parsed_module)
        if not module:
            raise HTTPException(status_code=400, detail=f"Please select a valid module for {subject['name']}.")

        clean_topic = topic.strip()
        if len(clean_topic) < 3:
            raise HTTPException(status_code=400, detail="Please enter a topic title (at least 3 characters).")
        clean_section = section.strip() or user["section"]
        if clean_section not in SECTIONS:
            raise HTTPException(status_code=400, detail="Please select a valid section (CSE 1 to CSE 5).")

        raw_bytes = await read_upload_limited(file, cfg.max_upload_bytes)
        if raw_bytes is None:
            max_mb = cfg.max_upload_bytes // (1024 * 1024)
            raise HTTPException(status_code=413, detail=f"PDF exceeds maximum allowed size ({max_mb} MB).")

        clean_name, err_code, err_msg = validate_pdf_upload(file.filename or "", raw_bytes, cfg.max_upload_bytes)
        if not clean_name:
            raise HTTPException(status_code=err_code, detail=err_msg)

        raw_ct = (file.content_type or "").strip().lower()
        file_type = "application/pdf" if raw_ct in ("", "application/octet-stream") else (file.content_type or "application/pdf")

        note_id = f"note_{int(datetime.now(timezone.utc).timestamp() * 1000)}_{secrets.token_hex(2)}"
        rel_path = store_note_pdf(
            cfg,
            subject["id"],
            module["number"],
            clean_section,
            note_id,
            clean_name,
            raw_bytes,
        )
        extracted = extract_pdf_text(raw_bytes)
        now = _now_iso()

        try:
            with db.connect() as conn:
                conn.execute(
                    """
                    INSERT INTO notes (
                        id, subject_id, subject_code, subject_name, module_number, module_title,
                        topic, description, source_text, extracted_pdf_text,
                        file_name, file_size_bytes, file_type, storage_rel_path,
                        contributor_id, contributor_name, contributor_student_id, contributor_section,
                        ai_status, ai_review_json, created_at, updated_at
                    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, ?, ?)
                    """,
                    (
                        note_id,
                        subject["id"],
                        subject["code"],
                        subject["name"],
                        module["number"],
                        module["title"],
                        clean_topic,
                        description.strip(),
                        sourceText.strip(),
                        extracted,
                        clean_name,
                        len(raw_bytes),
                        file_type,
                        rel_path,
                        user["id"],
                        user["fullName"],
                        user["studentId"],
                        clean_section,
                        STATUS_PENDING,
                        now,
                        now,
                    ),
                )
                row = conn.execute("SELECT * FROM notes WHERE id = ?", (note_id,)).fetchone()
        except Exception:
            try:
                delete_note_pdf(cfg, rel_path)
            except Exception:
                pass
            raise

        return {"ok": True, "note": db.note_row_to_dict(row, include_extracted_text=True)}

    @app.get("/api/v1/notes/{note_id}")
    async def get_note(note_id: str, _user: dict = Depends(require_user)) -> dict:
        with db.connect() as conn:
            row = conn.execute("SELECT * FROM notes WHERE id = ?", (note_id,)).fetchone()
        if not row:
            raise HTTPException(status_code=404, detail="Contribution not found.")
        return {"ok": True, "note": db.note_row_to_dict(row, include_extracted_text=True)}

    @app.patch("/api/v1/notes/{note_id}")
    async def update_note(note_id: str, body: NoteUpdateBody, user: dict = Depends(require_user)) -> dict:
        with db.connect() as conn:
            row = conn.execute("SELECT * FROM notes WHERE id = ?", (note_id,)).fetchone()
            if not row:
                raise HTTPException(status_code=404, detail="Contribution not found.")
            if row["contributor_id"] != user["id"]:
                raise HTTPException(status_code=403, detail="Only the original contributor can edit this note.")

            next_subject_id = (body.subjectId if body.subjectId is not None else row["subject_id"]).strip().lower()
            subject = SUBJECT_BY_ID.get(next_subject_id)
            if not subject:
                raise HTTPException(status_code=400, detail="Please choose a valid subject.")

            next_mod_num = body.moduleNumber if body.moduleNumber is not None else row["module_number"]
            module = get_module(subject, next_mod_num)
            if not module:
                raise HTTPException(status_code=400, detail=f"Please select a valid module for {subject['name']}.")

            next_topic = (body.topic if body.topic is not None else row["topic"]).strip()
            if len(next_topic) < 3:
                raise HTTPException(status_code=400, detail="Please enter a topic title (at least 3 characters).")

            next_section = (body.section if body.section is not None else row["contributor_section"]).strip()
            if next_section not in SECTIONS:
                raise HTTPException(status_code=400, detail="Please select a valid section (CSE 1 to CSE 5).")

            next_desc = (body.description if body.description is not None else row["description"]).strip()
            next_source = (body.sourceText if body.sourceText is not None else row["source_text"]).strip()
            now = _now_iso()

            conn.execute(
                """
                UPDATE notes
                SET subject_id = ?, subject_code = ?, subject_name = ?,
                    module_number = ?, module_title = ?, topic = ?,
                    contributor_section = ?, description = ?, source_text = ?, updated_at = ?
                WHERE id = ?
                """,
                (
                    subject["id"],
                    subject["code"],
                    subject["name"],
                    module["number"],
                    module["title"],
                    next_topic,
                    next_section,
                    next_desc,
                    next_source,
                    now,
                    note_id,
                ),
            )
            updated = conn.execute("SELECT * FROM notes WHERE id = ?", (note_id,)).fetchone()

        return {"ok": True, "note": db.note_row_to_dict(updated, include_extracted_text=True)}

    @app.get("/api/v1/notes/{note_id}/download")
    async def download_note(
        note_id: str,
        inline: bool = Query(default=False),
        _user: dict = Depends(require_user),
    ) -> Response:
        with db.connect() as conn:
            row = conn.execute("SELECT file_name, storage_rel_path FROM notes WHERE id = ?", (note_id,)).fetchone()
        if not row:
            raise HTTPException(status_code=404, detail="PDF file not found on server.")
        try:
            pdf_bytes = read_note_pdf(cfg, row["storage_rel_path"])
        except Exception:
            raise HTTPException(status_code=502, detail="Cloud file storage is temporarily unavailable.")
        if pdf_bytes is None:
            raise HTTPException(status_code=404, detail="PDF file not found in storage.")
        return Response(
            content=pdf_bytes,
            media_type="application/pdf",
            headers={"Content-Disposition": download_filename_header(row["file_name"], inline)},
        )

    @app.delete("/api/v1/notes/{note_id}")
    async def delete_note(note_id: str, user: dict = Depends(require_user)) -> dict:
        with db.connect() as conn:
            row = conn.execute(
                "SELECT contributor_id, storage_rel_path FROM notes WHERE id = ?", (note_id,)
            ).fetchone()
        if not row:
            raise HTTPException(status_code=404, detail="Contribution not found.")
        if row["contributor_id"] != user["id"]:
            raise HTTPException(status_code=403, detail="Only the original contributor can delete this note.")

        # Delete the object first. If cloud storage fails, preserve the database row.
        try:
            delete_note_pdf(cfg, row["storage_rel_path"])
        except Exception:
            raise HTTPException(status_code=502, detail="Cloud file storage is temporarily unavailable; the note was not deleted.")

        with db.connect() as conn:
            conn.execute("DELETE FROM notes WHERE id = ?", (note_id,))
        return {"ok": True, "deleted": True, "id": note_id}

    @app.post("/api/v1/ai/analyze")
    async def analyze_note(body: AnalyzeBody, _user: dict = Depends(require_user)) -> dict:
        note_id = body.noteId.strip()
        if not note_id:
            raise HTTPException(status_code=400, detail="noteId is required.")
        with db.connect() as conn:
            row = conn.execute("SELECT * FROM notes WHERE id = ?", (note_id,)).fetchone()
        if not row:
            raise HTTPException(status_code=404, detail="Contribution not found.")

        note = db.note_row_to_dict(row, include_extracted_text=True)
        review, warning = await analyze_note_content(cfg, note)
        now = _now_iso()

        with db.connect() as conn:
            cur = conn.execute(
                "UPDATE notes SET ai_status = ?, ai_review_json = ?, updated_at = ? WHERE id = ?",
                (review["outcome"], json.dumps(review), now, note_id),
            )
            if cur.rowcount == 0:
                raise HTTPException(status_code=404, detail="Contribution not found.")
            updated_row = conn.execute("SELECT * FROM notes WHERE id = ?", (note_id,)).fetchone()

        res = {
            "ok": True,
            "note": db.note_row_to_dict(updated_row, include_extracted_text=True),
            "liveAiConfigured": cfg.has_live_ai_key,
        }
        if warning:
            res["warning"] = warning
        return res

    @app.post("/api/v1/ai/synthesize")
    async def synthesize(body: SynthesizeBody, _user: dict = Depends(require_user)) -> dict:
        subject = SUBJECT_BY_ID.get(body.subjectId.strip().lower())
        if not subject:
            raise HTTPException(status_code=400, detail="Valid subjectId is required.")
        module = get_module(subject, body.moduleNumber)
        if not module:
            raise HTTPException(status_code=400, detail=f"Valid moduleNumber is required for {subject['name']}.")

        with db.connect() as conn:
            rows = conn.execute(
                "SELECT * FROM notes WHERE subject_id = ? AND module_number = ? ORDER BY created_at DESC",
                (subject["id"], module["number"]),
            ).fetchall()
        matching = [db.note_row_to_dict(r, include_extracted_text=True) for r in rows]
        result = await synthesize_module_notes(cfg, subject, module, matching)
        return {"ok": True, **result}

    return app


app = create_app()
