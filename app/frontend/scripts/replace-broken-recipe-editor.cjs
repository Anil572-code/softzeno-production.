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
  `page.tsx.replace-broken-recipe-editor.${new Date().toISOString().replace(/[:.]/g, "-")}.bak`
);
fs.writeFileSync(backupPath, text, "utf8");
const start = text.indexOf("function RecipeMappingEditorModal(");
const end = text.indexOf("function getInventoryViewMeta(view: InventoryView)");
if (start === -1) {
  throw new Error("Cannot find function RecipeMappingEditorModal.");
}
if (end === -1) {
  throw new Error("Cannot find function getInventoryViewMeta.");
}
if (end <= start) {
  throw new Error("Invalid file structure: getInventoryViewMeta appears before RecipeMappingEditorModal.");
}
const replacement = `function RecipeMappingEditorModal({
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
 <div className="fixed inset-0 z-[2147483647] bg-slate-950/80 p-3 backdrop-blur-xl">
 <div className="flex h-full min-h-0 overflow-hidden rounded-[28px] border border-slate-200 bg-white shadow-[0_30px_120px_rgba(15,23,42,0.28)] dark:border-white/[0.08] dark:bg-[#0d0d14] dark:shadow-[0_30px_120px_rgba(0,0,0,0.75)]">
 <aside className="flex w-[360px] shrink-0 flex-col border-r border-slate-200 bg-slate-50/90 p-5 dark:border-white/[0.07] dark:bg-white/[0.035]">
 <div className="flex items-start justify-between gap-3">
 <div>
 <p className="text-[10px] font-black uppercase tracking-[0.28em] text-purple-500 dark:text-purple-300">
 SoftZeno Inventory
 </p>
 <h2 className="mt-2 text-xl font-black text-slate-950 dark:text-white">
 {isEditMode ? "Edit Recipe Mapping" : "Add Recipe Mapping"}
 </h2>
 <p className="mt-1 text-sm font-semibold leading-6 text-slate-500 dark:text-slate-400">
 Build one menu recipe using all raw ingredients deducted after POS billing.
 </p>
 </div>
 <button
 type="button"
 onClick={onClose}
 className="grid h-10 w-10 place-items-center rounded-xl border border-slate-200 bg-white text-slate-500 transition hover:border-rose-300 hover:bg-rose-50 hover:text-rose-600 dark:border-white/[0.08] dark:bg-white/[0.04] dark:text-slate-400 dark:hover:border-rose-400/30 dark:hover:bg-rose-500/10 dark:hover:text-rose-300"
 >
 <X className="h-5 w-5" />
 </button>
 </div>
 <div className="mt-6 space-y-4">
 <SelectField label="Menu Item" value={form.menuItemId} onChange={onMenuChange}>
 <option value="">Select menu item</option>
 {menuItems
 .filter((item) => item.isAvailable !== false && item.showInPOS !== false)
 .map((item) => (
 <option key={item.id} value={item.id}>
 {item.name} - {item.category?.name || "Menu"} - Rs. {toNumber(item.price)}
 </option>
 ))}
 </SelectField>
 <div className="rounded-2xl border border-violet-200 bg-violet-50 p-4 dark:border-violet-400/20 dark:bg-violet-500/10">
 <p className="text-[10px] font-black uppercase tracking-[0.22em] text-violet-500 dark:text-violet-300">
 Recipe Costing
 </p>
 <div className="mt-4 grid grid-cols-2 gap-3">
 <div className="rounded-xl border border-violet-200 bg-white p-3 dark:border-white/[0.08] dark:bg-black/20">
 <p className="text-[10px] font-black uppercase tracking-[0.18em] text-slate-400">Selling</p>
 <p className="mt-1 text-base font-black text-slate-950 dark:text-white">{formatMoney(sellingPrice)}</p>
 </div>
 <div className="rounded-xl border border-violet-200 bg-white p-3 dark:border-white/[0.08] dark:bg-black/20">
 <p className="text-[10px] font-black uppercase tracking-[0.18em] text-slate-400">Raw Cost</p>
 <p className="mt-1 text-base font-black text-slate-950 dark:text-white">{formatMoney(totalCost)}</p>
 </div>
 <div className="rounded-xl border border-violet-200 bg-white p-3 dark:border-white/[0.08] dark:bg-black/20">
 <p className="text-[10px] font-black uppercase tracking-[0.18em] text-slate-400">Margin</p>
 <p className="mt-1 text-base font-black text-slate-950 dark:text-white">{formatMoney(margin)}</p>
 </div>
 <div className="rounded-xl border border-violet-200 bg-white p-3 dark:border-white/[0.08] dark:bg-black/20">
 <p className="text-[10px] font-black uppercase tracking-[0.18em] text-slate-400">Margin %</p>
 <p className="mt-1 text-base font-black text-slate-950 dark:text-white">{marginPercent.toFixed(1)}%</p>
 </div>
 </div>
 </div>
 <div className="rounded-2xl border border-slate-200 bg-white p-4 dark:border-white/[0.08] dark:bg-white/[0.04]">
 <p className="text-[10px] font-black uppercase tracking-[0.22em] text-slate-500 dark:text-slate-400">
 Deduction Flow
 </p>
 <div className="mt-3 space-y-2 text-xs font-bold leading-5 text-slate-500 dark:text-slate-400">
 <p>1. POS places item → draft stock reservation.</p>
 <p>2. Item cancelled → reservation released.</p>
 <p>3. Bill finalized → stock deducted from kitchen/bar.</p>
 </div>
 </div>
 </div>
 <div className="mt-auto border-t border-slate-200 pt-4 dark:border-white/[0.07]">
 <div className="grid grid-cols-2 gap-2">
 <button
 type="button"
 onClick={onClose}
 className="h-11 rounded-xl border border-slate-200 bg-white text-sm font-black text-slate-600 transition hover:bg-slate-100 dark:border-white/[0.08] dark:bg-white/[0.04] dark:text-slate-300 dark:hover:bg-white/[0.07]"
 >
 Cancel
 </button>
 <button
 type="button"
 disabled={!canSave || saving}
 onClick={onSave}
 className="h-11 rounded-xl border border-violet-300 bg-violet-600 text-sm font-black text-white shadow-sm shadow-violet-300/35 transition hover:bg-violet-700 disabled:cursor-not-allowed disabled:opacity-40 dark:border-violet-400/20 dark:bg-violet-500/20 dark:text-violet-100 dark:shadow-none dark:hover:bg-violet-500/28"
 >
 {saving ? "Saving..." : isEditMode ? "Update Mapping" : "Save Mapping"}
 </button>
 </div>
 </div>
 </aside>
 <section className="flex min-w-0 flex-1 flex-col">
 <div className="flex items-center justify-between gap-4 border-b border-slate-200 bg-white px-6 py-4 dark:border-white/[0.07] dark:bg-[#111118]">
 <div>
 <p className="text-[10px] font-black uppercase tracking-[0.24em] text-slate-500 dark:text-slate-400">
 Ingredients Used Per Sale
 </p>
 <h3 className="mt-1 text-lg font-black text-slate-950 dark:text-white">
 {selectedMenuItem ? selectedMenuItem.name : "Select a menu item"}
 </h3>
 </div>
 <button
 type="button"
 onClick={onAddRow}
 className="inline-flex h-10 items-center gap-2 rounded-xl border border-violet-300 bg-violet-600 px-4 text-xs font-black text-white shadow-sm shadow-violet-300/35 transition hover:bg-violet-700 dark:border-violet-400/20 dark:bg-violet-500/15 dark:text-violet-100 dark:shadow-none dark:hover:bg-violet-500/22"
 >
 <Plus className="h-4 w-4" />
 Add Ingredient
 </button>
 </div>
 <div className="min-h-0 flex-1 overflow-auto p-5">
 <div className="min-w-[980px] overflow-hidden rounded-2xl border border-slate-200 bg-white dark:border-white/[0.08] dark:bg-white/[0.025]">
 <div className="grid grid-cols-[54px_1.8fr_150px_150px_130px_160px_90px] gap-3 border-b border-slate-200 bg-slate-50 px-4 py-3 text-[10px] font-black uppercase tracking-[0.18em] text-slate-500 dark:border-white/[0.07] dark:bg-white/[0.04] dark:text-slate-400">
 <div>#</div>
 <div>Ingredient</div>
 <div>Qty / Sale</div>
 <div>Unit</div>
 <div>Waste %</div>
 <div>Line Cost</div>
 <div className="text-right">Action</div>
 </div>
 <div className="divide-y divide-slate-200 dark:divide-white/[0.07]">
 {rows.map((row, index) => {
 const selectedInventoryItem = activeItems.find((item) => item.id === row.inventoryItemId);
 const qty = Number(row.quantity || 0);
 const waste = Number(row.wastePercent || 0);
 const unitCost = Number(selectedInventoryItem?.costPrice || 0);
 const lineCost = qty * (1 + waste / 100) * unitCost;
 return (
 <div
 key={row.clientId}
 className="grid grid-cols-[54px_1.8fr_150px_150px_130px_160px_90px] items-start gap-3 px-4 py-3 hover:bg-slate-50/80 dark:hover:bg-white/[0.035]"
 >
 <div className="grid h-10 place-items-center rounded-xl border border-slate-200 bg-slate-50 text-xs font-black text-slate-500 dark:border-white/[0.08] dark:bg-white/[0.04] dark:text-slate-300">
 {index + 1}
 </div>
 <div>
 <SelectField
 label="Inventory Ingredient"
 value={row.inventoryItemId}
 onChange={(inventoryItemId) => {
 const item = activeItems.find((current) => current.id === inventoryItemId);
 onUpdateRow(row.clientId, {
 inventoryItemId,
 unit: item?.unit || row.unit || "kg",
 });
 }}
 >
 <option value="">Select raw inventory item</option>
 {activeItems.map((item) => (
 <option key={item.id} value={item.id}>
 {item.name} - {item.section} - Stock {formatQty(item.currentStock)} {item.unit}
 </option>
 ))}
 </SelectField>
 {selectedInventoryItem ? (
 <p className="mt-2 truncate text-[11px] font-bold text-slate-500 dark:text-slate-400">
 Stock {formatQty(selectedInventoryItem.currentStock)} {selectedInventoryItem.unit} · Cost {formatMoney(selectedInventoryItem.costPrice)} / {selectedInventoryItem.unit}
 </p>
 ) : null}
 </div>
 <Field
 label="Qty"
 type="number"
 value={row.quantity}
 onChange={(quantity) => onUpdateRow(row.clientId, { quantity })}
 placeholder="0.25"
 />
 <SelectField
 label="Unit"
 value={row.unit}
 onChange={(unit) => onUpdateRow(row.clientId, { unit })}
 >
 {activeUnits.map((unit) => (
 <option key={unit.id || unit.value} value={unit.value}>
 {unit.name} ({unit.value})
 </option>
 ))}
 </SelectField>
 <Field
 label="Waste"
 type="number"
 value={row.wastePercent}
 onChange={(wastePercent) => onUpdateRow(row.clientId, { wastePercent })}
 placeholder="0"
 />
 <div className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 dark:border-white/[0.08] dark:bg-white/[0.04]">
 <p className="text-[10px] font-black uppercase tracking-[0.16em] text-slate-400">Cost</p>
 <p className="mt-1 text-sm font-black text-slate-950 dark:text-white">{formatMoney(lineCost)}</p>
 </div>
 <div className="flex justify-end">
 <button
 type="button"
 onClick={() => onRemoveRow(row.clientId)}
 className="inline-flex h-10 w-10 items-center justify-center rounded-xl border border-rose-200 bg-rose-50 text-rose-600 transition hover:bg-rose-100 dark:border-rose-400/20 dark:bg-rose-500/10 dark:text-rose-200 dark:hover:bg-rose-500/15"
 >
 <Trash2 className="h-4 w-4" />
 </button>
 </div>
 </div>
 );
 })}
 </div>
 </div>
 </div>
 </section>
 </div>
 </div>,
 document.body,
 );
}
`;
text = text.slice(0, start) + replacement + text.slice(end);
const functionCount = (text.match(/function RecipeMappingEditorModal\(/g) || []).length;
if (functionCount !== 1) {
  throw new Error(`Expected 1 RecipeMappingEditorModal, found ${functionCount}`);
}
if (text.includes("\n}: {\n menuItems: RecipeMenuItem[];")) {
  throw new Error("Broken duplicated prop block still exists.");
}
fs.writeFileSync(filePath, text, "utf8");
console.log("");
console.log("DONE: Replaced entire broken RecipeMappingEditorModal block.");
console.log("Backup:");
console.log(backupPath);
