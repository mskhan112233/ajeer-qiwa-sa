import type { Metadata } from "next";
import { AdminConnectPage } from "@/components/admin/AdminConnectPage";

export const metadata: Metadata = {
  title: "أجير | ربط Google Drive و Firebase",
};

export default function NoticeVerificationNextConnectPage() {
  return <AdminConnectPage />;
}
