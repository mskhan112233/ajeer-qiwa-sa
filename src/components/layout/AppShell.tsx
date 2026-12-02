import type { ReactNode } from "react";
import { ChatLauncher } from "@/components/common/ChatLauncher";
import { CookieConsentBar } from "@/components/common/CookieConsentBar";
import { Footer } from "@/components/layout/Footer";
import { Header } from "@/components/layout/Header";

interface AppShellProps {
  children: ReactNode;
}

/**
 * Wraps pages in the standard Ajeer application header, content container, footer, and overlays.
 */
export function AppShell({ children }: AppShellProps) {
  return (
    <>
      <div className="qiwa-ajeer-app">
        <Header />
        <div className="appBody">
          <div className="content" id="content">
            <div>{children}</div>
          </div>
        </div>
        <Footer />
      </div>
      <CookieConsentBar />
      <ChatLauncher />
    </>
  );
}
