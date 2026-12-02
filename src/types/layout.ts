import type { CSSProperties } from "react";

export interface HeaderLogoItem {
  id: string;
  href: string;
  src: string;
  alt: string;
  isRightModifier?: boolean;
  openInNewTab?: boolean;
}

export interface FooterNavLinkItem {
  id: string;
  label: string;
  href: string;
  openInNewTab?: boolean;
}

export interface FooterNavColumnData {
  id: string;
  title: string;
  links: FooterNavLinkItem[];
}

export interface FooterSocialItem {
  id: string;
  href: string;
  ariaLabel?: string;
  openInNewTab?: boolean;
  kind: "image" | "icon";
  imageSrc?: string;
  imageAlt?: string;
  iconClassName?: string;
  mediaStyle: CSSProperties;
}

export interface FooterPartnerLogoItem {
  id: string;
  href: string;
  src: string;
  alt: string;
  height?: number;
  maxWidthStyle?: string;
  desktopDivider?: boolean;
  wrapperPaddingClass: string;
}

export interface CookieConsentChoice {
  id: string;
  label: string;
  defaultChecked: boolean;
  disabled: boolean;
}

export interface CookieConsentConfig {
  title: string;
  descriptionPrefix: string;
  privacyLinkLabel: string;
  privacyLinkHref: string;
  descriptionSuffix: string;
  confirmLabel: string;
  cookieName: string;
  cookieMaxAgeSeconds: number;
  choices: CookieConsentChoice[];
}

export interface ChatLauncherConfig {
  iconSrc: string;
  iconAlt: string;
  ariaLabel: string;
  panelTitle: string;
  panelSubtitle: string;
  phoneLabel: string;
  phoneHref: string;
  emailLabel: string;
  emailHref: string;
}

export interface SiteMetadataConfig {
  title: string;
  description: string;
  faviconPath: string;
  ogSiteName: string;
  ogUrl: string;
  twitterUrl: string;
}
