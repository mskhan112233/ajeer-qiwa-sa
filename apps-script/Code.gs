const FIREBASE_PROJECT_ID = "ajeer-qiwa-sa-b4d2e";
const FIREBASE_API_KEY = "AIzaSyC88ycWLIjyYeXVmfOtq5ulbBgxEgBm_bc";
const AUTHORIZED_ADMIN_EMAIL = "ajeerqiwaksa9102@gmail.com";
const ROOT_FOLDER_NAME = "ajeer-qiwa-sa";
const BACKUP_FOLDER_NAME = "backup";
const PROP_ROOT_FOLDER_ID = "AJEER_ROOT_FOLDER_ID";
const PROP_BACKUP_FOLDER_ID = "AJEER_BACKUP_FOLDER_ID";

function jsonOutput_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(
    ContentService.MimeType.JSON
  );
}

function decodeJwtPayload_(jwt) {
  if (typeof jwt !== "string") {
    return null;
  }
  const parts = jwt.split(".");
  if (parts.length !== 3) {
    return null;
  }
  try {
    const rawBytes = Utilities.base64DecodeWebSafe(parts[1]);
    const text = Utilities.newBlob(rawBytes).getDataAsString("UTF-8");
    const parsed = JSON.parse(text);
    return parsed && typeof parsed === "object" ? parsed : null;
  } catch (err) {
    return null;
  }
}

function verifyAdminFirebaseToken_(idToken) {
  const payload = decodeJwtPayload_(idToken);
  if (!payload) {
    throw new Error("Invalid Firebase ID token format.");
  }

  const expectedIssuer = "https://securetoken.google.com/" + FIREBASE_PROJECT_ID;
  if (
    payload.aud !== FIREBASE_PROJECT_ID ||
    payload.iss !== expectedIssuer ||
    Number(payload.exp || 0) * 1000 <= Date.now()
  ) {
    throw new Error("Expired or mismatched Firebase token.");
  }

  const res = UrlFetchApp.fetch(
    "https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=" +
      encodeURIComponent(FIREBASE_API_KEY),
    {
      method: "post",
      contentType: "application/json",
      payload: JSON.stringify({ idToken: idToken }),
      muteHttpExceptions: true,
    }
  );

  if (res.getResponseCode() !== 200) {
    throw new Error("Firebase token verification failed.");
  }

  const data = JSON.parse(res.getContentText() || "{}");
  const user = data && Array.isArray(data.users) ? data.users[0] : null;
  const email = user && user.email ? String(user.email).trim().toLowerCase() : "";
  if (!user || !user.emailVerified || email !== AUTHORIZED_ADMIN_EMAIL) {
    throw new Error("Unauthorized admin email.");
  }

  return email;
}

function getOrCreateRootFolder_() {
  const props = PropertiesService.getScriptProperties();
  const savedId = props.getProperty(PROP_ROOT_FOLDER_ID);
  if (savedId) {
    try {
      const existing = DriveApp.getFolderById(savedId);
      if (existing && !existing.isTrashed()) {
        return existing;
      }
    } catch (err) {
      // Fall through to folder search by name.
    }
  }

  const matches = DriveApp.getFoldersByName(ROOT_FOLDER_NAME);
  while (matches.hasNext()) {
    const folder = matches.next();
    if (!folder.isTrashed()) {
      props.setProperty(PROP_ROOT_FOLDER_ID, folder.getId());
      return folder;
    }
  }

  const created = DriveApp.createFolder(ROOT_FOLDER_NAME);
  props.setProperty(PROP_ROOT_FOLDER_ID, created.getId());
  return created;
}

function getOrCreateBackupFolder_(rootFolder) {
  const props = PropertiesService.getScriptProperties();
  const savedId = props.getProperty(PROP_BACKUP_FOLDER_ID);
  if (savedId) {
    try {
      const existing = DriveApp.getFolderById(savedId);
      if (existing && !existing.isTrashed()) {
        return existing;
      }
    } catch (err) {
      // Fall through to child folder lookup.
    }
  }

  const matches = rootFolder.getFoldersByName(BACKUP_FOLDER_NAME);
  while (matches.hasNext()) {
    const folder = matches.next();
    if (!folder.isTrashed()) {
      props.setProperty(PROP_BACKUP_FOLDER_ID, folder.getId());
      return folder;
    }
  }

  const created = rootFolder.createFolder(BACKUP_FOLDER_NAME);
  props.setProperty(PROP_BACKUP_FOLDER_ID, created.getId());
  return created;
}

function upsertJsonFileInFolder_(folder, fileName, jsonObject) {
  const content = JSON.stringify(jsonObject, null, 2);
  const files = folder.getFilesByName(fileName);
  let targetFile = null;
  while (files.hasNext()) {
    const candidate = files.next();
    if (!candidate.isTrashed()) {
      targetFile = candidate;
      break;
    }
  }

  if (targetFile) {
    targetFile.setContent(content);
  } else {
    targetFile = folder.createFile(fileName, content, "application/json");
  }

  const fileId = targetFile.getId();
  return {
    fileId: fileId,
    fileName: targetFile.getName(),
    fileUrl: "https://drive.google.com/file/d/" + fileId + "/view",
  };
}

function readJsonFile_(file) {
  try {
    const text = file.getBlob().getDataAsString("UTF-8");
    const parsed = JSON.parse(text);
    return parsed && typeof parsed === "object" ? parsed : null;
  } catch (err) {
    return null;
  }
}

function getDriveQuotaInfo_() {
  try {
    const limit = Number(DriveApp.getStorageLimit()) || 0;
    const usage = Number(DriveApp.getStorageUsed()) || 0;
    return {
      storageLimitBytes: limit > 0 ? limit : 0,
      storageUsageBytes: usage > 0 ? usage : 0,
    };
  } catch (err) {
    return {
      storageLimitBytes: 0,
      storageUsageBytes: 0,
    };
  }
}

function findNonTrashedFileByName_(folder, fileName) {
  const files = folder.getFilesByName(fileName);
  while (files.hasNext()) {
    const file = files.next();
    if (!file.isTrashed()) {
      return file;
    }
  }
  return null;
}

function doGet(e) {
  const params = (e && e.parameter) || {};
  const action = String(params.action || "").trim();

  if (action === "health") {
    return jsonOutput_({
      ok: true,
      service: "ajeer-drive-bridge",
      email: AUTHORIZED_ADMIN_EMAIL,
    });
  }

  if (action === "get") {
    const noticeId = String(params.noticeId || "").trim();
    if (!/^[a-zA-Z0-9_-]{16,64}$/.test(noticeId)) {
      return jsonOutput_({ ok: true, found: false });
    }

    const rootFolder = getOrCreateRootFolder_();
    const file = findNonTrashedFileByName_(
      rootFolder,
      "ajeer-" + noticeId + ".json"
    );
    if (!file) {
      return jsonOutput_({ ok: true, found: false });
    }

    const payload = readJsonFile_(file);
    if (!payload) {
      return jsonOutput_({ ok: true, found: false });
    }

    return jsonOutput_({
      ok: true,
      found: true,
      fileId: file.getId(),
      fileUrl: "https://drive.google.com/file/d/" + file.getId() + "/view",
      payload: payload,
    });
  }

  return jsonOutput_({ ok: false, error: "Unsupported GET action." });
}

function doPost(e) {
  try {
    const raw = (e && e.postData && e.postData.contents) || "{}";
    const body = JSON.parse(raw);
    const adminEmail = verifyAdminFirebaseToken_(body.idToken);
    const action = String(body.action || "").trim();
    const rootFolder = getOrCreateRootFolder_();
    const rootFolderId = rootFolder.getId();
    const rootFolderUrl = "https://drive.google.com/drive/folders/" + rootFolderId;

    if (action === "status") {
      const quota = getDriveQuotaInfo_();
      return jsonOutput_({
        ok: true,
        email: adminEmail,
        folderId: rootFolderId,
        folderName: rootFolder.getName() || ROOT_FOLDER_NAME,
        folderUrl: rootFolderUrl,
        storageLimitBytes: quota.storageLimitBytes,
        storageUsageBytes: quota.storageUsageBytes,
      });
    }

    if (action === "save") {
      const noticeId = String(body.noticeId || "").trim();
      if (!/^[a-zA-Z0-9_-]{1,64}$/.test(noticeId)) {
        return jsonOutput_({ ok: false, error: "Invalid noticeId." });
      }

      const formData = body.formData || {};
      const token = String(body.token || "");
      const shareUrl = String(body.shareUrl || "");
      const permitNumber =
        String((formData && formData.permitNumber) || "").trim() || "permit";
      const nowIso = new Date().toISOString();

      const activePayload = {
        id: noticeId,
        ownerEmail: AUTHORIZED_ADMIN_EMAIL,
        driveAccountEmail: adminEmail,
        permitNumber: permitNumber,
        status: formData.state === "invalid" ? "invalid" : "valid",
        shareUrl: shareUrl,
        token: token,
        driveFolderId: rootFolderId,
        syncedAt: nowIso,
        noticeData: formData,
      };

      const uploaded = upsertJsonFileInFolder_(
        rootFolder,
        "ajeer-" + noticeId + ".json",
        activePayload
      );

      const backupFolder = getOrCreateBackupFolder_(rootFolder);
      upsertJsonFileInFolder_(
        backupFolder,
        "backup-" + noticeId + ".json",
        Object.assign({}, activePayload, { archivedAt: nowIso })
      );

      const quota = getDriveQuotaInfo_();
      return jsonOutput_({
        ok: true,
        fileId: uploaded.fileId,
        fileName: uploaded.fileName,
        fileUrl: uploaded.fileUrl,
        folderId: rootFolderId,
        folderName: rootFolder.getName() || ROOT_FOLDER_NAME,
        folderUrl: rootFolderUrl,
        accountEmail: adminEmail,
        syncedAt: nowIso,
        storageLimitBytes: quota.storageLimitBytes,
        storageUsageBytes: quota.storageUsageBytes,
      });
    }

    if (action === "delete") {
      const noticeId = String(body.noticeId || "").trim();
      const driveFileId = String(body.driveFileId || "").trim();
      const deletedAt = new Date().toISOString();

      if (body.archiveRecord && body.archiveRecord.token && body.archiveRecord.formData) {
        const backupFolder = getOrCreateBackupFolder_(rootFolder);
        upsertJsonFileInFolder_(backupFolder, "backup-" + noticeId + ".json", {
          id: noticeId,
          ownerEmail: AUTHORIZED_ADMIN_EMAIL,
          driveAccountEmail: adminEmail,
          permitNumber:
            String(body.archiveRecord.permitNumber || "").trim() || "permit",
          status:
            body.archiveRecord.formData.state === "invalid"
              ? "invalid"
              : "valid",
          shareUrl: String(body.archiveRecord.shareUrl || ""),
          token: String(body.archiveRecord.token || ""),
          driveFolderId: rootFolderId,
          syncedAt: String(body.archiveRecord.syncedAt || deletedAt),
          archivedAt: deletedAt,
          deletedAt: deletedAt,
          noticeData: body.archiveRecord.formData,
        });
      }

      if (driveFileId) {
        try {
          const targetById = DriveApp.getFileById(driveFileId);
          const parents = targetById.getParents();
          let insideRoot = false;
          while (parents.hasNext()) {
            if (parents.next().getId() === rootFolderId) {
              insideRoot = true;
              break;
            }
          }
          if (insideRoot) {
            targetById.setTrashed(true);
          }
        } catch (err) {
          // Ignore missing ID and also check by deterministic filename.
        }
      }

      if (noticeId) {
        const namedFile = findNonTrashedFileByName_(
          rootFolder,
          "ajeer-" + noticeId + ".json"
        );
        if (namedFile) {
          namedFile.setTrashed(true);
        }
      }

      return jsonOutput_({ ok: true });
    }

    if (action === "listPage") {
      const offset = Math.max(0, Number(body.offset || 0));
      const pageSize = Math.max(1, Math.min(25, Number(body.pageSize || 12)));
      const iter = rootFolder.getFilesByType("application/json");
      const entries = [];
      while (iter.hasNext()) {
        const file = iter.next();
        if (!file.isTrashed() && file.getName().indexOf("ajeer-") === 0) {
          entries.push(file);
        }
      }

      entries.sort(function (a, b) {
        return b.getLastUpdated().getTime() - a.getLastUpdated().getTime();
      });

      const slice = entries.slice(offset, offset + pageSize);
      const items = [];
      for (var i = 0; i < slice.length; i += 1) {
        const file = slice[i];
        const parsed = readJsonFile_(file);
        if (parsed && parsed.token && parsed.noticeData) {
          items.push({
            fileId: file.getId(),
            fileName: file.getName(),
            fileUrl: "https://drive.google.com/file/d/" + file.getId() + "/view",
            folderId: rootFolderId,
            backup: parsed,
          });
        }
      }

      return jsonOutput_({
        ok: true,
        items: items,
        hasMore: offset + slice.length < entries.length,
        totalCount: entries.length,
      });
    }

    if (action === "restoreDays") {
      const days = Math.max(1, Math.min(3650, Math.floor(Number(body.days || 7))));
      const cutoffMs = Date.now() - days * 24 * 60 * 60 * 1000;
      const backupFolder = getOrCreateBackupFolder_(rootFolder);
      const iter = backupFolder.getFilesByType("application/json");
      const restored = [];

      while (iter.hasNext()) {
        const file = iter.next();
        if (file.isTrashed()) {
          continue;
        }
        const parsed = readJsonFile_(file);
        if (!parsed || !parsed.token || !parsed.noticeData) {
          continue;
        }
        const timestampIso =
          parsed.deletedAt ||
          parsed.archivedAt ||
          parsed.syncedAt ||
          file.getLastUpdated().toISOString();
        const tsMs = Date.parse(timestampIso);
        const withinWindow = !isNaN(tsMs) ? tsMs >= cutoffMs : true;
        if (!withinWindow) {
          continue;
        }

        const noticeId = String(parsed.id || "").trim();
        if (!noticeId) {
          continue;
        }

        const nowIso = new Date().toISOString();
        const activePayload = {
          id: noticeId,
          ownerEmail: AUTHORIZED_ADMIN_EMAIL,
          driveAccountEmail: adminEmail,
          permitNumber:
            String(
              parsed.permitNumber || parsed.noticeData.permitNumber || ""
            ).trim() || "permit",
          status:
            parsed.noticeData.state === "invalid" ? "invalid" : "valid",
          shareUrl:
            String(parsed.shareUrl || "/notice-verification/" + parsed.token),
          token: String(parsed.token),
          driveFolderId: rootFolderId,
          syncedAt: nowIso,
          noticeData: parsed.noticeData,
        };

        const activeUpload = upsertJsonFileInFolder_(
          rootFolder,
          "ajeer-" + noticeId + ".json",
          activePayload
        );

        restored.push({
          fileId: activeUpload.fileId,
          fileName: activeUpload.fileName,
          fileUrl: activeUpload.fileUrl,
          folderId: rootFolderId,
          backup: activePayload,
        });
      }

      return jsonOutput_({
        ok: true,
        restored: restored,
      });
    }

    return jsonOutput_({ ok: false, error: "Unknown action." });
  } catch (err) {
    return jsonOutput_({
      ok: false,
      error: err && err.message ? String(err.message) : "Apps Script error.",
    });
  }
}
