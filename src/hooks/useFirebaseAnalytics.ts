"use client";

import { useEffect } from "react";
import { usePathname } from "next/navigation";
import { logEvent } from "firebase/analytics";
import { getFirebaseApp, initFirebaseAnalytics } from "@/utils/firebase";

/**
 * Initializes Firebase App and Analytics on the client and tracks route views cleanly.
 */
export function useFirebaseAnalytics(): void {
  const pathname = usePathname();

  useEffect(() => {
    let active = true;

    getFirebaseApp();

    void initFirebaseAnalytics().then((analytics) => {
      if (!active || !analytics) {
        return;
      }

      try {
        logEvent(analytics, "page_view", {
          page_path: pathname,
        });
      } catch {
        // Ignore analytics telemetry failures cleanly.
      }
    });

    return () => {
      active = false;
    };
  }, [pathname]);
}
