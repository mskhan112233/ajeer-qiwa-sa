import type { Metadata } from "next";
import { AdminSavedLinksPage } from "@/components/admin/AdminSavedLinksPage";

export const metadata: Metadata = {
  title: "أجير | الروابط المحفوظة",
};

export default function NoticeVerificationNextSavedPage() {
  return <AdminSavedLinksPage />;
}
