import { VerificationDocument } from "@/components/verification/VerificationDocument";
import { useNoticeVerification } from "@/hooks/useNoticeVerification";

interface VerificationPageProps {
  token?: string;
}

/**
 * Renders the main notice verification section with resolved verification state.
 */
export function VerificationPage({ token }: VerificationPageProps) {
  const { content } = useNoticeVerification(token);

  return (
    <main className="verification-page">
      <VerificationDocument content={content} />
    </main>
  );
}
