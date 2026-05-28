"use client";
import { Check, ChevronDown, Search, X } from "lucide-react";
import {
  type ReactNode,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { createPortal } from "react-dom";
import { useEscapeKey } from "../../hooks/useEscapeKey";
export type SearchableDropdownOption = {
  value: string;
  label: string;
  description?: string;
  count?: number;
  icon?: ReactNode;
  disabled?: boolean;
};
type SearchableDropdownProps = {
  value: string;
  options: SearchableDropdownOption[];
  onChange: (value: string) => void;
  placeholder?: string;
  searchPlaceholder?: string;
  emptyText?: string;
  className?: string;
  disabled?: boolean;
};
type MenuPosition = {
  top: number;
  left: number;
  width: number;
};
export function SearchableDropdown({
  value,
  options,
  onChange,
  placeholder = "Select option",
  searchPlaceholder = "Search...",
  emptyText = "No options found",
  className = "",
  disabled = false,
}: SearchableDropdownProps) {
  const [isOpen, setIsOpen] = useState(false);
  const [search, setSearch] = useState("");
  const [mounted, setMounted] = useState(false);
  const [menuPosition, setMenuPosition] = useState<MenuPosition>({
    top: 0,
    left: 0,
    width: 260,
  });
  const wrapperRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const selectedOption = options.find((option) => option.value === value);
  const filteredOptions = useMemo(() => {
    const query = search.trim().toLowerCase();
    if (!query) return options;
    return options.filter((option) => {
      return (
        option.label.toLowerCase().includes(query) ||
        option.description?.toLowerCase().includes(query) ||
        String(option.count ?? "").includes(query)
      );
    });
  }, [options, search]);
  useEffect(() => {
    setMounted(true);
  }, []);
  function updateMenuPosition() {
    if (!wrapperRef.current) return;
    const rect = wrapperRef.current.getBoundingClientRect();
    const spacing = 8;
    const menuWidth = Math.max(rect.width, 260);
    const viewportPadding = 12;
    let left = rect.left;
    const maxLeft = window.innerWidth - menuWidth - viewportPadding;
    if (left > maxLeft) {
      left = Math.max(viewportPadding, maxLeft);
    }
    setMenuPosition({
      top: rect.bottom + spacing,
      left,
      width: menuWidth,
    });
  }
  useEffect(() => {
    if (!isOpen) return;
    updateMenuPosition();
    function handleWindowChange() {
      updateMenuPosition();
    }
    window.addEventListener("resize", handleWindowChange);
    window.addEventListener("scroll", handleWindowChange, true);
    return () => {
      window.removeEventListener("resize", handleWindowChange);
      window.removeEventListener("scroll", handleWindowChange, true);
    };
  }, [isOpen]);
  useEffect(() => {
    function handleClickOutside(event: MouseEvent) {
      const target = event.target as Node;
      if (wrapperRef.current?.contains(target)) return;
      const menu = document.getElementById("softzeno-searchable-dropdown-menu");
      if (menu?.contains(target)) return;
      setIsOpen(false);
      setSearch("");
    }
    document.addEventListener("mousedown", handleClickOutside);
    return () => {
      document.removeEventListener("mousedown", handleClickOutside);
    };
  }, []);
  useEffect(() => {
    if (!isOpen) return;
    const timer = window.setTimeout(() => {
      inputRef.current?.focus();
    }, 40);
    return () => window.clearTimeout(timer);
  }, [isOpen]);
  function openDropdown() {
    if (disabled) return;
    updateMenuPosition();
    setIsOpen(true);
  }
  function closeDropdown() {
    setIsOpen(false);
    setSearch("");
  }
  function selectOption(nextValue: string) {
    onChange(nextValue);
    closeDropdown();
  }
  useEscapeKey(
    () => {
      if (search) {
        setSearch("");
        return;
      }
      closeDropdown();
    },
    {
      enabled: isOpen,
      capture: true,
      stopPropagation: true,
    },
  );
  const menu = isOpen ? (
    <div
      id="softzeno-searchable-dropdown-menu"
      className="fixed z-[9999] overflow-hidden rounded-2xl border border-slate-200 bg-white p-2 shadow-2xl shadow-slate-950/15 backdrop-blur-xl dark:border-white/10 dark:bg-[#0b0f17] dark:shadow-black/50"
      style={{
        top: menuPosition.top,
        left: menuPosition.left,
        width: menuPosition.width,
      }}
    >
      <div className="max-h-72 overflow-y-auto">
        {filteredOptions.length === 0 ? (
          <div className="rounded-xl border border-dashed border-slate-200 bg-slate-50 px-3 py-4 text-center text-[12px] font-medium text-slate-400 dark:border-white/10 dark:bg-white/[0.03] dark:text-white/35">
            {emptyText}
          </div>
        ) : (
          <div className="space-y-1">
            {filteredOptions.map((option) => {
              const selected = option.value === value;
              return (
                <button
                  key={option.value}
                  type="button"
                  disabled={option.disabled}
                  onClick={() => selectOption(option.value)}
                  className={[
                    "group flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left transition",
                    selected
                      ? "bg-violet-50 text-violet-700 dark:bg-violet-500/10 dark:text-violet-300"
                      : "text-slate-500 hover:bg-slate-50 hover:text-slate-900 dark:text-white/45 dark:hover:bg-white/[0.05] dark:hover:text-white/80",
                    option.disabled ? "cursor-not-allowed opacity-50" : "",
                  ].join(" ")}
                >
                  <span className="grid h-8 w-8 shrink-0 place-items-center rounded-lg border border-slate-200 bg-white text-slate-400 group-hover:text-violet-500 dark:border-white/10 dark:bg-white/[0.04] dark:text-white/35 dark:group-hover:text-violet-300">
                    {option.icon || (
                      <span className="h-2 w-2 rounded-full bg-current" />
                    )}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[12px] font-semibold">
                      {option.label}
                    </span>
                    {option.description ? (
                      <span className="mt-0.5 block truncate text-[10.5px] font-medium opacity-70">
                        {option.description}
                      </span>
                    ) : null}
                  </span>
                  {typeof option.count === "number" ? (
                    <span className="rounded-full border border-slate-200 bg-slate-50 px-1.5 py-0.5 text-[10px] text-slate-400 dark:border-white/10 dark:bg-white/[0.04] dark:text-white/35">
                      {option.count}
                    </span>
                  ) : null}
                  {selected ? <Check className="h-4 w-4 shrink-0" /> : null}
                </button>
              );
            })}
          </div>
        )}
      </div>
    </div>
  ) : null;
  return (
    <>
      <div ref={wrapperRef} className={`relative ${className}`}>
        <div
          className={[
            "flex h-10 w-full items-center gap-2 rounded-xl border px-3 transition-all duration-200",
            disabled
              ? "cursor-not-allowed border-slate-200 bg-slate-50 opacity-60 dark:border-white/10 dark:bg-white/[0.03]"
              : "cursor-pointer",
            isOpen
              ? "border-violet-300 bg-violet-50/80 shadow-lg shadow-violet-500/10 dark:border-violet-400/35 dark:bg-violet-500/10"
              : "border-slate-200 bg-white hover:border-violet-300 hover:bg-slate-50 dark:border-white/10 dark:bg-white/[0.04] dark:hover:border-violet-400/25 dark:hover:bg-white/[0.06]",
          ].join(" ")}
          onClick={openDropdown}
        >
          {isOpen ? (
            <>
              <Search className="h-4 w-4 shrink-0 text-violet-500 dark:text-violet-300" />
              <input
                ref={inputRef}
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                placeholder={searchPlaceholder}
                className="min-w-0 flex-1 bg-transparent text-[12px] font-semibold text-slate-900 outline-none placeholder:text-slate-400 dark:text-white dark:placeholder:text-white/30"
              />
              {search ? (
                <button
                  type="button"
                  onClick={(event) => {
                    event.stopPropagation();
                    setSearch("");
                  }}
                  className="grid h-6 w-6 shrink-0 place-items-center rounded-lg text-slate-400 transition hover:bg-slate-100 hover:text-slate-700 dark:text-white/35 dark:hover:bg-white/[0.06] dark:hover:text-white/75"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              ) : null}
              <button
                type="button"
                onClick={(event) => {
                  event.stopPropagation();
                  closeDropdown();
                }}
                className="grid h-6 w-6 shrink-0 place-items-center rounded-lg text-violet-500 transition hover:bg-violet-50 dark:text-violet-300 dark:hover:bg-violet-500/10"
              >
                <ChevronDown className="h-4 w-4 rotate-180" />
              </button>
            </>
          ) : (
            <>
              {selectedOption?.icon ? (
                <span className="shrink-0 text-violet-500 dark:text-violet-300">
                  {selectedOption.icon}
                </span>
              ) : null}
              <span className="min-w-0 flex-1 truncate text-[12px] font-semibold text-slate-700 dark:text-white/75">
                {selectedOption?.label || placeholder}
              </span>
              {typeof selectedOption?.count === "number" ? (
                <span className="rounded-full border border-slate-200 bg-slate-50 px-1.5 py-0.5 text-[10px] font-semibold text-slate-400 dark:border-white/10 dark:bg-white/[0.04] dark:text-white/35">
                  {selectedOption.count}
                </span>
              ) : null}
              <ChevronDown className="h-4 w-4 shrink-0 text-slate-400 dark:text-white/35" />
            </>
          )}
        </div>
      </div>
      {mounted && menu ? createPortal(menu, document.body) : null}
    </>
  );
}
