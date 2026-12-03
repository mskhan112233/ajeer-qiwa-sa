"use client";

import { VerificationDocument } from "@/components/verification/VerificationDocument";
import { useNoticeVerification } from "@/hooks/useNoticeVerification";
import { useRouteToken } from "@/hooks/useRouteToken";

interface VerificationPageProps {
  token?: string;
}

/**
 * Renders the main notice verification section with resolved verification state.
 */
export function VerificationPage({ token }: VerificationPageProps) {
  const resolvedToken = useRouteToken(token);
  const { content } = useNoticeVerification(resolvedToken);

  return (
    <main className="verification-page">
      <VerificationDocument content={content} />
    </main>
  );
}
