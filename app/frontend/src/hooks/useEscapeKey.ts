"use client";
import { useEffect } from "react";
export function useEscapeKey(
  callback: () => void,
  options?: {
    enabled?: boolean;
    capture?: boolean;
    stopPropagation?: boolean;
  },
) {
  const enabled = options?.enabled ?? true;
  const capture = options?.capture ?? true;
  const stopPropagation = options?.stopPropagation ?? true;
  useEffect(() => {
    if (!enabled) return;
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key !== "Escape") return;
      event.preventDefault();
      if (stopPropagation) {
        event.stopPropagation();
        event.stopImmediatePropagation();
      }
      callback();
    }
    document.addEventListener("keydown", handleKeyDown, capture);
    return () => {
      document.removeEventListener("keydown", handleKeyDown, capture);
    };
  }, [callback, enabled, capture, stopPropagation]);
}
