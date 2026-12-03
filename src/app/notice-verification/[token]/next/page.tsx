import type { Metadata } from "next";
import { AdminPanelPage } from "@/components/admin/AdminPanelPage";
import { ADMIN_COPY } from "@/data/adminData";

export const metadata: Metadata = {
  title: ADMIN_COPY.pageTitle,
};

export function generateStaticParams() {
  return [{ token: "default" }];
}

interface NoticeVerificationTokenNextPageProps {
  params: Promise<{ token: string }>;
}

export default async function NoticeVerificationTokenNextPage({
  params,
}: NoticeVerificationTokenNextPageProps) {
  const { token } = await params;

  return <AdminPanelPage initialToken={token} />;
}
