"use client";

import { useEffect } from "react";
import type { SyncedNoticeRecord } from "@/types/verification";

export interface SavePopupData {
  isOpen: boolean;
  isSaving: boolean;
  permitNumber: string;
  workerName: string;
  token: string;
  shareUrl: string;
  savedRecord: SyncedNoticeRecord | null;
}

interface AdminSaveSuccessModalProps {
  popup: SavePopupData;
  savedPageHref: string;
  connectPageHref: string;
  isCopied: boolean;
  onCopy: () => void;
  onSyncNow: () => void;
  onClose: () => void;
}

/**
 * Displays an interactive confirmation popup after saving a notice in `/next`,
 * showing exact Firebase Firestore & Google Drive sync status with one-click
 * Copy, Open, and `/next/saved` navigation actions.
 */
export function AdminSaveSuccessModal({
  popup,
  savedPageHref,
  connectPageHref,
  isCopied,
  onCopy,
  onSyncNow,
  onClose,
}: AdminSaveSuccessModalProps) {
  useEffect(() => {
    if (!popup.isOpen) {
      return;
    }

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        onClose();
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [onClose, popup.isOpen]);

  if (!popup.isOpen) {
    return null;
  }

  const record = popup.savedRecord;
  const hasFirestore = Boolean(
    record && (record.storageSource === "both" || record.storageSource === "firebase" || (!record.storageSource && record.id))
  );
  const hasDrive = Boolean(
    record && (record.storageSource === "both" || record.storageSource === "drive" || record.driveFileId)
  );
  const isLocalOnly = !popup.isSaving && !record;

  const modalTitle = popup.isSaving
    ? "جاري الحفظ في Firebase و Google Drive..."
    : hasFirestore && hasDrive
      ? "تم الحفظ في Google Drive و Firebase بنجاح"
      : hasFirestore
        ? "تم الحفظ في Firebase بنجاح (بانتظار Google Drive)"
        : hasDrive
          ? "تم الحفظ في Google Drive فقط — يلزم الحفظ في Firebase"
          : "الرابط محفوظ محلياً فقط — اربط Firebase و Google Drive";

  return (
    <div
      className="adminSavePopupOverlay"
      role="presentation"
      onClick={onClose}
    >
      <div
        className="adminSavePopupCard"
        role="dialog"
        aria-modal="true"
        aria-labelledby="save-success-popup-title"
        onClick={(event) => event.stopPropagation()}
      >
        <div className="adminSavePopup__header">
          <div className="adminSavePopup__iconWrap" aria-hidden="true">
            {popup.isSaving ? (
              <span className="adminSavePopup__spinner" />
            ) : (
              <svg
                width="24"
                height="24"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2.6"
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                <polyline points="20 6 9 17 4 12" />
              </svg>
            )}
          </div>

          <button
            type="button"
            className="adminSavePopup__closeIcon"
            aria-label="إغلاق النافذة"
            onClick={onClose}
          >
            ✕
          </button>
        </div>

        <h2 id="save-success-popup-title" className="adminSavePopup__title">
          {modalTitle}
        </h2>

        <div className="adminSavePopup__pills">
          {popup.isSaving ? (
            <span className="adminSavePopup__pill adminSavePopup__pill--pending">
              جاري المزامنة السحابية...
            </span>
          ) : isLocalOnly ? (
            <span className="adminSavePopup__pill adminSavePopup__pill--neutral">
              محفوظ محلياً (قيد المزامنة عند الربط) ✓
            </span>
          ) : (
            <>
              <span
                className={
                  hasFirestore
                    ? "adminSavePopup__pill adminSavePopup__pill--done"
                    : "adminSavePopup__pill adminSavePopup__pill--neutral"
                }
              >
                Firebase Firestore {hasFirestore ? "✓" : "(في انتظار المزامنة)"}
              </span>
              <span
                className={
                  hasDrive
                    ? "adminSavePopup__pill adminSavePopup__pill--done"
                    : "adminSavePopup__pill adminSavePopup__pill--neutral"
                }
              >
                Google Drive {hasDrive ? "✓" : "(في انتظار تجديد الاتصال)"}
              </span>
            </>
          )}
        </div>

        <div className="adminSavePopup__summary">
          <div className="adminSavePopup__row">
            <span className="adminSavePopup__label">رقم التصريح:</span>
            <strong className="adminSavePopup__value" dir="ltr">
              {popup.permitNumber}
            </strong>
          </div>
          <div className="adminSavePopup__row">
            <span className="adminSavePopup__label">اسم العامل:</span>
            <strong className="adminSavePopup__value">
              {popup.workerName}
            </strong>
          </div>
          {record?.driveAccountEmail ? (
            <div className="adminSavePopup__row">
              <span className="adminSavePopup__label">حساب Drive:</span>
              <span className="adminSavePopup__email" dir="ltr">
                {record.driveAccountEmail}
              </span>
            </div>
          ) : null}
        </div>

        <div className="adminSavePopup__linkBox" dir="ltr">
          {popup.shareUrl}
        </div>

        {!popup.isSaving && !hasFirestore ? (
          <div className="adminSavePopup__warningBox" role="alert">
            تنبيه: بيانات العامل والمنشأة لم تُرفع إلى Firebase بعد، ولذلك قد
            تظهر فارغة (<code>-</code>) لمن يفتح الرابط من جهاز آخر حتى تضغط
            على زر الربط والحفظ أدناه.
          </div>
        ) : null}

        <div className="adminSavePopup__actions">
          {!popup.isSaving && (!hasFirestore || !hasDrive) ? (
            <button
              type="button"
              className="adminBtn adminBtn--primary adminSavePopup__syncBtn"
              onClick={onSyncNow}
            >
              {!hasFirestore
                ? "ربط وحفظ الآن في Firebase و Google Drive"
                : "ربط وحفظ في Google Drive أيضاً"}
            </button>
          ) : null}

          <button
            type="button"
            className={
              !popup.isSaving && !hasFirestore
                ? "adminBtn adminBtn--outline"
                : "adminBtn adminBtn--primary"
            }
            onClick={onCopy}
          >
            {isCopied ? "تم نسخ الرابط ✓" : "نسخ الرابط"}
          </button>

          <a
            href={`/notice-verification/${popup.token}`}
            className="adminBtn adminBtn--navy"
          >
            فتح الرابط
          </a>

          <a href={savedPageHref} className="adminBtn adminBtn--outline">
            عرض في الروابط المحفوظة
          </a>
        </div>

        {!popup.isSaving && (!hasFirestore || !hasDrive) ? (
          <div className="adminSavePopup__connectHint">
            <a href={connectPageHref} className="adminCloudAlert__link">
              أو إدارة الحسابات والنسخ الاحتياطي من صفحة /connect ↗
            </a>
          </div>
        ) : null}
      </div>
    </div>
  );
}
