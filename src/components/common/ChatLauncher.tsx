"use client";

import { CHAT_LAUNCHER_DATA } from "@/data/cookieConsentData";
import { useChatLauncher } from "@/hooks/useChatLauncher";

/**
 * Renders the floating bottom-left support launcher icon matching the live portal.
 */
export function ChatLauncher() {
  const { isPanelOpen, togglePanel, closePanel } = useChatLauncher();

  return (
    <div className="chatLauncherRoot">
      {isPanelOpen && (
        <div
          className="chatLauncherPanel"
          role="dialog"
          aria-label={CHAT_LAUNCHER_DATA.panelTitle}
        >
          <div className="chatLauncherPanel__header">
            <strong className="chatLauncherPanel__title">
              {CHAT_LAUNCHER_DATA.panelTitle}
            </strong>
            <button
              type="button"
              className="chatLauncherPanel__close"
              aria-label="إغلاق"
              onClick={closePanel}
            >
              ×
            </button>
          </div>
          <p className="chatLauncherPanel__subtitle">
            {CHAT_LAUNCHER_DATA.panelSubtitle}
          </p>
          <div className="chatLauncherPanel__links">
            <a
              href={CHAT_LAUNCHER_DATA.phoneHref}
              className="chatLauncherPanel__link"
            >
              {CHAT_LAUNCHER_DATA.phoneLabel}
            </a>
            <a
              href={CHAT_LAUNCHER_DATA.emailHref}
              className="chatLauncherPanel__link"
            >
              {CHAT_LAUNCHER_DATA.emailLabel}
            </a>
          </div>
        </div>
      )}

      <button
        type="button"
        className="chatLauncherButton"
        aria-label={CHAT_LAUNCHER_DATA.ariaLabel}
        aria-expanded={isPanelOpen}
        onClick={togglePanel}
      >
        <img src={CHAT_LAUNCHER_DATA.iconSrc} alt="" />
      </button>
    </div>
  );
}
