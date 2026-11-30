import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import * as bcrypt from "bcrypt";
import { assertPasswordPolicy } from "../../../auth/password-policy";
import { OutletStatus, Prisma, UserRole, UserStatus } from "@prisma/client";
import { PrismaService } from "../../../database/prisma/prisma.service";
import {
  AssignExistingMultiOutletStaffDto,
  AssignExistingStaffDto,
  CreateMultiOutletStaffDto,
  CreateStaffDto,
  RemoveStaffOutletAccessDto,
  ResetStaffPasswordDto,
  StaffRole,
  StaffStatus,
  StaffOutletAssignmentInputDto,
  UpdateStaffDto,
  UpdateStaffOutletAccessDto,
  UpdateStaffPermissionsDto,
} from "../dto/create-staff.dto";
import {
  ApplyStaffAccessRoleBaselineDto,
  CreateStaffAccessRoleDto,
  UpdateStaffAccessRoleDto,
} from "../dto/staff-role.dto";
import {
  MANAGED_STAFF_ROLES,
  PERMISSION_GROUPS,
  PERMISSION_PRESETS,
  defaultStationProfileForStaffRole,
  getRoleTemplates,
  hasPermission,
  permissionsForStaffRole,
  sanitizePermissionKeys,
} from "../permissions/staff-permissions.registry";
import { StaffPermissionService } from "./staff-permission.service";

const STAFF_AUDIT_PREFIX = "TENANT_STAFF_";
const STAFF_ENTITY_TYPE = "STAFF_USER";

const staffUserSelect = {
  id: true,
  businessId: true,
  name: true,
  email: true,
  role: true,
  status: true,
  mustChangePassword: true,
  createdAt: true,
  updatedAt: true,
  outletAccesses: {
    select: {
      id: true,
      businessId: true,
      outletId: true,
      userId: true,
      role: true,
      staffAccessRoleId: true,
      permissions: true,
      roleBaselinePermissions: true,
      staffAccessRole: {
        select: {
          id: true,
          code: true,
          name: true,
          description: true,
          baseRole: true,
          stationProfile: true,
          isSystem: true,
          isActive: true,
        },
      },
      isPrimary: true,
      isActive: true,
      createdAt: true,
      updatedAt: true,
      outlet: {
        select: {
          id: true,
          name: true,
          code: true,
          status: true,
          isDefault: true,
        },
      },
    },
    orderBy: [
      {
        isPrimary: "desc",
      },
      {
        createdAt: "asc",
      },
    ],
  },
} satisfies Prisma.UserSelect;

type StaffUserWithOutletAccess = Prisma.UserGetPayload<{
  select: typeof staffUserSelect;
}>;

type StaffActor = {
  userId?: string;
  id?: string;
  businessId?: string | null;
  role?: string | null;
  outletAccesses?: Array<{
    businessId?: string | null;
    outletId?: string | null;
    role?: string | null;
    permissions?: string[];
    isPrimary?: boolean;
    isActive?: boolean;
  }>;
};

type StaffDatabase = PrismaService | Prisma.TransactionClient;

type StaffAccessRoleRecord = {
  id: string;
  businessId: string;
  code: string;
  name: string;
  description: string | null;
  baseRole: UserRole;
  permissions: string[];
  stationProfile: string | null;
  isSystem: boolean;
  isActive: boolean;
  createdByUserId: string | null;
  createdByName: string | null;
  updatedByUserId: string | null;
  updatedByName: string | null;
  createdAt: Date;
  updatedAt: Date;
};

@Injectable()
export class StaffService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly staffPermissionService: StaffPermissionService,
  ) {}

  async permissionCatalog(
    businessId: string,
    actor: StaffActor,
    outletId: string,
  ) {
    this.assertBusiness(businessId);
    this.assertActorBusiness(actor, businessId);
    await this.requireOperationalOutlet(businessId, actor, outletId);
    await this.ensureRoleProfiles(businessId);
    return this.buildPermissionCatalog(businessId, actor, outletId);
  }

  async findAll(
    businessId: string,
    actor: StaffActor,
    outletId: string,
    query: Record<string, unknown> = {},
  ) {
    this.assertBusiness(businessId);
    this.assertActorBusiness(actor, businessId);

    await this.requireOperationalOutlet(businessId, actor, outletId);
    const profiles = await this.ensureRoleProfiles(businessId);

    const page = Math.max(1, Math.floor(Number(query.page || 1)) || 1);
    const requestedPageSize = Math.floor(Number(query.pageSize || 25)) || 25;
    const pageSize = Math.min(Math.max(requestedPageSize, 10), 100);
    const search = String(query.search || "").trim().slice(0, 160);
    const roleProfileId = String(query.roleProfileId || "").trim().slice(0, 80);
    const userId = String(query.userId || "").trim().slice(0, 80);
    const manageableOnly = ["1", "true", "yes"].includes(
      String(query.manageableOnly || "").trim().toLowerCase(),
    );
    const requestedStatus = String(query.status || "").trim().toUpperCase();
    const status = [
      StaffStatus.ACTIVE,
      StaffStatus.PENDING_PASSWORD_CHANGE,
      StaffStatus.SUSPENDED,
    ].includes(requestedStatus as StaffStatus)
      ? (requestedStatus as StaffStatus)
      : null;

    let selectedRoleProfile: StaffAccessRoleRecord | null = null;
    if (roleProfileId) {
      selectedRoleProfile =
        profiles.find((profile) => profile.id === roleProfileId) ?? null;
      if (!selectedRoleProfile) {
        throw new BadRequestException("Selected staff role filter was not found.");
      }
    }

    const outletAccessFilter: Prisma.UserOutletAccessWhereInput = selectedRoleProfile
      ? selectedRoleProfile.isSystem
        ? {
            outletId,
            OR: [
              { staffAccessRoleId: selectedRoleProfile.id },
              {
                staffAccessRoleId: null,
                role: selectedRoleProfile.baseRole,
              },
            ],
          }
        : { outletId, staffAccessRoleId: selectedRoleProfile.id }
      : { outletId };

    const where: Prisma.UserWhereInput = {
      businessId,
      ...(userId ? { id: userId } : {}),
      role: { in: [...MANAGED_STAFF_ROLES] },
      outletAccesses: { some: outletAccessFilter },
      ...(search
        ? {
            OR: [
              { name: { contains: search, mode: "insensitive" } },
              { email: { contains: search, mode: "insensitive" } },
            ],
          }
        : {}),
    };

    const andFilters: Prisma.UserWhereInput[] = [];
    if (manageableOnly) {
      const actorUserId = this.actorId(actor);
      if (actorUserId) {
        andFilters.push({ id: { not: actorUserId } });
      }
      if (!this.isOwner(actor)) {
        andFilters.push({
          NOT: {
            outletAccesses: {
              some: { outletId, role: UserRole.MANAGER },
            },
          },
        });
      }
    }

    if (status === StaffStatus.SUSPENDED) {
      andFilters.push({
        OR: [
          { status: UserStatus.SUSPENDED },
          { outletAccesses: { some: { outletId, isActive: false } } },
        ],
      });
    } else if (status === StaffStatus.PENDING_PASSWORD_CHANGE) {
      where.status = { not: UserStatus.SUSPENDED };
      where.mustChangePassword = true;
      where.outletAccesses = {
        some: { ...outletAccessFilter, isActive: true },
      };
    } else if (status === StaffStatus.ACTIVE) {
      where.status = { not: UserStatus.SUSPENDED };
      where.mustChangePassword = false;
      where.outletAccesses = {
        some: { ...outletAccessFilter, isActive: true },
      };
    }
    if (andFilters.length) {
      where.AND = andFilters;
    }

    const summaryUser = {
      is: {
        role: { in: [...MANAGED_STAFF_ROLES] },
      },
    } satisfies Prisma.UserOutletAccessWhereInput["user"];

    const [
      total,
      rawStaff,
      summaryTotal,
      summaryActive,
      summaryPending,
      summarySuspended,
      roleCountsRaw,
      catalog,
    ] = await Promise.all([
      this.prisma.user.count({ where }),
      this.prisma.user.findMany({
        where,
        select: staffUserSelect,
        orderBy: [{ createdAt: "desc" }, { id: "asc" }],
        skip: (page - 1) * pageSize,
        take: pageSize,
      }),
      this.prisma.userOutletAccess.count({
        where: { businessId, outletId, user: summaryUser },
      }),
      this.prisma.userOutletAccess.count({
        where: {
          businessId,
          outletId,
          isActive: true,
          user: {
            is: {
              role: { in: [...MANAGED_STAFF_ROLES] },
              status: { not: UserStatus.SUSPENDED },
              mustChangePassword: false,
            },
          },
        },
      }),
      this.prisma.userOutletAccess.count({
        where: {
          businessId,
          outletId,
          isActive: true,
          user: {
            is: {
              role: { in: [...MANAGED_STAFF_ROLES] },
              status: { not: UserStatus.SUSPENDED },
              mustChangePassword: true,
            },
          },
        },
      }),
      this.prisma.userOutletAccess.count({
        where: {
          businessId,
          outletId,
          user: summaryUser,
          OR: [
            { isActive: false },
            { user: { is: { status: UserStatus.SUSPENDED } } },
          ],
        },
      }),
      this.prisma.userOutletAccess.groupBy({
        by: ["role"],
        where: { businessId, outletId, user: summaryUser },
        _count: { _all: true },
      }),
      this.buildPermissionCatalog(businessId, actor, outletId),
    ]);

    const totalPages = Math.max(1, Math.ceil(total / pageSize));
    const resolvedPage = Math.min(page, totalPages);
    let staff = rawStaff.map((member) =>
      this.projectStaffForOutlet(member, outletId),
    );

    // If the requested page was beyond the last page after a concurrent mutation,
    // resolve the last valid page instead of returning an apparently empty directory.
    if (resolvedPage !== page && total > 0) {
      const resolvedRows = await this.prisma.user.findMany({
        where,
        select: staffUserSelect,
        orderBy: [{ createdAt: "desc" }, { id: "asc" }],
        skip: (resolvedPage - 1) * pageSize,
        take: pageSize,
      });
      staff = resolvedRows.map((member) =>
        this.projectStaffForOutlet(member, outletId),
      );
    }

    const roleCounts = MANAGED_STAFF_ROLES.reduce<Record<string, number>>(
      (acc, role) => {
        acc[role] = 0;
        return acc;
      },
      {},
    );
    for (const item of roleCountsRaw) {
      if (item.role) {
        roleCounts[String(item.role)] = Number(item._count._all);
      }
    }

    return {
      staff,
      summary: {
        total: summaryTotal,
        active: summaryActive,
        pendingPassword: summaryPending,
        suspended: summarySuspended,
        roleCounts,
      },
      pagination: {
        page: resolvedPage,
        pageSize,
        total,
        totalPages,
        hasPreviousPage: resolvedPage > 1,
        hasNextPage: resolvedPage < totalPages,
      },
      filters: {
        search: search || null,
        userId: userId || null,
        manageableOnly,
        roleProfileId: roleProfileId || null,
        status,
      },
      scope: {
        kind: "CURRENT_OUTLET",
        outletId,
      },
      ...catalog,
      governance: {
        actorUserId: this.actorId(actor),
        actorRole: this.actorRoleForOutlet(actor, outletId),
        canManageManagers: this.isOwner(actor),
        immediateSuspensionEnforced: true,
        passwordResetPreservesSuspension: true,
        tenantSessionRegistryAvailable: false,
        hardDeleteAvailable: false,
        customRolesAvailable: true,
        roleBaselineApplyScope: "CURRENT_OUTLET",
        roleBaselineChangesPreserveUserOverrides: true,
        staffDirectoryServerPagination: true,
      },
      // Kept as an empty compatibility field. Access Audit has its own paginated endpoint.
      accessAudit: [],
    };
  }

  async accessAudit(
    businessId: string,
    actor: StaffActor,
    outletId: string,
    query: Record<string, unknown> = {},
  ) {
    this.assertBusiness(businessId);
    this.assertActorBusiness(actor, businessId);
    await this.requireOperationalOutlet(businessId, actor, outletId);

    const page = Math.max(1, Math.floor(Number(query.page || 1)) || 1);
    const requestedPageSize = Math.floor(Number(query.pageSize || 25)) || 25;
    const pageSize = Math.min(Math.max(requestedPageSize, 10), 100);
    const search = String(query.search || "").trim().slice(0, 160);
    const action = String(query.action || "").trim().slice(0, 120);

    const where: Prisma.PlatformAuditLogWhereInput = {
      targetBusinessId: businessId,
      action: {
        startsWith: STAFF_AUDIT_PREFIX,
        ...(action ? { equals: action } : {}),
      },
      entityType: { in: [STAFF_ENTITY_TYPE, "STAFF_ROLE"] },
      metadata: {
        path: ["outletId"],
        equals: outletId,
      },
      ...(search
        ? {
            OR: [
              { description: { contains: search, mode: "insensitive" } },
              { entityId: { contains: search, mode: "insensitive" } },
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
    const totalPages = Math.max(1, Math.ceil(total / pageSize));
    const resolvedPage = Math.min(page, totalPages);
    const records = await this.prisma.platformAuditLog.findMany({
      where,
      orderBy: { createdAt: "desc" },
      skip: (resolvedPage - 1) * pageSize,
      take: pageSize,
      select: {
        id: true,
        action: true,
        entityType: true,
        entityId: true,
        description: true,
        beforeState: true,
        afterState: true,
        metadata: true,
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

    return {
      items: records.map((record) =>
        this.sanitizeAuditRecordForOutlet(record, outletId),
      ),
      pagination: {
        page: resolvedPage,
        pageSize,
        total,
        totalPages,
        hasPreviousPage: resolvedPage > 1,
        hasNextPage: resolvedPage < totalPages,
      },
      filters: {
        search: search || null,
        action: action || null,
      },
      scope: {
        kind: "CURRENT_OUTLET",
        outletId,
      },
    };
  }

  async createAccessRole(
    businessId: string,
    actor: StaffActor,
    outletId: string,
    dto: CreateStaffAccessRoleDto,
  ) {
    this.assertBusiness(businessId);
    this.assertActorBusiness(actor, businessId);
    await this.requireOperationalOutlet(businessId, actor, outletId);

    const profiles = await this.ensureRoleProfiles(businessId);
    const baseRole = this.normalizeRole(dto.baseRole);
    const sourceBaseline =
      profiles.find(
        (profile) =>
          profile.isSystem && profile.baseRole === (baseRole as unknown as UserRole),
      )?.permissions ?? this.permissionsForRole(baseRole);
    const permissions =
      this.sanitizePermissions(dto.permissions) ?? [...sourceBaseline];
    await this.assertActorCanManageRoleBaseline({
      actor,
      businessId,
      outletId,
      baseRole,
      permissions,
    });

    const name = this.normalizeRoleName(dto.name);
    const code = this.roleCodeForName(name);
    const reason = this.requireReason(
      dto.reason,
      "Creating a staff role requires an audit reason",
    );
    const stationProfile = this.normalizeOptionalText(
      dto.stationProfile,
      80,
    ) ?? defaultStationProfileForStaffRole(baseRole);

    const duplicate = await this.prisma.staffAccessRole.findFirst({
      where: {
        businessId,
        OR: [
          { name: { equals: name, mode: "insensitive" } },
          { code },
        ],
      },
      select: { id: true },
    });
    if (duplicate) {
      throw new ConflictException(
        "A staff role with the same name or code already exists.",
      );
    }

    return this.prisma.$transaction(async (tx) => {
      const created = await tx.staffAccessRole.create({
        data: {
          businessId,
          code,
          name,
          description: this.normalizeOptionalText(dto.description, 240),
          baseRole: baseRole as unknown as UserRole,
          permissions,
          stationProfile,
          isSystem: false,
          isActive: true,
          createdByUserId: this.actorId(actor) || null,
          updatedByUserId: this.actorId(actor) || null,
        },
      });

      await this.writeRoleAudit(tx, {
        actor,
        businessId,
        outletId,
        roleId: created.id,
        action: "TENANT_STAFF_ROLE_CREATED",
        description: `Created staff role ${created.name}.`,
        reason,
        beforeState: null,
        afterState: this.serializeRoleState(created),
      });

      return this.projectRoleTemplate(created, 0);
    });
  }

  async updateAccessRole(
    businessId: string,
    actor: StaffActor,
    outletId: string,
    roleId: string,
    dto: UpdateStaffAccessRoleDto,
  ) {
    this.assertBusiness(businessId);
    this.assertActorBusiness(actor, businessId);
    await this.requireOperationalOutlet(businessId, actor, outletId);
    await this.ensureRoleProfiles(businessId);

    const current = await this.getAccessRole(businessId, roleId);
    const assignedCount = await this.prisma.userOutletAccess.count({
      where: { businessId, staffAccessRoleId: current.id },
    });
    const nextBaseRole = dto.baseRole
      ? this.normalizeRole(dto.baseRole)
      : (current.baseRole as unknown as StaffRole);

    if (
      current.isSystem &&
      nextBaseRole !== (current.baseRole as unknown as StaffRole)
    ) {
      throw new BadRequestException(
        "Built-in role archetypes cannot be changed.",
      );
    }
    if (
      !current.isSystem &&
      assignedCount > 0 &&
      nextBaseRole !== (current.baseRole as unknown as StaffRole)
    ) {
      throw new BadRequestException(
        "The operational archetype cannot change while this role is assigned. Create a new role instead.",
      );
    }
    if (current.isSystem && dto.isActive === false) {
      throw new BadRequestException("Built-in staff roles cannot be disabled.");
    }

    if (
      !current.isSystem &&
      dto.isActive === false &&
      current.isActive &&
      assignedCount > 0
    ) {
      throw new ConflictException(
        `This role is still assigned to ${assignedCount} staff outlet assignment${assignedCount === 1 ? "" : "s"}. Reassign those users before deactivating the role.`,
      );
    }

    const permissions =
      dto.permissions !== undefined
        ? this.sanitizePermissions(dto.permissions) ?? []
        : [...current.permissions];
    await this.assertActorCanManageRoleBaseline({
      actor,
      businessId,
      outletId,
      baseRole: nextBaseRole,
      permissions,
    });

    const nextName =
      dto.name !== undefined ? this.normalizeRoleName(dto.name) : current.name;
    if (current.isSystem && nextName !== current.name) {
      throw new BadRequestException(
        "Built-in staff role names are protected. Create a custom role for a different business-facing name.",
      );
    }
    if (nextName !== current.name) {
      const duplicate = await this.prisma.staffAccessRole.findFirst({
        where: {
          businessId,
          name: { equals: nextName, mode: "insensitive" },
          NOT: { id: current.id },
        },
        select: { id: true },
      });
      if (duplicate) {
        throw new ConflictException("A staff role with this name already exists.");
      }
    }

    const reason = this.requireReason(
      dto.reason,
      "Changing a staff role requires an audit reason",
    );

    return this.prisma.$transaction(async (tx) => {
      const updated = await tx.staffAccessRole.update({
        where: { id: current.id },
        data: {
          name: nextName,
          description:
            dto.description !== undefined
              ? this.normalizeOptionalText(dto.description, 240)
              : current.description,
          baseRole: nextBaseRole as unknown as UserRole,
          permissions,
          stationProfile:
            dto.stationProfile !== undefined
              ? this.normalizeOptionalText(dto.stationProfile, 80)
              : current.stationProfile,
          isActive:
            current.isSystem || dto.isActive === undefined
              ? current.isActive
              : dto.isActive,
          updatedByUserId: this.actorId(actor) || null,
        },
      });

      await this.writeRoleAudit(tx, {
        actor,
        businessId,
        outletId,
        roleId: updated.id,
        action: "TENANT_STAFF_ROLE_UPDATED",
        description: `Updated staff role ${updated.name}.`,
        reason,
        beforeState: this.serializeRoleState(current),
        afterState: this.serializeRoleState(updated),
      });

      const outletAssigned = await tx.userOutletAccess.count({
        where: {
          businessId,
          outletId,
          staffAccessRoleId: updated.id,
        },
      });
      return this.projectRoleTemplate(updated, outletAssigned, assignedCount);
    });
  }

  async applyAccessRoleBaseline(
    businessId: string,
    actor: StaffActor,
    outletId: string,
    roleId: string,
    dto: ApplyStaffAccessRoleBaselineDto,
  ) {
    this.assertBusiness(businessId);
    this.assertActorBusiness(actor, businessId);
    await this.requireOperationalOutlet(businessId, actor, outletId);
    await this.ensureRoleProfiles(businessId);

    const role = await this.getAccessRole(businessId, roleId);
    if (!role.isActive) {
      throw new BadRequestException(
        "Reactivate this role before applying its baseline.",
      );
    }
    await this.assertActorCanManageRoleBaseline({
      actor,
      businessId,
      outletId,
      baseRole: role.baseRole as unknown as StaffRole,
      permissions: role.permissions,
    });
    const reason = this.requireReason(
      dto.reason,
      "Applying a role baseline requires an audit reason",
    );
    const mode = dto.mode ?? "PRESERVE_OVERRIDES";

    return this.prisma.$transaction(async (tx) => {
      const assignments = await tx.userOutletAccess.findMany({
        where: {
          businessId,
          outletId,
          staffAccessRoleId: role.id,
        },
        select: {
          id: true,
          userId: true,
          permissions: true,
          roleBaselinePermissions: true,
        },
      });

      let changedAssignments = 0;
      let preservedOverrideAssignments = 0;

      for (const assignment of assignments) {
        const currentEffective = this.sanitizePermissions(assignment.permissions) ?? [];
        const oldBaseline =
          this.sanitizePermissions(assignment.roleBaselinePermissions) ?? [];
        const newBaseline = this.sanitizePermissions(role.permissions) ?? [];

        let nextEffective: string[];
        if (mode === "RESET_TO_BASELINE") {
          nextEffective = [...newBaseline];
        } else {
          const oldBaselineSet = new Set(oldBaseline);
          const currentSet = new Set(currentEffective);
          const removedOverrides = new Set(
            oldBaseline.filter((permission) => !currentSet.has(permission)),
          );
          const addedOverrides = currentEffective.filter(
            (permission) => !oldBaselineSet.has(permission),
          );
          const rebased = new Set(
            newBaseline.filter((permission) => !removedOverrides.has(permission)),
          );
          for (const permission of addedOverrides) {
            rebased.add(permission);
          }
          nextEffective = [...rebased].sort();
          if (addedOverrides.length > 0 || removedOverrides.size > 0) {
            preservedOverrideAssignments += 1;
          }
        }

        const effectiveChanged = !this.sameStringSet(
          currentEffective,
          nextEffective,
        );
        const baselineChanged = !this.sameStringSet(
          oldBaseline,
          newBaseline,
        );

        if (effectiveChanged || baselineChanged) {
          await tx.userOutletAccess.update({
            where: { id: assignment.id },
            data: {
              role: role.baseRole,
              permissions: nextEffective,
              roleBaselinePermissions: newBaseline,
            },
          });
          changedAssignments += 1;
        }
      }

      await this.writeRoleAudit(tx, {
        actor,
        businessId,
        outletId,
        roleId: role.id,
        action:
          mode === "RESET_TO_BASELINE"
            ? "TENANT_STAFF_ROLE_BASELINE_RESET"
            : "TENANT_STAFF_ROLE_BASELINE_REBASED",
        description:
          mode === "RESET_TO_BASELINE"
            ? `Reset ${changedAssignments} current-outlet assignment${changedAssignments === 1 ? "" : "s"} exactly to ${role.name}.`
            : `Rebased ${changedAssignments} current-outlet assignment${changedAssignments === 1 ? "" : "s"} to ${role.name} while preserving per-user overrides.`,
        reason,
        beforeState: null,
        afterState: {
          roleId: role.id,
          roleName: role.name,
          outletId,
          mode,
          matchedAssignments: assignments.length,
          affectedAssignments: changedAssignments,
          preservedOverrideAssignments,
          permissions: [...role.permissions].sort(),
        },
      });

      return {
        role: this.projectRoleTemplate(role, assignments.length),
        affectedAssignments: changedAssignments,
        matchedAssignments: assignments.length,
        preservedOverrideAssignments,
        mode,
        scope: "CURRENT_OUTLET",
        outletId,
      };
    });
  }

  async create(
    businessId: string,
    actor: StaffActor,
    outletId: string,
    dto: CreateStaffDto,
  ) {
    this.assertBusiness(businessId);
    this.assertActorBusiness(actor, businessId);

    const roleProfile = await this.resolveAccessRoleSelection(
      businessId,
      dto.roleProfileId,
      dto.role,
    );
    const role = roleProfile.baseRole as unknown as StaffRole;
    const email = this.normalizeEmail(dto.email);
    const name = this.normalizeName(dto.name);
    const outlet = await this.requireOperationalOutlet(
      businessId,
      actor,
      outletId,
    );
    const permissions = [...roleProfile.permissions];

    await this.assertActorCanManage({
      actor,
      businessId,
      targetUserId: null,
      currentRole: null,
      nextRole: role,
      targetOutletId: outlet?.id ?? null,
      requestedPermissions: permissions,
    });

    this.assertStrongTemporaryPassword(dto.temporaryPassword, email, name);

    const existing = await this.prisma.user.findUnique({
      where: {
        email,
      },
      select: {
        id: true,
      },
    });

    if (existing) {
      throw new ConflictException("Email already exists");
    }

    const hashedPassword = await bcrypt.hash(dto.temporaryPassword, 12);
    const active = dto.isActive ?? true;
    const reason = this.optionalReason(dto.reason) || "Initial staff account creation";

    return this.prisma.$transaction(async (tx) => {
      const created = await tx.user.create({
        data: {
          businessId,
          name,
          email,
          password: hashedPassword,
          role,
          status: active
            ? StaffStatus.PENDING_PASSWORD_CHANGE
            : StaffStatus.SUSPENDED,
          mustChangePassword: true,
          outletAccesses: outlet
            ? {
                create: {
                  businessId,
                  outletId: outlet.id,
                  role,
                  staffAccessRoleId: roleProfile.id,
                  permissions,
                  roleBaselinePermissions: permissions,
                  isPrimary: true,
                  isActive: active,
                },
              }
            : undefined,
        },
        select: {
          id: true,
        },
      });

      const result = await this.getStaffByIdWithClient(
        tx,
        businessId,
        created.id,
      );

      await this.writeAudit(tx, {
        actor,
        businessId,
        action: "TENANT_STAFF_CREATED",
        target: result,
        description: `Created staff account for ${result.name} in the current outlet.`,
        reason,
        beforeState: null,
        afterState: this.serializeStaffState(result),
        metadata: { outletId: outlet.id },
      });

      return this.projectStaffForOutlet(result, outlet.id);
    });
  }

  async multiOutletContext(
    businessId: string,
    actor: StaffActor,
    currentOutletId: string,
  ) {
    this.assertBusiness(businessId);
    this.assertActorBusiness(actor, businessId);
    await this.requireOperationalOutlet(businessId, actor, currentOutletId);
    await this.assertActorCanManageCurrentOutlet(actor, businessId, currentOutletId);

    const [profiles, outlets] = await Promise.all([
      this.ensureRoleProfiles(businessId),
      this.manageableOutletsForActor(businessId, actor),
    ]);
    const activeProfiles = profiles.filter((profile) => profile.isActive);
    const projectedOutlets = await Promise.all(
      outlets.map(async (outlet) => ({
        ...outlet,
        allowedRoleProfileIds: await this.allowedRoleProfileIdsForOutlet(
          businessId,
          actor,
          outlet.id,
          activeProfiles,
        ),
      })),
    );

    return {
      scope: "BUSINESS_MULTI_OUTLET",
      currentOutletId,
      outlets: projectedOutlets,
      roleTemplates: activeProfiles.map((profile) =>
        this.projectRoleTemplate(profile, 0, 0),
      ),
      governance: {
        identityScope: "BUSINESS",
        assignmentScope: "OUTLET",
        accountIsNeverDuplicated: true,
        outletChangesAreIsolated: true,
        removingLastOutletKeepsIdentity: true,
        actorRole: this.actorRole(actor),
        ownerCanManageAllOutlets: this.isOwner(actor),
      },
    };
  }

  async multiOutletBusinessUsers(
    businessId: string,
    actor: StaffActor,
    currentOutletId: string,
    query: Record<string, unknown> = {},
  ) {
    this.assertBusiness(businessId);
    this.assertActorBusiness(actor, businessId);
    await this.requireOperationalOutlet(businessId, actor, currentOutletId);
    await this.assertActorCanManageCurrentOutlet(actor, businessId, currentOutletId);

    const manageableOutlets = await this.manageableOutletsForActor(
      businessId,
      actor,
    );
    const manageableOutletIds = new Set(manageableOutlets.map((outlet) => outlet.id));
    const page = Math.max(1, Math.floor(Number(query.page || 1)) || 1);
    const requestedPageSize = Math.floor(Number(query.pageSize || 25)) || 25;
    const pageSize = Math.min(Math.max(requestedPageSize, 10), 100);
    const search = String(query.search || "").trim().slice(0, 160);
    const actorId = this.actorId(actor);

    const where: Prisma.UserWhereInput = {
      businessId,
      role: { in: [...MANAGED_STAFF_ROLES] },
      ...(search
        ? {
            OR: [
              { name: { contains: search, mode: "insensitive" } },
              { email: { contains: search, mode: "insensitive" } },
            ],
          }
        : {}),
      ...(!this.isOwner(actor)
        ? {
            NOT: [
              { id: actorId },
              { role: StaffRole.MANAGER },
              { outletAccesses: { some: { role: StaffRole.MANAGER } } },
            ],
          }
        : {}),
    };

    const total = await this.prisma.user.count({ where });
    const totalPages = Math.max(1, Math.ceil(total / pageSize));
    const resolvedPage = Math.min(page, totalPages);
    const users = await this.prisma.user.findMany({
      where,
      select: staffUserSelect,
      orderBy: [{ name: "asc" }, { createdAt: "asc" }],
      skip: (resolvedPage - 1) * pageSize,
      take: pageSize,
    });

    return {
      users: users.map((user) => ({
        id: user.id,
        name: user.name,
        email: user.email,
        status: user.status,
        mustChangePassword: user.mustChangePassword,
        outletAccesses: user.outletAccesses
          .filter((access) => this.isOwner(actor) || manageableOutletIds.has(access.outletId))
          .map((access) => ({
            outletId: access.outletId,
            outletName: access.outlet?.name ?? "Outlet",
            outletCode: access.outlet?.code ?? "",
            role: access.role,
            roleProfileId: access.staffAccessRoleId,
            roleName: access.staffAccessRole?.name ?? null,
            isPrimary: access.isPrimary,
            isActive: access.isActive,
          })),
      })),
      pagination: {
        page: resolvedPage,
        pageSize,
        total,
        totalPages,
        hasPreviousPage: resolvedPage > 1,
        hasNextPage: resolvedPage < totalPages,
      },
      filters: { search: search || null },
    };
  }

  async createMultiOutlet(
    businessId: string,
    actor: StaffActor,
    currentOutletId: string,
    dto: CreateMultiOutletStaffDto,
  ) {
    this.assertBusiness(businessId);
    this.assertActorBusiness(actor, businessId);
    await this.requireOperationalOutlet(businessId, actor, currentOutletId);
    await this.assertActorCanManageCurrentOutlet(actor, businessId, currentOutletId);

    const email = this.normalizeEmail(dto.email);
    const name = this.normalizeName(dto.name);
    this.assertStrongTemporaryPassword(dto.temporaryPassword, email, name);
    const reason = this.requireReason(
      dto.reason,
      "Creating a multi-outlet staff account requires an audit reason",
    );
    const existing = await this.prisma.user.findUnique({
      where: { email },
      select: { id: true },
    });
    if (existing) {
      throw new ConflictException(
        "Email already exists. Use Assign existing for an existing business identity.",
      );
    }

    const prepared = await this.prepareOutletAssignments(
      businessId,
      actor,
      dto.assignments,
      null,
      null,
    );
    const primaryOutletId = this.selectPrimaryOutletId(
      prepared.map((item) => item.outlet),
      currentOutletId,
    );
    const primary = prepared.find((item) => item.outlet.id === primaryOutletId) ?? prepared[0];
    const anyActive = prepared.some((item) => item.isActive);
    const hashedPassword = await bcrypt.hash(dto.temporaryPassword, 12);

    return this.prisma.$transaction(async (tx) => {
      const created = await tx.user.create({
        data: {
          businessId,
          name,
          email,
          password: hashedPassword,
          role: primary.role,
          status: anyActive
            ? StaffStatus.PENDING_PASSWORD_CHANGE
            : StaffStatus.SUSPENDED,
          mustChangePassword: true,
          outletAccesses: {
            create: prepared.map((item) => ({
              businessId,
              outletId: item.outlet.id,
              role: item.role,
              staffAccessRoleId: item.roleProfile.id,
              permissions: item.permissions,
              roleBaselinePermissions: item.permissions,
              isPrimary: item.outlet.id === primaryOutletId,
              isActive: item.isActive,
            })),
          },
        },
        select: { id: true },
      });

      const result = await this.getStaffByIdWithClient(tx, businessId, created.id);
      for (const item of prepared) {
        await this.writeAudit(tx, {
          actor,
          businessId,
          action: "TENANT_STAFF_CREATED_MULTI_OUTLET",
          target: result,
          description: `Created ${result.name} and assigned access to ${item.outlet.name}.`,
          reason,
          beforeState: null,
          afterState: this.serializeStaffState(result),
          metadata: {
            outletId: item.outlet.id,
            assignmentScope: "OUTLET",
            businessIdentityCreated: true,
            assignedRole: item.role,
            assignedRoleProfileId: item.roleProfile.id,
          },
        });
      }

      return result;
    });
  }

  async assignExistingMultiOutlet(
    businessId: string,
    actor: StaffActor,
    currentOutletId: string,
    dto: AssignExistingMultiOutletStaffDto,
  ) {
    this.assertBusiness(businessId);
    this.assertActorBusiness(actor, businessId);
    await this.requireOperationalOutlet(businessId, actor, currentOutletId);
    await this.assertActorCanManageCurrentOutlet(actor, businessId, currentOutletId);
    const reason = this.requireReason(
      dto.reason,
      "Assigning a business user to outlets requires an audit reason",
    );
    const current = await this.getStaffById(businessId, dto.userId);
    const existingOutletIds = new Set(current.outletAccesses.map((access) => access.outletId));
    const requestedOutletIds = dto.assignments.map((assignment) => String(assignment.outletId || "").trim());
    const duplicateExisting = requestedOutletIds.find((outletId) => existingOutletIds.has(outletId));
    if (duplicateExisting) {
      throw new ConflictException(
        "One or more selected outlets are already assigned to this business user.",
      );
    }

    const existingManagerAuthority =
      current.role === StaffRole.MANAGER ||
      current.outletAccesses.some((access) => access.role === StaffRole.MANAGER)
        ? StaffRole.MANAGER
        : null;
    const prepared = await this.prepareOutletAssignments(
      businessId,
      actor,
      dto.assignments,
      current.id,
      existingManagerAuthority,
    );

    return this.prisma.$transaction(async (tx) => {
      const existingAccessCount = await tx.userOutletAccess.count({
        where: { businessId, userId: current.id },
      });
      const newPrimaryOutletId =
        existingAccessCount === 0
          ? this.selectPrimaryOutletId(
              prepared.map((item) => item.outlet),
              currentOutletId,
            )
          : null;

      for (const item of prepared) {
        await tx.userOutletAccess.create({
          data: {
            businessId,
            outletId: item.outlet.id,
            userId: current.id,
            role: item.role,
            staffAccessRoleId: item.roleProfile.id,
            permissions: item.permissions,
            roleBaselinePermissions: item.permissions,
            isPrimary: item.outlet.id === newPrimaryOutletId,
            isActive: item.isActive,
          },
        });
      }

      await this.normalizePrimaryOutletAssignment(tx, businessId, current.id);
      await this.reconcileLegacyUserAuthority(tx, businessId, current.id);
      const updated = await this.getStaffByIdWithClient(tx, businessId, current.id);

      for (const item of prepared) {
        await this.writeAudit(tx, {
          actor,
          businessId,
          action: "TENANT_STAFF_OUTLET_ASSIGNED",
          target: updated,
          description: `Assigned ${updated.name} to ${item.outlet.name}.`,
          reason,
          beforeState: this.serializeStaffState(current),
          afterState: this.serializeStaffState(updated),
          metadata: {
            outletId: item.outlet.id,
            assignmentScope: "OUTLET",
            assignedRole: item.role,
            assignedRoleProfileId: item.roleProfile.id,
          },
        });
      }

      return updated;
    });
  }

  async outletAccessContext(
    businessId: string,
    actor: StaffActor,
    currentOutletId: string,
    staffId: string,
  ) {
    this.assertBusiness(businessId);
    this.assertActorBusiness(actor, businessId);
    await this.requireOperationalOutlet(businessId, actor, currentOutletId);
    await this.assertActorCanManageCurrentOutlet(actor, businessId, currentOutletId);
    const staff = await this.getStaffById(businessId, staffId);

    if (!this.isOwner(actor)) {
      if (staff.id === this.actorId(actor)) {
        throw new ForbiddenException("Managers cannot manage their own outlet assignments.");
      }
      if (
        staff.role === StaffRole.MANAGER ||
        staff.outletAccesses.some((access) => access.role === StaffRole.MANAGER)
      ) {
        throw new ForbiddenException("Only the owner can manage manager outlet assignments.");
      }
    }

    const context = await this.multiOutletContext(businessId, actor, currentOutletId);
    const manageableOutletIds = new Set(context.outlets.map((outlet) => outlet.id));
    return {
      ...context,
      staff: {
        id: staff.id,
        name: staff.name,
        email: staff.email,
        status: staff.status,
        mustChangePassword: staff.mustChangePassword,
        outletAccesses: staff.outletAccesses.filter(
          (access) => this.isOwner(actor) || manageableOutletIds.has(access.outletId),
        ),
      },
    };
  }

  async updateOutletAccess(
    businessId: string,
    actor: StaffActor,
    staffId: string,
    outletId: string,
    dto: UpdateStaffOutletAccessDto,
  ) {
    this.assertBusiness(businessId);
    this.assertActorBusiness(actor, businessId);
    const outlet = await this.requireOperationalOutlet(businessId, actor, outletId);
    const current = await this.getStaffById(businessId, staffId);
    const currentAccess = current.outletAccesses.find((access) => access.outletId === outlet.id);
    if (!currentAccess) {
      throw new NotFoundException("Staff user is not assigned to this outlet.");
    }
    const currentRole = this.normalizeRole((currentAccess.role || current.role) as StaffRole);
    const currentRoleProfile = currentAccess.staffAccessRoleId
      ? await this.getAccessRole(businessId, currentAccess.staffAccessRoleId)
      : await this.resolveAccessRoleSelection(businessId, undefined, currentRole);
    const nextRoleProfile = dto.roleProfileId
      ? await this.resolveAccessRoleSelection(
          businessId,
          dto.roleProfileId,
          dto.role ?? currentRole,
        )
      : dto.role
        ? await this.resolveAccessRoleSelection(businessId, undefined, dto.role)
        : currentRoleProfile;
    const nextRole = nextRoleProfile.baseRole as unknown as StaffRole;
    const roleChanged =
      nextRole !== currentRole || nextRoleProfile.id !== currentRoleProfile.id;
    const nextActive = dto.isActive ?? currentAccess.isActive;
    const requestedPermissions = roleChanged
      ? [...nextRoleProfile.permissions]
      : [...currentAccess.permissions];
    const reason = this.requireReason(
      dto.reason,
      "Changing outlet access requires an audit reason",
    );

    await this.assertActorCanManage({
      actor,
      businessId,
      targetUserId: current.id,
      currentRole: this.governanceRoleForTarget(current, currentRole),
      nextRole,
      targetOutletId: outlet.id,
      requestedPermissions: roleChanged ? requestedPermissions : undefined,
    });

    return this.prisma.$transaction(async (tx) => {
      await tx.userOutletAccess.update({
        where: {
          userId_outletId: { userId: current.id, outletId: outlet.id },
        },
        data: {
          role: nextRole,
          staffAccessRoleId: nextRoleProfile.id,
          permissions: requestedPermissions,
          roleBaselinePermissions: roleChanged
            ? [...nextRoleProfile.permissions]
            : currentAccess.roleBaselinePermissions,
          isActive: nextActive,
        },
      });
      await this.normalizePrimaryOutletAssignment(tx, businessId, current.id);
      await this.reconcileLegacyUserAuthority(tx, businessId, current.id);
      const updated = await this.getStaffByIdWithClient(tx, businessId, current.id);

      await this.writeAudit(tx, {
        actor,
        businessId,
        action: nextActive === currentAccess.isActive
          ? "TENANT_STAFF_OUTLET_ACCESS_UPDATED"
          : nextActive
            ? "TENANT_STAFF_OUTLET_ACCESS_REACTIVATED"
            : "TENANT_STAFF_OUTLET_ACCESS_SUSPENDED",
        target: updated,
        description: `Updated ${updated.name}'s outlet access for ${outlet.name}.`,
        reason,
        beforeState: this.serializeStaffState(current),
        afterState: this.serializeStaffState(updated),
        metadata: {
          outletId: outlet.id,
          assignmentScope: "OUTLET",
          assignedRole: nextRole,
          assignedRoleProfileId: nextRoleProfile.id,
        },
      });

      return updated;
    });
  }

  async removeOutletAccess(
    businessId: string,
    actor: StaffActor,
    staffId: string,
    outletId: string,
    dto: RemoveStaffOutletAccessDto,
  ) {
    this.assertBusiness(businessId);
    this.assertActorBusiness(actor, businessId);
    const outlet = await this.requireOperationalOutlet(businessId, actor, outletId);
    const current = await this.getStaffById(businessId, staffId);
    const currentAccess = current.outletAccesses.find((access) => access.outletId === outlet.id);
    if (!currentAccess) {
      throw new NotFoundException("Staff user is not assigned to this outlet.");
    }
    const currentRole = this.normalizeRole((currentAccess.role || current.role) as StaffRole);
    const reason = this.requireReason(
      dto.reason,
      "Removing outlet access requires an audit reason",
    );
    await this.assertActorCanManage({
      actor,
      businessId,
      targetUserId: current.id,
      currentRole: this.governanceRoleForTarget(current, currentRole),
      nextRole: currentRole,
      targetOutletId: outlet.id,
    });

    return this.prisma.$transaction(async (tx) => {
      await tx.userOutletAccess.delete({
        where: {
          userId_outletId: { userId: current.id, outletId: outlet.id },
        },
      });
      await this.normalizePrimaryOutletAssignment(tx, businessId, current.id);
      await this.reconcileLegacyUserAuthority(tx, businessId, current.id);
      const updated = await this.getStaffByIdWithClient(tx, businessId, current.id);

      await this.writeAudit(tx, {
        actor,
        businessId,
        action: "TENANT_STAFF_OUTLET_ACCESS_REMOVED",
        target: updated,
        description: `Removed ${updated.name}'s access from ${outlet.name}.`,
        reason,
        beforeState: this.serializeStaffState(current),
        afterState: this.serializeStaffState(updated),
        metadata: {
          outletId: outlet.id,
          assignmentScope: "OUTLET",
          hardDeletePerformed: false,
          outletAssignmentRemoved: true,
        },
      });

      return updated;
    });
  }

  async availableBusinessUsers(
    businessId: string,
    actor: StaffActor,
    outletId: string,
    query: Record<string, unknown> = {},
  ) {
    this.assertBusiness(businessId);
    this.assertActorBusiness(actor, businessId);
    await this.requireOperationalOutlet(businessId, actor, outletId);
    await this.assertActorCanManageCurrentOutlet(actor, businessId, outletId);

    const page = Math.max(1, Math.floor(Number(query.page || 1)) || 1);
    const requestedPageSize = Math.floor(Number(query.pageSize || 25)) || 25;
    const pageSize = Math.min(Math.max(requestedPageSize, 10), 100);
    const search = String(query.search || "").trim().slice(0, 160);

    const where: Prisma.UserWhereInput = {
      businessId,
      role: { in: [...MANAGED_STAFF_ROLES] },
      outletAccesses: { none: { outletId } },
      ...(search
        ? {
            OR: [
              { name: { contains: search, mode: "insensitive" } },
              { email: { contains: search, mode: "insensitive" } },
            ],
          }
        : {}),
      ...(!this.isOwner(actor)
        ? {
            NOT: [
              { role: StaffRole.MANAGER },
              { outletAccesses: { some: { role: StaffRole.MANAGER } } },
            ],
          }
        : {}),
    };

    const total = await this.prisma.user.count({ where });
    const totalPages = Math.max(1, Math.ceil(total / pageSize));
    const resolvedPage = Math.min(page, totalPages);
    const users = await this.prisma.user.findMany({
      where,
      select: {
        id: true,
        name: true,
        email: true,
      },
      orderBy: [{ name: "asc" }, { createdAt: "asc" }],
      skip: (resolvedPage - 1) * pageSize,
      take: pageSize,
    });

    return {
      outletId,
      users,
      pagination: {
        page: resolvedPage,
        pageSize,
        total,
        totalPages,
        hasPreviousPage: resolvedPage > 1,
        hasNextPage: resolvedPage < totalPages,
      },
      filters: { search: search || null },
    };
  }

  async assignExisting(
    businessId: string,
    actor: StaffActor,
    outletId: string,
    dto: AssignExistingStaffDto,
  ) {
    this.assertBusiness(businessId);
    this.assertActorBusiness(actor, businessId);
    const outlet = await this.requireOperationalOutlet(businessId, actor, outletId);
    const roleProfile = await this.resolveAccessRoleSelection(
      businessId,
      dto.roleProfileId,
      dto.role,
    );
    const role = roleProfile.baseRole as unknown as StaffRole;
    const permissions = [...roleProfile.permissions];
    const reason = this.requireReason(
      dto.reason,
      "Assigning an existing business user to an outlet requires a reason",
    );

    const current = await this.getStaffById(businessId, dto.userId);
    if (current.outletAccesses.some((access) => access.outletId === outlet.id)) {
      throw new ConflictException(
        "This business user is already assigned to the current outlet.",
      );
    }

    const existingManagerAuthority =
      current.role === StaffRole.MANAGER ||
      current.outletAccesses.some((access) => access.role === StaffRole.MANAGER)
        ? StaffRole.MANAGER
        : null;

    await this.assertActorCanManage({
      actor,
      businessId,
      targetUserId: current.id,
      currentRole: existingManagerAuthority,
      nextRole: role,
      targetOutletId: outlet.id,
      requestedPermissions: permissions,
    });

    const active = dto.isActive ?? true;

    return this.prisma.$transaction(async (tx) => {
      const existingAccessCount = await tx.userOutletAccess.count({
        where: {
          businessId,
          userId: current.id,
        },
      });

      await tx.userOutletAccess.create({
        data: {
          businessId,
          outletId: outlet.id,
          userId: current.id,
          role,
          staffAccessRoleId: roleProfile.id,
          permissions,
          roleBaselinePermissions: permissions,
          isPrimary: existingAccessCount === 0,
          isActive: active,
        },
      });

      await this.reconcileLegacyUserAuthority(tx, businessId, current.id);

      const updated = await this.getStaffByIdWithClient(
        tx,
        businessId,
        current.id,
      );
      const scoped = this.projectStaffForOutlet(updated, outlet.id);

      await this.writeAudit(tx, {
        actor,
        businessId,
        action: "TENANT_STAFF_OUTLET_ASSIGNED",
        target: scoped,
        description: `Assigned ${updated.name} to the current outlet.`,
        reason,
        beforeState: {
          id: current.id,
          name: current.name,
          email: current.email,
          assignedToCurrentOutlet: false,
        },
        afterState: this.serializeStaffState(scoped),
        metadata: {
          outletId: outlet.id,
          assignedRole: role,
          assignedRoleProfileId: roleProfile.id,
          assignedRoleName: roleProfile.name,
        },
      });

      return scoped;
    });
  }

  async update(
    businessId: string,
    actor: StaffActor,
    outletId: string,
    staffId: string,
    dto: UpdateStaffDto,
  ) {
    this.assertBusiness(businessId);
    this.assertActorBusiness(actor, businessId);
    await this.requireOperationalOutlet(businessId, actor, outletId);

    const current = await this.getStaffById(businessId, staffId);
    const currentAccess = current.outletAccesses.find(
      (access) => access.outletId === outletId,
    );
    if (!currentAccess) {
      throw new NotFoundException(
        "Staff user is not assigned to the current outlet.",
      );
    }

    const before = this.projectStaffForOutlet(current, outletId);
    const currentRole = this.normalizeRole(before.role as StaffRole);
    const currentRoleProfile = currentAccess.staffAccessRoleId
      ? await this.getAccessRole(businessId, currentAccess.staffAccessRoleId)
      : await this.resolveAccessRoleSelection(
          businessId,
          undefined,
          currentRole,
        );
    const nextRoleProfile = dto.roleProfileId
      ? await this.resolveAccessRoleSelection(
          businessId,
          dto.roleProfileId,
          dto.role ?? currentRole,
        )
      : dto.role
        ? await this.resolveAccessRoleSelection(
            businessId,
            undefined,
            dto.role,
          )
        : currentRoleProfile;
    const nextRole = nextRoleProfile.baseRole as unknown as StaffRole;
    const roleChanged =
      nextRole !== currentRole || nextRoleProfile.id !== currentRoleProfile.id;
    const requestedPermissions = roleChanged
      ? [...nextRoleProfile.permissions]
      : currentAccess.permissions;
    const nextRoleBaselinePermissions = roleChanged
      ? [...nextRoleProfile.permissions]
      : currentAccess.roleBaselinePermissions;
    const normalizedStatus =
      dto.status === undefined
        ? undefined
        : this.normalizeRequestedStatus(dto.status, current.mustChangePassword);
    const nextAccessActive =
      dto.isActive !== undefined
        ? dto.isActive
        : normalizedStatus !== undefined
          ? normalizedStatus !== StaffStatus.SUSPENDED
          : currentAccess.isActive;
    const permissionChanged = !this.sameStringSet(
      currentAccess.permissions,
      requestedPermissions,
    );
    const statusChanged = nextAccessActive !== currentAccess.isActive;

    await this.assertActorCanManage({
      actor,
      businessId,
      targetUserId: staffId,
      currentRole: this.governanceRoleForTarget(current, currentRole),
      nextRole,
      targetOutletId: outletId,
      requestedPermissions: roleChanged ? requestedPermissions : undefined,
    });

    if (dto.name !== undefined || dto.email !== undefined) {
      await this.assertActorCanManageBusinessWideIdentity(
        actor,
        businessId,
        current,
      );
    }

    const sensitiveChange = Boolean(
      roleChanged || statusChanged || permissionChanged,
    );
    const reason = sensitiveChange
      ? this.requireReason(dto.reason, "Access changes require a reason")
      : this.optionalReason(dto.reason);

    return this.prisma.$transaction(async (tx) => {
      const data: Prisma.UserUpdateInput = {};

      if (dto.name !== undefined) {
        data.name = this.normalizeName(dto.name);
      }

      if (dto.email !== undefined) {
        const email = this.normalizeEmail(dto.email);
        const existing = await tx.user.findFirst({
          where: {
            email,
            NOT: {
              id: staffId,
            },
          },
          select: {
            id: true,
          },
        });

        if (existing) {
          throw new ConflictException("Email already exists");
        }

        data.email = email;
      }

      if (Object.keys(data).length > 0) {
        await tx.user.update({
          where: {
            id: staffId,
          },
          data,
        });
      }

      if (roleChanged || permissionChanged || statusChanged) {
        await tx.userOutletAccess.update({
          where: {
            userId_outletId: {
              userId: staffId,
              outletId,
            },
          },
          data: {
            role: nextRole,
            staffAccessRoleId: nextRoleProfile.id,
            permissions: requestedPermissions,
            roleBaselinePermissions: nextRoleBaselinePermissions,
            isActive: nextAccessActive,
          },
        });
      }

      await this.reconcileLegacyUserAuthority(tx, businessId, staffId);

      const updated = await this.getStaffByIdWithClient(
        tx,
        businessId,
        staffId,
      );
      const after = this.projectStaffForOutlet(updated, outletId);
      const action = this.resolveUpdateAuditAction(
        before,
        after,
        permissionChanged,
      );

      await this.writeAudit(tx, {
        actor,
        businessId,
        action,
        target: updated,
        description: this.updateDescription(action, updated.name),
        reason,
        beforeState: this.serializeStaffState(before),
        afterState: this.serializeStaffState(after),
        metadata: { outletId },
      });

      return after;
    });
  }

  async updatePermissions(
    businessId: string,
    actor: StaffActor,
    outletId: string,
    staffId: string,
    dto: UpdateStaffPermissionsDto,
  ) {
    this.assertBusiness(businessId);
    this.assertActorBusiness(actor, businessId);
    await this.requireOperationalOutlet(businessId, actor, outletId);

    const current = await this.getStaffById(businessId, staffId);
    const currentAccess = current.outletAccesses.find(
      (access) => access.outletId === outletId,
    );
    if (!currentAccess) {
      throw new NotFoundException(
        "Staff user is not assigned to the current outlet.",
      );
    }

    const before = this.projectStaffForOutlet(current, outletId);
    const currentRole = this.normalizeRole(before.role as StaffRole);
    const requestedPermissions = this.sanitizePermissions(dto.permissions) ?? [];

    await this.assertActorCanManage({
      actor,
      businessId,
      targetUserId: staffId,
      currentRole: this.governanceRoleForTarget(current, currentRole),
      nextRole: currentRole,
      targetOutletId: outletId,
      requestedPermissions,
      requiredActorPermission: "settings.permissions.manage",
    });

    const reason = this.requireReason(
      dto.reason,
      "Permission overrides require an audit reason",
    );

    if (this.sameStringSet(currentAccess.permissions, requestedPermissions)) {
      return before;
    }

    return this.prisma.$transaction(async (tx) => {
      await tx.userOutletAccess.update({
        where: {
          userId_outletId: {
            userId: staffId,
            outletId,
          },
        },
        data: {
          permissions: requestedPermissions,
        },
      });

      const updated = await this.getStaffByIdWithClient(
        tx,
        businessId,
        staffId,
      );
      const after = this.projectStaffForOutlet(updated, outletId);

      await this.writeAudit(tx, {
        actor,
        businessId,
        action: "TENANT_STAFF_ACCESS_UPDATED",
        target: updated,
        description: `Updated effective permissions for ${updated.name} in the current outlet.`,
        reason,
        beforeState: this.serializeStaffState(before),
        afterState: this.serializeStaffState(after),
        metadata: {
          outletId,
          authority: "settings.permissions.manage",
          roleBaselinePreserved: true,
        },
      });

      return after;
    });
  }

  async resetPassword(
    businessId: string,
    actor: StaffActor,
    outletId: string,
    staffId: string,
    dto: ResetStaffPasswordDto,
  ) {
    this.assertBusiness(businessId);
    this.assertActorBusiness(actor, businessId);
    await this.requireOperationalOutlet(businessId, actor, outletId);

    const current = await this.getStaffById(businessId, staffId);
    const currentAccess = current.outletAccesses.find(
      (access) => access.outletId === outletId,
    );
    if (!currentAccess) {
      throw new NotFoundException(
        "Staff user is not assigned to the current outlet.",
      );
    }
    const before = this.projectStaffForOutlet(current, outletId);

    await this.assertActorCanManage({
      actor,
      businessId,
      targetUserId: staffId,
      currentRole: this.governanceRoleForTarget(current, before.role),
      nextRole: this.normalizeRole(before.role as StaffRole),
      targetOutletId: outletId,
    });
    await this.assertActorCanManageBusinessWideIdentity(
      actor,
      businessId,
      current,
    );

    const reason = this.requireReason(
      dto.reason,
      "Credential reset requires a reason",
    );
    this.assertStrongTemporaryPassword(
      dto.temporaryPassword,
      current.email,
      current.name,
    );
    const hashedPassword = await bcrypt.hash(dto.temporaryPassword, 12);

    return this.prisma.$transaction(async (tx) => {
      const hasActiveOutlet = current.outletAccesses.some(
        (access) => access.isActive,
      );
      await tx.user.update({
        where: {
          id: staffId,
        },
        data: {
          password: hashedPassword,
          status: hasActiveOutlet
            ? StaffStatus.PENDING_PASSWORD_CHANGE
            : StaffStatus.SUSPENDED,
          mustChangePassword: true,
        },
      });

      const updated = await this.getStaffByIdWithClient(
        tx,
        businessId,
        staffId,
      );
      const after = this.projectStaffForOutlet(updated, outletId);

      await this.writeAudit(tx, {
        actor,
        businessId,
        action: "TENANT_STAFF_CREDENTIAL_RESET",
        target: updated,
        description: `Reset temporary credentials for ${updated.name}.`,
        reason,
        beforeState: {
          status: before.status,
          mustChangePassword: before.mustChangePassword,
        },
        afterState: {
          status: after.status,
          mustChangePassword: after.mustChangePassword,
        },
        metadata: {
          outletId,
          suspendedOutletPreserved: !currentAccess.isActive,
          secretMaterialLogged: false,
        },
      });

      return after;
    });
  }

  private async buildPermissionCatalog(
    businessId: string,
    actor: StaffActor,
    outletId: string,
  ) {
    const owner = this.isOwner(actor);
    const profiles = await this.ensureRoleProfiles(businessId);
    const [assignedCounts, assignedCountsBusinessWide] = await Promise.all([
      this.prisma.userOutletAccess.groupBy({
        by: ["staffAccessRoleId"],
        where: {
          businessId,
          outletId,
          staffAccessRoleId: { not: null },
        },
        _count: { _all: true },
      }),
      this.prisma.userOutletAccess.groupBy({
        by: ["staffAccessRoleId"],
        where: {
          businessId,
          staffAccessRoleId: { not: null },
        },
        _count: { _all: true },
      }),
    ]);
    const countByRoleId = new Map<string, number>(
      assignedCounts
        .filter((entry) => entry.staffAccessRoleId)
        .map((entry) => [entry.staffAccessRoleId as string, Number(entry._count._all)] as [string, number]),
    );
    const businessCountByRoleId = new Map<string, number>(
      assignedCountsBusinessWide
        .filter((entry) => entry.staffAccessRoleId)
        .map((entry) => [entry.staffAccessRoleId as string, Number(entry._count._all)] as [string, number]),
    );

    if (owner) {
      return {
        roles: [...MANAGED_STAFF_ROLES],
        roleTemplates: profiles.map((profile) =>
          this.projectRoleTemplate(
            profile,
            countByRoleId.get(profile.id) ?? 0,
            businessCountByRoleId.get(profile.id) ?? 0,
          ),
        ),
        permissionGroups: PERMISSION_GROUPS,
        permissionPresets: PERMISSION_PRESETS,
      };
    }

    const actorPermissions = await this.staffPermissionService.getEffectivePermissions(
      actor,
      businessId,
      outletId,
    );
    const cannotDelegate = new Set([
      "settings.staff.manage",
      "settings.roles.manage",
      "settings.permissions.manage",
      "*",
    ]);
    const canAssign = (permission: string) =>
      !cannotDelegate.has(permission) &&
      hasPermission(actorPermissions, permission);
    const visibleProfiles = profiles.filter(
      (profile) =>
        profile.baseRole !== UserRole.MANAGER &&
        profile.permissions.every(canAssign),
    );

    return {
      roles: MANAGED_STAFF_ROLES.filter((role) => role !== StaffRole.MANAGER),
      roleTemplates: visibleProfiles.map((profile) =>
        this.projectRoleTemplate(
          profile,
          countByRoleId.get(profile.id) ?? 0,
          businessCountByRoleId.get(profile.id) ?? 0,
        ),
      ),
      permissionGroups: PERMISSION_GROUPS.map((group) => ({
        ...group,
        permissions: group.permissions.filter((permission) =>
          canAssign(permission.key),
        ),
      })).filter((group) => group.permissions.length > 0),
      permissionPresets: PERMISSION_PRESETS.filter((preset) =>
        preset.permissions.every(canAssign),
      ),
    };
  }

  private async assertActorCanManage(input: {
    actor: StaffActor;
    businessId: string;
    targetUserId: string | null;
    currentRole: string | null;
    nextRole: StaffRole;
    targetOutletId: string | null;
    requestedPermissions?: string[];
    requiredActorPermission?: string;
  }) {
    this.assertActorBusiness(input.actor, input.businessId);

    if (this.isOwner(input.actor)) {
      return;
    }

    if (!input.targetOutletId || !this.isManagerAtOutlet(input.actor, input.targetOutletId)) {
      throw new ForbiddenException(
        "Only the owner or an authorized manager for the current outlet can manage staff access.",
      );
    }

    if (
      input.targetUserId &&
      input.targetUserId === this.actorId(input.actor)
    ) {
      throw new ForbiddenException(
        "Managers cannot change their own role, status, outlet, or permissions.",
      );
    }

    if (
      input.currentRole === StaffRole.MANAGER ||
      input.nextRole === StaffRole.MANAGER
    ) {
      throw new ForbiddenException(
        "Only the owner can create or manage manager accounts.",
      );
    }

    this.assertManagerOutletAccess(input.actor, input.targetOutletId);

    const effectivePermissions =
      await this.staffPermissionService.getEffectivePermissions(
        input.actor,
        input.businessId,
        input.targetOutletId,
      );
    const requiredActorPermission =
      input.requiredActorPermission ?? "settings.staff.manage";
    if (!hasPermission(effectivePermissions, requiredActorPermission)) {
      throw new ForbiddenException(
        `Permission required in the target outlet: ${requiredActorPermission}`,
      );
    }

    if (input.requestedPermissions) {
      const forbidden = input.requestedPermissions.filter(
        (permission) =>
          permission === "*" ||
          permission === "settings.staff.manage" ||
          permission === "settings.roles.manage" ||
          permission === "settings.permissions.manage" ||
          !hasPermission(effectivePermissions, permission),
      );

      if (forbidden.length) {
        throw new ForbiddenException(
          "Managers cannot grant permissions above their own authority.",
        );
      }
    }
  }

  private async assertActorCanManageRoleBaseline(input: {
    actor: StaffActor;
    businessId: string;
    outletId: string;
    baseRole: StaffRole;
    permissions: string[];
  }) {
    this.assertActorBusiness(input.actor, input.businessId);
    if (this.isOwner(input.actor)) {
      return;
    }
    if (!this.isManagerAtOutlet(input.actor, input.outletId)) {
      throw new ForbiddenException(
        "Only the owner or an authorized manager can manage role baselines.",
      );
    }
    this.assertManagerOutletAccess(input.actor, input.outletId);
    if (input.baseRole === StaffRole.MANAGER) {
      throw new ForbiddenException(
        "Only the owner can create or manage manager-derived roles.",
      );
    }
    const effectivePermissions =
      await this.staffPermissionService.getEffectivePermissions(
        input.actor,
        input.businessId,
        input.outletId,
      );
    const forbidden = input.permissions.filter(
      (permission) =>
        permission === "*" ||
        permission === "settings.staff.manage" ||
        permission === "settings.roles.manage" ||
        permission === "settings.permissions.manage" ||
        !hasPermission(effectivePermissions, permission),
    );
    if (forbidden.length) {
      throw new ForbiddenException(
        "This role contains permissions above the manager's delegable authority.",
      );
    }
  }

  private async ensureRoleProfiles(
    businessId: string,
    database: StaffDatabase = this.prisma,
  ): Promise<StaffAccessRoleRecord[]> {
    for (const template of getRoleTemplates()) {
      await database.staffAccessRole.upsert({
        where: {
          businessId_code: {
            businessId,
            code: template.role,
          },
        },
        update: {},
        create: {
          businessId,
          code: template.role,
          name: template.label,
          description: template.description,
          baseRole: template.role as unknown as UserRole,
          permissions: [...template.permissions],
          stationProfile: template.stationProfile,
          isSystem: true,
          isActive: true,
        },
      });
    }

    const profiles = await database.staffAccessRole.findMany({
      where: { businessId },
      orderBy: [
        { isSystem: "desc" },
        { createdAt: "asc" },
        { name: "asc" },
      ],
    });

    for (const profile of profiles.filter((item) => item.isSystem)) {
      await database.userOutletAccess.updateMany({
        where: {
          businessId,
          staffAccessRoleId: null,
          role: profile.baseRole,
        },
        data: {
          staffAccessRoleId: profile.id,
        },
      });
    }

    return profiles as StaffAccessRoleRecord[];
  }

  private async getAccessRole(
    businessId: string,
    roleId: string,
    database: StaffDatabase = this.prisma,
  ): Promise<StaffAccessRoleRecord> {
    const role = await database.staffAccessRole.findFirst({
      where: {
        id: String(roleId || "").trim(),
        businessId,
      },
    });
    if (!role) {
      throw new NotFoundException("Staff role not found");
    }
    return role as StaffAccessRoleRecord;
  }

  private async resolveAccessRoleSelection(
    businessId: string,
    roleProfileId: string | undefined,
    fallbackRole: StaffRole,
  ): Promise<StaffAccessRoleRecord> {
    const profiles = await this.ensureRoleProfiles(businessId);
    const selectedId = String(roleProfileId || "").trim();
    const selected = selectedId
      ? profiles.find((profile) => profile.id === selectedId)
      : profiles.find(
          (profile) =>
            profile.isSystem &&
            profile.baseRole === (fallbackRole as unknown as UserRole),
        );
    if (!selected) {
      throw new BadRequestException("Selected staff role was not found.");
    }
    if (!selected.isActive) {
      throw new BadRequestException(
        "Selected staff role is inactive. Reactivate it before assignment.",
      );
    }
    return selected;
  }

  private projectRoleTemplate(
    role: StaffAccessRoleRecord,
    assignedStaff: number,
    assignedStaffBusinessWide = assignedStaff,
  ) {
    return {
      id: role.id,
      code: role.code,
      role: role.baseRole as unknown as StaffRole,
      baseRole: role.baseRole as unknown as StaffRole,
      label: role.name,
      description: role.description ?? "",
      permissions: [...role.permissions],
      stationProfile: role.stationProfile,
      isSystem: role.isSystem,
      isActive: role.isActive,
      assignedStaff,
      assignedStaffBusinessWide,
      updatedAt: role.updatedAt,
    };
  }

  private serializeRoleState(role: StaffAccessRoleRecord) {
    return {
      id: role.id,
      code: role.code,
      name: role.name,
      description: role.description,
      baseRole: role.baseRole,
      permissions: [...role.permissions].sort(),
      stationProfile: role.stationProfile,
      isSystem: role.isSystem,
      isActive: role.isActive,
    };
  }

  private normalizeRoleName(value: string) {
    const name = String(value || "").trim().replace(/\s+/g, " ");
    if (name.length < 2 || name.length > 80) {
      throw new BadRequestException("Role name must be between 2 and 80 characters.");
    }
    return name;
  }

  private roleCodeForName(value: string) {
    const code = this.normalizeRoleName(value)
      .normalize("NFKD")
      .replace(/[^a-zA-Z0-9]+/g, "_")
      .replace(/^_+|_+$/g, "")
      .toUpperCase()
      .slice(0, 60);
    if (!code) {
      throw new BadRequestException("Role name must contain letters or numbers.");
    }
    return code;
  }

  private normalizeOptionalText(
    value: string | null | undefined,
    maxLength: number,
  ) {
    if (value === undefined || value === null) return null;
    const normalized = String(value).trim().replace(/\s+/g, " ");
    if (!normalized) return null;
    if (normalized.length > maxLength) {
      throw new BadRequestException(`Value must not exceed ${maxLength} characters.`);
    }
    return normalized;
  }

  private assertManagerOutletAccess(actor: StaffActor, outletId: string) {
    const allowed = (actor.outletAccesses ?? []).some(
      (access) =>
        access.isActive !== false &&
        String(access.outletId || "") === outletId,
    );

    if (!allowed) {
      throw new ForbiddenException(
        "Managers can assign staff only to outlets they actively manage.",
      );
    }
  }

  private async manageableOutletsForActor(
    businessId: string,
    actor: StaffActor,
  ) {
    const outlets = await this.prisma.outlet.findMany({
      where: {
        businessId,
        status: { not: OutletStatus.ARCHIVED },
      },
      select: {
        id: true,
        name: true,
        code: true,
        status: true,
        isDefault: true,
        sortOrder: true,
      },
      orderBy: [
        { isDefault: "desc" },
        { sortOrder: "asc" },
        { createdAt: "asc" },
      ],
    });
    if (this.isOwner(actor)) return outlets;

    const canManage = await Promise.all(
      outlets.map(async (outlet) => {
        if (!this.isManagerAtOutlet(actor, outlet.id)) return false;
        const effectivePermissions =
          await this.staffPermissionService.getEffectivePermissions(
            actor,
            businessId,
            outlet.id,
          );
        return hasPermission(effectivePermissions, "settings.staff.manage");
      }),
    );

    return outlets.filter((_, index) => canManage[index]);
  }

  private async allowedRoleProfileIdsForOutlet(
    businessId: string,
    actor: StaffActor,
    outletId: string,
    profiles: StaffAccessRoleRecord[],
  ) {
    if (this.isOwner(actor)) {
      return profiles.filter((profile) => profile.isActive).map((profile) => profile.id);
    }
    if (!this.isManagerAtOutlet(actor, outletId)) return [];
    const effectivePermissions =
      await this.staffPermissionService.getEffectivePermissions(
        actor,
        businessId,
        outletId,
      );
    if (!hasPermission(effectivePermissions, "settings.staff.manage")) {
      return [];
    }
    const cannotDelegate = new Set([
      "*",
      "settings.staff.manage",
      "settings.roles.manage",
      "settings.permissions.manage",
    ]);
    return profiles
      .filter(
        (profile) =>
          profile.isActive &&
          profile.baseRole !== UserRole.MANAGER &&
          profile.permissions.every(
            (permission) =>
              !cannotDelegate.has(permission) &&
              hasPermission(effectivePermissions, permission),
          ),
      )
      .map((profile) => profile.id);
  }

  private async prepareOutletAssignments(
    businessId: string,
    actor: StaffActor,
    assignments: StaffOutletAssignmentInputDto[],
    targetUserId: string | null,
    currentRole: string | null,
  ) {
    if (!assignments.length) {
      throw new BadRequestException("Select at least one outlet assignment.");
    }
    const normalizedIds = assignments.map((assignment) =>
      String(assignment.outletId || "").trim(),
    );
    if (normalizedIds.some((outletId) => !outletId)) {
      throw new BadRequestException("Every outlet assignment requires an outlet.");
    }
    if (new Set(normalizedIds).size !== normalizedIds.length) {
      throw new BadRequestException("The same outlet cannot be assigned more than once.");
    }

    const manageableOutlets = await this.manageableOutletsForActor(businessId, actor);
    const outletMap = new Map(manageableOutlets.map((outlet) => [outlet.id, outlet]));
    const prepared = [] as Array<{
      outlet: (typeof manageableOutlets)[number];
      roleProfile: StaffAccessRoleRecord;
      role: StaffRole;
      permissions: string[];
      isActive: boolean;
    }>;

    for (const assignment of assignments) {
      const outletId = String(assignment.outletId || "").trim();
      const outlet = outletMap.get(outletId);
      if (!outlet) {
        throw new ForbiddenException(
          "One or more selected outlets are outside your staff-management authority.",
        );
      }
      const roleProfile = await this.resolveAccessRoleSelection(
        businessId,
        assignment.roleProfileId,
        assignment.role,
      );
      const role = roleProfile.baseRole as unknown as StaffRole;
      const permissions = [...roleProfile.permissions];
      await this.assertActorCanManage({
        actor,
        businessId,
        targetUserId,
        currentRole,
        nextRole: role,
        targetOutletId: outlet.id,
        requestedPermissions: permissions,
      });
      prepared.push({
        outlet,
        roleProfile,
        role,
        permissions,
        isActive: assignment.isActive ?? true,
      });
    }
    return prepared;
  }

  private selectPrimaryOutletId(
    outlets: Array<{ id: string; isDefault: boolean }>,
    currentOutletId: string,
  ) {
    return (
      outlets.find((outlet) => outlet.id === currentOutletId)?.id ??
      outlets.find((outlet) => outlet.isDefault)?.id ??
      outlets[0]?.id ??
      ""
    );
  }

  private async normalizePrimaryOutletAssignment(
    tx: Prisma.TransactionClient,
    businessId: string,
    userId: string,
  ) {
    const accesses = await tx.userOutletAccess.findMany({
      where: { businessId, userId },
      select: { id: true, outletId: true, isPrimary: true, isActive: true, createdAt: true },
      orderBy: [{ isPrimary: "desc" }, { createdAt: "asc" }],
    });
    if (!accesses.length) return;
    const activePrimary = accesses.find((access) => access.isPrimary && access.isActive);
    const preferred =
      activePrimary ??
      accesses.find((access) => access.isActive) ??
      accesses.find((access) => access.isPrimary) ??
      accesses[0];
    if (preferred.isPrimary && accesses.filter((access) => access.isPrimary).length === 1) {
      return;
    }
    await tx.userOutletAccess.updateMany({
      where: { businessId, userId, isPrimary: true },
      data: { isPrimary: false },
    });
    await tx.userOutletAccess.update({
      where: { id: preferred.id },
      data: { isPrimary: true },
    });
  }

  private async getStaffById(
    businessId: string,
    staffId: string,
  ): Promise<StaffUserWithOutletAccess> {
    return this.getStaffByIdWithClient(this.prisma, businessId, staffId);
  }

  private async getStaffByIdWithClient(
    database: StaffDatabase,
    businessId: string,
    staffId: string,
  ): Promise<StaffUserWithOutletAccess> {
    const staff = await database.user.findFirst({
      where: {
        id: staffId,
        businessId,
        role: {
          in: [...MANAGED_STAFF_ROLES],
        },
      },
      select: staffUserSelect,
    });

    if (!staff) {
      throw new NotFoundException("Staff user not found");
    }

    return staff;
  }

  private async requireOperationalOutlet(
    businessId: string,
    actor: StaffActor,
    outletId: string,
  ) {
    const cleanOutletId = String(outletId || "").trim();
    if (!cleanOutletId) {
      throw new BadRequestException({
        code: "OUTLET_CONTEXT_REQUIRED",
        message: "Select an outlet before managing Staff & Roles.",
      });
    }

    const outlet = await this.resolveOutlet(businessId, cleanOutletId);
    if (!outlet) {
      throw new BadRequestException("Selected active outlet was not found");
    }

    if (!this.isOwner(actor)) {
      const allowed = (actor.outletAccesses ?? []).some(
        (access) =>
          access.isActive !== false &&
          String(access.businessId || businessId) === businessId &&
          String(access.outletId || "") === cleanOutletId,
      );
      if (!allowed) {
        throw new ForbiddenException(
          "The current Work Context outlet is not assigned to this user.",
        );
      }
    }

    return outlet;
  }

  private projectStaffForOutlet(
    staff: StaffUserWithOutletAccess,
    outletId: string,
  ): StaffUserWithOutletAccess {
    const access = staff.outletAccesses.find(
      (candidate) => candidate.outletId === outletId,
    );
    if (!access) {
      throw new NotFoundException(
        "Staff user is not assigned to the current outlet.",
      );
    }

    const effectiveRole = (access.role || staff.role) as StaffUserWithOutletAccess["role"];
    const effectiveStatus =
      !access.isActive || staff.status === StaffStatus.SUSPENDED
        ? StaffStatus.SUSPENDED
        : staff.mustChangePassword
          ? StaffStatus.PENDING_PASSWORD_CHANGE
          : StaffStatus.ACTIVE;

    return {
      ...staff,
      role: effectiveRole,
      status: effectiveStatus as StaffUserWithOutletAccess["status"],
      outletAccesses: [access],
    };
  }

  private auditRecordMatchesOutlet(record: { beforeState: unknown; afterState: unknown; metadata: unknown }, outletId: string) {
    const metadata = record.metadata as Record<string, unknown> | null;
    if (String(metadata?.outletId || "") === outletId) {
      return true;
    }

    const containsOutlet = (value: unknown) => {
      if (!value || typeof value !== "object") return false;
      const state = value as { outletAccesses?: Array<{ outletId?: string }> };
      return (state.outletAccesses ?? []).some(
        (access) => String(access?.outletId || "") === outletId,
      );
    };

    return containsOutlet(record.beforeState) || containsOutlet(record.afterState);
  }

  private sanitizeAuditRecordForOutlet<
    T extends { beforeState: unknown; afterState: unknown },
  >(record: T, outletId: string): T {
    const sanitizeState = (value: unknown) => {
      if (!value || typeof value !== "object" || Array.isArray(value)) {
        return value;
      }

      const state = value as Record<string, unknown> & {
        outletAccesses?: Array<{ outletId?: string }>;
      };
      if (!Array.isArray(state.outletAccesses)) {
        return value;
      }

      return {
        ...state,
        outletAccesses: state.outletAccesses.filter(
          (access) => String(access?.outletId || "") === outletId,
        ),
      };
    };

    return {
      ...record,
      beforeState: sanitizeState(record.beforeState),
      afterState: sanitizeState(record.afterState),
    };
  }

  private async reconcileLegacyUserAuthority(
    tx: Prisma.TransactionClient,
    businessId: string,
    userId: string,
  ) {
    const [user, accesses] = await Promise.all([
      tx.user.findFirst({
        where: { id: userId, businessId },
        select: { id: true, role: true, status: true, mustChangePassword: true },
      }),
      tx.userOutletAccess.findMany({
        where: { businessId, userId },
        select: { role: true, isPrimary: true, isActive: true, createdAt: true },
        orderBy: [{ isPrimary: "desc" }, { createdAt: "asc" }],
      }),
    ]);

    if (!user) return;

    const activeAccesses = accesses.filter((access) => access.isActive);
    const authority =
      activeAccesses.find((access) => access.isPrimary) ??
      activeAccesses[0] ??
      accesses.find((access) => access.isPrimary) ??
      accesses[0] ??
      null;
    const nextStatus = activeAccesses.length
      ? user.mustChangePassword
        ? StaffStatus.PENDING_PASSWORD_CHANGE
        : StaffStatus.ACTIVE
      : StaffStatus.SUSPENDED;

    const data: Prisma.UserUpdateInput = { status: nextStatus };
    if (authority?.role) {
      data.role = authority.role;
    }

    await tx.user.update({
      where: { id: userId },
      data,
    });
  }

  private async resolveOutlet(
    businessId: string,
    outletId?: string,
    database: StaffDatabase = this.prisma,
  ) {
    if (outletId) {
      const outlet = await database.outlet.findFirst({
        where: {
          id: outletId,
          businessId,
          status: {
            not: "ARCHIVED",
          },
        },
        select: {
          id: true,
          name: true,
          code: true,
          status: true,
          isDefault: true,
        },
      });

      if (!outlet) {
        throw new BadRequestException(
          "Selected active outlet was not found",
        );
      }

      return outlet;
    }

    return database.outlet.findFirst({
      where: {
        businessId,
        status: {
          not: "ARCHIVED",
        },
      },
      select: {
        id: true,
        name: true,
        code: true,
        status: true,
        isDefault: true,
      },
      orderBy: [
        {
          isDefault: "desc",
        },
        {
          sortOrder: "asc",
        },
        {
          createdAt: "asc",
        },
      ],
    });
  }

  private async writeAudit(
    tx: Prisma.TransactionClient,
    input: {
      actor: StaffActor;
      businessId: string;
      action: string;
      target: StaffUserWithOutletAccess;
      description: string;
      reason?: string;
      beforeState: Prisma.InputJsonValue | null;
      afterState: Prisma.InputJsonValue | null;
      metadata?: Prisma.InputJsonObject;
    },
  ) {
    const metadata = {
      reason: input.reason || null,
      actorRole: this.actorRoleForOutlet(
        input.actor,
        String(input.metadata?.outletId ?? ""),
      ),
      targetRole: input.target.role,
      hardDeletePerformed: false,
      secretMaterialIncluded: false,
      ...(input.metadata ?? {}),
    } as Prisma.InputJsonObject;

    await tx.platformAuditLog.create({
      data: {
        actorUserId: this.actorId(input.actor) || null,
        targetBusinessId: input.businessId,
        action: input.action,
        entityType: STAFF_ENTITY_TYPE,
        entityId: input.target.id,
        description: input.description,
        beforeState: input.beforeState ?? Prisma.JsonNull,
        afterState: input.afterState ?? Prisma.JsonNull,
        metadata,
      },
    });
  }

  private async writeRoleAudit(
    tx: Prisma.TransactionClient,
    input: {
      actor: StaffActor;
      businessId: string;
      outletId: string;
      roleId: string;
      action: string;
      description: string;
      reason: string;
      beforeState: Prisma.InputJsonValue | null;
      afterState: Prisma.InputJsonValue | null;
    },
  ) {
    await tx.platformAuditLog.create({
      data: {
        actorUserId: this.actorId(input.actor) || null,
        targetBusinessId: input.businessId,
        action: input.action,
        entityType: "STAFF_ROLE",
        entityId: input.roleId,
        description: input.description,
        beforeState: input.beforeState ?? Prisma.JsonNull,
        afterState: input.afterState ?? Prisma.JsonNull,
        metadata: {
          reason: input.reason,
          outletId: input.outletId,
          actorRole: this.actorRoleForOutlet(input.actor, input.outletId),
          hardDeletePerformed: false,
          secretMaterialIncluded: false,
        },
      },
    });
  }

  private serializeStaffState(staff: StaffUserWithOutletAccess) {
    return {
      id: staff.id,
      name: staff.name,
      email: staff.email,
      role: staff.role,
      status: staff.status,
      mustChangePassword: staff.mustChangePassword,
      outletAccesses: staff.outletAccesses.map((access) => ({
        outletId: access.outletId,
        outletCode: access.outlet?.code ?? null,
        role: access.role,
        staffAccessRoleId: access.staffAccessRoleId,
        staffAccessRoleName: access.staffAccessRole?.name ?? null,
        permissions: [...access.permissions].sort(),
        isPrimary: access.isPrimary,
        isActive: access.isActive,
      })),
    };
  }

  private resolveUpdateAuditAction(
    before: StaffUserWithOutletAccess,
    after: StaffUserWithOutletAccess,
    permissionChanged: boolean,
  ) {
    if (
      before.status !== StaffStatus.SUSPENDED &&
      after.status === StaffStatus.SUSPENDED
    ) {
      return "TENANT_STAFF_SUSPENDED";
    }

    if (
      before.status === StaffStatus.SUSPENDED &&
      after.status !== StaffStatus.SUSPENDED
    ) {
      return "TENANT_STAFF_REACTIVATED";
    }

    if (
      before.role !== after.role ||
      permissionChanged ||
      !this.sameAccessScope(before, after)
    ) {
      return "TENANT_STAFF_ACCESS_UPDATED";
    }

    return "TENANT_STAFF_PROFILE_UPDATED";
  }

  private updateDescription(action: string, name: string) {
    switch (action) {
      case "TENANT_STAFF_SUSPENDED":
        return `Suspended staff access for ${name}.`;
      case "TENANT_STAFF_REACTIVATED":
        return `Reactivated staff access for ${name}.`;
      case "TENANT_STAFF_ACCESS_UPDATED":
        return `Updated role, permissions, or outlet access for ${name}.`;
      default:
        return `Updated staff profile for ${name}.`;
    }
  }

  private sameAccessScope(
    before: StaffUserWithOutletAccess,
    after: StaffUserWithOutletAccess,
  ) {
    const normalize = (staff: StaffUserWithOutletAccess) =>
      staff.outletAccesses
        .map((access) =>
          [
            access.outletId,
            access.role,
            access.staffAccessRoleId,
            access.isPrimary,
            access.isActive,
            [...access.permissions].sort().join(","),
          ].join("|"),
        )
        .sort();

    return this.sameStringSet(normalize(before), normalize(after));
  }

  private buildSummary(staff: Array<{ role: string; status: string }>) {
    const roleCounts = MANAGED_STAFF_ROLES.reduce<Record<string, number>>(
      (acc, role) => {
        acc[role] = 0;
        return acc;
      },
      {},
    );

    for (const user of staff) {
      roleCounts[user.role] = (roleCounts[user.role] ?? 0) + 1;
    }

    return {
      total: staff.length,
      active: staff.filter((user) => user.status === StaffStatus.ACTIVE).length,
      pendingPassword: staff.filter(
        (user) => user.status === StaffStatus.PENDING_PASSWORD_CHANGE,
      ).length,
      suspended: staff.filter(
        (user) => user.status === StaffStatus.SUSPENDED,
      ).length,
      roleCounts,
    };
  }

  private getRoleTemplates() {
    return getRoleTemplates();
  }

  private permissionsForRole(role: StaffRole) {
    return permissionsForStaffRole(role);
  }

  private sanitizePermissions(permissions?: string[]) {
    return sanitizePermissionKeys(permissions);
  }

  private normalizeRole(role: StaffRole) {
    if (!MANAGED_STAFF_ROLES.includes(role)) {
      throw new BadRequestException("Invalid staff role");
    }

    return role;
  }

  private normalizeRequestedStatus(
    status: StaffStatus,
    mustChangePassword: boolean,
  ) {
    const normalized = this.normalizeStatus(status);

    if (
      normalized === StaffStatus.ACTIVE &&
      mustChangePassword
    ) {
      return StaffStatus.PENDING_PASSWORD_CHANGE;
    }

    return normalized;
  }

  private normalizeStatus(status: StaffStatus) {
    const allowedStatuses = [
      StaffStatus.ACTIVE,
      StaffStatus.PENDING_PASSWORD_CHANGE,
      StaffStatus.SUSPENDED,
    ];

    if (!allowedStatuses.includes(status)) {
      throw new BadRequestException("Invalid staff status");
    }

    return status;
  }

  private normalizeEmail(email: string) {
    return email.trim().toLowerCase();
  }

  private normalizeName(name: string) {
    const cleaned = name.trim().replace(/\s+/g, " ");

    if (!cleaned) {
      throw new BadRequestException("Staff name is required");
    }

    return cleaned;
  }

  private assertStrongTemporaryPassword(
    password: string,
    email: string,
    name: string,
  ) {
    assertPasswordPolicy(password, email, name, "Temporary password");
  }

  private requireReason(value: unknown, message: string) {
    const reason = this.optionalReason(value);

    if (reason.length < 4) {
      throw new BadRequestException(message);
    }

    return reason;
  }

  private optionalReason(value: unknown) {
    return String(value ?? "").trim().replace(/\s+/g, " ").slice(0, 240);
  }

  private sameStringSet(left: string[], right: string[]) {
    const a = [...new Set(left)].sort();
    const b = [...new Set(right)].sort();
    return a.length === b.length && a.every((value, index) => value === b[index]);
  }

  private actorId(actor: StaffActor) {
    return String(actor.userId || actor.id || "").trim();
  }

  private actorRole(actor: StaffActor) {
    return String(actor.role || "").trim().toUpperCase();
  }

  private isOwner(actor: StaffActor) {
    return this.actorRole(actor) === "OWNER";
  }

  private actorRoleForOutlet(actor: StaffActor, outletId?: string | null) {
    const cleanOutletId = String(outletId || "").trim();
    if (cleanOutletId) {
      const access = (actor.outletAccesses ?? []).find(
        (candidate) =>
          candidate.isActive !== false &&
          String(candidate.outletId || "") === cleanOutletId,
      );
      const outletRole = String(access?.role || "").trim().toUpperCase();
      if (outletRole) return outletRole;
    }
    return this.actorRole(actor);
  }

  private isManagerAtOutlet(actor: StaffActor, outletId: string) {
    return this.actorRoleForOutlet(actor, outletId) === "MANAGER";
  }

  private async assertActorCanManageCurrentOutlet(
    actor: StaffActor,
    businessId: string,
    outletId: string,
  ) {
    this.assertActorBusiness(actor, businessId);
    if (this.isOwner(actor)) return;
    if (!this.isManagerAtOutlet(actor, outletId)) {
      throw new ForbiddenException(
        "Only the owner or an authorized manager for the current outlet can manage staff access.",
      );
    }
    this.assertManagerOutletAccess(actor, outletId);
    const effectivePermissions =
      await this.staffPermissionService.getEffectivePermissions(
        actor,
        businessId,
        outletId,
      );
    if (!hasPermission(effectivePermissions, "settings.staff.manage")) {
      throw new ForbiddenException(
        "Permission required in the current outlet: settings.staff.manage",
      );
    }
  }

  private governanceRoleForTarget(
    target: StaffUserWithOutletAccess,
    fallbackRole: string | null,
  ) {
    return target.role === StaffRole.MANAGER ||
      target.outletAccesses.some((access) => access.role === StaffRole.MANAGER)
      ? StaffRole.MANAGER
      : fallbackRole;
  }

  private async assertActorCanManageBusinessWideIdentity(
    actor: StaffActor,
    businessId: string,
    target: StaffUserWithOutletAccess,
  ) {
    this.assertActorBusiness(actor, businessId);
    if (this.isOwner(actor)) return;

    if (target.id === this.actorId(actor)) {
      throw new ForbiddenException(
        "Managers cannot change their own business-wide identity or credentials.",
      );
    }
    if (this.governanceRoleForTarget(target, target.role) === StaffRole.MANAGER) {
      throw new ForbiddenException(
        "Only the owner can change a manager's business-wide identity or credentials.",
      );
    }

    const manageableOutletIds = new Set(
      (await this.manageableOutletsForActor(businessId, actor)).map(
        (outlet) => outlet.id,
      ),
    );
    const outsideAuthority = target.outletAccesses.some(
      (access) =>
        access.outlet?.status !== OutletStatus.ARCHIVED &&
        !manageableOutletIds.has(access.outletId),
    );
    if (outsideAuthority) {
      throw new ForbiddenException(
        "Business-wide profile and credential changes require staff-management authority for every operational outlet assigned to this user.",
      );
    }
  }

  private assertActorBusiness(actor: StaffActor, businessId: string) {
    if (!this.actorId(actor)) {
      throw new ForbiddenException("Authenticated staff actor is required");
    }

    if (String(actor.businessId || "") !== businessId) {
      throw new ForbiddenException(
        "Staff access cannot be managed outside the current business.",
      );
    }
  }

  private assertBusiness(businessId?: string | null) {
    if (!businessId) {
      throw new ForbiddenException("Business context is required");
    }
  }
}
