const { PrismaClient } = require("@prisma/client");
const prisma = new PrismaClient();
function safeNumber(value) {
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
      items: {
        include: {
          menuItem: true,
        },
      },
      productionTickets: true,
      taxInvoice: true,
      paymentReceipts: true,
    },
  });
  console.log("\n===== ORDER SUMMARY =====");
  console.dir({
    id: order?.id,
    orderNumber: order?.orderNumber,
    status: order?.status,
    taxInvoice: order?.taxInvoice,
    paymentReceipts: order?.paymentReceipts,
    productionTickets: order?.productionTickets?.map((ticket) => ({
      id: ticket.id,
      ticketNumber: ticket.ticketNumber,
      status: ticket.status,
    })),
    items: order?.items?.map((item) => ({
      orderItemId: item.id,
      menuItemId: item.menuItemId,
      menuItemName: item.menuItem?.name,
      quantity: item.quantity,
      unitPrice: safeNumber(item.unitPrice),
      totalPrice: safeNumber(item.totalPrice),
    })),
  }, { depth: null });
  const menuItemIds = [...new Set((order?.items || []).map((item) => item.menuItemId))];
  console.log("\n===== RECIPE INGREDIENTS FOR ORDER MENU ITEMS =====");
  const recipes = await prisma.inventoryRecipeIngredient.findMany({
    where: {
      menuItemId: { in: menuItemIds },
    },
    include: {
      inventoryItem: true,
    },
  });
  console.dir(recipes, { depth: null });
  const inventoryItemIds = [...new Set(recipes.map((recipe) => recipe.inventoryItemId))];
  console.log("\n===== INVENTORY ITEMS USED BY RECIPES =====");
  const inventoryItems = await prisma.inventoryItem.findMany({
    where: {
      id: { in: inventoryItemIds },
    },
  });
  console.dir(inventoryItems, { depth: null });
  console.log("\n===== STOCK BATCHES FOR RECIPE ITEMS =====");
  const batches = await prisma.inventoryStockBatch.findMany({
    where: {
      inventoryItemId: { in: inventoryItemIds },
    },
    orderBy: {
      createdAt: "asc",
    },
  });
  console.dir(batches, { depth: null });
  console.log("\n===== STOCK RESERVATIONS FOR THIS ORDER =====");
  const reservations = await prisma.inventoryStockReservation.findMany({
    where: {
      orderId,
    },
  });
  console.dir(reservations, { depth: null });
}
main()
  .catch((error) => {
    console.error(error);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
