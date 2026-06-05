from pathlib import Path
import re
dropdown_path = Path(r".\app\frontend\src\components\ui\searchable-dropdown.tsx")
menu_path = Path(r".\app\frontend\src\app\menu\page.tsx")
dropdown = dropdown_path.read_text(encoding="utf-8", errors="replace")
menu = menu_path.read_text(encoding="utf-8", errors="replace")
# -------------------------------------------------------------------
# 1. Compact and stabilize shared SearchableDropdown
# -------------------------------------------------------------------
# Use trigger width instead of forcing 320px minimum.
dropdown = dropdown.replace(
    "const preferredWidth = Math.max(rect.width, 320);",
    "const preferredWidth = Math.max(rect.width, 220);",
)
# Prefer opening below unless there is genuinely not enough space.
dropdown = dropdown.replace(
    "const openUpward = spaceBelow < 260 && spaceAbove > spaceBelow;",
    "const openUpward = spaceBelow < 180 && spaceAbove > spaceBelow;",
)
# Make menu less tall.
dropdown = dropdown.replace(
    "Math.min(openUpward ? spaceAbove - spacing : spaceBelow - spacing, 360),",
    "Math.min(openUpward ? spaceAbove - spacing : spaceBelow - spacing, 240),",
)
dropdown = dropdown.replace(
    "maxHeight: 320,",
    "maxHeight: 240,",
)
# Compact menu shell.
dropdown = dropdown.replace(
    '"fixed z-[2147483647] overflow-hidden rounded-2xl border border-slate-200 bg-white p-1.5",',
    '"fixed z-[2147483647] overflow-hidden rounded-xl border border-slate-200 bg-white p-1",',
)
dropdown = dropdown.replace(
    '"shadow-[0_26px_90px_rgba(15,23,42,0.20)] ring-1 ring-slate-100/80 backdrop-blur-xl",',
    '"shadow-[0_18px_55px_rgba(15,23,42,0.18)] ring-1 ring-slate-100/80 backdrop-blur-xl",',
)
dropdown = dropdown.replace(
    '"dark:border-white/[0.08] dark:bg-[#0d1018] dark:shadow-[0_26px_90px_rgba(0,0,0,0.68)] dark:ring-white/[0.04]",',
    '"dark:border-white/[0.08] dark:bg-[#0d1018] dark:shadow-[0_18px_55px_rgba(0,0,0,0.58)] dark:ring-white/[0.04]",',
)
# Compact options.
dropdown = dropdown.replace(
    '"group flex w-full items-center justify-between gap-3 rounded-xl px-3 py-2.5 text-left transition",',
    '"group flex w-full items-center justify-between gap-2 rounded-lg px-3 py-2 text-left transition",',
)
# Compact selected/closed field if these classes exist.
dropdown = dropdown.replace("rounded-2xl", "rounded-xl")
dropdown = dropdown.replace("h-11", "h-9")
dropdown = dropdown.replace("py-2.5", "py-2")
dropdown = dropdown.replace("text-[12px]", "text-[11px]")
# Revert any accidental over-compact modal classes? Only dropdown file is affected, safe.
# -------------------------------------------------------------------
# 2. Compact Menu page vertical height
# -------------------------------------------------------------------
# Header spacing and title size.
menu = menu.replace(
    '<header className="mb-5 flex flex-col gap-4 bg-transparent px-0 py-2 xl:flex-row xl:items-start xl:justify-between">',
    '<header className="mb-3 flex flex-col gap-3 bg-transparent px-0 py-1 xl:flex-row xl:items-start xl:justify-between">',
)
menu = menu.replace(
    'className="text-4xl font-bold tracking-tight text-slate-900 dark:text-white sm:text-5xl"',
    'className="text-3xl font-bold tracking-tight text-slate-900 dark:text-white sm:text-4xl"',
)
menu = menu.replace(
    'className="mt-2 text-sm text-slate-500 dark:text-slate-400 max-w-lg leading-relaxed"',
    'className="mt-1.5 text-sm text-slate-500 dark:text-slate-400 max-w-lg leading-relaxed"',
)
menu = menu.replace(
    '<div className="flex items-center gap-2.5 mb-3">',
    '<div className="mb-2 flex items-center gap-2.5">',
)
# Header buttons compact.
menu = menu.replace("px-4 py-2.5 text-sm", "px-3.5 py-2 text-sm")
menu = menu.replace("px-5 py-2.5 text-sm", "px-4 py-2 text-sm")
# KPI section and card compact.
menu = menu.replace(
    '<section className="grid grid-cols-2 gap-3 xl:grid-cols-4">',
    '<section className="grid grid-cols-2 gap-2.5 xl:grid-cols-4">',
)
menu = menu.replace(
    'className={`group relative overflow-hidden rounded-2xl border p-5 text-left shadow-sm transition-all duration-200 hover:-translate-y-0.5 hover:shadow-xl active:scale-[0.985] ${cfg.card}`}',
    'className={`group relative overflow-hidden rounded-xl border p-4 text-left shadow-sm transition-all duration-200 hover:-translate-y-0.5 hover:shadow-lg active:scale-[0.985] ${cfg.card}`}',
)
menu = menu.replace(
    '<p className={`mt-5 text-3xl font-black tracking-tight ${cfg.value}`}>',
    '<p className={`mt-3 text-2xl font-black tracking-tight ${cfg.value}`}>',
)
menu = menu.replace(
    '<p className={`mt-2 text-sm font-medium ${cfg.sub}`}>{sub}</p>',
    '<p className={`mt-1 text-xs font-medium ${cfg.sub}`}>{sub}</p>',
)
menu = menu.replace(
    'className={`grid h-12 w-12 shrink-0 place-items-center rounded-2xl ring-1 transition-transform duration-200 group-hover:scale-105 ${cfg.icon}`}',
    'className={`grid h-10 w-10 shrink-0 place-items-center rounded-xl ring-1 transition-transform duration-200 group-hover:scale-105 ${cfg.icon}`}',
)
# Financial strip compact.
menu = menu.replace(
    '<section className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-5">',
    '<section className="mt-2.5 grid grid-cols-2 gap-2.5 sm:grid-cols-5">',
)
menu = menu.replace(
    'className="rounded-xl border border-slate-200/80 bg-white/70 px-4 py-3 shadow-sm shadow-slate-200/30 dark:border-white/[0.06] dark:bg-white/[0.025] dark:shadow-none"',
    'className="rounded-xl border border-slate-200/80 bg-white/70 px-3 py-2.5 shadow-sm shadow-slate-200/30 dark:border-white/[0.06] dark:bg-white/[0.025] dark:shadow-none"',
)
menu = menu.replace(
    '<p className="mt-1.5 text-base font-bold text-slate-800 dark:text-slate-100">{value}</p>',
    '<p className="mt-1 text-sm font-bold text-slate-800 dark:text-slate-100">{value}</p>',
)
# Search/filter card compact.
menu = menu.replace(
    '<section className="mt-5 rounded-2xl border border-slate-200/80 bg-white/70 p-4 shadow-sm shadow-slate-200/30 dark:border-white/[0.06] dark:bg-white/[0.025] dark:shadow-none sm:p-5">',
    '<section className="mt-3 rounded-xl border border-slate-200/80 bg-white/70 p-3 shadow-sm shadow-slate-200/30 dark:border-white/[0.06] dark:bg-white/[0.025] dark:shadow-none">',
)
menu = menu.replace(
    'className="w-full rounded-xl border border-slate-200/80 bg-white/80 py-2.5 pl-11 pr-4 text-sm text-slate-900 outline-none transition-colors placeholder:text-slate-400 focus:border-amber-400/60 dark:border-white/[0.08] dark:bg-white/[0.035] dark:text-white dark:placeholder:text-white/25"',
    'className="w-full rounded-xl border border-slate-200/80 bg-white/80 py-2 pl-10 pr-4 text-sm text-slate-900 outline-none transition-colors placeholder:text-slate-400 focus:border-amber-400/60 dark:border-white/[0.08] dark:bg-white/[0.035] dark:text-white dark:placeholder:text-white/25"',
)
menu = menu.replace(
    'className={`flex items-center gap-2 rounded-xl border px-4 py-2.5 text-sm font-medium transition-colors ${',
    'className={`flex items-center gap-2 rounded-xl border px-3.5 py-2 text-sm font-medium transition-colors ${',
)
menu = menu.replace(
    '<div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-6 border-t border-slate-100 dark:border-slate-800 pt-4">',
    '<div className="mt-3 grid grid-cols-2 gap-2.5 border-t border-slate-100 pt-3 dark:border-slate-800 sm:grid-cols-3 xl:grid-cols-6">',
)
menu = menu.replace(
    '<div className="mt-3 flex items-center justify-between text-xs text-slate-400 dark:text-slate-500">',
    '<div className="mt-2 flex items-center justify-between text-xs text-slate-400 dark:text-slate-500">',
)
# Table closer to filters.
menu = menu.replace(
    '<section className="mt-4 overflow-hidden rounded-2xl border border-slate-200/80 bg-white/70 shadow-sm shadow-slate-200/30 dark:border-white/[0.06] dark:bg-white/[0.025] dark:shadow-none">',
    '<section className="mt-3 overflow-hidden rounded-xl border border-slate-200/80 bg-white/70 shadow-sm shadow-slate-200/30 dark:border-white/[0.06] dark:bg-white/[0.025] dark:shadow-none">',
)
# Table row compact.
menu = menu.replace("className=\"px-5 py-4\"", "className=\"px-5 py-3\"")
menu = menu.replace("className=\"px-5 py-3.5", "className=\"px-5 py-3")
# FilterSelect wrapper compact when shared SearchableDropdown exists.
menu = menu.replace(
    '''      <SearchableDropdown
        value={value}
        options={options.map((option) => ({
          value: option.value,
          label: cleanDisplayText(option.label),
        }))}
        onChange={onChange}
        placeholder={`Select ${label}`}
        searchPlaceholder={`Search ${label.toLowerCase()}...`}
        emptyText={`No ${label.toLowerCase()} found`}
      />''',
    '''      <SearchableDropdown
        value={value}
        options={options.map((option) => ({
          value: option.value,
          label: cleanDisplayText(option.label),
        }))}
        onChange={onChange}
        placeholder={`Select ${label}`}
        searchPlaceholder={`Search ${label.toLowerCase()}...`}
        emptyText={`No ${label.toLowerCase()} found`}
        className="h-9"
        menuClassName="max-w-[280px]"
      />''',
)
# If shared dropdown import still missing, add it.
if "SearchableDropdown" in menu and "components/ui/searchable-dropdown" not in menu:
    menu = menu.replace(
        'import { menuApi } from "../../services/api";',
        'import { SearchableDropdown } from "../../components/ui/searchable-dropdown";\nimport { menuApi } from "../../services/api";',
        1,
    )
dropdown_path.write_text(dropdown, encoding="utf-8")
menu_path.write_text(menu, encoding="utf-8")
print("Compact dropdown and Menu page UI patch applied.")
