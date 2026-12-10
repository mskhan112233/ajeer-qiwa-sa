"use client";

import { useEffect } from "react";
import { usePathname } from "next/navigation";

/**
 * Lazily initializes Firebase App and Analytics during browser idle time so
 * Firebase SDK bundles never block critical page hydration or rendering.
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
      void Promise.all([
        import("firebase/analytics"),
        import("@/utils/firebase"),
      ])
        .then(async ([{ logEvent }, { getFirebaseApp, initFirebaseAnalytics }]) => {
          if (!active) {
            return;
          }
          getFirebaseApp();
          const analytics = await initFirebaseAnalytics();
          if (!active || !analytics) {
            return;
          }
          logEvent(analytics, "page_view", {
            page_path: pathname,
          });
        })
        .catch(() => undefined);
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
