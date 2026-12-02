import { DEFAULT_VERIFICATION_TOKEN } from "@/data/verificationData";
import type {
  DecodedNoticeTokenPreview,
  VerificationNoticeContent,
} from "@/types/verification";
import { parseNoticeToken } from "@/utils/noticeToken";
import { buildVerificationContentFromToken } from "@/utils/verificationBuilder";

/**
 * Resolves notice verification presentation data for the given verification token.
 */
export function useNoticeVerification(token?: string): {
  content: VerificationNoticeContent;
  tokenPreview: DecodedNoticeTokenPreview;
} {
  const effectiveToken = token?.trim() || DEFAULT_VERIFICATION_TOKEN;
  const tokenPreview = parseNoticeToken(effectiveToken);
  const content = buildVerificationContentFromToken(tokenPreview);

  return {
    content,
    tokenPreview,
  };
}
