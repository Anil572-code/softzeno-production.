const fs = require("fs");
const path = require("path");
const file = path.join(
  process.cwd(),
  "app",
  "frontend",
  "src",
  "app",
  "inventory",
  "page.tsx"
);
if (!fs.existsSync(file)) {
  throw new Error("Cannot find inventory page.tsx at: " + file);
}
let text = fs.readFileSync(file, "utf8");
const backup = `${file}.bak-stock-meta-ui-regex-${new Date()
  .toISOString()
  .replace(/[:.]/g, "-")}`;
fs.copyFileSync(file, backup);
let changed = false;
// 1) Stock Actions modal: replace physical "Current stock" with Available + Physical/Reserved.
if (!text.includes("Available stock: {formatQty(getAvailableStock(selectedStockItem))}")) {
  const stockActionRegex =
    /\{selectedStockItem && \(\s*<div className="md:col-span-2 rounded-xl border border-violet-200 bg-violet-50\/80 p-4 text-sm font-black text-violet-700 dark:border-violet-500\/20 dark:bg-violet-500\/10 dark:text-violet-200">\s*Current stock:\s*\{formatQty\(selectedStockItem\.currentStock\)\}\{" "\}\s*\{selectedStockItem\.unit\}\s*<\/div>\s*\)\}/m;
  const replacement = `{selectedStockItem && (
<div className="md:col-span-2 rounded-xl border border-violet-200 bg-violet-50/80 p-4 text-sm font-black text-violet-700 dark:border-violet-500/20 dark:bg-violet-500/10 dark:text-violet-200">
<div>
Available stock: {formatQty(getAvailableStock(selectedStockItem))}{" "}
{selectedStockItem.unit}
</div>
<p className="mt-1 text-xs font-bold text-violet-600/70 dark:text-violet-200/65">
{getStockMetaLine(selectedStockItem)}
</p>
</div>
)}`;
  const updated = text.replace(stockActionRegex, replacement);
  if (updated === text) {
    throw new Error("Could not replace Stock Actions selectedStockItem block. Send current lines around selectedStockItem.");
  }
  text = updated;
  changed = true;
}
// 2) Remove/trash modal: add Physical/Reserved line under Available stock.
if (!text.includes("{getStockMetaLine(item)}")) {
  const removeLabelRegex =
    /<p className="mt-0\.5 text-xs font-bold text-slate-500 dark:text-white\/40">\s*Available stock\s*<\/p>/m;
  const replacement = `<p className="mt-0.5 text-xs font-bold text-slate-500 dark:text-white/40">
Available stock
</p>
<p className="mt-1 max-w-xs text-[11px] font-bold text-slate-400 dark:text-white/35">
{getStockMetaLine(item)}
</p>`;
  const updated = text.replace(removeLabelRegex, replacement);
  if (updated === text) {
    throw new Error("Could not replace Available stock label in remove/trash modal.");
  }
  text = updated;
  changed = true;
}
fs.writeFileSync(file, text, "utf8");
console.log(changed ? "Stock meta UI patched safely." : "No changes needed. Stock meta UI already patched.");
console.log("Backup created:");
console.log(backup);
