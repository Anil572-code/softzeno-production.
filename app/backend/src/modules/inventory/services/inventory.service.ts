import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  InventoryInterOutletTransferStatus,
  InventoryQuarantineStatus,
  InventoryReservationStatus,
  InventoryStockCountStatus,
  InventoryStockDocumentStatus,
  InventoryStockDocumentType,
  InventoryStockMovementKind,
  Prisma,
} from '@prisma/client';
import { PrismaService } from '../../../database/prisma/prisma.service';
import {
  buildPaginationMeta,
  parsePagination,
  resolvePaginationForTotal,
} from '../../../common/utils/pagination.util';
import {
  calculateCanonicalInventoryStockValue,
  deductTrackedInventoryCost,
  inventoryQuantity,
  inventoryTotalCost,
  inventoryUnitCost,
  remainingTrackedInventoryUnitCost,
  requirePositiveInventoryUnitCost,
  weightedAverageInventoryUnitCost,
} from '../../../common/utils/inventory-costing.util';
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
  AssignInventoryPrimaryStoreDto,
  AdoptInventoryItemFromOutletDto,
  UpdateInventoryReorderPolicyDto,
  InventorySection,
} from '../dto/inventory.dto';
import {
  InventoryBatchSort,
  InventoryBatchesRegisterQueryDto,
  InventoryItemMovementFilter,
  InventoryItemSort,
  InventoryItemStockFilter,
  InventoryItemsRegisterQueryDto,
  InventoryMovementGroup,
  InventoryMovementSort,
  InventoryMovementsRegisterQueryDto,
} from '../dto/inventory-register-query.dto';

// INV_E2C_UAT1_RUNTIME_DEFECT_CLOSURE
// INV_E2C_UAT1_R1_MOVEMENT_REFERENCE_SEARCH
// INV_E2C_R3A_R1_TRANSFER_BATCH_PROVENANCE_TRACEABILITY
// INV_E2C_R3A_R2B_R2_R1_EXPIRY_RESOLUTION_HANDOFF
// INV_E2C_R3A_R2B_R3_EXPIRY_CONTROL_CENTER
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

  private inventoryDayStart(reference = new Date()) {
    return new Date(
      reference.getFullYear(),
      reference.getMonth(),
      reference.getDate(),
    );
  }

  private inventoryBatchOperationalState(
    batch: {
      quantityRemaining: unknown;
      expiryDate?: Date | null;
      item?: { expiryTracking?: boolean | null } | null;
    },
    expiryDays = 30,
  ) {
    if (this.toNumber(batch.quantityRemaining) <= 0) return 'EMPTY' as const;

    const today = this.inventoryDayStart();
    if (!batch.expiryDate) {
      return batch.item?.expiryTracking
        ? ('MISSING_EXPIRY' as const)
        : ('USABLE' as const);
    }

    const expiry = this.inventoryDayStart(batch.expiryDate);
    if (expiry.getTime() < today.getTime()) return 'EXPIRED' as const;

    const cutoff = new Date(today);
    cutoff.setDate(cutoff.getDate() + expiryDays);
    if (expiry.getTime() <= cutoff.getTime()) return 'EXPIRING' as const;

    return 'USABLE' as const;
  }

  private inventoryBatchDaysToExpiry(expiryDate?: Date | null) {
    if (!expiryDate) return null;
    const today = this.inventoryDayStart();
    const expiry = this.inventoryDayStart(expiryDate);
    return Math.round(
      (expiry.getTime() - today.getTime()) / (1000 * 60 * 60 * 24),
    );
  }

  private async ensureItem(businessId: string, itemId: string) {
    const item = await this.prisma.inventoryItem.findFirst({
      where: { id: itemId, businessId },
    });

    if (!item) throw new NotFoundException('Inventory item not found');
    return item;
  }

  private inventoryOutletDiscoveryIsBusinessWide(role?: string) {
    return ['OWNER', 'SUPER_ADMIN', 'SUPPORT_ADMIN', 'SALES_ADMIN'].includes(
      String(role || '').trim().toUpperCase(),
    );
  }

  private async authorizedInventorySourceOutlets(
    businessId: string,
    currentOutletId: string,
    actor?: { userId?: string; role?: string },
  ) {
    const businessWide = this.inventoryOutletDiscoveryIsBusinessWide(
      actor?.role,
    );
    const userId = String(actor?.userId || '').trim();

    return this.prisma.outlet.findMany({
      where: {
        businessId,
        status: 'ACTIVE',
        id: { not: currentOutletId },
        ...(businessWide
          ? {}
          : userId
            ? {
                userAccesses: {
                  some: {
                    userId,
                    isActive: true,
                  },
                },
              }
            : { id: '__NO_AUTHORIZED_SOURCE_OUTLET__' }),
      },
      select: {
        id: true,
        name: true,
        code: true,
        isDefault: true,
      },
      orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }],
    });
  }

  // LANE_C_IOA_V100_EXPLICIT_OUTLET_ITEM_ASSIGNMENT
  async inventoryOutletAdoptionCatalog(
    businessId: string,
    currentOutletId: string,
    actor?: { userId?: string; email?: string; role?: string },
    requestedSourceOutletId?: string | null,
  ) {
    const outletId = await this.resolveSelectedInventoryOutletId(
      businessId,
      currentOutletId,
    );
    const [currentOutlet, sourceOutlets] = await Promise.all([
      this.prisma.outlet.findFirst({
        where: { id: outletId, businessId, status: 'ACTIVE' },
        select: { id: true, name: true, code: true },
      }),
      this.authorizedInventorySourceOutlets(
        businessId,
        outletId,
        actor,
      ),
    ]);

    if (!currentOutlet) {
      throw new ForbiddenException({
        code: 'INVENTORY_CURRENT_OUTLET_NOT_ACTIVE',
        message:
          'The current outlet is not available for Inventory operations.',
        outletId,
      });
    }

    const requested = String(requestedSourceOutletId || '').trim();
    const sourceOutlet = requested
      ? sourceOutlets.find((row) => row.id === requested) || null
      : sourceOutlets[0] || null;

    if (requested && !sourceOutlet) {
      throw new ForbiddenException({
        code: 'INVENTORY_SOURCE_OUTLET_NOT_AUTHORIZED',
        message:
          'The selected source outlet is not available to the current user.',
        sourceOutletId: requested,
      });
    }

    const items = sourceOutlet
      ? await this.prisma.inventoryItem.findMany({
          where: {
            businessId,
            isActive: true,
            isTrashed: false,
            AND: [
              {
                outletSettings: {
                  some: {
                    businessId,
                    outletId: sourceOutlet.id,
                    isActive: true,
                  },
                },
              },
              {
                NOT: {
                  outletSettings: {
                    some: {
                      businessId,
                      outletId,
                      isActive: true,
                    },
                  },
                },
              },
            ],
          },
          select: {
            id: true,
            name: true,
            description: true,
            imageUrl: true,
            section: true,
            unit: true,
            expiryTracking: true,
            batchTracking: true,
            category: {
              select: { id: true, name: true },
            },
            itemType: {
              select: { id: true, name: true },
            },
            supplier: {
              select: { id: true, name: true },
            },
          },
          orderBy: [{ section: 'asc' }, { name: 'asc' }],
          take: 500,
        })
      : [];

    return {
      currentOutlet,
      sourceOutlets,
      sourceOutlet,
      items: items.map((item) => ({
        id: item.id,
        name: item.name,
        description: item.description,
        imageUrl: item.imageUrl,
        section: item.section,
        unit: item.unit,
        expiryTracking: item.expiryTracking,
        batchTracking: item.batchTracking,
        categoryId: item.category?.id || null,
        categoryName: item.category?.name || null,
        itemTypeId: item.itemType?.id || null,
        itemTypeName: item.itemType?.name || null,
        supplierId: item.supplier?.id || null,
        supplierName: item.supplier?.name || null,
      })),
      authority:
        'BUSINESS_GLOBAL_ITEM_IDENTITY_WITH_EXPLICIT_OUTLET_ASSIGNMENT',
    };
  }

  async adoptInventoryItemFromOutlet(
    businessId: string,
    itemId: string,
    currentOutletId: string,
    dto: AdoptInventoryItemFromOutletDto,
    actor?: { userId?: string; email?: string; role?: string },
  ) {
    const outletId = await this.resolveSelectedInventoryOutletId(
      businessId,
      currentOutletId,
    );
    if (!dto?.confirmed) {
      throw new BadRequestException({
        code: 'INVENTORY_OUTLET_ADOPTION_CONFIRMATION_REQUIRED',
        message:
          'Confirm that this existing Inventory item should be used in the current outlet.',
      });
    }
    const sourceOutletId = String(dto.sourceOutletId || '').trim();
    if (!sourceOutletId || sourceOutletId === outletId) {
      throw new BadRequestException({
        code: 'INVENTORY_SOURCE_OUTLET_REQUIRED',
        message:
          'Choose a different authorized outlet as the Inventory item source.',
      });
    }

    const sourceOutlets = await this.authorizedInventorySourceOutlets(
      businessId,
      outletId,
      actor,
    );
    const sourceOutlet =
      sourceOutlets.find((row) => row.id === sourceOutletId) || null;
    if (!sourceOutlet) {
      throw new ForbiddenException({
        code: 'INVENTORY_SOURCE_OUTLET_NOT_AUTHORIZED',
        message:
          'The selected source outlet is not available to the current user.',
        sourceOutletId,
      });
    }

    return this.prisma.$transaction(async (tx) => {
      const item = await tx.inventoryItem.findFirst({
        where: {
          id: itemId,
          businessId,
          isActive: true,
          isTrashed: false,
        },
      });
      if (!item) {
        throw new NotFoundException('Inventory item not found.');
      }

      const sourceSetting =
        await tx.inventoryItemOutletSetting.findUnique({
          where: {
            businessId_outletId_itemId: {
              businessId,
              outletId: sourceOutletId,
              itemId,
            },
          },
          select: { isActive: true },
        });
      if (!sourceSetting?.isActive) {
        throw new ConflictException({
          code: 'INVENTORY_SOURCE_ITEM_NOT_ASSIGNED',
          message:
            'This Inventory item is no longer assigned to the selected source outlet.',
          sourceOutletId,
          itemId,
        });
      }

      const existingSetting =
        await tx.inventoryItemOutletSetting.findUnique({
          where: {
            businessId_outletId_itemId: {
              businessId,
              outletId,
              itemId,
            },
          },
        });
      if (existingSetting?.isActive) {
        throw new ConflictException({
          code: 'INVENTORY_ITEM_ALREADY_ASSIGNED_TO_OUTLET',
          message:
            'This Inventory item is already used by the current outlet.',
          outletId,
          itemId,
        });
      }

      let primaryLocation: {
        id: string;
        name: string;
        code: string | null;
      } | null = null;
      const primaryLocationId = String(dto.primaryLocationId || '').trim();
      if (primaryLocationId) {
        primaryLocation = await tx.inventoryLocation.findFirst({
          where: {
            id: primaryLocationId,
            businessId,
            outletId,
            scope: 'OUTLET',
            isActive: true,
            isTrashed: false,
          },
          select: { id: true, name: true, code: true },
        });
        if (!primaryLocation) {
          throw new BadRequestException({
            code: 'INVENTORY_ADOPTION_PRIMARY_STORE_OUTLET_MISMATCH',
            message:
              'The selected Primary Store must belong to the current outlet.',
            outletId,
            primaryLocationId,
          });
        }
      }

      const reorderPoint = this.toDecimal(dto.reorderPoint, 0);
      if (reorderPoint.lt(0)) {
        throw new BadRequestException(
          'Reorder point cannot be negative.',
        );
      }
      if (!primaryLocation && reorderPoint.gt(0)) {
        throw new BadRequestException({
          code: 'INVENTORY_ADOPTION_PRIMARY_STORE_REQUIRED_FOR_REORDER',
          message:
            'Choose a Primary Store before setting a reorder point for this outlet.',
          outletId,
          itemId,
        });
      }

      const adoptedSetting = await tx.inventoryItemOutletSetting.upsert({
        where: {
          businessId_outletId_itemId: {
            businessId,
            outletId,
            itemId,
          },
        },
        create: {
          businessId,
          outletId,
          itemId,
          primaryLocationId: primaryLocation?.id || null,
          isActive: true,
        },
        update: {
          primaryLocationId: primaryLocation?.id || null,
          isActive: true,
        },
      });

      if (primaryLocation) {
        await tx.inventoryStockBalance.upsert({
          where: {
            businessId_itemId_locationId: {
              businessId,
              itemId,
              locationId: primaryLocation.id,
            },
          },
          create: {
            businessId,
            itemId,
            locationId: primaryLocation.id,
            quantityOnHand: 0,
            quantityReserved: 0,
            averageUnitCost: 0,
            version: 1,
          },
          update: {},
        });

        await tx.inventoryReorderPolicy.upsert({
          where: {
            businessId_itemId_locationId: {
              businessId,
              itemId,
              locationId: primaryLocation.id,
            },
          },
          create: {
            businessId,
            itemId,
            locationId: primaryLocation.id,
            minimumQuantity: reorderPoint,
            reorderPoint,
            isActive: true,
          },
          update: {
            minimumQuantity: reorderPoint,
            reorderPoint,
            isActive: true,
          },
        });
      }

      const reason =
        String(dto.reason || '').trim() ||
        `Added from ${sourceOutlet.name}`;

      await tx.inventoryAuditEvent.create({
        data: {
          businessId,
          outletId,
          locationId: primaryLocation?.id || null,
          entityType: 'InventoryItemOutletSetting',
          entityId: adoptedSetting.id,
          action: 'OUTLET_ITEM_ADOPTED',
          reason,
          actorUserId: actor?.userId || null,
          actorName: actor?.email || actor?.userId || 'System',
          before: existingSetting
            ? ({
                isActive: existingSetting.isActive,
                primaryLocationId: existingSetting.primaryLocationId,
              } as Prisma.InputJsonValue)
            : Prisma.JsonNull,
          after: {
            isActive: true,
            primaryLocationId: primaryLocation?.id || null,
          } as Prisma.InputJsonValue,
          metadata: {
            itemId,
            itemName: item.name,
            sourceOutletId,
            sourceOutletName: sourceOutlet.name,
            destinationOutletId: outletId,
            stockCopied: false,
            batchCopied: false,
            valuationCopied: false,
            reservationCopied: false,
            historyCopied: false,
          } as Prisma.InputJsonValue,
        },
      });

      return {
        itemId,
        itemName: item.name,
        outletId,
        sourceOutletId,
        primaryLocationId: primaryLocation?.id || null,
        message: `${item.name} is now available for setup in this outlet. No stock, batches, valuation or history were copied.`,
      };
    });
  }

  async unassignItemFromOutlet(
    businessId: string,
    itemId: string,
    currentOutletId: string,
    actor?: { userId?: string; email?: string; role?: string },
  ) {
    const outletId = await this.resolveSelectedInventoryOutletId(
      businessId,
      currentOutletId,
    );

    return this.prisma.$transaction(async (tx) => {
      const [item, setting] = await Promise.all([
        tx.inventoryItem.findFirst({
          where: { id: itemId, businessId, isTrashed: false },
        }),
        tx.inventoryItemOutletSetting.findUnique({
          where: {
            businessId_outletId_itemId: {
              businessId,
              outletId,
              itemId,
            },
          },
        }),
      ]);

      if (!item) {
        throw new NotFoundException('Inventory item not found.');
      }
      if (!setting?.isActive) {
        throw new NotFoundException(
          'Inventory item is not assigned to the current outlet.',
        );
      }

      const [
        balances,
        draftReservation,
        remainingBatch,
        activeQuarantine,
        openDocument,
        openCount,
        activeTransfer,
        activeRecipeProjection,
      ] = await Promise.all([
        tx.inventoryStockBalance.findMany({
          where: {
            businessId,
            itemId,
            location: { is: { outletId } },
          },
          select: {
            quantityOnHand: true,
            quantityReserved: true,
          },
        }),
        tx.inventoryStockReservation.findFirst({
          where: {
            businessId,
            inventoryItemId: itemId,
            status: InventoryReservationStatus.DRAFT,
            location: { is: { outletId } },
          },
          select: { id: true },
        }),
        tx.inventoryStockBatch.findFirst({
          where: {
            businessId,
            itemId,
            quantityRemaining: { gt: 0 },
            location: { is: { outletId } },
          },
          select: { id: true },
        }),
        tx.inventoryQuarantineHold.findFirst({
          where: {
            businessId,
            outletId,
            itemId,
            status: InventoryQuarantineStatus.ACTIVE,
          },
          select: { id: true },
        }),
        tx.inventoryStockDocument.findFirst({
          where: {
            businessId,
            outletId,
            status: {
              in: [
                InventoryStockDocumentStatus.DRAFT,
                InventoryStockDocumentStatus.SUBMITTED,
                InventoryStockDocumentStatus.APPROVED,
              ],
            },
            lines: { some: { itemId } },
          },
          select: { documentNo: true },
        }),
        tx.inventoryStockCount.findFirst({
          where: {
            businessId,
            outletId,
            status: {
              in: [
                InventoryStockCountStatus.DRAFT,
                InventoryStockCountStatus.IN_PROGRESS,
                InventoryStockCountStatus.SUBMITTED,
                InventoryStockCountStatus.APPROVED,
              ],
            },
            lines: { some: { itemId } },
          },
          select: { countNo: true },
        }),
        tx.inventoryInterOutletTransfer.findFirst({
          where: {
            businessId,
            status: {
              in: [
                InventoryInterOutletTransferStatus.DRAFT,
                InventoryInterOutletTransferStatus.SUBMITTED,
                InventoryInterOutletTransferStatus.APPROVED,
                InventoryInterOutletTransferStatus.DISPATCHED,
                InventoryInterOutletTransferStatus.PARTIALLY_RECEIVED,
              ],
            },
            OR: [
              {
                sourceOutletId: outletId,
                lines: { some: { itemId } },
              },
              {
                destinationOutletId: outletId,
                lines: {
                  some: {
                    OR: [
                      { itemId },
                      { destinationItemId: itemId },
                    ],
                  },
                },
              },
            ],
          },
          select: { transferNo: true },
        }),
        tx.inventoryRecipeIngredient.findFirst({
          where: {
            businessId,
            inventoryItemId: itemId,
            isActive: true,
            menuItem: {
              is: {
                outletAssignments: {
                  some: {
                    businessId,
                    outletId,
                    isAvailable: true,
                    showInPOS: true,
                  },
                },
              },
            },
          },
          select: { id: true },
        }),
      ]);

      const physical = balances.reduce(
        (sum, row) =>
          sum.plus(inventoryQuantity(row.quantityOnHand)),
        new Prisma.Decimal(0),
      );
      const reserved = balances.reduce(
        (sum, row) =>
          sum.plus(inventoryQuantity(row.quantityReserved)),
        new Prisma.Decimal(0),
      );

      const blockers: string[] = [];
      if (!physical.eq(0) || !reserved.eq(0)) {
        blockers.push(
          `Current outlet stock must be zero before removal (physical ${physical.toString()}, reserved ${reserved.toString()}).`,
        );
      }
      if (draftReservation) {
        blockers.push(
          'Release or consume the current outlet reservation first.',
        );
      }
      if (remainingBatch) {
        blockers.push(
          'A current outlet batch still has remaining quantity.',
        );
      }
      if (activeQuarantine) {
        blockers.push(
          'Resolve or release the current outlet quarantine hold first.',
        );
      }
      if (openDocument) {
        blockers.push(
          `Finish or cancel Inventory document ${openDocument.documentNo}.`,
        );
      }
      if (openCount) {
        blockers.push(
          `Finish or cancel Physical Count ${openCount.countNo}.`,
        );
      }
      if (activeTransfer) {
        blockers.push(
          `Finish or cancel Outlet Transfer ${activeTransfer.transferNo}.`,
        );
      }
      if (activeRecipeProjection) {
        blockers.push(
          'This item is used by an active POS recipe in the current outlet. Remove or replace that recipe dependency first.',
        );
      }

      if (blockers.length) {
        throw new ConflictException({
          code: 'INVENTORY_OUTLET_ITEM_UNASSIGN_BLOCKED',
          message:
            'This Inventory item cannot be removed from the current outlet yet.',
          blockers,
        });
      }

      await tx.inventoryItemOutletSetting.update({
        where: { id: setting.id },
        data: {
          isActive: false,
          primaryLocationId: null,
        },
      });

      const outletLocations = await tx.inventoryLocation.findMany({
        where: { businessId, outletId },
        select: { id: true },
      });
      const outletLocationIds = outletLocations.map((row) => row.id);
      if (outletLocationIds.length) {
        await tx.inventoryReorderPolicy.updateMany({
          where: {
            businessId,
            itemId,
            locationId: { in: outletLocationIds },
          },
          data: { isActive: false },
        });
      }

      await tx.inventoryAuditEvent.create({
        data: {
          businessId,
          outletId,
          entityType: 'InventoryItemOutletSetting',
          entityId: setting.id,
          action: 'OUTLET_ITEM_UNASSIGNED',
          reason: 'Removed from current outlet',
          actorUserId: actor?.userId || null,
          actorName: actor?.email || actor?.userId || 'System',
          before: {
            isActive: true,
            primaryLocationId: setting.primaryLocationId,
          } as Prisma.InputJsonValue,
          after: {
            isActive: false,
            primaryLocationId: null,
          } as Prisma.InputJsonValue,
          metadata: {
            itemId,
            itemName: item.name,
            stockDeleted: false,
            historyDeleted: false,
            businessMasterDeleted: false,
          } as Prisma.InputJsonValue,
        },
      });

      return {
        ...item,
        selectedOutletId: outletId,
        outletAssigned: false,
        message: `${item.name} was removed from this outlet. The shared business item and historical Inventory evidence were preserved.`,
      };
    });
  }

  async ensureDefaults(
    businessId: string,
    selectedOutletId?: string | null,
  ) {
    const categories = ['Vegetables', 'Meat', 'Dairy', 'Dry Store', 'Beverage', 'Cleaning'];
    const itemTypes = ['Raw Material', 'Packed Item', 'Bottle', 'Consumable'];
    const outletId = await this.resolveSelectedInventoryOutletId(
      businessId,
      selectedOutletId,
    );
    const locations = [
      {
        name: 'Kitchen Store',
        section: 'Kitchen' as InventorySection,
        kind: 'KITCHEN' as const,
      },
      {
        name: 'Bar Store',
        section: 'Bar' as InventorySection,
        kind: 'BAR' as const,
      },
      {
        name: 'Cold Room',
        section: 'General' as InventorySection,
        kind: 'COLD_STORE' as const,
      },
      {
        name: 'Dry Store',
        section: 'Kitchen' as InventorySection,
        kind: 'DRY_STORE' as const,
      },
    ];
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
        description: 'Verified stock correction recorded through Inventory governance',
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
      ...locations.map((location, index) =>
        this.prisma.inventoryLocation.upsert({
          where: {
            businessId_outletId_name: {
              businessId,
              outletId,
              name: location.name,
            },
          },
          create: {
            businessId,
            outletId,
            scope: 'OUTLET',
            name: location.name,
            section: location.section,
            kind: location.kind,
            sortOrder: index,
          },
          update: {
            outletId,
            scope: 'OUTLET',
            section: location.section,
            kind: location.kind,
            isActive: true,
            isTrashed: false,
            trashedAt: null,
          },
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

    await this.prisma.inventoryStockActionReason.updateMany({
      where: {
        businessId,
        actionType: { in: ['PURCHASE', 'RETURN_TO_SUPPLIER'] },
      },
      data: { isActive: false },
    });

    return {
      message: 'Inventory defaults ensured',
      categories: await this.categories(businessId),
      itemTypes: await this.itemTypes(businessId),
      locations: await this.locations(businessId, outletId),
      units: await this.units(businessId),
      stockActionReasons: await this.stockActionReasons(businessId),
    };
  }

  categories(businessId: string) {
    return this.prisma.inventoryCategory.findMany({
      where: { businessId, isTrashed: false },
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
      where: { businessId, isTrashed: false },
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

  // INV_E2C_R3A_R2B_R1_R2_OUTLET_BOUND_LOCATION_SETUP
  async locations(businessId: string, selectedOutletId?: string | null) {
    const rows = await this.prisma.inventoryLocation.findMany({
      where: { businessId, isTrashed: false },
      orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }],
    });
    if (!selectedOutletId) return rows;

    return rows.filter(
      (row) =>
        row.outletId === selectedOutletId ||
        (!row.outletId && this.isSystemHoldingLocation(row)),
    );
  }

  private async resolveOperationalLocationOutletId(
    businessId: string,
    selectedOutletId?: string | null,
  ) {
    const requested = String(selectedOutletId || '').trim();
    if (requested) {
      const outlet = await this.prisma.outlet.findFirst({
        where: {
          id: requested,
          businessId,
          status: 'ACTIVE',
        },
        select: { id: true },
      });
      if (!outlet) {
        throw new BadRequestException({
          code: 'INVENTORY_LOCATION_OUTLET_INVALID',
          message:
            'The selected outlet is unavailable for Inventory store creation.',
          outletId: requested,
        });
      }
      return outlet.id;
    }

    const activeOutlets = await this.prisma.outlet.findMany({
      where: { businessId, status: 'ACTIVE' },
      select: { id: true },
      orderBy: [{ isDefault: 'desc' }, { sortOrder: 'asc' }, { id: 'asc' }],
      take: 2,
    });
    if (activeOutlets.length === 1) {
      return activeOutlets[0].id;
    }

    throw new BadRequestException({
      code: 'INVENTORY_LOCATION_OUTLET_CONTEXT_REQUIRED',
      message:
        'Choose an active outlet before creating an operational Inventory store.',
      activeOutletCount: activeOutlets.length,
    });
  }

  private async resolveSelectedInventoryOutletId(
    businessId: string,
    selectedOutletId?: string | null,
  ) {
    const requested = String(selectedOutletId || '').trim();
    if (requested) {
      const outlet = await this.prisma.outlet.findFirst({
        where: { id: requested, businessId, status: 'ACTIVE' },
        select: { id: true },
      });
      if (!outlet) {
        throw new BadRequestException({
          code: 'INVENTORY_OUTLET_CONTEXT_INVALID',
          message: 'The selected Inventory outlet is unavailable for this business.',
          outletId: requested,
        });
      }
      return outlet.id;
    }

    const outlets = await this.prisma.outlet.findMany({
      where: { businessId, status: 'ACTIVE' },
      select: { id: true },
      orderBy: [{ isDefault: 'desc' }, { sortOrder: 'asc' }, { id: 'asc' }],
      take: 2,
    });
    if (outlets.length === 1) return outlets[0].id;

    throw new BadRequestException({
      code: 'INVENTORY_OUTLET_CONTEXT_REQUIRED',
      message:
        'Choose an active outlet before reading or changing operational Inventory state.',
      activeOutletCount: outlets.length,
    });
  }

  private outletLocationFilter(outletId: string) {
    return {
      location: {
        is: {
          outletId,
          isActive: true,
          isTrashed: false,
        },
      },
    } as const;
  }

  async createLocation(
    businessId: string,
    dto: CreateManagedSettingDto,
    selectedOutletId?: string | null,
  ) {
    const outletId = await this.resolveOperationalLocationOutletId(
      businessId,
      selectedOutletId,
    );
    return this.prisma.inventoryLocation.create({
      data: {
        businessId,
        outletId,
        scope: 'OUTLET',
        name: dto.name.trim(),
        section: dto.section,
        description: dto.description?.trim() || null,
        sortOrder: dto.sortOrder || 0,
      },
    });
  }

  async updateLocation(
    businessId: string,
    id: string,
    dto: UpdateManagedSettingDto,
    selectedOutletId?: string | null,
  ) {
    const outletId = await this.resolveSelectedInventoryOutletId(
      businessId,
      selectedOutletId,
    );
    // LANE_C_MO_V101_LOCATION_MUTATION_OUTLET_BOUNDARY
    const result = await this.prisma.inventoryLocation.updateMany({
      where: { id, businessId, outletId },
      data: dto,
    });
    if (result.count !== 1) {
      throw new ForbiddenException({
        code: 'INVENTORY_LOCATION_OUTLET_MISMATCH',
        message:
          'The Inventory store does not belong to the active outlet.',
        outletId,
        locationId: id,
      });
    }
    return this.prisma.inventoryLocation.findUnique({ where: { id } });
  }

  units(businessId: string) {
    return this.prisma.inventoryUnit.findMany({
      where: { businessId, isTrashed: false },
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
    const current = await this.prisma.inventoryUnit.findFirst({
      where: { id, businessId },
    });
    if (!current) {
      throw new NotFoundException('Inventory unit not found');
    }

    if (this.isProtectedPhysicalUnit(current)) {
      throw new ConflictException({
        code: 'INVENTORY_SYSTEM_UNIT_PROTECTED',
        message:
          'System physical units are read-only. Their identity and availability cannot be changed.',
      });
    }

    if (
      dto.value !== undefined &&
      dto.value.trim().toLowerCase() !== current.value.trim().toLowerCase()
    ) {
      throw new ConflictException({
        code: 'INVENTORY_UNIT_CODE_FROZEN',
        message:
          'Unit code / symbol is frozen after creation. Create a new unit if a different identity is required.',
      });
    }

    if (dto.isActive === false && current.isActive) {
      const lifecycle = await this.unitLifecycle(businessId, id);
      if (!lifecycle.canDeactivate) {
        throw new ConflictException({
          code: 'INVENTORY_UNIT_DEACTIVATION_BLOCKED',
          message:
            'This unit is still used by active Inventory item or conversion configuration. Retire or reconfigure those dependencies first.',
          currentDependencies: lifecycle.currentDependencies,
        });
      }
    }

    try {
      const updated = await this.prisma.inventoryUnit.updateMany({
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
      where: {
        businessId,
        isTrashed: false,
        actionType: { notIn: ['PURCHASE', 'RETURN_TO_SUPPLIER'] },
      },
      orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }],
    });
  }

  createStockActionReason(businessId: string, dto: CreateManagedSettingDto) {
    if (!dto.actionType) {
      throw new BadRequestException('Action type is required');
    }
    if (['PURCHASE', 'RETURN_TO_SUPPLIER'].includes(dto.actionType)) {
      throw new ConflictException(
        'Purchase and Supplier Return reasons are owned by Procurement. Inventory reasons are limited to physical stock controls.',
      );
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

  async updateStockActionReason(
    businessId: string,
    id: string,
    dto: UpdateManagedSettingDto,
  ) {
    if (
      dto.actionType &&
      ['PURCHASE', 'RETURN_TO_SUPPLIER'].includes(dto.actionType)
    ) {
      throw new ConflictException(
        'Purchase and Supplier Return reasons are owned by Procurement.',
      );
    }

    if (dto.actionType !== undefined) {
      const current = await this.prisma.inventoryStockActionReason.findFirst({
        where: { id, businessId },
      });
      if (!current) {
        throw new NotFoundException('Inventory stock action reason not found');
      }

      if (dto.actionType !== current.actionType) {
        const lifecycle = await this.stockActionReasonLifecycle(businessId, id);
        const usageCount =
          Number(lifecycle.usage.movements || 0) +
          Number(lifecycle.usage.documentLines || 0);

        if (usageCount > 0) {
          throw new ConflictException({
            code: 'INVENTORY_REASON_ACTION_TYPE_HISTORY_LOCKED',
            message:
              'Action type cannot be changed after this reason has operational history. Create a new reason and deactivate the old one instead.',
            usage: lifecycle.usage,
          });
        }
      }
    }

    return this.prisma.inventoryStockActionReason.updateMany({
      where: { id, businessId },
      data: dto,
    });
  }

  async categoryLifecycle(businessId: string, id: string) {
    const category = await this.prisma.inventoryCategory.findFirst({
      where: { id, businessId },
    });
    if (!category) throw new NotFoundException('Inventory category not found');
    const itemCount = await this.prisma.inventoryItem.count({
      where: { businessId, categoryId: id },
    });
    return {
      id,
      isTrashed: category.isTrashed,
      canTrash: itemCount === 0 && !category.isTrashed,
      canRestore: category.isTrashed,
      canDelete: category.isTrashed && itemCount === 0,
      usage: { items: itemCount },
      alternative: itemCount === 0 ? null : 'Deactivate this category instead.',
    };
  }

  async trashCategory(businessId: string, id: string) {
    const lifecycle = await this.categoryLifecycle(businessId, id);
    if (!lifecycle.canTrash) {
      throw new ConflictException({
        code: 'INVENTORY_CATEGORY_TRASH_BLOCKED',
        message: 'Referenced categories cannot be moved to Trash. Deactivate the category instead.',
        usage: lifecycle.usage,
      });
    }
    return this.prisma.inventoryCategory.update({
      where: { id },
      data: { isTrashed: true, trashedAt: new Date(), isActive: false },
    });
  }

  async restoreCategory(businessId: string, id: string) {
    const lifecycle = await this.categoryLifecycle(businessId, id);
    if (!lifecycle.isTrashed) throw new ConflictException('Category is not in Trash.');
    return this.prisma.inventoryCategory.update({
      where: { id },
      data: { isTrashed: false, trashedAt: null, isActive: true },
    });
  }

  async deleteCategory(businessId: string, id: string) {
    const lifecycle = await this.categoryLifecycle(businessId, id);
    if (!lifecycle.canDelete) {
      throw new ConflictException({
        code: 'INVENTORY_CATEGORY_DELETE_BLOCKED',
        message:
          'Category can be permanently deleted only from Trash and only when no Inventory item references it.',
        usage: lifecycle.usage,
      });
    }
    return this.prisma.inventoryCategory.delete({ where: { id } });
  }

  async itemTypeLifecycle(businessId: string, id: string) {
    const itemType = await this.prisma.inventoryItemType.findFirst({
      where: { id, businessId },
    });
    if (!itemType) throw new NotFoundException('Inventory item type not found');
    const itemCount = await this.prisma.inventoryItem.count({
      where: { businessId, itemTypeId: id },
    });
    return {
      id,
      isTrashed: itemType.isTrashed,
      canTrash: itemCount === 0 && !itemType.isTrashed,
      canRestore: itemType.isTrashed,
      canDelete: itemType.isTrashed && itemCount === 0,
      usage: { items: itemCount },
      alternative: itemCount === 0 ? null : 'Deactivate this item type instead.',
    };
  }

  async trashItemType(businessId: string, id: string) {
    const lifecycle = await this.itemTypeLifecycle(businessId, id);
    if (!lifecycle.canTrash) {
      throw new ConflictException({
        code: 'INVENTORY_ITEM_TYPE_TRASH_BLOCKED',
        message: 'Referenced item types cannot be moved to Trash. Deactivate the item type instead.',
        usage: lifecycle.usage,
      });
    }
    return this.prisma.inventoryItemType.update({
      where: { id },
      data: { isTrashed: true, trashedAt: new Date(), isActive: false },
    });
  }

  async restoreItemType(businessId: string, id: string) {
    const lifecycle = await this.itemTypeLifecycle(businessId, id);
    if (!lifecycle.isTrashed) throw new ConflictException('Item type is not in Trash.');
    return this.prisma.inventoryItemType.update({
      where: { id },
      data: { isTrashed: false, trashedAt: null, isActive: true },
    });
  }

  async deleteItemType(businessId: string, id: string) {
    const lifecycle = await this.itemTypeLifecycle(businessId, id);
    if (!lifecycle.canDelete) {
      throw new ConflictException({
        code: 'INVENTORY_ITEM_TYPE_DELETE_BLOCKED',
        message:
          'Item type can be permanently deleted only from Trash and only when no Inventory item references it.',
        usage: lifecycle.usage,
      });
    }
    return this.prisma.inventoryItemType.delete({ where: { id } });
  }

  async stockActionReasonLifecycle(businessId: string, id: string) {
    const reason = await this.prisma.inventoryStockActionReason.findFirst({
      where: { id, businessId },
    });
    if (!reason) {
      throw new NotFoundException('Inventory stock action reason not found');
    }
    const [movements, documentLines] = await Promise.all([
      this.prisma.inventoryStockMovement.count({
        where: { businessId, reasonId: id },
      }),
      this.prisma.inventoryStockDocumentLine.count({
        where: { businessId, reasonId: id },
      }),
    ]);
    const usageCount = movements + documentLines;
    return {
      id,
      isTrashed: reason.isTrashed,
      canTrash: usageCount === 0 && !reason.isTrashed,
      canRestore: reason.isTrashed,
      canDelete: reason.isTrashed && usageCount === 0,
      usage: { movements, documentLines },
      alternative: usageCount === 0 ? null : 'Deactivate this reason instead.',
    };
  }

  async trashStockActionReason(businessId: string, id: string) {
    const lifecycle = await this.stockActionReasonLifecycle(businessId, id);
    if (!lifecycle.canTrash) {
      throw new ConflictException({
        code: 'INVENTORY_REASON_TRASH_BLOCKED',
        message: 'Reasons with operational history cannot be moved to Trash. Deactivate the reason instead.',
        usage: lifecycle.usage,
      });
    }
    return this.prisma.inventoryStockActionReason.update({
      where: { id },
      data: { isTrashed: true, trashedAt: new Date(), isActive: false },
    });
  }

  async restoreStockActionReason(businessId: string, id: string) {
    const lifecycle = await this.stockActionReasonLifecycle(businessId, id);
    if (!lifecycle.isTrashed) throw new ConflictException('Reason is not in Trash.');
    return this.prisma.inventoryStockActionReason.update({
      where: { id },
      data: { isTrashed: false, trashedAt: null, isActive: true },
    });
  }

  async deleteStockActionReason(businessId: string, id: string) {
    const lifecycle = await this.stockActionReasonLifecycle(businessId, id);
    if (!lifecycle.canDelete) {
      throw new ConflictException({
        code: 'INVENTORY_REASON_DELETE_BLOCKED',
        message:
          'Stock action reason can be permanently deleted only from Trash and only when it has no operational history.',
        usage: lifecycle.usage,
      });
    }
    return this.prisma.inventoryStockActionReason.delete({ where: { id } });
  }

  private isProtectedPhysicalUnit(unit: {
    value?: string | null;
    dimension?: string | null;
  }) {
    const dimension = String(unit.dimension || '').toUpperCase();
    if (['MASS', 'VOLUME', 'LENGTH'].includes(dimension)) return true;
    return [
      'kg',
      'kilogram',
      'kilograms',
      'g',
      'gram',
      'grams',
      'mg',
      'milligram',
      'milligrams',
      'liter',
      'liters',
      'litre',
      'litres',
      'l',
      'ml',
      'milliliter',
      'milliliters',
      'millilitre',
      'millilitres',
      'm',
      'meter',
      'meters',
      'metre',
      'metres',
      'cm',
      'centimeter',
      'centimeters',
      'centimetre',
      'centimetres',
      'mm',
      'millimeter',
      'millimeters',
      'millimetre',
      'millimetres',
    ].includes(String(unit.value || '').trim().toLowerCase());
  }

  async unitLifecycle(businessId: string, id: string) {
    const unit = await this.prisma.inventoryUnit.findFirst({
      where: { id, businessId },
    });
    if (!unit) throw new NotFoundException('Inventory unit not found');
    const [
      items,
      itemConversions,
      globalConversions,
      packProfiles,
      movements,
      documentLines,
      reservations,
      countLines,
      purchaseOrderLines,
      goodsReceiptLines,
      supplierReturnLines,
    ] = await Promise.all([
      this.prisma.inventoryItem.count({
        where: {
          businessId,
          OR: [
            { stockUnitId: id },
            { purchaseUnitId: id },
            { consumptionUnitId: id },
          ],
        },
      }),
      this.prisma.inventoryItemUnitConversion.count({
        where: { businessId, OR: [{ fromUnitId: id }, { toUnitId: id }] },
      }),
      this.prisma.inventoryUnitConversion.count({
        where: { businessId, OR: [{ fromUnitId: id }, { toUnitId: id }] },
      }),
      this.prisma.inventoryPackConversionProfile.count({
        where: { businessId, OR: [{ fromUnitId: id }, { toUnitId: id }] },
      }),
      this.prisma.inventoryStockMovement.count({
        where: { businessId, OR: [{ sourceUnitId: id }, { stockUnitId: id }] },
      }),
      this.prisma.inventoryStockDocumentLine.count({
        where: { businessId, OR: [{ sourceUnitId: id }, { stockUnitId: id }] },
      }),
      this.prisma.inventoryStockReservation.count({
        where: { businessId, unitId: id },
      }),
      this.prisma.inventoryStockCountLine.count({
        where: { businessId, unitId: id },
      }),
      this.prisma.procurementPurchaseOrderLine.count({
        where: { sourceUnitId: id, purchaseOrder: { businessId } },
      }),
      this.prisma.procurementGoodsReceiptLine.count({
        where: { sourceUnitId: id, goodsReceipt: { businessId } },
      }),
      this.prisma.procurementSupplierReturnLine.count({
        where: { sourceUnitId: id, supplierReturn: { businessId } },
      }),
    ]);
    const [activeItems, activeItemConversions, activeGlobalConversions, activePackProfiles] =
      await Promise.all([
        this.prisma.inventoryItem.count({
          where: {
            businessId,
            isTrashed: false,
            isActive: true,
            OR: [
              { stockUnitId: id },
              { purchaseUnitId: id },
              { consumptionUnitId: id },
            ],
          },
        }),
        this.prisma.inventoryItemUnitConversion.count({
          where: {
            businessId,
            isActive: true,
            OR: [{ fromUnitId: id }, { toUnitId: id }],
          },
        }),
        this.prisma.inventoryUnitConversion.count({
          where: {
            businessId,
            isActive: true,
            OR: [{ fromUnitId: id }, { toUnitId: id }],
          },
        }),
        this.prisma.inventoryPackConversionProfile.count({
          where: {
            businessId,
            isTrashed: false,
            isActive: true,
            OR: [{ fromUnitId: id }, { toUnitId: id }],
          },
        }),
      ]);

    const protectedSystemUnit = this.isProtectedPhysicalUnit(unit);
    const currentDependencies = {
      activeItems,
      activeItemConversions,
      activeGlobalConversions,
      activePackProfiles,
    };
    const currentDependencyCount = Object.values(currentDependencies).reduce(
      (sum, value) => sum + value,
      0,
    );
    const usage = {
      items,
      itemConversions,
      globalConversions,
      packProfiles,
      movements,
      documentLines,
      reservations,
      countLines,
      purchaseOrderLines,
      goodsReceiptLines,
      supplierReturnLines,
    };
    const usageCount = Object.values(usage).reduce((sum, value) => sum + value, 0);
    return {
      id,
      protectedSystemUnit,
      isTrashed: unit.isTrashed,
      canTrash: !protectedSystemUnit && usageCount === 0 && !unit.isTrashed,
      canRestore: !protectedSystemUnit && unit.isTrashed,
      canDelete: !protectedSystemUnit && unit.isTrashed && usageCount === 0,
      canDeactivate:
        !protectedSystemUnit && currentDependencyCount === 0,
      currentDependencies,
      currentDependencyCount,
      usage,
      usageCount,
      alternative:
        protectedSystemUnit
          ? 'System measurement units are permanently read-only.'
          : usageCount
            ? 'Deactivate this custom unit instead.'
            : null,
    };
  }

  async trashUnit(businessId: string, id: string) {
    const lifecycle = await this.unitLifecycle(businessId, id);
    if (!lifecycle.canTrash) {
      throw new ConflictException({
        code: 'INVENTORY_UNIT_TRASH_BLOCKED',
        message: lifecycle.protectedSystemUnit
          ? 'System measurement units are permanently read-only.'
          : 'Referenced custom units cannot be moved to Trash. Deactivate the unit after removing active dependencies instead.',
        usage: lifecycle.usage,
      });
    }
    return this.prisma.inventoryUnit.update({
      where: { id },
      data: { isTrashed: true, trashedAt: new Date(), isActive: false },
    });
  }

  async restoreUnit(businessId: string, id: string) {
    const lifecycle = await this.unitLifecycle(businessId, id);
    if (lifecycle.protectedSystemUnit) throw new ConflictException('System units are not trashable.');
    if (!lifecycle.isTrashed) throw new ConflictException('Unit is not in Trash.');
    return this.prisma.inventoryUnit.update({
      where: { id },
      data: { isTrashed: false, trashedAt: null, isActive: true },
    });
  }

  async deleteUnit(businessId: string, id: string) {
    const lifecycle = await this.unitLifecycle(businessId, id);
    if (!lifecycle.canDelete) {
      throw new ConflictException({
        code: lifecycle.protectedSystemUnit
          ? 'INVENTORY_SYSTEM_UNIT_PROTECTED'
          : 'INVENTORY_UNIT_DELETE_BLOCKED',
        message: lifecycle.protectedSystemUnit
          ? 'System physical units are protected and cannot be deleted.'
          : 'Custom unit is referenced by Inventory or Procurement history. Deactivate it instead.',
        usage: lifecycle.usage,
      });
    }
    return this.prisma.inventoryUnit.delete({ where: { id } });
  }

  suppliers(businessId: string) {
    return this.prisma.inventorySupplier.findMany({
      where: { businessId },
      orderBy: { name: 'asc' },
    });
  }

  async masterDataTrash(businessId: string) {
    const [categories, itemTypes, units, reasons] = await Promise.all([
      this.prisma.inventoryCategory.findMany({
        where: { businessId, isTrashed: true },
        orderBy: [{ trashedAt: 'desc' }, { name: 'asc' }],
      }),
      this.prisma.inventoryItemType.findMany({
        where: { businessId, isTrashed: true },
        orderBy: [{ trashedAt: 'desc' }, { name: 'asc' }],
      }),
      this.prisma.inventoryUnit.findMany({
        where: { businessId, isTrashed: true },
        orderBy: [{ trashedAt: 'desc' }, { name: 'asc' }],
      }),
      this.prisma.inventoryStockActionReason.findMany({
        where: { businessId, isTrashed: true },
        orderBy: [{ trashedAt: 'desc' }, { name: 'asc' }],
      }),
    ]);

    return { categories, itemTypes, units, reasons };
  }

  async supplierOverview(
    businessId: string,
    selectedOutletId: string,
  ) {
    const outletId = await this.resolveSelectedInventoryOutletId(
      businessId,
      selectedOutletId,
    );
    const suppliers = await this.prisma.inventorySupplier.findMany({
      where: { businessId },
      orderBy: [{ name: 'asc' }, { id: 'asc' }],
    });
    if (suppliers.length === 0) return [];

    const supplierIds = suppliers.map((supplier) => supplier.id);
    const linkedItems = await this.prisma.inventoryItem.findMany({
      where: {
        businessId,
        isTrashed: false,
        supplierId: { in: supplierIds },
        outletSettings: {
          some: { businessId, outletId, isActive: true },
        },
      },
      select: {
        id: true,
        supplierId: true,
        batchTracking: true,
      },
    });

    const linkedItemIds = linkedItems.map((item) => item.id);
    const [balances, supplierBatches, lastMovements] = await Promise.all([
      linkedItemIds.length
        ? this.prisma.inventoryStockBalance.findMany({
            where: {
              businessId,
              itemId: { in: linkedItemIds },
              location: {
                is: {
                  businessId,
                  outletId,
                  isActive: true,
                  isTrashed: false,
                },
              },
            },
            select: {
              itemId: true,
              quantityOnHand: true,
              averageUnitCost: true,
            },
          })
        : Promise.resolve([]),
      this.prisma.inventoryStockBatch.findMany({
        where: {
          businessId,
          quantityRemaining: { gt: 0 },
          location: {
            is: {
              businessId,
              outletId,
              isActive: true,
              isTrashed: false,
            },
          },
          OR: [
            { supplierId: { in: supplierIds } },
            { supplierId: null, item: { supplierId: { in: supplierIds } } },
          ],
        },
        select: {
          supplierId: true,
          quantityRemaining: true,
          unitCost: true,
          item: {
            select: {
              id: true,
              supplierId: true,
              batchTracking: true,
              outletSettings: {
                where: { businessId, outletId, isActive: true },
                select: { id: true },
              },
            },
          },
        },
      }),
      Promise.all(
        supplierIds.map((supplierId) =>
          this.prisma.inventoryStockMovement.findFirst({
            where: {
              businessId,
              item: { supplierId },
              location: { is: { outletId } },
            },
            orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
            select: { createdAt: true },
          }),
        ),
      ),
    ]);

    const linkedItemById = new Map(
      linkedItems.map((item) => [item.id, item]),
    );
    const itemMetrics = new Map<
      string,
      {
        itemIds: Set<string>;
        stockValue: Prisma.Decimal;
        incompleteCostItems: Set<string>;
        batchCount: number;
      }
    >();

    const metricsFor = (supplierId: string) => {
      const current = itemMetrics.get(supplierId);
      if (current) return current;
      const created = {
        itemIds: new Set<string>(),
        stockValue: new Prisma.Decimal(0),
        incompleteCostItems: new Set<string>(),
        batchCount: 0,
      };
      itemMetrics.set(supplierId, created);
      return created;
    };

    for (const item of linkedItems) {
      if (!item.supplierId) continue;
      metricsFor(item.supplierId).itemIds.add(item.id);
    }

    for (const balance of balances) {
      const item = linkedItemById.get(balance.itemId);
      if (!item?.supplierId || item.batchTracking) continue;
      const quantity = inventoryQuantity(balance.quantityOnHand);
      if (quantity.lte(0)) continue;
      const cost = inventoryUnitCost(balance.averageUnitCost);
      const metrics = metricsFor(item.supplierId);
      if (cost.gt(0)) {
        metrics.stockValue = metrics.stockValue.plus(
          inventoryTotalCost(quantity, cost),
        );
      } else {
        metrics.incompleteCostItems.add(item.id);
      }
    }

    for (const batch of supplierBatches) {
      if (batch.item.outletSettings.length === 0 || !batch.item.batchTracking) {
        continue;
      }
      const supplierId = batch.supplierId ?? batch.item.supplierId;
      if (!supplierId) continue;
      const metrics = metricsFor(supplierId);
      metrics.itemIds.add(batch.item.id);
      metrics.batchCount += 1;
      const quantity = inventoryQuantity(batch.quantityRemaining);
      const cost = inventoryUnitCost(batch.unitCost);
      if (quantity.gt(0) && cost.gt(0)) {
        metrics.stockValue = metrics.stockValue.plus(
          inventoryTotalCost(quantity, cost),
        );
      } else if (quantity.gt(0)) {
        metrics.incompleteCostItems.add(batch.item.id);
      }
    }

    return suppliers.map((supplier, index) => {
      const metrics = itemMetrics.get(supplier.id);
      return {
        ...supplier,
        itemCount: metrics?.itemIds.size ?? 0,
        batchCount: metrics?.batchCount ?? 0,
        stockValue: Number(metrics?.stockValue ?? 0),
        incompleteCostItems: metrics?.incompleteCostItems.size ?? 0,
        lastMovementAt: lastMovements[index]?.createdAt ?? null,
        outletId,
      };
    });
  }

  async createSupplier(_businessId: string, _dto: CreateSupplierDto) {
    throw new ConflictException(
      'Supplier master is managed in Procurement. Inventory may only reference the canonical Supplier identity.',
    );
  }

  updateSupplier(
    _businessId: string,
    _id: string,
    _dto: UpdateSupplierDto,
  ) {
    throw new ConflictException(
      'Supplier master is managed in Procurement. Update the Supplier from Procurement.',
    );
  }

  private cleanRegisterText(value: unknown) {
    return String(value ?? '').trim();
  }

  private inventoryItemRegisterInclude() {
    return {
      category: true,
      itemType: true,
      location: true,
      supplier: true,
    } satisfies Prisma.InventoryItemInclude;
  }

  private buildInventoryItemRegisterWhere(
    businessId: string,
    query: InventoryItemsRegisterQueryDto,
    isTrashed: boolean,
    outletId: string,
  ): Prisma.InventoryItemWhereInput {
    const search = this.cleanRegisterText(query.search);
    const where: Prisma.InventoryItemWhereInput = {
      businessId,
      isTrashed,
      outletSettings: {
        some: {
          businessId,
          outletId,
          isActive: true,
        },
      },
    };

    if (query.section && query.section !== 'All') {
      where.section = query.section;
    }
    if (query.categoryId) where.categoryId = query.categoryId;
    if (query.itemTypeId) where.itemTypeId = query.itemTypeId;
    if (query.locationId) {
      where.outletSettings = {
        some: {
          businessId,
          outletId,
          primaryLocationId: query.locationId,
          isActive: true,
        },
      };
    }
    if (query.supplierId) where.supplierId = query.supplierId;
    if (query.status === 'ACTIVE') {
      where.isActive = true;
    } else if (query.status === 'INACTIVE') {
      where.isActive = false;
    }

    const movementState = query.movementState ?? 'ALL';
    if (movementState === 'HAS_MOVEMENT') {
      where.stockMovements = { some: { location: { is: { outletId } } } };
    } else if (movementState === 'STOCK_IN') {
      where.stockMovements = {
        some: {
          actionType: { in: ['PURCHASE', 'OPENING_STOCK'] },
          location: { is: { outletId } },
        },
      };
    } else if (movementState === 'STOCK_OUT') {
      where.stockMovements = {
        some: {
          actionType: {
            in: ['CONSUMPTION', 'WASTAGE', 'RETURN_TO_SUPPLIER'],
          },
          location: { is: { outletId } },
        },
      };
    } else if (movementState === 'ADJUSTMENT') {
      where.stockMovements = {
        some: {
          actionType: { in: ['ADJUSTMENT', 'VALUATION_ADJUSTMENT'] },
          location: { is: { outletId } },
        },
      };
    }

    if (search) {
      where.OR = [
        { id: { contains: search, mode: 'insensitive' } },
        { name: { contains: search, mode: 'insensitive' } },
        { description: { contains: search, mode: 'insensitive' } },
        { unit: { contains: search, mode: 'insensitive' } },
        {
          category: {
            is: { name: { contains: search, mode: 'insensitive' } },
          },
        },
        {
          itemType: {
            is: { name: { contains: search, mode: 'insensitive' } },
          },
        },
        {
          outletSettings: {
            some: {
              outletId,
              isActive: true,
              primaryLocation: {
                is: { name: { contains: search, mode: 'insensitive' } },
              },
            },
          },
        },
        {
          supplier: {
            is: { name: { contains: search, mode: 'insensitive' } },
          },
        },
      ];
    }

    return where;
  }

  private buildInventoryItemRegisterOrderBy(
    sort: InventoryItemSort | undefined,
    isTrashed: boolean,
  ): Prisma.InventoryItemOrderByWithRelationInput[] {
    const selected = sort ?? (isTrashed ? 'UPDATED_DESC' : 'NAME_ASC');
    if (selected === 'NAME_DESC') {
      return [{ name: 'desc' }, { id: 'asc' }];
    }
    if (selected === 'SECTION_ASC') {
      return [
        { section: 'asc' },
        { sortOrder: 'asc' },
        { name: 'asc' },
        { id: 'asc' },
      ];
    }
    if (selected === 'STOCK_ASC') {
      return [{ currentStock: 'asc' }, { name: 'asc' }, { id: 'asc' }];
    }
    if (selected === 'STOCK_DESC') {
      return [{ currentStock: 'desc' }, { name: 'asc' }, { id: 'asc' }];
    }
    if (selected === 'VALUE_DESC') {
      return [{ costPrice: 'desc' }, { currentStock: 'desc' }, { id: 'asc' }];
    }
    if (selected === 'UPDATED_DESC') {
      return [{ updatedAt: 'desc' }, { name: 'asc' }, { id: 'asc' }];
    }
    if (selected === 'CREATED_DESC') {
      return [{ createdAt: 'desc' }, { name: 'asc' }, { id: 'asc' }];
    }
    return [{ name: 'asc' }, { id: 'asc' }];
  }

  private async inventoryReservationMap(
    businessId: string,
    itemIds: string[],
    outletId: string,
  ) {
    if (itemIds.length === 0) return new Map<string, number>();
    const reservations = await this.prisma.inventoryStockReservation.groupBy({
      by: ['inventoryItemId'],
      where: {
        businessId,
        inventoryItemId: { in: itemIds },
        status: 'DRAFT',
        location: { is: { outletId } },
      },
      _sum: { quantity: true },
    });
    return new Map(
      reservations.map((row) => [
        row.inventoryItemId,
        this.toNumber(row._sum.quantity),
      ]),
    );
  }

  // LANE_C_MO_V101_INVENTORY_REORDER_POLICY_OUTLET_SCOPE
  private async inventoryOutletReorderPointMap(
    businessId: string,
    itemIds: string[],
    outletId: string,
  ) {
    if (!itemIds.length) return new Map<string, number>();

    const settings = await this.prisma.inventoryItemOutletSetting.findMany({
      where: {
        businessId,
        outletId,
        itemId: { in: itemIds },
        isActive: true,
        primaryLocationId: { not: null },
      },
      select: { itemId: true, primaryLocationId: true },
    });
    if (!settings.length) return new Map<string, number>();

    const primaryLocationIds = Array.from(
      new Set(
        settings
          .map((row) => row.primaryLocationId)
          .filter((value): value is string => Boolean(value)),
      ),
    );
    if (!primaryLocationIds.length) return new Map<string, number>();

    const policies = await this.prisma.inventoryReorderPolicy.findMany({
      where: {
        businessId,
        itemId: { in: itemIds },
        locationId: { in: primaryLocationIds },
        isActive: true,
      },
      select: { itemId: true, locationId: true, reorderPoint: true },
    });
    const primaryByItem = new Map(
      settings.map((row) => [row.itemId, row.primaryLocationId] as const),
    );
    const reorderPointByItem = new Map<string, number>();
    for (const policy of policies) {
      if (primaryByItem.get(policy.itemId) !== policy.locationId) continue;
      reorderPointByItem.set(
        policy.itemId,
        this.toNumber(policy.reorderPoint),
      );
    }
    return reorderPointByItem;
  }

  private async applyInventoryItemStockState(
    businessId: string,
    where: Prisma.InventoryItemWhereInput,
    stockState: InventoryItemStockFilter | undefined,
    outletId: string,
  ) {
    const selected = stockState ?? 'ALL';
    if (selected === 'ALL') return where;

    const candidates = await this.prisma.inventoryItem.findMany({
      where,
      select: { id: true },
    });
    const candidateIds = candidates.map((item) => item.id);
    const reorderPointByItem = await this.inventoryOutletReorderPointMap(
      businessId,
      candidateIds,
      outletId,
    );
    const balances = candidateIds.length
      ? await this.prisma.inventoryStockBalance.findMany({
          where: {
            businessId,
            itemId: { in: candidateIds },
            location: { is: { outletId } },
          },
          select: {
            itemId: true,
            quantityOnHand: true,
            quantityReserved: true,
          },
        })
      : [];
    const availableByItem = new Map<string, number>();
    for (const row of balances) {
      availableByItem.set(
        row.itemId,
        (availableByItem.get(row.itemId) || 0) +
          Math.max(
            this.toNumber(row.quantityOnHand) -
              this.toNumber(row.quantityReserved),
            0,
          ),
      );
    }

    const expiryCutoff = new Date();
    expiryCutoff.setDate(expiryCutoff.getDate() + 30);
    const expiryRows =
      selected === 'EXPIRY' || selected === 'ATTENTION'
        ? await this.prisma.inventoryStockBatch.findMany({
            where: {
              businessId,
              itemId: { in: candidateIds },
              quantityRemaining: { gt: 0 },
              location: { is: { outletId } },
              OR: [
                { expiryDate: { not: null, lte: expiryCutoff } },
                {
                  expiryDate: null,
                  item: { is: { expiryTracking: true } },
                },
              ],
            },
            select: { itemId: true },
            distinct: ['itemId'],
          })
        : [];
    const expiryIds = new Set(expiryRows.map((row) => row.itemId));

    const matchingIds = candidates
      .filter((item) => {
        const available = availableByItem.get(item.id) || 0;
        const lowLimit = reorderPointByItem.get(item.id) ?? 0;
        const low = available > 0 && lowLimit > 0 && available <= lowLimit;
        const out = available <= 0;
        const expiry = expiryIds.has(item.id);
        if (selected === 'LOW_STOCK') return low;
        if (selected === 'OUT_OF_STOCK') return out;
        if (selected === 'EXPIRY') return expiry;
        if (selected === 'ATTENTION') return low || out || expiry;
        return available > 0 && !low;
      })
      .map((item) => item.id);

    return {
      AND: [where, { id: { in: matchingIds } }],
    } satisfies Prisma.InventoryItemWhereInput;
  }

  private async inventoryItemRegisterTotals(
    businessId: string,
    outletId: string,
  ) {
    const rows = await this.prisma.inventoryItem.findMany({
      where: {
        businessId,
        isTrashed: false,
        outletSettings: {
          some: {
            businessId,
            outletId,
            isActive: true,
          },
        },
      },
      select: {
        id: true,
        section: true,
        isActive: true,
      },
    });
    const reorderPointByItem = await this.inventoryOutletReorderPointMap(
      businessId,
      rows.map((item) => item.id),
      outletId,
    );
    const balances = rows.length
      ? await this.prisma.inventoryStockBalance.findMany({
          where: {
            businessId,
            itemId: { in: rows.map((item) => item.id) },
            location: { is: { outletId } },
          },
          select: {
            itemId: true,
            quantityOnHand: true,
            quantityReserved: true,
          },
        })
      : [];
    const availableByItem = new Map<string, number>();
    for (const row of balances) {
      availableByItem.set(
        row.itemId,
        (availableByItem.get(row.itemId) || 0) +
          Math.max(
            this.toNumber(row.quantityOnHand) -
              this.toNumber(row.quantityReserved),
            0,
          ),
      );
    }

    let lowStockItems = 0;
    let outOfStockItems = 0;
    for (const item of rows) {
      const available = availableByItem.get(item.id) || 0;
      const lowLimit = reorderPointByItem.get(item.id) ?? 0;
      if (available <= 0) outOfStockItems += 1;
      else if (lowLimit > 0 && available <= lowLimit) lowStockItems += 1;
    }
    const trashedItems = await this.prisma.inventoryItem.count({
      where: {
        businessId,
        isTrashed: true,
        outletSettings: {
          some: {
            businessId,
            outletId,
            isActive: true,
          },
        },
      },
    });
    return {
      totalItems: rows.length,
      activeItems: rows.filter((item) => item.isActive).length,
      kitchenItems: rows.filter((item) => item.isActive && item.section === 'Kitchen').length,
      barItems: rows.filter((item) => item.isActive && item.section === 'Bar').length,
      storeItems: rows.filter((item) => item.isActive && item.section === 'Store').length,
      generalItems: rows.filter((item) => item.isActive && item.section === 'General').length,
      lowStockItems,
      outOfStockItems,
      trashedItems,
    };
  }

  private async hydrateInventoryRegisterRows(
    businessId: string,
    items: Array<Record<string, any>>,
    outletId: string,
  ) {
    const itemIds = items.map((item) => item.id);
    const reorderPointByItem = await this.inventoryOutletReorderPointMap(
      businessId,
      itemIds,
      outletId,
    );
    const [reservationMap, balanceRows, registerBatchRows, outletSettings] =
      await Promise.all([
        this.inventoryReservationMap(businessId, itemIds, outletId),
        itemIds.length
          ? this.prisma.inventoryStockBalance.findMany({
              where: {
                businessId,
                itemId: { in: itemIds },
                location: { is: { outletId } },
              },
              include: {
                location: {
                  select: {
                    id: true,
                    name: true,
                    code: true,
                    outletId: true,
                    kind: true,
                    scope: true,
                    section: true,
                  },
                },
              },
            })
          : Promise.resolve([]),
        itemIds.length
          ? this.prisma.inventoryStockBatch.findMany({
              where: {
                businessId,
                itemId: { in: itemIds },
                quantityRemaining: { gt: 0 },
                location: { is: { outletId } },
              },
              select: {
                itemId: true,
                locationId: true,
                quantityRemaining: true,
                unitCost: true,
                expiryDate: true,
              },
            })
          : Promise.resolve([]),
        itemIds.length
          ? this.prisma.inventoryItemOutletSetting.findMany({
              where: {
                businessId,
                outletId,
                itemId: { in: itemIds },
                isActive: true,
              },
              include: { primaryLocation: true },
            })
          : Promise.resolve([]),
      ]);

    const settingByItem = new Map(
      outletSettings.map((row) => [row.itemId, row] as const),
    );
    const balancesByItem = new Map<string, typeof balanceRows>();
    for (const balance of balanceRows) {
      const rows = balancesByItem.get(balance.itemId) || [];
      rows.push(balance);
      balancesByItem.set(balance.itemId, rows);
    }

    const batchesByItem = new Map<string, typeof registerBatchRows>();
    for (const batch of registerBatchRows) {
      const rows = batchesByItem.get(batch.itemId) || [];
      rows.push(batch);
      batchesByItem.set(batch.itemId, rows);
    }

    const physicalByItem = new Map<string, number>();
    for (const item of items) {
      const itemBalances = balancesByItem.get(item.id) || [];
      physicalByItem.set(
        item.id,
        itemBalances.reduce(
          (sum, row) => sum + this.toNumber(row.quantityOnHand),
          0,
        ),
      );
    }

    const registerValuation = calculateCanonicalInventoryStockValue(
      items.map((item) => ({
        id: item.id,
        batchTracking: item.batchTracking,
        currentStock: physicalByItem.get(item.id) || 0,
        costPrice: item.costPrice,
      })),
      registerBatchRows,
    );
    const incompleteValuationIds = new Set(
      registerValuation.incompleteItemIds,
    );

    return items.map((item) => {
      const setting = settingByItem.get(item.id) || null;
      const operationalPrimaryId = setting?.primaryLocationId || null;
      const itemBalances = balancesByItem.get(item.id) || [];
      const balancePhysical = itemBalances.reduce(
        (sum, row) => sum + this.toNumber(row.quantityOnHand),
        0,
      );
      const balanceReserved = itemBalances.reduce(
        (sum, row) => sum + this.toNumber(row.quantityReserved),
        0,
      );
      const draftReservationStock = reservationMap.get(item.id) ?? 0;
      const reservedStock = itemBalances.length
        ? balanceReserved
        : draftReservationStock;
      const authoritativePhysical = balancePhysical;
      const primaryBalance = operationalPrimaryId
        ? itemBalances.find((row) => row.locationId === operationalPrimaryId) ||
          null
        : null;
      const primaryOnHand = primaryBalance
        ? this.toNumber(primaryBalance.quantityOnHand)
        : 0;
      const primaryReserved = primaryBalance
        ? this.toNumber(primaryBalance.quantityReserved)
        : 0;
      const primaryAvailable = Math.max(primaryOnHand - primaryReserved, 0);
      const otherStoresAvailable = itemBalances
        .filter((row) => row.locationId !== operationalPrimaryId)
        .reduce(
          (sum, row) =>
            sum +
            Math.max(
              this.toNumber(row.quantityOnHand) -
                this.toNumber(row.quantityReserved),
              0,
            ),
          0,
        );

      const itemBatches = batchesByItem.get(item.id) || [];
      const trackedOutbound = Boolean(item.batchTracking || item.expiryTracking);
      let usablePhysicalStock = trackedOutbound ? 0 : authoritativePhysical;
      let expiredStock = 0;
      let missingExpiryStock = 0;

      if (trackedOutbound) {
        for (const batch of itemBatches) {
          const state = this.inventoryBatchOperationalState({
            quantityRemaining: batch.quantityRemaining,
            expiryDate: batch.expiryDate,
            item: { expiryTracking: item.expiryTracking },
          });
          const quantity = this.toNumber(batch.quantityRemaining);
          if (state === 'USABLE' || state === 'EXPIRING') {
            usablePhysicalStock += quantity;
          } else if (state === 'EXPIRED') {
            expiredStock += quantity;
          } else if (state === 'MISSING_EXPIRY') {
            missingExpiryStock += quantity;
          }
        }
      }

      usablePhysicalStock = Math.min(
        Math.max(usablePhysicalStock, 0),
        Math.max(authoritativePhysical, 0),
      );
      const usableAvailableStock = Math.max(
        usablePhysicalStock - reservedStock,
        0,
      );
      const stockValue = registerValuation.itemValues.get(item.id);

      return {
        ...item,
        name: String(item.name ?? ''),
        locationId: operationalPrimaryId,
        location: setting?.primaryLocation || null,
        currentStock: authoritativePhysical,
        lowStockLimit: reorderPointByItem.get(item.id) ?? 0,
        businessDefaultLowStockLimit: this.toNumber(item.lowStockLimit),
        businessProjectedStock: this.toNumber(item.currentStock),
        reservedStock,
        availableStock: Math.max(authoritativePhysical - reservedStock, 0),
        usableStock: usablePhysicalStock,
        usableAvailableStock,
        expiredStock,
        missingExpiryStock,
        stockValue:
          stockValue === null || stockValue === undefined
            ? null
            : Number(stockValue),
        valuationIncomplete: incompleteValuationIds.has(item.id),
        hasStoreBalances: itemBalances.length > 0,
        projectionPhysical: this.toNumber(item.currentStock),
        balancePhysical,
        balanceReserved,
        draftReservationStock,
        reservationDrift: draftReservationStock - balanceReserved,
        primaryStoreStock: primaryBalance
          ? {
              locationId: primaryBalance.locationId,
              locationName: primaryBalance.location.name,
              locationCode: primaryBalance.location.code,
              outletId: primaryBalance.location.outletId,
              kind: primaryBalance.location.kind,
              physical: primaryOnHand,
              reserved: primaryReserved,
              available: primaryAvailable,
              averageUnitCost: this.toNumber(primaryBalance.averageUnitCost),
            }
          : null,
        otherStoresAvailable,
        selectedOutletId: outletId,
      };
    });
  }

  async itemsRegister(
    businessId: string,
    query: InventoryItemsRegisterQueryDto = {},
    isTrashed = false,
    selectedOutletId?: string | null,
  ) {
    const outletId = await this.resolveSelectedInventoryOutletId(
      businessId,
      selectedOutletId,
    );
    const baseWhere = this.buildInventoryItemRegisterWhere(
      businessId,
      query,
      isTrashed,
      outletId,
    );
    const where = await this.applyInventoryItemStockState(
      businessId,
      baseWhere,
      query.stockState,
      outletId,
    );
    const parsed = parsePagination(query, {
      defaultPageSize: 25,
      maxPageSize: 250,
    });
    const [filteredTotal, totals] = await Promise.all([
      this.prisma.inventoryItem.count({ where }),
      this.inventoryItemRegisterTotals(businessId, outletId),
    ]);
    const resolved = resolvePaginationForTotal(parsed, filteredTotal, {
      emptyTotalPages: 0,
    });
    const outletSorted =
      query.sort === 'STOCK_ASC' ||
      query.sort === 'STOCK_DESC' ||
      query.sort === 'VALUE_DESC';

    const rawItems = await this.prisma.inventoryItem.findMany({
      where,
      include: this.inventoryItemRegisterInclude(),
      orderBy: outletSorted
        ? [{ name: 'asc' }, { id: 'asc' }]
        : this.buildInventoryItemRegisterOrderBy(query.sort, isTrashed),
      ...(outletSorted
        ? {}
        : {
            skip: resolved.skip,
            take: resolved.pageSize,
          }),
    });
    let items = await this.hydrateInventoryRegisterRows(
      businessId,
      rawItems,
      outletId,
    );

    if (outletSorted) {
      items = [...items].sort((a, b) => {
        if (query.sort === 'STOCK_ASC') {
          return (
            this.toNumber(a.currentStock) - this.toNumber(b.currentStock) ||
            String(a.name).localeCompare(String(b.name))
          );
        }
        if (query.sort === 'STOCK_DESC') {
          return (
            this.toNumber(b.currentStock) - this.toNumber(a.currentStock) ||
            String(a.name).localeCompare(String(b.name))
          );
        }
        const aValue =
          a.stockValue === null || a.stockValue === undefined
            ? Number.NEGATIVE_INFINITY
            : this.toNumber(a.stockValue);
        const bValue =
          b.stockValue === null || b.stockValue === undefined
            ? Number.NEGATIVE_INFINITY
            : this.toNumber(b.stockValue);
        return bValue - aValue || String(a.name).localeCompare(String(b.name));
      });
      items = items.slice(resolved.skip, resolved.skip + resolved.pageSize);
    }

    return {
      items,
      pagination: buildPaginationMeta(
        {
          page: resolved.page,
          pageSize: resolved.pageSize,
          total: filteredTotal,
          itemCount: items.length,
        },
        { emptyTotalPages: 0 },
      ),
      totals,
      filters: {
        search: this.cleanRegisterText(query.search),
        section: query.section ?? 'All',
        categoryId: query.categoryId ?? null,
        itemTypeId: query.itemTypeId ?? null,
        locationId: query.locationId ?? null,
        supplierId: query.supplierId ?? null,
        status: query.status ?? 'ALL',
        stockState: query.stockState ?? 'ALL',
        movementState: query.movementState ?? 'ALL',
        sort: query.sort ?? (isTrashed ? 'UPDATED_DESC' : 'NAME_ASC'),
      },
    };
  }

  private registerDateRange(from?: string, to?: string) {
    const createdAt: Prisma.DateTimeFilter = {};
    if (from) createdAt.gte = new Date(from);
    if (to) {
      const end = new Date(to);
      if (/^\d{4}-\d{2}-\d{2}$/.test(to)) {
        end.setUTCHours(23, 59, 59, 999);
      }
      createdAt.lte = end;
    }
    return Object.keys(createdAt).length > 0 ? createdAt : undefined;
  }

  private buildInventoryMovementWhere(
    businessId: string,
    query: InventoryMovementsRegisterQueryDto,
    outletId: string,
    includeFilters = true,
  ): Prisma.InventoryStockMovementWhereInput {
    const search = includeFilters ? this.cleanRegisterText(query.search) : '';
    const where: Prisma.InventoryStockMovementWhereInput = {
      businessId,
      location: { is: { outletId } },
    };
    if (includeFilters && query.itemId) where.itemId = query.itemId;
    if (includeFilters && query.actionType) where.actionType = query.actionType;
    const actionGroup = includeFilters ? query.actionGroup ?? 'ALL' : 'ALL';
    if (!query.actionType && actionGroup === 'STOCK_IN') {
      where.actionType = { in: ['PURCHASE', 'OPENING_STOCK'] };
    } else if (!query.actionType && actionGroup === 'STOCK_OUT') {
      where.actionType = {
        in: ['CONSUMPTION', 'WASTAGE', 'RETURN_TO_SUPPLIER'],
      };
    } else if (!query.actionType && actionGroup === 'ADJUSTMENT') {
      where.actionType = { in: ['ADJUSTMENT', 'VALUATION_ADJUSTMENT'] };
    }
    if (includeFilters) {
      const createdAt = this.registerDateRange(query.from, query.to);
      if (createdAt) where.createdAt = createdAt;
    }
    if (search) {
      where.OR = [
        { id: { contains: search, mode: 'insensitive' } },
        { actionType: { contains: search, mode: 'insensitive' } },
        { note: { contains: search, mode: 'insensitive' } },
        { referenceType: { contains: search, mode: 'insensitive' } },
        { referenceId: { contains: search, mode: 'insensitive' } },
        {
          item: {
            is: { name: { contains: search, mode: 'insensitive' } },
          },
        },
        {
          batch: {
            is: { batchNo: { contains: search, mode: 'insensitive' } },
          },
        },
        {
          reason: {
            is: { name: { contains: search, mode: 'insensitive' } },
          },
        },
      ];
    }
    return where;
  }

  private inventoryMovementOrderBy(
    sort: InventoryMovementSort | undefined,
  ): Prisma.InventoryStockMovementOrderByWithRelationInput[] {
    return sort === 'OLDEST'
      ? [{ createdAt: 'asc' }, { id: 'asc' }]
      : [{ createdAt: 'desc' }, { id: 'desc' }];
  }

  async movementsRegister(
    businessId: string,
    query: InventoryMovementsRegisterQueryDto = {},
    selectedOutletId?: string | null,
  ) {
    const outletId = await this.resolveSelectedInventoryOutletId(
      businessId,
      selectedOutletId,
    );
    const where = this.buildInventoryMovementWhere(
      businessId,
      query,
      outletId,
      true,
    );
    const baseWhere = this.buildInventoryMovementWhere(
      businessId,
      query,
      outletId,
      false,
    );

    const movementSearch = this.cleanRegisterText(query.search);
    if (movementSearch) {
      const matchingDocuments =
        await this.prisma.inventoryStockDocument.findMany({
          where: {
            businessId,
            outletId,
            documentNo: {
              contains: movementSearch,
              mode: 'insensitive',
            },
          },
          select: {
            lines: {
              select: { id: true },
            },
          },
          take: 100,
        });

      const matchingDocumentLineIds = matchingDocuments.flatMap((document) =>
        document.lines.map((line) => line.id),
      );

      if (matchingDocumentLineIds.length) {
        const existingOr = Array.isArray(where.OR) ? where.OR : [];
        where.OR = [
          ...existingOr,
          { documentLineId: { in: matchingDocumentLineIds } },
        ];
      }
    }

    const parsed = parsePagination(query, {
      defaultPageSize: 25,
      maxPageSize: 250,
    });
    const [filteredTotal, totalMovements, stockIn, stockOut, adjustments] =
      await Promise.all([
        this.prisma.inventoryStockMovement.count({ where }),
        this.prisma.inventoryStockMovement.count({ where: baseWhere }),
        this.prisma.inventoryStockMovement.count({
          where: {
            ...baseWhere,
            actionType: { in: ['PURCHASE', 'OPENING_STOCK'] },
          },
        }),
        this.prisma.inventoryStockMovement.count({
          where: {
            ...baseWhere,
            actionType: {
              in: ['CONSUMPTION', 'WASTAGE', 'RETURN_TO_SUPPLIER'],
            },
          },
        }),
        this.prisma.inventoryStockMovement.count({
          where: {
            ...baseWhere,
            actionType: { in: ['ADJUSTMENT', 'VALUATION_ADJUSTMENT'] },
          },
        }),
      ]);
    const resolved = resolvePaginationForTotal(parsed, filteredTotal, {
      emptyTotalPages: 0,
    });
    const movementRows = await this.prisma.inventoryStockMovement.findMany({
      where,
      include: {
        item: true,
        batch: true,
        reason: true,
        location: true,
        reversalOfMovement: {
          select: { id: true, actionType: true, referenceType: true, referenceId: true, createdAt: true },
        },
        reversalMovement: {
          select: { id: true, actionType: true, referenceType: true, referenceId: true, createdAt: true },
        },
        documentLine: {
          select: {
            document: {
              select: {
                id: true,
                documentNo: true,
                documentType: true,
                status: true,
                referenceType: true,
                referenceId: true,
                reversalOfDocumentId: true,
                createdByName: true,
                postedByName: true,
                createdAt: true,
                postedAt: true,
                reversalOfDocument: { select: { id: true, documentNo: true } },
                reversalDocument: { select: { id: true, documentNo: true } },
              },
            },
          },
        },
      },
      orderBy: this.inventoryMovementOrderBy(query.sort),
      skip: resolved.skip,
      take: resolved.pageSize,
    });
    const actorIds = Array.from(
      new Set(
        movementRows
          .map((movement) => movement.performedByUserId)
          .filter((value): value is string => Boolean(value)),
      ),
    );
    const actors = actorIds.length
      ? await this.prisma.user.findMany({
          where: { id: { in: actorIds } },
          select: { id: true, name: true, email: true },
        })
      : [];
    const actorById = new Map(actors.map((actor) => [actor.id, actor] as const));
    const items = movementRows.map((movement) => {
      const sourceDocument = movement.documentLine?.document || null;
      const performedBy = movement.performedByUserId
        ? actorById.get(movement.performedByUserId) || null
        : null;
      const referenceType =
        movement.referenceType || sourceDocument?.referenceType || null;
      const authorityOwner =
        referenceType && referenceType.toUpperCase().startsWith('PROCUREMENT_')
          ? 'Procurement'
          : 'Inventory';
      return {
        ...movement,
        performedBy,
        actorName:
          performedBy?.name ||
          sourceDocument?.postedByName ||
          sourceDocument?.createdByName ||
          null,
        authorityOwner,
        sourceDocument,
      };
    });
    return {
      items,
      pagination: buildPaginationMeta(
        {
          page: resolved.page,
          pageSize: resolved.pageSize,
          total: filteredTotal,
          itemCount: items.length,
        },
        { emptyTotalPages: 0 },
      ),
      totals: { totalMovements, stockIn, stockOut, adjustments },
      filters: {
        search: this.cleanRegisterText(query.search),
        itemId: query.itemId ?? null,
        actionGroup: query.actionGroup ?? 'ALL',
        actionType: query.actionType ?? null,
        from: query.from ?? null,
        to: query.to ?? null,
        sort: query.sort ?? 'NEWEST',
      },
    };
  }

  private buildInventoryBatchWhere(
    businessId: string,
    query: InventoryBatchesRegisterQueryDto,
    selectedOutletId?: string | null,
  ): Prisma.InventoryStockBatchWhereInput {
    const search = this.cleanRegisterText(query.search);
    const where: Prisma.InventoryStockBatchWhereInput = {
      businessId,
      ...(selectedOutletId
        ? { location: { is: { outletId: selectedOutletId } } }
        : {}),
    };
    if (query.itemId) where.itemId = query.itemId;
    if (query.supplierId) where.supplierId = query.supplierId;
    if (query.categoryId) {
      where.item = { is: { categoryId: query.categoryId } };
    }
    if (query.locationId) where.locationId = query.locationId;
    const today = this.inventoryDayStart();
    const cutoff = new Date(today);
    cutoff.setDate(cutoff.getDate() + (query.expiryDays ?? 30));

    if (query.status === 'REMAINING') {
      where.quantityRemaining = { gt: 0 };
    } else if (query.status === 'ATTENTION') {
      where.quantityRemaining = { gt: 0 };
      where.OR = [
        { expiryDate: { not: null, lte: cutoff } },
        {
          AND: [
            { expiryDate: null },
            { item: { is: { expiryTracking: true } } },
          ],
        },
      ];
    } else if (query.status === 'USABLE') {
      where.quantityRemaining = { gt: 0 };
      where.OR = [
        { expiryDate: { gte: today } },
        {
          AND: [
            { expiryDate: null },
            { item: { is: { expiryTracking: false } } },
          ],
        },
      ];
    } else if (query.status === 'EMPTY') {
      where.quantityRemaining = { lte: 0 };
    } else if (query.status === 'EXPIRING') {
      where.quantityRemaining = { gt: 0 };
      where.expiryDate = { not: null, gte: today, lte: cutoff };
    } else if (query.status === 'EXPIRED') {
      where.quantityRemaining = { gt: 0 };
      where.expiryDate = { not: null, lt: today };
    } else if (query.status === 'MISSING_EXPIRY') {
      where.quantityRemaining = { gt: 0 };
      where.expiryDate = null;
      where.item = {
        is: {
          expiryTracking: true,
          ...(query.categoryId ? { categoryId: query.categoryId } : {}),
        },
      };
    }
    const createdAt = this.registerDateRange(query.from, query.to);
    if (createdAt) where.createdAt = createdAt;
    if (search) {
      const searchOr: Prisma.InventoryStockBatchWhereInput[] = [
        { id: { contains: search, mode: 'insensitive' } },
        { batchNo: { contains: search, mode: 'insensitive' } },
        { note: { contains: search, mode: 'insensitive' } },
        {
          item: {
            is: { name: { contains: search, mode: 'insensitive' } },
          },
        },
        {
          supplier: {
            is: { name: { contains: search, mode: 'insensitive' } },
          },
        },
        {
          location: {
            is: { name: { contains: search, mode: 'insensitive' } },
          },
        },
      ];
      where.AND = [
        ...(Array.isArray(where.AND) ? where.AND : []),
        { OR: searchOr },
      ];
    }
    return where;
  }

  private inventoryBatchOrderBy(
    sort: InventoryBatchSort | undefined,
  ): Prisma.InventoryStockBatchOrderByWithRelationInput[] {
    if (sort === 'NEWEST') {
      return [{ createdAt: 'desc' }, { id: 'desc' }];
    }
    if (sort === 'OLDEST') {
      return [{ createdAt: 'asc' }, { id: 'asc' }];
    }
    if (sort === 'REMAINING_DESC') {
      return [
        { quantityRemaining: 'desc' },
        { expiryDate: 'asc' },
        { id: 'asc' },
      ];
    }
    return [
      { expiryDate: 'asc' },
      { createdAt: 'asc' },
      { id: 'asc' },
    ];
  }

  async batchesRegister(
    businessId: string,
    query: InventoryBatchesRegisterQueryDto = {},
    selectedOutletId?: string | null,
  ) {
    const where = this.buildInventoryBatchWhere(
      businessId,
      query,
      selectedOutletId,
    );
    const baseWhere: Prisma.InventoryStockBatchWhereInput = {
      businessId,
      ...(selectedOutletId
        ? { location: { is: { outletId: selectedOutletId } } }
        : {}),
    };
    const today = this.inventoryDayStart();
    const expiryCutoff = new Date(today);
    expiryCutoff.setDate(expiryCutoff.getDate() + (query.expiryDays ?? 30));
    const parsed = parsePagination(query, {
      defaultPageSize: 25,
      maxPageSize: 250,
    });
    const [
      filteredTotal,
      totalBatches,
      remainingBatches,
      usableBatches,
      emptyBatches,
      expiringBatches,
      expiredBatches,
      missingExpiryBatches,
      remainingQuantity,
      usableQuantity,
      expiredQuantity,
    ] = await Promise.all([
      this.prisma.inventoryStockBatch.count({ where }),
      this.prisma.inventoryStockBatch.count({ where: baseWhere }),
      this.prisma.inventoryStockBatch.count({
        where: { ...baseWhere, quantityRemaining: { gt: 0 } },
      }),
      this.prisma.inventoryStockBatch.count({
        where: {
          ...baseWhere,
          quantityRemaining: { gt: 0 },
          OR: [
            { expiryDate: { gte: today } },
            {
              AND: [
                { expiryDate: null },
                { item: { is: { expiryTracking: false } } },
              ],
            },
          ],
        },
      }),
      this.prisma.inventoryStockBatch.count({
        where: { ...baseWhere, quantityRemaining: { lte: 0 } },
      }),
      this.prisma.inventoryStockBatch.count({
        where: {
          ...baseWhere,
          quantityRemaining: { gt: 0 },
          expiryDate: { not: null, gte: today, lte: expiryCutoff },
        },
      }),
      this.prisma.inventoryStockBatch.count({
        where: {
          ...baseWhere,
          quantityRemaining: { gt: 0 },
          expiryDate: { not: null, lt: today },
        },
      }),
      this.prisma.inventoryStockBatch.count({
        where: {
          ...baseWhere,
          quantityRemaining: { gt: 0 },
          expiryDate: null,
          item: { is: { expiryTracking: true } },
        },
      }),
      this.prisma.inventoryStockBatch.aggregate({
        where: { ...baseWhere, quantityRemaining: { gt: 0 } },
        _sum: { quantityRemaining: true },
      }),
      this.prisma.inventoryStockBatch.aggregate({
        where: {
          ...baseWhere,
          quantityRemaining: { gt: 0 },
          OR: [
            { expiryDate: { gte: today } },
            {
              AND: [
                { expiryDate: null },
                { item: { is: { expiryTracking: false } } },
              ],
            },
          ],
        },
        _sum: { quantityRemaining: true },
      }),
      this.prisma.inventoryStockBatch.aggregate({
        where: {
          ...baseWhere,
          quantityRemaining: { gt: 0 },
          expiryDate: { not: null, lt: today },
        },
        _sum: { quantityRemaining: true },
      }),
    ]);
    const resolved = resolvePaginationForTotal(parsed, filteredTotal, {
      emptyTotalPages: 0,
    });
    const batchRows = await this.prisma.inventoryStockBatch.findMany({
      where,
      include: {
        item: true,
        supplier: true,
        location: true,
        stockMovements: {
          where: {
            movementKind: {
              in: [
                InventoryStockMovementKind.OPENING_STOCK,
                InventoryStockMovementKind.RECEIPT,
                InventoryStockMovementKind.ADJUSTMENT_IN,
                InventoryStockMovementKind.STOCK_COUNT_VARIANCE_IN,
                InventoryStockMovementKind.TRANSFER_IN,
              ],
            },
          },
          orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
          take: 1,
          select: {
            id: true,
            actionType: true,
            movementKind: true,
            referenceType: true,
            referenceId: true,
            createdAt: true,
            documentLine: {
              select: {
                document: {
                  select: {
                    id: true,
                    documentNo: true,
                    documentType: true,
                    referenceType: true,
                    referenceId: true,
                    postedAt: true,
                    procurementGoodsReceipt: {
                      select: {
                        id: true,
                        receiptNumber: true,
                        receiptDate: true,
                        purchaseOrder: {
                          select: {
                            id: true,
                            poNumber: true,
                            supplierId: true,
                            supplier: { select: { id: true, name: true } },
                          },
                        },
                      },
                    },
                    procurementSupplierReplacement: {
                      select: {
                        id: true,
                        returnNumber: true,
                        replacementReceivedAt: true,
                      },
                    },
                  },
                },
              },
            },
          },
        },
        movementBatchAllocations: {
          where: {
            movement: {
              movementKind: InventoryStockMovementKind.TRANSFER_IN,
            },
          },
          orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
          take: 1,
          select: {
            id: true,
            createdAt: true,
            movement: {
              select: {
                id: true,
                actionType: true,
                movementKind: true,
                referenceType: true,
                referenceId: true,
                createdAt: true,
                documentLine: {
                  select: {
                    document: {
                      select: {
                        id: true,
                        documentNo: true,
                        documentType: true,
                        referenceType: true,
                        referenceId: true,
                        postedAt: true,
                      },
                    },
                  },
                },
              },
            },
          },
        },
        procurementSupplierReturnLines: {
          orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
          take: 20,
          select: {
            id: true,
            returnQuantity: true,
            createdAt: true,
            supplierReturn: {
              select: {
                id: true,
                returnNumber: true,
                status: true,
                resolution: true,
                resolutionStatus: true,
                inventoryDocumentId: true,
                replacementInventoryDocumentId: true,
                supplierCreditNoteNumber: true,
                replacementReceivedAt: true,
                createdAt: true,
                updatedAt: true,
              },
            },
          },
        },
      },
      orderBy: this.inventoryBatchOrderBy(query.sort),
      skip: resolved.skip,
      take: resolved.pageSize,
    });
    const activeQuarantines = batchRows.length
      ? await this.prisma.inventoryQuarantineHold.findMany({
          where: {
            businessId,
            ...(selectedOutletId ? { outletId: selectedOutletId } : {}),
            batchId: { in: batchRows.map((batch) => batch.id) },
            status: 'ACTIVE',
          },
          orderBy: { createdAt: 'asc' },
        })
      : [];
    const quarantineByBatch = new Map<string, Prisma.Decimal>();
    for (const hold of activeQuarantines) {
      quarantineByBatch.set(
        hold.batchId,
        inventoryQuantity(quarantineByBatch.get(hold.batchId) || 0).plus(
          inventoryQuantity(hold.quantity),
        ),
      );
    }
    const items = batchRows.map((batch) => {
      const allocationTransferMovement =
        batch.movementBatchAllocations[0]?.movement || null;
      const sourceMovement =
        batch.stockMovements[0] || allocationTransferMovement || null;
      const sourceDocument = sourceMovement?.documentLine?.document || null;
      const goodsReceipt = sourceDocument?.procurementGoodsReceipt || null;
      const supplierReplacement =
        sourceDocument?.procurementSupplierReplacement || null;
      const referenceType =
        sourceMovement?.referenceType || sourceDocument?.referenceType || null;
      const authorityOwner =
        referenceType && referenceType.toUpperCase().startsWith('PROCUREMENT_')
          ? 'Procurement'
          : 'Inventory';
      const receivedSource = sourceMovement
        ? {
            movementId: sourceMovement.id,
            documentId: sourceDocument?.id || null,
            documentNo: sourceDocument?.documentNo || null,
            documentType: sourceDocument?.documentType || null,
            referenceType,
            referenceId:
              sourceMovement.referenceId || sourceDocument?.referenceId || null,
            goodsReceiptId: goodsReceipt?.id || null,
            receiptNumber: goodsReceipt?.receiptNumber || null,
            purchaseOrderId: goodsReceipt?.purchaseOrder?.id || null,
            purchaseOrderNumber: goodsReceipt?.purchaseOrder?.poNumber || null,
            supplierId:
              goodsReceipt?.purchaseOrder?.supplierId ||
              batch.supplierId ||
              null,
            supplierName:
              goodsReceipt?.purchaseOrder?.supplier?.name ||
              batch.supplier?.name ||
              null,
            supplierReturnNumber: supplierReplacement?.returnNumber || null,
            receivedAt:
              goodsReceipt?.receiptDate ||
              supplierReplacement?.replacementReceivedAt ||
              sourceDocument?.postedAt ||
              sourceMovement.createdAt,
            authorityOwner,
          }
        : null;
      const supplierResolutions = batch.procurementSupplierReturnLines.map(
        (line) => ({
          ...line.supplierReturn,
          supplierReturnLineId: line.id,
          returnQuantity: line.returnQuantity,
          supplierReturnLineCreatedAt: line.createdAt,
        }),
      );
      const activeSupplierResolution =
        supplierResolutions.find(
          (row) =>
            row.resolutionStatus === 'PENDING' &&
            ['DRAFT', 'SUBMITTED', 'APPROVED', 'POSTED'].includes(
              String(row.status),
            ),
        ) || null;
      const operationalState = this.inventoryBatchOperationalState(
        batch,
        query.expiryDays ?? 30,
      );
      const daysToExpiry = this.inventoryBatchDaysToExpiry(batch.expiryDate);
      const isFefoEligible =
        operationalState === 'USABLE' || operationalState === 'EXPIRING';
      const {
        stockMovements: _stockMovements,
        movementBatchAllocations: _movementBatchAllocations,
        procurementSupplierReturnLines: _procurementSupplierReturnLines,
        ...batchWithoutMovements
      } = batch;
      return {
        ...batchWithoutMovements,
        receivedSource,
        supplierResolutions,
        activeSupplierResolution,
        operationalState,
        daysToExpiry,
        quarantinedQuantity: inventoryQuantity(
          quarantineByBatch.get(batch.id) || 0,
        ).toString(),
        activeQuarantines: activeQuarantines.filter(
          (hold) => hold.batchId === batch.id,
        ),
        isFefoEligible:
          isFefoEligible &&
          inventoryQuantity(batch.quantityRemaining)
            .minus(inventoryQuantity(quarantineByBatch.get(batch.id) || 0))
            .gt(0),
      };
    });
    return {
      items,
      pagination: buildPaginationMeta(
        {
          page: resolved.page,
          pageSize: resolved.pageSize,
          total: filteredTotal,
          itemCount: items.length,
        },
        { emptyTotalPages: 0 },
      ),
      totals: {
        totalBatches,
        remainingBatches,
        usableBatches,
        emptyBatches,
        expiringBatches,
        expiredBatches,
        missingExpiryBatches,
        remainingQuantity: this.toNumber(
          remainingQuantity._sum.quantityRemaining,
        ),
        usableQuantity: this.toNumber(
          usableQuantity._sum.quantityRemaining,
        ),
        expiredQuantity: this.toNumber(
          expiredQuantity._sum.quantityRemaining,
        ),
      },
      filters: {
        search: this.cleanRegisterText(query.search),
        itemId: query.itemId ?? null,
        supplierId: query.supplierId ?? null,
        categoryId: query.categoryId ?? null,
        locationId: query.locationId ?? null,
        status: query.status ?? 'ALL',
        expiryDays: query.expiryDays ?? 30,
        from: query.from ?? null,
        to: query.to ?? null,
        sort: query.sort ?? 'EXPIRY_ASC',
      },
    };
  }

  async items(
    businessId: string,
    filter?: { section?: InventorySection | 'All'; includeTrashed?: boolean },
    selectedOutletId?: string | null,
  ) {
    const outletId = await this.resolveSelectedInventoryOutletId(
      businessId,
      selectedOutletId,
    );
    const items = await this.prisma.inventoryItem.findMany({
      where: {
        businessId,
        outletSettings: {
          some: {
            businessId,
            outletId,
            isActive: true,
          },
        },
        ...(filter?.section && filter.section !== 'All'
          ? { section: filter.section }
          : {}),
        ...(filter?.includeTrashed ? {} : { isTrashed: false }),
      },
      orderBy: [{ section: 'asc' }, { name: 'asc' }],
    });

    const itemIds = items.map((item) => item.id);
    const reorderPointByItem = await this.inventoryOutletReorderPointMap(
      businessId,
      itemIds,
      outletId,
    );
    const [categories, types, suppliers, balances, valuationBatches, settings] =
      await Promise.all([
        this.categories(businessId),
        this.itemTypes(businessId),
        this.suppliers(businessId),
        itemIds.length
          ? this.prisma.inventoryStockBalance.findMany({
              where: {
                businessId,
                itemId: { in: itemIds },
                location: { is: { outletId } },
              },
              select: {
                itemId: true,
                locationId: true,
                quantityOnHand: true,
                quantityReserved: true,
                averageUnitCost: true,
              },
            })
          : Promise.resolve([]),
        itemIds.length
          ? this.prisma.inventoryStockBatch.findMany({
              where: {
                businessId,
                itemId: { in: itemIds },
                quantityRemaining: { gt: 0 },
                location: { is: { outletId } },
              },
              select: {
                itemId: true,
                quantityRemaining: true,
                unitCost: true,
              },
            })
          : Promise.resolve([]),
        itemIds.length
          ? this.prisma.inventoryItemOutletSetting.findMany({
              where: {
                businessId,
                outletId,
                itemId: { in: itemIds },
                isActive: true,
              },
              include: { primaryLocation: true },
            })
          : Promise.resolve([]),
      ]);

    const byId = <T extends { id: string }>(rows: T[]) =>
      new Map(rows.map((row) => [row.id, row]));
    const categoryMap = byId(categories);
    const typeMap = byId(types);
    const supplierMap = byId(suppliers);
    const settingByItem = new Map(settings.map((row) => [row.itemId, row] as const));

    const balanceByItem = new Map<string, typeof balances>();
    for (const row of balances) {
      const rows = balanceByItem.get(row.itemId) || [];
      rows.push(row);
      balanceByItem.set(row.itemId, rows);
    }
    const physicalByItem = new Map<string, number>();
    for (const item of items) {
      physicalByItem.set(
        item.id,
        (balanceByItem.get(item.id) || []).reduce(
          (sum, row) => sum + this.toNumber(row.quantityOnHand),
          0,
        ),
      );
    }

    const valuation = calculateCanonicalInventoryStockValue(
      items.map((item) => ({
        id: item.id,
        batchTracking: item.batchTracking,
        currentStock: physicalByItem.get(item.id) || 0,
        costPrice: item.costPrice,
      })),
      valuationBatches,
    );
    const incompleteItemIds = new Set(valuation.incompleteItemIds);

    return items.map((item) => {
      const itemBalances = balanceByItem.get(item.id) || [];
      const currentStock = itemBalances.reduce(
        (sum, row) => sum + this.toNumber(row.quantityOnHand),
        0,
      );
      const reservedStock = itemBalances.reduce(
        (sum, row) => sum + this.toNumber(row.quantityReserved),
        0,
      );
      const availableStock = Math.max(currentStock - reservedStock, 0);
      const stockValue = valuation.itemValues.get(item.id);
      const setting = settingByItem.get(item.id) || null;

      return {
        ...item,
        locationId: setting?.primaryLocationId || null,
        location: setting?.primaryLocation || null,
        currentStock,
        lowStockLimit: reorderPointByItem.get(item.id) ?? 0,
        businessDefaultLowStockLimit: this.toNumber(item.lowStockLimit),
        businessProjectedStock: this.toNumber(item.currentStock),
        reservedStock,
        availableStock,
        stockValue: stockValue === null ? null : Number(stockValue ?? 0),
        valuationIncomplete: incompleteItemIds.has(item.id),
        category: item.categoryId
          ? categoryMap.get(item.categoryId) || null
          : null,
        itemType: item.itemTypeId
          ? typeMap.get(item.itemTypeId) || null
          : null,
        supplier: item.supplierId
          ? supplierMap.get(item.supplierId) || null
          : null,
        selectedOutletId: outletId,
      };
    });
  }

  async createItem(
    businessId: string,
    dto: CreateInventoryItemDto,
    actor?: { userId?: string; email?: string },
    selectedOutletId?: string | null,
  ) {
    const outletId = await this.resolveSelectedInventoryOutletId(
      businessId,
      selectedOutletId,
    );
    if (!dto?.name?.trim()) {
      throw new BadRequestException('Item name is required');
    }
    const openingStock = inventoryQuantity(dto.currentStock);
    const costPrice = inventoryUnitCost(dto.costPrice);
    if (openingStock.lt(0)) {
      throw new BadRequestException('Opening stock cannot be negative');
    }
    if (openingStock.gt(0)) {
      requirePositiveInventoryUnitCost(
        costPrice,
        `Opening stock for ${dto.name.trim()}`,
      );
    }

    try {
      return await this.prisma.$transaction(async (tx) => {
        const unitValue = (dto.unit?.trim() || 'pcs').toLowerCase();
        const unit = await tx.inventoryUnit.findFirst({
          where: { businessId, value: unitValue, isActive: true },
        });
        if (!unit) {
          throw new BadRequestException(
            `Inventory unit "${unitValue}" is not configured. Create the unit before creating this item.`,
          );
        }

        let location = dto.locationId
          ? await tx.inventoryLocation.findFirst({
              where: {
                id: dto.locationId,
                businessId,
                outletId,
                scope: 'OUTLET',
                isActive: true,
                isTrashed: false,
              },
            })
          : null;
        if (dto.locationId && !location) {
          throw new BadRequestException({
            code: 'INVENTORY_ITEM_LOCATION_OUTLET_MISMATCH',
            message:
              'The selected Inventory store must belong to the active outlet.',
            outletId,
            locationId: dto.locationId,
          });
        }
        if (!location && openingStock.gt(0)) {
          throw new BadRequestException({
            code: 'INVENTORY_OPENING_STOCK_STORE_REQUIRED',
            message:
              'Choose an operational store in the active outlet before recording opening stock.',
            outletId,
          });
        }

        const item = await tx.inventoryItem.create({
          data: {
            businessId,
            name: dto.name.trim(),
            description: dto.description?.trim() || null,
            section: dto.section || 'General',
            categoryId: dto.categoryId || null,
            itemTypeId: dto.itemTypeId || null,
            locationId: location?.id || null,
            supplierId: dto.supplierId || null,
            unit: unit.value,
            stockUnitId: unit.id,
            purchaseUnitId: unit.id,
            consumptionUnitId: unit.id,
            currentStock: openingStock,
            lowStockLimit: this.toDecimal(dto.lowStockLimit),
            costPrice,
            expiryTracking: dto.expiryTracking || false,
            batchTracking: dto.batchTracking || false,
            imageUrl: dto.imageUrl?.trim() || null,
            sortOrder: dto.sortOrder || 0,
          },
        });

        await tx.inventoryItemOutletSetting.create({
          data: {
            businessId,
            outletId,
            itemId: item.id,
            primaryLocationId:
              location?.outletId === outletId ? location.id : null,
            isActive: true,
          },
        });

        if (location) {
          await tx.inventoryStockBalance.create({
            data: {
              businessId,
              itemId: item.id,
              locationId: location.id,
              quantityOnHand: openingStock,
              quantityReserved: 0,
              averageUnitCost: costPrice,
              version: 1,
              lastMovementAt: openingStock.gt(0) ? new Date() : null,
            },
          });
          await tx.inventoryReorderPolicy.create({
            data: {
              businessId,
              itemId: item.id,
              locationId: location.id,
              minimumQuantity: this.toDecimal(dto.lowStockLimit),
              reorderPoint: this.toDecimal(dto.lowStockLimit),
              isActive: true,
            },
          });
        }

        if (openingStock.gt(0) && location) {
          const sequence = await tx.inventoryDocumentSequence.upsert({
            where: {
              businessId_documentType: {
                businessId,
                documentType: InventoryStockDocumentType.OPENING_STOCK,
              },
            },
            create: {
              businessId,
              documentType: InventoryStockDocumentType.OPENING_STOCK,
              prefix: 'OPEN',
              currentValue: 1,
            },
            update: { currentValue: { increment: 1 }, prefix: 'OPEN' },
          });
          const documentNo = `OPEN-${String(sequence.currentValue).padStart(6, '0')}`;
          const document = await tx.inventoryStockDocument.create({
            data: {
              businessId,
              outletId,
              documentNo,
              documentType: InventoryStockDocumentType.OPENING_STOCK,
              status: InventoryStockDocumentStatus.POSTED,
              destinationLocationId: location.id,
              referenceType: 'OPENING_STOCK_CREATE_ITEM',
              referenceId: item.id,
              reason: 'Opening stock recorded during item creation',
              createdByUserId: actor?.userId || null,
              createdByName: actor?.email || actor?.userId || 'System',
              approvedByUserId: actor?.userId || null,
              postedByUserId: actor?.userId || null,
              postedByName: actor?.email || actor?.userId || 'System',
              submittedAt: new Date(),
              approvedAt: new Date(),
              postedAt: new Date(),
            },
          });
          const totalCost = inventoryTotalCost(openingStock, costPrice);
          const line = await tx.inventoryStockDocumentLine.create({
            data: {
              businessId,
              documentId: document.id,
              lineNo: 1,
              itemId: item.id,
              destinationLocationId: location.id,
              sourceQuantity: openingStock,
              sourceUnitId: unit.id,
              stockQuantity: openingStock,
              stockUnitId: unit.id,
              unitCost: costPrice,
              totalCost,
              note: 'Opening stock recorded during item creation',
            },
          });

          let batchId: string | null = null;
          if (item.batchTracking) {
            const batch = await tx.inventoryStockBatch.create({
              data: {
                businessId,
                itemId: item.id,
                supplierId: item.supplierId || null,
                locationId: location.id,
                quantityIn: openingStock,
                quantityRemaining: openingStock,
                unitCost: costPrice,
                totalCost,
                note: 'Opening batch created during item creation',
              },
            });
            batchId = batch.id;
          }

          const movement = await tx.inventoryStockMovement.create({
            data: {
              businessId,
              itemId: item.id,
              batchId,
              locationId: location.id,
              documentLineId: line.id,
              sourceUnitId: unit.id,
              stockUnitId: unit.id,
              actionType: 'OPENING_STOCK',
              movementKind: InventoryStockMovementKind.OPENING_STOCK,
              quantity: openingStock,
              sourceQuantity: openingStock,
              unitCost: costPrice,
              totalCost,
              stockBefore: new Prisma.Decimal(0),
              stockAfter: openingStock,
              referenceType: 'OPENING_STOCK_CREATE_ITEM',
              referenceId: item.id,
              performedByUserId: actor?.userId || null,
              note: 'Opening stock recorded during item creation',
            },
          });
          if (batchId) {
            await tx.inventoryMovementBatchAllocation.create({
              data: {
                movementId: movement.id,
                batchId,
                quantity: openingStock,
                unitCost: costPrice,
                totalCost,
              },
            });
          }
          await tx.inventoryAuditEvent.create({
            data: {
              businessId,
              outletId,
              locationId: location.id,
              entityType: 'InventoryStockDocument',
              entityId: document.id,
              action: 'POSTED_FROM_ITEM_CREATION',
              actorUserId: actor?.userId || null,
              actorName: actor?.email || actor?.userId || 'System',
              metadata: {
                itemId: item.id,
                documentNo,
                openingQuantity: openingStock.toString(),
              },
            },
          });
        }
        return item;
      });
    } catch (error) {
      this.handlePrismaError(error, 'Inventory item with this name already exists');
    }
  }

  async updateItem(
    businessId: string,
    id: string,
    dto: UpdateInventoryItemDto,
    selectedOutletId?: string | null,
  ) {
    const outletId = await this.resolveSelectedInventoryOutletId(
      businessId,
      selectedOutletId,
    );
    return this.prisma.$transaction(async (tx) => {
      const item = await tx.inventoryItem.findFirst({
        where: { id, businessId },
      });
      if (!item) throw new NotFoundException('Inventory item not found');

      const balances = await tx.inventoryStockBalance.findMany({
        where: { businessId, itemId: id },
        select: { locationId: true, quantityOnHand: true, quantityReserved: true },
      });
      const canonicalOnHand = balances.reduce(
        (sum, row) => sum.plus(inventoryQuantity(row.quantityOnHand)),
        new Prisma.Decimal(0),
      );
      const canonicalReserved = balances.reduce(
        (sum, row) => sum.plus(inventoryQuantity(row.quantityReserved)),
        new Prisma.Decimal(0),
      );
      const currentStock = inventoryQuantity(item.currentStock);
      if (!canonicalOnHand.eq(currentStock)) {
        throw new ConflictException(
          'Canonical inventory balance differs from the legacy stock projection. Refresh and repair Inventory before editing this item.',
        );
      }

      const requestedCost =
        dto.costPrice === undefined ? null : inventoryUnitCost(dto.costPrice);
      const costChanged =
        requestedCost !== null &&
        !requestedCost.eq(inventoryUnitCost(item.costPrice));
      if (costChanged && canonicalOnHand.gt(0)) {
        throw new BadRequestException({
          code: 'INVENTORY_COST_CONTROLLED_BY_STOCK',
          message:
            'Cost price cannot be edited while stock is on hand. Record a purchase or governed stock valuation adjustment so valuation remains auditable.',
        });
      }
      if (
        dto.batchTracking !== undefined &&
        dto.batchTracking !== item.batchTracking &&
        canonicalOnHand.gt(0)
      ) {
        throw new BadRequestException({
          code: 'INVENTORY_BATCH_MODE_LOCKED',
          message:
            'Batch tracking cannot be changed while stock is on hand. Reduce stock to zero first.',
        });
      }

      const outletSetting = await tx.inventoryItemOutletSetting.findUnique({
        where: {
          businessId_outletId_itemId: {
            businessId,
            outletId,
            itemId: id,
          },
        },
        select: { primaryLocationId: true, isActive: true },
      });
      if (!outletSetting?.isActive) {
        throw new ForbiddenException({
          code: 'INVENTORY_ITEM_NOT_ASSIGNED_TO_OUTLET',
          message:
            'This Inventory item is not assigned to the current outlet.',
          outletId,
          itemId: id,
        });
      }
      const operationalPrimaryLocationId =
        outletSetting.primaryLocationId || null;
      if (
        dto.lowStockLimit !== undefined &&
        !operationalPrimaryLocationId
      ) {
        throw new BadRequestException({
          code: 'INVENTORY_REPLENISHMENT_PRIMARY_STORE_REQUIRED',
          message:
            'Assign a Primary Store in the active outlet before changing its replenishment threshold.',
          outletId,
          itemId: id,
        });
      }
      if (
        dto.locationId !== undefined &&
        dto.locationId !== operationalPrimaryLocationId
      ) {
        throw new BadRequestException({
          code: 'INVENTORY_PRIMARY_STORE_GOVERNED_ACTION_REQUIRED',
          message:
            'Primary store is outlet-owned operational routing. Change it with the governed Primary Store action so stock, reservations and audit evidence remain protected.',
          outletId,
          currentPrimaryLocationId: operationalPrimaryLocationId,
          requestedLocationId: dto.locationId || null,
        });
      }

      let nextUnitId = item.stockUnitId;
      let nextUnitValue = item.unit;
      if (dto.unit !== undefined && dto.unit.trim().toLowerCase() !== item.unit.toLowerCase()) {
        const historicalReferences = await tx.inventoryStockMovement.count({
          where: { businessId, itemId: id },
        });
        if (historicalReferences > 0) {
          throw new BadRequestException({
            code: 'INVENTORY_STOCK_UNIT_HISTORY_LOCKED',
            message:
              'Canonical stock unit is protected after operational history exists. Create a governed replacement item or migration instead of rewriting historical unit identity.',
          });
        }
        if (canonicalOnHand.gt(0) || canonicalReserved.gt(0)) {
          throw new BadRequestException({
            code: 'INVENTORY_STOCK_UNIT_CHANGE_REQUIRES_ZERO_BALANCE',
            message:
              'Stock unit cannot be changed while quantity or reservations exist. Reduce/move stock to zero first.',
          });
        }
        const unitValue = dto.unit.trim().toLowerCase();
        const unit = await tx.inventoryUnit.findFirst({
          where: { businessId, value: unitValue, isActive: true },
        });
        if (!unit) {
          throw new BadRequestException(
            `Inventory unit "${unitValue}" is not configured.`,
          );
        }
        nextUnitId = unit.id;
        nextUnitValue = unit.value;
      }

      const updateResult = await tx.inventoryItem.updateMany({
        where: {
          id,
          businessId,
          currentStock: item.currentStock,
        },
        data: {
          name: dto.name?.trim(),
          description: dto.description?.trim(),
          section: dto.section,
          categoryId: dto.categoryId,
          itemTypeId: dto.itemTypeId,
          supplierId: dto.supplierId,
          unit: nextUnitValue,
          stockUnitId: nextUnitId,
          purchaseUnitId: nextUnitId,
          consumptionUnitId: nextUnitId,
          // LANE_C_MO_V101_ITEM_LOW_STOCK_LIMIT_COMPATIBILITY_ONLY
          // Outlet threshold changes are written to InventoryReorderPolicy below.
          lowStockLimit: undefined,
          costPrice: requestedCost ?? undefined,
          expiryTracking: dto.expiryTracking,
          batchTracking: dto.batchTracking,
          imageUrl: dto.imageUrl,
          sortOrder: dto.sortOrder,
          isActive: dto.isActive,
        },
      });
      if (updateResult.count !== 1) {
        throw new ConflictException(
          'Inventory changed while editing this item. Refresh and try again.',
        );
      }

      if (operationalPrimaryLocationId) {
        await tx.inventoryStockBalance.upsert({
          where: {
            businessId_itemId_locationId: {
              businessId,
              itemId: id,
              locationId: operationalPrimaryLocationId,
            },
          },
          create: {
            businessId,
            itemId: id,
            locationId: operationalPrimaryLocationId,
            quantityOnHand: 0,
            quantityReserved: 0,
            averageUnitCost: requestedCost ?? item.costPrice,
          },
          update: {},
        });
        const low =
          dto.lowStockLimit === undefined
            ? null
            : this.toDecimal(dto.lowStockLimit);
        await tx.inventoryReorderPolicy.upsert({
          where: {
            businessId_itemId_locationId: {
              businessId,
              itemId: id,
              locationId: operationalPrimaryLocationId,
            },
          },
          create: {
            businessId,
            itemId: id,
            locationId: operationalPrimaryLocationId,
            minimumQuantity: low ?? new Prisma.Decimal(0),
            reorderPoint: low ?? new Prisma.Decimal(0),
          },
          update: low
            ? { minimumQuantity: low, reorderPoint: low }
            : {},
        });
      }

      return tx.inventoryItem.findUniqueOrThrow({ where: { id } });
    });
  }


  private isSystemHoldingLocation(
    location?: { name?: string | null; description?: string | null } | null,
  ) {
    if (!location) return false;
    const name = String(location.name || '').trim().toLowerCase();
    const description = String(location.description || '').trim().toLowerCase();
    return (
      name === 'unassigned inventory' ||
      name === 'unassigned legacy stock' ||
      description.includes('system holding location') ||
      description.includes('legacy inventory')
    );
  }

  async operationalGovernance(
    businessId: string,
    selectedOutletId?: string | null,
  ) {
    const outletId = await this.resolveSelectedInventoryOutletId(
      businessId,
      selectedOutletId,
    );
    const now = new Date();
    const expiryUntil = new Date(now);
    expiryUntil.setDate(expiryUntil.getDate() + 30);

    const [
      items,
      stores,
      openDocuments,
      openCounts,
      expiringBatches,
      reservationGroups,
    ] = await Promise.all([
      this.prisma.inventoryItem.findMany({
        where: {
          businessId,
          isActive: true,
          isTrashed: false,
          outletSettings: {
            some: {
              businessId,
              outletId,
              isActive: true,
            },
          },
        },
        include: {
          location: true,
          stockUnit: true,
          outletSettings: {
            where: { outletId, isActive: true },
            include: { primaryLocation: true },
          },
          stockBalances: {
            where: { location: { is: { outletId } } },
            include: { location: true },
            orderBy: [
              { location: { sortOrder: 'asc' } },
              { location: { name: 'asc' } },
            ],
          },
          reorderPolicies: {
            where: {
              isActive: true,
              location: { is: { outletId } },
            },
            include: { location: true },
          },
        },
        orderBy: [{ section: 'asc' }, { sortOrder: 'asc' }, { name: 'asc' }],
      }),
      this.prisma.inventoryLocation.findMany({
        where: {
          businessId,
          outletId,
          isActive: true,
          isTrashed: false,
        },
        select: {
          id: true,
          name: true,
          code: true,
          description: true,
          section: true,
          scope: true,
          kind: true,
          outletId: true,
          sortOrder: true,
        },
        orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }],
      }),
      this.prisma.inventoryStockDocument.findMany({
        where: {
          businessId,
          outletId,
          status: {
            in: [
              InventoryStockDocumentStatus.DRAFT,
              InventoryStockDocumentStatus.SUBMITTED,
              InventoryStockDocumentStatus.APPROVED,
            ],
          },
        },
        select: {
          id: true,
          documentNo: true,
          documentType: true,
          status: true,
          documentDate: true,
          sourceLocationId: true,
          destinationLocationId: true,
          lines: { select: { itemId: true } },
        },
        orderBy: [{ documentDate: 'desc' }, { createdAt: 'desc' }],
        take: 200,
      }),
      this.prisma.inventoryStockCount.findMany({
        where: {
          businessId,
          outletId,
          status: {
            in: [
              InventoryStockCountStatus.DRAFT,
              InventoryStockCountStatus.IN_PROGRESS,
              InventoryStockCountStatus.SUBMITTED,
              InventoryStockCountStatus.APPROVED,
            ],
          },
        },
        include: {
          location: true,
          lines: { select: { itemId: true } },
        },
        orderBy: { createdAt: 'desc' },
        take: 100,
      }),
      this.prisma.inventoryStockBatch.findMany({
        where: {
          businessId,
          location: { is: { outletId } },
          quantityRemaining: { gt: 0 },
          expiryDate: {
            not: null,
            lte: expiryUntil,
          },
          item: {
            isActive: true,
            isTrashed: false,
          },
        },
        select: {
          id: true,
          itemId: true,
          locationId: true,
          batchNo: true,
          quantityRemaining: true,
          expiryDate: true,
        },
        orderBy: { expiryDate: 'asc' },
        take: 200,
      }),
      this.prisma.inventoryStockReservation.groupBy({
        by: ['inventoryItemId', 'locationId'],
        where: {
          businessId,
          status: InventoryReservationStatus.DRAFT,
          location: { is: { outletId } },
        },
        _sum: { quantity: true },
      }),
    ]);

    const reservationByKey = new Map<string, Prisma.Decimal>();
    for (const group of reservationGroups) {
      if (!group.locationId) continue;
      reservationByKey.set(
        `${group.inventoryItemId}:${group.locationId}`,
        inventoryQuantity(group._sum.quantity),
      );
    }

    const openDocumentItemIds = new Map<string, number>();
    for (const document of openDocuments) {
      for (const line of document.lines) {
        openDocumentItemIds.set(
          line.itemId,
          (openDocumentItemIds.get(line.itemId) || 0) + 1,
        );
      }
    }

    const openCountItemIds = new Map<string, number>();
    for (const count of openCounts) {
      for (const line of count.lines) {
        openCountItemIds.set(
          line.itemId,
          (openCountItemIds.get(line.itemId) || 0) + 1,
        );
      }
    }

    const expiryByItem = new Map<string, number>();
    for (const batch of expiringBatches) {
      expiryByItem.set(
        batch.itemId,
        (expiryByItem.get(batch.itemId) || 0) + 1,
      );
    }

    const itemRows = items.map((item) => {
      const outletSetting = item.outletSettings[0] || null;
      const operationalPrimaryId = outletSetting?.primaryLocationId || null;
      const operationalPrimary = outletSetting?.primaryLocation || null;
      const balances = item.stockBalances.map((balance) => {
        const onHand = inventoryQuantity(balance.quantityOnHand);
        const reserved = inventoryQuantity(balance.quantityReserved);
        const available = onHand.minus(reserved);
        const ledgerReserved =
          reservationByKey.get(`${item.id}:${balance.locationId}`) ||
          new Prisma.Decimal(0);

        return {
          locationId: balance.locationId,
          locationName: balance.location.name,
          locationCode: balance.location.code,
          locationKind: balance.location.kind,
          locationScope: balance.location.scope,
          outletId: balance.location.outletId,
          isHoldingLocation: this.isSystemHoldingLocation(balance.location),
          physical: onHand.toString(),
          reserved: reserved.toString(),
          available: available.toString(),
          averageUnitCost: inventoryUnitCost(
            balance.averageUnitCost,
          ).toString(),
          reservationLedgerQuantity: ledgerReserved.toString(),
          reservationAligned: reserved.eq(ledgerReserved),
        };
      });

      const primary =
        balances.find((balance) => balance.locationId === operationalPrimaryId) ||
        null;
      const businessPhysical = balances.reduce(
        (sum, balance) => sum.plus(inventoryQuantity(balance.physical)),
        new Prisma.Decimal(0),
      );
      const businessReserved = balances.reduce(
        (sum, balance) => sum.plus(inventoryQuantity(balance.reserved)),
        new Prisma.Decimal(0),
      );
      const businessAvailable = businessPhysical.minus(businessReserved);
      const primaryAvailable = primary
        ? inventoryQuantity(primary.available)
        : new Prisma.Decimal(0);
      const primaryPhysical = primary
        ? inventoryQuantity(primary.physical)
        : new Prisma.Decimal(0);
      const primaryReserved = primary
        ? inventoryQuantity(primary.reserved)
        : new Prisma.Decimal(0);
      const otherBalances = balances.filter(
        (balance) => balance.locationId !== operationalPrimaryId,
      );
      const otherAvailable = otherBalances.reduce(
        (sum, balance) => {
          const available = inventoryQuantity(balance.available);
          return available.gt(0) ? sum.plus(available) : sum;
        },
        new Prisma.Decimal(0),
      );

      const sourceCandidate =
        [...otherBalances]
          .filter((balance) => inventoryQuantity(balance.available).gt(0))
          .sort((a, b) =>
            inventoryQuantity(b.available)
              .minus(inventoryQuantity(a.available))
              .toNumber(),
          )[0] || null;

      const policy =
        item.reorderPolicies.find(
          (row) => row.locationId === operationalPrimaryId,
        ) || null;
      const reorderPoint = inventoryQuantity(policy?.reorderPoint ?? 0);
      const minimumQuantity = inventoryQuantity(policy?.minimumQuantity ?? 0);
      const parQuantity =
        policy?.parQuantity === null || policy?.parQuantity === undefined
          ? null
          : inventoryQuantity(policy.parQuantity);
      const configuredReorderQuantity =
        policy?.reorderQuantity === null ||
        policy?.reorderQuantity === undefined
          ? null
          : inventoryQuantity(policy.reorderQuantity);

      const lowAtPrimary =
        Boolean(primary) &&
        reorderPoint.gt(0) &&
        primaryAvailable.lte(reorderPoint);
      const outAtPrimary = Boolean(primary) && primaryAvailable.lte(0);
      const targetQuantity =
        parQuantity && parQuantity.gt(0)
          ? parQuantity
          : configuredReorderQuantity && configuredReorderQuantity.gt(0)
            ? primaryAvailable.plus(configuredReorderQuantity)
            : reorderPoint.gt(0)
              ? reorderPoint.mul(2)
              : minimumQuantity;
      const recommendedQuantity =
        lowAtPrimary && targetQuantity.gt(primaryAvailable)
          ? targetQuantity.minus(primaryAvailable)
          : new Prisma.Decimal(0);
      const sourceCandidateAvailable = sourceCandidate
        ? inventoryQuantity(sourceCandidate.available)
        : new Prisma.Decimal(0);
      const transferNeed = recommendedQuantity.gt(0)
        ? recommendedQuantity
        : sourceCandidateAvailable;
      const transferQuantity =
        lowAtPrimary && sourceCandidate
          ? transferNeed.lte(sourceCandidateAvailable)
            ? transferNeed
            : sourceCandidateAvailable
          : new Prisma.Decimal(0);
      const procurementQuantity =
        lowAtPrimary && transferQuantity.lte(0)
          ? recommendedQuantity
          : new Prisma.Decimal(0);

      const reservationMismatches = balances.filter(
        (balance) => !balance.reservationAligned,
      );

      const exceptions: string[] = [];
      if (!operationalPrimaryId || !operationalPrimary) {
        exceptions.push('PRIMARY_STORE_MISSING');
      } else if (this.isSystemHoldingLocation(operationalPrimary)) {
        exceptions.push('PRIMARY_STORE_HOLDING');
      }
      if (outAtPrimary) exceptions.push('PRIMARY_STORE_OUT');
      else if (lowAtPrimary) exceptions.push('PRIMARY_STORE_LOW');
      if (otherAvailable.gt(0) && lowAtPrimary) {
        exceptions.push('AVAILABLE_ELSEWHERE');
      }
      if (reservationMismatches.length) {
        exceptions.push('RESERVATION_LEDGER_MISMATCH');
      }
      if ((expiryByItem.get(item.id) || 0) > 0) {
        exceptions.push('EXPIRY_RISK');
      }
      if ((openDocumentItemIds.get(item.id) || 0) > 0) {
        exceptions.push('OPEN_DOCUMENT');
      }
      if ((openCountItemIds.get(item.id) || 0) > 0) {
        exceptions.push('OPEN_COUNT');
      }

      return {
        id: item.id,
        name: item.name,
        section: item.section,
        unit: item.unit,
        stockUnitId: item.stockUnitId,
        primaryStore: operationalPrimary
          ? {
              id: operationalPrimary.id,
              name: operationalPrimary.name,
              code: operationalPrimary.code,
              kind: operationalPrimary.kind,
              scope: operationalPrimary.scope,
              outletId: operationalPrimary.outletId,
              isHoldingLocation: this.isSystemHoldingLocation(operationalPrimary),
            }
          : null,
        business: {
          physical: businessPhysical.toString(),
          reserved: businessReserved.toString(),
          available: businessAvailable.toString(),
        },
        primary: {
          physical: primaryPhysical.toString(),
          reserved: primaryReserved.toString(),
          available: primaryAvailable.toString(),
        },
        otherAvailable: otherAvailable.toString(),
        balances,
        policy: {
          minimumQuantity: minimumQuantity.toString(),
          maximumQuantity:
            policy?.maximumQuantity === null ||
            policy?.maximumQuantity === undefined
              ? null
              : inventoryQuantity(policy.maximumQuantity).toString(),
          parQuantity: parQuantity?.toString() || null,
          reorderPoint: reorderPoint.toString(),
          reorderQuantity: configuredReorderQuantity?.toString() || null,
          isActive: policy?.isActive ?? true,
        },
        policies: item.reorderPolicies.map((row) => ({
          locationId: row.locationId,
          locationName: row.location.name,
          minimumQuantity: inventoryQuantity(row.minimumQuantity).toString(),
          maximumQuantity:
            row.maximumQuantity === null || row.maximumQuantity === undefined
              ? null
              : inventoryQuantity(row.maximumQuantity).toString(),
          parQuantity:
            row.parQuantity === null || row.parQuantity === undefined
              ? null
              : inventoryQuantity(row.parQuantity).toString(),
          reorderPoint: inventoryQuantity(row.reorderPoint).toString(),
          reorderQuantity:
            row.reorderQuantity === null || row.reorderQuantity === undefined
              ? null
              : inventoryQuantity(row.reorderQuantity).toString(),
          isActive: row.isActive,
        })),
        recommendation: lowAtPrimary
          ? transferQuantity.gt(0) && sourceCandidate
            ? {
                action: 'TRANSFER',
                quantity: transferQuantity.toString(),
                sourceLocationId: sourceCandidate.locationId,
                sourceLocationName: sourceCandidate.locationName,
                destinationLocationId: operationalPrimaryId,
                destinationLocationName: operationalPrimary?.name || null,
              }
            : {
                action: 'PROCUREMENT',
                quantity: procurementQuantity.toString(),
                sourceLocationId: null,
                sourceLocationName: null,
                destinationLocationId: operationalPrimaryId,
                destinationLocationName: operationalPrimary?.name || null,
              }
          : null,
        reservationAligned: reservationMismatches.length === 0,
        openDocumentCount: openDocumentItemIds.get(item.id) || 0,
        openCountCount: openCountItemIds.get(item.id) || 0,
        expiringBatchCount: expiryByItem.get(item.id) || 0,
        exceptions,
      };
    });

    const summary = itemRows.reduce(
      (acc, item) => {
        acc.items += 1;
        if (item.exceptions.length) acc.itemsWithExceptions += 1;
        if (item.exceptions.includes('PRIMARY_STORE_HOLDING')) {
          acc.holdingPrimary += 1;
        }
        if (item.exceptions.includes('PRIMARY_STORE_LOW')) {
          acc.lowPrimary += 1;
        }
        if (item.exceptions.includes('PRIMARY_STORE_OUT')) {
          acc.outPrimary += 1;
        }
        if (item.recommendation?.action === 'TRANSFER') {
          acc.internalTransferOpportunities += 1;
        }
        if (item.recommendation?.action === 'PROCUREMENT') {
          acc.procurementNeeds += 1;
        }
        if (!item.reservationAligned) {
          acc.reservationIntegrityIssues += 1;
        }
        return acc;
      },
      {
        items: 0,
        itemsWithExceptions: 0,
        holdingPrimary: 0,
        lowPrimary: 0,
        outPrimary: 0,
        internalTransferOpportunities: 0,
        procurementNeeds: 0,
        reservationIntegrityIssues: 0,
        openDocuments: openDocuments.length,
        openCounts: openCounts.length,
        expiringBatches: expiringBatches.length,
      },
    );

    return {
      outletId,
      generatedAt: now.toISOString(),
      summary,
      stores: stores.map((store) => ({
        ...store,
        isHoldingLocation: this.isSystemHoldingLocation(store),
      })),
      items: itemRows,
      openDocuments: openDocuments.map((document) => ({
        id: document.id,
        documentNo: document.documentNo,
        documentType: document.documentType,
        status: document.status,
        documentDate: document.documentDate,
        sourceLocationId: document.sourceLocationId,
        destinationLocationId: document.destinationLocationId,
      })),
      openCounts: openCounts.map((count) => ({
        id: count.id,
        countNo: count.countNo,
        status: count.status,
        locationId: count.locationId,
        locationName: count.location.name,
        createdAt: count.createdAt,
      })),
      expiringBatches,
    };
  }

  async assignPrimaryStore(
    businessId: string,
    id: string,
    dto: AssignInventoryPrimaryStoreDto,
    actor?: { userId?: string; email?: string },
    selectedOutletId?: string | null,
  ) {
    const outletId = await this.resolveSelectedInventoryOutletId(
      businessId,
      selectedOutletId,
    );
    const reason = String(dto.reason || '').trim();
    if (!reason) {
      throw new BadRequestException(
        'Record why the operational primary store is being changed.',
      );
    }

    return this.prisma.$transaction(async (tx) => {
      const item = await tx.inventoryItem.findFirst({
        where: { id, businessId, isTrashed: false },
      });
      if (!item) throw new NotFoundException('Inventory item not found.');

      const target = await tx.inventoryLocation.findFirst({
        where: {
          id: dto.locationId,
          businessId,
          outletId,
          scope: 'OUTLET',
          isActive: true,
          isTrashed: false,
        },
      });
      if (!target) {
        throw new BadRequestException({
          code: 'INVENTORY_PRIMARY_STORE_OUTLET_MISMATCH',
          message:
            'The operational primary store must belong to the active outlet.',
          outletId,
          locationId: dto.locationId,
        });
      }
      if (this.isSystemHoldingLocation(target)) {
        throw new BadRequestException({
          code: 'INVENTORY_PRIMARY_STORE_HOLDING_LOCATION_BLOCKED',
          message:
            'System holding locations cannot be assigned as an outlet operational primary store.',
        });
      }

      const existingSetting =
        await tx.inventoryItemOutletSetting.findUnique({
          where: {
            businessId_outletId_itemId: {
              businessId,
              outletId,
              itemId: item.id,
            },
          },
          include: { primaryLocation: true },
        });
      if (!existingSetting?.isActive) {
        throw new ForbiddenException({
          code: 'INVENTORY_ITEM_NOT_ASSIGNED_TO_OUTLET',
          message:
            'Add this Inventory item to the current outlet before assigning its Primary Store.',
          outletId,
          itemId: item.id,
        });
      }
      const currentPrimaryId = existingSetting.primaryLocationId || null;

      if (currentPrimaryId === target.id) {
        return {
          ...item,
          locationId: target.id,
          location: target,
          selectedOutletId: outletId,
        };
      }

      if (currentPrimaryId) {
        const currentBalance = await tx.inventoryStockBalance.findUnique({
          where: {
            businessId_itemId_locationId: {
              businessId,
              itemId: item.id,
              locationId: currentPrimaryId,
            },
          },
        });
        const activeReservation =
          await tx.inventoryStockReservation.findFirst({
            where: {
              businessId,
              inventoryItemId: item.id,
              locationId: currentPrimaryId,
              status: InventoryReservationStatus.DRAFT,
            },
            select: { id: true },
          });
        const onHand = inventoryQuantity(currentBalance?.quantityOnHand);
        const reserved = inventoryQuantity(currentBalance?.quantityReserved);

        if (onHand.abs().gt(0) || reserved.abs().gt(0) || activeReservation) {
          throw new ConflictException({
            code: 'INVENTORY_PRIMARY_STORE_CHANGE_REQUIRES_TRANSFER',
            message:
              'The current outlet primary store still holds stock or reservations. Transfer, consume, or reconcile that stock first; changing routing never fabricates a stock movement.',
            outletId,
            currentPrimaryStoreId: currentPrimaryId,
            currentPrimaryStoreName:
              existingSetting?.primaryLocation?.name || null,
            physical: onHand.toString(),
            reserved: reserved.toString(),
          });
        }
      }

      const [openDocument, openCount] = await Promise.all([
        tx.inventoryStockDocument.findFirst({
          where: {
            businessId,
            outletId,
            status: {
              in: [
                InventoryStockDocumentStatus.DRAFT,
                InventoryStockDocumentStatus.SUBMITTED,
                InventoryStockDocumentStatus.APPROVED,
              ],
            },
            lines: { some: { itemId: item.id } },
          },
          select: { documentNo: true },
        }),
        tx.inventoryStockCount.findFirst({
          where: {
            businessId,
            outletId,
            status: {
              in: [
                InventoryStockCountStatus.DRAFT,
                InventoryStockCountStatus.IN_PROGRESS,
                InventoryStockCountStatus.SUBMITTED,
                InventoryStockCountStatus.APPROVED,
              ],
            },
            lines: { some: { itemId: item.id } },
          },
          select: { countNo: true },
        }),
      ]);

      if (openDocument || openCount) {
        throw new ConflictException({
          code: 'INVENTORY_PRIMARY_STORE_CHANGE_OPEN_WORKFLOW',
          message:
            'Finish or cancel open Inventory work in this outlet before changing the operational primary store.',
          outletId,
          openDocument: openDocument?.documentNo || null,
          openCount: openCount?.countNo || null,
        });
      }

      const previousPolicy = currentPrimaryId
        ? await tx.inventoryReorderPolicy.findUnique({
            where: {
              businessId_itemId_locationId: {
                businessId,
                itemId: item.id,
                locationId: currentPrimaryId,
              },
            },
          })
        : null;

      await tx.inventoryItemOutletSetting.update({
        where: { id: existingSetting.id },
        data: {
          primaryLocationId: target.id,
          isActive: true,
        },
      });

      await tx.inventoryStockBalance.upsert({
        where: {
          businessId_itemId_locationId: {
            businessId,
            itemId: item.id,
            locationId: target.id,
          },
        },
        create: {
          businessId,
          itemId: item.id,
          locationId: target.id,
          quantityOnHand: 0,
          quantityReserved: 0,
          averageUnitCost: 0,
        },
        update: {},
      });

      await tx.inventoryReorderPolicy.upsert({
        where: {
          businessId_itemId_locationId: {
            businessId,
            itemId: item.id,
            locationId: target.id,
          },
        },
        create: {
          businessId,
          itemId: item.id,
          locationId: target.id,
          minimumQuantity:
            previousPolicy?.minimumQuantity ?? new Prisma.Decimal(0),
          maximumQuantity: previousPolicy?.maximumQuantity ?? null,
          parQuantity: previousPolicy?.parQuantity ?? null,
          reorderPoint:
            previousPolicy?.reorderPoint ?? new Prisma.Decimal(0),
          reorderQuantity: previousPolicy?.reorderQuantity ?? null,
          isActive: true,
        },
        update: {},
      });

      await tx.inventoryAuditEvent.create({
        data: {
          businessId,
          outletId,
          locationId: target.id,
          entityType: 'InventoryItemOutletSetting',
          entityId: item.id,
          action: 'PRIMARY_STORE_ASSIGNED',
          reason,
          actorUserId: actor?.userId || null,
          actorName: actor?.email || actor?.userId || 'System',
          before: {
            outletId,
            locationId: currentPrimaryId,
            locationName: existingSetting?.primaryLocation?.name || null,
          },
          after: {
            outletId,
            locationId: target.id,
            locationName: target.name,
          },
          metadata: {
            stockMovementCreated: false,
            authority: 'InventoryItemOutletSetting',
          },
        },
      });

      return {
        ...item,
        locationId: target.id,
        location: target,
        selectedOutletId: outletId,
      };
    });
  }

  async upsertReorderPolicy(
    businessId: string,
    itemId: string,
    locationId: string,
    dto: UpdateInventoryReorderPolicyDto,
    actor?: { userId?: string; email?: string },
    selectedOutletId?: string | null,
  ) {
    const outletId = await this.resolveSelectedInventoryOutletId(
      businessId,
      selectedOutletId,
    );
    const reason = String(dto.reason || '').trim();
    if (!reason) {
      throw new BadRequestException(
        'Record why the replenishment policy is being changed.',
      );
    }

    return this.prisma.$transaction(async (tx) => {
      const [item, location, existing] = await Promise.all([
        tx.inventoryItem.findFirst({
          where: { id: itemId, businessId, isTrashed: false },
        }),
        tx.inventoryLocation.findFirst({
          where: {
            id: locationId,
            businessId,
            outletId,
            isActive: true,
            isTrashed: false,
          },
        }),
        tx.inventoryReorderPolicy.findUnique({
          where: {
            businessId_itemId_locationId: {
              businessId,
              itemId,
              locationId,
            },
          },
        }),
      ]);
      if (!item) throw new NotFoundException('Inventory item not found.');
      if (!location) {
        throw new NotFoundException('Inventory store/location not found.');
      }

      const minimumQuantity =
        dto.minimumQuantity === undefined
          ? inventoryQuantity(existing?.minimumQuantity ?? 0)
          : inventoryQuantity(dto.minimumQuantity);
      const reorderPoint =
        dto.reorderPoint === undefined
          ? inventoryQuantity(existing?.reorderPoint ?? 0)
          : inventoryQuantity(dto.reorderPoint);
      const maximumQuantity =
        dto.maximumQuantity === undefined
          ? existing?.maximumQuantity ?? null
          : inventoryQuantity(dto.maximumQuantity);
      const parQuantity =
        dto.parQuantity === undefined
          ? existing?.parQuantity ?? null
          : inventoryQuantity(dto.parQuantity);
      const reorderQuantity =
        dto.reorderQuantity === undefined
          ? existing?.reorderQuantity ?? null
          : inventoryQuantity(dto.reorderQuantity);

      if (
        maximumQuantity !== null &&
        inventoryQuantity(maximumQuantity).lt(minimumQuantity)
      ) {
        throw new BadRequestException(
          'Maximum quantity cannot be lower than the minimum quantity.',
        );
      }
      if (
        parQuantity !== null &&
        inventoryQuantity(parQuantity).lt(minimumQuantity)
      ) {
        throw new BadRequestException(
          'Par quantity cannot be lower than the minimum quantity.',
        );
      }
      if (
        maximumQuantity !== null &&
        reorderPoint.gt(inventoryQuantity(maximumQuantity))
      ) {
        throw new BadRequestException(
          'Reorder point cannot exceed the configured maximum quantity.',
        );
      }

      const updated = await tx.inventoryReorderPolicy.upsert({
        where: {
          businessId_itemId_locationId: {
            businessId,
            itemId,
            locationId,
          },
        },
        create: {
          businessId,
          itemId,
          locationId,
          minimumQuantity,
          maximumQuantity,
          parQuantity,
          reorderPoint,
          reorderQuantity,
          isActive: dto.isActive ?? true,
        },
        update: {
          minimumQuantity,
          maximumQuantity,
          parQuantity,
          reorderPoint,
          reorderQuantity,
          isActive: dto.isActive ?? existing?.isActive ?? true,
        },
        include: { location: true, item: true },
      });

      // LANE_C_MO_V101_REPLENISHMENT_POLICY_OUTLET_ONLY
      // InventoryItem.lowStockLimit remains legacy compatibility metadata only.
      // Operational replenishment authority is InventoryReorderPolicy for the
      // selected outlet/location and must never be rewritten cross-outlet.

      await tx.inventoryAuditEvent.create({
        data: {
          businessId,
          outletId: location.outletId,
          locationId,
          entityType: 'InventoryReorderPolicy',
          entityId: updated.id,
          action: existing ? 'UPDATED' : 'CREATED',
          reason,
          actorUserId: actor?.userId || null,
          actorName: actor?.email || actor?.userId || 'System',
          before: existing
            ? ({
                minimumQuantity: existing.minimumQuantity.toString(),
                maximumQuantity: existing.maximumQuantity?.toString() || null,
                parQuantity: existing.parQuantity?.toString() || null,
                reorderPoint: existing.reorderPoint.toString(),
                reorderQuantity: existing.reorderQuantity?.toString() || null,
                isActive: existing.isActive,
              } as Prisma.InputJsonValue)
            : undefined,
          after: {
            minimumQuantity: updated.minimumQuantity.toString(),
            maximumQuantity: updated.maximumQuantity?.toString() || null,
            parQuantity: updated.parQuantity?.toString() || null,
            reorderPoint: updated.reorderPoint.toString(),
            reorderQuantity: updated.reorderQuantity?.toString() || null,
            isActive: updated.isActive,
          } as Prisma.InputJsonValue,
        },
      });

      return updated;
    });
  }

  async itemLifecycle(businessId: string, id: string) {
    const item = await this.prisma.inventoryItem.findFirst({
      where: { id, businessId },
      include: {
        _count: {
          select: {
            stockBatches: true,
            stockMovements: true,
            stockDocumentLines: true,
            stockCountLines: true,
            recipeIngredients: true,
            procurementRequestLines: true,
            procurementRfqLines: true,
            procurementQuotationLines: true,
            procurementPurchaseOrderLines: true,
            procurementGoodsReceiptLines: true,
            procurementSupplierBillLines: true,
            procurementSupplierReturnLines: true,
            itemUnitConversions: true,
          },
        },
      },
    });
    if (!item) throw new NotFoundException('Inventory item not found');

    const [balances, reservations, openDocuments, openCounts] = await Promise.all([
      this.prisma.inventoryStockBalance.findMany({
        where: { businessId, itemId: id },
        select: { quantityOnHand: true, quantityReserved: true },
      }),
      this.prisma.inventoryStockReservation.count({
        where: { businessId, inventoryItemId: id },
      }),
      this.prisma.inventoryStockDocument.count({
        where: {
          businessId,
          status: {
            in: [
              InventoryStockDocumentStatus.DRAFT,
              InventoryStockDocumentStatus.SUBMITTED,
              InventoryStockDocumentStatus.APPROVED,
            ],
          },
          lines: { some: { itemId: id } },
        },
      }),
      this.prisma.inventoryStockCount.count({
        where: {
          businessId,
          status: {
            in: [
              InventoryStockCountStatus.DRAFT,
              InventoryStockCountStatus.IN_PROGRESS,
              InventoryStockCountStatus.SUBMITTED,
              InventoryStockCountStatus.APPROVED,
            ],
          },
          lines: { some: { itemId: id } },
        },
      }),
    ]);

    const onHand = balances.reduce(
      (sum, row) => sum.plus(inventoryQuantity(row.quantityOnHand)),
      new Prisma.Decimal(0),
    );
    const reserved = balances.reduce(
      (sum, row) => sum.plus(inventoryQuantity(row.quantityReserved)),
      new Prisma.Decimal(0),
    );
    const usage = {
      stockBatches: item._count.stockBatches,
      stockMovements: item._count.stockMovements,
      stockDocumentLines: item._count.stockDocumentLines,
      stockCountLines: item._count.stockCountLines,
      recipeIngredients: item._count.recipeIngredients,
      procurementRequestLines: item._count.procurementRequestLines,
      procurementRfqLines: item._count.procurementRfqLines,
      procurementQuotationLines: item._count.procurementQuotationLines,
      procurementPurchaseOrderLines: item._count.procurementPurchaseOrderLines,
      procurementGoodsReceiptLines: item._count.procurementGoodsReceiptLines,
      procurementSupplierBillLines: item._count.procurementSupplierBillLines,
      procurementSupplierReturnLines: item._count.procurementSupplierReturnLines,
      reservations,
      openDocuments,
      openCounts,
    };
    const historicalUsageCount =
      item._count.stockBatches +
      item._count.stockMovements +
      item._count.stockDocumentLines +
      item._count.stockCountLines +
      item._count.procurementRequestLines +
      item._count.procurementRfqLines +
      item._count.procurementQuotationLines +
      item._count.procurementPurchaseOrderLines +
      item._count.procurementGoodsReceiptLines +
      item._count.procurementSupplierBillLines +
      item._count.procurementSupplierReturnLines;
    const dependencyCount =
      historicalUsageCount +
      item._count.recipeIngredients +
      reservations +
      openDocuments +
      openCounts;
    const hasOperationalHistory = historicalUsageCount > 0;
    const canPermanentDelete =
      item.isTrashed &&
      dependencyCount === 0 &&
      onHand.eq(0) &&
      reserved.eq(0) &&
      inventoryQuantity(item.currentStock).eq(0);

    return {
      id,
      isTrashed: item.isTrashed,
      hasOperationalHistory,
      structuralIdentityLocked: hasOperationalHistory,
      canPermanentDelete,
      onHand: onHand.toString(),
      reserved: reserved.toString(),
      usage,
      alternative: canPermanentDelete
        ? null
        : item.isTrashed
          ? 'Retain this item in Trash because operational or master-data history still references it.'
          : 'Move the item to Trash first. Permanent deletion is available only for never-used records.',
    };
  }


  async itemIntelligence(
    businessId: string,
    id: string,
    selectedOutletId?: string | null,
  ) {
    const item = await this.prisma.inventoryItem.findFirst({
      where: { id, businessId },
      include: {
        category: true,
        itemType: true,
        location: {
          include: {
            outlet: {
              select: { id: true, name: true },
            },
          },
        },
        supplier: true,
        stockUnit: true,
        purchaseUnit: true,
        consumptionUnit: true,
      },
    });
    if (!item) throw new NotFoundException('Inventory item not found');

    const outletId = await this.resolveSelectedInventoryOutletId(
      businessId,
      selectedOutletId,
    );
    const outletSetting =
      await this.prisma.inventoryItemOutletSetting.findUnique({
        where: {
          businessId_outletId_itemId: {
            businessId,
            outletId,
            itemId: id,
          },
        },
        include: {
          primaryLocation: {
            include: {
              outlet: {
                select: { id: true, name: true },
              },
            },
          },
        },
      });
    if (!outletSetting?.isActive) {
      throw new NotFoundException(
        'Inventory item is not assigned to the current outlet.',
      );
    }
    const operationalPrimaryId = outletSetting.primaryLocationId || null;
    const operationalPrimary = outletSetting.primaryLocation || null;

    const [
      balances,
      reservations,
      reservationGroups,
      movements,
      movementGroups,
      documentLines,
      batches,
      valuationBatches,
      countLines,
      conversions,
      reorderPolicies,
      procurementReceiptLines,
      auditEvents,
      quarantineHolds,
    ] = await Promise.all([
      this.prisma.inventoryStockBalance.findMany({
        where: { businessId, itemId: id, location: { is: { outletId } } },
        include: {
          location: {
            include: {
              outlet: {
                select: { id: true, name: true },
              },
            },
          },
        },
        orderBy: [
          { location: { sortOrder: 'asc' } },
          { location: { name: 'asc' } },
        ],
      }),
      this.prisma.inventoryStockReservation.findMany({
        where: { businessId, inventoryItemId: id, location: { is: { outletId } } },
        include: {
          location: true,
          unitDefinition: true,
        },
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        take: 100,
      }),
      this.prisma.inventoryStockReservation.groupBy({
        by: ['status'],
        where: {
          businessId,
          inventoryItemId: id,
          location: { is: { outletId } },
        },
        _count: { _all: true },
        _sum: { quantity: true },
      }),
      this.prisma.inventoryStockMovement.findMany({
        where: { businessId, itemId: id, location: { is: { outletId } } },
        include: {
          batch: true,
          location: true,
          reason: true,
          sourceUnit: true,
          stockUnit: true,
          reversalOfMovement: {
            select: {
              id: true,
              actionType: true,
              movementKind: true,
              referenceType: true,
              referenceId: true,
              createdAt: true,
            },
          },
          reversalMovement: {
            select: {
              id: true,
              actionType: true,
              movementKind: true,
              referenceType: true,
              referenceId: true,
              createdAt: true,
            },
          },
          documentLine: {
            select: {
              document: {
                select: {
                  id: true,
                  documentNo: true,
                  documentType: true,
                  status: true,
                  documentDate: true,
                  referenceType: true,
                  referenceId: true,
                  createdByName: true,
                  postedByName: true,
                  postedAt: true,
                  reversalOfDocumentId: true,
                },
              },
            },
          },
        },
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        take: 100,
      }),
      this.prisma.inventoryStockMovement.groupBy({
        by: ['movementKind'],
        where: {
          businessId,
          itemId: id,
          location: { is: { outletId } },
        },
        _count: { _all: true },
        _sum: {
          quantity: true,
          totalCost: true,
        },
      }),
      this.prisma.inventoryStockDocumentLine.findMany({
        where: {
          businessId,
          itemId: id,
          document: { is: { outletId } },
        },
        include: {
          document: {
            include: {
              sourceLocation: true,
              destinationLocation: true,
              reversalOfDocument: {
                select: { id: true, documentNo: true },
              },
              reversalDocument: {
                select: { id: true, documentNo: true },
              },
            },
          },
          sourceLocation: true,
          destinationLocation: true,
          sourceUnit: true,
          stockUnit: true,
          reason: true,
          postedMovements: {
            select: {
              id: true,
              movementKind: true,
              quantity: true,
              stockBefore: true,
              stockAfter: true,
              createdAt: true,
            },
            orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
          },
        },
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        take: 100,
      }),
      this.prisma.inventoryStockBatch.findMany({
        where: {
          businessId,
          itemId: id,
          location: { is: { outletId } },
        },
        include: {
          location: true,
          supplier: true,
          stockMovements: {
            where: {
              movementKind: {
                in: [
                  InventoryStockMovementKind.OPENING_STOCK,
                  InventoryStockMovementKind.RECEIPT,
                  InventoryStockMovementKind.ADJUSTMENT_IN,
                  InventoryStockMovementKind.STOCK_COUNT_VARIANCE_IN,
                  InventoryStockMovementKind.TRANSFER_IN,
                ],
              },
            },
            orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
            take: 1,
            select: {
              id: true,
              movementKind: true,
              referenceType: true,
              referenceId: true,
              createdAt: true,
              documentLine: {
                select: {
                  document: {
                    select: {
                      id: true,
                      documentNo: true,
                      documentType: true,
                      referenceType: true,
                      referenceId: true,
                      postedAt: true,
                      procurementGoodsReceipt: {
                        select: {
                          id: true,
                          receiptNumber: true,
                          receiptDate: true,
                          purchaseOrder: {
                            select: {
                              id: true,
                              poNumber: true,
                              supplierId: true,
                              supplier: { select: { id: true, name: true } },
                            },
                          },
                        },
                      },
                      procurementSupplierReplacement: {
                        select: {
                          id: true,
                          returnNumber: true,
                          replacementReceivedAt: true,
                        },
                      },
                    },
                  },
                },
              },
            },
          },
          procurementSupplierReturnLines: {
            orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
            take: 20,
            select: {
              id: true,
              returnQuantity: true,
              createdAt: true,
              supplierReturn: {
                select: {
                  id: true,
                  returnNumber: true,
                  status: true,
                  resolution: true,
                  resolutionStatus: true,
                  inventoryDocumentId: true,
                  replacementInventoryDocumentId: true,
                  supplierCreditNoteNumber: true,
                  replacementReceivedAt: true,
                  createdAt: true,
                  updatedAt: true,
                },
              },
            },
          },
        },
        orderBy: [
          { expiryDate: 'asc' },
          { createdAt: 'desc' },
          { id: 'desc' },
        ],
        take: 100,
      }),
      this.prisma.inventoryStockBatch.findMany({
        where: {
          businessId,
          itemId: id,
          quantityRemaining: { gt: 0 },
          location: { is: { outletId } },
        },
        select: {
          itemId: true,
          quantityRemaining: true,
          unitCost: true,
        },
      }),
      this.prisma.inventoryStockCountLine.findMany({
        where: {
          businessId,
          itemId: id,
          stockCount: { is: { outletId } },
        },
        include: {
          unit: true,
          stockCount: {
            include: {
              location: true,
            },
          },
        },
        orderBy: [{ updatedAt: 'desc' }, { id: 'desc' }],
        take: 100,
      }),
      this.prisma.inventoryItemUnitConversion.findMany({
        where: { businessId, itemId: id, isTrashed: false },
        include: {
          fromUnit: true,
          toUnit: true,
        },
        orderBy: [{ isActive: 'desc' }, { createdAt: 'asc' }],
      }),
      this.prisma.inventoryReorderPolicy.findMany({
        where: {
          businessId,
          itemId: id,
          location: { is: { outletId } },
        },
        include: { location: true },
        orderBy: [
          { isActive: 'desc' },
          { location: { sortOrder: 'asc' } },
          { location: { name: 'asc' } },
        ],
      }),
      this.prisma.procurementGoodsReceiptLine.findMany({
        where: {
          inventoryItemId: id,
          goodsReceipt: { businessId, outletId },
        },
        include: {
          destinationLocation: true,
          sourceUnit: true,
          goodsReceipt: {
            include: {
              destinationLocation: true,
              purchaseOrder: {
                include: {
                  supplier: true,
                },
              },
            },
          },
        },
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        take: 100,
      }),
      this.prisma.inventoryAuditEvent.findMany({
        where: {
          businessId,
          outletId,
          entityType: { in: ['InventoryItem', 'InventoryItemOutletSetting'] },
          entityId: id,
        },
        include: {
          location: true,
          outlet: {
            select: { id: true, name: true },
          },
        },
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        take: 100,
      }),
      this.prisma.inventoryQuarantineHold.findMany({
        // LANE_C_MO_V101_INVENTORY_QUARANTINE_OUTLET_SCOPE
        where: { businessId, outletId, itemId: id, status: 'ACTIVE' },
        orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      }),
    ]);

    const businessBalanceAggregate =
      await this.prisma.inventoryStockBalance.aggregate({
        where: { businessId, itemId: id },
        _sum: { quantityOnHand: true },
      });
    const businessBalancePhysical = inventoryQuantity(
      businessBalanceAggregate._sum.quantityOnHand,
    );

    const orderIds = Array.from(
      new Set(reservations.map((row) => row.orderId).filter(Boolean)),
    );
    const orderItemIds = Array.from(
      new Set(reservations.map((row) => row.orderItemId).filter(Boolean)),
    );
    const actorIds = Array.from(
      new Set(
        movements
          .map((movement) => movement.performedByUserId)
          .filter((value): value is string => Boolean(value)),
      ),
    );

    const [orders, orderItems, actors] = await Promise.all([
      orderIds.length
        ? this.prisma.order.findMany({
            where: { businessId, id: { in: orderIds } },
            select: {
              id: true,
              orderNumber: true,
              status: true,
              tableId: true,
              table: {
                select: { id: true, name: true },
              },
              createdAt: true,
              updatedAt: true,
            },
          })
        : Promise.resolve([]),
      orderItemIds.length
        ? this.prisma.orderItem.findMany({
            where: { businessId, id: { in: orderItemIds } },
            select: {
              id: true,
              orderId: true,
              status: true,
              quantity: true,
              customName: true,
              menuItem: {
                select: { id: true, name: true },
              },
              createdAt: true,
              updatedAt: true,
            },
          })
        : Promise.resolve([]),
      actorIds.length
        ? this.prisma.user.findMany({
            where: { id: { in: actorIds } },
            select: { id: true, name: true, email: true },
          })
        : Promise.resolve([]),
    ]);

    const orderById = new Map(orders.map((row) => [row.id, row] as const));
    const orderItemById = new Map(
      orderItems.map((row) => [row.id, row] as const),
    );
    const actorById = new Map(actors.map((row) => [row.id, row] as const));
    const quarantineByBatch = new Map<string, Prisma.Decimal>();
    for (const hold of quarantineHolds) {
      quarantineByBatch.set(
        hold.batchId,
        inventoryQuantity(quarantineByBatch.get(hold.batchId) || 0).plus(
          inventoryQuantity(hold.quantity),
        ),
      );
    }
    const quarantinedPhysical = quarantineHolds.reduce(
      (sum, hold) => sum.plus(inventoryQuantity(hold.quantity)),
      new Prisma.Decimal(0),
    );

    const projectionPhysical = inventoryQuantity(item.currentStock);
    const balancePhysical = balances.reduce(
      (sum, row) => sum.plus(inventoryQuantity(row.quantityOnHand)),
      new Prisma.Decimal(0),
    );
    const balanceReserved = balances.reduce(
      (sum, row) => sum.plus(inventoryQuantity(row.quantityReserved)),
      new Prisma.Decimal(0),
    );
    const reservationAggregateByStatus = new Map(
      reservationGroups.map((row) => [row.status, row] as const),
    );
    const draftReservationTotal = inventoryQuantity(
      reservationAggregateByStatus.get(InventoryReservationStatus.DRAFT)?._sum
        .quantity,
    );

    // LANE_C_MO_V101_OUTLET_STOCK_NEVER_FALLS_BACK_TO_BUSINESS_PROJECTION
    const physical = balancePhysical;
    const reserved = balanceReserved;
    const available = Prisma.Decimal.max(
      physical.minus(reserved),
      new Prisma.Decimal(0),
    );

    const trackedOutbound = Boolean(
      item.batchTracking || item.expiryTracking,
    );
    let usablePhysical = trackedOutbound
      ? new Prisma.Decimal(0)
      : physical;
    let expiredPhysical = new Prisma.Decimal(0);
    let missingExpiryPhysical = new Prisma.Decimal(0);

    if (item.batchTracking) {
      for (const batch of batches) {
        const state = this.inventoryBatchOperationalState({
          quantityRemaining: batch.quantityRemaining,
          expiryDate: batch.expiryDate,
          item: { expiryTracking: item.expiryTracking },
        });
        const quantity = inventoryQuantity(batch.quantityRemaining);
        const quarantined = inventoryQuantity(
          quarantineByBatch.get(batch.id) || 0,
        );
        const usableQuantity = Prisma.Decimal.max(
          quantity.minus(quarantined),
          new Prisma.Decimal(0),
        );
        if (state === 'USABLE' || state === 'EXPIRING') {
          usablePhysical = usablePhysical.plus(usableQuantity);
        } else if (state === 'EXPIRED') {
          expiredPhysical = expiredPhysical.plus(quantity);
        } else if (state === 'MISSING_EXPIRY') {
          missingExpiryPhysical = missingExpiryPhysical.plus(quantity);
        }
      }
    }

    usablePhysical = Prisma.Decimal.min(
      Prisma.Decimal.max(usablePhysical, new Prisma.Decimal(0)),
      Prisma.Decimal.max(physical, new Prisma.Decimal(0)),
    );
    const usableAvailable = Prisma.Decimal.max(
      usablePhysical.minus(reserved),
      new Prisma.Decimal(0),
    );

    const valuation = calculateCanonicalInventoryStockValue(
      [
        {
          id: item.id,
          batchTracking: item.batchTracking,
          currentStock: physical,
          costPrice: item.costPrice,
        },
      ],
      valuationBatches,
    );
    const canonicalValue = valuation.itemValues.get(item.id);
    const valuationIncomplete = valuation.incompleteItemIds.includes(item.id);

    const weightedCostNumerator = balances.reduce(
      (sum, row) =>
        sum.plus(
          inventoryQuantity(row.quantityOnHand).mul(
            inventoryUnitCost(row.averageUnitCost),
          ),
        ),
      new Prisma.Decimal(0),
    );
    const averageUnitCost = balancePhysical.gt(0)
      ? weightedCostNumerator.div(balancePhysical)
      : inventoryUnitCost(item.costPrice);

    const primaryBalance =
      balances.find((row) => row.locationId === operationalPrimaryId) || null;
    const otherStoresAvailable = balances
      .filter((row) => row.locationId !== operationalPrimaryId)
      .reduce(
        (sum, row) =>
          sum.plus(
            Prisma.Decimal.max(
              inventoryQuantity(row.quantityOnHand).minus(
                inventoryQuantity(row.quantityReserved),
              ),
              new Prisma.Decimal(0),
            ),
          ),
        new Prisma.Decimal(0),
      );

    // INV_E2C_R3A_R2B_R1_SAME_OUTLET_POS_FULFILLMENT
    // INV_E2C_R3A_R2B_R1_R2_LEGACY_OUTLET_CLASSIFICATION
    // POS routing is outlet-scoped. Unbound legacy/system-holding stock is not
    // another outlet and must never be labelled or consumed as cross-outlet stock.
    const activeBalances = balances.filter(
      (row) => row.location.isActive && !row.location.isTrashed,
    );
    const activeLocationIds = new Set(
      activeBalances.map((row) => row.locationId),
    );
    const usableBatchByLocation = new Map<string, Prisma.Decimal>();
    if (trackedOutbound) {
      for (const batch of batches) {
        if (!batch.locationId || !activeLocationIds.has(batch.locationId)) {
          continue;
        }
        const state = this.inventoryBatchOperationalState({
          quantityRemaining: batch.quantityRemaining,
          expiryDate: batch.expiryDate,
          item: { expiryTracking: item.expiryTracking },
        });
        if (state !== 'USABLE' && state !== 'EXPIRING') continue;
        const quarantined = inventoryQuantity(
          quarantineByBatch.get(batch.id) || 0,
        );
        usableBatchByLocation.set(
          batch.locationId,
          inventoryQuantity(
            usableBatchByLocation.get(batch.locationId) || 0,
          ).plus(
            Prisma.Decimal.max(
              inventoryQuantity(batch.quantityRemaining).minus(quarantined),
              new Prisma.Decimal(0),
            ),
          ),
        );
      }
    }

    const availabilityByLocation = activeBalances.map((row) => {
      const onHand = inventoryQuantity(row.quantityOnHand);
      const rowReserved = inventoryQuantity(row.quantityReserved);
      const physicalAvailable = Prisma.Decimal.max(
        onHand.minus(rowReserved),
        new Prisma.Decimal(0),
      );
      const usablePhysicalAtLocation = item.batchTracking
        ? inventoryQuantity(usableBatchByLocation.get(row.locationId) || 0)
        : onHand;
      const usableAvailableAtLocation = Prisma.Decimal.min(
        physicalAvailable,
        Prisma.Decimal.max(
          usablePhysicalAtLocation.minus(rowReserved),
          new Prisma.Decimal(0),
        ),
      );
      return {
        locationId: row.locationId,
        outletId: row.location.outletId,
        usableAvailable: usableAvailableAtLocation,
      };
    });
    const routingAvailability = selectedOutletId
      ? availabilityByLocation.filter(
          (row) => row.outletId === selectedOutletId,
        )
      : availabilityByLocation;
    const routingLocationIds = new Set(
      routingAvailability.map((row) => row.locationId),
    );
    const posAvailable = routingAvailability.reduce(
      (sum, row) => sum.plus(row.usableAvailable),
      new Prisma.Decimal(0),
    );
    const primaryStoreInSelectedOutlet = Boolean(
      operationalPrimaryId && routingLocationIds.has(operationalPrimaryId),
    );
    const primaryUsableAvailable = primaryStoreInSelectedOutlet
      ? inventoryQuantity(
          routingAvailability.find(
            (row) => row.locationId === operationalPrimaryId,
          )?.usableAvailable || 0,
        )
      : new Prisma.Decimal(0);
    const sameOutletFallbackAvailable = Prisma.Decimal.max(
      posAvailable.minus(primaryUsableAvailable),
      new Prisma.Decimal(0),
    );
    const legacyUnassignedUsable = selectedOutletId
      ? availabilityByLocation
          .filter((row) => !row.outletId)
          .reduce(
            (sum, row) => sum.plus(row.usableAvailable),
            new Prisma.Decimal(0),
          )
      : new Prisma.Decimal(0);
    const outsideSelectedOutletUsable = selectedOutletId
      ? availabilityByLocation
          .filter(
            (row) =>
              Boolean(row.outletId) && row.outletId !== selectedOutletId,
          )
          .reduce(
            (sum, row) => sum.plus(row.usableAvailable),
            new Prisma.Decimal(0),
          )
      : new Prisma.Decimal(0);

    const primaryReorderPolicy = operationalPrimaryId
      ? reorderPolicies.find(
          (policy) =>
            policy.isActive && policy.locationId === operationalPrimaryId,
        ) || null
      : null;
    const lowStockLimit = inventoryQuantity(
      primaryReorderPolicy?.reorderPoint ?? 0,
    );
    const stockStatus =
      usableAvailable.lte(0)
        ? physical.gt(0)
          ? 'BLOCKED'
          : 'OUT'
        : expiredPhysical.gt(0) || missingExpiryPhysical.gt(0)
          ? 'EXPIRY_RISK'
          : lowStockLimit.gt(0) && usableAvailable.lte(lowStockLimit)
            ? 'LOW'
            : 'HEALTHY';

    const storeBalances = balances.map((row) => {
      const onHand = inventoryQuantity(row.quantityOnHand);
      const rowReserved = inventoryQuantity(row.quantityReserved);
      const rowAvailable = Prisma.Decimal.max(
        onHand.minus(rowReserved),
        new Prisma.Decimal(0),
      );
      return {
        id: row.id,
        locationId: row.locationId,
        locationName: row.location.name,
        locationCode: row.location.code,
        locationKind: row.location.kind,
        locationScope: row.location.scope,
        outletId: row.location.outletId,
        outletName: row.location.outlet?.name || null,
        isPrimary: row.locationId === operationalPrimaryId,
        isSelectedOutlet:
          Boolean(selectedOutletId) &&
          row.location.outletId === selectedOutletId,
        physical: onHand.toString(),
        reserved: rowReserved.toString(),
        available: rowAvailable.toString(),
        averageUnitCost: inventoryUnitCost(row.averageUnitCost).toString(),
        stockValue: onHand
          .mul(inventoryUnitCost(row.averageUnitCost))
          .toString(),
        lastMovementAt: row.lastMovementAt,
      };
    });

    const reservationSummary = Object.values(InventoryReservationStatus).reduce(
      (acc, status) => {
        acc[status] = { count: 0, quantity: '0' };
        return acc;
      },
      {} as Record<
        InventoryReservationStatus,
        { count: number; quantity: string }
      >,
    );
    for (const status of Object.values(InventoryReservationStatus)) {
      const aggregate = reservationAggregateByStatus.get(status);
      reservationSummary[status] = {
        count: aggregate?._count._all || 0,
        quantity: inventoryQuantity(aggregate?._sum.quantity).toString(),
      };
    }

    const movementSummary = movementGroups.map((row) => {
      const quantity = inventoryQuantity(row._sum.quantity);
      const totalCost = new Prisma.Decimal(row._sum.totalCost || 0);
      const kind = row.movementKind || null;
      const outboundKinds = new Set<InventoryStockMovementKind>([
        InventoryStockMovementKind.ISSUE,
        InventoryStockMovementKind.CONSUMPTION,
        InventoryStockMovementKind.TRANSFER_OUT,
        InventoryStockMovementKind.RETURN_TO_SUPPLIER,
        InventoryStockMovementKind.WASTAGE,
        InventoryStockMovementKind.ADJUSTMENT_OUT,
        InventoryStockMovementKind.STOCK_COUNT_VARIANCE_OUT,
      ]);
      const netQuantity =
        kind && outboundKinds.has(kind) ? quantity.negated() : quantity;
      return {
        movementKind: kind,
        count: row._count._all,
        quantity: quantity.toString(),
        netQuantity: netQuantity.toString(),
        totalCost: totalCost.toString(),
      };
    });

    return {
      item: {
        ...item,
        locationId: operationalPrimaryId,
        location: operationalPrimary,
        currentStock: physical,
        lowStockLimit,
        businessProjectedStock: projectionPhysical,
        businessDefaultLowStockLimit: inventoryQuantity(item.lowStockLimit),
      },
      stock: {
        unit: item.stockUnit?.value || item.unit,
        physical: physical.toString(),
        reserved: reserved.toString(),
        available: available.toString(),
        usablePhysical: usablePhysical.toString(),
        usableAvailable: usableAvailable.toString(),
        expiredPhysical: expiredPhysical.toString(),
        missingExpiryPhysical: missingExpiryPhysical.toString(),
        quarantinedPhysical: quarantinedPhysical.toString(),
        projectedPhysical: projectionPhysical.toString(),
        projectedPhysicalScope: 'BUSINESS_LEGACY',
        businessBalancePhysical: businessBalancePhysical.toString(),
        balancePhysical: balancePhysical.toString(),
        draftReservationTotal: draftReservationTotal.toString(),
        balanceReserved: balanceReserved.toString(),
        stockValue:
          canonicalValue === null || canonicalValue === undefined
            ? null
            : canonicalValue.toString(),
        valuationIncomplete,
        averageUnitCost: averageUnitCost.toString(),
        lowStockLimit: lowStockLimit.toString(),
        status: stockStatus,
        primaryStoreId: operationalPrimaryId,
        primaryStoreName: operationalPrimary?.name || null,
        primaryAvailable: primaryBalance
          ? Prisma.Decimal.max(
              inventoryQuantity(primaryBalance.quantityOnHand).minus(
                inventoryQuantity(primaryBalance.quantityReserved),
              ),
              new Prisma.Decimal(0),
            ).toString()
          : null,
        otherStoresAvailable: otherStoresAvailable.toString(),
        selectedOutletId: outletId,
        primaryStoreInSelectedOutlet,
        primaryUsableAvailable: primaryUsableAvailable.toString(),
        sameOutletFallbackAvailable: sameOutletFallbackAvailable.toString(),
        posAvailable: posAvailable.toString(),
        legacyUnassignedUsable: legacyUnassignedUsable.toString(),
        outsideSelectedOutletUsable: outsideSelectedOutletUsable.toString(),
      },
      integrity: {
        projectionScope: 'BUSINESS_LEGACY_VS_BUSINESS_BALANCES',
        projectionMatchesStoreBalances:
          projectionPhysical.eq(businessBalancePhysical),
        projectionDelta: projectionPhysical
          .minus(businessBalancePhysical)
          .toString(),
        reservationLedgerMatchesBalance:
          !balances.length || draftReservationTotal.eq(balanceReserved),
        reservationDelta: draftReservationTotal.minus(balanceReserved).toString(),
        hasStoreBalances: balances.length > 0,
      },
      stores: storeBalances,
      reservations: reservations.map((row) => {
        const order = orderById.get(row.orderId) || null;
        const orderItem = orderItemById.get(row.orderItemId) || null;
        return {
          ...row,
          order: order
            ? {
                id: order.id,
                orderNumber: order.orderNumber,
                status: order.status,
                tableId: order.tableId,
                tableName: order.table?.name || null,
                createdAt: order.createdAt,
                updatedAt: order.updatedAt,
              }
            : null,
          orderItem: orderItem
            ? {
                id: orderItem.id,
                status: orderItem.status,
                quantity: orderItem.quantity,
                name:
                  orderItem.menuItem?.name ||
                  orderItem.customName ||
                  'Order item',
                createdAt: orderItem.createdAt,
                updatedAt: orderItem.updatedAt,
              }
            : null,
        };
      }),
      reservationSummary,
      movements: movements.map((movement) => ({
        ...movement,
        actor: movement.performedByUserId
          ? actorById.get(movement.performedByUserId) || null
          : null,
        sourceDocument: movement.documentLine?.document || null,
        netQuantity: inventoryQuantity(movement.stockAfter)
          .minus(inventoryQuantity(movement.stockBefore))
          .toString(),
      })),
      movementSummary,
      documents: documentLines,
      batches: batches.map((batch) => {
        const operationalState = this.inventoryBatchOperationalState({
          quantityRemaining: batch.quantityRemaining,
          expiryDate: batch.expiryDate,
          item: { expiryTracking: item.expiryTracking },
        });
        const sourceMovement = batch.stockMovements[0] || null;
        const sourceDocument = sourceMovement?.documentLine?.document || null;
        const goodsReceipt = sourceDocument?.procurementGoodsReceipt || null;
        const supplierReplacement =
          sourceDocument?.procurementSupplierReplacement || null;
        const sourceReferenceType =
          sourceMovement?.referenceType || sourceDocument?.referenceType || null;
        const supplierResolutions = batch.procurementSupplierReturnLines.map(
          (line) => ({
            ...line.supplierReturn,
            supplierReturnLineId: line.id,
            returnQuantity: line.returnQuantity,
            supplierReturnLineCreatedAt: line.createdAt,
          }),
        );
        const activeSupplierResolution =
          supplierResolutions.find(
            (resolution) =>
              ['DRAFT', 'SUBMITTED', 'APPROVED', 'POSTED'].includes(
                String(resolution.status),
              ) && String(resolution.resolutionStatus) === 'PENDING',
          ) || null;
        const {
          stockMovements: _sourceMovements,
          procurementSupplierReturnLines: _supplierReturnLines,
          ...batchWithoutResolutionInternals
        } = batch;
        return {
          ...batchWithoutResolutionInternals,
          operationalState,
          daysToExpiry: this.inventoryBatchDaysToExpiry(batch.expiryDate),
          quarantinedQuantity: inventoryQuantity(
            quarantineByBatch.get(batch.id) || 0,
          ).toString(),
          activeQuarantines: quarantineHolds.filter(
            (hold) => hold.batchId === batch.id,
          ),
          isFefoEligible:
            (operationalState === 'USABLE' ||
              operationalState === 'EXPIRING') &&
            inventoryQuantity(batch.quantityRemaining)
              .minus(inventoryQuantity(quarantineByBatch.get(batch.id) || 0))
              .gt(0),
          receivedSource: sourceMovement
            ? {
                movementId: sourceMovement.id,
                documentId: sourceDocument?.id || null,
                documentNo: sourceDocument?.documentNo || null,
                referenceType: sourceReferenceType,
                referenceId:
                  sourceMovement.referenceId ||
                  sourceDocument?.referenceId ||
                  null,
                goodsReceiptId: goodsReceipt?.id || null,
                receiptNumber: goodsReceipt?.receiptNumber || null,
                purchaseOrderId: goodsReceipt?.purchaseOrder?.id || null,
                purchaseOrderNumber:
                  goodsReceipt?.purchaseOrder?.poNumber || null,
                supplierId:
                  goodsReceipt?.purchaseOrder?.supplierId ||
                  batch.supplierId ||
                  null,
                supplierName:
                  goodsReceipt?.purchaseOrder?.supplier?.name ||
                  batch.supplier?.name ||
                  null,
                supplierReturnNumber:
                  supplierReplacement?.returnNumber || null,
                receivedAt:
                  goodsReceipt?.receiptDate ||
                  supplierReplacement?.replacementReceivedAt ||
                  sourceDocument?.postedAt ||
                  sourceMovement.createdAt,
                authorityOwner:
                  sourceReferenceType &&
                  String(sourceReferenceType).toUpperCase().startsWith(
                    'PROCUREMENT_',
                  )
                    ? 'Procurement'
                    : 'Inventory',
              }
            : null,
          supplierResolutions,
          activeSupplierResolution,
        };
      }),
      counts: countLines,
      conversions,
      reorderPolicies,
      procurementReceipts: procurementReceiptLines,
      auditEvents,
      limits: {
        reservations: 100,
        movements: 100,
        documents: 100,
        batches: 100,
        counts: 100,
        procurementReceipts: 100,
        auditEvents: 100,
      },
    };
  }

  async deleteItemPermanently(
    businessId: string,
    id: string,
    actor?: { userId?: string; email?: string },
  ) {
    const lifecycle = await this.itemLifecycle(businessId, id);
    if (!lifecycle.isTrashed) {
      throw new ConflictException({
        code: 'INVENTORY_ITEM_PERMANENT_DELETE_REQUIRES_TRASH',
        message: 'Move the Inventory item to Trash before permanent deletion.',
      });
    }
    if (!lifecycle.canPermanentDelete) {
      throw new ConflictException({
        code: 'INVENTORY_ITEM_PERMANENT_DELETE_BLOCKED',
        message:
          'This item has operational or master-data history and must be retained in Trash. Historical Inventory records are never destructively removed.',
        usage: lifecycle.usage,
      });
    }

    return this.prisma.$transaction(async (tx) => {
      await tx.inventoryItemUnitConversion.deleteMany({
        where: { businessId, itemId: id },
      });
      await tx.inventoryReorderPolicy.deleteMany({
        where: { businessId, itemId: id },
      });
      await tx.inventoryStockBalance.deleteMany({
        where: { businessId, itemId: id },
      });
      const deleted = await tx.inventoryItem.delete({ where: { id } });
      await tx.inventoryAuditEvent.create({
        data: {
          businessId,
          entityType: 'InventoryItem',
          entityId: id,
          action: 'PERMANENTLY_DELETED_UNUSED',
          actorUserId: actor?.userId || null,
          actorName: actor?.email || actor?.userId || 'System',
          before: {
            name: deleted.name,
            section: deleted.section,
            unit: deleted.unit,
          },
          metadata: {
            rule: 'Never-used trashed master data only',
          },
        },
      });
      return { id, deleted: true };
    });
  }

  private async assertItemCanBeTrashed(businessId: string, id: string) {
    const item = await this.ensureItem(businessId, id);
    const [
      balances,
      activeReservation,
      openDocument,
      openCount,
      remainingBatch,
      activeRecipeProjection,
    ] = await Promise.all([
      this.prisma.inventoryStockBalance.findMany({
        where: { businessId, itemId: id },
        select: { quantityOnHand: true, quantityReserved: true },
      }),
      this.prisma.inventoryStockReservation.findFirst({
        where: {
          businessId,
          inventoryItemId: id,
          status: InventoryReservationStatus.DRAFT,
        },
        select: { id: true },
      }),
      this.prisma.inventoryStockDocument.findFirst({
        where: {
          businessId,
          status: {
            in: [
              InventoryStockDocumentStatus.DRAFT,
              InventoryStockDocumentStatus.SUBMITTED,
              InventoryStockDocumentStatus.APPROVED,
            ],
          },
          lines: { some: { itemId: id } },
        },
        select: { id: true, documentNo: true, status: true },
      }),
      this.prisma.inventoryStockCount.findFirst({
        where: {
          businessId,
          status: {
            in: [
              InventoryStockCountStatus.DRAFT,
              InventoryStockCountStatus.IN_PROGRESS,
              InventoryStockCountStatus.SUBMITTED,
              InventoryStockCountStatus.APPROVED,
            ],
          },
          lines: { some: { itemId: id } },
        },
        select: { id: true, countNo: true, status: true },
      }),
      this.prisma.inventoryStockBatch.findFirst({
        where: {
          businessId,
          itemId: id,
          quantityRemaining: { gt: 0 },
        },
        select: { id: true, batchNo: true, quantityRemaining: true },
      }),
      this.prisma.inventoryRecipeIngredient.findFirst({
        where: {
          businessId,
          inventoryItemId: id,
          isActive: true,
        },
        select: { id: true, menuItemId: true },
      }),
    ]);

    const onHand = balances.reduce(
      (sum, row) => sum.plus(inventoryQuantity(row.quantityOnHand)),
      new Prisma.Decimal(0),
    );
    const reserved = balances.reduce(
      (sum, row) => sum.plus(inventoryQuantity(row.quantityReserved)),
      new Prisma.Decimal(0),
    );
    const legacyProjection = inventoryQuantity(item.currentStock);

    const blockers: string[] = [];
    if (!onHand.eq(0) || !legacyProjection.eq(0)) {
      blockers.push(
        `Stock on hand must be zero before trashing this item (canonical ${onHand.toString()}, projected ${legacyProjection.toString()}).`,
      );
    }
    if (!reserved.eq(0) || activeReservation) {
      blockers.push('Release or complete active stock reservations first.');
    }
    if (openDocument) {
      blockers.push(
        `Complete or cancel open Inventory document ${openDocument.documentNo}.`,
      );
    }
    if (openCount) {
      blockers.push(
        `Complete or cancel physical count ${openCount.countNo}.`,
      );
    }
    if (remainingBatch) {
      blockers.push(
        'Remaining batch/lot quantity must be consumed, transferred, wasted or reconciled first.',
      );
    }
    if (activeRecipeProjection) {
      blockers.push(
        'This item is used by an active Recipe & Costing projection. Remove or replace it in Recipe & Costing first.',
      );
    }

    if (blockers.length) {
      throw new ConflictException({
        code: 'INVENTORY_ITEM_TRASH_BLOCKED',
        message:
          'Inventory item cannot be moved to Trash until all physical-stock and workflow dependencies are cleared.',
        blockers,
      });
    }

    return item;
  }

  async trashItem(businessId: string, id: string) {
    await this.assertItemCanBeTrashed(businessId, id);
    return this.prisma.inventoryItem.update({
      where: { id },
      data: { isTrashed: true, isActive: false },
    });
  }

  async deleteItem(businessId: string, id: string) {
    return this.trashItem(businessId, id);
  }

  async restoreItem(businessId: string, id: string) {
    const item = await this.prisma.inventoryItem.findFirst({
      where: { id, businessId, isTrashed: true },
    });
    if (!item) {
      throw new NotFoundException('Trashed inventory item not found');
    }
    return this.prisma.inventoryItem.update({
      where: { id },
      data: { isTrashed: false, isActive: true },
    });
  }

  async stockAction(
    _businessId: string,
    _userId: string,
    _dto: StockActionDto,
  ) {
    throw new ConflictException({
      code: 'INVENTORY_LEGACY_STOCK_ACTION_RETIRED',
      message:
        'Legacy direct stock actions are retired. Use Inventory Operations to create a Draft stock document, then Submit, Approve and Post it. Use Physical Counts for verified quantity corrections.',
    });
  }

  async batches(
    businessId: string,
    itemId?: string,
    selectedOutletId?: string | null,
  ) {
  const outletId = await this.resolveSelectedInventoryOutletId(
    businessId,
    selectedOutletId,
  );
  return this.prisma.inventoryStockBatch.findMany({
    where: {
      businessId,
      ...(itemId ? { itemId } : {}),
      location: { is: { outletId } },
    },
    include: {
      item: true,
      supplier: true,
      location: true,
    },
    orderBy: { createdAt: 'desc' },
  });
}
async expiryAlerts(
  businessId: string,
  days = 30,
  selectedOutletId?: string | null,
) {
  const outletId = await this.resolveSelectedInventoryOutletId(
    businessId,
    selectedOutletId,
  );
  const now = new Date();
  const untilDate = new Date();
  untilDate.setDate(now.getDate() + days);

  return this.prisma.inventoryStockBatch.findMany({
    where: {
      businessId,
      location: { is: { outletId } },
      quantityRemaining: {
        gt: 0,
      },
      OR: [
        {
          expiryDate: {
            not: null,
            lte: untilDate,
          },
        },
        {
          expiryDate: null,
          item: { is: { expiryTracking: true } },
        },
      ],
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
async movements(
  businessId: string,
  itemId?: string,
  selectedOutletId?: string | null,
) {
  const outletId = await this.resolveSelectedInventoryOutletId(
    businessId,
    selectedOutletId,
  );
  return this.prisma.inventoryStockMovement.findMany({
    where: {
      businessId,
      ...(itemId ? { itemId } : {}),
      location: { is: { outletId } },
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

async lowStockItems(
  businessId: string,
  selectedOutletId?: string | null,
) {
  const items = await this.items(businessId, undefined, selectedOutletId);
  return items.filter((item) => {
    const availableStock = this.toNumber((item as any).availableStock ?? item.currentStock);
    const lowStockLimit = this.toNumber(item.lowStockLimit);
    return availableStock > 0 && lowStockLimit > 0 && availableStock <= lowStockLimit;
  });
}

async outOfStockItems(
  businessId: string,
  selectedOutletId?: string | null,
) {
  const items = await this.items(businessId, undefined, selectedOutletId);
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
  async createRecipe(
    _businessId: string,
    _dto: CreateRecipeIngredientDto,
  ) {
    throw new ConflictException({
      code: 'INVENTORY_RECIPE_WRITE_RECIPE_COSTING_OWNED',
      message:
        'Recipe mapping is managed in Recipe & Costing. Inventory exposes the approved recipe projection for stock consumption but cannot create it.',
    });
  }

  async updateRecipe(
    _businessId: string,
    _id: string,
    _dto: UpdateRecipeIngredientDto,
  ) {
    throw new ConflictException({
      code: 'INVENTORY_RECIPE_WRITE_RECIPE_COSTING_OWNED',
      message:
        'Recipe mapping is managed in Recipe & Costing. Update the recipe there.',
    });
  }

  async deleteRecipe(_businessId: string, _id: string) {
    throw new ConflictException({
      code: 'INVENTORY_RECIPE_WRITE_RECIPE_COSTING_OWNED',
      message:
        'Recipe mapping is managed in Recipe & Costing. Remove or replace the ingredient there.',
    });
  }

  async summary(
    businessId: string,
    selectedOutletId?: string | null,
  ) {
    const outletId = await this.resolveSelectedInventoryOutletId(
      businessId,
      selectedOutletId,
    );
    const items = await this.items(businessId, undefined, outletId);
    const totalItems = items.length;
    const activeItems = items.filter((item) => item.isActive).length;
    const lowStockItems = items.filter((item) => {
      const availableStock = this.toNumber(
        (item as any).availableStock ?? item.currentStock,
      );
      const lowStockLimit = this.toNumber(item.lowStockLimit);
      return availableStock > 0 && lowStockLimit > 0 && availableStock <= lowStockLimit;
    }).length;
    const outOfStockItems = items.filter((item) => {
      const availableStock = this.toNumber(
        (item as any).availableStock ?? item.currentStock,
      );
      return availableStock <= 0;
    }).length;
    const remainingBatches = await this.prisma.inventoryStockBatch.findMany({
      where: {
        businessId,
        quantityRemaining: { gt: 0 },
        location: { is: { outletId } },
        item: { isTrashed: false, isActive: true },
      },
      select: {
        itemId: true,
        quantityRemaining: true,
        unitCost: true,
      },
    });
    const valuation = calculateCanonicalInventoryStockValue(
      items.map((item) => ({
        id: item.id,
        batchTracking: item.batchTracking,
        currentStock: item.currentStock,
        costPrice: item.costPrice,
      })),
      remainingBatches,
    );
    const reservedStock = items.reduce(
      (sum, item) => sum + this.toNumber((item as any).reservedStock),
      0,
    );
    const availableStock = items.reduce(
      (sum, item) =>
        sum +
        this.toNumber(
          (item as any).availableStock ?? item.currentStock,
        ),
      0,
    );
    return {
      outletId,
      totalItems,
      activeItems,
      lowStockItems,
      outOfStockItems,
      stockValue: Number(valuation.value),
      valuationIncompleteItems: valuation.incompleteItemIds.length,
      reservedStock,
      availableStock,
    };
  }

}
