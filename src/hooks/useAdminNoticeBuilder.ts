"use client";

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import {
  DEFAULT_ADMIN_FORM_DATA,
  INVALID_PRESET_TEXT,
  VALID_PRESET_TEXT,
} from "@/data/adminData";
import {
  AUTHORIZED_ADMIN_EMAIL,
  PRIMARY_SHARE_ORIGIN,
} from "@/data/firebaseConfig";
import { buildDualShareLinks } from "@/utils/shareLinks";
import type {
  AdminNoticeFormData,
  AdminRecentLinkItem,
  NoticeEditTarget,
  SyncedNoticeRecord,
  VerificationResultState,
} from "@/types/verification";
import {
  loadCachedDriveAccounts,
  purgeLegacyBrowserStorageOnce,
  removeCachedCloudNotice,
  removePendingDeleteRecord,
  saveCachedCloudNotices,
  loadCachedCloudNotices,
  upsertLocalBackupArchive,
} from "@/utils/cloudCache";
import { listActiveDriveSessionEntries } from "@/utils/firebase";
import {
  buildFirestoreNoticeId,
  fetchSingleNoticeBatchFromFirestoreRest,
  fetchSingleNoticeByIdFromFirestore,
  fetchSingleNoticeByTokenFromFirestore,
  fetchSingleNoticeByTokenFromFirestoreRest,
} from "@/utils/firestoreNotices";
import {
  fetchNoticeFromTursoViaAppsScript,
  fetchNoticeViaAppsScript,
  hasAppsScriptDriveBridge,
} from "@/utils/appsScriptDriveSync";
import {
  ensureDriveProjectFolder,
  findNoticeBackupByNoticeIdInDrive,
} from "@/utils/googleDriveSync";
import {
  encodeAdminNoticeToken,
  extractCompactPermitSeed,
  noticeTokenToFormData,
  parseNoticeToken,
} from "@/utils/noticeToken";
import {
  fetchNoticeFromCloudflareD1Candidates,
  hasCloudflareD1Sync,
  syncNoticeToCloudflareD1,
} from "@/utils/cloudflareD1Sync";
import { buildVerificationContentFromForm } from "@/utils/verificationBuilder";

const EMPTY_RECENT_LINKS: AdminRecentLinkItem[] = [];
const historyListeners = new Set<() => void>();
let memoryPendingEditTarget: NoticeEditTarget | null = null;
let memoryRecentLinks: AdminRecentLinkItem[] = EMPTY_RECENT_LINKS;

/**
 * Stores an edit target in runtime memory for the active session without browser storage.
 */
export function savePendingEditTarget(target: NoticeEditTarget): void {
  memoryPendingEditTarget = target;
}

/**
 * Reads any matching in-memory edit target when navigating between `/next/saved` and `/next`.
 */
export function readPendingEditTarget(
  token?: string
): NoticeEditTarget | null {
  if (!token || !memoryPendingEditTarget) {
    return null;
  }
  return memoryPendingEditTarget.originalToken === token
    ? memoryPendingEditTarget
    : null;
}

/**
 * Clears the in-memory edit target cleanly.
 */
export function clearPendingEditTarget(): void {
  memoryPendingEditTarget = null;
}

function subscribeHistory(callback: () => void): () => void {
  historyListeners.add(callback);
  return () => {
    historyListeners.delete(callback);
  };
}

function notifyHistoryListeners(): void {
  historyListeners.forEach((listener) => listener());
}

function getRecentLinksSnapshot(): AdminRecentLinkItem[] {
  return memoryRecentLinks;
}

function getServerHistorySnapshot(): AdminRecentLinkItem[] {
  return EMPTY_RECENT_LINKS;
}

function saveRecentLinks(items: AdminRecentLinkItem[]): void {
  memoryRecentLinks = items;
  notifyHistoryListeners();
}

const DEFAULT_SESSION_IAT = 1791794057;
const iatListeners = new Set<() => void>();
let currentClientSessionIat: number | null = null;

function subscribeIat(callback: () => void): () => void {
  iatListeners.add(callback);
  return () => {
    iatListeners.delete(callback);
  };
}

function getClientSessionIatSnapshot(): number {
  if (typeof window === "undefined") {
    return DEFAULT_SESSION_IAT;
  }
  if (currentClientSessionIat === null) {
    currentClientSessionIat = Math.floor(Date.now() / 1000);
  }
  return currentClientSessionIat;
}

function getServerSessionIatSnapshot(): number {
  return DEFAULT_SESSION_IAT;
}

function bumpClientSessionIat(): void {
  const nowSec = Math.floor(Date.now() / 1000);
  currentClientSessionIat =
    currentClientSessionIat === null
      ? nowSec
      : Math.max(currentClientSessionIat + 1, nowSec);
  iatListeners.forEach((listener) => listener());
}

async function copyTextSafely(value: string): Promise<boolean> {
  if (typeof navigator !== "undefined" && navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(value);
      return true;
    } catch {
      // Fallback below.
    }
  }

  if (typeof document === "undefined") {
    return false;
  }

  try {
    const textarea = document.createElement("textarea");
    textarea.value = value;
    textarea.setAttribute("readonly", "");
    textarea.style.position = "fixed";
    textarea.style.opacity = "0";
    document.body.appendChild(textarea);
    textarea.select();
    const ok = document.execCommand("copy");
    document.body.removeChild(textarea);
    return ok;
  } catch {
    return false;
  }
}

/**
 * Manages Admin Panel notice form state, live verification preview, shareable link generation,
 * clipboard copy feedback, and recent link history in localStorage.
 */
export function useAdminNoticeBuilder(initialToken?: string) {
  const [formData, setFormData] = useState<AdminNoticeFormData>(() =>
    noticeTokenToFormData(initialToken)
  );
  const [showAdvanced, setShowAdvanced] = useState<boolean>(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [generatedNotice, setGeneratedNotice] = useState<boolean>(false);
  const [editingTarget, setEditingTarget] = useState<NoticeEditTarget | null>(
    null
  );
  const [detachedInitialToken, setDetachedInitialToken] =
    useState<boolean>(false);
  const userEditedRef = useRef<boolean>(false);
  const hasSavedNewDraftRef = useRef<boolean>(false);

  const sessionIat = useSyncExternalStore(
    subscribeIat,
    getClientSessionIatSnapshot,
    getServerSessionIatSnapshot
  );
  const recentLinks = useSyncExternalStore(
    subscribeHistory,
    getRecentLinksSnapshot,
    getServerHistorySnapshot
  );

  const initialDecoded = useMemo(
    () => (initialToken ? parseNoticeToken(initialToken) : null),
    [initialToken]
  );
  const effectiveInitialDecoded = detachedInitialToken ? null : initialDecoded;

  const editingTargetIat = editingTarget?.originalToken
    ? parseNoticeToken(editingTarget.originalToken).iat
    : undefined;
  const activeIat = editingTarget
    ? (editingTargetIat ?? effectiveInitialDecoded?.iat ?? sessionIat)
    : (effectiveInitialDecoded?.iat ?? sessionIat);

  const isLegacyEdit = Boolean(
    (editingTarget?.originalToken &&
      !parseNoticeToken(editingTarget.originalToken).overrides) ||
      (!detachedInitialToken &&
        initialToken &&
        initialDecoded &&
        !initialDecoded.overrides)
  );

  const token = useMemo(
    () =>
      encodeAdminNoticeToken(formData, activeIat, {
        includeDetails: !isLegacyEdit,
      }),
    [activeIat, formData, isLegacyEdit]
  );
  const relativePath = `/notice-verification/${token}`;
  const shareLinks = useMemo(() => buildDualShareLinks(token), [token]);
  const fullShareUrl = shareLinks[0].url;
  const secondaryShareUrl = shareLinks[1].url;

  const previewContent = useMemo(
    () => buildVerificationContentFromForm(formData),
    [formData]
  );

  useEffect(() => {
    purgeLegacyBrowserStorageOnce();
    if (!initialToken) {
      return;
    }

    let cancelled = false;
    userEditedRef.current = false;

    const decoded = parseNoticeToken(initialToken);
    if (!decoded.isJwtFormat || decoded.isDefaultToken) {
      return;
    }

    const pendingTarget = readPendingEditTarget(initialToken);
    if (pendingTarget) {
      void Promise.resolve(pendingTarget).then((target) => {
        if (!cancelled) {
          setEditingTarget(target);
          if (target.formData && !userEditedRef.current) {
            setFormData(target.formData);
          }
        }
      });
      if (pendingTarget.formData) {
        return () => {
          cancelled = true;
        };
      }
    }

    const permitHint =
      decoded.id?.trim() || decoded.overrides?.permitNumber?.trim() || "permit";
    const targetNoticeId =
      decoded.nid || buildFirestoreNoticeId(initialToken, permitHint);

    const candidateIds = [targetNoticeId];
    if (!decoded.nid && decoded.id?.trim()) {
      const stripped = decoded.id.trim();
      for (const fallbackHint of [`TQ${stripped}`, "permit"]) {
        const altId = buildFirestoreNoticeId(initialToken, fallbackHint);
        if (altId.length >= 16 && !candidateIds.includes(altId)) {
          candidateIds.push(altId);
        }
      }
    }

    let latestEditTimestamp = "";
    const applyLoadedEdit = (params: {
      noticeId: string;
      form: AdminNoticeFormData | null | undefined;
      updatedAt?: string;
      driveFileId?: string;
      driveFolderId?: string;
      driveAccountEmail?: string;
    }): boolean => {
      const loadedForm = params.form;
      if (!loadedForm || cancelled || userEditedRef.current) {
        return false;
      }
      const ts = params.updatedAt || "";
      const isNewerOrFirst =
        !latestEditTimestamp || !ts || ts >= latestEditTimestamp;

      if (isNewerOrFirst) {
        if (ts > latestEditTimestamp) {
          latestEditTimestamp = ts;
        }
        setFormData(loadedForm);
      }

      setEditingTarget((prev) => ({
        cloudNoticeId: prev?.cloudNoticeId || params.noticeId,
        driveFileId: params.driveFileId || prev?.driveFileId,
        driveFolderId: params.driveFolderId || prev?.driveFolderId,
        driveAccountEmail: params.driveAccountEmail || prev?.driveAccountEmail,
        localItemId: prev?.localItemId,
        originalToken: initialToken,
        formData: isNewerOrFirst ? loadedForm : (prev?.formData ?? loadedForm),
      }));
      return true;
    };

    if (hasCloudflareD1Sync()) {
      void (async () => {
        const d1Record = await fetchNoticeFromCloudflareD1Candidates(
          candidateIds,
          initialToken
        );
        if (d1Record?.form) {
          applyLoadedEdit({
            noticeId: d1Record.id || targetNoticeId,
            form: d1Record.form,
            updatedAt: d1Record.updatedAt || d1Record.syncedAt,
          });
        }
      })().catch(() => undefined);
    }

    void (async () => {
      const applyEditRecord = (
        record: Awaited<ReturnType<typeof fetchSingleNoticeByIdFromFirestore>>
      ) =>
        record
          ? applyLoadedEdit({
              noticeId: record.id,
              form: record.form,
              updatedAt: record.updatedAt || record.syncedAt,
              driveFileId: record.driveFileId,
              driveFolderId: record.driveFolderId,
              driveAccountEmail: record.driveAccountEmail,
            })
          : false;

      const restByIds =
        await fetchSingleNoticeBatchFromFirestoreRest(candidateIds);
      if (applyEditRecord(restByIds)) {
        return;
      }

      const restByToken =
        await fetchSingleNoticeByTokenFromFirestoreRest(initialToken);
      if (applyEditRecord(restByToken)) {
        return;
      }

      for (const candidateId of candidateIds) {
        const record = await fetchSingleNoticeByIdFromFirestore(candidateId);
        if (applyEditRecord(record)) {
          return;
        }
      }
      const byToken = await fetchSingleNoticeByTokenFromFirestore(initialToken);
      applyEditRecord(byToken);
    })().catch(() => undefined);

    if (hasAppsScriptDriveBridge()) {
      void (async () => {
        const tursoRecord = await fetchNoticeFromTursoViaAppsScript(
          targetNoticeId,
          initialToken
        );
        if (
          tursoRecord?.noticeData &&
          !cancelled &&
          !userEditedRef.current
        ) {
          setFormData(tursoRecord.noticeData);
          setEditingTarget((prev) =>
            prev ?? {
              cloudNoticeId: tursoRecord.id || targetNoticeId,
              driveFileId: tursoRecord.driveFileId,
              driveFolderId: tursoRecord.driveFolderId,
              driveAccountEmail: tursoRecord.driveAccountEmail,
              originalToken: initialToken,
              formData: tursoRecord.noticeData,
            }
          );
        }
      })().catch(() => undefined);

      if (targetNoticeId.length >= 16) {
        void (async () => {
          for (const candidateId of candidateIds) {
            const backup = await fetchNoticeViaAppsScript(candidateId);
            if (backup?.noticeData && !cancelled && !userEditedRef.current) {
              setFormData(backup.noticeData);
              setEditingTarget((prev) =>
                prev ?? {
                  cloudNoticeId: backup.id || candidateId,
                  driveFileId: backup.driveFileId,
                  driveFolderId: backup.driveFolderId,
                  driveAccountEmail: backup.driveAccountEmail,
                  originalToken: initialToken,
                  formData: backup.noticeData,
                }
              );
              return;
            }
          }
        })().catch(() => undefined);
      }
    }

    const activeSessions = listActiveDriveSessionEntries();
    if (activeSessions.length > 0) {
      const cachedAccounts = loadCachedDriveAccounts();
      for (const session of activeSessions) {
        void (async () => {
          const cachedAccount = cachedAccounts.find(
            (acc) => acc.email.toLowerCase() === session.email.toLowerCase()
          );
          const folderId = cachedAccount?.folderId
            ? cachedAccount.folderId
            : (
                await ensureDriveProjectFolder(
                  session.accessToken,
                  undefined,
                  session.email
                )
              ).folderId;

          const backup = await findNoticeBackupByNoticeIdInDrive(
            session.accessToken,
            folderId,
            targetNoticeId
          );
          if (!cancelled && !userEditedRef.current && backup?.noticeData) {
            setFormData(backup.noticeData);
            setEditingTarget((prev) =>
              prev ?? {
                cloudNoticeId: backup.id || targetNoticeId,
                driveFolderId: folderId,
                driveAccountEmail: session.email,
                originalToken: initialToken,
                formData: backup.noticeData,
              }
            );
          }
        })().catch(() => undefined);
      }
    }

    return () => {
      cancelled = true;
    };
  }, [initialToken]);

  useEffect(() => {
    if (!copiedId) {
      return;
    }

    const timer = window.setTimeout(() => setCopiedId(null), 2200);
    return () => window.clearTimeout(timer);
  }, [copiedId]);

  useEffect(() => {
    if (!generatedNotice) {
      return;
    }

    const timer = window.setTimeout(() => setGeneratedNotice(false), 2400);
    return () => window.clearTimeout(timer);
  }, [generatedNotice]);

  const updateField = useCallback(
    <K extends keyof AdminNoticeFormData>(
      field: K,
      value: AdminNoticeFormData[K]
    ) => {
      userEditedRef.current = true;
      if (!editingTarget && hasSavedNewDraftRef.current) {
        hasSavedNewDraftRef.current = false;
        bumpClientSessionIat();
      }
      setFormData((prev) => ({
        ...prev,
        [field]: value,
      }));
    },
    [editingTarget]
  );

  const switchStatus = useCallback(
    (nextState: VerificationResultState) => {
      userEditedRef.current = true;
      if (!editingTarget && hasSavedNewDraftRef.current) {
        hasSavedNewDraftRef.current = false;
        bumpClientSessionIat();
      }
      setFormData((prev) => {
        const preset =
          nextState === "valid" ? VALID_PRESET_TEXT : INVALID_PRESET_TEXT;
        return {
          ...prev,
          state: nextState,
          resultText: preset.resultText,
          resultSubtext: preset.resultSubtext,
          copyLinePrimary: preset.copyLinePrimary,
          copyLineSecondary: preset.copyLineSecondary,
        };
      });
    },
    [editingTarget]
  );

  const resetDefaults = useCallback(() => {
    userEditedRef.current = false;
    hasSavedNewDraftRef.current = false;
    setDetachedInitialToken(true);
    bumpClientSessionIat();
    setFormData({ ...DEFAULT_ADMIN_FORM_DATA });
    setEditingTarget(null);
    clearPendingEditTarget();
  }, []);

  const clearEditingTarget = useCallback(() => {
    userEditedRef.current = false;
    hasSavedNewDraftRef.current = false;
    setDetachedInitialToken(true);
    bumpClientSessionIat();
    setEditingTarget(null);
    clearPendingEditTarget();
  }, []);

  const saveCurrentToHistory = useCallback(
    (syncedRecord?: SyncedNoticeRecord | null) => {
      const permitNumber = formData.permitNumber.trim() || "-";
      const idSeed = extractCompactPermitSeed(formData.permitNumber);
      const noticeId =
        syncedRecord?.id || buildFirestoreNoticeId(token, idSeed);
      const nowIso = syncedRecord?.updatedAt || new Date().toISOString();

      const nextItem: AdminRecentLinkItem = {
        id: editingTarget?.localItemId ?? noticeId,
        token,
        permitNumber,
        workerName: formData.workerName || "-",
        state: formData.state,
        createdAtIso: nowIso,
      };

      const deduped = recentLinks.filter(
        (item) =>
          item.token !== token &&
          item.id !== editingTarget?.localItemId &&
          item.token !== editingTarget?.originalToken
      );
      saveRecentLinks([nextItem, ...deduped].slice(0, 200));

      removePendingDeleteRecord(noticeId);
      const existingCached = loadCachedCloudNotices().filter(
        (item) =>
          item.id !== noticeId &&
          item.token !== token &&
          item.token !== editingTarget?.originalToken
      );
      const localMirrorRecord: SyncedNoticeRecord = syncedRecord
        ? {
            ...syncedRecord,
            form: { ...formData },
          }
        : {
            id: noticeId,
            status: formData.state,
            permitNumber,
            token,
            shareUrl: relativePath,
            ownerEmail: AUTHORIZED_ADMIN_EMAIL,
            form: { ...formData },
            storageSource: "local",
            createdAt: nowIso,
            updatedAt: nowIso,
          };
      saveCachedCloudNotices([localMirrorRecord, ...existingCached]);
      upsertLocalBackupArchive({
        id: noticeId,
        permitNumber,
        status: formData.state,
        shareUrl: syncedRecord?.shareUrl || relativePath,
        token,
        driveFolderId: syncedRecord?.driveFolderId,
        driveAccountEmail: syncedRecord?.driveAccountEmail,
        syncedAt: syncedRecord?.syncedAt || nowIso,
        archivedAt: nowIso,
        noticeData: { ...formData },
      });

      if (!syncedRecord?.d1Saved && hasCloudflareD1Sync()) {
        void syncNoticeToCloudflareD1({
          id: noticeId,
          permitNumber,
          status: formData.state,
          token,
          shareUrl: syncedRecord?.shareUrl || fullShareUrl,
          formData,
          updatedAt: nowIso,
        }).catch(() => undefined);
      }

      if (!editingTarget) {
        hasSavedNewDraftRef.current = true;
      }
      setGeneratedNotice(true);
    },
    [editingTarget, formData, fullShareUrl, recentLinks, relativePath, token]
  );

  const copyShareUrl = useCallback(
    async (
      targetToken?: string,
      feedbackKey = "main",
      targetOrigin = PRIMARY_SHARE_ORIGIN
    ) => {
      const targetPath = `/notice-verification/${targetToken ?? token}`;
      const urlToCopy = `${targetOrigin}${targetPath}`;
      const success = await copyTextSafely(urlToCopy);
      if (success) {
        setCopiedId(feedbackKey);
      }
    },
    [token]
  );

  const loadHistoryToken = useCallback(
    (historyToken: string, target?: NoticeEditTarget | null) => {
      setFormData(noticeTokenToFormData(historyToken));
      setEditingTarget(target ?? null);
    },
    []
  );

  const removeHistoryItem = useCallback(
    (id: string, targetToken?: string) => {
      saveRecentLinks(
        recentLinks.filter(
          (item) =>
            item.id !== id && (!targetToken || item.token !== targetToken)
        )
      );
      removeCachedCloudNotice(id, targetToken);
      if (
        editingTarget &&
        (editingTarget.localItemId === id ||
          (targetToken && editingTarget.originalToken === targetToken))
      ) {
        setEditingTarget(null);
        clearPendingEditTarget();
      }
    },
    [editingTarget, recentLinks]
  );

  const clearHistory = useCallback(() => {
    saveRecentLinks([]);
  }, []);

  return {
    formData,
    token,
    relativePath,
    fullShareUrl,
    secondaryShareUrl,
    shareLinks,
    previewContent,
    showAdvanced,
    setShowAdvanced,
    copiedId,
    generatedNotice,
    editingTarget,
    setEditingTarget,
    clearEditingTarget,
    recentLinks,
    updateField,
    switchStatus,
    resetDefaults,
    saveCurrentToHistory,
    copyShareUrl,
    loadHistoryToken,
    removeHistoryItem,
    clearHistory,
  };
}
