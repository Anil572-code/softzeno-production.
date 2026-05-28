const fs = require("fs");
const path = require("path");
const filePath = path.join(process.cwd(), "src", "app", "pos", "page.tsx");
if (!fs.existsSync(filePath)) {
  throw new Error("Cannot find src/app/pos/page.tsx");
}
let text = fs.readFileSync(filePath, "utf8");
const original = text;
const backupDir = path.join(process.cwd(), "backup-pos");
fs.mkdirSync(backupDir, { recursive: true });
const backupPath = path.join(
  backupDir,
  `page.tsx.recipe-reservation-cancel.${new Date().toISOString().replace(/[:.]/g, "-")}.bak`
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
/**
 * Replace local-only quantity/remove functions with backend-safe versions.
 * Rule:
 * - Plus creates a new backend order item/reservation.
 * - Minus cancels this backend order item when quantity reaches 1.
 * - Remove cancels this backend order item and releases DRAFT reservation.
 */
mustReplace(
  "replace unplaced quantity/remove logic",
  `  function changeUnplacedQuantity(id: string, direction: "up" | "down") {
    updateActiveOrder((order) => ({
      ...order,
      unplacedItems: order.unplacedItems
        .map((item) =>
          item.id === id ? { ...item, quantity: direction === "up" ? item.quantity + 1 : item.quantity - 1 } : item
        )
        .filter((item) => item.quantity > 0),
    }));
  }
  function removeUnplacedItem(id: string) {
    updateActiveOrder((order) => ({ ...order, unplacedItems: order.unplacedItems.filter((item) => item.id !== id) }));
  }`,
  `  async function cancelUnplacedBackendItem(id: string) {
    if (!activeOrder?.backendOrderId) return;
    await apiRequest(\`/orders/\${activeOrder.backendOrderId}/items/\${id}/cancel\`, {
      method: "PATCH",
    });
    updateActiveOrder((order) => ({
      ...order,
      unplacedItems: order.unplacedItems.filter((item) => item.id !== id),
    }));
  }
  async function changeUnplacedQuantity(id: string, direction: "up" | "down") {
    if (!activeOrder?.backendOrderId) return;
    const currentItem = activeOrder.unplacedItems.find((item) => item.id === id);
    if (!currentItem) return;
    if (direction === "up") {
      const menuItem = menuItems.find(
        (item) =>
          item.name === currentItem.name &&
          Number(item.price) === Number(currentItem.price),
      );
      if (!menuItem) {
        addAdminLog("Quantity update blocked", "Could not find original menu item for stock reservation.");
        return;
      }
      await addItem(menuItem);
      return;
    }
    if (currentItem.quantity <= 1) {
      try {
        await cancelUnplacedBackendItem(id);
        addAdminLog("Item cancelled", \`\${currentItem.name} removed and reserved stock released.\`);
      } catch (error) {
        addAdminLog("Cancel failed", error instanceof Error ? error.message : "Could not cancel item.");
      }
      return;
    }
    addAdminLog(
      "Quantity update blocked",
      "This POS now keeps stock reservations per backend item. Remove this line and add the item again with the correct quantity.",
    );
  }
  async function removeUnplacedItem(id: string) {
    const currentItem = activeOrder?.unplacedItems.find((item) => item.id === id);
    try {
      await cancelUnplacedBackendItem(id);
      addAdminLog(
        "Item cancelled",
        currentItem
          ? \`\${currentItem.name} removed and reserved stock released.\`
          : "Item removed and reserved stock released.",
      );
    } catch (error) {
      addAdminLog("Cancel failed", error instanceof Error ? error.message : "Could not cancel item.");
    }
  }`
);
/**
 * Update prop types because functions are now async.
 */
text = text.replaceAll(
  `changeUnplacedQuantity: (id: string, direction: "up" | "down") => void;`,
  `changeUnplacedQuantity: (id: string, direction: "up" | "down") => void | Promise<void>;`
);
text = text.replaceAll(
  `removeUnplacedItem: (id: string) => void;`,
  `removeUnplacedItem: (id: string) => void | Promise<void>;`
);
/**
 * Safer button calls.
 */
text = text.replaceAll(
  `onClick={() => changeUnplacedQuantity(item.id, "down")}`,
  `onClick={() => void changeUnplacedQuantity(item.id, "down")}`
);
text = text.replaceAll(
  `onClick={() => changeUnplacedQuantity(item.id, "up")}`,
  `onClick={() => void changeUnplacedQuantity(item.id, "up")}`
);
text = text.replaceAll(
  `onClick={() => removeUnplacedItem(item.id)}`,
  `onClick={() => void removeUnplacedItem(item.id)}`
);
fs.writeFileSync(filePath, text, "utf8");
console.log("");
console.log("DONE: POS cancel/remove now calls backend cancel endpoint.");
console.log("Backup:");
console.log(backupPath);
