"use client";
import { useEffect, useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import { authStorage } from "../../services/api";
import { useAuth } from "../../hooks/useAuth";
export function ProtectedRoute({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const { refreshMe } = useAuth();
  const [isChecking, setIsChecking] = useState(true);
  const isPublicRoute = pathname === "/login";
  useEffect(() => {
    let isMounted = true;
    async function checkAuth() {
      if (isPublicRoute) {
        setIsChecking(false);
        return;
      }
      const token = authStorage.getToken();
      if (!token) {
        router.replace("/login");
        return;
      }
      const user = await refreshMe();
      if (!user) {
        router.replace("/login");
        return;
      }
      if (isMounted) {
        setIsChecking(false);
      }
    }
    checkAuth();
    return () => {
      isMounted = false;
    };
  }, [isPublicRoute, refreshMe, router]);
  if (isPublicRoute) {
    return <>{children}</>;
  }
  if (isChecking) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-50 text-slate-900 dark:bg-slate-950 dark:text-slate-100">
        <div className="rounded-2xl border border-slate-200 bg-white px-6 py-5 shadow-sm dark:border-slate-800 dark:bg-slate-900">
          <p className="text-sm font-medium">Loading SoftZeno...</p>
        </div>
      </div>
    );
  }
  return <>{children}</>;
}
