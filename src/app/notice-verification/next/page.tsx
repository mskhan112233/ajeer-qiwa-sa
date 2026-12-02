import type { Metadata } from "next";
import { AdminPanelPage } from "@/components/admin/AdminPanelPage";
import { ADMIN_COPY } from "@/data/adminData";

export const metadata: Metadata = {
  title: ADMIN_COPY.pageTitle,
};

export default function NoticeVerificationNextAdminPage() {
  return <AdminPanelPage />;
}
