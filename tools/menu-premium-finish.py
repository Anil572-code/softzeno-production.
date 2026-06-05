from pathlib import Path
path = Path(r".\app\frontend\src\app\menu\page.tsx")
text = path.read_text(encoding="utf-8", errors="replace")
# ------------------------------------------------------------
# Replace KpiCard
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
      border: "border-sky-500/35",
      glow: "from-sky-500/16 via-sky-500/8 to-transparent",
      iconWrap: "border-sky-400/25 bg-sky-500/10 text-sky-200",
      label: "text-sky-200/95",
      accent: "bg-sky-400/70",
    },
    emerald: {
      border: "border-emerald-500/28",
      glow: "from-emerald-500/14 via-emerald-500/7 to-transparent",
      iconWrap: "border-emerald-400/20 bg-emerald-500/8 text-emerald-200",
      label: "text-emerald-200/95",
      accent: "bg-emerald-400/70",
    },
    amber: {
      border: "border-amber-500/28",
      glow: "from-amber-500/14 via-amber-500/7 to-transparent",
      iconWrap: "border-amber-400/20 bg-amber-500/8 text-amber-200",
      label: "text-amber-200/95",
      accent: "bg-amber-300/70",
    },
    rose: {
      border: "border-rose-500/28",
      glow: "from-rose-500/14 via-rose-500/7 to-transparent",
      iconWrap: "border-rose-400/20 bg-rose-500/8 text-rose-200",
      label: "text-rose-200/95",
      accent: "bg-rose-400/70",
    },
    stone: {
      border: "border-slate-500/28",
      glow: "from-slate-400/10 via-slate-400/5 to-transparent",
      iconWrap: "border-white/[0.10] bg-white/[0.04] text-slate-200",
      label: "text-slate-200/95",
      accent: "bg-slate-300/65",
    },
  } as const;
  const t = theme[color];
  return (
    <button
      type="button"
      onClick={onClick}
      className={[
        "group relative min-h-[116px] overflow-hidden rounded-[26px] border p-5 text-left transition-all duration-200",
        "shadow-[0_0_0_1px_rgba(255,255,255,0.02)]",
        "hover:-translate-y-0.5",
        "bg-[#050b18] dark:bg-[#050b18]",
        active
          ? `${t.border} ring-1 ring-white/[0.05]`
          : "border-white/[0.08] hover:border-white/[0.14]",
      ].join(" ")}
    >
      <div
        className={[
          "pointer-events-none absolute inset-0 bg-gradient-to-br opacity-100",
          active ? t.glow : "from-white/[0.02] via-white/[0.01] to-transparent",
        ].join(" ")}
      />
      <div className="relative z-10 flex h-full flex-col">
        <div className="flex items-start justify-between">
          <div
            className={[
              "grid h-[54px] w-[54px] place-items-center rounded-3xl border transition-transform duration-200 group-hover:scale-[1.02]",
              t.iconWrap,
            ].join(" ")}
          >
            {icon}
          </div>
          <div className="text-right">
            <p className="text-[44px] font-black leading-none tracking-tight text-white">
              {value}
            </p>
          </div>
        </div>
        <div className="mt-6">
          <div className="mb-3 h-[2px] w-9 rounded-full bg-white/[0.08]">
            <div className={["h-[2px] w-6 rounded-full", t.accent].join(" ")} />
          </div>
          <p className={["text-[11px] font-black uppercase tracking-[0.28em]", t.label].join(" ")}>
            {label}
          </p>
          <p className="mt-2 text-sm font-semibold text-white/55">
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
    raise SystemExit("Could not find KpiCard function boundary.")
text = text[:start] + new_kpi + text[end:]
# ------------------------------------------------------------
# Replace MenuTrashModal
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
    <ModalShell onClose={onClose} maxW="max-w-[min(1560px,calc(100vw-2rem))]">
      <section className="flex h-[min(88vh,920px)] flex-col overflow-hidden rounded-[30px] border border-white/[0.08] bg-[#071024] shadow-[0_20px_80px_rgba(0,0,0,0.55)]">
        <header className="border-b border-white/[0.06] bg-[linear-gradient(135deg,rgba(20,30,60,0.92),rgba(10,18,36,0.96))] px-7 py-6">
          <div className="flex items-start justify-between gap-4">
            <div className="min-w-0">
              <div className="flex items-center gap-3">
                <div className="h-px w-10 bg-rose-300/80" />
                <p className="text-[11px] font-black uppercase tracking-[0.32em] text-rose-200">
                  Menu Trash
                </p>
              </div>
              <h2 className="mt-3 text-[42px] font-black tracking-tight text-white">
                Restore Deleted Items
              </h2>
              <p className="mt-2 text-base font-medium text-white/55">
                Deleted items stay unavailable and hidden from POS until restored.
              </p>
            </div>
            <button
              type="button"
              onClick={onClose}
              disabled={isSaving}
              className="grid h-12 w-12 shrink-0 place-items-center rounded-2xl border border-white/[0.08] bg-white/[0.03] text-white/45 transition-colors hover:bg-white/[0.07] hover:text-white disabled:cursor-not-allowed disabled:opacity-60"
            >
              <X className="h-5 w-5" />
            </button>
          </div>
        </header>
        <div className="border-b border-white/[0.05] bg-white/[0.02] px-7 py-5">
          <div className="grid gap-4 md:grid-cols-3">
            <div className="rounded-[26px] border border-white/[0.08] bg-[linear-gradient(135deg,rgba(255,255,255,0.05),rgba(255,255,255,0.02))] p-5">
              <div className="flex items-start justify-between">
                <div className="grid h-12 w-12 place-items-center rounded-2xl border border-rose-400/20 bg-rose-500/10 text-rose-300">
                  <Trash2 className="h-5 w-5" />
                </div>
                <p className="text-4xl font-black leading-none text-white">
                  {items.length}
                </p>
              </div>
              <p className="mt-5 text-[11px] font-black uppercase tracking-[0.26em] text-white/45">
                Deleted Records
              </p>
              <p className="mt-2 text-sm font-semibold leading-6 text-white/55">
                Soft-deleted menu items waiting for restore.
              </p>
            </div>
            <div className="rounded-[26px] border border-white/[0.08] bg-[linear-gradient(135deg,rgba(16,185,129,0.12),rgba(16,185,129,0.04))] p-5">
              <p className="text-[11px] font-black uppercase tracking-[0.26em] text-emerald-200/90">
                Restore Policy
              </p>
              <p className="mt-3 text-base font-bold text-white">
                Restore returns the item to catalog.
              </p>
              <p className="mt-2 text-sm font-semibold leading-6 text-white/55">
                After restoring, review POS visibility and recipe mapping before selling.
              </p>
            </div>
            <div className="rounded-[26px] border border-white/[0.08] bg-[linear-gradient(135deg,rgba(59,130,246,0.12),rgba(59,130,246,0.04))] p-5">
              <p className="text-[11px] font-black uppercase tracking-[0.26em] text-sky-200/90">
                Safety
              </p>
              <p className="mt-3 text-base font-bold text-white">
                No permanent delete from menu.
              </p>
              <p className="mt-2 text-sm font-semibold leading-6 text-white/55">
                Trash acts as a recovery layer so menu records can be restored safely.
              </p>
            </div>
          </div>
        </div>
        <main className="min-h-0 flex-1 overflow-y-auto px-7 py-6">
          {items.length === 0 ? (
            <div className="flex min-h-full items-center justify-center rounded-[28px] border border-dashed border-white/[0.10] bg-white/[0.025] px-8 py-12 text-center">
              <div>
                <div className="mx-auto grid h-20 w-20 place-items-center rounded-[28px] border border-white/[0.08] bg-white/[0.03] text-white/25">
                  <Trash2 className="h-8 w-8" />
                </div>
                <h3 className="mt-6 text-2xl font-black text-white/85">
                  Trash is empty
                </h3>
                <p className="mt-3 max-w-md text-sm font-semibold leading-6 text-white/40">
                  Deleted menu items will appear here. Once available, you can restore them back to the live menu catalog.
                </p>
              </div>
            </div>
          ) : (
            <div className="grid gap-4">
              {items.map((item) => (
                <article
                  key={item.id}
                  className="rounded-[28px] border border-white/[0.08] bg-[linear-gradient(135deg,rgba(255,255,255,0.035),rgba(255,255,255,0.015))] p-5 transition-colors hover:border-white/[0.14] hover:bg-[linear-gradient(135deg,rgba(255,255,255,0.05),rgba(255,255,255,0.02))]"
                >
                  <div className="flex flex-col gap-4 xl:flex-row xl:items-center xl:justify-between">
                    <div className="flex min-w-0 items-center gap-4">
                      <div className="shrink-0">
                        <ItemThumb item={item} />
                      </div>
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <p className="truncate text-xl font-black text-white">
                            {cleanDisplayText(item.name)}
                          </p>
                          <span className="rounded-full border border-rose-400/20 bg-rose-500/10 px-3 py-1 text-[11px] font-black uppercase tracking-[0.16em] text-rose-300">
                            Trashed
                          </span>
                        </div>
                        <p className="mt-2 text-sm font-bold text-white/70">
                          {cleanDisplayText(item.sectionName)} • {cleanDisplayText(item.categoryName)} • {cleanDisplayText(item.typeName)}
                        </p>
                        <div className="mt-3 flex flex-wrap items-center gap-3">
                          <span className="rounded-full border border-white/[0.08] bg-white/[0.04] px-3 py-1 text-xs font-bold text-white/70">
                            {formatMoney(item.price)}
                          </span>
                          <span className="rounded-full border border-amber-400/15 bg-amber-500/10 px-3 py-1 text-xs font-bold text-amber-200/90">
                            Hidden from POS
                          </span>
                          <span className="rounded-full border border-rose-400/15 bg-rose-500/10 px-3 py-1 text-xs font-bold text-rose-200/90">
                            Unavailable
                          </span>
                        </div>
                      </div>
                    </div>
                    <div className="flex shrink-0 items-center gap-3">
                      <button
                        type="button"
                        disabled={isSaving}
                        onClick={() => onRestore(item)}
                        className="inline-flex h-12 items-center justify-center gap-2 rounded-2xl border border-emerald-400/20 bg-emerald-500/12 px-5 text-sm font-black text-emerald-200 transition-colors hover:bg-emerald-500/20 disabled:cursor-not-allowed disabled:opacity-60"
                      >
                        <RefreshCw className="h-4 w-4" />
                        Restore
                      </button>
                    </div>
                  </div>
                </article>
              ))}
            </div>
          )}
        </main>
      </section>
    </ModalShell>
  );
}
'''
start = text.find("function MenuTrashModal(")
end = text.find("\nfunction MenuSetupModal", start)
if start == -1 or end == -1:
    raise SystemExit("Could not find MenuTrashModal function boundary.")
text = text[:start] + new_trash + text[end:]
path.write_text(text, encoding="utf-8")
print("Menu KPI cards and Trash modal premium finish applied.")
