import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../../database/prisma/prisma.service';
import {
  CreateInventoryItemDto,
  CreateInventoryUnitDto,
  CreateManagedSettingDto,
  CreateRecipeIngredientDto,
  CreateSupplierDto,
  StockActionDto,
  UpdateInventoryItemDto,
  UpdateInventoryUnitDto,
  UpdateManagedSettingDto,
  UpdateRecipeIngredientDto,
  UpdateSupplierDto,
  InventorySection,
} from '../dto/inventory.dto';

type BatchDeductionCost = {
  batchId: string | null;
  quantity: number;
  unitCost: number;
  totalCost: number;
};
@Injectable()
export class InventoryService {
  constructor(private readonly prisma: PrismaService) {}
  private handlePrismaError(error: unknown, duplicateMessage: string): never {
  if (
    error instanceof Prisma.PrismaClientKnownRequestError &&
    error.code === 'P2002'
  ) {
    throw new ConflictException(duplicateMessage);
  }

  throw error;
}

  private toDecimal(value: unknown, fallback = 0) {
    const num = Number(value ?? fallback);
    return new Prisma.Decimal(Number.isFinite(num) ? num : fallback);
  }

  private toNumber(value: unknown) {
    return Number(value || 0);
  }

  private async ensureItem(businessId: string, itemId: string) {
    const item = await this.prisma.inventoryItem.findFirst({
      where: { id: itemId, businessId },
    });

    if (!item) throw new NotFoundException('Inventory item not found');
    return item;
  }

  async ensureDefaults(businessId: string) {
    const categories = ['Vegetables', 'Meat', 'Dairy', 'Dry Store', 'Beverage', 'Cleaning'];
    const itemTypes = ['Raw Material', 'Packed Item', 'Bottle', 'Consumable'];
    const locations = ['Kitchen Store', 'Bar Store', 'Cold Room', 'Dry Store'];
    const units = [
      {
        name: 'Kilogram',
        value: 'kg',
        section: 'Kitchen' as InventorySection,
        description: 'Rice, meat, vegetables and dry goods',
      },
      {
        name: 'Gram',
        value: 'g',
        section: 'Kitchen' as InventorySection,
        description: 'Spices, tea, coffee and small ingredients',
      },
      {
        name: 'Liter',
        value: 'liter',
        section: 'Kitchen' as InventorySection,
        description: 'Oil, milk, juice and liquid stock',
      },
      {
        name: 'Milliliter',
        value: 'ml',
        section: 'Kitchen' as InventorySection,
        description: 'Sauce, syrup and measured liquids',
      },
      {
        name: 'Pieces',
        value: 'pcs',
        section: 'General' as InventorySection,
        description: 'Eggs, countable stock and packed stock',
      },
      {
        name: 'Packet',
        value: 'packet',
        section: 'General' as InventorySection,
        description: 'Snacks, masala and packaged stock',
      },
      {
        name: 'Box',
        value: 'box',
        section: 'General' as InventorySection,
        description: 'Cartons, bulk packs and storage boxes',
      },
      {
        name: 'Bottle',
        value: 'bottle',
        section: 'Bar' as InventorySection,
        description: 'Soft drinks, beer, water and beverages',
      },
      {
        name: 'Can',
        value: 'can',
        section: 'Bar' as InventorySection,
        description: 'Canned drinks and bar stock',
      },
      {
        name: 'Glass',
        value: 'glass',
        section: 'Bar' as InventorySection,
        description: 'Serving-level bar recipe unit',
      },
    ];
    const reasons = [
  {
    name: 'Opening Stock',
    actionType: 'OPENING_STOCK',
    description: 'Initial stock entry when starting inventory system',
  },
  {
    name: 'Purchase',
    actionType: 'PURCHASE',
    description: 'Stock added from supplier purchase',
  },
  {
    name: 'Sale Consumption',
    actionType: 'CONSUMPTION',
    description: 'Stock consumed by sales or production',
  },
  {
    name: 'Wastage',
    actionType: 'WASTAGE',
    description: 'Stock lost due to damage, expiry, or wastage',
  },
  {
    name: 'Manual Adjustment',
    actionType: 'ADJUSTMENT',
    description: 'Manual correction after stock verification',
  },
  {
    name: 'Return to Supplier',
    actionType: 'RETURN_TO_SUPPLIER',
    description: 'Stock returned to supplier',
  },
];

    await Promise.all([
      ...categories.map((name, index) =>
        this.prisma.inventoryCategory.upsert({
          where: { businessId_name: { businessId, name } },
          create: { businessId, name, sortOrder: index },
          update: { isActive: true },
        }),
      ),
      ...itemTypes.map((name, index) =>
        this.prisma.inventoryItemType.upsert({
          where: { businessId_name: { businessId, name } },
          create: { businessId, name, sortOrder: index },
          update: { isActive: true },
        }),
      ),
      ...locations.map((name, index) =>
        this.prisma.inventoryLocation.upsert({
          where: { businessId_name: { businessId, name } },
          create: { businessId, name, sortOrder: index },
          update: { isActive: true },
        }),
      ),
      ...units.map((unit, index) =>
        this.prisma.inventoryUnit.upsert({
          where: {
            businessId_value: {
              businessId,
              value: unit.value,
            },
          },
          create: {
            businessId,
            name: unit.name,
            value: unit.value,
            description: unit.description,
            section: unit.section,
            sortOrder: index,
          },
          update: {
            name: unit.name,
            description: unit.description,
            section: unit.section,
            isActive: true,
          },
        }),
      ),
      ...reasons.map((reason, index) =>
  this.prisma.inventoryStockActionReason.upsert({
    where: {
      businessId_name: {
        businessId,
        name: reason.name,
      },
    },
    create: {
      businessId,
      name: reason.name,
      actionType: reason.actionType,
      description: reason.description,
      sortOrder: index,
    },
    update: {
      actionType: reason.actionType,
      description: reason.description,
      isActive: true,
    },
  }),
),
    ]);

    return {
      message: 'Inventory defaults ensured',
      categories: await this.categories(businessId),
      itemTypes: await this.itemTypes(businessId),
      locations: await this.locations(businessId),
      units: await this.units(businessId),
      stockActionReasons: await this.stockActionReasons(businessId),
    };
  }

  categories(businessId: string) {
    return this.prisma.inventoryCategory.findMany({
      where: { businessId },
      orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }],
    });
  }

  createCategory(businessId: string, dto: CreateManagedSettingDto) {
    return this.prisma.inventoryCategory.create({
      data: {
        businessId,
        name: dto.name.trim(),
        description: dto.description?.trim() || null,
        section: dto.section || 'Kitchen',
        sortOrder: dto.sortOrder || 0,
        isActive: true,
      },
    });
  }

  async updateCategory(
    businessId: string,
    id: string,
    dto: UpdateManagedSettingDto,
  ) {
    const updated = await this.prisma.inventoryCategory.updateMany({
      where: { id, businessId },
      data: {
        ...(dto.name !== undefined ? { name: dto.name.trim() } : {}),
        ...(dto.description !== undefined
          ? { description: dto.description?.trim() || null }
          : {}),
        ...(dto.section !== undefined ? { section: dto.section } : {}),
        ...(dto.sortOrder !== undefined ? { sortOrder: dto.sortOrder } : {}),
        ...(dto.isActive !== undefined ? { isActive: dto.isActive } : {}),
      },
    });
    if (updated.count === 0) {
      throw new NotFoundException('Inventory category not found');
    }
    return this.prisma.inventoryCategory.findFirst({
      where: { id, businessId },
    });
  }

  itemTypes(businessId: string) {
    return this.prisma.inventoryItemType.findMany({
      where: { businessId },
      orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }],
    });
  }

  createItemType(businessId: string, dto: CreateManagedSettingDto) {
    return this.prisma.inventoryItemType.create({
      data: {
        businessId,
        name: dto.name.trim(),
        description: dto.description?.trim() || null,
        sortOrder: dto.sortOrder || 0,
      },
    });
  }

  updateItemType(businessId: string, id: string, dto: UpdateManagedSettingDto) {
    return this.prisma.inventoryItemType.updateMany({
      where: { id, businessId },
      data: dto,
    });
  }

  locations(businessId: string) {
    return this.prisma.inventoryLocation.findMany({
      where: { businessId },
      orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }],
    });
  }

  createLocation(businessId: string, dto: CreateManagedSettingDto) {
    return this.prisma.inventoryLocation.create({
      data: {
        businessId,
        name: dto.name.trim(),
        section: dto.section,
        description: dto.description?.trim() || null,
        sortOrder: dto.sortOrder || 0,
      },
    });
  }

  updateLocation(businessId: string, id: string, dto: UpdateManagedSettingDto) {
    return this.prisma.inventoryLocation.updateMany({
      where: { id, businessId },
      data: dto,
    });
  }

  units(businessId: string) {
    return this.prisma.inventoryUnit.findMany({
      where: { businessId },
      orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }],
    });
  }
  async createUnit(businessId: string, dto: CreateInventoryUnitDto) {
    try {
      return await this.prisma.inventoryUnit.create({
        data: {
          businessId,
          name: dto.name.trim(),
          value: dto.value.trim().toLowerCase(),
          description: dto.description?.trim() || null,
          section: dto.section || null,
          sortOrder: dto.sortOrder || 0,
        },
      });
    } catch (error) {
      this.handlePrismaError(error, 'Inventory unit already exists');
    }
  }
  async updateUnit(
    businessId: string,
    id: string,
    dto: UpdateInventoryUnitDto,
  ) {
    try {
      const updated = await this.prisma.inventoryUnit.updateMany({
        where: { id, businessId },
        data: {
          ...(dto.name !== undefined ? { name: dto.name.trim() } : {}),
          ...(dto.value !== undefined
            ? { value: dto.value.trim().toLowerCase() }
            : {}),
          ...(dto.description !== undefined
            ? { description: dto.description?.trim() || null }
            : {}),
          ...(dto.section !== undefined ? { section: dto.section } : {}),
          ...(dto.sortOrder !== undefined ? { sortOrder: dto.sortOrder } : {}),
          ...(dto.isActive !== undefined ? { isActive: dto.isActive } : {}),
        },
      });
      if (updated.count === 0) {
        throw new NotFoundException('Inventory unit not found');
      }
      return this.prisma.inventoryUnit.findFirst({
        where: { id, businessId },
      });
    } catch (error) {
      this.handlePrismaError(error, 'Inventory unit already exists');
    }
  }

  stockActionReasons(businessId: string) {
    return this.prisma.inventoryStockActionReason.findMany({
      where: { businessId },
      orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }],
    });
  }

  createStockActionReason(businessId: string, dto: CreateManagedSettingDto) {
  if (!dto.actionType) {
    throw new BadRequestException('Action type is required');
  }

  return this.prisma.inventoryStockActionReason.create({
    data: {
      businessId,
      name: dto.name.trim(),
      actionType: dto.actionType,
      description: dto.description?.trim() || null,
      sortOrder: dto.sortOrder || 0,
    },
  });
}

  updateStockActionReason(
    businessId: string,
    id: string,
    dto: UpdateManagedSettingDto,
  ) {
    return this.prisma.inventoryStockActionReason.updateMany({
      where: { id, businessId },
      data: dto,
    });
  }

  suppliers(businessId: string) {
    return this.prisma.inventorySupplier.findMany({
      where: { businessId },
      orderBy: { name: 'asc' },
    });
  }

  async createSupplier(businessId: string, dto: CreateSupplierDto) {
  if (!dto?.name?.trim()) {
    throw new BadRequestException('Supplier name is required');
  }

  try {
    return await this.prisma.inventorySupplier.create({
      data: {
        businessId,
        name: dto.name.trim(),
        phone: dto.phone?.trim() || null,
        email: dto.email?.trim() || null,
        address: dto.address?.trim() || null,
        note: dto.note?.trim() || null,
        isActive: dto.isActive ?? true,
      },
    });
  } catch (error) {
    this.handlePrismaError(
      error,
      'Supplier with this name already exists',
    );
  }
}

  updateSupplier(businessId: string, id: string, dto: UpdateSupplierDto) {
  return this.prisma.inventorySupplier.updateMany({
    where: { id, businessId },
    data: {
      name: dto.name?.trim(),
      phone: dto.phone?.trim(),
      email: dto.email?.trim(),
      address: dto.address?.trim(),
      note: dto.note?.trim(),
      isActive: dto.isActive,
    },
  });
}

  async items(
  businessId: string,
  filter?: { section?: InventorySection | 'All'; includeTrashed?: boolean },
) {
    const items = await this.prisma.inventoryItem.findMany({
      where: {
        businessId,
        ...(filter?.section && filter.section !== 'All' ? { section: filter.section } : {}),
        ...(filter?.includeTrashed ? {} : { isTrashed: false }),
      },
      orderBy: [{ section: 'asc' }, { name: 'asc' }],
    });

    const [categories, types, locations, suppliers] = await Promise.all([
      this.categories(businessId),
      this.itemTypes(businessId),
      this.locations(businessId),
      this.suppliers(businessId),
    ]);

    const byId = <T extends { id: string }>(rows: T[]) => new Map(rows.map((row) => [row.id, row]));
    const categoryMap = byId(categories);
    const typeMap = byId(types);
    const locationMap = byId(locations);
    const supplierMap = byId(suppliers);

    const reservationSums =
      items.length > 0
        ? await this.prisma.inventoryStockReservation.groupBy({
            by: ['inventoryItemId'],
            where: {
              businessId,
              inventoryItemId: {
                in: items.map((item) => item.id),
              },
              status: 'DRAFT',
            },
            _sum: {
              quantity: true,
            },
          })
        : [];
    const reservedStockMap = new Map(
      reservationSums.map((row) => [
        row.inventoryItemId,
        this.toNumber(row._sum.quantity),
      ]),
    );
    return items.map((item) => {
      const currentStock = this.toNumber(item.currentStock);
      const reservedStock = reservedStockMap.get(item.id) || 0;
      const availableStock = Math.max(currentStock - reservedStock, 0);
      return {
        ...item,
        currentStock,
        reservedStock,
        availableStock,
        category: item.categoryId ? categoryMap.get(item.categoryId) || null : null,
        itemType: item.itemTypeId ? typeMap.get(item.itemTypeId) || null : null,
        location: item.locationId ? locationMap.get(item.locationId) || null : null,
        supplier: item.supplierId ? supplierMap.get(item.supplierId) || null : null,
      };
    });
  }

  async createItem(businessId: string, dto: CreateInventoryItemDto) {
    if (!dto?.name?.trim()) {
      throw new BadRequestException('Item name is required');
    }
    const openingStock = this.toNumber(dto.currentStock);
    const costPrice = this.toNumber(dto.costPrice);
    try {
      return await this.prisma.$transaction(async (tx) => {
        const item = await tx.inventoryItem.create({
          data: {
            businessId,
            name: dto.name.trim(),
            description: dto.description?.trim() || null,
            section: dto.section || 'General',
            categoryId: dto.categoryId || null,
            itemTypeId: dto.itemTypeId || null,
            locationId: dto.locationId || null,
            supplierId: dto.supplierId || null,
            unit: dto.unit?.trim() || 'pcs',
            currentStock: this.toDecimal(openingStock),
            lowStockLimit: this.toDecimal(dto.lowStockLimit),
            costPrice: this.toDecimal(costPrice),
            expiryTracking: dto.expiryTracking || false,
            batchTracking: dto.batchTracking || false,
            imageUrl: dto.imageUrl?.trim() || null,
            sortOrder: dto.sortOrder || 0,
          },
        });
        if (openingStock > 0) {
          await tx.inventoryStockMovement.create({
            data: {
              businessId,
              itemId: item.id,
              actionType: 'OPENING_STOCK',
              quantity: this.toDecimal(openingStock),
              unitCost: this.toDecimal(costPrice),
              totalCost: this.toDecimal(openingStock * costPrice),
              stockBefore: this.toDecimal(0),
              stockAfter: this.toDecimal(openingStock),
              referenceType: 'OPENING_STOCK_CREATE_ITEM',
              referenceId: item.id,
              note: 'Opening stock recorded during item creation',
            },
          });
          if (item.batchTracking) {
            await tx.inventoryStockBatch.create({
              data: {
                businessId,
                itemId: item.id,
                supplierId: item.supplierId || null,
                locationId: item.locationId || null,
                quantityIn: this.toDecimal(openingStock),
                quantityRemaining: this.toDecimal(openingStock),
                unitCost: this.toDecimal(costPrice),
                totalCost: this.toDecimal(openingStock * costPrice),
                note: 'Opening batch created during item creation',
              },
            });
          }
        }
        return item;
      });
    } catch (error) {
      this.handlePrismaError(error, 'Inventory item with this name already exists');
    }
  }
  async updateItem(businessId: string, id: string, dto: UpdateInventoryItemDto) {
  await this.ensureItem(businessId, id);

  return this.prisma.inventoryItem.update({
    where: { id },
    data: {
      name: dto.name?.trim(),
      description: dto.description?.trim(),
      section: dto.section,
      categoryId: dto.categoryId,
      itemTypeId: dto.itemTypeId,
      locationId: dto.locationId,
      supplierId: dto.supplierId,
      unit: dto.unit?.trim(),
      lowStockLimit:
        dto.lowStockLimit === undefined
          ? undefined
          : this.toDecimal(dto.lowStockLimit),
      costPrice:
        dto.costPrice === undefined
          ? undefined
          : this.toDecimal(dto.costPrice),
      expiryTracking: dto.expiryTracking,
      batchTracking: dto.batchTracking,
      imageUrl: dto.imageUrl,
      sortOrder: dto.sortOrder,
      isActive: dto.isActive,
    },
  });
}

  async trashItem(businessId: string, id: string) {
    await this.ensureItem(businessId, id);
    return this.prisma.inventoryItem.update({ where: { id }, data: { isTrashed: true, isActive: false } });
  }

  async deleteItem(businessId: string, id: string) {
  await this.ensureItem(businessId, id);

  return this.prisma.inventoryItem.update({
    where: { id },
    data: {
      isTrashed: true,
      isActive: false,
    },
  });
}
async restoreItem(businessId: string, id: string) {
  const item = await this.prisma.inventoryItem.findFirst({
    where: {
      id,
      businessId,
      isTrashed: true,
    },
  });

  if (!item) {
    throw new NotFoundException('Trashed inventory item not found');
  }

  return this.prisma.inventoryItem.update({
    where: { id },
    data: {
      isTrashed: false,
      isActive: true,
    },
  });
}
  private async deductBatchStock(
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
  }

  batches(businessId: string, itemId?: string) {
  return this.prisma.inventoryStockBatch.findMany({
    where: {
      businessId,
      ...(itemId ? { itemId } : {}),
    },
    include: {
      item: true,
      supplier: true,
      location: true,
    },
    orderBy: { createdAt: 'desc' },
  });
}
expiryAlerts(businessId: string, days = 30) {
  const now = new Date();
  const untilDate = new Date();
  untilDate.setDate(now.getDate() + days);

  return this.prisma.inventoryStockBatch.findMany({
    where: {
      businessId,
      expiryDate: {
        not: null,
        lte: untilDate,
      },
      quantityRemaining: {
        gt: 0,
      },
    },
    include: {
      item: true,
      supplier: true,
      location: true,
    },
    orderBy: {
      expiryDate: 'asc',
    },
  });
}
movements(businessId: string, itemId?: string) {
  return this.prisma.inventoryStockMovement.findMany({
    where: {
      businessId,
      ...(itemId ? { itemId } : {}),
    },
    include: {
      item: true,
      batch: true,
      reason: true,
    },
    orderBy: { createdAt: 'desc' },
    take: 300,
  });
}

async lowStockItems(businessId: string) {
  const items = await this.items(businessId);
  return items.filter((item) => {
    const availableStock = this.toNumber((item as any).availableStock ?? item.currentStock);
    const lowStockLimit = this.toNumber(item.lowStockLimit);
    return availableStock > 0 && lowStockLimit > 0 && availableStock <= lowStockLimit;
  });
}

async outOfStockItems(businessId: string) {
  const items = await this.items(businessId);
  return items.filter((item) => {
    const availableStock = this.toNumber((item as any).availableStock ?? item.currentStock);
    return availableStock <= 0;
  });
}

  recipes(businessId: string, menuItemId?: string) {
    return this.prisma.inventoryRecipeIngredient.findMany({
      where: {
        businessId,
        isActive: true,
        ...(menuItemId ? { menuItemId } : {}),
      },
      include: {
        menuItem: {
          select: {
            id: true,
            name: true,
            price: true,
            costPrice: true,
            isAvailable: true,
            showInPOS: true,
            category: {
              select: {
                id: true,
                name: true,
              },
            },
            department: {
              select: {
                id: true,
                name: true,
                ticketType: true,
              },
            },
          },
        },
        inventoryItem: {
          select: {
            id: true,
            name: true,
            section: true,
            unit: true,
            currentStock: true,
            lowStockLimit: true,
            costPrice: true,
            isActive: true,
            isTrashed: true,
          },
        },
      },
      orderBy: [{ menuItemId: 'asc' }, { createdAt: 'asc' }],
    });
  }
  async createRecipe(businessId: string, dto: CreateRecipeIngredientDto) {
    if (!dto.menuItemId) {
      throw new BadRequestException('Menu item is required');
    }
    if (!dto.inventoryItemId) {
      throw new BadRequestException('Inventory item is required');
    }
    if (!dto.quantity || Number(dto.quantity) <= 0) {
      throw new BadRequestException('Recipe quantity must be greater than 0');
    }
    if (!dto.unit?.trim()) {
      throw new BadRequestException('Recipe unit is required');
    }
    if (dto.wastePercent !== undefined && Number(dto.wastePercent) < 0) {
      throw new BadRequestException('Waste percent cannot be negative');
    }
    const [menuItem, inventoryItem] = await Promise.all([
      this.prisma.menuItem.findFirst({
        where: {
          id: dto.menuItemId,
          businessId,
          isDeleted: false,
        },
      }),
      this.prisma.inventoryItem.findFirst({
        where: {
          id: dto.inventoryItemId,
          businessId,
          isTrashed: false,
        },
      }),
    ]);
    if (!menuItem) {
      throw new NotFoundException('Menu item not found');
    }
    if (!inventoryItem) {
      throw new NotFoundException('Inventory item not found');
    }
    const existing = await this.prisma.inventoryRecipeIngredient.findFirst({
      where: {
        businessId,
        menuItemId: dto.menuItemId,
        inventoryItemId: dto.inventoryItemId,
      },
    });
    if (existing) {
      return this.prisma.inventoryRecipeIngredient.update({
        where: { id: existing.id },
        data: {
          quantity: this.toDecimal(dto.quantity),
          unit: dto.unit.trim(),
          wastePercent: this.toDecimal(dto.wastePercent),
          isActive: true,
        },
        include: {
          menuItem: {
            select: {
              id: true,
              name: true,
              price: true,
              category: true,
              department: true,
            },
          },
          inventoryItem: true,
        },
      });
    }
    return this.prisma.inventoryRecipeIngredient.create({
      data: {
        businessId,
        menuItemId: dto.menuItemId,
        inventoryItemId: dto.inventoryItemId,
        quantity: this.toDecimal(dto.quantity),
        unit: dto.unit.trim(),
        wastePercent: this.toDecimal(dto.wastePercent),
        isActive: true,
      },
      include: {
        menuItem: {
          select: {
            id: true,
            name: true,
            price: true,
            category: true,
            department: true,
          },
        },
        inventoryItem: true,
      },
    });
  }
  async updateRecipe(
    businessId: string,
    id: string,
    dto: UpdateRecipeIngredientDto,
  ) {
    const existing = await this.prisma.inventoryRecipeIngredient.findFirst({
      where: { id, businessId },
    });
    if (!existing) {
      throw new NotFoundException('Recipe mapping not found');
    }
    if (dto.quantity !== undefined && Number(dto.quantity) <= 0) {
      throw new BadRequestException('Recipe quantity must be greater than 0');
    }
    if (dto.unit !== undefined && !dto.unit.trim()) {
      throw new BadRequestException('Recipe unit is required');
    }
    if (dto.wastePercent !== undefined && Number(dto.wastePercent) < 0) {
      throw new BadRequestException('Waste percent cannot be negative');
    }
    return this.prisma.inventoryRecipeIngredient.update({
      where: { id },
      data: {
        quantity:
          dto.quantity === undefined ? undefined : this.toDecimal(dto.quantity),
        unit: dto.unit?.trim(),
        wastePercent:
          dto.wastePercent === undefined
            ? undefined
            : this.toDecimal(dto.wastePercent),
        isActive: dto.isActive,
      },
      include: {
        menuItem: {
          select: {
            id: true,
            name: true,
            price: true,
            category: true,
            department: true,
          },
        },
        inventoryItem: true,
      },
    });
  }
  async deleteRecipe(businessId: string, id: string) {
    const existing = await this.prisma.inventoryRecipeIngredient.findFirst({
      where: { id, businessId },
    });
    if (!existing) {
      throw new NotFoundException('Recipe mapping not found');
    }
    return this.prisma.inventoryRecipeIngredient.update({
      where: { id },
      data: { isActive: false },
    });
  }

  async summary(businessId: string) {
    const items = await this.items(businessId);
    const totalItems = items.length;
    const activeItems = items.filter((item) => item.isActive).length;
    const lowStockItems = items.filter((item) => {
      const availableStock = this.toNumber((item as any).availableStock ?? item.currentStock);
      const lowStockLimit = this.toNumber(item.lowStockLimit);
      return availableStock > 0 && lowStockLimit > 0 && availableStock <= lowStockLimit;
    }).length;
    const outOfStockItems = items.filter((item) => {
      const availableStock = this.toNumber((item as any).availableStock ?? item.currentStock);
      return availableStock <= 0;
    }).length;
    const remainingBatches = await this.prisma.inventoryStockBatch.findMany({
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
    const stockValue = batchStockValue + nonBatchStockValue;
    const reservedStock = items.reduce(
      (sum, item) => sum + this.toNumber((item as any).reservedStock),
      0,
    );
    const availableStock = items.reduce(
      (sum, item) => sum + this.toNumber((item as any).availableStock ?? item.currentStock),
      0,
    );
    return {
      totalItems,
      activeItems,
      lowStockItems,
      outOfStockItems,
      stockValue,
      reservedStock,
      availableStock,
    };
  }
}