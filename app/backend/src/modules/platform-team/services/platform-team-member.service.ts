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
  UserRole,
} from "@prisma/client";
import {
  buildPaginationMeta,
  parsePagination,
  resolvePaginationForTotal,
} from "../../../common/utils/pagination.util";
import { getRuntimeEnvironment } from "../../../config/environment";
import { PrismaService } from "../../../database/prisma/prisma.service";
import { ChangePlatformMemberRoleDto } from "../dto/change-platform-member-role.dto";
import { PlatformMemberLifecycleDto } from "../dto/platform-member-lifecycle.dto";
import { PlatformMemberQueryDto } from "../dto/platform-team-query.dto";
import { PreviewPlatformMemberRoleDto } from "../dto/preview-platform-member-role.dto";
import { UpdatePlatformAccessExpiryDto } from "../dto/update-platform-access-expiry.dto";
import { UpdatePlatformMemberProfileDto } from "../dto/update-platform-member-profile.dto";
import {
  PlatformAccessCommandService,
  PlatformTeamActor,
} from "./platform-access-command.service";

const ROLE_CATALOGUE_VERSION = "2026.07.29.1";

@Injectable()
export class PlatformTeamMemberService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly commands: PlatformAccessCommandService,
  ) {}

  getRoleCatalogue(actor: PlatformTeamActor) {
    this.assertCanViewTeam(actor);

    const items = this.roleDefinitions();

    return {
      policy: {
        authorityMode: "SINGLE_OWNER",
        ownerLimit: 1,
        legacySuperAdminAssignable: false,
      },
      catalogue: {
        version: ROLE_CATALOGUE_VERSION,
        fingerprint: this.roleCatalogueFingerprint(items),
        generatedAt: new Date().toISOString(),
      },
      items,
    };
  }

  async listMembers(
    actor: PlatformTeamActor,
    query: PlatformMemberQueryDto,
  ) {
    this.assertCanViewTeam(actor);

    const parsed = parsePagination(query, {
      defaultPageSize: 25,
      maxPageSize: 100,
    });
    const search = this.cleanNullable(query.search, 120);
    const now = new Date();
    const conditions: Prisma.PlatformStaffMembershipWhereInput[] = [];

    if (query.status === "ACCESS_EXPIRED") {
      conditions.push({
        status: PlatformStaffStatus.ACTIVE,
        accessExpiresAt: { lte: now },
      });
    } else if (query.status === PlatformStaffStatus.ACTIVE) {
      conditions.push({
        status: PlatformStaffStatus.ACTIVE,
        OR: [
          { accessExpiresAt: null },
          { accessExpiresAt: { gt: now } },
        ],
      });
    } else if (query.status) {
      conditions.push({ status: query.status });
    }

    if (search) {
      conditions.push({
        OR: [
          { reference: { contains: search, mode: "insensitive" } },
          {
            user: {
              OR: [
                { name: { contains: search, mode: "insensitive" } },
                { email: { contains: search, mode: "insensitive" } },
              ],
            },
          },
        ],
      });
    }

    const where: Prisma.PlatformStaffMembershipWhereInput = {
      ...(query.role ? { role: query.role } : {}),
      ...(conditions.length ? { AND: conditions } : {}),
    };

    const total =
      await this.prisma.platformStaffMembership.count({ where });
    const page = resolvePaginationForTotal(parsed, total);
    const rows =
      await this.prisma.platformStaffMembership.findMany({
        where,
        orderBy: [
          { role: "asc" },
          { createdAt: "asc" },
        ],
        skip: page.skip,
        take: page.pageSize,
        include: {
          user: {
            select: {
              id: true,
              name: true,
              email: true,
              role: true,
              status: true,
              createdAt: true,
            },
          },
          sessions: {
            where: {
              status: PlatformSessionStatus.ACTIVE,
              expiresAt: { gt: now },
            },
            select: { id: true },
          },
        },
      });

    const items = rows.map((row) =>
      this.memberSnapshot(row),
    );

    return {
      items,
      meta: buildPaginationMeta({
        page: page.page,
        pageSize: page.pageSize,
        total,
        itemCount: items.length,
      }),
      generatedAt: new Date().toISOString(),
    };
  }

  async getMember(
    actor: PlatformTeamActor,
    membershipId: string,
  ) {
    this.assertCanViewTeam(actor);

    const member =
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
              createdAt: true,
              updatedAt: true,
            },
          },
          sessions: {
            where: {
              status: PlatformSessionStatus.ACTIVE,
              expiresAt: { gt: new Date() },
            },
            select: { id: true },
          },
          acceptedInvitation: {
            include: {
              createdBy: {
                select: { id: true, name: true, email: true },
              },
              resendOfInvitation: {
                select: { reference: true },
              },
            },
          },
          mfaEnrollment: {
            select: {
              status: true,
              activatedAt: true,
              lastVerifiedAt: true,
              recoveryCodesGeneratedAt: true,
              _count: {
                select: { recoveryCodes: true },
              },
            },
          },
        },
      });

    if (!member) {
      throw new NotFoundException(
        "Platform administrator was not found.",
      );
    }

    const now = new Date();
    const recentActivityFrom = new Date(
      now.getTime() - 30 * 24 * 60 * 60 * 1000,
    );
    const lifecycleActorIds = [
      member.suspendedByUserId,
      member.archivedByUserId,
    ].filter((value): value is string => Boolean(value));

    const [
      totalSessions,
      activeSessions,
      revokedSessions,
      expiredSessions,
      recentActivityCount,
      latestActivity,
      lifecycleActors,
    ] = await Promise.all([
      this.prisma.platformSession.count({
        where: { membershipId },
      }),
      this.prisma.platformSession.count({
        where: {
          membershipId,
          status: PlatformSessionStatus.ACTIVE,
          expiresAt: { gt: now },
        },
      }),
      this.prisma.platformSession.count({
        where: {
          membershipId,
          status: PlatformSessionStatus.REVOKED,
        },
      }),
      this.prisma.platformSession.count({
        where: {
          membershipId,
          OR: [
            { status: PlatformSessionStatus.EXPIRED },
            {
              status: PlatformSessionStatus.ACTIVE,
              expiresAt: { lte: now },
            },
          ],
        },
      }),
      this.prisma.platformAccessEvent.count({
        where: {
          targetMembershipId: membershipId,
          createdAt: { gte: recentActivityFrom },
        },
      }),
      this.prisma.platformAccessEvent.findFirst({
        where: { targetMembershipId: membershipId },
        orderBy: { createdAt: "desc" },
        select: { action: true, createdAt: true },
      }),
      lifecycleActorIds.length
        ? this.prisma.user.findMany({
            where: { id: { in: lifecycleActorIds } },
            select: { id: true, name: true, email: true },
          })
        : Promise.resolve([]),
    ]);

    const lifecycleActorById = new Map(
      lifecycleActors.map((item) => [item.id, item]),
    );
    const invitation = member.acceptedInvitation;
    const runtimeEnvironment = getRuntimeEnvironment();

    return {
      member: this.memberSnapshot(member),
      identity: {
        userCreatedAt: member.user.createdAt,
        userUpdatedAt: member.user.updatedAt,
        verifiedWorkEmail: member.user.email,
        legacyRole: member.user.role,
        userStatus: member.user.status,
      },
      lifecycle: {
        membershipCreatedAt: member.createdAt,
        membershipUpdatedAt: member.updatedAt,
        lastLoginAt: member.lastLoginAt,
        lastActiveAt: member.lastActiveAt,
        accessExpiresAt: member.accessExpiresAt,
        failedLoginCount: member.failedLoginCount,
        lockedUntil: member.lockedUntil,
        suspendedAt: member.suspendedAt,
        suspensionReason: member.suspensionReason,
        suspendedBy: member.suspendedByUserId
          ? lifecycleActorById.get(member.suspendedByUserId) ?? null
          : null,
        archivedAt: member.archivedAt,
        archiveReason: member.archiveReason,
        archivedBy: member.archivedByUserId
          ? lifecycleActorById.get(member.archivedByUserId) ?? null
          : null,
      },
      invitation: invitation
        ? {
            reference: invitation.reference,
            status: invitation.status,
            role: invitation.role,
            name: invitation.name,
            email: invitation.email,
            inviteNote: invitation.inviteNote,
            createdAt: invitation.createdAt,
            expiresAt: invitation.expiresAt,
            acceptedAt: invitation.acceptedAt,
            createdBy: invitation.createdBy,
            reissuedFromReference:
              invitation.resendOfInvitation?.reference ?? null,
          }
        : null,
      deploymentPolicy: {
        deploymentMode: runtimeEnvironment.deploymentMode,
        mfaEnforcement: runtimeEnvironment.platformMfaEnforcement,
      },
      security: {
        mfaRequired: member.mfaRequired,
        mfaStatus: member.mfaEnrollment?.status ?? "NOT_ENROLLED",
        mfaActivatedAt: member.mfaEnrollment?.activatedAt ?? null,
        mfaLastVerifiedAt:
          member.mfaEnrollment?.lastVerifiedAt ?? null,
        recoveryCodesGeneratedAt:
          member.mfaEnrollment?.recoveryCodesGeneratedAt ?? null,
        recoveryCodeRecordCount:
          member.mfaEnrollment?._count.recoveryCodes ?? 0,
        sessionCounts: {
          total: totalSessions,
          active: activeSessions,
          revoked: revokedSessions,
          expired: expiredSessions,
        },
        recentActivityCount,
        latestActivity: latestActivity
          ? {
              action: latestActivity.action,
              createdAt: latestActivity.createdAt,
            }
          : null,
        accountLocked: Boolean(
          member.lockedUntil && member.lockedUntil.getTime() > now.getTime(),
        ),
      },
      generatedAt: now.toISOString(),
    };
  }

  async previewRoleChange(
    actor: PlatformTeamActor,
    membershipId: string,
    dto: PreviewPlatformMemberRoleDto,
  ) {
    const target = await this.requireTarget(membershipId);
    this.assertCanManageTarget(actor, target.role);
    this.assertNotSelf(actor, target.userId);
    this.assertNotArchived(target.status);
    this.assertCanAssignRole(actor, dto.role);

    if (target.version !== dto.expectedVersion) {
      throw new ConflictException(
        "The administrator record changed in another session. Refresh and review the latest access.",
      );
    }

    if (target.role === dto.role) {
      throw new ConflictException(
        "Choose a different platform role to preview the impact.",
      );
    }

    const currentRole = this.requireRoleDefinition(target.role);
    const proposedRole = this.requireRoleDefinition(dto.role);
    const currentCapabilities = new Set(currentRole.capabilities);
    const proposedCapabilities = new Set(proposedRole.capabilities);
    const currentRestrictions = new Set(currentRole.restrictions);
    const proposedRestrictions = new Set(proposedRole.restrictions);
    const activeSessionsToRevoke =
      await this.prisma.platformSession.count({
        where: {
          membershipId: target.id,
          status: PlatformSessionStatus.ACTIVE,
        },
      });
    const currentMfaRequired =
      target.mfaRequired || this.requiresMfa(target.role);
    const proposedMfaRequired = this.requiresMfa(dto.role);
    const addedCapabilities = proposedRole.capabilities.filter(
      (item) => !currentCapabilities.has(item),
    );
    const removedCapabilities = currentRole.capabilities.filter(
      (item) => !proposedCapabilities.has(item),
    );
    const addedRestrictions = proposedRole.restrictions.filter(
      (item) => !currentRestrictions.has(item),
    );
    const removedRestrictions = currentRole.restrictions.filter(
      (item) => !proposedRestrictions.has(item),
    );
    const direction = this.roleTransitionDirection({
      addedCapabilities,
      removedCapabilities,
      addedRestrictions,
      removedRestrictions,
    });
    const impactFingerprint = this.roleImpactFingerprint({
      reference: target.reference,
      version: target.version,
      currentRole: target.role,
      proposedRole: dto.role,
      status: target.status,
      accessExpiresAt: target.accessExpiresAt,
      currentMfaRequired,
      proposedMfaRequired,
      currentDefinition: currentRole,
      proposedDefinition: proposedRole,
    });

    return {
      member: {
        id: target.id,
        reference: target.reference,
        version: target.version,
        name: target.user.name,
        email: target.user.email,
        status: target.status,
        accessExpiresAt: target.accessExpiresAt,
      },
      transition: {
        direction,
        currentRole,
        proposedRole,
        addedCapabilities,
        removedCapabilities,
        addedRestrictions,
        removedRestrictions,
      },
      securityConsequences: {
        activeSessionsToRevoke,
        allTargetSessionsRevoked: true,
        reauthenticationRequired: true,
        currentMfaRequired,
        proposedMfaRequired,
        mfaRequirementChange:
          currentMfaRequired === proposedMfaRequired
            ? "UNCHANGED"
            : proposedMfaRequired
              ? "BECOMES_REQUIRED"
              : "NO_LONGER_ROLE_REQUIRED",
        lifecycleStatusPreserved: true,
        accessExpiryPreserved: true,
        accessExpiresAt: target.accessExpiresAt,
      },
      governance: {
        catalogueVersion: ROLE_CATALOGUE_VERSION,
        catalogueFingerprint: this.roleCatalogueFingerprint(
          this.roleDefinitions(),
        ),
        impactFingerprint,
        targetVersion: target.version,
      },
      requiredConfirmation:
        `CHANGE PLATFORM ROLE ${target.reference} TO ${dto.role}`,
      generatedAt: new Date().toISOString(),
    };
  }

  async updateProfile(
    actor: PlatformTeamActor,
    membershipId: string,
    dto: UpdatePlatformMemberProfileDto,
    idempotencyKeyHeader?: string,
  ) {
    const target = await this.requireTarget(membershipId);
    const isOwnerSelf =
      target.role === PlatformStaffRole.PLATFORM_OWNER &&
      target.userId === actor.userId;

    if (!isOwnerSelf) {
      this.assertCanManageTarget(actor, target.role);
    }

    this.assertNotArchived(target.status);

    const name = this.cleanRequired(
      dto.name,
      "Administrator display name is required.",
      160,
    );
    const reason = this.cleanRequired(
      dto.reason,
      "Profile-update reason is required.",
      500,
    );

    if (target.user.name.trim() === name) {
      throw new ConflictException(
        "The administrator already uses this display name.",
      );
    }

    return this.commands.execute({
      actor,
      idempotencyKeyHeader,
      action: "PLATFORM_MEMBER_PROFILE_UPDATED",
      links: {
        targetUserId: target.userId,
        targetMembershipId: target.id,
      },
      payload: {
        membershipId,
        expectedVersion: dto.expectedVersion,
        name,
        reason,
      },
      handler: async (tx) => {
        const current = await this.requireTargetTx(tx, membershipId);

        if (current.version !== dto.expectedVersion) {
          throw new ConflictException(
            "The administrator record changed in another session. Refresh and try again.",
          );
        }

        this.assertNotArchived(current.status);

        const beforeState = {
          ...this.memberState(current),
          name: current.user.name,
          email: current.user.email,
        };

        await tx.user.update({
          where: { id: current.userId },
          data: { name },
        });

        const updated = await tx.platformStaffMembership.update({
          where: { id: current.id },
          data: { version: { increment: 1 } },
          include: {
            user: true,
            sessions: {
              where: { status: PlatformSessionStatus.ACTIVE },
              select: { id: true },
            },
          },
        });

        const afterState = {
          ...this.memberState(updated),
          name: updated.user.name,
          email: updated.user.email,
        };

        await this.writeEvidence(tx, actor, {
          action: PlatformAccessEventAction.MEMBER_PROFILE_UPDATED,
          auditAction: "PLATFORM_MEMBER_PROFILE_UPDATED",
          membershipId: current.id,
          targetUserId: current.userId,
          reason,
          beforeState,
          afterState,
          metadata: {
            field: "displayName",
            emailChanged: false,
            sessionsRevoked: false,
          },
        });

        return {
          member: this.memberSnapshot(updated),
          message: "Administrator display name updated.",
        };
      },
    });
  }

  async changeRole(
    actor: PlatformTeamActor,
    membershipId: string,
    dto: ChangePlatformMemberRoleDto,
    idempotencyKeyHeader?: string,
  ) {
    const target = await this.requireTarget(membershipId);
    this.assertCanManageTarget(actor, target.role);
    this.assertNotSelf(actor, target.userId);
    this.assertNotArchived(target.status);
    this.assertCanAssignRole(actor, dto.role);
    this.requireImpactAcknowledgement(dto.impactAcknowledged);

    const impactFingerprint = this.cleanRequired(
      dto.impactFingerprint,
      "A current backend role-impact review is required.",
      80,
    );
    const requiredConfirmation =
      `CHANGE PLATFORM ROLE ${target.reference} TO ${dto.role}`;

    this.requireConfirmation(
      dto.confirmation,
      requiredConfirmation,
    );

    if (target.role === dto.role) {
      throw new ConflictException(
        "The administrator already has this platform role.",
      );
    }

    const reason = this.cleanRequired(
      dto.reason,
      "Role-change reason is required.",
      500,
    );

    return this.commands.execute({
      actor,
      idempotencyKeyHeader,
      action: "PLATFORM_MEMBER_ROLE_CHANGED",
      links: {
        targetUserId: target.userId,
        targetMembershipId: target.id,
      },
      payload: {
        membershipId,
        expectedVersion: dto.expectedVersion,
        role: dto.role,
        reason,
        confirmation: dto.confirmation,
        impactAcknowledged: dto.impactAcknowledged,
        impactFingerprint,
      },
      handler: async (tx) => {
        const current = await this.requireTargetTx(
          tx,
          membershipId,
        );

        if (current.version !== dto.expectedVersion) {
          throw new ConflictException(
            "The administrator record changed in another session. Refresh and review the latest access.",
          );
        }

        const currentRoleDefinition = this.requireRoleDefinition(
          current.role,
        );
        const proposedRoleDefinition = this.requireRoleDefinition(
          dto.role,
        );
        const currentCapabilitySet = new Set(
          currentRoleDefinition.capabilities,
        );
        const proposedCapabilitySet = new Set(
          proposedRoleDefinition.capabilities,
        );
        const currentRestrictionSet = new Set(
          currentRoleDefinition.restrictions,
        );
        const proposedRestrictionSet = new Set(
          proposedRoleDefinition.restrictions,
        );
        const addedCapabilities =
          proposedRoleDefinition.capabilities.filter(
            (item) => !currentCapabilitySet.has(item),
          );
        const removedCapabilities =
          currentRoleDefinition.capabilities.filter(
            (item) => !proposedCapabilitySet.has(item),
          );
        const addedRestrictions =
          proposedRoleDefinition.restrictions.filter(
            (item) => !currentRestrictionSet.has(item),
          );
        const removedRestrictions =
          currentRoleDefinition.restrictions.filter(
            (item) => !proposedRestrictionSet.has(item),
          );
        const transitionDirection = this.roleTransitionDirection({
          addedCapabilities,
          removedCapabilities,
          addedRestrictions,
          removedRestrictions,
        });
        const expectedImpactFingerprint = this.roleImpactFingerprint({
          reference: current.reference,
          version: current.version,
          currentRole: current.role,
          proposedRole: dto.role,
          status: current.status,
          accessExpiresAt: current.accessExpiresAt,
          currentMfaRequired:
            current.mfaRequired || this.requiresMfa(current.role),
          proposedMfaRequired: this.requiresMfa(dto.role),
          currentDefinition: currentRoleDefinition,
          proposedDefinition: proposedRoleDefinition,
        });

        if (impactFingerprint !== expectedImpactFingerprint) {
          throw new ConflictException(
            "The role-impact review is stale or does not match this transition. Generate a new review before continuing.",
          );
        }

        await this.assertFinalOwnerTransition(
          tx,
          current,
          {
            role: dto.role,
            status: current.status,
            accessExpiresAt: current.accessExpiresAt,
          },
        );

        const now = new Date();
        const beforeState = this.memberState(current);
        const updated =
          await tx.platformStaffMembership.update({
            where: { id: current.id },
            data: {
              role: dto.role,
              mfaRequired: this.requiresMfa(dto.role),
              securityVersion: { increment: 1 },
              version: { increment: 1 },
              lastActiveAt: now,
            },
            include: {
              user: true,
              sessions: {
                where: {
                  status: PlatformSessionStatus.ACTIVE,
                },
                select: { id: true },
              },
            },
          });

        await tx.user.update({
          where: { id: current.userId },
          data: {
            role: this.legacyRoleFor(dto.role),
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
            revocationReason: "Platform role changed.",
          },
        });

        const afterState = this.memberState(updated);

        await this.writeEvidence(tx, actor, {
          action:
            PlatformAccessEventAction.MEMBER_ROLE_CHANGED,
          auditAction: "PLATFORM_MEMBER_ROLE_CHANGED",
          membershipId: current.id,
          targetUserId: current.userId,
          reason,
          beforeState,
          afterState,
          metadata: {
            revokedSessionCount: revoked.count,
            confirmationMatched: true,
            impactAcknowledged: dto.impactAcknowledged,
            roleCatalogueVersion: ROLE_CATALOGUE_VERSION,
            impactFingerprint,
            transitionDirection,
            currentRole: current.role,
            proposedRole: dto.role,
            addedCapabilities,
            removedCapabilities,
            addedRestrictions,
            removedRestrictions,
            mfaRequiredBefore:
              current.mfaRequired || this.requiresMfa(current.role),
            mfaRequiredAfter: this.requiresMfa(dto.role),
            accessExpiryPreserved: true,
            lifecycleStatusPreserved: true,
            targetVersionBefore: current.version,
            targetVersionAfter: updated.version,
          },
        });

        return {
          member: this.memberSnapshot(updated),
          revokedSessionCount: revoked.count,
          reauthenticationRequired: true,
          governance: {
            roleCatalogueVersion: ROLE_CATALOGUE_VERSION,
            impactFingerprint,
            transitionDirection,
            targetVersion: updated.version,
          },
          message: "Platform role updated.",
        };
      },
    });
  }

  async suspend(
    actor: PlatformTeamActor,
    membershipId: string,
    dto: PlatformMemberLifecycleDto,
    idempotencyKeyHeader?: string,
  ) {
    return this.transitionMember({
      actor,
      membershipId,
      dto,
      idempotencyKeyHeader,
      action: "SUSPEND",
    });
  }

  async restore(
    actor: PlatformTeamActor,
    membershipId: string,
    dto: PlatformMemberLifecycleDto,
    idempotencyKeyHeader?: string,
  ) {
    return this.transitionMember({
      actor,
      membershipId,
      dto,
      idempotencyKeyHeader,
      action: "RESTORE",
    });
  }

  async archive(
    actor: PlatformTeamActor,
    membershipId: string,
    dto: PlatformMemberLifecycleDto,
    idempotencyKeyHeader?: string,
  ) {
    return this.transitionMember({
      actor,
      membershipId,
      dto,
      idempotencyKeyHeader,
      action: "ARCHIVE",
    });
  }

  async updateAccessExpiry(
    actor: PlatformTeamActor,
    membershipId: string,
    dto: UpdatePlatformAccessExpiryDto,
    idempotencyKeyHeader?: string,
  ) {
    const target = await this.requireTarget(membershipId);
    this.assertCanManageTarget(actor, target.role);
    this.assertNotSelf(actor, target.userId);
    this.assertNotArchived(target.status);

    const requiredConfirmation =
      `UPDATE ADMINISTRATOR ACCESS EXPIRY ${target.reference}`;

    this.requireImpactAcknowledgement(
      dto.impactAcknowledged,
    );
    this.requireConfirmation(
      dto.confirmation,
      requiredConfirmation,
    );

    const reason = this.cleanRequired(
      dto.reason,
      "Access-expiry reason is required.",
      500,
    );
    const accessExpiresAt = this.parseFutureOptionalDate(
      dto.accessExpiresAt,
    );

    return this.commands.execute({
      actor,
      idempotencyKeyHeader,
      action: "PLATFORM_MEMBER_ACCESS_EXPIRY_CHANGED",
      links: {
        targetUserId: target.userId,
        targetMembershipId: target.id,
      },
      payload: {
        membershipId,
        expectedVersion: dto.expectedVersion,
        accessExpiresAt:
          accessExpiresAt?.toISOString() ?? null,
        reason,
        impactAcknowledged: dto.impactAcknowledged,
        confirmation: dto.confirmation,
      },
      handler: async (tx) => {
        const current = await this.requireTargetTx(
          tx,
          membershipId,
        );

        if (current.version !== dto.expectedVersion) {
          throw new ConflictException(
            "The administrator record changed in another session. Refresh and try again.",
          );
        }

        const currentExpiry =
          current.accessExpiresAt?.getTime() ?? null;
        const nextExpiry = accessExpiresAt?.getTime() ?? null;

        if (currentExpiry === nextExpiry) {
          throw new ConflictException(
            "The administrator access expiry is already set to the requested value.",
          );
        }

        await this.assertFinalOwnerTransition(
          tx,
          current,
          {
            role: current.role,
            status: current.status,
            accessExpiresAt,
          },
        );

        const now = new Date();
        const beforeState = this.memberState(current);
        const updated =
          await tx.platformStaffMembership.update({
            where: { id: current.id },
            data: {
              accessExpiresAt,
              securityVersion: { increment: 1 },
              version: { increment: 1 },
            },
            include: {
              user: true,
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
            revocationReason:
              "Platform access expiry changed.",
          },
        });

        const afterState = this.memberState(updated);

        await this.writeEvidence(tx, actor, {
          action:
            PlatformAccessEventAction
              .MEMBER_ACCESS_EXPIRY_CHANGED,
          auditAction:
            "PLATFORM_MEMBER_ACCESS_EXPIRY_CHANGED",
          membershipId: current.id,
          targetUserId: current.userId,
          reason,
          beforeState,
          afterState,
          metadata: {
            revokedSessionCount: revoked.count,
            reauthenticationRequired: revoked.count > 0,
            impactAcknowledged: true,
            confirmationMatched: true,
          },
        });

        return {
          member: this.memberSnapshot(updated),
          previousAccessExpiresAt:
            current.accessExpiresAt?.toISOString() ?? null,
          accessExpiresAt:
            accessExpiresAt?.toISOString() ?? null,
          revokedSessionCount: revoked.count,
          reauthenticationRequired: revoked.count > 0,
          message: "Administrator access expiry updated.",
        };
      },
    });
  }

  private async transitionMember(input: {
    actor: PlatformTeamActor;
    membershipId: string;
    dto: PlatformMemberLifecycleDto;
    idempotencyKeyHeader?: string;
    action: "SUSPEND" | "RESTORE" | "ARCHIVE";
  }) {
    const target = await this.requireTarget(
      input.membershipId,
    );
    this.assertCanManageTarget(input.actor, target.role);
    this.assertNotSelf(input.actor, target.userId);

    const requiredConfirmation =
      `${input.action} PLATFORM ADMINISTRATOR ${target.reference}`;

    this.requireImpactAcknowledgement(
      input.dto.impactAcknowledged,
    );
    this.requireConfirmation(
      input.dto.confirmation,
      requiredConfirmation,
    );

    const reason = this.cleanRequired(
      input.dto.reason,
      `${this.title(input.action)} reason is required.`,
      500,
    );

    return this.commands.execute({
      actor: input.actor,
      idempotencyKeyHeader: input.idempotencyKeyHeader,
      action: `PLATFORM_MEMBER_${input.action}`,
      links: {
        targetUserId: target.userId,
        targetMembershipId: target.id,
      },
      payload: {
        membershipId: input.membershipId,
        expectedVersion: input.dto.expectedVersion,
        reason,
        impactAcknowledged: input.dto.impactAcknowledged,
        confirmation: input.dto.confirmation,
      },
      handler: async (tx) => {
        const current = await this.requireTargetTx(
          tx,
          input.membershipId,
        );

        if (current.version !== input.dto.expectedVersion) {
          throw new ConflictException(
            "The administrator record changed in another session. Refresh and try again.",
          );
        }

        this.assertNotArchived(current.status);

        const nextStatus =
          input.action === "RESTORE"
            ? PlatformStaffStatus.ACTIVE
            : input.action === "SUSPEND"
              ? PlatformStaffStatus.SUSPENDED
              : PlatformStaffStatus.ARCHIVED;

        if (
          input.action === "SUSPEND" &&
          current.status !== PlatformStaffStatus.ACTIVE
        ) {
          throw new ConflictException(
            "Only an active administrator can be suspended.",
          );
        }

        if (
          input.action === "RESTORE" &&
          current.status !== PlatformStaffStatus.SUSPENDED
        ) {
          throw new ConflictException(
            "Only a suspended administrator can be restored.",
          );
        }

        if (
          input.action === "RESTORE" &&
          current.accessExpiresAt &&
          current.accessExpiresAt.getTime() <= Date.now()
        ) {
          throw new ConflictException(
            "Update or remove the expired access deadline before restoring this administrator.",
          );
        }

        await this.assertFinalOwnerTransition(
          tx,
          current,
          {
            role: current.role,
            status: nextStatus,
            accessExpiresAt: current.accessExpiresAt,
          },
        );

        const now = new Date();
        const beforeState = this.memberState(current);
        const updated =
          await tx.platformStaffMembership.update({
            where: { id: current.id },
            data: {
              status: nextStatus,
              suspendedAt:
                input.action === "SUSPEND" ? now : null,
              suspendedByUserId:
                input.action === "SUSPEND"
                  ? input.actor.userId
                  : null,
              suspensionReason:
                input.action === "SUSPEND" ? reason : null,
              archivedAt:
                input.action === "ARCHIVE" ? now : current.archivedAt,
              archivedByUserId:
                input.action === "ARCHIVE"
                  ? input.actor.userId
                  : current.archivedByUserId,
              archiveReason:
                input.action === "ARCHIVE"
                  ? reason
                  : current.archiveReason,
              securityVersion: { increment: 1 },
              version: { increment: 1 },
            },
            include: {
              user: true,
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
            revokedByUserId: input.actor.userId,
            revocationReason:
              `Platform administrator ${input.action.toLowerCase()}.`,
          },
        });

        const eventAction =
          input.action === "SUSPEND"
            ? PlatformAccessEventAction.MEMBER_SUSPENDED
            : input.action === "RESTORE"
              ? PlatformAccessEventAction.MEMBER_RESTORED
              : PlatformAccessEventAction.MEMBER_ARCHIVED;

        const afterState = this.memberState(updated);

        await this.writeEvidence(tx, input.actor, {
          action: eventAction,
          auditAction: `PLATFORM_MEMBER_${input.action}`,
          membershipId: current.id,
          targetUserId: current.userId,
          reason,
          beforeState,
          afterState,
          metadata: {
            revokedSessionCount: revoked.count,
            reauthenticationRequired: revoked.count > 0,
            impactAcknowledged: true,
            confirmationMatched: true,
          },
        });

        return {
          member: this.memberSnapshot(updated),
          previousStatus: current.status,
          status: nextStatus,
          revokedSessionCount: revoked.count,
          reauthenticationRequired: revoked.count > 0,
          message:
            input.action === "SUSPEND"
              ? "Administrator access suspended."
              : input.action === "RESTORE"
                ? "Administrator access restored."
                : "Platform administrator archived.",
        };
      },
    });
  }

  private async requireTarget(membershipId: string) {
    const target =
      await this.prisma.platformStaffMembership.findUnique({
        where: { id: membershipId },
        include: {
          user: true,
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

  private async requireTargetTx(
    tx: Prisma.TransactionClient,
    membershipId: string,
  ) {
    const target =
      await tx.platformStaffMembership.findUnique({
        where: { id: membershipId },
        include: {
          user: true,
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

  private assertCanViewTeam(actor: PlatformTeamActor) {
    const role = String(
      actor.platformMembership?.role || "",
    ) as PlatformStaffRole;

    const canViewTeam =
      role === PlatformStaffRole.PLATFORM_OWNER ||
      role === PlatformStaffRole.SUPER_ADMIN ||
      role === PlatformStaffRole.PLATFORM_ADMIN ||
      role === PlatformStaffRole.SUPPORT_ADMIN ||
      role === PlatformStaffRole.AUDITOR;

    if (!canViewTeam) {
      throw new ForbiddenException(
        "Your platform role cannot view Administrators & access.",
      );
    }
  }

  private assertCanManageTarget(
    actor: PlatformTeamActor,
    targetRole: PlatformStaffRole,
  ) {
    const actorRole = String(
      actor.platformMembership?.role || "",
    ) as PlatformStaffRole;

    if (actorRole !== PlatformStaffRole.PLATFORM_OWNER) {
      throw new ForbiddenException(
        "Only the Platform Owner can manage platform administrators.",
      );
    }

    if (
      targetRole === PlatformStaffRole.PLATFORM_OWNER ||
      targetRole === PlatformStaffRole.SUPER_ADMIN
    ) {
      throw new ForbiddenException(
        "The protected platform authority account cannot be managed through normal administrator actions.",
      );
    }
  }

  private assertCanAssignRole(
    actor: PlatformTeamActor,
    targetRole: PlatformStaffRole,
  ) {
    const actorRole = String(
      actor.platformMembership?.role || "",
    ) as PlatformStaffRole;

    if (actorRole !== PlatformStaffRole.PLATFORM_OWNER) {
      throw new ForbiddenException(
        "Only the Platform Owner can assign platform roles.",
      );
    }

    if (!this.isAssignableRole(targetRole)) {
      throw new ForbiddenException(
        "Platform Owner and Super Admin are reserved and cannot be assigned.",
      );
    }
  }

  private assertNotSelf(
    actor: PlatformTeamActor,
    targetUserId: string,
  ) {
    if (actor.userId === targetUserId) {
      throw new ForbiddenException(
        "You cannot change your own platform role or lifecycle. Another authorised owner must perform this action.",
      );
    }
  }

  private assertNotArchived(status: PlatformStaffStatus) {
    if (status === PlatformStaffStatus.ARCHIVED) {
      throw new ConflictException(
        "Archived platform administrators are historical records and cannot be edited.",
      );
    }
  }

  private requiresMfa(role: PlatformStaffRole) {
    return (
      role === PlatformStaffRole.PLATFORM_OWNER ||
      role === PlatformStaffRole.PLATFORM_ADMIN ||
      role === PlatformStaffRole.FINANCE_ADMIN
    );
  }

  private isAssignableRole(role: PlatformStaffRole) {
    return (
      role === PlatformStaffRole.PLATFORM_ADMIN ||
      role === PlatformStaffRole.SALES_ADMIN ||
      role === PlatformStaffRole.SUPPORT_ADMIN ||
      role === PlatformStaffRole.FINANCE_ADMIN ||
      role === PlatformStaffRole.AUDITOR
    );
  }

  private async assertFinalOwnerTransition(
    tx: Prisma.TransactionClient,
    current: {
      id: string;
      role: PlatformStaffRole;
      status: PlatformStaffStatus;
      accessExpiresAt: Date | null;
    },
    next: {
      role: PlatformStaffRole;
      status: PlatformStaffStatus;
      accessExpiresAt: Date | null;
    },
  ) {
    const now = new Date();
    const currentlyActiveOwner =
      current.role === PlatformStaffRole.PLATFORM_OWNER &&
      current.status === PlatformStaffStatus.ACTIVE &&
      (!current.accessExpiresAt ||
        current.accessExpiresAt.getTime() > now.getTime());

    const remainsNonExpiringActiveOwner =
      next.role === PlatformStaffRole.PLATFORM_OWNER &&
      next.status === PlatformStaffStatus.ACTIVE &&
      next.accessExpiresAt === null;

    if (
      !currentlyActiveOwner ||
      remainsNonExpiringActiveOwner
    ) {
      return;
    }

    const otherOwners =
      await tx.platformStaffMembership.count({
        where: {
          id: { not: current.id },
          role: PlatformStaffRole.PLATFORM_OWNER,
          status: PlatformStaffStatus.ACTIVE,
          accessExpiresAt: null,
        },
      });

    if (otherOwners < 1) {
      throw new ConflictException(
        "The final active Platform Owner cannot be removed, suspended, archived or expired.",
      );
    }
  }

  private async writeEvidence(
    tx: Prisma.TransactionClient,
    actor: PlatformTeamActor,
    input: {
      action: PlatformAccessEventAction;
      auditAction: string;
      membershipId: string;
      targetUserId: string;
      reason: string;
      beforeState: Record<string, unknown>;
      afterState: Record<string, unknown>;
      metadata?: Record<string, unknown>;
    },
  ) {
    const event = await tx.platformAccessEvent.create({
      data: {
        action: input.action,
        actorUserId: actor.userId,
        actorMembershipId:
          actor.platformMembership?.id ?? null,
        targetUserId: input.targetUserId,
        targetMembershipId: input.membershipId,
        reason: input.reason,
        beforeState:
          input.beforeState as Prisma.InputJsonValue,
        afterState:
          input.afterState as Prisma.InputJsonValue,
        metadata:
          (input.metadata ?? {}) as Prisma.InputJsonValue,
      },
    });

    await tx.platformAuditLog.create({
      data: {
        actorUserId: actor.userId,
        action: input.auditAction,
        entityType: "PlatformStaffMembership",
        entityId: input.membershipId,
        description: input.auditAction
          .toLowerCase()
          .replace(/_/g, " "),
        beforeState:
          input.beforeState as Prisma.InputJsonValue,
        afterState:
          input.afterState as Prisma.InputJsonValue,
        metadata: {
          reason: input.reason,
          accessEventId: event.id,
          ...(input.metadata ?? {}),
        } as Prisma.InputJsonValue,
      },
    });
  }

  private memberSnapshot(member: any) {
    const accessExpired =
      member.status === PlatformStaffStatus.ACTIVE &&
      Boolean(member.accessExpiresAt) &&
      new Date(member.accessExpiresAt).getTime() <= Date.now();

    return {
      id: member.id,
      reference: member.reference,
      role: member.role,
      roleLabel: this.roleLabel(member.role),
      status: member.status,
      effectiveStatus: accessExpired
        ? "ACCESS_EXPIRED"
        : member.status,
      accessExpired,
      accessExpiresAt:
        member.accessExpiresAt?.toISOString?.() ??
        member.accessExpiresAt ??
        null,
      securityVersion: member.securityVersion,
      version: member.version,
      lastLoginAt:
        member.lastLoginAt?.toISOString?.() ??
        member.lastLoginAt ??
        null,
      lastActiveAt:
        member.lastActiveAt?.toISOString?.() ??
        member.lastActiveAt ??
        null,
      createdAt:
        member.createdAt?.toISOString?.() ??
        member.createdAt ??
        null,
      user: member.user
        ? {
            id: member.user.id,
            name: member.user.name,
            email: member.user.email,
            legacyRole: member.user.role,
            status: member.user.status,
          }
        : null,
      activeSessionCount: Array.isArray(member.sessions)
        ? member.sessions.length
        : 0,
      protected:
        member.role === PlatformStaffRole.PLATFORM_OWNER ||
        member.role === PlatformStaffRole.SUPER_ADMIN,
      managementLocked:
        member.status === PlatformStaffStatus.ARCHIVED ||
        member.role === PlatformStaffRole.PLATFORM_OWNER ||
        member.role === PlatformStaffRole.SUPER_ADMIN,
    };
  }

  private memberState(member: any) {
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
    };
  }

  private roleDefinitions() {
    return [
      this.roleDefinition(
        PlatformStaffRole.PLATFORM_OWNER,
        "The sole protected platform authority and recovery account.",
        "Owner only",
        false,
        ["Full platform control", "Team security", "Commercial approval"],
        ["Cannot be provisioned", "Cannot expire", "Cannot be suspended or archived"],
      ),
      this.roleDefinition(
        PlatformStaffRole.PLATFORM_ADMIN,
        "Routine control-plane operations without ownership powers.",
        "Manage operations",
        true,
        ["Clients", "Onboarding", "Referrals", "Operational reports"],
        ["No ownership", "No team role changes", "No commercial publication"],
      ),
      this.roleDefinition(
        PlatformStaffRole.SALES_ADMIN,
        "Client onboarding and referral operations.",
        "Sales operations",
        true,
        ["Client review", "Onboarding drafts", "Referrers and codes"],
        ["No activation", "No payments", "No administrator management"],
      ),
      this.roleDefinition(
        PlatformStaffRole.SUPPORT_ADMIN,
        "Read-only operational investigation and support.",
        "View only",
        true,
        ["Client visibility", "Subscription visibility", "Activity review"],
        ["No lifecycle changes", "No financial actions", "No administrator management"],
      ),
      this.roleDefinition(
        PlatformStaffRole.FINANCE_ADMIN,
        "Read-only subscription, plan and referral financial oversight.",
        "Financial review",
        true,
        [
          "Client subscription register",
          "Plan and subscription visibility",
          "Referral financial evidence",
        ],
        [
          "No mutations",
          "No administrator management",
          "No plan publication",
        ],
      ),
      this.roleDefinition(
        PlatformStaffRole.AUDITOR,
        "Independent read-only evidence review.",
        "Audit only",
        true,
        ["Audit history", "Access evidence", "Approved exports"],
        ["No mutations", "No session control", "No administrator management"],
      ),
    ];
  }

  private requireRoleDefinition(role: PlatformStaffRole) {
    const definition = this.roleDefinitions().find(
      (item) => item.role === role,
    );

    if (!definition) {
      throw new BadRequestException(
        "The selected platform role is not available.",
      );
    }

    return definition;
  }

  private roleDefinition(
    role: PlatformStaffRole,
    description: string,
    accessSummary: string,
    assignable: boolean,
    capabilities: string[],
    restrictions: string[],
  ) {
    return {
      role,
      label: this.roleLabel(role),
      description,
      accessSummary,
      assignable,
      protected: role === PlatformStaffRole.PLATFORM_OWNER,
      capabilities,
      restrictions,
    };
  }

  private roleTransitionDirection(input: {
    addedCapabilities: string[];
    removedCapabilities: string[];
    addedRestrictions: string[];
    removedRestrictions: string[];
  }) {
    const addsAuthority =
      input.addedCapabilities.length > 0 ||
      input.removedRestrictions.length > 0;
    const removesAuthority =
      input.removedCapabilities.length > 0 ||
      input.addedRestrictions.length > 0;

    if (addsAuthority && removesAuthority) {
      return "AUTHORITY_REALIGNMENT" as const;
    }

    if (addsAuthority) {
      return "PRIVILEGE_INCREASE" as const;
    }

    if (removesAuthority) {
      return "PRIVILEGE_REDUCTION" as const;
    }

    return "LATERAL_CHANGE" as const;
  }

  private roleCatalogueFingerprint(
    definitions: ReturnType<PlatformTeamMemberService["roleDefinitions"]>,
  ) {
    const canonical = JSON.stringify({
      version: ROLE_CATALOGUE_VERSION,
      roles: definitions,
    });

    return `RCF-${createHash("sha256")
      .update(canonical)
      .digest("hex")
      .slice(0, 16)
      .toUpperCase()}`;
  }

  private roleImpactFingerprint(input: {
    reference: string;
    version: number;
    currentRole: PlatformStaffRole;
    proposedRole: PlatformStaffRole;
    status: PlatformStaffStatus;
    accessExpiresAt: Date | null;
    currentMfaRequired: boolean;
    proposedMfaRequired: boolean;
    currentDefinition: ReturnType<PlatformTeamMemberService["roleDefinition"]>;
    proposedDefinition: ReturnType<PlatformTeamMemberService["roleDefinition"]>;
  }) {
    const canonical = JSON.stringify({
      catalogueVersion: ROLE_CATALOGUE_VERSION,
      reference: input.reference,
      version: input.version,
      currentRole: input.currentRole,
      proposedRole: input.proposedRole,
      status: input.status,
      accessExpiresAt: input.accessExpiresAt?.toISOString() ?? null,
      currentMfaRequired: input.currentMfaRequired,
      proposedMfaRequired: input.proposedMfaRequired,
      currentCapabilities: input.currentDefinition.capabilities,
      proposedCapabilities: input.proposedDefinition.capabilities,
      currentRestrictions: input.currentDefinition.restrictions,
      proposedRestrictions: input.proposedDefinition.restrictions,
    });

    return `RIF-${createHash("sha256")
      .update(canonical)
      .digest("hex")
      .slice(0, 20)
      .toUpperCase()}`;
  }

  private legacyRoleFor(role: PlatformStaffRole): UserRole {
    switch (role) {
      case PlatformStaffRole.PLATFORM_OWNER:
      case PlatformStaffRole.SUPER_ADMIN:
        return UserRole.SUPER_ADMIN;
      case PlatformStaffRole.SALES_ADMIN:
        return UserRole.SALES_ADMIN;
      default:
        return UserRole.SUPPORT_ADMIN;
    }
  }

  private roleLabel(role: PlatformStaffRole) {
    return String(role)
      .toLowerCase()
      .split("_")
      .map(
        (part) =>
          part.charAt(0).toUpperCase() + part.slice(1),
      )
      .join(" ");
  }

  private requireImpactAcknowledgement(
    acknowledged: boolean,
  ) {
    if (acknowledged !== true) {
      throw new BadRequestException(
        "Review and acknowledge the administrator access impact before continuing.",
      );
    }
  }

  private requireConfirmation(
    supplied: string,
    required: string,
  ) {
    if (supplied !== required) {
      throw new BadRequestException({
        code: "PLATFORM_MEMBER_CONFIRMATION_MISMATCH",
        message: `Type ${required} exactly to continue.`,
        requiredConfirmation: required,
      });
    }
  }

  private cleanRequired(
    value: string,
    message: string,
    maxLength: number,
  ) {
    const cleaned = String(value || "").trim();

    if (!cleaned) {
      throw new BadRequestException(message);
    }

    if (cleaned.length > maxLength) {
      throw new BadRequestException(
        `The value must not exceed ${maxLength} characters.`,
      );
    }

    return cleaned;
  }

  private cleanNullable(
    value: string | undefined,
    maxLength: number,
  ) {
    const cleaned = String(value || "").trim();

    if (!cleaned) return null;

    if (cleaned.length > maxLength) {
      throw new BadRequestException(
        `The value must not exceed ${maxLength} characters.`,
      );
    }

    return cleaned;
  }

  private parseFutureOptionalDate(
    value: string | null | undefined,
  ) {
    if (!value) return null;

    const parsed = new Date(value);

    if (
      !Number.isFinite(parsed.getTime()) ||
      parsed.getTime() <= Date.now()
    ) {
      throw new BadRequestException(
        "Access expiry must be in the future.",
      );
    }

    return parsed;
  }

  private title(value: string) {
    return value.charAt(0) + value.slice(1).toLowerCase();
  }
}
