import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import {
  CashSessionStatus,
  HospitalityBusinessType,
  ModuleSettingSource,
  OutletStatus,
  OutletType,
  PaymentSettlementStatus,
  PaymentStatus,
  PlatformModuleKey,
  TerminalStatus,
  UserRole,
} from "@prisma/client";
import { PrismaService } from "../../../database/prisma/prisma.service";
import { SubscriptionPolicyService } from "../../subscriptions/subscription-policy.service";
import { defaultPermissionsForUserRole } from "../../staff/permissions/staff-permissions.registry";
import { CreateOutletDto } from "../dto/create-outlet.dto";
import { UpdateOutletDto } from "../dto/update-outlet.dto";
type AuthenticatedUser = {
  id?: string;
  userId?: string;
  businessId?: string;
  role?: string;
  email?: string;
};
type RequestContext = {
  businessId: string;
  userId?: string;
  role?: string;
  operatorName: string;
};

type RequestedWorkContext = {
  outletId?: string;
  terminalId?: string;
};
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

const DEFAULT_TIMEZONE = "Asia/Kathmandu";
const DEFAULT_CUTOFF_TIME = "04:00";
const BASE_MODULES: PlatformModuleKey[] = [
  PlatformModuleKey.CORE_DASHBOARD,
  PlatformModuleKey.OPERATIONS,
  PlatformModuleKey.PAYMENTS,
  PlatformModuleKey.LEDGER,
  PlatformModuleKey.REPORTS,
  PlatformModuleKey.SETTINGS,
  PlatformModuleKey.STAFF_ROLES,
];
const RESTAURANT_MODULES: PlatformModuleKey[] = [
  ...BASE_MODULES,
  PlatformModuleKey.POS,
  PlatformModuleKey.TABLES,
  PlatformModuleKey.TAKEAWAY,
  PlatformModuleKey.ORDERS,
  PlatformModuleKey.MENU,
  PlatformModuleKey.KOT_BOT,
  PlatformModuleKey.INVENTORY,
  PlatformModuleKey.BILL_ARCHIVE,
  PlatformModuleKey.IRD_FISCAL,
];
const CAFE_MODULES: PlatformModuleKey[] = [
  ...BASE_MODULES,
  PlatformModuleKey.POS,
  PlatformModuleKey.TAKEAWAY,
  PlatformModuleKey.ORDERS,
  PlatformModuleKey.MENU,
  PlatformModuleKey.INVENTORY,
  PlatformModuleKey.BILL_ARCHIVE,
  PlatformModuleKey.IRD_FISCAL,
];
const CLOUD_KITCHEN_MODULES: PlatformModuleKey[] = [
  ...BASE_MODULES,
  PlatformModuleKey.TAKEAWAY,
  PlatformModuleKey.ORDERS,
  PlatformModuleKey.MENU,
  PlatformModuleKey.KOT_BOT,
  PlatformModuleKey.INVENTORY,
  PlatformModuleKey.PAYMENTS,
  PlatformModuleKey.BILL_ARCHIVE,
  PlatformModuleKey.IRD_FISCAL,
];
const HOTEL_MODULES: PlatformModuleKey[] = [
  ...BASE_MODULES,
  PlatformModuleKey.POS,
  PlatformModuleKey.TABLES,
  PlatformModuleKey.ORDERS,
  PlatformModuleKey.MENU,
  PlatformModuleKey.INVENTORY,
  PlatformModuleKey.BILL_ARCHIVE,
  PlatformModuleKey.IRD_FISCAL,
  PlatformModuleKey.RESERVATIONS,
];
@Injectable()
export class OutletsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly subscriptionPolicy: SubscriptionPolicyService,
  ) {}
  async getCurrentContext(
    user: AuthenticatedUser | undefined,
    requestedSelection: RequestedWorkContext = {},
  ) {
    const context = this.requireBusinessContext(user);
    await this.ensureDefaultsForBusiness(context);

    const [business, allActiveOutlets, businessModules, userAccesses, policy] =
      await Promise.all([
        this.prisma.business.findUnique({
          where: { id: context.businessId },
          select: {
            id: true,
            name: true,
            businessType: true,
          },
        }),
        this.prisma.outlet.findMany({
          where: {
            businessId: context.businessId,
            status: OutletStatus.ACTIVE,
          },
          include: {
            terminals: {
              where: { status: TerminalStatus.ACTIVE },
              orderBy: [{ isDefault: "desc" }, { name: "asc" }],
            },
            moduleSettings: true,
          },
          orderBy: [
            { isDefault: "desc" },
            { sortOrder: "asc" },
            { name: "asc" },
          ],
        }),
        this.prisma.businessModuleSetting.findMany({
          where: { businessId: context.businessId },
          orderBy: { moduleKey: "asc" },
        }),
        context.userId
          ? this.prisma.userOutletAccess.findMany({
              where: {
                businessId: context.businessId,
                userId: context.userId,
                isActive: true,
              },
              include: {
                outlet: true,
              },
              orderBy: [{ isPrimary: "desc" }, { createdAt: "asc" }],
            })
          : Promise.resolve([]),
        this.subscriptionPolicy.resolveForBusiness(context.businessId),
      ]);

    const unrestrictedOutletAccess =
      this.hasUnrestrictedOutletContextAccess(context);
    const allowedOutletIds = new Set(
      userAccesses
        .filter(
          (access) =>
            access.outlet?.status === OutletStatus.ACTIVE,
        )
        .map((access) => access.outletId),
    );

    const outlets = unrestrictedOutletAccess
      ? allActiveOutlets
      : allActiveOutlets.filter((outlet) =>
          allowedOutletIds.has(outlet.id),
        );

    const requestedOutletId = this.cleanText(
      requestedSelection.outletId,
      80,
    );
    const requestedTerminalId = this.cleanText(
      requestedSelection.terminalId,
      80,
    );
    const primaryAccessOutletId =
      userAccesses.find(
        (access) =>
          access.isPrimary &&
          access.outlet?.status === OutletStatus.ACTIVE,
      )?.outletId ||
      userAccesses.find(
        (access) =>
          access.outlet?.status === OutletStatus.ACTIVE,
      )?.outletId ||
      null;

    const selectedOutlet =
      (requestedOutletId
        ? outlets.find((outlet) => outlet.id === requestedOutletId)
        : null) ||
      (primaryAccessOutletId
        ? outlets.find((outlet) => outlet.id === primaryAccessOutletId)
        : null) ||
      outlets.find((outlet) => outlet.isDefault) ||
      outlets[0] ||
      null;

    const selectedTerminal =
      (requestedTerminalId
        ? selectedOutlet?.terminals.find(
            (terminal) => terminal.id === requestedTerminalId,
          )
        : null) ||
      selectedOutlet?.terminals.find((terminal) => terminal.isDefault) ||
      selectedOutlet?.terminals[0] ||
      null;

    const selectionAdjusted =
      Boolean(
        requestedOutletId &&
          selectedOutlet?.id !== requestedOutletId,
      ) ||
      Boolean(
        requestedTerminalId &&
          selectedTerminal?.id !== requestedTerminalId,
      );

    const businessManualDisabled = new Set(
      businessModules
        .filter(
          (moduleSetting) =>
            moduleSetting.source === ModuleSettingSource.MANUAL &&
            !moduleSetting.isEnabled,
        )
        .map((moduleSetting) => moduleSetting.moduleKey),
    );
    const outletManualDisabled = new Set(
      (selectedOutlet?.moduleSettings ?? [])
        .filter(
          (moduleSetting) =>
            moduleSetting.source === ModuleSettingSource.MANUAL &&
            !moduleSetting.isEnabled,
        )
        .map((moduleSetting) => moduleSetting.moduleKey),
    );
    const enabledModules = selectedOutlet
      ? policy.moduleKeys.filter(
          (moduleKey) =>
            !businessManualDisabled.has(moduleKey) &&
            !outletManualDisabled.has(moduleKey),
        )
      : [];

    return {
      business,
      selectedOutlet,
      selectedTerminal,
      outlets,
      businessModules,
      enabledModules,
      userAccesses,
      selection: {
        requestedOutletId,
        requestedTerminalId,
        adjusted: selectionAdjusted,
        message: selectionAdjusted
          ? "The previous work context was unavailable. A safe authorized context was selected."
          : "The requested work context is active and authorized.",
      },
      subscriptionPolicy: {
        effectiveStatus: policy.effectiveStatus,
        accessAllowed: policy.accessAllowed,
        limits: policy.limits,
        usage: policy.usage,
      },
      message:
        "Authorized outlet and operational-station context loaded from the effective subscription policy.",
    };
  }

  async listOutlets(user: AuthenticatedUser | undefined) {
    const context = this.requireBusinessContext(user);
    await this.ensureDefaultsForBusiness(context);

    const unrestricted =
      this.hasUnrestrictedOutletContextAccess(context);
    const accesses =
      unrestricted || !context.userId
        ? []
        : await this.prisma.userOutletAccess.findMany({
            where: {
              businessId: context.businessId,
              userId: context.userId,
              isActive: true,
            },
            select: { outletId: true },
          });

    const allowedOutletIds = accesses.map(
      (access) => access.outletId,
    );

    return this.prisma.outlet.findMany({
      where: {
        businessId: context.businessId,
        status: { not: OutletStatus.ARCHIVED },
        ...(unrestricted
          ? {}
          : {
              id: {
                in: allowedOutletIds,
              },
            }),
      },
      include: {
        terminals: {
          where: { status: { not: TerminalStatus.ARCHIVED } },
          orderBy: [{ isDefault: "desc" }, { name: "asc" }],
        },
        moduleSettings: true,
        _count: {
          select: {
            userAccesses: true,
            terminals: true,
          },
        },
      },
      orderBy: [
        { isDefault: "desc" },
        { sortOrder: "asc" },
        { name: "asc" },
      ],
    });
  }
  async createOutlet(user: AuthenticatedUser | undefined, dto: CreateOutletDto) {
    const context = this.requireBusinessContext(user);
    this.requirePlatformOutletAdmin(context);
    const name = this.cleanRequired(dto.name, "Outlet name is required.");
    const code = this.normalizeCode(dto.code || name);
    const type = this.normalizeOutletType(dto.type);
    const timezone = this.cleanText(dto.timezone, 80) || DEFAULT_TIMEZONE;
    const defaultCutoffTime = this.normalizeTime(dto.defaultCutoffTime || DEFAULT_CUTOFF_TIME);
    await this.subscriptionPolicy.assertResourceCapacity(
      context.businessId,
      { outlets: 1, terminals: 1 },
    );
    const policy = await this.subscriptionPolicy.resolveForBusiness(
      context.businessId,
    );
    const allowedModules = new Set(policy.moduleKeys);
    const outlet = await this.prisma.$transaction(async (tx) => {
      if (dto.isDefault) {
        await tx.outlet.updateMany({
          where: { businessId: context.businessId },
          data: { isDefault: false },
        });
      }
      const createdOutlet = await tx.outlet.create({
        data: {
          businessId: context.businessId,
          name,
          code,
          type,
          status: OutletStatus.ACTIVE,
          address: this.cleanText(dto.address, 250),
          phone: this.cleanText(dto.phone, 40),
          email: this.cleanText(dto.email, 120),
          timezone,
          defaultCutoffTime,
          isDefault: Boolean(dto.isDefault),
        },
      });
      await tx.terminal.create({
        data: {
          businessId: context.businessId,
          outletId: createdOutlet.id,
          name: "Main POS",
          code: `${code}-POS`,
          terminalType: "POS",
          status: TerminalStatus.ACTIVE,
          isDefault: true,
        },
      });
      const presetModules = (
        await this.resolvePresetModules(context.businessId)
      ).filter((moduleKey) => allowedModules.has(moduleKey));
      await tx.outletModuleSetting.createMany({
        data: presetModules.map((moduleKey) => ({
          businessId: context.businessId,
          outletId: createdOutlet.id,
          moduleKey,
          isEnabled: true,
          source: ModuleSettingSource.PRESET,
          updatedByUserId: context.userId,
          updatedByName: context.operatorName,
        })),
        skipDuplicates: true,
      });
      return createdOutlet;
    });
    return {
      outlet,
      message: "Outlet created successfully.",
    };
  }
  async updateOutlet(user: AuthenticatedUser | undefined, outletId: string, dto: UpdateOutletDto) {
    const context = this.requireBusinessContext(user);
    const isPlatformOutletAdmin = this.isPlatformOutletAdmin(context);
    const isBusinessOutletProfileManager = this.isBusinessOutletProfileManager(context);

    if (!isPlatformOutletAdmin && !isBusinessOutletProfileManager) {
      throw new ForbiddenException("Only authorized users can update outlet profile settings.");
    }

    const existing = await this.prisma.outlet.findFirst({
      where: {
        id: outletId,
        businessId: context.businessId,
      },
    });

    if (!existing) {
      throw new NotFoundException("Outlet not found.");
    }

    await this.requireOutletProfileManagementAccess(context, outletId);

    const commercialFields = ["code", "type", "status", "isDefault", "sortOrder"];
    const attemptedCommercialChange = commercialFields.some(
      (field) =>
        Object.prototype.hasOwnProperty.call(dto as Record<string, unknown>, field) &&
        (dto as Record<string, unknown>)[field] !== undefined,
    );

    if (!isPlatformOutletAdmin && attemptedCommercialChange) {
      throw new ForbiddenException(
        "Only Softzeno admin/staff can change outlet commercial settings such as outlet code, type, status, default outlet, or outlet order.",
      );
    }

    const data: Record<string, unknown> = {};

    const requestedOutletName =
      dto.name !== undefined
        ? this.cleanRequired(dto.name, "Outlet display name is required.")
        : null;
    const outletNameChanged =
      requestedOutletName !== null && requestedOutletName !== existing.name;
    const role = String(context.role || "").trim().toUpperCase();

    if (
      outletNameChanged &&
      !isPlatformOutletAdmin &&
      role !== "OWNER"
    ) {
      throw new ForbiddenException(
        "Only the business owner can change the outlet display name.",
      );
    }

    if (requestedOutletName !== null) data.name = requestedOutletName;
    if (dto.address !== undefined) data.address = this.cleanText(dto.address, 250);
    if (dto.phone !== undefined) data.phone = this.cleanText(dto.phone, 40);
    if (dto.email !== undefined) data.email = this.cleanText(dto.email, 120);
    if (dto.timezone !== undefined) data.timezone = this.cleanText(dto.timezone, 80) || DEFAULT_TIMEZONE;
    if (dto.defaultCutoffTime !== undefined) data.defaultCutoffTime = this.normalizeTime(dto.defaultCutoffTime);

    if (isPlatformOutletAdmin) {
      if (dto.code !== undefined) data.code = this.normalizeCode(dto.code);
      if (dto.type !== undefined) data.type = this.normalizeOutletType(dto.type);
      if (dto.status !== undefined) data.status = this.normalizeOutletStatus(dto.status);
      if (dto.sortOrder !== undefined) data.sortOrder = Number(dto.sortOrder) || 0;
      if (dto.isDefault !== undefined) data.isDefault = Boolean(dto.isDefault);
    }

    const outlet = await this.prisma.$transaction(async (tx) => {
      if (isPlatformOutletAdmin && dto.isDefault) {
        await tx.outlet.updateMany({
          where: {
            businessId: context.businessId,
            id: { not: outletId },
          },
          data: { isDefault: false },
        });
      }

      const updated = await tx.outlet.update({
        where: { id: outletId },
        data,
      });

      if (outletNameChanged) {
        await tx.platformAuditLog.create({
          data: {
            actorUserId: context.userId || null,
            targetBusinessId: context.businessId,
            action: "TENANT_OUTLET_DISPLAY_NAME_UPDATED",
            entityType: "Outlet",
            entityId: outletId,
            description: "Outlet display name updated without changing registered seller identity.",
            beforeState: {
              name: existing.name,
            },
            afterState: {
              name: updated.name,
            },
            metadata: {
              source: "TENANT_OUTLET_SETTINGS",
              fiscalIdentityChanged: false,
              historicalInvoicesChanged: false,
            },
          },
        });
      }

      return updated;
    });

    return {
      outlet,
      message: outletNameChanged
        ? "Outlet display name updated. Registered seller details and previous invoices were not changed."
        : "Outlet updated successfully.",
    };
  }

  async listOperationalStations(
    user: AuthenticatedUser | undefined,
    outletId: string,
  ) {
    const context = this.requireBusinessContext(user);
    await this.requireOperationalStationAccess(
      context,
      outletId,
      false,
    );

    const [outlet, policy, stations] = await Promise.all([
      this.prisma.outlet.findFirst({
        where: {
          id: outletId,
          businessId: context.businessId,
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
      }),
      this.subscriptionPolicy.resolveForBusiness(context.businessId),
      this.prisma.terminal.findMany({
        where: {
          businessId: context.businessId,
          outletId,
        },
        orderBy: [
          { isDefault: "desc" },
          { status: "asc" },
          { name: "asc" },
        ],
      }),
    ]);

    if (!outlet) {
      throw new NotFoundException("Outlet not found.");
    }

    const items = await Promise.all(
      stations.map(async (station) => ({
        ...station,
        purposeLabel:
          STATION_TYPE_LABELS[station.terminalType] ||
          this.humanizeStationType(station.terminalType),
        dependencies: await this.getOperationalStationDependencies(
          context.businessId,
          outletId,
          station.id,
        ),
      })),
    );

    return {
      outlet,
      items,
      canManage: false,
      authority: {
        owner: "SUPER_ADMIN",
        tenantMode: "READ_ONLY",
        tenantCanSwitchActiveStations: true,
        tenantCanProvision: false,
        tenantCanChangeLifecycle: false,
        permanentDeletionAvailable: false,
      },
      stationTypes: OPERATIONAL_STATION_TYPES.map((value) => ({
        value,
        label: STATION_TYPE_LABELS[value],
        defaultEligible:
          DEFAULT_ELIGIBLE_STATION_TYPES.has(value),
      })),
      capacity: {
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
      },
      message:
        "Operational Stations are platform-provisioned. Tenant users may view and switch among active stations only.",
    };
  }

  async getEnabledModules(
    user: AuthenticatedUser | undefined,
    outletId?: string,
  ) {
    const context = this.requireBusinessContext(user);
    await this.ensureDefaultsForBusiness(context);

    const businessModules = await this.prisma.businessModuleSetting.findMany({
      where: { businessId: context.businessId },
      orderBy: { moduleKey: "asc" },
    });

    const requestedOutletId = this.cleanText(outletId, 80);
    let selectedOutletId: string | null = null;

    if (this.hasUnrestrictedOutletContextAccess(context)) {
      const outlet = requestedOutletId
        ? await this.prisma.outlet.findFirst({
            where: {
              id: requestedOutletId,
              businessId: context.businessId,
              status: OutletStatus.ACTIVE,
            },
            select: { id: true },
          })
        : await this.prisma.outlet.findFirst({
            where: {
              businessId: context.businessId,
              status: OutletStatus.ACTIVE,
            },
            orderBy: [
              { isDefault: "desc" },
              { sortOrder: "asc" },
              { name: "asc" },
            ],
            select: { id: true },
          });

      if (requestedOutletId && !outlet) {
        throw new NotFoundException("Outlet not found.");
      }

      selectedOutletId = outlet?.id ?? null;
    } else {
      if (!context.userId) {
        throw new ForbiddenException(
          "Authenticated user identity is required.",
        );
      }

      const accesses = await this.prisma.userOutletAccess.findMany({
        where: {
          businessId: context.businessId,
          userId: context.userId,
          isActive: true,
          outlet: {
            status: OutletStatus.ACTIVE,
          },
        },
        select: {
          outletId: true,
          isPrimary: true,
        },
        orderBy: [
          { isPrimary: "desc" },
          { createdAt: "asc" },
        ],
      });

      if (requestedOutletId) {
        const authorized = accesses.some(
          (access) => access.outletId === requestedOutletId,
        );
        if (!authorized) {
          throw new ForbiddenException(
            "You do not have access to the requested outlet.",
          );
        }
        selectedOutletId = requestedOutletId;
      } else {
        selectedOutletId = accesses[0]?.outletId ?? null;
      }
    }

    const outletModules = selectedOutletId
      ? await this.prisma.outletModuleSetting.findMany({
          where: {
            businessId: context.businessId,
            outletId: selectedOutletId,
          },
          orderBy: { moduleKey: "asc" },
        })
      : [];

    const businessManualDisabled = new Set(
      businessModules
        .filter(
          (moduleSetting) =>
            moduleSetting.source === ModuleSettingSource.MANUAL &&
            !moduleSetting.isEnabled,
        )
        .map((moduleSetting) => moduleSetting.moduleKey),
    );
    const outletManualDisabled = new Set(
      outletModules
        .filter(
          (moduleSetting) =>
            moduleSetting.source === ModuleSettingSource.MANUAL &&
            !moduleSetting.isEnabled,
        )
        .map((moduleSetting) => moduleSetting.moduleKey),
    );
    const policy = await this.subscriptionPolicy.resolveForBusiness(
      context.businessId,
    );
    const enabledModules = selectedOutletId
      ? policy.moduleKeys.filter(
          (moduleKey) =>
            !businessManualDisabled.has(moduleKey) &&
            !outletManualDisabled.has(moduleKey),
        )
      : [];

    return {
      subscriptionPolicy: {
        effectiveStatus: policy.effectiveStatus,
        limits: policy.limits,
        usage: policy.usage,
      },
      outletId: selectedOutletId,
      businessModules,
      outletModules,
      enabledModules,
      message: selectedOutletId
        ? "Enabled modules loaded for the authorized outlet."
        : "No active outlet access is currently assigned.",
    };
  }

  private async ensureDefaultsForBusiness(context: RequestContext) {
    const [existingOutlet, existingTerminal] = await Promise.all([
      this.prisma.outlet.findFirst({
        where: {
          businessId: context.businessId,
          status: { not: OutletStatus.ARCHIVED },
        },
        select: { id: true },
      }),
      this.prisma.terminal.findFirst({
        where: {
          businessId: context.businessId,
          status: { not: TerminalStatus.ARCHIVED },
        },
        select: { id: true },
      }),
    ]);
    const delta = {
      outlets: existingOutlet ? 0 : 1,
      terminals: existingTerminal ? 0 : 1,
    };
    const policy = await this.subscriptionPolicy.assertResourceCapacity(
      context.businessId,
      delta,
    );
    const entitledModules = new Set(policy.moduleKeys);

    const result = await this.prisma.$transaction(async (tx) => {
      const business = await tx.business.findUnique({
        where: { id: context.businessId },
        select: {
          id: true,
          name: true,
          businessType: true,
          address: true,
          phone: true,
        },
      });
      if (!business) {
        throw new NotFoundException("Business not found.");
      }
      const presetModules = this.getPresetModules(
        business.businessType,
      ).filter((moduleKey) => entitledModules.has(moduleKey));
      await tx.businessModuleSetting.createMany({
        data: presetModules.map((moduleKey) => ({
          businessId: business.id,
          moduleKey,
          isEnabled: true,
          source: ModuleSettingSource.PRESET,
          updatedByUserId: context.userId,
          updatedByName: context.operatorName,
        })),
        skipDuplicates: true,
      });
      let defaultOutlet = await tx.outlet.findFirst({
        where: {
          businessId: business.id,
          isDefault: true,
          status: { not: OutletStatus.ARCHIVED },
        },
      });
      if (!defaultOutlet) {
        defaultOutlet = await tx.outlet.upsert({
          where: {
            businessId_code: {
              businessId: business.id,
              code: "MAIN",
            },
          },
          create: {
            businessId: business.id,
            name: this.cleanText(business.name, 120) || "Main Outlet",
            code: "MAIN",
            type: this.mapBusinessTypeToOutletType(business.businessType),
            status: OutletStatus.ACTIVE,
            address: business.address,
            phone: business.phone,
            timezone: DEFAULT_TIMEZONE,
            defaultCutoffTime: DEFAULT_CUTOFF_TIME,
            isDefault: true,
            sortOrder: 0,
          },
          update: {
            isDefault: true,
            status: OutletStatus.ACTIVE,
          },
        });
        await tx.outlet.updateMany({
          where: {
            businessId: business.id,
            id: { not: defaultOutlet.id },
          },
          data: { isDefault: false },
        });
      }
      const terminal = await tx.terminal.upsert({
        where: {
          businessId_code: {
            businessId: business.id,
            code: "MAIN-POS",
          },
        },
        create: {
          businessId: business.id,
          outletId: defaultOutlet.id,
          name: "Main POS",
          code: "MAIN-POS",
          terminalType: "POS",
          status: TerminalStatus.ACTIVE,
          isDefault: true,
        },
        update: {
          outletId: defaultOutlet.id,
          status: TerminalStatus.ACTIVE,
          isDefault: true,
        },
      });
      await tx.outletModuleSetting.createMany({
        data: presetModules.map((moduleKey) => ({
          businessId: business.id,
          outletId: defaultOutlet.id,
          moduleKey,
          isEnabled: true,
          source: ModuleSettingSource.PRESET,
          updatedByUserId: context.userId,
          updatedByName: context.operatorName,
        })),
        skipDuplicates: true,
      });
      const owners = await tx.user.findMany({
        where: {
          businessId: business.id,
          role: UserRole.OWNER,
        },
        select: {
          id: true,
          role: true,
        },
      });
      if (owners.length) {
        await tx.userOutletAccess.createMany({
          data: owners.map((businessOwner) => ({
            businessId: business.id,
            outletId: defaultOutlet.id,
            userId: businessOwner.id,
            role: businessOwner.role,
            permissions: this.defaultPermissionsForRole(businessOwner.role),
            isPrimary: true,
            isActive: true,
          })),
          skipDuplicates: true,
        });
      }
      return {
        business,
        defaultOutlet,
        defaultTerminal: terminal,
        enabledModules: presetModules,
        assignedUsers: owners.length,
      };
    });
    return {
      ...result,
      message: "Default outlet, terminal, module preset, and user outlet access are ready.",
    };
  }

  private async requireOutletProfileManagementAccess(
    context: RequestContext,
    outletId: string,
  ) {
    if (this.hasUnrestrictedOutletContextAccess(context)) {
      return;
    }

    if (!context.userId) {
      throw new ForbiddenException(
        "Authenticated user identity is required.",
      );
    }

    const access = await this.prisma.userOutletAccess.findFirst({
      where: {
        businessId: context.businessId,
        outletId,
        userId: context.userId,
        isActive: true,
      },
      select: {
        permissions: true,
      },
    });

    const permissions = new Set(access?.permissions || []);
    const canManage =
      permissions.has("*") ||
      permissions.has("settings.outlet.manage");

    if (!access || !canManage) {
      throw new ForbiddenException(
        "Outlet Settings management permission is required for this outlet.",
      );
    }
  }

  private async requireOperationalStationAccess(
    context: RequestContext,
    outletId: string,
    requireManage: boolean,
  ) {
    const outlet = await this.prisma.outlet.findFirst({
      where: {
        id: outletId,
        businessId: context.businessId,
      },
      select: { id: true },
    });

    if (!outlet) {
      throw new NotFoundException("Outlet not found.");
    }

    if (
      this.hasUnrestrictedOutletContextAccess(context)
    ) {
      return { canManage: true };
    }

    if (!context.userId) {
      throw new ForbiddenException(
        "Authenticated user identity is required.",
      );
    }

    const access = await this.prisma.userOutletAccess.findFirst({
      where: {
        businessId: context.businessId,
        outletId,
        userId: context.userId,
        isActive: true,
      },
      select: {
        permissions: true,
      },
    });

    if (!access) {
      throw new ForbiddenException(
        "You do not have access to this outlet.",
      );
    }

    const permissions = new Set(access.permissions || []);
    const canManage =
      permissions.has("*") ||
      permissions.has("settings.outlet.manage");
    const canView =
      canManage ||
      permissions.has("settings.outlet.view") ||
      permissions.has("settings.view");

    if (!canView) {
      throw new ForbiddenException(
        "Outlet settings permission is required.",
      );
    }

    if (requireManage && !canManage) {
      throw new ForbiddenException(
        "Operational Station management permission is required.",
      );
    }

    return { canManage };
  }

  private async getOperationalStationDependencies(
    businessId: string,
    outletId: string,
    terminalId: string,
  ) {
    const [
      openCashSessions,
      pendingPaymentWorkflows,
    ] = await Promise.all([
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

  private humanizeStationType(value: string) {
    return String(value || "Operational Station")
      .trim()
      .replace(/[_-]+/g, " ")
      .toLowerCase()
      .replace(/\b\w/g, (character) =>
        character.toUpperCase(),
      );
  }

  private async resolvePresetModules(businessId: string) {
    const business = await this.prisma.business.findUnique({
      where: { id: businessId },
      select: { businessType: true },
    });
    return this.getPresetModules(business?.businessType || HospitalityBusinessType.RESTAURANT);
  }
  private getPresetModules(businessType: HospitalityBusinessType) {
    if (businessType === HospitalityBusinessType.CAFE) return CAFE_MODULES;
    if (businessType === HospitalityBusinessType.CLOUD_KITCHEN) return CLOUD_KITCHEN_MODULES;
    if (businessType === HospitalityBusinessType.HOTEL) return HOTEL_MODULES;
    return RESTAURANT_MODULES;
  }
  private mapBusinessTypeToOutletType(businessType: HospitalityBusinessType) {
    if (businessType === HospitalityBusinessType.CAFE) return OutletType.CAFE;
    if (businessType === HospitalityBusinessType.BAR_LOUNGE) return OutletType.BAR;
    if (businessType === HospitalityBusinessType.CLOUD_KITCHEN) return OutletType.CLOUD_KITCHEN;
    if (businessType === HospitalityBusinessType.HOTEL) return OutletType.HOTEL;
    return OutletType.RESTAURANT;
  }
  private defaultPermissionsForRole(role: UserRole) {
    return defaultPermissionsForUserRole(role);
  }
  private requireBusinessContext(user: AuthenticatedUser | undefined): RequestContext {
    const businessId = String(user?.businessId || "").trim();
    if (!businessId) {
      throw new ForbiddenException("Business context is required.");
    }
    return {
      businessId,
      userId: String(user?.userId || user?.id || "").trim() || undefined,
      role: String(user?.role || "").trim() || undefined,
      operatorName: this.operatorName(user),
    };
  }
  private hasUnrestrictedOutletContextAccess(
    context: RequestContext,
  ) {
    const role = String(context.role || "").trim().toUpperCase();
    return role === "OWNER" || this.isPlatformOutletAdmin(context);
  }

  private isPlatformOutletAdmin(context: RequestContext) {
    const role = String(context.role || "").trim().toUpperCase();
    return [
      "SUPPORT_ADMIN",
      "SALES_ADMIN",
      "SUPER_ADMIN",
      "SOFTZENO_ADMIN",
      "SOFTZENO_STAFF",
    ].includes(role);
  }

  private isBusinessOutletProfileManager(context: RequestContext) {
    const role = String(context.role || "").trim().toUpperCase();
    return role === "OWNER" || role === "MANAGER";
  }

  private requirePlatformOutletAdmin(context: RequestContext) {
    if (!this.isPlatformOutletAdmin(context)) {
      throw new ForbiddenException(
        "Only Softzeno admin/staff can create, activate, archive, or commercially manage outlets.",
      );
    }
  }

  private operatorName(user?: AuthenticatedUser) {
    const email = this.cleanText(user?.email, 120);
    if (!email) return "System";
    if (email.includes("@")) return email.split("@")[0] || "System";
    return email;
  }
  private cleanText(value: unknown, maxLength: number) {
    const cleanValue = String(value ?? "").trim();
    if (!cleanValue) return null;
    return cleanValue.slice(0, maxLength);
  }
  private cleanRequired(value: unknown, message: string) {
    const cleanValue = String(value ?? "").trim();
    if (!cleanValue) throw new BadRequestException(message);
    return cleanValue;
  }
  private normalizeCode(value: unknown) {
    const cleanValue = String(value ?? "")
      .trim()
      .toUpperCase()
      .replace(/[^A-Z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 40);
    if (!cleanValue) throw new BadRequestException("Outlet code is required.");
    return cleanValue;
  }
  private normalizeTime(value: unknown) {
    const cleanValue = String(value ?? "").trim();
    if (!/^\d{2}:\d{2}$/.test(cleanValue)) return DEFAULT_CUTOFF_TIME;
    const [hour, minute] = cleanValue.split(":").map(Number);
    if (hour < 0 || hour > 23 || minute < 0 || minute > 59) return DEFAULT_CUTOFF_TIME;
    return cleanValue;
  }
  private normalizeOutletType(value: unknown) {
    const cleanValue = String(value || "").trim().toUpperCase();
    if (cleanValue in OutletType) return cleanValue as OutletType;
    return OutletType.RESTAURANT;
  }
  private normalizeOutletStatus(value: unknown) {
    const cleanValue = String(value || "").trim().toUpperCase();
    if (cleanValue in OutletStatus) return cleanValue as OutletStatus;
    return OutletStatus.ACTIVE;
  }
}
