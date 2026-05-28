const { PrismaClient } = require("@prisma/client");
const prisma = new PrismaClient();
async function main() {
  const tableIds = [
    "cmparg2j60009tumwlu4wt74p", // T-6
    "cmparg3u2000btumwlt99rrvg", // T-7
  ];
  await prisma.order.updateMany({
    where: {
      tableId: { in: tableIds },
      status: "OPEN",
      items: { none: {} },
    },
    data: {
      status: "CANCELLED",
    },
  });
  await prisma.restaurantTable.updateMany({
    where: {
      id: { in: tableIds },
    },
    data: {
      status: "Free",
    },
  });
  const tables = await prisma.restaurantTable.findMany({
    where: { id: { in: tableIds } },
    select: { id: true, name: true, status: true, seats: true },
  });
  console.table(tables);
}
main()
  .catch((error) => {
    console.error(error);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
