const fs = require("fs");
const path = require("path");
const file = path.join(
  process.cwd(),
  "app",
  "backend",
  "src",
  "modules",
  "inventory",
  "services",
  "inventory.service.ts"
);
if (!fs.existsSync(file)) {
  throw new Error("Cannot find inventory.service.ts at: " + file);
}
let text = fs.readFileSync(file, "utf8");
const backup = `${file}.bak-reserved-available-stock-${new Date()
  .toISOString()
  .replace(/[:.]/g, "-")}`;
fs.copyFileSync(file, backup);
// 1) Add reservedStock and availableStock to items() response.
if (!text.includes("reservedStockMap")) {
  const oldItemsReturn = `return items.map((item) => ({
      ...item,
      category: item.categoryId ? categoryMap.get(item.categoryId) || null : null,
      itemType: item.itemTypeId ? typeMap.get(item.itemTypeId) || null : null,
      location: item.locationId ? locationMap.get(item.locationId) || null : null,
      supplier: item.supplierId ? supplierMap.get(item.supplierId) || null : null,
    }));`;
  const newItemsReturn = `const reservationSums =
      items.length > 0
        ? await this.prisma.inventoryStockReservation.groupBy({
            by: ['inventoryItemId'],
            where: {
              businessId,
              inventoryItemId: {
                in: items.map((item) => item.id),
              },
              status: 'DRAFT',
            },
            _sum: {
              quantity: true,
            },
          })
        : [];
    const reservedStockMap = new Map(
      reservationSums.map((row) => [
        row.inventoryItemId,
        this.toNumber(row._sum.quantity),
      ]),
    );
    return items.map((item) => {
      const currentStock = this.toNumber(item.currentStock);
      const reservedStock = reservedStockMap.get(item.id) || 0;
      const availableStock = Math.max(currentStock - reservedStock, 0);
      return {
        ...item,
        currentStock,
        reservedStock,
        availableStock,
        category: item.categoryId ? categoryMap.get(item.categoryId) || null : null,
        itemType: item.itemTypeId ? typeMap.get(item.itemTypeId) || null : null,
        location: item.locationId ? locationMap.get(item.locationId) || null : null,
        supplier: item.supplierId ? supplierMap.get(item.supplierId) || null : null,
      };
    });`;
  if (!text.includes(oldItemsReturn)) {
    throw new Error("Could not find the exact items() return block. Send current inventory.service.ts.");
  }
  text = text.replace(oldItemsReturn, newItemsReturn);
}
// 2) Make low stock use availableStock when reservations exist.
text = text.replace(
  /async lowStockItems\(businessId: string\) \{[\s\S]*?return items\.filter\([\s\S]*?\);\s*\}/,
`async lowStockItems(businessId: string) {
  const items = await this.items(businessId);
  return items.filter((item) => {
    const availableStock = this.toNumber((item as any).availableStock ?? item.currentStock);
    const lowStockLimit = this.toNumber(item.lowStockLimit);
    return availableStock > 0 && lowStockLimit > 0 && availableStock <= lowStockLimit;
  });
}`
);
// 3) Make out of stock use availableStock when reservations exist.
text = text.replace(
  /async outOfStockItems\(businessId: string\) \{[\s\S]*?return items\.filter\(\(item\) => this\.toNumber\(item\.currentStock\) <= 0\);\s*\}/,
`async outOfStockItems(businessId: string) {
  const items = await this.items(businessId);
  return items.filter((item) => {
    const availableStock = this.toNumber((item as any).availableStock ?? item.currentStock);
    return availableStock <= 0;
  });
}`
);
// 4) Summary should report available and reserved totals too.
text = text.replace(
  /async summary\(businessId: string\) \{[\s\S]*?return \{ totalItems, activeItems, lowStockItems, outOfStockItems, stockValue \};\s*\}/,
`async summary(businessId: string) {
    const items = await this.items(businessId);
    const totalItems = items.length;
    const activeItems = items.filter((item) => item.isActive).length;
    const lowStockItems = items.filter((item) => {
      const availableStock = this.toNumber((item as any).availableStock ?? item.currentStock);
      const lowStockLimit = this.toNumber(item.lowStockLimit);
      return availableStock > 0 && lowStockLimit > 0 && availableStock <= lowStockLimit;
    }).length;
    const outOfStockItems = items.filter((item) => {
      const availableStock = this.toNumber((item as any).availableStock ?? item.currentStock);
      return availableStock <= 0;
    }).length;
    const stockValue = items.reduce(
      (sum, item) => sum + this.toNumber(item.currentStock) * this.toNumber(item.costPrice),
      0,
    );
    const reservedStock = items.reduce(
      (sum, item) => sum + this.toNumber((item as any).reservedStock),
      0,
    );
    const availableStock = items.reduce(
      (sum, item) => sum + this.toNumber((item as any).availableStock ?? item.currentStock),
      0,
    );
    return {
      totalItems,
      activeItems,
      lowStockItems,
      outOfStockItems,
      stockValue,
      reservedStock,
      availableStock,
    };
  }`
);
fs.writeFileSync(file, text, "utf8");
console.log("Inventory reserved/available stock backend patch completed.");
console.log("Backup created:");
console.log(backup);
