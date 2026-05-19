"use client";
import { Moon, Sun } from "lucide-react";
import { useEffect, useState } from "react";
import {
  applyTheme,
  getStoredTheme,
  toggleTheme,
  type ThemeMode,
} from "../../stores/ui.store";
export function ThemeToggle() {
  const [theme, setTheme] = useState<ThemeMode>("light");
  useEffect(() => {
    const stored = getStoredTheme();
    applyTheme(stored);
    setTheme(stored);
  }, []);
  function handleToggle() {
    const next = toggleTheme();
    setTheme(next);
  }
  const isDark = theme === "dark";
  return (
    <button
      type="button"
      onClick={handleToggle}
      className="sz-hover grid h-10 w-10 place-items-center rounded-xl border border-[var(--border)] bg-[var(--surface-soft)] text-slate-700 hover:text-purple-600 dark:text-slate-200 dark:hover:text-purple-300"
      aria-label="Toggle theme"
    >
      <span className="transition-transform duration-200 hover:rotate-12">
        {isDark ? <Sun size={17} /> : <Moon size={17} />}
      </span>
    </button>
  );
}
