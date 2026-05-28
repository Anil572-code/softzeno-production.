import type { ReactNode } from "react";
export type KpiTone = "blue" | "purple" | "emerald" | "orange" | "red" | "cyan";
const kpiStyles: Record<
  KpiTone,
  {
    selected: string;
    idle: string;
    iconSelected: string;
    iconIdle: string;
    dot: string;
  }
> = {
  emerald: {
    selected:
      "border-emerald-200 bg-emerald-50/70 ring-1 ring-emerald-100 dark:border-emerald-400/16 dark:bg-emerald-500/[0.055] dark:ring-emerald-400/10",
    idle:
      "border-slate-200/70 bg-white hover:border-emerald-200 hover:bg-emerald-50/25 dark:border-white/[0.07] dark:bg-[#0d1117] dark:hover:border-emerald-400/12 dark:hover:bg-emerald-500/[0.025]",
    iconSelected:
      "border-emerald-200 bg-emerald-100/70 text-emerald-700 dark:border-emerald-400/14 dark:bg-emerald-500/[0.09] dark:text-emerald-300",
    iconIdle:
      "border-emerald-100 bg-emerald-50/70 text-emerald-600 dark:border-emerald-400/10 dark:bg-emerald-500/[0.07] dark:text-emerald-300",
    dot: "bg-emerald-500",
  },
  blue: {
    selected:
      "border-sky-200 bg-sky-50/70 ring-1 ring-sky-100 dark:border-sky-400/16 dark:bg-sky-500/[0.055] dark:ring-sky-400/10",
    idle:
      "border-slate-200/70 bg-white hover:border-sky-200 hover:bg-sky-50/25 dark:border-white/[0.07] dark:bg-[#0d1117] dark:hover:border-sky-400/12 dark:hover:bg-sky-500/[0.025]",
    iconSelected:
      "border-sky-200 bg-sky-100/70 text-sky-700 dark:border-sky-400/14 dark:bg-sky-500/[0.09] dark:text-sky-300",
    iconIdle:
      "border-sky-100 bg-sky-50/70 text-sky-600 dark:border-sky-400/10 dark:bg-sky-500/[0.07] dark:text-sky-300",
    dot: "bg-sky-500",
  },
  orange: {
    selected:
      "border-amber-200 bg-amber-50/70 ring-1 ring-amber-100 dark:border-amber-400/16 dark:bg-amber-500/[0.055] dark:ring-amber-400/10",
    idle:
      "border-slate-200/70 bg-white hover:border-amber-200 hover:bg-amber-50/25 dark:border-white/[0.07] dark:bg-[#0d1117] dark:hover:border-amber-400/12 dark:hover:bg-amber-500/[0.025]",
    iconSelected:
      "border-amber-200 bg-amber-100/70 text-amber-700 dark:border-amber-400/14 dark:bg-amber-500/[0.09] dark:text-amber-300",
    iconIdle:
      "border-amber-100 bg-amber-50/70 text-amber-600 dark:border-amber-400/10 dark:bg-amber-500/[0.07] dark:text-amber-300",
    dot: "bg-amber-500",
  },
  purple: {
    selected:
      "border-violet-200 bg-violet-50/70 ring-1 ring-violet-100 dark:border-violet-400/16 dark:bg-violet-500/[0.055] dark:ring-violet-400/10",
    idle:
      "border-slate-200/70 bg-white hover:border-violet-200 hover:bg-violet-50/25 dark:border-white/[0.07] dark:bg-[#0d1117] dark:hover:border-violet-400/12 dark:hover:bg-violet-500/[0.025]",
    iconSelected:
      "border-violet-200 bg-violet-100/70 text-violet-700 dark:border-violet-400/14 dark:bg-violet-500/[0.09] dark:text-violet-300",
    iconIdle:
      "border-violet-100 bg-violet-50/70 text-violet-600 dark:border-violet-400/10 dark:bg-violet-500/[0.07] dark:text-violet-300",
    dot: "bg-violet-500",
  },
  red: {
    selected:
      "border-red-200 bg-red-50/70 ring-1 ring-red-100 dark:border-red-400/16 dark:bg-red-500/[0.055] dark:ring-red-400/10",
    idle:
      "border-slate-200/70 bg-white hover:border-red-200 hover:bg-red-50/25 dark:border-white/[0.07] dark:bg-[#0d1117] dark:hover:border-red-400/12 dark:hover:bg-red-500/[0.025]",
    iconSelected:
      "border-red-200 bg-red-100/70 text-red-700 dark:border-red-400/14 dark:bg-red-500/[0.09] dark:text-red-300",
    iconIdle:
      "border-red-100 bg-red-50/70 text-red-600 dark:border-red-400/10 dark:bg-red-500/[0.07] dark:text-red-300",
    dot: "bg-red-500",
  },
  cyan: {
    selected:
      "border-cyan-200 bg-cyan-50/70 ring-1 ring-cyan-100 dark:border-cyan-400/16 dark:bg-cyan-500/[0.055] dark:ring-cyan-400/10",
    idle:
      "border-slate-200/70 bg-white hover:border-cyan-200 hover:bg-cyan-50/25 dark:border-white/[0.07] dark:bg-[#0d1117] dark:hover:border-cyan-400/12 dark:hover:bg-cyan-500/[0.025]",
    iconSelected:
      "border-cyan-200 bg-cyan-100/70 text-cyan-700 dark:border-cyan-400/14 dark:bg-cyan-500/[0.09] dark:text-cyan-300",
    iconIdle:
      "border-cyan-100 bg-cyan-50/70 text-cyan-600 dark:border-cyan-400/10 dark:bg-cyan-500/[0.07] dark:text-cyan-300",
    dot: "bg-cyan-500",
  },
};
export function KpiCard({
  title,
  value,
  helper,
  badge,
  icon,
  tone,
  selected,
  onClick,
}: {
  title: string;
  value: string;
  helper: string;
  badge: string;
  icon: ReactNode;
  tone: KpiTone;
  selected?: boolean;
  onClick?: () => void;
}) {
  const style = kpiStyles[tone];
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={!onClick}
      className={`group rounded-2xl border p-4 text-left shadow-sm transition duration-200 active:scale-[0.99] disabled:pointer-events-none dark:shadow-none ${
        selected ? style.selected : style.idle
      } ${onClick ? "cursor-pointer hover:-translate-y-0.5" : "cursor-default"}`}
    >
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-[9px] font-extrabold uppercase tracking-[0.18em] text-slate-400 dark:text-white/26">
            {title}
          </p>
          <h2 className="mt-2.5 text-[1.35rem] font-extrabold leading-none tracking-tight text-slate-900 dark:text-white sm:text-[1.5rem]">
            {value}
          </h2>
          <p className="mt-1.5 text-[11px] font-medium leading-4 text-slate-500 dark:text-white/36">
            {helper}
          </p>
        </div>
        <div
          className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border transition ${
            selected ? style.iconSelected : style.iconIdle
          }`}
        >
          {icon}
        </div>
      </div>
      <div className="mt-4 flex items-center gap-2">
        <span className={`h-1.5 w-1.5 rounded-full ${style.dot}`} />
        <span className="text-[10px] font-semibold text-slate-400 dark:text-white/26">
          {badge}
        </span>
      </div>
    </button>
  );
}
