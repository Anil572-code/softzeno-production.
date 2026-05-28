const { PrismaClient } = require("@prisma/client");
const prisma = new PrismaClient();
const orderId = process.argv[2];
if (!orderId) {
  console.error("Usage: node tools/read-order-reservations.cjs <orderId>");
  process.exit(1);
}
async function main() {
  const rows = await prisma.inventoryStockReservation.findMany({
    where: { orderId },
    orderBy: { createdAt: "asc" },
  });
  console.dir(rows, { depth: null });
}
main()
  .catch((error) => {
    console.error(error);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
