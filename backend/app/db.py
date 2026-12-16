from contextlib import contextmanager
from datetime import datetime, timedelta, timezone
import hashlib
import json
from pathlib import Path
import secrets
import sqlite3
from typing import Iterator

from .config import MIN_AGE
from .subjects import SECTIONS, STATUS_CORRECTION, STATUS_NEEDS_REVIEW, STATUS_PENDING, STATUS_VERIFIED, SUBJECTS

NOTE_LIST_COLUMNS = (
    "id, subject_id, subject_code, subject_name, module_number, module_title, "
    "topic, description, file_name, storage_rel_path, file_size_bytes, file_type, "
    "contributor_id, contributor_name, contributor_student_id, contributor_section, "
    "uploaded_as_role, role_tier, helpful_count, ai_status, ai_review_json, "
    "visibility, hidden_reason, soft_deleted_at, created_at, updated_at"
)


class _PostgresConnection:
    """Small compatibility adapter so existing parameterized SQL works on both databases."""

    def __init__(self, connection) -> None:
        self._connection = connection

    def execute(self, sql: str, params=()):
        # Application queries use SQLite's '?' placeholders; psycopg uses '%s'.
        return self._connection.execute(sql.replace("?", "%s"), params)


class Database:
    """Persistent PostgreSQL storage in production, SQLite for local development/tests."""

    def __init__(self, data_dir: Path, database_url: str = "") -> None:
        self.database_url = (database_url or "").strip()
        self.backend = "postgresql" if self.database_url else "sqlite"
        data_dir.mkdir(parents=True, exist_ok=True)
        self.db_path = data_dir / "batchnotes.db"
        if self.backend == "postgresql":
            import psycopg
            from psycopg.rows import dict_row

            self._psycopg = psycopg
            self._row_factory = dict_row
            self.integrity_error = psycopg.IntegrityError
        else:
            self._psycopg = None
            self._row_factory = None
            self.integrity_error = sqlite3.IntegrityError
        self._initialize()

    def _initialize(self) -> None:
        if self.backend == "postgresql":
            statements = (
                """CREATE TABLE IF NOT EXISTS students (
                    id TEXT PRIMARY KEY,
                    provider TEXT NOT NULL,
                    full_name TEXT NOT NULL,
                    email TEXT NOT NULL,
                    role TEXT NOT NULL DEFAULT 'student',
                    student_id BIGINT NULL,
                    section TEXT NOT NULL DEFAULT '',
                    profile_completed BOOLEAN NOT NULL DEFAULT FALSE,
                    age_confirmed BOOLEAN NOT NULL DEFAULT FALSE,
                    age_confirmed_min INTEGER NOT NULL DEFAULT 0,
                    age_confirmed_at TEXT NOT NULL DEFAULT '',
                    policy_version_accepted TEXT NOT NULL DEFAULT '',
                    suspended BOOLEAN NOT NULL DEFAULT FALSE,
                    suspended_reason TEXT NOT NULL DEFAULT '',
                    suspended_at TEXT NOT NULL DEFAULT '',
                    created_at TEXT NOT NULL,
                    updated_at TEXT NOT NULL
                )""",
                """CREATE UNIQUE INDEX IF NOT EXISTS idx_students_student_id
                    ON students(student_id) WHERE student_id IS NOT NULL""",
                "ALTER TABLE students ADD COLUMN IF NOT EXISTS role TEXT NOT NULL DEFAULT 'student'",
                "ALTER TABLE students ADD COLUMN IF NOT EXISTS age_confirmed BOOLEAN NOT NULL DEFAULT FALSE",
                "ALTER TABLE students ADD COLUMN IF NOT EXISTS age_confirmed_min INTEGER NOT NULL DEFAULT 0",
                "ALTER TABLE students ADD COLUMN IF NOT EXISTS age_confirmed_at TEXT NOT NULL DEFAULT ''",
                "ALTER TABLE students ADD COLUMN IF NOT EXISTS policy_version_accepted TEXT NOT NULL DEFAULT ''",
                "ALTER TABLE students ADD COLUMN IF NOT EXISTS suspended BOOLEAN NOT NULL DEFAULT FALSE",
                "ALTER TABLE students ADD COLUMN IF NOT EXISTS suspended_reason TEXT NOT NULL DEFAULT ''",
                "ALTER TABLE students ADD COLUMN IF NOT EXISTS suspended_at TEXT NOT NULL DEFAULT ''",
                "CREATE INDEX IF NOT EXISTS idx_students_suspended ON students(suspended)",
                """DO $$
                DECLARE col_type text; is_null text;
                BEGIN
                    SELECT data_type, is_nullable INTO col_type, is_null
                    FROM information_schema.columns
                    WHERE table_name = 'students' AND column_name = 'student_id';
                    IF col_type IS NOT NULL AND (col_type <> 'bigint' OR is_null = 'NO') THEN
                        DROP INDEX IF EXISTS idx_students_student_id;
                        ALTER TABLE students ALTER COLUMN student_id DROP DEFAULT;
                        ALTER TABLE students ALTER COLUMN student_id DROP NOT NULL;
                        ALTER TABLE students ALTER COLUMN student_id TYPE BIGINT
                            USING CASE WHEN student_id::text ~ '^[0-9]+$' THEN student_id::bigint ELSE NULL END;
                        CREATE UNIQUE INDEX IF NOT EXISTS idx_students_student_id
                            ON students(student_id) WHERE student_id IS NOT NULL;
                    END IF;
                END $$;""",
                """CREATE TABLE IF NOT EXISTS notes (
                    id TEXT PRIMARY KEY,
                    subject_id TEXT NOT NULL,
                    subject_code TEXT NOT NULL,
                    subject_name TEXT NOT NULL,
                    module_number INTEGER NOT NULL,
                    module_title TEXT NOT NULL,
                    topic TEXT NOT NULL,
                    description TEXT NOT NULL DEFAULT '',
                    source_text TEXT NOT NULL DEFAULT '',
                    extracted_pdf_text TEXT NOT NULL DEFAULT '',
                    file_name TEXT NOT NULL,
                    file_size_bytes BIGINT NOT NULL,
                    file_type TEXT NOT NULL,
                    storage_rel_path TEXT NOT NULL,
                    contributor_id TEXT NOT NULL,
                    contributor_name TEXT NOT NULL,
                    contributor_student_id TEXT NOT NULL,
                    contributor_section TEXT NOT NULL,
                    ai_status TEXT NOT NULL,
                    ai_review_json TEXT,
                    uploaded_as_role TEXT NOT NULL DEFAULT 'student',
                    role_tier INTEGER NOT NULL DEFAULT 1,
                    helpful_count INTEGER NOT NULL DEFAULT 0,
                    visibility TEXT NOT NULL DEFAULT 'visible',
                    hidden_reason TEXT NOT NULL DEFAULT '',
                    soft_deleted_at TEXT NOT NULL DEFAULT '',
                    created_at TEXT NOT NULL,
                    updated_at TEXT NOT NULL
                )""",
                "ALTER TABLE notes ADD COLUMN IF NOT EXISTS uploaded_as_role TEXT NOT NULL DEFAULT 'student'",
                "ALTER TABLE notes ADD COLUMN IF NOT EXISTS role_tier INTEGER NOT NULL DEFAULT 1",
                "ALTER TABLE notes ADD COLUMN IF NOT EXISTS helpful_count INTEGER NOT NULL DEFAULT 0",
                "ALTER TABLE notes ADD COLUMN IF NOT EXISTS visibility TEXT NOT NULL DEFAULT 'visible'",
                "ALTER TABLE notes ADD COLUMN IF NOT EXISTS hidden_reason TEXT NOT NULL DEFAULT ''",
                "ALTER TABLE notes ADD COLUMN IF NOT EXISTS soft_deleted_at TEXT NOT NULL DEFAULT ''",
                """UPDATE notes
                   SET role_tier = CASE uploaded_as_role WHEN 'faculty' THEN 3 WHEN 'cr' THEN 2 ELSE 1 END
                   WHERE role_tier != CASE uploaded_as_role WHEN 'faculty' THEN 3 WHEN 'cr' THEN 2 ELSE 1 END""",
                "CREATE INDEX IF NOT EXISTS idx_notes_visibility ON notes(visibility)",
                "CREATE INDEX IF NOT EXISTS idx_notes_recommended ON notes(visibility, role_tier DESC, helpful_count DESC, created_at DESC, id DESC)",
                "CREATE INDEX IF NOT EXISTS idx_notes_newest ON notes(visibility, created_at DESC, id DESC)",
                "CREATE INDEX IF NOT EXISTS idx_notes_helpful ON notes(visibility, helpful_count DESC, created_at DESC, id DESC)",
                "CREATE INDEX IF NOT EXISTS idx_notes_subj_recommended ON notes(visibility, subject_id, role_tier DESC, helpful_count DESC, created_at DESC, id DESC)",
                "CREATE INDEX IF NOT EXISTS idx_notes_section ON notes(visibility, contributor_section)",
                "CREATE INDEX IF NOT EXISTS idx_notes_ai_status ON notes(visibility, ai_status)",
                "ALTER TABLE notes ADD COLUMN IF NOT EXISTS search_tsv TSVECTOR",
                "CREATE INDEX IF NOT EXISTS idx_notes_search_tsv ON notes USING GIN(search_tsv)",
                """CREATE OR REPLACE FUNCTION notes_search_tsv_update() RETURNS trigger AS $$
                BEGIN
                    NEW.search_tsv := to_tsvector(
                        'simple',
                        coalesce(NEW.topic, '') || ' ' ||
                        coalesce(NEW.subject_name, '') || ' ' ||
                        coalesce(NEW.module_title, '') || ' ' ||
                        coalesce(NEW.description, '') || ' ' ||
                        coalesce(NEW.file_name, '') || ' ' ||
                        coalesce(NEW.contributor_student_id, '') || ' ' ||
                        coalesce(NEW.contributor_section, '') || ' ' ||
                        coalesce(NEW.source_text, '') || ' ' ||
                        coalesce(NEW.extracted_pdf_text, '') || ' ' ||
                        CASE WHEN NEW.uploaded_as_role = 'faculty' THEN coalesce(NEW.contributor_name, '') ELSE '' END
                    );
                    RETURN NEW;
                END
                $$ LANGUAGE plpgsql""",
                "DROP TRIGGER IF EXISTS trg_notes_search_tsv ON notes",
                """CREATE TRIGGER trg_notes_search_tsv
                   BEFORE INSERT OR UPDATE ON notes
                   FOR EACH ROW EXECUTE FUNCTION notes_search_tsv_update()""",
                """UPDATE notes SET search_tsv = to_tsvector(
                    'simple',
                    coalesce(topic, '') || ' ' ||
                    coalesce(subject_name, '') || ' ' ||
                    coalesce(module_title, '') || ' ' ||
                    coalesce(description, '') || ' ' ||
                    coalesce(file_name, '') || ' ' ||
                    coalesce(contributor_student_id, '') || ' ' ||
                    coalesce(contributor_section, '') || ' ' ||
                    coalesce(source_text, '') || ' ' ||
                    coalesce(extracted_pdf_text, '') || ' ' ||
                    CASE WHEN uploaded_as_role = 'faculty' THEN coalesce(contributor_name, '') ELSE '' END
                ) WHERE search_tsv IS NULL""",
                """CREATE TABLE IF NOT EXISTS note_votes (
                    note_id TEXT NOT NULL,
                    user_id TEXT NOT NULL,
                    created_at TEXT NOT NULL,
                    PRIMARY KEY (note_id, user_id)
                )""",
                "CREATE INDEX IF NOT EXISTS idx_note_votes_user ON note_votes(user_id)",
                """CREATE TABLE IF NOT EXISTS reports (
                    id TEXT PRIMARY KEY,
                    note_id TEXT NOT NULL,
                    reporter_user_id TEXT NOT NULL,
                    reason TEXT NOT NULL,
                    details TEXT NOT NULL DEFAULT '',
                    status TEXT NOT NULL DEFAULT 'open',
                    cr_reviewed_by TEXT NOT NULL DEFAULT '',
                    cr_reviewed_at TEXT NOT NULL DEFAULT '',
                    cr_decision TEXT NOT NULL DEFAULT '',
                    cr_reason TEXT NOT NULL DEFAULT '',
                    created_at TEXT NOT NULL,
                    resolved_by TEXT NOT NULL DEFAULT '',
                    resolved_at TEXT NOT NULL DEFAULT '',
                    resolution_note TEXT NOT NULL DEFAULT ''
                )""",
                "ALTER TABLE reports ADD COLUMN IF NOT EXISTS cr_reviewed_by TEXT NOT NULL DEFAULT ''",
                "ALTER TABLE reports ADD COLUMN IF NOT EXISTS cr_reviewed_at TEXT NOT NULL DEFAULT ''",
                "ALTER TABLE reports ADD COLUMN IF NOT EXISTS cr_decision TEXT NOT NULL DEFAULT ''",
                "ALTER TABLE reports ADD COLUMN IF NOT EXISTS cr_reason TEXT NOT NULL DEFAULT ''",
                "CREATE INDEX IF NOT EXISTS idx_reports_status ON reports(status)",
                "CREATE INDEX IF NOT EXISTS idx_reports_note ON reports(note_id)",
                "DROP INDEX IF EXISTS idx_reports_open_unique",
                """CREATE UNIQUE INDEX IF NOT EXISTS idx_reports_active_unique
                    ON reports(note_id, reporter_user_id) WHERE status IN ('open', 'cr_confirmed', 'cr_rejected')""",
                """CREATE TABLE IF NOT EXISTS note_contests (
                    id TEXT PRIMARY KEY,
                    note_id TEXT NOT NULL,
                    uploader_id TEXT NOT NULL,
                    reason TEXT NOT NULL DEFAULT '',
                    status TEXT NOT NULL DEFAULT 'open',
                    created_at TEXT NOT NULL,
                    reviewed_by TEXT NOT NULL DEFAULT '',
                    reviewed_at TEXT NOT NULL DEFAULT '',
                    review_note TEXT NOT NULL DEFAULT ''
                )""",
                "CREATE INDEX IF NOT EXISTS idx_note_contests_note ON note_contests(note_id)",
                "CREATE INDEX IF NOT EXISTS idx_note_contests_status ON note_contests(status)",
                """CREATE UNIQUE INDEX IF NOT EXISTS idx_note_contests_one_open
                    ON note_contests(note_id) WHERE status = 'open'""",
                """CREATE TABLE IF NOT EXISTS user_flags (
                    id TEXT PRIMARY KEY,
                    target_user_id TEXT NOT NULL,
                    flagged_by TEXT NOT NULL,
                    reason TEXT NOT NULL DEFAULT '',
                    status TEXT NOT NULL DEFAULT 'open',
                    created_at TEXT NOT NULL,
                    reviewed_by TEXT NOT NULL DEFAULT '',
                    reviewed_at TEXT NOT NULL DEFAULT '',
                    resolution_note TEXT NOT NULL DEFAULT ''
                )""",
                "CREATE INDEX IF NOT EXISTS idx_user_flags_status ON user_flags(status, created_at DESC)",
                """CREATE UNIQUE INDEX IF NOT EXISTS idx_user_flags_one_open
                    ON user_flags(target_user_id, flagged_by) WHERE status = 'open'""",
                """CREATE TABLE IF NOT EXISTS audit_log (
                    id TEXT PRIMARY KEY,
                    admin_uid TEXT NOT NULL DEFAULT '',
                    actor_user_id TEXT NOT NULL DEFAULT '',
                    actor_role TEXT NOT NULL DEFAULT 'super_admin',
                    action TEXT NOT NULL,
                    target_type TEXT NOT NULL,
                    target_id TEXT NOT NULL,
                    scope TEXT NOT NULL DEFAULT '',
                    reason TEXT NOT NULL DEFAULT '',
                    created_at TEXT NOT NULL
                )""",
                "ALTER TABLE audit_log ADD COLUMN IF NOT EXISTS actor_user_id TEXT NOT NULL DEFAULT ''",
                "ALTER TABLE audit_log ADD COLUMN IF NOT EXISTS actor_role TEXT NOT NULL DEFAULT 'super_admin'",
                "ALTER TABLE audit_log ADD COLUMN IF NOT EXISTS scope TEXT NOT NULL DEFAULT ''",
                "UPDATE audit_log SET actor_user_id = admin_uid WHERE actor_user_id = '' AND admin_uid != ''",
                "CREATE INDEX IF NOT EXISTS idx_audit_log_created ON audit_log(created_at)",
                """CREATE TABLE IF NOT EXISTS user_roles (
                    id TEXT PRIMARY KEY,
                    user_id TEXT NOT NULL,
                    role TEXT NOT NULL,
                    scope_type TEXT NOT NULL,
                    scope_value TEXT NOT NULL DEFAULT '',
                    granted_by TEXT NOT NULL,
                    granted_at TEXT NOT NULL,
                    expires_at TEXT NOT NULL DEFAULT '',
                    revoked_at TEXT NOT NULL DEFAULT ''
                )""",
                "CREATE INDEX IF NOT EXISTS idx_user_roles_user ON user_roles(user_id, revoked_at)",
                "CREATE INDEX IF NOT EXISTS idx_user_roles_expires ON user_roles(expires_at)",
                """CREATE UNIQUE INDEX IF NOT EXISTS idx_user_roles_one_active
                    ON user_roles(user_id) WHERE revoked_at = ''""",
                """CREATE TABLE IF NOT EXISTS module_documents (
                    id TEXT PRIMARY KEY,
                    subject_id TEXT NOT NULL,
                    subject_code TEXT NOT NULL,
                    subject_name TEXT NOT NULL,
                    module_number INTEGER NOT NULL,
                    module_title TEXT NOT NULL,
                    contribution_count INTEGER NOT NULL,
                    status TEXT NOT NULL DEFAULT 'draft',
                    file_name TEXT NOT NULL,
                    storage_rel_path TEXT NOT NULL,
                    synthesized_markdown TEXT NOT NULL,
                    generated_by TEXT NOT NULL,
                    reviewed_by TEXT NOT NULL DEFAULT '',
                    reviewed_at TEXT NOT NULL DEFAULT '',
                    created_at TEXT NOT NULL,
                    updated_at TEXT NOT NULL
                )""",
                "CREATE INDEX IF NOT EXISTS idx_module_documents_module ON module_documents(subject_id, module_number)",
                """CREATE TABLE IF NOT EXISTS faculty_assignments (
                    id TEXT PRIMARY KEY,
                    faculty_id TEXT NOT NULL,
                    subject_id TEXT NOT NULL,
                    section TEXT NOT NULL DEFAULT '',
                    active BOOLEAN NOT NULL DEFAULT TRUE,
                    created_at TEXT NOT NULL,
                    updated_at TEXT NOT NULL
                )""",
                "CREATE INDEX IF NOT EXISTS idx_faculty_assignments_faculty ON faculty_assignments(faculty_id, active)",
                """CREATE TABLE IF NOT EXISTS storage_cleanup_jobs (
                    id TEXT PRIMARY KEY,
                    user_id TEXT NOT NULL,
                    storage_rel_path TEXT NOT NULL,
                    attempts INTEGER NOT NULL DEFAULT 1,
                    last_error TEXT NOT NULL DEFAULT '',
                    created_at TEXT NOT NULL,
                    updated_at TEXT NOT NULL
                )""",
                "CREATE INDEX IF NOT EXISTS idx_storage_cleanup_jobs_user ON storage_cleanup_jobs(user_id)",
                "CREATE INDEX IF NOT EXISTS idx_notes_subject_mod ON notes(subject_id, module_number)",
                "CREATE INDEX IF NOT EXISTS idx_notes_contributor ON notes(contributor_id)",
            )
            with self.connect() as conn:
                for statement in statements:
                    conn.execute(statement)
        else:
            with self.connect() as conn:
                conn.executescript(
                    """
                    CREATE TABLE IF NOT EXISTS students (
                        id TEXT PRIMARY KEY,
                        provider TEXT NOT NULL,
                        full_name TEXT NOT NULL,
                        email TEXT NOT NULL,
                    role TEXT NOT NULL DEFAULT 'student',
                        student_id INTEGER NULL,
                        section TEXT NOT NULL DEFAULT '',
                        profile_completed INTEGER NOT NULL DEFAULT 0,
                        age_confirmed INTEGER NOT NULL DEFAULT 0,
                        age_confirmed_min INTEGER NOT NULL DEFAULT 0,
                        age_confirmed_at TEXT NOT NULL DEFAULT '',
                        policy_version_accepted TEXT NOT NULL DEFAULT '',
                        suspended INTEGER NOT NULL DEFAULT 0,
                        suspended_reason TEXT NOT NULL DEFAULT '',
                        suspended_at TEXT NOT NULL DEFAULT '',
                        created_at TEXT NOT NULL,
                        updated_at TEXT NOT NULL
                    );
                    CREATE UNIQUE INDEX IF NOT EXISTS idx_students_student_id
                        ON students(student_id) WHERE student_id IS NOT NULL;

                    CREATE TABLE IF NOT EXISTS notes (
                        id TEXT PRIMARY KEY,
                        subject_id TEXT NOT NULL,
                        subject_code TEXT NOT NULL,
                        subject_name TEXT NOT NULL,
                        module_number INTEGER NOT NULL,
                        module_title TEXT NOT NULL,
                        topic TEXT NOT NULL,
                        description TEXT NOT NULL DEFAULT '',
                        source_text TEXT NOT NULL DEFAULT '',
                        extracted_pdf_text TEXT NOT NULL DEFAULT '',
                        file_name TEXT NOT NULL,
                        file_size_bytes INTEGER NOT NULL,
                        file_type TEXT NOT NULL,
                        storage_rel_path TEXT NOT NULL,
                        contributor_id TEXT NOT NULL,
                        contributor_name TEXT NOT NULL,
                        contributor_student_id TEXT NOT NULL,
                        contributor_section TEXT NOT NULL,
                        ai_status TEXT NOT NULL,
                        ai_review_json TEXT,
                        uploaded_as_role TEXT NOT NULL DEFAULT 'student',
                        role_tier INTEGER NOT NULL DEFAULT 1,
                        helpful_count INTEGER NOT NULL DEFAULT 0,
                        visibility TEXT NOT NULL DEFAULT 'visible',
                        hidden_reason TEXT NOT NULL DEFAULT '',
                        soft_deleted_at TEXT NOT NULL DEFAULT '',
                        created_at TEXT NOT NULL,
                        updated_at TEXT NOT NULL
                    );
                    CREATE TABLE IF NOT EXISTS note_votes (
                        note_id TEXT NOT NULL,
                        user_id TEXT NOT NULL,
                        created_at TEXT NOT NULL,
                        PRIMARY KEY (note_id, user_id)
                    );
                    CREATE INDEX IF NOT EXISTS idx_note_votes_user ON note_votes(user_id);

                    CREATE TABLE IF NOT EXISTS reports (
                        id TEXT PRIMARY KEY,
                        note_id TEXT NOT NULL,
                        reporter_user_id TEXT NOT NULL,
                        reason TEXT NOT NULL,
                        details TEXT NOT NULL DEFAULT '',
                        status TEXT NOT NULL DEFAULT 'open',
                        cr_reviewed_by TEXT NOT NULL DEFAULT '',
                        cr_reviewed_at TEXT NOT NULL DEFAULT '',
                        cr_decision TEXT NOT NULL DEFAULT '',
                        cr_reason TEXT NOT NULL DEFAULT '',
                        created_at TEXT NOT NULL,
                        resolved_by TEXT NOT NULL DEFAULT '',
                        resolved_at TEXT NOT NULL DEFAULT '',
                        resolution_note TEXT NOT NULL DEFAULT ''
                    );
                    CREATE INDEX IF NOT EXISTS idx_reports_status ON reports(status);
                    CREATE INDEX IF NOT EXISTS idx_reports_note ON reports(note_id);
                    DROP INDEX IF EXISTS idx_reports_open_unique;
                    CREATE UNIQUE INDEX IF NOT EXISTS idx_reports_active_unique
                        ON reports(note_id, reporter_user_id) WHERE status IN ('open', 'cr_confirmed', 'cr_rejected');

                    CREATE TABLE IF NOT EXISTS note_contests (
                        id TEXT PRIMARY KEY,
                        note_id TEXT NOT NULL,
                        uploader_id TEXT NOT NULL,
                        reason TEXT NOT NULL DEFAULT '',
                        status TEXT NOT NULL DEFAULT 'open',
                        created_at TEXT NOT NULL,
                        reviewed_by TEXT NOT NULL DEFAULT '',
                        reviewed_at TEXT NOT NULL DEFAULT '',
                        review_note TEXT NOT NULL DEFAULT ''
                    );
                    CREATE INDEX IF NOT EXISTS idx_note_contests_note ON note_contests(note_id);
                    CREATE INDEX IF NOT EXISTS idx_note_contests_status ON note_contests(status);
                    CREATE UNIQUE INDEX IF NOT EXISTS idx_note_contests_one_open
                        ON note_contests(note_id) WHERE status = 'open';

                    CREATE TABLE IF NOT EXISTS audit_log (
                        id TEXT PRIMARY KEY,
                        admin_uid TEXT NOT NULL DEFAULT '',
                        actor_user_id TEXT NOT NULL DEFAULT '',
                        actor_role TEXT NOT NULL DEFAULT 'super_admin',
                        action TEXT NOT NULL,
                        target_type TEXT NOT NULL,
                        target_id TEXT NOT NULL,
                        scope TEXT NOT NULL DEFAULT '',
                        reason TEXT NOT NULL DEFAULT '',
                        created_at TEXT NOT NULL
                    );
                    CREATE INDEX IF NOT EXISTS idx_audit_log_created ON audit_log(created_at);

                    CREATE TABLE IF NOT EXISTS user_roles (
                        id TEXT PRIMARY KEY,
                        user_id TEXT NOT NULL,
                        role TEXT NOT NULL,
                        scope_type TEXT NOT NULL,
                        scope_value TEXT NOT NULL DEFAULT '',
                        granted_by TEXT NOT NULL,
                        granted_at TEXT NOT NULL,
                        expires_at TEXT NOT NULL DEFAULT '',
                        revoked_at TEXT NOT NULL DEFAULT ''
                    );
                    CREATE INDEX IF NOT EXISTS idx_user_roles_user ON user_roles(user_id, revoked_at);
                    CREATE INDEX IF NOT EXISTS idx_user_roles_expires ON user_roles(expires_at);
                    CREATE UNIQUE INDEX IF NOT EXISTS idx_user_roles_one_active
                        ON user_roles(user_id) WHERE revoked_at = '';

                    CREATE TABLE IF NOT EXISTS user_flags (
                        id TEXT PRIMARY KEY,
                        target_user_id TEXT NOT NULL,
                        flagged_by TEXT NOT NULL,
                        reason TEXT NOT NULL DEFAULT '',
                        status TEXT NOT NULL DEFAULT 'open',
                        created_at TEXT NOT NULL,
                        reviewed_by TEXT NOT NULL DEFAULT '',
                        reviewed_at TEXT NOT NULL DEFAULT '',
                        resolution_note TEXT NOT NULL DEFAULT ''
                    );
                    CREATE INDEX IF NOT EXISTS idx_user_flags_status ON user_flags(status, created_at DESC);
                    CREATE UNIQUE INDEX IF NOT EXISTS idx_user_flags_one_open
                        ON user_flags(target_user_id, flagged_by) WHERE status = 'open';

                    CREATE TABLE IF NOT EXISTS module_documents (
                        id TEXT PRIMARY KEY,
                        subject_id TEXT NOT NULL,
                        subject_code TEXT NOT NULL,
                        subject_name TEXT NOT NULL,
                        module_number INTEGER NOT NULL,
                        module_title TEXT NOT NULL,
                        contribution_count INTEGER NOT NULL,
                        status TEXT NOT NULL DEFAULT 'draft',
                        file_name TEXT NOT NULL,
                        storage_rel_path TEXT NOT NULL,
                        synthesized_markdown TEXT NOT NULL,
                        generated_by TEXT NOT NULL,
                        reviewed_by TEXT NOT NULL DEFAULT '',
                        reviewed_at TEXT NOT NULL DEFAULT '',
                        created_at TEXT NOT NULL,
                        updated_at TEXT NOT NULL
                    );
                    CREATE INDEX IF NOT EXISTS idx_module_documents_module ON module_documents(subject_id, module_number);

                    CREATE TABLE IF NOT EXISTS faculty_assignments (
                        id TEXT PRIMARY KEY,
                        faculty_id TEXT NOT NULL,
                        subject_id TEXT NOT NULL,
                        section TEXT NOT NULL DEFAULT '',
                        active INTEGER NOT NULL DEFAULT 1,
                        created_at TEXT NOT NULL,
                        updated_at TEXT NOT NULL
                    );
                    CREATE INDEX IF NOT EXISTS idx_faculty_assignments_faculty ON faculty_assignments(faculty_id, active);
                    CREATE TABLE IF NOT EXISTS storage_cleanup_jobs (
                        id TEXT PRIMARY KEY,
                        user_id TEXT NOT NULL,
                        storage_rel_path TEXT NOT NULL,
                        attempts INTEGER NOT NULL DEFAULT 1,
                        last_error TEXT NOT NULL DEFAULT '',
                        created_at TEXT NOT NULL,
                        updated_at TEXT NOT NULL
                    );
                    CREATE INDEX IF NOT EXISTS idx_storage_cleanup_jobs_user ON storage_cleanup_jobs(user_id);
                    CREATE INDEX IF NOT EXISTS idx_notes_subject_mod ON notes(subject_id, module_number);
                    CREATE INDEX IF NOT EXISTS idx_notes_contributor ON notes(contributor_id);
                    """
                )
                table_info = conn.execute("PRAGMA table_info(students)").fetchall()
                columns = {row["name"] for row in table_info}
                if "role" not in columns:
                    conn.execute("ALTER TABLE students ADD COLUMN role TEXT NOT NULL DEFAULT 'student'")
                if "age_confirmed" not in columns:
                    conn.execute("ALTER TABLE students ADD COLUMN age_confirmed INTEGER NOT NULL DEFAULT 0")
                if "age_confirmed_min" not in columns:
                    conn.execute("ALTER TABLE students ADD COLUMN age_confirmed_min INTEGER NOT NULL DEFAULT 0")
                if "age_confirmed_at" not in columns:
                    conn.execute("ALTER TABLE students ADD COLUMN age_confirmed_at TEXT NOT NULL DEFAULT ''")
                if "policy_version_accepted" not in columns:
                    conn.execute("ALTER TABLE students ADD COLUMN policy_version_accepted TEXT NOT NULL DEFAULT ''")
                if "suspended" not in columns:
                    conn.execute("ALTER TABLE students ADD COLUMN suspended INTEGER NOT NULL DEFAULT 0")
                if "suspended_reason" not in columns:
                    conn.execute("ALTER TABLE students ADD COLUMN suspended_reason TEXT NOT NULL DEFAULT ''")
                if "suspended_at" not in columns:
                    conn.execute("ALTER TABLE students ADD COLUMN suspended_at TEXT NOT NULL DEFAULT ''")
                table_info = conn.execute("PRAGMA table_info(students)").fetchall()
                student_id_col = next((row for row in table_info if row["name"] == "student_id"), None)
                if student_id_col is not None and (
                    int(student_id_col["notnull"]) == 1
                    or str(student_id_col["type"]).upper() != "INTEGER"
                ):
                    conn.executescript(
                        """
                        DROP INDEX IF EXISTS idx_students_student_id;
                        ALTER TABLE students RENAME TO students_legacy_migr;
                        CREATE TABLE students (
                            id TEXT PRIMARY KEY,
                            provider TEXT NOT NULL,
                            full_name TEXT NOT NULL,
                            email TEXT NOT NULL,
                            role TEXT NOT NULL DEFAULT 'student',
                            student_id INTEGER NULL,
                            section TEXT NOT NULL DEFAULT '',
                            profile_completed INTEGER NOT NULL DEFAULT 0,
                            age_confirmed INTEGER NOT NULL DEFAULT 0,
                            age_confirmed_min INTEGER NOT NULL DEFAULT 0,
                            age_confirmed_at TEXT NOT NULL DEFAULT '',
                            policy_version_accepted TEXT NOT NULL DEFAULT '',
                            suspended INTEGER NOT NULL DEFAULT 0,
                            suspended_reason TEXT NOT NULL DEFAULT '',
                            suspended_at TEXT NOT NULL DEFAULT '',
                            created_at TEXT NOT NULL,
                            updated_at TEXT NOT NULL
                        );
                        INSERT INTO students (
                            id, provider, full_name, email, role, student_id, section,
                            profile_completed, age_confirmed, age_confirmed_min, age_confirmed_at,
                            policy_version_accepted, suspended, suspended_reason, suspended_at,
                            created_at, updated_at
                        )
                        SELECT
                            id, provider, full_name, email, role,
                            CASE
                                WHEN TRIM(COALESCE(CAST(student_id AS TEXT), '')) GLOB '[0-9]*'
                                     AND TRIM(COALESCE(CAST(student_id AS TEXT), '')) NOT GLOB '*[^0-9]*'
                                THEN CAST(TRIM(CAST(student_id AS TEXT)) AS INTEGER)
                                ELSE NULL
                            END,
                            section, profile_completed, age_confirmed, age_confirmed_min, age_confirmed_at,
                            policy_version_accepted, suspended, suspended_reason, suspended_at,
                            created_at, updated_at
                        FROM students_legacy_migr;
                        DROP TABLE students_legacy_migr;
                        CREATE UNIQUE INDEX IF NOT EXISTS idx_students_student_id
                            ON students(student_id) WHERE student_id IS NOT NULL;
                        """
                    )
                conn.execute("CREATE INDEX IF NOT EXISTS idx_students_suspended ON students(suspended)")
                note_columns = {row["name"] for row in conn.execute("PRAGMA table_info(notes)").fetchall()}
                if "uploaded_as_role" not in note_columns:
                    conn.execute("ALTER TABLE notes ADD COLUMN uploaded_as_role TEXT NOT NULL DEFAULT 'student'")
                if "role_tier" not in note_columns:
                    conn.execute("ALTER TABLE notes ADD COLUMN role_tier INTEGER NOT NULL DEFAULT 1")
                if "helpful_count" not in note_columns:
                    conn.execute("ALTER TABLE notes ADD COLUMN helpful_count INTEGER NOT NULL DEFAULT 0")
                if "visibility" not in note_columns:
                    conn.execute("ALTER TABLE notes ADD COLUMN visibility TEXT NOT NULL DEFAULT 'visible'")
                if "hidden_reason" not in note_columns:
                    conn.execute("ALTER TABLE notes ADD COLUMN hidden_reason TEXT NOT NULL DEFAULT ''")
                if "soft_deleted_at" not in note_columns:
                    conn.execute("ALTER TABLE notes ADD COLUMN soft_deleted_at TEXT NOT NULL DEFAULT ''")
                conn.execute(
                    """
                    UPDATE notes
                    SET role_tier = CASE uploaded_as_role WHEN 'faculty' THEN 3 WHEN 'cr' THEN 2 ELSE 1 END
                    WHERE role_tier != CASE uploaded_as_role WHEN 'faculty' THEN 3 WHEN 'cr' THEN 2 ELSE 1 END
                    """
                )
                conn.execute("CREATE INDEX IF NOT EXISTS idx_notes_visibility ON notes(visibility)")
                report_columns = {row["name"] for row in conn.execute("PRAGMA table_info(reports)").fetchall()}
                if "cr_reviewed_by" not in report_columns:
                    conn.execute("ALTER TABLE reports ADD COLUMN cr_reviewed_by TEXT NOT NULL DEFAULT ''")
                if "cr_reviewed_at" not in report_columns:
                    conn.execute("ALTER TABLE reports ADD COLUMN cr_reviewed_at TEXT NOT NULL DEFAULT ''")
                if "cr_decision" not in report_columns:
                    conn.execute("ALTER TABLE reports ADD COLUMN cr_decision TEXT NOT NULL DEFAULT ''")
                if "cr_reason" not in report_columns:
                    conn.execute("ALTER TABLE reports ADD COLUMN cr_reason TEXT NOT NULL DEFAULT ''")
                conn.execute(
                    "CREATE INDEX IF NOT EXISTS idx_notes_recommended ON notes(visibility, role_tier DESC, helpful_count DESC, created_at DESC, id DESC)"
                )
                conn.execute(
                    "CREATE INDEX IF NOT EXISTS idx_notes_newest ON notes(visibility, created_at DESC, id DESC)"
                )
                conn.execute("CREATE INDEX IF NOT EXISTS idx_notes_section ON notes(visibility, contributor_section)")
                conn.execute("CREATE INDEX IF NOT EXISTS idx_notes_ai_status ON notes(visibility, ai_status)")
                conn.executescript(
                    """
                    CREATE VIRTUAL TABLE IF NOT EXISTS notes_fts USING fts5(
                        note_id UNINDEXED,
                        topic,
                        subject_name,
                        module_title,
                        description,
                        file_name,
                        contributor_student_id,
                        contributor_section,
                        source_text,
                        extracted_pdf_text,
                        contributor_name,
                        tokenize='unicode61'
                    );
                    CREATE TRIGGER IF NOT EXISTS notes_fts_ai AFTER INSERT ON notes BEGIN
                        INSERT INTO notes_fts(
                            note_id, topic, subject_name, module_title, description, file_name,
                            contributor_student_id, contributor_section, source_text, extracted_pdf_text, contributor_name
                        ) VALUES (
                            new.id, new.topic, new.subject_name, new.module_title, new.description, new.file_name,
                            new.contributor_student_id, new.contributor_section, new.source_text, new.extracted_pdf_text,
                            CASE WHEN new.uploaded_as_role = 'faculty' THEN new.contributor_name ELSE '' END
                        );
                    END;
                    CREATE TRIGGER IF NOT EXISTS notes_fts_au AFTER UPDATE ON notes BEGIN
                        DELETE FROM notes_fts WHERE note_id = old.id;
                        INSERT INTO notes_fts(
                            note_id, topic, subject_name, module_title, description, file_name,
                            contributor_student_id, contributor_section, source_text, extracted_pdf_text, contributor_name
                        ) VALUES (
                            new.id, new.topic, new.subject_name, new.module_title, new.description, new.file_name,
                            new.contributor_student_id, new.contributor_section, new.source_text, new.extracted_pdf_text,
                            CASE WHEN new.uploaded_as_role = 'faculty' THEN new.contributor_name ELSE '' END
                        );
                    END;
                    CREATE TRIGGER IF NOT EXISTS notes_fts_ad AFTER DELETE ON notes BEGIN
                        DELETE FROM notes_fts WHERE note_id = old.id;
                    END;
                    INSERT INTO notes_fts(
                        note_id, topic, subject_name, module_title, description, file_name,
                        contributor_student_id, contributor_section, source_text, extracted_pdf_text, contributor_name
                    )
                    SELECT
                        id, topic, subject_name, module_title, description, file_name,
                        contributor_student_id, contributor_section, source_text, extracted_pdf_text,
                        CASE WHEN uploaded_as_role = 'faculty' THEN contributor_name ELSE '' END
                    FROM notes
                    WHERE id NOT IN (SELECT note_id FROM notes_fts);
                    """
                )
                conn.execute(
                    "CREATE INDEX IF NOT EXISTS idx_notes_helpful ON notes(visibility, helpful_count DESC, created_at DESC, id DESC)"
                )
                conn.execute(
                    "CREATE INDEX IF NOT EXISTS idx_notes_subj_recommended ON notes(visibility, subject_id, role_tier DESC, helpful_count DESC, created_at DESC, id DESC)"
                )
                audit_columns = {row["name"] for row in conn.execute("PRAGMA table_info(audit_log)").fetchall()}
                if "actor_user_id" not in audit_columns:
                    conn.execute("ALTER TABLE audit_log ADD COLUMN actor_user_id TEXT NOT NULL DEFAULT ''")
                if "actor_role" not in audit_columns:
                    conn.execute("ALTER TABLE audit_log ADD COLUMN actor_role TEXT NOT NULL DEFAULT 'super_admin'")
                if "scope" not in audit_columns:
                    conn.execute("ALTER TABLE audit_log ADD COLUMN scope TEXT NOT NULL DEFAULT ''")
                conn.execute(
                    "UPDATE audit_log SET actor_user_id = admin_uid WHERE actor_user_id = '' AND admin_uid != ''"
                )

    @contextmanager
    def connect(self) -> Iterator:
        if self.backend == "postgresql":
            connection = self._psycopg.connect(
                self.database_url,
                row_factory=self._row_factory,
                connect_timeout=10,
            )
            try:
                yield _PostgresConnection(connection)
                connection.commit()
            except Exception:
                connection.rollback()
                raise
            finally:
                connection.close()
            return

        conn = sqlite3.connect(self.db_path, timeout=15)
        conn.row_factory = sqlite3.Row
        conn.execute("PRAGMA journal_mode=WAL;")
        try:
            yield conn
            conn.commit()
        except Exception:
            conn.rollback()
            raise
        finally:
            conn.close()

    @staticmethod
    def student_row_to_dict(row, min_age: int = MIN_AGE) -> dict:
        confirmed_min = int(row["age_confirmed_min"])
        return {
            "id": row["id"],
            "provider": row["provider"],
            "fullName": row["full_name"],
            "email": row["email"],
            "role": row["role"],
            "studentId": str(row["student_id"]) if row["student_id"] is not None else "",
            "section": row["section"],
            "profileCompleted": bool(row["profile_completed"]),
            "ageConfirmedMin": confirmed_min,
            "ageConfirmed": confirmed_min >= min_age,
            "minAge": min_age,
            "ageConfirmedAt": row["age_confirmed_at"],
            "policyVersionAccepted": row["policy_version_accepted"],
            "suspended": bool(row["suspended"]),
            "suspendedReason": row["suspended_reason"],
            "suspendedAt": row["suspended_at"],
            "createdAt": row["created_at"],
            "updatedAt": row["updated_at"],
        }

    @staticmethod
    def module_document_row_to_dict(row) -> dict:
        return {
            "id": row["id"],
            "subjectId": row["subject_id"],
            "subjectCode": row["subject_code"],
            "subjectName": row["subject_name"],
            "moduleNumber": row["module_number"],
            "moduleTitle": row["module_title"],
            "contributionCount": row["contribution_count"],
            "status": row["status"],
            "fileName": row["file_name"],
            "downloadUrl": f"/api/v1/module-documents/{row['id']}/download",
            "generatedBy": row["generated_by"],
            "reviewedBy": row["reviewed_by"],
            "reviewedAt": row["reviewed_at"],
            "createdAt": row["created_at"],
            "updatedAt": row["updated_at"],
        }

    @staticmethod
    def note_row_to_dict(
        row,
        include_extracted_text: bool = True,
        *,
        show_faculty_name: bool = False,
        user_has_voted: bool | None = None,
    ) -> dict:
        row_keys = set(row.keys())
        has_file = bool(row["storage_rel_path"])
        uploaded_as_role = str(row["uploaded_as_role"] or "student")
        # Treat user-submitted content as potentially from minors: never expose student/CR full names,
        # and only expose faculty names when SHOW_FACULTY_NAME is explicitly enabled.
        visible_name = row["contributor_name"] if (show_faculty_name and uploaded_as_role == "faculty") else ""
        out = {
            "id": row["id"],
            "subjectId": row["subject_id"],
            "subjectCode": row["subject_code"],
            "subjectName": row["subject_name"],
            "moduleNumber": row["module_number"],
            "moduleTitle": row["module_title"],
            "topic": row["topic"],
            "description": row["description"],
            "sourceText": row["source_text"] if "source_text" in row_keys else "",
            "fileName": row["file_name"],
            "fileSizeBytes": row["file_size_bytes"],
            "fileType": row["file_type"],
            "hasFileOnDisk": has_file,
            "downloadUrl": f"/api/v1/notes/{row['id']}/download" if has_file else "",
            "contributorId": row["contributor_id"],
            "contributorName": visible_name,
            "contributorStudentId": row["contributor_student_id"],
            "contributorSection": row["contributor_section"],
            "uploadedAsRole": uploaded_as_role,
            "roleTier": int(row["role_tier"] if row["role_tier"] is not None else 1),
            "helpfulCount": int(row["helpful_count"] if row["helpful_count"] is not None else 0),
            "aiStatus": row["ai_status"],
            "aiReview": json.loads(row["ai_review_json"]) if row["ai_review_json"] else None,
            "visibility": row["visibility"],
            "hiddenReason": row["hidden_reason"],
            "softDeletedAt": row["soft_deleted_at"] or "",
            "createdAt": row["created_at"],
            "updatedAt": row["updated_at"],
        }
        if user_has_voted is not None:
            out["userHasVoted"] = bool(user_has_voted)
        if include_extracted_text and "extracted_pdf_text" in row_keys:
            out["extractedPdfText"] = row["extracted_pdf_text"]
        return out

    @staticmethod
    def report_row_to_dict(row) -> dict:
        return {
            "id": row["id"],
            "noteId": row["note_id"],
            "reporterUserId": row["reporter_user_id"],
            "reason": row["reason"],
            "details": row["details"],
            "status": row["status"],
            "crReviewedBy": row["cr_reviewed_by"] if "cr_reviewed_by" in row.keys() else "",
            "crReviewedAt": row["cr_reviewed_at"] if "cr_reviewed_at" in row.keys() else "",
            "crDecision": row["cr_decision"] if "cr_decision" in row.keys() else "",
            "crReason": row["cr_reason"] if "cr_reason" in row.keys() else "",
            "createdAt": row["created_at"],
            "resolvedBy": row["resolved_by"],
            "resolvedAt": row["resolved_at"],
            "resolutionNote": row["resolution_note"],
        }

    @staticmethod
    def contest_row_to_dict(row) -> dict:
        return {
            "id": row["id"],
            "noteId": row["note_id"],
            "uploaderId": row["uploader_id"],
            "reason": row["reason"],
            "status": row["status"],
            "createdAt": row["created_at"],
            "reviewedBy": row["reviewed_by"],
            "reviewedAt": row["reviewed_at"],
            "reviewNote": row["review_note"],
        }

    @staticmethod
    def user_flag_row_to_dict(row) -> dict:
        return {
            "id": row["id"],
            "targetUserId": row["target_user_id"],
            "flaggedBy": row["flagged_by"],
            "reason": row["reason"],
            "status": row["status"],
            "createdAt": row["created_at"],
            "reviewedBy": row["reviewed_by"],
            "reviewedAt": row["reviewed_at"],
            "resolutionNote": row["resolution_note"],
        }

    @staticmethod
    def user_role_row_to_dict(row) -> dict:
        return {
            "id": row["id"],
            "userId": row["user_id"],
            "role": row["role"],
            "scopeType": row["scope_type"],
            "scopeValue": row["scope_value"],
            "grantedBy": row["granted_by"],
            "grantedAt": row["granted_at"],
            "expiresAt": row["expires_at"],
            "revokedAt": row["revoked_at"],
        }

    @staticmethod
    def write_audit_log(
        conn,
        actor_user_id: str,
        action: str,
        target_type: str,
        target_id: str,
        *,
        actor_role: str = "super_admin",
        scope: str = "",
        reason: str = "",
        created_at: str = "",
    ) -> str:
        entry_id = f"audit_{secrets.token_hex(8)}"
        ts = created_at or datetime.now(timezone.utc).isoformat().replace("+00:00", "Z")
        conn.execute(
            """
            INSERT INTO audit_log (
                id, admin_uid, actor_user_id, actor_role, action, target_type, target_id, scope, reason, created_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (
                entry_id,
                actor_user_id,
                actor_user_id,
                actor_role,
                action,
                target_type,
                target_id,
                scope.strip()[:120],
                reason.strip()[:500],
                ts,
            ),
        )
        return entry_id

    @staticmethod
    def audit_row_to_dict(row) -> dict:
        actor_id = row["actor_user_id"] or row["admin_uid"]
        return {
            "id": row["id"],
            "actorUserId": actor_id,
            "actorRole": row["actor_role"] or "super_admin",
            "adminUid": actor_id,
            "action": row["action"],
            "targetType": row["target_type"],
            "targetId": row["target_id"],
            "scope": row["scope"] or "",
            "reason": row["reason"],
            "createdAt": row["created_at"],
        }

    @staticmethod
    def anonymize_user_reference(uid: str) -> str:
        return f"deleted:{hashlib.sha256(uid.encode('utf-8')).hexdigest()[:12]}"

    def get_stats(self, user_id: str) -> dict:
        with self.connect() as conn:
            rows = conn.execute(
                "SELECT ai_status, subject_id, contributor_section, contributor_id FROM notes WHERE visibility = 'visible'"
            ).fetchall()

        by_subject = {s["id"]: 0 for s in SUBJECTS}
        by_section = {sec: 0 for sec in SECTIONS}
        verified = correction = review = pending = mine = 0

        for r in rows:
            st = r["ai_status"]
            if st == STATUS_VERIFIED:
                verified += 1
            elif st == STATUS_CORRECTION:
                correction += 1
            elif st == STATUS_NEEDS_REVIEW:
                review += 1
            else:
                pending += 1

            if r["contributor_id"] == user_id:
                mine += 1
            if r["subject_id"] in by_subject:
                by_subject[r["subject_id"]] += 1
            if r["contributor_section"] in by_section:
                by_section[r["contributor_section"]] += 1

        return {
            "totalNotes": len(rows),
            "myContributions": mine,
            "verifiedCount": verified,
            "correctionCount": correction,
            "reviewCount": review,
            "pendingCount": pending,
            "subjectCount": len(SUBJECTS),
            "sectionCount": len(SECTIONS),
            "bySubject": by_subject,
            "bySection": by_section,
        }

    def get_admin_stats(self) -> dict:
        today_utc = datetime.now(timezone.utc).date()
        start_day = (today_utc - timedelta(days=29)).isoformat()

        with self.connect() as conn:
            user_row = conn.execute(
                """
                SELECT
                    COUNT(*) AS total_users,
                    COALESCE(SUM(CASE WHEN role IN ('faculty', 'teacher') THEN 1 ELSE 0 END), 0) AS teachers_count
                FROM students
                """
            ).fetchone()

            note_totals_row = conn.execute(
                """
                SELECT
                    COUNT(*) AS total_notes,
                    COALESCE(SUM(CASE WHEN visibility = 'visible' THEN 1 ELSE 0 END), 0) AS visible_notes,
                    COALESCE(SUM(CASE WHEN visibility = 'hidden' THEN 1 ELSE 0 END), 0) AS hidden_notes,
                    COALESCE(SUM(CASE WHEN visibility = 'removed' THEN 1 ELSE 0 END), 0) AS removed_notes,
                    COALESCE(SUM(CASE WHEN storage_rel_path != '' THEN file_size_bytes ELSE 0 END), 0) AS storage_bytes
                FROM notes
                """
            ).fetchone()

            open_reports_row = conn.execute(
                "SELECT COUNT(*) AS cnt FROM reports WHERE status IN ('open', 'cr_confirmed', 'cr_rejected')"
            ).fetchone()

            daily_rows = conn.execute(
                """
                SELECT SUBSTR(created_at, 1, 10) AS day, COUNT(*) AS cnt
                FROM notes
                WHERE SUBSTR(created_at, 1, 10) >= ?
                GROUP BY SUBSTR(created_at, 1, 10)
                """,
                (start_day,),
            ).fetchall()

            subject_rows = conn.execute(
                "SELECT subject_id, COUNT(*) AS cnt FROM notes GROUP BY subject_id"
            ).fetchall()

            section_rows = conn.execute(
                "SELECT contributor_section, COUNT(*) AS cnt FROM notes GROUP BY contributor_section"
            ).fetchall()

            ai_rows = conn.execute(
                """
                SELECT
                    ai_status,
                    CASE
                        WHEN ai_review_json LIKE '%"mode":"live-%'
                          OR ai_review_json LIKE '%"mode": "live-%' THEN 'live'
                        WHEN ai_review_json LIKE '%"mode":"server-heuristic%'
                          OR ai_review_json LIKE '%"mode": "server-heuristic%' THEN 'heuristic'
                        ELSE 'unreviewed'
                    END AS check_mode,
                    COUNT(*) AS cnt
                FROM notes
                GROUP BY ai_status, check_mode
                """
            ).fetchall()

        total_users = int(user_row["total_users"])
        teachers_count = int(user_row["teachers_count"])
        storage_bytes = int(note_totals_row["storage_bytes"])
        storage_mb = round(storage_bytes / (1024 * 1024), 2)

        day_map = {str(r["day"]): int(r["cnt"]) for r in daily_rows if r["day"]}
        uploads_per_day = [
            {
                "date": (today_utc - timedelta(days=offset)).isoformat(),
                "count": day_map.get((today_utc - timedelta(days=offset)).isoformat(), 0),
            }
            for offset in range(29, -1, -1)
        ]

        subj_map = {str(r["subject_id"]): int(r["cnt"]) for r in subject_rows if r["subject_id"]}
        uploads_per_subject = [
            {
                "subjectId": s["id"],
                "code": s["code"],
                "name": s["name"],
                "shortName": s["shortName"],
                "category": s["category"],
                "count": subj_map.get(s["id"], 0),
            }
            for s in SUBJECTS
        ]

        sec_map = {str(r["contributor_section"]): int(r["cnt"]) for r in section_rows if r["contributor_section"]}
        known_sections = list(SECTIONS)
        uploads_per_section = [{"section": sec, "count": sec_map.get(sec, 0)} for sec in known_sections]
        for sec, cnt in sec_map.items():
            if sec not in known_sections:
                uploads_per_section.append({"section": sec, "count": cnt})

        verified = correction = review = pending = 0
        live_ai = heuristic = unreviewed = 0
        for row in ai_rows:
            cnt = int(row["cnt"])
            st = row["ai_status"]
            mode = row["check_mode"]
            if st == STATUS_VERIFIED:
                verified += cnt
            elif st == STATUS_CORRECTION:
                correction += cnt
            elif st == STATUS_NEEDS_REVIEW:
                review += cnt
            else:
                pending += cnt

            if mode == "live":
                live_ai += cnt
            elif mode == "heuristic":
                heuristic += cnt
            else:
                unreviewed += cnt

        return {
            "totals": {
                "users": total_users,
                "students": max(0, total_users - teachers_count),
                "teachers": teachers_count,
                "notes": int(note_totals_row["total_notes"]),
                "visibleNotes": int(note_totals_row["visible_notes"]),
                "hiddenNotes": int(note_totals_row["hidden_notes"]),
                "removedNotes": int(note_totals_row["removed_notes"]),
                "storageBytes": storage_bytes,
                "storageMb": storage_mb,
                "openReports": int(open_reports_row["cnt"]),
            },
            "uploadsPerDay": uploads_per_day,
            "uploadsPerSubject": uploads_per_subject,
            "uploadsPerSection": uploads_per_section,
            "aiOutcomes": {
                "verified": verified,
                "correctionSuggested": correction,
                "needsReview": review,
                "pending": pending,
            },
            "aiModes": {
                "liveAi": live_ai,
                "heuristic": heuristic,
                "unreviewed": unreviewed,
            },
        }
