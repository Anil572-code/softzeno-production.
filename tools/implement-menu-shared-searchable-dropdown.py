from pathlib import Path
import re
menu_path = Path(r".\app\frontend\src\app\menu\page.tsx")
dropdown_path = Path(r".\app\frontend\src\components\ui\searchable-dropdown.tsx")
menu = menu_path.read_text(encoding="utf-8", errors="replace")
dropdown = dropdown_path.read_text(encoding="utf-8", errors="replace")
# ------------------------------------------------------------
# 1. Improve shared SearchableDropdown keyboard UX
# ------------------------------------------------------------
# Remove Search icon import because dropdown should not show search logo.
dropdown = dropdown.replace(
    'import { Check, ChevronDown, Search, X } from "lucide-react";',
    'import { Check, ChevronDown, X } from "lucide-react";',
)
# Add highlighted index state.
if "const [highlightedIndex, setHighlightedIndex]" not in dropdown:
    dropdown = dropdown.replace(
        '  const [mounted, setMounted] = useState(false);\n',
        '  const [mounted, setMounted] = useState(false);\n  const [highlightedIndex, setHighlightedIndex] = useState(0);\n',
        1,
    )
# Reset highlighted index when search/open changes.
if "setHighlightedIndex(0);" not in dropdown[dropdown.find("const filteredOptions"):dropdown.find("useEffect(() => {\n    setMounted(true);")]:
    dropdown = dropdown.replace(
        '''  useEffect(() => {
    setMounted(true);
  }, []);''',
        '''  useEffect(() => {
    setMounted(true);
  }, []);
  useEffect(() => {
    setHighlightedIndex(0);
  }, [search, isOpen]);''',
        1,
    )
# Add keyboard handler before menu const.
if "function handleInputKeyDown" not in dropdown:
    anchor = '''  useEscapeKey(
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
  );'''
    insert = anchor + '''
  function handleInputKeyDown(event: React.KeyboardEvent<HTMLInputElement>) {
    if (!isOpen) return;
    if (event.key === "ArrowDown") {
      event.preventDefault();
      setHighlightedIndex((current) =>
        filteredOptions.length === 0
          ? 0
          : Math.min(current + 1, filteredOptions.length - 1),
      );
      return;
    }
    if (event.key === "ArrowUp") {
      event.preventDefault();
      setHighlightedIndex((current) => Math.max(current - 1, 0));
      return;
    }
    if (event.key === "Enter") {
      event.preventDefault();
      const option = filteredOptions[highlightedIndex];
      if (option && !option.disabled) {
        selectOption(option.value);
      }
    }
  }'''
    if anchor not in dropdown:
        raise SystemExit("Could not find useEscapeKey block in searchable-dropdown.tsx.")
    dropdown = dropdown.replace(anchor, insert, 1)
# Make highlighted option visually active.
dropdown = dropdown.replace(
    '''            {filteredOptions.map((option) => {
              const selected = option.value === value;
              return (''',
    '''            {filteredOptions.map((option, index) => {
              const selected = option.value === value;
              const highlighted = index === highlightedIndex;
              return (''',
    1,
)
dropdown = dropdown.replace(
    '''                    selected
                      ? "bg-violet-50 text-violet-700 dark:bg-violet-500/10 dark:text-violet-300"
                      : "text-slate-500 hover:bg-slate-50 hover:text-slate-900 dark:text-white/45 dark:hover:bg-white/[0.05] dark:hover:text-white/80",''',
    '''                    selected
                      ? "bg-violet-50 text-violet-700 dark:bg-violet-500/10 dark:text-violet-300"
                      : highlighted
                        ? "bg-slate-50 text-slate-900 dark:bg-white/[0.06] dark:text-white"
                        : "text-slate-500 hover:bg-slate-50 hover:text-slate-900 dark:text-white/45 dark:hover:bg-white/[0.05] dark:hover:text-white/80",''',
    1,
)
# Remove search icon in open state and add keyboard handler to input.
dropdown = dropdown.replace(
    '''              <Search className="h-4 w-4 shrink-0 text-violet-500 dark:text-violet-300" />
              <input
                ref={inputRef}
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                placeholder={searchPlaceholder}
                className="min-w-0 flex-1 bg-transparent text-[12px] font-semibold text-slate-900 outline-none placeholder:text-slate-400 dark:text-white dark:placeholder:text-white/30"
              />''',
    '''              <input
                ref={inputRef}
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                onKeyDown={handleInputKeyDown}
                placeholder={searchPlaceholder}
                className="min-w-0 flex-1 bg-transparent text-[12px] font-semibold text-slate-900 outline-none placeholder:text-slate-400 dark:text-white dark:placeholder:text-white/30"
              />''',
    1,
)
dropdown_path.write_text(dropdown, encoding="utf-8")
# ------------------------------------------------------------
# 2. Use shared SearchableDropdown inside Menu local FilterSelect wrapper
# ------------------------------------------------------------
# Add import.
if 'from "../../components/ui"' not in menu:
    menu = menu.replace(
        'import { menuApi } from "../../services/api";',
        'import { SearchableDropdown } from "../../components/ui";\nimport { menuApi } from "../../services/api";',
        1,
    )
# Remove unused ChevronDown import from menu if local dropdown is replaced.
menu = menu.replace("  ChevronDown,\n", "")
# Remove useRef from React import if no longer used after replacing FilterSelect.
menu = menu.replace("  useRef,\n", "")
# Replace local FilterSelect implementation with wrapper around shared component.
pattern = r'''function FilterSelect\(\{[\s\S]*?\n\}
function PillToggle'''
replacement = '''function FilterSelect({
  label, value, options, onChange,
}: {
  label: string;
  value: string;
  options: Array<{ value: string; label: string }>;
  onChange: (v: string) => void;
}) {
  return (
    <div className="relative">
      <p className="mb-1.5 text-[10px] font-bold uppercase tracking-[0.2em] text-slate-400 dark:text-slate-500">
        {label}
      </p>
      <SearchableDropdown
        value={value}
        options={options.map((option) => ({
          value: option.value,
          label: cleanDisplayText(option.label),
        }))}
        onChange={onChange}
        placeholder={`Select ${label}`}
        searchPlaceholder={`Search ${label.toLowerCase()}...`}
        emptyText={`No ${label.toLowerCase()} found`}
      />
    </div>
  );
}
function PillToggle'''
new_menu, count = re.subn(pattern, replacement, menu, count=1)
if count != 1:
    raise SystemExit("Could not replace local FilterSelect. Send current menu/page.tsx.")
menu = new_menu
# Guard: old dropdown implementation should be gone.
bad_markers = [
    "const [open, setOpen]",
    "ref={ref}",
    "document.addEventListener(\"mousedown\", handle)",
    "<ChevronDown",
]
bad = [marker for marker in bad_markers if marker in menu]
if bad:
    raise SystemExit("Old local dropdown leftovers found: " + ", ".join(bad))
menu_path.write_text(menu, encoding="utf-8")
print("Shared SearchableDropdown implemented in Menu and upgraded with keyboard support.")
