from pathlib import Path
path = Path(r".\app\frontend\src\app\menu\page.tsx")
text = path.read_text(encoding="utf-8", errors="replace")
# =========================================================
# REPLACE KPI CARD
# =========================================================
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
      activeWrap:
        "border-sky-500/45 bg-[radial-gradient(circle_at_top_left,rgba(14,165,233,0.18),transparent_48%),linear-gradient(180deg,rgba(2,8,23,0.96),rgba(2,8,23,0.92))] shadow-[0_0_0_1px_rgba(14,165,233,0.12),0_16px_40px_rgba(14,165,233,0.08)]",
      activeIcon:
        "border-sky-400/30 bg-sky-500/12 text-sky-300 shadow-[0_0_24px_rgba(56,189,248,0.14)]",
      activeLabel: "text-sky-200",
      activeSub: "text-sky-100/78",
      idleBorder: "border-white/[0.06]",
      idleIcon: "border-white/[0.08] bg-white/[0.03] text-slate-300",
    },
    emerald: {
      activeWrap:
        "border-emerald-500/40 bg-[radial-gradient(circle_at_top_left,rgba(16,185,129,0.18),transparent_48%),linear-gradient(180deg,rgba(2,8,23,0.96),rgba(2,8,23,0.92))] shadow-[0_0_0_1px_rgba(16,185,129,0.10),0_16px_40px_rgba(16,185,129,0.08)]",
      activeIcon:
        "border-emerald-400/30 bg-emerald-500/12 text-emerald-300 shadow-[0_0_24px_rgba(16,185,129,0.14)]",
      activeLabel: "text-emerald-200",
      activeSub: "text-emerald-100/78",
      idleBorder: "border-white/[0.06]",
      idleIcon: "border-white/[0.08] bg-white/[0.03] text-slate-300",
    },
    amber: {
      activeWrap:
        "border-amber-500/38 bg-[radial-gradient(circle_at_top_left,rgba(245,158,11,0.16),transparent_48%),linear-gradient(180deg,rgba(2,8,23,0.96),rgba(2,8,23,0.92))] shadow-[0_0_0_1px_rgba(245,158,11,0.10),0_16px_40px_rgba(245,158,11,0.08)]",
      activeIcon:
        "border-amber-400/28 bg-amber-500/10 text-amber-300 shadow-[0_0_24px_rgba(245,158,11,0.12)]",
      activeLabel: "text-amber-200",
      activeSub: "text-amber-100/76",
      idleBorder: "border-white/[0.06]",
      idleIcon: "border-white/[0.08] bg-white/[0.03] text-slate-300",
    },
    rose: {
      activeWrap:
        "border-rose-500/38 bg-[radial-gradient(circle_at_top_left,rgba(244,63,94,0.16),transparent_48%),linear-gradient(180deg,rgba(2,8,23,0.96),rgba(2,8,23,0.92))] shadow-[0_0_0_1px_rgba(244,63,94,0.10),0_16px_40px_rgba(244,63,94,0.08)]",
      activeIcon:
        "border-rose-400/28 bg-rose-500/10 text-rose-300 shadow-[0_0_24px_rgba(244,63,94,0.12)]",
      activeLabel: "text-rose-200",
      activeSub: "text-rose-100/76",
      idleBorder: "border-white/[0.06]",
      idleIcon: "border-white/[0.08] bg-white/[0.03] text-slate-300",
    },
    stone: {
      activeWrap:
        "border-slate-400/24 bg-[radial-gradient(circle_at_top_left,rgba(148,163,184,0.10),transparent_48%),linear-gradient(180deg,rgba(2,8,23,0.96),rgba(2,8,23,0.92))] shadow-[0_0_0_1px_rgba(148,163,184,0.06),0_16px_40px_rgba(15,23,42,0.16)]",
      activeIcon:
        "border-white/[0.12] bg-white/[0.05] text-slate-200 shadow-[0_0_20px_rgba(148,163,184,0.06)]",
      activeLabel: "text-slate-100",
      activeSub: "text-slate-300/70",
      idleBorder: "border-white/[0.06]",
      idleIcon: "border-white/[0.08] bg-white/[0.03] text-slate-300",
    },
  } as const;
  const t = theme[color];
  return (
    <button
      type="button"
      onClick={onClick}
      className={[
        "group relative min-h-[106px] overflow-hidden rounded-[24px] border px-5 py-4 text-left transition-all duration-200",
        "hover:-translate-y-[1px]",
        active
          ? t.activeWrap
          : `${t.idleBorder} bg-[linear-gradient(180deg,rgba(255,255,255,0.025),rgba(255,255,255,0.015))] hover:border-white/[0.10] hover:bg-white/[0.04]`,
      ].join(" ")}
    >
      <div className="relative z-10 flex h-full flex-col justify-between">
        <div className="flex items-start justify-between gap-3">
          <div
            className={[
              "grid h-11 w-11 shrink-0 place-items-center rounded-2xl border",
              active ? t.activeIcon : t.idleIcon,
            ].join(" ")}
          >
            {icon}
          </div>
          <p className="text-[30px] font-black leading-none tracking-tight text-white">
            {value}
          </p>
        </div>
        <div className="mt-4">
          <p
            className={[
              "text-[10px] font-black uppercase tracking-[0.28em]",
              active ? t.activeLabel : "text-white/56",
            ].join(" ")}
          >
            {label}
          </p>
          <p
            className={[
              "mt-1 text-sm font-semibold",
              active ? t.activeSub : "text-white/38",
            ].join(" ")}
          >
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
# =========================================================
# REPLACE MENU TRASH MODAL
# =========================================================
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
  const [query, setQuery] = useState("");
  const [sortBy, setSortBy] = useState<"name-asc" | "name-desc" | "price-high" | "price-low">("name-asc");
  const q = query.trim().toLowerCase();
  const visibleItems = [...items]
    .filter((item) => {
      if (!q) return true;
      const anyItem = item as any;
      const haystack = [
        anyItem?.name ?? "",
        anyItem?.sectionName ?? anyItem?.departmentName ?? "",
        anyItem?.categoryName ?? "",
        anyItem?.typeName ?? "",
      ]
        .join(" ")
        .toLowerCase();
      return haystack.includes(q);
    })
    .sort((a, b) => {
      const aa = a as any;
      const bb = b as any;
      switch (sortBy) {
        case "name-desc":
          return String(bb?.name ?? "").localeCompare(String(aa?.name ?? ""));
        case "price-high":
          return Number(bb?.price ?? 0) - Number(aa?.price ?? 0);
        case "price-low":
          return Number(aa?.price ?? 0) - Number(bb?.price ?? 0);
        case "name-asc":
        default:
          return String(aa?.name ?? "").localeCompare(String(bb?.name ?? ""));
      }
    });
  return (
    <ModalShell onClose={onClose} maxW="max-w-[min(1380px,calc(100vw-1.5rem))]">
      <section className="flex h-[min(88vh,920px)] flex-col overflow-hidden rounded-[30px] border border-white/[0.08] bg-[#071126] shadow-[0_26px_100px_rgba(0,0,0,0.58)]">
        <header className="flex items-start justify-between gap-4 border-b border-white/[0.06] bg-[linear-gradient(180deg,rgba(255,255,255,0.03),rgba(255,255,255,0.01))] px-6 py-5">
          <div className="min-w-0">
            <div className="flex items-center gap-3">
              <div className="h-px w-10 bg-rose-300/80" />
              <p className="text-[10px] font-black uppercase tracking-[0.28em] text-rose-200">
                Menu Trash
              </p>
            </div>
            <h2 className="mt-3 text-[40px] font-black leading-none tracking-tight text-white">
              Restore Deleted Items
            </h2>
            <p className="mt-3 text-sm font-semibold text-white/45">
              Deleted menu items stay hidden from POS until restored.
            </p>
          </div>
          <div className="flex items-center gap-3">
            <div className="rounded-2xl border border-white/[0.08] bg-white/[0.04] px-4 py-3 text-right">
              <p className="text-[10px] font-black uppercase tracking-[0.22em] text-white/35">
                Deleted
              </p>
              <p className="mt-1 text-2xl font-black leading-none text-white">
                {items.length}
              </p>
            </div>
            <button
              type="button"
              onClick={onClose}
              disabled={isSaving}
              className="grid h-12 w-12 shrink-0 place-items-center rounded-2xl border border-white/[0.08] bg-white/[0.035] text-white/45 transition-colors hover:bg-white/[0.07] hover:text-white disabled:cursor-not-allowed disabled:opacity-60"
            >
              <X className="h-5 w-5" />
            </button>
          </div>
        </header>
        <div className="flex min-h-0 flex-1 flex-col px-6 py-5">
          <div className="mb-4 grid gap-4 lg:grid-cols-[1fr_220px]">
            <div className="flex h-12 items-center gap-3 rounded-2xl border border-white/[0.08] bg-white/[0.03] px-4">
              <Search className="h-4 w-4 text-white/32" />
              <input
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search deleted items, department, category, type..."
                className="w-full bg-transparent text-sm font-semibold text-white placeholder:text-white/26 focus:outline-none"
              />
            </div>
            <div className="flex items-center gap-3 rounded-2xl border border-white/[0.08] bg-white/[0.03] px-4">
              <p className="shrink-0 text-[10px] font-black uppercase tracking-[0.2em] text-white/38">
                Sort
              </p>
              <select
                value={sortBy}
                onChange={(e) => setSortBy(e.target.value as "name-asc" | "name-desc" | "price-high" | "price-low")}
                className="h-11 w-full bg-transparent text-sm font-semibold text-white outline-none"
              >
                <option value="name-asc" className="bg-slate-950">Name A-Z</option>
                <option value="name-desc" className="bg-slate-950">Name Z-A</option>
                <option value="price-high" className="bg-slate-950">Price High-Low</option>
                <option value="price-low" className="bg-slate-950">Price Low-High</option>
              </select>
            </div>
          </div>
          <div className="mb-4 flex items-center justify-between gap-3">
            <p className="text-sm font-semibold text-white/42">
              Showing {visibleItems.length} of {items.length} deleted items
            </p>
            <div className="hidden items-center gap-2 md:flex">
              <span className="rounded-full border border-emerald-400/16 bg-emerald-500/10 px-3 py-1 text-xs font-bold text-emerald-200/80">
                Soft delete only
              </span>
              <span className="rounded-full border border-white/[0.08] bg-white/[0.03] px-3 py-1 text-xs font-bold text-white/55">
                Recovery safe
              </span>
            </div>
          </div>
          <div className="min-h-0 flex-1 overflow-hidden rounded-[26px] border border-white/[0.06] bg-white/[0.015]">
            {visibleItems.length === 0 ? (
              <div className="flex h-full min-h-[420px] items-center justify-center p-8 text-center">
                <div>
                  <div className="mx-auto grid h-16 w-16 place-items-center rounded-2xl border border-white/[0.08] bg-white/[0.03] text-white/24">
                    <Trash2 className="h-7 w-7" />
                  </div>
                  <h3 className="mt-4 text-xl font-black text-white/78">
                    No deleted items found
                  </h3>
                  <p className="mt-2 max-w-md text-sm font-semibold leading-6 text-white/36">
                    Try another search or sort option. Deleted menu records will stay here until restored.
                  </p>
                </div>
              </div>
            ) : (
              <div className="h-full overflow-y-auto p-4">
                <div className="space-y-3">
                  {visibleItems.map((item) => {
                    const anyItem = item as any;
                    const sectionName = cleanDisplayText(anyItem?.sectionName ?? anyItem?.departmentName ?? "Unassigned");
                    const categoryName = cleanDisplayText(anyItem?.categoryName ?? "Unassigned");
                    const typeName = cleanDisplayText(anyItem?.typeName ?? "Unassigned");
                    return (
                      <article
                        key={item.id}
                        className="rounded-[24px] border border-white/[0.07] bg-[linear-gradient(180deg,rgba(255,255,255,0.035),rgba(255,255,255,0.02))] px-4 py-3 transition-colors hover:border-white/[0.12] hover:bg-white/[0.04]"
                      >
                        <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
                          <div className="flex min-w-0 items-center gap-4">
                            <ItemThumb item={item} />
                            <div className="min-w-0">
                              <div className="flex flex-wrap items-center gap-2">
                                <p className="truncate text-[20px] font-black text-white">
                                  {cleanDisplayText(item.name)}
                                </p>
                                <span className="rounded-full border border-rose-400/20 bg-rose-500/10 px-2.5 py-1 text-[10px] font-black uppercase tracking-[0.16em] text-rose-300">
                                  Trashed
                                </span>
                              </div>
                              <p className="mt-1 truncate text-sm font-semibold text-white/45">
                                {sectionName} • {categoryName} • {typeName}
                              </p>
                              <div className="mt-3 flex flex-wrap items-center gap-2">
                                <span className="rounded-full border border-white/[0.08] bg-white/[0.035] px-3 py-1 text-xs font-bold text-white/64">
                                  {formatMoney(item.price)}
                                </span>
                                <span className="rounded-full border border-amber-400/15 bg-amber-500/10 px-3 py-1 text-xs font-bold text-amber-200/80">
                                  Hidden from POS
                                </span>
                                <span className="rounded-full border border-rose-400/15 bg-rose-500/10 px-3 py-1 text-xs font-bold text-rose-200/80">
                                  Unavailable
                                </span>
                              </div>
                            </div>
                          </div>
                          <button
                            type="button"
                            disabled={isSaving}
                            onClick={() => onRestore(item)}
                            className="inline-flex h-12 shrink-0 items-center justify-center gap-2 rounded-2xl border border-emerald-400/18 bg-emerald-500/10 px-5 text-sm font-black text-emerald-200 transition-colors hover:bg-emerald-500/18 disabled:cursor-not-allowed disabled:opacity-60"
                          >
                            <RefreshCw className="h-4 w-4" />
                            Restore
                          </button>
                        </div>
                      </article>
                    );
                  })}
                </div>
              </div>
            )}
          </div>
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
print("Menu KPI neon-active styling and smart trash modal applied.")
