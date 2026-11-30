import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma, AccommodationReservationStatus, AccommodationStayEventType } from '@prisma/client';
import { PrismaService } from '../../database/prisma/prisma.service';
import { CreateReservationDto, ReservationPeriodDto } from './reservation.dto';

const BLOCKING: AccommodationReservationStatus[] = ['CONFIRMED', 'CHECKED_IN', 'CHECKED_OUT'];
type Actor = { businessId?: string | null; id?: string | null };

@Injectable()
export class ReservationService {
  constructor(private readonly prisma: PrismaService) {}
  private tenant(user: Actor): string {
    if (!user?.businessId) throw new ForbiddenException('Business context required');
    return user.businessId;
  }
  private actorId(user: Actor): string {
    // Every mutation must be attributed to the authenticated caller; never accept an actor from the request body.
    if (!user?.id) throw new ForbiddenException('Authenticated actor required');
    return user.id;
  }
  private async event(tx: Prisma.TransactionClient, user: Actor, reservation: {
    id: string; businessId: string; propertyId: string; unitId: string;
  }, type: AccommodationStayEventType, previousStatus: AccommodationReservationStatus | null, nextStatus: AccommodationReservationStatus) {
    await tx.accommodationStayEvent.create({ data: {
      businessId: reservation.businessId, propertyId: reservation.propertyId,
      reservationId: reservation.id, unitId: reservation.unitId,
      type, previousStatus, nextStatus, actorUserId: this.actorId(user),
    } });
  }
  private date(value: string): Date {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) throw new BadRequestException('Dates must be YYYY-MM-DD');
    const date = new Date(`${value}T00:00:00.000Z`);
    if (Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== value) throw new BadRequestException('Invalid calendar date');
    return date;
  }
  private period(dto: ReservationPeriodDto) {
    const arrival = this.date(dto.arrivalDate); const departure = this.date(dto.departureDate);
    const nights = Math.round((departure.getTime() - arrival.getTime()) / 86400000);
    if (nights < 1 || nights > 365) throw new BadRequestException('Stay must be 1 to 365 nights');
    return { arrival, departure, nights };
  }
  private localDay(timezone: string) {
    try {
      const parts = new Intl.DateTimeFormat('en-GB', { timeZone: timezone, year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(new Date());
      const pick = (key: string) => parts.find(part => part.type === key)?.value;
      return `${pick('year')}-${pick('month')}-${pick('day')}`;
    } catch { throw new BadRequestException('Invalid accommodation property timezone'); }
  }
  private async property(businessId: string, propertyId: string) {
    const property = await this.prisma.accommodationProperty.findFirst({ where: { id: propertyId, businessId } });
    if (!property) throw new NotFoundException('Property not found');
    return property;
  }
  private async unit(businessId: string, propertyId: string, unitId: string) {
    const unit = await this.prisma.accommodationUnit.findFirst({ where: { id: unitId, businessId, propertyId }, include: { unitType: true } });
    if (!unit) throw new NotFoundException('Room not found');
    return unit;
  }
  private async lockedUnit(tx: Prisma.TransactionClient, businessId: string, propertyId: string, unitId: string) {
    const rows = await tx.$queryRaw<Array<{ id: string }>>`SELECT "id" FROM "AccommodationUnit" WHERE "id" = ${unitId} AND "businessId" = ${businessId} AND "propertyId" = ${propertyId} FOR UPDATE`;
    if (!rows.length) throw new NotFoundException('Room not found');
  }
  private async lockReservation(tx: Prisma.TransactionClient, businessId: string, propertyId: string, reservationId: string) {
    const rows = await tx.$queryRaw<Array<{ id: string }>>`SELECT "id" FROM "AccommodationReservation"
      WHERE "id"=${reservationId} AND "businessId"=${businessId} AND "propertyId"=${propertyId} FOR UPDATE`;
    if (!rows.length) throw new NotFoundException('Reservation not found');
  }
  private overdueDepartureFilter(today: string, departure: Date) {
    const localToday = this.date(today);
    return departure > localToday ? { status: 'CHECKED_IN' as const, departureDate: { lte: localToday } } : null;
  }
  private async maintenanceConflict(tx: Prisma.TransactionClient, businessId: string, propertyId: string, unitId: string, from: string, to: string, timezone: string) {
    // Existing blocks use UTC timestamps without timezone. Convert explicitly before comparing property-local nights.
    const rows = await tx.$queryRaw<Array<{ id: string }>>`
      SELECT "id" FROM "AccommodationUnitBlock"
      WHERE "businessId"=${businessId} AND "propertyId"=${propertyId} AND "unitId"=${unitId}
      AND "cancelledAt" IS NULL
      AND tstzrange(("startsAt" AT TIME ZONE 'UTC'), ("endsAt" AT TIME ZONE 'UTC'), '[)')
          && tstzrange((${from}::date::timestamp AT TIME ZONE ${timezone}), (${to}::date::timestamp AT TIME ZONE ${timezone}), '[)')
      LIMIT 1`;
    return rows.length > 0;
  }
  private rethrow(error: unknown): never {
    if (error instanceof Prisma.PrismaClientKnownRequestError && (error.code === 'P2002' || error.code === 'P2004' || error.code === 'P2034' || (error.code === 'P2010' && String(error.meta?.code) === '23P01'))) {
      throw new ConflictException('Room is no longer available. Refresh availability and retry.');
    }
    throw error;
  }
  async availability(user: Actor, propertyId: string, dto: ReservationPeriodDto) {
    const businessId = this.tenant(user);
    const property = await this.property(businessId, propertyId);
    const { arrival, departure } = this.period(dto);
    const rooms = await this.prisma.accommodationUnit.findMany({
      where: { businessId, propertyId, isActive: true, unitType: { isActive: true } },
      include: { unitType: { select: { id: true, name: true, maxGuests: true, currency: true, baseRate: true } } },
      orderBy: { code: 'asc' },
    });
    const bookings = await this.prisma.accommodationReservation.findMany({
      where: { businessId, propertyId, status: { in: BLOCKING }, arrivalDate: { lt: departure }, departureDate: { gt: arrival } },
      select: { unitId: true },
    });
    const occupied = new Set(bookings.map(row => row.unitId));
    const overdueFilter = this.overdueDepartureFilter(this.localDay(property.timezone), departure);
    const overdue = overdueFilter ? await this.prisma.accommodationReservation.findMany({
      where: { businessId, propertyId, ...overdueFilter }, select: { unitId: true },
    }) : [];
    const overdueRooms = new Set(overdue.map(row => row.unitId));
    const blocks = await this.prisma.$queryRaw<Array<{ unitId: string }>>`
      SELECT DISTINCT "unitId" FROM "AccommodationUnitBlock" WHERE "businessId"=${businessId} AND "propertyId"=${propertyId}
      AND "cancelledAt" IS NULL
      AND tstzrange(("startsAt" AT TIME ZONE 'UTC'), ("endsAt" AT TIME ZONE 'UTC'), '[)')
      && tstzrange((${dto.arrivalDate}::date::timestamp AT TIME ZONE ${property.timezone}), (${dto.departureDate}::date::timestamp AT TIME ZONE ${property.timezone}), '[)')`;
    const blocked = new Set(blocks.map(row => row.unitId));
    return rooms.map(room => ({ ...room, available: property.isActive && !overdueRooms.has(room.id) && !occupied.has(room.id) && !blocked.has(room.id), reason: !property.isActive ? 'PROPERTY_INACTIVE' : overdueRooms.has(room.id) ? 'OVERDUE_STAY' : occupied.has(room.id) ? 'RESERVED' : blocked.has(room.id) ? 'MAINTENANCE' : null }));
  }
  async list(user: Actor, propertyId: string, from?: string, to?: string) {
    const businessId = this.tenant(user);
    const property = await this.property(businessId, propertyId);
    const today = this.localDay(property.timezone);
    const beginning = this.date(from || today);
    const ending = this.date(to || new Date(beginning.getTime() + 31 * 86400000).toISOString().slice(0, 10));
    if (beginning >= ending || ending.getTime() - beginning.getTime() > 93 * 86400000) throw new BadRequestException('List window must be 1 to 93 days');
    return this.prisma.accommodationReservation.findMany({
      where: { businessId, propertyId, arrivalDate: { lt: ending }, departureDate: { gt: beginning } },
      include: { unit: { select: { code: true, floor: true } } },
      orderBy: [{ arrivalDate: 'asc' }, { createdAt: 'desc' }], take: 500,
    });
  }
  // Expired confirmed bookings are operational exceptions, not automatic no-shows.
  async expiredConfirmations(user: Actor, propertyId: string) {
    const businessId = this.tenant(user);
    const property = await this.property(businessId, propertyId);
    const today = this.date(this.localDay(property.timezone));
    const rows = await this.prisma.accommodationReservation.findMany({
      where: { businessId, propertyId, status: 'CONFIRMED', departureDate: { lte: today } },
      include: { unit: { select: { code: true, floor: true } } },
      orderBy: [{ departureDate: 'asc' }, { id: 'asc' }], take: 501,
    });
    if (rows.length > 500) throw new ConflictException('More than 500 expired confirmations require administrator review. No bookings were changed.');
    return rows;
  }
  async activeStays(user: Actor, propertyId: string) {
    const businessId = this.tenant(user);
    await this.property(businessId, propertyId);
    const active = await this.prisma.accommodationReservation.findMany({
      where: { businessId, propertyId, status: 'CHECKED_IN' },
      include: { unit: { select: { code: true, floor: true } } },
      orderBy: [{ checkedInAt: 'asc' }, { createdAt: 'asc' }],
    });
    const occupied = new Set<string>();
    for (const stay of active) {
      if (occupied.has(stay.unitId)) {
        throw new ConflictException('Multiple active stays found for one room. Contact the hotel administrator.');
      }
      occupied.add(stay.unitId);
    }
    return active;
  }
  async activeStay(user: Actor, propertyId: string, unitId: string) {
    const businessId = this.tenant(user);
    // Confirm room ownership even when there is no active reservation.
    await this.unit(businessId, propertyId, unitId);
    // Do not use the date-windowed list: a stay can start many months earlier.
    const active = await this.prisma.accommodationReservation.findMany({
      where: { businessId, propertyId, unitId, status: 'CHECKED_IN' },
      include: { unit: { select: { code: true, floor: true } } },
      orderBy: [{ checkedInAt: 'desc' }, { createdAt: 'desc' }],
      take: 2,
    });
    if (active.length > 1) throw new ConflictException('Multiple active stays found for this room. Contact the hotel administrator.');
    return active[0] ?? null;
  }
  async create(user: Actor, propertyId: string, dto: CreateReservationDto) {
    const businessId = this.tenant(user);
    this.actorId(user);
    const property = await this.property(businessId, propertyId);
    if (!property.isActive) throw new BadRequestException('Property is inactive');
    const { arrival, departure, nights } = this.period(dto);
    if (dto.arrivalDate < this.localDay(property.timezone)) throw new BadRequestException('Arrival cannot be in the past');
    const unit = await this.unit(businessId, propertyId, dto.unitId);
    if (!unit.isActive || !unit.unitType.isActive) throw new BadRequestException('Room is inactive');
    if (dto.guestCount > unit.unitType.maxGuests) throw new BadRequestException('Guest count exceeds room capacity');
    try {
      return await this.prisma.$transaction(async tx => {
        await this.lockedUnit(tx, businessId, propertyId, dto.unitId);
        const [liveProperty, liveUnit] = await Promise.all([
          tx.accommodationProperty.findFirst({ where: { id: propertyId, businessId, isActive: true } }),
          tx.accommodationUnit.findFirst({ where: { id: dto.unitId, businessId, propertyId, isActive: true }, include: { unitType: true } }),
        ]);
        if (!liveProperty || !liveUnit?.unitType.isActive) throw new ConflictException('Property or room is no longer active');
        const today = this.localDay(liveProperty.timezone);
        if (dto.arrivalDate < today || dto.guestCount > liveUnit.unitType.maxGuests || !dto.guestName.trim()) {
          throw new BadRequestException('Review arrival date, guest name and current room capacity');
        }
        const overdueFilter = this.overdueDepartureFilter(today, departure);
        if (overdueFilter && await tx.accommodationReservation.findFirst({
          where: { businessId, propertyId, unitId: dto.unitId, ...overdueFilter }, select: { id: true },
        })) throw new ConflictException('Room has a checked-in guest due or overdue for departure. Complete the stay before accepting another booking');
        const overlapping = await tx.accommodationReservation.findFirst({ where: {
          businessId, propertyId, unitId: dto.unitId, status: { in: BLOCKING }, arrivalDate: { lt: departure }, departureDate: { gt: arrival },
        }, select: { id: true } });
        if (overlapping || await this.maintenanceConflict(tx, businessId, propertyId, dto.unitId, dto.arrivalDate, dto.departureDate, liveProperty.timezone)) {
          throw new ConflictException('Room is unavailable for those dates');
        }
        const rate = liveUnit.unitType.baseRate;
        const booking = await tx.accommodationReservation.create({ data: {
          businessId, propertyId, unitId: dto.unitId, arrivalDate: arrival, departureDate: departure,
          guestName: dto.guestName.trim(), guestPhone: dto.guestPhone?.trim() || null,
          guestEmail: dto.guestEmail?.trim().toLowerCase() || null, guestCount: dto.guestCount,
          notes: dto.notes?.trim() || null, nightlyRate: rate, estimatedTotal: rate.mul(nights), currency: liveUnit.unitType.currency,
          status: 'CONFIRMED', createdByUserId: this.actorId(user),
        } });
        await this.event(tx, user, booking, 'RESERVED', null, 'CONFIRMED');
        return booking;
      }, { timeout: 15000 });
    } catch (error) { return this.rethrow(error); }
  }
  private async reservation(user: Actor, propertyId: string, reservationId: string) {
    const businessId = this.tenant(user);
    const row = await this.prisma.accommodationReservation.findFirst({ where: { id: reservationId, propertyId, businessId } });
    if (!row) throw new NotFoundException('Reservation not found');
    return row;
  }
  async history(user: Actor, propertyId: string, reservationId: string) {
    const businessId = this.tenant(user);
    await this.reservation(user, propertyId, reservationId);
    // No guest PII is included in the event table. Only the owning business can read this reservation's history.
    return this.prisma.accommodationStayEvent.findMany({
      where: { businessId, propertyId, reservationId },
      select: { id: true, type: true, previousStatus: true, nextStatus: true, unitId: true, actorUserId: true, occurredAt: true },
      orderBy: [{ occurredAt: 'asc' }, { id: 'asc' }], take: 200,
    });
  }
  async cancel(user: Actor, propertyId: string, reservationId: string) {
    const businessId = this.tenant(user);
    this.actorId(user);
    await this.prisma.$transaction(async tx => {
      const scoped = await tx.accommodationReservation.findFirst({ where: { id: reservationId, businessId, propertyId }, select: { unitId: true } });
      if (!scoped) throw new NotFoundException('Reservation not found');
      await this.lockedUnit(tx, businessId, propertyId, scoped.unitId);
      await this.lockReservation(tx, businessId, propertyId, reservationId);
      const current = await tx.accommodationReservation.findFirst({ where: { id: reservationId, businessId, propertyId } });
      if (!current || current.unitId !== scoped.unitId || current.status !== 'CONFIRMED') throw new ConflictException('Only unchanged confirmed reservations can be cancelled');
      // Current guest accounts are estimates, not payment ledgers. Even a zero net
      // amount cannot establish that a recorded obligation has been resolved.
      const [entry, orderLink, service] = await Promise.all([
        tx.accommodationGuestEntry.findFirst({ where: { businessId, propertyId, account: { reservationId, businessId, propertyId } }, select: { id: true } }),
        tx.accommodationRoomPosOrder.findFirst({ where: { businessId, propertyId, reservationId }, select: { id: true } }),
        tx.accommodationGuestServiceRequest.findFirst({ where: { businessId, propertyId, reservationId }, select: { id: true } }),
      ]);
      if (entry || orderLink || service) throw new ConflictException('Cancellation requires review of linked guest-account, room-order or service records. No obligations were changed');
      const result = await tx.accommodationReservation.updateMany({
        where: { id: current.id, businessId, propertyId, status: 'CONFIRMED' },
        data: { status: 'CANCELLED', cancelledAt: new Date() },
      });
      if (!result.count) throw new ConflictException('Reservation was changed by another user');
      await this.event(tx, user, current, 'CANCELLED', 'CONFIRMED', 'CANCELLED');
    }, { timeout: 15000 });
    return { status: 'CANCELLED' };
  }
  async checkIn(user: Actor, propertyId: string, reservationId: string) {
    const businessId = this.tenant(user);
    this.actorId(user);
    const property = await this.property(businessId, propertyId);
    if (!property.isActive) throw new ConflictException('Hotel is inactive');
    await this.prisma.$transaction(async tx => {
      // Lock the room BEFORE reading reservation and housekeeping condition, serializing with checkout and cleaning updates.
      const scoped = await tx.accommodationReservation.findFirst({
        where: { id: reservationId, businessId, propertyId }, select: { unitId: true },
      });
      if (!scoped) throw new NotFoundException('Reservation not found');
      const locked = await tx.$queryRaw<Array<{ id: string }>>`
        SELECT "id" FROM "AccommodationUnit"
        WHERE "id"=${scoped.unitId} AND "businessId"=${businessId} AND "propertyId"=${propertyId} FOR UPDATE`;
      if (!locked.length) throw new NotFoundException('Room not found');
      await this.lockReservation(tx, businessId, propertyId, reservationId);
      const current = await tx.accommodationReservation.findFirst({
        where: { id: reservationId, businessId, propertyId },
      });
      if (!current) throw new NotFoundException('Reservation not found');
      if (current.unitId !== scoped.unitId) throw new ConflictException('Room assignment changed. Refresh before proceeding');
      const liveProperty = await tx.accommodationProperty.findFirst({ where: { id: propertyId, businessId, isActive: true } });
      if (!liveProperty) throw new ConflictException('Hotel is inactive');
      const today = this.localDay(liveProperty.timezone);
      if (current.status !== 'CONFIRMED' || current.arrivalDate.toISOString().slice(0, 10) > today || current.departureDate.toISOString().slice(0, 10) <= today) {
        throw new ConflictException('Reservation cannot be checked in on this date');
      }
      const room = await tx.accommodationUnit.findFirst({
        where: { id: current.unitId, businessId, propertyId },
        select: { isActive: true, unitType: { select: { isActive: true, maxGuests: true } } },
      });
      if (!room?.isActive || !room.unitType.isActive) throw new ConflictException('Room is inactive');
      if (current.guestCount < 1 || current.guestCount > room.unitType.maxGuests) throw new ConflictException('Guest count exceeds current room capacity');
      // An overdue stay remains occupied even when its scheduled dates no longer overlap.
      // Check under the existing room lock, before creating another active stay.
      const otherStay = await tx.accommodationReservation.findFirst({
        where: { businessId, propertyId, unitId: current.unitId, status: 'CHECKED_IN', id: { not: current.id } },
        select: { id: true },
      });
      if (otherStay) throw new ConflictException('This room still has a checked-in guest. Complete that stay before checking in another guest.');
      const readiness = await tx.accommodationHousekeepingState.findFirst({
        where: { unitId: current.unitId, businessId, propertyId }, select: { condition: true },
      });
      if (readiness?.condition !== 'INSPECTED') {
        throw new ConflictException('Room is not ready for check-in. Housekeeping inspection is required.');
      }
      const arrival = current.arrivalDate.toISOString().slice(0, 10);
      const departure = current.departureDate.toISOString().slice(0, 10);
      if (await this.maintenanceConflict(tx, businessId, propertyId, current.unitId, arrival, departure, liveProperty.timezone)) {
        throw new ConflictException('Room is blocked for maintenance');
      }
      const result = await tx.accommodationReservation.updateMany({
        where: { id: current.id, businessId, propertyId, status: 'CONFIRMED' },
        data: { status: 'CHECKED_IN', checkedInAt: new Date() },
      });
      if (!result.count) throw new ConflictException('Reservation was changed by another user');
      await this.event(tx, user, current, 'CHECKED_IN', 'CONFIRMED', 'CHECKED_IN');
    }, { timeout: 15000 });
    return { status: 'CHECKED_IN' };
  }
  async checkOut(user: Actor, propertyId: string, reservationId: string) {
    const businessId = this.tenant(user);
    this.actorId(user);
    await this.prisma.$transaction(async tx => {
      const scoped = await tx.accommodationReservation.findFirst({
        where: { id: reservationId, businessId, propertyId }, select: { unitId: true },
      });
      if (!scoped) throw new NotFoundException('Reservation not found');
      // Serialize checkout's DIRTY transition with manual housekeeping updates.
      const locked = await tx.$queryRaw<Array<{ id: string }>>`
        SELECT "id" FROM "AccommodationUnit"
        WHERE "id"=${scoped.unitId} AND "businessId"=${businessId} AND "propertyId"=${propertyId} FOR UPDATE`;
      if (!locked.length) throw new NotFoundException('Room not found');
      await this.lockReservation(tx, businessId, propertyId, reservationId);
      const current = await tx.accommodationReservation.findFirst({
        where: { id: reservationId, businessId, propertyId },
      });
      if (!current) throw new NotFoundException('Reservation not found');
      if (current.unitId !== scoped.unitId) throw new ConflictException('Room assignment changed. Refresh before proceeding');
      if (current.status !== 'CHECKED_IN') throw new ConflictException('Guest is not checked in');
      const otherStay = await tx.accommodationReservation.findFirst({ where: { businessId, propertyId, unitId: current.unitId, status: 'CHECKED_IN', id: { not: current.id } }, select: { id: true } });
      if (otherStay) throw new ConflictException('Multiple active stays exist for this room. Resolve the inconsistency before checkout');
      const openService = await tx.accommodationGuestServiceRequest.findFirst({ where: { businessId, propertyId, reservationId, status: { in: ['REQUESTED', 'ASSIGNED', 'IN_PROGRESS'] } }, select: { id: true } });
      if (openService) throw new ConflictException('Checkout blocked: complete or legitimately cancel all outstanding guest service requests first');
      const accountEntry = await tx.accommodationGuestEntry.findFirst({ where: { businessId, propertyId, account: { reservationId, businessId, propertyId } }, select: { id: true } });
      if (accountEntry) throw new ConflictException('Checkout blocked: recorded guest-account entries require governed financial reconciliation. Operational credits are not payments');
      // Operational checkout must not orphan room POS drafts or unpaid/dispatched orders.
      // Room-order creation and dispatch also take the room lock; no stock or billing
      // mutation is performed here. Terminal order status alone is not financial certification.
      const unresolvedOrder = await tx.accommodationRoomPosOrder.findFirst({
        where: { businessId, propertyId, reservationId: current.id,
          order: { is: { status: { notIn: ['SETTLED', 'COMPLETED', 'CANCELLED'] } } } },
        select: { order: { select: { orderNumber: true, status: true } } },
      });
      if (unresolvedOrder) {
        throw new ConflictException(`Checkout blocked: room POS order ${unresolvedOrder.order.orderNumber} (${unresolvedOrder.order.status}) is unresolved. Resolve it through Room POS before checkout. Checkout does not settle bills or release stock.`);
      }
      // A terminal order status is not evidence that canonical inventory reservations
      // were consumed/released. Preserve the stay when any linked stock is still held.
      const pendingStock = await tx.$queryRaw<Array<{ orderNumber: number }>>`
        SELECT o."orderNumber" FROM "AccommodationRoomPosOrder" l
        JOIN "Order" o ON o."id" = l."orderId" AND o."businessId" = l."businessId"
        JOIN "InventoryStockReservation" r ON r."orderId" = o."id" AND r."businessId" = o."businessId"
        WHERE l."businessId" = ${businessId} AND l."propertyId" = ${propertyId}
          AND l."reservationId" = ${current.id} AND r."status" = 'DRAFT'
        ORDER BY o."orderNumber" LIMIT 1`;
      if (pendingStock.length) {
        throw new ConflictException(`Checkout blocked: room POS order ${pendingStock[0].orderNumber} still has reserved stock. Complete inventory reconciliation before checkout. No stock was changed.`);
      }
      const result = await tx.accommodationReservation.updateMany({
        where: { id: current.id, businessId, propertyId, status: 'CHECKED_IN' },
        data: { status: 'CHECKED_OUT', checkedOutAt: new Date() },
      });
      if (!result.count) throw new ConflictException('Reservation changed');
      await tx.accommodationHousekeepingState.upsert({
        where: { unitId: current.unitId },
        create: { unitId: current.unitId, propertyId, businessId, condition: 'DIRTY', changedByUserId: this.actorId(user) },
        update: { condition: 'DIRTY', changedByUserId: this.actorId(user) },
      });
      await this.event(tx, user, current, 'CHECKED_OUT', 'CHECKED_IN', 'CHECKED_OUT');
    }, { timeout: 15000 });
    return { status: 'CHECKED_OUT', note: 'Room marked dirty for housekeeping. Payment settlement remains with the existing finance system.' };
  }
}
