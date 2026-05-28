const fs = require("fs");
const path = require("path");
const file = path.join(
  process.cwd(),
  "app",
  "backend",
  "src",
  "modules",
  "orders",
  "services",
  "orders.service.ts"
);
if (!fs.existsSync(file)) {
  throw new Error("Cannot find orders.service.ts at: " + file);
}
let text = fs.readFileSync(file, "utf8");
const backup = `${file}.bak-phase2a-complete-order-transaction-${new Date()
  .toISOString()
  .replace(/[:.]/g, "-")}`;
fs.copyFileSync(file, backup);
const startNeedle = "  async completeOrder(businessId: string, orderId: string) {";
const endNeedle = "async cancelOrder(businessId: string, orderId: string)";
const start = text.indexOf(startNeedle);
if (start === -1) {
  throw new Error("Could not find completeOrder start block.");
}
const end = text.indexOf(endNeedle, start);
if (end === -1) {
  throw new Error("Could not find cancelOrder after completeOrder.");
}
const replacement = `  async completeOrderInTransaction(
    tx: Prisma.TransactionClient,
    businessId: string,
    orderId: string,
  ) {
    const order = await tx.order.findFirst({
      where: {
        id: orderId,
        businessId,
      },
      include: {
        productionTickets: true,
        items: true,
      },
    });
    if (!order) {
      throw new NotFoundException('Order not found');
    }
    if (order.status === OrderStatus.COMPLETED) {
      throw new BadRequestException('Order is already completed');
    }
    if (order.status === OrderStatus.CANCELLED) {
      throw new BadRequestException('Cancelled order cannot be completed');
    }
    if (order.items.length === 0) {
      throw new BadRequestException('Order has no items');
    }
    if (order.productionTickets.length === 0) {
      throw new BadRequestException(
        'Order has not been sent to production yet',
      );
    }
    const hasUnfinishedTickets = order.productionTickets.some(
      (ticket) =>
        ticket.status !== ProductionTicketStatus.COMPLETED &&
        ticket.status !== ProductionTicketStatus.CANCELLED,
    );
    if (hasUnfinishedTickets) {
      throw new BadRequestException(
        'All production tickets must be completed before completing the order',
      );
    }
    await this.consumeInventoryReservations(tx, businessId, orderId);
    const completedOrder = await tx.order.update({
      where: {
        id: orderId,
      },
      data: {
        status: OrderStatus.COMPLETED,
      },
      include: {
        table: true,
        items: {
          include: {
            menuItem: {
              include: {
                category: true,
                department: true,
              },
            },
          },
        },
        productionTickets: {
          include: {
            department: true,
            items: {
              include: {
                orderItem: {
                  include: {
                    menuItem: true,
                  },
                },
              },
            },
          },
        },
      },
    });
    if (completedOrder.tableId) {
      const activeOrdersOnTable = await tx.order.count({
        where: {
          businessId,
          tableId: completedOrder.tableId,
          status: {
            in: [OrderStatus.OPEN, OrderStatus.SENT_TO_KITCHEN],
          },
        },
      });
      if (activeOrdersOnTable === 0) {
        await tx.restaurantTable.update({
          where: {
            id: completedOrder.tableId,
          },
          data: {
            status: 'Free',
          },
        });
      }
    }
    return completedOrder;
  }
  async completeOrder(businessId: string, orderId: string) {
    return this.prisma.$transaction((tx: Prisma.TransactionClient) =>
      this.completeOrderInTransaction(tx, businessId, orderId),
    );
  }
`;
text = text.slice(0, start) + replacement + text.slice(end);
fs.writeFileSync(file, text, "utf8");
console.log("OrdersService Phase 2A transaction-safe completion refactor applied.");
console.log("Backup created:");
console.log(backup);
