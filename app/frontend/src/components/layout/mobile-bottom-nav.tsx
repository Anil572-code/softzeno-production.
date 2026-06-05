"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { getNavigationForRole } from "../../constants/navigation";
import { useAuth } from "../../hooks/useAuth";
import { NavIcon } from "./nav-icon";
export function MobileBottomNav() {
  const pathname = usePathname() ?? "";
  const { user } = useAuth();
  const items = getNavigationForRole(user?.role).slice(0, 5);
  return (
    <nav className="mobile-app-bottomnav border-t border-[var(--border)] bg-[var(--surface)] px-2 pt-2 backdrop-blur-xl lg:hidden">
      <div className="grid grid-cols-5 gap-1">
        {items.map((item) => {
          const active =
            pathname === item.href || pathname.startsWith(`${item.href}/`);
          return (
            <Link
              key={item.href}
              href={item.href}
              className={[
                "flex flex-col items-center justify-center rounded-2xl px-2 py-2 text-xs font-bold transition",
                active
                  ? "bg-blue-600 text-white shadow-lg shadow-blue-600/20"
                  : "text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-white/10",
              ].join(" ")}
            >
              <span className="flex h-6 w-6 items-center justify-center">
                <NavIcon iconKey={item.iconKey} size={17} />
              </span>
              <span className="mt-1 max-w-full truncate">{item.label}</span>
            </Link>
          );
        })}
      </div>
    </nav>
  );
}
