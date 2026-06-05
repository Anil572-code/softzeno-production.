from pathlib import Path
import re
path = Path(r".\app\frontend\src\app\menu\page.tsx")
text = path.read_text(encoding="utf-8", errors="replace")
# Keep Recipe Missing as violet, but make violet subtle/premium.
text = re.sub(
    r'(<KpiCard\s+label="Recipe Missing"[\s\S]*?\n\s*color=")(stone|violet)(")',
    r'\1violet\3',
    text,
    count=1,
)
start = text.find("function KpiCard(")
end = text.find("\nfunction FilterSelect", start)
if start == -1 or end == -1:
    raise SystemExit("Could not find KpiCard block safely.")
kpi = text[start:end]
# Ensure violet is allowed in the type.
kpi = kpi.replace(
    'color: "blue" | "emerald" | "amber" | "rose" | "stone";',
    'color: "blue" | "emerald" | "amber" | "rose" | "stone" | "violet";',
    1,
)
# Replace existing violet block if present.
violet_block = r'''    violet: {
      card: active
        ? "border-violet-500/22 bg-violet-500/[0.055] text-slate-950 dark:border-violet-500/18 dark:bg-violet-500/[0.045] dark:text-white"
        : "border-slate-200/80 bg-white/70 text-slate-950 shadow-sm shadow-slate-200/30 hover:border-violet-300/45 hover:bg-violet-50/45 dark:border-white/[0.06] dark:bg-white/[0.025] dark:text-white dark:shadow-none dark:hover:border-violet-500/18 dark:hover:bg-violet-500/[0.025]",
      icon: active
        ? "border-violet-500/18 bg-violet-500/[0.10] text-violet-600 dark:border-violet-400/18 dark:bg-violet-500/[0.08] dark:text-violet-300"
        : "border-violet-200/80 bg-violet-50 text-violet-600 dark:border-violet-500/14 dark:bg-violet-500/[0.055] dark:text-violet-300",
      label: "text-violet-600 dark:text-violet-300",
      sub: active ? "text-violet-700/75 dark:text-violet-200/70" : "text-slate-500 dark:text-slate-400",
      value: "text-slate-950 dark:text-white",
    },'''
if "    violet: {" in kpi:
    kpi = re.sub(
        r'\n    violet: \{[\s\S]*?\n    \},(?=\n    stone:|\n  \};)',
        "\n" + violet_block,
        kpi,
        count=1,
    )
else:
    marker = "\n    stone: {"
    if marker not in kpi:
        raise SystemExit("Could not find stone block to insert violet before.")
    kpi = kpi.replace(marker, "\n" + violet_block + marker, 1)
text = text[:start] + kpi + text[end:]
checks = [
    'color="violet"',
    'violet: {',
    'border-violet-500/22 bg-violet-500/[0.055]',
    'dark:border-violet-500/18 dark:bg-violet-500/[0.045]',
    'border-violet-500/18 bg-violet-500/[0.10]',
]
missing = [check for check in checks if check not in text]
if missing:
    raise SystemExit("Patch incomplete. Missing: " + ", ".join(missing))
path.write_text(text, encoding="utf-8")
print("Recipe Missing KPI fixed with subtle premium violet styling.")
