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
  `page.tsx.fix-recipe-ui-from-current.${new Date().toISOString().replace(/[:.]/g, "-")}.bak`
);
fs.writeFileSync(backupPath, text, "utf8");
function replaceBlockByFunction(name, replacement) {
  const start = text.indexOf(`function ${name}(`);
  if (start === -1) return false;
  const open = text.indexOf("{", start);
  let depth = 0;
  let end = open;
  for (; end < text.length; end++) {
    const ch = text[end];
    if (ch === "{") depth++;
    if (ch === "}") depth--;
    if (depth === 0) {
      end++;
      break;
    }
  }
  text = text.slice(0, start) + replacement + text.slice(end);
  return true;
}
function replaceAsyncFunction(name, replacement) {
  const start = text.indexOf(`async function ${name}(`);
  if (start === -1) throw new Error(`Cannot find async function ${name}`);
  const open = text.indexOf("{", start);
  let depth = 0;
  let end = open;
  for (; end < text.length; end++) {
    const ch = text[end];
    if (ch === "{") depth++;
    if (ch === "}") depth--;
    if (depth === 0) {
      end++;
      break;
    }
  }
  text = text.slice(0, start) + replacement + text.slice(end);
}
function mustReplace(label, search, replacement) {
  const before = text;
  text = text.replace(search, replacement);
  if (before === text) throw new Error(`Patch failed: ${label}`);
  console.log("OK:", label);
}
/**
 * 1. Add multi ingredient draft type.
 */
if (!text.includes("type RecipeIngredientDraftRow")) {
  mustReplace(
    "add RecipeIngredientDraftRow",
    /type RecipeFormState = \{\s*menuItemId: string;\s*inventoryItemId: string;\s*quantity: string;\s*unit: string;\s*wastePercent: string;\s*\};/,
    `type RecipeFormState = {
 menuItemId: string;
 inventoryItemId: string;
 quantity: string;
 unit: string;
 wastePercent: string;
};
type RecipeIngredientDraftRow = {
 clientId: string;
 id?: string;
 inventoryItemId: string;
 quantity: string;
 unit: string;
 wastePercent: string;
};
function createRecipeDraftClientId() {
 return "recipe-row-" + Date.now() + "-" + Math.random().toString(36).slice(2);
}
function createEmptyRecipeDraftRow(unit = "kg"): RecipeIngredientDraftRow {
 return {
 clientId: createRecipeDraftClientId(),
 inventoryItemId: "",
 quantity: "",
 unit,
 wastePercent: "0",
 };
}`
  );
}
/**
 * 2. Add multi ingredient state.
 */
if (!text.includes("const [recipeDraftRows, setRecipeDraftRows]")) {
  mustReplace(
    "add recipe draft state",
    /const \[recipeForm, setRecipeForm\] = useState<RecipeFormState>\(\{\s*menuItemId: "",\s*inventoryItemId: "",\s*quantity: "",\s*unit: "kg",\s*wastePercent: "0",\s*\}\);/,
    `const [recipeForm, setRecipeForm] = useState<RecipeFormState>({
 menuItemId: "",
 inventoryItemId: "",
 quantity: "",
 unit: "kg",
 wastePercent: "0",
 });
 const [recipeDraftRows, setRecipeDraftRows] = useState<RecipeIngredientDraftRow[]>(() => [
 createEmptyRecipeDraftRow(),
 ]);
 const [recipeEditingMenuItemId, setRecipeEditingMenuItemId] = useState<string | null>(null);`
  );
}
/**
 * 3. Replace recipe validation.
 */
mustReplace(
  "replace recipe validation",
  /const recipeFormDirty =\s*recipeForm\.menuItemId !== "" \|\|[\s\S]*?Number\(recipeForm\.wastePercent \|\| 0\) >= 0;/,
  `const recipeFormDirty =
 recipeForm.menuItemId !== "" ||
 recipeDraftRows.some(
 (row) =>
 row.inventoryItemId !== "" ||
 row.quantity.trim() !== "" ||
 row.unit.trim() !== "kg" ||
 Number(row.wastePercent || 0) !== 0,
 );
 const canSaveRecipeMapping =
 recipeForm.menuItemId !== "" &&
 recipeDraftRows.length > 0 &&
 recipeDraftRows.every(
 (row) =>
 row.inventoryItemId !== "" &&
 Number(row.quantity || 0) > 0 &&
 row.unit.trim().length > 0 &&
 Number(row.wastePercent || 0) >= 0,
 ) &&
 new Set(recipeDraftRows.map((row) => row.inventoryItemId)).size === recipeDraftRows.length;`
);
/**
 * 4. Add helper functions before createRecipeMapping.
 */
if (!text.includes("function openRecipeMappingModal(")) {
  mustReplace(
    "insert recipe helpers",
    "async function createRecipeMapping() {",
    `function resetRecipeMappingDraft() {
 setRecipeEditingMenuItemId(null);
 setRecipeForm({
 menuItemId: "",
 inventoryItemId: "",
 quantity: "",
 unit: "kg",
 wastePercent: "0",
 });
 setRecipeDraftRows([createEmptyRecipeDraftRow()]);
}
function loadRecipeDraftForMenu(menuItemId: string) {
 const existingRows = recipes.filter((recipe) => recipe.menuItemId === menuItemId);
 setRecipeForm({
 menuItemId,
 inventoryItemId: "",
 quantity: "",
 unit: "kg",
 wastePercent: "0",
 });
 setRecipeEditingMenuItemId(existingRows.length > 0 ? menuItemId : null);
 setRecipeDraftRows(
 existingRows.length > 0
 ? existingRows.map((recipe) => ({
 clientId: createRecipeDraftClientId(),
 id: recipe.id,
 inventoryItemId: recipe.inventoryItemId,
 quantity: String(recipe.quantity ?? ""),
 unit: recipe.unit || recipe.inventoryItem?.unit || "kg",
 wastePercent: String(recipe.wastePercent ?? "0"),
 }))
 : [createEmptyRecipeDraftRow()],
 );
}
function openRecipeMappingModal(menuItemId?: string) {
 clearMessages();
 if (menuItemId) {
 loadRecipeDraftForMenu(menuItemId);
 } else {
 resetRecipeMappingDraft();
 }
 setRecipeModal(true);
}
function closeRecipeMappingModal() {
 setRecipeModal(false);
 resetRecipeMappingDraft();
}
function changeRecipeMappingMenu(menuItemId: string) {
 if (!menuItemId) {
 resetRecipeMappingDraft();
 return;
 }
 loadRecipeDraftForMenu(menuItemId);
}
function updateRecipeDraftRow(clientId: string, patch: Partial<RecipeIngredientDraftRow>) {
 setRecipeDraftRows((current) =>
 current.map((row) =>
 row.clientId === clientId
 ? { ...row, ...patch }
 : row,
 ),
 );
}
function addRecipeDraftRow() {
 setRecipeDraftRows((current) => {
 const last = current[current.length - 1];
 if (last && (!last.inventoryItemId || Number(last.quantity || 0) <= 0)) {
 return current;
 }
 return [...current, createEmptyRecipeDraftRow(last?.unit || "kg")];
 });
}
function removeRecipeDraftRow(clientId: string) {
 setRecipeDraftRows((current) => {
 if (current.length <= 1) return [createEmptyRecipeDraftRow()];
 return current.filter((row) => row.clientId !== clientId);
 });
}
async function createRecipeMapping() {`
  );
}
/**
 * 5. Replace save logic.
 */
replaceAsyncFunction(
  "createRecipeMapping",
  `async function createRecipeMapping() {
 if (!canSaveRecipeMapping || saving) return;
 setSaving(true);
 clearMessages();
 try {
 if (!recipeForm.menuItemId) {
 throw new Error("Select a menu item first.");
 }
 const duplicateCheck = new Set(recipeDraftRows.map((row) => row.inventoryItemId));
 if (duplicateCheck.size !== recipeDraftRows.length) {
 throw new Error("Same ingredient cannot be added twice in one recipe.");
 }
 const existingForMenu = recipes.filter(
 (recipe) => recipe.menuItemId === recipeForm.menuItemId,
 );
 const keepIds = new Set(
 recipeDraftRows
 .map((row) => row.id)
 .filter((id): id is string => Boolean(id)),
 );
 for (const row of recipeDraftRows) {
 const payload = {
 quantity: Number(row.quantity),
 unit: row.unit,
 wastePercent: Number(row.wastePercent || 0),
 };
 if (row.id) {
 await apiRequest<InventoryRecipeIngredient>("/inventory/recipes/" + row.id, {
 method: "PATCH",
 body: JSON.stringify(payload),
 });
 } else {
 await apiRequest<InventoryRecipeIngredient>("/inventory/recipes", {
 method: "POST",
 body: JSON.stringify({
 menuItemId: recipeForm.menuItemId,
 inventoryItemId: row.inventoryItemId,
 ...payload,
 }),
 });
 }
 }
 if (recipeEditingMenuItemId) {
 const removedRows = existingForMenu.filter((recipe) => !keepIds.has(recipe.id));
 for (const removed of removedRows) {
 await apiRequest("/inventory/recipes/" + removed.id, {
 method: "DELETE",
 });
 }
 }
 const wasEditMode = Boolean(recipeEditingMenuItemId);
 closeRecipeMappingModal();
 setNotice(
 wasEditMode
 ? "Recipe mapping updated successfully."
 : "Recipe mapping saved successfully.",
 );
 await loadInventory();
 } catch (recipeError) {
 setError(getErrorMessage(recipeError));
 } finally {
 setSaving(false);
 }
}`
);
/**
 * 6. Replace RecipeMappingContent call.
 */
text = text.replace(
  /<RecipeMappingContent[\s\S]*?onDelete=\{\(id\) => void deleteRecipeMapping\(id\)\}\s*\/>/,
  `<RecipeMappingContent
 menuItems={menuItems}
 recipes={recipes}
 items={items.filter((item) => !item.isTrashed && item.isActive)}
 section={recipeSection}
 search={search}
 activeKpiFilter={activeKpiFilter}
 onCreate={() => openRecipeMappingModal()}
 onEditMapping={(menuItemId) => openRecipeMappingModal(menuItemId)}
 onDelete={(id) => void deleteRecipeMapping(id)}
 />`
);
/**
 * 7. Replace old recipe modal block.
 */
const recipeModalStart = text.indexOf("{recipeModal && (<Modal");
if (recipeModalStart === -1) throw new Error("Cannot find old recipe modal.");
const recipeModalEnd = text.indexOf("\n </main>);", recipeModalStart);
if (recipeModalEnd === -1) throw new Error("Cannot find end of old recipe modal.");
const recipeModalReplacement = `{recipeModal && (<RecipeMappingEditorModal
 menuItems={menuItems}
 items={items.filter((item) => !item.isTrashed && item.isActive)}
 units={effectiveInventoryUnits}
 form={recipeForm}
 rows={recipeDraftRows}
 saving={saving}
 canSave={canSaveRecipeMapping}
 isEditMode={Boolean(recipeEditingMenuItemId)}
 onClose={closeRecipeMappingModal}
 onSave={() => void createRecipeMapping()}
 onMenuChange={changeRecipeMappingMenu}
 onUpdateRow={updateRecipeDraftRow}
 onAddRow={addRecipeDraftRow}
 onRemoveRow={removeRecipeDraftRow}
 />)}`;
text = text.slice(0, recipeModalStart) + recipeModalReplacement + text.slice(recipeModalEnd);
/**
 * 8. Replace/insert RecipeMappingEditorModal before getInventoryViewMeta.
 */
replaceBlockByFunction("RecipeMappingEditorModal", "");
const metaStart = text.indexOf("function getInventoryViewMeta(view: InventoryView)");
if (metaStart === -1) throw new Error("Cannot find getInventoryViewMeta.");
const recipeEditorModal = `function RecipeMappingEditorModal({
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
 <div className="flex h-full min-h-0 flex-col overflow-hidden rounded-[28px] border border-white/[0.08] bg-[#090a10] shadow-[0_40px_140px_rgba(0,0,0,0.82)]">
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
 <button type="button" onClick={onClose} className="h-10 rounded-xl border border-white/[0.08] bg-white/[0.04] px-4 text-sm font-black text-slate-300 transition hover:bg-white/[0.07]">
 Cancel
 </button>
 <button type="button" disabled={!canSave || saving} onClick={onSave} className="h-10 rounded-xl border border-violet-400/25 bg-violet-500/20 px-5 text-sm font-black text-violet-100 transition hover:bg-violet-500/28 disabled:cursor-not-allowed disabled:opacity-40">
 {saving ? "Saving..." : isEditMode ? "Update Mapping" : "Save Mapping"}
 </button>
 <button type="button" onClick={onClose} className="grid h-10 w-10 place-items-center rounded-xl border border-white/[0.08] bg-white/[0.04] text-slate-400 transition hover:border-rose-400/30 hover:bg-rose-500/10 hover:text-rose-300">
 <X className="h-5 w-5" />
 </button>
 </div>
 </div>
 <div className="mt-4 grid items-end gap-3 xl:grid-cols-[minmax(360px,520px)_1fr_auto]">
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
 <div className="grid grid-cols-2 gap-2 lg:grid-cols-4">
 {[
 ["Selling", formatMoney(sellingPrice)],
 ["Raw Cost", formatMoney(totalCost)],
 ["Margin", formatMoney(margin)],
 ["Margin %", marginPercent.toFixed(1) + "%"],
 ].map(([label, value]) => (
 <div key={label} className="h-[58px] rounded-xl border border-white/[0.08] bg-white/[0.04] px-3 py-2">
 <p className="text-[9px] font-black uppercase tracking-[0.16em] text-slate-500">{label}</p>
 <p className="mt-1 text-sm font-black text-white">{value}</p>
 </div>
 ))}
 </div>
 <button type="button" onClick={onAddRow} className="inline-flex h-10 items-center gap-2 rounded-xl border border-violet-400/25 bg-violet-500/20 px-4 text-xs font-black text-violet-100 transition hover:bg-violet-500/28">
 <Plus className="h-4 w-4" />
 Add Ingredient
 </button>
 </div>
 </header>
 <main className="min-h-0 flex-1 overflow-auto p-5">
 <div className="overflow-hidden rounded-[22px] border border-white/[0.08] bg-white/[0.025]">
 <div className="grid grid-cols-[52px_2fr_128px_150px_118px_145px_72px] gap-3 border-b border-white/[0.08] bg-white/[0.04] px-4 py-3 text-[10px] font-black uppercase tracking-[0.18em] text-slate-500">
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
 <div key={row.clientId} className="grid grid-cols-[52px_2fr_128px_150px_118px_145px_72px] items-start gap-3 px-4 py-3 transition hover:bg-white/[0.035]">
 <div className="grid h-10 place-items-center rounded-xl border border-white/[0.08] bg-white/[0.04] text-xs font-black text-slate-300">
 {index + 1}
 </div>
 <div className="min-w-0">
 <SelectField label="Ingredient" value={row.inventoryItemId} onChange={(inventoryItemId) => {
 const item = activeItems.find((current) => current.id === inventoryItemId);
 onUpdateRow(row.clientId, {
 inventoryItemId,
 unit: item?.unit || row.unit || "kg",
 });
 }}>
 <option value="">Select raw inventory item</option>
 {activeItems.map((item) => (
 <option key={item.id} value={item.id}>
 {item.name} - {item.section} - Stock {formatQty(item.currentStock)} {item.unit}
 </option>
 ))}
 </SelectField>
 {selectedInventoryItem ? (
 <p className="mt-1 truncate text-[11px] font-bold text-slate-500">
 Stock {formatQty(selectedInventoryItem.currentStock)} {selectedInventoryItem.unit} · Cost {formatMoney(selectedInventoryItem.costPrice)} / {selectedInventoryItem.unit}
 </p>
 ) : null}
 </div>
 <input type="number" value={row.quantity} onChange={(event) => onUpdateRow(row.clientId, { quantity: event.target.value })} placeholder="0.25" className="mt-7 h-10 rounded-xl border border-white/[0.08] bg-white/[0.055] px-3 text-sm font-black text-white outline-none transition placeholder:text-white/28 focus:border-violet-400/50 focus:bg-white/[0.075] focus:ring-2 focus:ring-violet-500/10" />
 <SelectField label="Unit" value={row.unit} onChange={(unit) => onUpdateRow(row.clientId, { unit })}>
 {activeUnits.map((unit) => (
 <option key={unit.id || unit.value} value={unit.value}>
 {unit.name} ({unit.value})
 </option>
 ))}
 </SelectField>
 <input type="number" value={row.wastePercent} onChange={(event) => onUpdateRow(row.clientId, { wastePercent: event.target.value })} placeholder="0" className="mt-7 h-10 rounded-xl border border-white/[0.08] bg-white/[0.055] px-3 text-sm font-black text-white outline-none transition placeholder:text-white/28 focus:border-violet-400/50 focus:bg-white/[0.075] focus:ring-2 focus:ring-violet-500/10" />
 <div className="mt-7 h-10 rounded-xl border border-white/[0.08] bg-white/[0.04] px-3 py-1.5">
 <p className="text-[9px] font-black uppercase tracking-[0.14em] text-slate-500">Cost</p>
 <p className="text-sm font-black text-white">{formatMoney(lineCost)}</p>
 </div>
 <button type="button" onClick={() => onRemoveRow(row.clientId)} className="mt-7 ml-auto inline-flex h-10 w-10 items-center justify-center rounded-xl border border-rose-400/20 bg-rose-500/10 text-rose-200 transition hover:bg-rose-500/15">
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
text = text.slice(0, metaStart) + recipeEditorModal + text.slice(metaStart);
/**
 * 9. Safety.
 */
if ((text.match(/function RecipeMappingEditorModal\(/g) || []).length !== 1) {
 throw new Error("RecipeMappingEditorModal count is wrong.");
}
if (text.includes("value={recipeForm.inventoryItemId}")) {
 throw new Error("Old single-ingredient modal still exists.");
}
fs.writeFileSync(filePath, text, "utf8");
console.log("");
console.log("DONE: Recipe mapping fixed from current file.");
console.log("Backup:");
console.log(backupPath);
