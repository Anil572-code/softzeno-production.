import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  BusinessDayStatus,
  OrderItemStatus,
  OrderStatus,
  Prisma,
} from '@prisma/client';
import { PrismaService } from '../../../database/prisma/prisma.service';
import { CreateTableReservationDto } from '../dto/create-table-reservation.dto';
import { UpdateTableReservationDto, MoveTableReservationDto, CloseTableReservationDto, CloseNoSaleReservationDto } from '../dto/update-table-reservation.dto';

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

  private async acquireTableOperationalLock(
    tx: Prisma.TransactionClient,
    businessId: string,
    tableId: string,
  ) {
    const lockKey = `table-operational:lifecycle:${businessId}:${tableId}`;

    await tx.$queryRaw<Array<{ acquired: number }>>(Prisma.sql`
      WITH advisory_lock AS (
        SELECT pg_advisory_xact_lock(hashtext(${lockKey}))
      )
      SELECT 1::int AS "acquired"
      FROM advisory_lock
    `);
  }

  private async countOperationalOrders(
    tx: Prisma.TransactionClient,
    businessId: string,
    outletId: string,
    tableId: string,
  ) {
    const openBusinessDays = await tx.businessDay.findMany({
      where: {
        businessId,
        outletId,
        status: BusinessDayStatus.OPEN,
      },
      select: {
        id: true,
      },
    });

    const openBusinessDayIds = openBusinessDays.map((day) => day.id);

    if (openBusinessDayIds.length === 0) {
      return 0;
    }

    return tx.order.count({
      where: {
        businessId,
        tableId,
        businessDayId: {
          in: openBusinessDayIds,
        },
        OR: [
          {
            status: OrderStatus.SENT_TO_KITCHEN,
          },
          {
            status: { in: [OrderStatus.BILLED, OrderStatus.SETTLED] },
          },
          {
            status: OrderStatus.OPEN,
            items: {
              some: {
                status: {
                  not: OrderItemStatus.CANCELLED,
                },
              },
            },
          },
        ],
      },
    });
  }

  private validateGuestCount(guests: number, seats: number) {
    if (!Number.isInteger(guests) || guests < 1 || guests > seats) {
      throw new BadRequestException(`Guest count must be between 1 and ${seats} for this table.`);
    }
  }

  private cleanCustomerName(value: string) {
    const customerName = String(value ?? '').trim();

    if (!customerName) {
      throw new BadRequestException('Customer name is required');
    }

    return customerName.slice(0, 120);
  }

  private async requireActiveLayoutTable(
    tx: Prisma.TransactionClient,
    businessId: string,
    outletId: string,
    tableId: string,
  ) {
    const table = await tx.restaurantTable.findFirst({
      where: {
        id: tableId,
        businessId,
        outletId,
        areaId: {
          not: null,
        },
      },
    });

    if (!table) {
      throw new NotFoundException('Table not found');
    }

    return table;
  }

  async createForTable(
    businessId: string,
    outletId: string,
    tableId: string,
    dto: CreateTableReservationDto,
    actorUserId?: string,
  ) {
    const reservedAt = new Date(dto.reservedAt);

    if (Number.isNaN(reservedAt.getTime())) {
      throw new BadRequestException('Invalid reservation date/time');
    }

    const customerName = this.cleanCustomerName(dto.customerName);

    return this.prisma.$transaction(async (tx: Prisma.TransactionClient) => {
      await this.acquireTableOperationalLock(tx, businessId, tableId);

      const table = await this.requireActiveLayoutTable(tx, businessId, outletId, tableId);
      this.validateGuestCount(dto.guests, table.seats);

      const [activeReservation, activeOrderCount] = await Promise.all([
        tx.tableReservation.findFirst({
          where: {
            businessId,
            tableId,
            table: { outletId },
            status: { in: ['RESERVED', 'SEATED'] },
          },
          orderBy: [{ reservedAt: 'asc' }, { createdAt: 'asc' }],
        }),
        this.countOperationalOrders(tx, businessId, outletId, tableId),
      ]);

      if (activeOrderCount > 0) {
        throw new ConflictException({
          code: 'TABLE_OPERATIONALLY_OCCUPIED',
          message:
            'This table has an active restaurant order and cannot be reserved until the order is settled, completed, cancelled, or transferred.',
        });
      }

      if (activeReservation) {
        throw new ConflictException({
          code: 'TABLE_ACTIVE_RESERVATION_EXISTS',
          reservationId: activeReservation.id,
          message: 'Table already has an active reservation',
        });
      }

      const reservation = await tx.tableReservation.create({
        data: {
          businessId,
          tableId,
          customerName,
          customerPhone: dto.customerPhone?.trim() || null,
          guests: Number(dto.guests || 1),
          reservedAt,
          note: dto.note?.trim() || null,
          status: 'RESERVED',
        },
        include: this.includeReservation(),
      });

      await tx.restaurantTable.update({
        where: {
          id: tableId,
        },
        data: {
          status: 'Reserved',
        },
      });

      if (actorUserId) await tx.platformAuditLog.create({ data: {
        actorUserId, targetBusinessId: businessId, action: 'TABLE_RESERVATION_CREATED',
        entityType: 'TableReservation', entityId: reservation.id,
        description: 'A table reservation was created.',
        afterState: { tableId, status: 'RESERVED', guests: reservation.guests, reservedAt: reservedAt.toISOString() },
        metadata: { outletId, reservationId: reservation.id },
      } });
      return reservation;
    });
  }

  async history(businessId: string, outletId: string, query: { from?: string; to?: string; status?: string; search?: string; page?: string; outcome?: string; orderRef?: string; mode?: string }) {
    const { from, to, status, search, page, outcome, orderRef, mode } = query;
    if ([from, to, status, search, page, outcome, orderRef, mode].some(v => v !== undefined && typeof v !== 'string')) throw new BadRequestException('Invalid history filters.');
    const start = from ? new Date(from) : undefined;
    const end = to ? new Date(to) : undefined;
    const pageNumber = page === undefined ? 1 : Number(page);
    const exporting = mode === 'export';
    if ((start && !Number.isFinite(start.getTime())) || (end && !Number.isFinite(end.getTime())) ||
        (start && end && start >= end) || !Number.isSafeInteger(pageNumber) || pageNumber < 1 || pageNumber > 10000 ||
        (search && search.length > 120) || (orderRef && orderRef.length > 120) ||
        (mode && mode !== 'export') || (exporting && pageNumber !== 1)) throw new BadRequestException('Invalid history filters.');
    if (status && !['RESERVED','SEATED','CANCELLED','COMPLETED'].includes(status)) throw new BadRequestException('Invalid reservation status.');
    if (outcome && !['NO_SHOW','CANCELLED','CANCELLED_UNCLASSIFIED','NO_SALE','COMPLETED'].includes(outcome)) throw new BadRequestException('Invalid reservation outcome.');
    const term = search?.trim();
    const ref = orderRef?.trim();
    const numberText = ref?.replace(/^#/, '') || '';
    const orderNumber = /^\d+$/.test(numberText) && Number(numberText) > 0 && Number(numberText) <= 2147483647 ? Number(numberText) : null;
    const orderMatch = orderNumber === null ? Prisma.sql`o."id" = ${ref || ""}` : Prisma.sql`(o."id" = ${ref} OR o."orderNumber" = ${orderNumber})`;
    const limit = exporting ? 500 : 25;
    const offset = exporting ? 0 : (pageNumber - 1) * limit;
    // Search only explicit lifecycle associations; never infer a link from a reused table.
    // All user input is a bound parameter. Outcome is based on recorded audit, not an inferred sale.
    const linkActions = Prisma.join(['RESERVATION_SEATED_WITH_ORDER','RESERVATION_ORDER_CONTINUED','RESERVATION_RESTORED_AFTER_EMPTY_ENTRY','RESERVATION_NO_SALE_DEPARTURE','TRANSFER_TABLE']);
    const rows = await this.prisma.$queryRaw<Array<{
      id: string; tableId: string; customerName: string; guests: number; status: string;
      reservedAt: Date; seatedAt: Date | null; cancelledAt: Date | null; completedAt: Date | null;
      updatedAt: Date; createdAt: Date; tableName: string; outcome: string | null; orderNumbers: number[];
    }>>(Prisma.sql`
      WITH scoped AS (
        SELECT r."id", r."tableId", r."customerName", r."guests", r."status", r."reservedAt", r."seatedAt",
          r."cancelledAt", r."completedAt", r."updatedAt", r."createdAt", t."name" AS "tableName",
          CASE WHEN r."status" = 'COMPLETED' THEN
            CASE WHEN a."action" = 'TABLE_RESERVATION_NO_SALE' THEN 'NO_SALE' ELSE 'COMPLETED' END
          WHEN r."status" = 'CANCELLED' THEN
            CASE a."action" WHEN 'TABLE_RESERVATION_NO_SHOW' THEN 'NO_SHOW'
              WHEN 'TABLE_RESERVATION_CANCELLED' THEN 'CANCELLED' ELSE 'CANCELLED_UNCLASSIFIED' END
          ELSE NULL END AS "outcome"
        FROM "TableReservation" r
        JOIN "RestaurantTable" t ON t."id" = r."tableId" AND t."businessId" = r."businessId"
        LEFT JOIN LATERAL (
          SELECT a0."action" FROM "PlatformAuditLog" a0
          WHERE a0."targetBusinessId" = r."businessId" AND a0."entityType" = 'TableReservation'
            AND a0."entityId" = r."id" AND a0."metadata"->>'outletId' = ${outletId}
            AND ((r."status" = 'COMPLETED' AND a0."action" = 'TABLE_RESERVATION_NO_SALE') OR
              (r."status" = 'CANCELLED' AND a0."action" IN ('TABLE_RESERVATION_NO_SHOW','TABLE_RESERVATION_CANCELLED')))
          ORDER BY a0."createdAt" DESC, a0."id" DESC LIMIT 1
        ) a ON TRUE
        WHERE r."businessId" = ${businessId} AND t."outletId" = ${outletId}
          ${status ? Prisma.sql`AND r."status" = ${status}` : Prisma.empty}
          ${start ? Prisma.sql`AND r."reservedAt" >= ${start}` : Prisma.empty}
          ${end ? Prisma.sql`AND r."reservedAt" < ${end}` : Prisma.empty}
          ${term ? Prisma.sql`AND (strpos(lower(r."customerName"), lower(${term})) > 0 OR strpos(lower(t."name"), lower(${term})) > 0 OR r."id" = ${term})` : Prisma.empty}
          ${ref ? Prisma.sql`AND EXISTS (
            SELECT 1 FROM "OrderLifecycleLog" l
            JOIN "Order" o ON o."id" = l."orderId" AND o."businessId" = l."businessId"
            JOIN "BusinessDay" d ON d."id" = o."businessDayId" AND d."businessId" = o."businessId"
            WHERE l."businessId" = r."businessId" AND d."outletId" = ${outletId}
              AND l."metadata"->>'reservationId' = r."id" AND l."action" IN (${linkActions}) AND ${orderMatch}
          )` : Prisma.empty}
      ), page_rows AS (
        SELECT * FROM scoped ${outcome ? Prisma.sql`WHERE "outcome" = ${outcome}` : Prisma.empty}
        ORDER BY "reservedAt" DESC, "id" DESC LIMIT ${limit + 1} OFFSET ${offset}
      ), page_links AS (
        SELECT DISTINCT p."id" AS "reservationId", o."orderNumber"
        FROM page_rows p
        JOIN "OrderLifecycleLog" l ON l."metadata"->>'reservationId' = p."id" AND l."businessId" = ${businessId}
        JOIN "Order" o ON o."id" = l."orderId" AND o."businessId" = l."businessId"
        JOIN "BusinessDay" d ON d."id" = o."businessDayId" AND d."businessId" = o."businessId"
        WHERE d."outletId" = ${outletId} AND l."action" IN (${linkActions})
      ), ranked_links AS (
        SELECT *, row_number() OVER (PARTITION BY "reservationId" ORDER BY "orderNumber") AS n FROM page_links
      ), grouped_links AS (
        SELECT "reservationId", array_agg("orderNumber" ORDER BY "orderNumber") AS "orderNumbers"
        FROM ranked_links WHERE n <= 11 GROUP BY "reservationId"
      )
      SELECT p.*, COALESCE(g."orderNumbers", ARRAY[]::integer[]) AS "orderNumbers"
      FROM page_rows p LEFT JOIN grouped_links g ON g."reservationId" = p."id"
      ORDER BY p."reservedAt" DESC, p."id" DESC
    `);
    return { rows: rows.slice(0, limit).map(({ tableName, orderNumbers, ...row }) => ({ ...row, table: { name: tableName }, orderNumbers: orderNumbers.slice(0, 10), moreOrderNumbers: orderNumbers.length > 10 })), page: pageNumber, hasMore: rows.length > limit };
  }

  async historyDetail(businessId: string, outletId: string, reservationId: string) {
    const reservation = await this.prisma.tableReservation.findFirst({ where: { id: reservationId, businessId, table: { outletId } }, select: { id: true, status: true, tableId: true, updatedAt: true } });
    if (!reservation) throw new NotFoundException('Reservation not found');
    const audit = await this.prisma.platformAuditLog.findMany({ where: { targetBusinessId: businessId, entityType: 'TableReservation', entityId: reservationId,
      metadata: { path: ['outletId'], equals: outletId }, action: { in: ['TABLE_RESERVATION_CREATED','TABLE_RESERVATION_UPDATED','TABLE_RESERVATION_MOVED','TABLE_RESERVATION_CANCELLED','TABLE_RESERVATION_NO_SHOW','TABLE_RESERVATION_NO_SALE','TABLE_RESERVATION_SEATED'] } },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], take: 101, select: { action: true, createdAt: true, metadata: true } });
    const links = await this.prisma.orderLifecycleLog.findMany({ where: { businessId, metadata: { path: ['reservationId'], equals: reservationId },
      action: { in: ['RESERVATION_SEATED_WITH_ORDER','RESERVATION_ORDER_CONTINUED','RESERVATION_RESTORED_AFTER_EMPTY_ENTRY','RESERVATION_NO_SALE_DEPARTURE','TRANSFER_TABLE'] } },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], take: 101, select: { orderId: true, action: true, createdAt: true } });
    const linkedIds = [...new Set(links.map(l => l.orderId).filter((id): id is string => typeof id === 'string'))];
    const orders = await this.prisma.order.findMany({ where: { businessId, businessDay: { outletId }, id: { in: linkedIds } }, select: { id: true, orderNumber: true, status: true } });
    const orderIds = new Set(orders.map(o => o.id));
    const events: Array<{ action: string; createdAt: Date; reason: string | null; orderId: string | null }> = audit.slice(0,100).map(a => {
      const m = a.metadata;
      const reason = m && typeof m === 'object' && !Array.isArray(m) && typeof m.reason === 'string' && ['GUEST_CANCELLED','STAFF_CANCELLED','DUPLICATE','OTHER','GUEST_DID_NOT_ARRIVE','GUEST_LEFT_WITHOUT_ORDER'].includes(m.reason) ? m.reason : null;
      return { action: a.action, createdAt: a.createdAt, reason, orderId: null as string | null };
    });
    for (const l of links.slice(0,100)) if (typeof l.orderId === 'string' && orderIds.has(l.orderId)) events.push({ action: l.action, createdAt: l.createdAt, reason: null, orderId: l.orderId });
    events.sort((a,b) => b.createdAt.getTime()-a.createdAt.getTime());
    return { reservation, orders, events, truncated: audit.length > 100 || links.length > 100 };
  }

  async closeNoSale(businessId: string, outletId: string, reservationId: string, dto: CloseNoSaleReservationDto, actorUserId: string) {
    const version = new Date(dto?.reservationVersion).getTime();
    if (!actorUserId || !dto?.sourceTableId || !Number.isFinite(version) || dto.reason !== 'GUEST_LEFT_WITHOUT_ORDER') throw new BadRequestException('Confirm a valid no-sale departure.');
    return this.prisma.$transaction(async (tx: Prisma.TransactionClient) => {
      await this.acquireTableOperationalLock(tx, businessId, dto.sourceTableId);
      const reservation = await tx.tableReservation.findFirst({ where: { id: reservationId, businessId, table: { outletId } } });
      if (!reservation) throw new NotFoundException('Reservation not found');
      if (reservation.tableId !== dto.sourceTableId || reservation.status !== 'SEATED' || reservation.updatedAt.getTime() !== version || !reservation.seatedAt || reservation.seatedAt.getTime() > Date.now()) throw new ConflictException('Reservation changed. Refresh history before closing.');
      await tx.$queryRaw(Prisma.sql`SELECT "id" FROM "RestaurantTable" WHERE "id" = ${reservation.tableId} AND "businessId" = ${businessId} AND "outletId" = ${outletId} FOR UPDATE`);
      const table = await this.requireActiveLayoutTable(tx, businessId, outletId, reservation.tableId);
      const [orders, linked, tableActivity, competing] = await Promise.all([
        tx.order.count({ where: { businessId, tableId: table.id, OR: [ { status: { in: [OrderStatus.OPEN, OrderStatus.SENT_TO_KITCHEN, OrderStatus.BILLED, OrderStatus.SETTLED] } }, { createdAt: { gte: reservation.seatedAt } }, { updatedAt: { gte: reservation.seatedAt } } ] } }),
        tx.orderLifecycleLog.count({ where: { businessId, metadata: { path: ['reservationId'], equals: reservationId } } }),
        tx.orderLifecycleLog.count({ where: { businessId, createdAt: { gte: reservation.seatedAt }, OR: [{ fromTableId: table.id }, { toTableId: table.id }] } }),
        tx.tableReservation.count({ where: { businessId, tableId: table.id, status: { in: ['RESERVED','SEATED'] }, id: { not: reservationId } } }),
      ]);
      if (orders || linked || tableActivity || competing || String(table.status).toUpperCase() !== 'OCCUPIED') throw new ConflictException('No-sale closure requires a seated reservation with no order activity or competing reservations. Resolve any order through the normal POS workflow.');
      const completedAt = new Date();
      const closed = await tx.tableReservation.update({ where: { id: reservationId }, data: { status: 'COMPLETED', completedAt } });
      await tx.restaurantTable.update({ where: { id: table.id }, data: { status: 'Free' } });
      await tx.platformAuditLog.create({ data: { actorUserId, targetBusinessId: businessId, action: 'TABLE_RESERVATION_NO_SALE', entityType: 'TableReservation', entityId: reservationId,
        description: 'Seated guests departed without an order.', beforeState: { tableId: table.id, status: 'SEATED' }, afterState: { tableId: table.id, status: 'COMPLETED', outcome: 'NO_SALE' }, metadata: { outletId, reservationId, reason: dto.reason } } });
      return { id: closed.id, status: closed.status, completedAt };
    });
  }

  async getToday(businessId: string, outletId: string) {
    /*
     * Compatibility contract:
     * the current product treats RESERVED rows as active until explicitly
     * seated/cancelled, so the POS must surface every active reservation.
     */
    return this.prisma.tableReservation.findMany({
      where: {
        businessId,
        table: { outletId },
        status: 'RESERVED',
      },
      orderBy: [
        {
          reservedAt: 'asc',
        },
        {
          createdAt: 'asc',
        },
      ],
      include: this.includeReservation(),
    });
  }

  async getActiveForTable(businessId: string, outletId: string, tableId: string) {
    return this.prisma.tableReservation.findFirst({
      where: {
        businessId,
        tableId,
        table: { outletId },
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
    outletId: string,
    reservationId: string,
    dto: UpdateTableReservationDto,
    actorUserId?: string,
  ) {
    return this.prisma.$transaction(async (tx: Prisma.TransactionClient) => {
      const reference = await tx.tableReservation.findFirst({
        where: {
          id: reservationId,
          businessId,
          table: { outletId },
        },
        select: {
          tableId: true,
        },
      });

      if (!reference) {
        throw new NotFoundException('Reservation not found');
      }

      await this.acquireTableOperationalLock(
        tx,
        businessId,
        reference.tableId,
      );

      const existing = await tx.tableReservation.findFirst({
        where: {
          id: reservationId,
          businessId,
          table: { outletId },
        },
      });

      if (!existing) {
        throw new NotFoundException('Reservation not found');
      }

      if (existing.status !== 'RESERVED') {
        throw new ConflictException({
          code: 'RESERVATION_LIFECYCLE_LOCKED',
          status: existing.status,
          message:
            'Only an active RESERVED reservation can be edited. Use the governed seat/cancel workflow for lifecycle changes.',
        });
      }

      if (existing.tableId !== reference.tableId ||
          new Date(dto.reservationVersion).getTime() !== existing.updatedAt.getTime()) {
        throw new ConflictException({
          code: 'RESERVATION_EDIT_STALE',
          message: 'Reservation changed. Refresh the table and reopen Edit Reservation.',
        });
      }

      const table = await this.requireActiveLayoutTable(tx, businessId, outletId, existing.tableId);
      this.validateGuestCount(dto.guests === undefined ? existing.guests : dto.guests, table.seats);
      const data: Prisma.TableReservationUpdateInput = {};

      if (dto.customerName !== undefined) {
        data.customerName = this.cleanCustomerName(dto.customerName);
      }

      if (dto.customerPhone !== undefined) {
        data.customerPhone = dto.customerPhone?.trim() || null;
      }

      if (dto.guests !== undefined) {
        data.guests = dto.guests;
      }

      if (dto.note !== undefined) {
        data.note = dto.note?.trim() || null;
      }

      if (dto.reservedAt !== undefined) {
        const reservedAt = new Date(dto.reservedAt);

        if (Number.isNaN(reservedAt.getTime())) {
          throw new BadRequestException('Invalid reservation date/time');
        }

        data.reservedAt = reservedAt;
      }

      const updated = await tx.tableReservation.update({
        where: { id: reservationId }, data, include: this.includeReservation(),
      });
      const changedFields = (['customerName', 'customerPhone', 'guests', 'note'] as const)
        .filter((key) => existing[key] !== updated[key]);
      const fields: string[] = [...changedFields];
      if (existing.reservedAt.getTime() !== updated.reservedAt.getTime()) fields.push('reservedAt');
      if (actorUserId && fields.length) await tx.platformAuditLog.create({ data: {
        actorUserId, targetBusinessId: businessId, action: 'TABLE_RESERVATION_UPDATED',
        entityType: 'TableReservation', entityId: reservationId,
        description: 'A table reservation was edited.',
        beforeState: { tableId: existing.tableId, guests: existing.guests, reservedAt: existing.reservedAt.toISOString() },
        afterState: { tableId: updated.tableId, guests: updated.guests, reservedAt: updated.reservedAt.toISOString() },
        metadata: { outletId, reservationId, changedFields: fields },
      } });
      return updated;
    });
  }

  async move(
    businessId: string,
    outletId: string,
    reservationId: string,
    actorUserId: string,
    dto: MoveTableReservationDto,
  ) {
    const sourceId = dto.sourceTableId;
    const targetId = dto.targetTableId;
    const version = new Date(dto.reservationVersion).getTime();
    if (!sourceId || !targetId || sourceId === targetId || !Number.isFinite(version) || !actorUserId) {
      throw new BadRequestException('Choose a different table and refresh the reservation before moving.');
    }
    return this.prisma.$transaction(async (tx: Prisma.TransactionClient) => {
      // All table operations share this lock namespace. Acquire in the same
      // deterministic order as order transfers, then reread authority.
      for (const tableId of [sourceId, targetId].sort()) {
        await this.acquireTableOperationalLock(tx, businessId, tableId);
      }
      const reservation = await tx.tableReservation.findFirst({
        where: { id: reservationId, businessId, table: { outletId } },
      });
      if (!reservation) throw new NotFoundException('Reservation not found');
      if (reservation.status !== 'RESERVED' || reservation.tableId !== sourceId || reservation.updatedAt.getTime() !== version) {
        throw new ConflictException('Reservation changed. Refresh and reopen Move Reservation.');
      }
      const source = await tx.restaurantTable.findFirst({
        where: { id: sourceId, businessId, outletId, area: { isActive: true, businessId, outletId } },
      });
      const target = await tx.restaurantTable.findFirst({
        where: { id: targetId, businessId, outletId, area: { isActive: true, businessId, outletId } },
      });
      if (!source || !target) throw new NotFoundException('Source or destination table is not available in this outlet.');
      this.validateGuestCount(reservation.guests, target.seats);
      if (String(source.status).toUpperCase() !== 'RESERVED' || String(target.status).toUpperCase() !== 'FREE') {
        throw new ConflictException('Table availability changed. Refresh and choose an available table.');
      }
      // Be deliberately conservative: even an empty OPEN draft, a billed or
      // settled-but-not-cleared order blocks a move on either table.
      const [competingReservations, activeOrders] = await Promise.all([
        tx.tableReservation.count({ where: {
          businessId, tableId: { in: [sourceId, targetId] }, status: { in: ['RESERVED', 'SEATED'] }, id: { not: reservationId },
        } }),
        tx.order.count({ where: {
          businessId, tableId: { in: [sourceId, targetId] },
          status: { in: [OrderStatus.OPEN, OrderStatus.SENT_TO_KITCHEN, OrderStatus.BILLED, OrderStatus.SETTLED] },
        } }),
      ]);
      if (competingReservations || activeOrders) {
        throw new ConflictException('Source or destination has another reservation or an unresolved order. Refresh and review the tables.');
      }
      const moved = await tx.tableReservation.update({
        where: { id: reservationId }, data: { tableId: targetId },
        include: this.includeReservation(),
      });
      await tx.restaurantTable.update({ where: { id: sourceId }, data: { status: 'Free' } });
      await tx.restaurantTable.update({ where: { id: targetId }, data: { status: 'Reserved' } });
      // Existing string-action audit model: no schema change, no guest PII.
      await tx.platformAuditLog.create({ data: {
        actorUserId, targetBusinessId: businessId, action: 'TABLE_RESERVATION_MOVED',
        entityType: 'TableReservation', entityId: reservationId,
        description: 'An active table reservation was moved within its outlet.',
        beforeState: { tableId: sourceId, tableName: source.name },
        afterState: { tableId: targetId, tableName: target.name },
        metadata: { outletId, reservationId },
      } });
      return moved;
    });
  }

  async seat(businessId: string, outletId: string, reservationId: string) {
    return this.prisma.$transaction(async (tx: Prisma.TransactionClient) => {
      const reference = await tx.tableReservation.findFirst({
        where: {
          id: reservationId,
          businessId,
          table: { outletId },
        },
        select: {
          tableId: true,
        },
      });

      if (!reference) {
        throw new NotFoundException('Reservation not found');
      }

      await this.acquireTableOperationalLock(
        tx,
        businessId,
        reference.tableId,
      );

      const reservation = await tx.tableReservation.findFirst({
        where: {
          id: reservationId,
          businessId,
          table: { outletId },
        },
      });

      if (!reservation) {
        throw new NotFoundException('Reservation not found');
      }

      if (reservation.tableId !== reference.tableId) {
        throw new ConflictException('Reservation moved. Refresh and try again.');
      }
      if (reservation.status !== 'RESERVED') {
        throw new ConflictException({
          code: 'RESERVATION_NOT_SEATABLE',
          status: reservation.status,
          message: 'Only an active RESERVED reservation can be seated',
        });
      }

      await this.requireActiveLayoutTable(
        tx,
        businessId,
        outletId,
        reservation.tableId,
      );

      const [activeOrderCount, competingReservationCount] = await Promise.all([
        this.countOperationalOrders(tx, businessId, outletId, reservation.tableId),
        tx.tableReservation.count({
          where: {
            businessId,
            tableId: reservation.tableId,
            table: { outletId },
            status: 'RESERVED',
            id: {
              not: reservationId,
            },
          },
        }),
      ]);

      if (activeOrderCount > 0) {
        throw new ConflictException({
          code: 'TABLE_OPERATIONALLY_OCCUPIED',
          message:
            'The reserved table already has an active restaurant order and cannot seat this reservation.',
        });
      }

      if (competingReservationCount > 0) {
        throw new ConflictException({
          code: 'TABLE_RESERVATION_CONFLICT',
          message:
            'Multiple active reservation records exist for this table. Resolve the conflict before seating.',
        });
      }

      const seated = await tx.tableReservation.update({
        where: {
          id: reservationId,
        },
        data: {
          status: 'SEATED',
          seatedAt: new Date(),
        },
        include: this.includeReservation(),
      });

      await tx.restaurantTable.update({
        where: {
          id: reservation.tableId,
        },
        data: {
          status: 'Occupied',
        },
      });

      return seated;
    });
  }

  async cancel(businessId: string, outletId: string, reservationId: string, dto: CloseTableReservationDto, actorUserId: string) {
    const outcome = dto?.outcome;
    const reason = dto?.reason;
    const version = new Date(dto?.reservationVersion).getTime();
    const validReasons = outcome === 'NO_SHOW' ? ['GUEST_DID_NOT_ARRIVE'] : ['GUEST_CANCELLED', 'STAFF_CANCELLED', 'DUPLICATE', 'OTHER'];
    if (!actorUserId || !dto?.sourceTableId || !Number.isFinite(version) ||
        (outcome !== 'CANCELLED' && outcome !== 'NO_SHOW') || !validReasons.includes(reason)) {
      throw new BadRequestException('Select a valid closure reason and refresh the reservation.');
    }
    return this.prisma.$transaction(async (tx: Prisma.TransactionClient) => {
      await this.acquireTableOperationalLock(tx, businessId, dto.sourceTableId);
      const reservation = await tx.tableReservation.findFirst({
        where: { id: reservationId, businessId, table: { outletId } },
      });
      if (!reservation) throw new NotFoundException('Reservation not found');
      if (reservation.tableId !== dto.sourceTableId || reservation.updatedAt.getTime() !== version || reservation.status !== 'RESERVED') {
        throw new ConflictException('Reservation changed. Refresh and reopen the confirmation.');
      }
      const now = new Date();
      if (outcome === 'NO_SHOW' && reservation.reservedAt.getTime() > now.getTime()) {
        throw new BadRequestException('A future reservation cannot be marked as no-show.');
      }
      const table = await this.requireActiveLayoutTable(tx, businessId, outletId, reservation.tableId);
      const [activeOrderCount, competingCount] = await Promise.all([
        tx.order.count({ where: { businessId, tableId: table.id,
          status: { in: [OrderStatus.OPEN, OrderStatus.SENT_TO_KITCHEN, OrderStatus.BILLED, OrderStatus.SETTLED] } } }),
        tx.tableReservation.count({ where: { businessId, tableId: table.id,
          status: { in: ['RESERVED', 'SEATED'] }, id: { not: reservationId } } }),
      ]);
      if (activeOrderCount || competingCount || String(table.status).toUpperCase() !== 'RESERVED') {
        throw new ConflictException('The table has an unresolved order or reservation conflict. Review its current state before closing.');
      }
      // Keep the existing terminal status contract; audit outcome distinguishes no-show from cancellation.
      const closed = await tx.tableReservation.update({
        where: { id: reservationId }, data: { status: 'CANCELLED', cancelledAt: now },
        include: this.includeReservation(),
      });
      await tx.restaurantTable.update({ where: { id: table.id }, data: { status: 'Free' } });
      await tx.platformAuditLog.create({ data: {
        actorUserId, targetBusinessId: businessId,
        action: outcome === 'NO_SHOW' ? 'TABLE_RESERVATION_NO_SHOW' : 'TABLE_RESERVATION_CANCELLED',
        entityType: 'TableReservation', entityId: reservationId,
        description: outcome === 'NO_SHOW' ? 'A reservation was closed as no-show.' : 'A reservation was cancelled.',
        beforeState: { tableId: table.id, status: 'RESERVED' },
        afterState: { tableId: table.id, status: 'CANCELLED', outcome },
        metadata: { outletId, reservationId, reason },
      } });
      return closed;
    });
  }

  async cancelActiveForTable(businessId: string, outletId: string, tableId: string) {
    return this.prisma.$transaction(async (tx: Prisma.TransactionClient) => {
      await this.acquireTableOperationalLock(tx, businessId, tableId);

      await this.requireActiveLayoutTable(tx, businessId, outletId, tableId);

      const reservation = await tx.tableReservation.findFirst({
        where: {
          businessId,
          tableId,
          table: { outletId },
          status: 'RESERVED',
        },
        orderBy: [{ reservedAt: 'asc' }, { createdAt: 'asc' }],
      });

      if (!reservation) {
        throw new NotFoundException('Active reservation not found for this table');
      }

      const cancelled = await tx.tableReservation.update({
        where: {
          id: reservation.id,
        },
        data: {
          status: 'CANCELLED',
          cancelledAt: new Date(),
        },
        include: this.includeReservation(),
      });

      const [activeOrderCount, activeReservationCount] = await Promise.all([
        this.countOperationalOrders(tx, businessId, outletId, tableId),
        tx.tableReservation.count({
          where: {
            businessId,
            tableId,
            status: 'RESERVED',
          },
        }),
      ]);

      if (activeOrderCount === 0 && activeReservationCount === 0) {
        await tx.restaurantTable.update({
          where: {
            id: tableId,
          },
          data: {
            status: 'Free',
          },
        });
      }

      return cancelled;
    });
  }
}
