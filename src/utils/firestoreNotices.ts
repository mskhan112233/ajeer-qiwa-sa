import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  orderBy,
  query,
  setDoc,
} from "firebase/firestore";
import {
  AUTHORIZED_ADMIN_EMAIL,
  FIRESTORE_COLLECTION_NOTICES,
  FIRESTORE_COLLECTION_SETTINGS,
  FIRESTORE_DOC_GOOGLE_DRIVE,
} from "@/data/firebaseConfig";
import type {
  AdminNoticeFormData,
  DriveFolderConfig,
  SyncedNoticeRecord,
  VerificationResultState,
} from "@/types/verification";
import { getFirebaseFirestore } from "@/utils/firebase";

interface FirestoreFormMap {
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

interface FirestoreNoticePayload {
  id: string;
  status: VerificationResultState;
  permitNumber: string;
  token: string;
  shareUrl: string;
  ownerEmail: string;
  form: FirestoreFormMap;
  createdAt: string;
  updatedAt: string;
  driveFileId?: string;
  driveFolderId?: string;
  driveFileUrl?: string;
  driveFileName?: string;
  syncedAt?: string;
}

function clampString(value: unknown, maxLen: number): string {
  if (typeof value !== "string") {
    return "";
  }
  return value.length <= maxLen ? value : value.slice(0, maxLen);
}

/**
 * Generates a deterministic Firestore-safe document ID (1..64 chars) from permit number and token.
 */
export function buildFirestoreNoticeId(
  token: string,
  permitNumber: string
): string {
  let hash = 2166136261;
  for (let i = 0; i < token.length; i += 1) {
    hash ^= token.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  const hexHash = (hash >>> 0).toString(16).padStart(8, "0");
  const slug = permitNumber
    .replace(/[^a-zA-Z0-9_-]/g, "")
    .slice(0, 32);
  const prefix = slug || "notice";
  return `${prefix}_${hexHash}`.slice(0, 64);
}

function mapAdminFormToFirestore(form: AdminNoticeFormData): FirestoreFormMap {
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

function normalizeTimestampString(value: unknown): string {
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
 * Persists the Google Drive project folder metadata in `/settings/googleDrive`.
 */
export async function saveDriveFolderSettings(
  config: DriveFolderConfig
): Promise<void> {
  const db = getFirebaseFirestore();
  const docRef = doc(
    db,
    FIRESTORE_COLLECTION_SETTINGS,
    FIRESTORE_DOC_GOOGLE_DRIVE
  );

  await setDoc(docRef, {
    folderId: clampString(config.folderId, 256),
    folderName: clampString(config.folderName, 128),
    folderUrl: clampString(config.folderUrl, 512),
    ownerEmail: AUTHORIZED_ADMIN_EMAIL,
    updatedAt: clampString(config.updatedAt || new Date().toISOString(), 64),
  });
}

/**
 * Loads the persisted Google Drive project folder metadata from `/settings/googleDrive`.
 */
export async function loadDriveFolderSettings(): Promise<DriveFolderConfig | null> {
  const db = getFirebaseFirestore();
  const docRef = doc(
    db,
    FIRESTORE_COLLECTION_SETTINGS,
    FIRESTORE_DOC_GOOGLE_DRIVE
  );
  const snap = await getDoc(docRef);
  if (!snap.exists()) {
    return null;
  }

  const data = snap.data();
  if (
    typeof data.folderId !== "string" ||
    typeof data.folderName !== "string" ||
    typeof data.folderUrl !== "string"
  ) {
    return null;
  }

  return {
    folderId: data.folderId,
    folderName: data.folderName,
    folderUrl: data.folderUrl,
    ownerEmail:
      typeof data.ownerEmail === "string"
        ? data.ownerEmail
        : AUTHORIZED_ADMIN_EMAIL,
    updatedAt: normalizeTimestampString(data.updatedAt),
  };
}

export interface SaveNoticeFirestoreInput {
  formData: AdminNoticeFormData;
  token: string;
  shareUrl: string;
  driveFileId?: string;
  driveFolderId?: string;
  driveFileUrl?: string;
  driveFileName?: string;
  syncedAt?: string;
}

/**
 * Saves or updates a verification notice record inside Cloud Firestore `/notices/{id}`
 * while keeping immutable fields intact across updates.
 */
export async function saveNoticeToFirestore(
  input: SaveNoticeFirestoreInput
): Promise<SyncedNoticeRecord> {
  const db = getFirebaseFirestore();
  const permitNumber = clampString(
    input.formData.permitNumber.trim() || "permit",
    64
  );
  const noticeId = buildFirestoreNoticeId(input.token, permitNumber);
  const docRef = doc(db, FIRESTORE_COLLECTION_NOTICES, noticeId);
  const existingSnap = await getDoc(docRef);
  const nowIso = new Date().toISOString();

  const existingData = existingSnap.exists() ? existingSnap.data() : null;
  const createdAt = existingData
    ? normalizeTimestampString(existingData.createdAt)
    : nowIso;

  const payload: FirestoreNoticePayload = {
    id: noticeId,
    status: input.formData.state,
    permitNumber,
    token: clampString(input.token, 8192),
    shareUrl: clampString(input.shareUrl, 8500),
    ownerEmail: AUTHORIZED_ADMIN_EMAIL,
    form: mapAdminFormToFirestore(input.formData),
    createdAt,
    updatedAt: nowIso,
  };

  const resolvedDriveFileId =
    input.driveFileId ??
    (typeof existingData?.driveFileId === "string"
      ? existingData.driveFileId
      : "");
  const resolvedDriveFolderId =
    input.driveFolderId ??
    (typeof existingData?.driveFolderId === "string"
      ? existingData.driveFolderId
      : "");
  const resolvedDriveFileUrl =
    input.driveFileUrl ??
    (typeof existingData?.driveFileUrl === "string"
      ? existingData.driveFileUrl
      : "");
  const resolvedDriveFileName =
    input.driveFileName ??
    (typeof existingData?.driveFileName === "string"
      ? existingData.driveFileName
      : "");
  const resolvedSyncedAt =
    input.syncedAt ??
    (typeof existingData?.syncedAt === "string" ? existingData.syncedAt : "");

  if (resolvedDriveFileId) {
    payload.driveFileId = clampString(resolvedDriveFileId, 256);
  }
  if (resolvedDriveFolderId) {
    payload.driveFolderId = clampString(resolvedDriveFolderId, 256);
  }
  if (resolvedDriveFileUrl) {
    payload.driveFileUrl = clampString(resolvedDriveFileUrl, 512);
  }
  if (resolvedDriveFileName) {
    payload.driveFileName = clampString(resolvedDriveFileName, 256);
  }
  if (resolvedSyncedAt) {
    payload.syncedAt = clampString(resolvedSyncedAt, 64);
  }

  await setDoc(docRef, payload);

  return {
    id: noticeId,
    status: input.formData.state,
    permitNumber,
    token: payload.token,
    shareUrl: payload.shareUrl,
    ownerEmail: AUTHORIZED_ADMIN_EMAIL,
    form: { ...input.formData },
    driveFileId: payload.driveFileId,
    driveFolderId: payload.driveFolderId,
    driveFileUrl: payload.driveFileUrl,
    driveFileName: payload.driveFileName,
    syncedAt: payload.syncedAt,
    createdAt,
    updatedAt: nowIso,
  };
}

/**
 * Fetches recent saved verification notices from Cloud Firestore for the authorized admin.
 */
export async function fetchNoticesFromFirestore(
  maxItems = 20
): Promise<SyncedNoticeRecord[]> {
  const db = getFirebaseFirestore();
  const noticesQuery = query(
    collection(db, FIRESTORE_COLLECTION_NOTICES),
    orderBy("updatedAt", "desc"),
    limit(maxItems)
  );
  const snapshot = await getDocs(noticesQuery);

  return snapshot.docs.map((docSnap) => {
    const data = docSnap.data();
    const status: VerificationResultState =
      data.status === "invalid" ? "invalid" : "valid";
    return {
      id: typeof data.id === "string" ? data.id : docSnap.id,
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
      syncedAt: typeof data.syncedAt === "string" ? data.syncedAt : undefined,
      createdAt: normalizeTimestampString(data.createdAt),
      updatedAt: normalizeTimestampString(data.updatedAt),
    };
  });
}

/**
 * Deletes a saved verification notice document from Cloud Firestore.
 */
export async function deleteNoticeFromFirestore(noticeId: string): Promise<void> {
  const db = getFirebaseFirestore();
  await deleteDoc(doc(db, FIRESTORE_COLLECTION_NOTICES, noticeId));
}
