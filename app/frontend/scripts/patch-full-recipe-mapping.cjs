const fs = require("fs");
const path = require("path");
const filePath = path.join(process.cwd(), "src", "app", "inventory", "page.tsx");
if (!fs.existsSync(filePath)) {
  throw new Error("Cannot find src/app/inventory/page.tsx");
}
let text = fs.readFileSync(filePath, "utf8");
const original = text;
const backupDir = path.join(process.cwd(), "backup-inventory");
fs.mkdirSync(backupDir, { recursive: true });
const backupPath = path.join(
  backupDir,
  `page.tsx.full-recipe-mapping.${new Date().toISOString().replace(/[:.]/g, "-")}.bak`
);
fs.writeFileSync(backupPath, original, "utf8");
function mustReplace(label, search, replacement) {
  const before = text;
  text = text.replace(search, replacement);
  if (before === text) {
    throw new Error(`Patch failed: ${label}`);
  }
  console.log(`OK: ${label}`);
}
function replaceIfFound(label, search, replacement) {
  const before = text;
  text = text.replace(search, replacement);
  if (before === text) {
    console.log(`SKIP: ${label}`);
  } else {
    console.log(`OK: ${label}`);
  }
}
function replaceFunctionBlock(functionName, replacement) {
  const start = text.indexOf(`async function ${functionName}(`);
  if (start === -1) {
    throw new Error(`Cannot find async function ${functionName}`);
  }
  const openBrace = text.indexOf("{", start);
  if (openBrace === -1) {
    throw new Error(`Cannot find opening brace for ${functionName}`);
  }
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
 * 1. Add multi-ingredient row type.
 */
if (!text.includes("type RecipeIngredientDraftRow")) {
  mustReplace(
    "add RecipeIngredientDraftRow type",
    `type RecipeFormState = {
 menuItemId: string;
 inventoryItemId: string;
 quantity: string;
 unit: string;
 wastePercent: string;
};`,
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
 return \`recipe-row-\${Date.now()}-\${Math.random().toString(36).slice(2)}\`;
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
 * 2. Add recipeDraftRows and editing-menu state.
 */
if (!text.includes("const [recipeDraftRows, setRecipeDraftRows]")) {
  mustReplace(
    "add multi-row recipe state",
    `const [recipeForm, setRecipeForm] = useState<RecipeFormState>({
 menuItemId: "",
 inventoryItemId: "",
 quantity: "",
 unit: "kg",
 wastePercent: "0",
 });`,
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
 * 3. Replace dirty/save validation.
 */
mustReplace(
  "replace recipeFormDirty and canSaveRecipeMapping",
  /const recipeFormDirty =[\s\S]*?const canSaveRecipeMapping =[\s\S]*?Number\(recipeForm\.wastePercent \|\| 0\) >= 0;/,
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
 * 4. Add full mapping helper functions before createRecipeMapping.
 */
if (!text.includes("function openRecipeMappingModal(")) {
  mustReplace(
    "add recipe helper functions",
    `async function createRecipeMapping() {`,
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
 if (
 last &&
 (!last.inventoryItemId || Number(last.quantity || 0) <= 0)
 ) {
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
 * 5. Replace createRecipeMapping with full create/update/delete logic.
 */
replaceFunctionBlock(
  "createRecipeMapping",
  `async function createRecipeMapping() {
 if (!canSaveRecipeMapping || saving) return;
 setSaving(true);
 clearMessages();
 try {
 if (!recipeForm.menuItemId) {
 throw new Error("Select a menu item first.");
 }
 if (recipeDraftRows.length === 0) {
 throw new Error("Add at least one ingredient.");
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
 if (!row.inventoryItemId) {
 throw new Error("Select inventory item for every ingredient.");
 }
 if (!row.quantity || Number(row.quantity) <= 0) {
 throw new Error("Every ingredient quantity must be greater than 0.");
 }
 const payload = {
 quantity: Number(row.quantity),
 unit: row.unit,
 wastePercent: Number(row.wastePercent || 0),
 };
 if (row.id) {
 await apiRequest<InventoryRecipeIngredient>(\`/inventory/recipes/\${row.id}\`, {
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
 await apiRequest(\`/inventory/recipes/\${removed.id}\`, {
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
 * 6. Header Add Mapping should open the proper modal initializer.
 */
mustReplace(
  "replace header add mapping action",
  `onAddRecipeMapping={() => setRecipeModal(true)}`,
  `onAddRecipeMapping={() => openRecipeMappingModal()}`
);
/**
 * 7. Pass edit handler to RecipeMappingContent.
 */
mustReplace(
  "pass onEditMapping to RecipeMappingContent",
  `onDelete={(id) => void deleteRecipeMapping(id)}
 />`,
  `onEditMapping={(menuItemId) => openRecipeMappingModal(menuItemId)}
 onDelete={(id) => void deleteRecipeMapping(id)}
 />`
);
/**
 * 8. Add onEditMapping prop to RecipeMappingContent.
 */
mustReplace(
  "add onEditMapping destructuring",
  `activeKpiFilter,
 onDelete,
}: {`,
  `activeKpiFilter,
 onEditMapping,
 onDelete,
}: {`
);
mustReplace(
  "add onEditMapping prop type",
  `activeKpiFilter: InventoryKpiFilter;
 onDelete: (id: string) => void;`,
  `activeKpiFilter: InventoryKpiFilter;
 onEditMapping: (menuItemId: string) => void;
 onDelete: (id: string) => void;`
);
/**
 * 9. Add visible Edit Full Mapping button on each recipe card.
 */
if (!text.includes("Edit Full Mapping")) {
  mustReplace(
    "add edit full mapping button near Active badge",
    `<span className="rounded-full border border-emerald-200 bg-emerald-50 px-3 py-1 text-[11px] font-semibold text-emerald-700 dark:border-emerald-500/20 dark:bg-emerald-500/10 dark:text-emerald-300">
 Active
 </span>`,
    `<div className="flex shrink-0 items-center gap-2">
 <button
 type="button"
 onClick={() => ingredients[0]?.menuItemId && onEditMapping(ingredients[0].menuItemId)}
 disabled={!ingredients[0]?.menuItemId}
 className="inline-flex h-8 items-center justify-center rounded-xl border border-violet-300 bg-violet-600 px-3 text-[11px] font-black text-white shadow-sm shadow-violet-300/30 transition hover:bg-violet-700 disabled:cursor-not-allowed disabled:opacity-40 dark:border-violet-400/20 dark:bg-violet-500/15 dark:text-violet-100 dark:shadow-none dark:hover:bg-violet-500/22"
 >
 Edit Full Mapping
 </button>
 <span className="rounded-full border border-emerald-200 bg-emerald-50 px-3 py-1 text-[11px] font-semibold text-emerald-700 dark:border-emerald-500/20 dark:bg-emerald-500/10 dark:text-emerald-300">
 Active
 </span>
 </div>`
  );
}
/**
 * 10. Replace old single-row modal with full multi-row modal.
 */
mustReplace(
  "replace recipe modal body",
  /\{recipeModal && \(<Modal[\s\S]*?saveLabel="Save Mapping"\s*\/>\s*<\/Modal>\)\}/,
  `{recipeModal && (<RecipeMappingEditorModal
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
 />)}`
);
/**
 * 11. Insert the full modal component before getInventoryViewMeta.
 */
if (!text.includes("function RecipeMappingEditorModal(")) {
  mustReplace(
    "insert RecipeMappingEditorModal component",
    `function getInventoryViewMeta(view: InventoryView) {`,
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
 return (
 <Modal
 title={isEditMode ? "Edit Full Recipe Mapping" : "Add Recipe Mapping"}
 subtitle="Map one POS menu item with all raw ingredients used per sale."
 onClose={onClose}
 hasUnsavedChanges={true}
 canSave={canSave}
 onSaveShortcut={onSave}
 >
 <div className="max-h-[68vh] overflow-y-auto py-5 pr-1">
 <div className="grid gap-4 md:grid-cols-[1fr_0.9fr]">
 <SelectField
 label="Menu Item"
 value={form.menuItemId}
 onChange={onMenuChange}
 >
 <option value="">Select menu item</option>
 {menuItems
 .filter((item) => item.isAvailable !== false && item.showInPOS !== false)
 .map((item) => (
 <option key={item.id} value={item.id}>
 {item.name} - {item.category?.name || "Menu"} - Rs. {toNumber(item.price)}
 </option>
 ))}
 </SelectField>
 <div className="rounded-xl border border-violet-200 bg-violet-50/80 p-4 text-sm font-bold text-violet-700 dark:border-violet-500/20 dark:bg-violet-500/10 dark:text-violet-200">
 {selectedMenuItem
 ? \`Selling: \${formatMoney(selectedMenuItem.price)} | Raw: \${formatMoney(totalCost)} | Margin: \${formatMoney(margin)}\`
 : "Select menu item to start recipe mapping."}
 </div>
 </div>
 <div className="mt-5 space-y-3">
 <div className="flex items-center justify-between gap-3">
 <div>
 <h3 className="text-sm font-black text-slate-950 dark:text-white">
 Ingredients Used Per Sale
 </h3>
 <p className="mt-1 text-xs font-semibold text-slate-500 dark:text-slate-400">
 Add rice, meat, oil, spices, bottle stock, garnish, packing or any raw item used by this menu item.
 </p>
 </div>
 <button
 type="button"
 onClick={onAddRow}
 className="inline-flex h-10 items-center gap-2 rounded-xl border border-violet-300 bg-violet-600 px-4 text-xs font-black text-white transition hover:bg-violet-700 dark:border-violet-400/20 dark:bg-violet-500/15 dark:text-violet-100 dark:hover:bg-violet-500/22"
 >
 <Plus className="h-4 w-4" />
 Add Ingredient
 </button>
 </div>
 {rows.map((row, index) => {
 const selectedInventoryItem = activeItems.find((item) => item.id === row.inventoryItemId);
 return (
 <div
 key={row.clientId}
 className="rounded-2xl border border-slate-200 bg-slate-50/80 p-4 dark:border-white/[0.08] dark:bg-white/[0.035]"
 >
 <div className="mb-3 flex items-center justify-between gap-3">
 <p className="text-xs font-black uppercase tracking-[0.18em] text-slate-500 dark:text-slate-400">
 Ingredient {index + 1}
 </p>
 <button
 type="button"
 onClick={() => onRemoveRow(row.clientId)}
 className="inline-flex h-8 items-center gap-1 rounded-xl border border-rose-200 bg-rose-50 px-3 text-[11px] font-black text-rose-600 transition hover:bg-rose-100 dark:border-rose-400/20 dark:bg-rose-500/10 dark:text-rose-200 dark:hover:bg-rose-500/15"
 >
 <Trash2 className="h-3.5 w-3.5" />
 Remove
 </button>
 </div>
 <div className="grid gap-3 md:grid-cols-2">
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
 <Field
 label="Quantity Used Per Sale"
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
 label="Waste Percent"
 type="number"
 value={row.wastePercent}
 onChange={(wastePercent) => onUpdateRow(row.clientId, { wastePercent })}
 placeholder="0"
 />
 </div>
 {selectedInventoryItem ? (
 <div className="mt-3 rounded-xl border border-slate-200 bg-white p-3 text-xs font-bold text-slate-600 dark:border-white/[0.08] dark:bg-black/20 dark:text-slate-300">
 Current stock: {formatQty(selectedInventoryItem.currentStock)} {selectedInventoryItem.unit}
 | Cost: {formatMoney(selectedInventoryItem.costPrice)} / {selectedInventoryItem.unit}
 </div>
 ) : null}
 </div>
 );
 })}
 </div>
 </div>
 <ModalActions
 saving={saving}
 disabled={!canSave}
 onCancel={onClose}
 onSave={onSave}
 saveLabel={isEditMode ? "Update Full Mapping" : "Save Full Mapping"}
 />
 </Modal>
 );
}
function getInventoryViewMeta(view: InventoryView) {`
  );
}
/**
 * 12. Safety checks.
 */
const forbidden = [
  "one raw inventory ingredient",
  "startEditRecipeMapping",
  "recipeEditingId",
  "setRecipeEditingId",
];
const foundForbidden = forbidden.filter((entry) => text.includes(entry));
if (foundForbidden.length > 0) {
  console.error("Forbidden old single-row code still found:");
  console.error(foundForbidden.join("\n"));
  console.error("Backup:");
  console.error(backupPath);
  process.exit(1);
}
const required = [
  "RecipeMappingEditorModal",
  "recipeDraftRows",
  "Add Ingredient",
  "Save Full Mapping",
  "Update Full Mapping",
  "onEditMapping",
];
const missing = required.filter((entry) => !text.includes(entry));
if (missing.length > 0) {
  console.error("Missing required multi-mapping code:");
  console.error(missing.join("\n"));
  console.error("Backup:");
  console.error(backupPath);
  process.exit(1);
}
fs.writeFileSync(filePath, text, "utf8");
console.log("");
console.log("DONE: Full multi-ingredient recipe mapping patched.");
console.log("Backup:");
console.log(backupPath);
