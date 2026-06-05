from pathlib import Path
import re
path = Path(r".\app\frontend\src\app\menu\page.tsx")
text = path.read_text(encoding="utf-8", errors="replace")
# ------------------------------------------------------------
# 1. Fix money decimals like Rs. 256.667
# ------------------------------------------------------------
text = re.sub(
    r'''function formatMoney\(value: number\) \{[\s\S]*?\n\}''',
    '''function formatMoney(value: number) {
  const rounded = Math.round(Number(value) || 0);
  return `Rs. ${rounded.toLocaleString("en-IN")}`;
}''',
    text,
    count=1,
)
# ------------------------------------------------------------
# 2. Replace KpiCard with cleaner dark/light premium version
# ------------------------------------------------------------
new_kpi_card = '''function KpiCard({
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
      active: "border-sky-400/35 bg-sky-500/[0.12] text-sky-200 shadow-sky-500/10",
      idle: "border-white/[0.08] bg-white/[0.035] text-sky-300 hover:border-sky-400/20 hover:bg-sky-500/[0.07]",
      icon: "border-sky-400/20 bg-sky-500/[0.12] text-sky-300",
      glow: "bg-sky-400/20",
    },
    emerald: {
      active: "border-emerald-400/35 bg-emerald-500/[0.12] text-emerald-200 shadow-emerald-500/10",
      idle: "border-white/[0.08] bg-white/[0.035] text-emerald-300 hover:border-emerald-400/20 hover:bg-emerald-500/[0.07]",
      icon: "border-emerald-400/20 bg-emerald-500/[0.12] text-emerald-300",
      glow: "bg-emerald-400/20",
    },
    amber: {
      active: "border-amber-400/35 bg-amber-500/[0.12] text-amber-200 shadow-amber-500/10",
      idle: "border-white/[0.08] bg-white/[0.035] text-amber-300 hover:border-amber-400/20 hover:bg-amber-500/[0.07]",
      icon: "border-amber-400/20 bg-amber-500/[0.12] text-amber-300",
      glow: "bg-amber-400/20",
    },
    rose: {
      active: "border-rose-400/35 bg-rose-500/[0.12] text-rose-200 shadow-rose-500/10",
      idle: "border-white/[0.08] bg-white/[0.035] text-rose-300 hover:border-rose-400/20 hover:bg-rose-500/[0.07]",
      icon: "border-rose-400/20 bg-rose-500/[0.12] text-rose-300",
      glow: "bg-rose-400/20",
    },
    stone: {
      active: "border-slate-300/25 bg-slate-400/[0.10] text-slate-100 shadow-slate-900/20",
      idle: "border-white/[0.08] bg-white/[0.035] text-slate-300 hover:border-white/[0.14] hover:bg-white/[0.055]",
      icon: "border-white/[0.10] bg-white/[0.06] text-slate-300",
      glow: "bg-white/15",
    },
  };
  const cfg = colors[color];
  return (
    <button
      type="button"
      onClick={onClick}
      className={[
        "group relative min-h-[92px] overflow-hidden rounded-2xl border p-4 text-left transition-all duration-200",
        "shadow-sm hover:-translate-y-0.5 hover:shadow-xl active:scale-[0.985]",
        "bg-white/75 text-slate-900 shadow-slate-200/30",
        "dark:shadow-black/10",
        active
          ? `${cfg.active} ring-1 ring-white/[0.05]`
          : `${cfg.idle} border-slate-200/80 hover:border-slate-300 dark:border-white/[0.08] dark:bg-white/[0.035]`,
      ].join(" ")}
    >
      <div className="relative z-10 flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="truncate text-[10px] font-black uppercase tracking-[0.26em] text-slate-500 dark:text-white/45">
            {label}
          </p>
          <p className="mt-3 text-2xl font-black tracking-tight text-slate-950 dark:text-white">
            {value}
          </p>
          <p className="mt-1 text-xs font-semibold text-slate-500 dark:text-white/45">
            {sub}
          </p>
        </div>
        <div
          className={[
            "grid h-10 w-10 shrink-0 place-items-center rounded-2xl border transition-transform duration-200 group-hover:scale-105",
            "bg-slate-100 text-slate-500 dark:bg-white/[0.04]",
            cfg.icon,
          ].join(" ")}
        >
          {icon}
        </div>
      </div>
      <div
        className={[
          "pointer-events-none absolute -right-8 -top-10 h-24 w-24 rounded-full blur-3xl transition-opacity",
          active ? "opacity-100" : "opacity-45 group-hover:opacity-70",
          cfg.glow,
        ].join(" ")}
      />
      <div className="pointer-events-none absolute inset-x-0 bottom-0 h-px bg-gradient-to-r from-transparent via-white/20 to-transparent opacity-0 transition-opacity group-hover:opacity-100" />
    </button>
  );
}
'''
start = text.find("function KpiCard(")
end = text.find("\nfunction FilterSelect", start)
if start == -1 or end == -1:
    raise SystemExit("Could not locate KpiCard function boundary.")
text = text[:start] + new_kpi_card + text[end:]
# ------------------------------------------------------------
# 3. Replace MenuTrashModal with full premium workspace modal
# ------------------------------------------------------------
new_trash_modal = '''function MenuTrashModal({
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
    <ModalShell onClose={onClose} maxW="max-w-[min(1420px,calc(100vw-2rem))]">
      <section className="flex h-[min(84vh,820px)] flex-col overflow-hidden rounded-3xl border border-slate-200 bg-white shadow-2xl shadow-black/20 dark:border-white/[0.08] dark:bg-[#0b1020] dark:shadow-black/60">
        <header className="flex items-start justify-between gap-4 border-b border-slate-100 bg-gradient-to-br from-white to-slate-50 px-6 py-5 dark:border-white/[0.08] dark:from-white/[0.045] dark:to-white/[0.015]">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <div className="h-px w-8 bg-rose-400" />
              <p className="text-[10px] font-black uppercase tracking-[0.3em] text-rose-500 dark:text-rose-300">
                Menu Trash
              </p>
            </div>
            <h2 className="mt-2 text-2xl font-black tracking-tight text-slate-950 dark:text-white">
              Restore Deleted Items
            </h2>
            <p className="mt-1 text-sm font-medium text-slate-500 dark:text-white/45">
              Deleted items stay unavailable and hidden from POS until restored.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={isSaving}
            className="grid h-10 w-10 shrink-0 place-items-center rounded-2xl border border-slate-200 bg-white text-slate-400 transition-colors hover:bg-slate-50 hover:text-slate-950 disabled:cursor-not-allowed disabled:opacity-60 dark:border-white/[0.08] dark:bg-white/[0.04] dark:text-white/40 dark:hover:bg-white/[0.08] dark:hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </header>
        <div className="grid min-h-0 flex-1 grid-cols-1 lg:grid-cols-[280px_1fr]">
          <aside className="hidden border-r border-slate-100 bg-slate-50/70 p-5 dark:border-white/[0.06] dark:bg-white/[0.02] lg:block">
            <div className="rounded-3xl border border-slate-200 bg-white p-4 dark:border-white/[0.08] dark:bg-white/[0.035]">
              <div className="grid h-12 w-12 place-items-center rounded-2xl border border-rose-200 bg-rose-50 text-rose-500 dark:border-rose-400/20 dark:bg-rose-500/10 dark:text-rose-300">
                <Trash2 className="h-5 w-5" />
              </div>
              <p className="mt-4 text-[10px] font-black uppercase tracking-[0.22em] text-slate-400 dark:text-white/35">
                Deleted Records
              </p>
              <p className="mt-2 text-3xl font-black text-slate-950 dark:text-white">
                {items.length}
              </p>
              <p className="mt-1 text-xs font-semibold leading-5 text-slate-500 dark:text-white/40">
                Restore items here when they need to return to the active menu catalog.
              </p>
            </div>
            <div className="mt-4 rounded-3xl border border-emerald-200 bg-emerald-50 p-4 text-xs font-semibold leading-5 text-emerald-700 dark:border-emerald-400/20 dark:bg-emerald-500/10 dark:text-emerald-200/80">
              Restored items return to the catalog. Review POS visibility before selling.
            </div>
          </aside>
          <main className="min-h-0 overflow-y-auto p-5">
            {items.length === 0 ? (
              <div className="flex h-full min-h-[420px] items-center justify-center rounded-3xl border border-dashed border-slate-200 bg-slate-50/80 p-8 text-center dark:border-white/[0.08] dark:bg-white/[0.025]">
                <div>
                  <div className="mx-auto grid h-16 w-16 place-items-center rounded-3xl border border-slate-200 bg-white text-slate-300 dark:border-white/[0.08] dark:bg-white/[0.035] dark:text-white/25">
                    <Trash2 className="h-7 w-7" />
                  </div>
                  <h3 className="mt-5 text-lg font-black text-slate-700 dark:text-white/70">
                    Trash is empty
                  </h3>
                  <p className="mt-2 max-w-sm text-sm font-medium leading-6 text-slate-400 dark:text-white/35">
                    Deleted menu items will appear here with restore controls.
                  </p>
                </div>
              </div>
            ) : (
              <div className="grid gap-3">
                {items.map((item) => (
                  <article
                    key={item.id}
                    className="group grid gap-4 rounded-3xl border border-slate-200 bg-white p-4 shadow-sm shadow-slate-200/30 transition-colors hover:border-slate-300 hover:bg-slate-50/70 dark:border-white/[0.07] dark:bg-white/[0.03] dark:shadow-none dark:hover:border-white/[0.12] dark:hover:bg-white/[0.045] sm:grid-cols-[1fr_auto] sm:items-center"
                  >
                    <div className="flex min-w-0 items-center gap-4">
                      <ItemThumb item={item} />
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <p className="truncate text-sm font-black text-slate-950 dark:text-white">
                            {cleanDisplayText(item.name)}
                          </p>
                          <span className="rounded-full border border-rose-200 bg-rose-50 px-2 py-0.5 text-[10px] font-black uppercase tracking-[0.14em] text-rose-500 dark:border-rose-400/20 dark:bg-rose-500/10 dark:text-rose-300">
                            Trashed
                          </span>
                        </div>
                        <p className="mt-1 truncate text-xs font-semibold text-slate-500 dark:text-white/45">
                          {cleanDisplayText(item.sectionName)} • {cleanDisplayText(item.categoryName)} • {cleanDisplayText(item.typeName)}
                        </p>
                        <p className="mt-1 text-xs font-bold text-slate-400 dark:text-white/30">
                          {formatMoney(item.price)} • Hidden from POS and unavailable
                        </p>
                      </div>
                    </div>
                    <button
                      type="button"
                      disabled={isSaving}
                      onClick={() => onRestore(item)}
                      className="inline-flex h-11 items-center justify-center gap-2 rounded-2xl border border-emerald-400/25 bg-emerald-500/10 px-4 text-sm font-black text-emerald-600 transition-colors hover:bg-emerald-500 hover:text-white disabled:cursor-not-allowed disabled:opacity-60 dark:text-emerald-300 dark:hover:bg-emerald-500/20 dark:hover:text-emerald-200"
                    >
                      <RefreshCw className="h-4 w-4" />
                      Restore
                    </button>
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
    raise SystemExit("Could not locate MenuTrashModal function boundary.")
text = text[:start] + new_trash_modal + text[end:]
# ------------------------------------------------------------
# 4. Optional: make KPI row spacing slightly cleaner
# ------------------------------------------------------------
text = text.replace(
    '<section className="grid grid-cols-2 gap-2.5 xl:grid-cols-5">',
    '<section className="grid grid-cols-2 gap-2.5 xl:grid-cols-5">',
    1,
)
# ------------------------------------------------------------
# 5. Safety checks
# ------------------------------------------------------------
required = [
    "function KpiCard",
    "function MenuTrashModal",
    "h-[min(84vh,820px)]",
    "Deleted Records",
    "Trash is empty",
    "const rounded = Math.round",
]
missing = [item for item in required if item not in text]
if missing:
    raise SystemExit("Patch incomplete. Missing: " + ", ".join(missing))
path.write_text(text, encoding="utf-8")
print("Premium KPI cards and full Trash portal applied.")
