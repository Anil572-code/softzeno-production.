const { PrismaClient, ProductionTicketStatus } = require("@prisma/client");
const prisma = new PrismaClient();
const orderId = process.argv[2];
if (!orderId) {
  console.error("Usage: node tools/complete-order-tickets.cjs <orderId>");
  process.exit(1);
}
async function main() {
  const result = await prisma.productionTicket.updateMany({
    where: { orderId },
    data: {
      status: ProductionTicketStatus.COMPLETED,
      completedAt: new Date(),
    },
  });
  console.log("Production tickets marked completed:", result.count);
}
main()
  .catch((error) => {
    console.error(error);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
