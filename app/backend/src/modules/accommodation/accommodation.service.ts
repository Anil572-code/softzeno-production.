import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from "@nestjs/common";
import { Prisma } from "@prisma/client";
import { PrismaService } from "../../database/prisma/prisma.service";
import { CreateBlockDto, CreatePropertyDto, CreateUnitDto, CreateUnitTypeDto, UpdatePropertyDto, UpdateUnitDto, UpdateUnitTypeDto, QuickAddAccommodationRoomsDto } from "./accommodation.dto";
import { UpdateAccommodationPosOutletDto } from "./pos-outlet-binding.dto";

@Injectable()
export class AccommodationService {
  constructor(private readonly prisma: PrismaService) {}

  private businessId(user: { businessId?: string | null } | undefined): string {
    if (!user?.businessId) throw new ForbiddenException("Tenant business context is required");
    return user.businessId;
  }
  private async property(businessId: string, propertyId: string) {
    const row = await this.prisma.accommodationProperty.findFirst({ where: { id: propertyId, businessId } });
    if (!row) throw new NotFoundException("Accommodation property not found");
    return row;
  }
  private async unit(businessId: string, propertyId: string, unitId: string) {
    const row = await this.prisma.accommodationUnit.findFirst({ where: { id: unitId, propertyId, businessId } });
    if (!row) throw new NotFoundException("Accommodation unit not found");
    return row;
  }
  private async unitType(businessId: string, propertyId: string, typeId: string) {
    const row = await this.prisma.accommodationUnitType.findFirst({ where: { id: typeId, propertyId, businessId } });
    if (!row) throw new NotFoundException("Accommodation unit type not found");
    return row;
  }
  private conflict(error: unknown): never {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
      throw new ConflictException("Accommodation code already exists in this property");
    }
    throw error;
  }
  listProperties(user: { businessId?: string | null }, outletId: string) {
    if (!outletId) throw new ForbiddenException('Current work outlet required');
    return this.prisma.accommodationProperty.findMany({
      where: { businessId: this.businessId(user), posOutletId: outletId }, orderBy: { code: 'asc' },
    });
  }
  listUnboundProperties(user: { businessId?: string | null }) {
    return this.prisma.accommodationProperty.findMany({
      where: { businessId: this.businessId(user), posOutletId: null }, orderBy: { code: 'asc' },
    });
  }
  async createProperty(
    user: { businessId?: string | null; id?: string | null; userId?: string | null },
    dto: CreatePropertyDto, outletId: string,
  ) {
    const businessId = this.businessId(user);
    const actorUserId = String(user.id || user.userId || '').trim();
    if (!actorUserId || !outletId) throw new ForbiddenException('Authenticated work outlet and operator required');
    try {
      return await this.prisma.$transaction(async tx => {
        const created = await tx.accommodationProperty.create({
          data: { ...dto, code: dto.code.trim().toUpperCase(), businessId, posOutletId: outletId },
        });
        await tx.accommodationPosOutletBindingEvent.create({
          data: { businessId, propertyId: created.id, previousOutletId: null, nextOutletId: outletId, actorUserId },
        });
        return created;
      });
    } catch (error) { return this.conflict(error); }
  }
  async updateProperty(user: { businessId?: string | null }, propertyId: string, dto: UpdatePropertyDto) {
    const businessId = this.businessId(user);
    const result = await this.prisma.accommodationProperty.updateMany({ where: { id: propertyId, businessId }, data: dto });
    if (!result.count) throw new NotFoundException("Accommodation property not found");
    return this.property(businessId, propertyId);
  }

  /** POS outlet mapping is scoped to the hotel tenant and never posts an order or guest charge. */
  async listPosOutlets(user: { businessId?: string | null }, propertyId: string, outletId: string) {
    const businessId = this.businessId(user);
    const property = await this.property(businessId, propertyId);
    const outlets = await this.prisma.outlet.findMany({
      where: { id: outletId, businessId, status: 'ACTIVE', type: { in: ['RESTAURANT', 'CAFE', 'BAR', 'HOTEL', 'CLOUD_KITCHEN'] } },
      select: { id: true, name: true, code: true, type: true, status: true },
      orderBy: [{ isDefault: 'desc' }, { name: 'asc' }], take: 100,
    });
    return { propertyId, selectedOutletId: property.posOutletId, outlets };
  }

  async updatePosOutlet(
    user: { businessId?: string | null; userId?: string | null; id?: string | null; sub?: string | null },
    propertyId: string,
    dto: UpdateAccommodationPosOutletDto,
  ) {
    const businessId = this.businessId(user);
    const actorUserId = String(user.id || user.userId || user.sub || '').trim();
    if (!actorUserId) throw new ForbiddenException('Authenticated operator required');
    if (!Object.prototype.hasOwnProperty.call(dto, 'outletId') ||
        !Object.prototype.hasOwnProperty.call(dto, 'expectedOutletId')) {
      throw new BadRequestException('Outlet and previously selected outlet must both be provided');
    }
    const next = dto.outletId === null ? null : String(dto.outletId || '').trim();
    const expected = dto.expectedOutletId === null ? null : String(dto.expectedOutletId || '').trim();
    if (next === '' || expected === '') throw new BadRequestException('Use null to disconnect an outlet');
    return this.prisma.$transaction(async tx => {
      const locked = await tx.$queryRaw<Array<{ id: string }>>`SELECT "id" FROM "AccommodationProperty" WHERE "id"=${propertyId} AND "businessId"=${businessId} FOR UPDATE`;
      if (!locked.length) throw new NotFoundException('Accommodation property not found');
      const property = await tx.accommodationProperty.findFirst({ where: { id: propertyId, businessId } });
      if (!property) throw new NotFoundException('Accommodation property not found');
      if (!property.isActive) throw new ConflictException('Inactive hotel cannot change POS outlet mapping');
      if ((property.posOutletId || null) !== expected) throw new ConflictException('POS outlet selection changed. Refresh and review again.');
      if (next) {
        const outlet = await tx.outlet.findFirst({
          where: { id: next, businessId, status: 'ACTIVE', type: { in: ['RESTAURANT', 'CAFE', 'BAR', 'HOTEL', 'CLOUD_KITCHEN'] } },
          select: { id: true },
        });
        if (!outlet) throw new BadRequestException('Choose an active restaurant/POS outlet belonging to this business');
      }
      if ((property.posOutletId || null) === next) return property;
      // HK1-P1: a linked hotel store cannot silently follow an outlet remapping.
      const boundStores = await tx.accommodationHousekeepingInventoryStore.count({ where: { businessId, propertyId } });
      if (boundStores > 0) throw new ConflictException('This hotel has dedicated housekeeping stores. Outlet reassignment requires a future governed stock-location migration.');
      const updated = await tx.accommodationProperty.update({ where: { id: propertyId }, data: { posOutletId: next } });
      await tx.accommodationPosOutletBindingEvent.create({
        data: { businessId, propertyId, previousOutletId: property.posOutletId, nextOutletId: next, actorUserId },
      });
      return updated;
    });
  }

  /**
   * Hotel operators enter rooms, not internal codes. All new records commit together.
   * The business row lock serializes simultaneous quick-add requests from one tenant;
   * unique database constraints remain the last line of defense against duplicates.
   */
  async quickAddRooms(user: { businessId?: string | null; id?: string | null; userId?: string | null }, dto: QuickAddAccommodationRoomsDto, outletId: string) {
    const actorUserId = String(user.id || user.userId || '').trim();
    if (!outletId || !actorUserId) throw new ForbiddenException('Current authorized outlet and operator required');
    const businessId = this.businessId(user);
    const codes = Array.isArray(dto.roomCodes) ? dto.roomCodes.map(code => String(code).trim().toUpperCase()) : [];
    if (!codes.length || codes.length > 50 || codes.some(code => !/^[A-Z0-9][A-Z0-9 _-]{0,23}$/.test(code))) {
      throw new BadRequestException("Provide 1 to 50 valid room numbers (letters, numbers, spaces, dash or underscore)");
    }
    if (new Set(codes).size !== codes.length) throw new ConflictException("Duplicate room numbers in this request");
    if (!Number.isInteger(dto.maxGuests) || dto.maxGuests < 1 || dto.maxGuests > 30 || !Number.isFinite(dto.baseRate) || dto.baseRate < 0 || dto.baseRate > 999999999) {
      throw new BadRequestException("Enter valid guest capacity and non-negative nightly rate");
    }
    const hotelName = dto.hotelName?.trim();
    const roomType = dto.roomType?.trim();
    if (dto.floor && dto.floor.trim().length > 32) throw new BadRequestException("Floor is too long");
    try {
      return await this.prisma.$transaction(async tx => {
        // Lock only the authenticated tenant's Business row, never a global booking table.
        const owner = await tx.$queryRaw<Array<{ id: string }>>`SELECT "id" FROM "Business" WHERE "id"=${businessId} FOR UPDATE`;
        if (!owner.length) throw new ForbiddenException("Tenant business not found");
        const allProperties = await tx.accommodationProperty.findMany({ where: { businessId }, orderBy: { createdAt: 'asc' } });
        const available = allProperties.filter(row => row.posOutletId === outletId);
        let property = dto.propertyId ? available.find(row => row.id === dto.propertyId) : available.length === 1 ? available[0] : undefined;
        if (dto.propertyId && !property) throw new NotFoundException('Hotel not found in the current work outlet');
        if (!property && available.length > 1) throw new BadRequestException('Choose the hotel in your work outlet before adding rooms');
        let createdProperty = false;
        if (!property) {
          if (allProperties.some(row => row.posOutletId === null)) {
            throw new ConflictException('An unconnected hotel exists. An owner must connect it under Room Management > Hotels before adding rooms.');
          }
          if (!hotelName || hotelName.length > 120) throw new BadRequestException('Enter your hotel name to add the first rooms');
          const takenCodes = new Set(allProperties.map(row => row.code));
          let code = 'MAIN';
          for (let suffix = 2; takenCodes.has(code); suffix++) code = `MAIN_${suffix}`;
          property = await tx.accommodationProperty.create({ data: { businessId, code, name: hotelName, timezone: 'Asia/Kathmandu', posOutletId: outletId } });
          await tx.accommodationPosOutletBindingEvent.create({
            data: { businessId, propertyId: property.id, previousOutletId: null, nextOutletId: outletId, actorUserId },
          });
          createdProperty = true;
        }
        if (!property.isActive) throw new BadRequestException("This hotel is inactive");
        const existing = await tx.accommodationUnit.findMany({ where: { businessId, propertyId: property.id, code: { in: codes } }, select: { code: true } });
        if (existing.length) throw new ConflictException(`Room number already exists: ${existing.map(row => row.code).join(", ")}`);
        const types = await tx.accommodationUnitType.findMany({ where: { businessId, propertyId: property.id } });
        let selected = dto.unitTypeId ? types.find(type => type.id === dto.unitTypeId) : roomType ? types.find(type => type.name.trim().toLowerCase() === roomType.toLowerCase()) : undefined;
        if (dto.unitTypeId && !selected) throw new NotFoundException("Room type not found for this hotel");
        let createdType = false;
        if (!selected) {
          if (!roomType || roomType.length > 120) throw new BadRequestException("Choose or name a room type");
          const baseCode = roomType.toUpperCase().replace(/[^A-Z0-9]+/g, "_").replace(/^_+|_+$/g, "").slice(0, 18) || "ROOM";
          let code = baseCode, suffix = 2;
          while (types.some(type => type.code === code)) { code = `${baseCode.slice(0, 18)}_${suffix++}`; }
          selected = await tx.accommodationUnitType.create({ data: { businessId, propertyId: property.id, code, name: roomType, maxGuests: dto.maxGuests, baseRate: dto.baseRate, currency: "NPR" } });
          createdType = true;
        }
        if (!selected.isActive) throw new BadRequestException("This room type is inactive");
        await tx.accommodationUnit.createMany({ data: codes.map(code => ({ businessId, propertyId: property.id, unitTypeId: selected.id, code, floor: dto.floor?.trim() || null })) });
        return { propertyId: property.id, propertyName: property.name, unitTypeId: selected.id, createdProperty, createdType, createdCount: codes.length, roomCodes: codes };
      }, { maxWait: 5000, timeout: 15000 });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && (error.code === "P2002" || error.code === "P2034")) {
        throw new ConflictException("Room setup conflicted with another update. Refresh and retry; no partial rooms were added.");
      }
      throw error;
    }
  }

  async listTypes(user: { businessId?: string | null }, propertyId: string) {
    const businessId = this.businessId(user);
    await this.property(businessId, propertyId);
    return this.prisma.accommodationUnitType.findMany({ where: { businessId, propertyId }, orderBy: { code: "asc" } });
  }
  async createType(user: { businessId?: string | null }, propertyId: string, dto: CreateUnitTypeDto) {
    const businessId = this.businessId(user);
    await this.property(businessId, propertyId);
    try {
      return await this.prisma.accommodationUnitType.create({ data: { ...dto, code: dto.code.trim().toUpperCase(), businessId, propertyId } });
    } catch (error) { return this.conflict(error); }
  }
  async updateType(user: { businessId?: string | null }, propertyId: string, typeId: string, dto: UpdateUnitTypeDto) {
    const businessId = this.businessId(user);
    const result = await this.prisma.accommodationUnitType.updateMany({ where: { id: typeId, businessId, propertyId }, data: dto });
    if (!result.count) throw new NotFoundException("Accommodation unit type not found");
    return this.unitType(businessId, propertyId, typeId);
  }
  async listUnits(user: { businessId?: string | null }, propertyId: string) {
    const businessId = this.businessId(user);
    await this.property(businessId, propertyId);
    return this.prisma.accommodationUnit.findMany({ where: { businessId, propertyId }, include: { unitType: { select: { code: true, name: true, maxGuests: true } } }, orderBy: { code: "asc" } });
  }
  async createUnit(user: { businessId?: string | null }, propertyId: string, dto: CreateUnitDto) {
    const businessId = this.businessId(user);
    const property = await this.property(businessId, propertyId);
    if (!property.isActive) throw new BadRequestException("Property is inactive");
    const type = await this.unitType(businessId, propertyId, dto.unitTypeId);
    if (!type.isActive) throw new BadRequestException("Unit type is inactive");
    try {
      return await this.prisma.accommodationUnit.create({ data: { ...dto, code: dto.code.trim().toUpperCase(), businessId, propertyId } });
    } catch (error) { return this.conflict(error); }
  }
  async updateUnit(user: { businessId?: string | null }, propertyId: string, unitId: string, dto: UpdateUnitDto) {
    const businessId = this.businessId(user);
    await this.unit(businessId, propertyId, unitId);
    if (dto.unitTypeId) {
      const type = await this.unitType(businessId, propertyId, dto.unitTypeId);
      if (!type.isActive) throw new BadRequestException("Unit type is inactive");
    }
    const result = await this.prisma.accommodationUnit.updateMany({ where: { id: unitId, businessId, propertyId }, data: dto });
    if (!result.count) throw new NotFoundException("Accommodation unit not found");
    return this.unit(businessId, propertyId, unitId);
  }
  async listBlocks(user: { businessId?: string | null }, propertyId: string, unitId: string) {
    const businessId = this.businessId(user);
    await this.unit(businessId, propertyId, unitId);
    return this.prisma.accommodationUnitBlock.findMany({ where: { businessId, propertyId, unitId }, orderBy: { startsAt: "desc" } });
  }
  async createBlock(user: { businessId?: string | null }, propertyId: string, unitId: string, dto: CreateBlockDto) {
    const businessId = this.businessId(user);
    await this.unit(businessId, propertyId, unitId);
    const startsAt = new Date(dto.startsAt);
    const endsAt = new Date(dto.endsAt);
    if (!(startsAt < endsAt)) throw new BadRequestException("Block start must precede block end");
    const property = await this.property(businessId, propertyId);
    return this.prisma.$transaction(async tx => {
      // Same unit-row lock as reservation creation: blocks and bookings serialize safely.
      const locked = await tx.$queryRaw<Array<{id: string}>>`SELECT "id" FROM "AccommodationUnit" WHERE "id"=${unitId} FOR UPDATE`;
      if (!locked.length) throw new NotFoundException("Accommodation unit not found");
      const overlaps = await tx.$queryRaw<Array<{id: string}>>`
        SELECT "id" FROM "AccommodationReservation"
        WHERE "businessId"=${businessId} AND "propertyId"=${propertyId} AND "unitId"=${unitId}
          AND "status" IN ('CONFIRMED', 'CHECKED_IN', 'CHECKED_OUT')
          AND tstzrange(("arrivalDate"::timestamp AT TIME ZONE ${property.timezone}),
                         ("departureDate"::timestamp AT TIME ZONE ${property.timezone}), '[)')
              && tstzrange(${startsAt.toISOString()}::timestamptz, ${endsAt.toISOString()}::timestamptz, '[)')
        LIMIT 1`;
      if (overlaps.length) throw new ConflictException("Maintenance overlaps an existing reservation");
      return tx.accommodationUnitBlock.create({ data: { businessId, propertyId, unitId, startsAt, endsAt, reason: dto.reason.trim() } });
    });
  }
  async cancelBlock(user: { businessId?: string | null }, propertyId: string, unitId: string, blockId: string) {
    const businessId = this.businessId(user);
    await this.unit(businessId, propertyId, unitId);
    const result = await this.prisma.accommodationUnitBlock.updateMany({ where: { id: blockId, businessId, propertyId, unitId, cancelledAt: null }, data: { cancelledAt: new Date() } });
    if (!result.count) throw new NotFoundException("Active maintenance block not found");
    return { cancelled: true };
  }
}
