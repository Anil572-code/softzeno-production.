"use client";
import { usePathname } from "next/navigation";
import { MobileBottomNav } from "./mobile-bottom-nav";
import { ProtectedRoute } from "./protected-route";
import { Sidebar } from "./sidebar";
import { Topbar } from "./topbar";
export function AppShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const isLoginPage = pathname === "/login";
  if (isLoginPage) {
    return <>{children}</>;
  }
  return (
    <ProtectedRoute>
      <div className="relative min-h-screen overflow-hidden bg-[var(--app-bg)] text-[var(--foreground)]">
        <div className="pointer-events-none fixed inset-0 z-0 overflow-hidden bg-[var(--app-bg)]">
          <div className="absolute inset-0 bg-[radial-gradient(circle_at_0%_0%,rgba(124,58,237,0.18),transparent_28%)] dark:bg-[radial-gradient(circle_at_0%_0%,rgba(124,58,237,0.18),transparent_28%)]" />
          <div className="absolute inset-0 bg-[radial-gradient(circle_at_100%_5%,rgba(59,130,246,0.10),transparent_24%)]" />
          <div className="absolute inset-0 bg-[radial-gradient(circle_at_80%_100%,rgba(124,58,237,0.12),transparent_28%)]" />
          <div className="absolute inset-0 bg-[linear-gradient(180deg,rgba(255,255,255,0.025),transparent_22%,transparent_78%,rgba(255,255,255,0.018))]" />
        </div>
        <div className="relative z-10 hidden min-h-screen lg:flex">
          <Sidebar />
          <div className="ml-[var(--sidebar-width)] flex min-h-screen min-w-0 flex-1 flex-col">
            <Topbar />
            <main className="h-[calc(100vh-var(--topbar-height))] overflow-y-auto px-5 py-5">
              {children}
            </main>
          </div>
        </div>
        <div className="relative z-10 mobile-app-shell flex min-h-screen flex-col lg:hidden">
          <Topbar />
          <main className="mobile-app-main flex-1 px-4 py-4">
            {children}
          </main>
          <MobileBottomNav />
        </div>
      </div>
    </ProtectedRoute>
  );
}
