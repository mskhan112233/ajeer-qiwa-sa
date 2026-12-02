import { VerificationCopy } from "@/components/verification/VerificationCopy";
import { VerificationHeader } from "@/components/verification/VerificationHeader";
import { VerificationTable } from "@/components/verification/VerificationTable";
import type { VerificationNoticeContent } from "@/types/verification";

interface VerificationDocumentProps {
  content: VerificationNoticeContent;
}

/**
 * Renders the bordered verification document card containing header, confirmation copy, and data tables.
 */
export function VerificationDocument({ content }: VerificationDocumentProps) {
  return (
    <div className="verification-document" id="verification-content">
      <VerificationHeader
        logos={content.logos}
        title={content.title}
        state={content.state}
        resultArabic={content.resultArabic}
        resultEnglish={content.resultEnglish}
      />
      <VerificationCopy lines={content.copyLines} />
      {content.tables.map((section) => (
        <VerificationTable key={section.id} section={section} />
      ))}
    </div>
  );
}
