import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { PlatformModuleKey, Prisma } from '@prisma/client';
import { randomUUID } from 'crypto';
import { readProcurementRegister, registerPeriod } from './procurement-register-review';
import { capturePurchaseStatutorySnapshot } from './purchase-statutory-evidence';
import { PrismaService } from '../../../database/prisma/prisma.service';
import { StaffPermissionService } from '../../staff/services/staff-permission.service';
import { InventoryAuthorityService } from '../../inventory/services/inventory-authority.service';
import { SupplierPayableBridgeService } from '../../ledger/services/supplier-payable-bridge.service';
import { AccountingEventIdentityService } from '../../finance/services/accounting-event-identity.service';
import { FinanceOperationalBridgeService } from '../../finance/services/finance-operational-bridge.service';
import { AssetAcquisitionIntegrationService } from '../../assets/services/asset-acquisition-integration.service';
import {
  CreateProcurementCapitalAssetAcceptanceDto,
  CreateProcurementGoodsReceiptDto,
  CreateProcurementEvidenceDto,
  CreateProcurementPurchaseOrderDto,
  CreateQuickProcurementPurchaseOrderDto,
  CreateQuickProcurementPurchaseAndReceiveDto,
  CreateProcurementPurchaseRequestDto,
  CreateProcurementRfqDto,
  CreateProcurementSupplierBillDto,
  CreateProcurementSupplierReturnDto,
  CreateProcurementVendorDto,
  ProcurementPurchaseRequestLineDto,
  ProcurementRequestActionDto,
  ProcurementSupplierBillActionDto,
  ReceiveProcurementSupplierReplacementDto,
  RecordProcurementSupplierCreditDto,
  RecordProcurementQuotationDto,
  RemoveProcurementEvidenceDto,
  SubstituteProcurementPurchaseOrderSupplierDto,
  UpdateProcurementPurchaseOrderDto,
  UpdateProcurementPurchaseRequestDto,
  UpdateProcurementRfqDto,
  UpdateProcurementSupplierBillDto,
  UpdateProcurementVendorDto,
  UpdateProcurementReceivingPolicyDto,
} from '../dto/procurement.dto';

export type ProcurementActor = {
  userId: string;
  role: string;
  businessId: string;
  selectedOutletId?: string | null;
};


type ProcurementEvidenceEntityType =
  | 'VENDOR'
  | 'PURCHASE_REQUEST'
  | 'RFQ'
  | 'QUOTATION'
  | 'PURCHASE_ORDER'
  | 'GOODS_RECEIPT'
  | 'SUPPLIER_RETURN'
  | 'SUPPLIER_BILL';

type ProcurementEvidenceContext = {
  entityType: ProcurementEvidenceEntityType;
  entityId: string;
  reference: string;
  outletId: string | null;
};

type ProcurementWorkflowPolicy = {
  mode: 'SIMPLE' | 'CONDITIONAL' | 'CONTROLLED';
  directPurchaseLimit: number;
  directReceiptLimit: number;
  independentPurchaseApproval: boolean;
  independentReceivingApproval: boolean;
  independentSupplierBillApproval: boolean;
  independentApprovalForRejectedGoods: boolean;
  overReceiptTolerancePercent: number;
  independentApprovalForOverReceipt: boolean;
};

type VendorRow = {
  id: string;
  businessId: string;
  supplierId: string;
  vendorCode: string;
  category: string | null;
  legalName: string | null;
  panNumber: string | null;
  vatNumber: string | null;
  taxRegistrationNumber: string | null;
  contactPerson: string | null;
  website: string | null;
  preferredPaymentMethod: string | null;
  tdsConfiguration: Prisma.JsonValue | null;
  contacts: Prisma.JsonValue | null;
  bankAccounts: Prisma.JsonValue | null;
  documents: Prisma.JsonValue | null;
  suppliedCategories: Prisma.JsonValue | null;
  paymentTermDays: number;
  creditLimit: Prisma.Decimal;
  leadTimeDays: number;
  status: string;
  approvedAt: Date | null;
  approvedByUserId: string | null;
  version: number;
  createdAt: Date;
  updatedAt: Date;
  name: string;
  phone: string | null;
  email: string | null;
  address: string | null;
  note: string | null;
  isActive: boolean;
};

type RequestRow = {
  id: string;
  businessId: string;
  requestNumber: string;
  outletId: string | null;
  destinationLocationId: string | null;
  requestingDepartment: string | null;
  requestedByUserId: string;
  requestedAt: Date;
  requiredByDate: Date | null;
  priority: string;
  status: string;
  purpose: string;
  notes: string | null;
  currency: string;
  estimatedTotal: Prisma.Decimal;
  submittedAt: Date | null;
  approvedAt: Date | null;
  approvedByUserId: string | null;
  rejectedAt: Date | null;
  rejectedByUserId: string | null;
  decisionReason: string | null;
  cancelledAt: Date | null;
  cancelledByUserId: string | null;
  version: number;
  createdAt: Date;
  updatedAt: Date;
};


type NormalizedRequestLine = {
  id: string;
  lineType: string;
  purchaseClass: string;
  inventoryItemId: string | null;
  preferredSupplierId: string | null;
  description: string;
  requestedQuantity: Prisma.Decimal;
  unitLabel: string | null;
  estimatedUnitCost: Prisma.Decimal | null;
  estimatedLineTotal: Prisma.Decimal;
  note: string | null;
  sortOrder: number;
};

@Injectable()
export class ProcurementService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly staffPermission: StaffPermissionService,
    private readonly inventoryAuthority: InventoryAuthorityService,
    private readonly supplierPayableBridge: SupplierPayableBridgeService,
    private readonly financeEventIdentity: AccountingEventIdentityService,
    private readonly financeBridge: FinanceOperationalBridgeService,
    private readonly assetAcquisitionIntegration: AssetAcquisitionIntegrationService,
  ) {}

  private readonly supplierBillPriceTolerance = new Prisma.Decimal('0.01');
  private readonly supplierBillTaxRateTolerance = new Prisma.Decimal('0.01');

  private clean(value: unknown) {
    const normalized = String(value ?? '').trim();
    return normalized || null;
  }

  /** Optional bounded pagination; legacy list consumers continue receiving arrays. */
  private procurementListPage(page?: string, pageSize?: string, legacySize = 300) {
    if (page === undefined && pageSize === undefined) return null;
    const pageNumber = Number(page ?? '1');
    const size = Number(pageSize ?? String(legacySize));
    if (!Number.isSafeInteger(pageNumber) || pageNumber < 1 || pageNumber > 100000 ||
        !Number.isSafeInteger(size) || size < 1 || size > 500 ||
        !Number.isSafeInteger((pageNumber - 1) * size)) {
      throw new BadRequestException('Invalid Procurement pagination parameters');
    }
    return { page: pageNumber, pageSize: size, offset: (pageNumber - 1) * size };
  }

  private json(value: unknown) {
    return JSON.stringify(value, (_key, current) => {
      if (typeof current === 'bigint') return current.toString();
      if (current instanceof Prisma.Decimal) return current.toString();
      return current;
    });
  }

  private readonly defaultWorkflowPolicy: ProcurementWorkflowPolicy = {
    mode: 'CONDITIONAL',
    directPurchaseLimit: 20000,
    directReceiptLimit: 20000,
    independentPurchaseApproval: false,
    independentReceivingApproval: false,
    independentSupplierBillApproval: false,
    independentApprovalForRejectedGoods: false,
    overReceiptTolerancePercent: 0,
    independentApprovalForOverReceipt: true,
  };

  private numberPolicyValue(value: unknown, fallback: number) {
    const parsed = Number(value);
    return Number.isFinite(parsed) && parsed >= 0 ? parsed : fallback;
  }

  private async workflowPolicy(
    actor: ProcurementActor,
    outletId?: string | null,
  ): Promise<ProcurementWorkflowPolicy> {
    const cleanOutletId = this.clean(outletId);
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
    const mode: ProcurementWorkflowPolicy['mode'] =
      raw.procurementWorkflowMode === 'SIMPLE' ||
      raw.procurementWorkflowMode === 'CONTROLLED'
        ? raw.procurementWorkflowMode
        : 'CONDITIONAL';
    return {
      mode,
      directPurchaseLimit: this.numberPolicyValue(
        raw.procurementDirectPurchaseLimit,
        this.defaultWorkflowPolicy.directPurchaseLimit,
      ),
      directReceiptLimit: this.numberPolicyValue(
        raw.procurementDirectReceiptLimit,
        this.defaultWorkflowPolicy.directReceiptLimit,
      ),
      independentPurchaseApproval:
        typeof raw.procurementIndependentPurchaseApproval === 'boolean'
          ? raw.procurementIndependentPurchaseApproval
          : this.defaultWorkflowPolicy.independentPurchaseApproval,
      independentReceivingApproval:
        typeof raw.procurementIndependentReceivingApproval === 'boolean'
          ? raw.procurementIndependentReceivingApproval
          : this.defaultWorkflowPolicy.independentReceivingApproval,
      independentSupplierBillApproval:
        typeof raw.procurementIndependentSupplierBillApproval === 'boolean'
          ? raw.procurementIndependentSupplierBillApproval
          : this.defaultWorkflowPolicy.independentSupplierBillApproval,
      independentApprovalForRejectedGoods:
        typeof raw.procurementIndependentApprovalForRejectedGoods === 'boolean'
          ? raw.procurementIndependentApprovalForRejectedGoods
          : this.defaultWorkflowPolicy.independentApprovalForRejectedGoods,
      overReceiptTolerancePercent: Math.min(
        100,
        this.numberPolicyValue(
          raw.procurementOverReceiptTolerancePercent,
          this.defaultWorkflowPolicy.overReceiptTolerancePercent,
        ),
      ),
      independentApprovalForOverReceipt:
        typeof raw.procurementIndependentApprovalForOverReceipt === 'boolean'
          ? raw.procurementIndependentApprovalForOverReceipt
          : this.defaultWorkflowPolicy.independentApprovalForOverReceipt,
    };
  }

  private directPurchaseAllowed(
    policy: ProcurementWorkflowPolicy,
    total: Prisma.Decimal,
  ) {
    if (policy.independentPurchaseApproval) return false;
    if (policy.mode === 'SIMPLE') return true;
    if (policy.mode === 'CONTROLLED') return false;
    return total.lte(new Prisma.Decimal(policy.directPurchaseLimit));
  }

  private directReceiptAllowed(
    policy: ProcurementWorkflowPolicy,
    total: Prisma.Decimal,
    rejectedQuantity: Prisma.Decimal,
    overReceiptQuantity: Prisma.Decimal = new Prisma.Decimal(0),
  ) {
    if (policy.independentReceivingApproval) return false;
    if (
      policy.independentApprovalForRejectedGoods &&
      rejectedQuantity.gt(0)
    ) {
      return false;
    }
    if (
      policy.independentApprovalForOverReceipt &&
      overReceiptQuantity.gt(0)
    ) {
      return false;
    }
    if (policy.mode === 'SIMPLE') return true;
    if (policy.mode === 'CONTROLLED') return false;
    return total.lte(new Prisma.Decimal(policy.directReceiptLimit));
  }

  private async assertOutlet(
    businessId: string,
    outletId: string | null | undefined,
  ) {
    if (!outletId) return null;
    const outlet = await this.prisma.outlet.findFirst({
      where: { id: outletId, businessId },
      select: { id: true },
    });
    if (!outlet) throw new NotFoundException('Outlet not found');
    return outlet.id;
  }

  private currentOutletId(
    actor: ProcurementActor,
    selectedOutletId?: string | null,
  ) {
    const currentOutletId = this.clean(actor.selectedOutletId);
    const requestedOutletId = this.clean(selectedOutletId);

    if (!currentOutletId) {
      throw new BadRequestException({
        code: 'OUTLET_CONTEXT_REQUIRED',
        message:
          'Select an outlet in Work Context before using Procurement.',
      });
    }

    if (requestedOutletId && requestedOutletId !== currentOutletId) {
      throw new ForbiddenException({
        code: 'PROCUREMENT_OUTLET_CONTEXT_MISMATCH',
        message:
          'Procurement can only operate on the outlet selected in Work Context.',
      });
    }

    return currentOutletId;
  }

  private async requireOutletPermission(
    actor: ProcurementActor,
    outletId: string | null | undefined,
    permission: string,
  ) {
    if (!outletId) {
      await this.staffPermission.require(
        actor,
        permission,
        actor.businessId,
      );
      return;
    }

    const targetOutletId = this.clean(outletId);
    const currentOutletId = this.currentOutletId(
      actor,
      targetOutletId,
    );

    await this.assertOutlet(actor.businessId, currentOutletId);
    await this.staffPermission.require(
      actor,
      permission,
      actor.businessId,
      currentOutletId,
    );
  }

  private async nextSequence(
    tx: Prisma.TransactionClient,
    businessId: string,
    documentType:
      | 'VENDOR'
      | 'PURCHASE_REQUEST'
      | 'RFQ'
      | 'QUOTATION'
      | 'PURCHASE_ORDER'
      | 'GOODS_RECEIPT'
      | 'CAPITAL_ASSET_ACCEPTANCE'
      | 'SUPPLIER_RETURN'
      | 'SUPPLIER_BILL',
    scopeKey: string,
  ) {
    const rows = await tx.$queryRaw<Array<{ allocated: number }>>(Prisma.sql`
      INSERT INTO "ProcurementDocumentSequence"
        ("id", "businessId", "documentType", "scopeKey", "nextNumber", "createdAt", "updatedAt")
      VALUES
        (${randomUUID()}, ${businessId}, ${documentType}, ${scopeKey}, 2, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
      ON CONFLICT ("businessId", "documentType", "scopeKey")
      DO UPDATE SET
        "nextNumber" = "ProcurementDocumentSequence"."nextNumber" + 1,
        "updatedAt" = CURRENT_TIMESTAMP
      RETURNING "nextNumber" - 1 AS "allocated"
    `);
    const allocated = Number(rows[0]?.allocated ?? 0);
    if (!Number.isInteger(allocated) || allocated < 1) {
      throw new ConflictException('Unable to allocate procurement document number');
    }
    return allocated;
  }

  private async audit(
    tx: Prisma.TransactionClient,
    businessId: string,
    entityType:
      | 'VENDOR'
      | 'PURCHASE_REQUEST'
      | 'RFQ'
      | 'QUOTATION'
      | 'PURCHASE_ORDER'
      | 'GOODS_RECEIPT'
      | 'CAPITAL_ASSET_ACCEPTANCE'
      | 'SUPPLIER_RETURN'
      | 'SUPPLIER_BILL'
      | 'PROCUREMENT_RECEIVING_POLICY',
    entityId: string,
    action: string,
    actorUserId: string | null,
    previousState: unknown,
    nextState: unknown,
    reason?: string | null,
    metadata?: unknown,
  ) {
    await tx.$executeRaw(Prisma.sql`
      INSERT INTO "ProcurementAuditEvent"
        ("id", "businessId", "entityType", "entityId", "action", "actorUserId",
         "previousState", "nextState", "reason", "metadata", "createdAt")
      VALUES
        (
          ${randomUUID()},
          ${businessId},
          ${entityType},
          ${entityId},
          ${action},
          ${actorUserId},
          CAST(${previousState == null ? null : this.json(previousState)} AS jsonb),
          CAST(${nextState == null ? null : this.json(nextState)} AS jsonb),
          ${this.clean(reason)},
          CAST(${metadata == null ? null : this.json(metadata)} AS jsonb),
          CURRENT_TIMESTAMP
        )
    `);
  }

  private async vendorById(businessId: string, id: string) {
    const rows = await this.prisma.$queryRaw<VendorRow[]>(Prisma.sql`
      SELECT
        p.*,
        s."name",
        s."phone",
        s."email",
        s."address",
        s."note",
        s."isActive"
      FROM "ProcurementVendorProfile" p
      JOIN "InventorySupplier" s ON s."id" = p."supplierId"
      WHERE p."businessId" = ${businessId}
        AND p."id" = ${id}
      LIMIT 1
    `);
    if (!rows[0]) throw new NotFoundException('Vendor not found');
    return rows[0];
  }

  async workspacePolicy(
    actor: ProcurementActor,
    selectedOutletId?: string | null,
  ) {
    const outletId = this.currentOutletId(actor, selectedOutletId);
    await this.requireOutletPermission(actor, outletId, 'procurement.view');
    const policy = await this.workflowPolicy(actor, outletId);
    return {
      ...policy,
      recommendedMode: 'CONDITIONAL',
      routinePurchaseLabel: 'Buy & Receive Now',
      plannedPurchaseLabel: 'Order for Delivery',
      receiveLabel: 'Receive Delivery',
    };
  }

  async updateReceivingPolicy(
    actor: ProcurementActor,
    selectedOutletId: string | null | undefined,
    dto: UpdateProcurementReceivingPolicyDto,
  ) {
    const outletId = this.currentOutletId(actor, selectedOutletId);
    await this.requireOutletPermission(
      actor,
      outletId,
      'procurement.receipt.approve',
    );
    await this.assertOutlet(actor.businessId, outletId);

    const before = await this.prisma.outletModuleSetting.findUnique({
      where: {
        outletId_moduleKey: {
          outletId,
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
    if (dto.mode !== undefined) {
      nextConfig.procurementWorkflowMode = dto.mode;
    }
    if (dto.directPurchaseLimit !== undefined) {
      nextConfig.procurementDirectPurchaseLimit = Math.max(
        0,
        Number(dto.directPurchaseLimit),
      );
    }
    if (dto.directReceiptLimit !== undefined) {
      nextConfig.procurementDirectReceiptLimit = Math.max(
        0,
        Number(dto.directReceiptLimit),
      );
    }
    if (dto.independentPurchaseApproval !== undefined) {
      nextConfig.procurementIndependentPurchaseApproval =
        Boolean(dto.independentPurchaseApproval);
    }
    if (dto.independentReceivingApproval !== undefined) {
      nextConfig.procurementIndependentReceivingApproval =
        Boolean(dto.independentReceivingApproval);
    }
    if (dto.independentSupplierBillApproval !== undefined) {
      nextConfig.procurementIndependentSupplierBillApproval =
        Boolean(dto.independentSupplierBillApproval);
    }
    if (dto.independentApprovalForRejectedGoods !== undefined) {
      nextConfig.procurementIndependentApprovalForRejectedGoods =
        Boolean(dto.independentApprovalForRejectedGoods);
    }
    if (dto.overReceiptTolerancePercent !== undefined) {
      nextConfig.procurementOverReceiptTolerancePercent = Math.min(
        100,
        Math.max(0, Number(dto.overReceiptTolerancePercent)),
      );
    }
    if (dto.independentApprovalForOverReceipt !== undefined) {
      nextConfig.procurementIndependentApprovalForOverReceipt =
        Boolean(dto.independentApprovalForOverReceipt);
    }

    await this.prisma.$transaction(async (tx) => {
      const setting = await tx.outletModuleSetting.upsert({
        where: {
          outletId_moduleKey: {
            outletId,
            moduleKey: PlatformModuleKey.OPERATIONS,
          },
        },
        update: {
          config: nextConfig as Prisma.InputJsonValue,
          updatedByUserId: actor.userId,
        },
        create: {
          businessId: actor.businessId,
          outletId,
          moduleKey: PlatformModuleKey.OPERATIONS,
          config: nextConfig as Prisma.InputJsonValue,
          isEnabled: true,
          updatedByUserId: actor.userId,
        },
      });

      await this.audit(
        tx,
        actor.businessId,
        'PROCUREMENT_RECEIVING_POLICY',
        setting.id,
        'UPDATED',
        actor.userId,
        before,
        {
          outletId,
          mode: nextConfig.procurementWorkflowMode ?? this.defaultWorkflowPolicy.mode,
          directPurchaseLimit:
            nextConfig.procurementDirectPurchaseLimit ??
            this.defaultWorkflowPolicy.directPurchaseLimit,
          directReceiptLimit:
            nextConfig.procurementDirectReceiptLimit ??
            this.defaultWorkflowPolicy.directReceiptLimit,
          independentPurchaseApproval:
            nextConfig.procurementIndependentPurchaseApproval ??
            this.defaultWorkflowPolicy.independentPurchaseApproval,
          independentReceivingApproval:
            nextConfig.procurementIndependentReceivingApproval ??
            this.defaultWorkflowPolicy.independentReceivingApproval,
          independentSupplierBillApproval:
            nextConfig.procurementIndependentSupplierBillApproval ??
            this.defaultWorkflowPolicy.independentSupplierBillApproval,
          independentApprovalForRejectedGoods:
            nextConfig.procurementIndependentApprovalForRejectedGoods ??
            this.defaultWorkflowPolicy.independentApprovalForRejectedGoods,
          overReceiptTolerancePercent:
            nextConfig.procurementOverReceiptTolerancePercent ??
            this.defaultWorkflowPolicy.overReceiptTolerancePercent,
          independentApprovalForOverReceipt:
            nextConfig.procurementIndependentApprovalForOverReceipt ??
            this.defaultWorkflowPolicy.independentApprovalForOverReceipt,
        },
        'Procurement workflow policy changed',
      );
    });

    return this.workspacePolicy(actor, outletId);
  }

  async lookups(
    actor: ProcurementActor,
    selectedOutletId?: string | null,
  ) {
    const outletId = this.currentOutletId(actor, selectedOutletId);
    await this.requireOutletPermission(actor, outletId, 'procurement.view');

    const [items, locations, units, unitConversions] = await Promise.all([
      this.prisma.$queryRaw(Prisma.sql`
        SELECT
          i."id",
          i."name",
          i."section",
          i."unit",
          i."stockUnitId",
          i."purchaseUnitId",
          i."supplierId",
          i."batchTracking",
          i."expiryTracking",
          COALESCE((
            SELECT SUM(b."quantityOnHand")
            FROM "InventoryStockBalance" b
            JOIN "InventoryLocation" bl ON bl."id" = b."locationId"
            WHERE b."businessId" = i."businessId"
              AND b."itemId" = i."id"
              AND bl."businessId" = i."businessId"
              AND bl."outletId" = ${outletId}
              AND bl."isActive" = true
              AND bl."isTrashed" = false
          ), 0) AS "currentStock",
          COALESCE((
            SELECT SUM(rp."reorderPoint")
            FROM "InventoryReorderPolicy" rp
            JOIN "InventoryLocation" rl ON rl."id" = rp."locationId"
            WHERE rp."businessId" = i."businessId"
              AND rp."itemId" = i."id"
              AND rp."isActive" = true
              AND rl."businessId" = i."businessId"
              AND rl."outletId" = ${outletId}
              AND rl."isActive" = true
              AND rl."isTrashed" = false
          ), 0) AS "lowStockLimit",
          i."costPrice",
          su."name" AS "stockUnitName",
          su."value" AS "stockUnitSymbol",
          pu."name" AS "purchaseUnitName",
          pu."value" AS "purchaseUnitSymbol"
        FROM "InventoryItem" i
        LEFT JOIN "InventoryUnit" su ON su."id" = i."stockUnitId"
        LEFT JOIN "InventoryUnit" pu ON pu."id" = i."purchaseUnitId"
        WHERE i."businessId" = ${actor.businessId}
          AND i."isActive" = true
          AND i."isTrashed" = false
          AND EXISTS (
            SELECT 1
            FROM "InventoryItemOutletSetting" ios
            WHERE ios."businessId" = i."businessId"
              AND ios."itemId" = i."id"
              AND ios."outletId" = ${outletId}
              AND ios."isActive" = true
          )
        ORDER BY i."name" ASC, i."id" ASC
        LIMIT 1000
      `),
      this.prisma.$queryRaw(Prisma.sql`
        SELECT
          l."id",
          l."name",
          l."code",
          l."outletId",
          l."scope",
          l."kind"
        FROM "InventoryLocation" l
        WHERE l."businessId" = ${actor.businessId}
          AND l."isActive" = true
          AND l."isTrashed" = false
          AND l."scope" = 'OUTLET'::"InventoryLocationScope"
          AND l."outletId" = ${outletId}
        ORDER BY
          l."sortOrder" ASC,
          l."name" ASC
      `),
      this.prisma.$queryRaw(Prisma.sql`
        SELECT
          u."id",
          u."name",
          u."value",
          u."dimension"
        FROM "InventoryUnit" u
        WHERE u."businessId" = ${actor.businessId}
          AND u."isActive" = true
        ORDER BY u."sortOrder" ASC, u."name" ASC
      `),
      this.prisma.$queryRaw(Prisma.sql`
        SELECT
          'ITEM'::text AS "scope",
          c."itemId",
          c."fromUnitId",
          c."toUnitId",
          c."factor"
        FROM "InventoryItemUnitConversion" c
        WHERE c."businessId" = ${actor.businessId}
          AND c."isActive" = true
        UNION ALL
        SELECT
          'GLOBAL'::text AS "scope",
          NULL::text AS "itemId",
          c."fromUnitId",
          c."toUnitId",
          c."factor"
        FROM "InventoryUnitConversion" c
        WHERE c."businessId" = ${actor.businessId}
          AND c."isActive" = true
      `),
    ]);

    return { items, locations, units, unitConversions };
  }

  async listVendors(businessId: string) {
    // General Procurement viewers must never receive full bank-account details.
    // Supplier management uses the separate permission-checked detail endpoint.
    return this.prisma.$queryRaw(Prisma.sql`
      SELECT
        p."id", p."businessId", p."supplierId", p."vendorCode",
        p."category", p."legalName", p."panNumber", p."vatNumber",
        p."taxRegistrationNumber", p."contactPerson", p."website",
        p."preferredPaymentMethod", p."tdsConfiguration", p."contacts",
        p."documents", p."suppliedCategories", p."paymentTermDays",
        p."creditLimit", p."leadTimeDays", p."status", p."approvedAt",
        p."approvedByUserId", p."version", p."createdAt", p."updatedAt",
        s."name",
        s."phone",
        s."email",
        s."address",
        s."note",
        s."isActive",
        (
          SELECT COUNT(*)::int
          FROM "InventoryItem" i
          WHERE i."businessId" = p."businessId"
            AND i."supplierId" = p."supplierId"
            AND i."isTrashed" = false
        ) AS "linkedItemCount"
      FROM "ProcurementVendorProfile" p
      JOIN "InventorySupplier" s ON s."id" = p."supplierId"
      WHERE p."businessId" = ${businessId}
      ORDER BY p."vendorCode" ASC, p."id" ASC
    `);
  }

  async getVendorForManagement(actor: ProcurementActor, id: string) {
    await this.requireOutletPermission(actor, null, 'procurement.vendor.manage');
    return this.vendorById(actor.businessId, id);
  }

  private async lockVendorTaxIdentityScopeTx(
    tx: Prisma.TransactionClient,
    businessId: string,
  ) {
    // Serialize writes to a business's normalized supplier tax identities.
    // A scoped transactional advisory lock needs no migration or table mutation.
    await tx.$queryRaw(Prisma.sql`
      SELECT pg_advisory_xact_lock(
        hashtext('softzeno.procurement.vendor.tax'),
        hashtext(${businessId})
      )::text AS "lockResult"
    `);
  }

  private async assertUniqueVendorTaxIdentityTx(
    tx: Prisma.TransactionClient,
    businessId: string,
    panNumber: string | null,
    vatNumber: string | null,
    taxRegistrationNumber: string | null,
    excludeVendorId: string | null = null,
  ) {
    const normalizedPan = (panNumber || '').replace(/[^0-9a-z]/gi, '').toLowerCase();
    const normalizedVat = (vatNumber || '').replace(/[^0-9a-z]/gi, '').toLowerCase();
    const normalizedTax = (taxRegistrationNumber || '').replace(/[^0-9a-z]/gi, '').toLowerCase();
    if (!normalizedPan && !normalizedVat && !normalizedTax) return;

    const conflicts = await tx.$queryRaw<Array<{ vendorCode: string }>>(Prisma.sql`
      SELECT p."vendorCode"
      FROM "ProcurementVendorProfile" p
      WHERE p."businessId" = ${businessId}
        AND (${excludeVendorId}::text IS NULL OR p."id" <> ${excludeVendorId})
        AND (
          (${normalizedPan} <> '' AND (
            lower(regexp_replace(COALESCE(p."panNumber", ''), '[^0-9a-zA-Z]', '', 'g')) = ${normalizedPan}
            OR lower(regexp_replace(COALESCE(p."vatNumber", ''), '[^0-9a-zA-Z]', '', 'g')) = ${normalizedPan}
            OR lower(regexp_replace(COALESCE(p."taxRegistrationNumber", ''), '[^0-9a-zA-Z]', '', 'g')) = ${normalizedPan}
          ))
          OR (${normalizedVat} <> '' AND (
            lower(regexp_replace(COALESCE(p."panNumber", ''), '[^0-9a-zA-Z]', '', 'g')) = ${normalizedVat}
            OR lower(regexp_replace(COALESCE(p."vatNumber", ''), '[^0-9a-zA-Z]', '', 'g')) = ${normalizedVat}
            OR lower(regexp_replace(COALESCE(p."taxRegistrationNumber", ''), '[^0-9a-zA-Z]', '', 'g')) = ${normalizedVat}
          ))
          OR (${normalizedTax} <> '' AND (
            lower(regexp_replace(COALESCE(p."panNumber", ''), '[^0-9a-zA-Z]', '', 'g')) = ${normalizedTax}
            OR lower(regexp_replace(COALESCE(p."vatNumber", ''), '[^0-9a-zA-Z]', '', 'g')) = ${normalizedTax}
            OR lower(regexp_replace(COALESCE(p."taxRegistrationNumber", ''), '[^0-9a-zA-Z]', '', 'g')) = ${normalizedTax}
          ))
        )
      LIMIT 1
    `);
    if (conflicts.length) {
      throw new ConflictException(
        `A different supplier already uses this PAN/VAT identity (${conflicts[0].vendorCode}). Review the existing supplier instead of duplicating its tax registration.`,
      );
    }
  }

  async createVendor(
    actor: ProcurementActor,
    dto: CreateProcurementVendorDto,
  ) {
    return this.prisma.$transaction(async (tx) => {
      await this.lockVendorTaxIdentityScopeTx(tx, actor.businessId);
      await this.assertUniqueVendorTaxIdentityTx(
        tx,
        actor.businessId,
        this.clean(dto.panNumber),
        this.clean(dto.vatNumber),
        this.clean(dto.taxRegistrationNumber) ?? this.clean(dto.vatNumber) ?? this.clean(dto.panNumber),
      );
      let supplier:
        | {
            id: string;
            name: string;
            phone: string | null;
            email: string | null;
            address: string | null;
            note: string | null;
            isActive: boolean;
          }
        | null = null;

      if (dto.supplierId) {
        supplier = await tx.inventorySupplier.findFirst({
          where: { id: dto.supplierId, businessId: actor.businessId },
          select: {
            id: true,
            name: true,
            phone: true,
            email: true,
            address: true,
            note: true,
            isActive: true,
          },
        });
        if (!supplier) throw new NotFoundException('Supplier identity not found');

        const existing = await tx.$queryRaw<Array<{ id: string }>>(Prisma.sql`
          SELECT "id"
          FROM "ProcurementVendorProfile"
          WHERE "businessId" = ${actor.businessId}
            AND "supplierId" = ${supplier.id}
          LIMIT 1
        `);
        if (existing.length) {
          throw new ConflictException('Supplier is already registered as a procurement vendor');
        }
      } else {
        const name = this.clean(dto.name);
        if (!name) throw new BadRequestException('Supplier name is required');

        const panNumber = this.clean(dto.panNumber);
        const vatNumber = this.clean(dto.vatNumber);
        const duplicateRows = await tx.$queryRaw<Array<{
          supplierId: string;
          vendorCode: string | null;
          name: string;
          panNumber: string | null;
          vatNumber: string | null;
        }>>(Prisma.sql`
          SELECT
            s."id" AS "supplierId",
            p."vendorCode",
            s."name",
            p."panNumber",
            p."vatNumber"
          FROM "InventorySupplier" s
          LEFT JOIN "ProcurementVendorProfile" p
            ON p."supplierId" = s."id"
           AND p."businessId" = s."businessId"
          WHERE s."businessId" = ${actor.businessId}
            AND (
              lower(trim(s."name")) = lower(trim(${name}))
              OR (
                ${panNumber}::text IS NOT NULL
                AND regexp_replace(COALESCE(p."panNumber", ''), '[^0-9A-Za-z]', '', 'g')
                    = regexp_replace(${panNumber}, '[^0-9A-Za-z]', '', 'g')
              )
              OR (
                ${vatNumber}::text IS NOT NULL
                AND regexp_replace(COALESCE(p."vatNumber", ''), '[^0-9A-Za-z]', '', 'g')
                    = regexp_replace(${vatNumber}, '[^0-9A-Za-z]', '', 'g')
              )
            )
          LIMIT 1
        `);
        if (duplicateRows[0]) {
          const duplicate = duplicateRows[0];
          throw new ConflictException(
            `A Supplier with the same name, PAN, or VAT identity already exists${duplicate.vendorCode ? ` (${duplicate.vendorCode})` : ''}. Open the existing Supplier instead of creating a duplicate.`,
          );
        }

        supplier = await tx.inventorySupplier.create({
          data: {
            businessId: actor.businessId,
            name,
            phone: this.clean(dto.phone),
            email: this.clean(dto.email),
            address: this.clean(dto.address),
            note: this.clean(dto.note),
            isActive: true,
          },
          select: {
            id: true,
            name: true,
            phone: true,
            email: true,
            address: true,
            note: true,
            isActive: true,
          },
        });
      }

      const sequence = await this.nextSequence(
        tx,
        actor.businessId,
        'VENDOR',
        'GLOBAL',
      );
      const vendorCode = `VEN-${String(sequence).padStart(6, '0')}`;
      const profileId = randomUUID();

      await tx.$executeRaw(Prisma.sql`
        INSERT INTO "ProcurementVendorProfile"
          (
            "id", "businessId", "supplierId", "vendorCode", "category",
            "legalName", "panNumber", "vatNumber", "taxRegistrationNumber",
            "contactPerson", "website", "preferredPaymentMethod", "tdsConfiguration",
            "contacts", "bankAccounts", "documents", "suppliedCategories", "paymentTermDays",
            "creditLimit", "leadTimeDays", "status", "approvedAt",
            "approvedByUserId", "version", "createdAt", "updatedAt"
          )
        VALUES
          (
            ${profileId},
            ${actor.businessId},
            ${supplier.id},
            ${vendorCode},
            ${this.clean(dto.category)},
            ${this.clean(dto.legalName)},
            ${this.clean(dto.panNumber)},
            ${this.clean(dto.vatNumber)},
            ${this.clean(dto.taxRegistrationNumber) ?? this.clean(dto.vatNumber) ?? this.clean(dto.panNumber)},
            ${this.clean(dto.contactPerson)},
            ${this.clean(dto.website)},
            ${this.clean(dto.preferredPaymentMethod)},
            ${this.json(dto.tdsConfiguration ?? {})}::jsonb,
            ${this.json(dto.contacts ?? [])}::jsonb,
            ${this.json(dto.bankAccounts ?? [])}::jsonb,
            ${this.json(dto.documents ?? [])}::jsonb,
            ${this.json(dto.suppliedCategories ?? [])}::jsonb,
            ${Math.max(0, Number(dto.paymentTermDays ?? 0))},
            ${new Prisma.Decimal(dto.creditLimit ?? 0)},
            ${Math.max(0, Number(dto.leadTimeDays ?? 0))},
            'ACTIVE'::"ProcurementVendorStatus",
            CURRENT_TIMESTAMP,
            ${actor.userId},
            1,
            CURRENT_TIMESTAMP,
            CURRENT_TIMESTAMP
          )
      `);

      const created = await tx.$queryRaw<VendorRow[]>(Prisma.sql`
        SELECT p.*, s."name", s."phone", s."email", s."address", s."note", s."isActive"
        FROM "ProcurementVendorProfile" p
        JOIN "InventorySupplier" s ON s."id" = p."supplierId"
        WHERE p."id" = ${profileId}
        LIMIT 1
      `);

      await this.audit(
        tx,
        actor.businessId,
        'VENDOR',
        profileId,
        'CREATED',
        actor.userId,
        null,
        created[0],
        null,
        { supplierIdentityPreserved: true },
      );

      return created[0];
    });
  }

  async updateVendor(
    actor: ProcurementActor,
    id: string,
    dto: UpdateProcurementVendorDto,
  ) {
    const before = await this.vendorById(actor.businessId, id);
    if (before.version !== dto.expectedVersion) {
      throw new ConflictException('Vendor was changed by another user; refresh and retry');
    }

    const supplierName = dto.name === undefined ? before.name : this.clean(dto.name);
    if (!supplierName) throw new BadRequestException('Supplier name cannot be empty');
    if (dto.status && dto.status !== before.status && !this.clean(dto.reason)) {
      throw new BadRequestException('A reason is required when changing supplier status');
    }

    return this.prisma.$transaction(async (tx) => {
      await this.lockVendorTaxIdentityScopeTx(tx, actor.businessId);
      const liveVersion = await tx.$queryRaw<Array<{ version: number }>>(Prisma.sql`
        SELECT "version"
        FROM "ProcurementVendorProfile"
        WHERE "id" = ${id} AND "businessId" = ${actor.businessId}
        FOR UPDATE
      `);
      if (liveVersion[0]?.version !== dto.expectedVersion) {
        throw new ConflictException('Vendor was changed by another user; refresh and retry');
      }
      if (dto.panNumber !== undefined || dto.vatNumber !== undefined ||
          dto.taxRegistrationNumber !== undefined) {
        await this.assertUniqueVendorTaxIdentityTx(
          tx,
          actor.businessId,
          dto.panNumber === undefined ? before.panNumber : this.clean(dto.panNumber),
          dto.vatNumber === undefined ? before.vatNumber : this.clean(dto.vatNumber),
          dto.taxRegistrationNumber !== undefined
            ? this.clean(dto.taxRegistrationNumber)
            : dto.vatNumber !== undefined || dto.panNumber !== undefined
              ? this.clean(dto.vatNumber) ?? this.clean(dto.panNumber)
              : before.taxRegistrationNumber,
          id,
        );
      }
      await tx.inventorySupplier.update({
        where: { id: before.supplierId },
        data: {
          name: supplierName,
          phone: dto.phone === undefined ? before.phone : this.clean(dto.phone),
          email: dto.email === undefined ? before.email : this.clean(dto.email),
          address:
            dto.address === undefined ? before.address : this.clean(dto.address),
          note: dto.note === undefined ? before.note : this.clean(dto.note),
          isActive: (dto.status ?? before.status) === 'ACTIVE',
        },
      });

      const rows = await tx.$queryRaw<VendorRow[]>(Prisma.sql`
        UPDATE "ProcurementVendorProfile"
        SET
          "category" = ${dto.category === undefined ? before.category : this.clean(dto.category)},
          "legalName" = ${dto.legalName === undefined ? before.legalName : this.clean(dto.legalName)},
          "panNumber" = ${dto.panNumber === undefined ? before.panNumber : this.clean(dto.panNumber)},
          "vatNumber" = ${dto.vatNumber === undefined ? before.vatNumber : this.clean(dto.vatNumber)},
          "website" = ${dto.website === undefined ? before.website : this.clean(dto.website)},
          "preferredPaymentMethod" = ${dto.preferredPaymentMethod === undefined ? before.preferredPaymentMethod : this.clean(dto.preferredPaymentMethod)},
          "tdsConfiguration" = ${dto.tdsConfiguration === undefined ? this.json(before.tdsConfiguration ?? {}) : this.json(dto.tdsConfiguration)}::jsonb,
          "contacts" = ${dto.contacts === undefined ? this.json(before.contacts ?? []) : this.json(dto.contacts)}::jsonb,
          "bankAccounts" = ${dto.bankAccounts === undefined ? this.json(before.bankAccounts ?? []) : this.json(dto.bankAccounts)}::jsonb,
          "documents" = ${dto.documents === undefined ? this.json(before.documents ?? []) : this.json(dto.documents)}::jsonb,
          "suppliedCategories" = ${dto.suppliedCategories === undefined ? this.json(before.suppliedCategories ?? []) : this.json(dto.suppliedCategories)}::jsonb,
          "taxRegistrationNumber" = ${
            dto.taxRegistrationNumber !== undefined
              ? this.clean(dto.taxRegistrationNumber)
              : dto.vatNumber !== undefined || dto.panNumber !== undefined
                ? this.clean(dto.vatNumber) ?? this.clean(dto.panNumber)
                : before.taxRegistrationNumber
          },
          "contactPerson" = ${
            dto.contactPerson === undefined
              ? before.contactPerson
              : this.clean(dto.contactPerson)
          },
          "paymentTermDays" = ${
            dto.paymentTermDays === undefined
              ? before.paymentTermDays
              : Math.max(0, Number(dto.paymentTermDays))
          },
          "creditLimit" = ${
            dto.creditLimit === undefined
              ? before.creditLimit
              : new Prisma.Decimal(dto.creditLimit)
          },
          "leadTimeDays" = ${
            dto.leadTimeDays === undefined
              ? before.leadTimeDays
              : Math.max(0, Number(dto.leadTimeDays))
          },
          "status" = ${(dto.status ?? before.status)}::"ProcurementVendorStatus",
          "version" = "version" + 1,
          "updatedAt" = CURRENT_TIMESTAMP
        WHERE "id" = ${id}
          AND "businessId" = ${actor.businessId}
          AND "version" = ${dto.expectedVersion}
        RETURNING *
      `);

      if (!rows[0]) {
        throw new ConflictException('Vendor was changed by another user; refresh and retry');
      }

      const after = await tx.$queryRaw<VendorRow[]>(Prisma.sql`
        SELECT p.*, s."name", s."phone", s."email", s."address", s."note", s."isActive"
        FROM "ProcurementVendorProfile" p
        JOIN "InventorySupplier" s ON s."id" = p."supplierId"
        WHERE p."id" = ${id}
        LIMIT 1
      `);

      await this.audit(
        tx,
        actor.businessId,
        'VENDOR',
        id,
        'UPDATED',
        actor.userId,
        before,
        after[0],
        dto.reason,
      );

      return after[0];
    });
  }

  private async requestById(businessId: string, id: string) {
    const rows = await this.prisma.$queryRaw<RequestRow[]>(Prisma.sql`
      SELECT *
      FROM "ProcurementPurchaseRequest"
      WHERE "businessId" = ${businessId}
        AND "id" = ${id}
      LIMIT 1
    `);
    if (!rows[0]) throw new NotFoundException('Purchase request not found');
    return rows[0];
  }

  private async requestWithLinesTx(
    tx: Prisma.TransactionClient,
    businessId: string,
    id: string,
  ) {
    const rows = await tx.$queryRaw<RequestRow[]>(Prisma.sql`
      SELECT *
      FROM "ProcurementPurchaseRequest"
      WHERE "businessId" = ${businessId}
        AND "id" = ${id}
      LIMIT 1
    `);
    if (!rows[0]) throw new NotFoundException('Purchase request not found');
    const lines = await tx.$queryRaw(Prisma.sql`
      SELECT
        l.*,
        i."name" AS "inventoryItemName",
        s."name" AS "preferredSupplierName"
      FROM "ProcurementPurchaseRequestLine" l
      LEFT JOIN "InventoryItem" i ON i."id" = l."inventoryItemId"
      LEFT JOIN "InventorySupplier" s ON s."id" = l."preferredSupplierId"
      WHERE l."purchaseRequestId" = ${id}
      ORDER BY l."sortOrder" ASC, l."id" ASC
    `);
    return { ...rows[0], lines };
  }

  private async validateLines(
    tx: Prisma.TransactionClient,
    businessId: string,
    outletId: string | null | undefined,
    lines: ProcurementPurchaseRequestLineDto[],
  ) {
    const normalized: NormalizedRequestLine[] = [];

    let total = new Prisma.Decimal(0);

    for (let index = 0; index < lines.length; index += 1) {
      const line = lines[index];
      const quantity = new Prisma.Decimal(line.requestedQuantity);
      if (!quantity.gt(0)) {
        throw new BadRequestException(`Line ${index + 1}: quantity must be greater than zero`);
      }

      let description = this.clean(line.description);
      let inventoryItemId = this.clean(line.inventoryItemId);
      const purchaseClass = line.lineType === 'INVENTORY_ITEM'
        ? 'STOCK'
        : (line.purchaseClass ?? 'NON_STOCK_EXPENSE');
      if (line.lineType === 'INVENTORY_ITEM' && line.purchaseClass && line.purchaseClass !== 'STOCK') {
        throw new BadRequestException(`Line ${index + 1}: inventory items must use Stock purchase classification`);
      }
      if (line.lineType === 'NON_STOCK' && purchaseClass === 'STOCK') {
        throw new BadRequestException(`Line ${index + 1}: non-stock lines must use Expense, Service, or Capital Asset classification`);
      }

      if (line.lineType === 'INVENTORY_ITEM') {
        if (!inventoryItemId) {
          throw new BadRequestException(`Line ${index + 1}: inventory item is required`);
        }
        const operationalOutletId = this.clean(outletId);
        if (!operationalOutletId) {
          throw new BadRequestException({
            code: 'OUTLET_CONTEXT_REQUIRED',
            message:
              'Select an outlet in Work Context before purchasing inventory stock.',
          });
        }

        const item = await tx.inventoryItem.findFirst({
          where: {
            id: inventoryItemId,
            businessId,
            isTrashed: false,
            isActive: true,
            outletSettings: {
              some: {
                businessId,
                outletId: operationalOutletId,
                isActive: true,
              },
            },
          },
          select: { id: true, name: true, purchaseUnit: { select: { value: true } } },
        });
        if (!item) {
          throw new BadRequestException(`Line ${index + 1}: inventory item is not enabled for the current outlet`);
        }
        description = description ?? item.name;
      } else {
        inventoryItemId = null;
        if (!description) {
          throw new BadRequestException(`Line ${index + 1}: description is required`);
        }
      }

      const preferredSupplierId = this.clean(line.preferredSupplierId);
      if (preferredSupplierId) {
        const supplier = await tx.inventorySupplier.findFirst({
          where: { id: preferredSupplierId, businessId, isActive: true },
          select: { id: true },
        });
        if (!supplier) {
          throw new BadRequestException(`Line ${index + 1}: preferred vendor is unavailable`);
        }
      }

      const unitCost =
        line.estimatedUnitCost === undefined
          ? null
          : new Prisma.Decimal(line.estimatedUnitCost);
      const lineTotal = unitCost ? quantity.mul(unitCost) : new Prisma.Decimal(0);
      total = total.plus(lineTotal);

      normalized.push({
        id: randomUUID(),
        lineType: line.lineType,
        purchaseClass,
        inventoryItemId,
        preferredSupplierId,
        description: description!,
        requestedQuantity: quantity,
        unitLabel: this.clean(line.unitLabel),
        estimatedUnitCost: unitCost,
        estimatedLineTotal: lineTotal,
        note: this.clean(line.note),
        sortOrder: index,
      });
    }

    return { normalized, total };
  }

  private async insertLines(
    tx: Prisma.TransactionClient,
    requestId: string,
    lines: NormalizedRequestLine[],
  ) {
    for (const line of lines) {
      await tx.$executeRaw(Prisma.sql`
        INSERT INTO "ProcurementPurchaseRequestLine"
          (
            "id", "purchaseRequestId", "lineType", "purchaseClass", "inventoryItemId",
            "preferredSupplierId", "description", "requestedQuantity",
            "unitLabel", "estimatedUnitCost", "estimatedLineTotal",
            "note", "sortOrder", "createdAt"
          )
        VALUES
          (
            ${line.id},
            ${requestId},
            ${line.lineType}::"ProcurementRequestLineType",
            ${line.purchaseClass},
            ${line.inventoryItemId},
            ${line.preferredSupplierId},
            ${line.description},
            ${line.requestedQuantity},
            ${line.unitLabel},
            ${line.estimatedUnitCost},
            ${line.estimatedLineTotal},
            ${line.note},
            ${line.sortOrder},
            CURRENT_TIMESTAMP
          )
      `);
    }
  }

  async listRequests(
    actor: ProcurementActor,
    selectedOutletId?: string | null,
    status?: string | null,
    page?: string,
    pageSize?: string,
  ) {
    const outletId = this.currentOutletId(actor, selectedOutletId);
    await this.requireOutletPermission(actor, outletId, 'procurement.view');
    const normalizedStatus = this.clean(status);
    const allowedStatuses = new Set([
      'DRAFT',
      'SUBMITTED',
      'APPROVED',
      'REJECTED',
      'CANCELLED',
    ]);
    if (normalizedStatus && !allowedStatuses.has(normalizedStatus)) {
      throw new BadRequestException('Invalid purchase request status');
    }

    const paging = this.procurementListPage(page, pageSize, 500);
    const rows = await this.prisma.$queryRaw<Array<Record<string, unknown>>>(Prisma.sql`
      SELECT
        r.*,
        (SELECT COUNT(*)::int
           FROM "ProcurementPurchaseRequestLine" l
          WHERE l."purchaseRequestId" = r."id") AS "lineCount",
        (SELECT COUNT(*)::int
           FROM "ProcurementPurchaseOrder" po
          WHERE po."purchaseRequestId" = r."id"
            AND po."status" NOT IN (
              'REJECTED'::"ProcurementPurchaseOrderStatus",
              'CANCELLED'::"ProcurementPurchaseOrderStatus"
            )) AS "activePurchaseOrderCount",
        (SELECT po."id"
           FROM "ProcurementPurchaseOrder" po
          WHERE po."purchaseRequestId" = r."id"
            AND po."status" NOT IN (
              'REJECTED'::"ProcurementPurchaseOrderStatus",
              'CANCELLED'::"ProcurementPurchaseOrderStatus"
            )
          ORDER BY po."createdAt" DESC, po."id" DESC
          LIMIT 1) AS "latestPurchaseOrderId",
        (SELECT po."poNumber"
           FROM "ProcurementPurchaseOrder" po
          WHERE po."purchaseRequestId" = r."id"
            AND po."status" NOT IN (
              'REJECTED'::"ProcurementPurchaseOrderStatus",
              'CANCELLED'::"ProcurementPurchaseOrderStatus"
            )
          ORDER BY po."createdAt" DESC, po."id" DESC
          LIMIT 1) AS "latestPurchaseOrderNumber",
        (SELECT po."status"::text
           FROM "ProcurementPurchaseOrder" po
          WHERE po."purchaseRequestId" = r."id"
            AND po."status" NOT IN (
              'REJECTED'::"ProcurementPurchaseOrderStatus",
              'CANCELLED'::"ProcurementPurchaseOrderStatus"
            )
          ORDER BY po."createdAt" DESC, po."id" DESC
          LIMIT 1) AS "latestPurchaseOrderStatus",
        EXISTS (
          SELECT 1
            FROM "ProcurementPurchaseOrderLine" pol
            JOIN "ProcurementPurchaseOrder" po ON po."id" = pol."purchaseOrderId"
           WHERE po."purchaseRequestId" = r."id"
             AND po."status" NOT IN (
               'REJECTED'::"ProcurementPurchaseOrderStatus",
               'CANCELLED'::"ProcurementPurchaseOrderStatus"
             )
             AND GREATEST(
               pol."orderedQuantity" - COALESCE(pol."notSuppliedQuantity", 0),
               0
             ) > 0
        ) AS "hasOrderedQuantity",
        NOT EXISTS (
          SELECT 1
            FROM "ProcurementPurchaseRequestLine" rl
           WHERE rl."purchaseRequestId" = r."id"
             AND rl."requestedQuantity" > COALESCE((
               SELECT SUM(GREATEST(pol."orderedQuantity" - COALESCE(pol."notSuppliedQuantity", 0), 0))
                 FROM "ProcurementPurchaseOrderLine" pol
                 JOIN "ProcurementPurchaseOrder" po ON po."id" = pol."purchaseOrderId"
                WHERE pol."purchaseRequestLineId" = rl."id"
                  AND po."status" NOT IN (
                    'REJECTED'::"ProcurementPurchaseOrderStatus",
                    'CANCELLED'::"ProcurementPurchaseOrderStatus"
                  )
             ), 0)
        ) AS "fullyOrdered"
      FROM "ProcurementPurchaseRequest" r
      WHERE r."businessId" = ${actor.businessId}
        AND r."outletId" = ${outletId}
        AND (${normalizedStatus}::text IS NULL OR r."status"::text = ${normalizedStatus})
        AND COALESCE(r."notes", '') NOT LIKE 'SOFTZENO_QUICK_PURCHASE:%'
      ORDER BY r."requestedAt" DESC, r."id" DESC
      LIMIT ${paging?.pageSize ?? 500}
      OFFSET ${paging?.offset ?? 0}
    `);
    if (!paging) return rows;
    const counted = await this.prisma.$queryRaw<Array<{ total: number }>>(Prisma.sql`
      SELECT COUNT(*)::int AS "total"
      FROM "ProcurementPurchaseRequest" r
      WHERE r."businessId" = ${actor.businessId}
        AND r."outletId" = ${outletId}
        AND (${normalizedStatus}::text IS NULL OR r."status"::text = ${normalizedStatus})
        AND COALESCE(r."notes", '') NOT LIKE 'SOFTZENO_QUICK_PURCHASE:%' 
    `);
    const total = Number(counted[0]?.total ?? 0);
    return { items: rows, page: paging.page, pageSize: paging.pageSize,
      total, hasMore: paging.offset + rows.length < total };

  }

  async getRequest(actor: ProcurementActor, id: string) {
    const request = await this.requestById(actor.businessId, id);
    await this.requireOutletPermission(actor, request.outletId, 'procurement.view');
    const lines = await this.prisma.$queryRaw(Prisma.sql`
      SELECT
        l.*,
        i."name" AS "inventoryItemName",
        s."name" AS "preferredSupplierName",
        COALESCE((
          SELECT SUM(GREATEST(pol."orderedQuantity" - COALESCE(pol."notSuppliedQuantity", 0), 0))
            FROM "ProcurementPurchaseOrderLine" pol
            JOIN "ProcurementPurchaseOrder" po ON po."id" = pol."purchaseOrderId"
           WHERE pol."purchaseRequestLineId" = l."id"
             AND po."status" NOT IN (
               'REJECTED'::"ProcurementPurchaseOrderStatus",
               'CANCELLED'::"ProcurementPurchaseOrderStatus"
             )
        ), 0) AS "orderedQuantity",
        GREATEST(
          l."requestedQuantity" - COALESCE((
            SELECT SUM(GREATEST(pol."orderedQuantity" - COALESCE(pol."notSuppliedQuantity", 0), 0))
              FROM "ProcurementPurchaseOrderLine" pol
              JOIN "ProcurementPurchaseOrder" po ON po."id" = pol."purchaseOrderId"
             WHERE pol."purchaseRequestLineId" = l."id"
               AND po."status" NOT IN (
                 'REJECTED'::"ProcurementPurchaseOrderStatus",
                 'CANCELLED'::"ProcurementPurchaseOrderStatus"
               )
          ), 0),
          0
        ) AS "remainingQuantity"
      FROM "ProcurementPurchaseRequestLine" l
      LEFT JOIN "InventoryItem" i ON i."id" = l."inventoryItemId"
      LEFT JOIN "InventorySupplier" s ON s."id" = l."preferredSupplierId"
      WHERE l."purchaseRequestId" = ${id}
      ORDER BY l."sortOrder" ASC, l."id" ASC
    `);
    return { ...request, lines };
  }

  async createRequest(
    actor: ProcurementActor,
    selectedOutletId: string | null | undefined,
    dto: CreateProcurementPurchaseRequestDto,
  ) {
    const outletId = this.currentOutletId(actor, selectedOutletId);
    const requestedOutletId = this.clean(dto.outletId);
    if (requestedOutletId && requestedOutletId !== outletId) {
      throw new ForbiddenException({
        code: 'PROCUREMENT_OUTLET_CONTEXT_MISMATCH',
        message:
          'Purchase requests must use the outlet selected in Work Context.',
      });
    }
    await this.requireOutletPermission(
      actor,
      outletId,
      'procurement.request.create',
    );
    if (dto.submitImmediately === true) {
      await this.requireOutletPermission(
        actor,
        outletId,
        'procurement.request.submit',
      );
    }
    const purpose = this.clean(dto.purpose);
    if (!purpose) throw new BadRequestException('Purchase request purpose is required');

    return this.prisma.$transaction(async (tx) => {
      const { normalized, total } = await this.validateLines(
        tx,
        actor.businessId,
        outletId,
        dto.lines,
      );
      const destinationLocationId = this.clean(dto.destinationLocationId);
      if (destinationLocationId) {
        const location = await tx.inventoryLocation.findFirst({
          where: {
            id: destinationLocationId,
            businessId: actor.businessId,
            outletId,
            scope: 'OUTLET',
            isActive: true,
            isTrashed: false,
          },
          select: { id: true },
        });
        if (!location) throw new BadRequestException('Requested destination store is unavailable in the current outlet');
      }
      const now = new Date();
      const scopeKey = `${now.getUTCFullYear()}${String(
        now.getUTCMonth() + 1,
      ).padStart(2, '0')}`;
      const sequence = await this.nextSequence(
        tx,
        actor.businessId,
        'PURCHASE_REQUEST',
        scopeKey,
      );
      const requestNumber = `PR-${scopeKey}-${String(sequence).padStart(6, '0')}`;
      const id = randomUUID();
      const requiredByDate = this.clean(dto.requiredByDate);
      const parsedRequiredByDate = requiredByDate ? new Date(requiredByDate) : null;
      if (parsedRequiredByDate && Number.isNaN(parsedRequiredByDate.getTime())) {
        throw new BadRequestException('requiredByDate is invalid');
      }

      const rows = await tx.$queryRaw<RequestRow[]>(Prisma.sql`
        INSERT INTO "ProcurementPurchaseRequest"
          (
            "id", "businessId", "requestNumber", "outletId",
            "destinationLocationId", "requestingDepartment", "requestedByUserId", "requestedAt", "requiredByDate",
            "priority", "status", "purpose", "notes", "currency",
            "estimatedTotal", "submittedAt", "version", "createdAt", "updatedAt"
          )
        VALUES
          (
            ${id},
            ${actor.businessId},
            ${requestNumber},
            ${outletId},
            ${destinationLocationId},
            ${this.clean(dto.requestingDepartment)},
            ${actor.userId},
            CURRENT_TIMESTAMP,
            ${parsedRequiredByDate},
            ${(dto.priority ?? 'ROUTINE')}::"ProcurementRequestPriority",
            ${dto.submitImmediately === true ? 'SUBMITTED' : 'DRAFT'}::"ProcurementPurchaseRequestStatus",
            ${purpose},
            ${this.clean(dto.notes)},
            'NPR',
            ${total},
            ${dto.submitImmediately === true ? now : null},
            1,
            CURRENT_TIMESTAMP,
            CURRENT_TIMESTAMP
          )
        RETURNING *
      `);

      await this.insertLines(tx, id, normalized);
      await this.audit(
        tx,
        actor.businessId,
        'PURCHASE_REQUEST',
        id,
        dto.submitImmediately === true ? 'CREATED_AND_SUBMITTED' : 'CREATED',
        actor.userId,
        null,
        rows[0],
        null,
        {
          lineCount: normalized.length,
          submittedImmediately: dto.submitImmediately === true,
        },
      );

      return this.requestWithLinesTx(tx, actor.businessId, id);
    });
  }

  async updateRequest(
    actor: ProcurementActor,
    id: string,
    dto: UpdateProcurementPurchaseRequestDto,
  ) {
    const before = await this.requestById(actor.businessId, id);
    await this.requireOutletPermission(
      actor,
      before.outletId,
      'procurement.request.create',
    );
    if (before.status !== 'DRAFT') {
      throw new ConflictException('Only draft purchase requests can be edited');
    }
    if (before.version !== dto.expectedVersion) {
      throw new ConflictException('Purchase request changed; refresh and retry');
    }
    const purpose = this.clean(dto.purpose);
    if (!purpose) throw new BadRequestException('Purchase request purpose is required');

    return this.prisma.$transaction(async (tx) => {
      const { normalized, total } = await this.validateLines(
        tx,
        actor.businessId,
        before.outletId,
        dto.lines,
      );
      const destinationLocationId = this.clean(dto.destinationLocationId);
      if (destinationLocationId) {
        const location = await tx.inventoryLocation.findFirst({
          where: {
            id: destinationLocationId,
            businessId: actor.businessId,
            outletId: before.outletId,
            scope: 'OUTLET',
            isActive: true,
            isTrashed: false,
          },
          select: { id: true },
        });
        if (!location) throw new BadRequestException('Requested destination store is unavailable in the current outlet');
      }
      const requiredByDate = this.clean(dto.requiredByDate);
      const parsedRequiredByDate = requiredByDate ? new Date(requiredByDate) : null;
      if (parsedRequiredByDate && Number.isNaN(parsedRequiredByDate.getTime())) {
        throw new BadRequestException('requiredByDate is invalid');
      }

      const rows = await tx.$queryRaw<RequestRow[]>(Prisma.sql`
        UPDATE "ProcurementPurchaseRequest"
        SET
          "destinationLocationId" = ${destinationLocationId},
          "requestingDepartment" = ${this.clean(dto.requestingDepartment)},
          "requiredByDate" = ${parsedRequiredByDate},
          "priority" = ${(dto.priority ?? before.priority)}::"ProcurementRequestPriority",
          "purpose" = ${purpose},
          "notes" = ${this.clean(dto.notes)},
          "estimatedTotal" = ${total},
          "version" = "version" + 1,
          "updatedAt" = CURRENT_TIMESTAMP
        WHERE "id" = ${id}
          AND "businessId" = ${actor.businessId}
          AND "status" = 'DRAFT'::"ProcurementPurchaseRequestStatus"
          AND "version" = ${dto.expectedVersion}
        RETURNING *
      `);
      if (!rows[0]) {
        throw new ConflictException('Purchase request changed; refresh and retry');
      }

      await tx.$executeRaw(Prisma.sql`
        DELETE FROM "ProcurementPurchaseRequestLine"
        WHERE "purchaseRequestId" = ${id}
      `);
      await this.insertLines(tx, id, normalized);
      await this.audit(
        tx,
        actor.businessId,
        'PURCHASE_REQUEST',
        id,
        'UPDATED',
        actor.userId,
        before,
        rows[0],
        null,
        { lineCount: normalized.length },
      );
      return this.requestWithLinesTx(tx, actor.businessId, id);
    });
  }

  private async transition(
    actor: ProcurementActor,
    id: string,
    dto: ProcurementRequestActionDto,
    permission: string,
    fromStatus: string[],
    toStatus: 'SUBMITTED' | 'APPROVED' | 'REJECTED' | 'CANCELLED',
  ) {
    const before = await this.requestById(actor.businessId, id);
    await this.requireOutletPermission(actor, before.outletId, permission);
    if (!fromStatus.includes(before.status)) {
      throw new ConflictException(
        `Purchase request cannot move from ${before.status} to ${toStatus}`,
      );
    }
    if (before.version !== dto.expectedVersion) {
      throw new ConflictException('Purchase request changed; refresh and retry');
    }
    const policy = await this.workflowPolicy(actor, before.outletId);
    if (
      toStatus === 'APPROVED' &&
      policy.independentPurchaseApproval &&
      before.requestedByUserId === actor.userId
    ) {
      throw new ForbiddenException(
        'Independent purchase approval is enabled. Another authorized user must approve this request.',
      );
    }
    if (
      (toStatus === 'REJECTED' || toStatus === 'CANCELLED') &&
      !this.clean(dto.reason)
    ) {
      throw new BadRequestException('A reason is required for this action');
    }

    return this.prisma.$transaction(async (tx) => {
      const rows = await tx.$queryRaw<RequestRow[]>(Prisma.sql`
        UPDATE "ProcurementPurchaseRequest"
        SET
          "status" = ${toStatus}::"ProcurementPurchaseRequestStatus",
          "submittedAt" = CASE WHEN ${toStatus} = 'SUBMITTED' THEN CURRENT_TIMESTAMP ELSE "submittedAt" END,
          "approvedAt" = CASE WHEN ${toStatus} = 'APPROVED' THEN CURRENT_TIMESTAMP ELSE "approvedAt" END,
          "approvedByUserId" = CASE WHEN ${toStatus} = 'APPROVED' THEN ${actor.userId} ELSE "approvedByUserId" END,
          "rejectedAt" = CASE WHEN ${toStatus} = 'REJECTED' THEN CURRENT_TIMESTAMP ELSE "rejectedAt" END,
          "rejectedByUserId" = CASE WHEN ${toStatus} = 'REJECTED' THEN ${actor.userId} ELSE "rejectedByUserId" END,
          "decisionReason" = CASE WHEN ${toStatus} IN ('APPROVED', 'REJECTED') THEN ${this.clean(dto.reason)} ELSE "decisionReason" END,
          "cancelledAt" = CASE WHEN ${toStatus} = 'CANCELLED' THEN CURRENT_TIMESTAMP ELSE "cancelledAt" END,
          "cancelledByUserId" = CASE WHEN ${toStatus} = 'CANCELLED' THEN ${actor.userId} ELSE "cancelledByUserId" END,
          "version" = "version" + 1,
          "updatedAt" = CURRENT_TIMESTAMP
        WHERE "id" = ${id}
          AND "businessId" = ${actor.businessId}
          AND "status"::text = ${before.status}
          AND "version" = ${dto.expectedVersion}
        RETURNING *
      `);
      if (!rows[0]) {
        throw new ConflictException('Purchase request changed; refresh and retry');
      }
      await this.audit(
        tx,
        actor.businessId,
        'PURCHASE_REQUEST',
        id,
        toStatus,
        actor.userId,
        before,
        rows[0],
        dto.reason,
        { makerCheckerApplied: toStatus === 'APPROVED' },
      );
      return rows[0];
    });
  }

  submitRequest(actor: ProcurementActor, id: string, dto: ProcurementRequestActionDto) {
    return this.transition(
      actor,
      id,
      dto,
      'procurement.request.submit',
      ['DRAFT'],
      'SUBMITTED',
    );
  }

  approveRequest(actor: ProcurementActor, id: string, dto: ProcurementRequestActionDto) {
    return this.transition(
      actor,
      id,
      dto,
      'procurement.request.approve',
      ['SUBMITTED'],
      'APPROVED',
    );
  }

  rejectRequest(actor: ProcurementActor, id: string, dto: ProcurementRequestActionDto) {
    return this.transition(
      actor,
      id,
      dto,
      'procurement.request.approve',
      ['SUBMITTED'],
      'REJECTED',
    );
  }

  cancelRequest(actor: ProcurementActor, id: string, dto: ProcurementRequestActionDto) {
    return this.transition(
      actor,
      id,
      dto,
      'procurement.request.cancel',
      ['DRAFT', 'SUBMITTED'],
      'CANCELLED',
    );
  }

  private evidenceWritePermission(
    entityType: ProcurementEvidenceEntityType,
  ) {
    const permissions: Record<ProcurementEvidenceEntityType, string> = {
      VENDOR: 'procurement.vendor.manage',
      PURCHASE_REQUEST: 'procurement.request.create',
      RFQ: 'procurement.rfq.manage',
      QUOTATION: 'procurement.rfq.manage',
      PURCHASE_ORDER: 'procurement.po.create',
      GOODS_RECEIPT: 'procurement.receipt.create',
      SUPPLIER_RETURN: 'procurement.return.create',
      SUPPLIER_BILL: 'procurement.bill.create',
    };
    return permissions[entityType];
  }

  private normalizeEvidenceEntityType(
    raw: string | null | undefined,
  ): ProcurementEvidenceEntityType {
    const value = this.clean(raw);
    const allowed = new Set<ProcurementEvidenceEntityType>([
      'VENDOR',
      'PURCHASE_REQUEST',
      'RFQ',
      'QUOTATION',
      'PURCHASE_ORDER',
      'GOODS_RECEIPT',
      'SUPPLIER_RETURN',
      'SUPPLIER_BILL',
    ]);
    if (!value || !allowed.has(value as ProcurementEvidenceEntityType)) {
      throw new BadRequestException('Unsupported Procurement evidence document type');
    }
    return value as ProcurementEvidenceEntityType;
  }

  private async procurementEvidenceContext(
    actor: ProcurementActor,
    rawEntityType: string,
    entityId: string,
  ): Promise<ProcurementEvidenceContext> {
    const entityType = this.normalizeEvidenceEntityType(rawEntityType);
    const id = this.clean(entityId);
    if (!id) throw new BadRequestException('Procurement evidence document is required');

    let rows: Array<{ reference: string; outletId: string | null }> = [];

    if (entityType === 'VENDOR') {
      rows = await this.prisma.$queryRaw(Prisma.sql`
        SELECT p."vendorCode" AS "reference", NULL::text AS "outletId"
        FROM "ProcurementVendorProfile" p
        WHERE p."businessId" = ${actor.businessId}
          AND p."id" = ${id}
        LIMIT 1
      `);
    }
    else if (entityType === 'PURCHASE_REQUEST') {
      rows = await this.prisma.$queryRaw(Prisma.sql`
        SELECT r."requestNumber" AS "reference", r."outletId"
        FROM "ProcurementPurchaseRequest" r
        WHERE r."businessId" = ${actor.businessId}
          AND r."id" = ${id}
        LIMIT 1
      `);
    }
    else if (entityType === 'RFQ') {
      rows = await this.prisma.$queryRaw(Prisma.sql`
        SELECT r."rfqNumber" AS "reference", r."outletId"
        FROM "ProcurementRequestForQuotation" r
        WHERE r."businessId" = ${actor.businessId}
          AND r."id" = ${id}
        LIMIT 1
      `);
    }
    else if (entityType === 'QUOTATION') {
      rows = await this.prisma.$queryRaw(Prisma.sql`
        SELECT q."quotationNumber" AS "reference", r."outletId"
        FROM "ProcurementSupplierQuotation" q
        JOIN "ProcurementRequestForQuotation" r ON r."id" = q."rfqId"
        WHERE q."businessId" = ${actor.businessId}
          AND q."id" = ${id}
        LIMIT 1
      `);
    }
    else if (entityType === 'PURCHASE_ORDER') {
      rows = await this.prisma.$queryRaw(Prisma.sql`
        SELECT p."poNumber" AS "reference", p."outletId"
        FROM "ProcurementPurchaseOrder" p
        WHERE p."businessId" = ${actor.businessId}
          AND p."id" = ${id}
        LIMIT 1
      `);
    }
    else if (entityType === 'GOODS_RECEIPT') {
      rows = await this.prisma.$queryRaw(Prisma.sql`
        SELECT g."receiptNumber" AS "reference", g."outletId"
        FROM "ProcurementGoodsReceipt" g
        WHERE g."businessId" = ${actor.businessId}
          AND g."id" = ${id}
        LIMIT 1
      `);
    }
    else if (entityType === 'SUPPLIER_RETURN') {
      rows = await this.prisma.$queryRaw(Prisma.sql`
        SELECT r."returnNumber" AS "reference", r."outletId"
        FROM "ProcurementSupplierReturn" r
        WHERE r."businessId" = ${actor.businessId}
          AND r."id" = ${id}
        LIMIT 1
      `);
    }
    else if (entityType === 'SUPPLIER_BILL') {
      rows = await this.prisma.$queryRaw(Prisma.sql`
        SELECT b."billNumber" AS "reference", b."outletId"
        FROM "ProcurementSupplierBill" b
        WHERE b."businessId" = ${actor.businessId}
          AND b."id" = ${id}
        LIMIT 1
      `);
    }

    if (!rows[0]) throw new NotFoundException('Procurement document not found');

    return {
      entityType,
      entityId: id,
      reference: rows[0].reference,
      outletId: rows[0].outletId,
    };
  }

  async listEvidence(
    actor: ProcurementActor,
    entityType: string,
    entityId: string,
  ) {
    const context = await this.procurementEvidenceContext(
      actor,
      entityType,
      entityId,
    );
    await this.requireOutletPermission(
      actor,
      context.outletId,
      'procurement.view',
    );

    return this.prisma.$queryRaw(Prisma.sql`
      SELECT
        e.*,
        creator."name" AS "createdByName",
        remover."name" AS "removedByName"
      FROM "ProcurementDocumentEvidence" e
      LEFT JOIN "User" creator ON creator."id" = e."createdByUserId"
      LEFT JOIN "User" remover ON remover."id" = e."removedByUserId"
      WHERE e."businessId" = ${actor.businessId}
        AND e."entityType" = ${context.entityType}
        AND e."entityId" = ${context.entityId}
      ORDER BY
        CASE WHEN e."removedAt" IS NULL THEN 0 ELSE 1 END,
        e."createdAt" DESC,
        e."id" DESC
      LIMIT 200
    `);
  }

  async addEvidence(
    actor: ProcurementActor,
    dto: CreateProcurementEvidenceDto,
  ) {
    const context = await this.procurementEvidenceContext(
      actor,
      dto.entityType,
      dto.entityId,
    );
    await this.requireOutletPermission(
      actor,
      context.outletId,
      this.evidenceWritePermission(context.entityType),
    );

    const label = this.clean(dto.label);
    const reference = this.clean(dto.reference);
    if (!label) throw new BadRequestException('Evidence label is required');
    if (!reference) throw new BadRequestException('Evidence reference is required');

    const evidenceId = randomUUID();
    await this.prisma.$transaction(async (tx) => {
      await tx.$executeRaw(Prisma.sql`
        INSERT INTO "ProcurementDocumentEvidence"
          (
            "id", "businessId", "entityType", "entityId",
            "evidenceKind", "label", "reference", "notes",
            "createdByUserId", "createdAt"
          )
        VALUES
          (
            ${evidenceId},
            ${actor.businessId},
            ${context.entityType},
            ${context.entityId},
            ${dto.evidenceKind},
            ${label},
            ${reference},
            ${this.clean(dto.notes)},
            ${actor.userId},
            CURRENT_TIMESTAMP
          )
      `);

      await this.audit(
        tx,
        actor.businessId,
        context.entityType,
        context.entityId,
        'EVIDENCE_ADDED',
        actor.userId,
        null,
        {
          evidenceId,
          evidenceKind: dto.evidenceKind,
          label,
          reference,
        },
        null,
        {
          evidenceId,
          documentReference: context.reference,
        },
      );
    });

    return this.listEvidence(
      actor,
      context.entityType,
      context.entityId,
    );
  }

  async removeEvidence(
    actor: ProcurementActor,
    evidenceId: string,
    dto: RemoveProcurementEvidenceDto,
  ) {
    const id = this.clean(evidenceId);
    const reason = this.clean(dto.reason);
    if (!id) throw new BadRequestException('Evidence record is required');
    if (!reason) throw new BadRequestException('Removal reason is required');

    const rows = await this.prisma.$queryRaw<Array<any>>(Prisma.sql`
      SELECT *
      FROM "ProcurementDocumentEvidence"
      WHERE "businessId" = ${actor.businessId}
        AND "id" = ${id}
      LIMIT 1
    `);
    const evidence = rows[0];
    if (!evidence) throw new NotFoundException('Procurement evidence not found');
    if (evidence.removedAt) {
      throw new ConflictException('Procurement evidence has already been removed');
    }

    const context = await this.procurementEvidenceContext(
      actor,
      String(evidence.entityType),
      String(evidence.entityId),
    );
    await this.requireOutletPermission(
      actor,
      context.outletId,
      this.evidenceWritePermission(context.entityType),
    );

    await this.prisma.$transaction(async (tx) => {
      if (context.entityType === 'SUPPLIER_BILL') {
        // Approval/submission uses this same parent row lock before checking
        // required evidence. A removal cannot race with that financial decision.
        const bills = await tx.$queryRaw<Array<{ status: string }>>(Prisma.sql`
          SELECT "status"::text AS "status"
          FROM "ProcurementSupplierBill"
          WHERE "businessId" = ${actor.businessId}
            AND "id" = ${context.entityId}
          FOR UPDATE
        `);
        if (!bills[0] || !['DRAFT', 'REJECTED'].includes(bills[0].status)) {
          throw new ConflictException(
            'Supplier Bill evidence is locked after submission or approval. Preserve the record and use the governed bill-correction process.',
          );
        }
      }

      const removed = await tx.$executeRaw(Prisma.sql`
        UPDATE "ProcurementDocumentEvidence"
        SET
          "removedAt" = CURRENT_TIMESTAMP,
          "removedByUserId" = ${actor.userId},
          "removalReason" = ${reason}
        WHERE "businessId" = ${actor.businessId}
          AND "id" = ${id}
          AND "removedAt" IS NULL
      `);
      if (Number(removed) !== 1) {
        throw new ConflictException('Evidence was already changed or removed; refresh and retry');
      }

      await this.audit(
        tx,
        actor.businessId,
        context.entityType,
        context.entityId,
        'EVIDENCE_REMOVED',
        actor.userId,
        {
          evidenceId: id,
          evidenceKind: evidence.evidenceKind,
          label: evidence.label,
          reference: evidence.reference,
        },
        null,
        reason,
        {
          evidenceId: id,
          documentReference: context.reference,
        },
      );
    });

    return this.listEvidence(
      actor,
      context.entityType,
      context.entityId,
    );
  }

  async auditEvents(
    actor: ProcurementActor,
    entityType?: string | null,
    entityId?: string | null,
    selectedOutletId?: string | null,
  ) {
    const normalizedType = this.clean(entityType);
    const normalizedId = this.clean(entityId);
    const outletId = this.currentOutletId(actor, selectedOutletId);
    await this.requireOutletPermission(actor, outletId, 'procurement.audit.view');
    return this.prisma.$queryRaw(Prisma.sql`
      SELECT
        e.*,
        u."name" AS "actorName",
        u."email" AS "actorEmail",
        CASE e."entityType"
          WHEN 'VENDOR' THEN (
            SELECT p."vendorCode"
            FROM "ProcurementVendorProfile" p
            WHERE p."businessId" = e."businessId"
              AND p."id" = e."entityId"
            LIMIT 1
          )
          WHEN 'PURCHASE_REQUEST' THEN (
            SELECT r."requestNumber"
            FROM "ProcurementPurchaseRequest" r
            WHERE r."businessId" = e."businessId"
              AND r."id" = e."entityId"
            LIMIT 1
          )
          WHEN 'RFQ' THEN (
            SELECT r."rfqNumber"
            FROM "ProcurementRequestForQuotation" r
            WHERE r."businessId" = e."businessId"
              AND r."id" = e."entityId"
            LIMIT 1
          )
          WHEN 'QUOTATION' THEN (
            SELECT q."quotationNumber"
            FROM "ProcurementSupplierQuotation" q
            WHERE q."businessId" = e."businessId"
              AND q."id" = e."entityId"
            LIMIT 1
          )
          WHEN 'PURCHASE_ORDER' THEN (
            SELECT p."poNumber"
            FROM "ProcurementPurchaseOrder" p
            WHERE p."businessId" = e."businessId"
              AND p."id" = e."entityId"
            LIMIT 1
          )
          WHEN 'GOODS_RECEIPT' THEN (
            SELECT g."receiptNumber"
            FROM "ProcurementGoodsReceipt" g
            WHERE g."businessId" = e."businessId"
              AND g."id" = e."entityId"
            LIMIT 1
          )
          WHEN 'SUPPLIER_RETURN' THEN (
            SELECT r."returnNumber"
            FROM "ProcurementSupplierReturn" r
            WHERE r."businessId" = e."businessId"
              AND r."id" = e."entityId"
            LIMIT 1
          )
          WHEN 'SUPPLIER_BILL' THEN (
            SELECT b."billNumber"
            FROM "ProcurementSupplierBill" b
            WHERE b."businessId" = e."businessId"
              AND b."id" = e."entityId"
            LIMIT 1
          )
          WHEN 'PROCUREMENT_RECEIVING_POLICY' THEN 'Receiving policy'
          ELSE NULL
        END AS "entityReference"
      FROM "ProcurementAuditEvent" e
      LEFT JOIN "User" u ON u."id" = e."actorUserId"
      WHERE e."businessId" = ${actor.businessId}
        AND (${normalizedType}::text IS NULL OR e."entityType" = ${normalizedType})
        AND (${normalizedId}::text IS NULL OR e."entityId" = ${normalizedId})
        AND (
          ${outletId}::text IS NULL
          OR e."entityType" = 'VENDOR'
          OR (
            e."entityType" = 'PROCUREMENT_RECEIVING_POLICY'
            AND EXISTS (
              SELECT 1 FROM "OutletModuleSetting" s
              WHERE s."businessId" = e."businessId"
                AND s."id" = e."entityId"
                AND s."outletId" = ${outletId}
            )
          )
          OR (
            e."entityType" = 'CAPITAL_ASSET_ACCEPTANCE'
            AND EXISTS (
              SELECT 1 FROM "ProcurementCapitalAssetAcceptance" a
              WHERE a."businessId" = e."businessId"
                AND a."id" = e."entityId"
                AND a."outletId" = ${outletId}
            )
          )
          OR (
            e."entityType" = 'PURCHASE_REQUEST'
            AND EXISTS (
              SELECT 1 FROM "ProcurementPurchaseRequest" r
              WHERE r."businessId" = e."businessId"
                AND r."id" = e."entityId"
                AND r."outletId" = ${outletId}
            )
          )
          OR (
            e."entityType" = 'RFQ'
            AND EXISTS (
              SELECT 1 FROM "ProcurementRequestForQuotation" r
              WHERE r."businessId" = e."businessId"
                AND r."id" = e."entityId"
                AND r."outletId" = ${outletId}
            )
          )
          OR (
            e."entityType" = 'QUOTATION'
            AND EXISTS (
              SELECT 1
              FROM "ProcurementSupplierQuotation" q
              JOIN "ProcurementRequestForQuotation" r ON r."id" = q."rfqId"
              WHERE q."businessId" = e."businessId"
                AND q."id" = e."entityId"
                AND r."outletId" = ${outletId}
            )
          )
          OR (
            e."entityType" = 'PURCHASE_ORDER'
            AND EXISTS (
              SELECT 1 FROM "ProcurementPurchaseOrder" p
              WHERE p."businessId" = e."businessId"
                AND p."id" = e."entityId"
                AND p."outletId" = ${outletId}
            )
          )
          OR (
            e."entityType" = 'GOODS_RECEIPT'
            AND EXISTS (
              SELECT 1 FROM "ProcurementGoodsReceipt" g
              WHERE g."businessId" = e."businessId"
                AND g."id" = e."entityId"
                AND g."outletId" = ${outletId}
            )
          )
          OR (
            e."entityType" = 'SUPPLIER_RETURN'
            AND EXISTS (
              SELECT 1 FROM "ProcurementSupplierReturn" r
              WHERE r."businessId" = e."businessId"
                AND r."id" = e."entityId"
                AND r."outletId" = ${outletId}
            )
          )
          OR (
            e."entityType" = 'SUPPLIER_BILL'
            AND EXISTS (
              SELECT 1 FROM "ProcurementSupplierBill" b
              WHERE b."businessId" = e."businessId"
                AND b."id" = e."entityId"
                AND b."outletId" = ${outletId}
            )
          )
        )
      ORDER BY e."createdAt" DESC, e."id" DESC
      LIMIT 500
    `);
  }

  private async b2bVendorSupplier(actor: ProcurementActor, supplierId: string) {
    const rows = await this.prisma.$queryRaw<Array<any>>(Prisma.sql`
      SELECT s."id", s."name", s."isActive", p."status", p."vendorCode"
      FROM "InventorySupplier" s
      JOIN "ProcurementVendorProfile" p ON p."supplierId" = s."id"
      WHERE s."businessId" = ${actor.businessId}
        AND p."businessId" = ${actor.businessId}
        AND s."id" = ${supplierId}
      LIMIT 1
    `);
    const vendor = rows[0];
    if (!vendor) throw new NotFoundException('Procurement vendor not found');
    if (!vendor.isActive || vendor.status !== 'ACTIVE') {
      throw new ConflictException('Procurement vendor is not active');
    }
    return vendor;
  }

  private async b2bRfqById(actor: ProcurementActor, id: string) {
    const rows = await this.prisma.$queryRaw<Array<any>>(Prisma.sql`
      SELECT r.*, pr."requestNumber", pr."status" AS "purchaseRequestStatus"
      FROM "ProcurementRequestForQuotation" r
      JOIN "ProcurementPurchaseRequest" pr ON pr."id" = r."purchaseRequestId"
      WHERE r."businessId" = ${actor.businessId} AND r."id" = ${id}
      LIMIT 1
    `);
    if (!rows[0]) throw new NotFoundException('RFQ not found');
    return rows[0];
  }

  private async b2bPoById(actor: ProcurementActor, id: string) {
    const rows = await this.prisma.$queryRaw<Array<any>>(Prisma.sql`
      SELECT po.*, s."name" AS "supplierName", vp."vendorCode"
      FROM "ProcurementPurchaseOrder" po
      LEFT JOIN "InventorySupplier" s ON s."id" = po."supplierId"
      LEFT JOIN "ProcurementVendorProfile" vp ON vp."supplierId" = po."supplierId"
      WHERE po."businessId" = ${actor.businessId} AND po."id" = ${id}
      LIMIT 1
    `);
    if (!rows[0]) throw new NotFoundException('Purchase order not found');
    return rows[0];
  }

  private async b2bReceiptById(actor: ProcurementActor, id: string) {
    const rows = await this.prisma.$queryRaw<Array<any>>(Prisma.sql`
      SELECT gr.*, po."poNumber", po."supplierId", po."status" AS "purchaseOrderStatus"
      FROM "ProcurementGoodsReceipt" gr
      JOIN "ProcurementPurchaseOrder" po ON po."id" = gr."purchaseOrderId"
      WHERE gr."businessId" = ${actor.businessId} AND gr."id" = ${id}
      LIMIT 1
    `);
    if (!rows[0]) throw new NotFoundException('Goods receipt not found');
    return rows[0];
  }

  private async b2bSupplierReturnById(actor: ProcurementActor, id: string) {
    const rows = await this.prisma.$queryRaw<Array<any>>(Prisma.sql`
      SELECT r.*, s."name" AS "supplierName", po."poNumber", gr."receiptNumber",
             loc."name" AS "sourceLocationName",
             inv."documentNo" AS "inventoryDocumentNo", inv."status"::text AS "inventoryDocumentStatus",
             rep."documentNo" AS "replacementInventoryDocumentNo", rep."status"::text AS "replacementInventoryDocumentStatus",
             fh."status"::text AS "financeHandoffStatus"
      FROM "ProcurementSupplierReturn" r
      JOIN "InventorySupplier" s ON s."id" = r."supplierId"
      JOIN "ProcurementPurchaseOrder" po ON po."id" = r."purchaseOrderId"
      JOIN "ProcurementGoodsReceipt" gr ON gr."id" = r."goodsReceiptId"
      JOIN "InventoryLocation" loc ON loc."id" = r."sourceLocationId"
      LEFT JOIN "InventoryStockDocument" inv ON inv."id" = r."inventoryDocumentId"
      LEFT JOIN "InventoryStockDocument" rep ON rep."id" = r."replacementInventoryDocumentId"
      LEFT JOIN "ProcurementSupplierReturnFinanceHandoff" fh ON fh."supplierReturnId" = r."id"
      WHERE r."businessId" = ${actor.businessId} AND r."id" = ${id}
      LIMIT 1
    `);
    if (!rows[0]) throw new NotFoundException('Supplier Return not found');
    return rows[0];
  }

  private async b2bUnitFactorTx(
    tx: Prisma.TransactionClient,
    businessId: string,
    itemId: string,
    fromUnitId: string,
    toUnitId: string,
  ) {
    if (fromUnitId === toUnitId) return new Prisma.Decimal(1);

    const [fromUnit, toUnit, item] = await Promise.all([
      tx.inventoryUnit.findFirst({
        where: { id: fromUnitId, businessId, isActive: true },
        select: { id: true, name: true, value: true },
      }),
      tx.inventoryUnit.findFirst({
        where: { id: toUnitId, businessId, isActive: true },
        select: { id: true, name: true, value: true },
      }),
      tx.inventoryItem.findFirst({
        where: {
          id: itemId,
          businessId,
          isActive: true,
          isTrashed: false,
        },
        select: { id: true, stockUnitId: true },
      }),
    ]);
    if (!fromUnit || !toUnit || !item?.stockUnitId) {
      throw new BadRequestException(
        'One or more receipt units are unavailable.',
      );
    }

    const directFactor = async (
      directFromUnitId: string,
      directToUnitId: string,
    ): Promise<Prisma.Decimal | null> => {
      if (directFromUnitId === directToUnitId) {
        return new Prisma.Decimal(1);
      }

      const itemDirect =
        await tx.inventoryItemUnitConversion.findFirst({
          where: {
            businessId,
            itemId,
            fromUnitId: directFromUnitId,
            toUnitId: directToUnitId,
            isActive: true,
          },
          select: { factor: true },
        });
      if (
        itemDirect &&
        new Prisma.Decimal(itemDirect.factor).gt(0)
      ) {
        return new Prisma.Decimal(itemDirect.factor);
      }

      const itemInverse =
        await tx.inventoryItemUnitConversion.findFirst({
          where: {
            businessId,
            itemId,
            fromUnitId: directToUnitId,
            toUnitId: directFromUnitId,
            isActive: true,
          },
          select: { factor: true },
        });
      if (
        itemInverse &&
        new Prisma.Decimal(itemInverse.factor).gt(0)
      ) {
        return new Prisma.Decimal(1).div(
          new Prisma.Decimal(itemInverse.factor),
        );
      }

      const direct = await tx.inventoryUnitConversion.findFirst({
        where: {
          businessId,
          fromUnitId: directFromUnitId,
          toUnitId: directToUnitId,
          isActive: true,
        },
        select: { factor: true },
      });
      if (direct && new Prisma.Decimal(direct.factor).gt(0)) {
        return new Prisma.Decimal(direct.factor);
      }

      const inverse = await tx.inventoryUnitConversion.findFirst({
        where: {
          businessId,
          fromUnitId: directToUnitId,
          toUnitId: directFromUnitId,
          isActive: true,
        },
        select: { factor: true },
      });
      if (
        inverse &&
        new Prisma.Decimal(inverse.factor).gt(0)
      ) {
        return new Prisma.Decimal(1).div(
          new Prisma.Decimal(inverse.factor),
        );
      }

      return null;
    };

    const direct = await directFactor(fromUnitId, toUnitId);
    if (direct) return direct;

    const stockUnitId = item.stockUnitId;
    const fromToStock = await directFactor(
      fromUnitId,
      stockUnitId,
    );
    const toToStock = await directFactor(
      toUnitId,
      stockUnitId,
    );

    if (
      fromToStock &&
      toToStock &&
      fromToStock.gt(0) &&
      toToStock.gt(0)
    ) {
      return fromToStock.div(toToStock);
    }

    throw new BadRequestException(
      `No valid Inventory conversion exists between ${fromUnit.name || fromUnit.value} and ${toUnit.name || toUnit.value} for this item.`,
    );
  }

  private async b2bStockUnitCost(
    businessId: string,
    itemId: string,
    sourceUnitId: string | null,
    purchaseUnitCost: Prisma.Decimal,
  ) {
    const item = await this.prisma.inventoryItem.findFirst({
      where: { id: itemId, businessId, isTrashed: false },
      select: { id: true, stockUnitId: true },
    });
    if (!item?.stockUnitId) throw new BadRequestException('Inventory stock unit is missing');
    const fromUnitId = sourceUnitId || item.stockUnitId;
    if (fromUnitId === item.stockUnitId) return purchaseUnitCost;

    const itemDirect = await this.prisma.inventoryItemUnitConversion.findFirst({
      where: { businessId, itemId, fromUnitId, toUnitId: item.stockUnitId, isActive: true },
      select: { factor: true },
    });
    if (itemDirect && new Prisma.Decimal(itemDirect.factor).gt(0)) {
      return purchaseUnitCost.div(new Prisma.Decimal(itemDirect.factor));
    }
    const itemInverse = await this.prisma.inventoryItemUnitConversion.findFirst({
      where: { businessId, itemId, fromUnitId: item.stockUnitId, toUnitId: fromUnitId, isActive: true },
      select: { factor: true },
    });
    if (itemInverse && new Prisma.Decimal(itemInverse.factor).gt(0)) {
      return purchaseUnitCost.mul(new Prisma.Decimal(itemInverse.factor));
    }
    const direct = await this.prisma.inventoryUnitConversion.findFirst({
      where: { businessId, fromUnitId, toUnitId: item.stockUnitId, isActive: true },
      select: { factor: true },
    });
    if (direct && new Prisma.Decimal(direct.factor).gt(0)) {
      return purchaseUnitCost.div(new Prisma.Decimal(direct.factor));
    }
    const inverse = await this.prisma.inventoryUnitConversion.findFirst({
      where: { businessId, fromUnitId: item.stockUnitId, toUnitId: fromUnitId, isActive: true },
      select: { factor: true },
    });
    if (inverse && new Prisma.Decimal(inverse.factor).gt(0)) {
      return purchaseUnitCost.mul(new Prisma.Decimal(inverse.factor));
    }
    throw new BadRequestException({
      code: 'PROCUREMENT_UOM_CONVERSION_MISSING',
      message: 'No active UOM conversion exists from the PO unit to the inventory stock unit',
      itemId,
      sourceUnitId: fromUnitId,
      stockUnitId: item.stockUnitId,
    });
  }

  async listRfqs(actor: ProcurementActor, selectedOutletId?: string | null, status?: string | null) {
    const outletId = this.currentOutletId(actor, selectedOutletId);
    await this.requireOutletPermission(actor, outletId, 'procurement.view');
    const normalizedStatus = this.clean(status);
    return this.prisma.$queryRaw(Prisma.sql`
      SELECT r.*, pr."requestNumber",
        (SELECT COUNT(*)::int FROM "ProcurementRfqSupplier" rs WHERE rs."rfqId" = r."id") AS "supplierCount",
        (SELECT COUNT(*)::int FROM "ProcurementSupplierQuotation" q WHERE q."rfqId" = r."id") AS "quotationCount"
      FROM "ProcurementRequestForQuotation" r
      JOIN "ProcurementPurchaseRequest" pr ON pr."id" = r."purchaseRequestId"
      WHERE r."businessId" = ${actor.businessId}
        AND (${outletId}::text IS NULL OR r."outletId" = ${outletId})
        AND (${normalizedStatus}::text IS NULL OR r."status"::text = ${normalizedStatus})
      ORDER BY r."createdAt" DESC, r."rfqNumber" DESC
      LIMIT 300
    `);
  }

  async getRfq(actor: ProcurementActor, id: string) {
    const rfq = await this.b2bRfqById(actor, id);
    await this.requireOutletPermission(actor, rfq.outletId, 'procurement.view');
    const [lines, suppliers, quotations, quotationLines] = await Promise.all([
      this.prisma.$queryRaw(Prisma.sql`
        SELECT l.*, i."name" AS "inventoryItemName"
        FROM "ProcurementRfqLine" l
        LEFT JOIN "InventoryItem" i ON i."id" = l."inventoryItemId"
        WHERE l."rfqId" = ${id}
        ORDER BY l."sortOrder", l."id"
      `),
      this.prisma.$queryRaw(Prisma.sql`
        SELECT rs.*, s."name", vp."vendorCode"
        FROM "ProcurementRfqSupplier" rs
        JOIN "InventorySupplier" s ON s."id" = rs."supplierId"
        JOIN "ProcurementVendorProfile" vp ON vp."supplierId" = rs."supplierId"
        WHERE rs."rfqId" = ${id}
        ORDER BY vp."vendorCode"
      `),
      this.prisma.$queryRaw(Prisma.sql`
        SELECT q.*, s."name" AS "supplierName", vp."vendorCode"
        FROM "ProcurementSupplierQuotation" q
        JOIN "InventorySupplier" s ON s."id" = q."supplierId"
        JOIN "ProcurementVendorProfile" vp ON vp."supplierId" = q."supplierId"
        WHERE q."rfqId" = ${id}
        ORDER BY q."totalAmount" ASC, q."quotedAt" ASC
      `),
      this.prisma.$queryRaw(Prisma.sql`
        SELECT ql.*
        FROM "ProcurementQuotationLine" ql
        JOIN "ProcurementSupplierQuotation" q ON q."id" = ql."quotationId"
        WHERE q."rfqId" = ${id}
        ORDER BY ql."quotationId", ql."sortOrder", ql."id"
      `),
    ]);
    const quotationRows = quotations as Array<any>;
    const quotationLineRows = quotationLines as Array<any>;
    return {
      ...rfq,
      lines,
      suppliers,
      quotations: quotationRows.map((quotation) => ({
        ...quotation,
        lines: quotationLineRows.filter(
          (line) => line.quotationId === quotation.id,
        ),
      })),
    };
  }

  async createRfq(actor: ProcurementActor, selectedOutletId: string | null | undefined, dto: CreateProcurementRfqDto) {
    const request = await this.requestById(actor.businessId, dto.purchaseRequestId);
    if (request.status !== 'APPROVED') throw new ConflictException('Only approved purchase requests can be sourced by RFQ');
    const outletId = request.outletId || this.clean(selectedOutletId);
    await this.requireOutletPermission(actor, outletId, 'procurement.rfq.manage');
    const supplierIds = [...new Set((dto.supplierIds || []).map((v) => this.clean(v)).filter(Boolean) as string[])];
    if (!supplierIds.length) throw new BadRequestException('At least one supplier is required');
    for (const supplierId of supplierIds) await this.b2bVendorSupplier(actor, supplierId);
    const dueDateRaw = this.clean(dto.dueDate);
    const dueDate = dueDateRaw ? new Date(dueDateRaw) : null;
    if (dueDate && Number.isNaN(dueDate.getTime())) throw new BadRequestException('RFQ dueDate is invalid');

    const id = randomUUID();
    await this.prisma.$transaction(async (tx) => {
      const prLines = await tx.procurementPurchaseRequestLine.findMany({ where: { purchaseRequestId: request.id }, orderBy: [{ sortOrder: 'asc' }, { id: 'asc' }] });
      if (!prLines.length) throw new ConflictException('Approved purchase request has no lines');
      const now = new Date();
      const scopeKey = `${now.getUTCFullYear()}${String(now.getUTCMonth() + 1).padStart(2, '0')}`;
      const seq = await this.nextSequence(tx, actor.businessId, 'RFQ', scopeKey);
      const rfqNumber = `RFQ-${scopeKey}-${String(seq).padStart(6, '0')}`;
      await tx.$executeRaw(Prisma.sql`
        INSERT INTO "ProcurementRequestForQuotation"
          ("id","businessId","rfqNumber","purchaseRequestId","outletId","status","dueDate","notes","createdByUserId","version","createdAt","updatedAt")
        VALUES (${id},${actor.businessId},${rfqNumber},${request.id},${outletId},'DRAFT'::"ProcurementRfqStatus",${dueDate},${this.clean(dto.notes)},${actor.userId},1,CURRENT_TIMESTAMP,CURRENT_TIMESTAMP)
      `);
      let sortOrder = 0;
      for (const line of prLines) {
        await tx.$executeRaw(Prisma.sql`
          INSERT INTO "ProcurementRfqLine"
            ("id","rfqId","purchaseRequestLineId","inventoryItemId","description","requestedQuantity","unitLabel","sortOrder","createdAt")
          VALUES (${randomUUID()},${id},${line.id},${line.inventoryItemId},${line.description},${line.requestedQuantity},${line.unitLabel},${sortOrder++},CURRENT_TIMESTAMP)
        `);
      }
      for (const supplierId of supplierIds) {
        await tx.$executeRaw(Prisma.sql`
          INSERT INTO "ProcurementRfqSupplier" ("id","rfqId","supplierId","invitedAt")
          VALUES (${randomUUID()},${id},${supplierId},CURRENT_TIMESTAMP)
        `);
      }
      await this.audit(tx, actor.businessId, 'RFQ', id, 'CREATED', actor.userId, null, { rfqNumber, purchaseRequestId: request.id }, null, { supplierCount: supplierIds.length, lineCount: prLines.length });
    });
    return this.getRfq(actor, id);
  }

  async updateRfq(actor: ProcurementActor, id: string, dto: UpdateProcurementRfqDto) {
    const before = await this.b2bRfqById(actor, id);
    await this.requireOutletPermission(actor, before.outletId, 'procurement.rfq.manage');
    if (before.status !== 'DRAFT') {
      throw new ConflictException('Only draft RFQs can be edited');
    }
    if (before.version !== dto.expectedVersion) {
      throw new ConflictException('RFQ changed; refresh and retry');
    }
    if (dto.purchaseRequestId !== before.purchaseRequestId) {
      throw new BadRequestException('The source Purchase Request cannot be changed after an RFQ is created');
    }
    if (before.purchaseRequestStatus !== 'APPROVED') {
      throw new ConflictException('The source Purchase Request is no longer approved');
    }

    const supplierIds = [...new Set(
      (dto.supplierIds || [])
        .map((value) => this.clean(value))
        .filter(Boolean) as string[],
    )];
    if (!supplierIds.length) {
      throw new BadRequestException('At least one supplier is required');
    }
    for (const supplierId of supplierIds) {
      await this.b2bVendorSupplier(actor, supplierId);
    }

    const dueDateRaw = this.clean(dto.dueDate);
    const dueDate = dueDateRaw ? new Date(dueDateRaw) : null;
    if (dueDate && Number.isNaN(dueDate.getTime())) {
      throw new BadRequestException('RFQ dueDate is invalid');
    }

    await this.prisma.$transaction(async (tx) => {
      const quotationCount = await tx.$queryRaw<Array<{ count: number }>>(Prisma.sql`
        SELECT COUNT(*)::int AS "count"
        FROM "ProcurementSupplierQuotation"
        WHERE "rfqId" = ${id}
      `);
      if (Number(quotationCount[0]?.count || 0) > 0) {
        throw new ConflictException('RFQ with supplier quotations cannot be edited');
      }

      const rows = await tx.$queryRaw<Array<any>>(Prisma.sql`
        UPDATE "ProcurementRequestForQuotation"
        SET
          "dueDate" = ${dueDate},
          "notes" = ${this.clean(dto.notes)},
          "version" = "version" + 1,
          "updatedAt" = CURRENT_TIMESTAMP
        WHERE "id" = ${id}
          AND "businessId" = ${actor.businessId}
          AND "status" = 'DRAFT'::"ProcurementRfqStatus"
          AND "version" = ${dto.expectedVersion}
        RETURNING *
      `);
      if (!rows[0]) {
        throw new ConflictException('RFQ changed; refresh and retry');
      }

      await tx.$executeRaw(Prisma.sql`
        DELETE FROM "ProcurementRfqSupplier"
        WHERE "rfqId" = ${id}
      `);
      for (const supplierId of supplierIds) {
        await tx.$executeRaw(Prisma.sql`
          INSERT INTO "ProcurementRfqSupplier" ("id","rfqId","supplierId","invitedAt")
          VALUES (${randomUUID()},${id},${supplierId},CURRENT_TIMESTAMP)
        `);
      }

      await this.audit(
        tx,
        actor.businessId,
        'RFQ',
        id,
        'UPDATED',
        actor.userId,
        before,
        rows[0],
        null,
        { supplierCount: supplierIds.length },
      );
    });

    return this.getRfq(actor, id);
  }

  async issueRfq(actor: ProcurementActor, id: string, dto: ProcurementRequestActionDto) {
    const before = await this.b2bRfqById(actor, id);
    await this.requireOutletPermission(actor, before.outletId, 'procurement.rfq.manage');
    if (before.status !== 'DRAFT') throw new ConflictException('Only draft RFQs can be issued');
    if (before.version !== dto.expectedVersion) throw new ConflictException('RFQ changed; refresh and retry');
    return this.prisma.$transaction(async (tx) => {
      const rows = await tx.$queryRaw<Array<any>>(Prisma.sql`
        UPDATE "ProcurementRequestForQuotation" SET "status"='ISSUED'::"ProcurementRfqStatus","issuedAt"=CURRENT_TIMESTAMP,"version"="version"+1,"updatedAt"=CURRENT_TIMESTAMP
        WHERE "id"=${id} AND "businessId"=${actor.businessId} AND "status"='DRAFT'::"ProcurementRfqStatus" AND "version"=${dto.expectedVersion}
        RETURNING *
      `);
      if (!rows[0]) throw new ConflictException('RFQ changed; refresh and retry');
      await this.audit(tx, actor.businessId, 'RFQ', id, 'ISSUED', actor.userId, before, rows[0], dto.reason);
      return rows[0];
    });
  }

  async cancelRfq(actor: ProcurementActor, id: string, dto: ProcurementRequestActionDto) {
    const before = await this.b2bRfqById(actor, id);
    await this.requireOutletPermission(actor, before.outletId, 'procurement.rfq.manage');
    if (!['DRAFT','ISSUED'].includes(before.status)) throw new ConflictException('RFQ cannot be cancelled from its current status');
    if (before.version !== dto.expectedVersion) throw new ConflictException('RFQ changed; refresh and retry');
    const reason = this.clean(dto.reason);
    if (!reason) throw new BadRequestException('Cancellation reason is required');
    return this.prisma.$transaction(async (tx) => {
      const selected = await tx.$queryRaw<Array<{ count: number }>>(Prisma.sql`SELECT COUNT(*)::int AS "count" FROM "ProcurementSupplierQuotation" WHERE "rfqId"=${id} AND "status"='SELECTED'::"ProcurementQuotationStatus"`);
      if (Number(selected[0]?.count || 0) > 0) throw new ConflictException('RFQ with a selected quotation cannot be cancelled');
      const rows = await tx.$queryRaw<Array<any>>(Prisma.sql`
        UPDATE "ProcurementRequestForQuotation" SET "status"='CANCELLED'::"ProcurementRfqStatus","cancelledAt"=CURRENT_TIMESTAMP,"cancelledByUserId"=${actor.userId},"cancelReason"=${reason},"version"="version"+1,"updatedAt"=CURRENT_TIMESTAMP
        WHERE "id"=${id} AND "businessId"=${actor.businessId} AND "version"=${dto.expectedVersion} RETURNING *
      `);
      if (!rows[0]) throw new ConflictException('RFQ changed; refresh and retry');
      await this.audit(tx, actor.businessId, 'RFQ', id, 'CANCELLED', actor.userId, before, rows[0], reason);
      return rows[0];
    });
  }

  async recordQuotation(actor: ProcurementActor, dto: RecordProcurementQuotationDto) {
    const rfq = await this.b2bRfqById(actor, dto.rfqId);
    await this.requireOutletPermission(actor, rfq.outletId, 'procurement.rfq.manage');
    if (rfq.status !== 'ISSUED') throw new ConflictException('Quotation can only be recorded for an issued RFQ');
    await this.b2bVendorSupplier(actor, dto.supplierId);
    const invitation = await this.prisma.$queryRaw<Array<{ id: string }>>(Prisma.sql`SELECT "id" FROM "ProcurementRfqSupplier" WHERE "rfqId"=${rfq.id} AND "supplierId"=${dto.supplierId} LIMIT 1`);
    if (!invitation[0]) throw new BadRequestException('Vendor was not invited to this RFQ');
    const rfqLines = await this.prisma.$queryRaw<Array<any>>(Prisma.sql`SELECT * FROM "ProcurementRfqLine" WHERE "rfqId"=${rfq.id}`);
    const lineMap = new Map(rfqLines.map((line) => [line.id, line]));
    const seen = new Set<string>();
    let subtotal = new Prisma.Decimal(0);
    const normalized: Array<any> = [];
    for (const [index, row] of dto.lines.entries()) {
      if (seen.has(row.rfqLineId)) throw new BadRequestException('Quotation contains a duplicate RFQ line');
      seen.add(row.rfqLineId);
      const rfqLine = lineMap.get(row.rfqLineId);
      if (!rfqLine) throw new BadRequestException('Quotation line does not belong to this RFQ');
      const quantity = new Prisma.Decimal(row.quotedQuantity);
      if (quantity.lte(0) || quantity.gt(new Prisma.Decimal(rfqLine.requestedQuantity))) throw new BadRequestException('Quoted quantity exceeds the requested quantity');
      const unitCost = new Prisma.Decimal(row.unitCost);
      const lineTotal = quantity.mul(unitCost).toDecimalPlaces(2);
      subtotal = subtotal.plus(lineTotal);
      normalized.push({ rfqLine, quantity, unitCost, lineTotal, leadTimeDays: Math.max(0, Number(row.leadTimeDays || 0)), note: this.clean(row.note), sortOrder: index });
    }
    const discount = new Prisma.Decimal(dto.discountAmount || 0).toDecimalPlaces(2);
    const tax = new Prisma.Decimal(dto.taxAmount || 0).toDecimalPlaces(2);
    if (discount.gt(subtotal)) throw new BadRequestException('Quotation discount cannot exceed subtotal');
    const total = subtotal.minus(discount).plus(tax).toDecimalPlaces(2);
    const quotedAtRaw = this.clean(dto.quotedAt); const validUntilRaw = this.clean(dto.validUntil);
    const quotedAt = quotedAtRaw ? new Date(quotedAtRaw) : new Date();
    const validUntil = validUntilRaw ? new Date(validUntilRaw) : null;
    if (Number.isNaN(quotedAt.getTime()) || (validUntil && Number.isNaN(validUntil.getTime()))) throw new BadRequestException('Quotation date is invalid');
    if (validUntil && validUntil.toISOString().slice(0, 10) < quotedAt.toISOString().slice(0, 10)) {
      throw new BadRequestException('Quotation valid-until date cannot precede the quoted date');
    }
    const id = randomUUID();
    await this.prisma.$transaction(async (tx) => {
      // Serialize quotation creation with RFQ cancellation and selection.
      // The earlier controller-level status check is not sufficient when
      // another authorized request changes the RFQ concurrently.
      const lockedRfq = await tx.$queryRaw<Array<{ status: string }>>(Prisma.sql`
        SELECT "status"::text AS "status"
        FROM "ProcurementRequestForQuotation"
        WHERE "id" = ${rfq.id}
          AND "businessId" = ${actor.businessId}
        FOR UPDATE
      `);
      if (lockedRfq[0]?.status !== 'ISSUED') {
        throw new ConflictException('RFQ changed; refresh and retry');
      }

      const scopeKey = `${quotedAt.getUTCFullYear()}${String(quotedAt.getUTCMonth()+1).padStart(2,'0')}`;
      const seq = await this.nextSequence(tx, actor.businessId, 'QUOTATION', scopeKey);
      const quotationNumber = `QT-${scopeKey}-${String(seq).padStart(6,'0')}`;
      await tx.$executeRaw(Prisma.sql`
        INSERT INTO "ProcurementSupplierQuotation"
          ("id","businessId","quotationNumber","rfqId","supplierId","status","vendorReference","quotedAt","validUntil","currency","subtotal","discountAmount","taxAmount","totalAmount","notes","recordedByUserId","version","createdAt","updatedAt")
        VALUES (${id},${actor.businessId},${quotationNumber},${rfq.id},${dto.supplierId},'SUBMITTED'::"ProcurementQuotationStatus",${this.clean(dto.vendorReference)},${quotedAt},${validUntil},'NPR',${subtotal},${discount},${tax},${total},${this.clean(dto.notes)},${actor.userId},1,CURRENT_TIMESTAMP,CURRENT_TIMESTAMP)
      `);
      for (const row of normalized) {
        await tx.$executeRaw(Prisma.sql`
          INSERT INTO "ProcurementQuotationLine"
            ("id","quotationId","rfqLineId","purchaseRequestLineId","inventoryItemId","description","quotedQuantity","unitLabel","unitCost","lineTotal","leadTimeDays","note","sortOrder","createdAt")
          VALUES (${randomUUID()},${id},${row.rfqLine.id},${row.rfqLine.purchaseRequestLineId},${row.rfqLine.inventoryItemId},${row.rfqLine.description},${row.quantity},${row.rfqLine.unitLabel},${row.unitCost},${row.lineTotal},${row.leadTimeDays},${row.note},${row.sortOrder},CURRENT_TIMESTAMP)
        `);
      }
      await this.audit(tx, actor.businessId, 'QUOTATION', id, 'RECORDED', actor.userId, null, { quotationNumber, rfqId: rfq.id, supplierId: dto.supplierId, totalAmount: total.toString() }, null, { lineCount: normalized.length });
    });
    const rows = await this.prisma.$queryRaw<Array<any>>(Prisma.sql`SELECT * FROM "ProcurementSupplierQuotation" WHERE "id"=${id}`);
    return rows[0];
  }

  async selectQuotation(actor: ProcurementActor, id: string, dto: ProcurementRequestActionDto) {
    const rows = await this.prisma.$queryRaw<Array<any>>(Prisma.sql`
      SELECT q.*, r."outletId", r."status" AS "rfqStatus", r."version" AS "rfqVersion"
      FROM "ProcurementSupplierQuotation" q JOIN "ProcurementRequestForQuotation" r ON r."id"=q."rfqId"
      WHERE q."businessId"=${actor.businessId} AND q."id"=${id} LIMIT 1
    `);
    const quote = rows[0]; if (!quote) throw new NotFoundException('Quotation not found');
    await this.requireOutletPermission(actor, quote.outletId, 'procurement.rfq.manage');
    if (quote.status !== 'SUBMITTED' || quote.rfqStatus !== 'ISSUED') throw new ConflictException('Only submitted quotations on an issued RFQ can be selected');
    if (quote.version !== dto.expectedVersion) throw new ConflictException('Quotation changed; refresh and retry');
    return this.prisma.$transaction(async (tx) => {
      // Lock the parent RFQ before changing the quotation. This prevents
      // selecting a quotation from a concurrently cancelled RFQ.
      const lockedRfq = await tx.$queryRaw<Array<{ status: string }>>(Prisma.sql`
        SELECT "status"::text AS "status"
        FROM "ProcurementRequestForQuotation"
        WHERE "id" = ${quote.rfqId}
          AND "businessId" = ${actor.businessId}
        FOR UPDATE
      `);
      if (lockedRfq[0]?.status !== 'ISSUED') {
        throw new ConflictException('RFQ changed; refresh and retry');
      }
      if (quote.validUntil) {
        const outlet = await tx.outlet.findFirst({
          where: { id: quote.outletId, businessId: actor.businessId },
          select: { timezone: true },
        });
        if (!outlet) throw new ConflictException('RFQ outlet is unavailable');
        const untilDay = new Date(quote.validUntil).toISOString().slice(0, 10);
        // Validity is inclusive through the outlet's calendar date, not UTC midnight.
        let parts: Intl.DateTimeFormatPart[];
        try {
          parts = new Intl.DateTimeFormat('en-GB', {
            timeZone: outlet.timezone,
            year: 'numeric', month: '2-digit', day: '2-digit',
          }).formatToParts(new Date());
        } catch {
          throw new ConflictException('Outlet timezone must be corrected before quotation selection');
        }
        const localDate = (key: string) => parts.find((part) => part.type === key)?.value || '';
        const today = `${localDate('year')}-${localDate('month')}-${localDate('day')}`;
        if (untilDay < today) {
          throw new ConflictException('Quotation validity has expired. Obtain a current quotation before selecting a supplier.');
        }
      }

      const selected = await tx.$queryRaw<Array<any>>(Prisma.sql`
        UPDATE "ProcurementSupplierQuotation" SET "status"='SELECTED'::"ProcurementQuotationStatus","selectedAt"=CURRENT_TIMESTAMP,"selectedByUserId"=${actor.userId},"version"="version"+1,"updatedAt"=CURRENT_TIMESTAMP
        WHERE "id"=${id} AND "businessId"=${actor.businessId} AND "status"='SUBMITTED'::"ProcurementQuotationStatus" AND "version"=${dto.expectedVersion} RETURNING *
      `);
      if (!selected[0]) throw new ConflictException('Quotation changed; refresh and retry');
      await tx.$executeRaw(Prisma.sql`UPDATE "ProcurementSupplierQuotation" SET "status"='NOT_SELECTED'::"ProcurementQuotationStatus","version"="version"+1,"updatedAt"=CURRENT_TIMESTAMP WHERE "rfqId"=${quote.rfqId} AND "id"<>${id} AND "status"='SUBMITTED'::"ProcurementQuotationStatus"`);
      const rfqClosed = await tx.$executeRaw(Prisma.sql`UPDATE "ProcurementRequestForQuotation" SET "status"='CLOSED'::"ProcurementRfqStatus","closedAt"=CURRENT_TIMESTAMP,"version"="version"+1,"updatedAt"=CURRENT_TIMESTAMP WHERE "id"=${quote.rfqId} AND "businessId"=${actor.businessId} AND "status"='ISSUED'::"ProcurementRfqStatus"`);
      if (Number(rfqClosed) !== 1) {
        throw new ConflictException('RFQ changed; quotation selection was not committed');
      }
      await this.audit(tx, actor.businessId, 'QUOTATION', id, 'SELECTED', actor.userId, quote, selected[0], dto.reason, { rfqId: quote.rfqId });
      return selected[0];
    });
  }

  async listPurchaseOrders(actor: ProcurementActor, selectedOutletId?: string | null, status?: string | null, page?: string, pageSize?: string) {
    const outletId=this.currentOutletId(actor, selectedOutletId); await this.requireOutletPermission(actor,outletId,'procurement.view');
    const normalizedStatus=this.clean(status);
    const paging = this.procurementListPage(page, pageSize, 300);
    const rows = await this.prisma.$queryRaw<Array<Record<string, unknown>>>(Prisma.sql`
      SELECT
        po.*,
        CASE
          WHEN COALESCE(pr."notes", '') NOT LIKE 'SOFTZENO_QUICK_PURCHASE:%'
          THEN pr."requestNumber"
          ELSE NULL
        END AS "requestNumber",
        s."name" AS "supplierName",
        vp."vendorCode",
        oldpo."poNumber" AS "replacesPoNumber",
        olds."name" AS "expectedSupplierName",
        newpo."poNumber" AS "replacementPoNumber",
        news."name" AS "replacementSupplierName",
        (SELECT COALESCE(SUM(GREATEST(
            pol."orderedQuantity"
            - COALESCE(pol."receivedQuantity", 0)
            - COALESCE(pol."notSuppliedQuantity", 0),
            0
          )), 0)::numeric
           FROM "ProcurementPurchaseOrderLine" pol
          WHERE pol."purchaseOrderId" = po."id") AS "outstandingQuantity",
        (SELECT COALESCE(SUM(COALESCE(pol."notSuppliedQuantity", 0)), 0)::numeric
           FROM "ProcurementPurchaseOrderLine" pol
          WHERE pol."purchaseOrderId" = po."id") AS "notSuppliedQuantity",
        (SELECT COALESCE(SUM(GREATEST(
            COALESCE(pol."receivedQuantity", 0)
            - GREATEST(pol."orderedQuantity" - COALESCE(pol."notSuppliedQuantity", 0), 0),
            0
          )), 0)::numeric
           FROM "ProcurementPurchaseOrderLine" pol
          WHERE pol."purchaseOrderId" = po."id") AS "overReceivedQuantity",
        (SELECT COUNT(*)::int
           FROM "ProcurementGoodsReceipt" gr
          WHERE gr."purchaseOrderId" = po."id"
            AND gr."status" = 'POSTED'::"ProcurementGoodsReceiptStatus") AS "postedReceiptCount",
        (SELECT COUNT(*)::int
           FROM "ProcurementGoodsReceipt" gr
          WHERE gr."purchaseOrderId" = po."id"
            AND gr."status" NOT IN (
              'CANCELLED'::"ProcurementGoodsReceiptStatus",
              'REVERSED'::"ProcurementGoodsReceiptStatus"
            )) AS "activeReceiptCount",
        (SELECT COUNT(*)::int
           FROM "ProcurementGoodsReceipt" gr
          WHERE gr."purchaseOrderId" = po."id"
            AND gr."status" IN (
              'DRAFT'::"ProcurementGoodsReceiptStatus",
              'SUBMITTED'::"ProcurementGoodsReceiptStatus",
              'APPROVED'::"ProcurementGoodsReceiptStatus"
            )) AS "openReceiptCount",
        (SELECT gr."receiptNumber"
           FROM "ProcurementGoodsReceipt" gr
          WHERE gr."purchaseOrderId" = po."id"
            AND gr."status" IN (
              'SUBMITTED'::"ProcurementGoodsReceiptStatus",
              'APPROVED'::"ProcurementGoodsReceiptStatus"
            )
          ORDER BY gr."createdAt" DESC, gr."id" DESC
          LIMIT 1) AS "openReceiptNumber",
        (SELECT gr."receiptNumber"
           FROM "ProcurementGoodsReceipt" gr
          WHERE gr."purchaseOrderId" = po."id"
            AND gr."status" NOT IN (
              'CANCELLED'::"ProcurementGoodsReceiptStatus",
              'REVERSED'::"ProcurementGoodsReceiptStatus"
            )
          ORDER BY gr."createdAt" DESC, gr."id" DESC
          LIMIT 1) AS "latestReceiptNumber",
        (SELECT COUNT(*)::int
           FROM "ProcurementSupplierBill" b
          WHERE b."purchaseOrderId" = po."id"
            AND b."status" NOT IN (
              'REJECTED'::"ProcurementSupplierBillStatus",
              'CANCELLED'::"ProcurementSupplierBillStatus"
            )) AS "activeSupplierBillCount",
        (SELECT b."id"
           FROM "ProcurementSupplierBill" b
          WHERE b."purchaseOrderId" = po."id"
            AND b."status" NOT IN (
              'REJECTED'::"ProcurementSupplierBillStatus",
              'CANCELLED'::"ProcurementSupplierBillStatus"
            )
          ORDER BY b."createdAt" DESC, b."id" DESC
          LIMIT 1) AS "latestSupplierBillId",
        (SELECT b."billNumber"
           FROM "ProcurementSupplierBill" b
          WHERE b."purchaseOrderId" = po."id"
            AND b."status" NOT IN (
              'REJECTED'::"ProcurementSupplierBillStatus",
              'CANCELLED'::"ProcurementSupplierBillStatus"
            )
          ORDER BY b."createdAt" DESC, b."id" DESC
          LIMIT 1) AS "latestSupplierBillNumber",
        (SELECT b."status"::text
           FROM "ProcurementSupplierBill" b
          WHERE b."purchaseOrderId" = po."id"
            AND b."status" NOT IN (
              'REJECTED'::"ProcurementSupplierBillStatus",
              'CANCELLED'::"ProcurementSupplierBillStatus"
            )
          ORDER BY b."createdAt" DESC, b."id" DESC
          LIMIT 1) AS "latestSupplierBillStatus",
        (SELECT b."id"
           FROM "ProcurementSupplierBill" b
          WHERE b."purchaseOrderId" = po."id"
            AND b."status" = 'DRAFT'::"ProcurementSupplierBillStatus"
          ORDER BY b."createdAt" DESC, b."id" DESC
          LIMIT 1) AS "draftSupplierBillId",
        (SELECT b."billNumber"
           FROM "ProcurementSupplierBill" b
          WHERE b."purchaseOrderId" = po."id"
            AND b."status" = 'DRAFT'::"ProcurementSupplierBillStatus"
          ORDER BY b."createdAt" DESC, b."id" DESC
          LIMIT 1) AS "draftSupplierBillNumber",
        NOT EXISTS (
          SELECT 1
            FROM "ProcurementPurchaseOrderLine" pol
           WHERE pol."purchaseOrderId" = po."id"
             AND GREATEST(pol."orderedQuantity" - COALESCE(pol."notSuppliedQuantity", 0), 0) > COALESCE((
               SELECT SUM(bl."billedQuantity")
                 FROM "ProcurementSupplierBillLine" bl
                 JOIN "ProcurementSupplierBill" b ON b."id" = bl."supplierBillId"
                WHERE bl."purchaseOrderLineId" = pol."id"
                  AND b."status" IN (
                    'SUBMITTED'::"ProcurementSupplierBillStatus",
                    'VARIANCE_REVIEW'::"ProcurementSupplierBillStatus",
                    'APPROVED'::"ProcurementSupplierBillStatus"
                  )
             ), 0)
        ) AS "fullyInvoiced"
      FROM "ProcurementPurchaseOrder" po
      LEFT JOIN "ProcurementPurchaseRequest" pr ON pr."id" = po."purchaseRequestId"
      LEFT JOIN "InventorySupplier" s ON s."id" = po."supplierId"
      LEFT JOIN "ProcurementVendorProfile" vp ON vp."supplierId" = po."supplierId"
      LEFT JOIN "ProcurementPurchaseOrder" oldpo ON oldpo."id" = po."replacesPurchaseOrderId"
      LEFT JOIN "InventorySupplier" olds ON olds."id" = oldpo."supplierId"
      LEFT JOIN "ProcurementPurchaseOrder" newpo ON newpo."id" = po."replacementPurchaseOrderId"
      LEFT JOIN "InventorySupplier" news ON news."id" = newpo."supplierId"
      WHERE po."businessId"=${actor.businessId}
        AND (${outletId}::text IS NULL OR po."outletId"=${outletId})
        AND (${normalizedStatus}::text IS NULL OR po."status"::text=${normalizedStatus})
      ORDER BY po."createdAt" DESC, po."poNumber" DESC
      LIMIT ${paging?.pageSize ?? 300}
      OFFSET ${paging?.offset ?? 0}
    `);
    if (!paging) return rows;
    const counted = await this.prisma.$queryRaw<Array<{ total: number }>>(Prisma.sql`
      SELECT COUNT(*)::int AS "total"
      FROM "ProcurementPurchaseOrder" po
      WHERE po."businessId" = ${actor.businessId}
        AND (${outletId}::text IS NULL OR po."outletId" = ${outletId})
        AND (${normalizedStatus}::text IS NULL OR po."status"::text = ${normalizedStatus})
    `);
    const total = Number(counted[0]?.total ?? 0);
    return { items: rows, page: paging.page, pageSize: paging.pageSize,
      total, hasMore: paging.offset + rows.length < total };

  }

  async getPurchaseOrder(actor: ProcurementActor, id: string) {
    const po=await this.b2bPoById(actor,id); await this.requireOutletPermission(actor,po.outletId,'procurement.view');
    const [lines,receipts,linkRows]=await Promise.all([
      this.prisma.$queryRaw(Prisma.sql`SELECT l.*, GREATEST(l."orderedQuantity" - COALESCE(l."receivedQuantity", 0) - COALESCE(l."notSuppliedQuantity", 0), 0)::numeric AS "outstandingQuantity", GREATEST(COALESCE(l."receivedQuantity", 0) - GREATEST(l."orderedQuantity" - COALESCE(l."notSuppliedQuantity", 0), 0), 0)::numeric AS "overReceivedQuantity", i."name" AS "inventoryItemName", i."batchTracking", i."expiryTracking", i."stockUnitId", u."name" AS "sourceUnitName", u."value" AS "sourceUnitSymbol", su."name" AS "stockUnitName", su."value" AS "stockUnitSymbol" FROM "ProcurementPurchaseOrderLine" l LEFT JOIN "InventoryItem" i ON i."id"=l."inventoryItemId" LEFT JOIN "InventoryUnit" u ON u."id"=l."sourceUnitId" LEFT JOIN "InventoryUnit" su ON su."id"=i."stockUnitId" WHERE l."purchaseOrderId"=${id} ORDER BY l."sortOrder",l."id"`),
      this.prisma.$queryRaw(Prisma.sql`SELECT * FROM "ProcurementGoodsReceipt" WHERE "purchaseOrderId"=${id} ORDER BY "createdAt" DESC`),
      this.prisma.$queryRaw<Array<any>>(Prisma.sql`
        SELECT
          oldpo."poNumber" AS "replacesPoNumber",
          olds."name" AS "expectedSupplierName",
          newpo."poNumber" AS "replacementPoNumber",
          news."name" AS "replacementSupplierName",
          pr."destinationLocationId" AS "requestedDestinationLocationId",
          prloc."name" AS "requestedDestinationLocationName",
          pr."purpose" AS "requestedPurpose"
        FROM "ProcurementPurchaseOrder" po
        LEFT JOIN "ProcurementPurchaseRequest" pr ON pr."id" = po."purchaseRequestId"
        LEFT JOIN "InventoryLocation" prloc ON prloc."id" = pr."destinationLocationId"
        LEFT JOIN "ProcurementPurchaseOrder" oldpo ON oldpo."id" = po."replacesPurchaseOrderId"
        LEFT JOIN "InventorySupplier" olds ON olds."id" = oldpo."supplierId"
        LEFT JOIN "ProcurementPurchaseOrder" newpo ON newpo."id" = po."replacementPurchaseOrderId"
        LEFT JOIN "InventorySupplier" news ON news."id" = newpo."supplierId"
        WHERE po."id" = ${id} AND po."businessId" = ${actor.businessId}
        LIMIT 1
      `),
    ]);
    return {...po,...(linkRows[0]||{}),lines,receipts};
  }

  async createQuickPurchaseOrder(
    actor: ProcurementActor,
    selectedOutletId: string | null | undefined,
    dto: CreateQuickProcurementPurchaseOrderDto,
  ) {
    const outletId = this.currentOutletId(actor, selectedOutletId);
    await this.requireOutletPermission(actor, outletId, 'procurement.po.create');
    const workflowPolicy = await this.workflowPolicy(actor, outletId);

    if (dto.issueImmediately) {
      await this.requireOutletPermission(actor, outletId, 'procurement.po.approve');
      await this.requireOutletPermission(actor, outletId, 'procurement.po.issue');
    }

    const supplierId = this.clean(dto.supplierId);
    const supplier = supplierId
      ? await this.b2bVendorSupplier(actor, supplierId)
      : null;
    const destinationLocationId = this.clean(dto.destinationLocationId);
    if (destinationLocationId) {
      const destination = await this.prisma.inventoryLocation.findFirst({
        where: {
          id: destinationLocationId,
          businessId: actor.businessId,
          outletId,
          scope: 'OUTLET',
          isActive: true,
          isTrashed: false,
        },
        select: { id: true },
      });
      if (!destination) {
        throw new BadRequestException(
          'Inventory replenishment destination is unavailable in the current outlet',
        );
      }
    }
    const expectedRaw = this.clean(dto.expectedDeliveryDate);
    const expectedDeliveryDate = expectedRaw ? new Date(expectedRaw) : null;
    if (expectedDeliveryDate && Number.isNaN(expectedDeliveryDate.getTime())) {
      throw new BadRequestException('expectedDeliveryDate is invalid');
    }

    const requestLines: ProcurementPurchaseRequestLineDto[] = dto.lines.map((line) => ({
      lineType: line.lineType,
      purchaseClass: line.purchaseClass,
      inventoryItemId: line.inventoryItemId,
      preferredSupplierId: supplierId || undefined,
      description: line.description,
      requestedQuantity: line.orderedQuantity,
      unitLabel: line.unitLabel,
      estimatedUnitCost: line.unitCost,
      note: line.note,
    }));

    const poId = randomUUID();

    await this.prisma.$transaction(async (tx) => {
      const { normalized, total: estimatedTotal } = await this.validateLines(
        tx,
        actor.businessId,
        outletId,
        requestLines,
      );

      const subtotal = normalized.reduce(
        (sum, line) => sum.plus(line.estimatedLineTotal),
        new Prisma.Decimal(0),
      );
      const discount = new Prisma.Decimal(dto.discountAmount || 0).toDecimalPlaces(2);
      const tax = new Prisma.Decimal(dto.taxAmount || 0).toDecimalPlaces(2);
      if (discount.gt(subtotal)) {
        throw new BadRequestException('PO discount cannot exceed subtotal');
      }
      const total = subtotal.minus(discount).plus(tax).toDecimalPlaces(2);

      if (
        dto.issueImmediately &&
        !this.directPurchaseAllowed(workflowPolicy, total)
      ) {
        throw new ConflictException({
          code: 'PROCUREMENT_PURCHASE_APPROVAL_REQUIRED',
          message:
            'This purchase is above the direct-purchase policy or the outlet is using controlled purchasing. Create the order as a draft for approval.',
          workflowMode: workflowPolicy.mode,
          directPurchaseLimit: workflowPolicy.directPurchaseLimit,
          purchaseTotal: total.toString(),
        });
      }

      const now = new Date();
      const scopeKey = `${now.getUTCFullYear()}${String(
        now.getUTCMonth() + 1,
      ).padStart(2, '0')}`;

      const requestSequence = await this.nextSequence(
        tx,
        actor.businessId,
        'PURCHASE_REQUEST',
        scopeKey,
      );
      const requestNumber = `PR-${scopeKey}-${String(requestSequence).padStart(6, '0')}`;
      const requestId = randomUUID();

      const poSequence = await this.nextSequence(
        tx,
        actor.businessId,
        'PURCHASE_ORDER',
        scopeKey,
      );
      const poNumber = `PO-${scopeKey}-${String(poSequence).padStart(6, '0')}`;

      const purpose =
        this.clean(dto.purpose) || (supplier ? `Goods order from ${supplier.name}` : 'Goods order');
      const internalNote = `SOFTZENO_QUICK_PURCHASE:${poId}`;

      await tx.$executeRaw(Prisma.sql`
        INSERT INTO "ProcurementPurchaseRequest"
          (
            "id","businessId","requestNumber","outletId","destinationLocationId","requestedByUserId",
            "requestedAt","requiredByDate","priority","status","purpose","notes",
            "currency","estimatedTotal","submittedAt","approvedAt","approvedByUserId",
            "version","createdAt","updatedAt"
          )
        VALUES
          (
            ${requestId},${actor.businessId},${requestNumber},${outletId},${destinationLocationId},${actor.userId},
            CURRENT_TIMESTAMP,${expectedDeliveryDate},'ROUTINE'::"ProcurementRequestPriority",
            'APPROVED'::"ProcurementPurchaseRequestStatus",${purpose},${internalNote},
            'NPR',${estimatedTotal.toDecimalPlaces(2)},CURRENT_TIMESTAMP,CURRENT_TIMESTAMP,
            ${actor.userId},1,CURRENT_TIMESTAMP,CURRENT_TIMESTAMP
          )
      `);

      await this.insertLines(tx, requestId, normalized);

      const poStatus = dto.issueImmediately ? 'ISSUED' : 'DRAFT';
      const actionTime = dto.issueImmediately ? now : null;

      await tx.$executeRaw(Prisma.sql`
        INSERT INTO "ProcurementPurchaseOrder"
          (
            "id","businessId","poNumber","purchaseRequestId","quotationId","supplierId",
            "outletId","status","orderDate","expectedDeliveryDate","currency","subtotal",
            "discountAmount","taxAmount","totalAmount","notes","createdByUserId",
            "submittedAt","submittedByUserId","approvedAt","approvedByUserId",
            "issuedAt","issuedByUserId","version","createdAt","updatedAt"
          )
        VALUES
          (
            ${poId},${actor.businessId},${poNumber},${requestId},NULL,${supplierId},
            ${outletId},${poStatus}::"ProcurementPurchaseOrderStatus",CURRENT_TIMESTAMP,
            ${expectedDeliveryDate},'NPR',${subtotal},${discount},${tax},${total},
            ${this.clean(dto.notes)},${actor.userId},
            ${actionTime},${dto.issueImmediately ? actor.userId : null},
            ${actionTime},${dto.issueImmediately ? actor.userId : null},
            ${actionTime},${dto.issueImmediately ? actor.userId : null},
            1,CURRENT_TIMESTAMP,CURRENT_TIMESTAMP
          )
      `);

      for (let index = 0; index < normalized.length; index += 1) {
        const requestLine = normalized[index];
        const sourceLine = dto.lines[index];
        let sourceUnitId = this.clean(sourceLine.sourceUnitId);

        if (requestLine.inventoryItemId) {
          const item = await tx.inventoryItem.findFirst({
            where: {
              id: requestLine.inventoryItemId,
              businessId: actor.businessId,
              isTrashed: false,
              isActive: true,
            },
            select: { purchaseUnitId: true, stockUnitId: true },
          });
          if (!item) {
            throw new BadRequestException(
              `Line ${index + 1}: inventory item is unavailable`,
            );
          }
          sourceUnitId = sourceUnitId || item.purchaseUnitId || item.stockUnitId;
          if (sourceUnitId) {
            const unit = await tx.inventoryUnit.findFirst({
              where: {
                id: sourceUnitId,
                businessId: actor.businessId,
                isActive: true,
              },
              select: { id: true },
            });
            if (!unit) {
              throw new BadRequestException(
                `Line ${index + 1}: purchase unit is invalid`,
              );
            }
          }
        } else if (sourceUnitId) {
          throw new BadRequestException(
            `Line ${index + 1}: non-stock lines cannot use an Inventory UOM id`,
          );
        }

        const orderedQuantity = requestLine.requestedQuantity;
        const unitCost = new Prisma.Decimal(sourceLine.unitCost || 0);
        if (unitCost.lt(0)) {
          throw new BadRequestException(
            `Line ${index + 1}: purchase rate cannot be negative`,
          );
        }
        const lineTotal = orderedQuantity.mul(unitCost).toDecimalPlaces(2);

        await tx.$executeRaw(Prisma.sql`
          INSERT INTO "ProcurementPurchaseOrderLine"
            (
              "id","purchaseOrderId","purchaseRequestLineId","purchaseClass","inventoryItemId",
              "description","orderedQuantity","receivedQuantity","sourceUnitId",
              "unitLabel","unitCost","lineTotal","note","sortOrder","createdAt","updatedAt"
            )
          VALUES
            (
              ${randomUUID()},${poId},${requestLine.id},${requestLine.purchaseClass},${requestLine.inventoryItemId},
              ${requestLine.description},${orderedQuantity},0,${sourceUnitId},
              ${requestLine.unitLabel},${unitCost},${lineTotal},${requestLine.note},
              ${index},CURRENT_TIMESTAMP,CURRENT_TIMESTAMP
            )
        `);
      }

      await this.audit(
        tx,
        actor.businessId,
        'PURCHASE_REQUEST',
        requestId,
        'AUTO_APPROVED_FOR_QUICK_PURCHASE',
        actor.userId,
        null,
        {
          requestNumber,
          purpose,
          supplierId: supplierId || null,
          estimatedTotal: estimatedTotal.toString(),
        },
        null,
        { hiddenFromWorkspace: true, purchaseOrderId: poId },
      );

      await this.audit(
        tx,
        actor.businessId,
        'PURCHASE_ORDER',
        poId,
        dto.issueImmediately ? 'QUICK_PURCHASE_ISSUED' : 'QUICK_PURCHASE_CREATED',
        actor.userId,
        null,
        {
          poNumber,
          supplierId: supplierId || null,
          totalAmount: total.toString(),
          status: poStatus,
        },
        null,
        {
          quickPurchase: true,
          internalPurchaseRequestId: requestId,
          directPurchaseAuthority: Boolean(dto.issueImmediately),
          lineCount: normalized.length,
        },
      );
    });

    return this.getPurchaseOrder(actor, poId);
  }

  async createPurchaseOrder(actor: ProcurementActor, selectedOutletId: string|null|undefined, dto: CreateProcurementPurchaseOrderDto) {
    const request=await this.requestById(actor.businessId,dto.purchaseRequestId);
    if(request.status!=='APPROVED') throw new ConflictException('Only approved purchase requests can create purchase orders');
    const outletId=request.outletId||this.clean(selectedOutletId); await this.requireOutletPermission(actor,outletId,'procurement.po.create');
    const supplierId=this.clean(dto.supplierId);
    if(supplierId) await this.b2bVendorSupplier(actor,supplierId);
    if(dto.quotationId){
      if(!supplierId) throw new BadRequestException('A selected quotation requires its Supplier on the Purchase Order');
      const q=await this.prisma.$queryRaw<Array<any>>(Prisma.sql`SELECT q.*,r."purchaseRequestId" FROM "ProcurementSupplierQuotation" q JOIN "ProcurementRequestForQuotation" r ON r."id"=q."rfqId" WHERE q."id"=${dto.quotationId} AND q."businessId"=${actor.businessId} LIMIT 1`);
      if(!q[0]||q[0].status!=='SELECTED'||q[0].supplierId!==supplierId||q[0].purchaseRequestId!==request.id) throw new BadRequestException('Selected quotation does not match this purchase request and Supplier');
    }
    const expectedRaw=this.clean(dto.expectedDeliveryDate); const expected=expectedRaw?new Date(expectedRaw):null; if(expected&&Number.isNaN(expected.getTime())) throw new BadRequestException('expectedDeliveryDate is invalid');
    const id=randomUUID();
    await this.prisma.$transaction(async(tx)=>{
      // Serialize competing PO allocations against the same approved Purchase Request.
      // PostgreSQL holds this row lock until transaction commit or rollback.
      const lockedRequests = await tx.$queryRaw<Array<{ id: string; status: string }>>(Prisma.sql`
        SELECT "id", "status"::text AS "status"
        FROM "ProcurementPurchaseRequest"
        WHERE "id" = ${request.id} AND "businessId" = ${actor.businessId}
        FOR UPDATE
      `);
      if (lockedRequests[0]?.status !== 'APPROVED') {
        throw new ConflictException('Purchase Request changed; refresh before creating a Purchase Order');
      }
      const prLines=await tx.procurementPurchaseRequestLine.findMany({where:{purchaseRequestId:request.id}}); const map=new Map(prLines.map(l=>[l.id,l])); const seen=new Set<string>(); let subtotal=new Prisma.Decimal(0); const normalized:Array<any>=[];
      for(const [index,row] of dto.lines.entries()){
        if(seen.has(row.purchaseRequestLineId)) throw new BadRequestException('Purchase order contains a duplicate request line'); seen.add(row.purchaseRequestLineId);
        const prLine=map.get(row.purchaseRequestLineId); if(!prLine) throw new BadRequestException('PO line does not belong to the purchase request');
        const ordered=new Prisma.Decimal(row.orderedQuantity); if(ordered.lte(0)) throw new BadRequestException('PO quantity must be greater than zero');
        const used=await tx.$queryRaw<Array<{quantity:Prisma.Decimal}>>(Prisma.sql`SELECT COALESCE(SUM(GREATEST(l."orderedQuantity" - COALESCE(l."notSuppliedQuantity", 0), 0)),0)::numeric AS "quantity" FROM "ProcurementPurchaseOrderLine" l JOIN "ProcurementPurchaseOrder" po ON po."id"=l."purchaseOrderId" WHERE l."purchaseRequestLineId"=${prLine.id} AND po."status" NOT IN ('REJECTED'::"ProcurementPurchaseOrderStatus",'CANCELLED'::"ProcurementPurchaseOrderStatus")`);
        const remaining=new Prisma.Decimal(prLine.requestedQuantity).minus(new Prisma.Decimal(used[0]?.quantity||0)); if(ordered.gt(remaining)) throw new BadRequestException(`PO quantity exceeds remaining approved request quantity for ${prLine.description}`);
        let sourceUnitId=this.clean(row.sourceUnitId);
        if(prLine.inventoryItemId){
          const item=await tx.inventoryItem.findFirst({where:{id:prLine.inventoryItemId,businessId:actor.businessId,isTrashed:false},select:{purchaseUnitId:true,stockUnitId:true}}); if(!item) throw new BadRequestException('Inventory item for PO line was not found'); sourceUnitId=sourceUnitId||item.purchaseUnitId||item.stockUnitId;
          if(sourceUnitId){ const unit=await tx.inventoryUnit.findFirst({where:{id:sourceUnitId,businessId:actor.businessId,isActive:true},select:{id:true}}); if(!unit) throw new BadRequestException('PO source unit is invalid'); }
        } else if(sourceUnitId){ throw new BadRequestException('Non-stock PO lines cannot use an Inventory UOM id'); }
        const unitCost=new Prisma.Decimal(row.unitCost); const lineTotal=ordered.mul(unitCost).toDecimalPlaces(2); subtotal=subtotal.plus(lineTotal); normalized.push({prLine,ordered,unitCost,lineTotal,sourceUnitId,note:this.clean(row.note),sortOrder:index});
      }
      const discount=new Prisma.Decimal(dto.discountAmount||0).toDecimalPlaces(2); const tax=new Prisma.Decimal(dto.taxAmount||0).toDecimalPlaces(2); if(discount.gt(subtotal)) throw new BadRequestException('PO discount cannot exceed subtotal'); const total=subtotal.minus(discount).plus(tax).toDecimalPlaces(2);
      const now=new Date(); const scopeKey=`${now.getUTCFullYear()}${String(now.getUTCMonth()+1).padStart(2,'0')}`; const seq=await this.nextSequence(tx,actor.businessId,'PURCHASE_ORDER',scopeKey); const poNumber=`PO-${scopeKey}-${String(seq).padStart(6,'0')}`;
      await tx.$executeRaw(Prisma.sql`INSERT INTO "ProcurementPurchaseOrder" ("id","businessId","poNumber","purchaseRequestId","quotationId","supplierId","outletId","status","orderDate","expectedDeliveryDate","currency","subtotal","discountAmount","taxAmount","totalAmount","notes","createdByUserId","version","createdAt","updatedAt") VALUES (${id},${actor.businessId},${poNumber},${request.id},${this.clean(dto.quotationId)},${supplierId},${outletId},'DRAFT'::"ProcurementPurchaseOrderStatus",CURRENT_TIMESTAMP,${expected},'NPR',${subtotal},${discount},${tax},${total},${this.clean(dto.notes)},${actor.userId},1,CURRENT_TIMESTAMP,CURRENT_TIMESTAMP)`);
      for(const n of normalized){ await tx.$executeRaw(Prisma.sql`INSERT INTO "ProcurementPurchaseOrderLine" ("id","purchaseOrderId","purchaseRequestLineId","purchaseClass","inventoryItemId","description","orderedQuantity","receivedQuantity","sourceUnitId","unitLabel","unitCost","lineTotal","note","sortOrder","createdAt","updatedAt") VALUES (${randomUUID()},${id},${n.prLine.id},${n.prLine.purchaseClass},${n.prLine.inventoryItemId},${n.prLine.description},${n.ordered},0,${n.sourceUnitId},${n.prLine.unitLabel},${n.unitCost},${n.lineTotal},${n.note},${n.sortOrder},CURRENT_TIMESTAMP,CURRENT_TIMESTAMP)`); }
      await this.audit(tx,actor.businessId,'PURCHASE_ORDER',id,'CREATED',actor.userId,null,{poNumber,purchaseRequestId:request.id,supplierId:supplierId||null,totalAmount:total.toString(),supplierPending:!supplierId},null,{lineCount:normalized.length,quotationId:this.clean(dto.quotationId)});
    });
    return this.getPurchaseOrder(actor,id);
  }

  async updatePurchaseOrder(
    actor: ProcurementActor,
    id: string,
    dto: UpdateProcurementPurchaseOrderDto,
  ) {
    const before = await this.b2bPoById(actor, id);
    await this.requireOutletPermission(actor, before.outletId, 'procurement.po.create');
    if (before.status !== 'DRAFT') {
      throw new ConflictException('Only draft purchase orders can be edited');
    }
    if (before.version !== dto.expectedVersion) {
      throw new ConflictException('Purchase order changed; refresh and retry');
    }
    if (dto.purchaseRequestId !== before.purchaseRequestId) {
      throw new BadRequestException('The source Purchase Request cannot be changed after a PO is created');
    }

    const request = await this.requestById(actor.businessId, before.purchaseRequestId);
    if (request.status !== 'APPROVED') {
      throw new ConflictException('The source Purchase Request is no longer approved');
    }
    const supplierId = this.clean(dto.supplierId);
    if (supplierId) {
      await this.b2bVendorSupplier(actor, supplierId);
    }

    if (dto.quotationId) {
      if (!supplierId) {
        throw new BadRequestException('A selected quotation requires its Supplier on the Purchase Order');
      }
      const quote = await this.prisma.$queryRaw<Array<any>>(Prisma.sql`
        SELECT q.*, r."purchaseRequestId"
        FROM "ProcurementSupplierQuotation" q
        JOIN "ProcurementRequestForQuotation" r ON r."id" = q."rfqId"
        WHERE q."id" = ${dto.quotationId}
          AND q."businessId" = ${actor.businessId}
        LIMIT 1
      `);
      if (
        !quote[0] ||
        quote[0].status !== 'SELECTED' ||
        quote[0].supplierId !== supplierId ||
        quote[0].purchaseRequestId !== request.id
      ) {
        throw new BadRequestException('Selected quotation does not match this Purchase Request and supplier');
      }
    }

    const expectedRaw = this.clean(dto.expectedDeliveryDate);
    const expectedDeliveryDate = expectedRaw ? new Date(expectedRaw) : null;
    if (expectedDeliveryDate && Number.isNaN(expectedDeliveryDate.getTime())) {
      throw new BadRequestException('expectedDeliveryDate is invalid');
    }

    await this.prisma.$transaction(async (tx) => {
      // Use the same Purchase Request lock and allocation arithmetic as PO creation.
      // Both edit and create must observe completed allocations before saving.
      const lockedRequests = await tx.$queryRaw<Array<{ id: string; status: string }>>(Prisma.sql`
        SELECT "id", "status"::text AS "status"
        FROM "ProcurementPurchaseRequest"
        WHERE "id" = ${request.id} AND "businessId" = ${actor.businessId}
        FOR UPDATE
      `);
      if (lockedRequests[0]?.status !== 'APPROVED') {
        throw new ConflictException('Purchase Request changed; refresh before editing a Purchase Order');
      }
      const receiptCount = await tx.$queryRaw<Array<{ count: number }>>(Prisma.sql`
        SELECT COUNT(*)::int AS "count"
        FROM "ProcurementGoodsReceipt"
        WHERE "purchaseOrderId" = ${id}
      `);
      if (Number(receiptCount[0]?.count || 0) > 0) {
        throw new ConflictException('Purchase order with receiving history cannot be edited');
      }

      const requestLines = await tx.procurementPurchaseRequestLine.findMany({
        where: { purchaseRequestId: request.id },
      });
      const requestLineMap = new Map(requestLines.map((line) => [line.id, line]));
      const seen = new Set<string>();
      const normalized: Array<any> = [];
      let subtotal = new Prisma.Decimal(0);

      for (const [index, row] of dto.lines.entries()) {
        if (seen.has(row.purchaseRequestLineId)) {
          throw new BadRequestException('Purchase order contains a duplicate request line');
        }
        seen.add(row.purchaseRequestLineId);
        const requestLine = requestLineMap.get(row.purchaseRequestLineId);
        if (!requestLine) {
          throw new BadRequestException('PO line does not belong to the Purchase Request');
        }

        const orderedQuantity = new Prisma.Decimal(row.orderedQuantity);
        if (orderedQuantity.lte(0)) {
          throw new BadRequestException('PO quantity must be greater than zero');
        }

        const used = await tx.$queryRaw<Array<{ quantity: Prisma.Decimal }>>(Prisma.sql`
          SELECT COALESCE(SUM(GREATEST(l."orderedQuantity" - COALESCE(l."notSuppliedQuantity", 0), 0)),0)::numeric AS "quantity"
          FROM "ProcurementPurchaseOrderLine" l
          JOIN "ProcurementPurchaseOrder" po ON po."id" = l."purchaseOrderId"
          WHERE l."purchaseRequestLineId" = ${requestLine.id}
            AND po."id" <> ${id}
            AND po."status" NOT IN (
              'REJECTED'::"ProcurementPurchaseOrderStatus",
              'CANCELLED'::"ProcurementPurchaseOrderStatus"
            )
        `);
        const remaining = new Prisma.Decimal(requestLine.requestedQuantity).minus(
          new Prisma.Decimal(used[0]?.quantity || 0),
        );
        if (orderedQuantity.gt(remaining)) {
          throw new BadRequestException(
            `PO quantity exceeds remaining approved request quantity for ${requestLine.description}`,
          );
        }

        let sourceUnitId = this.clean(row.sourceUnitId);
        if (requestLine.inventoryItemId) {
          const item = await tx.inventoryItem.findFirst({
            where: {
              id: requestLine.inventoryItemId,
              businessId: actor.businessId,
              isTrashed: false,
            },
            select: { purchaseUnitId: true, stockUnitId: true },
          });
          if (!item) {
            throw new BadRequestException('Inventory item for PO line was not found');
          }
          sourceUnitId = sourceUnitId || item.purchaseUnitId || item.stockUnitId;
          if (sourceUnitId) {
            const unit = await tx.inventoryUnit.findFirst({
              where: {
                id: sourceUnitId,
                businessId: actor.businessId,
                isActive: true,
              },
              select: { id: true },
            });
            if (!unit) {
              throw new BadRequestException('PO source unit is invalid');
            }
          }
        } else if (sourceUnitId) {
          throw new BadRequestException('Non-stock PO lines cannot use an Inventory UOM id');
        }

        const unitCost = new Prisma.Decimal(row.unitCost);
        const lineTotal = orderedQuantity.mul(unitCost).toDecimalPlaces(2);
        subtotal = subtotal.plus(lineTotal);
        normalized.push({
          requestLine,
          orderedQuantity,
          unitCost,
          lineTotal,
          sourceUnitId,
          note: this.clean(row.note),
          sortOrder: index,
        });
      }

      const discount = new Prisma.Decimal(dto.discountAmount || 0).toDecimalPlaces(2);
      const tax = new Prisma.Decimal(dto.taxAmount || 0).toDecimalPlaces(2);
      if (discount.gt(subtotal)) {
        throw new BadRequestException('PO discount cannot exceed subtotal');
      }
      const total = subtotal.minus(discount).plus(tax).toDecimalPlaces(2);

      const rows = await tx.$queryRaw<Array<any>>(Prisma.sql`
        UPDATE "ProcurementPurchaseOrder"
        SET
          "quotationId" = ${this.clean(dto.quotationId)},
          "supplierId" = ${supplierId},
          "expectedDeliveryDate" = ${expectedDeliveryDate},
          "subtotal" = ${subtotal},
          "discountAmount" = ${discount},
          "taxAmount" = ${tax},
          "totalAmount" = ${total},
          "notes" = ${this.clean(dto.notes)},
          "version" = "version" + 1,
          "updatedAt" = CURRENT_TIMESTAMP
        WHERE "id" = ${id}
          AND "businessId" = ${actor.businessId}
          AND "status" = 'DRAFT'::"ProcurementPurchaseOrderStatus"
          AND "version" = ${dto.expectedVersion}
        RETURNING *
      `);
      if (!rows[0]) {
        throw new ConflictException('Purchase order changed; refresh and retry');
      }

      await tx.$executeRaw(Prisma.sql`
        DELETE FROM "ProcurementPurchaseOrderLine"
        WHERE "purchaseOrderId" = ${id}
      `);
      for (const row of normalized) {
        await tx.$executeRaw(Prisma.sql`
          INSERT INTO "ProcurementPurchaseOrderLine"
            (
              "id","purchaseOrderId","purchaseRequestLineId","purchaseClass","inventoryItemId",
              "description","orderedQuantity","receivedQuantity","sourceUnitId",
              "unitLabel","unitCost","lineTotal","note","sortOrder","createdAt","updatedAt"
            )
          VALUES
            (
              ${randomUUID()},${id},${row.requestLine.id},${row.requestLine.purchaseClass},${row.requestLine.inventoryItemId},
              ${row.requestLine.description},${row.orderedQuantity},0,${row.sourceUnitId},
              ${row.requestLine.unitLabel},${row.unitCost},${row.lineTotal},${row.note},
              ${row.sortOrder},CURRENT_TIMESTAMP,CURRENT_TIMESTAMP
            )
        `);
      }

      await this.audit(
        tx,
        actor.businessId,
        'PURCHASE_ORDER',
        id,
        'UPDATED',
        actor.userId,
        before,
        rows[0],
        null,
        { lineCount: normalized.length, quotationId: this.clean(dto.quotationId) },
      );
    });

    return this.getPurchaseOrder(actor, id);
  }

  private async b2bPoTransition(actor:ProcurementActor,id:string,dto:ProcurementRequestActionDto,permission:string,from:string[],to:'SUBMITTED'|'APPROVED'|'REJECTED'|'ISSUED'|'CANCELLED'|'CLOSED'){
    const before=await this.b2bPoById(actor,id); await this.requireOutletPermission(actor,before.outletId,permission); if(!from.includes(before.status)) throw new ConflictException(`Purchase order cannot move from ${before.status} to ${to}`); if(before.version!==dto.expectedVersion) throw new ConflictException('Purchase order changed; refresh and retry');
    const reason=this.clean(dto.reason); if(['REJECTED','CANCELLED'].includes(to)&&!reason) throw new BadRequestException('A reason is required for this action'); if(to==='CLOSED'&&before.status!=='RECEIVED'&&!reason) throw new BadRequestException('A reason is required when closing a partially received/open PO');
    const policy=await this.workflowPolicy(actor,before.outletId);
    if(to==='APPROVED'&&policy.independentPurchaseApproval&&before.createdByUserId===actor.userId) throw new ForbiddenException('Independent purchase approval is enabled. Another authorized user must approve this purchase order.');
    return this.prisma.$transaction(async(tx)=>{
      if(to==='CANCELLED'){
        const posted=await tx.$queryRaw<Array<{count:number}>>(Prisma.sql`SELECT COUNT(*)::int AS "count" FROM "ProcurementGoodsReceipt" WHERE "purchaseOrderId"=${id} AND "status" IN ('POSTED'::"ProcurementGoodsReceiptStatus",'REVERSED'::"ProcurementGoodsReceiptStatus")`); if(Number(posted[0]?.count||0)>0) throw new ConflictException('Purchase order with posted receipt history cannot be cancelled; close it instead');
      }
      const rows=await tx.$queryRaw<Array<any>>(Prisma.sql`UPDATE "ProcurementPurchaseOrder" SET "status"=${to}::"ProcurementPurchaseOrderStatus","submittedAt"=CASE WHEN ${to}='SUBMITTED' THEN CURRENT_TIMESTAMP ELSE "submittedAt" END,"submittedByUserId"=CASE WHEN ${to}='SUBMITTED' THEN ${actor.userId} ELSE "submittedByUserId" END,"approvedAt"=CASE WHEN ${to}='APPROVED' THEN CURRENT_TIMESTAMP ELSE "approvedAt" END,"approvedByUserId"=CASE WHEN ${to}='APPROVED' THEN ${actor.userId} ELSE "approvedByUserId" END,"rejectedAt"=CASE WHEN ${to}='REJECTED' THEN CURRENT_TIMESTAMP ELSE "rejectedAt" END,"rejectedByUserId"=CASE WHEN ${to}='REJECTED' THEN ${actor.userId} ELSE "rejectedByUserId" END,"issuedAt"=CASE WHEN ${to}='ISSUED' THEN CURRENT_TIMESTAMP ELSE "issuedAt" END,"issuedByUserId"=CASE WHEN ${to}='ISSUED' THEN ${actor.userId} ELSE "issuedByUserId" END,"cancelledAt"=CASE WHEN ${to}='CANCELLED' THEN CURRENT_TIMESTAMP ELSE "cancelledAt" END,"cancelledByUserId"=CASE WHEN ${to}='CANCELLED' THEN ${actor.userId} ELSE "cancelledByUserId" END,"closedAt"=CASE WHEN ${to}='CLOSED' THEN CURRENT_TIMESTAMP ELSE "closedAt" END,"closedByUserId"=CASE WHEN ${to}='CLOSED' THEN ${actor.userId} ELSE "closedByUserId" END,"decisionReason"=CASE WHEN ${to} IN ('REJECTED','CANCELLED','CLOSED') THEN ${reason} ELSE "decisionReason" END,"version"="version"+1,"updatedAt"=CURRENT_TIMESTAMP WHERE "id"=${id} AND "businessId"=${actor.businessId} AND "status"::text=${before.status} AND "version"=${dto.expectedVersion} RETURNING *`);
      if(!rows[0]) throw new ConflictException('Purchase order changed; refresh and retry'); await this.audit(tx,actor.businessId,'PURCHASE_ORDER',id,to,actor.userId,before,rows[0],reason); return rows[0];
    });
  }
  async submitPurchaseOrder(
    actor: ProcurementActor,
    id: string,
    dto: ProcurementRequestActionDto,
  ) {
    const before = await this.b2bPoById(actor, id);
    const policy = await this.workflowPolicy(actor, before.outletId);
    const orderTotal = new Prisma.Decimal(before.totalAmount || 0);

    const submitted = await this.b2bPoTransition(
      actor,
      id,
      dto,
      'procurement.po.create',
      ['DRAFT'],
      'SUBMITTED',
    );

    const canApprove = await this.staffPermission.can(
      actor,
      'procurement.po.approve',
      actor.businessId,
      before.outletId,
    );
    const canIssue = await this.staffPermission.can(
      actor,
      'procurement.po.issue',
      actor.businessId,
      before.outletId,
    );
    const routineAutoProgress =
      !policy.independentPurchaseApproval &&
      policy.mode !== 'CONTROLLED' &&
      this.directPurchaseAllowed(policy, orderTotal) &&
      canApprove &&
      canIssue;

    if (!routineAutoProgress) {
      return {
        ...submitted,
        workflowCompletion: 'SUBMITTED',
        approvalRequired: true,
      };
    }

    const approved = await this.b2bPoTransition(
      actor,
      id,
      { expectedVersion: Number((submitted as any).version) },
      'procurement.po.approve',
      ['SUBMITTED'],
      'APPROVED',
    );
    const issued = await this.b2bPoTransition(
      actor,
      id,
      { expectedVersion: Number((approved as any).version) },
      'procurement.po.issue',
      ['APPROVED'],
      'ISSUED',
    );

    return {
      ...(issued as any),
      workflowCompletion: 'ISSUED',
      approvalRequired: false,
      workflowMessage:
        'Routine policy completed approval and issue in one governed action.',
    };
  }
  approvePurchaseOrder(actor:ProcurementActor,id:string,dto:ProcurementRequestActionDto){return this.b2bPoTransition(actor,id,dto,'procurement.po.approve',['SUBMITTED'],'APPROVED');}
  rejectPurchaseOrder(actor:ProcurementActor,id:string,dto:ProcurementRequestActionDto){return this.b2bPoTransition(actor,id,dto,'procurement.po.approve',['SUBMITTED'],'REJECTED');}
  issuePurchaseOrder(actor:ProcurementActor,id:string,dto:ProcurementRequestActionDto){return this.b2bPoTransition(actor,id,dto,'procurement.po.issue',['APPROVED'],'ISSUED');}
  cancelPurchaseOrder(actor:ProcurementActor,id:string,dto:ProcurementRequestActionDto){return this.b2bPoTransition(actor,id,dto,'procurement.po.cancel',['DRAFT','SUBMITTED','APPROVED','ISSUED'],'CANCELLED');}
  async closePurchaseOrder(
    actor: ProcurementActor,
    id: string,
    dto: ProcurementRequestActionDto,
  ) {
    const before = await this.b2bPoById(actor, id);
    await this.requireOutletPermission(actor, before.outletId, 'procurement.po.cancel');
    if (!['ISSUED', 'PARTIALLY_RECEIVED', 'RECEIVED'].includes(before.status)) {
      throw new ConflictException(
        `Purchase order cannot move from ${before.status} to CLOSED`,
      );
    }
    if (before.version !== dto.expectedVersion) {
      throw new ConflictException('Purchase order changed; refresh and retry');
    }
    const reason = this.clean(dto.reason);
    if (before.status !== 'RECEIVED' && !reason) {
      throw new BadRequestException(
        'A reason is required when closing a PO with outstanding quantity',
      );
    }

    return this.prisma.$transaction(async (tx) => {
      const locked = await tx.$queryRaw<Array<any>>(Prisma.sql`
        SELECT *
        FROM "ProcurementPurchaseOrder"
        WHERE "id" = ${id}
          AND "businessId" = ${actor.businessId}
        FOR UPDATE
      `);
      const current = locked[0];
      if (
        !current ||
        current.status !== before.status ||
        Number(current.version) !== dto.expectedVersion
      ) {
        throw new ConflictException('Purchase order changed; refresh and retry');
      }

      const openReceipts = await tx.$queryRaw<Array<{ count: number }>>(Prisma.sql`
        SELECT COUNT(*)::int AS "count"
        FROM "ProcurementGoodsReceipt"
        WHERE "purchaseOrderId" = ${id}
          AND "status" IN (
            'DRAFT'::"ProcurementGoodsReceiptStatus",
            'SUBMITTED'::"ProcurementGoodsReceiptStatus",
            'APPROVED'::"ProcurementGoodsReceiptStatus"
          )
      `);
      if (Number(openReceipts[0]?.count || 0) > 0) {
        throw new ConflictException(
          'Complete or cancel the pending Goods Receipt before closing this purchase order',
        );
      }

      const lines = await tx.$queryRaw<Array<any>>(Prisma.sql`
        SELECT *
        FROM "ProcurementPurchaseOrderLine"
        WHERE "purchaseOrderId" = ${id}
        ORDER BY "sortOrder", "id"
        FOR UPDATE
      `);

      let closedOutstandingQuantity = new Prisma.Decimal(0);
      let closedLineCount = 0;
      for (const line of lines) {
        const outstanding = Prisma.Decimal.max(
          new Prisma.Decimal(line.orderedQuantity || 0)
            .minus(new Prisma.Decimal(line.receivedQuantity || 0))
            .minus(new Prisma.Decimal(line.notSuppliedQuantity || 0)),
          new Prisma.Decimal(0),
        );
        if (outstanding.lte(0)) continue;
        closedOutstandingQuantity = closedOutstandingQuantity.plus(outstanding);
        closedLineCount += 1;
        await tx.$executeRaw(Prisma.sql`
          UPDATE "ProcurementPurchaseOrderLine"
          SET "notSuppliedQuantity" = COALESCE("notSuppliedQuantity", 0) + ${outstanding},
              "notSuppliedReason" = ${reason},
              "notSuppliedAt" = CURRENT_TIMESTAMP,
              "notSuppliedByUserId" = ${actor.userId},
              "updatedAt" = CURRENT_TIMESTAMP
          WHERE "id" = ${line.id}
            AND "purchaseOrderId" = ${id}
        `);
      }

      const rows = await tx.$queryRaw<Array<any>>(Prisma.sql`
        UPDATE "ProcurementPurchaseOrder"
        SET "status" = 'CLOSED'::"ProcurementPurchaseOrderStatus",
            "closedAt" = CURRENT_TIMESTAMP,
            "closedByUserId" = ${actor.userId},
            "decisionReason" = ${reason},
            "version" = "version" + 1,
            "updatedAt" = CURRENT_TIMESTAMP
        WHERE "id" = ${id}
          AND "businessId" = ${actor.businessId}
          AND "status"::text = ${before.status}
          AND "version" = ${dto.expectedVersion}
        RETURNING *
      `);
      if (!rows[0]) {
        throw new ConflictException('Purchase order changed; refresh and retry');
      }

      await this.audit(
        tx,
        actor.businessId,
        'PURCHASE_ORDER',
        id,
        'CLOSED',
        actor.userId,
        before,
        rows[0],
        reason,
        {
          closedOutstandingQuantity: closedOutstandingQuantity.toString(),
          closedOutstandingLineCount: closedLineCount,
          closureKind:
            closedOutstandingQuantity.gt(0)
              ? 'OUTSTANDING_REMAINDER_NOT_SUPPLIED'
              : 'FULLY_RECEIVED',
        },
      );
      return rows[0];
    });
  }

  async substitutePurchaseOrderSupplier(
    actor: ProcurementActor,
    id: string,
    dto: SubstituteProcurementPurchaseOrderSupplierDto,
  ) {
    const before = await this.b2bPoById(actor, id);
    await this.requireOutletPermission(actor, before.outletId, 'procurement.po.cancel');
    await this.requireOutletPermission(actor, before.outletId, 'procurement.po.create');

    if (!['APPROVED', 'ISSUED', 'PARTIALLY_RECEIVED'].includes(before.status)) {
      throw new ConflictException(
        'Supplier substitution is only available for an approved, issued, or partially received purchase order',
      );
    }
    if (before.version !== dto.expectedVersion) {
      throw new ConflictException('Purchase order changed; refresh and retry');
    }

    const reason = this.clean(dto.reason);
    if (!reason) {
      throw new BadRequestException('A reason is required when changing the supplier');
    }

    const actualSupplierId = this.clean(dto.actualSupplierId);
    if (!actualSupplierId) {
      throw new BadRequestException('Choose the supplier that will actually supply the remaining order');
    }
    if (actualSupplierId === before.supplierId) {
      throw new BadRequestException('The actual supplier must be different from the current purchase-order supplier');
    }

    const actualSupplier = await this.b2bVendorSupplier(actor, actualSupplierId);

    const replacementId = randomUUID();

    await this.prisma.$transaction(async (tx) => {
      const lockedRows = await tx.$queryRaw<Array<any>>(Prisma.sql`
        SELECT *
        FROM "ProcurementPurchaseOrder"
        WHERE "id" = ${id}
          AND "businessId" = ${actor.businessId}
        FOR UPDATE
      `);
      const current = lockedRows[0];
      if (!current) throw new NotFoundException('Purchase order not found');
      if (current.version !== dto.expectedVersion || current.status !== before.status) {
        throw new ConflictException('Purchase order changed; refresh and retry');
      }
      if (current.replacementPurchaseOrderId) {
        throw new ConflictException(
          'This purchase order already has a replacement supplier order',
        );
      }

      const activeReceipts = await tx.$queryRaw<Array<{ count: number }>>(Prisma.sql`
        SELECT COUNT(*)::int AS "count"
        FROM "ProcurementGoodsReceipt"
        WHERE "purchaseOrderId" = ${id}
          AND "status" IN (
            'DRAFT'::"ProcurementGoodsReceiptStatus",
            'SUBMITTED'::"ProcurementGoodsReceiptStatus",
            'APPROVED'::"ProcurementGoodsReceiptStatus"
          )
      `);
      if (Number(activeReceipts[0]?.count || 0) > 0) {
        throw new ConflictException(
          'Complete or cancel the pending Goods Receipt before changing the supplier',
        );
      }

      const postedReceipts = await tx.$queryRaw<Array<{ count: number }>>(Prisma.sql`
        SELECT COUNT(*)::int AS "count"
        FROM "ProcurementGoodsReceipt"
        WHERE "purchaseOrderId" = ${id}
          AND "status" IN (
            'POSTED'::"ProcurementGoodsReceiptStatus",
            'REVERSED'::"ProcurementGoodsReceiptStatus"
          )
      `);

      const lines = await tx.$queryRaw<Array<any>>(Prisma.sql`
        SELECT *
        FROM "ProcurementPurchaseOrderLine"
        WHERE "purchaseOrderId" = ${id}
        ORDER BY "sortOrder", "id"
        FOR UPDATE
      `);

      const replacementLines = lines
        .map((line) => {
          const ordered = new Prisma.Decimal(line.orderedQuantity || 0);
          const received = new Prisma.Decimal(line.receivedQuantity || 0);
          const previouslyNotSupplied = new Prisma.Decimal(line.notSuppliedQuantity || 0);
          const remaining = Prisma.Decimal.max(
            ordered.minus(received).minus(previouslyNotSupplied),
            new Prisma.Decimal(0),
          );
          return { line, remaining };
        })
        .filter((entry) => entry.remaining.gt(0));

      if (!replacementLines.length) {
        throw new ConflictException(
          'This purchase order has no remaining quantity to move to another supplier',
        );
      }

      const subtotal = replacementLines.reduce(
        (sum, entry) =>
          sum.plus(entry.remaining.mul(new Prisma.Decimal(entry.line.unitCost || 0))),
        new Prisma.Decimal(0),
      ).toDecimalPlaces(2);

      const originalSubtotal = new Prisma.Decimal(current.subtotal || 0);
      const carryRatio = originalSubtotal.gt(0)
        ? Prisma.Decimal.min(subtotal.div(originalSubtotal), new Prisma.Decimal(1))
        : new Prisma.Decimal(0);
      const discountAmount = new Prisma.Decimal(current.discountAmount || 0)
        .mul(carryRatio)
        .toDecimalPlaces(2);
      const taxAmount = new Prisma.Decimal(current.taxAmount || 0)
        .mul(carryRatio)
        .toDecimalPlaces(2);
      const totalAmount = subtotal.minus(discountAmount).plus(taxAmount).toDecimalPlaces(2);

      const now = new Date();
      const scopeKey = `${now.getUTCFullYear()}${String(
        now.getUTCMonth() + 1,
      ).padStart(2, '0')}`;
      const seq = await this.nextSequence(
        tx,
        actor.businessId,
        'PURCHASE_ORDER',
        scopeKey,
      );
      const replacementNumber = `PO-${scopeKey}-${String(seq).padStart(6, '0')}`;

      for (const entry of replacementLines) {
        await tx.$executeRaw(Prisma.sql`
          UPDATE "ProcurementPurchaseOrderLine"
          SET "notSuppliedQuantity" = COALESCE("notSuppliedQuantity", 0) + ${entry.remaining},
              "notSuppliedReason" = ${reason},
              "notSuppliedAt" = CURRENT_TIMESTAMP,
              "notSuppliedByUserId" = ${actor.userId},
              "updatedAt" = CURRENT_TIMESTAMP
          WHERE "id" = ${entry.line.id}
            AND "purchaseOrderId" = ${id}
        `);
      }

      const shouldClose =
        before.status === 'PARTIALLY_RECEIVED' ||
        Number(postedReceipts[0]?.count || 0) > 0 ||
        lines.some((line) => new Prisma.Decimal(line.receivedQuantity || 0).gt(0));
      const originalTerminalStatus = shouldClose ? 'CLOSED' : 'CANCELLED';

      const originalRows = await tx.$queryRaw<Array<any>>(Prisma.sql`
        UPDATE "ProcurementPurchaseOrder"
        SET "status" = ${originalTerminalStatus}::"ProcurementPurchaseOrderStatus",
            "replacementPurchaseOrderId" = ${replacementId},
            "supplierSubstitutionReason" = ${reason},
            "supplierSubstitutedAt" = CURRENT_TIMESTAMP,
            "supplierSubstitutedByUserId" = ${actor.userId},
            "decisionReason" = ${reason},
            "cancelledAt" = CASE WHEN ${originalTerminalStatus} = 'CANCELLED' THEN CURRENT_TIMESTAMP ELSE "cancelledAt" END,
            "cancelledByUserId" = CASE WHEN ${originalTerminalStatus} = 'CANCELLED' THEN ${actor.userId} ELSE "cancelledByUserId" END,
            "closedAt" = CASE WHEN ${originalTerminalStatus} = 'CLOSED' THEN CURRENT_TIMESTAMP ELSE "closedAt" END,
            "closedByUserId" = CASE WHEN ${originalTerminalStatus} = 'CLOSED' THEN ${actor.userId} ELSE "closedByUserId" END,
            "version" = "version" + 1,
            "updatedAt" = CURRENT_TIMESTAMP
        WHERE "id" = ${id}
          AND "businessId" = ${actor.businessId}
          AND "status"::text = ${before.status}
          AND "version" = ${dto.expectedVersion}
          AND "replacementPurchaseOrderId" IS NULL
        RETURNING *
      `);
      if (!originalRows[0]) {
        throw new ConflictException('Purchase order changed; refresh and retry');
      }

      const replacementNote = [
        this.clean(current.notes),
        `Supplier changed from ${before.supplierName} to ${actualSupplier.name}.`,
        `Reason: ${reason}`,
        `Replaces ${before.poNumber}.`,
      ]
        .filter(Boolean)
        .join(' ');

      await tx.$executeRaw(Prisma.sql`
        INSERT INTO "ProcurementPurchaseOrder"
          (
            "id","businessId","poNumber","purchaseRequestId","quotationId","supplierId",
            "outletId","status","orderDate","expectedDeliveryDate","currency",
            "subtotal","discountAmount","taxAmount","totalAmount","notes",
            "decisionReason","createdByUserId","replacesPurchaseOrderId",
            "supplierSubstitutionReason","supplierSubstitutedAt","supplierSubstitutedByUserId",
            "version","createdAt","updatedAt"
          )
        VALUES
          (
            ${replacementId},${actor.businessId},${replacementNumber},${current.purchaseRequestId},NULL,${actualSupplierId},
            ${current.outletId},'DRAFT'::"ProcurementPurchaseOrderStatus",CURRENT_TIMESTAMP,
            ${current.expectedDeliveryDate},${current.currency || 'NPR'},
            ${subtotal},${discountAmount},${taxAmount},${totalAmount},${replacementNote},
            NULL,${actor.userId},${id},
            ${reason},CURRENT_TIMESTAMP,${actor.userId},
            1,CURRENT_TIMESTAMP,CURRENT_TIMESTAMP
          )
      `);

      for (const [index, entry] of replacementLines.entries()) {
        await tx.$executeRaw(Prisma.sql`
          INSERT INTO "ProcurementPurchaseOrderLine"
            (
              "id","purchaseOrderId","purchaseRequestLineId","purchaseClass",
              "inventoryItemId","description","orderedQuantity","receivedQuantity",
              "notSuppliedQuantity","sourceUnitId","unitLabel","unitCost","lineTotal",
              "note","sortOrder","createdAt","updatedAt"
            )
          VALUES
            (
              ${randomUUID()},${replacementId},${entry.line.purchaseRequestLineId},
              ${entry.line.purchaseClass || (entry.line.inventoryItemId ? 'STOCK' : 'NON_STOCK_EXPENSE')},
              ${entry.line.inventoryItemId},${entry.line.description},${entry.remaining},0,0,
              ${entry.line.sourceUnitId},${entry.line.unitLabel},${entry.line.unitCost},
              ${entry.remaining.mul(new Prisma.Decimal(entry.line.unitCost || 0)).toDecimalPlaces(2)},
              ${entry.line.note},${index},CURRENT_TIMESTAMP,CURRENT_TIMESTAMP
            )
        `);
      }

      await this.audit(
        tx,
        actor.businessId,
        'PURCHASE_ORDER',
        id,
        'SUPPLIER_SUBSTITUTED',
        actor.userId,
        before,
        originalRows[0],
        reason,
        {
          expectedSupplierId: before.supplierId,
          expectedSupplierName: before.supplierName,
          actualSupplierId,
          actualSupplierName: actualSupplier.name,
          replacementPurchaseOrderId: replacementId,
          replacementPurchaseOrderNumber: replacementNumber,
          terminalStatus: originalTerminalStatus,
          remainingLineCount: replacementLines.length,
        },
      );

      await this.audit(
        tx,
        actor.businessId,
        'PURCHASE_ORDER',
        replacementId,
        'CREATED_FROM_SUPPLIER_SUBSTITUTION',
        actor.userId,
        null,
        {
          id: replacementId,
          poNumber: replacementNumber,
          supplierId: actualSupplierId,
          status: 'DRAFT',
          replacesPurchaseOrderId: id,
        },
        reason,
        {
          expectedSupplierId: before.supplierId,
          expectedSupplierName: before.supplierName,
          actualSupplierId,
          actualSupplierName: actualSupplier.name,
          originalPurchaseOrderId: id,
          originalPurchaseOrderNumber: before.poNumber,
          reviewRequired: true,
        },
      );
    });

    return this.getPurchaseOrder(actor, replacementId);
  }

  private async capitalAssetAcceptanceById(
    actor: ProcurementActor,
    id: string,
  ) {
    const rows =
      await this.prisma.$queryRaw<Array<any>>(Prisma.sql`
        SELECT
          a.*,
          po."poNumber",
          po."status"::text AS "purchaseOrderStatus"
        FROM "ProcurementCapitalAssetAcceptance" a
        JOIN "ProcurementPurchaseOrder" po
          ON po."id" = a."purchaseOrderId"
        WHERE a."businessId" = ${actor.businessId}
          AND a."id" = ${id}
        LIMIT 1
      `);

    if (!rows[0]) {
      throw new NotFoundException(
        'Capital-asset acceptance not found',
      );
    }

    return rows[0];
  }

  async listCapitalAssetAcceptances(
    actor: ProcurementActor,
    selectedOutletId?: string | null,
    status?: string | null,
  ) {
    const outletId =
      this.currentOutletId(actor, selectedOutletId);

    await this.requireOutletPermission(
      actor,
      outletId,
      'procurement.view',
    );

    const normalizedStatus =
      this.clean(status);

    return this.prisma.$queryRaw(Prisma.sql`
      SELECT
        a.*,
        po."poNumber",
        (
          SELECT COUNT(*)::int
          FROM "ProcurementCapitalAssetAcceptanceLine" l
          WHERE l."acceptanceId" = a."id"
        ) AS "lineCount"
      FROM "ProcurementCapitalAssetAcceptance" a
      JOIN "ProcurementPurchaseOrder" po
        ON po."id" = a."purchaseOrderId"
      WHERE a."businessId" = ${actor.businessId}
        AND (
          ${outletId}::text IS NULL OR
          a."outletId" = ${outletId}
        )
        AND (
          ${normalizedStatus}::text IS NULL OR
          a."status"::text = ${normalizedStatus}
        )
      ORDER BY
        a."createdAt" DESC,
        a."acceptanceNumber" DESC
      LIMIT 300
    `);
  }

  async getCapitalAssetAcceptance(
    actor: ProcurementActor,
    id: string,
  ) {
    const acceptance =
      await this.capitalAssetAcceptanceById(
        actor,
        id,
      );

    await this.requireOutletPermission(
      actor,
      acceptance.outletId,
      'procurement.view',
    );

    const lines =
      await this.prisma.$queryRaw<Array<any>>(Prisma.sql`
        SELECT
          l.*,
          pol."description",
          pol."purchaseClass",
          pol."orderedQuantity",
          pol."receivedQuantity",
          pol."notSuppliedQuantity"
        FROM "ProcurementCapitalAssetAcceptanceLine" l
        JOIN "ProcurementPurchaseOrderLine" pol
          ON pol."id" = l."purchaseOrderLineId"
        WHERE l."acceptanceId" = ${id}
        ORDER BY l."sortOrder", l."id"
      `);

    return {
      ...acceptance,
      lines,
    };
  }

  async createCapitalAssetAcceptance(
    actor: ProcurementActor,
    selectedOutletId:
      | string
      | null
      | undefined,
    dto: CreateProcurementCapitalAssetAcceptanceDto,
  ) {
    const po = await this.b2bPoById(
      actor,
      dto.purchaseOrderId,
    );

    if (
      po.status !== 'ISSUED' &&
      po.status !== 'PARTIALLY_RECEIVED'
    ) {
      throw new ConflictException(
        'Capital assets can only be accepted against an issued/open purchase order',
      );
    }

    const outletId =
      po.outletId ||
      this.clean(selectedOutletId);

    await this.requireOutletPermission(
      actor,
      outletId,
      'procurement.receipt.create',
    );

    const acceptanceDateRaw =
      this.clean(dto.acceptanceDate);
    const acceptanceDate =
      acceptanceDateRaw
        ? new Date(acceptanceDateRaw)
        : new Date();

    if (
      Number.isNaN(
        acceptanceDate.getTime(),
      )
    ) {
      throw new BadRequestException(
        'acceptanceDate is invalid',
      );
    }

    const id = randomUUID();

    await this.prisma.$transaction(
      async (tx) => {
        const seen = new Set<string>();

        const normalized:
          Array<{
            purchaseOrderLineId: string;
            acceptedQuantity: number;
            rejectedQuantity: number;
            rejectionReason: string | null;
            assetCategoryId: string | null;
            operationalLocationId:
              | string
              | null;
            note: string | null;
            description: string;
            sortOrder: number;
          }> = [];

        for (
          const [index, row]
          of dto.lines.entries()
        ) {
          if (
            seen.has(
              row.purchaseOrderLineId,
            )
          ) {
            throw new BadRequestException(
              'Capital-asset acceptance contains a duplicate PO line',
            );
          }

          seen.add(
            row.purchaseOrderLineId,
          );

          const locked =
            await tx.$queryRaw<
              Array<any>
            >(Prisma.sql`
              SELECT *
              FROM "ProcurementPurchaseOrderLine"
              WHERE "id" =
                    ${row.purchaseOrderLineId}
                AND "purchaseOrderId" =
                    ${po.id}
              FOR UPDATE
            `);

          const line = locked[0];

          if (!line) {
            throw new BadRequestException(
              'Capital-asset acceptance line does not belong to the purchase order',
            );
          }

          if (
            String(
              line.purchaseClass || '',
            ).toUpperCase() !==
              'CAPITAL_ASSET' ||
            line.inventoryItemId
          ) {
            throw new BadRequestException(
              `Only CAPITAL_ASSET non-stock lines can use capital-asset acceptance: ${line.description}`,
            );
          }

          const acceptedQuantity =
            Number(
              row.acceptedQuantity || 0,
            );
          const rejectedQuantity =
            Number(
              row.rejectedQuantity || 0,
            );

          if (
            !Number.isInteger(
              acceptedQuantity,
            ) ||
            !Number.isInteger(
              rejectedQuantity,
            ) ||
            acceptedQuantity < 0 ||
            rejectedQuantity < 0
          ) {
            throw new BadRequestException(
              `Capital-asset quantities must be non-negative whole numbers for ${line.description}`,
            );
          }

          if (
            acceptedQuantity === 0 &&
            rejectedQuantity === 0
          ) {
            throw new BadRequestException(
              `Enter an accepted or rejected quantity for ${line.description}`,
            );
          }

          const rejectionReason =
            this.clean(
              row.rejectionReason,
            )?.slice(0, 500) ||
            null;

          if (
            rejectedQuantity > 0 &&
            !rejectionReason
          ) {
            throw new BadRequestException(
              `A rejection reason is required for ${line.description}`,
            );
          }

          const effectiveOrdered =
            Prisma.Decimal.max(
              new Prisma.Decimal(
                line.orderedQuantity ||
                  0,
              ).minus(
                new Prisma.Decimal(
                  line.notSuppliedQuantity ||
                    0,
                ),
              ),
              new Prisma.Decimal(0),
            );

          const remaining =
            Prisma.Decimal.max(
              effectiveOrdered.minus(
                new Prisma.Decimal(
                  line.receivedQuantity ||
                    0,
                ),
              ),
              new Prisma.Decimal(0),
            );

          if (
            new Prisma.Decimal(
              acceptedQuantity,
            ).gt(remaining)
          ) {
            throw new ConflictException(
              `Accepted capital-asset quantity exceeds the remaining ordered quantity for ${line.description}`,
            );
          }

          normalized.push({
            purchaseOrderLineId:
              line.id,
            acceptedQuantity,
            rejectedQuantity,
            rejectionReason,
            assetCategoryId:
              this.clean(
                row.assetCategoryId,
              ),
            operationalLocationId:
              this.clean(
                row.operationalLocationId,
              ),
            note:
              this.clean(
                row.note,
              )?.slice(0, 1000) ||
              null,
            description:
              String(line.description),
            sortOrder: index,
          });
        }

        const scopeKey =
          `${acceptanceDate.getUTCFullYear()}${String(
            acceptanceDate.getUTCMonth() +
              1,
          ).padStart(2, '0')}`;

        const sequence =
          await this.nextSequence(
            tx,
            actor.businessId,
            'CAPITAL_ASSET_ACCEPTANCE',
            scopeKey,
          );

        const acceptanceNumber =
          `CAA-${scopeKey}-${String(
            sequence,
          ).padStart(6, '0')}`;

        await tx.$executeRaw(
          Prisma.sql`
            INSERT INTO "ProcurementCapitalAssetAcceptance"
              (
                "id","businessId",
                "acceptanceNumber",
                "purchaseOrderId",
                "outletId",
                "acceptanceDate",
                "supplierDeliveryNote",
                "notes","status",
                "assetsHandoffStatus",
                "createdByUserId",
                "version",
                "createdAt",
                "updatedAt"
              )
            VALUES
              (
                ${id},
                ${actor.businessId},
                ${acceptanceNumber},
                ${po.id},
                ${outletId},
                ${acceptanceDate},
                ${this.clean(
                  dto.supplierDeliveryNote,
                )},
                ${this.clean(
                  dto.notes,
                )},
                'DRAFT'::"ProcurementCapitalAssetAcceptanceStatus",
                'PENDING'::"ProcurementAssetsHandoffStatus",
                ${actor.userId},
                1,
                CURRENT_TIMESTAMP,
                CURRENT_TIMESTAMP
              )
          `,
        );

        for (
          const line
          of normalized
        ) {
          await tx.$executeRaw(
            Prisma.sql`
              INSERT INTO "ProcurementCapitalAssetAcceptanceLine"
                (
                  "id",
                  "acceptanceId",
                  "purchaseOrderLineId",
                  "acceptedQuantity",
                  "rejectedQuantity",
                  "rejectionReason",
                  "assetCategoryId",
                  "operationalLocationId",
                  "assetIntakeId",
                  "note","sortOrder",
                  "createdAt"
                )
              VALUES
                (
                  ${randomUUID()},
                  ${id},
                  ${line.purchaseOrderLineId},
                  ${line.acceptedQuantity},
                  ${line.rejectedQuantity},
                  ${line.rejectionReason},
                  ${line.assetCategoryId},
                  ${line.operationalLocationId},
                  NULL,
                  ${line.note},
                  ${line.sortOrder},
                  CURRENT_TIMESTAMP
                )
            `,
          );
        }

        await this.audit(
          tx,
          actor.businessId,
          'CAPITAL_ASSET_ACCEPTANCE',
          id,
          'CAPITAL_ASSET_ACCEPTANCE_CREATED',
          actor.userId,
          null,
          {
            acceptanceNumber,
            purchaseOrderId:
              po.id,
            lineCount:
              normalized.length,
            acceptedQuantity:
              normalized.reduce(
                (sum, row) =>
                  sum +
                  row.acceptedQuantity,
                0,
              ),
            rejectedQuantity:
              normalized.reduce(
                (sum, row) =>
                  sum +
                  row.rejectedQuantity,
                0,
              ),
          },
        );
      },
    );

    return this.getCapitalAssetAcceptance(
      actor,
      id,
    );
  }

  private async deliverCapitalAssetAcceptanceToAssets(
    actor: ProcurementActor,
    id: string,
  ) {
    const acceptance =
      await this.getCapitalAssetAcceptance(
        actor,
        id,
      );

    if (
      acceptance.status !==
      'POSTED'
    ) {
      throw new ConflictException(
        'Only a posted capital-asset acceptance can hand off to Assets',
      );
    }

    if (
      acceptance.assetsHandoffStatus ===
      'DELIVERED'
    ) {
      return acceptance;
    }

    const acceptedLines =
      (
        acceptance.lines as
          Array<any>
      ).filter(
        (line) =>
          Number(
            line.acceptedQuantity ||
              0,
          ) > 0,
      );

    if (
      acceptedLines.length === 0
    ) {
      await this.prisma.$executeRaw(
        Prisma.sql`
          UPDATE "ProcurementCapitalAssetAcceptance"
          SET "assetsHandoffStatus" =
                'DELIVERED'::"ProcurementAssetsHandoffStatus",
              "assetsHandoffFailure" =
                NULL,
              "updatedAt" =
                CURRENT_TIMESTAMP
          WHERE "id" = ${id}
            AND "businessId" =
                ${actor.businessId}
        `,
      );

      return this.getCapitalAssetAcceptance(
        actor,
        id,
      );
    }

    try {
      const result =
        await this.assetAcquisitionIntegration
          .acceptProcurementCapitalAssetAvailableForIntakeV1({
            schemaVersion: '1.0',
            eventType:
              'PROCUREMENT_CAPITAL_ASSET_AVAILABLE_FOR_INTAKE_V1',
            businessId:
              actor.businessId,
            outletId:
              acceptance.outletId ||
              null,
            acceptanceId:
              acceptance.id,
            acceptanceNumber:
              acceptance.acceptanceNumber,
            purchaseOrderId:
              acceptance.purchaseOrderId,
            purchaseOrderNumber:
              acceptance.poNumber ||
              null,
            postedAt:
              new Date(
                acceptance.postedAt,
              ).toISOString(),
            actorUserId:
              actor.userId,
            lines:
              acceptedLines.map(
                (line) => ({
                  acceptanceLineId:
                    String(line.id),
                  purchaseOrderLineId:
                    String(
                      line.purchaseOrderLineId,
                    ),
                  description:
                    String(
                      line.description,
                    ),
                  acceptedQuantity:
                    Number(
                      line.acceptedQuantity,
                    ),
                  assetCategoryId:
                    line.assetCategoryId ||
                    null,
                  operationalLocationId:
                    line.operationalLocationId ||
                    null,
                  note:
                    line.note ||
                    null,
                }),
              ),
          });

      await this.prisma.$transaction(
        async (tx) => {
          await tx.$executeRaw(
            Prisma.sql`
              UPDATE "ProcurementCapitalAssetAcceptance"
              SET "assetsHandoffStatus" =
                    ${result.status}::"ProcurementAssetsHandoffStatus",
                  "assetsHandoffFailure" =
                    NULL,
                  "updatedAt" =
                    CURRENT_TIMESTAMP
              WHERE "id" = ${id}
                AND "businessId" =
                    ${actor.businessId}
            `,
          );

          for (
            const intake
            of result.intakes
          ) {
            await tx.$executeRaw(
              Prisma.sql`
                UPDATE "ProcurementCapitalAssetAcceptanceLine"
                SET "assetIntakeId" =
                      ${intake.assetIntakeId}
                WHERE "id" =
                      ${intake.acceptanceLineId}
                  AND "acceptanceId" =
                      ${id}
              `,
            );
          }

          await this.audit(
            tx,
            actor.businessId,
            'CAPITAL_ASSET_ACCEPTANCE',
            id,
            result.status ===
              'DELIVERED'
              ? 'CAPITAL_ASSET_ASSETS_HANDOFF_DELIVERED'
              : 'CAPITAL_ASSET_ASSETS_HANDOFF_NOT_ENABLED',
            actor.userId,
            null,
            {
              assetsHandoffStatus:
                result.status,
              intakeCount:
                result.intakes.length,
              contract:
                'PROCUREMENT_CAPITAL_ASSET_AVAILABLE_FOR_INTAKE_V1',
            },
          );
        },
      );
    } catch (error) {
      const failure =
        error instanceof Error
          ? error.message
          : 'Assets handoff failed';

      await this.prisma.$transaction(
        async (tx) => {
          await tx.$executeRaw(
            Prisma.sql`
              UPDATE "ProcurementCapitalAssetAcceptance"
              SET "assetsHandoffStatus" =
                    'FAILED'::"ProcurementAssetsHandoffStatus",
                  "assetsHandoffFailure" =
                    ${failure.slice(0, 1000)},
                  "updatedAt" =
                    CURRENT_TIMESTAMP
              WHERE "id" = ${id}
                AND "businessId" =
                    ${actor.businessId}
            `,
          );

          await this.audit(
            tx,
            actor.businessId,
            'CAPITAL_ASSET_ACCEPTANCE',
            id,
            'CAPITAL_ASSET_ASSETS_HANDOFF_FAILED',
            actor.userId,
            null,
            {
              assetsHandoffStatus:
                'FAILED',
              failure:
                failure.slice(
                  0,
                  1000,
                ),
              contract:
                'PROCUREMENT_CAPITAL_ASSET_AVAILABLE_FOR_INTAKE_V1',
            },
          );
        },
      );
    }

    return this.getCapitalAssetAcceptance(
      actor,
      id,
    );
  }

  async postCapitalAssetAcceptance(
    actor: ProcurementActor,
    id: string,
    dto: ProcurementRequestActionDto,
  ) {
    const acceptance =
      await this.capitalAssetAcceptanceById(
        actor,
        id,
      );

    await this.requireOutletPermission(
      actor,
      acceptance.outletId,
      'procurement.receipt.post',
    );

    if (
      acceptance.version !==
      dto.expectedVersion
    ) {
      throw new ConflictException(
        'Capital-asset acceptance changed; refresh and retry',
      );
    }

    if (
      acceptance.status ===
      'POSTED'
    ) {
      return this.getCapitalAssetAcceptance(
        actor,
        id,
      );
    }

    if (
      acceptance.status !==
      'DRAFT'
    ) {
      throw new ConflictException(
        'Only a draft capital-asset acceptance can be posted',
      );
    }

    await this.prisma.$transaction(
      async (tx) => {
        const locked =
          await tx.$queryRaw<
            Array<any>
          >(Prisma.sql`
            SELECT *
            FROM "ProcurementCapitalAssetAcceptance"
            WHERE "id" = ${id}
              AND "businessId" =
                  ${actor.businessId}
            FOR UPDATE
          `);

        const current =
          locked[0];

        if (!current) {
          throw new NotFoundException(
            'Capital-asset acceptance not found',
          );
        }

        if (
          current.status !==
            'DRAFT' ||
          current.version !==
            dto.expectedVersion
        ) {
          throw new ConflictException(
            'Capital-asset acceptance changed; refresh and retry',
          );
        }

        const lines =
          await tx.$queryRaw<
            Array<any>
          >(Prisma.sql`
            SELECT
              l.*,
              pol."description",
              pol."purchaseClass",
              pol."inventoryItemId",
              pol."orderedQuantity",
              pol."receivedQuantity",
              pol."notSuppliedQuantity"
            FROM "ProcurementCapitalAssetAcceptanceLine" l
            JOIN "ProcurementPurchaseOrderLine" pol
              ON pol."id" =
                 l."purchaseOrderLineId"
            WHERE l."acceptanceId" =
                  ${id}
            ORDER BY
              l."sortOrder",
              l."id"
            FOR UPDATE OF pol
          `);

        for (
          const line
          of lines
        ) {
          if (
            String(
              line.purchaseClass ||
                '',
            ).toUpperCase() !==
              'CAPITAL_ASSET' ||
            line.inventoryItemId
          ) {
            throw new ConflictException(
              `PO line is no longer a valid capital-asset line: ${line.description}`,
            );
          }

          const acceptedQuantity =
            Number(
              line.acceptedQuantity ||
                0,
            );

          if (
            acceptedQuantity <= 0
          ) {
            continue;
          }

          const changed =
            await tx.$executeRaw(
              Prisma.sql`
                UPDATE "ProcurementPurchaseOrderLine"
                SET "receivedQuantity" =
                      "receivedQuantity" +
                      ${acceptedQuantity},
                    "updatedAt" =
                      CURRENT_TIMESTAMP
                WHERE "id" =
                      ${line.purchaseOrderLineId}
                  AND "purchaseOrderId" =
                      ${current.purchaseOrderId}
                  AND "receivedQuantity" +
                        ${acceptedQuantity}
                      <=
                      GREATEST(
                        "orderedQuantity" -
                          COALESCE(
                            "notSuppliedQuantity",
                            0
                          ),
                        0
                      )
              `,
            );

          if (
            Number(changed) !== 1
          ) {
            throw new ConflictException(
              `Capital-asset receiving quantity changed or exceeds the remaining ordered quantity for ${line.description}`,
            );
          }
        }

        const updated =
          await tx.$executeRaw(
            Prisma.sql`
              UPDATE "ProcurementCapitalAssetAcceptance"
              SET "status" =
                    'POSTED'::"ProcurementCapitalAssetAcceptanceStatus",
                  "assetsHandoffStatus" =
                    'PENDING'::"ProcurementAssetsHandoffStatus",
                  "assetsHandoffFailure" =
                    NULL,
                  "postedAt" =
                    CURRENT_TIMESTAMP,
                  "postedByUserId" =
                    ${actor.userId},
                  "version" =
                    "version" + 1,
                  "updatedAt" =
                    CURRENT_TIMESTAMP
              WHERE "id" = ${id}
                AND "businessId" =
                    ${actor.businessId}
                AND "version" =
                    ${dto.expectedVersion}
                AND "status" =
                    'DRAFT'::"ProcurementCapitalAssetAcceptanceStatus"
            `,
          );

        if (
          Number(updated) !== 1
        ) {
          throw new ConflictException(
            'Capital-asset acceptance changed; refresh and retry',
          );
        }

        const poStatus =
          await this.b2bRecalculatePoStatus(
            tx,
            current.purchaseOrderId,
          );

        await this.audit(
          tx,
          actor.businessId,
          'CAPITAL_ASSET_ACCEPTANCE',
          id,
          'CAPITAL_ASSET_ACCEPTANCE_POSTED',
          actor.userId,
          acceptance,
          {
            status: 'POSTED',
            purchaseOrderStatus:
              poStatus,
            assetsHandoffStatus:
              'PENDING',
          },
          dto.reason,
          {
            inventoryStockDocumentCreated:
              false,
            financePostingCreated:
              false,
            assetsContract:
              'PROCUREMENT_CAPITAL_ASSET_AVAILABLE_FOR_INTAKE_V1',
          },
        );
      },
    );

    await this.deliverCapitalAssetAcceptanceToAssets(
      actor,
      id,
    );

    return this.getCapitalAssetAcceptance(
      actor,
      id,
    );
  }

  async cancelCapitalAssetAcceptance(
    actor: ProcurementActor,
    id: string,
    dto: ProcurementRequestActionDto,
  ) {
    const acceptance =
      await this.capitalAssetAcceptanceById(
        actor,
        id,
      );

    await this.requireOutletPermission(
      actor,
      acceptance.outletId,
      'procurement.receipt.create',
    );

    const reason =
      this.clean(dto.reason);

    if (!reason) {
      throw new BadRequestException(
        'Cancellation reason is required',
      );
    }

    if (
      acceptance.version !==
      dto.expectedVersion
    ) {
      throw new ConflictException(
        'Capital-asset acceptance changed; refresh and retry',
      );
    }

    if (
      acceptance.status !==
      'DRAFT'
    ) {
      throw new ConflictException(
        'Only a draft capital-asset acceptance can be cancelled. Posted acceptance requires a controlled correction/reversal workflow.',
      );
    }

    await this.prisma.$transaction(
      async (tx) => {
        const changed =
          await tx.$executeRaw(
            Prisma.sql`
              UPDATE "ProcurementCapitalAssetAcceptance"
              SET "status" =
                    'CANCELLED'::"ProcurementCapitalAssetAcceptanceStatus",
                  "cancelledAt" =
                    CURRENT_TIMESTAMP,
                  "cancelledByUserId" =
                    ${actor.userId},
                  "cancelReason" =
                    ${reason},
                  "version" =
                    "version" + 1,
                  "updatedAt" =
                    CURRENT_TIMESTAMP
              WHERE "id" = ${id}
                AND "businessId" =
                    ${actor.businessId}
                AND "version" =
                    ${dto.expectedVersion}
                AND "status" =
                    'DRAFT'::"ProcurementCapitalAssetAcceptanceStatus"
            `,
          );

        if (
          Number(changed) !== 1
        ) {
          throw new ConflictException(
            'Capital-asset acceptance changed; refresh and retry',
          );
        }

        await this.audit(
          tx,
          actor.businessId,
          'CAPITAL_ASSET_ACCEPTANCE',
          id,
          'CAPITAL_ASSET_ACCEPTANCE_CANCELLED',
          actor.userId,
          acceptance,
          {
            status: 'CANCELLED',
          },
          reason,
        );
      },
    );

    return this.getCapitalAssetAcceptance(
      actor,
      id,
    );
  }

  async retryCapitalAssetAcceptanceAssetsHandoff(
    actor: ProcurementActor,
    id: string,
  ) {
    const acceptance =
      await this.capitalAssetAcceptanceById(
        actor,
        id,
      );

    await this.requireOutletPermission(
      actor,
      acceptance.outletId,
      'procurement.receipt.post',
    );

    if (
      acceptance.status !==
      'POSTED'
    ) {
      throw new ConflictException(
        'Only a posted capital-asset acceptance can retry the Assets handoff',
      );
    }

    return this.deliverCapitalAssetAcceptanceToAssets(
      actor,
      id,
    );
  }

  async listGoodsReceipts(
    actor: ProcurementActor,
    selectedOutletId?: string | null,
    status?: string | null,
    page?: string,
    pageSize?: string,
  ) {
    const outletId = this.currentOutletId(actor, selectedOutletId);
    await this.requireOutletPermission(actor, outletId, 'procurement.view');
    const normalizedStatus = this.clean(status);
    const paging = this.procurementListPage(page, pageSize, 300);
    const rows = await this.prisma.$queryRaw<Array<Record<string, unknown>>>(Prisma.sql`
      SELECT
        gr.*,
        po."poNumber",
        s."name" AS "supplierName",
        loc."name" AS "destinationLocationName",
        inv."documentNo" AS "inventoryDocumentNo",
        inv."status"::text AS "inventoryDocumentStatus",
        (gr."status"::text = 'SUBMITTED' AND gr."submittedByUserId" = ${actor.userId}) AS "approvalBlockedForCurrentUser",
        COALESCE((
          SELECT COUNT(*)
          FROM "ProcurementGoodsReceiptLine" gl
          WHERE gl."goodsReceiptId" = gr."id"
            AND gl."receivedQuantity" > 0
        ), 0)::int AS "acceptedLineCount",
        COALESCE((
          SELECT COUNT(*)
          FROM "ProcurementGoodsReceiptLine" gl
          WHERE gl."goodsReceiptId" = gr."id"
            AND gl."rejectedQuantity" > 0
        ), 0)::int AS "rejectedLineCount",
        COALESCE((
          SELECT SUM(gl."overReceiptQuantity")
          FROM "ProcurementGoodsReceiptLine" gl
          WHERE gl."goodsReceiptId" = gr."id"
        ), 0)::numeric AS "overReceiptQuantity",
        CASE
          WHEN gr."status"::text <> 'POSTED' THEN 'NOT_READY'
          WHEN EXISTS (
            SELECT 1 FROM "ProcurementSupplierBill" b
            WHERE b."businessId" = gr."businessId"
              AND b."purchaseOrderId" = gr."purchaseOrderId"
              AND b."status" NOT IN ('REJECTED'::"ProcurementSupplierBillStatus", 'CANCELLED'::"ProcurementSupplierBillStatus")
              AND COALESCE(b."goodsReceiptIds", '[]'::jsonb) ? gr."id"
          ) THEN 'BILL_LINKED'
          WHEN EXISTS (
            SELECT 1
            FROM "ProcurementSupplierBill" b
            WHERE b."businessId" = gr."businessId"
              AND b."purchaseOrderId" = gr."purchaseOrderId"
              AND b."status" NOT IN ('REJECTED'::"ProcurementSupplierBillStatus", 'CANCELLED'::"ProcurementSupplierBillStatus")
              AND b."goodsReceiptIds" IS NULL
          ) THEN 'LEGACY_BILL_LINK_UNKNOWN'
          ELSE 'BILL_PENDING'
        END AS "billingStatus"
      FROM "ProcurementGoodsReceipt" gr
      JOIN "ProcurementPurchaseOrder" po ON po."id" = gr."purchaseOrderId"
      LEFT JOIN "InventorySupplier" s ON s."id" = po."supplierId"
      JOIN "InventoryLocation" loc ON loc."id" = gr."destinationLocationId"
      LEFT JOIN "InventoryStockDocument" inv ON inv."id" = gr."inventoryDocumentId"
      WHERE gr."businessId" = ${actor.businessId}
        AND (${outletId}::text IS NULL OR gr."outletId" = ${outletId})
        AND (${normalizedStatus}::text IS NULL OR gr."status"::text = ${normalizedStatus})
      ORDER BY gr."createdAt" DESC, gr."receiptNumber" DESC
      LIMIT ${paging?.pageSize ?? 300}
      OFFSET ${paging?.offset ?? 0}
    `);
    if (!paging) return rows;
    const counted = await this.prisma.$queryRaw<Array<{ total: number }>>(Prisma.sql`
      SELECT COUNT(*)::int AS "total"
      FROM "ProcurementGoodsReceipt" gr
      WHERE gr."businessId" = ${actor.businessId}
        AND (${outletId}::text IS NULL OR gr."outletId" = ${outletId})
        AND (${normalizedStatus}::text IS NULL OR gr."status"::text = ${normalizedStatus})
    `);
    const total = Number(counted[0]?.total ?? 0);
    return { items: rows, page: paging.page, pageSize: paging.pageSize,
      total, hasMore: paging.offset + rows.length < total };

  }

  async getGoodsReceipt(actor: ProcurementActor, id: string) {
    const gr = await this.b2bReceiptById(actor, id);
    await this.requireOutletPermission(actor, gr.outletId, 'procurement.view');
    const headers = await this.prisma.$queryRaw<Array<any>>(Prisma.sql`
      SELECT
        gr.*,
        po."poNumber",
        po."supplierId",
        s."name" AS "supplierName",
        loc."name" AS "destinationLocationName",
        inv."documentNo" AS "inventoryDocumentNo",
        inv."status"::text AS "inventoryDocumentStatus",
        inv."version" AS "inventoryDocumentVersion"
      FROM "ProcurementGoodsReceipt" gr
      JOIN "ProcurementPurchaseOrder" po ON po."id" = gr."purchaseOrderId"
      LEFT JOIN "InventorySupplier" s ON s."id" = po."supplierId"
      JOIN "InventoryLocation" loc ON loc."id" = gr."destinationLocationId"
      LEFT JOIN "InventoryStockDocument" inv ON inv."id" = gr."inventoryDocumentId"
      WHERE gr."id" = ${id} AND gr."businessId" = ${actor.businessId}
      LIMIT 1
    `);
    const lines = await this.prisma.$queryRaw<Array<any>>(Prisma.sql`
      SELECT
        l.*,
        pol."description",
        pol."orderedQuantity",
        pol."receivedQuantity" AS "poReceivedQuantity",
        pol."sourceUnitId" AS "poSourceUnitId",
        pou."name" AS "poSourceUnitName",
        pou."value" AS "poSourceUnitSymbol",
        l."unitCost" AS "purchaseUnitCost",
        i."name" AS "inventoryItemName",
        i."batchTracking",
        i."expiryTracking",
        i."stockUnitId",
        u."name" AS "sourceUnitName",
        u."value" AS "sourceUnitSymbol",
        su."name" AS "stockUnitName",
        su."value" AS "stockUnitSymbol",
        lineLoc."name" AS "destinationLocationName"
      FROM "ProcurementGoodsReceiptLine" l
      JOIN "ProcurementPurchaseOrderLine" pol ON pol."id" = l."purchaseOrderLineId"
      JOIN "InventoryItem" i ON i."id" = l."inventoryItemId"
      LEFT JOIN "InventoryUnit" u ON u."id" = l."sourceUnitId"
      LEFT JOIN "InventoryUnit" pou ON pou."id" = pol."sourceUnitId"
      LEFT JOIN "InventoryUnit" su ON su."id" = i."stockUnitId"
      LEFT JOIN "InventoryLocation" lineLoc ON lineLoc."id" = l."destinationLocationId"
      WHERE l."goodsReceiptId" = ${id}
      ORDER BY l."sortOrder", l."id"
    `);
    return { ...(headers[0] || gr), lines };
  }

  async createGoodsReceipt(
    actor: ProcurementActor,
    selectedOutletId: string | null | undefined,
    dto: CreateProcurementGoodsReceiptDto,
  ) {
    const po = await this.b2bPoById(actor, dto.purchaseOrderId);
    if (!['ISSUED', 'PARTIALLY_RECEIVED', 'RECEIVED'].includes(po.status)) {
      throw new ConflictException(
        'Goods can only be received against an issued, open, or received purchase order',
      );
    }
    const outletId = po.outletId || this.clean(selectedOutletId);
    await this.requireOutletPermission(actor, outletId, 'procurement.receipt.create');
    const policy = await this.workflowPolicy(actor, outletId);
    const overReceiptTolerancePercent = new Prisma.Decimal(
      policy.overReceiptTolerancePercent,
    );

    const location = await this.prisma.inventoryLocation.findFirst({
      where: {
        id: dto.destinationLocationId,
        businessId: actor.businessId,
        isActive: true,
      },
      select: { id: true, outletId: true, scope: true },
    });
    if (!location) throw new NotFoundException('Destination inventory store not found');
    if (outletId) {
      if (location.scope !== 'OUTLET' || location.outletId !== outletId) {
        throw new ForbiddenException(
          'Goods for an outlet purchase order must be received into an active inventory location owned by that exact outlet',
        );
      }
    }

    const receiptDateRaw = this.clean(dto.receiptDate);
    const receiptDate = receiptDateRaw ? new Date(receiptDateRaw) : new Date();
    if (Number.isNaN(receiptDate.getTime())) {
      throw new BadRequestException('receiptDate is invalid');
    }

    const id = randomUUID();
    await this.prisma.$transaction(async (tx) => {
      const normalized: Array<any> = [];
      const commercialAcceptedInThisReceipt = new Map<string, Prisma.Decimal>();

      for (const [index, row] of dto.lines.entries()) {

        const locked = await tx.$queryRaw<Array<any>>(Prisma.sql`
          SELECT
            pol.*,
            i."batchTracking",
            i."expiryTracking",
            i."stockUnitId",
            su."name" AS "stockUnitName",
            su."value" AS "stockUnitSymbol"
          FROM "ProcurementPurchaseOrderLine" pol
          JOIN "InventoryItem" i ON i."id" = pol."inventoryItemId"
          LEFT JOIN "InventoryUnit" su ON su."id" = i."stockUnitId"
          WHERE pol."id" = ${row.purchaseOrderLineId}
            AND pol."purchaseOrderId" = ${po.id}
          FOR UPDATE OF pol
        `);
        const line = locked[0];
        if (!line) {
          throw new BadRequestException(
            'Goods receipt line does not belong to the purchase order',
          );
        }
        if (!line.inventoryItemId) {
          throw new BadRequestException(
            'Non-stock purchase-order lines cannot be received into inventory',
          );
        }

        const lineDestinationLocationId =
          this.clean(row.destinationLocationId) || location.id;
        const lineLocation = await tx.inventoryLocation.findFirst({
          where: {
            id: lineDestinationLocationId,
            businessId: actor.businessId,
            isActive: true,
          },
          select: { id: true, outletId: true, scope: true },
        });
        if (!lineLocation) {
          throw new NotFoundException(
            `Destination inventory store not found for ${line.description}`,
          );
        }
        if (
          outletId &&
          (lineLocation.scope !== 'OUTLET' ||
            lineLocation.outletId !== outletId)
        ) {
          throw new ForbiddenException(
            `Destination store for ${line.description} must belong to the exact receiving outlet`,
          );
        }

        const componentType = (
          this.clean(row.componentType) || 'PURCHASED'
        ).toUpperCase();
        const allowedComponentTypes = new Set([
          'PURCHASED',
          'FREE_PROMOTIONAL',
          'SUPPLIER_COMPENSATION',
          'REPLACEMENT',
          'SAMPLE',
          'EXTRA_SUPPLIED',
          'OTHER',
        ]);
        if (!allowedComponentTypes.has(componentType)) {
          throw new BadRequestException(
            `Unsupported receiving component type for ${line.description}`,
          );
        }
        const componentReason =
          this.clean(row.componentReason)?.slice(0, 500) || null;
        if (componentType === 'OTHER' && !componentReason) {
          throw new BadRequestException(
            `Describe the additional receiving reason for ${line.description}`,
          );
        }

        const stockUnitId = this.clean(line.stockUnitId);
        const sourceUnitId =
          this.clean(row.sourceUnitId) ||
          this.clean(line.sourceUnitId) ||
          stockUnitId;
        const poSourceUnitId = this.clean(line.sourceUnitId) || stockUnitId;
        if (!stockUnitId || !sourceUnitId || !poSourceUnitId) {
          throw new BadRequestException(
            `Inventory units are incomplete for ${line.description}`,
          );
        }

        const sourceUnit = await tx.inventoryUnit.findFirst({
          where: {
            id: sourceUnitId,
            businessId: actor.businessId,
            isActive: true,
          },
          select: { id: true, name: true, value: true },
        });
        if (!sourceUnit) {
          throw new BadRequestException(
            `Selected receiving unit is unavailable for ${line.description}`,
          );
        }

        const sourceToStockFactor = await this.b2bUnitFactorTx(
          tx,
          actor.businessId,
          line.inventoryItemId,
          sourceUnitId,
          stockUnitId,
        );
        const sourceToPoFactor = await this.b2bUnitFactorTx(
          tx,
          actor.businessId,
          line.inventoryItemId,
          sourceUnitId,
          poSourceUnitId,
        );

        const acceptedQuantity = new Prisma.Decimal(row.receivedQuantity || 0);
        const rejectedQuantity = new Prisma.Decimal(row.rejectedQuantity || 0);
        if (acceptedQuantity.lt(0) || rejectedQuantity.lt(0)) {
          throw new BadRequestException(
            'Accepted and rejected quantities cannot be negative',
          );
        }

        const orderedUnitCost = new Prisma.Decimal(line.unitCost || 0);
        const defaultComponentUnitCost =
          componentType === 'PURCHASED'
            ? orderedUnitCost.mul(sourceToPoFactor)
            : new Prisma.Decimal(0);
        const receiptUnitCost =
          row.unitCost === undefined || row.unitCost === null
            ? defaultComponentUnitCost
            : new Prisma.Decimal(row.unitCost);
        if (receiptUnitCost.lt(0)) {
          throw new BadRequestException(
            `Purchase rate cannot be negative for ${line.description}`,
          );
        }
        if (componentType !== 'PURCHASED' && !receiptUnitCost.isZero()) {
          throw new BadRequestException(
            `Free, compensation, replacement, sample and other non-billable quantities must use a zero purchase rate for ${line.description}`,
          );
        }
        if (
          componentType === 'PURCHASED' &&
          acceptedQuantity.gt(0) &&
          receiptUnitCost.lte(0)
        ) {
          throw new BadRequestException(
            `Enter the purchase rate for accepted purchased stock on ${line.description}`,
          );
        }

        const deliveredQuantity = acceptedQuantity.plus(rejectedQuantity);
        if (deliveredQuantity.lte(0)) {
          throw new BadRequestException(
            `Enter an accepted or rejected quantity for ${line.description}`,
          );
        }

        const rejectionReason =
          this.clean(row.rejectionReason)?.slice(0, 500) || null;
        if (rejectedQuantity.gt(0) && !rejectionReason) {
          throw new BadRequestException(
            `A rejection reason is required for rejected quantity on ${line.description}`,
          );
        }

        const stockQuantitySnapshot = acceptedQuantity
          .mul(sourceToStockFactor)
          .toDecimalPlaces(6);
        const commercialQuantityEquivalent =
          componentType === 'PURCHASED'
            ? acceptedQuantity.mul(sourceToPoFactor).toDecimalPlaces(6)
            : new Prisma.Decimal(0);
        const stockUnitCostSnapshot = sourceToStockFactor.gt(0)
          ? receiptUnitCost.div(sourceToStockFactor).toDecimalPlaces(6)
          : new Prisma.Decimal(0);

        const planned = await tx.$queryRaw<
          Array<{ acceptedQuantity: Prisma.Decimal }>
        >(Prisma.sql`
          SELECT COALESCE(
            SUM(gl."commercialQuantityEquivalent"),
            0
          )::numeric AS "acceptedQuantity"
          FROM "ProcurementGoodsReceiptLine" gl
          JOIN "ProcurementGoodsReceipt" gr ON gr."id" = gl."goodsReceiptId"
          WHERE gl."purchaseOrderLineId" = ${line.id}
            AND gr."status" IN (
              'SUBMITTED'::"ProcurementGoodsReceiptStatus",
              'APPROVED'::"ProcurementGoodsReceiptStatus"
            )
        `);
        const effectiveOrderedQuantity = Prisma.Decimal.max(
          new Prisma.Decimal(line.orderedQuantity || 0).minus(
            new Prisma.Decimal(line.notSuppliedQuantity || 0),
          ),
          new Prisma.Decimal(0),
        );
        const currentReceiptCommercialQuantity =
          commercialAcceptedInThisReceipt.get(line.id) ||
          new Prisma.Decimal(0);
        const acceptedBeforeThisComponent = new Prisma.Decimal(
          line.receivedQuantity || 0,
        )
          .plus(new Prisma.Decimal(planned[0]?.acceptedQuantity || 0))
          .plus(currentReceiptCommercialQuantity);
        const acceptedAfterThisComponent = acceptedBeforeThisComponent.plus(
          commercialQuantityEquivalent,
        );
        const maximumAcceptedQuantity = effectiveOrderedQuantity.mul(
          new Prisma.Decimal(1).plus(
            overReceiptTolerancePercent.div(new Prisma.Decimal(100)),
          ),
        );
        if (acceptedAfterThisComponent.gt(maximumAcceptedQuantity)) {
          throw new BadRequestException(
            `Purchased quantity exceeds the ${policy.overReceiptTolerancePercent}% receiving tolerance for ${line.description}`,
          );
        }

        const previousOverReceiptQuantity = Prisma.Decimal.max(
          acceptedBeforeThisComponent.minus(effectiveOrderedQuantity),
          new Prisma.Decimal(0),
        );
        const totalOverReceiptQuantity = Prisma.Decimal.max(
          acceptedAfterThisComponent.minus(effectiveOrderedQuantity),
          new Prisma.Decimal(0),
        );
        const overReceiptQuantity = Prisma.Decimal.max(
          totalOverReceiptQuantity.minus(previousOverReceiptQuantity),
          new Prisma.Decimal(0),
        );
        const overReceiptReason =
          this.clean(dto.notes)?.slice(0, 500) || null;
        if (overReceiptQuantity.gt(0) && !overReceiptReason) {
          throw new BadRequestException(
            `Receiving notes are required when purchased quantity for ${line.description} is accepted above the ordered quantity`,
          );
        }

        commercialAcceptedInThisReceipt.set(
          line.id,
          currentReceiptCommercialQuantity.plus(
            commercialQuantityEquivalent,
          ),
        );

        const expiryRaw = this.clean(row.expiryDate);
        const expiry = expiryRaw ? new Date(expiryRaw) : null;
        if (expiry && Number.isNaN(expiry.getTime())) {
          throw new BadRequestException('expiryDate is invalid');
        }
        normalized.push({
          line,
          sourceUnitId,
          componentType,
          componentReason,
          commercialQuantityEquivalent,
          conversionFactorSnapshot: sourceToStockFactor,
          stockQuantitySnapshot,
          stockUnitIdSnapshot: stockUnitId,
          stockUnitCostSnapshot,
          sourceUnitLabelSnapshot:
            sourceUnit.name || sourceUnit.value || null,
          stockUnitLabelSnapshot:
            line.stockUnitName || line.stockUnitSymbol || null,
          unitCost: receiptUnitCost,
          destinationLocationId: lineDestinationLocationId,
          acceptedQuantity,
          rejectedQuantity,
          rejectionReason: rejectionReason || null,
          overReceiptQuantity,
          overReceiptTolerancePercent,
          overReceiptReason,
          batchNo: this.clean(row.batchNo),
          expiry,
          note: this.clean(row.note),
          sortOrder: index,
        });
      }

      const now = new Date();
      const scopeKey = `${now.getUTCFullYear()}${String(
        now.getUTCMonth() + 1,
      ).padStart(2, '0')}`;
      const seq = await this.nextSequence(
        tx,
        actor.businessId,
        'GOODS_RECEIPT',
        scopeKey,
      );
      const receiptNumber = `GRN-${scopeKey}-${String(seq).padStart(6, '0')}`;

      await tx.$executeRaw(Prisma.sql`
        INSERT INTO "ProcurementGoodsReceipt"
          (
            "id","businessId","receiptNumber","purchaseOrderId",
            "inventoryDocumentId","destinationLocationId","outletId","status",
            "receiptDate","supplierDeliveryNote","notes","createdByUserId",
            "version","createdAt","updatedAt"
          )
        VALUES
          (
            ${id},${actor.businessId},${receiptNumber},${po.id},NULL,
            ${location.id},${outletId},'DRAFT'::"ProcurementGoodsReceiptStatus",
            ${receiptDate},${this.clean(dto.supplierDeliveryNote)},
            ${this.clean(dto.notes)},${actor.userId},1,CURRENT_TIMESTAMP,CURRENT_TIMESTAMP
          )
      `);

      for (const line of normalized) {
        await tx.$executeRaw(Prisma.sql`
          INSERT INTO "ProcurementGoodsReceiptLine"
            (
              "id","goodsReceiptId","purchaseOrderLineId","inventoryItemId",
              "destinationLocationId",
              "receivedQuantity","rejectedQuantity","rejectionReason",
              "overReceiptQuantity","overReceiptTolerancePercent","overReceiptReason",
              "sourceUnitId","componentType","componentReason",
              "commercialQuantityEquivalent","conversionFactorSnapshot",
              "stockQuantitySnapshot","stockUnitIdSnapshot","stockUnitCostSnapshot",
              "sourceUnitLabelSnapshot","stockUnitLabelSnapshot",
              "unitCost","batchNo","expiryDate","note",
              "sortOrder","createdAt"
            )
          VALUES
            (
              ${randomUUID()},${id},${line.line.id},${line.line.inventoryItemId},
              ${line.destinationLocationId},
              ${line.acceptedQuantity},${line.rejectedQuantity},${line.rejectionReason},
              ${line.overReceiptQuantity},${line.overReceiptTolerancePercent},${line.overReceiptReason},
              ${line.sourceUnitId},${line.componentType},${line.componentReason},
              ${line.commercialQuantityEquivalent},${line.conversionFactorSnapshot},
              ${line.stockQuantitySnapshot},${line.stockUnitIdSnapshot},${line.stockUnitCostSnapshot},
              ${line.sourceUnitLabelSnapshot},${line.stockUnitLabelSnapshot},
              ${line.unitCost},${line.batchNo},
              ${line.expiry},${line.note},${line.sortOrder},CURRENT_TIMESTAMP
            )
        `);
      }

      const acceptedTotal = normalized.reduce(
        (sum, line) => sum.plus(line.acceptedQuantity),
        new Prisma.Decimal(0),
      );
      const rejectedTotal = normalized.reduce(
        (sum, line) => sum.plus(line.rejectedQuantity),
        new Prisma.Decimal(0),
      );
      const overReceiptTotal = normalized.reduce(
        (sum, line) => sum.plus(line.overReceiptQuantity),
        new Prisma.Decimal(0),
      );
      await this.audit(
        tx,
        actor.businessId,
        'GOODS_RECEIPT',
        id,
        'CREATED',
        actor.userId,
        null,
        {
          receiptNumber,
          purchaseOrderId: po.id,
          destinationLocationId: location.id,
          lineDestinationLocationIds: Array.from(
            new Set(normalized.map((line) => line.destinationLocationId)),
          ),
          acceptedQuantity: acceptedTotal.toString(),
          rejectedQuantity: rejectedTotal.toString(),
          overReceiptQuantity: overReceiptTotal.toString(),
          overReceiptTolerancePercent: policy.overReceiptTolerancePercent,
        },
        null,
        { lineCount: normalized.length },
      );
    });

    try {
      return await this.initializeGoodsReceipt(actor, id);
    } catch (error) {
      const message =
        error instanceof Error
          ? error.message
          : 'Inventory receipt draft initialization failed';
      await this.prisma.$executeRaw(Prisma.sql`
        UPDATE "ProcurementGoodsReceipt"
        SET "initializationError" = ${message.slice(0, 1000)},
            "updatedAt" = CURRENT_TIMESTAMP
        WHERE "id" = ${id} AND "businessId" = ${actor.businessId}
      `);
      throw new ConflictException({
        code: 'PROCUREMENT_GRN_INVENTORY_INIT_FAILED',
        message:
          'Goods receipt was saved but its Inventory draft could not be initialized. Retry the Inventory link action.',
        receiptId: id,
        detail: message,
      });
    }
  }

  async createQuickPurchaseAndReceive(
    actor: ProcurementActor,
    selectedOutletId: string | null | undefined,
    dto: CreateQuickProcurementPurchaseAndReceiveDto,
  ) {
    const outletId = this.currentOutletId(actor, selectedOutletId);
    await this.requireOutletPermission(actor, outletId, 'procurement.po.create');
    await this.requireOutletPermission(actor, outletId, 'procurement.receipt.create');

    if (dto.lines.some((line) => line.lineType !== 'INVENTORY_ITEM')) {
      throw new BadRequestException(
        'Buy & Receive Now is for Inventory items. Use Order for Delivery for service or non-stock purchases.',
      );
    }

    for (const [index, line] of dto.lines.entries()) {
      const purchaseRate = new Prisma.Decimal(line.unitCost || 0);
      if (!purchaseRate.gt(0)) {
        throw new BadRequestException(
          `Line ${index + 1}: purchase rate is required before goods can be received into stock`,
        );
      }
    }

    const estimatedSubtotal = dto.lines.reduce(
      (sum, line) =>
        sum.plus(
          new Prisma.Decimal(line.orderedQuantity || 0).mul(
            new Prisma.Decimal(line.unitCost || 0),
          ),
        ),
      new Prisma.Decimal(0),
    );
    const estimatedTotal = estimatedSubtotal
      .minus(new Prisma.Decimal(dto.discountAmount || 0))
      .plus(new Prisma.Decimal(dto.taxAmount || 0))
      .toDecimalPlaces(2);

    const workflowPolicy = await this.workflowPolicy(actor, outletId);
    const canApprovePo = await this.staffPermission.can(
      actor,
      'procurement.po.approve',
      actor.businessId,
      outletId,
    );
    const canIssuePo = await this.staffPermission.can(
      actor,
      'procurement.po.issue',
      actor.businessId,
      outletId,
    );
    const canPostReceipt = await this.staffPermission.can(
      actor,
      'procurement.receipt.post',
      actor.businessId,
      outletId,
    );
    const directPurchase =
      this.directPurchaseAllowed(workflowPolicy, estimatedTotal) &&
      canApprovePo &&
      canIssuePo &&
      canPostReceipt;

    const receiptDateRaw = this.clean(dto.receiptDate);
    const effectiveDate = receiptDateRaw
      ? new Date(receiptDateRaw)
      : new Date();
    if (Number.isNaN(effectiveDate.getTime())) {
      throw new BadRequestException('receiptDate is invalid');
    }

    const po = await this.createQuickPurchaseOrder(actor, outletId, {
      ...dto,
      expectedDeliveryDate:
        this.clean(dto.expectedDeliveryDate) ||
        effectiveDate.toISOString().slice(0, 10),
      issueImmediately: directPurchase,
    });

    if (!directPurchase) {
      return {
        purchaseOrder: po,
        goodsReceipt: null,
        completion: 'APPROVAL_REQUIRED',
        approvalRequired: true,
        message:
          'Purchase saved. Approval is required before these goods can be received into stock.',
        workflowPolicy,
      };
    }

    const detail = await this.getPurchaseOrder(actor, String((po as any).id));
    const poLines = Array.isArray((detail as any).lines)
      ? ((detail as any).lines as Array<any>)
      : [];
    const stockLines = poLines.filter((line) => Boolean(line.inventoryItemId));
    if (!stockLines.length) {
      throw new ConflictException(
        'Quick purchase order was created but has no Inventory lines to receive.',
      );
    }

    const receiptResult = await this.recordGoodsReceipt(
      actor,
      outletId,
      {
        purchaseOrderId: String((po as any).id),
        destinationLocationId: dto.destinationLocationId,
        receiptDate: effectiveDate.toISOString(),
        supplierDeliveryNote: this.clean(dto.supplierDeliveryNote) || undefined,
        notes: this.clean(dto.notes) || undefined,
        lines: stockLines.map((line) => ({
          purchaseOrderLineId: String(line.id),
          receivedQuantity: Number(line.orderedQuantity || 0),
          rejectedQuantity: 0,
          note: 'Buy & Receive Now',
        })),
      },
    );

    return {
      purchaseOrder: await this.getPurchaseOrder(actor, String((po as any).id)),
      goodsReceipt: (receiptResult as any).receipt,
      completion: (receiptResult as any).completion,
      approvalRequired: Boolean((receiptResult as any).approvalRequired),
      message:
        (receiptResult as any).completion === 'POSTED'
          ? 'Purchase received and Inventory updated.'
          : 'Purchase recorded and sent for approval.',
      workflowPolicy,
    };
  }

  async recordGoodsReceipt(
    actor: ProcurementActor,
    selectedOutletId: string | null | undefined,
    dto: CreateProcurementGoodsReceiptDto,
  ) {
    const created = await this.createGoodsReceipt(actor, selectedOutletId, dto);
    const gr = await this.b2bReceiptById(actor, String((created as any).id));
    await this.b2bPoById(actor, gr.purchaseOrderId);
    const policy = await this.workflowPolicy(actor, gr.outletId);

    const receiptMetrics = await this.prisma.$queryRaw<
      Array<{
        rejectedQuantity: Prisma.Decimal;
        overReceiptQuantity: Prisma.Decimal;
        receiptValue: Prisma.Decimal;
      }>
    >(Prisma.sql`
      SELECT
        COALESCE(SUM(gl."rejectedQuantity"), 0)::numeric AS "rejectedQuantity",
        COALESCE(SUM(gl."overReceiptQuantity"), 0)::numeric AS "overReceiptQuantity",
        COALESCE(SUM(gl."receivedQuantity" * gl."unitCost"), 0)::numeric AS "receiptValue"
      FROM "ProcurementGoodsReceiptLine" gl
      JOIN "ProcurementPurchaseOrderLine" pol
        ON pol."id" = gl."purchaseOrderLineId"
      WHERE gl."goodsReceiptId" = ${gr.id}
    `);
    const rejectedQuantity = new Prisma.Decimal(
      receiptMetrics[0]?.rejectedQuantity || 0,
    );
    const overReceiptQuantity = new Prisma.Decimal(
      receiptMetrics[0]?.overReceiptQuantity || 0,
    );
    const receiptValue = new Prisma.Decimal(
      receiptMetrics[0]?.receiptValue || 0,
    ).toDecimalPlaces(2);

    const canPost = await this.staffPermission.can(
      actor,
      'procurement.receipt.post',
      actor.businessId,
      gr.outletId,
    );
    const direct =
      canPost &&
      this.directReceiptAllowed(
        policy,
        receiptValue,
        rejectedQuantity,
        overReceiptQuantity,
      );

    if (direct) {
      const posted = await this.postRoutineGoodsReceipt(
        actor,
        gr.id,
        gr.version,
        'Routine receipt confirmed',
      );
      return {
        receipt: posted,
        completion: 'POSTED',
        approvalRequired: false,
        policy,
      };
    }

    const submitted = await this.submitGoodsReceipt(actor, gr.id, {
      expectedVersion: gr.version,
      reason: 'Receipt recorded and sent for approval',
    });
    return {
      receipt: await this.getGoodsReceipt(actor, gr.id),
      transition: submitted,
      completion: 'SUBMITTED',
      approvalRequired: true,
      policy,
    };
  }

  private async postRoutineGoodsReceipt(
    actor: ProcurementActor,
    id: string,
    expectedVersion: number,
    reason?: string,
  ) {
    const gr = await this.b2bReceiptById(actor, id);
    await this.requireOutletPermission(
      actor,
      gr.outletId,
      'procurement.receipt.post',
    );
    if (gr.version !== expectedVersion) {
      throw new ConflictException('Goods receipt changed; refresh and retry');
    }
    if (gr.status === 'POSTED') return this.getGoodsReceipt(actor, id);
    if (gr.status !== 'DRAFT') {
      throw new ConflictException(
        'Routine direct posting is only available for a newly recorded receipt.',
      );
    }

    await this.b2bPoById(actor, gr.purchaseOrderId);
    const policy = await this.workflowPolicy(actor, gr.outletId);
    const receiptMetrics = await this.prisma.$queryRaw<
      Array<{
        rejectedQuantity: Prisma.Decimal;
        overReceiptQuantity: Prisma.Decimal;
        receiptValue: Prisma.Decimal;
      }>
    >(Prisma.sql`
      SELECT
        COALESCE(SUM(gl."rejectedQuantity"), 0)::numeric AS "rejectedQuantity",
        COALESCE(SUM(gl."overReceiptQuantity"), 0)::numeric AS "overReceiptQuantity",
        COALESCE(SUM(gl."receivedQuantity" * gl."unitCost"), 0)::numeric AS "receiptValue"
      FROM "ProcurementGoodsReceiptLine" gl
      JOIN "ProcurementPurchaseOrderLine" pol
        ON pol."id" = gl."purchaseOrderLineId"
      WHERE gl."goodsReceiptId" = ${id}
    `);
    const rejectedQuantity = new Prisma.Decimal(
      receiptMetrics[0]?.rejectedQuantity || 0,
    );
    const overReceiptQuantity = new Prisma.Decimal(
      receiptMetrics[0]?.overReceiptQuantity || 0,
    );
    const receiptValue = new Prisma.Decimal(
      receiptMetrics[0]?.receiptValue || 0,
    ).toDecimalPlaces(2);
    if (
      !this.directReceiptAllowed(
        policy,
        receiptValue,
        rejectedQuantity,
        overReceiptQuantity,
      )
    ) {
      throw new ConflictException({
        code: 'PROCUREMENT_RECEIPT_APPROVAL_REQUIRED',
        message:
          'This receipt requires independent approval under the current Procurement workflow policy.',
        workflowMode: policy.mode,
        directReceiptLimit: policy.directReceiptLimit,
      });
    }

    const postedReceipt = await this.prisma.$transaction(async (tx) => {
      const locked = await tx.$queryRaw<Array<any>>(Prisma.sql`
        SELECT *
        FROM "ProcurementGoodsReceipt"
        WHERE "id" = ${id} AND "businessId" = ${actor.businessId}
        FOR UPDATE
      `);
      const current = locked[0];
      if (!current) throw new NotFoundException('Goods receipt not found');
      if (current.status === 'POSTED') return current;
      if (
        current.status !== 'DRAFT' ||
        Number(current.version) !== expectedVersion
      ) {
        throw new ConflictException('Goods receipt changed; refresh and retry');
      }

      const lines = await tx.$queryRaw<Array<any>>(Prisma.sql`
        SELECT *
        FROM "ProcurementGoodsReceiptLine"
        WHERE "goodsReceiptId" = ${id}
        ORDER BY "sortOrder", "id"
      `);
      const acceptedLines = lines.filter((line) =>
        new Prisma.Decimal(line.receivedQuantity || 0).gt(0),
      );

      let inventoryDocument: any = null;
      if (acceptedLines.length) {
        if (!current.inventoryDocumentId) {
          throw new ConflictException(
            'Goods receipt has accepted stock but no linked Inventory document',
          );
        }
        const inventoryCurrent = await tx.inventoryStockDocument.findFirst({
          where: {
            id: current.inventoryDocumentId,
            businessId: actor.businessId,
          },
          select: { id: true, version: true, status: true },
        });
        if (!inventoryCurrent) {
          throw new ConflictException(
            'Linked Inventory receipt document was not found',
          );
        }
        inventoryDocument =
          await this.inventoryAuthority.postRoutineProcurementReceiptDocumentTx(
            tx,
            actor.businessId,
            current.inventoryDocumentId,
            {
              version: inventoryCurrent.version,
              reason: this.clean(reason) || 'Routine Procurement receipt',
            },
            { userId: actor.userId, role: actor.role },
          );
      }

      for (const line of acceptedLines) {
        const changed = await tx.$executeRaw(Prisma.sql`
          UPDATE "ProcurementPurchaseOrderLine"
          SET "receivedQuantity" = "receivedQuantity" + ${line.commercialQuantityEquivalent || 0},
              "updatedAt" = CURRENT_TIMESTAMP
          WHERE "id" = ${line.purchaseOrderLineId}
            AND "purchaseOrderId" = ${current.purchaseOrderId}
            AND "receivedQuantity" + ${line.commercialQuantityEquivalent || 0} <=
              GREATEST("orderedQuantity" - COALESCE("notSuppliedQuantity", 0), 0) *
              (
                1 +
                COALESCE(${line.overReceiptTolerancePercent}, 0) / 100
              )
        `);
        if (Number(changed) !== 1) {
          throw new ConflictException(
            'PO receiving quantity changed or the allowed receiving tolerance was exceeded; reconciliation is required before posting this receipt',
          );
        }
      }

      const rows = await tx.$queryRaw<Array<any>>(Prisma.sql`
        UPDATE "ProcurementGoodsReceipt"
        SET "status" = 'POSTED'::"ProcurementGoodsReceiptStatus",
            "submittedAt" = CURRENT_TIMESTAMP,
            "submittedByUserId" = ${actor.userId},
            "approvedAt" = CURRENT_TIMESTAMP,
            "approvedByUserId" = ${actor.userId},
            "postedAt" = CURRENT_TIMESTAMP,
            "postedByUserId" = ${actor.userId},
            "version" = "version" + 1,
            "updatedAt" = CURRENT_TIMESTAMP
        WHERE "id" = ${id}
          AND "businessId" = ${actor.businessId}
          AND "status" = 'DRAFT'::"ProcurementGoodsReceiptStatus"
          AND "version" = ${expectedVersion}
        RETURNING *
      `);
      if (!rows[0]) {
        throw new ConflictException('Goods receipt changed; refresh and retry');
      }

      const poStatus = await this.b2bRecalculatePoStatus(
        tx,
        current.purchaseOrderId,
      );
      await this.audit(
        tx,
        actor.businessId,
        'GOODS_RECEIPT',
        id,
        'ROUTINE_DIRECT_POSTED',
        actor.userId,
        gr,
        rows[0],
        this.clean(reason),
        {
          inventoryDocumentId: current.inventoryDocumentId,
          inventoryDocumentNo: inventoryDocument?.documentNo || null,
          purchaseOrderStatus: poStatus,
          workflowMode: policy.mode,
          independentApprovalBypassedByPolicy: true,
          rejectedQuantity: rejectedQuantity.toString(),
          overReceiptQuantity: overReceiptQuantity.toString(),
          receiptValue: receiptValue.toString(),
        },
      );
      return rows[0];
    });

    // C-W2-B3 immediate GRNI Finance handoff. Durable outbox was created
    // inside the Inventory transaction; Finance consumption happens only
    // after the operational transaction has committed.
    if (postedReceipt?.inventoryDocumentId) {
      await this.financeBridge.captureInventoryStockDocumentHandoff(
        actor.businessId,
        String(postedReceipt.inventoryDocumentId),
        { actorUserId: actor.userId, reason: "Post routine Goods Receipt GRNI handoff to canonical Finance" },
      );
    }
    return postedReceipt;
  }

  async approveAndPostGoodsReceipt(
    actor: ProcurementActor,
    id: string,
    dto: ProcurementRequestActionDto,
  ) {
    let gr = await this.b2bReceiptById(actor, id);
    await this.requireOutletPermission(
      actor,
      gr.outletId,
      'procurement.receipt.approve',
    );
    await this.requireOutletPermission(
      actor,
      gr.outletId,
      'procurement.receipt.post',
    );

    // Retry-safe combined workflow:
    // - SUBMITTED: approve, then post.
    // - APPROVED: continue posting after a prior partial approve/post attempt.
    // - POSTED: idempotently return the current receipt.
    // Receipt content is immutable once approved, so continuing from APPROVED
    // preserves concurrency safety without re-running the approval transition.
    if (gr.status === 'POSTED') {
      return this.getGoodsReceipt(actor, id);
    }

    if (gr.status === 'SUBMITTED') {
      if (gr.version !== dto.expectedVersion) {
        throw new ConflictException('Goods receipt changed; refresh and retry');
      }
      await this.approveGoodsReceipt(actor, id, {
        expectedVersion: gr.version,
        reason: dto.reason,
      });
      gr = await this.b2bReceiptById(actor, id);
    } else if (gr.status !== 'APPROVED') {
      throw new ConflictException(
        'Only submitted or approved goods receipts can be approved and posted',
      );
    }

    return this.postGoodsReceipt(actor, id, {
      expectedVersion: gr.version,
      reason: dto.reason,
    });
  }

  async initializeGoodsReceipt(actor: ProcurementActor, id: string) {
    const gr = await this.b2bReceiptById(actor, id);
    await this.requireOutletPermission(actor, gr.outletId, 'procurement.receipt.create');
    if (!['DRAFT', 'SUBMITTED', 'APPROVED'].includes(gr.status)) {
      throw new ConflictException(
        'Only an open goods receipt can initialize its Inventory document',
      );
    }
    if (gr.inventoryDocumentId) return this.getGoodsReceipt(actor, id);

    const lines = await this.prisma.$queryRaw<Array<any>>(Prisma.sql`
      SELECT
        gl.*,
        pol."sourceUnitId" AS "poSourceUnitId",
        gl."unitCost" AS "purchaseUnitCost"
      FROM "ProcurementGoodsReceiptLine" gl
      JOIN "ProcurementPurchaseOrderLine" pol ON pol."id" = gl."purchaseOrderLineId"
      WHERE gl."goodsReceiptId" = ${id}
        AND gl."receivedQuantity" > 0
      ORDER BY gl."sortOrder", gl."id"
    `);

    // A fully rejected delivery is valid GRN evidence but must never create stock.
    if (!lines.length) {
      await this.prisma.$executeRaw(Prisma.sql`
        UPDATE "ProcurementGoodsReceipt"
        SET "initializationError" = NULL,
            "updatedAt" = CURRENT_TIMESTAMP
        WHERE "id" = ${id} AND "businessId" = ${actor.businessId}
      `);
      return this.getGoodsReceipt(actor, id);
    }

    const invLines: Array<any> = [];
    for (const line of lines) {
      const hasFrozenStockQuantity =
        line.stockQuantitySnapshot !== null &&
        line.stockQuantitySnapshot !== undefined &&
        line.stockUnitIdSnapshot;
      const inventoryQuantity = hasFrozenStockQuantity
        ? new Prisma.Decimal(line.stockQuantitySnapshot)
        : new Prisma.Decimal(line.receivedQuantity);
      const inventorySourceUnitId = hasFrozenStockQuantity
        ? line.stockUnitIdSnapshot
        : line.sourceUnitId;
      const stockUnitCost =
        line.stockUnitCostSnapshot !== null &&
        line.stockUnitCostSnapshot !== undefined
          ? new Prisma.Decimal(line.stockUnitCostSnapshot)
          : await this.b2bStockUnitCost(
              actor.businessId,
              line.inventoryItemId,
              line.sourceUnitId,
              new Prisma.Decimal(line.purchaseUnitCost),
            );
      const componentLabel = String(
        line.componentType || 'PURCHASED',
      )
        .toLowerCase()
        .replace(/_/g, ' ');
      const sourceEvidence =
        line.sourceUnitLabelSnapshot && line.conversionFactorSnapshot
          ? `${new Prisma.Decimal(line.receivedQuantity).toString()} ${line.sourceUnitLabelSnapshot} -> ${inventoryQuantity.toString()} ${line.stockUnitLabelSnapshot || 'stock unit'}`
          : null;

      invLines.push({
        itemId: line.inventoryItemId,
        destinationLocationId:
          line.destinationLocationId || gr.destinationLocationId,
        quantity: Number(inventoryQuantity.toString()),
        sourceUnitId: inventorySourceUnitId || undefined,
        unitCost: Number(stockUnitCost.toString()),
        batchNo: line.batchNo || undefined,
        expiryDate: line.expiryDate
          ? new Date(line.expiryDate).toISOString()
          : undefined,
        note:
          line.note ||
          [
            `Goods receipt ${gr.receiptNumber}`,
            componentLabel,
            sourceEvidence,
            line.componentReason,
          ]
            .filter(Boolean)
            .join(' · '),
      });
    }

    const document = await this.inventoryAuthority.createDocument(
      actor.businessId,
      {
        documentType: 'RECEIPT',
        outletId: gr.outletId || undefined,
        destinationLocationId: gr.destinationLocationId,
        documentDate: new Date(gr.receiptDate).toISOString(),
        referenceType: 'PROCUREMENT_GRN',
        referenceId: gr.id,
        reason: `Goods receipt for ${gr.poNumber}`,
        note: gr.notes || undefined,
        idempotencyKey: `PROCUREMENT-GRN:${gr.id}`,
        lines: invLines,
      },
      { userId: actor.userId, role: actor.role },
      { trustedIntegration: 'PROCUREMENT_GRN' },
    );

    await this.prisma.$transaction(async (tx) => {
      await tx.$executeRaw(Prisma.sql`
        UPDATE "ProcurementGoodsReceipt"
        SET "inventoryDocumentId" = ${document?.id || null},
            "initializationError" = NULL,
            "version" = "version" + 1,
            "updatedAt" = CURRENT_TIMESTAMP
        WHERE "id" = ${id}
          AND "businessId" = ${actor.businessId}
          AND "inventoryDocumentId" IS NULL
      `);
      await this.audit(
        tx,
        actor.businessId,
        'GOODS_RECEIPT',
        id,
        'INVENTORY_DRAFT_LINKED',
        actor.userId,
        gr,
        { inventoryDocumentId: document?.id || null },
        null,
        { inventoryDocumentNo: (document as any)?.documentNo || null },
      );
    });
    return this.getGoodsReceipt(actor, id);
  }

  private async b2bReceiptTransition(
    actor: ProcurementActor,
    id: string,
    dto: ProcurementRequestActionDto,
    target: 'SUBMITTED' | 'APPROVED' | 'CANCELLED',
  ) {
    let gr = await this.b2bReceiptById(actor, id);
    const permission =
      target === 'APPROVED'
        ? 'procurement.receipt.approve'
        : 'procurement.receipt.create';
    await this.requireOutletPermission(actor, gr.outletId, permission);
    if (gr.version !== dto.expectedVersion) {
      throw new ConflictException('Goods receipt changed; refresh and retry');
    }

    const acceptedRows = await this.prisma.$queryRaw<
      Array<{ quantity: Prisma.Decimal }>
    >(Prisma.sql`
      SELECT COALESCE(SUM("receivedQuantity"), 0)::numeric AS "quantity"
      FROM "ProcurementGoodsReceiptLine"
      WHERE "goodsReceiptId" = ${id}
    `);
    const hasAcceptedStock = new Prisma.Decimal(
      acceptedRows[0]?.quantity || 0,
    ).gt(0);

    if (hasAcceptedStock && !gr.inventoryDocumentId) {
      await this.initializeGoodsReceipt(actor, id);
      gr = await this.b2bReceiptById(actor, id);
    }

    if (target === 'SUBMITTED') {
      if (gr.status !== 'DRAFT') {
        throw new ConflictException('Only draft goods receipts can be submitted');
      }
      if (hasAcceptedStock) {
        const inv = await this.inventoryAuthority.document(
          actor.businessId,
          gr.inventoryDocumentId,
          gr.outletId || null,
        );
        if (inv.status === 'DRAFT') {
          await this.inventoryAuthority.submitDocument(
            actor.businessId,
            gr.inventoryDocumentId,
            { version: inv.version, reason: dto.reason },
            { userId: actor.userId, role: actor.role },
            { trustedIntegration: 'PROCUREMENT_GRN' },
          );
        } else if (inv.status !== 'SUBMITTED') {
          throw new ConflictException(
            'Inventory receipt document is not in a submittable state',
          );
        }
      }
    }

    if (target === 'APPROVED') {
      const policy = await this.workflowPolicy(actor, gr.outletId);
      if (gr.status !== 'SUBMITTED') {
        throw new ConflictException('Only submitted goods receipts can be approved');
      }
      if (
        policy.independentReceivingApproval &&
        gr.submittedByUserId &&
        gr.submittedByUserId === actor.userId
      ) {
        throw new ForbiddenException(
          'Independent receiving approval is enabled. Another authorized user must approve this Goods Receipt.',
        );
      }
      if (hasAcceptedStock) {
        const inv = await this.inventoryAuthority.document(
          actor.businessId,
          gr.inventoryDocumentId,
          gr.outletId || null,
        );
        if (inv.status === 'SUBMITTED') {
          await this.inventoryAuthority.approveDocument(
            actor.businessId,
            gr.inventoryDocumentId,
            { version: inv.version, reason: dto.reason },
            { userId: actor.userId, role: actor.role },
            {
              trustedIntegration: 'PROCUREMENT_GRN',
              allowSameActorApproval: !policy.independentReceivingApproval,
            },
          );
        } else if (inv.status !== 'APPROVED') {
          throw new ConflictException(
            'Inventory receipt document is not in an approvable state',
          );
        }
      }
    }

    if (target === 'CANCELLED') {
      if (!['DRAFT', 'SUBMITTED', 'APPROVED'].includes(gr.status)) {
        throw new ConflictException('Only unposted goods receipts can be cancelled');
      }
      const reason = this.clean(dto.reason);
      if (!reason) throw new BadRequestException('Cancellation reason is required');
      if (hasAcceptedStock && gr.inventoryDocumentId) {
        const inv = await this.inventoryAuthority.document(
          actor.businessId,
          gr.inventoryDocumentId,
          gr.outletId || null,
        );
        if (['DRAFT', 'SUBMITTED', 'APPROVED'].includes(inv.status)) {
          await this.inventoryAuthority.cancelDocument(
            actor.businessId,
            gr.inventoryDocumentId,
            { version: inv.version, reason },
            { userId: actor.userId, role: actor.role },
            { trustedIntegration: 'PROCUREMENT_GRN' },
          );
        } else if (inv.status !== 'CANCELLED') {
          throw new ConflictException(
            'Inventory receipt document can no longer be cancelled',
          );
        }
      }
    }

    return this.prisma.$transaction(async (tx) => {
      const rows = await tx.$queryRaw<Array<any>>(Prisma.sql`
        UPDATE "ProcurementGoodsReceipt"
        SET "status" = ${target}::"ProcurementGoodsReceiptStatus",
            "submittedAt" = CASE WHEN ${target} = 'SUBMITTED' THEN CURRENT_TIMESTAMP ELSE "submittedAt" END,
            "submittedByUserId" = CASE WHEN ${target} = 'SUBMITTED' THEN ${actor.userId} ELSE "submittedByUserId" END,
            "approvedAt" = CASE WHEN ${target} = 'APPROVED' THEN CURRENT_TIMESTAMP ELSE "approvedAt" END,
            "approvedByUserId" = CASE WHEN ${target} = 'APPROVED' THEN ${actor.userId} ELSE "approvedByUserId" END,
            "cancelledAt" = CASE WHEN ${target} = 'CANCELLED' THEN CURRENT_TIMESTAMP ELSE "cancelledAt" END,
            "cancelledByUserId" = CASE WHEN ${target} = 'CANCELLED' THEN ${actor.userId} ELSE "cancelledByUserId" END,
            "cancelReason" = CASE WHEN ${target} = 'CANCELLED' THEN ${this.clean(dto.reason)} ELSE "cancelReason" END,
            "version" = "version" + 1,
            "updatedAt" = CURRENT_TIMESTAMP
        WHERE "id" = ${id}
          AND "businessId" = ${actor.businessId}
          AND "version" = ${gr.version}
        RETURNING *
      `);
      if (!rows[0]) {
        throw new ConflictException('Goods receipt changed; refresh and retry');
      }
      await this.audit(
        tx,
        actor.businessId,
        'GOODS_RECEIPT',
        id,
        target,
        actor.userId,
        gr,
        rows[0],
        dto.reason,
        { inventoryDocumentId: gr.inventoryDocumentId },
      );
      return rows[0];
    });
  }

  submitGoodsReceipt(
    actor: ProcurementActor,
    id: string,
    dto: ProcurementRequestActionDto,
  ) {
    return this.b2bReceiptTransition(actor, id, dto, 'SUBMITTED');
  }

  approveGoodsReceipt(
    actor: ProcurementActor,
    id: string,
    dto: ProcurementRequestActionDto,
  ) {
    return this.b2bReceiptTransition(actor, id, dto, 'APPROVED');
  }

  cancelGoodsReceipt(
    actor: ProcurementActor,
    id: string,
    dto: ProcurementRequestActionDto,
  ) {
    return this.b2bReceiptTransition(actor, id, dto, 'CANCELLED');
  }

  private async b2bRecalculatePoStatus(
    tx: Prisma.TransactionClient,
    poId: string,
  ) {
    const rows = await tx.$queryRaw<Array<any>>(Prisma.sql`
      SELECT
        COALESCE(SUM(GREATEST(
          "orderedQuantity" - COALESCE("notSuppliedQuantity", 0),
          0
        )),0)::numeric AS "ordered",
        COALESCE(SUM("receivedQuantity"),0)::numeric AS "received"
      FROM "ProcurementPurchaseOrderLine"
      WHERE "purchaseOrderId" = ${poId}
    `);
    const ordered = new Prisma.Decimal(rows[0]?.ordered || 0);
    const received = new Prisma.Decimal(rows[0]?.received || 0);
    const status =
      received.lte(0)
        ? 'ISSUED'
        : received.gte(ordered)
          ? 'RECEIVED'
          : 'PARTIALLY_RECEIVED';
    await tx.$executeRaw(Prisma.sql`
      UPDATE "ProcurementPurchaseOrder"
      SET "status" = ${status}::"ProcurementPurchaseOrderStatus",
          "version" = "version" + 1,
          "updatedAt" = CURRENT_TIMESTAMP
      WHERE "id" = ${poId}
        AND "status" NOT IN (
          'CLOSED'::"ProcurementPurchaseOrderStatus",
          'CANCELLED'::"ProcurementPurchaseOrderStatus"
        )
    `);
    return status;
  }

  async postGoodsReceipt(
    actor: ProcurementActor,
    id: string,
    dto: ProcurementRequestActionDto,
  ) {
    const gr = await this.b2bReceiptById(actor, id);
    await this.requireOutletPermission(actor, gr.outletId, 'procurement.receipt.post');
    if (gr.version !== dto.expectedVersion) {
      throw new ConflictException('Goods receipt changed; refresh and retry');
    }
    if (gr.status === 'POSTED') return this.getGoodsReceipt(actor, id);
    if (gr.status !== 'APPROVED') {
      throw new ConflictException('Only approved goods receipts can be posted');
    }

    const postedReceipt = await this.prisma.$transaction(async (tx) => {
      const locked = await tx.$queryRaw<Array<any>>(Prisma.sql`
        SELECT *
        FROM "ProcurementGoodsReceipt"
        WHERE "id" = ${id} AND "businessId" = ${actor.businessId}
        FOR UPDATE
      `);
      const current = locked[0];
      if (!current) throw new NotFoundException('Goods receipt not found');
      if (current.status === 'POSTED') return current;
      if (current.status !== 'APPROVED' || current.version !== dto.expectedVersion) {
        throw new ConflictException('Goods receipt changed; refresh and retry');
      }

      const lines = await tx.$queryRaw<Array<any>>(Prisma.sql`
        SELECT *
        FROM "ProcurementGoodsReceiptLine"
        WHERE "goodsReceiptId" = ${id}
        ORDER BY "sortOrder", "id"
      `);
      const acceptedLines = lines.filter((line) =>
        new Prisma.Decimal(line.receivedQuantity || 0).gt(0),
      );

      let inventoryDocument: any = null;
      if (acceptedLines.length) {
        if (!current.inventoryDocumentId) {
          throw new ConflictException(
            'Goods receipt has accepted stock but no linked Inventory document',
          );
        }
        const inventoryCurrent = await tx.inventoryStockDocument.findFirst({
          where: { id: current.inventoryDocumentId, businessId: actor.businessId },
          select: { id: true, version: true, status: true },
        });
        if (!inventoryCurrent) {
          throw new ConflictException('Linked Inventory receipt document was not found');
        }
        inventoryDocument = await this.inventoryAuthority.postProcurementReceiptDocumentTx(
          tx,
          actor.businessId,
          current.inventoryDocumentId,
          { version: inventoryCurrent.version, reason: dto.reason },
          { userId: actor.userId, role: actor.role },
        );
      }

      for (const line of acceptedLines) {
        const changed = await tx.$executeRaw(Prisma.sql`
          UPDATE "ProcurementPurchaseOrderLine"
          SET "receivedQuantity" = "receivedQuantity" + ${line.commercialQuantityEquivalent || 0},
              "updatedAt" = CURRENT_TIMESTAMP
          WHERE "id" = ${line.purchaseOrderLineId}
            AND "purchaseOrderId" = ${current.purchaseOrderId}
            AND "receivedQuantity" + ${line.commercialQuantityEquivalent || 0} <=
              GREATEST("orderedQuantity" - COALESCE("notSuppliedQuantity", 0), 0) *
              (
                1 +
                COALESCE(${line.overReceiptTolerancePercent}, 0) / 100
              )
        `);
        if (Number(changed) !== 1) {
          throw new ConflictException(
            'PO receiving quantity changed or the allowed receiving tolerance was exceeded; reconciliation is required before posting this GRN',
          );
        }
      }

      const rows = await tx.$queryRaw<Array<any>>(Prisma.sql`
        UPDATE "ProcurementGoodsReceipt"
        SET "status" = 'POSTED'::"ProcurementGoodsReceiptStatus",
            "postedAt" = CURRENT_TIMESTAMP,
            "postedByUserId" = ${actor.userId},
            "version" = "version" + 1,
            "updatedAt" = CURRENT_TIMESTAMP
        WHERE "id" = ${id}
          AND "version" = ${dto.expectedVersion}
        RETURNING *
      `);
      if (!rows[0]) {
        throw new ConflictException('Goods receipt changed; refresh and retry');
      }

      const poStatus = await this.b2bRecalculatePoStatus(
        tx,
        current.purchaseOrderId,
      );
      await this.audit(
        tx,
        actor.businessId,
        'GOODS_RECEIPT',
        id,
        'POSTED',
        actor.userId,
        gr,
        rows[0],
        dto.reason,
        {
          inventoryDocumentId: current.inventoryDocumentId,
          inventoryDocumentNo: inventoryDocument?.documentNo || null,
          purchaseOrderStatus: poStatus,
          financeAccountingEvent: 'INVENTORY_RECEIPT_GRNI@1',
        },
      );
      return rows[0];
    });

    // C-W2-B3 immediate GRNI Finance handoff. Durable outbox was created
    // inside the Inventory transaction; Finance consumption happens only
    // after the operational transaction has committed.
    if (postedReceipt?.inventoryDocumentId) {
      await this.financeBridge.captureInventoryStockDocumentHandoff(
        actor.businessId,
        String(postedReceipt.inventoryDocumentId),
        { actorUserId: actor.userId, reason: "Post Goods Receipt GRNI handoff to canonical Finance" },
      );
    }
    return postedReceipt;
  }

  async reverseGoodsReceipt(
    actor: ProcurementActor,
    id: string,
    dto: ProcurementRequestActionDto,
  ) {
    const gr = await this.b2bReceiptById(actor, id);
    await this.requireOutletPermission(actor, gr.outletId, 'procurement.receipt.post');
    const reason = this.clean(dto.reason);
    if (!reason) throw new BadRequestException('Reversal reason is required');
    if (gr.version !== dto.expectedVersion) {
      throw new ConflictException('Goods receipt changed; refresh and retry');
    }
    if (gr.status === 'REVERSED') return this.getGoodsReceipt(actor, id);
    if (gr.status !== 'POSTED') {
      throw new ConflictException('Only posted goods receipts can be reversed');
    }

    const reversedReceipt = await this.prisma.$transaction(async (tx) => {
      const locked = await tx.$queryRaw<Array<any>>(Prisma.sql`
        SELECT *
        FROM "ProcurementGoodsReceipt"
        WHERE "id" = ${id} AND "businessId" = ${actor.businessId}
        FOR UPDATE
      `);
      const current = locked[0];
      if (!current) throw new NotFoundException('Goods receipt not found');
      if (current.status === 'REVERSED') return current;
      if (current.status !== 'POSTED' || current.version !== dto.expectedVersion) {
        throw new ConflictException('Goods receipt changed; refresh and retry');
      }

      // A posted receipt cannot be reversed while active downstream supplier
      // documents depend upon it. Otherwise Inventory and Accounts diverge.
      const linkedReturns = await tx.$queryRaw<Array<{ id: string }>>(Prisma.sql`
        SELECT "id"
        FROM "ProcurementSupplierReturn"
        WHERE "businessId" = ${actor.businessId}
          AND "goodsReceiptId" = ${id}
          AND "status" NOT IN (
            'REJECTED'::"ProcurementSupplierReturnStatus",
            'CANCELLED'::"ProcurementSupplierReturnStatus"
          )
        LIMIT 1
      `);
      if (linkedReturns.length) {
        throw new ConflictException(
          'Goods Receipt has a linked Supplier Return; resolve the return before reversing the receipt',
        );
      }
      const linkedBills = await tx.$queryRaw<Array<{ id: string }>>(Prisma.sql`
        SELECT "id"
        FROM "ProcurementSupplierBill"
        WHERE "businessId" = ${actor.businessId}
          AND "purchaseOrderId" = ${current.purchaseOrderId}
          AND "status" NOT IN (
            'REJECTED'::"ProcurementSupplierBillStatus",
            'CANCELLED'::"ProcurementSupplierBillStatus"
          )
          AND (
            COALESCE("goodsReceiptIds", '[]'::jsonb) ? ${id}
            OR "goodsReceiptIds" IS NULL
            OR "goodsReceiptIds" = '[]'::jsonb
          )
        LIMIT 1
      `);
      if (linkedBills.length) {
        throw new ConflictException(
          'Goods Receipt has a linked or legacy Supplier Bill; reconcile the bill before reversing the receipt',
        );
      }

      const lines = await tx.$queryRaw<Array<any>>(Prisma.sql`
        SELECT *
        FROM "ProcurementGoodsReceiptLine"
        WHERE "goodsReceiptId" = ${id}
      `);
      const acceptedLines = lines.filter((line) =>
        new Prisma.Decimal(line.receivedQuantity || 0).gt(0),
      );

      if (acceptedLines.length) {
        if (!current.inventoryDocumentId) {
          throw new ConflictException(
            'Posted Goods Receipt has accepted stock but no Inventory document',
          );
        }
        const inventoryCurrent = await tx.inventoryStockDocument.findFirst({
          where: { id: current.inventoryDocumentId, businessId: actor.businessId },
          select: { id: true, version: true, status: true },
        });
        if (!inventoryCurrent) {
          throw new ConflictException('Linked Inventory receipt document was not found');
        }
        await this.inventoryAuthority.reverseProcurementReceiptDocumentTx(
          tx,
          actor.businessId,
          current.inventoryDocumentId,
          { version: inventoryCurrent.version, reason },
          { userId: actor.userId, role: actor.role },
        );
      }

      for (const line of acceptedLines) {
        // Never clamp an inconsistent received quantity; reject and roll back
        // the Inventory reversal and Goods Receipt status together.
        const changed = await tx.$executeRaw(Prisma.sql`
          UPDATE "ProcurementPurchaseOrderLine"
          SET "receivedQuantity" = "receivedQuantity" - ${line.commercialQuantityEquivalent || 0},
              "updatedAt" = CURRENT_TIMESTAMP
          WHERE "id" = ${line.purchaseOrderLineId}
            AND "purchaseOrderId" = ${current.purchaseOrderId}
            AND "receivedQuantity" >= ${line.commercialQuantityEquivalent || 0}
        `);
        if (Number(changed) !== 1) {
          throw new ConflictException(
            'PO received quantity is insufficient to reverse the Goods Receipt; reconcile before retrying',
          );
        }
      }

      const rows = await tx.$queryRaw<Array<any>>(Prisma.sql`
        UPDATE "ProcurementGoodsReceipt"
        SET "status" = 'REVERSED'::"ProcurementGoodsReceiptStatus",
            "reversedAt" = CURRENT_TIMESTAMP,
            "reversedByUserId" = ${actor.userId},
            "reversalReason" = ${reason},
            "version" = "version" + 1,
            "updatedAt" = CURRENT_TIMESTAMP
        WHERE "id" = ${id}
          AND "version" = ${dto.expectedVersion}
        RETURNING *
      `);
      if (!rows[0]) {
        throw new ConflictException('Goods receipt changed; refresh and retry');
      }

      const poStatus = await this.b2bRecalculatePoStatus(
        tx,
        current.purchaseOrderId,
      );
      await this.audit(
        tx,
        actor.businessId,
        'GOODS_RECEIPT',
        id,
        'REVERSED',
        actor.userId,
        gr,
        rows[0],
        reason,
        {
          inventoryDocumentId: current.inventoryDocumentId,
          purchaseOrderStatus: poStatus,
        },
      );
      return rows[0];
    });

    // C-W2-B3 Goods Receipt reversal Finance handoff.
    if (gr.inventoryDocumentId) {
      const originalInventory = await this.prisma.inventoryStockDocument.findFirst({
        where: { id: gr.inventoryDocumentId, businessId: actor.businessId },
        select: { reversalDocument: { select: { id: true } } },
      });
      if (originalInventory?.reversalDocument?.id) {
        await this.financeBridge.captureInventoryStockDocumentHandoff(
          actor.businessId,
          originalInventory.reversalDocument.id,
          { actorUserId: actor.userId, reason: 'Reverse Goods Receipt GRNI in canonical Finance' },
        );
      }
    }
    return reversedReceipt;
  }

  private async b2cBillById(actor: ProcurementActor, id: string) {
    const rows = await this.prisma.$queryRaw<Array<any>>(Prisma.sql`
      SELECT b.*, po."poNumber", po."supplierId" AS "poSupplierId", po."outletId" AS "poOutletId",
             s."name" AS "supplierName",
             vp."taxRegistrationNumber", vp."panNumber", vp."vatNumber"
      FROM "ProcurementSupplierBill" b
      JOIN "ProcurementPurchaseOrder" po ON po."id" = b."purchaseOrderId"
      LEFT JOIN "ProcurementPurchaseRequest" pr ON pr."id" = po."purchaseRequestId"
      JOIN "InventorySupplier" s ON s."id" = b."supplierId"
      LEFT JOIN "ProcurementVendorProfile" vp ON vp."supplierId" = b."supplierId"
      WHERE b."businessId" = ${actor.businessId} AND b."id" = ${id}
      LIMIT 1
    `);
    if (!rows[0]) throw new NotFoundException('Supplier bill not found');
    return rows[0];
  }

  async listSupplierReturns(
    actor: ProcurementActor,
    selectedOutletId?: string | null,
    status?: string | null,
    page?: string,
    pageSize?: string,
  ) {
    const outletId = this.currentOutletId(actor, selectedOutletId);
    await this.requireOutletPermission(actor, outletId, 'procurement.view');
    const normalizedStatus = this.clean(status);
    const paging = this.procurementListPage(page, pageSize, 300);
    const rows = await this.prisma.$queryRaw<Array<Record<string, unknown>>>(Prisma.sql`
      SELECT
        r.*,
        s."name" AS "supplierName",
        po."poNumber",
        gr."receiptNumber",
        loc."name" AS "sourceLocationName",
        inv."documentNo" AS "inventoryDocumentNo",
        inv."status"::text AS "inventoryDocumentStatus",
        rep."documentNo" AS "replacementInventoryDocumentNo",
        fh."status"::text AS "financeHandoffStatus",
        COALESCE((SELECT SUM(l."returnQuantity") FROM "ProcurementSupplierReturnLine" l WHERE l."supplierReturnId" = r."id"), 0)::numeric AS "totalReturnQuantity",
        COALESCE((SELECT COUNT(*) FROM "ProcurementSupplierReturnLine" l WHERE l."supplierReturnId" = r."id"), 0)::int AS "lineCount"
      FROM "ProcurementSupplierReturn" r
      JOIN "InventorySupplier" s ON s."id" = r."supplierId"
      JOIN "ProcurementPurchaseOrder" po ON po."id" = r."purchaseOrderId"
      JOIN "ProcurementGoodsReceipt" gr ON gr."id" = r."goodsReceiptId"
      JOIN "InventoryLocation" loc ON loc."id" = r."sourceLocationId"
      LEFT JOIN "InventoryStockDocument" inv ON inv."id" = r."inventoryDocumentId"
      LEFT JOIN "InventoryStockDocument" rep ON rep."id" = r."replacementInventoryDocumentId"
      LEFT JOIN "ProcurementSupplierReturnFinanceHandoff" fh ON fh."supplierReturnId" = r."id"
      WHERE r."businessId" = ${actor.businessId}
        AND (${outletId}::text IS NULL OR r."outletId" = ${outletId})
        AND (${normalizedStatus}::text IS NULL OR r."status"::text = ${normalizedStatus})
      ORDER BY r."createdAt" DESC, r."returnNumber" DESC
      LIMIT ${paging?.pageSize ?? 300}
      OFFSET ${paging?.offset ?? 0}
    `);
    if (!paging) return rows;
    const counted = await this.prisma.$queryRaw<Array<{ total: number }>>(Prisma.sql`
      SELECT COUNT(*)::int AS "total"
      FROM "ProcurementSupplierReturn" r
      WHERE r."businessId" = ${actor.businessId}
        AND (${outletId}::text IS NULL OR r."outletId" = ${outletId})
        AND (${normalizedStatus}::text IS NULL OR r."status"::text = ${normalizedStatus})
    `);
    const total = Number(counted[0]?.total ?? 0);
    return { items: rows, page: paging.page, pageSize: paging.pageSize,
      total, hasMore: paging.offset + rows.length < total };

  }

  async getSupplierReturn(actor: ProcurementActor, id: string) {
    const header = await this.b2bSupplierReturnById(actor, id);
    await this.requireOutletPermission(actor, header.outletId, 'procurement.view');
    const lines = await this.prisma.$queryRaw<Array<any>>(Prisma.sql`
      SELECT
        l.*,
        i."name" AS "inventoryItemName",
        i."batchTracking",
        i."expiryTracking",
        u."name" AS "sourceUnitName",
        u."value" AS "sourceUnitSymbol",
        b."batchNo" AS "inventoryBatchNo",
        b."expiryDate" AS "inventoryBatchExpiryDate",
        b."quantityRemaining" AS "inventoryBatchRemaining",
        loc."name" AS "sourceLocationName"
      FROM "ProcurementSupplierReturnLine" l
      JOIN "InventoryItem" i ON i."id" = l."inventoryItemId"
      JOIN "InventoryLocation" loc ON loc."id" = l."sourceLocationId"
      LEFT JOIN "InventoryUnit" u ON u."id" = l."sourceUnitId"
      LEFT JOIN "InventoryStockBatch" b ON b."id" = l."inventoryBatchId"
      WHERE l."supplierReturnId" = ${id}
      ORDER BY l."sortOrder", l."id"
    `);
    return { ...header, lines };
  }

  async getSupplierReturnEligibility(actor: ProcurementActor, goodsReceiptId: string) {
    const gr = await this.b2bReceiptById(actor, goodsReceiptId);
    await this.requireOutletPermission(actor, gr.outletId, 'procurement.return.create');
    if (gr.status !== 'POSTED') {
      throw new ConflictException('Only posted Goods Receipts can be returned to a Supplier.');
    }
    const headers = await this.prisma.$queryRaw<Array<any>>(Prisma.sql`
      SELECT
        gr.*,
        po."poNumber",
        COALESCE(po."supplierId", linkedBill."supplierId") AS "supplierId",
        COALESCE(s."name", linkedBill."supplierName") AS "supplierName",
        loc."name" AS "sourceLocationName"
      FROM "ProcurementGoodsReceipt" gr
      JOIN "ProcurementPurchaseOrder" po ON po."id" = gr."purchaseOrderId"
      LEFT JOIN "InventorySupplier" s ON s."id" = po."supplierId"
      LEFT JOIN LATERAL (
        SELECT b."supplierId", bs."name" AS "supplierName"
        FROM "ProcurementSupplierBill" b
        JOIN "InventorySupplier" bs ON bs."id" = b."supplierId"
        WHERE b."businessId" = gr."businessId"
          AND b."purchaseOrderId" = gr."purchaseOrderId"
          AND b."status" NOT IN (
            'REJECTED'::"ProcurementSupplierBillStatus",
            'CANCELLED'::"ProcurementSupplierBillStatus"
          )
          AND COALESCE(b."goodsReceiptIds", '[]'::jsonb) ? gr."id"
        ORDER BY b."createdAt" DESC, b."id" DESC
        LIMIT 1
      ) linkedBill ON true
      JOIN "InventoryLocation" loc ON loc."id" = gr."destinationLocationId"
      WHERE gr."id" = ${goodsReceiptId} AND gr."businessId" = ${actor.businessId}
      LIMIT 1
    `);
    const lines = await this.prisma.$queryRaw<Array<any>>(Prisma.sql`
      SELECT
        gl."id" AS "goodsReceiptLineId",
        gl."purchaseOrderLineId",
        gl."inventoryItemId",
        gl."receivedQuantity",
        gl."destinationLocationId",
        lineLoc."name" AS "sourceLocationName",
        gl."batchNo",
        gl."expiryDate",
        pol."description",
        gl."sourceUnitId",
        gl."unitCost",
        gl."componentType",
        gl."componentReason",
        gl."conversionFactorSnapshot",
        gl."stockUnitIdSnapshot",
        gl."stockUnitLabelSnapshot",
        i."name" AS "inventoryItemName",
        i."batchTracking",
        i."expiryTracking",
        u."name" AS "sourceUnitName",
        u."value" AS "sourceUnitSymbol",
        COALESCE((
          SELECT SUM(rl."returnQuantity")
          FROM "ProcurementSupplierReturnLine" rl
          JOIN "ProcurementSupplierReturn" r ON r."id" = rl."supplierReturnId"
          WHERE rl."goodsReceiptLineId" = gl."id"
            AND r."status" IN (
              'DRAFT'::"ProcurementSupplierReturnStatus",
              'SUBMITTED'::"ProcurementSupplierReturnStatus",
              'APPROVED'::"ProcurementSupplierReturnStatus",
              'POSTED'::"ProcurementSupplierReturnStatus"
            )
        ), 0)::numeric AS "alreadyReturnedOrReserved",
        (
          SELECT ba."batchId"
          FROM "InventoryStockMovement" m
          JOIN "InventoryMovementBatchAllocation" ba ON ba."movementId" = m."id"
          JOIN "InventoryStockBatch" ib ON ib."id" = ba."batchId"
          WHERE m."businessId" = ${actor.businessId}
            AND m."referenceType" = 'PROCUREMENT_GRN'
            AND m."referenceId" = gr."id"
            AND m."itemId" = gl."inventoryItemId"
            AND m."locationId" = gl."destinationLocationId"
            AND (gl."batchNo" IS NULL OR ib."batchNo" = gl."batchNo")
          ORDER BY m."createdAt", ba."createdAt"
          LIMIT 1
        ) AS "inventoryBatchId"
      FROM "ProcurementGoodsReceiptLine" gl
      JOIN "ProcurementGoodsReceipt" gr ON gr."id" = gl."goodsReceiptId"
      JOIN "ProcurementPurchaseOrderLine" pol ON pol."id" = gl."purchaseOrderLineId"
      JOIN "InventoryItem" i ON i."id" = gl."inventoryItemId"
      JOIN "InventoryLocation" lineLoc ON lineLoc."id" = gl."destinationLocationId"
      LEFT JOIN "InventoryUnit" u ON u."id" = gl."sourceUnitId"
      WHERE gl."goodsReceiptId" = ${goodsReceiptId}
        AND gl."receivedQuantity" > 0
      ORDER BY gl."sortOrder", gl."id"
    `);
    return {
      ...(headers[0] || gr),
      lines: lines.map((line) => ({
        ...line,
        eligibleReturnQuantity: new Prisma.Decimal(line.receivedQuantity || 0)
          .minus(new Prisma.Decimal(line.alreadyReturnedOrReserved || 0))
          .toString(),
      })),
    };
  }

  async createSupplierReturn(
    actor: ProcurementActor,
    selectedOutletId: string | null | undefined,
    dto: CreateProcurementSupplierReturnDto,
  ) {
    const gr = await this.b2bReceiptById(actor, dto.goodsReceiptId);
    const outletId = gr.outletId || this.clean(selectedOutletId);
    await this.requireOutletPermission(actor, outletId, 'procurement.return.create');
    if (gr.status !== 'POSTED') throw new ConflictException('Only posted Goods Receipts can be returned.');
    const reason = this.clean(dto.reason)?.slice(0, 500);
    if (!reason) throw new BadRequestException('Supplier Return reason is required.');
    if (!dto.lines?.length) throw new BadRequestException('Supplier Return requires at least one line.');

    const returnDate = dto.returnDate ? new Date(dto.returnDate) : new Date();
    if (Number.isNaN(returnDate.getTime())) throw new BadRequestException('returnDate is invalid');
    const requestedSupplierId = this.clean(dto.supplierId);
    if (requestedSupplierId) {
      await this.b2bVendorSupplier(actor, requestedSupplierId);
    }
    const id = randomUUID();

    await this.prisma.$transaction(async (tx) => {
      const grRows = await tx.$queryRaw<Array<any>>(Prisma.sql`
        SELECT gr.*, po."supplierId", po."poNumber"
        FROM "ProcurementGoodsReceipt" gr
        JOIN "ProcurementPurchaseOrder" po ON po."id" = gr."purchaseOrderId"
        WHERE gr."id" = ${dto.goodsReceiptId}
          AND gr."businessId" = ${actor.businessId}
          AND gr."status" = 'POSTED'::"ProcurementGoodsReceiptStatus"
        FOR UPDATE OF gr
      `);
      const currentGr = grRows[0];
      if (!currentGr) throw new ConflictException('Goods Receipt is no longer available for return.');

      let supplierId = this.clean(currentGr.supplierId) || requestedSupplierId;
      if (!supplierId) {
        const linkedBill = await tx.$queryRaw<Array<{ supplierId: string }>>(Prisma.sql`
          SELECT b."supplierId"
          FROM "ProcurementSupplierBill" b
          WHERE b."businessId" = ${actor.businessId}
            AND b."purchaseOrderId" = ${currentGr.purchaseOrderId}
            AND b."status" NOT IN (
              'REJECTED'::"ProcurementSupplierBillStatus",
              'CANCELLED'::"ProcurementSupplierBillStatus"
            )
            AND COALESCE(b."goodsReceiptIds", '[]'::jsonb) ? ${currentGr.id}
          ORDER BY b."createdAt" DESC, b."id" DESC
          LIMIT 1
        `);
        supplierId = this.clean(linkedBill[0]?.supplierId);
      }
      if (!supplierId) {
        throw new BadRequestException(
          'Choose the Supplier for this return, or record the Supplier Bill first.',
        );
      }
      if (currentGr.supplierId && requestedSupplierId && currentGr.supplierId !== requestedSupplierId) {
        throw new ConflictException(
          'This formal order belongs to another Supplier. Return it to the Supplier recorded on the order.',
        );
      }

      const seen = new Set<string>();
      const normalized: Array<any> = [];
      let expectedCredit = new Prisma.Decimal(0);
      for (let index = 0; index < dto.lines.length; index += 1) {
        const row = dto.lines[index];
        const goodsReceiptLineId = this.clean(row.goodsReceiptLineId);
        if (!goodsReceiptLineId || seen.has(goodsReceiptLineId)) {
          throw new BadRequestException('Supplier Return lines must reference unique Goods Receipt lines.');
        }
        seen.add(goodsReceiptLineId);
        const lineRows = await tx.$queryRaw<Array<any>>(Prisma.sql`
          SELECT gl.*, pol."unitCost" AS "poUnitCost", pol."sourceUnitId" AS "poSourceUnitId", pol."description",
                 i."name" AS "inventoryItemName", i."batchTracking", i."expiryTracking"
          FROM "ProcurementGoodsReceiptLine" gl
          JOIN "ProcurementPurchaseOrderLine" pol ON pol."id" = gl."purchaseOrderLineId"
          JOIN "InventoryItem" i ON i."id" = gl."inventoryItemId"
          WHERE gl."id" = ${goodsReceiptLineId}
            AND gl."goodsReceiptId" = ${currentGr.id}
            AND gl."receivedQuantity" > 0
          FOR UPDATE OF gl
        `);
        const line = lineRows[0];
        if (!line) throw new BadRequestException('Supplier Return line is not an accepted line from this Goods Receipt.');
        const planned = await tx.$queryRaw<Array<{ quantity: Prisma.Decimal }>>(Prisma.sql`
          SELECT COALESCE(SUM(rl."returnQuantity"), 0)::numeric AS "quantity"
          FROM "ProcurementSupplierReturnLine" rl
          JOIN "ProcurementSupplierReturn" r ON r."id" = rl."supplierReturnId"
          WHERE rl."goodsReceiptLineId" = ${line.id}
            AND r."status" IN (
              'DRAFT'::"ProcurementSupplierReturnStatus",
              'SUBMITTED'::"ProcurementSupplierReturnStatus",
              'APPROVED'::"ProcurementSupplierReturnStatus",
              'POSTED'::"ProcurementSupplierReturnStatus"
            )
        `);
        const available = new Prisma.Decimal(line.receivedQuantity)
          .minus(new Prisma.Decimal(planned[0]?.quantity || 0));
        const returnQuantity = new Prisma.Decimal(row.returnQuantity || 0);
        if (returnQuantity.lte(0) || returnQuantity.gt(available)) {
          throw new BadRequestException(
            `Return quantity for ${line.inventoryItemName || line.description} exceeds the eligible received quantity ${available.toString()}.`,
          );
        }
        let inventoryBatchId: string | null = null;
        if (line.batchTracking) {
          const batchRows = await tx.$queryRaw<Array<{ batchId: string }>>(Prisma.sql`
            SELECT ba."batchId"
            FROM "InventoryStockMovement" m
            JOIN "InventoryMovementBatchAllocation" ba ON ba."movementId" = m."id"
            JOIN "InventoryStockBatch" ib ON ib."id" = ba."batchId"
            WHERE m."businessId" = ${actor.businessId}
              AND m."referenceType" = 'PROCUREMENT_GRN'
              AND m."referenceId" = ${currentGr.id}
              AND m."itemId" = ${line.inventoryItemId}
              AND m."locationId" = ${line.destinationLocationId}
              AND (${line.batchNo}::text IS NULL OR ib."batchNo" = ${line.batchNo})
            ORDER BY m."createdAt", ba."createdAt"
            LIMIT 1
          `);
          inventoryBatchId = batchRows[0]?.batchId || null;
          if (!inventoryBatchId) {
            throw new ConflictException(`Original batch evidence is missing for ${line.inventoryItemName || line.description}.`);
          }
        }
        const lineExpectedCredit = this.b2cRoundMoney(returnQuantity.mul(new Prisma.Decimal(line.unitCost)));
        expectedCredit = expectedCredit.plus(lineExpectedCredit);
        normalized.push({
          id: randomUUID(),
          line,
          returnQuantity,
          inventoryBatchId,
          sourceLocationId:
            this.clean(line.destinationLocationId) || currentGr.destinationLocationId,
          expectedCreditAmount: lineExpectedCredit,
          note: this.clean(row.note),
          sortOrder: index,
        });
      }

      const now = new Date();
      const scopeKey = `${now.getUTCFullYear()}${String(now.getUTCMonth() + 1).padStart(2, '0')}`;
      const seq = await this.nextSequence(tx, actor.businessId, 'SUPPLIER_RETURN', scopeKey);
      const returnNumber = `SRT-${scopeKey}-${String(seq).padStart(6, '0')}`;
      await tx.$executeRaw(Prisma.sql`
        INSERT INTO "ProcurementSupplierReturn"
          ("id","businessId","returnNumber","supplierId","purchaseOrderId","goodsReceiptId","sourceLocationId","outletId",
           "status","resolution","resolutionStatus","returnDate","supplierReturnReference","reason","notes","expectedCreditAmount",
           "createdByUserId","version","createdAt","updatedAt")
        VALUES
          (${id},${actor.businessId},${returnNumber},${supplierId},${currentGr.purchaseOrderId},${currentGr.id},${normalized[0]?.sourceLocationId || currentGr.destinationLocationId},${outletId},
           'DRAFT'::"ProcurementSupplierReturnStatus",${dto.resolution}::"ProcurementSupplierReturnResolution",
           'PENDING'::"ProcurementSupplierReturnResolutionStatus",${returnDate},${this.clean(dto.supplierReturnReference)},${reason},${this.clean(dto.notes)},
           ${this.b2cRoundMoney(expectedCredit)},${actor.userId},1,CURRENT_TIMESTAMP,CURRENT_TIMESTAMP)
      `);
      for (const row of normalized) {
        await tx.$executeRaw(Prisma.sql`
          INSERT INTO "ProcurementSupplierReturnLine"
            ("id","supplierReturnId","goodsReceiptLineId","purchaseOrderLineId","inventoryItemId","inventoryBatchId","sourceLocationId","sourceUnitId",
             "returnQuantity","unitCost","expectedCreditAmount","note","sortOrder","createdAt")
          VALUES
            (${row.id},${id},${row.line.id},${row.line.purchaseOrderLineId},${row.line.inventoryItemId},${row.inventoryBatchId},${row.sourceLocationId},${row.line.sourceUnitId},
             ${row.returnQuantity},${row.line.unitCost},${row.expectedCreditAmount},${row.note},${row.sortOrder},CURRENT_TIMESTAMP)
        `);
      }
      await this.audit(
        tx,
        actor.businessId,
        'SUPPLIER_RETURN',
        id,
        'CREATED',
        actor.userId,
        null,
        { returnNumber, goodsReceiptId: currentGr.id, purchaseOrderId: currentGr.purchaseOrderId, resolution: dto.resolution },
        reason,
        { lineCount: normalized.length, expectedCreditAmount: this.b2cRoundMoney(expectedCredit).toString() },
      );
    });
    return this.getSupplierReturn(actor, id);
  }

  private async supplierReturnTransition(
    actor: ProcurementActor,
    id: string,
    dto: ProcurementRequestActionDto,
    permission: string,
    allowed: string[],
    target: 'SUBMITTED' | 'APPROVED' | 'REJECTED' | 'CANCELLED',
  ) {
    const current = await this.b2bSupplierReturnById(actor, id);
    await this.requireOutletPermission(actor, current.outletId, permission);
    if (current.version !== dto.expectedVersion) throw new ConflictException('Supplier Return changed; refresh and retry.');
    const reason = this.clean(dto.reason);
    if ((target === 'REJECTED' || target === 'CANCELLED') && !reason) {
      throw new BadRequestException(`${target === 'REJECTED' ? 'Rejection' : 'Cancellation'} reason is required.`);
    }
    if (!allowed.includes(current.status)) {
      if (current.status === target) return this.getSupplierReturn(actor, id);
      throw new ConflictException(`Supplier Return cannot move from ${current.status} to ${target}.`);
    }
    const policy = await this.workflowPolicy(actor, current.outletId);
    if (
      target === 'APPROVED' &&
      policy.independentReceivingApproval &&
      current.submittedByUserId === actor.userId
    ) {
      throw new ForbiddenException(
        'Independent receiving approval is enabled. Another authorized user must approve this Supplier Return.',
      );
    }
    await this.prisma.$transaction(async (tx) => {
      const fields = target === 'SUBMITTED'
        ? Prisma.sql`"submittedAt"=CURRENT_TIMESTAMP,"submittedByUserId"=${actor.userId}`
        : target === 'APPROVED'
          ? Prisma.sql`"approvedAt"=CURRENT_TIMESTAMP,"approvedByUserId"=${actor.userId}`
          : target === 'REJECTED'
            ? Prisma.sql`"rejectedAt"=CURRENT_TIMESTAMP,"rejectedByUserId"=${actor.userId},"rejectReason"=${reason}`
            : Prisma.sql`"cancelledAt"=CURRENT_TIMESTAMP,"cancelledByUserId"=${actor.userId},"cancelReason"=${reason}`;
      const changed = await tx.$executeRaw(Prisma.sql`
        UPDATE "ProcurementSupplierReturn"
        SET "status"=${target}::"ProcurementSupplierReturnStatus", ${fields},
            "version"="version"+1,"updatedAt"=CURRENT_TIMESTAMP
        WHERE "id"=${id} AND "businessId"=${actor.businessId}
          AND "version"=${dto.expectedVersion}
      `);
      if (Number(changed) !== 1) throw new ConflictException('Supplier Return changed; refresh and retry.');
      await this.audit(tx, actor.businessId, 'SUPPLIER_RETURN', id, target, actor.userId, current, null, reason || null);
    });
    return this.getSupplierReturn(actor, id);
  }

  submitSupplierReturn(actor: ProcurementActor, id: string, dto: ProcurementRequestActionDto) {
    return this.supplierReturnTransition(actor, id, dto, 'procurement.return.create', ['DRAFT'], 'SUBMITTED');
  }
  approveSupplierReturn(actor: ProcurementActor, id: string, dto: ProcurementRequestActionDto) {
    return this.supplierReturnTransition(actor, id, dto, 'procurement.return.approve', ['SUBMITTED'], 'APPROVED');
  }
  rejectSupplierReturn(actor: ProcurementActor, id: string, dto: ProcurementRequestActionDto) {
    return this.supplierReturnTransition(actor, id, dto, 'procurement.return.approve', ['SUBMITTED'], 'REJECTED');
  }
  cancelSupplierReturn(actor: ProcurementActor, id: string, dto: ProcurementRequestActionDto) {
    return this.supplierReturnTransition(actor, id, dto, 'procurement.return.create', ['DRAFT', 'SUBMITTED', 'APPROVED'], 'CANCELLED');
  }

  async postSupplierReturn(actor: ProcurementActor, id: string, dto: ProcurementRequestActionDto) {
    const current = await this.b2bSupplierReturnById(actor, id);
    await this.requireOutletPermission(actor, current.outletId, 'procurement.return.post');
    if (current.version !== dto.expectedVersion) throw new ConflictException('Supplier Return changed; refresh and retry.');
    if (current.status === 'POSTED') return this.getSupplierReturn(actor, id);
    if (current.status !== 'APPROVED') throw new ConflictException('Only approved Supplier Returns can be posted.');

    await this.prisma.$transaction(async (tx) => {
      const rows = await tx.$queryRaw<Array<any>>(Prisma.sql`
        SELECT * FROM "ProcurementSupplierReturn"
        WHERE "id"=${id} AND "businessId"=${actor.businessId}
        FOR UPDATE
      `);
      const locked = rows[0];
      if (!locked || locked.status !== 'APPROVED' || locked.version !== dto.expectedVersion) {
        throw new ConflictException('Supplier Return changed; refresh and retry.');
      }
      const returnLines = await tx.$queryRaw<Array<any>>(Prisma.sql`
        SELECT
          rl.*,
          gl."receivedQuantity",
          gl."conversionFactorSnapshot",
          gl."stockUnitIdSnapshot",
          gl."stockQuantitySnapshot",
          i."name" AS "inventoryItemName"
        FROM "ProcurementSupplierReturnLine" rl
        JOIN "ProcurementGoodsReceiptLine" gl ON gl."id" = rl."goodsReceiptLineId"
        JOIN "InventoryItem" i ON i."id" = rl."inventoryItemId"
        WHERE rl."supplierReturnId"=${id}
        ORDER BY rl."sortOrder", rl."id"
      `);
      if (!returnLines.length) throw new ConflictException('Supplier Return has no lines.');
      for (const line of returnLines) {
        const other = await tx.$queryRaw<Array<{ quantity: Prisma.Decimal }>>(Prisma.sql`
          SELECT COALESCE(SUM(rl2."returnQuantity"),0)::numeric AS "quantity"
          FROM "ProcurementSupplierReturnLine" rl2
          JOIN "ProcurementSupplierReturn" r2 ON r2."id"=rl2."supplierReturnId"
          WHERE rl2."goodsReceiptLineId"=${line.goodsReceiptLineId}
            AND r2."id" <> ${id}
            AND r2."status" IN (
              'DRAFT'::"ProcurementSupplierReturnStatus",
              'SUBMITTED'::"ProcurementSupplierReturnStatus",
              'APPROVED'::"ProcurementSupplierReturnStatus",
              'POSTED'::"ProcurementSupplierReturnStatus"
            )
        `);
        const available = new Prisma.Decimal(line.receivedQuantity).minus(new Prisma.Decimal(other[0]?.quantity || 0));
        if (new Prisma.Decimal(line.returnQuantity).gt(available)) {
          throw new ConflictException(`Returnable quantity changed for ${line.inventoryItemName}; refresh and reconcile before posting.`);
        }
      }
      const inventoryDocument = await this.inventoryAuthority.postProcurementSupplierReturnDocumentTx(
        tx,
        actor.businessId,
        id,
        returnLines.map((line) => {
          const returnQuantity = new Prisma.Decimal(line.returnQuantity);
          const frozenFactor =
            line.conversionFactorSnapshot !== null &&
            line.conversionFactorSnapshot !== undefined
              ? new Prisma.Decimal(line.conversionFactorSnapshot)
              : null;
          const useFrozenStockEvidence = Boolean(
            frozenFactor &&
              frozenFactor.gt(0) &&
              line.stockUnitIdSnapshot,
          );

          return {
            supplierReturnLineId: line.id,
            itemId: line.inventoryItemId,
            sourceLocationId:
              line.sourceLocationId || locked.sourceLocationId,
            sourceUnitId: useFrozenStockEvidence
              ? line.stockUnitIdSnapshot
              : line.sourceUnitId,
            quantity: useFrozenStockEvidence
              ? returnQuantity
                  .mul(frozenFactor as Prisma.Decimal)
                  .toDecimalPlaces(6)
              : returnQuantity,
            inventoryBatchId: line.inventoryBatchId,
            note:
              line.note ||
              (useFrozenStockEvidence
                ? `Supplier Return · frozen receipt conversion ${returnQuantity.toString()} x ${(frozenFactor as Prisma.Decimal).toString()}`
                : null),
          };
        }),
        { userId: actor.userId, role: actor.role },
      );
      const changed = await tx.$executeRaw(Prisma.sql`
        UPDATE "ProcurementSupplierReturn"
        SET "inventoryDocumentId"=${inventoryDocument?.id || null},
            "status"='POSTED'::"ProcurementSupplierReturnStatus",
            "postedAt"=CURRENT_TIMESTAMP,"postedByUserId"=${actor.userId},
            "version"="version"+1,"updatedAt"=CURRENT_TIMESTAMP
        WHERE "id"=${id} AND "businessId"=${actor.businessId} AND "version"=${dto.expectedVersion}
      `);
      if (Number(changed) !== 1) throw new ConflictException('Supplier Return changed during posting.');
      await this.audit(
        tx,
        actor.businessId,
        'SUPPLIER_RETURN',
        id,
        'POSTED',
        actor.userId,
        current,
        null,
        dto.reason || null,
        { inventoryDocumentId: inventoryDocument?.id || null, resolution: locked.resolution },
      );
    });
    const postedReturn = await this.getSupplierReturn(actor, id);
    // C-W2-B3 physical supplier-return Finance handoff.
    if (postedReturn?.inventoryDocumentId) {
      await this.financeBridge.captureInventoryStockDocumentHandoff(
        actor.businessId,
        String(postedReturn.inventoryDocumentId),
        { actorUserId: actor.userId, reason: 'Post physical Supplier Return to canonical Finance' },
      );
    }
    return postedReturn;
  }

  async reverseSupplierReturn(actor: ProcurementActor, id: string, dto: ProcurementRequestActionDto) {
    const current = await this.b2bSupplierReturnById(actor, id);
    await this.requireOutletPermission(actor, current.outletId, 'procurement.return.post');
    const reason = this.clean(dto.reason);
    if (!reason) throw new BadRequestException('Supplier Return reversal reason is required.');
    if (current.version !== dto.expectedVersion) throw new ConflictException('Supplier Return changed; refresh and retry.');
    if (current.status === 'REVERSED') return this.getSupplierReturn(actor, id);
    if (current.status !== 'POSTED') throw new ConflictException('Only posted Supplier Returns can be reversed.');
    if (current.resolutionStatus !== 'PENDING') {
      throw new ConflictException('Resolved Supplier Returns cannot be reversed. Correct the replacement or supplier credit through its owning workflow.');
    }
    if (!current.inventoryDocumentId) throw new ConflictException('Supplier Return Inventory document is missing.');
    await this.prisma.$transaction(async (tx) => {
      const inv = await tx.inventoryStockDocument.findFirst({
        where: { id: current.inventoryDocumentId, businessId: actor.businessId },
        select: { id: true, version: true, status: true },
      });
      if (!inv) throw new ConflictException('Supplier Return Inventory document was not found.');
      await this.inventoryAuthority.reverseProcurementSupplierReturnDocumentTx(
        tx,
        actor.businessId,
        inv.id,
        { version: inv.version, reason },
        { userId: actor.userId, role: actor.role },
      );
      const changed = await tx.$executeRaw(Prisma.sql`
        UPDATE "ProcurementSupplierReturn"
        SET "status"='REVERSED'::"ProcurementSupplierReturnStatus",
            "reversedAt"=CURRENT_TIMESTAMP,"reversedByUserId"=${actor.userId},"reversalReason"=${reason},
            "version"="version"+1,"updatedAt"=CURRENT_TIMESTAMP
        WHERE "id"=${id} AND "businessId"=${actor.businessId} AND "version"=${dto.expectedVersion}
      `);
      if (Number(changed) !== 1) throw new ConflictException('Supplier Return changed during reversal.');
      await this.audit(tx, actor.businessId, 'SUPPLIER_RETURN', id, 'REVERSED', actor.userId, current, null, reason);
    });
    // C-W2-B3 supplier-return reversal Finance handoff.
    const originalInventory = await this.prisma.inventoryStockDocument.findFirst({
      where: { id: current.inventoryDocumentId, businessId: actor.businessId },
      select: { reversalDocument: { select: { id: true } } },
    });
    if (originalInventory?.reversalDocument?.id) {
      await this.financeBridge.captureInventoryStockDocumentHandoff(
        actor.businessId,
        originalInventory.reversalDocument.id,
        { actorUserId: actor.userId, reason: 'Reverse physical Supplier Return in canonical Finance' },
      );
    }
    return this.getSupplierReturn(actor, id);
  }

  private async b2cSupplierCreditEconomicsTx(
    tx: Prisma.TransactionClient,
    actor: ProcurementActor,
    current: any,
  ) {
    const returnLines = await tx.$queryRaw<Array<any>>(Prisma.sql`
      SELECT
        rl."id",
        rl."goodsReceiptLineId",
        rl."purchaseOrderLineId",
        rl."inventoryItemId",
        rl."returnQuantity",
        rl."unitCost",
        i."name" AS "inventoryItemName"
      FROM "ProcurementSupplierReturnLine" rl
      JOIN "InventoryItem" i ON i."id" = rl."inventoryItemId"
      WHERE rl."supplierReturnId" = ${current.id}
      ORDER BY rl."sortOrder", rl."id"
    `);

    if (!returnLines.length) {
      throw new ConflictException('Supplier Return has no lines to credit.');
    }

    const billLines = await tx.$queryRaw<Array<any>>(Prisma.sql`
      SELECT
        bl."id" AS "supplierBillLineId",
        bl."purchaseOrderLineId",
        bl."inventoryItemId",
        bl."billedQuantity",
        bl."unitCost",
        bl."netAmount",
        bl."taxRate",
        bl."taxAmount",
        bl."grossAmount",
        b."id" AS "supplierBillId",
        b."billNumber",
        b."vendorInvoiceNumber",
        b."goodsReceiptIds",
        b."invoiceDate",
        b."createdAt"
      FROM "ProcurementSupplierBillLine" bl
      JOIN "ProcurementSupplierBill" b ON b."id" = bl."supplierBillId"
      JOIN "ProcurementFinanceHandoff" fh ON fh."supplierBillId" = b."id"
      WHERE b."businessId" = ${actor.businessId}
        AND b."purchaseOrderId" = ${current.purchaseOrderId}
        AND b."supplierId" = ${current.supplierId}
        AND b."status" = 'APPROVED'::"ProcurementSupplierBillStatus"
        AND fh."status" = 'POSTED'::"ProcurementFinanceHandoffStatus"
      ORDER BY b."invoiceDate", b."createdAt", b."id", bl."sortOrder", bl."id"
    `);

    const priorCredits = await tx.$queryRaw<Array<any>>(Prisma.sql`
      SELECT r."id", h."payload"
      FROM "ProcurementSupplierReturn" r
      LEFT JOIN "ProcurementSupplierReturnFinanceHandoff" h
        ON h."supplierReturnId" = r."id"
      WHERE r."businessId" = ${actor.businessId}
        AND r."goodsReceiptId" = ${current.goodsReceiptId}
        AND r."id" <> ${current.id}
        AND r."resolution" = 'SUPPLIER_CREDIT'::"ProcurementSupplierReturnResolution"
        AND r."resolutionStatus" = 'RESOLVED'::"ProcurementSupplierReturnResolutionStatus"
    `);

    const priorByBillLine = new Map<
      string,
      {
        quantity: Prisma.Decimal;
        netAmount: Prisma.Decimal;
        inputVatAmount: Prisma.Decimal;
      }
    >();

    for (const prior of priorCredits) {
      const payload =
        typeof prior.payload === 'string'
          ? JSON.parse(prior.payload)
          : prior.payload;
      const allocations =
        payload &&
        typeof payload === 'object' &&
        !Array.isArray(payload) &&
        payload.metadataSnapshot &&
        typeof payload.metadataSnapshot === 'object' &&
        !Array.isArray(payload.metadataSnapshot) &&
        Array.isArray(payload.metadataSnapshot.returnLineAllocations)
          ? payload.metadataSnapshot.returnLineAllocations
          : null;

      if (!allocations) {
        throw new ConflictException(
          'A prior resolved Supplier credit does not contain canonical bill-line allocation evidence. Review that credit before recording another return against this Goods Receipt.',
        );
      }

      for (const allocation of allocations) {
        const supplierBillLineId = this.clean(allocation?.supplierBillLineId);
        if (!supplierBillLineId) continue;

        const existing = priorByBillLine.get(supplierBillLineId) ?? {
          quantity: new Prisma.Decimal(0),
          netAmount: new Prisma.Decimal(0),
          inputVatAmount: new Prisma.Decimal(0),
        };
        existing.quantity = existing.quantity.add(
          new Prisma.Decimal(allocation.quantity || 0),
        );
        existing.netAmount = existing.netAmount.add(
          new Prisma.Decimal(allocation.netAmount || 0),
        );
        existing.inputVatAmount = existing.inputVatAmount.add(
          new Prisma.Decimal(allocation.inputVatAmount || 0),
        );
        priorByBillLine.set(supplierBillLineId, existing);
      }
    }

    const components: Array<any> = [];
    const returnLineAllocations: Array<any> = [];
    const billAllocationMap = new Map<string, Prisma.Decimal>();
    let netAmount = new Prisma.Decimal(0);
    let taxableAmount = new Prisma.Decimal(0);
    let nonTaxableAmount = new Prisma.Decimal(0);
    let inputVatAmount = new Prisma.Decimal(0);

    for (const returnLine of returnLines) {
      const matching = billLines.filter((billLine) => {
        if (
          String(billLine.purchaseOrderLineId) !==
          String(returnLine.purchaseOrderLineId)
        ) {
          return false;
        }

        const receiptIds = Array.isArray(billLine.goodsReceiptIds)
          ? billLine.goodsReceiptIds.map((value: unknown) => String(value))
          : [];

        return receiptIds.includes(String(current.goodsReceiptId));
      });

      if (matching.length !== 1) {
        throw new ConflictException(
          `Supplier credit for ${returnLine.inventoryItemName} requires one unambiguous Finance-posted Supplier Bill line tied to this Goods Receipt. Found ${matching.length}. Split/multi-bill return credits require explicit bill-line allocation before posting.`,
        );
      }

      const billLine = matching[0];
      const receiptIds = Array.isArray(billLine.goodsReceiptIds)
        ? billLine.goodsReceiptIds.map((value: unknown) => String(value))
        : [];

      if (receiptIds.length !== 1 || receiptIds[0] !== String(current.goodsReceiptId)) {
        throw new ConflictException(
          `Supplier credit for ${returnLine.inventoryItemName} is linked to a Supplier Bill spanning multiple Goods Receipts. Finance will not guess the tax/value allocation; use an explicitly allocated Supplier credit workflow.`,
        );
      }

      const prior = priorByBillLine.get(String(billLine.supplierBillLineId)) ?? {
        quantity: new Prisma.Decimal(0),
        netAmount: new Prisma.Decimal(0),
        inputVatAmount: new Prisma.Decimal(0),
      };

      const billedQuantity = new Prisma.Decimal(billLine.billedQuantity);
      const remainingQuantity = billedQuantity.sub(prior.quantity);
      const returnQuantity = new Prisma.Decimal(returnLine.returnQuantity);

      if (
        !remainingQuantity.greaterThan(0) ||
        returnQuantity.greaterThan(remainingQuantity)
      ) {
        throw new ConflictException(
          `Supplier credit quantity for ${returnLine.inventoryItemName} exceeds the remaining Finance-posted billed quantity ${remainingQuantity.toString()}.`,
        );
      }

      const originalNet = new Prisma.Decimal(billLine.netAmount).toDecimalPlaces(2);
      const originalVat = new Prisma.Decimal(billLine.taxAmount).toDecimalPlaces(2);
      const remainingNet = originalNet.sub(prior.netAmount).toDecimalPlaces(2);
      const remainingVat = originalVat
        .sub(prior.inputVatAmount)
        .toDecimalPlaces(2);

      let lineNet: Prisma.Decimal;
      let lineVat: Prisma.Decimal;

      if (returnQuantity.equals(remainingQuantity)) {
        lineNet = remainingNet;
        lineVat = remainingVat;
      } else {
        lineNet = returnQuantity
          .mul(new Prisma.Decimal(billLine.unitCost))
          .toDecimalPlaces(2);
        lineVat = lineNet
          .mul(new Prisma.Decimal(billLine.taxRate))
          .div(100)
          .toDecimalPlaces(2);

        if (lineNet.greaterThan(remainingNet) || lineVat.greaterThan(remainingVat)) {
          throw new ConflictException(
            `Supplier credit calculation for ${returnLine.inventoryItemName} exceeds the remaining billed economic value.`,
          );
        }
      }

      const lineGross = lineNet.add(lineVat).toDecimalPlaces(2);
      const taxRate = new Prisma.Decimal(billLine.taxRate);

      netAmount = netAmount.add(lineNet);
      inputVatAmount = inputVatAmount.add(lineVat);
      if (taxRate.greaterThan(0)) {
        taxableAmount = taxableAmount.add(lineNet);
      } else {
        nonTaxableAmount = nonTaxableAmount.add(lineNet);
      }

      billAllocationMap.set(
        String(billLine.supplierBillId),
        (
          billAllocationMap.get(String(billLine.supplierBillId)) ??
          new Prisma.Decimal(0)
        ).add(lineGross),
      );

      const allocation = {
        supplierReturnLineId: String(returnLine.id),
        goodsReceiptLineId: String(returnLine.goodsReceiptLineId),
        purchaseOrderLineId: String(returnLine.purchaseOrderLineId),
        inventoryItemId: String(returnLine.inventoryItemId),
        inventoryItemName: String(returnLine.inventoryItemName),
        supplierBillId: String(billLine.supplierBillId),
        supplierBillLineId: String(billLine.supplierBillLineId),
        billNumber: String(billLine.billNumber),
        vendorInvoiceNumber: billLine.vendorInvoiceNumber
          ? String(billLine.vendorInvoiceNumber)
          : null,
        quantity: returnQuantity.toString(),
        netAmount: lineNet.toFixed(2),
        taxRate: taxRate.toString(),
        inputVatAmount: lineVat.toFixed(2),
        grossAmount: lineGross.toFixed(2),
      };

      returnLineAllocations.push(allocation);
      components.push({
        code: 'INVENTORY_PURCHASE_RETURN',
        amount: lineNet.toFixed(2),
        taxTreatment: taxRate.greaterThan(0) ? 'TAXABLE' : 'NON_TAXABLE',
        taxRate: taxRate.toString(),
        metadata: allocation,
      });
    }

    netAmount = netAmount.toDecimalPlaces(2);
    taxableAmount = taxableAmount.toDecimalPlaces(2);
    nonTaxableAmount = nonTaxableAmount.toDecimalPlaces(2);
    inputVatAmount = inputVatAmount.toDecimalPlaces(2);
    const grossAmount = netAmount.add(inputVatAmount).toDecimalPlaces(2);

    if (!grossAmount.greaterThan(0)) {
      throw new ConflictException('Supplier credit economic value must be greater than zero.');
    }

    return {
      netAmount,
      taxableAmount,
      nonTaxableAmount,
      inputVatAmount,
      grossAmount,
      components,
      returnLineAllocations,
      ledgerAllocations: Array.from(billAllocationMap.entries()).map(
        ([supplierBillId, amount]) => ({
          supplierBillId,
          amount: amount.toDecimalPlaces(2).toFixed(2),
        }),
      ),
    };
  }

  async getSupplierReturnCreditPreview(
    actor: ProcurementActor,
    id: string,
  ) {
    const current = await this.b2bSupplierReturnById(actor, id);
    await this.requireOutletPermission(
      actor,
      current.outletId,
      'procurement.return.post',
    );

    if (
      current.status !== 'POSTED' ||
      current.resolution !== 'SUPPLIER_CREDIT' ||
      current.resolutionStatus !== 'PENDING'
    ) {
      throw new ConflictException(
        'Only an unresolved posted Supplier Credit return can preview its credit-note accounting.',
      );
    }

    const economics = await this.prisma.$transaction((tx) =>
      this.b2cSupplierCreditEconomicsTx(tx, actor, current),
    );

    return {
      returnId: current.id,
      returnNumber: current.returnNumber,
      supplierId: current.supplierId,
      supplierName: current.supplierName,
      operationalExpectedNetAmount: new Prisma.Decimal(
        current.expectedCreditAmount || 0,
      ).toFixed(2),
      netAmount: economics.netAmount.toFixed(2),
      taxableAmount: economics.taxableAmount.toFixed(2),
      nonTaxableAmount: economics.nonTaxableAmount.toFixed(2),
      inputVatAmount: economics.inputVatAmount.toFixed(2),
      grossAmount: economics.grossAmount.toFixed(2),
      returnLineAllocations: economics.returnLineAllocations,
    };
  }

  async recordSupplierReturnCredit(actor: ProcurementActor, id: string, dto: RecordProcurementSupplierCreditDto) {
    const current = await this.b2bSupplierReturnById(actor, id);
    await this.requireOutletPermission(actor, current.outletId, 'procurement.return.post');
    if (current.version !== dto.expectedVersion) throw new ConflictException('Supplier Return changed; refresh and retry.');
    if (current.status !== 'POSTED' || current.resolution !== 'SUPPLIER_CREDIT' || current.resolutionStatus !== 'PENDING') {
      throw new ConflictException('Only an unresolved posted Supplier Credit return can record a supplier credit note.');
    }
    const creditNoteNumber = this.clean(dto.creditNoteNumber)?.slice(0, 180);
    if (!creditNoteNumber) throw new BadRequestException('Supplier credit note number is required.');
    const suppliedCreditAmount = this.b2cRoundMoney(new Prisma.Decimal(dto.creditAmount || 0));
    if (suppliedCreditAmount.lte(0)) throw new BadRequestException('Supplier credit amount must be greater than zero.');
    const creditDate = dto.creditDate ? new Date(dto.creditDate) : new Date();
    if (Number.isNaN(creditDate.getTime())) throw new BadRequestException('creditDate is invalid.');

    await this.prisma.$transaction(async (tx) => {
      const duplicate = await tx.$queryRaw<Array<{ id: string }>>(Prisma.sql`
        SELECT "id" FROM "ProcurementSupplierReturn"
        WHERE "businessId"=${actor.businessId}
          AND "supplierId"=${current.supplierId}
          AND "supplierCreditNoteNumber"=${creditNoteNumber}
          AND "id" <> ${id}
        LIMIT 1
      `);
      if (duplicate[0]) throw new ConflictException('This supplier credit note has already been recorded.');

      const economics = await this.b2cSupplierCreditEconomicsTx(
        tx,
        actor,
        current,
      );

      if (!suppliedCreditAmount.equals(economics.grossAmount)) {
        throw new ConflictException(
          `Supplier credit note total must exactly match the Finance-posted returned value. Expected ${economics.grossAmount.toFixed(2)} (net ${economics.netAmount.toFixed(2)} + Input VAT ${economics.inputVatAmount.toFixed(2)}), received ${suppliedCreditAmount.toFixed(2)}. Resolve the supplier discrepancy before posting.`,
        );
      }

      const nextVersion = Number(current.version) + 1;
      const recordedAt = new Date();
      const eventType = 'SUPPLIER_DEBIT_NOTE_POSTED';
      const source = {
        module: 'PROCUREMENT' as const,
        documentType: 'SUPPLIER_DEBIT_NOTE',
        documentId: String(id),
        documentNumber: creditNoteNumber,
        sourceRevision: nextVersion,
      };
      const eventId = `PROCUREMENT-SUPPLIER-DEBIT-NOTE-${id}-V${nextVersion}`;
      const idempotencyKey = this.financeEventIdentity.buildIdempotencyKey({
        businessId: String(actor.businessId),
        eventType,
        source,
      });

      const payload = {
        schemaVersion: '1.0',
        eventId,
        businessId: actor.businessId,
        idempotencyKey,
        eventType,
        source,
        dates: {
          businessDate: creditDate.toISOString().slice(0, 10),
          postingDate: creditDate.toISOString().slice(0, 10),
          occurredAt: recordedAt.toISOString(),
        },
        currency: 'NPR',
        dimensions: {
          outletId: current.outletId || undefined,
        },
        counterparty: {
          kind: 'SUPPLIER',
          sourceEntityId: current.supplierId,
          nameSnapshot: current.supplierName || undefined,
        },
        totals: {
          netAmount: economics.netAmount.toFixed(2),
          taxableAmount: economics.taxableAmount.toFixed(2),
          nonTaxableAmount: economics.nonTaxableAmount.toFixed(2),
          inputVatAmount: economics.inputVatAmount.toFixed(2),
          grossAmount: economics.grossAmount.toFixed(2),
        },
        components: economics.components,
        metadataSnapshot: {
          supplierReturnId: id,
          returnNumber: current.returnNumber,
          supplierCreditNoteNumber: creditNoteNumber,
          purchaseOrderId: current.purchaseOrderId,
          goodsReceiptId: current.goodsReceiptId,
          inventoryDocumentId: current.inventoryDocumentId,
          returnLineAllocations: economics.returnLineAllocations,
        },
      };

      const payableCredit = await this.supplierPayableBridge.postSupplierCreditTx(
        tx,
        {
          businessId: actor.businessId,
          outletId: current.outletId,
          supplierId: current.supplierId,
          supplierReturnId: id,
          returnNumber: current.returnNumber,
          creditNoteNumber,
          creditAmount: economics.grossAmount,
          allocations: economics.ledgerAllocations,
          note: `Supplier Return ${current.returnNumber}`,
        },
        { userId: actor.userId },
      );

      const changed = await tx.$executeRaw(Prisma.sql`
        UPDATE "ProcurementSupplierReturn"
        SET "supplierCreditNoteNumber"=${creditNoteNumber},
            "supplierCreditAmount"=${economics.grossAmount},
            "supplierCreditDate"=${creditDate},
            "resolutionStatus"='RESOLVED'::"ProcurementSupplierReturnResolutionStatus",
            "version"="version"+1,
            "updatedAt"=CURRENT_TIMESTAMP
        WHERE "id"=${id}
          AND "businessId"=${actor.businessId}
          AND "version"=${dto.expectedVersion}
      `);
      if (Number(changed) !== 1) {
        throw new ConflictException('Supplier Return changed while recording credit.');
      }

      await tx.$executeRaw(Prisma.sql`
        INSERT INTO "ProcurementSupplierReturnFinanceHandoff"
          ("id","businessId","supplierReturnId","eventType","eventId","idempotencyKey","sourceVersion","payload","status","createdAt","updatedAt")
        VALUES
          (${randomUUID()},${actor.businessId},${id},${eventType},${eventId},${idempotencyKey},${nextVersion},
           CAST(${this.json(payload)} AS jsonb),'READY'::"ProcurementFinanceHandoffStatus",CURRENT_TIMESTAMP,CURRENT_TIMESTAMP)
        ON CONFLICT ("supplierReturnId")
        DO UPDATE SET
          "eventType"=EXCLUDED."eventType",
          "eventId"=EXCLUDED."eventId",
          "idempotencyKey"=EXCLUDED."idempotencyKey",
          "sourceVersion"=EXCLUDED."sourceVersion",
          "payload"=EXCLUDED."payload",
          "status"='READY'::"ProcurementFinanceHandoffStatus",
          "acceptedAccountingEventId"=NULL,
          "postedJournalId"=NULL,
          "failureMessage"=NULL,
          "updatedAt"=CURRENT_TIMESTAMP
      `);

      await this.audit(
        tx,
        actor.businessId,
        'SUPPLIER_RETURN',
        id,
        'SUPPLIER_CREDIT_RECORDED',
        actor.userId,
        current,
        payload,
        dto.reason || null,
        {
          financeEventType: eventType,
          canonicalFinanceIdempotencyKey: idempotencyKey,
          ledgerAccountId: payableCredit.accountId,
          ledgerEntryId: payableCredit.ledgerEntryId,
          ledgerAllocatedAmount: payableCredit.allocatedAmount,
          ledgerUnallocatedAmount: payableCredit.unallocatedAmount,
          ledgerBalanceAfter: payableCredit.balanceAfter,
          exactFinanceNetAmount: economics.netAmount.toFixed(2),
          exactFinanceInputVatAmount: economics.inputVatAmount.toFixed(2),
          exactFinanceGrossAmount: economics.grossAmount.toFixed(2),
        },
      );
    });

    await this.financeBridge.captureProcurementSupplierReturnHandoff(
      actor.businessId,
      id,
      {
        actorUserId: actor.userId,
        reason: 'Post resolved Procurement Supplier Return credit to canonical Finance',
      },
    );

    return this.getSupplierReturn(actor, id);
  }

  async retrySupplierReturnFinance(actor: ProcurementActor, id: string) {
    const current = await this.b2bSupplierReturnById(actor, id);
    await this.requireOutletPermission(
      actor,
      current.outletId,
      'procurement.return.post',
    );

    if (
      current.status !== 'POSTED' ||
      current.resolution !== 'SUPPLIER_CREDIT' ||
      current.resolutionStatus !== 'RESOLVED'
    ) {
      throw new ConflictException(
        'Only a resolved posted Supplier Credit return can retry its Finance handoff.',
      );
    }

    const result = await this.financeBridge.captureProcurementSupplierReturnHandoff(
      actor.businessId,
      id,
      {
        actorUserId: actor.userId,
        reason: 'Retry resolved Procurement Supplier Return credit Finance handoff',
      },
    );

    return {
      finance: result,
      supplierReturn: await this.getSupplierReturn(actor, id),
    };
  }

  async receiveSupplierReturnReplacement(
    actor: ProcurementActor,
    id: string,
    dto: ReceiveProcurementSupplierReplacementDto,
  ) {
    const current = await this.b2bSupplierReturnById(actor, id);
    await this.requireOutletPermission(actor, current.outletId, 'procurement.return.post');
    if (current.version !== dto.expectedVersion) throw new ConflictException('Supplier Return changed; refresh and retry.');
    if (current.status !== 'POSTED' || current.resolution !== 'REPLACEMENT' || current.resolutionStatus !== 'PENDING') {
      throw new ConflictException('Only an unresolved posted replacement return can receive replacement stock.');
    }
    if (!dto.lines?.length) throw new BadRequestException('Replacement receipt requires return lines.');
    const replacementReceiptDate = dto.receiptDate ? new Date(dto.receiptDate) : new Date();
    if (Number.isNaN(replacementReceiptDate.getTime())) {
      throw new BadRequestException('receiptDate is invalid.');
    }
    const replacementSupplierDeliveryNote = this.clean(dto.supplierDeliveryNote)?.slice(0, 180) || null;
    const replacementNotes = this.clean(dto.notes)?.slice(0, 1000) || null;

    await this.prisma.$transaction(async (tx) => {
      const returnLines = await tx.$queryRaw<Array<any>>(Prisma.sql`
        SELECT rl.*, i."name" AS "inventoryItemName", i."batchTracking", i."expiryTracking"
        FROM "ProcurementSupplierReturnLine" rl
        JOIN "InventoryItem" i ON i."id"=rl."inventoryItemId"
        WHERE rl."supplierReturnId"=${id}
        ORDER BY rl."sortOrder", rl."id"
      `);
      const provided = new Map(dto.lines.map((line) => [this.clean(line.supplierReturnLineId), line]));
      if (provided.size !== returnLines.length || returnLines.some((line) => !provided.has(String(line.id)))) {
        throw new BadRequestException('Replacement receipt must resolve every Supplier Return line together.');
      }
      const inventoryLines: Array<any> = [];
      for (const line of returnLines) {
        const input = provided.get(String(line.id))!;
        const received = new Prisma.Decimal(input.receivedQuantity || 0);
        if (!received.equals(new Prisma.Decimal(line.returnQuantity))) {
          throw new BadRequestException(`Replacement quantity for ${line.inventoryItemName} must equal the returned quantity ${line.returnQuantity}.`);
        }
        const expiry = input.expiryDate ? new Date(input.expiryDate) : null;
        if (expiry && Number.isNaN(expiry.getTime())) throw new BadRequestException(`Expiry date is invalid for ${line.inventoryItemName}.`);
        const stockUnitCost = await this.b2bStockUnitCost(
          actor.businessId,
          line.inventoryItemId,
          line.sourceUnitId,
          new Prisma.Decimal(line.unitCost),
        );
        inventoryLines.push({
          supplierReturnLineId: line.id,
          itemId: line.inventoryItemId,
          destinationLocationId:
            line.sourceLocationId || current.sourceLocationId,
          sourceUnitId: line.sourceUnitId,
          quantity: received,
          stockUnitCost,
          batchNo: this.clean(input.batchNo),
          expiryDate: expiry,
          note: this.clean(dto.notes),
        });
      }
      const inventoryDocument = await this.inventoryAuthority.postProcurementSupplierReplacementDocumentTx(
        tx,
        actor.businessId,
        id,
        current.supplierId,
        {
          receiptDate: replacementReceiptDate,
          supplierDeliveryNote: replacementSupplierDeliveryNote,
          notes: replacementNotes,
        },
        inventoryLines,
        { userId: actor.userId, role: actor.role },
      );
      const changed = await tx.$executeRaw(Prisma.sql`
        UPDATE "ProcurementSupplierReturn"
        SET "replacementInventoryDocumentId"=${inventoryDocument?.id || null},
            "replacementReceiptDate"=${replacementReceiptDate},
            "replacementSupplierDeliveryNote"=${replacementSupplierDeliveryNote},
            "replacementNotes"=${replacementNotes},
            "replacementReceivedAt"=CURRENT_TIMESTAMP,"replacementReceivedByUserId"=${actor.userId},
            "resolutionStatus"='RESOLVED'::"ProcurementSupplierReturnResolutionStatus",
            "version"="version"+1,"updatedAt"=CURRENT_TIMESTAMP
        WHERE "id"=${id} AND "businessId"=${actor.businessId} AND "version"=${dto.expectedVersion}
      `);
      if (Number(changed) !== 1) throw new ConflictException('Supplier Return changed while receiving replacement.');
      await this.audit(
        tx,
        actor.businessId,
        'SUPPLIER_RETURN',
        id,
        'REPLACEMENT_RECEIVED',
        actor.userId,
        current,
        null,
        dto.reason || null,
        { replacementInventoryDocumentId: inventoryDocument?.id || null },
      );
    });
    const resolvedReturn = await this.getSupplierReturn(actor, id);
    // C-W2-B3 supplier-replacement Finance handoff.
    if (resolvedReturn?.replacementInventoryDocumentId) {
      await this.financeBridge.captureInventoryStockDocumentHandoff(
        actor.businessId,
        String(resolvedReturn.replacementInventoryDocumentId),
        { actorUserId: actor.userId, reason: 'Post Supplier replacement receipt to canonical Finance' },
      );
    }
    return resolvedReturn;
  }

  private b2cRoundMoney(value: Prisma.Decimal) {
    return value.toDecimalPlaces(2);
  }

  private async b2cVatRateAuthorityTx(
    tx: Prisma.TransactionClient,
    businessId: string,
  ) {
    // Nepal's current standard VAT rate is 13%. Procurement does not own the
    // fiscal profile; it reads BusinessTaxProfile and refuses to silently use
    // a conflicting configured rate for a standard-VAT Supplier Bill.
    const statutoryRate = new Prisma.Decimal(13);
    const rows = await tx.$queryRaw<
      Array<{ defaultVatRate: Prisma.Decimal | null }>
    >(Prisma.sql`
      SELECT "defaultVatRate"
      FROM "BusinessTaxProfile"
      WHERE "businessId" = ${businessId}
      LIMIT 1
    `);

    if (!rows.length) {
      return {
        rate: statutoryRate,
        configuredRate: null as Prisma.Decimal | null,
        authority: 'NEPAL_STATUTORY_FALLBACK' as const,
        profileCompliant: true,
      };
    }

    const configuredRate = new Prisma.Decimal(rows[0].defaultVatRate || 0);
    return {
      rate: configuredRate.equals(statutoryRate)
        ? configuredRate
        : statutoryRate,
      configuredRate,
      authority: 'BUSINESS_TAX_PROFILE' as const,
      profileCompliant: configuredRate.equals(statutoryRate),
    };
  }

  private async b2cBillMatchPolicyTx(
    tx: Prisma.TransactionClient,
    purchaseOrderId: string,
  ) {
    const rows = await tx.$queryRaw<Array<any>>(Prisma.sql`
      SELECT "subtotal", "discountAmount", "taxAmount", "supplierId"
      FROM "ProcurementPurchaseOrder"
      WHERE "id" = ${purchaseOrderId}
      LIMIT 1
    `);
    const po = rows[0];
    if (!po) throw new NotFoundException('Purchase order not found');

    const subtotal = new Prisma.Decimal(po.subtotal || 0);
    const discountAmount = new Prisma.Decimal(po.discountAmount || 0);
    const taxAmount = new Prisma.Decimal(po.taxAmount || 0);
    const discountRatio = subtotal.greaterThan(0)
      ? Prisma.Decimal.min(discountAmount.div(subtotal), new Prisma.Decimal(1))
      : new Prisma.Decimal(0);
    const discountedTaxableBase = Prisma.Decimal.max(
      subtotal.minus(discountAmount),
      new Prisma.Decimal(0),
    );
    const expectedTaxRate = discountedTaxableBase.greaterThan(0)
      ? taxAmount.div(discountedTaxableBase).mul(100)
      : new Prisma.Decimal(0);

    return {
      discountRatio,
      expectedTaxRate,
      taxExpectationAuthoritative: Boolean(po.supplierId),
      quantityExcessTolerance: new Prisma.Decimal(0),
      unitRateTolerance: this.supplierBillPriceTolerance,
      taxRateTolerance: this.supplierBillTaxRateTolerance,
    };
  }

  private async b2cPriorBilledQuantityMap(
    tx: Prisma.TransactionClient,
    actor: ProcurementActor,
    purchaseOrderId: string,
    currentBillId?: string | null,
  ) {
    const prior = await tx.$queryRaw<Array<{ purchaseOrderLineId: string; billedQuantity: Prisma.Decimal }>>(Prisma.sql`
      SELECT bl."purchaseOrderLineId", COALESCE(SUM(bl."billedQuantity"), 0)::numeric AS "billedQuantity"
      FROM "ProcurementSupplierBillLine" bl
      JOIN "ProcurementSupplierBill" b ON b."id" = bl."supplierBillId"
      WHERE b."businessId" = ${actor.businessId}
        AND b."purchaseOrderId" = ${purchaseOrderId}
        AND b."status" IN (
          'SUBMITTED'::"ProcurementSupplierBillStatus",
          'VARIANCE_REVIEW'::"ProcurementSupplierBillStatus",
          'APPROVED'::"ProcurementSupplierBillStatus"
        )
        AND (${currentBillId || null}::text IS NULL OR b."id" <> ${currentBillId || null})
      GROUP BY bl."purchaseOrderLineId"
    `);
    return new Map(
      prior.map((row) => [String(row.purchaseOrderLineId), new Prisma.Decimal(row.billedQuantity)]),
    );
  }

  async prepareSupplierBill(actor: ProcurementActor, purchaseOrderId: string) {
    const po = await this.b2bPoById(actor, purchaseOrderId);
    await this.requireOutletPermission(actor, po.outletId, 'procurement.bill.create');
    if (!['ISSUED', 'PARTIALLY_RECEIVED', 'RECEIVED', 'CLOSED'].includes(po.status)) {
      throw new ConflictException('Supplier bills require an issued or received purchase order');
    }

    return this.prisma.$transaction(async (tx) => {
      const policy = await this.b2cBillMatchPolicyTx(tx, purchaseOrderId);
      const vatAuthority = await this.b2cVatRateAuthorityTx(
        tx,
        actor.businessId,
      );
      const priorMap = await this.b2cPriorBilledQuantityMap(tx, actor, purchaseOrderId);
      const poLines = await tx.$queryRaw<Array<any>>(Prisma.sql`
        SELECT
          pol.*,
          i."name" AS "inventoryItemName",
          COALESCE((
            SELECT
              SUM(gl."receivedQuantity" * gl."unitCost") /
              NULLIF(SUM(gl."commercialQuantityEquivalent"), 0)
            FROM "ProcurementGoodsReceiptLine" gl
            JOIN "ProcurementGoodsReceipt" gr ON gr."id" = gl."goodsReceiptId"
            WHERE gl."purchaseOrderLineId" = pol."id"
              AND gl."componentType" = 'PURCHASED'
              AND gl."commercialQuantityEquivalent" > 0
              AND gr."status" = 'POSTED'::"ProcurementGoodsReceiptStatus"
          ), 0)::numeric AS "receivedUnitCost"
        FROM "ProcurementPurchaseOrderLine" pol
        LEFT JOIN "InventoryItem" i ON i."id" = pol."inventoryItemId"
        WHERE pol."purchaseOrderId" = ${purchaseOrderId}
        ORDER BY pol."sortOrder", pol."id"
      `);

      const lines = poLines.map((line) => {
        const orderedQuantity = new Prisma.Decimal(line.orderedQuantity || 0);
        const notSuppliedQuantity = new Prisma.Decimal(line.notSuppliedQuantity || 0);
        const effectiveOrderedQuantity = Prisma.Decimal.max(
          orderedQuantity.minus(notSuppliedQuantity),
          new Prisma.Decimal(0),
        );
        const receivedQuantity = new Prisma.Decimal(line.receivedQuantity || 0);
        const previouslyBilledQuantity = priorMap.get(String(line.id)) ?? new Prisma.Decimal(0);
        const matchBasis = line.inventoryItemId ? 'THREE_WAY' : 'TWO_WAY';
        const matchBasisQuantity = line.inventoryItemId ? receivedQuantity : effectiveOrderedQuantity;
        const remaining = matchBasisQuantity.minus(previouslyBilledQuantity);
        const availableToBillQuantity = Prisma.Decimal.max(remaining, new Prisma.Decimal(0));
        const remainingOrderedQuantity = Prisma.Decimal.max(
          effectiveOrderedQuantity.minus(previouslyBilledQuantity),
          new Prisma.Decimal(0),
        );
        const rawPoUnitCost = policy.taxExpectationAuthoritative
          ? new Prisma.Decimal(line.unitCost || 0)
          : new Prisma.Decimal(line.receivedUnitCost || line.unitCost || 0);
        const expectedUnitCost = rawPoUnitCost.mul(
          new Prisma.Decimal(1).minus(policy.discountRatio),
        );
        return {
          purchaseOrderLineId: String(line.id),
          inventoryItemId: line.inventoryItemId ? String(line.inventoryItemId) : null,
          purchaseClass: String(line.purchaseClass || (line.inventoryItemId ? 'STOCK' : 'NON_STOCK_EXPENSE')),
          description: String(line.inventoryItemName || line.description || 'Purchase line'),
          unitLabel: line.unitLabel ? String(line.unitLabel) : null,
          matchBasis,
          orderedQuantity: orderedQuantity.toString(),
          notSuppliedQuantity: notSuppliedQuantity.toString(),
          effectiveOrderedQuantity: effectiveOrderedQuantity.toString(),
          receivedQuantity: receivedQuantity.toString(),
          previouslyBilledQuantity: previouslyBilledQuantity.toString(),
          availableToBillQuantity: availableToBillQuantity.toString(),
          remainingOrderedQuantity: remainingOrderedQuantity.toString(),
          rawPoUnitCost: rawPoUnitCost.toDecimalPlaces(6).toString(),
          expectedUnitCost: expectedUnitCost.toDecimalPlaces(6).toString(),
          expectedTaxRate: policy.expectedTaxRate.toDecimalPlaces(6).toString(),
          taxExpectationAuthoritative: policy.taxExpectationAuthoritative,
        };
      });

      if (!lines.some((line) => new Prisma.Decimal(line.remainingOrderedQuantity).greaterThan(0))) {
        throw new ConflictException('This Purchase Order has no remaining quantity available to invoice.');
      }

      const receipts = await tx.$queryRaw<Array<any>>(Prisma.sql`
        SELECT gr."id", gr."receiptNumber", gr."receiptDate", gr."status"::text AS "status",
               loc."name" AS "destinationLocationName"
        FROM "ProcurementGoodsReceipt" gr
        JOIN "InventoryLocation" loc ON loc."id" = gr."destinationLocationId"
        WHERE gr."businessId" = ${actor.businessId}
          AND gr."purchaseOrderId" = ${purchaseOrderId}
          AND gr."status" = 'POSTED'::"ProcurementGoodsReceiptStatus"
        ORDER BY gr."receiptDate", gr."receiptNumber"
      `);

      return {
        standardVatRate: vatAuthority.rate.toDecimalPlaces(6).toString(),
        configuredVatRate: vatAuthority.configuredRate
          ? vatAuthority.configuredRate.toDecimalPlaces(6).toString()
          : null,
        vatRateAuthority: vatAuthority.authority,
        vatRateProfileCompliant: vatAuthority.profileCompliant,
        purchaseOrder: {
          id: po.id,
          poNumber: po.poNumber,
          supplierId: po.supplierId,
          supplierName: po.supplierName,
          currency: po.currency || 'NPR',
          outletId: po.outletId || null,
          subtotal: new Prisma.Decimal(po.subtotal || 0).toString(),
          discountAmount: new Prisma.Decimal(po.discountAmount || 0).toString(),
          taxAmount: new Prisma.Decimal(po.taxAmount || 0).toString(),
          totalAmount: new Prisma.Decimal(po.totalAmount || 0).toString(),
        },
        receipts,
        matchPolicy: {
          quantityExcessTolerance: policy.quantityExcessTolerance.toString(),
          unitRateTolerance: policy.unitRateTolerance.toString(),
          taxRateTolerance: policy.taxRateTolerance.toString(),
          proportionalDiscountApplied: policy.discountRatio.greaterThan(0),
          discountRatio: policy.discountRatio.toDecimalPlaces(8).toString(),
          expectedTaxRate: policy.expectedTaxRate.toDecimalPlaces(6).toString(),
          taxExpectationAuthoritative: policy.taxExpectationAuthoritative,
        },
        lines,
      };
    });
  }

  private async b2cPrepareBillLines(
    tx: Prisma.TransactionClient,
    actor: ProcurementActor,
    purchaseOrderId: string,
    lines: Array<{
      purchaseOrderLineId: string;
      billedQuantity: number;
      unitCost: number;
      taxRate?: number;
      taxTreatment?: string;
      priceBasis?: string;
      note?: string;
    }>,
    currentBillId?: string | null,
    documentType = 'VAT_INVOICE',
    defaultTaxTreatment?: string | null,
    defaultPriceBasis?: string | null,
  ) {
    if (!lines.length) throw new BadRequestException('Supplier bill requires at least one line');
    const ids = lines.map((line) => this.clean(line.purchaseOrderLineId)).filter(Boolean) as string[];
    if (ids.length !== lines.length || new Set(ids).size !== ids.length) {
      throw new BadRequestException('Supplier bill purchase-order lines must be unique');
    }

    const poLines = await tx.$queryRaw<Array<any>>(Prisma.sql`
      SELECT
        pol.*,
        i."name" AS "inventoryItemName",
        COALESCE((
          SELECT
            SUM(gl."receivedQuantity" * gl."unitCost") /
            NULLIF(SUM(gl."commercialQuantityEquivalent"), 0)
          FROM "ProcurementGoodsReceiptLine" gl
          JOIN "ProcurementGoodsReceipt" gr ON gr."id" = gl."goodsReceiptId"
          WHERE gl."purchaseOrderLineId" = pol."id"
            AND gl."componentType" = 'PURCHASED'
            AND gl."commercialQuantityEquivalent" > 0
            AND gr."status" = 'POSTED'::"ProcurementGoodsReceiptStatus"
        ), 0)::numeric AS "receivedUnitCost"
      FROM "ProcurementPurchaseOrderLine" pol
      LEFT JOIN "InventoryItem" i ON i."id" = pol."inventoryItemId"
      WHERE pol."purchaseOrderId" = ${purchaseOrderId}
        AND pol."id" IN (${Prisma.join(ids)})
      ORDER BY pol."sortOrder", pol."id"
    `);
    if (poLines.length !== lines.length) {
      throw new BadRequestException(
        'One or more supplier bill lines do not belong to the selected purchase order',
      );
    }

    const map = new Map(poLines.map((row) => [String(row.id), row]));
    const priorMap = await this.b2cPriorBilledQuantityMap(
      tx,
      actor,
      purchaseOrderId,
      currentBillId,
    );
    const policy = await this.b2cBillMatchPolicyTx(tx, purchaseOrderId);
    const normalizedDocumentType = String(documentType || 'VAT_INVOICE').toUpperCase();
    const normalizedDefaultTaxTreatment = String(defaultTaxTreatment || '')
      .trim()
      .toUpperCase();
    const normalizedDefaultPriceBasis = String(defaultPriceBasis || '')
      .trim()
      .toUpperCase();
    if (normalizedDefaultTaxTreatment === 'LEGACY_UNCLASSIFIED_ZERO') {
      throw new BadRequestException(
        'Historical VAT 0% classification requires review. Choose VAT exempt or zero-rated explicitly before saving this Supplier Bill.',
      );
    }
    const vatAuthority = await this.b2cVatRateAuthorityTx(
      tx,
      actor.businessId,
    );
    const standardVatRate = vatAuthority.rate;
    const vatDivisor = new Prisma.Decimal(100).add(standardVatRate);

    let subtotal = new Prisma.Decimal(0);
    let taxableAmount = new Prisma.Decimal(0);
    let nonTaxableAmount = new Prisma.Decimal(0);
    let taxAmount = new Prisma.Decimal(0);
    let totalAmount = new Prisma.Decimal(0);
    let hasVariance = false;

    const prepared = lines.map((line, index) => {
      const poLine = map.get(ids[index]);
      const billedQuantity = new Prisma.Decimal(line.billedQuantity);
      const enteredUnitCost = new Prisma.Decimal(line.unitCost);

      if (!billedQuantity.greaterThan(0)) {
        throw new BadRequestException(
          `Supplier bill line ${index + 1} quantity must be positive`,
        );
      }
      if (enteredUnitCost.lessThan(0)) {
        throw new BadRequestException(
          `Supplier bill line ${index + 1} unit cost cannot be negative`,
        );
      }

      const legacyTaxRate = new Prisma.Decimal(line.taxRate ?? 0);
      const requestedTaxTreatment = String(line.taxTreatment || '')
        .trim()
        .toUpperCase();
      if (requestedTaxTreatment === 'LEGACY_UNCLASSIFIED_ZERO') {
        throw new BadRequestException(
          `Supplier bill line ${index + 1}: historical VAT 0% classification requires review. Choose VAT exempt or zero-rated explicitly.`,
        );
      }
      const validTaxTreatments = [
        'STANDARD_VAT',
        'VAT_EXEMPT',
        'ZERO_RATED',
        'NON_VAT',
      ];
      const taxTreatment = validTaxTreatments.includes(requestedTaxTreatment)
        ? requestedTaxTreatment
        : validTaxTreatments.includes(normalizedDefaultTaxTreatment)
          ? normalizedDefaultTaxTreatment
          : legacyTaxRate.greaterThan(0)
            ? 'STANDARD_VAT'
            : normalizedDocumentType === 'VAT_INVOICE'
              ? 'STANDARD_VAT'
              : 'NON_VAT';

      if (taxTreatment === 'STANDARD_VAT' && !vatAuthority.profileCompliant) {
        throw new ConflictException(
          `Business Tax Profile VAT rate is ${vatAuthority.configuredRate?.toString() || 'not configured'}%. Nepal standard VAT is currently 13%. Correct the Fiscal Business Tax Profile before recording a standard-VAT Supplier Bill.`,
        );
      }

      if (
        normalizedDocumentType !== 'VAT_INVOICE' &&
        taxTreatment !== 'NON_VAT'
      ) {
        throw new BadRequestException(
          `Supplier bill line ${index + 1}: non-VAT documents must use Non-VAT tax treatment`,
        );
      }
      if (
        normalizedDocumentType === 'VAT_INVOICE' &&
        taxTreatment === 'NON_VAT'
      ) {
        throw new BadRequestException(
          `Supplier bill line ${index + 1}: VAT invoices must use standard VAT, VAT exempt, or zero-rated treatment`,
        );
      }

      const requestedPriceBasis = String(line.priceBasis || '')
        .trim()
        .toUpperCase();
      const priceBasis =
        taxTreatment === 'STANDARD_VAT'
          ? requestedPriceBasis === 'VAT_INCLUDED' ||
            (requestedPriceBasis !== 'VAT_EXCLUDED' &&
              normalizedDefaultPriceBasis === 'VAT_INCLUDED')
            ? 'VAT_INCLUDED'
            : 'VAT_EXCLUDED'
          : 'NOT_APPLICABLE';
      const taxRate =
        taxTreatment === 'STANDARD_VAT'
          ? standardVatRate
          : new Prisma.Decimal(0);

      const orderedQuantity = new Prisma.Decimal(poLine.orderedQuantity);
      const notSuppliedQuantity = new Prisma.Decimal(
        poLine.notSuppliedQuantity || 0,
      );
      const effectiveOrderedQuantity = Prisma.Decimal.max(
        orderedQuantity.minus(notSuppliedQuantity),
        new Prisma.Decimal(0),
      );
      const receivedQuantity = new Prisma.Decimal(poLine.receivedQuantity);
      const previouslyBilledQuantity =
        priorMap.get(String(poLine.id)) ?? new Prisma.Decimal(0);
      const matchBasis = poLine.inventoryItemId ? 'THREE_WAY' : 'TWO_WAY';
      const matchBasisQuantity = poLine.inventoryItemId
        ? receivedQuantity
        : effectiveOrderedQuantity;
      const remainingToBill = matchBasisQuantity.minus(
        previouslyBilledQuantity,
      );
      const availableToBillQuantity = remainingToBill.greaterThan(0)
        ? remainingToBill
        : new Prisma.Decimal(0);

      if (
        poLine.inventoryItemId &&
        billedQuantity.greaterThan(availableToBillQuantity)
      ) {
        throw new ConflictException(
          `Supplier bill line ${index + 1} quantity ${billedQuantity.toString()} exceeds eligible posted received quantity ${availableToBillQuantity.toString()}`,
        );
      }

      const quantityVariance = billedQuantity.greaterThan(
        availableToBillQuantity,
      )
        ? billedQuantity.minus(availableToBillQuantity)
        : new Prisma.Decimal(0);

      const rawPoUnitCost = policy.taxExpectationAuthoritative
        ? new Prisma.Decimal(poLine.unitCost || 0)
        : new Prisma.Decimal(
            poLine.receivedUnitCost || poLine.unitCost || 0,
          );
      const expectedUnitCost = rawPoUnitCost.mul(
        new Prisma.Decimal(1).minus(policy.discountRatio),
      );

      let normalizedNetUnitCost = enteredUnitCost;
      let lineNet = new Prisma.Decimal(0);
      let lineTax = new Prisma.Decimal(0);
      let lineGross = new Prisma.Decimal(0);

      if (
        taxTreatment === 'STANDARD_VAT' &&
        priceBasis === 'VAT_INCLUDED'
      ) {
        const enteredGross = this.b2cRoundMoney(
          billedQuantity.mul(enteredUnitCost),
        );
        lineNet = this.b2cRoundMoney(
          enteredGross.mul(100).div(vatDivisor),
        );
        lineTax = enteredGross.minus(lineNet);
        lineGross = enteredGross;
        normalizedNetUnitCost = enteredUnitCost
          .mul(100)
          .div(vatDivisor)
          .toDecimalPlaces(6);
      } else if (taxTreatment === 'STANDARD_VAT') {
        lineNet = this.b2cRoundMoney(
          billedQuantity.mul(enteredUnitCost),
        );
        lineTax = this.b2cRoundMoney(
          lineNet.mul(standardVatRate).div(100),
        );
        lineGross = lineNet.add(lineTax);
        normalizedNetUnitCost = enteredUnitCost.toDecimalPlaces(6);
      } else {
        lineNet = this.b2cRoundMoney(
          billedQuantity.mul(enteredUnitCost),
        );
        lineTax = new Prisma.Decimal(0);
        lineGross = lineNet;
        normalizedNetUnitCost = enteredUnitCost.toDecimalPlaces(6);
      }

      // Receiving rate is the Inventory valuation basis. Supplier-document
      // comparison therefore uses the normalized net cost: VAT-included prices
      // are first reduced to their pre-VAT value, while VAT-excluded and
      // non-VAT prices already equal their net valuation basis.
      const comparisonUnitCost = normalizedNetUnitCost;
      const priceVariance = comparisonUnitCost.minus(expectedUnitCost);
      const taxRateVariance = taxRate.minus(policy.expectedTaxRate);
      const quantityOutsideTolerance = quantityVariance.greaterThan(
        policy.quantityExcessTolerance,
      );
      const priceOutsideTolerance = priceVariance
        .abs()
        .greaterThan(policy.unitRateTolerance);
      const taxOutsideTolerance =
        policy.taxExpectationAuthoritative &&
        taxRateVariance.abs().greaterThan(policy.taxRateTolerance);
      const lineVariance =
        quantityOutsideTolerance ||
        priceOutsideTolerance ||
        taxOutsideTolerance;
      if (lineVariance) hasVariance = true;

      subtotal = subtotal.add(lineNet);
      if (
        taxTreatment === 'STANDARD_VAT' ||
        taxTreatment === 'ZERO_RATED'
      ) {
        taxableAmount = taxableAmount.add(lineNet);
      } else {
        nonTaxableAmount = nonTaxableAmount.add(lineNet);
      }
      taxAmount = taxAmount.add(lineTax);
      totalAmount = totalAmount.add(lineGross);

      return {
        id: randomUUID(),
        purchaseOrderLineId: String(poLine.id),
        inventoryItemId: poLine.inventoryItemId
          ? String(poLine.inventoryItemId)
          : null,
        purchaseClass: String(
          poLine.purchaseClass ||
            (poLine.inventoryItemId ? 'STOCK' : 'NON_STOCK_EXPENSE'),
        ),
        description: String(
          poLine.inventoryItemName ||
            poLine.description ||
            'Purchase line',
        ),
        unitLabel: poLine.unitLabel ? String(poLine.unitLabel) : null,
        billedQuantity,
        unitCost: normalizedNetUnitCost,
        enteredUnitCost,
        taxTreatment,
        priceBasis,
        netAmount: lineNet,
        taxableAmount:
          taxTreatment === 'STANDARD_VAT' ||
          taxTreatment === 'ZERO_RATED'
            ? lineNet
            : new Prisma.Decimal(0),
        nonTaxableAmount:
          taxTreatment === 'VAT_EXEMPT' ||
          taxTreatment === 'NON_VAT'
            ? lineNet
            : new Prisma.Decimal(0),
        taxRate,
        taxAmount: lineTax,
        grossAmount: lineGross,
        orderedQuantitySnapshot: orderedQuantity,
        receivedQuantitySnapshot: receivedQuantity,
        previouslyBilledQuantitySnapshot: previouslyBilledQuantity,
        availableToBillQuantitySnapshot: availableToBillQuantity,
        poUnitCostSnapshot: expectedUnitCost,
        quantityVariance,
        priceVariance,
        taxRateVariance,
        expectedTaxRate: policy.expectedTaxRate,
        matchBasis,
        matchStatus: lineVariance ? 'VARIANCE_REVIEW' : 'MATCHED',
        note: this.clean(line.note),
        sortOrder: index,
      };
    });

    return {
      lines: prepared,
      subtotal: this.b2cRoundMoney(subtotal),
      taxableAmount: this.b2cRoundMoney(taxableAmount),
      nonTaxableAmount: this.b2cRoundMoney(nonTaxableAmount),
      taxAmount: this.b2cRoundMoney(taxAmount),
      totalAmount: this.b2cRoundMoney(totalAmount),
      hasVariance,
      standardVatRate: standardVatRate.toDecimalPlaces(6),
      vatRateAuthority: vatAuthority.authority,
      vatRateProfileCompliant: vatAuthority.profileCompliant,
      matchPolicy: policy,
    };
  }

  private async b2cReplaceBillLines(tx: Prisma.TransactionClient, billId: string, prepared: any) {
    await tx.$executeRaw(Prisma.sql`DELETE FROM "ProcurementSupplierBillLine" WHERE "supplierBillId" = ${billId}`);
    for (const line of prepared.lines) {
      await tx.$executeRaw(Prisma.sql`
        INSERT INTO "ProcurementSupplierBillLine"
          ("id","supplierBillId","purchaseOrderLineId","purchaseClass","inventoryItemId","description","unitLabel","billedQuantity","unitCost","enteredUnitCost","taxTreatment","priceBasis","netAmount","taxableAmount","nonTaxableAmount","taxRate","taxAmount","grossAmount","orderedQuantitySnapshot","receivedQuantitySnapshot","previouslyBilledQuantitySnapshot","availableToBillQuantitySnapshot","poUnitCostSnapshot","quantityVariance","priceVariance","matchStatus","note","sortOrder","createdAt")
        VALUES
          (${line.id},${billId},${line.purchaseOrderLineId},${line.purchaseClass},${line.inventoryItemId},${line.description},${line.unitLabel},${line.billedQuantity},${line.unitCost},${line.enteredUnitCost},${line.taxTreatment},${line.priceBasis},${line.netAmount},${line.taxableAmount},${line.nonTaxableAmount},${line.taxRate},${line.taxAmount},${line.grossAmount},${line.orderedQuantitySnapshot},${line.receivedQuantitySnapshot},${line.previouslyBilledQuantitySnapshot},${line.availableToBillQuantitySnapshot},${line.poUnitCostSnapshot},${line.quantityVariance},${line.priceVariance},${line.matchStatus}::"ProcurementBillMatchStatus",${line.note},${line.sortOrder},CURRENT_TIMESTAMP)
      `);
    }
  }

  async listSupplierBills(actor: ProcurementActor, selectedOutletId?: string | null, status?: string | null, page?: string, pageSize?: string) {
    const outletId = this.currentOutletId(actor, selectedOutletId);
    await this.requireOutletPermission(actor, outletId, 'procurement.view');
    const normalizedStatus = this.clean(status);
    const paging = this.procurementListPage(page, pageSize, 300);
    const rows = await this.prisma.$queryRaw<Array<Record<string, unknown>>>(Prisma.sql`
      SELECT b.*, po."poNumber",
             CASE
               WHEN COALESCE(pr."notes", '') NOT LIKE 'SOFTZENO_QUICK_PURCHASE:%'
               THEN pr."requestNumber"
               ELSE NULL
             END AS "requestNumber",
             s."name" AS "supplierName", h."status" AS "financeHandoffStatus",
             pli."ledgerAccountId",
             la."code" AS "ledgerAccountCode",
             la."currentBalance" AS "ledgerCurrentBalance",
             le."id" AS "ledgerEntryId"
      FROM "ProcurementSupplierBill" b
      JOIN "ProcurementPurchaseOrder" po ON po."id" = b."purchaseOrderId"
      LEFT JOIN "ProcurementPurchaseRequest" pr ON pr."id" = po."purchaseRequestId"
      JOIN "InventorySupplier" s ON s."id" = b."supplierId"
      LEFT JOIN "ProcurementFinanceHandoff" h ON h."supplierBillId" = b."id"
      LEFT JOIN "PartyLedgerIdentityLink" pli
        ON pli."businessId" = b."businessId"
       AND pli."identityType" = 'SUPPLIER'::"PartyLedgerIdentityType"
       AND pli."sourceEntityId" = b."supplierId"
      LEFT JOIN "LedgerAccount" la ON la."id" = pli."ledgerAccountId"
      LEFT JOIN "LedgerEntry" le
        ON le."businessId" = b."businessId"
       AND le."accountId" = pli."ledgerAccountId"
       AND le."kind" = 'SupplierPurchase'::"LedgerEntryKind"
       AND le."sourceType" = 'SupplierBill'::"LedgerSourceType"
       AND le."sourceId" = b."id"
       AND le."isVoided" = false
      WHERE b."businessId" = ${actor.businessId}
        AND (${outletId}::text IS NULL OR b."outletId" = ${outletId})
        AND (${normalizedStatus}::text IS NULL OR b."status"::text = ${normalizedStatus})
      ORDER BY b."invoiceDate" DESC, b."billNumber" DESC
      LIMIT ${paging?.pageSize ?? 300}
      OFFSET ${paging?.offset ?? 0}
    `);
    if (!paging) return rows;
    const counted = await this.prisma.$queryRaw<Array<{ total: number }>>(Prisma.sql`
      SELECT COUNT(*)::int AS "total"
      FROM "ProcurementSupplierBill" b
      WHERE b."businessId" = ${actor.businessId}
        AND (${outletId}::text IS NULL OR b."outletId" = ${outletId})
        AND (${normalizedStatus}::text IS NULL OR b."status"::text = ${normalizedStatus})
    `);
    const total = Number(counted[0]?.total ?? 0);
    return { items: rows, page: paging.page, pageSize: paging.pageSize,
      total, hasMore: paging.offset + rows.length < total };

  }

  async getSupplierBill(actor: ProcurementActor, id: string) {
    const bill = await this.b2cBillById(actor, id);
    await this.requireOutletPermission(actor, bill.outletId, 'procurement.view');
    const vatContext = await this.prisma.$transaction(async (tx) => ({
      policy: await this.b2cBillMatchPolicyTx(tx, bill.purchaseOrderId),
      currentVatAuthority: await this.b2cVatRateAuthorityTx(
        tx,
        actor.businessId,
      ),
    }));
    const { policy, currentVatAuthority } = vatContext;
    const lines = await this.prisma.$queryRaw<Array<any>>(Prisma.sql`
      SELECT bl.*, pol."lineTotal" AS "poLineTotal", i."name" AS "inventoryItemName"
      FROM "ProcurementSupplierBillLine" bl
      JOIN "ProcurementPurchaseOrderLine" pol ON pol."id" = bl."purchaseOrderLineId"
      LEFT JOIN "InventoryItem" i ON i."id" = bl."inventoryItemId"
      WHERE bl."supplierBillId" = ${id}
      ORDER BY bl."sortOrder", bl."id"
    `);
    const handoff = await this.prisma.$queryRaw<Array<any>>(Prisma.sql`
      SELECT * FROM "ProcurementFinanceHandoff" WHERE "supplierBillId" = ${id} LIMIT 1
    `);
    const ledgerRows = await this.prisma.$queryRaw<Array<any>>(Prisma.sql`
      SELECT pli."ledgerAccountId", la."code" AS "ledgerAccountCode", la."currentBalance" AS "ledgerCurrentBalance",
             le."id" AS "ledgerEntryId", le."debitAmount" AS "ledgerEntryAmount", le."balanceAfter" AS "ledgerBalanceAfter"
      FROM "PartyLedgerIdentityLink" pli
      JOIN "LedgerAccount" la ON la."id" = pli."ledgerAccountId"
      LEFT JOIN "LedgerEntry" le
        ON le."businessId" = pli."businessId"
       AND le."accountId" = pli."ledgerAccountId"
       AND le."kind" = 'SupplierPurchase'::"LedgerEntryKind"
       AND le."sourceType" = 'SupplierBill'::"LedgerSourceType"
       AND le."sourceId" = ${id}
       AND le."isVoided" = false
      WHERE pli."businessId" = ${actor.businessId}
        AND pli."identityType" = 'SUPPLIER'::"PartyLedgerIdentityType"
        AND pli."sourceEntityId" = ${bill.supplierId}
      LIMIT 1
    `);
    const enrichedLines = lines.map((line) => {
      const invoiceTaxRate = new Prisma.Decimal(line.taxRate || 0);
      const expectedTaxRate = policy.expectedTaxRate;
      const taxRateVariance = invoiceTaxRate.minus(expectedTaxRate);
      return {
        ...line,
        matchBasis: line.inventoryItemId ? 'THREE_WAY' : 'TWO_WAY',
        expectedUnitCost: new Prisma.Decimal(line.poUnitCostSnapshot || 0).toString(),
        expectedTaxRate: expectedTaxRate.toDecimalPlaces(6).toString(),
        taxExpectationAuthoritative: policy.taxExpectationAuthoritative,
        taxRateVariance: taxRateVariance.toDecimalPlaces(6).toString(),
        quantityWithinTolerance: !new Prisma.Decimal(line.quantityVariance || 0).greaterThan(policy.quantityExcessTolerance),
        rateWithinTolerance: !new Prisma.Decimal(line.priceVariance || 0).abs().greaterThan(policy.unitRateTolerance),
        taxWithinTolerance:
          !policy.taxExpectationAuthoritative ||
          !taxRateVariance.abs().greaterThan(policy.taxRateTolerance),
      };
    });
    const standardVatSnapshot = lines.find(
      (line) =>
        String(line.taxTreatment || '').toUpperCase() === 'STANDARD_VAT' &&
        new Prisma.Decimal(line.taxRate || 0).greaterThan(0),
    );
    const detailStandardVatRate = standardVatSnapshot
      ? new Prisma.Decimal(standardVatSnapshot.taxRate)
      : currentVatAuthority.rate;

    return {
      ...bill,
      standardVatRate: detailStandardVatRate.toDecimalPlaces(6).toString(),
      vatRateAuthority: standardVatSnapshot
        ? 'BILL_LINE_SNAPSHOT'
        : currentVatAuthority.authority,
      vatRateProfileCompliant: currentVatAuthority.profileCompliant,
      configuredVatRate: currentVatAuthority.configuredRate
        ? currentVatAuthority.configuredRate.toDecimalPlaces(6).toString()
        : null,
      lines: enrichedLines,
      financeHandoff: handoff[0] ?? null,
      ledgerPayable: ledgerRows[0] ?? null,
      matchPolicy: {
        quantityExcessTolerance: policy.quantityExcessTolerance.toString(),
        unitRateTolerance: policy.unitRateTolerance.toString(),
        taxRateTolerance: policy.taxRateTolerance.toString(),
        expectedTaxRate: policy.expectedTaxRate.toDecimalPlaces(6).toString(),
        taxExpectationAuthoritative: policy.taxExpectationAuthoritative,
      },
    };
  }

  private async b2cValidateGoodsReceiptIds(
    tx: Prisma.TransactionClient,
    actor: ProcurementActor,
    purchaseOrderId: string,
    goodsReceiptIds?: string[],
  ) {
    const ids = Array.from(new Set((goodsReceiptIds ?? []).map((id) => this.clean(id)).filter(Boolean) as string[]));
    if (!ids.length) return [] as string[];
    const rows = await tx.$queryRaw<Array<{ id: string }>>(Prisma.sql`
      SELECT "id" FROM "ProcurementGoodsReceipt"
      WHERE "businessId" = ${actor.businessId}
        AND "purchaseOrderId" = ${purchaseOrderId}
        AND "status" = 'POSTED'::"ProcurementGoodsReceiptStatus"
        AND "id" IN (${Prisma.join(ids)})
      ORDER BY "id"
      FOR SHARE
    `);
    if (rows.length !== ids.length) {
      throw new BadRequestException('One or more linked Goods Receipts are not posted receipts for this Purchase Order');
    }
    return ids;
  }

  private b2cBillReconciliation(
    preparedTotal: Prisma.Decimal,
    supplierInvoiceTotal: Prisma.Decimal,
  ) {
    const difference = this.b2cRoundMoney(
      supplierInvoiceTotal.minus(preparedTotal),
    );
    const tolerance = new Prisma.Decimal('0.05');
    return {
      supplierInvoiceTotal: this.b2cRoundMoney(supplierInvoiceTotal),
      difference,
      status: difference.abs().lessThanOrEqualTo(tolerance)
        ? 'MATCHED'
        : 'VARIANCE',
      hasVariance: difference.abs().greaterThan(tolerance),
    };
  }

  private async b2cRequireVatRegisteredSupplierTx(
    tx: Prisma.TransactionClient,
    businessId: string,
    supplierId: string,
  ) {
    const rows = await tx.$queryRaw<
      Array<{ vatNumber: string | null }>
    >(Prisma.sql`
      SELECT p."vatNumber"
      FROM "ProcurementVendorProfile" p
      WHERE p."businessId" = ${businessId}
        AND p."supplierId" = ${supplierId}
      LIMIT 1
    `);
    const vatNumber = this.clean(rows[0]?.vatNumber);
    if (!vatNumber) {
      throw new BadRequestException(
        'VAT Tax Invoice requires a Supplier marked as VAT registered with a VAT number in Supplier Master.',
      );
    }
    return vatNumber;
  }

  private async b2cRequireSupplierBillEvidenceTx(
    tx: Prisma.TransactionClient,
    businessId: string,
    supplierBillId: string,
  ) {
    const rows = await tx.$queryRaw<Array<{ count: number }>>(Prisma.sql`
      SELECT COUNT(*)::int AS "count"
      FROM "ProcurementDocumentEvidence"
      WHERE "businessId" = ${businessId}
        AND "entityType" = 'SUPPLIER_BILL'
        AND "entityId" = ${supplierBillId}
        AND "removedAt" IS NULL
    `);
    if (Number(rows[0]?.count || 0) < 1) {
      throw new BadRequestException(
        'Attach or reference the Supplier document evidence before submitting this Supplier Bill.',
      );
    }
  }

  async createSupplierBill(
    actor: ProcurementActor,
    selectedOutletId: string | null | undefined,
    dto: CreateProcurementSupplierBillDto,
  ) {
    const po = await this.b2bPoById(actor, dto.purchaseOrderId);
    const outletId = po.outletId || this.clean(selectedOutletId);
    await this.requireOutletPermission(actor, outletId, 'procurement.bill.create');
    if (!['ISSUED', 'PARTIALLY_RECEIVED', 'RECEIVED', 'CLOSED'].includes(po.status)) {
      throw new ConflictException('Supplier bills require an issued or received order');
    }

    const supplierId = this.clean(dto.supplierId) || this.clean(po.supplierId);
    if (!supplierId) {
      throw new BadRequestException(
        'Choose the Supplier for this bill. Goods can be requested and received before the Supplier is confirmed, but Accounts requires one canonical Supplier.',
      );
    }
    await this.b2bVendorSupplier(actor, supplierId);
    if (po.supplierId && po.supplierId !== supplierId) {
      throw new ConflictException(
        'This formal order already belongs to another Supplier. Use Change supplier before recording the bill.',
      );
    }

    const documentType = this.clean(dto.documentType) || 'VAT_INVOICE';
    if (!['VAT_INVOICE', 'NON_VAT_BILL', 'RECEIPT_OTHER'].includes(documentType)) {
      throw new BadRequestException('Supplier bill document type is invalid');
    }

    const defaultTaxTreatment =
      this.clean(dto.defaultTaxTreatment) ||
      (documentType === 'VAT_INVOICE' ? 'STANDARD_VAT' : 'NON_VAT');
    if (
      !['STANDARD_VAT', 'VAT_EXEMPT', 'ZERO_RATED', 'NON_VAT'].includes(
        defaultTaxTreatment,
      )
    ) {
      throw new BadRequestException('Supplier Bill tax treatment is invalid');
    }
    if (documentType !== 'VAT_INVOICE' && defaultTaxTreatment !== 'NON_VAT') {
      throw new BadRequestException(
        'Non-VAT documents must use Non-VAT tax treatment.',
      );
    }
    if (documentType === 'VAT_INVOICE' && defaultTaxTreatment === 'NON_VAT') {
      throw new BadRequestException(
        'VAT Tax Invoice must use standard VAT, VAT exempt, or zero-rated treatment.',
      );
    }

    const requestedPriceBasis = this.clean(dto.priceBasis);
    const priceBasis =
      defaultTaxTreatment === 'STANDARD_VAT'
        ? requestedPriceBasis === 'VAT_INCLUDED'
          ? 'VAT_INCLUDED'
          : 'VAT_EXCLUDED'
        : 'NOT_APPLICABLE';

    const vendorInvoiceNumber = this.clean(dto.vendorInvoiceNumber);
    if (
      ['VAT_INVOICE', 'NON_VAT_BILL'].includes(documentType) &&
      !vendorInvoiceNumber
    ) {
      throw new BadRequestException(
        documentType === 'VAT_INVOICE'
          ? 'VAT Invoice number is required'
          : 'Supplier bill / invoice number is required',
      );
    }

    if (!dto.invoiceDate) {
      throw new BadRequestException(
        'Supplier document date is required. Use the date printed on the Supplier document.',
      );
    }
    const invoiceDate = new Date(dto.invoiceDate);
    if (Number.isNaN(invoiceDate.getTime())) {
      throw new BadRequestException('Invalid supplier bill date');
    }
    const dueDate = dto.dueDate ? new Date(dto.dueDate) : null;
    if (dueDate && Number.isNaN(dueDate.getTime())) {
      throw new BadRequestException('Invalid supplier bill due date');
    }

    if (dto.supplierInvoiceTotal === undefined || dto.supplierInvoiceTotal === null) {
      throw new BadRequestException(
        'Enter the total printed on the Supplier document so SoftZeno can reconcile the bill.',
      );
    }
    const supplierInvoiceTotal = new Prisma.Decimal(dto.supplierInvoiceTotal);
    if (supplierInvoiceTotal.lessThan(0)) {
      throw new BadRequestException('Supplier document total cannot be negative');
    }

    const created = await this.prisma.$transaction(async (tx) => {
      if (documentType === 'VAT_INVOICE') {
        await this.b2cRequireVatRegisteredSupplierTx(
          tx,
          actor.businessId,
          supplierId,
        );
      }

      if (vendorInvoiceNumber) {
        const duplicate = await tx.$queryRaw<Array<{ id: string }>>(Prisma.sql`
          SELECT "id"
          FROM "ProcurementSupplierBill"
          WHERE "businessId" = ${actor.businessId}
            AND "supplierId" = ${supplierId}
            AND lower("vendorInvoiceNumber") = lower(${vendorInvoiceNumber})
          LIMIT 1
        `);
        if (duplicate[0]) {
          throw new ConflictException(
            'This Supplier document number is already recorded for the Supplier',
          );
        }
      }

      const prepared = await this.b2cPrepareBillLines(
        tx,
        actor,
        po.id,
        dto.lines,
        null,
        documentType,
        defaultTaxTreatment,
        priceBasis,
      );
      const reconciliation = this.b2cBillReconciliation(
        prepared.totalAmount,
        supplierInvoiceTotal,
      );
      const billHasVariance =
        prepared.hasVariance || reconciliation.hasVariance;

      const goodsReceiptIds = await this.b2cValidateGoodsReceiptIds(
        tx,
        actor,
        po.id,
        dto.goodsReceiptIds,
      );
      const scope = invoiceDate.toISOString().slice(0, 7).replace('-', '');
      const allocated = await this.nextSequence(
        tx,
        actor.businessId,
        'SUPPLIER_BILL',
        scope,
      );
      const billNumber = `SB-${scope}-${String(allocated).padStart(6, '0')}`;
      const id = randomUUID();

      await tx.$executeRaw(Prisma.sql`
        INSERT INTO "ProcurementSupplierBill"
          (
            "id","businessId","billNumber","supplierId","purchaseOrderId","outletId",
            "vendorInvoiceNumber","documentType","defaultTaxTreatment","priceBasis",
            "supplierInvoiceTotal","reconciliationDifference","reconciliationStatus",
            "invoiceDate","dueDate","currency",
            "subtotal","taxableAmount","nonTaxableAmount","taxAmount","totalAmount",
            "matchStatus","status","notes","goodsReceiptIds","createdByUserId",
            "version","createdAt","updatedAt"
          )
        VALUES
          (
            ${id},${actor.businessId},${billNumber},${supplierId},${po.id},${outletId},
            ${vendorInvoiceNumber},${documentType},${defaultTaxTreatment},${priceBasis},
            ${reconciliation.supplierInvoiceTotal},${reconciliation.difference},${reconciliation.status},
            ${invoiceDate},${dueDate},${po.currency || 'NPR'},
            ${prepared.subtotal},${prepared.taxableAmount},${prepared.nonTaxableAmount},
            ${prepared.taxAmount},${prepared.totalAmount},
            ${billHasVariance ? 'VARIANCE_REVIEW' : 'MATCHED'}::"ProcurementBillMatchStatus",
            'DRAFT'::"ProcurementSupplierBillStatus",${this.clean(dto.notes)},
            ${this.json(goodsReceiptIds)}::jsonb,${actor.userId},
            1,CURRENT_TIMESTAMP,CURRENT_TIMESTAMP
          )
      `);

      await this.b2cReplaceBillLines(tx, id, prepared);
      const next = {
        id,
        billNumber,
        status: 'DRAFT',
        matchStatus: billHasVariance ? 'VARIANCE_REVIEW' : 'MATCHED',
        supplierId,
        documentType,
        defaultTaxTreatment,
        priceBasis,
        supplierInvoiceTotal: reconciliation.supplierInvoiceTotal.toString(),
        calculatedTotal: prepared.totalAmount.toString(),
        reconciliationDifference: reconciliation.difference.toString(),
        reconciliationStatus: reconciliation.status,
        totalAmount: prepared.totalAmount.toString(),
      };
      await this.audit(
        tx,
        actor.businessId,
        'SUPPLIER_BILL',
        id,
        'SUPPLIER_BILL_CREATED',
        actor.userId,
        null,
        next,
        null,
        {
          purchaseOrderId: po.id,
          vendorInvoiceNumber: vendorInvoiceNumber || null,
          supplierResolvedAtBill: !po.supplierId,
          vatRateAuthority:
            documentType === 'VAT_INVOICE'
              ? prepared.lines.some(
                  (line: any) => line.taxTreatment === 'STANDARD_VAT',
                )
                ? prepared.vatRateAuthority
                : 'VAT_EXEMPT_OR_ZERO_RATED'
              : 'NOT_APPLICABLE',
          standardVatRate:
            documentType === 'VAT_INVOICE'
              ? prepared.standardVatRate.toString()
              : null,
        },
      );
      return id;
    });

    return this.getSupplierBill(actor, created);
  }

  async updateSupplierBill(
    actor: ProcurementActor,
    id: string,
    dto: UpdateProcurementSupplierBillDto,
  ) {
    const bill = await this.b2cBillById(actor, id);
    await this.requireOutletPermission(actor, bill.outletId, 'procurement.bill.create');
    if (bill.status !== 'DRAFT') {
      throw new ConflictException('Only draft supplier bills can be edited');
    }
    if (bill.version !== dto.expectedVersion) {
      throw new ConflictException('Supplier bill changed; refresh and retry');
    }
    if (dto.purchaseOrderId !== bill.purchaseOrderId) {
      throw new BadRequestException(
        'The source order cannot be changed on an existing Supplier Bill',
      );
    }

    const supplierId =
      this.clean(dto.supplierId) ||
      this.clean(bill.supplierId) ||
      this.clean(bill.poSupplierId);
    if (!supplierId) {
      throw new BadRequestException('Choose the Supplier for this bill');
    }
    await this.b2bVendorSupplier(actor, supplierId);
    if (bill.poSupplierId && bill.poSupplierId !== supplierId) {
      throw new ConflictException(
        'This formal order belongs to another Supplier. Use Change supplier on the order first.',
      );
    }

    const documentType =
      this.clean(dto.documentType) || this.clean(bill.documentType) || 'VAT_INVOICE';
    if (!['VAT_INVOICE', 'NON_VAT_BILL', 'RECEIPT_OTHER'].includes(documentType)) {
      throw new BadRequestException('Supplier bill document type is invalid');
    }

    const defaultTaxTreatment =
      this.clean(dto.defaultTaxTreatment) ||
      this.clean(bill.defaultTaxTreatment) ||
      (documentType === 'VAT_INVOICE' ? 'STANDARD_VAT' : 'NON_VAT');
    if (
      !['STANDARD_VAT', 'VAT_EXEMPT', 'ZERO_RATED', 'NON_VAT'].includes(
        defaultTaxTreatment,
      )
    ) {
      throw new BadRequestException('Supplier Bill tax treatment is invalid');
    }
    if (documentType !== 'VAT_INVOICE' && defaultTaxTreatment !== 'NON_VAT') {
      throw new BadRequestException(
        'Non-VAT documents must use Non-VAT tax treatment.',
      );
    }
    if (documentType === 'VAT_INVOICE' && defaultTaxTreatment === 'NON_VAT') {
      throw new BadRequestException(
        'VAT Tax Invoice must use standard VAT, VAT exempt, or zero-rated treatment.',
      );
    }

    const requestedPriceBasis =
      this.clean(dto.priceBasis) || this.clean(bill.priceBasis);
    const priceBasis =
      defaultTaxTreatment === 'STANDARD_VAT'
        ? requestedPriceBasis === 'VAT_INCLUDED'
          ? 'VAT_INCLUDED'
          : 'VAT_EXCLUDED'
        : 'NOT_APPLICABLE';

    const vendorInvoiceNumber = this.clean(dto.vendorInvoiceNumber);
    if (
      ['VAT_INVOICE', 'NON_VAT_BILL'].includes(documentType) &&
      !vendorInvoiceNumber
    ) {
      throw new BadRequestException(
        documentType === 'VAT_INVOICE'
          ? 'VAT Invoice number is required'
          : 'Supplier bill / invoice number is required',
      );
    }

    if (!dto.invoiceDate && !bill.invoiceDate) {
      throw new BadRequestException(
        'Supplier document date is required. Use the date printed on the Supplier document.',
      );
    }
    const invoiceDate = dto.invoiceDate
      ? new Date(dto.invoiceDate)
      : new Date(bill.invoiceDate);
    if (Number.isNaN(invoiceDate.getTime())) {
      throw new BadRequestException('Invalid supplier bill date');
    }
    const dueDate = dto.dueDate ? new Date(dto.dueDate) : null;
    if (dueDate && Number.isNaN(dueDate.getTime())) {
      throw new BadRequestException('Invalid supplier bill due date');
    }

    const invoiceTotalValue =
      dto.supplierInvoiceTotal === undefined ||
      dto.supplierInvoiceTotal === null
        ? bill.supplierInvoiceTotal
        : dto.supplierInvoiceTotal;
    if (invoiceTotalValue === undefined || invoiceTotalValue === null) {
      throw new BadRequestException(
        'Enter the total printed on the Supplier document so SoftZeno can reconcile the bill.',
      );
    }
    const supplierInvoiceTotal = new Prisma.Decimal(invoiceTotalValue);
    if (supplierInvoiceTotal.lessThan(0)) {
      throw new BadRequestException('Supplier document total cannot be negative');
    }

    await this.prisma.$transaction(async (tx) => {
      if (documentType === 'VAT_INVOICE') {
        await this.b2cRequireVatRegisteredSupplierTx(
          tx,
          actor.businessId,
          supplierId,
        );
      }

      if (vendorInvoiceNumber) {
        const duplicate = await tx.$queryRaw<Array<{ id: string }>>(Prisma.sql`
          SELECT "id"
          FROM "ProcurementSupplierBill"
          WHERE "businessId" = ${actor.businessId}
            AND "supplierId" = ${supplierId}
            AND lower("vendorInvoiceNumber") = lower(${vendorInvoiceNumber})
            AND "id" <> ${id}
          LIMIT 1
        `);
        if (duplicate[0]) {
          throw new ConflictException(
            'This Supplier document number is already recorded for the Supplier',
          );
        }
      }

      const prepared = await this.b2cPrepareBillLines(
        tx,
        actor,
        bill.purchaseOrderId,
        dto.lines,
        id,
        documentType,
        defaultTaxTreatment,
        priceBasis,
      );
      const reconciliation = this.b2cBillReconciliation(
        prepared.totalAmount,
        supplierInvoiceTotal,
      );
      const billHasVariance =
        prepared.hasVariance || reconciliation.hasVariance;

      const goodsReceiptIds = await this.b2cValidateGoodsReceiptIds(
        tx,
        actor,
        bill.purchaseOrderId,
        dto.goodsReceiptIds,
      );

      const updated = await tx.$executeRaw(Prisma.sql`
        UPDATE "ProcurementSupplierBill"
        SET
          "supplierId" = ${supplierId},
          "documentType" = ${documentType},
          "defaultTaxTreatment" = ${defaultTaxTreatment},
          "priceBasis" = ${priceBasis},
          "supplierInvoiceTotal" = ${reconciliation.supplierInvoiceTotal},
          "reconciliationDifference" = ${reconciliation.difference},
          "reconciliationStatus" = ${reconciliation.status},
          "vendorInvoiceNumber" = ${vendorInvoiceNumber},
          "invoiceDate" = ${invoiceDate},
          "dueDate" = ${dueDate},
          "subtotal" = ${prepared.subtotal},
          "taxableAmount" = ${prepared.taxableAmount},
          "nonTaxableAmount" = ${prepared.nonTaxableAmount},
          "taxAmount" = ${prepared.taxAmount},
          "totalAmount" = ${prepared.totalAmount},
          "matchStatus" = ${billHasVariance ? 'VARIANCE_REVIEW' : 'MATCHED'}::"ProcurementBillMatchStatus",
          "notes" = ${this.clean(dto.notes)},
          "goodsReceiptIds" = ${this.json(goodsReceiptIds)}::jsonb,
          "version" = "version" + 1,
          "updatedAt" = CURRENT_TIMESTAMP
        WHERE "id" = ${id}
          AND "businessId" = ${actor.businessId}
          AND "version" = ${dto.expectedVersion}
          AND "status" = 'DRAFT'::"ProcurementSupplierBillStatus"
      `);
      if (updated !== 1) {
        throw new ConflictException('Supplier bill changed; refresh and retry');
      }

      await this.b2cReplaceBillLines(tx, id, prepared);
      await this.audit(
        tx,
        actor.businessId,
        'SUPPLIER_BILL',
        id,
        'SUPPLIER_BILL_UPDATED',
        actor.userId,
        { version: bill.version, supplierId: bill.supplierId },
        {
          version: bill.version + 1,
          supplierId,
          documentType,
          defaultTaxTreatment,
          priceBasis,
          supplierInvoiceTotal: reconciliation.supplierInvoiceTotal.toString(),
          reconciliationDifference: reconciliation.difference.toString(),
          reconciliationStatus: reconciliation.status,
          matchStatus: billHasVariance ? 'VARIANCE_REVIEW' : 'MATCHED',
        },
        null,
      );
    });

    return this.getSupplierBill(actor, id);
  }

  private async b2cRefreshBillMatch(
    tx: Prisma.TransactionClient,
    actor: ProcurementActor,
    bill: any,
  ) {
    await tx.$queryRaw(Prisma.sql`
      SELECT "id"
      FROM "ProcurementPurchaseOrder"
      WHERE "id" = ${bill.purchaseOrderId}
      FOR UPDATE
    `);

    const rows = await tx.$queryRaw<Array<any>>(Prisma.sql`
      SELECT
        "purchaseOrderLineId",
        "billedQuantity",
        "unitCost",
        "enteredUnitCost",
        "taxRate",
        "taxTreatment",
        "priceBasis",
        "note"
      FROM "ProcurementSupplierBillLine"
      WHERE "supplierBillId" = ${bill.id}
      ORDER BY "sortOrder", "id"
    `);

    const prepared = await this.b2cPrepareBillLines(
      tx,
      actor,
      bill.purchaseOrderId,
      rows.map((row) => ({
        purchaseOrderLineId: String(row.purchaseOrderLineId),
        billedQuantity: Number(row.billedQuantity),
        unitCost: Number(row.enteredUnitCost ?? row.unitCost),
        taxRate: Number(row.taxRate || 0),
        taxTreatment: row.taxTreatment || undefined,
        priceBasis: row.priceBasis || undefined,
        note: row.note || undefined,
      })),
      bill.id,
      bill.documentType || 'VAT_INVOICE',
      bill.defaultTaxTreatment || null,
      bill.priceBasis || null,
    );

    const invoiceTotal =
      bill.supplierInvoiceTotal === null ||
      bill.supplierInvoiceTotal === undefined
        ? prepared.totalAmount
        : new Prisma.Decimal(bill.supplierInvoiceTotal);
    const reconciliation = this.b2cBillReconciliation(
      prepared.totalAmount,
      invoiceTotal,
    );
    const billHasVariance =
      prepared.hasVariance || reconciliation.hasVariance;

    await this.b2cReplaceBillLines(tx, bill.id, prepared);
    await tx.$executeRaw(Prisma.sql`
      UPDATE "ProcurementSupplierBill"
      SET
        "subtotal" = ${prepared.subtotal},
        "taxableAmount" = ${prepared.taxableAmount},
        "nonTaxableAmount" = ${prepared.nonTaxableAmount},
        "taxAmount" = ${prepared.taxAmount},
        "totalAmount" = ${prepared.totalAmount},
        "supplierInvoiceTotal" = ${reconciliation.supplierInvoiceTotal},
        "reconciliationDifference" = ${reconciliation.difference},
        "reconciliationStatus" = ${reconciliation.status},
        "matchStatus" = ${billHasVariance ? 'VARIANCE_REVIEW' : 'MATCHED'}::"ProcurementBillMatchStatus",
        "updatedAt" = CURRENT_TIMESTAMP
      WHERE "id" = ${bill.id}
    `);

    return {
      ...prepared,
      reconciliation,
      hasVariance: billHasVariance,
    };
  }

  async submitSupplierBill(actor: ProcurementActor, id: string, dto: ProcurementSupplierBillActionDto) {
    const bill = await this.b2cBillById(actor, id);
    await this.requireOutletPermission(actor, bill.outletId, 'procurement.bill.submit');
    if (bill.status !== 'DRAFT') throw new ConflictException('Only draft supplier bills can be submitted');
    if (bill.version !== dto.expectedVersion) throw new ConflictException('Supplier bill changed; refresh and retry');
    await this.prisma.$transaction(async (tx) => {
      // Serialize with evidence removal before checking required documents.
      const lockedBill = await tx.$queryRaw<Array<{ version: number; status: string }>>(Prisma.sql`
        SELECT "version", "status"::text AS "status"
        FROM "ProcurementSupplierBill"
        WHERE "businessId" = ${actor.businessId} AND "id" = ${id}
        FOR UPDATE
      `);
      if (lockedBill[0]?.version !== dto.expectedVersion ||
          !(lockedBill[0].status === 'DRAFT')) {
        throw new ConflictException('Supplier Bill changed; refresh and retry');
      }
      if (bill.documentType === 'VAT_INVOICE') {
        await this.b2cRequireVatRegisteredSupplierTx(
          tx,
          actor.businessId,
          bill.supplierId,
        );
      }
      await this.b2cRequireSupplierBillEvidenceTx(
        tx,
        actor.businessId,
        bill.id,
      );
      const prepared = await this.b2cRefreshBillMatch(tx, actor, bill);
      const target = prepared.hasVariance ? 'VARIANCE_REVIEW' : 'SUBMITTED';
      const updated = await tx.$executeRaw(Prisma.sql`
        UPDATE "ProcurementSupplierBill" SET "status"=${target}::"ProcurementSupplierBillStatus","submittedAt"=CURRENT_TIMESTAMP,"submittedByUserId"=${actor.userId},"version"="version"+1,"updatedAt"=CURRENT_TIMESTAMP WHERE "id"=${id} AND "version"=${dto.expectedVersion} AND "status"='DRAFT'::"ProcurementSupplierBillStatus"
      `);
      if (updated !== 1) throw new ConflictException('Supplier bill changed; refresh and retry');
      await this.audit(tx, actor.businessId, 'SUPPLIER_BILL', id, target === 'SUBMITTED' ? 'SUPPLIER_BILL_SUBMITTED' : 'SUPPLIER_BILL_VARIANCE_REVIEW', actor.userId, { status: bill.status }, { status: target, matchStatus: prepared.hasVariance ? 'VARIANCE_REVIEW' : 'MATCHED' }, this.clean(dto.reason));
    });
    return this.getSupplierBill(actor, id);
  }

  private b2cFinancePayload(bill: any, lines: Array<any>, approvedAt: Date, sourceRevision: number) {
    const eventId = `PROCUREMENT-SUPPLIER-BILL-${bill.id}-V${sourceRevision}`;
    const source = {
      module: 'PROCUREMENT' as const,
      documentType: 'SUPPLIER_BILL',
      documentId: String(bill.id),
      documentNumber: bill.billNumber ? String(bill.billNumber) : undefined,
      sourceRevision,
    };
    const eventType = 'SUPPLIER_BILL_POSTED';
    const idempotencyKey = this.financeEventIdentity.buildIdempotencyKey({
      businessId: String(bill.businessId),
      eventType,
      source,
    });

    const components = lines.map((line) => {
      const purchaseClass = String(
        line.purchaseClass || (line.inventoryItemId ? 'STOCK' : 'NON_STOCK_EXPENSE'),
      ).toUpperCase();

      const code =
        purchaseClass === 'CAPITAL_ASSET'
          ? 'CAPITAL_ASSET_PURCHASE'
          : purchaseClass === 'STOCK' || line.inventoryItemId
            ? 'INVENTORY_PURCHASE'
            : 'OPERATING_EXPENSE_PURCHASE';

      return {
        code,
        amount: new Prisma.Decimal(line.netAmount).toString(),
        taxTreatment:
          line.taxTreatment === 'STANDARD_VAT'
            ? 'TAXABLE'
            : line.taxTreatment === 'ZERO_RATED'
              ? 'ZERO_RATED'
              : line.taxTreatment === 'VAT_EXEMPT'
                ? 'EXEMPT'
                : 'NON_TAXABLE',
        taxRate: new Prisma.Decimal(line.taxRate).toString(),
        metadata: {
          supplierBillLineId: line.id,
          purchaseOrderLineId: line.purchaseOrderLineId,
          purchaseClass,
          inventoryItemId: line.inventoryItemId || undefined,
          billedQuantity: new Prisma.Decimal(line.billedQuantity).toString(),
          normalizedNetUnitCost: new Prisma.Decimal(line.unitCost).toString(),
          enteredUnitCost: new Prisma.Decimal(
            line.enteredUnitCost ?? line.unitCost,
          ).toString(),
          priceBasis: line.priceBasis || 'NOT_APPLICABLE',
          procurementTaxTreatment: line.taxTreatment || 'NON_VAT',
          grossAmount: new Prisma.Decimal(line.grossAmount).toString(),
        },
      };
    });

    return {
      schemaVersion: '1.0',
      eventId,
      businessId: bill.businessId,
      idempotencyKey,
      eventType,
      source,
      dates: {
        businessDate: new Date(bill.invoiceDate).toISOString().slice(0, 10),
        postingDate: new Date(bill.invoiceDate).toISOString().slice(0, 10),
        occurredAt: approvedAt.toISOString(),
      },
      currency: bill.currency || 'NPR',
      dimensions: {
        outletId: bill.outletId || undefined,
      },
      counterparty: {
        kind: 'SUPPLIER',
        sourceEntityId: bill.supplierId,
        nameSnapshot: bill.supplierName || undefined,
        panOrVatSnapshot: bill.taxRegistrationNumber || undefined,
      },
      totals: {
        netAmount: new Prisma.Decimal(bill.subtotal).toString(),
        taxableAmount: new Prisma.Decimal(bill.taxableAmount).toString(),
        nonTaxableAmount: new Prisma.Decimal(bill.nonTaxableAmount).toString(),
        inputVatAmount: new Prisma.Decimal(bill.taxAmount).toString(),
        grossAmount: new Prisma.Decimal(bill.totalAmount).toString(),
      },
      components,
      metadataSnapshot: {
        purchaseOrderId: bill.purchaseOrderId,
        poNumber: bill.poNumber,
        goodsReceiptIds: Array.isArray(bill.goodsReceiptIds)
          ? bill.goodsReceiptIds
          : [],
        documentType: bill.documentType || 'VAT_INVOICE',
        vendorInvoiceNumber: bill.vendorInvoiceNumber || null,
        defaultTaxTreatment: bill.defaultTaxTreatment || 'NON_VAT',
        priceBasis: bill.priceBasis || 'NOT_APPLICABLE',
        supplierInvoiceTotal: bill.supplierInvoiceTotal
          ? new Prisma.Decimal(bill.supplierInvoiceTotal).toString()
          : null,
        reconciliationDifference: new Prisma.Decimal(
          bill.reconciliationDifference || 0,
        ).toString(),
        reconciliationStatus: bill.reconciliationStatus || 'NOT_CHECKED',
        matchStatus: bill.matchStatus,
        varianceOverrideReason: bill.varianceOverrideReason || null,
      },
    };
  }

  async approveSupplierBill(actor: ProcurementActor, id: string, dto: ProcurementSupplierBillActionDto) {
    const bill = await this.b2cBillById(actor, id);
    await this.requireOutletPermission(actor, bill.outletId, 'procurement.bill.approve');
    if (!['SUBMITTED','VARIANCE_REVIEW'].includes(bill.status)) throw new ConflictException('Only submitted supplier bills can be approved');
    if (bill.version !== dto.expectedVersion) throw new ConflictException('Supplier bill changed; refresh and retry');
    const policy = await this.workflowPolicy(actor, bill.outletId);
    if (policy.independentSupplierBillApproval && bill.createdByUserId === actor.userId) {
      throw new ForbiddenException('Independent Supplier Bill approval is enabled. Another authorized user must verify this bill.');
    }
    const reason = this.clean(dto.reason);

    await this.prisma.$transaction(async (tx) => {
      // Serialize with evidence removal before checking required documents.
      const lockedBill = await tx.$queryRaw<Array<{ version: number; status: string }>>(Prisma.sql`
        SELECT "version", "status"::text AS "status"
        FROM "ProcurementSupplierBill"
        WHERE "businessId" = ${actor.businessId} AND "id" = ${id}
        FOR UPDATE
      `);
      if (lockedBill[0]?.version !== dto.expectedVersion ||
          !(['SUBMITTED', 'VARIANCE_REVIEW'].includes(lockedBill[0].status))) {
        throw new ConflictException('Supplier Bill changed; refresh and retry');
      }
      if (bill.documentType === 'VAT_INVOICE') {
        await this.b2cRequireVatRegisteredSupplierTx(
          tx,
          actor.businessId,
          bill.supplierId,
        );
      }
      await this.b2cRequireSupplierBillEvidenceTx(
        tx,
        actor.businessId,
        bill.id,
      );
      const prepared = await this.b2cRefreshBillMatch(tx, actor, bill);
      const override = dto.overrideVariance === true;
      if (prepared.hasVariance && !override) throw new ConflictException('Supplier bill has quantity, rate, tax, or invoice-total variance and requires an authorized override');
      if (prepared.hasVariance && !reason) throw new BadRequestException('Variance override reason is required');
      if (prepared.hasVariance) await this.staffPermission.require(actor, 'procurement.bill.override', actor.businessId, bill.outletId || undefined);
      const nextVersion = bill.version + 1;
      const approvedAt = new Date();
      const updated = await tx.$executeRaw(Prisma.sql`
        UPDATE "ProcurementSupplierBill" SET "status"='APPROVED'::"ProcurementSupplierBillStatus","matchStatus"=${prepared.hasVariance ? 'OVERRIDE_APPROVED' : 'MATCHED'}::"ProcurementBillMatchStatus","approvedAt"=${approvedAt},"approvedByUserId"=${actor.userId},"varianceOverrideAt"=${prepared.hasVariance ? approvedAt : null},"varianceOverrideByUserId"=${prepared.hasVariance ? actor.userId : null},"varianceOverrideReason"=${prepared.hasVariance ? reason : null},"version"="version"+1,"updatedAt"=CURRENT_TIMESTAMP WHERE "id"=${id} AND "version"=${dto.expectedVersion} AND "status" IN ('SUBMITTED'::"ProcurementSupplierBillStatus",'VARIANCE_REVIEW'::"ProcurementSupplierBillStatus")
      `);
      if (updated !== 1) throw new ConflictException('Supplier bill changed; refresh and retry');
      const liveRows = await tx.$queryRaw<Array<any>>(Prisma.sql`
        SELECT b.*,po."poNumber",s."name" AS "supplierName",
               vp."taxRegistrationNumber",vp."panNumber",vp."vatNumber"
        FROM "ProcurementSupplierBill" b JOIN "ProcurementPurchaseOrder" po ON po."id"=b."purchaseOrderId" JOIN "InventorySupplier" s ON s."id"=b."supplierId" LEFT JOIN "ProcurementVendorProfile" vp ON vp."supplierId"=b."supplierId" WHERE b."id"=${id} LIMIT 1
      `);
      const lineRows = await tx.$queryRaw<Array<any>>(Prisma.sql`SELECT * FROM "ProcurementSupplierBillLine" WHERE "supplierBillId"=${id} ORDER BY "sortOrder","id"`);
      const liveBill = liveRows[0];
      const purchaseStatutoryEvidence = await capturePurchaseStatutorySnapshot(tx,dto,liveBill,actor.userId,approvedAt,nextVersion);
      const payable = await this.supplierPayableBridge.postApprovedSupplierBillTx(
        tx,
        {
          businessId: actor.businessId,
          outletId: liveBill.outletId,
          supplierId: liveBill.supplierId,
          supplierBillId: id,
          billNumber: liveBill.billNumber,
          vendorInvoiceNumber: liveBill.vendorInvoiceNumber || liveBill.billNumber,
          totalAmount: liveBill.totalAmount,
          dueDate: liveBill.dueDate ? new Date(liveBill.dueDate) : null,
          note: liveBill.notes || null,
        },
        { userId: actor.userId },
      );
      const basePayload = this.b2cFinancePayload(liveBill, lineRows, approvedAt, nextVersion);
      const payload = { ...basePayload, metadataSnapshot: { ...basePayload.metadataSnapshot, ...(purchaseStatutoryEvidence ? { purchaseStatutoryEvidence } : {}) } };
      await tx.$executeRaw(Prisma.sql`
        INSERT INTO "ProcurementFinanceHandoff" ("id","businessId","supplierBillId","eventType","eventId","idempotencyKey","sourceVersion","payload","status","createdAt","updatedAt")
        VALUES (${randomUUID()},${actor.businessId},${id},'SUPPLIER_BILL_POSTED',${payload.eventId},${payload.idempotencyKey},${nextVersion},CAST(${this.json(payload)} AS jsonb),'READY'::"ProcurementFinanceHandoffStatus",CURRENT_TIMESTAMP,CURRENT_TIMESTAMP)
        ON CONFLICT ("supplierBillId") DO UPDATE SET "eventType"=EXCLUDED."eventType","eventId"=EXCLUDED."eventId","idempotencyKey"=EXCLUDED."idempotencyKey","sourceVersion"=EXCLUDED."sourceVersion","payload"=EXCLUDED."payload","status"='READY'::"ProcurementFinanceHandoffStatus","failureMessage"=NULL,"updatedAt"=CURRENT_TIMESTAMP
      `);
      await this.audit(
        tx,
        actor.businessId,
        'SUPPLIER_BILL',
        id,
        prepared.hasVariance ? 'SUPPLIER_BILL_APPROVED_WITH_VARIANCE_OVERRIDE' : 'SUPPLIER_BILL_APPROVED',
        actor.userId,
        { status: bill.status },
        {
          status: 'APPROVED',
          matchStatus: prepared.hasVariance ? 'OVERRIDE_APPROVED' : 'MATCHED',
          financeHandoff: 'READY',
          ledgerPayable: 'POSTED',
        },
        reason,
        {
          financeEventType: 'SUPPLIER_BILL_POSTED',
          financePostingDeferred: true,
          canonicalFinanceIdempotencyKey: payload.idempotencyKey,
          ...(purchaseStatutoryEvidence ? { purchaseStatutoryEvidence } : {}),
          ledgerAccountId: payable.accountId,
          ledgerEntryId: payable.ledgerEntryId,
          ledgerBalanceAfter: payable.balanceAfter,
        },
      );
    });

    await this.financeBridge.captureProcurementSupplierBillHandoff(
      actor.businessId,
      id,
      {
        actorUserId: actor.userId,
        reason: 'Post approved Procurement Supplier Bill to canonical Finance',
      },
    );

    return this.getSupplierBill(actor, id);
  }

  async retrySupplierBillFinance(actor: ProcurementActor, id: string) {
    const bill = await this.b2cBillById(actor, id);
    await this.requireOutletPermission(
      actor,
      bill.outletId,
      'procurement.bill.approve',
    );

    if (bill.status !== 'APPROVED') {
      throw new ConflictException(
        'Only an approved Supplier Bill can retry its Finance handoff.',
      );
    }

    const result = await this.financeBridge.captureProcurementSupplierBillHandoff(
      actor.businessId,
      id,
      {
        actorUserId: actor.userId,
        reason: 'Retry approved Procurement Supplier Bill Finance handoff',
      },
    );

    return {
      finance: result,
      bill: await this.getSupplierBill(actor, id),
    };
  }

  async rejectSupplierBill(actor: ProcurementActor, id: string, dto: ProcurementSupplierBillActionDto) {
    const bill = await this.b2cBillById(actor, id);
    await this.requireOutletPermission(actor, bill.outletId, 'procurement.bill.approve');
    const reason = this.clean(dto.reason);
    if (!reason) throw new BadRequestException('Rejection reason is required');
    if (!['SUBMITTED','VARIANCE_REVIEW'].includes(bill.status)) throw new ConflictException('Only submitted supplier bills can be rejected');
    if (bill.version !== dto.expectedVersion) throw new ConflictException('Supplier bill changed; refresh and retry');
    const policy = await this.workflowPolicy(actor, bill.outletId);
    if (policy.independentSupplierBillApproval && bill.createdByUserId === actor.userId) {
      throw new ForbiddenException('Independent Supplier Bill approval is enabled. Another authorized user must make this decision.');
    }
    await this.prisma.$transaction(async (tx) => {
      const updated = await tx.$executeRaw(Prisma.sql`UPDATE "ProcurementSupplierBill" SET "status"='REJECTED'::"ProcurementSupplierBillStatus","rejectedAt"=CURRENT_TIMESTAMP,"rejectedByUserId"=${actor.userId},"decisionReason"=${reason},"version"="version"+1,"updatedAt"=CURRENT_TIMESTAMP WHERE "id"=${id} AND "version"=${dto.expectedVersion} AND "status" IN ('SUBMITTED'::"ProcurementSupplierBillStatus",'VARIANCE_REVIEW'::"ProcurementSupplierBillStatus")`);
      if (updated !== 1) throw new ConflictException('Supplier bill changed; refresh and retry');
      await this.audit(tx, actor.businessId, 'SUPPLIER_BILL', id, 'SUPPLIER_BILL_REJECTED', actor.userId, { status: bill.status }, { status: 'REJECTED' }, reason);
    });
    return this.getSupplierBill(actor, id);
  }

  async cancelSupplierBill(actor: ProcurementActor, id: string, dto: ProcurementSupplierBillActionDto) {
    const bill = await this.b2cBillById(actor, id);
    await this.requireOutletPermission(actor, bill.outletId, 'procurement.bill.cancel');
    const reason = this.clean(dto.reason);
    if (!reason) throw new BadRequestException('Cancellation reason is required');
    if (!['DRAFT','SUBMITTED','VARIANCE_REVIEW','REJECTED'].includes(bill.status)) throw new ConflictException('Approved supplier bills cannot be cancelled; use a governed debit-note/reversal workflow');
    if (bill.version !== dto.expectedVersion) throw new ConflictException('Supplier bill changed; refresh and retry');
    await this.prisma.$transaction(async (tx) => {
      const updated = await tx.$executeRaw(Prisma.sql`UPDATE "ProcurementSupplierBill" SET "status"='CANCELLED'::"ProcurementSupplierBillStatus","cancelledAt"=CURRENT_TIMESTAMP,"cancelledByUserId"=${actor.userId},"cancelReason"=${reason},"version"="version"+1,"updatedAt"=CURRENT_TIMESTAMP WHERE "id"=${id} AND "version"=${dto.expectedVersion} AND "status" IN ('DRAFT'::"ProcurementSupplierBillStatus",'SUBMITTED'::"ProcurementSupplierBillStatus",'VARIANCE_REVIEW'::"ProcurementSupplierBillStatus",'REJECTED'::"ProcurementSupplierBillStatus")`);
      if (updated !== 1) throw new ConflictException('Supplier bill changed; refresh and retry');
      await this.audit(tx, actor.businessId, 'SUPPLIER_BILL', id, 'SUPPLIER_BILL_CANCELLED', actor.userId, { status: bill.status }, { status: 'CANCELLED' }, reason);
    });
    return this.getSupplierBill(actor, id);
  }

  async procurementRegisterReview(actor: ProcurementActor, selectedOutletId: string, from: string, to: string, scope: string = 'OUTLET') {
    const outletId = this.currentOutletId(actor, selectedOutletId);
    await this.requireOutletPermission(actor, outletId, 'procurement.view');
    registerPeriod(from, to);
    if (scope !== 'OUTLET' && scope !== 'BUSINESS') throw new BadRequestException('Invalid register scope.');
    if (scope === 'BUSINESS' && actor.role !== 'OWNER') throw new ForbiddenException('All-outlet register review requires the business owner.');
    return this.prisma.$transaction(
      async tx => {
        if (scope === 'BUSINESS') {
          const owner = await tx.user.findFirst({where:{id:actor.userId,businessId:actor.businessId,role:'OWNER',status:'ACTIVE'},select:{id:true}});
          if (!owner) throw new ForbiddenException('All-outlet register review requires an active business owner.');
        }
        return readProcurementRegister(tx, actor.businessId, scope==='BUSINESS'?null:outletId, from, to);
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead, timeout: 30000 },
    );
  }

  async procurementReports(
    actor: ProcurementActor,
    selectedOutletId?: string | null,
    fromDate?: string | null,
    toDate?: string | null,
  ) {
    const outletId = this.currentOutletId(actor, selectedOutletId);
    await this.requireOutletPermission(actor, outletId, 'procurement.view');

    const fromText = this.clean(fromDate);
    const toText = this.clean(toDate);
    const from = fromText ? new Date(`${fromText}T00:00:00.000Z`) : null;
    const to = toText ? new Date(`${toText}T23:59:59.999Z`) : null;
    if (from && Number.isNaN(from.getTime())) {
      throw new BadRequestException('Invalid procurement report from date.');
    }
    if (to && Number.isNaN(to.getTime())) {
      throw new BadRequestException('Invalid procurement report to date.');
    }
    if (from && to && from > to) {
      throw new BadRequestException('Procurement report from date cannot be after to date.');
    }

    const dateFilter = (column: Prisma.Sql) => Prisma.sql`
      (${from}::timestamp IS NULL OR ${column} >= ${from})
      AND (${to}::timestamp IS NULL OR ${column} <= ${to})
    `;

    const [
      summaryRows,
      outstandingOrders,
      unbilledReceipts,
      receiptBillStatus,
      supplierPurchases,
      itemPurchases,
      categoryPurchases,
      priceVariance,
      supplierReturns,
    ] = await Promise.all([
      this.prisma.$queryRaw<Array<any>>(Prisma.sql`
        SELECT
          (
            SELECT COUNT(*)::int
            FROM "ProcurementPurchaseRequest" pr
            WHERE pr."businessId" = ${actor.businessId}
              AND (${outletId}::text IS NULL OR pr."outletId" = ${outletId})
              AND pr."status" = 'SUBMITTED'::"ProcurementPurchaseRequestStatus"
              AND ${dateFilter(Prisma.sql`pr."requestedAt"`)}
          ) AS "pendingRequestCount",
          (
            SELECT COUNT(*)::int
            FROM "ProcurementPurchaseOrder" po
            WHERE po."businessId" = ${actor.businessId}
              AND (${outletId}::text IS NULL OR po."outletId" = ${outletId})
              AND po."status" IN (
                'ISSUED'::"ProcurementPurchaseOrderStatus",
                'PARTIALLY_RECEIVED'::"ProcurementPurchaseOrderStatus"
              )
              AND ${dateFilter(Prisma.sql`po."orderDate"`)}
          ) AS "openPurchaseOrderCount",
          (
            SELECT COALESCE(SUM(GREATEST(
              pol."orderedQuantity"
              - COALESCE(pol."receivedQuantity", 0)
              - COALESCE(pol."notSuppliedQuantity", 0),
              0
            )), 0)::numeric
            FROM "ProcurementPurchaseOrderLine" pol
            JOIN "ProcurementPurchaseOrder" po ON po."id" = pol."purchaseOrderId"
            WHERE po."businessId" = ${actor.businessId}
              AND (${outletId}::text IS NULL OR po."outletId" = ${outletId})
              AND po."status" IN (
                'ISSUED'::"ProcurementPurchaseOrderStatus",
                'PARTIALLY_RECEIVED'::"ProcurementPurchaseOrderStatus"
              )
              AND ${dateFilter(Prisma.sql`po."orderDate"`)}
          ) AS "outstandingPoQuantity",
          (
            SELECT COUNT(*)::int
            FROM "ProcurementGoodsReceipt" gr
            WHERE gr."businessId" = ${actor.businessId}
              AND (${outletId}::text IS NULL OR gr."outletId" = ${outletId})
              AND gr."status" = 'POSTED'::"ProcurementGoodsReceiptStatus"
              AND ${dateFilter(Prisma.sql`gr."receiptDate"`)}
              AND NOT EXISTS (
                SELECT 1
                FROM "ProcurementSupplierBill" b
                WHERE b."businessId" = gr."businessId"
                  AND b."purchaseOrderId" = gr."purchaseOrderId"
                  AND b."status" NOT IN (
                    'REJECTED'::"ProcurementSupplierBillStatus",
                    'CANCELLED'::"ProcurementSupplierBillStatus"
                  )
                  AND COALESCE(b."goodsReceiptIds", '[]'::jsonb) ? gr."id"
              )
              AND NOT EXISTS (
                SELECT 1
                FROM "ProcurementSupplierBill" legacyBill
                WHERE legacyBill."businessId" = gr."businessId"
                  AND legacyBill."purchaseOrderId" = gr."purchaseOrderId"
                  AND legacyBill."status" NOT IN (
                    'REJECTED'::"ProcurementSupplierBillStatus",
                    'CANCELLED'::"ProcurementSupplierBillStatus"
                  )
                  AND legacyBill."goodsReceiptIds" IS NULL
              )
          ) AS "unbilledReceiptCount",
          (
            SELECT COALESCE(SUM(x."receiptValue"), 0)::numeric
            FROM (
              SELECT
                gr."id",
                COALESCE(SUM(gl."receivedQuantity" * gl."unitCost"), 0)::numeric AS "receiptValue"
              FROM "ProcurementGoodsReceipt" gr
              JOIN "ProcurementGoodsReceiptLine" gl ON gl."goodsReceiptId" = gr."id"
              WHERE gr."businessId" = ${actor.businessId}
                AND (${outletId}::text IS NULL OR gr."outletId" = ${outletId})
                AND gr."status" = 'POSTED'::"ProcurementGoodsReceiptStatus"
                AND ${dateFilter(Prisma.sql`gr."receiptDate"`)}
                AND NOT EXISTS (
                  SELECT 1
                  FROM "ProcurementSupplierBill" b
                  WHERE b."businessId" = gr."businessId"
                    AND b."purchaseOrderId" = gr."purchaseOrderId"
                    AND b."status" NOT IN (
                      'REJECTED'::"ProcurementSupplierBillStatus",
                      'CANCELLED'::"ProcurementSupplierBillStatus"
                    )
                    AND COALESCE(b."goodsReceiptIds", '[]'::jsonb) ? gr."id"
                )
                AND NOT EXISTS (
                  SELECT 1
                  FROM "ProcurementSupplierBill" legacyBill
                  WHERE legacyBill."businessId" = gr."businessId"
                    AND legacyBill."purchaseOrderId" = gr."purchaseOrderId"
                    AND legacyBill."status" NOT IN (
                      'REJECTED'::"ProcurementSupplierBillStatus",
                      'CANCELLED'::"ProcurementSupplierBillStatus"
                    )
                    AND legacyBill."goodsReceiptIds" IS NULL
                )
              GROUP BY gr."id"
            ) x
          ) AS "unbilledReceiptValue",
          (
            SELECT COUNT(*)::int
            FROM "ProcurementSupplierReturn" r
            WHERE r."businessId" = ${actor.businessId}
              AND (${outletId}::text IS NULL OR r."outletId" = ${outletId})
              AND r."status" = 'POSTED'::"ProcurementSupplierReturnStatus"
              AND r."resolutionStatus" = 'PENDING'::"ProcurementSupplierReturnResolutionStatus"
              AND ${dateFilter(Prisma.sql`r."returnDate"`)}
          ) AS "pendingReturnResolutionCount",
          (
            SELECT COALESCE(SUM(b."totalAmount"), 0)::numeric
            FROM "ProcurementSupplierBill" b
            WHERE b."businessId" = ${actor.businessId}
              AND (${outletId}::text IS NULL OR b."outletId" = ${outletId})
              AND b."status" = 'APPROVED'::"ProcurementSupplierBillStatus"
              AND ${dateFilter(Prisma.sql`b."invoiceDate"`)}
          ) AS "approvedPurchaseValue"
      `),

      this.prisma.$queryRaw<Array<any>>(Prisma.sql`
        SELECT
          po."id",
          po."poNumber",
          po."status"::text AS "status",
          po."orderDate",
          po."expectedDeliveryDate",
          s."name" AS "supplierName",
          COALESCE(SUM(pol."orderedQuantity"), 0)::numeric AS "orderedQuantity",
          COALESCE(SUM(pol."receivedQuantity"), 0)::numeric AS "receivedQuantity",
          COALESCE(SUM(pol."notSuppliedQuantity"), 0)::numeric AS "notSuppliedQuantity",
          COALESCE(SUM(GREATEST(
            pol."orderedQuantity"
            - COALESCE(pol."receivedQuantity", 0)
            - COALESCE(pol."notSuppliedQuantity", 0),
            0
          )), 0)::numeric AS "outstandingQuantity",
          po."totalAmount"
        FROM "ProcurementPurchaseOrder" po
        LEFT JOIN "InventorySupplier" s ON s."id" = po."supplierId"
        JOIN "ProcurementPurchaseOrderLine" pol ON pol."purchaseOrderId" = po."id"
        WHERE po."businessId" = ${actor.businessId}
          AND (${outletId}::text IS NULL OR po."outletId" = ${outletId})
          AND po."status" IN (
            'ISSUED'::"ProcurementPurchaseOrderStatus",
            'PARTIALLY_RECEIVED'::"ProcurementPurchaseOrderStatus",
            'RECEIVED'::"ProcurementPurchaseOrderStatus",
            'CLOSED'::"ProcurementPurchaseOrderStatus"
          )
          AND ${dateFilter(Prisma.sql`po."orderDate"`)}
        GROUP BY po."id", po."poNumber", po."status", po."orderDate",
                 po."expectedDeliveryDate", po."totalAmount", s."name"
        HAVING SUM(GREATEST(
          pol."orderedQuantity"
          - COALESCE(pol."receivedQuantity", 0)
          - COALESCE(pol."notSuppliedQuantity", 0),
          0
        )) > 0
        ORDER BY po."expectedDeliveryDate" NULLS LAST, po."orderDate", po."poNumber"
        LIMIT 300
      `),

      this.prisma.$queryRaw<Array<any>>(Prisma.sql`
        SELECT
          gr."id",
          gr."receiptNumber",
          gr."receiptDate",
          po."poNumber",
          s."name" AS "supplierName",
          loc."name" AS "destinationLocationName",
          COALESCE(SUM(gl."receivedQuantity"), 0)::numeric AS "acceptedQuantity",
          COALESCE(SUM(gl."receivedQuantity" * gl."unitCost"), 0)::numeric AS "receiptValue",
          'BILL_PENDING'::text AS "billingStatus"
        FROM "ProcurementGoodsReceipt" gr
        JOIN "ProcurementPurchaseOrder" po ON po."id" = gr."purchaseOrderId"
        LEFT JOIN "InventorySupplier" s ON s."id" = po."supplierId"
        JOIN "InventoryLocation" loc ON loc."id" = gr."destinationLocationId"
        JOIN "ProcurementGoodsReceiptLine" gl ON gl."goodsReceiptId" = gr."id"
        WHERE gr."businessId" = ${actor.businessId}
          AND (${outletId}::text IS NULL OR gr."outletId" = ${outletId})
          AND gr."status" = 'POSTED'::"ProcurementGoodsReceiptStatus"
          AND ${dateFilter(Prisma.sql`gr."receiptDate"`)}
          AND NOT EXISTS (
            SELECT 1
            FROM "ProcurementSupplierBill" b
            WHERE b."businessId" = gr."businessId"
              AND b."purchaseOrderId" = gr."purchaseOrderId"
              AND b."status" NOT IN (
                'REJECTED'::"ProcurementSupplierBillStatus",
                'CANCELLED'::"ProcurementSupplierBillStatus"
              )
              AND COALESCE(b."goodsReceiptIds", '[]'::jsonb) ? gr."id"
          )
              AND NOT EXISTS (
                SELECT 1
                FROM "ProcurementSupplierBill" legacyBill
                WHERE legacyBill."businessId" = gr."businessId"
                  AND legacyBill."purchaseOrderId" = gr."purchaseOrderId"
                  AND legacyBill."status" NOT IN (
                    'REJECTED'::"ProcurementSupplierBillStatus",
                    'CANCELLED'::"ProcurementSupplierBillStatus"
                  )
                  AND legacyBill."goodsReceiptIds" IS NULL
              )
        GROUP BY gr."id", gr."receiptNumber", gr."receiptDate",
                 po."poNumber", s."name", loc."name"
        ORDER BY gr."receiptDate", gr."receiptNumber"
        LIMIT 300
      `),

      this.prisma.$queryRaw<Array<any>>(Prisma.sql`
        SELECT
          gr."id",
          gr."receiptNumber",
          gr."receiptDate",
          po."id" AS "purchaseOrderId",
          po."poNumber",
          s."name" AS "supplierName",
          loc."name" AS "destinationLocationName",
          COALESCE(SUM(gl."receivedQuantity" * gl."unitCost"), 0)::numeric AS "receiptValue",
          CASE
            WHEN linked."billNumber" IS NOT NULL THEN 'BILL_LINKED'
            WHEN legacy."legacyBillCount" > 0 THEN 'LEGACY_BILL_LINK_UNKNOWN'
            ELSE 'BILL_PENDING'
          END AS "billingStatus",
          linked."billId",
          linked."billNumber",
          linked."vendorInvoiceNumber",
          linked."billStatus"
        FROM "ProcurementGoodsReceipt" gr
        JOIN "ProcurementPurchaseOrder" po ON po."id" = gr."purchaseOrderId"
        LEFT JOIN "InventorySupplier" s ON s."id" = po."supplierId"
        JOIN "InventoryLocation" loc ON loc."id" = gr."destinationLocationId"
        JOIN "ProcurementGoodsReceiptLine" gl ON gl."goodsReceiptId" = gr."id"
        LEFT JOIN LATERAL (
          SELECT
            b."id" AS "billId",
            b."billNumber",
            b."vendorInvoiceNumber",
            b."status"::text AS "billStatus"
          FROM "ProcurementSupplierBill" b
          WHERE b."businessId" = gr."businessId"
            AND b."purchaseOrderId" = gr."purchaseOrderId"
            AND b."status" NOT IN (
              'REJECTED'::"ProcurementSupplierBillStatus",
              'CANCELLED'::"ProcurementSupplierBillStatus"
            )
            AND COALESCE(b."goodsReceiptIds", '[]'::jsonb) ? gr."id"
          ORDER BY b."createdAt" DESC, b."id" DESC
          LIMIT 1
        ) linked ON true
        LEFT JOIN LATERAL (
          SELECT COUNT(*)::int AS "legacyBillCount"
          FROM "ProcurementSupplierBill" b
          WHERE b."businessId" = gr."businessId"
            AND b."purchaseOrderId" = gr."purchaseOrderId"
            AND b."status" NOT IN (
              'REJECTED'::"ProcurementSupplierBillStatus",
              'CANCELLED'::"ProcurementSupplierBillStatus"
            )
            AND b."goodsReceiptIds" IS NULL
        ) legacy ON true
        WHERE gr."businessId" = ${actor.businessId}
          AND (${outletId}::text IS NULL OR gr."outletId" = ${outletId})
          AND gr."status" = 'POSTED'::"ProcurementGoodsReceiptStatus"
          AND ${dateFilter(Prisma.sql`gr."receiptDate"`)}
        GROUP BY gr."id", gr."receiptNumber", gr."receiptDate",
                 po."id", po."poNumber", s."name", loc."name",
                 linked."billId", linked."billNumber", linked."vendorInvoiceNumber",
                 linked."billStatus", legacy."legacyBillCount"
        ORDER BY gr."receiptDate" DESC, gr."receiptNumber" DESC
        LIMIT 500
      `),

      this.prisma.$queryRaw<Array<any>>(Prisma.sql`
        SELECT
          s."id" AS "supplierId",
          s."name" AS "supplierName",
          COUNT(DISTINCT b."id")::int AS "billCount",
          COUNT(DISTINCT b."purchaseOrderId")::int AS "purchaseOrderCount",
          COALESCE(SUM(b."subtotal"), 0)::numeric AS "netPurchaseAmount",
          COALESCE(SUM(b."taxAmount"), 0)::numeric AS "taxAmount",
          COALESCE(SUM(b."totalAmount"), 0)::numeric AS "grossPurchaseAmount",
          MAX(b."invoiceDate") AS "lastPurchaseDate"
        FROM "ProcurementSupplierBill" b
        JOIN "InventorySupplier" s ON s."id" = b."supplierId"
        WHERE b."businessId" = ${actor.businessId}
          AND (${outletId}::text IS NULL OR b."outletId" = ${outletId})
          AND b."status" = 'APPROVED'::"ProcurementSupplierBillStatus"
          AND ${dateFilter(Prisma.sql`b."invoiceDate"`)}
        GROUP BY s."id", s."name"
        ORDER BY "grossPurchaseAmount" DESC, s."name"
        LIMIT 300
      `),

      this.prisma.$queryRaw<Array<any>>(Prisma.sql`
        SELECT
          COALESCE(i."id", bl."description") AS "itemKey",
          i."id" AS "inventoryItemId",
          COALESCE(i."name", bl."description") AS "itemName",
          COALESCE(c."name", bl."purchaseClass") AS "categoryName",
          bl."purchaseClass",
          COALESCE(SUM(bl."billedQuantity"), 0)::numeric AS "purchaseQuantity",
          COALESCE(SUM(bl."netAmount"), 0)::numeric AS "netPurchaseAmount",
          CASE
            WHEN SUM(bl."billedQuantity") > 0
            THEN (SUM(bl."netAmount") / SUM(bl."billedQuantity"))::numeric
            ELSE 0::numeric
          END AS "averagePurchasePrice",
          (
            SELECT bl2."unitCost"
            FROM "ProcurementSupplierBillLine" bl2
            JOIN "ProcurementSupplierBill" b2 ON b2."id" = bl2."supplierBillId"
            WHERE b2."businessId" = ${actor.businessId}
              AND b2."status" = 'APPROVED'::"ProcurementSupplierBillStatus"
              AND (
                (i."id" IS NOT NULL AND bl2."inventoryItemId" = i."id")
                OR (i."id" IS NULL AND bl2."inventoryItemId" IS NULL AND bl2."description" = bl."description")
              )
            ORDER BY b2."invoiceDate" DESC, b2."createdAt" DESC, bl2."id" DESC
            LIMIT 1
          ) AS "lastPurchasePrice",
          MAX(b."invoiceDate") AS "lastPurchaseDate"
        FROM "ProcurementSupplierBillLine" bl
        JOIN "ProcurementSupplierBill" b ON b."id" = bl."supplierBillId"
        LEFT JOIN "InventoryItem" i ON i."id" = bl."inventoryItemId"
        LEFT JOIN "InventoryCategory" c ON c."id" = i."categoryId"
        WHERE b."businessId" = ${actor.businessId}
          AND (${outletId}::text IS NULL OR b."outletId" = ${outletId})
          AND b."status" = 'APPROVED'::"ProcurementSupplierBillStatus"
          AND ${dateFilter(Prisma.sql`b."invoiceDate"`)}
        GROUP BY i."id", i."name", c."name", bl."description", bl."purchaseClass"
        ORDER BY "netPurchaseAmount" DESC, "itemName"
        LIMIT 500
      `),

      this.prisma.$queryRaw<Array<any>>(Prisma.sql`
        SELECT
          COALESCE(c."name", bl."purchaseClass") AS "categoryName",
          bl."purchaseClass",
          COUNT(DISTINCT b."id")::int AS "billCount",
          COALESCE(SUM(bl."billedQuantity"), 0)::numeric AS "purchaseQuantity",
          COALESCE(SUM(bl."netAmount"), 0)::numeric AS "netPurchaseAmount",
          COALESCE(SUM(bl."taxAmount"), 0)::numeric AS "taxAmount",
          COALESCE(SUM(bl."grossAmount"), 0)::numeric AS "grossPurchaseAmount"
        FROM "ProcurementSupplierBillLine" bl
        JOIN "ProcurementSupplierBill" b ON b."id" = bl."supplierBillId"
        LEFT JOIN "InventoryItem" i ON i."id" = bl."inventoryItemId"
        LEFT JOIN "InventoryCategory" c ON c."id" = i."categoryId"
        WHERE b."businessId" = ${actor.businessId}
          AND (${outletId}::text IS NULL OR b."outletId" = ${outletId})
          AND b."status" = 'APPROVED'::"ProcurementSupplierBillStatus"
          AND ${dateFilter(Prisma.sql`b."invoiceDate"`)}
        GROUP BY COALESCE(c."name", bl."purchaseClass"), bl."purchaseClass"
        ORDER BY "grossPurchaseAmount" DESC, "categoryName"
        LIMIT 300
      `),

      this.prisma.$queryRaw<Array<any>>(Prisma.sql`
        SELECT
          b."billNumber",
          b."vendorInvoiceNumber",
          b."invoiceDate",
          po."poNumber",
          s."name" AS "supplierName",
          COALESCE(i."name", bl."description") AS "itemName",
          bl."purchaseClass",
          bl."billedQuantity",
          bl."poUnitCostSnapshot" AS "expectedUnitCost",
          bl."unitCost" AS "invoiceUnitCost",
          bl."priceVariance",
          CASE
            WHEN bl."poUnitCostSnapshot" <> 0
            THEN (bl."priceVariance" / bl."poUnitCostSnapshot" * 100)::numeric
            ELSE 0::numeric
          END AS "priceVariancePercent",
          bl."matchStatus"::text AS "matchStatus"
        FROM "ProcurementSupplierBillLine" bl
        JOIN "ProcurementSupplierBill" b ON b."id" = bl."supplierBillId"
        JOIN "ProcurementPurchaseOrder" po ON po."id" = b."purchaseOrderId"
        JOIN "InventorySupplier" s ON s."id" = b."supplierId"
        LEFT JOIN "InventoryItem" i ON i."id" = bl."inventoryItemId"
        WHERE b."businessId" = ${actor.businessId}
          AND (${outletId}::text IS NULL OR b."outletId" = ${outletId})
          AND b."status" IN (
            'SUBMITTED'::"ProcurementSupplierBillStatus",
            'VARIANCE_REVIEW'::"ProcurementSupplierBillStatus",
            'APPROVED'::"ProcurementSupplierBillStatus"
          )
          AND ${dateFilter(Prisma.sql`b."invoiceDate"`)}
          AND ABS(bl."priceVariance") > 0
        ORDER BY ABS(bl."priceVariance") DESC, b."invoiceDate" DESC
        LIMIT 500
      `),

      this.prisma.$queryRaw<Array<any>>(Prisma.sql`
        SELECT
          r."returnNumber",
          r."returnDate",
          r."status"::text AS "status",
          r."resolution"::text AS "resolution",
          r."resolutionStatus"::text AS "resolutionStatus",
          r."expectedCreditAmount",
          r."supplierCreditAmount",
          r."supplierCreditNoteNumber",
          s."name" AS "supplierName",
          po."poNumber",
          gr."receiptNumber"
        FROM "ProcurementSupplierReturn" r
        JOIN "InventorySupplier" s ON s."id" = r."supplierId"
        JOIN "ProcurementPurchaseOrder" po ON po."id" = r."purchaseOrderId"
        JOIN "ProcurementGoodsReceipt" gr ON gr."id" = r."goodsReceiptId"
        WHERE r."businessId" = ${actor.businessId}
          AND (${outletId}::text IS NULL OR r."outletId" = ${outletId})
          AND ${dateFilter(Prisma.sql`r."returnDate"`)}
        ORDER BY r."returnDate" DESC, r."returnNumber" DESC
        LIMIT 300
      `),
    ]);

    return {
      generatedAt: new Date().toISOString(),
      filters: {
        outletId: outletId || null,
        fromDate: fromText || null,
        toDate: toText || null,
      },
      summary: summaryRows[0] || {
        pendingRequestCount: 0,
        openPurchaseOrderCount: 0,
        outstandingPoQuantity: 0,
        unbilledReceiptCount: 0,
        unbilledReceiptValue: 0,
        pendingReturnResolutionCount: 0,
        approvedPurchaseValue: 0,
      },
      outstandingOrders,
      unbilledReceipts,
      receiptBillStatus,
      supplierPurchases,
      itemPurchases,
      categoryPurchases,
      priceVariance,
      supplierReturns,
    };
  }


  async listFinanceHandoffs(actor: ProcurementActor, selectedOutletId?: string | null, status?: string | null) {
    const outletId = this.currentOutletId(actor, selectedOutletId);
    await this.requireOutletPermission(actor, outletId, 'procurement.bill.approve');
    const normalizedStatus = this.clean(status);
    return this.prisma.$queryRaw(Prisma.sql`
      SELECT queue.*
      FROM (
        SELECT
          h."id",
          h."businessId",
          h."supplierBillId",
          NULL::text AS "supplierReturnId",
          'SUPPLIER_BILL'::text AS "sourceKind",
          b."billNumber" AS "sourceNumber",
          b."vendorInvoiceNumber" AS "sourceReference",
          h."eventType",
          h."eventId",
          h."idempotencyKey",
          h."sourceVersion",
          h."status"::text AS "status",
          h."acceptedAccountingEventId",
          h."postedJournalId",
          h."failureMessage",
          h."createdAt",
          h."updatedAt",
          b."billNumber",
          b."vendorInvoiceNumber",
          NULL::text AS "returnNumber",
          NULL::text AS "supplierCreditNoteNumber",
          b."outletId",
          b."totalAmount" AS "amount",
          b."totalAmount",
          s."name" AS "supplierName",
          pli."ledgerAccountId",
          la."code" AS "ledgerAccountCode",
          le."id" AS "ledgerEntryId"
        FROM "ProcurementFinanceHandoff" h
        JOIN "ProcurementSupplierBill" b ON b."id" = h."supplierBillId"
        JOIN "InventorySupplier" s ON s."id" = b."supplierId"
        LEFT JOIN "PartyLedgerIdentityLink" pli
          ON pli."businessId" = b."businessId"
         AND pli."identityType" = 'SUPPLIER'::"PartyLedgerIdentityType"
         AND pli."sourceEntityId" = b."supplierId"
        LEFT JOIN "LedgerAccount" la ON la."id" = pli."ledgerAccountId"
        LEFT JOIN "LedgerEntry" le
          ON le."businessId" = b."businessId"
         AND le."accountId" = pli."ledgerAccountId"
         AND le."kind" = 'SupplierPurchase'::"LedgerEntryKind"
         AND le."sourceType" = 'SupplierBill'::"LedgerSourceType"
         AND le."sourceId" = b."id"
         AND le."isVoided" = false
        WHERE h."businessId" = ${actor.businessId}
          AND (${outletId}::text IS NULL OR b."outletId" = ${outletId})
          AND (${normalizedStatus}::text IS NULL OR h."status"::text = ${normalizedStatus})

        UNION ALL

        SELECT
          h."id",
          h."businessId",
          NULL::text AS "supplierBillId",
          h."supplierReturnId",
          'SUPPLIER_RETURN_CREDIT'::text AS "sourceKind",
          r."returnNumber" AS "sourceNumber",
          r."supplierCreditNoteNumber" AS "sourceReference",
          h."eventType",
          h."eventId",
          h."idempotencyKey",
          h."sourceVersion",
          h."status"::text AS "status",
          h."acceptedAccountingEventId",
          h."postedJournalId",
          h."failureMessage",
          h."createdAt",
          h."updatedAt",
          NULL::text AS "billNumber",
          NULL::text AS "vendorInvoiceNumber",
          r."returnNumber",
          r."supplierCreditNoteNumber",
          r."outletId",
          COALESCE(r."supplierCreditAmount", r."expectedCreditAmount") AS "amount",
          COALESCE(r."supplierCreditAmount", r."expectedCreditAmount") AS "totalAmount",
          s."name" AS "supplierName",
          pli."ledgerAccountId",
          la."code" AS "ledgerAccountCode",
          le."id" AS "ledgerEntryId"
        FROM "ProcurementSupplierReturnFinanceHandoff" h
        JOIN "ProcurementSupplierReturn" r ON r."id" = h."supplierReturnId"
        JOIN "InventorySupplier" s ON s."id" = r."supplierId"
        LEFT JOIN "PartyLedgerIdentityLink" pli
          ON pli."businessId" = r."businessId"
         AND pli."identityType" = 'SUPPLIER'::"PartyLedgerIdentityType"
         AND pli."sourceEntityId" = r."supplierId"
        LEFT JOIN "LedgerAccount" la ON la."id" = pli."ledgerAccountId"
        LEFT JOIN "LedgerEntry" le
          ON le."businessId" = r."businessId"
         AND le."accountId" = pli."ledgerAccountId"
         AND le."kind" = 'CreditNote'::"LedgerEntryKind"
         AND le."sourceType" = 'CreditNote'::"LedgerSourceType"
         AND le."sourceId" = r."id"
         AND le."isVoided" = false
        WHERE h."businessId" = ${actor.businessId}
          AND (${outletId}::text IS NULL OR r."outletId" = ${outletId})
          AND (${normalizedStatus}::text IS NULL OR h."status"::text = ${normalizedStatus})
      ) queue
      ORDER BY queue."createdAt" DESC
      LIMIT 300
    `);
  }

}
