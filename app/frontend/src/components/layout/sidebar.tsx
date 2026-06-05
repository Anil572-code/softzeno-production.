"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { getNavigationForRole } from "../../constants/navigation";
import { useAuth } from "../../hooks/useAuth";
import { NavIcon } from "./nav-icon";
function isRouteActive(pathname: string, href: string) {
  if (pathname === href) return true;
  if (href === "/settings") return false;
  return href !== "/" && pathname.startsWith(`${href}/`);
}
function getInitials(email?: string) {
  if (!email) return "U";
  return email.split("@")[0]?.slice(0, 2).toUpperCase() || "U";
}
export function Sidebar() {
  const pathname = usePathname() ?? "";
  const { user } = useAuth();
  const items = getNavigationForRole(user?.role);
  return (
    <aside className="fixed inset-y-0 left-0 z-40 hidden w-[var(--sidebar-width)] flex-col overflow-hidden border-r border-[var(--border)] bg-[var(--sidebar-bg)] px-3 py-4 text-slate-950 backdrop-blur-xl dark:text-white lg:flex">
      <Link href="/dashboard" className="mb-4 flex items-center gap-3 px-2">
        <div className="sz-logo grid h-9 w-9 shrink-0 place-items-center rounded-xl text-sm font-bold text-white">
          S
        </div>
        <div className="min-w-0">
          <h1 className="truncate text-[14px] font-bold tracking-tight text-slate-950 dark:text-white">
            SoftZeno POS
          </h1>
          <p className="truncate text-[11px] font-medium text-[var(--muted)]">
            Restaurant OS
          </p>
        </div>
      </Link>
      <nav className="sidebar-scrollbar min-h-0 flex-1 overflow-y-auto pr-1">
        <div className="flex flex-col gap-1">
          {items.map((item) => {
            const active = isRouteActive(pathname ?? "", item.href);
            return (
              <Link
                key={item.href}
                href={item.href}
                className={[
                  "sz-hover group relative flex items-center gap-3 rounded-xl border px-3 py-2.5 text-[13px]",
                  active
                    ? "sz-active font-semibold"
                    : "border-transparent font-medium text-slate-500 hover:text-slate-950 dark:text-white/55 dark:hover:text-white",
                ].join(" ")}
              >
                {active ? (
                  <span className="absolute left-0 top-1/2 h-[18px] w-[3px] -translate-y-1/2 rounded-r-full bg-purple-500 dark:bg-purple-300" />
                ) : null}
                <span
                  className={[
                    "flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border transition-colors duration-150",
                    active
                      ? "border-purple-400/45 bg-purple-500/12 text-purple-600 dark:text-purple-300"
                      : "border-[var(--border)] bg-[var(--panel-soft)] text-slate-400 group-hover:border-purple-400/40 group-hover:text-purple-600 dark:text-white/35 dark:group-hover:text-purple-300",
                  ].join(" ")}
                >
                  <NavIcon iconKey={item.iconKey} size={14} />
                </span>
                <span className="truncate">{item.label}</span>
              </Link>
            );
          })}
        </div>
      </nav>
      <div className="mt-4 shrink-0 rounded-xl border border-[var(--border)] bg-[var(--panel-soft)] px-3 py-2.5">
        <div className="flex items-center gap-2">
          <div className="grid h-8 w-8 shrink-0 place-items-center rounded-lg border border-purple-400/30 bg-purple-500/10 text-xs font-bold text-purple-600 dark:text-purple-300">
            {getInitials(user?.email)}
          </div>
          <div className="min-w-0">
            <p className="truncate text-[11px] font-semibold text-slate-700 dark:text-slate-200">
              {user?.email}
            </p>
            <p className="mt-0.5 truncate text-[10px] font-medium text-[var(--muted)]">
              {user?.role}
            </p>
          </div>
        </div>
      </div>
    </aside>
  );
}
