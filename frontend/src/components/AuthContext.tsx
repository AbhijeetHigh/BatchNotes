"use client";

import { onAuthStateChanged, signOut as fbSignOut, type User } from "firebase/auth";
import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { clearAllApiCaches, fetchAdminMe, fetchMe } from "@/lib/api";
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
const PROFILE_CACHE_KEY = "batchnotes_profile_cache_v1";
const PROFILE_CACHE_TTL_MS = 15 * 60 * 1000;

function readCachedProfile(uid: string): StudentProfile | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.sessionStorage.getItem(PROFILE_CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { uid?: string; user?: StudentProfile; savedAt?: number };
    if (
      parsed?.uid !== uid ||
      !parsed.user ||
      typeof parsed.savedAt !== "number" ||
      Date.now() - parsed.savedAt > PROFILE_CACHE_TTL_MS
    ) {
      return null;
    }
    return parsed.user;
  } catch {
    return null;
  }
}

function writeCachedProfile(uid: string, profile: StudentProfile | null): void {
  if (typeof window === "undefined") return;
  try {
    if (!profile) {
      window.sessionStorage.removeItem(PROFILE_CACHE_KEY);
      return;
    }
    window.sessionStorage.setItem(
      PROFILE_CACHE_KEY,
      JSON.stringify({ uid, user: profile, savedAt: Date.now() }),
    );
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
  const [isAdmin, setIsAdmin] = useState(false);
  const [backendError, setBackendError] = useState<string | null>(null);
  const syncPausedRef = useRef(false);
  const syncSequenceRef = useRef(0);
  const lastUidRef = useRef<string | null>(null);

  const loadProfile = useCallback(async (fbUser: User | null): Promise<ProfileSyncResult> => {
    if (!fbUser) {
      lastUidRef.current = null;
      writeCachedProfile("", null);
      setUser(null);
      setIsAdmin(false);
      setBackendError(null);
      return { user: null, error: null };
    }
    if (lastUidRef.current && lastUidRef.current !== fbUser.uid) {
      clearAllApiCaches();
    }
    lastUidRef.current = fbUser.uid;
    const res = await fetchMe(fbUser);
    if (res.ok) {
      setUser(res.user);
      writeCachedProfile(fbUser.uid, res.user);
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
    writeCachedProfile(fbUser.uid, null);
    setUser(null);
    setIsAdmin(false);
    setBackendError(res.error);
    return { user: null, error: res.error };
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
          setBackendError(null);
          setLoading(false);
          return;
        }

        if (syncPausedRef.current) return;
        const cached = readCachedProfile(fbUser.uid);
        if (cached) {
          lastUidRef.current = fbUser.uid;
          setUser(cached);
          setIsAdmin(cached.role === "super_admin");
          setBackendError(null);
          setLoading(false);
        } else {
          setLoading(true);
        }
        const result = await loadProfile(fbUser);
        if (!active || sequence !== syncSequenceRef.current) return;
        if (result.error) setBackendError(result.error);
        setLoading(false);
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
    clearAllApiCaches();
    lastUidRef.current = null;
    if (auth) await fbSignOut(auth);
    setFirebaseUser(null);
    setUser(null);
    setIsAdmin(false);
    setBackendError(null);
  }, []);

  return (
    <AuthContext.Provider
      value={{
        firebaseUser,
        user,
        loading,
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
