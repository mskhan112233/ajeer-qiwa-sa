import type {
  AdminNoticeFormData,
  DriveAccountEntry,
  SyncedNoticeRecord,
} from "@/types/verification";

const DRIVE_ACCOUNTS_CACHE_KEY = "ajeer_drive_accounts_cache_v1";
const CLOUD_NOTICES_CACHE_KEY = "ajeer_cloud_notices_cache_v1";
const DRIVE_FILES_CACHE_KEY = "ajeer_drive_file_cache_v1";
const PENDING_SYNC_QUEUE_KEY = "ajeer_pending_sync_queue_v1";
const PENDING_DELETE_QUEUE_KEY = "ajeer_pending_delete_queue_v1";
const LOCAL_BACKUP_ARCHIVE_KEY = "ajeer_local_backup_archive_v1";

export interface CachedDriveBackupPayload {
  id?: string;
  permitNumber?: string;
  status?: "valid" | "invalid";
  shareUrl?: string;
  token?: string;
  driveFileId?: string;
  driveFolderId?: string;
  driveFileUrl?: string;
  driveFileName?: string;
  driveAccountEmail?: string;
  syncedAt?: string;
  createdAt?: string;
  updatedAt?: string;
  archivedAt?: string;
  deletedAt?: string;
  noticeData?: AdminNoticeFormData;
}

interface DriveFileCacheEntry {
  modifiedTime: string;
  payload: CachedDriveBackupPayload;
}

export interface PendingSyncQueueItem {
  id: string;
  formData: AdminNoticeFormData;
  token: string;
  shareUrl: string;
  needsFirestore: boolean;
  needsDrive: boolean;
  updatedAt: string;
}

export interface PendingDeleteQueueItem {
  id: string;
  token?: string;
  driveFileId?: string;
  driveAccountEmail?: string;
  needsFirestore: boolean;
  needsDrive: boolean;
  updatedAt: string;
}

function readJsonStorage<T>(key: string, fallback: T): T {
  if (typeof window === "undefined") {
    return fallback;
  }

  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) {
      return fallback;
    }
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function writeJsonStorage<T>(key: string, value: T): void {
  if (typeof window === "undefined") {
    return;
  }

  try {
    window.localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Ignore storage quota or private-mode restrictions cleanly.
  }
}

/**
 * Mirrors connected Google Drive accounts locally so Drive recovery continues seamlessly even when Firebase is unreachable.
 */
export function saveCachedDriveAccounts(
  accounts: readonly DriveAccountEntry[]
): void {
  writeJsonStorage(DRIVE_ACCOUNTS_CACHE_KEY, accounts);
}

/**
 * Loads locally cached Google Drive account entries ordered by priority.
 */
export function loadCachedDriveAccounts(): DriveAccountEntry[] {
  const parsed = readJsonStorage<unknown>(DRIVE_ACCOUNTS_CACHE_KEY, []);
  if (!Array.isArray(parsed)) {
    return [];
  }
  return parsed.filter(
    (item): item is DriveAccountEntry =>
      Boolean(item) &&
      typeof item === "object" &&
      typeof item.id === "string" &&
      typeof item.email === "string"
  );
}

/**
 * Persists a fast client-side mirror of synced notices across page transitions and temporary outages.
 */
export function saveCachedCloudNotices(
  notices: readonly SyncedNoticeRecord[]
): void {
  if (typeof window === "undefined") {
    return;
  }

  let limit = Math.min(notices.length, 250);
  while (limit >= 0) {
    try {
      window.localStorage.setItem(
        CLOUD_NOTICES_CACHE_KEY,
        JSON.stringify(notices.slice(0, limit))
      );
      return;
    } catch {
      if (limit <= 20) {
        return;
      }
      limit = Math.floor(limit / 2);
    }
  }
}

/**
 * Loads locally cached cloud notices immediately on mount.
 */
export function loadCachedCloudNotices(): SyncedNoticeRecord[] {
  const parsed = readJsonStorage<unknown>(CLOUD_NOTICES_CACHE_KEY, []);
  if (!Array.isArray(parsed)) {
    return [];
  }
  return parsed.filter(
    (item): item is SyncedNoticeRecord =>
      Boolean(item) &&
      typeof item === "object" &&
      typeof item.id === "string" &&
      typeof item.token === "string"
  );
}

/**
 * Removes a deleted notice from the cached cloud notices mirror.
 */
export function removeCachedCloudNotice(
  noticeId: string,
  token?: string
): void {
  const current = loadCachedCloudNotices();
  saveCachedCloudNotices(
    current.filter(
      (item) => item.id !== noticeId && (!token || item.token !== token)
    )
  );
}

/**
 * Reads a cached Google Drive JSON backup when `modifiedTime` has not changed.
 */
export function getCachedDriveBackup(
  fileId: string,
  modifiedTime?: string
): CachedDriveBackupPayload | null {
  if (!fileId || !modifiedTime) {
    return null;
  }

  const map = readJsonStorage<Record<string, DriveFileCacheEntry>>(
    DRIVE_FILES_CACHE_KEY,
    {}
  );
  const entry = map[fileId];
  if (!entry || entry.modifiedTime !== modifiedTime) {
    return null;
  }
  return entry.payload;
}

/**
 * Stores a downloaded Google Drive JSON backup keyed by fileId and modifiedTime.
 */
export function setCachedDriveBackup(
  fileId: string,
  modifiedTime: string,
  payload: CachedDriveBackupPayload
): void {
  if (!fileId || !modifiedTime) {
    return;
  }

  const map = readJsonStorage<Record<string, DriveFileCacheEntry>>(
    DRIVE_FILES_CACHE_KEY,
    {}
  );
  const keys = Object.keys(map);
  if (keys.length > 250) {
    delete map[keys[0]];
  }
  map[fileId] = { modifiedTime, payload };
  writeJsonStorage(DRIVE_FILES_CACHE_KEY, map);
}

/**
 * Queues a save when either Firebase or Google Drive is temporarily disconnected so it reconciles later.
 */
export function upsertPendingSyncRecord(item: PendingSyncQueueItem): void {
  const queue = loadPendingSyncQueue();
  const next = [item, ...queue.filter((entry) => entry.id !== item.id)].slice(
    0,
    100
  );
  writeJsonStorage(PENDING_SYNC_QUEUE_KEY, next);
}

/**
 * Reads queued pending cloud sync items.
 */
export function loadPendingSyncQueue(): PendingSyncQueueItem[] {
  const parsed = readJsonStorage<unknown>(PENDING_SYNC_QUEUE_KEY, []);
  if (!Array.isArray(parsed)) {
    return [];
  }
  return parsed.filter(
    (item): item is PendingSyncQueueItem =>
      Boolean(item) &&
      typeof item === "object" &&
      typeof item.id === "string" &&
      typeof item.token === "string"
  );
}

/**
 * Clears a pending sync record once reconciled cleanly across both providers.
 */
export function removePendingSyncRecord(id: string): void {
  const next = loadPendingSyncQueue().filter((item) => item.id !== id);
  writeJsonStorage(PENDING_SYNC_QUEUE_KEY, next);
}

/**
 * Records a pending remote delete so records deleted offline stay deleted when reconnecting.
 */
export function upsertPendingDeleteRecord(item: PendingDeleteQueueItem): void {
  const queue = loadPendingDeleteQueue();
  const next = [item, ...queue.filter((entry) => entry.id !== item.id)].slice(
    0,
    100
  );
  writeJsonStorage(PENDING_DELETE_QUEUE_KEY, next);
}

/**
 * Reads queued pending cloud delete operations.
 */
export function loadPendingDeleteQueue(): PendingDeleteQueueItem[] {
  const parsed = readJsonStorage<unknown>(PENDING_DELETE_QUEUE_KEY, []);
  if (!Array.isArray(parsed)) {
    return [];
  }
  return parsed.filter(
    (item): item is PendingDeleteQueueItem =>
      Boolean(item) && typeof item === "object" && typeof item.id === "string"
  );
}

/**
 * Removes a pending delete once finalized remotely.
 */
export function removePendingDeleteRecord(id: string): void {
  const next = loadPendingDeleteQueue().filter((item) => item.id !== id);
  writeJsonStorage(PENDING_DELETE_QUEUE_KEY, next);
}

/**
 * Returns true when the given notice has a pending local delete waiting to reconcile.
 */
export function isPendingDeleted(id: string, token?: string): boolean {
  return loadPendingDeleteQueue().some(
    (item) => item.id === id || (Boolean(token) && item.token === token)
  );
}

/**
 * Mirrors an archive backup entry locally so day-filtered restore also works offline.
 */
export function upsertLocalBackupArchive(entry: CachedDriveBackupPayload): void {
  if (!entry.id && !entry.token) {
    return;
  }

  const current = loadLocalBackupArchive();
  const next = [
    entry,
    ...current.filter(
      (item) =>
        (entry.id ? item.id !== entry.id : true) &&
        (entry.token ? item.token !== entry.token : true)
    ),
  ].slice(0, 250);

  if (typeof window === "undefined") {
    return;
  }
  let limit = next.length;
  while (limit >= 0) {
    try {
      window.localStorage.setItem(
        LOCAL_BACKUP_ARCHIVE_KEY,
        JSON.stringify(next.slice(0, limit))
      );
      return;
    } catch {
      if (limit <= 20) {
        return;
      }
      limit = Math.floor(limit / 2);
    }
  }
}

/**
 * Reads archived backup entries preserved in browser cache.
 */
export function loadLocalBackupArchive(): CachedDriveBackupPayload[] {
  const parsed = readJsonStorage<unknown>(LOCAL_BACKUP_ARCHIVE_KEY, []);
  if (!Array.isArray(parsed)) {
    return [];
  }
  return parsed.filter(
    (item): item is CachedDriveBackupPayload =>
      Boolean(item) && typeof item === "object"
  );
}

/**
 * Clears cloud cache mirrors on explicit admin sign-out.
 */
export function clearAllCloudCaches(): void {
  if (typeof window === "undefined") {
    return;
  }

  try {
    window.localStorage.removeItem(DRIVE_ACCOUNTS_CACHE_KEY);
    window.localStorage.removeItem(CLOUD_NOTICES_CACHE_KEY);
    window.localStorage.removeItem(DRIVE_FILES_CACHE_KEY);
    window.localStorage.removeItem(PENDING_SYNC_QUEUE_KEY);
    window.localStorage.removeItem(PENDING_DELETE_QUEUE_KEY);
    window.localStorage.removeItem(LOCAL_BACKUP_ARCHIVE_KEY);
  } catch {
    // Ignore cleanup errors.
  }
}
