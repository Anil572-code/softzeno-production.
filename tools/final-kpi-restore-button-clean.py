from pathlib import Path
path = Path(r".\app\frontend\src\app\menu\page.tsx")
text = path.read_text(encoding="utf-8", errors="replace")
# ------------------------------------------------------------
# 1. Replace KpiCard only.
# Inactive cards:
# - no bright outline
# - premium black in dark mode
# - clean readable white card in light mode
# Active card:
# - subtle color tint, not too bright
# ------------------------------------------------------------
new_kpi = r'''function KpiCard({
  label,
  value,
  sub,
  color,
  icon,
  active,
  onClick,
}: {
  label: string;
  value: string | number;
  sub: string;
  color: "blue" | "emerald" | "amber" | "rose" | "stone";
  icon: React.ReactNode;
  active?: boolean;
  onClick?: () => void;
}) {
  const toneMap = {
    blue: {
      card: active
        ? "border-sky-300 bg-sky-50 text-slate-950 dark:border-sky-400/35 dark:bg-sky-500/[0.10] dark:text-white"
        : "border-transparent bg-white text-slate-950 shadow-sm shadow-slate-200/60 hover:bg-sky-50/40 dark:bg-[#06070b] dark:text-white dark:shadow-none dark:hover:bg-sky-500/[0.025]",
      icon: active
        ? "border-sky-300 bg-sky-100 text-sky-700 dark:border-sky-300/28 dark:bg-sky-400/[0.14] dark:text-sky-100"
        : "border-sky-200 bg-sky-50 text-sky-600 dark:border-sky-400/16 dark:bg-sky-500/[0.08] dark:text-sky-300/80",
      label: active ? "text-sky-700 dark:text-sky-100" : "text-slate-600 dark:text-white/58",
      sub: active ? "text-sky-700/70 dark:text-sky-100/72" : "text-slate-500 dark:text-white/38",
      value: "text-slate-950 dark:text-white",
    },
    emerald: {
      card: active
        ? "border-emerald-300 bg-emerald-50 text-slate-950 dark:border-emerald-400/35 dark:bg-emerald-500/[0.10] dark:text-white"
        : "border-transparent bg-white text-slate-950 shadow-sm shadow-slate-200/60 hover:bg-emerald-50/40 dark:bg-[#06070b] dark:text-white dark:shadow-none dark:hover:bg-emerald-500/[0.025]",
      icon: active
        ? "border-emerald-300 bg-emerald-100 text-emerald-700 dark:border-emerald-300/28 dark:bg-emerald-400/[0.14] dark:text-emerald-100"
        : "border-emerald-200 bg-emerald-50 text-emerald-600 dark:border-emerald-400/16 dark:bg-emerald-500/[0.08] dark:text-emerald-300/80",
      label: active ? "text-emerald-700 dark:text-emerald-100" : "text-slate-600 dark:text-white/58",
      sub: active ? "text-emerald-700/70 dark:text-emerald-100/72" : "text-slate-500 dark:text-white/38",
      value: "text-slate-950 dark:text-white",
    },
    amber: {
      card: active
        ? "border-amber-300 bg-amber-50 text-slate-950 dark:border-amber-400/35 dark:bg-amber-500/[0.10] dark:text-white"
        : "border-transparent bg-white text-slate-950 shadow-sm shadow-slate-200/60 hover:bg-amber-50/40 dark:bg-[#06070b] dark:text-white dark:shadow-none dark:hover:bg-amber-500/[0.025]",
      icon: active
        ? "border-amber-300 bg-amber-100 text-amber-700 dark:border-amber-300/28 dark:bg-amber-400/[0.14] dark:text-amber-100"
        : "border-amber-200 bg-amber-50 text-amber-600 dark:border-amber-400/16 dark:bg-amber-500/[0.08] dark:text-amber-300/80",
      label: active ? "text-amber-700 dark:text-amber-100" : "text-slate-600 dark:text-white/58",
      sub: active ? "text-amber-700/70 dark:text-amber-100/72" : "text-slate-500 dark:text-white/38",
      value: "text-slate-950 dark:text-white",
    },
    rose: {
      card: active
        ? "border-rose-300 bg-rose-50 text-slate-950 dark:border-rose-400/35 dark:bg-rose-500/[0.10] dark:text-white"
        : "border-transparent bg-white text-slate-950 shadow-sm shadow-slate-200/60 hover:bg-rose-50/40 dark:bg-[#06070b] dark:text-white dark:shadow-none dark:hover:bg-rose-500/[0.025]",
      icon: active
        ? "border-rose-300 bg-rose-100 text-rose-700 dark:border-rose-300/28 dark:bg-rose-400/[0.14] dark:text-rose-100"
        : "border-rose-200 bg-rose-50 text-rose-600 dark:border-rose-400/16 dark:bg-rose-500/[0.08] dark:text-rose-300/80",
      label: active ? "text-rose-700 dark:text-rose-100" : "text-slate-600 dark:text-white/58",
      sub: active ? "text-rose-700/70 dark:text-rose-100/72" : "text-slate-500 dark:text-white/38",
      value: "text-slate-950 dark:text-white",
    },
    stone: {
      card: active
        ? "border-slate-300 bg-slate-100 text-slate-950 dark:border-slate-400/24 dark:bg-white/[0.055] dark:text-white"
        : "border-transparent bg-white text-slate-950 shadow-sm shadow-slate-200/60 hover:bg-slate-50 dark:bg-[#06070b] dark:text-white dark:shadow-none dark:hover:bg-white/[0.025]",
      icon: active
        ? "border-slate-300 bg-white text-slate-700 dark:border-slate-300/20 dark:bg-white/[0.08] dark:text-slate-100"
        : "border-slate-200 bg-slate-50 text-slate-500 dark:border-slate-500/14 dark:bg-white/[0.04] dark:text-slate-300/80",
      label: active ? "text-slate-700 dark:text-slate-100" : "text-slate-600 dark:text-white/58",
      sub: active ? "text-slate-600 dark:text-slate-200/68" : "text-slate-500 dark:text-white/38",
      value: "text-slate-950 dark:text-white",
    },
  } as const;
  const tone = toneMap[color];
  return (
    <button
      type="button"
      onClick={onClick}
      className={[
        "group min-h-[94px] rounded-2xl border p-4 text-left transition-all duration-200",
        "hover:-translate-y-0.5 active:translate-y-0 active:scale-[0.99]",
        tone.card,
      ].join(" ")}
    >
      <div className="flex h-full flex-col justify-between">
        <div className="flex items-start justify-between gap-3">
          <div
            className={[
              "grid h-10 w-10 shrink-0 place-items-center rounded-2xl border transition-transform duration-200 group-hover:scale-[1.03]",
              tone.icon,
            ].join(" ")}
          >
            {icon}
          </div>
          <p className={["text-[28px] font-black leading-none tracking-tight", tone.value].join(" ")}>
            {value}
          </p>
        </div>
        <div className="mt-3">
          <p className={["truncate text-[10px] font-black uppercase tracking-[0.25em]", tone.label].join(" ")}>
            {label}
          </p>
          <p className={["mt-1 truncate text-xs font-semibold", tone.sub].join(" ")}>
            {sub}
          </p>
        </div>
      </div>
    </button>
  );
}
'''
start = text.find("function KpiCard(")
end = text.find("\nfunction FilterSelect", start)
if start == -1 or end == -1:
    raise SystemExit("Could not find KpiCard block.")
text = text[:start] + new_kpi + text[end:]
# ------------------------------------------------------------
# 2. Fix Trash restore button.
# Current dark mode is showing white because light classes are winning.
# Use one contained premium emerald style for both modes.
# ------------------------------------------------------------
old_restore_button_class = (
    'className="group inline-flex h-9 shrink-0 items-center justify-center gap-2 overflow-hidden rounded-xl '
    'bg-emerald-50 px-3.5 text-xs font-black text-emerald-700 transition-all duration-200 '
    'hover:-translate-y-0.5 hover:bg-emerald-500 hover:text-white active:translate-y-0 disabled:cursor-not-allowed '
    'disabled:opacity-60 dark:bg-emerald-500/12 dark:text-emerald-200 dark:hover:bg-emerald-500 dark:hover:text-white"'
)
new_restore_button_class = (
    'className="group inline-flex h-9 shrink-0 items-center justify-center gap-2 overflow-hidden rounded-xl '
    'bg-emerald-500/12 px-3.5 text-xs font-black text-emerald-300 transition-all duration-200 '
    'hover:-translate-y-0.5 hover:bg-emerald-500 hover:text-white active:translate-y-0 disabled:cursor-not-allowed disabled:opacity-60"'
)
if old_restore_button_class in text:
    text = text.replace(old_restore_button_class, new_restore_button_class, 1)
else:
    # Fallback: replace the class on the row restore button by locating the button before setPendingRestoreItem.
    marker = "onClick={() => setPendingRestoreItem(item)}"
    marker_index = text.find(marker)
    if marker_index == -1:
        raise SystemExit("Could not find Trash row restore button.")
    class_start = text.rfind('className="', 0, marker_index)
    class_end = text.find('"', class_start + len('className="'))
    if class_start == -1 or class_end == -1:
        raise SystemExit("Could not find Trash row restore button className.")
    text = (
        text[:class_start]
        + new_restore_button_class
        + text[class_end + 1:]
    )
# ------------------------------------------------------------
# 3. Make Trash modal darker black in dark mode, less blue.
# ------------------------------------------------------------
text = text.replace("dark:bg-[#05070b]", "dark:bg-[#030407]")
text = text.replace("dark:bg-[#070a10]", "dark:bg-[#040509]")
text = text.replace("dark:bg-[#06080d]", "dark:bg-[#030407]")
checks = [
    "border-transparent bg-white text-slate-950",
    "dark:bg-[#06070b]",
    "bg-emerald-500/12 px-3.5 text-xs font-black text-emerald-300",
    "dark:bg-[#030407]",
]
missing = [check for check in checks if check not in text]
if missing:
    raise SystemExit("Patch incomplete. Missing: " + ", ".join(missing))
path.write_text(text, encoding="utf-8")
print("Final KPI inactive border removal and dark restore button fix applied.")
