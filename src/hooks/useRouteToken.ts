"use client";

import { useSyncExternalStore } from "react";

function subscribeLocationChange(callback: () => void): () => void {
  if (typeof window === "undefined") {
    return () => {};
  }

  window.addEventListener("popstate", callback);
  return () => {
    window.removeEventListener("popstate", callback);
  };
}

/**
 * Extracts a verification token segment from `/notice-verification/<token>` or
 * `/notice-verification/<token>/next` URLs.
 */
export function extractNoticeTokenFromPath(
  pathname: string
): string | undefined {
  const cleaned = pathname.replace(/\/+$/, "");
  if (!cleaned.startsWith("/notice-verification/")) {
    return undefined;
  }

  const segments = cleaned
    .slice("/notice-verification/".length)
    .split("/")
    .filter(Boolean);

  if (segments.length === 0) {
    return undefined;
  }

  if (segments[0] === "next") {
    return undefined;
  }

  if (segments.length === 1 || (segments.length === 2 && segments[1] === "next")) {
    try {
      return decodeURIComponent(segments[0]);
    } catch {
      return segments[0];
    }
  }

  return undefined;
}

/**
 * Reads the dynamic verification token safely across SSR/static export rewrites
 * and client-side navigation without causing React hydration mismatches.
 */
export function useRouteToken(fallbackToken?: string): string | undefined {
  return useSyncExternalStore(
    subscribeLocationChange,
    () => {
      if (typeof window === "undefined") {
        return fallbackToken;
      }
      return extractNoticeTokenFromPath(window.location.pathname) ?? fallbackToken;
    },
    () => fallbackToken
  );
}
