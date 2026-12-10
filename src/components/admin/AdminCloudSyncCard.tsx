"use client";

import { useState } from "react";
import { GOOGLE_DRIVE_FOLDER_NAME } from "@/data/firebaseConfig";
import type {
  CloudSyncStatus,
  DriveAccountEntry,
  DriveFolderConfig,
  SyncedNoticeRecord,
} from "@/types/verification";
import { formatStorageBytes } from "@/utils/googleDriveSync";
import { buildDualShareLinks } from "@/utils/shareLinks";

interface BackupRestoreStatusState {
  isRestoring: boolean;
  phase: "idle" | "syncing" | "success" | "warning";
  message: string;
  restoredCount: number;
}

interface AdminCloudSyncCardProps {
  authorizedEmail: string;
  isAuthReady: boolean;
  isConnected: boolean;
  hasActiveDriveAccount: boolean;
  adminEmail: string | null;
  driveFolder: DriveFolderConfig | null;
  driveAccounts: readonly DriveAccountEntry[];
  cloudNotices: readonly SyncedNoticeRecord[];
  syncStatus: CloudSyncStatus;
  backupRestoreStatus: BackupRestoreStatusState;
  copiedId: string | null;
  hasLiveSessionForEmail: (email: string) => boolean;
  onConnectPrimary: () => void;
  onAddBackupAccount: (emailHint?: string) => void;
  onRefreshAccount: (account: DriveAccountEntry) => void;
  onPromoteAccount: (accountId: string) => void;
  onRemoveAccount: (account: DriveAccountEntry) => void;
  onDisconnect: () => void;
  onSyncCurrent: () => void;
  onRestoreBackup: (days: number) => void;
  onCopyItem: (token: string, id: string, origin?: string) => void;
  onDeleteItem: (record: SyncedNoticeRecord) => void;
  backToAdminHref: string;
  savedLinksHref: string;
}

/**
 * Dedicated multi-account Google Drive and Cloud Firestore manager displayed at `/next/connect`.
 * Supports adding unlimited Gmail accounts with automatic failover when one Drive fills up.
 */
export function AdminCloudSyncCard({
  authorizedEmail,
  isAuthReady,
  isConnected,
  hasActiveDriveAccount,
  adminEmail,
  driveFolder,
  driveAccounts,
  cloudNotices,
  syncStatus,
  backupRestoreStatus,
  copiedId,
  hasLiveSessionForEmail,
  onConnectPrimary,
  onAddBackupAccount,
  onRefreshAccount,
  onPromoteAccount,
  onRemoveAccount,
  onDisconnect,
  onSyncCurrent,
  onRestoreBackup,
  onCopyItem,
  onDeleteItem,
  backToAdminHref,
  savedLinksHref,
}: AdminCloudSyncCardProps) {
  const [newAccountEmail, setNewAccountEmail] = useState<string>("");
  const [backupDaysInput, setBackupDaysInput] = useState<string>("7");

  const parsedBackupDays = Math.max(
    1,
    Math.min(3650, Math.floor(Number(backupDaysInput) || 7))
  );

  const handleRestoreSubmit = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    onRestoreBackup(parsedBackupDays);
  };

  const isBusy =
    syncStatus.phase === "connecting" || syncStatus.phase === "syncing";

  const activeAccount =
    driveAccounts.find(
      (acc) => acc.status !== "full" && acc.status !== "disabled"
    ) ?? null;

  const handleAddAccountSubmit = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const trimmed = newAccountEmail.trim();
    onAddBackupAccount(trimmed || undefined);
    setNewAccountEmail("");
  };

  return (
    <div className="adminConnectStack">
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
              isConnected && hasActiveDriveAccount
                ? "adminCloudBadge adminCloudBadge--connected"
                : isConnected
                  ? "adminCloudBadge adminCloudBadge--partial"
                  : "adminCloudBadge adminCloudBadge--idle"
            }
          >
            {!isAuthReady
              ? "جاري التحقق..."
              : isConnected && hasActiveDriveAccount
                ? "متصل بالكامل"
                : isConnected
                  ? "Firebase متصل"
                  : "غير متصل"}
          </span>
        </div>

        <div className="adminCloudMeta">
          <div className="adminCloudMeta__row">
            <span className="adminCloudMeta__label">الحساب الرئيسي (Firebase):</span>
            <span className="adminCloudMeta__value" dir="ltr">
              {adminEmail ?? authorizedEmail}
            </span>
          </div>

          <div className="adminCloudMeta__row">
            <span className="adminCloudMeta__label">حساب Drive النشط حالياً:</span>
            <span className="adminCloudMeta__value" dir="ltr">
              {activeAccount?.email ?? authorizedEmail}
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
              onClick={onConnectPrimary}
            >
              {isBusy ? "جاري الاتصال..." : "ربط Google Drive و Firebase"}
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

              {driveFolder ? (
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
      </section>

      <section
        className="adminCard"
        aria-labelledby="multi-drive-accounts-heading"
      >
        <div className="adminCard__header">
          <div className="adminCard__titleWrap">
            <span className="adminCard__step">{driveAccounts.length || 1}</span>
            <h2 id="multi-drive-accounts-heading" className="adminCard__title">
              حسابات Google Drive الاحتياطية (التحويل التلقائي عند امتلاء السعة)
            </h2>
          </div>
        </div>

        <p className="adminLinkHelper">
          أضف أي عدد من حسابات Gmail هنا. عند حفظ أي تصريح، يفحص النظام سعة
          الحساب النشط تلقائياً، وإذا امتلأت مساحة Google Drive ينتقل الحفظ فوراً
          إلى الحساب التالي دون انقطاع.
        </p>

        <form className="adminAddEmailForm" onSubmit={handleAddAccountSubmit}>
          <input
            id="drive-backup-email"
            name="driveBackupEmail"
            type="email"
            dir="ltr"
            value={newAccountEmail}
            onChange={(event) => setNewAccountEmail(event.target.value)}
            placeholder="example@gmail.com (اختياري — أو اتركه فارغاً لاختيار أي بريد)"
            className="adminField__input adminAddEmailForm__input"
            aria-label="بريد Google Drive الإضافي"
          />
          <button
            type="submit"
            className="adminBtn adminBtn--navy"
            disabled={isBusy}
          >
            {isConnected
              ? "+ إضافة حساب Google Drive"
              : "ربط الحساب الرئيسي أولاً"}
          </button>
        </form>

        {driveAccounts.length > 0 ? (
          <div className="adminAccountPool">
            {driveAccounts.map((account, index) => {
              const hasToken = hasLiveSessionForEmail(account.email);
              const isUnlimited = account.storageLimitBytes <= 0;
              const usagePct = isUnlimited
                ? 0
                : Math.min(
                    100,
                    Math.round(
                      (account.storageUsageBytes / account.storageLimitBytes) *
                        100
                    )
                  );
              const remainingBytes = isUnlimited
                ? 0
                : Math.max(
                    0,
                    account.storageLimitBytes - account.storageUsageBytes
                  );

              const badgeText =
                account.status === "full"
                  ? "ممتلئ — تحوّل تلقائياً"
                  : !hasToken
                    ? "يحتاج تجديد اتصال"
                    : index === 0 || activeAccount?.id === account.id
                      ? "نشط للحفظ"
                      : "احتياطي جاهز";

              const badgeClass =
                account.status === "full"
                  ? "adminHistoryItem__pill adminHistoryItem__pill--invalid"
                  : !hasToken
                    ? "adminCloudBadge adminCloudBadge--partial"
                    : "adminHistoryItem__pill adminHistoryItem__pill--valid";

              return (
                <div key={account.id} className="adminAccountCard">
                  <div className="adminAccountCard__top">
                    <div className="adminAccountCard__identity">
                      <span className="adminAccountCard__order">
                        #{index + 1}
                      </span>
                      <span className="adminAccountCard__email" dir="ltr">
                        {account.email}
                      </span>
                      {account.isPrimary ? (
                        <span className="adminAccountCard__primaryTag">
                          رئيسي
                        </span>
                      ) : null}
                    </div>
                    <span className={badgeClass}>{badgeText}</span>
                  </div>

                  <div className="adminQuotaBox">
                    <div className="adminQuotaBox__labels">
                      <span>
                        {isUnlimited
                          ? `المستخدم: ${formatStorageBytes(account.storageUsageBytes)}`
                          : `المستخدم: ${formatStorageBytes(account.storageUsageBytes)} من ${formatStorageBytes(account.storageLimitBytes)} (${usagePct}%)`}
                      </span>
                      {!isUnlimited ? (
                        <span>
                          المتبقي: {formatStorageBytes(remainingBytes)}
                        </span>
                      ) : null}
                    </div>
                    {!isUnlimited ? (
                      <div className="adminQuotaBar" aria-hidden="true">
                        <div
                          className={
                            account.status === "full" || usagePct >= 95
                              ? "adminQuotaBar__fill adminQuotaBar__fill--full"
                              : "adminQuotaBar__fill"
                          }
                          style={{ width: `${usagePct}%` }}
                        />
                      </div>
                    ) : null}
                  </div>

                  <div className="adminHistoryItem__actions">
                    {account.folderUrl ? (
                      <a
                        href={account.folderUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="adminMiniBtn"
                      >
                        مجلد Drive ↗
                      </a>
                    ) : null}
                    <button
                      type="button"
                      className="adminMiniBtn"
                      disabled={isBusy}
                      onClick={() => onRefreshAccount(account)}
                    >
                      {hasToken ? "تحديث السعة" : "تجديد الاتصال"}
                    </button>
                    {index > 0 ? (
                      <button
                        type="button"
                        className="adminMiniBtn"
                        disabled={isBusy}
                        onClick={() => onPromoteAccount(account.id)}
                      >
                        تعيين أولوية #1
                      </button>
                    ) : null}
                    {!account.isPrimary ? (
                      <button
                        type="button"
                        className="adminMiniBtn adminMiniBtn--danger"
                        disabled={isBusy}
                        onClick={() => onRemoveAccount(account)}
                      >
                        إزالة
                      </button>
                    ) : null}
                  </div>
                </div>
              );
            })}
          </div>
        ) : (
          <div className="adminEmptyCloudNote">
            قم بربط الحساب الرئيسي أولاً لعرض الحسابات ومساحات التخزين وإضافة
            حسابات Gmail إضافية.
          </div>
        )}
      </section>

      <section
        className="adminCard"
        aria-labelledby="drive-backup-restore-heading"
      >
        <div className="adminCard__header">
          <div className="adminCard__titleWrap">
            <span className="adminCard__step">↺</span>
            <h2
              id="drive-backup-restore-heading"
              className="adminCard__title"
            >
              النسخة الاحتياطية والاسترجاع من Google Drive (Backup)
            </h2>
          </div>
        </div>

        <p className="adminLinkHelper">
          عند حذف أي تصريح يتم حذفه نهائياً من Firebase وملفاته النشطة، مع
          الاحتفاظ بنسخة احتياطية آمنة داخل مجلد{" "}
          <strong dir="ltr">backup</strong> في Google Drive. اختر المدة
          الزمنية (7 أيام أو 30 يوماً أو أدخل أي عدد أيام مخصص) لاسترجاع
          الروابط والبيانات فوراً.
        </p>

        <form className="adminBackupControls" onSubmit={handleRestoreSubmit}>
          <div className="adminBackupPresets" role="group" aria-label="اختر مدة النسخة الاحتياطية">
            {[
              { days: 7, label: "آخر 7 أيام" },
              { days: 30, label: "آخر 30 يوماً" },
              { days: 90, label: "آخر 90 يوماً" },
            ].map((preset) => (
              <button
                key={preset.days}
                type="button"
                className={
                  parsedBackupDays === preset.days
                    ? "adminBackupPresetBtn adminBackupPresetBtn--active"
                    : "adminBackupPresetBtn"
                }
                disabled={isBusy || backupRestoreStatus.isRestoring}
                onClick={() => setBackupDaysInput(String(preset.days))}
              >
                {preset.label}
              </button>
            ))}
          </div>

          <div className="adminBackupCustomRow">
            <label
              htmlFor="backup-restore-days"
              className="adminBackupCustomLabel"
            >
              عدد الأيام:
            </label>
            <input
              id="backup-restore-days"
              name="backupRestoreDays"
              type="number"
              min={1}
              max={3650}
              dir="ltr"
              value={backupDaysInput}
              onChange={(event) => setBackupDaysInput(event.target.value)}
              placeholder="7"
              className="adminField__input adminBackupCustomInput"
            />
            <button
              type="submit"
              className="adminBtn adminBtn--primary"
              disabled={isBusy || backupRestoreStatus.isRestoring}
            >
              {backupRestoreStatus.isRestoring
                ? "جاري استرجاع النسخة الاحتياطية..."
                : `استرجاع النسخة الاحتياطية (آخر ${parsedBackupDays} يوم)`}
            </button>
          </div>
        </form>

        {backupRestoreStatus.message ? (
          <div
            className={`adminCloudAlert adminCloudAlert--${backupRestoreStatus.phase}`}
            role="status"
          >
            <span>{backupRestoreStatus.message}</span>
            {backupRestoreStatus.restoredCount > 0 ? (
              <a href={savedLinksHref} className="adminCloudAlert__link">
                عرض الروابط المسترجعة ↗
              </a>
            ) : null}
          </div>
        ) : null}
      </section>

      {cloudNotices.length > 0 ? (
        <section
          className="adminCard"
          aria-labelledby="cloud-saved-notices-heading"
        >
          <div className="adminCard__header">
            <div className="adminCard__titleWrap">
              <span className="adminCard__step">{cloudNotices.length}</span>
              <h2
                id="cloud-saved-notices-heading"
                className="adminCard__title"
              >
                السجل السحابي المحفوظ (Google Drive + Firebase)
              </h2>
            </div>
          </div>

          <div className="adminHistoryList">
            {cloudNotices.map((item) => {
              const dualLinks = buildDualShareLinks(item.token);
              return (
                <div key={item.id} className="adminHistoryItem">
                  <div className="adminHistoryItem__top">
                    <div className="adminHistoryItem__meta">
                      <span className="adminHistoryItem__permit">
                        {item.permitNumber}
                      </span>
                      <span className="adminHistoryItem__worker">
                        {item.form.workerName || "-"}
                      </span>
                      {item.driveAccountEmail ? (
                        <span
                          className="adminCloudNoticeEmail"
                          dir="ltr"
                        >
                          Drive: {item.driveAccountEmail}
                        </span>
                      ) : null}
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

                  <div className="adminSavedCard__links">
                    {dualLinks.map((link) => (
                      <a
                        key={link.key}
                        href={link.url}
                        className="adminSavedCard__linkRow"
                        title={link.url}
                      >
                        <span className="adminSavedCard__linkTag">
                          {link.badge}
                        </span>
                        <span className="adminSavedCard__linkUrl" dir="ltr">
                          {link.url}
                        </span>
                      </a>
                    ))}
                  </div>

                  <div className="adminHistoryItem__actions">
                    {dualLinks.map((link, linkIdx) => {
                      const copyKey =
                        linkIdx === 0
                          ? `cloud_${item.id}`
                          : `cloud_${item.id}_secondary`;
                      const isCopied = copiedId === copyKey;
                      return (
                        <button
                          key={link.key}
                          type="button"
                          className="adminMiniBtn"
                          onClick={() =>
                            onCopyItem(item.token, copyKey, link.origin)
                          }
                        >
                          {isCopied
                            ? `تم النسخ ${linkIdx + 1} ✓`
                            : `نسخ ${linkIdx + 1}`}
                        </button>
                      );
                    })}
                    {dualLinks.map((link, linkIdx) => (
                      <a
                        key={`${link.key}_open`}
                        href={link.url}
                        className="adminMiniBtn"
                      >
                        فتح {linkIdx + 1}
                      </a>
                    ))}
                    <a
                      href={`/notice-verification/${item.token}/next`}
                      className="adminMiniBtn"
                    >
                      تعديل في /next
                    </a>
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
                      onClick={() => onDeleteItem(item)}
                    >
                      حذف
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      ) : null}

      <div className="adminConnectFooterAction">
        <a href={backToAdminHref} className="adminBtn adminBtn--outline">
          ← العودة إلى لوحة تعديل التصاريح
        </a>
      </div>
    </div>
  );
}
