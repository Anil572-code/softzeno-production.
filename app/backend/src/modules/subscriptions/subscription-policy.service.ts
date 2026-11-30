import {
  ForbiddenException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import {
  ModuleSettingSource,
  PlatformModuleKey,
  Prisma,
  SubscriptionLimitType,
  SubscriptionOverrideKind,
  SubscriptionStatus,
} from "@prisma/client";
import { PrismaService } from "../../database/prisma/prisma.service";
import {
  getModuleDisplayName,
  getPlatformBaselineModuleKeys,
  getTransitiveModuleRequiredKeys,
  isModuleProductActive,
  isGovernedHospitalityModule,
  resolveModuleEntitlementDependencies,
} from "./module-governance.registry";

type DatabaseClient = PrismaService | Prisma.TransactionClient;

export type EffectiveSubscriptionStatus =
  | SubscriptionStatus
  | "PENDING"
  | "UNSUBSCRIBED";

export type SubscriptionUsage = {
  outlets: number;
  terminals: number;
  users: number;
};

export type SubscriptionLimits = {
  outlets: number | null;
  terminals: number | null;
  users: number | null;
};

function exceeds(current: number, delta: number, limit: number | null) {
  return limit !== null && current + delta > limit;
}

@Injectable()
export class SubscriptionPolicyService {
  constructor(private readonly prisma: PrismaService) {}

  async resolveForBusiness(
    businessId: string,
    database: DatabaseClient = this.prisma,
    now = new Date(),
  ) {
    const business = await database.business.findUnique({
      where: { id: businessId },
      select: {
        id: true,
        name: true,
        lifecycleStatus: true,
        subscriptions: {
          orderBy: [{ createdAt: "desc" }, { id: "desc" }],
          take: 20,
          include: {
            planVersion: {
              include: {
                plan: true,
              },
            },
            overrides: {
              where: {
                revokedAt: null,
                startsAt: { lte: now },
                endsAt: { gt: now },
              },
              orderBy: [{ createdAt: "asc" }, { id: "asc" }],
            },
          },
        },
      },
    });

    if (!business) {
      throw new NotFoundException("Client business not found.");
    }

    const subscription =
      business.subscriptions.find((candidate) =>
        this.isCurrentlyUsable(candidate, now),
      ) ??
      business.subscriptions[0] ??
      null;
    const usage = await this.getUsage(businessId, database);

    if (!subscription) {
      return {
        business: {
          id: business.id,
          name: business.name,
          lifecycleStatus: business.lifecycleStatus,
        },
        subscription: null,
        effectiveStatus: "UNSUBSCRIBED" as const,
        accessAllowed: false,
        accessMessage: "No subscription is assigned.",
        usage,
        limits: {
          outlets: 0,
          terminals: 0,
          users: 0,
        } satisfies SubscriptionLimits,
        moduleKeys: [] as PlatformModuleKey[],
        activeOverrides: [],
      };
    }

    const effectiveStatus = this.effectiveStatus(subscription, now);
    const limits: SubscriptionLimits = {
      outlets: subscription.maxOutlets,
      terminals: subscription.maxTerminals,
      users: subscription.maxUsers,
    };
    const modules = new Set<PlatformModuleKey>(
      getPlatformBaselineModuleKeys(),
    );
    const suppressedModuleKeys = new Set<PlatformModuleKey>();

    // An authenticated platform-admin override alone is insufficient: it must
    // have its own append-only release action. Existing grants in old plans or
    // stale overrides cannot become active when a product is published.
    const governedKeys = Array.from(new Set(
      subscription.overrides
        .filter((override) => override.moduleKey && isGovernedHospitalityModule(override.moduleKey))
        .map((override) => override.moduleKey as PlatformModuleKey),
    ));
    const governedEvents = governedKeys.length > 0
      ? await database.platformAuditLog.findMany({
          where: {
            targetBusinessId: businessId,
            entityType: "HospitalityModuleEntitlement",
            entityId: { in: governedKeys },
            action: { in: ["HOSPITALITY_MODULE_ACTIVATED", "HOSPITALITY_MODULE_REVOKED"] },
          },
          select: { entityId: true, action: true, afterState: true },
          orderBy: [{ createdAt: "desc" }, { id: "desc" }],
        })
      : [];
    const latestHospitalityActions = new Map<string, {
      action: string;
      overrideId: string | null;
    }>();
    for (const event of governedEvents) {
      if (!latestHospitalityActions.has(event.entityId)) {
        const evidence = event.afterState as { overrideId?: unknown } | null;
        latestHospitalityActions.set(event.entityId, {
          action: event.action,
          overrideId: typeof evidence?.overrideId === "string"
            ? evidence.overrideId
            : null,
        });
      }
    }

    for (const moduleKey of subscription.moduleKeys) {
      if (isGovernedHospitalityModule(moduleKey)) {
        suppressedModuleKeys.add(moduleKey);
        continue;
      }
      if (isModuleProductActive(moduleKey)) {
        modules.add(moduleKey);
      } else {
        suppressedModuleKeys.add(moduleKey);
      }
    }

    for (const override of subscription.overrides) {
      if (
        override.kind === SubscriptionOverrideKind.LIMIT &&
        override.limitType &&
        override.limitValue !== null
      ) {
        if (override.limitType === SubscriptionLimitType.OUTLETS) {
          limits.outlets = override.limitValue;
        } else if (override.limitType === SubscriptionLimitType.TERMINALS) {
          limits.terminals = override.limitValue;
        } else if (override.limitType === SubscriptionLimitType.USERS) {
          limits.users = override.limitValue;
        }
      }

      if (
        override.kind === SubscriptionOverrideKind.MODULE &&
        override.moduleKey &&
        override.moduleEnabled !== null
      ) {
        if (!isModuleProductActive(override.moduleKey)) {
          suppressedModuleKeys.add(override.moduleKey);
          continue;
        }
        if (isGovernedHospitalityModule(override.moduleKey)) {
          const authorization = latestHospitalityActions.get(override.moduleKey);
          if (override.moduleEnabled &&
              authorization?.action === "HOSPITALITY_MODULE_ACTIVATED" &&
              authorization.overrideId === override.id) {
            modules.add(override.moduleKey);
          } else {
            modules.delete(override.moduleKey);
            suppressedModuleKeys.add(override.moduleKey);
          }
          continue;
        }
        if (override.moduleEnabled) {
          modules.add(override.moduleKey);
        } else {
          modules.delete(override.moduleKey);
        }
      }
    }

    const dependencyResolution = resolveModuleEntitlementDependencies(
      Array.from(modules),
    );

    for (const suppressed of dependencyResolution.suppressedByDependency) {
      suppressedModuleKeys.add(suppressed.moduleKey);
    }

    const accessAllowed =
      effectiveStatus === SubscriptionStatus.ACTIVE ||
      effectiveStatus === SubscriptionStatus.TRIAL ||
      effectiveStatus === SubscriptionStatus.GRACE;

    return {
      business: {
        id: business.id,
        name: business.name,
        lifecycleStatus: business.lifecycleStatus,
      },
      subscription,
      effectiveStatus,
      accessAllowed,
      accessMessage: this.accessMessage(effectiveStatus, subscription),
      usage,
      limits,
      moduleKeys: dependencyResolution.moduleKeys,
      derivedModuleKeys: dependencyResolution.derivedModuleKeys,
      dependencySuppressedModules:
        dependencyResolution.suppressedByDependency,
      suppressedModuleKeys: Array.from(suppressedModuleKeys).sort(),
      activeOverrides: subscription.overrides,
    };
  }

  async assertTenantAccess(
    businessId: string,
    database: DatabaseClient = this.prisma,
  ) {
    const policy = await this.resolveForBusiness(businessId, database);
    if (!policy.accessAllowed) {
      throw new ForbiddenException({
        code: "SUBSCRIPTION_ACCESS_DENIED",
        effectiveStatus: policy.effectiveStatus,
        message: policy.accessMessage,
        endsAt: policy.subscription?.endsAt?.toISOString() ?? null,
        graceEndsAt: policy.subscription?.graceEndsAt?.toISOString() ?? null,
      });
    }
    return policy;
  }

  async assertResourceCapacity(
    businessId: string,
    delta: Partial<SubscriptionUsage>,
    database: DatabaseClient = this.prisma,
  ) {
    const policy = await this.assertTenantAccess(businessId, database);
    const requested = {
      outlets: Math.max(0, Number(delta.outlets || 0)),
      terminals: Math.max(0, Number(delta.terminals || 0)),
      users: Math.max(0, Number(delta.users || 0)),
    };

    if (
      exceeds(
        policy.usage.outlets,
        requested.outlets,
        policy.limits.outlets,
      )
    ) {
      throw new ForbiddenException(
        `Outlet limit reached (${policy.usage.outlets}/${policy.limits.outlets}).`,
      );
    }

    if (
      exceeds(
        policy.usage.terminals,
        requested.terminals,
        policy.limits.terminals,
      )
    ) {
      throw new ForbiddenException(
        `Terminal limit reached (${policy.usage.terminals}/${policy.limits.terminals}).`,
      );
    }

    if (
      exceeds(
        policy.usage.users,
        requested.users,
        policy.limits.users,
      )
    ) {
      throw new ForbiddenException(
        `User limit reached (${policy.usage.users}/${policy.limits.users}).`,
      );
    }

    return policy;
  }

  async assertModuleEntitled(
    businessId: string,
    moduleKey: PlatformModuleKey,
    database: DatabaseClient = this.prisma,
  ) {
    const policy = await this.assertTenantAccess(businessId, database);
    if (!isModuleProductActive(moduleKey)) {
      throw new ForbiddenException(
        `${getModuleDisplayName(moduleKey)} is inactive in the current product release.`,
      );
    }
    if (!policy.moduleKeys.includes(moduleKey)) {
      throw new ForbiddenException(
        `${getModuleDisplayName(moduleKey)} is not included in the effective client entitlement.`,
      );
    }
    return policy;
  }

  async assertModuleOperationalAccess(
    businessId: string,
    moduleKey: PlatformModuleKey,
    outletId?: string | null,
    database: DatabaseClient = this.prisma,
  ) {
    const policy = await this.assertModuleEntitled(
      businessId,
      moduleKey,
      database,
    );

    const requiredModuleKeys = getTransitiveModuleRequiredKeys(moduleKey);

    const [
      businessSetting,
      scopedOutlet,
      outletSetting,
      businessDependencySettings,
      outletDependencySettings,
    ] = await Promise.all([
      database.businessModuleSetting.findUnique({
        where: {
          businessId_moduleKey: {
            businessId,
            moduleKey,
          },
        },
        select: {
          isEnabled: true,
          source: true,
        },
      }),
      outletId
        ? database.outlet.findFirst({
            where: {
              id: outletId,
              businessId,
              status: { not: "ARCHIVED" },
            },
            select: {
              id: true,
            },
          })
        : Promise.resolve(null),
      outletId
        ? database.outletModuleSetting.findUnique({
            where: {
              outletId_moduleKey: {
                outletId,
                moduleKey,
              },
            },
            select: {
              businessId: true,
              isEnabled: true,
              source: true,
            },
          })
        : Promise.resolve(null),
      requiredModuleKeys.length > 0
        ? database.businessModuleSetting.findMany({
            where: {
              businessId,
              moduleKey: { in: requiredModuleKeys },
            },
            select: {
              moduleKey: true,
              isEnabled: true,
              source: true,
            },
          })
        : Promise.resolve([]),
      outletId && requiredModuleKeys.length > 0
        ? database.outletModuleSetting.findMany({
            where: {
              businessId,
              outletId,
              moduleKey: { in: requiredModuleKeys },
            },
            select: {
              moduleKey: true,
              isEnabled: true,
              source: true,
            },
          })
        : Promise.resolve([]),
    ]);

    if (
      businessSetting?.source === ModuleSettingSource.MANUAL &&
      !businessSetting.isEnabled
    ) {
      throw new ForbiddenException({
        code: "MODULE_DISABLED_AT_BUSINESS_SCOPE",
        moduleKey,
        message: `${getModuleDisplayName(moduleKey)} is disabled for this client.`,
      });
    }

    if (outletId && !scopedOutlet) {
      throw new ForbiddenException({
        code: "MODULE_OUTLET_SCOPE_INVALID",
        moduleKey,
        outletId,
        message: "The selected outlet is not available to this client.",
      });
    }

    if (
      outletSetting?.businessId === businessId &&
      outletSetting.source === ModuleSettingSource.MANUAL &&
      !outletSetting.isEnabled
    ) {
      throw new ForbiddenException({
        code: "MODULE_DISABLED_AT_OUTLET_SCOPE",
        moduleKey,
        outletId,
        message: `${getModuleDisplayName(moduleKey)} is disabled for the selected outlet.`,
      });
    }

    const blockedBusinessDependency = businessDependencySettings.find(
      (setting) =>
        setting.source === ModuleSettingSource.MANUAL && !setting.isEnabled,
    );

    if (blockedBusinessDependency) {
      throw new ForbiddenException({
        code: "MODULE_REQUIRED_DEPENDENCY_DISABLED_AT_BUSINESS_SCOPE",
        moduleKey,
        requiredModuleKey: blockedBusinessDependency.moduleKey,
        message: `${getModuleDisplayName(moduleKey)} requires ${getModuleDisplayName(
          blockedBusinessDependency.moduleKey,
        )}, which is disabled for this client.`,
      });
    }

    const blockedOutletDependency = outletDependencySettings.find(
      (setting) =>
        setting.source === ModuleSettingSource.MANUAL && !setting.isEnabled,
    );

    if (blockedOutletDependency) {
      throw new ForbiddenException({
        code: "MODULE_REQUIRED_DEPENDENCY_DISABLED_AT_OUTLET_SCOPE",
        moduleKey,
        requiredModuleKey: blockedOutletDependency.moduleKey,
        outletId,
        message: `${getModuleDisplayName(moduleKey)} requires ${getModuleDisplayName(
          blockedOutletDependency.moduleKey,
        )}, which is disabled for the selected outlet.`,
      });
    }

    return policy;
  }

  async synchronizeModuleSettings(
    businessId: string,
    actor: {
      userId?: string | null;
      email?: string | null;
    },
    database: DatabaseClient = this.prisma,
  ) {
    const policy = await this.resolveForBusiness(businessId, database);
    const entitled = new Set(policy.moduleKeys);
    const moduleKeys = Object.values(PlatformModuleKey);
    const outlets = await database.outlet.findMany({
      where: {
        businessId,
        status: { not: "ARCHIVED" },
      },
      select: { id: true },
    });
    const changedAt = new Date();

    for (const moduleKey of moduleKeys) {
      const isEnabled =
        isModuleProductActive(moduleKey) && entitled.has(moduleKey);

      await database.businessModuleSetting.upsert({
        where: {
          businessId_moduleKey: {
            businessId,
            moduleKey,
          },
        },
        create: {
          businessId,
          moduleKey,
          isEnabled,
          source: ModuleSettingSource.SUBSCRIPTION,
          enabledAt: changedAt,
          disabledAt: isEnabled ? null : changedAt,
          updatedByUserId: actor.userId || null,
          updatedByName: actor.email || "System",
        },
        update: {
          isEnabled,
          source: ModuleSettingSource.SUBSCRIPTION,
          enabledAt: isEnabled ? changedAt : undefined,
          disabledAt: isEnabled ? null : changedAt,
          updatedByUserId: actor.userId || null,
          updatedByName: actor.email || "System",
        },
      });

      for (const outlet of outlets) {
        await database.outletModuleSetting.upsert({
          where: {
            outletId_moduleKey: {
              outletId: outlet.id,
              moduleKey,
            },
          },
          create: {
            businessId,
            outletId: outlet.id,
            moduleKey,
            isEnabled,
            source: ModuleSettingSource.SUBSCRIPTION,
            enabledAt: changedAt,
            disabledAt: isEnabled ? null : changedAt,
            updatedByUserId: actor.userId || null,
            updatedByName: actor.email || "System",
          },
          update: {
            businessId,
            isEnabled,
            source: ModuleSettingSource.SUBSCRIPTION,
            enabledAt: isEnabled ? changedAt : undefined,
            disabledAt: isEnabled ? null : changedAt,
            updatedByUserId: actor.userId || null,
            updatedByName: actor.email || "System",
          },
        });
      }
    }

    return policy;
  }

  private async getUsage(
    businessId: string,
    database: DatabaseClient,
  ): Promise<SubscriptionUsage> {
    const [outlets, terminals, users] = await Promise.all([
      database.outlet.count({
        where: {
          businessId,
          status: { not: "ARCHIVED" },
        },
      }),
      database.terminal.count({
        where: {
          businessId,
          status: { not: "ARCHIVED" },
        },
      }),
      database.user.count({
        where: {
          businessId,
          status: { not: "SUSPENDED" },
        },
      }),
    ]);

    return { outlets, terminals, users };
  }

  private isCurrentlyUsable(
    subscription: {
      status: SubscriptionStatus;
      startsAt: Date;
      endsAt: Date;
      graceEndsAt: Date | null;
    },
    now: Date,
  ) {
    const status = this.effectiveStatus(subscription, now);
    return (
      status === SubscriptionStatus.ACTIVE ||
      status === SubscriptionStatus.TRIAL ||
      status === SubscriptionStatus.GRACE
    );
  }

  private effectiveStatus(
    subscription: {
      status: SubscriptionStatus;
      startsAt: Date;
      endsAt: Date;
      graceEndsAt: Date | null;
    },
    now: Date,
  ): EffectiveSubscriptionStatus {
    if (subscription.status === SubscriptionStatus.CANCELLED) {
      return SubscriptionStatus.CANCELLED;
    }
    if (subscription.status === SubscriptionStatus.SUSPENDED) {
      return SubscriptionStatus.SUSPENDED;
    }
    if (subscription.status === SubscriptionStatus.EXPIRED) {
      return SubscriptionStatus.EXPIRED;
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

  private accessMessage(
    status: EffectiveSubscriptionStatus,
    subscription: {
      startsAt: Date;
      endsAt: Date;
      graceEndsAt: Date | null;
    },
  ) {
    if (status === "UNSUBSCRIBED") {
      return "Business subscription is not assigned.";
    }
    if (status === "PENDING") {
      return "Business subscription has not started.";
    }
    if (status === SubscriptionStatus.EXPIRED) {
      return "Your SoftZeno subscription has expired. Operational access is paused while business data remains safely retained. Contact your account administrator to renew or extend access.";
    }
    if (status === SubscriptionStatus.SUSPENDED) {
      return "Your SoftZeno subscription is suspended. Operational access is paused while business data remains safely retained. Contact your account administrator.";
    }
    if (status === SubscriptionStatus.CANCELLED) {
      return "Your SoftZeno subscription is cancelled. Operational access is unavailable while business data remains safely retained. Contact your account administrator.";
    }
    if (status === SubscriptionStatus.GRACE) {
      return `Business subscription is in grace until ${
        subscription.graceEndsAt?.toISOString() || "the configured deadline"
      }.`;
    }
    return "Business subscription is active.";
  }
}
