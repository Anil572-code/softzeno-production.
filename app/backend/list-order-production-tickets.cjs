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
    orderBy: { createdAt: "asc" },
  });
  const rows = tickets.map((ticket) => ({
    id: ticket.id,
    ticketNumber: ticket.ticketNumber,
    status: ticket.status,
    department: ticket.department?.name,
    startedAt: ticket.startedAt,
    completedAt: ticket.completedAt,
    items: ticket.items.map((item) => ({
      name: item.orderItem.menuItem.name,
      quantity: item.quantity,
      status: item.status,
    })),
  }));
  console.log(JSON.stringify(rows, null, 2));
}
main()
  .catch((error) => {
    console.error(error);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
