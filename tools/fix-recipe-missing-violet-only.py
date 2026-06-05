from pathlib import Path
import re
path = Path(r".\app\frontend\src\app\menu\page.tsx")
text = path.read_text(encoding="utf-8", errors="replace")
# ------------------------------------------------------------
# 1. Change only Recipe Missing KPI from stone to violet
# ------------------------------------------------------------
text, recipe_count = re.subn(
    r'(<KpiCard\s+label="Recipe Missing"[\s\S]*?\n\s*color=")stone(")',
    r'\1violet\2',
    text,
    count=1,
)
if recipe_count != 1:
    raise SystemExit('Could not update Recipe Missing color="stone" to color="violet".')
# ------------------------------------------------------------
# 2. Locate KpiCard only
# ------------------------------------------------------------
start = text.find("function KpiCard(")
end = text.find("\nfunction FilterSelect", start)
if start == -1 or end == -1:
    raise SystemExit("Could not find KpiCard block safely.")
kpi = text[start:end]
# ------------------------------------------------------------
# 3. Add violet to KpiCard color type only
# ------------------------------------------------------------
kpi = kpi.replace(
    'color: "blue" | "emerald" | "amber" | "rose" | "stone";',
    'color: "blue" | "emerald" | "amber" | "rose" | "stone" | "violet";',
    1,
)
# ------------------------------------------------------------
# 4. Add violet style before stone, without changing card structure
# ------------------------------------------------------------
if "    violet: {" not in kpi:
    marker = "\n    stone: {"
    violet_block = r'''
    violet: {
      card: active
        ? "border-violet-300 bg-violet-50 text-slate-950 dark:border-violet-400/35 dark:bg-violet-500/[0.10] dark:text-white"
        : "border-transparent bg-white text-slate-950 shadow-sm shadow-slate-200/60 hover:bg-violet-50/40 dark:bg-[#06070b] dark:text-white dark:shadow-none dark:hover:bg-violet-500/[0.025]",
      icon: active
        ? "border-violet-300 bg-violet-100 text-violet-700 dark:border-violet-300/28 dark:bg-violet-400/[0.14] dark:text-violet-100"
        : "border-violet-200 bg-violet-50 text-violet-600 dark:border-violet-400/16 dark:bg-violet-500/[0.08] dark:text-violet-300/85",
      label: active ? "text-violet-700 dark:text-violet-100" : "text-violet-600 dark:text-violet-300",
      sub: active ? "text-violet-700/70 dark:text-violet-100/72" : "text-violet-600/80 dark:text-violet-300/70",
      value: "text-slate-950 dark:text-white",
    },'''
    if marker not in kpi:
        raise SystemExit("Could not find stone tone block inside KpiCard.")
    kpi = kpi.replace(marker, violet_block + marker, 1)
# ------------------------------------------------------------
# 5. Put KpiCard back
# ------------------------------------------------------------
text = text[:start] + kpi + text[end:]
# ------------------------------------------------------------
# 6. Safety checks
# ------------------------------------------------------------
checks = [
    'color: "blue" | "emerald" | "amber" | "rose" | "stone" | "violet";',
    'label="Recipe Missing"',
    'color="violet"',
    'violet: {',
    'border-violet-300 bg-violet-50',
    'dark:bg-violet-500/[0.10]',
]
missing = [check for check in checks if check not in text]
if missing:
    raise SystemExit("Patch incomplete. Missing: " + ", ".join(missing))
path.write_text(text, encoding="utf-8")
print("Recipe Missing KPI is now premium violet. No other KPI layout changed.")
