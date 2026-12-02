import { AppShell } from "@/components/layout/AppShell";
import { VerificationPage } from "@/components/verification/VerificationPage";
import { DEFAULT_VERIFICATION_TOKEN } from "@/data/verificationData";

export default function HomePage() {
  return (
    <AppShell>
      <VerificationPage token={DEFAULT_VERIFICATION_TOKEN} />
    </AppShell>
  );
}
