"use client";
import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import type { AuthUser } from "../types";
import { api, authStorage } from "../services/api";
export function useAuth() {
  const router = useRouter();
  const [user, setUser] = useState<AuthUser | null>(() => authStorage.getUser());
  const [token, setToken] = useState<string | null>(() => authStorage.getToken());
  const [isLoading, setIsLoading] = useState(false);
  const refreshMe = useCallback(async () => {
    const storedToken = authStorage.getToken();
    if (!storedToken) {
      setUser(null);
      setToken(null);
      return null;
    }
    try {
      setIsLoading(true);
      const me = await api.me();
      authStorage.setUser(me);
      setUser(me);
      setToken(storedToken);
      return me;
    } catch {
      authStorage.clear();
      setUser(null);
      setToken(null);
      return null;
    } finally {
      setIsLoading(false);
    }
  }, []);
  const login = useCallback(
    async (email: string, password: string) => {
      setIsLoading(true);
      try {
        const result = await api.login(email, password);
        authStorage.setToken(result.accessToken);
        setToken(result.accessToken);
        const me = await api.me();
        authStorage.setUser(me);
        setUser(me);
        router.replace("/dashboard");
        return {
          user: me,
          mustChangePassword: result.mustChangePassword ?? false,
        };
      } finally {
        setIsLoading(false);
      }
    },
    [router],
  );
  const logout = useCallback(() => {
    api.logout();
    setUser(null);
    setToken(null);
    router.replace("/login");
  }, [router]);
  useEffect(() => {
    if (token && !user) {
      refreshMe();
    }
  }, [token, user, refreshMe]);
  return {
    user,
    token,
    isAuthenticated: Boolean(token && user),
    isLoading,
    login,
    logout,
    refreshMe,
  };
}
