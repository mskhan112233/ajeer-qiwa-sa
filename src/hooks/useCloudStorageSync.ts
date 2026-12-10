"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { onAuthStateChanged, type User } from "firebase/auth";
import {
  AUTHORIZED_ADMIN_EMAIL,
  GOOGLE_DRIVE_API_ENABLE_URL,
  GOOGLE_DRIVE_FOLDER_NAME,
  GOOGLE_OAUTH_AUDIENCE_URL,
} from "@/data/firebaseConfig";
import type {
  AdminNoticeFormData,
  CloudSyncStatus,
  DriveAccountEntry,
  DriveFolderConfig,
  NoticeEditTarget,
  SyncedNoticeRecord,
} from "@/types/verification";
import {
  type CachedDriveBackupPayload,
  clearAllCloudCaches,
  getCachedDriveBackup,
  isPendingDeleted,
  loadCachedCloudNotices,
  loadCachedDriveAccounts,
  loadLocalBackupArchive,
  loadPendingDeleteQueue,
  loadPendingSyncQueue,
  purgeLegacyBrowserStorageOnce,
  removeCachedCloudNotice,
  removePendingDeleteRecord,
  removePendingSyncRecord,
  saveCachedCloudNotices,
  saveCachedDriveAccounts,
  setCachedDriveBackup,
  upsertLocalBackupArchive,
  upsertPendingDeleteRecord,
  upsertPendingSyncRecord,
} from "@/utils/cloudCache";
import {
  clearDriveTokenSession,
  connectBackupDriveAccountPopup,
  getFirebaseAuth,
  isAuthorizedAdminEmail,
  listActiveDriveSessionEntries,
  loadDriveTokenSession,
  signInAuthorizedAdminWithDrive,
  signOutAdmin,
} from "@/utils/firebase";
import {
  buildDriveAccountId,
  buildFirestoreNoticeId,
  deleteDriveAccountFromFirestore,
  deleteNoticeFromFirestore,
  fetchDriveAccountsFromFirestore,
  fetchNoticesFromFirestore,
  fetchNoticesPageFromFirestore,
  loadDriveFolderSettings,
  patchNoticeDriveMetadataInFirestore,
  saveDriveAccountToFirestore,
  saveDriveFolderSettings,
  saveNoticeToFirestore,
} from "@/utils/firestoreNotices";
import {
  archiveNoticeInDriveBackup,
  deleteNoticeInGoogleDrive,
  downloadDriveNoticeBackup,
  type DriveBackupSummary,
  DriveApiError,
  ensureDriveBackupFolder,
  ensureDriveProjectFolder,
  fetchDriveStorageQuota,
  isDriveQuotaExhausted,
  listDriveNoticeBackupsPage,
  upsertNoticeInGoogleDrive,
} from "@/utils/googleDriveSync";
import {
  deleteNoticeViaAppsScript,
  getAppsScriptDriveStatus,
  hasAppsScriptDriveBridge,
  listDrivePageViaAppsScript,
  listTursoPageViaAppsScript,
  restoreBackupDaysViaAppsScript,
  saveNoticeToTursoViaAppsScript,
  saveNoticeViaAppsScript,
  syncBatchToTursoViaAppsScript,
} from "@/utils/appsScriptDriveSync";
import {
  deleteNoticeFromCloudflareD1,
  hasCloudflareD1Sync,
  listCloudflareD1Page,
  syncBatchToCloudflareD1,
  syncNoticeToCloudflareD1,
} from "@/utils/cloudflareD1Sync";
import { extractCompactPermitSeed } from "@/utils/noticeToken";

const CLOUD_LOAD_PAGE_SIZE = 25;
const DRIVE_DOWNLOAD_BATCH_SIZE = 6;

export type CloudSyncAutoLoadMode = "editor" | "saved" | "connect";

function toFriendlyErrorStatus(error: unknown): CloudSyncStatus {
  if (error instanceof DriveApiError) {
    return {
      phase: "error",
      message: error.message,
      actionUrl: error.enableApiUrl,
      actionLabel:
        error.reason === "accessNotConfigured"
          ? "تفعيل Google Drive API"
          : undefined,
    };
  }

  if (error && typeof error === "object" && "code" in error) {
    const code = String((error as { code?: unknown }).code ?? "");
    if (code === "auth/popup-closed-by-user") {
      return {
        phase: "warning",
        message: "تم إغلاق نافذة تسجيل الدخول قبل إكمال الربط.",
      };
    }
    if (code === "auth/popup-blocked") {
      return {
        phase: "error",
        message:
          "المتصفح منع نافذة تسجيل الدخول المنبثقة. يرجى السماح بالنوافذ المنبثقة والمحاولة مرة أخرى.",
      };
    }
    if (code === "auth/unauthorized-domain") {
      return {
        phase: "error",
        message:
          "هذا النطاق غير مضاف في Authorized domains داخل Firebase Authentication.",
      };
    }
  }

  const rawMessage =
    error instanceof Error && error.message
      ? error.message
      : "حدث خطأ غير متوقع أثناء المزامنة السحابية.";

  const needsTestUserHelp =
    rawMessage.toLowerCase().includes("access_denied") ||
    rawMessage.toLowerCase().includes("testing");

  return {
    phase: "error",
    message: rawMessage,
    actionUrl: needsTestUserHelp ? GOOGLE_OAUTH_AUDIENCE_URL : undefined,
    actionLabel: needsTestUserHelp
      ? "إضافة البريد إلى Test Users"
      : undefined,
  };
}

function estimatePayloadBytes(
  formData: AdminNoticeFormData,
  token: string
): number {
  try {
    return new Blob([JSON.stringify(formData), token]).size + 512;
  } catch {
    return JSON.stringify(formData).length * 2 + token.length + 512;
  }
}

function mergeTwoNoticeRecords(
  existing: SyncedNoticeRecord,
  incoming: SyncedNoticeRecord
): SyncedNoticeRecord {
  const useIncomingCore = incoming.updatedAt >= existing.updatedAt;
  const primary = useIncomingCore ? incoming : existing;
  const secondary = useIncomingCore ? existing : incoming;

  const sources = new Set(
    [existing.storageSource, incoming.storageSource].filter(Boolean)
  );
  const resolvedSource: SyncedNoticeRecord["storageSource"] =
    sources.has("both") || (sources.has("firebase") && sources.has("drive"))
      ? "both"
      : sources.has("firebase")
        ? "firebase"
        : sources.has("drive")
          ? "drive"
          : primary.storageSource ?? secondary.storageSource;

  return {
    ...primary,
    driveFileId: primary.driveFileId || secondary.driveFileId,
    driveFolderId: primary.driveFolderId || secondary.driveFolderId,
    driveFileUrl: primary.driveFileUrl || secondary.driveFileUrl,
    driveFileName: primary.driveFileName || secondary.driveFileName,
    driveAccountEmail: primary.driveAccountEmail || secondary.driveAccountEmail,
    syncedAt: primary.syncedAt || secondary.syncedAt,
    storageSource: resolvedSource,
  };
}

function mergeNoticeLists(
  baseList: readonly SyncedNoticeRecord[],
  incomingList: readonly SyncedNoticeRecord[]
): SyncedNoticeRecord[] {
  const byId = new Map<string, SyncedNoticeRecord>();

  const upsert = (record: SyncedNoticeRecord) => {
    const matchedKey = Array.from(byId.entries()).find(
      ([id, existing]) =>
        id === record.id || (record.token && existing.token === record.token)
    )?.[0];

    if (!matchedKey) {
      byId.set(record.id, record);
      return;
    }

    const merged = mergeTwoNoticeRecords(byId.get(matchedKey)!, record);
    if (matchedKey !== merged.id) {
      byId.delete(matchedKey);
    }
    byId.set(merged.id, merged);
  };

  for (const item of baseList) {
    upsert(item);
  }
  for (const item of incomingList) {
    upsert(item);
  }

  return Array.from(byId.values()).sort((a, b) =>
    b.updatedAt.localeCompare(a.updatedAt)
  );
}

function mapDriveBackupToNoticeRecord(params: {
  backup: CachedDriveBackupPayload | null;
  fileId: string;
  fileName: string;
  fileUrl: string;
  folderId: string;
  fallbackEmail: string;
  storageSource: "both" | "drive" | "firebase";
}): SyncedNoticeRecord | null {
  const { backup, fileId, fileName, fileUrl, folderId, fallbackEmail } = params;
  if (!backup?.token || !backup.noticeData) {
    return null;
  }

  const permitNumber =
    backup.permitNumber || backup.noticeData.permitNumber.trim() || "permit";
  const noticeId =
    backup.id || buildFirestoreNoticeId(backup.token, permitNumber);
  const syncedAt = backup.syncedAt || new Date().toISOString();

  return {
    id: noticeId,
    status:
      backup.status ??
      (backup.noticeData.state === "invalid" ? "invalid" : "valid"),
    permitNumber,
    token: backup.token,
    shareUrl: backup.shareUrl || `/notice-verification/${backup.token}`,
    ownerEmail: AUTHORIZED_ADMIN_EMAIL,
    form: { ...backup.noticeData },
    driveFileId: fileId,
    driveFolderId: backup.driveFolderId || folderId,
    driveFileUrl: fileUrl,
    driveFileName: fileName,
    driveAccountEmail: backup.driveAccountEmail || fallbackEmail,
    syncedAt,
    storageSource: params.storageSource,
    createdAt: backup.createdAt || syncedAt,
    updatedAt: backup.updatedAt || syncedAt,
  };
}

function buildCandidateDriveAccounts(
  knownAccounts: readonly DriveAccountEntry[]
): DriveAccountEntry[] {
  const mergedMap = new Map<string, DriveAccountEntry>();
  const seed = [...knownAccounts, ...loadCachedDriveAccounts()];

  for (const acc of seed) {
    mergedMap.set(acc.email.toLowerCase(), acc);
  }

  const nowIso = new Date().toISOString();
  for (const session of listActiveDriveSessionEntries()) {
    const emailLower = session.email.toLowerCase();
    if (!mergedMap.has(emailLower)) {
      mergedMap.set(emailLower, {
        id: buildDriveAccountId(emailLower),
        email: emailLower,
        priority: mergedMap.size,
        folderId: "",
        folderName: GOOGLE_DRIVE_FOLDER_NAME,
        folderUrl: "",
        storageLimitBytes: 0,
        storageUsageBytes: 0,
        status: "active",
        isPrimary: isAuthorizedAdminEmail(emailLower),
        ownerEmail: AUTHORIZED_ADMIN_EMAIL,
        createdAt: nowIso,
        updatedAt: nowIso,
      });
    }
  }

  return Array.from(mergedMap.values()).sort(
    (a, b) => a.priority - b.priority
  );
}

interface DriveFailoverResult {
  driveUpload: {
    fileId: string;
    fileName: string;
    fileUrl: string;
    folderId: string;
    syncedAt: string;
  } | null;
  uploadedAccountEmail: string;
  updatedAccounts: DriveAccountEntry[];
  failoverFromEmails: string[];
  skippedReauthEmails: string[];
  lastDriveError: unknown;
  activeFolder: DriveFolderConfig | null;
  tursoSaved: boolean;
}

/**
 * Uploads notice JSON to Google Drive with quota checks, cached folder fast-path,
 * and automatic failover across prioritized Gmail accounts.
 */
async function uploadNoticeWithDriveFailover(params: {
  accounts: readonly DriveAccountEntry[];
  noticeId: string;
  formData: AdminNoticeFormData;
  token: string;
  shareUrl: string;
  preferredAccountEmail: string;
  targetDriveFileId?: string;
  targetDriveAccount?: string;
  canWriteFirestore: boolean;
  onTokenInvalidated: () => void;
}): Promise<DriveFailoverResult> {
  const {
    accounts,
    noticeId,
    formData,
    token,
    shareUrl,
    preferredAccountEmail,
    targetDriveFileId,
    targetDriveAccount,
    canWriteFirestore,
    onTokenInvalidated,
  } = params;

  const estimatedBytes = estimatePayloadBytes(formData, token);
  const eligibleAccounts = [...accounts]
    .filter((acc) => acc.status !== "disabled" && acc.status !== "full")
    .sort((a, b) => {
      if (preferredAccountEmail) {
        if (a.email.toLowerCase() === preferredAccountEmail) return -1;
        if (b.email.toLowerCase() === preferredAccountEmail) return 1;
      }
      return a.priority - b.priority;
    });

  const updatedAccountsMap = new Map<string, DriveAccountEntry>(
    accounts.map((acc) => [acc.id, acc])
  );
  const failoverFromEmails: string[] = [];
  const skippedReauthEmails: string[] = [];
  let driveUpload: DriveFailoverResult["driveUpload"] = null;
  let uploadedAccountEmail = "";
  let lastDriveError: unknown = null;
  let activeFolder: DriveFolderConfig | null = null;

  for (const candidate of eligibleAccounts) {
    const accToken = loadDriveTokenSession(candidate.email);
    if (!accToken) {
      skippedReauthEmails.push(candidate.email);
      continue;
    }

    try {
      const [quota, initialFolder] = await Promise.all([
        fetchDriveStorageQuota(accToken),
        candidate.folderId
          ? Promise.resolve({
              folderId: candidate.folderId,
              folderName: candidate.folderName || GOOGLE_DRIVE_FOLDER_NAME,
              folderUrl: candidate.folderUrl || "",
            })
          : ensureDriveProjectFolder(accToken, undefined, candidate.email),
      ]);

      if (isDriveQuotaExhausted(quota, estimatedBytes)) {
        const localMarkedFull: DriveAccountEntry = {
          ...candidate,
          folderId: initialFolder.folderId,
          folderName: initialFolder.folderName,
          folderUrl: initialFolder.folderUrl,
          storageLimitBytes: quota.limitBytes,
          storageUsageBytes: quota.usageBytes,
          status: "full",
          updatedAt: new Date().toISOString(),
        };
        updatedAccountsMap.set(localMarkedFull.id, localMarkedFull);
        if (canWriteFirestore) {
          void saveDriveAccountToFirestore(localMarkedFull)
            .then((saved) => updatedAccountsMap.set(saved.id, saved))
            .catch(() => undefined);
        }
        failoverFromEmails.push(candidate.email);
        continue;
      }

      const canReuseFileId =
        targetDriveFileId &&
        (!targetDriveAccount ||
          targetDriveAccount.toLowerCase() === candidate.email.toLowerCase())
          ? targetDriveFileId
          : undefined;

      let resolvedFolder = initialFolder;
      let result: DriveFailoverResult["driveUpload"];

      try {
        result = await upsertNoticeInGoogleDrive({
          accessToken: accToken,
          folderId: resolvedFolder.folderId,
          accountEmail: candidate.email,
          formData,
          token,
          shareUrl,
          existingFileId: canReuseFileId,
          noticeId,
        });
      } catch (uploadErr) {
        if (
          uploadErr instanceof DriveApiError &&
          uploadErr.status === 404 &&
          candidate.folderId
        ) {
          resolvedFolder = await ensureDriveProjectFolder(
            accToken,
            undefined,
            candidate.email
          );
          result = await upsertNoticeInGoogleDrive({
            accessToken: accToken,
            folderId: resolvedFolder.folderId,
            accountEmail: candidate.email,
            formData,
            token,
            shareUrl,
            existingFileId: undefined,
            noticeId,
          });
        } else {
          throw uploadErr;
        }
      }

      const nowIso = new Date().toISOString();
      const updatedEntry: DriveAccountEntry = {
        ...candidate,
        folderId: resolvedFolder.folderId,
        folderName: resolvedFolder.folderName || GOOGLE_DRIVE_FOLDER_NAME,
        folderUrl: resolvedFolder.folderUrl,
        storageLimitBytes: quota.limitBytes,
        storageUsageBytes: quota.usageBytes + estimatedBytes,
        status: "active",
        updatedAt: nowIso,
      };
      updatedAccountsMap.set(updatedEntry.id, updatedEntry);

      activeFolder = {
        folderId: resolvedFolder.folderId,
        folderName: resolvedFolder.folderName,
        folderUrl: resolvedFolder.folderUrl,
        ownerEmail: AUTHORIZED_ADMIN_EMAIL,
        updatedAt: nowIso,
      };

      if (canWriteFirestore) {
        void saveDriveAccountToFirestore(updatedEntry).catch(() => undefined);
        void saveDriveFolderSettings(activeFolder).catch(() => undefined);
      }

      driveUpload = result;
      uploadedAccountEmail = candidate.email;
      break;
    } catch (accErr) {
      lastDriveError = accErr;

      if (accErr instanceof DriveApiError) {
        if (accErr.reason === "storageQuotaExceeded") {
          const markedFull: DriveAccountEntry = {
            ...candidate,
            status: "full",
            updatedAt: new Date().toISOString(),
          };
          updatedAccountsMap.set(markedFull.id, markedFull);
          if (canWriteFirestore) {
            void saveDriveAccountToFirestore(markedFull).catch(() => undefined);
          }
          failoverFromEmails.push(candidate.email);
          continue;
        }
        if (accErr.status === 401) {
          clearDriveTokenSession(candidate.email);
          onTokenInvalidated();
          skippedReauthEmails.push(candidate.email);
          continue;
        }
      }
      break;
    }
  }

  const updatedAccounts = Array.from(updatedAccountsMap.values()).sort(
    (a, b) => a.priority - b.priority
  );

  return {
    driveUpload,
    uploadedAccountEmail,
    updatedAccounts,
    failoverFromEmails,
    skippedReauthEmails,
    lastDriveError,
    activeFolder,
    tursoSaved: false,
  };
}

function applyAppsScriptUploadToOutcome(params: {
  outcome: DriveFailoverResult;
  bridgeUpload: {
    fileId: string;
    fileName: string;
    fileUrl: string;
    folderId: string;
    folderName: string;
    folderUrl: string;
    accountEmail: string;
    syncedAt: string;
    tursoSaved?: boolean;
    storageLimitBytes: number;
    storageUsageBytes: number;
  };
  persistMetadata: boolean;
}): void {
  const { outcome, bridgeUpload, persistMetadata } = params;
  const bridgeFolder: DriveFolderConfig = {
    folderId: bridgeUpload.folderId,
    folderName: bridgeUpload.folderName,
    folderUrl: bridgeUpload.folderUrl,
    ownerEmail: AUTHORIZED_ADMIN_EMAIL,
    updatedAt: bridgeUpload.syncedAt,
  };

  outcome.driveUpload = {
    fileId: bridgeUpload.fileId,
    fileName: bridgeUpload.fileName,
    fileUrl: bridgeUpload.fileUrl,
    folderId: bridgeUpload.folderId,
    syncedAt: bridgeUpload.syncedAt,
  };
  outcome.uploadedAccountEmail = bridgeUpload.accountEmail;
  outcome.activeFolder = bridgeFolder;
  if (bridgeUpload.tursoSaved) {
    outcome.tursoSaved = true;
  }

  const existingIdx = outcome.updatedAccounts.findIndex(
    (acc) => acc.email.toLowerCase() === bridgeUpload.accountEmail.toLowerCase()
  );
  const updatedEntry: DriveAccountEntry = {
    id: buildDriveAccountId(bridgeUpload.accountEmail),
    email: bridgeUpload.accountEmail.toLowerCase(),
    priority:
      existingIdx >= 0 ? outcome.updatedAccounts[existingIdx].priority : 0,
    folderId: bridgeUpload.folderId,
    folderName: bridgeUpload.folderName,
    folderUrl: bridgeUpload.folderUrl,
    storageLimitBytes: bridgeUpload.storageLimitBytes,
    storageUsageBytes: bridgeUpload.storageUsageBytes,
    status: "active",
    isPrimary: true,
    ownerEmail: AUTHORIZED_ADMIN_EMAIL,
    createdAt:
      existingIdx >= 0
        ? outcome.updatedAccounts[existingIdx].createdAt
        : bridgeUpload.syncedAt,
    updatedAt: bridgeUpload.syncedAt,
  };

  outcome.updatedAccounts = [
    updatedEntry,
    ...outcome.updatedAccounts.filter((acc) => acc.id !== updatedEntry.id),
  ].sort((a, b) => a.priority - b.priority);

  if (persistMetadata) {
    void saveDriveAccountToFirestore(updatedEntry).catch(() => undefined);
    void saveDriveFolderSettings(bridgeFolder).catch(() => undefined);
  }
}

/**
 * Manages primary Firebase administrator auth (`ajeerqiwaksa9102@gmail.com`),
 * multi-account Google Drive pool (`driveAccounts`), live storage quota checks,
 * automatic quota failover across Gmail accounts, and Cloud Firestore notice sync.
 */
export function useCloudStorageSync(options?: {
  autoLoadMode?: CloudSyncAutoLoadMode;
}) {
  const autoLoadMode = options?.autoLoadMode ?? "connect";
  const [adminUser, setAdminUser] = useState<User | null>(null);
  const [driveAccounts, setDriveAccounts] = useState<DriveAccountEntry[]>([]);
  const [driveFolder, setDriveFolder] = useState<DriveFolderConfig | null>(null);
  const [cloudNotices, setCloudNotices] = useState<SyncedNoticeRecord[]>([]);
  const [isAuthReady, setIsAuthReady] = useState<boolean>(false);
  const [isLoadingNotices, setIsLoadingNotices] = useState<boolean>(false);
  const [sessionTokensVersion, setSessionTokensVersion] = useState<number>(0);
  const [status, setStatus] = useState<CloudSyncStatus>({
    phase: "idle",
    message: "",
  });
  const [backupRestoreStatus, setBackupRestoreStatus] = useState<{
    isRestoring: boolean;
    phase: "idle" | "syncing" | "success" | "warning";
    message: string;
    restoredCount: number;
  }>({
    isRestoring: false,
    phase: "idle",
    message: "",
    restoredCount: 0,
  });

  const driveAccountsRef = useRef<DriveAccountEntry[]>([]);
  const quickLoadRunIdRef = useRef<number>(0);

  const updateDriveAccountsState = useCallback(
    (
      updater:
        | DriveAccountEntry[]
        | ((prev: DriveAccountEntry[]) => DriveAccountEntry[])
    ) => {
      setDriveAccounts((prev) => {
        const next = (
          typeof updater === "function" ? updater(prev) : updater
        )
          .slice()
          .sort((a, b) => a.priority - b.priority);
        driveAccountsRef.current = next;
        saveCachedDriveAccounts(next);
        return next;
      });
    },
    []
  );

  const mergeAndCacheNotices = useCallback(
    (incoming: readonly SyncedNoticeRecord[]) => {
      const cleanIncoming = incoming.filter(
        (item) => !isPendingDeleted(item.id, item.token)
      );
      if (cleanIncoming.length === 0) {
        return;
      }
      setCloudNotices((prev) => {
        const merged = mergeNoticeLists(prev, cleanIncoming);
        saveCachedCloudNotices(merged);
        return merged;
      });
    },
    []
  );

  useEffect(() => {
    purgeLegacyBrowserStorageOnce();
    let active = true;
    void Promise.resolve().then(() => {
      if (!active) {
        return;
      }
      const cachedAccounts = loadCachedDriveAccounts();
      if (cachedAccounts.length > 0) {
        driveAccountsRef.current = cachedAccounts;
        setDriveAccounts(cachedAccounts);
      }
      const cachedNotices = loadCachedCloudNotices();
      if (cachedNotices.length > 0) {
        setCloudNotices(cachedNotices);
      }
    });
    return () => {
      active = false;
    };
  }, []);

  const hasLiveSessionForEmail = useCallback(
    (email: string): boolean => {
      void sessionTokensVersion;
      if (hasAppsScriptDriveBridge() && isAuthorizedAdminEmail(email)) {
        return true;
      }
      return Boolean(loadDriveTokenSession(email));
    },
    [sessionTokensVersion]
  );

  const registerOrUpdateDriveAccount = useCallback(
    async (params: {
      email: string;
      accessToken: string;
      existingAccounts: readonly DriveAccountEntry[];
      forcePriority?: number;
      isPrimary?: boolean;
    }): Promise<DriveAccountEntry> => {
      const normalizedEmail = params.email.trim().toLowerCase();
      const accountId = buildDriveAccountId(normalizedEmail);
      const existing = params.existingAccounts.find(
        (acc) => acc.id === accountId || acc.email.toLowerCase() === normalizedEmail
      );

      const maxPriority = params.existingAccounts.reduce(
        (max, acc) => Math.max(max, acc.priority),
        -1
      );
      const assignedPriority =
        params.forcePriority ?? existing?.priority ?? maxPriority + 1;

      const [quota, folder] = await Promise.all([
        fetchDriveStorageQuota(params.accessToken),
        ensureDriveProjectFolder(
          params.accessToken,
          existing?.folderId,
          normalizedEmail
        ),
      ]);

      const nextStatus =
        existing?.status === "disabled"
          ? "disabled"
          : isDriveQuotaExhausted(quota)
            ? "full"
            : "active";

      const savedAccount = await saveDriveAccountToFirestore({
        id: accountId,
        email: normalizedEmail,
        priority: assignedPriority,
        folderId: folder.folderId,
        folderName: folder.folderName,
        folderUrl: folder.folderUrl,
        storageLimitBytes: quota.limitBytes,
        storageUsageBytes: quota.usageBytes,
        status: nextStatus,
        isPrimary:
          params.isPrimary ??
          (existing?.isPrimary ??
            isAuthorizedAdminEmail(normalizedEmail)),
        ownerEmail: AUTHORIZED_ADMIN_EMAIL,
        createdAt: existing?.createdAt,
      });

      if (savedAccount.isPrimary || params.existingAccounts.length === 0) {
        const primaryFolder: DriveFolderConfig = {
          folderId: folder.folderId,
          folderName: folder.folderName,
          folderUrl: folder.folderUrl,
          ownerEmail: AUTHORIZED_ADMIN_EMAIL,
          updatedAt: new Date().toISOString(),
        };
        setDriveFolder(primaryFolder);
        await saveDriveFolderSettings(primaryFolder);
      }

      setSessionTokensVersion((v) => v + 1);
      return savedAccount;
    },
    []
  );

  const reconcilePendingQueue = useCallback(
    async (user: User | null, accounts: readonly DriveAccountEntry[]) => {
      const pendingDeletes = loadPendingDeleteQueue();
      for (const delItem of pendingDeletes) {
        let needsFirestore = delItem.needsFirestore;
        let needsDrive = delItem.needsDrive;

        if (needsFirestore) {
          try {
            await deleteNoticeFromFirestore(delItem.id);
            needsFirestore = false;
          } catch {
            // Retry next sync cycle if Firestore is offline.
          }
          if (hasCloudflareD1Sync()) {
            void deleteNoticeFromCloudflareD1(delItem.id).catch(
              () => undefined
            );
          }
        }

        if (needsDrive && delItem.driveFileId) {
          const email = delItem.driveAccountEmail || AUTHORIZED_ADMIN_EMAIL;
          const accToken = loadDriveTokenSession(email);
          if (accToken) {
            try {
              await deleteNoticeInGoogleDrive(accToken, delItem.driveFileId);
              needsDrive = false;
            } catch {
              // Retry once Drive session is available.
            }
          } else if (hasAppsScriptDriveBridge()) {
            const deletedViaBridge = await deleteNoticeViaAppsScript(user, {
              noticeId: delItem.id,
              driveFileId: delItem.driveFileId,
            });
            if (deletedViaBridge) {
              needsDrive = false;
            }
          }
        } else {
          needsDrive = false;
        }

        if (!needsFirestore && !needsDrive) {
          removePendingDeleteRecord(delItem.id);
        } else {
          upsertPendingDeleteRecord({
            ...delItem,
            needsFirestore,
            needsDrive,
            updatedAt: new Date().toISOString(),
          });
        }
      }

      const pending = loadPendingSyncQueue();
      const candidates = buildCandidateDriveAccounts(accounts);
      for (const item of pending) {
        let needsFirestore = item.needsFirestore;
        let needsDrive = item.needsDrive;

        let driveOutcome: DriveFailoverResult | null = null;
        if (needsDrive) {
          driveOutcome = await uploadNoticeWithDriveFailover({
            accounts: candidates,
            noticeId: item.id,
            formData: item.formData,
            token: item.token,
            shareUrl: item.shareUrl,
            preferredAccountEmail: "",
            canWriteFirestore: true,
            onTokenInvalidated: () => setSessionTokensVersion((v) => v + 1),
          });
          if (!driveOutcome.driveUpload && hasAppsScriptDriveBridge()) {
            const bridgeUpload = await saveNoticeViaAppsScript(user, {
              noticeId: item.id,
              formData: item.formData,
              token: item.token,
              shareUrl: item.shareUrl,
            });
            if (bridgeUpload) {
              driveOutcome = {
                ...driveOutcome,
                driveUpload: {
                  fileId: bridgeUpload.fileId,
                  fileName: bridgeUpload.fileName,
                  fileUrl: bridgeUpload.fileUrl,
                  folderId: bridgeUpload.folderId,
                  syncedAt: bridgeUpload.syncedAt,
                },
                uploadedAccountEmail: bridgeUpload.accountEmail,
                tursoSaved: bridgeUpload.tursoSaved,
              };
            }
          }
          if (driveOutcome.driveUpload) {
            needsDrive = false;
            updateDriveAccountsState(driveOutcome.updatedAccounts);
          }
        }

        if (needsFirestore || driveOutcome?.driveUpload) {
          if (hasCloudflareD1Sync()) {
            void syncNoticeToCloudflareD1({
              id: item.id,
              permitNumber: item.formData.permitNumber.trim() || "permit",
              status: item.formData.state,
              token: item.token,
              shareUrl: item.shareUrl,
              formData: item.formData,
              updatedAt: item.updatedAt,
            }).catch(() => undefined);
          }
          try {
            const saved = await saveNoticeToFirestore({
              existingNoticeId: item.id,
              formData: item.formData,
              token: item.token,
              shareUrl: item.shareUrl,
              driveFileId: driveOutcome?.driveUpload?.fileId,
              driveFolderId: driveOutcome?.driveUpload?.folderId,
              driveFileUrl: driveOutcome?.driveUpload?.fileUrl,
              driveFileName: driveOutcome?.driveUpload?.fileName,
              driveAccountEmail: driveOutcome?.uploadedAccountEmail || undefined,
              syncedAt: driveOutcome?.driveUpload?.syncedAt,
            });
            needsFirestore = false;
            mergeAndCacheNotices([
              { ...saved, storageSource: saved.driveFileId ? "both" : "firebase" },
            ]);
          } catch {
            // Leave queued silently until Firestore becomes reachable.
          }
        }

        if (!needsFirestore && !needsDrive) {
          removePendingSyncRecord(item.id);
        } else {
          upsertPendingSyncRecord({
            ...item,
            needsFirestore,
            needsDrive,
            updatedAt: new Date().toISOString(),
          });
        }
      }

      // Also reconcile any cached records missing a Google Drive copy once an active Drive token or permanent bridge exists.
      const hasDriveSession = candidates.some((acc) =>
        Boolean(loadDriveTokenSession(acc.email))
      );
      if (hasDriveSession || hasAppsScriptDriveBridge()) {
        const unsyncedDriveNotices = loadCachedCloudNotices().filter(
          (rec) => !rec.driveFileId && !isPendingDeleted(rec.id, rec.token)
        );
        for (const rec of unsyncedDriveNotices) {
          try {
            let driveOutcome = await uploadNoticeWithDriveFailover({
              accounts: candidates,
              noticeId: rec.id,
              formData: rec.form,
              token: rec.token,
              shareUrl: rec.shareUrl || `/notice-verification/${rec.token}`,
              preferredAccountEmail: rec.driveAccountEmail || "",
              canWriteFirestore: true,
              onTokenInvalidated: () => setSessionTokensVersion((v) => v + 1),
            });
            if (!driveOutcome.driveUpload && hasAppsScriptDriveBridge()) {
              const bridgeUpload = await saveNoticeViaAppsScript(user, {
                noticeId: rec.id,
                formData: rec.form,
                token: rec.token,
                shareUrl: rec.shareUrl || `/notice-verification/${rec.token}`,
              });
              if (bridgeUpload) {
                driveOutcome = {
                  ...driveOutcome,
                  driveUpload: {
                    fileId: bridgeUpload.fileId,
                    fileName: bridgeUpload.fileName,
                    fileUrl: bridgeUpload.fileUrl,
                    folderId: bridgeUpload.folderId,
                    syncedAt: bridgeUpload.syncedAt,
                  },
                  uploadedAccountEmail: bridgeUpload.accountEmail,
                  tursoSaved: bridgeUpload.tursoSaved,
                };
              }
            }
            if (driveOutcome.driveUpload) {
              updateDriveAccountsState(driveOutcome.updatedAccounts);
              const patched: SyncedNoticeRecord = {
                ...rec,
                driveFileId: driveOutcome.driveUpload.fileId,
                driveFolderId: driveOutcome.driveUpload.folderId,
                driveFileUrl: driveOutcome.driveUpload.fileUrl,
                driveFileName: driveOutcome.driveUpload.fileName,
                driveAccountEmail: driveOutcome.uploadedAccountEmail,
                syncedAt: driveOutcome.driveUpload.syncedAt,
                storageSource: "both",
                tursoSaved: driveOutcome.tursoSaved,
              };
              mergeAndCacheNotices([patched]);
              void saveNoticeToFirestore({
                existingNoticeId: rec.id,
                formData: rec.form,
                token: rec.token,
                shareUrl: rec.shareUrl || `/notice-verification/${rec.token}`,
                driveFileId: driveOutcome.driveUpload.fileId,
                driveFolderId: driveOutcome.driveUpload.folderId,
                driveFileUrl: driveOutcome.driveUpload.fileUrl,
                driveFileName: driveOutcome.driveUpload.fileName,
                driveAccountEmail: driveOutcome.uploadedAccountEmail,
                syncedAt: driveOutcome.driveUpload.syncedAt,
              }).catch(() => undefined);
            }
          } catch {
            // Skip cleanly and retry next cycle.
          }
        }
      }
    },
    [mergeAndCacheNotices, updateDriveAccountsState]
  );

  const refreshCloudState = useCallback(
    async (user: User | null) => {
      if (autoLoadMode !== "connect") {
        return;
      }

      try {
        const [savedFolder, accounts, notices, d1Page] = await Promise.all([
          loadDriveFolderSettings().catch(() => null),
          fetchDriveAccountsFromFirestore().catch(() => []),
          fetchNoticesFromFirestore(CLOUD_LOAD_PAGE_SIZE).catch(() => []),
          listCloudflareD1Page(0, CLOUD_LOAD_PAGE_SIZE).catch(() => null),
        ]);
        const firestoreWithSource = notices.map((n) => ({
          ...n,
          storageSource: n.driveFileId
            ? ("both" as const)
            : ("firebase" as const),
        }));
        const d1Items = (d1Page?.items ?? []).filter(
          (item) => !isPendingDeleted(item.id, item.token)
        );
        mergeAndCacheNotices(
          mergeNoticeLists(d1Items, firestoreWithSource)
        );

        if (savedFolder) {
          setDriveFolder(savedFolder);
        }

        let currentAccounts = accounts;
        const primaryToken = loadDriveTokenSession(
          user?.email ?? AUTHORIZED_ADMIN_EMAIL
        );

        // Migrate seamlessly if connected before `driveAccounts` collection existed.
        if (currentAccounts.length === 0 && primaryToken) {
          const seeded = await registerOrUpdateDriveAccount({
            email: user?.email ?? AUTHORIZED_ADMIN_EMAIL,
            accessToken: primaryToken,
            existingAccounts: [],
            forcePriority: 0,
            isPrimary: true,
          });
          currentAccounts = [seeded];
        } else {
          currentAccounts = await Promise.all(
            currentAccounts.map(async (account) => {
              const cachedToken = loadDriveTokenSession(account.email);
              if (!cachedToken) {
                return account;
              }
              try {
                return await registerOrUpdateDriveAccount({
                  email: account.email,
                  accessToken: cachedToken,
                  existingAccounts: currentAccounts,
                  forcePriority: account.priority,
                  isPrimary: account.isPrimary,
                });
              } catch (accErr) {
                if (accErr instanceof DriveApiError && accErr.status === 401) {
                  clearDriveTokenSession(account.email);
                  setSessionTokensVersion((v) => v + 1);
                }
                return account;
              }
            })
          );
        }

        if (hasAppsScriptDriveBridge()) {
          const bridgeStatus = await getAppsScriptDriveStatus(user);
          if (bridgeStatus) {
            const primaryEmail = (
              user?.email ?? AUTHORIZED_ADMIN_EMAIL
            ).toLowerCase();
            const existingPrimary = currentAccounts.find(
              (acc) => acc.email.toLowerCase() === primaryEmail
            );
            const usageDelta = existingPrimary
              ? Math.abs(
                  existingPrimary.storageUsageBytes -
                    bridgeStatus.storageUsageBytes
                )
              : Number.MAX_SAFE_INTEGER;
            const accountChanged =
              !existingPrimary ||
              existingPrimary.folderId !== bridgeStatus.folderId ||
              existingPrimary.status !== "active" ||
              usageDelta > 16384;

            if (accountChanged) {
              const savedPrimary = await saveDriveAccountToFirestore({
                id: buildDriveAccountId(primaryEmail),
                email: primaryEmail,
                priority: existingPrimary?.priority ?? 0,
                folderId: bridgeStatus.folderId,
                folderName: bridgeStatus.folderName,
                folderUrl: bridgeStatus.folderUrl,
                storageLimitBytes: bridgeStatus.storageLimitBytes,
                storageUsageBytes: bridgeStatus.storageUsageBytes,
                status: "active",
                isPrimary: true,
                ownerEmail: AUTHORIZED_ADMIN_EMAIL,
                createdAt: existingPrimary?.createdAt,
              }).catch(() => existingPrimary ?? null);
              if (savedPrimary) {
                currentAccounts = [
                  savedPrimary,
                  ...currentAccounts.filter((acc) => acc.id !== savedPrimary.id),
                ].sort((a, b) => a.priority - b.priority);
              }
            }

            const bridgeFolder: DriveFolderConfig = {
              folderId: bridgeStatus.folderId,
              folderName: bridgeStatus.folderName,
              folderUrl: bridgeStatus.folderUrl,
              ownerEmail: AUTHORIZED_ADMIN_EMAIL,
              updatedAt: new Date().toISOString(),
            };
            setDriveFolder(bridgeFolder);
            if (!savedFolder || savedFolder.folderId !== bridgeStatus.folderId) {
              void saveDriveFolderSettings(bridgeFolder).catch(() => undefined);
            }
          }
        }

        updateDriveAccountsState(currentAccounts);
        void reconcilePendingQueue(user, currentAccounts);
      } catch {
        // Preserve runtime cache seamlessly if Firestore is temporarily unreachable.
      }
    },
    [
      autoLoadMode,
      mergeAndCacheNotices,
      reconcilePendingQueue,
      registerOrUpdateDriveAccount,
      updateDriveAccountsState,
    ]
  );

  useEffect(() => {
    const auth = getFirebaseAuth();
    let mounted = true;
    void auth
      .authStateReady()
      .catch(() => undefined)
      .finally(() => {
        if (mounted) {
          setIsAuthReady(true);
        }
      });

    const unsubscribe = onAuthStateChanged(auth, async (nextUser) => {
      if (
        !nextUser ||
        !nextUser.emailVerified ||
        !isAuthorizedAdminEmail(nextUser.email)
      ) {
        if (nextUser) {
          await signOutAdmin().catch(() => undefined);
        }
        setAdminUser(null);
        setIsAuthReady(true);
        await refreshCloudState(null);
        return;
      }

      setAdminUser(nextUser);
      setIsAuthReady(true);
      await refreshCloudState(nextUser);
    });

    return () => {
      mounted = false;
      unsubscribe();
    };
  }, [refreshCloudState]);

  const connectGoogleDrive = useCallback(async () => {
    setStatus({
      phase: "connecting",
      message: `جاري فتح تسجيل الدخول لحساب ${AUTHORIZED_ADMIN_EMAIL}...`,
    });

    try {
      const { user, accessToken } = await signInAuthorizedAdminWithDrive();
      setAdminUser(user);

      const [existingAccounts, notices] = await Promise.all([
        fetchDriveAccountsFromFirestore(),
        fetchNoticesFromFirestore(25),
      ]);
      mergeAndCacheNotices(notices);

      let primaryEntry: DriveAccountEntry | null = null;
      if (hasAppsScriptDriveBridge()) {
        const bridgeStatus = await getAppsScriptDriveStatus(user);
        if (bridgeStatus) {
          const emailLower = (
            user.email ?? AUTHORIZED_ADMIN_EMAIL
          ).toLowerCase();
          const existingPrimary = existingAccounts.find(
            (acc) => acc.email.toLowerCase() === emailLower
          );
          primaryEntry = await saveDriveAccountToFirestore({
            id: buildDriveAccountId(emailLower),
            email: emailLower,
            priority: existingPrimary?.priority ?? 0,
            folderId: bridgeStatus.folderId,
            folderName: bridgeStatus.folderName,
            folderUrl: bridgeStatus.folderUrl,
            storageLimitBytes: bridgeStatus.storageLimitBytes,
            storageUsageBytes: bridgeStatus.storageUsageBytes,
            status: "active",
            isPrimary: true,
            ownerEmail: AUTHORIZED_ADMIN_EMAIL,
            createdAt: existingPrimary?.createdAt,
          });
          const bridgeFolder: DriveFolderConfig = {
            folderId: bridgeStatus.folderId,
            folderName: bridgeStatus.folderName,
            folderUrl: bridgeStatus.folderUrl,
            ownerEmail: AUTHORIZED_ADMIN_EMAIL,
            updatedAt: new Date().toISOString(),
          };
          setDriveFolder(bridgeFolder);
          await saveDriveFolderSettings(bridgeFolder);
        }
      }

      if (!primaryEntry && accessToken) {
        primaryEntry = await registerOrUpdateDriveAccount({
          email: user.email ?? AUTHORIZED_ADMIN_EMAIL,
          accessToken,
          existingAccounts,
          forcePriority: 0,
          isPrimary: true,
        });
      }

      if (!primaryEntry) {
        const noticesList = await fetchNoticesFromFirestore(25).catch(() => []);
        mergeAndCacheNotices(noticesList);
        setStatus({
          phase: "success",
          message: `تم ربط ${user.email ?? AUTHORIZED_ADMIN_EMAIL} مع Cloud Firestore بنجاح.`,
        });
        return { user, accessToken, account: existingAccounts[0] };
      }

      const merged = [
        primaryEntry,
        ...existingAccounts.filter((item) => item.id !== primaryEntry.id),
      ].sort((a, b) => a.priority - b.priority);
      updateDriveAccountsState(merged);
      void reconcilePendingQueue(user, merged);

      setStatus({
        phase: "success",
        message:
          primaryEntry.status === "full"
            ? `تم ربط ${primaryEntry.email} مع Firebase، ولكن مساحة Drive ممتلئة. أضف حساب Gmail احتياطياً للمتابعة.`
            : `تم ربط ${primaryEntry.email} مع مجلد Google Drive «${primaryEntry.folderName}» و Cloud Firestore بنجاح.`,
      });

      return { user, accessToken, account: primaryEntry };
    } catch (error) {
      if (
        error instanceof DriveApiError &&
        error.reason === "accessNotConfigured"
      ) {
        const notices = await fetchNoticesFromFirestore(25).catch(() => []);
        mergeAndCacheNotices(notices);
      }
      setStatus(toFriendlyErrorStatus(error));
      return null;
    }
  }, [
    mergeAndCacheNotices,
    reconcilePendingQueue,
    registerOrUpdateDriveAccount,
    updateDriveAccountsState,
  ]);

  const addBackupDriveAccount = useCallback(
    async (emailHint?: string) => {
      const auth = getFirebaseAuth();
      await auth.authStateReady().catch(() => undefined);
      const activeUser =
        adminUser ??
        (auth.currentUser && isAuthorizedAdminEmail(auth.currentUser.email)
          ? auth.currentUser
          : null);

      setStatus({
        phase: "connecting",
        message: emailHint?.trim()
          ? `جاري ربط حساب Google Drive (${emailHint.trim()})...`
          : "جاري فتح نافذة اختيار بريد Google Drive إضافي...",
      });

      try {
        const { email, accessToken } =
          await connectBackupDriveAccountPopup(emailHint);

        const existingAccounts = await fetchDriveAccountsFromFirestore();
        const savedEntry = await registerOrUpdateDriveAccount({
          email,
          accessToken,
          existingAccounts,
        });

        const merged = [
          savedEntry,
          ...existingAccounts.filter((item) => item.id !== savedEntry.id),
        ].sort((a, b) => a.priority - b.priority);
        updateDriveAccountsState(merged);
        void reconcilePendingQueue(activeUser, merged);

        setStatus({
          phase:
            savedEntry.status === "full" ? "warning" : "success",
          message:
            savedEntry.status === "full"
              ? `تمت إضافة (${savedEntry.email})، لكن مساحة هذا الحساب ممتلئة أيضاً!`
              : `تمت إضافة وتفعيل حساب Google Drive (${savedEntry.email}) مع مجلد «${savedEntry.folderName}» بنجاح.`,
        });

        return savedEntry;
      } catch (error) {
        setStatus(toFriendlyErrorStatus(error));
        return null;
      }
    },
    [
      adminUser,
      reconcilePendingQueue,
      registerOrUpdateDriveAccount,
      updateDriveAccountsState,
    ]
  );

  const refreshAccountQuota = useCallback(
    async (account: DriveAccountEntry) => {
      const existingToken = loadDriveTokenSession(account.email);
      if (!existingToken) {
        await addBackupDriveAccount(account.email);
        return;
      }

      setStatus({
        phase: "connecting",
        message: `جاري تحديث مساحة Google Drive للحساب ${account.email}...`,
      });

      try {
        const updated = await registerOrUpdateDriveAccount({
          email: account.email,
          accessToken: existingToken,
          existingAccounts: driveAccounts,
          forcePriority: account.priority,
          isPrimary: account.isPrimary,
        });

        const nextAccountsList = driveAccounts
          .map((item) => (item.id === updated.id ? updated : item))
          .sort((a, b) => a.priority - b.priority);
        updateDriveAccountsState(nextAccountsList);
        void reconcilePendingQueue(adminUser, nextAccountsList);

        setStatus({
          phase: updated.status === "full" ? "warning" : "success",
          message:
            updated.status === "full"
              ? `مساحة (${updated.email}) ممتلئة؛ سيُستخدم الحساب التالي تلقائياً.`
              : `تم تحديث حالة المساحة للحساب (${updated.email}) بنجاح.`,
        });
      } catch (error) {
        if (error instanceof DriveApiError && error.status === 401) {
          clearDriveTokenSession(account.email);
          setSessionTokensVersion((v) => v + 1);
          await addBackupDriveAccount(account.email);
          return;
        }
        setStatus(toFriendlyErrorStatus(error));
      }
    },
    [
      addBackupDriveAccount,
      adminUser,
      driveAccounts,
      reconcilePendingQueue,
      registerOrUpdateDriveAccount,
      updateDriveAccountsState,
    ]
  );

  const makeAccountPriorityFirst = useCallback(
    async (targetId: string) => {
      const ordered = [
        ...driveAccounts.filter((item) => item.id === targetId),
        ...driveAccounts
          .filter((item) => item.id !== targetId)
          .sort((a, b) => a.priority - b.priority),
      ];

      try {
        const savedList: DriveAccountEntry[] = [];
        for (let idx = 0; idx < ordered.length; idx += 1) {
          const item = ordered[idx];
          const saved = await saveDriveAccountToFirestore({
            ...item,
            priority: idx,
            status: item.status === "disabled" && item.id === targetId ? "active" : item.status,
          });
          savedList.push(saved);
        }
        updateDriveAccountsState(savedList);
        const top = savedList[0];
        if (top && top.folderId) {
          const topFolder: DriveFolderConfig = {
            folderId: top.folderId,
            folderName: top.folderName,
            folderUrl: top.folderUrl,
            ownerEmail: AUTHORIZED_ADMIN_EMAIL,
            updatedAt: new Date().toISOString(),
          };
          setDriveFolder(topFolder);
          await saveDriveFolderSettings(topFolder);
        }
        setStatus({
          phase: "success",
          message: top
            ? `تم تعيين (${top.email}) كالحساب النشط رقم 1 للحفظ.`
            : "تم تحديث أولوية الحسابات.",
        });
      } catch (error) {
        setStatus(toFriendlyErrorStatus(error));
      }
    },
    [driveAccounts, updateDriveAccountsState]
  );

  const removeBackupDriveAccount = useCallback(
    async (account: DriveAccountEntry) => {
      try {
        await deleteDriveAccountFromFirestore(account.id);
        clearDriveTokenSession(account.email);
        setSessionTokensVersion((v) => v + 1);
        updateDriveAccountsState((prev) =>
          prev.filter((item) => item.id !== account.id)
        );
        setStatus({
          phase: "success",
          message: `تمت إزالة حساب (${account.email}) من قائمة المزامنة.`,
        });
      } catch (error) {
        setStatus(toFriendlyErrorStatus(error));
      }
    },
    [updateDriveAccountsState]
  );

  const disconnectAdmin = useCallback(async () => {
    await signOutAdmin().catch(() => undefined);
    clearAllCloudCaches();
    setAdminUser(null);
    driveAccountsRef.current = [];
    setDriveAccounts([]);
    setDriveFolder(null);
    setCloudNotices([]);
    setSessionTokensVersion((v) => v + 1);
    setStatus({
      phase: "idle",
      message: "",
    });
  }, []);

  const syncNoticeToCloud = useCallback(
    async (params: {
      formData: AdminNoticeFormData;
      token: string;
      shareUrl: string;
      existingTarget?: NoticeEditTarget | null;
      requireInteractiveAuth?: boolean;
    }): Promise<SyncedNoticeRecord | null> => {
      const auth = getFirebaseAuth();
      await auth.authStateReady().catch(() => undefined);
      const restoredUser =
        auth.currentUser && isAuthorizedAdminEmail(auth.currentUser.email)
          ? auth.currentUser
          : null;
      let currentUser = adminUser ?? restoredUser;
      if (currentUser && !adminUser) {
        setAdminUser(currentUser);
      }

      let candidateAccounts = buildCandidateDriveAccounts(
        driveAccountsRef.current
      );
      if (candidateAccounts.length === 0 && hasAppsScriptDriveBridge() === false) {
        const remoteAccounts = await fetchDriveAccountsFromFirestore().catch(
          () => []
        );
        candidateAccounts = buildCandidateDriveAccounts(remoteAccounts);
        if (candidateAccounts.length > 0) {
          updateDriveAccountsState(candidateAccounts);
        }
      }

      const permitNumber = params.formData.permitNumber.trim() || "permit";
      const idSeed = extractCompactPermitSeed(params.formData.permitNumber);
      const currentList =
        cloudNotices.length > 0 ? cloudNotices : loadCachedCloudNotices();
      const matchedByToken = currentList.find(
        (item) =>
          item.token === params.token ||
          (params.existingTarget?.originalToken &&
            item.token === params.existingTarget.originalToken)
      );
      const tokenChangedDuringEdit =
        Boolean(params.existingTarget?.originalToken) &&
        params.existingTarget?.originalToken !== params.token;
      const noticeId = tokenChangedDuringEdit
        ? buildFirestoreNoticeId(params.token, idSeed)
        : params.existingTarget?.cloudNoticeId ||
          matchedByToken?.id ||
          buildFirestoreNoticeId(params.token, idSeed);

      if (
        params.requireInteractiveAuth &&
        !hasAppsScriptDriveBridge() &&
        listActiveDriveSessionEntries().length === 0
      ) {
        if (candidateAccounts.length === 0) {
          const connected = await connectGoogleDrive();
          if (connected) {
            currentUser = connected.user;
            candidateAccounts = buildCandidateDriveAccounts(
              await fetchDriveAccountsFromFirestore().catch(() => [])
            );
          }
        } else {
          const primaryHint =
            candidateAccounts[0]?.email ||
            currentUser?.email ||
            AUTHORIZED_ADMIN_EMAIL;
          const reconnected = await addBackupDriveAccount(primaryHint);
          if (reconnected) {
            candidateAccounts = buildCandidateDriveAccounts(
              await fetchDriveAccountsFromFirestore().catch(
                () => driveAccountsRef.current
              )
            );
          }
        }
      }

      setStatus({
        phase: "syncing",
        message: "جاري الحفظ المتوازي في Google Drive و Firebase...",
      });

      removePendingDeleteRecord(noticeId);
      const existingRecord =
        currentList.find((item) => item.id === noticeId) ?? matchedByToken;

      const preferredAccountEmail = (
        params.existingTarget?.driveAccountEmail ||
        existingRecord?.driveAccountEmail ||
        ""
      ).toLowerCase();

      const firestoreTask = (async (): Promise<SyncedNoticeRecord | null> => {
        const saved = await saveNoticeToFirestore({
          existingNoticeId: noticeId,
          knownCreatedAt: existingRecord?.createdAt,
          formData: params.formData,
          token: params.token,
          shareUrl: params.shareUrl,
          driveFileId:
            params.existingTarget?.driveFileId || existingRecord?.driveFileId,
          driveFolderId:
            params.existingTarget?.driveFolderId ||
            existingRecord?.driveFolderId,
          driveFileUrl: existingRecord?.driveFileUrl,
          driveFileName: existingRecord?.driveFileName,
          driveAccountEmail:
            params.existingTarget?.driveAccountEmail ||
            existingRecord?.driveAccountEmail,
          syncedAt: existingRecord?.syncedAt,
        });
        const enriched: SyncedNoticeRecord = {
          ...saved,
          storageSource: saved.driveFileId ? "both" : "firebase",
        };
        mergeAndCacheNotices([enriched]);
        return enriched;
      })();

      const driveTask = (async (): Promise<DriveFailoverResult> => {
        const sortedEligible = [...candidateAccounts]
          .filter((acc) => acc.status !== "disabled" && acc.status !== "full")
          .sort((a, b) => a.priority - b.priority);
        const topAccount = sortedEligible[0];
        const shouldPreferAppsScript =
          hasAppsScriptDriveBridge() &&
          (!topAccount || isAuthorizedAdminEmail(topAccount.email)) &&
          (!preferredAccountEmail ||
            isAuthorizedAdminEmail(preferredAccountEmail));

        const outcome: DriveFailoverResult = {
          driveUpload: null,
          uploadedAccountEmail: "",
          updatedAccounts: [...candidateAccounts],
          failoverFromEmails: [],
          skippedReauthEmails: [],
          lastDriveError: null,
          activeFolder: null,
          tursoSaved: false,
        };

        let syncedTursoViaSave = false;

        if (shouldPreferAppsScript) {
          const bridgeUpload = await saveNoticeViaAppsScript(currentUser, {
            noticeId,
            formData: params.formData,
            token: params.token,
            shareUrl: params.shareUrl,
            driveFileId:
              params.existingTarget?.driveFileId || existingRecord?.driveFileId,
          });
          if (bridgeUpload) {
            syncedTursoViaSave = bridgeUpload.tursoSaved;
            applyAppsScriptUploadToOutcome({
              outcome,
              bridgeUpload,
              persistMetadata: !candidateAccounts.some(
                (acc) => acc.folderId === bridgeUpload.folderId
              ),
            });
          }
        }

        if (!outcome.driveUpload) {
          const failoverResult = await uploadNoticeWithDriveFailover({
            accounts: candidateAccounts,
            noticeId,
            formData: params.formData,
            token: params.token,
            shareUrl: params.shareUrl,
            preferredAccountEmail,
            targetDriveFileId:
              params.existingTarget?.driveFileId || existingRecord?.driveFileId,
            targetDriveAccount:
              params.existingTarget?.driveAccountEmail ||
              existingRecord?.driveAccountEmail,
            canWriteFirestore: true,
            onTokenInvalidated: () => setSessionTokensVersion((v) => v + 1),
          });
          Object.assign(outcome, failoverResult);
        }

        if (!outcome.driveUpload && hasAppsScriptDriveBridge()) {
          const bridgeUpload = await saveNoticeViaAppsScript(currentUser, {
            noticeId,
            formData: params.formData,
            token: params.token,
            shareUrl: params.shareUrl,
            driveFileId:
              params.existingTarget?.driveFileId || existingRecord?.driveFileId,
          });
          if (bridgeUpload) {
            syncedTursoViaSave = bridgeUpload.tursoSaved;
            applyAppsScriptUploadToOutcome({
              outcome,
              bridgeUpload,
              persistMetadata: !candidateAccounts.some(
                (acc) => acc.folderId === bridgeUpload.folderId
              ),
            });
          }
        }

        if (!syncedTursoViaSave && hasAppsScriptDriveBridge()) {
          const tursoOk = await saveNoticeToTursoViaAppsScript(currentUser, {
            noticeId,
            formData: params.formData,
            token: params.token,
            shareUrl: params.shareUrl,
            driveFileId: outcome.driveUpload?.fileId || "",
            driveFolderId: outcome.driveUpload?.folderId || "",
            driveFileUrl: outcome.driveUpload?.fileUrl || "",
            driveFileName: outcome.driveUpload?.fileName || "",
            driveAccountEmail: outcome.uploadedAccountEmail || "",
            syncedAt: outcome.driveUpload?.syncedAt || "",
          }).catch(() => false);
          outcome.tursoSaved = tursoOk;
        }

        updateDriveAccountsState(outcome.updatedAccounts);
        if (outcome.activeFolder) {
          setDriveFolder(outcome.activeFolder);
        }

        if (outcome.driveUpload) {
          const driveRecord: SyncedNoticeRecord = {
            id: noticeId,
            status: params.formData.state,
            permitNumber,
            token: params.token,
            shareUrl: params.shareUrl,
            ownerEmail: AUTHORIZED_ADMIN_EMAIL,
            form: { ...params.formData },
            driveFileId: outcome.driveUpload.fileId,
            driveFolderId: outcome.driveUpload.folderId,
            driveFileUrl: outcome.driveUpload.fileUrl,
            driveFileName: outcome.driveUpload.fileName,
            driveAccountEmail: outcome.uploadedAccountEmail,
            syncedAt: outcome.driveUpload.syncedAt,
            storageSource: "drive",
            tursoSaved: outcome.tursoSaved,
            createdAt: existingRecord?.createdAt || outcome.driveUpload.syncedAt,
            updatedAt: outcome.driveUpload.syncedAt,
          };
          mergeAndCacheNotices([driveRecord]);
        }

        return outcome;
      })();

      const cloudflareD1Task = syncNoticeToCloudflareD1({
        id: noticeId,
        permitNumber,
        status: params.formData.state,
        token: params.token,
        shareUrl: params.shareUrl,
        formData: params.formData,
        updatedAt: new Date().toISOString(),
      }).catch(() => false);

      const [firestoreSettled, driveSettled, d1Settled] =
        await Promise.allSettled([firestoreTask, driveTask, cloudflareD1Task]);

      const firestoreRecord =
        firestoreSettled.status === "fulfilled"
          ? firestoreSettled.value
          : null;
      const driveOutcome =
        driveSettled.status === "fulfilled" ? driveSettled.value : null;
      const driveUpload = driveOutcome?.driveUpload ?? null;
      const tursoSaved = Boolean(driveOutcome?.tursoSaved);
      const d1Saved =
        d1Settled.status === "fulfilled" ? Boolean(d1Settled.value) : false;

      if (firestoreRecord && driveUpload) {
        const needsDriveMetaPatch =
          firestoreRecord.driveFileId !== driveUpload.fileId ||
          firestoreRecord.driveFolderId !== driveUpload.folderId ||
          firestoreRecord.driveFileUrl !== driveUpload.fileUrl ||
          firestoreRecord.driveFileName !== driveUpload.fileName ||
          firestoreRecord.driveAccountEmail !==
            (driveOutcome?.uploadedAccountEmail || undefined);

        if (needsDriveMetaPatch) {
          void patchNoticeDriveMetadataInFirestore(noticeId, {
            driveFileId: driveUpload.fileId,
            driveFolderId: driveUpload.folderId,
            driveFileUrl: driveUpload.fileUrl,
            driveFileName: driveUpload.fileName,
            driveAccountEmail: driveOutcome?.uploadedAccountEmail || undefined,
            syncedAt: driveUpload.syncedAt,
          }).catch(() => undefined);
        }

        const patchedRecord: SyncedNoticeRecord = {
          ...firestoreRecord,
          driveFileId: driveUpload.fileId,
          driveFolderId: driveUpload.folderId,
          driveFileUrl: driveUpload.fileUrl,
          driveFileName: driveUpload.fileName,
          driveAccountEmail:
            driveOutcome?.uploadedAccountEmail ||
            firestoreRecord.driveAccountEmail,
          syncedAt: driveUpload.syncedAt,
          storageSource: "both",
          tursoSaved,
          d1Saved,
        };

        mergeAndCacheNotices([patchedRecord]);
        removePendingSyncRecord(noticeId);

        const archiveNowIso = new Date().toISOString();
        upsertLocalBackupArchive({
          id: noticeId,
          permitNumber,
          status: params.formData.state,
          shareUrl: params.shareUrl,
          token: params.token,
          driveFolderId: driveUpload.folderId,
          driveAccountEmail:
            driveOutcome?.uploadedAccountEmail ||
            patchedRecord.driveAccountEmail,
          syncedAt: archiveNowIso,
          archivedAt: archiveNowIso,
          noticeData: { ...params.formData },
        });
        void (async () => {
          const email =
            driveOutcome?.uploadedAccountEmail || patchedRecord.driveAccountEmail;
          const accToken = email ? loadDriveTokenSession(email) : null;
          if (email && accToken && driveUpload.folderId) {
            await archiveNoticeInDriveBackup({
              accessToken: accToken,
              parentFolderId: driveUpload.folderId,
              accountEmail: email,
              noticeId,
              formData: params.formData,
              token: params.token,
              shareUrl: params.shareUrl,
            });
          }
        })().catch(() => undefined);

        if (
          tokenChangedDuringEdit &&
          params.existingTarget?.cloudNoticeId &&
          params.existingTarget.cloudNoticeId !== noticeId
        ) {
          removeCachedCloudNotice(
            params.existingTarget.cloudNoticeId,
            params.existingTarget.originalToken
          );
          setCloudNotices((prev) =>
            prev.filter(
              (item) => item.id !== params.existingTarget?.cloudNoticeId
            )
          );
          void deleteNoticeFromFirestore(
            params.existingTarget.cloudNoticeId
          ).catch(() => undefined);
          void deleteNoticeFromCloudflareD1(
            params.existingTarget.cloudNoticeId
          ).catch(() => undefined);
        }

        const baseSuccess =
          driveOutcome && driveOutcome.failoverFromEmails.length > 0
            ? `امتلأت سعة (${driveOutcome.failoverFromEmails.join("، ")}) — تم التحويل تلقائياً وحفظ التصريح (${patchedRecord.permitNumber}) في Google Drive (${driveOutcome.uploadedAccountEmail}) و Firebase!`
            : `تم حفظ التصريح (${patchedRecord.permitNumber}) في Google Drive (${driveOutcome?.uploadedAccountEmail || ""}) و Firebase بنجاح.`;

        setStatus({
          phase: "success",
          message: baseSuccess,
          actionUrl: driveUpload.fileUrl,
          actionLabel: "فتح الملف في Drive",
        });

        return patchedRecord;
      }

      if (driveUpload) {
        const driveOnlyRecord: SyncedNoticeRecord = {
          id: noticeId,
          status: params.formData.state,
          permitNumber,
          token: params.token,
          shareUrl: params.shareUrl,
          ownerEmail: AUTHORIZED_ADMIN_EMAIL,
          form: { ...params.formData },
          driveFileId: driveUpload.fileId,
          driveFolderId: driveUpload.folderId,
          driveFileUrl: driveUpload.fileUrl,
          driveFileName: driveUpload.fileName,
          driveAccountEmail: driveOutcome?.uploadedAccountEmail || undefined,
          syncedAt: driveUpload.syncedAt,
          storageSource: "drive",
          tursoSaved,
          d1Saved,
          createdAt: existingRecord?.createdAt || driveUpload.syncedAt,
          updatedAt: driveUpload.syncedAt,
        };
        mergeAndCacheNotices([driveOnlyRecord]);
        upsertPendingSyncRecord({
          id: noticeId,
          formData: params.formData,
          token: params.token,
          shareUrl: params.shareUrl,
          needsFirestore: true,
          needsDrive: false,
          updatedAt: driveUpload.syncedAt,
        });

        const archiveNowIso = new Date().toISOString();
        upsertLocalBackupArchive({
          id: noticeId,
          permitNumber,
          status: params.formData.state,
          shareUrl: params.shareUrl,
          token: params.token,
          driveFolderId: driveUpload.folderId,
          driveAccountEmail: driveOutcome?.uploadedAccountEmail || undefined,
          syncedAt: archiveNowIso,
          archivedAt: archiveNowIso,
          noticeData: { ...params.formData },
        });
        void (async () => {
          const email = driveOutcome?.uploadedAccountEmail;
          const accToken = email ? loadDriveTokenSession(email) : null;
          if (email && accToken && driveUpload.folderId) {
            await archiveNoticeInDriveBackup({
              accessToken: accToken,
              parentFolderId: driveUpload.folderId,
              accountEmail: email,
              noticeId,
              formData: params.formData,
              token: params.token,
              shareUrl: params.shareUrl,
            });
          }
        })().catch(() => undefined);

        setStatus({
          phase: "success",
          message: `تم حفظ التصريح (${driveOnlyRecord.permitNumber}) في Google Drive (${driveOutcome?.uploadedAccountEmail || ""}) بنجاح.`,
          actionUrl: driveUpload.fileUrl,
          actionLabel: "فتح الملف في Drive",
        });
        return driveOnlyRecord;
      }

      if (firestoreRecord) {
        const archiveNowIso = new Date().toISOString();
        upsertLocalBackupArchive({
          id: noticeId,
          permitNumber,
          status: params.formData.state,
          shareUrl: params.shareUrl,
          token: params.token,
          syncedAt: archiveNowIso,
          archivedAt: archiveNowIso,
          noticeData: { ...params.formData },
        });

        upsertPendingSyncRecord({
          id: noticeId,
          formData: params.formData,
          token: params.token,
          shareUrl: params.shareUrl,
          needsFirestore: false,
          needsDrive: true,
          updatedAt: new Date().toISOString(),
        });

        const firestoreOnlyRecord: SyncedNoticeRecord = {
          ...firestoreRecord,
          storageSource: "firebase",
          tursoSaved,
          d1Saved,
        };
        mergeAndCacheNotices([firestoreOnlyRecord]);

        const lastDriveError = driveOutcome?.lastDriveError;
        const skippedReauth = driveOutcome?.skippedReauthEmails ?? [];
        const failedEmails = driveOutcome?.failoverFromEmails ?? [];

        if (
          lastDriveError instanceof DriveApiError &&
          lastDriveError.reason === "accessNotConfigured"
        ) {
          setStatus({
            phase: "warning",
            message:
              "تم الحفظ في Firebase بنجاح، ولكن يجب تفعيل Google Drive API لحفظ النسخة في Drive.",
            actionUrl: GOOGLE_DRIVE_API_ENABLE_URL,
            actionLabel: "تفعيل Google Drive API",
          });
        } else if (failedEmails.length > 0 && skippedReauth.length === 0) {
          setStatus({
            phase: "warning",
            message:
              "تم الحفظ في Firebase، ولكن جميع حسابات Google Drive المضافة ممتلئة السعة. أضف حساب Gmail جديداً ليتم التحويل إليه تلقائياً.",
          });
        } else if (skippedReauth.length > 0) {
          setStatus({
            phase: "success",
            message: `تم حفظ التصريح (${firestoreOnlyRecord.permitNumber}) في Firebase بنجاح.`,
          });
        } else {
          setStatus({
            phase: "success",
            message: `تم حفظ التصريح (${firestoreOnlyRecord.permitNumber}) في Firebase بنجاح.`,
          });
        }

        return firestoreOnlyRecord;
      }

      upsertPendingSyncRecord({
        id: noticeId,
        formData: params.formData,
        token: params.token,
        shareUrl: params.shareUrl,
        needsFirestore: true,
        needsDrive: true,
        updatedAt: new Date().toISOString(),
      });
      if (tursoSaved || d1Saved) {
        const tursoNowIso = new Date().toISOString();
        const fallbackSyncedRecord: SyncedNoticeRecord = {
          id: noticeId,
          status: params.formData.state,
          permitNumber,
          token: params.token,
          shareUrl: params.shareUrl,
          ownerEmail: AUTHORIZED_ADMIN_EMAIL,
          form: { ...params.formData },
          storageSource: "local",
          tursoSaved,
          d1Saved,
          createdAt: existingRecord?.createdAt || tursoNowIso,
          updatedAt: tursoNowIso,
        };
        if (tursoSaved) {
          setStatus({
            phase: "warning",
            message: "تم الحفظ في Turso فقط؛ سيتم استكمال المزامنة لاحقاً.",
          });
        }
        return fallbackSyncedRecord;
      }
      setStatus({
        phase: "idle",
        message: "",
      });
      return null;
    },
    [
      addBackupDriveAccount,
      adminUser,
      cloudNotices,
      connectGoogleDrive,
      mergeAndCacheNotices,
      updateDriveAccountsState,
    ]
  );

  const deleteCloudNotice = useCallback(
    async (target: SyncedNoticeRecord | string): Promise<boolean> => {
      const noticeId = typeof target === "string" ? target : target.id;
      const record =
        typeof target === "string"
          ? cloudNotices.find((item) => item.id === target)
          : target;
      const currentUser = adminUser ?? getFirebaseAuth().currentUser;

      // Archive a persistent backup snapshot locally + in Google Drive `backup/` before deleting active files.
      if (record?.form && record?.token) {
        const deletedTimestamp = new Date().toISOString();
        upsertLocalBackupArchive({
          id: noticeId,
          permitNumber: record.permitNumber,
          status: record.status,
          shareUrl: record.shareUrl || `/notice-verification/${record.token}`,
          token: record.token,
          driveFolderId: record.driveFolderId,
          driveAccountEmail: record.driveAccountEmail,
          syncedAt: record.syncedAt || record.updatedAt || deletedTimestamp,
          archivedAt: deletedTimestamp,
          deletedAt: deletedTimestamp,
          noticeData: { ...record.form },
        });

        const preferredEmail = record.driveAccountEmail?.toLowerCase() ?? "";
        const backupCandidates = buildCandidateDriveAccounts(
          driveAccountsRef.current
        )
          .filter((acc) => Boolean(loadDriveTokenSession(acc.email)))
          .sort((a, b) => {
            if (preferredEmail) {
              if (a.email.toLowerCase() === preferredEmail) return -1;
              if (b.email.toLowerCase() === preferredEmail) return 1;
            }
            return a.priority - b.priority;
          });

        for (const backupAccount of backupCandidates) {
          const backupToken = loadDriveTokenSession(backupAccount.email);
          if (!backupToken) {
            continue;
          }
          try {
            const parentFolderId = backupAccount.folderId
              ? backupAccount.folderId
              : (
                  await ensureDriveProjectFolder(
                    backupToken,
                    undefined,
                    backupAccount.email
                  )
                ).folderId;

            await archiveNoticeInDriveBackup({
              accessToken: backupToken,
              parentFolderId,
              accountEmail: backupAccount.email,
              noticeId,
              formData: record.form,
              token: record.token,
              shareUrl: record.shareUrl || `/notice-verification/${record.token}`,
              deletedAt: deletedTimestamp,
            });
            break;
          } catch {
            // Continue gracefully to next backup Gmail account without blocking delete.
          }
        }
      }

      upsertPendingDeleteRecord({
        id: noticeId,
        token: record?.token,
        driveFileId: record?.driveFileId,
        driveAccountEmail: record?.driveAccountEmail,
        needsFirestore: true,
        needsDrive: Boolean(record?.driveFileId),
        updatedAt: new Date().toISOString(),
      });

      let driveDeleted = !record?.driveFileId;
      let firestoreDeleted = false;

      const drivePromise = (async () => {
        if (!record?.driveFileId && !hasAppsScriptDriveBridge()) {
          return;
        }
        const driveEmail = record?.driveAccountEmail || AUTHORIZED_ADMIN_EMAIL;
        let accToken = loadDriveTokenSession(driveEmail);
        if (!accToken && hasAppsScriptDriveBridge()) {
          driveDeleted = await deleteNoticeViaAppsScript(currentUser, {
            noticeId,
            driveFileId: record?.driveFileId,
            archiveRecord:
              record?.form && record?.token
                ? {
                    permitNumber: record.permitNumber,
                    token: record.token,
                    shareUrl:
                      record.shareUrl || `/notice-verification/${record.token}`,
                    syncedAt: record.syncedAt || record.updatedAt,
                    formData: record.form,
                  }
                : undefined,
          });
          return;
        }
        if (!record?.driveFileId) {
          return;
        }
        if (!accToken && currentUser) {
          try {
            const refreshed = await connectBackupDriveAccountPopup(driveEmail);
            accToken = refreshed.accessToken;
            setSessionTokensVersion((v) => v + 1);
          } catch {
            accToken = null;
          }
        }
        if (accToken) {
          await deleteNoticeInGoogleDrive(accToken, record.driveFileId);
          driveDeleted = true;
          if (hasAppsScriptDriveBridge()) {
            void deleteNoticeViaAppsScript(currentUser, { noticeId }).catch(
              () => undefined
            );
          }
        }
      })();

      const firestorePromise = (async () => {
        await deleteNoticeFromFirestore(noticeId);
        firestoreDeleted = true;
      })();

      const d1DeletePromise = deleteNoticeFromCloudflareD1(noticeId).catch(
        () => false
      );

      await Promise.allSettled([
        drivePromise,
        firestorePromise,
        d1DeletePromise,
      ]);

      if (firestoreDeleted && driveDeleted) {
        removePendingDeleteRecord(noticeId);
      } else {
        upsertPendingDeleteRecord({
          id: noticeId,
          token: record?.token,
          driveFileId: record?.driveFileId,
          driveAccountEmail: record?.driveAccountEmail,
          needsFirestore: !firestoreDeleted,
          needsDrive: !driveDeleted,
          updatedAt: new Date().toISOString(),
        });
      }

      setCloudNotices((prev) => {
        const next = prev.filter((item) => item.id !== noticeId);
        saveCachedCloudNotices(next);
        return next;
      });
      removeCachedCloudNotice(noticeId, record?.token);
      removePendingSyncRecord(noticeId);

      setStatus({
        phase: "success",
        message: record?.driveFileId
          ? "تم حذف الملف من Google Drive و Firebase بنجاح."
          : "تم حذف السجل بنجاح.",
      });
      return true;
    },
    [adminUser, cloudNotices]
  );

  const quickLoadCloudLinks = useCallback(async (): Promise<
    SyncedNoticeRecord[]
  > => {
    const runId = (quickLoadRunIdRef.current += 1);
    const currentUser = adminUser ?? getFirebaseAuth().currentUser;
    const initialCached = loadCachedCloudNotices().filter(
      (item) => !isPendingDeleted(item.id, item.token)
    );
    if (initialCached.length > 0) {
      mergeAndCacheNotices(initialCached);
    }

    setIsLoadingNotices(true);
    let loadingCleared = false;
    const clearLoadingOnce = () => {
      if (!loadingCleared && quickLoadRunIdRef.current === runId) {
        loadingCleared = true;
        setIsLoadingNotices(false);
      }
    };

    const collectedFirestore: SyncedNoticeRecord[] = [];
    const collectedDrive: SyncedNoticeRecord[] = [];

    const streamFirestorePages = async (): Promise<SyncedNoticeRecord[]> => {
      try {
        const [firstPage, accounts] = await Promise.all([
          fetchNoticesPageFromFirestore(CLOUD_LOAD_PAGE_SIZE, null),
          fetchDriveAccountsFromFirestore(),
        ]);
        if (quickLoadRunIdRef.current !== runId) {
          return collectedFirestore;
        }
        if (accounts.length > 0) {
          updateDriveAccountsState(accounts);
        }

        const enrichPage = (rows: SyncedNoticeRecord[]) =>
          rows.map((n) => ({
            ...n,
            storageSource: n.driveFileId
              ? ("both" as const)
              : ("firebase" as const),
          }));

        let currentPage = firstPage;
        const firstBatch = enrichPage(currentPage.records);
        collectedFirestore.push(...firstBatch);
        mergeAndCacheNotices(firstBatch);
        if (firstBatch.length > 0) {
          clearLoadingOnce();
        }

        while (
          currentPage.hasMore &&
          currentPage.cursor &&
          quickLoadRunIdRef.current === runId
        ) {
          await Promise.resolve();
          currentPage = await fetchNoticesPageFromFirestore(
            CLOUD_LOAD_PAGE_SIZE,
            currentPage.cursor
          );
          if (quickLoadRunIdRef.current !== runId) {
            break;
          }
          const nextBatch = enrichPage(currentPage.records);
          collectedFirestore.push(...nextBatch);
          mergeAndCacheNotices(nextBatch);
        }
        return collectedFirestore;
      } catch {
        return collectedFirestore;
      }
    };

    const downloadDriveFilesInBatches = async (
      accToken: string,
      folderId: string,
      accountEmail: string,
      files: DriveBackupSummary[]
    ): Promise<SyncedNoticeRecord[]> => {
      const accountBatchRecords: SyncedNoticeRecord[] = [];
      for (let idx = 0; idx < files.length; idx += DRIVE_DOWNLOAD_BATCH_SIZE) {
        if (quickLoadRunIdRef.current !== runId) {
          break;
        }
        const slice = files.slice(idx, idx + DRIVE_DOWNLOAD_BATCH_SIZE);
        const settled = await Promise.allSettled(
          slice.map(async (file) => {
            const cachedBackup = getCachedDriveBackup(
              file.fileId,
              file.modifiedTime
            );
            const backup =
              cachedBackup ??
              (await downloadDriveNoticeBackup(accToken, file.fileId));
            if (backup && !cachedBackup && file.modifiedTime) {
              setCachedDriveBackup(file.fileId, file.modifiedTime, backup);
            }
            return mapDriveBackupToNoticeRecord({
              backup,
              fileId: file.fileId,
              fileName: file.fileName,
              fileUrl: file.fileUrl,
              folderId,
              fallbackEmail: accountEmail,
              storageSource: "both",
            });
          })
        );

        const readyChunk = settled
          .filter(
            (res): res is PromiseFulfilledResult<SyncedNoticeRecord | null> =>
              res.status === "fulfilled"
          )
          .map((res) => res.value)
          .filter((rec): rec is SyncedNoticeRecord => rec !== null)
          .filter((rec) => !isPendingDeleted(rec.id, rec.token));

        if (readyChunk.length > 0) {
          accountBatchRecords.push(...readyChunk);
          collectedDrive.push(...readyChunk);
          mergeAndCacheNotices(readyChunk);
          clearLoadingOnce();
        }
      }
      return accountBatchRecords;
    };

    const streamDrivePages = async (): Promise<SyncedNoticeRecord[]> => {
      const candidates = buildCandidateDriveAccounts(driveAccountsRef.current);
      const activeCandidates = candidates.filter((acc) =>
        Boolean(loadDriveTokenSession(acc.email))
      );
      if (activeCandidates.length === 0) {
        if (hasAppsScriptDriveBridge()) {
          let offset = 0;
          let hasMore = true;
          while (hasMore && quickLoadRunIdRef.current === runId) {
            const page = await listDrivePageViaAppsScript(
              currentUser,
              offset,
              CLOUD_LOAD_PAGE_SIZE
            );
            if (!page || quickLoadRunIdRef.current !== runId) {
              break;
            }
            const mapped = page.items
              .map((entry) =>
                mapDriveBackupToNoticeRecord({
                  backup: entry.backup,
                  fileId: entry.fileId,
                  fileName: entry.fileName,
                  fileUrl: entry.fileUrl,
                  folderId: entry.folderId,
                  fallbackEmail: AUTHORIZED_ADMIN_EMAIL,
                  storageSource: "both",
                })
              )
              .filter((rec): rec is SyncedNoticeRecord => rec !== null)
              .filter((rec) => !isPendingDeleted(rec.id, rec.token));
            if (mapped.length > 0) {
              collectedDrive.push(...mapped);
              mergeAndCacheNotices(mapped);
              clearLoadingOnce();
            }
            offset += CLOUD_LOAD_PAGE_SIZE;
            hasMore = page.hasMore;
          }
        }
        return collectedDrive;
      }

      await Promise.allSettled(
        activeCandidates.map(async (account) => {
          const accToken = loadDriveTokenSession(account.email);
          if (!accToken || quickLoadRunIdRef.current !== runId) {
            return;
          }

          const folderId = account.folderId
            ? account.folderId
            : (
                await ensureDriveProjectFolder(
                  accToken,
                  undefined,
                  account.email
                )
              ).folderId;

          let nextPageToken: string | undefined;
          do {
            if (quickLoadRunIdRef.current !== runId) {
              break;
            }
            const page = await listDriveNoticeBackupsPage(
              accToken,
              folderId,
              CLOUD_LOAD_PAGE_SIZE,
              nextPageToken
            );
            await downloadDriveFilesInBatches(
              accToken,
              folderId,
              account.email,
              page.files
            );
            nextPageToken = page.nextPageToken;
          } while (nextPageToken && quickLoadRunIdRef.current === runId);
        })
      );

      return collectedDrive;
    };

    const collectedTurso: SyncedNoticeRecord[] = [];
    const streamTursoPages = async (): Promise<SyncedNoticeRecord[]> => {
      if (!hasAppsScriptDriveBridge()) {
        return [];
      }
      try {
        let offset = 0;
        let hasMore = true;
        while (hasMore && quickLoadRunIdRef.current === runId) {
          const page = await listTursoPageViaAppsScript(
            currentUser,
            offset,
            CLOUD_LOAD_PAGE_SIZE
          );
          if (!page || quickLoadRunIdRef.current !== runId) {
            break;
          }
          const mapped = page.items
            .map((entry) =>
              mapDriveBackupToNoticeRecord({
                backup: entry,
                fileId: entry.driveFileId || "",
                fileName: entry.driveFileName || "",
                fileUrl: entry.driveFileUrl || "",
                folderId: entry.driveFolderId || "",
                fallbackEmail: AUTHORIZED_ADMIN_EMAIL,
                storageSource: entry.driveFileId ? "both" : "firebase",
              })
            )
            .filter((rec): rec is SyncedNoticeRecord => rec !== null)
            .filter((rec) => !isPendingDeleted(rec.id, rec.token));
          if (mapped.length > 0) {
            collectedTurso.push(...mapped);
            mergeAndCacheNotices(mapped);
            clearLoadingOnce();
          }
          offset += CLOUD_LOAD_PAGE_SIZE;
          hasMore = page.hasMore;
        }
        return collectedTurso;
      } catch {
        return collectedTurso;
      }
    };

    const collectedD1: SyncedNoticeRecord[] = [];
    const streamD1Pages = async (): Promise<SyncedNoticeRecord[]> => {
      if (!hasCloudflareD1Sync()) {
        return [];
      }
      try {
        let offset = 0;
        let hasMore = true;
        while (hasMore && quickLoadRunIdRef.current === runId) {
          const page = await listCloudflareD1Page(
            offset,
            CLOUD_LOAD_PAGE_SIZE
          );
          if (!page || quickLoadRunIdRef.current !== runId) {
            break;
          }
          const filtered = page.items.filter(
            (rec) => !isPendingDeleted(rec.id, rec.token)
          );
          if (filtered.length > 0) {
            collectedD1.push(...filtered);
            mergeAndCacheNotices(filtered);
            clearLoadingOnce();
          }
          offset += CLOUD_LOAD_PAGE_SIZE;
          hasMore = page.hasMore;
        }
        return collectedD1;
      } catch {
        return collectedD1;
      }
    };

    try {
      const [firestoreSettled, tursoSettled, d1Settled] =
        await Promise.allSettled([
          streamFirestorePages(),
          streamTursoPages(),
          streamD1Pages(),
        ]);

      const driveRecords =
        quickLoadRunIdRef.current === runId ? await streamDrivePages() : [];

      if (quickLoadRunIdRef.current !== runId) {
        return initialCached;
      }

      const firestoreRecords =
        firestoreSettled.status === "fulfilled" ? firestoreSettled.value : [];
      const tursoRecords =
        tursoSettled.status === "fulfilled" ? tursoSettled.value : [];
      const d1Records =
        d1Settled.status === "fulfilled" ? d1Settled.value : [];

      if (hasAppsScriptDriveBridge()) {
        const mergedCloud = mergeNoticeLists(firestoreRecords, driveRecords);
        const knownTursoIds = new Set(tursoRecords.map((item) => item.id));
        const missingInTurso = mergedCloud.filter(
          (rec) => !isPendingDeleted(rec.id, rec.token) && !knownTursoIds.has(rec.id)
        );
        if (missingInTurso.length > 0) {
          void syncBatchToTursoViaAppsScript(currentUser, missingInTurso).catch(
            () => undefined
          );
        }
      }

      if (hasCloudflareD1Sync()) {
        const mergedCloudForD1 = mergeNoticeLists(
          mergeNoticeLists(firestoreRecords, driveRecords),
          tursoRecords
        );
        const knownD1Ids = new Set(d1Records.map((item) => item.id));
        const missingInD1 = mergedCloudForD1.filter(
          (rec) => !isPendingDeleted(rec.id, rec.token) && !knownD1Ids.has(rec.id)
        );
        if (missingInD1.length > 0) {
          void syncBatchToCloudflareD1(missingInD1).catch(() => undefined);
        }
      }

      if (driveRecords.length > 0) {
        const knownTokens = new Set(firestoreRecords.map((item) => item.token));
        const knownIds = new Set(firestoreRecords.map((item) => item.id));
        const missingInFirestore = driveRecords.filter(
          (rec) =>
            !isPendingDeleted(rec.id, rec.token) &&
            !knownIds.has(rec.id) &&
            !knownTokens.has(rec.token)
        );
        for (let i = 0; i < missingInFirestore.length; i += 5) {
          const chunk = missingInFirestore.slice(i, i + 5);
          await Promise.allSettled(
            chunk.map((rec) =>
              saveNoticeToFirestore({
                existingNoticeId: rec.id,
                formData: rec.form,
                token: rec.token,
                shareUrl: rec.shareUrl,
                driveFileId: rec.driveFileId,
                driveFolderId: rec.driveFolderId,
                driveFileUrl: rec.driveFileUrl,
                driveFileName: rec.driveFileName,
                driveAccountEmail: rec.driveAccountEmail,
                syncedAt: rec.syncedAt,
              })
            )
          );
        }
      }

      void reconcilePendingQueue(currentUser, driveAccountsRef.current);

      return mergeNoticeLists(
        mergeNoticeLists(
          mergeNoticeLists(initialCached, d1Records),
          firestoreRecords
        ),
        mergeNoticeLists(driveRecords, tursoRecords)
      ).filter((item) => !isPendingDeleted(item.id, item.token));
    } finally {
      clearLoadingOnce();
    }
  }, [
    adminUser,
    mergeAndCacheNotices,
    reconcilePendingQueue,
    updateDriveAccountsState,
  ]);

  const restoreBackupFromDriveByDays = useCallback(
    async (requestedDays: number): Promise<number> => {
      const days = Math.max(1, Math.min(3650, Math.floor(requestedDays) || 7));
      const cutoffMs = Date.now() - days * 24 * 60 * 60 * 1000;

      let currentUser = adminUser ?? getFirebaseAuth().currentUser;
      let candidates = buildCandidateDriveAccounts(
        driveAccountsRef.current
      ).filter((acc) => Boolean(loadDriveTokenSession(acc.email)));

      const localArchiveItems = loadLocalBackupArchive();
      if (candidates.length === 0 && hasAppsScriptDriveBridge()) {
        setBackupRestoreStatus({
          isRestoring: true,
          phase: "syncing",
          message: `جاري استرجاع النسخة الاحتياطية لآخر ${days} يوم عبر خادم Google Drive...`,
          restoredCount: 0,
        });
        const bridgeRes = await restoreBackupDaysViaAppsScript(currentUser, days);
        if (bridgeRes) {
          const restoredFromBridge: SyncedNoticeRecord[] = [];
          for (const item of bridgeRes.restored) {
            const mapped = mapDriveBackupToNoticeRecord({
              backup: item.backup,
              fileId: item.fileId,
              fileName: item.fileName,
              fileUrl: item.fileUrl,
              folderId: item.folderId,
              fallbackEmail: AUTHORIZED_ADMIN_EMAIL,
              storageSource: "both",
            });
            if (!mapped) {
              continue;
            }
            removePendingDeleteRecord(mapped.id);
            const savedFirestore = await saveNoticeToFirestore({
              existingNoticeId: mapped.id,
              formData: mapped.form,
              token: mapped.token,
              shareUrl: mapped.shareUrl,
              driveFileId: mapped.driveFileId,
              driveFolderId: mapped.driveFolderId,
              driveFileUrl: mapped.driveFileUrl,
              driveFileName: mapped.driveFileName,
              driveAccountEmail: mapped.driveAccountEmail,
              syncedAt: mapped.syncedAt,
            })
              .then((saved): SyncedNoticeRecord => ({ ...saved, storageSource: "both" }))
              .catch(() => mapped);
            restoredFromBridge.push(savedFirestore);
          }
          if (restoredFromBridge.length > 0) {
            mergeAndCacheNotices(restoredFromBridge);
            if (hasCloudflareD1Sync()) {
              void syncBatchToCloudflareD1(restoredFromBridge).catch(
                () => undefined
              );
            }
          }
          setBackupRestoreStatus({
            isRestoring: false,
            phase: "success",
            message: `تم استرجاع (${restoredFromBridge.length}) تصريح من النسخة الاحتياطية لآخر ${days} يوم وإعادتها إلى Firebase و Google Drive بنجاح.`,
            restoredCount: restoredFromBridge.length,
          });
          return restoredFromBridge.length;
        }
      }

      if (candidates.length === 0 && localArchiveItems.length === 0) {
        if (!currentUser) {
          const connected = await connectGoogleDrive();
          if (connected) {
            currentUser = connected.user;
            candidates = buildCandidateDriveAccounts(
              driveAccountsRef.current
            ).filter((acc) => Boolean(loadDriveTokenSession(acc.email)));
          }
        } else {
          await addBackupDriveAccount();
          candidates = buildCandidateDriveAccounts(
            driveAccountsRef.current
          ).filter((acc) => Boolean(loadDriveTokenSession(acc.email)));
        }
      }

      if (candidates.length === 0 && localArchiveItems.length === 0) {
        setBackupRestoreStatus({
          isRestoring: false,
          phase: "warning",
          message: "يرجى ربط حساب Google Drive أولاً لاسترجاع النسخة الاحتياطية.",
          restoredCount: 0,
        });
        return 0;
      }

      setBackupRestoreStatus({
        isRestoring: true,
        phase: "syncing",
        message: `جاري فحص واسترجاع النسخة الاحتياطية لآخر ${days} يوم من Google Drive...`,
        restoredCount: 0,
      });

      try {
        interface RestorableBackupEntry {
          noticeId: string;
          permitNumber: string;
          formData: AdminNoticeFormData;
          token: string;
          shareUrl: string;
          timestampIso: string;
          timestampMs: number;
          accountEmail: string;
          parentFolderId: string;
        }

        const collected = new Map<string, RestorableBackupEntry>();

        for (const localBackup of localArchiveItems) {
          if (!localBackup?.token || !localBackup.noticeData) {
            continue;
          }
          const rawTs =
            localBackup.deletedAt ||
            localBackup.archivedAt ||
            localBackup.syncedAt ||
            new Date().toISOString();
          const tsMs = Date.parse(rawTs);
          if (!Number.isNaN(tsMs) && tsMs < cutoffMs) {
            continue;
          }
          const permitNumber =
            localBackup.permitNumber ||
            localBackup.noticeData.permitNumber.trim() ||
            "permit";
          const noticeId =
            localBackup.id ||
            buildFirestoreNoticeId(localBackup.token, permitNumber);

          collected.set(noticeId, {
            noticeId,
            permitNumber,
            formData: localBackup.noticeData,
            token: localBackup.token,
            shareUrl:
              localBackup.shareUrl ||
              `/notice-verification/${localBackup.token}`,
            timestampIso: rawTs,
            timestampMs: Number.isNaN(tsMs) ? Date.now() : tsMs,
            accountEmail:
              localBackup.driveAccountEmail ||
              candidates[0]?.email ||
              AUTHORIZED_ADMIN_EMAIL,
            parentFolderId:
              localBackup.driveFolderId || candidates[0]?.folderId || "",
          });
        }

        await Promise.allSettled(
          candidates.map(async (account) => {
            const accToken = loadDriveTokenSession(account.email);
            if (!accToken) {
              return;
            }

            const parentFolderId = account.folderId
              ? account.folderId
              : (
                  await ensureDriveProjectFolder(
                    accToken,
                    undefined,
                    account.email
                  )
                ).folderId;

            const backupFolder = await ensureDriveBackupFolder(
              accToken,
              parentFolderId,
              account.email
            );

            let nextPageToken: string | undefined;
            do {
              const page = await listDriveNoticeBackupsPage(
                accToken,
                backupFolder.folderId,
                20,
                nextPageToken
              );

              const recentFiles = page.files.filter((file) => {
                if (!file.modifiedTime) {
                  return true;
                }
                const parsedMs = Date.parse(file.modifiedTime);
                return Number.isNaN(parsedMs) || parsedMs >= cutoffMs;
              });

              for (
                let i = 0;
                i < recentFiles.length;
                i += DRIVE_DOWNLOAD_BATCH_SIZE
              ) {
                const slice = recentFiles.slice(
                  i,
                  i + DRIVE_DOWNLOAD_BATCH_SIZE
                );
                const settled = await Promise.allSettled(
                  slice.map((file) =>
                    downloadDriveNoticeBackup(accToken, file.fileId).then(
                      (backup) => ({ file, backup })
                    )
                  )
                );

                for (const outcome of settled) {
                  if (outcome.status !== "fulfilled") {
                    continue;
                  }
                  const { file, backup } = outcome.value;
                  if (!backup?.token || !backup.noticeData) {
                    continue;
                  }

                  const rawTs =
                    backup.deletedAt ||
                    backup.archivedAt ||
                    backup.syncedAt ||
                    file.modifiedTime ||
                    new Date().toISOString();
                  const tsMs = Date.parse(rawTs);
                  if (!Number.isNaN(tsMs) && tsMs < cutoffMs) {
                    continue;
                  }

                  const permitNumber =
                    backup.permitNumber ||
                    backup.noticeData.permitNumber.trim() ||
                    "permit";
                  const noticeId =
                    backup.id ||
                    buildFirestoreNoticeId(backup.token, permitNumber);

                  const existing = collected.get(noticeId);
                  if (!existing || tsMs > existing.timestampMs) {
                    collected.set(noticeId, {
                      noticeId,
                      permitNumber,
                      formData: backup.noticeData,
                      token: backup.token,
                      shareUrl:
                        backup.shareUrl ||
                        `/notice-verification/${backup.token}`,
                      timestampIso: rawTs,
                      timestampMs: Number.isNaN(tsMs) ? Date.now() : tsMs,
                      accountEmail: backup.driveAccountEmail || account.email,
                      parentFolderId,
                    });
                  }
                }
              }

              const hitOlderCutoff =
                page.files.length > 0 && recentFiles.length < page.files.length;
              nextPageToken = hitOlderCutoff ? undefined : page.nextPageToken;
            } while (nextPageToken);
          })
        );

        const itemsToRestore = Array.from(collected.values()).sort(
          (a, b) => b.timestampMs - a.timestampMs
        );

        if (itemsToRestore.length === 0) {
          setBackupRestoreStatus({
            isRestoring: false,
            phase: "warning",
            message: `لم يتم العثور على بيانات محفوظة في النسخة الاحتياطية ضمن آخر ${days} يوم.`,
            restoredCount: 0,
          });
          return 0;
        }

        const restoredRecords: SyncedNoticeRecord[] = [];
        for (
          let i = 0;
          i < itemsToRestore.length;
          i += DRIVE_DOWNLOAD_BATCH_SIZE
        ) {
          const batch = itemsToRestore.slice(i, i + DRIVE_DOWNLOAD_BATCH_SIZE);
          const batchSettled = await Promise.allSettled(
            batch.map(async (item) => {
              removePendingDeleteRecord(item.noticeId);

              const accToken =
                loadDriveTokenSession(item.accountEmail) ??
                (candidates[0]?.email
                  ? loadDriveTokenSession(candidates[0].email)
                  : null);

              const driveTask = (async () => {
                if (!accToken || !item.parentFolderId) {
                  return null;
                }
                return upsertNoticeInGoogleDrive({
                  accessToken: accToken,
                  folderId: item.parentFolderId,
                  accountEmail: item.accountEmail,
                  formData: item.formData,
                  token: item.token,
                  shareUrl: item.shareUrl,
                  noticeId: item.noticeId,
                });
              })();

              const driveUpload = await driveTask.catch(() => null);

              const savedRecord: SyncedNoticeRecord = await saveNoticeToFirestore({
                existingNoticeId: item.noticeId,
                formData: item.formData,
                token: item.token,
                shareUrl: item.shareUrl,
                driveFileId: driveUpload?.fileId,
                driveFolderId: driveUpload?.folderId || item.parentFolderId,
                driveFileUrl: driveUpload?.fileUrl,
                driveFileName: driveUpload?.fileName,
                driveAccountEmail: item.accountEmail,
                syncedAt: driveUpload?.syncedAt || item.timestampIso,
              })
                .then(
                  (saved): SyncedNoticeRecord => ({
                    ...saved,
                    storageSource: driveUpload ? "both" : "firebase",
                  })
                )
                .catch(() => ({
                  id: item.noticeId,
                  status: item.formData.state,
                  permitNumber: item.permitNumber,
                  token: item.token,
                  shareUrl: item.shareUrl,
                  ownerEmail: AUTHORIZED_ADMIN_EMAIL,
                  form: { ...item.formData },
                  driveFileId: driveUpload?.fileId,
                  driveFolderId: driveUpload?.folderId || item.parentFolderId,
                  driveFileUrl: driveUpload?.fileUrl,
                  driveFileName: driveUpload?.fileName,
                  driveAccountEmail: item.accountEmail,
                  syncedAt: driveUpload?.syncedAt || item.timestampIso,
                  storageSource: "drive" as const,
                  createdAt: item.timestampIso,
                  updatedAt: new Date().toISOString(),
                }));

              return savedRecord;
            })
          );

          const batchReady = batchSettled
            .filter(
              (res): res is PromiseFulfilledResult<SyncedNoticeRecord> =>
                res.status === "fulfilled"
            )
            .map((res) => res.value);

          if (batchReady.length > 0) {
            restoredRecords.push(...batchReady);
            mergeAndCacheNotices(batchReady);
          }
        }

        const count = restoredRecords.length;
        if (count > 0 && hasCloudflareD1Sync()) {
          void syncBatchToCloudflareD1(restoredRecords).catch(() => undefined);
        }
        setBackupRestoreStatus({
          isRestoring: false,
          phase: "success",
          message: `تم استرجاع (${count}) تصريح من النسخة الاحتياطية لآخر ${days} يوم وإعادتها إلى Firebase و Google Drive بنجاح.`,
          restoredCount: count,
        });
        return count;
      } catch {
        setBackupRestoreStatus({
          isRestoring: false,
          phase: "warning",
          message: "تعذر استرجاع النسخة الاحتياطية حالياً؛ يرجى التحقق من اتصال Google Drive والمحاولة مرة أخرى.",
          restoredCount: 0,
        });
        return 0;
      }
    },
    [
      addBackupDriveAccount,
      adminUser,
      connectGoogleDrive,
      mergeAndCacheNotices,
    ]
  );

  const activeAccount =
    driveAccounts.find(
      (acc) => acc.status !== "full" && acc.status !== "disabled"
    ) ?? driveAccounts[0] ?? null;

  return {
    authorizedEmail: AUTHORIZED_ADMIN_EMAIL,
    isAuthReady,
    isLoadingNotices,
    isConnected: Boolean(adminUser) || hasAppsScriptDriveBridge() || isAuthReady,
    hasActiveDriveAccount: Boolean(
      hasAppsScriptDriveBridge() ||
        (activeAccount && hasLiveSessionForEmail(activeAccount.email))
    ),
    adminEmail: adminUser?.email ?? AUTHORIZED_ADMIN_EMAIL,
    driveFolder,
    driveAccounts,
    activeAccount,
    cloudNotices,
    syncStatus: status,
    backupRestoreStatus,
    hasLiveSessionForEmail,
    connectGoogleDrive,
    addBackupDriveAccount,
    refreshAccountQuota,
    makeAccountPriorityFirst,
    removeBackupDriveAccount,
    disconnectAdmin,
    syncNoticeToCloud,
    deleteCloudNotice,
    quickLoadCloudLinks,
    restoreBackupFromDriveByDays,
  };
}
