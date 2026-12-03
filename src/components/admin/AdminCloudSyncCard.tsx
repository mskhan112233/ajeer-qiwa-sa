import { GOOGLE_DRIVE_FOLDER_NAME } from "@/data/firebaseConfig";
import type {
  CloudSyncStatus,
  DriveFolderConfig,
  SyncedNoticeRecord,
} from "@/types/verification";

interface AdminCloudSyncCardProps {
  authorizedEmail: string;
  isAuthReady: boolean;
  isConnected: boolean;
  hasDriveSession: boolean;
  adminEmail: string | null;
  driveFolder: DriveFolderConfig | null;
  cloudNotices: readonly SyncedNoticeRecord[];
  syncStatus: CloudSyncStatus;
  copiedId: string | null;
  onConnect: () => void;
  onDisconnect: () => void;
  onSyncCurrent: () => void;
  onCopyItem: (token: string, id: string) => void;
  onLoadItem: (token: string) => void;
  onDeleteItem: (id: string) => void;
}

/**
 * Displays Google Drive (`ajeerqiwaksa9102@gmail.com`) and Cloud Firestore connection status,
 * folder shortcut, instant dual-save control, and cloud-synced permit records.
 */
export function AdminCloudSyncCard({
  authorizedEmail,
  isAuthReady,
  isConnected,
  hasDriveSession,
  adminEmail,
  driveFolder,
  cloudNotices,
  syncStatus,
  copiedId,
  onConnect,
  onDisconnect,
  onSyncCurrent,
  onCopyItem,
  onLoadItem,
  onDeleteItem,
}: AdminCloudSyncCardProps) {
  const isBusy =
    syncStatus.phase === "connecting" || syncStatus.phase === "syncing";

  return (
    <section className="adminCard" aria-labelledby="cloud-sync-heading">
      <div className="adminCard__header">
        <div className="adminCard__titleWrap">
          <span className="adminCard__step">☁</span>
          <h2 id="cloud-sync-heading" className="adminCard__title">
            حفظ Firebase و Google Drive
          </h2>
        </div>

        <span
          className={
            isConnected && hasDriveSession
              ? "adminCloudBadge adminCloudBadge--connected"
              : isConnected
                ? "adminCloudBadge adminCloudBadge--partial"
                : "adminCloudBadge adminCloudBadge--idle"
          }
        >
          {!isAuthReady
            ? "جاري التحقق..."
            : isConnected && hasDriveSession
              ? "متصل بالكامل"
              : isConnected
                ? "Firebase متصل"
                : "غير متصل"}
        </span>
      </div>

      <div className="adminCloudMeta">
        <div className="adminCloudMeta__row">
          <span className="adminCloudMeta__label">الحساب المربوط:</span>
          <span className="adminCloudMeta__value" dir="ltr">
            {adminEmail ?? authorizedEmail}
          </span>
        </div>

        <div className="adminCloudMeta__row">
          <span className="adminCloudMeta__label">مجلد Google Drive:</span>
          {driveFolder ? (
            <a
              href={driveFolder.folderUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="adminCloudFolderLink"
              dir="ltr"
            >
              {driveFolder.folderName} ↗
            </a>
          ) : (
            <span className="adminCloudMeta__value" dir="ltr">
              {GOOGLE_DRIVE_FOLDER_NAME}
            </span>
          )}
        </div>
      </div>

      <div className="adminCloudActions">
        {!isConnected ? (
          <button
            type="button"
            className="adminBtn adminBtn--primary"
            disabled={isBusy}
            onClick={onConnect}
          >
            {isBusy
              ? "جاري الاتصال..."
              : `ربط Google Drive و Firebase`}
          </button>
        ) : (
          <>
            <button
              type="button"
              className="adminBtn adminBtn--primary"
              disabled={isBusy}
              onClick={onSyncCurrent}
            >
              {syncStatus.phase === "syncing"
                ? "جاري الحفظ..."
                : "حفظ في Drive و Firebase"}
            </button>

            {!hasDriveSession ? (
              <button
                type="button"
                className="adminBtn adminBtn--outline"
                disabled={isBusy}
                onClick={onConnect}
              >
                تجديد اتصال Drive
              </button>
            ) : driveFolder ? (
              <a
                href={driveFolder.folderUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="adminBtn adminBtn--outline"
              >
                فتح مجلد Drive
              </a>
            ) : null}

            <button
              type="button"
              className="adminMiniBtn adminMiniBtn--danger"
              disabled={isBusy}
              onClick={onDisconnect}
            >
              تسجيل الخروج
            </button>
          </>
        )}
      </div>

      {syncStatus.message ? (
        <div
          className={`adminCloudAlert adminCloudAlert--${syncStatus.phase}`}
          role="status"
        >
          <span>{syncStatus.message}</span>
          {syncStatus.actionUrl && syncStatus.actionLabel ? (
            <a
              href={syncStatus.actionUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="adminCloudAlert__link"
            >
              {syncStatus.actionLabel} ↗
            </a>
          ) : null}
        </div>
      ) : null}

      {cloudNotices.length > 0 ? (
        <div className="adminCloudListWrap">
          <h3 className="adminCloudListWrap__title">
            السجل السحابي المحفوظ ({cloudNotices.length})
          </h3>
          <div className="adminHistoryList">
            {cloudNotices.map((item) => (
              <div key={item.id} className="adminHistoryItem">
                <div className="adminHistoryItem__top">
                  <div className="adminHistoryItem__meta">
                    <span className="adminHistoryItem__permit">
                      {item.permitNumber}
                    </span>
                    <span className="adminHistoryItem__worker">
                      {item.form.workerName || "-"}
                    </span>
                  </div>
                  <span
                    className={
                      item.driveFileId
                        ? "adminHistoryItem__pill adminHistoryItem__pill--valid"
                        : "adminCloudBadge adminCloudBadge--partial"
                    }
                  >
                    {item.driveFileId ? "Drive + Firebase ✓" : "Firebase فقط"}
                  </span>
                </div>

                <div className="adminHistoryItem__actions">
                  <a
                    href={`/notice-verification/${item.token}`}
                    className="adminMiniBtn"
                  >
                    فتح الرابط
                  </a>
                  <button
                    type="button"
                    className="adminMiniBtn"
                    onClick={() => onCopyItem(item.token, `cloud_${item.id}`)}
                  >
                    {copiedId === `cloud_${item.id}` ? "تم النسخ ✓" : "نسخ"}
                  </button>
                  <button
                    type="button"
                    className="adminMiniBtn"
                    onClick={() => onLoadItem(item.token)}
                  >
                    تعديل
                  </button>
                  {item.driveFileUrl ? (
                    <a
                      href={item.driveFileUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="adminMiniBtn"
                    >
                      ملف Drive ↗
                    </a>
                  ) : null}
                  <button
                    type="button"
                    className="adminMiniBtn adminMiniBtn--danger"
                    onClick={() => onDeleteItem(item.id)}
                  >
                    حذف
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      ) : null}
    </section>
  );
}
