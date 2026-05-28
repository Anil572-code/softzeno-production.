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
  `page.tsx.recipe-row-clean-final.${new Date().toISOString().replace(/[:.]/g, "-")}.bak`
);
fs.writeFileSync(backupPath, text, "utf8");
/**
 * Keep backend/data behavior correct:
 * - new row default unit = kg
 * - selecting ingredient forces ingredient unit
 */
text = text.replaceAll(
  `return [...current, createEmptyRecipeDraftRow(last?.unit || "kg")];`,
  `return [...current, createEmptyRecipeDraftRow("kg")];`
);
text = text.replaceAll(
  `unit: item?.unit || row.unit || "kg",`,
  `unit: item?.unit || "kg",`
);
const helperStart = text.indexOf("function RecipeInlineSearchSelect(");
const modalStart = text.indexOf("function RecipeMappingEditorModal(");
const metaStart = text.indexOf("function getInventoryViewMeta(view: InventoryView)");
const start = helperStart !== -1 ? helperStart : modalStart;
if (start === -1) throw new Error("Cannot find recipe modal/helper start.");
if (metaStart === -1) throw new Error("Cannot find getInventoryViewMeta.");
if (metaStart <= start) throw new Error("Invalid recipe modal boundary.");
const replacement = `function RecipeInlineSearchSelect({
 label,
 value,
 placeholder,
 options,
 onChange,
 compact = false,
}: {
 label?: string;
 value: string;
 placeholder: string;
 options: Array<{
 value: string;
 label: string;
 meta?: string;
 }>;
 onChange: (value: string) => void;
 compact?: boolean;
}) {
 const [open, setOpen] = useState(false);
 const [query, setQuery] = useState("");
 const selected = options.find((option) => option.value === value);
 const filteredOptions = options.filter((option) => {
 const keyword = query.trim().toLowerCase();
 if (!keyword) return true;
 return (
 option.label.toLowerCase().includes(keyword) ||
 option.meta?.toLowerCase().includes(keyword)
 );
 });
 return (
 <div className="relative" data-recipe-inline-select="true">
 {label ? (
 <p className="mb-1.5 text-[10px] font-black uppercase tracking-[0.18em] text-slate-500">
 {label}
 </p>
 ) : null}
 <button
 type="button"
 onClick={() => setOpen((current) => !current)}
 className={[
 "flex w-full items-center justify-between gap-2 rounded-xl border px-3 text-left text-sm font-black outline-none transition",
 compact ? "h-10" : "h-10",
 open
 ? "border-violet-400/45 bg-white/[0.075] ring-2 ring-violet-500/10"
 : "border-white/[0.08] bg-white/[0.05] hover:bg-white/[0.07]",
 ].join(" ")}
 >
 <span className={selected?.value ? "truncate text-white" : "truncate text-slate-500"}>
 {selected?.label || placeholder}
 </span>
 <ChevronDown
 className={[
 "h-4 w-4 shrink-0 text-slate-500 transition",
 open ? "rotate-180 text-violet-300" : "",
 ].join(" ")}
 />
 </button>
 {open ? (
 <div className="absolute left-0 top-[calc(100%+8px)] z-[2147483647] w-full min-w-[320px] overflow-hidden rounded-2xl border border-white/[0.08] bg-[#12131b] shadow-[0_24px_80px_rgba(0,0,0,0.65)]">
 <div className="border-b border-white/[0.08] p-2">
 <div className="flex h-10 items-center gap-2 rounded-xl border border-white/[0.08] bg-black/20 px-3">
 <Search className="h-4 w-4 text-slate-500" />
 <input
 autoFocus
 value={query}
 onChange={(event) => setQuery(event.target.value)}
 placeholder="Search..."
 className="h-full min-w-0 flex-1 bg-transparent text-sm font-bold text-white outline-none placeholder:text-slate-500"
 />
 </div>
 </div>
 <div className="max-h-64 overflow-y-auto p-2">
 {filteredOptions.length === 0 ? (
 <div className="px-3 py-4 text-center text-xs font-black text-slate-500">
 No result found
 </div>
 ) : (
 filteredOptions.map((option) => {
 const active = option.value === value;
 return (
 <button
 key={option.value || "__empty"}
 type="button"
 onClick={() => {
 onChange(option.value);
 setOpen(false);
 setQuery("");
 }}
 className={[
 "flex w-full items-center justify-between gap-3 rounded-xl px-3 py-2.5 text-left transition",
 active
 ? "bg-violet-600 text-white"
 : "text-slate-300 hover:bg-white/[0.06]",
 ].join(" ")}
 >
 <span className="min-w-0">
 <span className="block truncate text-sm font-black">
 {option.label}
 </span>
 {option.meta ? (
 <span
 className={[
 "mt-0.5 block truncate text-[11px] font-bold",
 active ? "text-violet-100" : "text-slate-500",
 ].join(" ")}
 >
 {option.meta}
 </span>
 ) : null}
 </span>
 {active ? <Check className="h-4 w-4 shrink-0" /> : null}
 </button>
 );
 })
 )}
 </div>
 </div>
 ) : null}
 </div>
 );
}
function RecipeReadOnlyUnit({
 unit,
}: {
 unit: string;
}) {
 return (
 <div className="flex h-10 items-center rounded-xl border border-white/[0.08] bg-white/[0.035] px-3 text-sm font-black text-slate-200">
 {unit || "kg"}
 </div>
 );
}
function RecipeMetricCard({
 label,
 value,
}: {
 label: string;
 value: string;
}) {
 return (
 <div className="flex h-11 flex-col justify-center rounded-xl border border-white/[0.08] bg-white/[0.035] px-3">
 <p className="text-[9px] font-black uppercase tracking-[0.16em] text-slate-500">
 {label}
 </p>
 <p className="mt-0.5 text-sm font-black text-white">
 {value}
 </p>
 </div>
 );
}
function RecipeMappingEditorModal({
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
 const activeItems = items.filter((item) => item.isActive && !item.isTrashed);
 const menuOptions = menuItems
 .filter((item) => item.isAvailable !== false && item.showInPOS !== false)
 .map((item) => ({
 value: item.id,
 label: item.name,
 meta: (item.category?.name || "Menu") + " · Rs. " + toNumber(item.price),
 }));
 const ingredientOptions = activeItems.map((item) => ({
 value: item.id,
 label: item.name,
 meta:
 item.section +
 " · Stock " +
 formatQty(item.currentStock) +
 " " +
 item.unit +
 " · Cost " +
 formatMoney(item.costPrice) +
 " / " +
 item.unit,
 }));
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
 <div
 className="flex h-full min-h-0 flex-col overflow-hidden rounded-[28px] border border-white/[0.08] bg-[#090a10] shadow-[0_40px_140px_rgba(0,0,0,0.82)]"
 onPointerDown={(event) => {
 const target = event.target as HTMLElement | null;
 if (target?.closest("[data-recipe-inline-select='true']")) return;
 }}
 >
 <header className="shrink-0 border-b border-white/[0.08] bg-[#101119]/95 px-5 py-4">
 <div className="flex items-start justify-between gap-4">
 <div className="min-w-0">
 <p className="text-[10px] font-black uppercase tracking-[0.28em] text-purple-300">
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
 <div className="mt-4 grid items-end gap-3 xl:grid-cols-[minmax(330px,430px)_minmax(520px,1fr)_auto]">
 <RecipeInlineSearchSelect
 label="Menu Item"
 value={form.menuItemId}
 placeholder="Select menu item"
 options={[{ value: "", label: "Select menu item" }, ...menuOptions]}
 onChange={onMenuChange}
 />
 <div className="grid grid-cols-4 gap-2">
 <RecipeMetricCard label="Selling" value={formatMoney(sellingPrice)} />
 <RecipeMetricCard label="Raw Cost" value={formatMoney(totalCost)} />
 <RecipeMetricCard label="Margin" value={formatMoney(margin)} />
 <RecipeMetricCard label="Margin %" value={marginPercent.toFixed(1) + "%"} />
 </div>
 <button
 type="button"
 onClick={onAddRow}
 className="inline-flex h-10 items-center gap-2 rounded-xl border border-violet-400/25 bg-violet-500/20 px-4 text-xs font-black text-violet-100 transition hover:bg-violet-500/28"
 >
 <Plus className="h-4 w-4" />
 Add Ingredient
 </button>
 </div>
 </header>
 <main className="min-h-0 flex-1 overflow-auto p-4">
 <div className="relative overflow-visible rounded-[22px] border border-white/[0.08] bg-white/[0.025]">
 <div className="grid grid-cols-[52px_minmax(480px,1fr)_120px_96px_105px_125px_64px] gap-3 border-b border-white/[0.08] bg-white/[0.04] px-4 py-3 text-[10px] font-black uppercase tracking-[0.18em] text-slate-500">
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
 className="grid grid-cols-[52px_minmax(480px,1fr)_120px_96px_105px_125px_64px] items-start gap-3 px-4 py-2.5 transition hover:bg-white/[0.035]"
 >
 <div className="grid h-10 place-items-center rounded-xl border border-white/[0.08] bg-white/[0.04] text-xs font-black text-slate-300">
 {index + 1}
 </div>
 <div className="min-w-0">
 <RecipeInlineSearchSelect
 value={row.inventoryItemId}
 placeholder="Select raw inventory item"
 compact
 options={[{ value: "", label: "Select raw inventory item" }, ...ingredientOptions]}
 onChange={(inventoryItemId) => {
 const item = activeItems.find((current) => current.id === inventoryItemId);
 onUpdateRow(row.clientId, {
 inventoryItemId,
 unit: item?.unit || "kg",
 });
 }}
 />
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
 className="h-10 rounded-xl border border-white/[0.08] bg-white/[0.055] px-3 text-sm font-black text-white outline-none transition placeholder:text-white/28 focus:border-violet-400/50 focus:bg-white/[0.075] focus:ring-2 focus:ring-violet-500/10"
 />
 <RecipeReadOnlyUnit unit={selectedInventoryItem?.unit || row.unit || "kg"} />
 <input
 type="number"
 value={row.wastePercent}
 onChange={(event) => onUpdateRow(row.clientId, { wastePercent: event.target.value })}
 placeholder="0"
 className="h-10 rounded-xl border border-white/[0.08] bg-white/[0.055] px-3 text-sm font-black text-white outline-none transition placeholder:text-white/28 focus:border-violet-400/50 focus:bg-white/[0.075] focus:ring-2 focus:ring-violet-500/10"
 />
 <div className="h-10 rounded-xl border border-white/[0.08] bg-white/[0.035] px-3 py-1.5">
 <p className="text-[9px] font-black uppercase tracking-[0.14em] text-slate-500">Cost</p>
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
text = text.slice(0, start) + replacement + text.slice(metaStart);
const sectionStart = text.indexOf("function RecipeMappingEditorModal(");
const sectionEnd = text.indexOf("function getInventoryViewMeta(view: InventoryView)");
const section = text.slice(sectionStart, sectionEnd);
if (section.includes("label>Ingredient") || section.includes("label>Unit")) {
 throw new Error("Repeated row labels still exist.");
}
if (section.includes("<PremiumCompactSelect") || section.includes('label="Unit" value={row.unit}')) {
 throw new Error("Editable unit dropdown still exists.");
}
if (!section.includes("RecipeReadOnlyUnit")) {
 throw new Error("Read-only unit was not added.");
}
if (!section.includes("grid-cols-[52px_minmax(480px,1fr)_120px_96px_105px_125px_64px]")) {
 throw new Error("Final balanced row grid was not applied.");
}
fs.writeFileSync(filePath, text, "utf8");
console.log("");
console.log("DONE: Recipe modal row UI cleaned: no repeated labels, no unit dropdown, balanced columns.");
console.log("Backup:");
console.log(backupPath);
