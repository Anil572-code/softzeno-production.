const { PrismaClient, Prisma } = require("@prisma/client");
const prisma = new PrismaClient();
function n(value) {
  if (value === null || value === undefined) return 0;
  if (typeof value === "object" && typeof value.toString === "function") {
    return Number(value.toString());
  }
  return Number(value);
}
async function main() {
  const businessId = "cmp9jqo130000tu44kwls9bsk";
  const itemId = "cmpl1jd8q0001tut8n6qrgatu";
  await prisma.$transaction(async (tx) => {
    const item = await tx.inventoryItem.findFirst({
      where: {
        id: itemId,
        businessId,
      },
    });
    if (!item) {
      throw new Error("Inventory item not found");
    }
    const currentStock = n(item.currentStock);
    const batches = await tx.inventoryStockBatch.findMany({
      where: {
        businessId,
        itemId,
        quantityRemaining: { gt: 0 },
      },
    });
    const batchAvailable = batches.reduce(
      (sum, batch) => sum + n(batch.quantityRemaining),
      0
    );
    const missingBatchQty = Math.max(0, currentStock - batchAvailable);
    console.log({
      item: item.name,
      currentStock,
      batchAvailable,
      missingBatchQty,
    });
    if (missingBatchQty <= 0) {
      console.log("No reconciliation needed.");
      return;
    }
    const unitCost = new Prisma.Decimal(item.costPrice || 0);
    const quantity = new Prisma.Decimal(missingBatchQty);
    const batch = await tx.inventoryStockBatch.create({
      data: {
        businessId,
        itemId,
        locationId: item.locationId,
        supplierId: item.supplierId,
        batchNo: `RECON-${new Date().toISOString().slice(0, 10)}-${Date.now()}`,
        quantityIn: quantity,
        quantityRemaining: quantity,
        unitCost,
        totalCost: unitCost.mul(quantity),
        note: "Batch reconciliation from existing currentStock. Does not increase stock.",
      },
    });
    await tx.inventoryStockMovement.create({
      data: {
        businessId,
        itemId,
        batchId: batch.id,
        actionType: "BATCH_RECONCILIATION",
        quantity: new Prisma.Decimal(0),
        unitCost,
        totalCost: new Prisma.Decimal(0),
        stockBefore: new Prisma.Decimal(currentStock),
        stockAfter: new Prisma.Decimal(currentStock),
        referenceType: "InventoryBatchReconciliation",
        referenceId: batch.id,
        note: `Created batch tracking for existing ${currentStock} ${item.unit}. Stock quantity unchanged.`,
      },
    });
    console.log("Created reconciliation batch:", batch.id);
  });
}
main()
  .catch((error) => {
    console.error(error);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
