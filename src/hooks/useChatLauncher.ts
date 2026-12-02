"use client";

import { useCallback, useEffect, useState } from "react";

/**
 * Controls interactive state for the floating customer assistance launcher button.
 */
export function useChatLauncher() {
  const [isPanelOpen, setIsPanelOpen] = useState<boolean>(false);

  const togglePanel = useCallback(() => {
    setIsPanelOpen((prev) => !prev);
  }, []);

  const closePanel = useCallback(() => {
    setIsPanelOpen(false);
  }, []);

  useEffect(() => {
    if (!isPanelOpen) {
      return;
    }

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setIsPanelOpen(false);
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => {
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [isPanelOpen]);

  return {
    isPanelOpen,
    togglePanel,
    closePanel,
  };
}
