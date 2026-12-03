import { AppShell } from "@/components/layout/AppShell";
import { VerificationPage } from "@/components/verification/VerificationPage";

export function generateStaticParams() {
  return [{ token: "default" }];
}

interface NoticeVerificationTokenPageProps {
  params: Promise<{ token: string }>;
}

export default async function NoticeVerificationTokenPage({
  params,
}: NoticeVerificationTokenPageProps) {
  const { token } = await params;

  return (
    <AppShell>
      <VerificationPage token={token} />
    </AppShell>
  );
}
