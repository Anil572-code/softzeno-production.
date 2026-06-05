from pathlib import Path
path = Path(r".\app\frontend\src\app\menu\page.tsx")
text = path.read_text(encoding="utf-8", errors="replace")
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
        ? "border-sky-500/36 bg-sky-500/[0.10] dark:border-sky-500/36 dark:bg-sky-500/[0.10]"
        : "border-slate-200 bg-white hover:border-sky-200 hover:bg-sky-50/40 dark:border-white/[0.055] dark:bg-[#0b0f19] dark:hover:border-sky-400/18 dark:hover:bg-[#0d1420]",
      icon: "border-sky-300/45 bg-sky-100 text-sky-700 dark:border-sky-400/18 dark:bg-sky-500/[0.10] dark:text-sky-300",
      label: active ? "text-sky-700 dark:text-sky-200" : "text-slate-600 dark:text-white/62",
      sub: active ? "text-sky-700/70 dark:text-sky-100/70" : "text-slate-500 dark:text-white/40",
    },
    emerald: {
      card: active
        ? "border-emerald-500/36 bg-emerald-500/[0.10] dark:border-emerald-500/36 dark:bg-emerald-500/[0.10]"
        : "border-slate-200 bg-white hover:border-emerald-200 hover:bg-emerald-50/40 dark:border-white/[0.055] dark:bg-[#0b0f19] dark:hover:border-emerald-400/18 dark:hover:bg-[#0c1714]",
      icon: "border-emerald-300/45 bg-emerald-100 text-emerald-700 dark:border-emerald-400/18 dark:bg-emerald-500/[0.10] dark:text-emerald-300",
      label: active ? "text-emerald-700 dark:text-emerald-200" : "text-slate-600 dark:text-white/62",
      sub: active ? "text-emerald-700/70 dark:text-emerald-100/70" : "text-slate-500 dark:text-white/40",
    },
    amber: {
      card: active
        ? "border-amber-500/36 bg-amber-500/[0.10] dark:border-amber-500/36 dark:bg-amber-500/[0.10]"
        : "border-slate-200 bg-white hover:border-amber-200 hover:bg-amber-50/40 dark:border-white/[0.055] dark:bg-[#0b0f19] dark:hover:border-amber-400/18 dark:hover:bg-[#171409]",
      icon: "border-amber-300/45 bg-amber-100 text-amber-700 dark:border-amber-400/18 dark:bg-amber-500/[0.10] dark:text-amber-300",
      label: active ? "text-amber-700 dark:text-amber-200" : "text-slate-600 dark:text-white/62",
      sub: active ? "text-amber-700/70 dark:text-amber-100/70" : "text-slate-500 dark:text-white/40",
    },
    rose: {
      card: active
        ? "border-rose-500/36 bg-rose-500/[0.10] dark:border-rose-500/36 dark:bg-rose-500/[0.10]"
        : "border-slate-200 bg-white hover:border-rose-200 hover:bg-rose-50/40 dark:border-white/[0.055] dark:bg-[#0b0f19] dark:hover:border-rose-400/18 dark:hover:bg-[#170c12]",
      icon: "border-rose-300/45 bg-rose-100 text-rose-700 dark:border-rose-400/18 dark:bg-rose-500/[0.10] dark:text-rose-300",
      label: active ? "text-rose-700 dark:text-rose-200" : "text-slate-600 dark:text-white/62",
      sub: active ? "text-rose-700/70 dark:text-rose-100/70" : "text-slate-500 dark:text-white/40",
    },
    stone: {
      card: active
        ? "border-slate-400/34 bg-slate-100 dark:border-slate-400/24 dark:bg-white/[0.055]"
        : "border-slate-200 bg-white hover:border-slate-300 hover:bg-slate-50 dark:border-white/[0.055] dark:bg-[#0b0f19] dark:hover:border-slate-400/16 dark:hover:bg-[#10131b]",
      icon: "border-slate-300 bg-slate-100 text-slate-600 dark:border-slate-500/18 dark:bg-white/[0.05] dark:text-slate-300",
      label: active ? "text-slate-700 dark:text-slate-100" : "text-slate-600 dark:text-white/62",
      sub: active ? "text-slate-600 dark:text-slate-200/68" : "text-slate-500 dark:text-white/40",
    },
  } as const;
  const tone = toneMap[color];
  return (
    <button
      type="button"
      onClick={onClick}
      className={[
        "group min-h-[94px] rounded-2xl border p-4 text-left transition-all duration-200",
        "shadow-sm shadow-slate-200/50 hover:-translate-y-0.5 active:translate-y-0 active:scale-[0.99]",
        "dark:shadow-[0_14px_35px_rgba(0,0,0,0.16)]",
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
          <p className="text-[28px] font-black leading-none tracking-tight text-slate-950 dark:text-white">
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
checks = [
    "dark:bg-[#0b0f19]",
    "dark:border-white/[0.055]",
    "dark:shadow-[0_14px_35px_rgba(0,0,0,0.16)]",
    "dark:hover:bg-[#0d1420]",
]
missing = [check for check in checks if check not in text]
if missing:
    raise SystemExit("Patch incomplete. Missing: " + ", ".join(missing))
path.write_text(text, encoding="utf-8")
print("Menu KPI cards updated to POS-style active/inactive surfaces.")
