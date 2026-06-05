from pathlib import Path
import re
path = Path(r".\app\frontend\src\app\menu\page.tsx")
text = path.read_text(encoding="utf-8", errors="replace")
start = text.find("function KpiCard(")
if start == -1:
    raise SystemExit("Could not find function KpiCard in menu/page.tsx.")
next_match = re.search(r"\nfunction\s+[A-Za-z0-9_]+\s*\(", text[start + 1:])
if not next_match:
    raise SystemExit("Could not find next function after KpiCard.")
end = start + 1 + next_match.start()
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
  color: "blue" | "emerald" | "amber" | "rose" | "stone" | "violet";
  icon: React.ReactNode;
  active?: boolean;
  onClick?: () => void;
}) {
  const isRecipeMissing = label === "Recipe Missing";
  const tones = {
    blue: {
      card: active
        ? "border-cyan-500/35 bg-cyan-500/[0.085] dark:border-cyan-400/26 dark:bg-cyan-500/[0.075]"
        : "border-slate-200 bg-white hover:border-cyan-400/35 hover:bg-cyan-50/45 dark:border-white/[0.07] dark:bg-white/[0.045] dark:hover:border-cyan-400/18 dark:hover:bg-cyan-500/[0.035]",
      icon: "border-cyan-500/20 bg-cyan-500/10 text-cyan-600 dark:text-cyan-300",
      label: active ? "text-cyan-700 dark:text-cyan-200" : "text-slate-600 dark:text-slate-300",
      sub: active ? "text-cyan-700/75 dark:text-cyan-200/70" : "text-slate-500 dark:text-slate-400",
    },
    emerald: {
      card: active
        ? "border-emerald-500/35 bg-emerald-500/[0.085] dark:border-emerald-400/26 dark:bg-emerald-500/[0.075]"
        : "border-slate-200 bg-white hover:border-emerald-400/35 hover:bg-emerald-50/45 dark:border-white/[0.07] dark:bg-white/[0.045] dark:hover:border-emerald-400/18 dark:hover:bg-emerald-500/[0.035]",
      icon: "border-emerald-500/20 bg-emerald-500/10 text-emerald-600 dark:text-emerald-300",
      label: active ? "text-emerald-700 dark:text-emerald-200" : "text-slate-600 dark:text-slate-300",
      sub: active ? "text-emerald-700/75 dark:text-emerald-200/70" : "text-slate-500 dark:text-slate-400",
    },
    amber: {
      card: active
        ? "border-amber-500/35 bg-amber-500/[0.085] dark:border-amber-400/26 dark:bg-amber-500/[0.075]"
        : "border-slate-200 bg-white hover:border-amber-400/35 hover:bg-amber-50/45 dark:border-white/[0.07] dark:bg-white/[0.045] dark:hover:border-amber-400/18 dark:hover:bg-amber-500/[0.035]",
      icon: "border-amber-500/20 bg-amber-500/10 text-amber-600 dark:text-amber-300",
      label: active ? "text-amber-700 dark:text-amber-200" : "text-slate-600 dark:text-slate-300",
      sub: active ? "text-amber-700/75 dark:text-amber-200/70" : "text-slate-500 dark:text-slate-400",
    },
    rose: {
      card: active
        ? "border-rose-500/35 bg-rose-500/[0.085] dark:border-rose-400/26 dark:bg-rose-500/[0.075]"
        : "border-slate-200 bg-white hover:border-rose-400/35 hover:bg-rose-50/45 dark:border-white/[0.07] dark:bg-white/[0.045] dark:hover:border-rose-400/18 dark:hover:bg-rose-500/[0.035]",
      icon: "border-rose-500/20 bg-rose-500/10 text-rose-600 dark:text-rose-300",
      label: active ? "text-rose-700 dark:text-rose-200" : "text-slate-600 dark:text-slate-300",
      sub: active ? "text-rose-700/75 dark:text-rose-200/70" : "text-slate-500 dark:text-slate-400",
    },
    violet: {
      card: active
        ? "border-violet-500/32 bg-violet-500/[0.085] dark:border-violet-400/26 dark:bg-violet-500/[0.075]"
        : "border-slate-200 bg-white hover:border-violet-400/35 hover:bg-violet-50/45 dark:border-white/[0.07] dark:bg-white/[0.045] dark:hover:border-violet-400/18 dark:hover:bg-violet-500/[0.035]",
      icon: "border-violet-500/20 bg-violet-500/10 text-violet-600 dark:text-violet-300",
      label: active ? "text-violet-700 dark:text-violet-200" : "text-slate-600 dark:text-slate-300",
      sub: active ? "text-violet-700/75 dark:text-violet-200/70" : "text-slate-500 dark:text-slate-400",
    },
    stone: {
      card: active
        ? "border-slate-400/30 bg-slate-100/70 dark:border-white/[0.10] dark:bg-white/[0.055]"
        : "border-slate-200 bg-white hover:border-slate-300 hover:bg-slate-50 dark:border-white/[0.07] dark:bg-white/[0.045] dark:hover:border-white/[0.11] dark:hover:bg-white/[0.06]",
      icon: "border-slate-300 bg-slate-100 text-slate-600 dark:border-white/[0.10] dark:bg-white/[0.06] dark:text-slate-300",
      label: active ? "text-slate-800 dark:text-slate-200" : "text-slate-600 dark:text-slate-300",
      sub: "text-slate-500 dark:text-slate-400",
    },
  } as const;
  const tone = isRecipeMissing ? tones.violet : tones[color];
  return (
    <button
      type="button"
      onClick={onClick}
      className={[
        "group rounded-2xl border p-4 text-left transition-all duration-200 active:scale-[0.985]",
        "shadow-sm shadow-slate-200/50 dark:shadow-none",
        tone.card,
      ].join(" ")}
    >
      <div className="flex items-start justify-between gap-3">
        <span
          className={[
            "inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border transition-colors",
            "[&_svg]:h-4 [&_svg]:w-4 [&_svg]:stroke-[2]",
            tone.icon,
          ].join(" ")}
        >
          {icon}
        </span>
        <span className="text-2xl font-black leading-none text-slate-950 dark:text-white">
          {value}
        </span>
      </div>
      <p
        className={[
          "mt-3 text-[10px] font-black uppercase tracking-[0.25em]",
          tone.label,
        ].join(" ")}
      >
        {label}
      </p>
      <p className={["mt-1 text-xs font-semibold", tone.sub].join(" ")}>
        {sub}
      </p>
    </button>
  );
}
'''
text = text[:start] + new_kpi + text[end:]
# Make Recipe Missing explicitly violet too.
text, count = re.subn(
    r'(<KpiCard\s+label="Recipe Missing"[\s\S]*?\n\s*color=")[^"]+(")',
    r'\1violet\2',
    text,
    count=1,
)
if count != 1:
    print("Warning: Recipe Missing color prop was not found, but KpiCard direct label override will still style it violet.")
required = [
    'function KpiCard(',
    'const isRecipeMissing = label === "Recipe Missing";',
    'const tone = isRecipeMissing ? tones.violet : tones[color];',
    'color: "blue" | "emerald" | "amber" | "rose" | "stone" | "violet";',
    'border-violet-500/32 bg-violet-500/[0.085]',
]
missing = [x for x in required if x not in text]
if missing:
    raise SystemExit("Patch incomplete. Missing: " + ", ".join(missing))
path.write_text(text, encoding="utf-8")
print("Clean KpiCard replaced. Recipe Missing now uses premium violet directly.")
