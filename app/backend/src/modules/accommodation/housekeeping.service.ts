import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../../database/prisma/prisma.service';
import { CreateHousekeepingTaskDto, SetRoomConditionDto, UpdateHousekeepingTaskDto } from './housekeeping.dto';
type Actor = { id?: string | null; businessId?: string | null };
@Injectable()
export class HousekeepingService {
  constructor(private readonly prisma: PrismaService) {}
  private tenant(user: Actor): string { if (!user?.businessId) throw new ForbiddenException('Business context required'); return user.businessId; }
  private async property(businessId: string, propertyId: string) {
    const row = await this.prisma.accommodationProperty.findFirst({ where: { id: propertyId, businessId } });
    if (!row) throw new NotFoundException('Property not found');
    return row;
  }
  private async unit(businessId: string, propertyId: string, unitId: string) {
    const row = await this.prisma.accommodationUnit.findFirst({ where: { id: unitId, propertyId, businessId } });
    if (!row) throw new NotFoundException('Room not found');
    return row;
  }
  async rooms(user: Actor, propertyId: string) {
    const businessId = this.tenant(user);
    await this.property(businessId, propertyId);
    const now = new Date();
    const [rooms, states, occupants, blocks] = await Promise.all([
      this.prisma.accommodationUnit.findMany({ where: { businessId, propertyId }, orderBy: { code: 'asc' }, select: { id:true, code:true, floor:true, isActive:true } }),
      this.prisma.accommodationHousekeepingState.findMany({ where: { businessId, propertyId } }),
      this.prisma.accommodationReservation.findMany({ where: { businessId, propertyId, status: 'CHECKED_IN' }, select: { unitId: true } }),
      this.prisma.accommodationUnitBlock.findMany({ where: { businessId, propertyId, cancelledAt: null, startsAt: { lte: now }, endsAt: { gt: now } }, select: { unitId: true } }),
    ]);
    const stateMap = new Map(states.map(row => [row.unitId, row.condition]));
    const busy = new Set(occupants.map(row => row.unitId));
    const blocked = new Set(blocks.map(row => row.unitId));
    return rooms.map(row => ({ ...row, condition: stateMap.get(row.id) ?? 'UNASSESSED', occupied: busy.has(row.id), maintenance: blocked.has(row.id), ready: row.isActive && !busy.has(row.id) && !blocked.has(row.id) && stateMap.get(row.id) === 'INSPECTED' }));
  }
  async tasks(user: Actor, propertyId: string) {
    const businessId = this.tenant(user); await this.property(businessId, propertyId);
    return this.prisma.accommodationHousekeepingTask.findMany({ where: { businessId, propertyId }, include: { unit: { select: { code:true } } }, orderBy: { createdAt: 'desc' }, take: 200 });
  }
  async condition(user: Actor, propertyId: string, unitId: string, dto: SetRoomConditionDto) {
    const businessId = this.tenant(user); await this.unit(businessId, propertyId, unitId);
    return this.prisma.$transaction(async tx => {
      const lock = await tx.$queryRaw<Array<{id:string}>>`SELECT "id" FROM "AccommodationUnit" WHERE "id"=${unitId} AND "businessId"=${businessId} AND "propertyId"=${propertyId} FOR UPDATE`;
      if (!lock.length) throw new NotFoundException('Room not found');
      // The reservation check-in/checkout flow acquires the same unit row lock.
      // Read occupancy only AFTER this lock to prevent a race with guest arrival.
      const occupied = await tx.accommodationReservation.findFirst({
        where: { businessId, propertyId, unitId, status: 'CHECKED_IN' },
        select: { id: true },
      });
      if (occupied) throw new ConflictException('Room is occupied. Cleaning and inspection can be updated after guest checkout.');
      const prior = await tx.accommodationHousekeepingState.findUnique({ where: { unitId } });
      if (dto.condition === 'INSPECTED' && prior?.condition !== 'CLEAN' && prior?.condition !== 'INSPECTED') throw new BadRequestException('Room must be marked clean before inspection');
      return tx.accommodationHousekeepingState.upsert({
        where: { unitId },
        create: { unitId, propertyId, businessId, condition: dto.condition, changedByUserId: user.id || null },
        update: { condition: dto.condition, changedByUserId: user.id || null },
      });
    });
  }
  async createTask(user: Actor, propertyId: string, dto: CreateHousekeepingTaskDto) {
    const businessId = this.tenant(user); await this.unit(businessId, propertyId, dto.unitId);
    return this.prisma.accommodationHousekeepingTask.create({ data: { businessId, propertyId, unitId: dto.unitId, description: dto.description.trim(), assignedToUserId: dto.assignedToUserId?.trim() || null, createdByUserId: user.id || null } });
  }
  async updateTask(user: Actor, propertyId: string, taskId: string, dto: UpdateHousekeepingTaskDto) {
    const businessId = this.tenant(user);
    const current = await this.prisma.accommodationHousekeepingTask.findFirst({ where: { id: taskId, businessId, propertyId } });
    if (!current) throw new NotFoundException('Housekeeping task not found');
    if (current.status === 'DONE' || current.status === 'CANCELLED') throw new ConflictException('Completed tasks cannot be reopened');
    if (dto.status === 'OPEN') throw new BadRequestException('Task cannot be reset to open');
    const result = await this.prisma.accommodationHousekeepingTask.updateMany({ where: { id: taskId, businessId, propertyId, status: current.status }, data: { status: dto.status, completedAt: dto.status === 'DONE' ? new Date() : null } });
    if (!result.count) throw new ConflictException('Task was changed by another user');
    return this.prisma.accommodationHousekeepingTask.findUnique({ where: { id: taskId } });
  }
}
