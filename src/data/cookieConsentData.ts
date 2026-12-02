import type { ChatLauncherConfig, CookieConsentConfig } from "@/types/layout";

export const COOKIE_CONSENT_DATA: CookieConsentConfig = {
  title: "ملفات تعريف الارتباط",
  descriptionPrefix:
    "نستخدم ملفات تعريف الارتباط الضرورية لضمان عمل منصة أجير بشكل صحيح، وبموافقتك نستخدم أيضاً ملفات تعريف الارتباط الاختيارية لتحسين وظائف الموقع وتحليل أدائه ودعم الإعلانات الموجهة. اقرأ المزيد في",
  privacyLinkLabel: "سياسة الخصوصية",
  privacyLinkHref: "https://ajeer.qiwa.sa/privacy_policy",
  descriptionSuffix: ".",
  confirmLabel: "تأكيد",
  cookieName: "cookie_consent",
  cookieMaxAgeSeconds: 31536000,
  choices: [
    {
      id: "cookieConsentNecessary",
      label: "ملفات تعريف الارتباط الضرورية (مفعّلة دائماً)",
      defaultChecked: true,
      disabled: true,
    },
    {
      id: "cookieConsentOptional",
      label: "ملفات تعريف الارتباط الاختيارية",
      defaultChecked: false,
      disabled: false,
    },
  ],
};

export const CHAT_LAUNCHER_DATA: ChatLauncherConfig = {
  iconSrc: "/images/chat-widget-icon.png",
  iconAlt: "المساعد الرقمي",
  ariaLabel: "المساعد الرقمي - الدعم والمساعدة",
  panelTitle: "خدمة العملاء - أجير",
  panelSubtitle: "يمكنك التواصل معنا عبر القنوات الرسمية التالية:",
  phoneLabel: "الهاتف الموحد: 920011040",
  phoneHref: "tel:920011040",
  emailLabel: "البريد الإلكتروني: support@ajeer.com.sa",
  emailHref: "mailto:support@ajeer.com.sa",
};
