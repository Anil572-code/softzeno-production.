import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { AccommodationGuestServiceCategory, AccommodationGuestServiceEventType, AccommodationGuestServiceStatus, Prisma } from '@prisma/client';
import { PrismaService } from '../../database/prisma/prisma.service';
import { AdvanceGuestServiceDto, CreateGuestServiceDto } from './guest-service.dto';

type Actor = { id?: string | null; businessId?: string | null };

@Injectable()
export class AccommodationGuestServiceService {
  constructor(private readonly prisma: PrismaService) {}
  private actor(user: Actor) {
    if (!user?.businessId || !user?.id) throw new ForbiddenException('Authenticated business user required');
    return { businessId: user.businessId, userId: user.id };
  }
  private async scopedRoom(businessId: string, propertyId: string, unitId: string) {
    const [property, unit] = await Promise.all([
      this.prisma.accommodationProperty.findFirst({ where: { id: propertyId, businessId }, select: { id: true, isActive: true } }),
      this.prisma.accommodationUnit.findFirst({ where: { id: unitId, propertyId, businessId }, select: { id: true, isActive: true } }),
    ]);
    if (!property || !unit) throw new NotFoundException('Room not found');
    return { property, unit };
  }
  async list(user: Actor, propertyId: string, unitId: string) {
    const { businessId } = this.actor(user);
    await this.scopedRoom(businessId, propertyId, unitId);
    // Explicit bounded read: history is linked to the room, not an unscoped guest account.
    return this.prisma.accommodationGuestServiceRequest.findMany({
      where: { businessId, propertyId, unitId },
      include: { events: { orderBy: { occurredAt: 'desc' }, take: 25 } },
      orderBy: { createdAt: 'desc' }, take: 100,
    });
  }
  async create(user: Actor, propertyId: string, unitId: string, dto: CreateGuestServiceDto) {
    const { businessId, userId } = this.actor(user);
    const normalized = dto.description.trim();
    if (normalized.length < 3) throw new BadRequestException('Describe the requested service');
    const { property, unit } = await this.scopedRoom(businessId, propertyId, unitId);
    if (!property.isActive || !unit.isActive) throw new ConflictException('Inactive property or room');
    // Lock the same room row that guest check-in/out locks. This serializes
    // service creation with departures and prevents attaching it to a stale stay.
    return this.prisma.$transaction(async tx => {
      const locked = await tx.$queryRaw<Array<{ id: string }>>`SELECT "id" FROM "AccommodationUnit" WHERE "id"=${unitId} AND "businessId"=${businessId} AND "propertyId"=${propertyId} FOR UPDATE`;
      if (!locked.length) throw new NotFoundException('Room not found');
      const [liveUnit, liveProperty] = await Promise.all([
        tx.accommodationUnit.findFirst({ where: { id: unitId, propertyId, businessId, isActive: true }, select: { id: true } }),
        tx.accommodationProperty.findFirst({ where: { id: propertyId, businessId, isActive: true }, select: { id: true } }),
      ]);
      if (!liveUnit || !liveProperty) throw new ConflictException('The room or hotel is no longer active');
      const already = await tx.accommodationGuestServiceRequest.findFirst({ where: { businessId, propertyId, requestKey: dto.requestKey } });
      if (already) {
        if (already.unitId !== unitId || already.description !== normalized || already.category !== (dto.category as AccommodationGuestServiceCategory) || already.createdByUserId !== userId) throw new ConflictException('Request key already used');
        if (dto.expectedReservationId && already.reservationId !== dto.expectedReservationId) throw new ConflictException('Request key is bound to a different stay');
        return already;
      }
      const reservation = await tx.accommodationReservation.findFirst({
        where: { businessId, propertyId, unitId, status: 'CHECKED_IN' }, select: { id: true },
      });
      if (!reservation) throw new ConflictException('A checked-in guest is required for a guest service request');
      // The room row is locked above, serializing this check with check-in/out.
      // Reject a confirmation prepared for the previous guest after room turnover.
      if (dto.expectedReservationId && reservation.id !== dto.expectedReservationId) {
        throw new ConflictException('The checked-in stay changed. Refresh the room before creating this request');
      }
      try {
        // Use two scalar creates in the same transaction. Prisma nested relation
        // input excludes the tenant foreign-key scalars, whereas the standalone
        // event input accepts the composite tenant+request foreign key.
        const created = await tx.accommodationGuestServiceRequest.create({
          data: {
            businessId, propertyId, unitId, reservationId: reservation.id,
            requestKey: dto.requestKey, category: dto.category as AccommodationGuestServiceCategory, description: normalized, createdByUserId: userId,
          },
        });
        await tx.accommodationGuestServiceEvent.create({
          data: { businessId, propertyId, requestId: created.id, type: 'CREATED', nextStatus: 'REQUESTED', actorUserId: userId },
        });
        return created;
      } catch (error) {
        if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') throw new ConflictException('Concurrent service request submission; refresh the room queue');
        throw error;
      }
    });
  }
  async advance(user: Actor, propertyId: string, unitId: string, requestId: string, dto: AdvanceGuestServiceDto) {
    const { businessId, userId } = this.actor(user);
    await this.scopedRoom(businessId, propertyId, unitId);
    return this.prisma.$transaction(async tx => {
      // Serialize service advancement with room checkout and service creation.
      const roomLock = await tx.$queryRaw<Array<{ id: string }>>`SELECT "id" FROM "AccommodationUnit" WHERE "id"=${unitId} AND "businessId"=${businessId} AND "propertyId"=${propertyId} FOR UPDATE`;
      if (!roomLock.length) throw new NotFoundException('Room not found');
      const lock = await tx.$queryRaw<Array<{ id: string }>>`SELECT "id" FROM "AccommodationGuestServiceRequest" WHERE "id"=${requestId} AND "businessId"=${businessId} AND "propertyId"=${propertyId} AND "unitId"=${unitId} FOR UPDATE`;
      if (!lock.length) throw new NotFoundException('Guest service request not found');
      const current = await tx.accommodationGuestServiceRequest.findFirst({ where: { id: requestId, businessId, propertyId, unitId } });
      if (!current) throw new NotFoundException('Guest service request not found');
      if (current.status !== (dto.expectedStatus as AccommodationGuestServiceStatus)) throw new ConflictException('Request was updated. Refresh its status.');
      if (current.status === 'COMPLETED' || current.status === 'CANCELLED') throw new ConflictException('Closed requests cannot be reopened');
      const next = dto.status as AccommodationGuestServiceStatus;
      const stay = await tx.accommodationReservation.findFirst({ where: { id: current.reservationId, businessId, propertyId, unitId, status: 'CHECKED_IN' }, select: { id: true } });
      if (!stay && next !== 'CANCELLED') throw new ConflictException('The linked guest is no longer checked in. Only an authorized cancellation with a reason is permitted');
      const valid = (current.status === 'REQUESTED' && (next === 'ASSIGNED' || next === 'CANCELLED')) ||
        (current.status === 'ASSIGNED' && (next === 'IN_PROGRESS' || next === 'CANCELLED')) ||
        (current.status === 'IN_PROGRESS' && (next === 'COMPLETED' || next === 'CANCELLED'));
      if (!valid) throw new BadRequestException('Invalid service request transition');
      if (current.assignedToUserId && current.assignedToUserId !== userId) throw new ForbiddenException('Only the assigned staff member can advance this request');
      const note = dto.note?.trim() || null;
      if (next === 'CANCELLED' && (!note || note.length < 5)) throw new BadRequestException('Cancellation requires a reason of at least five characters');
      const type: AccommodationGuestServiceEventType = next === 'ASSIGNED' ? 'CLAIMED' : next === 'IN_PROGRESS' ? 'STARTED' : next === 'COMPLETED' ? 'COMPLETED' : 'CANCELLED';
      const updated = await tx.accommodationGuestServiceRequest.update({
        where: { id: requestId },
        data: {
          status: next,
          ...(next === 'ASSIGNED' ? { assignedToUserId: userId } : {}),
          ...(next === 'COMPLETED' ? { completedAt: new Date() } : {}),
          ...(next === 'CANCELLED' ? { cancelledAt: new Date() } : {}),
        },
      });
      await tx.accommodationGuestServiceEvent.create({
        data: { businessId, propertyId, requestId, type, previousStatus: current.status, nextStatus: next, actorUserId: userId, note },
      });
      return updated;
    });
  }
}
