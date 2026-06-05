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
  const colors = {
    blue: {
      card: active
        ? "border-sky-400/40 bg-gradient-to-br from-sky-500/[0.18] to-cyan-500/[0.08] text-white shadow-[0_16px_40px_rgba(14,165,233,0.10)]"
        : "border-white/[0.06] bg-[#0b0f19] text-sky-300 hover:border-sky-400/18 hover:bg-sky-500/[0.04]",
      icon: active
        ? "border-sky-300/38 bg-sky-400/[0.14] text-sky-100"
        : "border-sky-400/22 bg-sky-500/[0.08] text-sky-300",
      label: active ? "text-sky-100/90" : "text-sky-300/58",
      value: "text-white",
      sub: active ? "text-sky-100/72" : "text-white/42",
    },
    emerald: {
      card: active
        ? "border-emerald-400/40 bg-gradient-to-br from-emerald-500/[0.18] to-teal-500/[0.08] text-white shadow-[0_16px_40px_rgba(16,185,129,0.10)]"
        : "border-white/[0.06] bg-[#0b0f19] text-emerald-300 hover:border-emerald-400/18 hover:bg-emerald-500/[0.04]",
      icon: active
        ? "border-emerald-300/38 bg-emerald-400/[0.14] text-emerald-100"
        : "border-emerald-400/22 bg-emerald-500/[0.08] text-emerald-300",
      label: active ? "text-emerald-100/90" : "text-emerald-300/58",
      value: "text-white",
      sub: active ? "text-emerald-100/72" : "text-white/42",
    },
    amber: {
      card: active
        ? "border-amber-400/40 bg-gradient-to-br from-amber-500/[0.18] to-orange-500/[0.08] text-white shadow-[0_16px_40px_rgba(245,158,11,0.10)]"
        : "border-white/[0.06] bg-[#0b0f19] text-amber-300 hover:border-amber-400/18 hover:bg-amber-500/[0.04]",
      icon: active
        ? "border-amber-300/38 bg-amber-400/[0.14] text-amber-100"
        : "border-amber-400/22 bg-amber-500/[0.08] text-amber-300",
      label: active ? "text-amber-100/90" : "text-amber-300/58",
      value: "text-white",
      sub: active ? "text-amber-100/72" : "text-white/42",
    },
    rose: {
      card: active
        ? "border-rose-400/40 bg-gradient-to-br from-rose-500/[0.18] to-red-500/[0.08] text-white shadow-[0_16px_40px_rgba(244,63,94,0.10)]"
        : "border-white/[0.06] bg-[#0b0f19] text-rose-300 hover:border-rose-400/18 hover:bg-rose-500/[0.04]",
      icon: active
        ? "border-rose-300/38 bg-rose-400/[0.14] text-rose-100"
        : "border-rose-400/22 bg-rose-500/[0.08] text-rose-300",
      label: active ? "text-rose-100/90" : "text-rose-300/58",
      value: "text-white",
      sub: active ? "text-rose-100/72" : "text-white/42",
    },
    stone: {
      card: active
        ? "border-slate-400/28 bg-gradient-to-br from-slate-700/[0.22] to-slate-900/[0.10] text-white shadow-[0_16px_40px_rgba(15,23,42,0.12)]"
        : "border-white/[0.06] bg-[#0b0f19] text-slate-300 hover:border-white/[0.10] hover:bg-white/[0.03]",
      icon: active
        ? "border-slate-300/35 bg-white/[0.09] text-slate-100"
        : "border-white/[0.16] bg-white/[0.04] text-slate-200",
      label: active ? "text-slate-100/88" : "text-slate-300/58",
      value: "text-white",
      sub: active ? "text-slate-100/70" : "text-white/42",
    },
  };
  const cfg = colors[color];
  return (
    <button
      type="button"
      onClick={onClick}
      className={`group relative overflow-hidden rounded-xl border p-4 text-left shadow-sm transition-all duration-200 hover:-translate-y-0.5 hover:shadow-lg active:scale-[0.985] ${cfg.card}`}
    >
      <div className="flex items-start justify-between gap-4">
        <div>
          <p className={`text-[11px] font-black uppercase tracking-[0.26em] ${cfg.label}`}>
            {label}
          </p>
          <p className={`mt-3 text-2xl font-black tracking-tight ${cfg.value}`}>
            {value}
          </p>
          <p className={`mt-1 text-xs font-medium ${cfg.sub}`}>{sub}</p>
        </div>
        <div
          className={`grid h-10 w-10 shrink-0 place-items-center rounded-[14px] border transition-all duration-200 group-hover:scale-[1.03] shadow-[inset_0_1px_0_rgba(255,255,255,0.03)] [&_svg]:h-[18px] [&_svg]:w-[18px] [&_svg]:stroke-[2.1] [&_svg]:stroke-current ${cfg.icon}`}
        >
          {icon}
        </div>
      </div>
      <div className="pointer-events-none absolute -right-10 -top-10 h-28 w-28 rounded-full bg-white/5 blur-2xl" />
    </button>
  );
}
'''
text = text[:start] + new_block + text[end:]
path.write_text(text, encoding="utf-8")
print("KpiCard updated with clean premium icon outlines.")
