import { DEFAULT_ADMIN_FORM_DATA } from "@/data/adminData";
import { DEFAULT_VERIFICATION_TOKEN } from "@/data/verificationData";
import type {
  AdminNoticeFormData,
  DecodedNoticeTokenPreview,
  VerificationResultState,
} from "@/types/verification";

const JWT_HEADER_BASE64 = "eyJ0eXAiOiJKV1QiLCJhbGciOiJIUzI1NiJ9";

function toBase64UrlFromBytes(bytes: Uint8Array): string {
  if (typeof Buffer !== "undefined") {
    return Buffer.from(bytes)
      .toString("base64")
      .replace(/\+/g, "-")
      .replace(/\//g, "_")
      .replace(/=+$/g, "");
  }

  let binary = "";
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary)
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/g, "");
}

function fromBase64UrlToBytes(segment: string): Uint8Array | null {
  try {
    const normalized = segment.replace(/-/g, "+").replace(/_/g, "/");
    const padded = normalized.padEnd(
      normalized.length + ((4 - (normalized.length % 4)) % 4),
      "="
    );

    if (typeof Buffer !== "undefined") {
      return Uint8Array.from(Buffer.from(padded, "base64"));
    }

    const binary = atob(padded);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i += 1) {
      bytes[i] = binary.charCodeAt(i);
    }
    return bytes;
  } catch {
    return null;
  }
}

function encodeUtf8Base64Url(text: string): string {
  const bytes = new TextEncoder().encode(text);
  return toBase64UrlFromBytes(bytes);
}

function decodeUtf8Base64Url(segment: string): Record<string, unknown> | null {
  try {
    const bytes = fromBase64UrlToBytes(segment);
    if (!bytes) {
      return null;
    }

    const decodedText = new TextDecoder().decode(bytes);
    const parsed: unknown = JSON.parse(decodedText);
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
      return parsed as Record<string, unknown>;
    }
    return null;
  } catch {
    return null;
  }
}

function computeDeterministicSignature(input: string): string {
  let h1 = 0x811c9dc5;
  let h2 = 0x9e3779b9;
  const bytes = new TextEncoder().encode(input);

  for (let i = 0; i < bytes.length; i += 1) {
    h1 ^= bytes[i];
    h1 = Math.imul(h1, 0x01000193);
    h2 ^= bytes[i] + ((i * 31) & 0xff);
    h2 = Math.imul(h2, 0x85ebca6b);
  }

  const digest = new Uint8Array(16);
  for (let i = 0; i < 4; i += 1) {
    digest[i] = (h1 >>> (i * 8)) & 0xff;
    digest[i + 4] = (h2 >>> (i * 8)) & 0xff;
    digest[i + 8] = ((h1 ^ h2) >>> (i * 8)) & 0xff;
    digest[i + 12] = ((h1 + h2) >>> (i * 8)) & 0xff;
  }

  return toBase64UrlFromBytes(digest);
}

function readOptionalString(
  payload: Record<string, unknown>,
  key: string
): string | undefined {
  return typeof payload[key] === "string" ? payload[key] : undefined;
}

/**
 * Encodes all admin notice form fields into a self-contained UTF-8 JWT-style token.
 */
export function encodeAdminNoticeToken(
  data: AdminNoticeFormData,
  noticeId?: string
): string {
  const cleanId = data.permitNumber.replace(/^TQ/i, "").trim() || "6332223";

  const payload = {
    service: "taqaul",
    id: cleanId,
    status: data.state,
    start_at: data.startDate,
    end_at: data.endDate,
    v: 1,
    ...(noticeId ? { nid: noticeId } : {}),
    d: {
      dt: data.documentTitle,
      rt: data.resultText,
      rs: data.resultSubtext,
      c1: data.copyLinePrimary,
      c2: data.copyLineSecondary,
      ps: data.permitSectionTitle,
      pn: data.permitNumber,
      pt: data.permitType,
      ws: data.workerSectionTitle,
      wn: data.workerName,
      wi: data.workerId,
      nat: data.nationality,
      pro: data.profession,
      gen: data.gender,
      dob: data.birthDate,
      fs: data.facilitySectionTitle,
      fn: data.facilityNumber,
      fa: data.facilityName,
    },
  };

  const encodedPayload = encodeUtf8Base64Url(JSON.stringify(payload));
  const signingInput = `${JWT_HEADER_BASE64}.${encodedPayload}`;
  const signature = computeDeterministicSignature(signingInput);

  return `${signingInput}.${signature}`;
}

/**
 * Decodes an Ajeer verification token (standard or admin-generated) safely.
 */
export function parseNoticeToken(rawToken?: string): DecodedNoticeTokenPreview {
  const token = rawToken?.trim() ?? "";
  if (!token) {
    return {
      rawToken: DEFAULT_VERIFICATION_TOKEN,
      isJwtFormat: true,
      isDefaultToken: true,
      status: "valid",
    };
  }

  if (token === DEFAULT_VERIFICATION_TOKEN) {
    return {
      rawToken: token,
      isJwtFormat: true,
      isDefaultToken: true,
      service: "taqaul",
      id: "6332223",
      status: "valid",
      startAt: "2026-10-13",
      endAt: "2027-04-12",
    };
  }

  const parts = token.split(".");
  if (parts.length !== 3) {
    return {
      rawToken: token,
      isJwtFormat: false,
    };
  }

  const payload = decodeUtf8Base64Url(parts[1]);
  if (!payload) {
    return {
      rawToken: token,
      isJwtFormat: false,
    };
  }

  const rawDetails = payload.d;
  const details =
    rawDetails && typeof rawDetails === "object" && !Array.isArray(rawDetails)
      ? (rawDetails as Record<string, unknown>)
      : null;

  const statusStr = readOptionalString(payload, "status");
  const startAt = readOptionalString(payload, "start_at");
  const endAt = readOptionalString(payload, "end_at");
  const id = readOptionalString(payload, "id");
  const nid = readOptionalString(payload, "nid");

  const state: VerificationResultState | undefined =
    statusStr === "valid" || statusStr === "invalid" ? statusStr : undefined;

  const overrides: Partial<AdminNoticeFormData> | undefined = details
    ? {
        state,
        documentTitle: readOptionalString(details, "dt"),
        resultText: readOptionalString(details, "rt"),
        resultSubtext: readOptionalString(details, "rs"),
        copyLinePrimary: readOptionalString(details, "c1"),
        copyLineSecondary: readOptionalString(details, "c2"),
        permitSectionTitle: readOptionalString(details, "ps"),
        permitNumber: readOptionalString(details, "pn"),
        permitType: readOptionalString(details, "pt"),
        startDate: startAt,
        endDate: endAt,
        workerSectionTitle: readOptionalString(details, "ws"),
        workerName: readOptionalString(details, "wn"),
        workerId: readOptionalString(details, "wi"),
        nationality: readOptionalString(details, "nat"),
        profession: readOptionalString(details, "pro"),
        gender: readOptionalString(details, "gen"),
        birthDate: readOptionalString(details, "dob"),
        facilitySectionTitle: readOptionalString(details, "fs"),
        facilityNumber: readOptionalString(details, "fn"),
        facilityName: readOptionalString(details, "fa"),
      }
    : undefined;

  return {
    rawToken: token,
    isJwtFormat: true,
    isDefaultToken: false,
    nid,
    service: readOptionalString(payload, "service"),
    id,
    status: statusStr,
    startAt,
    endAt,
    overrides,
  };
}

/**
 * Converts a verification token string into an editable AdminNoticeFormData object.
 */
export function noticeTokenToFormData(rawToken?: string): AdminNoticeFormData {
  const decoded = parseNoticeToken(rawToken);
  if (!decoded.isJwtFormat || decoded.isDefaultToken) {
    return { ...DEFAULT_ADMIN_FORM_DATA };
  }

  const ov = decoded.overrides;
  if (!ov) {
    return {
      ...DEFAULT_ADMIN_FORM_DATA,
      state: decoded.status === "invalid" ? "invalid" : "valid",
      permitNumber: decoded.id
        ? `TQ${decoded.id}`
        : DEFAULT_ADMIN_FORM_DATA.permitNumber,
      startDate: decoded.startAt ?? DEFAULT_ADMIN_FORM_DATA.startDate,
      endDate: decoded.endAt ?? DEFAULT_ADMIN_FORM_DATA.endDate,
    };
  }

  return {
    state: ov.state ?? DEFAULT_ADMIN_FORM_DATA.state,
    documentTitle: ov.documentTitle ?? DEFAULT_ADMIN_FORM_DATA.documentTitle,
    resultText: ov.resultText ?? DEFAULT_ADMIN_FORM_DATA.resultText,
    resultSubtext: ov.resultSubtext ?? DEFAULT_ADMIN_FORM_DATA.resultSubtext,
    copyLinePrimary:
      ov.copyLinePrimary ?? DEFAULT_ADMIN_FORM_DATA.copyLinePrimary,
    copyLineSecondary:
      ov.copyLineSecondary ?? DEFAULT_ADMIN_FORM_DATA.copyLineSecondary,
    permitSectionTitle:
      ov.permitSectionTitle ?? DEFAULT_ADMIN_FORM_DATA.permitSectionTitle,
    permitNumber: ov.permitNumber ?? DEFAULT_ADMIN_FORM_DATA.permitNumber,
    permitType: ov.permitType ?? DEFAULT_ADMIN_FORM_DATA.permitType,
    startDate: ov.startDate ?? DEFAULT_ADMIN_FORM_DATA.startDate,
    endDate: ov.endDate ?? DEFAULT_ADMIN_FORM_DATA.endDate,
    workerSectionTitle:
      ov.workerSectionTitle ?? DEFAULT_ADMIN_FORM_DATA.workerSectionTitle,
    workerName: ov.workerName ?? DEFAULT_ADMIN_FORM_DATA.workerName,
    workerId: ov.workerId ?? DEFAULT_ADMIN_FORM_DATA.workerId,
    nationality: ov.nationality ?? DEFAULT_ADMIN_FORM_DATA.nationality,
    profession: ov.profession ?? DEFAULT_ADMIN_FORM_DATA.profession,
    gender: ov.gender ?? DEFAULT_ADMIN_FORM_DATA.gender,
    birthDate: ov.birthDate ?? DEFAULT_ADMIN_FORM_DATA.birthDate,
    facilitySectionTitle:
      ov.facilitySectionTitle ?? DEFAULT_ADMIN_FORM_DATA.facilitySectionTitle,
    facilityNumber:
      ov.facilityNumber ?? DEFAULT_ADMIN_FORM_DATA.facilityNumber,
    facilityName: ov.facilityName ?? DEFAULT_ADMIN_FORM_DATA.facilityName,
  };
}
