"use client";

import {
  useCallback,
  useEffect,
  useMemo,
  useState,
  useSyncExternalStore,
} from "react";
import {
  ADMIN_RECENT_STORAGE_KEY,
  DEFAULT_ADMIN_FORM_DATA,
  INVALID_PRESET_TEXT,
  VALID_PRESET_TEXT,
} from "@/data/adminData";
import type {
  AdminNoticeFormData,
  AdminRecentLinkItem,
  NoticeEditTarget,
  VerificationResultState,
} from "@/types/verification";
import {
  encodeAdminNoticeToken,
  noticeTokenToFormData,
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

function subscribeNoop(): () => void {
  return () => {};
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
    () => readPendingEditTarget(initialToken)
  );

  const origin = useSyncExternalStore(
    subscribeNoop,
    getClientOriginSnapshot,
    getServerOriginSnapshot
  );
  const recentLinks = useSyncExternalStore(
    subscribeHistory,
    getRecentLinksSnapshot,
    getServerHistorySnapshot
  );

  const token = useMemo(
    () => encodeAdminNoticeToken(formData, editingTarget?.cloudNoticeId),
    [editingTarget?.cloudNoticeId, formData]
  );
  const relativePath = `/notice-verification/${token}`;
  const fullShareUrl = origin ? `${origin}${relativePath}` : relativePath;

  const previewContent = useMemo(
    () => buildVerificationContentFromForm(formData),
    [formData]
  );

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
      setFormData((prev) => ({
        ...prev,
        [field]: value,
      }));
    },
    []
  );

  const switchStatus = useCallback((nextState: VerificationResultState) => {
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
  }, []);

  const resetDefaults = useCallback(() => {
    setFormData({ ...DEFAULT_ADMIN_FORM_DATA });
    setEditingTarget(null);
    clearPendingEditTarget();
  }, []);

  const clearEditingTarget = useCallback(() => {
    setEditingTarget(null);
    clearPendingEditTarget();
  }, []);

  const saveCurrentToHistory = useCallback(() => {
    const nextItem: AdminRecentLinkItem = {
      id: editingTarget?.localItemId ?? `${Date.now()}`,
      token,
      permitNumber: formData.permitNumber || "-",
      workerName: formData.workerName || "-",
      state: formData.state,
      createdAtIso: new Date().toISOString(),
    };

    const deduped = recentLinks.filter(
      (item) =>
        item.token !== token &&
        item.id !== editingTarget?.localItemId &&
        item.token !== editingTarget?.originalToken
    );
    saveRecentLinks([nextItem, ...deduped].slice(0, 12));
    setGeneratedNotice(true);
  }, [
    editingTarget?.localItemId,
    editingTarget?.originalToken,
    formData.permitNumber,
    formData.state,
    formData.workerName,
    recentLinks,
    token,
  ]);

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
