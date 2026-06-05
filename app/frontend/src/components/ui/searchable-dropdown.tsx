"use client";
import { Check, ChevronDown, X } from "lucide-react";
import {
  type KeyboardEvent as ReactKeyboardEvent,
  type ReactNode,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
} from "react";
import { createPortal } from "react-dom";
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
  label?: string;
  menuClassName?: string;
};
type MenuPosition = {
  top: number;
  left: number;
  width: number;
  maxHeight: number;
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
  label,
  menuClassName = "",
}: SearchableDropdownProps) {
  const instanceId = useId();
  const menuId = `softzeno-searchable-dropdown-${instanceId.replaceAll(":", "")}`;
  const wrapperRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const optionRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const [mounted, setMounted] = useState(false);
  const [isOpen, setIsOpen] = useState(false);
  const [search, setSearch] = useState("");
  const [highlightedIndex, setHighlightedIndex] = useState(0);
  const [menuPosition, setMenuPosition] = useState<MenuPosition>({
    top: 0,
    left: 0,
    width: 260,
    maxHeight: 240,
  });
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
  const enabledFilteredOptions = filteredOptions.filter((option) => !option.disabled);
  useEffect(() => {
    setMounted(true);
  }, []);
  useEffect(() => {
    setHighlightedIndex(0);
  }, [search, isOpen]);
  function updateMenuPosition() {
    const wrapper = wrapperRef.current;
    if (!wrapper || typeof window === "undefined") return;
    const rect = wrapper.getBoundingClientRect();
    const spacing = 8;
    const viewportPadding = 12;
    const preferredWidth = Math.max(rect.width, 220);
    const maxWidth = window.innerWidth - viewportPadding * 2;
    const width = Math.min(preferredWidth, maxWidth);
    let left = rect.left;
    const maxLeft = window.innerWidth - width - viewportPadding;
    if (left > maxLeft) {
      left = Math.max(viewportPadding, maxLeft);
    }
    const spaceBelow = window.innerHeight - rect.bottom - viewportPadding;
    const spaceAbove = rect.top - viewportPadding;
    const openUpward = spaceBelow < 180 && spaceAbove > spaceBelow;
    const maxHeight = Math.max(
      180,
      Math.min(openUpward ? spaceAbove - spacing : spaceBelow - spacing, 240),
    );
    setMenuPosition({
      top: openUpward
        ? Math.max(viewportPadding, rect.top - spacing - maxHeight)
        : rect.bottom + spacing,
      left,
      width,
      maxHeight,
    });
  }
  function closeDropdown() {
    setIsOpen(false);
    setSearch("");
    setHighlightedIndex(0);
  }
  function openDropdown() {
    if (disabled) return;
    updateMenuPosition();
    setSearch("");
    setHighlightedIndex(0);
    setIsOpen(true);
  }
  function selectOption(nextValue: string) {
    const option = options.find((item) => item.value === nextValue);
    if (!option || option.disabled) return;
    onChange(nextValue);
    closeDropdown();
  }
  function moveHighlight(direction: 1 | -1) {
    if (enabledFilteredOptions.length === 0) return;
    const currentHighlightedOption = filteredOptions[highlightedIndex];
    const currentEnabledIndex = enabledFilteredOptions.findIndex(
      (option) => option.value === currentHighlightedOption?.value,
    );
    const nextEnabledIndex =
      currentEnabledIndex === -1
        ? 0
        : (currentEnabledIndex + direction + enabledFilteredOptions.length) %
          enabledFilteredOptions.length;
    const nextOption = enabledFilteredOptions[nextEnabledIndex];
    const nextIndex = filteredOptions.findIndex((option) => option.value === nextOption.value);
    setHighlightedIndex(Math.max(0, nextIndex));
  }
  function stopEscEvent(event: Event) {
    event.preventDefault();
    event.stopPropagation();
    if (typeof event.stopImmediatePropagation === "function") {
      event.stopImmediatePropagation();
    }
  }
  function handleInputKeyDown(event: ReactKeyboardEvent<HTMLInputElement>) {
    if (event.key === "Escape") {
      stopEscEvent(event.nativeEvent);
      closeDropdown();
      inputRef.current?.blur();
      return;
    }
    if (event.key === "ArrowDown") {
      event.preventDefault();
      event.stopPropagation();
      if (!isOpen) {
        openDropdown();
        return;
      }
      moveHighlight(1);
      return;
    }
    if (event.key === "ArrowUp") {
      event.preventDefault();
      event.stopPropagation();
      if (!isOpen) {
        openDropdown();
        return;
      }
      moveHighlight(-1);
      return;
    }
    if (event.key === "Enter") {
      event.preventDefault();
      event.stopPropagation();
      if (!isOpen) {
        openDropdown();
        return;
      }
      const option = filteredOptions[highlightedIndex];
      if (option && !option.disabled) {
        selectOption(option.value);
      }
    }
  }
  useEffect(() => {
    if (!isOpen) return;
    function handleOpenDropdownEscape(event: KeyboardEvent) {
      if (event.key !== "Escape") return;
      stopEscEvent(event);
      closeDropdown();
      inputRef.current?.blur();
    }
    document.addEventListener("keydown", handleOpenDropdownEscape, true);
    return () => {
      document.removeEventListener("keydown", handleOpenDropdownEscape, true);
    };
  }, [isOpen]);
  useEffect(() => {
    if (!isOpen) return;
    updateMenuPosition();
    const timer = window.setTimeout(() => {
      inputRef.current?.focus();
    }, 0);
    function handleWindowChange() {
      updateMenuPosition();
    }
    function handlePointerDown(event: PointerEvent) {
      const target = event.target as Node | null;
      const wrapper = wrapperRef.current;
      const menu = document.getElementById(menuId);
      if (target && (wrapper?.contains(target) || menu?.contains(target))) {
        return;
      }
      closeDropdown();
    }
    function handleForceClose() {
      closeDropdown();
    }
    window.addEventListener("resize", handleWindowChange);
    window.addEventListener("scroll", handleWindowChange, true);
    document.addEventListener("pointerdown", handlePointerDown, true);
    window.addEventListener("softzeno-close-dropdowns", handleForceClose);
    window.addEventListener("softzeno-inventory-close-dropdowns", handleForceClose);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener("resize", handleWindowChange);
      window.removeEventListener("scroll", handleWindowChange, true);
      document.removeEventListener("pointerdown", handlePointerDown, true);
      window.removeEventListener("softzeno-close-dropdowns", handleForceClose);
      window.removeEventListener("softzeno-inventory-close-dropdowns", handleForceClose);
    };
  }, [isOpen, menuId]);
  useEffect(() => {
    if (!isOpen) return;
    optionRefs.current[highlightedIndex]?.scrollIntoView({
      block: "nearest",
    });
  }, [highlightedIndex, isOpen]);
  const menu = isOpen ? (
    <div
      id={menuId}
      data-searchable-dropdown-menu="true"
      data-searchable-dropdown-open="true"
      role="listbox"
      className={[
        "fixed z-[2147483647] overflow-hidden rounded-xl border border-slate-200 bg-white p-1",
        "shadow-[0_18px_55px_rgba(15,23,42,0.18)] ring-1 ring-slate-100/80 backdrop-blur-xl",
        "dark:border-white/[0.08] dark:bg-[#0d1018] dark:shadow-[0_18px_55px_rgba(0,0,0,0.58)] dark:ring-white/[0.04]",
        menuClassName,
      ].join(" ")}
      style={{
        top: menuPosition.top,
        left: menuPosition.left,
        width: menuPosition.width,
        maxHeight: menuPosition.maxHeight,
      }}
    >
      <div className="max-h-[inherit] overflow-y-auto pr-0.5 [scrollbar-width:thin]">
        {filteredOptions.length === 0 ? (
          <div className="rounded-xl border border-dashed border-slate-200 bg-slate-50 px-3 py-4 text-center text-xs font-semibold text-slate-400 dark:border-white/[0.08] dark:bg-white/[0.03] dark:text-white/35">
            {emptyText}
          </div>
        ) : (
          <div className="space-y-1">
            {filteredOptions.map((option, index) => {
              const selected = option.value === value;
              const highlighted = index === highlightedIndex;
              return (
                <button
                  key={`${option.value}-${option.label}`}
                  ref={(node) => {
                    optionRefs.current[index] = node;
                  }}
                  type="button"
                  role="option"
                  aria-selected={selected}
                  disabled={option.disabled}
                  onMouseEnter={() => setHighlightedIndex(index)}
                  onPointerDown={(event) => {
                    event.preventDefault();
                    event.stopPropagation();
                    selectOption(option.value);
                  }}
                  onClick={(event) => {
                    event.preventDefault();
                    event.stopPropagation();
                  }}
                  className={[
                    "group flex w-full items-center justify-between gap-2 rounded-lg px-3 py-2 text-left transition",
                    "disabled:cursor-not-allowed disabled:opacity-45",
                    selected
                      ? "bg-violet-50 text-violet-700 dark:bg-violet-500/10 dark:text-violet-300"
                      : highlighted
                        ? "bg-slate-50 text-slate-900 dark:bg-white/[0.06] dark:text-white"
                        : "text-slate-500 hover:bg-slate-50 hover:text-slate-900 dark:text-white/45 dark:hover:bg-white/[0.05] dark:hover:text-white/80",
                  ].join(" ")}
                >
                  <span className="flex min-w-0 items-center gap-2">
                    {option.icon && (
                      <span className="grid h-7 w-7 shrink-0 place-items-center rounded-lg bg-slate-100 text-slate-500 dark:bg-white/[0.05] dark:text-white/45">
                        {option.icon}
                      </span>
                    )}
                    <span className="min-w-0">
                      <span className="block truncate text-[11px] font-bold">
                        {option.label}
                      </span>
                      {option.description && (
                        <span className="mt-0.5 block truncate text-[10px] font-medium opacity-60">
                          {option.description}
                        </span>
                      )}
                    </span>
                  </span>
                  <span className="flex shrink-0 items-center gap-2">
                    {typeof option.count === "number" && (
                      <span className="rounded-full border border-slate-200 px-1.5 py-0.5 text-[9px] font-black text-slate-400 dark:border-white/[0.08] dark:text-white/30">
                        {option.count}
                      </span>
                    )}
                    {selected && <Check className="h-3.5 w-3.5" />}
                  </span>
                </button>
              );
            })}
          </div>
        )}
      </div>
    </div>
  ) : null;
  return (
    <div
      ref={wrapperRef}
      data-searchable-dropdown-root="true"
      data-searchable-dropdown-open={isOpen ? "true" : undefined}
      className="relative w-full"
    >
      {label && (
        <p className="mb-1.5 text-[10px] font-bold uppercase tracking-[0.18em] text-slate-400 dark:text-white/35">
          {label}
        </p>
      )}
      <button
        type="button"
        disabled={disabled}
        aria-haspopup="listbox"
        aria-expanded={isOpen}
        aria-controls={menuId}
        onClick={() => {
          if (isOpen) {
            closeDropdown();
            return;
          }
          openDropdown();
        }}
        className={[
          "group flex h-9 w-full items-center justify-between gap-2 rounded-xl border px-3 text-left transition",
          "border-slate-200 bg-white text-slate-900 shadow-sm shadow-slate-200/40",
          "hover:border-violet-200 hover:bg-violet-50/30",
          "focus:outline-none focus:ring-2 focus:ring-violet-500/20",
          "disabled:cursor-not-allowed disabled:opacity-60",
          "dark:border-white/[0.08] dark:bg-white/[0.035] dark:text-white dark:shadow-none",
          "dark:hover:border-violet-400/25 dark:hover:bg-violet-500/[0.06]",
          isOpen ? "border-violet-300 bg-violet-50/50 dark:border-violet-400/30 dark:bg-violet-500/[0.08]" : "",
          className,
        ].join(" ")}
      >
        {isOpen ? (
          <input
            ref={inputRef}
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            onKeyDown={handleInputKeyDown}
            onClick={(event) => event.stopPropagation()}
            placeholder={searchPlaceholder}
            className="min-w-0 flex-1 bg-transparent text-[11px] font-semibold text-slate-900 outline-none placeholder:text-slate-400 dark:text-white dark:placeholder:text-white/30"
          />
        ) : (
          <span className="min-w-0 flex-1 truncate text-[11px] font-bold">
            {selectedOption?.label || placeholder}
          </span>
        )}
        <span className="flex shrink-0 items-center gap-1.5">
          {isOpen && search ? (
            <span
              role="button"
              tabIndex={-1}
              onClick={(event) => {
                event.preventDefault();
                event.stopPropagation();
                setSearch("");
                inputRef.current?.focus();
              }}
              className="grid h-6 w-6 place-items-center rounded-lg text-slate-400 transition hover:bg-slate-100 hover:text-slate-700 dark:text-white/35 dark:hover:bg-white/[0.06] dark:hover:text-white"
            >
              <X className="h-3.5 w-3.5" />
            </span>
          ) : null}
          <ChevronDown
            className={[
              "h-4 w-4 text-slate-400 transition-transform dark:text-white/35",
              isOpen ? "rotate-180 text-violet-500 dark:text-violet-300" : "",
            ].join(" ")}
          />
        </span>
      </button>
      {mounted && menu ? createPortal(menu, document.body) : null}
    </div>
  );
}
