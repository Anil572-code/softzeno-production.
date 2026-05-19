import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { ProductionTicketStatus, ProductionTicketType } from '@prisma/client';
import { PrismaService } from '../../../database/prisma/prisma.service';

@Injectable()
export class ProductionTicketsService {
  constructor(private readonly prisma: PrismaService) {}

  async getAllTickets(businessId: string) {
    return this.prisma.productionTicket.findMany({
      where: {
        businessId,
      },
      orderBy: {
        createdAt: 'desc',
      },
      include: {
        order: {
          include: {
            table: true,
          },
        },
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
  }

  async getPendingTickets(businessId: string, role: string) {
    const ticketTypeFilter = this.getTicketTypeFilterByRole(role);

    return this.prisma.productionTicket.findMany({
      where: {
        businessId,
        status: {
          in: [ProductionTicketStatus.PENDING, ProductionTicketStatus.PRINTED],
        },
        ...(ticketTypeFilter ? { ticketType: ticketTypeFilter } : {}),
      },
      orderBy: {
        createdAt: 'asc',
      },
      include: {
        order: {
          include: {
            table: true,
          },
        },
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
  }

  async getTicketById(businessId: string, ticketId: string) {
    const ticket = await this.prisma.productionTicket.findFirst({
      where: {
        id: ticketId,
        businessId,
      },
      include: {
        order: {
          include: {
            table: true,
          },
        },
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

    return ticket;
  }

  async markPrinted(businessId: string, ticketId: string) {
    const ticket = await this.findTicketOrThrow(businessId, ticketId);

    if (ticket.status === ProductionTicketStatus.CANCELLED) {
      throw new BadRequestException('Cancelled ticket cannot be printed');
    }

    if (ticket.status === ProductionTicketStatus.COMPLETED) {
      throw new BadRequestException('Completed ticket cannot be printed again');
    }

    return this.prisma.productionTicket.update({
      where: {
        id: ticketId,
      },
      data: {
        status: ProductionTicketStatus.PRINTED,
        printedAt: new Date(),
      },
      include: {
        order: {
          include: {
            table: true,
          },
        },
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
  }

  async completeTicket(businessId: string, ticketId: string) {
    const ticket = await this.findTicketOrThrow(businessId, ticketId);

    if (ticket.status === ProductionTicketStatus.CANCELLED) {
      throw new BadRequestException('Cancelled ticket cannot be completed');
    }

    if (ticket.status === ProductionTicketStatus.COMPLETED) {
      throw new BadRequestException('Ticket is already completed');
    }

    return this.prisma.productionTicket.update({
      where: {
        id: ticketId,
      },
      data: {
        status: ProductionTicketStatus.COMPLETED,
        completedAt: new Date(),
      },
      include: {
        order: {
          include: {
            table: true,
          },
        },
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
  }

  async cancelTicket(businessId: string, ticketId: string) {
    const ticket = await this.findTicketOrThrow(businessId, ticketId);

    if (ticket.status === ProductionTicketStatus.COMPLETED) {
      throw new BadRequestException('Completed ticket cannot be cancelled');
    }

    if (ticket.status === ProductionTicketStatus.CANCELLED) {
      throw new BadRequestException('Ticket is already cancelled');
    }

    return this.prisma.productionTicket.update({
      where: {
        id: ticketId,
      },
      data: {
        status: ProductionTicketStatus.CANCELLED,
        cancelledAt: new Date(),
      },
      include: {
        order: {
          include: {
            table: true,
          },
        },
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
  }

  private async findTicketOrThrow(businessId: string, ticketId: string) {
    const ticket = await this.prisma.productionTicket.findFirst({
      where: {
        id: ticketId,
        businessId,
      },
    });

    if (!ticket) {
      throw new NotFoundException('Production ticket not found');
    }

    return ticket;
  }

  private getTicketTypeFilterByRole(role: string): ProductionTicketType | null {
  if (role === 'KITCHEN') {
    return ProductionTicketType.KOT;
  }

  if (role === 'BAR') {
    return ProductionTicketType.BOT;
  }

  return null;
}
}