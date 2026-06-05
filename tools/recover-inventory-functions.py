from pathlib import Path
path = Path(r".\app\frontend\src\app\inventory\page.tsx")
text = path.read_text(encoding="utf-8", errors="replace")
batches_start = text.find("function BatchesTable({")
recipe_start = text.find("function RecipeMappingContent({", batches_start)
if batches_start == -1:
    raise SystemExit("Could not find BatchesTable start.")
if recipe_start == -1:
    raise SystemExit("Could not find RecipeMappingContent start after BatchesTable.")
new_components = r'''
function BatchesTable({
 batches,
}: {
 batches: InventoryStockBatch[];
}) {
 if (batches.length === 0) {
  return (
   <EmptyState
    title="No stock batches found"
    description="Purchase or opening stock with batch tracking will appear here."
    icon={Warehouse}
   />
  );
 }
 const sortedBatches = [...batches].sort((first, second) => {
  const firstRemaining = toNumber(first.quantityRemaining);
  const secondRemaining = toNumber(second.quantityRemaining);
  if (firstRemaining <= 0 && secondRemaining > 0) return 1;
  if (secondRemaining <= 0 && firstRemaining > 0) return -1;
  const firstExpiry = first.expiryDate
   ? new Date(first.expiryDate).getTime()
   : Number.MAX_SAFE_INTEGER;
  const secondExpiry = second.expiryDate
   ? new Date(second.expiryDate).getTime()
   : Number.MAX_SAFE_INTEGER;
  if (firstExpiry !== secondExpiry) return firstExpiry - secondExpiry;
  return (
   new Date(second.createdAt).getTime() -
   new Date(first.createdAt).getTime()
  );
 });
 return (
  <div className="h-full min-h-0 overflow-auto pr-1 [scrollbar-width:thin]">
   <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm shadow-slate-200/60 dark:border-white/[0.08] dark:bg-white/[0.025] dark:shadow-none">
    <div className="grid grid-cols-[minmax(250px,1.4fr)_120px_120px_130px_140px_150px] gap-4 border-b border-slate-200 bg-slate-50/90 px-4 py-3 text-[10px] font-black uppercase tracking-[0.18em] text-slate-500 dark:border-white/[0.08] dark:bg-white/[0.035] dark:text-white/40">
     <span>Batch / Item</span>
     <span>Qty In</span>
     <span>Remaining</span>
     <span>Unit Cost</span>
     <span>Value</span>
     <span className="text-right">Expiry</span>
    </div>
    <div className="divide-y divide-slate-200 dark:divide-white/[0.06]">
     {sortedBatches.map((batch) => {
      const quantityIn = toNumber(batch.quantityIn);
      const remaining = toNumber(batch.quantityRemaining);
      const percent =
       quantityIn > 0 ? Math.max(0, Math.min(100, (remaining / quantityIn) * 100)) : 0;
      const empty = remaining <= 0;
      const expiringSoon = batch.expiryDate
       ? new Date(batch.expiryDate).getTime() - Date.now() <= 1000 * 60 * 60 * 24 * 30
       : false;
      return (
       <div
        key={batch.id}
        className="grid grid-cols-[minmax(250px,1.4fr)_120px_120px_130px_140px_150px] items-center gap-4 px-4 py-3 transition hover:bg-slate-50/90 dark:hover:bg-white/[0.035]"
       >
        <div className="min-w-0">
         <div className="flex items-center gap-2">
          <p className="truncate text-sm font-semibold text-slate-950 dark:text-white">
           {cleanDisplayText(batch.item?.name || "Inventory item")}
          </p>
          <span
           className={`shrink-0 rounded-full border px-2 py-0.5 text-[10px] font-black uppercase tracking-[0.12em] ${
            empty
             ? "border-rose-300 bg-rose-50 text-rose-600 dark:border-rose-400/20 dark:bg-rose-500/10 dark:text-rose-300"
             : expiringSoon
             ? "border-amber-300 bg-amber-50 text-amber-600 dark:border-amber-400/20 dark:bg-amber-500/10 dark:text-amber-300"
             : "border-emerald-300 bg-emerald-50 text-emerald-600 dark:border-emerald-400/20 dark:bg-emerald-500/10 dark:text-emerald-300"
           }`}
          >
           {empty ? "Empty" : expiringSoon ? "Review" : "Active"}
          </span>
         </div>
         <p className="mt-1 truncate text-xs font-semibold text-slate-500 dark:text-white/40">
          Batch: {cleanDisplayText(batch.batchNo || "No batch no")}
          {batch.supplier?.name ? ` • ${cleanDisplayText(batch.supplier.name)}` : ""}
         </p>
        </div>
        <p className="text-sm font-semibold text-slate-800 dark:text-slate-200">
         {formatQty(batch.quantityIn)}
        </p>
        <div>
         <p className="text-sm font-semibold text-slate-950 dark:text-white">
          {formatQty(batch.quantityRemaining)}
         </p>
         <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-slate-100 dark:bg-white/[0.08]">
          <div
           className={`h-full rounded-full ${
            empty ? "bg-rose-400" : expiringSoon ? "bg-amber-400" : "bg-emerald-400"
           }`}
           style={{ width: `${percent}%` }}
          />
         </div>
        </div>
        <p className="text-sm font-semibold text-slate-800 dark:text-slate-200">
         {formatMoney(batch.unitCost)}
        </p>
        <p className="text-sm font-semibold text-slate-950 dark:text-white">
         {formatMoney(toNumber(batch.quantityRemaining) * toNumber(batch.unitCost))}
        </p>
        <div className="text-right">
         <span
          className={`inline-flex rounded-full border px-3 py-1 text-xs font-semibold ${
           expiringSoon && !empty
            ? "border-amber-300 bg-amber-50 text-amber-700 dark:border-amber-400/20 dark:bg-amber-500/10 dark:text-amber-300"
            : "border-slate-200 bg-slate-50 text-slate-600 dark:border-white/[0.08] dark:bg-white/[0.04] dark:text-white/55"
          }`}
         >
          {batch.expiryDate ? formatDate(batch.expiryDate) : "No expiry"}
         </span>
        </div>
       </div>
      );
     })}
    </div>
   </div>
  </div>
 );
}
function AlertsContent({
 lowStockItems,
 outOfStockItems,
 expiryAlerts,
}: {
 lowStockItems: InventoryItem[];
 outOfStockItems: InventoryItem[];
 expiryAlerts: InventoryStockBatch[];
}) {
 const groups = [
  {
   title: "Low Stock",
   count: lowStockItems.length,
   icon: AlertTriangle,
   tone: "amber",
   empty: "No low stock alerts.",
   items: lowStockItems.map((item) => ({
    id: item.id,
    title: cleanDisplayText(item.name),
    meta: `Available ${formatQty(getAvailableStock(item))} ${cleanDisplayText(item.unit)} • Low ${formatQty(item.lowStockLimit)}`,
   })),
  },
  {
   title: "Out of Stock",
   count: outOfStockItems.length,
   icon: X,
   tone: "rose",
   empty: "No out-of-stock items.",
   items: outOfStockItems.map((item) => ({
    id: item.id,
    title: cleanDisplayText(item.name),
    meta: `Available ${formatQty(getAvailableStock(item))} ${cleanDisplayText(item.unit)}`,
   })),
  },
  {
   title: "Expiry Alerts",
   count: expiryAlerts.length,
   icon: AlertTriangle,
   tone: "purple",
   empty: "No expiry alerts.",
   items: expiryAlerts.map((batch) => ({
    id: batch.id,
    title: cleanDisplayText(batch.item?.name || "Inventory item"),
    meta: `${cleanDisplayText(batch.batchNo || "No batch no")} • Remaining ${formatQty(batch.quantityRemaining)} • ${batch.expiryDate ? formatDate(batch.expiryDate) : "No expiry"}`,
   })),
  },
 ] as const;
 return (
  <div className="grid gap-3 xl:grid-cols-3">
   {groups.map((group) => {
    const Icon = group.icon;
    const tone =
     group.tone === "amber"
      ? {
         card: "border-amber-200 bg-amber-50/70 dark:border-amber-400/20 dark:bg-amber-500/10",
         icon: "border-amber-300 bg-amber-100 text-amber-700 dark:border-amber-400/20 dark:bg-amber-500/15 dark:text-amber-300",
         title: "text-amber-800 dark:text-amber-200",
        }
      : group.tone === "rose"
      ? {
         card: "border-rose-200 bg-rose-50/70 dark:border-rose-400/20 dark:bg-rose-500/10",
         icon: "border-rose-300 bg-rose-100 text-rose-700 dark:border-rose-400/20 dark:bg-rose-500/15 dark:text-rose-300",
         title: "text-rose-800 dark:text-rose-200",
        }
      : {
         card: "border-purple-200 bg-purple-50/70 dark:border-purple-400/20 dark:bg-purple-500/10",
         icon: "border-purple-300 bg-purple-100 text-purple-700 dark:border-purple-400/20 dark:bg-purple-500/15 dark:text-purple-300",
         title: "text-purple-800 dark:text-purple-200",
        };
    return (
     <section
      key={group.title}
      className={`overflow-hidden rounded-2xl border p-4 shadow-sm shadow-slate-200/45 dark:shadow-none ${tone.card}`}
     >
      <div className="flex items-start justify-between gap-3">
       <div className="flex min-w-0 items-center gap-3">
        <div className={`grid h-10 w-10 shrink-0 place-items-center rounded-2xl border ${tone.icon}`}>
         <Icon className="h-5 w-5" />
        </div>
        <div className="min-w-0">
         <h3 className={`truncate text-sm font-semibold ${tone.title}`}>
          {group.title}
         </h3>
         <p className="mt-0.5 text-xs font-medium text-slate-500 dark:text-white/45">
          Inventory alert monitor
         </p>
        </div>
       </div>
       <span className="rounded-full border border-white/60 bg-white/70 px-3 py-1 text-xs font-black text-slate-700 dark:border-white/[0.08] dark:bg-black/15 dark:text-white/70">
        {group.count}
       </span>
      </div>
      <div className="mt-4 space-y-2">
       {group.items.length === 0 ? (
        <div className="rounded-2xl border border-slate-200 bg-white/70 px-4 py-4 text-center text-xs font-semibold text-slate-500 dark:border-white/[0.07] dark:bg-black/15 dark:text-white/40">
         {group.empty}
        </div>
       ) : (
        group.items.slice(0, 6).map((item) => (
         <div
          key={item.id}
          className="rounded-2xl border border-white/70 bg-white/75 px-3 py-2.5 shadow-sm shadow-slate-200/40 dark:border-white/[0.06] dark:bg-black/15 dark:shadow-none"
         >
          <p className="truncate text-sm font-semibold text-slate-950 dark:text-white">
           {item.title}
          </p>
          <p className="mt-0.5 truncate text-[11px] font-medium text-slate-500 dark:text-white/40">
           {item.meta}
          </p>
         </div>
        ))
       )}
      </div>
     </section>
    );
   })}
  </div>
 );
}
'''
text = text[:batches_start] + new_components + text[recipe_start:]
recipe_start = text.find("function RecipeMappingContent({")
keyword_start = text.find(" const keyword = search.trim().toLowerCase();", recipe_start)
if recipe_start == -1 or keyword_start == -1:
    raise SystemExit("Could not find RecipeMappingContent header boundary.")
fixed_recipe_header = r'''function RecipeMappingContent({
 menuItems,
 recipes,
 items,
 section,
 search,
 activeKpiFilter,
 onCreate,
 onEditMapping,
 onDelete,
}: {
 menuItems: RecipeMenuItem[];
 recipes: InventoryRecipeIngredient[];
 items: InventoryItem[];
 section: InventorySection | "All";
 search: string;
 activeKpiFilter: InventoryKpiFilter;
 onCreate: () => void;
 onEditMapping: (menuItemId: string) => void;
 onDelete: (id: string) => void;
}) {
'''
text = text[:recipe_start] + fixed_recipe_header + text[keyword_start:]
path.write_text(text, encoding="utf-8")
print("Recovered BatchesTable, AlertsContent, and RecipeMappingContent headers.")
