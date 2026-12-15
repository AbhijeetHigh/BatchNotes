import { getApps, initializeApp, type FirebaseApp } from "firebase/app";
import {
  EmailAuthProvider,
  GoogleAuthProvider,
  getAuth,
  reauthenticateWithCredential,
  reauthenticateWithPopup,
  type Auth,
} from "firebase/auth";

const firebaseConfig = {
  apiKey: process.env.NEXT_PUBLIC_FIREBASE_API_KEY || "",
  // Keep the client project aligned with the backend's documented default.
  projectId: process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID || "batchnotes-c3d9f",
  authDomain:
    process.env.NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN ||
    `${process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID || "batchnotes-c3d9f"}.firebaseapp.com`,
  storageBucket: process.env.NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET || "",
  messagingSenderId: process.env.NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID || "",
  appId: process.env.NEXT_PUBLIC_FIREBASE_APP_ID || "",
};

let app: FirebaseApp | null = null;
let auth: Auth | null = null;
let firebaseInitError = "";

if (typeof window !== "undefined") {
  if (!firebaseConfig.apiKey) {
    firebaseInitError = "Firebase Web API key is missing. Add NEXT_PUBLIC_FIREBASE_API_KEY to your Vercel environment variables and redeploy.";
  } else {
    app = getApps().length ? getApps()[0] : initializeApp(firebaseConfig);
    auth = getAuth(app);
  }
}

export { auth, firebaseInitError };

export function firebaseErrorMessage(error: unknown): string {
  const code = typeof error === "object" && error && "code" in error ? String((error as { code: string }).code) : "";
  const msg = error instanceof Error ? error.message : "";
  const map: Record<string, string> = {
    "auth/email-already-in-use": "An account with this email already exists. Please sign in instead.",
    "auth/invalid-email": "Please enter a valid email address.",
    "auth/weak-password": "Password must be at least 6 characters.",
    "auth/user-not-found": "No account was found with this email.",
    "auth/wrong-password": "Incorrect password. Please try again.",
    "auth/invalid-credential": "Incorrect email or password.",
    "auth/popup-closed-by-user": "Google sign-in window was closed before completion.",
    "auth/popup-blocked": "Browser blocked the Google sign-in popup. Allow popups and try again.",
    "auth/operation-not-allowed": "This sign-in method is not enabled in Firebase Authentication.",
    "auth/unauthorized-domain": "This domain is not authorized in Firebase Authentication settings.",
    "auth/network-request-failed": "Network error. Check your internet connection and try again.",
    "auth/too-many-requests": "Too many attempts. Please wait a moment and try again.",
    "auth/account-exists-with-different-credential": "An account already exists with this email under another sign-in method.",
    "auth/user-mismatch": "Please re-authenticate using the same Google account that is currently signed in.",
    "auth/requires-recent-login": "Please verify your sign-in again before continuing.",
    "auth/cancelled-popup-request": "Another verification popup was opened. Complete or close it and try again.",
  };
  return map[code] || msg || "Authentication failed. Please try again.";
}

export function requiresPasswordForReauth(): boolean {
  const currentUser = auth?.currentUser;
  if (!currentUser) return false;
  const hasPassword = currentUser.providerData.some((p) => p.providerId === "password");
  const hasGoogle = currentUser.providerData.some((p) => p.providerId === "google.com") || !hasPassword;
  return hasPassword && !hasGoogle;
}

export async function reauthenticateCurrentUser(password?: string): Promise<string> {
  const currentUser = auth?.currentUser;
  if (!currentUser) {
    throw new Error("No active Firebase session found. Please sign in again.");
  }
  if (requiresPasswordForReauth()) {
    const email = currentUser.email || "";
    if (!email) throw new Error("Account email is unavailable for password verification.");
    if (!password) throw new Error("Enter your current password to verify your identity.");
    await reauthenticateWithCredential(currentUser, EmailAuthProvider.credential(email, password));
  } else {
    const provider = new GoogleAuthProvider();
    provider.setCustomParameters({
      prompt: "select_account",
      ...(currentUser.email ? { login_hint: currentUser.email } : {}),
    });
    await reauthenticateWithPopup(currentUser, provider);
  }
  return currentUser.getIdToken(true);
}
