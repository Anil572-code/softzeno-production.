import { createHash, randomUUID } from "node:crypto";
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import {
  BusinessLifecycleStatus,
  CashSessionStatus,
  OutletStatus,
  PaymentSettlementStatus,
  PaymentStatus,
  Prisma,
  SubscriptionLimitType,
  SubscriptionOverrideKind,
  TerminalStatus,
} from "@prisma/client";
import { PrismaService } from "../../../database/prisma/prisma.service";
import { SubscriptionPolicyService } from "../../subscriptions/subscription-policy.service";
import {
  ProvisionClientOperationalStationDto,
  TransitionClientOperationalStationDto,
  UpdateClientOperationalStationDto,
} from "../dto/admin-operational-station.dto";

export type PlatformStationActor = {
  userId: string;
  email: string;
  role: string;
  businessId: string | null;
  platformRole?: string | null;
};

type OperationalStationAction =
  | "ACTIVATE"
  | "DEACTIVATE"
  | "RETIRE"
  | "RESTORE";

const OPERATIONAL_STATION_TYPES = [
  "POS",
  "CASHIER_POS",
  "FRONT_DESK",
  "BAR_POS",
  "TAKEAWAY_POS",
  "RECEPTION",
  "KITCHEN_DISPLAY",
  "MANAGEMENT_STATION",
] as const;

const DEFAULT_ELIGIBLE_STATION_TYPES = new Set<string>([
  "POS",
  "CASHIER_POS",
  "FRONT_DESK",
  "BAR_POS",
  "TAKEAWAY_POS",
  "RECEPTION",
  "MANAGEMENT_STATION",
]);

const STATION_TYPE_LABELS: Record<string, string> = {
  POS: "Main POS",
  CASHIER_POS: "Cashier POS",
  FRONT_DESK: "Front Desk",
  BAR_POS: "Bar POS",
  TAKEAWAY_POS: "Takeaway POS",
  RECEPTION: "Reception",
  KITCHEN_DISPLAY: "Kitchen Display",
  MANAGEMENT_STATION: "Management Station",
};

const STATION_TYPE_CODE: Record<string, string> = {
  POS: "POS",
  CASHIER_POS: "CASH",
  FRONT_DESK: "FRONT",
  BAR_POS: "BAR",
  TAKEAWAY_POS: "TAKE",
  RECEPTION: "RECP",
  KITCHEN_DISPLAY: "KDS",
  MANAGEMENT_STATION: "MGMT",
};

@Injectable()
export class AdminStationGovernanceService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly subscriptionPolicy: SubscriptionPolicyService,
  ) {}

  async getGovernance(
    businessId: string,
    outletId: string,
  ) {
    const [business, outlet, policy, stations] =
      await Promise.all([
        this.requireBusiness(businessId),
        this.requireOutlet(businessId, outletId),
        this.subscriptionPolicy.resolveForBusiness(businessId),
        this.prisma.terminal.findMany({
          where: {
            businessId,
            outletId,
          },
          orderBy: [
            { isDefault: "desc" },
            { status: "asc" },
            { name: "asc" },
          ],
        }),
      ]);

    const items = await Promise.all(
      stations.map(async (station) => ({
        ...station,
        purposeLabel:
          STATION_TYPE_LABELS[station.terminalType] ||
          this.humanizeStationType(station.terminalType),
        dependencies: await this.getDependencies(
          businessId,
          outletId,
          station.id,
        ),
      })),
    );

    const activeCount = stations.filter(
      (station) => station.status === TerminalStatus.ACTIVE,
    ).length;
    const inactiveCount = stations.filter(
      (station) => station.status === TerminalStatus.INACTIVE,
    ).length;
    const retiredCount = stations.filter(
      (station) => station.status === TerminalStatus.ARCHIVED,
    ).length;

    return {
      business: {
        id: business.id,
        name: business.name,
        lifecycleStatus: business.lifecycleStatus,
      },
      outlet,
      items,
      stationTypes: OPERATIONAL_STATION_TYPES.map((value) => ({
        value,
        label: STATION_TYPE_LABELS[value],
        defaultEligible:
          DEFAULT_ELIGIBLE_STATION_TYPES.has(value),
      })),
      counts: {
        total: stations.length,
        active: activeCount,
        inactive: inactiveCount,
        retired: retiredCount,
      },
      capacity: this.serializeCapacity(policy),
      authority: {
        owner: "SUPER_ADMIN" as const,
        tenantMode: "READ_ONLY" as const,
        tenantCanSwitchActiveStations: true,
        tenantCanProvision: false,
        tenantCanChangeLifecycle: false,
        permanentDeletionAvailable: false,
        automaticBillingPerformedHere: false,
        commercialInstruction:
          "Change the subscription plan or create a governed TERMINALS limit override before provisioning beyond the licensed capacity.",
      },
      confirmations: {
        provision: "PROVISION STATION",
      },
      security: {
        optimisticConcurrencyRequired: true,
        idempotencyRequiredForProvisionAndTransition: true,
        auditEvidenceRequired: true,
        historyPreserved: true,
      },
    };
  }

  async provision(
    actor: PlatformStationActor,
    businessId: string,
    outletId: string,
    dto: ProvisionClientOperationalStationDto,
    idempotencyKey?: string,
  ) {
    this.requirePlatformAuthority(actor);
    const requestKey = this.requireIdempotencyKey(idempotencyKey);
    const idempotencyKeyFingerprint =
      this.fingerprint(requestKey);
    const name = this.cleanStationName(dto.name);
    const terminalType = this.normalizeStationType(
      dto.terminalType,
    );
    const reason = this.requireReason(dto.reason);
    const supportReference = this.optionalText(
      dto.supportReference,
    );

    if (!dto.impactAcknowledged) {
      throw new BadRequestException(
        "Review and acknowledge the licensed-capacity impact before provisioning.",
      );
    }

    if (
      String(dto.confirmation || "").trim() !==
      "PROVISION STATION"
    ) {
      throw new BadRequestException(
        'Type exactly: PROVISION STATION',
      );
    }

    const requestFingerprint = this.fingerprint(
      JSON.stringify({
        businessId,
        outletId,
        name,
        terminalType,
        reason,
        supportReference,
      }),
    );

    const replay = await this.findIdempotentAudit(
      businessId,
      "PLATFORM_OPERATIONAL_STATION_PROVISIONED",
      idempotencyKeyFingerprint,
    );

    if (replay) {
      this.assertReplayFingerprint(
        replay.metadata,
        requestFingerprint,
      );
      const station = await this.prisma.terminal.findFirst({
        where: {
          id: replay.entityId,
          businessId,
          outletId,
        },
      });
      if (station) {
        return {
          station,
          auditId: replay.id,
          idempotentReplay: true,
          message:
            "Operational Station provisioning replayed safely.",
        };
      }
    }

    const [business, outlet] = await Promise.all([
      this.requireBusiness(businessId),
      this.requireOutlet(businessId, outletId),
    ]);

    if (
      business.lifecycleStatus !==
      BusinessLifecycleStatus.ACTIVE
    ) {
      throw new ConflictException(
        "Operational Stations can be provisioned only for an active client.",
      );
    }

    if (outlet.status !== OutletStatus.ACTIVE) {
      throw new ConflictException(
        "Operational Stations can be provisioned only for an active outlet.",
      );
    }

    const duplicate = await this.prisma.terminal.findFirst({
      where: {
        businessId,
        outletId,
        name: {
          equals: name,
          mode: "insensitive",
        },
      },
      select: {
        id: true,
        status: true,
      },
    });

    if (duplicate) {
      throw new ConflictException(
        duplicate.status === TerminalStatus.ARCHIVED
          ? "A retired station already uses this name. Restore that retained identity instead of creating a duplicate."
          : "Another active or inactive station already uses this name in the outlet.",
      );
    }

    const result = await this.prisma.$transaction(
      async (tx) => {
        const policy =
          await this.subscriptionPolicy.assertResourceCapacity(
            businessId,
            { terminals: 1 },
            tx,
          );

        const code = await this.createUniqueStationCode(
          tx,
          businessId,
          outlet.code,
          terminalType,
        );

        const station = await tx.terminal.create({
          data: {
            businessId,
            outletId,
            name,
            code,
            terminalType,
            status: TerminalStatus.ACTIVE,
            isDefault: false,
          },
        });

        const audit = await tx.platformAuditLog.create({
          data: {
            actorUserId: actor.userId,
            targetBusinessId: businessId,
            action:
              "PLATFORM_OPERATIONAL_STATION_PROVISIONED",
            entityType: "Terminal",
            entityId: station.id,
            description:
              "Operational Station provisioned through Super Admin commercial authority.",
            beforeState: Prisma.JsonNull,
            afterState: this.stationSnapshot(station),
            metadata: {
              outletId,
              reason,
              supportReference,
              source:
                "SUPER_ADMIN_STATION_COMMERCIAL_AUTHORITY",
              idempotencyKeyFingerprint,
              requestFingerprint,
              licensedCapacity: {
                usedBefore: policy.usage.terminals,
                limit: policy.limits.terminals,
              },
              tenantMutationAllowed: false,
              hardDeletePerformed: false,
              historyPreserved: true,
              automaticBillingPerformed: false,
            },
          },
        });

        return {
          station,
          auditId: audit.id,
          idempotentReplay: false,
        };
      },
      {
        isolationLevel:
          Prisma.TransactionIsolationLevel.Serializable,
        timeout: 20_000,
      },
    );

    return {
      ...result,
      message:
        "Operational Station provisioned. Tenant users may now select it when active.",
    };
  }

  async update(
    actor: PlatformStationActor,
    businessId: string,
    outletId: string,
    terminalId: string,
    dto: UpdateClientOperationalStationDto,
  ) {
    this.requirePlatformAuthority(actor);
    await this.requireBusinessNotArchived(businessId);
    await this.requireOutlet(businessId, outletId);

    const current = await this.requireStation(
      businessId,
      outletId,
      terminalId,
    );

    if (current.status === TerminalStatus.ARCHIVED) {
      throw new ConflictException(
        "Restore the retired station before changing its details.",
      );
    }

    this.assertExpectedUpdatedAt(
      current.updatedAt,
      dto.expectedUpdatedAt,
    );

    const reason = this.requireReason(dto.reason);
    const supportReference = this.optionalText(
      dto.supportReference,
    );

    if (!dto.impactAcknowledged) {
      throw new BadRequestException(
        "Review and acknowledge the station identity and default impact.",
      );
    }

    const expectedConfirmation =
      `SAVE STATION ${current.code}`.toUpperCase();

    if (
      String(dto.confirmation || "")
        .trim()
        .toUpperCase() !== expectedConfirmation
    ) {
      throw new BadRequestException(
        `Type exactly: ${expectedConfirmation}`,
      );
    }

    const nextName =
      dto.name === undefined
        ? current.name
        : this.cleanStationName(dto.name);
    const nextType =
      dto.terminalType === undefined
        ? current.terminalType
        : this.normalizeStationType(dto.terminalType);
    const makeDefault = Boolean(dto.makeDefault);

    if (
      (current.isDefault || makeDefault) &&
      !DEFAULT_ELIGIBLE_STATION_TYPES.has(nextType)
    ) {
      throw new BadRequestException(
        "Kitchen Display cannot be the outlet default Operational Station.",
      );
    }

    if (
      makeDefault &&
      current.status !== TerminalStatus.ACTIVE
    ) {
      throw new BadRequestException(
        "Only an active station can become the outlet default.",
      );
    }

    if (
      nextName.toLocaleLowerCase() !==
      current.name.toLocaleLowerCase()
    ) {
      const duplicate = await this.prisma.terminal.findFirst({
        where: {
          businessId,
          outletId,
          id: { not: terminalId },
          name: {
            equals: nextName,
            mode: "insensitive",
          },
        },
        select: {
          id: true,
          status: true,
        },
      });

      if (duplicate) {
        throw new ConflictException(
          duplicate.status === TerminalStatus.ARCHIVED
            ? "A retired station already uses this name. Restore that retained identity or choose another name."
            : "Another active or inactive station already uses this name.",
        );
      }
    }

    const changed =
      nextName !== current.name ||
      nextType !== current.terminalType ||
      (makeDefault && !current.isDefault);

    if (!changed) {
      return {
        station: current,
        auditId: null,
        changedFields: [] as string[],
        message: "No station changes were required.",
      };
    }

    const changedFields = [
      ...(nextName !== current.name ? ["name"] : []),
      ...(nextType !== current.terminalType
        ? ["terminalType"]
        : []),
      ...(makeDefault && !current.isDefault
        ? ["isDefault"]
        : []),
    ];

    const result = await this.prisma.$transaction(
      async (tx) => {
        if (makeDefault && !current.isDefault) {
          await tx.terminal.updateMany({
            where: {
              businessId,
              outletId,
              id: { not: terminalId },
            },
            data: {
              isDefault: false,
            },
          });
        }

        const updateResult = await tx.terminal.updateMany({
          where: {
            id: terminalId,
            businessId,
            outletId,
            updatedAt: current.updatedAt,
          },
          data: {
            name: nextName,
            terminalType: nextType,
            isDefault: makeDefault
              ? true
              : current.isDefault,
          },
        });

        if (updateResult.count !== 1) {
          throw new ConflictException(
            "This station changed after it was loaded. Refresh before saving.",
          );
        }

        const station = await tx.terminal.findUnique({
          where: {
            id: terminalId,
          },
        });

        if (!station) {
          throw new NotFoundException(
            "Operational Station not found after update.",
          );
        }

        const audit = await tx.platformAuditLog.create({
          data: {
            actorUserId: actor.userId,
            targetBusinessId: businessId,
            action: "PLATFORM_OPERATIONAL_STATION_UPDATED",
            entityType: "Terminal",
            entityId: station.id,
            description:
              "Operational Station identity, purpose, or default assignment updated by Super Admin.",
            beforeState: this.stationSnapshot(current),
            afterState: this.stationSnapshot(station),
            metadata: {
              outletId,
              reason,
              supportReference,
              changedFields,
              source:
                "SUPER_ADMIN_STATION_COMMERCIAL_AUTHORITY",
              tenantMutationAllowed: false,
              hardDeletePerformed: false,
              historyPreserved: true,
            },
          },
        });

        return {
          station,
          auditId: audit.id,
        };
      },
      {
        isolationLevel:
          Prisma.TransactionIsolationLevel.Serializable,
        timeout: 20_000,
      },
    );

    return {
      ...result,
      changedFields,
      message:
        "Operational Station updated through Super Admin authority.",
    };
  }

  async getImpact(
    businessId: string,
    outletId: string,
    terminalId: string,
    actionValue?: string,
  ) {
    await this.requireBusinessNotArchived(businessId);
    const outlet = await this.requireOutlet(
      businessId,
      outletId,
    );
    const station = await this.requireStation(
      businessId,
      outletId,
      terminalId,
    );
    const action = this.normalizeAction(actionValue);

    return this.buildImpact(
      businessId,
      outlet,
      station,
      action,
    );
  }

  async transition(
    actor: PlatformStationActor,
    businessId: string,
    outletId: string,
    terminalId: string,
    dto: TransitionClientOperationalStationDto,
    idempotencyKey?: string,
  ) {
    this.requirePlatformAuthority(actor);
    await this.requireBusinessNotArchived(businessId);

    const requestKey = this.requireIdempotencyKey(
      idempotencyKey,
    );
    const idempotencyKeyFingerprint =
      this.fingerprint(requestKey);

    const outlet = await this.requireOutlet(
      businessId,
      outletId,
    );
    const station = await this.requireStation(
      businessId,
      outletId,
      terminalId,
    );
    const action = this.normalizeAction(dto.action);
    const reason = this.requireReason(dto.reason);
    const supportReference = this.optionalText(
      dto.supportReference,
    );

    this.assertExpectedUpdatedAt(
      station.updatedAt,
      dto.expectedUpdatedAt,
    );

    if (!dto.impactAcknowledged) {
      throw new BadRequestException(
        "Review and acknowledge the latest station impact before continuing.",
      );
    }

    const expectedConfirmation =
      `${action} ${station.code}`.toUpperCase();

    if (
      String(dto.confirmation || "")
        .trim()
        .toUpperCase() !== expectedConfirmation
    ) {
      throw new BadRequestException(
        `Type exactly: ${expectedConfirmation}`,
      );
    }

    const requestFingerprint = this.fingerprint(
      JSON.stringify({
        businessId,
        outletId,
        terminalId,
        action,
        expectedUpdatedAt: dto.expectedUpdatedAt,
        reason,
        supportReference,
      }),
    );

    const replay = await this.findIdempotentAudit(
      businessId,
      `PLATFORM_OPERATIONAL_STATION_${action}`,
      idempotencyKeyFingerprint,
      terminalId,
    );

    if (replay) {
      this.assertReplayFingerprint(
        replay.metadata,
        requestFingerprint,
      );
      const current = await this.requireStation(
        businessId,
        outletId,
        terminalId,
      );
      return {
        station: current,
        auditId: replay.id,
        idempotentReplay: true,
        message:
          "Operational Station lifecycle transition replayed safely.",
      };
    }

    const impact = await this.buildImpact(
      businessId,
      outlet,
      station,
      action,
    );

    if (!impact.canProceed) {
      throw new ConflictException({
        code: "STATION_TRANSITION_BLOCKED",
        message:
          "Operational Station lifecycle transition is blocked.",
        blockers: impact.blockers,
      });
    }

    const targetStatus =
      action === "ACTIVATE"
        ? TerminalStatus.ACTIVE
        : action === "DEACTIVATE"
          ? TerminalStatus.INACTIVE
          : action === "RETIRE"
            ? TerminalStatus.ARCHIVED
            : TerminalStatus.INACTIVE;

    const result = await this.prisma.$transaction(
      async (tx) => {
        if (action === "RESTORE") {
          await this.subscriptionPolicy.assertResourceCapacity(
            businessId,
            { terminals: 1 },
            tx,
          );
        }

        const updateResult = await tx.terminal.updateMany({
          where: {
            id: terminalId,
            businessId,
            outletId,
            updatedAt: station.updatedAt,
          },
          data: {
            status: targetStatus,
            isDefault:
              action === "DEACTIVATE" ||
              action === "RETIRE"
                ? false
                : station.isDefault,
          },
        });

        if (updateResult.count !== 1) {
          throw new ConflictException(
            "This station changed after the impact review. Refresh and try again.",
          );
        }

        const updated = await tx.terminal.findUnique({
          where: {
            id: terminalId,
          },
        });

        if (!updated) {
          throw new NotFoundException(
            "Operational Station not found after transition.",
          );
        }

        const audit = await tx.platformAuditLog.create({
          data: {
            actorUserId: actor.userId,
            targetBusinessId: businessId,
            action: `PLATFORM_OPERATIONAL_STATION_${action}`,
            entityType: "Terminal",
            entityId: updated.id,
            description:
              "Operational Station lifecycle changed through Super Admin commercial authority.",
            beforeState: this.stationSnapshot(station),
            afterState: this.stationSnapshot(updated),
            metadata: {
              outletId,
              reason,
              supportReference,
              source:
                "SUPER_ADMIN_STATION_COMMERCIAL_AUTHORITY",
              impact,
              idempotencyKeyFingerprint,
              requestFingerprint,
              tenantMutationAllowed: false,
              hardDeletePerformed: false,
              historyPreserved: true,
            },
          },
        });

        return {
          station: updated,
          auditId: audit.id,
          idempotentReplay: false,
        };
      },
      {
        isolationLevel:
          Prisma.TransactionIsolationLevel.Serializable,
        timeout: 20_000,
      },
    );

    return {
      ...result,
      impact,
      message:
        action === "RETIRE"
          ? "Operational Station retired with all identity and history preserved."
          : action === "RESTORE"
            ? "Operational Station restored as inactive. Activate it after review."
            : `Operational Station ${action.toLowerCase()}d successfully.`,
    };
  }

  private async buildImpact(
    businessId: string,
    outlet: {
      id: string;
      businessId: string;
      name: string;
      code: string;
      status: OutletStatus;
      isDefault: boolean;
      updatedAt: Date;
    },
    station: {
      id: string;
      businessId: string;
      outletId: string;
      name: string;
      code: string;
      terminalType: string;
      deviceCode: string | null;
      status: TerminalStatus;
      isDefault: boolean;
      lastSeenAt: Date | null;
      createdAt: Date;
      updatedAt: Date;
    },
    action: OperationalStationAction,
  ) {
    const [dependencies, activeStationCount, policy] =
      await Promise.all([
        this.getDependencies(
          businessId,
          outlet.id,
          station.id,
        ),
        this.prisma.terminal.count({
          where: {
            businessId,
            outletId: outlet.id,
            status: TerminalStatus.ACTIVE,
          },
        }),
        this.subscriptionPolicy.resolveForBusiness(
          businessId,
        ),
      ]);

    const blockers: Array<{
      code: string;
      message: string;
    }> = [];

    if (action === "ACTIVATE") {
      if (station.status !== TerminalStatus.INACTIVE) {
        blockers.push({
          code: "INVALID_STATE",
          message:
            "Only an inactive station can be activated.",
        });
      }
      if (outlet.status !== OutletStatus.ACTIVE) {
        blockers.push({
          code: "OUTLET_NOT_ACTIVE",
          message:
            "Activate the outlet before activating this station.",
        });
      }
    }

    if (action === "DEACTIVATE") {
      if (station.status !== TerminalStatus.ACTIVE) {
        blockers.push({
          code: "INVALID_STATE",
          message:
            "Only an active station can be deactivated.",
        });
      }
    }

    if (action === "RETIRE") {
      if (station.status !== TerminalStatus.INACTIVE) {
        blockers.push({
          code: "STATION_MUST_BE_INACTIVE",
          message:
            "Deactivate the station before retiring it.",
        });
      }
    }

    if (action === "RESTORE") {
      if (station.status !== TerminalStatus.ARCHIVED) {
        blockers.push({
          code: "INVALID_STATE",
          message:
            "Only a retired station can be restored.",
        });
      }

      if (outlet.status === OutletStatus.ARCHIVED) {
        blockers.push({
          code: "OUTLET_ARCHIVED",
          message:
            "Restore the outlet before restoring this station.",
        });
      }

      if (
        policy.limits.terminals !== null &&
        policy.usage.terminals + 1 >
          policy.limits.terminals
      ) {
        blockers.push({
          code: "CAPACITY_REACHED",
          message:
            `Licensed Operational Station capacity is full (${policy.usage.terminals}/${policy.limits.terminals}).`,
        });
      }
    }

    if (
      action === "DEACTIVATE" ||
      action === "RETIRE"
    ) {
      if (station.isDefault) {
        blockers.push({
          code: "DEFAULT_REPLACEMENT_REQUIRED",
          message:
            "Make another active station the outlet default before continuing.",
        });
      }

      if (
        station.status === TerminalStatus.ACTIVE &&
        activeStationCount <= 1
      ) {
        blockers.push({
          code: "FINAL_ACTIVE_STATION",
          message:
            "The final active Operational Station cannot be disabled.",
        });
      }

      if (dependencies.openCashSessions > 0) {
        blockers.push({
          code: "OPEN_CASH_SESSION",
          message:
            `${dependencies.openCashSessions} open cash session must be closed first.`,
        });
      }

      if (dependencies.pendingPaymentWorkflows > 0) {
        blockers.push({
          code: "PENDING_PAYMENT_WORKFLOW",
          message:
            `${dependencies.pendingPaymentWorkflows} payment workflow must be resolved first.`,
        });
      }
    }

    return {
      action,
      station: {
        id: station.id,
        name: station.name,
        code: station.code,
        status: station.status,
        isDefault: station.isDefault,
        updatedAt: station.updatedAt.toISOString(),
      },
      outlet: {
        id: outlet.id,
        name: outlet.name,
        status: outlet.status,
      },
      dependencies,
      activeStationCount,
      capacity: this.serializeCapacity(policy),
      blockers,
      canProceed: blockers.length === 0,
      confirmation:
        `${action} ${station.code}`.toUpperCase(),
      historyPreserved: true,
      hardDeleteAvailable: false,
      authority: "SUPER_ADMIN" as const,
    };
  }

  private async getDependencies(
    businessId: string,
    outletId: string,
    terminalId: string,
  ) {
    const [openCashSessions, pendingPaymentWorkflows] =
      await Promise.all([
        this.prisma.cashSession.count({
          where: {
            businessId,
            outletId,
            terminalId,
            status: CashSessionStatus.Open,
          },
        }),
        this.prisma.paymentReceipt.count({
          where: {
            businessId,
            outletId,
            terminalId,
            OR: [
              {
                status: {
                  in: [
                    PaymentStatus.Pending,
                    PaymentStatus.PartiallySettled,
                  ],
                },
              },
              {
                settlementStatus: {
                  in: [
                    PaymentSettlementStatus.Pending,
                    PaymentSettlementStatus.Processing,
                    PaymentSettlementStatus.PartiallySettled,
                    PaymentSettlementStatus.Disputed,
                  ],
                },
              },
            ],
          },
        }),
      ]);

    return {
      openCashSessions,
      pendingPaymentWorkflows,
    };
  }

  private serializeCapacity(
    policy: Awaited<
      ReturnType<
        SubscriptionPolicyService["resolveForBusiness"]
      >
    >,
  ) {
    const terminalOverrides = policy.activeOverrides.filter(
      (item) =>
        item.kind === SubscriptionOverrideKind.LIMIT &&
        item.limitType ===
          SubscriptionLimitType.TERMINALS &&
        item.limitValue !== null,
    );
    const override =
      terminalOverrides[terminalOverrides.length - 1] || null;

    return {
      used: policy.usage.terminals,
      limit: policy.limits.terminals,
      available:
        policy.limits.terminals === null
          ? null
          : Math.max(
              0,
              policy.limits.terminals -
                policy.usage.terminals,
            ),
      source: override
        ? ("TEMPORARY_OVERRIDE" as const)
        : ("SUBSCRIPTION_PLAN" as const),
      override: override
        ? {
            id: override.id,
            value: override.limitValue,
            endsAt: override.endsAt.toISOString(),
          }
        : null,
      businessWide: true,
      mainPosConsumesFirstSlot: true,
    };
  }

  private requirePlatformAuthority(
    actor: PlatformStationActor,
  ) {
    if (actor.businessId) {
      throw new ForbiddenException(
        "Tenant accounts cannot provision or govern billable Operational Stations.",
      );
    }

    const platformRole = String(
      actor.platformRole || actor.role || "",
    )
      .trim()
      .toUpperCase();

    if (
      platformRole !== "PLATFORM_OWNER" &&
      platformRole !== "SUPER_ADMIN"
    ) {
      throw new ForbiddenException(
        "Super Admin station authority is required.",
      );
    }

    if (!String(actor.userId || "").trim()) {
      throw new ForbiddenException(
        "Platform actor identity is required.",
      );
    }
  }

  private async requireBusiness(
    businessId: string,
  ) {
    const business = await this.prisma.business.findUnique({
      where: {
        id: businessId,
      },
      select: {
        id: true,
        name: true,
        lifecycleStatus: true,
      },
    });

    if (!business) {
      throw new NotFoundException(
        "Client business not found.",
      );
    }

    return business;
  }

  private async requireBusinessNotArchived(
    businessId: string,
  ) {
    const business = await this.requireBusiness(businessId);

    if (
      business.lifecycleStatus ===
      BusinessLifecycleStatus.ARCHIVED
    ) {
      throw new ConflictException(
        "Operational Station changes are unavailable for an archived client.",
      );
    }

    return business;
  }

  private async requireOutlet(
    businessId: string,
    outletId: string,
  ) {
    const outlet = await this.prisma.outlet.findFirst({
      where: {
        id: outletId,
        businessId,
      },
      select: {
        id: true,
        businessId: true,
        name: true,
        code: true,
        status: true,
        isDefault: true,
        updatedAt: true,
      },
    });

    if (!outlet) {
      throw new NotFoundException("Outlet not found.");
    }

    return outlet;
  }

  private async requireStation(
    businessId: string,
    outletId: string,
    terminalId: string,
  ) {
    const station = await this.prisma.terminal.findFirst({
      where: {
        id: terminalId,
        businessId,
        outletId,
      },
    });

    if (!station) {
      throw new NotFoundException(
        "Operational Station not found.",
      );
    }

    return station;
  }

  private normalizeAction(
    value: unknown,
  ): OperationalStationAction {
    const normalized = String(value || "")
      .trim()
      .toUpperCase();

    if (
      normalized === "ACTIVATE" ||
      normalized === "DEACTIVATE" ||
      normalized === "RETIRE" ||
      normalized === "RESTORE"
    ) {
      return normalized;
    }

    throw new BadRequestException(
      "A valid station lifecycle action is required.",
    );
  }

  private cleanStationName(value: unknown) {
    const name = String(value || "")
      .trim()
      .replace(/\s+/g, " ");

    if (name.length < 2 || name.length > 80) {
      throw new BadRequestException(
        "Station name must contain 2 to 80 characters.",
      );
    }

    return name;
  }

  private normalizeStationType(value: unknown) {
    const normalized = String(value || "")
      .trim()
      .toUpperCase();

    if (
      !OPERATIONAL_STATION_TYPES.includes(
        normalized as (typeof OPERATIONAL_STATION_TYPES)[number],
      )
    ) {
      throw new BadRequestException(
        "A supported Operational Station purpose is required.",
      );
    }

    return normalized;
  }

  private requireReason(value: unknown) {
    const reason = String(value || "")
      .trim()
      .replace(/\s+/g, " ");

    if (reason.length < 10 || reason.length > 500) {
      throw new BadRequestException(
        "A detailed reason of 10 to 500 characters is required.",
      );
    }

    return reason;
  }

  private optionalText(value: unknown) {
    const next = String(value || "")
      .trim()
      .replace(/\s+/g, " ");

    if (!next) {
      return null;
    }

    if (next.length > 160) {
      throw new BadRequestException(
        "Support reference must not exceed 160 characters.",
      );
    }

    return next;
  }

  private assertExpectedUpdatedAt(
    actualUpdatedAt: Date,
    expectedValue: unknown,
  ) {
    const expected = new Date(
      String(expectedValue || ""),
    );

    if (
      Number.isNaN(expected.getTime()) ||
      actualUpdatedAt.getTime() !== expected.getTime()
    ) {
      throw new ConflictException(
        "This station changed after it was loaded. Refresh before continuing.",
      );
    }
  }

  private requireIdempotencyKey(value: unknown) {
    const key = String(value || "").trim();

    if (key.length < 12 || key.length > 160) {
      throw new BadRequestException(
        "A valid Idempotency-Key header is required.",
      );
    }

    return key;
  }

  private fingerprint(value: string) {
    return createHash("sha256")
      .update(value)
      .digest("hex");
  }

  private async findIdempotentAudit(
    businessId: string,
    action: string,
    idempotencyKeyFingerprint: string,
    entityId?: string,
  ) {
    return this.prisma.platformAuditLog.findFirst({
      where: {
        targetBusinessId: businessId,
        action,
        ...(entityId ? { entityId } : {}),
        metadata: {
          path: ["idempotencyKeyFingerprint"],
          equals: idempotencyKeyFingerprint,
        },
      },
      orderBy: {
        createdAt: "desc",
      },
      select: {
        id: true,
        entityId: true,
        metadata: true,
      },
    });
  }

  private assertReplayFingerprint(
    metadata: Prisma.JsonValue | null,
    requestFingerprint: string,
  ) {
    const record =
      metadata &&
      typeof metadata === "object" &&
      !Array.isArray(metadata)
        ? (metadata as Record<string, unknown>)
        : {};

    if (
      record.requestFingerprint !== requestFingerprint
    ) {
      throw new ConflictException(
        "This idempotency key was already used for a different station request.",
      );
    }
  }

  private humanizeStationType(value: string) {
    return String(value || "Operational Station")
      .trim()
      .replace(/[_-]+/g, " ")
      .toLowerCase()
      .replace(/\b\w/g, (character) =>
        character.toUpperCase(),
      );
  }

  private stationSnapshot(station: {
    id: string;
    businessId: string;
    outletId: string;
    name: string;
    code: string;
    terminalType: string;
    deviceCode: string | null;
    status: TerminalStatus;
    isDefault: boolean;
    lastSeenAt: Date | null;
    createdAt: Date;
    updatedAt: Date;
  }) {
    return {
      id: station.id,
      businessId: station.businessId,
      outletId: station.outletId,
      name: station.name,
      code: station.code,
      terminalType: station.terminalType,
      deviceCodePresent: Boolean(station.deviceCode),
      status: station.status,
      isDefault: station.isDefault,
      lastSeenAt:
        station.lastSeenAt?.toISOString() || null,
      createdAt: station.createdAt.toISOString(),
      updatedAt: station.updatedAt.toISOString(),
    };
  }

  private async createUniqueStationCode(
    tx: Prisma.TransactionClient,
    businessId: string,
    outletCode: string,
    terminalType: string,
  ) {
    const outletPart =
      String(outletCode || "OUTLET")
        .trim()
        .toUpperCase()
        .replace(/[^A-Z0-9]+/g, "-")
        .replace(/^-+|-+$/g, "")
        .slice(0, 18) || "OUTLET";
    const typePart =
      STATION_TYPE_CODE[terminalType] || "STN";

    for (let attempt = 0; attempt < 8; attempt += 1) {
      const suffix = randomUUID()
        .replace(/-/g, "")
        .slice(0, 6)
        .toUpperCase();
      const code = `${outletPart}-${typePart}-${suffix}`.slice(
        0,
        40,
      );

      const existing = await tx.terminal.findUnique({
        where: {
          businessId_code: {
            businessId,
            code,
          },
        },
        select: {
          id: true,
        },
      });

      if (!existing) {
        return code;
      }
    }

    throw new ConflictException(
      "A unique station code could not be generated. Try again.",
    );
  }
}
