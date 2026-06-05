from pathlib import Path
path = Path(r".\app\frontend\src\app\menu\page.tsx")
text = path.read_text(encoding="utf-8", errors="replace")
# ------------------------------------------------------------
# 1. Replace KpiCard with proper light/dark premium version.
#    Dark inactive = premium black + colored outline.
#    Light inactive = clean white + colored outline.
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
        ? "border-sky-300 bg-sky-50 text-slate-950 dark:border-sky-400/45 dark:bg-sky-500/[0.12] dark:text-white"
        : "border-sky-200/80 bg-white text-slate-950 hover:border-sky-300 hover:bg-sky-50/70 dark:border-sky-400/18 dark:bg-[#05070b] dark:text-white dark:hover:border-sky-400/30 dark:hover:bg-sky-500/[0.035]",
      icon: active
        ? "border-sky-300 bg-sky-100 text-sky-700 dark:border-sky-300/35 dark:bg-sky-400/[0.14] dark:text-sky-100"
        : "border-sky-200 bg-sky-50 text-sky-600 dark:border-sky-400/20 dark:bg-sky-500/[0.08] dark:text-sky-300/85",
      label: active ? "text-sky-700 dark:text-sky-100" : "text-slate-600 dark:text-white/58",
      sub: active ? "text-sky-700/70 dark:text-sky-100/72" : "text-slate-500 dark:text-white/38",
      value: "text-slate-950 dark:text-white",
    },
    emerald: {
      card: active
        ? "border-emerald-300 bg-emerald-50 text-slate-950 dark:border-emerald-400/45 dark:bg-emerald-500/[0.12] dark:text-white"
        : "border-emerald-200/80 bg-white text-slate-950 hover:border-emerald-300 hover:bg-emerald-50/70 dark:border-emerald-400/18 dark:bg-[#05070b] dark:text-white dark:hover:border-emerald-400/30 dark:hover:bg-emerald-500/[0.035]",
      icon: active
        ? "border-emerald-300 bg-emerald-100 text-emerald-700 dark:border-emerald-300/35 dark:bg-emerald-400/[0.14] dark:text-emerald-100"
        : "border-emerald-200 bg-emerald-50 text-emerald-600 dark:border-emerald-400/20 dark:bg-emerald-500/[0.08] dark:text-emerald-300/85",
      label: active ? "text-emerald-700 dark:text-emerald-100" : "text-slate-600 dark:text-white/58",
      sub: active ? "text-emerald-700/70 dark:text-emerald-100/72" : "text-slate-500 dark:text-white/38",
      value: "text-slate-950 dark:text-white",
    },
    amber: {
      card: active
        ? "border-amber-300 bg-amber-50 text-slate-950 dark:border-amber-400/45 dark:bg-amber-500/[0.12] dark:text-white"
        : "border-amber-200/80 bg-white text-slate-950 hover:border-amber-300 hover:bg-amber-50/70 dark:border-amber-400/18 dark:bg-[#05070b] dark:text-white dark:hover:border-amber-400/30 dark:hover:bg-amber-500/[0.035]",
      icon: active
        ? "border-amber-300 bg-amber-100 text-amber-700 dark:border-amber-300/35 dark:bg-amber-400/[0.14] dark:text-amber-100"
        : "border-amber-200 bg-amber-50 text-amber-600 dark:border-amber-400/20 dark:bg-amber-500/[0.08] dark:text-amber-300/85",
      label: active ? "text-amber-700 dark:text-amber-100" : "text-slate-600 dark:text-white/58",
      sub: active ? "text-amber-700/70 dark:text-amber-100/72" : "text-slate-500 dark:text-white/38",
      value: "text-slate-950 dark:text-white",
    },
    rose: {
      card: active
        ? "border-rose-300 bg-rose-50 text-slate-950 dark:border-rose-400/45 dark:bg-rose-500/[0.12] dark:text-white"
        : "border-rose-200/80 bg-white text-slate-950 hover:border-rose-300 hover:bg-rose-50/70 dark:border-rose-400/18 dark:bg-[#05070b] dark:text-white dark:hover:border-rose-400/30 dark:hover:bg-rose-500/[0.035]",
      icon: active
        ? "border-rose-300 bg-rose-100 text-rose-700 dark:border-rose-300/35 dark:bg-rose-400/[0.14] dark:text-rose-100"
        : "border-rose-200 bg-rose-50 text-rose-600 dark:border-rose-400/20 dark:bg-rose-500/[0.08] dark:text-rose-300/85",
      label: active ? "text-rose-700 dark:text-rose-100" : "text-slate-600 dark:text-white/58",
      sub: active ? "text-rose-700/70 dark:text-rose-100/72" : "text-slate-500 dark:text-white/38",
      value: "text-slate-950 dark:text-white",
    },
    stone: {
      card: active
        ? "border-slate-300 bg-slate-100 text-slate-950 dark:border-slate-400/28 dark:bg-white/[0.06] dark:text-white"
        : "border-slate-200 bg-white text-slate-950 hover:border-slate-300 hover:bg-slate-50 dark:border-slate-500/18 dark:bg-[#05070b] dark:text-white dark:hover:border-slate-400/26 dark:hover:bg-white/[0.035]",
      icon: active
        ? "border-slate-300 bg-white text-slate-700 dark:border-slate-300/22 dark:bg-white/[0.08] dark:text-slate-100"
        : "border-slate-200 bg-slate-50 text-slate-500 dark:border-slate-500/18 dark:bg-white/[0.04] dark:text-slate-300/80",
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
        "shadow-sm shadow-slate-200/40 hover:-translate-y-0.5 active:translate-y-0 active:scale-[0.99]",
        "dark:shadow-none",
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
# 2. Trash portal: dark mode premium black, light mode clean white.
#    Keep layout same.
# ------------------------------------------------------------
replacements = {
    'border border-slate-700/55 bg-[#071126] shadow-[0_24px_90px_rgba(0,0,0,0.58)]':
        'border border-slate-200 bg-white shadow-2xl shadow-slate-300/40 dark:border-slate-800 dark:bg-[#05070b] dark:shadow-[0_24px_90px_rgba(0,0,0,0.58)]',
    'border-b border-slate-700/45 bg-[#09142a]':
        'border-b border-slate-200 bg-slate-50 dark:border-slate-800 dark:bg-[#070a10]',
    'text-rose-200':
        'text-rose-500 dark:text-rose-200',
    'border border-slate-600/60 bg-slate-800/80 text-[11px] font-black text-slate-300':
        'border border-slate-200 bg-white text-[11px] font-black text-slate-500 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300',
    'text-xl font-black tracking-tight text-white':
        'text-xl font-black tracking-tight text-slate-950 dark:text-white',
    'border border-slate-700/55 bg-slate-900/70 px-3':
        'border border-slate-200 bg-white px-3 dark:border-slate-800 dark:bg-slate-900/70',
    'text-[9px] font-black uppercase tracking-[0.18em] text-white/35':
        'text-[9px] font-black uppercase tracking-[0.18em] text-slate-400 dark:text-white/35',
    'text-sm font-black text-white':
        'text-sm font-black text-slate-950 dark:text-white',
    'border border-slate-700/55 bg-slate-900/70 text-white/45':
        'border border-slate-200 bg-white text-slate-400 dark:border-slate-800 dark:bg-slate-900/70 dark:text-white/45',
    'hover:bg-slate-800 hover:text-white':
        'hover:bg-slate-100 hover:text-slate-950 dark:hover:bg-slate-800 dark:hover:text-white',
    'border border-slate-700/55 bg-slate-950/35':
        'border border-slate-200 bg-white dark:border-slate-800 dark:bg-[#06080d]',
    'text-white/32':
        'text-slate-400 dark:text-white/32',
    'text-sm font-semibold text-white outline-none placeholder:text-white/26':
        'text-sm font-semibold text-slate-900 outline-none placeholder:text-slate-400 dark:text-white dark:placeholder:text-white/26',
    'text-white/35 transition hover:bg-slate-800 hover:text-white/70':
        'text-slate-400 transition hover:bg-slate-100 hover:text-slate-700 dark:text-white/35 dark:hover:bg-slate-800 dark:hover:text-white/70',
    'text-xs font-semibold text-white/42':
        'text-xs font-semibold text-slate-500 dark:text-white/42',
    'font-black text-white/70':
        'font-black text-slate-800 dark:text-white/70',
    'border border-slate-700/45 bg-slate-950/20':
        'border border-slate-200 bg-white dark:border-slate-800 dark:bg-[#06080d]',
    'border border-slate-700/55 bg-slate-900/70 text-white/24':
        'border border-slate-200 bg-slate-50 text-slate-300 dark:border-slate-800 dark:bg-slate-900/70 dark:text-white/24',
    'text-lg font-black text-white/78':
        'text-lg font-black text-slate-800 dark:text-white/78',
    'text-sm font-semibold leading-6 text-white/36':
        'text-sm font-semibold leading-6 text-slate-500 dark:text-white/36',
    'border border-slate-800/80 bg-slate-900/35':
        'border border-slate-200 bg-slate-50/80 dark:border-slate-800/80 dark:bg-slate-900/35',
    'hover:border-slate-700 hover:bg-slate-900/60':
        'hover:border-slate-300 hover:bg-white dark:hover:border-slate-700 dark:hover:bg-slate-900/60',
    'bg-slate-800/90 text-slate-400':
        'bg-slate-100 text-slate-400 dark:bg-slate-800/90 dark:text-slate-400',
    'text-sm font-black text-white':
        'text-sm font-black text-slate-950 dark:text-white',
    'text-[11px] font-semibold text-white/42':
        'text-[11px] font-semibold text-slate-500 dark:text-white/42',
}
for old, new in replacements.items():
    text = text.replace(old, new)
# ------------------------------------------------------------
# 3. Restore button: light/dark premium contained.
# ------------------------------------------------------------
text = text.replace(
    'className="group inline-flex h-9 shrink-0 items-center justify-center gap-2 overflow-hidden rounded-xl bg-emerald-500/12 px-3.5 text-xs font-black text-emerald-200 transition-all duration-200 hover:-translate-y-0.5 hover:bg-emerald-500 hover:text-white active:translate-y-0 disabled:cursor-not-allowed disabled:opacity-60"',
    'className="group inline-flex h-9 shrink-0 items-center justify-center gap-2 overflow-hidden rounded-xl bg-emerald-50 px-3.5 text-xs font-black text-emerald-700 transition-all duration-200 hover:-translate-y-0.5 hover:bg-emerald-500 hover:text-white active:translate-y-0 disabled:cursor-not-allowed disabled:opacity-60 dark:bg-emerald-500/12 dark:text-emerald-200 dark:hover:bg-emerald-500 dark:hover:text-white"',
)
# ------------------------------------------------------------
# Safety checks
# ------------------------------------------------------------
checks = [
    "dark:bg-[#05070b]",
    "bg-white text-slate-950 hover:border-sky-300",
    "dark:border-sky-400/18 dark:bg-[#05070b]",
    "bg-slate-50 dark:border-slate-800 dark:bg-[#070a10]",
    "dark:bg-[#06080d]",
]
missing = [check for check in checks if check not in text]
if missing:
    raise SystemExit("Patch incomplete. Missing: " + ", ".join(missing))
path.write_text(text, encoding="utf-8")
print("Light/dark KPI and premium black Trash portal polish applied.")
