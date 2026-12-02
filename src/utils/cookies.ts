/**
 * Reads whether a named browser cookie is currently set.
 */
export function hasBrowserCookie(cookieName: string): boolean {
  if (typeof document === "undefined") {
    return true;
  }

  const prefix = `${cookieName}=`;
  return document.cookie
    .split(";")
    .some((cookiePart) => cookiePart.trim().startsWith(prefix));
}

/**
 * Persists a browser cookie with Lax SameSite and automatic Secure flag on HTTPS.
 */
export function setBrowserCookie(
  cookieName: string,
  value: string,
  maxAgeSeconds: number
): void {
  if (typeof document === "undefined") {
    return;
  }

  const secureFlag =
    typeof window !== "undefined" && window.location.protocol === "https:"
      ? ";secure"
      : "";

  document.cookie = `${cookieName}=${value};path=/;max-age=${maxAgeSeconds};samesite=lax${secureFlag}`;
}
