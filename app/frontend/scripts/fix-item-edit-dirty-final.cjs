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
  `page.tsx.item-edit-dirty-final.${new Date().toISOString().replace(/[:.]/g, "-")}.bak`
);
fs.writeFileSync(backupPath, text, "utf8");
function replaceFunctionBlock(functionName, replacement) {
  const start = text.indexOf(`function ${functionName}(`);
  if (start === -1) {
    throw new Error(`Cannot find function ${functionName}.`);
  }
  const openBrace = text.indexOf("{", start);
  if (openBrace === -1) {
    throw new Error(`Cannot find opening brace for ${functionName}.`);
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
  if (depth !== 0) {
    throw new Error(`Could not parse full ${functionName} block.`);
  }
  text = text.slice(0, start) + replacement + text.slice(end);
}
/**
 * 1. Add item initial snapshot state.
 */
if (!text.includes("itemInitialSnapshot")) {
  const stateOld = `const [itemEditingId, setItemEditingId] = useState<string | null>(null);`;
  const stateNew = `const [itemEditingId, setItemEditingId] = useState<string | null>(null);
 const [itemInitialSnapshot, setItemInitialSnapshot] = useState("");`;
  if (!text.includes(stateOld)) {
    throw new Error("Could not find itemEditingId state.");
  }
  text = text.replace(stateOld, stateNew);
}
/**
 * 2. Replace old itemFormDirty with snapshot-based dirty detection.
 */
const dirtyStart = text.indexOf("const itemFormDirty =");
const canSaveStart = text.indexOf("const canSaveItem =", dirtyStart);
if (dirtyStart === -1 || canSaveStart === -1 || canSaveStart <= dirtyStart) {
  throw new Error("Could not locate itemFormDirty / canSaveItem block.");
}
const helperAndDirty = `function getDefaultItemForm(section: InventorySection = "Kitchen") {
 return {
 name: "",
 description: "",
 section,
 categoryId: "",
 itemTypeId: "",
 locationId: "",
 supplierId: "",
 unit: section === "Bar" ? "bottle" : "kg",
 currentStock: "0",
 lowStockLimit: "0",
 costPrice: "0",
 expiryTracking: false,
 batchTracking: true,
 };
}
function getItemFormSnapshot(form: typeof itemForm) {
 return JSON.stringify({
 name: form.name.trim(),
 description: form.description.trim(),
 section: form.section,
 categoryId: form.categoryId || "",
 itemTypeId: form.itemTypeId || "",
 locationId: form.locationId || "",
 supplierId: form.supplierId || "",
 unit: form.unit.trim(),
 currentStock: String(Number(form.currentStock || 0)),
 lowStockLimit: String(Number(form.lowStockLimit || 0)),
 costPrice: String(Number(form.costPrice || 0)),
 expiryTracking: Boolean(form.expiryTracking),
 batchTracking: Boolean(form.batchTracking),
 });
}
const itemFormSnapshot = getItemFormSnapshot(itemForm);
const itemFormDirty = itemEditingId
 ? itemInitialSnapshot !== "" && itemFormSnapshot !== itemInitialSnapshot
 : itemFormSnapshot !== getItemFormSnapshot(getDefaultItemForm(itemForm.section));
`;
text = text.slice(0, dirtyStart) + helperAndDirty + text.slice(canSaveStart);
/**
 * 3. Add canSubmitItem after canSaveItem.
 */
if (!text.includes("const canSubmitItem = canSaveItem && itemFormDirty;")) {
  const canSaveMatch = text.match(/const canSaveItem\s*=\s*[\s\S]*?Number\(itemForm\.costPrice \|\| 0\) >= 0;/);
  if (!canSaveMatch) {
    throw new Error("Could not find canSaveItem block.");
  }
  text = text.replace(
    canSaveMatch[0],
    `${canSaveMatch[0]}
 const canSubmitItem = canSaveItem && itemFormDirty;`
  );
}
/**
 * 4. Replace resetItemForm and openEditItem with snapshot-aware versions.
 */
replaceFunctionBlock(
  "resetItemForm",
  `function resetItemForm(section: InventorySection = "Kitchen") {
 const nextForm = getDefaultItemForm(section);
 setItemEditingId(null);
 setItemInitialSnapshot(getItemFormSnapshot(nextForm));
 setItemForm(nextForm);
}`
);
replaceFunctionBlock(
  "openEditItem",
  `function openEditItem(item: InventoryItem) {
 const nextForm = {
 name: item.name || "",
 description: item.description || "",
 section: item.section,
 categoryId: item.categoryId || "",
 itemTypeId: item.itemTypeId || "",
 locationId: item.locationId || "",
 supplierId: item.supplierId || "",
 unit: item.unit || (item.section === "Bar" ? "bottle" : "kg"),
 currentStock: String(Number(item.currentStock || 0)),
 lowStockLimit: String(Number(item.lowStockLimit || 0)),
 costPrice: String(Number(item.costPrice || 0)),
 expiryTracking: Boolean(item.expiryTracking),
 batchTracking: Boolean(item.batchTracking),
 };
 clearMessages();
 setItemEditingId(item.id);
 setItemInitialSnapshot(getItemFormSnapshot(nextForm));
 setItemForm(nextForm);
 setItemModal(true);
}`
);
/**
 * 5. Replace createItem so unchanged forms do nothing and edit uses PATCH.
 * Current stock is not patched in edit mode; stock changes should happen through Stock Actions.
 */
replaceFunctionBlock(
  "createItem",
  `async function createItem() {
 if (!canSubmitItem || saving) return;
 setSaving(true);
 clearMessages();
 const payload = {
 name: itemForm.name.trim(),
 description: itemForm.description.trim() || undefined,
 section: itemForm.section,
 categoryId: itemForm.categoryId || undefined,
 itemTypeId: itemForm.itemTypeId || undefined,
 locationId: itemForm.locationId || undefined,
 supplierId: itemForm.supplierId || undefined,
 unit: itemForm.unit || "pcs",
 lowStockLimit: Number(itemForm.lowStockLimit || 0),
 costPrice: Number(itemForm.costPrice || 0),
 expiryTracking: itemForm.expiryTracking,
 batchTracking: itemForm.batchTracking,
 ...(itemEditingId ? {} : { currentStock: Number(itemForm.currentStock || 0) }),
 };
 try {
 if (itemEditingId) {
 await apiRequest<InventoryItem>(\`/inventory/items/\${itemEditingId}\`, {
 method: "PATCH",
 body: JSON.stringify(payload),
 });
 setNotice("Inventory item updated successfully.");
 } else {
 await apiRequest<InventoryItem>("/inventory/items", {
 method: "POST",
 body: JSON.stringify(payload),
 });
 setNotice("Inventory item created successfully.");
 }
 resetItemForm(itemForm.section);
 setItemModal(false);
 await loadInventory();
 } catch (itemError) {
 setError(getErrorMessage(itemError));
 } finally {
 setSaving(false);
 }
}`
);
/**
 * 6. Modal should use canSubmitItem, not canSaveItem.
 */
text = text.replaceAll("canSave={canSaveItem}", "canSave={canSubmitItem}");
text = text.replaceAll("disabled={!canSaveItem}", "disabled={!canSubmitItem}");
/**
 * 7. Opening stock should be read-only in edit mode.
 */
const openingStockBlock = `<Field
 label="Opening Stock"
 type="number"
 value={itemForm.currentStock}
 onChange={(currentStock) =>
 setItemForm((current) => ({ ...current, currentStock }))
 }
 />`;
const openingStockReplacement = `{itemEditingId ? (
 <label className="block">
 <span className="text-[10px] font-bold uppercase tracking-[0.2em] text-slate-500 dark:text-slate-400">
 Current Stock
 </span>
 <input
 type="number"
 value={itemForm.currentStock}
 readOnly
 className="mt-2 h-10 w-full cursor-not-allowed rounded-xl border border-slate-200 bg-slate-100/80 px-3 text-sm font-bold text-slate-500 shadow-inner shadow-slate-200/40 outline-none dark:border-white/[0.08] dark:bg-white/[0.035] dark:text-slate-400 dark:shadow-none"
 />
 <p className="mt-1 text-[11px] font-semibold text-slate-500 dark:text-slate-500">
 Use Stock Actions to change quantity with audit history.
 </p>
 </label>
) : (
 <Field
 label="Opening Stock"
 type="number"
 value={itemForm.currentStock}
 onChange={(currentStock) =>
 setItemForm((current) => ({ ...current, currentStock }))
 }
 />
)}`;
if (text.includes(openingStockBlock)) {
  text = text.replace(openingStockBlock, openingStockReplacement);
}
/**
 * 8. Safety checks.
 */
if (!text.includes("const canSubmitItem = canSaveItem && itemFormDirty;")) {
  throw new Error("canSubmitItem was not added.");
}
if (!text.includes("setItemInitialSnapshot(getItemFormSnapshot(nextForm));")) {
  throw new Error("Snapshot setters were not added.");
}
if (text.includes("canSave={canSaveItem}")) {
  throw new Error("Item modal still uses canSaveItem.");
}
if (text.includes("disabled={!canSaveItem}")) {
  throw new Error("Item modal actions still use canSaveItem.");
}
fs.writeFileSync(filePath, text, "utf8");
console.log("");
console.log("DONE: Item edit dirty detection fixed.");
console.log("Backup:");
console.log(backupPath);
