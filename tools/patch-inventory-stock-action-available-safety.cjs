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
if (!fs.existsSync(file)) throw new Error("Cannot find inventory.service.ts");
let text = fs.readFileSync(file, "utf8");
const backup = `${file}.bak-stock-action-available-safety-${new Date()
  .toISOString()
  .replace(/[:.]/g, "-")}`;
fs.copyFileSync(file, backup);
if (!text.includes("reservedBeforeAction")) {
  const oldBlock = `    const before = this.toNumber(item.currentStock);
    const quantity = this.toNumber(dto.quantity);
    const finalStock = this.toNumber(dto.finalStock);
    if (
      ['CONSUMPTION', 'WASTAGE', 'RETURN_TO_SUPPLIER'].includes(dto.actionType) &&
      quantity > before
    ) {
      throw new BadRequestException(
        'Stock cannot go below 0. Quantity is greater than available stock',
      );
    }`;
  const newBlock = `    const before = this.toNumber(item.currentStock);
    const quantity = this.toNumber(dto.quantity);
    const finalStock = this.toNumber(dto.finalStock);
    const reservedBeforeAction = await this.prisma.inventoryStockReservation.aggregate({
      where: {
        businessId,
        inventoryItemId: item.id,
        status: 'DRAFT',
      },
      _sum: {
        quantity: true,
      },
    });
    const reservedQuantity = this.toNumber(reservedBeforeAction._sum.quantity);
    const availableBeforeAction = Math.max(before - reservedQuantity, 0);
    if (
      ['CONSUMPTION', 'WASTAGE', 'RETURN_TO_SUPPLIER'].includes(dto.actionType) &&
      quantity > availableBeforeAction
    ) {
      throw new BadRequestException(
        'Stock cannot go below reserved quantity. Quantity is greater than available stock',
      );
    }
    if (
      dto.actionType === 'ADJUSTMENT' &&
      finalStock < reservedQuantity
    ) {
      throw new BadRequestException(
        'Final stock cannot be lower than reserved stock',
      );
    }`;
  if (!text.includes(oldBlock)) {
    throw new Error("Could not find stockAction validation block. Send current inventory.service.ts.");
  }
  text = text.replace(oldBlock, newBlock);
}
fs.writeFileSync(file, text, "utf8");
console.log("Backend stock action available-stock safety patched.");
console.log("Backup created:");
console.log(backup);
