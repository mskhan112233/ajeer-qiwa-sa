"use client";

import { useCallback, useEffect, useState, useSyncExternalStore } from "react";
import { COOKIE_CONSENT_DATA } from "@/data/cookieConsentData";
import { hasBrowserCookie, setBrowserCookie } from "@/utils/cookies";

const listeners = new Set<() => void>();

function subscribe(callback: () => void): () => void {
  listeners.add(callback);
  return () => {
    listeners.delete(callback);
  };
}

function notifyListeners(): void {
  listeners.forEach((listener) => listener());
}

function getClientVisibilitySnapshot(): boolean {
  return !hasBrowserCookie(COOKIE_CONSENT_DATA.cookieName);
}

function getServerVisibilitySnapshot(): boolean {
  return false;
}

/**
 * Manages the Ajeer cookie consent bar visibility, optional preference checkbox,
 * cookie persistence, and the `--cookie-consent-bar-height` CSS custom property
 * used to shift floating widgets above the bar.
 */
export function useCookieConsent() {
  const isVisible = useSyncExternalStore(
    subscribe,
    getClientVisibilitySnapshot,
    getServerVisibilitySnapshot
  );
  const [optionalAccepted, setOptionalAccepted] = useState<boolean>(false);

  const confirmConsent = useCallback(() => {
    const value = optionalAccepted ? "all" : "necessary";
    setBrowserCookie(
      COOKIE_CONSENT_DATA.cookieName,
      value,
      COOKIE_CONSENT_DATA.cookieMaxAgeSeconds
    );
    document.documentElement.style.removeProperty("--cookie-consent-bar-height");
    notifyListeners();
  }, [optionalAccepted]);

  useEffect(() => {
    if (!isVisible) {
      document.documentElement.style.removeProperty(
        "--cookie-consent-bar-height"
      );
      return;
    }

    const barElement = document.getElementById("cookieConsentBar");
    if (!barElement) {
      return;
    }

    const updateHeight = () => {
      const height = Math.round(barElement.getBoundingClientRect().height);
      document.documentElement.style.setProperty(
        "--cookie-consent-bar-height",
        `${height}px`
      );
    };

    updateHeight();

    if (typeof ResizeObserver === "undefined") {
      window.addEventListener("resize", updateHeight);
      return () => {
        window.removeEventListener("resize", updateHeight);
        document.documentElement.style.removeProperty(
          "--cookie-consent-bar-height"
        );
      };
    }

    const observer = new ResizeObserver(updateHeight);
    observer.observe(barElement);

    return () => {
      observer.disconnect();
      document.documentElement.style.removeProperty(
        "--cookie-consent-bar-height"
      );
    };
  }, [isVisible]);

  return {
    isVisible,
    optionalAccepted,
    setOptionalAccepted,
    confirmConsent,
  };
}
