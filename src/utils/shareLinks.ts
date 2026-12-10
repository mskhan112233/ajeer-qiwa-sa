import {
  PRIMARY_SHARE_ORIGIN,
  SECONDARY_SHARE_ORIGIN,
} from "@/data/firebaseConfig";

export interface ShareLinkEntry {
  key: "primary" | "secondary";
  label: string;
  badge: string;
  origin: string;
  relativePath: string;
  url: string;
}

/**
 * Builds both canonical public share URLs (Firebase Hosting & Cloudflare Pages)
 * from a verification token so every admin screen displays and copies both consistently.
 */
export function buildDualShareLinks(
  token: string
): readonly [ShareLinkEntry, ShareLinkEntry] {
  const cleanToken = token.trim();
  const relativePath = cleanToken
    ? `/notice-verification/${cleanToken}`
    : "/notice-verification";

  return [
    {
      key: "primary",
      label: "الرابط الأول",
      badge: "web.app",
      origin: PRIMARY_SHARE_ORIGIN,
      relativePath,
      url: `${PRIMARY_SHARE_ORIGIN}${relativePath}`,
    },
    {
      key: "secondary",
      label: "الرابط الثاني",
      badge: "pages.dev",
      origin: SECONDARY_SHARE_ORIGIN,
      relativePath,
      url: `${SECONDARY_SHARE_ORIGIN}${relativePath}`,
    },
  ];
}
