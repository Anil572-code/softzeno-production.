"use client";
import { Bell, ChevronDown, Search } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useAuth } from "../../hooks/useAuth";
import { ThemeToggle } from "../ui/theme-toggle";
function getInitials(email?: string) {
  if (!email) return "U";
  const namePart = email.split("@")[0] || "user";
  return namePart.slice(0, 2).toUpperCase();
}
export function Topbar() {
  const { user, logout } = useAuth();
  const [isUserMenuOpen, setIsUserMenuOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    function handleClickOutside(event: MouseEvent) {
      if (!menuRef.current) return;
      if (!menuRef.current.contains(event.target as Node)) {
        setIsUserMenuOpen(false);
      }
    }
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);
  function handleLogout() {
    setIsUserMenuOpen(false);
    logout();
  }
  return (
    <header className="mobile-app-topbar sticky top-0 z-30 flex h-[var(--topbar-height)] shrink-0 items-center border-b border-[var(--border)] bg-[var(--topbar-bg)] px-4 backdrop-blur-xl lg:px-5">
      <div className="flex w-full items-center justify-between gap-3">
        <div className="hidden min-w-0 lg:block">
          <p className="text-[11px] font-medium text-[var(--muted)]">
            Welcome back
          </p>
          <p className="truncate text-sm font-bold text-slate-950 dark:text-white">
            SoftZeno Workspace
          </p>
        </div>
        <div className="flex items-center gap-2 lg:hidden">
          <div className="feature-blue sz-feature-active grid h-9 w-9 place-items-center rounded-xl border text-sm font-bold">
            S
          </div>
          <p className="text-sm font-bold text-slate-950 dark:text-white">
            SoftZeno POS
          </p>
        </div>
        <div className="hidden w-full max-w-lg items-center gap-2 rounded-xl border border-[var(--border)] bg-[var(--panel-soft)] px-3 py-2 transition focus-within:border-blue-400 md:flex">
          <Search size={16} className="text-[var(--muted)]" />
          <input
            type="search"
            placeholder="Search orders, menu, invoices..."
            className="w-full bg-transparent text-xs font-medium text-slate-900 outline-none placeholder:text-slate-400 dark:text-white dark:placeholder:text-slate-500"
          />
          <span className="rounded-md bg-slate-200/70 px-1.5 py-0.5 text-[10px] font-bold text-slate-500 dark:bg-white/10">
            ⌘K
          </span>
        </div>
        <div className="flex items-center gap-2">
          <ThemeToggle />
          <button
            type="button"
            className="feature-red sz-neon-hover relative hidden h-10 w-10 place-items-center rounded-xl border border-[var(--border)] bg-[var(--panel-soft)] text-slate-700 dark:text-slate-200 sm:grid"
            aria-label="Notifications"
          >
            <Bell size={17} />
            <span className="absolute right-2 top-2 h-2 w-2 rounded-full bg-red-500 ring-2 ring-white dark:ring-slate-950" />
          </button>
          <div ref={menuRef} className="relative">
            <button
              type="button"
              onClick={() => setIsUserMenuOpen((value) => !value)}
              className="feature-purple sz-neon-hover flex items-center gap-2 rounded-xl border border-[var(--border)] bg-[var(--panel-soft)] px-2 py-1.5"
              aria-label="Open user menu"
            >
              <span className="sz-feature-active feature-purple grid h-8 w-8 place-items-center rounded-lg border text-xs font-bold">
                {getInitials(user?.email)}
              </span>
              <span className="hidden text-left md:block">
                <span className="block text-[11px] font-bold leading-4 text-slate-900 dark:text-white">
                  {user?.role}
                </span>
                <span className="block max-w-32 truncate text-[11px] font-medium text-[var(--muted)]">
                  {user?.email}
                </span>
              </span>
              <ChevronDown size={14} className="hidden text-[var(--muted)] md:block" />
            </button>
            {isUserMenuOpen ? (
              <div className="sz-surface absolute right-0 mt-2 w-64 overflow-hidden rounded-2xl shadow-xl">
                <div className="border-b border-[var(--border)] p-3">
                  <div className="flex items-center gap-3">
                    <div className="sz-feature-active feature-purple grid h-10 w-10 place-items-center rounded-xl border text-sm font-bold">
                      {getInitials(user?.email)}
                    </div>
                    <div className="min-w-0">
                      <p className="truncate text-sm font-bold text-slate-950 dark:text-white">
                        {user?.email}
                      </p>
                      <p className="mt-1 text-[11px] font-semibold text-[var(--muted)]">
                        {user?.role}
                      </p>
                    </div>
                  </div>
                </div>
                <div className="p-2">
                  <Link
                    href="/settings"
                    onClick={() => setIsUserMenuOpen(false)}
                    className="feature-slate sz-neon-hover flex items-center gap-2 rounded-xl border border-transparent px-3 py-2 text-sm font-semibold text-slate-700 dark:text-slate-200"
                  >
                    <span>⚙️</span>
                    <span>Settings</span>
                  </Link>
                  <button
                    type="button"
                    onClick={handleLogout}
                    className="feature-red sz-neon-hover flex w-full items-center gap-2 rounded-xl border border-transparent px-3 py-2 text-left text-sm font-semibold text-red-600 dark:text-red-400"
                  >
                    <span>🚪</span>
                    <span>Logout</span>
                  </button>
                </div>
              </div>
            ) : null}
          </div>
        </div>
      </div>
    </header>
  );
}
