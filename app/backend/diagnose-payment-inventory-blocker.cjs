const { PrismaClient } = require("@prisma/client");
const prisma = new PrismaClient();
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
      paymentReceipts: true,
      taxInvoice: true,
    },
  }).catch(async () => {
    return prisma.order.findUnique({
      where: { id: orderId },
      include: {
        items: {
          include: {
            menuItem: true,
          },
        },
        productionTickets: true,
        taxInvoice: true,
      },
    });
  });
  console.log("\n===== ORDER =====");
  console.dir(order, { depth: null });
  console.log("\n===== PRISMA MODEL DELEGATES =====");
  console.log(
    Object.keys(prisma)
      .filter((key) => !key.startsWith("_") && !key.startsWith("$"))
      .sort()
  );
}
main()
  .catch((error) => {
    console.error(error);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
