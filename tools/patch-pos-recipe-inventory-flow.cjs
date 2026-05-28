const fs = require("fs");
const path = require("path");
const file = path.join(
  process.cwd(),
  "app",
  "backend",
  "src",
  "modules",
  "orders",
  "services",
  "orders.service.ts"
);
if (!fs.existsSync(file)) {
  throw new Error("Cannot find orders.service.ts at: " + file);
}
let text = fs.readFileSync(file, "utf8");
const backup = `${file}.bak-${new Date().toISOString().replace(/[:.]/g, "-")}`;
fs.copyFileSync(file, backup);
if (!text.includes("InventoryReservationStatus")) {
  const before = text;
  text = text.replace(
    /import\s*\{[\s\S]*?\}\s*from\s*'@prisma\/client';/,
    (match) => match.replace("{", "{\n  InventoryReservationStatus,")
  );
  if (text === before) {
    throw new Error("Could not add InventoryReservationStatus import.");
  }
}
if (!text.includes("private async reserveInventoryForOrderItems")) {
  const helperBlock = `
  private toNumber(value: unknown) {
    const parsed = Number(value ?? 0);
    return Number.isFinite(parsed) ? parsed : 0;
  }
  private toDecimal(value: unknown, fallback = 0) {
    const parsed = Number(value ?? fallback);
    return new Prisma.Decimal(Number.isFinite(parsed) ? parsed : fallback);
  }
  private recipeRequiredQuantity(
    recipe: { quantity: unknown; wastePercent: unknown },
    orderQuantity: number,
  ) {
    const recipeQuantity = this.toNumber(recipe.quantity);
    const wastePercent = this.toNumber(recipe.wastePercent);
    return recipeQuantity * orderQuantity * (1 + wastePercent / 100);
  }
  private async reserveInventoryForOrderItems(
    tx: Prisma.TransactionClient,
    businessId: string,
    orderId: string,
    orderItems: Array<{ id: string; menuItemId: string; quantity: number }>,
  ) {
    if (orderItems.length === 0) return;
    const orderItemIds = orderItems.map((item) => item.id);
    const existingReservation = await tx.inventoryStockReservation.findFirst({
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
    });
    if (existingReservation) {
      throw new BadRequestException(
        'Inventory reservation already exists for one or more order items',
      );
    }
    const menuItemIds = [...new Set(orderItems.map((item) => item.menuItemId))];
    const recipes = await tx.inventoryRecipeIngredient.findMany({
      where: {
        businessId,
        isActive: true,
        menuItemId: { in: menuItemIds },
      },
      include: {
        inventoryItem: true,
      },
    });
    if (recipes.length === 0) return;
    const recipesByMenuItem = new Map<string, typeof recipes>();
    for (const recipe of recipes) {
      const rows = recipesByMenuItem.get(recipe.menuItemId) ?? [];
      rows.push(recipe);
      recipesByMenuItem.set(recipe.menuItemId, rows);
    }
    const reservationRows: Array<{
      businessId: string;
      orderId: string;
      orderItemId: string;
      menuItemId: string;
      inventoryItemId: string;
      quantity: Prisma.Decimal;
      unit: string;
      status: InventoryReservationStatus;
      note: string;
    }> = [];
    const requiredByInventoryItem = new Map<string, number>();
    const inventoryItemNames = new Map<string, string>();
    for (const orderItem of orderItems) {
      const itemRecipes = recipesByMenuItem.get(orderItem.menuItemId) ?? [];
      for (const recipe of itemRecipes) {
        if (!recipe.inventoryItem.isActive || recipe.inventoryItem.isTrashed) {
          throw new BadRequestException(
            \`Recipe ingredient "\${recipe.inventoryItem.name}" is inactive or trashed\`,
          );
        }
        const requiredQuantity = this.recipeRequiredQuantity(
          recipe,
          orderItem.quantity,
        );
        if (requiredQuantity <= 0) continue;
        reservationRows.push({
          businessId,
          orderId,
          orderItemId: orderItem.id,
          menuItemId: orderItem.menuItemId,
          inventoryItemId: recipe.inventoryItemId,
          quantity: this.toDecimal(requiredQuantity),
          unit: recipe.unit,
          status: InventoryReservationStatus.DRAFT,
          note: 'Reserved for POS order production',
        });
        requiredByInventoryItem.set(
          recipe.inventoryItemId,
          (requiredByInventoryItem.get(recipe.inventoryItemId) ?? 0) +
            requiredQuantity,
        );
        inventoryItemNames.set(recipe.inventoryItemId, recipe.inventoryItem.name);
      }
    }
    if (reservationRows.length === 0) return;
    const inventoryItemIds = [...requiredByInventoryItem.keys()];
    const inventoryItems = await tx.inventoryItem.findMany({
      where: {
        businessId,
        id: { in: inventoryItemIds },
        isTrashed: false,
      },
    });
    const inventoryById = new Map(inventoryItems.map((item) => [item.id, item]));
    const activeReservations = await tx.inventoryStockReservation.groupBy({
      by: ['inventoryItemId'],
      where: {
        businessId,
        inventoryItemId: { in: inventoryItemIds },
        status: InventoryReservationStatus.DRAFT,
      },
      _sum: {
        quantity: true,
      },
    });
    const activeReservedByItem = new Map(
      activeReservations.map((row) => [
        row.inventoryItemId,
        this.toNumber(row._sum.quantity),
      ]),
    );
    for (const [inventoryItemId, requiredQuantity] of requiredByInventoryItem) {
      const inventoryItem = inventoryById.get(inventoryItemId);
      if (!inventoryItem || !inventoryItem.isActive) {
        throw new BadRequestException(
          \`Inventory item "\${inventoryItemNames.get(inventoryItemId) || inventoryItemId}" is unavailable\`,
        );
      }
      const availableStock =
        this.toNumber(inventoryItem.currentStock) -
        (activeReservedByItem.get(inventoryItemId) ?? 0);
      if (requiredQuantity > availableStock + 0.000001) {
        throw new BadRequestException(
          \`Not enough stock for \${inventoryItem.name}. Required \${requiredQuantity}, available \${availableStock}\`,
        );
      }
    }
    await tx.inventoryStockReservation.createMany({
      data: reservationRows,
    });
  }
  private async deductTrackedBatches(
    tx: Prisma.TransactionClient,
    businessId: string,
    inventoryItemId: string,
    quantity: number,
  ) {
    let remainingToDeduct = quantity;
    let firstBatchId: string | null = null;
    const batches = await tx.inventoryStockBatch.findMany({
      where: {
        businessId,
        itemId: inventoryItemId,
        quantityRemaining: { gt: 0 },
      },
      orderBy: [{ createdAt: 'asc' }, { expiryDate: 'asc' }],
    });
    for (const batch of batches) {
      if (remainingToDeduct <= 0) break;
      const batchRemaining = this.toNumber(batch.quantityRemaining);
      const deductNow = Math.min(batchRemaining, remainingToDeduct);
      const nextRemaining = batchRemaining - deductNow;
      await tx.inventoryStockBatch.update({
        where: { id: batch.id },
        data: {
          quantityRemaining: this.toDecimal(nextRemaining),
        },
      });
      firstBatchId = firstBatchId || batch.id;
      remainingToDeduct -= deductNow;
    }
    if (remainingToDeduct > 0.000001) {
      throw new BadRequestException(
        'Not enough batch stock available for POS recipe deduction',
      );
    }
    return firstBatchId;
  }
  private async consumeInventoryReservations(
    tx: Prisma.TransactionClient,
    businessId: string,
    orderId: string,
  ) {
    const reservations = await tx.inventoryStockReservation.findMany({
      where: {
        businessId,
        orderId,
        status: InventoryReservationStatus.DRAFT,
      },
      orderBy: { createdAt: 'asc' },
    });
    if (reservations.length === 0) return;
    const reservationsByInventoryItem = new Map<string, typeof reservations>();
    for (const reservation of reservations) {
      const rows =
        reservationsByInventoryItem.get(reservation.inventoryItemId) ?? [];
      rows.push(reservation);
      reservationsByInventoryItem.set(reservation.inventoryItemId, rows);
    }
    for (const [inventoryItemId, rows] of reservationsByInventoryItem) {
      const item = await tx.inventoryItem.findFirst({
        where: {
          id: inventoryItemId,
          businessId,
          isTrashed: false,
        },
      });
      if (!item) {
        throw new BadRequestException('Reserved inventory item was not found');
      }
      const requiredQuantity = rows.reduce(
        (sum, reservation) => sum + this.toNumber(reservation.quantity),
        0,
      );
      const stockBefore = this.toNumber(item.currentStock);
      const stockAfter = stockBefore - requiredQuantity;
      if (stockAfter < -0.000001) {
        throw new BadRequestException(
          \`Not enough stock to complete order for \${item.name}. Required \${requiredQuantity}, available \${stockBefore}\`,
        );
      }
      const batchId = item.batchTracking
        ? await this.deductTrackedBatches(
            tx,
            businessId,
            item.id,
            requiredQuantity,
          )
        : null;
      const updatedItem = await tx.inventoryItem.update({
        where: { id: item.id },
        data: {
          currentStock: this.toDecimal(stockAfter),
        },
      });
      const movement = await tx.inventoryStockMovement.create({
        data: {
          businessId,
          itemId: updatedItem.id,
          batchId,
          actionType: 'CONSUMPTION',
          quantity: this.toDecimal(requiredQuantity),
          unitCost: this.toDecimal(item.costPrice),
          totalCost: this.toDecimal(
            requiredQuantity * this.toNumber(item.costPrice),
          ),
          stockBefore: this.toDecimal(stockBefore),
          stockAfter: this.toDecimal(stockAfter),
          referenceType: 'POS_ORDER_RECIPE_CONSUMPTION',
          referenceId: orderId,
          note: 'POS recipe stock deduction after order completion',
        },
      });
      await tx.inventoryStockReservation.updateMany({
        where: {
          id: { in: rows.map((reservation) => reservation.id) },
        },
        data: {
          status: InventoryReservationStatus.CONSUMED,
          consumedMovementId: movement.id,
          consumedAt: new Date(),
        },
      });
    }
  }
  private async releaseInventoryReservations(
    tx: Prisma.TransactionClient,
    businessId: string,
    orderId: string,
  ) {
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
  }
`;
  const before = text;
  text = text.replace(
    /\n\s*async sendOrderToProduction\(/,
    helperBlock + "\n  async sendOrderToProduction("
  );
  if (text === before) {
    throw new Error("Could not insert inventory reservation helper methods.");
  }
}
if (!text.includes("await this.reserveInventoryForOrderItems(tx, businessId, orderId, order.items);")) {
  const before = text;
  text = text.replace(
    /(return this\.prisma\.\$transaction\(async \(tx: Prisma\.TransactionClient\) => \{\s*)const groupedItems = new Map/,
    "$1await this.reserveInventoryForOrderItems(tx, businessId, orderId, order.items);\n\n      const groupedItems = new Map"
  );
  if (text === before) {
    throw new Error("Could not inject inventory reservation into sendOrderToProduction().");
  }
}
if (!text.includes("await this.consumeInventoryReservations(tx, businessId, orderId);")) {
  const before = text;
  text = text.replace(
    /(return this\.prisma\.\$transaction\(async \(tx: Prisma\.TransactionClient\) => \{\s*)const completedOrder = await tx\.order\.update\(\{/,
    "$1await this.consumeInventoryReservations(tx, businessId, orderId);\n\n    const completedOrder = await tx.order.update({"
  );
  if (text === before) {
    throw new Error("Could not inject inventory consumption into completeOrder().");
  }
}
if (!text.includes("await this.releaseInventoryReservations(tx, businessId, orderId);")) {
  const before = text;
  text = text.replace(
    /(return this\.prisma\.\$transaction\(async \(tx: Prisma\.TransactionClient\) => \{\s*)const cancelledOrder = await tx\.order\.update\(\{/,
    "$1await this.releaseInventoryReservations(tx, businessId, orderId);\n\n    const cancelledOrder = await tx.order.update({"
  );
  if (text === before) {
    throw new Error("Could not inject inventory reservation release into cancelOrder().");
  }
}
fs.writeFileSync(file, text, "utf8");
console.log("POS recipe reservation and final deduction flow patched safely.");
console.log("Backup created:");
console.log(backup);
