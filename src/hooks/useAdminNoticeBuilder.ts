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
  ADMIN_RECENT_STORAGE_KEY,
  DEFAULT_ADMIN_FORM_DATA,
  INVALID_PRESET_TEXT,
  VALID_PRESET_TEXT,
} from "@/data/adminData";
import { AUTHORIZED_ADMIN_EMAIL } from "@/data/firebaseConfig";
import type {
  AdminNoticeFormData,
  AdminRecentLinkItem,
  NoticeEditTarget,
  SyncedNoticeRecord,
  VerificationResultState,
} from "@/types/verification";
import {
  loadCachedCloudNotices,
  loadCachedDriveAccounts,
  removeCachedCloudNotice,
  removePendingDeleteRecord,
  saveCachedCloudNotices,
  upsertLocalBackupArchive,
} from "@/utils/cloudCache";
import { listActiveDriveSessionEntries } from "@/utils/firebase";
import {
  buildFirestoreNoticeId,
  fetchSingleNoticeByIdFromFirestore,
  fetchSingleNoticeByTokenFromFirestore,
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
import { buildVerificationContentFromForm } from "@/utils/verificationBuilder";

const EMPTY_RECENT_LINKS: AdminRecentLinkItem[] = [];
const PENDING_EDIT_TARGET_KEY = "ajeer_pending_edit_target_v1";
const historyListeners = new Set<() => void>();

/**
 * Persists an edit target in sessionStorage for cross-route editing from `/next/saved` to `/next`.
 */
export function savePendingEditTarget(target: NoticeEditTarget): void {
  if (typeof window === "undefined") {
    return;
  }

  try {
    window.sessionStorage.setItem(
      PENDING_EDIT_TARGET_KEY,
      JSON.stringify(target)
    );
  } catch {
    // Ignore storage quota restrictions cleanly.
  }
}

/**
 * Reads a matching pending edit target when opening `/notice-verification/<token>/next`.
 */
export function readPendingEditTarget(
  token?: string
): NoticeEditTarget | null {
  if (typeof window === "undefined" || !token) {
    return null;
  }

  try {
    const raw = window.sessionStorage.getItem(PENDING_EDIT_TARGET_KEY);
    if (!raw) {
      return null;
    }
    const parsed = JSON.parse(raw) as NoticeEditTarget;
    if (parsed && parsed.originalToken === token) {
      return parsed;
    }
    return null;
  } catch {
    return null;
  }
}

/**
 * Clears any pending cross-route edit target from sessionStorage.
 */
export function clearPendingEditTarget(): void {
  if (typeof window === "undefined") {
    return;
  }

  try {
    window.sessionStorage.removeItem(PENDING_EDIT_TARGET_KEY);
  } catch {
    // Ignore cleanup errors.
  }
}

let cachedRawHistory: string | null = null;
let cachedParsedHistory: AdminRecentLinkItem[] = EMPTY_RECENT_LINKS;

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
  if (typeof window === "undefined") {
    return EMPTY_RECENT_LINKS;
  }

  try {
    const raw = window.localStorage.getItem(ADMIN_RECENT_STORAGE_KEY);
    if (!raw) {
      cachedRawHistory = null;
      cachedParsedHistory = EMPTY_RECENT_LINKS;
      return EMPTY_RECENT_LINKS;
    }

    if (raw === cachedRawHistory) {
      return cachedParsedHistory;
    }

    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) {
      return EMPTY_RECENT_LINKS;
    }

    cachedRawHistory = raw;
    cachedParsedHistory = parsed.filter(
      (item): item is AdminRecentLinkItem =>
        Boolean(item) &&
        typeof item === "object" &&
        typeof item.token === "string" &&
        typeof item.permitNumber === "string"
    );
    return cachedParsedHistory;
  } catch {
    return EMPTY_RECENT_LINKS;
  }
}

function getServerHistorySnapshot(): AdminRecentLinkItem[] {
  return EMPTY_RECENT_LINKS;
}

function saveRecentLinks(items: AdminRecentLinkItem[]): void {
  if (typeof window === "undefined") {
    return;
  }

  try {
    const serialized = JSON.stringify(items);
    window.localStorage.setItem(ADMIN_RECENT_STORAGE_KEY, serialized);
    cachedRawHistory = serialized;
    cachedParsedHistory = items;
    notifyHistoryListeners();
  } catch {
    // Ignore storage quota errors cleanly.
  }
}

function getClientOriginSnapshot(): string {
  if (typeof window === "undefined") {
    return "";
  }
  return window.location.origin;
}

function getServerOriginSnapshot(): string {
  return "";
}

const DEFAULT_SESSION_IAT = 1791794057;
const iatListeners = new Set<() => void>();
let currentClientSessionIat: number | null = null;

function subscribeNoop(): () => void {
  return () => {};
}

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
  const userEditedRef = useRef<boolean>(false);
  const hasSavedNewDraftRef = useRef<boolean>(false);

  const origin = useSyncExternalStore(
    subscribeNoop,
    getClientOriginSnapshot,
    getServerOriginSnapshot
  );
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

  const editingTargetIat = editingTarget?.originalToken
    ? parseNoticeToken(editingTarget.originalToken).iat
    : undefined;
  const activeIat = editingTarget
    ? (editingTargetIat ?? initialDecoded?.iat ?? sessionIat)
    : (initialDecoded?.iat ?? sessionIat);

  const token = useMemo(
    () => encodeAdminNoticeToken(formData, activeIat),
    [activeIat, formData]
  );
  const relativePath = `/notice-verification/${token}`;
  const fullShareUrl = origin ? `${origin}${relativePath}` : relativePath;

  const previewContent = useMemo(
    () => buildVerificationContentFromForm(formData),
    [formData]
  );

  useEffect(() => {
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

    const cached = loadCachedCloudNotices().find(
      (item) => item.id === targetNoticeId || item.token === initialToken
    );
    if (cached?.form) {
      void Promise.resolve(cached.form).then((cachedForm) => {
        if (!cancelled && !userEditedRef.current) {
          setFormData(cachedForm);
        }
      });
    }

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

    void (async () => {
      for (const candidateId of candidateIds) {
        const record = await fetchSingleNoticeByIdFromFirestore(candidateId);
        if (record?.form && !cancelled && !userEditedRef.current) {
          setFormData(record.form);
          return;
        }
      }
      const byToken = await fetchSingleNoticeByTokenFromFirestore(initialToken);
      if (byToken?.form && !cancelled && !userEditedRef.current) {
        setFormData(byToken.form);
      }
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
        }
      })().catch(() => undefined);

      if (targetNoticeId.length >= 16) {
        void (async () => {
          for (const candidateId of candidateIds) {
            const backup = await fetchNoticeViaAppsScript(candidateId);
            if (backup?.noticeData && !cancelled && !userEditedRef.current) {
              setFormData(backup.noticeData);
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
    bumpClientSessionIat();
    setFormData({ ...DEFAULT_ADMIN_FORM_DATA });
    setEditingTarget(null);
    clearPendingEditTarget();
  }, []);

  const clearEditingTarget = useCallback(() => {
    userEditedRef.current = false;
    hasSavedNewDraftRef.current = false;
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

      if (!editingTarget) {
        hasSavedNewDraftRef.current = true;
      }
      setGeneratedNotice(true);
    },
    [editingTarget, formData, recentLinks, relativePath, token]
  );

  const copyShareUrl = useCallback(
    async (targetToken?: string, feedbackKey = "main") => {
      const targetPath = `/notice-verification/${targetToken ?? token}`;
      const urlToCopy = origin ? `${origin}${targetPath}` : targetPath;
      const success = await copyTextSafely(urlToCopy);
      if (success) {
        setCopiedId(feedbackKey);
      }
    },
    [origin, token]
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
