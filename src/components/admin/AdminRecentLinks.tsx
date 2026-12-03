import { ADMIN_COPY } from "@/data/adminData";
import type { AdminRecentLinkItem, NoticeEditTarget } from "@/types/verification";

interface AdminRecentLinksProps {
  items: readonly AdminRecentLinkItem[];
  copiedId: string | null;
  onCopyItem: (token: string, id: string) => void;
  onLoadItem: (token: string, target: NoticeEditTarget) => void;
  onRemoveItem: (id: string, token: string) => void;
  onClearAll: () => void;
}

/**
 * Displays saved recent links created from the admin panel with quick open/copy/load actions.
 */
export function AdminRecentLinks({
  items,
  copiedId,
  onCopyItem,
  onLoadItem,
  onRemoveItem,
  onClearAll,
}: AdminRecentLinksProps) {
  if (items.length === 0) {
    return null;
  }

  return (
    <section className="adminCard" aria-labelledby="recent-links-heading">
      <div className="adminCard__header">
        <div className="adminCard__titleWrap">
          <span className="adminCard__step">{items.length}</span>
          <h2 id="recent-links-heading" className="adminCard__title">
            {ADMIN_COPY.recentLinksHeading}
          </h2>
        </div>
        <button
          type="button"
          className="adminMiniBtn adminMiniBtn--danger"
          onClick={onClearAll}
        >
          {ADMIN_COPY.clearHistoryLabel}
        </button>
      </div>

      <div className="adminHistoryList">
        {items.map((item) => (
          <div key={item.id} className="adminHistoryItem">
            <div className="adminHistoryItem__top">
              <div className="adminHistoryItem__meta">
                <span className="adminHistoryItem__permit">
                  {item.permitNumber}
                </span>
                <span className="adminHistoryItem__worker">
                  {item.workerName}
                </span>
              </div>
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
                onClick={() => onCopyItem(item.token, item.id)}
              >
                {copiedId === item.id ? "تم النسخ ✓" : "نسخ"}
              </button>
              <button
                type="button"
                className="adminMiniBtn"
                onClick={() =>
                  onLoadItem(item.token, {
                    localItemId: item.id,
                    originalToken: item.token,
                  })
                }
              >
                تعديل
              </button>
              <button
                type="button"
                className="adminMiniBtn adminMiniBtn--danger"
                onClick={() => onRemoveItem(item.id, item.token)}
              >
                حذف
              </button>
            </div>
          </div>
        ))}
      </div>
    </section>
  );
}
