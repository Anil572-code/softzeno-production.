"use client";
import { useEffect } from "react";
type UseEscapeKeyOptions = {
  enabled?: boolean;
  stopPropagation?: boolean;
};
export function useEscapeKey(
  onEscape: () => void,
  options: UseEscapeKeyOptions = {},
) {
  const { enabled = true, stopPropagation = true } = options;
  useEffect(() => {
    if (!enabled) return;
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key !== "Escape") return;
      if (stopPropagation) {
        event.stopPropagation();
      }
      onEscape();
    }
    document.addEventListener("keydown", handleKeyDown, true);
    return () => {
      document.removeEventListener("keydown", handleKeyDown, true);
    };
  }, [enabled, onEscape, stopPropagation]);
}
