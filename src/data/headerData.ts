import type { HeaderLogoItem } from "@/types/layout";

export const HEADER_LOGOS: readonly HeaderLogoItem[] = [
  {
    id: "ajeer",
    href: "/",
    src: "/images/ajeer-logo.png",
    alt: "Qiwa Ajeer",
    isRightModifier: false,
    openInNewTab: false,
  },
  {
    id: "mlsd",
    href: "https://mlsd.gov.sa/",
    src: "/images/mlsd-logo.png",
    alt: "MLSD",
    isRightModifier: true,
    openInNewTab: true,
  },
];
