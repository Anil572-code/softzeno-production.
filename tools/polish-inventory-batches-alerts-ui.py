from pathlib import Path
path = Path(r".\app\frontend\src\app\inventory\page.tsx")
text = path.read_text(encoding="utf-8")
def replace_function(source: str, function_name: str, replacement: str) -> str:
    start = source.find(f"function {function_name}(")
    if start == -1:
        raise SystemExit(f"Could not find function {function_name}.")
    brace_start = source.find("{", start)
    if brace_start == -1:
        raise SystemExit(f"Could not find opening brace for {function_name}.")
    depth = 0
    index = brace_start
    in_string = None
    escaped = False
    in_line_comment = False
    in_block_comment = False
    while index < len(source):
        char = source[index]
        nxt = source[index + 1] if index + 1 < len(source) else ""
        if in_line_comment:
            if char == "\n":
                in_line_comment = False
            index += 1
            continue
        if in_block_comment:
            if char == "*" and nxt == "/":
                in_block_comment = False
                index += 2
                continue
            index += 1
            continue
        if in_string:
            if escaped:
                escaped = False
            elif char == "\\":
                escaped = True
            elif char == in_string:
                in_string = None
            index += 1
            continue
        if char == "/" and nxt == "/":
            in_line_comment = True
            index += 2
            continue
        if char == "/" and nxt == "*":
            in_block_comment = True
            index += 2
            continue
        if char in ('"', "'", "`"):
            in_string = char
            index += 1
            continue
        if char == "{":
            depth += 1
        if char == "}":
            depth -= 1
            if depth == 0:
                end = index + 1
                return source[:start] + replacement.strip() + "\n" + source[end:]
        index += 1
    raise SystemExit(f"Could not find closing brace for {function_name}.")
batches_component = r'''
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
  return new Date(second.createdAt).getTime() - new Date(first.createdAt).getTime();
 });
 return (
  <div className="h-full min-h-0 overflow-auto pr-1 [scrollbar-width:thin]">
   <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm shadow-slate-200/60 dark:border-white/[0.08] dark:bg-white/[0.025] dark:shadow-none">
    <div className="grid grid-cols-[minmax(230px,1.35fr)_130px_130px_135px_140px_160px] gap-4 border-b border-slate-200 bg-slate-50/90 px-4 py-3 text-[10px] font-black uppercase tracking-[0.18em] text-slate-500 dark:border-white/[0.08] dark:bg-white/[0.035] dark:text-white/40">
     <span>Batch / Item</span>
     <span>Quantity In</span>
     <span>Remaining</span>
     <span>Unit Cost</span>
     <span>Total Value</span>
     <span className="text-right">Expiry</span>
    </div>
    <div className="divide-y divide-slate-200 dark:divide-white/[0.06]">
     {sortedBatches.map((batch) => {
      const remaining = toNumber(batch.quantityRemaining);
      const quantityIn = toNumber(batch.quantityIn);
      const remainingPercent =
       quantityIn > 0 ? Math.max(0, Math.min(100, (remaining / quantityIn) * 100)) : 0;
      const empty = remaining <= 0;
      const expiringSoon = batch.expiryDate
       ? new Date(batch.expiryDate).getTime() - Date.now() <= 1000 * 60 * 60 * 24 * 30
       : false;
      return (
       <div
        key={batch.id}
        className="grid grid-cols-[minmax(230px,1.35fr)_130px_130px_135px_140px_160px] items-center gap-4 px-4 py-3 transition hover:bg-slate-50/90 dark:hover:bg-white/[0.035]"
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
           style={{ width: `${remainingPercent}%` }}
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
'''
alerts_component = r'''
function AlertsContent({
 lowStockItems,
 outOfStockItems,
 expiryAlerts,
}: {
 lowStockItems: InventoryItem[];
 outOfStockItems: InventoryItem[];
 expiryAlerts: InventoryStockBatch[];
}) {
 const alertGroups = [
  {
   title: "Low Stock",
   count: lowStockItems.length,
   tone: "amber" as const,
   icon: AlertTriangle,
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
   tone: "rose" as const,
   icon: X,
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
   tone: "purple" as const,
   icon: AlertTriangle,
   empty: "No expiry alerts.",
   items: expiryAlerts.map((batch) => ({
    id: batch.id,
    title: cleanDisplayText(batch.item?.name || "Inventory item"),
    meta: `${cleanDisplayText(batch.batchNo || "No batch no")} • Remaining ${formatQty(batch.quantityRemaining)} • ${batch.expiryDate ? formatDate(batch.expiryDate) : "No expiry"}`,
   })),
  },
 ];
 const toneClass = {
  amber: {
   card: "border-amber-200 bg-amber-50/65 dark:border-amber-400/20 dark:bg-amber-500/10",
   icon: "border-amber-300 bg-amber-100 text-amber-700 dark:border-amber-400/20 dark:bg-amber-500/15 dark:text-amber-300",
   title: "text-amber-800 dark:text-amber-200",
   chip: "border-amber-200 bg-white/70 text-amber-700 dark:border-amber-400/20 dark:bg-black/15 dark:text-amber-200",
  },
  rose: {
   card: "border-rose-200 bg-rose-50/65 dark:border-rose-400/20 dark:bg-rose-500/10",
   icon: "border-rose-300 bg-rose-100 text-rose-700 dark:border-rose-400/20 dark:bg-rose-500/15 dark:text-rose-300",
   title: "text-rose-800 dark:text-rose-200",
   chip: "border-rose-200 bg-white/70 text-rose-700 dark:border-rose-400/20 dark:bg-black/15 dark:text-rose-200",
  },
  purple: {
   card: "border-purple-200 bg-purple-50/65 dark:border-purple-400/20 dark:bg-purple-500/10",
   icon: "border-purple-300 bg-purple-100 text-purple-700 dark:border-purple-400/20 dark:bg-purple-500/15 dark:text-purple-300",
   title: "text-purple-800 dark:text-purple-200",
   chip: "border-purple-200 bg-white/70 text-purple-700 dark:border-purple-400/20 dark:bg-black/15 dark:text-purple-200",
  },
 } as const;
 return (
  <div className="grid gap-3 xl:grid-cols-3">
   {alertGroups.map((group) => {
    const Icon = group.icon;
    const tone = toneClass[group.tone];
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
       <span className={`rounded-full border px-3 py-1 text-xs font-black ${tone.chip}`}>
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
      {group.items.length > 6 ? (
       <p className="mt-3 text-center text-xs font-semibold text-slate-500 dark:text-white/40">
        +{group.items.length - 6} more alerts
       </p>
      ) : null}
     </section>
    );
   })}
  </div>
 );
}
'''
text = replace_function(text, "BatchesTable", batches_component)
text = replace_function(text, "AlertsContent", alerts_component)
path.write_text(text, encoding="utf-8")
print("BatchesTable and AlertsContent polished safely.")
