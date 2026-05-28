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
const backup = `${file}.bak-${new Date().toISOString().replace(/[:.]/g, "-")}`;
fs.copyFileSync(file, backup);
if (text.includes("referenceType: 'OPENING_STOCK_CREATE_ITEM'")) {
  console.log("No patch needed. Opening stock create audit already exists.");
  console.log("Backup created:");
  console.log(backup);
  process.exit(0);
}
const createStartRaw = text.indexOf("async createItem(");
const updateStartRaw = text.indexOf("async updateItem(", createStartRaw);
if (createStartRaw === -1) {
  throw new Error("Could not find async createItem(). Send current inventory.service.ts.");
}
if (updateStartRaw === -1) {
  throw new Error("Could not find async updateItem() after createItem(). Send current inventory.service.ts.");
}
const createLineStart = text.lastIndexOf("\n", createStartRaw) + 1;
const updateLineStart = text.lastIndexOf("\n", updateStartRaw) + 1;
const newCreateItem = `  async createItem(businessId: string, dto: CreateInventoryItemDto) {
    if (!dto?.name?.trim()) {
      throw new BadRequestException('Item name is required');
    }
    const openingStock = this.toNumber(dto.currentStock);
    const costPrice = this.toNumber(dto.costPrice);
    try {
      return await this.prisma.$transaction(async (tx) => {
        const item = await tx.inventoryItem.create({
          data: {
            businessId,
            name: dto.name.trim(),
            description: dto.description?.trim() || null,
            section: dto.section || 'General',
            categoryId: dto.categoryId || null,
            itemTypeId: dto.itemTypeId || null,
            locationId: dto.locationId || null,
            supplierId: dto.supplierId || null,
            unit: dto.unit?.trim() || 'pcs',
            currentStock: this.toDecimal(openingStock),
            lowStockLimit: this.toDecimal(dto.lowStockLimit),
            costPrice: this.toDecimal(costPrice),
            expiryTracking: dto.expiryTracking || false,
            batchTracking: dto.batchTracking || false,
            imageUrl: dto.imageUrl?.trim() || null,
            sortOrder: dto.sortOrder || 0,
          },
        });
        if (openingStock > 0) {
          await tx.inventoryStockMovement.create({
            data: {
              businessId,
              itemId: item.id,
              actionType: 'OPENING_STOCK',
              quantity: this.toDecimal(openingStock),
              unitCost: this.toDecimal(costPrice),
              totalCost: this.toDecimal(openingStock * costPrice),
              stockBefore: this.toDecimal(0),
              stockAfter: this.toDecimal(openingStock),
              referenceType: 'OPENING_STOCK_CREATE_ITEM',
              referenceId: item.id,
              note: 'Opening stock recorded during item creation',
            },
          });
          if (item.batchTracking) {
            await tx.inventoryStockBatch.create({
              data: {
                businessId,
                itemId: item.id,
                supplierId: item.supplierId || null,
                locationId: item.locationId || null,
                quantityIn: this.toDecimal(openingStock),
                quantityRemaining: this.toDecimal(openingStock),
                unitCost: this.toDecimal(costPrice),
                totalCost: this.toDecimal(openingStock * costPrice),
                note: 'Opening batch created during item creation',
              },
            });
          }
        }
        return item;
      });
    } catch (error) {
      this.handlePrismaError(error, 'Inventory item with this name already exists');
    }
  }
`;
text = text.slice(0, createLineStart) + newCreateItem + text.slice(updateLineStart);
fs.writeFileSync(file, text, "utf8");
console.log("Patched createItem opening stock audit safely.");
console.log("Backup created:");
console.log(backup);
