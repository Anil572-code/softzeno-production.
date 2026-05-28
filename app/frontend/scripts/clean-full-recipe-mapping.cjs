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
  `page.tsx.clean-full-recipe-mapping.${new Date().toISOString().replace(/[:.]/g, "-")}.bak`
);
fs.writeFileSync(backupPath, text, "utf8");
function mustReplace(label, search, replacement) {
  const before = text;
  text = text.replace(search, replacement);
  if (before === text) {
    throw new Error(`Patch failed: ${label}`);
  }
  console.log(`OK: ${label}`);
}
function replaceAsyncFunction(functionName, replacement) {
  const start = text.indexOf(`async function ${functionName}(`);
  if (start === -1) throw new Error(`Cannot find async function ${functionName}`);
  const openBrace = text.indexOf("{", start);
  let depth = 0;
  let end = openBrace;
  for (; end < text.length; end++) {
    const char = text[end];
    if (char === "{") depth++;
    if (char === "}") depth--;
    if (depth === 0) {
      end++;
      break;
    }
  }
  text = text.slice(0, start) + replacement + text.slice(end);
}
/**
 * 1. Add multi ingredient draft type.
 */
if (!text.includes("type RecipeIngredientDraftRow")) {
  mustReplace(
    "add RecipeIngredientDraftRow type",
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
    "add recipeDraftRows state",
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
 * 3. Replace recipe dirty/save validation.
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
 * 4. Add recipe modal helper functions.
 */
if (!text.includes("function openRecipeMappingModal(")) {
  mustReplace(
    "insert recipe mapping helpers",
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
function updateRecipeDraftRow(
 clientId: string,
 patch: Partial<RecipeIngredientDraftRow>,
) {
 setRecipeDraftRows((current) =>
 current.map((row) =>
 row.clientId === clientId
 ? {
 ...row,
 ...patch,
 }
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
 if (current.length <= 1) {
 return [createEmptyRecipeDraftRow()];
 }
 return current.filter((row) => row.clientId !== clientId);
 });
}
async function createRecipeMapping() {`
  );
}
/**
 * 5. Replace single-row save with full create/update/delete save.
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
 * 6. Replace add mapping button action.
 */
text = text.replaceAll(
  "onAddRecipeMapping={() => setRecipeModal(true)}",
  "onAddRecipeMapping={() => openRecipeMappingModal()}"
);
/**
 * 7. Replace RecipeMappingContent call props.
 */
mustReplace(
  "replace RecipeMappingContent props",
  /<RecipeMappingContent\s+menuItems=\{menuItems\}\s+recipes=\{recipes\}\s+items=\{items\.filter\(\(item\) => !item\.isTrashed && item\.isActive\)\}\s+section=\{recipeSection\}\s+setSection=\{setRecipeSection\}\s+form=\{recipeForm\}\s+setForm=\{setRecipeForm\}\s+saving=\{saving\}\s+search=\{search\}\s+activeKpiFilter=\{activeKpiFilter\}\s+onCreate=\{\(\) => void createRecipeMapping\(\)\}\s*onDelete=\{\(id\) => void deleteRecipeMapping\(id\)\}\s+\/>/,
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
 * 8. Replace old recipe modal block.
 */
const modalStart = text.indexOf("{recipeModal && (<Modal");
const mainClose = text.indexOf("\n </main>);", modalStart);
if (modalStart === -1 || mainClose === -1) {
  throw new Error("Could not find old recipe modal block.");
}
const newRecipeModal = `{recipeModal && (<RecipeMappingEditorModal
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
text = text.slice(0, modalStart) + newRecipeModal + text.slice(mainClose);
/**
 * 9. Insert full-screen editor before getInventoryViewMeta.
 */
if (!text.includes("function RecipeMappingEditorModal(")) {
  mustReplace(
    "insert RecipeMappingEditorModal",
    "function getInventoryViewMeta(view: InventoryView) {",
    `function RecipeMappingEditorModal({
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
 <Info label="Selling" value={formatMoney(sellingPrice)} />
 <Info label="Raw Cost" value={formatMoney(totalCost)} />
 <Info label="Margin" value={formatMoney(margin)} />
 <Info label="Margin %" value={marginPercent.toFixed(1) + "%"} />
 </div>
 </div>
 <div className="rounded-2xl border border-slate-200 bg-white p-4 dark:border-white/[0.08] dark:bg-white/[0.04]">
 <p className="text-[10px] font-black uppercase tracking-[0.22em] text-slate-500 dark:text-slate-400">
 Deduction Flow
 </p>
 <div className="mt-3 space-y-2 text-xs font-bold leading-5 text-slate-500 dark:text-slate-400">
 <p>1. POS places item - draft stock reservation.</p>
 <p>2. Item cancelled - reservation released.</p>
 <p>3. Bill finalized - stock deducted from kitchen/bar.</p>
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
function getInventoryViewMeta(view: InventoryView) {`
  );
}
/**
 * 10. Replace RecipeMappingContent with clean full-mapping aware version.
 */
const recipeContentStart = text.indexOf("function RecipeMappingContent(");
if (recipeContentStart === -1) {
  throw new Error("Cannot find RecipeMappingContent.");
}
const cleanRecipeContent = `function RecipeMappingContent({
 menuItems,
 recipes,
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
 const keyword = search.trim().toLowerCase();
 const mappedMenuIds = useMemo(
 () => new Set(recipes.map((recipe) => recipe.menuItemId)),
 [recipes],
 );
 const unmappedMenuItems = useMemo(() => {
 return menuItems.filter((menuItem) => {
 if (mappedMenuIds.has(menuItem.id)) return false;
 if (!keyword) return true;
 return (
 menuItem.name.toLowerCase().includes(keyword) ||
 menuItem.category?.name?.toLowerCase().includes(keyword) ||
 menuItem.department?.name?.toLowerCase().includes(keyword)
 );
 });
 }, [keyword, mappedMenuIds, menuItems]);
 const visibleRecipes = useMemo(() => {
 let data = recipes.filter((recipe) => {
 if (section !== "All" && recipe.inventoryItem?.section !== section) return false;
 return recipeMatchesSearch(recipe, keyword);
 });
 if (activeKpiFilter === "UNMAPPED_MENUS") return [];
 return data;
 }, [activeKpiFilter, keyword, recipes, section]);
 const groupedRecipes = useMemo(() => {
 return visibleRecipes.reduce<Record<string, InventoryRecipeIngredient[]>>((acc, recipe) => {
 const key = recipe.menuItemId;
 acc[key] = [...(acc[key] || []), recipe];
 return acc;
 }, {});
 }, [visibleRecipes]);
 if (activeKpiFilter === "UNMAPPED_MENUS") {
 if (unmappedMenuItems.length === 0) {
 return (
 <EmptyState
 title="No unmapped menu items"
 description="All visible menu items already have recipe mappings."
 icon={ChefHat}
 />
 );
 }
 return (
 <div className="grid gap-3 pb-8 xl:grid-cols-2">
 {unmappedMenuItems.map((menuItem) => (
 <div
 key={menuItem.id}
 className="rounded-2xl border border-rose-200 bg-rose-50/70 p-4 shadow-sm shadow-rose-100/60 dark:border-rose-500/20 dark:bg-rose-500/10 dark:shadow-none"
 >
 <div className="flex items-start justify-between gap-3">
 <div>
 <h3 className="text-base font-bold text-slate-950 dark:text-white">
 {menuItem.name}
 </h3>
 <p className="mt-1 text-xs font-medium text-slate-500 dark:text-slate-400">
 {menuItem.category?.name || "Menu"} - {menuItem.department?.name || "Department"}
 </p>
 </div>
 <button
 type="button"
 onClick={() => onEditMapping(menuItem.id)}
 className="rounded-xl border border-violet-300 bg-violet-600 px-3 py-2 text-xs font-black text-white transition hover:bg-violet-700 dark:border-violet-400/20 dark:bg-violet-500/15 dark:text-violet-100"
 >
 Map Recipe
 </button>
 </div>
 <p className="mt-4 text-sm font-medium text-slate-600 dark:text-slate-300">
 Connect this menu item with all raw inventory ingredients used per sale.
 </p>
 </div>
 ))}
 </div>
 );
 }
 if (visibleRecipes.length === 0) {
 return (
 <EmptyState
 title="No recipe mapping found"
 description="Click Add Mapping to connect menu items with inventory ingredients."
 icon={ChefHat}
 />
 );
 }
 return (
 <div className="grid gap-3 pb-8 xl:grid-cols-2">
 {Object.entries(groupedRecipes).map(([menuItemId, ingredients]) => {
 const menuItem = ingredients[0]?.menuItem;
 const totalCost = ingredients.reduce((sum, ingredient) => {
 const quantity = toNumber(ingredient.quantity);
 const waste = toNumber(ingredient.wastePercent);
 const costPrice = toNumber(ingredient.inventoryItem?.costPrice);
 return sum + quantity * (1 + waste / 100) * costPrice;
 }, 0);
 const price = toNumber(menuItem?.price);
 const margin = price - totalCost;
 return (
 <div
 key={menuItemId}
 className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm shadow-slate-200/60 dark:border-white/[0.07] dark:bg-white/[0.025] dark:shadow-none"
 >
 <div className="flex items-start justify-between gap-3">
 <div className="min-w-0">
 <h3 className="truncate text-base font-bold text-slate-950 dark:text-white">
 {menuItem?.name || menuItemId}
 </h3>
 <p className="mt-1 text-xs font-medium text-slate-500 dark:text-slate-400">
 {menuItem?.category?.name || "Menu"} - {menuItem?.department?.name || "Department"} - {ingredients.length} ingredient{ingredients.length === 1 ? "" : "s"}
 </p>
 </div>
 <div className="flex shrink-0 items-center gap-2">
 <button
 type="button"
 onClick={() => onEditMapping(menuItemId)}
 className="rounded-xl border border-violet-300 bg-violet-600 px-3 py-2 text-xs font-black text-white transition hover:bg-violet-700 dark:border-violet-400/20 dark:bg-violet-500/15 dark:text-violet-100"
 >
 Edit Full Mapping
 </button>
 <span className="rounded-full border border-emerald-200 bg-emerald-50 px-3 py-1 text-[11px] font-semibold text-emerald-700 dark:border-emerald-500/20 dark:bg-emerald-500/10 dark:text-emerald-300">
 Active
 </span>
 </div>
 </div>
 <div className="mt-4 space-y-2">
 {ingredients.map((ingredient) => (
 <div
 key={ingredient.id}
 className="flex items-center justify-between gap-3 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 dark:border-white/[0.07] dark:bg-white/[0.035]"
 >
 <div className="min-w-0">
 <p className="truncate text-sm font-semibold text-slate-950 dark:text-white">
 {ingredient.inventoryItem?.name || "Inventory item"}
 </p>
 <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
 {formatQty(ingredient.quantity)} {ingredient.unit}
 {toNumber(ingredient.wastePercent) > 0
 ? " + " + formatQty(ingredient.wastePercent) + "% waste"
 : ""} - {formatQty(ingredient.inventoryItem?.currentStock)} {ingredient.inventoryItem?.unit}
 </p>
 </div>
 <div className="flex shrink-0 items-center gap-2">
 <span className="text-sm font-semibold text-slate-700 dark:text-slate-200">
 {formatMoney(
 toNumber(ingredient.quantity) *
 (1 + toNumber(ingredient.wastePercent) / 100) *
 toNumber(ingredient.inventoryItem?.costPrice),
 )}
 </span>
 <button
 type="button"
 onClick={() => onDelete(ingredient.id)}
 className="grid h-8 w-8 place-items-center rounded-lg border border-rose-200 bg-rose-50 text-rose-500 transition hover:bg-rose-100 dark:border-rose-500/20 dark:bg-rose-500/10 dark:text-rose-300"
 >
 <Trash2 className="h-4 w-4" />
 </button>
 </div>
 </div>
 ))}
 </div>
 <div className="mt-4 grid gap-3 rounded-2xl border border-slate-200 bg-slate-50 p-3 dark:border-white/[0.07] dark:bg-white/[0.035] sm:grid-cols-3">
 <Info label="Selling Price" value={price ? formatMoney(price) : "-"} />
 <Info label="Raw Cost" value={formatMoney(totalCost)} />
 <Info label="Est. Margin" value={price ? formatMoney(margin) : "-"} />
 </div>
 </div>
 );
 })}
 </div>
 );
}
function Info({ label, value }: { label: string; value: string }) {
 return (
 <div className="rounded-xl border border-white/[0.08] bg-transparent p-3">
 <p className="text-[10px] font-bold uppercase tracking-[0.2em] text-slate-500 dark:text-slate-400">
 {label}
 </p>
 <p className="mt-1 text-sm font-semibold text-slate-950 dark:text-white">
 {value}
 </p>
 </div>
 );
}
`;
text = text.slice(0, recipeContentStart) + cleanRecipeContent;
/**
 * 11. Safety checks.
 */
const required = [
 "type RecipeIngredientDraftRow",
 "recipeDraftRows",
 "recipeEditingMenuItemId",
 "openRecipeMappingModal",
 "RecipeMappingEditorModal",
 "Add Ingredient",
 "Edit Full Mapping",
];
const missing = required.filter((item) => !text.includes(item));
if (missing.length > 0) {
 console.error("Missing required code:");
 console.error(missing.join("\\n"));
 process.exit(1);
}
if (text.includes("value={recipeForm.inventoryItemId}")) {
 console.error("Old single-row recipe modal still exists.");
 process.exit(1);
}
fs.writeFileSync(filePath, text, "utf8");
console.log("");
console.log("DONE: Clean full-screen multi-ingredient recipe mapping applied.");
console.log("Backup:");
console.log(backupPath);
