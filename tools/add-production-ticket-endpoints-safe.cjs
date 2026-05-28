const fs = require("fs");
const path = require("path");
const root = process.cwd();
const controllerFile = path.join(
  root,
  "app",
  "backend",
  "src",
  "modules",
  "orders",
  "controllers",
  "orders.controller.ts"
);
const serviceFile = path.join(
  root,
  "app",
  "backend",
  "src",
  "modules",
  "orders",
  "services",
  "orders.service.ts"
);
for (const file of [controllerFile, serviceFile]) {
  if (!fs.existsSync(file)) {
    throw new Error("Missing file: " + file);
  }
  fs.copyFileSync(
    file,
    `${file}.bak-kot-ticket-endpoints-${new Date()
      .toISOString()
      .replace(/[:.]/g, "-")}`
  );
}
function ensureNestImport(text, names) {
  return text.replace(
    /import\s*\{([\s\S]*?)\}\s*from\s*'@nestjs\/common';/,
    (full, imports) => {
      const parts = imports
        .split(",")
        .map((x) => x.trim())
        .filter(Boolean);
      for (const name of names) {
        if (!parts.includes(name)) parts.push(name);
      }
      return `import {\n  ${parts.sort().join(",\n  ")}\n} from '@nestjs/common';`;
    }
  );
}
let controller = fs.readFileSync(controllerFile, "utf8");
controller = ensureNestImport(controller, ["Body", "Param", "Patch", "Req"]);
if (!controller.includes("production-tickets/:ticketId/complete")) {
  const routeBlock = `
  @Patch('production-tickets/:ticketId/start')
  @Roles('OWNER', 'MANAGER', 'KITCHEN')
  startProductionTicket(
    @Req() req: AuthRequest,
    @Param('ticketId') ticketId: string,
  ) {
    return this.ordersService.startProductionTicket(
      req.user.businessId,
      req.user.userId,
      ticketId,
    );
  }
  @Patch('production-tickets/:ticketId/complete')
  @Roles('OWNER', 'MANAGER', 'KITCHEN')
  completeProductionTicket(
    @Req() req: AuthRequest,
    @Param('ticketId') ticketId: string,
  ) {
    return this.ordersService.completeProductionTicket(
      req.user.businessId,
      req.user.userId,
      ticketId,
    );
  }
  @Patch('production-tickets/:ticketId/cancel')
  @Roles('OWNER', 'MANAGER')
  cancelProductionTicket(
    @Req() req: AuthRequest,
    @Param('ticketId') ticketId: string,
    @Body('reason') reason?: string,
  ) {
    return this.ordersService.cancelProductionTicket(
      req.user.businessId,
      req.user.userId,
      ticketId,
      reason,
    );
  }
`;
  const markers = [
    "  @Patch(':id/send-to-production')",
    "  @Patch(':id/complete')",
    "  @Post()",
  ];
  const marker = markers.find((item) => controller.includes(item));
  if (!marker) {
    throw new Error("Could not find safe insertion marker in orders.controller.ts");
  }
  controller = controller.replace(marker, routeBlock + marker);
}
fs.writeFileSync(controllerFile, controller, "utf8");
let service = fs.readFileSync(serviceFile, "utf8");
if (!service.includes("async completeProductionTicket(")) {
  const methods = `
  private async findProductionTicketForAction(
    tx: Prisma.TransactionClient,
    businessId: string,
    ticketId: string,
  ) {
    const ticket = await tx.productionTicket.findFirst({
      where: {
        id: ticketId,
        businessId,
      },
      include: {
        order: true,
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
    if (!ticket) {
      throw new NotFoundException('Production ticket not found');
    }
    if (ticket.order.status === OrderStatus.COMPLETED) {
      throw new BadRequestException('Completed order ticket cannot be changed');
    }
    if (ticket.order.status === OrderStatus.CANCELLED) {
      throw new BadRequestException('Cancelled order ticket cannot be changed');
    }
    return ticket;
  }
  async startProductionTicket(
    businessId: string,
    userId: string,
    ticketId: string,
  ) {
    return this.prisma.$transaction(async (tx: Prisma.TransactionClient) => {
      const ticket = await this.findProductionTicketForAction(
        tx,
        businessId,
        ticketId,
      );
      if (ticket.status === ProductionTicketStatus.COMPLETED) {
        throw new BadRequestException('Completed ticket cannot be started');
      }
      if (ticket.status === ProductionTicketStatus.CANCELLED) {
        throw new BadRequestException('Cancelled ticket cannot be started');
      }
      if (ticket.status === ProductionTicketStatus.IN_PROGRESS) {
        throw new BadRequestException('Ticket is already in progress');
      }
      return tx.productionTicket.update({
        where: { id: ticket.id },
        data: {
          status: ProductionTicketStatus.IN_PROGRESS,
          startedAt: new Date(),
          startedByUserId: userId,
        },
        include: {
          order: true,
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
    });
  }
  async completeProductionTicket(
    businessId: string,
    userId: string,
    ticketId: string,
  ) {
    return this.prisma.$transaction(async (tx: Prisma.TransactionClient) => {
      const ticket = await this.findProductionTicketForAction(
        tx,
        businessId,
        ticketId,
      );
      if (ticket.status === ProductionTicketStatus.COMPLETED) {
        throw new BadRequestException('Ticket is already completed');
      }
      if (ticket.status === ProductionTicketStatus.CANCELLED) {
        throw new BadRequestException('Cancelled ticket cannot be completed');
      }
      const now = new Date();
      return tx.productionTicket.update({
        where: { id: ticket.id },
        data: {
          status: ProductionTicketStatus.COMPLETED,
          startedAt: ticket.startedAt ?? now,
          startedByUserId: ticket.startedByUserId ?? userId,
          completedAt: now,
          completedByUserId: userId,
        },
        include: {
          order: true,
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
    });
  }
  async cancelProductionTicket(
    businessId: string,
    userId: string,
    ticketId: string,
    reason?: string,
  ) {
    const cleanReason = String(reason ?? '').trim();
    if (!cleanReason) {
      throw new BadRequestException('Cancellation reason is required');
    }
    return this.prisma.$transaction(async (tx: Prisma.TransactionClient) => {
      const ticket = await this.findProductionTicketForAction(
        tx,
        businessId,
        ticketId,
      );
      if (ticket.status === ProductionTicketStatus.COMPLETED) {
        throw new BadRequestException('Completed ticket cannot be cancelled');
      }
      if (ticket.status === ProductionTicketStatus.CANCELLED) {
        throw new BadRequestException('Ticket is already cancelled');
      }
      return tx.productionTicket.update({
        where: { id: ticket.id },
        data: {
          status: ProductionTicketStatus.CANCELLED,
          cancelledAt: new Date(),
          cancelledByUserId: userId,
          cancelReason: cleanReason,
        },
        include: {
          order: true,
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
    });
  }
`;
  const marker = "  async completeOrderInTransaction(";
  if (!service.includes(marker)) {
    throw new Error("Could not find completeOrderInTransaction marker in orders.service.ts");
  }
  service = service.replace(marker, methods + marker);
}
fs.writeFileSync(serviceFile, service, "utf8");
console.log("Production ticket endpoints added safely.");
