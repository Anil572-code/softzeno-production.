from pathlib import Path
import re
path = Path(r".\app\frontend\src\app\menu\page.tsx")
text = path.read_text(encoding="utf-8", errors="replace")
# ------------------------------------------------------------
# 1. Remove lower financial/info strip completely.
# ------------------------------------------------------------
text, strip_count = re.subn(
    r'''      \{/\* -- Financial Strip -- \*/\}[\s\S]*?(?=\n      \{/\* -- Search \+ Filter Bar -- \*/\})''',
    "",
    text,
    count=1,
)
if strip_count != 1:
    raise SystemExit("Could not remove Financial Strip block.")
# ------------------------------------------------------------
# 2. Replace KPI card: no white outline, no leaking gradient, premium colored outline.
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
      card: active
        ? "border-sky-400/45 bg-sky-500/[0.12]"
        : "border-sky-400/16 bg-[#080b12] hover:border-sky-400/30 hover:bg-sky-500/[0.035]",
      icon: active
        ? "border-sky-300/35 bg-sky-400/[0.14] text-sky-100"
        : "border-sky-400/20 bg-sky-500/[0.08] text-sky-300/85",
      label: active ? "text-sky-100" : "text-white/58",
      sub: active ? "text-sky-100/72" : "text-white/38",
    },
    emerald: {
      card: active
        ? "border-emerald-400/45 bg-emerald-500/[0.12]"
        : "border-emerald-400/16 bg-[#080b12] hover:border-emerald-400/30 hover:bg-emerald-500/[0.035]",
      icon: active
        ? "border-emerald-300/35 bg-emerald-400/[0.14] text-emerald-100"
        : "border-emerald-400/20 bg-emerald-500/[0.08] text-emerald-300/85",
      label: active ? "text-emerald-100" : "text-white/58",
      sub: active ? "text-emerald-100/72" : "text-white/38",
    },
    amber: {
      card: active
        ? "border-amber-400/45 bg-amber-500/[0.12]"
        : "border-amber-400/16 bg-[#080b12] hover:border-amber-400/30 hover:bg-amber-500/[0.035]",
      icon: active
        ? "border-amber-300/35 bg-amber-400/[0.14] text-amber-100"
        : "border-amber-400/20 bg-amber-500/[0.08] text-amber-300/85",
      label: active ? "text-amber-100" : "text-white/58",
      sub: active ? "text-amber-100/72" : "text-white/38",
    },
    rose: {
      card: active
        ? "border-rose-400/45 bg-rose-500/[0.12]"
        : "border-rose-400/16 bg-[#080b12] hover:border-rose-400/30 hover:bg-rose-500/[0.035]",
      icon: active
        ? "border-rose-300/35 bg-rose-400/[0.14] text-rose-100"
        : "border-rose-400/20 bg-rose-500/[0.08] text-rose-300/85",
      label: active ? "text-rose-100" : "text-white/58",
      sub: active ? "text-rose-100/72" : "text-white/38",
    },
    stone: {
      card: active
        ? "border-slate-300/28 bg-slate-400/[0.08]"
        : "border-slate-400/14 bg-[#080b12] hover:border-slate-300/22 hover:bg-white/[0.03]",
      icon: active
        ? "border-slate-200/22 bg-white/[0.08] text-slate-100"
        : "border-slate-400/14 bg-white/[0.04] text-slate-300/80",
      label: active ? "text-slate-100" : "text-white/58",
      sub: active ? "text-slate-200/68" : "text-white/38",
    },
  } as const;
  const tone = toneMap[color];
  return (
    <button
      type="button"
      onClick={onClick}
      className={[
        "group min-h-[94px] rounded-2xl border p-4 text-left transition-all duration-200",
        "shadow-none hover:-translate-y-0.5 active:translate-y-0 active:scale-[0.99]",
        tone.card,
      ].join(" ")}
    >
      <div className="flex h-full flex-col justify-between">
        <div className="flex items-start justify-between gap-3">
          <div
            className={[
              "grid h-10 w-10 shrink-0 place-items-center rounded-2xl border transition-transform duration-200 group-hover:scale-[1.03]",
              tone.icon,
            ].join(" ")}
          >
            {icon}
          </div>
          <p className="text-[28px] font-black leading-none tracking-tight text-white">
            {value}
          </p>
        </div>
        <div className="mt-3">
          <p className={["truncate text-[10px] font-black uppercase tracking-[0.25em]", tone.label].join(" ")}>
            {label}
          </p>
          <p className={["mt-1 truncate text-xs font-semibold", tone.sub].join(" ")}>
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
# ------------------------------------------------------------
# 3. Replace Trash modal: full screen, compact row, restore confirmation.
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
  const [pendingRestoreItem, setPendingRestoreItem] = useState<SoftzenoMenuItem | null>(null);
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
  function confirmRestore() {
    if (!pendingRestoreItem || isSaving) return;
    onRestore(pendingRestoreItem);
    setPendingRestoreItem(null);
  }
  return (
    <ModalShell onClose={onClose} maxW="max-w-[calc(100vw-1rem)]">
      <section className="relative flex h-[calc(100vh-1rem)] flex-col overflow-hidden rounded-[22px] border border-slate-700/55 bg-[#071126] shadow-[0_24px_90px_rgba(0,0,0,0.58)]">
        <header className="flex items-center justify-between gap-3 border-b border-slate-700/45 bg-[#09142a] px-5 py-3">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <div className="h-px w-7 bg-rose-300/75" />
              <p className="text-[10px] font-black uppercase tracking-[0.26em] text-rose-200">
                Menu Trash
              </p>
              <span
                title="Trash is a soft-delete recovery area. Restored items return to the active catalog, but POS visibility and recipe mapping should be reviewed before selling."
                className="grid h-5 w-5 cursor-help place-items-center rounded-full border border-slate-600/60 bg-slate-800/80 text-[11px] font-black text-slate-300"
              >
                ?
              </span>
            </div>
            <h2 className="mt-1.5 text-xl font-black tracking-tight text-white">
              Restore Deleted Items
            </h2>
          </div>
          <div className="flex shrink-0 items-center gap-2">
            <div className="rounded-xl border border-slate-700/55 bg-slate-900/70 px-3 py-2 text-right">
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
              className="grid h-10 w-10 place-items-center rounded-xl border border-slate-700/55 bg-slate-900/70 text-white/45 transition-colors hover:bg-slate-800 hover:text-white disabled:cursor-not-allowed disabled:opacity-60"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </header>
        <div className="flex min-h-0 flex-1 flex-col p-4">
          <div className="grid gap-2.5 lg:grid-cols-[1fr_220px]">
            <div className="flex h-10 items-center gap-3 rounded-xl border border-slate-700/55 bg-slate-950/35 px-3">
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
                  className="grid h-7 w-7 shrink-0 place-items-center rounded-lg text-white/35 transition hover:bg-slate-800 hover:text-white/70"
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
          <div className="mt-2.5">
            <p className="text-xs font-semibold text-white/42">
              Showing{" "}
              <span className="font-black text-white/70">{visibleItems.length}</span>
              {" "}of{" "}
              <span className="font-black text-white/70">{items.length}</span>
              {" "}deleted items
            </p>
          </div>
          <div className="mt-2.5 min-h-0 flex-1 overflow-hidden rounded-[18px] border border-slate-700/45 bg-slate-950/20">
            {visibleItems.length === 0 ? (
              <div className="flex h-full items-center justify-center p-8 text-center">
                <div>
                  <div className="mx-auto grid h-14 w-14 place-items-center rounded-2xl border border-slate-700/55 bg-slate-900/70 text-white/24">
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
              <div className="h-full overflow-y-auto p-2">
                <div className="space-y-1.5">
                  {visibleItems.map((item) => {
                    const anyItem = item as any;
                    const sectionName = cleanDisplayText(anyItem?.sectionName ?? anyItem?.departmentName ?? "Unassigned");
                    const categoryName = cleanDisplayText(anyItem?.categoryName ?? "Unassigned");
                    const typeName = cleanDisplayText(anyItem?.typeName ?? "Unassigned");
                    return (
                      <article
                        key={item.id}
                        className="rounded-xl border border-slate-800/80 bg-slate-900/35 px-3 py-2 transition-colors hover:border-slate-700 hover:bg-slate-900/60"
                      >
                        <div className="flex min-w-0 items-center justify-between gap-3">
                          <div className="flex min-w-0 items-center gap-3">
                            <div className="grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-slate-800/90 text-slate-400">
                              <Utensils className="h-3.5 w-3.5" />
                            </div>
                            <div className="min-w-0">
                              <div className="flex min-w-0 items-center gap-2">
                                <p className="truncate text-sm font-black text-white">
                                  {cleanDisplayText(item.name)}
                                </p>
                                <span className="shrink-0 rounded-full bg-rose-500/12 px-2 py-0.5 text-[9px] font-black uppercase tracking-[0.12em] text-rose-200">
                                  Trashed
                                </span>
                                <span className="hidden shrink-0 rounded-full bg-amber-500/10 px-2 py-0.5 text-[9px] font-bold text-amber-200/80 md:inline-flex">
                                  Hidden
                                </span>
                                <span className="hidden shrink-0 rounded-full bg-rose-500/10 px-2 py-0.5 text-[9px] font-bold text-rose-200/80 md:inline-flex">
                                  Unavailable
                                </span>
                              </div>
                              <p className="mt-0.5 truncate text-[11px] font-semibold text-white/42">
                                {sectionName} • {categoryName} • {typeName} • {formatMoney(item.price)}
                              </p>
                            </div>
                          </div>
                          <button
                            type="button"
                            disabled={isSaving}
                            onClick={() => setPendingRestoreItem(item)}
                            className="group inline-flex h-9 shrink-0 items-center justify-center gap-2 rounded-xl bg-emerald-500/12 px-3.5 text-xs font-black text-emerald-200 transition-all duration-200 hover:-translate-y-0.5 hover:bg-emerald-500 hover:text-white hover:shadow-[0_12px_30px_rgba(16,185,129,0.18)] active:translate-y-0 disabled:cursor-not-allowed disabled:opacity-60"
                          >
                            <RefreshCw className="h-3.5 w-3.5 transition-transform duration-300 group-hover:rotate-180" />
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
        {pendingRestoreItem && (
          <div className="absolute inset-0 z-20 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-[2px]">
            <div className="w-full max-w-md rounded-2xl border border-emerald-400/18 bg-[#0b1428] p-5 shadow-2xl shadow-black/35">
              <p className="text-[10px] font-black uppercase tracking-[0.26em] text-emerald-200">
                Confirm Restore
              </p>
              <h3 className="mt-2 text-lg font-black text-white">
                Restore this item?
              </h3>
              <p className="mt-2 text-sm font-semibold leading-6 text-white/46">
                "{cleanDisplayText(pendingRestoreItem.name)}" will return to the active menu catalog. Review POS visibility and recipe mapping before selling.
              </p>
              <div className="mt-4 grid grid-cols-2 gap-2.5">
                <button
                  type="button"
                  disabled={isSaving}
                  onClick={() => setPendingRestoreItem(null)}
                  className="rounded-xl bg-slate-800 px-4 py-2.5 text-sm font-bold text-slate-300 transition-colors hover:bg-slate-700 hover:text-white disabled:opacity-60"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={isSaving}
                  onClick={confirmRestore}
                  className="inline-flex items-center justify-center gap-2 rounded-xl bg-emerald-500 px-4 py-2.5 text-sm font-black text-white transition-all duration-200 hover:-translate-y-0.5 hover:bg-emerald-400 hover:shadow-[0_14px_35px_rgba(16,185,129,0.22)] active:translate-y-0 disabled:opacity-60"
                >
                  {isSaving && <Loader2 className="h-4 w-4 animate-spin" />}
                  Restore
                </button>
              </div>
            </div>
          </div>
        )}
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
    "bg-[#080b12]",
    "border-sky-400/16",
    "pendingRestoreItem",
    "Confirm Restore",
    "hover:shadow-[0_12px_30px_rgba(16,185,129,0.18)]",
]
missing = [check for check in checks if check not in text]
if missing:
    raise SystemExit("Patch incomplete. Missing: " + ", ".join(missing))
path.write_text(text, encoding="utf-8")
print("Final KPI outline, strip removal, compact trash row, and restore confirmation applied.")
