import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException
} from '@nestjs/common';
import {
  InventoryReservationStatus,
  OrderItemStatus,
  OrderStatus,
  Prisma,
  ProductionTicketStatus
} from '@prisma/client';
import { PrismaService } from '../../../database/prisma/prisma.service';
import { CreateOrderDto } from '../dto/create-order.dto';
import { AddOrderItemDto } from '../dto/add-order-item.dto';

type BatchDeductionCost = {
  batchId: string | null;
  quantity: number;
  unitCost: number;
  totalCost: number;
};
@Injectable()
export class OrdersService {
  constructor(private readonly prisma: PrismaService) {}
  private readonly allowedUserRoles = [
    'OWNER',
    'MANAGER',
    'CASHIER',
    'WAITER',
    'KITCHEN',
    'BAR',
    'ACCOUNTANT',
  ];
  private cleanRoleList(value: unknown, fallback: string[]) {
    if (!Array.isArray(value)) return fallback;
    const cleaned = value
      .map((role) => String(role || '').trim().toUpperCase())
      .filter((role) => this.allowedUserRoles.includes(role));
    return cleaned.length > 0 ? Array.from(new Set(cleaned)) : fallback;
  }
  private cleanUserIdList(value: unknown) {
    if (!Array.isArray(value)) return [];
    return Array.from(
      new Set(
        value
          .map((item) => String(item || '').trim())
          .filter((item) => item.length > 0),
      ),
    );
  }

  async getOrderControlSettings(businessId: string) {
    return this.prisma.posOrderControlSetting.upsert({
      where: { businessId },
      update: {},
      create: {
        businessId,
        voidTimeLimitMinutes: 60,
        voidAllowedRoles: ['OWNER', 'MANAGER'],
        voidAllowedUserIds: [],
        transferAllowedRoles: ['OWNER', 'MANAGER', 'CASHIER', 'WAITER'],
        mergeAllowedRoles: ['OWNER', 'MANAGER', 'CASHIER'],
      },
    });
  }

  async updateOrderControlSettings(
    businessId: string,
    dto: Record<string, unknown>,
  ) {
    const existing = await this.getOrderControlSettings(businessId);
    const rawLimit = Number(dto.voidTimeLimitMinutes);
    const voidTimeLimitMinutes =
      Number.isInteger(rawLimit) && rawLimit >= 1 && rawLimit <= 1440
        ? rawLimit
        : existing.voidTimeLimitMinutes;
    return this.prisma.posOrderControlSetting.update({
      where: { businessId },
      data: {
        voidTimeLimitMinutes,
        voidAllowedRoles: this.cleanRoleList(
          dto.voidAllowedRoles,
          existing.voidAllowedRoles,
        ),
        voidAllowedUserIds: this.cleanUserIdList(dto.voidAllowedUserIds),
        transferAllowedRoles: this.cleanRoleList(
          dto.transferAllowedRoles,
          existing.transferAllowedRoles,
        ),
        mergeAllowedRoles: this.cleanRoleList(
          dto.mergeAllowedRoles,
          existing.mergeAllowedRoles,
        ),
      },
    });
  }
private normalizeCustomTicketType(value: unknown) {
    const clean = String(value || 'KOT').trim().toUpperCase();
    if (clean === 'BOT') return 'BOT';
    if (clean === 'BILLING_ONLY' || clean === 'NO_PREP' || clean === 'NONE') {
      return 'BILLING_ONLY';
    }
    return 'KOT';
  }
  private normalizePositiveInteger(value: unknown, fallback = 1) {
    const parsed = Math.floor(Number(value));
    return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
  }
  private normalizePositiveMoney(value: unknown) {
    const parsed = Number(value);
    if (!Number.isFinite(parsed) || parsed <= 0) {
      throw new BadRequestException('Custom item price must be greater than 0');
    }
    return new Prisma.Decimal(parsed);
  }
  private getDefaultCustomDepartmentName(ticketType: string, incoming?: unknown) {
    const cleanIncoming = String(incoming || '').trim();
    if (cleanIncoming.length > 0) return cleanIncoming;
    if (ticketType === 'BOT') return 'Bar';
    if (ticketType === 'BILLING_ONLY') return 'Counter';
    return 'Kitchen';
  }
  private getCustomDisplayName(item: {
    customName?: string | null;
    menuItem?: { name?: string | null } | null;
  }) {
    return item.customName || item.menuItem?.name || 'Custom Item';
  }
  private getCustomCategoryName(item: {
    customCategoryName?: string | null;
    menuItem?: {
      category?: { name?: string | null } | null;
      department?: { name?: string | null } | null;
    } | null;
  }) {
    return (
      item.customCategoryName ||
      item.menuItem?.category?.name ||
      item.menuItem?.department?.name ||
      'Custom'
    );
  }
async createOrder(businessId: string, dto: CreateOrderDto) {
    return this.prisma.$transaction(async (tx: Prisma.TransactionClient) => {
      if (dto.tableId) {
        const table = await tx.restaurantTable.findFirst({
          where: {
            id: dto.tableId,
            businessId,
          },
        });
        if (!table) {
          throw new NotFoundException('Table not found');
        }
        if (table.status === 'Occupied' || table.status === 'OCCUPIED') {
          throw new BadRequestException('Table is already occupied');
        }
      }
      const lastOrder = await tx.order.findFirst({
        where: { businessId },
        orderBy: { orderNumber: 'desc' },
      });
      const nextOrderNumber = (lastOrder?.orderNumber ?? 0) + 1;
      return tx.order.create({
        data: {
          businessId,
          tableId: dto.tableId,
          orderNumber: nextOrderNumber,
          customerName: dto.customerName,
          customerPhone: dto.customerPhone,
          note: dto.note,
          status: OrderStatus.OPEN,
        },
        include: {
          table: true,
          items: {
            include: {
              menuItem: {
                include: {
                  category: true,
                  department: true,
                },
              },
            },
          },
          productionTickets: {
            include: {
              department: true,
              items: true,
            },
          },
        },
      });
    });
  }

  async getOpenOrders(businessId: string) {
    return this.prisma.order.findMany({
      where: {
        businessId,
        status: {
          in: [OrderStatus.OPEN, OrderStatus.SENT_TO_KITCHEN, OrderStatus.BILLED],
        },
      },
      orderBy: {
        createdAt: 'desc',
      },
      include: {
        table: true,
        items: {
          include: {
            menuItem: {
              include: {
                category: true,
                department: true,
              },
            },
          },
        },
        productionTickets: {
          include: {
            department: true,
            items: {
              include: {
                orderItem: {
                  include: {
                    menuItem: true,
                  },
                },
              },
            },
          },
        },
      },
    });
  }

  async getOrderById(businessId: string, orderId: string) {
    const order = await this.prisma.order.findFirst({
      where: {
        id: orderId,
        businessId,
      },
      include: {
        table: true,
        items: {
          include: {
            menuItem: {
              include: {
                category: true,
                department: true,
              },
            },
          },
        },
        productionTickets: {
          include: {
            department: true,
            items: {
              include: {
                orderItem: {
                  include: {
                    menuItem: true,
                  },
                },
              },
            },
          },
        },
      },
    });

    if (!order) {
      throw new NotFoundException('Order not found');
    }

    return order;
  }

  async addItemToOrder(
    businessId: string,
    orderId: string,
    dto: AddOrderItemDto,
  ) {
    const order = await this.prisma.order.findFirst({
      where: {
        id: orderId,
        businessId,
      },
    });

    if (!order) {
      throw new NotFoundException('Order not found');
    }

    if (
      order.status === OrderStatus.COMPLETED ||
      order.status === OrderStatus.CANCELLED
    ) {
      throw new BadRequestException('Cannot add item to closed order');
    }

    const menuItem = await this.prisma.menuItem.findFirst({
      where: {
        id: dto.menuItemId,
        businessId,
        isDeleted: false,
        isAvailable: true,
        showInPOS: true,
      },
    });

    if (!menuItem) {
      throw new NotFoundException('Menu item not found or unavailable');
    }

    const unitPrice = menuItem.price;
    const totalPrice = new Prisma.Decimal(menuItem.price).mul(dto.quantity);

    return this.prisma.orderItem.create({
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
  }

  async addCustomItemToOrder(
    businessId: string,
    orderId: string,
    userId: string,
    dto: Record<string, unknown>,
  ) {
    const order = await this.prisma.order.findFirst({
      where: {
        id: orderId,
        businessId,
      },
    });
    if (!order) {
      throw new NotFoundException('Order not found');
    }
    if (
      order.status === OrderStatus.COMPLETED ||
      order.status === OrderStatus.CANCELLED
    ) {
      throw new BadRequestException('Cannot add item to closed order');
    }
    const name = String(dto.name || dto.itemName || '').trim();
    if (name.length < 2) {
      throw new BadRequestException('Custom item name must be at least 2 characters');
    }
    const quantity = this.normalizePositiveInteger(dto.quantity, 1);
    const unitPrice = this.normalizePositiveMoney(dto.price);
    const totalPrice = unitPrice.mul(quantity);
    const ticketType = this.normalizeCustomTicketType(dto.ticketType);
    const categoryName = String(dto.categoryName || dto.category || 'Custom').trim() || 'Custom';
    const departmentName = this.getDefaultCustomDepartmentName(
      ticketType,
      dto.departmentName || dto.department,
    );
    const reason = String(dto.reason || 'Manual item').trim() || 'Manual item';
    const note = String(dto.note || '').trim();
    const auditNote = [
      'CUSTOM ITEM',
      `TICKET: ${ticketType}`,
      `DEPARTMENT: ${departmentName}`,
      `CATEGORY: ${categoryName}`,
      `REASON: ${reason}`,
      note ? `NOTE: ${note}` : '',
      `CREATED_BY: ${userId}`,
    ]
      .filter(Boolean)
      .join(' | ');
    const created = await this.prisma.orderItem.create({
      data: {
        businessId,
        orderId,
        menuItemId: null,
        customName: name,
        customCategoryName: categoryName,
        customDepartmentName: departmentName,
        customTicketType:
          ticketType === 'BILLING_ONLY' ? null : (ticketType as 'KOT' | 'BOT'),
        customReason: reason,
        customCreatedByUserId: userId,
        quantity,
        unitPrice,
        totalPrice,
        note: auditNote,
        status: OrderItemStatus.PENDING,
      },
    });
    return this.getOrderById(businessId, orderId);
  }
  async updatePendingOrderItemQuantity(
    businessId: string,
    orderId: string,
    orderItemId: string,
    quantity: unknown,
  ) {
    const nextQuantity = Number(quantity);
    if (!Number.isInteger(nextQuantity) || nextQuantity < 1) {
      throw new BadRequestException('Quantity must be a whole number greater than 0');
    }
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
      throw new NotFoundException('Order item not found');
    }
    if (
      orderItem.order.status === OrderStatus.COMPLETED ||
      orderItem.order.status === OrderStatus.CANCELLED
    ) {
      throw new BadRequestException('Cannot update item in closed order');
    }
    if (orderItem.status !== OrderItemStatus.PENDING) {
      throw new BadRequestException('Only unplaced pending items can be updated');
    }
    await this.prisma.orderItem.update({
      where: {
        id: orderItem.id,
      },
      data: {
        quantity: nextQuantity,
        totalPrice: new Prisma.Decimal(orderItem.unitPrice).mul(nextQuantity),
      },
    });
    return this.getOrderById(businessId, orderId);
  }

  async removePendingOrderItem(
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
      throw new NotFoundException('Order item not found');
    }
    if (
      orderItem.order.status === OrderStatus.COMPLETED ||
      orderItem.order.status === OrderStatus.CANCELLED
    ) {
      throw new BadRequestException('Cannot remove item from closed order');
    }
    if (orderItem.status !== OrderItemStatus.PENDING) {
      throw new BadRequestException('Placed/KOT items cannot be removed. Use void flow instead.');
    }
    await this.prisma.orderItem.delete({
      where: {
        id: orderItem.id,
      },
    });
    return this.getOrderById(businessId, orderId);
  }

  private async assertVoidPermission(
    businessId: string,
    userId: string,
    userRole: string,
  ) {
    const settings = await this.getOrderControlSettings(businessId);
    const allowedByRole = settings.voidAllowedRoles.includes(userRole);
    const allowedByUser = settings.voidAllowedUserIds.includes(userId);
    if (!allowedByRole && !allowedByUser) {
      throw new ForbiddenException('You are not allowed to void placed items');
    }
    return settings;
  }
  private getPlacedItemSentAt(item: {
    updatedAt: Date;
    createdAt: Date;
    productionTicketItems?: Array<{
      productionTicket?: { createdAt?: Date | null } | null;
    }>;
  }) {
    const ticketCreatedAt = item.productionTicketItems?.[0]?.productionTicket?.createdAt;
    return ticketCreatedAt || item.updatedAt || item.createdAt;
  }
  private normalizeVoidItems(dto: Record<string, unknown>) {
    const rawItems = Array.isArray(dto.items) ? dto.items : [];
    const normalized = rawItems
      .map((raw) => {
        const record = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
        const orderItemId = String(record.orderItemId || record.itemId || '').trim();
        const quantity = Math.floor(Number(record.quantity || 0));
        return {
          orderItemId,
          quantity,
        };
      })
      .filter((item) => item.orderItemId && Number.isFinite(item.quantity) && item.quantity > 0);
    if (normalized.length === 0) {
      throw new BadRequestException('Select at least one item to void');
    }
    return normalized;
  }
  async voidPlacedOrderItemsBulk(
    businessId: string,
    orderId: string,
    userId: string,
    userRole: string,
    dto: Record<string, unknown>,
  ) {
    const cleanReason = String(dto.reason || '').trim();
    const cleanNote = String(dto.note || '').trim();
    if (cleanReason.length < 2) {
      throw new BadRequestException('Void reason is required');
    }
    const itemsToVoid = this.normalizeVoidItems(dto);
    const settings = await this.assertVoidPermission(businessId, userId, userRole);
    const now = new Date();
    const order = await this.prisma.order.findFirst({
      where: {
        id: orderId,
        businessId,
      },
    });
    if (!order) {
      throw new NotFoundException('Order not found');
    }
    if (order.status === OrderStatus.COMPLETED || order.status === OrderStatus.CANCELLED) {
      throw new BadRequestException('Cannot void item in closed order');
    }
    return this.prisma.$transaction(async (tx: Prisma.TransactionClient) => {
      for (const requested of itemsToVoid) {
        const orderItem = await tx.orderItem.findFirst({
          where: {
            id: requested.orderItemId,
            orderId,
            businessId,
          },
          include: {
            productionTicketItems: {
              include: {
                productionTicket: true,
              },
            },
          },
        });
        if (!orderItem) {
          throw new NotFoundException('Order item not found');
        }
        if (orderItem.status === OrderItemStatus.PENDING) {
          throw new BadRequestException('Pending items should be removed, not voided');
        }
        if (orderItem.status === OrderItemStatus.CANCELLED) {
          throw new BadRequestException('This item is already cancelled');
        }
        const sentAt = this.getPlacedItemSentAt(orderItem);
        const ageMinutes = Math.floor((now.getTime() - sentAt.getTime()) / 60000);
        const bypassVoidTimeLimit = userRole === 'OWNER';
        if (!bypassVoidTimeLimit && ageMinutes > settings.voidTimeLimitMinutes) {
          throw new ForbiddenException(
            `Void time limit exceeded for one or more items. Limit: ${settings.voidTimeLimitMinutes} minute(s)`,
          );
        }
        const voidQty = Math.min(requested.quantity, orderItem.quantity);
        if (voidQty <= 0) {
          throw new BadRequestException('Void quantity must be greater than 0');
        }
        const unitPrice = new Prisma.Decimal(orderItem.unitPrice);
        const voidTotal = unitPrice.mul(voidQty);
        const voidNote = [
          `VOID REASON: ${cleanReason}`,
          cleanNote ? `NOTE: ${cleanNote}` : '',
          `VOID_QTY: ${voidQty}`,
          `VOIDED_BY: ${userId}`,
          `VOIDED_AT: ${now.toISOString()}`,
          `SOURCE_ITEM: ${orderItem.id}`,
        ]
          .filter(Boolean)
          .join(' | ');
        if (voidQty >= orderItem.quantity) {
          await tx.orderItem.update({
            where: { id: orderItem.id },
            data: {
              status: OrderItemStatus.CANCELLED,
              note: voidNote,
            },
          });
        } else {
          const remainingQty = orderItem.quantity - voidQty;
          await tx.orderItem.update({
            where: { id: orderItem.id },
            data: {
              quantity: remainingQty,
              totalPrice: unitPrice.mul(remainingQty),
            },
          });
          await tx.orderItem.create({
            data: {
              businessId,
              orderId,
              menuItemId: orderItem.menuItemId,
              customName: orderItem.customName,
              customCategoryName: orderItem.customCategoryName,
              customDepartmentName: orderItem.customDepartmentName,
              customTicketType: orderItem.customTicketType,
              customReason: orderItem.customReason,
              customCreatedByUserId: orderItem.customCreatedByUserId,
              quantity: voidQty,
              unitPrice: orderItem.unitPrice,
              totalPrice: voidTotal,
              note: voidNote,
              status: OrderItemStatus.CANCELLED,
            },
          });
        }
      }
      return this.getOrderById(businessId, orderId);
    });
  }
  async voidPlacedOrderItem(
    businessId: string,
    orderId: string,
    orderItemId: string,
    reason: unknown,
    note?: unknown,
  ) {
    const cleanReason = String(reason || '').trim();
    const cleanNote = String(note || '').trim();
    if (cleanReason.length < 2) {
      throw new BadRequestException('Void reason is required');
    }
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
      throw new NotFoundException('Order item not found');
    }
    if (
      orderItem.order.status === OrderStatus.COMPLETED ||
      orderItem.order.status === OrderStatus.CANCELLED
    ) {
      throw new BadRequestException('Cannot void item in closed order');
    }
    if (orderItem.status === OrderItemStatus.PENDING) {
      throw new BadRequestException('Pending items should be removed, not voided');
    }
    if (orderItem.status === OrderItemStatus.CANCELLED) {
      throw new BadRequestException('This item is already cancelled');
    }
    await this.prisma.orderItem.update({
      where: {
        id: orderItem.id,
      },
      data: {
        status: OrderItemStatus.CANCELLED,
        note: cleanNote
          ? `VOID REASON: ${cleanReason} | NOTE: ${cleanNote}`
          : `VOID REASON: ${cleanReason}`,
      },
    });
    return this.getOrderById(businessId, orderId);
  }

  async updatePendingOrderItem(
    businessId: string,
    orderId: string,
    orderItemId: string,
    quantityValue: unknown,
  ) {
    const quantity = Math.floor(Number(quantityValue));
    if (!Number.isFinite(quantity)) {
      throw new BadRequestException('Quantity must be a valid number');
    }
    const orderItem = await this.prisma.orderItem.findFirst({
      where: {
        id: orderItemId,
        orderId,
        businessId,
      },
      include: {
        order: true,
        menuItem: {
          include: {
            category: true,
            department: true,
          },
        },
      },
    });
    if (!orderItem) {
      throw new NotFoundException('Order item not found');
    }
    if (
      orderItem.order.status === OrderStatus.COMPLETED ||
      orderItem.order.status === OrderStatus.CANCELLED
    ) {
      throw new BadRequestException('Cannot update item in closed order');
    }
    if (orderItem.status !== OrderItemStatus.PENDING) {
      throw new BadRequestException('Only pending/unplaced items can be edited');
    }
    if (quantity <= 0) {
      await this.prisma.orderItem.delete({
        where: { id: orderItem.id },
      });
      return this.getOrderById(businessId, orderId);
    }
    await this.prisma.orderItem.update({
      where: { id: orderItem.id },
      data: {
        quantity,
        totalPrice: new Prisma.Decimal(orderItem.unitPrice).mul(quantity),
      },
    });
    return this.getOrderById(businessId, orderId);
  }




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
            `Recipe ingredient "${recipe.inventoryItem.name}" is inactive or trashed`,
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
          `Inventory item "${inventoryItemNames.get(inventoryItemId) || inventoryItemId}" is unavailable`,
        );
      }
      const availableStock =
        this.toNumber(inventoryItem.currentStock) -
        (activeReservedByItem.get(inventoryItemId) ?? 0);
      if (requiredQuantity > availableStock + 0.000001) {
        throw new BadRequestException(
          `Not enough stock for ${inventoryItem.name}. Required ${requiredQuantity}, available ${availableStock}`,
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
          `Not enough stock to complete order for ${item.name}. Required ${requiredQuantity}, available ${stockBefore}`,
        );
      }
      const batchCost = item.batchTracking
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
          };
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
          batchId: batchCost.batchId,
          actionType: 'CONSUMPTION',
          quantity: this.toDecimal(requiredQuantity),
          unitCost: this.toDecimal(batchCost.unitCost),
          totalCost: this.toDecimal(batchCost.totalCost),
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

  async sendOrderToProduction(businessId: string, orderId: string) {
    const order = await this.prisma.order.findFirst({
      where: {
        id: orderId,
        businessId,
      },
      include: {
        items: {
          where: {
            status: OrderItemStatus.PENDING,
          },
          include: {
            menuItem: {
              include: {
                department: true,
              },
            },
          },
        },
      },
    });
    if (!order) {
      throw new NotFoundException('Order not found');
    }
    if (order.status === OrderStatus.COMPLETED) {
      throw new BadRequestException('Completed order cannot be sent again');
    }
    if (order.status === OrderStatus.CANCELLED) {
      throw new BadRequestException('Cancelled order cannot be sent');
    }
    if (order.items.length === 0) {
      throw new BadRequestException('No pending items to send');
    }
    return this.prisma.$transaction(async (tx: Prisma.TransactionClient) => {
      const inventoryItems = order.items
        .filter((item) => item.menuItemId)
        .map((item) => ({
          id: item.id,
          menuItemId: item.menuItemId as string,
          quantity: item.quantity,
        }));
      await this.reserveInventoryForOrderItems(
        tx,
        businessId,
        orderId,
        inventoryItems,
      );
      const prepItems = order.items.filter((item) => {
        if (item.menuItemId) return true;
        return Boolean(item.customTicketType);
      });
      const billingOnlyItems = order.items.filter((item) => {
        return !item.menuItemId && !item.customTicketType;
      });
      const groupedItems = new Map<
        string,
        {
          department: { id: string; ticketType: 'KOT' | 'BOT' };
          items: typeof order.items;
        }
      >();
      for (const item of prepItems) {
        if (item.menuItemId && item.menuItem?.department) {
          const department = item.menuItem.department;
          const existing = groupedItems.get(department.id) ?? {
            department: {
              id: department.id,
              ticketType: department.ticketType as 'KOT' | 'BOT',
            },
            items: [],
          };
          existing.items.push(item);
          groupedItems.set(department.id, existing);
          continue;
        }
        const ticketType = String(item.customTicketType || 'KOT').toUpperCase() as 'KOT' | 'BOT';
        const departmentName =
          item.customDepartmentName ||
          (ticketType === 'BOT' ? 'Bar' : 'Kitchen');
        let department = await tx.productionDepartment.findFirst({
          where: {
            businessId,
            ticketType,
            name: departmentName,
          },
        });
        if (!department) {
          department = await tx.productionDepartment.create({
            data: {
              businessId,
              name: departmentName,
              ticketType,
              isActive: true,
            },
          });
        }
        const existing = groupedItems.get(department.id) ?? {
          department: {
            id: department.id,
            ticketType: department.ticketType as 'KOT' | 'BOT',
          },
          items: [],
        };
        existing.items.push(item);
        groupedItems.set(department.id, existing);
      }
      const createdTickets = [];
      for (const [departmentId, group] of groupedItems.entries()) {
        const lastTicket = await tx.productionTicket.findFirst({
          where: { businessId },
          orderBy: { ticketNumber: 'desc' },
        });
        const nextTicketNumber = (lastTicket?.ticketNumber ?? 0) + 1;
        const ticket = await tx.productionTicket.create({
          data: {
            businessId,
            orderId,
            departmentId,
            ticketType: group.department.ticketType,
            ticketNumber: nextTicketNumber,
            status: ProductionTicketStatus.PENDING,
            items: {
              create: group.items.map((item: (typeof order.items)[number]) => ({
                orderItemId: item.id,
                quantity: item.quantity,
                note: item.note,
              })),
            },
          },
          include: {
            department: true,
            items: {
              include: {
                orderItem: {
                  include: {
                    menuItem: {
                      include: {
                        category: true,
                        department: true,
                      },
                    },
                  },
                },
              },
            },
          },
        });
        createdTickets.push(ticket);
      }
      await tx.orderItem.updateMany({
        where: {
          businessId,
          orderId,
          status: OrderItemStatus.PENDING,
        },
        data: {
          status: OrderItemStatus.SENT,
        },
      });
      await tx.order.update({
        where: {
          id: orderId,
        },
        data: {
          status: OrderStatus.SENT_TO_KITCHEN,
        },
      });
      if (order.tableId) {
        await tx.restaurantTable.update({
          where: {
            id: order.tableId,
          },
          data: {
            status: 'Occupied',
          },
        });
      }
      return {
        message: 'Order sent to production successfully',
        tickets: createdTickets,
        billingOnlyItemCount: billingOnlyItems.length,
      };
    });
  }
  private async findProductionTicketForAction(
    tx: Prisma.TransactionClient,
    businessId: string,
    ticketId: string,
  ) {
    const ticket = await tx.productionTicket.findFirst({
      where: {
        id: ticketId,
        businessId,
      },
      include: {
        order: true,
        department: true,
        items: {
          include: {
            orderItem: {
              include: {
                menuItem: true,
              },
            },
          },
        },
      },
    });
    if (!ticket) {
      throw new NotFoundException('Production ticket not found');
    }
    if (ticket.order.status === OrderStatus.COMPLETED) {
      throw new BadRequestException('Completed order ticket cannot be changed');
    }
    if (ticket.order.status === OrderStatus.CANCELLED) {
      throw new BadRequestException('Cancelled order ticket cannot be changed');
    }
    return ticket;
  }

  async startProductionTicket(
    businessId: string,
    userId: string,
    ticketId: string,
  ) {
    return this.prisma.$transaction(async (tx: Prisma.TransactionClient) => {
      const ticket = await this.findProductionTicketForAction(
        tx,
        businessId,
        ticketId,
      );
      if (ticket.status === ProductionTicketStatus.COMPLETED) {
        throw new BadRequestException('Completed ticket cannot be started');
      }
      if (ticket.status === ProductionTicketStatus.CANCELLED) {
        throw new BadRequestException('Cancelled ticket cannot be started');
      }
      if (ticket.status === ProductionTicketStatus.IN_PROGRESS) {
        throw new BadRequestException('Ticket is already in progress');
      }
      return tx.productionTicket.update({
        where: { id: ticket.id },
        data: {
          status: ProductionTicketStatus.IN_PROGRESS,
          startedAt: new Date(),
          startedByUserId: userId,
        },
        include: {
          order: true,
          department: true,
          items: {
            include: {
              orderItem: {
                include: {
                  menuItem: true,
                },
              },
            },
          },
        },
      });
    });
  }

  async completeProductionTicket(
    businessId: string,
    userId: string,
    ticketId: string,
  ) {
    return this.prisma.$transaction(async (tx: Prisma.TransactionClient) => {
      const ticket = await this.findProductionTicketForAction(
        tx,
        businessId,
        ticketId,
      );
      if (ticket.status === ProductionTicketStatus.COMPLETED) {
        throw new BadRequestException('Ticket is already completed');
      }
      if (ticket.status === ProductionTicketStatus.CANCELLED) {
        throw new BadRequestException('Cancelled ticket cannot be completed');
      }
      const now = new Date();
      return tx.productionTicket.update({
        where: { id: ticket.id },
        data: {
          status: ProductionTicketStatus.COMPLETED,
          startedAt: ticket.startedAt ?? now,
          startedByUserId: ticket.startedByUserId ?? userId,
          completedAt: now,
          completedByUserId: userId,
        },
        include: {
          order: true,
          department: true,
          items: {
            include: {
              orderItem: {
                include: {
                  menuItem: true,
                },
              },
            },
          },
        },
      });
    });
  }

  async cancelProductionTicket(
    businessId: string,
    userId: string,
    ticketId: string,
    reason?: string,
  ) {
    const cleanReason = String(reason ?? '').trim();
    if (!cleanReason) {
      throw new BadRequestException('Cancellation reason is required');
    }
    return this.prisma.$transaction(async (tx: Prisma.TransactionClient) => {
      const ticket = await this.findProductionTicketForAction(
        tx,
        businessId,
        ticketId,
      );
      if (ticket.status === ProductionTicketStatus.COMPLETED) {
        throw new BadRequestException('Completed ticket cannot be cancelled');
      }
      if (ticket.status === ProductionTicketStatus.CANCELLED) {
        throw new BadRequestException('Ticket is already cancelled');
      }
      return tx.productionTicket.update({
        where: { id: ticket.id },
        data: {
          status: ProductionTicketStatus.CANCELLED,
          cancelledAt: new Date(),
          cancelledByUserId: userId,
          cancelReason: cleanReason,
        },
        include: {
          order: true,
          department: true,
          items: {
            include: {
              orderItem: {
                include: {
                  menuItem: true,
                },
              },
            },
          },
        },
      });
    });
  }

  // Billing is allowed after KOT/BOT is placed.
  // Production ticket completion is operational tracking, not a fiscal billing blocker.
  async billOrderInTransaction(
    tx: Prisma.TransactionClient,
    businessId: string,
    orderId: string,
  ) {
    const order = await tx.order.findFirst({
      where: {
        id: orderId,
        businessId,
      },
      include: {
        productionTickets: true,
        items: true,
      },
    });
    if (!order) {
      throw new NotFoundException('Order not found');
    }
    if (order.status === OrderStatus.BILLED) {
      return tx.order.findFirstOrThrow({
        where: { id: orderId, businessId },
        include: {
          table: true,
          items: {
            include: {
              menuItem: {
                include: {
                  category: true,
                  department: true,
                },
              },
            },
          },
          productionTickets: {
            include: {
              department: true,
              items: {
                include: {
                  orderItem: {
                    include: {
                      menuItem: true,
                    },
                  },
                },
              },
            },
          },
        },
      });
    }
    if (
      order.status === OrderStatus.SETTLED ||
      order.status === OrderStatus.COMPLETED
    ) {
      throw new BadRequestException('Order is already settled/completed');
    }
    if (order.status === OrderStatus.CANCELLED) {
      throw new BadRequestException('Cancelled order cannot be billed');
    }
    if (order.items.length === 0) {
      throw new BadRequestException('Order has no items');
    }
    if (order.productionTickets.length === 0) {
      throw new BadRequestException('Send KOT/BOT before generating final tax invoice');
    }
    // Sale is fiscally locked at final tax invoice generation.
    await this.consumeInventoryReservations(tx, businessId, orderId);
    const billedOrder = await tx.order.update({
      where: {
        id: orderId,
      },
      data: {
        status: OrderStatus.BILLED,
      },
      include: {
        table: true,
        items: {
          include: {
            menuItem: {
              include: {
                category: true,
                department: true,
              },
            },
          },
        },
        productionTickets: {
          include: {
            department: true,
            items: {
              include: {
                orderItem: {
                  include: {
                    menuItem: true,
                  },
                },
              },
            },
          },
        },
      },
    });
    if (billedOrder.tableId) {
      await tx.restaurantTable.update({
        where: {
          id: billedOrder.tableId,
        },
        data: {
          status: 'Billed',
        },
      });
    }
    return billedOrder;
  }
  async settleBilledOrderInTransaction(
    tx: Prisma.TransactionClient,
    businessId: string,
    orderId: string,
  ) {
    const order = await tx.order.findFirst({
      where: {
        id: orderId,
        businessId,
      },
      include: {
        table: true,
      },
    });
    if (!order) {
      throw new NotFoundException('Order not found');
    }
    if (order.status === OrderStatus.SETTLED || order.status === OrderStatus.COMPLETED) {
      throw new BadRequestException('Order is already settled');
    }
    if (order.status === OrderStatus.CANCELLED) {
      throw new BadRequestException('Cancelled order cannot be settled');
    }
    if (order.status !== OrderStatus.BILLED) {
      throw new BadRequestException('Generate final tax invoice before settlement');
    }
    const settledOrder = await tx.order.update({
      where: {
        id: orderId,
      },
      data: {
        status: OrderStatus.SETTLED,
      },
      include: {
        table: true,
        items: {
          include: {
            menuItem: {
              include: {
                category: true,
                department: true,
              },
            },
          },
        },
        productionTickets: {
          include: {
            department: true,
            items: {
              include: {
                orderItem: {
                  include: {
                    menuItem: true,
                  },
                },
              },
            },
          },
        },
      },
    });
    if (settledOrder.tableId) {
      const activeOrdersOnTable = await tx.order.count({
        where: {
          businessId,
          tableId: settledOrder.tableId,
          status: {
            in: [OrderStatus.OPEN, OrderStatus.SENT_TO_KITCHEN, OrderStatus.BILLED],
          },
          id: {
            not: orderId,
          },
        },
      });
      if (activeOrdersOnTable === 0) {
        await tx.restaurantTable.update({
          where: {
            id: settledOrder.tableId,
          },
          data: {
            status: 'Free',
          },
        });
      }
    }
    return settledOrder;
  }
  async completeOrderInTransaction(
    tx: Prisma.TransactionClient,
    businessId: string,
    orderId: string,
  ) {
    const order = await tx.order.findFirst({
      where: {
        id: orderId,
        businessId,
      },
      include: {
        productionTickets: true,
        items: true,
      },
    });
    if (!order) {
      throw new NotFoundException('Order not found');
    }
    if (order.status === OrderStatus.COMPLETED) {
      throw new BadRequestException('Order is already completed');
    }
    if (order.status === OrderStatus.CANCELLED) {
      throw new BadRequestException('Cancelled order cannot be completed');
    }
    if (order.items.length === 0) {
      throw new BadRequestException('Order has no items');
    }
    if (order.productionTickets.length === 0) {
      throw new BadRequestException(
        'Order has not been sent to production yet',
      );
    }
    const hasUnfinishedTickets = order.productionTickets.some(
      (ticket) =>
        ticket.status !== ProductionTicketStatus.COMPLETED &&
        ticket.status !== ProductionTicketStatus.CANCELLED,
    );
await this.consumeInventoryReservations(tx, businessId, orderId);
    const completedOrder = await tx.order.update({
      where: {
        id: orderId,
      },
      data: {
        status: OrderStatus.COMPLETED,
      },
      include: {
        table: true,
        items: {
          include: {
            menuItem: {
              include: {
                category: true,
                department: true,
              },
            },
          },
        },
        productionTickets: {
          include: {
            department: true,
            items: {
              include: {
                orderItem: {
                  include: {
                    menuItem: true,
                  },
                },
              },
            },
          },
        },
      },
    });
    if (completedOrder.tableId) {
      const activeOrdersOnTable = await tx.order.count({
        where: {
          businessId,
          tableId: completedOrder.tableId,
          status: {
            in: [OrderStatus.OPEN, OrderStatus.SENT_TO_KITCHEN],
          },
        },
      });
      if (activeOrdersOnTable === 0) {
        await tx.restaurantTable.update({
          where: {
            id: completedOrder.tableId,
          },
          data: {
            status: 'Free',
          },
        });
      }
    }
    return completedOrder;
  }

  async completeOrder(businessId: string, orderId: string) {
    return this.prisma.$transaction((tx: Prisma.TransactionClient) =>
      this.completeOrderInTransaction(tx, businessId, orderId),
    );
  }

  async cancelOrder(businessId: string, orderId: string) {
  const order = await this.prisma.order.findFirst({
    where: {
      id: orderId,
      businessId,
    },
    include: {
      productionTickets: true,
    },
  });

  if (!order) {
    throw new NotFoundException('Order not found');
  }

  if (order.status === OrderStatus.COMPLETED) {
    throw new BadRequestException('Completed order cannot be cancelled');
  }

  if (order.status === OrderStatus.CANCELLED) {
    throw new BadRequestException('Order is already cancelled');
  }

  const hasActiveTickets = order.productionTickets.some(
    (ticket) =>
      ticket.status !== ProductionTicketStatus.CANCELLED &&
      ticket.status !== ProductionTicketStatus.COMPLETED,
  );

  if (hasActiveTickets) {
    throw new BadRequestException(
      'Order has active production tickets and cannot be cancelled directly',
    );
  }

  return this.prisma.$transaction(async (tx: Prisma.TransactionClient) => {
    await this.releaseInventoryReservations(tx, businessId, orderId);

    const cancelledOrder = await tx.order.update({
      where: {
        id: orderId,
      },
      data: {
        status: OrderStatus.CANCELLED,
      },
      include: {
        table: true,
        items: {
          include: {
            menuItem: {
              include: {
                category: true,
                department: true,
              },
            },
          },
        },
        productionTickets: {
          include: {
            department: true,
            items: {
              include: {
                orderItem: {
                  include: {
                    menuItem: true,
                  },
                },
              },
            },
          },
        },
      },
    });

    if (cancelledOrder.tableId) {
      const activeOrdersOnTable = await tx.order.count({
        where: {
          businessId,
          tableId: cancelledOrder.tableId,
          status: {
            in: [OrderStatus.OPEN, OrderStatus.SENT_TO_KITCHEN],
          },
        },
      });

      if (activeOrdersOnTable === 0) {
        await tx.restaurantTable.update({
          where: {
            id: cancelledOrder.tableId,
          },
          data: {
            status: 'Free',
          },
        });
      }
    }

    return cancelledOrder;
  });
}
}
