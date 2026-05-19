"use client";
import { Check, ChevronDown, Search, X } from "lucide-react";
import { ReactNode, useEffect, useMemo, useRef, useState } from "react";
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
    }, 50);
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
  useEscapeKey(() => {
    if (search) {
      setSearch("");
      return;
    }
    closeDropdown();
  }, { enabled: isOpen });
  const menu = isOpen ? (
    <div
      id="softzeno-searchable-dropdown-menu"
      className="fixed z-[9999] overflow-hidden rounded-2xl border border-[var(--border)] bg-[var(--panel-strong)] p-2 shadow-2xl shadow-black/35 backdrop-blur-xl"
      style={{
        top: menuPosition.top,
        left: menuPosition.left,
        width: menuPosition.width,
      }}
    >
      <div className="max-h-72 overflow-y-auto">
        {filteredOptions.length === 0 ? (
          <div className="rounded-xl border border-dashed border-[var(--border)] bg-[var(--panel-soft)] px-3 py-4 text-center text-[12px] font-medium text-[var(--muted)]">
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
                      ? "bg-purple-500/12 text-purple-600 dark:text-purple-300"
                      : "text-[var(--muted)] hover:bg-[var(--panel-hover)] hover:text-[var(--foreground)]",
                    option.disabled ? "cursor-not-allowed opacity-50" : "",
                  ].join(" ")}
                >
                  <span className="grid h-8 w-8 shrink-0 place-items-center rounded-lg border border-[var(--border)] bg-[var(--panel-soft)] text-[var(--muted)] group-hover:text-purple-500 dark:group-hover:text-purple-300">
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
                    <span className="rounded-full border border-[var(--border)] bg-[var(--panel)] px-1.5 py-0.5 text-[10px] text-[var(--muted)]">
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
              ? "cursor-not-allowed border-[var(--border)] bg-[var(--panel-soft)] opacity-60"
              : "cursor-pointer",
            isOpen
              ? "border-purple-400/40 bg-purple-500/10 shadow-lg shadow-purple-500/10"
              : "border-[var(--border)] bg-[var(--panel-soft)] hover:border-purple-400/25 hover:bg-[var(--panel-hover)]",
          ].join(" ")}
          onClick={openDropdown}
        >
          {isOpen ? (
            <>
              <Search className="h-4 w-4 shrink-0 text-purple-500 dark:text-purple-300" />
              <input
                ref={inputRef}
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                placeholder={searchPlaceholder}
                className="min-w-0 flex-1 bg-transparent text-[12px] font-semibold text-[var(--foreground)] outline-none placeholder:text-[var(--muted)]"
              />
              {search ? (
                <button
                  type="button"
                  onClick={(event) => {
                    event.stopPropagation();
                    setSearch("");
                  }}
                  className="grid h-6 w-6 shrink-0 place-items-center rounded-lg text-[var(--muted)] transition hover:bg-[var(--panel-hover)] hover:text-[var(--foreground)]"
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
                className="grid h-6 w-6 shrink-0 place-items-center rounded-lg text-purple-500 transition hover:bg-purple-500/10 dark:text-purple-300"
              >
                <ChevronDown className="h-4 w-4 rotate-180" />
              </button>
            </>
          ) : (
            <>
              {selectedOption?.icon ? (
                <span className="shrink-0 text-purple-500 dark:text-purple-300">
                  {selectedOption.icon}
                </span>
              ) : null}
              <span className="min-w-0 flex-1 truncate text-[12px] font-semibold text-[var(--foreground)]">
                {selectedOption?.label || placeholder}
              </span>
              {typeof selectedOption?.count === "number" ? (
                <span className="rounded-full border border-[var(--border)] bg-[var(--panel)] px-1.5 py-0.5 text-[10px] font-semibold text-[var(--muted)]">
                  {selectedOption.count}
                </span>
              ) : null}
              <ChevronDown className="h-4 w-4 shrink-0 text-[var(--muted)]" />
            </>
          )}
        </div>
      </div>
      {mounted && menu ? createPortal(menu, document.body) : null}
    </>
  );
}

