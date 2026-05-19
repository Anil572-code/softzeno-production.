"use client";
import { useEffect } from "react";
import { apiRequest } from "../services/api";
import {
  forceLogout,
  getStoredToken,
  isTokenExpired,
} from "../services/auth-session";
export function useAuthSessionGuard(enabled = true) {
  useEffect(() => {
    if (!enabled) return;
    let isChecking = false;
    async function verifySession() {
      if (isChecking) return;
      const token = getStoredToken();
      if (!token) {
        forceLogout();
        return;
      }
      if (isTokenExpired(token)) {
        forceLogout();
        return;
      }
      try {
        isChecking = true;
        await apiRequest("/auth/me");
      } catch {
        forceLogout();
      } finally {
        isChecking = false;
      }
    }
    verifySession();
    function handleVisibilityChange() {
      if (document.visibilityState === "visible") {
        verifySession();
      }
    }
    function handleFocus() {
      verifySession();
    }
    document.addEventListener("visibilitychange", handleVisibilityChange);
    window.addEventListener("focus", handleFocus);
    return () => {
      document.removeEventListener("visibilitychange", handleVisibilityChange);
      window.removeEventListener("focus", handleFocus);
    };
  }, [enabled]);
}
