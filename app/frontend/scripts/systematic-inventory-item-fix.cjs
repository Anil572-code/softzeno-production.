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
  `page.tsx.systematic-inventory-item-fix.${new Date().toISOString().replace(/[:.]/g, "-")}.bak`
);
fs.writeFileSync(backupPath, text, "utf8");
function replaceFunctionBlock(functionName, replacement) {
  const candidates = [
    text.indexOf(`function ${functionName}(`),
    text.indexOf(`async function ${functionName}(`),
  ].filter((index) => index !== -1);
  if (candidates.length === 0) {
    throw new Error(`Cannot find function ${functionName}.`);
  }
  const start = Math.min(...candidates);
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
  if (depth !== 0) {
    throw new Error(`Could not parse function ${functionName}.`);
  }
  text = text.slice(0, start) + replacement + text.slice(end);
}
function replaceRequired(label, oldText, newText, once = true) {
  if (!text.includes(oldText)) {
    throw new Error(`Could not find: ${label}`);
  }
  text = once ? text.replace(oldText, newText) : text.split(oldText).join(newText);
  console.log("OK:", label);
}
/**
 * 1. Add Pencil import for edit button.
 */
if (!text.includes(" Pencil,")) {
  replaceRequired(
    "Pencil import",
    " PackagePlus,\n Plus,",
    " PackagePlus,\n Pencil,\n Plus,"
  );
}
/**
 * 2. Add edit states.
 */
replaceRequired(
  "item edit states",
  `const [itemModal, setItemModal] = useState(false);`,
  `const [itemModal, setItemModal] = useState(false);
 const [itemEditingId, setItemEditingId] = useState<string | null>(null);
 const [itemInitialSnapshot, setItemInitialSnapshot] = useState("");`
);
/**
 * 3. Replace dirty detection with snapshot-based logic.
 */
const dirtyStart = text.indexOf("const itemFormDirty =");
const canSaveStart = text.indexOf("const canSaveItem =", dirtyStart);
if (dirtyStart === -1 || canSaveStart === -1 || canSaveStart <= dirtyStart) {
  throw new Error("Could not find itemFormDirty/canSaveItem block.");
}
const dirtyReplacement = `function getDefaultItemForm(section: InventorySection = "Kitchen") {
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
text = text.slice(0, dirtyStart) + dirtyReplacement + text.slice(canSaveStart);
const canSaveMatch = text.match(
  /const canSaveItem\s*=\s*itemForm\.name\.trim\(\)\.length >= 2 &&[\s\S]*?Number\(itemForm\.costPrice \|\| 0\) >= 0;/
);
if (!canSaveMatch) {
  throw new Error("Could not find canSaveItem full block.");
}
text = text.replace(
  canSaveMatch[0],
  `${canSaveMatch[0]}
 const canSubmitItem = canSaveItem && itemFormDirty;`
);
/**
 * 4. Add reset/open edit helpers before createItem.
 */
const createItemStart = text.indexOf("async function createItem()");
if (createItemStart === -1) {
  throw new Error("Could not find createItem.");
}
const helperBlock = `function resetItemForm(section: InventorySection = "Kitchen") {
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
text = text.slice(0, createItemStart) + helperBlock + text.slice(createItemStart);
/**
 * 5. Replace createItem with create/update logic.
 * Existing stock quantity is not patched in edit mode.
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
 * 6. Add stock-action KPI filtering to item list.
 */
replaceRequired(
  "Stock Actions KPI filters",
  `switch (activeKpiFilter) {
 case "TOTAL_ITEMS":
 case "STOCK_VALUE":
 return data;
 case "ACTIVE_ITEMS":
 return data.filter((item) => item.isActive);
 case "LOW_STOCK":
 return data.filter(isLowStockItem);
 case "OUT_OF_STOCK":
 return data.filter(isOutOfStockItem);
 case "EXPIRY_ALERTS":
 return data.filter((item) => itemHasExpiryAlert(item, expiryAlerts));
 case "KITCHEN_ITEMS":
 return data.filter((item) => item.section === "Kitchen");
 case "BAR_ITEMS":
 return data.filter((item) => item.section === "Bar");
 case "CRITICAL_ALERTS":
 return data.filter((item) => isLowStockItem(item) || isOutOfStockItem(item));
 case "TRASHED_ITEMS":
 return items.filter((item) => item.isTrashed && itemMatchesSearch(item, keyword));
 default:
 return data;
 }
 }, [activeKpiFilter, expiryAlerts, isTrashView, items, search, section]);`,
  `switch (activeKpiFilter) {
 case "TOTAL_ITEMS":
 case "STOCK_VALUE":
 return data;
 case "TOTAL_MOVEMENTS":
 if (view === "Stock Actions") {
 return data.filter((item) =>
 movements.some((movement) => movement.itemId === item.id),
 );
 }
 return data;
 case "STOCK_IN":
 if (view === "Stock Actions") {
 return data.filter((item) =>
 movements.some(
 (movement) =>
 movement.itemId === item.id &&
 ["PURCHASE", "OPENING_STOCK"].includes(movement.actionType),
 ),
 );
 }
 return data;
 case "STOCK_OUT":
 if (view === "Stock Actions") {
 return data.filter((item) =>
 movements.some(
 (movement) =>
 movement.itemId === item.id &&
 ["CONSUMPTION", "WASTAGE", "RETURN_TO_SUPPLIER"].includes(
 movement.actionType,
 ),
 ),
 );
 }
 return data;
 case "ADJUSTMENTS":
 if (view === "Stock Actions") {
 return data.filter((item) =>
 movements.some(
 (movement) =>
 movement.itemId === item.id && movement.actionType === "ADJUSTMENT",
 ),
 );
 }
 return data;
 case "ACTIVE_ITEMS":
 return data.filter((item) => item.isActive);
 case "LOW_STOCK":
 return data.filter(isLowStockItem);
 case "OUT_OF_STOCK":
 return data.filter(isOutOfStockItem);
 case "EXPIRY_ALERTS":
 return data.filter((item) => itemHasExpiryAlert(item, expiryAlerts));
 case "KITCHEN_ITEMS":
 return data.filter((item) => item.section === "Kitchen");
 case "BAR_ITEMS":
 return data.filter((item) => item.section === "Bar");
 case "CRITICAL_ALERTS":
 return data.filter((item) => isLowStockItem(item) || isOutOfStockItem(item));
 case "TRASHED_ITEMS":
 return items.filter((item) => item.isTrashed && itemMatchesSearch(item, keyword));
 default:
 return data;
 }
 }, [activeKpiFilter, expiryAlerts, isTrashView, items, movements, search, section, view]);`
);
/**
 * 7. Reset create form from Add Item button.
 */
replaceRequired(
  "Header Add Item reset",
  `onAddItem={() => {
 const nextSection = view === "Bar Stock" ? "Bar" : "Kitchen";
 setItemForm((current) => ({
 ...current,
 section: nextSection,
 categoryId: "",
 itemTypeId: "",
 locationId: "",
 supplierId: "",
 unit: nextSection === "Bar" ? "bottle" : "kg",
 }));
 setItemModal(true);
 }}`,
  `onAddItem={() => {
 const nextSection = view === "Bar Stock" ? "Bar" : "Kitchen";
 resetItemForm(nextSection);
 setItemModal(true);
 }}`
);
/**
 * 8. Wire edit action to Kitchen/Bar/Stock Actions tables.
 */
replaceRequired(
  "ItemsTable edit prop",
  `<ItemsTable
 items={viewTableItems}
 onStock={(item) => {`,
  `<ItemsTable
 items={viewTableItems}
 onEdit={(item) => openEditItem(item)}
 onStock={(item) => {`
);
replaceRequired(
  "StockActionContent edit prop",
  `<StockActionContent
 items={filteredItems.filter((item) => !item.isTrashed)}
 onOpen={() => setStockModal(true)}`,
  `<StockActionContent
 items={filteredItems.filter((item) => !item.isTrashed)}
 onOpen={() => setStockModal(true)}
 onEditItem={(item) => openEditItem(item)}`
);
/**
 * 9. Update ItemsTable component to support edit button.
 */
replaceRequired(
  "ItemsTable signature",
  `function ItemsTable({
 items,
 trashMode = false,
 onStock,
 onTrash,
 onRestore,
}: {
 items: InventoryItem[];
 trashMode?: boolean;
 onStock?: (item: InventoryItem) => void;
 onTrash?: (id: string) => void;
 onRestore?: (id: string) => void;
}) {`,
  `function ItemsTable({
 items,
 trashMode = false,
 onStock,
 onEdit,
 onTrash,
 onRestore,
}: {
 items: InventoryItem[];
 trashMode?: boolean;
 onStock?: (item: InventoryItem) => void;
 onEdit?: (item: InventoryItem) => void;
 onTrash?: (id: string) => void;
 onRestore?: (id: string) => void;
}) {`
);
replaceRequired(
  "ItemsTable action buttons",
  `{!trashMode && (<>
 <button
 type="button"
 onClick={() => onStock?.(item)}
 className="grid h-9 w-9 place-items-center rounded-xl border border-emerald-500/20 bg-emerald-500/10 text-emerald-300"
 >
 <PackagePlus className="h-4 w-4" />
 </button>
 <button
 type="button"
 onClick={() => onTrash?.(item.id)}
 className="grid h-9 w-9 place-items-center rounded-xl border border-rose-500/20 bg-rose-500/10 text-rose-300"
 >
 <Trash2 className="h-4 w-4" />
 </button>
 </>)}`,
  `{!trashMode && (<>
 <button
 type="button"
 title="Edit item"
 onClick={() => onEdit?.(item)}
 className="grid h-9 w-9 place-items-center rounded-xl border border-violet-500/20 bg-violet-500/10 text-violet-300 transition hover:bg-violet-500/15"
 >
 <Pencil className="h-4 w-4" />
 </button>
 <button
 type="button"
 title="Stock action"
 onClick={() => onStock?.(item)}
 className="grid h-9 w-9 place-items-center rounded-xl border border-emerald-500/20 bg-emerald-500/10 text-emerald-300 transition hover:bg-emerald-500/15"
 >
 <PackagePlus className="h-4 w-4" />
 </button>
 <button
 type="button"
 title="Remove item"
 onClick={() => onTrash?.(item.id)}
 className="grid h-9 w-9 place-items-center rounded-xl border border-rose-500/20 bg-rose-500/10 text-rose-300 transition hover:bg-rose-500/15"
 >
 <Trash2 className="h-4 w-4" />
 </button>
 </>)}`
);
/**
 * 10. StockActionContent passes edit into ItemsTable.
 */
replaceRequired(
  "StockActionContent signature and onEdit",
  `function StockActionContent({
 items,
 setStockItem,
 onTrashItem,
}: {
 items: InventoryItem[];
 onOpen: () => void;
 setStockItem: (item: InventoryItem) => void;
 onTrashItem: (item: InventoryItem) => void;
}) {
 const activeItems = items.filter((item) => !item.isTrashed && item.isActive);
 return (
 <ItemsTable
 items={activeItems}
 onStock={setStockItem}`,
  `function StockActionContent({
 items,
 setStockItem,
 onEditItem,
 onTrashItem,
}: {
 items: InventoryItem[];
 onOpen: () => void;
 setStockItem: (item: InventoryItem) => void;
 onEditItem: (item: InventoryItem) => void;
 onTrashItem: (item: InventoryItem) => void;
}) {
 const activeItems = items.filter((item) => !item.isTrashed && item.isActive);
 return (
 <ItemsTable
 items={activeItems}
 onEdit={onEditItem}
 onStock={setStockItem}`
);
/**
 * 11. Dynamic item modal + disable save when unchanged.
 */
replaceRequired(
  "Item modal header",
  `{itemModal && (<Modal
 title="Create Inventory Item"
 subtitle="Create item with supplier, section, stock limits and tracking options."
 onClose={() => setItemModal(false)}
 hasUnsavedChanges={itemFormDirty}
 canSave={canSaveItem}
 onSaveShortcut={() => void createItem()}`,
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
 canSave={canSubmitItem}
 onSaveShortcut={() => void createItem()}`
);
replaceRequired(
  "Opening Stock read-only in edit",
  `<Field
 label="Opening Stock"
 type="number"
 value={itemForm.currentStock}
 onChange={(currentStock) =>
 setItemForm((current) => ({ ...current, currentStock }))
 }
 />`,
  `{itemEditingId ? (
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
)}`
);
replaceRequired(
  "Item modal actions",
  `<ModalActions
 saving={saving}
 disabled={!canSaveItem}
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
 * Safety checks.
 */
const required = [
 "Pencil",
 "itemEditingId",
 "itemInitialSnapshot",
 "canSubmitItem",
 "openEditItem",
 "PATCH",
 "Current Stock",
 "Use Stock Actions to change quantity with audit history.",
 "onEdit={(item) => openEditItem(item)}",
 "onEditItem={(item) => openEditItem(item)}",
];
for (const value of required) {
  if (!text.includes(value)) {
    throw new Error(`Safety check failed. Missing: ${value}`);
  }
}
if (text.includes("canSave={canSaveItem}") || text.includes("disabled={!canSaveItem}")) {
  throw new Error("Item modal still uses canSaveItem instead of canSubmitItem.");
}
fs.writeFileSync(filePath, text, "utf8");
console.log("");
console.log("DONE: Inventory item edit flow is now systematic.");
console.log("Backup:");
console.log(backupPath);
