import {
  AUTHORIZED_ADMIN_EMAIL,
  FIREBASE_CONFIG,
  FIRESTORE_COLLECTION_NOTICES,
} from "@/data/firebaseConfig";
import type {
  AdminNoticeFormData,
  SyncedNoticeRecord,
  VerificationResultState,
} from "@/types/verification";

export interface FirestoreFormMap {
  decisionTitle: string;
  resultTitle: string;
  resultSubtitle: string;
  confirmText1: string;
  confirmText2: string;
  permitSectionTitle: string;
  permitNumber: string;
  permitType: string;
  startDate: string;
  endDate: string;
  workerSectionTitle: string;
  workerName: string;
  workerId: string;
  nationality: string;
  occupation: string;
  gender: string;
  birthDate: string;
  facilitySectionTitle: string;
  facilityNumber: string;
  facilityName: string;
}

interface FirestoreRestValue {
  stringValue?: string;
  timestampValue?: string;
  integerValue?: string;
  doubleValue?: number;
  booleanValue?: boolean;
  mapValue?: { fields?: Record<string, FirestoreRestValue> };
}

interface FirestoreRestDocument {
  name?: string;
  fields?: Record<string, FirestoreRestValue>;
}

/**
 * Clamps an arbitrary value to a safe string bounded by `maxLen`.
 */
export function clampString(value: unknown, maxLen: number): string {
  if (typeof value !== "string") {
    return "";
  }
  return value.length <= maxLen ? value : value.slice(0, maxLen);
}

/**
 * Normalizes Firestore timestamp/string values into an ISO string.
 */
export function normalizeTimestampString(value: unknown): string {
  if (typeof value === "string" && value.trim()) {
    return clampString(value, 64);
  }
  if (
    value &&
    typeof value === "object" &&
    "toDate" in value &&
    typeof (value as { toDate: () => Date }).toDate === "function"
  ) {
    return (value as { toDate: () => Date }).toDate().toISOString();
  }
  return new Date().toISOString();
}

/**
 * Generates a deterministic Firestore-safe document ID (>= 18 chars) from permit number and token.
 */
export function buildFirestoreNoticeId(
  token: string,
  permitNumber: string
): string {
  let h1 = 2166136261;
  let h2 = 0x9e3779b9;
  for (let i = 0; i < token.length; i += 1) {
    const ch = token.charCodeAt(i);
    h1 ^= ch;
    h1 = Math.imul(h1, 16777619);
    h2 ^= ch + ((i * 31) & 0xff);
    h2 = Math.imul(h2, 0x85ebca6b);
  }
  const hexHash = `${(h1 >>> 0).toString(16).padStart(8, "0")}${(h2 >>> 0).toString(16).padStart(8, "0")}`;
  const normalizedPermit = permitNumber.replace(/^TQ/i, "").trim();
  const slug = normalizedPermit
    .replace(/[^a-zA-Z0-9_-]/g, "")
    .slice(0, 32);
  const prefix = slug || "notice";
  return `${prefix}_${hexHash}`.slice(0, 64);
}

/**
 * Maps internal AdminNoticeFormData into Firestore document `form` fields.
 */
export function mapAdminFormToFirestore(
  form: AdminNoticeFormData
): FirestoreFormMap {
  return {
    decisionTitle: clampString(form.documentTitle, 500),
    resultTitle: clampString(form.resultText, 500),
    resultSubtitle: clampString(form.resultSubtext, 500),
    confirmText1: clampString(form.copyLinePrimary, 500),
    confirmText2: clampString(form.copyLineSecondary, 500),
    permitSectionTitle: clampString(form.permitSectionTitle, 500),
    permitNumber: clampString(form.permitNumber, 500),
    permitType: clampString(form.permitType, 500),
    startDate: clampString(form.startDate, 500),
    endDate: clampString(form.endDate, 500),
    workerSectionTitle: clampString(form.workerSectionTitle, 500),
    workerName: clampString(form.workerName, 500),
    workerId: clampString(form.workerId, 500),
    nationality: clampString(form.nationality, 500),
    occupation: clampString(form.profession, 500),
    gender: clampString(form.gender, 500),
    birthDate: clampString(form.birthDate, 500),
    facilitySectionTitle: clampString(form.facilitySectionTitle, 500),
    facilityNumber: clampString(form.facilityNumber, 500),
    facilityName: clampString(form.facilityName, 500),
  };
}

function mapFirestoreToAdminForm(
  rawForm: Partial<FirestoreFormMap> | undefined,
  fallbackStatus: VerificationResultState
): AdminNoticeFormData {
  return {
    state: fallbackStatus,
    documentTitle: rawForm?.decisionTitle ?? "",
    resultText: rawForm?.resultTitle ?? "",
    resultSubtext: rawForm?.resultSubtitle ?? "",
    copyLinePrimary: rawForm?.confirmText1 ?? "",
    copyLineSecondary: rawForm?.confirmText2 ?? "",
    permitSectionTitle: rawForm?.permitSectionTitle ?? "",
    permitNumber: rawForm?.permitNumber ?? "",
    permitType: rawForm?.permitType ?? "",
    startDate: rawForm?.startDate ?? "",
    endDate: rawForm?.endDate ?? "",
    workerSectionTitle: rawForm?.workerSectionTitle ?? "",
    workerName: rawForm?.workerName ?? "",
    workerId: rawForm?.workerId ?? "",
    nationality: rawForm?.nationality ?? "",
    profession: rawForm?.occupation ?? "",
    gender: rawForm?.gender ?? "",
    birthDate: rawForm?.birthDate ?? "",
    facilitySectionTitle: rawForm?.facilitySectionTitle ?? "",
    facilityNumber: rawForm?.facilityNumber ?? "",
    facilityName: rawForm?.facilityName ?? "",
  };
}

/**
 * Converts raw Firestore document fields into a typed SyncedNoticeRecord.
 */
export function mapFirestoreDocToSyncedNotice(
  docId: string,
  data: Record<string, unknown>
): SyncedNoticeRecord {
  const status: VerificationResultState =
    data.status === "invalid" ? "invalid" : "valid";
  return {
    id: typeof data.id === "string" ? data.id : docId,
    status,
    permitNumber:
      typeof data.permitNumber === "string" ? data.permitNumber : "-",
    token: typeof data.token === "string" ? data.token : "",
    shareUrl: typeof data.shareUrl === "string" ? data.shareUrl : "",
    ownerEmail:
      typeof data.ownerEmail === "string"
        ? data.ownerEmail
        : AUTHORIZED_ADMIN_EMAIL,
    form: mapFirestoreToAdminForm(
      data.form as Partial<FirestoreFormMap> | undefined,
      status
    ),
    driveFileId:
      typeof data.driveFileId === "string" ? data.driveFileId : undefined,
    driveFolderId:
      typeof data.driveFolderId === "string" ? data.driveFolderId : undefined,
    driveFileUrl:
      typeof data.driveFileUrl === "string" ? data.driveFileUrl : undefined,
    driveFileName:
      typeof data.driveFileName === "string" ? data.driveFileName : undefined,
    driveAccountEmail:
      typeof data.driveAccountEmail === "string"
        ? data.driveAccountEmail
        : undefined,
    syncedAt: typeof data.syncedAt === "string" ? data.syncedAt : undefined,
    createdAt: normalizeTimestampString(data.createdAt),
    updatedAt: normalizeTimestampString(data.updatedAt),
  };
}

function decodeFirestoreRestValue(
  value: FirestoreRestValue | undefined
): unknown {
  if (!value || typeof value !== "object") {
    return undefined;
  }
  if (typeof value.stringValue === "string") {
    return value.stringValue;
  }
  if (typeof value.timestampValue === "string") {
    return value.timestampValue;
  }
  if (typeof value.booleanValue === "boolean") {
    return value.booleanValue;
  }
  if (typeof value.doubleValue === "number") {
    return value.doubleValue;
  }
  if (typeof value.integerValue === "string") {
    const parsed = Number(value.integerValue);
    return Number.isFinite(parsed) ? parsed : value.integerValue;
  }
  if (value.mapValue?.fields) {
    return decodeFirestoreRestMap(value.mapValue.fields);
  }
  return undefined;
}

function decodeFirestoreRestMap(
  fields: Record<string, FirestoreRestValue> | undefined
): Record<string, unknown> {
  const result: Record<string, unknown> = {};
  if (!fields) {
    return result;
  }
  for (const [key, rawVal] of Object.entries(fields)) {
    const decoded = decodeFirestoreRestValue(rawVal);
    if (decoded !== undefined) {
      result[key] = decoded;
    }
  }
  return result;
}

function getFirestoreRestDocumentsBaseUrl(): string | null {
  const projectId = FIREBASE_CONFIG.projectId?.trim();
  if (!projectId) {
    return null;
  }
  return `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(projectId)}/databases/(default)/documents`;
}

function mapRestDocumentToSyncedNotice(
  docPayload: FirestoreRestDocument | undefined
): SyncedNoticeRecord | null {
  if (!docPayload?.name || !docPayload.fields) {
    return null;
  }
  const docId = docPayload.name.split("/").pop() || "";
  if (!docId) {
    return null;
  }
  return mapFirestoreDocToSyncedNotice(
    docId,
    decodeFirestoreRestMap(docPayload.fields)
  );
}

/**
 * Fetches candidate notice IDs in a single HTTP 200 REST `:batchGet` request without
 * importing Firebase SDK or emitting HTTP 404 console errors on misses.
 */
export async function fetchSingleNoticeBatchFromFirestoreRest(
  noticeIds: readonly string[]
): Promise<SyncedNoticeRecord | null> {
  const baseUrl = getFirestoreRestDocumentsBaseUrl();
  const projectId = FIREBASE_CONFIG.projectId?.trim();
  const validIds = noticeIds
    .map((id) => id.trim())
    .filter((id) => id.length >= 16);

  if (!baseUrl || !projectId || validIds.length === 0) {
    return null;
  }

  try {
    const documents = validIds.map(
      (id) =>
        `projects/${projectId}/databases/(default)/documents/${FIRESTORE_COLLECTION_NOTICES}/${id}`
    );
    const res = await fetch(`${baseUrl}:batchGet`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ documents }),
    });
    if (!res.ok) {
      return null;
    }

    const entries = (await res.json()) as Array<{
      found?: FirestoreRestDocument;
    }>;
    if (!Array.isArray(entries)) {
      return null;
    }

    const byId = new Map<string, SyncedNoticeRecord>();
    for (const entry of entries) {
      const record = mapRestDocumentToSyncedNotice(entry?.found);
      if (record) {
        byId.set(record.id, record);
      }
    }

    for (const id of validIds) {
      const matched = byId.get(id);
      if (matched) {
        return matched;
      }
    }
    return null;
  } catch {
    return null;
  }
}

/**
 * Fallback lookup querying Firestore REST `:runQuery` by exact notice `token` (always HTTP 200).
 */
export async function fetchSingleNoticeByTokenFromFirestoreRest(
  token: string
): Promise<SyncedNoticeRecord | null> {
  const baseUrl = getFirestoreRestDocumentsBaseUrl();
  const cleanToken = token.trim();
  if (!baseUrl || cleanToken.length < 16) {
    return null;
  }

  try {
    const res = await fetch(`${baseUrl}:runQuery`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        structuredQuery: {
          from: [{ collectionId: FIRESTORE_COLLECTION_NOTICES }],
          where: {
            fieldFilter: {
              field: { fieldPath: "token" },
              op: "EQUAL",
              value: { stringValue: cleanToken },
            },
          },
          limit: 1,
        },
      }),
    });
    if (!res.ok) {
      return null;
    }

    const rows = (await res.json()) as Array<{
      document?: FirestoreRestDocument;
    }>;
    if (!Array.isArray(rows)) {
      return null;
    }
    return mapRestDocumentToSyncedNotice(rows[0]?.document);
  } catch {
    return null;
  }
}
