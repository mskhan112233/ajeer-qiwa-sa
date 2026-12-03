"use client";

import { useFirebaseAnalytics } from "@/hooks/useFirebaseAnalytics";

/**
 * Mounts client-side Firebase App & Analytics initialization without altering DOM layout.
 */
export function FirebaseInitializer() {
  useFirebaseAnalytics();
  return null;
}
