import {
  AUTHORIZED_ADMIN_EMAIL,
  DRIVE_QUOTA_MIN_FREE_BYTES,
  GOOGLE_DRIVE_API_ENABLE_URL,
  GOOGLE_DRIVE_FOLDER_NAME,
} from "@/data/firebaseConfig";
import type {
  AdminNoticeFormData,
  DriveFolderConfig,
  DriveStorageQuota,
} from "@/types/verification";
import {
  type CachedDriveBackupPayload,
  getCachedDriveBackup,
  setCachedDriveBackup,
} from "@/utils/cloudCache";
import { buildFirestoreNoticeId } from "@/utils/firestoreNotices";

const DRIVE_ABOUT_API_URL = "https://www.googleapis.com/drive/v3/about";
const DRIVE_FILES_API_URL = "https://www.googleapis.com/drive/v3/files";
const DRIVE_UPLOAD_API_URL = "https://www.googleapis.com/upload/drive/v3/files";
const FOLDER_MIME_TYPE = "application/vnd.google-apps.folder";
export const GOOGLE_DRIVE_BACKUP_SUBFOLDER_NAME = "backup";

interface DriveFileApiRecord {
  id: string;
  name: string;
  webViewLink?: string;
  modifiedTime?: string;
  trashed?: boolean;
}

interface DriveFilesListResponse {
  files?: DriveFileApiRecord[];
  nextPageToken?: string;
}

interface DriveAboutResponse {
  storageQuota?: {
    limit?: string;
    usage?: string;
  };
  user?: {
    emailAddress?: string;
  };
}

export class DriveApiError extends Error {
  readonly status: number;
  readonly reason?: string;
  readonly enableApiUrl?: string;

  constructor(
    message: string,
    status: number,
    reason?: string,
    enableApiUrl?: string
  ) {
    super(message);
    this.name = "DriveApiError";
    this.status = status;
    this.reason = reason;
    this.enableApiUrl = enableApiUrl;
  }
}

export interface UploadedDriveNoticeFile {
  fileId: string;
  fileName: string;
  fileUrl: string;
  folderId: string;
  syncedAt: string;
}

function escapeDriveQueryValue(value: string): string {
  return value.replace(/\\/g, "\\\\").replace(/'/g, "\\'");
}

function buildFolderWebUrl(folderId: string, webViewLink?: string): string {
  if (webViewLink && /^https?:\/\//.test(webViewLink)) {
    return webViewLink;
  }
  return `https://drive.google.com/drive/folders/${folderId}`;
}

function buildFileWebUrl(fileId: string, webViewLink?: string): string {
  if (webViewLink && /^https?:\/\//.test(webViewLink)) {
    return webViewLink;
  }
  return `https://drive.google.com/file/d/${fileId}/view`;
}

/**
 * Formats byte sizes into concise readable MB/GB labels for storage quota bars.
 */
export function formatStorageBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) {
    return "0 MB";
  }

  const mb = bytes / (1024 * 1024);
  if (mb < 1024) {
    return `${mb.toFixed(1)} MB`;
  }

  const gb = mb / 1024;
  return `${gb.toFixed(2)} GB`;
}

/**
 * Determines whether a Google Drive account has exhausted or dropped below the safe free space threshold.
 */
export function isDriveQuotaExhausted(
  quota: DriveStorageQuota,
  neededBytes = 0
): boolean {
  if (quota.isUnlimited || quota.limitBytes <= 0) {
    return false;
  }

  const threshold = Math.max(DRIVE_QUOTA_MIN_FREE_BYTES, neededBytes + 64 * 1024);
  return quota.remainingBytes <= threshold;
}

async function parseDriveErrorResponse(response: Response): Promise<DriveApiError> {
  let rawText = "";
  try {
    rawText = await response.text();
  } catch {
    return new DriveApiError(
      `فشل الاتصال بـ Google Drive (HTTP ${response.status}).`,
      response.status
    );
  }

  let apiMessage = rawText;
  let reason: string | undefined;

  try {
    const parsed = JSON.parse(rawText) as {
      error?: {
        message?: string;
        errors?: Array<{ reason?: string }>;
      };
    };
    apiMessage = parsed.error?.message || rawText;
    reason = parsed.error?.errors?.[0]?.reason;
  } catch {
    // Keep raw text when response body isn't JSON.
  }

  if (response.status === 401) {
    return new DriveApiError(
      "انتهت صلاحية جلسة Google Drive. يرجى الضغط على «تجديد الاتصال» لهذا البريد.",
      401,
      "authError"
    );
  }

  if (
    response.status === 403 &&
    (reason === "storageQuotaExceeded" ||
      reason === "quotaExceeded" ||
      apiMessage.toLowerCase().includes("storage quota"))
  ) {
    return new DriveApiError(
      "امتلأت مساحة Google Drive لهذا الحساب؛ سيتم التحويل تلقائياً إلى الحساب التالي.",
      403,
      "storageQuotaExceeded"
    );
  }

  if (
    response.status === 403 &&
    (reason === "accessNotConfigured" ||
      apiMessage.includes("Drive API has not been used") ||
      apiMessage.includes("disabled"))
  ) {
    return new DriveApiError(
      "خدمة Google Drive API غير مفعّلة بعد في مشروع Google Cloud. فعّلها بنقرة واحدة ثم أعد المزامنة.",
      403,
      "accessNotConfigured",
      GOOGLE_DRIVE_API_ENABLE_URL
    );
  }

  return new DriveApiError(
    `تعذر الحفظ في Google Drive: ${apiMessage || `HTTP ${response.status}`}`,
    response.status,
    reason
  );
}

/**
 * Fetches exact Google Drive storage quota (limit, usage, and remaining free bytes) for the
 * authenticated account.
 */
export async function fetchDriveStorageQuota(
  accessToken: string
): Promise<DriveStorageQuota> {
  const params = new URLSearchParams({
    fields: "storageQuota(limit,usage),user(emailAddress)",
  });

  const res = await fetch(`${DRIVE_ABOUT_API_URL}?${params.toString()}`, {
    headers: {
      Authorization: `Bearer ${accessToken}`,
    },
  });

  if (!res.ok) {
    throw await parseDriveErrorResponse(res);
  }

  const json = (await res.json()) as DriveAboutResponse;
  const rawLimit = json.storageQuota?.limit;
  const rawUsage = json.storageQuota?.usage;
  const usageBytes = rawUsage ? Math.max(0, Number(rawUsage) || 0) : 0;

  if (!rawLimit) {
    return {
      limitBytes: 0,
      usageBytes,
      remainingBytes: Number.MAX_SAFE_INTEGER,
      isUnlimited: true,
    };
  }

  const limitBytes = Math.max(0, Number(rawLimit) || 0);
  const remainingBytes = Math.max(0, limitBytes - usageBytes);

  return {
    limitBytes,
    usageBytes,
    remainingBytes,
    isUnlimited: limitBytes === 0,
  };
}

/**
 * Ensures the dedicated `ajeer-qiwa-sa` project folder exists in a given Google Drive account,
 * creating it once if missing.
 */
export async function ensureDriveProjectFolder(
  accessToken: string,
  preferredFolderId?: string,
  ownerEmail = AUTHORIZED_ADMIN_EMAIL
): Promise<DriveFolderConfig> {
  const headers = {
    Authorization: `Bearer ${accessToken}`,
  };

  if (preferredFolderId) {
    const existingRes = await fetch(
      `${DRIVE_FILES_API_URL}/${encodeURIComponent(preferredFolderId)}?fields=id,name,webViewLink,trashed`,
      { headers }
    );
    if (existingRes.ok) {
      const existingFolder = (await existingRes.json()) as DriveFileApiRecord;
      if (existingFolder.id && !existingFolder.trashed) {
        return {
          folderId: existingFolder.id,
          folderName: existingFolder.name || GOOGLE_DRIVE_FOLDER_NAME,
          folderUrl: buildFolderWebUrl(
            existingFolder.id,
            existingFolder.webViewLink
          ),
          ownerEmail,
          updatedAt: new Date().toISOString(),
        };
      }
    } else if (existingRes.status === 401) {
      throw await parseDriveErrorResponse(existingRes);
    }
  }

  const queryValue = `name = '${escapeDriveQueryValue(GOOGLE_DRIVE_FOLDER_NAME)}' and mimeType = '${FOLDER_MIME_TYPE}' and trashed = false`;
  const searchParams = new URLSearchParams({
    q: queryValue,
    fields: "files(id,name,webViewLink)",
    spaces: "drive",
    pageSize: "5",
  });

  const listRes = await fetch(`${DRIVE_FILES_API_URL}?${searchParams.toString()}`, {
    headers,
  });

  if (!listRes.ok) {
    throw await parseDriveErrorResponse(listRes);
  }

  const listJson = (await listRes.json()) as DriveFilesListResponse;
  const matched = listJson.files?.[0];
  if (matched?.id) {
    return {
      folderId: matched.id,
      folderName: matched.name || GOOGLE_DRIVE_FOLDER_NAME,
      folderUrl: buildFolderWebUrl(matched.id, matched.webViewLink),
      ownerEmail,
      updatedAt: new Date().toISOString(),
    };
  }

  const createRes = await fetch(
    `${DRIVE_FILES_API_URL}?fields=id,name,webViewLink`,
    {
      method: "POST",
      headers: {
        ...headers,
        "Content-Type": "application/json; charset=UTF-8",
      },
      body: JSON.stringify({
        name: GOOGLE_DRIVE_FOLDER_NAME,
        mimeType: FOLDER_MIME_TYPE,
        description:
          "Ajeer Qiwa SA Verification Notice Backup Folder (ajeer-qiwa-sa-b4d2e)",
      }),
    }
  );

  if (!createRes.ok) {
    throw await parseDriveErrorResponse(createRes);
  }

  const created = (await createRes.json()) as DriveFileApiRecord;
  return {
    folderId: created.id,
    folderName: created.name || GOOGLE_DRIVE_FOLDER_NAME,
    folderUrl: buildFolderWebUrl(created.id, created.webViewLink),
    ownerEmail,
    updatedAt: new Date().toISOString(),
  };
}

/**
 * Ensures the dedicated `backup` archive subfolder exists inside the `ajeer-qiwa-sa` folder
 * so archived/deleted notice backups stay separated from active `/next/saved` listings.
 */
export async function ensureDriveBackupFolder(
  accessToken: string,
  parentFolderId: string,
  ownerEmail = AUTHORIZED_ADMIN_EMAIL
): Promise<DriveFolderConfig> {
  const headers = {
    Authorization: `Bearer ${accessToken}`,
  };

  const queryValue = `'${escapeDriveQueryValue(parentFolderId)}' in parents and name = '${GOOGLE_DRIVE_BACKUP_SUBFOLDER_NAME}' and mimeType = '${FOLDER_MIME_TYPE}' and trashed = false`;
  const searchParams = new URLSearchParams({
    q: queryValue,
    fields: "files(id,name,webViewLink)",
    spaces: "drive",
    pageSize: "5",
  });

  const listRes = await fetch(`${DRIVE_FILES_API_URL}?${searchParams.toString()}`, {
    headers,
  });

  if (!listRes.ok) {
    throw await parseDriveErrorResponse(listRes);
  }

  const listJson = (await listRes.json()) as DriveFilesListResponse;
  const matched = listJson.files?.[0];
  if (matched?.id) {
    return {
      folderId: matched.id,
      folderName: matched.name || GOOGLE_DRIVE_BACKUP_SUBFOLDER_NAME,
      folderUrl: buildFolderWebUrl(matched.id, matched.webViewLink),
      ownerEmail,
      updatedAt: new Date().toISOString(),
    };
  }

  const createRes = await fetch(
    `${DRIVE_FILES_API_URL}?fields=id,name,webViewLink`,
    {
      method: "POST",
      headers: {
        ...headers,
        "Content-Type": "application/json; charset=UTF-8",
      },
      body: JSON.stringify({
        name: GOOGLE_DRIVE_BACKUP_SUBFOLDER_NAME,
        mimeType: FOLDER_MIME_TYPE,
        parents: [parentFolderId],
        description:
          "Ajeer Verification Archive & Deleted Backup Folder (ajeer-qiwa-sa-b4d2e)",
      }),
    }
  );

  if (!createRes.ok) {
    throw await parseDriveErrorResponse(createRes);
  }

  const created = (await createRes.json()) as DriveFileApiRecord;
  return {
    folderId: created.id,
    folderName: created.name || GOOGLE_DRIVE_BACKUP_SUBFOLDER_NAME,
    folderUrl: buildFolderWebUrl(created.id, created.webViewLink),
    ownerEmail,
    updatedAt: new Date().toISOString(),
  };
}

async function upsertJsonFileInDriveFolder(params: {
  accessToken: string;
  folderId: string;
  fileName: string;
  filePayload: string;
  existingFileId?: string;
}): Promise<{ fileId: string; fileName: string; fileUrl: string }> {
  const { accessToken, folderId, fileName, filePayload, existingFileId } =
    params;

  let targetFileId = existingFileId;
  if (!targetFileId) {
    const searchQuery = `name = '${escapeDriveQueryValue(fileName)}' and '${escapeDriveQueryValue(folderId)}' in parents and trashed = false`;
    const searchParams = new URLSearchParams({
      q: searchQuery,
      fields: "files(id,name,webViewLink)",
      spaces: "drive",
      pageSize: "1",
    });

    const findRes = await fetch(
      `${DRIVE_FILES_API_URL}?${searchParams.toString()}`,
      {
        headers: {
          Authorization: `Bearer ${accessToken}`,
        },
      }
    );

    if (!findRes.ok) {
      throw await parseDriveErrorResponse(findRes);
    }

    const foundJson = (await findRes.json()) as DriveFilesListResponse;
    targetFileId = foundJson.files?.[0]?.id;
  }

  const sendUpload = async (fileIdToPatch?: string): Promise<Response> => {
    const metadata = fileIdToPatch
      ? {
          name: fileName,
          mimeType: "application/json",
        }
      : {
          name: fileName,
          mimeType: "application/json",
          parents: [folderId],
        };

    const boundary = `ajeer_drive_boundary_${Date.now()}`;
    const multipartBody =
      `--${boundary}\r\n` +
      `Content-Type: application/json; charset=UTF-8\r\n\r\n` +
      `${JSON.stringify(metadata)}\r\n` +
      `--${boundary}\r\n` +
      `Content-Type: application/json; charset=UTF-8\r\n\r\n` +
      `${filePayload}\r\n` +
      `--${boundary}--`;

    const uploadUrl = fileIdToPatch
      ? `${DRIVE_UPLOAD_API_URL}/${encodeURIComponent(fileIdToPatch)}?uploadType=multipart&fields=id,name,webViewLink`
      : `${DRIVE_UPLOAD_API_URL}?uploadType=multipart&fields=id,name,webViewLink`;

    return fetch(uploadUrl, {
      method: fileIdToPatch ? "PATCH" : "POST",
      headers: {
        Authorization: `Bearer ${accessToken}`,
        "Content-Type": `multipart/related; boundary=${boundary}`,
      },
      body: multipartBody,
    });
  };

  let uploadRes = await sendUpload(targetFileId);
  if (!uploadRes.ok && targetFileId && uploadRes.status === 404) {
    uploadRes = await sendUpload(undefined);
  }

  if (!uploadRes.ok) {
    throw await parseDriveErrorResponse(uploadRes);
  }

  const uploaded = (await uploadRes.json()) as DriveFileApiRecord;
  return {
    fileId: uploaded.id,
    fileName: uploaded.name || fileName,
    fileUrl: buildFileWebUrl(uploaded.id, uploaded.webViewLink),
  };
}

/**
 * Creates or updates a formatted JSON backup file for a saved verification notice inside
 * the `ajeer-qiwa-sa` Google Drive folder of the chosen Google account.
 */
export async function upsertNoticeInGoogleDrive(params: {
  accessToken: string;
  folderId: string;
  accountEmail: string;
  formData: AdminNoticeFormData;
  token: string;
  shareUrl: string;
  existingFileId?: string;
  noticeId?: string;
}): Promise<UploadedDriveNoticeFile> {
  const {
    accessToken,
    folderId,
    accountEmail,
    formData,
    token,
    shareUrl,
    existingFileId,
  } = params;
  const permitNumber = formData.permitNumber.trim() || "permit";
  const noticeId =
    params.noticeId?.trim() || buildFirestoreNoticeId(token, permitNumber);
  const fileName = `ajeer-${noticeId}.json`;
  const syncedAt = new Date().toISOString();

  const filePayload = JSON.stringify(
    {
      id: noticeId,
      ownerEmail: AUTHORIZED_ADMIN_EMAIL,
      driveAccountEmail: accountEmail,
      permitNumber,
      status: formData.state,
      shareUrl,
      token,
      driveFolderId: folderId,
      syncedAt,
      noticeData: formData,
    },
    null,
    2
  );

  const uploaded = await upsertJsonFileInDriveFolder({
    accessToken,
    folderId,
    fileName,
    filePayload,
    existingFileId,
  });

  return {
    fileId: uploaded.fileId,
    fileName: uploaded.fileName,
    fileUrl: uploaded.fileUrl,
    folderId,
    syncedAt,
  };
}

/**
 * Writes or updates a persistent archive backup snapshot inside `ajeer-qiwa-sa/backup/`
 * so deleted or lost records can be restored within a chosen day window.
 */
export async function archiveNoticeInDriveBackup(params: {
  accessToken: string;
  parentFolderId: string;
  accountEmail: string;
  noticeId: string;
  formData: AdminNoticeFormData;
  token: string;
  shareUrl: string;
  deletedAt?: string;
}): Promise<UploadedDriveNoticeFile> {
  const backupFolder = await ensureDriveBackupFolder(
    params.accessToken,
    params.parentFolderId,
    params.accountEmail
  );
  const permitNumber = params.formData.permitNumber.trim() || "permit";
  const nowIso = new Date().toISOString();
  const fileName = `backup-${params.noticeId}.json`;

  const filePayload = JSON.stringify(
    {
      id: params.noticeId,
      ownerEmail: AUTHORIZED_ADMIN_EMAIL,
      driveAccountEmail: params.accountEmail,
      permitNumber,
      status: params.formData.state,
      shareUrl: params.shareUrl,
      token: params.token,
      driveFolderId: params.parentFolderId,
      syncedAt: nowIso,
      archivedAt: nowIso,
      ...(params.deletedAt ? { deletedAt: params.deletedAt } : {}),
      noticeData: params.formData,
    },
    null,
    2
  );

  const uploaded = await upsertJsonFileInDriveFolder({
    accessToken: params.accessToken,
    folderId: backupFolder.folderId,
    fileName,
    filePayload,
  });

  return {
    fileId: uploaded.fileId,
    fileName: uploaded.fileName,
    fileUrl: uploaded.fileUrl,
    folderId: backupFolder.folderId,
    syncedAt: nowIso,
  };
}

export interface DriveBackupSummary {
  fileId: string;
  fileName: string;
  fileUrl: string;
  modifiedTime?: string;
}

export interface DriveBackupsPageResult {
  files: DriveBackupSummary[];
  nextPageToken?: string;
}

/**
 * Lists a single paginated slice of JSON notice backups stored inside the `ajeer-qiwa-sa` Drive folder.
 */
export async function listDriveNoticeBackupsPage(
  accessToken: string,
  folderId: string,
  pageSize = 12,
  pageToken?: string
): Promise<DriveBackupsPageResult> {
  const searchQuery = `'${escapeDriveQueryValue(folderId)}' in parents and mimeType = 'application/json' and trashed = false`;
  const params = new URLSearchParams({
    q: searchQuery,
    fields: "nextPageToken,files(id,name,webViewLink,modifiedTime)",
    spaces: "drive",
    orderBy: "modifiedTime desc",
    pageSize: String(pageSize),
  });
  if (pageToken) {
    params.set("pageToken", pageToken);
  }

  const res = await fetch(`${DRIVE_FILES_API_URL}?${params.toString()}`, {
    headers: {
      Authorization: `Bearer ${accessToken}`,
    },
  });

  if (!res.ok) {
    throw await parseDriveErrorResponse(res);
  }

  const json = (await res.json()) as DriveFilesListResponse;
  return {
    files: (json.files ?? [])
      .filter((file): file is DriveFileApiRecord => Boolean(file.id))
      .map((file) => ({
        fileId: file.id,
        fileName: file.name || "notice.json",
        fileUrl: buildFileWebUrl(file.id, file.webViewLink),
        modifiedTime: file.modifiedTime,
      })),
    nextPageToken: json.nextPageToken,
  };
}

/**
 * Lists JSON notice backup files stored inside the `ajeer-qiwa-sa` Google Drive folder.
 */
export async function listDriveNoticeBackups(
  accessToken: string,
  folderId: string
): Promise<DriveBackupSummary[]> {
  const page = await listDriveNoticeBackupsPage(accessToken, folderId, 50);
  return page.files;
}

/**
 * Looks up a saved notice backup in a Drive folder by its deterministic noticeId suffix and downloads it.
 */
export async function findNoticeBackupByNoticeIdInDrive(
  accessToken: string,
  folderId: string,
  noticeId: string
): Promise<ReturnType<typeof downloadDriveNoticeBackup>> {
  const searchQuery = `name contains '${escapeDriveQueryValue(noticeId)}' and '${escapeDriveQueryValue(folderId)}' in parents and mimeType = 'application/json' and trashed = false`;
  const params = new URLSearchParams({
    q: searchQuery,
    fields: "files(id,name,modifiedTime)",
    spaces: "drive",
    pageSize: "1",
  });

  const res = await fetch(`${DRIVE_FILES_API_URL}?${params.toString()}`, {
    headers: {
      Authorization: `Bearer ${accessToken}`,
    },
  });

  if (!res.ok) {
    return null;
  }

  const json = (await res.json()) as DriveFilesListResponse;
  const matchedFile = json.files?.[0];
  if (!matchedFile?.id) {
    return null;
  }

  const cached = getCachedDriveBackup(
    matchedFile.id,
    matchedFile.modifiedTime
  );
  if (cached) {
    return cached;
  }

  const downloaded = await downloadDriveNoticeBackup(
    accessToken,
    matchedFile.id
  );
  if (downloaded && matchedFile.modifiedTime) {
    setCachedDriveBackup(matchedFile.id, matchedFile.modifiedTime, downloaded);
  }
  return downloaded;
}

/**
 * Downloads and parses a saved notice JSON backup directly from Google Drive.
 */
export async function downloadDriveNoticeBackup(
  accessToken: string,
  fileId: string
): Promise<CachedDriveBackupPayload | null> {
  const res = await fetch(
    `${DRIVE_FILES_API_URL}/${encodeURIComponent(fileId)}?alt=media`,
    {
      headers: {
        Authorization: `Bearer ${accessToken}`,
      },
    }
  );

  if (res.status === 404) {
    return null;
  }

  if (!res.ok) {
    throw await parseDriveErrorResponse(res);
  }

  try {
    return (await res.json()) as CachedDriveBackupPayload;
  } catch {
    return null;
  }
}

/**
 * Permanently deletes a saved notice file from Google Drive (ignoring 404 if already removed).
 */
export async function deleteNoticeInGoogleDrive(
  accessToken: string,
  fileId: string
): Promise<void> {
  const res = await fetch(
    `${DRIVE_FILES_API_URL}/${encodeURIComponent(fileId)}`,
    {
      method: "DELETE",
      headers: {
        Authorization: `Bearer ${accessToken}`,
      },
    }
  );

  if (res.status === 404) {
    return;
  }

  if (!res.ok) {
    throw await parseDriveErrorResponse(res);
  }
}
