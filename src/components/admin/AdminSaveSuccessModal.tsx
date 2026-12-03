"use client";

import { useEffect } from "react";

export interface SavePopupData {
  isOpen: boolean;
  token: string;
  shareUrl: string;
  hasFirestore: boolean;
  hasDrive: boolean;
  hasTurso: boolean;
}

interface AdminSaveSuccessModalProps {
  popup: SavePopupData;
  savedPageHref: string;
  isCopied: boolean;
  onCopy: () => void;
  onClose: () => void;
}

/**
 * Minimal confirmation popup opened only after save completion on `/next`.
 * Shows only red-text failure notices for any un-saved cloud provider plus
 * the Copy Link and All Record action buttons.
 */
export function AdminSaveSuccessModal({
  popup,
  savedPageHref,
  isCopied,
  onCopy,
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

  const allSaved = popup.hasFirestore && popup.hasDrive && popup.hasTurso;
  const bothCoreSaved = popup.hasFirestore && popup.hasDrive;
  const anySaved = popup.hasFirestore || popup.hasDrive || popup.hasTurso;

  const modalTitle = bothCoreSaved
    ? "تم الحفظ في Google Drive و Firebase بنجاح"
    : anySaved
      ? "تم الحفظ بنجاح"
      : "تم حفظ الرابط محلياً فقط";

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
        <div className="adminSavePopup__header adminSavePopup__header--centered">
          <div className="adminSavePopup__iconWrap" aria-hidden="true">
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
          </div>
        </div>

        <h2
          id="save-success-popup-title"
          className="adminSavePopup__title adminSavePopup__title--centered"
        >
          {modalTitle}
        </h2>

        {!allSaved ? (
          <div className="adminSavePopup__redList" role="status">
            {!popup.hasFirestore ? (
              <p className="adminSavePopup__redLine">
                لم يتم الحفظ في Firebase Firestore
              </p>
            ) : null}
            {!popup.hasDrive ? (
              <p className="adminSavePopup__redLine">
                لم يتم الحفظ في Google Drive
              </p>
            ) : null}
            {!popup.hasTurso ? (
              <p className="adminSavePopup__redLine">
                لم يتم الحفظ في Turso Database
              </p>
            ) : null}
          </div>
        ) : null}

        <div className="adminSavePopup__actions adminSavePopup__actions--two">
          <button
            type="button"
            className="adminBtn adminBtn--primary"
            onClick={onCopy}
          >
            {isCopied ? "تم نسخ الرابط ✓" : "نسخ الرابط"}
          </button>

          <a href={savedPageHref} className="adminBtn adminBtn--navy">
            كل السجلات
          </a>
        </div>
      </div>
    </div>
  );
}
