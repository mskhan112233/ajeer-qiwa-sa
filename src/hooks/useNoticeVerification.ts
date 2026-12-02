import {
  DEFAULT_VERIFICATION_TOKEN,
  INVALID_VERIFICATION_CONTENT,
  VALID_VERIFICATION_CONTENT,
} from "@/data/verificationData";
import type {
  DecodedNoticeTokenPreview,
  VerificationNoticeContent,
} from "@/types/verification";
import { parseNoticeToken } from "@/utils/noticeToken";

/**
 * Resolves notice verification presentation data for the given verification token.
 */
export function useNoticeVerification(token?: string): {
  content: VerificationNoticeContent;
  tokenPreview: DecodedNoticeTokenPreview;
} {
  const effectiveToken = token?.trim() || DEFAULT_VERIFICATION_TOKEN;
  const tokenPreview = parseNoticeToken(effectiveToken);

  const isValidPermitToken =
    effectiveToken === DEFAULT_VERIFICATION_TOKEN ||
    (tokenPreview.isJwtFormat && tokenPreview.status === "valid");

  if (!isValidPermitToken) {
    return {
      content: INVALID_VERIFICATION_CONTENT,
      tokenPreview,
    };
  }

  const permitNumber = tokenPreview.id
    ? `TQ${tokenPreview.id}`
    : VALID_VERIFICATION_CONTENT.tables[0].rows[0][0].value;
  const startDate =
    tokenPreview.startAt ??
    VALID_VERIFICATION_CONTENT.tables[0].rows[1][0].value;
  const endDate =
    tokenPreview.endAt ??
    VALID_VERIFICATION_CONTENT.tables[0].rows[1][1].value;

  const tables = VALID_VERIFICATION_CONTENT.tables.map((section) => {
    if (section.id !== "permit-data") {
      return section;
    }

    return {
      ...section,
      rows: [
        [
          { label: section.rows[0][0].label, value: permitNumber },
          section.rows[0][1],
        ],
        [
          { label: section.rows[1][0].label, value: startDate },
          { label: section.rows[1][1].label, value: endDate },
        ],
      ] as const,
    };
  });

  return {
    content: {
      ...VALID_VERIFICATION_CONTENT,
      tables,
    },
    tokenPreview,
  };
}
