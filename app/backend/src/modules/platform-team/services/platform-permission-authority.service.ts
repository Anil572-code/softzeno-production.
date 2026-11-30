import { createHash } from "node:crypto";
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import {
  PlatformAccessEventAction,
  PlatformSessionStatus,
  PlatformStaffRole,
  PlatformStaffStatus,
  Prisma,
} from "@prisma/client";
import { PrismaService } from "../../../database/prisma/prisma.service";
import {
  PLATFORM_PERMISSION_CATALOGUE,
  PLATFORM_PERMISSION_CATALOGUE_VERSION,
  PLATFORM_PERMISSION_KEYS,
  PROTECTED_PLATFORM_PERMISSIONS,
  PlatformPermission,
  getPlatformRolePreset,
  groupPlatformPermissions,
  isPlatformPermission,
  resolveEffectivePlatformPermissions,
} from "../../../common/platform-permissions/platform-permission.registry";
import {
  PreviewPlatformMemberPermissionsDto,
  UpdatePlatformMemberPermissionsDto,
} from "../dto/platform-member-permissions.dto";
import {
  PlatformAccessCommandService,
  PlatformTeamActor,
} from "./platform-access-command.service";

@Injectable()
export class PlatformPermissionAuthorityService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly commands: PlatformAccessCommandService,
  ) {}

  async getCatalogue(actor: PlatformTeamActor) {
    await this.requireActorPermission(
      actor,
      "platform_admins.permissions.view",
    );

    return {
      policy: {
        authorityModel: "ROLE_PRESET_WITH_MEMBER_OVERRIDES",
        defaultDecision: "DENY",
        tenantAccountsEligible: false,
        protectedRoles: [
          PlatformStaffRole.PLATFORM_OWNER,
          PlatformStaffRole.SUPER_ADMIN,
        ],
        protectedPermissions: [...PROTECTED_PLATFORM_PERMISSIONS].sort(),
        permissionManagementDelegation: "PLATFORM_OWNER_ONLY",
        enforcementStage: "P1B_FOUNDATION",
        controlPlaneEnforcement:
          "PERMISSION_AUTHORITY_ENDPOINTS_ONLY_UNTIL_P1E",
      },
      catalogue: {
        version: PLATFORM_PERMISSION_CATALOGUE_VERSION,
        fingerprint: this.catalogueFingerprint(),
        totalPermissions: PLATFORM_PERMISSION_KEYS.length,
        groups: this.catalogueGroups(),
      },
      rolePresets: Object.values(PlatformStaffRole).map((role) => {
        const permissions = getPlatformRolePreset(role);
        return {
          role,
          protected:
            role === PlatformStaffRole.PLATFORM_OWNER ||
            role === PlatformStaffRole.SUPER_ADMIN,
          permissionCount: permissions.length,
          permissions,
        };
      }),
      generatedAt: new Date().toISOString(),
    };
  }

  async getMemberPermissions(
    actor: PlatformTeamActor,
    membershipId: string,
  ) {
    await this.requireActorPermission(
      actor,
      "platform_admins.permissions.view",
    );

    const target = await this.requireTarget(membershipId);
    return this.permissionSnapshot(target);
  }

  async previewMemberPermissions(
    actor: PlatformTeamActor,
    membershipId: string,
    dto: PreviewPlatformMemberPermissionsDto,
  ) {
    await this.requirePermissionManager(actor);

    const target = await this.requireTarget(membershipId);
    this.assertTargetManageable(actor, target);

    if (target.version !== dto.expectedVersion) {
      throw new ConflictException(
        "The administrator record changed in another session. Refresh and review the latest permissions.",
      );
    }

    const normalized = this.normalizeOverrides(
      target.role,
      dto.permissionGrants,
      dto.permissionDenials,
    );

    this.assertOverridesChanged(target, normalized);

    const impact = await this.buildImpact(target, normalized);

    return {
      member: this.memberIdentity(target),
      current: this.permissionSnapshot(target),
      proposed: {
        role: target.role,
        rolePreset: getPlatformRolePreset(target.role),
        permissionGrants: normalized.permissionGrants,
        permissionDenials: normalized.permissionDenials,
        effectivePermissions: impact.proposedEffectivePermissions,
        groupedEffectivePermissions: groupPlatformPermissions(
          impact.proposedEffectivePermissions,
        ),
      },
      impact: {
        direction: impact.direction,
        addedEffectivePermissions: impact.addedEffectivePermissions,
        removedEffectivePermissions: impact.removedEffectivePermissions,
        activeSessionsToRevoke: impact.activeSessionsToRevoke,
        allTargetSessionsRevoked: true,
        reauthenticationRequired: true,
        rolePreserved: true,
        lifecycleStatusPreserved: true,
        accessExpiryPreserved: true,
      },
      governance: {
        catalogueVersion: PLATFORM_PERMISSION_CATALOGUE_VERSION,
        catalogueFingerprint: this.catalogueFingerprint(),
        impactFingerprint: impact.impactFingerprint,
        targetVersion: target.version,
      },
      requiredConfirmation:
        `CHANGE PLATFORM PERMISSIONS ${target.reference}`,
      generatedAt: new Date().toISOString(),
    };
  }

  async updateMemberPermissions(
    actor: PlatformTeamActor,
    membershipId: string,
    dto: UpdatePlatformMemberPermissionsDto,
    idempotencyKeyHeader?: string,
  ) {
    await this.requirePermissionManager(actor);

    const target = await this.requireTarget(membershipId);
    this.assertTargetManageable(actor, target);

    if (target.version !== dto.expectedVersion) {
      throw new ConflictException(
        "The administrator record changed in another session. Refresh and review the latest permissions.",
      );
    }

    if (!dto.impactAcknowledged) {
      throw new BadRequestException(
        "Permission-impact acknowledgement is required.",
      );
    }

    const reason = this.cleanRequired(
      dto.reason,
      "Permission-change reason is required.",
      500,
    );
    const requiredConfirmation =
      `CHANGE PLATFORM PERMISSIONS ${target.reference}`;
    this.requireConfirmation(dto.confirmation, requiredConfirmation);

    const normalized = this.normalizeOverrides(
      target.role,
      dto.permissionGrants,
      dto.permissionDenials,
    );
    this.assertOverridesChanged(target, normalized);

    const initialImpact = await this.buildImpact(target, normalized);
    const providedFingerprint = this.cleanRequired(
      dto.impactFingerprint,
      "A current backend permission-impact review is required.",
      80,
    );

    if (providedFingerprint !== initialImpact.impactFingerprint) {
      throw new ConflictException(
        "The permission-impact review is stale or does not match this change. Generate a new review before continuing.",
      );
    }

    return this.commands.execute({
      actor,
      idempotencyKeyHeader,
      action: "PLATFORM_MEMBER_PERMISSIONS_CHANGED",
      links: {
        targetUserId: target.userId,
        targetMembershipId: target.id,
      },
      payload: {
        membershipId,
        expectedVersion: dto.expectedVersion,
        permissionGrants: normalized.permissionGrants,
        permissionDenials: normalized.permissionDenials,
        reason,
        confirmation: dto.confirmation,
        impactAcknowledged: dto.impactAcknowledged,
        impactFingerprint: providedFingerprint,
      },
      handler: async (tx: Prisma.TransactionClient) => {
        const current = await this.requireTargetTx(tx, membershipId);
        this.assertTargetManageable(actor, current);

        if (current.version !== dto.expectedVersion) {
          throw new ConflictException(
            "The administrator record changed in another session. Refresh and review the latest permissions.",
          );
        }

        const currentNormalized = this.normalizeOverrides(
          current.role,
          dto.permissionGrants,
          dto.permissionDenials,
        );
        this.assertOverridesChanged(current, currentNormalized);

        const currentImpact = await this.buildImpact(
          current,
          currentNormalized,
          tx,
        );

        if (providedFingerprint !== currentImpact.impactFingerprint) {
          throw new ConflictException(
            "The permission-impact review is stale or no longer matches the current administrator authority.",
          );
        }

        const beforeState = this.permissionState(current);
        const now = new Date();

        const updated = await tx.platformStaffMembership.update({
          where: { id: current.id },
          data: {
            permissionGrants: currentNormalized.permissionGrants,
            permissionDenials: currentNormalized.permissionDenials,
            securityVersion: { increment: 1 },
            version: { increment: 1 },
          },
          include: {
            user: {
              select: {
                id: true,
                name: true,
                email: true,
                role: true,
                status: true,
              },
            },
            sessions: {
              where: {
                status: PlatformSessionStatus.ACTIVE,
              },
              select: { id: true },
            },
          },
        });

        const revoked = await tx.platformSession.updateMany({
          where: {
            membershipId: current.id,
            status: PlatformSessionStatus.ACTIVE,
          },
          data: {
            status: PlatformSessionStatus.REVOKED,
            revokedAt: now,
            revokedByUserId: actor.userId,
            revocationReason: "Platform permissions changed.",
          },
        });

        const afterState = this.permissionState(updated);

        const accessEvent = await tx.platformAccessEvent.create({
          data: {
            action:
              PlatformAccessEventAction.MEMBER_PERMISSIONS_CHANGED,
            actorUserId: actor.userId,
            actorMembershipId:
              actor.platformMembership?.id ?? null,
            targetUserId: current.userId,
            targetMembershipId: current.id,
            reason,
            beforeState: beforeState as Prisma.InputJsonValue,
            afterState: afterState as Prisma.InputJsonValue,
            metadata: {
              confirmationMatched: true,
              impactAcknowledged: true,
              catalogueVersion: PLATFORM_PERMISSION_CATALOGUE_VERSION,
              catalogueFingerprint: this.catalogueFingerprint(),
              impactFingerprint: providedFingerprint,
              direction: currentImpact.direction,
              addedEffectivePermissions:
                currentImpact.addedEffectivePermissions,
              removedEffectivePermissions:
                currentImpact.removedEffectivePermissions,
              revokedSessionCount: revoked.count,
              targetVersionBefore: current.version,
              targetVersionAfter: updated.version,
              securityVersionBefore: current.securityVersion,
              securityVersionAfter: updated.securityVersion,
              rolePreserved: true,
              lifecycleStatusPreserved: true,
              accessExpiryPreserved: true,
            } as Prisma.InputJsonValue,
          },
        });

        await tx.platformAuditLog.create({
          data: {
            actorUserId: actor.userId,
            action: "PLATFORM_MEMBER_PERMISSIONS_CHANGED",
            entityType: "PlatformStaffMembership",
            entityId: current.id,
            description: "platform member permissions changed",
            beforeState: beforeState as Prisma.InputJsonValue,
            afterState: afterState as Prisma.InputJsonValue,
            metadata: {
              reason,
              accessEventId: accessEvent.id,
              catalogueVersion: PLATFORM_PERMISSION_CATALOGUE_VERSION,
              impactFingerprint: providedFingerprint,
              revokedSessionCount: revoked.count,
            } as Prisma.InputJsonValue,
          },
        });

        return {
          member: this.permissionSnapshot(updated),
          revokedSessionCount: revoked.count,
          reauthenticationRequired: true,
          governance: {
            catalogueVersion: PLATFORM_PERMISSION_CATALOGUE_VERSION,
            catalogueFingerprint: this.catalogueFingerprint(),
            impactFingerprint: providedFingerprint,
            targetVersion: updated.version,
            securityVersion: updated.securityVersion,
          },
          message: "Platform permissions updated.",
        };
      },
    });
  }

  private async requireActorPermission(
    actor: PlatformTeamActor,
    permission: PlatformPermission,
  ) {
    if (actor.businessId) {
      throw new ForbiddenException(
        "Tenant accounts cannot access platform administration.",
      );
    }

    const membershipId = String(
      actor.platformMembership?.id || "",
    ).trim();
    if (!membershipId) {
      throw new ForbiddenException(
        "Platform access is not configured for this account.",
      );
    }

    const membership =
      await this.prisma.platformStaffMembership.findUnique({
        where: { id: membershipId },
        select: {
          id: true,
          userId: true,
          role: true,
          status: true,
          accessExpiresAt: true,
          securityVersion: true,
          permissionGrants: true,
          permissionDenials: true,
        },
      });

    if (!membership || membership.userId !== actor.userId) {
      throw new ForbiddenException(
        "Platform membership is no longer available for this account.",
      );
    }

    if (membership.status !== PlatformStaffStatus.ACTIVE) {
      throw new ForbiddenException("Platform access is not active.");
    }

    if (
      membership.accessExpiresAt &&
      membership.accessExpiresAt.getTime() <= Date.now()
    ) {
      throw new ForbiddenException("Platform access has expired.");
    }

    const effective = resolveEffectivePlatformPermissions({
      role: membership.role,
      permissionGrants: membership.permissionGrants,
      permissionDenials: membership.permissionDenials,
    });

    if (!effective.includes(permission)) {
      throw new ForbiddenException({
        code: "PLATFORM_PERMISSION_DENIED",
        message: "Your platform permissions do not allow this operation.",
        requiredPermission: permission,
      });
    }

    return membership;
  }

  private async requirePermissionManager(actor: PlatformTeamActor) {
    const membership = await this.requireActorPermission(
      actor,
      "platform_admins.permissions.manage",
    );

    if (membership.role !== PlatformStaffRole.PLATFORM_OWNER) {
      throw new ForbiddenException(
        "Permission management is currently reserved for the Platform Owner while delegated-authority safeguards are being certified.",
      );
    }

    return membership;
  }

  private async requireTarget(membershipId: string) {
    const target =
      await this.prisma.platformStaffMembership.findUnique({
        where: { id: membershipId },
        include: {
          user: {
            select: {
              id: true,
              name: true,
              email: true,
              role: true,
              status: true,
            },
          },
          sessions: {
            where: {
              status: PlatformSessionStatus.ACTIVE,
              expiresAt: { gt: new Date() },
            },
            select: { id: true },
          },
        },
      });

    if (!target) {
      throw new NotFoundException(
        "Platform administrator was not found.",
      );
    }

    return target;
  }

  private async requireTargetTx(
    tx: Prisma.TransactionClient,
    membershipId: string,
  ) {
    const target =
      await tx.platformStaffMembership.findUnique({
        where: { id: membershipId },
        include: {
          user: {
            select: {
              id: true,
              name: true,
              email: true,
              role: true,
              status: true,
            },
          },
          sessions: {
            where: {
              status: PlatformSessionStatus.ACTIVE,
            },
            select: { id: true },
          },
        },
      });

    if (!target) {
      throw new NotFoundException(
        "Platform administrator was not found.",
      );
    }

    return target;
  }

  private assertTargetManageable(
    actor: PlatformTeamActor,
    target: {
      userId: string;
      role: PlatformStaffRole;
      status: PlatformStaffStatus;
    },
  ) {
    if (actor.userId === target.userId) {
      throw new ForbiddenException(
        "You cannot change your own platform permissions.",
      );
    }

    if (
      target.role === PlatformStaffRole.PLATFORM_OWNER ||
      target.role === PlatformStaffRole.SUPER_ADMIN
    ) {
      throw new ForbiddenException(
        "Protected platform authority accounts cannot receive custom permission overrides.",
      );
    }

    if (target.status === PlatformStaffStatus.ARCHIVED) {
      throw new ConflictException(
        "Archived platform administrators are historical records and cannot be edited.",
      );
    }
  }

  private normalizeOverrides(
    role: PlatformStaffRole,
    grantsInput: readonly string[] | null | undefined,
    denialsInput: readonly string[] | null | undefined,
  ) {
    const grantsRaw = (grantsInput || []).map((value) =>
      String(value || "").trim(),
    );
    const denialsRaw = (denialsInput || []).map((value) =>
      String(value || "").trim(),
    );
    const unknown = [...grantsRaw, ...denialsRaw].filter(
      (value) => !isPlatformPermission(value),
    );

    if (unknown.length) {
      throw new BadRequestException({
        code: "UNKNOWN_PLATFORM_PERMISSION",
        message:
          "One or more permissions are not part of the current canonical platform catalogue.",
        unknownPermissions: [...new Set(unknown)].sort(),
        catalogueVersion: PLATFORM_PERMISSION_CATALOGUE_VERSION,
      });
    }

    const permissionGrants = [
      ...new Set(grantsRaw as PlatformPermission[]),
    ].sort();
    const permissionDenials = [
      ...new Set(denialsRaw as PlatformPermission[]),
    ].sort();
    const grants = new Set(permissionGrants);
    const overlap = permissionDenials.filter((item) => grants.has(item));

    if (overlap.length) {
      throw new BadRequestException({
        code: "PLATFORM_PERMISSION_OVERRIDE_CONFLICT",
        message:
          "The same permission cannot be both explicitly granted and explicitly denied.",
        conflictingPermissions: overlap,
      });
    }

    const protectedGrants = permissionGrants.filter((permission) =>
      PROTECTED_PLATFORM_PERMISSIONS.has(permission),
    );
    if (protectedGrants.length) {
      throw new ForbiddenException({
        code: "PROTECTED_PLATFORM_PERMISSION",
        message:
          "Protected platform ownership or permission-management authority cannot be delegated during this security phase.",
        permissions: protectedGrants,
      });
    }

    const rolePreset = new Set(getPlatformRolePreset(role));
    const redundantGrants = permissionGrants.filter((permission) =>
      rolePreset.has(permission),
    );
    const redundantDenials = permissionDenials.filter(
      (permission) => !rolePreset.has(permission),
    );

    if (redundantGrants.length || redundantDenials.length) {
      throw new BadRequestException({
        code: "REDUNDANT_PLATFORM_PERMISSION_OVERRIDE",
        message:
          "Permission overrides must contain only differences from the selected role preset.",
        redundantGrants,
        redundantDenials,
      });
    }

    return {
      permissionGrants,
      permissionDenials,
    };
  }

  private assertOverridesChanged(
    target: {
      permissionGrants: string[];
      permissionDenials: string[];
    },
    proposed: {
      permissionGrants: PlatformPermission[];
      permissionDenials: PlatformPermission[];
    },
  ) {
    const currentGrants = [...target.permissionGrants].sort();
    const currentDenials = [...target.permissionDenials].sort();

    if (
      JSON.stringify(currentGrants) ===
        JSON.stringify(proposed.permissionGrants) &&
      JSON.stringify(currentDenials) ===
        JSON.stringify(proposed.permissionDenials)
    ) {
      throw new ConflictException(
        "The administrator already has these permission overrides.",
      );
    }
  }

  private async buildImpact(
    target: any,
    proposed: {
      permissionGrants: PlatformPermission[];
      permissionDenials: PlatformPermission[];
    },
    tx?: Prisma.TransactionClient,
  ) {
    const currentEffectivePermissions =
      resolveEffectivePlatformPermissions({
        role: target.role,
        permissionGrants: target.permissionGrants,
        permissionDenials: target.permissionDenials,
      });
    const proposedEffectivePermissions =
      resolveEffectivePlatformPermissions({
        role: target.role,
        permissionGrants: proposed.permissionGrants,
        permissionDenials: proposed.permissionDenials,
      });
    const currentSet = new Set(currentEffectivePermissions);
    const proposedSet = new Set(proposedEffectivePermissions);
    const addedEffectivePermissions =
      proposedEffectivePermissions.filter(
        (permission) => !currentSet.has(permission),
      );
    const removedEffectivePermissions =
      currentEffectivePermissions.filter(
        (permission) => !proposedSet.has(permission),
      );
    const activeSessionsToRevoke = tx
      ? await tx.platformSession.count({
          where: {
            membershipId: target.id,
            status: PlatformSessionStatus.ACTIVE,
          },
        })
      : await this.prisma.platformSession.count({
          where: {
            membershipId: target.id,
            status: PlatformSessionStatus.ACTIVE,
          },
        });
    const direction =
      addedEffectivePermissions.length &&
      removedEffectivePermissions.length
        ? "MIXED"
        : addedEffectivePermissions.length
          ? "AUTHORITY_EXPANSION"
          : "AUTHORITY_REDUCTION";
    const impactFingerprint = this.impactFingerprint({
      targetReference: target.reference,
      targetVersion: target.version,
      role: target.role,
      currentPermissionGrants: [...target.permissionGrants].sort(),
      currentPermissionDenials: [...target.permissionDenials].sort(),
      proposedPermissionGrants: proposed.permissionGrants,
      proposedPermissionDenials: proposed.permissionDenials,
      currentEffectivePermissions,
      proposedEffectivePermissions,
    });

    return {
      currentEffectivePermissions,
      proposedEffectivePermissions,
      addedEffectivePermissions,
      removedEffectivePermissions,
      activeSessionsToRevoke,
      direction,
      impactFingerprint,
    };
  }

  private permissionSnapshot(member: any) {
    const rolePreset = getPlatformRolePreset(member.role);
    const effectivePermissions =
      resolveEffectivePlatformPermissions({
        role: member.role,
        permissionGrants: member.permissionGrants,
        permissionDenials: member.permissionDenials,
      });

    return {
      member: this.memberIdentity(member),
      rolePreset: {
        role: member.role,
        permissionCount: rolePreset.length,
        permissions: rolePreset,
      },
      overrides: {
        grants: [...member.permissionGrants].sort(),
        denials: [...member.permissionDenials].sort(),
        customized:
          member.permissionGrants.length > 0 ||
          member.permissionDenials.length > 0,
      },
      effective: {
        permissionCount: effectivePermissions.length,
        permissions: effectivePermissions,
        groups: groupPlatformPermissions(effectivePermissions),
      },
      catalogueVersion: PLATFORM_PERMISSION_CATALOGUE_VERSION,
    };
  }

  private permissionState(member: any) {
    return {
      reference: member.reference,
      role: member.role,
      status: member.status,
      accessExpiresAt:
        member.accessExpiresAt?.toISOString?.() ??
        member.accessExpiresAt ??
        null,
      securityVersion: member.securityVersion,
      version: member.version,
      permissionGrants: [...member.permissionGrants].sort(),
      permissionDenials: [...member.permissionDenials].sort(),
      effectivePermissions: resolveEffectivePlatformPermissions({
        role: member.role,
        permissionGrants: member.permissionGrants,
        permissionDenials: member.permissionDenials,
      }),
    };
  }

  private memberIdentity(member: any) {
    return {
      id: member.id,
      reference: member.reference,
      role: member.role,
      status: member.status,
      accessExpiresAt:
        member.accessExpiresAt?.toISOString?.() ??
        member.accessExpiresAt ??
        null,
      securityVersion: member.securityVersion,
      version: member.version,
      protected:
        member.role === PlatformStaffRole.PLATFORM_OWNER ||
        member.role === PlatformStaffRole.SUPER_ADMIN,
      user: member.user
        ? {
            id: member.user.id,
            name: member.user.name,
            email: member.user.email,
            legacyRole: member.user.role,
            status: member.user.status,
          }
        : null,
    };
  }

  private catalogueGroups() {
    const groups = new Map<string, typeof PLATFORM_PERMISSION_CATALOGUE[number][]>();
    for (const item of PLATFORM_PERMISSION_CATALOGUE) {
      const current = groups.get(item.group) || [];
      current.push(item);
      groups.set(item.group, current);
    }

    return [...groups.entries()].map(([name, items]) => ({
      name,
      permissionCount: items.length,
      items,
    }));
  }

  private catalogueFingerprint() {
    return createHash("sha256")
      .update(
        JSON.stringify({
          version: PLATFORM_PERMISSION_CATALOGUE_VERSION,
          permissions: PLATFORM_PERMISSION_CATALOGUE,
          roles: Object.values(PlatformStaffRole).map((role) => ({
            role,
            permissions: getPlatformRolePreset(role),
          })),
        }),
      )
      .digest("hex");
  }

  private impactFingerprint(input: Record<string, unknown>) {
    return createHash("sha256")
      .update(
        JSON.stringify({
          catalogueVersion: PLATFORM_PERMISSION_CATALOGUE_VERSION,
          ...input,
        }),
      )
      .digest("hex");
  }

  private cleanRequired(
    value: unknown,
    message: string,
    maxLength: number,
  ) {
    const cleaned = String(value || "").trim();
    if (!cleaned) throw new BadRequestException(message);
    if (cleaned.length > maxLength) {
      throw new BadRequestException(
        `The value must not exceed ${maxLength} characters.`,
      );
    }
    return cleaned;
  }

  private requireConfirmation(
    value: unknown,
    expected: string,
  ) {
    if (String(value || "").trim() !== expected) {
      throw new BadRequestException({
        code: "CONFIRMATION_MISMATCH",
        message: "The confirmation text does not match the required phrase.",
        requiredConfirmation: expected,
      });
    }
  }
}
