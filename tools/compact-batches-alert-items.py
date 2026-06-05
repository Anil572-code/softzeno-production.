from pathlib import Path
path = Path(r".\app\frontend\src\app\inventory\page.tsx")
text = path.read_text(encoding="utf-8", errors="replace")
def replace_function(source: str, function_name: str, replacement: str) -> str:
    start = source.find(f"function {function_name}(")
    if start == -1:
        raise SystemExit(f"Could not find {function_name}")
    brace_start = source.find("{", start)
    if brace_start == -1:
        raise SystemExit(f"Could not find opening brace for {function_name}")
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
                return source[:start] + replacement.strip() + "\n" + source[index + 1:]
        index += 1
    raise SystemExit(f"Could not find closing brace for {function_name}")
batches_table = r'''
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
   <div className="min-w-[980px] overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm shadow-slate-200/60 dark:border-white/[0.08] dark:bg-white/[0.025] dark:shadow-none">
    <div className="grid grid-cols-[minmax(210px,1.25fr)_78px_150px_100px_110px_126px] gap-3 border-b border-slate-200 bg-slate-50/90 px-4 py-3 text-[10px] font-black uppercase tracking-[0.18em] text-slate-500 dark:border-white/[0.08] dark:bg-white/[0.035] dark:text-white/40">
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
        className="grid grid-cols-[minmax(210px,1.25fr)_78px_150px_100px_110px_126px] items-center gap-3 px-4 py-3 transition hover:bg-slate-50/90 dark:hover:bg-white/[0.035]"
       >
        <div className="min-w-0">
         <div className="flex min-w-0 items-center gap-2">
          <p className="truncate text-sm font-semibold text-slate-950 dark:text-white">
           {cleanDisplayText(batch.item?.name || "Inventory item")}
          </p>
          <span
           className={`shrink-0 rounded-full border px-2 py-0.5 text-[9px] font-black uppercase tracking-[0.12em] ${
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
         </p>
        </div>
        <p className="text-sm font-semibold text-slate-800 dark:text-slate-200">
         {formatQty(batch.quantityIn)}
        </p>
        <div className="min-w-0">
         <div className="flex items-center justify-between gap-2">
          <p className="text-sm font-semibold text-slate-950 dark:text-white">
           {formatQty(batch.quantityRemaining)}
          </p>
          <p className="text-[10px] font-bold text-slate-400 dark:text-white/35">
           {Math.round(percent)}%
          </p>
         </div>
         <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-slate-100 dark:bg-white/[0.08]">
          <div
           className={`h-full rounded-full ${
            empty ? "bg-rose-400" : expiringSoon ? "bg-amber-400" : "bg-emerald-400"
           }`}
           style={{ width: `${percent}%` }}
          />
         </div>
        </div>
        <p className="truncate text-sm font-semibold text-slate-800 dark:text-slate-200">
         {formatMoney(batch.unitCost)}
        </p>
        <p className="truncate text-sm font-semibold text-slate-950 dark:text-white">
         {formatMoney(toNumber(batch.quantityRemaining) * toNumber(batch.unitCost))}
        </p>
        <div className="text-right">
         <span
          className={`inline-flex max-w-full truncate rounded-full border px-2.5 py-1 text-[11px] font-semibold ${
           expiringSoon && !empty
            ? "border-amber-300 bg-amber-50 text-amber-700 dark:border-amber-400/20 dark:bg-amber-500/10 dark:text-amber-300"
            : "border-slate-200 bg-slate-50 text-slate-600 dark:border-white/[0.08] dark:bg-white/[0.04] dark:text-white/55"
          }`}
          title={batch.expiryDate ? formatDate(batch.expiryDate) : "No expiry"}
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
alerts_content = r'''
function AlertsContent({
 lowStockItems,
 outOfStockItems,
 expiryAlerts,
}: {
 lowStockItems: InventoryItem[];
 outOfStockItems: InventoryItem[];
 expiryAlerts: InventoryStockBatch[];
}) {
 const allAlerts = [
  ...outOfStockItems.map((item) => ({
   id: `out-${item.id}`,
   level: "Critical",
   title: cleanDisplayText(item.name),
   meta: `Out of stock • Available ${formatQty(getAvailableStock(item))} ${cleanDisplayText(item.unit)}`,
   action: "Block sales / restock now",
   tone: "rose" as const,
   icon: X,
  })),
  ...lowStockItems.map((item) => ({
   id: `low-${item.id}`,
   level: "Low Stock",
   title: cleanDisplayText(item.name),
   meta: `Available ${formatQty(getAvailableStock(item))} ${cleanDisplayText(item.unit)} • Low limit ${formatQty(item.lowStockLimit)}`,
   action: "Create purchase stock action",
   tone: "amber" as const,
   icon: AlertTriangle,
  })),
  ...expiryAlerts.map((batch) => ({
   id: `expiry-${batch.id}`,
   level: "Expiry",
   title: cleanDisplayText(batch.item?.name || "Inventory item"),
   meta: `${cleanDisplayText(batch.batchNo || "No batch no")} • Remaining ${formatQty(batch.quantityRemaining)} • ${batch.expiryDate ? formatDate(batch.expiryDate) : "No expiry"}`,
   action: "Use first / review wastage",
   tone: "purple" as const,
   icon: AlertTriangle,
  })),
 ];
 const visibleAlerts = allAlerts.filter((alert) => {
  if (lowStockItems.length === 0 && outOfStockItems.length === 0 && expiryAlerts.length === 0) return true;
  return true;
 });
 const toneClass = {
  amber: {
   row: "border-amber-200 bg-amber-50/75 dark:border-amber-400/20 dark:bg-amber-500/10",
   icon: "border-amber-300 bg-amber-100 text-amber-700 dark:border-amber-400/20 dark:bg-amber-500/15 dark:text-amber-300",
   badge: "border-amber-300 bg-white/80 text-amber-700 dark:border-amber-400/20 dark:bg-black/15 dark:text-amber-200",
  },
  rose: {
   row: "border-rose-200 bg-rose-50/75 dark:border-rose-400/20 dark:bg-rose-500/10",
   icon: "border-rose-300 bg-rose-100 text-rose-700 dark:border-rose-400/20 dark:bg-rose-500/15 dark:text-rose-300",
   badge: "border-rose-300 bg-white/80 text-rose-700 dark:border-rose-400/20 dark:bg-black/15 dark:text-rose-200",
  },
  purple: {
   row: "border-purple-200 bg-purple-50/75 dark:border-purple-400/20 dark:bg-purple-500/10",
   icon: "border-purple-300 bg-purple-100 text-purple-700 dark:border-purple-400/20 dark:bg-purple-500/15 dark:text-purple-300",
   badge: "border-purple-300 bg-white/80 text-purple-700 dark:border-purple-400/20 dark:bg-black/15 dark:text-purple-200",
  },
 } as const;
 if (visibleAlerts.length === 0) {
  return (
   <EmptyState
    title="No inventory alerts"
    description="Low stock, out-of-stock and expiry warnings will appear here."
    icon={CheckCircle2}
   />
  );
 }
 return (
  <div className="h-full min-h-0 overflow-auto pr-1 [scrollbar-width:thin]">
   <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm shadow-slate-200/60 dark:border-white/[0.08] dark:bg-white/[0.025] dark:shadow-none">
    <div className="grid grid-cols-[150px_minmax(260px,1fr)_minmax(280px,1.2fr)_210px] gap-3 border-b border-slate-200 bg-slate-50/90 px-4 py-3 text-[10px] font-black uppercase tracking-[0.18em] text-slate-500 dark:border-white/[0.08] dark:bg-white/[0.035] dark:text-white/40">
     <span>Alert Level</span>
     <span>Item</span>
     <span>Details</span>
     <span className="text-right">Suggested Action</span>
    </div>
    <div className="divide-y divide-slate-200 dark:divide-white/[0.06]">
     {visibleAlerts.map((alert) => {
      const Icon = alert.icon;
      const tone = toneClass[alert.tone];
      return (
       <div
        key={alert.id}
        className={`grid grid-cols-[150px_minmax(260px,1fr)_minmax(280px,1.2fr)_210px] items-center gap-3 px-4 py-3 ${tone.row}`}
       >
        <div className="flex items-center gap-2">
         <div className={`grid h-9 w-9 shrink-0 place-items-center rounded-xl border ${tone.icon}`}>
          <Icon className="h-4 w-4" />
         </div>
         <span className={`rounded-full border px-2.5 py-1 text-[10px] font-black uppercase tracking-[0.12em] ${tone.badge}`}>
          {alert.level}
         </span>
        </div>
        <p className="truncate text-sm font-semibold text-slate-950 dark:text-white">
         {alert.title}
        </p>
        <p className="truncate text-xs font-semibold text-slate-500 dark:text-white/45">
         {alert.meta}
        </p>
        <p className="truncate text-right text-xs font-black text-slate-700 dark:text-white/65">
         {alert.action}
        </p>
       </div>
      );
     })}
    </div>
   </div>
  </div>
 );
}
'''
text = replace_function(text, "BatchesTable", batches_table)
text = replace_function(text, "AlertsContent", alerts_content)
path.write_text(text, encoding="utf-8")
print("Updated compact BatchesTable and alert-level AlertsContent.")
