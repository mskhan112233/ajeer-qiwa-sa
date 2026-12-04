const FIREBASE_PROJECT_ID = "ajeer-qiwa-sa-b4d2e";
const FIREBASE_API_KEY = "AIzaSyC88ycWLIjyYeXVmfOtq5ulbBgxEgBm_bc";
const AUTHORIZED_ADMIN_EMAIL = "ajeerqiwaksa9102@gmail.com";
const ROOT_FOLDER_NAME = "ajeer-qiwa-sa";
const BACKUP_FOLDER_NAME = "backup";
const PROP_ROOT_FOLDER_ID = "AJEER_ROOT_FOLDER_ID";
const PROP_BACKUP_FOLDER_ID = "AJEER_BACKUP_FOLDER_ID";
const PROP_QUOTA_CACHE = "AJEER_QUOTA_CACHE_JSON";
const PROP_TURSO_HTTP_URL = "TURSO_HTTP_URL";
const PROP_TURSO_AUTH_TOKEN = "TURSO_AUTH_TOKEN";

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

function resolveActorEmail_(idToken) {
  if (typeof idToken === "string" && idToken.trim()) {
    try {
      return verifyAdminFirebaseToken_(idToken);
    } catch (err) {
      // Allow loginless admin panel operation under the configured owner account.
    }
  }
  return AUTHORIZED_ADMIN_EMAIL;
}

function getTursoConfig_() {
  const props = PropertiesService.getScriptProperties();
  const url = String(props.getProperty(PROP_TURSO_HTTP_URL) || "").trim();
  const token = String(props.getProperty(PROP_TURSO_AUTH_TOKEN) || "").trim();
  if (!url || !token) {
    return null;
  }
  return { url: url, token: token };
}

function toHranaArg_(val) {
  if (val === null || val === undefined) {
    return { type: "null" };
  }
  if (typeof val === "number") {
    if (Number.isInteger(val)) {
      return { type: "integer", value: String(val) };
    }
    return { type: "float", value: val };
  }
  return { type: "text", value: String(val) };
}

function tursoPipeline_(stmts) {
  const cfg = getTursoConfig_();
  if (!cfg) {
    return null;
  }
  const requests = [];
  for (var i = 0; i < stmts.length; i += 1) {
    const stmt = stmts[i];
    const args = Array.isArray(stmt.args) ? stmt.args.map(toHranaArg_) : [];
    requests.push({
      type: "execute",
      stmt: {
        sql: stmt.sql,
        args: args,
      },
    });
  }
  requests.push({ type: "close" });

  const res = UrlFetchApp.fetch(cfg.url, {
    method: "post",
    contentType: "application/json",
    headers: {
      Authorization: "Bearer " + cfg.token,
    },
    payload: JSON.stringify({ requests: requests }),
    muteHttpExceptions: true,
  });

  if (res.getResponseCode() !== 200) {
    return null;
  }

  try {
    const parsed = JSON.parse(res.getContentText() || "{}");
    return parsed && Array.isArray(parsed.results) ? parsed.results : null;
  } catch (err) {
    return null;
  }
}

function buildTursoUpsertStatement_(entry) {
  const noticeId = String(entry.noticeId || entry.id || "").trim();
  const formData = entry.formData || entry.noticeData || entry.form || {};
  const permitNumber =
    String(entry.permitNumber || (formData && formData.permitNumber) || "").trim() ||
    "permit";
  const status = formData.state === "invalid" || entry.status === "invalid" ? "invalid" : "valid";
  const nowIso = new Date().toISOString();
  const createdAt = String(entry.createdAt || entry.syncedAt || nowIso);
  const updatedAt = String(entry.updatedAt || entry.syncedAt || nowIso);

  return {
    sql:
      "INSERT INTO notices (id, status, permit_number, token, share_url, owner_email, form_json, drive_file_id, drive_folder_id, drive_file_url, drive_file_name, drive_account_email, synced_at, created_at, updated_at) " +
      "VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) " +
      "ON CONFLICT(id) DO UPDATE SET " +
      "status = excluded.status, " +
      "permit_number = excluded.permit_number, " +
      "token = excluded.token, " +
      "share_url = excluded.share_url, " +
      "form_json = excluded.form_json, " +
      "drive_file_id = COALESCE(NULLIF(excluded.drive_file_id, ''), notices.drive_file_id), " +
      "drive_folder_id = COALESCE(NULLIF(excluded.drive_folder_id, ''), notices.drive_folder_id), " +
      "drive_file_url = COALESCE(NULLIF(excluded.drive_file_url, ''), notices.drive_file_url), " +
      "drive_file_name = COALESCE(NULLIF(excluded.drive_file_name, ''), notices.drive_file_name), " +
      "drive_account_email = COALESCE(NULLIF(excluded.drive_account_email, ''), notices.drive_account_email), " +
      "synced_at = COALESCE(NULLIF(excluded.synced_at, ''), notices.synced_at), " +
      "updated_at = excluded.updated_at",
    args: [
      noticeId,
      status,
      permitNumber.slice(0, 64),
      String(entry.token || ""),
      String(entry.shareUrl || ""),
      AUTHORIZED_ADMIN_EMAIL,
      JSON.stringify(formData),
      entry.driveFileId || "",
      entry.driveFolderId || "",
      entry.driveFileUrl || "",
      entry.driveFileName || "",
      entry.driveAccountEmail || "",
      entry.syncedAt || updatedAt,
      createdAt,
      updatedAt,
    ],
  };
}

function parseTursoRow_(cols, row) {
  const out = {};
  for (var i = 0; i < cols.length; i += 1) {
    const colName = cols[i] && cols[i].name ? cols[i].name : String(i);
    const cell = row[i];
    out[colName] = cell && cell.type !== "null" ? cell.value : "";
  }
  return out;
}

function tursoRowToPayload_(recordMap) {
  let formObj = null;
  try {
    formObj = JSON.parse(recordMap.form_json || "{}");
  } catch (err) {
    formObj = null;
  }
  if (!formObj || typeof formObj !== "object") {
    return null;
  }

  return {
    id: recordMap.id,
    ownerEmail: recordMap.owner_email || AUTHORIZED_ADMIN_EMAIL,
    driveAccountEmail: recordMap.drive_account_email || AUTHORIZED_ADMIN_EMAIL,
    permitNumber: recordMap.permit_number || "permit",
    status: recordMap.status === "invalid" ? "invalid" : "valid",
    shareUrl: recordMap.share_url || "",
    token: recordMap.token || "",
    driveFileId: recordMap.drive_file_id || "",
    driveFolderId: recordMap.drive_folder_id || "",
    driveFileUrl: recordMap.drive_file_url || "",
    driveFileName: recordMap.drive_file_name || "",
    syncedAt: recordMap.synced_at || recordMap.updated_at || "",
    createdAt: recordMap.created_at || "",
    updatedAt: recordMap.updated_at || "",
    noticeData: formObj,
  };
}

function fetchNoticeFromTurso_(noticeId, token) {
  const cleanId = String(noticeId || "").trim();
  const cleanToken = String(token || "").trim();
  const hasId = /^[a-zA-Z0-9_-]{16,64}$/.test(cleanId);
  const hasToken = cleanToken.length >= 16 && cleanToken.length <= 8192;

  if (!hasId && !hasToken) {
    return null;
  }

  var sql = "";
  var args = [];
  if (hasId && hasToken) {
    sql =
      "SELECT id, status, permit_number, token, share_url, owner_email, form_json, drive_file_id, drive_folder_id, drive_file_url, drive_file_name, drive_account_email, synced_at, created_at, updated_at FROM notices WHERE id = ? OR token = ? ORDER BY CASE WHEN id = ? THEN 0 ELSE 1 END, updated_at DESC LIMIT 1";
    args = [cleanId, cleanToken, cleanId];
  } else if (hasId) {
    sql =
      "SELECT id, status, permit_number, token, share_url, owner_email, form_json, drive_file_id, drive_folder_id, drive_file_url, drive_file_name, drive_account_email, synced_at, created_at, updated_at FROM notices WHERE id = ? LIMIT 1";
    args = [cleanId];
  } else {
    sql =
      "SELECT id, status, permit_number, token, share_url, owner_email, form_json, drive_file_id, drive_folder_id, drive_file_url, drive_file_name, drive_account_email, synced_at, created_at, updated_at FROM notices WHERE token = ? ORDER BY updated_at DESC LIMIT 1";
    args = [cleanToken];
  }

  const results = tursoPipeline_([{ sql: sql, args: args }]);

  if (!results || !results[0] || results[0].type !== "ok") {
    return null;
  }
  const execRes = results[0].response && results[0].response.result;
  if (!execRes || !Array.isArray(execRes.rows) || execRes.rows.length === 0) {
    return null;
  }
  const map = parseTursoRow_(execRes.cols || [], execRes.rows[0]);
  return tursoRowToPayload_(map);
}

function saveNoticeToTurso_(entry) {
  const stmt = buildTursoUpsertStatement_(entry);
  const results = tursoPipeline_([stmt]);
  return Boolean(results && results[0] && results[0].type === "ok");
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
    } catch (err) {}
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
    } catch (err) {}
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

function upsertJsonFileInFolder_(folder, fileName, jsonObject, existingFileId) {
  const content = JSON.stringify(jsonObject, null, 2);
  let targetFile = null;

  if (existingFileId) {
    try {
      const candidateById = DriveApp.getFileById(String(existingFileId));
      if (candidateById && !candidateById.isTrashed()) {
        candidateById.setContent(content);
        targetFile = candidateById;
      }
    } catch (err) {
      targetFile = null;
    }
  }

  if (!targetFile) {
    const files = folder.getFilesByName(fileName);
    const matches = [];
    while (files.hasNext()) {
      const candidate = files.next();
      if (!candidate.isTrashed()) {
        matches.push(candidate);
      }
    }

    if (matches.length > 0) {
      matches.sort(function (a, b) {
        return b.getLastUpdated().getTime() - a.getLastUpdated().getTime();
      });
      targetFile = matches[0];
      targetFile.setContent(content);
      for (var i = 1; i < matches.length; i += 1) {
        try {
          matches[i].setTrashed(true);
        } catch (err) {}
      }
    } else {
      targetFile = folder.createFile(fileName, content, "application/json");
    }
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

function getDriveQuotaInfo_(forceRefresh) {
  const props = PropertiesService.getScriptProperties();
  if (!forceRefresh) {
    try {
      const cachedRaw = props.getProperty(PROP_QUOTA_CACHE);
      if (cachedRaw) {
        const cached = JSON.parse(cachedRaw);
        if (cached && cached.cachedAt && Date.now() - Number(cached.cachedAt) < 10 * 60 * 1000) {
          return {
            storageLimitBytes: Number(cached.storageLimitBytes) || 0,
            storageUsageBytes: Number(cached.storageUsageBytes) || 0,
          };
        }
      }
    } catch (err) {}
  }

  try {
    const limit = Number(DriveApp.getStorageLimit()) || 0;
    const usage = Number(DriveApp.getStorageUsed()) || 0;
    const quota = {
      storageLimitBytes: limit > 0 ? limit : 0,
      storageUsageBytes: usage > 0 ? usage : 0,
    };
    try {
      props.setProperty(
        PROP_QUOTA_CACHE,
        JSON.stringify({
          storageLimitBytes: quota.storageLimitBytes,
          storageUsageBytes: quota.storageUsageBytes,
          cachedAt: Date.now(),
        })
      );
    } catch (err) {}
    return quota;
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
      tursoConfigured: Boolean(getTursoConfig_()),
    });
  }

  if (action === "tursoGet") {
    const noticeId = String(params.noticeId || "").trim();
    const token = String(params.token || "").trim();
    const payload = fetchNoticeFromTurso_(noticeId, token);
    if (!payload) {
      return jsonOutput_({ ok: true, found: false });
    }
    return jsonOutput_({
      ok: true,
      found: true,
      source: "turso",
      payload: payload,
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
      source: "drive",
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
    const adminEmail = resolveActorEmail_(body.idToken);
    const action = String(body.action || "").trim();

    if (action === "tursoUpsertBatch") {
      const records = Array.isArray(body.records) ? body.records.slice(0, 50) : [];
      if (records.length === 0) {
        return jsonOutput_({ ok: true, syncedCount: 0 });
      }
      const stmts = [];
      for (var r = 0; r < records.length; r += 1) {
        const rec = records[r];
        if (rec && (rec.noticeId || rec.id) && rec.token && (rec.formData || rec.form)) {
          stmts.push(buildTursoUpsertStatement_(rec));
        }
      }
      if (stmts.length === 0) {
        return jsonOutput_({ ok: true, syncedCount: 0 });
      }
      const batchRes = tursoPipeline_(stmts);
      return jsonOutput_({
        ok: Boolean(batchRes),
        syncedCount: batchRes ? stmts.length : 0,
      });
    }

    if (action === "tursoSave") {
      const noticeId = String(body.noticeId || "").trim();
      if (!/^[a-zA-Z0-9_-]{1,64}$/.test(noticeId)) {
        return jsonOutput_({ ok: false, error: "Invalid noticeId." });
      }
      const saved = saveNoticeToTurso_(body);
      return jsonOutput_({ ok: saved });
    }

    if (action === "tursoListPage") {
      const offset = Math.max(0, Number(body.offset || 0));
      const pageSize = Math.max(1, Math.min(25, Number(body.pageSize || 12)));
      const results = tursoPipeline_([
        {
          sql:
            "SELECT id, status, permit_number, token, share_url, owner_email, form_json, drive_file_id, drive_folder_id, drive_file_url, drive_file_name, drive_account_email, synced_at, created_at, updated_at FROM notices ORDER BY updated_at DESC LIMIT ? OFFSET ?",
          args: [pageSize + 1, offset],
        },
      ]);
      if (!results || !results[0] || results[0].type !== "ok") {
        return jsonOutput_({ ok: false, items: [], hasMore: false });
      }
      const execRes = results[0].response && results[0].response.result;
      const cols = (execRes && execRes.cols) || [];
      const rows = (execRes && execRes.rows) || [];
      const hasMore = rows.length > pageSize;
      const limitRows = hasMore ? rows.slice(0, pageSize) : rows;
      const items = [];
      for (var k = 0; k < limitRows.length; k += 1) {
        const mapped = parseTursoRow_(cols, limitRows[k]);
        const payload = tursoRowToPayload_(mapped);
        if (payload && payload.token && payload.noticeData) {
          items.push(payload);
        }
      }
      return jsonOutput_({
        ok: true,
        items: items,
        hasMore: hasMore,
      });
    }

    const rootFolder = getOrCreateRootFolder_();
    const rootFolderId = rootFolder.getId();
    const rootFolderUrl = "https://drive.google.com/drive/folders/" + rootFolderId;

    if (action === "status") {
      const quota = getDriveQuotaInfo_(true);
      return jsonOutput_({
        ok: true,
        email: adminEmail,
        folderId: rootFolderId,
        folderName: rootFolder.getName() || ROOT_FOLDER_NAME,
        folderUrl: rootFolderUrl,
        storageLimitBytes: quota.storageLimitBytes,
        storageUsageBytes: quota.storageUsageBytes,
        tursoConfigured: Boolean(getTursoConfig_()),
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
        createdAt: String(body.createdAt || nowIso),
        updatedAt: nowIso,
        noticeData: formData,
      };

      const uploaded = upsertJsonFileInFolder_(
        rootFolder,
        "ajeer-" + noticeId + ".json",
        activePayload,
        body.driveFileId
      );

      const backupFolder = getOrCreateBackupFolder_(rootFolder);
      upsertJsonFileInFolder_(
        backupFolder,
        "backup-" + noticeId + ".json",
        Object.assign({}, activePayload, { archivedAt: nowIso })
      );

      const tursoSaved = saveNoticeToTurso_({
        noticeId: noticeId,
        formData: formData,
        token: token,
        shareUrl: shareUrl,
        permitNumber: permitNumber,
        driveFileId: uploaded.fileId,
        driveFolderId: rootFolderId,
        driveFileUrl: uploaded.fileUrl,
        driveFileName: uploaded.fileName,
        driveAccountEmail: adminEmail,
        syncedAt: nowIso,
        createdAt: body.createdAt || nowIso,
        updatedAt: nowIso,
      });

      const quota = getDriveQuotaInfo_(false);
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
        tursoSaved: tursoSaved,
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
        } catch (err) {}
      }

      if (noticeId) {
        const namedFile = findNonTrashedFileByName_(
          rootFolder,
          "ajeer-" + noticeId + ".json"
        );
        if (namedFile) {
          namedFile.setTrashed(true);
        }
        tursoPipeline_([{ sql: "DELETE FROM notices WHERE id = ?", args: [noticeId] }]);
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
      const tursoBatch = [];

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
        const permitNum =
          String(
            parsed.permitNumber || parsed.noticeData.permitNumber || ""
          ).trim() || "permit";
        const activePayload = {
          id: noticeId,
          ownerEmail: AUTHORIZED_ADMIN_EMAIL,
          driveAccountEmail: adminEmail,
          permitNumber: permitNum,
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

        tursoBatch.push(
          buildTursoUpsertStatement_({
            noticeId: noticeId,
            formData: parsed.noticeData,
            token: String(parsed.token),
            shareUrl: activePayload.shareUrl,
            permitNumber: permitNum,
            driveFileId: activeUpload.fileId,
            driveFolderId: rootFolderId,
            driveFileUrl: activeUpload.fileUrl,
            driveFileName: activeUpload.fileName,
            driveAccountEmail: adminEmail,
            syncedAt: nowIso,
            createdAt: parsed.syncedAt || nowIso,
            updatedAt: nowIso,
          })
        );

        restored.push({
          fileId: activeUpload.fileId,
          fileName: activeUpload.fileName,
          fileUrl: activeUpload.fileUrl,
          folderId: rootFolderId,
          backup: activePayload,
        });
      }

      if (tursoBatch.length > 0) {
        tursoPipeline_(tursoBatch);
      }

      return jsonOutput_({
        ok: true,
        restored: restored,
      });
    }

    if (action === "dedupe") {
      const iter = rootFolder.getFilesByType("application/json");
      const byName = {};
      while (iter.hasNext()) {
        const file = iter.next();
        if (file.isTrashed()) {
          continue;
        }
        const name = file.getName();
        if (name.indexOf("ajeer-") !== 0) {
          continue;
        }
        if (!byName[name]) {
          byName[name] = [];
        }
        byName[name].push(file);
      }

      var trashedCount = 0;
      var uniqueCount = 0;
      for (var fileKey in byName) {
        if (!Object.prototype.hasOwnProperty.call(byName, fileKey)) {
          continue;
        }
        uniqueCount += 1;
        const group = byName[fileKey];
        if (group.length <= 1) {
          continue;
        }
        group.sort(function (a, b) {
          return b.getLastUpdated().getTime() - a.getLastUpdated().getTime();
        });
        for (var d = 1; d < group.length; d += 1) {
          try {
            group[d].setTrashed(true);
            trashedCount += 1;
          } catch (err) {}
        }
      }

      return jsonOutput_({
        ok: true,
        uniqueCount: uniqueCount,
        trashedCount: trashedCount,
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
