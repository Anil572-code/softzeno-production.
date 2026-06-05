from pathlib import Path
path = Path(r".\app\frontend\src\app\menu\page.tsx")
text = path.read_text(encoding="utf-8", errors="replace")
start = text.find("function KpiCard(")
end = text.find("\nfunction FilterSelect", start)
if start == -1 or end == -1:
    raise SystemExit("Could not find KpiCard block.")
new_block = r'''function KpiCard({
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
  const colorMap = {
    blue: {
      active: "border-blue-500/30 bg-blue-500/10",
      icon: "border-blue-500/20 bg-blue-500/10 text-blue-600 dark:text-blue-400",
      label: "text-blue-600 dark:text-blue-400",
      value: "text-blue-700 dark:text-blue-300",
    },
    emerald: {
      active: "border-emerald-500/30 bg-emerald-500/10",
      icon: "border-emerald-500/20 bg-emerald-500/10 text-emerald-600 dark:text-emerald-400",
      label: "text-emerald-600 dark:text-emerald-400",
      value: "text-emerald-700 dark:text-emerald-300",
    },
    amber: {
      active: "border-amber-500/30 bg-amber-500/10",
      icon: "border-amber-500/20 bg-amber-500/10 text-amber-600 dark:text-amber-400",
      label: "text-amber-600 dark:text-amber-400",
      value: "text-amber-700 dark:text-amber-300",
    },
    rose: {
      active: "border-red-500/30 bg-red-500/10",
      icon: "border-red-500/20 bg-red-500/10 text-red-600 dark:text-red-400",
      label: "text-red-600 dark:text-red-400",
      value: "text-red-700 dark:text-red-300",
    },
    stone: {
      active: "border-slate-300 bg-slate-50 dark:border-white/[0.10] dark:bg-white/[0.04]",
      icon: "border-slate-300 bg-slate-100 text-slate-600 dark:border-white/[0.10] dark:bg-white/[0.06] dark:text-slate-300",
      label: "text-slate-600 dark:text-slate-300",
      value: "text-slate-900 dark:text-white",
    },
  } as const;
  const tone = colorMap[color];
  return (
    <button
      type="button"
      onClick={onClick}
      className={[
        "rounded-2xl border p-4 text-left transition-all duration-200 active:scale-[0.98]",
        active
          ? tone.active
          : "border-slate-200 bg-white hover:border-slate-300 hover:bg-slate-50 dark:border-white/[0.07] dark:bg-white/[0.04] dark:hover:border-white/10 dark:hover:bg-white/[0.06]",
      ].join(" ")}
    >
      <div className="flex items-start justify-between gap-3">
        <div
          className={[
            "inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border",
            "[&_svg]:h-4 [&_svg]:w-4 [&_svg]:stroke-[2]",
            tone.icon,
          ].join(" ")}
        >
          {icon}
        </div>
        <p
          className={[
            "text-2xl font-bold leading-none",
            active ? tone.value : "text-slate-900 dark:text-white",
          ].join(" ")}
        >
          {value}
        </p>
      </div>
      <p
        className={[
          "mt-3 text-[10px] font-black uppercase tracking-[0.25em]",
          active ? tone.label : "text-slate-500 dark:text-slate-400",
        ].join(" ")}
      >
        {label}
      </p>
      <p className="mt-1 text-xs font-semibold text-slate-500 dark:text-slate-400">
        {sub}
      </p>
    </button>
  );
}
'''
text = text[:start] + new_block + text[end:]
required = [
    'dark:bg-white/[0.04]',
    'dark:border-white/[0.07]',
    'inline-flex h-9 w-9',
    '[&_svg]:h-4 [&_svg]:w-4 [&_svg]:stroke-[2]',
    'border-blue-500/20 bg-blue-500/10',
]
missing = [x for x in required if x not in text]
if missing:
    raise SystemExit("Patch incomplete. Missing: " + ", ".join(missing))
path.write_text(text, encoding="utf-8")
print("KPI cards restored to POS-style with clean icons only.")
