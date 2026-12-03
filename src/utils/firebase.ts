import { getApp, getApps, initializeApp, type FirebaseApp } from "firebase/app";
import { getAnalytics, isSupported, type Analytics } from "firebase/analytics";
import {
  getAuth,
  GoogleAuthProvider,
  inMemoryPersistence,
  setPersistence,
  signInWithPopup,
  signOut,
  type Auth,
  type User,
} from "firebase/auth";
import { getFirestore, type Firestore } from "firebase/firestore";
import {
  APPS_SCRIPT_DRIVE_BRIDGE_URL,
  AUTHORIZED_ADMIN_EMAIL,
  FIREBASE_CONFIG,
  GOOGLE_DRIVE_FILE_SCOPE,
} from "@/data/firebaseConfig";

const DRIVE_SESSIONS_STORAGE_KEY = "ajeer_drive_oauth_sessions_v2";
const DRIVE_LINKER_APP_NAME = "ajeer-drive-linker";
const DRIVE_TOKEN_TTL_MS = 55 * 60 * 1000;

let cachedAnalyticsPromise: Promise<Analytics | null> | null = null;

interface StoredDriveSession {
  accessToken: string;
  expiresAt: number;
}

type StoredDriveSessionMap = Record<string, StoredDriveSession>;

/**
 * Returns the singleton Firebase App instance without duplicating initialization on HMR.
 */
export function getFirebaseApp(): FirebaseApp {
  return getApps().length > 0 ? getApp() : initializeApp(FIREBASE_CONFIG);
}

/**
 * Returns an isolated ephemeral Firebase App used solely for linking additional Google Drive
 * accounts without altering the primary `ajeerqiwaksa9102@gmail.com` Firebase Auth session.
 */
function getDriveLinkerAuth(): Auth {
  const existing = getApps().find((app) => app.name === DRIVE_LINKER_APP_NAME);
  const linkerApp = existing ?? initializeApp(FIREBASE_CONFIG, DRIVE_LINKER_APP_NAME);
  return getAuth(linkerApp);
}

/**
 * Returns the singleton primary Firebase Auth instance.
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
 * Checks whether an email matches the primary authorized Firebase administrator account.
 */
export function isAuthorizedAdminEmail(email?: string | null): boolean {
  return (
    typeof email === "string" &&
    email.trim().toLowerCase() === AUTHORIZED_ADMIN_EMAIL.toLowerCase()
  );
}

function normalizeEmailKey(email: string): string {
  return email.trim().toLowerCase();
}

function readSessionMap(): StoredDriveSessionMap {
  if (typeof window === "undefined") {
    return {};
  }

  try {
    const raw = window.localStorage.getItem(DRIVE_SESSIONS_STORAGE_KEY);
    if (!raw) {
      return {};
    }

    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== "object") {
      return {};
    }

    const now = Date.now();
    const cleaned: StoredDriveSessionMap = {};
    for (const [key, entry] of Object.entries(parsed)) {
      if (
        entry &&
        typeof entry === "object" &&
        "accessToken" in entry &&
        "expiresAt" in entry &&
        typeof entry.accessToken === "string" &&
        typeof entry.expiresAt === "number" &&
        now < entry.expiresAt
      ) {
        cleaned[key.toLowerCase()] = {
          accessToken: entry.accessToken,
          expiresAt: entry.expiresAt,
        };
      }
    }
    return cleaned;
  } catch {
    return {};
  }
}

function writeSessionMap(map: StoredDriveSessionMap): void {
  if (typeof window === "undefined") {
    return;
  }

  try {
    if (Object.keys(map).length === 0) {
      window.localStorage.removeItem(DRIVE_SESSIONS_STORAGE_KEY);
      return;
    }
    window.localStorage.setItem(DRIVE_SESSIONS_STORAGE_KEY, JSON.stringify(map));
  } catch {
    // Ignore localStorage quota or privacy restrictions cleanly.
  }
}

/**
 * Caches a Google Drive OAuth access token for a specific Gmail address.
 */
export function saveDriveTokenSession(email: string, accessToken: string): void {
  const key = normalizeEmailKey(email);
  if (!key || !accessToken) {
    return;
  }

  const map = readSessionMap();
  map[key] = {
    accessToken,
    expiresAt: Date.now() + DRIVE_TOKEN_TTL_MS,
  };
  writeSessionMap(map);
}

/**
 * Reads a non-expired Google Drive OAuth access token for the requested Gmail account.
 */
export function loadDriveTokenSession(email?: string | null): string | null {
  if (!email) {
    return null;
  }

  const map = readSessionMap();
  return map[normalizeEmailKey(email)]?.accessToken ?? null;
}

/**
 * Lists all active, non-expired Google Drive OAuth token sessions cached in this browser.
 */
export function listActiveDriveSessionEntries(): Array<{
  email: string;
  accessToken: string;
}> {
  const map = readSessionMap();
  return Object.entries(map).map(([email, entry]) => ({
    email,
    accessToken: entry.accessToken,
  }));
}

/**
 * Clears cached Google Drive OAuth token(s) for a specific email or all accounts.
 */
export function clearDriveTokenSession(email?: string | null): void {
  if (!email) {
    writeSessionMap({});
    return;
  }

  const map = readSessionMap();
  delete map[normalizeEmailKey(email)];
  writeSessionMap(map);
}

function createDriveGoogleProvider(emailHint?: string): GoogleAuthProvider {
  const provider = new GoogleAuthProvider();
  provider.addScope(GOOGLE_DRIVE_FILE_SCOPE);
  const customParams: Record<string, string> = {
    prompt: "select_account",
  };
  if (emailHint && emailHint.trim()) {
    customParams.login_hint = emailHint.trim();
  }
  provider.setCustomParameters(customParams);
  return provider;
}

/**
 * Authenticates the primary administrator (`ajeerqiwaksa9102@gmail.com`) via Google Sign-In
 * with Drive file scope for Cloud Firestore and primary Drive folder access.
 */
export async function signInAuthorizedAdminWithDrive(): Promise<{
  user: User;
  accessToken: string;
}> {
  const auth = getFirebaseAuth();
  const provider = createDriveGoogleProvider(AUTHORIZED_ADMIN_EMAIL);

  const result = await signInWithPopup(auth, provider);
  const signedEmail = result.user.email ?? "";

  if (!isAuthorizedAdminEmail(signedEmail) || !result.user.emailVerified) {
    clearDriveTokenSession(signedEmail);
    await signOut(auth);
    throw new Error(
      `يجب تسجيل الدخول بالحساب الرئيسي المصرّح له (${AUTHORIZED_ADMIN_EMAIL}) لفتح قاعدة بيانات Firebase. يمكنك بعدها إضافة أي بريد Google Drive احتياطي من هذه الصفحة.`
    );
  }

  const credential = GoogleAuthProvider.credentialFromResult(result);
  const accessToken = credential?.accessToken ?? "";
  const hasServerDriveBridge = /^https:\/\/script\.google\.com\/macros\/s\//.test(
    APPS_SCRIPT_DRIVE_BRIDGE_URL.trim()
  );
  if (!accessToken && !hasServerDriveBridge) {
    throw new Error(
      "لم يتم استلام رمز صلاحية Google Drive. يرجى الموافقة على صلاحية Drive وإعادة المحاولة."
    );
  }

  if (accessToken) {
    saveDriveTokenSession(signedEmail, accessToken);
  }
  return { user: result.user, accessToken };
}

/**
 * Links or re-authenticates any Google Drive account (including secondary/backup Gmails)
 * using an isolated in-memory Auth app so the primary Firebase Auth session stays intact.
 */
export async function connectBackupDriveAccountPopup(emailHint?: string): Promise<{
  email: string;
  accessToken: string;
}> {
  const linkerAuth = getDriveLinkerAuth();
  await setPersistence(linkerAuth, inMemoryPersistence);

  const provider = createDriveGoogleProvider(emailHint);
  const result = await signInWithPopup(linkerAuth, provider);
  const email = (result.user.email ?? "").trim();
  const credential = GoogleAuthProvider.credentialFromResult(result);
  const accessToken = credential?.accessToken;

  await signOut(linkerAuth).catch(() => undefined);

  if (!email) {
    throw new Error("تعذر قراءة عنوان البريد الإلكتروني من حساب Google المختار.");
  }

  if (!accessToken) {
    throw new Error(
      `لم يتم استلام صلاحية Google Drive للحساب (${email}). يرجى الموافقة على الصلاحية.`
    );
  }

  saveDriveTokenSession(email, accessToken);
  return { email, accessToken };
}

/**
 * Signs out the primary Firebase Auth administrator and clears cached Drive OAuth tokens.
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
