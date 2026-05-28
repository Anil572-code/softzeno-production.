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
  `page.tsx.item-edit-current-file-fix.${new Date().toISOString().replace(/[:.]/g, "-")}.bak`
);
fs.writeFileSync(backupPath, text, "utf8");
function replaceFunctionBlock(functionName, replacement) {
  const start = text.indexOf(`function ${functionName}(`);
  const asyncStart = text.indexOf(`async function ${functionName}(`);
  const realStart =
    start === -1 ? asyncStart :
    asyncStart === -1 ? start :
    Math.min(start, asyncStart);
  if (realStart === -1) {
    throw new Error(`Cannot find function ${functionName}.`);
  }
  const openBrace = text.indexOf("{", realStart);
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
  text = text.slice(0, realStart) + replacement + text.slice(end);
}
/**
 * 1. Add edit states after itemModal.
 */
if (!text.includes("const [itemEditingId, setItemEditingId]")) {
  const oldState = `const [itemModal, setItemModal] = useState(false);`;
  const newState = `const [itemModal, setItemModal] = useState(false);
 const [itemEditingId, setItemEditingId] = useState<string | null>(null);
 const [itemInitialSnapshot, setItemInitialSnapshot] = useState("");`;
  if (!text.includes(oldState)) {
    throw new Error("Cannot find itemModal state.");
  }
  text = text.replace(oldState, newState);
}
/**
 * 2. Replace old itemFormDirty block.
 */
const dirtyStart = text.indexOf("const itemFormDirty =");
const canSaveStart = text.indexOf("const canSaveItem =", dirtyStart);
if (dirtyStart === -1 || canSaveStart === -1 || canSaveStart <= dirtyStart) {
  throw new Error("Cannot find itemFormDirty/canSaveItem block.");
}
const newDirtyBlock = `function getDefaultItemForm(section: InventorySection = "Kitchen") {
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
text = text.slice(0, dirtyStart) + newDirtyBlock + text.slice(canSaveStart);
/**
 * 3. Add canSubmitItem after canSaveItem.
 */
if (!text.includes("const canSubmitItem = canSaveItem && itemFormDirty;")) {
  const canSaveRegex =
    /const canSaveItem\s*=\s*itemForm\.name\.trim\(\)\.length >= 2 &&[\s\S]*?Number\(itemForm\.costPrice \|\| 0\) >= 0;/;
  const match = text.match(canSaveRegex);
  if (!match) {
    throw new Error("Cannot find canSaveItem full block.");
  }
  text = text.replace(
    match[0],
    `${match[0]}
 const canSubmitItem = canSaveItem && itemFormDirty;`
  );
}
/**
 * 4. Add resetItemForm + openEditItem before createItem if missing.
 */
if (!text.includes("function resetItemForm(")) {
  const createItemStart = text.indexOf("async function createItem()");
  if (createItemStart === -1) {
    throw new Error("Cannot find createItem to insert helpers before.");
  }
  const helpers = `function resetItemForm(section: InventorySection = "Kitchen") {
 const nextForm = getDefaultItemForm(section);
 setItemEditingId(null);
 setItemInitialSnapshot(getItemFormSnapshot(nextForm));
 setItemForm(nextForm);
}
function openEditItem(item: InventoryItem) {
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
}
`;
  text = text.slice(0, createItemStart) + helpers + text.slice(createItemStart);
}
/**
 * 5. Replace createItem with create/update version.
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
 * 6. Modal should use canSubmitItem.
 */
text = text.replaceAll("canSave={canSaveItem}", "canSave={canSubmitItem}");
text = text.replaceAll("disabled={!canSaveItem}", "disabled={!canSubmitItem}");
/**
 * 7. Dynamic item modal title/subtitle.
 */
text = text.replace(
  `{itemModal && (<Modal
 title="Create Inventory Item"
 subtitle="Create item with supplier, section, stock limits and tracking options."
 onClose={() => setItemModal(false)}
 hasUnsavedChanges={itemFormDirty}
 canSave={canSubmitItem}`,
  `{itemModal && (<Modal
 title={itemEditingId ? "Edit Inventory Item" : "Create Inventory Item"}
 subtitle={
 itemEditingId
 ? "Update item name, supplier, section, cost price and tracking options."
 : "Create item with supplier, section, stock limits and tracking options."
 }
 onClose={() => {
 setItemModal(false);
 resetItemForm(itemForm.section);
 }}
 hasUnsavedChanges={itemFormDirty}
 canSave={canSubmitItem}`
);
text = text.replace(
  `<ModalActions
 saving={saving}
 disabled={!canSubmitItem}
 onCancel={() => setItemModal(false)}
 onSave={() => void createItem()}
 saveLabel="Save Item"
 />`,
  `<ModalActions
 saving={saving}
 disabled={!canSubmitItem}
 onCancel={() => {
 setItemModal(false);
 resetItemForm(itemForm.section);
 }}
 onSave={() => void createItem()}
 saveLabel={itemEditingId ? "Update Item" : "Save Item"}
 />`
);
/**
 * 8. Safety checks.
 */
if (!text.includes("itemInitialSnapshot")) {
  throw new Error("itemInitialSnapshot missing.");
}
if (!text.includes("const canSubmitItem = canSaveItem && itemFormDirty;")) {
  throw new Error("canSubmitItem missing.");
}
if (!text.includes("function openEditItem(item: InventoryItem)")) {
  throw new Error("openEditItem missing.");
}
if (!text.includes("PATCH")) {
  throw new Error("PATCH update logic missing.");
}
if (text.includes("canSave={canSaveItem}") || text.includes("disabled={!canSaveItem}")) {
  throw new Error("Modal still uses canSaveItem.");
}
fs.writeFileSync(filePath, text, "utf8");
console.log("");
console.log("DONE: Current file fixed for item edit dirty detection and backend update.");
console.log("Backup:");
console.log(backupPath);
