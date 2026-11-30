import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  BusinessDayStatus,
  OrderItemStatus,
  OrderStatus,
  Prisma,
  ProductionTicketItemStatus,
  ProductionTicketStatus,
} from '@prisma/client';
import { PrismaService } from '../../../database/prisma/prisma.service';

type ServiceEvent = {
  id: string;
  action: string;
  metadata: Prisma.JsonValue | null;
  createdAt: Date;
  performedByUserId: string | null;
};

const SERVED_ACTION = 'TABLE_ITEM_SERVED';
const REVERSED_ACTION = 'TABLE_ITEM_SERVICE_REVERSED';
const CANCELLED_SERVICE_ACTION = 'TABLE_ITEM_SERVICE_CANCELLED';

function eventDetails(event: ServiceEvent) {
  const value = event.metadata;
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const data = value as Record<string, Prisma.JsonValue>;
  const ticketItemId = data.productionTicketItemId;
  const quantity = data.quantity;
  const requestId = data.requestId;
  if (typeof ticketItemId !== 'string' || typeof quantity !== 'number' || !Number.isSafeInteger(quantity) || quantity <= 0) {
    return null;
  }
  return {
    ticketItemId,
    quantity: Number(quantity),
    requestId: typeof requestId === 'string' ? requestId : '',
  };
}

function servedCounts(events: ServiceEvent[]) {
  const counts = new Map<string, number>();
  for (const event of events) {
    const details = eventDetails(event);
    if (!details) continue;
    const direction = event.action === SERVED_ACTION ? 1 : [REVERSED_ACTION, CANCELLED_SERVICE_ACTION].includes(event.action) ? -1 : 0;
    if (!direction) continue;
    counts.set(details.ticketItemId, (counts.get(details.ticketItemId) || 0) + direction * details.quantity);
  }
  return counts;
}

@Injectable()
export class TableServiceDeliveryService {
  constructor(private readonly prisma: PrismaService) {}

  async getQueue(businessId: string, outletId: string) {
    const day = await this.prisma.businessDay.findFirst({
      where: { businessId, outletId, status: BusinessDayStatus.OPEN },
      select: { id: true },
      orderBy: { openedAt: 'desc' },
    });
    if (!day) {
      return { businessDayId: null, outletId, orders: [], summary: { tablesWaiting: 0, readyQuantity: 0, servedQuantity: 0 }, updatedAt: new Date().toISOString() };
    }
    // Only dine-in POS orders at this active outlet. Room service never falls into this queue.
    const orders = await this.prisma.order.findMany({
      where: {
        businessId,
        businessDayId: day.id,
        orderOrigin: 'POS',
        tableId: { not: null },
        table: { is: { businessId, outletId } },
        status: { not: OrderStatus.CANCELLED },
        productionTickets: {
          some: { status: { not: ProductionTicketStatus.CANCELLED }, items: { some: { status: ProductionTicketItemStatus.COMPLETED } } },
        },
      },
      select: {
        id: true,
        orderNumber: true,
        tableId: true,
        customerName: true,
        status: true,
        table: { select: { name: true } },
        productionTickets: {
          where: { status: { not: ProductionTicketStatus.CANCELLED } },
          select: {
            id: true,
            ticketNumber: true,
            items: {
              where: {
                status: ProductionTicketItemStatus.COMPLETED,
                orderItem: { status: { not: OrderItemStatus.CANCELLED } },
              },
              select: {
                id: true,
                orderItemId: true,
                quantity: true,
                completedAt: true,
                orderItem: { select: { quantity: true, customName: true, menuItem: { select: { name: true } } } },
              },
            },
          },
        },
      },
      // The live service queue must not silently omit newer orders after 200.
      // This remains scoped to the current outlet and its open Business Day.
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
    });
    const ids = orders.map((order) => order.id);
    const history = ids.length
      ? await this.prisma.orderLifecycleLog.findMany({
          where: { businessId, orderId: { in: ids }, action: { in: [SERVED_ACTION, REVERSED_ACTION, CANCELLED_SERVICE_ACTION] } },
          select: { id: true, action: true, metadata: true, createdAt: true, performedByUserId: true },
          orderBy: { createdAt: 'asc' },
        })
      : [];
    const counts = servedCounts(history);
    const lastServedTime = new Map<string, string>();
    for (const event of history) {
      if (event.action !== SERVED_ACTION) continue;
      const details = eventDetails(event);
      if (details) lastServedTime.set(details.ticketItemId, event.createdAt.toISOString());
    }
    const normalized = orders.map((order) => {
      // The original ProductionTicketItem.quantity records what was made.
      // After a partial POS void, OrderItem.quantity is the active quantity.
      // Allocate that active quantity once across its production lines.
      const remainingActiveByItem = new Map<string, number>();
      const items = order.productionTickets.flatMap((ticket) => ticket.items.map((item) => {
        const remaining = remainingActiveByItem.has(item.orderItemId)
          ? remainingActiveByItem.get(item.orderItemId)!
          : Math.max(0, item.orderItem.quantity);
        const activeQuantity = Math.min(item.quantity, remaining);
        remainingActiveByItem.set(item.orderItemId, Math.max(0, remaining - activeQuantity));
        const served = Math.min(activeQuantity, Math.max(0, counts.get(item.id) || 0));
        return {
          ticketItemId: item.id,
          orderItemId: item.orderItemId,
          ticketNumber: ticket.ticketNumber,
          name: item.orderItem.customName || item.orderItem.menuItem?.name || 'Item',
          quantity: activeQuantity,
          servedQuantity: served,
          pendingQuantity: Math.max(0, activeQuantity - served),
          lastServedAt: served > 0 ? lastServedTime.get(item.id) || null : null,
          completedAt: item.completedAt?.toISOString() || null,
        };
      })).filter((item) => item.quantity > 0);
      return {
        orderId: order.id,
        orderNumber: order.orderNumber,
        orderStatus: order.status,
        tableId: order.tableId,
        tableName: order.table?.name || 'Table',
        customerName: order.customerName,
        pendingQuantity: items.reduce((sum, item) => sum + item.pendingQuantity, 0),
        servedQuantity: items.reduce((sum, item) => sum + item.servedQuantity, 0),
        items,
      };
    }).filter((order) => order.items.length > 0);
    return {
      businessDayId: day.id,
      outletId,
      orders: normalized,
      summary: {
        tablesWaiting: new Set(normalized.filter((order) => order.orderStatus !== OrderStatus.COMPLETED && order.pendingQuantity > 0).map((order) => order.tableId)).size,
        readyQuantity: normalized.reduce((sum, order) => sum + (order.orderStatus === OrderStatus.COMPLETED ? 0 : order.pendingQuantity), 0),
        servedQuantity: normalized.reduce((sum, order) => sum + order.servedQuantity, 0),
      },
      updatedAt: new Date().toISOString(),
    };
  }

  async changeServedQuantity(input: {
    businessId: string;
    outletId: string;
    userId: string;
    role: string;
    ticketItemId: string;
    quantity: number;
    requestId: string;
    reverse: boolean;
  }) {
    const { businessId, outletId, userId, ticketItemId, reverse, role } = input;
    const quantity = Number(input.quantity);
    const requestId = String(input.requestId || '').trim();
    if (!Number.isSafeInteger(quantity) || quantity <= 0 || quantity > 1000) {
      throw new BadRequestException('Serve quantity must be a positive whole number.');
    }
    if (!/^[a-zA-Z0-9_-]{12,100}$/.test(requestId)) {
      throw new BadRequestException('Valid request identifier required.');
    }
    if (reverse && !['OWNER', 'MANAGER'].includes(role.toUpperCase())) {
      throw new ForbiddenException('Only an owner or manager can reverse recorded service.');
    }
    const action = reverse ? REVERSED_ACTION : SERVED_ACTION;
    return this.prisma.$transaction(async (tx) => {
      // Keep service confirmations ordered with Day Out and cash/payment closing.
      await tx.$queryRaw<Array<{ acquired: number }>>(Prisma.sql`
        WITH outlet_lock AS (
          SELECT pg_advisory_xact_lock(hashtext(${`SOFTZENO:BUSINESS_DAY_OUTLET:${businessId}:${outletId}`}))
        ) SELECT 1::int AS acquired FROM outlet_lock
      `);
      // Validate tenancy before locking a row; other outlets cannot lock unrelated tickets.
      const visible = await tx.productionTicketItem.findFirst({
        where: {
          id: ticketItemId,
          productionTicket: {
            businessId,
            order: {
              table: { is: { businessId, outletId } },
              businessDay: { is: { businessId, outletId } },
            },
          },
        },
        select: { id: true, productionTicket: { select: { orderId: true } } },
      });
      if (!visible) throw new NotFoundException('Production item not found in this outlet.');
      // POS placed-item cancellation takes the Order row before ticket rows.
      // Use the same ordering so cancellation and serving cannot race.
      const lockedOrder = await tx.$queryRaw<Array<{ id: string }>>(Prisma.sql`
        SELECT "id" FROM "Order" WHERE "id" = ${visible.productionTicket.orderId}
          AND "businessId" = ${businessId} FOR UPDATE
      `);
      if (!lockedOrder.length) throw new NotFoundException('Order not found.');
      // Serialize changes to this exact ticket item before calculating served quantity.
      const locked = await tx.$queryRaw<Array<{ id: string }>>`
        SELECT "id" FROM "ProductionTicketItem" WHERE "id" = ${ticketItemId} FOR UPDATE
      `;
      if (!locked.length) throw new NotFoundException('Production item not found.');
      const ticketItem = await tx.productionTicketItem.findFirst({
        where: { id: ticketItemId, productionTicket: { businessId } },
        include: {
          productionTicket: {
            include: {
              order: { include: { table: true, businessDay: true } },
            },
          },
          orderItem: true,
        },
      });
      if (!ticketItem) throw new NotFoundException('Production item not found.');
      const order = ticketItem.productionTicket.order;
      if (order.id !== visible.productionTicket.orderId) {
        throw new ConflictException('This production item changed orders. Refresh the service queue.');
      }
      if (
        !order.table || order.table.outletId !== outletId ||
        order.table.businessId !== businessId ||
        !order.businessDay || order.businessDay.outletId !== outletId ||
        order.businessDay.status !== BusinessDayStatus.OPEN ||
        order.orderOrigin !== 'POS' ||
        order.status === OrderStatus.CANCELLED
      ) {
        throw new ForbiddenException('This item is not eligible for table service in the active outlet.');
      }
      if (
        ticketItem.productionTicket.status === ProductionTicketStatus.CANCELLED ||
        ticketItem.status !== ProductionTicketItemStatus.COMPLETED ||
        ticketItem.orderItem.status === OrderItemStatus.CANCELLED
      ) {
        throw new ConflictException('Only prepared, active items can be marked served.');
      }
      const history = await tx.orderLifecycleLog.findMany({
        where: { businessId, orderId: order.id, action: { in: [SERVED_ACTION, REVERSED_ACTION, CANCELLED_SERVICE_ACTION] } },
        select: { id: true, action: true, metadata: true, createdAt: true, performedByUserId: true },
        orderBy: { createdAt: 'asc' },
      });
      const existing = history.find((event) => {
        const details = eventDetails(event);
        return details?.ticketItemId === ticketItemId && details.requestId === requestId;
      });
      if (existing) {
        const details = eventDetails(existing);
        if (existing.action !== action || details?.quantity !== quantity) {
          throw new ConflictException('Request identifier was already used for a different service action.');
        }
        return { ok: true, duplicate: true, servedQuantity: servedCounts(history).get(ticketItemId) || 0 };
      }
      // A repeated successful request remains idempotent, but a new action
      // cannot modify historical service after staff have cleared the table.
      if (order.status === OrderStatus.COMPLETED) {
        throw new ConflictException('This order is closed. Its service history is read-only.');
      }
      const served = servedCounts(history).get(ticketItemId) || 0;
      if (served < 0 || served > ticketItem.quantity) {
        throw new ConflictException('Recorded service quantities require review.');
      }
      const currentlyActiveQuantity = Math.min(ticketItem.quantity, Math.max(0, ticketItem.orderItem.quantity));
      // Prevent service of units that POS already cancelled, including
      // repeated production lines linked to the same order item.
      const siblingItems = await tx.productionTicketItem.findMany({
        where: { orderItemId: ticketItem.orderItemId, productionTicket: { businessId } },
        select: { id: true },
      });
      const servedMap = servedCounts(history);
      const totalServedOnOrderItem = siblingItems.reduce((sum, line) => sum + Math.max(0, servedMap.get(line.id) || 0), 0);
      if (reverse ? quantity > served : quantity > currentlyActiveQuantity - served || quantity > ticketItem.orderItem.quantity - totalServedOnOrderItem) {
        throw new ConflictException('Service quantity exceeds the remaining active, uncancelled quantity. Refresh the service queue.');
      }
      await tx.orderLifecycleLog.create({
        data: {
          businessId,
          orderId: order.id,
          performedByUserId: userId,
          action,
          metadata: {
            productionTicketItemId: ticketItemId,
            quantity,
            requestId,
            outletId,
            tableId: order.tableId,
            ticketId: ticketItem.productionTicketId,
          },
        },
      });
      return { ok: true, duplicate: false, servedQuantity: served + (reverse ? -quantity : quantity) };
    }, { maxWait: 5000, timeout: 12000 });
  }
}
