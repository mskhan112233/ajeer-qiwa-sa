"use client";

import { useEffect } from "react";
import { buildDualShareLinks } from "@/utils/shareLinks";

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
  copiedId: string | null;
  onCopy: (origin: string, feedbackKey: string) => void;
  onClose: () => void;
}

/**
 * Minimal confirmation popup opened only after save completion on `/next`.
 * Shows red-text failure notices for any un-saved cloud provider plus
 * Copy actions for both share links and All Record navigation.
 */
export function AdminSaveSuccessModal({
  popup,
  savedPageHref,
  copiedId,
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
  const shareLinks = buildDualShareLinks(popup.token);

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

        <div className="adminSavePopup__dualLinks">
          {shareLinks.map((link, index) => {
            const copyKey = index === 0 ? "popup" : "popup_secondary";
            const isCopied = copiedId === copyKey;
            return (
              <div key={link.key} className="adminSavePopup__linkRow">
                <div className="adminSavePopup__linkMeta">
                  <span className="adminDualLinkItem__label">{link.label}</span>
                  <span className="adminDualLinkItem__badge" dir="ltr">
                    {link.badge}
                  </span>
                </div>
                <div className="adminSavePopup__linkBox" dir="ltr">
                  {link.url}
                </div>
                <button
                  type="button"
                  className={
                    isCopied
                      ? "adminBtn adminBtn--success"
                      : "adminBtn adminBtn--primary"
                  }
                  onClick={() => onCopy(link.origin, copyKey)}
                >
                  {isCopied
                    ? `تم نسخ ${link.label} ✓`
                    : `نسخ ${link.label} (${link.badge})`}
                </button>
              </div>
            );
          })}
        </div>

        <div className="adminSavePopup__actions adminSavePopup__actions--two">
          <a href={savedPageHref} className="adminBtn adminBtn--navy">
            كل السجلات
          </a>
        </div>
      </div>
    </div>
  );
}
