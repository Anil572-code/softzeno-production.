import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException } from "@nestjs/common";
import {
  InventoryReservationStatus,
  OrderItemStatus,
  OrderStatus,
  OrderCustomerContextKind,
  TakeawayFulfillmentType,
  TakeawayOrderChannel,
  LedgerAccountStatus,
  LedgerAccountType,
  CustomerReceivablePartyKind,
  PartyLedgerIdentityType,
  PlatformModuleKey,
  Prisma,
  ProductionTicketStatus,
  ProductionTicketItemStatus,
  ProductionExceptionStatus,
  ProductionExceptionResolution,
  ProductionTicketType,
  BusinessDayStatus,
  CustomerStatus,
  OutletStatus,
  PaymentSource,
  PaymentStatus,
  TaxInvoiceStatus,
  TaxTreatment,
  TaxClassificationSource,
  UserRole,
  UserStatus,
} from '@prisma/client';
import { PrismaService } from '../../../database/prisma/prisma.service';
import { createHash } from 'crypto';
import type { CancelAccommodationPlacedRoomFoodDto, CancelAccommodationRoomFoodDraftDto, CreateAccommodationRoomFoodOrderDto, UpdateAccommodationRoomFoodDraftDto } from '../../accommodation/room-food-order.dto';
import { CreateOrderDto } from '../dto/create-order.dto';
import {
  UpdateOrderAttendantDto,
  UpdateOrderCoversDto,
} from "../dto/order-foh-context.dto";
import { AddOrderItemDto } from '../dto/add-order-item.dto';
import { SendOrderToProductionDto } from '../dto/send-order-to-production.dto';
import { UpdateOrderCustomerDto } from "../dto/update-order-customer.dto";
import { UpdateTakeawayDetailsDto } from '../dto/update-takeaway-details.dto';
import {
  ArchiveTakeawayOrderDto,
  DiscardTakeawayIntakeDto,
} from '../dto/takeaway-queue-action.dto';
import { OrderHistoryQueryDto } from "../dto/order-history-query.dto";
import { ProductionTicketRecordsQueryDto } from "../dto/production-ticket-records-query.dto";
import {
  CancelOrderDto,
  HoldOrderDto,
  ProductionExceptionRejectDto,
  ProductionExceptionResolveDto,
  ProductionTicketCancelDto,
  ProductionTicketItemCancelRequestDto,
  VoidPlacedOrderItemsDto,
} from "../dto/order-exception-actions.dto";
import {
  ApplyOrderItemChargeTreatmentDto,
  RevokeOrderItemChargeTreatmentDto,
} from "../dto/order-charge-treatment.dto";
import {
  UpdateOrderDiscountDto,
  type OrderDiscountMode,
} from '../dto/update-order-discount.dto';
import {
  buildPaginationMeta,
  parsePagination,
  resolvePaginationForTotal,
} from "../../../common/utils/pagination.util";
import { inventoryQuantity } from '../../../common/utils/inventory-costing.util';
import { getMenuItemTaxReadiness } from '../../../common/utils/menu-tax-readiness.util';
import { PrintRuntimeService } from '../../print-runtime/services/print-runtime.service';
import { CustomerLoyaltyService } from '../../customer-crm/services/customer-loyalty.service';
import { CustomerRewardsProgrammeService } from '../../customer-crm/services/customer-rewards-programme.service';
import { StaffPermissionService } from "../../staff/services/staff-permission.service";
import { hasPermission } from "../../staff/permissions/staff-permissions.registry";
import {
  loadActiveOrderItemChargeTreatments,
  resolveNcFiscalCertificationCandidate,
  serializeActiveOrderItemChargeTreatment,
} from '../../../common/utils/order-item-charge-treatment.util';

import {
  releaseInventoryReservationsCanonical,
  releaseInventoryReservationsForVoidedItemsCanonical,
  consumeServedCancellationReservationsCanonical,
  reserveInventoryForOrderItemsCanonical,
} from '../../inventory/services/inventory-authority.service';
type VoidCancellationNoticeItem = {
  sourceOrderItemId: string;
  cancelledOrderItemId: string;
  quantity: number;
  voidNote: string;
  name: string;
  category: string;
  sourceTicket: {
    id: string;
    ticketNumber: number;
    departmentId: string;
    ticketType: ProductionTicketType;
    status: ProductionTicketStatus;
    cancelReason?: string | null;
  };
};

type OrderContinuityActorInput = {
  userId?: string | null;
  email?: string | null;
  name?: string | null;
};

type OrderContinuityActor = {
  id: string;
  name: string;
  email: string | null;
};

type OrderFohActorInput = {
  userId: string;
  role?: string | null;
};

type OrderFohActor = {
  id: string;
  name: string;
  email: string | null;
  role: string;
};

type FohAttendantCandidate = {
  userId: string;
  name: string;
  email: string | null;
  role: string;
  outletId: string;
};

type OrderLiveChangeSignal = {
  orderId: string;
  updatedAt: string;
  changeKind: "FOH_CONTEXT";
};

type OrderItemVatSnapshot = {
  vatIncludedSnapshot: boolean | null;
  taxTreatmentSnapshot: TaxTreatment | null;
  taxRateSnapshot: Prisma.Decimal | null;
  taxClassificationCodeSnapshot: string | null;
  taxClassificationSourceSnapshot: TaxClassificationSource | null;
  taxClassificationVersionSnapshot: number | null;
  taxClassificationEffectiveFromSnapshot: Date | null;
  taxClassificationCapturedAt: Date | null;
};

@Injectable()
export class OrdersService {
  private readonly orderLiveChangeWaiters = new Map<
    string,
    Set<(signal: OrderLiveChangeSignal) => void>
  >();

  constructor(
    private readonly prisma: PrismaService,
    private readonly printRuntimeService: PrintRuntimeService,
    private readonly customerLoyaltyService: CustomerLoyaltyService,
    private readonly customerRewardsProgrammeService: CustomerRewardsProgrammeService,
    private readonly staffPermissionService: StaffPermissionService,
  ) {}

  private getOrderLiveChangeKey(businessId: string, orderId: string) {
    return `${businessId}:${orderId}`;
  }

  private async getOrderLiveVersion(
    businessId: string,
    orderId: string,
    selectedOutletId?: string,
  ) {
    const order = await this.prisma.order.findFirst({
      where: {
        id: orderId,
        businessId,
        ...(selectedOutletId
          ? { businessDay: { outletId: selectedOutletId } }
          : {}),
      },
      select: {
        id: true,
        updatedAt: true,
      },
    });

    if (!order) {
      throw new NotFoundException("Order not found");
    }

    return {
      orderId: order.id,
      updatedAt: order.updatedAt.toISOString(),
    };
  }

  private publishOrderLiveChange(
    businessId: string,
    orderId: string,
    updatedAt: unknown,
    changeKind: OrderLiveChangeSignal["changeKind"] = "FOH_CONTEXT",
  ) {
    const date =
      updatedAt instanceof Date ? updatedAt : new Date(String(updatedAt || ""));
    const signal: OrderLiveChangeSignal = {
      orderId,
      updatedAt: Number.isNaN(date.getTime())
        ? new Date().toISOString()
        : date.toISOString(),
      changeKind,
    };

    const key = this.getOrderLiveChangeKey(businessId, orderId);
    const waiters = this.orderLiveChangeWaiters.get(key);
    if (!waiters || waiters.size === 0) return;

    for (const waiter of Array.from(waiters)) {
      try {
        waiter(signal);
      } catch {
        // A disconnected waiter must never block the authoritative mutation.
      }
    }
  }

  async waitForOrderLiveChange(
    businessId: string,
    orderId: string,
    selectedOutletId: string,
    sinceUpdatedAt?: string,
  ) {
    const knownVersion = this.cleanOptionalText(sinceUpdatedAt, 80);
    const current = await this.getOrderLiveVersion(
      businessId,
      orderId,
      selectedOutletId,
    );

    if (!knownVersion || current.updatedAt !== knownVersion) {
      return {
        changed: true,
        ...current,
        changeKind: "FOH_CONTEXT" as const,
      };
    }

    const key = this.getOrderLiveChangeKey(businessId, orderId);

    return new Promise<{
      changed: boolean;
      orderId: string;
      updatedAt: string;
      changeKind: "FOH_CONTEXT";
    }>(async (resolve, reject) => {
      let settled = false;
      let timeout: ReturnType<typeof setTimeout> | null = null;

      const cleanup = () => {
        if (timeout) {
          clearTimeout(timeout);
          timeout = null;
        }

        const waiters = this.orderLiveChangeWaiters.get(key);
        if (!waiters) return;

        waiters.delete(onChange);
        if (waiters.size === 0) {
          this.orderLiveChangeWaiters.delete(key);
        }
      };

      const settle = (
        payload: {
          changed: boolean;
          orderId: string;
          updatedAt: string;
          changeKind: "FOH_CONTEXT";
        },
      ) => {
        if (settled) return;
        settled = true;
        cleanup();
        resolve(payload);
      };

      const onChange = (signal: OrderLiveChangeSignal) => {
        settle({
          changed: true,
          ...signal,
        });
      };

      const waiters =
        this.orderLiveChangeWaiters.get(key) ||
        new Set<(signal: OrderLiveChangeSignal) => void>();
      waiters.add(onChange);
      this.orderLiveChangeWaiters.set(key, waiters);

      try {
        // Close the small race between the first version check and waiter
        // registration. If the row changed in that interval, return now.
        const afterRegistration = await this.getOrderLiveVersion(
          businessId,
          orderId,
          selectedOutletId,
        );

        if (settled) return;

        if (afterRegistration.updatedAt !== knownVersion) {
          settle({
            changed: true,
            ...afterRegistration,
            changeKind: "FOH_CONTEXT",
          });
          return;
        }

        timeout = setTimeout(() => {
          void this.getOrderLiveVersion(businessId, orderId, selectedOutletId)
            .then((latest) => {
              settle({
                changed: latest.updatedAt !== knownVersion,
                ...latest,
                changeKind: "FOH_CONTEXT",
              });
            })
            .catch((error) => {
              if (settled) return;
              settled = true;
              cleanup();
              reject(error);
            });
        }, 25000);
      } catch (error) {
        if (settled) return;
        settled = true;
        cleanup();
        reject(error);
      }
    });
  }

  private cleanOptionalText(value: unknown, maxLength = 80) {
    if (value === undefined || value === null) return '';
    return String(value).trim().slice(0, maxLength);
  }

  private normalizeHsCode(value: unknown, required = false) {
    const text = this.cleanOptionalText(value, 20).replace(/\s+/g, '');
    if (!text) {
      if (required) {
        throw new BadRequestException({
          code: 'ORDER_ITEM_HS_CODE_REQUIRED',
          message: 'HS Code is required for this item before it can be invoiced.',
        });
      }
      return null;
    }
    if (!/^[0-9]+(?:\.[0-9]+)*$/.test(text)) {
      throw new BadRequestException({
        code: 'ORDER_ITEM_HS_CODE_INVALID',
        message: 'HS Code must contain digits only, with optional dot separators.',
      });
    }
    const digits = text.replace(/\D/g, '');
    if (digits.length < 4 || digits.length > 12) {
      throw new BadRequestException({
        code: 'ORDER_ITEM_HS_CODE_INVALID',
        message: 'HS Code must contain between 4 and 12 digits.',
      });
    }
    return text;
  }

  private normalizeOrderHandlingPolicy(value: unknown) {
    return value === 'ASSIGNED_ATTENDANT_ONLY'
      ? 'ASSIGNED_ATTENDANT_ONLY'
      : 'SHARED_AUTHORIZED_STAFF';
  }

  async assertOrderHandlingAccess(
    businessId: string,
    orderId: string,
    actorUserId: string,
    actionLabel = 'continue this order',
  ) {
    const cleanActorUserId = this.cleanOptionalText(actorUserId, 120);

    if (!cleanActorUserId) {
      throw new ForbiddenException({
        code: 'ORDER_HANDLING_ACTOR_REQUIRED',
        message: 'Authenticated operator identity is required.',
      });
    }

    const order = await this.prisma.order.findFirst({
      where: {
        id: orderId,
        businessId,
      },
      select: {
        id: true,
        orderNumber: true,
        tableId: true,
        orderOrigin: true,
        assignedAttendantUserId: true,
        assignedAttendantUser: {
          select: {
            id: true,
            name: true,
            email: true,
          },
        },
        businessDay: {
          select: {
            outletId: true,
          },
        },
      },
    });

    if (!order) {
      throw new NotFoundException('Order not found');
    }

    // Room-origin orders are handled only through scoped room/stay APIs.
    if (order.orderOrigin === 'ROOM_SERVICE') {
      throw new ForbiddenException({
        code: 'ROOM_ORDER_SCOPED_PORTAL_REQUIRED',
        message: 'Use the authorized Room Portal to work with room food orders.',
      });
    }
    // Attendant ownership is a dine-in/table-service policy only.
    if (!order.tableId) {
      return {
        policy: 'SHARED_AUTHORIZED_STAFF' as const,
        allowed: true,
      };
    }

    const outletId = this.cleanOptionalText(
      order.businessDay?.outletId,
      120,
    );

    // Legacy/unresolved operational context must never unexpectedly freeze an order.
    if (!outletId) {
      return {
        policy: 'SHARED_AUTHORIZED_STAFF' as const,
        allowed: true,
      };
    }

    const setting = await this.prisma.outletModuleSetting.findUnique({
      where: {
        outletId_moduleKey: {
          outletId,
          moduleKey: PlatformModuleKey.OPERATIONS,
        },
      },
      select: {
        config: true,
      },
    });

    const config =
      setting?.config &&
      typeof setting.config === 'object' &&
      !Array.isArray(setting.config)
        ? (setting.config as Record<string, unknown>)
        : {};

    const policy = this.normalizeOrderHandlingPolicy(
      config.orderHandlingPolicy,
    );

    if (
      policy === 'SHARED_AUTHORIZED_STAFF' ||
      !order.assignedAttendantUserId ||
      order.assignedAttendantUserId === cleanActorUserId
    ) {
      return {
        policy,
        allowed: true,
      };
    }

    const attendantLabel =
      this.cleanOptionalText(order.assignedAttendantUser?.name, 120) ||
      this.cleanOptionalText(order.assignedAttendantUser?.email, 180) ||
      'another attendant';

    throw new ForbiddenException({
      code: 'ORDER_HANDLING_ATTENDANT_LOCKED',
      message:
        `${order.orderNumber || 'This order'} is assigned to ${attendantLabel}. ` +
        `Reassign Attendant before ${actionLabel}, or ask the Owner to use Shared authorized staff policy.`,
      orderId: order.id,
      orderNumber: order.orderNumber,
      outletId,
      assignedAttendantUserId: order.assignedAttendantUserId,
      assignedAttendantName: attendantLabel,
      orderHandlingPolicy: policy,
    });
  }

  private normalizeCoverCount(value: unknown, fallback = 1) {
    const numeric = Number(value ?? fallback);
    if (!Number.isInteger(numeric) || numeric < 1 || numeric > 999) {
      throw new BadRequestException({
        code: "ORDER_COVER_COUNT_INVALID",
        message: "Cover count must be a whole number between 1 and 999.",
      });
    }
    return numeric;
  }

  private async resolveFohActor(
    tx: Prisma.TransactionClient,
    businessId: string,
    input: OrderFohActorInput,
  ): Promise<OrderFohActor> {
    const userId = this.cleanOptionalText(input.userId, 120);
    if (!userId) {
      throw new ForbiddenException({
        code: "ORDER_FOH_ACTOR_REQUIRED",
        message: "Authenticated operator identity is required.",
      });
    }

    const user = await tx.user.findUnique({
      where: { id: userId },
      select: {
        id: true,
        name: true,
        email: true,
        businessId: true,
        role: true,
        status: true,
      },
    });

    if (
      !user ||
      user.status === UserStatus.SUSPENDED ||
      (user.businessId && user.businessId !== businessId)
    ) {
      throw new ForbiddenException({
        code: "ORDER_FOH_ACTOR_INVALID",
        message: "Authenticated operator is not active for this business.",
      });
    }

    return {
      id: user.id,
      name: this.cleanOptionalText(user.name, 120) || "Operator",
      email: this.cleanOptionalText(user.email, 180) || null,
      role: String(input.role || user.role || ""),
    };
  }

  private isEligibleFohAttendant(access: {
    role?: UserRole | null;
    permissions: string[];
    user: { role: UserRole };
  }) {
    const role = access.role || access.user.role;
    if (role === UserRole.OWNER || access.permissions.includes("*")) {
      return true;
    }
    return (
      hasPermission(access.permissions, "pos.tableService.view") &&
      hasPermission(access.permissions, "pos.order.create")
    );
  }

  private async resolveEligibleFohAttendant(
    tx: Prisma.TransactionClient,
    businessId: string,
    outletId: string,
    userId: string,
  ): Promise<FohAttendantCandidate> {
    const access = await tx.userOutletAccess.findFirst({
      where: {
        businessId,
        outletId,
        userId,
        isActive: true,
        user: {
          status: {
            not: UserStatus.SUSPENDED,
          },
        },
      },
      select: {
        outletId: true,
        role: true,
        permissions: true,
        user: {
          select: {
            id: true,
            name: true,
            email: true,
            role: true,
          },
        },
      },
    });

    if (!access || !this.isEligibleFohAttendant(access)) {
      throw new BadRequestException({
        code: "ORDER_ATTENDANT_NOT_ELIGIBLE",
        message:
          "Selected attendant must be an active outlet user with Table Service order authority.",
      });
    }

    return {
      userId: access.user.id,
      name: this.cleanOptionalText(access.user.name, 120) || "Attendant",
      email: this.cleanOptionalText(access.user.email, 180) || null,
      role: String(access.role || access.user.role || ""),
      outletId: access.outletId,
    };
  }

  async getFohAttendantOptions(
    businessId: string,
    requestedOutletId?: string | null,
  ) {
    const outletId = this.cleanOptionalText(requestedOutletId, 120);
    if (!outletId) {
      throw new BadRequestException({
        code: "ORDER_FOH_OUTLET_REQUIRED",
        message: "Outlet is required to load eligible attendants.",
      });
    }

    const outlet = await this.prisma.outlet.findFirst({
      where: {
        id: outletId,
        businessId,
        status: OutletStatus.ACTIVE,
      },
      select: {
        id: true,
      },
    });

    if (!outlet) {
      throw new NotFoundException("Outlet not found for this business.");
    }

    const accesses = await this.prisma.userOutletAccess.findMany({
      where: {
        businessId,
        outletId,
        isActive: true,
        user: {
          status: {
            not: UserStatus.SUSPENDED,
          },
        },
      },
      orderBy: [
        { isPrimary: "desc" },
        { createdAt: "asc" },
      ],
      select: {
        role: true,
        permissions: true,
        isPrimary: true,
        user: {
          select: {
            id: true,
            name: true,
            email: true,
            role: true,
          },
        },
      },
    });

    return accesses
      .filter((access) => this.isEligibleFohAttendant(access))
      .map((access) => ({
        userId: access.user.id,
        name: this.cleanOptionalText(access.user.name, 120) || "Attendant",
        email: this.cleanOptionalText(access.user.email, 180) || null,
        role: String(access.role || access.user.role || ""),
        isPrimary: Boolean(access.isPrimary),
      }))
      .sort((left, right) =>
        left.name.localeCompare(right.name, undefined, { sensitivity: "base" }),
      );
  }

  private async resolveOrderContinuityActor(
    businessId: string,
    input: OrderContinuityActorInput,
  ): Promise<OrderContinuityActor> {
    const suppliedId = this.cleanOptionalText(input.userId, 120);
    const suppliedEmail = this.cleanOptionalText(input.email, 180).toLowerCase();
    const suppliedName = this.cleanOptionalText(input.name, 120);

    if (!suppliedId && !suppliedEmail) {
      throw new ForbiddenException({
        code: 'ORDER_CONTINUITY_ACTOR_REQUIRED',
        message: 'Authenticated operator identity is required for Hold / Resume.',
      });
    }

    const identityConditions: Prisma.UserWhereInput[] = [];
    if (suppliedId) identityConditions.push({ id: suppliedId });
    if (suppliedEmail) identityConditions.push({ email: suppliedEmail });

    const user = await this.prisma.user.findFirst({
      where: {
        businessId,
        OR: identityConditions,
      },
      select: { id: true, name: true, email: true },
    });

    if (!user) {
      throw new ForbiddenException({
        code: 'ORDER_CONTINUITY_ACTOR_UNRESOLVED',
        message: 'The authenticated operator could not be resolved to an active SoftZeno user identity.',
      });
    }

    return {
      id: user.id,
      name: this.cleanOptionalText(user.name || suppliedName || user.email, 120),
      email: this.cleanOptionalText(user.email || suppliedEmail, 180) || null,
    };
  }

  private async enrichOrdersWithHoldActors<
    T extends {
      id: string;
      isHeld?: boolean | null;
      heldByUserId?: string | null;
    },
  >(orders: T[]): Promise<Array<T & {
    heldByUser?: { id: string; name: string; email: string } | null;
    heldByUserName?: string | null;
    heldByUserEmail?: string | null;
  }>> {
    const actorIds = Array.from(
      new Set(
        orders
          .filter((order) => Boolean(order.isHeld && order.heldByUserId))
          .map((order) => String(order.heldByUserId || '').trim())
          .filter(Boolean),
      ),
    );

    const users = actorIds.length > 0
      ? await this.prisma.user.findMany({
          where: { id: { in: actorIds } },
          select: { id: true, name: true, email: true },
        })
      : [];
    const usersById = new Map(users.map((user) => [user.id, user]));

    const heldOrderIdsNeedingSnapshot = orders
      .filter((order) => {
        if (!order.isHeld) return false;
        const heldByUserId = String(order.heldByUserId || '').trim();
        return !heldByUserId || !usersById.has(heldByUserId);
      })
      .map((order) => order.id);

    const snapshotByOrderId = new Map<
      string,
      { name: string | null; email: string | null }
    >();

    if (heldOrderIdsNeedingSnapshot.length > 0) {
      const holdLogs = await this.prisma.orderLifecycleLog.findMany({
        where: {
          orderId: { in: heldOrderIdsNeedingSnapshot },
          action: 'ORDER_HELD',
        },
        orderBy: { createdAt: 'desc' },
        select: { orderId: true, metadata: true },
      });

      for (const log of holdLogs) {
        if (snapshotByOrderId.has(log.orderId)) continue;
        const metadata =
          log.metadata && typeof log.metadata === 'object' && !Array.isArray(log.metadata)
            ? (log.metadata as Record<string, unknown>)
            : {};
        const name = this.cleanOptionalText(metadata.actorName, 120) || null;
        const email = this.cleanOptionalText(metadata.actorEmail, 180) || null;
        if (name || email) {
          snapshotByOrderId.set(log.orderId, { name, email });
        }
      }
    }

    return orders.map((order) => {
      const heldByUserId = String(order.heldByUserId || '').trim();
      const user = heldByUserId ? usersById.get(heldByUserId) || null : null;
      const snapshot = snapshotByOrderId.get(order.id) || null;
      return {
        ...order,
        heldByUser: user,
        heldByUserName: user?.name || snapshot?.name || null,
        heldByUserEmail: user?.email || snapshot?.email || null,
      };
    });
  }

  private async enrichOrderWithChargeTreatments<
    T extends {
      id: string;
      items?: Array<{ id: string }>;
    },
  >(
    order: T,
    client: Pick<Prisma.TransactionClient, '$queryRaw'> = this.prisma,
  ): Promise<T> {
    const items = Array.isArray(order.items) ? order.items : [];

    if (items.length === 0) {
      return order;
    }

    const businessId = String(
      (order as unknown as { businessId?: string }).businessId || '',
    ).trim();

    if (!businessId) {
      return order;
    }

    const activeTreatments =
      await loadActiveOrderItemChargeTreatments(
        client,
        businessId,
        order.id,
      );

    return {
      ...order,
      items: items.map((item) => ({
        ...item,
        chargeTreatment:
          serializeActiveOrderItemChargeTreatment(
            activeTreatments.get(item.id),
          ),
      })),
    } as T;
  }

  async applyOrderItemChargeTreatment(
    businessId: string,
    orderId: string,
    actorUserId: string,
    dto: ApplyOrderItemChargeTreatmentDto,
  ) {
    const cleanReason = this.cleanOptionalText(dto.reason, 220);
    const cleanNote = this.cleanOptionalText(dto.note, 300);

    if (cleanReason.length < 3) {
      throw new BadRequestException(
        'A reason is required for Non-Chargeable / Complimentary treatment.',
      );
    }

    const treatment = String(dto.treatment || '')
      .trim()
      .toUpperCase();

    if (
      treatment !== 'NON_CHARGEABLE' &&
      treatment !== 'COMPLIMENTARY'
    ) {
      throw new BadRequestException(
        'Choose Non-Chargeable or Complimentary.',
      );
    }

    const reasonCode = String(dto.reasonCode || '')
      .trim()
      .toUpperCase();

    const allowedReasonCodes =
      treatment === 'COMPLIMENTARY'
        ? new Set([
            'GUEST_RECOVERY',
            'COURTESY',
            'PROMOTION',
            'LOYALTY_REWARD',
            'OTHER',
          ])
        : new Set([
            'SERVICE_FAILURE',
            'QUALITY_ISSUE',
            'WRONG_ITEM',
            'MANAGEMENT_WAIVER',
            'OTHER',
          ]);

    if (!allowedReasonCodes.has(reasonCode)) {
      throw new BadRequestException({
        code: 'ORDER_ITEM_CHARGE_TREATMENT_REASON_CODE_INVALID',
        message:
          treatment === 'COMPLIMENTARY'
            ? 'Choose Guest recovery, Courtesy, Promotion, Loyalty reward, or Other.'
            : 'Choose Service failure, Quality issue, Wrong item, Management waiver, or Other.',
      });
    }

    const requestedQuantityByItemId = new Map<string, number | null>();

    for (const requested of dto.items || []) {
      const orderItemId = String(requested.orderItemId || '').trim();

      if (!orderItemId) {
        continue;
      }

      if (requestedQuantityByItemId.has(orderItemId)) {
        throw new BadRequestException(
          'Each order item can only be selected once per treatment action.',
        );
      }

      const requestedQuantity =
        requested.quantity === undefined ||
        requested.quantity === null
          ? null
          : Number(requested.quantity);

      if (
        requestedQuantity !== null &&
        (!Number.isInteger(requestedQuantity) ||
          requestedQuantity <= 0)
      ) {
        throw new BadRequestException(
          'Treatment quantity must be a positive whole number.',
        );
      }

      requestedQuantityByItemId.set(
        orderItemId,
        requestedQuantity,
      );
    }

    const selectedIds = [
      ...requestedQuantityByItemId.keys(),
    ];

    if (selectedIds.length === 0) {
      throw new BadRequestException(
        'Select at least one order item.',
      );
    }

    await this.prisma.$transaction(
      async (tx: Prisma.TransactionClient) => {
        await tx.$queryRaw(
          Prisma.sql`
            SELECT "id"
            FROM "Order"
            WHERE "id" = ${orderId}
              AND "businessId" = ${businessId}
            FOR UPDATE
          `,
        );

        const order = await tx.order.findFirst({
          where: {
            id: orderId,
            businessId,
          },
          include: {
            taxInvoice: {
              select: {
                id: true,
              },
            },
            items: {
              include: {
                menuItem: {
                  select: {
                    vatIncluded: true,
                  },
                },
              },
            },
          },
        });

        if (!order) {
          throw new NotFoundException('Order not found');
        }

        if (order.isHeld) {
          throw new BadRequestException({
            code: 'ORDER_HELD_RESUME_REQUIRED',
            message: 'Resume this held order before changing Non-Chargeable / Complimentary treatment.',
          });
        }

        if (
          order.status === OrderStatus.BILLED ||
          order.status === OrderStatus.SETTLED ||
          order.status === OrderStatus.COMPLETED ||
          order.status === OrderStatus.CANCELLED ||
          order.taxInvoice
        ) {
          throw new BadRequestException({
            code: 'ORDER_CHARGE_TREATMENT_LOCKED',
            message:
              'Non-Chargeable / Complimentary treatment can only be changed before fiscal billing or settlement.',
          });
        }

        const selectedOrderItems = order.items.filter((item) =>
          selectedIds.includes(item.id),
        );

        if (selectedOrderItems.length !== selectedIds.length) {
          throw new BadRequestException(
            'One or more selected order items are no longer available.',
          );
        }

        const invalidItem = selectedOrderItems.find(
          (item) =>
            item.status !== OrderItemStatus.SENT ||
            Number(item.quantity || 0) <= 0,
        );

        if (invalidItem) {
          throw new BadRequestException(
            'Only active placed items can be marked Non-Chargeable / Complimentary.',
          );
        }

        const treatmentItems = selectedOrderItems.map((item) => {
          const requestedQuantity =
            requestedQuantityByItemId.get(item.id);
          const treatedQuantity =
            requestedQuantity === null ||
            requestedQuantity === undefined
              ? Number(item.quantity || 0)
              : requestedQuantity;

          if (
            !Number.isInteger(treatedQuantity) ||
            treatedQuantity <= 0 ||
            treatedQuantity > Number(item.quantity || 0)
          ) {
            throw new BadRequestException({
              code: 'ORDER_ITEM_CHARGE_TREATMENT_QUANTITY_INVALID',
              message:
                'Treatment quantity must be between 1 and the current placed-item quantity.',
              orderItemId: item.id,
              requestedQuantity: treatedQuantity,
              availableQuantity: Number(item.quantity || 0),
            });
          }

          const unitPrice = new Prisma.Decimal(
            item.unitPrice,
          );

          return {
            item,
            treatedQuantity,
            treatedValue: unitPrice
              .mul(treatedQuantity)
              .toDecimalPlaces(2)
              .toFixed(2),
          };
        });

        const activeTreatments =
          await loadActiveOrderItemChargeTreatments(
            tx,
            businessId,
            orderId,
          );

        const alreadyTreated = selectedIds.find((itemId) =>
          activeTreatments.has(itemId),
        );

        if (alreadyTreated) {
          throw new BadRequestException({
            code: 'ORDER_ITEM_CHARGE_TREATMENT_ALREADY_ACTIVE',
            message:
              'One or more selected items already have an active Non-Chargeable / Complimentary treatment. Restore them to Chargeable before applying a new treatment.',
            orderItemId: alreadyTreated,
          });
        }

        const treatedQuantityByItemId = new Map<string, number>();
        for (const [itemId, activeTreatment] of activeTreatments.entries()) {
          const quantity =
            activeTreatment.treatedQuantity ??
            activeTreatment.originalQuantity ??
            0;
          if (Number.isFinite(Number(quantity)) && Number(quantity) > 0) {
            treatedQuantityByItemId.set(
              itemId,
              Math.trunc(Number(quantity)),
            );
          }
        }
        for (const treatmentItem of treatmentItems) {
          treatedQuantityByItemId.set(
            treatmentItem.item.id,
            treatmentItem.treatedQuantity,
          );
        }

        const eligibleDiscountBasis = this.getOrderDiscountTaxableGross(
          order.items,
          treatedQuantityByItemId,
        );
        const activeDiscountPercent = new Prisma.Decimal(
          order.discountPercent ?? 0,
        ).toDecimalPlaces(2);
        const activeDiscountAmount = new Prisma.Decimal(
          order.discountAmount ?? 0,
        ).toDecimalPlaces(2);
        let discountRebase:
          | {
              mode: 'CLEARED';
              previousPercent: string;
              previousAmount: string;
              eligiblePreTaxBasis: string;
              reason: 'NO_REMAINING_CHARGEABLE_DISCOUNT_BASIS';
            }
          | {
              mode: 'PERCENT';
              percent: string;
              previousAmount: string;
              nextAmount: string;
              eligiblePreTaxBasis: string;
            }
          | {
              mode: 'AMOUNT';
              amount: string;
              eligiblePreTaxBasis: string;
            }
          | null = null;

        if (
          !eligibleDiscountBasis.greaterThan(0) &&
          (activeDiscountPercent.greaterThan(0) ||
            activeDiscountAmount.greaterThan(0))
        ) {
          await tx.order.update({
            where: { id: order.id },
            data: {
              discountPercent: new Prisma.Decimal(0),
              discountAmount: new Prisma.Decimal(0),
            },
          });

          discountRebase = {
            mode: 'CLEARED',
            previousPercent: activeDiscountPercent.toFixed(2),
            previousAmount: activeDiscountAmount.toFixed(2),
            eligiblePreTaxBasis: eligibleDiscountBasis.toFixed(2),
            reason: 'NO_REMAINING_CHARGEABLE_DISCOUNT_BASIS',
          };
        } else if (activeDiscountPercent.greaterThan(0)) {
          const rebasedAmount = eligibleDiscountBasis
            .times(activeDiscountPercent)
            .div(100)
            .toDecimalPlaces(2);

          if (!rebasedAmount.equals(activeDiscountAmount)) {
            await tx.order.update({
              where: { id: order.id },
              data: { discountAmount: rebasedAmount },
            });
          }

          discountRebase = {
            mode: 'PERCENT',
            percent: activeDiscountPercent.toFixed(2),
            previousAmount: activeDiscountAmount.toFixed(2),
            nextAmount: rebasedAmount.toFixed(2),
            eligiblePreTaxBasis: eligibleDiscountBasis.toFixed(2),
          };
        } else if (activeDiscountAmount.greaterThan(0)) {
          if (activeDiscountAmount.greaterThan(eligibleDiscountBasis)) {
            throw new BadRequestException({
              code: 'ORDER_DISCOUNT_AMOUNT_EXCEEDS_REMAINING_ELIGIBLE_BASIS',
              message:
                `The existing fixed discount of Rs. ${activeDiscountAmount.toFixed(2)} exceeds the remaining eligible pre-tax basis of Rs. ${eligibleDiscountBasis.toFixed(2)} after this NC / Complimentary treatment. Reduce or clear the fixed discount first.`,
              discountAmount: activeDiscountAmount.toFixed(2),
              eligiblePreTaxBasis: eligibleDiscountBasis.toFixed(2),
            });
          }

          discountRebase = {
            mode: 'AMOUNT',
            amount: activeDiscountAmount.toFixed(2),
            eligiblePreTaxBasis: eligibleDiscountBasis.toFixed(2),
          };
        }

        const fiscalCandidate =
          resolveNcFiscalCertificationCandidate(reasonCode);

        await tx.orderLifecycleLog.create({
          data: {
            businessId,
            orderId,
            action: 'ORDER_ITEM_CHARGE_TREATMENT_APPLIED',
            reason: cleanReason,
            performedByUserId: actorUserId,
            metadata: {
              source: 'POS',
              treatment,
              reasonCode,
              note: cleanNote || null,
              customerChargeIntent: 'WAIVED',
              inventoryDisposition:
                'KEEP_CANONICAL_RESERVATION_UNTIL_FISCAL_FINALIZATION',
              fiscalStatus:
                fiscalCandidate.certificationStatus,
              fiscalDispositionCandidate:
                fiscalCandidate.dispositionCode,
              fiscalRuleVersionCandidate:
                fiscalCandidate.ruleVersion,
              fiscalContractVersion: 'A3_P2D3_V1',
              discountCoexistence: {
                policy:
                  'DISCOUNT_ONLY_ON_REMAINING_CHARGEABLE_PRE_TAX_BASIS_AND_CLEAR_WHEN_BASIS_ZERO',
                rebase: discountRebase,
              },
              items: treatmentItems.map(
                ({
                  item,
                  treatedQuantity,
                  treatedValue,
                }) => ({
                  orderItemId: item.id,
                  originalQuantity: item.quantity,
                  originalUnitPrice: new Prisma.Decimal(
                    item.unitPrice,
                  ).toFixed(2),
                  originalTotalPrice: new Prisma.Decimal(
                    item.totalPrice,
                  ).toFixed(2),
                  treatedQuantity,
                  treatedValue,
                }),
              ),
            },
          },
        });
      },
      {
        isolationLevel:
          Prisma.TransactionIsolationLevel.Serializable,
      },
    );

    return this.getOrderById(businessId, orderId);
  }

  async revokeOrderItemChargeTreatment(
    businessId: string,
    orderId: string,
    orderItemId: string,
    actorUserId: string,
    dto: RevokeOrderItemChargeTreatmentDto,
  ) {
    const cleanReason = this.cleanOptionalText(dto.reason, 220);

    if (cleanReason.length < 3) {
      throw new BadRequestException(
        'A reason is required before restoring an item to Chargeable.',
      );
    }

    await this.prisma.$transaction(
      async (tx: Prisma.TransactionClient) => {
        await tx.$queryRaw(
          Prisma.sql`
            SELECT "id"
            FROM "Order"
            WHERE "id" = ${orderId}
              AND "businessId" = ${businessId}
            FOR UPDATE
          `,
        );

        const order = await tx.order.findFirst({
          where: {
            id: orderId,
            businessId,
          },
          include: {
            taxInvoice: {
              select: {
                id: true,
              },
            },
            items: {
              include: {
                menuItem: {
                  select: {
                    vatIncluded: true,
                  },
                },
              },
            },
          },
        });

        if (!order) {
          throw new NotFoundException('Order not found');
        }

        if (order.isHeld) {
          throw new BadRequestException({
            code: 'ORDER_HELD_RESUME_REQUIRED',
            message: 'Resume this held order before changing Non-Chargeable / Complimentary treatment.',
          });
        }

        if (
          order.status === OrderStatus.BILLED ||
          order.status === OrderStatus.SETTLED ||
          order.status === OrderStatus.COMPLETED ||
          order.status === OrderStatus.CANCELLED ||
          order.taxInvoice
        ) {
          throw new BadRequestException({
            code: 'ORDER_CHARGE_TREATMENT_LOCKED',
            message:
              'Non-Chargeable / Complimentary treatment cannot be restored after fiscal billing or settlement.',
          });
        }

        const orderItem = await tx.orderItem.findFirst({
          where: {
            id: orderItemId,
            orderId,
            businessId,
          },
        });

        if (!orderItem) {
          throw new NotFoundException('Order item not found');
        }

        const activeTreatments =
          await loadActiveOrderItemChargeTreatments(
            tx,
            businessId,
            orderId,
          );

        const current = activeTreatments.get(orderItemId);

        if (!current) {
          throw new BadRequestException(
            'This order item is already Chargeable.',
          );
        }

        const remainingTreatedQuantityByItemId = new Map<string, number>();
        for (const [itemId, treatment] of activeTreatments.entries()) {
          if (itemId === orderItemId) continue;
          const quantity =
            treatment.treatedQuantity ??
            treatment.originalQuantity ??
            0;
          if (Number.isFinite(Number(quantity)) && Number(quantity) > 0) {
            remainingTreatedQuantityByItemId.set(
              itemId,
              Math.trunc(Number(quantity)),
            );
          }
        }

        const eligibleDiscountBasis = this.getOrderDiscountTaxableGross(
          order.items,
          remainingTreatedQuantityByItemId,
        );
        const activeDiscountPercent = new Prisma.Decimal(
          order.discountPercent ?? 0,
        ).toDecimalPlaces(2);
        const activeDiscountAmount = new Prisma.Decimal(
          order.discountAmount ?? 0,
        ).toDecimalPlaces(2);
        let discountRebase:
          | {
              mode: 'PERCENT';
              percent: string;
              previousAmount: string;
              nextAmount: string;
              eligiblePreTaxBasis: string;
            }
          | {
              mode: 'AMOUNT';
              amount: string;
              eligiblePreTaxBasis: string;
            }
          | null = null;

        if (activeDiscountPercent.greaterThan(0)) {
          const rebasedAmount = eligibleDiscountBasis
            .times(activeDiscountPercent)
            .div(100)
            .toDecimalPlaces(2);

          if (!rebasedAmount.equals(activeDiscountAmount)) {
            await tx.order.update({
              where: { id: order.id },
              data: { discountAmount: rebasedAmount },
            });
          }

          discountRebase = {
            mode: 'PERCENT',
            percent: activeDiscountPercent.toFixed(2),
            previousAmount: activeDiscountAmount.toFixed(2),
            nextAmount: rebasedAmount.toFixed(2),
            eligiblePreTaxBasis: eligibleDiscountBasis.toFixed(2),
          };
        } else if (activeDiscountAmount.greaterThan(0)) {
          discountRebase = {
            mode: 'AMOUNT',
            amount: activeDiscountAmount.toFixed(2),
            eligiblePreTaxBasis: eligibleDiscountBasis.toFixed(2),
          };
        }

        await tx.orderLifecycleLog.create({
          data: {
            businessId,
            orderId,
            action: 'ORDER_ITEM_CHARGE_TREATMENT_REVOKED',
            reason: cleanReason,
            performedByUserId: actorUserId,
            metadata: {
              source: 'POS',
              previousTreatment: current.treatment,
              discountCoexistence: {
                policy:
                  'DISCOUNT_ONLY_ON_REMAINING_CHARGEABLE_PRE_TAX_BASIS',
                rebase: discountRebase,
              },
              items: [
                {
                  orderItemId,
                  originalQuantity:
                    current.originalQuantity ??
                    orderItem.quantity,
                  originalUnitPrice:
                    current.originalUnitPrice ??
                    new Prisma.Decimal(
                      orderItem.unitPrice,
                    ).toFixed(2),
                  originalTotalPrice:
                    current.originalTotalPrice ??
                    new Prisma.Decimal(
                      orderItem.totalPrice,
                    ).toFixed(2),
                  treatedQuantity:
                    current.treatedQuantity ??
                    current.originalQuantity ??
                    orderItem.quantity,
                  treatedValue:
                    current.treatedValue ??
                    new Prisma.Decimal(
                      orderItem.unitPrice,
                    )
                      .mul(
                        current.treatedQuantity ??
                          current.originalQuantity ??
                          orderItem.quantity,
                      )
                      .toDecimalPlaces(2)
                      .toFixed(2),
                },
              ],
            },
          },
        });
      },
      {
        isolationLevel:
          Prisma.TransactionIsolationLevel.Serializable,
      },
    );

    return this.getOrderById(businessId, orderId);
  }

  async getOrderChargeTreatmentRegister(
    businessId: string,
    selectedOutletId: string,
    limit = 200,
  ) {
    const safeLimit = Math.min(
      Math.max(Math.floor(Number(limit) || 200), 1),
      500,
    );
    const scopedOrders = await this.prisma.order.findMany({
      where: { businessId, businessDay: { outletId: selectedOutletId } },
      select: { id: true },
      orderBy: { createdAt: 'desc' },
      take: Math.max(safeLimit * 10, 500),
    });
    const scopedOrderIds = scopedOrders.map((order) => order.id);
    if (scopedOrderIds.length === 0) {
      return {
        records: [],
        fiscalBoundary:
          'Operational NC / Complimentary evidence only. Fiscal disposition is intentionally reviewed by Billing authority before final tax issuance.',
      };
    }

    const logs = await this.prisma.orderLifecycleLog.findMany({
      where: {
        businessId,
        orderId: { in: scopedOrderIds },
        action: {
          in: [
            'ORDER_ITEM_CHARGE_TREATMENT_APPLIED',
            'ORDER_ITEM_CHARGE_TREATMENT_REVOKED',
            'ORDER_ITEM_CHARGE_TREATMENT_REBASED_AFTER_CANCELLATION',
          ],
        },
      },
      orderBy: {
        createdAt: 'desc',
      },
      take: safeLimit,
    });

    return {
      records: logs,
      fiscalBoundary:
        'Operational NC / Complimentary evidence only. Fiscal disposition is intentionally reviewed by Billing authority before final tax issuance.',
    };
  }

  private async acquireTransactionLock(
    tx: Prisma.TransactionClient,
    lockKey: string,
  ) {
    await tx.$queryRaw<Array<{ acquired: number }>>(Prisma.sql`
      WITH advisory_lock AS (
        SELECT pg_advisory_xact_lock(hashtext(${lockKey}))
      )
      SELECT 1::int AS "acquired"
      FROM advisory_lock
    `);
  }

  private async acquireTableOperationalLocks(
    tx: Prisma.TransactionClient,
    businessId: string,
    tableIds: Array<string | null | undefined>,
  ) {
    const uniqueTableIds = [...new Set(
      tableIds
        .map((tableId) => String(tableId || '').trim())
        .filter(Boolean),
    )].sort();

    for (const tableId of uniqueTableIds) {
      await this.acquireTransactionLock(
        tx,
        `table-operational:lifecycle:${businessId}:${tableId}`,
      );
    }
  }
  private getProductionTicketPermissionCondition(
    effectivePermissions: string[] = [],
  ): Prisma.ProductionTicketWhereInput | null {
    if (hasPermission(effectivePermissions, "orders.ticket.viewAll")) {
      return null;
    }

    const allowedTypes: ProductionTicketType[] = [];
    if (hasPermission(effectivePermissions, "orders.ticket.viewKitchen")) {
      allowedTypes.push(ProductionTicketType.KOT);
    }
    if (hasPermission(effectivePermissions, "orders.ticket.viewBar")) {
      allowedTypes.push(ProductionTicketType.BOT);
    }

    return {
      ticketType: {
        in: allowedTypes,
      },
    };
  }

  private assertProductionTicketPermissionScope(
    effectivePermissions: string[] = [],
    ticketType: ProductionTicketType,
  ) {
    if (hasPermission(effectivePermissions, "orders.ticket.viewAll")) {
      return;
    }
    if (
      ticketType === ProductionTicketType.KOT &&
      hasPermission(effectivePermissions, "orders.ticket.viewKitchen")
    ) {
      return;
    }
    if (
      ticketType === ProductionTicketType.BOT &&
      hasPermission(effectivePermissions, "orders.ticket.viewBar")
    ) {
      return;
    }

    throw new ForbiddenException(
      "Your effective Orders permissions do not include this production station.",
    );
  }

  private assertProductionOutletAccess(
    selectedOutletId: string,
    ticketOutletId: string | null | undefined,
  ) {
    const selected = this.cleanOptionalText(selectedOutletId, 120);
    const ticketOutlet = this.cleanOptionalText(ticketOutletId, 120);

    if (!selected || !ticketOutlet || selected !== ticketOutlet) {
      throw new ForbiddenException(
        'Production ticket does not belong to the selected outlet.',
      );
    }
  }
  private getPresetDateBounds(datePresetValue: unknown) {
    const datePreset = String(datePresetValue || '')
      .trim()
      .toUpperCase();
    const now = new Date();
    const startToday = new Date(now);
    startToday.setHours(0, 0, 0, 0);
    const startTomorrow = new Date(startToday);
    startTomorrow.setDate(startTomorrow.getDate() + 1);

    if (datePreset === 'TODAY') {
      return { dateFrom: startToday, dateTo: startTomorrow };
    }
    if (datePreset === 'YESTERDAY') {
      const startYesterday = new Date(startToday);
      startYesterday.setDate(startYesterday.getDate() - 1);
      return { dateFrom: startYesterday, dateTo: startToday };
    }
    if (datePreset === 'LAST_7' || datePreset === 'LAST_30') {
      const days = datePreset === 'LAST_7' ? 7 : 30;
      const dateFrom = new Date(startToday);
      dateFrom.setDate(dateFrom.getDate() - (days - 1));
      return { dateFrom, dateTo: startTomorrow };
    }
    return { dateFrom: null, dateTo: null };
  }
  private async resolveOrdersWorkspaceDateScope(
    businessId: string,
    selectedOutletId: string,
    query: Pick<
      ProductionTicketRecordsQueryDto,
      'datePreset' | 'dateFrom' | 'dateTo' | 'businessDayId'
    > = {},
  ) {
    const requestedBusinessDayId = this.cleanOptionalText(
      query.businessDayId,
      80,
    );
    if (requestedBusinessDayId) {
      const businessDay = await this.prisma.businessDay.findFirst({
        where: {
          id: requestedBusinessDayId,
          businessId,
          outletId: selectedOutletId,
        },
        select: { id: true },
      });
      if (!businessDay) {
        throw new ForbiddenException(
          "The requested business day does not belong to the selected outlet.",
        );
      }
      return {
        businessDayIds: [businessDay.id],
        createdAt: null as { gte?: Date; lt?: Date } | null,
      };
    }

    const explicitFrom = query.dateFrom ? new Date(query.dateFrom) : null;
    const explicitTo = query.dateTo ? new Date(query.dateTo) : null;
    const validExplicitFrom =
      explicitFrom && !Number.isNaN(explicitFrom.getTime())
        ? explicitFrom
        : null;
    const validExplicitTo =
      explicitTo && !Number.isNaN(explicitTo.getTime())
        ? explicitTo
        : null;
    const presetBounds = this.getPresetDateBounds(query.datePreset);
    const dateFrom = validExplicitFrom || presetBounds.dateFrom;
    const dateTo = validExplicitTo || presetBounds.dateTo;
    const datePreset = String(query.datePreset || '')
      .trim()
      .toUpperCase();

    if (
      datePreset === 'BUSINESS_DAY' ||
      (!dateFrom && !dateTo && datePreset !== 'CUSTOM')
    ) {
      const businessDays = await this.prisma.businessDay.findMany({
        where: {
          businessId,
          outletId: selectedOutletId,
          status: BusinessDayStatus.OPEN,
        },
        select: { id: true },
        orderBy: { openedAt: 'desc' },
      });
      return {
        businessDayIds: businessDays.map((day) => day.id),
        createdAt: null as { gte?: Date; lt?: Date } | null,
      };
    }

    return {
      businessDayIds: null as string[] | null,
      createdAt:
        dateFrom || dateTo
          ? {
              ...(dateFrom ? { gte: dateFrom } : {}),
              ...(dateTo ? { lt: dateTo } : {}),
            }
          : null,
    };
  }
  private normalizeOperationalTime(value: unknown, fallback = '04:00') {
    const raw = this.cleanOptionalText(value, 5);
    if (!/^\d{2}:\d{2}$/.test(raw)) return fallback;
    const [hour, minute] = raw.split(':').map((part) => Number(part));
    if (
      !Number.isInteger(hour) ||
      !Number.isInteger(minute) ||
      hour < 0 ||
      hour > 23 ||
      minute < 0 ||
      minute > 59
    ) {
      return fallback;
    }
    return raw;
  }
  private businessDateKey(value: Date | string | null | undefined) {
    if (!value) return '';
    const date = value instanceof Date ? value : new Date(value);
    if (Number.isNaN(date.getTime())) return String(value).slice(0, 10);
    return date.toISOString().slice(0, 10);
  }
  private addBusinessDateDays(dateKey: string, days: number) {
    const date = new Date(`${dateKey}T00:00:00.000Z`);
    date.setUTCDate(date.getUTCDate() + days);
    return date.toISOString().slice(0, 10);
  }
  private resolveCurrentBusinessDate(
    timestamp: Date,
    cutoffTimeValue: unknown,
    timezoneValue: unknown,
  ) {
    const cutoffTime = this.normalizeOperationalTime(cutoffTimeValue);
    const requestedTimezone =
      this.cleanOptionalText(timezoneValue, 80) || 'Asia/Kathmandu';
    let timezone = requestedTimezone;
    let parts: Record<string, string>;
    try {
      parts = new Intl.DateTimeFormat('en-CA', {
        timeZone: timezone,
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
        hour: '2-digit',
        minute: '2-digit',
        hourCycle: 'h23',
      })
        .formatToParts(timestamp)
        .reduce<Record<string, string>>((current, part) => {
          current[part.type] = part.value;
          return current;
        }, {});
    } catch {
      timezone = 'Asia/Kathmandu';
      parts = new Intl.DateTimeFormat('en-CA', {
        timeZone: timezone,
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
        hour: '2-digit',
        minute: '2-digit',
        hourCycle: 'h23',
      })
        .formatToParts(timestamp)
        .reduce<Record<string, string>>((current, part) => {
          current[part.type] = part.value;
          return current;
        }, {});
    }
    const [cutoffHour, cutoffMinute] = cutoffTime
      .split(':')
      .map((part) => Number(part));
    const currentMinutes =
      Number(parts.hour || 0) * 60 + Number(parts.minute || 0);
    const cutoffMinutes = cutoffHour * 60 + cutoffMinute;
    const localDate = `${parts.year}-${parts.month}-${parts.day}`;
    return {
      businessDate:
        currentMinutes < cutoffMinutes
          ? this.addBusinessDateDays(localDate, -1)
          : localDate,
      cutoffTime,
      timezone,
    };
  }
  private assertBusinessDayAcceptsNewOrders(
    outlet: {
      id: string;
      defaultCutoffTime?: string | null;
      timezone?: string | null;
    },
    businessDay: {
      id: string;
      businessDate: Date;
      cutoffTime?: string | null;
      timezone?: string | null;
    },
  ) {
    const resolved = this.resolveCurrentBusinessDate(
      new Date(),
      businessDay.cutoffTime || outlet.defaultCutoffTime || '04:00',
      businessDay.timezone || outlet.timezone || 'Asia/Kathmandu',
    );
    const openBusinessDate = this.businessDateKey(businessDay.businessDate);
    if (openBusinessDate && openBusinessDate !== resolved.businessDate) {
      const staleDays = Math.max(
        1,
        Math.floor(
          (new Date(`${resolved.businessDate}T00:00:00.000Z`).getTime() -
            new Date(`${openBusinessDate}T00:00:00.000Z`).getTime()) /
            86_400_000,
        ),
      );
      throw new BadRequestException({
        code: 'BUSINESS_DAY_REQUIRES_CLOSURE',
        message:
          `Business day ${openBusinessDate} has crossed ${staleDays} outlet cutoff${staleDays === 1 ? '' : 's'}. ` +
          'New orders are blocked. Complete and settle existing orders, then perform Day Out from Operations.',
        outletId: outlet.id,
        businessDayId: businessDay.id,
        openBusinessDate,
        currentBusinessDate: resolved.businessDate,
        cutoffTime: resolved.cutoffTime,
        timezone: resolved.timezone,
        staleDays,
      });
    }
  }
  private async resolveOperationalBusinessDay(
    tx: Prisma.TransactionClient,
    businessId: string,
    outletId?: string,
    options: { allowStale?: boolean } = {},
  ) {
    const cleanOutletId = this.cleanOptionalText(outletId, 80);
    const outlet = cleanOutletId
      ? await tx.outlet.findFirst({
          where: {
            id: cleanOutletId,
            businessId,
            status: OutletStatus.ACTIVE,
          },
        })
      : (await tx.outlet.findFirst({
          where: {
            businessId,
            status: OutletStatus.ACTIVE,
            isDefault: true,
          },
          orderBy: [{ sortOrder: 'asc' }, { createdAt: 'asc' }],
        })) ||
        (await tx.outlet.findFirst({
          where: {
            businessId,
            status: OutletStatus.ACTIVE,
          },
          orderBy: [{ sortOrder: 'asc' }, { createdAt: 'asc' }],
        }));
    if (!outlet) {
      throw new NotFoundException({
        code: 'OUTLET_NOT_FOUND',
        message: 'No active outlet was found for POS order operation.',
        outletId: cleanOutletId || undefined,
      });
    }
    const businessDay = await tx.businessDay.findFirst({
      where: {
        businessId,
        outletId: outlet.id,
        status: BusinessDayStatus.OPEN,
      },
      orderBy: {
        openedAt: 'desc',
      },
    });
    if (!businessDay) {
      throw new BadRequestException({
        code: 'BUSINESS_DAY_NOT_OPEN',
        message: 'Open Day In for this outlet before creating or sending POS orders.',
        outletId: outlet.id,
      });
    }
    if (!options.allowStale) {
      this.assertBusinessDayAcceptsNewOrders(outlet, businessDay);
    }
    return {
      outlet,
      businessDay,
    };
  }
  private async resolveExistingOperationalBusinessDay(
    tx: Prisma.TransactionClient,
    businessId: string,
    businessDayId: string,
  ) {
    const cleanBusinessDayId = this.cleanOptionalText(businessDayId, 80);
    if (!cleanBusinessDayId) {
      throw new BadRequestException({
        code: 'BUSINESS_DAY_NOT_ATTACHED',
        message: 'This POS order is not attached to an active Day In.',
      });
    }
    const businessDay = await tx.businessDay.findFirst({
      where: {
        id: cleanBusinessDayId,
        businessId,
        status: BusinessDayStatus.OPEN,
      },
    });
    if (!businessDay) {
      throw new BadRequestException({
        code: 'BUSINESS_DAY_NOT_OPEN',
        message: 'The Day In attached to this POS order is not open.',
        businessDayId: cleanBusinessDayId,
      });
    }
    return businessDay;
  }

  private buildMenuItemVatSnapshot(
    menuItem: {
      id?: string;
      name?: string;
      vatIncluded: boolean;
      taxTreatment: TaxTreatment | null;
      taxRate: Prisma.Decimal | null;
      taxClassificationCode: string | null;
      taxClassificationSource: TaxClassificationSource | null;
      taxClassificationVersion: number | null;
      taxClassificationEffectiveFrom: Date | null;
    },
    capturedAt: Date,
  ): OrderItemVatSnapshot {
    const readiness = getMenuItemTaxReadiness(menuItem);
    if (!readiness.ready) {
      throw new BadRequestException({
        code: 'MENU_ITEM_TAX_SETUP_REQUIRED_FOR_POS',
        message:
          'This item is not ready for POS because its tax setup is incomplete. Complete the tax setup in Menu before selling it.',
        menuItemId: menuItem.id ?? null,
        itemName: menuItem.name?.trim() || null,
        readinessCode: readiness.code,
      });
    }

    const treatment = menuItem.taxTreatment!;

    const rate =
      menuItem.taxRate === null
        ? null
        : new Prisma.Decimal(menuItem.taxRate).toDecimalPlaces(6);

    if (
      treatment === TaxTreatment.TAXABLE &&
      (rate === null || !rate.greaterThan(0) || rate.greaterThan(1))
    ) {
      throw new BadRequestException({
        code: 'MENU_ITEM_VAT_RATE_INVALID',
        message:
          'This taxable item has an invalid VAT rate. Review Business / IRD Profile and save the item VAT setup again.',
      });
    }

    if (
      treatment === TaxTreatment.ZERO_RATED &&
      (rate === null || !rate.equals(0))
    ) {
      throw new BadRequestException({
        code: 'MENU_ITEM_ZERO_RATE_INVALID',
        message:
          'This 0% VAT item has an invalid VAT rate. Review and save its VAT setup again.',
      });
    }

    if (
      (treatment === TaxTreatment.NON_TAXABLE ||
        treatment === TaxTreatment.EXEMPT) &&
      rate !== null &&
      !rate.equals(0)
    ) {
      throw new BadRequestException({
        code: 'MENU_ITEM_NON_TAXABLE_RATE_INVALID',
        message:
          'This no-VAT item has an unexpected VAT rate. Review and save its VAT setup again.',
      });
    }

    return {
      vatIncludedSnapshot:
        treatment === TaxTreatment.TAXABLE ? menuItem.vatIncluded : null,
      taxTreatmentSnapshot: treatment,
      taxRateSnapshot: rate,
      taxClassificationCodeSnapshot:
        menuItem.taxClassificationCode?.trim() || null,
      taxClassificationSourceSnapshot: menuItem.taxClassificationSource,
      taxClassificationVersionSnapshot: menuItem.taxClassificationVersion,
      taxClassificationEffectiveFromSnapshot:
        menuItem.taxClassificationEffectiveFrom,
      taxClassificationCapturedAt: capturedAt,
    };
  }

  private async resolveCustomItemVatSnapshot(
    businessId: string,
    capturedAt: Date,
  ): Promise<OrderItemVatSnapshot> {
    const profile = await this.prisma.businessTaxProfile.findUnique({
      where: { businessId },
      select: {
        vatRegistered: true,
        defaultVatRate: true,
        updatedAt: true,
      },
    });

    if (!profile) {
      return {
        vatIncludedSnapshot: true,
        taxTreatmentSnapshot: null,
        taxRateSnapshot: null,
        taxClassificationCodeSnapshot: null,
        taxClassificationSourceSnapshot: null,
        taxClassificationVersionSnapshot: null,
        taxClassificationEffectiveFromSnapshot: null,
        taxClassificationCapturedAt: capturedAt,
      };
    }

    if (!profile.vatRegistered) {
      return {
        vatIncludedSnapshot: null,
        taxTreatmentSnapshot: TaxTreatment.NON_TAXABLE,
        taxRateSnapshot: null,
        taxClassificationCodeSnapshot: null,
        taxClassificationSourceSnapshot: TaxClassificationSource.SYSTEM,
        taxClassificationVersionSnapshot: null,
        taxClassificationEffectiveFromSnapshot: profile.updatedAt,
        taxClassificationCapturedAt: capturedAt,
      };
    }

    const profileRatePercent = new Prisma.Decimal(profile.defaultVatRate);
    if (
      !profileRatePercent.greaterThan(0) ||
      profileRatePercent.greaterThan(100)
    ) {
      throw new BadRequestException({
        code: 'BUSINESS_VAT_RATE_INVALID',
        message:
          'Business / IRD Profile has an invalid VAT rate. Fix it before adding a custom item.',
      });
    }

    return {
      vatIncludedSnapshot: true,
      taxTreatmentSnapshot: TaxTreatment.TAXABLE,
      taxRateSnapshot: profileRatePercent.div(100).toDecimalPlaces(6),
      taxClassificationCodeSnapshot: null,
      taxClassificationSourceSnapshot: TaxClassificationSource.SYSTEM,
      taxClassificationVersionSnapshot: null,
      taxClassificationEffectiveFromSnapshot: profile.updatedAt,
      taxClassificationCapturedAt: capturedAt,
    };
  }

  private copyOrderItemVatSnapshot(item: {
    vatIncludedSnapshot: boolean | null;
    taxTreatmentSnapshot: TaxTreatment | null;
    taxRateSnapshot: Prisma.Decimal | null;
    taxClassificationCodeSnapshot: string | null;
    taxClassificationSourceSnapshot: TaxClassificationSource | null;
    taxClassificationVersionSnapshot: number | null;
    taxClassificationEffectiveFromSnapshot: Date | null;
    taxClassificationCapturedAt: Date | null;
  }): OrderItemVatSnapshot {
    return {
      vatIncludedSnapshot: item.vatIncludedSnapshot,
      taxTreatmentSnapshot: item.taxTreatmentSnapshot,
      taxRateSnapshot: item.taxRateSnapshot,
      taxClassificationCodeSnapshot: item.taxClassificationCodeSnapshot,
      taxClassificationSourceSnapshot: item.taxClassificationSourceSnapshot,
      taxClassificationVersionSnapshot: item.taxClassificationVersionSnapshot,
      taxClassificationEffectiveFromSnapshot:
        item.taxClassificationEffectiveFromSnapshot,
      taxClassificationCapturedAt: item.taxClassificationCapturedAt,
    };
  }

  private isBillableDiscountItem(item: { status?: unknown }) {
    const status = String(item.status || '').toUpperCase();
    return !(
      status.includes('PENDING') ||
      status.includes('DRAFT') ||
      status.includes('UNPLACED') ||
      status.includes('CANCEL') ||
      status.includes('VOID') ||
      status.includes('RETURN') ||
      status.includes('REFUND')
    );
  }
  private getOrderDiscountTaxableGross(
    items: Array<{
      id?: string;
      quantity?: number;
      status?: unknown;
      totalPrice: Prisma.Decimal | number | string;
      vatIncludedSnapshot?: boolean | null;
      taxTreatmentSnapshot?: TaxTreatment | null;
      taxRateSnapshot?: Prisma.Decimal | number | string | null;
      menuItem?: { vatIncluded?: boolean | null } | null;
    }>,
    treatedQuantityByItemId: ReadonlyMap<string, number> = new Map(),
  ) {
    const legacyVatDivisor = new Prisma.Decimal(1.13);
    return items
      .filter((item) => this.isBillableDiscountItem(item))
      .reduce((sum, item) => {
        const lineTotal = new Prisma.Decimal(item.totalPrice).toDecimalPlaces(2);
        const itemQuantity = Math.max(1, Math.trunc(Number(item.quantity ?? 1)));
        const treatedQuantity = item.id
          ? Math.min(
              itemQuantity,
              Math.max(
                0,
                Math.trunc(Number(treatedQuantityByItemId.get(item.id) ?? 0)),
              ),
            )
          : 0;
        const chargeableFraction = new Prisma.Decimal(
          itemQuantity - treatedQuantity,
        ).div(itemQuantity);
        const discountEligibleLineTotal =
          lineTotal.times(chargeableFraction);
        const treatment = item.taxTreatmentSnapshot ?? null;

        if (!discountEligibleLineTotal.greaterThan(0)) {
          return sum;
        }

        if (
          treatment === TaxTreatment.NON_TAXABLE ||
          treatment === TaxTreatment.EXEMPT ||
          treatment === TaxTreatment.ZERO_RATED
        ) {
          return sum.plus(discountEligibleLineTotal);
        }

        if (treatment === TaxTreatment.TAXABLE) {
          const rate =
            item.taxRateSnapshot === null ||
            item.taxRateSnapshot === undefined
              ? null
              : new Prisma.Decimal(item.taxRateSnapshot);
          if (rate === null || !rate.greaterThan(0) || rate.greaterThan(1)) {
            throw new BadRequestException({
              code: 'ORDER_ITEM_VAT_SNAPSHOT_INCOMPLETE',
              message:
                'An order item has an incomplete VAT snapshot. Remove it and add it again from Menu before applying a discount.',
            });
          }
          const vatIncluded = item.vatIncludedSnapshot ?? true;
          return sum.plus(
            vatIncluded
              ? discountEligibleLineTotal.div(
                  new Prisma.Decimal(1).plus(rate),
                )
              : discountEligibleLineTotal,
          );
        }

        const legacyVatIncluded =
          item.vatIncludedSnapshot ?? item.menuItem?.vatIncluded ?? true;
        return sum.plus(
          legacyVatIncluded
            ? discountEligibleLineTotal.div(legacyVatDivisor)
            : discountEligibleLineTotal,
        );
      }, new Prisma.Decimal(0))
      .toDecimalPlaces(2);
  }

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
        requireApprovalForServedCancellation: false,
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
    actorRole = '',
  ) {
    const existing = await this.getOrderControlSettings(businessId);
    if (dto.requireApprovalForServedCancellation !== undefined && actorRole !== 'OWNER') {
      throw new ForbiddenException('Only an owner can change served-item cancellation approval policy.');
    }
    if (dto.requireApprovalForServedCancellation !== undefined && typeof dto.requireApprovalForServedCancellation !== 'boolean') {
      throw new BadRequestException('Served cancellation approval policy must be true or false.');
    }
    const rawLimit = Number(dto.voidTimeLimitMinutes);
    const voidTimeLimitMinutes =
      Number.isInteger(rawLimit) && rawLimit >= 1 && rawLimit <= 1440
        ? rawLimit
        : existing.voidTimeLimitMinutes;
    return this.prisma.posOrderControlSetting.update({
      where: { businessId },
      data: {
        voidTimeLimitMinutes,
        requireApprovalForServedCancellation: typeof dto.requireApprovalForServedCancellation === 'boolean'
          ? dto.requireApprovalForServedCancellation
          : existing.requireApprovalForServedCancellation,
        voidAllowedRoles: this.cleanRoleList(
          dto.voidAllowedRoles,
          existing.voidAllowedRoles,
        ),
        voidAllowedUserIds: dto.voidAllowedUserIds === undefined
          ? existing.voidAllowedUserIds
          : this.cleanUserIdList(dto.voidAllowedUserIds),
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

  private normalizeTakeawayFulfillmentType(value: unknown) {
    const normalized = String(value || 'PICKUP').trim().toUpperCase();
    if (normalized === 'DELIVERY') return TakeawayFulfillmentType.DELIVERY;
    if (normalized === 'PICKUP') return TakeawayFulfillmentType.PICKUP;
    throw new BadRequestException({
      code: 'TAKEAWAY_FULFILLMENT_TYPE_INVALID',
      message: 'Fulfillment must be Pickup or Delivery.',
    });
  }

  private normalizeTakeawayOrderChannel(value: unknown) {
    const normalized = String(value || 'WALK_IN').trim().toUpperCase();
    if (normalized === 'PHONE') return TakeawayOrderChannel.PHONE;
    if (normalized === 'ONLINE') return TakeawayOrderChannel.ONLINE;
    if (normalized === 'WALK_IN') return TakeawayOrderChannel.WALK_IN;
    throw new BadRequestException({
      code: 'TAKEAWAY_ORDER_CHANNEL_INVALID',
      message: 'Order source must be Walk-in, Phone, or Online.',
    });
  }

  private normalizeTakeawayRequestedAt(value: unknown) {
    const clean = String(value || '').trim();
    if (!clean) return null;
    const parsed = new Date(clean);
    if (Number.isNaN(parsed.getTime())) {
      throw new BadRequestException({
        code: 'TAKEAWAY_REQUESTED_TIME_INVALID',
        message: 'Scheduled pickup or delivery time is invalid.',
      });
    }
    if (parsed.getTime() <= Date.now()) {
      throw new BadRequestException({
        code: 'TAKEAWAY_REQUESTED_TIME_PAST',
        message: 'Choose a future pickup or delivery time.',
      });
    }
    return parsed;
  }

  private assertTakeawayDetails(params: {
    fulfillmentType: TakeawayFulfillmentType;
    orderChannel: TakeawayOrderChannel;
    customerPhone?: string | null;
    deliveryAddress?: string | null;
  }) {
    const phone = String(params.customerPhone || '').replace(/\D/g, '');
    const deliveryAddress = String(params.deliveryAddress || '').trim();
    if (params.fulfillmentType === TakeawayFulfillmentType.DELIVERY) {
      if (phone.length < 7) {
        throw new BadRequestException({
          code: 'TAKEAWAY_DELIVERY_PHONE_REQUIRED',
          message: 'A contact phone number is required for Delivery.',
        });
      }
      if (deliveryAddress.length < 4) {
        throw new BadRequestException({
          code: 'TAKEAWAY_DELIVERY_ADDRESS_REQUIRED',
          message: 'Enter a delivery address before creating the order.',
        });
      }
    }
    if (
      params.orderChannel === TakeawayOrderChannel.PHONE &&
      phone.length < 7
    ) {
      throw new BadRequestException({
        code: 'TAKEAWAY_PHONE_ORDER_CONTACT_REQUIRED',
        message: 'A contact phone number is required for Phone orders.',
      });
    }
  }

  private isTakeawayProductionReady(order: {
    items?: Array<{
      status?: OrderItemStatus | string | null;
      quantity?: Prisma.Decimal | number | string | null;
    }>;
    productionTickets?: Array<{ status: ProductionTicketStatus }>;
  }) {
    const activeItems = (order.items || []).filter((item) => {
      const status = String(item.status || '').toUpperCase();
      const quantity = Number(item.quantity || 0);
      return status !== 'CANCELLED' && Number.isFinite(quantity) && quantity > 0;
    });
    if (
      activeItems.some(
        (item) => String(item.status || '').toUpperCase() === 'PENDING',
      )
    ) {
      return false;
    }
    const activeTickets = (order.productionTickets || []).filter(
      (ticket) => ticket.status !== ProductionTicketStatus.CANCELLED,
    );
    return (
      activeTickets.length === 0 ||
      activeTickets.every(
        (ticket) => ticket.status === ProductionTicketStatus.COMPLETED,
      )
    );
  }

  private takeawayPaymentEffectiveAmount(payment: {
    amount?: Prisma.Decimal | number | string | null;
    status?: PaymentStatus | string | null;
    refundedAmount?: Prisma.Decimal | number | string | null;
  }) {
    const status = String(payment.status || '').toUpperCase();
    const amount = Math.max(Number(payment.amount || 0), 0);
    if (!Number.isFinite(amount)) return 0;
    if (status === 'VOIDED' || status === 'FAILED') return 0;
    if (status === 'REFUNDED') {
      const refunded = Math.max(Number(payment.refundedAmount || amount), 0);
      return Math.max(amount - (Number.isFinite(refunded) ? refunded : amount), 0);
    }
    return amount;
  }

  private resolveTakeawayCommercialSummary(
    order: {
      fulfillmentType?: TakeawayFulfillmentType | string | null;
      takeawayHandedOverAt?: Date | string | null;
      takeawayDispatchedAt?: Date | string | null;
      takeawayDeliveredAt?: Date | string | null;
      takeawayCompletedAt?: Date | string | null;
      status: OrderStatus;
      taxInvoice?: {
        id?: string | null;
        finalizedAt?: Date | string | null;
        grandTotal?: Prisma.Decimal | number | string | null;
        customerPayableAmount?: Prisma.Decimal | number | string | null;
      } | null;
      items?: Array<{
        status?: OrderItemStatus | string | null;
        quantity?: Prisma.Decimal | number | string | null;
        unitPrice?: Prisma.Decimal | number | string | null;
        totalPrice?: Prisma.Decimal | number | string | null;
      }>;
      productionTickets?: Array<{ status: ProductionTicketStatus }>;
    },
    payments: Array<{
      source: PaymentSource;
      amount: Prisma.Decimal | number | string;
      status: PaymentStatus;
      refundedAmount?: Prisma.Decimal | number | string | null;
    }> = [],
  ) {
    const orderValue = (order.items || [])
      .filter((item) => {
        const status = String(item.status || '').toUpperCase();
        return status !== 'CANCELLED' && Number(item.quantity || 0) > 0;
      })
      .reduce((sum, item) => {
        const direct = Number(item.totalPrice || 0);
        if (Number.isFinite(direct) && direct > 0) return sum + direct;
        const quantity = Math.max(Number(item.quantity || 0), 0);
        const unitPrice = Math.max(Number(item.unitPrice || 0), 0);
        return sum + quantity * unitPrice;
      }, 0);
    const invoiceTotal = Number(
      order.taxInvoice?.customerPayableAmount ?? order.taxInvoice?.grandTotal ?? 0,
    );
    const amountDue = Math.max(
      Number.isFinite(invoiceTotal) && invoiceTotal > 0 ? invoiceTotal : orderValue,
      0,
    );
    const advanceCollectedAmount = payments
      .filter((payment) => payment.source === PaymentSource.TakeawayAdvance)
      .reduce(
        (sum, payment) => sum + this.takeawayPaymentEffectiveAmount(payment),
        0,
      );
    const finalSettlementCollectedAmount = payments
      .filter((payment) => payment.source === PaymentSource.PosInvoice)
      .reduce(
        (sum, payment) => sum + this.takeawayPaymentEffectiveAmount(payment),
        0,
      );
    const collectedAmount = Math.max(
      advanceCollectedAmount + finalSettlementCollectedAmount,
      0,
    );
    const balanceDue = Math.max(amountDue - collectedAmount, 0);
    const financialState =
      amountDue > 0 && balanceDue <= 0.009
        ? 'PAID'
        : collectedAmount > 0
          ? 'PARTIAL'
          : 'UNPAID';
    const productionReady = this.isTakeawayProductionReady(order);
    const fulfillmentType =
      String(order.fulfillmentType || '').toUpperCase() === 'DELIVERY'
        ? TakeawayFulfillmentType.DELIVERY
        : TakeawayFulfillmentType.PICKUP;
    let fulfillmentState = productionReady ? 'READY' : 'IN_PREPARATION';
    if (fulfillmentType === TakeawayFulfillmentType.PICKUP) {
      if (order.takeawayHandedOverAt) fulfillmentState = 'HANDED_OVER';
    } else if (order.takeawayDeliveredAt) {
      fulfillmentState = 'DELIVERED';
    } else if (order.takeawayDispatchedAt) {
      fulfillmentState = 'DISPATCHED';
    }
    if (order.status === OrderStatus.CANCELLED) fulfillmentState = 'CANCELLED';

    return {
      takeawayProductionState: productionReady ? 'READY' : 'PREPARING',
      takeawayFulfillmentState: fulfillmentState,
      takeawayFiscalState: order.taxInvoice?.finalizedAt ? 'FINAL_INVOICE' : 'UNBILLED',
      takeawayFinancialState: financialState,
      takeawayOrderValue: Number(amountDue.toFixed(2)),
      takeawayAdvanceCollectedAmount: Number(advanceCollectedAmount.toFixed(2)),
      takeawayFinalSettlementCollectedAmount: Number(
        finalSettlementCollectedAmount.toFixed(2),
      ),
      takeawayCollectedAmount: Number(collectedAmount.toFixed(2)),
      takeawayBalanceDue: Number(balanceDue.toFixed(2)),
    };
  }

  private async decorateTakeawayOrderCommercially(
    businessId: string,
    order: any,
  ) {
    if (!order || order.tableId) return order;
    const payments = await this.prisma.paymentReceipt.findMany({
      where: {
        businessId,
        orderId: order.id,
        source: { in: [PaymentSource.TakeawayAdvance, PaymentSource.PosInvoice] },
      },
      select: {
        source: true,
        amount: true,
        status: true,
        refundedAmount: true,
      },
    });
    return {
      ...order,
      ...this.resolveTakeawayCommercialSummary(order, payments),
    };
  }

  private async resolveTakeawayCommercialSummaryInTransaction(
    tx: Prisma.TransactionClient,
    businessId: string,
    order: any,
  ) {
    const payments = await tx.paymentReceipt.findMany({
      where: {
        businessId,
        orderId: order.id,
        source: { in: [PaymentSource.TakeawayAdvance, PaymentSource.PosInvoice] },
      },
      select: {
        source: true,
        amount: true,
        status: true,
        refundedAmount: true,
      },
    });
    return this.resolveTakeawayCommercialSummary(order, payments);
  }

  async reconcileTakeawayCommercialStateInTransaction(
    tx: Prisma.TransactionClient,
    businessId: string,
    orderId: string,
    actorUserId?: string | null,
    reason = 'Take-away commercial lifecycle reconciled.',
  ) {
    const order = await tx.order.findFirst({
      where: { id: orderId, businessId },
      include: {
        taxInvoice: {
          select: {
            id: true,
            finalizedAt: true,
            grandTotal: true,
            customerPayableAmount: true,
          },
        },
        items: {
          where: {
            status: { not: OrderItemStatus.CANCELLED },
            quantity: { gt: 0 },
          },
          select: {
            status: true,
            quantity: true,
            unitPrice: true,
            totalPrice: true,
          },
        },
        productionTickets: { select: { status: true } },
      },
    });
    if (!order || order.tableId || order.status === OrderStatus.CANCELLED) {
      return order;
    }

    const summary = await this.resolveTakeawayCommercialSummaryInTransaction(
      tx,
      businessId,
      order,
    );
    const fulfillmentType =
      order.fulfillmentType === TakeawayFulfillmentType.DELIVERY
        ? TakeawayFulfillmentType.DELIVERY
        : TakeawayFulfillmentType.PICKUP;
    const fulfillmentComplete =
      fulfillmentType === TakeawayFulfillmentType.DELIVERY
        ? Boolean(order.takeawayDeliveredAt)
        : Boolean(order.takeawayHandedOverAt);
    const fiscalComplete = Boolean(order.taxInvoice?.finalizedAt);
    const financialComplete =
      summary.takeawayFinancialState === 'PAID' && summary.takeawayBalanceDue <= 0.009;
    const productionReady = this.isTakeawayProductionReady(order);

    /*
     * LANE-A ORDERS R8B - PROFESSIONAL TAKE-AWAY COMPLETION AUTHORITY
     *
     * Billing and payment remain independent from production: a Take-away order
     * may be FINAL_INVOICE / PAID while KOT/BOT is still pending or preparing.
     *
     * Operational completion is stricter. The order becomes terminal only when:
     * - the immutable Final Invoice exists,
     * - the customer balance is fully settled,
     * - production is resolved / Ready, and
     * - the governed fulfillment milestone is complete.
     *
     * This keeps paid-but-preparing and paid-but-awaiting-handoff orders visible
     * in the operational queue instead of silently closing them.
     */
    const shouldBeCompleted =
      fiscalComplete &&
      financialComplete &&
      productionReady &&
      fulfillmentComplete;

    let nextStatus = order.status;
    if (shouldBeCompleted) {
      nextStatus = OrderStatus.COMPLETED;
    } else if (fiscalComplete) {
      nextStatus = financialComplete ? OrderStatus.SETTLED : OrderStatus.BILLED;
    }

    const wasCompleted = order.status === OrderStatus.COMPLETED;
    const statusChanged = nextStatus !== order.status;
    const completedAtShouldExist = shouldBeCompleted;
    const completionChanged =
      completedAtShouldExist !== Boolean(order.takeawayCompletedAt);

    if (!statusChanged && !completionChanged) {
      return {
        ...order,
        ...summary,
      };
    }

    const now = new Date();
    const updated = await tx.order.update({
      where: { id: order.id },
      data: {
        status: nextStatus,
        takeawayCompletedAt: shouldBeCompleted
          ? order.takeawayCompletedAt || now
          : null,
        takeawayCompletedByUserId: shouldBeCompleted
          ? order.takeawayCompletedByUserId || actorUserId || null
          : null,
      },
    });

    await tx.orderLifecycleLog.create({
      data: {
        businessId,
        orderId: order.id,
        action: shouldBeCompleted
          ? 'TAKEAWAY_COMMERCIAL_COMPLETED'
          : wasCompleted
            ? 'TAKEAWAY_COMMERCIAL_REOPENED'
            : 'TAKEAWAY_COMMERCIAL_RECONCILED',
        reason,
        performedByUserId: actorUserId || null,
        metadata: {
          source: 'TAKEAWAY_COMMERCIAL_LIFECYCLE',
          previousStatus: order.status,
          nextStatus,
          fulfillmentType,
          fulfillmentComplete,
          fulfillmentRequiredForCompletion: true,
          productionReady,
          completionAuthority: 'PRODUCTION_FULFILLMENT_AND_ORDER_TO_CASH',
          fiscalComplete,
          financialComplete,
          financialState: summary.takeawayFinancialState,
          balanceDue: summary.takeawayBalanceDue,
          completedAt: shouldBeCompleted
            ? (updated.takeawayCompletedAt || now).toISOString()
            : null,
        },
      },
    });

    return {
      ...order,
      ...updated,
      ...summary,
    };
  }

  private resolveTakeawayWorkspaceState(order: {
    status: OrderStatus;
    isHeld?: boolean | null;
    takeawayCompletedAt?: Date | string | null;
    items?: Array<{
      status?: OrderItemStatus | string | null;
      quantity?: Prisma.Decimal | number | string | null;
    }>;
    productionTickets?: Array<{ status: ProductionTicketStatus }>;
  }) {
    if (order.status === OrderStatus.CANCELLED) return 'CANCELLED';
    if (
      order.status === OrderStatus.COMPLETED ||
      order.takeawayCompletedAt
    ) {
      return 'COMPLETED';
    }

    const activeItems = (order.items || []).filter((item) => {
      const status = String(item.status || '').toUpperCase();
      const quantity = Number(item.quantity || 0);
      return status !== 'CANCELLED' && Number.isFinite(quantity) && quantity > 0;
    });
    const hasPendingDraft = activeItems.some(
      (item) => String(item.status || '').toUpperCase() === 'PENDING',
    );

    if (order.status === OrderStatus.OPEN) {
      if (order.isHeld) return 'HELD';
      return activeItems.length > 0 ? 'DRAFT' : 'INTAKE';
    }

    if (
      order.status === OrderStatus.SENT_TO_KITCHEN ||
      order.status === OrderStatus.BILLED ||
      order.status === OrderStatus.SETTLED
    ) {
      if (hasPendingDraft) return 'IN_PREPARATION';
      const activeTickets = (order.productionTickets || []).filter(
        (ticket) => ticket.status !== ProductionTicketStatus.CANCELLED,
      );
      const productionReady =
        activeTickets.length === 0 ||
        activeTickets.every(
          (ticket) => ticket.status === ProductionTicketStatus.COMPLETED,
        );
      return productionReady ? 'READY' : 'IN_PREPARATION';
    }

    return 'DRAFT';
  }

  // Hotel operational date is a property-local calendar day, not Restaurant Day In.
  // Persist this immutable snapshot in the room order's lifecycle audit at creation.
  // It is deliberately NOT a hotel folio, tax invoice, or inventory consumption event.
  private accommodationOperationalDate(timezone: string | null | undefined, at: Date) {
    const zone = String(timezone || 'Asia/Kathmandu').trim() || 'Asia/Kathmandu';
    let parts: Intl.DateTimeFormatPart[];
    try {
      parts = new Intl.DateTimeFormat('en-US', {
        timeZone: zone, year: 'numeric', month: '2-digit', day: '2-digit',
      }).formatToParts(at);
    } catch {
      throw new ConflictException('Hotel timezone is invalid. Ask an administrator to correct the property timezone.');
    }
    const value = (type: string) => parts.find(part => part.type === type)?.value || '';
    const date = `${value('year')}-${value('month')}-${value('day')}`;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
      throw new ConflictException('Hotel operational date could not be determined safely.');
    }
    return { date, timezone: zone };
  }

  // Room-specific POS order intake. The existing POS order, item, inventory and
  // production tables are authoritative; this method never writes a hotel folio.
  private async roomFoodContext(
    tx: Prisma.TransactionClient,
    businessId: string,
    propertyId: string,
    unitId: string,
    lockRoom = false,
  ) {
    if (lockRoom) {
      const rows = await tx.$queryRaw<Array<{ id: string }>>`
        SELECT "id" FROM "AccommodationUnit"
        WHERE "id" = ${unitId} AND "businessId" = ${businessId}
          AND "propertyId" = ${propertyId} FOR UPDATE`;
      if (!rows.length) throw new NotFoundException('Room not found');
    }
    const unit = await tx.accommodationUnit.findFirst({
      where: { id: unitId, businessId, propertyId, isActive: true },
      select: { id: true, code: true },
    });
    const property = await tx.accommodationProperty.findFirst({
      where: { id: propertyId, businessId, isActive: true },
      select: { id: true, posOutletId: true, timezone: true },
    });
    if (!unit || !property) throw new NotFoundException('Active room not found');
    if (!property.posOutletId) throw new ConflictException('Connect the hotel to an active POS outlet first');
    const outlet = await tx.outlet.findFirst({
      where: { id: property.posOutletId, businessId, status: OutletStatus.ACTIVE,
        type: { in: ['RESTAURANT', 'CAFE', 'BAR', 'HOTEL', 'CLOUD_KITCHEN'] } },
      select: { id: true, name: true },
    });
    if (!outlet) throw new ConflictException('The hotel POS outlet is no longer active');
    // Do not borrow an outlet with no active POS/order/menu entitlement.
    const required = [PlatformModuleKey.POS, PlatformModuleKey.ORDERS, PlatformModuleKey.MENU];
    const [businessModules, outletModules] = await Promise.all([
      tx.businessModuleSetting.findMany({ where: { businessId, moduleKey: { in: required } }, select: { moduleKey: true, isEnabled: true } }),
      tx.outletModuleSetting.findMany({ where: { businessId, outletId: outlet.id, moduleKey: { in: required } }, select: { moduleKey: true, isEnabled: true } }),
    ]);
    for (const moduleKey of required) {
      if (!businessModules.some(row => row.moduleKey === moduleKey && row.isEnabled) ||
          !outletModules.some(row => row.moduleKey === moduleKey && row.isEnabled)) {
        throw new ForbiddenException(`Required POS module ${moduleKey} is not enabled for this outlet`);
      }
    }
    const reservation = await tx.accommodationReservation.findFirst({
      where: { businessId, propertyId, unitId, status: 'CHECKED_IN' },
      select: { id: true },
    });
    return { unit, property, outlet, reservation };
  }

  async getAccommodationRoomFoodCatalog(businessId: string, propertyId: string, unitId: string) {
    return this.prisma.$transaction(async tx => {
      const context = await this.roomFoodContext(tx, businessId, propertyId, unitId);
      const items = await tx.menuItem.findMany({
        where: { businessId, isDeleted: false, isAvailable: true, showInPOS: true,
          category: { isActive: true }, department: { isActive: true },
          OR: [{ typeId: null }, { type: { isActive: true } }],
          outletAssignments: { some: { businessId, outletId: context.outlet.id, isAvailable: true, showInPOS: true } } },
        select: { id: true, name: true, department: { select: { name: true } },
          category: { select: { name: true } },
          outletAssignments: { where: { businessId, outletId: context.outlet.id }, take: 1, select: { priceOverride: true } } },
        orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }], take: 300,
      });
      return { propertyId, unitId, outletId: context.outlet.id, outletName: context.outlet.name,
        canPlaceOrder: Boolean(context.reservation),
        items: items.map(item => ({ id: item.id, name: item.name,
          department: item.department.name, category: item.category.name,
          price: item.outletAssignments[0]?.priceOverride.toFixed(2) || '0.00' })) };
    });
  }

  async listAccommodationRoomFoodOrders(businessId: string, propertyId: string, unitId: string) {
    await this.prisma.accommodationUnit.findFirstOrThrow({ where: { id: unitId, businessId, propertyId } });
    const links = await this.prisma.accommodationRoomPosOrder.findMany({
      where: { businessId, propertyId, unitId }, orderBy: { createdAt: 'desc' }, take: 50,
      include: { order: { select: { id: true, orderNumber: true, orderOrigin: true, status: true, createdAt: true,
        items: { select: { id: true, quantity: true, unitPrice: true, totalPrice: true, status: true,
          menuItem: { select: { name: true } } } },
        productionTickets: { select: { id: true, status: true, ticketNumber: true } },
      } } },
    });
    return links.map(link => ({ id: link.orderId, orderNumber: link.order.orderNumber, status: link.order.status,
      origin: link.order.orderOrigin, outletId: link.outletId, reservationId: link.reservationId,
      createdAt: link.createdAt, items: link.order.items, tickets: link.order.productionTickets }));
  }

  async createAccommodationRoomFoodOrder(
    businessId: string,
    actorInput: OrderFohActorInput,
    propertyId: string,
    unitId: string,
    dto: CreateAccommodationRoomFoodOrderDto,
  ) {
    const items = dto.items.map(item => ({ menuItemId: item.menuItemId.trim(), quantity: item.quantity,
      preparationNote: (item.preparationNote || '').trim() }));
    if (new Set(items.map(item => item.menuItemId)).size !== items.length) {
      throw new BadRequestException('Combine duplicate menu items before submitting');
    }
    const requestSignature = createHash('sha256').update(JSON.stringify({ propertyId, unitId,
      expectedReservationId: dto.expectedReservationId, items, note: (dto.note || '').trim() })).digest('hex');
    // Existing P8B drafts used a signature without the expected-stay field.
    // Allow a retry only when its persisted room/stay/actor also match exactly.
    const legacyRequestSignature = createHash('sha256').update(JSON.stringify({ propertyId, unitId, items,
      note: (dto.note || '').trim() })).digest('hex');
    return this.prisma.$transaction(async tx => {
      const context = await this.roomFoodContext(tx, businessId, propertyId, unitId, true);
      const actor = await this.resolveFohActor(tx, businessId, actorInput);
      const outletId = context.outlet.id;
      for (const permission of ['pos.order.create', 'pos.item.add']) {
        await this.staffPermissionService.require({ userId: actor.id, role: actor.role, businessId }, permission, businessId, outletId);
      }
      const existing = await tx.accommodationRoomPosOrder.findUnique({
        where: { businessId_requestKey: { businessId, requestKey: dto.requestKey } },
        include: { order: { include: { items: { include: { menuItem: { select: { name: true } } } } } } },
      });
      if (existing) {
        if (existing.propertyId !== propertyId || existing.unitId !== unitId ||
            existing.reservationId !== dto.expectedReservationId ||
            (existing.requestSignature !== requestSignature && existing.requestSignature !== legacyRequestSignature) ||
            existing.createdByUserId !== actor.id) {
          throw new ConflictException('Request key already belongs to another room food order');
        }
        return existing.order;
      }
      // The room row was locked in roomFoodContext. Check-in and checkout take the
      // same lock, so the selected guest cannot be swapped during this create.
      // Idempotent retries above return the originally linked order even if the stay has ended.
      const checkedIn = await tx.accommodationReservation.findMany({
        where: { businessId, propertyId, unitId, status: 'CHECKED_IN' },
        select: { id: true }, take: 2,
      });
      if (checkedIn.length !== 1 || checkedIn[0].id !== dto.expectedReservationId) {
        throw new ConflictException('The checked-in stay changed. Refresh the room before saving this order.');
      }
      const verifiedReservationId = checkedIn[0].id;
      // New hotel room-service orders use a property-local date. They must not
      // silently join (or open) the restaurant's Business Day/cash lifecycle.
      const hotelDay = this.accommodationOperationalDate(context.property.timezone, new Date());
      await this.acquireTransactionLock(tx, `orders:sequence:${businessId}`);
      const last = await tx.order.findFirst({ where: { businessId }, orderBy: { orderNumber: 'desc' }, select: { orderNumber: true } });
      const order = await tx.order.create({ data: {
        businessId, businessDayId: null, orderNumber: (last?.orderNumber ?? 0) + 1,
        orderOrigin: 'ROOM_SERVICE', tableId: null, status: OrderStatus.OPEN,
        note: `Room ${context.unit.code}${dto.note?.trim() ? ' · ' + dto.note.trim() : ''}`.slice(0, 500),
        createdByUserId: actor.id, takeawayIntakeStartedAt: null,
      } });
      for (const entry of items) {
        await this.acquireTransactionLock(tx, `menu-item:lifecycle:${businessId}:${entry.menuItemId}`);
        const menuItem = await tx.menuItem.findFirst({
          where: { id: entry.menuItemId, businessId, isDeleted: false, isAvailable: true, showInPOS: true,
            category: { isActive: true }, department: { isActive: true },
            OR: [{ typeId: null }, { type: { isActive: true } }],
            outletAssignments: { some: { businessId, outletId, isAvailable: true, showInPOS: true } } },
          include: { outletAssignments: { where: { businessId, outletId }, take: 1 } },
        });
        if (!menuItem || !menuItem.outletAssignments[0]) {
          throw new ConflictException(`Menu item ${entry.menuItemId} is no longer available at the mapped POS outlet`);
        }
        const price = menuItem.outletAssignments[0].priceOverride;
        await tx.orderItem.create({ data: {
          businessId, orderId: order.id, menuItemId: menuItem.id,
          quantity: entry.quantity, unitPrice: price,
          totalPrice: new Prisma.Decimal(price).mul(entry.quantity),
          hsCodeSnapshot: this.normalizeHsCode(menuItem.hsCode),
          ...this.buildMenuItemVatSnapshot(menuItem, new Date()),
          preparationNote: entry.preparationNote || null, status: OrderItemStatus.PENDING,
        } });
      }
      await tx.accommodationRoomPosOrder.create({ data: {
        businessId, propertyId, unitId, reservationId: verifiedReservationId,
        orderId: order.id, outletId, requestKey: dto.requestKey, requestSignature, createdByUserId: actor.id,
      } });
      await tx.orderLifecycleLog.create({ data: { businessId, orderId: order.id, action: 'ORDER_CREATED',
        performedByUserId: actor.id,
        metadata: { source: 'ACCOMMODATION_ROOM_PORTAL', orderType: 'ROOM_SERVICE',
          propertyId, unitId, reservationId: verifiedReservationId, outletId,
          hotelOperationalDate: hotelDay.date, hotelTimezone: hotelDay.timezone,
          restaurantBusinessDayId: null,
          inventorySettlement: 'AWAITING_GOVERNED_HOTEL_FINANCIAL_RELEASE' } } });
      return tx.order.findFirstOrThrow({ where: { id: order.id, businessId },
        include: { items: { include: { menuItem: { select: { name: true } } } } } });
    }, { timeout: 20000 });
  }

  // These two operations only act on unsent room-service drafts. Acquire the
  // same dispatch advisory lock before the room lock, matching the KOT path.
  // No generic Orders cancellation is exposed from Accommodation POS.
  private async lockedAccommodationDraft(
    tx: Prisma.TransactionClient, businessId: string, actorInput: OrderFohActorInput,
    propertyId: string, unitId: string, orderId: string,
    dto: CancelAccommodationRoomFoodDraftDto | UpdateAccommodationRoomFoodDraftDto,
    permission: string,
  ) {
    await this.acquireTransactionLock(tx, `orders:production-dispatch:${businessId}:${orderId}`);
    const context = await this.roomFoodContext(tx, businessId, propertyId, unitId, true);
    const actor = await this.resolveFohActor(tx, businessId, actorInput);
    await this.staffPermissionService.require(
      { userId: actor.id, role: actor.role, businessId }, permission, businessId, context.outlet.id);
    const link = await tx.accommodationRoomPosOrder.findFirst({
      where: { businessId, propertyId, unitId, orderId, outletId: context.outlet.id },
      select: { reservationId: true },
    });
    if (!link || link.reservationId !== dto.expectedReservationId) {
      throw new ConflictException('This order does not belong to the selected guest stay');
    }
    const checkedIn = await tx.accommodationReservation.findMany({
      where: { businessId, propertyId, unitId, status: 'CHECKED_IN' },
      select: { id: true }, take: 2,
    });
    if (checkedIn.length !== 1 || checkedIn[0].id !== dto.expectedReservationId) {
      throw new ConflictException('The room stay changed. Refresh before modifying the draft');
    }
    const lockedOrder = await tx.$queryRaw<Array<{ id: string }>>`
      SELECT "id" FROM "Order" WHERE "id"=${orderId} AND "businessId"=${businessId} FOR UPDATE`;
    if (!lockedOrder.length) throw new NotFoundException('Room draft not found');
    const order = await tx.order.findFirst({
      where: { id: orderId, businessId, orderOrigin: 'ROOM_SERVICE' },
      include: { items: true, taxInvoice: { select: { id: true } },
        productionTickets: { select: { id: true } },
        },
    });
    const paymentCount = await tx.paymentReceipt.count({ where: { businessId, orderId } });
    if (!order || order.status !== OrderStatus.OPEN || order.taxInvoice || paymentCount > 0 ||
        order.productionTickets.length ||
        order.items.length === 0 || order.items.some(item => item.status !== OrderItemStatus.PENDING)) {
      throw new ConflictException('Only an unproduced, unpaid, open room draft can be changed or cancelled');
    }
    if (order.updatedAt.toISOString() !== dto.expectedUpdatedAt ||
        order.items.length !== dto.expectedItems.length) {
      throw new ConflictException('This draft was modified. Refresh before trying again');
    }
    const expected = new Map(dto.expectedItems.map(item => [item.id, item]));
    if (expected.size !== dto.expectedItems.length || order.items.some(item => {
      const previous = expected.get(item.id);
      return !previous || previous.quantity !== item.quantity ||
        previous.updatedAt !== item.updatedAt.toISOString();
    })) {
      throw new ConflictException('Draft item details changed. Refresh before trying again');
    }
    return { context, actor, order, link };
  }

  async updateAccommodationRoomFoodDraft(
    businessId: string, actorInput: OrderFohActorInput, propertyId: string,
    unitId: string, orderId: string, dto: UpdateAccommodationRoomFoodDraftDto,
  ) {
    const entries = dto.items.map(item => ({ menuItemId: item.menuItemId.trim(),
      quantity: item.quantity, preparationNote: (item.preparationNote || '').trim() }));
    if (new Set(entries.map(item => item.menuItemId)).size !== entries.length) {
      throw new BadRequestException('Combine duplicate menu items before saving the draft');
    }
    return this.prisma.$transaction(async tx => {
      const { context, actor, order } = await this.lockedAccommodationDraft(
        tx, businessId, actorInput, propertyId, unitId, orderId, dto, 'pos.item.quantity');
      for (const permission of ['pos.item.add', 'pos.item.removeUnplaced']) {
        await this.staffPermissionService.require(
          { userId: actor.id, role: actor.role, businessId }, permission, businessId, context.outlet.id);
      }
      const priced: Array<{ menuItemId: string; hsCodeSnapshot: string | null; vat: ReturnType<OrdersService['buildMenuItemVatSnapshot']>; price: Prisma.Decimal; entry: typeof entries[number] }> = [];
      for (const entry of entries) {
        await this.acquireTransactionLock(tx, `menu-item:lifecycle:${businessId}:${entry.menuItemId}`);
        const menuItem = await tx.menuItem.findFirst({
          where: { id: entry.menuItemId, businessId, isDeleted: false, isAvailable: true, showInPOS: true,
            category: { isActive: true }, department: { isActive: true },
            OR: [{ typeId: null }, { type: { isActive: true } }],
            outletAssignments: { some: { businessId, outletId: context.outlet.id, isAvailable: true, showInPOS: true } } },
          include: { outletAssignments: { where: { businessId, outletId: context.outlet.id }, take: 1 } },
        });
        if (!menuItem || !menuItem.outletAssignments[0]) {
          throw new ConflictException(`Menu item ${entry.menuItemId} is no longer available. Refresh the menu.`);
        }
        priced.push({ menuItemId: menuItem.id, hsCodeSnapshot: this.normalizeHsCode(menuItem.hsCode),
          vat: this.buildMenuItemVatSnapshot(menuItem, new Date()),
          price: menuItem.outletAssignments[0].priceOverride, entry });
      }
      const previousItems = order.items.map(item => ({ id: item.id, menuItemId: item.menuItemId,
        quantity: item.quantity, unitPrice: item.unitPrice.toString() }));
      await tx.orderItem.deleteMany({ where: { businessId, orderId, status: OrderItemStatus.PENDING } });
      for (const item of priced) {
        const { entry, price } = item;
        await tx.orderItem.create({ data: {
          businessId, orderId, menuItemId: item.menuItemId, quantity: entry.quantity,
          unitPrice: price, totalPrice: new Prisma.Decimal(price).mul(entry.quantity),
          hsCodeSnapshot: item.hsCodeSnapshot,
          ...item.vat,
          preparationNote: entry.preparationNote || order.items.find(previous => previous.menuItemId === entry.menuItemId)?.preparationNote || null,
          status: OrderItemStatus.PENDING,
        } });
      }
      await tx.order.update({ where: { id: orderId }, data: {
        note: `Room ${context.unit.code}${dto.note?.trim() ? ' · ' + dto.note.trim() : ''}`.slice(0, 500),
      } });
      await tx.orderLifecycleLog.create({ data: { businessId, orderId,
        action: 'ROOM_FOOD_DRAFT_UPDATED', performedByUserId: actor.id,
        metadata: { source: 'ACCOMMODATION_POS', propertyId, unitId,
          reservationId: dto.expectedReservationId, outletId: context.outlet.id,
          previousItems, newItems: priced.map(item => ({ menuItemId: item.entry.menuItemId,
            quantity: item.entry.quantity, unitPrice: item.price.toString() })) },
      } });
      return { id: orderId, status: 'OPEN', updated: true };
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable, timeout: 20000 });
  }

  async cancelAccommodationRoomFoodDraft(
    businessId: string, actorInput: OrderFohActorInput, propertyId: string,
    unitId: string, orderId: string, dto: CancelAccommodationRoomFoodDraftDto,
  ) {
    const reason = String(dto.reason || '').trim();
    if (reason.length < 3) throw new BadRequestException('Cancellation reason must contain at least 3 characters');
    return this.prisma.$transaction(async tx => {
      const { context, actor, order } = await this.lockedAccommodationDraft(
        tx, businessId, actorInput, propertyId, unitId, orderId, dto, 'pos.item.cancel');
      await this.releaseInventoryReservations(tx, businessId, orderId);
      await this.customerLoyaltyService.cancelReservedRedemptionsForOrderInTransaction(
        tx, businessId, actor.id, orderId, 'Accommodation room-service draft cancelled before production.');
      await this.customerRewardsProgrammeService.cancelReservedEntitlementsForOrderInTransaction(
        tx, businessId, actor.id, orderId, 'Accommodation room-service draft cancelled before production.');
      await tx.order.update({ where: { id: orderId }, data: {
        status: OrderStatus.CANCELLED, isHeld: false, heldAt: null, heldByUserId: null, holdReason: null,
      } });
      await tx.orderLifecycleLog.create({ data: { businessId, orderId,
        action: 'ROOM_FOOD_DRAFT_CANCELLED', reason, performedByUserId: actor.id,
        metadata: { source: 'ACCOMMODATION_POS', propertyId, unitId,
          reservationId: dto.expectedReservationId, outletId: context.outlet.id,
          previousStatus: order.status, cancelledBeforeProduction: true },
      } });
      return { id: orderId, status: 'CANCELLED' };
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable, timeout: 20000 });
  }

  async dispatchAccommodationRoomFoodOrder(
    businessId: string, actorInput: OrderFohActorInput, propertyId: string, unitId: string, orderId: string,
  ) {
    const link = await this.prisma.accommodationRoomPosOrder.findFirst({
      where: { businessId, propertyId, unitId, orderId }, select: { id: true, outletId: true },
    });
    if (!link) throw new NotFoundException('Room food order not found');
    await this.staffPermissionService.require({ userId: actorInput.userId, role: actorInput.role, businessId },
      'pos.order.sendKotBot', businessId, link.outletId);
    const kot = await this.prisma.outletModuleSetting.findUnique({
      where: { outletId_moduleKey: { outletId: link.outletId, moduleKey: PlatformModuleKey.KOT_BOT } },
      select: { isEnabled: true },
    });
    const businessKot = await this.prisma.businessModuleSetting.findUnique({
      where: { businessId_moduleKey: { businessId, moduleKey: PlatformModuleKey.KOT_BOT } },
      select: { isEnabled: true },
    });
    if (!kot?.isEnabled || !businessKot?.isEnabled) throw new ForbiddenException('KOT/BOT entitlement required');
    return this.sendOrderToProduction(businessId, orderId, { outletId: link.outletId },
      { canUseNegativeStock: false, negativeStockRequested: false, actorUserId: actorInput.userId });
  }

async createOrder(
    businessId: string,
    actorInput: OrderFohActorInput,
    dto: CreateOrderDto,
  ) {
    if (Boolean(dto.reservationId) !== Boolean(dto.reservationVersion) ||
        ((dto.reservationId || dto.expectedSeatedReservationId) && !dto.tableId) ||
        (dto.reservationId && dto.expectedSeatedReservationId)) {
      throw new BadRequestException('Reservation confirmation requires a table, reservation ID and version.');
    }
    return this.prisma.$transaction(async (tx: Prisma.TransactionClient) => {
      type ReservationOrderContext = { id: string; customerName: string; customerPhone: string | null; guests: number; updatedAt: Date };
      let confirmedReservation: ReservationOrderContext | null = null;
      let continuedReservation: ReservationOrderContext | null = null;
      let reservationSeatedAt: Date | null = null;
      if (dto.tableId) {
        await this.acquireTableOperationalLocks(
          tx,
          businessId,
          [dto.tableId],
        );

        const table = await tx.restaurantTable.findFirst({
          where: {
            id: dto.tableId,
            businessId,
            outletId: dto.outletId,
            areaId: { not: null },
          },
        });
        if (!table) {
          throw new NotFoundException('Table not found');
        }
        const activeOperationalOrder = await tx.order.findFirst({
          where: {
            businessId,
            tableId: dto.tableId,
            businessDay: {
              status: BusinessDayStatus.OPEN,
              outletId: dto.outletId,
            },
            OR: [
              {
                status: {
                  in: [OrderStatus.SENT_TO_KITCHEN, OrderStatus.BILLED],
                },
              },
              {
                status: OrderStatus.SETTLED,
                productionTickets: {
                  some: {
                    status: {
                      in: [
                        ProductionTicketStatus.PENDING,
                        ProductionTicketStatus.PRINTED,
                        ProductionTicketStatus.IN_PROGRESS,
                      ],
                    },
                  },
                },
              },
            ],
            items: {
              some: {
                status: {
                  not: OrderItemStatus.CANCELLED,
                },
              },
            },
          },
          select: {
            id: true,
            orderNumber: true,
            status: true,
          },
        });
        if (activeOperationalOrder) {
          throw new BadRequestException(
            `Table is already occupied by active order #${activeOperationalOrder.orderNumber}`,
          );
        }
        const activeReservations = await tx.tableReservation.findMany({
          where: {
            businessId,
            tableId: dto.tableId,
            status: {
              in: ['RESERVED', 'SEATED'],
            },
          },
          select: {
            id: true,
            status: true,
            customerName: true,
            customerPhone: true,
            guests: true,
            updatedAt: true,
          },
          orderBy: { updatedAt: 'desc' },
        });
        const activeReservation = activeReservations[0];
        if (dto.reservationId) {
          if (activeReservations.length !== 1 || !activeReservation ||
              activeReservation.id !== dto.reservationId ||
              activeReservation.status !== 'RESERVED' ||
              activeReservation.updatedAt.getTime() !== new Date(dto.reservationVersion!).getTime()) {
            throw new ConflictException('Reservation changed or is no longer available. Refresh and confirm again.');
          }
          const uncleared = await tx.order.findFirst({
            where: { businessId, tableId: table.id, businessDay: { outletId: dto.outletId, status: BusinessDayStatus.OPEN },
              status: { in: [OrderStatus.SENT_TO_KITCHEN, OrderStatus.BILLED, OrderStatus.SETTLED] } },
            select: { id: true },
          });
          if (uncleared || String(table.status).toUpperCase() === 'OCCUPIED') {
            throw new ConflictException('Table is occupied or awaiting clearance. Refresh before seating guests.');
          }
          confirmedReservation = activeReservation;
        } else if (dto.expectedSeatedReservationId) {
          if (activeReservations.length !== 1 || !activeReservation || activeReservation.id !== dto.expectedSeatedReservationId || activeReservation.status !== 'SEATED') {
            throw new ConflictException('Seated reservation changed. Refresh and confirm again.');
          }
          const uncleared = await tx.order.findFirst({
            where: { businessId, tableId: table.id, businessDay: { outletId: dto.outletId, status: BusinessDayStatus.OPEN },
              status: { in: [OrderStatus.SENT_TO_KITCHEN, OrderStatus.BILLED, OrderStatus.SETTLED] } }, select: { id: true },
          });
          if (uncleared) throw new ConflictException('An active or settled order already exists. Reopen that order instead.');
          continuedReservation = activeReservation;
        } else if (activeReservations.length > 0) {
          throw new ConflictException('Confirm the current reserved or seated guests before starting an order.');
        }

        const rawTableStatus = String(table.status || '').trim().toUpperCase();

        if (
          rawTableStatus === 'OCCUPIED' &&
          activeReservation?.status !== 'SEATED'
        ) {
          await tx.restaurantTable.update({
            where: { id: table.id },
            data: {
              status: 'Free',
            },
          });
        }
      }
      const dayContext = await this.resolveOperationalBusinessDay(
        tx,
        businessId,
        dto.outletId,
        { allowStale: true },
      );

      const actor = await this.resolveFohActor(tx, businessId, actorInput);
      const outletId = dayContext.outlet.id;
      let coverCount: number | null = null;
      let assignedAttendant: FohAttendantCandidate | null = null;

      if (dto.tableId) {
        await this.staffPermissionService.require(
          {
            userId: actor.id,
            role: actor.role,
            businessId,
          },
          "pos.tableService.view",
          businessId,
          outletId,
        );

        if (confirmedReservation) {
          await this.staffPermissionService.require(
            { userId: actor.id, role: actor.role, businessId },
            'pos.reservation.create', businessId, outletId,
          );
        }
        coverCount = this.normalizeCoverCount(confirmedReservation?.guests ?? continuedReservation?.guests ?? dto.coverCount, 1);

        const requestedAttendantUserId =
          this.cleanOptionalText(dto.assignedAttendantUserId, 120) || actor.id;

        if (requestedAttendantUserId !== actor.id) {
          await this.staffPermissionService.require(
            {
              userId: actor.id,
              role: actor.role,
              businessId,
            },
            "pos.order.assignAttendant",
            businessId,
            outletId,
          );
        }

        assignedAttendant = await this.resolveEligibleFohAttendant(
          tx,
          businessId,
          outletId,
          requestedAttendantUserId,
        );
      } else if (this.cleanOptionalText(dto.assignedAttendantUserId, 120)) {
        throw new BadRequestException({
          code: "ORDER_ATTENDANT_DINE_IN_ONLY",
          message: "Assigned attendant is only available for dine-in table orders.",
        });
      }

      let fulfillmentType: TakeawayFulfillmentType | null = null;
      let orderChannel: TakeawayOrderChannel | null = null;
      let requestedFulfillmentAt: Date | null = null;
      let fulfillmentNote: string | null = null;
      let deliveryAddress: string | null = null;
      let deliveryArea: string | null = null;
      let takeawayAdvanceDraftAmount: Prisma.Decimal | null = null;
      const reservationOrderContext = confirmedReservation ?? continuedReservation;
      const cleanCustomerName = this.cleanOptionalText(reservationOrderContext ? reservationOrderContext.customerName : dto.customerName, 160);
      const cleanCustomerPhone = this.cleanOptionalText(reservationOrderContext ? reservationOrderContext.customerPhone : dto.customerPhone, 30);

      if (!dto.tableId) {
        await this.staffPermissionService.require(
          {
            userId: actor.id,
            role: actor.role,
            businessId,
          },
          'pos.takeaway.view',
          businessId,
          outletId,
        );
        fulfillmentType = this.normalizeTakeawayFulfillmentType(
          dto.fulfillmentType,
        );
        orderChannel = this.normalizeTakeawayOrderChannel(dto.orderChannel);
        requestedFulfillmentAt = this.normalizeTakeawayRequestedAt(
          dto.requestedFulfillmentAt,
        );
        fulfillmentNote = this.cleanOptionalText(dto.fulfillmentNote, 500);
        deliveryAddress = this.cleanOptionalText(dto.deliveryAddress, 350);
        deliveryArea = this.cleanOptionalText(dto.deliveryArea, 120);
        takeawayAdvanceDraftAmount =
          dto.takeawayAdvanceDraftAmount !== undefined
            ? new Prisma.Decimal(Math.max(Number(dto.takeawayAdvanceDraftAmount) || 0, 0)).toDecimalPlaces(2)
            : null;
        this.assertTakeawayDetails({
          fulfillmentType,
          orderChannel,
          customerPhone: cleanCustomerPhone,
          deliveryAddress,
        });
      } else if (
        dto.fulfillmentType ||
        dto.orderChannel ||
        dto.requestedFulfillmentAt ||
        dto.fulfillmentNote ||
        dto.deliveryAddress ||
        dto.deliveryArea ||
        dto.takeawayAdvanceDraftAmount !== undefined
      ) {
        throw new BadRequestException({
          code: 'TAKEAWAY_DETAILS_DINE_IN_INVALID',
          message: 'Pickup and Delivery details are only available for Take-away orders.',
        });
      }

      // DRAFT_RESTORE_IDEMPOTENCY_1I_R2
      if (dto.tableId) {
        const existingDrafts = await tx.order.findMany({
          where: {
            businessId,
            tableId: dto.tableId,
            businessDayId: dayContext.businessDay.id,
            status: OrderStatus.OPEN,
          },
          orderBy: [
            {
              updatedAt: 'desc',
            },
            {
              createdAt: 'desc',
            },
          ],
          take: 30,
          include: {
        table: true,
        createdByUser: {
          select: { id: true, name: true, email: true },
        },
        assignedAttendantUser: {
          select: { id: true, name: true, email: true },
        },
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
        const existingDraft =
          existingDrafts.find((order) => {
            const pendingItems =
              order.items?.filter((item) => String(item.status || '').toUpperCase() === 'PENDING') || [];
            return pendingItems.length > 0;
          }) ||
          existingDrafts.find((order) => (order.items?.length || 0) > 0) ||
          existingDrafts[0];
        if (existingDraft) {
          if (confirmedReservation) {
            throw new ConflictException('A saved order entry already exists for this table. Resolve the saved draft before seating this reservation.');
          }
          if (continuedReservation) {
            const linked = await tx.orderLifecycleLog.findFirst({
              where: { businessId, orderId: existingDraft.id, action: { in: ['RESERVATION_SEATED_WITH_ORDER', 'RESERVATION_ORDER_CONTINUED'] } },
              select: { metadata: true },
            });
            const metadata = linked?.metadata;
            if (!metadata || typeof metadata !== 'object' || Array.isArray(metadata) || metadata.reservationId !== continuedReservation.id) {
              throw new ConflictException('A different saved order exists. Refresh and resolve the draft before continuing seating.');
            }
          }
          return existingDraft;
        }
      }
      this.assertBusinessDayAcceptsNewOrders(
        dayContext.outlet,
        dayContext.businessDay,
      );
      await this.acquireTransactionLock(
        tx,
        `orders:sequence:${businessId}`,
      );

      const lastOrder = await tx.order.findFirst({
        where: { businessId },
        orderBy: { orderNumber: 'desc' },
      });
      const nextOrderNumber = (lastOrder?.orderNumber ?? 0) + 1;
      if (confirmedReservation && dto.tableId) {
        reservationSeatedAt = new Date();
        const changed = await tx.tableReservation.updateMany({
          where: { id: confirmedReservation.id, businessId, tableId: dto.tableId,
            status: 'RESERVED', updatedAt: confirmedReservation.updatedAt },
          data: { status: 'SEATED', seatedAt: reservationSeatedAt },
        });
        if (changed.count !== 1) throw new ConflictException('Reservation changed. Refresh and confirm again.');
        await tx.restaurantTable.update({ where: { id: dto.tableId }, data: { status: 'Occupied' } });
      }
      const createdOrder = await tx.order.create({
        data: {
          businessId,
          businessDayId: dayContext.businessDay.id,
          tableId: dto.tableId,
          orderNumber: nextOrderNumber,
          customerContextKind:
            (reservationOrderContext || !dto.tableId) && (cleanCustomerName || cleanCustomerPhone)
              ? OrderCustomerContextKind.MANUAL_GUEST
              : OrderCustomerContextKind.WALK_IN,
          customerName: cleanCustomerName,
          customerPhone: cleanCustomerPhone,
          fulfillmentType,
          orderChannel,
          requestedFulfillmentAt,
          fulfillmentNote,
          deliveryAddress,
          deliveryArea,
          takeawayAdvanceDraftAmount,
          takeawayIntakeStartedAt: dto.tableId ? null : new Date(),
          note: this.cleanOptionalText(dto.note, 500) || fulfillmentNote,
          coverCount,
          createdByUserId: actor.id,
          assignedAttendantUserId: assignedAttendant?.userId || null,
          status: OrderStatus.OPEN,
        },
        include: {
          table: true,
          createdByUser: {
            select: { id: true, name: true, email: true },
          },
          assignedAttendantUser: {
            select: { id: true, name: true, email: true },
          },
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

      await tx.orderLifecycleLog.create({
        data: {
          businessId,
          orderId: createdOrder.id,
          action: "ORDER_CREATED",
          performedByUserId: actor.id,
          metadata: {
            source: "POS",
            actorName: actor.name,
            actorEmail: actor.email,
            orderType: dto.tableId ? "DINE_IN" : "TAKE_AWAY",
            outletId,
            tableId: dto.tableId || null,
            coverCount,
            assignedAttendantUserId: assignedAttendant?.userId || null,
            assignedAttendantName: assignedAttendant?.name || null,
            assignedAttendantEmail: assignedAttendant?.email || null,
            fulfillmentType,
            orderChannel,
            requestedFulfillmentAt: requestedFulfillmentAt?.toISOString() || null,
            fulfillmentNote,
            deliveryArea,
            takeawayAdvanceDraftAmount: takeawayAdvanceDraftAmount?.toFixed(2) ?? null,
            hasDeliveryAddress: Boolean(deliveryAddress),
          },
        },
      });

      if (confirmedReservation && reservationSeatedAt) {
        await tx.orderLifecycleLog.create({ data: {
          businessId, orderId: createdOrder.id, action: 'RESERVATION_SEATED_WITH_ORDER',
          fromTableId: dto.tableId, performedByUserId: actor.id,
          reason: 'Reserved guests seated through confirmed POS order creation.',
          metadata: { reservationId: confirmedReservation.id, tableId: dto.tableId || null,
            outletId, seatedAt: reservationSeatedAt.toISOString(), previousStatus: 'RESERVED' },
        } });
      }
      if (continuedReservation) {
        await tx.orderLifecycleLog.create({ data: {
          businessId, orderId: createdOrder.id, action: 'RESERVATION_ORDER_CONTINUED',
          fromTableId: dto.tableId, performedByUserId: actor.id,
          reason: 'New order explicitly started for already seated guests.',
          metadata: { reservationId: continuedReservation.id, tableId: dto.tableId || null, outletId },
        } });
      }
      return createdOrder;
    });
  }

  
  async getOrderHistory(
    businessId: string,
    _userRole: string,
    effectivePermissions: string[],
    selectedOutletId: string,
    query: OrderHistoryQueryDto = {},
  ) {
    const requestedPagination = parsePagination(query, {
      defaultPageSize: 25,
      maxPageSize: 250,
      allowLegacyLimit: true,
      allowLegacyTake: true,
    });
    const andConditions: Prisma.OrderWhereInput[] = [
      { businessDay: { outletId: selectedOutletId } },
    ];

    const datePreset = String(query.datePreset || "")
      .trim()
      .toUpperCase();
    const explicitFrom = query.dateFrom ? new Date(query.dateFrom) : null;
    const explicitTo = query.dateTo ? new Date(query.dateTo) : null;
    const validExplicitFrom =
      explicitFrom && !Number.isNaN(explicitFrom.getTime())
        ? explicitFrom
        : null;
    const validExplicitTo =
      explicitTo && !Number.isNaN(explicitTo.getTime()) ? explicitTo : null;
    let dateFrom = validExplicitFrom;
    let dateTo = validExplicitTo;

    if (!dateFrom && !dateTo && datePreset && datePreset !== "CUSTOM") {
      const now = new Date();
      const startToday = new Date(now);
      startToday.setHours(0, 0, 0, 0);
      const startTomorrow = new Date(startToday);
      startTomorrow.setDate(startTomorrow.getDate() + 1);
      if (datePreset === "TODAY") {
        dateFrom = startToday;
        dateTo = startTomorrow;
      } else if (datePreset === "YESTERDAY") {
        const startYesterday = new Date(startToday);
        startYesterday.setDate(startYesterday.getDate() - 1);
        dateFrom = startYesterday;
        dateTo = startToday;
      } else if (datePreset === "LAST_7" || datePreset === "LAST_30") {
        const days = datePreset === "LAST_7" ? 7 : 30;
        const start = new Date(startToday);
        start.setDate(start.getDate() - (days - 1));
        dateFrom = start;
        dateTo = startTomorrow;
      }
    }

    if (datePreset === "BUSINESS_DAY") {
      const scope = await this.resolveOrdersWorkspaceDateScope(
        businessId, selectedOutletId, query,
      );
      andConditions.push({ businessDayId: { in: scope.businessDayIds ?? [] } });
    } else if (dateFrom || dateTo) {
      andConditions.push({
        createdAt: {
          ...(dateFrom ? { gte: dateFrom } : {}),
          ...(dateTo ? { lt: dateTo } : {}),
        },
      });
    }

    const status = String(query.status || "ALL")
      .trim()
      .toUpperCase();
    const activeOrderStatuses: OrderStatus[] = [
      OrderStatus.OPEN,
      OrderStatus.SENT_TO_KITCHEN,
    ];
    const resumableDraftWhere: Prisma.OrderWhereInput = {
      status: OrderStatus.OPEN,
      isHeld: false,
      items: {
        some: {
          status: OrderItemStatus.PENDING,
          quantity: { gt: 0 },
        },
      },
      productionTickets: { none: {} },
    };
    const abandonedEmptyDraftWhere: Prisma.OrderWhereInput = {
      status: OrderStatus.CANCELLED,
      items: { none: {} },
      productionTickets: { none: {} },
      taxInvoice: { is: null },
    };
    const nonDraftOperationalHistoryWhere: Prisma.OrderWhereInput = {
      AND: [
        {
          OR: [
            { status: { not: OrderStatus.OPEN } },
            {
              status: OrderStatus.OPEN,
              OR: [
                { isHeld: true },
                {
                  items: {
                    some: {
                      status: OrderItemStatus.SENT,
                      quantity: { gt: 0 },
                    },
                  },
                },
                { productionTickets: { some: {} } },
              ],
            },
          ],
        },
        { NOT: abandonedEmptyDraftWhere },
      ],
    };
    const activeTicketStatuses: ProductionTicketStatus[] = [
      ProductionTicketStatus.PENDING,
      ProductionTicketStatus.PRINTED,
      ProductionTicketStatus.IN_PROGRESS,
    ];
    const resolvedItemCondition: Prisma.ProductionTicketItemWhereInput = {
      OR: [
        { frontDeskResolvedAt: { not: null } },
        { frontDeskResolution: { not: null } },
        {
          status: {
            in: [
              ProductionTicketItemStatus.CANCEL_CONFIRMED,
              ProductionTicketItemStatus.CANCEL_REJECTED,
            ],
          },
        },
      ],
    };
    const needsFrontDeskCondition: Prisma.ProductionTicketItemWhereInput = {
      status: ProductionTicketItemStatus.CANCEL_REQUESTED,
    };
    const roleTicketCondition =
      this.getProductionTicketPermissionCondition(effectivePermissions);
    const scopeTicketWhere = (
      condition: Prisma.ProductionTicketWhereInput,
    ): Prisma.ProductionTicketWhereInput =>
      roleTicketCondition
        ? { AND: [roleTicketCondition, condition] }
        : condition;

    const canViewAnyProductionTickets =
      hasPermission(effectivePermissions, "orders.ticket.viewAll") ||
      hasPermission(effectivePermissions, "orders.ticket.viewKitchen") ||
      hasPermission(effectivePermissions, "orders.ticket.viewBar");

    // Generic order history is governed by orders.view. Production details are
    // filtered independently; do not hide the entire order from users who can
    // view orders but have no KOT/BOT visibility.
    if (roleTicketCondition && canViewAnyProductionTickets) {
      andConditions.push({
        productionTickets: { some: roleTicketCondition },
      });
    }

    if (status === "DRAFT") {
      andConditions.push(resumableDraftWhere);
    } else {
      andConditions.push(nonDraftOperationalHistoryWhere);
    }

    if (status === "ACTIVE") {
      andConditions.push({
        OR: [
          { status: { in: activeOrderStatuses } },
          {
            productionTickets: {
              some: scopeTicketWhere({
                status: { in: activeTicketStatuses },
              }),
            },
          },
        ],
      });
    } else if (status === "PREPARING") {
      andConditions.push({
        productionTickets: {
          some: scopeTicketWhere({
            status: ProductionTicketStatus.IN_PROGRESS,
          }),
        },
      });
    } else if (status === "COMPLETED") {
      andConditions.push({ status: OrderStatus.COMPLETED });
    } else if (status === "BILLED") {
      andConditions.push({
        status: { in: [OrderStatus.BILLED, OrderStatus.SETTLED] },
      });
    } else if (status === "CANCELLED") {
      andConditions.push({ status: OrderStatus.CANCELLED });
    } else if (status === "VOIDED") {
      andConditions.push({
        OR: [
          {
            taxInvoice: {
              is: { status: TaxInvoiceStatus.VOIDED },
            },
          },
          {
            productionTickets: {
              some: scopeTicketWhere({
                OR: [
                  { cancelReason: { contains: "void", mode: "insensitive" } },
                  {
                    items: {
                      some: {
                        OR: [
                          { note: { contains: "void", mode: "insensitive" } },
                          {
                            cancelReason: {
                              contains: "void",
                              mode: "insensitive",
                            },
                          },
                          {
                            cancelNote: {
                              contains: "void",
                              mode: "insensitive",
                            },
                          },
                          {
                            frontDeskResolution:
                              ProductionExceptionResolution.VOIDED,
                          },
                        ],
                      },
                    },
                  },
                ],
              }),
            },
          },
        ],
      });
    } else if (status === "RESOLVED_ISSUE") {
      andConditions.push({
        productionTickets: {
          some: scopeTicketWhere({
            items: { some: resolvedItemCondition },
          }),
        },
      });
    }

    const source = String(query.source || "ALL")
      .trim()
      .toUpperCase();
    if (source === "TABLE") {
      andConditions.push({ tableId: { not: null } });
    } else if (source === "TAKEAWAY") {
      andConditions.push({ tableId: null, orderOrigin: 'POS' });
    } else if (source === 'ROOM_SERVICE') {
      andConditions.push({ orderOrigin: 'ROOM_SERVICE' });
    }

    const ticketType = String(query.ticketType || "ALL")
      .trim()
      .toUpperCase();
    if (ticketType === "KOT" || ticketType === "BOT") {
      andConditions.push({
        productionTickets: {
          some: scopeTicketWhere({
            ticketType: ticketType as ProductionTicketType,
          }),
        },
      });
    }

    const issueState = String(query.issueState || "ALL")
      .trim()
      .toUpperCase();
    if (issueState === "NEEDS_FRONT_DESK") {
      andConditions.push({
        productionTickets: {
          some: scopeTicketWhere({
            items: { some: needsFrontDeskCondition },
          }),
        },
      });
    } else if (issueState === "RESOLVED") {
      andConditions.push({
        productionTickets: {
          some: scopeTicketWhere({
            items: { some: resolvedItemCondition },
          }),
        },
      });
    } else if (issueState === "NORMAL") {
      andConditions.push({
        NOT: [
          {
            productionTickets: {
              some: scopeTicketWhere({
                items: { some: needsFrontDeskCondition },
              }),
            },
          },
          {
            productionTickets: {
              some: scopeTicketWhere({
                items: { some: resolvedItemCondition },
              }),
            },
          },
        ],
      });
    }


    const search = this.cleanOptionalText(query.search, 160);
    if (search) {
      const numericSearch = Number(search.replace(/\D/g, ""));
      const hasNumericSearch =
        Number.isFinite(numericSearch) && numericSearch > 0;
      const searchConditions: Prisma.OrderWhereInput[] = [
        { customerName: { contains: search, mode: "insensitive" } },
        { customerPhone: { contains: search, mode: "insensitive" } },
        { note: { contains: search, mode: "insensitive" } },
        { table: { name: { contains: search, mode: "insensitive" } } },
        {
          taxInvoice: {
            is: {
              OR: [
                { invoiceCode: { contains: search, mode: "insensitive" } },
                { customerName: { contains: search, mode: "insensitive" } },
                { customerPhone: { contains: search, mode: "insensitive" } },
              ],
            },
          },
        },
        {
          items: {
            some: {
              OR: [
                { customName: { contains: search, mode: "insensitive" } },
                { note: { contains: search, mode: "insensitive" } },
                {
                  menuItem: { name: { contains: search, mode: "insensitive" } },
                },
              ],
            },
          },
        },
        {
          productionTickets: {
            some: scopeTicketWhere({
              OR: [
                { cancelReason: { contains: search, mode: "insensitive" } },
                {
                  department: {
                    name: { contains: search, mode: "insensitive" },
                  },
                },
                {
                  items: {
                    some: {
                      OR: [
                        { note: { contains: search, mode: "insensitive" } },
                        {
                          cancelReason: {
                            contains: search,
                            mode: "insensitive",
                          },
                        },
                        {
                          cancelNote: { contains: search, mode: "insensitive" },
                        },
                        {
                          orderItem: {
                            customName: {
                              contains: search,
                              mode: "insensitive",
                            },
                          },
                        },
                        {
                          orderItem: {
                            note: { contains: search, mode: "insensitive" },
                          },
                        },
                        {
                          orderItem: {
                            menuItem: {
                              name: { contains: search, mode: "insensitive" },
                            },
                          },
                        },
                      ],
                    },
                  },
                },
              ],
            }),
          },
        },
      ];
      if (hasNumericSearch) {
        searchConditions.push(
          { orderNumber: numericSearch },
          { taxInvoice: { is: { invoiceNumber: numericSearch } } },
          {
            productionTickets: {
              some: scopeTicketWhere({ ticketNumber: numericSearch }),
            },
          },
        );
      }
      andConditions.push({ OR: searchConditions });
    }

    const where: Prisma.OrderWhereInput = {
      businessId,
      ...(andConditions.length > 0 ? { AND: andConditions } : {}),
    };
    const total = await this.prisma.order.count({ where });
    const { page, pageSize, skip } = resolvePaginationForTotal(
      requestedPagination,
      total,
      { emptyTotalPages: 1 },
    );
    const orders = await this.prisma.order.findMany({
      where,
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      skip,
      take: pageSize,
      include: {
        table: true,
        taxInvoice: true,
        items: {
          orderBy: { createdAt: "asc" },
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
          ...(roleTicketCondition ? { where: roleTicketCondition } : {}),
          orderBy: { createdAt: "asc" },
          include: {
            department: true,
            items: {
              orderBy: { createdAt: "asc" },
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
        },
      },
    });
    // Read only existing cancellation events for orders already scoped by business/outlet.
    // Do not expose order-wide ticket metadata to kitchen/bar-only roles.
    const cancellationEventsVisible = hasPermission(effectivePermissions, "orders.ticket.viewAll");
    const cancellationEvents = cancellationEventsVisible && orders.length
      ? await this.prisma.orderLifecycleLog.findMany({
          where: {
            businessId,
            orderId: { in: orders.map((order) => order.id) },
            action: { in: ['ORDER_ITEMS_VOIDED', 'ORDER_CANCELLED', 'PRODUCTION_TICKET_CANCELLED'] },
          },
          select: { id: true, orderId: true, action: true, reason: true, performedByUserId: true, createdAt: true, metadata: true },
          orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        })
      : [];
    const actorIds = [...new Set(cancellationEvents.map((event) => event.performedByUserId).filter((id): id is string => Boolean(id)))];
    const actors = actorIds.length
      ? await this.prisma.user.findMany({ where: { businessId, id: { in: actorIds } }, select: { id: true, name: true } })
      : [];
    const actorNames = new Map(actors.map((actor) => [actor.id, actor.name]));
    const eventsByOrder = new Map<string, Array<{ id: string; action: string; reason: string | null; actorId: string | null; actorName: string | null; createdAt: Date; cancelledQuantity: number | null }>>();
    for (const event of cancellationEvents) {
      const metadata = event.metadata && typeof event.metadata === 'object' && !Array.isArray(event.metadata) ? event.metadata : null;
      const lines = metadata && Array.isArray(metadata.items) ? metadata.items : [];
      const quantities = lines.map((line) => line && typeof line === 'object' && !Array.isArray(line) ? line.quantity : null);
      const cancelledQuantity = event.action === 'ORDER_ITEMS_VOIDED' && quantities.length > 0 && quantities.every((quantity) => typeof quantity === 'number' && Number.isSafeInteger(quantity) && quantity > 0)
        ? quantities.reduce<number>((sum, quantity) => sum + Number(quantity), 0)
        : null;
      const records = eventsByOrder.get(event.orderId) ?? [];
      records.push({ id: event.id, action: event.action, reason: event.reason, actorId: event.performedByUserId, actorName: event.performedByUserId ? actorNames.get(event.performedByUserId) ?? null : null, createdAt: event.createdAt, cancelledQuantity });
      eventsByOrder.set(event.orderId, records);
    }
    const items = orders.map((order) => {
      const record = order as any;
      const invoice = record.taxInvoice || null;
      const itemTotal = Array.isArray(record.items)
        ? record.items.reduce((sum: number, item: any) => {
            return sum + Number(item.totalPrice ?? item.total ?? 0);
          }, 0)
        : 0;
      const fiscalTotal = Number(
        invoice?.grandTotal ??
          invoice?.totalAmount ??
          invoice?.netTotal ??
          record.totalAmount ??
          itemTotal ??
          0,
      );
      const customerPayable = Number(
        invoice?.customerPayableAmount ?? fiscalTotal,
      );
      const customerRelief = Number(
        invoice?.customerReliefAmount ?? 0,
      );

      return {
        ...record,
        // A mutable updatedAt is not proof of fiscal finalization.
        finalizedAt: invoice?.finalizedAt ?? null,
        hasFinalInvoice: Boolean(invoice),
        invoiceStatus: invoice?.status ?? null,
        cancellationEventsVisible,
        cancellationEvents: eventsByOrder.get(order.id) ?? [],
        totalAmount: customerPayable,
        fiscalTotal,
        customerPayable,
        customerRelief,
      };
    });
    const pagination = buildPaginationMeta(
      { page, pageSize, total, itemCount: items.length },
      { emptyTotalPages: 1 },
    );
    return {
      orders: items,
      items,
      pagination,
      filters: {
        datePreset: query.datePreset ?? null,
        dateFrom: dateFrom?.toISOString() ?? null,
        dateTo: dateTo?.toISOString() ?? null,
        businessDayId: query.businessDayId ?? null,
        status: status === "ALL" ? null : status,
        source: source === "ALL" ? null : source,
        ticketType: ticketType === "ALL" ? null : ticketType,
        issueState: issueState === "ALL" ? null : issueState,
        search: search || null,
      },
    };
  }

  async getProductionTicketRecords(
    businessId: string,
    _userRole: string,
    effectivePermissions: string[],
    selectedOutletId: string,
    query: ProductionTicketRecordsQueryDto = {},
  ) {
    const requestedPagination = parsePagination(query, {
      defaultPageSize: 25,
      maxPageSize: 100,
      allowLegacyLimit: false,
      allowLegacyTake: false,
    });
    const dateScope = await this.resolveOrdersWorkspaceDateScope(
      businessId,
      selectedOutletId,
      query,
    );
    const roleCondition = this.getProductionTicketPermissionCondition(
      effectivePermissions,
    );
    const andConditions: Prisma.ProductionTicketWhereInput[] = [];

    if (roleCondition) {
      andConditions.push(roleCondition);
    }

    const status = String(query.status || 'ALL')
      .trim()
      .toUpperCase();
    const statuses: ProductionTicketStatus[] =
      status === 'PENDING'
        ? [
            ProductionTicketStatus.PENDING,
            ProductionTicketStatus.PRINTED,
          ]
        : status === 'IN_PROGRESS'
          ? [ProductionTicketStatus.IN_PROGRESS]
          : status === 'COMPLETED'
            ? [ProductionTicketStatus.COMPLETED]
            : status === 'CANCELLED'
              ? [ProductionTicketStatus.CANCELLED]
              : status === 'CLOSED'
                ? [
                    ProductionTicketStatus.COMPLETED,
                    ProductionTicketStatus.CANCELLED,
                  ]
                : [
                    ProductionTicketStatus.PENDING,
                    ProductionTicketStatus.PRINTED,
                    ProductionTicketStatus.IN_PROGRESS,
                    ProductionTicketStatus.COMPLETED,
                    ProductionTicketStatus.CANCELLED,
                  ];

    const source = String(query.source || 'ALL')
      .trim()
      .toUpperCase();
    if (source === 'TABLE') {
      andConditions.push({ order: { tableId: { not: null }, orderOrigin: 'POS' } });
    } else if (source === 'TAKEAWAY') {
      // Room-service orders also have no table; do not classify them as Take-Away.
      andConditions.push({ order: { tableId: null, orderOrigin: 'POS' } });
    } else if (source === 'ROOM_SERVICE') {
      andConditions.push({ order: { orderOrigin: 'ROOM_SERVICE' } });
    }

    const ticketType = String(query.ticketType || 'ALL')
      .trim()
      .toUpperCase();
    if (ticketType === 'KOT' || ticketType === 'BOT') {
      andConditions.push({
        ticketType: ticketType as ProductionTicketType,
      });
    }

    const search = this.cleanOptionalText(query.search, 160);
    if (search) {
      const numericSearch = Number(search.replace(/\D/g, ''));
      const hasNumericSearch =
        Number.isFinite(numericSearch) && numericSearch > 0;
      const searchConditions: Prisma.ProductionTicketWhereInput[] = [
        { cancelReason: { contains: search, mode: 'insensitive' } },
        { items: { some: { OR: [{ cancelReason: { contains: search, mode: 'insensitive' } }, { cancelNote: { contains: search, mode: 'insensitive' } }] } } },
        {
          department: {
            name: { contains: search, mode: 'insensitive' },
          },
        },
        {
          order: {
            customerName: { contains: search, mode: 'insensitive' },
          },
        },
        {
          order: {
            customerPhone: { contains: search, mode: 'insensitive' },
          },
        },
        {
          order: {
            table: {
              name: { contains: search, mode: 'insensitive' },
            },
          },
        },
        {
          items: {
            some: {
              orderItem: {
                OR: [
                  {
                    customName: {
                      contains: search,
                      mode: 'insensitive',
                    },
                  },
                  {
                    note: {
                      contains: search,
                      mode: 'insensitive',
                    },
                  },
                  {
                    menuItem: {
                      name: {
                        contains: search,
                        mode: 'insensitive',
                      },
                    },
                  },
                ],
              },
            },
          },
        },
      ];
      if (hasNumericSearch) {
        searchConditions.push(
          { ticketNumber: numericSearch },
          { order: { orderNumber: numericSearch } },
        );
      }
      andConditions.push({ OR: searchConditions });
    }

    const where: Prisma.ProductionTicketWhereInput = {
      businessId,
      businessDay: { outletId: selectedOutletId },
      ...(status === 'CANCELLED'
        ? { OR: [{ status: ProductionTicketStatus.CANCELLED }, { cancelReason: { startsWith: 'PARTIAL_ITEM_VOIDED' } }] }
        : status === 'COMPLETED'
          ? { status: ProductionTicketStatus.COMPLETED, items: { some: { orderItem: { status: { not: OrderItemStatus.CANCELLED }, quantity: { gt: 0 } } } } }
          : { status: { in: statuses } }),
      ...(dateScope.businessDayIds !== null
        ? {
            businessDayId: {
              in: dateScope.businessDayIds,
            },
          }
        : {}),
      ...(dateScope.createdAt
        ? status === 'CANCELLED'
          ? { cancelledAt: dateScope.createdAt }
          : { createdAt: dateScope.createdAt }
        : {}),
      ...(andConditions.length > 0 ? { AND: andConditions } : {}),
    };

    const total = await this.prisma.productionTicket.count({ where });
    const { page, pageSize, skip } = resolvePaginationForTotal(
      requestedPagination,
      total,
      { emptyTotalPages: 1 },
    );
    const tickets = await this.prisma.productionTicket.findMany({
      where,
      orderBy: status === 'CANCELLED'
        ? [{ cancelledAt: { sort: 'desc', nulls: 'last' } }, { id: 'desc' }]
        : [{ createdAt: 'desc' }, { id: 'desc' }],
      skip,
      take: pageSize,
      include: {
        department: true,
        order: {
          include: {
            table: true,
          },
        },
        items: {
          ...(status === 'COMPLETED' ? { where: { orderItem: { status: { not: OrderItemStatus.CANCELLED }, quantity: { gt: 0 } } } } : {}),
          orderBy: { createdAt: 'asc' },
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
    const actorIds = [...new Set(tickets.map((ticket) => ticket.cancelledByUserId).filter((id): id is string => Boolean(id)))];
    const actors = actorIds.length
      ? await this.prisma.user.findMany({ where: { businessId, id: { in: actorIds } }, select: { id: true, name: true } })
      : [];
    const actorNames = new Map(actors.map((actor) => [actor.id, actor.name]));
    const records = tickets.map((ticket) => ({
      ...ticket,
      cancelledByName: ticket.cancelledByUserId ? actorNames.get(ticket.cancelledByUserId) ?? null : null,
    }));
    const pagination = buildPaginationMeta(
      {
        page,
        pageSize,
        total,
        itemCount: tickets.length,
      },
      { emptyTotalPages: 1 },
    );

    return {
      tickets: records,
      items: records,
      pagination,
      filters: {
        datePreset: query.datePreset ?? null,
        dateFrom: query.dateFrom ?? null,
        dateTo: query.dateTo ?? null,
        businessDayId: query.businessDayId ?? null,
        status: status === 'ALL' ? null : status,
        source: source === 'ALL' ? null : source,
        ticketType: ticketType === 'ALL' ? null : ticketType,
        search: search || null,
      },
    };
  }

  async getOrdersWorkspaceSummary(
    businessId: string,
    _userRole: string,
    effectivePermissions: string[],
    selectedOutletId: string,
    query: ProductionTicketRecordsQueryDto = {},
  ) {
    const dateScope = await this.resolveOrdersWorkspaceDateScope(
      businessId,
      selectedOutletId,
      query,
    );
    const roleCondition = this.getProductionTicketPermissionCondition(
      effectivePermissions,
    );
    const dateWhere =
      dateScope.businessDayIds !== null
        ? {
            businessDayId: {
              in: dateScope.businessDayIds,
            },
          }
        : dateScope.createdAt
          ? { createdAt: dateScope.createdAt }
          : {};
    const baseTicketWhere: Prisma.ProductionTicketWhereInput = {
      businessId,
      businessDay: { outletId: selectedOutletId },
      ...dateWhere,
      ...(roleCondition ? { AND: [roleCondition] } : {}),
    };
    const liveStatuses: ProductionTicketStatus[] = [
      ProductionTicketStatus.PENDING,
      ProductionTicketStatus.PRINTED,
      ProductionTicketStatus.IN_PROGRESS,
    ];
    const closedOperationalOrderStatuses: OrderStatus[] = [
      OrderStatus.CANCELLED,
      OrderStatus.COMPLETED,
    ];
    const liveOperationalConditions: Prisma.ProductionTicketWhereInput[] = [
      ...(roleCondition ? [roleCondition] : []),
      {
        order: {
          status: {
            notIn: closedOperationalOrderStatuses,
          },
        },
      },
      {
        OR: [
          { cancelReason: null },
          {
            cancelReason: {
              not: {
                startsWith: 'CANCEL_NOTICE',
              },
            },
          },
        ],
      },
    ];
    const liveOperationalTicketWhere: Prisma.ProductionTicketWhereInput = {
      ...baseTicketWhere,
      status: { in: liveStatuses },
      AND: liveOperationalConditions,
    };
    const now = Date.now();
    const delayedBefore = new Date(now - 20 * 60 * 1000);
    const staleBefore = new Date(now - 24 * 60 * 60 * 1000);

    const [
      statusGroups,
      liveStatusGroups,
      typeGroups,
      runningOrders,
      tableTickets,
      takeawayTickets,
      roomServiceTickets,
      delayedTickets,
      staleTickets,
      cancelledTickets,
      readyTickets,
    ] = await Promise.all([
      this.prisma.productionTicket.groupBy({
        by: ['status'],
        where: baseTicketWhere,
        _count: { _all: true },
      }),
      this.prisma.productionTicket.groupBy({
        by: ['status'],
        where: liveOperationalTicketWhere,
        _count: { _all: true },
      }),
      this.prisma.productionTicket.groupBy({
        by: ['ticketType'],
        where: liveOperationalTicketWhere,
        _count: { _all: true },
      }),
      this.prisma.order.count({
        where: {
          businessId,
          businessDay: { outletId: selectedOutletId },
          OR: [
            {
              status: OrderStatus.BILLED,
            },
            {
              status: OrderStatus.SENT_TO_KITCHEN,
              items: {
                some: {
                  status: { not: OrderItemStatus.CANCELLED },
                  quantity: { gt: 0 },
                },
              },
            },
            {
              status: OrderStatus.SETTLED,
              OR: [
                {
                  tableId: { not: null },
                  productionTickets: {
                    some: {
                      status: {
                        in: [
                          ProductionTicketStatus.PENDING,
                          ProductionTicketStatus.PRINTED,
                          ProductionTicketStatus.IN_PROGRESS,
                        ],
                      },
                    },
                  },
                },
                {
                  tableId: null,
                  takeawayCompletedAt: null,
                },
              ],
            },
            {
              status: OrderStatus.OPEN,
              isHeld: true,
              items: {
                some: {
                  status: { not: OrderItemStatus.CANCELLED },
                  quantity: { gt: 0 },
                },
              },
            },
          ],
          ...(dateScope.businessDayIds !== null
            ? {
                businessDayId: {
                  in: dateScope.businessDayIds,
                },
              }
            : {}),
          ...(dateScope.createdAt ? { createdAt: dateScope.createdAt } : {}),
          ...(roleCondition
            ? {
                productionTickets: {
                  some: roleCondition,
                },
              }
            : {}),
        },
      }),
      this.prisma.productionTicket.count({
        where: {
          ...baseTicketWhere,
          status: { in: liveStatuses },
          AND: [
            ...liveOperationalConditions,
            { order: { tableId: { not: null }, orderOrigin: 'POS' } },
          ],
        },
      }),
      this.prisma.productionTicket.count({
        where: {
          ...baseTicketWhere,
          status: { in: liveStatuses },
          AND: [
            ...liveOperationalConditions,
            { order: { tableId: null, orderOrigin: 'POS' } },
          ],
        },
      }),
      this.prisma.productionTicket.count({
        where: {
          ...baseTicketWhere,
          status: { in: liveStatuses },
          AND: [
            ...liveOperationalConditions,
            { order: { orderOrigin: 'ROOM_SERVICE' } },
          ],
        },
      }),
      this.prisma.productionTicket.count({
        where: {
          ...liveOperationalTicketWhere,
          createdAt: {
            ...(dateScope.createdAt || {}),
            lte: delayedBefore,
          },
        },
      }),
      this.prisma.productionTicket.count({
        where: {
          ...liveOperationalTicketWhere,
          createdAt: {
            ...(dateScope.createdAt || {}),
            lte: staleBefore,
          },
        },
      }),
      this.prisma.productionTicket.count({
        // Match the cancellation register predicate; count each ticket once.
        where: {
          businessId,
          businessDay: { outletId: selectedOutletId },
          ...(dateScope.businessDayIds !== null ? { businessDayId: { in: dateScope.businessDayIds } } : {}),
          ...(dateScope.createdAt ? { cancelledAt: dateScope.createdAt } : {}),
          ...(roleCondition ? { AND: [roleCondition] } : {}),
          OR: [{ status: ProductionTicketStatus.CANCELLED }, { cancelReason: { startsWith: 'PARTIAL_ITEM_VOIDED' } }],
        },
      }),
      this.prisma.productionTicket.count({
        where: {
          ...baseTicketWhere,
          status: ProductionTicketStatus.COMPLETED,
          items: { some: { orderItem: { status: { not: OrderItemStatus.CANCELLED }, quantity: { gt: 0 } } } },
        },
      }),
    ]);

    const statusCounts = new Map<ProductionTicketStatus, number>(
      statusGroups.map(
        (group) => [group.status, group._count._all] as const,
      ),
    );
    const liveStatusCounts = new Map<ProductionTicketStatus, number>(
      liveStatusGroups.map(
        (group) => [group.status, group._count._all] as const,
      ),
    );
    const typeCounts = new Map<ProductionTicketType, number>(
      typeGroups.map(
        (group) => [group.ticketType, group._count._all] as const,
      ),
    );
    const pending =
      (liveStatusCounts.get(ProductionTicketStatus.PENDING) || 0) +
      (liveStatusCounts.get(ProductionTicketStatus.PRINTED) || 0);
    const preparing =
      liveStatusCounts.get(ProductionTicketStatus.IN_PROGRESS) || 0;
    const ready = readyTickets;
    const cancelled = cancelledTickets;
    const production = pending + preparing;
    const records = Array.from(statusCounts.values()).reduce<number>(
      (sum, count) => sum + count,
      0,
    );

    return {
      businessDayIds: dateScope.businessDayIds || [],
      running: runningOrders,
      production,
      ready,
      cancelled,
      records,
      pending,
      preparing,
      kot: typeCounts.get(ProductionTicketType.KOT) || 0,
      bot: typeCounts.get(ProductionTicketType.BOT) || 0,
      table: tableTickets,
      takeaway: takeawayTickets,
      roomService: roomServiceTickets,
      delayed: delayedTickets,
      stale: staleTickets,
    };
  }

  async getLiveProductionTickets(
    businessId: string,
    _userRole: string,
    effectivePermissions: string[],
    query: Record<string, unknown> = {},
  ) {
    const includeClosed =
      query.includeClosed === true ||
      String(query.includeClosed || '').toLowerCase() === 'true' ||
      String(query.includeClosed || '') === '1';
    const includeStale =
      query.includeStale === true ||
      String(query.includeStale || '').toLowerCase() === 'true' ||
      String(query.includeStale || '') === '1';
    const includeCancellationNotices =
      query.includeCancellationNotices === true ||
      String(query.includeCancellationNotices || '').toLowerCase() === 'true' ||
      String(query.includeCancellationNotices || '') === '1';
    const hasExplicitMaxAgeHours =
      query.maxAgeHours !== undefined &&
      query.maxAgeHours !== null &&
      String(query.maxAgeHours || '').trim() !== '';
    const maxAgeHoursRaw = hasExplicitMaxAgeHours
      ? Math.floor(Number(query.maxAgeHours))
      : 0;
    const maxAgeHours = hasExplicitMaxAgeHours
      ? Math.min(
          Math.max(Number.isFinite(maxAgeHoursRaw) ? maxAgeHoursRaw : 24, 1),
          168,
        )
      : 0;
    const createdAtCutoff =
      hasExplicitMaxAgeHours && !includeStale
        ? new Date(Date.now() - maxAgeHours * 60 * 60 * 1000)
        : null;
    const allStatuses: ProductionTicketStatus[] = [
      ProductionTicketStatus.PENDING,
      ProductionTicketStatus.PRINTED,
      ProductionTicketStatus.IN_PROGRESS,
      ProductionTicketStatus.COMPLETED,
      ProductionTicketStatus.CANCELLED,
    ];
    const liveStatuses: ProductionTicketStatus[] = [
      ProductionTicketStatus.PENDING,
      ProductionTicketStatus.PRINTED,
      ProductionTicketStatus.IN_PROGRESS,
    ];
    // Billing / settlement must never hide unfinished kitchen or bar work.
    // Only truly terminal operational orders are excluded from the live queue.
    const closedOrderStatuses: OrderStatus[] = [
      OrderStatus.CANCELLED,
      OrderStatus.COMPLETED,
    ];
    const rawStatus = String(query.status || query.statuses || '')
      .split(',')
      .map((item) => item.trim().toUpperCase())
      .filter(Boolean);
    const requestedStatuses = rawStatus
      .map((item) => allStatuses.find((status) => status === item))
      .filter((status): status is ProductionTicketStatus => Boolean(status));
    const statuses =
      requestedStatuses.length > 0
        ? requestedStatuses
        : includeClosed
          ? allStatuses
          : liveStatuses;
    const rawTicketType = String(query.ticketType || query.type || '')
      .trim()
      .toUpperCase();
    const ticketType =
      rawTicketType === 'KOT'
        ? ProductionTicketType.KOT
        : rawTicketType === 'BOT'
          ? ProductionTicketType.BOT
          : null;
    const cleanSearch = this.cleanOptionalText(query.search, 80);
    const parsedTicketNumber = Number(cleanSearch.replace(/\D/g, ''));
    const hasNumericSearch = Number.isFinite(parsedTicketNumber) && parsedTicketNumber > 0;
    const rawLimit = Math.floor(Number(query.limit || 300));
    const take = Math.min(Math.max(Number.isFinite(rawLimit) ? rawLimit : 300, 1), 500);
    const requestedBusinessDayId = this.cleanOptionalText(
      query.businessDayId,
      80,
    );
    const outletId = this.cleanOptionalText(query.outletId, 120);
    if (!outletId) {
      throw new BadRequestException({
        code: 'OUTLET_CONTEXT_REQUIRED',
        message: 'Select an outlet before loading live production tickets.',
      });
    }
    const openBusinessDays = await this.prisma.businessDay.findMany({
          where: {
            businessId,
            outletId,
            status: BusinessDayStatus.OPEN,
            ...(requestedBusinessDayId ? { id: requestedBusinessDayId } : {}),
          },
          select: {
            id: true,
          },
          orderBy: {
            openedAt: 'desc',
          },
        });
    const businessDayIds = openBusinessDays.map((day) => day.id);
    const productionSource = String(query.source || 'ALL').trim().toUpperCase();
    // Kitchen must see room tickets even when Restaurant Day In is closed.
    // Only verified ROOM_SERVICE orders with a persisted room-to-outlet link
    // qualify; do not broaden the query to other outlets' null-day orders.
    const ticketDayScopes: Prisma.ProductionTicketWhereInput[] = [];
    if (businessDayIds.length > 0) {
      ticketDayScopes.push({ businessDayId: { in: businessDayIds } });
    }
    if (productionSource === 'ALL' || productionSource === 'ROOM_SERVICE') {
      ticketDayScopes.push({
        businessDayId: null,
        order: { orderOrigin: 'ROOM_SERVICE',
          accommodationRoomOrder: { is: { businessId, outletId } } },
      });
    }
    if (ticketDayScopes.length === 0) return [];
    const andConditions: Prisma.ProductionTicketWhereInput[] = [];
    const permissionCondition =
      this.getProductionTicketPermissionCondition(effectivePermissions);
    if (permissionCondition) {
      andConditions.push(permissionCondition);
    }
    const source = productionSource;
    if (source === 'TABLE') {
      andConditions.push({ order: { tableId: { not: null }, orderOrigin: 'POS' } });
    } else if (source === 'TAKEAWAY') {
      // Room-service orders also have no table; do not classify them as Take-Away.
      andConditions.push({ order: { tableId: null, orderOrigin: 'POS' } });
    } else if (source === 'ROOM_SERVICE') {
      andConditions.push({ order: { orderOrigin: 'ROOM_SERVICE' } });
    }
    const ageState = String(query.ageState || '')
      .trim()
      .toUpperCase();
    if (ageState === 'DELAYED') {
      andConditions.push({
        createdAt: {
          lte: new Date(Date.now() - 20 * 60 * 1000),
        },
      });
    } else if (ageState === 'STALE') {
      andConditions.push({
        createdAt: {
          lte: new Date(Date.now() - 24 * 60 * 60 * 1000),
        },
      });
    }
    if (!includeClosed) {
      andConditions.push({
        order: {
          status: {
            notIn: closedOrderStatuses,
          },
        },
      });
    }
    if (cleanSearch) {
      const searchConditions: Prisma.ProductionTicketWhereInput[] = [
        { department: { name: { contains: cleanSearch, mode: 'insensitive' } } },
        { order: { customerName: { contains: cleanSearch, mode: 'insensitive' } } },
        { order: { customerPhone: { contains: cleanSearch, mode: 'insensitive' } } },
        { order: { table: { name: { contains: cleanSearch, mode: 'insensitive' } } } },
        {
          items: {
            some: {
              orderItem: {
                OR: [
                  { customName: { contains: cleanSearch, mode: 'insensitive' } },
                  { note: { contains: cleanSearch, mode: 'insensitive' } },
                  { menuItem: { name: { contains: cleanSearch, mode: 'insensitive' } } },
                ],
              },
            },
          },
        },
      ];
      if (hasNumericSearch) {
        searchConditions.push(
          { ticketNumber: parsedTicketNumber },
          { order: { orderNumber: parsedTicketNumber } },
        );
      }
      andConditions.push({
        OR: searchConditions,
      });
    }
    const tickets = await this.prisma.productionTicket.findMany({
      where: {
        businessId,
        OR: ticketDayScopes,
        status: {
          in: statuses,
        },
        ...(createdAtCutoff ? { createdAt: { gte: createdAtCutoff } } : {}),
        ...(ticketType ? { ticketType } : {}),
        ...(andConditions.length > 0 ? { AND: andConditions } : {}),
      },
      orderBy: [
        {
          createdAt: 'asc',
        },
      ],
      take,
      include: {
        department: true,
        order: {
          include: {
            table: true,
          },
        },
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
    if (!includeCancellationNotices) {
      const isCancellationNoticeTicket = (ticket: (typeof tickets)[number]) => {
        const text = [
          ticket.cancelReason || '',
          ...(ticket.items || []).map((item) => {
            const itemRecord = item as unknown as {
              note?: string | null;
              orderItem?: { note?: string | null } | null;
            };
            return [
              itemRecord.note || '',
              itemRecord.orderItem?.note || '',
            ].join(' ');
          }),
        ]
          .join(' ')
          .toUpperCase();
        return (
          text.includes('CANCEL_NOTICE') ||
          text.includes('CANCEL BOT') ||
          text.includes('CANCEL KOT') ||
          text.includes('VOID_REASON')
        );
      };
      return tickets.filter((ticket) => !isCancellationNoticeTicket(ticket));
    }
    return tickets;
  }
  async getOpenOrders(
    businessId: string,
    outletId: string,
    _userRole: string,
    effectivePermissions: string[],
    orderType?: string,
  ) {
    const normalizedOrderType = String(orderType ?? "")
      .trim()
      .toUpperCase()
      .replace(/[\s-]+/g, "_");
    const isTakeAwayRequest = [
      "TAKE_AWAY",
      "TAKEAWAY",
      "TAKE_OUT",
      "TAKEOUT",
      "DELIVERY",
      "PICKUP",
      "PICK_UP",
      "PHONE",
      "COUNTER",
      "PARCEL",
    ].includes(normalizedOrderType);
    const isTableRequest = [
      "TABLE",
      "TABLE_SERVICE",
      "DINE_IN",
      "DINEIN",
    ].includes(normalizedOrderType);
    const orderTypeWhere: Prisma.OrderWhereInput = isTakeAwayRequest
      ? { tableId: null, orderOrigin: 'POS' }
      : isTableRequest
        ? { tableId: { not: null } }
        : {};
    const businessDays = await this.prisma.businessDay.findMany({
      where: {
        businessId,
        outletId,
        status: BusinessDayStatus.OPEN,
      },
      select: { id: true },
      orderBy: { openedAt: 'desc' },
    });
    const businessDayIds = businessDays.map((day) => day.id);
    if (businessDayIds.length === 0) {
      return [];
    }
    const roleTicketCondition =
      this.getProductionTicketPermissionCondition(effectivePermissions);

    const orders = await this.prisma.order.findMany({
      where: {
        businessId,
        orderOrigin: 'POS',
        businessDayId: {
          in: businessDayIds,
        },
        OR: [
          {
            status: OrderStatus.BILLED,
          },
          {
            // Paid tables remain in the POS operating queue until explicitly
            // cleared; take-away retains its independent handover semantics.
            status: OrderStatus.SETTLED,
            OR: [
              { tableId: { not: null } },
              { tableId: null, takeawayCompletedAt: null },
            ],
          },
          {
            status: OrderStatus.SENT_TO_KITCHEN,
            items: {
              some: {
                status: { not: OrderItemStatus.CANCELLED },
                quantity: { gt: 0 },
              },
            },
          },
          {
            status: OrderStatus.OPEN,
            isHeld: true,
            items: {
              some: {
                status: { not: OrderItemStatus.CANCELLED },
                quantity: { gt: 0 },
              },
            },
          },
        ],
        ...orderTypeWhere,
      },
      orderBy: {
        createdAt: 'desc',
      },
      include: {
        table: true,
        createdByUser: {
          select: { id: true, name: true, email: true },
        },
        assignedAttendantUser: {
          select: { id: true, name: true, email: true },
        },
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
          ...(roleTicketCondition ? { where: roleTicketCondition } : {}),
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

    return this.enrichOrdersWithHoldActors(orders);
  }

  async getTakeawayWorkspaceOrders(businessId: string, outletId: string) {
    const openBusinessDay = await this.prisma.businessDay.findFirst({
      where: {
        businessId,
        outletId,
        status: BusinessDayStatus.OPEN,
      },
      select: { id: true },
      orderBy: { openedAt: 'desc' },
    });
    if (!openBusinessDay) return [];

    const orders = await this.prisma.order.findMany({
      where: {
        businessId,
        businessDayId: openBusinessDay.id,
        tableId: null,
        orderOrigin: 'POS',
        takeawayArchivedAt: null,
        OR: [
          {
            status: {
              in: [
                OrderStatus.SENT_TO_KITCHEN,
                OrderStatus.BILLED,
                OrderStatus.SETTLED,
                OrderStatus.COMPLETED,
              ],
            },
          },
          {
            status: OrderStatus.OPEN,
            OR: [
              { takeawayIntakeStartedAt: { not: null } },
              {
                items: {
                  some: {
                    status: { not: OrderItemStatus.CANCELLED },
                    quantity: { gt: 0 },
                  },
                },
              },
            ],
          },
          {
            status: OrderStatus.CANCELLED,
            OR: [
              { takeawayIntakeStartedAt: { not: null } },
              { items: { some: {} } },
              { productionTickets: { some: {} } },
              { taxInvoice: { isNot: null } },
            ],
          },
        ],
      },
      orderBy: [{ updatedAt: 'desc' }, { createdAt: 'desc' }],
      take: 250,
      include: {
        createdByUser: {
          select: { id: true, name: true, email: true },
        },
        items: {
          include: {
            menuItem: {
              include: { category: true, department: true },
            },
          },
        },
        productionTickets: {
          include: {
            department: true,
            items: true,
          },
        },
        taxInvoice: {
          select: {
            id: true,
            status: true,
            grandTotal: true,
            customerPayableAmount: true,
            finalizedAt: true,
          },
        },
      },
    });

    const orderIds = orders.map((order) => order.id);
    const payments = orderIds.length
      ? await this.prisma.paymentReceipt.findMany({
          where: {
            businessId,
            orderId: { in: orderIds },
            source: { in: [PaymentSource.TakeawayAdvance, PaymentSource.PosInvoice] },
          },
          select: {
            orderId: true,
            source: true,
            amount: true,
            status: true,
            refundedAmount: true,
          },
        })
      : [];
    const paymentsByOrderId = new Map<string, typeof payments>();
    for (const payment of payments) {
      const key = String(payment.orderId || '');
      if (!key) continue;
      const list = paymentsByOrderId.get(key) || [];
      list.push(payment);
      paymentsByOrderId.set(key, list);
    }

    return orders.map((order) => ({
      ...order,
      orderType: 'TAKE_AWAY',
      takeawayState: this.resolveTakeawayWorkspaceState(order),
      ...this.resolveTakeawayCommercialSummary(
        order,
        paymentsByOrderId.get(order.id) || [],
      ),
    }));
  }

  async getOpenDraftOrderForTable(businessId: string, outletId: string, tableId: string) {
    /*
     * DAY_IN_SAFE_DRAFT_RESTORE_1I_R2
     * OPEN draft orders are saved customer work, but they are not operational blockers.
     * Never restore an OPEN draft from a closed Day In because KOT/BOT cannot be sent from it.
     * Only restore drafts attached to the currently OPEN business day.
     */
    const openBusinessDay = await this.prisma.businessDay.findFirst({
      where: {
        businessId,
        outletId,
        status: 'OPEN',
      },
      orderBy: {
        openedAt: 'desc',
      },
    });
    if (!openBusinessDay) return null;

    const table = await this.prisma.restaurantTable.findFirst({
      where: { id: tableId, businessId, outletId, areaId: { not: null } },
      select: { id: true },
    });
    if (!table) return null;

    const activeOperationalOrder = await this.prisma.order.findFirst({
      where: {
        businessId,
        tableId,
        businessDayId: openBusinessDay.id,
        OR: [
          {
            status: {
              in: [OrderStatus.SENT_TO_KITCHEN, OrderStatus.BILLED],
            },
          },
          {
            // Settled dine-in remains occupied until staff confirms clearance.
            status: OrderStatus.SETTLED,
          },
        ],
      },
      orderBy: {
        updatedAt: 'desc',
      },
    });
    if (activeOperationalOrder) return null;
    const drafts = await this.prisma.order.findMany({
      where: {
        businessId,
        tableId,
        businessDayId: openBusinessDay.id,
        status: OrderStatus.OPEN,
        isHeld: false,
        items: {
          some: {
            status: OrderItemStatus.PENDING,
            quantity: { gt: 0 },
          },
        },
        productionTickets: { none: {} },
      },
      orderBy: [
        {
          updatedAt: 'desc',
        },
        {
          createdAt: 'desc',
        },
      ],
      take: 30,
      include: {
        table: true,
        createdByUser: {
          select: { id: true, name: true, email: true },
        },
        assignedAttendantUser: {
          select: { id: true, name: true, email: true },
        },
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
    const selectedDraft = drafts[0] || null;

    if (!selectedDraft) return null;
    const [enrichedDraft] = await this.enrichOrdersWithHoldActors([selectedDraft]);
    return enrichedDraft || null;
  }
  /**
   * Enforce the active POS outlet on every order-id mutation before any
   * business-scoped operation is started. Use the same association as the
   * scoped order-detail read; absent/legacy outlet association fails closed.
   * Permission checks still run separately in PermissionsGuard.
   */
  async assertOrderBelongsToSelectedOutlet(
    businessId: string,
    orderId: string,
    selectedOutletId: string,
  ): Promise<void> {
    if (!businessId || !orderId || !selectedOutletId) {
      throw new BadRequestException('Authenticated business and selected outlet are required.');
    }
    const scopedOrder = await this.prisma.order.findFirst({
      where: {
        id: orderId,
        businessId,
        businessDay: { outletId: selectedOutletId },
      },
      select: { id: true },
    });
    if (!scopedOrder) {
      // Do not disclose whether the order exists in another outlet.
      throw new NotFoundException('Order not found in selected outlet.');
    }
  }

  async getOrderById(
    businessId: string,
    orderId: string,
    selectedOutletId?: string,
    effectivePermissions?: string[],
  ) {
    const productionTicketCondition = Array.isArray(effectivePermissions)
      ? this.getProductionTicketPermissionCondition(effectivePermissions)
      : null;
    const order = await this.prisma.order.findFirst({
      where: {
        id: orderId,
        businessId,
        ...(selectedOutletId
          ? { businessDay: { outletId: selectedOutletId } }
          : {}),
      },
      include: {
        table: true,
        createdByUser: {
          select: { id: true, name: true, email: true },
        },
        assignedAttendantUser: {
          select: { id: true, name: true, email: true },
        },
        taxInvoice: true,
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
          ...(productionTicketCondition ? { where: productionTicketCondition } : {}),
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

    const chargeEnriched = await this.enrichOrderWithChargeTreatments(order);
    const [fullyEnriched] = await this.enrichOrdersWithHoldActors([chargeEnriched]);
    if (!fullyEnriched?.tableId && fullyEnriched?.orderOrigin !== 'ROOM_SERVICE') {
      return this.decorateTakeawayOrderCommercially(businessId, fullyEnriched);
    }
    return fullyEnriched;
  }
  async updateOrderCovers(
    businessId: string,
    orderId: string,
    actorInput: OrderFohActorInput,
    dto: UpdateOrderCoversDto,
  ) {
    await this.prisma.$transaction(async (tx: Prisma.TransactionClient) => {
      await tx.$queryRaw(
        Prisma.sql`
          SELECT "id"
          FROM "Order"
          WHERE "id" = ${orderId}
            AND "businessId" = ${businessId}
          FOR UPDATE
        `,
      );

      const order = await tx.order.findFirst({
        where: {
          id: orderId,
          businessId,
        },
        include: {
          taxInvoice: {
            select: { id: true },
          },
          businessDay: {
            select: {
              id: true,
              outletId: true,
            },
          },
        },
      });

      if (!order) {
        throw new NotFoundException("Order not found");
      }

      if (!order.tableId) {
        throw new BadRequestException({
          code: "ORDER_COVER_COUNT_DINE_IN_ONLY",
          message: "Cover count is only available for dine-in table orders.",
        });
      }

      this.assertOrderIsEditableBeforeFinalInvoice(order);

      const outletId = this.cleanOptionalText(order.businessDay?.outletId, 120);
      if (!outletId) {
        throw new BadRequestException({
          code: "ORDER_FOH_OUTLET_UNRESOLVED",
          message: "The order outlet could not be resolved for FOH context.",
        });
      }

      const actor = await this.resolveFohActor(tx, businessId, actorInput);

      await this.staffPermissionService.require(
        {
          userId: actor.id,
          role: actor.role,
          businessId,
        },
        "pos.order.editCovers",
        businessId,
        outletId,
      );

      const nextCoverCount = this.normalizeCoverCount(dto.coverCount, 1);
      const previousCoverCount = order.coverCount;

      if (previousCoverCount === nextCoverCount) {
        return;
      }

      await tx.order.update({
        where: { id: order.id },
        data: {
          coverCount: nextCoverCount,
        },
      });

      await tx.orderLifecycleLog.create({
        data: {
          businessId,
          orderId: order.id,
          action: "ORDER_COVER_COUNT_CHANGED",
          reason: this.cleanOptionalText(dto.reason, 180) || null,
          performedByUserId: actor.id,
          metadata: {
            source: "POS",
            actorName: actor.name,
            actorEmail: actor.email,
            previousCoverCount,
            coverCount: nextCoverCount,
            outletId,
            tableId: order.tableId,
          },
        },
      });
    });

    const refreshedOrder = await this.getOrderById(businessId, orderId);
    this.publishOrderLiveChange(
      businessId,
      orderId,
      (refreshedOrder as { updatedAt?: Date | string | null }).updatedAt,
    );
    return refreshedOrder;
  }

  async updateOrderAttendant(
    businessId: string,
    orderId: string,
    actorInput: OrderFohActorInput,
    dto: UpdateOrderAttendantDto,
  ) {
    await this.prisma.$transaction(async (tx: Prisma.TransactionClient) => {
      await tx.$queryRaw(
        Prisma.sql`
          SELECT "id"
          FROM "Order"
          WHERE "id" = ${orderId}
            AND "businessId" = ${businessId}
          FOR UPDATE
        `,
      );

      const order = await tx.order.findFirst({
        where: {
          id: orderId,
          businessId,
        },
        include: {
          taxInvoice: {
            select: { id: true },
          },
          businessDay: {
            select: {
              id: true,
              outletId: true,
            },
          },
          assignedAttendantUser: {
            select: {
              id: true,
              name: true,
              email: true,
            },
          },
        },
      });

      if (!order) {
        throw new NotFoundException("Order not found");
      }

      if (!order.tableId) {
        throw new BadRequestException({
          code: "ORDER_ATTENDANT_DINE_IN_ONLY",
          message: "Assigned attendant is only available for dine-in table orders.",
        });
      }

      this.assertOrderIsEditableBeforeFinalInvoice(order);

      const outletId = this.cleanOptionalText(order.businessDay?.outletId, 120);
      if (!outletId) {
        throw new BadRequestException({
          code: "ORDER_FOH_OUTLET_UNRESOLVED",
          message: "The order outlet could not be resolved for FOH context.",
        });
      }

      const actor = await this.resolveFohActor(tx, businessId, actorInput);

      await this.staffPermissionService.require(
        {
          userId: actor.id,
          role: actor.role,
          businessId,
        },
        "pos.order.assignAttendant",
        businessId,
        outletId,
      );

      const nextAttendantUserId = this.cleanOptionalText(
        dto.assignedAttendantUserId,
        120,
      );

      if (!nextAttendantUserId) {
        throw new BadRequestException({
          code: "ORDER_ATTENDANT_REQUIRED",
          message: "Select an eligible attendant.",
        });
      }

      if (
        order.assignedAttendantUserId &&
        order.assignedAttendantUserId !== nextAttendantUserId
      ) {
        await this.staffPermissionService.require(
          {
            userId: actor.id,
            role: actor.role,
            businessId,
          },
          "pos.order.reassignAttendant",
          businessId,
          outletId,
        );
      }

      if (order.assignedAttendantUserId === nextAttendantUserId) {
        return;
      }

      const nextAttendant = await this.resolveEligibleFohAttendant(
        tx,
        businessId,
        outletId,
        nextAttendantUserId,
      );

      const previousAttendant = order.assignedAttendantUser;

      await tx.order.update({
        where: { id: order.id },
        data: {
          assignedAttendantUserId: nextAttendant.userId,
        },
      });

      await tx.orderLifecycleLog.create({
        data: {
          businessId,
          orderId: order.id,
          action: previousAttendant
            ? "ORDER_ATTENDANT_REASSIGNED"
            : "ORDER_ATTENDANT_ASSIGNED",
          reason: this.cleanOptionalText(dto.reason, 180) || null,
          performedByUserId: actor.id,
          metadata: {
            source: "POS",
            actorName: actor.name,
            actorEmail: actor.email,
            outletId,
            tableId: order.tableId,
            previousAttendantUserId: previousAttendant?.id || null,
            previousAttendantName: previousAttendant?.name || null,
            previousAttendantEmail: previousAttendant?.email || null,
            assignedAttendantUserId: nextAttendant.userId,
            assignedAttendantName: nextAttendant.name,
            assignedAttendantEmail: nextAttendant.email,
          },
        },
      });
    });

    const refreshedOrder = await this.getOrderById(businessId, orderId);
    this.publishOrderLiveChange(
      businessId,
      orderId,
      (refreshedOrder as { updatedAt?: Date | string | null }).updatedAt,
    );
    return refreshedOrder;
  }

  async holdOrder(
    businessId: string,
    orderId: string,
    actorInput: OrderContinuityActorInput,
    dto: HoldOrderDto,
  ) {
    const actor = await this.resolveOrderContinuityActor(businessId, actorInput);
    const reason = this.cleanOptionalText(dto.reason, 180);
    if (reason.length < 3) {
      throw new BadRequestException({
        code: 'ORDER_HOLD_REASON_REQUIRED',
        message: 'A hold reason of at least 3 characters is required.',
      });
    }

    await this.prisma.$transaction(
      async (tx: Prisma.TransactionClient) => {
        await tx.$queryRaw(
          Prisma.sql`
            SELECT "id"
            FROM "Order"
            WHERE "id" = ${orderId}
              AND "businessId" = ${businessId}
            FOR UPDATE
          `,
        );

        const order = await tx.order.findFirst({
          where: { id: orderId, businessId },
          include: {
            taxInvoice: { select: { id: true } },
            businessDay: { select: { id: true, status: true, businessDate: true } },
            items: {
              select: { id: true, status: true, quantity: true },
            },
            productionTickets: {
              select: { id: true, status: true, ticketType: true, ticketNumber: true },
            },
          },
        });

        if (!order) {
          throw new NotFoundException('Order not found');
        }

        if (order.isHeld) {
          return;
        }

        if (order.taxInvoice || this.isFinalLockedOrderStatus(order.status)) {
          throw new BadRequestException({
            code: 'ORDER_HOLD_FINAL_LOCKED',
            message: 'Finalized, billed, settled, completed, or cancelled orders cannot be held.',
          });
        }

        if (order.status !== OrderStatus.OPEN && order.status !== OrderStatus.SENT_TO_KITCHEN) {
          throw new BadRequestException({
            code: 'ORDER_HOLD_STATUS_INVALID',
            message: 'Only active pre-final orders can be held.',
          });
        }

        if (!order.businessDayId || !order.businessDay || order.businessDay.status !== BusinessDayStatus.OPEN) {
          throw new BadRequestException({
            code: 'ORDER_HOLD_BUSINESS_DAY_NOT_OPEN',
            message: 'Only an order in the current open Business Day can be held.',
          });
        }

        const activeItems = order.items.filter(
          (item) => item.status !== OrderItemStatus.CANCELLED && Number(item.quantity || 0) > 0,
        );
        if (activeItems.length === 0) {
          throw new BadRequestException({
            code: 'ORDER_HOLD_EMPTY_ORDER',
            message: 'Add at least one active item before holding this order.',
          });
        }

        const paymentReceiptCount = await tx.paymentReceipt.count({
          where: { businessId, orderId },
        });
        if (paymentReceiptCount > 0) {
          throw new BadRequestException({
            code: 'ORDER_HOLD_PAYMENT_HISTORY_LOCKED',
            message: 'Orders with payment history cannot be held.',
          });
        }

        const heldAt = new Date();
        await tx.order.update({
          where: { id: orderId },
          data: {
            isHeld: true,
            heldAt,
            heldByUserId: actor.id,
            holdReason: reason,
          },
        });

        await tx.orderLifecycleLog.create({
          data: {
            businessId,
            orderId,
            action: 'ORDER_HELD',
            reason,
            performedByUserId: actor.id,
            metadata: {
              source: 'POS',
              actorName: actor.name,
              actorEmail: actor.email,
              authority: 'ORDER_CONTINUITY',
              previousStatus: order.status,
              businessDayId: order.businessDayId,
              businessDate: order.businessDay.businessDate.toISOString(),
              activeItemCount: activeItems.length,
              productionTicketCount: order.productionTickets.length,
              productionHistoryPreserved: true,
              financialSideEffectCreated: false,
            },
          },
        });
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
    );

    return this.getOrderById(businessId, orderId);
  }

  async resumeOrder(
    businessId: string,
    orderId: string,
    actorInput: OrderContinuityActorInput,
  ) {
    const actor = await this.resolveOrderContinuityActor(businessId, actorInput);
    await this.prisma.$transaction(
      async (tx: Prisma.TransactionClient) => {
        await tx.$queryRaw(
          Prisma.sql`
            SELECT "id"
            FROM "Order"
            WHERE "id" = ${orderId}
              AND "businessId" = ${businessId}
            FOR UPDATE
          `,
        );

        const order = await tx.order.findFirst({
          where: { id: orderId, businessId },
          include: {
            taxInvoice: { select: { id: true } },
            businessDay: { select: { id: true, status: true, businessDate: true } },
            productionTickets: {
              select: { id: true, status: true, ticketType: true, ticketNumber: true },
            },
          },
        });

        if (!order) {
          throw new NotFoundException('Order not found');
        }

        if (!order.isHeld) {
          return;
        }

        if (order.taxInvoice || this.isFinalLockedOrderStatus(order.status)) {
          throw new BadRequestException({
            code: 'ORDER_RESUME_FINAL_LOCKED',
            message: 'This order can no longer be resumed because it reached a final authority state.',
          });
        }

        if (!order.businessDayId || !order.businessDay || order.businessDay.status !== BusinessDayStatus.OPEN) {
          throw new BadRequestException({
            code: 'ORDER_RESUME_BUSINESS_DAY_NOT_OPEN',
            message: 'The Business Day for this held order is not open. Resolve Business Day authority before resuming.',
          });
        }

        const previousHeldAt = order.heldAt;
        const previousHeldByUserId = order.heldByUserId;
        const previousHoldReason = order.holdReason;

        await tx.order.update({
          where: { id: orderId },
          data: {
            isHeld: false,
            heldAt: null,
            heldByUserId: null,
            holdReason: null,
          },
        });

        await tx.orderLifecycleLog.create({
          data: {
            businessId,
            orderId,
            action: 'ORDER_RESUMED',
            reason: previousHoldReason || 'Held order resumed',
            performedByUserId: actor.id,
            metadata: {
              source: 'POS',
              actorName: actor.name,
              actorEmail: actor.email,
              authority: 'ORDER_CONTINUITY',
              statusPreserved: order.status,
              businessDayId: order.businessDayId,
              businessDate: order.businessDay.businessDate.toISOString(),
              previousHeldAt: previousHeldAt?.toISOString() || null,
              previousHeldByUserId,
              productionTicketCount: order.productionTickets.length,
              productionHistoryPreserved: true,
              productionTicketsRecreated: false,
              financialSideEffectCreated: false,
            },
          },
        });
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
    );

    return this.getOrderById(businessId, orderId);
  }

  async updateOrderDiscount(
    businessId: string,
    orderId: string,
    actorUserId: string,
    dto: UpdateOrderDiscountDto,
  ) {
    const discountMode = String(dto.discountMode || '')
      .trim()
      .toUpperCase() as OrderDiscountMode;
    const cleanReason = this.cleanOptionalText(dto.reason, 220);
    const rawDiscountValue = Number(dto.discountValue ?? 0);

    if (
      discountMode !== 'PERCENT' &&
      discountMode !== 'AMOUNT' &&
      discountMode !== 'NONE'
    ) {
      throw new BadRequestException({
        code: 'ORDER_DISCOUNT_MODE_INVALID',
        message: 'Choose Percentage or Amount for the discount.',
      });
    }

    if (cleanReason.length < 3) {
      throw new BadRequestException({
        code: 'ORDER_DISCOUNT_REASON_REQUIRED',
        message: 'A reason is required before changing an order discount.',
      });
    }

    if (
      discountMode !== 'NONE' &&
      (!Number.isFinite(rawDiscountValue) || rawDiscountValue <= 0)
    ) {
      throw new BadRequestException({
        code: 'ORDER_DISCOUNT_VALUE_INVALID',
        message: 'Enter a discount greater than zero.',
      });
    }

    if (discountMode === 'PERCENT' && rawDiscountValue > 100) {
      throw new BadRequestException({
        code: 'ORDER_DISCOUNT_PERCENT_INVALID',
        message: 'Percentage discount cannot be more than 100%.',
      });
    }

    return this.prisma.$transaction(
      async (tx: Prisma.TransactionClient) => {
        await tx.$queryRaw(
          Prisma.sql`
            SELECT "id"
            FROM "Order"
            WHERE "id" = ${orderId}
              AND "businessId" = ${businessId}
            FOR UPDATE
          `,
        );

        const order = await tx.order.findFirst({
          where: {
            id: orderId,
            businessId,
          },
          include: {
            taxInvoice: true,
            items: {
              include: {
                menuItem: true,
              },
            },
          },
        });

        if (!order) {
          throw new NotFoundException('Order not found');
        }

        if (order.status === OrderStatus.CANCELLED) {
          throw new BadRequestException(
            'Cancelled orders cannot be discounted',
          );
        }

        if (order.isHeld) {
          throw new BadRequestException({
            code: 'ORDER_HELD_RESUME_REQUIRED',
            message: 'Resume this held order before changing its discount.',
          });
        }

        if (order.taxInvoice) {
          throw new BadRequestException(
            'Discount cannot be changed after final tax invoice is generated',
          );
        }

        const activeTreatments =
          await loadActiveOrderItemChargeTreatments(
            tx,
            businessId,
            orderId,
          );
        const treatedQuantityByItemId = new Map<string, number>();

        for (const [itemId, treatment] of activeTreatments.entries()) {
          const quantity =
            treatment.treatedQuantity ??
            treatment.originalQuantity ??
            0;
          if (Number.isFinite(Number(quantity)) && Number(quantity) > 0) {
            treatedQuantityByItemId.set(
              itemId,
              Math.trunc(Number(quantity)),
            );
          }
        }

        const preTaxBasis = this.getOrderDiscountTaxableGross(
          order.items,
          treatedQuantityByItemId,
        );
        if (discountMode !== 'NONE' && !preTaxBasis.greaterThan(0)) {
          throw new BadRequestException({
            code: 'ORDER_DISCOUNT_BASIS_EMPTY',
            message: 'There is no eligible placed value available for discount.',
          });
        }

        const previousPercent = new Prisma.Decimal(
          order.discountPercent ?? 0,
        ).toDecimalPlaces(2);
        const previousAmount = new Prisma.Decimal(
          order.discountAmount ?? 0,
        ).toDecimalPlaces(2);
        const previousMode: OrderDiscountMode = previousPercent.gt(0)
          ? 'PERCENT'
          : previousAmount.gt(0)
            ? 'AMOUNT'
            : 'NONE';

        let nextPercent = new Prisma.Decimal(0);
        let nextAmount = new Prisma.Decimal(0);
        let enteredValue = new Prisma.Decimal(0);

        if (discountMode === 'PERCENT') {
          enteredValue = new Prisma.Decimal(rawDiscountValue).toDecimalPlaces(2);
          nextPercent = enteredValue;
          nextAmount = preTaxBasis
            .times(nextPercent)
            .div(100)
            .toDecimalPlaces(2);
        } else if (discountMode === 'AMOUNT') {
          enteredValue = new Prisma.Decimal(rawDiscountValue).toDecimalPlaces(2);
          if (enteredValue.greaterThan(preTaxBasis)) {
            throw new BadRequestException({
              code: 'ORDER_DISCOUNT_AMOUNT_EXCEEDS_BASIS',
              message: `Discount amount cannot exceed the eligible pre-tax price basis of Rs. ${preTaxBasis.toFixed(2)}.`,
              preTaxBasis: preTaxBasis.toFixed(2),
            });
          }
          nextAmount = enteredValue;
        }

        const changed =
          !previousPercent.equals(nextPercent) ||
          !previousAmount.equals(nextAmount);

        if (!changed) {
          throw new BadRequestException({
            code: 'ORDER_DISCOUNT_NO_CHANGE',
            message: 'The order discount has not changed.',
          });
        }

        const updatedOrder = await tx.order.update({
          where: {
            id: order.id,
          },
          data: {
            discountPercent: nextPercent,
            discountAmount: nextAmount,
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

        const action =
          discountMode === 'NONE'
            ? 'ORDER_DISCOUNT_CLEARED'
            : previousMode === 'NONE'
              ? 'ORDER_DISCOUNT_APPLIED'
              : 'ORDER_DISCOUNT_UPDATED';

        await tx.orderLifecycleLog.create({
          data: {
            businessId,
            orderId,
            action,
            reason: cleanReason,
            performedByUserId: actorUserId,
            metadata: {
              source: 'POS',
              authority: 'COMMERCIAL_DISCOUNT',
              preTaxBasis: preTaxBasis.toFixed(2),
              chargeTreatmentExclusion: {
                activeTreatmentItemCount: activeTreatments.size,
                policy:
                  'DISCOUNT_ONLY_ON_REMAINING_CHARGEABLE_PRE_TAX_BASIS',
              },
              previous: {
                mode: previousMode,
                discountPercent: previousPercent.toFixed(2),
                discountAmount: previousAmount.toFixed(2),
              },
              next: {
                mode: discountMode,
                enteredValue: enteredValue.toFixed(2),
                discountPercent: nextPercent.toFixed(2),
                discountAmount: nextAmount.toFixed(2),
              },
            },
          },
        });

        return this.enrichOrderWithChargeTreatments(
          updatedOrder,
          tx,
        );
      },
      {
        isolationLevel:
          Prisma.TransactionIsolationLevel.Serializable,
      },
    );
  }
  private isFinalLockedOrderStatus(status: OrderStatus) {
    const lockedStatuses: OrderStatus[] = [
      OrderStatus.BILLED,
      OrderStatus.SETTLED,
      OrderStatus.COMPLETED,
      OrderStatus.CANCELLED,
    ];
    return lockedStatuses.includes(status);
  }
  private assertOrderIsEditableBeforeFinalInvoice(order: {
    status: OrderStatus;
    taxInvoice?: unknown;
    isHeld?: boolean | null;
  }) {
    if (order.taxInvoice) {
      throw new BadRequestException({
        code: 'ORDER_FINAL_INVOICE_LOCKED',
        message:
          'Final invoice locked this order. Add/edit/discount/KOT/BOT/void item is not allowed.',
        orderStatus: order.status,
      });
    }
    if (this.isFinalLockedOrderStatus(order.status)) {
      const message =
        order.status === OrderStatus.BILLED
          ? 'This order is billed and locked. Complete its settlement from Billing.'
          : order.status === OrderStatus.SETTLED
            ? 'This order is settled and closed. Start a new order to continue.'
            : order.status === OrderStatus.COMPLETED
              ? 'This order is completed and closed. Start a new order to continue.'
              : 'This order is closed. Start a new order to continue.';
      throw new BadRequestException({
        code: 'ORDER_TERMINAL_STATE_LOCKED',
        message,
        orderStatus: order.status,
      });
    }
    if (order.isHeld) {
      throw new BadRequestException({
        code: 'ORDER_HELD_RESUME_REQUIRED',
        message: 'Resume this held order before adding, editing, discounting, or sending new KOT/BOT items.',
      });
    }
  }

  // Serialize item creation with terminal order lifecycle transitions. A
  // fresh read after the row lock is mandatory, not the controller precheck.
  private async lockOrderForItemCreation(
    tx: Prisma.TransactionClient,
    businessId: string,
    orderId: string,
  ) {
    await tx.$queryRaw(Prisma.sql`
      SELECT "id" FROM "Order"
      WHERE "id" = ${orderId} AND "businessId" = ${businessId}
      FOR UPDATE
    `);
  }

  // Touch the parent row in the same transaction as the item insert. A
  // serializable lifecycle transaction with an older snapshot must conflict
  // with this write rather than overlook a just-committed child item.
  private async markOrderItemCreation(
    tx: Prisma.TransactionClient,
    orderId: string,
  ) {
    await tx.order.update({ where: { id: orderId }, data: { updatedAt: new Date() } });
  }

  async addItemToOrder(
    businessId: string,
    orderId: string,
    dto: AddOrderItemDto,
  ) {
    return this.prisma.$transaction(async (tx: Prisma.TransactionClient) => {
      await this.acquireTransactionLock(
        tx,
        `menu-item:lifecycle:${businessId}:${dto.menuItemId}`,
      );
      await this.lockOrderForItemCreation(tx, businessId, orderId);
      const order = await tx.order.findFirst({
        where: {
          id: orderId,
          businessId,
        },
        include: {
          taxInvoice: true,
          businessDay: {
            select: {
              outletId: true,
            },
          },
        },
      });

      if (!order) {
        throw new NotFoundException('Order not found');
      }

      this.assertOrderIsEditableBeforeFinalInvoice(order);

      const outletId = this.cleanOptionalText(
        order.businessDay?.outletId,
        120,
      );
      if (!outletId) {
        throw new BadRequestException({
          code: 'ORDER_OUTLET_CONTEXT_REQUIRED',
          message:
            'This order has no governed outlet context. Menu items cannot be added until the order belongs to an active outlet business day.',
          orderId,
        });
      }

      const menuItem = await tx.menuItem.findFirst({
        where: {
          id: dto.menuItemId,
          businessId,
          isDeleted: false,
          isAvailable: true,
          showInPOS: true,
          outletAssignments: {
            some: {
              businessId,
              outletId,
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
            {
              typeId: null,
            },
            {
              type: {
                isActive: true,
              },
            },
          ],
        },
        include: {
          outletAssignments: {
            where: {
              businessId,
              outletId,
            },
            take: 1,
          },
        },
      });

      if (!menuItem) {
        throw new NotFoundException({
          code: 'MENU_ITEM_NOT_POS_ELIGIBLE_FOR_OUTLET',
          message:
            'Menu item is not assigned and enabled for this order outlet. Menu sharing never borrows another outlet configuration.',
          menuItemId: dto.menuItemId,
          outletId,
        });
      }

      const outletAssignment = menuItem.outletAssignments[0];
      if (!outletAssignment) {
        throw new NotFoundException({
          code: 'MENU_ITEM_OUTLET_ASSIGNMENT_REQUIRED',
          message:
            'Menu item outlet assignment is required before this item can be sold.',
          menuItemId: dto.menuItemId,
          outletId,
        });
      }

      const unitPrice = outletAssignment.priceOverride ?? menuItem.price;
      const totalPrice = new Prisma.Decimal(unitPrice).mul(dto.quantity);
      const taxSnapshot = this.buildMenuItemVatSnapshot(
        menuItem,
        new Date(),
      );

      const item = await tx.orderItem.create({
        data: {
          businessId,
          orderId,
          menuItemId: dto.menuItemId,
          quantity: dto.quantity,
          unitPrice,
          totalPrice,
          hsCodeSnapshot: this.normalizeHsCode(menuItem.hsCode),
          ...taxSnapshot,
          preparationNote:
            this.cleanOptionalText(
              dto.preparationNote ?? dto.note,
              500,
            ) || null,
          note: null,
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
      await this.markOrderItemCreation(tx, orderId);
      return item;
    }, { isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted });
  }

  async getCustomItemHistory(
    businessId: string,
    selectedOutletId: string,
    limitInput?: unknown,
    excludeOrderIdInput?: unknown,
  ) {
    const parsedLimit = Math.floor(Number(limitInput));
    const limit = Number.isFinite(parsedLimit)
      ? Math.min(Math.max(parsedLimit, 12), 80)
      : 40;
    const excludeOrderId = String(excludeOrderIdInput || '').trim();
    const sampleTake = Math.min(Math.max(limit * 12, 180), 600);

    const rows = await this.prisma.orderItem.findMany({
      where: {
        businessId,
        menuItemId: null,
        customName: { not: null },
        status: { not: OrderItemStatus.CANCELLED },
        ...(excludeOrderId ? { orderId: { not: excludeOrderId } } : {}),
        order: {
          status: { not: OrderStatus.CANCELLED },
          businessDay: { outletId: selectedOutletId },
        },
      },
      orderBy: { createdAt: 'desc' },
      take: sampleTake,
      select: {
        id: true,
        customName: true,
        customCategoryName: true,
        customDepartmentName: true,
        customTicketType: true,
        customReason: true,
        hsCodeSnapshot: true,
        preparationNote: true,
        note: true,
        quantity: true,
        unitPrice: true,
        createdAt: true,
        order: {
          select: {
            orderNumber: true,
            table: { select: { name: true } },
          },
        },
      },
    });

    const history = new Map<
      string,
      {
        key: string;
        name: string;
        price: string;
        quantity: number;
        ticketType: 'KOT' | 'BOT' | 'BILLING_ONLY';
        departmentName: string;
        categoryName: string;
        reason: string;
        hsCode: string;
        preparationNote: string;
        lastUsedAt: string;
        lastOrderNumber: string | null;
        lastTableName: string | null;
        recentUseCount: number;
      }
    >();

    for (const row of rows) {
      const name = String(row.customName || '').trim();
      if (!name) continue;

      const auditTicket = String(row.note || '').match(
        /(?:^|\|)\s*TICKET:\s*(KOT|BOT|BILLING_ONLY)(?:\s*\||$)/i,
      )?.[1]?.toUpperCase();
      const departmentName =
        String(row.customDepartmentName || '').trim() || 'Kitchen';
      const departmentKey = departmentName.toLowerCase();
      const ticketType: 'KOT' | 'BOT' | 'BILLING_ONLY' =
        row.customTicketType === ProductionTicketType.BOT
          ? 'BOT'
          : row.customTicketType === ProductionTicketType.KOT
            ? 'KOT'
            : auditTicket === 'BOT'
              ? 'BOT'
              : auditTicket === 'BILLING_ONLY' || departmentKey === 'counter'
                ? 'BILLING_ONLY'
                : 'KOT';
      const categoryName =
        String(row.customCategoryName || '').trim() || 'Custom';
      const reason = String(row.customReason || '').trim() || 'Manual item';
      const hsCode = String(row.hsCodeSnapshot || '').trim();
      const preparationNote = String(row.preparationNote || '').trim();
      const key = [
        name.toLowerCase(),
        categoryName.toLowerCase(),
        ticketType,
        departmentKey,
      ].join('::');

      const existing = history.get(key);
      if (existing) {
        existing.recentUseCount += 1;
        continue;
      }

      history.set(key, {
        key,
        name,
        price: new Prisma.Decimal(row.unitPrice).toFixed(2),
        quantity: Math.max(1, Number(row.quantity || 1)),
        ticketType,
        departmentName,
        categoryName,
        reason,
        hsCode,
        preparationNote:
          ticketType === 'BILLING_ONLY' ? '' : preparationNote,
        lastUsedAt: row.createdAt.toISOString(),
        lastOrderNumber:
          row.order?.orderNumber !== undefined && row.order?.orderNumber !== null
            ? `ORD-${String(row.order.orderNumber).padStart(4, '0')}`
            : null,
        lastTableName: row.order?.table?.name || null,
        recentUseCount: 1,
      });
    }

    return {
      items: Array.from(history.values()).slice(0, limit),
      limit,
      generatedAt: new Date().toISOString(),
    };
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
    this.assertOrderIsEditableBeforeFinalInvoice(order);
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
    const hsCode = this.normalizeHsCode(dto.hsCode);
    const preparationNote = this.cleanOptionalText(
      dto.preparationNote ?? dto.note,
      500,
    );
    const auditNote = [
      'CUSTOM ITEM',
      `TICKET: ${ticketType}`,
      `DEPARTMENT: ${departmentName}`,
      `CATEGORY: ${categoryName}`,
      `REASON: ${reason}`,

      `CREATED_BY: ${userId}`,
    ]
      .filter(Boolean)
      .join(' | ');
    const taxSnapshot = await this.resolveCustomItemVatSnapshot(
      businessId,
      new Date(),
    );
    await this.prisma.$transaction(async (tx: Prisma.TransactionClient) => {
      await this.lockOrderForItemCreation(tx, businessId, orderId);
      const currentOrder = await tx.order.findFirst({
        where: { id: orderId, businessId },
        include: { taxInvoice: { select: { id: true } } },
      });
      if (!currentOrder) throw new NotFoundException('Order not found');
      this.assertOrderIsEditableBeforeFinalInvoice(currentOrder);
      await tx.orderItem.create({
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
          hsCodeSnapshot: hsCode,
          ...taxSnapshot,
          preparationNote: preparationNote || null,
          note: auditNote,
          status: OrderItemStatus.PENDING,
        },
      });
      await this.markOrderItemCreation(tx, orderId);
    }, { isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted });
    return this.getOrderById(businessId, orderId);
  }
  async updatePendingOrderItemPreparationNote(
    businessId: string,
    orderId: string,
    orderItemId: string,
    preparationNote: unknown,
  ) {
    await this.prisma.$transaction(async (tx: Prisma.TransactionClient) => {
      await this.lockOrderForItemCreation(tx, businessId, orderId);
      const orderItem = await tx.orderItem.findFirst({
        where: {
          id: orderItemId,
          orderId,
          businessId,
        },
        include: {
          order: {
            include: {
              taxInvoice: true,
            },
          },
        },
      });
      if (!orderItem) {
        throw new NotFoundException('Order item not found');
      }
      this.assertOrderIsEditableBeforeFinalInvoice(orderItem.order);
      if (orderItem.status !== OrderItemStatus.PENDING) {
        throw new BadRequestException(
          'Preparation notes can only be changed before the item is sent to production.',
        );
      }
      const nextPreparationNote =
        this.cleanOptionalText(preparationNote, 500) || null;
      await tx.orderItem.update({
        where: {
          id: orderItem.id,
        },
        data: {
          preparationNote: nextPreparationNote,
        },
      });
      await this.markOrderItemCreation(tx, orderId);
    }, { isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted });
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
    await this.prisma.$transaction(async (tx: Prisma.TransactionClient) => {
      await this.lockOrderForItemCreation(tx, businessId, orderId);
      const orderItem = await tx.orderItem.findFirst({
        where: {
          id: orderItemId,
          orderId,
          businessId,
        },
        include: {
          order: { include: { taxInvoice: { select: { id: true } } } },
        },
      });
      if (!orderItem) {
        throw new NotFoundException('Order item not found');
      }
      this.assertOrderIsEditableBeforeFinalInvoice(orderItem.order);
      if (orderItem.status !== OrderItemStatus.PENDING) {
        throw new BadRequestException('Only unplaced pending items can be updated');
      }
      await tx.orderItem.update({
        where: {
          id: orderItem.id,
        },
        data: {
          quantity: nextQuantity,
          totalPrice: new Prisma.Decimal(orderItem.unitPrice).mul(nextQuantity),
        },
      });
      await this.markOrderItemCreation(tx, orderId);
    }, { isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted });
    return this.getOrderById(businessId, orderId);
  }

  private async preserveEmptyEntrySessionAfterPendingItemRemoval(
    tx: Prisma.TransactionClient,
    businessId: string,
    orderId: string,
    actorUserId: string,
  ) {
    const order = await tx.order.findFirst({
      where: {
        id: orderId,
        businessId,
      },
      select: {
        id: true,
        tableId: true,
        status: true,
        isHeld: true,
        businessDayId: true,
        taxInvoice: {
          select: { id: true },
        },
      },
    });
    if (!order || order.status !== OrderStatus.OPEN) {
      return false;
    }

    const [activeItemCount, productionTicketCount, paymentReceiptCount] =
      await Promise.all([
        tx.orderItem.count({
          where: {
            businessId,
            orderId,
            status: { not: OrderItemStatus.CANCELLED },
            quantity: { gt: 0 },
          },
        }),
        tx.productionTicket.count({
          where: {
            businessId,
            orderId,
          },
        }),
        tx.paymentReceipt.count({
          where: {
            businessId,
            orderId,
          },
        }),
      ]);

    if (
      order.taxInvoice ||
      activeItemCount > 0 ||
      productionTicketCount > 0 ||
      paymentReceiptCount > 0
    ) {
      return false;
    }

    await tx.order.update({
      where: { id: orderId },
      data: {
        status: OrderStatus.OPEN,
        isHeld: false,
        heldAt: null,
        heldByUserId: null,
        holdReason: null,
      },
    });

    await tx.orderLifecycleLog.create({
      data: {
        businessId,
        orderId,
        action: 'DRAFT_CLEARED',
        reason: 'Final pending item removed before production started; empty entry session kept open for continued order entry.',
        performedByUserId: actorUserId || null,
        metadata: {
          source: 'POS',
          lifecycle: 'EMPTY_ENTRY',
          productionStarted: false,
          financialSideEffectCreated: false,
          tableReleased: Boolean(order.tableId),
          editorSessionRemainsOpen: true,
          businessDayId: order.businessDayId,
        },
      },
    });

    await this.refreshTableStateAfterOrderLifecycle(
      tx,
      businessId,
      order.tableId,
    );

    return true;
  }

  async removePendingOrderItem(
    businessId: string,
    orderId: string,
    orderItemId: string,
    actorUserId: string,
  ) {
    const emptyEntrySessionActive = await this.prisma.$transaction(
      async (tx: Prisma.TransactionClient) => {
        await tx.$queryRaw(
          Prisma.sql`
            SELECT "id"
            FROM "Order"
            WHERE "id" = ${orderId}
              AND "businessId" = ${businessId}
            FOR UPDATE
          `,
        );

        const orderItem = await tx.orderItem.findFirst({
          where: {
            id: orderItemId,
            orderId,
            businessId,
          },
          include: {
            order: {
              include: {
                taxInvoice: {
                  select: { id: true },
                },
              },
            },
          },
        });
        if (!orderItem) {
          throw new NotFoundException('Order item not found');
        }
        this.assertOrderIsEditableBeforeFinalInvoice(orderItem.order);
        if (orderItem.status !== OrderItemStatus.PENDING) {
          throw new BadRequestException(
            'Placed/KOT items cannot be removed. Use void flow instead.',
          );
        }

        await tx.orderItem.delete({
          where: {
            id: orderItem.id,
          },
        });

        return this.preserveEmptyEntrySessionAfterPendingItemRemoval(
          tx,
          businessId,
          orderId,
          actorUserId,
        );
      },
      {
        isolationLevel: Prisma.TransactionIsolationLevel.Serializable,
      },
    );

    const refreshedOrder = await this.getOrderById(businessId, orderId);
    return {
      ...refreshedOrder,
      lifecycleOutcome: emptyEntrySessionActive
        ? 'DRAFT_CLEARED'
        : 'ACTIVE_ORDER_UPDATED',
    };
  }

  private async cancelUnusedOrderDraftInTransaction(
    tx: Prisma.TransactionClient, businessId: string, orderId: string, actorUserId: string, reason: string,
  ) {
    await this.releaseInventoryReservations(tx, businessId, orderId);
    await this.customerLoyaltyService.cancelReservedRedemptionsForOrderInTransaction(
      tx,
      businessId,
      actorUserId,
      orderId,
      reason,
    );
    await this.customerRewardsProgrammeService.cancelReservedEntitlementsForOrderInTransaction(
      tx,
      businessId,
      actorUserId,
      orderId,
      reason,
    );

    await tx.order.update({
      where: { id: orderId },
      data: {
        status: OrderStatus.CANCELLED,
        isHeld: false,
        heldAt: null,
        heldByUserId: null,
        holdReason: null,
      },
    });

  }

  async closeLinkedReservationNoSale(
    businessId: string, outletId: string, orderId: string, actorUserId: string,
    dto: { reservationId: string; sourceTableId: string; reservationVersion: string; reason: string },
  ) {
    const version = Date.parse(dto?.reservationVersion);
    if (!actorUserId || !outletId || !dto?.reservationId || !dto.sourceTableId || !Number.isFinite(version) || dto.reason !== 'GUEST_LEFT_WITHOUT_ORDER') {
      throw new BadRequestException('Confirm a valid no-sale departure.');
    }
    return this.prisma.$transaction(async (tx: Prisma.TransactionClient) => {
      // Same table -> dispatch -> order lock order as empty-entry abandonment.
      await this.acquireTableOperationalLocks(tx, businessId, [dto.sourceTableId]);
      await this.acquireTransactionLock(tx, `orders:production-dispatch:${businessId}:${orderId}`);
      await tx.$queryRaw(Prisma.sql`SELECT "id" FROM "Order" WHERE "id" = ${orderId} AND "businessId" = ${businessId} FOR UPDATE`);
      const order = await tx.order.findFirst({ where: { id: orderId, businessId, tableId: dto.sourceTableId,
        businessDay: { outletId, status: BusinessDayStatus.OPEN } }, include: { taxInvoice: { select: { id: true } } } });
      if (!order) throw new NotFoundException('Open-day order not found for the selected table and outlet.');
      this.assertOrderIsEditableBeforeFinalInvoice(order);
      if (order.status !== OrderStatus.OPEN || order.orderOrigin !== 'POS' || order.isHeld || order.fulfillmentType || order.takeawayIntakeStartedAt ||
          Number(order.discountAmount) !== 0 || Number(order.discountPercent) !== 0 ||
          (order.assignedAttendantUserId && order.assignedAttendantUserId !== actorUserId)) {
        throw new ConflictException('Only an unused original seating draft handled by the assigned attendant (if any) can be closed without sale.');
      }
      await tx.$queryRaw(Prisma.sql`SELECT "id" FROM "RestaurantTable" WHERE "id" = ${dto.sourceTableId} AND "businessId" = ${businessId} AND "outletId" = ${outletId} FOR UPDATE`);
      const table = await tx.restaurantTable.findFirst({ where: { id: dto.sourceTableId, businessId, outletId, areaId: { not: null } } });
      const reservation = await tx.tableReservation.findFirst({ where: { id: dto.reservationId, businessId, tableId: dto.sourceTableId, table: { outletId } } });
      if (!table || String(table.status).toUpperCase() !== 'OCCUPIED' || !reservation || reservation.status !== 'SEATED' ||
          !reservation.seatedAt || reservation.seatedAt.getTime() > Date.now() || reservation.updatedAt.getTime() !== version) {
        throw new ConflictException('Reservation or table changed. Refresh history before closing.');
      }
      const logs = await tx.orderLifecycleLog.findMany({ where: { businessId, orderId }, select: { action: true, metadata: true }, take: 3 });
      const seating = logs.find(log => log.action === 'RESERVATION_SEATED_WITH_ORDER');
      const data = seating?.metadata;
      if (logs.length !== 2 || logs.filter(log => log.action === 'ORDER_CREATED').length !== 1 || !data || typeof data !== 'object' || Array.isArray(data) ||
          data.reservationId !== dto.reservationId || data.tableId !== dto.sourceTableId || data.outletId !== outletId || data.seatedAt !== reservation.seatedAt.toISOString()) {
        throw new ConflictException('Only the original, unused seating order is eligible. Order history changed.');
      }
      // Fail closed for ANY prior item, print, stock or reward history, including cancelled rows.
      const checks = await Promise.all([
        tx.orderItem.count({ where: { businessId, orderId } }),
        tx.productionTicket.count({ where: { businessId, orderId } }),
        tx.paymentReceipt.count({ where: { businessId, orderId } }),
        tx.printableDocument.count({ where: { businessId, orderId } }),
        tx.billPrintLog.count({ where: { orderId } }),
        tx.inventoryStockReservation.count({ where: { businessId, orderId } }),
        tx.customerLoyaltyRedemption.count({ where: { businessId, orderId } }),
        tx.customerRewardEntitlement.count({ where: { businessId, reservedOrderId: orderId } }),
        tx.orderLifecycleLog.count({ where: { businessId, orderId: { not: orderId }, metadata: { path: ['reservationId'], equals: dto.reservationId } } }),
        tx.orderLifecycleLog.count({ where: { businessId, orderId: { not: orderId }, createdAt: { gte: reservation.seatedAt }, OR: [{ fromTableId: table.id }, { toTableId: table.id }] } }),
        tx.order.count({ where: { businessId, tableId: table.id, id: { not: orderId }, OR: [
          { status: { in: [OrderStatus.OPEN, OrderStatus.SENT_TO_KITCHEN, OrderStatus.BILLED, OrderStatus.SETTLED] } },
          { createdAt: { gte: reservation.seatedAt } }, { updatedAt: { gte: reservation.seatedAt } }] } }),
        tx.tableReservation.count({ where: { businessId, tableId: table.id, id: { not: reservation.id }, status: { in: ['RESERVED','SEATED'] } } }),
      ]);
      if (order.taxInvoice || checks.some(count => count > 0)) throw new ConflictException('Order or table has activity. Use the normal POS resolution workflow.');
      await this.cancelUnusedOrderDraftInTransaction(tx, businessId, orderId, actorUserId, 'Guests departed without ordering.');
      const completedAt = new Date();
      const closed = await tx.tableReservation.updateMany({ where: { id: reservation.id, businessId, tableId: table.id,
        status: 'SEATED', seatedAt: reservation.seatedAt, updatedAt: reservation.updatedAt }, data: { status: 'COMPLETED', completedAt } });
      if (closed.count !== 1) throw new ConflictException('Reservation changed. Refresh and retry.');
      await tx.orderLifecycleLog.create({ data: { businessId, orderId, action: 'RESERVATION_NO_SALE_DEPARTURE', fromTableId: table.id,
        performedByUserId: actorUserId, reason: 'Guests departed without ordering.', metadata: { reservationId: reservation.id, outletId, reason: dto.reason } } });
      await tx.platformAuditLog.create({ data: { actorUserId, targetBusinessId: businessId, action: 'TABLE_RESERVATION_NO_SALE', entityType: 'TableReservation', entityId: reservation.id,
        description: 'Seated guests departed without an order.', beforeState: { tableId: table.id, status: 'SEATED' }, afterState: { tableId: table.id, status: 'COMPLETED', outcome: 'NO_SALE' }, metadata: { outletId, reservationId: reservation.id, orderId, reason: dto.reason } } });
      await this.refreshTableStateAfterOrderLifecycle(tx, businessId, table.id);
      const released = await tx.restaurantTable.findFirst({ where: { id: table.id, businessId, outletId }, select: { status: true } });
      if (!released || String(released.status).toUpperCase() !== 'FREE') throw new ConflictException('Table cannot be released. No-sale departure was not committed.');
      return { id: reservation.id, orderId, status: 'COMPLETED', completedAt, lifecycleOutcome: 'NO_SALE_DEPARTURE' };
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable }).catch((error: unknown) => {
      // Serializable conflicts abort the transaction; do not retry or mask other failures.
      if (error instanceof Prisma.PrismaClientKnownRequestError &&
          (error.code === 'P2034' || (error.code === 'P2010' && error.meta?.code === '40001'))) {
        throw new ConflictException('Reservation or order changed concurrently. Refresh POS and review the current state before trying again.');
      }
      throw error;
    });
  }

  async abandonEmptyOrderEntrySession(
    businessId: string,
    orderId: string,
    actorUserId: string,
  ) {
    await this.prisma.$transaction(
      async (tx: Prisma.TransactionClient) => {
        const orderReference = await tx.order.findFirst({ where: { id: orderId, businessId }, select: { tableId: true } });
        const linkedSeating = await tx.orderLifecycleLog.findFirst({
          where: { businessId, orderId, action: 'RESERVATION_SEATED_WITH_ORDER' }, select: { id: true },
        });
        if (linkedSeating && orderReference?.tableId) {
          await this.acquireTableOperationalLocks(tx, businessId, [orderReference.tableId]);
        }
        await this.acquireTransactionLock(tx, `orders:production-dispatch:${businessId}:${orderId}`);
        await tx.$queryRaw(
          Prisma.sql`
            SELECT "id"
            FROM "Order"
            WHERE "id" = ${orderId}
              AND "businessId" = ${businessId}
            FOR UPDATE
          `,
        );

        const order = await tx.order.findFirst({
          where: {
            id: orderId,
            businessId,
          },
          include: {
            taxInvoice: {
              select: { id: true },
            },
          },
        });
        if (!order) {
          throw new NotFoundException('Order not found');
        }

        if (order.tableId !== orderReference?.tableId) throw new ConflictException('Order table changed. Refresh and retry.');
        this.assertOrderIsEditableBeforeFinalInvoice(order);
        if (order.status !== OrderStatus.OPEN) {
          throw new BadRequestException({
            code: 'ORDER_EMPTY_ENTRY_ABANDON_NOT_ALLOWED',
            message: 'Only an open empty entry session can be abandoned from POS.',
            orderStatus: order.status,
          });
        }

        if (!order.tableId && order.takeawayIntakeStartedAt) {
          throw new BadRequestException({
            code: 'TAKEAWAY_INTAKE_REQUIRES_EXPLICIT_DISCARD',
            message:
              'Saved Take-away / Delivery intake stays in the queue until it is explicitly discarded.',
            orderStatus: order.status,
          });
        }

        const [activeItemCount, productionTicketCount, paymentReceiptCount] =
          await Promise.all([
            tx.orderItem.count({
              where: {
                businessId,
                orderId,
                status: { not: OrderItemStatus.CANCELLED },
                quantity: { gt: 0 },
              },
            }),
            tx.productionTicket.count({
              where: {
                businessId,
                orderId,
              },
            }),
            tx.paymentReceipt.count({
              where: {
                businessId,
                orderId,
              },
            }),
          ]);

        if (
          order.taxInvoice ||
          activeItemCount > 0 ||
          productionTicketCount > 0 ||
          paymentReceiptCount > 0
        ) {
          throw new BadRequestException({
            code: 'ORDER_EMPTY_ENTRY_ABANDON_BLOCKED',
            message:
              'This session is no longer empty. Return to the order and complete the active work before leaving.',
            orderStatus: order.status,
            activeItemCount,
            productionTicketCount,
            paymentReceiptCount,
          });
        }

        // Restore only the exact reservation seated by this empty order. Never infer
        // a relationship from the table alone or modify another guest's reservation.
        const seating = await tx.orderLifecycleLog.findFirst({
          where: { businessId, orderId, action: 'RESERVATION_SEATED_WITH_ORDER' },
          orderBy: { createdAt: 'desc' }, select: { metadata: true },
        });
        if (seating) {
          const data = seating.metadata;
          // Only an originally unused seating order can be restored. A previously
          // moved (placed) session must never revert a reservation to its old table.
          if (!data || typeof data !== 'object' || Array.isArray(data) ||
              typeof data.reservationId !== 'string' || typeof data.seatedAt !== 'string' ||
              data.tableId !== order.tableId || !order.tableId || !Number.isFinite(Date.parse(data.seatedAt))) {
            throw new ConflictException('Reservation seating context changed. Refresh before closing this order.');
          }
          const competing = await tx.tableReservation.count({ where: { businessId, tableId: order.tableId,
            status: { in: ['RESERVED', 'SEATED'] }, id: { not: data.reservationId } } });
          if (competing) throw new ConflictException('Another reservation exists for this table. Resolve it before closing the order.');
          const otherOrder = await tx.order.findFirst({ where: { businessId, tableId: order.tableId,
            id: { not: orderId }, businessDay: { status: BusinessDayStatus.OPEN },
            status: { in: [OrderStatus.OPEN, OrderStatus.SENT_TO_KITCHEN, OrderStatus.BILLED, OrderStatus.SETTLED] } }, select: { id: true } });
          if (otherOrder) throw new ConflictException('Another active order exists on this table. Review it before restoring the reservation.');
          const restored = await tx.tableReservation.updateMany({
            where: { id: data.reservationId, businessId, tableId: order.tableId, status: 'SEATED', seatedAt: new Date(data.seatedAt) },
            data: { status: 'RESERVED', seatedAt: null },
          });
          if (restored.count !== 1) throw new ConflictException('Reservation is no longer in the confirmed seating state. Refresh and review.');
          await tx.orderLifecycleLog.create({ data: {
            businessId, orderId, action: 'RESERVATION_RESTORED_AFTER_EMPTY_ENTRY',
            fromTableId: order.tableId, performedByUserId: actorUserId || null,
            reason: 'Unused confirmed seating order abandoned before production or billing.',
            metadata: { reservationId: data.reservationId, seatedAt: data.seatedAt, restoredStatus: 'RESERVED' },
          } });
        }
        await this.cancelUnusedOrderDraftInTransaction(tx, businessId, orderId, actorUserId,
          'Empty POS entry session abandoned before production or billing.');

        await tx.orderLifecycleLog.create({
          data: {
            businessId,
            orderId,
            action: 'EMPTY_ENTRY_ABANDONED',
            reason: 'Operator left an empty POS order-entry session.',
            performedByUserId: actorUserId || null,
            metadata: {
              source: 'POS',
              lifecycle: 'EMPTY_ENTRY',
              productionStarted: false,
              financialSideEffectCreated: false,
              tableReleased: Boolean(order.tableId),
              businessDayId: order.businessDayId,
            },
          },
        });

        await this.refreshTableStateAfterOrderLifecycle(
          tx,
          businessId,
          order.tableId,
        );
      },
      {
        isolationLevel: Prisma.TransactionIsolationLevel.Serializable,
      },
    );

    const refreshedOrder = await this.getOrderById(businessId, orderId);
    return {
      ...refreshedOrder,
      lifecycleOutcome: 'EMPTY_ENTRY_ABANDONED',
    };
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
      throw new ForbiddenException('You are not allowed to cancel placed items');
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
  private normalizeVoidItems(dto: { items?: unknown }) {
    const rawItems = Array.isArray(dto.items) ? dto.items : [];
    const aggregated = new Map<
      string,
      {
        orderItemId: string;
        quantity: number;
        segment: 'CHARGEABLE' | 'TREATED';
      }
    >();

    for (const raw of rawItems) {
      const record =
        raw && typeof raw === 'object'
          ? (raw as Record<string, unknown>)
          : {};
      const orderItemId = String(
        record.orderItemId || record.itemId || '',
      ).trim();
      const quantity = Math.floor(Number(record.quantity || 0));
      const rawSegment = String(record.segment || 'CHARGEABLE')
        .trim()
        .toUpperCase();
      const segment =
        rawSegment === 'TREATED' ? 'TREATED' : 'CHARGEABLE';

      if (
        !orderItemId ||
        !Number.isFinite(quantity) ||
        quantity <= 0
      ) {
        continue;
      }

      const key = `${orderItemId}::${segment}`;
      const previous = aggregated.get(key);

      aggregated.set(key, {
        orderItemId,
        segment,
        quantity: (previous?.quantity || 0) + quantity,
      });
    }

    const normalized = [...aggregated.values()];

    if (normalized.length === 0) {
      throw new BadRequestException(
        'Select at least one item to cancel',
      );
    }

    return normalized;
  }
  // Explicit server-side scope; the generic restaurant void endpoint never receives it.
  async cancelAccommodationPlacedRoomFoodOrder(
    businessId: string, actor: OrderFohActorInput, selectedOutletId: string,
    propertyId: string, unitId: string, orderId: string, dto: CancelAccommodationPlacedRoomFoodDto,
  ) {
    if ((dto.confirmUnprepared === true) === (dto.confirmPrepared === true) || !/^[a-zA-Z0-9_-]{12,100}$/.test(dto.requestId)) {
      throw new BadRequestException('Confirm exactly one preparation disposition and provide a cancellation request ID.');
    }
    const result = await this.voidPlacedOrderItemsBulk(
      businessId, orderId, actor.userId, String(actor.role || ''),
      { reason: dto.reason, requestId: dto.requestId, items: dto.expectedItems.map(item => ({
        orderItemId: item.id, quantity: item.quantity, segment: 'CHARGEABLE',
      })) }, selectedOutletId, { propertyId, unitId, dto },
    );
    return { status: 'CANCELLED', cancellationNotices: result.cancellationNotices };
  }

  private async lockRoomCancellationScope(
    tx: Prisma.TransactionClient, businessId: string, orderId: string,
    userId: string, userRole: string, selectedOutletId: string,
    scope: { propertyId: string; unitId: string; dto: CancelAccommodationPlacedRoomFoodDto },
  ) {
    // Same dispatch -> room lock order as the existing draft operations.
    await this.acquireTransactionLock(tx, `orders:production-dispatch:${businessId}:${orderId}`);
    const context = await this.roomFoodContext(tx, businessId, scope.propertyId, scope.unitId, true);
    if (context.outlet.id !== selectedOutletId) throw new ForbiddenException('Hotel outlet changed. Refresh before cancellation.');
    const actor = await this.resolveFohActor(tx, businessId, { userId, role: userRole });
    await this.staffPermissionService.require({ userId: actor.id, role: actor.role, businessId }, 'pos.item.void', businessId, selectedOutletId);
    if (scope.dto.confirmPrepared === true && !['OWNER', 'MANAGER'].includes(String(actor.role).toUpperCase())) {
      throw new ForbiddenException('Current Owner or Manager approval is required for a prepared room order correction.');
    }
    const [businessModule, outletModule, link, stays] = await Promise.all([
      tx.businessModuleSetting.findUnique({ where: { businessId_moduleKey: { businessId, moduleKey: PlatformModuleKey.HOTEL_ROOMS } } }),
      tx.outletModuleSetting.findUnique({ where: { outletId_moduleKey: { outletId: selectedOutletId, moduleKey: PlatformModuleKey.HOTEL_ROOMS } } }),
      tx.accommodationRoomPosOrder.findFirst({ where: { businessId, orderId, propertyId: scope.propertyId, unitId: scope.unitId, outletId: selectedOutletId } }),
      tx.accommodationReservation.findMany({ where: { businessId, propertyId: scope.propertyId, unitId: scope.unitId, status: 'CHECKED_IN' }, select: { id: true }, take: 2 }),
    ]);
    if (!businessModule?.isEnabled || !outletModule?.isEnabled || outletModule.businessId !== businessId) {
      throw new ForbiddenException('Accommodation is not enabled for this outlet.');
    }
    if (!link || link.reservationId !== scope.dto.expectedReservationId || stays.length !== 1 || stays[0].id !== link.reservationId) {
      throw new ConflictException('The order does not belong to the current checked-in guest.');
    }
    const ticketRefs = await tx.productionTicket.findMany({ where: { businessId, orderId }, select: { id: true }, orderBy: { id: 'asc' } });
    for (const ticket of ticketRefs) {
      await this.acquireTransactionLock(tx, `production-ticket:lifecycle:${businessId}:${ticket.id}`);
    }
    // Row locks also detect a concurrent production update under Serializable.
    await tx.$queryRaw(Prisma.sql`SELECT "id" FROM "ProductionTicket" WHERE "businessId" = ${businessId} AND "orderId" = ${orderId} ORDER BY "id" FOR UPDATE`);
    await tx.$queryRaw(Prisma.sql`SELECT i."id" FROM "ProductionTicketItem" i JOIN "ProductionTicket" t ON t."id" = i."productionTicketId" WHERE t."businessId" = ${businessId} AND t."orderId" = ${orderId} ORDER BY i."id" FOR UPDATE OF i`);
  }

  private async assertRoomCancellation(
    tx: Prisma.TransactionClient, businessId: string, orderId: string,
    selectedOutletId: string, dto: CancelAccommodationPlacedRoomFoodDto,
  ) {
    const prepared = dto.confirmPrepared === true;
    const order = await tx.order.findFirst({ where: { id: orderId, businessId, orderOrigin: 'ROOM_SERVICE' }, include: { items: true, taxInvoice: true, productionTickets: { include: { items: true } } } });
    if (!order || order.businessDayId || order.tableId || order.taxInvoice || order.status !== OrderStatus.SENT_TO_KITCHEN) {
      throw new ConflictException('Only an unpaid, dispatched hotel order without a restaurant Business Day can use this cancellation.');
    }
    const expected = new Map(dto.expectedItems.map(item => [item.id, item]));
    if (order.updatedAt.toISOString() !== dto.expectedUpdatedAt || expected.size !== dto.expectedItems.length || order.items.length !== expected.size || !order.items.length || order.items.some(item => {
      const previous = expected.get(item.id);
      return item.status !== OrderItemStatus.SENT || !previous || item.quantity !== previous.quantity || item.updatedAt.toISOString() !== previous.updatedAt;
    })) throw new ConflictException('Order contents changed. Refresh and review before cancelling.');
    if (prepared) {
      // First prepared correction supports only completely prepared orders. No
      // mixed, partial, ambiguous, billing-only or previously corrected lines.
      if (!order.productionTickets.length || order.productionTickets.some(ticket =>
        ticket.status !== ProductionTicketStatus.COMPLETED || !ticket.completedAt ||
        ticket.cancelledAt || ticket.cancelReason || !ticket.items.length ||
        ticket.items.some(item => item.status !== ProductionTicketItemStatus.COMPLETED || !item.completedAt ||
          item.cancelRequestedAt || item.frontDeskResolvedAt || !expected.has(item.orderItemId)))) {
        throw new ConflictException('Every original production ticket and item must be completed without cancellation history. Mixed preparation requires review.');
      }
      const preparedQuantities = new Map<string, number>();
      for (const ticket of order.productionTickets) for (const item of ticket.items) {
        if (!Number.isSafeInteger(item.quantity) || item.quantity <= 0) throw new ConflictException('Invalid production quantity.');
        preparedQuantities.set(item.orderItemId, (preparedQuantities.get(item.orderItemId) || 0) + item.quantity);
      }
      if (order.items.some(item => preparedQuantities.get(item.id) !== item.quantity)) {
        throw new ConflictException('Prepared quantities do not match every ordered line. Review the original tickets.');
      }
    } else {
      if (order.productionTickets.some(ticket =>
        ![ProductionTicketStatus.PENDING, ProductionTicketStatus.PRINTED].some(status => status === ticket.status) ||
        ticket.startedAt || ticket.completedAt || ticket.cancelledAt || ticket.cancelReason || !ticket.items.length ||
        ticket.items.some(item => item.status !== ProductionTicketItemStatus.PENDING || item.startedAt || item.completedAt || item.cancelRequestedAt || item.frontDeskResolvedAt || !expected.has(item.orderItemId)))) {
        throw new ConflictException('Production has started or has cancellation history. Prepared or served room orders require the governed correction workflow.');
      }
    }
    const ticketIds = order.productionTickets.map(ticket => ticket.id);
    if (ticketIds.length) {
      const pendingPrint = await tx.printJob.findFirst({ where: { businessId, sourceType: 'PRODUCTION_TICKET', sourceId: { in: ticketIds }, OR: [ { outletId: { not: selectedOutletId } }, { status: { notIn: ['PRINTED', 'CANCELLED'] } } ] }, select: { id: true } });
      if (pendingPrint) throw new ConflictException('Resolve the original production print jobs before cancellation.');
    }
    const [paymentCount, servedCount, folioCount, reservations] = await Promise.all([
      tx.paymentReceipt.count({ where: { businessId, orderId } }),
      tx.orderLifecycleLog.count({ where: { businessId, orderId, action: { in: ['TABLE_ITEM_SERVED', 'TABLE_ITEM_SERVICE_REVERSED', 'TABLE_ITEM_SERVICE_CANCELLED'] } } }),
      tx.accommodationGuestEntry.count({ where: { businessId, requestKey: `ROOM_POS:${orderId}` } }),
      tx.inventoryStockReservation.findMany({ where: { businessId, orderId }, select: { orderItemId: true, status: true, locationId: true, consumedMovementId: true, quantity: true, inventoryItemId: true, unitId: true, location: { select: { businessId: true, outletId: true, scope: true } } } }),
    ]);
    if (paymentCount || servedCount || folioCount || reservations.some(r => r.status === InventoryReservationStatus.CONSUMED || r.consumedMovementId || (r.status === InventoryReservationStatus.DRAFT && (!r.locationId || !expected.has(r.orderItemId))))) {
      throw new ConflictException('Payment, serving, folio or stock evidence requires review. No cancellation was applied.');
    }
    if (prepared) {
      // Do not infer that ingredients were consumed from ticket status alone.
      // Operator confirmation is required; reservations must be complete and live.
      if (reservations.some(r => r.status !== InventoryReservationStatus.DRAFT ||
        r.quantity.lte('0.000001') || !r.location || r.location.businessId !== businessId ||
        r.location.outletId !== selectedOutletId || r.location.scope !== 'OUTLET' || !r.unitId) ||
        order.items.some(item => !reservations.some(r => r.orderItemId === item.id))) {
        throw new ConflictException('Prepared correction requires active, positive, authorized inventory reservations for every item, with no previous stock correction.');
      }
      const [businessInventory, outletInventory, previousConsumption] = await Promise.all([
        tx.businessModuleSetting.findUnique({ where: { businessId_moduleKey: { businessId, moduleKey: PlatformModuleKey.INVENTORY } } }),
        tx.outletModuleSetting.findUnique({ where: { outletId_moduleKey: { outletId: selectedOutletId, moduleKey: PlatformModuleKey.INVENTORY } } }),
        tx.inventoryStockMovement.count({ where: { businessId, referenceId: orderId, movementKind: 'CONSUMPTION' } }),
      ]);
      if (!businessInventory?.isEnabled || !outletInventory?.isEnabled || outletInventory.businessId !== businessId || previousConsumption) {
        throw new ConflictException('Inventory authorization or existing consumption requires review before prepared correction.');
      }
    }
    return reservations;
  }

  async voidPlacedOrderItemsBulk(
    businessId: string,
    orderId: string,
    userId: string,
    userRole: string,
    dto: VoidPlacedOrderItemsDto,
    selectedOutletId: string,
    roomScope?: { propertyId: string; unitId: string; dto: CancelAccommodationPlacedRoomFoodDto },
  ) {
    const cleanReason = String(dto.reason || '').trim();
    const cleanNote = String(dto.note || '').trim();
    const requestId = String(dto.requestId || '').trim();
    if (requestId && !/^[a-zA-Z0-9_-]{12,100}$/.test(requestId)) {
      throw new BadRequestException('Invalid cancellation request identifier.');
    }

    if (cleanReason.length < 3) {
      throw new BadRequestException(
        'Cancellation reason must be at least 3 characters',
      );
    }

    const cancellationSelections = this.normalizeVoidItems(dto);
    const settings = await this.assertVoidPermission(
      businessId,
      userId,
      userRole,
    );
    const now = new Date();

    const preflightOrder = await this.prisma.order.findFirst({
      where: {
        id: orderId,
        businessId,
      },
      include: {
        taxInvoice: true,
        businessDay: { select: { businessId: true, outletId: true } },
      },
    });

    if (!preflightOrder) {
      throw new NotFoundException('Order not found');
    }

    if (roomScope ? preflightOrder.orderOrigin !== 'ROOM_SERVICE' : (!preflightOrder.businessDay || preflightOrder.businessDay.businessId !== businessId || preflightOrder.businessDay.outletId !== selectedOutletId || preflightOrder.orderOrigin !== 'POS')) {
      throw new ForbiddenException('Cancellation requires the active authorized POS outlet.');
    }

    if (
      preflightOrder.status === OrderStatus.BILLED ||
      preflightOrder.status === OrderStatus.SETTLED ||
      preflightOrder.status === OrderStatus.COMPLETED ||
      preflightOrder.status === OrderStatus.CANCELLED ||
      preflightOrder.taxInvoice
    ) {
      throw new BadRequestException(
        'Placed items cannot be cancelled after final invoice. Use the controlled fiscal correction / return flow.',
      );
    }

    return this.prisma.$transaction(
      async (tx: Prisma.TransactionClient) => {
        if (roomScope) await this.lockRoomCancellationScope(tx, businessId, orderId, userId, userRole, selectedOutletId, roomScope);
        await tx.$queryRaw(
          Prisma.sql`
            SELECT "id"
            FROM "Order"
            WHERE "id" = ${orderId}
              AND "businessId" = ${businessId}
            FOR UPDATE
          `,
        );

        const lockedOrder = await tx.order.findFirst({
          where: {
            id: orderId,
            businessId,
          },
          include: {
            taxInvoice: true,
            businessDay: { select: { businessId: true, outletId: true } },
          },
        });

        if (!lockedOrder) {
          throw new NotFoundException('Order not found');
        }

        if (roomScope ? lockedOrder.orderOrigin !== 'ROOM_SERVICE' : (!lockedOrder.businessDay || lockedOrder.businessDay.outletId !== selectedOutletId || lockedOrder.businessDay.businessId !== businessId || lockedOrder.orderOrigin !== 'POS')) {
          throw new ForbiddenException('Order is not in the authorized active outlet.');
        }
        // A request is repeatable after network failure without cancelling more quantity.
        if (requestId && !roomScope) {
          const earlier = await tx.$queryRaw<Array<{ id: string }>>(Prisma.sql`
            SELECT "id" FROM "OrderLifecycleLog"
            WHERE "businessId" = ${businessId}
              AND "orderId" = ${orderId}
              AND "action" = 'ORDER_ITEMS_VOIDED'
              AND "metadata"->>'requestId' = ${requestId}
            LIMIT 1
          `);
          if (earlier.length) {
            return { ...(await this.getOrderById(businessId, orderId)), duplicate: true, cancellationNotices: [] };
          }
        }
        if (
          lockedOrder.status === OrderStatus.BILLED ||
          lockedOrder.status === OrderStatus.SETTLED ||
          lockedOrder.status === OrderStatus.COMPLETED ||
          lockedOrder.status === OrderStatus.CANCELLED ||
          lockedOrder.taxInvoice
        ) {
          throw new BadRequestException(
            'Placed items cannot be cancelled after final invoice. Use the controlled fiscal correction / return flow.',
          );
        }

        const roomReservations = roomScope ? await this.assertRoomCancellation(tx, businessId, orderId, selectedOutletId, roomScope.dto) : [];
        const preparedRoomCancellation = roomScope?.dto.confirmPrepared === true;
        if (preparedRoomCancellation && !['OWNER', 'MANAGER'].includes(userRole.toUpperCase())) {
          throw new ForbiddenException('Owner or Manager approval is required for a prepared room order correction.');
        }
        const liveCancellationPolicy = await tx.posOrderControlSetting.findUnique({
          where: { businessId },
          select: { requireApprovalForServedCancellation: true },
        });
        const servedApprovalRequired = liveCancellationPolicy?.requireApprovalForServedCancellation === true;

        const activeChargeTreatments =
          await loadActiveOrderItemChargeTreatments(
            tx,
            businessId,
            orderId,
          );

        const selectionsByItemId = new Map<
          string,
          {
            chargeableQuantity: number;
            treatedQuantity: number;
          }
        >();

        for (const requested of cancellationSelections) {
          const current =
            selectionsByItemId.get(requested.orderItemId) || {
              chargeableQuantity: 0,
              treatedQuantity: 0,
            };

          if (requested.segment === 'TREATED') {
            current.treatedQuantity += requested.quantity;
          } else {
            current.chargeableQuantity += requested.quantity;
          }

          selectionsByItemId.set(
            requested.orderItemId,
            current,
          );
        }

        const servedCancellationReservations: Array<{
          orderItemId: string;
          originalQuantity: number;
          servedQuantity: number;
          unservedQuantity: number;
        }> = [];
        const preparedRoomReservations: typeof servedCancellationReservations = [];
        const inventoryReservationReleases: Array<{
          orderItemId: string;
          voidQuantity: number;
          originalQuantity: number;
        }> = [];
        const cancelledAuditItems: Array<{
          orderItemId: string;
          quantity: number;
          originalQuantity: number;
          chargeableCancelledQuantity: number;
          treatedCancelledQuantity: number;
          treatment: string | null;
          treatedQuantityBefore: number;
          treatedQuantityAfter: number;
        }> = [];
        const cancellationNoticeItems: VoidCancellationNoticeItem[] =
          [];

        for (const [
          orderItemId,
          requested,
        ] of selectionsByItemId.entries()) {
          const orderItem = await tx.orderItem.findFirst({
            where: {
              id: orderItemId,
              orderId,
              businessId,
            },
            include: {
              menuItem: { include: { category: true } },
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
            throw new BadRequestException(
              'Pending items should be removed before Send Order, not cancelled as placed items.',
            );
          }

          if (orderItem.status === OrderItemStatus.CANCELLED) {
            throw new BadRequestException(
              'This item is already cancelled',
            );
          }

          const sentAt = this.getPlacedItemSentAt(orderItem);
          const ageMinutes = Math.floor(
            (now.getTime() - sentAt.getTime()) / 60000,
          );
          const bypassCancelTimeLimit = userRole === 'OWNER';

          if (
            !bypassCancelTimeLimit &&
            ageMinutes > settings.voidTimeLimitMinutes
          ) {
            throw new ForbiddenException(
              `Cancellation time limit exceeded for one or more items. Limit: ${settings.voidTimeLimitMinutes} minute(s)`,
            );
          }

          const treatment =
            activeChargeTreatments.get(orderItem.id);
          const treatedQuantityBefore = treatment
            ? Math.min(
                orderItem.quantity,
                Math.max(
                  0,
                  Math.floor(
                    Number(
                      treatment.treatedQuantity ??
                        treatment.originalQuantity ??
                        orderItem.quantity,
                    ),
                  ),
                ),
              )
            : 0;
          const chargeableQuantityBefore = Math.max(
            orderItem.quantity - treatedQuantityBefore,
            0,
          );

          if (
            requested.chargeableQuantity >
            chargeableQuantityBefore
          ) {
            throw new BadRequestException({
              code: 'ORDER_ITEM_CANCEL_CHARGEABLE_QTY_EXCEEDED',
              message:
                treatment
                  ? `Only ${chargeableQuantityBefore} chargeable unit(s) remain on this treated item. Cancel the NC / Complimentary quantity from its separate section.`
                  : `Only ${chargeableQuantityBefore} unit(s) are available to cancel.`,
              orderItemId: orderItem.id,
              availableQuantity: chargeableQuantityBefore,
            });
          }

          if (requested.treatedQuantity > treatedQuantityBefore) {
            throw new BadRequestException({
              code: 'ORDER_ITEM_CANCEL_TREATED_QTY_EXCEEDED',
              message:
                treatedQuantityBefore > 0
                  ? `Only ${treatedQuantityBefore} NC / Complimentary unit(s) remain to cancel.`
                  : 'This item has no active NC / Complimentary quantity to cancel.',
              orderItemId: orderItem.id,
              availableQuantity: treatedQuantityBefore,
            });
          }

          const cancelQuantity =
            requested.chargeableQuantity +
            requested.treatedQuantity;

          if (
            cancelQuantity <= 0 ||
            cancelQuantity > orderItem.quantity
          ) {
            throw new BadRequestException(
              'Cancel quantity must be greater than 0 and cannot exceed the active item quantity.',
            );
          }

          const remainingQuantity =
            orderItem.quantity - cancelQuantity;
          // Coordinate with Table Service updates, which lock the ticket item row.
          await tx.$queryRaw<Array<{ id: string }>>(Prisma.sql`
            SELECT "id" FROM "ProductionTicketItem"
            WHERE "orderItemId" = ${orderItem.id}
            ORDER BY "id" FOR UPDATE
          `);
          // A commercially cancelled served dish remains an immutable historical
          // service event. A distinct cancellation adjustment removes only its
          // active quantity; it does not masquerade as an accidental Undo Served.
          const servingTicketItemIds = new Set(orderItem.productionTicketItems.map((item) => item.id));
          let servedCancellationQuantity = 0;
          if (servingTicketItemIds.size > 0) {
            const servingEvents = await tx.orderLifecycleLog.findMany({
              where: { businessId, orderId, action: { in: [
                'TABLE_ITEM_SERVED', 'TABLE_ITEM_SERVICE_REVERSED', 'TABLE_ITEM_SERVICE_CANCELLED',
              ] } },
              select: { action: true, metadata: true, createdAt: true },
              orderBy: { createdAt: 'asc' },
            });
            const servedByTicket = new Map<string, number>();
            for (const event of servingEvents) {
              const meta = event.metadata;
              if (!meta || typeof meta !== 'object' || Array.isArray(meta)) continue;
              const record = meta as Record<string, unknown>;
              const ticketItemId = String(record.productionTicketItemId || '');
              if (!servingTicketItemIds.has(ticketItemId)) continue;
              const quantityValue = Number(record.quantity);
              if (!Number.isSafeInteger(quantityValue) || quantityValue <= 0) continue;
              const direction = event.action === 'TABLE_ITEM_SERVED' ? 1 : -1;
              servedByTicket.set(ticketItemId, (servedByTicket.get(ticketItemId) || 0) + direction * quantityValue);
            }
            const alreadyServedQuantity = Array.from(servedByTicket.values()).reduce((a, b) => a + b, 0);
            if (alreadyServedQuantity < 0 || alreadyServedQuantity > orderItem.quantity) {
              throw new ConflictException('Serving audit quantity needs review before cancellation.');
            }
            servedCancellationQuantity = Math.max(0, alreadyServedQuantity - remainingQuantity);
            if (servedCancellationQuantity > 0) {
              if (servedApprovalRequired && !['OWNER', 'MANAGER'].includes(userRole.toUpperCase())) {
                throw new ForbiddenException({ code: 'SERVED_CANCELLATION_MANAGER_REQUIRED', message: 'This outlet requires Manager or Owner approval to cancel an already-served item.' });
              }
              let toCancelFromServed = servedCancellationQuantity;
              for (const item of [...orderItem.productionTicketItems].reverse()) {
                const availableServed = Math.max(0, servedByTicket.get(item.id) || 0);
                const affected = Math.min(availableServed, toCancelFromServed);
                if (!affected) continue;
                await tx.orderLifecycleLog.create({
                  data: {
                    businessId, orderId, action: 'TABLE_ITEM_SERVICE_CANCELLED',
                    performedByUserId: userId, reason: cleanReason,
                    metadata: { productionTicketItemId: item.id, quantity: affected,
                      originalTicketId: item.productionTicketId,
                      originalTicketNumber: item.productionTicket.ticketNumber,
                      outletId: selectedOutletId, requestId: requestId || null,
                      note: cleanNote || null, commercialCancellation: true },
                  },
                });
                toCancelFromServed -= affected;
                if (!toCancelFromServed) break;
              }
              if (toCancelFromServed !== 0) {
                throw new ConflictException('Unable to reconcile served quantities with original production tickets.');
              }
            }
          }
          const treatedQuantityAfter = Math.max(
            treatedQuantityBefore -
              requested.treatedQuantity,
            0,
          );

          if (treatedQuantityAfter > remainingQuantity) {
            throw new BadRequestException({
              code: 'ORDER_ITEM_CANCEL_TREATMENT_REBASE_INVALID',
              message:
                'Cancellation would leave more NC / Complimentary quantity than active item quantity. Review the selected chargeable and treated quantities.',
              orderItemId: orderItem.id,
            });
          }

          const unitPrice = new Prisma.Decimal(
            orderItem.unitPrice,
          );
          const cancelTotal =
            unitPrice.mul(cancelQuantity);
          const cancelNote = [
            `CANCEL REASON: ${cleanReason}`,
            cleanNote ? `NOTE: ${cleanNote}` : '',
            `CANCEL_QTY: ${cancelQuantity}`,
            `CANCEL_CHARGEABLE_QTY: ${requested.chargeableQuantity}`,
            `CANCEL_TREATED_QTY: ${requested.treatedQuantity}`,
            `CANCELLED_BY: ${userId}`,
            `CANCELLED_AT: ${now.toISOString()}`,
            `SOURCE_ITEM: ${orderItem.id}`,
          ]
            .filter(Boolean)
            .join(' | ');

          if (preparedRoomCancellation) {
            // All lines and full quantities were validated above. Do not create
            // fictitious table serving events or release consumed ingredients.
            preparedRoomReservations.push({ orderItemId: orderItem.id, originalQuantity: orderItem.quantity,
              servedQuantity: orderItem.quantity, unservedQuantity: 0 });
          } else if (servedCancellationQuantity > 0) {
            servedCancellationReservations.push({
              orderItemId: orderItem.id, originalQuantity: orderItem.quantity,
              servedQuantity: servedCancellationQuantity,
              unservedQuantity: cancelQuantity - servedCancellationQuantity,
            });
          } else {
            inventoryReservationReleases.push({
              orderItemId: orderItem.id,
              voidQuantity: cancelQuantity,
              originalQuantity: orderItem.quantity,
            });
          }

          cancelledAuditItems.push({
            orderItemId: orderItem.id,
            quantity: cancelQuantity,
            originalQuantity: orderItem.quantity,
            chargeableCancelledQuantity:
              requested.chargeableQuantity,
            treatedCancelledQuantity:
              requested.treatedQuantity,
            treatment: treatment?.treatment ?? null,
            treatedQuantityBefore,
            treatedQuantityAfter,
          });

          if (
            treatment &&
            requested.treatedQuantity > 0
          ) {
            await tx.orderLifecycleLog.create({
              data: {
                businessId,
                orderId,
                action:
                  'ORDER_ITEM_CHARGE_TREATMENT_REBASED_AFTER_CANCELLATION',
                reason: cleanReason,
                performedByUserId: userId,
                metadata: {
                  source: 'POS_CANCEL',
                  treatment: treatment.treatment,
                  reasonCode: treatment.reasonCode,
                  originalTreatmentReason:
                    treatment.reason,
                  originalAppliedByUserId:
                    treatment.appliedByUserId,
                  originalAppliedAt:
                    treatment.appliedAt.toISOString(),
                  cancellation: {
                    reason: cleanReason,
                    note: cleanNote || null,
                    cancelledTreatedQuantity:
                      requested.treatedQuantity,
                    treatedQuantityBefore,
                    treatedQuantityAfter,
                  },
                  items: [
                    {
                      orderItemId: orderItem.id,
                      originalQuantity:
                        treatment.originalQuantity ??
                        orderItem.quantity,
                      originalUnitPrice:
                        treatment.originalUnitPrice ??
                        unitPrice.toFixed(2),
                      originalTotalPrice:
                        treatment.originalTotalPrice ??
                        unitPrice
                          .mul(
                            treatment.originalQuantity ??
                              orderItem.quantity,
                          )
                          .toDecimalPlaces(2)
                          .toFixed(2),
                      treatedQuantity:
                        treatedQuantityAfter,
                      treatedValue: unitPrice
                        .mul(treatedQuantityAfter)
                        .toDecimalPlaces(2)
                        .toFixed(2),
                    },
                  ],
                },
              },
            });
          }

          if (cancelQuantity >= orderItem.quantity) {
            await tx.orderItem.update({
              where: { id: orderItem.id },
              data: {
                status: OrderItemStatus.CANCELLED,
                note: cancelNote,
              },
            });

            cancellationNoticeItems.push(
              ...this.buildCancellationNoticeItemsFromOrderItem(
                orderItem,
                orderItem.id,
                cancelQuantity,
                cancelNote,
              ),
            );
          } else {
            await tx.orderItem.update({
              where: { id: orderItem.id },
              data: {
                quantity: remainingQuantity,
                totalPrice:
                  unitPrice.mul(remainingQuantity),
              },
            });

            const cancelledOrderItem =
              await tx.orderItem.create({
                data: {
                  businessId,
                  orderId,
                  menuItemId: orderItem.menuItemId,
                  customName: orderItem.customName,
                  customCategoryName:
                    orderItem.customCategoryName,
                  customDepartmentName:
                    orderItem.customDepartmentName,
                  customTicketType:
                    orderItem.customTicketType,
                  customReason: orderItem.customReason,
                  customCreatedByUserId:
                    orderItem.customCreatedByUserId,
                  quantity: cancelQuantity,
                  unitPrice: orderItem.unitPrice,
                  totalPrice: cancelTotal,
                  hsCodeSnapshot: orderItem.hsCodeSnapshot,
                  ...this.copyOrderItemVatSnapshot(
                    orderItem,
                  ),
                  note: cancelNote,
                  status: OrderItemStatus.CANCELLED,
                },
              });

            cancellationNoticeItems.push(
              ...this.buildCancellationNoticeItemsFromOrderItem(
                orderItem,
                cancelledOrderItem.id,
                cancelQuantity,
                cancelNote,
              ),
            );
          }
        }

        if (preparedRoomReservations.length > 0) {
          await consumeServedCancellationReservationsCanonical(
            tx, businessId, orderId, userId, requestId, preparedRoomReservations, 'ROOM_PREPARED', selectedOutletId,
          );
        }
        if (servedCancellationReservations.length > 0) {
          await consumeServedCancellationReservationsCanonical(
            tx, businessId, orderId, userId,
            requestId || `${orderId}-${now.getTime()}`,
            servedCancellationReservations,
          );
        }
        await this.releaseInventoryReservationsForVoidedItems(
          tx,
          businessId,
          orderId,
          inventoryReservationReleases,
        );

        const cancellationNotices = this.buildCancellationReceiptsForVoids(
          cancellationNoticeItems,
          now,
          cleanReason,
        );
        await this.reconcileOrderAfterVoid(
          tx,
          businessId,
          orderId,
          userId,
          cleanReason,
          now,
          Array.from(new Set(cancellationNoticeItems.map((item) => item.sourceTicket.id))),
        );

        await tx.orderLifecycleLog.create({
          data: {
            businessId,
            orderId,
            action: 'ORDER_ITEMS_VOIDED',
            reason: cleanReason,
            performedByUserId: userId,
            metadata: {
              source: roomScope ? 'ACCOMMODATION_ROOM_PORTAL' : 'POS',
              ...(roomScope ? { propertyId: roomScope.propertyId, unitId: roomScope.unitId, reservationId: roomScope.dto.expectedReservationId, confirmedUnprepared: !preparedRoomCancellation, confirmedPrepared: preparedRoomCancellation,
                ...(preparedRoomCancellation ? { preparedCancellationReservations: preparedRoomReservations.map(r => ({ orderItemId: r.orderItemId, preparedQuantity: r.originalQuantity })) } : {}) } : {}),
              requestId: requestId || null,
              servedCancellationReservations,
              displayAction: 'CANCEL_ITEMS',
              terminology: 'FRONT_DESK_CANCEL',
              note: cleanNote || null,
              items: cancelledAuditItems,
              originalTicketCancellationNotices: cancellationNotices.map((notice) => ({
                sourceTicketId: notice.sourceTicketId,
                ticketType: notice.ticketType,
                originalTicketNumber: notice.ticketNumber,
                previouslyPrepared: notice.previouslyPrepared,
                cancelledItems: notice.items.map((item) => ({ sourceOrderItemId: item.sourceOrderItemId, quantity: item.quantity })),
              })),
            },
          },
        });

        if (roomScope) {
          const [terminal, heldStock, activeTickets] = await Promise.all([
            tx.order.findFirst({ where: { id: orderId, businessId }, select: { status: true } }),
            tx.inventoryStockReservation.count({ where: { businessId, orderId, status: InventoryReservationStatus.DRAFT } }),
            tx.productionTicket.count({ where: { businessId, orderId, status: { not: ProductionTicketStatus.CANCELLED } } }),
          ]);
          if (terminal?.status !== OrderStatus.CANCELLED || heldStock || activeTickets) throw new ConflictException('Room cancellation did not reconcile all reservations and production tickets. No changes committed.');
          if (preparedRoomCancellation) {
            const consumed = await tx.inventoryStockReservation.findMany({ where: { businessId, orderId, status: InventoryReservationStatus.CONSUMED }, select: { orderItemId: true, inventoryItemId: true, locationId: true, unitId: true, quantity: true, consumedMovementId: true } });
            // Compare like units per original order line, ingredient and location;
            // never add unrelated quantities (e.g. kilograms and bottles).
            const aggregate = (rows: Array<{ orderItemId: string; inventoryItemId: string; locationId: string | null; unitId: string | null; quantity: Prisma.Decimal }>) => {
              const totals = new Map<string, Prisma.Decimal>();
              for (const row of rows) {
                const key = JSON.stringify([row.orderItemId, row.inventoryItemId, row.locationId, row.unitId]);
                totals.set(key, (totals.get(key) || new Prisma.Decimal(0)).plus(row.quantity));
              }
              return totals;
            };
            const before = aggregate(roomReservations);
            const after = aggregate(consumed.filter(r => r.consumedMovementId));
            if (!before.size || before.size !== after.size || Array.from(before).some(([key, quantity]) => quantity.lte(0) || !after.get(key)?.eq(quantity))) {
              throw new ConflictException('Prepared stock consumption does not reconcile. No changes committed.');
            }
            const posted = await tx.inventoryStockDocument.count({ where: { businessId, referenceId: orderId, referenceType: 'ROOM_PREPARED_CANCELLATION', outletId: selectedOutletId, status: 'POSTED', idempotencyKey: `ROOM_PREPARED_CANCEL:${orderId}:${requestId}` } });
            if (posted !== 1) throw new ConflictException('Prepared stock consumption document is missing. No changes committed.');
          }
        }
        const updatedOrder = await this.getOrderById(businessId, orderId);
        return { ...updatedOrder, cancellationNotices };
      },
      {
        isolationLevel: Prisma.TransactionIsolationLevel.Serializable,
        maxWait: 5000,
        timeout: 20000,
      },
    );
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
      throw new BadRequestException('Cancellation reason is required');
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
    this.assertOrderIsEditableBeforeFinalInvoice(orderItem.order);
    if (orderItem.status === OrderItemStatus.PENDING) {
      throw new BadRequestException('Pending items should be removed before Send Order, not cancelled as placed items.');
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
    await this.prisma.$transaction(async (tx: Prisma.TransactionClient) => {
      await this.lockOrderForItemCreation(tx, businessId, orderId);
      const orderItem = await tx.orderItem.findFirst({
        where: {
          id: orderItemId,
          orderId,
          businessId,
        },
        include: {
          order: { include: { taxInvoice: { select: { id: true } } } },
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
      this.assertOrderIsEditableBeforeFinalInvoice(orderItem.order);
      if (orderItem.status !== OrderItemStatus.PENDING) {
        throw new BadRequestException('Only pending/unplaced items can be edited');
      }
      if (quantity <= 0) {
        await tx.orderItem.delete({
          where: { id: orderItem.id },
        });
        await this.markOrderItemCreation(tx, orderId);
        return;
      }
      await tx.orderItem.update({
        where: { id: orderItem.id },
        data: {
          quantity,
          totalPrice: new Prisma.Decimal(orderItem.unitPrice).mul(quantity),
        },
      });
      await this.markOrderItemCreation(tx, orderId);
    }, { isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted });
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
    const recipeQuantity = inventoryQuantity(recipe.quantity);
    const wasteMultiplier = new Prisma.Decimal(1).plus(
      inventoryQuantity(recipe.wastePercent).div(100),
    );
    return inventoryQuantity(
      recipeQuantity.mul(orderQuantity).mul(wasteMultiplier),
    );
  }
  // INV_E2C_R3A_R2B_R1_ORDER_OUTLET_RESERVATION_CONTEXT
  private async reserveInventoryForOrderItems(
    tx: Prisma.TransactionClient,
    businessId: string,
    orderId: string,
    orderItems: Array<{ id: string; menuItemId: string; quantity: number }>,
    outletId: string | null | undefined,
    negativeStock?: { canUseNegativeStock: boolean; negativeStockRequested: boolean; actorUserId: string },
  ) {
    return reserveInventoryForOrderItemsCanonical(
      tx,
      businessId,
      orderId,
      orderItems,
      outletId,
      negativeStock,
    );
  }
  private async releaseInventoryReservations(
    tx: Prisma.TransactionClient,
    businessId: string,
    orderId: string,
  ) {
    return releaseInventoryReservationsCanonical(tx, businessId, orderId);
  }
  private async releaseInventoryReservationsForVoidedItems(
    tx: Prisma.TransactionClient,
    businessId: string,
    orderId: string,
    releases: Array<{
      orderItemId: string;
      voidQuantity: number;
      originalQuantity: number;
    }>,
  ) {
    return releaseInventoryReservationsForVoidedItemsCanonical(
      tx,
      businessId,
      orderId,
      releases,
    );
  }

  private isCancellationProductionNotice(ticket: { cancelReason?: string | null }) {
    return String(ticket.cancelReason || '').startsWith('CANCEL_NOTICE');
  }
  private buildCancellationNoticeItemsFromOrderItem(
    orderItem: {
      id: string;
      customName?: string | null;
      customCategoryName?: string | null;
      menuItem?: { name?: string | null; category?: { name?: string | null } | null } | null;
      productionTicketItems?: Array<{
        quantity: number;
        productionTicket?: {
          id: string;
          ticketNumber: number;
          departmentId: string;
          ticketType: ProductionTicketType;
          status: ProductionTicketStatus;
          cancelReason?: string | null;
        } | null;
      }>;
    },
    cancelledOrderItemId: string,
    quantity: number,
    voidNote: string,
  ): VoidCancellationNoticeItem[] {
    // Reuse ORIGINAL ticket identities. A void is not new kitchen production.
    let remaining = quantity;
    const notices: VoidCancellationNoticeItem[] = [];
    for (const ticketItem of orderItem.productionTicketItems || []) {
      const ticket = ticketItem.productionTicket;
      if (!ticket || this.isCancellationProductionNotice(ticket) || remaining <= 0) continue;
      const take = Math.min(remaining, Math.max(0, ticketItem.quantity));
      if (take <= 0) continue;
      notices.push({
        sourceOrderItemId: orderItem.id,
        cancelledOrderItemId,
        quantity: take,
        voidNote,
        name: orderItem.customName || orderItem.menuItem?.name || 'Item',
        category: orderItem.customCategoryName || orderItem.menuItem?.category?.name || '',
        sourceTicket: {
          id: ticket.id,
          ticketNumber: ticket.ticketNumber,
          departmentId: ticket.departmentId,
          ticketType: ticket.ticketType,
          status: ticket.status,
          cancelReason: ticket.cancelReason,
        },
      });
      remaining -= take;
    }
    return notices;
  }

  private buildCancellationReceiptsForVoids(
    noticeItems: VoidCancellationNoticeItem[],
    now: Date,
    reason: string,
  ) {
    const grouped = new Map<string, { sourceTicket: VoidCancellationNoticeItem['sourceTicket']; items: VoidCancellationNoticeItem[] }>();
    for (const item of noticeItems) {
      const groupedTicket = grouped.get(item.sourceTicket.id) || { sourceTicket: item.sourceTicket, items: [] };
      groupedTicket.items.push(item);
      grouped.set(item.sourceTicket.id, groupedTicket);
    }
    return Array.from(grouped.values()).map(({ sourceTicket, items }) => ({
      sourceTicketId: sourceTicket.id,
      ticketType: sourceTicket.ticketType,
      ticketNumber: sourceTicket.ticketNumber,
      createdAt: now.toISOString(),
      cancelReason: reason,
      previouslyPrepared: sourceTicket.status === ProductionTicketStatus.COMPLETED,
      items: items.map((item) => ({
        sourceOrderItemId: item.sourceOrderItemId,
        quantity: item.quantity,
        orderItem: { customName: item.name, customCategoryName: item.category },
      })),
    }));
  }

  private async reconcileProductionTicketsAfterVoid(
    tx: Prisma.TransactionClient,
    businessId: string,
    orderId: string,
    userId: string,
    reason: string,
    now: Date,
    affectedTicketIds: string[],
  ) {
    if (affectedTicketIds.length === 0) return;
    const tickets = await tx.productionTicket.findMany({
      where: { businessId, orderId, id: { in: affectedTicketIds } },
      include: { items: { include: { orderItem: true } } },
    });
    for (const ticket of tickets) {
      if (this.isCancellationProductionNotice(ticket) || ticket.status === ProductionTicketStatus.CANCELLED) continue;
      const activeTicketItemCount = ticket.items.filter((item) => item.orderItem.status !== OrderItemStatus.CANCELLED && item.orderItem.quantity > 0).length;
      const entireTicketVoided = activeTicketItemCount === 0;
      await tx.productionTicket.update({
        where: { id: ticket.id },
        data: {
          ...(entireTicketVoided ? { status: ProductionTicketStatus.CANCELLED } : {}),
          // Preserve original completedAt / completedByUserId for kitchen history.
          cancelledAt: now,
          cancelledByUserId: userId,
          cancelReason: [
            entireTicketVoided ? 'ALL_ITEMS_VOIDED' : 'PARTIAL_ITEM_VOIDED',
            `CANCELLATION_REASON: ${reason}`,
            `CANCELLED_BY: ${userId}`,
            `CANCELLED_AT: ${now.toISOString()}`,
          ].join(' | '),
        },
      });
    }
  }
  private async reconcileSettledTableOrderAfterProductionResolution(
    tx: Prisma.TransactionClient,
    businessId: string,
    orderId: string,
  ) {
    const order = await tx.order.findFirst({
      where: {
        id: orderId,
        businessId,
      },
      select: {
        id: true,
        tableId: true,
        status: true,
        productionTickets: {
          select: {
            status: true,
          },
        },
      },
    });

    if (
      !order ||
      !order.tableId ||
      order.status !== OrderStatus.SETTLED ||
      order.productionTickets.length === 0
    ) {
      return;
    }

    const productionResolved = order.productionTickets.every(
      (ticket) =>
        ticket.status === ProductionTicketStatus.COMPLETED ||
        ticket.status === ProductionTicketStatus.CANCELLED,
    );

    if (!productionResolved) {
      return;
    }

    // R26-P2: kitchen completion does NOT prove service, guest departure, or
    // table availability. Keep the settled order active for FOH clearance.
    await this.refreshTableStateAfterOrderLifecycle(tx, businessId, order.tableId);
  }

  private async refreshTableStateAfterOrderLifecycle(
    tx: Prisma.TransactionClient,
    businessId: string,
    tableId: string | null,
  ) {
    if (!tableId) return;
    const activeOperationalOrderCount = await tx.order.count({
      where: {
        businessId,
        tableId,
        businessDay: { status: BusinessDayStatus.OPEN },
        OR: [
          {
            status: OrderStatus.SENT_TO_KITCHEN,
          },
          {
            status: OrderStatus.BILLED,
          },
          {
            // Settled dine-in remains occupied until staff confirms clearance.
            status: OrderStatus.SETTLED,
          },
          {
            status: OrderStatus.OPEN,
            items: {
              some: {
                status: {
                  not: OrderItemStatus.CANCELLED,
                },
              },
            },
          },
        ],
      },
    });

    if (activeOperationalOrderCount > 0) {
      await tx.restaurantTable.update({
        where: { id: tableId },
        data: { status: 'Occupied' },
      });
      return;
    }

    const reservation = await tx.tableReservation.findFirst({
      where: {
        businessId,
        tableId,
        status: {
          in: ['RESERVED', 'SEATED'],
        },
      },
      orderBy: {
        updatedAt: 'desc',
      },
      select: {
        status: true,
      },
    });

    await tx.restaurantTable.update({
      where: { id: tableId },
      data: {
        status:
          reservation?.status === 'RESERVED'
            ? 'Reserved'
            : reservation?.status === 'SEATED'
              ? 'Occupied'
              : 'Free',
      },
    });
  }
  private async reconcileOrderAfterVoid(
    tx: Prisma.TransactionClient,
    businessId: string,
    orderId: string,
    userId: string,
    reason: string,
    now: Date,
    affectedTicketIds: string[] = [],
  ) {
    const order = await tx.order.findFirst({
      where: {
        id: orderId,
        businessId,
      },
      include: {
        taxInvoice: true,
      },
    });
    if (!order) throw new NotFoundException('Order not found after void');
    await this.reconcileProductionTicketsAfterVoid(
      tx,
      businessId,
      orderId,
      userId,
      reason,
      now,
      affectedTicketIds,
    );
    if (
      order.status === OrderStatus.BILLED ||
      order.status === OrderStatus.SETTLED ||
      order.status === OrderStatus.COMPLETED ||
      order.status === OrderStatus.CANCELLED ||
      order.taxInvoice
    ) {
      return;
    }
    const paymentCount = await tx.paymentReceipt.count({
      where: {
        businessId,
        orderId,
      },
    });
    if (paymentCount > 0) return;
    const activeItemCount = await tx.orderItem.count({
      where: {
        businessId,
        orderId,
        status: {
          not: OrderItemStatus.CANCELLED,
        },
      },
    });
    if (activeItemCount > 0) {
      await this.refreshTableStateAfterOrderLifecycle(
        tx,
        businessId,
        order.tableId,
      );
      return;
    }
    await this.releaseInventoryReservations(tx, businessId, orderId);
    await this.customerLoyaltyService.cancelReservedRedemptionsForOrderInTransaction(
      tx,
      businessId,
      userId,
      orderId,
      `Order cancelled after item void: ${reason}`,
    );
    await this.customerRewardsProgrammeService.cancelReservedEntitlementsForOrderInTransaction(
      tx,
      businessId,
      userId,
      orderId,
      `Order cancelled after item void: ${reason}`,
    );
    await tx.order.update({
      where: { id: orderId },
      data: {
        status: OrderStatus.CANCELLED,
        isHeld: false,
        heldAt: null,
        heldByUserId: null,
        holdReason: null,
      },
    });
    await this.refreshTableStateAfterOrderLifecycle(
      tx,
      businessId,
      order.tableId,
    );
  }

  async sendOrderToProduction(
    businessId: string,
    orderId: string,
    dto: SendOrderToProductionDto = {},
    negativeStock?: { canUseNegativeStock: boolean; negativeStockRequested: boolean; actorUserId: string },
  ) {
    return this.prisma.$transaction(async (tx: Prisma.TransactionClient) => {
      await this.acquireTransactionLock(
        tx,
        `orders:production-dispatch:${businessId}:${orderId}`,
      );

      const orderReference = await tx.order.findFirst({
        where: { id: orderId, businessId },
        select: { orderOrigin: true, businessDayId: true, tableId: true },
      });
      if (!orderReference) throw new NotFoundException('Order not found');

      let roomDispatchOutletId: string | null = null;
      if (orderReference.orderOrigin === 'ROOM_SERVICE') {
        const link = await tx.accommodationRoomPosOrder.findUnique({ where: { orderId } });
        if (!link || link.businessId !== businessId) {
          throw new ForbiddenException('Room food order has no valid stay association');
        }
        roomDispatchOutletId = link.outletId;
        // Generic Orders APIs must not dispatch NEW room orders after Hotel
        // has been disabled. Existing tickets remain accessible to Kitchen.
        const [hotelBusinessModule, hotelOutletModule] = await Promise.all([
          tx.businessModuleSetting.findUnique({ where: { businessId_moduleKey: {
            businessId, moduleKey: PlatformModuleKey.HOTEL_ROOMS } }, select: { isEnabled: true } }),
          tx.outletModuleSetting.findUnique({ where: { outletId_moduleKey: {
            outletId: link.outletId, moduleKey: PlatformModuleKey.HOTEL_ROOMS } },
            select: { businessId: true, isEnabled: true } }),
        ]);
        if (!hotelBusinessModule?.isEnabled || !hotelOutletModule?.isEnabled ||
            hotelOutletModule.businessId !== businessId) {
          throw new ForbiddenException('Accommodation is not enabled for this authorized outlet');
        }
        // Serialize departure/room reassignment with kitchen dispatch.
        const lockedRoom = await tx.$queryRaw<Array<{ id: string }>>`
          SELECT "id" FROM "AccommodationUnit" WHERE "id"=${link.unitId} AND "businessId"=${businessId}
            AND "propertyId"=${link.propertyId} FOR UPDATE`;
        if (!lockedRoom.length) throw new ConflictException('Room is no longer available');
        const [stay, property, day] = await Promise.all([
          tx.accommodationReservation.findFirst({ where: { id: link.reservationId, businessId,
            propertyId: link.propertyId, unitId: link.unitId, status: 'CHECKED_IN' }, select: { id: true } }),
          tx.accommodationProperty.findFirst({ where: { id: link.propertyId, businessId,
            isActive: true, posOutletId: link.outletId }, select: { id: true } }),
          orderReference.businessDayId
            ? tx.businessDay.findFirst({ where: { id: orderReference.businessDayId, businessId,
                outletId: link.outletId }, select: { id: true } })
            : Promise.resolve(null),
        ]);
        if (!stay || !property || (orderReference.businessDayId && !day)) throw new ConflictException(
          'The guest, hotel outlet, or legacy restaurant-day link changed. Do not dispatch this room order.');
      }

      // Preserve dispatch -> room -> order lock ordering for accommodation.
      await tx.$queryRaw(Prisma.sql`
        SELECT "id" FROM "Order"
        WHERE "id" = ${orderId} AND "businessId" = ${businessId}
        FOR UPDATE
      `);
      const order = await tx.order.findFirst({
        where: {
          id: orderId,
          businessId,
        },
        include: {
          // P2C durable production printing needs stable table context.
          table: true,
          taxInvoice: { select: { id: true } },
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

      if (order.orderOrigin !== orderReference.orderOrigin || order.businessDayId !== orderReference.businessDayId || order.tableId !== orderReference.tableId) {
        throw new ConflictException('Order context changed. Refresh before dispatch.');
      }
      this.assertOrderIsEditableBeforeFinalInvoice(order);

      if (order.items.length === 0) {
        throw new BadRequestException({
          code: 'NO_PENDING_ITEMS_TO_DISPATCH',
          message:
            'No pending items remain to send to production. This order may already have been dispatched.',
        });
      }

      // A NEW hotel-origin order has no restaurant day. Carry its locked
      // mapped-outlet identity through inventory, KOT/BOT and printing.
      // Existing legacy hotel drafts that still reference a restaurant day
      // keep the existing OPEN-day rules; never silently rewrite history.
      const businessDay = order.orderOrigin === 'ROOM_SERVICE' && !order.businessDayId
        ? { id: null, outletId: roomDispatchOutletId }
        : order.businessDayId
          ? await this.resolveExistingOperationalBusinessDay(tx, businessId, order.businessDayId)
          : (await this.resolveOperationalBusinessDay(tx, businessId, dto.outletId)).businessDay;
      // Enforce the caller's authorized outlet even when this order already
      // has a Business Day. This also protects internal room-food dispatches,
      // which pass their separately authorized mapped outlet in dto.outletId.
      this.assertProductionOutletAccess(dto.outletId || '', businessDay.outletId);
      if (order.tableId) {
        // Prevent a draft table order from being dispatched under another
        // outlet's Business Day before stock/production/print records are made.
        this.assertProductionOutletAccess(businessDay.outletId ?? '', order.table?.outletId);
      }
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
        businessDay.outletId,
        negativeStock,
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
        const department = await tx.productionDepartment.findFirst({
          where: {
            businessId,
            ticketType,
            name: departmentName,
            isActive: true,
          },
        });
        if (!department) {
          throw new BadRequestException({
            code: 'PRODUCTION_DEPARTMENT_NOT_CONFIGURED',
            message:
              `Production department "${departmentName}" is not active or configured. ` +
              'Add or reactivate it in Menu Setup before sending this item to production.',
            departmentName,
            ticketType,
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

      if (groupedItems.size > 0) {
        await this.acquireTransactionLock(
          tx,
          `production-tickets:sequence:${businessId}`,
        );
      }

      for (const [departmentId, group] of groupedItems.entries()) {
        const lastTicket = await tx.productionTicket.findFirst({
          where: { businessId },
          orderBy: { ticketNumber: 'desc' },
        });
        const nextTicketNumber = (lastTicket?.ticketNumber ?? 0) + 1;
        const ticket = await tx.productionTicket.create({
          data: {
            businessId,
            businessDayId: businessDay.id,
            orderId,
            departmentId,
            ticketType: group.department.ticketType,
            ticketNumber: nextTicketNumber,
            status: ProductionTicketStatus.PENDING,
            items: {
              create: group.items.map((item: (typeof order.items)[number]) => ({
                orderItemId: item.id,
                quantity: item.quantity,
                note: item.preparationNote || null,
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
          id: {
            in: order.items.map((item) => item.id),
          },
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
          businessDayId: businessDay.id,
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

      const dispatchOutletId =
        businessDay.outletId ||
        this.cleanOptionalText(dto.outletId, 80) ||
        null;

      const printDispatch = dispatchOutletId
        ? await this.printRuntimeService.enqueueProductionTicketJobs(tx, {
            businessId,
            outletId: dispatchOutletId,
            order: {
              id: order.id,
              orderNumber: order.orderNumber,
              tableId: order.tableId,
              table: order.table
                ? {
                    id: order.table.id,
                    name: order.table.name,
                  }
                : null,
            },
            tickets: createdTickets,
            note: order.orderOrigin === 'ROOM_SERVICE'
              ? this.cleanOptionalText(order.note || `Room food order #${order.orderNumber}`, 500)
              : (this.cleanOptionalText(dto.note, 500) || null),
          })
        : {
            queued: 0,
            reused: 0,
            skipped: createdTickets.map((ticket) => ({
              productionTicketId: ticket.id,
              departmentId: ticket.departmentId,
              reason: 'OUTLET_CONTEXT_MISSING',
            })),
            jobs: [],
          };

      const updatedOrder = await tx.order.findFirst({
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
          },
        },
      });

      if (!updatedOrder) {
        throw new NotFoundException('Updated order not found after sending to production');
      }

      const enrichedUpdatedOrder =
        await this.enrichOrderWithChargeTreatments(
          updatedOrder,
          tx,
        );

      return {
        message: 'Order sent to production successfully',
        order: enrichedUpdatedOrder,
        tickets: createdTickets,
        billingOnlyItemCount: billingOnlyItems.length,
        printDispatch,
      };
    }, { isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted });
  }
  private productionTicketOrderOutlet(order: {
    orderOrigin: string;
    businessDay?: { outletId: string | null } | null;
    accommodationRoomOrder?: { outletId: string } | null;
  }): string | null {
    return order.orderOrigin === 'ROOM_SERVICE'
      ? (order.accommodationRoomOrder?.outletId ?? null)
      : (order.businessDay?.outletId ?? null);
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
        order: {
          include: {
            businessDay: {
              select: {
                outletId: true,
              },
            },
            accommodationRoomOrder: { select: { outletId: true } },
          },
        },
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
    if (
      ticket.order.status === OrderStatus.CANCELLED &&
      !this.isCancellationProductionNotice(ticket)
    ) {
      throw new BadRequestException('Cancelled order ticket cannot be changed');
    }
    return ticket;
  }

  private getProductionTicketActionInclude() {
    return {
      order: {
        include: {
          businessDay: {
            select: {
              outletId: true,
            },
          },
          accommodationRoomOrder: { select: { outletId: true } },
        },
      },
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
    };
  }
  private getProductionTicketItemActionInclude() {
    return {
      orderItem: {
        include: {
          menuItem: true,
        },
      },
      productionTicket: {
        include: {
          order: {
            include: {
              businessDay: {
                select: {
                  outletId: true,
                },
              },
              accommodationRoomOrder: { select: { outletId: true } },
            },
          },
          department: true,
          items: true,
        },
      },
    };
  }
  private getProductionItemName(item: {
    orderItem?: {
      customName?: string | null;
      menuItem?: { name?: string | null } | null;
    } | null;
  }) {
    return (
      this.cleanOptionalText(item.orderItem?.customName, 160) ||
      this.cleanOptionalText(item.orderItem?.menuItem?.name, 160) ||
      "Item"
    );
  }
  private isResolvedProductionItemStatus(status: ProductionTicketItemStatus) {
    return (
      status === ProductionTicketItemStatus.COMPLETED ||
      status === ProductionTicketItemStatus.CANCEL_CONFIRMED
    );
  }
  private async recalculateProductionTicketStatus(
    tx: Prisma.TransactionClient,
    businessId: string,
    ticketId: string,
    actorUserId?: string,
  ) {
    const ticket = await tx.productionTicket.findFirst({
      where: {
        id: ticketId,
        businessId,
      },
      include: this.getProductionTicketActionInclude(),
    });
    if (!ticket) {
      throw new NotFoundException("Production ticket not found");
    }
    if (ticket.status === ProductionTicketStatus.CANCELLED) {
      return ticket;
    }
    const items = await tx.productionTicketItem.findMany({
      where: {
        productionTicketId: ticketId,
      },
      orderBy: {
        createdAt: "asc",
      },
    });
    const now = new Date();
    const statuses = items.map((item) => item.status);
    const hasItems = statuses.length > 0;
    const allCancelConfirmed =
      hasItems &&
      statuses.every((status) => status === ProductionTicketItemStatus.CANCEL_CONFIRMED);
    const allResolved =
      hasItems && statuses.every((status) => this.isResolvedProductionItemStatus(status));
    const productionWorkSignalStatuses = new Set<ProductionTicketItemStatus>([
      ProductionTicketItemStatus.IN_PROGRESS,
      ProductionTicketItemStatus.COMPLETED,
      ProductionTicketItemStatus.CANCEL_REQUESTED,
      ProductionTicketItemStatus.CANCEL_REJECTED,
    ]);
    const hasWorkSignal = statuses.some((status) =>
      productionWorkSignalStatuses.has(status),
    );
    const nextStatus =
      !hasItems || allCancelConfirmed
        ? ProductionTicketStatus.CANCELLED
        : allResolved
          ? ProductionTicketStatus.COMPLETED
          : hasWorkSignal
            ? ProductionTicketStatus.IN_PROGRESS
            : ProductionTicketStatus.PENDING;
    const data: Prisma.ProductionTicketUpdateInput = {
      status: nextStatus,
    };
    if (nextStatus === ProductionTicketStatus.IN_PROGRESS && !ticket.startedAt) {
      data.startedAt = now;
      data.startedByUserId = actorUserId || ticket.startedByUserId || null;
    }
    if (nextStatus === ProductionTicketStatus.COMPLETED && !ticket.completedAt) {
      data.startedAt = ticket.startedAt || now;
      data.startedByUserId = ticket.startedByUserId || actorUserId || null;
      data.completedAt = now;
      data.completedByUserId = actorUserId || ticket.completedByUserId || null;
    }
    if (nextStatus === ProductionTicketStatus.CANCELLED && !ticket.cancelledAt) {
      data.cancelledAt = now;
      data.cancelledByUserId = actorUserId || ticket.cancelledByUserId || null;
      data.cancelReason = ticket.cancelReason || "All production items were cancelled or removed";
    }
    const updatedTicket = await tx.productionTicket.update({
      where: {
        id: ticketId,
      },
      data,
      include: this.getProductionTicketActionInclude(),
    });

    if (
      nextStatus === ProductionTicketStatus.COMPLETED ||
      nextStatus === ProductionTicketStatus.CANCELLED
    ) {
      await this.reconcileSettledTableOrderAfterProductionResolution(
        tx,
        businessId,
        ticket.orderId,
      );
    }

    return updatedTicket;
  }
  private async findProductionTicketItemForAction(
    tx: Prisma.TransactionClient,
    businessId: string,
    itemId: string,
  ) {
    const item = await tx.productionTicketItem.findFirst({
      where: {
        id: itemId,
        productionTicket: {
          businessId,
        },
      },
      include: this.getProductionTicketItemActionInclude(),
    });
    if (!item) {
      throw new NotFoundException("Production ticket item not found");
    }
    const ticket = item.productionTicket;
    if (ticket.order.status === OrderStatus.COMPLETED) {
      throw new BadRequestException("Completed order production item cannot be changed");
    }
    if (
      ticket.order.status === OrderStatus.CANCELLED &&
      !this.isCancellationProductionNotice(ticket)
    ) {
      throw new BadRequestException("Cancelled order production item cannot be changed");
    }
    if (ticket.status === ProductionTicketStatus.CANCELLED) {
      throw new BadRequestException("Cancelled production ticket item cannot be changed");
    }
    if (ticket.status === ProductionTicketStatus.COMPLETED) {
      throw new BadRequestException("Completed production ticket item cannot be changed");
    }
    return item;
  }
  async startProductionTicketItem(
    businessId: string,
    userId: string,
    effectivePermissions: string[],
    selectedOutletId: string,
    itemId: string,
  ) {
    return this.prisma.$transaction(async (tx: Prisma.TransactionClient) => {
      const itemLockRef = await tx.productionTicketItem.findFirst({
        where: {
          id: itemId,
          productionTicket: {
            businessId,
          },
        },
        select: {
          productionTicketId: true,
        },
      });

      if (!itemLockRef) {
        throw new NotFoundException("Production ticket item not found");
      }

      await this.acquireTransactionLock(
        tx,
        `production-ticket:lifecycle:${businessId}:${itemLockRef.productionTicketId}`,
      );

      const item = await this.findProductionTicketItemForAction(tx, businessId, itemId);
      this.assertProductionOutletAccess(
        selectedOutletId,
        this.productionTicketOrderOutlet(item.productionTicket.order),
      );
      this.assertProductionTicketPermissionScope(
        effectivePermissions,
        item.productionTicket.ticketType,
      );
      if (item.status === ProductionTicketItemStatus.COMPLETED) {
        throw new BadRequestException("Completed production item cannot be started");
      }
      if (item.status === ProductionTicketItemStatus.CANCEL_REQUESTED) {
        throw new BadRequestException("Production item is waiting for front desk resolution");
      }
      if (item.status === ProductionTicketItemStatus.CANCEL_CONFIRMED) {
        throw new BadRequestException("Cancelled production item cannot be started");
      }
      if (item.status === ProductionTicketItemStatus.IN_PROGRESS) {
        throw new BadRequestException("Production item is already in progress");
      }
      const now = new Date();
      await tx.productionTicketItem.update({
        where: {
          id: item.id,
        },
        data: {
          status: ProductionTicketItemStatus.IN_PROGRESS,
          startedAt: item.startedAt || now,
          startedByUserId: item.startedByUserId || userId,
        },
      });
      return this.recalculateProductionTicketStatus(
        tx,
        businessId,
        item.productionTicketId,
        userId,
      );
    });
  }
  async completeProductionTicketItem(
    businessId: string,
    userId: string,
    effectivePermissions: string[],
    selectedOutletId: string,
    itemId: string,
  ) {
    return this.prisma.$transaction(async (tx: Prisma.TransactionClient) => {
      const itemLockRef = await tx.productionTicketItem.findFirst({
        where: {
          id: itemId,
          productionTicket: {
            businessId,
          },
        },
        select: {
          productionTicketId: true,
        },
      });

      if (!itemLockRef) {
        throw new NotFoundException("Production ticket item not found");
      }

      await this.acquireTransactionLock(
        tx,
        `production-ticket:lifecycle:${businessId}:${itemLockRef.productionTicketId}`,
      );

      const item = await this.findProductionTicketItemForAction(tx, businessId, itemId);
      this.assertProductionOutletAccess(
        selectedOutletId,
        this.productionTicketOrderOutlet(item.productionTicket.order),
      );
      this.assertProductionTicketPermissionScope(
        effectivePermissions,
        item.productionTicket.ticketType,
      );
      if (item.status === ProductionTicketItemStatus.COMPLETED) {
        throw new BadRequestException("Production item is already completed");
      }
      if (item.status === ProductionTicketItemStatus.CANCEL_REQUESTED) {
        throw new BadRequestException("Production item is waiting for front desk resolution");
      }
      if (item.status === ProductionTicketItemStatus.CANCEL_CONFIRMED) {
        throw new BadRequestException("Cancelled production item cannot be completed");
      }
      const now = new Date();
      await tx.productionTicketItem.update({
        where: {
          id: item.id,
        },
        data: {
          status: ProductionTicketItemStatus.COMPLETED,
          startedAt: item.startedAt || now,
          startedByUserId: item.startedByUserId || userId,
          completedAt: now,
          completedByUserId: userId,
        },
      });
      return this.recalculateProductionTicketStatus(
        tx,
        businessId,
        item.productionTicketId,
        userId,
      );
    });
  }
  async requestCancelProductionTicketItem(
    businessId: string,
    userId: string,
    effectivePermissions: string[],
    selectedOutletId: string,
    itemId: string,
    dto: ProductionTicketItemCancelRequestDto,
  ) {
    const cleanReason = this.cleanOptionalText(
      dto.reason,
      180,
    );
    if (cleanReason.length < 3) {
      throw new BadRequestException("Cancellation reason must be at least 3 characters");
    }
    const cleanNote = this.cleanOptionalText(dto.note, 500);
    return this.prisma.$transaction(async (tx: Prisma.TransactionClient) => {
      const itemLockRef = await tx.productionTicketItem.findFirst({
        where: {
          id: itemId,
          productionTicket: {
            businessId,
          },
        },
        select: {
          productionTicketId: true,
        },
      });

      if (!itemLockRef) {
        throw new NotFoundException("Production ticket item not found");
      }

      await this.acquireTransactionLock(
        tx,
        `production-ticket:lifecycle:${businessId}:${itemLockRef.productionTicketId}`,
      );

      const item = await this.findProductionTicketItemForAction(tx, businessId, itemId);
      this.assertProductionOutletAccess(
        selectedOutletId,
        this.productionTicketOrderOutlet(item.productionTicket.order),
      );
      this.assertProductionTicketPermissionScope(
        effectivePermissions,
        item.productionTicket.ticketType,
      );
      if (item.status === ProductionTicketItemStatus.COMPLETED) {
        throw new BadRequestException("Completed production item cannot be requested for cancellation");
      }
      if (item.status === ProductionTicketItemStatus.CANCEL_REQUESTED) {
        throw new BadRequestException("Production item already has a pending front desk request");
      }
      if (item.status === ProductionTicketItemStatus.CANCEL_CONFIRMED) {
        throw new BadRequestException("Production item is already cancelled");
      }
      const requestedQtyRaw = Math.floor(
        Number(dto.requestedQty || item.quantity),
      );
      const requestedQty = Math.min(
        Math.max(Number.isFinite(requestedQtyRaw) ? requestedQtyRaw : item.quantity, 1),
        item.quantity,
      );
      const existingPending = await tx.productionException.findFirst({
        where: {
          businessId,
          productionTicketItemId: item.id,
          status: ProductionExceptionStatus.PENDING_FRONT_DESK,
        },
      });
      if (existingPending) {
        throw new BadRequestException("This production item already has a pending front desk request");
      }
      const now = new Date();
      const itemName = this.getProductionItemName(item);
      const updatedItem = await tx.productionTicketItem.update({
        where: {
          id: item.id,
        },
        data: {
          status: ProductionTicketItemStatus.CANCEL_REQUESTED,
          cancelRequestedAt: now,
          cancelRequestedByUserId: userId,
          cancelRequestedQty: requestedQty,
          cancelReason: cleanReason,
          cancelNote: cleanNote || null,
        },
        include: this.getProductionTicketItemActionInclude(),
      });
      const productionException = await tx.productionException.create({
        data: {
          businessId,
          businessDayId: item.productionTicket.businessDayId,
          productionTicketId: item.productionTicketId,
          productionTicketItemId: item.id,
          orderId: item.productionTicket.orderId,
          orderItemId: item.orderItemId,
          itemName,
          requestedQty,
          reason: cleanReason,
          note: cleanNote || null,
          requestedByUserId: userId,
          requestedAt: now,
          status: ProductionExceptionStatus.PENDING_FRONT_DESK,
        },
      });
      await tx.orderLifecycleLog.create({
        data: {
          businessId,
          orderId: item.productionTicket.orderId,
          action: 'PRODUCTION_EXCEPTION_REQUESTED',
          reason: cleanReason,
          performedByUserId: userId,
          metadata: {
            productionExceptionId: productionException.id,
            productionTicketId: item.productionTicketId,
            productionTicketItemId: item.id,
            orderItemId: item.orderItemId,
            requestedQty,
            note: cleanNote || null,
          },
        },
      });
      const ticket = await this.recalculateProductionTicketStatus(
        tx,
        businessId,
        item.productionTicketId,
        userId,
      );
      return {
        message: "Production item cancellation request sent to front desk",
        item: updatedItem,
        ticket,
        productionException,
      };
    });
  }
  async getProductionExceptions(
    businessId: string,
    _userRole: string,
    selectedOutletId: string,
    query: Record<string, unknown> = {},
  ) {
    const rawStatus = this.cleanOptionalText(query.status, 80).toUpperCase();
    const requestedStatus = Object.values(ProductionExceptionStatus).find(
      (status) => status === rawStatus,
    );
    const rawLimit = Math.floor(Number(query.limit || 150));
    const take = Math.min(Math.max(Number.isFinite(rawLimit) ? rawLimit : 150, 1), 300);
    const businessDays = await this.prisma.businessDay.findMany({
      where: { businessId, outletId: selectedOutletId },
      select: { id: true },
    });
    const businessDayIds = businessDays.map((day) => day.id);
    // ProductionException has no Prisma relation to AccommodationRoomPosOrder.
    // Resolve hotel exception IDs with an exact business/outlet JOIN so a
    // closed Restaurant Business Day never hides a pending room exception.
    const statusScope = requestedStatus
      ? Prisma.sql`AND pe."status" = ${requestedStatus}::"ProductionExceptionStatus"`
      : Prisma.empty;
    const roomExceptionIds = await this.prisma.$queryRaw<Array<{ id: string }>>(
      Prisma.sql`SELECT pe."id" FROM "ProductionException" pe
        JOIN "AccommodationRoomPosOrder" ro ON ro."orderId" = pe."orderId"
          AND ro."businessId" = pe."businessId"
        WHERE pe."businessId" = ${businessId}
          AND ro."outletId" = ${selectedOutletId}
          AND pe."businessDayId" IS NULL
          ${statusScope}
        ORDER BY pe."requestedAt" DESC, pe."createdAt" DESC LIMIT ${take}`,
    );
    const exceptionScopes: Prisma.ProductionExceptionWhereInput[] = [];
    if (businessDayIds.length) exceptionScopes.push({ businessDayId: { in: businessDayIds } });
    if (roomExceptionIds.length) exceptionScopes.push({ id: { in: roomExceptionIds.map(row => row.id) } });
    if (!exceptionScopes.length) return [];
    return this.prisma.productionException.findMany({
      where: {
        businessId,
        OR: exceptionScopes,
        ...(requestedStatus ? { status: requestedStatus } : {}),
      },
      orderBy: [
        { requestedAt: "desc" },
        { createdAt: "desc" },
      ],
      take,
    });
  }
  async resolveProductionException(
    businessId: string,
    userId: string,
    selectedOutletId: string,
    exceptionId: string,
    dto: ProductionExceptionResolveDto,
  ) {
    const resolutionType = dto.resolutionType;
    const resolutionNote = this.cleanOptionalText(dto.note, 500);
    return this.prisma.$transaction(async (tx: Prisma.TransactionClient) => {
      const exceptionLockRef = await tx.productionException.findFirst({
        where: {
          id: exceptionId,
          businessId,
        },
        select: {
          productionTicketId: true,
        },
      });

      if (!exceptionLockRef) {
        throw new NotFoundException("Production exception not found");
      }

      await this.acquireTransactionLock(
        tx,
        `production-ticket:lifecycle:${businessId}:${exceptionLockRef.productionTicketId}`,
      );

      const productionException = await tx.productionException.findFirst({
        where: {
          id: exceptionId,
          businessId,
        },
      });
      if (!productionException) {
        throw new NotFoundException("Production exception not found");
      }
      if (productionException.status !== ProductionExceptionStatus.PENDING_FRONT_DESK) {
        throw new BadRequestException("Production exception is already resolved");
      }
      const item = await tx.productionTicketItem.findFirst({
        where: {
          id: productionException.productionTicketItemId,
          productionTicket: {
            businessId,
          },
        },
        include: this.getProductionTicketItemActionInclude(),
      });
      if (!item) {
        throw new NotFoundException("Production ticket item not found for exception");
      }
      this.assertProductionOutletAccess(
        selectedOutletId,
        this.productionTicketOrderOutlet(item.productionTicket.order),
      );
      if (item.status !== ProductionTicketItemStatus.CANCEL_REQUESTED) {
        throw new BadRequestException(
          "Production item no longer has a pending cancellation request",
        );
      }
      if (
        resolutionType === ProductionExceptionResolution.KEPT &&
        item.orderItem.status === OrderItemStatus.CANCELLED
      ) {
        throw new BadRequestException(
          "Voided order item cannot be kept in production; resolve as VOIDED",
        );
      }
      if (
        resolutionType === ProductionExceptionResolution.VOIDED &&
        item.orderItem.status !== OrderItemStatus.CANCELLED
      ) {
        throw new BadRequestException(
          "Void the item from POS first, then resolve this production exception as VOIDED",
        );
      }
      const now = new Date();
      const nextItemStatus =
        resolutionType === ProductionExceptionResolution.KEPT
          ? ProductionTicketItemStatus.CANCEL_REJECTED
          : ProductionTicketItemStatus.CANCEL_CONFIRMED;
      const updatedException = await tx.productionException.update({
        where: {
          id: productionException.id,
        },
        data: {
          status: ProductionExceptionStatus.RESOLVED,
          resolvedByUserId: userId,
          resolvedAt: now,
          resolutionType,
          resolutionNote: resolutionNote || null,
        },
      });
      await tx.productionTicketItem.update({
        where: {
          id: item.id,
        },
        data: {
          status: nextItemStatus,
          frontDeskResolvedAt: now,
          frontDeskResolvedByUserId: userId,
          frontDeskResolution: resolutionType,
        },
      });
      await tx.orderLifecycleLog.create({
        data: {
          businessId,
          orderId: productionException.orderId,
          action: 'PRODUCTION_EXCEPTION_RESOLVED',
          reason: productionException.reason,
          performedByUserId: userId,
          metadata: {
            productionExceptionId: productionException.id,
            productionTicketId: productionException.productionTicketId,
            productionTicketItemId: productionException.productionTicketItemId,
            orderItemId: productionException.orderItemId,
            resolutionType,
            resolutionNote: resolutionNote || null,
          },
        },
      });
      const ticket = await this.recalculateProductionTicketStatus(
        tx,
        businessId,
        item.productionTicketId,
        userId,
      );
      return {
        message: "Production exception resolved",
        productionException: updatedException,
        ticket,
      };
    });
  }
  async rejectProductionException(
    businessId: string,
    userId: string,
    selectedOutletId: string,
    exceptionId: string,
    dto: ProductionExceptionRejectDto = {},
  ) {
    const resolutionNote = this.cleanOptionalText(dto.note, 500);
    return this.prisma.$transaction(async (tx: Prisma.TransactionClient) => {
      const exceptionLockRef = await tx.productionException.findFirst({
        where: {
          id: exceptionId,
          businessId,
        },
        select: {
          productionTicketId: true,
        },
      });

      if (!exceptionLockRef) {
        throw new NotFoundException("Production exception not found");
      }

      await this.acquireTransactionLock(
        tx,
        `production-ticket:lifecycle:${businessId}:${exceptionLockRef.productionTicketId}`,
      );

      const productionException = await tx.productionException.findFirst({
        where: {
          id: exceptionId,
          businessId,
        },
      });
      if (!productionException) {
        throw new NotFoundException("Production exception not found");
      }
      if (productionException.status !== ProductionExceptionStatus.PENDING_FRONT_DESK) {
        throw new BadRequestException("Production exception is already resolved");
      }
      const item = await tx.productionTicketItem.findFirst({
        where: {
          id: productionException.productionTicketItemId,
          productionTicket: {
            businessId,
          },
        },
        include: this.getProductionTicketItemActionInclude(),
      });
      if (!item) {
        throw new NotFoundException("Production ticket item not found for exception");
      }
      this.assertProductionOutletAccess(
        selectedOutletId,
        this.productionTicketOrderOutlet(item.productionTicket.order),
      );
      if (item.status !== ProductionTicketItemStatus.CANCEL_REQUESTED) {
        throw new BadRequestException(
          "Production item no longer has a pending cancellation request",
        );
      }
      if (item.orderItem.status === OrderItemStatus.CANCELLED) {
        throw new BadRequestException(
          "Voided order item cannot resume kitchen production; resolve as VOIDED",
        );
      }
      const now = new Date();
      const updatedException = await tx.productionException.update({
        where: {
          id: productionException.id,
        },
        data: {
          status: ProductionExceptionStatus.REJECTED,
          resolvedByUserId: userId,
          resolvedAt: now,
          resolutionType: ProductionExceptionResolution.KEPT,
          resolutionNote: resolutionNote || "Front desk rejected the production cancellation request",
        },
      });
      await tx.productionTicketItem.update({
        where: {
          id: item.id,
        },
        data: {
          status: ProductionTicketItemStatus.CANCEL_REJECTED,
          frontDeskResolvedAt: now,
          frontDeskResolvedByUserId: userId,
          frontDeskResolution: ProductionExceptionResolution.KEPT,
        },
      });
      await tx.orderLifecycleLog.create({
        data: {
          businessId,
          orderId: productionException.orderId,
          action: 'PRODUCTION_EXCEPTION_REJECTED',
          reason: productionException.reason,
          performedByUserId: userId,
          metadata: {
            productionExceptionId: productionException.id,
            productionTicketId: productionException.productionTicketId,
            productionTicketItemId: productionException.productionTicketItemId,
            orderItemId: productionException.orderItemId,
            resolutionNote: resolutionNote || null,
          },
        },
      });
      const ticket = await this.recalculateProductionTicketStatus(
        tx,
        businessId,
        item.productionTicketId,
        userId,
      );
      return {
        message: "Production exception rejected",
        productionException: updatedException,
        ticket,
      };
    });
  }

  async startProductionTicket(
    businessId: string,
    userId: string,
    effectivePermissions: string[],
    selectedOutletId: string,
    ticketId: string,
  ) {
    return this.prisma.$transaction(async (tx: Prisma.TransactionClient) => {
      await this.acquireTransactionLock(
        tx,
        `production-ticket:lifecycle:${businessId}:${ticketId}`,
      );

      const ticket = await this.findProductionTicketForAction(
        tx,
        businessId,
        ticketId,
      );
      this.assertProductionOutletAccess(
        selectedOutletId,
        this.productionTicketOrderOutlet(ticket.order),
      );
      this.assertProductionTicketPermissionScope(
        effectivePermissions,
        ticket.ticketType,
      );
      if (ticket.status === ProductionTicketStatus.COMPLETED) {
        throw new BadRequestException("Completed ticket cannot be started");
      }
      if (ticket.status === ProductionTicketStatus.CANCELLED) {
        throw new BadRequestException("Cancelled ticket cannot be started");
      }
      if (ticket.status === ProductionTicketStatus.IN_PROGRESS) {
        throw new BadRequestException("Ticket is already in progress");
      }
      await tx.productionTicketItem.updateMany({
        where: {
          productionTicketId: ticket.id,
          status: ProductionTicketItemStatus.PENDING,
        },
        data: {
          status: ProductionTicketItemStatus.IN_PROGRESS,
          startedAt: new Date(),
          startedByUserId: userId,
        },
      });
      return this.recalculateProductionTicketStatus(tx, businessId, ticket.id, userId);
    });
  }

  async completeProductionTicket(
    businessId: string,
    userId: string,
    effectivePermissions: string[],
    selectedOutletId: string,
    ticketId: string,
  ) {
    return this.prisma.$transaction(async (tx: Prisma.TransactionClient) => {
      await this.acquireTransactionLock(
        tx,
        `production-ticket:lifecycle:${businessId}:${ticketId}`,
      );

      const ticket = await this.findProductionTicketForAction(
        tx,
        businessId,
        ticketId,
      );
      this.assertProductionOutletAccess(
        selectedOutletId,
        this.productionTicketOrderOutlet(ticket.order),
      );
      this.assertProductionTicketPermissionScope(
        effectivePermissions,
        ticket.ticketType,
      );
      if (ticket.status === ProductionTicketStatus.COMPLETED) {
        throw new BadRequestException("Ticket is already completed");
      }
      if (ticket.status === ProductionTicketStatus.CANCELLED) {
        throw new BadRequestException("Cancelled ticket cannot be completed");
      }
      if (
        ticket.items.some(
          (item) => item.status === ProductionTicketItemStatus.CANCEL_REQUESTED,
        )
      ) {
        throw new BadRequestException(
          "Ticket has item cancellation requests waiting for front desk resolution",
        );
      }
      const now = new Date();
      await tx.productionTicketItem.updateMany({
        where: {
          productionTicketId: ticket.id,
          status: {
            in: [
              ProductionTicketItemStatus.PENDING,
              ProductionTicketItemStatus.IN_PROGRESS,
              ProductionTicketItemStatus.CANCEL_REJECTED,
            ],
          },
        },
        data: {
          status: ProductionTicketItemStatus.COMPLETED,
          startedAt: ticket.startedAt || now,
          startedByUserId: ticket.startedByUserId || userId,
          completedAt: now,
          completedByUserId: userId,
        },
      });
      return this.recalculateProductionTicketStatus(tx, businessId, ticket.id, userId);
    });
  }

  async cancelProductionTicket(
    businessId: string,
    userId: string,
    effectivePermissions: string[],
    selectedOutletId: string,
    ticketId: string,
    dto: ProductionTicketCancelDto,
  ) {
    const reason = dto.reason;
    const cleanReason = String(reason ?? "").trim();
    if (cleanReason.length < 3) {
      throw new BadRequestException("Cancellation reason must be at least 3 characters");
    }
    return this.prisma.$transaction(async (tx: Prisma.TransactionClient) => {
      await this.acquireTransactionLock(
        tx,
        `production-ticket:lifecycle:${businessId}:${ticketId}`,
      );

      const ticket = await this.findProductionTicketForAction(
        tx,
        businessId,
        ticketId,
      );
      this.assertProductionOutletAccess(
        selectedOutletId,
        this.productionTicketOrderOutlet(ticket.order),
      );
      this.assertProductionTicketPermissionScope(
        effectivePermissions,
        ticket.ticketType,
      );
      if (ticket.status === ProductionTicketStatus.COMPLETED) {
        throw new BadRequestException("Completed ticket cannot be cancelled");
      }
      if (ticket.status === ProductionTicketStatus.CANCELLED) {
        throw new BadRequestException("Ticket is already cancelled");
      }
      if (
        ticket.items.some(
          (item) => item.status === ProductionTicketItemStatus.CANCEL_REQUESTED,
        )
      ) {
        throw new BadRequestException(
          "Resolve pending front desk cancellation requests before cancelling the ticket",
        );
      }
      if (
        ticket.items.some(
          (item) => item.status === ProductionTicketItemStatus.COMPLETED,
        )
      ) {
        throw new BadRequestException(
          "Ticket includes completed production items; use the governed item correction workflow",
        );
      }
      const now = new Date();
      await tx.productionTicketItem.updateMany({
        where: {
          productionTicketId: ticket.id,
          status: {
            notIn: [
              ProductionTicketItemStatus.COMPLETED,
              ProductionTicketItemStatus.CANCEL_CONFIRMED,
            ],
          },
        },
        data: {
          status: ProductionTicketItemStatus.CANCEL_CONFIRMED,
          cancelRequestedAt: now,
          cancelRequestedByUserId: userId,
          cancelRequestedQty: undefined,
          cancelReason: cleanReason,
          frontDeskResolvedAt: now,
          frontDeskResolvedByUserId: userId,
          frontDeskResolution: null,
        },
      });
      await tx.orderLifecycleLog.create({
        data: {
          businessId,
          orderId: ticket.orderId,
          action: 'PRODUCTION_TICKET_CANCELLED',
          reason: cleanReason,
          performedByUserId: userId,
          metadata: {
            productionTicketId: ticket.id,
            ticketNumber: ticket.ticketNumber,
            ticketType: ticket.ticketType,
            departmentId: ticket.departmentId,
          },
        },
      });
      const cancelledTicket = await tx.productionTicket.update({
        where: { id: ticket.id },
        data: {
          status: ProductionTicketStatus.CANCELLED,
          cancelledAt: now,
          cancelledByUserId: userId,
          cancelReason: cleanReason,
        },
        include: this.getProductionTicketActionInclude(),
      });

      await this.reconcileSettledTableOrderAfterProductionResolution(
        tx,
        businessId,
        ticket.orderId,
      );

      return cancelledTicket;
    });
  }

  // Billing is allowed after the commercial order items are placed.
  // Kitchen/bar Start or Done is never a billing prerequisite.
  // Billing-only placed items do not require a production ticket.
  // Unsent PENDING items are different: they are unresolved commercial intent
  // and must be explicitly sent or removed before Final Invoice.
  async billOrderInTransaction(
    tx: Prisma.TransactionClient,
    businessId: string,
    orderId: string,
  ) {
    // Serialize with order cancellation and other lifecycle writers.
    await tx.$queryRaw(Prisma.sql`
      SELECT "id" FROM "Order"
      WHERE "id" = ${orderId} AND "businessId" = ${businessId}
      FOR UPDATE
    `);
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
    if (order.isHeld) {
      throw new BadRequestException({
        code: 'ORDER_HELD_RESUME_REQUIRED',
        message: 'Resume this held order before billing it.',
      });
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
    const pendingDraftItems = order.items.filter(
      (item) => item.status === OrderItemStatus.PENDING,
    );
    if (pendingDraftItems.length > 0) {
      throw new BadRequestException({
        code: 'ORDER_DRAFT_ITEMS_REQUIRE_RESOLUTION',
        message:
          'Resolve all unsent draft items before Final Invoice. Send them to KOT/BOT or remove them. Kitchen/bar Start or Done is not required for billing.',
        pendingDraftItemCount: pendingDraftItems.length,
        resolution: ['SEND_PENDING_ITEMS', 'REMOVE_PENDING_ITEMS'],
      });
    }
    const placedItemCount = order.items.filter(
      (item) => item.status === OrderItemStatus.SENT,
    ).length;
    if (placedItemCount === 0) {
      throw new BadRequestException('Place at least one order item before generating the final tax invoice. Kitchen/bar Start or Done is not required.');
    }
    // Inventory is only consumed by billing.service.ts during final tax invoice generation.
    // KOT/BOT reserves stock; final tax invoice deducts stock.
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
        productionTickets: {
          select: {
            status: true,
          },
        },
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
    // Financial settlement is independent from production, service and
    // physical table clearance. Only the explicit FOH action completes dine-in.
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
      await tx.restaurantTable.update({
        where: { id: settledOrder.tableId },
        data: { status: 'Occupied' },
      });
      return settledOrder;
    }

    const reconciled = await this.reconcileTakeawayCommercialStateInTransaction(
      tx,
      businessId,
      orderId,
      null,
      'Take-away final balance settlement reconciled with order-to-cash state.',
    );
    return reconciled
      ? {
          ...settledOrder,
          status: reconciled.status,
          takeawayCompletedAt: reconciled.takeawayCompletedAt,
          takeawayCompletedByUserId: reconciled.takeawayCompletedByUserId,
        }
      : settledOrder;
  }
  /** R26-P2: explicitly release a settled dine-in table, never on payment or KOT completion. */
  async clearSettledTable(
    businessId: string,
    outletId: string,
    tableId: string,
    actorUserId: string,
  ) {
    if (!businessId || !outletId || !tableId || !actorUserId) {
      throw new BadRequestException('An active outlet, table and authenticated staff member are required.');
    }
    return this.prisma.$transaction(async (tx: Prisma.TransactionClient) => {
      // Share the outlet transaction lock with serving/undo and Business Day
      // closure. A service reversal must not race the clearance decision.
      await this.acquireTransactionLock(tx, `SOFTZENO:BUSINESS_DAY_OUTLET:${businessId}:${outletId}`);
      // Serialise clearance with any other table-status writer that locks this row.
      const locked = await tx.$queryRaw<Array<{ id: string }>>(Prisma.sql`
        SELECT "id" FROM "RestaurantTable"
        WHERE "id" = ${tableId} AND "businessId" = ${businessId}
          AND "outletId" = ${outletId}
        FOR UPDATE
      `);
      if (!locked.length) throw new NotFoundException('Table not found in the active outlet.');
      const table = await tx.restaurantTable.findFirst({
        where: { id: tableId, businessId, outletId },
        select: { id: true, name: true, status: true },
      });
      if (!table || ['Free', 'Reserved'].includes(table.status)) {
        throw new ConflictException({
          code: 'TABLE_NOT_ELIGIBLE_FOR_CLEARANCE',
          message: 'This table is not a settled occupied table. Refresh POS.',
        });
      }
      const day = await tx.businessDay.findFirst({
        where: { businessId, outletId, status: BusinessDayStatus.OPEN },
        select: { id: true },
        orderBy: { openedAt: 'desc' },
      });
      if (!day) throw new ConflictException('An open outlet business day is required for table clearance.');
      const orders = await tx.order.findMany({
        where: {
          businessId, businessDayId: day.id, tableId, orderOrigin: 'POS',
          status: { in: [OrderStatus.OPEN, OrderStatus.SENT_TO_KITCHEN, OrderStatus.BILLED, OrderStatus.SETTLED] },
        },
        include: {
          // The dispatch path creates tickets only for catalog or custom KOT/BOT
          // items. Billing-only custom lines are SENT but require no service.
          items: { where: { status: OrderItemStatus.SENT, quantity: { gt: 0 }, OR: [{ menuItemId: { not: null } }, { customTicketType: { not: null } }] }, select: { id: true, quantity: true } },
          productionTickets: {
            select: { id: true, status: true, cancelReason: true, items: { select: { id: true, orderItemId: true, status: true, quantity: true } } },
          },
        },
      });
      if (!orders.length || orders.some((order) => order.status !== OrderStatus.SETTLED)) {
        throw new ConflictException({
          code: 'TABLE_PAYMENT_OR_ORDER_OPEN',
          message: 'A settled order is required and no draft, unpaid, or active unbilled order may remain.',
        });
      }
      const unresolvedProduction = orders.some((order) => order.productionTickets.some(
        (ticket) => !this.isCancellationProductionNotice(ticket) && ticket.status !== ProductionTicketStatus.COMPLETED && ticket.status !== ProductionTicketStatus.CANCELLED,
      ));
      if (unresolvedProduction) {
        throw new ConflictException({
          code: 'TABLE_PRODUCTION_PENDING',
          message: 'Production is still pending. Complete or resolve KOT/BOT items before clearing the table.',
        });
      }
      const activeOrderItemIds = new Map<string, number>();
      const ticketItemToOrderItem = new Map<string, string>();
      for (const order of orders) {
        for (const item of order.items) activeOrderItemIds.set(item.id, item.quantity);
        for (const ticket of order.productionTickets) {
          if (ticket.status === ProductionTicketStatus.CANCELLED || this.isCancellationProductionNotice(ticket)) continue;
          for (const item of ticket.items) {
            if (activeOrderItemIds.has(item.orderItemId)) {
              ticketItemToOrderItem.set(item.id, item.orderItemId);
            }
          }
        }
      }
      const events = await tx.orderLifecycleLog.findMany({
        where: {
          businessId, orderId: { in: orders.map((order) => order.id) },
          action: { in: ['TABLE_ITEM_SERVED', 'TABLE_ITEM_SERVICE_REVERSED', 'TABLE_ITEM_SERVICE_CANCELLED'] },
        },
        select: { action: true, metadata: true },
      });
      const servedByOrderItem = new Map<string, number>();
      for (const event of events) {
        if (!event.metadata || typeof event.metadata !== 'object' || Array.isArray(event.metadata)) continue;
        const metadata = event.metadata as Record<string, Prisma.JsonValue>;
        const ticketItemId = metadata.productionTicketItemId;
        const count = metadata.quantity;
        if (typeof ticketItemId !== 'string' || typeof count !== 'number' || !Number.isSafeInteger(count) || count <= 0) continue;
        const orderItemId = ticketItemToOrderItem.get(ticketItemId);
        if (!orderItemId) continue;
        const sign = event.action === 'TABLE_ITEM_SERVED' ? 1 : -1;
        servedByOrderItem.set(orderItemId, (servedByOrderItem.get(orderItemId) || 0) + sign * count);
      }
      const remaining = [...activeOrderItemIds].reduce((sum, [id, quantity]) =>
        sum + Math.max(0, quantity - Math.max(0, servedByOrderItem.get(id) || 0)), 0,
      );
      if (remaining > 0) {
        throw new ConflictException({
          code: 'TABLE_SERVICE_PENDING',
          remainingQuantity: remaining,
          message: `${remaining} ordered unit(s) still require recorded service. Serve or resolve them first.`,
        });
      }
      // A seated reservation ends when staff confirms guest departure.
      // Keep any upcoming reservation instead of falsely displaying Free.
      const activeReservations = await tx.tableReservation.findMany({
        where: { businessId, tableId, status: { in: ['RESERVED', 'SEATED'] } },
        select: { id: true, status: true },
      });
      const seatedIds = activeReservations.filter((r) => r.status === 'SEATED').map((r) => r.id);
      if (seatedIds.length) {
        await tx.tableReservation.updateMany({
          where: { businessId, id: { in: seatedIds }, status: 'SEATED' },
          data: { status: 'COMPLETED', completedAt: new Date() },
        });
      }
      const nextTableStatus = activeReservations.some((r) => r.status === 'RESERVED') ? 'Reserved' : 'Free';
      const updated = await tx.order.updateMany({
        where: { businessId, id: { in: orders.map((order) => order.id) }, status: OrderStatus.SETTLED },
        data: { status: OrderStatus.COMPLETED },
      });
      if (updated.count !== orders.length) {
        throw new ConflictException('Order status changed during clearance. Refresh POS.');
      }
      await tx.restaurantTable.update({ where: { id: tableId }, data: { status: nextTableStatus } });
      for (const order of orders) {
        await tx.orderLifecycleLog.create({ data: {
          businessId, orderId: order.id, action: 'TABLE_CLEARED_BY_STAFF',
          fromTableId: tableId, reason: 'Staff confirmed that guests departed and the table is ready.',
          performedByUserId: actorUserId,
          metadata: { tableId, outletId, clearance: 'MANUAL', financialStatus: 'SETTLED', production: 'RESOLVED', unservedQuantity: 0 },
        } });
      }
      return { ok: true, tableId, tableName: table.name, status: nextTableStatus, completedOrders: updated.count };
    });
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
    if (order.isHeld) {
      throw new BadRequestException({
        code: 'ORDER_HELD_RESUME_REQUIRED',
        message: 'Resume this held order before completing it.',
      });
    }
    if (order.items.length === 0) {
      throw new BadRequestException('Order has no items');
    }
    if (!order.tableId) {
      throw new BadRequestException({
        code: 'TAKEAWAY_FULFILLMENT_REQUIRED_FOR_COMPLETION',
        message:
          'Take-away / Delivery orders must complete through the governed Hand Over / Dispatch / Delivered workflow.',
      });
    }
    if (order.status !== OrderStatus.SETTLED) {
      throw new BadRequestException({
        code: 'ORDER_FINANCIAL_SETTLEMENT_REQUIRED_FOR_COMPLETION',
        message:
          'Settle the final invoice before completing table service. Production completion alone does not close the order.',
      });
    }
    const hasUnfinishedTickets = order.productionTickets.some(
      (ticket) =>
        ticket.status !== ProductionTicketStatus.COMPLETED &&
        ticket.status !== ProductionTicketStatus.CANCELLED,
    );
    if (hasUnfinishedTickets) {
      throw new BadRequestException({
        code: 'PRODUCTION_NOT_COMPLETE',
        message:
          'Order cannot be completed while KOT/BOT production tickets are still pending or preparing.',
      });
    }
    // Inventory is only consumed by billing.service.ts during final tax invoice generation.
    // Operational completion must not deduct stock again.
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
            in: [OrderStatus.SENT_TO_KITCHEN],
          },
        },
      });
      if (activeOrdersOnTable === 0) {
        await tx.restaurantTable.update({
          where: { id: completedOrder.tableId },
          data: { status: 'Occupied' },
        });
      }
    }
    return completedOrder;
  }

  async completeOrder(_businessId: string, _orderId: string) {
    throw new ConflictException({
      code: 'EXPLICIT_TABLE_CLEARANCE_REQUIRED',
      message: 'Order completion does not confirm that guests have left. Use the confirmed Mark Table Free action in POS after payment, production and serving are complete.',
    });
  }

  async cancelOrder(
    businessId: string,
    orderId: string,
    actorUserId: string,
    dto: CancelOrderDto,
  ) {
  const cleanReason = String(dto.reason || '').trim();
  if (cleanReason.length < 3) {
    throw new BadRequestException('Cancellation reason must be at least 3 characters');
  }
  return this.prisma.$transaction(async (tx: Prisma.TransactionClient) => {
    await this.acquireTransactionLock(tx, `orders:production-dispatch:${businessId}:${orderId}`);
    // Serialize with order cancellation and other lifecycle writers.
    await tx.$queryRaw(Prisma.sql`
      SELECT "id" FROM "Order"
      WHERE "id" = ${orderId} AND "businessId" = ${businessId}
      FOR UPDATE
    `);
    const order = await tx.order.findFirst({
      where: {
        id: orderId,
        businessId,
      },
      include: {
        productionTickets: true,
        taxInvoice: true,
      },
    });

    if (!order) {
      throw new NotFoundException('Order not found');
    }

    if (
      order.status === OrderStatus.BILLED ||
      order.status === OrderStatus.SETTLED ||
      order.status === OrderStatus.COMPLETED ||
      order.taxInvoice
    ) {
      throw new BadRequestException({
        code: 'ORDER_FISCAL_OR_SETTLEMENT_HISTORY_LOCKED',
        message:
          'Billed, settled, completed, or fiscally finalized orders cannot be cancelled from Orders. Use the governed billing/payment correction workflow.',
      });
    }

    if (order.status === OrderStatus.CANCELLED) {
      throw new BadRequestException('Order is already cancelled');
    }

    const paymentReceiptCount = await tx.paymentReceipt.count({
      where: {
        businessId,
        orderId,
      },
    });

    if (paymentReceiptCount > 0) {
      throw new BadRequestException({
        code: 'ORDER_PAYMENT_HISTORY_LOCKED',
        message:
          'Orders with payment history cannot be cancelled from Orders. Use the governed payment correction workflow.',
      });
    }

    const hasProductionHistory = order.productionTickets.some(
      (ticket) => ticket.status !== ProductionTicketStatus.CANCELLED,
    );

    if (hasProductionHistory) {
      throw new BadRequestException({
        code: 'ORDER_PRODUCTION_HISTORY_LOCKED',
        message:
          'Orders with KOT/BOT production history cannot be cancelled directly. Use the governed item void/cancellation workflow so production evidence is preserved.',
      });
    }

    await this.releaseInventoryReservations(tx, businessId, orderId);
    await this.customerLoyaltyService.cancelReservedRedemptionsForOrderInTransaction(
      tx,
      businessId,
      actorUserId,
      orderId,
      'Order cancelled before fiscal finalization.',
    );
    await this.customerRewardsProgrammeService.cancelReservedEntitlementsForOrderInTransaction(
      tx,
      businessId,
      actorUserId,
      orderId,
      'Order cancelled before fiscal finalization.',
    );

    const cancelledOrder = await tx.order.update({
      where: {
        id: orderId,
      },
      data: {
        status: OrderStatus.CANCELLED,
        isHeld: false,
        heldAt: null,
        heldByUserId: null,
        holdReason: null,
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

    await tx.orderLifecycleLog.create({
      data: {
        businessId,
        orderId,
        action: 'ORDER_CANCELLED',
        reason: cleanReason,
        performedByUserId: actorUserId,
        metadata: {
          source: 'ORDERS',
          previousStatus: order.status,
        },
      },
    });

    // Cancellation does not confirm guest departure. Preserve any active seating
    // or reservation using the same table-state authority as item cancellation.
    await this.refreshTableStateAfterOrderLifecycle(tx, businessId, cancelledOrder.tableId);

    return cancelledOrder;
  });
}

  private parseSelectedItemMovePayload(dto: Record<string, unknown>) {
    const mode = String(dto?.mode || 'TRANSFER').trim().toUpperCase();
    const targetTableId = this.cleanOptionalText(dto?.targetTableId, 80);
    const reason =
      this.cleanOptionalText(dto?.reason, 220) ||
      (mode === 'MERGE'
        ? 'Selected items merged to another table'
        : 'Selected items transferred to another table');
    const rawItems = Array.isArray(dto?.items) ? dto.items : [];
    const items = rawItems
      .map((raw) => {
        const row = raw as Record<string, unknown>;
        return {
          orderItemId: this.cleanOptionalText(row.orderItemId, 80),
          quantity: Math.floor(Number(row.quantity || 0)),
        };
      })
      .filter((item) => item.orderItemId && item.quantity > 0);
    return {
      mode: mode === 'MERGE' ? 'MERGE' : 'TRANSFER',
      targetTableId,
      reason,
      items,
    };
  }
  private appendLifecycleNote(existingNote: string | null | undefined, note: string) {
    const cleanExisting = String(existingNote || '').trim();
    return [cleanExisting, note].filter(Boolean).join(' | ').slice(0, 1000);
  }
  private async moveInventoryReservationsForOrderItem(
    tx: Prisma.TransactionClient,
    businessId: string,
    sourceOrderId: string,
    targetOrderId: string,
    sourceOrderItemId: string,
    targetOrderItemId: string,
    moveQuantity: number,
    originalQuantity: number,
  ) {
    if (moveQuantity <= 0 || originalQuantity <= 0) return;
    const reservations = await tx.inventoryStockReservation.findMany({
      where: {
        businessId,
        orderId: sourceOrderId,
        orderItemId: sourceOrderItemId,
        status: InventoryReservationStatus.DRAFT,
      },
    });
    if (reservations.length === 0) return;
    if (moveQuantity >= originalQuantity && sourceOrderItemId === targetOrderItemId) {
      await tx.inventoryStockReservation.updateMany({
        where: {
          businessId,
          orderId: sourceOrderId,
          orderItemId: sourceOrderItemId,
          status: InventoryReservationStatus.DRAFT,
        },
        data: {
          orderId: targetOrderId,
          note: 'Moved with selected item transfer/merge',
        },
      });
      return;
    }
    const moveRatio = new Prisma.Decimal(moveQuantity).div(originalQuantity);
    for (const reservation of reservations) {
      const originalReservationQty = new Prisma.Decimal(reservation.quantity);
      const movedReservationQty = originalReservationQty.mul(moveRatio);
      const remainingReservationQty = originalReservationQty.minus(movedReservationQty);
      if (movedReservationQty.lte(0)) continue;
      if (remainingReservationQty.lte(0)) {
        await tx.inventoryStockReservation.update({
          where: { id: reservation.id },
          data: {
            orderId: targetOrderId,
            orderItemId: targetOrderItemId,
            note: 'Moved with selected item transfer/merge',
          },
        });
        continue;
      }
      await tx.inventoryStockReservation.update({
        where: { id: reservation.id },
        data: {
          quantity: remainingReservationQty,
          note: this.appendLifecycleNote(
            reservation.note,
            'Adjusted after selected item transfer/merge',
          ),
        },
      });
      await tx.inventoryStockReservation.create({
        data: {
          businessId: reservation.businessId,
          orderId: targetOrderId,
          orderItemId: targetOrderItemId,
          menuItemId: reservation.menuItemId,
          inventoryItemId: reservation.inventoryItemId,
          quantity: movedReservationQty,
          unit: reservation.unit,
          status: reservation.status,
          note: 'Moved reservation with selected item transfer/merge',
        },
      });
    }
  }
  private async splitProductionTicketItemsForMove(
    tx: Prisma.TransactionClient,
    sourceOrderItemId: string,
    targetOrderItemId: string,
    moveQuantity: number,
  ) {
    if (moveQuantity <= 0 || sourceOrderItemId === targetOrderItemId) return;
    let remainingToMove = moveQuantity;
    const ticketItems = await tx.productionTicketItem.findMany({
      where: {
        orderItemId: sourceOrderItemId,
      },
      orderBy: {
        createdAt: 'asc',
      },
    });
    for (const ticketItem of ticketItems) {
      if (remainingToMove <= 0) break;
      const ticketQty = Math.max(0, Number(ticketItem.quantity || 0));
      if (ticketQty <= 0) continue;
      const movedTicketQty = Math.min(ticketQty, remainingToMove);
      const remainingTicketQty = ticketQty - movedTicketQty;
      if (remainingTicketQty <= 0) {
        await tx.productionTicketItem.update({
          where: { id: ticketItem.id },
          data: {
            orderItemId: targetOrderItemId,
            note: this.appendLifecycleNote(
              ticketItem.note,
              'Moved to target table/order',
            ),
          },
        });
      } else {
        await tx.productionTicketItem.update({
          where: { id: ticketItem.id },
          data: {
            quantity: remainingTicketQty,
            note: this.appendLifecycleNote(
              ticketItem.note,
              'Partially moved to target table/order',
            ),
          },
        });
        await tx.productionTicketItem.create({
          data: {
            productionTicketId: ticketItem.productionTicketId,
            orderItemId: targetOrderItemId,
            quantity: movedTicketQty,
            note: 'Moved quantity to target table/order',
          },
        });
      }
      remainingToMove -= movedTicketQty;
    }
  }
  private async reassignFullyMovedProductionTickets(
    tx: Prisma.TransactionClient,
    businessId: string,
    sourceOrderId: string,
    targetOrderId: string,
  ) {
    const sourceTickets = await tx.productionTicket.findMany({
      where: {
        businessId,
        orderId: sourceOrderId,
      },
      include: {
        items: {
          include: {
            orderItem: {
              select: {
                orderId: true,
              },
            },
          },
        },
      },
    });
    for (const ticket of sourceTickets) {
      if (ticket.items.length === 0) continue;
      const allTicketItemsMovedToTarget = ticket.items.every(
        (ticketItem) => ticketItem.orderItem.orderId === targetOrderId,
      );
      if (allTicketItemsMovedToTarget) {
        await tx.productionTicket.update({
          where: { id: ticket.id },
          data: {
            orderId: targetOrderId,
            cancelReason: this.appendLifecycleNote(
              ticket.cancelReason,
              `MOVED_TO_ORDER: ${targetOrderId}`,
            ),
          },
        });
      }
    }
  }
  private async refreshOrderStatusAfterItemMove(
    tx: Prisma.TransactionClient,
    businessId: string,
    orderId: string,
    actorUserId: string,
  ) {
    const order = await tx.order.findFirst({
      where: {
        id: orderId,
        businessId,
      },
      include: {
        taxInvoice: true,
      },
    });
    if (!order) return;
    if (
      order.status === OrderStatus.BILLED ||
      order.status === OrderStatus.SETTLED ||
      order.status === OrderStatus.COMPLETED ||
      order.taxInvoice
    ) {
      return;
    }
    const activeItemCount = await tx.orderItem.count({
      where: {
        businessId,
        orderId,
        status: {
          not: OrderItemStatus.CANCELLED,
        },
      },
    });
    if (activeItemCount <= 0) {
      await this.customerLoyaltyService.cancelReservedRedemptionsForOrderInTransaction(
        tx,
        businessId,
        actorUserId,
        orderId,
        'Order cancelled after all items were transferred or merged.',
      );
      await this.customerRewardsProgrammeService.cancelReservedEntitlementsForOrderInTransaction(
        tx,
        businessId,
        actorUserId,
        orderId,
        'Order cancelled after all items were transferred or merged.',
      );
      await tx.order.update({
        where: { id: orderId },
        data: {
          status: OrderStatus.CANCELLED,
          isHeld: false,
          heldAt: null,
          heldByUserId: null,
          holdReason: null,
        },
      });
      await this.refreshTableStateAfterOrderLifecycle(
        tx,
        businessId,
        order.tableId,
      );
      return;
    }
    const sentItemCount = await tx.orderItem.count({
      where: {
        businessId,
        orderId,
        status: OrderItemStatus.SENT,
      },
    });
    const nextStatus =
      sentItemCount > 0 ? OrderStatus.SENT_TO_KITCHEN : OrderStatus.OPEN;
    await tx.order.update({
      where: { id: orderId },
      data: {
        status: nextStatus,
      },
    });
    await this.refreshTableStateAfterOrderLifecycle(
      tx,
      businessId,
      order.tableId,
    );
  }

  private async createProductionMoveNoticeLogs(
    tx: Prisma.TransactionClient,
    businessId: string,
    sourceOrder: {
      id: string;
      orderNumber: number;
      tableId: string | null;
      table?: { name?: string | null } | null;
    },
    targetOrder: {
      id: string;
      orderNumber: number;
      tableId: string | null;
    },
    targetTable: {
      id: string;
      name?: string | null;
    },
    userId: string,
    reason: string,
    mode: 'TRANSFER' | 'MERGE',
    rawCandidates: Prisma.InputJsonObject[],
  ) {
    const candidates = rawCandidates
      .map((candidate) => ({
        sourceOrderItemId: String(candidate.sourceOrderItemId || ''),
        targetOrderItemId: String(candidate.targetOrderItemId || ''),
        itemName: String(candidate.itemName || 'Item'),
        quantity: Number(candidate.quantity || 0),
      }))
      .filter(
        (candidate) =>
          candidate.sourceOrderItemId &&
          candidate.targetOrderItemId &&
          candidate.quantity > 0,
      );
    if (candidates.length === 0) return [] as Prisma.InputJsonObject[];
    const lookupItemIds = [
      ...new Set(
        candidates.flatMap((candidate) => [
          candidate.sourceOrderItemId,
          candidate.targetOrderItemId,
        ]),
      ),
    ];
    const ticketItems = await tx.productionTicketItem.findMany({
      where: {
        orderItemId: {
          in: lookupItemIds,
        },
      },
      include: {
        productionTicket: {
          include: {
            department: true,
          },
        },
      },
      orderBy: {
        createdAt: 'asc',
      },
    });
    const grouped = new Map<
      string,
      {
        sourceTicketId: string;
        sourceTicketNumber: number;
        ticketType: string;
        departmentId: string;
        departmentName: string | null;
        items: Prisma.InputJsonObject[];
      }
    >();
    for (const candidate of candidates) {
      const ticketItem =
        ticketItems.find(
          (entry) =>
            entry.orderItemId === candidate.targetOrderItemId &&
            !String(entry.productionTicket.cancelReason || '').startsWith('CANCEL_NOTICE'),
        ) ||
        ticketItems.find(
          (entry) =>
            entry.orderItemId === candidate.sourceOrderItemId &&
            !String(entry.productionTicket.cancelReason || '').startsWith('CANCEL_NOTICE'),
        );
      if (!ticketItem) continue;
      const sourceTicket = ticketItem.productionTicket;
      const key = [
        sourceTicket.id,
        mode,
        sourceOrder.id,
        targetOrder.id,
      ].join(':');
      const existing =
        grouped.get(key) ||
        {
          sourceTicketId: sourceTicket.id,
          sourceTicketNumber: sourceTicket.ticketNumber,
          ticketType: String(sourceTicket.ticketType),
          departmentId: sourceTicket.departmentId,
          departmentName: sourceTicket.department?.name || null,
          items: [],
        };
      existing.items.push({
        sourceOrderItemId: candidate.sourceOrderItemId,
        targetOrderItemId: candidate.targetOrderItemId,
        itemName: candidate.itemName,
        quantity: candidate.quantity,
      } as Prisma.InputJsonObject);
      grouped.set(key, existing);
    }
    if (grouped.size === 0) return [] as Prisma.InputJsonObject[];
    const notices: Prisma.InputJsonObject[] = [];
    const now = new Date();
    for (const group of grouped.values()) {
      const notice = {
        noticeKind: 'TABLE_MOVE_NOTICE',
        action: mode,
        ticketType: group.ticketType,
        departmentId: group.departmentId,
        departmentName: group.departmentName,
        sourceTicketId: group.sourceTicketId,
        sourceTicketNumber: group.sourceTicketNumber,
        sourceOrderId: sourceOrder.id,
        sourceOrderNumber: sourceOrder.orderNumber,
        targetOrderId: targetOrder.id,
        targetOrderNumber: targetOrder.orderNumber,
        fromTableId: sourceOrder.tableId,
        fromTableName: sourceOrder.table?.name || 'Source table',
        toTableId: targetTable.id,
        toTableName: targetTable.name || 'Target table',
        reason,
        performedByUserId: userId,
        createdAt: now.toISOString(),
        items: group.items,
      } as Prisma.InputJsonObject;
      await tx.orderLifecycleLog.create({
        data: {
          businessId,
          orderId: sourceOrder.id,
          action: 'KOT_BOT_MOVE_NOTICE',
          fromTableId: sourceOrder.tableId,
          toTableId: targetTable.id,
          sourceOrderId: sourceOrder.id,
          targetOrderId: targetOrder.id,
          reason,
          performedByUserId: userId,
          metadata: notice,
        },
      });
      notices.push(notice);
    }
    return notices;
  }
  private async assertNoActiveLinkedReservationForMove(
    tx: Prisma.TransactionClient, businessId: string, orderId: string, tableId: string,
  ) {
    const seating = await tx.orderLifecycleLog.findFirst({
      where: { businessId, orderId, action: { in: ['RESERVATION_SEATED_WITH_ORDER', 'RESERVATION_ORDER_CONTINUED'] } },
      select: { metadata: true },
    });
    const metadata = seating?.metadata;
    if (!metadata || typeof metadata !== 'object' || Array.isArray(metadata) || typeof metadata.reservationId !== 'string') return;
    const linked = await tx.tableReservation.findFirst({
      where: { id: metadata.reservationId, businessId, tableId, status: 'SEATED' }, select: { id: true },
    });
    if (linked) throw new ConflictException('This order is linked to a seated reservation. Moving its table or items is not available until reservation-aware transfer is implemented.');
  }

  async moveSelectedOrderItemsBetweenTables(
    businessId: string,
    sourceOrderId: string,
    userId: string,
    role: string,
    dto: Record<string, unknown>,
  ) {
    const payload = this.parseSelectedItemMovePayload(dto);
    if (!payload.targetTableId) {
      throw new BadRequestException('Target table is required');
    }
    if (payload.items.length === 0) {
      throw new BadRequestException('Select at least one item to transfer or merge');
    }
    if (!['OWNER', 'MANAGER'].includes(String(role || '').toUpperCase())) {
      throw new ForbiddenException('Only owner or manager can transfer or merge table items');
    }
    return this.prisma.$transaction(async (tx: Prisma.TransactionClient) => {
      await tx.$queryRaw(
        Prisma.sql`
          SELECT "id"
          FROM "Order"
          WHERE "id" = ${sourceOrderId}
            AND "businessId" = ${businessId}
          FOR UPDATE
        `,
      );

      const sourceLockRef = await tx.order.findFirst({
        where: {
          id: sourceOrderId,
          businessId,
        },
        select: {
          tableId: true,
        },
      });

      if (!sourceLockRef) {
        throw new NotFoundException('Source order not found');
      }

      if (!sourceLockRef.tableId) {
        throw new BadRequestException('Only table orders can be moved');
      }

      // R36-P1: until a reservation-aware move is implemented, never orphan
      // the active reservation by moving its linked dining order's items.
      await this.assertNoActiveLinkedReservationForMove(tx, businessId, sourceOrderId, sourceLockRef.tableId);
      await this.acquireTableOperationalLocks(
        tx,
        businessId,
        [sourceLockRef.tableId, payload.targetTableId],
      );

      const sourceOrder = await tx.order.findFirst({
        where: {
          id: sourceOrderId,
          businessId,
        },
        include: {
          table: true,
          taxInvoice: true,
        },
      });
      if (!sourceOrder) {
        throw new NotFoundException('Source order not found');
      }
      if (!sourceOrder.tableId) {
        throw new BadRequestException('Only table orders can be moved');
      }
      if (sourceOrder.isHeld) {
        throw new BadRequestException({
          code: 'ORDER_HELD_RESUME_REQUIRED',
          message: 'Resume this held order before transferring or merging items.',
        });
      }
      if (sourceOrder.tableId === payload.targetTableId) {
        throw new BadRequestException('Source and target table cannot be same');
      }
      if (
        sourceOrder.status === OrderStatus.CANCELLED ||
        sourceOrder.status === OrderStatus.SETTLED ||
        sourceOrder.status === OrderStatus.COMPLETED ||
        sourceOrder.status === OrderStatus.BILLED ||
        sourceOrder.taxInvoice
      ) {
        throw new BadRequestException('Closed, billed, settled, or final-invoiced orders cannot be changed');
      }
      const sourcePaymentCount = await tx.paymentReceipt.count({
        where: {
          businessId,
          orderId: sourceOrderId,
        },
      });
      if (sourcePaymentCount > 0) {
        throw new BadRequestException('Orders with payment records cannot be transferred or merged');
      }
      if (sourceOrder.businessDayId) {
        const businessDay = await tx.businessDay.findFirst({
          where: {
            id: sourceOrder.businessDayId,
            businessId,
          },
          select: {
            id: true,
            status: true,
          },
        });
        if (!businessDay || businessDay.status !== BusinessDayStatus.OPEN) {
          throw new BadRequestException('Only current open-day orders can be transferred or merged');
        }
      }
      const sourceOutletId = this.cleanOptionalText(sourceOrder.table?.outletId, 120);
      if (!sourceOutletId) {
        throw new BadRequestException({
          code: 'ORDER_OUTLET_CONTEXT_INVALID',
          message: 'The source table is not attached to an outlet and cannot be transferred.',
        });
      }
      const targetTable = await tx.restaurantTable.findFirst({
        where: {
          id: payload.targetTableId,
          businessId,
          outletId: sourceOutletId,
        },
      });
      if (!targetTable) {
        throw new NotFoundException('Target table not found');
      }
      const targetReservation = await tx.tableReservation.findFirst({
        where: {
          businessId,
          tableId: payload.targetTableId,
          status: {
            in: ['RESERVED', 'SEATED'],
          },
        },
        select: {
          id: true,
          status: true,
        },
      });

      if (targetReservation) {
        throw new BadRequestException(
          targetReservation.status === 'SEATED'
            ? 'Target table is already seated'
            : 'Target table is reserved',
        );
      }
      let targetOrder = await tx.order.findFirst({
        where: {
          businessId,
          tableId: payload.targetTableId,
          businessDayId: sourceOrder.businessDayId || undefined,
          status: {
            in: [OrderStatus.OPEN, OrderStatus.SENT_TO_KITCHEN],
          },
          items: {
            some: {
              status: {
                not: OrderItemStatus.CANCELLED,
              },
            },
          },
        },
        orderBy: {
          updatedAt: 'desc',
        },
      });
      if (payload.mode === 'TRANSFER' && targetOrder) {
        throw new BadRequestException('Target table already has an active order. Use Merge mode instead.');
      }
      if (payload.mode === 'MERGE' && !targetOrder) {
        throw new BadRequestException('Target table has no active order. Use Transfer mode instead.');
      }
      if (!targetOrder) {
        await this.acquireTransactionLock(
          tx,
          `orders:sequence:${businessId}`,
        );

        const lastOrder = await tx.order.findFirst({
          where: { businessId },
          orderBy: { orderNumber: 'desc' },
          select: { orderNumber: true },
        });
        targetOrder = await tx.order.create({
          data: {
            businessId,
            businessDayId: sourceOrder.businessDayId,
            tableId: targetTable.id,
            orderNumber: (lastOrder?.orderNumber ?? 0) + 1,
            status: OrderStatus.OPEN,
            customerName: sourceOrder.customerName,
            customerPhone: sourceOrder.customerPhone,
            note: this.appendLifecycleNote(
              null,
              `Created by selected item transfer from ${sourceOrder.table?.name || 'source table'}`,
            ),
          },
        });
      }
      const requestedByItemId = new Map<string, number>();
      for (const requested of payload.items) {
        requestedByItemId.set(
          requested.orderItemId,
          (requestedByItemId.get(requested.orderItemId) ?? 0) + requested.quantity,
        );
      }
      const sourceItems = await tx.orderItem.findMany({
        where: {
          businessId,
          orderId: sourceOrderId,
          id: {
            in: [...requestedByItemId.keys()],
          },
          status: {
            not: OrderItemStatus.CANCELLED,
          },
        },
        include: {
          menuItem: true,
        },
      });
      if (sourceItems.length !== requestedByItemId.size) {
        throw new BadRequestException('One or more selected items are not available for movement');
      }

      const activeChargeTreatments =
        await loadActiveOrderItemChargeTreatments(
          tx,
          businessId,
          sourceOrderId,
        );
      const treatedMoveItem = sourceItems.find((item) =>
        activeChargeTreatments.has(item.id),
      );

      if (treatedMoveItem) {
        throw new BadRequestException({
          code: 'ORDER_ITEM_CHARGE_TREATMENT_MOVE_BLOCKED',
          message:
            'Restore Non-Chargeable / Complimentary items to Chargeable before transferring or merging them to another table.',
          orderItemId: treatedMoveItem.id,
        });
      }

      const itemMoves: Prisma.InputJsonObject[] = [];
      const moveNoticeCandidates: Prisma.InputJsonObject[] = [];
      for (const sourceItem of sourceItems) {
        const requestedQty = requestedByItemId.get(sourceItem.id) ?? 0;
        const moveQty = Math.min(requestedQty, Number(sourceItem.quantity || 0));
        if (moveQty <= 0) {
          throw new BadRequestException('Move quantity must be greater than zero');
        }
        if (moveQty > sourceItem.quantity) {
          throw new BadRequestException('Move quantity cannot exceed item quantity');
        }
        const sourceItemOriginalQty = Number(sourceItem.quantity || 0);
        const unitPrice = new Prisma.Decimal(sourceItem.unitPrice);
        const moveTotal = unitPrice.mul(moveQty);
        const remainingQty = sourceItemOriginalQty - moveQty;
        const moveNote = [
          `${payload.mode === 'MERGE' ? 'MERGED' : 'TRANSFERRED'}_IN`,
          `FROM_ORDER: ${sourceOrder.orderNumber}`,
          `FROM_TABLE: ${sourceOrder.table?.name || sourceOrder.tableId}`,
          `TO_TABLE: ${targetTable.name}`,
          `REASON: ${payload.reason}`,
          `MOVED_BY: ${userId}`,
          `MOVED_AT: ${new Date().toISOString()}`,
          `SOURCE_ITEM: ${sourceItem.id}`,
        ].join(' | ');
        let targetOrderItemId = sourceItem.id;
        if (remainingQty <= 0) {
          await tx.orderItem.update({
            where: { id: sourceItem.id },
            data: {
              orderId: targetOrder.id,
              totalPrice: moveTotal,
              note: this.appendLifecycleNote(sourceItem.note, moveNote),
            },
          });
        } else {
          await tx.orderItem.update({
            where: { id: sourceItem.id },
            data: {
              quantity: remainingQty,
              totalPrice: unitPrice.mul(remainingQty),
              note: this.appendLifecycleNote(
                sourceItem.note,
                `${payload.mode === 'MERGE' ? 'MERGED' : 'TRANSFERRED'}_OUT_QTY: ${moveQty} | TO_TABLE: ${targetTable.name} | REASON: ${payload.reason}`,
              ),
            },
          });
          const targetOrderItem = await tx.orderItem.create({
            data: {
              businessId,
              orderId: targetOrder.id,
              menuItemId: sourceItem.menuItemId,
              customName: sourceItem.customName,
              customCategoryName: sourceItem.customCategoryName,
              customDepartmentName: sourceItem.customDepartmentName,
              customTicketType: sourceItem.customTicketType,
              customReason: sourceItem.customReason,
              customCreatedByUserId: sourceItem.customCreatedByUserId,
              quantity: moveQty,
              unitPrice: sourceItem.unitPrice,
              totalPrice: moveTotal,
              hsCodeSnapshot: sourceItem.hsCodeSnapshot,
              ...this.copyOrderItemVatSnapshot(sourceItem),
              note: moveNote,
              status: sourceItem.status,
            },
          });
          targetOrderItemId = targetOrderItem.id;
          await this.splitProductionTicketItemsForMove(
            tx,
            sourceItem.id,
            targetOrderItem.id,
            moveQty,
          );
        }
        await this.moveInventoryReservationsForOrderItem(
          tx,
          businessId,
          sourceOrderId,
          targetOrder.id,
          sourceItem.id,
          targetOrderItemId,
          moveQty,
          sourceItemOriginalQty,
        );
        itemMoves.push({
          sourceOrderItemId: sourceItem.id,
          targetOrderItemId,
          itemName: sourceItem.customName || sourceItem.menuItem?.name || 'Item',
          quantity: moveQty,
          originalQuantity: sourceItemOriginalQty,
          status: sourceItem.status,
        });
        if (sourceItem.status === OrderItemStatus.SENT) {
          moveNoticeCandidates.push({
            sourceOrderItemId: sourceItem.id,
            targetOrderItemId,
            itemName: sourceItem.customName || sourceItem.menuItem?.name || 'Item',
            quantity: moveQty,
            status: sourceItem.status,
          } as Prisma.InputJsonObject);
        }
      }
      await this.reassignFullyMovedProductionTickets(
        tx,
        businessId,
        sourceOrderId,
        targetOrder.id,
      );
      await this.refreshOrderStatusAfterItemMove(
        tx,
        businessId,
        sourceOrderId,
        userId,
      );
      await this.refreshOrderStatusAfterItemMove(
        tx,
        businessId,
        targetOrder.id,
        userId,
      );
      const productionMoveNotices = await this.createProductionMoveNoticeLogs(
        tx,
        businessId,
        sourceOrder,
        targetOrder,
        targetTable,
        userId,
        payload.reason,
        payload.mode === 'MERGE' ? 'MERGE' : 'TRANSFER',
        moveNoticeCandidates,
      );
      await tx.orderLifecycleLog.create({
        data: {
          businessId,
          orderId: sourceOrderId,
          action: payload.mode === 'MERGE' ? 'MERGE_ITEMS' : 'TRANSFER_ITEMS',
          fromTableId: sourceOrder.tableId,
          toTableId: targetTable.id,
          sourceOrderId,
          targetOrderId: targetOrder.id,
          reason: payload.reason,
          performedByUserId: userId,
          metadata: {
            mode: payload.mode,
            sourceOrderNumber: sourceOrder.orderNumber,
            targetOrderNumber: targetOrder.orderNumber,
            sourceTableName: sourceOrder.table?.name || null,
            targetTableName: targetTable.name,
            itemMoves,
          } as Prisma.InputJsonObject,
        },
      });
      const freshSourceOrder = await tx.order.findFirst({
        where: {
          id: sourceOrderId,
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
      const freshTargetOrder = await tx.order.findFirst({
        where: {
          id: targetOrder.id,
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
      return {
        mode: payload.mode,
        sourceOrder: freshSourceOrder,
        targetOrder: freshTargetOrder,
        movedItems: itemMoves,
        productionNotices: productionMoveNotices,
      };
    });
  }
  // A whole seated session is not an item merge. Keep the same order, tickets,
  // inventory reservations and commercial records; only change table ownership.
  private async transferSeatedDiningSession(
    businessId: string, orderId: string, userId: string, role: string,
    dto: Record<string, unknown>,
  ) {
    if (!['OWNER', 'MANAGER'].includes(String(role || '').toUpperCase()) || !userId) {
      throw new ForbiddenException('Only owner or manager can transfer seated table orders');
    }
    const sourceId = this.cleanOptionalText(dto.sourceTableId, 80);
    const targetId = this.cleanOptionalText(dto.targetTableId, 80);
    const reservationId = this.cleanOptionalText(dto.expectedReservationId, 80);
    const outletId = this.cleanOptionalText(dto.outletId, 120);
    const version = typeof dto.orderVersion === 'string' ? Date.parse(dto.orderVersion) : NaN;
    const reason = this.cleanOptionalText(dto.reason, 220) || 'Guests moved to another table';
    if (!sourceId || !targetId || sourceId === targetId || !reservationId || !outletId || !Number.isFinite(version)) {
      throw new BadRequestException('Refresh the order and confirm a different destination table.');
    }
    return this.prisma.$transaction(async (tx: Prisma.TransactionClient) => {
      // Shared outlet lock protects service/clearance/Day Out; sorted table locks
      // protect reservation creation and movement; dispatch lock protects ticket issuance.
      await this.acquireTransactionLock(tx, `SOFTZENO:BUSINESS_DAY_OUTLET:${businessId}:${outletId}`);
      await this.acquireTableOperationalLocks(tx, businessId, [sourceId, targetId]);
      await this.acquireTransactionLock(tx, `orders:production-dispatch:${businessId}:${orderId}`);
      await tx.$queryRaw(Prisma.sql`SELECT "id" FROM "Order" WHERE "id" = ${orderId} AND "businessId" = ${businessId} FOR UPDATE`);
      const order = await tx.order.findFirst({
        where: { id: orderId, businessId, tableId: sourceId, businessDay: { outletId } },
        include: { table: true, businessDay: true, taxInvoice: true, items: true },
      });
      if (!order || order.updatedAt.getTime() !== version) {
        throw new ConflictException('Order or table changed. Refresh and reopen the transfer.');
      }
      if (order.orderOrigin === 'ROOM_SERVICE' || order.table?.outletId !== outletId ||
          order.businessDay?.status !== BusinessDayStatus.OPEN || order.isHeld ||
          order.status !== OrderStatus.SENT_TO_KITCHEN || order.taxInvoice ||
          order.items.some(item => item.status === OrderItemStatus.PENDING) ||
          !order.items.some(item => item.status === OrderItemStatus.SENT)) {
        throw new ConflictException('Only an unbilled, active seated order with placed items and no pending drafts can be moved.');
      }
      if (await tx.paymentReceipt.count({ where: { businessId, orderId } })) {
        throw new ConflictException('Orders with payment records cannot be transferred.');
      }
      const setting = await tx.outletModuleSetting.findUnique({
        where: { outletId_moduleKey: { outletId, moduleKey: PlatformModuleKey.OPERATIONS } }, select: { config: true },
      });
      const config = setting?.config && typeof setting.config === 'object' && !Array.isArray(setting.config)
        ? setting.config as Record<string, unknown> : {};
      if (this.normalizeOrderHandlingPolicy(config.orderHandlingPolicy) === 'ASSIGNED_ATTENDANT_ONLY' &&
          order.assignedAttendantUserId && order.assignedAttendantUserId !== userId) {
        throw new ForbiddenException('Reassign the order attendant before transferring this dining session.');
      }
      const link = await tx.orderLifecycleLog.findFirst({
        where: { businessId, orderId, action: { in: ['RESERVATION_SEATED_WITH_ORDER', 'RESERVATION_ORDER_CONTINUED'] } },
        orderBy: { createdAt: 'desc' }, select: { metadata: true },
      });
      const meta = link?.metadata;
      if (!meta || typeof meta !== 'object' || Array.isArray(meta) || meta.reservationId !== reservationId) {
        throw new ConflictException('This order has no verified reservation association. Refresh and review before moving.');
      }
      const reservation = await tx.tableReservation.findFirst({ where: {
        id: reservationId, businessId, tableId: sourceId, status: 'SEATED', table: { outletId },
      } });
      if (!reservation) throw new ConflictException('The seated reservation changed. Refresh and review.');
      // Lock physical table rows in deterministic order as well as lifecycle locks.
      for (const tableId of [sourceId, targetId].sort()) {
        await tx.$queryRaw(Prisma.sql`SELECT "id" FROM "RestaurantTable" WHERE "id" = ${tableId} AND "businessId" = ${businessId} AND "outletId" = ${outletId} FOR UPDATE`);
      }
      const source = await tx.restaurantTable.findFirst({ where: { id: sourceId, businessId, outletId, area: { isActive: true, businessId, outletId } } });
      const target = await tx.restaurantTable.findFirst({ where: { id: targetId, businessId, outletId, area: { isActive: true, businessId, outletId } } });
      if (!source || !target || String(source.status).toUpperCase() !== 'OCCUPIED' || String(target.status).toUpperCase() !== 'FREE') {
        throw new ConflictException('Source or destination availability changed. Refresh and choose a free table.');
      }
      if (target.seats < Math.max(reservation.guests, order.coverCount || 0)) {
        throw new BadRequestException('The destination does not have enough seats.');
      }
      const activeStatuses = [OrderStatus.OPEN, OrderStatus.SENT_TO_KITCHEN, OrderStatus.BILLED, OrderStatus.SETTLED];
      const [otherOrders, otherReservations] = await Promise.all([
        tx.order.count({ where: { businessId, tableId: { in: [sourceId, targetId] }, id: { not: orderId }, status: { in: activeStatuses } } }),
        tx.tableReservation.count({ where: { businessId, tableId: { in: [sourceId, targetId] }, id: { not: reservationId }, status: { in: ['RESERVED', 'SEATED'] } } }),
      ]);
      if (otherOrders || otherReservations) throw new ConflictException('Another reservation or unresolved order exists on these tables.');
      const tickets = await tx.productionTicket.findMany({ where: { businessId, orderId }, include: {
        department: true, items: { include: { orderItem: { include: { menuItem: true } } } },
      } });
      await tx.tableReservation.update({ where: { id: reservationId }, data: { tableId: targetId } });
      const moved = await tx.order.update({ where: { id: orderId }, data: { tableId: targetId }, include: {
        table: true, taxInvoice: true,
        createdByUser: { select: { id: true, name: true, email: true } },
        assignedAttendantUser: { select: { id: true, name: true, email: true } },
        items: { include: { menuItem: { include: { category: true, department: true } } } },
        productionTickets: { include: { department: true, items: { include: { orderItem: { include: { menuItem: true } } } } } },
      } });
      await tx.restaurantTable.update({ where: { id: targetId }, data: { status: 'Occupied' } });
      await tx.restaurantTable.update({ where: { id: sourceId }, data: { status: 'Free' } });
      await tx.orderLifecycleLog.create({ data: {
        businessId, orderId, action: 'TRANSFER_TABLE', fromTableId: sourceId, toTableId: targetId,
        sourceOrderId: orderId, targetOrderId: orderId, reason, performedByUserId: userId,
        metadata: { transferMode: 'SEATED_SESSION', reservationId, outletId, orderNumber: order.orderNumber,
          sourceTableName: source.name, targetTableName: target.name, transferReason: reason },
      } });
      const productionNotices: Prisma.InputJsonObject[] = [];
      for (const ticket of tickets) {
        if (ticket.status === ProductionTicketStatus.CANCELLED || String(ticket.cancelReason || '').startsWith('CANCEL_NOTICE')) continue;
        const items = ticket.items.filter(item => item.orderItem.status === OrderItemStatus.SENT && item.status !== ProductionTicketItemStatus.CANCEL_CONFIRMED && item.quantity > 0).map(item => ({
          sourceOrderItemId: item.orderItemId, targetOrderItemId: item.orderItemId,
          itemName: item.orderItem.menuItem?.name || item.orderItem.customName || 'Item', quantity: item.quantity,
        }));
        if (!items.length) continue;
        const notice: Prisma.InputJsonObject = { noticeKind: 'TABLE_MOVE_NOTICE', action: 'TRANSFER',
          ticketType: ticket.ticketType, departmentId: ticket.departmentId, departmentName: ticket.department?.name || null,
          sourceTicketId: ticket.id, sourceTicketNumber: ticket.ticketNumber, sourceOrderId: orderId, targetOrderId: orderId,
          sourceOrderNumber: order.orderNumber, targetOrderNumber: order.orderNumber, fromTableId: sourceId, fromTableName: source.name,
          toTableId: targetId, toTableName: target.name, reason, performedByUserId: userId, createdAt: new Date().toISOString(), items };
        await tx.orderLifecycleLog.create({ data: { businessId, orderId, action: 'KOT_BOT_MOVE_NOTICE', fromTableId: sourceId,
          toTableId: targetId, sourceOrderId: orderId, targetOrderId: orderId, reason, performedByUserId: userId, metadata: notice } });
        productionNotices.push(notice);
      }
      return { order: await this.enrichOrderWithChargeTreatments(moved, tx), productionNotices };
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
  }

  async transferOrderToTable(
    businessId: string,
    orderId: string,
    userId: string,
    role: string,
    dto: Record<string, unknown>,
  ) {
    if (dto?.mode === 'SEATED_SESSION') {
      return this.transferSeatedDiningSession(businessId, orderId, userId, role, dto);
    }
    const targetTableId = this.cleanOptionalText(dto?.targetTableId, 80);
    const reason =
      this.cleanOptionalText(dto?.reason, 220) ||
      'Customer moved to another table';
    if (!targetTableId) {
      throw new BadRequestException('Target table is required');
    }
    if (!['OWNER', 'MANAGER'].includes(String(role || '').toUpperCase())) {
      throw new ForbiddenException('Only owner or manager can transfer table orders');
    }
    return this.prisma.$transaction(async (tx: Prisma.TransactionClient) => {
      const sourceLockRef = await tx.order.findFirst({
        where: {
          id: orderId,
          businessId,
        },
        select: {
          tableId: true,
        },
      });

      if (!sourceLockRef) {
        throw new NotFoundException('Order not found');
      }

      if (!sourceLockRef.tableId) {
        throw new BadRequestException('Only table orders can be transferred');
      }

      await this.acquireTableOperationalLocks(
        tx,
        businessId,
        [sourceLockRef.tableId, targetTableId],
      );

      const order = await tx.order.findFirst({
        where: {
          id: orderId,
          businessId,
        },
        include: {
          table: true,
          items: true,
          taxInvoice: true,
        },
      });
      if (!order) {
        throw new NotFoundException('Order not found');
      }
      if (!order.tableId) {
        throw new BadRequestException('Only table orders can be transferred');
      }
      await this.assertNoActiveLinkedReservationForMove(tx, businessId, orderId, order.tableId);
      if (order.isHeld) {
        throw new BadRequestException({
          code: 'ORDER_HELD_RESUME_REQUIRED',
          message: 'Resume this held order before transferring it to another table.',
        });
      }
      if (order.tableId === targetTableId) {
        throw new BadRequestException('Source and target table cannot be same');
      }
      if (
        order.status === OrderStatus.CANCELLED ||
        order.status === OrderStatus.SETTLED ||
        order.status === OrderStatus.COMPLETED
      ) {
        throw new BadRequestException('Closed, settled, completed, or cancelled orders cannot be transferred');
      }
      if (order.status === OrderStatus.BILLED || order.taxInvoice) {
        throw new BadRequestException('Final invoiced/billed orders cannot be transferred');
      }
      if (order.businessDayId) {
        const businessDay = await tx.businessDay.findFirst({
          where: {
            id: order.businessDayId,
            businessId,
          },
          select: {
            id: true,
            status: true,
            businessDate: true,
          },
        });
        if (!businessDay || businessDay.status !== BusinessDayStatus.OPEN) {
          throw new BadRequestException('Only current open-day orders can be transferred');
        }
      }
      const paymentCount = await tx.paymentReceipt.count({
        where: {
          businessId,
          orderId,
        },
      });
      if (paymentCount > 0) {
        throw new BadRequestException('Orders with payment records cannot be transferred');
      }
      const sourceOutletId = this.cleanOptionalText(order.table?.outletId, 120);
      if (!sourceOutletId) {
        throw new BadRequestException({
          code: 'ORDER_OUTLET_CONTEXT_INVALID',
          message: 'The source table is not attached to an outlet and cannot be transferred.',
        });
      }
      const targetTable = await tx.restaurantTable.findFirst({
        where: {
          id: targetTableId,
          businessId,
          outletId: sourceOutletId,
        },
      });
      if (!targetTable) {
        throw new NotFoundException('Target table not found');
      }
      const targetActiveOrder = await tx.order.findFirst({
        where: {
          businessId,
          tableId: targetTableId,
          OR: [
            {
              status: OrderStatus.SENT_TO_KITCHEN,
            },
            {
              status: OrderStatus.BILLED,
            },
            {
              status: OrderStatus.SETTLED,
              productionTickets: {
                some: {
                  status: {
                    in: [
                      ProductionTicketStatus.PENDING,
                      ProductionTicketStatus.PRINTED,
                      ProductionTicketStatus.IN_PROGRESS,
                    ],
                  },
                },
              },
            },
            {
              status: OrderStatus.OPEN,
              items: {
                some: {
                  status: {
                    not: OrderItemStatus.CANCELLED,
                  },
                },
              },
            },
          ],
        },
        select: {
          id: true,
          orderNumber: true,
          status: true,
        },
      });
      if (targetActiveOrder) {
        throw new BadRequestException(
          `Target table already has active order #${targetActiveOrder.orderNumber} (${targetActiveOrder.status})`,
        );
      }
      const targetReservation = await tx.tableReservation.findFirst({
        where: {
          businessId,
          tableId: targetTableId,
          status: {
            in: ['RESERVED', 'SEATED'],
          },
        },
        select: {
          id: true,
          status: true,
        },
      });

      if (targetReservation) {
        throw new BadRequestException(
          targetReservation.status === 'SEATED'
            ? 'Target table is already seated'
            : 'Target table is reserved',
        );
      }
      const targetRawStatus = String(targetTable.status || '').trim().toUpperCase();
      if (targetRawStatus === 'BILLED' || targetRawStatus === 'RESERVED') {
        throw new BadRequestException('Target table is not available for transfer');
      }
      const sourceTableId = order.tableId;
      const sourceTableName = order.table?.name || 'Source table';
      const targetTableName = targetTable.name || 'Target table';
      const nextTargetStatus =
        order.status === OrderStatus.SENT_TO_KITCHEN ||
        order.items.some((item) => item.status !== OrderItemStatus.CANCELLED)
          ? 'Occupied'
          : 'Free';
      const transferredOrder = await tx.order.update({
        where: {
          id: orderId,
        },
        data: {
          tableId: targetTableId,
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
      await tx.restaurantTable.update({
        where: {
          id: targetTableId,
        },
        data: {
          status: nextTargetStatus,
        },
      });
      await this.refreshTableStateAfterOrderLifecycle(
        tx,
        businessId,
        sourceTableId,
      );
      await tx.orderLifecycleLog.create({
        data: {
          businessId,
          orderId,
          action: 'TRANSFER_TABLE',
          fromTableId: sourceTableId,
          toTableId: targetTableId,
          reason,
          performedByUserId: userId,
          metadata: {
            orderNumber: order.orderNumber,
            orderStatus: order.status,
            sourceTableName,
            targetTableName,
            transferReason: reason,
          },
        },
      });
      return this.enrichOrderWithChargeTreatments(
        transferredOrder,
        tx,
      );
    });
  }
  async discardTakeawayIntake(
    businessId: string,
    id: string,
    actorUserId: string,
    dto: DiscardTakeawayIntakeDto,
  ) {
    const cleanReason = String(dto.reason || '').trim();
    if (cleanReason.length < 3) {
      throw new BadRequestException({
        code: 'TAKEAWAY_DISCARD_REASON_REQUIRED',
        message: 'Enter a reason before discarding this Take-away / Delivery intake.',
      });
    }

    await this.prisma.$transaction(
      async (tx: Prisma.TransactionClient) => {
        await tx.$queryRaw(
          Prisma.sql`
            SELECT "id"
            FROM "Order"
            WHERE "id" = ${id}
              AND "businessId" = ${businessId}
            FOR UPDATE
          `,
        );

        const order = await tx.order.findFirst({
          where: { id, businessId },
          include: {
            taxInvoice: { select: { id: true, status: true } },
          },
        });
        if (!order) {
          throw new NotFoundException('Take-away order not found.');
        }
        if (order.tableId) {
          throw new BadRequestException({
            code: 'TAKEAWAY_DISCARD_TABLE_ORDER_INVALID',
            message: 'Only Take-away / Delivery intake can be discarded from this queue.',
          });
        }
        if (order.takeawayArchivedAt) {
          throw new BadRequestException({
            code: 'TAKEAWAY_ALREADY_ARCHIVED',
            message: 'This Take-away / Delivery record is already archived from the queue.',
          });
        }
        // TA-C3: discard authority is based on irreversible history, not a
        // possibly stale/derived order status. Empty or pending-only Take-away
        // orders may be deleted even if an earlier UI transition left the
        // status non-OPEN. Fiscal, payment, production and sent-item history
        // remain hard blockers below.
        const [activeItems, productionTicketCount, paymentReceiptCount] =
          await Promise.all([
            tx.orderItem.findMany({
              where: {
                businessId,
                orderId: id,
                status: { not: OrderItemStatus.CANCELLED },
                quantity: { gt: 0 },
              },
              select: {
                id: true,
                status: true,
                quantity: true,
                unitPrice: true,
                menuItemId: true,
                customName: true,
                menuItem: { select: { name: true } },
              },
            }),
            tx.productionTicket.count({ where: { businessId, orderId: id } }),
            tx.paymentReceipt.count({ where: { businessId, orderId: id } }),
          ]);

        const nonPendingItems = activeItems.filter(
          (item) => item.status !== OrderItemStatus.PENDING,
        );
        if (
          order.taxInvoice ||
          productionTicketCount > 0 ||
          paymentReceiptCount > 0 ||
          nonPendingItems.length > 0
        ) {
          throw new BadRequestException({
            code: 'TAKEAWAY_DISCARD_OPERATIONAL_HISTORY_EXISTS',
            message:
              'This order already has production or financial history. Use the governed cancellation, billing, or reversal flow instead of discarding it.',
            orderStatus: order.status,
            productionTicketCount,
            paymentReceiptCount,
            nonPendingItemCount: nonPendingItems.length,
            hasTaxInvoice: Boolean(order.taxInvoice),
          });
        }

        const discardedItems = activeItems.map((item) => ({
          orderItemId: item.id,
          menuItemId: item.menuItemId || null,
          name: item.menuItem?.name || item.customName || 'Order item',
          quantity: Number(item.quantity || 0),
          unitPrice: Number(item.unitPrice || 0),
        }));

        if (discardedItems.length > 0) {
          await tx.orderItem.deleteMany({
            where: {
              businessId,
              orderId: id,
              status: OrderItemStatus.PENDING,
            },
          });
        }

        await this.releaseInventoryReservations(tx, businessId, id);
        await this.customerLoyaltyService.cancelReservedRedemptionsForOrderInTransaction(
          tx,
          businessId,
          actorUserId,
          id,
          'Take-away / Delivery intake discarded before production or billing.',
        );
        await this.customerRewardsProgrammeService.cancelReservedEntitlementsForOrderInTransaction(
          tx,
          businessId,
          actorUserId,
          id,
          'Take-away / Delivery intake discarded before production or billing.',
        );

        await tx.order.update({
          where: { id },
          data: {
            status: OrderStatus.CANCELLED,
            isHeld: false,
            heldAt: null,
            heldByUserId: null,
            holdReason: null,
            takeawayIntakeStartedAt:
              order.takeawayIntakeStartedAt || order.createdAt || new Date(),
          },
        });

        await tx.orderLifecycleLog.create({
          data: {
            businessId,
            orderId: id,
            action: 'TAKEAWAY_INTAKE_DISCARDED',
            reason: cleanReason,
            performedByUserId: actorUserId || null,
            metadata: {
              source: 'TAKEAWAY_QUEUE',
              lifecycle: 'INTAKE_DISCARDED',
              productionStarted: false,
              financialSideEffectCreated: false,
              discardedPendingItems: discardedItems,
              businessDayId: order.businessDayId,
            },
          },
        });
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
    );

    const refreshedOrder = await this.getOrderById(businessId, id);
    return {
      ...refreshedOrder,
      orderType: 'TAKE_AWAY',
      takeawayState: 'CANCELLED',
      lifecycleOutcome: 'TAKEAWAY_INTAKE_DISCARDED',
    };
  }

  async progressTakeawayFulfillment(
    businessId: string,
    id: string,
    actorUserId: string,
    action: 'HANDOVER' | 'DISPATCH' | 'DELIVER',
    options: { allowBalanceDue?: boolean; reason?: string | null } = {},
  ) {
    const cleanReason = this.cleanOptionalText(options.reason, 240);
    if (options.allowBalanceDue && (!cleanReason || cleanReason.length < 3)) {
      throw new BadRequestException({
        code: 'TAKEAWAY_BALANCE_RELEASE_REASON_REQUIRED',
        message: 'Enter a reason before releasing an order while money is still due.',
      });
    }

    await this.prisma.$transaction(
      async (tx: Prisma.TransactionClient) => {
        await tx.$queryRaw(
          Prisma.sql`
            SELECT "id"
            FROM "Order"
            WHERE "id" = ${id}
              AND "businessId" = ${businessId}
            FOR UPDATE
          `,
        );

        const order = await tx.order.findFirst({
          where: { id, businessId },
          include: {
            taxInvoice: {
              select: {
                id: true,
                finalizedAt: true,
                grandTotal: true,
                customerPayableAmount: true,
              },
            },
            items: {
              where: {
                status: { not: OrderItemStatus.CANCELLED },
                quantity: { gt: 0 },
              },
              select: {
                status: true,
                quantity: true,
                unitPrice: true,
                totalPrice: true,
              },
            },
            productionTickets: { select: { status: true } },
          },
        });

        if (!order) throw new NotFoundException('Take-away order not found.');
        if (order.tableId) {
          throw new BadRequestException({
            code: 'TAKEAWAY_FULFILLMENT_TABLE_ORDER_INVALID',
            message: 'Only Take-away / Delivery orders can use this fulfillment workflow.',
          });
        }
        if (order.takeawayArchivedAt) {
          throw new BadRequestException({
            code: 'TAKEAWAY_ALREADY_ARCHIVED',
            message: 'This Take-away / Delivery record is already archived.',
          });
        }
        if (order.status === OrderStatus.CANCELLED) {
          throw new BadRequestException({
            code: 'TAKEAWAY_FULFILLMENT_CANCELLED',
            message: 'Cancelled orders cannot continue fulfillment.',
          });
        }
        if (!order.taxInvoice?.id || !order.taxInvoice.finalizedAt) {
          throw new BadRequestException({
            code: 'TAKEAWAY_FULFILLMENT_FINAL_INVOICE_REQUIRED',
            message: 'Generate the final tax invoice before handing over or dispatching the order.',
          });
        }
        if (!this.isTakeawayProductionReady(order)) {
          throw new BadRequestException({
            code: 'TAKEAWAY_FULFILLMENT_PRODUCTION_PENDING',
            message: 'Production must be Ready before handover or dispatch.',
          });
        }

        const summary = await this.resolveTakeawayCommercialSummaryInTransaction(
          tx,
          businessId,
          order,
        );
        const hasBalanceDue = summary.takeawayBalanceDue > 0.009;
        const fulfillmentType =
          order.fulfillmentType === TakeawayFulfillmentType.DELIVERY
            ? TakeawayFulfillmentType.DELIVERY
            : TakeawayFulfillmentType.PICKUP;

        if (action === 'HANDOVER') {
          if (fulfillmentType !== TakeawayFulfillmentType.PICKUP) {
            throw new BadRequestException({
              code: 'TAKEAWAY_HANDOVER_PICKUP_ONLY',
              message: 'Hand Over is available only for Pickup orders.',
            });
          }
          if (order.takeawayHandedOverAt) return;
          if (hasBalanceDue && !options.allowBalanceDue) {
            throw new BadRequestException({
              code: 'TAKEAWAY_BALANCE_DUE_RELEASE_PERMISSION_REQUIRED',
              message: `Rs. ${summary.takeawayBalanceDue.toFixed(2)} is still due. Use the governed Hand Over with Balance Due action.`,
              balanceDue: summary.takeawayBalanceDue,
            });
          }
        }

        if (action === 'DISPATCH') {
          if (fulfillmentType !== TakeawayFulfillmentType.DELIVERY) {
            throw new BadRequestException({
              code: 'TAKEAWAY_DISPATCH_DELIVERY_ONLY',
              message: 'Dispatch is available only for Delivery orders.',
            });
          }
          if (order.takeawayDeliveredAt) {
            throw new BadRequestException({
              code: 'TAKEAWAY_ALREADY_DELIVERED',
              message: 'This Delivery order is already marked Delivered.',
            });
          }
          if (order.takeawayDispatchedAt) return;
          if (hasBalanceDue && !options.allowBalanceDue) {
            throw new BadRequestException({
              code: 'TAKEAWAY_BALANCE_DUE_RELEASE_PERMISSION_REQUIRED',
              message: `Rs. ${summary.takeawayBalanceDue.toFixed(2)} is still due. Use the governed Dispatch with Balance Due action.`,
              balanceDue: summary.takeawayBalanceDue,
            });
          }
        }

        if (action === 'DELIVER') {
          if (fulfillmentType !== TakeawayFulfillmentType.DELIVERY) {
            throw new BadRequestException({
              code: 'TAKEAWAY_DELIVER_DELIVERY_ONLY',
              message: 'Delivered is available only for Delivery orders.',
            });
          }
          if (order.takeawayDeliveredAt) return;
          if (!order.takeawayDispatchedAt) {
            throw new BadRequestException({
              code: 'TAKEAWAY_DISPATCH_REQUIRED',
              message: 'Dispatch the Delivery order before marking it Delivered.',
            });
          }
        }

        const now = new Date();
        const data: Prisma.OrderUpdateInput = {};
        if (action === 'HANDOVER') {
          data.takeawayHandedOverAt = now;
          data.takeawayHandedOverByUserId = actorUserId || null;
        } else if (action === 'DISPATCH') {
          data.takeawayDispatchedAt = now;
          data.takeawayDispatchedByUserId = actorUserId || null;
        } else {
          data.takeawayDeliveredAt = now;
          data.takeawayDeliveredByUserId = actorUserId || null;
        }
        await tx.order.update({ where: { id }, data });

        await tx.orderLifecycleLog.create({
          data: {
            businessId,
            orderId: id,
            action:
              action === 'HANDOVER'
                ? 'TAKEAWAY_PICKUP_HANDED_OVER'
                : action === 'DISPATCH'
                  ? 'TAKEAWAY_DELIVERY_DISPATCHED'
                  : 'TAKEAWAY_DELIVERY_DELIVERED',
            reason:
              cleanReason ||
              (hasBalanceDue && options.allowBalanceDue
                ? 'Governed fulfillment release with balance due.'
                : 'Take-away fulfillment milestone confirmed.'),
            performedByUserId: actorUserId || null,
            metadata: {
              source: 'TAKEAWAY_QUEUE',
              fulfillmentType,
              action,
              financialState: summary.takeawayFinancialState,
              balanceDue: summary.takeawayBalanceDue,
              releaseWithBalance: Boolean(hasBalanceDue && options.allowBalanceDue),
              occurredAt: now.toISOString(),
            },
          },
        });

        await this.reconcileTakeawayCommercialStateInTransaction(
          tx,
          businessId,
          id,
          actorUserId,
          `Take-away fulfillment ${action.toLowerCase()} reconciled with fiscal and financial state.`,
        );
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
    );

    const refreshed = await this.getOrderById(businessId, id);
    const decorated = await this.decorateTakeawayOrderCommercially(
      businessId,
      refreshed,
    );
    return {
      ...decorated,
      orderType: 'TAKE_AWAY',
      takeawayState: this.resolveTakeawayWorkspaceState(decorated),
      lifecycleOutcome: `TAKEAWAY_${action}`,
    };
  }

  async completeTakeawayOrder(
    businessId: string,
    id: string,
    actorUserId: string,
  ) {
    const order = await this.prisma.order.findFirst({
      where: { id, businessId },
      select: {
        id: true,
        tableId: true,
        fulfillmentType: true,
        takeawayDispatchedAt: true,
      },
    });
    if (!order) throw new NotFoundException('Take-away order not found.');
    if (order.tableId) {
      throw new BadRequestException({
        code: 'TAKEAWAY_COMPLETE_TABLE_ORDER_INVALID',
        message: 'Only Take-away / Delivery orders can be completed here.',
      });
    }
    if (order.fulfillmentType === TakeawayFulfillmentType.DELIVERY) {
      if (!order.takeawayDispatchedAt) {
        await this.progressTakeawayFulfillment(
          businessId,
          id,
          actorUserId,
          'DISPATCH',
        );
      }
      return this.progressTakeawayFulfillment(
        businessId,
        id,
        actorUserId,
        'DELIVER',
      );
    }
    return this.progressTakeawayFulfillment(
      businessId,
      id,
      actorUserId,
      'HANDOVER',
    );
  }

  async archiveTakeawayOrder(
    businessId: string,
    id: string,
    actorUserId: string,
    dto: ArchiveTakeawayOrderDto,
  ) {
    const cleanReason = this.cleanOptionalText(dto.reason, 240);
    let alreadyArchived = false;

    await this.prisma.$transaction(
      async (tx: Prisma.TransactionClient) => {
        await tx.$queryRaw(
          Prisma.sql`
            SELECT "id"
            FROM "Order"
            WHERE "id" = ${id}
              AND "businessId" = ${businessId}
            FOR UPDATE
          `,
        );

        const order = await tx.order.findFirst({
          where: { id, businessId },
          select: {
            id: true,
            tableId: true,
            status: true,
            orderNumber: true,
            takeawayArchivedAt: true,
            businessDayId: true,
          },
        });
        if (!order) {
          throw new NotFoundException('Take-away order not found.');
        }
        if (order.tableId) {
          throw new BadRequestException({
            code: 'TAKEAWAY_ARCHIVE_TABLE_ORDER_INVALID',
            message: 'Only Take-away / Delivery records can be archived from this queue.',
          });
        }
        if (order.takeawayArchivedAt) {
          alreadyArchived = true;
          return;
        }
        if (
          order.status !== OrderStatus.CANCELLED &&
          order.status !== OrderStatus.COMPLETED
        ) {
          throw new BadRequestException({
            code: 'TAKEAWAY_ARCHIVE_TERMINAL_ONLY',
            message:
              'Only Cancelled or Completed Take-away / Delivery records can be removed from the operational queue.',
            orderStatus: order.status,
          });
        }

        const archivedAt = new Date();
        await tx.order.update({
          where: { id },
          data: {
            takeawayArchivedAt: archivedAt,
            takeawayArchivedByUserId: actorUserId || null,
            takeawayArchiveReason:
              cleanReason || 'Removed from the active Take-away / Delivery queue.',
          },
        });

        await tx.orderLifecycleLog.create({
          data: {
            businessId,
            orderId: id,
            action: 'TAKEAWAY_QUEUE_ARCHIVED',
            reason:
              cleanReason || 'Removed from the active Take-away / Delivery queue.',
            performedByUserId: actorUserId || null,
            metadata: {
              source: 'TAKEAWAY_QUEUE',
              lifecycle: 'QUEUE_ARCHIVED',
              orderNumber: order.orderNumber,
              orderStatus: order.status,
              businessDayId: order.businessDayId,
              archivedAt: archivedAt.toISOString(),
              historyPreserved: true,
            },
          },
        });
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
    );

    const refreshedOrder = await this.getOrderById(businessId, id);
    return {
      ...refreshedOrder,
      orderType: 'TAKE_AWAY',
      takeawayState: this.resolveTakeawayWorkspaceState(refreshedOrder),
      lifecycleOutcome: alreadyArchived
        ? 'TAKEAWAY_QUEUE_ALREADY_ARCHIVED'
        : 'TAKEAWAY_QUEUE_ARCHIVED',
    };
  }

  async updateTakeawayDetails(
    businessId: string,
    id: string,
    actorUserId: string,
    dto: UpdateTakeawayDetailsDto,
  ) {
    return this.prisma.$transaction(async (tx: Prisma.TransactionClient) => {
      await this.acquireTransactionLock(tx, `orders:takeaway:${businessId}:${id}`);
      const order = await tx.order.findFirst({
        where: { id, businessId },
        include: {
          taxInvoice: { select: { id: true, status: true } },
          items: {
            where: {
              status: { not: OrderItemStatus.CANCELLED },
              quantity: { gt: 0 },
            },
            select: { quantity: true, unitPrice: true, totalPrice: true, status: true },
          },
        },
      });
      if (!order) {
        throw new NotFoundException('Take-away order not found.');
      }
      if (order.tableId) {
        throw new BadRequestException({
          code: 'TAKEAWAY_DETAILS_TABLE_ORDER_INVALID',
          message: 'Pickup and Delivery details can only be changed for Take-away orders.',
        });
      }
      if (order.isHeld) {
        throw new BadRequestException({
          code: 'ORDER_HELD_RESUME_REQUIRED',
          message: 'Resume this held order before changing Take-away details.',
        });
      }
      if (order.taxInvoice?.status === TaxInvoiceStatus.FINALIZED) {
        throw new BadRequestException({
          code: 'TAKEAWAY_DETAILS_INVOICE_LOCKED',
          message: 'Take-away details cannot be changed after the final tax invoice is generated.',
        });
      }
      if (
        order.status === OrderStatus.BILLED ||
        order.status === OrderStatus.SETTLED ||
        order.status === OrderStatus.COMPLETED ||
        order.status === OrderStatus.CANCELLED
      ) {
        throw new BadRequestException({
          code: 'TAKEAWAY_DETAILS_ORDER_LOCKED',
          message: 'This order is no longer editable.',
        });
      }

      const fulfillmentType = this.normalizeTakeawayFulfillmentType(
        dto.fulfillmentType ?? order.fulfillmentType ?? 'PICKUP',
      );
      const orderChannel = this.normalizeTakeawayOrderChannel(
        dto.orderChannel ?? order.orderChannel ?? 'WALK_IN',
      );
      const requestedFulfillmentAt =
        'requestedFulfillmentAt' in dto
          ? this.normalizeTakeawayRequestedAt(dto.requestedFulfillmentAt)
          : order.requestedFulfillmentAt;
      const fulfillmentNote =
        'fulfillmentNote' in dto
          ? this.cleanOptionalText(dto.fulfillmentNote, 500)
          : order.fulfillmentNote;
      const deliveryAddress =
        'deliveryAddress' in dto
          ? this.cleanOptionalText(dto.deliveryAddress, 350)
          : order.deliveryAddress;
      const deliveryArea =
        'deliveryArea' in dto
          ? this.cleanOptionalText(dto.deliveryArea, 120)
          : order.deliveryArea;

      const advanceDraftAmount =
        'takeawayAdvanceDraftAmount' in dto
          ? Math.max(Number(dto.takeawayAdvanceDraftAmount || 0), 0)
          : Math.max(Number(order.takeawayAdvanceDraftAmount || 0), 0);
      if (!Number.isFinite(advanceDraftAmount)) {
        throw new BadRequestException({
          code: 'TAKEAWAY_ADVANCE_DRAFT_INVALID',
          message: 'Advance draft amount must be a valid number.',
        });
      }
      const currentOrderValue = order.items.reduce((sum, item) => {
        const direct = Number(item.totalPrice || 0);
        if (Number.isFinite(direct) && direct > 0) return sum + direct;
        return sum + Math.max(Number(item.quantity || 0), 0) * Math.max(Number(item.unitPrice || 0), 0);
      }, 0);
      if (advanceDraftAmount > 0 && currentOrderValue > 0 && advanceDraftAmount - currentOrderValue > 0.009) {
        throw new BadRequestException({
          code: 'TAKEAWAY_ADVANCE_DRAFT_EXCEEDS_ORDER_VALUE',
          message: `Advance draft cannot exceed the current order value of Rs. ${currentOrderValue.toFixed(2)}.`,
          advanceDraftAmount,
          currentOrderValue: Number(currentOrderValue.toFixed(2)),
        });
      }

      const customerLinked = Boolean(
        order.customerId || order.customerLedgerAccountId,
      );
      const requestedCustomerName =
        'customerName' in dto
          ? this.cleanOptionalText(dto.customerName, 160)
          : order.customerName;
      const requestedCustomerPhone =
        'customerPhone' in dto
          ? this.cleanOptionalText(dto.customerPhone, 30)
          : order.customerPhone;
      if (
        customerLinked &&
        (
          ('customerName' in dto && requestedCustomerName !== order.customerName) ||
          ('customerPhone' in dto && requestedCustomerPhone !== order.customerPhone)
        )
      ) {
        throw new BadRequestException({
          code: 'TAKEAWAY_LINKED_CUSTOMER_CONTEXT_REQUIRED',
          message: 'This order is linked to Customer CRM. Change customer identity from the order Customer context instead.',
        });
      }

      this.assertTakeawayDetails({
        fulfillmentType,
        orderChannel,
        customerPhone: requestedCustomerPhone,
        deliveryAddress,
      });

      const updated = await tx.order.update({
        where: { id },
        data: {
          fulfillmentType,
          orderChannel,
          takeawayIntakeStartedAt:
            order.takeawayIntakeStartedAt || order.createdAt || new Date(),
          requestedFulfillmentAt,
          fulfillmentNote,
          deliveryAddress:
            fulfillmentType === TakeawayFulfillmentType.DELIVERY
              ? deliveryAddress
              : null,
          deliveryArea:
            fulfillmentType === TakeawayFulfillmentType.DELIVERY
              ? deliveryArea
              : null,
          takeawayAdvanceDraftAmount:
            advanceDraftAmount > 0 ? new Prisma.Decimal(advanceDraftAmount) : null,
          ...(customerLinked
            ? {}
            : {
                customerName: requestedCustomerName,
                customerPhone: requestedCustomerPhone,
                customerContextKind:
                  requestedCustomerName || requestedCustomerPhone
                    ? OrderCustomerContextKind.MANUAL_GUEST
                    : OrderCustomerContextKind.WALK_IN,
              }),
          note: fulfillmentNote || null,
        },
        include: {
          createdByUser: {
            select: { id: true, name: true, email: true },
          },
          items: {
            include: {
              menuItem: { include: { category: true, department: true } },
            },
          },
          productionTickets: {
            include: { department: true, items: true },
          },
          taxInvoice: true,
        },
      });

      await tx.orderLifecycleLog.create({
        data: {
          businessId,
          orderId: id,
          action: 'TAKEAWAY_DETAILS_UPDATED',
          performedByUserId: actorUserId || null,
          metadata: {
            before: {
              fulfillmentType: order.fulfillmentType || 'PICKUP',
              orderChannel: order.orderChannel || 'WALK_IN',
              requestedFulfillmentAt:
                order.requestedFulfillmentAt?.toISOString() || null,
              deliveryArea: order.deliveryArea || null,
              hasDeliveryAddress: Boolean(order.deliveryAddress),
              advanceDraftAmount: Number(order.takeawayAdvanceDraftAmount || 0),
            },
            after: {
              fulfillmentType: updated.fulfillmentType,
              orderChannel: updated.orderChannel,
              requestedFulfillmentAt:
                updated.requestedFulfillmentAt?.toISOString() || null,
              deliveryArea: updated.deliveryArea || null,
              hasDeliveryAddress: Boolean(updated.deliveryAddress),
              advanceDraftAmount: Number(updated.takeawayAdvanceDraftAmount || 0),
            },
          },
        },
      });

      return {
        ...updated,
        orderType: 'TAKE_AWAY',
        takeawayState: this.resolveTakeawayWorkspaceState(updated),
      };
    });
  }

  async updateTakeawayCustomerDetails(
    id: string,
    businessId: string | undefined,
    actorUserId: string | undefined,
    dto: UpdateOrderCustomerDto,
    selectedOutletId?: string,
  ) {
    const prismaClient = this.prisma as any;
    const order = await prismaClient.order.findUnique({
      where: { id },
      include: {
        taxInvoice: {
          select: { id: true, status: true },
        },
        businessDay: {
          select: { outletId: true },
        },
      },
    });
    if (!order) {
      throw new NotFoundException("Order not found.");
    }

    // The order/customer PATCH runs before atomic settlement. Reject cross-outlet
    // modifications at this boundary, even if the subsequent payment would fail.
    const orderOutletId = String(order.businessDay?.outletId || "").trim();
    if (!selectedOutletId || !orderOutletId || orderOutletId !== selectedOutletId) {
      throw new ForbiddenException({
        code: "ORDER_CUSTOMER_OUTLET_SCOPE_DENIED",
        message: "The order is not attached to the selected outlet or its outlet cannot be verified.",
      });
    }

    const orderBusinessId =
      order.businessId ||
      order.business?.id ||
      order.outletBusinessId ||
      order.tenantId ||
      order.restaurantId;

    if (businessId && orderBusinessId && orderBusinessId !== businessId) {
      throw new ForbiddenException("Order does not belong to the active business.");
    }

    if (order.isHeld) {
      throw new BadRequestException({
        code: "ORDER_HELD_RESUME_REQUIRED",
        message: "Resume this held order before changing customer details.",
      });
    }

    if (order.taxInvoice?.status === TaxInvoiceStatus.FINALIZED) {
      throw new BadRequestException({
        code: "ORDER_CUSTOMER_CONTEXT_INVOICE_LOCKED",
        message: "Customer details cannot be changed after the final tax invoice is generated.",
      });
    }

    const status = String(order.status || "")
      .toLowerCase()
      .replace(/[\s_-]+/g, "");
    if (
      status.includes("paid") ||
      status.includes("settled") ||
      status === "closed" ||
      status === "completed" ||
      status.includes("cancel")
    ) {
      throw new BadRequestException(
        "Customer details cannot be edited after settlement or cancellation.",
      );
    }

    const requestedKind = String(dto.customerContextKind || "").trim();
    const cleanLedgerAccountId = String(
      dto.customerLedgerAccountId || "",
    ).trim();
    const cleanCustomerId = String(dto.customerId || "").trim();

    const data: Record<string, unknown> = {};

    if (requestedKind === "WALK_IN") {
      Object.assign(data, {
        customerContextKind: OrderCustomerContextKind.WALK_IN,
        customerLedgerAccountId: null,
        customerId: null,
        customerName: null,
        customerPhone: null,
        customerPanOrVat: null,
        customerAddress: null,
      });
    } else if (cleanLedgerAccountId) {
      const ledgerAccount = await prismaClient.ledgerAccount.findFirst({
        where: {
          id: cleanLedgerAccountId,
          businessId: orderBusinessId || businessId,
        },
        include: {
          partyIdentity: true,
        },
      });

      if (!ledgerAccount) {
        throw new NotFoundException(
          "Customer/company ledger account was not found for the active business.",
        );
      }
      if (ledgerAccount.type !== LedgerAccountType.Customer) {
        throw new BadRequestException({
          code: "ORDER_CUSTOMER_CONTEXT_LEDGER_TYPE_INVALID",
          message: "Only Customer ledger accounts can be attached to an order.",
        });
      }
      if (ledgerAccount.status !== LedgerAccountStatus.Active) {
        throw new BadRequestException({
          code: "ORDER_CUSTOMER_CONTEXT_LEDGER_INACTIVE",
          message: "The selected customer/company account is not active.",
        });
      }
      if (
        !ledgerAccount.partyIdentity ||
        ledgerAccount.partyIdentity.identityType !==
          PartyLedgerIdentityType.CUSTOMER
      ) {
        throw new BadRequestException({
          code: "ORDER_CUSTOMER_CONTEXT_CANONICAL_LINK_REQUIRED",
          message:
            "This ledger account must be linked to an active canonical Customer CRM identity before it can be used in POS.",
        });
      }

      const customer = await prismaClient.customer.findFirst({
        where: {
          id: ledgerAccount.partyIdentity.sourceEntityId,
          businessId: orderBusinessId || businessId,
        },
      });

      if (!customer) {
        throw new NotFoundException(
          "The canonical Customer CRM identity linked to this account was not found.",
        );
      }
      if (
        customer.status !== CustomerStatus.ACTIVE ||
        customer.mergedIntoCustomerId
      ) {
        throw new BadRequestException({
          code: "CRM_CANONICAL_CUSTOMER_NOT_ACTIVE",
          customerStatus: customer.status,
          mergedIntoCustomerId: customer.mergedIntoCustomerId || null,
          message: "Only an active canonical customer can be linked to an order.",
        });
      }

      const isCompany =
        ledgerAccount.customerReceivablePartyKind ===
        CustomerReceivablePartyKind.COMPANY;

      Object.assign(data, {
        customerContextKind: isCompany
          ? OrderCustomerContextKind.LEDGER_COMPANY
          : OrderCustomerContextKind.LEDGER_CUSTOMER,
        customerLedgerAccountId: ledgerAccount.id,
        customerId: customer.id,
        customerName:
          (isCompany ? ledgerAccount.name : customer.displayName) ||
          ledgerAccount.name ||
          customer.displayName ||
          null,
        customerPhone: ledgerAccount.phone || customer.phone || null,
        customerPanOrVat:
          ledgerAccount.panOrVat || customer.panOrVat || null,
        customerAddress:
          ledgerAccount.address || customer.address || null,
      });
    } else if (cleanCustomerId) {
      const customer = await prismaClient.customer.findFirst({
        where: {
          id: cleanCustomerId,
          businessId: orderBusinessId || businessId,
        },
      });

      if (!customer) {
        throw new NotFoundException(
          "Customer not found for the active business.",
        );
      }
      if (
        customer.status !== CustomerStatus.ACTIVE ||
        customer.mergedIntoCustomerId
      ) {
        throw new BadRequestException({
          code: "CRM_CANONICAL_CUSTOMER_NOT_ACTIVE",
          customerStatus: customer.status,
          mergedIntoCustomerId: customer.mergedIntoCustomerId || null,
          message: "Only an active canonical customer can be linked to an order.",
        });
      }

      Object.assign(data, {
        customerContextKind: OrderCustomerContextKind.CRM_CUSTOMER,
        customerLedgerAccountId: null,
        customerId: customer.id,
        customerName: customer.displayName || null,
        customerPhone: customer.phone || null,
        customerPanOrVat: customer.panOrVat || null,
        customerAddress: customer.address || null,
      });
    } else if (
      requestedKind === "MANUAL_GUEST" ||
      requestedKind === "MANUAL_COMPANY"
    ) {
      const cleanName = String(dto.customerName || "").trim();
      if (cleanName.length < 2) {
        throw new BadRequestException({
          code: "ORDER_CUSTOMER_CONTEXT_NAME_REQUIRED",
          message: "Enter a customer or company name, or choose Walk-in.",
        });
      }

      Object.assign(data, {
        customerContextKind:
          requestedKind === "MANUAL_COMPANY"
            ? OrderCustomerContextKind.MANUAL_COMPANY
            : OrderCustomerContextKind.MANUAL_GUEST,
        customerLedgerAccountId: null,
        customerId: null,
        customerName: cleanName,
        customerPhone: String(dto.customerPhone || "").trim() || null,
        customerPanOrVat:
          String(dto.customerPanOrVat || "").trim() || null,
        customerAddress:
          String(dto.customerAddress || "").trim() || null,
      });
    } else {
      // Backward-compatible billing/manual update path. Existing callers that
      // only send customerId/name/phone continue to work without choosing a
      // new order-context mode explicitly.
      if ("customerId" in dto) {
        if (!cleanCustomerId) {
          data.customerId = null;
          data.customerLedgerAccountId = null;
          data.customerContextKind =
            String(dto.customerName || "").trim() ||
            String(dto.customerPhone || "").trim()
              ? OrderCustomerContextKind.MANUAL_GUEST
              : OrderCustomerContextKind.WALK_IN;
        } else {
          const customer = await prismaClient.customer.findFirst({
            where: {
              id: cleanCustomerId,
              businessId: orderBusinessId || businessId,
            },
          });
          if (!customer) {
            throw new NotFoundException(
              "Customer not found for the active business.",
            );
          }
          if (
            customer.status !== CustomerStatus.ACTIVE ||
            customer.mergedIntoCustomerId
          ) {
            throw new BadRequestException({
              code: "CRM_CANONICAL_CUSTOMER_NOT_ACTIVE",
              customerStatus: customer.status,
              mergedIntoCustomerId: customer.mergedIntoCustomerId || null,
              message:
                "Only an active canonical customer can be linked to an order.",
            });
          }
          Object.assign(data, {
            customerContextKind: OrderCustomerContextKind.CRM_CUSTOMER,
            customerLedgerAccountId: null,
            customerId: customer.id,
            customerName: customer.displayName || null,
            customerPhone: customer.phone || null,
            customerPanOrVat: customer.panOrVat || null,
            customerAddress: customer.address || null,
          });
        }
      }

      if ("customerName" in dto && !cleanCustomerId) {
        data.customerName =
          typeof dto.customerName === "string" && dto.customerName.trim()
            ? dto.customerName.trim()
            : null;
      }
      if ("customerPhone" in dto && !cleanCustomerId) {
        data.customerPhone =
          typeof dto.customerPhone === "string" && dto.customerPhone.trim()
            ? dto.customerPhone.trim()
            : null;
      }
      if ("customerPanOrVat" in dto && !cleanCustomerId) {
        data.customerPanOrVat =
          typeof dto.customerPanOrVat === "string" &&
          dto.customerPanOrVat.trim()
            ? dto.customerPanOrVat.trim()
            : null;
      }
      if ("customerAddress" in dto && !cleanCustomerId) {
        data.customerAddress =
          typeof dto.customerAddress === "string" &&
          dto.customerAddress.trim()
            ? dto.customerAddress.trim()
            : null;
      }
    }

    if ("note" in dto) {
      data.note =
        typeof dto.note === "string" && dto.note.trim()
          ? dto.note.trim()
          : null;
    }

    if (Object.keys(data).length === 0) {
      return order;
    }

    return prismaClient.$transaction(async (tx: any) => {
      const updated = await tx.order.update({
        where: { id },
        data,
      });

      await tx.orderLifecycleLog.create({
        data: {
          businessId: orderBusinessId || businessId,
          orderId: id,
          action: "ORDER_CUSTOMER_CONTEXT_UPDATE",
          performedByUserId: actorUserId || null,
          metadata: {
            before: {
              customerContextKind:
                order.customerContextKind || OrderCustomerContextKind.WALK_IN,
              customerLedgerAccountId:
                order.customerLedgerAccountId || null,
              customerId: order.customerId || null,
              customerName: order.customerName || null,
              customerPhone: order.customerPhone || null,
              customerPanOrVat: order.customerPanOrVat || null,
              customerAddress: order.customerAddress || null,
            },
            after: {
              customerContextKind: updated.customerContextKind,
              customerLedgerAccountId:
                updated.customerLedgerAccountId || null,
              customerId: updated.customerId || null,
              customerName: updated.customerName || null,
              customerPhone: updated.customerPhone || null,
              customerPanOrVat: updated.customerPanOrVat || null,
              customerAddress: updated.customerAddress || null,
            },
            ledgerSelectionDoesNotPostAccounting: true,
          },
        },
      });

      return updated;
    });
  }
}
