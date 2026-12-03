import type { Metadata } from "next";
import type { ReactNode } from "react";
import { FirebaseInitializer } from "@/components/common/FirebaseInitializer";
import { SITE_METADATA } from "@/data/siteMetadata";
import "./globals.css";

export const metadata: Metadata = {
  title: SITE_METADATA.title,
  description: SITE_METADATA.description,
  icons: {
    icon: SITE_METADATA.faviconPath,
    shortcut: SITE_METADATA.faviconPath,
  },
  openGraph: {
    siteName: SITE_METADATA.ogSiteName,
    type: "website",
    title: "",
    description: SITE_METADATA.description,
    url: SITE_METADATA.ogUrl,
  },
  twitter: {
    card: "summary_large_image",
    title: "",
    description: SITE_METADATA.description,
  },
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html
      lang="ar"
      dir="rtl"
      data-scroll-behavior="smooth"
      suppressHydrationWarning
    >
      <body suppressHydrationWarning>
        <FirebaseInitializer />
        {children}
      </body>
    </html>
  );
}
