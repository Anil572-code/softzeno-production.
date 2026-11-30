import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import {
  BusinessDayStatus,
  BusinessLifecycleStatus,
  CashSessionStatus,
  ClientOwnerInvitationStatus,
  ModuleSettingSource,
  OrderStatus,
  OutletStatus,
  OutletType,
  Prisma,
  SubscriptionStatus,
  TerminalStatus,
  UserRole,
  UserStatus,
} from "@prisma/client";
import * as bcrypt from "bcrypt";
import { createHash, randomBytes } from "crypto";
import {
  buildPaginationMeta,
  parsePagination,
  resolvePaginationForTotal,
} from "../../../common/utils/pagination.util";
import { PrismaService } from "../../../database/prisma/prisma.service";
import { SubscriptionPolicyService } from "../../subscriptions/subscription-policy.service";
import { AdminClientsQueryDto } from "../dto/admin-clients-query.dto";
import {
  ClientWorkspaceAuditQueryDto,
  ClientWorkspaceOutletsQueryDto,
  ClientWorkspaceTerminalsQueryDto,
  ClientWorkspaceUsersQueryDto,
} from "../dto/client-workspace-resource-query.dto";
import { InitiateClientOwnerRecoveryDto } from "../dto/initiate-client-owner-recovery.dto";
import { CreateClientOutletDto } from "../dto/create-client-outlet.dto";
import {
  ClientOutletTransitionAction,
  TransitionClientOutletDto,
} from "../dto/transition-client-outlet.dto";
import { UpdateClientIdentityDto } from "../dto/update-client-identity.dto";
import { UpdateClientOutletDto } from "../dto/update-client-outlet.dto";
import { CreateClientBusinessDto } from "../dto/create-client-business.dto";

type EffectiveSubscriptionStatus =
  | SubscriptionStatus
  | "PENDING"
  | "UNSUBSCRIBED";

type PlatformActor = {
  userId: string;
  email: string;
  role: string;
  businessId: string | null;
  platformRole?: string | null;
};

const OWNER_RECOVERY_TTL_MINUTES = 30;

function normalizedText(value: string | null | undefined) {
  const next = String(value ?? "").trim();
  return next || null;
}

function ownerRecoveryTokenHash(token: string) {
  return createHash("sha256").update(token).digest("hex");
}


function effectiveSubscriptionStatus(
  subscription:
    | {
        status: SubscriptionStatus;
        startsAt: Date;
        endsAt: Date;
        graceEndsAt?: Date | null;
      }
    | undefined,
  now: Date,
): EffectiveSubscriptionStatus {
  if (!subscription) {
    return "UNSUBSCRIBED";
  }

  if (
    subscription.status === SubscriptionStatus.CANCELLED ||
    subscription.status === SubscriptionStatus.SUSPENDED ||
    subscription.status === SubscriptionStatus.EXPIRED
  ) {
    return subscription.status;
  }

  if (subscription.startsAt.getTime() > now.getTime()) {
    return "PENDING";
  }

  if (subscription.status === SubscriptionStatus.GRACE) {
    return subscription.graceEndsAt &&
      subscription.graceEndsAt.getTime() > now.getTime()
      ? SubscriptionStatus.GRACE
      : SubscriptionStatus.EXPIRED;
  }

  if (subscription.endsAt.getTime() <= now.getTime()) {
    return subscription.graceEndsAt &&
      subscription.graceEndsAt.getTime() > now.getTime()
      ? SubscriptionStatus.GRACE
      : SubscriptionStatus.EXPIRED;
  }

  return subscription.status;
}


type ClientWorkspaceAuditActor = {
  id: string;
  name: string;
  email: string;
  role: string;
};

type ClientWorkspaceAuditEntry = {
  id: string;
  action: string;
  entityType: string;
  entityId: string;
  description: string | null;
  createdAt: Date;
  user: ClientWorkspaceAuditActor | null;
};

function normalizedAuditText(value: string | null | undefined) {
  return String(value ?? "")
    .trim()
    .replace(/\s+/g, " ")
    .toLowerCase();
}

function groupAdjacentSystemAuditEntries(
  entries: ClientWorkspaceAuditEntry[],
) {
  const grouped: Array<
    ClientWorkspaceAuditEntry & {
      repeatCount: number;
      groupedEntityCount: number;
      firstOccurredAt: Date;
      lastOccurredAt: Date;
      actorSource: "IDENTIFIED_USER" | "SYSTEM_OR_LEGACY";
    }
  > = [];
  const groupingWindowMs = 10 * 60 * 1000;
  const groupedEntityIds: Array<Set<string>> = [];

  for (const entry of entries) {
    const actorSource = entry.user
      ? ("IDENTIFIED_USER" as const)
      : ("SYSTEM_OR_LEGACY" as const);
    const previous = grouped[grouped.length - 1];
    const canGroup =
      actorSource === "SYSTEM_OR_LEGACY" &&
      previous?.actorSource === "SYSTEM_OR_LEGACY" &&
      previous.action === entry.action &&
      previous.entityType === entry.entityType &&
      normalizedAuditText(previous.description) ===
        normalizedAuditText(entry.description) &&
      Math.abs(
        previous.firstOccurredAt.getTime() - entry.createdAt.getTime(),
      ) <= groupingWindowMs;

    if (canGroup && previous) {
      previous.repeatCount += 1;
      previous.firstOccurredAt = entry.createdAt;
      const entityIds = groupedEntityIds[groupedEntityIds.length - 1];
      entityIds.add(entry.entityId);
      previous.groupedEntityCount = entityIds.size;
      continue;
    }

    grouped.push({
      ...entry,
      repeatCount: 1,
      groupedEntityCount: 1,
      firstOccurredAt: entry.createdAt,
      lastOccurredAt: entry.createdAt,
      actorSource,
    });
    groupedEntityIds.push(new Set([entry.entityId]));
  }

  return grouped;
}

@Injectable()
export class AdminService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly subscriptionPolicy: SubscriptionPolicyService,
  ) {}

  async getOverview() {
    const now = new Date();
    const onlineCutoff = new Date(now.getTime() - 15 * 60 * 1000);
    const staleCutoff = new Date(now.getTime() - 24 * 60 * 60 * 1000);

    const [
      businesses,
      totalOutlets,
      totalTerminals,
      totalUsers,
      onlineTerminals,
      staleActiveTerminals,
      recentClients,
    ] = await Promise.all([
      this.prisma.business.findMany({
        select: {
          id: true,
          lifecycleStatus: true,
          subscriptions: {
            orderBy: { createdAt: "desc" },
            take: 1,
            select: {
              status: true,
              startsAt: true,
              endsAt: true,
              graceEndsAt: true,
            },
          },
        },
      }),
      this.prisma.outlet.count(),
      this.prisma.terminal.count(),
      this.prisma.user.count({
        where: {
          businessId: { not: null },
        },
      }),
      this.prisma.terminal.count({
        where: {
          status: "ACTIVE",
          lastSeenAt: { gte: onlineCutoff },
        },
      }),
      this.prisma.terminal.count({
        where: {
          status: "ACTIVE",
          OR: [
            { lastSeenAt: null },
            { lastSeenAt: { lt: staleCutoff } },
          ],
        },
      }),
      this.prisma.business.findMany({
        orderBy: { createdAt: "desc" },
        take: 6,
        select: {
          id: true,
          name: true,
          legalName: true,
          panOrVat: true,
          lifecycleStatus: true,
          lifecycleVersion: true,
          createdAt: true,
          subscriptions: {
            orderBy: { createdAt: "desc" },
            take: 1,
            select: {
              planName: true,
              status: true,
              startsAt: true,
              endsAt: true,
              graceEndsAt: true,
              version: true,
              planVersionId: true,
              maxOutlets: true,
              maxTerminals: true,
              maxUsers: true,
              moduleKeys: true,
            },
          },
          users: {
            where: { role: "OWNER" },
            orderBy: { createdAt: "asc" },
            take: 1,
            select: {
              name: true,
              email: true,
            },
          },
          _count: {
            select: {
              outlets: true,
              terminals: true,
              users: true,
            },
          },
        },
      }),
    ]);

    const subscriptionStatusCounts: Record<EffectiveSubscriptionStatus, number> = {
      ACTIVE: 0,
      TRIAL: 0,
      GRACE: 0,
      PENDING: 0,
      EXPIRED: 0,
      SUSPENDED: 0,
      CANCELLED: 0,
      UNSUBSCRIBED: 0,
    };

    const lifecycleStatusCounts: Record<BusinessLifecycleStatus, number> = {
      DRAFT: 0,
      ACTIVE: 0,
      SUSPENDED: 0,
      ARCHIVED: 0,
    };

    for (const business of businesses) {
      const status = effectiveSubscriptionStatus(
        business.subscriptions[0],
        now,
      );
      subscriptionStatusCounts[status] += 1;
      lifecycleStatusCounts[business.lifecycleStatus] += 1;
    }

    return {
      generatedAt: now.toISOString(),
      totals: {
        clients: businesses.length,
        outlets: totalOutlets,
        terminals: totalTerminals,
        clientUsers: totalUsers,
      },
      subscriptionStatusCounts,
      lifecycleStatusCounts,
      terminalHealth: {
        online: onlineTerminals,
        stale: staleActiveTerminals,
        neverOrNotRecentlySeen: Math.max(
          totalTerminals - onlineTerminals,
          0,
        ),
      },
      recentClients: recentClients.map((business) => {
        const subscription = business.subscriptions[0];
        const owner = business.users[0];
        return {
          id: business.id,
          name: business.name,
          legalName: business.legalName,
          panOrVat: business.panOrVat,
          lifecycleStatus: business.lifecycleStatus,
          lifecycleVersion: business.lifecycleVersion,
          createdAt: business.createdAt,
          owner: owner ?? null,
          latestSubscription: subscription
            ? {
                ...subscription,
                effectiveStatus: effectiveSubscriptionStatus(
                  subscription,
                  now,
                ),
              }
            : null,
          counts: business._count,
        };
      }),
    };
  }

  async getClients(query: AdminClientsQueryDto = {}) {
    const parsed = parsePagination(query, {
      defaultPage: 1,
      defaultPageSize: 25,
      maxPageSize: 100,
    });
    const search = String(query.search || "").trim();

    const lifecycleStatus = query.lifecycleStatus ?? null;
    const subscriptionStatus = query.subscriptionStatus ?? null;
    const now = new Date();

    const where: Prisma.BusinessWhereInput = {
      ...(lifecycleStatus ? { lifecycleStatus } : {}),
      ...(search
        ? {
            OR: [
              { name: { contains: search, mode: "insensitive" as const } },
              { legalName: { contains: search, mode: "insensitive" as const } },
              { panOrVat: { contains: search, mode: "insensitive" as const } },
              { phone: { contains: search, mode: "insensitive" as const } },
              {
                users: {
                  some: {
                    OR: [
                      { name: { contains: search, mode: "insensitive" as const } },
                      { email: { contains: search, mode: "insensitive" as const } },
                    ],
                  },
                },
              },
            ],
          }
        : {}),
    };

    // Subscription filters must apply BEFORE pagination. Filter against the
    // exact latest subscription, not "subscriptions.some" (which can match
    // old contracts). Parameters are bound, never interpolated into SQL text.
    // This reproduces effectiveSubscriptionStatus() including grace windows.
    const searchCondition = search
      ? Prisma.sql`AND (
          STRPOS(LOWER(COALESCE(b."name", '')), LOWER(${search})) > 0 OR
          STRPOS(LOWER(COALESCE(b."legalName", '')), LOWER(${search})) > 0 OR
          STRPOS(LOWER(COALESCE(b."panOrVat", '')), LOWER(${search})) > 0 OR
          STRPOS(LOWER(COALESCE(b."phone", '')), LOWER(${search})) > 0 OR
          EXISTS (
            SELECT 1 FROM "User" AS u
            WHERE u."businessId" = b.id AND (
              STRPOS(LOWER(COALESCE(u."name", '')), LOWER(${search})) > 0 OR
              STRPOS(LOWER(COALESCE(u."email", '')), LOWER(${search})) > 0
            )
          )
        )`
      : Prisma.empty;
    const lifecycleCondition = lifecycleStatus
      ? Prisma.sql`AND b."lifecycleStatus" = ${lifecycleStatus}::"BusinessLifecycleStatus"`
      : Prisma.empty;
    const effectiveStatusExpression = Prisma.sql`CASE
      WHEN latest.id IS NULL THEN 'UNSUBSCRIBED'
      WHEN latest.status::text IN ('CANCELLED', 'SUSPENDED', 'EXPIRED')
        THEN latest.status::text
      WHEN latest."startsAt" > ${now} THEN 'PENDING'
      WHEN latest.status::text = 'GRACE' THEN
        CASE WHEN latest."graceEndsAt" > ${now} THEN 'GRACE' ELSE 'EXPIRED' END
      WHEN latest."endsAt" <= ${now} THEN
        CASE WHEN latest."graceEndsAt" > ${now} THEN 'GRACE' ELSE 'EXPIRED' END
      ELSE latest.status::text
    END`;
    const subscriptionCondition = subscriptionStatus === "ATTENTION"
      ? Prisma.sql`AND (${effectiveStatusExpression}) NOT IN ('ACTIVE', 'TRIAL')`
      : Prisma.sql`AND (${effectiveStatusExpression}) = ${subscriptionStatus ?? ""}`;
    const filteredFrom = Prisma.sql`
      FROM "Business" AS b
      LEFT JOIN LATERAL (
        SELECT s.id, s.status, s."startsAt", s."endsAt", s."graceEndsAt"
        FROM "Subscription" AS s
        WHERE s."businessId" = b.id
        ORDER BY s."createdAt" DESC, s.id DESC
        LIMIT 1
      ) AS latest ON TRUE
      WHERE TRUE ${searchCondition} ${lifecycleCondition} ${subscriptionCondition}
    `;

    let total: number;
    let matchingPageIds: string[] | null = null;
    if (subscriptionStatus) {
      const totalRows = await this.prisma.$queryRaw<Array<{ total: bigint }>>(
        Prisma.sql`SELECT COUNT(*) AS total ${filteredFrom}`,
      );
      total = Number(totalRows[0]?.total ?? 0);
    } else {
      total = await this.prisma.business.count({ where });
    }
    const resolved = resolvePaginationForTotal(parsed, total);
    if (subscriptionStatus) {
      const pageRows = await this.prisma.$queryRaw<Array<{ id: string }>>(
        Prisma.sql`
          SELECT b.id ${filteredFrom}
          ORDER BY b."createdAt" DESC, b.id DESC
          LIMIT ${resolved.pageSize} OFFSET ${resolved.skip}
        `,
      );
      matchingPageIds = pageRows.map((row) => row.id);
    }

    const businesses = await this.prisma.business.findMany({
      where: matchingPageIds === null ? where : { id: { in: matchingPageIds } },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      ...(matchingPageIds === null
        ? { skip: resolved.skip, take: resolved.pageSize }
        : {}),
      select: {
        id: true,
        name: true,
        legalName: true,
        panOrVat: true,
        phone: true,
        address: true,
        businessType: true,
        createdAt: true,
        updatedAt: true,
        lifecycleStatus: true,
        lifecycleVersion: true,
        lifecycleChangedAt: true,
        lifecycleReason: true,
        businessTaxProfile: {
          select: {
            cbmsEnabled: true,
            fiscalYear: true,
          },
        },
        subscriptions: {
          orderBy: [{ createdAt: "desc" }, { id: "desc" }],
          take: 1,
          select: {
            id: true,
            planName: true,
            status: true,
            startsAt: true,
            endsAt: true,
            graceEndsAt: true,
            createdAt: true,
          },
        },
        users: {
          where: { role: "OWNER" },
          orderBy: { createdAt: "asc" },
          take: 1,
          select: {
            id: true,
            name: true,
            email: true,
            status: true,
          },
        },
        terminals: {
          where: { lastSeenAt: { not: null } },
          orderBy: { lastSeenAt: "desc" },
          take: 1,
          select: {
            lastSeenAt: true,
          },
        },
        _count: {
          select: {
            outlets: true,
            terminals: true,
            users: true,
          },
        },
      },
    });

    const items = businesses.map((business) => {
      const latestSubscription = business.subscriptions[0];
      const owner = business.users[0];
      const lastSeenAt = business.terminals[0]?.lastSeenAt ?? null;

      return {
        id: business.id,
        name: business.name,
        legalName: business.legalName,
        panOrVat: business.panOrVat,
        phone: business.phone,
        address: business.address,
        businessType: business.businessType,
        createdAt: business.createdAt,
        updatedAt: business.updatedAt,
        lifecycleStatus: business.lifecycleStatus,
        lifecycleVersion: business.lifecycleVersion,
        lifecycleChangedAt: business.lifecycleChangedAt,
        lifecycleReason: business.lifecycleReason,
        lastActivityAt: lastSeenAt ?? business.updatedAt,
        owner: owner ?? null,
        fiscal: business.businessTaxProfile
          ? {
              configured: true,
              cbmsEnabled: business.businessTaxProfile.cbmsEnabled,
              fiscalYear: business.businessTaxProfile.fiscalYear,
            }
          : {
              configured: false,
              cbmsEnabled: false,
              fiscalYear: null,
            },
        latestSubscription: latestSubscription
          ? {
              ...latestSubscription,
              effectiveStatus: effectiveSubscriptionStatus(
                latestSubscription,
                now,
              ),
            }
          : null,
        counts: business._count,
      };
    });

    return {
      items,
      pagination: buildPaginationMeta({
        page: resolved.page,
        pageSize: resolved.pageSize,
        total,
        itemCount: items.length,
      }),
      filters: {
        search,
        lifecycleStatus,
        subscriptionStatus,
      },
    };
  }


  async getClientDetail(businessId: string) {
    const now = new Date();
    const onlineCutoff = new Date(now.getTime() - 15 * 60 * 1000);
    const staleCutoff = new Date(now.getTime() - 24 * 60 * 60 * 1000);

    const [business, cbmsGroups, invoiceGroups] = await Promise.all([
      this.prisma.business.findUnique({
        where: { id: businessId },
        select: {
          id: true,
          name: true,
          legalName: true,
          panOrVat: true,
          phone: true,
          address: true,
          businessType: true,
          createdAt: true,
          updatedAt: true,
          businessTaxProfile: {
            select: {
              legalName: true,
              tradeName: true,
              panVatNo: true,
              vatRegistered: true,
              registeredAddress: true,
              province: true,
              district: true,
              municipality: true,
              wardNo: true,
              phone: true,
              email: true,
              branchCode: true,
              fiscalYear: true,
              invoicePrefix: true,
              defaultVatRate: true,
              cbmsEnabled: true,
              createdAt: true,
              updatedAt: true,
            },
          },
          fiscalYears: {
            orderBy: [{ isActive: "desc" }, { startsAt: "desc" }],
            select: {
              id: true,
              name: true,
              startsAt: true,
              endsAt: true,
              isActive: true,
              createdAt: true,
              updatedAt: true,
            },
          },
          subscriptions: {
            orderBy: [{ createdAt: "desc" }, { id: "desc" }],
            take: 12,
            select: {
              id: true,
              planName: true,
              status: true,
              startsAt: true,
              endsAt: true,
              graceEndsAt: true,
              createdAt: true,
              updatedAt: true,
            },
          },
          users: {
            orderBy: [{ role: "asc" }, { createdAt: "asc" }],
            select: {
              id: true,
              name: true,
              email: true,
              role: true,
              status: true,
              mustChangePassword: true,
              createdAt: true,
              updatedAt: true,
              outletAccesses: {
                where: { isActive: true },
                orderBy: [{ isPrimary: "desc" }, { createdAt: "asc" }],
                select: {
                  outletId: true,
                  role: true,
                  isPrimary: true,
                  isActive: true,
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
          },
          outlets: {
            orderBy: [
              { isDefault: "desc" },
              { sortOrder: "asc" },
              { name: "asc" },
            ],
            select: {
              id: true,
              name: true,
              code: true,
              type: true,
              status: true,
              address: true,
              phone: true,
              email: true,
              timezone: true,
              defaultCutoffTime: true,
              isDefault: true,
              sortOrder: true,
              createdAt: true,
              updatedAt: true,
              _count: {
                select: {
                  terminals: true,
                  userAccesses: true,
                  moduleSettings: true,
                },
              },
            },
          },
          terminals: {
            orderBy: [
              { status: "asc" },
              { isDefault: "desc" },
              { createdAt: "asc" },
            ],
            select: {
              id: true,
              outletId: true,
              name: true,
              code: true,
              terminalType: true,
              deviceCode: true,
              status: true,
              isDefault: true,
              lastSeenAt: true,
              createdAt: true,
              updatedAt: true,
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
          businessModuleSettings: {
            orderBy: { moduleKey: "asc" },
            select: {
              id: true,
              moduleKey: true,
              isEnabled: true,
              source: true,
              enabledAt: true,
              disabledAt: true,
              updatedAt: true,
            },
          },
          auditLogs: {
            orderBy: [{ createdAt: "desc" }, { id: "desc" }],
            take: 30,
            select: {
              id: true,
              action: true,
              entityType: true,
              entityId: true,
              description: true,
              createdAt: true,
              user: {
                select: {
                  id: true,
                  name: true,
                  email: true,
                  role: true,
                },
              },
            },
          },
          _count: {
            select: {
              outlets: true,
              terminals: true,
              users: true,
              subscriptions: true,
              fiscalYears: true,
              taxInvoices: true,
              cbmsSyncLogs: true,
              businessModuleSettings: true,
              auditLogs: true,
            },
          },
        },
      }),
      this.prisma.cbmsSyncLog.groupBy({
        by: ["status"],
        where: { businessId },
        _count: { _all: true },
      }),
      this.prisma.taxInvoice.groupBy({
        by: ["status"],
        where: { businessId },
        _count: { _all: true },
      }),
    ]);

    if (!business) {
      throw new NotFoundException("Client business not found");
    }

    const policy = await this.subscriptionPolicy.resolveForBusiness(
      businessId,
    );
    const effectiveSubscription = policy.subscription;
    const effectivePolicyStatus = policy.effectiveStatus;

    const owners = business.users.filter(
      (user) => user.role === "OWNER",
    );
    const primaryOwner =
      owners.find((user) => user.status === "ACTIVE") ??
      owners[0] ??
      null;

    const activeFiscalYear =
      business.fiscalYears.find((year) => year.isActive) ?? null;

    const userRoleCounts = business.users.reduce<Record<string, number>>(
      (counts, user) => {
        counts[user.role] = (counts[user.role] ?? 0) + 1;
        return counts;
      },
      {},
    );

    const userStatusCounts = business.users.reduce<Record<string, number>>(
      (counts, user) => {
        counts[user.status] = (counts[user.status] ?? 0) + 1;
        return counts;
      },
      {},
    );

    const outletStatusCounts = business.outlets.reduce<Record<string, number>>(
      (counts, outlet) => {
        counts[outlet.status] = (counts[outlet.status] ?? 0) + 1;
        return counts;
      },
      {},
    );

    const terminalStatusCounts =
      business.terminals.reduce<Record<string, number>>(
        (counts, terminal) => {
          counts[terminal.status] =
            (counts[terminal.status] ?? 0) + 1;
          return counts;
        },
        {},
      );

    const cbmsStatusCounts = cbmsGroups.reduce<Record<string, number>>(
      (counts, group) => {
        counts[group.status] = group._count._all;
        return counts;
      },
      {},
    );

    const invoiceStatusCounts =
      invoiceGroups.reduce<Record<string, number>>(
        (counts, group) => {
          counts[group.status] = group._count._all;
          return counts;
        },
        {},
      );

    const terminalHealth = business.terminals.map((terminal) => {
      let connectivity:
        | "ONLINE"
        | "RECENTLY_OFFLINE"
        | "STALE"
        | "NEVER_SEEN"
        | "INACTIVE";

      if (terminal.status !== "ACTIVE") {
        connectivity = "INACTIVE";
      } else if (!terminal.lastSeenAt) {
        connectivity = "NEVER_SEEN";
      } else if (terminal.lastSeenAt.getTime() >= onlineCutoff.getTime()) {
        connectivity = "ONLINE";
      } else if (terminal.lastSeenAt.getTime() < staleCutoff.getTime()) {
        connectivity = "STALE";
      } else {
        connectivity = "RECENTLY_OFFLINE";
      }

      return {
        ...terminal,
        connectivity,
      };
    });

    const terminalActivityDates = business.terminals
      .map((terminal) => terminal.lastSeenAt)
      .filter((value): value is Date => value instanceof Date)
      .sort((a, b) => b.getTime() - a.getTime());

    const latestTerminalActivityAt =
      terminalActivityDates[0] ?? null;

    type ReadinessState =
      | "READY"
      | "ATTENTION"
      | "BLOCKED"
      | "INFORMATIONAL";
    type ReadinessItem = {
      key: string;
      label: string;
      state: ReadinessState;
      message: string;
      recommendedAction?: string;
      scoreEligible: boolean;
    };

    const activeOwnerCount = owners.filter(
      (user) => user.status === "ACTIVE",
    ).length;
    const activeOutletCount = business.outlets.filter(
      (outlet) => outlet.status === "ACTIVE",
    ).length;
    const activeTerminalCount = business.terminals.filter(
      (terminal) => terminal.status === "ACTIVE",
    ).length;
    const onlineTerminalCount = terminalHealth.filter(
      (terminal) => terminal.connectivity === "ONLINE",
    ).length;
    const staleOrNeverSeenTerminalCount = terminalHealth.filter(
      (terminal) =>
        terminal.connectivity === "STALE" ||
        terminal.connectivity === "NEVER_SEEN",
    ).length;
    const enabledBusinessModuleCount =
      business.businessModuleSettings.filter(
        (moduleSetting) => moduleSetting.isEnabled,
      ).length;
    const effectiveModuleCount = policy.moduleKeys.length;
    const suppressedModuleKeys =
      "suppressedModuleKeys" in policy
        ? (policy.suppressedModuleKeys ?? [])
        : [];
    const activeOverrideCount = policy.activeOverrides.length;
    const inactiveTerminalCount =
      business.terminals.length - activeTerminalCount;
    const terminalConnectivityCounts =
      terminalHealth.reduce<Record<string, number>>(
        (counts, terminal) => {
          counts[terminal.connectivity] =
            (counts[terminal.connectivity] ?? 0) + 1;
          return counts;
        },
        {},
      );
    const cbmsPosture = !business.businessTaxProfile
      ? {
          mode: "NOT_ASSESSED" as const,
          readinessState: "INFORMATIONAL" as const,
          message:
            "CBMS applicability is not assessed until the fiscal profile is configured.",
          readinessImpact: false,
        }
      : business.businessTaxProfile.cbmsEnabled
        ? {
            mode: "ENABLED" as const,
            readinessState: "READY" as const,
            message: "CBMS is enabled in the fiscal profile.",
            readinessImpact: true,
          }
        : {
            mode: "DISABLED_NOT_DECLARED_REQUIRED" as const,
            readinessState: "INFORMATIONAL" as const,
            message:
              "CBMS is disabled. The current fiscal profile does not declare that CBMS is mandatory, so this does not reduce readiness.",
            readinessImpact: false,
          };
    const groupedOverviewAuditItems = groupAdjacentSystemAuditEntries(
      business.auditLogs.map((entry) => ({
        ...entry,
        user: entry.user,
      })),
    );

    const readinessItems: ReadinessItem[] = [
      {
        key: "OWNER",
        label: "Client owner",
        state:
          owners.length === 0
            ? "BLOCKED"
            : activeOwnerCount > 0
              ? "READY"
              : "ATTENTION",
        message:
          owners.length === 0
            ? "No tenant OWNER account is configured."
            : activeOwnerCount > 0
              ? `${activeOwnerCount} active OWNER account${
                  activeOwnerCount === 1 ? "" : "s"
                } configured.`
              : "OWNER accounts exist, but none are active.",
        recommendedAction:
          owners.length === 0
            ? "Create or recover the primary owner account."
            : activeOwnerCount > 0
              ? undefined
              : "Reactivate an owner account or complete owner recovery.",
        scoreEligible: true,
      },
      {
        key: "SUBSCRIPTION",
        label: "Subscription",
        state:
          effectivePolicyStatus === "UNSUBSCRIBED"
            ? "BLOCKED"
            : policy.accessAllowed
              ? "READY"
              : "ATTENTION",
        message:
          effectivePolicyStatus === "UNSUBSCRIBED"
            ? "No subscription record is configured."
            : `${effectiveSubscription?.planName ?? "Plan"} is ${String(
                effectivePolicyStatus,
              ).toLowerCase()}. ${policy.accessMessage}`,
        recommendedAction: policy.accessAllowed
          ? undefined
          : "Review the subscription dates, status and access policy.",
        scoreEligible: true,
      },
      {
        key: "OUTLETS",
        label: "Outlet footprint",
        state:
          business.outlets.length === 0
            ? "BLOCKED"
            : activeOutletCount > 0
              ? "READY"
              : "ATTENTION",
        message:
          business.outlets.length === 0
            ? "No outlet is configured."
            : `${activeOutletCount} active of ${business.outlets.length} registered outlet${
                business.outlets.length === 1 ? "" : "s"
              }.`,
        recommendedAction:
          business.outlets.length === 0
            ? "Create the first operational outlet."
            : activeOutletCount > 0
              ? undefined
              : "Reactivate at least one registered outlet.",
        scoreEligible: true,
      },
      {
        key: "TERMINAL_REGISTRATION",
        label: "Operational station registration",
        state:
          business.terminals.length === 0
            ? "BLOCKED"
            : activeTerminalCount > 0
              ? "READY"
              : "ATTENTION",
        message:
          business.terminals.length === 0
            ? "No fixed operational station is registered."
            : `${activeTerminalCount} active of ${business.terminals.length} registered operational station${
                business.terminals.length === 1 ? "" : "s"
              }. Staff users and ordinary waiter-phone sessions are governed separately.`,
        recommendedAction:
          business.terminals.length === 0
            ? "Register the first Main POS or front-desk station."
            : activeTerminalCount > 0
              ? undefined
              : "Reactivate at least one registered operational station.",
        scoreEligible: true,
      },
      {
        key: "TERMINAL_CONNECTIVITY",
        label: "Station connection evidence",
        state:
          business.terminals.length === 0
            ? "BLOCKED"
            : onlineTerminalCount > 0
              ? "READY"
              : latestTerminalActivityAt
                ? "ATTENTION"
                : "INFORMATIONAL",
        message:
          business.terminals.length === 0
            ? "Connection evidence cannot be evaluated without a registered operational station."
            : onlineTerminalCount > 0
              ? `${onlineTerminalCount} operational station${
                  onlineTerminalCount === 1 ? "" : "s"
                } reported activity within the last 15 minutes.`
              : latestTerminalActivityAt
                ? `${staleOrNeverSeenTerminalCount} active operational station${
                    staleOrNeverSeenTerminalCount === 1 ? " has" : "s have"
                  } stale or missing recent connection evidence.`
                : "No operational-station heartbeat evidence has been recorded. Administrative registration remains authoritative, so this is informational rather than a readiness failure.",
        recommendedAction:
          business.terminals.length === 0
            ? "Register the first Main POS or front-desk station."
            : onlineTerminalCount > 0 || !latestTerminalActivityAt
              ? undefined
              : "Open Outlets and review the station's latest connection evidence.",
        scoreEligible:
          business.terminals.length === 0 ||
          latestTerminalActivityAt !== null,
      },
      {
        key: "FISCAL_PROFILE",
        label: "Fiscal identity",
        state: business.businessTaxProfile
          ? "READY"
          : "ATTENTION",
        message: business.businessTaxProfile
          ? "Business tax profile is configured."
          : "Business tax profile is not configured.",
        recommendedAction: business.businessTaxProfile
          ? undefined
          : "Configure the business fiscal identity.",
        scoreEligible: true,
      },
      {
        key: "FISCAL_YEAR",
        label: "Active fiscal year",
        state: activeFiscalYear ? "READY" : "ATTENTION",
        message: activeFiscalYear
          ? `${activeFiscalYear.name} is active.`
          : "No active fiscal-year record is configured.",
        recommendedAction: activeFiscalYear
          ? undefined
          : "Configure and activate the current fiscal year.",
        scoreEligible: true,
      },
      {
        key: "CBMS",
        label: "CBMS posture",
        state: cbmsPosture.readinessState,
        message: cbmsPosture.message,
        recommendedAction:
          cbmsPosture.mode === "NOT_ASSESSED"
            ? "Complete the fiscal profile before assessing CBMS posture."
            : undefined,
        scoreEligible: cbmsPosture.readinessImpact,
      },
      {
        key: "MODULES",
        label: "Module entitlements",
        state: !policy.accessAllowed
          ? "BLOCKED"
          : effectiveModuleCount > 0
            ? "READY"
            : "ATTENTION",
        message: !policy.accessAllowed
          ? `Effective module access is denied. ${policy.accessMessage}`
          : effectiveModuleCount > 0
            ? `${effectiveModuleCount} effective module${
                effectiveModuleCount === 1 ? "" : "s"
              } resolved from the canonical subscription policy${
                activeOverrideCount > 0
                  ? ` with ${activeOverrideCount} active override${
                      activeOverrideCount === 1 ? "" : "s"
                    }`
                  : ""
              }.`
            : "No active product module is included in the effective entitlement.",
        recommendedAction:
          !policy.accessAllowed || effectiveModuleCount === 0
            ? "Review the plan, product availability and temporary overrides."
            : undefined,
        scoreEligible: true,
      },
    ];

    const readyCount = readinessItems.filter(
      (item) => item.state === "READY",
    ).length;
    const blockedCount = readinessItems.filter(
      (item) => item.state === "BLOCKED",
    ).length;
    const attentionCount = readinessItems.filter(
      (item) => item.state === "ATTENTION",
    ).length;
    const informationCount = readinessItems.filter(
      (item) => item.state === "INFORMATIONAL",
    ).length;
    const scoredReadinessItems = readinessItems.filter(
      (item) => item.scoreEligible,
    );
    const scoredReadyCount = scoredReadinessItems.filter(
      (item) => item.state === "READY",
    ).length;
    const overallReadiness: ReadinessState =
      blockedCount > 0
        ? "BLOCKED"
        : attentionCount > 0
          ? "ATTENTION"
          : "READY";

    return {
      generatedAt: now.toISOString(),
      business: {
        id: business.id,
        name: business.name,
        legalName: business.legalName,
        panOrVat: business.panOrVat,
        phone: business.phone,
        address: business.address,
        businessType: business.businessType,
        createdAt: business.createdAt,
        updatedAt: business.updatedAt,
      },
      counts: business._count,
      readiness: {
        status: overallReadiness,
        score: scoredReadinessItems.length
          ? Math.round(
              (scoredReadyCount / scoredReadinessItems.length) * 100,
            )
          : 0,
        readyCount,
        attentionCount,
        blockedCount,
        informationCount,
        scoredItemCount: scoredReadinessItems.length,
        items: readinessItems,
      },
      owner: primaryOwner,
      users: {
        items: business.users,
        roleCounts: userRoleCounts,
        statusCounts: userStatusCounts,
      },
      outlets: {
        items: business.outlets,
        statusCounts: outletStatusCounts,
      },
      terminals: {
        items: terminalHealth,
        statusCounts: terminalStatusCounts,
        registeredCount: business.terminals.length,
        activeRegisteredCount: activeTerminalCount,
        inactiveRegisteredCount: inactiveTerminalCount,
        connectivityCounts: terminalConnectivityCounts,
        onlineCount: onlineTerminalCount,
        staleOrNeverSeenCount: staleOrNeverSeenTerminalCount,
        latestActivityAt: latestTerminalActivityAt,
      },
      subscription: {
        latest: effectiveSubscription
          ? {
              id: effectiveSubscription.id,
              planName: effectiveSubscription.planName,
              status: effectiveSubscription.status,
              startsAt: effectiveSubscription.startsAt,
              endsAt: effectiveSubscription.endsAt,
              graceEndsAt: effectiveSubscription.graceEndsAt,
              createdAt: effectiveSubscription.createdAt,
              updatedAt: effectiveSubscription.updatedAt,
              effectiveStatus: effectivePolicyStatus,
            }
          : null,
        history: business.subscriptions.map(
          (subscription) => ({
            ...subscription,
            effectiveStatus:
              effectiveSubscriptionStatus(subscription, now),
          }),
        ),
      },
      governance: {
        source: "SUBSCRIPTION_POLICY" as const,
        accessAllowed: policy.accessAllowed,
        accessMessage: policy.accessMessage,
        effectiveSubscriptionStatus: effectivePolicyStatus,
        effectiveModuleKeys: policy.moduleKeys,
        effectiveModuleCount,
        suppressedModuleKeys,
        suppressedModuleCount: suppressedModuleKeys.length,
        activeOverrideCount,
      },
      fiscal: {
        profile: business.businessTaxProfile
          ? {
              ...business.businessTaxProfile,
              defaultVatRate: Number(
                business.businessTaxProfile.defaultVatRate,
              ),
            }
          : null,
        activeFiscalYear,
        years: business.fiscalYears,
        invoiceStatusCounts,
        cbmsStatusCounts,
        cbmsPosture,
      },
      modules: {
        items: business.businessModuleSettings,
        explicitBusinessSettingCount:
          business.businessModuleSettings.length,
        enabledExplicitBusinessSettingCount: enabledBusinessModuleCount,
        disabledExplicitBusinessSettingCount:
          business.businessModuleSettings.length -
          enabledBusinessModuleCount,
        enabledCount: enabledBusinessModuleCount,
        disabledCount:
          business.businessModuleSettings.length -
          enabledBusinessModuleCount,
      },
      audit: {
        items: groupedOverviewAuditItems,
        total: business._count.auditLogs,
        returned: business.auditLogs.length,
        groupedReturned: groupedOverviewAuditItems.length,
        metadataIncluded: false,
      },
      activity: {
        latestTerminalActivityAt,
        businessUpdatedAt: business.updatedAt,
      },
      security: {
        readOnly: true,
        tenantOperationalDataEntered: false,
        rawCbmsPayloadsIncluded: false,
        passwordsIncluded: false,
      },
    };
  }


  async getClientOutlets(
    businessId: string,
    query: ClientWorkspaceOutletsQueryDto,
  ) {
    await this.requireClientBusiness(businessId);
    const parsed = parsePagination(query, {
      defaultPageSize: 25,
      maxPageSize: 100,
    });
    const search = String(query.search || "").trim();
    const where: Prisma.OutletWhereInput = {
      businessId,
      ...(query.status ? { status: query.status } : {}),
      ...(search
        ? {
            OR: [
              { name: { contains: search, mode: "insensitive" } },
              { code: { contains: search, mode: "insensitive" } },
              { address: { contains: search, mode: "insensitive" } },
              { phone: { contains: search, mode: "insensitive" } },
              { email: { contains: search, mode: "insensitive" } },
            ],
          }
        : {}),
    };

    const total = await this.prisma.outlet.count({ where });
    const resolved = resolvePaginationForTotal(parsed, total);
    const items = await this.prisma.outlet.findMany({
      where,
      orderBy: [
        { isDefault: "desc" },
        { sortOrder: "asc" },
        { name: "asc" },
        { id: "asc" },
      ],
      skip: resolved.skip,
      take: resolved.pageSize,
      select: {
        id: true,
        name: true,
        code: true,
        type: true,
        status: true,
        address: true,
        phone: true,
        email: true,
        timezone: true,
        defaultCutoffTime: true,
        isDefault: true,
        sortOrder: true,
        createdAt: true,
        updatedAt: true,
        _count: {
          select: {
            terminals: true,
            userAccesses: true,
            moduleSettings: true,
          },
        },
        moduleSettings: {
          select: {
            isEnabled: true,
          },
        },
      },
    });
    const workspaceItems = items.map(({ moduleSettings, ...outlet }) => {
      const enabledRuleCount = moduleSettings.filter(
        (setting) => setting.isEnabled,
      ).length;
      return {
        ...outlet,
        moduleScope: {
          explicitRuleCount: moduleSettings.length,
          enabledRuleCount,
          disabledRuleCount: moduleSettings.length - enabledRuleCount,
          meaning:
            "Outlet-specific module rules; effective client access is governed by the canonical subscription policy.",
        },
      };
    });

    return {
      items: workspaceItems,
      pagination: buildPaginationMeta({
        page: resolved.page,
        pageSize: resolved.pageSize,
        total,
        itemCount: items.length,
      }),
      filters: {
        search,
        status: query.status ?? null,
      },
    };
  }

  async getClientOutletGovernance(
    businessId: string,
    outletId: string,
  ) {
    const business = await this.prisma.business.findUnique({
      where: { id: businessId },
      select: {
        id: true,
        name: true,
        lifecycleStatus: true,
        businessTaxProfile: {
          select: {
            id: true,
            panVatNo: true,
          },
        },
        fiscalYears: {
          where: { isActive: true },
          orderBy: [{ startsAt: "desc" }, { id: "desc" }],
          take: 1,
          select: {
            id: true,
            name: true,
          },
        },
      },
    });
    if (!business) {
      throw new NotFoundException("Client business not found");
    }

    const outlet = await this.prisma.outlet.findFirst({
      where: {
        id: outletId,
        businessId,
      },
      select: {
        id: true,
        name: true,
        code: true,
        type: true,
        status: true,
        address: true,
        phone: true,
        email: true,
        timezone: true,
        defaultCutoffTime: true,
        isDefault: true,
        sortOrder: true,
        createdAt: true,
        updatedAt: true,
      },
    });
    if (!outlet) {
      throw new NotFoundException("Outlet not found");
    }

    const [impact, activeOutletCount, policy] = await Promise.all([
      this.getClientOutletImpact(this.prisma, businessId, outletId),
      this.prisma.outlet.count({
        where: {
          businessId,
          status: OutletStatus.ACTIVE,
        },
      }),
      this.subscriptionPolicy.resolveForBusiness(businessId),
    ]);

    return this.serializeClientOutletGovernance({
      business,
      outlet,
      impact,
      activeOutletCount,
      policy,
    });
  }

  async createClientOutlet(
    actor: PlatformActor,
    businessId: string,
    dto: CreateClientOutletDto,
    idempotencyKey?: string,
  ) {
    this.requirePlatformOutletActor(actor);
    const requestKey = this.requireOutletIdempotencyKey(idempotencyKey);
    const idempotencyKeyFingerprint =
      this.outletMutationFingerprint(requestKey);
    const requestFingerprint = this.outletMutationFingerprint(
      JSON.stringify({
        businessId,
        name: dto.name.trim(),
        code: dto.code.trim().toUpperCase(),
        type: dto.type,
        address: normalizedText(dto.address),
        phone: normalizedText(dto.phone),
        email: normalizedText(dto.email)?.toLowerCase() ?? null,
        timezone: dto.timezone.trim(),
        defaultCutoffTime: dto.defaultCutoffTime.trim(),
        makeDefault: Boolean(dto.makeDefault),
        provisionDefaultTerminal:
          dto.provisionDefaultTerminal !== false,
        reasonCategory: dto.reasonCategory,
        reason: dto.reason.trim(),
        supportReference: normalizedText(dto.supportReference),
      }),
    );

    const replayAudit = await this.prisma.platformAuditLog.findFirst({
      where: {
        targetBusinessId: businessId,
        action: "CLIENT_OUTLET_CREATED",
        metadata: {
          path: ["idempotencyKeyFingerprint"],
          equals: idempotencyKeyFingerprint,
        },
      },
      orderBy: { createdAt: "desc" },
      select: {
        entityId: true,
        metadata: true,
      },
    });
    if (replayAudit) {
      const replayMetadata =
        replayAudit.metadata &&
        typeof replayAudit.metadata === "object" &&
        !Array.isArray(replayAudit.metadata)
          ? (replayAudit.metadata as Record<string, unknown>)
          : {};
      if (replayMetadata.requestFingerprint !== requestFingerprint) {
        throw new ConflictException(
          "This idempotency key was already used for a different outlet request.",
        );
      }
      const replayOutlet = await this.prisma.outlet.findFirst({
        where: {
          id: replayAudit.entityId,
          businessId,
        },
      });
      if (replayOutlet) {
        return {
          message: "Outlet creation replayed safely.",
          outlet: replayOutlet,
          idempotentReplay: true,
        };
      }
    }

    const business = await this.prisma.business.findUnique({
      where: { id: businessId },
      select: {
        id: true,
        name: true,
        lifecycleStatus: true,
      },
    });
    if (!business) {
      throw new NotFoundException("Client business not found");
    }
    if (business.lifecycleStatus !== BusinessLifecycleStatus.ACTIVE) {
      throw new ConflictException(
        "Outlets can be created only while the client lifecycle is active.",
      );
    }

    const [taxProfile, activeFiscalYear] = await Promise.all([
      this.prisma.businessTaxProfile.findUnique({
        where: { businessId },
        select: { id: true },
      }),
      this.prisma.fiscalYear.findFirst({
        where: { businessId, isActive: true },
        orderBy: [{ startsAt: "desc" }, { id: "desc" }],
        select: { id: true, name: true },
      }),
    ]);
    if (!taxProfile || !activeFiscalYear) {
      throw new ConflictException({
        code: "OUTLET_FISCAL_READINESS_REQUIRED",
        message:
          "Configure the taxpayer profile and an active fiscal year before provisioning an operational outlet.",
        fiscalReadiness: {
          taxpayerProfileConfigured: Boolean(taxProfile),
          activeFiscalYear: activeFiscalYear?.name ?? null,
        },
      });
    }

    const normalizedCode = dto.code.trim().toUpperCase();
    const expectedConfirmation = `CREATE OUTLET ${normalizedCode}`;
    if (dto.confirmation.trim() !== expectedConfirmation) {
      throw new BadRequestException(
        `Type exactly: ${expectedConfirmation}`,
      );
    }

    const provisionDefaultTerminal =
      dto.provisionDefaultTerminal !== false;
    const capacityDelta = {
      outlets: 1,
      terminals: provisionDefaultTerminal ? 1 : 0,
    };
    await this.subscriptionPolicy.assertResourceCapacity(
      businessId,
      capacityDelta,
    );

    const duplicate = await this.prisma.outlet.findFirst({
      where: {
        businessId,
        OR: [
          {
            code: {
              equals: normalizedCode,
              mode: "insensitive",
            },
          },
          {
            name: {
              equals: dto.name.trim(),
              mode: "insensitive",
            },
          },
        ],
      },
      select: {
        id: true,
        name: true,
        code: true,
        status: true,
      },
    });
    if (duplicate) {
      throw new ConflictException(
        `Outlet ${duplicate.name} (${duplicate.code}) already uses this name or code.`,
      );
    }

    const created = await this.prisma.$transaction(
      async (tx) => {
        const policy =
          await this.subscriptionPolicy.assertResourceCapacity(
            businessId,
            capacityDelta,
            tx,
          );
        const transactionDuplicate = await tx.outlet.findFirst({
          where: {
            businessId,
            OR: [
              {
                code: {
                  equals: normalizedCode,
                  mode: "insensitive",
                },
              },
              {
                name: {
                  equals: dto.name.trim(),
                  mode: "insensitive",
                },
              },
            ],
          },
          select: {
            name: true,
            code: true,
          },
        });
        if (transactionDuplicate) {
          throw new ConflictException(
            `Outlet ${transactionDuplicate.name} (${transactionDuplicate.code}) already uses this name or code.`,
          );
        }

        const activeOutletCount = await tx.outlet.count({
          where: {
            businessId,
            status: OutletStatus.ACTIVE,
          },
        });
        const makeDefault =
          Boolean(dto.makeDefault) || activeOutletCount === 0;
        if (makeDefault) {
          await tx.outlet.updateMany({
            where: { businessId },
            data: { isDefault: false },
          });
        }

        const lastOutlet = await tx.outlet.findFirst({
          where: { businessId },
          orderBy: [{ sortOrder: "desc" }, { createdAt: "desc" }],
          select: { sortOrder: true },
        });
        const outlet = await tx.outlet.create({
          data: {
            businessId,
            name: dto.name.trim(),
            code: normalizedCode,
            type: dto.type,
            status: OutletStatus.ACTIVE,
            address: normalizedText(dto.address),
            phone: normalizedText(dto.phone),
            email:
              normalizedText(dto.email)?.toLowerCase() ?? null,
            timezone: dto.timezone.trim(),
            defaultCutoffTime: dto.defaultCutoffTime.trim(),
            isDefault: makeDefault,
            sortOrder: (lastOutlet?.sortOrder ?? -10) + 10,
          },
        });

        let terminal:
          | {
              id: string;
              name: string;
              code: string;
              status: TerminalStatus;
            }
          | null = null;
        if (provisionDefaultTerminal) {
          const terminalCode =
            await this.nextAvailableTerminalCode(
              tx,
              businessId,
              `${normalizedCode}-POS`,
            );
          terminal = await tx.terminal.create({
            data: {
              businessId,
              outletId: outlet.id,
              name: "Main POS",
              code: terminalCode,
              terminalType: "POS",
              status: TerminalStatus.ACTIVE,
              isDefault: true,
            },
            select: {
              id: true,
              name: true,
              code: true,
              status: true,
            },
          });
        }

        if (policy.moduleKeys.length) {
          await tx.outletModuleSetting.createMany({
            data: policy.moduleKeys.map((moduleKey) => ({
              businessId,
              outletId: outlet.id,
              moduleKey,
              isEnabled: true,
              source: ModuleSettingSource.PRESET,
              updatedByUserId: actor.userId,
              updatedByName: actor.email,
            })),
            skipDuplicates: true,
          });
        }

        const auditReceipt = await tx.platformAuditLog.create({
          data: {
            actorUserId: actor.userId,
            targetBusinessId: businessId,
            action: "CLIENT_OUTLET_CREATED",
            entityType: "Outlet",
            entityId: outlet.id,
            description:
              "A governed client outlet was created.",
            beforeState: Prisma.JsonNull,
            afterState: {
              id: outlet.id,
              name: outlet.name,
              code: outlet.code,
              type: outlet.type,
              status: outlet.status,
              timezone: outlet.timezone,
              defaultCutoffTime: outlet.defaultCutoffTime,
              isDefault: outlet.isDefault,
              defaultTerminalProvisioned: Boolean(terminal),
              effectiveModuleRulesCreated:
                policy.moduleKeys.length,
            },
            metadata: {
              reasonCategory: dto.reasonCategory,
              reason: dto.reason.trim(),
              supportReference: normalizedText(dto.supportReference),
              impactAcknowledged: dto.impactAcknowledged,
              actorRole: actor.platformRole || actor.role,
              idempotencyKeyFingerprint,
              requestFingerprint,
              rawIdempotencyKeyPersistedInAudit: false,
              credentialsIncluded: false,
            },
          },
          select: {
            id: true,
            createdAt: true,
          },
        });

        return {
          outlet,
          terminal,
          moduleRuleCount: policy.moduleKeys.length,
          auditReceipt,
        };
      },
      {
        isolationLevel:
          Prisma.TransactionIsolationLevel.Serializable,
        timeout: 20_000,
      },
    );

    return {
      message: "Outlet created successfully.",
      outlet: created.outlet,
      terminal: created.terminal,
      moduleRuleCount: created.moduleRuleCount,
      auditReceipt: {
        id: created.auditReceipt.id,
        createdAt: created.auditReceipt.createdAt.toISOString(),
      },
      idempotentReplay: false,
    };
  }

  async updateClientOutlet(
    actor: PlatformActor,
    businessId: string,
    outletId: string,
    dto: UpdateClientOutletDto,
  ) {
    this.requirePlatformOutletActor(actor);

    const current = await this.prisma.outlet.findFirst({
      where: {
        id: outletId,
        businessId,
      },
      select: {
        id: true,
        name: true,
        code: true,
        type: true,
        status: true,
        address: true,
        phone: true,
        email: true,
        timezone: true,
        defaultCutoffTime: true,
        isDefault: true,
        sortOrder: true,
        createdAt: true,
        updatedAt: true,
      },
    });
    if (!current) {
      throw new NotFoundException("Outlet not found");
    }

    const business = await this.prisma.business.findUnique({
      where: { id: businessId },
      select: {
        id: true,
        lifecycleStatus: true,
      },
    });
    if (!business) {
      throw new NotFoundException("Client business not found");
    }
    if (business.lifecycleStatus === BusinessLifecycleStatus.ARCHIVED) {
      throw new ConflictException(
        "Outlet settings cannot be changed for an archived client.",
      );
    }

    if (current.status === OutletStatus.ARCHIVED) {
      throw new ConflictException(
        "Restore the archived outlet before editing it.",
      );
    }

    const expectedUpdatedAt = new Date(dto.expectedUpdatedAt);
    if (
      !Number.isFinite(expectedUpdatedAt.getTime()) ||
      expectedUpdatedAt.getTime() !== current.updatedAt.getTime()
    ) {
      throw new ConflictException(
        "The outlet changed after this form was opened. Refresh and review the latest values.",
      );
    }

    const expectedConfirmation = `CHANGE OUTLET ${current.code}`;
    if (dto.confirmation.trim() !== expectedConfirmation) {
      throw new BadRequestException(
        `Type exactly: ${expectedConfirmation}`,
      );
    }

    const next = {
      name:
        dto.name !== undefined
          ? dto.name.trim()
          : current.name,
      code:
        dto.code !== undefined
          ? dto.code.trim().toUpperCase()
          : current.code,
      type: dto.type ?? current.type,
      address:
        dto.address !== undefined
          ? normalizedText(dto.address)
          : current.address,
      phone:
        dto.phone !== undefined
          ? normalizedText(dto.phone)
          : current.phone,
      email:
        dto.email !== undefined
          ? normalizedText(dto.email)?.toLowerCase() ?? null
          : current.email,
      timezone:
        dto.timezone !== undefined
          ? dto.timezone.trim()
          : current.timezone,
      defaultCutoffTime:
        dto.defaultCutoffTime !== undefined
          ? dto.defaultCutoffTime.trim()
          : current.defaultCutoffTime,
      isDefault: dto.makeDefault ? true : current.isDefault,
    };

    const impact = await this.getClientOutletImpact(
      this.prisma,
      businessId,
      outletId,
    );
    const codeChanged = next.code !== current.code;
    if (
      codeChanged &&
      (impact.businessDays > 0 ||
        impact.taxInvoices > 0 ||
        impact.paymentReceipts > 0)
    ) {
      throw new ConflictException({
        code: "OUTLET_CODE_IS_HISTORICAL",
        message:
          "The outlet code is a retained historical identifier and cannot change after operational or fiscal evidence exists.",
        impact: {
          businessDays: impact.businessDays,
          taxInvoices: impact.taxInvoices,
          paymentReceipts: impact.paymentReceipts,
        },
      });
    }

    if (dto.makeDefault && current.status !== OutletStatus.ACTIVE) {
      throw new ConflictException(
        "Only an active outlet can become the default outlet.",
      );
    }
    if (dto.makeDefault) {
      if (business.lifecycleStatus !== BusinessLifecycleStatus.ACTIVE) {
        throw new ConflictException(
          "The client lifecycle must be active before changing the default outlet.",
        );
      }
      await this.subscriptionPolicy.assertTenantAccess(businessId);
    }

    const duplicate = await this.prisma.outlet.findFirst({
      where: {
        businessId,
        id: { not: outletId },
        OR: [
          {
            code: {
              equals: next.code,
              mode: "insensitive",
            },
          },
          {
            name: {
              equals: next.name,
              mode: "insensitive",
            },
          },
        ],
      },
      select: {
        name: true,
        code: true,
      },
    });
    if (duplicate) {
      throw new ConflictException(
        `Outlet ${duplicate.name} (${duplicate.code}) already uses this name or code.`,
      );
    }

    const before = {
      name: current.name,
      code: current.code,
      type: current.type,
      address: current.address,
      phone: current.phone,
      email: current.email,
      timezone: current.timezone,
      defaultCutoffTime: current.defaultCutoffTime,
      isDefault: current.isDefault,
    };
    const changedFields = Object.keys(next).filter(
      (key) =>
        String(next[key as keyof typeof next] ?? "") !==
        String(before[key as keyof typeof before] ?? ""),
    );
    if (!changedFields.length) {
      throw new BadRequestException(
        "No outlet changes were detected.",
      );
    }

    const result = await this.prisma.$transaction(
      async (tx) => {
        if (dto.makeDefault && !current.isDefault) {
          await tx.outlet.updateMany({
            where: {
              businessId,
              id: { not: outletId },
            },
            data: { isDefault: false },
          });
        }

        const update = await tx.outlet.updateMany({
          where: {
            id: outletId,
            businessId,
            updatedAt: expectedUpdatedAt,
          },
          data: next,
        });
        if (update.count !== 1) {
          throw new ConflictException(
            "The outlet changed during this request. Refresh and try again.",
          );
        }

        const updated = await tx.outlet.findUnique({
          where: { id: outletId },
        });
        if (!updated) {
          throw new NotFoundException("Outlet not found");
        }

        const auditReceipt = await tx.platformAuditLog.create({
          data: {
            actorUserId: actor.userId,
            targetBusinessId: businessId,
            action: "CLIENT_OUTLET_UPDATED",
            entityType: "Outlet",
            entityId: outletId,
            description:
              "Governed outlet identity and operating settings were updated.",
            beforeState: before,
            afterState: {
              name: updated.name,
              code: updated.code,
              type: updated.type,
              address: updated.address,
              phone: updated.phone,
              email: updated.email,
              timezone: updated.timezone,
              defaultCutoffTime:
                updated.defaultCutoffTime,
              isDefault: updated.isDefault,
            },
            metadata: {
              reasonCategory: dto.reasonCategory,
              reason: dto.reason.trim(),
              supportReference: normalizedText(dto.supportReference),
              impactAcknowledged: dto.impactAcknowledged,
              changedFields,
              actorRole: actor.platformRole || actor.role,
              credentialsIncluded: false,
            },
          },
          select: {
            id: true,
            createdAt: true,
          },
        });

        return {
          outlet: updated,
          auditReceipt,
        };
      },
      {
        isolationLevel:
          Prisma.TransactionIsolationLevel.Serializable,
        timeout: 20_000,
      },
    );

    return {
      message: "Outlet updated successfully.",
      outlet: result.outlet,
      changedFields,
      auditReceipt: {
        id: result.auditReceipt.id,
        createdAt: result.auditReceipt.createdAt.toISOString(),
      },
    };
  }

  async transitionClientOutlet(
    actor: PlatformActor,
    businessId: string,
    outletId: string,
    dto: TransitionClientOutletDto,
    idempotencyKey?: string,
  ) {
    this.requirePlatformOutletActor(actor);
    const requestKey = this.requireOutletIdempotencyKey(idempotencyKey);
    const idempotencyKeyFingerprint =
      this.outletMutationFingerprint(requestKey);
    const requestFingerprint = this.outletMutationFingerprint(
      JSON.stringify({
        businessId,
        outletId,
        action: dto.action,
        expectedUpdatedAt: dto.expectedUpdatedAt,
        reasonCategory: dto.reasonCategory,
        reason: dto.reason.trim(),
        supportReference: normalizedText(dto.supportReference),
      }),
    );

    const replayAudit = await this.prisma.platformAuditLog.findFirst({
      where: {
        targetBusinessId: businessId,
        entityType: "Outlet",
        entityId: outletId,
        action: `CLIENT_OUTLET_${dto.action}`,
        metadata: {
          path: ["idempotencyKeyFingerprint"],
          equals: idempotencyKeyFingerprint,
        },
      },
      orderBy: { createdAt: "desc" },
      select: {
        afterState: true,
        metadata: true,
      },
    });
    if (replayAudit) {
      const replayMetadata =
        replayAudit.metadata &&
        typeof replayAudit.metadata === "object" &&
        !Array.isArray(replayAudit.metadata)
          ? (replayAudit.metadata as Record<string, unknown>)
          : {};
      if (replayMetadata.requestFingerprint !== requestFingerprint) {
        throw new ConflictException(
          "This idempotency key was already used for a different outlet transition.",
        );
      }
      const replayOutlet = await this.prisma.outlet.findFirst({
        where: { id: outletId, businessId },
      });
      if (replayOutlet) {
        return {
          message: "Outlet transition replayed safely.",
          outlet: replayOutlet,
          idempotentReplay: true,
        };
      }
    }

    const business = await this.prisma.business.findUnique({
      where: { id: businessId },
      select: {
        id: true,
        name: true,
        lifecycleStatus: true,
        businessTaxProfile: {
          select: { id: true },
        },
        fiscalYears: {
          where: { isActive: true },
          orderBy: [{ startsAt: "desc" }, { id: "desc" }],
          take: 1,
          select: { id: true, name: true },
        },
      },
    });
    if (!business) {
      throw new NotFoundException("Client business not found");
    }
    if (business.lifecycleStatus === BusinessLifecycleStatus.ARCHIVED) {
      throw new ConflictException(
        "Outlet transitions are unavailable for an archived client.",
      );
    }

    const requiresOperationalReadiness =
      dto.action === ClientOutletTransitionAction.ACTIVATE ||
      dto.action === ClientOutletTransitionAction.RESTORE;
    if (
      requiresOperationalReadiness &&
      business.lifecycleStatus !== BusinessLifecycleStatus.ACTIVE
    ) {
      throw new ConflictException(
        "The client lifecycle must be active before an outlet can be activated or restored.",
      );
    }
    if (
      requiresOperationalReadiness &&
      (!business.businessTaxProfile || !business.fiscalYears[0])
    ) {
      throw new ConflictException({
        code: "OUTLET_FISCAL_READINESS_REQUIRED",
        message:
          "Configure the taxpayer profile and an active fiscal year before activating or restoring an outlet.",
        fiscalReadiness: {
          taxpayerProfileConfigured: Boolean(
            business.businessTaxProfile,
          ),
          activeFiscalYear: business.fiscalYears[0]?.name ?? null,
        },
      });
    }
    if (dto.action === ClientOutletTransitionAction.RESTORE) {
      await this.subscriptionPolicy.assertResourceCapacity(
        businessId,
        { outlets: 1 },
      );
    } else if (dto.action === ClientOutletTransitionAction.ACTIVATE) {
      await this.subscriptionPolicy.assertTenantAccess(businessId);
    }

    const current = await this.prisma.outlet.findFirst({
      where: { id: outletId, businessId },
      select: {
        id: true,
        name: true,
        code: true,
        type: true,
        status: true,
        isDefault: true,
        updatedAt: true,
      },
    });
    if (!current) {
      throw new NotFoundException("Outlet not found");
    }

    const expectedUpdatedAt = new Date(dto.expectedUpdatedAt);
    if (
      !Number.isFinite(expectedUpdatedAt.getTime()) ||
      expectedUpdatedAt.getTime() !== current.updatedAt.getTime()
    ) {
      throw new ConflictException(
        "The outlet changed after this action was opened. Refresh and review the current state.",
      );
    }

    const expectedConfirmation = `${dto.action} ${current.code}`;
    if (dto.confirmation.trim() !== expectedConfirmation) {
      throw new BadRequestException(
        `Type exactly: ${expectedConfirmation}`,
      );
    }

    const nextStatus = this.resolveClientOutletTargetStatus(
      current.status,
      dto.action,
    );
    const impact = await this.getClientOutletImpact(
      this.prisma,
      businessId,
      outletId,
    );

    if (
      dto.action === ClientOutletTransitionAction.DEACTIVATE ||
      dto.action === ClientOutletTransitionAction.ARCHIVE
    ) {
      if (current.isDefault) {
        throw new ConflictException(
          "Select another active outlet as default before deactivating or archiving this outlet.",
        );
      }
      const activeOutletCount = await this.prisma.outlet.count({
        where: {
          businessId,
          status: OutletStatus.ACTIVE,
        },
      });
      if (
        current.status === OutletStatus.ACTIVE &&
        activeOutletCount <= 1
      ) {
        throw new ConflictException(
          "The final active outlet cannot be deactivated or archived.",
        );
      }
      if (
        impact.openBusinessDays > 0 ||
        impact.openCashSessions > 0 ||
        impact.openOrders > 0
      ) {
        throw new ConflictException({
          code: "OUTLET_HAS_OPEN_OPERATIONS",
          message:
            "Close the outlet's open business days, cash sessions, and orders before continuing.",
          impact,
        });
      }
    }

    const transitionResult = await this.prisma.$transaction(
      async (tx) => {
        const transactionImpact =
          await this.getClientOutletImpact(
            tx,
            businessId,
            outletId,
          );

        if (dto.action === ClientOutletTransitionAction.RESTORE) {
          await this.subscriptionPolicy.assertResourceCapacity(
            businessId,
            { outlets: 1 },
            tx,
          );
        } else if (
          dto.action === ClientOutletTransitionAction.ACTIVATE
        ) {
          await this.subscriptionPolicy.assertTenantAccess(
            businessId,
            tx,
          );
        }

        if (
          dto.action === ClientOutletTransitionAction.DEACTIVATE ||
          dto.action === ClientOutletTransitionAction.ARCHIVE
        ) {
          if (current.isDefault) {
            throw new ConflictException(
              "Select another active outlet as default before deactivating or archiving this outlet.",
            );
          }

          const transactionActiveOutletCount =
            await tx.outlet.count({
              where: {
                businessId,
                status: OutletStatus.ACTIVE,
              },
            });

          if (
            current.status === OutletStatus.ACTIVE &&
            transactionActiveOutletCount <= 1
          ) {
            throw new ConflictException(
              "The final active outlet cannot be deactivated or archived.",
            );
          }

          if (
            transactionImpact.openBusinessDays > 0 ||
            transactionImpact.openCashSessions > 0 ||
            transactionImpact.openOrders > 0
          ) {
            throw new ConflictException({
              code: "OUTLET_HAS_OPEN_OPERATIONS",
              message:
                "Close the outlet's open business days, cash sessions, and orders before continuing.",
              impact: transactionImpact,
            });
          }
        }

        const beforeState = {
          id: current.id,
          name: current.name,
          code: current.code,
          status: current.status,
          isDefault: current.isDefault,
          impact: transactionImpact,
        };
        const update = await tx.outlet.updateMany({
          where: {
            id: outletId,
            businessId,
            status: current.status,
            updatedAt: expectedUpdatedAt,
          },
          data: {
            status: nextStatus,
          },
        });
        if (update.count !== 1) {
          throw new ConflictException(
            "The outlet changed during this request. Refresh and try again.",
          );
        }

        let affectedTerminalCount = 0;
        if (
          dto.action === ClientOutletTransitionAction.DEACTIVATE
        ) {
          const terminals = await tx.terminal.updateMany({
            where: {
              businessId,
              outletId,
              status: TerminalStatus.ACTIVE,
            },
            data: {
              status: TerminalStatus.INACTIVE,
              isDefault: false,
            },
          });
          affectedTerminalCount = terminals.count;
        } else if (
          dto.action === ClientOutletTransitionAction.ARCHIVE
        ) {
          const terminals = await tx.terminal.updateMany({
            where: {
              businessId,
              outletId,
              status: { not: TerminalStatus.ARCHIVED },
            },
            data: {
              status: TerminalStatus.ARCHIVED,
              isDefault: false,
            },
          });
          affectedTerminalCount = terminals.count;
        }

        const outlet = await tx.outlet.findUnique({
          where: { id: outletId },
        });
        if (!outlet) {
          throw new NotFoundException("Outlet not found");
        }

        const auditReceipt = await tx.platformAuditLog.create({
          data: {
            actorUserId: actor.userId,
            targetBusinessId: businessId,
            action: `CLIENT_OUTLET_${dto.action}`,
            entityType: "Outlet",
            entityId: outletId,
            description: `Outlet status changed from ${current.status} to ${nextStatus}.`,
            beforeState: beforeState as Prisma.InputJsonValue,
            afterState: {
              id: outlet.id,
              name: outlet.name,
              code: outlet.code,
              status: outlet.status,
              isDefault: outlet.isDefault,
              terminalLifecycle: {
                affectedCount: affectedTerminalCount,
                resultingStatus:
                  dto.action === ClientOutletTransitionAction.ARCHIVE
                    ? TerminalStatus.ARCHIVED
                    : dto.action ===
                        ClientOutletTransitionAction.DEACTIVATE
                      ? TerminalStatus.INACTIVE
                      : null,
                automaticReactivationPerformed: false,
              },
              restoredAsInactive:
                dto.action ===
                ClientOutletTransitionAction.RESTORE,
            },
            metadata: {
              reasonCategory: dto.reasonCategory,
              reason: dto.reason.trim(),
              supportReference: normalizedText(dto.supportReference),
              impactAcknowledged: dto.impactAcknowledged,
              actorRole: actor.platformRole || actor.role,
              idempotencyKeyFingerprint,
              requestFingerprint,
              rawIdempotencyKeyPersistedInAudit: false,
              credentialsIncluded: false,
            },
          },
          select: {
            id: true,
            createdAt: true,
          },
        });

        return {
          outlet,
          impact: transactionImpact,
          auditReceipt,
          affectedTerminalCount,
        };
      },
      {
        isolationLevel:
          Prisma.TransactionIsolationLevel.Serializable,
        timeout: 20_000,
      },
    );

    return {
      message: `Outlet ${dto.action.toLowerCase()} completed.`,
      outlet: transitionResult.outlet,
      impact: transitionResult.impact,
      terminalLifecycle: {
        affectedCount: transitionResult.affectedTerminalCount,
        automaticReactivationPerformed: false,
      },
      auditReceipt: {
        id: transitionResult.auditReceipt.id,
        createdAt:
          transitionResult.auditReceipt.createdAt.toISOString(),
      },
      idempotentReplay: false,
    };
  }

  async getClientTerminals(
    businessId: string,
    query: ClientWorkspaceTerminalsQueryDto,
  ) {
    await this.requireClientBusiness(businessId);
    const parsed = parsePagination(query, {
      defaultPageSize: 25,
      maxPageSize: 100,
    });
    const search = String(query.search || "").trim();
    const where: Prisma.TerminalWhereInput = {
      businessId,
      ...(query.status ? { status: query.status } : {}),
      ...(query.outletId ? { outletId: query.outletId } : {}),
      ...(search
        ? {
            OR: [
              { name: { contains: search, mode: "insensitive" } },
              { code: { contains: search, mode: "insensitive" } },
              { deviceCode: { contains: search, mode: "insensitive" } },
              {
                outlet: {
                  name: { contains: search, mode: "insensitive" },
                },
              },
            ],
          }
        : {}),
    };

    const total = await this.prisma.terminal.count({ where });
    const resolved = resolvePaginationForTotal(parsed, total);
    const rows = await this.prisma.terminal.findMany({
      where,
      orderBy: [
        { status: "asc" },
        { isDefault: "desc" },
        { createdAt: "asc" },
        { id: "asc" },
      ],
      skip: resolved.skip,
      take: resolved.pageSize,
      select: {
        id: true,
        outletId: true,
        name: true,
        code: true,
        terminalType: true,
        deviceCode: true,
        status: true,
        isDefault: true,
        lastSeenAt: true,
        createdAt: true,
        updatedAt: true,
        outlet: {
          select: {
            id: true,
            name: true,
            code: true,
            status: true,
          },
        },
      },
    });

    const now = Date.now();
    const onlineCutoff = now - 15 * 60 * 1000;
    const staleCutoff = now - 24 * 60 * 60 * 1000;
    const items = rows.map((terminal) => {
      let connectivity:
        | "ONLINE"
        | "RECENTLY_OFFLINE"
        | "STALE"
        | "NEVER_SEEN"
        | "INACTIVE";
      if (terminal.status !== "ACTIVE") {
        connectivity = "INACTIVE";
      } else if (!terminal.lastSeenAt) {
        connectivity = "NEVER_SEEN";
      } else if (terminal.lastSeenAt.getTime() >= onlineCutoff) {
        connectivity = "ONLINE";
      } else if (terminal.lastSeenAt.getTime() < staleCutoff) {
        connectivity = "STALE";
      } else {
        connectivity = "RECENTLY_OFFLINE";
      }
      return { ...terminal, connectivity };
    });

    return {
      items,
      pagination: buildPaginationMeta({
        page: resolved.page,
        pageSize: resolved.pageSize,
        total,
        itemCount: items.length,
      }),
      filters: {
        search,
        status: query.status ?? null,
        outletId: query.outletId ?? null,
      },
    };
  }

  async getClientUsers(
    businessId: string,
    query: ClientWorkspaceUsersQueryDto,
  ) {
    await this.requireClientBusiness(businessId);
    const parsed = parsePagination(query, {
      defaultPageSize: 25,
      maxPageSize: 100,
    });
    const search = String(query.search || "").trim();
    const where: Prisma.UserWhereInput = {
      businessId,
      ...(query.status ? { status: query.status } : {}),
      ...(query.role ? { role: query.role } : {}),
      ...(search
        ? {
            OR: [
              { name: { contains: search, mode: "insensitive" } },
              { email: { contains: search, mode: "insensitive" } },
            ],
          }
        : {}),
    };

    const total = await this.prisma.user.count({ where });
    const resolved = resolvePaginationForTotal(parsed, total);
    const items = await this.prisma.user.findMany({
      where,
      orderBy: [
        { role: "asc" },
        { status: "asc" },
        { createdAt: "asc" },
        { id: "asc" },
      ],
      skip: resolved.skip,
      take: resolved.pageSize,
      select: {
        id: true,
        name: true,
        email: true,
        role: true,
        status: true,
        mustChangePassword: true,
        createdAt: true,
        updatedAt: true,
        outletAccesses: {
          where: { isActive: true },
          orderBy: [{ isPrimary: "desc" }, { createdAt: "asc" }],
          select: {
            outletId: true,
            role: true,
            isPrimary: true,
            isActive: true,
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
    });

    return {
      items,
      pagination: buildPaginationMeta({
        page: resolved.page,
        pageSize: resolved.pageSize,
        total,
        itemCount: items.length,
      }),
      filters: {
        search,
        status: query.status ?? null,
        role: query.role ?? null,
      },
    };
  }

  async getClientAudit(
    businessId: string,
    query: ClientWorkspaceAuditQueryDto,
  ) {
    await this.requireClientBusiness(businessId);
    const parsed = parsePagination(query, {
      defaultPageSize: 25,
      maxPageSize: 100,
    });
    const search = String(query.search || "").trim();
    const action = String(query.action || "").trim();
    const where: Prisma.PlatformAuditLogWhereInput = {
      targetBusinessId: businessId,
      ...(action
        ? { action: { contains: action, mode: "insensitive" } }
        : {}),
      ...(search
        ? {
            OR: [
              { action: { contains: search, mode: "insensitive" } },
              { entityType: { contains: search, mode: "insensitive" } },
              { entityId: { contains: search, mode: "insensitive" } },
              { description: { contains: search, mode: "insensitive" } },
              {
                actor: {
                  is: {
                    OR: [
                      { name: { contains: search, mode: "insensitive" } },
                      { email: { contains: search, mode: "insensitive" } },
                    ],
                  },
                },
              },
            ],
          }
        : {}),
    };

    const total = await this.prisma.platformAuditLog.count({ where });
    const resolved = resolvePaginationForTotal(parsed, total);
    const rows = await this.prisma.platformAuditLog.findMany({
      where,
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      skip: resolved.skip,
      take: resolved.pageSize,
      select: {
        id: true,
        action: true,
        entityType: true,
        entityId: true,
        description: true,
        createdAt: true,
        actor: {
          select: {
            id: true,
            name: true,
            email: true,
            role: true,
          },
        },
      },
    });

    const groupedItems = groupAdjacentSystemAuditEntries(
      rows.map(({ actor, ...entry }) => ({
        ...entry,
        user: actor,
      })),
    );

    return {
      items: groupedItems,
      pagination: buildPaginationMeta({
        page: resolved.page,
        pageSize: resolved.pageSize,
        total,
        itemCount: rows.length,
      }),
      filters: {
        search,
        action: action || null,
      },
      displayedGroupCount: groupedItems.length,
      rawPageEventCount: rows.length,
      security: {
        metadataIncluded: false,
        credentialMaterialIncluded: false,
      },
    };
  }

  async updateClientIdentity(
    actor: PlatformActor,
    businessId: string,
    dto: UpdateClientIdentityDto,
  ) {
    if (actor.businessId) {
      throw new ForbiddenException(
        "Tenant accounts cannot update platform client identity.",
      );
    }

    const current = await this.prisma.business.findUnique({
      where: { id: businessId },
      select: {
        id: true,
        name: true,
        legalName: true,
        panOrVat: true,
        phone: true,
        address: true,
        businessType: true,
        updatedAt: true,
        businessTaxProfile: {
          select: { id: true },
        },
      },
    });
    if (!current) {
      throw new NotFoundException("Client business not found");
    }

    const expectedConfirmation = `CHANGE CLIENT IDENTITY ${businessId}`;
    if (dto.confirmation.trim() !== expectedConfirmation) {
      throw new BadRequestException(
        `Type exactly: ${expectedConfirmation}`,
      );
    }

    const expectedUpdatedAt = new Date(dto.expectedUpdatedAt);
    if (
      !Number.isFinite(expectedUpdatedAt.getTime()) ||
      expectedUpdatedAt.getTime() !== current.updatedAt.getTime()
    ) {
      throw new ConflictException(
        "Client identity changed after this form was opened. Refresh and review the latest values.",
      );
    }

    const next = {
      name: dto.name.trim(),
      legalName: normalizedText(dto.legalName),
      panOrVat: normalizedText(dto.panOrVat),
      phone: normalizedText(dto.phone),
      address: normalizedText(dto.address),
      businessType: dto.businessType,
    };

    const before = {
      name: current.name,
      legalName: current.legalName,
      panOrVat: current.panOrVat,
      phone: current.phone,
      address: current.address,
      businessType: current.businessType,
    };

    const changedFields = Object.keys(next).filter(
      (key) =>
        String(next[key as keyof typeof next] ?? "") !==
        String(before[key as keyof typeof before] ?? ""),
    );
    if (!changedFields.length) {
      throw new BadRequestException("No client identity changes were detected.");
    }

    const fiscalAuthorityFields = changedFields.filter((field) =>
      ["name", "legalName", "panOrVat", "phone", "address"].includes(field),
    );
    if (current.businessTaxProfile && fiscalAuthorityFields.length > 0) {
      throw new ConflictException({
        code: "FISCAL_IDENTITY_OWNER_AUTHORITY_REQUIRED",
        message:
          "This client has an established Business / IRD profile. Fiscal-linked identity changes must be initiated by the tenant OWNER through the governed fiscal identity workflow; platform staff cannot silently overwrite them from Client Identity.",
        authority: "OWNER",
        blockedFields: fiscalAuthorityFields,
      });
    }

    const highRiskFields = changedFields.filter((field) =>
      ["legalName", "panOrVat"].includes(field),
    );
    if (
      highRiskFields.length &&
      String(dto.supportingReference || "").trim().length < 6
    ) {
      throw new BadRequestException(
        "A supporting verification reference is required when legal name or PAN / VAT changes.",
      );
    }

    if (next.panOrVat && next.panOrVat !== current.panOrVat) {
      const duplicate = await this.prisma.business.findFirst({
        where: {
          id: { not: businessId },
          panOrVat: next.panOrVat,
        },
        select: { id: true, name: true },
      });
      if (duplicate) {
        throw new ConflictException(
          `PAN / VAT is already assigned to ${duplicate.name}.`,
        );
      }
    }

    const result = await this.prisma.$transaction(async (tx) => {
      const updatedCount = await tx.business.updateMany({
        where: {
          id: businessId,
          updatedAt: expectedUpdatedAt,
        },
        data: next,
      });
      if (updatedCount.count !== 1) {
        throw new ConflictException(
          "Client identity changed during this request. Refresh and try again.",
        );
      }

      const updated = await tx.business.findUnique({
        where: { id: businessId },
        select: {
          id: true,
          name: true,
          legalName: true,
          panOrVat: true,
          phone: true,
          address: true,
          businessType: true,
          createdAt: true,
          updatedAt: true,
        },
      });
      if (!updated) {
        throw new NotFoundException("Client business not found");
      }

      await tx.platformAuditLog.create({
        data: {
          actorUserId: actor.userId,
          targetBusinessId: businessId,
          action: "CLIENT_IDENTITY_UPDATED",
          entityType: "Business",
          entityId: businessId,
          description: "Governed client identity details were updated.",
          beforeState: before,
          afterState: {
            name: updated.name,
            legalName: updated.legalName,
            panOrVat: updated.panOrVat,
            phone: updated.phone,
            address: updated.address,
            businessType: updated.businessType,
          },
          metadata: {
            reason: dto.reason.trim(),
            impactAcknowledged: dto.impactAcknowledged,
            supportingReference:
              normalizedText(dto.supportingReference),
            changedFields,
            highRiskFields,
            actorRole: actor.platformRole || actor.role,
            credentialsIncluded: false,
          },
        },
      });

      return updated;
    });

    return {
      message: "Client identity updated successfully.",
      business: result,
      changedFields,
      verification: {
        highRisk: highRiskFields.length > 0,
        supportingReferenceRecorded:
          Boolean(normalizedText(dto.supportingReference)),
      },
    };
  }

  async initiateClientOwnerRecovery(
    actor: PlatformActor,
    businessId: string,
    dto: InitiateClientOwnerRecoveryDto,
  ) {
    if (actor.businessId) {
      throw new ForbiddenException(
        "Tenant accounts cannot initiate owner recovery.",
      );
    }

    const business = await this.prisma.business.findUnique({
      where: { id: businessId },
      select: {
        id: true,
        name: true,
        lifecycleStatus: true,
      },
    });
    if (!business) {
      throw new NotFoundException("Client business not found");
    }
    if (business.lifecycleStatus === BusinessLifecycleStatus.ARCHIVED) {
      throw new ConflictException(
        "Owner recovery cannot be initiated for an archived client.",
      );
    }

    const owner = await this.prisma.user.findFirst({
      where: {
        id: dto.ownerUserId,
        businessId,
        role: UserRole.OWNER,
      },
      select: {
        id: true,
        name: true,
        email: true,
        role: true,
        status: true,
        mustChangePassword: true,
        updatedAt: true,
      },
    });
    if (!owner) {
      throw new NotFoundException(
        "The selected primary owner account is not available for this client.",
      );
    }
    if (owner.status === UserStatus.SUSPENDED) {
      throw new ConflictException(
        "Restore the suspended owner account before initiating recovery.",
      );
    }

    const expectedConfirmation = `RESET OWNER ACCESS ${businessId}`;
    if (dto.confirmation.trim() !== expectedConfirmation) {
      throw new BadRequestException(
        `Type exactly: ${expectedConfirmation}`,
      );
    }

    const expectedUpdatedAt = new Date(dto.expectedOwnerUpdatedAt);
    if (
      !Number.isFinite(expectedUpdatedAt.getTime()) ||
      expectedUpdatedAt.getTime() !== owner.updatedAt.getTime()
    ) {
      throw new ConflictException(
        "The owner account changed after this recovery form was opened. Refresh and review the latest state.",
      );
    }

    const rawToken = randomBytes(32).toString("base64url");
    const tokenHash = ownerRecoveryTokenHash(rawToken);
    const expiresAt = new Date(
      Date.now() + OWNER_RECOVERY_TTL_MINUTES * 60 * 1000,
    );

    const created = await this.prisma.$transaction(async (tx) => {
      const ownerUpdate = await tx.user.updateMany({
        where: {
          id: owner.id,
          businessId,
          role: UserRole.OWNER,
          updatedAt: expectedUpdatedAt,
        },
        data: {
          mustChangePassword: true,
        },
      });
      if (ownerUpdate.count !== 1) {
        throw new ConflictException(
          "The owner account changed during this request. Refresh and try again.",
        );
      }

      const revoked = await tx.clientOwnerInvitation.updateMany({
        where: {
          userId: owner.id,
          status: ClientOwnerInvitationStatus.PENDING,
        },
        data: {
          status: ClientOwnerInvitationStatus.REVOKED,
          revokedAt: new Date(),
        },
      });

      const invitation = await tx.clientOwnerInvitation.create({
        data: {
          businessId,
          userId: owner.id,
          onboardingDraftId: null,
          tokenHash,
          status: ClientOwnerInvitationStatus.PENDING,
          expiresAt,
          createdByUserId: actor.userId,
        },
        select: {
          id: true,
          expiresAt: true,
        },
      });

      await tx.platformAuditLog.create({
        data: {
          actorUserId: actor.userId,
          targetBusinessId: businessId,
          action: "CLIENT_OWNER_RECOVERY_INITIATED",
          entityType: "ClientOwnerInvitation",
          entityId: invitation.id,
          description:
            "A short-lived one-time owner access recovery link was issued.",
          beforeState: {
            ownerUserId: owner.id,
            ownerEmail: owner.email,
            status: owner.status,
            mustChangePassword: owner.mustChangePassword,
          },
          afterState: {
            ownerUserId: owner.id,
            ownerEmail: owner.email,
            status: owner.status,
            mustChangePassword: true,
            expiresAt: invitation.expiresAt,
          },
          metadata: {
            reason: dto.reason.trim(),
            impactAcknowledged: dto.impactAcknowledged,
            actorRole: actor.platformRole || actor.role,
            previousPendingLinksRevoked: revoked.count,
            rawTokenPersisted: false,
            passwordPersisted: false,
            existingTenantTokensInvalidatedByUserRevision: true,
          },
        },
      });

      return {
        invitation,
        previousPendingLinksRevoked: revoked.count,
      };
    });

    return {
      message:
        "Owner recovery link created. Existing owner sessions are no longer valid.",
      owner: {
        id: owner.id,
        name: owner.name,
        email: owner.email,
      },
      recoverySetup: {
        path: `/activate-owner?token=${encodeURIComponent(rawToken)}`,
        expiresAt: created.invitation.expiresAt.toISOString(),
        displayedOnce: true as const,
      },
      previousPendingLinksRevoked:
        created.previousPendingLinksRevoked,
      security: {
        rawTokenPersisted: false,
        passwordSetByPlatform: false,
        existingTenantTokensInvalidated: true,
      },
    };
  }

  private requirePlatformOutletActor(actor: PlatformActor) {
    if (actor.businessId) {
      throw new ForbiddenException(
        "Tenant accounts cannot perform platform outlet governance actions.",
      );
    }
    const role = String(actor.platformRole || actor.role || "")
      .trim()
      .toUpperCase();
    if (role !== "SUPER_ADMIN" && role !== "PLATFORM_OWNER") {
      throw new ForbiddenException(
        "Only an authorized platform administrator can manage client outlets.",
      );
    }
  }

  private requireOutletIdempotencyKey(value?: string) {
    const key = String(value || "").trim();
    if (key.length < 16 || key.length > 200) {
      throw new BadRequestException(
        "A valid Idempotency-Key header is required for outlet creation and lifecycle transitions.",
      );
    }
    return key;
  }

  private outletMutationFingerprint(value: string) {
    return createHash("sha256").update(value).digest("hex");
  }

  private async nextAvailableTerminalCode(
    tx: Prisma.TransactionClient,
    businessId: string,
    preferredCode: string,
  ) {
    for (let sequence = 1; sequence <= 99; sequence += 1) {
      const code =
        sequence === 1
          ? preferredCode
          : `${preferredCode}-${sequence}`;
      const existing = await tx.terminal.findUnique({
        where: {
          businessId_code: {
            businessId,
            code,
          },
        },
        select: { id: true },
      });
      if (!existing) return code;
    }
    throw new ConflictException(
      "A unique default terminal code could not be generated for this outlet.",
    );
  }

  private resolveClientOutletTargetStatus(
    currentStatus: OutletStatus,
    action: ClientOutletTransitionAction,
  ) {
    if (
      currentStatus === OutletStatus.ACTIVE &&
      action === ClientOutletTransitionAction.DEACTIVATE
    ) {
      return OutletStatus.INACTIVE;
    }
    if (
      currentStatus === OutletStatus.INACTIVE &&
      action === ClientOutletTransitionAction.ACTIVATE
    ) {
      return OutletStatus.ACTIVE;
    }
    if (
      (currentStatus === OutletStatus.ACTIVE ||
        currentStatus === OutletStatus.INACTIVE) &&
      action === ClientOutletTransitionAction.ARCHIVE
    ) {
      return OutletStatus.ARCHIVED;
    }
    if (
      currentStatus === OutletStatus.ARCHIVED &&
      action === ClientOutletTransitionAction.RESTORE
    ) {
      return OutletStatus.INACTIVE;
    }

    throw new ConflictException(
      `Action ${action} is not permitted while the outlet is ${currentStatus}.`,
    );
  }

  private async getClientOutletImpact(
    tx: Prisma.TransactionClient | PrismaService,
    businessId: string,
    outletId: string,
  ) {
    const businessDays = await tx.businessDay.findMany({
      where: {
        businessId,
        outletId,
      },
      select: {
        id: true,
        status: true,
      },
    });
    const businessDayIds = businessDays.map((item) => item.id);

    const [
      registeredTerminals,
      activeTerminals,
      assignedUsers,
      explicitModuleRules,
      openCashSessions,
      openOrders,
      taxInvoices,
      paymentReceipts,
    ] = await Promise.all([
      tx.terminal.count({
        where: {
          businessId,
          outletId,
          status: { not: TerminalStatus.ARCHIVED },
        },
      }),
      tx.terminal.count({
        where: {
          businessId,
          outletId,
          status: TerminalStatus.ACTIVE,
        },
      }),
      tx.userOutletAccess.count({
        where: {
          businessId,
          outletId,
          isActive: true,
        },
      }),
      tx.outletModuleSetting.count({
        where: {
          businessId,
          outletId,
        },
      }),
      tx.cashSession.count({
        where: {
          businessId,
          outletId,
          status: CashSessionStatus.Open,
        },
      }),
      businessDayIds.length
        ? tx.order.count({
            where: {
              businessId,
              businessDayId: { in: businessDayIds },
              status: {
                in: [
                  OrderStatus.OPEN,
                  OrderStatus.SENT_TO_KITCHEN,
                  OrderStatus.BILLED,
                ],
              },
            },
          })
        : Promise.resolve(0),
      businessDayIds.length
        ? tx.taxInvoice.count({
            where: {
              businessId,
              businessDayId: { in: businessDayIds },
            },
          })
        : Promise.resolve(0),
      tx.paymentReceipt.count({
        where: {
          businessId,
          outletId,
        },
      }),
    ]);

    return {
      registeredTerminals,
      activeTerminals,
      assignedUsers,
      explicitModuleRules,
      businessDays: businessDays.length,
      openBusinessDays: businessDays.filter(
        (item) => item.status !== BusinessDayStatus.CLOSED,
      ).length,
      openCashSessions,
      openOrders,
      taxInvoices,
      paymentReceipts,
      historicalRecordsPreserved: true as const,
    };
  }

  private serializeClientOutletGovernance({
    business,
    outlet,
    impact,
    activeOutletCount,
    policy,
  }: {
    business: {
      id: string;
      name: string;
      lifecycleStatus: BusinessLifecycleStatus;
      businessTaxProfile: {
        id: string;
        panVatNo: string;
      } | null;
      fiscalYears: Array<{
        id: string;
        name: string;
      }>;
    };
    outlet: {
      id: string;
      name: string;
      code: string;
      type: OutletType;
      status: OutletStatus;
      address: string | null;
      phone: string | null;
      email: string | null;
      timezone: string;
      defaultCutoffTime: string;
      isDefault: boolean;
      sortOrder: number;
      createdAt: Date;
      updatedAt: Date;
    };
    impact: {
      registeredTerminals: number;
      activeTerminals: number;
      assignedUsers: number;
      explicitModuleRules: number;
      businessDays: number;
      openBusinessDays: number;
      openCashSessions: number;
      openOrders: number;
      taxInvoices: number;
      paymentReceipts: number;
      historicalRecordsPreserved: true;
    };
    activeOutletCount: number;
    policy: {
      effectiveStatus: string;
      accessAllowed: boolean;
      limits: {
        outlets: number | null;
        terminals: number | null;
        users: number | null;
      };
      usage: {
        outlets: number;
        terminals: number;
        users: number;
      };
    };
  }) {
    const allowedActions: Array<
      | "EDIT"
      | "MAKE_DEFAULT"
      | ClientOutletTransitionAction
    > = [];
    if (outlet.status !== OutletStatus.ARCHIVED) {
      allowedActions.push("EDIT");
    }
    if (
      outlet.status === OutletStatus.ACTIVE &&
      !outlet.isDefault
    ) {
      allowedActions.push("MAKE_DEFAULT");
    }
    if (outlet.status === OutletStatus.ACTIVE) {
      allowedActions.push(
        ClientOutletTransitionAction.DEACTIVATE,
        ClientOutletTransitionAction.ARCHIVE,
      );
    } else if (outlet.status === OutletStatus.INACTIVE) {
      allowedActions.push(
        ClientOutletTransitionAction.ACTIVATE,
        ClientOutletTransitionAction.ARCHIVE,
      );
    } else if (outlet.status === OutletStatus.ARCHIVED) {
      allowedActions.push(ClientOutletTransitionAction.RESTORE);
    }

    const hasOpenOperations =
      impact.openBusinessDays > 0 ||
      impact.openCashSessions > 0 ||
      impact.openOrders > 0;
    const finalActiveOutlet =
      outlet.status === OutletStatus.ACTIVE &&
      activeOutletCount <= 1;
    const fiscalProfileConfigured = Boolean(
      business.businessTaxProfile,
    );
    const activeFiscalYear =
      business.fiscalYears[0]?.name ?? null;
    const clientOperational =
      business.lifecycleStatus === BusinessLifecycleStatus.ACTIVE;
    const restorationCapacityAvailable =
      policy.limits.outlets === null ||
      policy.usage.outlets + 1 <= policy.limits.outlets;
    const operationalReadiness =
      clientOperational &&
      policy.accessAllowed &&
      fiscalProfileConfigured &&
      Boolean(activeFiscalYear);
    const codeChangeAllowed =
      impact.businessDays === 0 &&
      impact.taxInvoices === 0 &&
      impact.paymentReceipts === 0;

    const stateAllows = {
      edit: outlet.status !== OutletStatus.ARCHIVED,
      makeDefault:
        outlet.status === OutletStatus.ACTIVE &&
        !outlet.isDefault,
      activate: outlet.status === OutletStatus.INACTIVE,
      deactivate: outlet.status === OutletStatus.ACTIVE,
      archive:
        outlet.status === OutletStatus.ACTIVE ||
        outlet.status === OutletStatus.INACTIVE,
      restore: outlet.status === OutletStatus.ARCHIVED,
    };
    const operationalBlockers = [
      ...(!clientOperational
        ? ["Client lifecycle must be active."]
        : []),
      ...(!policy.accessAllowed
        ? [policy.effectiveStatus === "UNSUBSCRIBED"
            ? "An active subscription is required."
            : `Subscription access is ${String(policy.effectiveStatus).toLowerCase()}.`]
        : []),
      ...(!fiscalProfileConfigured
        ? ["Taxpayer identity must be configured."]
        : []),
      ...(!activeFiscalYear
        ? ["An active fiscal year is required."]
        : []),
    ];
    const closureBlockers = [
      ...(outlet.isDefault
        ? [
            "Select another active outlet as default before deactivation or archive.",
          ]
        : []),
      ...(finalActiveOutlet
        ? [
            "The final active outlet cannot be deactivated or archived.",
          ]
        : []),
      ...(hasOpenOperations
        ? [
            "Close open business days, cash sessions, and orders before deactivation or archive.",
          ]
        : []),
    ];

    return {
      business,
      outlet,
      impact,
      policy: {
        effectiveStatus: policy.effectiveStatus,
        accessAllowed: policy.accessAllowed,
        limits: policy.limits,
        usage: policy.usage,
      },
      governance: {
        allowedActions,
        actionAvailability: {
          edit: {
            allowed:
              stateAllows.edit &&
              business.lifecycleStatus !==
                BusinessLifecycleStatus.ARCHIVED,
            blockers: [
              ...(!stateAllows.edit
                ? ["Restore the archived outlet before editing it."]
                : []),
              ...(business.lifecycleStatus ===
              BusinessLifecycleStatus.ARCHIVED
                ? ["Archived clients are read only."]
                : []),
            ],
          },
          makeDefault: {
            allowed:
              stateAllows.makeDefault && operationalReadiness,
            blockers: [
              ...(!stateAllows.makeDefault
                ? [
                    outlet.isDefault
                      ? "This outlet is already the default."
                      : "Only an active outlet can become the default.",
                  ]
                : []),
              ...operationalBlockers,
            ],
          },
          activate: {
            allowed:
              stateAllows.activate && operationalReadiness,
            blockers: [
              ...(!stateAllows.activate
                ? ["Only an inactive outlet can be activated."]
                : []),
              ...operationalBlockers,
            ],
          },
          deactivate: {
            allowed:
              stateAllows.deactivate &&
              closureBlockers.length === 0,
            blockers: [
              ...(!stateAllows.deactivate
                ? ["Only an active outlet can be deactivated."]
                : []),
              ...closureBlockers,
            ],
          },
          archive: {
            allowed:
              stateAllows.archive &&
              closureBlockers.length === 0,
            blockers: [
              ...(!stateAllows.archive
                ? ["Only an active or inactive outlet can be archived."]
                : []),
              ...closureBlockers,
            ],
          },
          restore: {
            allowed:
              stateAllows.restore &&
              operationalReadiness &&
              restorationCapacityAvailable,
            blockers: [
              ...(!stateAllows.restore
                ? ["Only an archived outlet can be restored."]
                : []),
              ...operationalBlockers,
              ...(!restorationCapacityAvailable
                ? ["Subscription outlet capacity is exhausted."]
                : []),
            ],
          },
        },
        protections: {
          defaultOutlet:
            outlet.isDefault,
          finalActiveOutlet,
          hasOpenOperations,
          archivedClient:
            business.lifecycleStatus ===
            BusinessLifecycleStatus.ARCHIVED,
          historicalRecordsPreserved: true,
        },
        blockers: Array.from(
          new Set([
            ...closureBlockers,
            ...(!operationalReadiness
              ? operationalBlockers
              : []),
            ...(outlet.status === OutletStatus.ARCHIVED &&
            !restorationCapacityAvailable
              ? ["Subscription outlet capacity is exhausted."]
              : []),
          ]),
        ),
        identity: {
          codeChangeAllowed,
          codeRetentionReason: codeChangeAllowed
            ? null
            : "Outlet code is locked because operational or fiscal evidence exists.",
        },
        fiscalReadiness: {
          taxpayerProfileConfigured: fiscalProfileConfigured,
          activeFiscalYear,
          readyForOperationalActivation:
            fiscalProfileConfigured && Boolean(activeFiscalYear),
        },
        restoration: {
          restoresSameOutletId: true,
          targetStatus: OutletStatus.INACTIVE,
          subscriptionCapacityAvailable:
            restorationCapacityAvailable,
          terminalsAutomaticallyReactivated: false,
        },
        retentionPolicy: {
          permanentDeletionAvailable: false,
          outletCodeReservedWhileArchived: true,
          operationalHistoryPreserved: true,
          fiscalHistoryPreserved: true,
          terminalHistoryPreserved: true,
          userAssignmentsPreserved: true,
          moduleRulesPreserved: true,
        },
        confirmations: {
          edit: `CHANGE OUTLET ${outlet.code}`,
          activate: `ACTIVATE ${outlet.code}`,
          deactivate: `DEACTIVATE ${outlet.code}`,
          archive: `ARCHIVE ${outlet.code}`,
          restore: `RESTORE ${outlet.code}`,
        },
        fiscalConfigurationEditableHere: false,
        permanentDeletionAvailable: false,
      },
      security: {
        credentialsIncluded: false,
        rawFiscalPayloadsIncluded: false,
        optimisticConcurrencyRequired: true,
        idempotencyRequiredForTransitions: true,
        auditReceiptRequired: true,
      },
    };
  }

  private async requireClientBusiness(businessId: string) {
    const business = await this.prisma.business.findUnique({
      where: { id: businessId },
      select: { id: true },
    });
    if (!business) {
      throw new NotFoundException("Client business not found");
    }
    return business;
  }

  async createClientBusiness(dto: CreateClientBusinessDto) {
    const existingUser = await this.prisma.user.findUnique({
      where: { email: dto.ownerEmail },
    });

    if (existingUser) {
      throw new ConflictException("Owner email already exists");
    }

    const hashedPassword = await bcrypt.hash(dto.temporaryPassword, 10);

    const now = new Date();
    const oneYearLater = new Date();
    oneYearLater.setFullYear(now.getFullYear() + 1);

    return this.prisma.business.create({
      data: {
        name: dto.businessName,
        phone: dto.phone,
        address: dto.address,
        productionDepartments: {
          create: [
            {
              name: "Kitchen",
              ticketType: "KOT",
              sortOrder: 0,
              isActive: true,
            },
            {
              name: "Bar",
              ticketType: "BOT",
              sortOrder: 1,
              isActive: true,
            },
          ],
        },
        subscriptions: {
          create: {
            planName: "STANDARD",
            status: "ACTIVE",
            startsAt: now,
            endsAt: oneYearLater,
          },
        },
        users: {
          create: {
            name: dto.ownerName,
            email: dto.ownerEmail,
            password: hashedPassword,
            role: "OWNER",
            status: "PENDING_PASSWORD_CHANGE",
            mustChangePassword: true,
          },
        },
      },
      include: {
        users: {
          select: {
            id: true,
            name: true,
            email: true,
            role: true,
            status: true,
            mustChangePassword: true,
          },
        },
        subscriptions: true,
        productionDepartments: true,
      },
    });
  }
}
