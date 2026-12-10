"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { ADMIN_COPY } from "@/data/adminData";
import {
  savePendingEditTarget,
  useAdminNoticeBuilder,
} from "@/hooks/useAdminNoticeBuilder";
import { useCloudStorageSync } from "@/hooks/useCloudStorageSync";
import { useRouteToken } from "@/hooks/useRouteToken";
import type {
  AdminRecentLinkItem,
  NoticeEditTarget,
  SyncedNoticeRecord,
  VerificationResultState,
} from "@/types/verification";
import { buildDualShareLinks } from "@/utils/shareLinks";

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

function AdminSavedLinksContent({ initialToken }: { initialToken?: string }) {
  const [viewMode, setViewMode] = useState<SavedLinksViewMode>("grid");
  const [searchQuery, setSearchQuery] = useState<string>("");
  const [deletingKey, setDeletingKey] = useState<string | null>(null);
  const lastLoadKeyRef = useRef<string | null>(null);

  const { copiedId, recentLinks, copyShareUrl, removeHistoryItem } =
    useAdminNoticeBuilder(initialToken);

  const {
    isAuthReady,
    isConnected,
    isLoadingNotices,
    cloudNotices,
    deleteCloudNotice,
    quickLoadCloudLinks,
  } = useCloudStorageSync({ autoLoadMode: "saved" });

  useEffect(() => {
    if (!isAuthReady) {
      return;
    }
    const loadKey = isConnected ? "connected" : "offline";
    if (lastLoadKeyRef.current === loadKey) {
      return;
    }
    lastLoadKeyRef.current = loadKey;
    void quickLoadCloudLinks();
  }, [isAuthReady, isConnected, quickLoadCloudLinks]);

  const items = useMemo<CombinedSavedLinkItem[]>(() => {
    const byToken = new Map<string, CombinedSavedLinkItem>();

    for (const cloud of cloudNotices) {
      byToken.set(cloud.token, {
        key: `cloud_${cloud.id}`,
        token: cloud.token,
        permitNumber: cloud.permitNumber || "-",
        workerName: cloud.form.workerName || "-",
        state: cloud.status,
        sourceLabel:
          cloud.storageSource === "local"
            ? "محلي"
            : cloud.storageSource === "drive"
              ? "Google Drive"
              : cloud.storageSource === "both" || cloud.driveFileId
                ? "Drive + Firebase"
                : "Firebase",
        driveEmail: cloud.driveAccountEmail,
        cloudRecord: cloud,
        sortDate: cloud.updatedAt || cloud.createdAt,
      });
    }

    for (const local of recentLinks) {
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
  }, [cloudNotices, recentLinks]);

  const filteredItems = useMemo(() => {
    const query = searchQuery.trim().toLowerCase();
    if (!query) {
      return items;
    }

    return items.filter((item) => {
      const statusText = item.state === "valid" ? "ساري / فعال" : "غير صالح";
      const sharePath = `/notice-verification/${item.token}`;
      const [primaryLink, secondaryLink] = buildDualShareLinks(item.token);
      const searchableParts = [
        item.permitNumber,
        item.workerName,
        statusText,
        item.token,
        sharePath,
        primaryLink.url,
        secondaryLink.url,
        item.driveEmail ?? "",
        item.cloudRecord?.shareUrl ?? "",
        item.cloudRecord?.form.workerId ?? "",
        item.cloudRecord?.form.facilityName ?? "",
        item.cloudRecord?.form.facilityNumber ?? "",
      ];

      return searchableParts.some((part) =>
        part.toLowerCase().includes(query)
      );
    });
  }, [items, searchQuery]);

  const backToAdminHref = initialToken
    ? `/notice-verification/${initialToken}/next`
    : "/next";

  const buildEditTarget = (item: CombinedSavedLinkItem): NoticeEditTarget => ({
    cloudNoticeId: item.cloudRecord?.id,
    driveFileId: item.cloudRecord?.driveFileId,
    driveFolderId: item.cloudRecord?.driveFolderId,
    driveAccountEmail: item.cloudRecord?.driveAccountEmail,
    localItemId: item.localItem?.id,
    originalToken: item.token,
    formData: item.cloudRecord?.form,
  });

  const handleDelete = async (item: CombinedSavedLinkItem) => {
    setDeletingKey(item.key);
    try {
      if (item.cloudRecord) {
        const ok = await deleteCloudNotice(item.cloudRecord);
        if (!ok) {
          return;
        }
      }

      if (item.localItem) {
        removeHistoryItem(item.localItem.id, item.localItem.token);
      } else if (item.cloudRecord) {
        removeHistoryItem(item.cloudRecord.id, item.cloudRecord.token);
      }
    } finally {
      setDeletingKey(null);
    }
  };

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
            <h1 className="adminHeader__title">الروابط المحفوظة</h1>
            <span className="adminModalHeader__count">{items.length}</span>
          </div>

          <div className="adminHeader__actions">
            <a href={backToAdminHref} className="adminBtn adminBtn--outline">
              ← العودة إلى لوحة التصاريح
            </a>
            <Link href="/" className="adminBtn adminBtn--navy">
              {ADMIN_COPY.viewMainPageLabel}
            </Link>
          </div>
        </div>
      </header>

      <main className="adminContainer">
        <section className="adminCard adminSavedScreenCard">
          <div className="adminSavedScreenToolbar">
            <div className="adminModalHeader__titleGroup">
              <h2 className="adminModalHeader__title">
                جميع التصاريح والروابط المحفوظة
              </h2>
              <span className="adminModalHeader__count">
                {filteredItems.length}
              </span>
              {isLoadingNotices ? (
                <span className="adminModalHeader__loading">
                  جاري التحميل...
                </span>
              ) : null}
            </div>

            <div className="adminSavedToolbarActions">
              <div className="adminSavedSearchWrap">
                <svg
                  width="16"
                  height="16"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2.2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  className="adminSavedSearchIcon"
                  aria-hidden="true"
                >
                  <circle cx="11" cy="11" r="8" />
                  <line x1="21" y1="21" x2="16.65" y2="16.65" />
                </svg>
                <input
                  id="saved-links-search"
                  name="savedLinksSearch"
                  type="search"
                  value={searchQuery}
                  onChange={(event) => setSearchQuery(event.target.value)}
                  placeholder="ابحث بالاسم، رقم التصريح، أو الرابط..."
                  aria-label="البحث في الروابط المحفوظة"
                  className="adminSavedSearchInput"
                />
                {searchQuery ? (
                  <button
                    type="button"
                    aria-label="مسح البحث"
                    className="adminSavedSearchClear"
                    onClick={() => setSearchQuery("")}
                  >
                    ✕
                  </button>
                ) : null}
              </div>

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
            </div>
          </div>

          {filteredItems.length === 0 ? (
            <div className="adminModalEmpty">
              {items.length === 0
                ? isLoadingNotices
                  ? "جاري جلب الروابط من Firebase و Google Drive..."
                  : "لا توجد روابط محفوظة بعد."
                : "لا توجد نتائج مطابقة للبحث."}
            </div>
          ) : (
            <div
              className={
                viewMode === "grid"
                  ? "adminSavedLinksGrid"
                  : "adminSavedLinksList"
              }
            >
              {filteredItems.map((item) => {
                const isDeleting = deletingKey === item.key;
                const dualLinks = buildDualShareLinks(item.token);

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
                      <a
                        href={`/notice-verification/${item.token}/next`}
                        className="adminSavedActionBtn adminSavedActionBtn--edit"
                        aria-disabled={isDeleting}
                        onClick={(event) => {
                          if (isDeleting) {
                            event.preventDefault();
                            return;
                          }
                          savePendingEditTarget(buildEditTarget(item));
                        }}
                      >
                        تعديل
                      </a>

                      {dualLinks.map((link, linkIdx) => {
                        const copyKey =
                          linkIdx === 0 ? item.key : `${item.key}_secondary`;
                        const isCopied = copiedId === copyKey;
                        return (
                          <button
                            key={link.key}
                            type="button"
                            className={
                              isCopied
                                ? "adminSavedActionBtn adminSavedActionBtn--copied"
                                : "adminSavedActionBtn adminSavedActionBtn--copy"
                            }
                            disabled={isDeleting}
                            onClick={() =>
                              void copyShareUrl(item.token, copyKey, link.origin)
                            }
                          >
                            {isCopied
                              ? `تم النسخ ${linkIdx + 1} ✓`
                              : `نسخ ${linkIdx + 1}`}
                          </button>
                        );
                      })}

                      <button
                        type="button"
                        className="adminSavedActionBtn adminSavedActionBtn--delete"
                        disabled={isDeleting}
                        onClick={() => void handleDelete(item)}
                      >
                        {isDeleting ? "جاري الحذف..." : "حذف"}
                      </button>
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </section>
      </main>
    </div>
  );
}

/**
 * Full-screen Saved Links manager page mounted at `/next/saved` routes.
 */
export function AdminSavedLinksPage({
  initialToken,
}: {
  initialToken?: string;
}) {
  const resolvedToken = useRouteToken(initialToken);

  return (
    <AdminSavedLinksContent
      key={resolvedToken ?? "default"}
      initialToken={resolvedToken}
    />
  );
}
