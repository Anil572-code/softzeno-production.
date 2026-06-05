from pathlib import Path
path = Path(r".\app\frontend\src\app\menu\page.tsx")
text = path.read_text(encoding="utf-8", errors="replace")
# ------------------------------------------------------------
# 1. Compact premium KPI card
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
  const theme = {
    blue: {
      border: active ? "border-sky-400/35" : "border-sky-400/12",
      icon: "border-sky-400/20 bg-sky-500/10 text-sky-300",
      line: "bg-sky-400/80",
      glow: "from-sky-500/10",
    },
    emerald: {
      border: active ? "border-emerald-400/35" : "border-emerald-400/12",
      icon: "border-emerald-400/20 bg-emerald-500/10 text-emerald-300",
      line: "bg-emerald-400/80",
      glow: "from-emerald-500/10",
    },
    amber: {
      border: active ? "border-amber-400/35" : "border-amber-400/12",
      icon: "border-amber-400/20 bg-amber-500/10 text-amber-300",
      line: "bg-amber-300/80",
      glow: "from-amber-500/10",
    },
    rose: {
      border: active ? "border-rose-400/35" : "border-rose-400/12",
      icon: "border-rose-400/20 bg-rose-500/10 text-rose-300",
      line: "bg-rose-400/80",
      glow: "from-rose-500/10",
    },
    stone: {
      border: active ? "border-slate-300/25" : "border-white/[0.08]",
      icon: "border-white/[0.10] bg-white/[0.04] text-slate-300",
      line: "bg-slate-300/70",
      glow: "from-white/[0.06]",
    },
  } as const;
  const t = theme[color];
  return (
    <button
      type="button"
      onClick={onClick}
      className={[
        "group relative min-h-[92px] overflow-hidden rounded-2xl border px-4 py-3.5 text-left transition-all duration-200",
        "bg-white/[0.035] hover:-translate-y-0.5 hover:bg-white/[0.055]",
        "shadow-[0_1px_0_rgba(255,255,255,0.03)_inset]",
        active
          ? `${t.border} ring-1 ring-white/[0.04]`
          : `${t.border} hover:border-white/[0.14]`,
      ].join(" ")}
    >
      <div className={["pointer-events-none absolute inset-0 bg-gradient-to-br via-transparent to-transparent", active ? `${t.glow} opacity-100` : "from-white/[0.025] opacity-100"].join(" ")} />
      <div className="relative z-10 flex h-full flex-col justify-between">
        <div className="flex items-start justify-between gap-3">
          <div className={["grid h-9 w-9 shrink-0 place-items-center rounded-xl border", t.icon].join(" ")}>
            {icon}
          </div>
          <p className="text-2xl font-black leading-none tracking-tight text-white">
            {value}
          </p>
        </div>
        <div className="mt-4">
          <div className="mb-2 h-[2px] w-8 rounded-full bg-white/[0.08]">
            <div className={["h-[2px] w-5 rounded-full", t.line].join(" ")} />
          </div>
          <p className="truncate text-[10px] font-black uppercase tracking-[0.24em] text-white/58">
            {label}
          </p>
          <p className="mt-1 truncate text-xs font-semibold text-white/38">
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
    raise SystemExit("Could not find KpiCard boundary.")
text = text[:start] + new_kpi + text[end:]
# ------------------------------------------------------------
# 2. Compact premium Menu Trash modal
# ------------------------------------------------------------
new_trash = r'''function MenuTrashModal({
  items,
  isSaving,
  onRestore,
  onClose,
}: {
  items: SoftzenoMenuItem[];
  isSaving: boolean;
  onRestore: (item: SoftzenoMenuItem) => void;
  onClose: () => void;
}) {
  return (
    <ModalShell onClose={onClose} maxW="max-w-[min(1180px,calc(100vw-2rem))]">
      <section className="flex h-[min(78vh,720px)] flex-col overflow-hidden rounded-3xl border border-white/[0.08] bg-[#080f20] shadow-[0_22px_80px_rgba(0,0,0,0.58)]">
        <header className="flex items-start justify-between gap-4 border-b border-white/[0.07] bg-white/[0.025] px-6 py-5">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <div className="h-px w-8 bg-rose-300/80" />
              <p className="text-[10px] font-black uppercase tracking-[0.3em] text-rose-200">
                Menu Trash
              </p>
            </div>
            <h2 className="mt-2 text-2xl font-black tracking-tight text-white">
              Restore Deleted Items
            </h2>
            <p className="mt-1 text-sm font-semibold text-white/42">
              Deleted menu items stay hidden from POS until restored.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <div className="hidden rounded-2xl border border-white/[0.08] bg-white/[0.035] px-4 py-2 text-right sm:block">
              <p className="text-[10px] font-black uppercase tracking-[0.2em] text-white/35">
                Deleted
              </p>
              <p className="text-lg font-black text-white">
                {items.length}
              </p>
            </div>
            <button
              type="button"
              onClick={onClose}
              disabled={isSaving}
              className="grid h-10 w-10 shrink-0 place-items-center rounded-2xl border border-white/[0.08] bg-white/[0.035] text-white/45 transition-colors hover:bg-white/[0.07] hover:text-white disabled:cursor-not-allowed disabled:opacity-60"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </header>
        <div className="grid min-h-0 flex-1 grid-cols-1 lg:grid-cols-[230px_1fr]">
          <aside className="hidden border-r border-white/[0.06] bg-white/[0.018] p-4 lg:block">
            <div className="rounded-2xl border border-white/[0.08] bg-white/[0.035] p-4">
              <div className="grid h-10 w-10 place-items-center rounded-xl border border-rose-400/20 bg-rose-500/10 text-rose-300">
                <Trash2 className="h-4 w-4" />
              </div>
              <p className="mt-4 text-[10px] font-black uppercase tracking-[0.22em] text-white/35">
                Recovery Layer
              </p>
              <p className="mt-2 text-sm font-bold leading-6 text-white/70">
                No permanent menu deletion.
              </p>
              <p className="mt-2 text-xs font-semibold leading-5 text-white/38">
                Restore items safely and review POS visibility before selling again.
              </p>
            </div>
            <div className="mt-3 rounded-2xl border border-emerald-400/15 bg-emerald-500/8 p-4">
              <p className="text-[10px] font-black uppercase tracking-[0.22em] text-emerald-200/70">
                Safe Restore
              </p>
              <p className="mt-2 text-xs font-semibold leading-5 text-emerald-100/55">
                Restored items return to active catalog records.
              </p>
            </div>
          </aside>
          <main className="min-h-0 overflow-y-auto p-4">
            {items.length === 0 ? (
              <div className="flex h-full min-h-[360px] items-center justify-center rounded-2xl border border-dashed border-white/[0.09] bg-white/[0.02] p-8 text-center">
                <div>
                  <div className="mx-auto grid h-14 w-14 place-items-center rounded-2xl border border-white/[0.08] bg-white/[0.03] text-white/24">
                    <Trash2 className="h-6 w-6" />
                  </div>
                  <h3 className="mt-4 text-lg font-black text-white/75">
                    Trash is empty
                  </h3>
                  <p className="mt-2 max-w-sm text-sm font-semibold leading-6 text-white/35">
                    Deleted menu items will appear here for quick restore.
                  </p>
                </div>
              </div>
            ) : (
              <div className="space-y-2.5">
                {items.map((item) => (
                  <article
                    key={item.id}
                    className="group rounded-2xl border border-white/[0.07] bg-white/[0.025] p-3.5 transition-colors hover:border-white/[0.13] hover:bg-white/[0.04]"
                  >
                    <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                      <div className="flex min-w-0 items-center gap-3">
                        <ItemThumb item={item} />
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-2">
                            <p className="truncate text-base font-black text-white">
                              {cleanDisplayText(item.name)}
                            </p>
                            <span className="rounded-full border border-rose-400/20 bg-rose-500/10 px-2 py-0.5 text-[10px] font-black uppercase tracking-[0.14em] text-rose-300">
                              Trashed
                            </span>
                          </div>
                          <p className="mt-1 truncate text-xs font-semibold text-white/45">
                            {cleanDisplayText(item.sectionName)} • {cleanDisplayText(item.categoryName)} • {cleanDisplayText(item.typeName)}
                          </p>
                          <div className="mt-2 flex flex-wrap items-center gap-2">
                            <span className="rounded-full border border-white/[0.08] bg-white/[0.035] px-2.5 py-0.5 text-[11px] font-bold text-white/60">
                              {formatMoney(item.price)}
                            </span>
                            <span className="rounded-full border border-amber-400/15 bg-amber-500/10 px-2.5 py-0.5 text-[11px] font-bold text-amber-200/75">
                              Hidden from POS
                            </span>
                            <span className="rounded-full border border-rose-400/15 bg-rose-500/10 px-2.5 py-0.5 text-[11px] font-bold text-rose-200/75">
                              Unavailable
                            </span>
                          </div>
                        </div>
                      </div>
                      <button
                        type="button"
                        disabled={isSaving}
                        onClick={() => onRestore(item)}
                        className="inline-flex h-10 shrink-0 items-center justify-center gap-2 rounded-xl border border-emerald-400/18 bg-emerald-500/10 px-4 text-xs font-black text-emerald-200 transition-colors hover:bg-emerald-500/18 disabled:cursor-not-allowed disabled:opacity-60"
                      >
                        <RefreshCw className="h-3.5 w-3.5" />
                        Restore
                      </button>
                    </div>
                  </article>
                ))}
              </div>
            )}
          </main>
        </div>
      </section>
    </ModalShell>
  );
}
'''
start = text.find("function MenuTrashModal(")
end = text.find("\nfunction MenuSetupModal", start)
if start == -1 or end == -1:
    raise SystemExit("Could not find MenuTrashModal boundary.")
text = text[:start] + new_trash + text[end:]
path.write_text(text, encoding="utf-8")
print("Compact premium KPI cards and compact Trash modal applied.")
