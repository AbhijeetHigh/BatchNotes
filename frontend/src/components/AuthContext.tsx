"use client";

import { getRedirectResult, onAuthStateChanged, signOut as fbSignOut, type User } from "firebase/auth";
import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { fetchMe } from "@/lib/api";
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
  backendError: string | null;
  refreshProfile: () => Promise<StudentProfile | null>;
  syncProfile: () => Promise<ProfileSyncResult>;
  setAuthSyncPaused: (paused: boolean) => void;
  signOut: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function isProfileIncomplete(profile: StudentProfile | null): boolean {
  if (!profile) return true;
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
  const [backendError, setBackendError] = useState<string | null>(null);
  const syncPausedRef = useRef(false);

  const loadProfile = useCallback(async (fbUser: User | null): Promise<ProfileSyncResult> => {
    if (!fbUser) {
      setUser(null);
      setBackendError(null);
      return { user: null, error: null };
    }
    const res = await fetchMe();
    if (res.ok) {
      setUser(res.user);
      setBackendError(null);
      return { user: res.user, error: null };
    }
    setUser(null);
    setBackendError(res.error);
    return { user: null, error: res.error };
  }, []);

  useEffect(() => {
    if (!auth) {
      setLoading(false);
      return;
    }

    let active = true;

    const syncSignedInUser = async (fbUser: User | null) => {
      if (!active) return;
      setFirebaseUser(fbUser);

      // A null user means Firebase has finished restoring persistence and there
      // is no signed-in session. A real user must always be synchronized with
      // FastAPI before the app decides which page to open.
      if (!fbUser) {
        await loadProfile(null);
        if (active) setLoading(false);
        return;
      }

      if (syncPausedRef.current) {
        if (active) setLoading(false);
        return;
      }

      setLoading(true);
      await loadProfile(fbUser);
      if (active) setLoading(false);
    };

    const unsubscribe = onAuthStateChanged(
      auth,
      (fbUser) => { void syncSignedInUser(fbUser); },
      (error) => {
        if (!active) return;
        setBackendError(error.message || "Could not restore your Firebase session.");
        setLoading(false);
      },
    );

    // Google redirect sign-in returns to the app in a fresh page load.
    // Resolve the redirect result explicitly, then synchronize the resulting
    // Firebase user with the backend. onAuthStateChanged remains the normal
    // session-restoration path for subsequent visits.
    void getRedirectResult(auth)
      .then(async (result) => {
        if (active && result?.user) {
          await syncSignedInUser(result.user);
        }
      })
      .catch((error: unknown) => {
        if (!active) return;
        const message = error instanceof Error ? error.message : "Google sign-in could not be completed.";
        setBackendError(message);
        setLoading(false);
      });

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
    if (auth) await fbSignOut(auth);
    setFirebaseUser(null);
    setUser(null);
    setBackendError(null);
  }, []);

  return (
    <AuthContext.Provider
      value={{
        firebaseUser,
        user,
        loading,
        needsProfileCompletion: !!user && isProfileIncomplete(user),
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
