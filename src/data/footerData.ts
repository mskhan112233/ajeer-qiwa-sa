import type {
  FooterNavColumnData,
  FooterPartnerLogoItem,
  FooterSocialItem,
} from "@/types/layout";

export const FOOTER_NAV_COLUMNS: readonly FooterNavColumnData[] = [
  {
    id: "ajeer",
    title: "أجير",
    links: [
      {
        id: "about",
        label: "عن أجير",
        href: "https://ajeer.qiwa.sa/about",
        openInNewTab: true,
      },
      {
        id: "services",
        label: "خدمات أجير",
        href: "https://ajeer.qiwa.sa/about_notices",
        openInNewTab: true,
      },
    ],
  },
  {
    id: "support",
    title: "الدعم",
    links: [
      {
        id: "support-help",
        label: "الدعم و المساعدة",
        href: "https://ajeer.qiwa.sa/support",
        openInNewTab: true,
      },
      {
        id: "faq",
        label: "الأسئلة الشائعة",
        href: "https://ajeer.qiwa.sa/faq",
        openInNewTab: true,
      },
    ],
  },
  {
    id: "terms-privacy",
    title: "الشروط و الخصوصية",
    links: [
      {
        id: "terms",
        label: "الشروط والأحكام",
        href: "https://ajeer.qiwa.sa/terms",
        openInNewTab: true,
      },
      {
        id: "privacy",
        label: "سياسة الخصوصية",
        href: "https://ajeer.qiwa.sa/privacy_policy",
        openInNewTab: true,
      },
    ],
  },
];

export const FOOTER_SOCIAL_COLUMN_TITLE = "تواصل معنا";

export const FOOTER_SOCIAL_LINKS: readonly FooterSocialItem[] = [
  {
    id: "x-twitter",
    href: "https://twitter.com/AjeerSA",
    openInNewTab: true,
    kind: "image",
    imageSrc: "/images/x-twitter.svg",
    imageAlt: "X",
    mediaStyle: { width: "1.4rem", height: "1.45rem" },
  },
  {
    id: "email",
    href: "mailto:support@ajeer.com.sa",
    ariaLabel: "تواصل معنا عبر البريد الإلكتروني support@ajeer.com.sa",
    openInNewTab: true,
    kind: "icon",
    iconClassName: "icon-send",
    mediaStyle: { fontSize: "1.5rem" },
  },
  {
    id: "phone",
    href: "tel:920011040",
    ariaLabel: "تواصل معنا عبر الهاتف 920011040",
    openInNewTab: false,
    kind: "icon",
    iconClassName: "icon-phone",
    mediaStyle: { fontSize: "1.4rem" },
  },
];

export const FOOTER_PARTNER_LOGOS: readonly FooterPartnerLogoItem[] = [
  {
    id: "mlsd",
    href: "https://mlsd.gov.sa/",
    src: "/images/mlsd-logo.png",
    alt: "MLSD",
    height: 50,
    wrapperPaddingClass: "px-3",
  },
  {
    id: "takamol",
    href: "https://takamolholding.com/",
    src: "/images/takamol-logo.png",
    alt: "Takamol",
    height: 50,
    wrapperPaddingClass: "px-3",
  },
  {
    id: "tamkeen",
    href: "https://tamkeentech.sa/",
    src: "/images/tamkeen-logo-1.svg",
    alt: "Tamkeen",
    height: 50,
    desktopDivider: true,
    wrapperPaddingClass: "px-3",
  },
  {
    id: "dga",
    href: "https://raqmi.dga.gov.sa/platforms/DigitalStamp/ShowCertificate/441",
    src: "/images/digital-govt-auth-logo.svg",
    alt: "Tamkeen",
    maxWidthStyle: "300px",
    wrapperPaddingClass: "px-1",
  },
];
