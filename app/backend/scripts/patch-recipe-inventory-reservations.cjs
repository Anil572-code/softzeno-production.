const fs = require("fs");
const path = require("path");
const root = process.cwd();
function findFile(requiredEnd) {
  const results = [];
  function walk(dir) {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      if (
        entry.name === "node_modules" ||
        entry.name === ".git" ||
        entry.name === "dist" ||
        entry.name === ".next"
      ) {
        continue;
      }
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        walk(full);
      } else if (full.replaceAll("\\", "/").endsWith(requiredEnd)) {
        results.push(full);
      }
    }
  }
  walk(root);
  if (results.length === 0) {
    throw new Error(`Cannot find file ending with ${requiredEnd}`);
  }
  return results[0];
}
function backup(filePath) {
  const backupDir = path.join(root, "backup-recipe-inventory");
  fs.mkdirSync(backupDir, { recursive: true });
  const backupPath = path.join(
    backupDir,
    `${path.basename(filePath)}.${new Date().toISOString().replace(/[:.]/g, "-")}.bak`
  );
  fs.copyFileSync(filePath, backupPath);
  return backupPath;
}
function write(filePath, text) {
  fs.writeFileSync(filePath, text, "utf8");
}
function mustReplace(label, text, search, replacement) {
  const before = text;
  const next = text.replace(search, replacement);
  if (before === next) {
    throw new Error(`Patch failed: ${label}`);
  }
  console.log(`OK: ${label}`);
  return next;
}
const schemaPath = findFile("prisma/schema.prisma");
const ordersServicePath = findFile("src/modules/orders/services/orders.service.ts");
const ordersControllerPath = findFile("src/modules/orders/controllers/orders.controller.ts");
console.log("Schema:", schemaPath);
console.log("Orders service:", ordersServicePath);
console.log("Orders controller:", ordersControllerPath);
console.log("Backup schema:", backup(schemaPath));
console.log("Backup orders service:", backup(ordersServicePath));
console.log("Backup orders controller:", backup(ordersControllerPath));
/**
 * 1) Prisma schema: add reservation enum + model.
 */
let schema = fs.readFileSync(schemaPath, "utf8");
if (!schema.includes("enum InventoryReservationStatus")) {
  schema = mustReplace(
    "add InventoryReservationStatus enum",
    schema,
    /enum OrderItemStatus \{[\s\S]*?\}/,
    (match) => `${match}
enum InventoryReservationStatus {
  DRAFT
  RELEASED
  CONSUMED
  CANCELLED
}`
  );
}
if (!schema.includes("model InventoryStockReservation")) {
  schema = mustReplace(
    "add InventoryStockReservation model",
    schema,
    /model InventoryRecipeIngredient \{/,
    `model InventoryStockReservation {
  id                 String                     @id @default(cuid())
  businessId         String
  orderId            String
  orderItemId        String
  menuItemId         String
  inventoryItemId    String
  quantity           Decimal                    @default(0)
  unit               String
  status             InventoryReservationStatus @default(DRAFT)
  note               String?
  consumedMovementId String?
  createdAt          DateTime                   @default(now())
  updatedAt          DateTime                   @updatedAt
  consumedAt         DateTime?
  releasedAt         DateTime?
  @@index([businessId])
  @@index([orderId])
  @@index([orderItemId])
  @@index([menuItemId])
  @@index([inventoryItemId])
  @@index([status])
  @@index([createdAt])
}
model InventoryRecipeIngredient {`
  );
}
write(schemaPath, schema);
/**
 * 2) Orders service: import enum, add reservation helpers, connect add/cancel/complete/cancel order.
 */
let service = fs.readFileSync(ordersServicePath, "utf8");
if (!service.includes("InventoryReservationStatus")) {
  service = mustReplace(
    "import InventoryReservationStatus",
    service,
    `OrderItemStatus,
  OrderStatus,`,
    `InventoryReservationStatus,
  OrderItemStatus,
  OrderStatus,`
  );
}
if (!service.includes("private async reserveRecipeStockForOrderItem")) {
  service = mustReplace(
    "add reservation helper methods",
    service,
    `export class OrdersService {
  constructor(private readonly prisma: PrismaService) {}`,
    `export class OrdersService {
  constructor(private readonly prisma: PrismaService) {}
  private toNumber(value: unknown) {
    const parsed = Number(value ?? 0);
    return Number.isFinite(parsed) ? parsed : 0;
  }
  private toDecimal(value: unknown) {
    return new Prisma.Decimal(this.toNumber(value));
  }
  private getRecipeConsumptionQuantity(recipe: { quantity: unknown; wastePercent: unknown }, orderQuantity: number) {
    const baseQty = this.toNumber(recipe.quantity) * orderQuantity;
    const wastePercent = this.toNumber(recipe.wastePercent);
    return baseQty + baseQty * (wastePercent / 100);
  }
  private async getDraftReservedQuantity(
    tx: Prisma.TransactionClient,
    businessId: string,
    inventoryItemId: string,
  ) {
    const reserved = await tx.inventoryStockReservation.aggregate({
      where: {
        businessId,
        inventoryItemId,
        status: InventoryReservationStatus.DRAFT,
      },
      _sum: {
        quantity: true,
      },
    });
    return this.toNumber(reserved._sum.quantity);
  }
  private async reserveRecipeStockForOrderItem(
    tx: Prisma.TransactionClient,
    businessId: string,
    orderId: string,
    orderItemId: string,
    menuItemId: string,
    quantity: number,
  ) {
    const recipes = await tx.inventoryRecipeIngredient.findMany({
      where: {
        businessId,
        menuItemId,
        isActive: true,
      },
      include: {
        inventoryItem: true,
      },
    });
    if (recipes.length === 0) {
      return [];
    }
    const reservations = [];
    for (const recipe of recipes) {
      const inventoryItem = recipe.inventoryItem;
      if (!inventoryItem || inventoryItem.isTrashed || !inventoryItem.isActive) {
        throw new BadRequestException(
          \`Recipe item "\${inventoryItem?.name || "Unknown"}" is inactive or trashed\`,
        );
      }
      const requiredQty = this.getRecipeConsumptionQuantity(recipe, quantity);
      if (requiredQty <= 0) {
        continue;
      }
      const alreadyReserved = await this.getDraftReservedQuantity(
        tx,
        businessId,
        inventoryItem.id,
      );
      const availableQty = this.toNumber(inventoryItem.currentStock) - alreadyReserved;
      if (requiredQty > availableQty) {
        throw new BadRequestException(
          \`Not enough stock for \${inventoryItem.name}. Required: \${requiredQty}, Available: \${availableQty}\`,
        );
      }
      const reservation = await tx.inventoryStockReservation.create({
        data: {
          businessId,
          orderId,
          orderItemId,
          menuItemId,
          inventoryItemId: inventoryItem.id,
          quantity: this.toDecimal(requiredQty),
          unit: recipe.unit || inventoryItem.unit,
          status: InventoryReservationStatus.DRAFT,
          note: "Draft stock reserved from POS item",
        },
      });
      reservations.push(reservation);
    }
    return reservations;
  }
  private async releaseReservationsForOrderItem(
    tx: Prisma.TransactionClient,
    businessId: string,
    orderItemId: string,
  ) {
    return tx.inventoryStockReservation.updateMany({
      where: {
        businessId,
        orderItemId,
        status: InventoryReservationStatus.DRAFT,
      },
      data: {
        status: InventoryReservationStatus.RELEASED,
        releasedAt: new Date(),
        note: "Draft stock released because POS item was cancelled",
      },
    });
  }
  private async releaseReservationsForOrder(
    tx: Prisma.TransactionClient,
    businessId: string,
    orderId: string,
  ) {
    return tx.inventoryStockReservation.updateMany({
      where: {
        businessId,
        orderId,
        status: InventoryReservationStatus.DRAFT,
      },
      data: {
        status: InventoryReservationStatus.RELEASED,
        releasedAt: new Date(),
        note: "Draft stock released because POS order was cancelled",
      },
    });
  }
  private async consumeReservedStockForOrder(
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
      orderBy: {
        createdAt: "asc",
      },
    });
    for (const reservation of reservations) {
      const item = await tx.inventoryItem.findFirst({
        where: {
          id: reservation.inventoryItemId,
          businessId,
          isTrashed: false,
        },
      });
      if (!item) {
        throw new NotFoundException("Reserved inventory item not found");
      }
      const before = this.toNumber(item.currentStock);
      const quantity = this.toNumber(reservation.quantity);
      const after = before - quantity;
      if (after < 0) {
        throw new BadRequestException(
          \`Stock cannot go below 0 for \${item.name}. Required: \${quantity}, Current: \${before}\`,
        );
      }
      let batchId: string | null = null;
      if (item.batchTracking) {
        let remainingToDeduct = quantity;
        const batches = await tx.inventoryStockBatch.findMany({
          where: {
            businessId,
            itemId: item.id,
            quantityRemaining: {
              gt: 0,
            },
          },
          orderBy: [{ expiryDate: "asc" }, { createdAt: "asc" }],
        });
        for (const batch of batches) {
          if (remainingToDeduct <= 0) break;
          const batchRemaining = this.toNumber(batch.quantityRemaining);
          const deductNow = Math.min(batchRemaining, remainingToDeduct);
          await tx.inventoryStockBatch.update({
            where: {
              id: batch.id,
            },
            data: {
              quantityRemaining: this.toDecimal(batchRemaining - deductNow),
            },
          });
          if (!batchId) {
            batchId = batch.id;
          }
          remainingToDeduct -= deductNow;
        }
        if (remainingToDeduct > 0.000001) {
          throw new BadRequestException(
            \`Not enough batch stock available for \${item.name}\`,
          );
        }
      }
      const movement = await tx.inventoryStockMovement.create({
        data: {
          businessId,
          itemId: item.id,
          batchId,
          actionType: "CONSUMPTION",
          quantity: this.toDecimal(quantity),
          unitCost: item.costPrice,
          totalCost: this.toDecimal(quantity * this.toNumber(item.costPrice)),
          stockBefore: this.toDecimal(before),
          stockAfter: this.toDecimal(after),
          reasonId: null,
          note: "Auto Deducted From POS",
          referenceType: "ORDER_ITEM",
          referenceId: reservation.orderItemId,
          performedByUserId: null,
        },
      });
      await tx.inventoryItem.update({
        where: {
          id: item.id,
        },
        data: {
          currentStock: this.toDecimal(after),
        },
      });
      await tx.inventoryStockReservation.update({
        where: {
          id: reservation.id,
        },
        data: {
          status: InventoryReservationStatus.CONSUMED,
          consumedAt: new Date(),
          consumedMovementId: movement.id,
          note: "Reserved stock consumed after POS bill finalization",
        },
      });
    }
    return reservations.length;
  }`
  );
}
service = mustReplace(
  "wrap addItemToOrder with reservation transaction",
  service,
  /    return this\.prisma\.orderItem\.create\(\{[\s\S]*?      \},\s*    \}\);\s*  }\s*  async sendOrderToProduction/,
  `    return this.prisma.$transaction(async (tx: Prisma.TransactionClient) => {
      const orderItem = await tx.orderItem.create({
        data: {
          businessId,
          orderId,
          menuItemId: dto.menuItemId,
          quantity: dto.quantity,
          unitPrice,
          totalPrice,
          note: dto.note,
          status: OrderItemStatus.PENDING,
        },
        include: {
          menuItem: {
            include: {
              category: true,
              department: true,
            },
          },
        },
      });
      await this.reserveRecipeStockForOrderItem(
        tx,
        businessId,
        orderId,
        orderItem.id,
        dto.menuItemId,
        dto.quantity,
      );
      return orderItem;
    });
  }
  async cancelOrderItem(
    businessId: string,
    orderId: string,
    orderItemId: string,
  ) {
    const orderItem = await this.prisma.orderItem.findFirst({
      where: {
        id: orderItemId,
        orderId,
        businessId,
      },
      include: {
        order: true,
      },
    });
    if (!orderItem) {
      throw new NotFoundException("Order item not found");
    }
    if (orderItem.order.status === OrderStatus.COMPLETED) {
      throw new BadRequestException("Completed order item cannot be cancelled");
    }
    if (orderItem.status === OrderItemStatus.CANCELLED) {
      throw new BadRequestException("Order item is already cancelled");
    }
    return this.prisma.$transaction(async (tx: Prisma.TransactionClient) => {
      await this.releaseReservationsForOrderItem(tx, businessId, orderItemId);
      return tx.orderItem.update({
        where: {
          id: orderItemId,
        },
        data: {
          status: OrderItemStatus.CANCELLED,
        },
        include: {
          menuItem: {
            include: {
              category: true,
              department: true,
            },
          },
        },
      });
    });
  }
  async sendOrderToProduction`
);
if (!service.includes("await this.consumeReservedStockForOrder(tx, businessId, orderId);")) {
  service = mustReplace(
    "consume reserved stock before completing order",
    service,
    `return this.prisma.$transaction(async (tx: Prisma.TransactionClient) => {
    const completedOrder = await tx.order.update({`,
    `return this.prisma.$transaction(async (tx: Prisma.TransactionClient) => {
    await this.consumeReservedStockForOrder(tx, businessId, orderId);
    const completedOrder = await tx.order.update({`
  );
}
if (!service.includes("await this.releaseReservationsForOrder(tx, businessId, orderId);")) {
  service = mustReplace(
    "release reserved stock before cancelling order",
    service,
    `return this.prisma.$transaction(async (tx: Prisma.TransactionClient) => {
    const cancelledOrder = await tx.order.update({`,
    `return this.prisma.$transaction(async (tx: Prisma.TransactionClient) => {
    await this.releaseReservationsForOrder(tx, businessId, orderId);
    const cancelledOrder = await tx.order.update({`
  );
}
write(ordersServicePath, service);
/**
 * 3) Orders controller: add cancel item endpoint.
 */
let controller = fs.readFileSync(ordersControllerPath, "utf8");
if (!controller.includes("@Patch(':id/items/:itemId/cancel')")) {
  controller = mustReplace(
    "add cancel order item controller endpoint",
    controller,
    `  @Post(':id/send-to-production')`,
    `  @Patch(':id/items/:itemId/cancel')
  @Roles('OWNER', 'MANAGER', 'CASHIER', 'WAITER')
  cancelOrderItem(
    @Req() req: AuthRequest,
    @Param('id') id: string,
    @Param('itemId') itemId: string,
  ) {
    return this.ordersService.cancelOrderItem(
      req.user.businessId,
      id,
      itemId,
    );
  }
  @Post(':id/send-to-production')`
  );
}
write(ordersControllerPath, controller);
console.log("");
console.log("DONE: Recipe reservation backend foundation patched.");
console.log("");
console.log("Next commands:");
console.log("npx prisma format");
console.log("npx prisma migrate dev --name inventory_stock_reservations");
console.log("npx prisma generate");
console.log("npm run build");
