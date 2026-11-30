import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../database/prisma/prisma.service';

type Actor = { businessId?: string | null };
const ZERO = () => new Prisma.Decimal(0);
const isoDate = (value: string): Date => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) throw new BadRequestException('Report dates must be YYYY-MM-DD');
  const date = new Date(value + 'T00:00:00.000Z');
  if (!Number.isFinite(date.getTime()) || date.toISOString().slice(0,10) !== value) throw new BadRequestException('Invalid calendar date');
  return date;
};

@Injectable()
export class AccommodationReportService {
  constructor(private readonly prisma: PrismaService) {}
  async summary(user: Actor, propertyId: string, from?: string, to?: string) {
    const businessId = user?.businessId;
    if (!businessId) throw new ForbiddenException('Business context required');
    const property = await this.prisma.accommodationProperty.findFirst({
      where: { id: propertyId, businessId }, select: { id: true, name: true, timezone: true },
    });
    if (!property) throw new NotFoundException('Property not found');
    const current = new Date();
    const fallbackFrom = current.toISOString().slice(0,7) + '-01';
    const fallbackTo = new Date(Date.parse(fallbackFrom + 'T00:00:00.000Z') + 32 * 86400000).toISOString().slice(0,7) + '-01';
    const fromStr = from || fallbackFrom;
    const toStr = to || fallbackTo;
    const start = isoDate(fromStr), end = isoDate(toStr);
    const periodDays = Math.round((end.getTime() - start.getTime()) / 86400000);
    if (periodDays < 1 || periodDays > 93) throw new BadRequestException('Report period must be 1 to 93 days');

    // A booking is included if it overlaps the selected window. Estimates are
    // whole-booking amounts, NOT apportioned revenue for the report period.
    const reservations = await this.prisma.accommodationReservation.findMany({
      where: { businessId, propertyId, arrivalDate: { lt: end }, departureDate: { gt: start } },
      select: { id: true, status: true, estimatedTotal: true, currency: true,
        arrivalDate: true, departureDate: true },
      orderBy: [{ arrivalDate: 'asc' }, { id: 'asc' }], take: 1001,
    });
    if (reservations.length > 1000) throw new BadRequestException('Report exceeds 1000 overlapping reservations. Narrow date range.');
    const roomCount = await this.prisma.accommodationUnit.count({ where: { businessId, propertyId, isActive: true } });
    const occupancyNow = await this.prisma.accommodationReservation.count({ where: { businessId, propertyId, status: 'CHECKED_IN' } });
    const conditionCounts = await this.prisma.accommodationHousekeepingState.groupBy({
      by: ['condition'], where: { businessId, propertyId }, _count: { unitId: true },
    });
    const activeTasks = await this.prisma.accommodationHousekeepingTask.count({
      where: { businessId, propertyId, status: { in: ['OPEN', 'IN_PROGRESS'] } },
    });
    const ids = reservations.filter(r => r.status !== 'CANCELLED').map(r => r.id);
    const accounts = ids.length ? await this.prisma.accommodationGuestAccount.findMany({
      where: { businessId, propertyId, reservationId: { in: ids } },
      select: { id: true, reservationId: true },
    }) : [];
    const accountIds = accounts.map(a => a.id);
    const groups = accountIds.length ? await this.prisma.accommodationGuestEntry.groupBy({
      by: ['accountId', 'kind'], where: { businessId, propertyId, accountId: { in: accountIds } },
      _sum: { amount: true }, _count: { id: true },
    }) : [];
    const currencies = new Map<string, { currency: string; roomEstimates: Prisma.Decimal; additionalCharges: Prisma.Decimal; adjustments: Prisma.Decimal; reservations: number }>();
    const bucket = (currency: string) => {
      let item = currencies.get(currency);
      if (!item) {
        item = { currency, roomEstimates: ZERO(), additionalCharges: ZERO(), adjustments: ZERO(), reservations: 0 };
        currencies.set(currency, item);
      }
      return item;
    };
    for (const reservation of reservations) {
      if (reservation.status === 'CANCELLED') continue;
      const item = bucket(reservation.currency);
      item.roomEstimates = item.roomEstimates.plus(reservation.estimatedTotal);
      item.reservations += 1;
    }
    const reservationCurrency = new Map(reservations.map(r => [r.id, r.currency]));
    const accountCurrency = new Map(accounts.map(a => [a.id, reservationCurrency.get(a.reservationId) || 'UNKNOWN']));
    let entryCount = 0;
    for (const group of groups) {
      const item = bucket(accountCurrency.get(group.accountId) || 'UNKNOWN');
      const amount = group._sum.amount || ZERO();
      if (group.kind === 'CHARGE') item.additionalCharges = item.additionalCharges.plus(amount);
      else item.adjustments = item.adjustments.plus(amount);
      entryCount += group._count.id;
    }
    const money = [...currencies.values()].map(item => ({
      currency: item.currency, reservations: item.reservations,
      roomEstimates: item.roomEstimates.toFixed(2),
      additionalCharges: item.additionalCharges.toFixed(2),
      manualCredits: item.adjustments.toFixed(2),
      projectedBalance: item.roomEstimates.plus(item.additionalCharges).minus(item.adjustments).toFixed(2),
    })).sort((a,b) => a.currency.localeCompare(b.currency));
    const statuses = { CONFIRMED: 0, CHECKED_IN: 0, CHECKED_OUT: 0, CANCELLED: 0 };
    let bookedRoomNights = 0;
    for (const reservation of reservations) {
      statuses[reservation.status] += 1;
      if (reservation.status !== 'CANCELLED') {
        const left = Math.max(start.getTime(), reservation.arrivalDate.getTime());
        const right = Math.min(end.getTime(), reservation.departureDate.getTime());
        bookedRoomNights += Math.max(0, Math.round((right-left) / 86400000));
      }
    }
    const condition = { DIRTY: 0, CLEAN: 0, INSPECTED: 0 };
    for (const row of conditionCounts) condition[row.condition] = row._count.unitId;
    return {
      property: { id: property.id, name: property.name, timezone: property.timezone },
      period: { from: fromStr, toExclusive: toStr, days: periodDays },
      reservationCount: reservations.length, statuses,
      roomCount, occupiedNow: occupancyNow, bookedRoomNights,
      roomNightCapacity: roomCount * periodDays,
      housekeeping: { condition, openTasks: activeTasks },
      operationalEntries: entryCount, money,
      financialStatus: 'UNSETTLED_OPERATIONAL_ESTIMATES',
      notes: [
        'Figures are booking estimates, NOT fiscal revenue, payments or accounts receivable.',
        'Bookings are selected by stay-date overlap; full booking amounts are shown without time-window proration.',
        'Manual credits are operational adjustments, never evidence of collected payment.',
        'POS room-charge posting and settlement require a separately approved Lane-B integration.',
      ],
    };
  }
}
