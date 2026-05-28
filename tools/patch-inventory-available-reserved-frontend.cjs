const fs = require("fs");
const path = require("path");
const root = process.cwd();
const pageFile = path.join(root, "app", "frontend", "src", "app", "inventory", "page.tsx");
const apiFile = path.join(root, "app", "frontend", "src", "services", "api.ts");
for (const file of [pageFile, apiFile]) {
  if (!fs.existsSync(file)) throw new Error("Missing file: " + file);
  fs.copyFileSync(
    file,
    `${file}.bak-inventory-available-ui-${new Date().toISOString().replace(/[:.]/g, "-")}`
  );
}
let page = fs.readFileSync(pageFile, "utf8");
let api = fs.readFileSync(apiFile, "utf8");
// Shared API type.
if (!api.includes("reservedStock?: number | string;")) {
  api = api.replace(
    "  currentStock: number | string;\n",
    "  currentStock: number | string;\n  reservedStock?: number | string;\n  availableStock?: number | string;\n"
  );
}
if (!api.includes("reservedStock: number;")) {
  api = api.replace(
    "  stockValue: number;\n",
    "  stockValue: number;\n  reservedStock: number;\n  availableStock: number;\n"
  );
}
// Local Inventory page type.
if (!page.includes("reservedStock?: number | string;")) {
  page = page.replace(
    " currentStock: number | string;\n",
    " currentStock: number | string;\n reservedStock?: number | string;\n availableStock?: number | string;\n"
  );
}
if (!page.includes(" reservedStock: number;")) {
  page = page.replace(
    " stockValue: number;\n",
    " stockValue: number;\n reservedStock: number;\n availableStock: number;\n"
  );
}
// Add helpers after formatQty.
if (!page.includes("function getAvailableStock(item: InventoryItem)")) {
  const marker = `function formatQty(value: number | string | null | undefined) {
 return toNumber(value).toLocaleString("en-NP", {
 maximumFractionDigits: 3,
 });
}`;
  const helpers = `${marker}
function getPhysicalStock(item: InventoryItem) {
 return toNumber(item.currentStock);
}
function getReservedStock(item: InventoryItem) {
 return toNumber(item.reservedStock);
}
function getAvailableStock(item: InventoryItem) {
 const fallbackAvailable = getPhysicalStock(item) - getReservedStock(item);
 return Math.max(
  toNumber(item.availableStock ?? fallbackAvailable),
  0,
 );
}
function getStockMetaLine(item: InventoryItem) {
 const reserved = getReservedStock(item);
 const physical = getPhysicalStock(item);
 if (reserved <= 0) {
  return "Physical " + formatQty(physical) + " " + item.unit;
 }
 return (
  "Physical " +
  formatQty(physical) +
  " " +
  item.unit +
  " • Reserved " +
  formatQty(reserved) +
  " " +
  item.unit
 );
}`;
  if (!page.includes(marker)) {
    throw new Error("Could not find formatQty helper block in inventory page.");
  }
  page = page.replace(marker, helpers);
}
// Stock status and alerts must use available stock.
page = page.replace(
  " const current = toNumber(item.currentStock);\n const low = toNumber(item.lowStockLimit);",
  " const current = getAvailableStock(item);\n const low = toNumber(item.lowStockLimit);"
);
page = page.replace(
  " const current = toNumber(item.currentStock);\n const low = toNumber(item.lowStockLimit);",
  " const current = getAvailableStock(item);\n const low = toNumber(item.lowStockLimit);"
);
page = page.replace(
  "return toNumber(item.currentStock) <= 0;",
  "return getAvailableStock(item) <= 0;"
);
// Recipe editor dropdown should show available + reserved.
page = page.replace(
` item.section +
 " · Stock " +
 formatQty(item.currentStock) +
 " " +
 item.unit +
 " · Cost " +
 formatMoney(item.costPrice) +
 " / " +
 item.unit,`,
` item.section +
 " · Available " +
 formatQty(getAvailableStock(item)) +
 " " +
 item.unit +
 (getReservedStock(item) > 0
  ? " · Reserved " + formatQty(getReservedStock(item)) + " " + item.unit
  : "") +
 " · Cost " +
 formatMoney(item.costPrice) +
 " / " +
 item.unit,`
);
// Alert text should show available stock.
page = page.replaceAll(
  "`${item.name} - ${formatQty(item.currentStock)} ${item.unit}`",
  "`${item.name} - Available ${formatQty(getAvailableStock(item))} ${item.unit}`"
);
// Remove/trash modal should not allow removing reserved stock.
page = page.replace(
  " const currentStock = toNumber(item.currentStock);\n setRemoveItemModal(item);",
  " const currentStock = getAvailableStock(item);\n setRemoveItemModal(item);"
);
page = page.replace(
  " const currentStock = toNumber(item.currentStock);\n const hasStock = currentStock > 0;",
  " const currentStock = getAvailableStock(item);\n const hasStock = currentStock > 0;"
);
page = page.replace(
  " const currentStock = toNumber(item.currentStock);\n const selectedQuantity = Number(removeItemQuantity || 0);",
  " const currentStock = getAvailableStock(item);\n const selectedQuantity = Number(removeItemQuantity || 0);"
);
// Generic visible labels: show available instead of physical where direct currentStock display remains.
// This is intentionally conservative: it does not change form edit snapshots.
page = page.replaceAll("formatQty(item.currentStock)", "formatQty(getAvailableStock(item))");
// Put reserved info beside available stock in common display patterns when possible.
page = page.replaceAll(
  "Available ${formatQty(getAvailableStock(item))} ${item.unit}`",
  "Available ${formatQty(getAvailableStock(item))} ${item.unit}`"
);
fs.writeFileSync(pageFile, page, "utf8");
fs.writeFileSync(apiFile, api, "utf8");
console.log("Inventory frontend available/reserved stock patch completed.");
console.log("Backups created beside page.tsx and api.ts.");
