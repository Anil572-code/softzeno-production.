const { PrismaClient } = require("@prisma/client");
const prisma = new PrismaClient();
function n(value) {
  if (value === null || value === undefined) return 0;
  if (typeof value === "object" && typeof value.toString === "function") return Number(value.toString());
  return Number(value);
}
async function main() {
  const order = await prisma.order.findFirst({
    where: {
      status: { in: ["SENT_TO_KITCHEN", "OPEN"] },
      productionTickets: { some: {} },
    },
    include: {
      items: true,
      productionTickets: true,
    },
    orderBy: { createdAt: "desc" },
  });
  if (!order) {
    console.log(JSON.stringify({ error: "No unpaid production order found. Create/send a fresh POS order first." }));
    return;
  }
  const payableAmount = order.items.reduce((sum, item) => sum + n(item.totalPrice), 0);
  console.log(JSON.stringify({
    orderId: order.id,
    orderNumber: order.orderNumber,
    status: order.status,
    payableAmount,
    tickets: order.productionTickets.map((t) => ({
      id: t.id,
      ticketNumber: t.ticketNumber,
      status: t.status,
    })),
  }, null, 2));
}
main().finally(async () => prisma.$disconnect());
