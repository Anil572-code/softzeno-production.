import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  InventoryFinanceHandoffStatus,
  InventoryNegativeStockPolicy,
  InventoryReservationStatus,
  InventoryStockReservation,
  InventoryStockCountStatus,
  InventoryStockDocumentStatus,
  InventoryStockDocumentType,
  InventoryStockMovementKind,
  OrderItemStatus,
  OrderStatus,
  PlatformModuleKey,
  Prisma,
} from '@prisma/client';
import { PrismaService } from '../../../database/prisma/prisma.service';
import { recordSalesReturnDisposition, readSalesReturnDisposition, assertFiscalConsumptionReversalAllowed, restoreInspectedSalesReturn } from './sales-return-disposition';
import { AccountingEventGateway } from '../../finance/services/accounting-event-gateway.service';
import { FinancePostingService } from '../../finance/services/finance-posting.service';
import { captureSealedFulfillment, declareSealedMerchandise } from './sealed-merchandise-provenance';
import { FinanceOperationalBridgeService } from '../../finance/services/finance-operational-bridge.service';
import { SubscriptionPolicyService } from '../../subscriptions/subscription-policy.service';
import { StaffPermissionService } from '../../staff/services/staff-permission.service';
import {
  inventoryQuantity,
  inventoryTotalCost,
  inventoryUnitCost,
  requirePositiveInventoryUnitCost,
  weightedAverageInventoryUnitCost,
} from '../../../common/utils/inventory-costing.util';
import {
  AssignInventoryPackProfileDto,
  ConvertInventoryQuantityDto,
  CreateInventoryPackProfileDto,
  CreateInventoryStockDocumentDto,
  UpdateInventoryStockDocumentDto,
  CreateInventoryStoreDto,
  CreateInventoryUnitConversionDto,
  UpdateInventoryPackProfileDto,
  UpdateInventoryUnitConversionDto,
  CreateStockCountDto,
  InventoryDocumentActionDto,
  StockCountActionDto,
  UpdateInventoryStoreDto,
  UpdateInventoryWorkflowPolicyDto,
  UpdateStockCountLineDto,
} from '../dto/inventory.dto';

// INV_E2C_UAT1_R2_STOCK_DOCUMENT_WORKSPACE_TIME_AUTHORITY
// SOFTZENO_LANE_C_OUTLET_SETUP_DELTA_IDEMPOTENCY_CLOSURE_V1
// SOFTZENO_LANE_C_MULTI_OUTLET_GOVERNANCE_VISIBILITY_CLOSURE_V1

const EPSILON = new Prisma.Decimal('0.000001');
// Authorization evidence is recorded on the original reservation, not a separate stock flow.
const POS_NEGATIVE_RESERVATION_PREFIX = 'AUTHORIZED_POS_NEGATIVE_STOCK:';

type InventoryActor = {
  userId?: string | null;
  email?: string | null;
  role?: string | null;
};

type InventoryDb = Prisma.TransactionClient;

type InventoryTrustedIntegration = 'PROCUREMENT_GRN';

type InventoryWorkflowPolicy = {
  independentDocumentApproval: boolean;
  independentStockCountApproval: boolean;
};

type BatchAllocation = {
  batchId: string;
  quantity: Prisma.Decimal;
  unitCost: Prisma.Decimal;
  totalCost: Prisma.Decimal;
  batchNo: string | null;
  expiryDate: Date | null;
  supplierId?: string | null;
};

type CanonicalReservationInput = {
  id: string;
  menuItemId: string;
  quantity: number;
};

function clean(value: unknown, max = 200) {
  return String(value ?? '').trim().slice(0, max);
}


function normalizeInventoryIdentity(value: unknown) {
  return clean(value, 240)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
    .replace(/\s+/g, ' ');
}

function inventoryIdentityTokens(value: unknown) {
  return new Set(
    normalizeInventoryIdentity(value)
      .split(' ')
      .map((token) => token.trim())
      .filter(Boolean),
  );
}

function inventoryCandidateScore(
  source: {
    name: string;
    categoryId?: string | null;
    itemTypeId?: string | null;
    stockUnitId?: string | null;
    section?: string | null;
  },
  destination: {
    name: string;
    categoryId?: string | null;
    itemTypeId?: string | null;
    stockUnitId?: string | null;
    section?: string | null;
  },
) {
  const sourceName = normalizeInventoryIdentity(source.name);
  const destinationName = normalizeInventoryIdentity(destination.name);

  if (sourceName && sourceName === destinationName) {
    return 100;
  }

  const sourceTokens = inventoryIdentityTokens(source.name);
  const destinationTokens = inventoryIdentityTokens(destination.name);
  const intersection = [...sourceTokens].filter((token) =>
    destinationTokens.has(token),
  ).length;
  const union = new Set([...sourceTokens, ...destinationTokens]).size || 1;
  let score = Math.round((intersection / union) * 45);

  if (
    source.stockUnitId &&
    destination.stockUnitId &&
    source.stockUnitId === destination.stockUnitId
  ) {
    score += 20;
  }
  if (
    source.categoryId &&
    destination.categoryId &&
    source.categoryId === destination.categoryId
  ) {
    score += 15;
  }
  if (
    source.itemTypeId &&
    destination.itemTypeId &&
    source.itemTypeId === destination.itemTypeId
  ) {
    score += 10;
  }
  if (
    source.section &&
    destination.section &&
    source.section === destination.section
  ) {
    score += 10;
  }

  return Math.min(99, Math.max(0, score));
}

function actorName(actor: InventoryActor) {
  return clean(actor.email || actor.userId || 'System', 160) || 'System';
}

function actorId(actor: InventoryActor) {
  return clean(actor.userId, 120) || null;
}

function qty(value: unknown) {
  return inventoryQuantity(value);
}

function money(value: unknown) {
  return inventoryUnitCost(value);
}

function total(quantity: unknown, unitCost: unknown) {
  return inventoryTotalCost(quantity, unitCost);
}

function sameDecimal(first: unknown, second: unknown) {
  return qty(first).minus(qty(second)).abs().lte(EPSILON);
}

function inventoryDayStart(reference = new Date()) {
  return new Date(
    reference.getFullYear(),
    reference.getMonth(),
    reference.getDate(),
  );
}

function batchIsExpired(expiryDate?: Date | null, reference = new Date()) {
  if (!expiryDate) return false;
  return expiryDate.getTime() < inventoryDayStart(reference).getTime();
}


async function activeQuarantineQuantity(
  tx: InventoryDb,
  businessId: string,
  batchId: string,
) {
  const result = await tx.inventoryQuarantineHold.aggregate({
    where: { businessId, batchId, status: 'ACTIVE' },
    _sum: { quantity: true },
  });
  return qty(result._sum.quantity || 0);
}

async function requireOrdinaryTransferSameOutlet(
  tx: InventoryDb,
  businessId: string,
  sourceLocationId: string,
  destinationLocationId: string,
) {
  const rows = await tx.inventoryLocation.findMany({
    where: {
      businessId,
      id: { in: [sourceLocationId, destinationLocationId] },
    },
    select: { id: true, outletId: true, name: true },
  });
  if (rows.length !== 2) {
    throw new NotFoundException('Transfer source or destination store was not found.');
  }
  const source = rows.find((row) => row.id === sourceLocationId)!;
  const destination = rows.find((row) => row.id === destinationLocationId)!;
  if (
    source.outletId &&
    destination.outletId &&
    source.outletId !== destination.outletId
  ) {
    throw new ForbiddenException({
      code: 'INVENTORY_CROSS_OUTLET_GENERIC_TRANSFER_BLOCKED',
      message:
        'Ordinary Inventory TRANSFER cannot cross outlets. Use Inventory Outlet Transfers so dispatch, in-transit stock and destination receipt remain auditable.',
      sourceLocationId,
      destinationLocationId,
      sourceOutletId: source.outletId,
      destinationOutletId: destination.outletId,
    });
  }
}

async function usableBatchQuantity(
  tx: InventoryDb,
  input: {
    businessId: string;
    itemId: string;
    locationId: string;
    requireKnownExpiry?: boolean;
  },
) {
  const batches = await tx.inventoryStockBatch.findMany({
    where: {
      businessId: input.businessId,
      itemId: input.itemId,
      locationId: input.locationId,
      quantityRemaining: { gt: 0 },
    },
    select: {
      id: true,
      quantityRemaining: true,
      expiryDate: true,
    },
  });

  let usable = new Prisma.Decimal(0);
  for (const batch of batches) {
    if (batchIsExpired(batch.expiryDate)) continue;
    if (input.requireKnownExpiry && !batch.expiryDate) continue;
    const quarantined = await activeQuarantineQuantity(
      tx,
      input.businessId,
      batch.id,
    );
    usable = usable.plus(
      Prisma.Decimal.max(
        qty(batch.quantityRemaining).minus(quarantined),
        new Prisma.Decimal(0),
      ),
    );
  }
  return qty(usable);
}

function documentPrefix(type: InventoryStockDocumentType) {
  const map: Record<InventoryStockDocumentType, string> = {
    OPENING_STOCK: 'OPEN',
    RECEIPT: 'REC',
    ISSUE: 'ISS',
    CONSUMPTION: 'CON',
    TRANSFER: 'TRF',
    RETURN_TO_SUPPLIER: 'RTS',
    WASTAGE: 'WST',
    ADJUSTMENT: 'ADJ',
    STOCK_COUNT_VARIANCE: 'SCV',
    REVERSAL: 'REV',
  };
  return map[type] || 'INV';
}

async function nextDocumentNumber(
  tx: InventoryDb,
  businessId: string,
  type: InventoryStockDocumentType,
) {
  const prefix = documentPrefix(type);
  const sequence = await tx.inventoryDocumentSequence.upsert({
    where: {
      businessId_documentType: {
        businessId,
        documentType: type,
      },
    },
    create: {
      businessId,
      documentType: type,
      prefix,
      currentValue: 1,
    },
    update: {
      prefix,
      currentValue: { increment: 1 },
    },
    select: {
      prefix: true,
      currentValue: true,
    },
  });
  return `${sequence.prefix}-${String(sequence.currentValue).padStart(6, '0')}`;
}

async function audit(
  tx: InventoryDb,
  input: {
    businessId: string;
    outletId?: string | null;
    locationId?: string | null;
    entityType: string;
    entityId: string;
    action: string;
    reason?: string | null;
    actor?: InventoryActor;
    before?: Prisma.InputJsonValue;
    after?: Prisma.InputJsonValue;
    metadata?: Prisma.InputJsonValue;
  },
) {
  await tx.inventoryAuditEvent.create({
    data: {
      businessId: input.businessId,
      outletId: input.outletId || null,
      locationId: input.locationId || null,
      entityType: input.entityType,
      entityId: input.entityId,
      action: input.action,
      reason: clean(input.reason, 500) || null,
      actorUserId: actorId(input.actor || {}),
      actorName: actorName(input.actor || {}),
      before: input.before,
      after: input.after,
      metadata: input.metadata,
    },
  });
}

async function resolveUnitByValue(
  tx: InventoryDb,
  businessId: string,
  value: string,
) {
  const normalized = clean(value, 80).toLowerCase();
  if (!normalized) return null;
  return tx.inventoryUnit.findFirst({
    where: {
      businessId,
      value: normalized,
      isActive: true,
    },
  });
}



type InventoryPhysicalUnitFamily = 'MASS' | 'VOLUME' | 'LENGTH';

type InventoryPhysicalUnitMeta = {
  family: InventoryPhysicalUnitFamily;
  toBase: Prisma.Decimal;
};

const INVENTORY_CANONICAL_PHYSICAL_UNITS: Record<
  string,
  { family: InventoryPhysicalUnitFamily; toBase: string }
> = {
  kg: { family: 'MASS', toBase: '1000' },
  kilogram: { family: 'MASS', toBase: '1000' },
  kilograms: { family: 'MASS', toBase: '1000' },
  g: { family: 'MASS', toBase: '1' },
  gram: { family: 'MASS', toBase: '1' },
  grams: { family: 'MASS', toBase: '1' },
  mg: { family: 'MASS', toBase: '0.001' },
  milligram: { family: 'MASS', toBase: '0.001' },
  milligrams: { family: 'MASS', toBase: '0.001' },
  liter: { family: 'VOLUME', toBase: '1000' },
  liters: { family: 'VOLUME', toBase: '1000' },
  litre: { family: 'VOLUME', toBase: '1000' },
  litres: { family: 'VOLUME', toBase: '1000' },
  l: { family: 'VOLUME', toBase: '1000' },
  ml: { family: 'VOLUME', toBase: '1' },
  milliliter: { family: 'VOLUME', toBase: '1' },
  milliliters: { family: 'VOLUME', toBase: '1' },
  millilitre: { family: 'VOLUME', toBase: '1' },
  millilitres: { family: 'VOLUME', toBase: '1' },
  m: { family: 'LENGTH', toBase: '1000' },
  meter: { family: 'LENGTH', toBase: '1000' },
  meters: { family: 'LENGTH', toBase: '1000' },
  metre: { family: 'LENGTH', toBase: '1000' },
  metres: { family: 'LENGTH', toBase: '1000' },
  cm: { family: 'LENGTH', toBase: '10' },
  centimeter: { family: 'LENGTH', toBase: '10' },
  centimeters: { family: 'LENGTH', toBase: '10' },
  centimetre: { family: 'LENGTH', toBase: '10' },
  centimetres: { family: 'LENGTH', toBase: '10' },
  mm: { family: 'LENGTH', toBase: '1' },
  millimeter: { family: 'LENGTH', toBase: '1' },
  millimeters: { family: 'LENGTH', toBase: '1' },
  millimetre: { family: 'LENGTH', toBase: '1' },
  millimetres: { family: 'LENGTH', toBase: '1' },
};

function inventoryPhysicalUnitMeta(unit: {
  value?: string | null;
  dimension?: string | null;
}): InventoryPhysicalUnitMeta | null {
  const value = clean(unit.value, 80).toLowerCase();
  const canonical = INVENTORY_CANONICAL_PHYSICAL_UNITS[value];
  if (canonical) {
    return {
      family: canonical.family,
      toBase: new Prisma.Decimal(canonical.toBase),
    };
  }
  return null;
}

function inventoryPhysicalUnitFamily(unit: {
  value?: string | null;
  dimension?: string | null;
}): InventoryPhysicalUnitFamily | null {
  const canonical = inventoryPhysicalUnitMeta(unit);
  if (canonical) return canonical.family;
  const dimension = clean(unit.dimension, 40).toUpperCase();
  if (dimension === 'MASS' || dimension === 'VOLUME' || dimension === 'LENGTH') {
    return dimension;
  }
  return null;
}

function inventoryUnitIdentityKey(unit: {
  value?: string | null;
}) {
  return clean(unit.value, 80).toLowerCase();
}

async function globalConversionFactor(
  tx: InventoryDb,
  businessId: string,
  fromUnitId: string,
  toUnitId: string,
) {
  const direct = await tx.inventoryUnitConversion.findFirst({
    where: {
      businessId,
      fromUnitId,
      toUnitId,
      isActive: true,
    },
    select: { factor: true },
  });
  if (direct) return qty(direct.factor);

  const inverse = await tx.inventoryUnitConversion.findFirst({
    where: {
      businessId,
      fromUnitId: toUnitId,
      toUnitId: fromUnitId,
      isActive: true,
    },
    select: { factor: true },
  });
  if (inverse && qty(inverse.factor).gt(0)) {
    return new Prisma.Decimal(1).div(qty(inverse.factor));
  }

  return null;
}
async function conversionFactor(
  tx: InventoryDb,
  businessId: string,
  itemId: string | null,
  fromUnitId: string,
  toUnitId: string,
) {
  if (fromUnitId === toUnitId) return new Prisma.Decimal(1);

  const [fromUnit, toUnit] = await Promise.all([
    tx.inventoryUnit.findFirst({
      where: { id: fromUnitId, businessId, isActive: true, isTrashed: false },
      select: { value: true, dimension: true },
    }),
    tx.inventoryUnit.findFirst({
      where: { id: toUnitId, businessId, isActive: true, isTrashed: false },
      select: { value: true, dimension: true },
    }),
  ]);

  if (!fromUnit || !toUnit) return null;

  const canonicalFrom = inventoryPhysicalUnitMeta(fromUnit);
  const canonicalTo = inventoryPhysicalUnitMeta(toUnit);

  if (canonicalFrom && canonicalTo) {
    if (canonicalFrom.family !== canonicalTo.family) return null;
    return canonicalFrom.toBase.div(canonicalTo.toBase);
  }

  const fromPhysicalFamily = inventoryPhysicalUnitFamily(fromUnit);
  const toPhysicalFamily = inventoryPhysicalUnitFamily(toUnit);

  if (fromPhysicalFamily && toPhysicalFamily) {
    if (fromPhysicalFamily !== toPhysicalFamily) return null;
    return globalConversionFactor(tx, businessId, fromUnitId, toUnitId);
  }

  if (itemId) {
    const directItem = await tx.inventoryItemUnitConversion.findFirst({
      where: {
        businessId,
        itemId,
        fromUnitId,
        toUnitId,
        isActive: true,
      },
      select: { factor: true },
    });
    if (directItem) return qty(directItem.factor);

    const inverseItem = await tx.inventoryItemUnitConversion.findFirst({
      where: {
        businessId,
        itemId,
        fromUnitId: toUnitId,
        toUnitId: fromUnitId,
        isActive: true,
      },
      select: { factor: true },
    });
    if (inverseItem && qty(inverseItem.factor).gt(0)) {
      return new Prisma.Decimal(1).div(qty(inverseItem.factor));
    }
  }

  return globalConversionFactor(tx, businessId, fromUnitId, toUnitId);
}

async function convertQuantity(
  tx: InventoryDb,
  input: {
    businessId: string;
    itemId?: string | null;
    quantity: unknown;
    fromUnitId: string;
    toUnitId: string;
  },
) {
  const quantity = qty(input.quantity);
  const factor = await conversionFactor(
    tx,
    input.businessId,
    input.itemId || null,
    input.fromUnitId,
    input.toUnitId,
  );
  if (!factor || factor.lte(0)) {
    throw new BadRequestException({
      code: 'INVENTORY_UOM_CONVERSION_MISSING',
      message: 'No active unit conversion exists for this inventory quantity.',
      fromUnitId: input.fromUnitId,
      toUnitId: input.toUnitId,
      itemId: input.itemId || null,
    });
  }
  return qty(quantity.mul(factor));
}

async function requireCanonicalItem(
  tx: InventoryDb,
  businessId: string,
  itemId: string,
) {
  const item = await tx.inventoryItem.findFirst({
    where: {
      id: itemId,
      businessId,
      isTrashed: false,
    },
    include: {
      stockUnit: true,
      purchaseUnit: true,
      consumptionUnit: true,
      location: true,
    },
  });
  if (!item) throw new NotFoundException('Inventory item not found');
  if (!item.isActive) {
    throw new BadRequestException('Inventory item is inactive');
  }
  if (!item.stockUnitId) {
    throw new BadRequestException({
      code: 'INVENTORY_ITEM_STOCK_UNIT_REQUIRED',
      message: `Inventory item "${item.name}" does not have a canonical stock unit.`,
    });
  }
  return item;
}

async function requireLocation(
  tx: InventoryDb,
  businessId: string,
  locationId: string,
) {
  const location = await tx.inventoryLocation.findFirst({
    where: {
      id: locationId,
      businessId,
      isActive: true,
    },
  });
  if (!location) {
    throw new NotFoundException('Inventory store/location not found');
  }
  return location;
}

async function requireBalance(
  tx: InventoryDb,
  businessId: string,
  itemId: string,
  locationId: string,
) {
  const existing = await tx.inventoryStockBalance.findUnique({
    where: {
      businessId_itemId_locationId: {
        businessId,
        itemId,
        locationId,
      },
    },
  });
  if (existing) return existing;

  const item = await tx.inventoryItem.findFirst({
    where: { id: itemId, businessId },
    select: { costPrice: true },
  });
  if (!item) throw new NotFoundException('Inventory item not found');

  return tx.inventoryStockBalance.create({
    data: {
      businessId,
      itemId,
      locationId,
      quantityOnHand: 0,
      quantityReserved: 0,
      averageUnitCost: money(item.costPrice),
      version: 1,
    },
  });
}

async function setBalanceOptimistic(
  tx: InventoryDb,
  input: {
    businessId: string;
    itemId: string;
    locationId: string;
    expectedVersion: number;
    expectedOnHand: Prisma.Decimal;
    expectedReserved: Prisma.Decimal;
    nextOnHand?: Prisma.Decimal;
    nextReserved?: Prisma.Decimal;
    nextAverageUnitCost?: Prisma.Decimal;
    lastMovementAt?: Date | null;
    context: string;
  },
) {
  const result = await tx.inventoryStockBalance.updateMany({
    where: {
      businessId: input.businessId,
      itemId: input.itemId,
      locationId: input.locationId,
      version: input.expectedVersion,
      quantityOnHand: input.expectedOnHand,
      quantityReserved: input.expectedReserved,
    },
    data: {
      ...(input.nextOnHand !== undefined
        ? { quantityOnHand: input.nextOnHand }
        : {}),
      ...(input.nextReserved !== undefined
        ? { quantityReserved: input.nextReserved }
        : {}),
      ...(input.nextAverageUnitCost !== undefined
        ? { averageUnitCost: input.nextAverageUnitCost }
        : {}),
      ...(input.lastMovementAt !== undefined
        ? { lastMovementAt: input.lastMovementAt }
        : {}),
      version: { increment: 1 },
    },
  });
  if (result.count !== 1) {
    throw new ConflictException(
      `Inventory changed during ${input.context}. Refresh and retry.`,
    );
  }
}

async function refreshLegacyItemProjection(
  tx: InventoryDb,
  businessId: string,
  itemId: string,
) {
  const balances = await tx.inventoryStockBalance.findMany({
    where: { businessId, itemId },
    select: {
      quantityOnHand: true,
      averageUnitCost: true,
    },
  });
  let quantity = new Prisma.Decimal(0);
  let value = new Prisma.Decimal(0);
  for (const balance of balances) {
    const onHand = qty(balance.quantityOnHand);
    quantity = quantity.plus(onHand);
    if (onHand.gt(0)) {
      value = value.plus(total(onHand, balance.averageUnitCost));
    }
  }
  const average =
    quantity.gt(0) && value.gt(0)
      ? money(value.div(quantity))
      : new Prisma.Decimal(0);
  await tx.inventoryItem.update({
    where: { id: itemId },
    data: {
      currentStock: qty(quantity),
      costPrice: average,
    },
  });
  return {
    currentStock: qty(quantity),
    costPrice: average,
  };
}

async function requireNoNegative(
  tx: InventoryDb,
  input: {
    businessId: string;
    itemId: string;
    locationId: string;
    quantity: Prisma.Decimal;
    context: string;
  },
) {
  const [item, location, balance] = await Promise.all([
    tx.inventoryItem.findFirst({
      where: { id: input.itemId, businessId: input.businessId },
      select: {
        name: true,
        negativeStockPolicyOverride: true,
        stockUnit: {
          select: {
            name: true,
            value: true,
          },
        },
      },
    }),
    tx.inventoryLocation.findFirst({
      where: { id: input.locationId, businessId: input.businessId },
      select: {
        name: true,
        negativeStockPolicy: true,
      },
    }),
    requireBalance(tx, input.businessId, input.itemId, input.locationId),
  ]);
  if (!item || !location) {
    throw new NotFoundException('Inventory item/location not found');
  }
  const available = qty(balance.quantityOnHand).minus(
    qty(balance.quantityReserved),
  );
  if (input.quantity.lte(available.plus(EPSILON))) return balance;

  const policy =
    item.negativeStockPolicyOverride ||
    location.negativeStockPolicy ||
    InventoryNegativeStockPolicy.BLOCK;

  if (policy === InventoryNegativeStockPolicy.ALLOW_WITH_PERMISSION) {
    throw new ForbiddenException({
      code: 'INVENTORY_NEGATIVE_STOCK_OVERRIDE_REQUIRED',
      message:
        'This store allows controlled negative stock only through an explicit override authority. No override was supplied.',
      itemId: input.itemId,
      locationId: input.locationId,
    });
  }

  const businessBalances = await tx.inventoryStockBalance.findMany({
    where: {
      businessId: input.businessId,
      itemId: input.itemId,
    },
    select: {
      locationId: true,
      quantityOnHand: true,
      quantityReserved: true,
    },
  });
  const businessAvailable = qty(
    businessBalances.reduce(
      (sum, row) =>
        sum.plus(qty(row.quantityOnHand).minus(qty(row.quantityReserved))),
      new Prisma.Decimal(0),
    ),
  );
  const otherStoresDelta = businessAvailable.minus(available);
  const otherStoresAvailable = qty(
    otherStoresDelta.gt(0) ? otherStoresDelta : new Prisma.Decimal(0),
  );
  const unit = clean(item.stockUnit?.value || item.stockUnit?.name, 80) || 'unit';
  const unitSuffix = ` ${unit}`;

  throw new BadRequestException({
    code: 'INVENTORY_NEGATIVE_STOCK_BLOCKED',
    message:
      `Not enough available stock for ${item.name} in ${location.name}. ` +
      `Required ${input.quantity.toString()}${unitSuffix}, available ${available.toString()}${unitSuffix} in this store; ` +
      `${qty(balance.quantityReserved).toString()}${unitSuffix} reserved here; ` +
      `${otherStoresAvailable.toString()}${unitSuffix} available in other stores.`,
    itemId: input.itemId,
    itemName: item.name,
    locationId: input.locationId,
    locationName: location.name,
    unit,
    required: input.quantity.toString(),
    onHand: qty(balance.quantityOnHand).toString(),
    reserved: qty(balance.quantityReserved).toString(),
    available: available.toString(),
    businessAvailable: businessAvailable.toString(),
    otherStoresAvailable: otherStoresAvailable.toString(),
  });
}

async function remainingBatchAverageUnitCost(
  tx: InventoryDb,
  businessId: string,
  itemId: string,
  locationId: string,
) {
  const batches = await tx.inventoryStockBatch.findMany({
    where: {
      businessId,
      itemId,
      locationId,
      quantityRemaining: { gt: 0 },
    },
    select: { quantityRemaining: true, unitCost: true },
  });
  let quantity = new Prisma.Decimal(0);
  let value = new Prisma.Decimal(0);
  for (const batch of batches) {
    const batchQuantity = qty(batch.quantityRemaining);
    if (batchQuantity.lte(0)) continue;
    const batchCost = requirePositiveInventoryUnitCost(
      batch.unitCost,
      `Remaining batch valuation for item ${itemId}`,
    );
    quantity = quantity.plus(batchQuantity);
    value = value.plus(total(batchQuantity, batchCost));
  }
  if (quantity.lte(EPSILON)) return new Prisma.Decimal(0);
  return money(value.div(quantity));
}

async function deductBatches(
  tx: InventoryDb,
  input: {
    businessId: string;
    itemId: string;
    locationId: string;
    quantity: Prisma.Decimal;
    context: string;
    batchId?: string | null;
    allowExpired?: boolean;
    allowQuarantined?: boolean;
    requireKnownExpiry?: boolean;
  },
): Promise<BatchAllocation[]> {
  const batches = await tx.inventoryStockBatch.findMany({
    where: {
      businessId: input.businessId,
      itemId: input.itemId,
      locationId: input.locationId,
      ...(input.batchId ? { id: input.batchId } : {}),
      quantityRemaining: { gt: 0 },
    },
    orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
  });

  batches.sort((a, b) => {
    const first = a.expiryDate?.getTime() ?? Number.MAX_SAFE_INTEGER;
    const second = b.expiryDate?.getTime() ?? Number.MAX_SAFE_INTEGER;
    if (first !== second) return first - second;
    const created = a.createdAt.getTime() - b.createdAt.getTime();
    if (created !== 0) return created;
    return a.id.localeCompare(b.id);
  });

  const eligibleBatches = batches.filter((batch) => {
    if (input.allowExpired) return true;
    if (batchIsExpired(batch.expiryDate)) return false;
    if (input.requireKnownExpiry && !batch.expiryDate) return false;
    return true;
  });

  if (input.batchId) {
    const requested = batches.find((batch) => batch.id === input.batchId);
    if (!requested) {
      throw new BadRequestException({
        code: 'INVENTORY_BATCH_NOT_AVAILABLE',
        message: `The selected batch is not available for ${input.context}.`,
        batchId: input.batchId,
      });
    }
    if (!eligibleBatches.some((batch) => batch.id === requested.id)) {
      throw new BadRequestException({
        code: batchIsExpired(requested.expiryDate)
          ? 'INVENTORY_EXPIRED_BATCH_BLOCKED'
          : 'INVENTORY_BATCH_EXPIRY_UNKNOWN_BLOCKED',
        message: batchIsExpired(requested.expiryDate)
          ? `Expired batch ${requested.batchNo || requested.id} cannot be used for ${input.context}. Use governed Waste/Loss or Supplier Return instead.`
          : `Batch ${requested.batchNo || requested.id} is missing required expiry information and cannot be used for ${input.context}.`,
        batchId: requested.id,
        batchNo: requested.batchNo,
        expiryDate: requested.expiryDate,
      });
    }
  }

  let remaining = qty(input.quantity);
  const allocations: BatchAllocation[] = [];

  for (const batch of eligibleBatches) {
    if (remaining.lte(EPSILON)) break;
    const quarantined = input.allowQuarantined
      ? new Prisma.Decimal(0)
      : await activeQuarantineQuantity(tx, input.businessId, batch.id);
    const available = Prisma.Decimal.max(
      qty(batch.quantityRemaining).minus(quarantined),
      new Prisma.Decimal(0),
    );
    if (available.lte(0)) continue;
    const unitCost = requirePositiveInventoryUnitCost(
      batch.unitCost,
      `${input.context} batch ${batch.batchNo || batch.id}`,
    );
    const take = available.lt(remaining) ? available : remaining;
    const next = qty(available.minus(take));
    const changed = await tx.inventoryStockBatch.updateMany({
      where: {
        id: batch.id,
        businessId: input.businessId,
        itemId: input.itemId,
        locationId: input.locationId,
        quantityRemaining: batch.quantityRemaining,
      },
      data: {
        quantityRemaining: next,
      },
    });
    if (changed.count !== 1) {
      throw new ConflictException(
        `Inventory batch changed during ${input.context}. Refresh and retry.`,
      );
    }
    allocations.push({
      batchId: batch.id,
      quantity: qty(take),
      unitCost,
      totalCost: total(take, unitCost),
      batchNo: batch.batchNo,
      expiryDate: batch.expiryDate,
      supplierId: batch.supplierId,
    });
    remaining = qty(remaining.minus(take));
  }

  if (remaining.gt(EPSILON)) {
    const expiredQuantity = batches
      .filter((batch) => batchIsExpired(batch.expiryDate))
      .reduce(
        (sum, batch) => sum.plus(qty(batch.quantityRemaining)),
        new Prisma.Decimal(0),
      );
    const missingExpiryQuantity = batches
      .filter(
        (batch) =>
          input.requireKnownExpiry &&
          !batch.expiryDate &&
          qty(batch.quantityRemaining).gt(0),
      )
      .reduce(
        (sum, batch) => sum.plus(qty(batch.quantityRemaining)),
        new Prisma.Decimal(0),
      );
    const usableQuantity = eligibleBatches.reduce(
      (sum, batch) => sum.plus(qty(batch.quantityRemaining)),
      new Prisma.Decimal(0),
    );

    throw new BadRequestException({
      code: 'INVENTORY_USABLE_BATCH_STOCK_INSUFFICIENT',
      message:
        `Not enough usable FEFO batch stock is available for ${input.context}. ` +
        `Expired or expiry-unknown stock cannot silently satisfy an operational issue.`,
      required: qty(input.quantity).toString(),
      usableBatchQuantity: usableQuantity.toString(),
      expiredBatchQuantity: expiredQuantity.toString(),
      missingExpiryQuantity: missingExpiryQuantity.toString(),
    });
  }

  return allocations;
}

function allocationCost(allocations: BatchAllocation[]) {
  const quantity = allocations.reduce(
    (sum, allocation) => sum.plus(allocation.quantity),
    new Prisma.Decimal(0),
  );
  const value = allocations.reduce(
    (sum, allocation) => sum.plus(allocation.totalCost),
    new Prisma.Decimal(0),
  );
  return {
    quantity: qty(quantity),
    unitCost:
      quantity.gt(0) && value.gt(0)
        ? money(value.div(quantity))
        : new Prisma.Decimal(0),
    totalCost: total(1, value),
  };
}

async function createBatchAllocations(
  tx: InventoryDb,
  movementId: string,
  allocations: BatchAllocation[],
) {
  for (const allocation of allocations) {
    await tx.inventoryMovementBatchAllocation.create({
      data: {
        movementId,
        batchId: allocation.batchId,
        quantity: allocation.quantity,
        unitCost: allocation.unitCost,
        totalCost: allocation.totalCost,
      },
    });
  }
}

async function createInboundBatch(
  tx: InventoryDb,
  input: {
    businessId: string;
    itemId: string;
    locationId: string;
    supplierId?: string | null;
    batchNo?: string | null;
    expiryDate?: Date | null;
    quantity: Prisma.Decimal;
    unitCost: Prisma.Decimal;
    note?: string | null;
  },
) {
  const totalCost = total(input.quantity, input.unitCost);
  return tx.inventoryStockBatch.create({
    data: {
      businessId: input.businessId,
      itemId: input.itemId,
      locationId: input.locationId,
      supplierId: input.supplierId || null,
      batchNo: clean(input.batchNo, 120) || null,
      expiryDate: input.expiryDate || null,
      quantityIn: input.quantity,
      quantityRemaining: input.quantity,
      unitCost: input.unitCost,
      totalCost,
      note: clean(input.note, 500) || null,
    },
  });
}

async function createMovement(
  tx: InventoryDb,
  input: {
    businessId: string;
    itemId: string;
    locationId: string;
    documentLineId?: string | null;
    batchId?: string | null;
    sourceUnitId?: string | null;
    stockUnitId?: string | null;
    actionType: string;
    movementKind: InventoryStockMovementKind;
    quantity: Prisma.Decimal;
    sourceQuantity?: Prisma.Decimal | null;
    unitCost: Prisma.Decimal;
    totalCost: Prisma.Decimal;
    stockBefore: Prisma.Decimal;
    stockAfter: Prisma.Decimal;
    reasonId?: string | null;
    note?: string | null;
    referenceType?: string | null;
    referenceId?: string | null;
    performedByUserId?: string | null;
    reversalOfMovementId?: string | null;
    allocations?: BatchAllocation[];
  },
) {
  const movement = await tx.inventoryStockMovement.create({
    data: {
      businessId: input.businessId,
      itemId: input.itemId,
      locationId: input.locationId,
      documentLineId: input.documentLineId || null,
      batchId: input.batchId || null,
      sourceUnitId: input.sourceUnitId || null,
      stockUnitId: input.stockUnitId || null,
      actionType: input.actionType,
      movementKind: input.movementKind,
      quantity: input.quantity,
      sourceQuantity: input.sourceQuantity || null,
      unitCost: input.unitCost,
      totalCost: input.totalCost,
      stockBefore: input.stockBefore,
      stockAfter: input.stockAfter,
      reasonId: input.reasonId || null,
      note: clean(input.note, 1000) || null,
      referenceType: clean(input.referenceType, 120) || null,
      referenceId: clean(input.referenceId, 160) || null,
      performedByUserId: input.performedByUserId || null,
      reversalOfMovementId: input.reversalOfMovementId || null,
    },
  });
  if (input.allocations?.length) {
    await createBatchAllocations(tx, movement.id, input.allocations);
  }
  return movement;
}

function outboundKind(type: InventoryStockDocumentType) {
  if (type === InventoryStockDocumentType.ISSUE) {
    return InventoryStockMovementKind.ISSUE;
  }
  if (type === InventoryStockDocumentType.CONSUMPTION) {
    return InventoryStockMovementKind.CONSUMPTION;
  }
  if (type === InventoryStockDocumentType.RETURN_TO_SUPPLIER) {
    return InventoryStockMovementKind.RETURN_TO_SUPPLIER;
  }
  if (type === InventoryStockDocumentType.WASTAGE) {
    return InventoryStockMovementKind.WASTAGE;
  }
  if (type === InventoryStockDocumentType.ADJUSTMENT) {
    return InventoryStockMovementKind.ADJUSTMENT_OUT;
  }
  if (type === InventoryStockDocumentType.STOCK_COUNT_VARIANCE) {
    return InventoryStockMovementKind.STOCK_COUNT_VARIANCE_OUT;
  }
  return InventoryStockMovementKind.ISSUE;
}

function inboundKind(type: InventoryStockDocumentType) {
  if (type === InventoryStockDocumentType.OPENING_STOCK) {
    return InventoryStockMovementKind.OPENING_STOCK;
  }
  if (type === InventoryStockDocumentType.ADJUSTMENT) {
    return InventoryStockMovementKind.ADJUSTMENT_IN;
  }
  if (type === InventoryStockDocumentType.STOCK_COUNT_VARIANCE) {
    return InventoryStockMovementKind.STOCK_COUNT_VARIANCE_IN;
  }
  return InventoryStockMovementKind.RECEIPT;
}

async function postOutbound(
  tx: InventoryDb,
  input: {
    businessId: string;
    item: Awaited<ReturnType<typeof requireCanonicalItem>>;
    locationId: string;
    documentLineId: string;
    documentType: InventoryStockDocumentType;
    quantity: Prisma.Decimal;
    sourceQuantity: Prisma.Decimal;
    sourceUnitId: string | null;
    reasonId?: string | null;
    note?: string | null;
    referenceType?: string | null;
    referenceId?: string | null;
    requiredBatchId?: string | null;
    actor?: InventoryActor;
  },
) {
  const balance = await requireNoNegative(tx, {
    businessId: input.businessId,
    itemId: input.item.id,
    locationId: input.locationId,
    quantity: input.quantity,
    context: input.documentType.replaceAll('_', ' ').toLowerCase(),
  });

  const stockBefore = qty(balance.quantityOnHand);
  const stockAfter = qty(stockBefore.minus(input.quantity));
  let unitCost = money(balance.averageUnitCost);
  let totalCost = total(input.quantity, unitCost);
  let allocations: BatchAllocation[] = [];
  let batchId: string | null = null;

  let nextAverageUnitCost = money(balance.averageUnitCost);

  if (input.item.batchTracking) {
    allocations = await deductBatches(tx, {
      businessId: input.businessId,
      itemId: input.item.id,
      locationId: input.locationId,
      quantity: input.quantity,
      context: `${input.documentType.replaceAll('_', ' ')} for ${input.item.name}`,
      batchId: input.requiredBatchId || null,
      allowExpired:
        input.documentType === InventoryStockDocumentType.WASTAGE ||
        input.documentType === InventoryStockDocumentType.RETURN_TO_SUPPLIER ||
        input.documentType === InventoryStockDocumentType.STOCK_COUNT_VARIANCE,
      allowQuarantined: input.referenceType === 'INVENTORY_QUARANTINE',
      requireKnownExpiry: Boolean(input.item.expiryTracking),
    });
    const allocatedCost = allocationCost(allocations);
    unitCost = allocatedCost.unitCost;
    totalCost = allocatedCost.totalCost;
    batchId = allocations.length === 1 ? allocations[0].batchId : null;
    nextAverageUnitCost = await remainingBatchAverageUnitCost(
      tx,
      input.businessId,
      input.item.id,
      input.locationId,
    );
  } else if (input.quantity.gt(0)) {
    unitCost = requirePositiveInventoryUnitCost(
      balance.averageUnitCost,
      `${input.documentType.replaceAll('_', ' ')} for ${input.item.name}`,
    );
    totalCost = total(input.quantity, unitCost);
  }

  await setBalanceOptimistic(tx, {
    businessId: input.businessId,
    itemId: input.item.id,
    locationId: input.locationId,
    expectedVersion: balance.version,
    expectedOnHand: balance.quantityOnHand,
    expectedReserved: balance.quantityReserved,
    nextOnHand: stockAfter,
    nextAverageUnitCost,
    lastMovementAt: new Date(),
    context: input.documentType,
  });

  const movement = await createMovement(tx, {
    businessId: input.businessId,
    itemId: input.item.id,
    locationId: input.locationId,
    documentLineId: input.documentLineId,
    batchId,
    sourceUnitId: input.sourceUnitId,
    stockUnitId: input.item.stockUnitId,
    actionType: input.documentType,
    movementKind: outboundKind(input.documentType),
    quantity: input.quantity,
    sourceQuantity: input.sourceQuantity,
    unitCost,
    totalCost,
    stockBefore,
    stockAfter,
    reasonId: input.reasonId,
    note: input.note,
    referenceType: input.referenceType,
    referenceId: input.referenceId,
    performedByUserId: actorId(input.actor || {}),
    allocations,
  });

  return { movement, unitCost, totalCost, allocations };
}

async function postInbound(
  tx: InventoryDb,
  input: {
    businessId: string;
    item: Awaited<ReturnType<typeof requireCanonicalItem>>;
    locationId: string;
    documentLineId: string;
    documentType: InventoryStockDocumentType;
    quantity: Prisma.Decimal;
    sourceQuantity: Prisma.Decimal;
    sourceUnitId: string | null;
    unitCost: Prisma.Decimal;
    reasonId?: string | null;
    batchNo?: string | null;
    expiryDate?: Date | null;
    note?: string | null;
    referenceType?: string | null;
    referenceId?: string | null;
    supplierId?: string | null;
    actor?: InventoryActor;
  },
) {
  const location = await requireLocation(
    tx,
    input.businessId,
    input.locationId,
  );
  const balance = await requireBalance(
    tx,
    input.businessId,
    input.item.id,
    input.locationId,
  );
  const stockBefore = qty(balance.quantityOnHand);
  const stockAfter = qty(stockBefore.plus(input.quantity));
  const unitCost =
    input.quantity.gt(0)
      ? requirePositiveInventoryUnitCost(
          input.unitCost,
          `${input.documentType.replaceAll('_', ' ')} for ${input.item.name}`,
        )
      : money(input.unitCost);
  const nextAverage =
    stockBefore.gt(0)
      ? weightedAverageInventoryUnitCost({
          currentQuantity: stockBefore,
          currentUnitCost: balance.averageUnitCost,
          incomingQuantity: input.quantity,
          incomingUnitCost: unitCost,
        })
      : unitCost;
  const totalCost = total(input.quantity, unitCost);
  let batch: Awaited<ReturnType<typeof createInboundBatch>> | null = null;
  let allocations: BatchAllocation[] = [];

  if (input.item.batchTracking && input.quantity.gt(0)) {
    if (input.item.expiryTracking && !input.expiryDate) {
      throw new BadRequestException({
        code: 'INVENTORY_EXPIRY_REQUIRED',
        message: `Expiry date is required for ${input.item.name}.`,
      });
    }
    if (
      input.documentType === InventoryStockDocumentType.RECEIPT &&
      input.expiryDate &&
      batchIsExpired(input.expiryDate)
    ) {
      throw new BadRequestException({
        code: 'INVENTORY_EXPIRED_RECEIPT_BLOCKED',
        message: `Expired stock cannot be accepted into usable Inventory for ${input.item.name}. Reject the expired quantity during receiving instead.`,
        itemId: input.item.id,
        expiryDate: input.expiryDate,
      });
    }
    batch = await createInboundBatch(tx, {
      businessId: input.businessId,
      itemId: input.item.id,
      locationId: location.id,
      supplierId:
        (input.referenceType === 'PROCUREMENT_GRN' || input.referenceType === 'GOVERNED_SALES_RETURN_RESTORATION')
          ? input.supplierId || null
          : input.supplierId || input.item.supplierId,
      batchNo: input.batchNo,
      expiryDate: input.expiryDate,
      quantity: input.quantity,
      unitCost,
      note: input.note,
    });
    allocations = [
      {
        batchId: batch.id,
        quantity: input.quantity,
        unitCost,
        totalCost,
        batchNo: batch.batchNo,
        expiryDate: batch.expiryDate,
      },
    ];
  }

  await setBalanceOptimistic(tx, {
    businessId: input.businessId,
    itemId: input.item.id,
    locationId: input.locationId,
    expectedVersion: balance.version,
    expectedOnHand: balance.quantityOnHand,
    expectedReserved: balance.quantityReserved,
    nextOnHand: stockAfter,
    nextAverageUnitCost: nextAverage,
    lastMovementAt: new Date(),
    context: input.documentType,
  });

  const movement = await createMovement(tx, {
    businessId: input.businessId,
    itemId: input.item.id,
    locationId: input.locationId,
    documentLineId: input.documentLineId,
    batchId: batch?.id || null,
    sourceUnitId: input.sourceUnitId,
    stockUnitId: input.item.stockUnitId,
    actionType: input.documentType,
    movementKind: inboundKind(input.documentType),
    quantity: input.quantity,
    sourceQuantity: input.sourceQuantity,
    unitCost,
    totalCost,
    stockBefore,
    stockAfter,
    reasonId: input.reasonId,
    note: input.note,
    referenceType: input.referenceType,
    referenceId: input.referenceId,
    performedByUserId: actorId(input.actor || {}),
    allocations,
  });

  return { movement, unitCost, totalCost, allocations };
}

async function postTransfer(
  tx: InventoryDb,
  input: {
    businessId: string;
    item: Awaited<ReturnType<typeof requireCanonicalItem>>;
    sourceLocationId: string;
    destinationLocationId: string;
    documentLineId: string;
    quantity: Prisma.Decimal;
    sourceQuantity: Prisma.Decimal;
    sourceUnitId: string | null;
    reasonId?: string | null;
    note?: string | null;
    referenceType?: string | null;
    referenceId?: string | null;
    actor?: InventoryActor;
  },
) {
  if (input.sourceLocationId === input.destinationLocationId) {
    throw new BadRequestException(
      'Transfer source and destination stores must be different.',
    );
  }
  await Promise.all([
    requireLocation(tx, input.businessId, input.sourceLocationId),
    requireLocation(tx, input.businessId, input.destinationLocationId),
  ]);
  await requireOrdinaryTransferSameOutlet(
    tx,
    input.businessId,
    input.sourceLocationId,
    input.destinationLocationId,
  );

  const sourceBalance = await requireNoNegative(tx, {
    businessId: input.businessId,
    itemId: input.item.id,
    locationId: input.sourceLocationId,
    quantity: input.quantity,
    context: 'stock transfer',
  });
  const destinationBalance = await requireBalance(
    tx,
    input.businessId,
    input.item.id,
    input.destinationLocationId,
  );

  const sourceBefore = qty(sourceBalance.quantityOnHand);
  const sourceAfter = qty(sourceBefore.minus(input.quantity));
  const destinationBefore = qty(destinationBalance.quantityOnHand);
  const destinationAfter = qty(destinationBefore.plus(input.quantity));

  let unitCost = money(sourceBalance.averageUnitCost);
  let value = total(input.quantity, unitCost);
  let sourceAllocations: BatchAllocation[] = [];
  let destinationAllocations: BatchAllocation[] = [];
  let sourceAverageAfter = money(sourceBalance.averageUnitCost);

  if (input.item.batchTracking) {
    sourceAllocations = await deductBatches(tx, {
      businessId: input.businessId,
      itemId: input.item.id,
      locationId: input.sourceLocationId,
      quantity: input.quantity,
      context: `stock transfer for ${input.item.name}`,
      allowExpired: false,
      requireKnownExpiry: Boolean(input.item.expiryTracking),
    });
    const cost = allocationCost(sourceAllocations);
    unitCost = cost.unitCost;
    value = cost.totalCost;
    sourceAverageAfter = await remainingBatchAverageUnitCost(
      tx,
      input.businessId,
      input.item.id,
      input.sourceLocationId,
    );

    for (const allocation of sourceAllocations) {
      const destinationBatch = await createInboundBatch(tx, {
        businessId: input.businessId,
        itemId: input.item.id,
        locationId: input.destinationLocationId,
        supplierId: input.item.supplierId,
        batchNo: allocation.batchNo,
        expiryDate: allocation.expiryDate,
        quantity: allocation.quantity,
        unitCost: allocation.unitCost,
        note: `Transferred from ${input.sourceLocationId}`,
      });
      destinationAllocations.push({
        batchId: destinationBatch.id,
        quantity: allocation.quantity,
        unitCost: allocation.unitCost,
        totalCost: allocation.totalCost,
        batchNo: destinationBatch.batchNo,
        expiryDate: destinationBatch.expiryDate,
      });
    }
  } else {
    unitCost = requirePositiveInventoryUnitCost(
      sourceBalance.averageUnitCost,
      `Stock transfer for ${input.item.name}`,
    );
    value = total(input.quantity, unitCost);
  }

  const destinationAverage =
    destinationBefore.gt(0)
      ? weightedAverageInventoryUnitCost({
          currentQuantity: destinationBefore,
          currentUnitCost: destinationBalance.averageUnitCost,
          incomingQuantity: input.quantity,
          incomingUnitCost: unitCost,
        })
      : unitCost;

  await setBalanceOptimistic(tx, {
    businessId: input.businessId,
    itemId: input.item.id,
    locationId: input.sourceLocationId,
    expectedVersion: sourceBalance.version,
    expectedOnHand: sourceBalance.quantityOnHand,
    expectedReserved: sourceBalance.quantityReserved,
    nextOnHand: sourceAfter,
    nextAverageUnitCost: sourceAverageAfter,
    lastMovementAt: new Date(),
    context: 'stock transfer source',
  });

  await setBalanceOptimistic(tx, {
    businessId: input.businessId,
    itemId: input.item.id,
    locationId: input.destinationLocationId,
    expectedVersion: destinationBalance.version,
    expectedOnHand: destinationBalance.quantityOnHand,
    expectedReserved: destinationBalance.quantityReserved,
    nextOnHand: destinationAfter,
    nextAverageUnitCost: destinationAverage,
    lastMovementAt: new Date(),
    context: 'stock transfer destination',
  });

  const outMovement = await createMovement(tx, {
    businessId: input.businessId,
    itemId: input.item.id,
    locationId: input.sourceLocationId,
    documentLineId: input.documentLineId,
    batchId:
      sourceAllocations.length === 1 ? sourceAllocations[0].batchId : null,
    sourceUnitId: input.sourceUnitId,
    stockUnitId: input.item.stockUnitId,
    actionType: 'TRANSFER_OUT',
    movementKind: InventoryStockMovementKind.TRANSFER_OUT,
    quantity: input.quantity,
    sourceQuantity: input.sourceQuantity,
    unitCost,
    totalCost: value,
    stockBefore: sourceBefore,
    stockAfter: sourceAfter,
    reasonId: input.reasonId,
    note: input.note,
    referenceType: input.referenceType,
    referenceId: input.referenceId,
    performedByUserId: actorId(input.actor || {}),
    allocations: sourceAllocations,
  });

  const inMovement = await createMovement(tx, {
    businessId: input.businessId,
    itemId: input.item.id,
    locationId: input.destinationLocationId,
    documentLineId: input.documentLineId,
    batchId:
      destinationAllocations.length === 1
        ? destinationAllocations[0].batchId
        : null,
    sourceUnitId: input.sourceUnitId,
    stockUnitId: input.item.stockUnitId,
    actionType: 'TRANSFER_IN',
    movementKind: InventoryStockMovementKind.TRANSFER_IN,
    quantity: input.quantity,
    sourceQuantity: input.sourceQuantity,
    unitCost,
    totalCost: value,
    stockBefore: destinationBefore,
    stockAfter: destinationAfter,
    reasonId: input.reasonId,
    note: input.note,
    referenceType: input.referenceType,
    referenceId: input.referenceId,
    performedByUserId: actorId(input.actor || {}),
    allocations: destinationAllocations,
  });

  return {
    movements: [outMovement, inMovement],
    unitCost,
    totalCost: value,
  };
}


function inventoryFinanceEventType(
  documentType: InventoryStockDocumentType,
  referenceType?: string | null,
): string | null {
  if (
    documentType === InventoryStockDocumentType.RECEIPT &&
    (referenceType === 'PROCUREMENT_GRN' ||
      referenceType === 'PROCUREMENT_SUPPLIER_RETURN_REPLACEMENT')
  ) {
    return 'INVENTORY_RECEIPT';
  }
  if (documentType === InventoryStockDocumentType.CONSUMPTION) {
    return 'INVENTORY_CONSUMPTION';
  }
  if (documentType === InventoryStockDocumentType.WASTAGE) {
    return 'INVENTORY_WASTAGE';
  }
  if (
    documentType === InventoryStockDocumentType.ADJUSTMENT ||
    documentType === InventoryStockDocumentType.STOCK_COUNT_VARIANCE ||
    documentType === InventoryStockDocumentType.RETURN_TO_SUPPLIER
  ) {
    return 'INVENTORY_ADJUSTMENT';
  }
  return null;
}

async function ensureInventoryFinanceHandoffTx(
  tx: InventoryDb,
  businessId: string,
  documentId: string,
  documentType: InventoryStockDocumentType,
  referenceType?: string | null,
  eventTypeOverride?: string | null,
) {
  const eventType =
    clean(eventTypeOverride, 100) || inventoryFinanceEventType(documentType, referenceType);
  if (!eventType) return null;

  return tx.inventoryFinanceHandoff.upsert({
    where: {
      inventoryStockDocumentId: documentId,
    },
    create: {
      businessId,
      inventoryStockDocumentId: documentId,
      eventType,
      status: InventoryFinanceHandoffStatus.READY,
    },
    update: {},
  });
}

// INV_E2C_R3A_R2B_R3_EXACT_BATCH_EXPIRY_DISPOSAL
async function postDocumentTx(
  tx: InventoryDb,
  businessId: string,
  documentId: string,
  actor: InventoryActor,
  options: {
    allowStatus?: InventoryStockDocumentStatus[];
  } = {},
) {
  const document = await tx.inventoryStockDocument.findFirst({
    where: {
      id: documentId,
      businessId,
    },
    include: {
      lines: {
        orderBy: { lineNo: 'asc' },
      },
    },
  });
  if (!document) {
    throw new NotFoundException('Inventory stock document not found');
  }
  if(document.referenceType==='GOVERNED_SALES_RETURN_RESTORATION') throw new ForbiddenException('Governed return receipts cannot be posted by generic document posting.');
  const allowed =
    options.allowStatus || [InventoryStockDocumentStatus.APPROVED];
  if (!allowed.includes(document.status)) {
    throw new BadRequestException(
      `Inventory document must be ${allowed.join(' or ')} before posting.`,
    );
  }
  if (!document.lines.length) {
    throw new BadRequestException('Inventory document has no lines.');
  }

  const affectedItems = new Set<string>();
  const movementIds: string[] = [];

  const expiryResolutionBatchId =
    document.documentType === InventoryStockDocumentType.WASTAGE &&
    document.referenceType === 'INVENTORY_EXPIRY_BATCH'
      ? clean(document.referenceId, 160)
      : '';
  let quarantineResolutionId = '';
  let quarantineResolutionBatchId = '';
  let quarantineResolutionItemId = '';
  let quarantineResolutionLocationId = '';
  let quarantineResolutionQuantity = new Prisma.Decimal(0);
  if (
    document.documentType === InventoryStockDocumentType.WASTAGE &&
    document.referenceType === 'INVENTORY_QUARANTINE'
  ) {
    quarantineResolutionId = clean(document.referenceId, 160);
    const hold = quarantineResolutionId
      ? await tx.inventoryQuarantineHold.findFirst({
          where: {
            id: quarantineResolutionId,
            businessId,
            status: 'ACTIVE',
          },
        })
      : null;
    if (!hold) {
      throw new BadRequestException(
        'Active quarantine evidence is required for quarantine disposal.',
      );
    }
    quarantineResolutionBatchId = hold.batchId;
    quarantineResolutionItemId = hold.itemId;
    quarantineResolutionLocationId = hold.locationId;
    quarantineResolutionQuantity = qty(hold.quantity);
    if (document.lines.length !== 1) {
      throw new BadRequestException(
        'Quarantine disposal documents must contain exactly one batch-specific line.',
      );
    }
    const disposalLine = document.lines[0];
    const disposalLocationId =
      disposalLine.sourceLocationId || document.sourceLocationId || '';
    if (
      disposalLine.itemId !== quarantineResolutionItemId ||
      disposalLocationId !== quarantineResolutionLocationId ||
      !sameDecimal(disposalLine.stockQuantity, quarantineResolutionQuantity)
    ) {
      throw new BadRequestException({
        code: 'INVENTORY_QUARANTINE_DISPOSAL_EVIDENCE_MISMATCH',
        message:
          'Quarantine disposal must preserve the exact quarantined item, store and full quarantined quantity. Create a separate quarantine hold when only part of a batch should be disposed.',
        quarantineId: quarantineResolutionId,
        batchId: quarantineResolutionBatchId,
      });
    }
  }

  if (
    ['INVENTORY_EXPIRY_BATCH', 'INVENTORY_QUARANTINE'].includes(
      String(document.referenceType || ''),
    ) &&
    document.documentType !== InventoryStockDocumentType.WASTAGE
  ) {
    throw new BadRequestException(
      'Inventory expiry-batch resolution references are valid only for governed Wastage documents.',
    );
  }

  if (
    document.documentType === InventoryStockDocumentType.WASTAGE &&
    document.referenceType === 'INVENTORY_EXPIRY_BATCH'
  ) {
    if (!expiryResolutionBatchId) {
      throw new BadRequestException(
        'Exact Inventory batch evidence is required for expiry disposal.',
      );
    }
    if (document.lines.length !== 1) {
      throw new BadRequestException(
        'Expiry disposal documents must contain exactly one batch-specific line.',
      );
    }
  }

  let procurementSupplierId: string | null = null;
  if (
    document.documentType === InventoryStockDocumentType.RECEIPT &&
    document.referenceType === 'PROCUREMENT_GRN' &&
    document.referenceId
  ) {
    const supplierRows = await tx.$queryRaw<
      Array<{
        goodsReceiptId: string;
        purchaseOrderId: string;
        supplierId: string | null;
      }>
    >(Prisma.sql`
      SELECT
        gr."id" AS "goodsReceiptId",
        po."id" AS "purchaseOrderId",
        po."supplierId"
      FROM "ProcurementGoodsReceipt" gr
      JOIN "ProcurementPurchaseOrder" po ON po."id" = gr."purchaseOrderId"
      WHERE gr."businessId" = ${businessId}
        AND gr."id" = ${document.referenceId}
      LIMIT 1
    `);
    if (!supplierRows.length) {
      throw new BadRequestException(
        'Procurement Goods Receipt provenance is missing for this Inventory receipt.',
      );
    }
    procurementSupplierId = supplierRows[0].supplierId || null;
  }

  for (const line of document.lines) {
    const item = await requireCanonicalItem(tx, businessId, line.itemId);
    const outletSetting = document.outletId
      ? await tx.inventoryItemOutletSetting.findUnique({
          where: {
            businessId_outletId_itemId: {
              businessId,
              outletId: document.outletId,
              itemId: item.id,
            },
          },
          select: { primaryLocationId: true, isActive: true },
        })
      : null;
    if (document.outletId && !outletSetting?.isActive) {
      throw new ForbiddenException({
        code: 'INVENTORY_ITEM_NOT_ASSIGNED_TO_OUTLET',
        message:
          'This Inventory item is not assigned to the document outlet.',
        outletId: document.outletId,
        itemId: item.id,
      });
    }
    // LANE_C_IOA_V100_DOCUMENT_REQUIRES_ACTIVE_OUTLET_ASSIGNMENT
    const operationalPrimaryLocationId = document.outletId
      ? outletSetting?.primaryLocationId || null
      : item.locationId || null;
    const quantity = qty(line.stockQuantity);
    const sourceQuantity = qty(line.sourceQuantity);
    if (quantity.lte(0)) {
      throw new BadRequestException('Posted stock quantity must be greater than zero.');
    }

    let result:
      | Awaited<ReturnType<typeof postInbound>>
      | Awaited<ReturnType<typeof postOutbound>>
      | Awaited<ReturnType<typeof postTransfer>>;

    if (document.documentType === InventoryStockDocumentType.TRANSFER) {
      const sourceLocationId =
        line.sourceLocationId || document.sourceLocationId;
      const destinationLocationId =
        line.destinationLocationId || document.destinationLocationId;
      if (!sourceLocationId || !destinationLocationId) {
        throw new BadRequestException(
          'Transfer lines require source and destination stores.',
        );
      }
      result = await postTransfer(tx, {
        businessId,
        item,
        sourceLocationId,
        destinationLocationId,
        documentLineId: line.id,
        quantity,
        sourceQuantity,
        sourceUnitId: line.sourceUnitId,
        reasonId: line.reasonId,
        note: line.note || document.note,
        referenceType: document.referenceType,
        referenceId: document.referenceId,
        actor,
      });
      movementIds.push(...result.movements.map((movement) => movement.id));
    } else {
      const isInbound =
        document.documentType === InventoryStockDocumentType.RECEIPT ||
        document.documentType === InventoryStockDocumentType.OPENING_STOCK ||
        ((document.documentType === InventoryStockDocumentType.ADJUSTMENT ||
          document.documentType ===
            InventoryStockDocumentType.STOCK_COUNT_VARIANCE) &&
          Boolean(
            line.destinationLocationId || document.destinationLocationId,
          ));

      if (isInbound) {
        const locationId =
          line.destinationLocationId ||
          document.destinationLocationId ||
          operationalPrimaryLocationId;
        if (!locationId) {
          throw new BadRequestException('Destination store is required.');
        }
        if (document.outletId) {
          const location = await tx.inventoryLocation.findFirst({
            where: {
              id: locationId,
              businessId,
              outletId: document.outletId,
              isActive: true,
              isTrashed: false,
            },
            select: { id: true },
          });
          if (!location) {
            throw new ForbiddenException({
              code: 'INVENTORY_DOCUMENT_POST_OUTLET_LOCATION_MISMATCH',
              message:
                'The destination store is outside the Inventory document outlet.',
              outletId: document.outletId,
              locationId,
            });
          }
        }
        result = await postInbound(tx, {
          businessId,
          item,
          locationId,
          documentLineId: line.id,
          documentType: document.documentType,
          quantity,
          sourceQuantity,
          sourceUnitId: line.sourceUnitId,
          unitCost: money(line.unitCost),
          reasonId: line.reasonId,
          batchNo: line.batchNo,
          expiryDate: line.expiryDate,
          note: line.note || document.note,
          referenceType: document.referenceType,
          referenceId: document.referenceId,
          supplierId: procurementSupplierId,
          actor,
        });
        movementIds.push(result.movement.id);
      } else {
        const locationId =
          line.sourceLocationId ||
          document.sourceLocationId ||
          operationalPrimaryLocationId;
        if (!locationId) {
          throw new BadRequestException('Source store is required.');
        }
        if (document.outletId) {
          const location = await tx.inventoryLocation.findFirst({
            where: {
              id: locationId,
              businessId,
              outletId: document.outletId,
              isActive: true,
              isTrashed: false,
            },
            select: { id: true },
          });
          if (!location) {
            throw new ForbiddenException({
              code: 'INVENTORY_DOCUMENT_POST_OUTLET_LOCATION_MISMATCH',
              message:
                'The source store is outside the Inventory document outlet.',
              outletId: document.outletId,
              locationId,
            });
          }
        }
        if (expiryResolutionBatchId) {
          const targetBatch = await tx.inventoryStockBatch.findFirst({
            where: {
              id: expiryResolutionBatchId,
              businessId,
              itemId: item.id,
              locationId,
              quantityRemaining: { gt: 0 },
            },
            select: {
              id: true,
              batchNo: true,
              quantityRemaining: true,
              expiryDate: true,
            },
          });
          if (!targetBatch) {
            throw new BadRequestException({
              code: 'INVENTORY_EXPIRY_BATCH_NOT_AVAILABLE',
              message:
                'The selected expiry batch is no longer available in this store. Refresh Expiry Control and retry.',
              batchId: expiryResolutionBatchId,
            });
          }
          if (quantity.gt(qty(targetBatch.quantityRemaining).plus(EPSILON))) {
            throw new BadRequestException({
              code: 'INVENTORY_EXPIRY_DISPOSAL_QUANTITY_EXCEEDS_BATCH',
              message:
                `Expiry disposal quantity exceeds the selected batch remaining quantity (${targetBatch.quantityRemaining.toString()}).`,
              batchId: targetBatch.id,
              batchNo: targetBatch.batchNo,
              remainingQuantity: targetBatch.quantityRemaining.toString(),
              requestedQuantity: quantity.toString(),
            });
          }
        }

        result = await postOutbound(tx, {
          businessId,
          item,
          locationId,
          documentLineId: line.id,
          documentType: document.documentType,
          quantity,
          sourceQuantity,
          sourceUnitId: line.sourceUnitId,
          reasonId: line.reasonId,
          note: line.note || document.note,
          referenceType: document.referenceType,
          referenceId: document.referenceId,
          requiredBatchId:
            expiryResolutionBatchId || quarantineResolutionBatchId || null,
          actor,
        });
        movementIds.push(result.movement.id);
      }
    }

    await tx.inventoryStockDocumentLine.update({
      where: { id: line.id },
      data: {
        unitCost: (result as any).unitCost,
        totalCost: (result as any).totalCost,
      },
    });
    affectedItems.add(line.itemId);
  }

  for (const itemId of affectedItems) {
    await refreshLegacyItemProjection(tx, businessId, itemId);
  }

  if (quarantineResolutionId) {
    await tx.inventoryQuarantineHold.update({
      where: { id: quarantineResolutionId },
      data: {
        status: 'RESOLVED',
        resolutionType: 'WASTAGE',
        resolutionReferenceId: document.id,
        resolvedByUserId: actorId(actor),
        resolvedAt: new Date(),
      },
    });
  }

  const postedAt = new Date();
  const changed = await tx.inventoryStockDocument.updateMany({
    where: {
      id: document.id,
      businessId,
      version: document.version,
      status: document.status,
    },
    data: {
      status: InventoryStockDocumentStatus.POSTED,
      postedAt,
      postedByUserId: actorId(actor),
      postedByName: actorName(actor),
      version: { increment: 1 },
    },
  });
  if (changed.count !== 1) {
    throw new ConflictException(
      'Inventory document changed before posting. Refresh and retry.',
    );
  }

  await audit(tx, {
    businessId,
    outletId: document.outletId,
    locationId:
      document.sourceLocationId || document.destinationLocationId || null,
    entityType: 'InventoryStockDocument',
    entityId: document.id,
    action: 'POSTED',
    reason: document.reason,
    actor,
    metadata: {
      documentNo: document.documentNo,
      documentType: document.documentType,
      movementIds,
      lineCount: document.lines.length,
      ...(expiryResolutionBatchId
        ? {
            expiryResolutionBatchId,
            expiryResolutionAuthority: 'INVENTORY_EXPIRY_BATCH',
          }
        : {}),
    } as Prisma.InputJsonValue,
  });
  await ensureInventoryFinanceHandoffTx(
    tx,
    businessId,
    document.id,
    document.documentType,
    document.referenceType,
  );

  return tx.inventoryStockDocument.findUnique({
    where: { id: document.id },
    include: {
      lines: {
        include: {
          item: true,
          sourceLocation: true,
          destinationLocation: true,
          postedMovements: {
            include: {
              batchAllocations: {
                include: { batch: true },
              },
            },
          },
        },
      },
    },
  });
}

async function reserveBalance(
  tx: InventoryDb,
  input: {
    businessId: string;
    itemId: string;
    locationId: string;
    quantity: Prisma.Decimal;
    context: string;
    allowAuthorizedNegative?: boolean;
  },
) {
  // Normal reservations use the exact original negative-stock guard.
  // An authenticated POS override can only reach this branch after checking
  // item/store policy and rejecting tracked/expiry batches.
  const balance = input.allowAuthorizedNegative
    ? await requireBalance(tx, input.businessId, input.itemId, input.locationId)
    : await requireNoNegative(tx, {
        businessId: input.businessId,
        itemId: input.itemId,
        locationId: input.locationId,
        quantity: input.quantity,
        context: input.context,
      });
  const nextReserved = qty(
    qty(balance.quantityReserved).plus(input.quantity),
  );
  await setBalanceOptimistic(tx, {
    businessId: input.businessId,
    itemId: input.itemId,
    locationId: input.locationId,
    expectedVersion: balance.version,
    expectedOnHand: balance.quantityOnHand,
    expectedReserved: balance.quantityReserved,
    nextReserved,
    context: input.context,
  });
}

async function releaseBalanceReservation(
  tx: InventoryDb,
  input: {
    businessId: string;
    itemId: string;
    locationId: string;
    quantity: Prisma.Decimal;
    context: string;
  },
) {
  const balance = await requireBalance(
    tx,
    input.businessId,
    input.itemId,
    input.locationId,
  );
  const remainingReserved = qty(balance.quantityReserved).minus(input.quantity);
  const nextReserved = qty(
    remainingReserved.lt(0) ? new Prisma.Decimal(0) : remainingReserved,
  );
  await setBalanceOptimistic(tx, {
    businessId: input.businessId,
    itemId: input.itemId,
    locationId: input.locationId,
    expectedVersion: balance.version,
    expectedOnHand: balance.quantityOnHand,
    expectedReserved: balance.quantityReserved,
    nextReserved,
    context: input.context,
  });
}

async function reconcileCancelledDraftReservationsForStockKeys(
  tx: InventoryDb,
  businessId: string,
  keys: Array<{ itemId: string; locationId: string }>,
) {
  const uniqueKeys = new Map<string, { itemId: string; locationId: string }>();
  for (const key of keys) {
    const itemId = clean(key.itemId, 120);
    const locationId = clean(key.locationId, 120);
    if (!itemId || !locationId) continue;
    uniqueKeys.set(`${itemId}:${locationId}`, { itemId, locationId });
  }
  if (!uniqueKeys.size) return 0;

  const candidates = await tx.inventoryStockReservation.findMany({
    where: {
      businessId,
      status: InventoryReservationStatus.DRAFT,
      OR: [...uniqueKeys.values()].map((key) => ({
        inventoryItemId: key.itemId,
        locationId: key.locationId,
      })),
    },
    select: {
      id: true,
      orderId: true,
      orderItemId: true,
      inventoryItemId: true,
      locationId: true,
      quantity: true,
    },
  });
  if (!candidates.length) return 0;

  const orderIds = [...new Set(candidates.map((row) => row.orderId))];
  const orderItemIds = [...new Set(candidates.map((row) => row.orderItemId))];
  const cancelledOrders = orderIds.length
    ? await tx.order.findMany({
        where: {
          businessId,
          id: { in: orderIds },
          status: OrderStatus.CANCELLED,
        },
        select: { id: true },
      })
    : [];
  const cancelledOrderItems = orderItemIds.length
    ? await tx.orderItem.findMany({
        where: {
          businessId,
          id: { in: orderItemIds },
          status: OrderItemStatus.CANCELLED,
        },
        select: { id: true },
      })
    : [];
  const cancelledOrderIds = new Set(cancelledOrders.map((row) => row.id));
  const cancelledOrderItemIds = new Set(
    cancelledOrderItems.map((row) => row.id),
  );
  const stale = candidates.filter(
    (row) =>
      Boolean(row.locationId) &&
      (cancelledOrderIds.has(row.orderId) ||
        cancelledOrderItemIds.has(row.orderItemId)),
  );
  if (!stale.length) return 0;

  const aggregate = new Map<
    string,
    { itemId: string; locationId: string; quantity: Prisma.Decimal }
  >();
  for (const reservation of stale) {
    const locationId = clean(reservation.locationId, 120);
    if (!locationId) continue;
    const key = `${reservation.inventoryItemId}:${locationId}`;
    const current = aggregate.get(key);
    aggregate.set(key, {
      itemId: reservation.inventoryItemId,
      locationId,
      quantity: qty(current?.quantity || 0).plus(qty(reservation.quantity)),
    });
  }

  for (const row of aggregate.values()) {
    await releaseBalanceReservation(tx, {
      businessId,
      itemId: row.itemId,
      locationId: row.locationId,
      quantity: row.quantity,
      context: 'automatic reconciliation of cancelled POS reservations',
    });
  }

  const now = new Date();
  const staleIds = stale.map((row) => row.id);
  await tx.inventoryStockReservation.updateMany({
    where: {
      id: { in: staleIds },
      status: InventoryReservationStatus.DRAFT,
    },
    data: {
      status: InventoryReservationStatus.RELEASED,
      releasedAt: now,
      note:
        'Auto-reconciled because the linked POS order or order item was already cancelled',
    },
  });

  await audit(tx, {
    businessId,
    entityType: 'InventoryReservation',
    entityId: `AUTO-RECONCILE:${now.toISOString()}`,
    action: 'AUTO_RECONCILED_CANCELLED_DRAFT_RESERVATIONS',
    actor: {},
    metadata: {
      reservationIds: staleIds,
      reservationCount: staleIds.length,
      stockKeyCount: aggregate.size,
      cancelledOrderCount: cancelledOrderIds.size,
      cancelledOrderItemCount: cancelledOrderItemIds.size,
      reason: 'Cancelled POS history must never keep sellable stock reserved.',
    } as Prisma.InputJsonValue,
  });

  return staleIds.length;
}

// INV_E2C_R3A_R2B_R1_SAME_OUTLET_POS_FULFILLMENT
export async function reserveInventoryForOrderItemsCanonical(
  tx: InventoryDb,
  businessId: string,
  orderId: string,
  orderItems: CanonicalReservationInput[],
  orderOutletId?: string | null,
  negativeStock?: {
    canUseNegativeStock: boolean;
    negativeStockRequested: boolean;
    actorUserId: string;
  },
) {
  if (!orderItems.length) return;

  const outletId = clean(orderOutletId, 120);
  if (!outletId) {
    throw new BadRequestException({
      code: 'INVENTORY_POS_OUTLET_REQUIRED',
      message:
        'POS stock reservation requires an outlet-scoped Business Day. Select/open the correct outlet Business Day and retry.',
      orderId,
    });
  }

  const outlet = await tx.outlet.findFirst({
    where: {
      id: outletId,
      businessId,
    },
    select: { id: true, name: true },
  });
  if (!outlet) {
    throw new BadRequestException({
      code: 'INVENTORY_POS_OUTLET_INVALID',
      message:
        'The order outlet does not belong to this business. Inventory reservation was not created.',
      orderId,
      outletId,
    });
  }

  const orderItemIds = orderItems.map((item) => item.id);
  const existingReservations = await tx.inventoryStockReservation.findMany({
    where: {
      businessId,
      orderId,
      orderItemId: { in: orderItemIds },
      status: {
        in: [
          InventoryReservationStatus.DRAFT,
          InventoryReservationStatus.CONSUMED,
        ],
      },
    },
    select: {
      orderItemId: true,
      status: true,
      locationId: true,
      location: {
        select: {
          outletId: true,
          name: true,
        },
      },
    },
  });

  const mismatchedExisting = existingReservations.find(
    (row) =>
      !row.locationId ||
      !row.location ||
      row.location.outletId !== outletId,
  );
  if (mismatchedExisting) {
    throw new ConflictException({
      code: 'INVENTORY_POS_EXISTING_RESERVATION_OUTLET_MISMATCH',
      message:
        'This order already has Inventory reservation evidence outside the active outlet. Cancel/release the old reservation through the governed order lifecycle before retrying.',
      orderId,
      outletId,
      reservationLocationId: mismatchedExisting.locationId,
      reservationLocationName: mismatchedExisting.location?.name || null,
      reservationOutletId: mismatchedExisting.location?.outletId || null,
    });
  }

  const existingIds = new Set(
    existingReservations.map((row) => row.orderItemId),
  );
  const reservable = orderItems.filter((row) => !existingIds.has(row.id));
  if (!reservable.length) return;

  const menuItemIds = [...new Set(reservable.map((row) => row.menuItemId))];
  const recipes = await tx.inventoryRecipeIngredient.findMany({
    where: {
      businessId,
      isActive: true,
      menuItemId: { in: menuItemIds },
    },
    include: {
      inventoryItem: {
        include: {
          stockUnit: true,
        },
      },
    },
  });
  if (!recipes.length) return;

  const recipesByMenu = new Map<string, typeof recipes>();
  for (const recipe of recipes) {
    const rows = recipesByMenu.get(recipe.menuItemId) || [];
    rows.push(recipe);
    recipesByMenu.set(recipe.menuItemId, rows);
  }

  const demands: Array<{
    orderItemId: string;
    menuItemId: string;
    item: (typeof recipes)[number]['inventoryItem'];
    quantity: Prisma.Decimal;
  }> = [];

  for (const orderItem of reservable) {
    const itemRecipes = recipesByMenu.get(orderItem.menuItemId) || [];
    for (const recipe of itemRecipes) {
      const item = recipe.inventoryItem;
      if (!item.isActive || item.isTrashed) {
        throw new BadRequestException(
          `Recipe ingredient "${item.name}" is inactive or trashed.`,
        );
      }
      if (!item.stockUnitId || !item.stockUnit) {
        throw new BadRequestException({
          code: 'INVENTORY_RECIPE_CANONICAL_SETUP_REQUIRED',
          message: `Recipe ingredient "${item.name}" needs a canonical stock unit before POS production.`,
        });
      }

      const raw = qty(recipe.quantity)
        .mul(orderItem.quantity)
        .mul(new Prisma.Decimal(1).plus(qty(recipe.wastePercent).div(100)));
      if (raw.lte(0)) continue;

      const recipeUnit = await resolveUnitByValue(
        tx,
        businessId,
        recipe.unit,
      );
      if (!recipeUnit) {
        throw new BadRequestException({
          code: 'INVENTORY_RECIPE_UNIT_UNKNOWN',
          message: `Recipe unit "${recipe.unit}" is not configured for ${item.name}.`,
        });
      }
      const required =
        recipeUnit.id === item.stockUnitId
          ? qty(raw)
          : await convertQuantity(tx, {
              businessId,
              itemId: item.id,
              quantity: raw,
              fromUnitId: recipeUnit.id,
              toUnitId: item.stockUnitId,
            });

      if (required.lte(0)) continue;
      demands.push({
        orderItemId: orderItem.id,
        menuItemId: orderItem.menuItemId,
        item,
        quantity: required,
      });
    }
  }

  if (!demands.length) return;

  const itemIds = [...new Set(demands.map((row) => row.item.id))];
  const outletSettings = await tx.inventoryItemOutletSetting.findMany({
    where: {
      businessId,
      outletId,
      itemId: { in: itemIds },
      isActive: true,
    },
    select: {
      itemId: true,
      primaryLocationId: true,
    },
  });
  const assignedItemIds = new Set(
    outletSettings.map((row) => row.itemId),
  );
  const unassignedDemands = demands.filter(
    (row) => !assignedItemIds.has(row.item.id),
  );
  if (unassignedDemands.length) {
    throw new ForbiddenException({
      code: 'INVENTORY_ITEM_NOT_ASSIGNED_TO_OUTLET',
      message:
        'POS cannot reserve Inventory ingredients that are not assigned to the current outlet.',
      outletId,
      itemIds: unassignedDemands.map((row) => row.item.id),
      itemNames: unassignedDemands.map((row) => row.item.name),
    });
  }
  const primaryLocationByItem = new Map(
    outletSettings.map((row) => [row.itemId, row.primaryLocationId] as const),
  );

  const initialBalances = await tx.inventoryStockBalance.findMany({
    where: {
      businessId,
      itemId: { in: itemIds },
      location: {
        outletId,
        isActive: true,
        isTrashed: false,
      },
    },
    select: {
      itemId: true,
      locationId: true,
    },
  });

  await reconcileCancelledDraftReservationsForStockKeys(
    tx,
    businessId,
    initialBalances.map((row) => ({
      itemId: row.itemId,
      locationId: row.locationId,
    })),
  );

  const balances = await tx.inventoryStockBalance.findMany({
    where: {
      businessId,
      itemId: { in: itemIds },
      location: {
        outletId,
        isActive: true,
        isTrashed: false,
      },
    },
    include: {
      location: true,
    },
  });

  const balancesByItem = new Map<string, typeof balances>();
  for (const balance of balances) {
    const rows = balancesByItem.get(balance.itemId) || [];
    rows.push(balance);
    balancesByItem.set(balance.itemId, rows);
  }

  const availabilityByKey = new Map<string, Prisma.Decimal>();
  const candidateOrderByItem = new Map<string, typeof balances>();

  for (const itemId of itemIds) {
    const demand = demands.find((row) => row.item.id === itemId);
    if (!demand) continue;
    const item = demand.item;
    const rawCandidates = [...(balancesByItem.get(itemId) || [])];
    const configuredPrimaryId = primaryLocationByItem.get(itemId) || null;
    // LANE_C_MO_V101_INVENTORY_POS_PRIMARY_STORE_OUTLET_SETTING_ONLY
    const primaryLocationId =
      configuredPrimaryId &&
      rawCandidates.some((row) => row.locationId === configuredPrimaryId)
        ? configuredPrimaryId
        : null;
    const candidates = rawCandidates.sort((a, b) => {
      const aPrimary = a.locationId === primaryLocationId ? 0 : 1;
      const bPrimary = b.locationId === primaryLocationId ? 0 : 1;
      if (aPrimary !== bPrimary) return aPrimary - bPrimary;

      const aSection = a.location.section === item.section ? 0 : 1;
      const bSection = b.location.section === item.section ? 0 : 1;
      if (aSection !== bSection) return aSection - bSection;

      if (a.location.sortOrder !== b.location.sortOrder) {
        return a.location.sortOrder - b.location.sortOrder;
      }
      const byName = a.location.name.localeCompare(b.location.name);
      if (byName !== 0) return byName;
      return a.locationId.localeCompare(b.locationId);
    });
    candidateOrderByItem.set(itemId, candidates);

    for (const candidate of candidates) {
      const physicalAvailable = Prisma.Decimal.max(
        qty(candidate.quantityOnHand).minus(qty(candidate.quantityReserved)),
        new Prisma.Decimal(0),
      );
      let usableAvailable = physicalAvailable;

      if (item.batchTracking) {
        const usablePhysical = await usableBatchQuantity(tx, {
          businessId,
          itemId,
          locationId: candidate.locationId,
          requireKnownExpiry: Boolean(item.expiryTracking),
        });
        usableAvailable = Prisma.Decimal.min(
          physicalAvailable,
          Prisma.Decimal.max(
            qty(usablePhysical).minus(qty(candidate.quantityReserved)),
            new Prisma.Decimal(0),
          ),
        );
      }

      availabilityByKey.set(
        `${itemId}:${candidate.locationId}`,
        qty(usableAvailable),
      );
    }
  }

  const reservations: Array<{
    businessId: string;
    orderId: string;
    orderItemId: string;
    menuItemId: string;
    inventoryItemId: string;
    locationId: string;
    unitId: string;
    quantity: Prisma.Decimal;
    unit: string;
    status: InventoryReservationStatus;
    note: string;
  }> = [];

  const aggregate = new Map<
    string,
    {
      itemId: string;
      locationId: string;
      quantity: Prisma.Decimal;
      itemName: string;
      batchTracking: boolean;
      expiryTracking: boolean;
      allowAuthorizedNegative: boolean;
    }
  >();

  for (const demand of demands) {
    let remaining = qty(demand.quantity);
    const candidates = candidateOrderByItem.get(demand.item.id) || [];
    const sameOutletUsable = candidates.reduce(
      (sum, candidate) =>
        sum.plus(
          qty(
            availabilityByKey.get(
              `${demand.item.id}:${candidate.locationId}`,
            ) || 0,
          ),
        ),
      new Prisma.Decimal(0),
    );

    for (const candidate of candidates) {
      if (remaining.lte(EPSILON)) break;
      const key = `${demand.item.id}:${candidate.locationId}`;
      const available = qty(availabilityByKey.get(key) || 0);
      if (available.lte(EPSILON)) continue;

      const take = available.lt(remaining) ? available : remaining;
      if (take.lte(EPSILON)) continue;

      reservations.push({
        businessId,
        orderId,
        orderItemId: demand.orderItemId,
        menuItemId: demand.menuItemId,
        inventoryItemId: demand.item.id,
        locationId: candidate.locationId,
        unitId: demand.item.stockUnitId!,
        quantity: qty(take),
        unit: demand.item.stockUnit!.value,
        status: InventoryReservationStatus.DRAFT,
        note:
          candidate.locationId ===
          (primaryLocationByItem.get(demand.item.id) || null)
            ? 'Reserved for POS production from the preferred store inside the order outlet'
            : 'Reserved for POS production from an eligible fallback store inside the same outlet',
      });

      const aggregateKey = `${demand.item.id}:${candidate.locationId}`;
      const current = aggregate.get(aggregateKey);
      aggregate.set(aggregateKey, {
        itemId: demand.item.id,
        locationId: candidate.locationId,
        itemName: demand.item.name,
        quantity: qty(current?.quantity || 0).plus(take),
        batchTracking: Boolean(demand.item.batchTracking),
        expiryTracking: Boolean(demand.item.expiryTracking),
        allowAuthorizedNegative: Boolean(current?.allowAuthorizedNegative),
      });

      availabilityByKey.set(key, qty(available.minus(take)));
      remaining = qty(remaining.minus(take));
    }

    if (remaining.gt(EPSILON)) {
      // Preserve the current preferred-store / same-outlet allocation above.
      // Only the unmet remainder can use explicitly authorized negative stock.
      // Batch/expiry-tracked stock may never be fabricated or consumed without evidence.
      const negativeCandidates = candidates.filter((row) => {
        const policy =
          demand.item.negativeStockPolicyOverride ||
          row.location.negativeStockPolicy ||
          InventoryNegativeStockPolicy.BLOCK;
        return policy === InventoryNegativeStockPolicy.ALLOW_WITH_PERMISSION;
      });
      const negativeStore =
        !demand.item.batchTracking && !demand.item.expiryTracking
          ? negativeCandidates[0] || null
          : null;
      const canOverride = Boolean(negativeStore && negativeStock?.canUseNegativeStock);
      if (canOverride && negativeStock?.negativeStockRequested && negativeStore) {
        // Keep the existing positive-stock valuation requirement: this
        // override must not silently create zero-cost financial movements.
        requirePositiveInventoryUnitCost(
          negativeStore.averageUnitCost,
          `Authorized negative stock for ${demand.item.name}`,
        );
        const key = `${demand.item.id}:${negativeStore.locationId}`;
        const overrideNote =
          `${POS_NEGATIVE_RESERVATION_PREFIX}${clean(negativeStock?.actorUserId, 120) || 'operator'}`;
        reservations.push({
          businessId,
          orderId,
          orderItemId: demand.orderItemId,
          menuItemId: demand.menuItemId,
          inventoryItemId: demand.item.id,
          locationId: negativeStore.locationId,
          unitId: demand.item.stockUnitId!,
          quantity: qty(remaining),
          unit: demand.item.stockUnit!.value,
          status: InventoryReservationStatus.DRAFT,
          note: overrideNote,
        });
        const current = aggregate.get(key);
        aggregate.set(key, {
          itemId: demand.item.id,
          locationId: negativeStore.locationId,
          itemName: demand.item.name,
          quantity: qty(current?.quantity || 0).plus(remaining),
          batchTracking: false,
          expiryTracking: false,
          allowAuthorizedNegative: true,
        });
        availabilityByKey.set(
          key,
          qty(qty(availabilityByKey.get(key) || 0).minus(remaining)),
        );
        remaining = new Prisma.Decimal(0);
      } else {
        throw new BadRequestException({
          code: 'INVENTORY_POS_OUTLET_USABLE_STOCK_INSUFFICIENT',
          message:
            `Not enough usable stock is available for ${demand.item.name} inside ${outlet.name}. ` +
            'POS may use eligible stores in the same outlet, but stock in other outlets is never consumed directly.',
          orderId,
          outletId,
          outletName: outlet.name,
          itemId: demand.item.id,
          itemName: demand.item.name,
          unit: demand.item.stockUnit!.value,
          required: demand.quantity.toString(),
          sameOutletUsable: sameOutletUsable.toString(),
          shortage: remaining.toString(),
          overrideAvailable: canOverride,
          policyEligible: Boolean(negativeStore),
          batchOrExpiryTracked: Boolean(demand.item.batchTracking || demand.item.expiryTracking),
        });
      }
    }
  }

  for (const row of aggregate.values()) {
    if (row.batchTracking) {
      const [balance, usableQuantity] = await Promise.all([
        requireBalance(tx, businessId, row.itemId, row.locationId),
        usableBatchQuantity(tx, {
          businessId,
          itemId: row.itemId,
          locationId: row.locationId,
          requireKnownExpiry: row.expiryTracking,
        }),
      ]);
      const usableAvailable = Prisma.Decimal.min(
        Prisma.Decimal.max(
          qty(balance.quantityOnHand).minus(qty(balance.quantityReserved)),
          new Prisma.Decimal(0),
        ),
        Prisma.Decimal.max(
          qty(usableQuantity).minus(qty(balance.quantityReserved)),
          new Prisma.Decimal(0),
        ),
      );
      if (row.quantity.gt(usableAvailable.plus(EPSILON))) {
        throw new ConflictException({
          code: 'INVENTORY_POS_OUTLET_STOCK_CHANGED',
          message:
            `Usable stock changed while reserving ${row.itemName}. Nothing was partially reserved; refresh and retry.`,
          itemId: row.itemId,
          locationId: row.locationId,
          required: row.quantity.toString(),
          usableAvailable: usableAvailable.toString(),
        });
      }
    }

    await reserveBalance(tx, {
      businessId,
      itemId: row.itemId,
      locationId: row.locationId,
      quantity: row.quantity,
      context: `same-outlet POS reservation for ${row.itemName}`,
      allowAuthorizedNegative: row.allowAuthorizedNegative,
    });
  }

  if (reservations.length) {
    await tx.inventoryStockReservation.createMany({
      data: reservations,
    });
    await audit(tx, {
      businessId,
      outletId,
      entityType: 'InventoryReservation',
      entityId: orderId,
      action: 'RESERVED_SAME_OUTLET',
      actor: {},
      metadata: {
        orderId,
        outletId,
        outletName: outlet.name,
        reservationCount: reservations.length,
        stockKeyCount: aggregate.size,
        authorizedNegativeReservationCount: reservations.filter((row) =>
          row.note.startsWith(POS_NEGATIVE_RESERVATION_PREFIX),
        ).length,
        negativeStockActorUserId: reservations.some((row) =>
          row.note.startsWith(POS_NEGATIVE_RESERVATION_PREFIX),
        ) ? clean(negativeStock?.actorUserId, 120) : null,
        fallbackReservationCount: reservations.filter((row) => {
          const demand = demands.find(
            (candidate) => candidate.item.id === row.inventoryItemId,
          );
          return Boolean(
            demand &&
              row.locationId !==
                (primaryLocationByItem.get(demand.item.id) || null),
          );
        }).length,
        policy:
          'Preferred store first; eligible fallback stores inside the same outlet; cross-outlet stock prohibited.',
      } as Prisma.InputJsonValue,
    });
  }
}

export async function releaseInventoryReservationsCanonical(
  tx: InventoryDb,
  businessId: string,
  orderId: string,
) {
  const reservations = await tx.inventoryStockReservation.findMany({
    where: {
      businessId,
      orderId,
      status: InventoryReservationStatus.DRAFT,
    },
  });
  if (!reservations.length) return;

  const aggregate = new Map<string, Prisma.Decimal>();
  for (const reservation of reservations) {
    if (!reservation.locationId) continue;
    const key = `${reservation.inventoryItemId}:${reservation.locationId}`;
    aggregate.set(
      key,
      qty(aggregate.get(key) || 0).plus(qty(reservation.quantity)),
    );
  }

  for (const [key, quantity] of aggregate) {
    const [itemId, locationId] = key.split(':');
    await releaseBalanceReservation(tx, {
      businessId,
      itemId,
      locationId,
      quantity,
      context: 'POS order reservation release',
    });
  }

  await tx.inventoryStockReservation.updateMany({
    where: {
      businessId,
      orderId,
      status: InventoryReservationStatus.DRAFT,
    },
    data: {
      status: InventoryReservationStatus.RELEASED,
      releasedAt: new Date(),
      note: 'Released because POS order was cancelled',
    },
  });

  await audit(tx, {
    businessId,
    entityType: 'InventoryReservation',
    entityId: orderId,
    action: 'RELEASED',
    actor: {},
    metadata: {
      orderId,
      reservationCount: reservations.length,
    } as Prisma.InputJsonValue,
  });
}

export async function releaseInventoryReservationsForVoidedItemsCanonical(
  tx: InventoryDb,
  businessId: string,
  orderId: string,
  releases: Array<{
    orderItemId: string;
    voidQuantity: number;
    originalQuantity: number;
  }>,
) {
  for (const release of releases) {
    if (release.voidQuantity <= 0 || release.originalQuantity <= 0) continue;
    const reservations = await tx.inventoryStockReservation.findMany({
      where: {
        businessId,
        orderId,
        orderItemId: release.orderItemId,
        status: InventoryReservationStatus.DRAFT,
      },
      orderBy: { createdAt: 'asc' },
    });
    if (!reservations.length) continue;

    const ratio = Math.min(1, release.voidQuantity / release.originalQuantity);
    for (const reservation of reservations) {
      if (!reservation.locationId) {
        throw new BadRequestException(
          'Canonical reservation location is missing. Refresh Inventory setup before voiding.',
        );
      }
      const original = qty(reservation.quantity);
      const releaseQuantity = qty(original.mul(ratio));
      const remaining = qty(original.minus(releaseQuantity));

      await releaseBalanceReservation(tx, {
        businessId,
        itemId: reservation.inventoryItemId,
        locationId: reservation.locationId,
        quantity: releaseQuantity,
        context: 'placed item void reservation release',
      });

      if (ratio >= 0.999999 || remaining.lte(EPSILON)) {
        await tx.inventoryStockReservation.update({
          where: { id: reservation.id },
          data: {
            status: InventoryReservationStatus.RELEASED,
            releasedAt: new Date(),
            note: 'Released because placed POS item was voided before final invoice',
          },
        });
      } else {
        await tx.inventoryStockReservation.update({
          where: { id: reservation.id },
          data: {
            quantity: remaining,
            note: String(reservation.note || '').startsWith(POS_NEGATIVE_RESERVATION_PREFIX)
              ? reservation.note
              : 'Adjusted after partial placed item void',
          },
        });
        await tx.inventoryStockReservation.create({
          data: {
            businessId: reservation.businessId,
            orderId: reservation.orderId,
            orderItemId: reservation.orderItemId,
            menuItemId: reservation.menuItemId,
            inventoryItemId: reservation.inventoryItemId,
            locationId: reservation.locationId,
            unitId: reservation.unitId,
            quantity: releaseQuantity,
            unit: reservation.unit,
            status: InventoryReservationStatus.RELEASED,
            releasedAt: new Date(),
            note: 'Released quantity after partial placed item void before final invoice',
          },
        });
      }
    }
  }
}

/**
 * Consumes the physical inventory for commercially cancelled served dishes.
 * This is intentionally separate from the FINAL_TAX_INVOICE path: these
 * quantities are no longer chargeable, yet were genuinely prepared/served.
 * The same transaction records consumed reservations, stock movements,
 * released (unserved) reservations, and a canonical consumption document.
 * No stock is returned and the final invoice does not deduct this stock twice.
 */
export async function consumeServedCancellationReservationsCanonical(
  tx: InventoryDb,
  businessId: string,
  orderId: string,
  userId: string,
  requestId: string,
  changes: Array<{
    orderItemId: string;
    originalQuantity: number;
    servedQuantity: number;
    unservedQuantity: number;
  }>,
  context: 'POS_SERVED' | 'ROOM_PREPARED' = 'POS_SERVED',
  preparedOutletId?: string,
) {
  const preparedRoom = context === 'ROOM_PREPARED';
  const referenceType = preparedRoom ? 'ROOM_PREPARED_CANCELLATION' : 'POS_SERVED_CANCELLATION';
  const idempotencyKey = `${preparedRoom ? 'ROOM_PREPARED_CANCEL' : 'POS_SERVED_CANCEL'}:${orderId}:${requestId}`;
  if (preparedRoom && (!preparedOutletId || !requestId || !changes.length || changes.some(c => c.servedQuantity !== c.originalQuantity || c.unservedQuantity !== 0))) {
    throw new BadRequestException('Prepared room correction must consume every reserved unit.');
  }
  const previous = await tx.inventoryStockDocument.findFirst({
    where: { businessId, idempotencyKey },
    select: { status: true },
  });
  if (previous) {
    if (previous.status === InventoryStockDocumentStatus.POSTED) {
      return { duplicate: true };
    }
    throw new ConflictException('Served cancellation inventory document requires review.');
  }

  type ReservationAllocation = {
    reservation: InventoryStockReservation;
    consumed: Prisma.Decimal;
    released: Prisma.Decimal;
    kept: Prisma.Decimal;
  };
  const allocations: ReservationAllocation[] = [];
  for (const change of changes) {
    if (!Number.isSafeInteger(change.originalQuantity) || change.originalQuantity <= 0 ||
        !Number.isSafeInteger(change.servedQuantity) || change.servedQuantity <= 0 ||
        change.unservedQuantity < 0 ||
        change.servedQuantity + change.unservedQuantity > change.originalQuantity) {
      throw new BadRequestException('Invalid served cancellation inventory quantity.');
    }
    const reservations = await tx.inventoryStockReservation.findMany({
      where: { businessId, orderId, orderItemId: change.orderItemId, status: InventoryReservationStatus.DRAFT },
      orderBy: { createdAt: 'asc' },
    });
    for (const reservation of reservations) {
      if (!reservation.locationId) {
        throw new BadRequestException('Canonical reservation location is missing for served cancellation.');
      }
      const original = qty(reservation.quantity);
      const servedRatio = new Prisma.Decimal(change.servedQuantity).div(change.originalQuantity);
      const unservedRatio = new Prisma.Decimal(change.unservedQuantity).div(change.originalQuantity);
      const consumed = qty(original.mul(servedRatio));
      const released = Prisma.Decimal.min(qty(original.minus(consumed)), qty(original.mul(unservedRatio)));
      const kept = qty(original.minus(consumed).minus(released));
      if (consumed.lte(EPSILON) && released.lte(EPSILON)) continue;
      allocations.push({ reservation, consumed, released, kept });
    }
  }

  // Non-inventory menu items may have no recipe reservations. Preserve the
  // commercial cancellation and service audit without manufacturing stock.
  if (allocations.length === 0) return { duplicate: false, movementCount: 0 };

  const grouped = new Map<string, {
    itemId: string;
    locationId: string;
    unitId: string | null;
    quantity: Prisma.Decimal;
    allocations: ReservationAllocation[];
  }>();
  for (const allocation of allocations) {
    if (allocation.consumed.lte(EPSILON)) continue;
    const reservation = allocation.reservation;
    const locationId = reservation.locationId!;
    const key = `${reservation.inventoryItemId}:${locationId}`;
    const group = grouped.get(key);
    grouped.set(key, {
      itemId: reservation.inventoryItemId,
      locationId,
      unitId: reservation.unitId || group?.unitId || null,
      quantity: qty((group?.quantity || new Prisma.Decimal(0)).plus(allocation.consumed)),
      allocations: [...(group?.allocations || []), allocation],
    });
  }
  if (!grouped.size) {
    throw new ConflictException('Served cancellation reservations were too small to account for stock.');
  }

  const documentNo = await nextDocumentNumber(tx, businessId, InventoryStockDocumentType.CONSUMPTION);
  const document = await tx.inventoryStockDocument.create({
    data: {
      businessId, documentNo, documentType: InventoryStockDocumentType.CONSUMPTION,
      ...(preparedRoom ? { outletId: preparedOutletId } : {}),
      status: InventoryStockDocumentStatus.APPROVED,
      referenceType, referenceId: orderId,
      idempotencyKey,
      reason: preparedRoom ? 'Fully prepared room order commercially cancelled' : 'Prepared/served item commercially cancelled',
      note: `${preparedRoom ? 'Prepared room order' : 'Served-item'} cancellation for order ${orderId}; request ${requestId}`,
      createdByUserId: userId, approvedByUserId: userId,
      submittedByUserId: userId, createdByName: userId,
      submittedAt: new Date(), approvedAt: new Date(),
    },
  });

  // Release unserved portions first; the served portions remain reserved
  // until their canonical consumption movement is written below.
  for (const allocation of allocations) {
    if (allocation.released.gt(EPSILON)) {
      await releaseBalanceReservation(tx, {
        businessId,
        itemId: allocation.reservation.inventoryItemId,
        locationId: allocation.reservation.locationId!,
        quantity: allocation.released,
        context: 'unserved portion of commercially cancelled order item',
      });
    }
  }

  let lineNo = 1;
  for (const group of grouped.values()) {
    const item = await requireCanonicalItem(tx, businessId, group.itemId);
    const line = await tx.inventoryStockDocumentLine.create({
      data: {
        businessId, documentId: document.id, lineNo: lineNo++, itemId: group.itemId,
        sourceLocationId: group.locationId, sourceQuantity: group.quantity,
        sourceUnitId: group.unitId || item.stockUnitId,
        stockQuantity: group.quantity, stockUnitId: item.stockUnitId,
        unitCost: 0, totalCost: 0,
        note: `${preparedRoom ? 'Prepared room' : 'Served'} cancellation for order ${orderId}`,
      },
    });
    const balance = await requireBalance(tx, businessId, group.itemId, group.locationId);
    const onHand = qty(balance.quantityOnHand);
    const reserved = qty(balance.quantityReserved);
    if (group.quantity.gt(reserved.plus(EPSILON))) {
      throw new ConflictException('Inventory reservation changed before served cancellation. Refresh and retry.');
    }
    if (group.quantity.gt(onHand.plus(EPSILON))) {
      const authorizedNegative = !item.batchTracking && !item.expiryTracking &&
        group.allocations.some((allocation) =>
          String(allocation.reservation.note || '').startsWith(POS_NEGATIVE_RESERVATION_PREFIX));
      if (!authorizedNegative) {
        throw new BadRequestException(`Not enough stock to account for served cancellation for ${item.name}.`);
      }
    }

    let unitCost = money(balance.averageUnitCost);
    let value = total(group.quantity, unitCost);
    let batchId: string | null = null;
    let batchAllocations: BatchAllocation[] = [];
    let nextAverageUnitCost = money(balance.averageUnitCost);
    if (item.batchTracking) {
      batchAllocations = await deductBatches(tx, {
        businessId, itemId: item.id, locationId: group.locationId,
        quantity: group.quantity,
        context: `served item cancellation for ${item.name}`,
        allowExpired: false, requireKnownExpiry: Boolean(item.expiryTracking),
      });
      const cost = allocationCost(batchAllocations);
      unitCost = cost.unitCost;
      value = cost.totalCost;
      batchId = batchAllocations.length === 1 ? batchAllocations[0].batchId : null;
      nextAverageUnitCost = await remainingBatchAverageUnitCost(tx, businessId, item.id, group.locationId);
    } else {
      unitCost = requirePositiveInventoryUnitCost(balance.averageUnitCost, `Served cancellation for ${item.name}`);
      value = total(group.quantity, unitCost);
    }
    const stockAfter = qty(onHand.minus(group.quantity));
    await setBalanceOptimistic(tx, {
      businessId, itemId: item.id, locationId: group.locationId,
      expectedVersion: balance.version, expectedOnHand: balance.quantityOnHand,
      expectedReserved: balance.quantityReserved,
      nextOnHand: stockAfter, nextReserved: qty(reserved.minus(group.quantity)),
      nextAverageUnitCost, lastMovementAt: new Date(),
      context: 'POS served cancellation consumption',
    });
    const movement = await createMovement(tx, {
      businessId, itemId: item.id, locationId: group.locationId,
      documentLineId: line.id, batchId,
      sourceUnitId: group.unitId || item.stockUnitId, stockUnitId: item.stockUnitId,
      actionType: preparedRoom ? 'ROOM_PREPARED_CANCEL_CONSUMPTION' : 'SERVED_CANCEL_CONSUMPTION',
      movementKind: InventoryStockMovementKind.CONSUMPTION,
      quantity: group.quantity, sourceQuantity: group.quantity,
      unitCost, totalCost: value, stockBefore: onHand, stockAfter,
      referenceType, referenceId: orderId,
      performedByUserId: userId,
      note: preparedRoom ? `Fully prepared and commercially cancelled; room order ${orderId}` : `Previously served but commercially cancelled; order ${orderId}`,
      allocations: batchAllocations,
    });
    await tx.inventoryStockDocumentLine.update({
      where: { id: line.id }, data: { unitCost, totalCost: value },
    });
    for (const allocation of group.allocations) {
      // Keep the original active reservation when a partial quantity remains.
      // Consumed lines are independent and never selected by final invoicing.
      await tx.inventoryStockReservation.create({
        data: {
          businessId, orderId,
          orderItemId: allocation.reservation.orderItemId,
          menuItemId: allocation.reservation.menuItemId,
          inventoryItemId: allocation.reservation.inventoryItemId,
          locationId: allocation.reservation.locationId,
          unitId: allocation.reservation.unitId,
          quantity: allocation.consumed, unit: allocation.reservation.unit,
          status: InventoryReservationStatus.CONSUMED,
          consumedMovementId: movement.id, consumedAt: new Date(),
          note: preparedRoom ? 'Consumed for prepared room cancellation; no guest charge' : 'Consumed for served item cancellation; not charged on final invoice',
        },
      });
    }
    await refreshLegacyItemProjection(tx, businessId, item.id);
  }

  for (const allocation of allocations) {
    const reservation = allocation.reservation;
    if (allocation.released.gt(EPSILON)) {
      await tx.inventoryStockReservation.create({
        data: {
          businessId, orderId, orderItemId: reservation.orderItemId,
          menuItemId: reservation.menuItemId, inventoryItemId: reservation.inventoryItemId,
          locationId: reservation.locationId, unitId: reservation.unitId,
          quantity: allocation.released, unit: reservation.unit,
          status: InventoryReservationStatus.RELEASED, releasedAt: new Date(),
          note: 'Unserved cancelled quantity released without stock consumption',
        },
      });
    }
    if (allocation.kept.gt(EPSILON)) {
      await tx.inventoryStockReservation.update({
        where: { id: reservation.id },
        data: { quantity: allocation.kept, note: reservation.note },
      });
    } else {
      await tx.inventoryStockReservation.update({
        where: { id: reservation.id },
        data: { status: InventoryReservationStatus.RELEASED, quantity: new Prisma.Decimal(0),
          releasedAt: new Date(), note: preparedRoom ? 'Superseded by prepared room cancellation consumption' : 'Superseded by served cancellation consumption/release split' },
      });
    }
  }

  await tx.inventoryStockDocument.update({
    where: { id: document.id },
    data: { status: InventoryStockDocumentStatus.POSTED, postedAt: new Date(),
      postedByUserId: userId, postedByName: userId, version: { increment: 1 } },
  });
  await ensureInventoryFinanceHandoffTx(
    tx, businessId, document.id, InventoryStockDocumentType.CONSUMPTION,
    referenceType,
  );
  await audit(tx, {
    businessId, entityType: 'InventoryStockDocument', entityId: document.id,
    action: preparedRoom ? 'POSTED_ROOM_PREPARED_CANCELLATION_CONSUMPTION' : 'POSTED_SERVED_CANCELLATION_CONSUMPTION', actor: { userId },
    metadata: { orderId, requestId, movementCount: grouped.size, documentNo } as Prisma.InputJsonValue,
  });
  return { duplicate: false, movementCount: grouped.size, documentId: document.id };
}

export async function consumeInventoryReservationsForFinalInvoiceCanonical(
  tx: InventoryDb,
  businessId: string,
  orderId: string,
  invoiceId: string,
  userId: string,
) {
  const reservations = await tx.inventoryStockReservation.findMany({
    where: {
      businessId,
      orderId,
      status: InventoryReservationStatus.DRAFT,
    },
    orderBy: { createdAt: 'asc' },
  });
  if (!reservations.length) {
    return { consumed: false, movementCount: 0 };
  }

  const idempotencyKey = `FINAL_TAX_INVOICE:${invoiceId}:INVENTORY`;
  const existingDocument = await tx.inventoryStockDocument.findFirst({
    where: { businessId, idempotencyKey },
    select: { id: true, status: true },
  });
  if (existingDocument) {
    if (
      existingDocument.status === InventoryStockDocumentStatus.POSTED ||
      existingDocument.status === InventoryStockDocumentStatus.REVERSED
    ) {
      return { consumed: false, movementCount: 0 };
    }
    throw new ConflictException(
      'Inventory consumption document already exists but is not posted.',
    );
  }

  const grouped = new Map<
    string,
    {
      itemId: string;
      locationId: string;
      unitId: string | null;
      quantity: Prisma.Decimal;
      reservationIds: string[];
    }
  >();

  for (const reservation of reservations) {
    if (!reservation.locationId) {
      throw new BadRequestException({
        code: 'INVENTORY_RESERVATION_LOCATION_REQUIRED',
        message: 'Reserved inventory is missing a canonical stock location.',
      });
    }
    const key = `${reservation.inventoryItemId}:${reservation.locationId}`;
    const current = grouped.get(key);
    grouped.set(key, {
      itemId: reservation.inventoryItemId,
      locationId: reservation.locationId,
      unitId: reservation.unitId || current?.unitId || null,
      quantity: qty(current?.quantity || 0).plus(
        qty(reservation.quantity),
      ),
      reservationIds: [
        ...(current?.reservationIds || []),
        reservation.id,
      ],
    });
  }

  const documentNo = await nextDocumentNumber(
    tx,
    businessId,
    InventoryStockDocumentType.CONSUMPTION,
  );
  const document = await tx.inventoryStockDocument.create({
    data: {
      businessId,
      documentNo,
      documentType: InventoryStockDocumentType.CONSUMPTION,
      status: InventoryStockDocumentStatus.APPROVED,
      referenceType: 'FINAL_TAX_INVOICE',
      referenceId: invoiceId,
      idempotencyKey,
      reason: 'Final tax invoice recipe consumption',
      note: `Canonical inventory consumption for order ${orderId}`,
      createdByUserId: userId,
      approvedByUserId: userId,
      submittedByUserId: userId,
      createdByName: userId,
      submittedAt: new Date(),
      approvedAt: new Date(),
    },
  });

  let lineNo = 1;
  for (const group of grouped.values()) {
    const item = await requireCanonicalItem(tx, businessId, group.itemId);
    const line = await tx.inventoryStockDocumentLine.create({
      data: {
        businessId,
        documentId: document.id,
        lineNo: lineNo++,
        itemId: item.id,
        sourceLocationId: group.locationId,
        sourceQuantity: group.quantity,
        sourceUnitId: group.unitId || item.stockUnitId,
        stockQuantity: group.quantity,
        stockUnitId: item.stockUnitId,
        unitCost: 0,
        totalCost: 0,
        note: `Order ${orderId}`,
      },
    });

    const balance = await requireBalance(
      tx,
      businessId,
      item.id,
      group.locationId,
    );
    const onHand = qty(balance.quantityOnHand);
    const reserved = qty(balance.quantityReserved);
    if (group.quantity.gt(onHand.plus(EPSILON))) {
      // The existing consumption pipeline remains unchanged. The only
      // exception is stock committed by a prior, permission-checked POS
      // negative reservation on this exact business/item/store stock key.
      // Check persisted evidence, not a client-supplied invoice override.
      const authorizedReservation = !item.batchTracking && !item.expiryTracking
        ? await tx.inventoryStockReservation.findFirst({
            where: {
              businessId,
              // Authorization must belong to a reservation being consumed
              // for THIS invoice, not a prior order in the same store.
              id: { in: group.reservationIds },
              inventoryItemId: item.id,
              locationId: group.locationId,
              status: InventoryReservationStatus.DRAFT,
              note: { startsWith: POS_NEGATIVE_RESERVATION_PREFIX },
            },
            select: { id: true },
          })
        : null;
      if (!authorizedReservation) {
        throw new BadRequestException(
          `Not enough stock to complete final invoice for ${item.name}. Required ${group.quantity.toString()}, available ${onHand.toString()}.`,
        );
      }
    }
    if (group.quantity.gt(reserved.plus(EPSILON))) {
      throw new ConflictException(
        `Inventory reservation balance changed for ${item.name}. Refresh and retry finalization.`,
      );
    }

    let unitCost = money(balance.averageUnitCost);
    let value = total(group.quantity, unitCost);
    let allocations: BatchAllocation[] = [];
    let batchId: string | null = null;
    let nextAverageUnitCost = money(balance.averageUnitCost);

    if (item.batchTracking) {
      allocations = await deductBatches(tx, {
        businessId,
        itemId: item.id,
        locationId: group.locationId,
        quantity: group.quantity,
        context: `final invoice ${invoiceId} consumption for ${item.name}`,
        allowExpired: false,
        requireKnownExpiry: Boolean(item.expiryTracking),
      });
      const allocation = allocationCost(allocations);
      unitCost = allocation.unitCost;
      value = allocation.totalCost;
      batchId = allocations.length === 1 ? allocations[0].batchId : null;
      nextAverageUnitCost = await remainingBatchAverageUnitCost(
        tx,
        businessId,
        item.id,
        group.locationId,
      );
    } else {
      unitCost = requirePositiveInventoryUnitCost(
        balance.averageUnitCost,
        `Final invoice consumption for ${item.name}`,
      );
      value = total(group.quantity, unitCost);
    }

    const stockAfter = qty(onHand.minus(group.quantity));
    const reservedAfter = qty(reserved.minus(group.quantity));

    await setBalanceOptimistic(tx, {
      businessId,
      itemId: item.id,
      locationId: group.locationId,
      expectedVersion: balance.version,
      expectedOnHand: balance.quantityOnHand,
      expectedReserved: balance.quantityReserved,
      nextOnHand: stockAfter,
      nextReserved: reservedAfter,
      nextAverageUnitCost,
      lastMovementAt: new Date(),
      context: `final invoice ${invoiceId}`,
    });

    const movement = await createMovement(tx, {
      businessId,
      itemId: item.id,
      locationId: group.locationId,
      documentLineId: line.id,
      batchId,
      sourceUnitId: group.unitId || item.stockUnitId,
      stockUnitId: item.stockUnitId,
      actionType: 'SALE_CONSUMPTION',
      movementKind: InventoryStockMovementKind.CONSUMPTION,
      quantity: group.quantity,
      sourceQuantity: group.quantity,
      unitCost,
      totalCost: value,
      stockBefore: onHand,
      stockAfter,
      referenceType: 'FINAL_TAX_INVOICE_RECIPE_CONSUMPTION',
      referenceId: invoiceId,
      performedByUserId: userId,
      note: `Stock deducted for final tax invoice. Order ID: ${orderId}`,
      allocations,
    });

    await tx.inventoryStockDocumentLine.update({
      where: { id: line.id },
      data: { unitCost, totalCost: value },
    });

    await tx.inventoryStockReservation.updateMany({
      where: { id: { in: group.reservationIds } },
      data: {
        status: InventoryReservationStatus.CONSUMED,
        consumedMovementId: movement.id,
        consumedAt: new Date(),
      },
    });
    // Keep authorization provenance on negative reservations. Normal
    // reservations retain the existing consumed note for operator clarity.
    await tx.inventoryStockReservation.updateMany({
      where: {
        id: { in: group.reservationIds },
        NOT: { note: { startsWith: POS_NEGATIVE_RESERVATION_PREFIX } },
      },
      data: {
        note: 'Consumed after final tax invoice generation using canonical stock authority',
      },
    });

    await refreshLegacyItemProjection(tx, businessId, item.id);
  }

  await tx.inventoryStockDocument.update({
    where: { id: document.id },
    data: {
      status: InventoryStockDocumentStatus.POSTED,
      postedAt: new Date(),
      postedByUserId: userId,
      postedByName: userId,
      version: { increment: 1 },
    },
  });

  await ensureInventoryFinanceHandoffTx(
    tx,
    businessId,
    document.id,
    InventoryStockDocumentType.CONSUMPTION,
    'FINAL_TAX_INVOICE_RECIPE_CONSUMPTION',
  );

  await audit(tx, {
    businessId,
    entityType: 'InventoryStockDocument',
    entityId: document.id,
    action: 'POSTED_FROM_FINAL_INVOICE',
    actor: { userId },
    metadata: {
      orderId,
      invoiceId,
      documentNo,
      reservationCount: reservations.length,
      movementCount: grouped.size,
    } as Prisma.InputJsonValue,
  });

  // Capture prospective sealed-product provenance in the same original sale transaction.
  // The evidence hook cannot create any new stock or Finance effects.
  await captureSealedFulfillment(tx, businessId, orderId, invoiceId, document.id, userId);
  return {
    consumed: true,
    movementCount: grouped.size,
  };
}

function documentPermission(type: InventoryStockDocumentType) {
  switch (type) {
    case InventoryStockDocumentType.OPENING_STOCK:
    case InventoryStockDocumentType.RECEIPT:
      return 'inventory.stockIn.create';
    case InventoryStockDocumentType.ISSUE:
    case InventoryStockDocumentType.CONSUMPTION:
    case InventoryStockDocumentType.RETURN_TO_SUPPLIER:
      return 'inventory.stockOut.create';
    case InventoryStockDocumentType.WASTAGE:
      return 'inventory.wastage.create';
    case InventoryStockDocumentType.TRANSFER:
      return 'inventory.transfer.create';
    case InventoryStockDocumentType.ADJUSTMENT:
    case InventoryStockDocumentType.STOCK_COUNT_VARIANCE:
      return 'inventory.adjustment.create';
    case InventoryStockDocumentType.REVERSAL:
      return 'inventory.reversal.create';
    default:
      return 'inventory.view';
  }
}


async function reverseDocumentTx(
  tx: InventoryDb,
  businessId: string,
  id: string,
  action: InventoryDocumentActionDto,
  actor: InventoryActor,
) {
  const reason = clean(action.reason, 500);
  if (!reason) throw new BadRequestException('Reversal reason is required.');
      const original = await tx.inventoryStockDocument.findFirst({
        where: { id, businessId },
        include: {
          lines: {
            include: {
              postedMovements: {
                include: {
                  batchAllocations: true,
                },
                orderBy: { createdAt: 'desc' },
              },
            },
            orderBy: { lineNo: 'asc' },
          },
          reversalDocument: true,
          financeHandoff: true,
        },
      });
      if (!original) throw new NotFoundException('Inventory document not found.');
      await assertFiscalConsumptionReversalAllowed(tx, businessId, original);
      if (original.status !== InventoryStockDocumentStatus.POSTED) {
        throw new BadRequestException('Only posted documents can be reversed.');
      }
      if (original.reversalDocument) {
        return original.reversalDocument;
      }
      if (action.version !== undefined && action.version !== original.version) {
        throw new ConflictException('Inventory document changed. Refresh and retry.');
      }

      if (
        original.financeHandoff &&
        original.financeHandoff.status !== InventoryFinanceHandoffStatus.POSTED
      ) {
        throw new ConflictException({
          code: 'INVENTORY_FINANCE_HANDOFF_NOT_POSTED',
          message:
            'Inventory Finance posting must be completed before this valued inventory document can be reversed.',
          financeHandoffStatus: original.financeHandoff.status,
        } as any);
      }

      const reversalNo = await nextDocumentNumber(
        tx,
        businessId,
        InventoryStockDocumentType.REVERSAL,
      );
      const reversal = await tx.inventoryStockDocument.create({
        data: {
          businessId,
          outletId: original.outletId,
          documentNo: reversalNo,
          documentType: InventoryStockDocumentType.REVERSAL,
          status: InventoryStockDocumentStatus.POSTED,
          sourceLocationId: original.destinationLocationId,
          destinationLocationId: original.sourceLocationId,
          documentDate: new Date(),
          referenceType: 'INVENTORY_DOCUMENT_REVERSAL',
          referenceId: original.id,
          reason,
          note: `Reversal of ${original.documentNo}`,
          createdByUserId: actorId(actor),
          approvedByUserId: actorId(actor),
          postedByUserId: actorId(actor),
          createdByName: actorName(actor),
          postedByName: actorName(actor),
          submittedAt: new Date(),
          approvedAt: new Date(),
          postedAt: new Date(),
          reversalOfDocumentId: original.id,
        },
      });

      const affectedItems = new Set<string>();
      let lineNo = 1;

      for (const originalLine of original.lines) {
        const reversalLine = await tx.inventoryStockDocumentLine.create({
          data: {
            businessId,
            documentId: reversal.id,
            lineNo: lineNo++,
            itemId: originalLine.itemId,
            sourceLocationId: originalLine.destinationLocationId,
            destinationLocationId: originalLine.sourceLocationId,
            sourceQuantity: originalLine.sourceQuantity,
            sourceUnitId: originalLine.sourceUnitId,
            stockQuantity: originalLine.stockQuantity,
            stockUnitId: originalLine.stockUnitId,
            unitCost: originalLine.unitCost,
            totalCost: new Prisma.Decimal(originalLine.totalCost).negated(),
            batchNo: originalLine.batchNo,
            expiryDate: originalLine.expiryDate,
            reasonId: originalLine.reasonId,
            note: `Reversal of line ${originalLine.lineNo}`,
          },
        });

        for (const movement of originalLine.postedMovements) {
          if (movement.movementKind === InventoryStockMovementKind.REVERSAL) {
            continue;
          }
          const inboundKinds = new Set<InventoryStockMovementKind>([
            InventoryStockMovementKind.OPENING_STOCK,
            InventoryStockMovementKind.RECEIPT,
            InventoryStockMovementKind.TRANSFER_IN,
            InventoryStockMovementKind.ADJUSTMENT_IN,
            InventoryStockMovementKind.STOCK_COUNT_VARIANCE_IN,
          ]);
          const wasInbound =
            movement.movementKind &&
            inboundKinds.has(movement.movementKind);
          const locationId = movement.locationId;
          if (!locationId) {
            throw new BadRequestException(
              'Original posted movement has no canonical location and cannot be reversed automatically.',
            );
          }
          const balance = await requireBalance(
            tx,
            businessId,
            movement.itemId,
            locationId,
          );
          const before = qty(balance.quantityOnHand);
          const quantity = qty(movement.quantity);
          const after = wasInbound
            ? qty(before.minus(quantity))
            : qty(before.plus(quantity));

          if (wasInbound && after.lt(0)) {
            throw new BadRequestException(
              'Cannot reverse this receipt because some received stock has already been consumed or transferred.',
            );
          }

          const reversalAllocations: BatchAllocation[] = [];
          for (const allocation of movement.batchAllocations) {
            const batch = await tx.inventoryStockBatch.findUnique({
              where: { id: allocation.batchId },
            });
            if (!batch) {
              throw new BadRequestException(
                'Original batch evidence is missing and cannot be reversed.',
              );
            }
            const allocationQuantity = qty(allocation.quantity);
            const nextBatch = wasInbound
              ? qty(qty(batch.quantityRemaining).minus(allocationQuantity))
              : qty(qty(batch.quantityRemaining).plus(allocationQuantity));
            if (nextBatch.lt(0)) {
              throw new BadRequestException(
                'Cannot reverse this inbound batch because downstream stock has already used it.',
              );
            }
            const changed = await tx.inventoryStockBatch.updateMany({
              where: {
                id: batch.id,
                quantityRemaining: batch.quantityRemaining,
              },
              data: { quantityRemaining: nextBatch },
            });
            if (changed.count !== 1) {
              throw new ConflictException(
                'Inventory batch changed during reversal. Refresh and retry.',
              );
            }
            reversalAllocations.push({
              batchId: batch.id,
              quantity: allocationQuantity,
              unitCost: money(allocation.unitCost),
              totalCost: total(allocationQuantity, allocation.unitCost),
              batchNo: batch.batchNo,
              expiryDate: batch.expiryDate,
            });
          }

          let nextAverageUnitCost = money(balance.averageUnitCost);
          if (reversalAllocations.length) {
            nextAverageUnitCost = await remainingBatchAverageUnitCost(
              tx,
              businessId,
              movement.itemId,
              locationId,
            );
          } else if (wasInbound) {
            if (after.lte(EPSILON)) {
              nextAverageUnitCost = new Prisma.Decimal(0);
            } else {
              const currentValue = total(before, balance.averageUnitCost);
              const removedValue = new Prisma.Decimal(movement.totalCost);
              const remainingValue = currentValue.minus(removedValue);
              nextAverageUnitCost = remainingValue.gt(0)
                ? money(remainingValue.div(after))
                : money(balance.averageUnitCost);
            }
          } else {
            nextAverageUnitCost = weightedAverageInventoryUnitCost({
              currentQuantity: before,
              currentUnitCost: balance.averageUnitCost,
              incomingQuantity: quantity,
              incomingUnitCost: movement.unitCost,
            });
          }

          await setBalanceOptimistic(tx, {
            businessId,
            itemId: movement.itemId,
            locationId,
            expectedVersion: balance.version,
            expectedOnHand: balance.quantityOnHand,
            expectedReserved: balance.quantityReserved,
            nextOnHand: after,
            nextAverageUnitCost,
            lastMovementAt: new Date(),
            context: `reversal of ${original.documentNo}`,
          });

          await createMovement(tx, {
            businessId,
            itemId: movement.itemId,
            locationId,
            documentLineId: reversalLine.id,
            batchId:
              reversalAllocations.length === 1
                ? reversalAllocations[0].batchId
                : null,
            sourceUnitId: movement.sourceUnitId,
            stockUnitId: movement.stockUnitId,
            actionType: `REVERSAL_${movement.actionType}`,
            movementKind: InventoryStockMovementKind.REVERSAL,
            quantity,
            sourceQuantity: movement.sourceQuantity || quantity,
            unitCost: money(movement.unitCost),
            totalCost: new Prisma.Decimal(movement.totalCost).negated(),
            stockBefore: before,
            stockAfter: after,
            reasonId: movement.reasonId,
            note: reason,
            referenceType: 'INVENTORY_DOCUMENT_REVERSAL',
            referenceId: original.id,
            performedByUserId: actorId(actor),
            reversalOfMovementId: movement.id,
            allocations: reversalAllocations,
          });
          affectedItems.add(movement.itemId);
        }
      }

      for (const itemId of affectedItems) {
        await refreshLegacyItemProjection(tx, businessId, itemId);
      }

      const originalChanged = await tx.inventoryStockDocument.updateMany({
        where: {
          id: original.id,
          businessId,
          status: InventoryStockDocumentStatus.POSTED,
          version: original.version,
        },
        data: {
          status: InventoryStockDocumentStatus.REVERSED,
          version: { increment: 1 },
        },
      });
      if (originalChanged.count !== 1) {
        throw new ConflictException(
          'Original inventory document changed during reversal.',
        );
      }

      await audit(tx, {
        businessId,
        entityType: 'InventoryStockDocument',
        entityId: original.id,
        action: 'REVERSED',
        reason,
        actor,
        metadata: {
          reversalDocumentId: reversal.id,
          reversalDocumentNo: reversal.documentNo,
        } as Prisma.InputJsonValue,
      });

      if (original.financeHandoff) {
        await ensureInventoryFinanceHandoffTx(
          tx,
          businessId,
          reversal.id,
          InventoryStockDocumentType.REVERSAL,
          null,
          original.financeHandoff.eventType,
        );
      }

      return tx.inventoryStockDocument.findUnique({
        where: { id: reversal.id },
        include: {
          lines: {
            include: {
              postedMovements: {
                include: {
                  batchAllocations: true,
                },
              },
            },
          },
        },
      });
}

@Injectable()
export class InventoryAuthorityService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly subscriptionPolicy: SubscriptionPolicyService,
    private readonly staffPermissionService: StaffPermissionService,
    private readonly financeBridge: FinanceOperationalBridgeService,
    private readonly financeGateway?: AccountingEventGateway,
    private readonly financePosting?: FinancePostingService,
  ) {}

  // P4D-R2B-R1: observation-only reconciliation, never a stock posting route.
  async salesReturnDisposition(businessId: string, outletId: string, actor: InventoryActor, returnId: string) {
    return this.prisma.$transaction(tx => readSalesReturnDisposition(tx, this.subscriptionPolicy, businessId, outletId, actor.userId || '', returnId));
  }

  async recordSalesReturnDisposition(businessId: string, outletId: string, actor: InventoryActor, returnId: string, body: unknown) {
    return this.prisma.$transaction(tx => recordSalesReturnDisposition(tx, this.subscriptionPolicy, businessId, outletId, actor.userId || '', returnId, body));
  }

  async declareSealedMerchandise(businessId: string, outletId: string, actor: InventoryActor, menuItemId: string, body: unknown) {
    return this.prisma.$transaction(tx => declareSealedMerchandise(tx, this.subscriptionPolicy, businessId, outletId, actor.userId || '', menuItemId, body));
  }

  async restoreInspectedSalesReturn(businessId:string,outletId:string,actor:InventoryActor,returnId:string,body:unknown) {
    if(!this.financeGateway || !this.financePosting) throw new ConflictException('Canonical Finance return contract unavailable.');
    const gateway=this.financeGateway, finance=this.financePosting;
    return this.prisma.$transaction(tx=>restoreInspectedSalesReturn(tx,this.subscriptionPolicy,{businessId,outletId,userId:actor.userId||'',returnId},body,async proof=>{
      await tx.$queryRaw`SELECT id FROM "InventoryItem" WHERE id=${proof.itemId} AND "businessId"=${businessId} FOR SHARE`;
      await tx.$queryRaw`SELECT id FROM "InventoryLocation" WHERE id=${proof.locationId} AND "businessId"=${businessId} FOR SHARE`;
      await tx.$queryRaw`SELECT id FROM "InventoryStockBatch" WHERE id=${proof.batchId} AND "businessId"=${businessId} FOR SHARE`;
      const item=await requireCanonicalItem(tx,businessId,proof.itemId);const location=await requireLocation(tx,businessId,proof.locationId);
      const batch=await tx.inventoryStockBatch.findFirst({where:{id:proof.batchId,businessId,itemId:item.id,locationId:location.id}});
      if(location.outletId!==outletId || location.isTrashed || location.scope!=='OUTLET' || item.classification!=='MERCHANDISE' || !item.batchTracking || item.stockUnitId!==proof.stockUnitId || !item.stockUnit || item.stockUnit.dimension!=='COUNT' || !item.stockUnit.isActive || item.stockUnit.isTrashed || item.stockUnit.businessId!==businessId || !batch || batch.batchNo!==proof.batchNo || (batch.expiryDate?.toISOString()??null)!==(proof.expiryDate?.toISOString()??null) || !batch.unitCost.eq(proof.unitCost) || (item.expiryTracking&&!proof.expiryDate) || (proof.expiryDate&&batchIsExpired(proof.expiryDate)))throw new ConflictException('Receiving location, item, historical lot or stock unit requires review.');
      const quantity=qty(proof.quantity), cost=total(quantity,proof.unitCost);
      if(!quantity.eq(proof.quantity)||!cost.eq(quantity.mul(proof.unitCost))||!cost.eq(cost.toDecimalPlaces(2)))throw new ConflictException('Return cannot be valued exactly in historical NPR paisa.');
      const ref='GOVERNED_SALES_RETURN_RESTORATION',now=new Date();const documentNo=await nextDocumentNumber(tx,businessId,InventoryStockDocumentType.RECEIPT);
      const doc=await tx.inventoryStockDocument.create({data:{businessId,outletId,documentNo,documentType:'RECEIPT',status:'APPROVED',destinationLocationId:location.id,documentDate:now,referenceType:ref,referenceId:proof.dispositionId,idempotencyKey:ref+':'+proof.dispositionId,reason:proof.reason,createdByUserId:actor.userId,approvedByUserId:actor.userId,submittedByUserId:actor.userId,createdByName:proof.actorName,submittedAt:now,approvedAt:now}});
      const line=await tx.inventoryStockDocumentLine.create({data:{businessId,documentId:doc.id,lineNo:1,itemId:item.id,destinationLocationId:location.id,sourceQuantity:quantity,sourceUnitId:proof.stockUnitId,stockQuantity:quantity,stockUnitId:proof.stockUnitId,unitCost:proof.unitCost,totalCost:cost,batchNo:proof.batchNo,expiryDate:proof.expiryDate}});
      const received=await postInbound(tx,{businessId,item,locationId:location.id,documentLineId:line.id,documentType:InventoryStockDocumentType.RECEIPT,quantity,sourceQuantity:quantity,sourceUnitId:proof.stockUnitId,unitCost:proof.unitCost,batchNo:proof.batchNo,expiryDate:proof.expiryDate,supplierId:batch.supplierId,referenceType:ref,referenceId:proof.dispositionId,note:proof.reason,actor});
      if(!received.totalCost.eq(cost))throw new ConflictException('Return receipt valuation mismatch.');
      await refreshLegacyItemProjection(tx,businessId,item.id);
      await tx.inventoryStockDocument.update({where:{id:doc.id},data:{status:'POSTED',postedAt:now,postedByUserId:actor.userId,postedByName:proof.actorName,version:{increment:1}}});
      const journal=await finance.postSalesReturnRestorationTx(tx,gateway,businessId,outletId,doc.id,proof.originalDocumentId,{actorUserId:actorId(actor)||undefined,actorName:proof.actorName,reason:proof.reason});
      return {documentId:doc.id,movementId:received.movement.id,...journal};
    }),{timeout:30000,isolationLevel:Prisma.TransactionIsolationLevel.Serializable}).catch(error=>{// Prisma raw SQL row/advisory locks can surface PostgreSQL transaction conflicts as P2010.
      // Only retryable serialization/deadlock SQLSTATEs qualify; unrelated raw failures propagate.
      if (error instanceof Prisma.PrismaClientKnownRequestError && (
        error.code === 'P2034' || error.code === 'P2002' ||
        (error.code === 'P2010' && (error.meta?.code === '40001' || error.meta?.code === '40P01'))
      )) throw new ConflictException('Concurrent inventory reconciliation; retry with the same request ID.');
      throw error;});
  }

  private readonly defaultWorkflowPolicy: InventoryWorkflowPolicy = {
    // Preserve the existing production behavior until an outlet explicitly
    // chooses a more flexible policy.
    independentDocumentApproval: true,
    independentStockCountApproval: true,
  };

  private async workflowPolicy(
    businessId: string,
    outletId?: string | null,
  ): Promise<InventoryWorkflowPolicy> {
    const cleanOutletId = clean(outletId);
    if (!cleanOutletId) return { ...this.defaultWorkflowPolicy };

    const setting = await this.prisma.outletModuleSetting.findUnique({
      where: {
        outletId_moduleKey: {
          outletId: cleanOutletId,
          moduleKey: PlatformModuleKey.OPERATIONS,
        },
      },
      select: { config: true },
    });
    const raw =
      setting?.config &&
      typeof setting.config === 'object' &&
      !Array.isArray(setting.config)
        ? (setting.config as Record<string, unknown>)
        : {};

    return {
      independentDocumentApproval:
        typeof raw.inventoryIndependentDocumentApproval === 'boolean'
          ? raw.inventoryIndependentDocumentApproval
          : this.defaultWorkflowPolicy.independentDocumentApproval,
      independentStockCountApproval:
        typeof raw.inventoryIndependentStockCountApproval === 'boolean'
          ? raw.inventoryIndependentStockCountApproval
          : this.defaultWorkflowPolicy.independentStockCountApproval,
    };
  }

  async workspacePolicy(
    businessId: string,
    outletId?: string | null,
  ) {
    const cleanOutletId = clean(outletId);
    await this.requireOperational(businessId, cleanOutletId || null);
    const policy = await this.workflowPolicy(businessId, cleanOutletId || null);
    return {
      ...policy,
      outletId: cleanOutletId || null,
      source: cleanOutletId ? 'OUTLET' : 'DEFAULT',
      ownerOperatedPreset:
        !policy.independentDocumentApproval &&
        !policy.independentStockCountApproval,
      controlledTeamPreset:
        policy.independentDocumentApproval &&
        policy.independentStockCountApproval,
    };
  }

  async updateWorkflowPolicy(
    businessId: string,
    outletId: string | null | undefined,
    dto: UpdateInventoryWorkflowPolicyDto,
    actor: InventoryActor,
  ) {
    const cleanOutletId = clean(outletId);
    if (!cleanOutletId) {
      throw new BadRequestException(
        'Choose an outlet before changing the Inventory workflow policy.',
      );
    }

    await this.requireOperational(businessId, cleanOutletId);
    await this.requirePermission(
      businessId,
      actor,
      'inventory.store.manage',
      cleanOutletId,
    );

    const outlet = await this.prisma.outlet.findFirst({
      where: {
        id: cleanOutletId,
        businessId,
        status: { not: 'ARCHIVED' },
      },
      select: { id: true },
    });
    if (!outlet) throw new NotFoundException('Outlet not found.');

    const before = await this.prisma.outletModuleSetting.findUnique({
      where: {
        outletId_moduleKey: {
          outletId: cleanOutletId,
          moduleKey: PlatformModuleKey.OPERATIONS,
        },
      },
      select: { id: true, config: true, isEnabled: true },
    });
    const previousConfig =
      before?.config &&
      typeof before.config === 'object' &&
      !Array.isArray(before.config)
        ? (before.config as Record<string, unknown>)
        : {};
    const nextConfig: Record<string, unknown> = { ...previousConfig };

    if (dto.independentDocumentApproval !== undefined) {
      nextConfig.inventoryIndependentDocumentApproval = Boolean(
        dto.independentDocumentApproval,
      );
    }
    if (dto.independentStockCountApproval !== undefined) {
      nextConfig.inventoryIndependentStockCountApproval = Boolean(
        dto.independentStockCountApproval,
      );
    }

    await this.prisma.$transaction(async (tx) => {
      const setting = await tx.outletModuleSetting.upsert({
        where: {
          outletId_moduleKey: {
            outletId: cleanOutletId,
            moduleKey: PlatformModuleKey.OPERATIONS,
          },
        },
        update: {
          config: nextConfig as Prisma.InputJsonValue,
          updatedByUserId: actorId(actor),
        },
        create: {
          businessId,
          outletId: cleanOutletId,
          moduleKey: PlatformModuleKey.OPERATIONS,
          config: nextConfig as Prisma.InputJsonValue,
          isEnabled: true,
          updatedByUserId: actorId(actor),
        },
      });

      await audit(tx, {
        businessId,
        outletId: cleanOutletId,
        entityType: 'InventoryWorkflowPolicy',
        entityId: setting.id,
        action: 'UPDATED',
        reason: dto.reason,
        actor,
        before: (before?.config || {}) as Prisma.InputJsonValue,
        after: nextConfig as Prisma.InputJsonValue,
        metadata: {
          independentDocumentApproval:
            nextConfig.inventoryIndependentDocumentApproval ??
            this.defaultWorkflowPolicy.independentDocumentApproval,
          independentStockCountApproval:
            nextConfig.inventoryIndependentStockCountApproval ??
            this.defaultWorkflowPolicy.independentStockCountApproval,
        } as Prisma.InputJsonValue,
      });
    });

    return this.workspacePolicy(businessId, cleanOutletId);
  }

  private async requirePermission(
    businessId: string,
    actor: InventoryActor,
    permission: string,
    outletId?: string | null,
  ) {
    const userId = actorId(actor);
    if (!userId) {
      throw new ForbiddenException('Authenticated inventory actor required.');
    }
    await this.staffPermissionService.require(
      {
        userId,
        businessId,
        role: actor.role || undefined,
      },
      permission,
      businessId,
      outletId || null,
    );
  }

  private async requireDocumentPermission(
    businessId: string,
    id: string,
    actor: InventoryActor,
  ) {
    const document = await this.prisma.inventoryStockDocument.findFirst({
      where: { id, businessId },
      select: {
        documentType: true,
        outletId: true,
        sourceLocation: { select: { outletId: true } },
        destinationLocation: { select: { outletId: true } },
        lines: {
          select: {
            sourceLocation: { select: { outletId: true } },
            destinationLocation: { select: { outletId: true } },
          },
        },
      },
    });
    if (!document) throw new NotFoundException('Inventory document not found.');

    const permission = documentPermission(document.documentType);
    const outletIds = new Set<string>();
    if (document.outletId) outletIds.add(document.outletId);
    if (document.sourceLocation?.outletId) outletIds.add(document.sourceLocation.outletId);
    if (document.destinationLocation?.outletId) outletIds.add(document.destinationLocation.outletId);
    for (const line of document.lines) {
      if (line.sourceLocation?.outletId) outletIds.add(line.sourceLocation.outletId);
      if (line.destinationLocation?.outletId) outletIds.add(line.destinationLocation.outletId);
    }

    if (!outletIds.size) {
      await this.requirePermission(businessId, actor, permission, null);
    } else {
      for (const outletId of outletIds) {
        await this.requirePermission(businessId, actor, permission, outletId);
      }
    }
    return document;
  }

  private async requireTrustedIntegrationDocument(
    businessId: string,
    id: string,
    integration: InventoryTrustedIntegration,
  ) {
    if (integration !== 'PROCUREMENT_GRN') {
      throw new ForbiddenException('Unsupported trusted Inventory integration.');
    }
    const document = await this.prisma.inventoryStockDocument.findFirst({
      where: { id, businessId },
      select: { id: true, documentType: true, referenceType: true, referenceId: true },
    });
    if (!document) throw new NotFoundException('Inventory document not found.');
    if (
      document.documentType !== InventoryStockDocumentType.RECEIPT ||
      document.referenceType !== 'PROCUREMENT_GRN' ||
      !document.referenceId
    ) {
      throw new ForbiddenException(
        'Trusted Procurement receiving can only operate on Procurement GRN receipt documents.',
      );
    }
    return document;
  }

  private async requireStockCountPermission(
    businessId: string,
    id: string,
    actor: InventoryActor,
  ) {
    const count = await this.prisma.inventoryStockCount.findFirst({
      where: { id, businessId },
      select: {
        outletId: true,
        location: { select: { outletId: true } },
      },
    });
    if (!count) throw new NotFoundException('Stock count not found.');
    await this.requirePermission(
      businessId,
      actor,
      'inventory.count.manage',
      count.outletId || count.location?.outletId || null,
    );
    return count;
  }

  private async requireOperational(
    businessId: string,
    outletId?: string | null,
  ) {
    return this.subscriptionPolicy.assertModuleOperationalAccess(
      businessId,
      PlatformModuleKey.INVENTORY,
      outletId || null,
    );
  }

  // LANE_C_MO_V101_CURRENT_OUTLET_MUTATION_BOUNDARY
  private assertSelectedOutletMatch(
    selectedOutletId: string | null | undefined,
    resourceOutletId: string | null | undefined,
    context: string,
  ) {
    const selected = clean(selectedOutletId, 120);
    if (!selected) return;
    const resource = clean(resourceOutletId, 120);
    if (!resource || resource !== selected) {
      throw new ForbiddenException({
        code: 'INVENTORY_CURRENT_OUTLET_MISMATCH',
        message: `${context} belongs to another outlet. Switch Work Context before changing it.`,
        selectedOutletId: selected,
        resourceOutletId: resource || null,
      });
    }
  }

  private assertDocumentSelectedOutlet(
    document: {
      outletId?: string | null;
      sourceLocation?: { outletId?: string | null } | null;
      destinationLocation?: { outletId?: string | null } | null;
      lines?: Array<{
        sourceLocation?: { outletId?: string | null } | null;
        destinationLocation?: { outletId?: string | null } | null;
      }>;
    },
    selectedOutletId?: string | null,
  ) {
    const selected = clean(selectedOutletId, 120);
    if (!selected) return;
    const outletIds = new Set<string>();
    if (document.outletId) outletIds.add(document.outletId);
    if (document.sourceLocation?.outletId) outletIds.add(document.sourceLocation.outletId);
    if (document.destinationLocation?.outletId) outletIds.add(document.destinationLocation.outletId);
    for (const line of document.lines || []) {
      if (line.sourceLocation?.outletId) outletIds.add(line.sourceLocation.outletId);
      if (line.destinationLocation?.outletId) outletIds.add(line.destinationLocation.outletId);
    }
    if (outletIds.size !== 1 || !outletIds.has(selected)) {
      throw new ForbiddenException({
        code: 'INVENTORY_DOCUMENT_CURRENT_OUTLET_MISMATCH',
        message: 'This Inventory document belongs to another outlet. Switch Work Context before changing it.',
        selectedOutletId: selected,
        documentOutletIds: [...outletIds],
      });
    }
  }

  private async procurementOperational(
    businessId: string,
    outletId?: string | null,
  ) {
    // Current certified SoftZeno subscription governance does not expose
    // Procurement as an independent PlatformModuleKey. Procurement remains
    // governed under the Inventory subscription authority. Until a dedicated
    // Procurement entitlement is introduced, Inventory must preserve the
    // existing Procurement-owned purchase receipt boundary.
    await this.requireOperational(businessId, outletId || null);
    return true;
  }

  async workspaceCapabilities(
    businessId: string,
    outletId?: string | null,
  ) {
    await this.requireOperational(businessId, outletId);
    const procurementOperational = await this.procurementOperational(
      businessId,
      outletId,
    );

    return {
      procurementOperational,
      standaloneReceiving: !procurementOperational,
      openingStockAllowed: true,
      receiptAuthority: procurementOperational ? 'PROCUREMENT' : 'INVENTORY',
    } as const;
  }

  async stores(businessId: string, outletId?: string | null) {
    await this.requireOperational(businessId, outletId);
    return this.prisma.inventoryLocation.findMany({
      where: {
        businessId,
        isTrashed: false,
        ...(outletId
          ? {
              outletId,
              scope: 'OUTLET',
            }
          : {}),
      },
      include: {
        outlet: {
          select: { id: true, name: true, status: true },
        },
        _count: {
          select: {
            items: true,
            stockBatches: true,
            stockBalances: true,
            sourceDocuments: true,
            destinationDocuments: true,
            sourceDocumentLines: true,
            destinationDocumentLines: true,
            reorderPolicies: true,
            stockCounts: true,
            stockReservations: true,
            stockMovements: true,
            procurementGoodsReceipts: true,
            procurementGoodsReceiptLines: true,
            procurementSupplierReturns: true,
            procurementSupplierReturnLines: true,
          },
        },
      },
      orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }],
    });
  }

  async createStore(
    businessId: string,
    dto: CreateInventoryStoreDto,
    actor: InventoryActor,
    selectedOutletId?: string | null,
  ) {
    if (selectedOutletId) {
      this.assertSelectedOutletMatch(
        selectedOutletId,
        dto.outletId,
        'Inventory store',
      );
      if (dto.scope === 'BUSINESS') {
        throw new ForbiddenException({
          code: 'INVENTORY_OPERATIONAL_STORE_MUST_BE_OUTLET_OWNED',
          message: 'Normal Inventory stores are outlet-owned. Business-scope stores are reserved for governed legacy/system use.',
        });
      }
    }
    await this.requireOperational(
      businessId,
      selectedOutletId || dto.outletId || null,
    );
    if (!clean(dto.name)) throw new BadRequestException('Store name is required.');
    if (dto.scope === 'OUTLET' && !dto.outletId) {
      throw new BadRequestException('Outlet-scoped stores require an outlet.');
    }
    if (dto.scope === 'BUSINESS' && dto.outletId) {
      throw new BadRequestException(
        'Business-scoped stores cannot be assigned to one outlet.',
      );
    }

    return this.prisma.$transaction(async (tx) => {
      if (dto.outletId) {
        const outlet = await tx.outlet.findFirst({
          where: {
            id: dto.outletId,
            businessId,
            status: { not: 'ARCHIVED' },
          },
          select: { id: true },
        });
        if (!outlet) throw new NotFoundException('Outlet not found.');
      }

      const store = await tx.inventoryLocation.create({
        data: {
          businessId,
          outletId: dto.outletId || null,
          name: clean(dto.name, 120),
          code: clean(dto.code, 40) || null,
          description: clean(dto.description, 500) || null,
          section: (dto.section as any) || null,
          scope: (dto.scope as any) || 'BUSINESS',
          kind: (dto.kind as any) || 'OTHER',
          negativeStockPolicy:
            (dto.negativeStockPolicy as any) || 'BLOCK',
          sortOrder: dto.sortOrder || 0,
          isActive: true,
        },
      });
      await audit(tx, {
        businessId,
        outletId: store.outletId,
        locationId: store.id,
        entityType: 'InventoryLocation',
        entityId: store.id,
        action: 'CREATED',
        actor,
        after: {
          name: store.name,
          code: store.code,
          scope: store.scope,
          kind: store.kind,
        } as Prisma.InputJsonValue,
      });
      return store;
    });
  }

  async updateStore(
    businessId: string,
    storeId: string,
    dto: UpdateInventoryStoreDto,
    actor: InventoryActor,
    selectedOutletId?: string | null,
  ) {
    const current = await this.prisma.inventoryLocation.findFirst({
      where: { id: storeId, businessId },
    });
    if (!current) throw new NotFoundException('Inventory store not found.');
    this.assertSelectedOutletMatch(
      selectedOutletId,
      current.outletId,
      'Inventory store',
    );
    if (selectedOutletId && dto.scope === 'BUSINESS') {
      throw new ForbiddenException({
        code: 'INVENTORY_OPERATIONAL_STORE_MUST_BE_OUTLET_OWNED',
        message: 'An outlet-owned Inventory store cannot be converted to business scope from a normal outlet workspace.',
      });
    }
    if (selectedOutletId && dto.outletId !== undefined) {
      this.assertSelectedOutletMatch(
        selectedOutletId,
        dto.outletId,
        'Inventory store target',
      );
    }
    await this.requireOperational(
      businessId,
      dto.outletId !== undefined ? dto.outletId : current.outletId,
    );

    if (dto.isActive === false) {
      const deactivationReason = clean(dto.reason, 500);
      if (!deactivationReason) {
        throw new BadRequestException({
          code: 'INVENTORY_STORE_DEACTIVATION_REASON_REQUIRED',
          message: 'A deactivation reason is required for an Inventory store.',
        });
      }

      const [nonZero, reservations] = await Promise.all([
        this.prisma.inventoryStockBalance.count({
          where: {
            businessId,
            locationId: storeId,
            OR: [
              { quantityOnHand: { not: 0 } },
              { quantityReserved: { not: 0 } },
            ],
          },
        }),
        this.prisma.inventoryStockReservation.count({
          where: {
            businessId,
            locationId: storeId,
            status: InventoryReservationStatus.DRAFT,
          },
        }),
      ]);
      if (nonZero || reservations) {
        throw new BadRequestException({
          code: 'INVENTORY_STORE_DEACTIVATION_BLOCKED',
          message:
            'Store cannot be deactivated while stock or active reservations remain.',
          nonZeroBalances: nonZero,
          activeReservations: reservations,
        });
      }
    }

    return this.prisma.$transaction(async (tx) => {
      const nextScope = dto.scope || current.scope;
      const nextOutletId =
        dto.outletId !== undefined ? dto.outletId : current.outletId;
      if (nextScope === 'OUTLET' && !nextOutletId) {
        throw new BadRequestException('Outlet-scoped stores require an outlet.');
      }
      if (nextScope === 'BUSINESS' && nextOutletId) {
        throw new BadRequestException(
          'Business-scoped stores cannot be assigned to one outlet.',
        );
      }
      const changed = await tx.inventoryLocation.updateMany({
        where: {
          id: current.id,
          businessId,
          version: current.version,
        },
        data: {
          ...(dto.name !== undefined ? { name: clean(dto.name, 120) } : {}),
          ...(dto.code !== undefined
            ? { code: clean(dto.code, 40) || null }
            : {}),
          ...(dto.description !== undefined
            ? { description: clean(dto.description, 500) || null }
            : {}),
          ...(dto.section !== undefined ? { section: dto.section as any } : {}),
          ...(dto.scope !== undefined ? { scope: dto.scope as any } : {}),
          ...(dto.kind !== undefined ? { kind: dto.kind as any } : {}),
          ...(dto.outletId !== undefined
            ? { outletId: dto.outletId || null }
            : {}),
          ...(dto.negativeStockPolicy !== undefined
            ? { negativeStockPolicy: dto.negativeStockPolicy as any }
            : {}),
          ...(dto.sortOrder !== undefined ? { sortOrder: dto.sortOrder } : {}),
          ...(dto.isActive !== undefined ? { isActive: dto.isActive } : {}),
          version: { increment: 1 },
        },
      });
      if (changed.count !== 1) {
        throw new ConflictException(
          'Inventory store changed. Refresh and retry.',
        );
      }
      const updated = await tx.inventoryLocation.findUnique({
        where: { id: current.id },
      });
      await audit(tx, {
        businessId,
        outletId: updated?.outletId,
        locationId: current.id,
        entityType: 'InventoryLocation',
        entityId: current.id,
        action: 'UPDATED',
        reason: clean(dto.reason, 500) || undefined,
        actor,
        before: {
          name: current.name,
          code: current.code,
          scope: current.scope,
          kind: current.kind,
          isActive: current.isActive,
        } as Prisma.InputJsonValue,
        after: {
          name: updated?.name,
          code: updated?.code,
          scope: updated?.scope,
          kind: updated?.kind,
          isActive: updated?.isActive,
        } as Prisma.InputJsonValue,
      });
      return updated;
    });
  }

  async storeLifecycle(
    businessId: string,
    storeId: string,
    selectedOutletId?: string | null,
  ) {
    const store = await this.prisma.inventoryLocation.findFirst({
      where: { id: storeId, businessId },
      include: {
        _count: {
          select: {
            items: true,
            stockBatches: true,
            stockBalances: true,
            sourceDocuments: true,
            destinationDocuments: true,
            sourceDocumentLines: true,
            destinationDocumentLines: true,
            reorderPolicies: true,
            stockCounts: true,
            stockReservations: true,
            stockMovements: true,
            procurementGoodsReceipts: true,
            procurementGoodsReceiptLines: true,
            procurementSupplierReturns: true,
            procurementSupplierReturnLines: true,
          },
        },
      },
    });
    if (!store) throw new NotFoundException('Inventory store not found.');
    this.assertSelectedOutletMatch(
      selectedOutletId,
      store.outletId,
      'Inventory store',
    );
    const usage = store._count;
    const usageCount = Object.values(usage).reduce(
      (sum, value) => sum + Number(value || 0),
      0,
    );
    return {
      id: store.id,
      outletId: store.outletId,
      isTrashed: store.isTrashed,
      canTrash: usageCount === 0 && !store.isTrashed,
      canRestore: store.isTrashed,
      canDelete: store.isTrashed && usageCount === 0,
      usage,
      usageCount,
      alternative: usageCount ? 'Deactivate this store instead.' : null,
    };
  }

  async trashStore(
    businessId: string,
    storeId: string,
    actor: InventoryActor,
    selectedOutletId?: string | null,
  ) {
    const lifecycle = await this.storeLifecycle(businessId, storeId);
    this.assertSelectedOutletMatch(
      selectedOutletId,
      lifecycle.outletId,
      'Inventory store',
    );
    if (!lifecycle.canTrash) {
      throw new ConflictException({
        code: 'INVENTORY_STORE_TRASH_BLOCKED',
        message: 'Referenced stores cannot be moved to Trash. Deactivate the store instead.',
        usage: lifecycle.usage,
      });
    }
    const store = await this.prisma.inventoryLocation.update({
      where: { id: storeId },
      data: { isTrashed: true, trashedAt: new Date(), isActive: false },
    });
    await this.prisma.inventoryAuditEvent.create({ data: { businessId, actorUserId: actor.userId || null, actorName: actor.email || null, entityType: 'InventoryLocation', entityId: storeId, action: 'MOVED_TO_TRASH', metadata: { name: store.name } } });
    return store;
  }

  async restoreStore(
    businessId: string,
    storeId: string,
    actor: InventoryActor,
    selectedOutletId?: string | null,
  ) {
    const lifecycle = await this.storeLifecycle(businessId, storeId);
    this.assertSelectedOutletMatch(
      selectedOutletId,
      lifecycle.outletId,
      'Inventory store',
    );
    if (!lifecycle.isTrashed) throw new ConflictException('Store is not in Trash.');
    const store = await this.prisma.inventoryLocation.update({
      where: { id: storeId },
      data: { isTrashed: false, trashedAt: null, isActive: true },
    });
    await this.prisma.inventoryAuditEvent.create({ data: { businessId, actorUserId: actor.userId || null, actorName: actor.email || null, entityType: 'InventoryLocation', entityId: storeId, action: 'RESTORED_FROM_TRASH', metadata: { name: store.name } } });
    return store;
  }

  async deleteStore(
    businessId: string,
    storeId: string,
    actor: InventoryActor,
    selectedOutletId?: string | null,
  ) {
    const lifecycle = await this.storeLifecycle(businessId, storeId);
    this.assertSelectedOutletMatch(
      selectedOutletId,
      lifecycle.outletId,
      'Inventory store',
    );
    if (!lifecycle.canDelete) {
      throw new ConflictException({
        code: 'INVENTORY_STORE_DELETE_BLOCKED',
        message:
          lifecycle.isTrashed
            ? 'Store has Inventory or Procurement references and cannot be permanently deleted. Keep it retained in Trash or restore it if needed.'
            : 'Store can be permanently deleted only from Inventory Trash and only when it has no operational references.',
        usage: lifecycle.usage,
      });
    }

    return this.prisma.$transaction(async (tx) => {
      const current = await tx.inventoryLocation.findUnique({
        where: { id: storeId },
      });
      if (!current || current.businessId !== businessId) {
        throw new NotFoundException('Inventory store not found.');
      }
      // Creation/edit audit rows retain their entity identity, but the optional
      // FK is released before deleting a genuinely unused store.
      await tx.inventoryAuditEvent.updateMany({
        where: { businessId, locationId: storeId },
        data: { locationId: null },
      });
      await tx.inventoryLocation.delete({ where: { id: storeId } });
      await audit(tx, {
        businessId,
        outletId: current.outletId,
        entityType: 'InventoryLocation',
        entityId: storeId,
        action: 'PERMANENTLY_DELETED_UNUSED',
        actor,
        before: {
          name: current.name,
          code: current.code,
          scope: current.scope,
          kind: current.kind,
        } as Prisma.InputJsonValue,
        metadata: {
          rule: 'Never-used canonical store only',
        } as Prisma.InputJsonValue,
      });
      return { id: storeId, deleted: true };
    });
  }

  async balances(
    businessId: string,
    filters: {
      outletId?: string | null;
      locationId?: string | null;
      itemId?: string | null;
    } = {},
  ) {
    await this.requireOperational(businessId, filters.outletId || null);
    return this.prisma.inventoryStockBalance.findMany({
      where: {
        businessId,
        ...(filters.locationId ? { locationId: filters.locationId } : {}),
        ...(filters.itemId ? { itemId: filters.itemId } : {}),
        ...(filters.outletId
          ? {
              location: {
                OR: [
                  { outletId: filters.outletId },
                  { scope: 'BUSINESS' },
                ],
              },
            }
          : {}),
      },
      include: {
        item: {
          include: {
            stockUnit: true,
          },
        },
        location: {
          include: {
            outlet: {
              select: { id: true, name: true },
            },
          },
        },
      },
      orderBy: [
        { location: { name: 'asc' } },
        { item: { name: 'asc' } },
      ] as any,
    });
  }

  async masterDataTrash(businessId: string, outletId: string) {
    await this.requireOperational(businessId, outletId);
    const [stores, conversions, profiles] = await Promise.all([
      this.prisma.inventoryLocation.findMany({
        where: { businessId, outletId, isTrashed: true },
        orderBy: [{ trashedAt: 'desc' }, { name: 'asc' }],
      }),
      this.prisma.inventoryItemUnitConversion.findMany({
        where: { businessId, isTrashed: true },
        include: { item: true, fromUnit: true, toUnit: true, profile: true },
        orderBy: [{ trashedAt: 'desc' }, { createdAt: 'desc' }],
      }),
      this.prisma.inventoryPackConversionProfile.findMany({
        where: { businessId, isTrashed: true },
        include: { fromUnit: true, toUnit: true, assignments: { include: { item: true } } },
        orderBy: [{ trashedAt: 'desc' }, { name: 'asc' }],
      }),
    ]);
    return { stores, conversions, profiles };
  }

  async unitConversions(
    businessId: string,
    itemId?: string | null,
  ) {
    await this.requireOperational(businessId);
    const [global, item] = await Promise.all([
      this.prisma.inventoryUnitConversion.findMany({
        where: { businessId },
        include: { fromUnit: true, toUnit: true },
        orderBy: { createdAt: 'asc' },
      }),
      this.prisma.inventoryItemUnitConversion.findMany({
        where: {
          businessId,
          isTrashed: false,
          ...(itemId ? { itemId } : {}),
        },
        include: { fromUnit: true, toUnit: true, item: true, profile: true },
        orderBy: { createdAt: 'asc' },
      }),
    ]);
    return { global, item };
  }

  async upsertUnitConversion(
    businessId: string,
    dto: CreateInventoryUnitConversionDto,
    actor: InventoryActor,
  ) {
    await this.requireOperational(businessId);
    if (!dto.itemId) {
      throw new ForbiddenException({
        code: 'INVENTORY_GLOBAL_UNIT_CONVERSION_SYSTEM_OWNED',
        message:
          'Global physical unit conversions are system-managed and read-only. Configure only an item-specific pack conversion.',
      });
    }

    const factor = qty(dto.factor);
    if (factor.lte(0)) {
      throw new BadRequestException('Conversion factor must be greater than zero.');
    }
    if (dto.fromUnitId === dto.toUnitId) {
      throw new BadRequestException('Conversion units must be different.');
    }

    return this.prisma.$transaction(async (tx) => {
      const [fromUnit, toUnit, item] = await Promise.all([
        tx.inventoryUnit.findFirst({
          where: { id: dto.fromUnitId, businessId, isActive: true },
        }),
        tx.inventoryUnit.findFirst({
          where: { id: dto.toUnitId, businessId, isActive: true },
        }),
        requireCanonicalItem(tx, businessId, dto.itemId!),
      ]);
      if (!fromUnit || !toUnit) {
        throw new NotFoundException('Inventory unit not found.');
      }

      const fromPhysicalFamily = inventoryPhysicalUnitFamily(fromUnit);
      const toPhysicalFamily = inventoryPhysicalUnitFamily(toUnit);
      if (fromPhysicalFamily && toPhysicalFamily) {
        throw new BadRequestException({
          code: 'INVENTORY_ITEM_PACK_CONVERSION_PHYSICAL_OVERRIDE',
          message:
            'Physical unit conversions are canonical system rules and cannot be overridden per item. Configure a pack relationship such as case to bottle, carton to packet, or bag to kg instead.',
          fromUnitId: dto.fromUnitId,
          toUnitId: dto.toUnitId,
          fromUnit: fromUnit.value,
          toUnit: toUnit.value,
        });
      }

      const existing = await tx.inventoryItemUnitConversion.findUnique({
        where: {
          businessId_itemId_fromUnitId_toUnitId: {
            businessId,
            itemId: item.id,
            fromUnitId: dto.fromUnitId,
            toUnitId: dto.toUnitId,
          },
        },
      });

      if (existing) {
        throw new ConflictException({
          code: existing.isTrashed
            ? 'INVENTORY_CONVERSION_TRASHED_EXISTS'
            : existing.isActive
              ? 'INVENTORY_CONVERSION_ALREADY_EXISTS'
              : 'INVENTORY_CONVERSION_RETIRED_EXISTS',
          message: existing.isTrashed
            ? 'This item pack relationship is in Inventory Trash. Restore it instead of creating a duplicate identity.'
            : existing.isActive
              ? 'This item pack relationship already exists. Edit its factor instead of creating a duplicate.'
              : 'A retired relationship with this item and unit pair already exists. Reactivate it or create a genuinely different relationship.',
          conversionId: existing.id,
        });
      }

      const conversion = await tx.inventoryItemUnitConversion.create({
        data: {
          businessId,
          itemId: item.id,
          fromUnitId: dto.fromUnitId,
          toUnitId: dto.toUnitId,
          factor,
          isActive: true,
        },
      });

      await audit(tx, {
        businessId,
        entityType: 'InventoryItemUnitConversion',
        entityId: conversion.id,
        action: 'CREATED',
        actor,
        after: {
          itemId: item.id,
          fromUnitId: dto.fromUnitId,
          toUnitId: dto.toUnitId,
          factor: factor.toString(),
        } as Prisma.InputJsonValue,
      });
      return conversion;
    });
  }

  private async itemConversionUsage(
    businessId: string,
    conversion: {
      itemId: string;
      fromUnitId: string;
      toUnitId: string;
    },
  ) {
    const [documentLines, movements, purchaseOrderLines, goodsReceiptLines, supplierReturnLines] =
      await Promise.all([
        this.prisma.inventoryStockDocumentLine.count({
          where: {
            businessId,
            itemId: conversion.itemId,
            sourceUnitId: conversion.fromUnitId,
            stockUnitId: conversion.toUnitId,
          },
        }),
        this.prisma.inventoryStockMovement.count({
          where: {
            businessId,
            itemId: conversion.itemId,
            sourceUnitId: conversion.fromUnitId,
            stockUnitId: conversion.toUnitId,
          },
        }),
        this.prisma.procurementPurchaseOrderLine.count({
          where: {
            inventoryItemId: conversion.itemId,
            sourceUnitId: conversion.fromUnitId,
            purchaseOrder: { businessId },
          },
        }),
        this.prisma.procurementGoodsReceiptLine.count({
          where: {
            inventoryItemId: conversion.itemId,
            sourceUnitId: conversion.fromUnitId,
            stockUnitIdSnapshot: conversion.toUnitId,
            goodsReceipt: { businessId },
          },
        }),
        this.prisma.procurementSupplierReturnLine.count({
          where: {
            inventoryItemId: conversion.itemId,
            sourceUnitId: conversion.fromUnitId,
            supplierReturn: { businessId },
          },
        }),
      ]);
    const usage = {
      documentLines,
      movements,
      purchaseOrderLines,
      goodsReceiptLines,
      supplierReturnLines,
    };
    return {
      usage,
      usageCount: Object.values(usage).reduce((sum, value) => sum + value, 0),
    };
  }

  async unitConversionLifecycle(businessId: string, conversionId: string) {
    await this.requireOperational(businessId);
    const conversion = await this.prisma.inventoryItemUnitConversion.findFirst({
      where: { id: conversionId, businessId },
      include: { item: true, fromUnit: true, toUnit: true, profile: true },
    });
    if (!conversion) {
      throw new NotFoundException('Item pack conversion not found.');
    }
    const usage = await this.itemConversionUsage(businessId, conversion);
    return {
      id: conversion.id,
      isActive: conversion.isActive,
      isTrashed: conversion.isTrashed,
      canTrash: usage.usageCount === 0 && !conversion.isTrashed,
      canRestore: conversion.isTrashed,
      canDelete: conversion.isTrashed && usage.usageCount === 0,
      canRetire: !conversion.isTrashed,
      usage: usage.usage,
      usageCount: usage.usageCount,
      identity: {
        itemId: conversion.itemId,
        item: conversion.item.name,
        fromUnitId: conversion.fromUnitId,
        fromUnit: conversion.fromUnit.value,
        toUnitId: conversion.toUnitId,
        toUnit: conversion.toUnit.value,
      },
      alternative: usage.usageCount ? 'Retire this relationship instead.' : conversion.isTrashed ? 'Restore this relationship from Inventory Trash.' : null,
    };
  }

  async updateUnitConversion(
    businessId: string,
    conversionId: string,
    dto: UpdateInventoryUnitConversionDto,
    actor: InventoryActor,
  ) {
    await this.requireOperational(businessId);
    const current = await this.prisma.inventoryItemUnitConversion.findFirst({
      where: { id: conversionId, businessId },
    });
    if (!current) throw new NotFoundException('Item pack conversion not found.');
    if (current.profileId) {
      throw new ConflictException({
        code: 'INVENTORY_PROFILE_MANAGED_CONVERSION',
        message:
          'This item conversion is managed by a reusable Pack Profile. Edit the profile or detach the item before changing this relationship directly.',
        profileId: current.profileId,
      });
    }

    if (dto.factor === undefined && dto.isActive === undefined) {
      throw new BadRequestException('Provide a factor or lifecycle status to update.');
    }
    const nextFactor = dto.factor === undefined ? null : qty(dto.factor);
    if (nextFactor && nextFactor.lte(0)) {
      throw new BadRequestException('Conversion factor must be greater than zero.');
    }
    if (
      nextFactor &&
      !nextFactor.eq(current.factor) &&
      !clean(dto.reason, 500)
    ) {
      throw new BadRequestException({
        code: 'INVENTORY_CONVERSION_FACTOR_REASON_REQUIRED',
        message:
          'Record a reason before changing an item pack conversion factor. Historical transactions keep their saved quantity evidence.',
      });
    }
    if (dto.isActive === false && !clean(dto.reason, 500)) {
      throw new BadRequestException({
        code: 'INVENTORY_CONVERSION_RETIRE_REASON_REQUIRED',
        message: 'Record a reason before retiring an item pack conversion.',
      });
    }

    return this.prisma.$transaction(async (tx) => {
      const updated = await tx.inventoryItemUnitConversion.update({
        where: { id: conversionId },
        data: {
          ...(nextFactor ? { factor: nextFactor } : {}),
          ...(dto.isActive !== undefined ? { isActive: dto.isActive } : {}),
        },
      });
      await audit(tx, {
        businessId,
        entityType: 'InventoryItemUnitConversion',
        entityId: conversionId,
        action:
          dto.isActive === false
            ? 'RETIRED'
            : dto.isActive === true
              ? 'REACTIVATED'
              : 'FACTOR_UPDATED',
        reason: dto.reason,
        actor,
        before: {
          factor: current.factor.toString(),
          isActive: current.isActive,
        } as Prisma.InputJsonValue,
        after: {
          factor: updated.factor.toString(),
          isActive: updated.isActive,
        } as Prisma.InputJsonValue,
      });
      return updated;
    });
  }

  async trashUnitConversion(
    businessId: string,
    conversionId: string,
    actor: InventoryActor,
  ) {
    const managed = await this.prisma.inventoryItemUnitConversion.findFirst({
      where: { id: conversionId, businessId },
      select: { profileId: true },
    });
    if (managed?.profileId) {
      throw new ConflictException({
        code: 'INVENTORY_PROFILE_MANAGED_CONVERSION',
        message: 'Detach this item from its Pack Profile before moving the generated item conversion to Trash.',
        profileId: managed.profileId,
      });
    }
    const lifecycle = await this.unitConversionLifecycle(businessId, conversionId);
    if (!lifecycle.canTrash) {
      throw new ConflictException({
        code: 'INVENTORY_CONVERSION_TRASH_BLOCKED',
        message: 'Used pack relationships cannot be moved to Trash. Retire the relationship instead.',
        usage: lifecycle.usage,
      });
    }
    const conversion = await this.prisma.inventoryItemUnitConversion.update({
      where: { id: conversionId },
      data: { isTrashed: true, trashedAt: new Date(), isActive: false },
    });
    await this.prisma.inventoryAuditEvent.create({ data: { businessId, actorUserId: actor.userId || null, actorName: actor.email || null, entityType: 'InventoryItemUnitConversion', entityId: conversionId, action: 'MOVED_TO_TRASH' } });
    return conversion;
  }

  async restoreUnitConversion(
    businessId: string,
    conversionId: string,
    actor: InventoryActor,
  ) {
    const lifecycle = await this.unitConversionLifecycle(businessId, conversionId);
    if (!lifecycle.isTrashed) throw new ConflictException('Pack conversion is not in Trash.');
    const conversion = await this.prisma.inventoryItemUnitConversion.update({
      where: { id: conversionId },
      data: { isTrashed: false, trashedAt: null, isActive: true },
    });
    await this.prisma.inventoryAuditEvent.create({ data: { businessId, actorUserId: actor.userId || null, actorName: actor.email || null, entityType: 'InventoryItemUnitConversion', entityId: conversionId, action: 'RESTORED_FROM_TRASH' } });
    return conversion;
  }

  async deleteUnitConversion(
    businessId: string,
    conversionId: string,
    actor: InventoryActor,
  ) {
    const managed = await this.prisma.inventoryItemUnitConversion.findFirst({
      where: { id: conversionId, businessId },
      select: { profileId: true },
    });
    if (managed?.profileId) {
      throw new ConflictException({
        code: 'INVENTORY_PROFILE_MANAGED_CONVERSION',
        message: 'Detach this item from its Pack Profile before permanently deleting the generated item conversion.',
        profileId: managed.profileId,
      });
    }
    const lifecycle = await this.unitConversionLifecycle(businessId, conversionId);
    if (!lifecycle.canDelete) {
      throw new ConflictException({
        code: 'INVENTORY_CONVERSION_DELETE_BLOCKED',
        message:
          lifecycle.isTrashed
            ? 'This pack conversion has operational history and cannot be permanently deleted. Keep it retained or restore it if needed.'
            : 'Pack conversions can be permanently deleted only from Inventory Trash and only when they have no operational history.',
        usage: lifecycle.usage,
      });
    }
    return this.prisma.$transaction(async (tx) => {
      const current = await tx.inventoryItemUnitConversion.findUnique({
        where: { id: conversionId },
        include: { item: true, fromUnit: true, toUnit: true, profile: true },
      });
      if (!current || current.businessId !== businessId) {
        throw new NotFoundException('Item pack conversion not found.');
      }
      await tx.inventoryItemUnitConversion.delete({ where: { id: conversionId } });
      await audit(tx, {
        businessId,
        entityType: 'InventoryItemUnitConversion',
        entityId: conversionId,
        action: 'PERMANENTLY_DELETED_UNUSED',
        actor,
        before: {
          itemId: current.itemId,
          item: current.item.name,
          fromUnit: current.fromUnit.value,
          toUnit: current.toUnit.value,
          factor: current.factor.toString(),
        } as Prisma.InputJsonValue,
        metadata: {
          rule: 'Never-used conversion only',
        } as Prisma.InputJsonValue,
      });
      return { id: conversionId, deleted: true };
    });
  }

  async packProfiles(businessId: string) {
    await this.requireOperational(businessId);
    return this.prisma.inventoryPackConversionProfile.findMany({
      where: { businessId, isTrashed: false },
      include: {
        fromUnit: true,
        toUnit: true,
        assignments: {
          where: { isTrashed: false },
          include: { item: true },
          orderBy: { createdAt: 'asc' },
        },
      },
      orderBy: [{ isActive: 'desc' }, { name: 'asc' }],
    });
  }

  private async requirePackProfileUnits(
    tx: InventoryDb,
    businessId: string,
    fromUnitId: string,
    toUnitId: string,
  ) {
    if (fromUnitId === toUnitId) {
      throw new BadRequestException('Pack Profile units must be different.');
    }
    const [fromUnit, toUnit] = await Promise.all([
      tx.inventoryUnit.findFirst({ where: { id: fromUnitId, businessId, isActive: true, isTrashed: false } }),
      tx.inventoryUnit.findFirst({ where: { id: toUnitId, businessId, isActive: true, isTrashed: false } }),
    ]);
    if (!fromUnit || !toUnit) {
      throw new NotFoundException('Inventory unit not found.');
    }
    if (inventoryPhysicalUnitFamily(fromUnit)) {
      throw new BadRequestException({
        code: 'INVENTORY_PACK_PROFILE_FROM_UNIT_MUST_BE_PACK',
        message:
          'Reusable Pack Profiles must start from a business pack unit such as Case, Crate, Tray or Bag. Universal physical conversions are managed by SoftZeno.',
      });
    }
    return { fromUnit, toUnit };
  }

  async createPackProfile(
    businessId: string,
    dto: CreateInventoryPackProfileDto,
    actor: InventoryActor,
  ) {
    await this.requireOperational(businessId);
    const factor = qty(dto.factor);
    if (factor.lte(0)) throw new BadRequestException('Pack Profile factor must be greater than zero.');
    const name = clean(dto.name, 120);
    if (!name) throw new BadRequestException('Pack Profile name is required.');

    return this.prisma.$transaction(async (tx) => {
      const { fromUnit, toUnit } = await this.requirePackProfileUnits(
        tx,
        businessId,
        dto.fromUnitId,
        dto.toUnitId,
      );
      const duplicate = await tx.inventoryPackConversionProfile.findFirst({
        where: { businessId, name: { equals: name, mode: 'insensitive' } },
      });
      if (duplicate) {
        throw new ConflictException({
          code: duplicate.isTrashed
            ? 'INVENTORY_PACK_PROFILE_TRASHED_EXISTS'
            : 'INVENTORY_PACK_PROFILE_NAME_EXISTS',
          message: duplicate.isTrashed
            ? 'A Pack Profile with this name is already in Trash. Restore it instead of creating a duplicate.'
            : 'A Pack Profile with this name already exists.',
        });
      }
      const sameRuleCandidates = await tx.inventoryPackConversionProfile.findMany({
        where: {
          businessId,
          factor,
          isTrashed: false,
        },
        include: { fromUnit: true, toUnit: true },
      });
      const sameRule = sameRuleCandidates.find(
        (candidate) =>
          inventoryUnitIdentityKey(candidate.fromUnit) ===
            inventoryUnitIdentityKey(fromUnit) &&
          inventoryUnitIdentityKey(candidate.toUnit) ===
            inventoryUnitIdentityKey(toUnit),
      );
      if (sameRule) {
        throw new ConflictException({
          code: 'INVENTORY_PACK_PROFILE_DUPLICATE_RULE',
          message: `The same reusable pack rule already exists as "${sameRule.name}". Reuse that profile instead.`,
          existingProfileId: sameRule.id,
        });
      }
      const profile = await tx.inventoryPackConversionProfile.create({
        data: {
          businessId,
          name,
          description: clean(dto.description, 500) || null,
          fromUnitId: dto.fromUnitId,
          toUnitId: dto.toUnitId,
          factor,
        },
        include: { fromUnit: true, toUnit: true, assignments: { include: { item: true } } },
      });
      await audit(tx, {
        businessId,
        entityType: 'InventoryPackConversionProfile',
        entityId: profile.id,
        action: 'CREATED',
        actor,
        after: {
          name: profile.name,
          fromUnitId: profile.fromUnitId,
          toUnitId: profile.toUnitId,
          factor: profile.factor.toString(),
        } as Prisma.InputJsonValue,
      });
      return profile;
    });
  }

  async packProfileLifecycle(businessId: string, profileId: string) {
    await this.requireOperational(businessId);
    const profile = await this.prisma.inventoryPackConversionProfile.findFirst({
      where: { id: profileId, businessId },
      include: { fromUnit: true, toUnit: true },
    });
    if (!profile) throw new NotFoundException('Pack Profile not found.');
    const assignments = await this.prisma.inventoryItemUnitConversion.count({
      where: { businessId, profileId },
    });
    return {
      id: profile.id,
      isActive: profile.isActive,
      isTrashed: profile.isTrashed,
      assignmentCount: assignments,
      canTrash: !profile.isTrashed && assignments === 0,
      canRestore: profile.isTrashed,
      canDelete: profile.isTrashed && assignments === 0,
      canRetire: !profile.isTrashed,
      identity: {
        name: profile.name,
        fromUnitId: profile.fromUnitId,
        fromUnit: profile.fromUnit.value,
        toUnitId: profile.toUnitId,
        toUnit: profile.toUnit.value,
      },
      alternative: assignments
        ? 'Detach assigned items before moving this Pack Profile to Trash.'
        : null,
    };
  }

  async updatePackProfile(
    businessId: string,
    profileId: string,
    dto: UpdateInventoryPackProfileDto,
    actor: InventoryActor,
  ) {
    await this.requireOperational(businessId);
    const current = await this.prisma.inventoryPackConversionProfile.findFirst({
      where: { id: profileId, businessId },
      include: { fromUnit: true, toUnit: true },
    });
    if (!current) throw new NotFoundException('Pack Profile not found.');
    if (current.isTrashed) {
      throw new ConflictException('Restore the Pack Profile before editing it.');
    }
    const assignmentCount = await this.prisma.inventoryItemUnitConversion.count({
      where: { businessId, profileId },
    });
    const nextFactor = dto.factor === undefined ? null : qty(dto.factor);
    if (nextFactor && nextFactor.lte(0)) {
      throw new BadRequestException('Pack Profile factor must be greater than zero.');
    }
    const factorChanged = Boolean(nextFactor && !nextFactor.eq(current.factor));
    const statusChanged = dto.isActive !== undefined && dto.isActive !== current.isActive;
    if ((factorChanged || statusChanged) && assignmentCount > 0 && !clean(dto.reason, 500)) {
      throw new BadRequestException({
        code: 'INVENTORY_PACK_PROFILE_CHANGE_REASON_REQUIRED',
        message:
          'Record a reason before changing a Pack Profile used by items. Historical transactions keep their saved quantities.',
      });
    }
    if (dto.name !== undefined) {
      const nextName = clean(dto.name, 120);
      if (!nextName) throw new BadRequestException('Pack Profile name is required.');
      const duplicate = await this.prisma.inventoryPackConversionProfile.findFirst({
        where: {
          businessId,
          id: { not: profileId },
          name: { equals: nextName, mode: 'insensitive' },
        },
      });
      if (duplicate) throw new ConflictException('A Pack Profile with this name already exists.');
    }

    return this.prisma.$transaction(async (tx) => {
      if (factorChanged && nextFactor) {
        const collisionCandidates = await tx.inventoryPackConversionProfile.findMany({
          where: {
            businessId,
            id: { not: profileId },
            factor: nextFactor,
            isTrashed: false,
          },
          include: { fromUnit: true, toUnit: true },
        });
        const collision = collisionCandidates.find(
          (candidate) =>
            inventoryUnitIdentityKey(candidate.fromUnit) ===
              inventoryUnitIdentityKey(current.fromUnit) &&
            inventoryUnitIdentityKey(candidate.toUnit) ===
              inventoryUnitIdentityKey(current.toUnit),
        );
        if (collision) {
          throw new ConflictException({
            code: 'INVENTORY_PACK_PROFILE_DUPLICATE_RULE',
            message: `The same reusable pack rule already exists as "${collision.name}". Reuse that profile instead.`,
            existingProfileId: collision.id,
          });
        }
      }

      const updated = await tx.inventoryPackConversionProfile.update({
        where: { id: profileId },
        data: {
          ...(dto.name !== undefined ? { name: clean(dto.name, 120) } : {}),
          ...(dto.description !== undefined ? { description: clean(dto.description, 500) || null } : {}),
          ...(nextFactor ? { factor: nextFactor } : {}),
          ...(dto.isActive !== undefined ? { isActive: dto.isActive } : {}),
        },
      });
      if (factorChanged || statusChanged) {
        await tx.inventoryItemUnitConversion.updateMany({
          where: { businessId, profileId, isTrashed: false },
          data: {
            ...(nextFactor ? { factor: nextFactor } : {}),
            ...(dto.isActive !== undefined ? { isActive: dto.isActive } : {}),
          },
        });
      }
      await audit(tx, {
        businessId,
        entityType: 'InventoryPackConversionProfile',
        entityId: profileId,
        action: statusChanged
          ? dto.isActive
            ? 'REACTIVATED'
            : 'RETIRED'
          : factorChanged
            ? 'FACTOR_UPDATED'
            : 'UPDATED',
        reason: dto.reason,
        actor,
        before: {
          name: current.name,
          description: current.description,
          factor: current.factor.toString(),
          isActive: current.isActive,
        } as Prisma.InputJsonValue,
        after: {
          name: updated.name,
          description: updated.description,
          factor: updated.factor.toString(),
          isActive: updated.isActive,
        } as Prisma.InputJsonValue,
        metadata: { assignmentCount } as Prisma.InputJsonValue,
      });
      return tx.inventoryPackConversionProfile.findUnique({
        where: { id: profileId },
        include: {
          fromUnit: true,
          toUnit: true,
          assignments: { where: { isTrashed: false }, include: { item: true } },
        },
      });
    });
  }

  async assignPackProfile(
    businessId: string,
    profileId: string,
    dto: AssignInventoryPackProfileDto,
    actor: InventoryActor,
  ) {
    await this.requireOperational(businessId);
    return this.prisma.$transaction(async (tx) => {
      const profile = await tx.inventoryPackConversionProfile.findFirst({
        where: { id: profileId, businessId, isTrashed: false, isActive: true },
        include: { fromUnit: true, toUnit: true },
      });
      if (!profile) throw new NotFoundException('Active Pack Profile not found.');
      const item = await requireCanonicalItem(tx, businessId, dto.itemId);
      if (!item.isActive || item.isTrashed) {
        throw new ConflictException('Only active Inventory items can be assigned to a Pack Profile.');
      }
      if (!item.stockUnitId) {
        throw new ConflictException({
          code: 'INVENTORY_PACK_PROFILE_ITEM_STOCK_UNIT_REQUIRED',
          message:
            'Configure the item stock unit before assigning a reusable Pack Profile.',
          itemStockUnitId: item.stockUnitId,
        });
      }

      const itemStockUnit = await tx.inventoryUnit.findFirst({
        where: { id: item.stockUnitId, businessId, isActive: true, isTrashed: false },
      });
      if (!itemStockUnit) {
        throw new ConflictException(
          'The item stock unit is unavailable. Restore or reactivate the unit before assigning a Pack Profile.',
        );
      }

      const profileFromKey = inventoryUnitIdentityKey(profile.fromUnit);
      const profileToKey = inventoryUnitIdentityKey(profile.toUnit);
      const stockMatches = inventoryUnitIdentityKey(itemStockUnit) === profileToKey;

      if (!stockMatches) {
        throw new ConflictException({
          code: 'INVENTORY_PACK_PROFILE_ITEM_STOCK_UNIT_MISMATCH',
          message:
            'This profile can be assigned only when its target unit matches the item stock unit.',
          itemStockUnit: itemStockUnit.value,
          profileToUnit: profile.toUnit.value,
        });
      }

      // A Pack Profile is a reusable alternate purchase conversion. It does not
      // require or rewrite the item's single default purchaseUnitId.
      // Existing legacy Case/case and Bottle/bottle conversions are discovered
      // semantically so matching active overrides can be adopted safely.
      const itemConversions = await tx.inventoryItemUnitConversion.findMany({
        where: { businessId, itemId: item.id },
        include: { fromUnit: true, toUnit: true, profile: true },
        orderBy: [{ isActive: 'desc' }, { createdAt: 'asc' }],
      });

      const semanticMatches = itemConversions.filter(
        (conversion) =>
          inventoryUnitIdentityKey(conversion.fromUnit) === profileFromKey &&
          inventoryUnitIdentityKey(conversion.toUnit) === profileToKey,
      );
      const activeSemanticMatches = semanticMatches.filter(
        (conversion) => conversion.isActive && !conversion.isTrashed,
      );

      const managedByOtherProfile = activeSemanticMatches.find(
        (conversion) => conversion.profileId && conversion.profileId !== profile.id,
      );
      if (managedByOtherProfile) {
        throw new ConflictException({
          code: 'INVENTORY_PACK_PROFILE_ASSIGNMENT_CONFLICT',
          message: 'This item and unit pair is already managed by another Pack Profile.',
          profileId: managedByOtherProfile.profileId,
        });
      }

      const alreadyManaged = activeSemanticMatches.find(
        (conversion) => conversion.profileId === profile.id,
      );
      if (alreadyManaged) {
        if (!qty(alreadyManaged.factor).eq(profile.factor)) {
          const aligned = await tx.inventoryItemUnitConversion.update({
            where: { id: alreadyManaged.id },
            data: { factor: profile.factor },
            include: { item: true, fromUnit: true, toUnit: true, profile: true },
          });
          return aligned;
        }
        return alreadyManaged;
      }

      const activeOverrides = activeSemanticMatches.filter(
        (conversion) => !conversion.profileId,
      );
      if (activeOverrides.length > 1) {
        throw new ConflictException({
          code: 'INVENTORY_PACK_PROFILE_MULTIPLE_ACTIVE_OVERRIDES',
          message:
            'Multiple active item-specific conversions exist for this same semantic unit pair. Resolve the duplicate conversions before assigning a Pack Profile.',
        });
      }

      if (activeOverrides.length === 1) {
        const existingOverride = activeOverrides[0];
        if (!qty(existingOverride.factor).eq(profile.factor)) {
          throw new ConflictException({
            code: 'INVENTORY_PACK_PROFILE_EXISTING_CONVERSION_FACTOR_MISMATCH',
            message:
              'A matching item conversion already exists with a different factor. Align or retire that override before assigning this Pack Profile.',
            existingFactor: existingOverride.factor.toString(),
            profileFactor: profile.factor.toString(),
          });
        }

        const adopted = await tx.inventoryItemUnitConversion.update({
          where: { id: existingOverride.id },
          data: { profileId: profile.id, factor: profile.factor },
          include: { item: true, fromUnit: true, toUnit: true, profile: true },
        });
        await audit(tx, {
          businessId,
          entityType: 'InventoryPackConversionProfile',
          entityId: profile.id,
          action: 'ITEM_ASSIGNMENT_ADOPTED',
          actor,
          metadata: {
            itemId: item.id,
            conversionId: adopted.id,
            adoptedExistingConversion: true,
          } as Prisma.InputJsonValue,
        });
        return adopted;
      }

      const reusableInactiveMatches = semanticMatches.filter(
        (conversion) =>
          !conversion.isActive ||
          conversion.isTrashed,
      );
      const exactReusable = reusableInactiveMatches.find(
        (conversion) =>
          conversion.fromUnitId === profile.fromUnitId &&
          conversion.toUnitId === itemStockUnit.id,
      );
      const reusable =
        exactReusable ||
        (reusableInactiveMatches.length === 1 ? reusableInactiveMatches[0] : null);

      if (reusable) {
        if (reusable.profileId && reusable.profileId !== profile.id) {
          throw new ConflictException({
            code: 'INVENTORY_PACK_PROFILE_ASSIGNMENT_CONFLICT',
            message:
              'A retired matching item conversion is still associated with another Pack Profile. Detach that relationship before reusing it.',
            profileId: reusable.profileId,
          });
        }

        const restored = await tx.inventoryItemUnitConversion.update({
          where: { id: reusable.id },
          data: {
            profileId: profile.id,
            factor: profile.factor,
            isActive: true,
            isTrashed: false,
            trashedAt: null,
          },
          include: { item: true, fromUnit: true, toUnit: true, profile: true },
        });
        await audit(tx, {
          businessId,
          entityType: 'InventoryPackConversionProfile',
          entityId: profile.id,
          action: 'ITEM_ASSIGNMENT_RESTORED',
          actor,
          metadata: {
            itemId: item.id,
            conversionId: restored.id,
            restoredExistingConversion: true,
          } as Prisma.InputJsonValue,
        });
        return restored;
      }

      const assigned = await tx.inventoryItemUnitConversion.create({
        data: {
          businessId,
          itemId: item.id,
          fromUnitId: profile.fromUnitId,
          toUnitId: itemStockUnit.id,
          profileId: profile.id,
          factor: profile.factor,
        },
        include: { item: true, fromUnit: true, toUnit: true, profile: true },
      });
      await audit(tx, {
        businessId,
        entityType: 'InventoryPackConversionProfile',
        entityId: profile.id,
        action: 'ITEM_ASSIGNED',
        actor,
        metadata: { itemId: item.id, conversionId: assigned.id } as Prisma.InputJsonValue,
      });
      return assigned;
    });
  }

  async unassignPackProfile(
    businessId: string,
    profileId: string,
    itemId: string,
    actor: InventoryActor,
  ) {
    await this.requireOperational(businessId);
    return this.prisma.$transaction(async (tx) => {
      const conversion = await tx.inventoryItemUnitConversion.findFirst({
        where: { businessId, itemId, profileId, isTrashed: false },
      });
      if (!conversion) throw new NotFoundException('Pack Profile assignment not found.');
      const updated = await tx.inventoryItemUnitConversion.update({
        where: { id: conversion.id },
        data: { profileId: null, isActive: false },
      });
      await audit(tx, {
        businessId,
        entityType: 'InventoryPackConversionProfile',
        entityId: profileId,
        action: 'ITEM_DETACHED',
        actor,
        metadata: { itemId, conversionId: conversion.id } as Prisma.InputJsonValue,
      });
      return updated;
    });
  }

  async trashPackProfile(
    businessId: string,
    profileId: string,
    actor: InventoryActor,
  ) {
    const lifecycle = await this.packProfileLifecycle(businessId, profileId);
    if (!lifecycle.canTrash) {
      throw new ConflictException({
        code: 'INVENTORY_PACK_PROFILE_TRASH_BLOCKED',
        message: 'Detach assigned items before moving this Pack Profile to Trash.',
        assignmentCount: lifecycle.assignmentCount,
      });
    }
    const profile = await this.prisma.inventoryPackConversionProfile.update({
      where: { id: profileId },
      data: { isTrashed: true, trashedAt: new Date(), isActive: false },
    });
    await this.prisma.inventoryAuditEvent.create({
      data: {
        businessId,
        actorUserId: actor.userId || null,
        actorName: actorName(actor),
        entityType: 'InventoryPackConversionProfile',
        entityId: profileId,
        action: 'MOVED_TO_TRASH',
      },
    });
    return profile;
  }

  async restorePackProfile(
    businessId: string,
    profileId: string,
    actor: InventoryActor,
  ) {
    const lifecycle = await this.packProfileLifecycle(businessId, profileId);
    if (!lifecycle.isTrashed) throw new ConflictException('Pack Profile is not in Trash.');
    const profile = await this.prisma.inventoryPackConversionProfile.update({
      where: { id: profileId },
      data: { isTrashed: false, trashedAt: null, isActive: true },
    });
    await this.prisma.inventoryAuditEvent.create({
      data: {
        businessId,
        actorUserId: actor.userId || null,
        actorName: actorName(actor),
        entityType: 'InventoryPackConversionProfile',
        entityId: profileId,
        action: 'RESTORED_FROM_TRASH',
      },
    });
    return profile;
  }

  async deletePackProfile(
    businessId: string,
    profileId: string,
    actor: InventoryActor,
  ) {
    const lifecycle = await this.packProfileLifecycle(businessId, profileId);
    if (!lifecycle.canDelete) {
      throw new ConflictException({
        code: 'INVENTORY_PACK_PROFILE_DELETE_BLOCKED',
        message:
          'Pack Profiles can be permanently deleted only from Trash after every item assignment has been detached.',
        assignmentCount: lifecycle.assignmentCount,
      });
    }
    return this.prisma.$transaction(async (tx) => {
      const current = await tx.inventoryPackConversionProfile.findUnique({ where: { id: profileId } });
      if (!current || current.businessId !== businessId) throw new NotFoundException('Pack Profile not found.');
      await tx.inventoryPackConversionProfile.delete({ where: { id: profileId } });
      await audit(tx, {
        businessId,
        entityType: 'InventoryPackConversionProfile',
        entityId: profileId,
        action: 'PERMANENTLY_DELETED_UNUSED',
        actor,
        before: {
          name: current.name,
          fromUnitId: current.fromUnitId,
          toUnitId: current.toUnitId,
          factor: current.factor.toString(),
        } as Prisma.InputJsonValue,
      });
      return { id: profileId, deleted: true };
    });
  }

  async previewConversion(
    businessId: string,
    dto: ConvertInventoryQuantityDto,
  ) {
    await this.requireOperational(businessId);
    return this.prisma.$transaction(async (tx) => {
      const converted = await convertQuantity(tx, {
        businessId,
        itemId: dto.itemId || null,
        quantity: dto.quantity,
        fromUnitId: dto.fromUnitId,
        toUnitId: dto.toUnitId,
      });
      return {
        quantity: qty(dto.quantity).toString(),
        convertedQuantity: converted.toString(),
        fromUnitId: dto.fromUnitId,
        toUnitId: dto.toUnitId,
        itemId: dto.itemId || null,
      };
    });
  }

  async documents(
    businessId: string,
    filters: {
      status?: string | null;
      type?: string | null;
      locationId?: string | null;
      outletId?: string | null;
    } = {},
  ) {
    await this.requireOperational(businessId, filters.outletId || null);
    return this.prisma.inventoryStockDocument.findMany({
      where: {
        businessId,
        ...(filters.status ? { status: filters.status as any } : {}),
        ...(filters.type ? { documentType: filters.type as any } : {}),
        ...(filters.outletId
          ? {
              OR: [
                { outletId: filters.outletId },
                { sourceLocation: { outletId: filters.outletId } },
                { destinationLocation: { outletId: filters.outletId } },
                { sourceLocation: { scope: 'BUSINESS' } },
                { destinationLocation: { scope: 'BUSINESS' } },
                {
                  lines: {
                    some: {
                      OR: [
                        { sourceLocation: { outletId: filters.outletId } },
                        { destinationLocation: { outletId: filters.outletId } },
                        { sourceLocation: { scope: 'BUSINESS' } },
                        { destinationLocation: { scope: 'BUSINESS' } },
                      ],
                    },
                  },
                },
              ],
            }
          : {}),
        ...(filters.locationId
          ? {
              AND: [
                {
                  OR: [
                    { sourceLocationId: filters.locationId },
                    { destinationLocationId: filters.locationId },
                    {
                      lines: {
                        some: {
                          OR: [
                            { sourceLocationId: filters.locationId },
                            { destinationLocationId: filters.locationId },
                          ],
                        },
                      },
                    },
                  ],
                },
              ],
            }
          : {}),
      },
      include: {
        sourceLocation: true,
        destinationLocation: true,
        outlet: { select: { id: true, name: true } },
        lines: {
          include: {
            item: true,
            sourceUnit: true,
            stockUnit: true,
          },
        },
      },
      orderBy: [{ documentDate: 'desc' }, { createdAt: 'desc' }],
      take: 200,
    });
  }

  async document(
    businessId: string,
    id: string,
    outletId?: string | null,
  ) {
    await this.requireOperational(businessId, outletId || null);
    const document = await this.prisma.inventoryStockDocument.findFirst({
      where: {
        id,
        businessId,
        ...(outletId
          ? {
              OR: [
                { outletId },
                { sourceLocation: { outletId } },
                { destinationLocation: { outletId } },
                { sourceLocation: { scope: 'BUSINESS' } },
                { destinationLocation: { scope: 'BUSINESS' } },
                {
                  lines: {
                    some: {
                      OR: [
                        { sourceLocation: { outletId } },
                        { destinationLocation: { outletId } },
                        { sourceLocation: { scope: 'BUSINESS' } },
                        { destinationLocation: { scope: 'BUSINESS' } },
                      ],
                    },
                  },
                },
              ],
            }
          : {}),
      },
      include: {
        sourceLocation: true,
        destinationLocation: true,
        outlet: { select: { id: true, name: true } },
        reversalDocument: true,
        reversalOfDocument: true,
        lines: {
          include: {
            item: true,
            sourceLocation: true,
            destinationLocation: true,
            sourceUnit: true,
            stockUnit: true,
            reason: true,
            postedMovements: {
              include: {
                batchAllocations: {
                  include: { batch: true },
                },
              },
            },
          },
          orderBy: { lineNo: 'asc' },
        },
      },
    });
    if (!document) throw new NotFoundException('Inventory document not found.');

    const auditTrail = await this.prisma.inventoryAuditEvent.findMany({
      where: {
        businessId,
        entityType: 'InventoryStockDocument',
        entityId: id,
      },
      select: {
        id: true,
        action: true,
        reason: true,
        actorUserId: true,
        actorName: true,
        createdAt: true,
        metadata: true,
      },
      orderBy: { createdAt: 'asc' },
      take: 100,
    });

    return {
      ...document,
      auditTrail,
    };
  }

  async createDocument(
    businessId: string,
    dto: CreateInventoryStockDocumentDto,
    actor: InventoryActor,
    options: { trustedIntegration?: InventoryTrustedIntegration } = {},
  ) {
    await this.requireOperational(businessId, dto.outletId || null);
    if (!dto.lines?.length) {
      throw new BadRequestException('At least one stock document line is required.');
    }

    if(clean(dto.referenceType,120).toUpperCase()==='GOVERNED_SALES_RETURN_RESTORATION' || clean(dto.idempotencyKey,180).toUpperCase().startsWith('GOVERNED_SALES_RETURN_RESTORATION:')) throw new ForbiddenException('Physical return receipts must originate through governed reconciliation.');
    const trustedProcurementReceipt =
      options.trustedIntegration === 'PROCUREMENT_GRN';

    const procurementOperational = trustedProcurementReceipt
      ? true
      : await this.procurementOperational(
          businessId,
          dto.outletId || null,
        );
    const standaloneReceiptAllowed =
      !trustedProcurementReceipt && !procurementOperational;

    if (!trustedProcurementReceipt) {
      const manualDocumentTypes = new Set<InventoryStockDocumentType>([
        InventoryStockDocumentType.OPENING_STOCK,
        InventoryStockDocumentType.ISSUE,
        InventoryStockDocumentType.CONSUMPTION,
        InventoryStockDocumentType.TRANSFER,
        InventoryStockDocumentType.WASTAGE,
        ...(standaloneReceiptAllowed
          ? [InventoryStockDocumentType.RECEIPT]
          : []),
      ]);

      if (
        !manualDocumentTypes.has(
          dto.documentType as InventoryStockDocumentType,
        )
      ) {
        throw new ForbiddenException({
          code: 'INVENTORY_MANUAL_DOCUMENT_TYPE_NOT_ALLOWED',
          message:
            'This stock document type cannot be created manually. Use Inventory Operations for Opening Stock, Issue, Consumption, Transfer or Wastage; Physical Counts for verified corrections; Procurement for purchase receipts and Supplier returns when Procurement is operational; and Reverse for posted Inventory documents.',
        });
      }
    }

    if (
      !trustedProcurementReceipt &&
      dto.documentType === InventoryStockDocumentType.RECEIPT &&
      procurementOperational
    ) {
      throw new ForbiddenException({
        code: 'INVENTORY_PURCHASE_RECEIPT_PROCUREMENT_OWNED',
        message:
          'Procurement is operational for this business. Purchase receipts must originate in Procurement Receiving so Supplier, commercial and physical stock history remain synchronized.',
      });
    }

    if (
      !trustedProcurementReceipt &&
      dto.documentType === InventoryStockDocumentType.RECEIPT &&
      clean(dto.referenceType, 120).toUpperCase().startsWith('PROCUREMENT_')
    ) {
      throw new ForbiddenException({
        code: 'INVENTORY_DIRECT_RECEIPT_REFERENCE_INVALID',
        message:
          'Standalone Inventory receipts cannot claim a Procurement reference. Use Procurement Receiving for Procurement-owned documents.',
      });
    }

    if (
      dto.documentType === InventoryStockDocumentType.RETURN_TO_SUPPLIER
    ) {
      throw new ForbiddenException({
        code: 'INVENTORY_SUPPLIER_RETURN_PROCUREMENT_OWNED',
        message:
          'Supplier returns must originate in Procurement. Inventory only posts the governed stock effect.',
      });
    }

    if (trustedProcurementReceipt) {
      if (
        dto.documentType !== InventoryStockDocumentType.RECEIPT ||
        clean(dto.referenceType, 120) !== 'PROCUREMENT_GRN' ||
        !clean(dto.referenceId, 160)
      ) {
        throw new ForbiddenException(
          'Trusted Procurement receiving requires a RECEIPT document linked to a Procurement GRN.',
        );
      }
      const grnRows = await this.prisma.$queryRaw<Array<{ id: string }>>(Prisma.sql`
        SELECT gr."id"
        FROM "ProcurementGoodsReceipt" gr
        WHERE gr."id" = ${clean(dto.referenceId, 160)}
          AND gr."businessId" = ${businessId}
        LIMIT 1
      `);
      if (!grnRows[0]) {
        throw new ForbiddenException('Procurement GRN reference is invalid.');
      }
    }

    const locationIds = new Set<string>();
    if (dto.sourceLocationId) locationIds.add(dto.sourceLocationId);
    if (dto.destinationLocationId) locationIds.add(dto.destinationLocationId);
    for (const line of dto.lines) {
      if (line.sourceLocationId) locationIds.add(line.sourceLocationId);
      if (line.destinationLocationId) locationIds.add(line.destinationLocationId);
    }

    const targetLocations = locationIds.size
      ? await this.prisma.inventoryLocation.findMany({
          where: { businessId, id: { in: [...locationIds] } },
          select: { id: true, outletId: true },
        })
      : [];

    if (targetLocations.length !== locationIds.size) {
      throw new NotFoundException('One or more inventory stores were not found.');
    }

    const operationalOutletIds = [
      ...new Set(
        targetLocations
          .map((location) => location.outletId)
          .filter((outletId): outletId is string => Boolean(outletId)),
      ),
    ];
    if (operationalOutletIds.length > 1) {
      throw new ForbiddenException({
        code: 'INVENTORY_DOCUMENT_CROSS_OUTLET_LOCATIONS_BLOCKED',
        message:
          'A normal Inventory document can operate inside one outlet only. Use Inventory Outlet Transfers for cross-outlet movement.',
        outletIds: operationalOutletIds,
      });
    }
    if (
      dto.outletId &&
      operationalOutletIds.length === 1 &&
      operationalOutletIds[0] !== dto.outletId
    ) {
      throw new ForbiddenException({
        code: 'INVENTORY_DOCUMENT_OUTLET_LOCATION_MISMATCH',
        message:
          'The selected Inventory locations do not belong to the document outlet.',
        documentOutletId: dto.outletId,
        locationOutletId: operationalOutletIds[0],
      });
    }
    const resolvedDocumentOutletId =
      dto.outletId || operationalOutletIds[0] || null;

    if (dto.documentType === InventoryStockDocumentType.TRANSFER) {
      const outletByLocation = new Map(
        targetLocations.map((location) => [location.id, location.outletId] as const),
      );
      for (const line of dto.lines) {
        const sourceLocationId =
          line.sourceLocationId || dto.sourceLocationId || null;
        const destinationLocationId =
          line.destinationLocationId || dto.destinationLocationId || null;
        if (!sourceLocationId || !destinationLocationId) continue;
        const sourceOutletId = outletByLocation.get(sourceLocationId) || null;
        const destinationOutletId =
          outletByLocation.get(destinationLocationId) || null;
        if (
          sourceOutletId &&
          destinationOutletId &&
          sourceOutletId !== destinationOutletId
        ) {
          throw new ForbiddenException({
            code: 'INVENTORY_CROSS_OUTLET_GENERIC_TRANSFER_BLOCKED',
            message:
              'Ordinary Inventory TRANSFER cannot cross outlets. Use Inventory Outlet Transfers so dispatch, in-transit stock and destination receipt remain auditable.',
            sourceLocationId,
            destinationLocationId,
            sourceOutletId,
            destinationOutletId,
          });
        }
      }
    }

    const permission = documentPermission(
      dto.documentType as InventoryStockDocumentType,
    );
    const targetOutletIds = new Set<string>();
    if (resolvedDocumentOutletId) targetOutletIds.add(resolvedDocumentOutletId);
    for (const location of targetLocations) {
      if (location.outletId) targetOutletIds.add(location.outletId);
    }

    if (!trustedProcurementReceipt) {
      if (!targetOutletIds.size) {
        await this.requirePermission(businessId, actor, permission, null);
      } else {
        for (const outletId of targetOutletIds) {
          await this.requirePermission(businessId, actor, permission, outletId);
        }
      }
    }

    return this.prisma.$transaction(async (tx) => {
      if (dto.idempotencyKey) {
        const existing = await tx.inventoryStockDocument.findFirst({
          where: { businessId, idempotencyKey: dto.idempotencyKey },
        });
        if (existing) return existing;
      }

      if (dto.sourceLocationId) {
        await requireLocation(tx, businessId, dto.sourceLocationId);
      }
      if (dto.destinationLocationId) {
        await requireLocation(tx, businessId, dto.destinationLocationId);
      }

      const documentType = dto.documentType as InventoryStockDocumentType;
      const documentNo = await nextDocumentNumber(tx, businessId, documentType);
      const document = await tx.inventoryStockDocument.create({
        data: {
          businessId,
          outletId: resolvedDocumentOutletId,
          documentNo,
          documentType,
          status: InventoryStockDocumentStatus.DRAFT,
          sourceLocationId: dto.sourceLocationId || null,
          destinationLocationId: dto.destinationLocationId || null,
          documentDate: dto.documentDate
            ? new Date(dto.documentDate)
            : new Date(),
          referenceType: clean(dto.referenceType, 120) || null,
          referenceId: clean(dto.referenceId, 160) || null,
          reason: clean(dto.reason, 500) || null,
          note: clean(dto.note, 1000) || null,
          idempotencyKey: clean(dto.idempotencyKey, 180) || null,
          createdByUserId: actorId(actor),
          createdByName: actorName(actor),
        },
      });

      let lineNo = 1;
      for (const row of dto.lines) {
        const item = await requireCanonicalItem(tx, businessId, row.itemId);
        const sourceUnitId = row.sourceUnitId || item.stockUnitId;
        if (!sourceUnitId) {
          throw new BadRequestException(`Stock unit is missing for ${item.name}.`);
        }
        const sourceQuantity = qty(row.quantity);
        if (sourceQuantity.lte(0)) {
          throw new BadRequestException('Document line quantity must be greater than zero.');
        }
        const stockQuantity =
          sourceUnitId === item.stockUnitId
            ? sourceQuantity
            : await convertQuantity(tx, {
                businessId,
                itemId: item.id,
                quantity: sourceQuantity,
                fromUnitId: sourceUnitId,
                toUnitId: item.stockUnitId!,
              });

        const sourceLocationId =
          row.sourceLocationId || dto.sourceLocationId || null;
        const destinationLocationId =
          row.destinationLocationId || dto.destinationLocationId || null;

        if (documentType === InventoryStockDocumentType.TRANSFER) {
          if (!sourceLocationId || !destinationLocationId) {
            throw new BadRequestException(
              'Transfer lines require source and destination stores.',
            );
          }
        }

        if (
          row.unitCost !== undefined &&
          row.sourceUnitCost !== undefined
        ) {
          throw new BadRequestException(
            'Provide either canonical unit cost or source-unit acquisition rate, not both.',
          );
        }
        if (
          row.sourceUnitCost !== undefined &&
          documentType !== InventoryStockDocumentType.OPENING_STOCK &&
          documentType !== InventoryStockDocumentType.RECEIPT
        ) {
          throw new BadRequestException(
            'Source-unit acquisition rate is available only for Opening Stock and Receipt documents.',
          );
        }

        const canonicalUnitCost =
          row.sourceUnitCost !== undefined
            ? money(
                new Prisma.Decimal(row.sourceUnitCost)
                  .mul(sourceQuantity)
                  .div(stockQuantity),
              )
            : money(row.unitCost);
        const lineTotalCost =
          row.sourceUnitCost !== undefined
            ? total(sourceQuantity, row.sourceUnitCost)
            : total(stockQuantity, canonicalUnitCost);

        await tx.inventoryStockDocumentLine.create({
          data: {
            businessId,
            documentId: document.id,
            lineNo: lineNo++,
            itemId: item.id,
            sourceLocationId,
            destinationLocationId,
            sourceQuantity,
            sourceUnitId,
            stockQuantity,
            stockUnitId: item.stockUnitId,
            unitCost: canonicalUnitCost,
            totalCost: lineTotalCost,
            batchNo: clean(row.batchNo, 120) || null,
            expiryDate: row.expiryDate ? new Date(row.expiryDate) : null,
            reasonId: row.reasonId || null,
            note: clean(row.note, 500) || null,
          },
        });
      }

      await audit(tx, {
        businessId,
        outletId: document.outletId,
        locationId:
          document.sourceLocationId || document.destinationLocationId,
        entityType: 'InventoryStockDocument',
        entityId: document.id,
        action: 'CREATED',
        actor,
        after: {
          documentNo,
          documentType,
          lineCount: dto.lines.length,
        } as Prisma.InputJsonValue,
      });

      return tx.inventoryStockDocument.findUniqueOrThrow({
        where: { id: document.id },
        include: { lines: true },
      });
    });
  }


  async updateDocument(
    businessId: string,
    id: string,
    dto: UpdateInventoryStockDocumentDto,
    actor: InventoryActor,
    selectedOutletId?: string | null,
  ) {
    await this.requireOperational(businessId, selectedOutletId || null);
    if (!dto.lines?.length) {
      throw new BadRequestException(
        'At least one stock document line is required.',
      );
    }

    const permissionScope = await this.requireDocumentPermission(
      businessId,
      id,
      actor,
    );
    this.assertDocumentSelectedOutlet(permissionScope, selectedOutletId);

    const currentHeader = await this.prisma.inventoryStockDocument.findFirst({
      where: { id, businessId },
      select: {
        id: true,
        documentNo: true,
        documentType: true,
        status: true,
        version: true,
        referenceType: true,
        outletId: true,
      },
    });

    if (!currentHeader) {
      throw new NotFoundException('Inventory document not found.');
    }

    if (currentHeader.status !== InventoryStockDocumentStatus.DRAFT) {
      throw new ConflictException(
        'Only Draft Inventory documents can be edited. Submitted, approved and posted documents are immutable.',
      );
    }

    if (
      currentHeader.referenceType &&
      currentHeader.referenceType.startsWith('PROCUREMENT_')
    ) {
      throw new ForbiddenException({
        code: 'INVENTORY_PROCUREMENT_DOCUMENT_EDIT_PROCUREMENT_OWNED',
        message:
          'This Inventory document is controlled by Procurement and cannot be edited from Inventory.',
        documentNo: currentHeader.documentNo,
        referenceType: currentHeader.referenceType,
      });
    }

    const editableTypes = new Set<InventoryStockDocumentType>([
      InventoryStockDocumentType.OPENING_STOCK,
      InventoryStockDocumentType.RECEIPT,
      InventoryStockDocumentType.ISSUE,
      InventoryStockDocumentType.CONSUMPTION,
      InventoryStockDocumentType.TRANSFER,
      InventoryStockDocumentType.WASTAGE,
    ]);

    if (!editableTypes.has(currentHeader.documentType)) {
      throw new ForbiddenException(
        'This Inventory document type is not manually editable.',
      );
    }

    const locationIds = new Set<string>();
    if (dto.sourceLocationId) locationIds.add(dto.sourceLocationId);
    if (dto.destinationLocationId) locationIds.add(dto.destinationLocationId);
    for (const line of dto.lines) {
      if (line.sourceLocationId) locationIds.add(line.sourceLocationId);
      if (line.destinationLocationId) locationIds.add(line.destinationLocationId);
    }

    const targetLocations = locationIds.size
      ? await this.prisma.inventoryLocation.findMany({
          where: { businessId, id: { in: [...locationIds] } },
          select: { id: true, outletId: true },
        })
      : [];

    if (targetLocations.length !== locationIds.size) {
      throw new NotFoundException(
        'One or more Inventory stores were not found.',
      );
    }

    const operationalOutletIds = [
      ...new Set(
        targetLocations
          .map((location) => location.outletId)
          .filter((outletId): outletId is string => Boolean(outletId)),
      ),
    ];
    if (operationalOutletIds.length > 1) {
      throw new ForbiddenException({
        code: 'INVENTORY_DOCUMENT_CROSS_OUTLET_LOCATIONS_BLOCKED',
        message:
          'A normal Inventory document can operate inside one outlet only. Use Inventory Outlet Transfers for cross-outlet movement.',
        outletIds: operationalOutletIds,
      });
    }
    if (
      currentHeader.outletId &&
      operationalOutletIds.length === 1 &&
      operationalOutletIds[0] !== currentHeader.outletId
    ) {
      throw new ForbiddenException({
        code: 'INVENTORY_DOCUMENT_OUTLET_LOCATION_MISMATCH',
        message:
          'The selected Inventory locations do not belong to the document outlet.',
        documentOutletId: currentHeader.outletId,
        locationOutletId: operationalOutletIds[0],
      });
    }

    if (currentHeader.documentType === InventoryStockDocumentType.TRANSFER) {
      const outletByLocation = new Map(
        targetLocations.map((location) => [location.id, location.outletId] as const),
      );
      for (const line of dto.lines) {
        const sourceLocationId =
          line.sourceLocationId || dto.sourceLocationId || null;
        const destinationLocationId =
          line.destinationLocationId || dto.destinationLocationId || null;
        if (!sourceLocationId || !destinationLocationId) continue;
        const sourceOutletId = outletByLocation.get(sourceLocationId) || null;
        const destinationOutletId =
          outletByLocation.get(destinationLocationId) || null;
        if (
          sourceOutletId &&
          destinationOutletId &&
          sourceOutletId !== destinationOutletId
        ) {
          throw new ForbiddenException({
            code: 'INVENTORY_CROSS_OUTLET_GENERIC_TRANSFER_BLOCKED',
            message:
              'Ordinary Inventory TRANSFER cannot cross outlets. Use Inventory Outlet Transfers.',
            sourceLocationId,
            destinationLocationId,
            sourceOutletId,
            destinationOutletId,
          });
        }
      }
    }

    const permission = documentPermission(currentHeader.documentType);
    const targetOutletIds = new Set<string>();
    if (currentHeader.outletId) targetOutletIds.add(currentHeader.outletId);
    if (permissionScope?.outletId) targetOutletIds.add(permissionScope.outletId);
    for (const location of targetLocations) {
      if (location.outletId) targetOutletIds.add(location.outletId);
    }

    if (!targetOutletIds.size) {
      await this.requirePermission(businessId, actor, permission, null);
    } else {
      for (const outletId of targetOutletIds) {
        await this.requirePermission(
          businessId,
          actor,
          permission,
          outletId,
        );
      }
    }

    return this.prisma.$transaction(async (tx) => {
      const current = await tx.inventoryStockDocument.findFirst({
        where: { id, businessId },
        include: {
          lines: {
            orderBy: { lineNo: 'asc' },
          },
        },
      });

      if (!current) {
        throw new NotFoundException('Inventory document not found.');
      }

      if (current.status !== InventoryStockDocumentStatus.DRAFT) {
        throw new ConflictException(
          'Only Draft Inventory documents can be edited.',
        );
      }

      if (dto.version !== current.version) {
        throw new ConflictException(
          'Inventory document changed. Refresh and retry.',
        );
      }

      const documentType = current.documentType;
      const inbound =
        documentType === InventoryStockDocumentType.OPENING_STOCK ||
        documentType === InventoryStockDocumentType.RECEIPT;

      const sourceLocationId = dto.sourceLocationId || null;
      const destinationLocationId = dto.destinationLocationId || null;

      if (!inbound && !sourceLocationId) {
        throw new BadRequestException('Select a source Inventory store.');
      }

      if (
        (inbound || documentType === InventoryStockDocumentType.TRANSFER) &&
        !destinationLocationId
      ) {
        throw new BadRequestException(
          documentType === InventoryStockDocumentType.TRANSFER
            ? 'Select a destination Inventory store.'
            : 'Select a receiving Inventory store.',
        );
      }

      if (
        documentType === InventoryStockDocumentType.TRANSFER &&
        sourceLocationId === destinationLocationId
      ) {
        throw new BadRequestException(
          'Transfer source and destination must be different.',
        );
      }

      let documentDate = current.documentDate;
      if (dto.documentDate) {
        const candidate = new Date(dto.documentDate);
        if (Number.isNaN(candidate.getTime())) {
          throw new BadRequestException('Document date is invalid.');
        }
        documentDate = candidate;
      }

      const before = {
        documentDate: current.documentDate.toISOString(),
        sourceLocationId: current.sourceLocationId,
        destinationLocationId: current.destinationLocationId,
        reason: current.reason,
        note: current.note,
        version: current.version,
        lines: current.lines.map((line) => ({
          lineNo: line.lineNo,
          itemId: line.itemId,
          sourceLocationId: line.sourceLocationId,
          destinationLocationId: line.destinationLocationId,
          sourceQuantity: line.sourceQuantity.toString(),
          sourceUnitId: line.sourceUnitId,
          stockQuantity: line.stockQuantity.toString(),
          stockUnitId: line.stockUnitId,
          unitCost: line.unitCost.toString(),
          batchNo: line.batchNo,
          expiryDate: line.expiryDate?.toISOString() || null,
          reasonId: line.reasonId,
          note: line.note,
        })),
      } as Prisma.InputJsonValue;

      const locked = await tx.inventoryStockDocument.updateMany({
        where: {
          id,
          businessId,
          status: InventoryStockDocumentStatus.DRAFT,
          version: dto.version,
        },
        data: {
          sourceLocationId,
          destinationLocationId,
          documentDate,
          reason:
            dto.reason !== undefined
              ? clean(dto.reason, 500) || null
              : current.reason,
          note:
            dto.note !== undefined
              ? clean(dto.note, 1000) || null
              : current.note,
          version: { increment: 1 },
        },
      });

      if (locked.count !== 1) {
        throw new ConflictException(
          'Inventory document changed. Refresh and retry.',
        );
      }

      await tx.inventoryStockDocumentLine.deleteMany({
        where: { documentId: id, businessId },
      });

      let lineNo = 1;
      for (const row of dto.lines) {
        const item = await requireCanonicalItem(tx, businessId, row.itemId);
        const sourceUnitId = row.sourceUnitId || item.stockUnitId;
        if (!sourceUnitId) {
          throw new BadRequestException(
            `Stock unit is missing for ${item.name}.`,
          );
        }

        const sourceQuantity = qty(row.quantity);
        if (sourceQuantity.lte(0)) {
          throw new BadRequestException(
            'Document line quantity must be greater than zero.',
          );
        }

        const stockQuantity =
          sourceUnitId === item.stockUnitId
            ? sourceQuantity
            : await convertQuantity(tx, {
                businessId,
                itemId: item.id,
                quantity: sourceQuantity,
                fromUnitId: sourceUnitId,
                toUnitId: item.stockUnitId!,
              });

        const lineSourceLocationId =
          row.sourceLocationId || sourceLocationId || null;
        const lineDestinationLocationId =
          row.destinationLocationId || destinationLocationId || null;

        if (documentType === InventoryStockDocumentType.TRANSFER) {
          if (!lineSourceLocationId || !lineDestinationLocationId) {
            throw new BadRequestException(
              'Transfer lines require source and destination stores.',
            );
          }
          if (lineSourceLocationId === lineDestinationLocationId) {
            throw new BadRequestException(
              'Transfer source and destination must be different.',
            );
          }
        }

        if (
          row.unitCost !== undefined &&
          row.sourceUnitCost !== undefined
        ) {
          throw new BadRequestException(
            'Provide either canonical unit cost or source-unit acquisition rate, not both.',
          );
        }

        if (
          row.sourceUnitCost !== undefined &&
          documentType !== InventoryStockDocumentType.OPENING_STOCK &&
          documentType !== InventoryStockDocumentType.RECEIPT
        ) {
          throw new BadRequestException(
            'Source-unit acquisition rate is available only for Opening Stock and Receipt documents.',
          );
        }

        const canonicalUnitCost =
          row.sourceUnitCost !== undefined
            ? money(
                new Prisma.Decimal(row.sourceUnitCost)
                  .mul(sourceQuantity)
                  .div(stockQuantity),
              )
            : money(row.unitCost);

        const lineTotalCost =
          row.sourceUnitCost !== undefined
            ? total(sourceQuantity, row.sourceUnitCost)
            : total(stockQuantity, canonicalUnitCost);

        await tx.inventoryStockDocumentLine.create({
          data: {
            businessId,
            documentId: id,
            lineNo: lineNo++,
            itemId: item.id,
            sourceLocationId: lineSourceLocationId,
            destinationLocationId: lineDestinationLocationId,
            sourceQuantity,
            sourceUnitId,
            stockQuantity,
            stockUnitId: item.stockUnitId,
            unitCost: canonicalUnitCost,
            totalCost: lineTotalCost,
            batchNo: clean(row.batchNo, 120) || null,
            expiryDate: row.expiryDate ? new Date(row.expiryDate) : null,
            reasonId: row.reasonId || null,
            note: clean(row.note, 500) || null,
          },
        });
      }

      const updated = await tx.inventoryStockDocument.findUnique({
        where: { id },
        include: {
          sourceLocation: true,
          destinationLocation: true,
          outlet: { select: { id: true, name: true } },
          lines: {
            include: {
              item: true,
              sourceLocation: true,
              destinationLocation: true,
              sourceUnit: true,
              stockUnit: true,
              reason: true,
            },
            orderBy: { lineNo: 'asc' },
          },
        },
      });

      if (!updated) {
        throw new NotFoundException('Inventory document not found.');
      }

      const after = {
        documentDate: updated.documentDate.toISOString(),
        sourceLocationId: updated.sourceLocationId,
        destinationLocationId: updated.destinationLocationId,
        reason: updated.reason,
        note: updated.note,
        version: updated.version,
        lines: updated.lines.map((line) => ({
          lineNo: line.lineNo,
          itemId: line.itemId,
          sourceLocationId: line.sourceLocationId,
          destinationLocationId: line.destinationLocationId,
          sourceQuantity: line.sourceQuantity.toString(),
          sourceUnitId: line.sourceUnitId,
          stockQuantity: line.stockQuantity.toString(),
          stockUnitId: line.stockUnitId,
          unitCost: line.unitCost.toString(),
          batchNo: line.batchNo,
          expiryDate: line.expiryDate?.toISOString() || null,
          reasonId: line.reasonId,
          note: line.note,
        })),
      } as Prisma.InputJsonValue;

      await audit(tx, {
        businessId,
        outletId: updated.outletId,
        locationId:
          updated.sourceLocationId || updated.destinationLocationId,
        entityType: 'InventoryStockDocument',
        entityId: id,
        action: 'UPDATED',
        actor,
        before,
        after,
        metadata: {
          documentNo: updated.documentNo,
          version: updated.version,
          lineCount: updated.lines.length,
          draftOnly: true,
        } as Prisma.InputJsonValue,
      });

      return updated;
    });
  }

  async submitDocument(
    businessId: string,
    id: string,
    action: InventoryDocumentActionDto,
    actor: InventoryActor,
    options: {
      trustedIntegration?: InventoryTrustedIntegration;
      selectedOutletId?: string | null;
    } = {},
  ) {
    await this.requireOperational(businessId, options.selectedOutletId || null);
    if (options.trustedIntegration) {
      await this.requireTrustedIntegrationDocument(
        businessId,
        id,
        options.trustedIntegration,
      );
    } else {
      const permissionScope = await this.requireDocumentPermission(
        businessId,
        id,
        actor,
      );
      this.assertDocumentSelectedOutlet(
        permissionScope,
        options.selectedOutletId,
      );
    }
    return this.prisma.$transaction(async (tx) => {
      const document = await tx.inventoryStockDocument.findFirst({
        where: { id, businessId },
      });
      if (!document) throw new NotFoundException('Inventory document not found.');
      if (document.status !== InventoryStockDocumentStatus.DRAFT) {
        throw new BadRequestException('Only draft documents can be submitted.');
      }
      if (action.version !== undefined && action.version !== document.version) {
        throw new ConflictException('Inventory document changed. Refresh and retry.');
      }
      const changed = await tx.inventoryStockDocument.updateMany({
        where: {
          id,
          businessId,
          status: InventoryStockDocumentStatus.DRAFT,
          version: document.version,
        },
        data: {
          status: InventoryStockDocumentStatus.SUBMITTED,
          submittedByUserId: actorId(actor),
          submittedAt: new Date(),
          reason: clean(action.reason, 500) || document.reason,
          version: { increment: 1 },
        },
      });
      if (changed.count !== 1) {
        throw new ConflictException('Inventory document changed. Refresh and retry.');
      }
      const updated = await tx.inventoryStockDocument.findUniqueOrThrow({
        where: { id },
      });
      await audit(tx, {
        businessId,
        entityType: 'InventoryStockDocument',
        entityId: id,
        action: 'SUBMITTED',
        reason: action.reason,
        actor,
      });
      return updated;
    });
  }

  async approveDocument(
    businessId: string,
    id: string,
    action: InventoryDocumentActionDto,
    actor: InventoryActor,
    options: {
      trustedIntegration?: InventoryTrustedIntegration;
      allowSameActorApproval?: boolean;
      selectedOutletId?: string | null;
    } = {},
  ) {
    await this.requireOperational(businessId, options.selectedOutletId || null);
    let documentPermissionScope: any = null;
    if (options.trustedIntegration) {
      await this.requireTrustedIntegrationDocument(
        businessId,
        id,
        options.trustedIntegration,
      );
    } else {
      documentPermissionScope = await this.requireDocumentPermission(
        businessId,
        id,
        actor,
      );
      this.assertDocumentSelectedOutlet(
        documentPermissionScope,
        options.selectedOutletId,
      );
    }

    const workflowPolicy = options.trustedIntegration
      ? null
      : await this.workflowPolicy(
          businessId,
          options.selectedOutletId ||
            documentPermissionScope?.outletId ||
            documentPermissionScope?.sourceLocation?.outletId ||
            documentPermissionScope?.destinationLocation?.outletId ||
            null,
        );

    return this.prisma.$transaction(async (tx) => {
      const document = await tx.inventoryStockDocument.findFirst({
        where: { id, businessId },
      });
      if (!document) throw new NotFoundException('Inventory document not found.');
      if (document.status !== InventoryStockDocumentStatus.SUBMITTED) {
        throw new BadRequestException('Only submitted documents can be approved.');
      }
      const sameActorApproval =
        Boolean(document.submittedByUserId) &&
        document.submittedByUserId === actorId(actor);
      const trustedProcurementSameActorApproval =
        options.trustedIntegration === 'PROCUREMENT_GRN' &&
        options.allowSameActorApproval === true;

      const sameActorApprovalAllowedByWorkflowPolicy = Boolean(
        sameActorApproval &&
          !options.trustedIntegration &&
          workflowPolicy &&
          !workflowPolicy.independentDocumentApproval,
      );

      if (
        sameActorApproval &&
        !trustedProcurementSameActorApproval &&
        !sameActorApprovalAllowedByWorkflowPolicy
      ) {
        throw new ForbiddenException(
          'Independent Inventory document approval is enabled. Another authorized user must approve this document.',
        );
      }
      if (action.version !== undefined && action.version !== document.version) {
        throw new ConflictException('Inventory document changed. Refresh and retry.');
      }
      const changed = await tx.inventoryStockDocument.updateMany({
        where: {
          id,
          businessId,
          status: InventoryStockDocumentStatus.SUBMITTED,
          version: document.version,
        },
        data: {
          status: InventoryStockDocumentStatus.APPROVED,
          approvedByUserId: actorId(actor),
          approvedAt: new Date(),
          reason: clean(action.reason, 500) || document.reason,
          version: { increment: 1 },
        },
      });
      if (changed.count !== 1) {
        throw new ConflictException('Inventory document changed. Refresh and retry.');
      }
      const updated = await tx.inventoryStockDocument.findUniqueOrThrow({
        where: { id },
      });
      await audit(tx, {
        businessId,
        entityType: 'InventoryStockDocument',
        entityId: id,
        action: 'APPROVED',
        reason: action.reason,
        actor,
        metadata:
          options.trustedIntegration || sameActorApprovalAllowedByWorkflowPolicy
            ? ({
                ...(options.trustedIntegration
                  ? {
                      trustedIntegration: options.trustedIntegration,
                      sameActorApprovalAllowedByDomainPolicy:
                        trustedProcurementSameActorApproval,
                    }
                  : {}),
                ...(sameActorApprovalAllowedByWorkflowPolicy
                  ? {
                      sameActorApprovalAllowedByWorkflowPolicy: true,
                      independentDocumentApproval: false,
                    }
                  : {}),
              } as Prisma.InputJsonValue)
            : undefined,
      });
      return updated;
    });
  }

  async postDocument(
    businessId: string,
    id: string,
    action: InventoryDocumentActionDto,
    actor: InventoryActor,
    selectedOutletId?: string | null,
  ) {
    await this.requireOperational(businessId, selectedOutletId || null);
    const permissionScope = await this.requireDocumentPermission(
      businessId,
      id,
      actor,
    );
    this.assertDocumentSelectedOutlet(permissionScope, selectedOutletId);
    const posted = await this.prisma.$transaction(async (tx) => {
      const current = await tx.inventoryStockDocument.findFirst({
        where: { id, businessId },
        select: { version: true, reason: true },
      });
      if (!current) throw new NotFoundException('Inventory document not found.');
      if (action.version !== undefined && action.version !== current.version) {
        throw new ConflictException('Inventory document changed. Refresh and retry.');
      }
      if (action.reason) {
        await tx.inventoryStockDocument.update({
          where: { id },
          data: { reason: clean(action.reason, 500) },
        });
      }
      return postDocumentTx(tx, businessId, id, actor);
    });

    if (posted?.id) {
      await this.financeBridge.captureInventoryStockDocumentHandoff(
        businessId,
        posted.id,
        {
          actorUserId: actorId(actor) || undefined,
          actorName: actorName(actor),
          reason: `Inventory document ${posted.documentNo} posted`,
        },
      );
    }

    return posted;
  }

  async cancelDocument(
    businessId: string,
    id: string,
    action: InventoryDocumentActionDto,
    actor: InventoryActor,
    options: {
      trustedIntegration?: InventoryTrustedIntegration;
      selectedOutletId?: string | null;
    } = {},
  ) {
    await this.requireOperational(businessId, options.selectedOutletId || null);
    if (options.trustedIntegration) {
      await this.requireTrustedIntegrationDocument(
        businessId,
        id,
        options.trustedIntegration,
      );
    } else {
      const permissionScope = await this.requireDocumentPermission(
        businessId,
        id,
        actor,
      );
      this.assertDocumentSelectedOutlet(
        permissionScope,
        options.selectedOutletId,
      );
    }
    if (!clean(action.reason, 500)) {
      throw new BadRequestException('Cancellation reason is required.');
    }
    return this.prisma.$transaction(async (tx) => {
      const document = await tx.inventoryStockDocument.findFirst({
        where: { id, businessId },
      });
      if (!document) throw new NotFoundException('Inventory document not found.');
      if (
        document.status === InventoryStockDocumentStatus.POSTED ||
        document.status === InventoryStockDocumentStatus.REVERSED
      ) {
        throw new BadRequestException(
          'Posted documents must be reversed, not cancelled.',
        );
      }
      if (document.status === InventoryStockDocumentStatus.CANCELLED) {
        return document;
      }
      const changed = await tx.inventoryStockDocument.updateMany({
        where: {
          id,
          businessId,
          status: document.status,
          version: document.version,
        },
        data: {
          status: InventoryStockDocumentStatus.CANCELLED,
          cancelledAt: new Date(),
          cancelledByUserId: actorId(actor),
          reason: clean(action.reason, 500),
          version: { increment: 1 },
        },
      });
      if (changed.count !== 1) {
        throw new ConflictException('Inventory document changed. Refresh and retry.');
      }
      const updated = await tx.inventoryStockDocument.findUniqueOrThrow({
        where: { id },
      });
      await audit(tx, {
        businessId,
        entityType: 'InventoryStockDocument',
        entityId: id,
        action: 'CANCELLED',
        reason: action.reason,
        actor,
      });
      return updated;
    });
  }

  async postProcurementSupplierReturnDocumentTx(
    tx: Prisma.TransactionClient,
    businessId: string,
    supplierReturnId: string,
    lines: Array<{
      supplierReturnLineId: string;
      itemId: string;
      sourceLocationId: string;
      sourceUnitId?: string | null;
      quantity: Prisma.Decimal;
      inventoryBatchId?: string | null;
      note?: string | null;
    }>,
    actor: InventoryActor,
  ) {
    const returnRows = await tx.$queryRaw<Array<{ id: string; outletId: string | null }>>(Prisma.sql`
      SELECT "id", "outletId"
      FROM "ProcurementSupplierReturn"
      WHERE "id" = ${supplierReturnId}
        AND "businessId" = ${businessId}
        AND "status" = 'APPROVED'::"ProcurementSupplierReturnStatus"
      LIMIT 1
    `);
    const supplierReturn = returnRows[0];
    if (!supplierReturn) {
      throw new ForbiddenException('Approved Procurement Supplier Return evidence is required.');
    }
    if (!lines.length) throw new BadRequestException('Supplier Return has no stock lines.');

    const idempotencyKey = `PROCUREMENT_SUPPLIER_RETURN:${supplierReturnId}`;
    const existing = await tx.inventoryStockDocument.findFirst({
      where: { businessId, idempotencyKey },
      include: { lines: true },
    });
    if (existing) {
      if (existing.status === InventoryStockDocumentStatus.POSTED) return existing;
      throw new ConflictException('Supplier Return Inventory document already exists but is not posted.');
    }

    const documentNo = await nextDocumentNumber(
      tx,
      businessId,
      InventoryStockDocumentType.RETURN_TO_SUPPLIER,
    );
    const document = await tx.inventoryStockDocument.create({
      data: {
        businessId,
        outletId: supplierReturn.outletId,
        documentNo,
        documentType: InventoryStockDocumentType.RETURN_TO_SUPPLIER,
        status: InventoryStockDocumentStatus.APPROVED,
        sourceLocationId: lines[0].sourceLocationId,
        documentDate: new Date(),
        referenceType: 'PROCUREMENT_SUPPLIER_RETURN',
        referenceId: supplierReturnId,
        reason: 'Supplier Return posted from Procurement',
        note: `Procurement Supplier Return ${supplierReturnId}`,
        idempotencyKey,
        createdByUserId: actorId(actor),
        submittedByUserId: actorId(actor),
        approvedByUserId: actorId(actor),
        createdByName: actorName(actor),
        submittedAt: new Date(),
        approvedAt: new Date(),
      },
    });

    const affectedItems = new Set<string>();
    const movementIds: string[] = [];
    let lineNo = 1;
    for (const row of lines) {
      const item = await requireCanonicalItem(tx, businessId, row.itemId);
      const sourceUnitId = row.sourceUnitId || item.stockUnitId;
      if (!sourceUnitId || !item.stockUnitId) {
        throw new BadRequestException(`Stock unit is missing for ${item.name}.`);
      }
      const sourceQuantity = qty(row.quantity);
      const stockQuantity =
        sourceUnitId === item.stockUnitId
          ? sourceQuantity
          : await convertQuantity(tx, {
              businessId,
              itemId: item.id,
              quantity: sourceQuantity,
              fromUnitId: sourceUnitId,
              toUnitId: item.stockUnitId,
            });
      if (stockQuantity.lte(0)) throw new BadRequestException('Supplier Return quantity must be greater than zero.');
      if (item.batchTracking && !row.inventoryBatchId) {
        throw new BadRequestException(`Original batch evidence is required to return ${item.name}.`);
      }
      let batchNo: string | null = null;
      let expiryDate: Date | null = null;
      if (row.inventoryBatchId) {
        const batch = await tx.inventoryStockBatch.findFirst({
          where: {
            id: row.inventoryBatchId,
            businessId,
            itemId: item.id,
            locationId: row.sourceLocationId,
          },
          select: { id: true, batchNo: true, expiryDate: true },
        });
        if (!batch) throw new BadRequestException(`Original batch is unavailable for ${item.name}.`);
        batchNo = batch.batchNo;
        expiryDate = batch.expiryDate;
      }
      const documentLine = await tx.inventoryStockDocumentLine.create({
        data: {
          businessId,
          documentId: document.id,
          lineNo: lineNo++,
          itemId: item.id,
          sourceLocationId: row.sourceLocationId,
          sourceQuantity,
          sourceUnitId,
          stockQuantity,
          stockUnitId: item.stockUnitId,
          unitCost: 0,
          totalCost: 0,
          batchNo,
          expiryDate,
          note: clean(row.note, 500) || `Supplier Return line ${row.supplierReturnLineId}`,
        },
      });
      const posted = await postOutbound(tx, {
        businessId,
        item,
        locationId: row.sourceLocationId,
        documentLineId: documentLine.id,
        documentType: InventoryStockDocumentType.RETURN_TO_SUPPLIER,
        quantity: stockQuantity,
        sourceQuantity,
        sourceUnitId,
        note: row.note,
        referenceType: 'PROCUREMENT_SUPPLIER_RETURN',
        referenceId: supplierReturnId,
        requiredBatchId: row.inventoryBatchId || null,
        actor,
      });
      await tx.inventoryStockDocumentLine.update({
        where: { id: documentLine.id },
        data: { unitCost: posted.unitCost, totalCost: posted.totalCost },
      });
      movementIds.push(posted.movement.id);
      affectedItems.add(item.id);
    }
    for (const itemId of affectedItems) {
      await refreshLegacyItemProjection(tx, businessId, itemId);
    }
    const postedAt = new Date();
    await tx.inventoryStockDocument.update({
      where: { id: document.id },
      data: {
        status: InventoryStockDocumentStatus.POSTED,
        postedAt,
        postedByUserId: actorId(actor),
        postedByName: actorName(actor),
        version: { increment: 1 },
      },
    });
    await ensureInventoryFinanceHandoffTx(
      tx,
      businessId,
      document.id,
      InventoryStockDocumentType.RETURN_TO_SUPPLIER,
      'PROCUREMENT_SUPPLIER_RETURN',
    );
    await audit(tx, {
      businessId,
      outletId: supplierReturn.outletId,
      locationId: lines[0].sourceLocationId,
      entityType: 'InventoryStockDocument',
      entityId: document.id,
      action: 'POSTED',
      reason: 'Procurement Supplier Return',
      actor,
      metadata: {
        supplierReturnId,
        movementIds,
        lineCount: lines.length,
      } as Prisma.InputJsonValue,
    });
    return tx.inventoryStockDocument.findUnique({
      where: { id: document.id },
      include: { lines: { include: { postedMovements: { include: { batchAllocations: true } } } } },
    });
  }

  async postProcurementSupplierReplacementDocumentTx(
    tx: Prisma.TransactionClient,
    businessId: string,
    supplierReturnId: string,
    supplierId: string,
    evidence: {
      receiptDate?: Date | null;
      supplierDeliveryNote?: string | null;
      notes?: string | null;
    },
    lines: Array<{
      supplierReturnLineId: string;
      itemId: string;
      destinationLocationId: string;
      sourceUnitId?: string | null;
      quantity: Prisma.Decimal;
      stockUnitCost: Prisma.Decimal;
      batchNo?: string | null;
      expiryDate?: Date | null;
      note?: string | null;
    }>,
    actor: InventoryActor,
  ) {
    const returnRows = await tx.$queryRaw<Array<{ id: string; outletId: string | null }>>(Prisma.sql`
      SELECT "id", "outletId"
      FROM "ProcurementSupplierReturn"
      WHERE "id" = ${supplierReturnId}
        AND "businessId" = ${businessId}
        AND "status" = 'POSTED'::"ProcurementSupplierReturnStatus"
        AND "resolution" = 'REPLACEMENT'::"ProcurementSupplierReturnResolution"
        AND "resolutionStatus" = 'PENDING'::"ProcurementSupplierReturnResolutionStatus"
      LIMIT 1
    `);
    const supplierReturn = returnRows[0];
    if (!supplierReturn) {
      throw new ForbiddenException('Open replacement Supplier Return evidence is required.');
    }
    if (!lines.length) throw new BadRequestException('Replacement receipt has no stock lines.');

    const idempotencyKey = `PROCUREMENT_SUPPLIER_RETURN_REPLACEMENT:${supplierReturnId}`;
    const existing = await tx.inventoryStockDocument.findFirst({
      where: { businessId, idempotencyKey },
      include: { lines: true },
    });
    if (existing) {
      if (existing.status === InventoryStockDocumentStatus.POSTED) return existing;
      throw new ConflictException('Replacement Inventory document already exists but is not posted.');
    }

    const documentNo = await nextDocumentNumber(tx, businessId, InventoryStockDocumentType.RECEIPT);
    const document = await tx.inventoryStockDocument.create({
      data: {
        businessId,
        outletId: supplierReturn.outletId,
        documentNo,
        documentType: InventoryStockDocumentType.RECEIPT,
        status: InventoryStockDocumentStatus.APPROVED,
        destinationLocationId: lines[0].destinationLocationId,
        documentDate: evidence.receiptDate || new Date(),
        referenceType: 'PROCUREMENT_SUPPLIER_RETURN_REPLACEMENT',
        referenceId: supplierReturnId,
        reason: 'No-charge Supplier replacement received',
        note:
          clean(evidence.notes, 1000) ||
          (clean(evidence.supplierDeliveryNote, 180)
            ? `Replacement delivery ${clean(evidence.supplierDeliveryNote, 180)}`
            : `Replacement for Procurement Supplier Return ${supplierReturnId}`),
        idempotencyKey,
        createdByUserId: actorId(actor),
        submittedByUserId: actorId(actor),
        approvedByUserId: actorId(actor),
        createdByName: actorName(actor),
        submittedAt: new Date(),
        approvedAt: new Date(),
      },
    });

    const affectedItems = new Set<string>();
    const movementIds: string[] = [];
    let lineNo = 1;
    for (const row of lines) {
      const item = await requireCanonicalItem(tx, businessId, row.itemId);
      const sourceUnitId = row.sourceUnitId || item.stockUnitId;
      if (!sourceUnitId || !item.stockUnitId) throw new BadRequestException(`Stock unit is missing for ${item.name}.`);
      const sourceQuantity = qty(row.quantity);
      const stockQuantity = sourceUnitId === item.stockUnitId
        ? sourceQuantity
        : await convertQuantity(tx, {
            businessId,
            itemId: item.id,
            quantity: sourceQuantity,
            fromUnitId: sourceUnitId,
            toUnitId: item.stockUnitId,
          });
      const documentLine = await tx.inventoryStockDocumentLine.create({
        data: {
          businessId,
          documentId: document.id,
          lineNo: lineNo++,
          itemId: item.id,
          destinationLocationId: row.destinationLocationId,
          sourceQuantity,
          sourceUnitId,
          stockQuantity,
          stockUnitId: item.stockUnitId,
          unitCost: row.stockUnitCost,
          totalCost: total(stockQuantity, row.stockUnitCost),
          batchNo: clean(row.batchNo, 120) || null,
          expiryDate: row.expiryDate || null,
          note: clean(row.note, 500) || `Replacement for Supplier Return line ${row.supplierReturnLineId}`,
        },
      });
      const posted = await postInbound(tx, {
        businessId,
        item,
        locationId: row.destinationLocationId,
        documentLineId: documentLine.id,
        documentType: InventoryStockDocumentType.RECEIPT,
        quantity: stockQuantity,
        sourceQuantity,
        sourceUnitId,
        unitCost: row.stockUnitCost,
        batchNo: row.batchNo || null,
        expiryDate: row.expiryDate || null,
        note: row.note,
        referenceType: 'PROCUREMENT_SUPPLIER_RETURN_REPLACEMENT',
        referenceId: supplierReturnId,
        supplierId,
        actor,
      });
      await tx.inventoryStockDocumentLine.update({
        where: { id: documentLine.id },
        data: { unitCost: posted.unitCost, totalCost: posted.totalCost },
      });
      movementIds.push(posted.movement.id);
      affectedItems.add(item.id);
    }
    for (const itemId of affectedItems) await refreshLegacyItemProjection(tx, businessId, itemId);
    await tx.inventoryStockDocument.update({
      where: { id: document.id },
      data: {
        status: InventoryStockDocumentStatus.POSTED,
        postedAt: new Date(),
        postedByUserId: actorId(actor),
        postedByName: actorName(actor),
        version: { increment: 1 },
      },
    });
    await ensureInventoryFinanceHandoffTx(
      tx,
      businessId,
      document.id,
      InventoryStockDocumentType.RECEIPT,
      'PROCUREMENT_SUPPLIER_RETURN_REPLACEMENT',
    );
    await audit(tx, {
      businessId,
      outletId: supplierReturn.outletId,
      locationId: lines[0].destinationLocationId,
      entityType: 'InventoryStockDocument',
      entityId: document.id,
      action: 'POSTED',
      reason: 'Procurement Supplier replacement',
      actor,
      metadata: { supplierReturnId, movementIds, lineCount: lines.length } as Prisma.InputJsonValue,
    });
    return tx.inventoryStockDocument.findUnique({
      where: { id: document.id },
      include: { lines: { include: { postedMovements: { include: { batchAllocations: true } } } } },
    });
  }

  async reverseProcurementSupplierReturnDocumentTx(
    tx: Prisma.TransactionClient,
    businessId: string,
    id: string,
    action: InventoryDocumentActionDto,
    actor: InventoryActor,
  ) {
    const current = await tx.inventoryStockDocument.findFirst({
      where: { id, businessId },
      select: { id: true, version: true, status: true, documentType: true, referenceType: true, referenceId: true },
    });
    if (!current) throw new NotFoundException('Inventory document not found.');
    if (
      current.documentType !== InventoryStockDocumentType.RETURN_TO_SUPPLIER ||
      current.referenceType !== 'PROCUREMENT_SUPPLIER_RETURN' ||
      !current.referenceId
    ) {
      throw new ForbiddenException('Only a Procurement Supplier Return document can be reversed through Procurement.');
    }
    if (action.version !== undefined && action.version !== current.version) {
      throw new ConflictException('Inventory document changed. Refresh and retry.');
    }
    if (current.status === InventoryStockDocumentStatus.REVERSED) {
      throw new ConflictException('Supplier Return Inventory document is already reversed.');
    }
    if (current.status !== InventoryStockDocumentStatus.POSTED) {
      throw new ConflictException('Supplier Return Inventory document is not reversible.');
    }
    return reverseDocumentTx(tx, businessId, id, action, actor);
  }

  async postRoutineProcurementReceiptDocumentTx(
    tx: Prisma.TransactionClient,
    businessId: string,
    id: string,
    action: InventoryDocumentActionDto,
    actor: InventoryActor,
  ) {
    const current = await tx.inventoryStockDocument.findFirst({
      where: { id, businessId },
      select: {
        id: true,
        version: true,
        status: true,
        documentType: true,
        referenceType: true,
        referenceId: true,
        reason: true,
      },
    });
    if (!current) throw new NotFoundException('Inventory document not found.');
    if (
      current.documentType !== InventoryStockDocumentType.RECEIPT ||
      current.referenceType !== 'PROCUREMENT_GRN' ||
      !current.referenceId
    ) {
      throw new ForbiddenException(
        'Only a Procurement GRN receipt document can use routine direct posting.',
      );
    }
    if (current.status === InventoryStockDocumentStatus.POSTED) {
      return tx.inventoryStockDocument.findUnique({
        where: { id },
        include: { lines: true },
      });
    }
    if (current.status !== InventoryStockDocumentStatus.DRAFT) {
      throw new ConflictException(
        'Routine direct posting is only available for a new draft Procurement receipt.',
      );
    }
    if (action.version !== undefined && action.version !== current.version) {
      throw new ConflictException('Inventory document changed. Refresh and retry.');
    }

    const now = new Date();
    const changed = await tx.inventoryStockDocument.updateMany({
      where: {
        id,
        businessId,
        version: current.version,
        status: InventoryStockDocumentStatus.DRAFT,
      },
      data: {
        status: InventoryStockDocumentStatus.APPROVED,
        submittedByUserId: actorId(actor),
        submittedAt: now,
        approvedByUserId: actorId(actor),
        approvedAt: now,
        reason: clean(action.reason, 500) || current.reason,
        version: { increment: 1 },
      },
    });
    if (changed.count !== 1) {
      throw new ConflictException(
        'Inventory receipt changed before routine posting. Refresh and retry.',
      );
    }

    await audit(tx, {
      businessId,
      entityType: 'InventoryStockDocument',
      entityId: id,
      action: 'ROUTINE_DIRECT_APPROVED',
      reason: action.reason,
      actor,
      metadata: {
        trustedIntegration: 'PROCUREMENT_GRN',
        independentApprovalBypassedByPolicy: true,
      } as Prisma.InputJsonValue,
    });

    return postDocumentTx(tx, businessId, id, actor, {
      allowStatus: [InventoryStockDocumentStatus.APPROVED],
    });
  }

  async postProcurementReceiptDocumentTx(
    tx: Prisma.TransactionClient,
    businessId: string,
    id: string,
    action: InventoryDocumentActionDto,
    actor: InventoryActor,
  ) {
    const current = await tx.inventoryStockDocument.findFirst({
      where: { id, businessId },
      select: {
        id: true,
        version: true,
        status: true,
        documentType: true,
        referenceType: true,
        referenceId: true,
        reason: true,
      },
    });
    if (!current) throw new NotFoundException('Inventory document not found.');
    if (
      current.documentType !== InventoryStockDocumentType.RECEIPT ||
      current.referenceType !== 'PROCUREMENT_GRN' ||
      !current.referenceId
    ) {
      throw new ForbiddenException(
        'Only a Procurement GRN receipt document can be posted through Procurement.',
      );
    }
    if (action.version !== undefined && action.version !== current.version) {
      throw new ConflictException('Inventory document changed. Refresh and retry.');
    }
    if (current.status === InventoryStockDocumentStatus.POSTED) {
      return tx.inventoryStockDocument.findUnique({
        where: { id },
        include: { lines: true },
      });
    }
    if (current.status !== InventoryStockDocumentStatus.APPROVED) {
      throw new ConflictException(
        'Inventory receipt document is not approved for posting.',
      );
    }
    if (action.reason) {
      await tx.inventoryStockDocument.update({
        where: { id },
        data: { reason: clean(action.reason, 500) },
      });
    }
    return postDocumentTx(tx, businessId, id, actor);
  }

  async reverseProcurementReceiptDocumentTx(
    tx: Prisma.TransactionClient,
    businessId: string,
    id: string,
    action: InventoryDocumentActionDto,
    actor: InventoryActor,
  ) {
    const current = await tx.inventoryStockDocument.findFirst({
      where: { id, businessId },
      select: {
        id: true,
        version: true,
        status: true,
        documentType: true,
        referenceType: true,
        referenceId: true,
        reversalDocument: { select: { id: true } },
      },
    });
    if (!current) throw new NotFoundException('Inventory document not found.');
    if (
      current.documentType !== InventoryStockDocumentType.RECEIPT ||
      current.referenceType !== 'PROCUREMENT_GRN' ||
      !current.referenceId
    ) {
      throw new ForbiddenException(
        'Only a Procurement GRN receipt document can be reversed through Procurement.',
      );
    }
    if (action.version !== undefined && action.version !== current.version) {
      throw new ConflictException('Inventory document changed. Refresh and retry.');
    }
    if (current.status === InventoryStockDocumentStatus.REVERSED) {
      if (current.reversalDocument?.id) {
        return tx.inventoryStockDocument.findUnique({
          where: { id: current.reversalDocument.id },
          include: { lines: true },
        });
      }
      throw new ConflictException('Inventory receipt is already reversed.');
    }
    if (current.status !== InventoryStockDocumentStatus.POSTED) {
      throw new ConflictException('Inventory receipt document is not reversible.');
    }
    return reverseDocumentTx(tx, businessId, id, action, actor);
  }

  async reverseDocument(
    businessId: string,
    id: string,
    action: InventoryDocumentActionDto,
    actor: InventoryActor,
    selectedOutletId?: string | null,
  ) {
    await this.requireOperational(businessId, selectedOutletId || null);
    const permissionScope = await this.requireDocumentPermission(
      businessId,
      id,
      actor,
    );
    this.assertDocumentSelectedOutlet(permissionScope, selectedOutletId);
    await this.requirePermission(
      businessId,
      actor,
      'inventory.reversal.create',
      selectedOutletId || permissionScope.outletId || null,
    );

    const current = await this.prisma.inventoryStockDocument.findFirst({
      where: { id, businessId },
      select: {
        id: true,
        documentNo: true,
        referenceType: true,
        referenceId: true,
      },
    });
    if (!current) throw new NotFoundException('Inventory document not found.');

    if (
      current.referenceType &&
      current.referenceType.startsWith('PROCUREMENT_')
    ) {
      throw new ForbiddenException({
        code: 'INVENTORY_PROCUREMENT_DOCUMENT_REVERSAL_PROCUREMENT_OWNED',
        message:
          'This Inventory document is controlled by Procurement. Reverse it from its owning Procurement workflow so stock and commercial history remain synchronized.',
        documentNo: current.documentNo,
        referenceType: current.referenceType,
        referenceId: current.referenceId,
      });
    }

    const reversal = await this.prisma.$transaction((tx) =>
      reverseDocumentTx(tx, businessId, id, action, actor),
    );

    if (reversal?.id) {
      await this.financeBridge.captureInventoryStockDocumentHandoff(
        businessId,
        reversal.id,
        {
          actorUserId: actorId(actor) || undefined,
          actorName: actorName(actor),
          reason: `Inventory document reversal ${reversal.documentNo} posted`,
        },
      );
    }

    return reversal;
  }

  async createStockCount(
    businessId: string,
    dto: CreateStockCountDto,
    actor: InventoryActor,
    selectedOutletId?: string | null,
  ) {
    const locationScope = await this.prisma.inventoryLocation.findFirst({
      where: { id: dto.locationId, businessId },
      select: { outletId: true },
    });
    if (!locationScope) throw new NotFoundException('Inventory store not found.');

    if (
      dto.outletId &&
      locationScope.outletId &&
      dto.outletId !== locationScope.outletId
    ) {
      throw new BadRequestException(
        'Stock count outlet must match the selected inventory store.',
      );
    }

    const effectiveOutletId = dto.outletId || locationScope.outletId || null;
    this.assertSelectedOutletMatch(
      selectedOutletId,
      effectiveOutletId,
      'Inventory stock count',
    );
    await this.requireOperational(
      businessId,
      selectedOutletId || effectiveOutletId,
    );
    await this.requirePermission(
      businessId,
      actor,
      'inventory.count.manage',
      effectiveOutletId,
    );

    return this.prisma.$transaction(async (tx) => {
      const location = await requireLocation(tx, businessId, dto.locationId);
      const balances = await tx.inventoryStockBalance.findMany({
        where: {
          businessId,
          locationId: location.id,
          item: {
            isActive: true,
            isTrashed: false,
          },
        },
        include: {
          item: true,
        },
        orderBy: { item: { name: 'asc' } },
      });
      if (!balances.length) {
        throw new BadRequestException(
          'This store has no inventory balances to count.',
        );
      }
      const count = await tx.inventoryStockCount.create({
        data: {
          businessId,
          outletId: dto.outletId || location.outletId || null,
          locationId: location.id,
          countNo: `CNT-PENDING-${Date.now()}`,
          status: InventoryStockCountStatus.IN_PROGRESS,
          snapshotAt: new Date(),
          startedAt: new Date(),
          createdByUserId: actorId(actor),
          note: clean(dto.note, 1000) || null,
        },
      });
      const countNo = `CNT-${new Date().toISOString().slice(0, 10).replaceAll('-', '')}-${count.id.slice(-6).toUpperCase()}`;
      await tx.inventoryStockCount.update({
        where: { id: count.id },
        data: { countNo },
      });
      for (const balance of balances) {
        await tx.inventoryStockCountLine.create({
          data: {
            businessId,
            stockCountId: count.id,
            itemId: balance.itemId,
            unitId: balance.item.stockUnitId,
            expectedQuantity: balance.quantityOnHand,
            expectedUnitCost: balance.averageUnitCost,
          },
        });
      }
      await audit(tx, {
        businessId,
        outletId: count.outletId,
        locationId: location.id,
        entityType: 'InventoryStockCount',
        entityId: count.id,
        action: 'STARTED',
        actor,
        metadata: {
          countNo,
          lineCount: balances.length,
        } as Prisma.InputJsonValue,
      });
      return tx.inventoryStockCount.findUnique({
        where: { id: count.id },
        include: {
          location: true,
          lines: {
            include: { item: true, unit: true },
            orderBy: { item: { name: 'asc' } },
          },
        },
      });
    });
  }

  async stockCounts(
    businessId: string,
    locationId?: string | null,
    outletId?: string | null,
  ) {
    await this.requireOperational(businessId, outletId || null);
    return this.prisma.inventoryStockCount.findMany({
      where: {
        businessId,
        ...(locationId ? { locationId } : {}),
        ...(outletId
          ? {
              OR: [
                { outletId },
                { location: { outletId } },
                { location: { scope: 'BUSINESS' } },
              ],
            }
          : {}),
      },
      include: {
        location: true,
        outlet: { select: { id: true, name: true } },
        _count: { select: { lines: true } },
      },
      orderBy: { createdAt: 'desc' },
      take: 100,
    });
  }

  async stockCount(
    businessId: string,
    id: string,
    outletId?: string | null,
  ) {
    await this.requireOperational(businessId, outletId || null);
    const count = await this.prisma.inventoryStockCount.findFirst({
      where: {
        id,
        businessId,
        ...(outletId
          ? {
              OR: [
                { outletId },
                { location: { outletId } },
                { location: { scope: 'BUSINESS' } },
              ],
            }
          : {}),
      },
      include: {
        location: true,
        outlet: { select: { id: true, name: true } },
        lines: {
          include: {
            item: true,
            unit: true,
          },
          orderBy: { item: { name: 'asc' } },
        },
      },
    });
    if (!count) throw new NotFoundException('Stock count not found.');
    return count;
  }

  async updateStockCountLine(
    businessId: string,
    countId: string,
    lineId: string,
    dto: UpdateStockCountLineDto,
    actor: InventoryActor,
    selectedOutletId?: string | null,
  ) {
    await this.requireOperational(businessId, selectedOutletId || null);
    const countScope = await this.requireStockCountPermission(
      businessId,
      countId,
      actor,
    );
    this.assertSelectedOutletMatch(
      selectedOutletId,
      countScope.outletId || countScope.location?.outletId || null,
      'Inventory stock count',
    );
    return this.prisma.$transaction(async (tx) => {
      const count = await tx.inventoryStockCount.findFirst({
        where: { id: countId, businessId },
      });
      if (!count) throw new NotFoundException('Stock count not found.');
      if (
        count.status !== InventoryStockCountStatus.IN_PROGRESS &&
        count.status !== InventoryStockCountStatus.DRAFT
      ) {
        throw new BadRequestException(
          'Only an in-progress stock count can be edited.',
        );
      }
      const line = await tx.inventoryStockCountLine.findFirst({
        where: { id: lineId, stockCountId: countId, businessId },
      });
      if (!line) throw new NotFoundException('Stock count line not found.');
      const counted = qty(dto.countedQuantity);
      if (counted.lt(0)) {
        throw new BadRequestException('Counted quantity cannot be negative.');
      }
      const updated = await tx.inventoryStockCountLine.update({
        where: { id: line.id },
        data: {
          countedQuantity: counted,
          varianceQuantity: qty(counted.minus(qty(line.expectedQuantity))),
          note: clean(dto.note, 500) || line.note,
          countedByUserId: actorId(actor),
          countedAt: new Date(),
        },
      });
      return updated;
    });
  }

  async submitStockCount(
    businessId: string,
    id: string,
    action: StockCountActionDto,
    actor: InventoryActor,
    selectedOutletId?: string | null,
  ) {
    await this.requireOperational(businessId, selectedOutletId || null);
    const countScope = await this.requireStockCountPermission(
      businessId,
      id,
      actor,
    );
    this.assertSelectedOutletMatch(
      selectedOutletId,
      countScope.outletId || countScope.location?.outletId || null,
      'Inventory stock count',
    );
    return this.prisma.$transaction(async (tx) => {
      const count = await tx.inventoryStockCount.findFirst({
        where: { id, businessId },
        include: { lines: true },
      });
      if (!count) throw new NotFoundException('Stock count not found.');
      if (count.status !== InventoryStockCountStatus.IN_PROGRESS) {
        throw new BadRequestException('Only in-progress counts can be submitted.');
      }
      const missing = count.lines.filter(
        (line) => line.countedQuantity === null,
      );
      if (missing.length) {
        throw new BadRequestException({
          code: 'INVENTORY_COUNT_INCOMPLETE',
          message: 'Every count line must be entered before submission.',
          missingLines: missing.length,
        });
      }
      if (action.version !== undefined && action.version !== count.version) {
        throw new ConflictException('Stock count changed. Refresh and retry.');
      }
      const changed = await tx.inventoryStockCount.updateMany({
        where: {
          id,
          businessId,
          status: InventoryStockCountStatus.IN_PROGRESS,
          version: count.version,
        },
        data: {
          status: InventoryStockCountStatus.SUBMITTED,
          submittedAt: new Date(),
          submittedByUserId: actorId(actor),
          note: clean(action.reason, 500) || count.note,
          version: { increment: 1 },
        },
      });
      if (changed.count !== 1) {
        throw new ConflictException('Stock count changed. Refresh and retry.');
      }
      const updated = await tx.inventoryStockCount.findUniqueOrThrow({
        where: { id },
      });
      await audit(tx, {
        businessId,
        locationId: count.locationId,
        entityType: 'InventoryStockCount',
        entityId: id,
        action: 'SUBMITTED',
        actor,
      });
      return updated;
    });
  }

  async approveStockCount(
    businessId: string,
    id: string,
    action: StockCountActionDto,
    actor: InventoryActor,
    selectedOutletId?: string | null,
  ) {
    await this.requireOperational(businessId, selectedOutletId || null);
    const countPermissionScope = await this.requireStockCountPermission(
      businessId,
      id,
      actor,
    );
    this.assertSelectedOutletMatch(
      selectedOutletId,
      countPermissionScope.outletId ||
        countPermissionScope.location?.outletId ||
        null,
      'Inventory stock count',
    );
    const workflowPolicy = await this.workflowPolicy(
      businessId,
      selectedOutletId ||
        countPermissionScope.outletId ||
        countPermissionScope.location?.outletId ||
        null,
    );

    return this.prisma.$transaction(async (tx) => {
      const count = await tx.inventoryStockCount.findFirst({
        where: { id, businessId },
      });
      if (!count) throw new NotFoundException('Stock count not found.');
      if (count.status !== InventoryStockCountStatus.SUBMITTED) {
        throw new BadRequestException('Only submitted counts can be approved.');
      }
      const sameActorApproval =
        Boolean(count.submittedByUserId) &&
        count.submittedByUserId === actorId(actor);
      const sameActorApprovalAllowedByWorkflowPolicy =
        sameActorApproval && !workflowPolicy.independentStockCountApproval;

      if (
        sameActorApproval &&
        !sameActorApprovalAllowedByWorkflowPolicy
      ) {
        throw new ForbiddenException(
          'Independent Physical Count approval is enabled. Another authorized user must approve this stock count.',
        );
      }
      if (action.version !== undefined && action.version !== count.version) {
        throw new ConflictException('Stock count changed. Refresh and retry.');
      }
      const changed = await tx.inventoryStockCount.updateMany({
        where: {
          id,
          businessId,
          status: InventoryStockCountStatus.SUBMITTED,
          version: count.version,
        },
        data: {
          status: InventoryStockCountStatus.APPROVED,
          approvedAt: new Date(),
          approvedByUserId: actorId(actor),
          version: { increment: 1 },
        },
      });
      if (changed.count !== 1) {
        throw new ConflictException('Stock count changed. Refresh and retry.');
      }
      const updated = await tx.inventoryStockCount.findUniqueOrThrow({
        where: { id },
      });
      await audit(tx, {
        businessId,
        outletId: count.outletId,
        locationId: count.locationId,
        entityType: 'InventoryStockCount',
        entityId: id,
        action: 'APPROVED',
        actor,
        metadata: sameActorApprovalAllowedByWorkflowPolicy
          ? ({
              sameActorApprovalAllowedByWorkflowPolicy: true,
              independentStockCountApproval: false,
            } as Prisma.InputJsonValue)
          : undefined,
      });
      return updated;
    });
  }

  async postStockCount(
    businessId: string,
    id: string,
    action: StockCountActionDto,
    actor: InventoryActor,
    selectedOutletId?: string | null,
  ) {
    await this.requireOperational(businessId, selectedOutletId || null);
    const countScope = await this.requireStockCountPermission(
      businessId,
      id,
      actor,
    );
    this.assertSelectedOutletMatch(
      selectedOutletId,
      countScope.outletId || countScope.location?.outletId || null,
      'Inventory stock count',
    );
    const postedCount = await this.prisma.$transaction(async (tx) => {
      const count = await tx.inventoryStockCount.findFirst({
        where: { id, businessId },
        include: {
          lines: {
            include: { item: true },
          },
        },
      });
      if (!count) throw new NotFoundException('Stock count not found.');
      if (count.status !== InventoryStockCountStatus.APPROVED) {
        throw new BadRequestException('Only approved counts can be posted.');
      }
      if (action.version !== undefined && action.version !== count.version) {
        throw new ConflictException('Stock count changed. Refresh and retry.');
      }

      for (const line of count.lines) {
        const balance = await requireBalance(
          tx,
          businessId,
          line.itemId,
          count.locationId,
        );
        if (!sameDecimal(balance.quantityOnHand, line.expectedQuantity)) {
          throw new ConflictException({
            code: 'INVENTORY_COUNT_STALE',
            message:
              'Stock changed after this physical count started. Start a fresh count before posting.',
            itemId: line.itemId,
            expectedAtCount: qty(line.expectedQuantity).toString(),
            currentOnHand: qty(balance.quantityOnHand).toString(),
          } as any);
        }
      }

      // Claim the approved count before creating any variance document or stock movement.
      // A competing posting request cannot pass this conditional update; on failure,
      // the transaction rolls back the claim and all its effects.
      const claimed = await tx.inventoryStockCount.updateMany({
        where: {
          id: count.id,
          businessId,
          status: InventoryStockCountStatus.APPROVED,
          version: count.version,
        },
        data: {
          status: InventoryStockCountStatus.POSTED,
          postedAt: new Date(),
          postedByUserId: actorId(actor),
          version: { increment: 1 },
        },
      });
      if (claimed.count !== 1) {
        throw new ConflictException('Stock count changed. Refresh and retry.');
      }

      const varianceLines = count.lines.filter(
        (line) =>
          line.varianceQuantity !== null &&
          qty(line.varianceQuantity).abs().gt(EPSILON),
      );

      let postedDocumentId: string | null = null;

      if (varianceLines.length) {
        const documentNo = await nextDocumentNumber(
          tx,
          businessId,
          InventoryStockDocumentType.STOCK_COUNT_VARIANCE,
        );
        const document = await tx.inventoryStockDocument.create({
          data: {
            businessId,
            outletId: count.outletId,
            documentNo,
            documentType: InventoryStockDocumentType.STOCK_COUNT_VARIANCE,
            status: InventoryStockDocumentStatus.APPROVED,
            reason: clean(action.reason, 500) || `Physical count ${count.countNo}`,
            referenceType: 'INVENTORY_STOCK_COUNT',
            referenceId: count.id,
            createdByUserId: actorId(actor),
            submittedByUserId: actorId(actor),
            approvedByUserId: actorId(actor),
            createdByName: actorName(actor),
            submittedAt: new Date(),
            approvedAt: new Date(),
          },
        });
        let lineNo = 1;
        for (const countLine of varianceLines) {
          const variance = qty(countLine.varianceQuantity);
          const isIn = variance.gt(0);
          if (
            isIn &&
            countLine.item.batchTracking &&
            countLine.item.expiryTracking
          ) {
            throw new BadRequestException({
              code: 'INVENTORY_COUNT_BATCH_EXPIRY_DETAIL_REQUIRED',
              message: `Positive count variance for ${countLine.item.name} requires batch/expiry detail and cannot be auto-created.`,
            });
          }
          await tx.inventoryStockDocumentLine.create({
            data: {
              businessId,
              documentId: document.id,
              lineNo: lineNo++,
              itemId: countLine.itemId,
              sourceLocationId: isIn ? null : count.locationId,
              destinationLocationId: isIn ? count.locationId : null,
              sourceQuantity: variance.abs(),
              sourceUnitId: countLine.unitId,
              stockQuantity: variance.abs(),
              stockUnitId: countLine.item.stockUnitId,
              unitCost: countLine.expectedUnitCost,
              totalCost: total(
                variance.abs(),
                countLine.expectedUnitCost,
              ),
              batchNo:
                isIn && countLine.item.batchTracking
                  ? `COUNT-${count.countNo}`
                  : null,
              note: `Variance from physical count ${count.countNo}`,
            },
          });
        }
        const posted = await postDocumentTx(
          tx,
          businessId,
          document.id,
          actor,
        );
        postedDocumentId = posted?.id || document.id;
      }

      const updated = await tx.inventoryStockCount.update({
        where: { id: count.id },
        data: { postedDocumentId },
      });

      await audit(tx, {
        businessId,
        outletId: count.outletId,
        locationId: count.locationId,
        entityType: 'InventoryStockCount',
        entityId: count.id,
        action: 'POSTED',
        reason: action.reason,
        actor,
        metadata: {
          postedDocumentId,
          varianceLines: varianceLines.length,
        } as Prisma.InputJsonValue,
      });
      return updated;
    });

    if (postedCount.postedDocumentId) {
      await this.financeBridge.captureInventoryStockDocumentHandoff(
        businessId,
        postedCount.postedDocumentId,
        {
          actorUserId: actorId(actor) || undefined,
          actorName: actorName(actor),
          reason: `Inventory stock count ${postedCount.countNo} variance posted`,
        },
      );
    }

    return postedCount;
  }

  async cancelStockCount(
    businessId: string,
    id: string,
    action: StockCountActionDto,
    actor: InventoryActor,
    selectedOutletId?: string | null,
  ) {
    await this.requireOperational(businessId, selectedOutletId || null);
    const countScope = await this.requireStockCountPermission(
      businessId,
      id,
      actor,
    );
    this.assertSelectedOutletMatch(
      selectedOutletId,
      countScope.outletId || countScope.location?.outletId || null,
      'Inventory stock count',
    );
    if (!clean(action.reason, 500)) {
      throw new BadRequestException('Cancellation reason is required.');
    }
    return this.prisma.$transaction(async (tx) => {
      const count = await tx.inventoryStockCount.findFirst({
        where: { id, businessId },
      });
      if (!count) throw new NotFoundException('Stock count not found.');
      // Repeated cancellation is idempotent: preserve the original audit event
      // and version rather than creating another cancellation transition.
      if (count.status === InventoryStockCountStatus.CANCELLED) {
        return count;
      }
      if (count.status === InventoryStockCountStatus.POSTED) {
        throw new BadRequestException(
          'Posted stock counts cannot be cancelled. Reverse the generated variance document where applicable.',
        );
      }
      const changed = await tx.inventoryStockCount.updateMany({
        where: {
          id,
          businessId,
          status: count.status,
          version: count.version,
        },
        data: {
          status: InventoryStockCountStatus.CANCELLED,
          cancelledAt: new Date(),
          note: clean(action.reason, 500),
          version: { increment: 1 },
        },
      });
      if (changed.count !== 1) {
        throw new ConflictException('Stock count changed. Refresh and retry.');
      }
      const updated = await tx.inventoryStockCount.findUniqueOrThrow({
        where: { id },
      });
      await audit(tx, {
        businessId,
        locationId: count.locationId,
        entityType: 'InventoryStockCount',
        entityId: id,
        action: 'CANCELLED',
        reason: action.reason,
        actor,
      });
      return updated;
    });
  }

  async stockActionCompatibility(
    _businessId: string,
    _actor: InventoryActor,
    _dto: {
      itemId: string;
      actionType:
        | 'OPENING_STOCK'
        | 'PURCHASE'
        | 'CONSUMPTION'
        | 'WASTAGE'
        | 'ADJUSTMENT'
        | 'RETURN_TO_SUPPLIER';
      quantity?: number;
      finalStock?: number;
      reasonId?: string;
      batchNo?: string;
      expiryDate?: string;
      unitCost?: number;
      note?: string;
      referenceType?: string;
      referenceId?: string;
    },
  ) {
    throw new ConflictException({
      code: 'INVENTORY_LEGACY_STOCK_ACTION_RETIRED',
      message:
        'Legacy direct stock actions are retired. Create a governed Draft document in Inventory Operations, then Submit, Approve and Post it. Use Physical Counts for verified adjustments and Procurement for purchase receipts or Supplier returns.',
    });
  }


  // SOFTZENO_INV_FINAL_R4_DURABLE_QUARANTINE_INTER_OUTLET_AUTHORITY
  private async requireFinalTransferPermission(
    businessId: string,
    actor: InventoryActor,
    sourceOutletId: string,
    destinationOutletId: string,
  ) {
    await this.requirePermission(
      businessId,
      actor,
      'inventory.transfer.create',
      sourceOutletId,
    );
    await this.requirePermission(
      businessId,
      actor,
      'inventory.transfer.create',
      destinationOutletId,
    );
  }

  private requireTransferActionOutlet(
    currentOutletId: string,
    expectedOutletId: string,
    action: 'SOURCE' | 'DESTINATION',
  ) {
    if (currentOutletId === expectedOutletId) return;

    throw new ForbiddenException({
      code:
        action === 'SOURCE'
          ? 'INVENTORY_TRANSFER_SOURCE_CONTEXT_REQUIRED'
          : 'INVENTORY_TRANSFER_DESTINATION_CONTEXT_REQUIRED',
      message:
        action === 'SOURCE'
          ? 'Switch the Work Context to the source outlet before performing this transfer action.'
          : 'Switch the Work Context to the destination outlet before receiving this transfer.',
      currentOutletId,
      requiredOutletId: expectedOutletId,
    });
  }

  // SOFTZENO_LANE_C_MULTI_OUTLET_PROFESSIONAL_CLOSURE_V1
  async finalClosureTransferContext(
    businessId: string,
    actor: InventoryActor,
    selectedOutletId: string,
  ) {
    await this.requireOperational(businessId, selectedOutletId);
    await this.requirePermission(
      businessId,
      actor,
      'inventory.transfer.create',
      selectedOutletId,
    );

    const outlets = await this.prisma.outlet.findMany({
      where: { businessId, status: 'ACTIVE' },
      select: { id: true, name: true, code: true, isDefault: true },
      orderBy: [{ isDefault: 'desc' }, { sortOrder: 'asc' }, { name: 'asc' }],
    });
    const currentOutlet =
      outlets.find((outlet) => outlet.id === selectedOutletId) || null;
    if (!currentOutlet) {
      throw new ForbiddenException({
        code: 'INVENTORY_TRANSFER_CURRENT_OUTLET_INVALID',
        message:
          'The current Work Context outlet is not available for Inventory transfers.',
        outletId: selectedOutletId,
      });
    }

    const destinationOutletIds: string[] = [];
    for (const outlet of outlets) {
      if (outlet.id === selectedOutletId) continue;
      try {
        await this.requirePermission(
          businessId,
          actor,
          'inventory.transfer.create',
          outlet.id,
        );
        destinationOutletIds.push(outlet.id);
      } catch {
        // Destination discovery is limited to outlets where the actor is authorized.
      }
    }

    const visibleOutletIds = [selectedOutletId, ...destinationOutletIds];

    const [locations, items, destinationItems, mappings] = await Promise.all([
      this.prisma.inventoryLocation.findMany({
        where: {
          businessId,
          outletId: { in: visibleOutletIds },
          scope: 'OUTLET',
          isActive: true,
          isTrashed: false,
        },
        select: {
          id: true,
          name: true,
          code: true,
          outletId: true,
          kind: true,
        },
        orderBy: [
          { outletId: 'asc' },
          { sortOrder: 'asc' },
          { name: 'asc' },
        ],
      }),
      this.prisma.inventoryItem.findMany({
        where: {
          businessId,
          isActive: true,
          isTrashed: false,
          outletSettings: {
            some: {
              businessId,
              outletId: selectedOutletId,
              isActive: true,
            },
          },
        },
        select: {
          id: true,
          name: true,
          description: true,
          section: true,
          categoryId: true,
          itemTypeId: true,
          unit: true,
          stockUnitId: true,
          stockUnit: { select: { value: true, name: true } },
          batchTracking: true,
          expiryTracking: true,
          outletSettings: {
            where: {
              businessId,
              outletId: { in: destinationOutletIds },
              isActive: true,
            },
            select: { outletId: true },
          },
          stockBalances: {
            where: {
              location: {
                is: {
                  businessId,
                  outletId: selectedOutletId,
                  scope: 'OUTLET',
                  isActive: true,
                  isTrashed: false,
                },
              },
            },
            select: {
              locationId: true,
              quantityOnHand: true,
              quantityReserved: true,
            },
          },
        },
        orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }],
      }),
      destinationOutletIds.length
        ? this.prisma.inventoryItem.findMany({
            where: {
              businessId,
              isActive: true,
              isTrashed: false,
              outletSettings: {
                some: {
                  businessId,
                  outletId: { in: destinationOutletIds },
                  isActive: true,
                },
              },
            },
            select: {
              id: true,
              name: true,
              description: true,
              section: true,
              categoryId: true,
              itemTypeId: true,
              unit: true,
              stockUnitId: true,
              stockUnit: { select: { value: true, name: true } },
              batchTracking: true,
              expiryTracking: true,
              outletSettings: {
                where: {
                  businessId,
                  outletId: { in: destinationOutletIds },
                  isActive: true,
                },
                select: { outletId: true },
              },
            },
            orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }],
          })
        : Promise.resolve([]),
      destinationOutletIds.length
        ? this.prisma.inventoryOutletItemMapping.findMany({
            where: {
              businessId,
              sourceOutletId: selectedOutletId,
              destinationOutletId: { in: destinationOutletIds },
              status: 'ACTIVE',
            },
            orderBy: { updatedAt: 'desc' },
          })
        : Promise.resolve([]),
    ]);

    const destinationOutlets = outlets.filter((row) =>
      destinationOutletIds.includes(row.id),
    );

    return {
      currentOutlet,
      outlets: outlets.filter((row) => visibleOutletIds.includes(row.id)),
      destinationOutlets,
      locations,
      outletStores: destinationOutlets.map((outlet) => ({
        outletId: outlet.id,
        stores: locations.filter((location) => location.outletId === outlet.id),
      })),
      items: items.map((item) => ({
        id: item.id,
        name: item.name,
        description: item.description,
        section: item.section,
        categoryId: item.categoryId,
        itemTypeId: item.itemTypeId,
        unit: item.unit,
        stockUnitId: item.stockUnitId,
        stockUnit: item.stockUnit,
        batchTracking: item.batchTracking,
        expiryTracking: item.expiryTracking,
        destinationOutletIds: item.outletSettings.map(
          (setting) => setting.outletId,
        ),
        unreservedByLocation: Object.fromEntries(
          item.stockBalances.map((balance) => [
            balance.locationId,
            Prisma.Decimal.max(
              qty(balance.quantityOnHand).minus(
                qty(balance.quantityReserved),
              ),
              new Prisma.Decimal(0),
            ).toString(),
          ]),
        ),
      })),
      destinationItems: destinationItems.map((item) => ({
        id: item.id,
        name: item.name,
        description: item.description,
        section: item.section,
        categoryId: item.categoryId,
        itemTypeId: item.itemTypeId,
        unit: item.unit,
        stockUnitId: item.stockUnitId,
        stockUnit: item.stockUnit,
        batchTracking: item.batchTracking,
        expiryTracking: item.expiryTracking,
        outletIds: item.outletSettings.map((setting) => setting.outletId),
      })),
      mappings: mappings.map((mapping) => ({
        id: mapping.id,
        sourceOutletId: mapping.sourceOutletId,
        destinationOutletId: mapping.destinationOutletId,
        sourceItemId: mapping.sourceItemId,
        destinationItemId: mapping.destinationItemId,
        sourceStockUnitId: mapping.sourceStockUnitId,
        destinationStockUnitId: mapping.destinationStockUnitId,
        conversionFactor: mapping.conversionFactor.toString(),
        status: mapping.status,
        reason: mapping.reason,
      })),
      authority:
        'CURRENT_OUTLET_SOURCE_WITH_EXPLICIT_DESTINATION_RECEIPT_AND_ITEM_RESOLUTION',
    };
  }

  async upsertOutletItemMapping(
    businessId: string,
    dto: {
      destinationOutletId: string;
      sourceItemId: string;
      destinationItemId: string;
      conversionFactor?: number | string;
      reason: string;
    },
    actor: InventoryActor,
    currentOutletId: string,
  ) {
    await this.requireOperational(businessId, currentOutletId);

    const destinationOutletId = clean(dto.destinationOutletId, 120);
    const sourceItemId = clean(dto.sourceItemId, 120);
    const destinationItemId = clean(dto.destinationItemId, 120);
    const reason = clean(dto.reason, 500);
    const conversionFactor = qty(dto.conversionFactor || 1);

    if (
      !destinationOutletId ||
      destinationOutletId === currentOutletId
    ) {
      throw new BadRequestException(
        'Choose a different destination outlet for the item mapping.',
      );
    }
    if (!sourceItemId || !destinationItemId) {
      throw new BadRequestException(
        'Source and destination Inventory items are required.',
      );
    }
    if (sourceItemId === destinationItemId) {
      throw new BadRequestException({
        code: 'INVENTORY_MAPPING_SHARED_MASTER_ALREADY_CANONICAL',
        message:
          'The same shared Inventory master does not need an outlet item mapping. Enable that master in the destination outlet instead.',
      });
    }
    if (conversionFactor.lte(0)) {
      throw new BadRequestException(
        'Item mapping conversion factor must be greater than zero.',
      );
    }
    if (reason.length < 3) {
      throw new BadRequestException(
        'Record why these two Inventory masters represent equivalent transferable stock.',
      );
    }

    await this.requirePermission(
      businessId,
      actor,
      'inventory.item.manage',
      currentOutletId,
    );
    await this.requirePermission(
      businessId,
      actor,
      'inventory.item.manage',
      destinationOutletId,
    );

    const destinationOutlet = await this.prisma.outlet.findFirst({
      where: {
        id: destinationOutletId,
        businessId,
        status: 'ACTIVE',
      },
      select: { id: true, name: true },
    });
    if (!destinationOutlet) {
      throw new NotFoundException('Destination outlet not found.');
    }

    return this.prisma.$transaction(async (tx) => {
      const [sourceItem, destinationItem, sourceSetting, destinationSetting] =
        await Promise.all([
          tx.inventoryItem.findFirst({
            where: {
              id: sourceItemId,
              businessId,
              isActive: true,
              isTrashed: false,
            },
            select: {
              id: true,
              name: true,
              stockUnitId: true,
              unit: true,
              batchTracking: true,
              expiryTracking: true,
            },
          }),
          tx.inventoryItem.findFirst({
            where: {
              id: destinationItemId,
              businessId,
              isActive: true,
              isTrashed: false,
            },
            select: {
              id: true,
              name: true,
              stockUnitId: true,
              unit: true,
              batchTracking: true,
              expiryTracking: true,
            },
          }),
          tx.inventoryItemOutletSetting.findUnique({
            where: {
              businessId_outletId_itemId: {
                businessId,
                outletId: currentOutletId,
                itemId: sourceItemId,
              },
            },
          }),
          tx.inventoryItemOutletSetting.findUnique({
            where: {
              businessId_outletId_itemId: {
                businessId,
                outletId: destinationOutletId,
                itemId: destinationItemId,
              },
            },
          }),
        ]);

      if (!sourceItem || !destinationItem) {
        throw new NotFoundException(
          'Source or destination Inventory item not found.',
        );
      }
      if (!sourceSetting?.isActive) {
        throw new ConflictException({
          code: 'INVENTORY_MAPPING_SOURCE_ITEM_NOT_ASSIGNED',
          message:
            'The source Inventory item is not enabled in the current outlet.',
          itemId: sourceItemId,
          outletId: currentOutletId,
        });
      }
      if (!destinationSetting?.isActive) {
        throw new ConflictException({
          code: 'INVENTORY_MAPPING_DESTINATION_ITEM_NOT_ASSIGNED',
          message:
            'The selected destination Inventory item is not enabled in the destination outlet.',
          itemId: destinationItemId,
          outletId: destinationOutletId,
        });
      }

      const before = await tx.inventoryOutletItemMapping.findUnique({
        where: {
          businessId_sourceOutletId_destinationOutletId_sourceItemId: {
            businessId,
            sourceOutletId: currentOutletId,
            destinationOutletId,
            sourceItemId,
          },
        },
      });

      const mapping = await tx.inventoryOutletItemMapping.upsert({
        where: {
          businessId_sourceOutletId_destinationOutletId_sourceItemId: {
            businessId,
            sourceOutletId: currentOutletId,
            destinationOutletId,
            sourceItemId,
          },
        },
        create: {
          businessId,
          sourceOutletId: currentOutletId,
          destinationOutletId,
          sourceItemId,
          destinationItemId,
          sourceStockUnitId: sourceItem.stockUnitId,
          destinationStockUnitId: destinationItem.stockUnitId,
          conversionFactor,
          status: 'ACTIVE',
          reason,
          createdByUserId: actorId(actor),
        },
        update: {
          destinationItemId,
          sourceStockUnitId: sourceItem.stockUnitId,
          destinationStockUnitId: destinationItem.stockUnitId,
          conversionFactor,
          status: 'ACTIVE',
          reason,
          createdByUserId: actorId(actor),
        },
      });

      await audit(tx, {
        businessId,
        outletId: currentOutletId,
        entityType: 'InventoryOutletItemMapping',
        entityId: mapping.id,
        action: before ? 'UPDATED' : 'CREATED',
        reason,
        actor,
        before: before
          ? ({
              destinationItemId: before.destinationItemId,
              conversionFactor: before.conversionFactor.toString(),
              status: before.status,
            } as Prisma.InputJsonValue)
          : undefined,
        after: {
          sourceItemId,
          sourceItemName: sourceItem.name,
          destinationOutletId,
          destinationOutletName: destinationOutlet.name,
          destinationItemId,
          destinationItemName: destinationItem.name,
          conversionFactor: conversionFactor.toString(),
          sourceUnit: sourceItem.unit,
          destinationUnit: destinationItem.unit,
          sourceBatchTracking: sourceItem.batchTracking,
          destinationBatchTracking: destinationItem.batchTracking,
          sourceExpiryTracking: sourceItem.expiryTracking,
          destinationExpiryTracking: destinationItem.expiryTracking,
        } as Prisma.InputJsonValue,
        metadata: {
          authority: 'EXPLICIT_EQUIVALENT_STOCK_MAPPING',
          automaticNameMatch: false,
        } as Prisma.InputJsonValue,
      });

      return {
        id: mapping.id,
        sourceOutletId: mapping.sourceOutletId,
        destinationOutletId: mapping.destinationOutletId,
        sourceItemId: mapping.sourceItemId,
        sourceItemName: sourceItem.name,
        destinationItemId: mapping.destinationItemId,
        destinationItemName: destinationItem.name,
        conversionFactor: mapping.conversionFactor.toString(),
        reason: mapping.reason,
        message:
          `${sourceItem.name} will be received as ${destinationItem.name} in ${destinationOutlet.name}.`,
      };
    });
  }


  async outletItemMappingsGovernance(
    businessId: string,
    actor: InventoryActor,
    currentOutletId: string,
    query: {
      page?: string | number;
      pageSize?: string | number;
      status?: string;
      direction?: string;
      search?: string;
    } = {},
  ) {
    await this.requireOperational(businessId, currentOutletId);
    await this.requirePermission(
      businessId,
      actor,
      'inventory.item.manage',
      currentOutletId,
    );

    const page = Math.max(1, Math.floor(Number(query.page || 1) || 1));
    const pageSize = Math.min(
      100,
      Math.max(10, Math.floor(Number(query.pageSize || 25) || 25)),
    );
    const statusInput = clean(query.status, 30).toUpperCase();
    const directionInput = clean(query.direction, 30).toUpperCase();
    const search = clean(query.search, 120);

    const involvement: Prisma.InventoryOutletItemMappingWhereInput =
      directionInput === 'OUTBOUND'
        ? { sourceOutletId: currentOutletId }
        : directionInput === 'INBOUND'
          ? { destinationOutletId: currentOutletId }
          : {
              OR: [
                { sourceOutletId: currentOutletId },
                { destinationOutletId: currentOutletId },
              ],
            };

    const where: Prisma.InventoryOutletItemMappingWhereInput = {
      businessId,
      ...involvement,
      ...(statusInput === 'ACTIVE' || statusInput === 'DISABLED'
        ? { status: statusInput as 'ACTIVE' | 'DISABLED' }
        : {}),
      ...(search
        ? {
            AND: [
              {
                OR: [
                  {
                    sourceItem: {
                      name: { contains: search, mode: 'insensitive' },
                    },
                  },
                  {
                    destinationItem: {
                      name: { contains: search, mode: 'insensitive' },
                    },
                  },
                  {
                    sourceOutlet: {
                      name: { contains: search, mode: 'insensitive' },
                    },
                  },
                  {
                    destinationOutlet: {
                      name: { contains: search, mode: 'insensitive' },
                    },
                  },
                  { reason: { contains: search, mode: 'insensitive' } },
                ],
              },
            ],
          }
        : {}),
    };

    const [rows, total] = await Promise.all([
      this.prisma.inventoryOutletItemMapping.findMany({
        where,
        include: {
          sourceOutlet: { select: { id: true, name: true, code: true } },
          destinationOutlet: {
            select: { id: true, name: true, code: true },
          },
          sourceItem: {
            select: { id: true, name: true, unit: true, stockUnitId: true },
          },
          destinationItem: {
            select: { id: true, name: true, unit: true, stockUnitId: true },
          },
        },
        orderBy: [{ status: 'asc' }, { updatedAt: 'desc' }],
        skip: (page - 1) * pageSize,
        take: pageSize,
      }),
      this.prisma.inventoryOutletItemMapping.count({ where }),
    ]);

    const actorIds = Array.from(
      new Set(
        rows
          .map((row) => row.createdByUserId)
          .filter((value): value is string => Boolean(value)),
      ),
    );
    const users = actorIds.length
      ? await this.prisma.user.findMany({
          where: { id: { in: actorIds }, businessId },
          select: { id: true, name: true, email: true },
        })
      : [];
    const userById = new Map(users.map((user) => [user.id, user]));

    const permissionByOutlet = new Map<string, boolean>();
    const canManageOutlet = async (outletId: string) => {
      if (outletId === currentOutletId) return true;
      if (permissionByOutlet.has(outletId)) {
        return permissionByOutlet.get(outletId) || false;
      }
      try {
        await this.requirePermission(
          businessId,
          actor,
          'inventory.item.manage',
          outletId,
        );
        permissionByOutlet.set(outletId, true);
        return true;
      } catch {
        permissionByOutlet.set(outletId, false);
        return false;
      }
    };

    const items = [] as Array<Record<string, unknown>>;
    for (const row of rows) {
      const counterpartyOutletId =
        row.sourceOutletId === currentOutletId
          ? row.destinationOutletId
          : row.sourceOutletId;
      const actorUser = row.createdByUserId
        ? userById.get(row.createdByUserId) || null
        : null;
      items.push({
        id: row.id,
        direction:
          row.sourceOutletId === currentOutletId ? 'OUTBOUND' : 'INBOUND',
        sourceOutlet: row.sourceOutlet,
        destinationOutlet: row.destinationOutlet,
        sourceItem: row.sourceItem,
        destinationItem: row.destinationItem,
        sourceStockUnitId: row.sourceStockUnitId,
        destinationStockUnitId: row.destinationStockUnitId,
        conversionFactor: row.conversionFactor.toString(),
        status: row.status,
        reason: row.reason,
        createdAt: row.createdAt,
        updatedAt: row.updatedAt,
        createdBy: actorUser
          ? {
              id: actorUser.id,
              name: actorUser.name,
              email: actorUser.email,
            }
          : row.createdByUserId
            ? { id: row.createdByUserId, name: null, email: null }
            : null,
        canDeactivate:
          row.status === 'ACTIVE' &&
          (await canManageOutlet(counterpartyOutletId)),
      });
    }

    return {
      currentOutletId,
      items,
      pagination: {
        page,
        pageSize,
        total,
        totalPages: Math.max(1, Math.ceil(total / pageSize)),
      },
      authority:
        'CURRENT_OUTLET_MAPPING_GOVERNANCE_WITH_CROSS_OUTLET_PERMISSION_CHECK',
    };
  }

  async deactivateOutletItemMapping(
    businessId: string,
    mappingIdInput: string,
    reasonInput: string,
    actor: InventoryActor,
    currentOutletId: string,
  ) {
    await this.requireOperational(businessId, currentOutletId);
    await this.requirePermission(
      businessId,
      actor,
      'inventory.item.manage',
      currentOutletId,
    );

    const mappingId = clean(mappingIdInput, 120);
    const deactivationReason = clean(reasonInput, 500);
    if (!mappingId) {
      throw new BadRequestException('Inventory item mapping is required.');
    }
    if (deactivationReason.length < 3) {
      throw new BadRequestException(
        'Record why this equivalent-item mapping is being deactivated.',
      );
    }

    const mapping = await this.prisma.inventoryOutletItemMapping.findFirst({
      where: { id: mappingId, businessId },
      include: {
        sourceOutlet: { select: { id: true, name: true } },
        destinationOutlet: { select: { id: true, name: true } },
        sourceItem: { select: { id: true, name: true, unit: true } },
        destinationItem: { select: { id: true, name: true, unit: true } },
      },
    });
    if (!mapping) {
      throw new NotFoundException('Inventory outlet item mapping not found.');
    }
    if (
      mapping.sourceOutletId !== currentOutletId &&
      mapping.destinationOutletId !== currentOutletId
    ) {
      throw new ForbiddenException({
        code: 'INVENTORY_MAPPING_CURRENT_OUTLET_MISMATCH',
        message:
          'Switch Work Context to an outlet involved in this mapping before changing it.',
      });
    }

    const counterpartyOutletId =
      mapping.sourceOutletId === currentOutletId
        ? mapping.destinationOutletId
        : mapping.sourceOutletId;
    await this.requirePermission(
      businessId,
      actor,
      'inventory.item.manage',
      counterpartyOutletId,
    );

    if (mapping.status === 'DISABLED') {
      return {
        id: mapping.id,
        status: mapping.status,
        noChanges: true,
        message: 'This equivalent-item mapping is already inactive.',
      };
    }

    return this.prisma.$transaction(async (tx) => {
      const updated = await tx.inventoryOutletItemMapping.update({
        where: { id: mapping.id },
        data: { status: 'DISABLED' },
      });

      await audit(tx, {
        businessId,
        outletId: currentOutletId,
        entityType: 'InventoryOutletItemMapping',
        entityId: mapping.id,
        action: 'DEACTIVATED',
        reason: deactivationReason,
        actor,
        before: {
          status: mapping.status,
          sourceOutletId: mapping.sourceOutletId,
          destinationOutletId: mapping.destinationOutletId,
          sourceItemId: mapping.sourceItemId,
          destinationItemId: mapping.destinationItemId,
          conversionFactor: mapping.conversionFactor.toString(),
          mappingReason: mapping.reason,
        } as Prisma.InputJsonValue,
        after: {
          status: updated.status,
          historicalTransfersRetained: true,
        } as Prisma.InputJsonValue,
        metadata: {
          authority: 'GOVERNED_EQUIVALENT_ITEM_MAPPING_RETIREMENT',
          currentOutletId,
          counterpartyOutletId,
          historicalTransferLinesUnchanged: true,
        } as Prisma.InputJsonValue,
      });

      return {
        id: updated.id,
        status: updated.status,
        noChanges: false,
        message:
          `${mapping.sourceItem.name} -> ${mapping.destinationItem.name} is inactive for future transfers. Historical transfer evidence remains unchanged.`,
      };
    });
  }

  async outletSetupImportHistory(
    businessId: string,
    actor: InventoryActor,
    currentOutletId: string,
    query: {
      page?: string | number;
      pageSize?: string | number;
      search?: string;
    } = {},
  ) {
    await this.requireOperational(businessId, currentOutletId);
    await this.requirePermission(
      businessId,
      actor,
      'inventory.item.manage',
      currentOutletId,
    );

    const page = Math.max(1, Math.floor(Number(query.page || 1) || 1));
    const pageSize = Math.min(
      100,
      Math.max(10, Math.floor(Number(query.pageSize || 25) || 25)),
    );
    const search = clean(query.search, 120);

    const where: Prisma.InventoryOutletSetupImportWhereInput = {
      businessId,
      destinationOutletId: currentOutletId,
      ...(search
        ? {
            sourceOutlet: {
              name: { contains: search, mode: 'insensitive' },
            },
          }
        : {}),
    };

    const [rows, total] = await Promise.all([
      this.prisma.inventoryOutletSetupImport.findMany({
        where,
        include: {
          sourceOutlet: { select: { id: true, name: true, code: true } },
          destinationOutlet: {
            select: { id: true, name: true, code: true },
          },
        },
        orderBy: { createdAt: 'desc' },
        skip: (page - 1) * pageSize,
        take: pageSize,
      }),
      this.prisma.inventoryOutletSetupImport.count({ where }),
    ]);

    const actorIds = Array.from(
      new Set(
        rows
          .map((row) => row.createdByUserId)
          .filter((value): value is string => Boolean(value)),
      ),
    );
    const users = actorIds.length
      ? await this.prisma.user.findMany({
          where: { id: { in: actorIds }, businessId },
          select: { id: true, name: true, email: true },
        })
      : [];
    const userById = new Map(users.map((user) => [user.id, user]));

    return {
      currentOutletId,
      items: rows.map((row) => {
        const actorUser = row.createdByUserId
          ? userById.get(row.createdByUserId) || null
          : null;
        const rawSummary =
          row.summary && typeof row.summary === 'object' && !Array.isArray(row.summary)
            ? (row.summary as Prisma.JsonObject)
            : ({} as Prisma.JsonObject);
        const legacyChangeFields = [
          'storesCreated',
          'itemsEnabled',
          'itemsMapped',
          'primaryStoresCopied',
          'reorderPoliciesCopied',
        ] as const;
        const derivedLegacyChanges = legacyChangeFields.reduce((total, key) => {
          const value = Number(rawSummary[key] ?? 0);
          return total + (Number.isFinite(value) ? value : 0);
        }, 0);
        const hasStoredActualChanges =
          Object.prototype.hasOwnProperty.call(rawSummary, 'actualChanges') &&
          Number.isFinite(Number(rawSummary.actualChanges ?? 0));
        const actualChanges = hasStoredActualChanges
          ? Number(rawSummary.actualChanges ?? 0)
          : derivedLegacyChanges;
        const compatibilityStatus = hasStoredActualChanges
          ? 'CURRENT'
          : actualChanges > 0
            ? 'LEGACY_DERIVED'
            : 'LEGACY_NO_CHANGE';

        // SOFTZENO_LANE_C_LEGACY_SETUP_HISTORY_COMPATIBILITY_PROJECTION_V1
        // Historical rows are never deleted or rewritten. Missing modern delta
        // fields are derived only in the read projection so audit evidence stays immutable.
        const summary = {
          ...rawSummary,
          actualChanges,
          actualChangesSource: hasStoredActualChanges
            ? 'STORED'
            : 'DERIVED_FROM_LEGACY_SUMMARY',
          compatibilityStatus,
          legacyNoChange: compatibilityStatus === 'LEGACY_NO_CHANGE',
        };

        return {
          id: row.id,
          sourceOutlet: row.sourceOutlet,
          destinationOutlet: row.destinationOutlet,
          options: row.options,
          summary,
          createdAt: row.createdAt,
          createdBy: actorUser
            ? {
                id: actorUser.id,
                name: actorUser.name,
                email: actorUser.email,
              }
            : row.createdByUserId
              ? { id: row.createdByUserId, name: null, email: null }
              : null,
        };
      }),
      pagination: {
        page,
        pageSize,
        total,
        totalPages: Math.max(1, Math.ceil(total / pageSize)),
      },
      authority: 'CURRENT_OUTLET_SETUP_IMPORT_HISTORY',
    };
  }

  async previewOutletSetupImport(
    businessId: string,
    sourceOutletIdInput: string,
    actor: InventoryActor,
    currentOutletId: string,
  ) {
    await this.requireOperational(businessId, currentOutletId);

    const sourceOutletId = clean(sourceOutletIdInput, 120);
    if (!sourceOutletId || sourceOutletId === currentOutletId) {
      throw new BadRequestException(
        'Choose a different source outlet for setup import.',
      );
    }

    await this.requirePermission(
      businessId,
      actor,
      'inventory.item.manage',
      currentOutletId,
    );
    await this.requirePermission(
      businessId,
      actor,
      'inventory.view',
      sourceOutletId,
    );

    const [sourceOutlet, destinationOutlet] = await Promise.all([
      this.prisma.outlet.findFirst({
        where: { id: sourceOutletId, businessId, status: 'ACTIVE' },
        select: { id: true, name: true, code: true },
      }),
      this.prisma.outlet.findFirst({
        where: { id: currentOutletId, businessId, status: 'ACTIVE' },
        select: { id: true, name: true, code: true },
      }),
    ]);

    if (!sourceOutlet || !destinationOutlet) {
      throw new NotFoundException(
        'Source or destination outlet is unavailable.',
      );
    }

    const [
      sourceStores,
      destinationStores,
      sourceSettings,
      destinationSettings,
      sourceReorderPolicies,
      destinationReorderPolicies,
      mappings,
    ] = await Promise.all([
      this.prisma.inventoryLocation.findMany({
        where: {
          businessId,
          outletId: sourceOutletId,
          scope: 'OUTLET',
          isActive: true,
          isTrashed: false,
        },
        select: {
          id: true,
          name: true,
          code: true,
          description: true,
          section: true,
          kind: true,
          negativeStockPolicy: true,
          sortOrder: true,
        },
        orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }],
      }),
      this.prisma.inventoryLocation.findMany({
        where: {
          businessId,
          outletId: currentOutletId,
          scope: 'OUTLET',
          isActive: true,
          isTrashed: false,
        },
        select: {
          id: true,
          name: true,
          code: true,
          description: true,
          section: true,
          kind: true,
          negativeStockPolicy: true,
          sortOrder: true,
        },
        orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }],
      }),
      this.prisma.inventoryItemOutletSetting.findMany({
        where: {
          businessId,
          outletId: sourceOutletId,
          isActive: true,
          item: { isActive: true, isTrashed: false },
        },
        include: {
          item: {
            select: {
              id: true,
              name: true,
              description: true,
              section: true,
              categoryId: true,
              itemTypeId: true,
              unit: true,
              stockUnitId: true,
              stockUnit: { select: { value: true, name: true } },
              batchTracking: true,
              expiryTracking: true,
            },
          },
          primaryLocation: {
            select: { id: true, name: true, code: true },
          },
        },
        orderBy: { item: { name: 'asc' } },
      }),
      this.prisma.inventoryItemOutletSetting.findMany({
        where: {
          businessId,
          outletId: currentOutletId,
          isActive: true,
          item: { isActive: true, isTrashed: false },
        },
        include: {
          item: {
            select: {
              id: true,
              name: true,
              description: true,
              section: true,
              categoryId: true,
              itemTypeId: true,
              unit: true,
              stockUnitId: true,
              stockUnit: { select: { value: true, name: true } },
              batchTracking: true,
              expiryTracking: true,
            },
          },
          primaryLocation: {
            select: { id: true, name: true, code: true },
          },
        },
        orderBy: { item: { name: 'asc' } },
      }),
      this.prisma.inventoryReorderPolicy.findMany({
        where: {
          businessId,
          isActive: true,
          location: {
            is: {
              businessId,
              outletId: sourceOutletId,
              scope: 'OUTLET',
              isActive: true,
              isTrashed: false,
            },
          },
        },
      }),
      this.prisma.inventoryReorderPolicy.findMany({
        where: {
          businessId,
          location: {
            is: {
              businessId,
              outletId: currentOutletId,
              scope: 'OUTLET',
              isActive: true,
              isTrashed: false,
            },
          },
        },
      }),
      this.prisma.inventoryOutletItemMapping.findMany({
        where: {
          businessId,
          sourceOutletId,
          destinationOutletId: currentOutletId,
          status: 'ACTIVE',
        },
      }),
    ]);

    const destinationSettingByItemId = new Map(
      destinationSettings.map((setting) => [setting.itemId, setting]),
    );
    const mappingBySourceItemId = new Map(
      mappings.map((mapping) => [mapping.sourceItemId, mapping]),
    );

    const storeRows = sourceStores.map((store) => {
      const normalizedName = normalizeInventoryIdentity(store.name);
      const normalizedCode = normalizeInventoryIdentity(store.code || '');
      const exact =
        destinationStores.find(
          (candidate) =>
            normalizedCode &&
            normalizeInventoryIdentity(candidate.code || '') ===
              normalizedCode,
        ) ||
        destinationStores.find(
          (candidate) =>
            normalizeInventoryIdentity(candidate.name) === normalizedName,
        ) ||
        null;

      return {
        sourceLocationId: store.id,
        sourceName: store.name,
        sourceCode: store.code,
        kind: store.kind,
        section: store.section,
        suggestedAction: exact ? 'USE_EXISTING' : 'CREATE',
        suggestedDestinationLocationId: exact?.id || null,
        suggestedDestinationName: exact?.name || null,
      };
    });

    const destinationItems = destinationSettings.map((setting) => setting.item);

    const itemRows = sourceSettings.map((setting) => {
      const directSetting =
        destinationSettingByItemId.get(setting.itemId) || null;
      const existingMapping = mappingBySourceItemId.get(setting.itemId) || null;
      const mappedSetting = existingMapping
        ? destinationSettingByItemId.get(existingMapping.destinationItemId) ||
          null
        : null;

      const suggestions = destinationItems
        .filter((candidate) => candidate.id !== setting.itemId)
        .map((candidate) => ({
          id: candidate.id,
          name: candidate.name,
          unit: candidate.stockUnit?.value || candidate.unit,
          score: inventoryCandidateScore(setting.item, candidate),
          categoryId: candidate.categoryId,
          itemTypeId: candidate.itemTypeId,
          stockUnitId: candidate.stockUnitId,
        }))
        .filter((candidate) => candidate.score >= 25)
        .sort((a, b) => b.score - a.score || a.name.localeCompare(b.name))
        .slice(0, 5);

      return {
        sourceItemId: setting.itemId,
        sourceItemName: setting.item.name,
        description: setting.item.description,
        section: setting.item.section,
        categoryId: setting.item.categoryId,
        itemTypeId: setting.item.itemTypeId,
        unit: setting.item.stockUnit?.value || setting.item.unit,
        stockUnitId: setting.item.stockUnitId,
        batchTracking: setting.item.batchTracking,
        expiryTracking: setting.item.expiryTracking,
        sourcePrimaryLocationId: setting.primaryLocationId,
        sourcePrimaryLocationName: setting.primaryLocation?.name || null,
        alreadyEnabled: Boolean(directSetting),
        existingMapping: existingMapping
          ? {
              id: existingMapping.id,
              destinationItemId: existingMapping.destinationItemId,
              destinationItemName: mappedSetting?.item.name || null,
              sourceStockUnitId: existingMapping.sourceStockUnitId,
              destinationStockUnitId: existingMapping.destinationStockUnitId,
              conversionFactor: existingMapping.conversionFactor.toString(),
              reason: existingMapping.reason,
            }
          : null,
        suggestedAction: directSetting
          ? 'ALREADY_ENABLED'
          : existingMapping && mappedSetting
            ? 'KEEP_MAPPING'
            : 'ENABLE_SOURCE',
        suggestions,
      };
    });

    return {
      sourceOutlet,
      destinationOutlet,
      sourceStores,
      destinationStores,
      stores: storeRows,
      items: itemRows,
      destinationItems: destinationSettings.map((setting) => ({
        id: setting.item.id,
        name: setting.item.name,
        description: setting.item.description,
        section: setting.item.section,
        categoryId: setting.item.categoryId,
        itemTypeId: setting.item.itemTypeId,
        unit: setting.item.stockUnit?.value || setting.item.unit,
        stockUnitId: setting.item.stockUnitId,
        batchTracking: setting.item.batchTracking,
        expiryTracking: setting.item.expiryTracking,
        primaryLocationId: setting.primaryLocationId,
      })),
      sourceReorderPolicies: sourceReorderPolicies.map((policy) => ({
        itemId: policy.itemId,
        locationId: policy.locationId,
        minimumQuantity: policy.minimumQuantity.toString(),
        maximumQuantity: policy.maximumQuantity?.toString() || null,
        parQuantity: policy.parQuantity?.toString() || null,
        reorderPoint: policy.reorderPoint.toString(),
        reorderQuantity: policy.reorderQuantity?.toString() || null,
        isActive: policy.isActive,
      })),
      destinationReorderPolicies: destinationReorderPolicies.map((policy) => ({
        itemId: policy.itemId,
        locationId: policy.locationId,
        minimumQuantity: policy.minimumQuantity.toString(),
        maximumQuantity: policy.maximumQuantity?.toString() || null,
        parQuantity: policy.parQuantity?.toString() || null,
        reorderPoint: policy.reorderPoint.toString(),
        reorderQuantity: policy.reorderQuantity?.toString() || null,
        isActive: policy.isActive,
      })),
      reorderPolicyCount: sourceReorderPolicies.length,
      deltaAuthority:
        'EXACT_SETUP_DELTA_WITH_IDEMPOTENT_APPLY_AND_NO_MEANINGLESS_AUDIT',
      safety: {
        copiesPhysicalStock: false,
        copiesBatches: false,
        copiesValuation: false,
        copiesReservations: false,
        copiesMovements: false,
        copiesExpiryState: false,
        copiesQuarantine: false,
        copiesCounts: false,
        copiesWastage: false,
        copiesPosHistory: false,
        copiesTransferHistory: false,
      },
      authority:
        'DESTINATION_CONTEXT_SETUP_TEMPLATE_IMPORT_WITH_NO_OPERATIONAL_STOCK_COPY',
    };
  }

  async applyOutletSetupImport(
    businessId: string,
    dto: {
      sourceOutletId: string;
      copyStores?: boolean;
      copyItems?: boolean;
      copyPrimaryStores?: boolean;
      copyReorderPolicies?: boolean;
      confirmed?: boolean;
      storeResolutions?: Array<{
        sourceLocationId: string;
        action: 'CREATE' | 'USE_EXISTING' | 'SKIP';
        destinationLocationId?: string;
      }>;
      itemResolutions?: Array<{
        sourceItemId: string;
        action: 'ENABLE_SOURCE' | 'MAP_EXISTING' | 'SKIP';
        destinationItemId?: string;
        conversionFactor?: number | string;
        reason?: string;
      }>;
    },
    actor: InventoryActor,
    currentOutletId: string,
  ) {
    await this.requireOperational(businessId, currentOutletId);

    const sourceOutletId = clean(dto.sourceOutletId, 120);
    if (!dto.confirmed) {
      throw new BadRequestException({
        code: 'INVENTORY_OUTLET_SETUP_IMPORT_CONFIRMATION_REQUIRED',
        message:
          'Review the setup import preview and explicitly confirm before applying it.',
      });
    }
    if (!sourceOutletId || sourceOutletId === currentOutletId) {
      throw new BadRequestException(
        'Choose a different source outlet for setup import.',
      );
    }

    await this.requirePermission(
      businessId,
      actor,
      'inventory.item.manage',
      currentOutletId,
    );
    await this.requirePermission(
      businessId,
      actor,
      'inventory.view',
      sourceOutletId,
    );
    if (dto.copyStores || dto.copyPrimaryStores || dto.copyReorderPolicies) {
      await this.requirePermission(
        businessId,
        actor,
        'inventory.store.manage',
        currentOutletId,
      );
    }

    const [sourceOutlet, destinationOutlet] = await Promise.all([
      this.prisma.outlet.findFirst({
        where: { id: sourceOutletId, businessId, status: 'ACTIVE' },
        select: { id: true, name: true, code: true },
      }),
      this.prisma.outlet.findFirst({
        where: { id: currentOutletId, businessId, status: 'ACTIVE' },
        select: { id: true, name: true, code: true },
      }),
    ]);

    if (!sourceOutlet || !destinationOutlet) {
      throw new NotFoundException(
        'Source or destination outlet is unavailable.',
      );
    }

    const storeResolutions = dto.storeResolutions || [];
    const itemResolutions = dto.itemResolutions || [];

    return this.prisma.$transaction(async (tx) => {
      const sourceStores = await tx.inventoryLocation.findMany({
        where: {
          businessId,
          outletId: sourceOutletId,
          scope: 'OUTLET',
          isActive: true,
          isTrashed: false,
        },
      });
      const sourceStoreById = new Map(
        sourceStores.map((store) => [store.id, store]),
      );

      const sourceSettings =
        await tx.inventoryItemOutletSetting.findMany({
          where: {
            businessId,
            outletId: sourceOutletId,
            isActive: true,
            item: { isActive: true, isTrashed: false },
          },
          include: {
            item: {
              select: {
                id: true,
                name: true,
                stockUnitId: true,
                unit: true,
              },
            },
          },
        });
      const sourceSettingByItemId = new Map(
        sourceSettings.map((setting) => [setting.itemId, setting]),
      );

      const destinationStoreMap = new Map<string, string>();
      let storesCreated = 0;
      let storesReused = 0;
      let storesSkipped = 0;

      if (dto.copyStores || dto.copyPrimaryStores || dto.copyReorderPolicies) {
        for (const resolution of storeResolutions) {
          const sourceStore =
            sourceStoreById.get(clean(resolution.sourceLocationId, 120));
          if (!sourceStore) {
            throw new BadRequestException(
              'Setup import contains an invalid source store resolution.',
            );
          }

          if (resolution.action === 'SKIP') {
            storesSkipped += 1;
            continue;
          }

          if (resolution.action === 'USE_EXISTING') {
            const destinationLocationId = clean(
              resolution.destinationLocationId,
              120,
            );
            const destinationStore =
              await tx.inventoryLocation.findFirst({
                where: {
                  id: destinationLocationId,
                  businessId,
                  outletId: currentOutletId,
                  scope: 'OUTLET',
                  isActive: true,
                  isTrashed: false,
                },
              });
            if (!destinationStore) {
              throw new BadRequestException({
                code: 'INVENTORY_SETUP_IMPORT_DESTINATION_STORE_INVALID',
                message:
                  'A selected destination store is unavailable in the current outlet.',
                sourceLocationId: sourceStore.id,
                destinationLocationId,
              });
            }
            destinationStoreMap.set(
              sourceStore.id,
              destinationStore.id,
            );
            storesReused += 1;
            continue;
          }

          if (!dto.copyStores) {
            throw new BadRequestException({
              code: 'INVENTORY_SETUP_IMPORT_STORE_CREATE_DISABLED',
              message:
                'Store creation is disabled for this import. Reuse an existing destination store or skip the source store.',
            });
          }

          const existingByCode = sourceStore.code
            ? await tx.inventoryLocation.findFirst({
                where: {
                  businessId,
                  outletId: currentOutletId,
                  scope: 'OUTLET',
                  code: sourceStore.code,
                  isTrashed: false,
                },
              })
            : null;
          const existingByName =
            await tx.inventoryLocation.findFirst({
              where: {
                businessId,
                outletId: currentOutletId,
                scope: 'OUTLET',
                name: sourceStore.name,
                isTrashed: false,
              },
            });
          const collision = existingByCode || existingByName;
          if (collision) {
            throw new ConflictException({
              code: 'INVENTORY_SETUP_IMPORT_STORE_CONFLICT',
              message:
                `A destination store already matches ${sourceStore.name}. Choose Use existing in the preview instead of creating another store.`,
              sourceLocationId: sourceStore.id,
              destinationLocationId: collision.id,
            });
          }

          const created = await tx.inventoryLocation.create({
            data: {
              businessId,
              outletId: currentOutletId,
              name: sourceStore.name,
              code: sourceStore.code,
              description: sourceStore.description,
              section: sourceStore.section,
              scope: 'OUTLET',
              kind: sourceStore.kind,
              negativeStockPolicy: sourceStore.negativeStockPolicy,
              isActive: true,
              isTrashed: false,
              sortOrder: sourceStore.sortOrder,
            },
          });
          destinationStoreMap.set(sourceStore.id, created.id);
          storesCreated += 1;
        }
      }

      const destinationItemBySourceItemId = new Map<string, string>();
      let itemsEnabled = 0;
      let itemAssignmentsReused = 0;
      let itemsMapped = 0;
      let itemMappingsReused = 0;
      let itemsSkipped = 0;
      let primaryStoresCopied = 0;
      let primaryStoresReused = 0;
      let reorderPoliciesCopied = 0;
      let reorderPoliciesReused = 0;

      const decimalText = (
        value: Prisma.Decimal | number | string | null | undefined,
      ) => (value === null || value === undefined ? null : qty(value).toString());
      const sameDecimal = (
        left: Prisma.Decimal | number | string | null | undefined,
        right: Prisma.Decimal | number | string | null | undefined,
      ) => decimalText(left) === decimalText(right);

      if (dto.copyItems) {
        for (const resolution of itemResolutions) {
          const sourceItemId = clean(resolution.sourceItemId, 120);
          const sourceSetting =
            sourceSettingByItemId.get(sourceItemId);
          if (!sourceSetting) {
            throw new BadRequestException(
              'Setup import contains an invalid source item resolution.',
            );
          }

          if (resolution.action === 'SKIP') {
            itemsSkipped += 1;
            continue;
          }

          let destinationItemId = sourceItemId;

          if (resolution.action === 'MAP_EXISTING') {
            destinationItemId = clean(
              resolution.destinationItemId,
              120,
            );
            if (
              !destinationItemId ||
              destinationItemId === sourceItemId
            ) {
              throw new BadRequestException(
                'Choose a different existing destination item for a legacy item mapping.',
              );
            }

            const destinationSetting =
              await tx.inventoryItemOutletSetting.findUnique({
                where: {
                  businessId_outletId_itemId: {
                    businessId,
                    outletId: currentOutletId,
                    itemId: destinationItemId,
                  },
                },
              });
            if (!destinationSetting?.isActive) {
              throw new ConflictException({
                code: 'INVENTORY_SETUP_IMPORT_MAPPING_TARGET_NOT_ENABLED',
                message:
                  'The selected mapped destination item is not enabled in the current outlet.',
                destinationItemId,
              });
            }

            const destinationItem =
              await tx.inventoryItem.findFirst({
                where: {
                  id: destinationItemId,
                  businessId,
                  isActive: true,
                  isTrashed: false,
                },
                select: {
                  id: true,
                  name: true,
                  stockUnitId: true,
                },
              });
            if (!destinationItem) {
              throw new NotFoundException(
                'Mapped destination item not found.',
              );
            }

            const conversionFactor = qty(
              resolution.conversionFactor || 1,
            );
            if (conversionFactor.lte(0)) {
              throw new BadRequestException(
                'Mapped item conversion factor must be greater than zero.',
              );
            }

            const mappingReason =
              clean(resolution.reason, 500) ||
              `Resolved during setup import from ${sourceOutlet.name}`;

            const existingMapping =
              await tx.inventoryOutletItemMapping.findUnique({
                where: {
                  businessId_sourceOutletId_destinationOutletId_sourceItemId: {
                    businessId,
                    sourceOutletId,
                    destinationOutletId: currentOutletId,
                    sourceItemId,
                  },
                },
              });

            const mappingChanged =
              !existingMapping ||
              existingMapping.destinationItemId !== destinationItemId ||
              existingMapping.sourceStockUnitId !==
                sourceSetting.item.stockUnitId ||
              existingMapping.destinationStockUnitId !==
                destinationItem.stockUnitId ||
              existingMapping.status !== 'ACTIVE' ||
              !sameDecimal(
                existingMapping.conversionFactor,
                conversionFactor,
              ) ||
              existingMapping.reason !== mappingReason;

            if (mappingChanged) {
              await tx.inventoryOutletItemMapping.upsert({
                where: {
                  businessId_sourceOutletId_destinationOutletId_sourceItemId: {
                    businessId,
                    sourceOutletId,
                    destinationOutletId: currentOutletId,
                    sourceItemId,
                  },
                },
                create: {
                  businessId,
                  sourceOutletId,
                  destinationOutletId: currentOutletId,
                  sourceItemId,
                  destinationItemId,
                  sourceStockUnitId: sourceSetting.item.stockUnitId,
                  destinationStockUnitId: destinationItem.stockUnitId,
                  conversionFactor,
                  status: 'ACTIVE',
                  reason: mappingReason,
                  createdByUserId: actorId(actor),
                },
                update: {
                  destinationItemId,
                  sourceStockUnitId: sourceSetting.item.stockUnitId,
                  destinationStockUnitId: destinationItem.stockUnitId,
                  conversionFactor,
                  status: 'ACTIVE',
                  reason: mappingReason,
                  createdByUserId: actorId(actor),
                },
              });
              itemsMapped += 1;
            } else {
              itemMappingsReused += 1;
            }

            destinationItemBySourceItemId.set(
              sourceItemId,
              destinationItemId,
            );
          } else {
            const existing =
              await tx.inventoryItemOutletSetting.findUnique({
                where: {
                  businessId_outletId_itemId: {
                    businessId,
                    outletId: currentOutletId,
                    itemId: sourceItemId,
                  },
                },
              });

            if (!existing?.isActive) {
              await tx.inventoryItemOutletSetting.upsert({
                where: {
                  businessId_outletId_itemId: {
                    businessId,
                    outletId: currentOutletId,
                    itemId: sourceItemId,
                  },
                },
                create: {
                  businessId,
                  outletId: currentOutletId,
                  itemId: sourceItemId,
                  isActive: true,
                },
                update: {
                  isActive: true,
                },
              });
              itemsEnabled += 1;
            } else {
              itemAssignmentsReused += 1;
            }

            destinationItemBySourceItemId.set(
              sourceItemId,
              sourceItemId,
            );
          }
        }
      }

      if (dto.copyPrimaryStores) {
        for (const sourceSetting of sourceSettings) {
          const destinationItemId =
            destinationItemBySourceItemId.get(
              sourceSetting.itemId,
            );
          if (!destinationItemId || !sourceSetting.primaryLocationId) {
            continue;
          }
          const destinationLocationId =
            destinationStoreMap.get(
              sourceSetting.primaryLocationId,
            );
          if (!destinationLocationId) continue;

          const destinationSetting =
            await tx.inventoryItemOutletSetting.findUnique({
              where: {
                businessId_outletId_itemId: {
                  businessId,
                  outletId: currentOutletId,
                  itemId: destinationItemId,
                },
              },
            });
          if (!destinationSetting?.isActive) continue;

          if (
            destinationSetting.primaryLocationId !== destinationLocationId
          ) {
            await tx.inventoryItemOutletSetting.update({
              where: {
                businessId_outletId_itemId: {
                  businessId,
                  outletId: currentOutletId,
                  itemId: destinationItemId,
                },
              },
              data: { primaryLocationId: destinationLocationId },
            });

            await tx.inventoryStockBalance.upsert({
              where: {
                businessId_itemId_locationId: {
                  businessId,
                  itemId: destinationItemId,
                  locationId: destinationLocationId,
                },
              },
              create: {
                businessId,
                itemId: destinationItemId,
                locationId: destinationLocationId,
                quantityOnHand: 0,
                quantityReserved: 0,
                averageUnitCost: 0,
                version: 1,
              },
              update: {},
            });

            primaryStoresCopied += 1;
          } else {
            primaryStoresReused += 1;
          }
        }
      }

      if (dto.copyReorderPolicies) {
        const sourcePolicies =
          await tx.inventoryReorderPolicy.findMany({
            where: {
              businessId,
              isActive: true,
              location: {
                is: {
                  businessId,
                  outletId: sourceOutletId,
                  scope: 'OUTLET',
                },
              },
            },
          });

        for (const policy of sourcePolicies) {
          const destinationItemId =
            destinationItemBySourceItemId.get(policy.itemId);
          const destinationLocationId =
            destinationStoreMap.get(policy.locationId);
          if (!destinationItemId || !destinationLocationId) {
            continue;
          }

          const existingPolicy =
            await tx.inventoryReorderPolicy.findUnique({
              where: {
                businessId_itemId_locationId: {
                  businessId,
                  itemId: destinationItemId,
                  locationId: destinationLocationId,
                },
              },
            });

          const policyChanged =
            !existingPolicy ||
            !sameDecimal(
              existingPolicy.minimumQuantity,
              policy.minimumQuantity,
            ) ||
            !sameDecimal(
              existingPolicy.maximumQuantity,
              policy.maximumQuantity,
            ) ||
            !sameDecimal(
              existingPolicy.parQuantity,
              policy.parQuantity,
            ) ||
            !sameDecimal(
              existingPolicy.reorderPoint,
              policy.reorderPoint,
            ) ||
            !sameDecimal(
              existingPolicy.reorderQuantity,
              policy.reorderQuantity,
            ) ||
            !existingPolicy.isActive;

          if (policyChanged) {
            await tx.inventoryReorderPolicy.upsert({
              where: {
                businessId_itemId_locationId: {
                  businessId,
                  itemId: destinationItemId,
                  locationId: destinationLocationId,
                },
              },
              create: {
                businessId,
                itemId: destinationItemId,
                locationId: destinationLocationId,
                minimumQuantity: policy.minimumQuantity,
                maximumQuantity: policy.maximumQuantity,
                parQuantity: policy.parQuantity,
                reorderPoint: policy.reorderPoint,
                reorderQuantity: policy.reorderQuantity,
                isActive: true,
              },
              update: {
                minimumQuantity: policy.minimumQuantity,
                maximumQuantity: policy.maximumQuantity,
                parQuantity: policy.parQuantity,
                reorderPoint: policy.reorderPoint,
                reorderQuantity: policy.reorderQuantity,
                isActive: true,
              },
            });

            reorderPoliciesCopied += 1;
          } else {
            reorderPoliciesReused += 1;
          }
        }
      }

      const actualChanges =
        storesCreated +
        itemsEnabled +
        itemsMapped +
        primaryStoresCopied +
        reorderPoliciesCopied;

      const summary = {
        storesCreated,
        storesReused,
        storesSkipped,
        itemsEnabled,
        itemAssignmentsReused,
        itemsMapped,
        itemMappingsReused,
        itemsSkipped,
        primaryStoresCopied,
        primaryStoresReused,
        reorderPoliciesCopied,
        reorderPoliciesReused,
        actualChanges,
        stockCopied: false,
        batchesCopied: false,
        valuationCopied: false,
        reservationsCopied: false,
        movementsCopied: false,
        expiryCopied: false,
        quarantineCopied: false,
        countsCopied: false,
        wastageCopied: false,
        posHistoryCopied: false,
        transferHistoryCopied: false,
      };

      if (actualChanges === 0) {
        return {
          id: null,
          noChanges: true,
          sourceOutlet,
          destinationOutlet,
          summary,
          message:
            `Destination Inventory setup is already up to date with ${sourceOutlet.name}. No setup mutation or audit entry was created.`,
        };
      }

      const importRecord =
        await tx.inventoryOutletSetupImport.create({
          data: {
            businessId,
            sourceOutletId,
            destinationOutletId: currentOutletId,
            options: {
              copyStores: Boolean(dto.copyStores),
              copyItems: Boolean(dto.copyItems),
              copyPrimaryStores: Boolean(dto.copyPrimaryStores),
              copyReorderPolicies: Boolean(dto.copyReorderPolicies),
            } as Prisma.InputJsonValue,
            summary: summary as Prisma.InputJsonValue,
            createdByUserId: actorId(actor),
          },
        });

      await audit(tx, {
        businessId,
        outletId: currentOutletId,
        entityType: 'InventoryOutletSetupImport',
        entityId: importRecord.id,
        action: 'APPLIED',
        reason:
          `Imported Inventory setup template from ${sourceOutlet.name}`,
        actor,
        after: summary as Prisma.InputJsonValue,
        metadata: {
          sourceOutletId,
          sourceOutletName: sourceOutlet.name,
          destinationOutletId: currentOutletId,
          destinationOutletName: destinationOutlet.name,
          operationalStockCopied: false,
          actualSetupChanges: actualChanges,
          authority:
            'DESTINATION_CONTEXT_SETUP_TEMPLATE_IMPORT_WITH_NO_OPERATIONAL_STOCK_COPY',
        } as Prisma.InputJsonValue,
      });

      return {
        id: importRecord.id,
        noChanges: false,
        sourceOutlet,
        destinationOutlet,
        summary,
        message:
          `Inventory setup imported from ${sourceOutlet.name}. ${actualChanges} setup change${actualChanges === 1 ? '' : 's'} applied. Operational stock, batches, valuation and history were not copied.`,
      };
    });
  }

  async quarantineHolds(
    businessId: string,
    outletId: string,
  ) {
    await this.requireOperational(businessId, outletId);
    return this.prisma.inventoryQuarantineHold.findMany({
      where: {
        businessId,
        outletId,
      },
      orderBy: [{ status: 'asc' }, { createdAt: 'desc' }],
      take: 300,
    });
  }

  async createQuarantineHold(
    businessId: string,
    dto: {
      batchId: string;
      quantity: number | string;
      reason: string;
      evidenceSource?: string;
      evidenceReference?: string;
    },
    actor: InventoryActor,
    currentOutletId: string,
  ) {
    await this.requireOperational(businessId, currentOutletId);
    const requested = qty(dto.quantity);
    if (requested.lte(0)) {
      throw new BadRequestException('Quarantine quantity must be greater than zero.');
    }
    if (clean(dto.reason, 500).length < 3) {
      throw new BadRequestException('Quarantine reason is required.');
    }
    const batch = await this.prisma.inventoryStockBatch.findFirst({
      where: { id: dto.batchId, businessId },
      include: { location: true, item: true },
    });
    if (!batch || !batch.locationId || !batch.location?.outletId) {
      throw new BadRequestException(
        'Quarantine requires an exact outlet-bound Inventory batch and store.',
      );
    }
    if (batch.location.outletId !== currentOutletId) {
      throw new ForbiddenException({
        code: 'INVENTORY_CURRENT_OUTLET_MISMATCH',
        message:
          'The selected Inventory batch does not belong to the current Work Context outlet.',
        currentOutletId,
        resourceOutletId: batch.location.outletId,
        batchId: batch.id,
      });
    }
    await this.requirePermission(
      businessId,
      actor,
      'inventory.adjustment.create',
      batch.location.outletId,
    );
    return this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw<Array<{ id: string }>>(Prisma.sql`
        SELECT "id"
        FROM "InventoryStockBatch"
        WHERE "id" = ${batch.id}
          AND "businessId" = ${businessId}
        FOR UPDATE
      `);
      const [active, balance] = await Promise.all([
        activeQuarantineQuantity(tx, businessId, batch.id),
        tx.inventoryStockBalance.findFirst({
          where: {
            businessId,
            itemId: batch.itemId,
            locationId: batch.locationId!,
          },
        }),
      ]);
      const remaining = qty(batch.quantityRemaining).minus(active);
      const physicalAvailable = balance
        ? qty(balance.quantityOnHand).minus(qty(balance.quantityReserved)).minus(active)
        : remaining;
      const safeAvailable = Prisma.Decimal.min(remaining, physicalAvailable);
      if (requested.gt(safeAvailable)) {
        throw new ConflictException({
          code: 'INVENTORY_QUARANTINE_AVAILABLE_EXCEEDED',
          message:
            'Quarantine quantity exceeds unreserved, unquarantined physical stock for this exact batch.',
          available: Prisma.Decimal.max(safeAvailable, new Prisma.Decimal(0)).toString(),
        });
      }
      const hold = await tx.inventoryQuarantineHold.create({
        data: {
          businessId,
          outletId: batch.location!.outletId!,
          locationId: batch.locationId!,
          itemId: batch.itemId,
          batchId: batch.id,
          quantity: requested,
          status: 'ACTIVE',
          reason: clean(dto.reason, 500),
          evidenceSource: clean(dto.evidenceSource, 120) || null,
          evidenceReference: clean(dto.evidenceReference, 200) || null,
          createdByUserId: actorId(actor),
        },
      });
      await audit(tx, {
        businessId,
        outletId: batch.location!.outletId,
        locationId: batch.locationId,
        entityType: 'InventoryQuarantineHold',
        entityId: hold.id,
        action: 'QUARANTINED',
        reason: dto.reason,
        actor,
        after: {
          batchId: batch.id,
          itemId: batch.itemId,
          quantity: requested.toString(),
        } as Prisma.InputJsonValue,
      });
      return hold;
    });
  }

  async releaseQuarantineHold(
    businessId: string,
    id: string,
    dto: { reason: string; evidenceSource?: string; evidenceReference?: string },
    actor: InventoryActor,
    currentOutletId: string,
  ) {
    await this.requireOperational(businessId, currentOutletId);
    if (clean(dto.reason, 500).length < 3) {
      throw new BadRequestException('Release reason is required.');
    }
    const hold = await this.prisma.inventoryQuarantineHold.findFirst({
      where: { id, businessId },
    });
    if (!hold) throw new NotFoundException('Quarantine hold not found.');
    if (hold.outletId !== currentOutletId) {
      throw new ForbiddenException({
        code: 'INVENTORY_CURRENT_OUTLET_MISMATCH',
        message:
          'This quarantine hold belongs to another outlet. Switch Work Context before changing it.',
        currentOutletId,
        resourceOutletId: hold.outletId,
        quarantineHoldId: hold.id,
      });
    }
    if (hold.status !== 'ACTIVE') {
      throw new ConflictException('Only active quarantine can be released.');
    }
    await this.requirePermission(
      businessId,
      actor,
      'inventory.adjustment.create',
      hold.outletId,
    );
    return this.prisma.$transaction(async (tx) => {
      const updated = await tx.inventoryQuarantineHold.update({
        where: { id },
        data: {
          status: 'RELEASED',
          releasedByUserId: actorId(actor),
          releasedAt: new Date(),
          resolutionType: 'RELEASED',
          evidenceSource: clean(dto.evidenceSource, 120) || hold.evidenceSource,
          evidenceReference:
            clean(dto.evidenceReference, 200) || hold.evidenceReference,
        },
      });
      await audit(tx, {
        businessId,
        outletId: hold.outletId,
        locationId: hold.locationId,
        entityType: 'InventoryQuarantineHold',
        entityId: id,
        action: 'RELEASED',
        reason: dto.reason,
        actor,
      });
      return updated;
    });
  }

  async prepareQuarantineDisposal(
    businessId: string,
    id: string,
    dto: { reason: string },
    actor: InventoryActor,
    currentOutletId: string,
  ) {
    await this.requireOperational(businessId, currentOutletId);
    const hold = await this.prisma.inventoryQuarantineHold.findFirst({
      where: { id, businessId, status: 'ACTIVE' },
    });
    if (!hold) throw new NotFoundException('Active quarantine hold not found.');
    if (hold.outletId !== currentOutletId) {
      throw new ForbiddenException({
        code: 'INVENTORY_CURRENT_OUTLET_MISMATCH',
        message:
          'This quarantine hold belongs to another outlet. Switch Work Context before preparing disposal.',
        currentOutletId,
        resourceOutletId: hold.outletId,
        quarantineHoldId: hold.id,
      });
    }
    await this.requirePermission(
      businessId,
      actor,
      'inventory.wastage.create',
      hold.outletId,
    );
    const existing = hold.resolutionReferenceId
      ? await this.prisma.inventoryStockDocument.findFirst({
          where: { id: hold.resolutionReferenceId, businessId },
        })
      : null;
    if (existing && !['CANCELLED', 'REVERSED'].includes(String(existing.status))) {
      return existing;
    }
    const document = await this.createDocument(
      businessId,
      {
        outletId: hold.outletId,
        documentType: InventoryStockDocumentType.WASTAGE,
        sourceLocationId: hold.locationId,
        referenceType: 'INVENTORY_QUARANTINE',
        referenceId: hold.id,
        reason: clean(dto.reason, 500) || hold.reason,
        note: `Prepared from quarantine ${hold.id}. Exact batch authority: ${hold.batchId}.`,
        lines: [
          {
            itemId: hold.itemId,
            sourceLocationId: hold.locationId,
            quantity: Number(hold.quantity),
            note: clean(dto.reason, 500) || hold.reason,
          },
        ],
      } as CreateInventoryStockDocumentDto,
      actor,
    );
    await this.prisma.inventoryQuarantineHold.update({
      where: { id: hold.id },
      data: {
        resolutionType: 'WASTAGE_DRAFT',
        resolutionReferenceId: document.id,
      },
    });
    return document;
  }

  async correctBatchExpiry(
    businessId: string,
    batchId: string,
    dto: {
      newExpiryDate: string;
      reason: string;
      evidenceSource: string;
      evidenceReference?: string;
    },
    actor: InventoryActor,
    currentOutletId: string,
  ) {
    await this.requireOperational(businessId, currentOutletId);
    const nextExpiry = new Date(dto.newExpiryDate);
    if (Number.isNaN(nextExpiry.getTime())) {
      throw new BadRequestException('Verified expiry date is invalid.');
    }
    if (clean(dto.reason, 500).length < 3 || clean(dto.evidenceSource, 120).length < 2) {
      throw new BadRequestException('Verified expiry correction requires reason and evidence source.');
    }
    const batch = await this.prisma.inventoryStockBatch.findFirst({
      where: { id: batchId, businessId },
      include: { location: true, item: true },
    });
    if (!batch || !batch.locationId || !batch.location?.outletId) {
      throw new NotFoundException('Outlet-bound Inventory batch not found.');
    }
    if (batch.location.outletId !== currentOutletId) {
      throw new ForbiddenException({
        code: 'INVENTORY_CURRENT_OUTLET_MISMATCH',
        message:
          'The selected Inventory batch does not belong to the current Work Context outlet.',
        currentOutletId,
        resourceOutletId: batch.location.outletId,
        batchId: batch.id,
      });
    }
    await this.requirePermission(
      businessId,
      actor,
      'inventory.adjustment.create',
      batch.location.outletId,
    );
    if (batch.expiryDate) {
      const activeHold = await this.prisma.inventoryQuarantineHold.findFirst({
        where: { businessId, batchId, status: 'ACTIVE' },
        select: { id: true },
      });
      if (!activeHold) {
        throw new ConflictException({
          code: 'INVENTORY_EXPIRY_CORRECTION_REQUIRES_QUARANTINE',
          message:
            'Changing an existing expiry date requires the exact batch to be quarantined first. Missing expiry may be corrected directly with verified evidence because it is already POS-blocked.',
        });
      }
    }
    return this.prisma.$transaction(async (tx) => {
      const correction = await tx.inventoryBatchExpiryCorrection.create({
        data: {
          businessId,
          outletId: batch.location!.outletId!,
          locationId: batch.locationId!,
          itemId: batch.itemId,
          batchId,
          oldExpiryDate: batch.expiryDate,
          newExpiryDate: nextExpiry,
          reason: clean(dto.reason, 500),
          evidenceSource: clean(dto.evidenceSource, 120),
          evidenceReference: clean(dto.evidenceReference, 200) || null,
          createdByUserId: actorId(actor),
        },
      });
      await tx.inventoryStockBatch.update({
        where: { id: batchId },
        data: { expiryDate: nextExpiry },
      });
      await audit(tx, {
        businessId,
        outletId: batch.location!.outletId,
        locationId: batch.locationId,
        entityType: 'InventoryStockBatch',
        entityId: batchId,
        action: 'EXPIRY_CORRECTED_VERIFIED',
        reason: dto.reason,
        actor,
        before: { expiryDate: batch.expiryDate?.toISOString() || null } as Prisma.InputJsonValue,
        after: { expiryDate: nextExpiry.toISOString() } as Prisma.InputJsonValue,
        metadata: {
          correctionId: correction.id,
          evidenceSource: correction.evidenceSource,
          evidenceReference: correction.evidenceReference,
        } as Prisma.InputJsonValue,
      });
      return correction;
    });
  }

  async interOutletTransfers(
    businessId: string,
    actor: InventoryActor,
    selectedOutletId?: string | null,
  ) {
    await this.requireOperational(businessId, selectedOutletId || null);
    if (selectedOutletId) {
      await this.requirePermission(
        businessId,
        actor,
        'inventory.transfer.create',
        selectedOutletId,
      );
    }
    const rows = await this.prisma.inventoryInterOutletTransfer.findMany({
      where: {
        businessId,
        ...(selectedOutletId
          ? {
              OR: [
                { sourceOutletId: selectedOutletId },
                { destinationOutletId: selectedOutletId },
              ],
            }
          : {}),
      },
      include: {
        sourceOutlet: { select: { id: true, name: true, code: true } },
        destinationOutlet: { select: { id: true, name: true, code: true } },
        sourceLocation: {
          select: { id: true, name: true, code: true, outletId: true },
        },
        destinationLocation: {
          select: { id: true, name: true, code: true, outletId: true },
        },
        lines: {
          include: {
            allocations: { orderBy: { createdAt: 'asc' } },
            item: {
              select: {
                id: true,
                name: true,
                unit: true,
                stockUnit: { select: { value: true, name: true } },
              },
            },
            destinationItem: {
              select: {
                id: true,
                name: true,
                unit: true,
                stockUnit: { select: { value: true, name: true } },
              },
            },
            itemMapping: {
              select: {
                id: true,
                conversionFactor: true,
                reason: true,
              },
            },
          },
          orderBy: { createdAt: 'asc' },
        },
      },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: 200,
    });
    return rows;
  }

  async createInterOutletTransfer(
    businessId: string,
    dto: {
      sourceOutletId?: string;
      destinationOutletId: string;
      sourceLocationId: string;
      destinationLocationId: string;
      reason: string;
      note?: string;
      lines: Array<{ itemId: string; quantity: number | string; note?: string }>;
    },
    actor: InventoryActor,
    currentOutletId: string,
  ) {
    await this.requireOperational(businessId, currentOutletId);

    const sourceOutletId = currentOutletId;
    const requestedSourceOutletId = clean(dto.sourceOutletId, 120);
    if (
      requestedSourceOutletId &&
      requestedSourceOutletId !== sourceOutletId
    ) {
      throw new ForbiddenException({
        code: 'INVENTORY_TRANSFER_SOURCE_CONTEXT_REQUIRED',
        message:
          'The transfer source is always the current Work Context outlet. Switch outlets before creating an outgoing transfer.',
        currentOutletId,
        requestedSourceOutletId,
      });
    }

    const destinationOutletId = clean(dto.destinationOutletId, 120);
    if (!destinationOutletId || sourceOutletId === destinationOutletId) {
      throw new BadRequestException(
        'Inter-outlet transfer requires a different destination outlet.',
      );
    }
    if (!dto.lines?.length) {
      throw new BadRequestException('At least one transfer line is required.');
    }

    const canonicalReasons = new Set([
      'Outlet replenishment',
      'Stock balancing',
      'Emergency requirement',
      'Event / temporary demand',
      'Other',
    ]);
    const reason = clean(dto.reason, 120);
    const note = clean(dto.note, 1000);
    if (!canonicalReasons.has(reason)) {
      throw new BadRequestException({
        code: 'INVENTORY_TRANSFER_REASON_INVALID',
        message:
          'Choose a governed transfer reason before creating the Draft.',
      });
    }
    if (reason === 'Other' && note.length < 3) {
      throw new BadRequestException({
        code: 'INVENTORY_TRANSFER_OTHER_NOTE_REQUIRED',
        message:
          'Describe the operational reason when transfer reason is Other.',
      });
    }

    const itemIds = dto.lines.map((line) => clean(line.itemId, 120));
    if (new Set(itemIds).size !== itemIds.length) {
      throw new BadRequestException({
        code: 'INVENTORY_TRANSFER_DUPLICATE_ITEM',
        message:
          'Each Inventory item may appear only once in an outlet transfer Draft.',
      });
    }

    await this.requireFinalTransferPermission(
      businessId,
      actor,
      sourceOutletId,
      destinationOutletId,
    );

    const [sourceLocation, destinationLocation] = await Promise.all([
      this.prisma.inventoryLocation.findFirst({
        where: {
          id: dto.sourceLocationId,
          businessId,
          outletId: sourceOutletId,
          scope: 'OUTLET',
          isActive: true,
          isTrashed: false,
        },
      }),
      this.prisma.inventoryLocation.findFirst({
        where: {
          id: dto.destinationLocationId,
          businessId,
          outletId: destinationOutletId,
          scope: 'OUTLET',
          isActive: true,
          isTrashed: false,
        },
      }),
    ]);
    if (!sourceLocation || !destinationLocation) {
      throw new BadRequestException({
        code: 'INVENTORY_TRANSFER_STORE_OUTLET_MISMATCH',
        message:
          'Source and destination stores must belong to their respective active outlets.',
      });
    }

    return this.prisma.$transaction(async (tx) => {
      const validatedLines: Array<{
        item: Awaited<ReturnType<typeof requireCanonicalItem>>;
        destinationItem: Awaited<ReturnType<typeof requireCanonicalItem>>;
        mappingId: string | null;
        conversionFactor: Prisma.Decimal;
        quantity: Prisma.Decimal;
        note: string | null;
      }> = [];

      for (const line of dto.lines) {
        const item = await requireCanonicalItem(tx, businessId, line.itemId);

        const sourceSetting =
          await tx.inventoryItemOutletSetting.findUnique({
            where: {
              businessId_outletId_itemId: {
                businessId,
                outletId: sourceOutletId,
                itemId: item.id,
              },
            },
          });
        if (!sourceSetting?.isActive) {
          throw new BadRequestException({
            code: 'INVENTORY_TRANSFER_SOURCE_ITEM_ASSIGNMENT_REQUIRED',
            message:
              'The selected Inventory item is not enabled in the source outlet.',
            itemId: item.id,
            itemName: item.name,
            sourceOutletId,
          });
        }

        const directDestinationSetting =
          await tx.inventoryItemOutletSetting.findUnique({
            where: {
              businessId_outletId_itemId: {
                businessId,
                outletId: destinationOutletId,
                itemId: item.id,
              },
            },
          });

        let destinationItem = item;
        let mappingId: string | null = null;
        let conversionFactor = new Prisma.Decimal(1);

        if (!directDestinationSetting?.isActive) {
          const mapping =
            await tx.inventoryOutletItemMapping.findUnique({
              where: {
                businessId_sourceOutletId_destinationOutletId_sourceItemId: {
                  businessId,
                  sourceOutletId,
                  destinationOutletId,
                  sourceItemId: item.id,
                },
              },
            });

          if (!mapping || mapping.status !== 'ACTIVE') {
            throw new BadRequestException({
              code: 'INVENTORY_TRANSFER_ITEM_RESOLUTION_REQUIRED',
              message:
                'Resolve how this source Inventory item should be received in the destination outlet before creating the transfer.',
              itemId: item.id,
              itemName: item.name,
              sourceOutletId,
              destinationOutletId,
              resolutionOptions: [
                'ENABLE_SHARED_MASTER_IN_DESTINATION',
                'MAP_TO_EXISTING_DESTINATION_ITEM',
              ],
            });
          }

          const destinationSetting =
            await tx.inventoryItemOutletSetting.findUnique({
              where: {
                businessId_outletId_itemId: {
                  businessId,
                  outletId: destinationOutletId,
                  itemId: mapping.destinationItemId,
                },
              },
            });
          if (!destinationSetting?.isActive) {
            throw new ConflictException({
              code: 'INVENTORY_TRANSFER_MAPPING_TARGET_NOT_ACTIVE',
              message:
                'The saved destination item mapping points to an item that is no longer enabled in the destination outlet. Resolve the item mapping again.',
              itemId: item.id,
              mappingId: mapping.id,
              destinationItemId: mapping.destinationItemId,
            });
          }

          destinationItem = await requireCanonicalItem(
            tx,
            businessId,
            mapping.destinationItemId,
          );
          conversionFactor = qty(mapping.conversionFactor);
          if (conversionFactor.lte(0)) {
            throw new ConflictException({
              code: 'INVENTORY_TRANSFER_MAPPING_FACTOR_INVALID',
              message:
                'The saved outlet item mapping has an invalid conversion factor. Resolve the mapping before transferring stock.',
              mappingId: mapping.id,
            });
          }
          mappingId = mapping.id;
        }

        const quantity = qty(line.quantity);
        if (quantity.lte(0)) {
          throw new BadRequestException(
            'Transfer line quantity must be greater than zero.',
          );
        }

        const balance = await tx.inventoryStockBalance.findUnique({
          where: {
            businessId_itemId_locationId: {
              businessId,
              itemId: item.id,
              locationId: sourceLocation.id,
            },
          },
          select: {
            quantityOnHand: true,
            quantityReserved: true,
          },
        });
        const reserved = qty(balance?.quantityReserved || 0);
        const unreserved = Prisma.Decimal.max(
          qty(balance?.quantityOnHand || 0).minus(reserved),
          new Prisma.Decimal(0),
        );
        let transferable = unreserved;

        if (item.batchTracking) {
          const usablePhysical = await usableBatchQuantity(tx, {
            businessId,
            itemId: item.id,
            locationId: sourceLocation.id,
            requireKnownExpiry: Boolean(item.expiryTracking),
          });
          transferable = Prisma.Decimal.min(
            unreserved,
            Prisma.Decimal.max(
              qty(usablePhysical).minus(reserved),
              new Prisma.Decimal(0),
            ),
          );
        }

        if (quantity.gt(transferable.plus(EPSILON))) {
          throw new ConflictException({
            code: 'INVENTORY_TRANSFER_SOURCE_STOCK_INSUFFICIENT',
            message:
              `Not enough transferable stock is available for ${item.name} in ${sourceLocation.name}.`,
            itemId: item.id,
            itemName: item.name,
            sourceLocationId: sourceLocation.id,
            requestedQuantity: quantity.toString(),
            transferableQuantity: transferable.toString(),
          });
        }

        validatedLines.push({
          item,
          destinationItem,
          mappingId,
          conversionFactor,
          quantity,
          note: clean(line.note, 500) || null,
        });
      }

      const suffix = Math.random().toString(36).slice(2, 8).toUpperCase();
      const transferNo = `IOT-${new Date().toISOString().slice(0, 10).replaceAll('-', '')}-${suffix}`;
      const transfer = await tx.inventoryInterOutletTransfer.create({
        data: {
          businessId,
          transferNo,
          status: 'DRAFT',
          sourceOutletId,
          destinationOutletId,
          sourceLocationId: sourceLocation.id,
          destinationLocationId: destinationLocation.id,
          reason,
          note: note || null,
          createdByUserId: actorId(actor),
        },
      });

      for (const line of validatedLines) {
        await tx.inventoryInterOutletTransferLine.create({
          data: {
            transferId: transfer.id,
            businessId,
            itemId: line.item.id,
            destinationItemId: line.destinationItem.id,
            itemMappingId: line.mappingId,
            stockUnitId: line.item.stockUnitId,
            destinationStockUnitId: line.destinationItem.stockUnitId,
            conversionFactor: line.conversionFactor,
            requestedQuantity: line.quantity,
            note: line.note,
          },
        });
      }

      await audit(tx, {
        businessId,
        outletId: sourceOutletId,
        locationId: sourceLocation.id,
        entityType: 'InventoryInterOutletTransfer',
        entityId: transfer.id,
        action: 'DRAFT_CREATED',
        reason,
        actor,
        metadata: {
          transferNo,
          destinationOutletId,
          destinationLocationId: destinationLocation.id,
          currentOutletAuthority: true,
        } as Prisma.InputJsonValue,
      });

      return tx.inventoryInterOutletTransfer.findUnique({
        where: { id: transfer.id },
        include: { lines: true },
      });
    });
  }

  private async transitionInterOutletTransfer(
    businessId: string,
    id: string,
    expected: string[],
    nextStatus: string,
    actor: InventoryActor,
    currentOutletId: string,
    reason?: string | null,
  ) {
    const transfer = await this.prisma.inventoryInterOutletTransfer.findFirst({
      where: { id, businessId },
    });
    if (!transfer) throw new NotFoundException('Inter-outlet transfer not found.');
    this.requireTransferActionOutlet(
      currentOutletId,
      transfer.sourceOutletId,
      'SOURCE',
    );
    await this.requirePermission(
      businessId,
      actor,
      'inventory.transfer.create',
      transfer.sourceOutletId,
    );
    if (!expected.includes(String(transfer.status))) {
      throw new ConflictException(
        `Transfer must be ${expected.join(' or ')} before ${nextStatus}.`,
      );
    }
    const now = new Date();
    const data: Record<string, unknown> = {
      status: nextStatus,
      version: { increment: 1 },
    };
    if (nextStatus === 'SUBMITTED') {
      data.submittedByUserId = actorId(actor);
      data.submittedAt = now;
    } else if (nextStatus === 'APPROVED') {
      data.approvedByUserId = actorId(actor);
      data.approvedAt = now;
    } else if (nextStatus === 'CANCELLED') {
      data.cancelledByUserId = actorId(actor);
      data.cancelledAt = now;
    }
    return this.prisma.$transaction(async (tx) => {
      const locked = await tx.inventoryInterOutletTransfer.updateMany({
        where: {
          id,
          businessId,
          status: transfer.status,
          version: transfer.version,
        },
        data: data as any,
      });
      if (locked.count !== 1) {
        throw new ConflictException(
          'Outlet transfer changed. Refresh and retry the lifecycle action.',
        );
      }
      await audit(tx, {
        businessId,
        outletId: transfer.sourceOutletId,
        locationId: transfer.sourceLocationId,
        entityType: 'InventoryInterOutletTransfer',
        entityId: id,
        action: nextStatus,
        reason,
        actor,
      });
      return tx.inventoryInterOutletTransfer.findUnique({ where: { id } });
    });
  }

  async submitInterOutletTransfer(
    businessId: string,
    id: string,
    actor: InventoryActor,
    currentOutletId: string,
  ) {
    return this.transitionInterOutletTransfer(
      businessId,
      id,
      ['DRAFT'],
      'SUBMITTED',
      actor,
      currentOutletId,
    );
  }

  async approveInterOutletTransfer(
    businessId: string,
    id: string,
    actor: InventoryActor,
    currentOutletId: string,
  ) {
    const transfer = await this.prisma.inventoryInterOutletTransfer.findFirst({
      where: { id, businessId },
    });
    if (!transfer) throw new NotFoundException('Inter-outlet transfer not found.');
    this.requireTransferActionOutlet(
      currentOutletId,
      transfer.sourceOutletId,
      'SOURCE',
    );
    await this.requirePermission(
      businessId,
      actor,
      'inventory.transfer.create',
      transfer.sourceOutletId,
    );
    if (transfer.status !== 'SUBMITTED') {
      throw new ConflictException('Only Submitted inter-outlet transfers can be approved.');
    }
    const sourcePolicy = await this.workflowPolicy(
      businessId,
      transfer.sourceOutletId,
    );
    const independentApproval =
      sourcePolicy.independentDocumentApproval;
    if (
      independentApproval &&
      transfer.submittedByUserId &&
      transfer.submittedByUserId === actorId(actor)
    ) {
      throw new ForbiddenException(
        'Independent Inventory document approval is enabled for the source outlet. Another authorized user must approve this outlet transfer.',
      );
    }
    return this.prisma.$transaction(async (tx) => {
      const locked = await tx.inventoryInterOutletTransfer.updateMany({
        where: { id, businessId, status: 'SUBMITTED', version: transfer.version },
        data: {
          status: 'APPROVED',
          approvedByUserId: actorId(actor),
          approvedAt: new Date(),
          version: { increment: 1 },
        },
      });
      if (locked.count !== 1) {
        throw new ConflictException('Outlet transfer changed. Refresh and retry.');
      }
      await audit(tx, {
        businessId,
        outletId: transfer.sourceOutletId,
        locationId: transfer.sourceLocationId,
        entityType: 'InventoryInterOutletTransfer',
        entityId: id,
        action: 'APPROVED',
        actor,
        metadata: {
          independentApprovalRequired: independentApproval,
          sourceOutletId: transfer.sourceOutletId,
          destinationOutletId: transfer.destinationOutletId,
        } as Prisma.InputJsonValue,
      });
      return tx.inventoryInterOutletTransfer.findUnique({ where: { id } });
    });
  }

  async cancelInterOutletTransfer(
    businessId: string,
    id: string,
    reason: string,
    actor: InventoryActor,
    currentOutletId: string,
  ) {
    if (clean(reason, 500).length < 3) {
      throw new BadRequestException('Cancellation reason is required.');
    }
    return this.transitionInterOutletTransfer(
      businessId,
      id,
      ['DRAFT', 'SUBMITTED', 'APPROVED'],
      'CANCELLED',
      actor,
      currentOutletId,
      reason,
    );
  }

  async dispatchInterOutletTransfer(
    businessId: string,
    id: string,
    actor: InventoryActor,
    currentOutletId: string,
  ) {
    const transfer = await this.prisma.inventoryInterOutletTransfer.findFirst({
      where: { id, businessId },
      include: { lines: true },
    });
    if (!transfer) throw new NotFoundException('Inter-outlet transfer not found.');
    this.requireTransferActionOutlet(
      currentOutletId,
      transfer.sourceOutletId,
      'SOURCE',
    );
    await this.requirePermission(
      businessId,
      actor,
      'inventory.transfer.create',
      transfer.sourceOutletId,
    );
    if (transfer.status !== 'APPROVED') {
      throw new ConflictException('Only Approved inter-outlet transfers can be dispatched.');
    }
    return this.prisma.$transaction(async (tx) => {
      const affected = new Set<string>();
      for (const line of transfer.lines) {
        const item = await requireCanonicalItem(tx, businessId, line.itemId);
        const quantity = qty(line.requestedQuantity);
        const balance = await requireNoNegative(tx, {
          businessId,
          itemId: item.id,
          locationId: transfer.sourceLocationId,
          quantity,
          context: 'inter-outlet dispatch',
        });
        const before = qty(balance.quantityOnHand);
        const after = qty(before.minus(quantity));
        let unitCost = money(balance.averageUnitCost);
        let totalCost = total(quantity, unitCost);
        let allocations: BatchAllocation[] = [];
        let nextAverage = money(balance.averageUnitCost);
        if (item.batchTracking) {
          allocations = await deductBatches(tx, {
            businessId,
            itemId: item.id,
            locationId: transfer.sourceLocationId,
            quantity,
            context: `inter-outlet dispatch for ${item.name}`,
            allowExpired: false,
            allowQuarantined: false,
            requireKnownExpiry: Boolean(item.expiryTracking),
          });
          const cost = allocationCost(allocations);
          unitCost = cost.unitCost;
          totalCost = cost.totalCost;
          nextAverage = await remainingBatchAverageUnitCost(
            tx,
            businessId,
            item.id,
            transfer.sourceLocationId,
          );
        } else {
          unitCost = requirePositiveInventoryUnitCost(
            balance.averageUnitCost,
            `Inter-outlet dispatch for ${item.name}`,
          );
          totalCost = total(quantity, unitCost);
          allocations = [
            {
              batchId: '',
              quantity,
              unitCost,
              totalCost,
              batchNo: null,
              expiryDate: null,
              supplierId: item.supplierId,
            },
          ];
        }
        await setBalanceOptimistic(tx, {
          businessId,
          itemId: item.id,
          locationId: transfer.sourceLocationId,
          expectedVersion: balance.version,
          expectedOnHand: balance.quantityOnHand,
          expectedReserved: balance.quantityReserved,
          nextOnHand: after,
          nextAverageUnitCost: nextAverage,
          lastMovementAt: new Date(),
          context: 'inter-outlet dispatch',
        });
        await createMovement(tx, {
          businessId,
          itemId: item.id,
          locationId: transfer.sourceLocationId,
          actionType: 'INTER_OUTLET_DISPATCH',
          movementKind: InventoryStockMovementKind.TRANSFER_OUT,
          quantity,
          sourceQuantity: quantity,
          sourceUnitId: item.stockUnitId,
          stockUnitId: item.stockUnitId,
          unitCost,
          totalCost,
          stockBefore: before,
          stockAfter: after,
          note: transfer.reason,
          referenceType: 'INVENTORY_INTER_OUTLET_TRANSFER',
          referenceId: transfer.id,
          performedByUserId: actorId(actor),
          allocations: item.batchTracking ? allocations : [],
        });
        await tx.inventoryInterOutletTransferLine.update({
          where: { id: line.id },
          data: {
            dispatchedQuantity: quantity,
            unitCost,
            totalCost,
          },
        });
        for (const allocation of allocations) {
          await tx.inventoryInterOutletTransferAllocation.create({
            data: {
              transferLineId: line.id,
              businessId,
              sourceBatchId: allocation.batchId || null,
              batchNo: allocation.batchNo,
              expiryDate: allocation.expiryDate,
              supplierId: allocation.supplierId || item.supplierId || null,
              quantityDispatched: allocation.quantity,
              unitCost: allocation.unitCost,
              totalCost: allocation.totalCost,
            },
          });
        }
        affected.add(item.id);
      }
      for (const itemId of affected) {
        await refreshLegacyItemProjection(tx, businessId, itemId);
      }
      const lockedTransfer = await tx.inventoryInterOutletTransfer.updateMany({
        where: {
          id,
          businessId,
          status: 'APPROVED',
          version: transfer.version,
        },
        data: {
          status: 'DISPATCHED',
          dispatchedByUserId: actorId(actor),
          dispatchedAt: new Date(),
          version: { increment: 1 },
        },
      });
      if (lockedTransfer.count !== 1) {
        throw new ConflictException(
          'Outlet transfer changed. Refresh before dispatching again.',
        );
      }
      await audit(tx, {
        businessId,
        outletId: transfer.sourceOutletId,
        locationId: transfer.sourceLocationId,
        entityType: 'InventoryInterOutletTransfer',
        entityId: id,
        action: 'DISPATCHED',
        reason: transfer.reason,
        actor,
        metadata: { destinationOutletId: transfer.destinationOutletId } as Prisma.InputJsonValue,
      });
      return tx.inventoryInterOutletTransfer.findUnique({ where: { id } });
    });
  }

  async receiveInterOutletTransfer(
    businessId: string,
    id: string,
    dto: {
      lines: Array<{
        lineId: string;
        receivedQuantity: number | string;
        rejectedQuantity?: number | string;
      }>;
      reason?: string;
    },
    actor: InventoryActor,
    currentOutletId: string,
  ) {
    const transfer = await this.prisma.inventoryInterOutletTransfer.findFirst({
      where: { id, businessId },
      include: {
        lines: {
          include: {
            allocations: { orderBy: { createdAt: 'asc' } },
          },
        },
      },
    });
    if (!transfer) {
      throw new NotFoundException('Inter-outlet transfer not found.');
    }

    this.requireTransferActionOutlet(
      currentOutletId,
      transfer.destinationOutletId,
      'DESTINATION',
    );
    await this.requirePermission(
      businessId,
      actor,
      'inventory.transfer.create',
      transfer.destinationOutletId,
    );

    if (
      !['DISPATCHED', 'PARTIALLY_RECEIVED'].includes(
        String(transfer.status),
      )
    ) {
      throw new ConflictException(
        'Transfer must be In Transit before receiving.',
      );
    }
    if (!dto.lines?.length) {
      throw new BadRequestException('Receipt lines are required.');
    }

    const receiptReason = clean(dto.reason, 500);
    const hasRejectedQuantity = dto.lines.some((line) =>
      qty(line.rejectedQuantity || 0).gt(0),
    );
    if (hasRejectedQuantity && receiptReason.length < 3) {
      throw new BadRequestException({
        code: 'INVENTORY_TRANSFER_REJECTION_REASON_REQUIRED',
        message:
          'Record a receiving reason when any transferred quantity is rejected or short.',
      });
    }

    return this.prisma.$transaction(async (tx) => {
      const affected = new Set<string>();
      let mappedReceiptLines = 0;

      for (const input of dto.lines) {
        const line = transfer.lines.find(
          (row) => row.id === input.lineId,
        );
        if (!line) {
          throw new BadRequestException(
            'Transfer receipt line is invalid.',
          );
        }

        const accepted = qty(input.receivedQuantity);
        const rejected = qty(input.rejectedQuantity || 0);
        if (
          accepted.lt(0) ||
          rejected.lt(0) ||
          accepted.plus(rejected).lte(0)
        ) {
          throw new BadRequestException(
            'Received or rejected quantity must be greater than zero.',
          );
        }

        const outstanding = qty(line.dispatchedQuantity)
          .minus(qty(line.receivedQuantity))
          .minus(qty(line.returnedQuantity));

        if (accepted.plus(rejected).gt(outstanding.plus(EPSILON))) {
          throw new ConflictException(
            'Receipt quantity exceeds quantity still in transit.',
          );
        }

        const sourceItem = await requireCanonicalItem(
          tx,
          businessId,
          line.itemId,
        );
        const destinationItemId =
          clean(line.destinationItemId, 120) || line.itemId;
        const destinationItem = await requireCanonicalItem(
          tx,
          businessId,
          destinationItemId,
        );
        const conversionFactor = qty(line.conversionFactor || 1);
        if (conversionFactor.lte(0)) {
          throw new ConflictException({
            code: 'INVENTORY_TRANSFER_LINE_CONVERSION_INVALID',
            message:
              'The transfer line has an invalid destination conversion factor.',
            lineId: line.id,
          });
        }

        const destinationSetting =
          await tx.inventoryItemOutletSetting.findUnique({
            where: {
              businessId_outletId_itemId: {
                businessId,
                outletId: transfer.destinationOutletId,
                itemId: destinationItem.id,
              },
            },
          });
        if (!destinationSetting?.isActive) {
          throw new ConflictException({
            code: 'INVENTORY_TRANSFER_DESTINATION_ITEM_NOT_ACTIVE',
            message:
              'The destination Inventory item is no longer enabled in the receiving outlet. Re-enable it before receiving this transfer.',
            lineId: line.id,
            destinationItemId: destinationItem.id,
          });
        }

        const destinationAccepted = accepted.mul(conversionFactor);

        if (accepted.gt(0)) {
          const balance = await requireBalance(
            tx,
            businessId,
            destinationItem.id,
            transfer.destinationLocationId,
          );
          const before = qty(balance.quantityOnHand);
          const after = qty(before.plus(destinationAccepted));

          let remainingAccepted = accepted;
          let acceptedValue = new Prisma.Decimal(0);

          const movementRows: Array<{
            sourceQuantity: Prisma.Decimal;
            destinationQuantity: Prisma.Decimal;
            unitCost: Prisma.Decimal;
            totalCost: Prisma.Decimal;
            batchId: string | null;
            sourceAllocationId: string;
          }> = [];

          for (const allocation of line.allocations) {
            if (remainingAccepted.lte(EPSILON)) break;

            const allocationOutstanding = qty(
              allocation.quantityDispatched,
            )
              .minus(qty(allocation.quantityReceived))
              .minus(qty(allocation.quantityReturned));

            if (allocationOutstanding.lte(0)) continue;

            const takeSource = allocationOutstanding.lt(
              remainingAccepted,
            )
              ? allocationOutstanding
              : remainingAccepted;

            const destinationQuantity =
              takeSource.mul(conversionFactor);
            const sourceUnitCost = money(allocation.unitCost);
            const value = total(takeSource, sourceUnitCost);
            const destinationUnitCost =
              destinationQuantity.gt(0)
                ? money(value.div(destinationQuantity))
                : new Prisma.Decimal(0);

            let destinationBatchId: string | null = null;

            if (destinationItem.batchTracking) {
              const destinationBatch = await createInboundBatch(tx, {
                businessId,
                itemId: destinationItem.id,
                locationId: transfer.destinationLocationId,
                supplierId: allocation.supplierId,
                batchNo: allocation.batchNo,
                expiryDate: allocation.expiryDate,
                quantity: destinationQuantity,
                unitCost: destinationUnitCost,
                note:
                  line.itemMappingId
                    ? `Inter-outlet mapped receipt ${transfer.transferNo}; source item ${sourceItem.name}`
                    : `Inter-outlet receipt ${transfer.transferNo}`,
              });
              destinationBatchId = destinationBatch.id;
            }

            await tx.inventoryInterOutletTransferAllocation.update({
              where: { id: allocation.id },
              data: {
                quantityReceived: { increment: takeSource },
              },
            });

            movementRows.push({
              sourceQuantity: takeSource,
              destinationQuantity,
              unitCost: destinationUnitCost,
              totalCost: value,
              batchId: destinationBatchId,
              sourceAllocationId: allocation.id,
            });

            acceptedValue = acceptedValue.plus(value);
            remainingAccepted =
              remainingAccepted.minus(takeSource);
          }

          if (remainingAccepted.gt(EPSILON)) {
            throw new ConflictException(
              'Transfer allocation evidence is insufficient for this receipt.',
            );
          }

          const incomingCost = destinationAccepted.gt(0)
            ? money(acceptedValue.div(destinationAccepted))
            : new Prisma.Decimal(0);

          const nextAverage = before.gt(0)
            ? weightedAverageInventoryUnitCost({
                currentQuantity: before,
                currentUnitCost: balance.averageUnitCost,
                incomingQuantity: destinationAccepted,
                incomingUnitCost: incomingCost,
              })
            : incomingCost;

          await setBalanceOptimistic(tx, {
            businessId,
            itemId: destinationItem.id,
            locationId: transfer.destinationLocationId,
            expectedVersion: balance.version,
            expectedOnHand: balance.quantityOnHand,
            expectedReserved: balance.quantityReserved,
            nextOnHand: after,
            nextAverageUnitCost: nextAverage,
            lastMovementAt: new Date(),
            context: 'inter-outlet receipt',
          });

          let runningBefore = before;
          for (const movementRow of movementRows) {
            const runningAfter = runningBefore.plus(
              movementRow.destinationQuantity,
            );

            await createMovement(tx, {
              businessId,
              itemId: destinationItem.id,
              locationId: transfer.destinationLocationId,
              batchId: movementRow.batchId,
              actionType: line.itemMappingId
                ? 'INTER_OUTLET_MAPPED_RECEIPT'
                : 'INTER_OUTLET_RECEIPT',
              movementKind: InventoryStockMovementKind.TRANSFER_IN,
              quantity: movementRow.destinationQuantity,
              sourceQuantity: movementRow.sourceQuantity,
              sourceUnitId: sourceItem.stockUnitId,
              stockUnitId: destinationItem.stockUnitId,
              unitCost: movementRow.unitCost,
              totalCost: movementRow.totalCost,
              stockBefore: runningBefore,
              stockAfter: runningAfter,
              note: line.itemMappingId
                ? `${transfer.reason}; received from ${sourceItem.name} using mapping ${line.itemMappingId}`
                : transfer.reason,
              referenceType: 'INVENTORY_INTER_OUTLET_TRANSFER',
              referenceId: transfer.id,
              performedByUserId: actorId(actor),
            });

            runningBefore = runningAfter;
          }

          affected.add(destinationItem.id);
          if (line.itemMappingId) mappedReceiptLines += 1;
        }

        await tx.inventoryInterOutletTransferLine.update({
          where: { id: line.id },
          data: {
            receivedQuantity: { increment: accepted },
            destinationReceivedQuantity: {
              increment: destinationAccepted,
            },
            rejectedQuantity: { increment: rejected },
          },
        });
      }

      for (const itemId of affected) {
        await refreshLegacyItemProjection(tx, businessId, itemId);
      }

      const freshLines =
        await tx.inventoryInterOutletTransferLine.findMany({
          where: { transferId: id },
        });

      const remaining = freshLines.reduce(
        (sum, row) =>
          sum.plus(
            qty(row.dispatchedQuantity)
              .minus(qty(row.receivedQuantity))
              .minus(qty(row.returnedQuantity)),
          ),
        new Prisma.Decimal(0),
      );

      const nextStatus =
        remaining.lte(EPSILON)
          ? 'RECEIVED'
          : 'PARTIALLY_RECEIVED';

      const lockedTransfer =
        await tx.inventoryInterOutletTransfer.updateMany({
          where: {
            id,
            businessId,
            status: transfer.status,
            version: transfer.version,
          },
          data: {
            status: nextStatus,
            receivedByUserId: actorId(actor),
            receivedAt:
              nextStatus === 'RECEIVED'
                ? new Date()
                : transfer.receivedAt,
            version: { increment: 1 },
          },
        });

      if (lockedTransfer.count !== 1) {
        throw new ConflictException(
          'Outlet transfer changed. Refresh before receiving again.',
        );
      }

      await audit(tx, {
        businessId,
        outletId: transfer.destinationOutletId,
        locationId: transfer.destinationLocationId,
        entityType: 'InventoryInterOutletTransfer',
        entityId: id,
        action: nextStatus,
        reason: receiptReason || transfer.reason,
        actor,
        metadata: {
          currentOutletAuthority: true,
          sourceOutletId: transfer.sourceOutletId,
          destinationOutletId: transfer.destinationOutletId,
          mappedReceiptLines,
          destinationIdentityPreserved: true,
        } as Prisma.InputJsonValue,
      });

      return tx.inventoryInterOutletTransfer.findUnique({
        where: { id },
      });
    });
  }

  async returnInterOutletOutstanding(
    businessId: string,
    id: string,
    reason: string,
    actor: InventoryActor,
    currentOutletId: string,
  ) {
    if (clean(reason, 500).length < 3) {
      throw new BadRequestException('Return-to-source reason is required.');
    }
    const transfer = await this.prisma.inventoryInterOutletTransfer.findFirst({
      where: { id, businessId },
      include: { lines: { include: { allocations: true } } },
    });
    if (!transfer) throw new NotFoundException('Inter-outlet transfer not found.');
    this.requireTransferActionOutlet(
      currentOutletId,
      transfer.sourceOutletId,
      'SOURCE',
    );
    await this.requirePermission(
      businessId,
      actor,
      'inventory.transfer.create',
      transfer.sourceOutletId,
    );
    if (!['DISPATCHED', 'PARTIALLY_RECEIVED'].includes(String(transfer.status))) {
      throw new ConflictException('Only in-transit quantity can be returned to source.');
    }
    return this.prisma.$transaction(async (tx) => {
      const affected = new Set<string>();
      for (const line of transfer.lines) {
        const outstanding = qty(line.dispatchedQuantity)
          .minus(qty(line.receivedQuantity))
          .minus(qty(line.returnedQuantity));
        if (outstanding.lte(EPSILON)) continue;
        const item = await requireCanonicalItem(tx, businessId, line.itemId);
        const balance = await requireBalance(
          tx,
          businessId,
          item.id,
          transfer.sourceLocationId,
        );
        const before = qty(balance.quantityOnHand);
        const after = before.plus(outstanding);
        let restoredValue = new Prisma.Decimal(0);
        for (const allocation of line.allocations) {
          const allocationOutstanding = qty(allocation.quantityDispatched)
            .minus(qty(allocation.quantityReceived))
            .minus(qty(allocation.quantityReturned));
          if (allocationOutstanding.lte(EPSILON)) continue;
          if (allocation.sourceBatchId) {
            await tx.inventoryStockBatch.update({
              where: { id: allocation.sourceBatchId },
              data: { quantityRemaining: { increment: allocationOutstanding } },
            });
          }
          await tx.inventoryInterOutletTransferAllocation.update({
            where: { id: allocation.id },
            data: { quantityReturned: { increment: allocationOutstanding } },
          });
          restoredValue = restoredValue.plus(
            total(allocationOutstanding, allocation.unitCost),
          );
        }
        const restoredCost = outstanding.gt(0)
          ? money(restoredValue.div(outstanding))
          : money(balance.averageUnitCost);
        const nextAverage = before.gt(0)
          ? weightedAverageInventoryUnitCost({
              currentQuantity: before,
              currentUnitCost: balance.averageUnitCost,
              incomingQuantity: outstanding,
              incomingUnitCost: restoredCost,
            })
          : restoredCost;
        await setBalanceOptimistic(tx, {
          businessId,
          itemId: item.id,
          locationId: transfer.sourceLocationId,
          expectedVersion: balance.version,
          expectedOnHand: balance.quantityOnHand,
          expectedReserved: balance.quantityReserved,
          nextOnHand: after,
          nextAverageUnitCost: nextAverage,
          lastMovementAt: new Date(),
          context: 'inter-outlet return to source',
        });
        await createMovement(tx, {
          businessId,
          itemId: item.id,
          locationId: transfer.sourceLocationId,
          actionType: 'INTER_OUTLET_RETURN_TO_SOURCE',
          movementKind: InventoryStockMovementKind.TRANSFER_IN,
          quantity: outstanding,
          sourceQuantity: outstanding,
          sourceUnitId: item.stockUnitId,
          stockUnitId: item.stockUnitId,
          unitCost: restoredCost,
          totalCost: restoredValue,
          stockBefore: before,
          stockAfter: after,
          note: reason,
          referenceType: 'INVENTORY_INTER_OUTLET_TRANSFER_RETURN',
          referenceId: transfer.id,
          performedByUserId: actorId(actor),
        });
        await tx.inventoryInterOutletTransferLine.update({
          where: { id: line.id },
          data: { returnedQuantity: { increment: outstanding } },
        });
        affected.add(item.id);
      }
      for (const itemId of affected) {
        await refreshLegacyItemProjection(tx, businessId, itemId);
      }
      const lockedTransfer = await tx.inventoryInterOutletTransfer.updateMany({
        where: {
          id,
          businessId,
          status: transfer.status,
          version: transfer.version,
        },
        data: {
          status: 'RETURNED',
          returnedByUserId: actorId(actor),
          returnedAt: new Date(),
          version: { increment: 1 },
        },
      });
      if (lockedTransfer.count !== 1) {
        throw new ConflictException(
          'Outlet transfer changed. Refresh before returning stock again.',
        );
      }
      await audit(tx, {
        businessId,
        outletId: transfer.sourceOutletId,
        locationId: transfer.sourceLocationId,
        entityType: 'InventoryInterOutletTransfer',
        entityId: id,
        action: 'OUTSTANDING_RETURNED_TO_SOURCE',
        reason,
        actor,
      });
      return tx.inventoryInterOutletTransfer.findUnique({ where: { id } });
    });
  }

  async auditEvents(
    businessId: string,
    filters: {
      entityType?: string | null;
      entityId?: string | null;
      locationId?: string | null;
      outletId?: string | null;
    } = {},
  ) {
    await this.requireOperational(businessId, filters.outletId || null);
    return this.prisma.inventoryAuditEvent.findMany({
      where: {
        businessId,
        ...(filters.entityType ? { entityType: filters.entityType } : {}),
        ...(filters.entityId ? { entityId: filters.entityId } : {}),
        ...(filters.locationId ? { locationId: filters.locationId } : {}),
        ...(filters.outletId
          ? {
              OR: [
                { outletId: filters.outletId },
                { outletId: null },
              ],
            }
          : {}),
      },
      orderBy: { createdAt: 'desc' },
      take: 300,
    });
  }
}
