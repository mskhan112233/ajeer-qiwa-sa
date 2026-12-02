import type {
  VerificationLogoItem,
  VerificationNoticeContent,
} from "@/types/verification";

export const DEFAULT_VERIFICATION_TOKEN =
  "eyJ0eXAiOiJKV1QiLCJhbGciOiJIUzI1NiJ9.eyJzZXJ2aWNlIjoidGFxYXVsIiwiaWQiOiI2MzMyMjIzIiwiaWF0IjoxNzkxNzk0MDU3LCJzdGF0dXMiOiJ2YWxpZCIsInN0YXJ0X2F0IjoiMjAyNi0xMC0xMyIsImVuZF9hdCI6IjIwMjctMDQtMTIifQ.k64sNAfuArzCGoOcgOh-6KYQASrJQRdB6Y-YaqyqVg8";

const VALID_VERIFICATION_LOGOS: readonly VerificationLogoItem[] = [
  {
    id: "ajeer-doc-logo",
    src: "/images/ajeer-logo.png",
    alt: "أجير",
    modifierClassName: "verification-logo--ajeer",
  },
  {
    id: "hrsd-doc-logo",
    src: "/images/mlsd-logo.png",
    alt: "وزارة الموارد البشرية والتنمية الاجتماعية",
    modifierClassName: "verification-logo--hrsd",
  },
];

const INVALID_VERIFICATION_LOGOS: readonly VerificationLogoItem[] = [
  {
    id: "ajeer-doc-logo",
    src: "/images/ajeer-logo.png",
    alt: "Ajeer",
    modifierClassName: "verification-logo--ajeer",
  },
  {
    id: "hrsd-doc-logo",
    src: "/images/mlsd-logo.png",
    alt: "MHRSD",
    modifierClassName: "verification-logo--hrsd",
  },
];

export const VALID_VERIFICATION_CONTENT: VerificationNoticeContent = {
  state: "valid",
  title: "التحقق من تصريح أجير",
  resultArabic: "ساري / فعال",
  copyLines: ["تم التحقق من التصريح بنجاح"],
  logos: VALID_VERIFICATION_LOGOS,
  tables: [
    {
      id: "permit-data",
      title: "بيانات التصريح",
      rows: [
        [
          { label: "رقم التصريح", value: "TQ6332223" },
          { label: "نوع التصريح", value: "تصريح تعاقد أجير" },
        ],
        [
          { label: "تاريخ بداية التصريح", value: "2026-10-13" },
          { label: "تاريخ نهاية التصريح", value: "2027-04-12" },
        ],
      ],
    },
    {
      id: "worker-data",
      title: "بيانات العامل",
      rows: [
        [
          { label: "اسم العامل", value: "MOHAMMAD MOBIN  MUKHTAR" },
          { label: "رقم الهوية / الإقامة", value: "2298338431" },
        ],
        [
          { label: "الجنسية", value: "هندي" },
          { label: "المهنة", value: "مبلط" },
        ],
        [
          { label: "الجنس", value: "ذكر" },
          { label: "تاريخ الميلاد", value: "-" },
        ],
      ],
    },
    {
      id: "facility-data",
      title: "بيانات المنشأة",
      rows: [
        [
          { label: "رقم المنشأة", value: "14-1962038" },
          {
            label: "اسم المنشأة",
            value: "مؤسسة هنادي مبروك محمد الجهني للصيانة والتشطيب",
          },
        ],
      ],
    },
  ],
};

export const INVALID_VERIFICATION_CONTENT: VerificationNoticeContent = {
  state: "invalid",
  title: "التحقق من تصريح أجير",
  resultArabic: "رمز غير صالح",
  resultEnglish: "Invalid QR Code",
  copyLines: [
    "تم تعديل هذا الرمز أو أنه غير صحيح",
    "This QR code is invalid or has been tampered with",
  ],
  logos: INVALID_VERIFICATION_LOGOS,
  tables: [],
};
