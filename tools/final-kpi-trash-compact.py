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
      inactiveCard:
        "border-white/[0.07] bg-[#080b12] hover:border-sky-400/22 hover:bg-[#0a1018]",
      activeCard:
        "border-sky-400/45 bg-sky-500/[0.11]",
      iconInactive:
        "border-sky-400/18 bg-sky-500/[0.08] text-sky-300/80",
      iconActive:
        "border-sky-300/35 bg-sky-400/[0.14] text-sky-100",
      labelInactive: "text-white/56",
      labelActive: "text-sky-100",
      subInactive: "text-white/40",
      subActive: "text-sky-100/75",
    },
    emerald: {
      inactiveCard:
        "border-white/[0.07] bg-[#080b12] hover:border-emerald-400/22 hover:bg-[#0a1015]",
      activeCard:
        "border-emerald-400/45 bg-emerald-500/[0.11]",
      iconInactive:
        "border-emerald-400/18 bg-emerald-500/[0.08] text-emerald-300/80",
      iconActive:
        "border-emerald-300/35 bg-emerald-400/[0.14] text-emerald-100",
      labelInactive: "text-white/56",
      labelActive: "text-emerald-100",
      subInactive: "text-white/40",
      subActive: "text-emerald-100/75",
    },
    amber: {
      inactiveCard:
        "border-white/[0.07] bg-[#080b12] hover:border-amber-400/22 hover:bg-[#100e08]",
      activeCard:
        "border-amber-400/45 bg-amber-500/[0.11]",
      iconInactive:
        "border-amber-400/18 bg-amber-500/[0.08] text-amber-300/80",
      iconActive:
        "border-amber-300/35 bg-amber-400/[0.14] text-amber-100",
      labelInactive: "text-white/56",
      labelActive: "text-amber-100",
      subInactive: "text-white/40",
      subActive: "text-amber-100/75",
    },
    rose: {
      inactiveCard:
        "border-white/[0.07] bg-[#080b12] hover:border-rose-400/22 hover:bg-[#10090d]",
      activeCard:
        "border-rose-400/45 bg-rose-500/[0.11]",
      iconInactive:
        "border-rose-400/18 bg-rose-500/[0.08] text-rose-300/80",
      iconActive:
        "border-rose-300/35 bg-rose-400/[0.14] text-rose-100",
      labelInactive: "text-white/56",
      labelActive: "text-rose-100",
      subInactive: "text-white/40",
      subActive: "text-rose-100/75",
    },
    stone: {
      inactiveCard:
        "border-white/[0.07] bg-[#080b12] hover:border-slate-400/18 hover:bg-[#0b0d13]",
      activeCard:
        "border-slate-300/24 bg-white/[0.055]",
      iconInactive:
        "border-white/[0.10] bg-white/[0.045] text-slate-300/80",
      iconActive:
        "border-white/[0.16] bg-white/[0.08] text-slate-100",
      labelInactive: "text-white/56",
      labelActive: "text-white/82",
      subInactive: "text-white/40",
      subActive: "text-white/60",
    },
  } as const;
  const tone = toneMap[color];
  return (
    <button
      type="button"
      onClick={onClick}
      className={[
        "group relative min-h-[96px] overflow-hidden rounded-2xl border p-4 text-left transition-all duration-200",
        "shadow-none hover:-translate-y-0.5 active:translate-y-0 active:scale-[0.99]",
        active ? tone.activeCard : tone.inactiveCard,
      ].join(" ")}
    >
      <div className="flex h-full flex-col justify-between">
        <div className="flex items-start justify-between gap-3">
          <div
            className={[
              "grid h-10 w-10 shrink-0 place-items-center rounded-2xl border shadow-none",
              active ? tone.iconActive : tone.iconInactive,
            ].join(" ")}
          >
            {icon}
          </div>
          <p className="text-[28px] font-black leading-none tracking-tight text-white">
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
    raise SystemExit("Could not find KpiCard block.")
text = text[:start] + new_kpi + text[end:]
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
      return [
        anyItem?.name ?? "",
        anyItem?.sectionName ?? anyItem?.departmentName ?? "",
        anyItem?.categoryName ?? "",
        anyItem?.typeName ?? "",
        anyItem?.price ?? "",
      ]
        .join(" ")
        .toLowerCase()
        .includes(q);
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
    <ModalShell onClose={onClose} maxW="max-w-[calc(100vw-1rem)]">
      <section className="flex h-[calc(100vh-1rem)] flex-col overflow-hidden rounded-[24px] border border-white/[0.08] bg-[#071126] shadow-[0_24px_90px_rgba(0,0,0,0.58)]">
        <header className="flex items-center justify-between gap-3 border-b border-white/[0.06] bg-white/[0.022] px-5 py-3.5">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <div className="h-px w-7 bg-rose-300/75" />
              <p className="text-[10px] font-black uppercase tracking-[0.26em] text-rose-200">
                Menu Trash
              </p>
              <span
                title="Trash is a soft-delete recovery area. Restored items return to the active catalog, but POS visibility and recipe mapping should be reviewed before selling."
                className="grid h-5 w-5 cursor-help place-items-center rounded-full border border-white/[0.10] bg-white/[0.04] text-[11px] font-black text-white/45"
              >
                ?
              </span>
            </div>
            <h2 className="mt-1.5 text-xl font-black tracking-tight text-white">
              Restore Deleted Items
            </h2>
          </div>
          <div className="flex shrink-0 items-center gap-2">
            <div className="rounded-xl border border-white/[0.08] bg-white/[0.035] px-3 py-2 text-right">
              <p className="text-[9px] font-black uppercase tracking-[0.18em] text-white/35">
                Deleted
              </p>
              <p className="text-base font-black leading-none text-white">
                {items.length}
              </p>
            </div>
            <button
              type="button"
              onClick={onClose}
              disabled={isSaving}
              className="grid h-10 w-10 place-items-center rounded-xl border border-white/[0.08] bg-white/[0.035] text-white/45 transition-colors hover:bg-white/[0.07] hover:text-white disabled:cursor-not-allowed disabled:opacity-60"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </header>
        <div className="flex min-h-0 flex-1 flex-col p-4">
          <div className="grid gap-2.5 lg:grid-cols-[1fr_220px]">
            <div className="flex h-10 items-center gap-3 rounded-xl border border-white/[0.08] bg-white/[0.03] px-3">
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
                  className="grid h-7 w-7 shrink-0 place-items-center rounded-lg text-white/35 transition hover:bg-white/[0.06] hover:text-white/70"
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
              className="h-10"
              menuClassName="max-w-[260px]"
            />
          </div>
          <div className="mt-2.5 flex items-center justify-between gap-3">
            <p className="text-xs font-semibold text-white/42">
              Showing{" "}
              <span className="font-black text-white/70">{visibleItems.length}</span>
              {" "}of{" "}
              <span className="font-black text-white/70">{items.length}</span>
              {" "}deleted items
            </p>
          </div>
          <div className="mt-2.5 min-h-0 flex-1 overflow-hidden rounded-[20px] border border-white/[0.06] bg-white/[0.014]">
            {visibleItems.length === 0 ? (
              <div className="flex h-full items-center justify-center p-8 text-center">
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
              <div className="h-full overflow-y-auto p-2.5">
                <div className="space-y-2">
                  {visibleItems.map((item) => {
                    const anyItem = item as any;
                    const sectionName = cleanDisplayText(anyItem?.sectionName ?? anyItem?.departmentName ?? "Unassigned");
                    const categoryName = cleanDisplayText(anyItem?.categoryName ?? "Unassigned");
                    const typeName = cleanDisplayText(anyItem?.typeName ?? "Unassigned");
                    return (
                      <article
                        key={item.id}
                        className="rounded-xl border border-white/[0.065] bg-white/[0.024] px-3 py-2.5 transition-colors hover:border-white/[0.12] hover:bg-white/[0.04]"
                      >
                        <div className="flex min-w-0 items-center justify-between gap-3">
                          <div className="flex min-w-0 items-center gap-3">
                            <div className="grid h-9 w-9 shrink-0 place-items-center rounded-xl border border-white/[0.07] bg-white/[0.045] text-white/42">
                              <Utensils className="h-4 w-4" />
                            </div>
                            <div className="min-w-0">
                              <div className="flex min-w-0 items-center gap-2">
                                <p className="truncate text-sm font-black text-white">
                                  {cleanDisplayText(item.name)}
                                </p>
                                <span className="shrink-0 rounded-full border border-rose-400/20 bg-rose-500/10 px-2 py-0.5 text-[9px] font-black uppercase tracking-[0.12em] text-rose-300">
                                  Trashed
                                </span>
                              </div>
                              <p className="mt-0.5 truncate text-[11px] font-semibold text-white/42">
                                {sectionName} • {categoryName} • {typeName} • {formatMoney(item.price)}
                              </p>
                            </div>
                          </div>
                          <div className="flex shrink-0 items-center gap-2">
                            <span className="hidden rounded-full border border-amber-400/14 bg-amber-500/10 px-2.5 py-1 text-[10px] font-bold text-amber-200/75 md:inline-flex">
                              Hidden
                            </span>
                            <span className="hidden rounded-full border border-rose-400/14 bg-rose-500/10 px-2.5 py-1 text-[10px] font-bold text-rose-200/75 md:inline-flex">
                              Unavailable
                            </span>
                            <button
                              type="button"
                              disabled={isSaving}
                              onClick={() => onRestore(item)}
                              className="inline-flex h-9 items-center justify-center gap-2 rounded-xl border border-emerald-400/18 bg-emerald-500/10 px-3.5 text-xs font-black text-emerald-200 transition-colors hover:bg-emerald-500/18 disabled:cursor-not-allowed disabled:opacity-60"
                            >
                              <RefreshCw className="h-3.5 w-3.5" />
                              Restore
                            </button>
                          </div>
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
    raise SystemExit("Could not find MenuTrashModal block.")
text = text[:start] + new_trash + text[end:]
checks = [
    "bg-sky-500/[0.11]",
    "bg-[#080b12]",
    "h-[calc(100vh-1rem)]",
    "max-w-[calc(100vw-1rem)]",
    "cursor-help",
    "SearchableDropdown",
    "Restore Deleted Items",
]
missing = [check for check in checks if check not in text]
if missing:
    raise SystemExit("Patch incomplete. Missing: " + ", ".join(missing))
path.write_text(text, encoding="utf-8")
print("Final compact KPI and full-screen compact Trash portal patch applied.")
