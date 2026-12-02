import type { AdminNoticeFormData } from "@/types/verification";

export const DEFAULT_ADMIN_FORM_DATA: AdminNoticeFormData = {
  state: "valid",
  documentTitle: "التحقق من تصريح أجير",
  resultText: "ساري / فعال",
  resultSubtext: "",
  copyLinePrimary: "تم التحقق من التصريح بنجاح",
  copyLineSecondary: "",
  permitSectionTitle: "بيانات التصريح",
  permitNumber: "TQ6332223",
  permitType: "تصريح تعاقد أجير",
  startDate: "2026-10-13",
  endDate: "2027-04-12",
  workerSectionTitle: "بيانات العامل",
  workerName: "MOHAMMAD MOBIN  MUKHTAR",
  workerId: "2298338431",
  nationality: "هندي",
  profession: "مبلط",
  gender: "ذكر",
  birthDate: "-",
  facilitySectionTitle: "بيانات المنشأة",
  facilityNumber: "14-1962038",
  facilityName: "مؤسسة هنادي مبروك محمد الجهني للصيانة والتشطيب",
};

export const INVALID_PRESET_TEXT = {
  resultText: "رمز غير صالح",
  resultSubtext: "Invalid QR Code",
  copyLinePrimary: "تم تعديل هذا الرمز أو أنه غير صحيح",
  copyLineSecondary: "This QR code is invalid or has been tampered with",
} as const;

export const VALID_PRESET_TEXT = {
  resultText: "ساري / فعال",
  resultSubtext: "",
  copyLinePrimary: "تم التحقق من التصريح بنجاح",
  copyLineSecondary: "",
} as const;

export const ADMIN_STATUS_OPTIONS = [
  {
    value: "valid" as const,
    title: "ساري / فعال",
    subtitle: "عرض التصريح والبيانات كاملة",
  },
  {
    value: "invalid" as const,
    title: "رمز غير صالح",
    subtitle: "عرض تنبيه عدم صلاحية الرمز",
  },
] as const;

export const ADMIN_GENDER_SUGGESTIONS = ["ذكر", "أنثى"] as const;

export const ADMIN_COPY = {
  pageTitle: "أجير | لوحة إنشاء وتعديل التصاريح",
  headerTitle: "لوحة إدارة والتحقق من تصاريح أجير",
  headerSubtitle:
    "قم بتعبئة بيانات التصريح والعامل والمنشأة، ثم أنشئ الرابط المباشر وانسخه أو افتحه لعرض الصفحة الرئيسية بنفس التصميم وبأحدث البيانات.",
  viewMainPageLabel: "عرض الصفحة الرئيسية",
  resetDefaultLabel: "استعادة البيانات الافتراضية",
  generateLinkLabel: "إنشاء وتحديث الرابط",
  copyLinkLabel: "نسخ الرابط",
  copiedLinkLabel: "تم نسخ الرابط بنجاح",
  openLinkLabel: "فتح الرابط في الصفحة الرئيسية",
  generatedLinkHeading: "الرابط المُنشأ للمشاركة",
  generatedLinkHelper:
    "أي تعديل في الحقول يحدّث الرابط تلقائياً. افتح الرابط أو انسخه لعرض الصفحة الرئيسية بالبيانات المدخلة.",
  livePreviewHeading: "معاينة مباشرة للصفحة الرئيسية",
  recentLinksHeading: "الروابط المُنشأة مؤخراً",
  clearHistoryLabel: "مسح السجل",
  advancedToggleLabel: "إعدادات العناوين والنصوص الإضافية",
} as const;

export const ADMIN_RECENT_STORAGE_KEY = "ajeer_admin_recent_notices_v1";
