import { auth } from "./firebase";
import {
  MAKAUT_2026_FALLBACK,
  type AdminRoleCandidate,
  type AdminRoleEntry,
  type AdminStats,
  type AdminUserDetail,
  type AdminUserFlagItem,
  type AdminUserListItem,
  type AuditLogEntry,
  type FacultyStudentItem,
  type ModerationNotice,
  type ModerationQueueCounts,
  type ModerationQueueItem,
  type ModuleDocument,
  type NoteContest,
  type NoteContribution,
  type NoteReport,
  type NoteSort,
  type NoteStats,
  type ReportReason,
  type StudentProfile,
  type Subject,
  type UploadRoleLabel,
} from "./subjects";

export const API_BASE = (
  process.env.NEXT_PUBLIC_API_BASE_URL || "https://batchnotes-1.onrender.com/api/v1"
).replace(/\/$/, "");

export const API_ORIGIN = (() => {
  try {
    return new URL(API_BASE).origin;
  } catch {
    return "";
  }
})();

const NOTES_STORAGE_PREFIX = "batchnotes_notes_cache_v1:";
const STATS_STORAGE_PREFIX = "batchnotes_stats_cache_v1:";
const SUBJECTS_STORAGE_KEY = "batchnotes_subjects_cache_v1";
const IN_SESSION_TTL_MS = 5 * 60 * 1000;
const STORAGE_MAX_AGE_MS = 30 * 60 * 1000;

export interface NoteFilters {
  query?: string;
  subjectId?: string;
  section?: string;
  moduleNumber?: string | number;
  aiStatus?: string;
  contributorId?: string;
  sort?: NoteSort;
  page?: number;
  limit?: number;
}

export type NotesListResult = {
  notes: NoteContribution[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
  sort: NoteSort;
};

interface NotesCacheEntry {
  notes: NoteContribution[];
  total?: number;
  page?: number;
  pageSize?: number;
  totalPages?: number;
  sort?: NoteSort;
  savedAt: number;
}

interface StatsCacheEntry {
  stats: NoteStats;
  savedAt: number;
}

const memoryNotesCache = new Map<string, NotesCacheEntry>();
const refreshedNotesKeysThisBoot = new Set<string>();
const inflightNotesRequests = new Map<string, Promise<ApiResponse<NotesListResult>>>();

const memoryStatsCache = new Map<string, StatsCacheEntry>();
const refreshedStatsScopesThisBoot = new Set<string>();
const inflightStatsRequests = new Map<string, Promise<NoteStats | null>>();

function getCacheScope(explicitUserId?: string): string {
  return auth?.currentUser?.uid || explicitUserId || "anon";
}

export function buildNotesFilterKey(filters?: NoteFilters): string {
  const parts = [
    ["query", filters?.query?.trim() || ""],
    ["subjectId", filters?.subjectId || ""],
    ["section", filters?.section || ""],
    ["module", filters?.moduleNumber !== undefined && filters?.moduleNumber !== "" ? String(filters.moduleNumber) : ""],
    ["aiStatus", filters?.aiStatus || ""],
    ["contributorId", filters?.contributorId || ""],
    ["sort", filters?.sort || "recommended"],
    ["page", String(filters?.page ?? 1)],
    ["limit", String(filters?.limit ?? 20)],
  ].filter(([, v]) => v !== "");
  if (parts.length === 0) return "all";
  return parts.map(([k, v]) => `${k}=${encodeURIComponent(v)}`).join("&");
}

function fullNotesKey(scope: string, filterKey: string): string {
  return `${scope}::${filterKey}`;
}

function readStorageMap(storageKey: string): Record<string, NotesCacheEntry> {
  if (typeof window === "undefined") return {};
  try {
    const raw = window.sessionStorage.getItem(storageKey);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    return parsed && typeof parsed === "object" ? (parsed as Record<string, NotesCacheEntry>) : {};
  } catch {
    return {};
  }
}

function writeStorageNotes(scope: string, filterKey: string, entry: NotesCacheEntry): void {
  if (typeof window === "undefined") return;
  try {
    const storageKey = `${NOTES_STORAGE_PREFIX}${scope}`;
    const existing = readStorageMap(storageKey);
    existing[filterKey] = entry;
    // Cap per-user filter entries to keep sessionStorage lean
    const entries = Object.entries(existing)
      .filter(([, val]) => val && typeof val.savedAt === "number" && Date.now() - val.savedAt < STORAGE_MAX_AGE_MS)
      .sort((a, b) => b[1].savedAt - a[1].savedAt)
      .slice(0, 12);
    window.sessionStorage.setItem(storageKey, JSON.stringify(Object.fromEntries(entries)));
  } catch {
    // Ignore storage quota or private browsing errors cleanly
  }
}

export function getCachedNotes(
  filters?: NoteFilters,
  explicitUserId?: string,
): (NotesListResult & { needsRefresh: boolean }) | null {
  const scope = getCacheScope(explicitUserId);
  const filterKey = buildNotesFilterKey(filters);
  const fullKey = fullNotesKey(scope, filterKey);

  let entry = memoryNotesCache.get(fullKey);
  if (!entry) {
    const stored = readStorageMap(`${NOTES_STORAGE_PREFIX}${scope}`)[filterKey];
    if (stored && Array.isArray(stored.notes) && Date.now() - stored.savedAt < STORAGE_MAX_AGE_MS) {
      entry = stored;
      memoryNotesCache.set(fullKey, stored);
    }
  }
  if (!entry) return null;

  const isExpiredInSession = Date.now() - entry.savedAt > IN_SESSION_TTL_MS;
  const needsRefresh = !refreshedNotesKeysThisBoot.has(fullKey) || isExpiredInSession;
  return {
    notes: entry.notes,
    total: typeof entry.total === "number" ? entry.total : entry.notes.length,
    page: typeof entry.page === "number" ? entry.page : (filters?.page ?? 1),
    pageSize: typeof entry.pageSize === "number" ? entry.pageSize : (filters?.limit ?? 20),
    totalPages: typeof entry.totalPages === "number" ? entry.totalPages : 1,
    sort: entry.sort ?? filters?.sort ?? "recommended",
    needsRefresh,
  };
}

export function getCachedStats(
  explicitUserId?: string,
): { stats: NoteStats; needsRefresh: boolean } | null {
  const scope = getCacheScope(explicitUserId);
  let entry = memoryStatsCache.get(scope);
  if (!entry && typeof window !== "undefined") {
    try {
      const raw = window.sessionStorage.getItem(`${STATS_STORAGE_PREFIX}${scope}`);
      if (raw) {
        const parsed = JSON.parse(raw) as StatsCacheEntry;
        if (parsed?.stats && Date.now() - parsed.savedAt < STORAGE_MAX_AGE_MS) {
          entry = parsed;
          memoryStatsCache.set(scope, parsed);
        }
      }
    } catch {
      // ignore storage errors
    }
  }
  if (!entry) return null;
  const needsRefresh =
    !refreshedStatsScopesThisBoot.has(scope) || Date.now() - entry.savedAt > IN_SESSION_TTL_MS;
  return { stats: entry.stats, needsRefresh };
}

export function invalidateNotesCache(): void {
  memoryNotesCache.clear();
  refreshedNotesKeysThisBoot.clear();
  memoryStatsCache.clear();
  refreshedStatsScopesThisBoot.clear();
  if (typeof window === "undefined") return;
  try {
    const keysToRemove: string[] = [];
    for (let i = 0; i < window.sessionStorage.length; i++) {
      const key = window.sessionStorage.key(i);
      if (key && (key.startsWith(NOTES_STORAGE_PREFIX) || key.startsWith(STATS_STORAGE_PREFIX))) {
        keysToRemove.push(key);
      }
    }
    keysToRemove.push("batchnotes_mod_summary_v1");
    for (const key of keysToRemove) {
      window.sessionStorage.removeItem(key);
    }
  } catch {
    // ignore storage errors
  }
}

export function clearAllApiCaches(): void {
  invalidateNotesCache();
  cachedSubjects = null;
  if (typeof window !== "undefined") {
    try {
      window.sessionStorage.removeItem(SUBJECTS_STORAGE_KEY);
      window.sessionStorage.removeItem("batchnotes_mod_summary_v1");
    } catch {
      // ignore storage errors
    }
    try {
      const toRemove: string[] = [];
      for (let i = 0; i < window.localStorage.length; i++) {
        const k = window.localStorage.key(i);
        if (k && k.startsWith("batchnotes_profile_v1:")) {
          toRemove.push(k);
        }
      }
      for (const k of toRemove) {
        window.localStorage.removeItem(k);
      }
    } catch {
      // ignore storage errors
    }
  }
}

export function clearBrowserStorageForAccountDeletion(): void {
  clearAllApiCaches();
  if (typeof window === "undefined") return;
  try {
    window.sessionStorage.clear();
  } catch {
    // ignore storage errors
  }
  try {
    const keysToRemove: string[] = [];
    for (let i = 0; i < window.localStorage.length; i++) {
      const key = window.localStorage.key(i);
      if (key && (key.startsWith("batchnotes") || key.startsWith("firebase:"))) {
        keysToRemove.push(key);
      }
    }
    for (const key of keysToRemove) {
      window.localStorage.removeItem(key);
    }
  } catch {
    // ignore storage errors
  }
}

export type ApiResponse<T> =
  | ({ ok: true; status: number } & T)
  | { ok: false; status: number; error: string };

async function getIdToken(forceRefresh = false, explicitUser?: import("firebase/auth").User | null): Promise<string> {
  const user = explicitUser ?? auth?.currentUser;
  if (!user) return "";
  try {
    return await user.getIdToken(forceRefresh);
  } catch {
    return "";
  }
}

const REQUEST_TIMEOUT_MS = 15_000;
const RETRY_WINDOW_MS = 60_000;
const TRANSIENT_GATEWAY_STATUSES = new Set([502, 503, 504]);
const IDEMPOTENT_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);

let backendWaking = false;
let activeSlowRequests = 0;
const wakingListeners = new Set<(waking: boolean) => void>();

function setBackendWaking(next: boolean): void {
  if (backendWaking === next) return;
  backendWaking = next;
  for (const listener of wakingListeners) {
    listener(next);
  }
}

export function subscribeBackendWaking(listener: (waking: boolean) => void): () => void {
  wakingListeners.add(listener);
  listener(backendWaking);
  return () => {
    wakingListeners.delete(listener);
  };
}

function sleepWithAbort(ms: number, signal?: AbortSignal | null): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(new DOMException("Aborted", "AbortError"));
      return;
    }
    const timer = window.setTimeout(() => {
      signal?.removeEventListener("abort", onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      window.clearTimeout(timer);
      reject(new DOMException("Aborted", "AbortError"));
    };
    signal?.addEventListener("abort", onAbort, { once: true });
  });
}

export async function apiRequest<T extends Record<string, unknown>>(
  path: string,
  options: RequestInit = {},
  authenticatedUser?: import("firebase/auth").User | null,
): Promise<ApiResponse<T>> {
  const url = `${API_BASE}${path.startsWith("/") ? path : `/${path}`}`;
  const method = (options.method || "GET").toUpperCase();
  const canRetryTransient = IDEMPOTENT_METHODS.has(method);
  const startedAt = Date.now();
  let refreshed401 = false;
  let forceNextToken = false;
  let transientAttempts = 0;
  let markedSlow = false;

  const slowTimer =
    typeof window !== "undefined"
      ? window.setTimeout(() => {
          markedSlow = true;
          activeSlowRequests += 1;
          setBackendWaking(true);
        }, 3500)
      : null;

  const cleanupSlow = () => {
    if (slowTimer !== null) window.clearTimeout(slowTimer);
    if (markedSlow) {
      activeSlowRequests = Math.max(0, activeSlowRequests - 1);
      if (activeSlowRequests === 0) setBackendWaking(false);
    }
  };

  try {
    while (true) {
      if (options.signal?.aborted) {
        return { ok: false, status: 0, error: "Request cancelled." };
      }

      const headers = new Headers(options.headers);
      const token = await getIdToken(forceNextToken, authenticatedUser);
      forceNextToken = false;
      if (token) headers.set("Authorization", `Bearer ${token}`);
      if (options.body && !(options.body instanceof FormData) && !headers.has("Content-Type")) {
        headers.set("Content-Type", "application/json");
      }

      const controller = new AbortController();
      let timedOut = false;
      const timeoutId = window.setTimeout(() => {
        timedOut = true;
        controller.abort();
      }, REQUEST_TIMEOUT_MS);
      const onExternalAbort = () => controller.abort();
      options.signal?.addEventListener("abort", onExternalAbort, { once: true });

      try {
        const resp = await fetch(url, { ...options, headers, signal: controller.signal });
        window.clearTimeout(timeoutId);
        options.signal?.removeEventListener("abort", onExternalAbort);

        if (resp.status === 401 && !refreshed401 && (authenticatedUser || auth?.currentUser)) {
          refreshed401 = true;
          forceNextToken = true;
          continue;
        }

        if (
          canRetryTransient &&
          TRANSIENT_GATEWAY_STATUSES.has(resp.status) &&
          Date.now() - startedAt < RETRY_WINDOW_MS
        ) {
          if (!markedSlow) {
            markedSlow = true;
            activeSlowRequests += 1;
            setBackendWaking(true);
          }
          const delayMs = Math.min(1000 * 2 ** transientAttempts, 8000);
          transientAttempts += 1;
          if (Date.now() - startedAt + delayMs < RETRY_WINDOW_MS) {
            await sleepWithAbort(delayMs, options.signal);
            continue;
          }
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
      } catch (err) {
        window.clearTimeout(timeoutId);
        options.signal?.removeEventListener("abort", onExternalAbort);

        if (options.signal?.aborted && !timedOut) {
          return { ok: false, status: 0, error: "Request cancelled." };
        }
        if (err instanceof DOMException && err.name === "AbortError" && !timedOut) {
          return { ok: false, status: 0, error: "Request cancelled." };
        }

        if (canRetryTransient && Date.now() - startedAt < RETRY_WINDOW_MS) {
          if (!markedSlow) {
            markedSlow = true;
            activeSlowRequests += 1;
            setBackendWaking(true);
          }
          const delayMs = Math.min(1000 * 2 ** transientAttempts, 8000);
          transientAttempts += 1;
          if (Date.now() - startedAt + delayMs < RETRY_WINDOW_MS) {
            try {
              await sleepWithAbort(delayMs, options.signal);
              continue;
            } catch {
              return { ok: false, status: 0, error: "Request cancelled." };
            }
          }
        }

        return {
          ok: false,
          status: 0,
          error: timedOut
            ? `BatchNotes server timed out at ${url}. The server may still be waking up; please retry.`
            : `Cannot reach BatchNotes backend at ${url}. Ensure FastAPI is running.`,
        };
      }
    }
  } finally {
    cleanupSlow();
  }
}

let cachedSubjects: Subject[] | null = null;

export async function fetchSubjects(): Promise<Subject[]> {
  if (cachedSubjects) return cachedSubjects;
  if (typeof window !== "undefined") {
    try {
      const raw = window.sessionStorage.getItem(SUBJECTS_STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as Subject[];
        if (Array.isArray(parsed) && parsed.length) {
          cachedSubjects = parsed;
          return cachedSubjects;
        }
      }
    } catch {
      // ignore storage read failure
    }
  }
  const res = await apiRequest<{ subjects: Subject[] }>("/subjects");
  if (res.ok && Array.isArray(res.subjects) && res.subjects.length) {
    cachedSubjects = res.subjects;
    if (typeof window !== "undefined") {
      try {
        window.sessionStorage.setItem(SUBJECTS_STORAGE_KEY, JSON.stringify(cachedSubjects));
      } catch {
        // ignore storage quota errors
      }
    }
    return cachedSubjects;
  }
  return MAKAUT_2026_FALLBACK;
}

export async function fetchPublicConfig() {
  return apiRequest<{
    contactEmail: string;
    minAge: number;
    policyVersion: string;
  }>("/public-config");
}

export async function fetchMe(user?: import("firebase/auth").User | null) {
  return apiRequest<{
    user: StudentProfile;
    needsProfileCompletion: boolean;
    needsAgeConfirmation?: boolean;
    policyVersion?: string;
  }>("/auth/me", {}, user);
}

export async function fetchAdminMe(user?: import("firebase/auth").User | null) {
  return apiRequest<{
    is_admin: boolean;
    role?: string;
    roleScopeType?: string;
    roleScopeValue?: string;
    roleExpiresAt?: string;
  }>("/admin/me", {}, user);
}

export async function fetchAdminStats() {
  return apiRequest<{
    cached: boolean;
    generatedAt: string;
    cacheTtlSeconds: number;
    stats: AdminStats;
  }>("/admin/stats");
}

export async function fetchAdminUsers(params?: {
  q?: string;
  status?: "all" | "active" | "suspended";
  page?: number;
  limit?: number;
}) {
  const qs = new URLSearchParams();
  if (params?.q?.trim()) qs.set("q", params.q.trim());
  if (params?.status && params.status !== "all") qs.set("status", params.status);
  qs.set("page", String(params?.page ?? 1));
  qs.set("limit", String(params?.limit ?? 20));
  return apiRequest<{
    items: AdminUserListItem[];
    total: number;
    page: number;
    pageSize: number;
    totalPages: number;
  }>(`/admin/users?${qs.toString()}`);
}

export async function fetchAdminUserDetail(userId: string) {
  return apiRequest<{
    user: AdminUserDetail;
    notes: NoteContribution[];
  }>(`/admin/users/${encodeURIComponent(userId)}`);
}

export async function suspendAdminUser(
  userId: string,
  payload: { action: "suspend" | "unsuspend"; reason: string },
) {
  return apiRequest<{ user: AdminUserDetail }>(
    `/admin/users/${encodeURIComponent(userId)}/suspend`,
    {
      method: "POST",
      body: JSON.stringify(payload),
    },
  );
}

export async function deleteAdminUser(userId: string, reason: string) {
  const params = new URLSearchParams({
    confirm: "PERMANENT_DELETE",
    reason,
  });
  const res = await apiRequest<{
    deleted: boolean;
    deletedNotesCount: number;
    deletedFilesCount: number;
  }>(`/admin/users/${encodeURIComponent(userId)}?${params.toString()}`, {
    method: "DELETE",
  });
  if (res.ok) invalidateNotesCache();
  return res;
}

export async function fetchFacultyStudents(params?: {
  q?: string;
  section?: string;
  page?: number;
  limit?: number;
}) {
  const qs = new URLSearchParams();
  if (params?.q?.trim()) qs.set("q", params.q.trim());
  if (params?.section && params.section !== "ALL") qs.set("section", params.section);
  if (params?.page) qs.set("page", String(params.page));
  if (params?.limit) qs.set("limit", String(params.limit));
  const query = qs.toString();
  return apiRequest<{
    items: FacultyStudentItem[];
    total: number;
    page: number;
    pageSize: number;
    totalPages: number;
  }>(`/faculty/students${query ? `?${query}` : ""}`);
}

export async function flagUserForSuperAdmin(userId: string, reason: string) {
  return apiRequest<{ flag: AdminUserFlagItem }>(
    `/faculty/users/${encodeURIComponent(userId)}/flag`,
    {
      method: "POST",
      body: JSON.stringify({ reason }),
    },
  );
}

export async function fetchAdminUserFlags(status: "open" | "all" = "open") {
  return apiRequest<{ items: AdminUserFlagItem[] }>(
    `/admin/user-flags?status=${encodeURIComponent(status)}`,
  );
}

export async function resolveAdminUserFlag(
  flagId: string,
  payload: { action: "reviewed" | "dismissed"; resolutionNote?: string },
) {
  return apiRequest<{ flag: AdminUserFlagItem }>(
    `/admin/user-flags/${encodeURIComponent(flagId)}/resolve`,
    {
      method: "POST",
      body: JSON.stringify({
        action: payload.action,
        resolutionNote: payload.resolutionNote ?? "",
      }),
    },
  );
}

export async function fetchAdminRoles(includeInactive = false) {
  return apiRequest<{ items: AdminRoleEntry[] }>(
    `/admin/roles${includeInactive ? "?includeInactive=true" : ""}`,
  );
}

export async function searchRoleCandidates(q = "") {
  const qs = q.trim() ? `?q=${encodeURIComponent(q.trim())}` : "";
  return apiRequest<{ items: AdminRoleCandidate[] }>(`/admin/roles/candidates${qs}`);
}

export async function grantAdminRole(payload: {
  userId: string;
  role: "cr" | "faculty";
  scopeType: "section" | "subject" | "global";
  scopeValue: string;
  expiresAt?: string;
  reason?: string;
}) {
  return apiRequest<{ role: AdminRoleEntry }>("/admin/roles/grant", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export async function revokeAdminRole(payload: { userId: string; reason?: string }) {
  return apiRequest<{ revoked: boolean }>("/admin/roles/revoke", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export async function fetchAdminAuditLog(params?: {
  page?: number;
  limit?: number;
  action?: string;
  targetType?: string;
}) {
  const qs = new URLSearchParams();
  qs.set("page", String(params?.page ?? 1));
  qs.set("limit", String(params?.limit ?? 25));
  if (params?.action?.trim()) qs.set("action", params.action.trim());
  if (params?.targetType?.trim()) qs.set("targetType", params.targetType.trim());
  return apiRequest<{
    items: AuditLogEntry[];
    total: number;
    page: number;
    pageSize: number;
    totalPages: number;
    filters: {
      actions: string[];
      targetTypes: string[];
    };
  }>(`/admin/audit?${qs.toString()}`);
}

export async function saveProfile(payload: {
  fullName: string;
  studentId: string;
  section: string;
  ageConfirmed?: boolean;
}) {
  return apiRequest<{
    user: StudentProfile;
    needsProfileCompletion: boolean;
    needsAgeConfirmation?: boolean;
  }>("/auth/me", {
    method: "PUT",
    body: JSON.stringify(payload),
  });
}

export async function acceptAgeConsent(ageConfirmed: boolean) {
  return apiRequest<{
    user: StudentProfile;
    needsProfileCompletion: boolean;
    needsAgeConfirmation: boolean;
  }>("/auth/age-consent", {
    method: "POST",
    body: JSON.stringify({ ageConfirmed }),
  });
}

export async function fetchStats(options?: {
  forceRefresh?: boolean;
  userId?: string;
}): Promise<NoteStats | null> {
  const scope = getCacheScope(options?.userId);
  if (!options?.forceRefresh) {
    const cached = getCachedStats(scope);
    if (cached && !cached.needsRefresh) {
      return cached.stats;
    }
  }

  const pending = inflightStatsRequests.get(scope);
  if (pending && !options?.forceRefresh) {
    return pending;
  }

  const req = apiRequest<{ stats: NoteStats }>("/notes/stats")
    .then((res) => {
      if (res.ok && res.stats) {
        const entry: StatsCacheEntry = { stats: res.stats, savedAt: Date.now() };
        memoryStatsCache.set(scope, entry);
        refreshedStatsScopesThisBoot.add(scope);
        if (typeof window !== "undefined") {
          try {
            window.sessionStorage.setItem(`${STATS_STORAGE_PREFIX}${scope}`, JSON.stringify(entry));
          } catch {
            // ignore storage errors
          }
        }
        return res.stats;
      }
      return null;
    })
    .finally(() => {
      inflightStatsRequests.delete(scope);
    });

  inflightStatsRequests.set(scope, req);
  return req;
}

export async function fetchNotes(
  filters?: NoteFilters,
  options?: { forceRefresh?: boolean; userId?: string },
): Promise<ApiResponse<NotesListResult>> {
  const scope = getCacheScope(options?.userId);
  const filterKey = buildNotesFilterKey(filters);
  const fullKey = fullNotesKey(scope, filterKey);

  if (!options?.forceRefresh) {
    const cached = getCachedNotes(filters, scope);
    if (cached && !cached.needsRefresh) {
      return {
        ok: true,
        status: 200,
        notes: cached.notes,
        total: cached.total,
        page: cached.page,
        pageSize: cached.pageSize,
        totalPages: cached.totalPages,
        sort: cached.sort,
      };
    }
  }

  const pending = inflightNotesRequests.get(fullKey);
  if (pending && !options?.forceRefresh) {
    return pending;
  }

  const params = new URLSearchParams();
  if (filters?.query) params.set("query", filters.query);
  if (filters?.subjectId) params.set("subjectId", filters.subjectId);
  if (filters?.section) params.set("section", filters.section);
  if (filters?.moduleNumber) params.set("module", String(filters.moduleNumber));
  if (filters?.aiStatus) params.set("aiStatus", filters.aiStatus);
  if (filters?.contributorId) params.set("contributorId", filters.contributorId);
  if (filters?.sort) params.set("sort", filters.sort);
  if (filters?.page) params.set("page", String(filters.page));
  if (filters?.limit) params.set("limit", String(filters.limit));
  const qs = params.toString();

  const req = apiRequest<NotesListResult>(`/notes${qs ? `?${qs}` : ""}`)
    .then((res) => {
      if (res.ok && Array.isArray(res.notes)) {
        const normalized: NotesListResult = {
          notes: res.notes,
          total: typeof res.total === "number" ? res.total : res.notes.length,
          page: typeof res.page === "number" ? res.page : (filters?.page ?? 1),
          pageSize: typeof res.pageSize === "number" ? res.pageSize : (filters?.limit ?? 20),
          totalPages: typeof res.totalPages === "number" ? res.totalPages : 1,
          sort: res.sort ?? filters?.sort ?? "recommended",
        };
        const entry: NotesCacheEntry = { ...normalized, savedAt: Date.now() };
        memoryNotesCache.set(fullKey, entry);
        refreshedNotesKeysThisBoot.add(fullKey);
        writeStorageNotes(scope, filterKey, entry);
        return { ...res, ...normalized };
      }
      return res;
    })
    .finally(() => {
      inflightNotesRequests.delete(fullKey);
    });

  inflightNotesRequests.set(fullKey, req);
  return req;
}

export async function toggleNoteHelpful(noteId: string) {
  const res = await apiRequest<{ noteId: string; helpfulCount: number; userHasVoted: boolean }>(
    `/notes/${encodeURIComponent(noteId)}/helpful`,
    { method: "POST" },
  );
  if (res.ok) invalidateNotesCache();
  return res;
}

export async function correctNoteRoleLabel(
  noteId: string,
  payload: { uploadedAsRole: UploadRoleLabel; reason?: string },
) {
  const res = await apiRequest<{ note: NoteContribution }>(
    `/admin/notes/${encodeURIComponent(noteId)}/role-label`,
    {
      method: "PATCH",
      body: JSON.stringify(payload),
    },
  );
  if (res.ok) invalidateNotesCache();
  return res;
}

export async function fetchNoteById(id: string) {
  return apiRequest<{ note: NoteContribution }>(`/notes/${encodeURIComponent(id)}`);
}

export async function uploadNote(
  payload: {
    subjectId: string;
    moduleNumber: string | number;
    topic: string;
    section: string;
    description: string;
    sourceText: string;
    file: File;
  },
  onProgress?: (percent: number) => void,
): Promise<ApiResponse<{ note: NoteContribution }>> {
  const buildForm = () => {
    const form = new FormData();
    form.append("subjectId", payload.subjectId);
    form.append("moduleNumber", String(payload.moduleNumber));
    form.append("topic", payload.topic);
    form.append("section", payload.section);
    form.append("description", payload.description);
    form.append("sourceText", payload.sourceText);
    form.append("file", payload.file);
    return form;
  };

  if (typeof XMLHttpRequest === "undefined" || !onProgress) {
    const res = await apiRequest<{ note: NoteContribution }>("/notes", { method: "POST", body: buildForm() });
    if (res.ok) invalidateNotesCache();
    return res;
  }

  const url = `${API_BASE}/notes`;

  const sendWithXhr = (token: string): Promise<ApiResponse<{ note: NoteContribution }>> =>
    new Promise((resolve) => {
      const xhr = new XMLHttpRequest();
      xhr.open("POST", url);
      if (token) xhr.setRequestHeader("Authorization", `Bearer ${token}`);

      xhr.upload.onprogress = (ev) => {
        if (ev.lengthComputable && ev.total > 0) {
          onProgress(Math.min(99, Math.round((ev.loaded / ev.total) * 100)));
        }
      };

      xhr.onload = () => {
        onProgress(100);
        let data: Record<string, unknown> = {};
        try {
          data = xhr.responseText ? (JSON.parse(xhr.responseText) as Record<string, unknown>) : {};
        } catch {
          data = {};
        }
        if (xhr.status >= 200 && xhr.status < 300 && data.ok !== false) {
          invalidateNotesCache();
          resolve({ ...(data as { note: NoteContribution }), ok: true, status: xhr.status });
          return;
        }
        const msg =
          typeof data.error === "string" && data.error
            ? data.error
            : `Upload failed (${xhr.status}).`;
        resolve({ ok: false, status: xhr.status, error: msg });
      };

      xhr.onerror = () => {
        resolve({
          ok: false,
          status: 0,
          error: `Cannot reach BatchNotes backend at ${url}. Ensure FastAPI is running.`,
        });
      };

      xhr.send(buildForm());
    });

  for (let attempt = 0; attempt < 2; attempt++) {
    const token = await getIdToken(attempt === 1);
    const res = await sendWithXhr(token);
    if (!res.ok && res.status === 401 && attempt === 0 && auth?.currentUser) {
      continue;
    }
    return res;
  }
  return { ok: false, status: 401, error: "Authentication expired. Please sign in again." };
}

export async function updateNote(
  noteId: string,
  payload: {
    subjectId?: string;
    moduleNumber?: number;
    topic?: string;
    section?: string;
    description?: string;
    sourceText?: string;
  },
) {
  const res = await apiRequest<{ note: NoteContribution }>(`/notes/${encodeURIComponent(noteId)}`, {
    method: "PATCH",
    body: JSON.stringify(payload),
  });
  if (res.ok) invalidateNotesCache();
  return res;
}

export async function deleteNote(noteId: string) {
  const res = await apiRequest<{ deleted: boolean; id: string }>(`/notes/${encodeURIComponent(noteId)}`, {
    method: "DELETE",
  });
  if (res.ok) invalidateNotesCache();
  return res;
}

async function fetchAuthorizedBlob(
  path: string,
): Promise<{ ok: true; blob: Blob } | { ok: false; error: string }> {
  const url = `${API_BASE}${path}`;
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const token = await getIdToken(attempt === 1);
      const resp = await fetch(url, { headers: token ? { Authorization: `Bearer ${token}` } : {} });
      if (resp.status === 401 && attempt === 0 && auth?.currentUser) {
        continue;
      }
      if (!resp.ok) {
        const err = (await resp.json().catch(() => ({}))) as { error?: string };
        return { ok: false, error: err.error || `Failed to load PDF (${resp.status}).` };
      }
      const blob = await resp.blob();
      return { ok: true, blob };
    } catch {
      return { ok: false, error: "Cannot reach the BatchNotes server to load this PDF." };
    }
  }
  return { ok: false, error: "Authentication expired. Please sign in again." };
}

export async function fetchPdfPreviewUrl(
  noteId: string,
): Promise<{ ok: true; url: string } | { ok: false; error: string }> {
  const res = await fetchAuthorizedBlob(`/notes/${encodeURIComponent(noteId)}/preview`);
  if (!res.ok) return res;
  const pdfBlob = res.blob.type === "application/pdf" ? res.blob : new Blob([res.blob], { type: "application/pdf" });
  return { ok: true, url: URL.createObjectURL(pdfBlob) };
}

export async function analyzeNote(noteId: string) {
  const res = await apiRequest<{ note: NoteContribution; liveAiConfigured: boolean; warning?: string }>("/ai/analyze", {
    method: "POST",
    body: JSON.stringify({ noteId }),
  });
  if (res.ok) invalidateNotesCache();
  return res;
}

export async function fetchModuleDocuments(): Promise<ApiResponse<{ documents: ModuleDocument[] }>> {
  return apiRequest<{ documents: ModuleDocument[] }>("/module-documents");
}

export async function updateModuleDocumentStatus(documentId: string, status: "published" | "discarded") {
  return apiRequest<{ document: ModuleDocument }>(`/module-documents/${encodeURIComponent(documentId)}`, {
    method: "PATCH",
    body: JSON.stringify({ status }),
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
    document: ModuleDocument;
    pdfDownloadUrl: string;
    warning?: string;
  }>("/ai/synthesize", {
    method: "POST",
    body: JSON.stringify({ subjectId, moduleNumber }),
  });
}

export async function reportNote(
  noteId: string,
  payload: { reason: ReportReason; details: string },
) {
  return apiRequest<{ report: NoteReport }>(`/notes/${encodeURIComponent(noteId)}/report`, {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export async function fetchAdminPdfPreviewUrl(
  noteId: string,
): Promise<{ ok: true; url: string } | { ok: false; error: string }> {
  const res = await fetchAuthorizedBlob(`/admin/notes/${encodeURIComponent(noteId)}/preview`);
  if (!res.ok) return res;
  const pdfBlob =
    res.blob.type === "application/pdf" ? res.blob : new Blob([res.blob], { type: "application/pdf" });
  return { ok: true, url: URL.createObjectURL(pdfBlob) };
}

export async function fetchMyModerationNotices() {
  return apiRequest<{ notices: ModerationNotice[] }>("/notes/my-notices");
}

export async function contestModeratedNote(
  noteId: string,
  payload: { reason: string },
) {
  return apiRequest<{ contest: NoteContest }>(`/notes/${encodeURIComponent(noteId)}/contest`, {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

const MOD_SUMMARY_STORAGE_KEY = "batchnotes_mod_summary_v1";
const MOD_SUMMARY_TTL_MS = 60 * 1000;
let backendPrewarmed = false;

export function prewarmBackend(): void {
  if (backendPrewarmed || typeof window === "undefined") return;
  backendPrewarmed = true;
  void fetch(`${API_BASE}/health`, { method: "GET" }).catch(() => {});
}

export async function fetchModerationSummary() {
  const scope = getCacheScope();
  if (typeof window !== "undefined") {
    try {
      const raw = window.sessionStorage.getItem(MOD_SUMMARY_STORAGE_KEY);
      if (raw) {
        const cached = JSON.parse(raw) as {
          scope?: string;
          savedAt?: number;
          data?: {
            role: string;
            badgeCount: number;
            openReports: number;
            crConfirmedCount: number;
            openContests: number;
          };
        };
        if (
          cached?.scope === scope &&
          cached.data &&
          typeof cached.savedAt === "number" &&
          Date.now() - cached.savedAt < MOD_SUMMARY_TTL_MS
        ) {
          return { ok: true as const, status: 200, ...cached.data };
        }
      }
    } catch {
      // ignore storage errors
    }
  }
  const res = await apiRequest<{
    role: string;
    badgeCount: number;
    openReports: number;
    crConfirmedCount: number;
    openContests: number;
  }>("/moderation/summary");
  if (res.ok && typeof window !== "undefined") {
    try {
      window.sessionStorage.setItem(
        MOD_SUMMARY_STORAGE_KEY,
        JSON.stringify({
          scope,
          savedAt: Date.now(),
          data: {
            role: res.role,
            badgeCount: res.badgeCount,
            openReports: res.openReports,
            crConfirmedCount: res.crConfirmedCount,
            openContests: res.openContests,
          },
        }),
      );
    } catch {
      // ignore storage errors
    }
  }
  return res;
}

export async function fetchScopedModerationQueue(
  view: "open" | "hidden" | "contests" | "all" = "open",
) {
  return apiRequest<{
    view: string;
    role: string;
    counts: ModerationQueueCounts;
    hardDeleteCooloffHours?: number;
    items: ModerationQueueItem[];
  }>(`/moderation/queue?view=${encodeURIComponent(view)}`);
}

export async function fetchScopedModerationPdfPreviewUrl(
  noteId: string,
): Promise<{ ok: true; url: string } | { ok: false; error: string }> {
  const res = await fetchAuthorizedBlob(`/moderation/notes/${encodeURIComponent(noteId)}/preview`);
  if (!res.ok) return res;
  const pdfBlob =
    res.blob.type === "application/pdf" ? res.blob : new Blob([res.blob], { type: "application/pdf" });
  return { ok: true, url: URL.createObjectURL(pdfBlob) };
}

export async function submitCrReportReview(
  reportId: string,
  payload: { action: "confirm" | "reject"; reason: string },
) {
  return apiRequest<{ report: NoteReport }>(
    `/moderation/reports/${encodeURIComponent(reportId)}/cr-review`,
    {
      method: "POST",
      body: JSON.stringify(payload),
    },
  );
}

export async function submitModerationDecision(
  reportId: string,
  payload: { action: "hide" | "remove" | "dismiss" | "resolve"; reason?: string },
) {
  const res = await apiRequest<{ report: NoteReport; note: NoteContribution }>(
    `/moderation/reports/${encodeURIComponent(reportId)}/decision`,
    {
      method: "POST",
      body: JSON.stringify({ action: payload.action, reason: payload.reason ?? "" }),
    },
  );
  if (res.ok) invalidateNotesCache();
  return res;
}

export async function moderateScopedNote(
  noteId: string,
  payload: { action: "hide" | "remove" | "restore"; reason: string },
) {
  const res = await apiRequest<{ note: NoteContribution }>(
    `/moderation/notes/${encodeURIComponent(noteId)}/moderate`,
    {
      method: "POST",
      body: JSON.stringify(payload),
    },
  );
  if (res.ok) invalidateNotesCache();
  return res;
}

export async function reviewNoteContest(
  contestId: string,
  payload: { action: "restore" | "dismiss"; reviewNote?: string },
) {
  const res = await apiRequest<{ contest: NoteContest; note: NoteContribution }>(
    `/moderation/contests/${encodeURIComponent(contestId)}/review`,
    {
      method: "POST",
      body: JSON.stringify({ action: payload.action, reviewNote: payload.reviewNote ?? "" }),
    },
  );
  if (res.ok) invalidateNotesCache();
  return res;
}

export async function permanentDeleteScopedNote(
  noteId: string,
  payload: {
    confirm: "PERMANENT_DELETE";
    reason: string;
    reasonCategory: "standard" | "copyright_illegal";
    secondConfirm?: string;
  },
) {
  const res = await apiRequest<{ deleted: boolean; id: string }>(
    `/moderation/notes/${encodeURIComponent(noteId)}/permanent-delete`,
    {
      method: "POST",
      body: JSON.stringify(payload),
    },
  );
  if (res.ok) invalidateNotesCache();
  return res;
}

export async function fetchModerationQueue(view: "open" | "hidden" | "all" = "open") {
  return apiRequest<{
    view: string;
    counts: ModerationQueueCounts;
    hardDeleteCooloffHours?: number;
    items: ModerationQueueItem[];
  }>(`/admin/moderation?view=${encodeURIComponent(view)}`);
}

export async function moderateNote(
  noteId: string,
  payload: { action: "hide" | "remove" | "restore"; reason: string },
) {
  const res = await apiRequest<{ note: NoteContribution }>(
    `/admin/notes/${encodeURIComponent(noteId)}/moderate`,
    {
      method: "POST",
      body: JSON.stringify(payload),
    },
  );
  if (res.ok) invalidateNotesCache();
  return res;
}

export async function resolveReport(
  reportId: string,
  payload: { action: "resolve" | "dismiss"; resolutionNote?: string },
) {
  return apiRequest<{ report: NoteReport }>(`/admin/reports/${encodeURIComponent(reportId)}/resolve`, {
    method: "POST",
    body: JSON.stringify({ action: payload.action, resolutionNote: payload.resolutionNote ?? "" }),
  });
}

export async function copyrightTakedownNote(
  noteId: string,
  payload: { claimantName: string; claimantContact: string; reason: string },
) {
  const res = await apiRequest<{ note: NoteContribution }>(
    `/admin/notes/${encodeURIComponent(noteId)}/takedown`,
    {
      method: "POST",
      body: JSON.stringify(payload),
    },
  );
  if (res.ok) invalidateNotesCache();
  return res;
}

export async function permanentDeleteAdminNote(
  noteId: string,
  payload: {
    reason: string;
    reasonCategory: "standard" | "copyright_illegal";
    secondConfirm?: string;
  },
) {
  const params = new URLSearchParams({
    confirm: "PERMANENT_DELETE",
    reason: payload.reason,
    reasonCategory: payload.reasonCategory,
  });
  if (payload.secondConfirm) {
    params.set("secondConfirm", payload.secondConfirm);
  }
  const res = await apiRequest<{ deleted: boolean; id: string }>(
    `/admin/notes/${encodeURIComponent(noteId)}?${params.toString()}`,
    {
      method: "DELETE",
    },
  );
  if (res.ok) invalidateNotesCache();
  return res;
}

export async function deleteAccount(options?: {
  token?: string;
  signal?: AbortSignal;
}): Promise<
  ApiResponse<{
    deleted: boolean;
    deletedNotesCount: number;
    deletedFilesCount: number;
  }>
> {
  const url = `${API_BASE}/account`;
  const headers = new Headers();
  const token = options?.token || (await getIdToken(true));
  if (token) headers.set("Authorization", `Bearer ${token}`);

  try {
    const resp = await fetch(url, {
      method: "DELETE",
      headers,
      signal: options?.signal,
    });
    const ct = resp.headers.get("content-type") || "";
    const data = ct.includes("application/json")
      ? ((await resp.json().catch(() => ({}))) as Record<string, unknown>)
      : {};
    if (!resp.ok || data.ok === false) {
      const msg =
        typeof data.error === "string" && data.error
          ? data.error
          : `Request failed (${resp.status}).`;
      return { ok: false, status: resp.status, error: msg };
    }
    clearAllApiCaches();
    return {
      ok: true,
      status: resp.status,
      deleted: Boolean(data.deleted ?? true),
      deletedNotesCount: typeof data.deletedNotesCount === "number" ? data.deletedNotesCount : 0,
      deletedFilesCount: typeof data.deletedFilesCount === "number" ? data.deletedFilesCount : 0,
    };
  } catch (err) {
    if (err instanceof DOMException && err.name === "AbortError") {
      return {
        ok: false,
        status: 0,
        error: "The request timed out while waiting for the BatchNotes server. It may still be waking up; please retry.",
      };
    }
    return {
      ok: false,
      status: 0,
      error: `Cannot reach BatchNotes backend at ${url}. The server may be waking up or offline.`,
    };
  }
}
