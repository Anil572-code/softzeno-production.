import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../../database/prisma/prisma.service';
import { CreateTableReservationDto } from '../dto/create-table-reservation.dto';
import { UpdateTableReservationDto } from '../dto/update-table-reservation.dto';
@Injectable()
export class TableReservationsService {
  constructor(private readonly prisma: PrismaService) {}
  private includeReservation() {
    return {
      table: {
        include: {
          area: true,
        },
      },
    };
  }
  async createForTable(
    businessId: string,
    tableId: string,
    dto: CreateTableReservationDto,
  ) {
    const table = await this.prisma.restaurantTable.findFirst({
      where: {
        id: tableId,
        businessId,
      },
    });
    if (!table) {
      throw new NotFoundException('Table not found');
    }
    if (table.status === 'Occupied' || table.status === 'OCCUPIED') {
      throw new BadRequestException('Occupied table cannot be reserved');
    }
    const reservedAt = new Date(dto.reservedAt);
    if (Number.isNaN(reservedAt.getTime())) {
      throw new BadRequestException('Invalid reservation date/time');
    }
    const activeReservation = await this.prisma.tableReservation.findFirst({
      where: {
        businessId,
        tableId,
        status: 'RESERVED',
      },
    });
    if (activeReservation) {
      throw new BadRequestException('Table already has an active reservation');
    }
    return this.prisma.$transaction(async (tx: Prisma.TransactionClient) => {
      const reservation = await tx.tableReservation.create({
        data: {
          businessId,
          tableId,
          customerName: dto.customerName.trim(),
          customerPhone: dto.customerPhone?.trim() || null,
          guests: Number(dto.guests || 1),
          reservedAt,
          note: dto.note?.trim() || null,
          status: 'RESERVED',
        },
        include: this.includeReservation(),
      });
      await tx.restaurantTable.update({
        where: { id: tableId },
        data: { status: 'Reserved' },
      });
      return reservation;
    });
  }
  async getToday(businessId: string) {
    const start = new Date();
    start.setHours(0, 0, 0, 0);
    const end = new Date(start);
    end.setDate(end.getDate() + 1);
    return this.prisma.tableReservation.findMany({
      where: {
        businessId,
        reservedAt: {
          gte: start,
          lt: end,
        },
        status: {
          in: ['RESERVED', 'SEATED'],
        },
      },
      orderBy: {
        reservedAt: 'asc',
      },
      include: this.includeReservation(),
    });
  }
  async getActiveForTable(businessId: string, tableId: string) {
    return this.prisma.tableReservation.findFirst({
      where: {
        businessId,
        tableId,
        status: 'RESERVED',
      },
      orderBy: {
        reservedAt: 'asc',
      },
      include: this.includeReservation(),
    });
  }
  async update(
    businessId: string,
    reservationId: string,
    dto: UpdateTableReservationDto,
  ) {
    const existing = await this.prisma.tableReservation.findFirst({
      where: {
        id: reservationId,
        businessId,
      },
    });
    if (!existing) {
      throw new NotFoundException('Reservation not found');
    }
    const data: Prisma.TableReservationUpdateInput = {};
    if (dto.customerName !== undefined) data.customerName = dto.customerName.trim();
    if (dto.customerPhone !== undefined) data.customerPhone = dto.customerPhone?.trim() || null;
    if (dto.guests !== undefined) data.guests = Number(dto.guests || 1);
    if (dto.note !== undefined) data.note = dto.note?.trim() || null;
    if (dto.status !== undefined) data.status = dto.status;
    if (dto.reservedAt !== undefined) {
      const reservedAt = new Date(dto.reservedAt);
      if (Number.isNaN(reservedAt.getTime())) {
        throw new BadRequestException('Invalid reservation date/time');
      }
      data.reservedAt = reservedAt;
    }
    return this.prisma.tableReservation.update({
      where: {
        id: reservationId,
      },
      data,
      include: this.includeReservation(),
    });
  }
  async seat(businessId: string, reservationId: string) {
    const reservation = await this.prisma.tableReservation.findFirst({
      where: {
        id: reservationId,
        businessId,
      },
    });
    if (!reservation) {
      throw new NotFoundException('Reservation not found');
    }
    if (reservation.status !== 'RESERVED') {
      throw new BadRequestException('Only reserved reservations can be seated');
    }
    return this.prisma.$transaction(async (tx: Prisma.TransactionClient) => {
      const seated = await tx.tableReservation.update({
        where: { id: reservationId },
        data: {
          status: 'SEATED',
          seatedAt: new Date(),
        },
        include: this.includeReservation(),
      });
      await tx.restaurantTable.update({
        where: { id: reservation.tableId },
        data: { status: 'Occupied' },
      });
      return seated;
    });
  }
  async cancel(businessId: string, reservationId: string) {
    const reservation = await this.prisma.tableReservation.findFirst({
      where: {
        id: reservationId,
        businessId,
      },
    });
    if (!reservation) {
      throw new NotFoundException('Reservation not found');
    }
    if (reservation.status === 'CANCELLED') {
      throw new BadRequestException('Reservation is already cancelled');
    }
    return this.prisma.$transaction(async (tx: Prisma.TransactionClient) => {
      const cancelled = await tx.tableReservation.update({
        where: { id: reservationId },
        data: {
          status: 'CANCELLED',
          cancelledAt: new Date(),
        },
        include: this.includeReservation(),
      });
      const activeOrderCount = await tx.order.count({
        where: {
          businessId,
          tableId: reservation.tableId,
          status: {
            in: ['OPEN', 'SENT_TO_KITCHEN'],
          },
        },
      });
      const activeReservationCount = await tx.tableReservation.count({
        where: {
          businessId,
          tableId: reservation.tableId,
          status: 'RESERVED',
          id: {
            not: reservationId,
          },
        },
      });
      if (activeOrderCount === 0 && activeReservationCount === 0) {
        await tx.restaurantTable.update({
          where: { id: reservation.tableId },
          data: { status: 'Free' },
        });
      }
      return cancelled;
    });
  }
}
