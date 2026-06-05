from pathlib import Path
import re
path = Path(r".\app\frontend\src\app\menu\page.tsx")
text = path.read_text(encoding="utf-8", errors="replace")
# 1) Change only Recipe Missing KPI color from stone/violet leftovers to violet.
text, changed_recipe = re.subn(
    r'(<KpiCard\s+label="Recipe Missing"[\s\S]*?\n\s*color=")(stone|violet)(")',
    r'\1violet\3',
    text,
    count=1,
)
if changed_recipe != 1:
    raise SystemExit('Could not find Recipe Missing KPI color line.')
# 2) Locate only KpiCard.
start = text.find("function KpiCard(")
end = text.find("\nfunction FilterSelect", start)
if start == -1 or end == -1:
    raise SystemExit("Could not safely find KpiCard block.")
kpi = text[start:end]
# 3) Allow violet in the KpiCard color type.
kpi = kpi.replace(
    'color: "blue" | "emerald" | "amber" | "rose" | "stone";',
    'color: "blue" | "emerald" | "amber" | "rose" | "stone" | "violet";',
)
# 4) Remove any bad old violet block first.
kpi = re.sub(
    r'\n\s{4}violet:\s*\{[\s\S]*?\n\s{4}\},(?=\n\s{4}(blue|emerald|amber|rose|stone):|\n\s{2}\})',
    '',
    kpi,
    count=1,
)
# 5) Insert clean purple style before stone.
violet_block = r'''
    violet: {
      card: active
        ? "border-purple-500/30 bg-purple-500/10 text-slate-950 dark:border-purple-400/30 dark:bg-purple-500/[0.10] dark:text-white"
        : "border-transparent bg-white text-slate-950 shadow-sm shadow-slate-200/60 hover:bg-purple-50/45 dark:bg-[#06070b] dark:text-white dark:shadow-none dark:hover:bg-purple-500/[0.025]",
      icon: active
        ? "border-purple-400/30 bg-purple-500/12 text-purple-700 dark:border-purple-300/25 dark:bg-purple-400/[0.14] dark:text-purple-200"
        : "border-purple-200 bg-purple-50 text-purple-600 dark:border-purple-400/16 dark:bg-purple-500/[0.08] dark:text-purple-300/85",
      label: active ? "text-purple-700 dark:text-purple-200" : "text-slate-600 dark:text-white/58",
      sub: active ? "text-purple-700/72 dark:text-purple-200/72" : "text-slate-500 dark:text-white/38",
      value: "text-slate-950 dark:text-white",
    },'''
if "\n    stone: {" not in kpi:
    raise SystemExit("Could not find stone block to insert violet before.")
kpi = kpi.replace("\n    stone: {", "\n" + violet_block + "\n    stone: {", 1)
# 6) Put KpiCard back.
text = text[:start] + kpi + text[end:]
# 7) Safety checks.
checks = [
    'label="Recipe Missing"',
    'color="violet"',
    'color: "blue" | "emerald" | "amber" | "rose" | "stone" | "violet";',
    'violet: {',
    'border-purple-500/30 bg-purple-500/10',
    'dark:bg-purple-500/[0.10]',
]
missing = [c for c in checks if c not in text]
if missing:
    raise SystemExit("Patch incomplete. Missing: " + ", ".join(missing))
path.write_text(text, encoding="utf-8")
print("Recipe Missing KPI now uses clean purple styling only.")
