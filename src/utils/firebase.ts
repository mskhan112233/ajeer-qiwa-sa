import { getApp, getApps, initializeApp, type FirebaseApp } from "firebase/app";
import { getAnalytics, isSupported, type Analytics } from "firebase/analytics";
import {
  getAuth,
  GoogleAuthProvider,
  signInWithPopup,
  signOut,
  type Auth,
  type User,
} from "firebase/auth";
import { getFirestore, type Firestore } from "firebase/firestore";
import {
  AUTHORIZED_ADMIN_EMAIL,
  FIREBASE_CONFIG,
  GOOGLE_DRIVE_FILE_SCOPE,
} from "@/data/firebaseConfig";

const DRIVE_TOKEN_STORAGE_KEY = "ajeer_drive_oauth_session_v1";
const DRIVE_TOKEN_TTL_MS = 50 * 60 * 1000;

let cachedAnalyticsPromise: Promise<Analytics | null> | null = null;

interface StoredDriveSession {
  email: string;
  accessToken: string;
  expiresAt: number;
}

/**
 * Returns the singleton Firebase App instance without duplicating initialization on HMR.
 */
export function getFirebaseApp(): FirebaseApp {
  return getApps().length > 0 ? getApp() : initializeApp(FIREBASE_CONFIG);
}

/**
 * Returns the singleton Firebase Auth instance.
 */
export function getFirebaseAuth(): Auth {
  return getAuth(getFirebaseApp());
}

/**
 * Returns the singleton Cloud Firestore instance.
 */
export function getFirebaseFirestore(): Firestore {
  return getFirestore(getFirebaseApp());
}

/**
 * Checks whether an email matches the authorized administrator Google account.
 */
export function isAuthorizedAdminEmail(email?: string | null): boolean {
  return (
    typeof email === "string" &&
    email.trim().toLowerCase() === AUTHORIZED_ADMIN_EMAIL.toLowerCase()
  );
}

/**
 * Saves the Google OAuth access token for the active browser session with an expiration window.
 */
export function saveDriveTokenSession(email: string, accessToken: string): void {
  if (typeof window === "undefined") {
    return;
  }

  try {
    const payload: StoredDriveSession = {
      email: email.trim().toLowerCase(),
      accessToken,
      expiresAt: Date.now() + DRIVE_TOKEN_TTL_MS,
    };
    window.sessionStorage.setItem(
      DRIVE_TOKEN_STORAGE_KEY,
      JSON.stringify(payload)
    );
  } catch {
    // Ignore sessionStorage restrictions cleanly.
  }
}

/**
 * Reads a non-expired Google Drive OAuth access token from sessionStorage if available.
 */
export function loadDriveTokenSession(expectedEmail?: string | null): string | null {
  if (typeof window === "undefined") {
    return null;
  }

  try {
    const raw = window.sessionStorage.getItem(DRIVE_TOKEN_STORAGE_KEY);
    if (!raw) {
      return null;
    }

    const parsed = JSON.parse(raw) as Partial<StoredDriveSession>;
    if (
      typeof parsed.accessToken !== "string" ||
      typeof parsed.email !== "string" ||
      typeof parsed.expiresAt !== "number"
    ) {
      return null;
    }

    if (Date.now() >= parsed.expiresAt) {
      window.sessionStorage.removeItem(DRIVE_TOKEN_STORAGE_KEY);
      return null;
    }

    if (
      expectedEmail &&
      parsed.email.toLowerCase() !== expectedEmail.trim().toLowerCase()
    ) {
      return null;
    }

    return parsed.accessToken;
  } catch {
    return null;
  }
}

/**
 * Clears cached Google Drive OAuth credentials from sessionStorage.
 */
export function clearDriveTokenSession(): void {
  if (typeof window === "undefined") {
    return;
  }

  try {
    window.sessionStorage.removeItem(DRIVE_TOKEN_STORAGE_KEY);
  } catch {
    // Ignore cleanup errors.
  }
}

/**
 * Authenticates via Google Sign-In with Google Drive file scope, restricting access to the
 * configured administrator account (`ajeerqiwaksa9102@gmail.com`).
 */
export async function signInAuthorizedAdminWithDrive(): Promise<{
  user: User;
  accessToken: string;
}> {
  const auth = getFirebaseAuth();
  const provider = new GoogleAuthProvider();
  provider.addScope(GOOGLE_DRIVE_FILE_SCOPE);
  provider.setCustomParameters({
    login_hint: AUTHORIZED_ADMIN_EMAIL,
    prompt: "select_account",
  });

  const result = await signInWithPopup(auth, provider);
  const signedEmail = result.user.email ?? "";

  if (!isAuthorizedAdminEmail(signedEmail) || !result.user.emailVerified) {
    clearDriveTokenSession();
    await signOut(auth);
    throw new Error(
      `يجب تسجيل الدخول بالحساب المصرح له فقط (${AUTHORIZED_ADMIN_EMAIL}). الحساب المختار: ${signedEmail || "غير معروف"}`
    );
  }

  const credential = GoogleAuthProvider.credentialFromResult(result);
  const accessToken = credential?.accessToken;
  if (!accessToken) {
    throw new Error(
      "لم يتم استلام رمز صلاحية Google Drive. يرجى الموافقة على صلاحية Drive وإعادة المحاولة."
    );
  }

  saveDriveTokenSession(signedEmail, accessToken);
  return { user: result.user, accessToken };
}

/**
 * Signs out the active Firebase Auth administrator and clears Drive token state.
 */
export async function signOutAdmin(): Promise<void> {
  clearDriveTokenSession();
  await signOut(getFirebaseAuth());
}

/**
 * Safely initializes Firebase Analytics only in supported browser environments.
 */
export function initFirebaseAnalytics(): Promise<Analytics | null> {
  if (typeof window === "undefined") {
    return Promise.resolve(null);
  }

  if (cachedAnalyticsPromise) {
    return cachedAnalyticsPromise;
  }

  cachedAnalyticsPromise = (async () => {
    try {
      const supported = await isSupported();
      if (!supported) {
        return null;
      }

      const app = getFirebaseApp();
      return getAnalytics(app);
    } catch {
      return null;
    }
  })();

  return cachedAnalyticsPromise;
}
