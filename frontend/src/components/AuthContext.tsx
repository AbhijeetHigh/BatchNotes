"use client";

import { onAuthStateChanged, signOut as fbSignOut, type User } from "firebase/auth";
import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import {
  clearAllApiCaches,
  fetchAdminMe,
  fetchMe,
  prewarmBackend,
  subscribeBackendWaking,
} from "@/lib/api";
import { MIN_AGE } from "@/lib/agePolicy";
import { auth } from "@/lib/firebase";
import { SECTIONS, type StudentProfile } from "@/lib/subjects";

export interface ProfileSyncResult {
  user: StudentProfile | null;
  error: string | null;
}

interface AuthContextValue {
  firebaseUser: User | null;
  user: StudentProfile | null;
  loading: boolean;
  profileVerified: boolean;
  syncingProfile: boolean;
  isWaking: boolean;
  needsProfileCompletion: boolean;
  needsAgeConfirmation: boolean;
  isAdmin: boolean;
  backendError: string | null;
  refreshProfile: () => Promise<StudentProfile | null>;
  syncProfile: () => Promise<ProfileSyncResult>;
  setAuthSyncPaused: (paused: boolean) => void;
  signOut: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);
const PROFILE_CACHE_PREFIX = "batchnotes_profile_v1:";
const PROFILE_CACHE_TTL_MS = 15 * 60 * 1000;

function readSafeProfileCache(uid: string): StudentProfile | null {
  if (typeof window === "undefined" || !uid) return null;
  try {
    const raw = window.localStorage.getItem(`${PROFILE_CACHE_PREFIX}${uid}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { user?: StudentProfile; savedAt?: number };
    if (
      !parsed?.user ||
      typeof parsed.savedAt !== "number" ||
      Date.now() - parsed.savedAt > PROFILE_CACHE_TTL_MS
    ) {
      window.localStorage.removeItem(`${PROFILE_CACHE_PREFIX}${uid}`);
      return null;
    }
    // Never trust cached elevated role or email before live /auth/me confirms.
    return {
      ...parsed.user,
      email: "",
      role: "student",
    };
  } catch {
    return null;
  }
}

function writeSafeProfileCache(uid: string, profile: StudentProfile | null): void {
  if (typeof window === "undefined" || !uid) return;
  const key = `${PROFILE_CACHE_PREFIX}${uid}`;
  try {
    if (!profile) {
      window.localStorage.removeItem(key);
      return;
    }
    // Store minimal non-sensitive shell metadata only (NO tokens, NO email).
    const safeSnapshot: StudentProfile = {
      id: profile.id,
      provider: profile.provider,
      fullName: profile.fullName,
      email: "",
      role: "student",
      studentId: profile.studentId,
      section: profile.section,
      profileCompleted: profile.profileCompleted,
      ageConfirmed: profile.ageConfirmed,
      ageConfirmedMin: profile.ageConfirmedMin,
      minAge: profile.minAge,
      ageConfirmedAt: profile.ageConfirmedAt,
      policyVersionAccepted: profile.policyVersionAccepted,
      skipProfileCompletion: profile.skipProfileCompletion,
      createdAt: profile.createdAt,
      updatedAt: profile.updatedAt,
    };
    window.localStorage.setItem(key, JSON.stringify({ user: safeSnapshot, savedAt: Date.now() }));
  } catch {
    // ignore storage quota errors
  }
}

export function isProfileIncomplete(profile: StudentProfile | null): boolean {
  if (!profile) return true;
  if (
    profile.role === "faculty" ||
    profile.role === "super_admin" ||
    profile.role === "teacher" ||
    profile.skipProfileCompletion
  ) {
    return false;
  }
  return (
    !profile.profileCompleted ||
    !profile.studentId?.trim() ||
    !(SECTIONS as readonly string[]).includes(profile.section)
  );
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [firebaseUser, setFirebaseUser] = useState<User | null>(null);
  const [user, setUser] = useState<StudentProfile | null>(null);
  const [loading, setLoading] = useState(true);
  const [profileVerified, setProfileVerified] = useState(false);
  const [syncingProfile, setSyncingProfile] = useState(false);
  const [isWaking, setIsWaking] = useState(false);
  const [isAdmin, setIsAdmin] = useState(false);
  const [backendError, setBackendError] = useState<string | null>(null);
  const syncPausedRef = useRef(false);
  const syncSequenceRef = useRef(0);
  const lastUidRef = useRef<string | null>(null);

  const loadProfile = useCallback(async (fbUser: User | null): Promise<ProfileSyncResult> => {
    if (!fbUser) {
      if (lastUidRef.current) writeSafeProfileCache(lastUidRef.current, null);
      lastUidRef.current = null;
      setUser(null);
      setIsAdmin(false);
      setProfileVerified(false);
      setSyncingProfile(false);
      setBackendError(null);
      return { user: null, error: null };
    }
    if (lastUidRef.current && lastUidRef.current !== fbUser.uid) {
      clearAllApiCaches();
    }
    lastUidRef.current = fbUser.uid;
    setSyncingProfile(true);
    const res = await fetchMe(fbUser);
    setSyncingProfile(false);
    if (res.ok) {
      setUser((prev) => {
        if (prev && prev.role !== res.user.role && typeof window !== "undefined") {
          try {
            window.sessionStorage.removeItem("batchnotes_mod_summary_v1");
          } catch {
            // ignore storage errors
          }
        }
        return res.user;
      });
      writeSafeProfileCache(fbUser.uid, res.user);
      setProfileVerified(true);
      setBackendError(null);
      if (res.user.role === "super_admin") {
        setIsAdmin(true);
        void fetchAdminMe(fbUser).then((adminRes) => {
          if (lastUidRef.current === fbUser.uid) {
            setIsAdmin(Boolean(adminRes.ok && adminRes.is_admin));
          }
        });
      } else {
        setIsAdmin(false);
      }
      return { user: res.user, error: null };
    }
    if (res.status === 401 || res.status === 403) {
      writeSafeProfileCache(fbUser.uid, null);
      setUser(null);
      setIsAdmin(false);
      setProfileVerified(false);
    }
    setBackendError(res.error);
    return { user: null, error: res.error };
  }, []);

  useEffect(() => {
    prewarmBackend();
    return subscribeBackendWaking(setIsWaking);
  }, []);

  useEffect(() => {
    if (!auth) {
      setLoading(false);
      return;
    }

    let active = true;
    const unsubscribe = onAuthStateChanged(
      auth,
      async (fbUser) => {
        if (!active) return;
        const sequence = ++syncSequenceRef.current;
        setFirebaseUser(fbUser);

        if (!fbUser) {
          setUser(null);
          setIsAdmin(false);
          setProfileVerified(false);
          setSyncingProfile(false);
          setBackendError(null);
          setLoading(false);
          return;
        }

        if (syncPausedRef.current) return;
        const cached = readSafeProfileCache(fbUser.uid);
        if (cached) {
          setUser(cached);
        } else {
          setUser(null);
        }
        setIsAdmin(false);
        setProfileVerified(false);
        setLoading(false);

        const result = await loadProfile(fbUser);
        if (!active || sequence !== syncSequenceRef.current) return;
        if (result.error) setBackendError(result.error);
      },
      (error) => {
        if (!active) return;
        setBackendError(error.message || "Could not restore your Firebase session.");
        setLoading(false);
      },
    );

    return () => {
      active = false;
      unsubscribe();
    };
  }, [loadProfile]);
  const setAuthSyncPaused = useCallback((paused: boolean) => {
    syncPausedRef.current = paused;
  }, []);

  const syncProfile = useCallback(async (): Promise<ProfileSyncResult> => {
    const current = auth?.currentUser ?? firebaseUser;
    setFirebaseUser(current ?? null);
    return loadProfile(current ?? null);
  }, [firebaseUser, loadProfile]);

  const refreshProfile = useCallback(async () => {
    const res = await syncProfile();
    return res.user;
  }, [syncProfile]);

  const signOut = useCallback(async () => {
    if (lastUidRef.current) writeSafeProfileCache(lastUidRef.current, null);
    clearAllApiCaches();
    lastUidRef.current = null;
    if (auth) await fbSignOut(auth);
    setFirebaseUser(null);
    setUser(null);
    setIsAdmin(false);
    setProfileVerified(false);
    setSyncingProfile(false);
    setBackendError(null);
  }, []);

  return (
    <AuthContext.Provider
      value={{
        firebaseUser,
        user,
        loading,
        profileVerified,
        syncingProfile,
        isWaking,
        needsProfileCompletion: !!user && isProfileIncomplete(user),
        needsAgeConfirmation: !!user && (user.ageConfirmedMin ?? 0) < (user.minAge ?? MIN_AGE),
        isAdmin,
        backendError,
        refreshProfile,
        syncProfile,
        setAuthSyncPaused,
        signOut,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth must be used inside AuthProvider");
  return ctx;
}
