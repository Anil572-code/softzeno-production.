import { BadRequestException, ConflictException } from '@nestjs/common';
import { Prisma } from '@prisma/client';

const INVENTORY_QUANTITY_SCALE = 6;
const INVENTORY_UNIT_COST_SCALE = 6;
const INVENTORY_VALUE_SCALE = 6;
const INVENTORY_EPSILON = new Prisma.Decimal('0.000001');

export type CanonicalInventoryItemValuation = {
  id: string;
  batchTracking: boolean;
  currentStock: Prisma.Decimal | number | string;
  costPrice: Prisma.Decimal | number | string;
};

export type CanonicalInventoryBatchValuation = {
  itemId: string;
  quantityRemaining: Prisma.Decimal | number | string;
  unitCost: Prisma.Decimal | number | string;
};

export type CanonicalInventoryValuation = {
  value: Prisma.Decimal;
  incompleteItemIds: string[];
  itemValues: Map<string, Prisma.Decimal | null>;
};

export type TrackedInventoryCostAllocation = {
  batchId: string | null;
  quantity: Prisma.Decimal;
  unitCost: Prisma.Decimal;
  totalCost: Prisma.Decimal;
};

function decimal(value: unknown, fallback = '0'): Prisma.Decimal {
  try {
    const resolved =
      value === null || value === undefined || value === '' ? fallback : value;
    const parsed = new Prisma.Decimal(resolved as any);
    return parsed.isFinite() ? parsed : new Prisma.Decimal(fallback);
  } catch {
    return new Prisma.Decimal(fallback);
  }
}

function round(value: Prisma.Decimal, scale: number): Prisma.Decimal {
  return value.toDecimalPlaces(scale, Prisma.Decimal.ROUND_HALF_UP);
}

export function inventoryQuantity(value: unknown): Prisma.Decimal {
  return round(decimal(value), INVENTORY_QUANTITY_SCALE);
}

export function inventoryUnitCost(value: unknown): Prisma.Decimal {
  return round(decimal(value), INVENTORY_UNIT_COST_SCALE);
}

export function inventoryTotalCost(
  quantity: unknown,
  unitCost: unknown,
): Prisma.Decimal {
  return round(
    inventoryQuantity(quantity).mul(inventoryUnitCost(unitCost)),
    INVENTORY_VALUE_SCALE,
  );
}

export function requirePositiveInventoryUnitCost(
  value: unknown,
  context: string,
): Prisma.Decimal {
  const cost = inventoryUnitCost(value);
  if (cost.lte(0)) {
    throw new BadRequestException({
      code: 'INVENTORY_COST_REQUIRED',
      message: `${context} requires a positive unit cost before stock can be valued.`,
    });
  }
  return cost;
}

export function weightedAverageInventoryUnitCost(input: {
  currentQuantity: unknown;
  currentUnitCost: unknown;
  incomingQuantity: unknown;
  incomingUnitCost: unknown;
}): Prisma.Decimal {
  const currentQuantity = inventoryQuantity(input.currentQuantity);
  const incomingQuantity = inventoryQuantity(input.incomingQuantity);
  const incomingUnitCost = requirePositiveInventoryUnitCost(
    input.incomingUnitCost,
    'Incoming inventory',
  );
  const currentUnitCost =
    currentQuantity.gt(0)
      ? requirePositiveInventoryUnitCost(
          input.currentUnitCost,
          'Existing inventory',
        )
      : inventoryUnitCost(input.currentUnitCost);
  const resultingQuantity = currentQuantity.plus(incomingQuantity);
  if (resultingQuantity.lte(0)) {
    return incomingUnitCost;
  }
  const currentValue = currentQuantity.gt(0)
    ? currentQuantity.mul(currentUnitCost)
    : new Prisma.Decimal(0);
  const incomingValue = incomingQuantity.mul(incomingUnitCost);
  return round(
    currentValue.plus(incomingValue).div(resultingQuantity),
    INVENTORY_UNIT_COST_SCALE,
  );
}

export async function deductTrackedInventoryCost(
  tx: Prisma.TransactionClient,
  input: {
    businessId: string;
    itemId: string;
    quantity: unknown;
    context: string;
  },
): Promise<TrackedInventoryCostAllocation> {
  const quantity = inventoryQuantity(input.quantity);
  if (quantity.lte(0)) {
    return {
      batchId: null,
      quantity,
      unitCost: new Prisma.Decimal(0),
      totalCost: new Prisma.Decimal(0),
    };
  }

  const availableBatches = await tx.inventoryStockBatch.findMany({
    where: {
      businessId: input.businessId,
      itemId: input.itemId,
      quantityRemaining: { gt: 0 },
    },
    orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
  });

  availableBatches.sort((first, second) => {
    const firstExpiry = first.expiryDate
      ? first.expiryDate.getTime()
      : Number.MAX_SAFE_INTEGER;
    const secondExpiry = second.expiryDate
      ? second.expiryDate.getTime()
      : Number.MAX_SAFE_INTEGER;
    if (firstExpiry !== secondExpiry) return firstExpiry - secondExpiry;
    const createdDifference =
      first.createdAt.getTime() - second.createdAt.getTime();
    if (createdDifference !== 0) return createdDifference;
    return first.id.localeCompare(second.id);
  });

  let remaining = quantity;
  let totalCost = new Prisma.Decimal(0);
  const usedBatchIds: string[] = [];

  for (const batch of availableBatches) {
    if (remaining.lte(INVENTORY_EPSILON)) break;
    const available = inventoryQuantity(batch.quantityRemaining);
    if (available.lte(0)) continue;
    const batchUnitCost = requirePositiveInventoryUnitCost(
      batch.unitCost,
      `${input.context} batch ${batch.batchNo || batch.id}`,
    );
    const deductQuantity = available.lt(remaining) ? available : remaining;
    const nextRemaining = inventoryQuantity(available.minus(deductQuantity));
    const batchUpdate = await tx.inventoryStockBatch.updateMany({
      where: {
        id: batch.id,
        businessId: input.businessId,
        itemId: input.itemId,
        quantityRemaining: batch.quantityRemaining,
      },
      data: { quantityRemaining: nextRemaining },
    });
    if (batchUpdate.count !== 1) {
      throw new ConflictException(
        `Inventory batch changed during ${input.context}. Refresh and try again.`,
      );
    }
    usedBatchIds.push(batch.id);
    totalCost = totalCost.plus(
      inventoryTotalCost(deductQuantity, batchUnitCost),
    );
    remaining = inventoryQuantity(remaining.minus(deductQuantity));
  }

  if (remaining.gt(INVENTORY_EPSILON)) {
    throw new BadRequestException(
      `Not enough batch stock available for ${input.context}.`,
    );
  }

  totalCost = round(totalCost, INVENTORY_VALUE_SCALE);
  return {
    batchId: usedBatchIds.length === 1 ? usedBatchIds[0] : null,
    quantity,
    unitCost: round(totalCost.div(quantity), INVENTORY_UNIT_COST_SCALE),
    totalCost,
  };
}

export async function remainingTrackedInventoryUnitCost(
  tx: Prisma.TransactionClient,
  businessId: string,
  itemId: string,
): Promise<Prisma.Decimal | null> {
  const batches = await tx.inventoryStockBatch.findMany({
    where: {
      businessId,
      itemId,
      quantityRemaining: { gt: 0 },
    },
    select: {
      quantityRemaining: true,
      unitCost: true,
    },
  });
  if (batches.length === 0) return null;

  let totalQuantity = new Prisma.Decimal(0);
  let totalValue = new Prisma.Decimal(0);
  for (const batch of batches) {
    const quantity = inventoryQuantity(batch.quantityRemaining);
    if (quantity.lte(0)) continue;
    const cost = inventoryUnitCost(batch.unitCost);
    if (cost.lte(0)) return null;
    totalQuantity = totalQuantity.plus(quantity);
    totalValue = totalValue.plus(inventoryTotalCost(quantity, cost));
  }
  if (totalQuantity.lte(0)) return null;
  return round(totalValue.div(totalQuantity), INVENTORY_UNIT_COST_SCALE);
}

export function calculateCanonicalInventoryStockValue(
  items: CanonicalInventoryItemValuation[],
  batches: CanonicalInventoryBatchValuation[],
): CanonicalInventoryValuation {
  const batchesByItem = new Map<string, CanonicalInventoryBatchValuation[]>();
  for (const batch of batches) {
    const rows = batchesByItem.get(batch.itemId) ?? [];
    rows.push(batch);
    batchesByItem.set(batch.itemId, rows);
  }

  let value = new Prisma.Decimal(0);
  const incompleteItemIds = new Set<string>();
  const itemValues = new Map<string, Prisma.Decimal | null>();

  for (const item of items) {
    const currentStock = inventoryQuantity(item.currentStock);
    if (currentStock.lte(0)) {
      itemValues.set(item.id, new Prisma.Decimal(0));
      continue;
    }

    if (!item.batchTracking) {
      const cost = inventoryUnitCost(item.costPrice);
      if (cost.lte(0)) {
        incompleteItemIds.add(item.id);
        itemValues.set(item.id, null);
        continue;
      }
      const itemValue = inventoryTotalCost(currentStock, cost);
      itemValues.set(item.id, itemValue);
      value = value.plus(itemValue);
      continue;
    }

    const itemBatches = batchesByItem.get(item.id) ?? [];
    let batchQuantity = new Prisma.Decimal(0);
    let batchValue = new Prisma.Decimal(0);
    let incomplete = false;
    for (const batch of itemBatches) {
      const quantity = inventoryQuantity(batch.quantityRemaining);
      if (quantity.lte(0)) continue;
      const cost = inventoryUnitCost(batch.unitCost);
      batchQuantity = batchQuantity.plus(quantity);
      if (cost.lte(0)) {
        incomplete = true;
        continue;
      }
      batchValue = batchValue.plus(inventoryTotalCost(quantity, cost));
    }
    if (batchQuantity.minus(currentStock).abs().gt(INVENTORY_EPSILON)) {
      incomplete = true;
    }
    if (incomplete) {
      incompleteItemIds.add(item.id);
      itemValues.set(item.id, null);
      continue;
    }
    const itemValue = round(batchValue, INVENTORY_VALUE_SCALE);
    itemValues.set(item.id, itemValue);
    value = value.plus(itemValue);
  }

  return {
    value: round(value, INVENTORY_VALUE_SCALE),
    incompleteItemIds: [...incompleteItemIds].sort(),
    itemValues,
  };
}
