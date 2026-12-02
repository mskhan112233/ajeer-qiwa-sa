import Link from "next/link";
import { ADMIN_COPY } from "@/data/adminData";

interface AdminGeneratedLinkCardProps {
  fullShareUrl: string;
  relativePath: string;
  isCopied: boolean;
  onCopy: () => void;
}

/**
 * Displays the generated shareable notice verification link with Copy and Open actions.
 */
export function AdminGeneratedLinkCard({
  fullShareUrl,
  relativePath,
  isCopied,
  onCopy,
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

      <div className="adminLinkBox" data-testid="generated-share-url">
        {fullShareUrl}
      </div>

      <div className="adminLinkActions">
        <button
          type="button"
          className={
            isCopied
              ? "adminBtn adminBtn--success"
              : "adminBtn adminBtn--primary"
          }
          onClick={onCopy}
        >
          {isCopied ? ADMIN_COPY.copiedLinkLabel : ADMIN_COPY.copyLinkLabel}
        </button>

        <Link
          href={relativePath}
          className="adminBtn adminBtn--navy"
        >
          {ADMIN_COPY.openLinkLabel}
        </Link>
      </div>
    </section>
  );
}
