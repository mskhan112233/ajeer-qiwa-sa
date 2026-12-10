"use client";

import Link from "next/link";
import { AdminCloudSyncCard } from "@/components/admin/AdminCloudSyncCard";
import { ADMIN_COPY } from "@/data/adminData";
import { useAdminNoticeBuilder } from "@/hooks/useAdminNoticeBuilder";
import { useCloudStorageSync } from "@/hooks/useCloudStorageSync";
import { useRouteToken } from "@/hooks/useRouteToken";

interface AdminConnectPageProps {
  initialToken?: string;
}

function AdminConnectContent({ initialToken }: AdminConnectPageProps) {
  const { formData, token, fullShareUrl, copiedId, copyShareUrl } =
    useAdminNoticeBuilder(initialToken);

  const {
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
    hasLiveSessionForEmail,
    connectGoogleDrive,
    addBackupDriveAccount,
    refreshAccountQuota,
    makeAccountPriorityFirst,
    removeBackupDriveAccount,
    disconnectAdmin,
    syncNoticeToCloud,
    deleteCloudNotice,
    restoreBackupFromDriveByDays,
  } = useCloudStorageSync({ autoLoadMode: "connect" });

  const backToAdminHref = initialToken
    ? `/notice-verification/${initialToken}/next`
    : "/next";
  const savedLinksHref = initialToken
    ? `/notice-verification/${initialToken}/next/saved`
    : "/next/saved";

  return (
    <div className="adminPage" dir="rtl">
      <header className="adminHeader">
        <div className="adminHeader__inner">
          <div className="adminHeader__brand">
            <img
              src="/images/ajeer-logo.png"
              alt="أجير"
              className="adminHeader__logo"
            />
            <span className="adminHeader__divider" aria-hidden="true" />
            <h1 className="adminHeader__title">
              إدارة ربط Google Drive و Firebase
            </h1>
            <span className="adminHeader__badge">/next/connect</span>
          </div>

          <div className="adminHeader__actions">
            <a href={backToAdminHref} className="adminBtn adminBtn--outline">
              لوحة التصاريح
            </a>
            <Link href="/" className="adminBtn adminBtn--navy">
              {ADMIN_COPY.viewMainPageLabel}
            </Link>
          </div>
        </div>
      </header>

      <main className="adminContainer">
        <section className="adminIntroBanner">
          <div>
            <h2 className="adminIntroBanner__title">
              الربط السحابي المتعدد مع Google Drive و Cloud Firestore
            </h2>
            <p className="adminIntroBanner__subtitle">
              أضف حساباً واحداً أو عدة حسابات Gmail؛ يتم الحفظ في مجلد{" "}
              <strong dir="ltr">ajeer-qiwa-sa</strong> و Cloud Firestore معاً،
              وعند امتلاء سعة Google Drive لأي حساب ينتقل الحفظ تلقائياً إلى
              الحساب التالي.
            </p>
          </div>
        </section>

        <AdminCloudSyncCard
          authorizedEmail={authorizedEmail}
          isAuthReady={isAuthReady}
          isConnected={isConnected}
          hasActiveDriveAccount={hasActiveDriveAccount}
          adminEmail={adminEmail}
          driveFolder={driveFolder}
          driveAccounts={driveAccounts}
          cloudNotices={cloudNotices}
          syncStatus={syncStatus}
          backupRestoreStatus={backupRestoreStatus}
          copiedId={copiedId}
          hasLiveSessionForEmail={hasLiveSessionForEmail}
          onConnectPrimary={() => void connectGoogleDrive()}
          onAddBackupAccount={(hint) => void addBackupDriveAccount(hint)}
          onRefreshAccount={(account) => void refreshAccountQuota(account)}
          onPromoteAccount={(id) => void makeAccountPriorityFirst(id)}
          onRemoveAccount={(account) => void removeBackupDriveAccount(account)}
          onDisconnect={() => void disconnectAdmin()}
          onSyncCurrent={() =>
            void syncNoticeToCloud({
              formData,
              token,
              shareUrl: fullShareUrl,
              requireInteractiveAuth: true,
            })
          }
          onRestoreBackup={(days) => void restoreBackupFromDriveByDays(days)}
          onCopyItem={(itemToken, itemId, itemOrigin) =>
            void copyShareUrl(itemToken, itemId, itemOrigin)
          }
          onDeleteItem={(record) => void deleteCloudNotice(record)}
          backToAdminHref={backToAdminHref}
          savedLinksHref={savedLinksHref}
        />
      </main>
    </div>
  );
}

/**
 * Cloud connection & multi-account Drive failover hub mounted at `/next/connect` routes.
 */
export function AdminConnectPage({ initialToken }: AdminConnectPageProps) {
  const resolvedToken = useRouteToken(initialToken);

  return (
    <AdminConnectContent
      key={resolvedToken ?? "default"}
      initialToken={resolvedToken}
    />
  );
}
