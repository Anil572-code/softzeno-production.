import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  HsClassificationScope,
  HsClassificationSourceType,
  MenuItemFiscalOrigin,
  OrderItemStatus,
  OrderStatus,
  ProductionTicketType,
  Prisma,
  TaxClassificationSource,
  TaxTreatment,
} from '@prisma/client';
import { PrismaService } from '../../../database/prisma/prisma.service';
import {
  buildPaginationMeta,
  parsePagination,
  resolvePaginationForTotal,
} from '../../../common/utils/pagination.util';
import {
  buildMenuItemPosTaxReadyWhere,
  getMenuItemTaxReadiness,
  isMenuItemTaxReadyForPOS,
} from '../../../common/utils/menu-tax-readiness.util';
import { CreateMenuCategoryDto } from '../dto/create-menu-category.dto';
import { UpdateMenuCategoryDto } from '../dto/update-menu-category.dto';
import { CreateMenuTypeDto } from '../dto/create-menu-type.dto';
import { UpdateMenuTypeDto } from '../dto/update-menu-type.dto';
import { CreateMenuItemDto } from '../dto/create-menu-item.dto';
import { UpdateMenuItemDto } from '../dto/update-menu-item.dto';
import { UpdateMenuItemTaxClassificationDto } from '../dto/update-menu-item-tax-classification.dto';
import {
  AdoptMenuItemFromOutletDto,
  CreateCustomHsClassificationDto,
  CreateMenuItemEditorDto,
  MenuItemEditorTaxSetupDto,
  MenuItemVatChangeReasonCode,
  UpdateMenuItemEditorDto,
  UpdateMenuItemOutletDistributionDto,
} from '../dto/save-menu-item-editor.dto';
import { StaffPermissionService } from '../../staff/services/staff-permission.service';
import {
  MenuItemsQueryDto,
  type MenuItemSort,
} from '../dto/menu-items-query.dto';
import {
  MenuTrashMutationDto,
  MenuTrashQueryDto,
  type MenuTrashSection,
  type MenuTrashSort,
} from '../dto/menu-trash.dto';
type DepartmentPayload = {
  name?: string;
  ticketType?: ProductionTicketType | 'KOT' | 'BOT' | string;
  printerName?: string | null;
  isActive?: boolean;
  sortOrder?: number;
  changeReason?: string;
  confirmed?: boolean;
};
type DepartmentActor = {
  id?: string;
  userId?: string;
  email?: string | null;
  name?: string | null;
  fullName?: string | null;
  role?: string | null;
};
type SystemProductionDepartmentKey = 'KITCHEN' | 'BAR';
type MenuTaxClassificationUser = {
  id?: string;
  userId?: string;
  businessId?: string | null;
  email?: string | null;
  name?: string | null;
  fullName?: string | null;
  role?: string | null;
};
type PreparedMenuEditorTaxSetup = {
  treatment: TaxTreatment;
  suppliedTaxRate: number | null | undefined;
  expectedVatProfileUpdatedAt: string | null;
  classificationCode: string | null;
  reasonCode: MenuItemVatChangeReasonCode | null;
  reasonNote: string;
  expectedVersion: number;
  userId: string | null;
  userEmail: string | null;
  userName: string | null;
};
@Injectable()
export class MenuService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly staffPermissionService: StaffPermissionService,
  ) {}

  private taxSetupRequiredForPosError(itemName?: string) {
    const cleanName = this.cleanText(itemName);
    return new BadRequestException({
      code: 'MENU_ITEM_TAX_SETUP_REQUIRED_FOR_POS',
      message: cleanName
        ? `Complete the tax setup for "${cleanName}" before showing it in POS.`
        : 'Complete the item tax setup before showing it in POS.',
      itemName: cleanName || null,
    });
  }

  private assertMenuItemTaxReadyForPOS(item: {
    name?: string | null;
    taxTreatment: TaxTreatment | null;
    taxRate: Prisma.Decimal | null;
    taxClassificationSource: TaxClassificationSource | null;
    taxClassificationVersion: number | null;
    taxClassificationEffectiveFrom: Date | null;
  }) {
    if (!isMenuItemTaxReadyForPOS(item)) {
      throw this.taxSetupRequiredForPosError(item.name ?? undefined);
    }
  }

  private async requireActiveBusinessOutlet(
    businessId: string,
    outletId: string,
  ) {
    const cleanOutletId = this.cleanText(outletId);
    if (!cleanOutletId) {
      throw new BadRequestException({
        code: 'OUTLET_CONTEXT_REQUIRED',
        message: 'Select an outlet before managing operational menu configuration.',
      });
    }

    const outlet = await this.prisma.outlet.findFirst({
      where: {
        id: cleanOutletId,
        businessId,
        status: 'ACTIVE',
      },
      select: {
        id: true,
        name: true,
        code: true,
      },
    });

    if (!outlet) {
      throw new NotFoundException({
        code: 'OUTLET_CONTEXT_INVALID',
        message: 'The selected outlet is unavailable for this business.',
      });
    }

    return outlet;
  }

  private async requireActiveBusinessOutletTx(
    tx: Prisma.TransactionClient,
    businessId: string,
    outletId: string,
  ) {
    const cleanOutletId = this.cleanText(outletId);
    if (!cleanOutletId) {
      throw new BadRequestException({
        code: 'OUTLET_CONTEXT_REQUIRED',
        message: 'Select an outlet before managing operational menu configuration.',
      });
    }

    const outlet = await tx.outlet.findFirst({
      where: {
        id: cleanOutletId,
        businessId,
        status: 'ACTIVE',
      },
      select: {
        id: true,
        name: true,
        code: true,
      },
    });

    if (!outlet) {
      throw new NotFoundException({
        code: 'OUTLET_CONTEXT_INVALID',
        message: 'The selected outlet is unavailable for this business.',
      });
    }

    return outlet;
  }

  private outletAssignmentAuditState(
    assignment:
      | {
          outletId: string;
          isAvailable: boolean;
          showInPOS: boolean;
          priceOverride: Prisma.Decimal | number | string;
          recordVersion?: number | null;
        }
      | null
      | undefined,
  ) {
    if (!assignment) {
      return null;
    }

    return {
      outletId: assignment.outletId,
      isAvailable: assignment.isAvailable,
      showInPOS: assignment.showInPOS,
      sellingPrice: String(assignment.priceOverride),
      recordVersion: assignment.recordVersion ?? null,
    };
  }

  private async assertMenuItemOutletRemovalSafeTx(
    tx: Prisma.TransactionClient,
    businessId: string,
    outletId: string,
    menuItemId: string,
  ) {
    const activeOrderReference = await tx.orderItem.findFirst({
      where: {
        businessId,
        menuItemId,
        status: { not: OrderItemStatus.CANCELLED },
        order: {
          businessId,
          status: {
            notIn: [OrderStatus.COMPLETED, OrderStatus.CANCELLED],
          },
          businessDay: {
            is: {
              businessId,
              outletId,
            },
          },
        },
      },
      select: {
        id: true,
        orderId: true,
      },
    });

    if (activeOrderReference) {
      throw new ConflictException({
        code: 'MENU_OUTLET_ASSIGNMENT_ACTIVE_ORDER_CONFLICT',
        message:
          'This menu item is still referenced by an active order in the selected outlet. Complete or cancel the operational order before removing the outlet assignment.',
        orderId: activeOrderReference.orderId,
      });
    }
  }

  private async writeMenuOutletAssignmentAuditTx(
    tx: Prisma.TransactionClient,
    businessId: string,
    actor: MenuTaxClassificationUser,
    sourceOutletId: string,
    menuItemId: string,
    targetOutletId: string,
    before:
      | {
          outletId: string;
          isAvailable: boolean;
          showInPOS: boolean;
          priceOverride: Prisma.Decimal;
          recordVersion: number;
        }
      | null,
    after:
      | {
          outletId: string;
          isAvailable: boolean;
          showInPOS: boolean;
          priceOverride: Prisma.Decimal;
          recordVersion: number;
        }
      | null,
    reason: string,
  ) {
    const beforeState = this.outletAssignmentAuditState(before);
    const afterState = this.outletAssignmentAuditState(after);

    let action = 'MENU_OUTLET_CONFIG_CHANGED';
    if (!before && after) {
      action = 'MENU_OUTLET_ASSIGNED';
    } else if (before && !after) {
      action = 'MENU_OUTLET_UNASSIGNED';
    } else if (before && after) {
      const priceChanged =
        String(before.priceOverride) !== String(after.priceOverride);
      const availabilityChanged =
        before.isAvailable !== after.isAvailable;
      const visibilityChanged =
        before.showInPOS !== after.showInPOS;

      if (priceChanged && !availabilityChanged && !visibilityChanged) {
        action = 'MENU_OUTLET_PRICE_CHANGED';
      } else if (!priceChanged && availabilityChanged && !visibilityChanged) {
        action = 'MENU_OUTLET_AVAILABILITY_CHANGED';
      } else if (!priceChanged && !availabilityChanged && visibilityChanged) {
        action = 'MENU_OUTLET_POS_VISIBILITY_CHANGED';
      }
    }

    await this.writeCatalogAudit(
      tx,
      businessId,
      actor,
      action,
      'MenuItem',
      menuItemId,
      `Outlet menu configuration changed for target outlet ${targetOutletId}.`,
      beforeState,
      afterState,
      {
        sourceOutletId,
        targetOutletId,
        reason,
        authority: 'MENU_OUTLET_OPERATIONAL_CONFIG',
      },
    );
  }

  private async setCurrentOutletAssignmentTx(
    tx: Prisma.TransactionClient,
    businessId: string,
    sourceOutletId: string,
    menuItemId: string,
    actor: MenuTaxClassificationUser,
    input: {
      assigned: boolean;
      isAvailable: boolean;
      showInPOS: boolean;
      sellingPrice: number;
      reason: string;
    },
  ) {
    await this.requireActiveBusinessOutletTx(
      tx,
      businessId,
      sourceOutletId,
    );

    const existing = await tx.menuItemOutletAssignment.findUnique({
      where: {
        businessId_menuItemId_outletId: {
          businessId,
          menuItemId,
          outletId: sourceOutletId,
        },
      },
    });

    if (!input.assigned) {
      if (!existing) {
        return null;
      }

      await this.assertMenuItemOutletRemovalSafeTx(
        tx,
        businessId,
        sourceOutletId,
        menuItemId,
      );

      await tx.menuItemOutletAssignment.delete({
        where: { id: existing.id },
      });

      await this.writeMenuOutletAssignmentAuditTx(
        tx,
        businessId,
        actor,
        sourceOutletId,
        menuItemId,
        sourceOutletId,
        existing,
        null,
        input.reason,
      );

      return null;
    }

    const sellingPrice = new Prisma.Decimal(input.sellingPrice);
    if (sellingPrice.lte(0)) {
      throw new BadRequestException(
        'Current outlet selling price must be greater than 0.',
      );
    }

    const unchanged =
      existing !== null &&
      existing.isAvailable === input.isAvailable &&
      existing.showInPOS === input.showInPOS &&
      existing.priceOverride.eq(sellingPrice);

    const next = unchanged
      ? existing
      : existing
        ? await tx.menuItemOutletAssignment.update({
            where: { id: existing.id },
            data: {
              isAvailable: input.isAvailable,
              showInPOS: input.showInPOS,
              priceOverride: sellingPrice,
              recordVersion: { increment: 1 },
            },
          })
        : await tx.menuItemOutletAssignment.create({
            data: {
              businessId,
              menuItemId,
              outletId: sourceOutletId,
              isAvailable: input.isAvailable,
              showInPOS: input.showInPOS,
              priceOverride: sellingPrice,
            },
          });

    const beforeState = this.outletAssignmentAuditState(existing);
    const afterState = this.outletAssignmentAuditState(next);

    if (JSON.stringify(beforeState) !== JSON.stringify(afterState)) {
      await this.writeMenuOutletAssignmentAuditTx(
        tx,
        businessId,
        actor,
        sourceOutletId,
        menuItemId,
        sourceOutletId,
        existing,
        next,
        input.reason,
      );
    }

    return next;
  }

  private serializeMenuItemRegisterRow<
    T extends {
      price: Prisma.Decimal;
      isAvailable: boolean;
      showInPOS: boolean;
      outletAssignments?: Array<{
        isAvailable: boolean;
        showInPOS: boolean;
        priceOverride: Prisma.Decimal;
      }>;
      taxTreatment: TaxTreatment | null;
      taxRate: Prisma.Decimal | null;
      taxClassificationSource: TaxClassificationSource | null;
      taxClassificationVersion: number | null;
      taxClassificationEffectiveFrom: Date | null;
    },
  >(item: T) {
    const readiness = getMenuItemTaxReadiness(item);
    const assignment = item.outletAssignments?.[0] ?? null;
    const operationalShowInPOS = assignment?.showInPOS ?? false;
    return {
      ...item,
      outletAssigned: Boolean(assignment),
      price: assignment?.priceOverride ?? item.price,
      isAvailable: assignment?.isAvailable ?? false,
      configuredShowInPOS: operationalShowInPOS,
      showInPOS: operationalShowInPOS && readiness.ready,
      posTaxReady: readiness.ready,
      posVisibilityLocked: !readiness.ready,
      posReadinessCode: readiness.code,
    };
  }

  private async acquireCatalogLocks(
    tx: Prisma.TransactionClient,
    lockKeys: string[],
  ) {
    const keys = [...new Set(lockKeys.filter(Boolean))].sort();

    for (const lockKey of keys) {
      await tx.$queryRaw<Array<{ acquired: number }>>(Prisma.sql`
        WITH advisory_lock AS (
          SELECT pg_advisory_xact_lock(hashtext(${lockKey}))
        )
        SELECT 1::int AS "acquired"
        FROM advisory_lock
      `);
    }
  }

  private catalogDepartmentLock(
    businessId: string,
    departmentId: string,
  ) {
    return `menu-parent:department:${businessId}:${departmentId}`;
  }

  private catalogCategoryLock(
    businessId: string,
    categoryId: string,
  ) {
    return `menu-parent:category:${businessId}:${categoryId}`;
  }

  private catalogTypeLock(
    businessId: string,
    typeId: string,
  ) {
    return `menu-parent:type:${businessId}:${typeId}`;
  }

  private async acquireMenuParentLocks(
    tx: Prisma.TransactionClient,
    businessId: string,
    departmentId: string,
    categoryId: string,
    typeId?: string | null,
  ) {
    await this.acquireCatalogLocks(tx, [
      this.catalogDepartmentLock(businessId, departmentId),
      this.catalogCategoryLock(businessId, categoryId),
      ...(typeId
        ? [this.catalogTypeLock(businessId, typeId)]
        : []),
    ]);
  }

  private async acquireCatalogNameLock(
    tx: Prisma.TransactionClient,
    businessId: string,
    entityType: 'department' | 'category' | 'type',
    name: string,
    scopeId?: string | null,
  ) {
    const normalizedName = this.cleanText(name).toLocaleLowerCase();
    const normalizedScope = this.cleanText(scopeId);

    await this.acquireCatalogLocks(tx, [
      `menu-name:${entityType}:${businessId}:${normalizedScope}:${normalizedName}`,
    ]);
  }

  private async ensureUniqueDepartmentNameInTransaction(
    tx: Prisma.TransactionClient,
    businessId: string,
    name: string,
    excludeId?: string,
  ) {
    const duplicate = await tx.productionDepartment.findFirst({
      where: {
        businessId,
        name: {
          equals: name,
          mode: 'insensitive',
        },
        ...(excludeId ? { id: { not: excludeId } } : {}),
      },
      select: {
        id: true,
      },
    });

    if (duplicate) {
      throw new ConflictException(
        'Production department already exists',
      );
    }
  }

  private async ensureUniqueCategoryNameInTransaction(
    tx: Prisma.TransactionClient,
    businessId: string,
    departmentId: string,
    name: string,
    excludeId?: string,
  ) {
    const duplicate = await tx.menuCategory.findFirst({
      where: {
        businessId,
        departmentId,
        name: {
          equals: name,
          mode: 'insensitive',
        },
        ...(excludeId ? { id: { not: excludeId } } : {}),
      },
      select: {
        id: true,
      },
    });

    if (duplicate) {
      throw new ConflictException(
        'A menu category with this name already exists in the selected department',
      );
    }
  }

  private async ensureUniqueTypeNameInTransaction(
    tx: Prisma.TransactionClient,
    businessId: string,
    categoryId: string,
    name: string,
    excludeId?: string,
  ) {
    const duplicate = await tx.menuType.findFirst({
      where: {
        businessId,
        categoryId,
        name: {
          equals: name,
          mode: 'insensitive',
        },
        ...(excludeId ? { id: { not: excludeId } } : {}),
      },
      select: {
        id: true,
      },
    });

    if (duplicate) {
      throw new ConflictException(
        'Menu type already exists in this category',
      );
    }
  }

  private async ensureDepartmentCanBeDeactivatedInTransaction(
    tx: Prisma.TransactionClient,
    businessId: string,
    departmentId: string,
  ) {
    const activeItemCount = await tx.menuItem.count({
      where: {
        businessId,
        departmentId,
        isDeleted: false,
      },
    });

    if (activeItemCount > 0) {
      throw new ConflictException(
        'This department has menu items. Move or trash those items before deactivating it.',
      );
    }
  }

  private async ensureCategoryCanBeDeactivatedInTransaction(
    tx: Prisma.TransactionClient,
    businessId: string,
    categoryId: string,
  ) {
    const [activeItemCount, activeTypeCount] = await Promise.all([
      tx.menuItem.count({
        where: {
          businessId,
          categoryId,
          isDeleted: false,
        },
      }),
      tx.menuType.count({
        where: {
          businessId,
          categoryId,
          isActive: true,
          isDeleted: false,
        },
      }),
    ]);

    if (activeItemCount > 0) {
      throw new ConflictException(
        'This category has menu items. Move or trash those items before deactivating it.',
      );
    }

    if (activeTypeCount > 0) {
      throw new ConflictException(
        'This category has active types. Deactivate those types first.',
      );
    }
  }

  private async assertCategoryDepartmentCanChangeInTransaction(
    tx: Prisma.TransactionClient,
    businessId: string,
    categoryId: string,
    currentDepartmentId: string | null,
    nextDepartmentId: string,
  ) {
    if (currentDepartmentId === nextDepartmentId) {
      return;
    }

    const linkedItem = await tx.menuItem.findFirst({
      where: {
        businessId,
        categoryId,
      },
      select: {
        id: true,
        name: true,
        isDeleted: true,
      },
    });

    if (linkedItem) {
      throw new ConflictException({
        code: 'MENU_CATEGORY_DEPARTMENT_CHANGE_BLOCKED_BY_ITEMS',
        itemId: linkedItem.id,
        itemName: linkedItem.name,
        itemInTrash: linkedItem.isDeleted,
        message:
          'This category is already referenced by menu items. Move those items to categories in the target department before changing the category department.',
      });
    }
  }

  private async ensureTypeCanBeDeactivatedInTransaction(
    tx: Prisma.TransactionClient,
    businessId: string,
    typeId: string,
  ) {
    const activeItemCount = await tx.menuItem.count({
      where: {
        businessId,
        typeId,
        isDeleted: false,
      },
    });

    if (activeItemCount > 0) {
      throw new ConflictException(
        'This type has menu items. Move or trash those items before deactivating it.',
      );
    }
  }

  private async assertTypeCategoryCanChangeInTransaction(
    tx: Prisma.TransactionClient,
    businessId: string,
    typeId: string,
    currentCategoryId: string,
    nextCategoryId: string,
  ) {
    if (currentCategoryId === nextCategoryId) {
      return;
    }

    const linkedItem = await tx.menuItem.findFirst({
      where: {
        businessId,
        typeId,
      },
      select: {
        id: true,
        name: true,
        isDeleted: true,
      },
    });

    if (linkedItem) {
      throw new ConflictException({
        code: 'MENU_TYPE_CATEGORY_CHANGE_BLOCKED_BY_ITEMS',
        itemId: linkedItem.id,
        itemName: linkedItem.name,
        itemInTrash: linkedItem.isDeleted,
        message:
          'This menu type is already referenced by menu items. Move those items to another type before changing the type category.',
      });
    }
  }

  private async assertDepartmentTicketTypeMutableInTransaction(
    tx: Prisma.TransactionClient,
    businessId: string,
    departmentId: string,
    currentTicketType: ProductionTicketType,
    nextTicketType: ProductionTicketType,
  ) {
    if (currentTicketType === nextTicketType) {
      return;
    }

    const liveOrderItem = await tx.orderItem.findFirst({
      where: {
        businessId,
        status: {
          not: OrderItemStatus.CANCELLED,
        },
        menuItem: {
          departmentId,
        },
        order: {
          status: {
            in: [
              OrderStatus.OPEN,
              OrderStatus.SENT_TO_KITCHEN,
              OrderStatus.BILLED,
            ],
          },
        },
      },
      select: {
        id: true,
        order: {
          select: {
            id: true,
            orderNumber: true,
            status: true,
          },
        },
      },
    });

    if (liveOrderItem) {
      throw new ConflictException({
        code: 'PRODUCTION_DEPARTMENT_TICKET_TYPE_LIVE_ORDER_LOCKED',
        orderId: liveOrderItem.order.id,
        orderNumber: liveOrderItem.order.orderNumber,
        orderStatus: liveOrderItem.order.status,
        message:
          'This production department is already referenced by a live restaurant order. Finish the live order lifecycle before changing KOT/BOT routing type.',
      });
    }
  }

  private cleanText(value: unknown) {
    return String(value ?? '').trim();
  }

  private normalizeHsCode(value: unknown) {
    const text = this.cleanText(value).replace(/\s+/g, '');
    if (!text) return null;
    if (!/^[0-9]+(?:\.[0-9]+)*$/.test(text)) {
      throw new BadRequestException({
        code: 'MENU_ITEM_HS_CODE_INVALID',
        message: 'HS Code must contain digits only, with optional dot separators.',
      });
    }
    const digits = text.replace(/\D/g, '');
    if (digits.length < 4 || digits.length > 12) {
      throw new BadRequestException({
        code: 'MENU_ITEM_HS_CODE_INVALID',
        message: 'HS Code must contain between 4 and 12 digits.',
      });
    }
    return text;
  }

  private async resolveEditorHsSelection(
    tx: Prisma.TransactionClient,
    businessId: string,
    input: {
      fiscalOrigin?: MenuItemFiscalOrigin;
      hsClassificationId?: string | null;
      hsCode?: string | null;
    },
    current?: {
      fiscalOrigin: MenuItemFiscalOrigin;
      hsClassificationId: string | null;
      hsCode: string | null;
    } | null,
  ) {
    const selectionSpecified =
      input.fiscalOrigin !== undefined ||
      input.hsClassificationId !== undefined;

    if (!selectionSpecified) {
      if (input.hsCode !== undefined) {
        const code = this.normalizeHsCode(input.hsCode);
        return {
          fiscalOrigin: code
            ? MenuItemFiscalOrigin.IMPORTED_HS_APPLICABLE
            : MenuItemFiscalOrigin.LOCAL_PREPARED,
          hsClassificationId:
            code && current?.hsCode === code
              ? current.hsClassificationId
              : null,
          hsCode: code,
        };
      }

      return {
        fiscalOrigin:
          current?.fiscalOrigin ?? MenuItemFiscalOrigin.LOCAL_PREPARED,
        hsClassificationId: current?.hsClassificationId ?? null,
        hsCode: current?.hsCode ?? null,
      };
    }

    const fiscalOrigin =
      input.fiscalOrigin ??
      current?.fiscalOrigin ??
      MenuItemFiscalOrigin.LOCAL_PREPARED;

    if (fiscalOrigin === MenuItemFiscalOrigin.LOCAL_PREPARED) {
      return {
        fiscalOrigin,
        hsClassificationId: null,
        hsCode: null,
      };
    }

    const classificationId = this.cleanText(input.hsClassificationId);
    if (!classificationId) {
      throw new BadRequestException({
        code: 'MENU_ITEM_HS_CLASSIFICATION_REQUIRED',
        message:
          'Choose a saved HS classification before marking this item as imported / HS-applicable.',
      });
    }

    const classification = await tx.hsClassification.findFirst({
      where: {
        id: classificationId,
        OR: [
          { scope: HsClassificationScope.PLATFORM },
          {
            scope: HsClassificationScope.BUSINESS,
            businessId,
          },
        ],
      },
      select: {
        id: true,
        code: true,
        isActive: true,
      },
    });

    const retainingCurrentHistoricalClassification =
      Boolean(current?.hsClassificationId) &&
      current?.hsClassificationId === classificationId;

    if (
      !classification ||
      (!classification.isActive && !retainingCurrentHistoricalClassification)
    ) {
      throw new NotFoundException({
        code: 'MENU_ITEM_HS_CLASSIFICATION_INVALID',
        message:
          'The selected HS classification is unavailable for this business.',
      });
    }

    return {
      fiscalOrigin,
      hsClassificationId: classification.id,
      hsCode: classification.code,
    };
  }

  private async acquireMenuItemLifecycleLock(
    tx: Prisma.TransactionClient,
    businessId: string,
    itemId: string,
  ) {
    const lockKey = `menu-item:lifecycle:${businessId}:${itemId}`;

    await tx.$queryRaw<Array<{ acquired: number }>>(Prisma.sql`
      WITH advisory_lock AS (
        SELECT pg_advisory_xact_lock(hashtext(${lockKey}))
      )
      SELECT 1::int AS "acquired"
      FROM advisory_lock
    `);
  }

  private async assertRecipeWorkflowAllowsMenuTrash(
    tx: Prisma.TransactionClient,
    businessId: string,
    itemId: string,
    itemName: string,
  ) {
    const blockers = await tx.$queryRaw<Array<{
      recipeCode: string;
      versionNo: number;
      workflowState: 'SUBMITTED' | 'SCHEDULED';
      scheduledEffectiveAt: Date | null;
    }>>(Prisma.sql`
      SELECT
        r."recipeCode" AS "recipeCode",
        v."versionNo" AS "versionNo",
        CASE
          WHEN v."status" = 'SUBMITTED' THEN 'SUBMITTED'
          ELSE 'SCHEDULED'
        END::text AS "workflowState",
        v."scheduledEffectiveAt" AS "scheduledEffectiveAt"
      FROM "RecipeCostingRecipe" r
      JOIN "RecipeCostingVersion" v
        ON v."businessId" = r."businessId"
       AND v."recipeId" = r."id"
      WHERE r."businessId" = ${businessId}
        AND r."menuItemId" = ${itemId}
        AND r."status" <> 'ARCHIVED'
        AND (
          v."status" = 'SUBMITTED'
          OR (
            v."status" = 'APPROVED'
            AND v."effectiveFromAt" IS NULL
            AND v."scheduledEffectiveAt" IS NOT NULL
          )
        )
      ORDER BY
        CASE WHEN v."status" = 'SUBMITTED' THEN 0 ELSE 1 END,
        v."versionNo" DESC
      LIMIT 1
    `);

    const blocker = blockers[0];
    if (!blocker) return;

    if (blocker.workflowState === 'SUBMITTED') {
      throw new ConflictException({
        code: 'MENU_ITEM_RECIPE_SUBMISSION_BLOCKS_TRASH',
        message: `Cannot move "${itemName}" to Trash while recipe ${blocker.recipeCode} has a working draft awaiting approval. Withdraw or reject the submitted draft first.`,
        recipeCode: blocker.recipeCode,
        versionNo: null,
        workflowState: blocker.workflowState,
      });
    }

    throw new ConflictException({
      code: 'MENU_ITEM_RECIPE_SCHEDULE_BLOCKS_TRASH',
      message: `Cannot move "${itemName}" to Trash while recipe ${blocker.recipeCode} v${blocker.versionNo} has a scheduled activation. Cancel the recipe schedule first.`,
      recipeCode: blocker.recipeCode,
      versionNo: blocker.versionNo,
      workflowState: blocker.workflowState,
      scheduledEffectiveAt: blocker.scheduledEffectiveAt?.toISOString() ?? null,
    });
  }

  private async acquireMenuItemNameLock(
    tx: Prisma.TransactionClient,
    businessId: string,
    name: string,
  ) {
    const normalizedName = this.cleanText(name).toLocaleLowerCase();
    const lockKey = `menu-item:name:${businessId}:${normalizedName}`;

    await tx.$queryRaw<Array<{ acquired: number }>>(Prisma.sql`
      WITH advisory_lock AS (
        SELECT pg_advisory_xact_lock(hashtext(${lockKey}))
      )
      SELECT 1::int AS "acquired"
      FROM advisory_lock
    `);
  }

  private async ensureUniqueItemNameInTransaction(
    tx: Prisma.TransactionClient,
    businessId: string,
    name: string,
    excludeId?: string,
  ) {
    const duplicate = await tx.menuItem.findFirst({
      where: {
        businessId,
        name: {
          equals: name,
          mode: 'insensitive',
        },
        ...(excludeId ? { id: { not: excludeId } } : {}),
      },
      select: {
        id: true,
        name: true,
        isDeleted: true,
      },
    });

    if (!duplicate) {
      return;
    }

    if (duplicate.isDeleted) {
      throw new ConflictException({
        code: 'MENU_ITEM_NAME_HELD_BY_TRASH',
        itemId: duplicate.id,
        itemName: duplicate.name,
        message:
          'A trashed menu item already uses this name. Restore or rename the trashed item instead of creating a second identity.',
      });
    }

    throw new ConflictException('Menu item already exists');
  }

  private async ensureMenuItemParentsAreActiveInTransaction(
    tx: Prisma.TransactionClient,
    businessId: string,
    departmentId: string,
    categoryId: string,
    typeId?: string | null,
  ) {
    await this.acquireMenuParentLocks(
      tx,
      businessId,
      departmentId,
      categoryId,
      typeId,
    );

    const department = await tx.productionDepartment.findFirst({
      where: {
        id: departmentId,
        businessId,
        isActive: true,
        isDeleted: false,
      },
      select: {
        id: true,
        name: true,
      },
    });

    if (!department) {
      throw new NotFoundException('Active production department not found');
    }

    const category = await tx.menuCategory.findFirst({
      where: {
        id: categoryId,
        businessId,
        isActive: true,
      },
      select: {
        id: true,
        name: true,
        departmentId: true,
      },
    });

    if (!category) {
      throw new NotFoundException('Active menu category not found');
    }

    if (!category.departmentId) {
      throw new BadRequestException({
        code: 'MENU_CATEGORY_DEPARTMENT_SETUP_REQUIRED',
        categoryId: category.id,
        categoryName: category.name,
        message: `Assign "${category.name}" to a production department in Menu Setup before using it for items.`,
      });
    }

    if (category.departmentId !== departmentId) {
      throw new BadRequestException({
        code: 'MENU_ITEM_CATEGORY_DEPARTMENT_MISMATCH',
        categoryId: category.id,
        categoryName: category.name,
        selectedDepartmentId: department.id,
        selectedDepartmentName: department.name,
        message: `"${category.name}" belongs to another production department. Choose a category under ${department.name}, or change the item department.`,
      });
    }

    if (typeId) {
      const type = await tx.menuType.findFirst({
        where: {
          id: typeId,
          businessId,
          categoryId,
          isActive: true,
          isDeleted: false,
        },
        select: {
          id: true,
        },
      });

      if (!type) {
        throw new NotFoundException(
          'Active menu type not found for selected category',
        );
      }
    }
  }

  private async assertMenuItemOperationalIdentityMutable(
    tx: Prisma.TransactionClient,
    businessId: string,
    itemId: string,
  ) {
    const liveOrderItem = await tx.orderItem.findFirst({
      where: {
        businessId,
        menuItemId: itemId,
        status: {
          not: OrderItemStatus.CANCELLED,
        },
        order: {
          status: {
            in: [
              OrderStatus.OPEN,
              OrderStatus.SENT_TO_KITCHEN,
              OrderStatus.BILLED,
            ],
          },
        },
      },
      select: {
        id: true,
        status: true,
        order: {
          select: {
            id: true,
            orderNumber: true,
            status: true,
          },
        },
      },
    });

    if (liveOrderItem) {
      throw new ConflictException({
        code: 'MENU_ITEM_OPERATIONAL_IDENTITY_LOCKED',
        orderId: liveOrderItem.order.id,
        orderNumber: liveOrderItem.order.orderNumber,
        orderStatus: liveOrderItem.order.status,
        orderItemStatus: liveOrderItem.status,
        message:
          'This item is already part of a live restaurant order. Its name or production department cannot change until that order lifecycle is finished.',
      });
    }
  }
  private async assertMenuItemTrashAllowedInTransaction(
    tx: Prisma.TransactionClient,
    businessId: string,
    itemId: string,
    itemName: string,
  ) {
    const liveOrderItems = await tx.orderItem.findMany({
      where: {
        businessId,
        menuItemId: itemId,
        status: {
          not: OrderItemStatus.CANCELLED,
        },
        order: {
          status: {
            in: [
              OrderStatus.OPEN,
              OrderStatus.SENT_TO_KITCHEN,
              OrderStatus.BILLED,
            ],
          },
        },
      },
      select: {
        order: {
          select: {
            id: true,
            orderNumber: true,
            status: true,
          },
        },
      },
    });

    const activeOrders = Array.from(
      new Map(
        liveOrderItems.map(({ order }) => [order.id, order]),
      ).values(),
    );

    if (activeOrders.length === 0) {
      return;
    }

    const orderNumbers = activeOrders
      .map((order) => order.orderNumber)
      .filter(Boolean);

    const preview = orderNumbers.slice(0, 3).join(', ');
    const remainingCount = Math.max(orderNumbers.length - 3, 0);
    const orderLabel =
      activeOrders.length === 1 ? 'active order' : 'active orders';

    throw new ConflictException({
      code: 'MENU_ITEM_TRASH_BLOCKED_BY_ACTIVE_ORDERS',
      itemId,
      itemName,
      activeOrderCount: activeOrders.length,
      activeOrders: activeOrders.slice(0, 10),
      message:
        `"${itemName}" is still used by ${activeOrders.length} ${orderLabel}. ` +
        'Complete or cancel those orders before moving this item to Trash.' +
        (preview
          ? ` Active: ${preview}${remainingCount > 0 ? ` +${remainingCount} more` : ''}.`
          : ''),
    });
  }

  private requireMenuTrashGovernance(dto: MenuTrashMutationDto) {
    const reason = this.cleanText(dto.changeReason);
    if (dto.confirmed !== true) {
      throw new BadRequestException('Confirm this Menu Trash change before continuing.');
    }
    if (reason.length < 3) {
      throw new BadRequestException('A short reason is required for Menu Trash changes.');
    }
    return reason;
  }

  private systemDepartmentKey(
    name: unknown,
    _ticketType: ProductionTicketType,
  ): SystemProductionDepartmentKey | null {
    const normalizedName = this.cleanText(name).toLocaleLowerCase();

    // Kitchen and Bar are protected by canonical identity, not by the
    // currently stored route value. This prevents a legacy/corrupt route
    // mismatch from accidentally turning a system department into an
    // editable custom department. ensureDefaultDepartments() remains the
    // controlled repair path that restores KOT/BOT when required.
    if (normalizedName === 'kitchen') {
      return 'KITCHEN';
    }
    if (normalizedName === 'bar') {
      return 'BAR';
    }
    return null;
  }
  private ensureCustomDepartmentNameAllowed(name: string) {
    const normalizedName = name.trim().toLocaleLowerCase();
    if (normalizedName === 'kitchen' || normalizedName === 'bar') {
      throw new ConflictException(
        'Kitchen and Bar are protected system departments. Choose another department name.',
      );
    }
  }
  private requireDepartmentGovernance(dto: DepartmentPayload) {
    const reason = this.cleanText(dto.changeReason);
    if (dto.confirmed !== true) {
      throw new BadRequestException(
        'Confirm this production department change before saving.',
      );
    }
    if (reason.length < 3) {
      throw new BadRequestException(
        'A short reason is required for production department changes.',
      );
    }
    return reason;
  }
  private departmentActorUserId(actor?: DepartmentActor) {
    return this.cleanText(actor?.id || actor?.userId) || null;
  }
  private departmentAuditState(department: {
    id: string;
    name: string;
    ticketType: ProductionTicketType;
    printerName?: string | null;
    isActive: boolean;
    isDeleted?: boolean;
    deletedAt?: Date | null;
    deleteReason?: string | null;
    sortOrder: number;
  }) {
    return {
      id: department.id,
      name: department.name,
      ticketType: department.ticketType,
      printerName: department.printerName ?? null,
      isActive: department.isActive,
      isDeleted: department.isDeleted ?? false,
      deletedAt: department.deletedAt ?? null,
      deleteReason: department.deleteReason ?? null,
      sortOrder: department.sortOrder,
    };
  }
  private catalogActorUserId(
    actor?: DepartmentActor | MenuTaxClassificationUser,
  ) {
    return this.cleanText(actor?.id || actor?.userId) || null;
  }

  private categoryAuditState(category: {
    id: string;
    departmentId: string | null;
    name: string;
    description?: string | null;
    isActive: boolean;
    isDeleted?: boolean;
    deletedAt?: Date | null;
    deleteReason?: string | null;
    sortOrder: number;
  }) {
    return {
      id: category.id,
      departmentId: category.departmentId,
      name: category.name,
      description: category.description ?? null,
      isActive: category.isActive,
      isDeleted: category.isDeleted ?? false,
      deletedAt: category.deletedAt ?? null,
      deleteReason: category.deleteReason ?? null,
      sortOrder: category.sortOrder,
    };
  }

  private typeAuditState(type: {
    id: string;
    categoryId: string;
    name: string;
    description?: string | null;
    isActive: boolean;
    isDeleted?: boolean;
    deletedAt?: Date | null;
    deleteReason?: string | null;
    sortOrder: number;
  }) {
    return {
      id: type.id,
      categoryId: type.categoryId,
      name: type.name,
      description: type.description ?? null,
      isActive: type.isActive,
      isDeleted: type.isDeleted ?? false,
      deletedAt: type.deletedAt ?? null,
      deleteReason: type.deleteReason ?? null,
      sortOrder: type.sortOrder,
    };
  }

  private itemAuditState(item: {
    id: string;
    categoryId: string;
    departmentId: string;
    typeId: string | null;
    name: string;
    description?: string | null;
    fiscalOrigin?: MenuItemFiscalOrigin | null;
    hsClassificationId?: string | null;
    hsCode?: string | null;
    price: Prisma.Decimal | number | string;
    vatIncluded: boolean;
    showInPOS: boolean;
    isAvailable: boolean;
    isDeleted: boolean;
    deletedAt?: Date | null;
    deleteReason?: string | null;
    sortOrder: number;
    taxTreatment?: TaxTreatment | null;
    taxRate?: Prisma.Decimal | number | string | null;
    taxClassificationVersion?: number | null;
  }) {
    return {
      id: item.id,
      categoryId: item.categoryId,
      departmentId: item.departmentId,
      typeId: item.typeId,
      name: item.name,
      description: item.description ?? null,
      fiscalOrigin: item.fiscalOrigin ?? MenuItemFiscalOrigin.LOCAL_PREPARED,
      hsClassificationId: item.hsClassificationId ?? null,
      hsCode: item.hsCode ?? null,
      price: String(item.price),
      vatIncluded: item.vatIncluded,
      showInPOS: item.showInPOS,
      isAvailable: item.isAvailable,
      isDeleted: item.isDeleted,
      deletedAt: item.deletedAt ?? null,
      deleteReason: item.deleteReason ?? null,
      sortOrder: item.sortOrder,
      taxTreatment: item.taxTreatment ?? null,
      taxRate:
        item.taxRate === null || item.taxRate === undefined
          ? null
          : String(item.taxRate),
      taxClassificationVersion: item.taxClassificationVersion ?? null,
    };
  }

  private async writeCatalogAudit(
    tx: Prisma.TransactionClient,
    businessId: string,
    actor: DepartmentActor | MenuTaxClassificationUser | undefined,
    action: string,
    entityType: 'MenuCategory' | 'MenuType' | 'MenuItem' | 'HsClassification',
    entityId: string,
    description: string,
    beforeState?: Record<string, unknown> | null,
    afterState?: Record<string, unknown> | null,
    metadata?: Record<string, unknown>,
  ) {
    await tx.platformAuditLog.create({
      data: {
        actorUserId: this.catalogActorUserId(actor),
        targetBusinessId: businessId,
        action,
        entityType,
        entityId,
        description,
        ...(beforeState
          ? { beforeState: beforeState as Prisma.InputJsonValue }
          : {}),
        ...(afterState
          ? { afterState: afterState as Prisma.InputJsonValue }
          : {}),
        ...(metadata
          ? { metadata: metadata as Prisma.InputJsonValue }
          : {}),
      },
    });
  }
  private serializeDepartment(
    department: {
      id: string;
      name: string;
      ticketType: ProductionTicketType;
      printerName: string | null;
      isActive: boolean;
      sortOrder: number;
      createdAt: Date;
      updatedAt: Date;
      isDeleted?: boolean;
      deletedAt?: Date | null;
      deletedByUserId?: string | null;
      deletedByEmail?: string | null;
      deleteReason?: string | null;
      _count?: { menuItems: number; menuCategories: number; productionTickets: number };
    },
  ) {
    const systemKey = this.systemDepartmentKey(
      department.name,
      department.ticketType,
    );
    const menuItemCount = Number(department._count?.menuItems ?? 0);
    const categoryCount = Number(department._count?.menuCategories ?? 0);
    const productionTicketCount = Number(
      department._count?.productionTickets ?? 0,
    );
    return {
      id: department.id,
      name: department.name,
      ticketType: department.ticketType,
      printerName: department.printerName,
      isActive: department.isActive,
      isDeleted: department.isDeleted ?? false,
      deletedAt: department.deletedAt ?? null,
      deletedByUserId: department.deletedByUserId ?? null,
      deletedByEmail: department.deletedByEmail ?? null,
      deleteReason: department.deleteReason ?? null,
      sortOrder: department.sortOrder,
      createdAt: department.createdAt,
      updatedAt: department.updatedAt,
      systemKey,
      isSystemDepartment: Boolean(systemKey),
      usage: {
        menuItems: menuItemCount,
        categories: categoryCount,
        productionTickets: productionTicketCount,
      },
      canDelete: !systemKey && menuItemCount === 0 && categoryCount === 0,
    };
  }
  private toTicketType(value: unknown): ProductionTicketType {
    const clean = this.cleanText(value).toUpperCase();
    if (clean === 'BOT' || clean.includes('BAR')) {
      return ProductionTicketType.BOT;
    }
    return ProductionTicketType.KOT;
  }
  private async ensureUniqueDepartmentName(
    businessId: string,
    name: string,
    excludeId?: string,
  ) {
    const duplicate = await this.prisma.productionDepartment.findFirst({
      where: {
        businessId,
        name,
        ...(excludeId ? { id: { not: excludeId } } : {}),
      },
    });
    if (duplicate) {
      throw new ConflictException('Production department already exists');
    }
  }
  private async ensureUniqueCategoryName(
    businessId: string,
    name: string,
    excludeId?: string,
  ) {
    const duplicate = await this.prisma.menuCategory.findFirst({
      where: {
        businessId,
        name,
        ...(excludeId ? { id: { not: excludeId } } : {}),
      },
    });
    if (duplicate) {
      throw new ConflictException('Menu category already exists');
    }
  }
  private async ensureUniqueTypeName(
    businessId: string,
    categoryId: string,
    name: string,
    excludeId?: string,
  ) {
    const duplicate = await this.prisma.menuType.findFirst({
      where: {
        businessId,
        categoryId,
        name,
        ...(excludeId ? { id: { not: excludeId } } : {}),
      },
    });
    if (duplicate) {
      throw new ConflictException('Menu type already exists in this category');
    }
  }
  private async ensureUniqueItemName(
    businessId: string,
    name: string,
    excludeId?: string,
  ) {
    const duplicate = await this.prisma.menuItem.findFirst({
      where: {
        businessId,
        name: {
          equals: name,
          mode: 'insensitive',
        },
        ...(excludeId ? { id: { not: excludeId } } : {}),
      },
      select: {
        id: true,
        name: true,
        isDeleted: true,
      },
    });

    if (!duplicate) {
      return;
    }

    if (duplicate.isDeleted) {
      throw new ConflictException({
        code: 'MENU_ITEM_NAME_HELD_BY_TRASH',
        itemId: duplicate.id,
        itemName: duplicate.name,
        message:
          'A trashed menu item already uses this name. Restore or rename the trashed item instead of creating a second identity.',
      });
    }

    throw new ConflictException('Menu item already exists');
  }
  async ensureDefaultDepartments(businessId: string) {
    const kitchen = await this.prisma.productionDepartment.upsert({
      where: {
        businessId_name: {
          businessId,
          name: 'Kitchen',
        },
      },
      update: {
        ticketType: ProductionTicketType.KOT,
        isActive: true,
        sortOrder: 0,
      },
      create: {
        businessId,
        name: 'Kitchen',
        ticketType: ProductionTicketType.KOT,
        isActive: true,
        sortOrder: 0,
      },
    });
    const bar = await this.prisma.productionDepartment.upsert({
      where: {
        businessId_name: {
          businessId,
          name: 'Bar',
        },
      },
      update: {
        ticketType: ProductionTicketType.BOT,
        isActive: true,
        sortOrder: 1,
      },
      create: {
        businessId,
        name: 'Bar',
        ticketType: ProductionTicketType.BOT,
        isActive: true,
        sortOrder: 1,
      },
    });
    return {
      message: 'Protected Kitchen and Bar departments are ready',
      departments: [kitchen, bar],
    };
  }

  private async readDepartmentForGovernance(
    businessId: string,
    departmentId: string,
  ) {
    const department = await this.prisma.productionDepartment.findFirst({
      where: { id: departmentId, businessId, isDeleted: false },
      include: {
        _count: {
          select: {
            menuItems: true,
            menuCategories: true,
            productionTickets: true,
          },
        },
      },
    });
    if (!department) {
      throw new NotFoundException('Production department not found');
    }
    return department;
  }

  async findDepartments(businessId: string) {
    const departments = await this.prisma.productionDepartment.findMany({
      where: { businessId, isDeleted: false },
      include: {
        _count: {
          select: {
            menuItems: true,
            menuCategories: true,
            productionTickets: true,
          },
        },
      },
      orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }],
    });
    return departments.map((department) =>
      this.serializeDepartment(department),
    );
  }

  async createDepartment(
    businessId: string,
    dto: DepartmentPayload,
    actor?: DepartmentActor,
  ) {
    const name = this.cleanText(dto.name);

    if (!name) {
      throw new BadRequestException('Department name is required');
    }

    const reason = this.requireDepartmentGovernance(dto);
    this.ensureCustomDepartmentNameAllowed(name);

    const ticketType = this.toTicketType(dto.ticketType || name);

    const createdId = await this.prisma.$transaction(
      async (tx: Prisma.TransactionClient) => {
        await this.acquireCatalogNameLock(
          tx,
          businessId,
          'department',
          name,
        );

        await this.ensureUniqueDepartmentNameInTransaction(
          tx,
          businessId,
          name,
        );

        const created = await tx.productionDepartment.create({
          data: {
            businessId,
            name,
            ticketType,
            printerName: dto.printerName
              ? this.cleanText(dto.printerName)
              : null,
            isActive: dto.isActive ?? true,
            sortOrder: Number(dto.sortOrder ?? 0) || 0,
          },
        });

        await tx.platformAuditLog.create({
          data: {
            actorUserId: this.departmentActorUserId(actor),
            targetBusinessId: businessId,
            action: 'PRODUCTION_DEPARTMENT_CREATED',
            entityType: 'ProductionDepartment',
            entityId: created.id,
            description: `Production department "${created.name}" created.`,
            afterState:
              this.departmentAuditState(created) as Prisma.InputJsonValue,
            metadata: { reason },
          },
        });

        return created.id;
      },
    );

    return this.serializeDepartment(
      await this.readDepartmentForGovernance(
        businessId,
        createdId,
      ),
    );
  }

  async updateDepartment(
    businessId: string,
    departmentId: string,
    dto: DepartmentPayload,
    actor?: DepartmentActor,
  ) {
    const reason = this.requireDepartmentGovernance(dto);

    await this.prisma.$transaction(
      async (tx: Prisma.TransactionClient) => {
        await this.acquireCatalogLocks(tx, [
          this.catalogDepartmentLock(
            businessId,
            departmentId,
          ),
        ]);

        const department =
          await tx.productionDepartment.findFirst({
            where: {
              id: departmentId,
              businessId,
              isDeleted: false,
            },
            include: {
              _count: {
                select: {
                  menuItems: true,
                  menuCategories: true,
                  productionTickets: true,
                },
              },
            },
          });

        if (!department) {
          throw new NotFoundException(
            'Production department not found',
          );
        }

        if (
          this.systemDepartmentKey(
            department.name,
            department.ticketType,
          )
        ) {
          throw new ForbiddenException(
            `${department.name} is a protected system department and cannot be edited.`,
          );
        }

        const nextName =
          dto.name !== undefined
            ? this.cleanText(dto.name)
            : department.name;

        if (!nextName) {
          throw new BadRequestException(
            'Department name is required',
          );
        }

        this.ensureCustomDepartmentNameAllowed(nextName);

        if (nextName !== department.name) {
          await this.acquireCatalogNameLock(
            tx,
            businessId,
            'department',
            nextName,
          );

          await this.ensureUniqueDepartmentNameInTransaction(
            tx,
            businessId,
            nextName,
            departmentId,
          );
        }

        if (
          dto.isActive === false &&
          department.isActive === true
        ) {
          await this.ensureDepartmentCanBeDeactivatedInTransaction(
            tx,
            businessId,
            departmentId,
          );
        }

        const nextTicketType =
          dto.ticketType !== undefined
            ? this.toTicketType(dto.ticketType)
            : department.ticketType;

        await this.assertDepartmentTicketTypeMutableInTransaction(
          tx,
          businessId,
          departmentId,
          department.ticketType,
          nextTicketType,
        );

        const updated =
          await tx.productionDepartment.update({
            where: {
              id: departmentId,
            },
            data: {
              ...(dto.name !== undefined
                ? { name: nextName }
                : {}),
              ...(dto.ticketType !== undefined
                ? { ticketType: nextTicketType }
                : {}),
              ...(dto.printerName !== undefined
                ? {
                    printerName: dto.printerName
                      ? this.cleanText(dto.printerName)
                      : null,
                  }
                : {}),
              ...(dto.isActive !== undefined
                ? { isActive: dto.isActive }
                : {}),
              ...(dto.sortOrder !== undefined
                ? {
                    sortOrder:
                      Number(dto.sortOrder) || 0,
                  }
                : {}),
            },
          });

        const action =
          department.isActive && !updated.isActive
            ? 'PRODUCTION_DEPARTMENT_DEACTIVATED'
            : !department.isActive && updated.isActive
              ? 'PRODUCTION_DEPARTMENT_REACTIVATED'
              : 'PRODUCTION_DEPARTMENT_UPDATED';

        await tx.platformAuditLog.create({
          data: {
            actorUserId:
              this.departmentActorUserId(actor),
            targetBusinessId: businessId,
            action,
            entityType: 'ProductionDepartment',
            entityId: updated.id,
            description:
              `Production department "${updated.name}" changed.`,
            beforeState:
              this.departmentAuditState(
                department,
              ) as Prisma.InputJsonValue,
            afterState:
              this.departmentAuditState(
                updated,
              ) as Prisma.InputJsonValue,
            metadata: { reason },
          },
        });
      },
    );

    return this.serializeDepartment(
      await this.readDepartmentForGovernance(
        businessId,
        departmentId,
      ),
    );
  }

  async deleteDepartment(
    businessId: string,
    departmentId: string,
    dto: DepartmentPayload,
    actor?: DepartmentActor,
  ) {
    const reason = this.requireDepartmentGovernance(dto);

    return this.prisma.$transaction(
      async (tx: Prisma.TransactionClient) => {
        await this.acquireCatalogLocks(tx, [
          this.catalogDepartmentLock(businessId, departmentId),
        ]);

        const department = await tx.productionDepartment.findFirst({
          where: {
            id: departmentId,
            businessId,
            isDeleted: false,
          },
        });

        if (!department) {
          throw new NotFoundException('Production department not found');
        }

        if (this.systemDepartmentKey(department.name, department.ticketType)) {
          throw new ForbiddenException(
            `${department.name} is a protected system department and cannot be moved to Trash.`,
          );
        }

        const [menuItems, categories, types] = await Promise.all([
          tx.menuItem.count({ where: { businessId, departmentId } }),
          tx.menuCategory.count({ where: { businessId, departmentId } }),
          tx.menuType.count({
            where: {
              businessId,
              category: { is: { businessId, departmentId } },
            },
          }),
        ]);

        if (menuItems > 0 || categories > 0 || types > 0) {
          const dependencies = [
            menuItems > 0 ? `${menuItems} Menu Item${menuItems === 1 ? '' : 's'}` : '',
            categories > 0 ? `${categories} Categor${categories === 1 ? 'y' : 'ies'}` : '',
            types > 0 ? `${types} Type${types === 1 ? '' : 's'}` : '',
          ].filter(Boolean);

          throw new ConflictException({
            code: 'MENU_DEPARTMENT_TRASH_BLOCKED_BY_DEPENDENCIES',
            departmentId,
            departmentName: department.name,
            dependencies: { menuItems, categories, types },
            message:
              `Cannot move "${department.name}" to Trash. ` +
              `${dependencies.join(' and ')} still depend on this Department.`,
          });
        }

        const trashed = await tx.productionDepartment.update({
          where: { id: departmentId },
          data: {
            isDeleted: true,
            isActive: false,
            deletedAt: new Date(),
            deletedByUserId: this.departmentActorUserId(actor),
            deletedByEmail: this.cleanText(actor?.email) || null,
            deleteReason: reason,
          },
        });

        await tx.platformAuditLog.create({
          data: {
            actorUserId: this.departmentActorUserId(actor),
            targetBusinessId: businessId,
            action: 'PRODUCTION_DEPARTMENT_TRASHED',
            entityType: 'ProductionDepartment',
            entityId: departmentId,
            description: `Production department "${department.name}" moved to Menu Trash.`,
            beforeState: this.departmentAuditState(department) as Prisma.InputJsonValue,
            afterState: this.departmentAuditState(trashed) as Prisma.InputJsonValue,
            metadata: { reason },
          },
        });

        return {
          success: true,
          message: `Department "${department.name}" moved to Menu Trash.`,
          departmentId,
        };
      },
    );
  }

  async findCategories(businessId: string) {
    return this.prisma.menuCategory.findMany({
      where: {
        businessId,
        isDeleted: false,
      },
      include: {
        department: true,
        _count: {
          select: {
            menuItems: true,
            menuTypes: true,
          },
        },
      },
      orderBy: [
        { sortOrder: 'asc' },
        { name: 'asc' },
      ],
    });
  }

  async createCategory(
    businessId: string,
    dto: CreateMenuCategoryDto,
    actor?: DepartmentActor,
  ) {
    const name = this.cleanText(dto.name);
    const departmentId = this.cleanText(dto.departmentId);

    if (!name) {
      throw new BadRequestException(
        'Menu category name is required',
      );
    }
    if (!departmentId) {
      throw new BadRequestException(
        'Production department is required for a menu category',
      );
    }

    return this.prisma.$transaction(
      async (tx: Prisma.TransactionClient) => {
        await this.acquireCatalogLocks(tx, [
          this.catalogDepartmentLock(businessId, departmentId),
        ]);

        const department =
          await tx.productionDepartment.findFirst({
            where: {
              id: departmentId,
              businessId,
              isActive: true,
              isDeleted: false,
            },
            select: {
              id: true,
            },
          });

        if (!department) {
          throw new NotFoundException(
            'Active production department not found',
          );
        }

        await this.acquireCatalogNameLock(
          tx,
          businessId,
          'category',
          name,
          departmentId,
        );

        await this.ensureUniqueCategoryNameInTransaction(
          tx,
          businessId,
          departmentId,
          name,
        );

        const created = await tx.menuCategory.create({
          data: {
            businessId,
            departmentId,
            name,
            description: dto.description
              ? this.cleanText(dto.description)
              : null,
            sortOrder: dto.sortOrder ?? 0,
            isActive: dto.isActive ?? true,
          },
          include: {
            department: true,
          },
        });

        await this.writeCatalogAudit(
          tx,
          businessId,
          actor,
          'MENU_CATEGORY_CREATED',
          'MenuCategory',
          created.id,
          `Menu category "${created.name}" created.`,
          null,
          this.categoryAuditState(created),
        );

        return created;
      },
    );
  }

  async updateCategory(
    businessId: string,
    categoryId: string,
    dto: UpdateMenuCategoryDto,
    actor?: DepartmentActor,
  ) {
    return this.prisma.$transaction(
      async (tx: Prisma.TransactionClient) => {
        await this.acquireCatalogLocks(tx, [
          this.catalogCategoryLock(
            businessId,
            categoryId,
          ),
        ]);

        const category =
          await tx.menuCategory.findFirst({
            where: {
              id: categoryId,
              businessId,
              isDeleted: false,
            },
          });

        if (!category) {
          throw new NotFoundException(
            'Menu category not found',
          );
        }

        const nextDepartmentId = this.cleanText(
          dto.departmentId ?? category.departmentId,
        );
        if (!nextDepartmentId) {
          throw new BadRequestException({
            code: 'MENU_CATEGORY_DEPARTMENT_SETUP_REQUIRED',
            categoryId,
            categoryName: category.name,
            message:
              'Choose a production department before saving this category.',
          });
        }

        await this.acquireCatalogLocks(tx, [
          this.catalogDepartmentLock(
            businessId,
            nextDepartmentId,
          ),
        ]);

        const department =
          await tx.productionDepartment.findFirst({
            where: {
              id: nextDepartmentId,
              businessId,
              isActive: true,
              isDeleted: false,
            },
            select: { id: true },
          });

        if (!department) {
          throw new NotFoundException(
            'Active production department not found',
          );
        }

        await this.assertCategoryDepartmentCanChangeInTransaction(
          tx,
          businessId,
          categoryId,
          category.departmentId,
          nextDepartmentId,
        );

        const nextName =
          dto.name !== undefined
            ? this.cleanText(dto.name)
            : category.name;

        if (!nextName) {
          throw new BadRequestException(
            'Menu category name is required',
          );
        }

        if (
          nextName !== category.name ||
          nextDepartmentId !== category.departmentId
        ) {
          await this.acquireCatalogNameLock(
            tx,
            businessId,
            'category',
            nextName,
            nextDepartmentId,
          );

          await this.ensureUniqueCategoryNameInTransaction(
            tx,
            businessId,
            nextDepartmentId,
            nextName,
            categoryId,
          );
        }

        if (
          dto.isActive === false &&
          category.isActive === true
        ) {
          await this.ensureCategoryCanBeDeactivatedInTransaction(
            tx,
            businessId,
            categoryId,
          );
        }

        const updated = await tx.menuCategory.update({
          where: {
            id: categoryId,
          },
          data: {
            ...(dto.departmentId !== undefined ||
            category.departmentId === null
              ? { departmentId: nextDepartmentId }
              : {}),
            ...(dto.name !== undefined
              ? { name: nextName }
              : {}),
            ...(dto.description !== undefined
              ? {
                  description: dto.description
                    ? this.cleanText(dto.description)
                    : null,
                }
              : {}),
            ...(dto.sortOrder !== undefined
              ? { sortOrder: dto.sortOrder }
              : {}),
            ...(dto.isActive !== undefined
              ? { isActive: dto.isActive }
              : {}),
          },
          include: {
            department: true,
          },
        });

        const action =
          category.isActive && !updated.isActive
            ? 'MENU_CATEGORY_DEACTIVATED'
            : !category.isActive && updated.isActive
              ? 'MENU_CATEGORY_REACTIVATED'
              : 'MENU_CATEGORY_UPDATED';

        await this.writeCatalogAudit(
          tx,
          businessId,
          actor,
          action,
          'MenuCategory',
          updated.id,
          `Menu category "${updated.name}" changed.`,
          this.categoryAuditState(category),
          this.categoryAuditState(updated),
        );

        return updated;
      },
    );
  }

  async deleteCategory(
    businessId: string,
    categoryId: string,
    dto: MenuTrashMutationDto,
    actor?: DepartmentActor,
  ) {
    const reason = this.requireMenuTrashGovernance(dto);

    return this.prisma.$transaction(async (tx: Prisma.TransactionClient) => {
      await this.acquireCatalogLocks(tx, [
        this.catalogCategoryLock(businessId, categoryId),
      ]);

      const category = await tx.menuCategory.findFirst({
        where: { id: categoryId, businessId, isDeleted: false },
      });
      if (!category) throw new NotFoundException('Menu category not found');

      const [menuItems, types] = await Promise.all([
        tx.menuItem.count({ where: { businessId, categoryId } }),
        tx.menuType.count({ where: { businessId, categoryId } }),
      ]);

      if (menuItems > 0 || types > 0) {
        const dependencies = [
          menuItems > 0 ? `${menuItems} Menu Item${menuItems === 1 ? '' : 's'}` : '',
          types > 0 ? `${types} Type${types === 1 ? '' : 's'}` : '',
        ].filter(Boolean);
        throw new ConflictException({
          code: 'MENU_CATEGORY_TRASH_BLOCKED_BY_DEPENDENCIES',
          categoryId,
          categoryName: category.name,
          dependencies: { menuItems, types },
          message:
            `Cannot move "${category.name}" to Trash. ` +
            `${dependencies.join(' and ')} still depend on this Category.`,
        });
      }

      const trashed = await tx.menuCategory.update({
        where: { id: categoryId },
        data: {
          isDeleted: true,
          isActive: false,
          deletedAt: new Date(),
          deletedByUserId: this.catalogActorUserId(actor),
          deletedByEmail: this.cleanText(actor?.email) || null,
          deleteReason: reason,
        },
      });

      await this.writeCatalogAudit(
        tx,
        businessId,
        actor,
        'MENU_CATEGORY_TRASHED',
        'MenuCategory',
        trashed.id,
        `Menu category "${trashed.name}" moved to Menu Trash.`,
        this.categoryAuditState(category),
        this.categoryAuditState(trashed),
        { reason },
      );

      return {
        success: true,
        message: `Category "${trashed.name}" moved to Menu Trash.`,
        categoryId,
      };
    });
  }

  async findTypes(businessId: string) {
    return this.prisma.menuType.findMany({
      where: {
        businessId,
        isDeleted: false,
      },
      include: {
        category: {
          include: {
            department: true,
          },
        },
        _count: {
          select: {
            menuItems: true,
          },
        },
      },
      orderBy: [
        {
          category: {
            sortOrder: 'asc',
          },
        },
        { sortOrder: 'asc' },
        { name: 'asc' },
      ],
    });
  }
  async createType(
    businessId: string,
    dto: CreateMenuTypeDto,
    actor?: DepartmentActor,
  ) {
    const name = this.cleanText(dto.name);

    if (!name) {
      throw new BadRequestException(
        'Menu type name is required',
      );
    }

    return this.prisma.$transaction(
      async (tx: Prisma.TransactionClient) => {
        await this.acquireCatalogLocks(tx, [
          this.catalogCategoryLock(
            businessId,
            dto.categoryId,
          ),
        ]);

        const category =
          await tx.menuCategory.findFirst({
            where: {
              id: dto.categoryId,
              businessId,
              isActive: true,
              isDeleted: false,
            },
            select: {
              id: true,
              departmentId: true,
            },
          });

        if (!category) {
          throw new NotFoundException(
            'Menu category not found',
          );
        }
        if (!category.departmentId) {
          throw new BadRequestException({
            code: 'MENU_CATEGORY_DEPARTMENT_SETUP_REQUIRED',
            categoryId: dto.categoryId,
            message:
              'Assign this category to a production department before adding types.',
          });
        }

        await this.acquireCatalogNameLock(
          tx,
          businessId,
          'type',
          name,
          dto.categoryId,
        );

        await this.ensureUniqueTypeNameInTransaction(
          tx,
          businessId,
          dto.categoryId,
          name,
        );

        const created = await tx.menuType.create({
          data: {
            businessId,
            categoryId: dto.categoryId,
            name,
            description: dto.description
              ? this.cleanText(dto.description)
              : null,
            sortOrder: dto.sortOrder ?? 0,
            isActive: dto.isActive ?? true,
          },
          include: {
            category: true,
          },
        });

        await this.writeCatalogAudit(
          tx,
          businessId,
          actor,
          'MENU_TYPE_CREATED',
          'MenuType',
          created.id,
          `Menu type "${created.name}" created.`,
          null,
          this.typeAuditState(created),
        );

        return created;
      },
    );
  }

  async updateType(
    businessId: string,
    typeId: string,
    dto: UpdateMenuTypeDto,
    actor?: DepartmentActor,
  ) {
    const initialType =
      await this.prisma.menuType.findFirst({
        where: {
          id: typeId,
          businessId,
          isDeleted: false,
        },
        select: {
          categoryId: true,
        },
      });

    if (!initialType) {
      throw new NotFoundException('Menu type not found');
    }

    const requestedCategoryId =
      dto.categoryId ?? initialType.categoryId;

    return this.prisma.$transaction(
      async (tx: Prisma.TransactionClient) => {
        await this.acquireCatalogLocks(tx, [
          this.catalogCategoryLock(
            businessId,
            initialType.categoryId,
          ),
          this.catalogCategoryLock(
            businessId,
            requestedCategoryId,
          ),
          this.catalogTypeLock(
            businessId,
            typeId,
          ),
        ]);

        const type = await tx.menuType.findFirst({
          where: {
            id: typeId,
            businessId,
            isDeleted: false,
          },
        });

        if (!type) {
          throw new NotFoundException(
            'Menu type not found',
          );
        }

        const nextCategoryId =
          dto.categoryId ?? type.categoryId;

        const category =
          await tx.menuCategory.findFirst({
            where: {
              id: nextCategoryId,
              businessId,
              isActive: true,
              isDeleted: false,
            },
            select: {
              id: true,
              departmentId: true,
            },
          });

        if (!category) {
          throw new NotFoundException(
            'Menu category not found',
          );
        }
        if (!category.departmentId) {
          throw new BadRequestException({
            code: 'MENU_CATEGORY_DEPARTMENT_SETUP_REQUIRED',
            categoryId: nextCategoryId,
            message:
              'Assign this category to a production department before moving a type into it.',
          });
        }

        await this.assertTypeCategoryCanChangeInTransaction(
          tx,
          businessId,
          typeId,
          type.categoryId,
          nextCategoryId,
        );

        const nextName =
          dto.name !== undefined
            ? this.cleanText(dto.name)
            : type.name;

        if (!nextName) {
          throw new BadRequestException(
            'Menu type name is required',
          );
        }

        if (
          nextName !== type.name ||
          nextCategoryId !== type.categoryId
        ) {
          await this.acquireCatalogNameLock(
            tx,
            businessId,
            'type',
            nextName,
            nextCategoryId,
          );

          await this.ensureUniqueTypeNameInTransaction(
            tx,
            businessId,
            nextCategoryId,
            nextName,
            typeId,
          );
        }

        if (
          dto.isActive === false &&
          type.isActive === true
        ) {
          await this.ensureTypeCanBeDeactivatedInTransaction(
            tx,
            businessId,
            typeId,
          );
        }

        const updated = await tx.menuType.update({
          where: {
            id: typeId,
          },
          data: {
            ...(dto.categoryId !== undefined
              ? { categoryId: nextCategoryId }
              : {}),
            ...(dto.name !== undefined
              ? { name: nextName }
              : {}),
            ...(dto.description !== undefined
              ? {
                  description: dto.description
                    ? this.cleanText(dto.description)
                    : null,
                }
              : {}),
            ...(dto.sortOrder !== undefined
              ? { sortOrder: dto.sortOrder }
              : {}),
            ...(dto.isActive !== undefined
              ? { isActive: dto.isActive }
              : {}),
          },
          include: {
            category: true,
          },
        });

        const action =
          type.isActive && !updated.isActive
            ? 'MENU_TYPE_DEACTIVATED'
            : !type.isActive && updated.isActive
              ? 'MENU_TYPE_REACTIVATED'
              : 'MENU_TYPE_UPDATED';

        await this.writeCatalogAudit(
          tx,
          businessId,
          actor,
          action,
          'MenuType',
          updated.id,
          `Menu type "${updated.name}" changed.`,
          this.typeAuditState(type),
          this.typeAuditState(updated),
        );

        return updated;
      },
    );
  }

  async deleteType(
    businessId: string,
    typeId: string,
    dto: MenuTrashMutationDto,
    actor?: DepartmentActor,
  ) {
    const reason = this.requireMenuTrashGovernance(dto);

    return this.prisma.$transaction(async (tx: Prisma.TransactionClient) => {
      await this.acquireCatalogLocks(tx, [this.catalogTypeLock(businessId, typeId)]);

      const type = await tx.menuType.findFirst({
        where: { id: typeId, businessId, isDeleted: false },
      });
      if (!type) throw new NotFoundException('Menu type not found');

      const menuItems = await tx.menuItem.count({
        where: { businessId, typeId },
      });
      if (menuItems > 0) {
        throw new ConflictException({
          code: 'MENU_TYPE_TRASH_BLOCKED_BY_DEPENDENCIES',
          typeId,
          typeName: type.name,
          dependencies: { menuItems },
          message:
            `Cannot move "${type.name}" to Trash. ` +
            `${menuItems} Menu Item${menuItems === 1 ? '' : 's'} still use this Type.`,
        });
      }

      const trashed = await tx.menuType.update({
        where: { id: typeId },
        data: {
          isDeleted: true,
          isActive: false,
          deletedAt: new Date(),
          deletedByUserId: this.catalogActorUserId(actor),
          deletedByEmail: this.cleanText(actor?.email) || null,
          deleteReason: reason,
        },
      });

      await this.writeCatalogAudit(
        tx,
        businessId,
        actor,
        'MENU_TYPE_TRASHED',
        'MenuType',
        trashed.id,
        `Menu type "${trashed.name}" moved to Menu Trash.`,
        this.typeAuditState(type),
        this.typeAuditState(trashed),
        { reason },
      );

      return {
        success: true,
        message: `Type "${trashed.name}" moved to Menu Trash.`,
        typeId,
      };
    });
  }

  private menuTrashOrderBy(sort?: MenuTrashSort) {
    if (sort === 'NAME_ASC') return [{ name: 'asc' as const }];
    if (sort === 'NAME_DESC') return [{ name: 'desc' as const }];
    if (sort === 'DELETED_ASC') {
      return [{ deletedAt: 'asc' as const }, { name: 'asc' as const }];
    }
    return [{ deletedAt: 'desc' as const }, { name: 'asc' as const }];
  }

  private async menuTrashCounts(businessId: string) {
    const [items, departments, categories, types] = await Promise.all([
      this.prisma.menuItem.count({ where: { businessId, isDeleted: true } }),
      this.prisma.productionDepartment.count({ where: { businessId, isDeleted: true } }),
      this.prisma.menuCategory.count({ where: { businessId, isDeleted: true } }),
      this.prisma.menuType.count({ where: { businessId, isDeleted: true } }),
    ]);
    return {
      ITEMS: items,
      DEPARTMENTS: departments,
      CATEGORIES: categories,
      TYPES: types,
      total: items + departments + categories + types,
    };
  }

  async findMenuTrashRegister(
    businessId: string,
    query: MenuTrashQueryDto = {},
  ) {
    const section: MenuTrashSection = query.section ?? 'ITEMS';
    const search = this.cleanText(query.search);
    const searchWhere = search
      ? { name: { contains: search, mode: 'insensitive' as const } }
      : {};
    const parsed = parsePagination(query, {
      defaultPageSize: 25,
      maxPageSize: 100,
    });
    const counts = await this.menuTrashCounts(businessId);
    const total =
      section === 'DEPARTMENTS'
        ? await this.prisma.productionDepartment.count({
            where: { businessId, isDeleted: true, ...searchWhere },
          })
        : section === 'CATEGORIES'
          ? await this.prisma.menuCategory.count({
              where: { businessId, isDeleted: true, ...searchWhere },
            })
          : section === 'TYPES'
            ? await this.prisma.menuType.count({
                where: { businessId, isDeleted: true, ...searchWhere },
              })
            : await this.prisma.menuItem.count({
                where: { businessId, isDeleted: true, ...searchWhere },
              });
    const resolved = resolvePaginationForTotal(parsed, total);
    const orderBy = this.menuTrashOrderBy(query.sort);

    let records: Array<Record<string, unknown>> = [];

    if (section === 'DEPARTMENTS') {
      const rows = await this.prisma.productionDepartment.findMany({
        where: { businessId, isDeleted: true, ...searchWhere },
        orderBy,
        skip: resolved.skip,
        take: resolved.pageSize,
      });
      records = rows.map((row) => ({
        id: row.id,
        section,
        name: row.name,
        parentName: null,
        detail: row.ticketType,
        deletedAt: row.deletedAt ?? row.updatedAt,
        deletedByUserId: row.deletedByUserId,
        deletedByEmail: row.deletedByEmail,
        deleteReason: row.deleteReason,
        canRestore: true,
        restoreBlockReason: null,
      }));
    } else if (section === 'CATEGORIES') {
      const rows = await this.prisma.menuCategory.findMany({
        where: { businessId, isDeleted: true, ...searchWhere },
        include: { department: true },
        orderBy,
        skip: resolved.skip,
        take: resolved.pageSize,
      });
      records = rows.map((row) => {
        const parentReady = Boolean(row.department && !row.department.isDeleted);
        return {
          id: row.id,
          section,
          name: row.name,
          parentName: row.department?.name ?? 'Department unavailable',
          detail: 'Category',
          deletedAt: row.deletedAt ?? row.updatedAt,
          deletedByUserId: row.deletedByUserId,
          deletedByEmail: row.deletedByEmail,
          deleteReason: row.deleteReason,
          canRestore: parentReady,
          restoreBlockReason: parentReady
            ? null
            : 'Restore the parent Department first.',
        };
      });
    } else if (section === 'TYPES') {
      const rows = await this.prisma.menuType.findMany({
        where: { businessId, isDeleted: true, ...searchWhere },
        include: {
          category: {
            include: { department: true },
          },
        },
        orderBy,
        skip: resolved.skip,
        take: resolved.pageSize,
      });
      records = rows.map((row) => {
        const categoryReady = Boolean(row.category && !row.category.isDeleted);
        const departmentReady = Boolean(
          row.category?.department && !row.category.department.isDeleted,
        );
        const parentReady = categoryReady && departmentReady;
        return {
          id: row.id,
          section,
          name: row.name,
          parentName: row.category?.name ?? 'Category unavailable',
          detail: row.category?.department?.name ?? 'Department unavailable',
          deletedAt: row.deletedAt ?? row.updatedAt,
          deletedByUserId: row.deletedByUserId,
          deletedByEmail: row.deletedByEmail,
          deleteReason: row.deleteReason,
          canRestore: parentReady,
          restoreBlockReason: parentReady
            ? null
            : !departmentReady
              ? 'Restore the parent Department first.'
              : 'Restore the parent Category first.',
        };
      });
    } else {
      const rows = await this.prisma.menuItem.findMany({
        where: { businessId, isDeleted: true, ...searchWhere },
        include: {
          department: true,
          category: true,
          type: true,
        },
        orderBy,
        skip: resolved.skip,
        take: resolved.pageSize,
      });
      records = rows.map((row) => {
        const departmentReady =
          !row.department.isDeleted && row.department.isActive;
        const categoryReady = !row.category.isDeleted && row.category.isActive;
        const typeReady =
          !row.type || (!row.type.isDeleted && row.type.isActive);
        const canRestore = departmentReady && categoryReady && typeReady;
        const restoreBlockReason = !departmentReady
          ? 'Restore and activate the parent Department first.'
          : !categoryReady
            ? 'Restore and activate the parent Category first.'
            : !typeReady
              ? 'Restore and activate the parent Type first.'
              : null;
        return {
          id: row.id,
          section,
          name: row.name,
          parentName: row.category.name,
          detail: row.department.name,
          deletedAt: row.deletedAt ?? row.updatedAt,
          deletedByUserId: row.deletedByUserId,
          deletedByEmail: row.deletedByEmail,
          deleteReason: row.deleteReason,
          canRestore,
          restoreBlockReason,
        };
      });
    }

    return {
      section,
      records,
      counts,
      pagination: buildPaginationMeta({
        page: resolved.page,
        pageSize: resolved.pageSize,
        total,
        itemCount: records.length,
      }),
      filters: {
        search,
        sort: query.sort ?? 'DELETED_DESC',
      },
    };
  }

  async restoreMenuTrashRecord(
    businessId: string,
    section: MenuTrashSection,
    id: string,
    dto: MenuTrashMutationDto,
    actor?: DepartmentActor,
  ) {
    const reason = this.requireMenuTrashGovernance(dto);

    return this.prisma.$transaction(async (tx: Prisma.TransactionClient) => {
      if (section === 'DEPARTMENTS') {
        await this.acquireCatalogLocks(tx, [this.catalogDepartmentLock(businessId, id)]);
        const department = await tx.productionDepartment.findFirst({
          where: { id, businessId, isDeleted: true },
        });
        if (!department) throw new NotFoundException('Trashed Department not found');

        const restored = await tx.productionDepartment.update({
          where: { id },
          data: {
            isDeleted: false,
            isActive: false,
            deletedAt: null,
            deletedByUserId: null,
            deletedByEmail: null,
            deleteReason: null,
          },
        });
        await tx.platformAuditLog.create({
          data: {
            actorUserId: this.departmentActorUserId(actor),
            targetBusinessId: businessId,
            action: 'PRODUCTION_DEPARTMENT_RESTORED_FROM_TRASH',
            entityType: 'ProductionDepartment',
            entityId: id,
            description: `Production department "${restored.name}" restored from Menu Trash as inactive.`,
            beforeState: this.departmentAuditState(department) as Prisma.InputJsonValue,
            afterState: this.departmentAuditState(restored) as Prisma.InputJsonValue,
            metadata: { reason },
          },
        });
        return {
          success: true,
          message: `Department "${restored.name}" restored as inactive. Review and activate it when ready.`,
          section,
          id,
        };
      }

      if (section === 'CATEGORIES') {
        await this.acquireCatalogLocks(tx, [this.catalogCategoryLock(businessId, id)]);
        const category = await tx.menuCategory.findFirst({
          where: { id, businessId, isDeleted: true },
          include: { department: true },
        });
        if (!category) throw new NotFoundException('Trashed Category not found');
        if (!category.department || category.department.isDeleted) {
          throw new ConflictException({
            code: 'MENU_CATEGORY_RESTORE_PARENT_REQUIRED',
            message: `Restore the parent Department before restoring "${category.name}".`,
          });
        }

        const restored = await tx.menuCategory.update({
          where: { id },
          data: {
            isDeleted: false,
            isActive: false,
            deletedAt: null,
            deletedByUserId: null,
            deletedByEmail: null,
            deleteReason: null,
          },
        });
        await this.writeCatalogAudit(
          tx,
          businessId,
          actor,
          'MENU_CATEGORY_RESTORED_FROM_TRASH',
          'MenuCategory',
          id,
          `Menu category "${restored.name}" restored from Menu Trash as inactive.`,
          this.categoryAuditState(category),
          this.categoryAuditState(restored),
          { reason },
        );
        return {
          success: true,
          message: `Category "${restored.name}" restored as inactive. Review and activate it when ready.`,
          section,
          id,
        };
      }

      if (section === 'TYPES') {
        await this.acquireCatalogLocks(tx, [this.catalogTypeLock(businessId, id)]);
        const type = await tx.menuType.findFirst({
          where: { id, businessId, isDeleted: true },
          include: { category: { include: { department: true } } },
        });
        if (!type) throw new NotFoundException('Trashed Type not found');
        if (type.category.isDeleted) {
          throw new ConflictException({
            code: 'MENU_TYPE_RESTORE_CATEGORY_REQUIRED',
            message: `Restore the parent Category before restoring "${type.name}".`,
          });
        }
        if (!type.category.department || type.category.department.isDeleted) {
          throw new ConflictException({
            code: 'MENU_TYPE_RESTORE_DEPARTMENT_REQUIRED',
            message: `Restore the parent Department before restoring "${type.name}".`,
          });
        }

        const restored = await tx.menuType.update({
          where: { id },
          data: {
            isDeleted: false,
            isActive: false,
            deletedAt: null,
            deletedByUserId: null,
            deletedByEmail: null,
            deleteReason: null,
          },
        });
        await this.writeCatalogAudit(
          tx,
          businessId,
          actor,
          'MENU_TYPE_RESTORED_FROM_TRASH',
          'MenuType',
          id,
          `Menu type "${restored.name}" restored from Menu Trash as inactive.`,
          this.typeAuditState(type),
          this.typeAuditState(restored),
          { reason },
        );
        return {
          success: true,
          message: `Type "${restored.name}" restored as inactive. Review and activate it when ready.`,
          section,
          id,
        };
      }

      await this.acquireMenuItemLifecycleLock(tx, businessId, id);
      const item = await tx.menuItem.findFirst({
        where: { id, businessId, isDeleted: true },
      });
      if (!item) throw new NotFoundException('Trashed Menu Item not found');

      await this.ensureMenuItemParentsAreActiveInTransaction(
        tx,
        businessId,
        item.departmentId,
        item.categoryId,
        item.typeId,
      );

      const restored = await tx.menuItem.update({
        where: { id },
        data: {
          isDeleted: false,
          isAvailable: false,
          showInPOS: false,
          deletedAt: null,
          deletedByUserId: null,
          deletedByEmail: null,
          deleteReason: null,
        },
      });
      await tx.menuItemOutletAssignment.updateMany({
        where: { businessId, menuItemId: id },
        data: {
          isAvailable: false,
          showInPOS: false,
          recordVersion: { increment: 1 },
        },
      });
      await this.writeCatalogAudit(
        tx,
        businessId,
        actor,
        'MENU_ITEM_RESTORED_FROM_TRASH',
        'MenuItem',
        id,
        `Menu item "${restored.name}" restored from Menu Trash with outlet visibility disabled.`,
        this.itemAuditState(item),
        this.itemAuditState(restored),
        { reason },
      );
      return {
        success: true,
        message:
          `Menu Item "${restored.name}" restored. Outlet availability and POS visibility remain disabled until reviewed.`,
        section,
        id,
      };
    });
  }

  private async governedRecipeMenuItemIds(
    businessId: string,
  ): Promise<string[]> {
    const rows = await this.prisma.$queryRaw<Array<{ menuItemId: string }>>(Prisma.sql`
      SELECT DISTINCT "menuItemId"
      FROM "RecipeCostingRecipe"
      WHERE "businessId" = ${businessId}
    `);

    return rows
      .map((row) => this.cleanText(row.menuItemId))
      .filter((menuItemId): menuItemId is string => Boolean(menuItemId));
  }

  private buildMenuItemRegisterWhere(
    businessId: string,
    outletId: string,
    query: MenuItemsQueryDto,
    isDeleted: boolean,
    governedRecipeMenuItemIds: readonly string[] = [],
  ): Prisma.MenuItemWhereInput {
    const search = this.cleanText(query.search);
    const where: Prisma.MenuItemWhereInput = {
      businessId,
      isDeleted,
    };

    if (query.departmentId) {
      where.departmentId = query.departmentId;
    }
    if (query.categoryId) {
      where.categoryId = query.categoryId;
    }
    if (query.typeId) {
      where.typeId = query.typeId;
    }
    if (query.availability === 'AVAILABLE') {
      where.outletAssignments = {
        some: {
          outletId,
          isAvailable: true,
        },
      };
    } else if (query.availability === 'UNAVAILABLE') {
      where.outletAssignments = {
        none: {
          outletId,
          isAvailable: true,
        },
      };
    }
    const posTaxReadyWhere = buildMenuItemPosTaxReadyWhere();
    if (query.visibility === 'SHOWN') {
      where.AND = [
        {
          outletAssignments: {
            some: {
              outletId,
              isAvailable: true,
              showInPOS: true,
            },
          },
        },
        posTaxReadyWhere,
      ];
    } else if (query.visibility === 'HIDDEN') {
      where.AND = [
        {
          OR: [
            {
              outletAssignments: {
                none: {
                  outletId,
                  isAvailable: true,
                  showInPOS: true,
                },
              },
            },
            { NOT: posTaxReadyWhere },
          ],
        },
      ];
    }
    if (!isDeleted && query.recipeState === 'MAPPED') {
      where.id = {
        in: [...governedRecipeMenuItemIds],
      };
    } else if (
      !isDeleted &&
      query.recipeState === 'MISSING' &&
      governedRecipeMenuItemIds.length > 0
    ) {
      where.id = {
        notIn: [...governedRecipeMenuItemIds],
      };
    }
    if (search) {
      where.OR = [
        {
          id: {
            contains: search,
            mode: 'insensitive',
          },
        },
        {
          name: {
            contains: search,
            mode: 'insensitive',
          },
        },
        {
          description: {
            contains: search,
            mode: 'insensitive',
          },
        },
        {
          department: {
            is: {
              name: {
                contains: search,
                mode: 'insensitive',
              },
            },
          },
        },
        {
          category: {
            is: {
              name: {
                contains: search,
                mode: 'insensitive',
              },
            },
          },
        },
        {
          type: {
            is: {
              name: {
                contains: search,
                mode: 'insensitive',
              },
            },
          },
        },
      ];
    }

    return where;
  }

  private buildMenuItemRegisterOrderBy(
    sort: MenuItemSort | undefined,
    isDeleted: boolean,
  ): Prisma.MenuItemOrderByWithRelationInput[] {
    const selectedSort = sort ?? (isDeleted ? 'UPDATED_DESC' : 'NAME_ASC');
    if (selectedSort === 'NAME_DESC') {
      return [{ name: 'desc' }, { id: 'asc' }];
    }
    if (selectedSort === 'DEPARTMENT_ASC') {
      return [
        { department: { name: 'asc' } },
        { category: { name: 'asc' } },
        { name: 'asc' },
        { id: 'asc' },
      ];
    }
    if (selectedSort === 'CATEGORY_ASC') {
      return [
        { category: { name: 'asc' } },
        { type: { name: 'asc' } },
        { name: 'asc' },
        { id: 'asc' },
      ];
    }
    if (selectedSort === 'PRICE_ASC') {
      return [{ price: 'asc' }, { name: 'asc' }, { id: 'asc' }];
    }
    if (selectedSort === 'PRICE_DESC') {
      return [{ price: 'desc' }, { name: 'asc' }, { id: 'asc' }];
    }
    if (selectedSort === 'SORT_ORDER') {
      return [{ sortOrder: 'asc' }, { name: 'asc' }, { id: 'asc' }];
    }
    if (selectedSort === 'UPDATED_DESC') {
      return [{ updatedAt: 'desc' }, { name: 'asc' }, { id: 'asc' }];
    }
    return [{ name: 'asc' }, { id: 'asc' }];
  }

  private menuItemRegisterInclude(outletId: string) {
    return {
      category: true,
      department: true,
      type: true,
      outletAssignments: {
        where: { outletId },
        include: {
          outlet: {
            select: {
              id: true,
              name: true,
              code: true,
              status: true,
            },
          },
        },
        orderBy: [
          { outlet: { sortOrder: 'asc' } },
          { outlet: { name: 'asc' } },
        ],
      },
    } satisfies Prisma.MenuItemInclude;
  }

  async findItemsRegister(
    businessId: string,
    outletId: string,
    query: MenuItemsQueryDto = {},
  ) {
    const governedRecipeMenuItemIds =
      await this.governedRecipeMenuItemIds(businessId);
    const where = this.buildMenuItemRegisterWhere(
      businessId,
      outletId,
      query,
      false,
      governedRecipeMenuItemIds,
    );
    const parsed = parsePagination(query, {
      defaultPageSize: 25,
      maxPageSize: 250,
    });
    const baseWhere: Prisma.MenuItemWhereInput = {
      businessId,
      isDeleted: false,
    };

    const [
      filteredTotal,
      totalItems,
      availableItems,
      shownItems,
      recipeMissingItems,
      trashItems,
      averagePriceResult,
    ] = await Promise.all([
      this.prisma.menuItem.count({ where }),
      this.prisma.menuItem.count({ where: baseWhere }),
      this.prisma.menuItem.count({
        where: {
          ...baseWhere,
          outletAssignments: {
            some: {
              outletId,
              isAvailable: true,
            },
          },
        },
      }),
      this.prisma.menuItem.count({
        where: {
          ...baseWhere,
          outletAssignments: {
            some: {
              outletId,
              isAvailable: true,
              showInPOS: true,
            },
          },
          AND: [buildMenuItemPosTaxReadyWhere()],
        },
      }),
      this.prisma.menuItem.count({
        where: {
          ...baseWhere,
          ...(governedRecipeMenuItemIds.length > 0
            ? {
                id: {
                  notIn: [...governedRecipeMenuItemIds],
                },
              }
            : {}),
        },
      }),
      this.prisma.menuItem.count({
        where: {
          businessId,
          isDeleted: true,
        },
      }),
      this.prisma.menuItemOutletAssignment.aggregate({
        where: {
          businessId,
          outletId,
          menuItem: {
            is: {
              businessId,
              isDeleted: false,
            },
          },
        },
        _avg: {
          priceOverride: true,
        },
      }),
    ]);

    const resolved = resolvePaginationForTotal(parsed, filteredTotal);
    const itemRows = await this.prisma.menuItem.findMany({
      where,
      include: this.menuItemRegisterInclude(outletId),
      orderBy: this.buildMenuItemRegisterOrderBy(query.sort, false),
      skip: resolved.skip,
      take: resolved.pageSize,
    });
    // SOFTZENO_MENU_FINAL_24_UNRESOLVED_ORDER_TRASH_READINESS
    const liveOrderLinks =
      itemRows.length === 0
        ? []
        : await this.prisma.orderItem.findMany({
            where: {
              businessId,
              menuItemId: {
                in: itemRows.map((item) => item.id),
              },
              status: {
                not: OrderItemStatus.CANCELLED,
              },
              order: {
                status: {
                  in: [
                    OrderStatus.OPEN,
                    OrderStatus.SENT_TO_KITCHEN,
                    OrderStatus.BILLED,
                  ],
                },
              },
            },
            select: {
              menuItemId: true,
              order: {
                select: {
                  id: true,
                  orderNumber: true,
                  status: true,
                },
              },
            },
          });

    const liveOrdersByMenuItem = new Map<
      string,
      Map<
        string,
        { id: string; orderNumber: number; status: OrderStatus }
      >
    >();

    for (const link of liveOrderLinks) {
      if (!link.menuItemId) continue;
      let orders = liveOrdersByMenuItem.get(link.menuItemId);
      if (!orders) {
        orders = new Map();
        liveOrdersByMenuItem.set(link.menuItemId, orders);
      }
      orders.set(link.order.id, link.order);
    }

    const items = itemRows.map((item) => {
      const activeOrders = Array.from(
        liveOrdersByMenuItem.get(item.id)?.values() ?? [],
      );
      const orderPreview = activeOrders
        .slice(0, 3)
        .map((order) => `#${order.orderNumber}`)
        .join(', ');
      const remainingCount = Math.max(activeOrders.length - 3, 0);

      return {
        ...this.serializeMenuItemRegisterRow(item),
        trashReadiness: {
          canMoveToTrash: activeOrders.length === 0,
          activeOrderCount: activeOrders.length,
          activeOrders: activeOrders.slice(0, 10),
          blockReason:
            activeOrders.length === 0
              ? null
              :
                  `This item is still used by ${activeOrders.length} unresolved ${
                    activeOrders.length === 1 ? 'order' : 'orders'
                  }. Complete or cancel ${
                    activeOrders.length === 1 ? 'that order' : 'those orders'
                  } before moving it to Trash.` +
                  (orderPreview
                    ? ` Active: ${orderPreview}${
                        remainingCount > 0 ? ` +${remainingCount} more` : ''
                      }.`
                    : ''),
        },
      };
    });
    const hiddenItems = Math.max(0, totalItems - shownItems);

    return {
      items,
      pagination: buildPaginationMeta({
        page: resolved.page,
        pageSize: resolved.pageSize,
        total: filteredTotal,
        itemCount: items.length,
      }),
      totals: {
        totalItems,
        availableItems,
        shownItems,
        hiddenItems,
        recipeMissingItems,
        trashItems,
        averagePrice: Number(averagePriceResult._avg.priceOverride ?? 0),
      },
      filters: {
        search: this.cleanText(query.search),
        departmentId: query.departmentId ?? null,
        categoryId: query.categoryId ?? null,
        typeId: query.typeId ?? null,
        availability: query.availability ?? 'ALL',
        visibility: query.visibility ?? 'ALL',
        recipeState: query.recipeState ?? 'ALL',
        sort: query.sort ?? 'NAME_ASC',
      },
    };
  }

  async findTrashedItemsRegister(
    businessId: string,
    outletId: string,
    query: MenuItemsQueryDto = {},
  ) {
    const where = this.buildMenuItemRegisterWhere(
      businessId,
      outletId,
      query,
      true,
    );
    const parsed = parsePagination(query, {
      defaultPageSize: 25,
      maxPageSize: 250,
    });
    const [filteredTotal, trashItems] = await Promise.all([
      this.prisma.menuItem.count({ where }),
      this.prisma.menuItem.count({
        where: {
          businessId,
          isDeleted: true,
        },
      }),
    ]);
    const resolved = resolvePaginationForTotal(parsed, filteredTotal);
    const items = await this.prisma.menuItem.findMany({
      where,
      include: this.menuItemRegisterInclude(outletId),
      orderBy: this.buildMenuItemRegisterOrderBy(query.sort, true),
      skip: resolved.skip,
      take: resolved.pageSize,
    });

    return {
      items,
      pagination: buildPaginationMeta({
        page: resolved.page,
        pageSize: resolved.pageSize,
        total: filteredTotal,
        itemCount: items.length,
      }),
      totals: {
        trashItems,
        filteredTrashItems: filteredTotal,
      },
      filters: {
        search: this.cleanText(query.search),
        departmentId: query.departmentId ?? null,
        categoryId: query.categoryId ?? null,
        typeId: query.typeId ?? null,
        sort: query.sort ?? 'UPDATED_DESC',
      },
    };
  }

  async findTrashedItems(businessId: string, outletId: string) {
    return this.prisma.menuItem.findMany({
      where: {
        businessId,
        isDeleted: true,
      },
      include: {
        category: true,
        department: true,
        type: true,
        outletAssignments: {
          where: { outletId },
          include: {
            outlet: {
              select: {
                id: true,
                name: true,
                code: true,
                status: true,
              },
            },
          },
        },
      },
      orderBy: [
        { updatedAt: 'desc' },
        { name: 'asc' },
      ],
    });
  }
  async findItems(businessId: string, outletId: string) {
    const items = await this.prisma.menuItem.findMany({
      where: {
        businessId,
        isDeleted: false,
      },
      include: {
        category: true,
        department: true,
        type: true,
        outletAssignments: {
          where: { outletId },
          include: {
            outlet: {
              select: {
                id: true,
                name: true,
                code: true,
                status: true,
              },
            },
          },
        },
      },
      orderBy: [
        { sortOrder: 'asc' },
        { name: 'asc' },
      ],
    });

    return items.map((item) => this.serializeMenuItemRegisterRow(item));
  }
  async findPOSItems(businessId: string, outletId?: string) {
    const cleanOutletId = this.cleanText(outletId);
    if (!cleanOutletId) {
      throw new BadRequestException({
        code: 'POS_OUTLET_CONTEXT_REQUIRED',
        message:
          'Select an outlet before loading the POS menu. Business-wide menu pricing cannot be used for operational sales.',
      });
    }

    const outlet = await this.prisma.outlet.findFirst({
      where: {
        id: cleanOutletId,
        businessId,
        status: 'ACTIVE',
      },
      select: { id: true, name: true },
    });
    if (!outlet) {
      throw new BadRequestException({
        code: 'POS_OUTLET_CONTEXT_INVALID',
        message: 'The selected POS outlet is unavailable.',
      });
    }

    const items = await this.prisma.menuItem.findMany({
      where: {
        businessId,
        isDeleted: false,
        AND: [buildMenuItemPosTaxReadyWhere()],
        outletAssignments: {
          some: {
            businessId,
            outletId: cleanOutletId,
            isAvailable: true,
            showInPOS: true,
          },
        },
        category: {
          isActive: true,
        },
        department: {
          isActive: true,
        },
        OR: [
          { typeId: null },
          { type: { isActive: true } },
        ],
      },
      include: {
        category: true,
        department: true,
        type: true,
        outletAssignments: {
          where: {
            businessId,
            outletId: cleanOutletId,
          },
          take: 1,
        },
      },
      orderBy: [
        {
          category: {
            sortOrder: 'asc',
          },
        },
        { sortOrder: 'asc' },
        { name: 'asc' },
      ],
    });

    return items.map((item) => {
      const assignment = item.outletAssignments[0];
      if (!assignment) {
        throw new ConflictException({
          code: 'MENU_OUTLET_ASSIGNMENT_MISSING',
          message: `Operational menu assignment is missing for "${item.name}" in the selected outlet.`,
        });
      }
      return {
        ...item,
        businessPrice: item.price,
        outletPriceOverride: assignment.priceOverride,
        price: assignment.priceOverride,
        outletAssignment: assignment
          ? {
              outletId: cleanOutletId,
              outletName: outlet.name,
              isAvailable: assignment.isAvailable,
              showInPOS: assignment.showInPOS,
              priceOverride: assignment.priceOverride,
            }
          : null,
      };
    });
  }

  async createItem(
    businessId: string,
    dto: CreateMenuItemDto,
    actor?: DepartmentActor,
  ) {
    const name = this.cleanText(dto.name);

    if (!name) {
      throw new BadRequestException('Menu item name is required');
    }

    if (dto.showInPOS === true) {
      throw this.taxSetupRequiredForPosError(name);
    }

    return this.prisma.$transaction(async (tx: Prisma.TransactionClient) => {
      await this.acquireMenuItemNameLock(tx, businessId, name);

      await this.ensureUniqueItemNameInTransaction(
        tx,
        businessId,
        name,
      );

      await this.ensureMenuItemParentsAreActiveInTransaction(
        tx,
        businessId,
        dto.departmentId,
        dto.categoryId,
        dto.typeId,
      );

      const created = await tx.menuItem.create({
        data: {
          businessId,
          categoryId: dto.categoryId,
          departmentId: dto.departmentId,
          typeId: dto.typeId ?? null,
          name,
          description: dto.description ? this.cleanText(dto.description) : null,
          price: new Prisma.Decimal(dto.price),
          costPrice:
            dto.costPrice === undefined || dto.costPrice === null
              ? null
              : new Prisma.Decimal(dto.costPrice),
          vatIncluded: dto.vatIncluded ?? true,
          showInPOS: false,
          isAvailable: dto.isAvailable ?? true,
          stock: dto.stock ?? null,
          lowStockLimit: dto.lowStockLimit ?? null,
          imageUrl: dto.imageUrl ? this.cleanText(dto.imageUrl) : null,
          sortOrder: dto.sortOrder ?? 0,
        },
        include: {
          category: true,
          department: true,
          type: true,
        },
      });

      await this.writeCatalogAudit(
        tx,
        businessId,
        actor,
        'MENU_ITEM_CREATED',
        'MenuItem',
        created.id,
        `Menu item "${created.name}" created.`,
        null,
        this.itemAuditState(created),
        {
          source: 'DIRECT_API',
        },
      );

      return created;
    });
  }

  async updateItem(
    businessId: string,
    itemId: string,
    dto: UpdateMenuItemDto,
    actor?: DepartmentActor,
  ) {
    const nextName =
      dto.name !== undefined ? this.cleanText(dto.name) : undefined;

    if (nextName !== undefined && !nextName) {
      throw new BadRequestException('Menu item name is required');
    }

    return this.prisma.$transaction(async (tx: Prisma.TransactionClient) => {
      await this.acquireMenuItemLifecycleLock(tx, businessId, itemId);

      const item = await tx.menuItem.findFirst({
        where: {
          id: itemId,
          businessId,
          isDeleted: false,
        },
      });

      if (!item) {
        throw new NotFoundException('Menu item not found');
      }

      const nextDepartmentId = dto.departmentId ?? item.departmentId;
      const nextCategoryId = dto.categoryId ?? item.categoryId;
      const nextTypeId =
        dto.typeId !== undefined ? dto.typeId || null : item.typeId;

      if (
        dto.departmentId !== undefined ||
        dto.categoryId !== undefined ||
        dto.typeId !== undefined
      ) {
        await this.ensureMenuItemParentsAreActiveInTransaction(
          tx,
          businessId,
          nextDepartmentId,
          nextCategoryId,
          nextTypeId,
        );
      }

      const nameChanged =
        nextName !== undefined && nextName !== item.name;
      const departmentChanged =
        dto.departmentId !== undefined &&
        dto.departmentId !== item.departmentId;

      if (nameChanged || departmentChanged) {
        await this.assertMenuItemOperationalIdentityMutable(
          tx,
          businessId,
          itemId,
        );
      }

      if (nameChanged && nextName) {
        await this.acquireMenuItemNameLock(
          tx,
          businessId,
          nextName,
        );
        await this.ensureUniqueItemNameInTransaction(
          tx,
          businessId,
          nextName,
          itemId,
        );
      }

      if (dto.showInPOS === true) {
        this.assertMenuItemTaxReadyForPOS(item);
      }

      const updated = await tx.menuItem.update({
        where: {
          id: itemId,
        },
        data: {
          ...(dto.categoryId !== undefined
            ? { categoryId: dto.categoryId }
            : {}),
          ...(dto.departmentId !== undefined
            ? { departmentId: dto.departmentId }
            : {}),
          ...(dto.typeId !== undefined
            ? { typeId: dto.typeId || null }
            : {}),
          ...(nextName !== undefined ? { name: nextName } : {}),
          ...(dto.description !== undefined
            ? {
                description: dto.description
                  ? this.cleanText(dto.description)
                  : null,
              }
            : {}),
          ...(dto.price !== undefined
            ? { price: new Prisma.Decimal(dto.price) }
            : {}),
          ...(dto.costPrice !== undefined
            ? {
                costPrice:
                  dto.costPrice === null
                    ? null
                    : new Prisma.Decimal(dto.costPrice),
              }
            : {}),
          ...(dto.vatIncluded !== undefined
            ? { vatIncluded: dto.vatIncluded }
            : {}),
          ...(dto.showInPOS !== undefined
            ? { showInPOS: dto.showInPOS }
            : {}),
          ...(dto.isAvailable !== undefined
            ? { isAvailable: dto.isAvailable }
            : {}),
          ...(dto.stock !== undefined ? { stock: dto.stock } : {}),
          ...(dto.lowStockLimit !== undefined
            ? { lowStockLimit: dto.lowStockLimit }
            : {}),
          ...(dto.imageUrl !== undefined
            ? {
                imageUrl: dto.imageUrl
                  ? this.cleanText(dto.imageUrl)
                  : null,
              }
            : {}),
          ...(dto.sortOrder !== undefined
            ? { sortOrder: dto.sortOrder }
            : {}),
        },
        include: {
          category: true,
          department: true,
          type: true,
        },
      });

      await this.writeCatalogAudit(
        tx,
        businessId,
        actor,
        'MENU_ITEM_UPDATED',
        'MenuItem',
        updated.id,
        `Menu item "${updated.name}" changed.`,
        this.itemAuditState(item),
        this.itemAuditState(updated),
        {
          source: 'DIRECT_API',
        },
      );

      return updated;
    });
  }

  private requireTaxClassificationBusinessId(
    user: MenuTaxClassificationUser,
  ) {
    const businessId = this.cleanText(user.businessId);
    if (!businessId) {
      throw new BadRequestException('Business context is required');
    }
    return businessId;
  }

  private normalizeTaxClassificationCode(value: unknown) {
    const code = this.cleanText(value).toUpperCase();
    return code || null;
  }

  private async resolveTaxClassificationRate(
    client: Pick<Prisma.TransactionClient, 'businessTaxProfile'>,
    businessId: string,
    treatment: TaxTreatment,
    suppliedValue?: number | null,
    expectedVatProfileUpdatedAt?: string | null,
  ) {
    const supplied =
      suppliedValue !== undefined && suppliedValue !== null
        ? Number(suppliedValue)
        : null;

    if (supplied !== null && !Number.isFinite(supplied)) {
      throw new BadRequestException('Tax rate must be a valid number');
    }

    if (treatment === TaxTreatment.TAXABLE) {
      const profile = await client.businessTaxProfile.findUnique({
        where: { businessId },
        select: {
          vatRegistered: true,
          defaultVatRate: true,
          updatedAt: true,
        },
      });

      if (!profile) {
        throw new BadRequestException(
          'Complete Business / IRD Profile before marking this item as VAT applicable.',
        );
      }

      if (!profile.vatRegistered) {
        throw new BadRequestException(
          'VAT registration is turned off in Business / IRD Profile.',
        );
      }

      if (
        expectedVatProfileUpdatedAt &&
        profile.updatedAt.toISOString() !== expectedVatProfileUpdatedAt
      ) {
        throw new ConflictException({
          code: 'VAT_PROFILE_VERSION_CONFLICT',
          message:
            'Business / IRD Profile changed after this item was opened. Refresh the item and review the latest VAT rate before saving.',
          expectedVatProfileUpdatedAt,
          currentVatProfileUpdatedAt: profile.updatedAt.toISOString(),
        });
      }

      const profileRatePercent = Number(profile.defaultVatRate);
      if (
        !Number.isFinite(profileRatePercent) ||
        profileRatePercent <= 0 ||
        profileRatePercent > 100
      ) {
        throw new BadRequestException(
          'Set a valid VAT rate in Business / IRD Profile before marking this item as VAT applicable.',
        );
      }

      const inheritedRate = new Prisma.Decimal(profile.defaultVatRate)
        .div(100)
        .toDecimalPlaces(6);

      if (supplied !== null) {
        const suppliedRate = new Prisma.Decimal(supplied).toDecimalPlaces(6);
        if (!suppliedRate.equals(inheritedRate)) {
          throw new BadRequestException(
            'VAT rate is controlled by Business / IRD Profile and cannot be changed from Menu.',
          );
        }
      }

      return inheritedRate;
    }

    if (treatment === TaxTreatment.ZERO_RATED) {
      if (supplied !== null && supplied !== 0) {
        throw new BadRequestException(
          'Zero-rated items must use a tax rate of 0',
        );
      }
      return new Prisma.Decimal(0);
    }

    if (supplied !== null && supplied !== 0) {
      throw new BadRequestException(
        'No-VAT and exempt items cannot carry a positive tax rate',
      );
    }

    return null;
  }

  private decimalClassificationRate(value: Prisma.Decimal | null) {
    return value === null ? null : value.toDecimalPlaces(6).toString();
  }

  private serializeTaxClassificationItem(item: {
    id: string;
    name: string;
    taxTreatment: TaxTreatment | null;
    taxRate: Prisma.Decimal | null;
    taxClassificationCode: string | null;
    taxClassificationReason: string | null;
    taxClassificationSource: TaxClassificationSource | null;
    taxClassificationVersion: number | null;
    taxClassificationEffectiveFrom: Date | null;
    taxClassificationUpdatedAt: Date | null;
    taxClassificationUpdatedByUserId: string | null;
  }) {
    return {
      id: item.id,
      name: item.name,
      taxTreatment: item.taxTreatment,
      taxRate: item.taxRate === null ? null : Number(item.taxRate),
      taxClassificationCode: item.taxClassificationCode,
      taxClassificationReason: item.taxClassificationReason,
      taxClassificationSource: item.taxClassificationSource,
      taxClassificationVersion: item.taxClassificationVersion ?? 0,
      taxClassificationEffectiveFrom:
        item.taxClassificationEffectiveFrom?.toISOString() ?? null,
      taxClassificationUpdatedAt:
        item.taxClassificationUpdatedAt?.toISOString() ?? null,
      taxClassificationUpdatedByUserId:
        item.taxClassificationUpdatedByUserId,
    };
  }

  private serializeTaxClassificationHistory(row: {
    id: string;
    version: number;
    treatment: TaxTreatment;
    taxRate: Prisma.Decimal | null;
    classificationCode: string | null;
    reason: string;
    source: TaxClassificationSource;
    effectiveFrom: Date;
    effectiveTo: Date | null;
    createdByUserId: string | null;
    createdByEmail: string | null;
    createdByName: string | null;
    createdAt: Date;
  }) {
    return {
      id: row.id,
      version: row.version,
      treatment: row.treatment,
      taxRate: row.taxRate === null ? null : Number(row.taxRate),
      classificationCode: row.classificationCode,
      reason: row.reason,
      source: row.source,
      effectiveFrom: row.effectiveFrom.toISOString(),
      effectiveTo: row.effectiveTo?.toISOString() ?? null,
      createdByUserId: row.createdByUserId,
      createdByEmail: row.createdByEmail,
      createdByName: row.createdByName,
      createdAt: row.createdAt.toISOString(),
    };
  }

  private async prepareEditorTaxSetup(
    user: MenuTaxClassificationUser,
    businessId: string,
    taxSetup?: MenuItemEditorTaxSetupDto,
  ): Promise<PreparedMenuEditorTaxSetup | null> {
    if (!taxSetup) return null;

    await this.staffPermissionService.require(
      user,
      'menu.taxClassification.manage',
      businessId,
    );

    if (!taxSetup.confirmed) {
      throw new BadRequestException(
        'Confirm that the VAT setup is correct before saving.',
      );
    }
    if (
      !Number.isInteger(taxSetup.expectedVersion) ||
      taxSetup.expectedVersion < 0
    ) {
      throw new BadRequestException(
        'Expected VAT setup version must be a non-negative integer.',
      );
    }

    return {
      treatment: taxSetup.treatment,
      suppliedTaxRate: taxSetup.taxRate,
      expectedVatProfileUpdatedAt:
        this.cleanText(taxSetup.expectedVatProfileUpdatedAt) || null,
      classificationCode: this.normalizeTaxClassificationCode(
        taxSetup.classificationCode,
      ),
      reasonCode: taxSetup.reasonCode || null,
      reasonNote: this.cleanText(taxSetup.reasonNote),
      expectedVersion: taxSetup.expectedVersion,
      userId: this.cleanText(user.userId || user.id) || null,
      userEmail: this.cleanText(user.email) || null,
      userName: this.cleanText(user.name || user.fullName) || null,
    };
  }

  private resolveEditorVatHistoryReason(
    taxSetup: PreparedMenuEditorTaxSetup,
    current: {
      taxTreatment: TaxTreatment | null;
      taxClassificationVersion: number | null;
    } | null,
  ) {
    const currentVersion = current?.taxClassificationVersion ?? 0;
    const isInitialSetup = currentVersion === 0 && !current?.taxTreatment;
    const isExceptionalTreatment =
      taxSetup.treatment === TaxTreatment.EXEMPT ||
      taxSetup.treatment === TaxTreatment.ZERO_RATED;

    if (isInitialSetup && !isExceptionalTreatment) {
      return 'Initial VAT setup';
    }

    const reasonCode = taxSetup.reasonCode;
    if (!reasonCode) {
      throw new BadRequestException(
        isInitialSetup
          ? 'Choose why this exceptional VAT setup is being used.'
          : 'Choose why the VAT setup is changing.',
      );
    }

    const reasonLabels: Record<MenuItemVatChangeReasonCode, string> = {
      [MenuItemVatChangeReasonCode.CORRECT_ORIGINAL_SETUP]:
        'Correcting the original VAT setup',
      [MenuItemVatChangeReasonCode.ACCOUNTANT_OR_ADVISER_GUIDANCE]:
        'Accountant or tax adviser guidance',
      [MenuItemVatChangeReasonCode.BUSINESS_VAT_STATUS_CHANGED]:
        'Business VAT status changed',
      [MenuItemVatChangeReasonCode.ITEM_VAT_TREATMENT_CHANGED]:
        'Item VAT treatment changed',
      [MenuItemVatChangeReasonCode.OTHER]: 'Other VAT setup reason',
    };

    const note = taxSetup.reasonNote;
    if (
      reasonCode === MenuItemVatChangeReasonCode.OTHER &&
      note.length < 5
    ) {
      throw new BadRequestException(
        'Add a short note when Other is selected.',
      );
    }

    const label = reasonLabels[reasonCode];
    const detail = note ? `${label}: ${note}` : label;
    return isInitialSetup ? `Initial VAT setup — ${detail}` : detail;
  }

  async getTaxClassificationSummary(businessId: string) {
    const cleanBusinessId = this.cleanText(businessId);
    if (!cleanBusinessId) {
      throw new BadRequestException('Business context is required');
    }

    const baseWhere: Prisma.MenuItemWhereInput = {
      businessId: cleanBusinessId,
      isDeleted: false,
    };

    const [
      totalItems,
      unclassifiedItems,
      taxableItems,
      nonTaxableItems,
      exemptItems,
      zeroRatedItems,
      taxProfile,
    ] = await Promise.all([
      this.prisma.menuItem.count({ where: baseWhere }),
      this.prisma.menuItem.count({
        where: { ...baseWhere, taxTreatment: null },
      }),
      this.prisma.menuItem.count({
        where: { ...baseWhere, taxTreatment: TaxTreatment.TAXABLE },
      }),
      this.prisma.menuItem.count({
        where: { ...baseWhere, taxTreatment: TaxTreatment.NON_TAXABLE },
      }),
      this.prisma.menuItem.count({
        where: { ...baseWhere, taxTreatment: TaxTreatment.EXEMPT },
      }),
      this.prisma.menuItem.count({
        where: { ...baseWhere, taxTreatment: TaxTreatment.ZERO_RATED },
      }),
      this.prisma.businessTaxProfile.findUnique({
        where: { businessId: cleanBusinessId },
        select: {
          vatRegistered: true,
          defaultVatRate: true,
          updatedAt: true,
        },
      }),
    ]);

    const defaultVatRatePercent =
      taxProfile === null ? null : Number(taxProfile.defaultVatRate);
    const taxableSetupReady =
      Boolean(taxProfile?.vatRegistered) &&
      defaultVatRatePercent !== null &&
      Number.isFinite(defaultVatRatePercent) &&
      defaultVatRatePercent > 0 &&
      defaultVatRatePercent <= 100;

    return {
      totalItems,
      classifiedItems: totalItems - unclassifiedItems,
      unclassifiedItems,
      taxableItems,
      nonTaxableItems,
      exemptItems,
      zeroRatedItems,
      ready: totalItems > 0 && unclassifiedItems === 0,
      vatProfile: {
        isConfigured: taxProfile !== null,
        vatRegistered: taxProfile?.vatRegistered ?? false,
        defaultVatRatePercent,
        taxableSetupReady,
        updatedAt: taxProfile?.updatedAt.toISOString() ?? null,
        source: 'BUSINESS_IRD_PROFILE' as const,
      },
    };
  }

  async getItemTaxClassificationHistory(
    user: MenuTaxClassificationUser,
    itemId: string,
  ) {
    const businessId = this.requireTaxClassificationBusinessId(user);
    const cleanItemId = this.cleanText(itemId);
    if (!cleanItemId) {
      throw new BadRequestException('Menu item ID is required');
    }

    const item = await this.prisma.menuItem.findFirst({
      where: {
        id: cleanItemId,
        businessId,
        isDeleted: false,
      },
      select: {
        id: true,
        name: true,
        taxTreatment: true,
        taxRate: true,
        taxClassificationCode: true,
        taxClassificationReason: true,
        taxClassificationSource: true,
        taxClassificationVersion: true,
        taxClassificationEffectiveFrom: true,
        taxClassificationUpdatedAt: true,
        taxClassificationUpdatedByUserId: true,
      },
    });

    if (!item) {
      throw new NotFoundException('Active menu item not found');
    }

    const history = await this.prisma.menuItemTaxClassificationHistory.findMany({
      where: {
        businessId,
        menuItemId: cleanItemId,
      },
      orderBy: [{ version: 'desc' }, { createdAt: 'desc' }],
    });

    return {
      item: this.serializeTaxClassificationItem(item),
      history: history.map((row) =>
        this.serializeTaxClassificationHistory(row),
      ),
    };
  }

  async updateItemTaxClassification(
    user: MenuTaxClassificationUser,
    itemId: string,
    dto: UpdateMenuItemTaxClassificationDto,
  ) {
    const businessId = this.requireTaxClassificationBusinessId(user);
    const cleanItemId = this.cleanText(itemId);
    const reason = this.cleanText(dto.reason);
    const classificationCode = this.normalizeTaxClassificationCode(
      dto.classificationCode,
    );

    if (!cleanItemId) {
      throw new BadRequestException('Menu item ID is required');
    }
    if (reason.length < 10) {
      throw new BadRequestException(
        'A classification-change reason of at least 10 characters is required',
      );
    }
    if (!Number.isInteger(dto.expectedVersion) || dto.expectedVersion < 0) {
      throw new BadRequestException(
        'Expected classification version must be a non-negative integer',
      );
    }
    if (dto.confirmText !== 'CONFIRM') {
      throw new BadRequestException(
        'Type CONFIRM to apply this governed tax-classification change',
      );
    }

    const userId = this.cleanText(user.userId || user.id) || null;
    const userEmail = this.cleanText(user.email) || null;
    const userName = this.cleanText(user.name || user.fullName) || null;
    const effectiveFrom = new Date();

    return this.prisma.$transaction(async (tx: Prisma.TransactionClient) => {
      await this.acquireMenuItemLifecycleLock(
        tx,
        businessId,
        cleanItemId,
      );

      const item = await tx.menuItem.findFirst({
        where: {
          id: cleanItemId,
          businessId,
          isDeleted: false,
        },
        select: {
          id: true,
          name: true,
          showInPOS: true,
          taxTreatment: true,
          taxRate: true,
          taxClassificationCode: true,
          taxClassificationReason: true,
          taxClassificationSource: true,
          taxClassificationVersion: true,
          taxClassificationEffectiveFrom: true,
          taxClassificationUpdatedAt: true,
          taxClassificationUpdatedByUserId: true,
        },
      });

      if (!item) {
        throw new NotFoundException('Active menu item not found');
      }

      const wasTaxReadyForPOS = isMenuItemTaxReadyForPOS(item);
      const taxRate = await this.resolveTaxClassificationRate(
        tx,
        businessId,
        dto.treatment,
        dto.taxRate,
      );
      const currentVersion = item.taxClassificationVersion ?? 0;
      if (dto.expectedVersion !== currentVersion) {
        throw new ConflictException({
          code: 'TAX_CLASSIFICATION_VERSION_CONFLICT',
          message:
            'This item classification changed after it was opened. Refresh the classification record and review the latest version before saving.',
          expectedVersion: dto.expectedVersion,
          currentVersion,
        });
      }

      const sameTreatment = item.taxTreatment === dto.treatment;
      const sameRate =
        this.decimalClassificationRate(item.taxRate) ===
        this.decimalClassificationRate(taxRate);
      const sameCode =
        (item.taxClassificationCode || null) === classificationCode;

      if (sameTreatment && sameRate && sameCode) {
        throw new BadRequestException(
          'No tax-classification change was detected',
        );
      }

      const nextVersion = currentVersion + 1;
      const updated = await tx.menuItem.updateMany({
        where: {
          id: cleanItemId,
          businessId,
          isDeleted: false,
          taxClassificationVersion:
            currentVersion === 0 ? null : currentVersion,
        },
        data: {
          taxTreatment: dto.treatment,
          taxRate,
          taxClassificationCode: classificationCode,
          taxClassificationReason: reason,
          taxClassificationSource: TaxClassificationSource.MANUAL,
          taxClassificationVersion: nextVersion,
          taxClassificationEffectiveFrom: effectiveFrom,
          taxClassificationUpdatedAt: effectiveFrom,
          taxClassificationUpdatedByUserId: userId,
          showInPOS: item.showInPOS && wasTaxReadyForPOS,
        },
      });

      if (updated.count !== 1) {
        throw new ConflictException({
          code: 'TAX_CLASSIFICATION_CONCURRENT_UPDATE',
          message:
            'Another user updated this item classification. Refresh and review the latest version before trying again.',
        });
      }

      const history = await tx.menuItemTaxClassificationHistory.create({
        data: {
          businessId,
          menuItemId: cleanItemId,
          version: nextVersion,
          treatment: dto.treatment,
          taxRate,
          classificationCode,
          reason,
          source: TaxClassificationSource.MANUAL,
          effectiveFrom,
          createdByUserId: userId,
          createdByEmail: userEmail,
          createdByName: userName,
        },
      });

      const savedItem = await tx.menuItem.findFirstOrThrow({
        where: {
          id: cleanItemId,
          businessId,
          isDeleted: false,
        },
        select: {
          id: true,
          name: true,
          taxTreatment: true,
          taxRate: true,
          taxClassificationCode: true,
          taxClassificationReason: true,
          taxClassificationSource: true,
          taxClassificationVersion: true,
          taxClassificationEffectiveFrom: true,
          taxClassificationUpdatedAt: true,
          taxClassificationUpdatedByUserId: true,
        },
      });

      return {
        item: this.serializeTaxClassificationItem(savedItem),
        history: this.serializeTaxClassificationHistory(history),
        message: `Tax classification version ${nextVersion} saved for ${savedItem.name}.`,
      };
    });
  }


  async getOutletAdoptionCatalog(
    user: MenuTaxClassificationUser,
    currentOutletId: string,
    requestedSourceOutletId?: string,
  ) {
    const businessId = this.requireTaxClassificationBusinessId(user);
    const currentOutlet = await this.requireActiveBusinessOutlet(
      businessId,
      currentOutletId,
    );

    const sourceOutlets = await this.prisma.outlet.findMany({
      where: {
        businessId,
        status: 'ACTIVE',
        id: { not: currentOutlet.id },
      },
      select: {
        id: true,
        name: true,
        code: true,
        isDefault: true,
        sortOrder: true,
      },
      orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }],
    });

    const cleanRequestedSource = this.cleanText(requestedSourceOutletId);
    const sourceOutlet = cleanRequestedSource
      ? sourceOutlets.find((outlet) => outlet.id === cleanRequestedSource) ?? null
      : sourceOutlets[0] ?? null;

    if (cleanRequestedSource && !sourceOutlet) {
      throw new NotFoundException({
        code: 'MENU_ADOPTION_SOURCE_OUTLET_INVALID',
        message: 'The selected source outlet is unavailable for this business.',
      });
    }

    if (!sourceOutlet) {
      return {
        currentOutlet,
        sourceOutlets,
        sourceOutlet: null,
        items: [],
        authority: 'CURRENT_OUTLET_MENU_ADOPTION',
      };
    }

    const items = await this.prisma.menuItem.findMany({
      where: {
        businessId,
        isDeleted: false,
        outletAssignments: {
          some: { outletId: sourceOutlet.id },
          none: { outletId: currentOutlet.id },
        },
      },
      select: {
        id: true,
        name: true,
        description: true,
        imageUrl: true,
        department: { select: { id: true, name: true } },
        category: { select: { id: true, name: true } },
        type: { select: { id: true, name: true } },
        outletAssignments: {
          where: { outletId: sourceOutlet.id },
          take: 1,
          select: {
            isAvailable: true,
            showInPOS: true,
            priceOverride: true,
          },
        },
      },
      orderBy: [{ name: 'asc' }],
    });

    return {
      currentOutlet,
      sourceOutlets,
      sourceOutlet,
      items: items.map((item) => {
        const assignment = item.outletAssignments[0];
        return {
          id: item.id,
          name: item.name,
          description: item.description,
          imageUrl: item.imageUrl,
          departmentName: item.department?.name ?? null,
          categoryName: item.category?.name ?? null,
          typeName: item.type?.name ?? null,
          sourceSellingPrice: Number(assignment.priceOverride),
          sourceIsAvailable: assignment.isAvailable,
          sourceShowInPOS: assignment.showInPOS,
        };
      }),
      authority: 'CURRENT_OUTLET_MENU_ADOPTION',
    };
  }

  async adoptItemFromOutlet(
    user: MenuTaxClassificationUser,
    currentOutletId: string,
    itemId: string,
    dto: AdoptMenuItemFromOutletDto,
  ) {
    const businessId = this.requireTaxClassificationBusinessId(user);
    const cleanItemId = this.cleanText(itemId);
    const cleanSourceOutletId = this.cleanText(dto.sourceOutletId);
    const cleanReason = this.cleanText(dto.reason);

    if (!cleanItemId) {
      throw new BadRequestException('Item ID is required.');
    }
    if (!cleanSourceOutletId) {
      throw new BadRequestException('Choose a source outlet.');
    }
    if (!dto.confirmed) {
      throw new BadRequestException(
        'Confirm that you want to use this Menu item in the current outlet.',
      );
    }

    const sellingPrice = new Prisma.Decimal(dto.sellingPrice);
    if (sellingPrice.lte(0)) {
      throw new BadRequestException(
        'Current outlet selling price must be greater than 0.',
      );
    }

    return this.prisma.$transaction(async (tx) => {
      const currentOutlet = await this.requireActiveBusinessOutletTx(
        tx,
        businessId,
        currentOutletId,
      );
      const sourceOutlet = await this.requireActiveBusinessOutletTx(
        tx,
        businessId,
        cleanSourceOutletId,
      );

      if (sourceOutlet.id === currentOutlet.id) {
        throw new BadRequestException({
          code: 'MENU_ADOPTION_SOURCE_EQUALS_DESTINATION',
          message: 'Choose another outlet as the Menu source.',
        });
      }

      const item = await tx.menuItem.findFirst({
        where: {
          id: cleanItemId,
          businessId,
          isDeleted: false,
        },
        select: {
          id: true,
          name: true,
        },
      });

      if (!item) {
        throw new NotFoundException('Menu item not found.');
      }

      const sourceAssignment = await tx.menuItemOutletAssignment.findUnique({
        where: {
          businessId_menuItemId_outletId: {
            businessId,
            menuItemId: cleanItemId,
            outletId: sourceOutlet.id,
          },
        },
      });

      if (!sourceAssignment) {
        throw new NotFoundException({
          code: 'MENU_ADOPTION_SOURCE_ASSIGNMENT_MISSING',
          message: 'This Menu item is no longer assigned to the selected source outlet.',
        });
      }

      const existingDestination = await tx.menuItemOutletAssignment.findUnique({
        where: {
          businessId_menuItemId_outletId: {
            businessId,
            menuItemId: cleanItemId,
            outletId: currentOutlet.id,
          },
        },
      });

      if (existingDestination) {
        throw new ConflictException({
          code: 'MENU_ITEM_ALREADY_ASSIGNED_TO_CURRENT_OUTLET',
          message: 'This Menu item is already available in the current outlet.',
        });
      }

      const created = await tx.menuItemOutletAssignment.create({
        data: {
          businessId,
          menuItemId: cleanItemId,
          outletId: currentOutlet.id,
          isAvailable: dto.isAvailable === true,
          showInPOS: dto.showInPOS === true,
          priceOverride: sellingPrice,
        },
      });

      await this.writeCatalogAudit(
        tx,
        businessId,
        user,
        'MENU_OUTLET_ADOPTED',
        'MenuItem',
        cleanItemId,
        `Menu item adopted into ${currentOutlet.name} from ${sourceOutlet.name}.`,
        null,
        this.outletAssignmentAuditState(created),
        {
          initiatedFromOutletId: currentOutlet.id,
          sourceOutletId: sourceOutlet.id,
          targetOutletId: currentOutlet.id,
          reason: cleanReason || 'Use existing Menu item in current outlet.',
          authority: 'CURRENT_OUTLET_MENU_ADOPTION',
        },
      );

      return {
        itemId: item.id,
        itemName: item.name,
        sourceOutlet,
        currentOutlet,
        outletAssignment: this.outletAssignmentAuditState(created),
        message: `"${item.name}" is now available for ${currentOutlet.name}.`,
      };
    });
  }

  async getItemOutletDistribution(
    user: MenuTaxClassificationUser,
    sourceOutletId: string,
    itemId: string,
  ) {
    const businessId = this.requireTaxClassificationBusinessId(user);
    const sourceOutlet = await this.requireActiveBusinessOutlet(
      businessId,
      sourceOutletId,
    );
    const cleanItemId = this.cleanText(itemId);
    if (!cleanItemId) {
      throw new BadRequestException('Item ID is required.');
    }

    const [item, outlets] = await Promise.all([
      this.prisma.menuItem.findFirst({
        where: {
          id: cleanItemId,
          businessId,
          isDeleted: false,
        },
        include: {
          outletAssignments: true,
        },
      }),
      this.prisma.outlet.findMany({
        where: {
          businessId,
          status: 'ACTIVE',
        },
        select: {
          id: true,
          name: true,
          code: true,
          isDefault: true,
          sortOrder: true,
        },
        orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }],
      }),
    ]);

    if (!item) {
      throw new NotFoundException('Menu item not found.');
    }

    const assignmentByOutlet = new Map(
      item.outletAssignments.map((assignment) => [
        assignment.outletId,
        assignment,
      ]),
    );

    return {
      item: {
        id: item.id,
        name: item.name,
        businessReferencePrice: Number(item.price),
      },
      sourceOutlet,
      outlets: outlets.map((outlet) => {
        const assignment = assignmentByOutlet.get(outlet.id);
        return {
          outletId: outlet.id,
          outletName: outlet.name,
          outletCode: outlet.code,
          isDefault: outlet.isDefault,
          assigned: Boolean(assignment),
          isAvailable: assignment?.isAvailable ?? true,
          showInPOS: assignment?.showInPOS ?? false,
          sellingPrice: assignment
            ? Number(assignment.priceOverride)
            : null,
          recordVersion: assignment?.recordVersion ?? 0,
        };
      }),
      authority: 'BUSINESS_WIDE_MENU_DISTRIBUTION',
    };
  }

  async updateItemOutletDistribution(
    user: MenuTaxClassificationUser,
    sourceOutletId: string,
    itemId: string,
    dto: UpdateMenuItemOutletDistributionDto,
  ) {
    const businessId = this.requireTaxClassificationBusinessId(user);
    const sourceOutlet = await this.requireActiveBusinessOutlet(
      businessId,
      sourceOutletId,
    );
    const cleanItemId = this.cleanText(itemId);
    const reason = this.cleanText(dto.reason);

    if (!cleanItemId) {
      throw new BadRequestException('Item ID is required.');
    }
    if (!dto.confirmed) {
      throw new BadRequestException(
        'Confirm the business-wide outlet distribution change before saving.',
      );
    }
    if (reason.length < 3) {
      throw new BadRequestException(
        'A reason of at least 3 characters is required for cross-outlet Menu administration.',
      );
    }

    const normalized = dto.outletAssignments.map((row) => {
      const outletId = this.cleanText(row.outletId);
      const sellingPrice =
        row.priceOverride === undefined || row.priceOverride === null
          ? null
          : new Prisma.Decimal(row.priceOverride);

      if (!outletId) {
        throw new BadRequestException(
          'Every outlet assignment requires an outlet.',
        );
      }
      if (!sellingPrice || sellingPrice.lte(0)) {
        throw new BadRequestException(
          'Every assigned outlet requires an explicit selling price greater than 0.',
        );
      }

      return {
        outletId,
        isAvailable: row.isAvailable === true,
        showInPOS: row.showInPOS === true,
        priceOverride: sellingPrice,
      };
    });

    const targetOutletIds = normalized.map((row) => row.outletId);
    if (new Set(targetOutletIds).size !== targetOutletIds.length) {
      throw new BadRequestException(
        'Each outlet can be assigned only once.',
      );
    }

    return this.prisma.$transaction(async (tx) => {
      const item = await tx.menuItem.findFirst({
        where: {
          id: cleanItemId,
          businessId,
          isDeleted: false,
        },
        select: {
          id: true,
          name: true,
        },
      });

      if (!item) {
        throw new NotFoundException('Menu item not found.');
      }

      if (targetOutletIds.length > 0) {
        const activeOutlets = await tx.outlet.findMany({
          where: {
            businessId,
            status: 'ACTIVE',
            id: { in: targetOutletIds },
          },
          select: { id: true },
        });

        if (activeOutlets.length !== targetOutletIds.length) {
          throw new BadRequestException(
            'One or more target outlets are unavailable for this business.',
          );
        }
      }

      const beforeRows = await tx.menuItemOutletAssignment.findMany({
        where: {
          businessId,
          menuItemId: cleanItemId,
        },
      });
      const beforeByOutlet = new Map(
        beforeRows.map((row) => [row.outletId, row]),
      );
      const desiredIds = new Set(targetOutletIds);

      for (const before of beforeRows) {
        if (!desiredIds.has(before.outletId)) {
          await this.assertMenuItemOutletRemovalSafeTx(
            tx,
            businessId,
            before.outletId,
            cleanItemId,
          );
          await tx.menuItemOutletAssignment.delete({
            where: { id: before.id },
          });
          await this.writeMenuOutletAssignmentAuditTx(
            tx,
            businessId,
            user,
            sourceOutlet.id,
            cleanItemId,
            before.outletId,
            before,
            null,
            reason,
          );
        }
      }

      for (const desired of normalized) {
        const before = beforeByOutlet.get(desired.outletId) ?? null;
        const unchanged =
          before !== null &&
          before.isAvailable === desired.isAvailable &&
          before.showInPOS === desired.showInPOS &&
          before.priceOverride.eq(desired.priceOverride);

        const after = unchanged
          ? before
          : before
            ? await tx.menuItemOutletAssignment.update({
                where: { id: before.id },
                data: {
                  isAvailable: desired.isAvailable,
                  showInPOS: desired.showInPOS,
                  priceOverride: desired.priceOverride,
                  recordVersion: { increment: 1 },
                },
              })
            : await tx.menuItemOutletAssignment.create({
                data: {
                  businessId,
                  menuItemId: cleanItemId,
                  outletId: desired.outletId,
                  isAvailable: desired.isAvailable,
                  showInPOS: desired.showInPOS,
                  priceOverride: desired.priceOverride,
                },
              });

        if (
          JSON.stringify(this.outletAssignmentAuditState(before)) !==
          JSON.stringify(this.outletAssignmentAuditState(after))
        ) {
          await this.writeMenuOutletAssignmentAuditTx(
            tx,
            businessId,
            user,
            sourceOutlet.id,
            cleanItemId,
            desired.outletId,
            before,
            after,
            reason,
          );
        }
      }

      const saved = await tx.menuItemOutletAssignment.findMany({
        where: {
          businessId,
          menuItemId: cleanItemId,
        },
        include: {
          outlet: {
            select: {
              id: true,
              name: true,
              code: true,
              status: true,
            },
          },
        },
        orderBy: [
          { outlet: { sortOrder: 'asc' } },
          { outlet: { name: 'asc' } },
        ],
      });

      return {
        itemId: cleanItemId,
        itemName: item.name,
        sourceOutlet,
        outletAssignments: saved,
        message: `Outlet distribution for "${item.name}" was updated.`,
      };
    });
  }

  async searchHsClassifications(
    user: MenuTaxClassificationUser,
    search?: string,
    takeInput?: string,
    catalogueScopeInput?: string,
  ) {
    const businessId = this.requireTaxClassificationBusinessId(user);
    const query = this.cleanText(search).slice(0, 100);
    const parsedTake = Number.parseInt(this.cleanText(takeInput), 10);
    const take = Number.isFinite(parsedTake)
      ? Math.min(Math.max(parsedTake, 1), 20)
      : 10;
    const catalogueScope =
      this.cleanText(catalogueScopeInput).toUpperCase() === "ALL"
        ? "ALL_OFFICIAL"
        : "HOSPITALITY";

    const queryFilter = query
      ? {
          OR: [
            { code: { contains: query, mode: 'insensitive' as const } },
            {
              description: {
                contains: query,
                mode: 'insensitive' as const,
              },
            },
            {
              searchText: {
                contains: query,
                mode: 'insensitive' as const,
              },
            },
          ],
        }
      : undefined;

    const [platformRows, businessRows] = await Promise.all([
      this.prisma.hsClassification.findMany({
        where: {
          scope: HsClassificationScope.PLATFORM,
          isActive: true,
          ...(catalogueScope === "HOSPITALITY"
            ? { relevanceTags: { has: "HOSPITALITY" } }
            : {}),
          ...(queryFilter || {}),
        },
        orderBy: [{ code: 'asc' }],
        take,
      }),
      this.prisma.hsClassification.findMany({
        where: {
          scope: HsClassificationScope.BUSINESS,
          businessId,
          isActive: true,
          ...(queryFilter || {}),
        },
        orderBy: [{ updatedAt: 'desc' }, { code: 'asc' }],
        take,
      }),
    ]);

    const sorted = [...platformRows, ...businessRows].slice(0, take);

    return {
      items: sorted.map((row) => ({
        id: row.id,
        code: row.code,
        description: row.description,
        aliases: row.aliases,
        relevanceTags: row.relevanceTags,
        scope: row.scope,
        sourceType: row.sourceType,
        sourceReference: row.sourceReference,
        tariffVersion: row.tariffVersion,
        confirmedAt: row.confirmedAt?.toISOString() ?? null,
        authority:
          row.scope === HsClassificationScope.PLATFORM
            ? 'SOFTZENO_PLATFORM_CATALOG'
            : 'BUSINESS_VERIFIED_CATALOG',
      })),
      query,
      catalogueScope,
      authority: 'SOFTZENO_HS_CLASSIFICATION_CATALOG',
      autoClassification: false,
    };
  }

  async createCustomHsClassification(
    user: MenuTaxClassificationUser,
    dto: CreateCustomHsClassificationDto,
  ) {
    const businessId = this.requireTaxClassificationBusinessId(user);
    if (!dto.confirmed) {
      throw new BadRequestException(
        'Confirm that the HS classification was checked against a verified source.',
      );
    }

    const code = this.normalizeHsCode(dto.code);
    const description = this.cleanText(dto.description);
    const sourceReference = this.cleanText(dto.sourceReference);
    const tariffVersion = this.cleanText(dto.tariffVersion) || null;
    const aliases = Array.from(
      new Set(
        (dto.aliases || [])
          .map((value) => this.cleanText(value))
          .filter(Boolean),
      ),
    ).slice(0, 20);

    if (!code) {
      throw new BadRequestException('HS Code is required.');
    }
    if (description.length < 3) {
      throw new BadRequestException(
        'Enter the official or supplier classification description.',
      );
    }
    if (sourceReference.length < 3) {
      throw new BadRequestException(
        'Record the supplier, customs, import, or tariff reference used to verify this code.',
      );
    }
    if (
      dto.sourceType === HsClassificationSourceType.NEPAL_CUSTOMS_TARIFF &&
      !tariffVersion
    ) {
      throw new BadRequestException(
        'Tariff version / fiscal year is required when Nepal Customs Tariff is the source.',
      );
    }

    return this.prisma.$transaction(async (tx) => {
      const existing = await tx.hsClassification.findFirst({
        where: {
          businessId,
          scope: HsClassificationScope.BUSINESS,
          code,
          isActive: true,
        },
      });

      if (existing) {
        throw new ConflictException({
          code: 'HS_CLASSIFICATION_ALREADY_EXISTS',
          classificationId: existing.id,
          message:
            'This business already has that HS Code saved. Search the catalogue and select the existing classification.',
        });
      }

      const actorUserId = this.catalogActorUserId(user);
      const row = await tx.hsClassification.create({
        data: {
          businessId,
          scope: HsClassificationScope.BUSINESS,
          code,
          description,
          aliases,
          searchText: [code, description, ...aliases]
            .join(' ')
            .toLocaleLowerCase(),
          tariffVersion,
          sourceType: dto.sourceType,
          sourceReference,
          confirmedByUserId: actorUserId,
          confirmedAt: new Date(),
          isActive: true,
        },
      });

      await this.writeCatalogAudit(
        tx,
        businessId,
        user,
        'HS_CLASSIFICATION_CUSTOM_CREATED',
        'HsClassification',
        row.id,
        `Business HS classification ${row.code} was saved.`,
        null,
        {
          code: row.code,
          description: row.description,
          sourceType: row.sourceType,
          sourceReference: row.sourceReference,
          tariffVersion: row.tariffVersion,
          scope: row.scope,
        },
        {
          platformCatalogPromoted: false,
          clientEntryAffectsOtherBusinesses: false,
        },
      );

      return {
        item: {
          id: row.id,
          code: row.code,
          description: row.description,
          aliases: row.aliases,
          scope: row.scope,
          sourceType: row.sourceType,
          sourceReference: row.sourceReference,
          tariffVersion: row.tariffVersion,
          confirmedAt: row.confirmedAt?.toISOString() ?? null,
          authority: 'BUSINESS_VERIFIED_CATALOG',
        },
        message:
          'Verified custom HS classification saved to this business catalogue.',
      };
    });
  }

  async createItemFromEditor(
    user: MenuTaxClassificationUser,
    outletId: string,
    dto: CreateMenuItemEditorDto,
  ) {
    const businessId = this.requireTaxClassificationBusinessId(user);
    const selectedOutlet = await this.requireActiveBusinessOutlet(
      businessId,
      outletId,
    );
    if (dto.outletAssignments !== undefined) {
      throw new BadRequestException({
        code: 'CROSS_OUTLET_MENU_EDITOR_FORBIDDEN',
        message:
          'The normal Menu editor can manage only the current outlet. Use Manage Outlet Distribution for cross-outlet changes.',
      });
    }
    const name = this.cleanText(dto.name);
    if (!name) {
      throw new BadRequestException('Item name is required.');
    }

    const category = await this.prisma.menuCategory.findFirst({
      where: {
        id: dto.categoryId,
        businessId,
        isActive: true,
      },
    });
    if (!category) {
      throw new NotFoundException('The selected category is not available.');
    }

    const department = await this.prisma.productionDepartment.findFirst({
      where: {
        id: dto.departmentId,
        businessId,
        isActive: true,
      },
    });
    if (!department) {
      throw new NotFoundException('The selected department is not available.');
    }

    if (dto.typeId) {
      const type = await this.prisma.menuType.findFirst({
        where: {
          id: dto.typeId,
          businessId,
          categoryId: dto.categoryId,
          isActive: true,
        },
      });
      if (!type) {
        throw new NotFoundException(
          'The selected type is not available for this category.',
        );
      }
    }

    await this.ensureUniqueItemName(businessId, name);

    const taxSetup = await this.prepareEditorTaxSetup(
      user,
      businessId,
      dto.taxSetup,
    );
    if (dto.showInPOS === true && !taxSetup) {
      throw this.taxSetupRequiredForPosError(name);
    }
    if (taxSetup && taxSetup.expectedVersion !== 0) {
      throw new ConflictException({
        code: 'TAX_SETUP_VERSION_CONFLICT',
        message: 'A new item must start with tax setup version 0.',
      });
    }

    const effectiveFrom = new Date();

    return this.prisma.$transaction(async (tx: Prisma.TransactionClient) => {
      await this.acquireMenuItemNameLock(tx, businessId, name);

      await this.ensureUniqueItemNameInTransaction(
        tx,
        businessId,
        name,
      );

      await this.ensureMenuItemParentsAreActiveInTransaction(
        tx,
        businessId,
        dto.departmentId,
        dto.categoryId,
        dto.typeId,
      );

      const taxRate = taxSetup
        ? await this.resolveTaxClassificationRate(
            tx,
            businessId,
            taxSetup.treatment,
            taxSetup.suppliedTaxRate,
            taxSetup.expectedVatProfileUpdatedAt,
          )
        : null;
      const taxReason = taxSetup
        ? this.resolveEditorVatHistoryReason(taxSetup, null)
        : null;
      const hsSelection = await this.resolveEditorHsSelection(
        tx,
        businessId,
        dto,
        null,
      );

      const item = await tx.menuItem.create({
        data: {
          businessId,
          categoryId: dto.categoryId,
          departmentId: dto.departmentId,
          typeId: dto.typeId ?? null,
          name,
          description: dto.description
            ? this.cleanText(dto.description)
            : null,
          fiscalOrigin: hsSelection.fiscalOrigin,
          hsClassificationId: hsSelection.hsClassificationId,
          hsCode: hsSelection.hsCode,
          price: new Prisma.Decimal(dto.price),
          costPrice:
            dto.costPrice === undefined || dto.costPrice === null
              ? null
              : new Prisma.Decimal(dto.costPrice),
          vatIncluded: dto.vatIncluded ?? true,
          showInPOS: dto.showInPOS ?? false,
          isAvailable: dto.isAvailable ?? true,
          stock: dto.stock ?? null,
          lowStockLimit: dto.lowStockLimit ?? null,
          imageUrl: dto.imageUrl ? this.cleanText(dto.imageUrl) : null,
          sortOrder: dto.sortOrder ?? 0,
          ...(taxSetup
            ? {
                taxTreatment: taxSetup.treatment,
                taxRate: taxRate,
                taxClassificationCode: taxSetup.classificationCode,
                taxClassificationReason: taxReason,
                taxClassificationSource: TaxClassificationSource.MANUAL,
                taxClassificationVersion: 1,
                taxClassificationEffectiveFrom: effectiveFrom,
                taxClassificationUpdatedAt: effectiveFrom,
                taxClassificationUpdatedByUserId: taxSetup.userId,
              }
            : {}),
        },
        include: {
          category: true,
          department: true,
          type: true,
        },
      });

      await this.setCurrentOutletAssignmentTx(
        tx,
        businessId,
        selectedOutlet.id,
        item.id,
        user,
        {
          assigned: true,
          isAvailable: dto.isAvailable ?? true,
          showInPOS: dto.showInPOS ?? false,
          sellingPrice: dto.price,
          reason: 'Created from current-outlet Menu editor.',
        },
      );

      const savedItem = await tx.menuItem.findFirstOrThrow({
        where: {
          id: item.id,
          businessId,
          isDeleted: false,
        },
        include: {
          category: true,
          department: true,
          type: true,
          outletAssignments: {
            where: { outletId: selectedOutlet.id },
            include: {
              outlet: {
                select: {
                  id: true,
                  name: true,
                  code: true,
                  status: true,
                },
              },
            },
            orderBy: [
              { outlet: { sortOrder: 'asc' } },
              { outlet: { name: 'asc' } },
            ],
          },
        },
      });

      const history = taxSetup
        ? await tx.menuItemTaxClassificationHistory.create({
            data: {
              businessId,
              menuItemId: item.id,
              version: 1,
              treatment: taxSetup.treatment,
              taxRate: taxRate,
              classificationCode: taxSetup.classificationCode,
              reason: taxReason!,
              source: TaxClassificationSource.MANUAL,
              effectiveFrom,
              createdByUserId: taxSetup.userId,
              createdByEmail: taxSetup.userEmail,
              createdByName: taxSetup.userName,
            },
          })
        : null;

      await this.writeCatalogAudit(
        tx,
        businessId,
        user,
        'MENU_ITEM_CREATED',
        'MenuItem',
        savedItem.id,
        `Menu item "${savedItem.name}" created from Menu editor.`,
        null,
        this.itemAuditState(savedItem),
        {
          source: 'MENU_EDITOR',
          sourceOutletId: selectedOutlet.id,
          targetOutletId: selectedOutlet.id,
          taxSetupRecorded: Boolean(history),
        },
      );

      return {
        item: savedItem,
        taxHistory: history
          ? this.serializeTaxClassificationHistory(history)
          : null,
        message: taxSetup
          ? `"${savedItem.name}" was added with tax setup.`
          : `"${savedItem.name}" was added. Tax setup can be completed from Edit item.`,
      };
    });
  }

  async updateItemFromEditor(
    user: MenuTaxClassificationUser,
    outletId: string,
    itemId: string,
    dto: UpdateMenuItemEditorDto,
  ) {
    const businessId = this.requireTaxClassificationBusinessId(user);
    const selectedOutlet = await this.requireActiveBusinessOutlet(
      businessId,
      outletId,
    );
    if (dto.outletAssignments !== undefined) {
      throw new BadRequestException({
        code: 'CROSS_OUTLET_MENU_EDITOR_FORBIDDEN',
        message:
          'The normal Menu editor can manage only the current outlet. Use Manage Outlet Distribution for cross-outlet changes.',
      });
    }
    const cleanItemId = this.cleanText(itemId);
    if (!cleanItemId) {
      throw new BadRequestException('Item ID is required.');
    }

    const currentItem = await this.prisma.menuItem.findFirst({
      where: {
        id: cleanItemId,
        businessId,
        isDeleted: false,
      },
      include: {
        outletAssignments: {
          where: { outletId: selectedOutlet.id },
          take: 1,
        },
      },
    });
    if (!currentItem) {
      throw new NotFoundException('Menu item not found.');
    }

    if (dto.categoryId) {
      const category = await this.prisma.menuCategory.findFirst({
        where: {
          id: dto.categoryId,
          businessId,
          isActive: true,
        },
      });
      if (!category) {
        throw new NotFoundException('The selected category is not available.');
      }
    }

    if (dto.departmentId) {
      const department = await this.prisma.productionDepartment.findFirst({
        where: {
          id: dto.departmentId,
          businessId,
          isActive: true,
        },
      });
      if (!department) {
        throw new NotFoundException('The selected department is not available.');
      }
    }

    if (dto.typeId !== undefined && dto.typeId) {
      const categoryId = dto.categoryId ?? currentItem.categoryId;
      const type = await this.prisma.menuType.findFirst({
        where: {
          id: dto.typeId,
          businessId,
          categoryId,
          isActive: true,
        },
      });
      if (!type) {
        throw new NotFoundException(
          'The selected type is not available for this category.',
        );
      }
    }

    if (
      dto.departmentId !== undefined ||
      dto.categoryId !== undefined ||
      dto.typeId !== undefined
    ) {
    }

    const nextName =
      dto.name !== undefined ? this.cleanText(dto.name) : undefined;
    if (nextName !== undefined && !nextName) {
      throw new BadRequestException('Item name is required.');
    }
    if (nextName && nextName !== currentItem.name) {
      await this.ensureUniqueItemName(businessId, nextName, cleanItemId);
    }

    const taxSetup = await this.prepareEditorTaxSetup(
      user,
      businessId,
      dto.taxSetup,
    );
    const effectiveFrom = new Date();

    return this.prisma.$transaction(async (tx) => {
      const item = await tx.menuItem.findFirst({
        where: {
          id: cleanItemId,
          businessId,
          isDeleted: false,
        },
      });
      if (!item) {
        throw new NotFoundException('Menu item not found.');
      }

      const nextDepartmentId = dto.departmentId ?? item.departmentId;
      const nextCategoryId = dto.categoryId ?? item.categoryId;
      const nextTypeId =
        dto.typeId !== undefined ? dto.typeId || null : item.typeId;

      if (
        dto.departmentId !== undefined ||
        dto.categoryId !== undefined ||
        dto.typeId !== undefined
      ) {
        await this.ensureMenuItemParentsAreActiveInTransaction(
          tx,
          businessId,
          nextDepartmentId,
          nextCategoryId,
          nextTypeId,
        );
      }

      const nameChanged =
        nextName !== undefined && nextName !== item.name;
      const departmentChanged =
        dto.departmentId !== undefined &&
        dto.departmentId !== item.departmentId;

      if (nameChanged || departmentChanged) {
        await this.assertMenuItemOperationalIdentityMutable(
          tx,
          businessId,
          cleanItemId,
        );
      }

      if (nameChanged && nextName) {
        await this.acquireMenuItemNameLock(
          tx,
          businessId,
          nextName,
        );
        await this.ensureUniqueItemNameInTransaction(
          tx,
          businessId,
          nextName,
          cleanItemId,
        );
      }

      const taxRate = taxSetup
        ? await this.resolveTaxClassificationRate(
            tx,
            businessId,
            taxSetup.treatment,
            taxSetup.suppliedTaxRate,
            taxSetup.expectedVatProfileUpdatedAt,
          )
        : null;

      let nextVersion: number | null = null;
      let taxReason: string | null = null;
      if (taxSetup) {
        const currentVersion = item.taxClassificationVersion ?? 0;
        if (taxSetup.expectedVersion !== currentVersion) {
          throw new ConflictException({
            code: 'TAX_SETUP_VERSION_CONFLICT',
            message:
              'The tax setup changed after you opened this item. Refresh and review the latest version before saving.',
            expectedVersion: taxSetup.expectedVersion,
            currentVersion,
          });
        }

        const sameTreatment = item.taxTreatment === taxSetup.treatment;
        const sameRate =
          this.decimalClassificationRate(item.taxRate) ===
          this.decimalClassificationRate(taxRate);
        const sameCode =
          (item.taxClassificationCode || null) ===
          taxSetup.classificationCode;

        if (sameTreatment && sameRate && sameCode) {
          throw new BadRequestException('No VAT setup change was found.');
        }
        taxReason = this.resolveEditorVatHistoryReason(taxSetup, item);
        nextVersion = currentVersion + 1;
      }

      const nextTaxReadyForPOS =
        taxSetup && nextVersion !== null
          ? isMenuItemTaxReadyForPOS({
              taxTreatment: taxSetup.treatment,
              taxRate,
              taxClassificationSource: TaxClassificationSource.MANUAL,
              taxClassificationVersion: nextVersion,
              taxClassificationEffectiveFrom: effectiveFrom,
            })
          : isMenuItemTaxReadyForPOS(item);
      const currentOutletAssignment =
        currentItem.outletAssignments[0] ?? null;
      const nextShowInPOS =
        dto.showInPOS !== undefined
          ? dto.showInPOS
          : currentOutletAssignment?.showInPOS ?? false;
      if (nextShowInPOS && !nextTaxReadyForPOS) {
        throw this.taxSetupRequiredForPosError(item.name);
      }
      const nextIsAvailable =
        dto.isAvailable !== undefined
          ? dto.isAvailable
          : currentOutletAssignment?.isAvailable ?? true;
      const nextSellingPrice =
        dto.price !== undefined
          ? dto.price
          : Number(currentOutletAssignment?.priceOverride ?? item.price);
      const hsSelection = await this.resolveEditorHsSelection(
        tx,
        businessId,
        dto,
        {
          fiscalOrigin: item.fiscalOrigin,
          hsClassificationId: item.hsClassificationId,
          hsCode: item.hsCode,
        },
      );
      const hsSelectionSpecified =
        dto.fiscalOrigin !== undefined ||
        dto.hsClassificationId !== undefined ||
        dto.hsCode !== undefined;

      const updateData = {
        ...(dto.categoryId !== undefined
          ? { categoryId: dto.categoryId }
          : {}),
        ...(dto.departmentId !== undefined
          ? { departmentId: dto.departmentId }
          : {}),
        ...(dto.typeId !== undefined ? { typeId: dto.typeId || null } : {}),
        ...(nextName !== undefined ? { name: nextName } : {}),
        ...(dto.description !== undefined
          ? {
              description: dto.description
                ? this.cleanText(dto.description)
                : null,
            }
          : {}),
        ...(hsSelectionSpecified
          ? {
              fiscalOrigin: hsSelection.fiscalOrigin,
              hsClassificationId: hsSelection.hsClassificationId,
              hsCode: hsSelection.hsCode,
            }
          : {}),
        ...(dto.costPrice !== undefined
          ? {
              costPrice:
                dto.costPrice === null
                  ? null
                  : new Prisma.Decimal(dto.costPrice),
            }
          : {}),
        ...(dto.vatIncluded !== undefined
          ? { vatIncluded: dto.vatIncluded }
          : {}),
        ...(dto.stock !== undefined ? { stock: dto.stock } : {}),
        ...(dto.lowStockLimit !== undefined
          ? { lowStockLimit: dto.lowStockLimit }
          : {}),
        ...(dto.imageUrl !== undefined
          ? {
              imageUrl: dto.imageUrl
                ? this.cleanText(dto.imageUrl)
                : null,
            }
          : {}),
        ...(dto.sortOrder !== undefined ? { sortOrder: dto.sortOrder } : {}),
        ...(taxSetup && nextVersion !== null
          ? {
              taxTreatment: taxSetup.treatment,
              taxRate: taxRate,
              taxClassificationCode: taxSetup.classificationCode,
              taxClassificationReason: taxReason,
              taxClassificationSource: TaxClassificationSource.MANUAL,
              taxClassificationVersion: nextVersion,
              taxClassificationEffectiveFrom: effectiveFrom,
              taxClassificationUpdatedAt: effectiveFrom,
              taxClassificationUpdatedByUserId: taxSetup.userId,
            }
          : {}),
      };

      if (taxSetup) {
        const currentVersion = item.taxClassificationVersion ?? 0;
        const guardedUpdate = await tx.menuItem.updateMany({
          where: {
            id: cleanItemId,
            businessId,
            isDeleted: false,
            taxClassificationVersion:
              currentVersion === 0 ? null : currentVersion,
          },
          data: updateData,
        });

        if (guardedUpdate.count !== 1) {
          throw new ConflictException({
            code: 'TAX_SETUP_VERSION_CONFLICT',
            message:
              'The tax setup changed while you were saving. Refresh and review the latest setup before trying again.',
          });
        }
      } else {
        await tx.menuItem.update({
          where: { id: cleanItemId },
          data: updateData,
        });
      }

      await this.setCurrentOutletAssignmentTx(
        tx,
        businessId,
        selectedOutlet.id,
        cleanItemId,
        user,
        {
          assigned: dto.currentOutletAssigned !== false,
          isAvailable: nextIsAvailable,
          showInPOS: nextShowInPOS,
          sellingPrice: nextSellingPrice,
          reason: 'Updated from current-outlet Menu editor.',
        },
      );

      const updatedItem = await tx.menuItem.findFirstOrThrow({
        where: {
          id: cleanItemId,
          businessId,
          isDeleted: false,
        },
        include: {
          category: true,
          department: true,
          type: true,
          outletAssignments: {
            where: { outletId: selectedOutlet.id },
            include: {
              outlet: {
                select: {
                  id: true,
                  name: true,
                  code: true,
                  status: true,
                },
              },
            },
            orderBy: [
              { outlet: { sortOrder: 'asc' } },
              { outlet: { name: 'asc' } },
            ],
          },
        },
      });

      const history =
        taxSetup && nextVersion !== null
          ? await tx.menuItemTaxClassificationHistory.create({
              data: {
                businessId,
                menuItemId: cleanItemId,
                version: nextVersion,
                treatment: taxSetup.treatment,
                taxRate: taxRate,
                classificationCode: taxSetup.classificationCode,
                reason: taxReason!,
                source: TaxClassificationSource.MANUAL,
                effectiveFrom,
                createdByUserId: taxSetup.userId,
                createdByEmail: taxSetup.userEmail,
                createdByName: taxSetup.userName,
              },
            })
          : null;

      await this.writeCatalogAudit(
        tx,
        businessId,
        user,
        'MENU_ITEM_UPDATED',
        'MenuItem',
        updatedItem.id,
        `Menu item "${updatedItem.name}" changed from Menu editor.`,
        this.itemAuditState(item),
        this.itemAuditState(updatedItem),
        {
          source: 'MENU_EDITOR',
          sourceOutletId: selectedOutlet.id,
          targetOutletId: selectedOutlet.id,
          taxSetupRecorded: Boolean(history),
        },
      );

      return {
        item: updatedItem,
        taxHistory: history
          ? this.serializeTaxClassificationHistory(history)
          : null,
        message: taxSetup
          ? `"${updatedItem.name}" and its tax setup were saved.`
          : `"${updatedItem.name}" was saved.`,
      };
    });
  }

  async softDeleteItem(
    businessId: string,
    itemId: string,
    actor?: DepartmentActor,
  ) {
    return this.prisma.$transaction(async (tx: Prisma.TransactionClient) => {
      await this.acquireMenuItemLifecycleLock(
        tx,
        businessId,
        itemId,
      );

      const item = await tx.menuItem.findFirst({
        where: {
          id: itemId,
          businessId,
          isDeleted: false,
        },
      });

      if (!item) {
        throw new NotFoundException('Menu item not found');
      }

      await this.assertMenuItemTrashAllowedInTransaction(
        tx,
        businessId,
        item.id,
        item.name,
      );

      await this.assertRecipeWorkflowAllowsMenuTrash(
        tx,
        businessId,
        item.id,
        item.name,
      );

      const trashed = await tx.menuItem.update({
        where: {
          id: itemId,
        },
        data: {
          isDeleted: true,
          isAvailable: false,
          showInPOS: false,
          deletedAt: new Date(),
          deletedByUserId: this.catalogActorUserId(actor),
          deletedByEmail: this.cleanText(actor?.email) || null,
          deleteReason: 'Moved to Menu Trash',
        },
        include: {
          category: true,
          department: true,
          type: true,
        },
      });

      await tx.menuItemOutletAssignment.updateMany({
        where: {
          businessId,
          menuItemId: itemId,
        },
        data: {
          isAvailable: false,
          showInPOS: false,
          recordVersion: { increment: 1 },
        },
      });

      await this.writeCatalogAudit(
        tx,
        businessId,
        actor,
        'MENU_ITEM_TRASHED',
        'MenuItem',
        trashed.id,
        `Menu item "${trashed.name}" moved to trash.`,
        this.itemAuditState(item),
        this.itemAuditState(trashed),
      );

      return trashed;
    });
  }

  async restoreItem(
    businessId: string,
    itemId: string,
    actor?: DepartmentActor,
  ) {
    return this.prisma.$transaction(async (tx: Prisma.TransactionClient) => {
      await this.acquireMenuItemLifecycleLock(
        tx,
        businessId,
        itemId,
      );

      const item = await tx.menuItem.findFirst({
        where: {
          id: itemId,
          businessId,
          isDeleted: true,
        },
      });

      if (!item) {
        throw new NotFoundException('Trashed menu item not found');
      }

      await this.ensureMenuItemParentsAreActiveInTransaction(
        tx,
        businessId,
        item.departmentId,
        item.categoryId,
        item.typeId,
      );

      const restored = await tx.menuItem.update({
        where: {
          id: itemId,
        },
        data: {
          isDeleted: false,
          isAvailable: false,
          showInPOS: false,
          deletedAt: null,
          deletedByUserId: null,
          deletedByEmail: null,
          deleteReason: null,
        },
        include: {
          category: true,
          department: true,
          type: true,
        },
      });

      await tx.menuItemOutletAssignment.updateMany({
        where: {
          businessId,
          menuItemId: itemId,
        },
        data: {
          isAvailable: false,
          showInPOS: false,
          recordVersion: { increment: 1 },
        },
      });

      await this.writeCatalogAudit(
        tx,
        businessId,
        actor,
        'MENU_ITEM_RESTORED',
        'MenuItem',
        restored.id,
        `Menu item "${restored.name}" restored from trash with outlet visibility disabled.`,
        this.itemAuditState(item),
        this.itemAuditState(restored),
      );

      return restored;
    });
  }

}
