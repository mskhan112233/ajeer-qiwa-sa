import type { DecodedNoticeTokenPreview } from "@/types/verification";

function decodeBase64UrlSegment(
  segment: string
): Record<string, unknown> | null {
  try {
    const normalized = segment.replace(/-/g, "+").replace(/_/g, "/");
    const padded = normalized.padEnd(
      normalized.length + ((4 - (normalized.length % 4)) % 4),
      "="
    );

    const decodedText =
      typeof window === "undefined"
        ? Buffer.from(padded, "base64").toString("utf-8")
        : atob(padded);

    const parsed: unknown = JSON.parse(decodedText);
    if (parsed && typeof parsed === "object") {
      return parsed as Record<string, unknown>;
    }
    return null;
  } catch {
    return null;
  }
}

/**
 * Decodes an Ajeer verification JWT token without throwing on malformed input.
 */
export function parseNoticeToken(rawToken?: string): DecodedNoticeTokenPreview {
  const token = rawToken?.trim() ?? "";
  const parts = token.split(".");

  if (parts.length !== 3) {
    return {
      rawToken: token,
      isJwtFormat: false,
    };
  }

  const payload = decodeBase64UrlSegment(parts[1]);
  if (!payload) {
    return {
      rawToken: token,
      isJwtFormat: false,
    };
  }

  return {
    rawToken: token,
    isJwtFormat: true,
    service: typeof payload.service === "string" ? payload.service : undefined,
    id: typeof payload.id === "string" ? payload.id : undefined,
    status: typeof payload.status === "string" ? payload.status : undefined,
    startAt: typeof payload.start_at === "string" ? payload.start_at : undefined,
    endAt: typeof payload.end_at === "string" ? payload.end_at : undefined,
  };
}
