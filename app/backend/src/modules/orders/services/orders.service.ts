import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  OrderItemStatus,
  OrderStatus,
  Prisma,
  ProductionTicketStatus,
} from '@prisma/client';
import { PrismaService } from '../../../database/prisma/prisma.service';
import { CreateOrderDto } from '../dto/create-order.dto';
import { AddOrderItemDto } from '../dto/add-order-item.dto';

@Injectable()
export class OrdersService {
  constructor(private readonly prisma: PrismaService) {}

  async createOrder(businessId: string, dto: CreateOrderDto) {
  return this.prisma.$transaction(async (tx: Prisma.TransactionClient) => {
    if (dto.tableId) {
      const table = await tx.restaurantTable.findFirst({
        where: {
          id: dto.tableId,
          businessId,
        },
      });

      if (!table) {
        throw new NotFoundException('Table not found');
      }

      if (table.status === 'Occupied' || table.status === 'OCCUPIED') {
  throw new BadRequestException('Table is already occupied');
}
    }

    const lastOrder = await tx.order.findFirst({
      where: { businessId },
      orderBy: { orderNumber: 'desc' },
    });

    const nextOrderNumber = (lastOrder?.orderNumber ?? 0) + 1;

    const order = await tx.order.create({
      data: {
        businessId,
        tableId: dto.tableId,
        orderNumber: nextOrderNumber,
        customerName: dto.customerName,
        customerPhone: dto.customerPhone,
        note: dto.note,
        status: OrderStatus.OPEN,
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
            items: true,
          },
        },
      },
    });

    if (dto.tableId) {
      await tx.restaurantTable.update({
        where: {
          id: dto.tableId,
        },
        data: {
          status: 'Occupied',
        },
      });
    }

    return order;
  });
}

  async getOpenOrders(businessId: string) {
    return this.prisma.order.findMany({
      where: {
        businessId,
        status: {
          in: [OrderStatus.OPEN, OrderStatus.SENT_TO_KITCHEN],
        },
      },
      orderBy: {
        createdAt: 'desc',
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
  }

  async getOrderById(businessId: string, orderId: string) {
    const order = await this.prisma.order.findFirst({
      where: {
        id: orderId,
        businessId,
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

    if (!order) {
      throw new NotFoundException('Order not found');
    }

    return order;
  }

  async addItemToOrder(
    businessId: string,
    orderId: string,
    dto: AddOrderItemDto,
  ) {
    const order = await this.prisma.order.findFirst({
      where: {
        id: orderId,
        businessId,
      },
    });

    if (!order) {
      throw new NotFoundException('Order not found');
    }

    if (
      order.status === OrderStatus.COMPLETED ||
      order.status === OrderStatus.CANCELLED
    ) {
      throw new BadRequestException('Cannot add item to closed order');
    }

    const menuItem = await this.prisma.menuItem.findFirst({
      where: {
        id: dto.menuItemId,
        businessId,
        isDeleted: false,
        isAvailable: true,
        showInPOS: true,
      },
    });

    if (!menuItem) {
      throw new NotFoundException('Menu item not found or unavailable');
    }

    const unitPrice = menuItem.price;
    const totalPrice = new Prisma.Decimal(menuItem.price).mul(dto.quantity);

    return this.prisma.orderItem.create({
      data: {
        businessId,
        orderId,
        menuItemId: dto.menuItemId,
        quantity: dto.quantity,
        unitPrice,
        totalPrice,
        note: dto.note,
        status: OrderItemStatus.PENDING,
      },
      include: {
        menuItem: {
          include: {
            category: true,
            department: true,
          },
        },
      },
    });
  }

  async sendOrderToProduction(businessId: string, orderId: string) {
    const order = await this.prisma.order.findFirst({
      where: {
        id: orderId,
        businessId,
      },
      include: {
        items: {
          where: {
            status: OrderItemStatus.PENDING,
          },
          include: {
            menuItem: {
              include: {
                department: true,
              },
            },
          },
        },
      },
    });

    if (!order) {
      throw new NotFoundException('Order not found');
    }

    if (order.status === OrderStatus.COMPLETED) {
      throw new BadRequestException('Completed order cannot be sent again');
    }

    if (order.status === OrderStatus.CANCELLED) {
      throw new BadRequestException('Cancelled order cannot be sent');
    }

    if (order.items.length === 0) {
      throw new BadRequestException('No pending items to send');
    }

    return this.prisma.$transaction(async (tx: Prisma.TransactionClient) => {
      const groupedItems = new Map<string, typeof order.items>();

      for (const item of order.items) {
        const departmentId = item.menuItem.departmentId;

        const existing = groupedItems.get(departmentId) ?? [];
        existing.push(item);
        groupedItems.set(departmentId, existing);
      }

      const createdTickets = [];

      for (const [departmentId, items] of groupedItems.entries()) {
        const department = items[0].menuItem.department;

        const lastTicket = await tx.productionTicket.findFirst({
          where: { businessId },
          orderBy: { ticketNumber: 'desc' },
        });

        const nextTicketNumber = (lastTicket?.ticketNumber ?? 0) + 1;

        const ticket = await tx.productionTicket.create({
          data: {
            businessId,
            orderId,
            departmentId,
            ticketType: department.ticketType,
            ticketNumber: nextTicketNumber,
            status: ProductionTicketStatus.PENDING,
            items: {
              create:items.map((item: (typeof order.items)[number]) => ({
  orderItemId: item.id,
  quantity: item.quantity,
  note: item.note,
})),
            },
          },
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
        });

        createdTickets.push(ticket);
      }

      await tx.orderItem.updateMany({
        where: {
          businessId,
          orderId,
          status: OrderItemStatus.PENDING,
        },
        data: {
          status: OrderItemStatus.SENT,
        },
      });

      await tx.order.update({
        where: {
          id: orderId,
        },
        data: {
          status: OrderStatus.SENT_TO_KITCHEN,
        },
      });

      return {
        message: 'Order sent to production successfully',
        tickets: createdTickets,
      };
    });
  }
  async completeOrder(businessId: string, orderId: string) {
  const order = await this.prisma.order.findFirst({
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

  return this.prisma.$transaction(async (tx: Prisma.TransactionClient) => {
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
  });
}
async cancelOrder(businessId: string, orderId: string) {
  const order = await this.prisma.order.findFirst({
    where: {
      id: orderId,
      businessId,
    },
    include: {
      productionTickets: true,
    },
  });

  if (!order) {
    throw new NotFoundException('Order not found');
  }

  if (order.status === OrderStatus.COMPLETED) {
    throw new BadRequestException('Completed order cannot be cancelled');
  }

  if (order.status === OrderStatus.CANCELLED) {
    throw new BadRequestException('Order is already cancelled');
  }

  const hasActiveTickets = order.productionTickets.some(
    (ticket) =>
      ticket.status !== ProductionTicketStatus.CANCELLED &&
      ticket.status !== ProductionTicketStatus.COMPLETED,
  );

  if (hasActiveTickets) {
    throw new BadRequestException(
      'Order has active production tickets and cannot be cancelled directly',
    );
  }

  return this.prisma.$transaction(async (tx: Prisma.TransactionClient) => {
    const cancelledOrder = await tx.order.update({
      where: {
        id: orderId,
      },
      data: {
        status: OrderStatus.CANCELLED,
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

    if (cancelledOrder.tableId) {
      const activeOrdersOnTable = await tx.order.count({
        where: {
          businessId,
          tableId: cancelledOrder.tableId,
          status: {
            in: [OrderStatus.OPEN, OrderStatus.SENT_TO_KITCHEN],
          },
        },
      });

      if (activeOrdersOnTable === 0) {
        await tx.restaurantTable.update({
          where: {
            id: cancelledOrder.tableId,
          },
          data: {
            status: 'Free',
          },
        });
      }
    }

    return cancelledOrder;
  });
}
}