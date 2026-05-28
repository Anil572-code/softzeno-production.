const { PrismaClient } = require("@prisma/client");
const prisma = new PrismaClient();
function n(value) {
  if (value === null || value === undefined) return 0;
  if (typeof value === "object" && typeof value.toString === "function") {
    return Number(value.toString());
  }
  return Number(value);
}
async function main() {
  const orderId = process.argv[2];
  const order = await prisma.order.findUnique({
    where: { id: orderId },
    include: {
      items: { include: { menuItem: true } },
      productionTickets: true,
      taxInvoice: true,
    },
  });
  if (!order) {
    console.log("Order not found");
    return;
  }
  console.log("\n===== ORDER STATUS =====");
  console.dir({
    id: order.id,
    orderNumber: order.orderNumber,
    status: order.status,
    taxInvoiceId: order.taxInvoice?.id || null,
    productionTickets: order.productionTickets.map((t) => ({
      id: t.id,
      ticketNumber: t.ticketNumber,
      status: t.status,
    })),
  }, { depth: null });
  const reservations = await prisma.inventoryStockReservation.findMany({
    where: {
      orderId,
      status: "DRAFT",
    },
    orderBy: { createdAt: "asc" },
  });
  console.log("\n===== DRAFT RESERVATIONS =====");
  console.dir(reservations.map((r) => ({
    id: r.id,
    inventoryItemId: r.inventoryItemId,
    quantity: n(r.quantity),
    status: r.status,
  })), { depth: null });
  const grouped = new Map();
  for (const r of reservations) {
    const current = grouped.get(r.inventoryItemId) || 0;
    grouped.set(r.inventoryItemId, current + n(r.quantity));
  }
  console.log("\n===== REQUIRED VS BATCH AVAILABLE =====");
  for (const [inventoryItemId, requiredQty] of grouped.entries()) {
    const item = await prisma.inventoryItem.findUnique({
      where: { id: inventoryItemId },
    });
    const batches = await prisma.inventoryStockBatch.findMany({
      where: {
        itemId: inventoryItemId,
        quantityRemaining: { gt: 0 },
      },
      orderBy: [{ createdAt: "asc" }, { expiryDate: "asc" }],
    });
    const batchAvailable = batches.reduce(
      (sum, batch) => sum + n(batch.quantityRemaining),
      0
    );
    console.dir({
      inventoryItemId,
      itemName: item?.name,
      unit: item?.unit,
      currentStock: n(item?.currentStock),
      requiredQty,
      batchAvailable,
      missingBatchQty: Math.max(0, requiredQty - batchAvailable),
      batches: batches.map((batch) => ({
        id: batch.id,
        batchCode: batch.batchCode,
        quantityReceived: n(batch.quantityReceived),
        quantityRemaining: n(batch.quantityRemaining),
        expiryDate: batch.expiryDate,
        sourceType: batch.sourceType,
      })),
    }, { depth: null });
  }
}
main()
  .catch((error) => {
    console.error(error);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
