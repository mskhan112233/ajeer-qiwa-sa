import { VerificationDocument } from "@/components/verification/VerificationDocument";
import { ADMIN_COPY } from "@/data/adminData";
import type { VerificationNoticeContent } from "@/types/verification";

interface AdminLivePreviewProps {
  content: VerificationNoticeContent;
}

/**
 * Renders a live miniature preview of the main verification document as inputs change.
 */
export function AdminLivePreview({ content }: AdminLivePreviewProps) {
  return (
    <section className="adminCard" aria-labelledby="live-preview-heading">
      <div className="adminCard__header">
        <div className="adminCard__titleWrap">
          <span className="adminCard__step">◉</span>
          <h2 id="live-preview-heading" className="adminCard__title">
            {ADMIN_COPY.livePreviewHeading}
          </h2>
        </div>
      </div>

      <div className="adminPreviewSurface">
        <VerificationDocument content={content} />
      </div>
    </section>
  );
}
