import type { MouseEvent } from "react";
import { ADMIN_COPY } from "@/data/adminData";
import type { ShareLinkEntry } from "@/utils/shareLinks";

interface AdminGeneratedLinkCardProps {
  shareLinks: readonly [ShareLinkEntry, ShareLinkEntry];
  copiedId: string | null;
  onCopy: (origin: string, feedbackKey: string) => void;
  onOpen?: (event: MouseEvent<HTMLAnchorElement>, targetUrl: string) => void;
}

/**
 * Displays both generated shareable notice verification links (Firebase Hosting & Cloudflare Pages)
 * with Copy and Open actions for each URL.
 */
export function AdminGeneratedLinkCard({
  shareLinks,
  copiedId,
  onCopy,
  onOpen,
}: AdminGeneratedLinkCardProps) {
  return (
    <section className="adminCard" aria-labelledby="generated-link-heading">
      <div className="adminCard__header">
        <div className="adminCard__titleWrap">
          <span className="adminCard__step">★</span>
          <h2 id="generated-link-heading" className="adminCard__title">
            {ADMIN_COPY.generatedLinkHeading}
          </h2>
        </div>
      </div>

      <p className="adminLinkHelper">{ADMIN_COPY.generatedLinkHelper}</p>

      <div className="adminDualLinksStack">
        {shareLinks.map((link, index) => {
          const copyKey = index === 0 ? "main" : "main_secondary";
          const isCopied = copiedId === copyKey;

          return (
            <div key={link.key} className="adminDualLinkItem">
              <div className="adminDualLinkItem__header">
                <span className="adminDualLinkItem__label">{link.label}</span>
                <span className="adminDualLinkItem__badge" dir="ltr">
                  {link.badge}
                </span>
              </div>

              <div
                className="adminLinkBox"
                data-testid={
                  index === 0
                    ? "generated-share-url"
                    : "generated-share-url-secondary"
                }
              >
                {link.url}
              </div>

              <div className="adminLinkActions">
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
                    ? ADMIN_COPY.copiedLinkLabel
                    : `نسخ ${link.label}`}
                </button>

                <a
                  href={link.url}
                  className="adminBtn adminBtn--navy"
                  onClick={(event) => onOpen?.(event, link.url)}
                >
                  فتح {link.label}
                </a>
              </div>
            </div>
          );
        })}
      </div>
    </section>
  );
}
