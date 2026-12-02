import { VerificationPage } from "@/components/verification/VerificationPage";

interface NoticeVerificationTokenPageProps {
  params: Promise<{ token: string }>;
}

export default async function NoticeVerificationTokenPage({
  params,
}: NoticeVerificationTokenPageProps) {
  const { token } = await params;

  return <VerificationPage token={token} />;
}
