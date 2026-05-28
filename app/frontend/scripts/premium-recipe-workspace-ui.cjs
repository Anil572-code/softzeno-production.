const fs = require("fs");
const path = require("path");
const filePath = path.join(process.cwd(), "src", "app", "inventory", "page.tsx");
if (!fs.existsSync(filePath)) {
  throw new Error("Cannot find src/app/inventory/page.tsx");
}
let text = fs.readFileSync(filePath, "utf8");
const backupDir = path.join(process.cwd(), "backup-inventory");
fs.mkdirSync(backupDir, { recursive: true });
const backupPath = path.join(
  backupDir,
  `page.tsx.recipe-premium-workspace-ui.${new Date().toISOString().replace(/[:.]/g, "-")}.bak`
);
fs.writeFileSync(backupPath, text, "utf8");
const start = text.indexOf("function RecipeMappingEditorModal(");
const end = text.indexOf("function getInventoryViewMeta(view: InventoryView)");
if (start === -1) {
  throw new Error("Cannot find RecipeMappingEditorModal. Your file may not have the full recipe modal yet.");
}
if (end === -1) {
  throw new Error("Cannot find getInventoryViewMeta boundary.");
}
if (end <= start) {
  throw new Error("Invalid file structure around RecipeMappingEditorModal.");
}
const modal = `function RecipeMappingEditorModal({
 menuItems,
 items,
 units,
 form,
 rows,
 saving,
 canSave,
 isEditMode,
 onClose,
 onSave,
 onMenuChange,
 onUpdateRow,
 onAddRow,
 onRemoveRow,
}: {
 menuItems: RecipeMenuItem[];
 items: InventoryItem[];
 units: InventoryUnit[];
 form: RecipeFormState;
 rows: RecipeIngredientDraftRow[];
 saving: boolean;
 canSave: boolean;
 isEditMode: boolean;
 onClose: () => void;
 onSave: () => void;
 onMenuChange: (menuItemId: string) => void;
 onUpdateRow: (clientId: string, patch: Partial<RecipeIngredientDraftRow>) => void;
 onAddRow: () => void;
 onRemoveRow: (clientId: string) => void;
}) {
 const selectedMenuItem = menuItems.find((item) => item.id === form.menuItemId);
 const activeUnits = units.filter((unit) => unit.isActive);
 const activeItems = items.filter((item) => item.isActive && !item.isTrashed);
 const totalCost = rows.reduce((sum, row) => {
 const inventoryItem = activeItems.find((item) => item.id === row.inventoryItemId);
 const qty = Number(row.quantity || 0);
 const waste = Number(row.wastePercent || 0);
 const cost = Number(inventoryItem?.costPrice || 0);
 return sum + qty * (1 + waste / 100) * cost;
 }, 0);
 const sellingPrice = Number(selectedMenuItem?.price || 0);
 const margin = sellingPrice - totalCost;
 const marginPercent = sellingPrice > 0 ? (margin / sellingPrice) * 100 : 0;
 if (typeof document === "undefined") return null;
 return createPortal(
 <div className="fixed inset-0 z-[2147483647] bg-[#050509]/90 p-3 backdrop-blur-xl">
 <div className="flex h-full min-h-0 flex-col overflow-hidden rounded-[30px] border border-white/[0.08] bg-[#090a10] shadow-[0_40px_140px_rgba(0,0,0,0.82)]">
 <header className="shrink-0 border-b border-white/[0.08] bg-[#0f1018]/95 px-5 py-4">
 <div className="flex items-center justify-between gap-4">
 <div className="min-w-0">
 <p className="text-[10px] font-black uppercase tracking-[0.3em] text-purple-300">
 Recipe Control
 </p>
 <h2 className="mt-1 text-xl font-black text-white">
 {isEditMode ? "Edit Recipe Mapping" : "Add Recipe Mapping"}
 </h2>
 <p className="mt-1 text-sm font-semibold text-slate-400">
 Map one menu item with all raw ingredients deducted after POS billing.
 </p>
 </div>
 <div className="flex shrink-0 items-center gap-2">
 <button
 type="button"
 onClick={onClose}
 className="h-10 rounded-xl border border-white/[0.08] bg-white/[0.04] px-4 text-sm font-black text-slate-300 transition hover:bg-white/[0.07]"
 >
 Cancel
 </button>
 <button
 type="button"
 disabled={!canSave || saving}
 onClick={onSave}
 className="h-10 rounded-xl border border-violet-400/25 bg-violet-500/20 px-5 text-sm font-black text-violet-100 transition hover:bg-violet-500/28 disabled:cursor-not-allowed disabled:opacity-40"
 >
 {saving ? "Saving..." : isEditMode ? "Update Mapping" : "Save Mapping"}
 </button>
 <button
 type="button"
 onClick={onClose}
 className="grid h-10 w-10 place-items-center rounded-xl border border-white/[0.08] bg-white/[0.04] text-slate-400 transition hover:border-rose-400/30 hover:bg-rose-500/10 hover:text-rose-300"
 >
 <X className="h-5 w-5" />
 </button>
 </div>
 </div>
 <div className="mt-4 grid gap-3 xl:grid-cols-[minmax(360px,520px)_1fr_auto]">
 <label className="block">
 <span className="text-[10px] font-black uppercase tracking-[0.2em] text-slate-400">
 Menu Item
 </span>
 <select
 value={form.menuItemId}
 onChange={(event) => onMenuChange(event.target.value)}
 className="mt-2 h-11 w-full appearance-none rounded-2xl border border-white/[0.08] bg-white/[0.06] px-4 text-sm font-black text-white outline-none transition focus:border-violet-400/50 focus:bg-white/[0.08] focus:ring-2 focus:ring-violet-500/10"
 >
 <option value="">Select menu item</option>
 {menuItems
 .filter((item) => item.isAvailable !== false && item.showInPOS !== false)
 .map((item) => (
 <option key={item.id} value={item.id}>
 {item.name} - {item.category?.name || "Menu"} - Rs. {toNumber(item.price)}
 </option>
 ))}
 </select>
 </label>
 <div className="grid grid-cols-2 gap-2 lg:grid-cols-4">
 <div className="rounded-2xl border border-white/[0.08] bg-white/[0.045] px-4 py-3">
 <p className="text-[10px] font-black uppercase tracking-[0.18em] text-slate-500">Selling</p>
 <p className="mt-1 text-base font-black text-white">{formatMoney(sellingPrice)}</p>
 </div>
 <div className="rounded-2xl border border-white/[0.08] bg-white/[0.045] px-4 py-3">
 <p className="text-[10px] font-black uppercase tracking-[0.18em] text-slate-500">Raw Cost</p>
 <p className="mt-1 text-base font-black text-white">{formatMoney(totalCost)}</p>
 </div>
 <div className="rounded-2xl border border-white/[0.08] bg-white/[0.045] px-4 py-3">
 <p className="text-[10px] font-black uppercase tracking-[0.18em] text-slate-500">Margin</p>
 <p className="mt-1 text-base font-black text-white">{formatMoney(margin)}</p>
 </div>
 <div className="rounded-2xl border border-white/[0.08] bg-white/[0.045] px-4 py-3">
 <p className="text-[10px] font-black uppercase tracking-[0.18em] text-slate-500">Margin %</p>
 <p className="mt-1 text-base font-black text-white">{marginPercent.toFixed(1)}%</p>
 </div>
 </div>
 <div className="flex items-end">
 <button
 type="button"
 onClick={onAddRow}
 className="inline-flex h-11 items-center gap-2 rounded-2xl border border-violet-400/25 bg-violet-500/20 px-5 text-sm font-black text-violet-100 transition hover:bg-violet-500/28"
 >
 <Plus className="h-4 w-4" />
 Add Ingredient
 </button>
 </div>
 </div>
 </header>
 <main className="min-h-0 flex-1 overflow-auto p-5">
 <div className="overflow-hidden rounded-[24px] border border-white/[0.08] bg-white/[0.025]">
 <div className="grid grid-cols-[56px_2fr_130px_150px_120px_150px_78px] gap-3 border-b border-white/[0.08] bg-white/[0.045] px-4 py-3 text-[10px] font-black uppercase tracking-[0.18em] text-slate-500">
 <div>#</div>
 <div>Ingredient</div>
 <div>Qty / Sale</div>
 <div>Unit</div>
 <div>Waste %</div>
 <div>Line Cost</div>
 <div className="text-right">Action</div>
 </div>
 <div className="divide-y divide-white/[0.07]">
 {rows.map((row, index) => {
 const selectedInventoryItem = activeItems.find((item) => item.id === row.inventoryItemId);
 const qty = Number(row.quantity || 0);
 const waste = Number(row.wastePercent || 0);
 const unitCost = Number(selectedInventoryItem?.costPrice || 0);
 const lineCost = qty * (1 + waste / 100) * unitCost;
 return (
 <div
 key={row.clientId}
 className="grid grid-cols-[56px_2fr_130px_150px_120px_150px_78px] items-center gap-3 px-4 py-3 transition hover:bg-white/[0.035]"
 >
 <div className="grid h-10 place-items-center rounded-xl border border-white/[0.08] bg-white/[0.045] text-xs font-black text-slate-300">
 {index + 1}
 </div>
 <div className="min-w-0">
 <select
 value={row.inventoryItemId}
 onChange={(event) => {
 const inventoryItemId = event.target.value;
 const item = activeItems.find((current) => current.id === inventoryItemId);
 onUpdateRow(row.clientId, {
 inventoryItemId,
 unit: item?.unit || row.unit || "kg",
 });
 }}
 className="h-10 w-full appearance-none rounded-xl border border-white/[0.08] bg-white/[0.06] px-3 text-sm font-black text-white outline-none transition focus:border-violet-400/50 focus:bg-white/[0.08] focus:ring-2 focus:ring-violet-500/10"
 >
 <option value="">Select raw inventory item</option>
 {activeItems.map((item) => (
 <option key={item.id} value={item.id}>
 {item.name} - {item.section} - Stock {formatQty(item.currentStock)} {item.unit}
 </option>
 ))}
 </select>
 {selectedInventoryItem ? (
 <p className="mt-1 truncate text-[11px] font-bold text-slate-500">
 Stock {formatQty(selectedInventoryItem.currentStock)} {selectedInventoryItem.unit} · Cost {formatMoney(selectedInventoryItem.costPrice)} / {selectedInventoryItem.unit}
 </p>
 ) : null}
 </div>
 <input
 type="number"
 value={row.quantity}
 onChange={(event) => onUpdateRow(row.clientId, { quantity: event.target.value })}
 placeholder="0.25"
 className="h-10 rounded-xl border border-white/[0.08] bg-white/[0.06] px-3 text-sm font-black text-white outline-none transition placeholder:text-white/28 focus:border-violet-400/50 focus:bg-white/[0.08] focus:ring-2 focus:ring-violet-500/10"
 />
 <select
 value={row.unit}
 onChange={(event) => onUpdateRow(row.clientId, { unit: event.target.value })}
 className="h-10 rounded-xl border border-white/[0.08] bg-white/[0.06] px-3 text-sm font-black text-white outline-none transition focus:border-violet-400/50 focus:bg-white/[0.08] focus:ring-2 focus:ring-violet-500/10"
 >
 {activeUnits.map((unit) => (
 <option key={unit.id || unit.value} value={unit.value}>
 {unit.name} ({unit.value})
 </option>
 ))}
 </select>
 <input
 type="number"
 value={row.wastePercent}
 onChange={(event) => onUpdateRow(row.clientId, { wastePercent: event.target.value })}
 placeholder="0"
 className="h-10 rounded-xl border border-white/[0.08] bg-white/[0.06] px-3 text-sm font-black text-white outline-none transition placeholder:text-white/28 focus:border-violet-400/50 focus:bg-white/[0.08] focus:ring-2 focus:ring-violet-500/10"
 />
 <div className="rounded-xl border border-white/[0.08] bg-white/[0.045] px-3 py-2">
 <p className="text-[10px] font-black uppercase tracking-[0.16em] text-slate-500">Cost</p>
 <p className="text-sm font-black text-white">{formatMoney(lineCost)}</p>
 </div>
 <button
 type="button"
 onClick={() => onRemoveRow(row.clientId)}
 className="ml-auto inline-flex h-10 w-10 items-center justify-center rounded-xl border border-rose-400/20 bg-rose-500/10 text-rose-200 transition hover:bg-rose-500/15"
 >
 <Trash2 className="h-4 w-4" />
 </button>
 </div>
 );
 })}
 </div>
 </div>
 </main>
 </div>
 </div>,
 document.body,
 );
}
`;
text = text.slice(0, start) + modal + text.slice(end);
const modalCount = (text.match(/function RecipeMappingEditorModal\(/g) || []).length;
if (modalCount !== 1) {
  throw new Error(`Expected exactly 1 RecipeMappingEditorModal, found ${modalCount}`);
}
const sectionStart = text.indexOf("function RecipeMappingEditorModal(");
const sectionEnd = text.indexOf("function getInventoryViewMeta(view: InventoryView)");
const section = text.slice(sectionStart, sectionEnd);
const propBlockCount = (
  section.match(/}\s*:\s*\{\s*menuItems\s*:\s*RecipeMenuItem\[\]\s*;/g) || []
).length;
if (propBlockCount !== 1) {
  throw new Error(`Expected exactly 1 valid RecipeMappingEditorModal prop block, found ${propBlockCount}.`);
}
fs.writeFileSync(filePath, text, "utf8");
console.log("");
console.log("DONE: Applied premium compact recipe mapping workspace.");
console.log("Backup:");
console.log(backupPath);


