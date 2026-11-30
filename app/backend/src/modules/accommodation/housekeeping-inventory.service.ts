import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { createHash } from 'crypto';
import { PlatformModuleKey, Prisma } from '@prisma/client';
import { PrismaService } from '../../database/prisma/prisma.service';
import { SubscriptionPolicyService } from '../subscriptions/subscription-policy.service';
import { BindHousekeepingStoreDto, HOUSEKEEPING_STORE_ROLES, CreateHousekeepingStockDraftDto, HousekeepingStockActionDto } from './housekeeping-inventory.dto';
import { InventoryAuthorityService } from '../inventory/services/inventory-authority.service';

type Actor = { businessId?: string | null; id?: string | null; userId?: string | null; role?: string | null };
const HK_STOCK_REF = 'ACCOMMODATION_HOUSEKEEPING';
const ALLOWED_KINDS = ['OUTLET_STORE', 'DRY_STORE', 'WAREHOUSE', 'CENTRAL_STORE', 'OTHER'] as const;

/** HK1-P2: property-safe Inventory documents; canonical stock mutations stay with InventoryAuthorityService. */
@Injectable()
export class HousekeepingInventoryService {
  constructor(private readonly prisma: PrismaService, private readonly policy: SubscriptionPolicyService, private readonly authority: InventoryAuthorityService) {}

  private async context(actor: Actor, propertyId: string, outletId: string) {
    const businessId = String(actor?.businessId || '').trim();
    if (!businessId || !outletId) throw new ForbiddenException('Current authorized business and outlet required');
    await this.policy.assertModuleOperationalAccess(businessId, PlatformModuleKey.HOTEL_ROOMS, outletId);
    await this.policy.assertModuleOperationalAccess(businessId, PlatformModuleKey.INVENTORY, outletId);
    const property = await this.prisma.accommodationProperty.findFirst({
      where: { id: propertyId, businessId, posOutletId: outletId, isActive: true }, select: { id: true, name: true },
    });
    if (!property) throw new NotFoundException('Active hotel is unavailable in the current outlet');
    return { businessId, outletId, property };
  }

  async overview(actor: Actor, propertyId: string, outletId: string) {
    const { businessId, property } = await this.context(actor, propertyId, outletId);
    const bindings = await this.prisma.accommodationHousekeepingInventoryStore.findMany({
      where: { businessId, propertyId, outletId },
      include: { inventoryLocation: { select: { id: true, name: true, kind: true, isActive: true, isTrashed: true, outletId: true, scope: true } } },
      orderBy: { role: 'asc' },
    });
    const valid = bindings.filter(b => b.inventoryLocation.outletId === outletId && b.inventoryLocation.scope === 'OUTLET' && b.inventoryLocation.isActive && !b.inventoryLocation.isTrashed);
    const locationIds = valid.map(b => b.inventoryLocationId);
    const balances = locationIds.length ? await this.prisma.inventoryStockBalance.findMany({
      where: { businessId, locationId: { in: locationIds }, item: { isActive: true, isTrashed: false, classification: { in: ['CONSUMABLE', 'MERCHANDISE'] } } },
      select: { locationId: true, quantityOnHand: true, quantityReserved: true, item: { select: { id: true, name: true, unit: true, classification: true, lowStockLimit: true } } },
      orderBy: { item: { name: 'asc' } }, take: 1000,
    }) : [];
    return {
      propertyId, propertyName: property.name,
      stockPostingEnabled: valid.length > 0,
      bindings: bindings.map(b => ({ id: b.id, role: b.role, locationId: b.inventoryLocationId, name: b.inventoryLocation.name, active: valid.some(v => v.id === b.id), createdAt: b.createdAt })),
      items: balances.map(b => ({ locationId: b.locationId, itemId: b.item.id, name: b.item.name, unit: b.item.unit, classification: b.item.classification, onHand: b.quantityOnHand.toString(), reserved: b.quantityReserved.toString(), lowStockLimit: b.item.lowStockLimit.toString() })),
    };
  }

  /** Owner-only setup. Dedicated location may be bound to only ONE hotel. */
  async availableStores(actor: Actor, propertyId: string, outletId: string) {
    const { businessId } = await this.context(actor, propertyId, outletId);
    if (actor.role !== 'OWNER') throw new ForbiddenException('Only the business owner can bind hotel inventory stores');
    const [locations, inUse] = await Promise.all([
      this.prisma.inventoryLocation.findMany({ where: { businessId, outletId, scope: 'OUTLET', isActive: true, isTrashed: false, kind: { in: [...ALLOWED_KINDS] } }, select: { id: true, name: true, kind: true }, orderBy: { name: 'asc' } }),
      this.prisma.accommodationHousekeepingInventoryStore.findMany({ where: { businessId }, select: { inventoryLocationId: true } }),
    ]);
    const used = new Set(inUse.map(x => x.inventoryLocationId));
    return locations.filter(x => !used.has(x.id));
  }

  async bind(actor: Actor, propertyId: string, outletId: string, dto: BindHousekeepingStoreDto) {
    const { businessId } = await this.context(actor, propertyId, outletId);
    if (actor.role !== 'OWNER') throw new ForbiddenException('Only the business owner can bind hotel inventory stores');
    const actorId = String(actor.userId || actor.id || '').trim();
    if (!actorId) throw new ForbiddenException('Authenticated owner required');
    const role = String(dto.role || '').trim();
    const inventoryLocationId = String(dto.inventoryLocationId || '').trim();
    if (!HOUSEKEEPING_STORE_ROLES.includes(role as (typeof HOUSEKEEPING_STORE_ROLES)[number]) || !inventoryLocationId || inventoryLocationId.length > 120) {
      throw new BadRequestException('Choose an approved stock location and housekeeping role');
    }
    try {
      return await this.prisma.$transaction(async tx => {
        const locks = await tx.$queryRaw<Array<{ id: string }>>`SELECT "id" FROM "AccommodationProperty" WHERE "id"=${propertyId} AND "businessId"=${businessId} AND "posOutletId"=${outletId} AND "isActive"=true FOR UPDATE`;
        if (!locks.length) throw new ConflictException('Hotel/outlet association changed. Refresh before binding a store');
        const existing = await tx.accommodationHousekeepingInventoryStore.findFirst({ where: { businessId, propertyId, role } });
        if (existing) {
          if (existing.inventoryLocationId === inventoryLocationId) return existing;
          throw new ConflictException('This housekeeping role already has a linked store. No automatic remapping is permitted');
        }
        const location = await tx.inventoryLocation.findFirst({ where: { id: inventoryLocationId, businessId, outletId, scope: 'OUTLET', isActive: true, isTrashed: false, kind: { in: [...ALLOWED_KINDS] } }, select: { id: true } });
        if (!location) throw new BadRequestException('Choose an active store belonging exclusively to the current outlet');
        const used = await tx.accommodationHousekeepingInventoryStore.findFirst({ where: { inventoryLocationId }, select: { id: true } });
        if (used) throw new ConflictException('This inventory store is already assigned to a hotel');
        return tx.accommodationHousekeepingInventoryStore.create({ data: { businessId, propertyId, outletId, inventoryLocationId, role, createdByUserId: actorId } });
      });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') throw new ConflictException('Store or role was linked concurrently. Refresh and review.');
      throw error;
    }
  }
  /** Property-specific stock documents. Never materialize Restaurant or another property's documents. */
  async documents(actor: Actor, propertyId: string, outletId: string) {
    const { businessId } = await this.context(actor, propertyId, outletId);
    const rows = await this.prisma.inventoryStockDocument.findMany({
      where: { businessId, outletId, referenceType: HK_STOCK_REF, referenceId: propertyId },
      select: {
        id: true, documentNo: true, documentType: true, status: true, version: true,
        sourceLocationId: true, destinationLocationId: true, note: true, reason: true,
        createdAt: true, postedAt: true,
        lines: { select: { itemId: true, sourceQuantity: true, item: { select: { name: true, unit: true } } }, take: 1 },
      },
      orderBy: { createdAt: 'desc' }, take: 80,
    });
    const bindings = await this.prisma.accommodationHousekeepingInventoryStore.findMany({
      where: { businessId, propertyId, outletId },
      select: { role: true, inventoryLocationId: true },
    });
    const labels = new Map(bindings.map(b => [b.inventoryLocationId, b.role]));
    return rows.map(row => ({
      id: row.id, documentNo: row.documentNo, type: row.documentType,
      status: row.status, version: row.version,
      sourceRole: labels.get(row.sourceLocationId || '') || null,
      destinationRole: labels.get(row.destinationLocationId || '') || null,
      itemId: row.lines[0]?.itemId || null, itemName: row.lines[0]?.item.name || '',
      unit: row.lines[0]?.item.unit || '', quantity: row.lines[0]?.sourceQuantity.toString() || '0',
      reference: row.note || '', reason: row.reason || '', createdAt: row.createdAt, postedAt: row.postedAt,
    }));
  }

  /** Validate all hotel-owned stock document boundaries before create AND every lifecycle action. */
  private async boundLocations(businessId: string, propertyId: string, outletId: string) {
    const rows = await this.prisma.accommodationHousekeepingInventoryStore.findMany({
      where: { businessId, propertyId, outletId },
      include: { inventoryLocation: { select: { id: true, businessId: true, outletId: true, scope: true, isActive: true, isTrashed: true } } },
    });
    const map = new Map<string, string>();
    for (const row of rows) {
      const location = row.inventoryLocation;
      if (location.businessId === businessId && location.outletId === outletId && location.scope === 'OUTLET' && location.isActive && !location.isTrashed) map.set(row.role, row.inventoryLocationId);
    }
    // Fail closed if a bound location is also holding restaurant ingredient/packaging stock.
    // Owner binding alone must not authorize housekeeping to consume restaurant stock.
    const locationIds = [...map.values()];
    if (locationIds.length) {
      const [restaurantStock, restaurantPrimary, posReservation, recipeStoreItem, recipePrimary] = await Promise.all([
        this.prisma.inventoryStockBalance.findFirst({
          where: { businessId, locationId: { in: locationIds }, item: { classification: { in: ['INGREDIENT', 'PACKAGING'] } } },
          select: { locationId: true },
        }),
        this.prisma.inventoryItemOutletSetting.findFirst({
          where: { businessId, outletId, primaryLocationId: { in: locationIds }, item: { classification: { in: ['INGREDIENT', 'PACKAGING'] } } },
          select: { primaryLocationId: true },
        }),
        this.prisma.inventoryStockReservation.findFirst({
          where: { businessId, locationId: { in: locationIds } }, select: { id: true },
        }),
        this.prisma.inventoryItem.findFirst({
          where: { businessId, locationId: { in: locationIds }, recipeIngredients: { some: { isActive: true } } }, select: { id: true },
        }),
        this.prisma.inventoryItemOutletSetting.findFirst({
          where: { businessId, outletId, primaryLocationId: { in: locationIds }, item: { recipeIngredients: { some: { isActive: true } } } }, select: { id: true },
        }),
      ]);
      if (restaurantStock || restaurantPrimary || posReservation || recipeStoreItem || recipePrimary) throw new ConflictException('A hotel stock store is linked to restaurant recipe, ingredient, packaging, or POS reservation activity. Use dedicated hotel inventory locations before housekeeping stock movements.');
    }
    return map;
  }

  private validateRoute(type: string, sourceRole: string, destinationRole?: string | null) {
    if (type === 'TRANSFER') {
      const allowed = new Set([
        'SUPPLIES:FLOOR_STOCK', 'CLEAN_LINEN:FLOOR_STOCK', 'FLOOR_STOCK:USED_LINEN',
        'USED_LINEN:LAUNDRY', 'LAUNDRY:CLEAN_LINEN', 'FLOOR_STOCK:CLEAN_LINEN',
        'CLEAN_LINEN:LAUNDRY',
      ]);
      if (!destinationRole || !allowed.has(`${sourceRole}:${destinationRole}`)) throw new BadRequestException('Unsupported hotel supply or linen movement');
    } else {
      if (destinationRole) throw new BadRequestException('Destination store is only allowed for transfers');
      if (type !== 'WASTAGE' && !['SUPPLIES', 'FLOOR_STOCK'].includes(sourceRole)) throw new BadRequestException('Consumables can be issued only from guest supplies or floor stock');
    }
  }

  async createDraft(actor: Actor, propertyId: string, outletId: string, dto: CreateHousekeepingStockDraftDto) {
    const { businessId } = await this.context(actor, propertyId, outletId);
    const actorId = String(actor.userId || actor.id || '').trim();
    if (!actorId) throw new ForbiddenException('Authenticated staff identity required');
    const role = dto.sourceRole;
    const destinationRole = dto.type === 'TRANSFER' ? (dto.destinationRole || '') : '';
    this.validateRoute(dto.type, role, destinationRole);
    const bindings = await this.boundLocations(businessId, propertyId, outletId);
    const sourceLocationId = bindings.get(role);
    const destinationLocationId = destinationRole ? bindings.get(destinationRole) : null;
    if (!sourceLocationId || (destinationRole && !destinationLocationId)) throw new BadRequestException('Connect and activate the required hotel stock stores first');
    if (destinationLocationId === sourceLocationId) throw new BadRequestException('Source and destination stores must differ');
    const item = await this.prisma.inventoryItem.findFirst({
      where: { id: dto.itemId, businessId, isActive: true, isTrashed: false, classification: { in: ['CONSUMABLE', 'MERCHANDISE'] } },
      select: { id: true, name: true, stockUnitId: true },
    });
    if (!item) throw new BadRequestException('Choose an active hotel supply or reusable linen item');
    if (!item.stockUnitId) throw new BadRequestException(`${item.name}: configure a stock unit in Inventory before posting`);
    if (!Number.isFinite(dto.quantity) || dto.quantity <= 0 || dto.quantity > 1000000) throw new BadRequestException('Enter a positive, reasonable quantity');
    const quantity = new Prisma.Decimal(dto.quantity).toString();
    const unitId = (dto.unitId || '').trim();
    const taskId = (dto.taskId || '').trim();
    if (taskId && !unitId) throw new BadRequestException('Choose the task room first');
    if (dto.type === 'ISSUE' && !unitId) throw new BadRequestException('Choose the room receiving guest supplies');
    if (unitId) {
      const unit = await this.prisma.accommodationUnit.findFirst({ where: { id: unitId, businessId, propertyId, isActive: true }, select: { id: true } });
      if (!unit) throw new NotFoundException('Selected room does not belong to this hotel');
    }
    if (taskId) {
      const task = await this.prisma.accommodationHousekeepingTask.findFirst({ where: { id: taskId, businessId, propertyId, unitId, status: { not: 'CANCELLED' } }, select: { id: true } });
      if (!task) throw new NotFoundException('Housekeeping task is not linked to the selected room');
    }
    const reason = dto.reason.trim();
    const note = `HK1-P2;room=${unitId || '-'};task=${taskId || '-'};details=${reason}`;
    const key = `HK2:${createHash('sha256').update(`${businessId}|${propertyId}|${dto.requestKey.trim()}`).digest('hex')}`;
    const verify = (doc: { referenceType: string|null; referenceId: string|null; documentType: string; sourceLocationId: string|null; destinationLocationId: string|null; note: string|null; lines: Array<{itemId:string;sourceQuantity:Prisma.Decimal}> }) => {
      if (doc.referenceType !== HK_STOCK_REF || doc.referenceId !== propertyId || doc.documentType !== dto.type || doc.sourceLocationId !== sourceLocationId || doc.destinationLocationId !== (destinationLocationId || null) || doc.note !== note || doc.lines.length !== 1 || doc.lines[0].itemId !== item.id || !doc.lines[0].sourceQuantity.equals(quantity)) {
        throw new ConflictException('This request key belongs to a different stock draft; refresh and create a new request');
      }
    };
    const prior = await this.prisma.inventoryStockDocument.findFirst({ where: { businessId, idempotencyKey: key }, include: { lines: true } });
    if (prior) { verify(prior); return { id: prior.id, documentNo: prior.documentNo, status: prior.status, duplicate: true }; }
    // This call enforces Inventory's own per-outlet stock permission and creates a DRAFT only.
    // Posting, stock shortage, negative-stock policy and independent approval remain Inventory-owned.
    const created = await this.authority.createDocument(businessId, {
      documentType: dto.type, outletId, sourceLocationId,
      ...(destinationLocationId ? { destinationLocationId } : {}),
      referenceType: HK_STOCK_REF, referenceId: propertyId, note, reason,
      idempotencyKey: key,
      lines: [{ itemId: item.id, quantity: dto.quantity, sourceLocationId,
        ...(destinationLocationId ? { destinationLocationId } : {}) }],
    }, { userId: actorId, role: actor.role || undefined });
    const written = await this.prisma.inventoryStockDocument.findFirst({ where: { id: created.id, businessId }, include: { lines: true } });
    if (!written) throw new NotFoundException('Inventory document was not found after creation');
    verify(written);
    return { id: written.id, documentNo: written.documentNo, status: written.status, duplicate: false };
  }

  async documentAction(actor: Actor, propertyId: string, outletId: string, documentId: string, dto: HousekeepingStockActionDto) {
    const { businessId } = await this.context(actor, propertyId, outletId);
    const actorId = String(actor.userId || actor.id || '').trim();
    if (!actorId) throw new ForbiddenException('Authenticated staff identity required');
    const document = await this.prisma.inventoryStockDocument.findFirst({
      where: { id: documentId, businessId, outletId, referenceType: HK_STOCK_REF, referenceId: propertyId },
      include: { lines: { include: { item: { select: { classification: true, isActive: true, isTrashed: true } } } } },
    });
    if (!document) throw new NotFoundException('Hotel stock document not found');
    const bindings = await this.boundLocations(businessId, propertyId, outletId);
    const sourceRole = [...bindings.entries()].find(([_, id]) => id === document.sourceLocationId)?.[0];
    const destinationRole = [...bindings.entries()].find(([_, id]) => id === document.destinationLocationId)?.[0] || null;
    if (!sourceRole || (document.documentType === 'TRANSFER' && !destinationRole)) throw new ConflictException('Hotel stock stores changed; transaction blocked');
    this.validateRoute(document.documentType, sourceRole, destinationRole);
    if (document.lines.length !== 1 || document.lines.some(line => line.sourceLocationId !== document.sourceLocationId || line.destinationLocationId !== document.destinationLocationId || !line.item.isActive || line.item.isTrashed || !['CONSUMABLE', 'MERCHANDISE'].includes(String(line.item.classification)))) {
      throw new ConflictException('Document contents no longer meet hotel inventory isolation rules');
    }
    if (document.version !== dto.version) throw new ConflictException('Document was updated. Refresh before action');
    const invActor = { userId: actorId, role: actor.role || undefined };
    const action = { version: dto.version, reason: dto.reason?.trim() || undefined };
    if (dto.action === 'submit') return this.authority.submitDocument(businessId, documentId, action, invActor, { selectedOutletId: outletId });
    if (dto.action === 'approve') return this.authority.approveDocument(businessId, documentId, action, invActor, { selectedOutletId: outletId });
    if (dto.action === 'post') return this.authority.postDocument(businessId, documentId, action, invActor, outletId);
    if (!action.reason) throw new BadRequestException('Cancellation reason is required');
    return this.authority.cancelDocument(businessId, documentId, action, invActor, { selectedOutletId: outletId });
  }
}
