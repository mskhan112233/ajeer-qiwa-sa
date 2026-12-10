import { DEFAULT_ADMIN_FORM_DATA } from "@/data/adminData";
import { DEFAULT_VERIFICATION_TOKEN } from "@/data/verificationData";
import type {
  AdminNoticeFormData,
  DecodedNoticeTokenPreview,
  VerificationResultState,
} from "@/types/verification";

const COMPACT_JWT_HEADER_BASE64 = "eyJhbGciOiJIUzI1NiJ9";
const COMPACT_IAT_EPOCH = 1700000000;

function toCompactDate(value: string): string {
  const trimmed = value.trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
    return trimmed.replace(/-/g, "");
  }
  return trimmed;
}

function fromCompactDate(value?: string): string | undefined {
  if (!value) {
    return undefined;
  }
  const trimmed = value.trim();
  if (/^\d{8}$/.test(trimmed)) {
    return `${trimmed.slice(0, 4)}-${trimmed.slice(4, 6)}-${trimmed.slice(6, 8)}`;
  }
  return value;
}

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

const SHA256_K = [
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1,
  0x923f82a4, 0xab1c5ed5, 0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3,
  0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174, 0xe49b69c1, 0xefbe4786,
  0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147,
  0x06ca6351, 0x14292967, 0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13,
  0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85, 0xa2bfe8a1, 0xa81a664b,
  0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a,
  0x5b9cca4f, 0x682e6ff3, 0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208,
  0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
];

function rotr(value: number, bits: number): number {
  return (value >>> bits) | (value << (32 - bits));
}

function computeDeterministicSignature(input: string): string {
  const utf8 = new TextEncoder().encode(input);
  const bitLen = utf8.length * 8;
  const paddedLen = Math.ceil((utf8.length + 9) / 64) * 64;
  const padded = new Uint8Array(paddedLen);
  padded.set(utf8);
  padded[utf8.length] = 0x80;

  const view = new DataView(padded.buffer);
  view.setUint32(paddedLen - 8, Math.floor(bitLen / 0x100000000), false);
  view.setUint32(paddedLen - 4, bitLen >>> 0, false);

  const hash = [
    0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a,
    0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19,
  ];
  const w = new Uint32Array(64);

  for (let offset = 0; offset < paddedLen; offset += 64) {
    for (let i = 0; i < 16; i += 1) {
      w[i] = view.getUint32(offset + i * 4, false);
    }
    for (let i = 16; i < 64; i += 1) {
      const s0 = rotr(w[i - 15], 7) ^ rotr(w[i - 15], 18) ^ (w[i - 15] >>> 3);
      const s1 = rotr(w[i - 2], 17) ^ rotr(w[i - 2], 19) ^ (w[i - 2] >>> 10);
      w[i] = (w[i - 16] + s0 + w[i - 7] + s1) >>> 0;
    }

    let [a, b, c, d, e, f, g, h] = hash;
    for (let i = 0; i < 64; i += 1) {
      const S1 = rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25);
      const ch = (e & f) ^ (~e & g);
      const temp1 = (h + S1 + ch + SHA256_K[i] + w[i]) >>> 0;
      const S0 = rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22);
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const temp2 = (S0 + maj) >>> 0;
      h = g;
      g = f;
      f = e;
      e = (d + temp1) >>> 0;
      d = c;
      c = b;
      b = a;
      a = (temp1 + temp2) >>> 0;
    }

    hash[0] = (hash[0] + a) >>> 0;
    hash[1] = (hash[1] + b) >>> 0;
    hash[2] = (hash[2] + c) >>> 0;
    hash[3] = (hash[3] + d) >>> 0;
    hash[4] = (hash[4] + e) >>> 0;
    hash[5] = (hash[5] + f) >>> 0;
    hash[6] = (hash[6] + g) >>> 0;
    hash[7] = (hash[7] + h) >>> 0;
  }

  const digest = new Uint8Array(32);
  const digestView = new DataView(digest.buffer);
  for (let i = 0; i < 8; i += 1) {
    digestView.setUint32(i * 4, hash[i], false);
  }

  return toBase64UrlFromBytes(digest.slice(0, 10));
}

function readOptionalString(
  payload: Record<string, unknown>,
  key: string
): string | undefined {
  return typeof payload[key] === "string" ? payload[key] : undefined;
}

/**
 * Normalizes a permit number into the canonical compact ID seed used in both
 * compact JWT claims (`payload.i`) and Cloud Firestore notice document IDs.
 */
export function extractCompactPermitSeed(permitNumber: string): string {
  return permitNumber.replace(/^TQ/i, "").trim() || "6332223";
}

export interface EncodeAdminNoticeTokenOptions {
  includeDetails?: boolean;
}

const COMPACT_DETAIL_FIELD_MAP = [
  ["dt", "documentTitle"],
  ["rt", "resultText"],
  ["rs", "resultSubtext"],
  ["c1", "copyLinePrimary"],
  ["c2", "copyLineSecondary"],
  ["ps", "permitSectionTitle"],
  ["pn", "permitNumber"],
  ["pt", "permitType"],
  ["ws", "workerSectionTitle"],
  ["wn", "workerName"],
  ["wi", "workerId"],
  ["nat", "nationality"],
  ["pro", "profession"],
  ["gen", "gender"],
  ["dob", "birthDate"],
  ["fs", "facilitySectionTitle"],
  ["fn", "facilityNumber"],
  ["fa", "facilityName"],
] as const satisfies ReadonlyArray<readonly [string, keyof AdminNoticeFormData]>;

function buildCompactTokenDetails(
  data: AdminNoticeFormData
): Record<string, string> {
  const details: Record<string, string> = {};
  for (const [shortKey, formKey] of COMPACT_DETAIL_FIELD_MAP) {
    const value = data[formKey];
    if (value !== DEFAULT_ADMIN_FORM_DATA[formKey]) {
      details[shortKey] = value;
    }
  }
  if (Object.keys(details).length === 0) {
    details.pt = data.permitType;
  }
  return details;
}

/**
 * Encodes verification claims into a deterministic HS256-shaped JWT token.
 * By default (`includeDetails !== false`), embeds compact non-default field
 * overrides (`payload.d`) so new share links render 100% of fields at 0ms while
 * still syncing with Cloud Firestore, Google Drive, and Turso DB.
 */
export function encodeAdminNoticeToken(
  data: AdminNoticeFormData,
  issuedAtSeconds = 1791794057,
  options?: EncodeAdminNoticeTokenOptions
): string {
  const cleanId = extractCompactPermitSeed(data.permitNumber);
  const iat =
    typeof issuedAtSeconds === "number" && Number.isFinite(issuedAtSeconds)
      ? Math.floor(issuedAtSeconds)
      : 1791794057;
  const compactIat = iat >= COMPACT_IAT_EPOCH ? iat - COMPACT_IAT_EPOCH : iat;
  const includeDetails = options?.includeDetails ?? true;

  const payload: Record<string, unknown> = {
    i: cleanId,
    t: compactIat,
    s: data.state === "valid" ? 1 : 0,
    a: toCompactDate(data.startDate),
    b: toCompactDate(data.endDate),
  };

  if (includeDetails) {
    payload.d = buildCompactTokenDetails(data);
  }

  const encodedPayload = encodeUtf8Base64Url(JSON.stringify(payload));
  const signingInput = `${COMPACT_JWT_HEADER_BASE64}.${encodedPayload}`;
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
      iat: 1791794057,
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

  const statusStr =
    readOptionalString(payload, "status") ??
    (payload.s === 1 ? "valid" : payload.s === 0 ? "invalid" : undefined);
  const startAt =
    readOptionalString(payload, "start_at") ??
    fromCompactDate(readOptionalString(payload, "a"));
  const endAt =
    readOptionalString(payload, "end_at") ??
    fromCompactDate(readOptionalString(payload, "b"));
  const id = readOptionalString(payload, "id") ?? readOptionalString(payload, "i");
  const nid = readOptionalString(payload, "nid");
  const iat =
    typeof payload.iat === "number" && Number.isFinite(payload.iat)
      ? Math.floor(payload.iat)
      : typeof payload.t === "number" && Number.isFinite(payload.t)
        ? payload.t < 1_000_000_000
          ? COMPACT_IAT_EPOCH + Math.floor(payload.t)
          : Math.floor(payload.t)
        : undefined;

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
    iat,
    service: readOptionalString(payload, "service") ?? "taqaul",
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
