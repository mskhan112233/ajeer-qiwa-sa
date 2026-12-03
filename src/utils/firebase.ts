import { getApp, getApps, initializeApp, type FirebaseApp } from "firebase/app";
import { getAnalytics, isSupported, type Analytics } from "firebase/analytics";
import { FIREBASE_CONFIG } from "@/data/firebaseConfig";

let cachedAnalyticsPromise: Promise<Analytics | null> | null = null;

/**
 * Returns the singleton Firebase App instance without duplicating initialization on HMR.
 */
export function getFirebaseApp(): FirebaseApp {
  return getApps().length > 0 ? getApp() : initializeApp(FIREBASE_CONFIG);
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
