import type { User } from "firebase/auth";
import {
  APPS_SCRIPT_DRIVE_BRIDGE_URL,
  AUTHORIZED_ADMIN_EMAIL,
  GOOGLE_DRIVE_FOLDER_NAME,
} from "@/data/firebaseConfig";
import type {
  AdminNoticeFormData,
  SyncedNoticeRecord,
} from "@/types/verification";
import type { CachedDriveBackupPayload } from "@/utils/cloudCache";

export interface AppsScriptStatusResponse {
  ok: boolean;
  email: string;
  folderId: string;
  folderName: string;
  folderUrl: string;
  storageLimitBytes: number;
  storageUsageBytes: number;
}

export interface AppsScriptSaveResponse {
  ok: boolean;
  fileId: string;
  fileName: string;
  fileUrl: string;
  folderId: string;
  folderName: string;
  folderUrl: string;
  accountEmail: string;
  syncedAt: string;
  tursoSaved: boolean;
  storageLimitBytes: number;
  storageUsageBytes: number;
}

export interface AppsScriptBackupItem {
  fileId: string;
  fileName: string;
  fileUrl: string;
  folderId: string;
  backup: CachedDriveBackupPayload;
}

export interface AppsScriptListPageResponse {
  ok: boolean;
  items: AppsScriptBackupItem[];
  hasMore: boolean;
  totalCount: number;
}

export interface AppsScriptRestoreResponse {
  ok: boolean;
  restored: AppsScriptBackupItem[];
}

/**
 * Returns the configured Google Apps Script Web App bridge URL if deployed.
 */
export function getAppsScriptBridgeUrl(): string {
  return APPS_SCRIPT_DRIVE_BRIDGE_URL.trim();
}

/**
 * Indicates whether the permanent server-side Google Apps Script Drive bridge is configured.
 */
export function hasAppsScriptDriveBridge(): boolean {
  const url = getAppsScriptBridgeUrl();
  return /^https:\/\/script\.google\.com\/macros\/s\//.test(url);
}

/**
 * Publicly fetches a single notice backup JSON from Google Drive via the Apps Script Web App
 * using its deterministic `>= 16`-character `noticeId`.
 */
export async function fetchNoticeViaAppsScript(
  noticeId: string
): Promise<CachedDriveBackupPayload | null> {
  if (!hasAppsScriptDriveBridge() || noticeId.trim().length < 16) {
    return null;
  }

  try {
    const baseUrl = getAppsScriptBridgeUrl();
    const res = await fetch(
      `${baseUrl}?action=get&noticeId=${encodeURIComponent(noticeId.trim())}`,
      { method: "GET" }
    );
    if (!res.ok) {
      return null;
    }
    const json = (await res.json()) as {
      ok?: boolean;
      found?: boolean;
      payload?: CachedDriveBackupPayload;
    };
    if (!json.ok || !json.found || !json.payload?.noticeData) {
      return null;
    }
    return json.payload;
  } catch {
    return null;
  }
}

/**
 * Publicly fetches a single notice row from Turso DB via the server-side Apps Script bridge
 * using its deterministic `>= 16`-character `noticeId` or canonical share `token`.
 */
export async function fetchNoticeFromTursoViaAppsScript(
  noticeId: string,
  token?: string
): Promise<CachedDriveBackupPayload | null> {
  const cleanId = noticeId.trim();
  const cleanToken = token?.trim() || "";
  if (
    !hasAppsScriptDriveBridge() ||
    (cleanId.length < 16 && cleanToken.length < 16)
  ) {
    return null;
  }

  try {
    const baseUrl = getAppsScriptBridgeUrl();
    const qs = new URLSearchParams({ action: "tursoGet" });
    if (cleanId.length >= 16) {
      qs.set("noticeId", cleanId);
    }
    if (cleanToken.length >= 16) {
      qs.set("token", cleanToken);
    }
    const res = await fetch(`${baseUrl}?${qs.toString()}`, { method: "GET" });
    if (!res.ok) {
      return null;
    }
    const json = (await res.json()) as {
      ok?: boolean;
      found?: boolean;
      payload?: CachedDriveBackupPayload;
    };
    if (!json.ok || !json.found || !json.payload?.noticeData) {
      return null;
    }
    return json.payload;
  } catch {
    return null;
  }
}

async function callAppsScriptAdmin<T extends { ok?: boolean }>(
  user: User | null | undefined,
  body: Record<string, unknown>
): Promise<T | null> {
  if (!hasAppsScriptDriveBridge()) {
    return null;
  }

  try {
    const idToken = user
      ? await user.getIdToken().catch(() => undefined)
      : undefined;
    const res = await fetch(getAppsScriptBridgeUrl(), {
      method: "POST",
      headers: {
        // Use text/plain to keep CORS a simple request with Google Apps Script Web Apps.
        "Content-Type": "text/plain;charset=utf-8",
      },
      body: JSON.stringify(
        idToken
          ? {
              ...body,
              idToken,
            }
          : body
      ),
    });

    if (!res.ok) {
      return null;
    }

    const parsed = (await res.json()) as T;
    if (!parsed?.ok) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

/**
 * Checks permanent Drive folder and quota status through the authenticated Apps Script bridge.
 */
export async function getAppsScriptDriveStatus(
  user: User | null
): Promise<AppsScriptStatusResponse | null> {
  const res = await callAppsScriptAdmin<Partial<AppsScriptStatusResponse>>(
    user,
    { action: "status" }
  );
  if (!res?.folderId) {
    return null;
  }
  return {
    ok: true,
    email: res.email || AUTHORIZED_ADMIN_EMAIL,
    folderId: res.folderId,
    folderName: res.folderName || GOOGLE_DRIVE_FOLDER_NAME,
    folderUrl:
      res.folderUrl || `https://drive.google.com/drive/folders/${res.folderId}`,
    storageLimitBytes: Number(res.storageLimitBytes) || 0,
    storageUsageBytes: Number(res.storageUsageBytes) || 0,
  };
}

/**
 * Saves or updates a verification notice + backup archive permanently in Google Drive
 * via Google Apps Script using the signed-in admin Firebase ID token.
 */
export async function saveNoticeViaAppsScript(
  user: User | null,
  params: {
    noticeId: string;
    formData: AdminNoticeFormData;
    token: string;
    shareUrl: string;
    driveFileId?: string;
  }
): Promise<AppsScriptSaveResponse | null> {
  const res = await callAppsScriptAdmin<Partial<AppsScriptSaveResponse>>(
    user,
    {
      action: "save",
      noticeId: params.noticeId,
      formData: params.formData,
      token: params.token,
      shareUrl: params.shareUrl,
      ...(params.driveFileId ? { driveFileId: params.driveFileId } : {}),
    }
  );
  if (!res?.fileId || !res.folderId) {
    return null;
  }
  return {
    ok: true,
    fileId: res.fileId,
    fileName: res.fileName || `ajeer-${params.noticeId}.json`,
    fileUrl: res.fileUrl || `https://drive.google.com/file/d/${res.fileId}/view`,
    folderId: res.folderId,
    folderName: res.folderName || GOOGLE_DRIVE_FOLDER_NAME,
    folderUrl:
      res.folderUrl || `https://drive.google.com/drive/folders/${res.folderId}`,
    accountEmail: res.accountEmail || AUTHORIZED_ADMIN_EMAIL,
    syncedAt: res.syncedAt || new Date().toISOString(),
    tursoSaved: Boolean(res.tursoSaved),
    storageLimitBytes: Number(res.storageLimitBytes) || 0,
    storageUsageBytes: Number(res.storageUsageBytes) || 0,
  };
}

/**
 * Deletes an active notice file in Google Drive while preserving its archive backup in `backup/`.
 */
export async function deleteNoticeViaAppsScript(
  user: User | null,
  params: {
    noticeId: string;
    driveFileId?: string;
    archiveRecord?: {
      permitNumber: string;
      token: string;
      shareUrl: string;
      syncedAt?: string;
      formData: AdminNoticeFormData;
    };
  }
): Promise<boolean> {
  const res = await callAppsScriptAdmin<{ ok?: boolean }>(user, {
    action: "delete",
    noticeId: params.noticeId,
    driveFileId: params.driveFileId || "",
    archiveRecord: params.archiveRecord,
  });
  return Boolean(res?.ok);
}

/**
 * Loads one paginated page of Drive notice records through the permanent Apps Script bridge.
 */
export async function listDrivePageViaAppsScript(
  user: User | null,
  offset = 0,
  pageSize = 12
): Promise<AppsScriptListPageResponse | null> {
  const res = await callAppsScriptAdmin<Partial<AppsScriptListPageResponse>>(
    user,
    {
      action: "listPage",
      offset,
      pageSize,
    }
  );
  if (!res || !Array.isArray(res.items)) {
    return null;
  }
  return {
    ok: true,
    items: res.items,
    hasMore: Boolean(res.hasMore),
    totalCount: Number(res.totalCount) || res.items.length,
  };
}

/**
 * Restores archived Drive backups modified within the chosen `days` window server-side.
 */
export async function restoreBackupDaysViaAppsScript(
  user: User | null,
  days: number
): Promise<AppsScriptRestoreResponse | null> {
  const res = await callAppsScriptAdmin<Partial<AppsScriptRestoreResponse>>(
    user,
    {
      action: "restoreDays",
      days,
    }
  );
  if (!res || !Array.isArray(res.restored)) {
    return null;
  }
  return {
    ok: true,
    restored: res.restored,
  };
}

/**
 * Saves or updates a single notice record in Turso DB via the authenticated Apps Script bridge.
 */
export async function saveNoticeToTursoViaAppsScript(
  user: User | null,
  params: {
    noticeId: string;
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
): Promise<boolean> {
  const res = await callAppsScriptAdmin<{ ok?: boolean }>(user, {
    action: "tursoSave",
    ...params,
  });
  return Boolean(res?.ok);
}

/**
 * Upserts a batch of notice records into Turso DB via the authenticated Apps Script bridge.
 */
export async function syncBatchToTursoViaAppsScript(
  user: User | null,
  records: readonly SyncedNoticeRecord[]
): Promise<number> {
  if (records.length === 0) {
    return 0;
  }

  let totalSynced = 0;
  for (let i = 0; i < records.length; i += 40) {
    const chunk = records.slice(i, i + 40).map((rec) => ({
      noticeId: rec.id,
      permitNumber: rec.permitNumber,
      status: rec.status,
      token: rec.token,
      shareUrl: rec.shareUrl,
      formData: rec.form,
      driveFileId: rec.driveFileId || "",
      driveFolderId: rec.driveFolderId || "",
      driveFileUrl: rec.driveFileUrl || "",
      driveFileName: rec.driveFileName || "",
      driveAccountEmail: rec.driveAccountEmail || "",
      syncedAt: rec.syncedAt || rec.updatedAt,
      createdAt: rec.createdAt,
      updatedAt: rec.updatedAt,
    }));

    const res = await callAppsScriptAdmin<{ ok?: boolean; syncedCount?: number }>(
      user,
      {
        action: "tursoUpsertBatch",
        records: chunk,
      }
    );
    if (res?.ok && typeof res.syncedCount === "number") {
      totalSynced += res.syncedCount;
    }
  }
  return totalSynced;
}

/**
 * Lists one paginated slice of saved notices from Turso DB via the authenticated Apps Script bridge.
 */
export async function listTursoPageViaAppsScript(
  user: User | null,
  offset = 0,
  pageSize = 12
): Promise<{ items: CachedDriveBackupPayload[]; hasMore: boolean } | null> {
  const res = await callAppsScriptAdmin<{
    ok?: boolean;
    items?: CachedDriveBackupPayload[];
    hasMore?: boolean;
  }>(user, {
    action: "tursoListPage",
    offset,
    pageSize,
  });
  if (!res || !Array.isArray(res.items)) {
    return null;
  }
  return {
    items: res.items,
    hasMore: Boolean(res.hasMore),
  };
}
