import type { Metadata } from "next";
import { AdminConnectPage } from "@/components/admin/AdminConnectPage";

export const metadata: Metadata = {
  title: "أجير | ربط Google Drive و Firebase",
};

export function generateStaticParams() {
  return [{ token: "default" }];
}

interface NoticeVerificationTokenNextConnectPageProps {
  params: Promise<{ token: string }>;
}

export default async function NoticeVerificationTokenNextConnectPage({
  params,
}: NoticeVerificationTokenNextConnectPageProps) {
  const { token } = await params;

  return <AdminConnectPage initialToken={token} />;
}
