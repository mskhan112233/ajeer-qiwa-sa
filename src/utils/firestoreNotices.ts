import {
  collection,
  deleteDoc,
  doc,
  type DocumentData,
  getDoc,
  getDocs,
  limit,
  orderBy,
  query,
  type QueryDocumentSnapshot,
  setDoc,
  startAfter,
  updateDoc,
  where,
} from "firebase/firestore";
import {
  AUTHORIZED_ADMIN_EMAIL,
  FIRESTORE_COLLECTION_DRIVE_ACCOUNTS,
  FIRESTORE_COLLECTION_NOTICES,
  FIRESTORE_COLLECTION_SETTINGS,
  FIRESTORE_DOC_GOOGLE_DRIVE,
  GOOGLE_DRIVE_FOLDER_NAME,
} from "@/data/firebaseConfig";
import type {
  AdminNoticeFormData,
  DriveAccountEntry,
  DriveAccountStatus,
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
  driveAccountEmail?: string;
  syncedAt?: string;
}

function clampString(value: unknown, maxLen: number): string {
  if (typeof value !== "string") {
    return "";
  }
  return value.length <= maxLen ? value : value.slice(0, maxLen);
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
 * Builds a deterministic Firestore-safe account ID from an email address.
 */
export function buildDriveAccountId(email: string): string {
  return email
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]/g, "_")
    .slice(0, 128);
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
 * Persists the active Google Drive folder metadata in `/settings/googleDrive`.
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
 * Loads the persisted active Google Drive folder metadata from `/settings/googleDrive`.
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

/**
 * Saves or updates a connected Google Drive account entry in `/driveAccounts/{id}`
 * while preserving immutable `id`, `email`, `ownerEmail`, and `createdAt`.
 */
export async function saveDriveAccountToFirestore(
  account: Omit<DriveAccountEntry, "createdAt" | "updatedAt"> & {
    createdAt?: string;
    updatedAt?: string;
  }
): Promise<DriveAccountEntry> {
  const db = getFirebaseFirestore();
  const accountId = clampString(account.id, 128);
  const docRef = doc(db, FIRESTORE_COLLECTION_DRIVE_ACCOUNTS, accountId);
  const existingSnap = await getDoc(docRef);
  const nowIso = new Date().toISOString();
  const existing = existingSnap.exists() ? existingSnap.data() : null;

  const createdAt = existing
    ? normalizeTimestampString(existing.createdAt)
    : account.createdAt || nowIso;
  const normalizedEmail = existing && typeof existing.email === "string"
    ? existing.email
    : clampString(account.email.trim().toLowerCase(), 254);

  const payload: DriveAccountEntry = {
    id: accountId,
    email: normalizedEmail,
    priority: Math.max(0, Math.min(1000, Math.round(account.priority))),
    folderId: clampString(account.folderId, 256),
    folderName: clampString(
      account.folderName || GOOGLE_DRIVE_FOLDER_NAME,
      128
    ),
    folderUrl: clampString(account.folderUrl, 512),
    storageLimitBytes: Math.max(0, Math.round(account.storageLimitBytes)),
    storageUsageBytes: Math.max(0, Math.round(account.storageUsageBytes)),
    status: account.status,
    isPrimary: Boolean(account.isPrimary),
    ownerEmail: AUTHORIZED_ADMIN_EMAIL,
    createdAt,
    updatedAt: nowIso,
  };

  await setDoc(docRef, payload);
  return payload;
}

/**
 * Lists all configured Google Drive accounts ordered by priority ascending.
 */
export async function fetchDriveAccountsFromFirestore(): Promise<
  DriveAccountEntry[]
> {
  const db = getFirebaseFirestore();
  const accountsQuery = query(
    collection(db, FIRESTORE_COLLECTION_DRIVE_ACCOUNTS),
    orderBy("priority", "asc"),
    limit(50)
  );
  const snapshot = await getDocs(accountsQuery);

  return snapshot.docs.map((docSnap) => {
    const data = docSnap.data();
    const rawStatus = data.status;
    const status: DriveAccountStatus =
      rawStatus === "full" ||
      rawStatus === "needs_reauth" ||
      rawStatus === "disabled"
        ? rawStatus
        : "active";

    return {
      id: typeof data.id === "string" ? data.id : docSnap.id,
      email: typeof data.email === "string" ? data.email : "",
      priority: typeof data.priority === "number" ? data.priority : 0,
      folderId: typeof data.folderId === "string" ? data.folderId : "",
      folderName:
        typeof data.folderName === "string"
          ? data.folderName
          : GOOGLE_DRIVE_FOLDER_NAME,
      folderUrl: typeof data.folderUrl === "string" ? data.folderUrl : "",
      storageLimitBytes:
        typeof data.storageLimitBytes === "number" ? data.storageLimitBytes : 0,
      storageUsageBytes:
        typeof data.storageUsageBytes === "number" ? data.storageUsageBytes : 0,
      status,
      isPrimary: Boolean(data.isPrimary),
      ownerEmail: AUTHORIZED_ADMIN_EMAIL,
      createdAt: normalizeTimestampString(data.createdAt),
      updatedAt: normalizeTimestampString(data.updatedAt),
    };
  });
}

/**
 * Deletes a Google Drive account entry from `/driveAccounts/{accountId}`.
 */
export async function deleteDriveAccountFromFirestore(
  accountId: string
): Promise<void> {
  const db = getFirebaseFirestore();
  await deleteDoc(doc(db, FIRESTORE_COLLECTION_DRIVE_ACCOUNTS, accountId));
}

export interface SaveNoticeFirestoreInput {
  existingNoticeId?: string;
  knownCreatedAt?: string;
  formData: AdminNoticeFormData;
  token: string;
  shareUrl: string;
  driveFileId?: string;
  driveFolderId?: string;
  driveFileUrl?: string;
  driveFileName?: string;
  driveAccountEmail?: string;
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
  const noticeId = clampString(
    input.existingNoticeId?.trim() ||
      buildFirestoreNoticeId(input.token, permitNumber),
    64
  );
  const docRef = doc(db, FIRESTORE_COLLECTION_NOTICES, noticeId);
  const nowIso = new Date().toISOString();

  let existingData: DocumentData | null = null;
  if (!input.knownCreatedAt) {
    const existingSnap = await getDoc(docRef);
    existingData = existingSnap.exists() ? existingSnap.data() : null;
  }

  const createdAt = existingData
    ? normalizeTimestampString(existingData.createdAt)
    : input.knownCreatedAt || nowIso;
  const createdAtForWrite: unknown =
    existingData?.createdAt ?? input.knownCreatedAt ?? nowIso;

  const payload: Omit<FirestoreNoticePayload, "createdAt"> & {
    createdAt: unknown;
  } = {
    id: noticeId,
    status: input.formData.state,
    permitNumber,
    token: clampString(input.token, 8192),
    shareUrl: clampString(input.shareUrl, 8500),
    ownerEmail: AUTHORIZED_ADMIN_EMAIL,
    form: mapAdminFormToFirestore(input.formData),
    createdAt: createdAtForWrite,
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
  const resolvedDriveAccountEmail =
    input.driveAccountEmail ??
    (typeof existingData?.driveAccountEmail === "string"
      ? existingData.driveAccountEmail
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
  if (resolvedDriveAccountEmail) {
    payload.driveAccountEmail = clampString(resolvedDriveAccountEmail, 254);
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
    driveAccountEmail: payload.driveAccountEmail,
    syncedAt: payload.syncedAt,
    createdAt,
    updatedAt: nowIso,
  };
}

/**
 * Updates only Drive metadata on an existing notice document in one write (zero extra read).
 */
export async function patchNoticeDriveMetadataInFirestore(
  noticeId: string,
  meta: {
    driveFileId?: string;
    driveFolderId?: string;
    driveFileUrl?: string;
    driveFileName?: string;
    driveAccountEmail?: string;
    syncedAt?: string;
  }
): Promise<void> {
  if (!noticeId) {
    return;
  }
  const patch: Record<string, string> = {
    updatedAt: new Date().toISOString(),
  };
  if (meta.driveFileId) {
    patch.driveFileId = clampString(meta.driveFileId, 256);
  }
  if (meta.driveFolderId) {
    patch.driveFolderId = clampString(meta.driveFolderId, 256);
  }
  if (meta.driveFileUrl) {
    patch.driveFileUrl = clampString(meta.driveFileUrl, 512);
  }
  if (meta.driveFileName) {
    patch.driveFileName = clampString(meta.driveFileName, 256);
  }
  if (meta.driveAccountEmail) {
    patch.driveAccountEmail = clampString(meta.driveAccountEmail, 254);
  }
  if (meta.syncedAt) {
    patch.syncedAt = clampString(meta.syncedAt, 64);
  }

  const db = getFirebaseFirestore();
  await updateDoc(doc(db, FIRESTORE_COLLECTION_NOTICES, noticeId), patch);
}

function mapFirestoreDocToSyncedNotice(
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

export interface FirestoreNoticesPageResult {
  records: SyncedNoticeRecord[];
  cursor: QueryDocumentSnapshot<DocumentData> | null;
  hasMore: boolean;
}

/**
 * Fetches a single cursor-paginated batch of saved notices from Cloud Firestore.
 */
export async function fetchNoticesPageFromFirestore(
  pageSize = 15,
  afterCursor?: QueryDocumentSnapshot<DocumentData> | null
): Promise<FirestoreNoticesPageResult> {
  const db = getFirebaseFirestore();
  const baseCollection = collection(db, FIRESTORE_COLLECTION_NOTICES);
  const noticesQuery = afterCursor
    ? query(
        baseCollection,
        orderBy("updatedAt", "desc"),
        startAfter(afterCursor),
        limit(pageSize)
      )
    : query(baseCollection, orderBy("updatedAt", "desc"), limit(pageSize));
  const snapshot = await getDocs(noticesQuery);

  return {
    records: snapshot.docs.map((docSnap) =>
      mapFirestoreDocToSyncedNotice(docSnap.id, docSnap.data())
    ),
    cursor: snapshot.docs[snapshot.docs.length - 1] ?? null,
    hasMore: snapshot.docs.length === pageSize,
  };
}

/**
 * Fetches recent saved verification notices from Cloud Firestore for the authorized admin.
 */
export async function fetchNoticesFromFirestore(
  maxItems = 50
): Promise<SyncedNoticeRecord[]> {
  const page = await fetchNoticesPageFromFirestore(maxItems);
  return page.records;
}

/**
 * Fetches a single notice document directly by its document ID for public/visitor verification links.
 */
export async function fetchSingleNoticeByIdFromFirestore(
  noticeId: string
): Promise<SyncedNoticeRecord | null> {
  if (!noticeId || noticeId.length < 16) {
    return null;
  }

  const db = getFirebaseFirestore();
  const snap = await getDoc(doc(db, FIRESTORE_COLLECTION_NOTICES, noticeId));
  if (!snap.exists()) {
    return null;
  }

  return mapFirestoreDocToSyncedNotice(snap.id, snap.data());
}

/**
 * Fallback lookup querying Firestore by exact notice `token` when ID differs from seed hash.
 */
export async function fetchSingleNoticeByTokenFromFirestore(
  token: string
): Promise<SyncedNoticeRecord | null> {
  const cleanToken = token.trim();
  if (!cleanToken || cleanToken.length < 16) {
    return null;
  }

  const db = getFirebaseFirestore();
  const q = query(
    collection(db, FIRESTORE_COLLECTION_NOTICES),
    where("token", "==", cleanToken),
    limit(1)
  );
  const snapshot = await getDocs(q);
  const firstDoc = snapshot.docs[0];
  if (!firstDoc) {
    return null;
  }
  return mapFirestoreDocToSyncedNotice(firstDoc.id, firstDoc.data());
}

/**
 * Deletes a saved verification notice document from Cloud Firestore.
 */
export async function deleteNoticeFromFirestore(noticeId: string): Promise<void> {
  const db = getFirebaseFirestore();
  await deleteDoc(doc(db, FIRESTORE_COLLECTION_NOTICES, noticeId));
}
