from pathlib import Path
import re
inventory_path = Path(r".\app\backend\src\modules\inventory\services\inventory.service.ts")
orders_path = Path(r".\app\backend\src\modules\orders\services\orders.service.ts")
inventory = inventory_path.read_text(encoding="utf-8-sig")
orders = orders_path.read_text(encoding="utf-8-sig")
# ------------------------------------------------------------
# 1. Add local type to inventory service
# ------------------------------------------------------------
if "type BatchDeductionCost = {" not in inventory:
    marker = "@Injectable()\nexport class InventoryService"
    if marker not in inventory:
        raise SystemExit("InventoryService marker not found.")
    inventory = inventory.replace(
        marker,
        """type BatchDeductionCost = {
  batchId: string | null;
  quantity: number;
  unitCost: number;
  totalCost: number;
};
""" + marker,
        1,
    )
# ------------------------------------------------------------
# 2. Replace stockAction with FEFO/FIFO batch-cost aware version
# ------------------------------------------------------------
stock_start = inventory.find("  async stockAction(")
stock_end = inventory.find("\n\n  batches(businessId", stock_start)
if stock_start == -1 or stock_end == -1:
    raise SystemExit("Could not find inventory stockAction method boundary.")
new_stock_action = r'''  private async deductBatchStock(
    tx: Prisma.TransactionClient,
    businessId: string,
    itemId: string,
    quantity: number,
  ): Promise<BatchDeductionCost> {
    let remainingToDeduct = quantity;
    let firstBatchId: string | null = null;
    let actualTotalCost = 0;
    const availableBatches = await tx.inventoryStockBatch.findMany({
      where: {
        businessId,
        itemId,
        quantityRemaining: {
          gt: 0,
        },
      },
      orderBy: [{ createdAt: 'asc' }],
    });
    availableBatches.sort((first, second) => {
      const firstExpiry = first.expiryDate
        ? new Date(first.expiryDate).getTime()
        : Number.MAX_SAFE_INTEGER;
      const secondExpiry = second.expiryDate
        ? new Date(second.expiryDate).getTime()
        : Number.MAX_SAFE_INTEGER;
      if (firstExpiry !== secondExpiry) {
        return firstExpiry - secondExpiry;
      }
      return (
        new Date(first.createdAt).getTime() -
        new Date(second.createdAt).getTime()
      );
    });
    for (const currentBatch of availableBatches) {
      if (remainingToDeduct <= 0) break;
      const batchRemaining = this.toNumber(currentBatch.quantityRemaining);
      const deductNow = Math.min(batchRemaining, remainingToDeduct);
      const batchUnitCost = this.toNumber(currentBatch.unitCost);
      const nextRemaining = batchRemaining - deductNow;
      await tx.inventoryStockBatch.update({
        where: { id: currentBatch.id },
        data: {
          quantityRemaining: this.toDecimal(nextRemaining),
        },
      });
      if (!firstBatchId) {
        firstBatchId = currentBatch.id;
      }
      actualTotalCost += deductNow * batchUnitCost;
      remainingToDeduct -= deductNow;
    }
    if (remainingToDeduct > 0.000001) {
      throw new BadRequestException(
        'Not enough batch stock available for this action',
      );
    }
    return {
      batchId: firstBatchId,
      quantity,
      unitCost: quantity > 0 ? actualTotalCost / quantity : 0,
      totalCost: actualTotalCost,
    };
  }
  async stockAction(businessId: string, userId: string, dto: StockActionDto) {
    const item = await this.ensureItem(businessId, dto.itemId);
    if (!dto.actionType) {
      throw new BadRequestException('Stock action type is required');
    }
    if (dto.actionType !== 'ADJUSTMENT' && (!dto.quantity || dto.quantity <= 0)) {
      throw new BadRequestException('Quantity must be greater than 0');
    }
    if (
      dto.actionType === 'ADJUSTMENT' &&
      (dto.finalStock === undefined || dto.finalStock < 0)
    ) {
      throw new BadRequestException('Final stock must be 0 or greater');
    }
    const before = this.toNumber(item.currentStock);
    const quantity = this.toNumber(dto.quantity);
    const finalStock = this.toNumber(dto.finalStock);
    const reservedBeforeAction = await this.prisma.inventoryStockReservation.aggregate({
      where: {
        businessId,
        inventoryItemId: item.id,
        status: 'DRAFT',
      },
      _sum: {
        quantity: true,
      },
    });
    const reservedQuantity = this.toNumber(reservedBeforeAction._sum.quantity);
    const availableBeforeAction = Math.max(before - reservedQuantity, 0);
    if (
      ['CONSUMPTION', 'WASTAGE', 'RETURN_TO_SUPPLIER'].includes(dto.actionType) &&
      quantity > availableBeforeAction
    ) {
      throw new BadRequestException(
        'Stock cannot go below reserved quantity. Quantity is greater than available stock',
      );
    }
    if (dto.actionType === 'ADJUSTMENT' && finalStock < reservedQuantity) {
      throw new BadRequestException(
        'Final stock cannot be lower than reserved stock',
      );
    }
    let after = before;
    if (dto.actionType === 'OPENING_STOCK') after = before + quantity;
    if (dto.actionType === 'PURCHASE') after = before + quantity;
    if (dto.actionType === 'CONSUMPTION') after = before - quantity;
    if (dto.actionType === 'WASTAGE') after = before - quantity;
    if (dto.actionType === 'RETURN_TO_SUPPLIER') after = before - quantity;
    if (dto.actionType === 'ADJUSTMENT') after = finalStock;
    const movementQuantity =
      dto.actionType === 'ADJUSTMENT' ? Math.abs(after - before) : quantity;
    const inputUnitCost = this.toNumber(dto.unitCost);
    let movementBatchId: string | null = null;
    let movementUnitCost = inputUnitCost;
    let movementTotalCost = movementQuantity * inputUnitCost;
    return this.prisma.$transaction(async (tx) => {
      const updatedItem = await tx.inventoryItem.update({
        where: { id: item.id },
        data: {
          currentStock: this.toDecimal(after),
          costPrice:
            dto.unitCost === undefined ? undefined : this.toDecimal(dto.unitCost),
        },
      });
      let batch: Prisma.InventoryStockBatchGetPayload<{}> | null = null;
      if (
        ['OPENING_STOCK', 'PURCHASE'].includes(dto.actionType) &&
        (dto.batchNo || dto.expiryDate || item.batchTracking)
      ) {
        movementUnitCost = inputUnitCost;
        movementTotalCost = quantity * inputUnitCost;
        batch = await tx.inventoryStockBatch.create({
          data: {
            businessId,
            itemId: item.id,
            supplierId: item.supplierId || null,
            locationId: item.locationId || null,
            batchNo: dto.batchNo || null,
            quantityIn: this.toDecimal(quantity),
            quantityRemaining: this.toDecimal(quantity),
            unitCost: this.toDecimal(movementUnitCost),
            totalCost: this.toDecimal(movementTotalCost),
            expiryDate: dto.expiryDate ? new Date(dto.expiryDate) : null,
            note: dto.note || null,
          },
        });
        movementBatchId = batch.id;
      }
      if (
        ['CONSUMPTION', 'WASTAGE', 'RETURN_TO_SUPPLIER'].includes(dto.actionType) &&
        item.batchTracking
      ) {
        const batchCost = await this.deductBatchStock(
          tx,
          businessId,
          item.id,
          movementQuantity,
        );
        movementBatchId = batchCost.batchId;
        movementUnitCost = batchCost.unitCost;
        movementTotalCost = batchCost.totalCost;
      }
      const movement = await tx.inventoryStockMovement.create({
        data: {
          businessId,
          itemId: item.id,
          batchId: movementBatchId,
          actionType: dto.actionType,
          quantity: this.toDecimal(movementQuantity),
          unitCost: this.toDecimal(movementUnitCost),
          totalCost: this.toDecimal(movementTotalCost),
          stockBefore: this.toDecimal(before),
          stockAfter: this.toDecimal(after),
          reasonId: dto.reasonId || null,
          note: dto.note || null,
          referenceType: dto.referenceType || null,
          referenceId: dto.referenceId || null,
          performedByUserId: userId,
        },
      });
      return { item: updatedItem, batch, movement };
    });
  }'''
inventory = inventory[:stock_start] + new_stock_action + inventory[stock_end:]
# ------------------------------------------------------------
# 3. Make inventory summary stockValue batch-accurate
# ------------------------------------------------------------
old_summary_value = """    const stockValue = items.reduce(
      (sum, item) => sum + this.toNumber(item.currentStock) * this.toNumber(item.costPrice),
      0,
    );"""
new_summary_value = """    const remainingBatches = await this.prisma.inventoryStockBatch.findMany({
      where: {
        businessId,
        quantityRemaining: {
          gt: 0,
        },
        item: {
          isTrashed: false,
          isActive: true,
        },
      },
      select: {
        itemId: true,
        quantityRemaining: true,
        unitCost: true,
      },
    });
    const batchTrackedItemIds = new Set(
      remainingBatches.map((batch) => batch.itemId),
    );
    const batchStockValue = remainingBatches.reduce(
      (sum, batch) =>
        sum +
        this.toNumber(batch.quantityRemaining) * this.toNumber(batch.unitCost),
      0,
    );
    const nonBatchStockValue = items
      .filter((item) => !batchTrackedItemIds.has(item.id))
      .reduce(
        (sum, item) =>
          sum + this.toNumber(item.currentStock) * this.toNumber(item.costPrice),
        0,
      );
    const stockValue = batchStockValue + nonBatchStockValue;"""
if old_summary_value not in inventory:
    raise SystemExit("Could not find old summary stockValue block.")
inventory = inventory.replace(old_summary_value, new_summary_value, 1)
inventory_path.write_text(inventory, encoding="utf-8")
# ------------------------------------------------------------
# 4. Add local type to orders service
# ------------------------------------------------------------
if "type BatchDeductionCost = {" not in orders:
    marker = "@Injectable()\nexport class OrdersService"
    if marker not in orders:
        raise SystemExit("OrdersService marker not found.")
    orders = orders.replace(
        marker,
        """type BatchDeductionCost = {
  batchId: string | null;
  quantity: number;
  unitCost: number;
  totalCost: number;
};
""" + marker,
        1,
    )
# ------------------------------------------------------------
# 5. Replace POS deductTrackedBatches with batch-cost aware version
# ------------------------------------------------------------
deduct_start = orders.find("  private async deductTrackedBatches(")
deduct_end = orders.find("  private async consumeInventoryReservations", deduct_start)
if deduct_start == -1 or deduct_end == -1:
    raise SystemExit("Could not find orders deductTrackedBatches boundary.")
new_deduct = r'''  private async deductTrackedBatches(
    tx: Prisma.TransactionClient,
    businessId: string,
    inventoryItemId: string,
    quantity: number,
  ): Promise<BatchDeductionCost> {
    let remainingToDeduct = quantity;
    let firstBatchId: string | null = null;
    let actualTotalCost = 0;
    const batches = await tx.inventoryStockBatch.findMany({
      where: {
        businessId,
        itemId: inventoryItemId,
        quantityRemaining: { gt: 0 },
      },
      orderBy: [{ createdAt: 'asc' }],
    });
    batches.sort((first, second) => {
      const firstExpiry = first.expiryDate
        ? new Date(first.expiryDate).getTime()
        : Number.MAX_SAFE_INTEGER;
      const secondExpiry = second.expiryDate
        ? new Date(second.expiryDate).getTime()
        : Number.MAX_SAFE_INTEGER;
      if (firstExpiry !== secondExpiry) {
        return firstExpiry - secondExpiry;
      }
      return (
        new Date(first.createdAt).getTime() -
        new Date(second.createdAt).getTime()
      );
    });
    for (const batch of batches) {
      if (remainingToDeduct <= 0) break;
      const batchRemaining = this.toNumber(batch.quantityRemaining);
      const deductNow = Math.min(batchRemaining, remainingToDeduct);
      const nextRemaining = batchRemaining - deductNow;
      const batchUnitCost = this.toNumber(batch.unitCost);
      await tx.inventoryStockBatch.update({
        where: { id: batch.id },
        data: {
          quantityRemaining: this.toDecimal(nextRemaining),
        },
      });
      firstBatchId = firstBatchId || batch.id;
      actualTotalCost += deductNow * batchUnitCost;
      remainingToDeduct -= deductNow;
    }
    if (remainingToDeduct > 0.000001) {
      throw new BadRequestException(
        'Not enough batch stock available for POS recipe deduction',
      );
    }
    return {
      batchId: firstBatchId,
      quantity,
      unitCost: quantity > 0 ? actualTotalCost / quantity : 0,
      totalCost: actualTotalCost,
    };
  }
'''
orders = orders[:deduct_start] + new_deduct + orders[deduct_end:]
# ------------------------------------------------------------
# 6. Patch POS consumption movement cost to use real batch cost
# ------------------------------------------------------------
old_batch_block = """      const batchId = item.batchTracking
        ? await this.deductTrackedBatches(
            tx,
            businessId,
            item.id,
            requiredQuantity,
          )
        : null;"""
new_batch_block = """      const batchCost = item.batchTracking
        ? await this.deductTrackedBatches(
            tx,
            businessId,
            item.id,
            requiredQuantity,
          )
        : {
            batchId: null,
            quantity: requiredQuantity,
            unitCost: this.toNumber(item.costPrice),
            totalCost: requiredQuantity * this.toNumber(item.costPrice),
          };"""
if old_batch_block not in orders:
    raise SystemExit("Could not find POS batchId block.")
orders = orders.replace(old_batch_block, new_batch_block, 1)
orders = orders.replace("          batchId,\n", "          batchId: batchCost.batchId,\n", 1)
orders = orders.replace("          unitCost: this.toDecimal(item.costPrice),\n", "          unitCost: this.toDecimal(batchCost.unitCost),\n", 1)
orders = orders.replace(
"""          totalCost: this.toDecimal(
            requiredQuantity * this.toNumber(item.costPrice),
          ),""",
"          totalCost: this.toDecimal(batchCost.totalCost),",
1,
)
orders_path.write_text(orders, encoding="utf-8")
print("Batch cost/FEFO patch applied to inventory.service.ts and orders.service.ts.")
