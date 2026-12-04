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
    let idleTimer: number | null = null;
    let idleHandle: number | null = null;

    const bootAnalytics = () => {
      if (!active) {
        return;
      }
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
    };

    type IdleWindow = Window & {
      requestIdleCallback?: (cb: () => void, opts?: { timeout?: number }) => number;
      cancelIdleCallback?: (handle: number) => void;
    };

    const win: IdleWindow | undefined =
      typeof window !== "undefined" ? (window as IdleWindow) : undefined;

    if (win && typeof win.requestIdleCallback === "function") {
      idleHandle = win.requestIdleCallback(bootAnalytics, { timeout: 2000 });
    } else if (win) {
      idleTimer = win.setTimeout(bootAnalytics, 1200);
    }

    return () => {
      active = false;
      if (idleTimer !== null && win) {
        win.clearTimeout(idleTimer);
      }
      if (idleHandle !== null && win && typeof win.cancelIdleCallback === "function") {
        win.cancelIdleCallback(idleHandle);
      }
    };
  }, [pathname]);
}
