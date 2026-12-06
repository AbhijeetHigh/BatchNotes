import { auth } from "./firebase";
import {
  MAKAUT_2026_FALLBACK,
  type NoteContribution,
  type NoteStats,
  type StudentProfile,
  type Subject,
} from "./subjects";
import { downloadBlob } from "./utils";

const API_BASE = (process.env.NEXT_PUBLIC_API_BASE_URL || "/api/v1").replace(/\/$/, "");

export type ApiResponse<T> =
  | ({ ok: true; status: number } & T)
  | { ok: false; status: number; error: string };

async function getIdToken(forceRefresh = false): Promise<string> {
  const user = auth?.currentUser;
  if (!user) return "";
  try {
    return await user.getIdToken(forceRefresh);
  } catch {
    return "";
  }
}

export async function apiRequest<T extends Record<string, unknown>>(
  path: string,
  options: RequestInit = {},
): Promise<ApiResponse<T>> {
  const url = `${API_BASE}${path.startsWith("/") ? path : `/${path}`}`;

  for (let attempt = 0; attempt < 2; attempt++) {
    const headers = new Headers(options.headers);
    const token = await getIdToken(attempt === 1);
    if (token) headers.set("Authorization", `Bearer ${token}`);
    if (options.body && !(options.body instanceof FormData) && !headers.has("Content-Type")) {
      headers.set("Content-Type", "application/json");
    }

    try {
      const resp = await fetch(url, { ...options, headers });
      if (resp.status === 401 && attempt === 0 && auth?.currentUser) {
        continue;
      }
      const ct = resp.headers.get("content-type") || "";
      const data = ct.includes("application/json")
        ? ((await resp.json().catch(() => ({}))) as Record<string, unknown>)
        : {};
      if (!resp.ok || data.ok === false) {
        const msg =
          typeof data.error === "string" && data.error
            ? data.error
            : resp.status === 404 && ct.includes("text/html")
              ? `Backend API not found at ${url}. Configure BACKEND_URL or NEXT_PUBLIC_API_BASE_URL.`
              : `Request failed (${resp.status}).`;
        return { ok: false, status: resp.status, error: msg };
      }
      return { ...(data as T), ok: true, status: resp.status };
    } catch {
      return {
        ok: false,
        status: 0,
        error: `Cannot reach BatchNotes backend at ${url}. Ensure FastAPI is running.`,
      };
    }
  }
  return { ok: false, status: 401, error: "Authentication expired. Please sign in again." };
}

let cachedSubjects: Subject[] | null = null;

export async function fetchSubjects(): Promise<Subject[]> {
  if (cachedSubjects) return cachedSubjects;
  const res = await apiRequest<{ subjects: Subject[] }>("/subjects");
  if (res.ok && Array.isArray(res.subjects) && res.subjects.length) {
    cachedSubjects = res.subjects;
    return cachedSubjects;
  }
  return MAKAUT_2026_FALLBACK;
}

export async function fetchMe() {
  return apiRequest<{ user: StudentProfile; needsProfileCompletion: boolean }>("/auth/me");
}

export async function saveProfile(payload: { fullName: string; studentId: string; section: string }) {
  return apiRequest<{ user: StudentProfile; needsProfileCompletion: boolean }>("/auth/me", {
    method: "PUT",
    body: JSON.stringify(payload),
  });
}

export async function fetchStats(): Promise<NoteStats | null> {
  const res = await apiRequest<{ stats: NoteStats }>("/notes/stats");
  return res.ok ? res.stats : null;
}

export async function fetchNotes(filters?: {
  query?: string;
  subjectId?: string;
  section?: string;
  moduleNumber?: string | number;
  aiStatus?: string;
  contributorId?: string;
}): Promise<ApiResponse<{ notes: NoteContribution[] }>> {
  const params = new URLSearchParams();
  if (filters?.query) params.set("query", filters.query);
  if (filters?.subjectId) params.set("subjectId", filters.subjectId);
  if (filters?.section) params.set("section", filters.section);
  if (filters?.moduleNumber) params.set("module", String(filters.moduleNumber));
  if (filters?.aiStatus) params.set("aiStatus", filters.aiStatus);
  if (filters?.contributorId) params.set("contributorId", filters.contributorId);
  const qs = params.toString();
  return apiRequest<{ notes: NoteContribution[] }>(`/notes${qs ? `?${qs}` : ""}`);
}

export async function fetchNoteById(id: string) {
  return apiRequest<{ note: NoteContribution }>(`/notes/${encodeURIComponent(id)}`);
}

export async function uploadNote(payload: {
  subjectId: string;
  moduleNumber: string | number;
  topic: string;
  section: string;
  description: string;
  sourceText: string;
  file: File;
}) {
  const form = new FormData();
  form.append("subjectId", payload.subjectId);
  form.append("moduleNumber", String(payload.moduleNumber));
  form.append("topic", payload.topic);
  form.append("section", payload.section);
  form.append("description", payload.description);
  form.append("sourceText", payload.sourceText);
  form.append("file", payload.file);
  return apiRequest<{ note: NoteContribution }>("/notes", { method: "POST", body: form });
}

export async function deleteNote(noteId: string) {
  return apiRequest<{ deleted: boolean; id: string }>(`/notes/${encodeURIComponent(noteId)}`, {
    method: "DELETE",
  });
}

export async function downloadPdf(noteId: string, fileName: string): Promise<{ ok: boolean; error?: string }> {
  const url = `${API_BASE}/notes/${encodeURIComponent(noteId)}/download`;
  try {
    const token = await getIdToken(false);
    const resp = await fetch(url, { headers: token ? { Authorization: `Bearer ${token}` } : {} });
    if (!resp.ok) {
      const err = (await resp.json().catch(() => ({}))) as { error?: string };
      return { ok: false, error: err.error || `Failed to download PDF (${resp.status}).` };
    }
    const blob = await resp.blob();
    downloadBlob(blob, fileName || "batchnotes.pdf");
    return { ok: true };
  } catch {
    return { ok: false, error: "Cannot reach the BatchNotes server to download this PDF." };
  }
}

export async function analyzeNote(noteId: string) {
  return apiRequest<{ note: NoteContribution; liveAiConfigured: boolean; warning?: string }>("/ai/analyze", {
    method: "POST",
    body: JSON.stringify({ noteId }),
  });
}

export async function synthesizeModule(subjectId: string, moduleNumber: number) {
  return apiRequest<{
    subjectId: string;
    subjectName: string;
    moduleNumber: number;
    moduleTitle: string;
    contributionCount: number;
    mode: string;
    synthesizedMarkdown: string;
    warning?: string;
  }>("/ai/synthesize", {
    method: "POST",
    body: JSON.stringify({ subjectId, moduleNumber }),
  });
}
