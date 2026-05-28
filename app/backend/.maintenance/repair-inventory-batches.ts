import { PrismaClient, Prisma } from "@prisma/client";
const prisma = new PrismaClient();
function toNumber(value: unknown) {
  const numberValue = Number(value ?? 0);
  return Number.isFinite(numberValue) ? numberValue : 0;
}
async function main() {
  const items = await prisma.inventoryItem.findMany({
    where: {
      isTrashed: false,
      batchTracking: true,
    },
  });
  const allBatches = await prisma.inventoryStockBatch.findMany();
  console.log(`Checking ${items.length} batch-tracked items...`);
  for (const item of items) {
    const itemBatches = allBatches.filter((batch) => batch.itemId === item.id);
    const itemStock = toNumber(item.currentStock);
    const batchStock = itemBatches.reduce(
      (sum, batch) => sum + toNumber(batch.quantityRemaining),
      0,
    );
    const difference = itemStock - batchStock;
    console.log({
      item: item.name,
      itemStock,
      batchStock,
      difference,
    });
    if (Math.abs(difference) < 0.000001) {
      continue;
    }
    if (difference > 0) {
      const unitCost = toNumber(item.costPrice);
      const totalCost = difference * unitCost;
      const batch = await prisma.inventoryStockBatch.create({
        data: {
          businessId: item.businessId,
          itemId: item.id,
          supplierId: item.supplierId ?? null,
          locationId: item.locationId ?? null,
          batchNo: `REPAIR-${Date.now()}-${item.id.slice(-5)}`,
          quantityIn: new Prisma.Decimal(difference),
          quantityRemaining: new Prisma.Decimal(difference),
          unitCost: new Prisma.Decimal(unitCost),
          totalCost: new Prisma.Decimal(totalCost),
          note: "Repair batch created because item stock was higher than batch stock.",
        },
      });
      await prisma.inventoryStockMovement.create({
        data: {
          businessId: item.businessId,
          itemId: item.id,
          batchId: batch.id,
          actionType: "OPENING_STOCK",
          quantity: new Prisma.Decimal(difference),
          unitCost: new Prisma.Decimal(unitCost),
          totalCost: new Prisma.Decimal(totalCost),
          stockBefore: new Prisma.Decimal(itemStock - difference),
          stockAfter: new Prisma.Decimal(itemStock),
          note: "Repair movement: created missing batch stock to match item current stock.",
        },
      });
      console.log(`Created repair batch for ${item.name}: +${difference} ${item.unit}`);
    }
    if (difference < 0) {
      await prisma.inventoryItem.update({
        where: { id: item.id },
        data: {
          currentStock: new Prisma.Decimal(batchStock),
        },
      });
      await prisma.inventoryStockMovement.create({
        data: {
          businessId: item.businessId,
          itemId: item.id,
          actionType: "ADJUSTMENT",
          quantity: new Prisma.Decimal(Math.abs(difference)),
          unitCost: new Prisma.Decimal(toNumber(item.costPrice)),
          totalCost: new Prisma.Decimal(Math.abs(difference) * toNumber(item.costPrice)),
          stockBefore: new Prisma.Decimal(itemStock),
          stockAfter: new Prisma.Decimal(batchStock),
          note: "Repair movement: adjusted item current stock to match batch remaining stock.",
        },
      });
      console.log(`Adjusted item stock for ${item.name}: ${itemStock} -> ${batchStock}`);
    }
  }
  console.log("Inventory batch repair completed.");
}
main()
  .catch((error) => {
    console.error(error);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
