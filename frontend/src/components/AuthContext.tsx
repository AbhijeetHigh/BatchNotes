"use client";

import { onAuthStateChanged, signOut as fbSignOut, type User } from "firebase/auth";
import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from "react";
import { fetchMe } from "@/lib/api";
import { auth } from "@/lib/firebase";
import { SECTIONS, type StudentProfile } from "@/lib/subjects";

interface AuthContextValue {
  firebaseUser: User | null;
  user: StudentProfile | null;
  loading: boolean;
  needsProfileCompletion: boolean;
  backendError: string | null;
  refreshProfile: () => Promise<StudentProfile | null>;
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

  const loadProfile = useCallback(async (fbUser: User | null): Promise<StudentProfile | null> => {
    if (!fbUser) {
      setUser(null);
      setBackendError(null);
      return null;
    }
    const res = await fetchMe();
    if (res.ok) {
      setUser(res.user);
      setBackendError(null);
      return res.user;
    }
    setBackendError(res.error);
    return null;
  }, []);

  useEffect(() => {
    if (!auth) {
      setLoading(false);
      return;
    }
    const unsub = onAuthStateChanged(auth, async (fbUser) => {
      setFirebaseUser(fbUser);
      await loadProfile(fbUser);
      setLoading(false);
    });
    return () => unsub();
  }, [loadProfile]);

  const refreshProfile = useCallback(async () => {
    const current = auth?.currentUser ?? firebaseUser;
    return loadProfile(current);
  }, [firebaseUser, loadProfile]);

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
