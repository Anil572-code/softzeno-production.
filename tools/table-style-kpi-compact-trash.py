from pathlib import Path
path = Path(r".\app\frontend\src\app\menu\page.tsx")
text = path.read_text(encoding="utf-8", errors="replace")
# ------------------------------------------------------------
# 1. Replace Menu KPI cards with table-page style active/inactive logic.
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
      inactiveCard:
        "border-white/[0.08] bg-[#0b0f19] hover:border-sky-400/35 hover:bg-sky-500/[0.055]",
      activeCard:
        "border-sky-400/55 bg-[linear-gradient(135deg,rgba(14,165,233,0.20),rgba(14,165,233,0.06))] shadow-[0_0_0_1px_rgba(14,165,233,0.08),0_18px_55px_rgba(14,165,233,0.10)]",
      iconInactive:
        "border-sky-400/20 bg-sky-500/10 text-sky-300",
      iconActive:
        "border-sky-300/45 bg-sky-400/18 text-sky-100",
      labelInactive: "text-sky-300/58",
      labelActive: "text-sky-100",
      valueInactive: "text-white",
      valueActive: "text-white",
      subInactive: "text-white/42",
      subActive: "text-sky-100/72",
    },
    emerald: {
      inactiveCard:
        "border-white/[0.08] bg-[#0b0f19] hover:border-emerald-400/35 hover:bg-emerald-500/[0.055]",
      activeCard:
        "border-emerald-400/55 bg-[linear-gradient(135deg,rgba(16,185,129,0.20),rgba(16,185,129,0.06))] shadow-[0_0_0_1px_rgba(16,185,129,0.08),0_18px_55px_rgba(16,185,129,0.10)]",
      iconInactive:
        "border-emerald-400/20 bg-emerald-500/10 text-emerald-300",
      iconActive:
        "border-emerald-300/45 bg-emerald-400/18 text-emerald-100",
      labelInactive: "text-emerald-300/58",
      labelActive: "text-emerald-100",
      valueInactive: "text-white",
      valueActive: "text-white",
      subInactive: "text-white/42",
      subActive: "text-emerald-100/72",
    },
    amber: {
      inactiveCard:
        "border-white/[0.08] bg-[#0b0f19] hover:border-amber-400/35 hover:bg-amber-500/[0.055]",
      activeCard:
        "border-amber-400/55 bg-[linear-gradient(135deg,rgba(245,158,11,0.20),rgba(245,158,11,0.06))] shadow-[0_0_0_1px_rgba(245,158,11,0.08),0_18px_55px_rgba(245,158,11,0.10)]",
      iconInactive:
        "border-amber-400/20 bg-amber-500/10 text-amber-300",
      iconActive:
        "border-amber-300/45 bg-amber-400/18 text-amber-100",
      labelInactive: "text-amber-300/58",
      labelActive: "text-amber-100",
      valueInactive: "text-white",
      valueActive: "text-white",
      subInactive: "text-white/42",
      subActive: "text-amber-100/72",
    },
    rose: {
      inactiveCard:
        "border-white/[0.08] bg-[#0b0f19] hover:border-rose-400/35 hover:bg-rose-500/[0.055]",
      activeCard:
        "border-rose-400/55 bg-[linear-gradient(135deg,rgba(244,63,94,0.20),rgba(244,63,94,0.06))] shadow-[0_0_0_1px_rgba(244,63,94,0.08),0_18px_55px_rgba(244,63,94,0.10)]",
      iconInactive:
        "border-rose-400/20 bg-rose-500/10 text-rose-300",
      iconActive:
        "border-rose-300/45 bg-rose-400/18 text-rose-100",
      labelInactive: "text-rose-300/58",
      labelActive: "text-rose-100",
      valueInactive: "text-white",
      valueActive: "text-white",
      subInactive: "text-white/42",
      subActive: "text-rose-100/72",
    },
    stone: {
      inactiveCard:
        "border-white/[0.08] bg-[#0b0f19] hover:border-slate-400/25 hover:bg-white/[0.045]",
      activeCard:
        "border-slate-300/30 bg-[linear-gradient(135deg,rgba(148,163,184,0.13),rgba(148,163,184,0.045))] shadow-[0_0_0_1px_rgba(148,163,184,0.05),0_18px_55px_rgba(15,23,42,0.18)]",
      iconInactive:
        "border-white/[0.10] bg-white/[0.045] text-slate-300",
      iconActive:
        "border-white/[0.16] bg-white/[0.08] text-slate-100",
      labelInactive: "text-slate-300/58",
      labelActive: "text-slate-100",
      valueInactive: "text-white",
      valueActive: "text-white",
      subInactive: "text-white/42",
      subActive: "text-slate-200/70",
    },
  } as const;
  const tone = toneMap[color];
  return (
    <button
      type="button"
      onClick={onClick}
      className={[
        "group relative min-h-[98px] overflow-hidden rounded-2xl border p-4 text-left transition-all duration-200",
        "hover:-translate-y-0.5 active:translate-y-0 active:scale-[0.99]",
        active ? tone.activeCard : tone.inactiveCard,
      ].join(" ")}
    >
      <div className="relative flex h-full flex-col justify-between">
        <div className="flex items-start justify-between gap-3">
          <div
            className={[
              "grid h-10 w-10 shrink-0 place-items-center rounded-2xl border transition-transform duration-200 group-hover:scale-[1.03]",
              active ? tone.iconActive : tone.iconInactive,
            ].join(" ")}
          >
            {icon}
          </div>
          <p
            className={[
              "text-[28px] font-black leading-none tracking-tight",
              active ? tone.valueActive : tone.valueInactive,
            ].join(" ")}
          >
            {value}
          </p>
        </div>
        <div className="mt-3">
          <p
            className={[
              "truncate text-[10px] font-black uppercase tracking-[0.25em]",
              active ? tone.labelActive : tone.labelInactive,
            ].join(" ")}
          >
            {label}
          </p>
          <p
            className={[
              "mt-1 truncate text-xs font-semibold",
              active ? tone.subActive : tone.subInactive,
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
# ------------------------------------------------------------
# 2. Replace Trash modal with compact management portal + SearchableDropdown sort.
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
  type TrashSortKey = "name-asc" | "name-desc" | "price-high" | "price-low";
  const [query, setQuery] = useState("");
  const [sortBy, setSortBy] = useState<TrashSortKey>("name-asc");
  const sortOptions: Array<{ value: TrashSortKey; label: string }> = [
    { value: "name-asc", label: "Name A-Z" },
    { value: "name-desc", label: "Name Z-A" },
    { value: "price-high", label: "Price High-Low" },
    { value: "price-low", label: "Price Low-High" },
  ];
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
        anyItem?.price ?? "",
      ]
        .join(" ")
        .toLowerCase();
      return haystack.includes(q);
    })
    .sort((a, b) => {
      const aa = a as any;
      const bb = b as any;
      if (sortBy === "name-desc") {
        return String(bb?.name ?? "").localeCompare(String(aa?.name ?? ""));
      }
      if (sortBy === "price-high") {
        return Number(bb?.price ?? 0) - Number(aa?.price ?? 0);
      }
      if (sortBy === "price-low") {
        return Number(aa?.price ?? 0) - Number(bb?.price ?? 0);
      }
      return String(aa?.name ?? "").localeCompare(String(bb?.name ?? ""));
    });
  return (
    <ModalShell onClose={onClose} maxW="max-w-[min(1180px,calc(100vw-1.25rem))]">
      <section className="flex h-[min(78vh,720px)] flex-col overflow-hidden rounded-[26px] border border-white/[0.08] bg-[#071126] shadow-[0_24px_90px_rgba(0,0,0,0.55)]">
        <header className="flex items-center justify-between gap-4 border-b border-white/[0.06] bg-white/[0.025] px-5 py-4">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <div className="h-px w-8 bg-rose-300/80" />
              <p className="text-[10px] font-black uppercase tracking-[0.28em] text-rose-200">
                Menu Trash
              </p>
            </div>
            <h2 className="mt-2 text-2xl font-black tracking-tight text-white">
              Restore Deleted Items
            </h2>
            <p className="mt-1 text-xs font-semibold text-white/42">
              Search and restore soft-deleted menu records.
            </p>
          </div>
          <div className="flex shrink-0 items-center gap-2">
            <div className="rounded-2xl border border-white/[0.08] bg-white/[0.035] px-3 py-2 text-right">
              <p className="text-[9px] font-black uppercase tracking-[0.2em] text-white/35">
                Deleted
              </p>
              <p className="text-lg font-black leading-none text-white">
                {items.length}
              </p>
            </div>
            <button
              type="button"
              onClick={onClose}
              disabled={isSaving}
              className="grid h-10 w-10 place-items-center rounded-2xl border border-white/[0.08] bg-white/[0.035] text-white/45 transition-colors hover:bg-white/[0.07] hover:text-white disabled:cursor-not-allowed disabled:opacity-60"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </header>
        <div className="flex min-h-0 flex-1 flex-col p-4">
          <div className="grid gap-2.5 lg:grid-cols-[1fr_220px]">
            <div className="flex h-11 items-center gap-3 rounded-2xl border border-white/[0.08] bg-white/[0.03] px-3.5">
              <Search className="h-4 w-4 shrink-0 text-white/32" />
              <input
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder="Search deleted item, department, category, type..."
                className="w-full bg-transparent text-sm font-semibold text-white outline-none placeholder:text-white/26"
              />
              {query.trim() && (
                <button
                  type="button"
                  onClick={() => setQuery("")}
                  className="grid h-7 w-7 shrink-0 place-items-center rounded-xl text-white/35 transition hover:bg-white/[0.06] hover:text-white/70"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              )}
            </div>
            <SearchableDropdown
              value={sortBy}
              options={sortOptions}
              onChange={(value) => setSortBy(value as TrashSortKey)}
              placeholder="Sort"
              searchPlaceholder="Search sort..."
              emptyText="No sort option found"
              className="h-11"
              menuClassName="max-w-[260px]"
            />
          </div>
          <div className="mt-3 flex items-center justify-between gap-3">
            <p className="text-xs font-semibold text-white/42">
              Showing{" "}
              <span className="font-black text-white/70">{visibleItems.length}</span>
              {" "}of{" "}
              <span className="font-black text-white/70">{items.length}</span>
              {" "}deleted items
            </p>
            <p className="hidden rounded-full border border-emerald-400/16 bg-emerald-500/10 px-3 py-1 text-[11px] font-bold text-emerald-200/75 md:block">
              Soft delete recovery
            </p>
          </div>
          <div className="mt-3 min-h-0 flex-1 overflow-hidden rounded-[22px] border border-white/[0.06] bg-white/[0.014]">
            {visibleItems.length === 0 ? (
              <div className="flex h-full min-h-[320px] items-center justify-center p-8 text-center">
                <div>
                  <div className="mx-auto grid h-14 w-14 place-items-center rounded-2xl border border-white/[0.08] bg-white/[0.03] text-white/24">
                    <Trash2 className="h-6 w-6" />
                  </div>
                  <h3 className="mt-4 text-lg font-black text-white/78">
                    No deleted items found
                  </h3>
                  <p className="mt-2 max-w-sm text-sm font-semibold leading-6 text-white/36">
                    Try another search. Deleted menu records stay here until restored.
                  </p>
                </div>
              </div>
            ) : (
              <div className="h-full overflow-y-auto p-3">
                <div className="space-y-2.5">
                  {visibleItems.map((item) => {
                    const anyItem = item as any;
                    const sectionName = cleanDisplayText(anyItem?.sectionName ?? anyItem?.departmentName ?? "Unassigned");
                    const categoryName = cleanDisplayText(anyItem?.categoryName ?? "Unassigned");
                    const typeName = cleanDisplayText(anyItem?.typeName ?? "Unassigned");
                    return (
                      <article
                        key={item.id}
                        className="rounded-2xl border border-white/[0.07] bg-white/[0.025] px-3.5 py-3 transition-colors hover:border-white/[0.12] hover:bg-white/[0.04]"
                      >
                        <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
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
                                {sectionName} • {categoryName} • {typeName}
                              </p>
                              <div className="mt-2 flex flex-wrap items-center gap-1.5">
                                <span className="rounded-full border border-white/[0.08] bg-white/[0.035] px-2.5 py-0.5 text-[11px] font-bold text-white/64">
                                  {formatMoney(item.price)}
                                </span>
                                <span className="rounded-full border border-amber-400/15 bg-amber-500/10 px-2.5 py-0.5 text-[11px] font-bold text-amber-200/78">
                                  Hidden from POS
                                </span>
                                <span className="rounded-full border border-rose-400/15 bg-rose-500/10 px-2.5 py-0.5 text-[11px] font-bold text-rose-200/78">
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
# ------------------------------------------------------------
# Safety checks
# ------------------------------------------------------------
required = [
    "function KpiCard",
    "activeCard",
    "iconActive",
    "function MenuTrashModal",
    "SearchableDropdown",
    "TrashSortKey",
    "Soft delete recovery",
]
missing = [item for item in required if item not in text]
if missing:
    raise SystemExit("Patch incomplete. Missing: " + ", ".join(missing))
path.write_text(text, encoding="utf-8")
print("Table-style KPI cards and compact searchable Trash portal applied.")
