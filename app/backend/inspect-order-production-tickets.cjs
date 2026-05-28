const { PrismaClient } = require("@prisma/client");
const prisma = new PrismaClient();
async function main() {
  const orderId = process.argv[2];
  const tickets = await prisma.productionTicket.findMany({
    where: { orderId },
    include: {
      department: true,
      items: {
        include: {
          orderItem: {
            include: { menuItem: true },
          },
        },
      },
    },
  });
  console.dir(tickets, { depth: null });
}
main()
  .catch((error) => {
    console.error(error);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
