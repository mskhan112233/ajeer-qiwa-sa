import type {
  AdminNoticeFormData,
  DriveAccountEntry,
  SyncedNoticeRecord,
} from "@/types/verification";

const LEGACY_LOCAL_STORAGE_KEYS = [
  "ajeer_drive_accounts_cache_v1",
  "ajeer_cloud_notices_cache_v1",
  "ajeer_drive_file_cache_v1",
  "ajeer_pending_sync_queue_v1",
  "ajeer_pending_delete_queue_v1",
  "ajeer_local_backup_archive_v1",
  "ajeer_admin_recent_notices_v1",
  "ajeer_drive_oauth_sessions_v2",
] as const;

const LEGACY_SESSION_STORAGE_KEYS = ["ajeer_pending_edit_target_v1"] as const;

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

let memoryDriveAccounts: DriveAccountEntry[] = [];
let memoryCloudNotices: SyncedNoticeRecord[] = [];
const memoryDriveFiles = new Map<string, DriveFileCacheEntry>();
let memoryPendingSyncQueue: PendingSyncQueueItem[] = [];
let memoryPendingDeleteQueue: PendingDeleteQueueItem[] = [];
let memoryLocalBackupArchive: CachedDriveBackupPayload[] = [];
let hasPurgedLegacyStorage = false;

/**
 * Removes any legacy `ajeer_*` browser storage keys left from earlier versions
 * so zero application data remains in `localStorage` or `sessionStorage`.
 */
export function purgeLegacyBrowserStorageOnce(): void {
  if (typeof window === "undefined" || hasPurgedLegacyStorage) {
    return;
  }
  hasPurgedLegacyStorage = true;

  try {
    for (const key of LEGACY_LOCAL_STORAGE_KEYS) {
      window.localStorage.removeItem(key);
    }
    for (const key of LEGACY_SESSION_STORAGE_KEYS) {
      window.sessionStorage.removeItem(key);
    }
  } catch {
    // Ignore storage access restrictions cleanly.
  }
}

/**
 * Stores Drive accounts in session memory only (zero localStorage persistence).
 */
export function saveCachedDriveAccounts(
  accounts: readonly DriveAccountEntry[]
): void {
  memoryDriveAccounts = [...accounts];
}

/**
 * Loads Drive accounts from in-memory runtime state.
 */
export function loadCachedDriveAccounts(): DriveAccountEntry[] {
  return [...memoryDriveAccounts];
}

/**
 * Updates in-memory synced notices list for the current tab session only.
 */
export function saveCachedCloudNotices(
  notices: readonly SyncedNoticeRecord[]
): void {
  memoryCloudNotices = notices.slice(0, 500);
}

/**
 * Reads in-memory synced notices list.
 */
export function loadCachedCloudNotices(): SyncedNoticeRecord[] {
  return [...memoryCloudNotices];
}

/**
 * Removes a deleted notice from the in-memory notices list.
 */
export function removeCachedCloudNotice(
  noticeId: string,
  token?: string
): void {
  memoryCloudNotices = memoryCloudNotices.filter(
    (item) => item.id !== noticeId && (!token || item.token !== token)
  );
}

/**
 * Reads an in-memory Drive JSON backup entry when `modifiedTime` matches within the active tab.
 */
export function getCachedDriveBackup(
  fileId: string,
  modifiedTime?: string
): CachedDriveBackupPayload | null {
  if (!fileId || !modifiedTime) {
    return null;
  }

  const entry = memoryDriveFiles.get(fileId);
  if (!entry || entry.modifiedTime !== modifiedTime) {
    return null;
  }
  return entry.payload;
}

/**
 * Stores a downloaded Drive JSON backup in memory for the current tab session.
 */
export function setCachedDriveBackup(
  fileId: string,
  modifiedTime: string,
  payload: CachedDriveBackupPayload
): void {
  if (!fileId || !modifiedTime) {
    return;
  }

  if (memoryDriveFiles.size > 250) {
    const oldestKey = memoryDriveFiles.keys().next().value;
    if (oldestKey) {
      memoryDriveFiles.delete(oldestKey);
    }
  }
  memoryDriveFiles.set(fileId, { modifiedTime, payload });
}

/**
 * Tracks a pending sync item in memory for the active session.
 */
export function upsertPendingSyncRecord(item: PendingSyncQueueItem): void {
  memoryPendingSyncQueue = [
    item,
    ...memoryPendingSyncQueue.filter((entry) => entry.id !== item.id),
  ].slice(0, 100);
}

/**
 * Reads in-memory pending sync items.
 */
export function loadPendingSyncQueue(): PendingSyncQueueItem[] {
  return [...memoryPendingSyncQueue];
}

/**
 * Removes an in-memory pending sync record once reconciled cleanly.
 */
export function removePendingSyncRecord(id: string): void {
  memoryPendingSyncQueue = memoryPendingSyncQueue.filter(
    (item) => item.id !== id
  );
}

/**
 * Tracks a pending remote delete in memory during an active session.
 */
export function upsertPendingDeleteRecord(item: PendingDeleteQueueItem): void {
  memoryPendingDeleteQueue = [
    item,
    ...memoryPendingDeleteQueue.filter((entry) => entry.id !== item.id),
  ].slice(0, 100);
}

/**
 * Reads in-memory pending delete records.
 */
export function loadPendingDeleteQueue(): PendingDeleteQueueItem[] {
  return [...memoryPendingDeleteQueue];
}

/**
 * Removes a pending delete once finalized remotely.
 */
export function removePendingDeleteRecord(id: string): void {
  memoryPendingDeleteQueue = memoryPendingDeleteQueue.filter(
    (item) => item.id !== id
  );
}

/**
 * Returns true when a notice is pending deletion within the active session.
 */
export function isPendingDeleted(id: string, token?: string): boolean {
  return memoryPendingDeleteQueue.some(
    (item) => item.id === id || (Boolean(token) && item.token === token)
  );
}

/**
 * Mirrors an archive backup entry in session memory only.
 */
export function upsertLocalBackupArchive(entry: CachedDriveBackupPayload): void {
  if (!entry.id && !entry.token) {
    return;
  }

  memoryLocalBackupArchive = [
    entry,
    ...memoryLocalBackupArchive.filter(
      (item) =>
        (entry.id ? item.id !== entry.id : true) &&
        (entry.token ? item.token !== entry.token : true)
    ),
  ].slice(0, 250);
}

/**
 * Reads in-memory archived backup entries for the current session.
 */
export function loadLocalBackupArchive(): CachedDriveBackupPayload[] {
  return [...memoryLocalBackupArchive];
}

/**
 * Clears in-memory caches and purges any legacy browser storage keys.
 */
export function clearAllCloudCaches(): void {
  memoryDriveAccounts = [];
  memoryCloudNotices = [];
  memoryDriveFiles.clear();
  memoryPendingSyncQueue = [];
  memoryPendingDeleteQueue = [];
  memoryLocalBackupArchive = [];
  hasPurgedLegacyStorage = false;
  purgeLegacyBrowserStorageOnce();
}
