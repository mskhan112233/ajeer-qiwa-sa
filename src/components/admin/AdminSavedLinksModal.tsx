"use client";

import { useEffect, useMemo, useState } from "react";
import type {
  AdminRecentLinkItem,
  NoticeEditTarget,
  SyncedNoticeRecord,
  VerificationResultState,
} from "@/types/verification";

type SavedLinksViewMode = "grid" | "list";

interface CombinedSavedLinkItem {
  key: string;
  token: string;
  permitNumber: string;
  workerName: string;
  state: VerificationResultState;
  sourceLabel: string;
  driveEmail?: string;
  cloudRecord?: SyncedNoticeRecord;
  localItem?: AdminRecentLinkItem;
  sortDate: string;
}

interface AdminSavedLinksModalProps {
  isOpen: boolean;
  isConnected: boolean;
  isLoading: boolean;
  cloudNotices: readonly SyncedNoticeRecord[];
  localLinks: readonly AdminRecentLinkItem[];
  copiedId: string | null;
  onClose: () => void;
  onConnectCloud: () => void;
  onCopyToken: (token: string, key: string) => void;
  onEditItem: (token: string, target: NoticeEditTarget) => void;
  onDeleteItem: (item: {
    cloudRecord?: SyncedNoticeRecord;
    localItem?: AdminRecentLinkItem;
  }) => Promise<void>;
}

/**
 * Interactive fullscreen modal displaying all saved links from Firebase Cloud Firestore,
 * Google Drive, and local storage with Grid/List view toggles and Edit/Copy/Delete actions.
 */
export function AdminSavedLinksModal({
  isOpen,
  isConnected,
  isLoading,
  cloudNotices,
  localLinks,
  copiedId,
  onClose,
  onConnectCloud,
  onCopyToken,
  onEditItem,
  onDeleteItem,
}: AdminSavedLinksModalProps) {
  const [viewMode, setViewMode] = useState<SavedLinksViewMode>("grid");
  const [deletingKey, setDeletingKey] = useState<string | null>(null);

  useEffect(() => {
    if (!isOpen) {
      return;
    }

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        onClose();
      }
    };

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [isOpen, onClose]);

  const items = useMemo<CombinedSavedLinkItem[]>(() => {
    const byToken = new Map<string, CombinedSavedLinkItem>();

    for (const cloud of cloudNotices) {
      byToken.set(cloud.token, {
        key: `cloud_${cloud.id}`,
        token: cloud.token,
        permitNumber: cloud.permitNumber || "-",
        workerName: cloud.form.workerName || "-",
        state: cloud.status,
        sourceLabel: cloud.driveFileId
          ? "Drive + Firebase"
          : "Firebase",
        driveEmail: cloud.driveAccountEmail,
        cloudRecord: cloud,
        sortDate: cloud.updatedAt || cloud.createdAt,
      });
    }

    for (const local of localLinks) {
      const existing = byToken.get(local.token);
      if (existing) {
        existing.localItem = local;
        continue;
      }

      byToken.set(local.token, {
        key: `local_${local.id}`,
        token: local.token,
        permitNumber: local.permitNumber || "-",
        workerName: local.workerName || "-",
        state: local.state,
        sourceLabel: "محلي",
        localItem: local,
        sortDate: local.createdAtIso,
      });
    }

    return Array.from(byToken.values()).sort((a, b) =>
      b.sortDate.localeCompare(a.sortDate)
    );
  }, [cloudNotices, localLinks]);

  if (!isOpen) {
    return null;
  }

  return (
    <div
      className="adminModalOverlay"
      role="presentation"
      onClick={(event) => {
        if (event.target === event.currentTarget) {
          onClose();
        }
      }}
    >
      <div
        className="adminModalPanel"
        dir="rtl"
        role="dialog"
        aria-modal="true"
        aria-labelledby="saved-links-modal-title"
      >
        <div className="adminModalHeader">
          <div className="adminModalHeader__titleGroup">
            <h2 id="saved-links-modal-title" className="adminModalHeader__title">
              الروابط المحفوظة
            </h2>
            <span className="adminModalHeader__count">{items.length}</span>
            {isLoading ? (
              <span className="adminModalHeader__loading">جاري التحديث...</span>
            ) : null}
          </div>

          <div className="adminModalHeader__controls">
            <div
              className="adminViewSwitch"
              role="group"
              aria-label="طريقة العرض"
            >
              <button
                type="button"
                aria-label="عرض شبكي"
                aria-pressed={viewMode === "grid"}
                className={
                  viewMode === "grid"
                    ? "adminViewIconBtn adminViewIconBtn--active"
                    : "adminViewIconBtn"
                }
                onClick={() => setViewMode("grid")}
              >
                <svg
                  width="18"
                  height="18"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  aria-hidden="true"
                >
                  <rect x="3" y="3" width="7" height="7" rx="1.5" />
                  <rect x="14" y="3" width="7" height="7" rx="1.5" />
                  <rect x="3" y="14" width="7" height="7" rx="1.5" />
                  <rect x="14" y="14" width="7" height="7" rx="1.5" />
                </svg>
              </button>

              <button
                type="button"
                aria-label="عرض قائمة"
                aria-pressed={viewMode === "list"}
                className={
                  viewMode === "list"
                    ? "adminViewIconBtn adminViewIconBtn--active"
                    : "adminViewIconBtn"
                }
                onClick={() => setViewMode("list")}
              >
                <svg
                  width="18"
                  height="18"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  aria-hidden="true"
                >
                  <line x1="8" y1="6" x2="21" y2="6" />
                  <line x1="8" y1="12" x2="21" y2="12" />
                  <line x1="8" y1="18" x2="21" y2="18" />
                  <circle cx="4" cy="6" r="1" fill="currentColor" />
                  <circle cx="4" cy="12" r="1" fill="currentColor" />
                  <circle cx="4" cy="18" r="1" fill="currentColor" />
                </svg>
              </button>
            </div>

            <button
              type="button"
              className="adminModalCloseBtn"
              aria-label="إغلاق"
              onClick={onClose}
            >
              ✕
            </button>
          </div>
        </div>

        <div className="adminModalBody">
          {!isConnected ? (
            <div className="adminModalCloudBanner">
              <span>
                لعرض وتحديث الملفات المحفوظة في Firebase و Google Drive مباشرة:
              </span>
              <button
                type="button"
                className="adminBtn adminBtn--primary"
                onClick={onConnectCloud}
              >
                ربط وتحميل من Drive و Firebase
              </button>
            </div>
          ) : null}

          {items.length === 0 ? (
            <div className="adminModalEmpty">
              {isLoading
                ? "جاري جلب الروابط من Firebase و Google Drive..."
                : "لا توجد روابط محفوظة بعد."}
            </div>
          ) : (
            <div
              className={
                viewMode === "grid"
                  ? "adminSavedLinksGrid"
                  : "adminSavedLinksList"
              }
            >
              {items.map((item) => {
                const isDeleting = deletingKey === item.key;

                return (
                  <article
                    key={item.key}
                    className={
                      viewMode === "grid"
                        ? "adminSavedCard adminSavedCard--grid"
                        : "adminSavedCard adminSavedCard--list"
                    }
                  >
                    <div className="adminSavedCard__info">
                      <div className="adminSavedCard__topRow">
                        <span className="adminSavedCard__permit">
                          {item.permitNumber}
                        </span>
                        <span
                          className={
                            item.state === "valid"
                              ? "adminHistoryItem__pill adminHistoryItem__pill--valid"
                              : "adminHistoryItem__pill adminHistoryItem__pill--invalid"
                          }
                        >
                          {item.state === "valid" ? "ساري / فعال" : "غير صالح"}
                        </span>
                      </div>

                      <div className="adminSavedCard__worker">
                        {item.workerName}
                      </div>

                      <div className="adminSavedCard__metaRow">
                        <span className="adminSavedCard__source">
                          {item.sourceLabel}
                        </span>
                        {item.driveEmail ? (
                          <span className="adminSavedCard__email" dir="ltr">
                            {item.driveEmail}
                          </span>
                        ) : null}
                      </div>
                    </div>

                    <div className="adminSavedCard__actions">
                      <button
                        type="button"
                        className="adminSavedActionBtn adminSavedActionBtn--edit"
                        disabled={isDeleting}
                        onClick={() => {
                          onEditItem(item.token, {
                            cloudNoticeId: item.cloudRecord?.id,
                            driveFileId: item.cloudRecord?.driveFileId,
                            driveFolderId: item.cloudRecord?.driveFolderId,
                            driveAccountEmail:
                              item.cloudRecord?.driveAccountEmail,
                            localItemId: item.localItem?.id,
                            originalToken: item.token,
                          });
                        }}
                      >
                        تعديل
                      </button>

                      <button
                        type="button"
                        className={
                          copiedId === item.key
                            ? "adminSavedActionBtn adminSavedActionBtn--copied"
                            : "adminSavedActionBtn adminSavedActionBtn--copy"
                        }
                        disabled={isDeleting}
                        onClick={() => onCopyToken(item.token, item.key)}
                      >
                        {copiedId === item.key ? "تم النسخ ✓" : "نسخ"}
                      </button>

                      <button
                        type="button"
                        className="adminSavedActionBtn adminSavedActionBtn--delete"
                        disabled={isDeleting}
                        onClick={() => {
                          setDeletingKey(item.key);
                          void onDeleteItem({
                            cloudRecord: item.cloudRecord,
                            localItem: item.localItem,
                          }).finally(() => setDeletingKey(null));
                        }}
                      >
                        {isDeleting ? "جاري الحذف..." : "حذف"}
                      </button>
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
