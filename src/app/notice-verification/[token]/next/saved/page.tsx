import type { Metadata } from "next";
import { AdminSavedLinksPage } from "@/components/admin/AdminSavedLinksPage";

export const metadata: Metadata = {
  title: "أجير | الروابط المحفوظة",
};

export function generateStaticParams() {
  return [{ token: "default" }];
}

interface NoticeVerificationTokenNextSavedPageProps {
  params: Promise<{ token: string }>;
}

export default async function NoticeVerificationTokenNextSavedPage({
  params,
}: NoticeVerificationTokenNextSavedPageProps) {
  const { token } = await params;

  return <AdminSavedLinksPage initialToken={token} />;
}
