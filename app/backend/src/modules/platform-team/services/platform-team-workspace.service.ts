import { createHash } from "crypto";
import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import {
  PlatformAccessEventAction,
  PlatformSessionStatus,
  PlatformStaffInvitationStatus,
  PlatformStaffRole,
  PlatformStaffStatus,
  Prisma,
} from "@prisma/client";
import {
  buildPaginationMeta,
  parsePagination,
  resolvePaginationForTotal,
} from "../../../common/utils/pagination.util";
import { PrismaService } from "../../../database/prisma/prisma.service";
import {
  PlatformTeamActivityQueryDto,
  PlatformTeamSessionQueryDto,
  type PlatformActivityOutcome,
  type PlatformActivityResource,
} from "../dto/platform-team-workspace-query.dto";
import {
  PlatformAccessCommandService,
  PlatformTeamActor,
} from "./platform-access-command.service";

type WorkspaceActor = PlatformTeamActor & {
  sessionId?: string | null;
};

@Injectable()
export class PlatformTeamWorkspaceService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly commands: PlatformAccessCommandService,
  ) {}

  async getOverview(actor: PlatformTeamActor) {
    this.assertCanViewTeam(actor);
    const now = new Date();

    const [
      totalMembers,
      activeMembers,
      suspendedMembers,
      archivedMembers,
      pendingInvitations,
      activeSessions,
      recentEvents,
      activeOwners,
      nonArchivedLegacySuperAdmins,
    ] = await this.prisma.$transaction([
      this.prisma.platformStaffMembership.count(),
      this.prisma.platformStaffMembership.count({
        where: {
          status: PlatformStaffStatus.ACTIVE,
          OR: [
            { accessExpiresAt: null },
            { accessExpiresAt: { gt: now } },
          ],
        },
      }),
      this.prisma.platformStaffMembership.count({
        where: { status: PlatformStaffStatus.SUSPENDED },
      }),
      this.prisma.platformStaffMembership.count({
        where: { status: PlatformStaffStatus.ARCHIVED },
      }),
      this.prisma.platformStaffInvitation.count({
        where: {
          status: PlatformStaffInvitationStatus.PENDING,
          expiresAt: { gt: now },
        },
      }),
      this.prisma.platformSession.count({
        where: {
          status: PlatformSessionStatus.ACTIVE,
          expiresAt: { gt: now },
        },
      }),
      this.prisma.platformAccessEvent.count({
        where: {
          createdAt: {
            gte: new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000),
          },
        },
      }),
      this.prisma.platformStaffMembership.count({
        where: {
          role: PlatformStaffRole.PLATFORM_OWNER,
          status: PlatformStaffStatus.ACTIVE,
        },
      }),
      this.prisma.platformStaffMembership.count({
        where: {
          role: PlatformStaffRole.SUPER_ADMIN,
          status: { not: PlatformStaffStatus.ARCHIVED },
        },
      }),
    ]);

    return {
      members: {
        total: totalMembers,
        active: activeMembers,
        suspended: suspendedMembers,
        archived: archivedMembers,
      },
      invitations: { pending: pendingInvitations },
      sessions: { active: activeSessions },
      activity: { lastSevenDays: recentEvents },
      authority: {
        mode: "SINGLE_OWNER",
        activeOwners,
        nonArchivedLegacySuperAdmins,
        healthy:
          activeOwners === 1 &&
          nonArchivedLegacySuperAdmins === 0,
      },
      currentMember: actor.platformMembership
        ? {
            id: actor.platformMembership.id,
            reference: actor.platformMembership.reference,
            role: actor.platformMembership.role,
            status: actor.platformMembership.status,
            accessExpiresAt: actor.platformMembership.accessExpiresAt,
          }
        : null,
      generatedAt: now.toISOString(),
    };
  }

  async listSessions(
    actor: WorkspaceActor,
    query: PlatformTeamSessionQueryDto,
  ) {
    this.assertCanViewTeam(actor);
    const parsed = parsePagination(query, {
      defaultPageSize: 25,
      maxPageSize: 100,
    });
    const search = this.cleanNullable(query.search, 120);
    const now = new Date();
    const conditions: Prisma.PlatformSessionWhereInput[] = [];

    if (query.status === PlatformSessionStatus.ACTIVE) {
      conditions.push({
        status: PlatformSessionStatus.ACTIVE,
        expiresAt: { gt: now },
      });
    } else if (query.status === PlatformSessionStatus.EXPIRED) {
      conditions.push({
        OR: [
          { status: PlatformSessionStatus.EXPIRED },
          {
            status: PlatformSessionStatus.ACTIVE,
            expiresAt: { lte: now },
          },
        ],
      });
    } else if (query.status) {
      conditions.push({ status: query.status });
    }

    if (search) {
      conditions.push({
        OR: [
          { reference: { contains: search, mode: "insensitive" } },
          { deviceLabel: { contains: search, mode: "insensitive" } },
          { ipAddress: { contains: search, mode: "insensitive" } },
          {
            membership: {
              user: {
                OR: [
                  { name: { contains: search, mode: "insensitive" } },
                  { email: { contains: search, mode: "insensitive" } },
                ],
              },
            },
          },
        ],
      });
    }

    const where: Prisma.PlatformSessionWhereInput = {
      ...(query.membershipId ? { membershipId: query.membershipId } : {}),
      ...(conditions.length ? { AND: conditions } : {}),
    };

    const total = await this.prisma.platformSession.count({ where });
    const page = resolvePaginationForTotal(parsed, total);
    const rows = await this.prisma.platformSession.findMany({
      where,
      orderBy: [{ lastSeenAt: "desc" }, { createdAt: "desc" }],
      skip: page.skip,
      take: page.pageSize,
      include: {
        membership: {
          include: {
            user: {
              select: { id: true, name: true, email: true },
            },
          },
        },
      },
    });

    const items = rows.map((row) => ({
      reference: row.reference,
      status:
        row.status === PlatformSessionStatus.ACTIVE &&
        row.expiresAt.getTime() <= now.getTime()
          ? PlatformSessionStatus.EXPIRED
          : row.status,
      deviceLabel: row.deviceLabel,
      userAgent: row.userAgent,
      ipAddress: row.ipAddress,
      createdAt: row.createdAt,
      expiresAt: row.expiresAt,
      lastSeenAt: row.lastSeenAt,
      revokedAt: row.revokedAt,
      revocationReason: row.revocationReason,
      current: row.sessionId === String(actor.sessionId || ""),
      member: {
        id: row.membership.id,
        reference: row.membership.reference,
        role: row.membership.role,
        roleLabel: this.roleLabel(row.membership.role),
        status: row.membership.status,
        user: row.membership.user,
      },
    }));

    return {
      items,
      meta: buildPaginationMeta({
        page: page.page,
        pageSize: page.pageSize,
        total,
        itemCount: items.length,
      }),
      generatedAt: now.toISOString(),
    };
  }

  async listActivity(
    actor: PlatformTeamActor,
    query: PlatformTeamActivityQueryDto,
  ) {
    this.assertCanViewTeam(actor);
    const parsed = parsePagination(query, {
      defaultPageSize: 25,
      maxPageSize: 100,
    });
    const search = this.cleanNullable(query.search, 120);
    const createdAt = this.resolveActivityDateRange(query.from, query.to);
    const outcomeActions = query.outcome
      ? this.actionsForOutcome(query.outcome)
      : null;
    const resourceActions = query.resource
      ? this.actionsForResource(query.resource)
      : null;
    const actionFilters = [outcomeActions, resourceActions]
      .filter((value): value is PlatformAccessEventAction[] => Boolean(value))
      .reduce<PlatformAccessEventAction[] | null>((current, next) => {
        if (!current) return next;
        const allowed = new Set(next);
        return current.filter((action) => allowed.has(action));
      }, null);

    const conditions: Prisma.PlatformAccessEventWhereInput[] = [];

    if (query.action) {
      conditions.push({ action: query.action });
    }
    if (actionFilters) {
      conditions.push({ action: { in: actionFilters } });
    }
    if (createdAt) {
      conditions.push({ createdAt });
    }
    if (query.membershipId) {
      conditions.push({
        OR: [
          { actorMembershipId: query.membershipId },
          { targetMembershipId: query.membershipId },
        ],
      });
    }
    if (query.actorMembershipId) {
      conditions.push({ actorMembershipId: query.actorMembershipId });
    }
    if (query.targetMembershipId) {
      conditions.push({ targetMembershipId: query.targetMembershipId });
    }
    if (search) {
      conditions.push({
        OR: [
          { reason: { contains: search, mode: "insensitive" } },
          {
            actorMembership: {
              user: {
                OR: [
                  { name: { contains: search, mode: "insensitive" } },
                  { email: { contains: search, mode: "insensitive" } },
                ],
              },
            },
          },
          {
            targetMembership: {
              user: {
                OR: [
                  { name: { contains: search, mode: "insensitive" } },
                  { email: { contains: search, mode: "insensitive" } },
                ],
              },
            },
          },
          {
            invitation: {
              OR: [
                { reference: { contains: search, mode: "insensitive" } },
                { name: { contains: search, mode: "insensitive" } },
                { email: { contains: search, mode: "insensitive" } },
              ],
            },
          },
          {
            session: {
              OR: [
                { reference: { contains: search, mode: "insensitive" } },
                { deviceLabel: { contains: search, mode: "insensitive" } },
              ],
            },
          },
        ],
      });
    }

    const where: Prisma.PlatformAccessEventWhereInput = conditions.length
      ? { AND: conditions }
      : {};

    const total = await this.prisma.platformAccessEvent.count({ where });
    const page = resolvePaginationForTotal(parsed, total);
    const rows = await this.prisma.platformAccessEvent.findMany({
      where,
      orderBy: [{ createdAt: "desc" }],
      skip: page.skip,
      take: page.pageSize,
      include: {
        actorMembership: {
          include: { user: { select: { name: true, email: true } } },
        },
        targetMembership: {
          include: { user: { select: { name: true, email: true } } },
        },
        invitation: {
          select: {
            reference: true,
            name: true,
            email: true,
            role: true,
            status: true,
          },
        },
        session: {
          select: {
            reference: true,
            deviceLabel: true,
            ipAddress: true,
          },
        },
      },
    });

    const items = rows.map((row) => {
      const outcome = this.activityOutcome(row.action);
      const resource = this.activityResource(row.action);
      const safeMetadata = this.sanitizeActivityEvidence(row.metadata);

      return {
        reference: this.activityFingerprint(row.id),
        action: row.action,
        actionLabel: this.actionLabel(row.action),
        outcome,
        resource,
        reason: row.reason,
        summary: this.activitySummary(row.action, row.reason),
        beforeState: this.sanitizeActivityEvidence(row.beforeState),
        afterState: this.sanitizeActivityEvidence(row.afterState),
        metadata: safeMetadata,
        createdAt: row.createdAt,
        actor: row.actorMembership
          ? {
              reference: row.actorMembership.reference,
              role: row.actorMembership.role,
              roleLabel: this.roleLabel(row.actorMembership.role),
              name: row.actorMembership.user.name,
              email: row.actorMembership.user.email,
            }
          : null,
        target: row.targetMembership
          ? {
              reference: row.targetMembership.reference,
              role: row.targetMembership.role,
              roleLabel: this.roleLabel(row.targetMembership.role),
              name: row.targetMembership.user.name,
              email: row.targetMembership.user.email,
            }
          : null,
        invitation: row.invitation,
        session: row.session
          ? {
              fingerprint: this.sessionReferenceFingerprint(
                row.session.reference,
              ),
              deviceLabel: row.session.deviceLabel,
              network: this.maskNetworkEvidence(row.session.ipAddress),
            }
          : null,
      };
    });

    return {
      items,
      meta: buildPaginationMeta({
        page: page.page,
        pageSize: page.pageSize,
        total,
        itemCount: items.length,
      }),
      filters: {
        search,
        action: query.action ?? null,
        outcome: query.outcome ?? null,
        resource: query.resource ?? null,
        actorMembershipId: query.actorMembershipId ?? null,
        targetMembershipId: query.targetMembershipId ?? null,
        from: query.from ?? null,
        to: query.to ?? null,
      },
      generatedAt: new Date().toISOString(),
    };
  }

  async revokeSession(
    actor: WorkspaceActor,
    sessionReference: string,
    reasonValue: string,
    idempotencyKeyHeader?: string,
  ) {
    const reason = this.cleanRequired(reasonValue, 500);
    const current = await this.prisma.platformSession.findUnique({
      where: { reference: sessionReference },
      include: { membership: true },
    });

    if (!current) {
      throw new NotFoundException("Platform session was not found.");
    }

    this.assertCanManageTarget(actor, current.membership.role);

    const actorSessionId = String(actor.sessionId || "").trim();
    if (actorSessionId && current.sessionId === actorSessionId) {
      throw new BadRequestException({
        code: "PLATFORM_CURRENT_SESSION_PROTECTED",
        message:
          "The current verified session cannot be revoked from Team & access. Use Sign out from the account menu.",
      });
    }

    return this.commands.execute({
      actor,
      idempotencyKeyHeader,
      action: "PLATFORM_SESSION_REVOKED_BY_ADMIN",
      links: {
        targetUserId: current.userId,
        targetMembershipId: current.membershipId,
      },
      payload: { sessionReference, reason },
      handler: async (tx) => {
        const session = await tx.platformSession.findUnique({
          where: { reference: sessionReference },
        });

        if (!session) {
          throw new NotFoundException("Platform session was not found.");
        }

        if (session.status !== PlatformSessionStatus.ACTIVE) {
          return {
            message: "Platform session is already inactive.",
            sessionReference: session.reference,
            revoked: false,
          };
        }

        const now = new Date();
        const updated = await tx.platformSession.update({
          where: { id: session.id },
          data: {
            status: PlatformSessionStatus.REVOKED,
            revokedAt: now,
            revokedByUserId: actor.userId,
            revocationReason: reason,
          },
          select: { reference: true, status: true, revokedAt: true },
        });

        const event = await tx.platformAccessEvent.create({
          data: {
            action: PlatformAccessEventAction.SESSION_REVOKED,
            actorUserId: actor.userId,
            actorMembershipId: actor.platformMembership?.id ?? null,
            targetUserId: session.userId,
            targetMembershipId: session.membershipId,
            sessionId: session.id,
            reason,
            afterState: {
              reference: updated.reference,
              status: updated.status,
              revokedAt: updated.revokedAt?.toISOString() ?? null,
            },
            metadata: { administratorInitiated: true },
          },
        });

        await tx.platformAuditLog.create({
          data: {
            actorUserId: actor.userId,
            action: "PLATFORM_SESSION_REVOKED_BY_ADMIN",
            entityType: "PlatformSession",
            entityId: session.id,
            description: `Platform session ${session.reference} revoked by an administrator.`,
            metadata: {
              reason,
              targetMembershipId: session.membershipId,
              accessEventId: event.id,
            },
          },
        });

        return {
          message: "Platform session revoked.",
          sessionReference: updated.reference,
          revoked: true,
        };
      },
    });
  }

  async revokeMemberSessions(
    actor: WorkspaceActor,
    membershipId: string,
    input: { reason: string; confirmation: string },
    idempotencyKeyHeader?: string,
  ) {
    const target = await this.prisma.platformStaffMembership.findUnique({
      where: { id: membershipId },
      include: { user: { select: { id: true } } },
    });

    if (!target) {
      throw new NotFoundException("Platform team member was not found.");
    }

    this.assertCanManageTarget(actor, target.role);
    const requiredConfirmation =
      `REVOKE PLATFORM SESSIONS ${target.reference}`;

    if (input.confirmation !== requiredConfirmation) {
      throw new BadRequestException({
        code: "PLATFORM_SESSION_CONFIRMATION_MISMATCH",
        message: `Type ${requiredConfirmation} exactly to continue.`,
        requiredConfirmation,
      });
    }

    const reason = this.cleanRequired(input.reason, 500);
    const actorSessionId = String(actor.sessionId || "").trim();
    const isCurrentMember = target.id === actor.platformMembership?.id;

    if (isCurrentMember && !actorSessionId) {
      throw new BadRequestException({
        code: "PLATFORM_CURRENT_SESSION_UNAVAILABLE",
        message:
          "The current verified session could not be identified. Sign in again before revoking your other sessions.",
      });
    }

    return this.commands.execute({
      actor,
      idempotencyKeyHeader,
      action: "PLATFORM_MEMBER_SESSIONS_REVOKED",
      links: {
        targetUserId: target.userId,
        targetMembershipId: target.id,
      },
      payload: { membershipId, reason, confirmation: input.confirmation },
      handler: async (tx) => {
        const now = new Date();
        const changed = await tx.platformSession.updateMany({
          where: {
            membershipId,
            status: PlatformSessionStatus.ACTIVE,
            ...(isCurrentMember
              ? { sessionId: { not: actorSessionId } }
              : {}),
          },
          data: {
            status: PlatformSessionStatus.REVOKED,
            revokedAt: now,
            revokedByUserId: actor.userId,
            revocationReason: reason,
          },
        });

        const event = await tx.platformAccessEvent.create({
          data: {
            action: PlatformAccessEventAction.ALL_SESSIONS_REVOKED,
            actorUserId: actor.userId,
            actorMembershipId: actor.platformMembership?.id ?? null,
            targetUserId: target.userId,
            targetMembershipId: target.id,
            reason,
            metadata: {
              revokedSessionCount: changed.count,
              administratorInitiated: true,
              currentSessionPreserved: isCurrentMember,
            },
          },
        });

        await tx.platformAuditLog.create({
          data: {
            actorUserId: actor.userId,
            action: "PLATFORM_MEMBER_SESSIONS_REVOKED",
            entityType: "PlatformStaffMembership",
            entityId: target.id,
            description: `All active sessions revoked for ${target.reference}.`,
            metadata: {
              reason,
              revokedSessionCount: changed.count,
              accessEventId: event.id,
            },
          },
        });

        return {
          message: isCurrentMember
            ? "All other active sessions were revoked. The current verified session was preserved."
            : "All active sessions for the member were revoked.",
          revokedSessionCount: changed.count,
          currentSessionPreserved: isCurrentMember,
          memberReference: target.reference,
        };
      },
    });
  }

  private resolveActivityDateRange(from?: string, to?: string) {
    if (!from && !to) return null;

    const fromDate = from ? new Date(from) : null;
    const toDate = to ? new Date(to) : null;

    if (fromDate && Number.isNaN(fromDate.getTime())) {
      throw new BadRequestException("Activity start date is invalid.");
    }
    if (toDate && Number.isNaN(toDate.getTime())) {
      throw new BadRequestException("Activity end date is invalid.");
    }
    if (fromDate && toDate && fromDate.getTime() > toDate.getTime()) {
      throw new BadRequestException(
        "Activity start date must not be after the end date.",
      );
    }
    if (
      fromDate &&
      toDate &&
      toDate.getTime() - fromDate.getTime() > 366 * 24 * 60 * 60 * 1000
    ) {
      throw new BadRequestException(
        "Activity date range cannot exceed 366 days.",
      );
    }

    return {
      ...(fromDate ? { gte: fromDate } : {}),
      ...(toDate ? { lte: toDate } : {}),
    };
  }

  private actionsForOutcome(outcome: PlatformActivityOutcome) {
    return Object.values(PlatformAccessEventAction).filter(
      (action) => this.activityOutcome(action) === outcome,
    );
  }

  private actionsForResource(resource: PlatformActivityResource) {
    return Object.values(PlatformAccessEventAction).filter(
      (action) => this.activityResource(action) === resource,
    );
  }

  private activityOutcome(
    action: PlatformAccessEventAction,
  ): PlatformActivityOutcome {
    if (
      action === PlatformAccessEventAction.LOGIN_FAILED ||
      action === PlatformAccessEventAction.MFA_CHALLENGE_FAILED
    ) {
      return "FAILURE";
    }

    if (
      action === PlatformAccessEventAction.LOGIN_LOCKED ||
      action === PlatformAccessEventAction.SESSION_REVOKED ||
      action === PlatformAccessEventAction.ALL_SESSIONS_REVOKED ||
      action === PlatformAccessEventAction.INVITATION_REVOKED ||
      action === PlatformAccessEventAction.MEMBER_SUSPENDED ||
      action === PlatformAccessEventAction.MEMBER_ARCHIVED ||
      action === PlatformAccessEventAction.MEMBER_ACCESS_EXPIRY_CHANGED ||
      action === PlatformAccessEventAction.PASSWORD_CHANGED ||
      action === PlatformAccessEventAction.MEMBER_ROLE_CHANGED
    ) {
      return "WARNING";
    }

    return "SUCCESS";
  }

  private activityResource(
    action: PlatformAccessEventAction,
  ): PlatformActivityResource {
    const value = String(action);
    if (value.startsWith("MFA_")) return "MFA";
    if (value.includes("SESSION")) return "SESSION";
    if (value.includes("INVITATION") || value === "MEMBER_INVITED") {
      return "INVITATION";
    }
    if (value === "OWNER_BOOTSTRAPPED") return "OWNERSHIP";
    if (
      value === "LOGIN_FAILED" ||
      value === "LOGIN_LOCKED" ||
      value === "PASSWORD_CHANGED"
    ) {
      return "AUTHENTICATION";
    }
    return "MEMBER";
  }

  private activitySummary(
    action: PlatformAccessEventAction,
    reason: string | null,
  ) {
    const cleaned = this.cleanNullable(reason, 240);
    if (cleaned) return cleaned;
    return `${this.actionLabel(action)} was recorded by the platform security service.`;
  }

  private activityFingerprint(eventId: string) {
    const digest = createHash("sha256").update(eventId).digest("hex");
    return `EVT-${digest.slice(0, 12).toUpperCase()}`;
  }

  private sessionReferenceFingerprint(reference: string) {
    const digest = createHash("sha256").update(reference).digest("hex");
    return `SES-${digest.slice(0, 10).toUpperCase()}`;
  }

  private maskNetworkEvidence(ipAddress: string | null) {
    const value = String(ipAddress || "").trim();
    if (!value) {
      return { label: "Not recorded", address: null };
    }

    const normalized = value.toLowerCase();
    if (
      normalized === "127.0.0.1" ||
      normalized === "::1" ||
      normalized === "localhost" ||
      normalized.startsWith("::ffff:127.")
    ) {
      return { label: "Local device", address: "Local" };
    }

    const ipv4 = value.match(
      /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/,
    );
    if (ipv4) {
      return {
        label: "Network address recorded",
        address: `${ipv4[1]}.${ipv4[2]}.x.x`,
      };
    }

    if (value.includes(":")) {
      const segments = value.split(":").filter(Boolean);
      return {
        label: "IPv6 address recorded",
        address: segments.length
          ? `${segments.slice(0, 2).join(":")}::...`
          : "IPv6",
      };
    }

    return { label: "Network address recorded", address: "Masked" };
  }

  private sanitizeActivityEvidence(value: Prisma.JsonValue | null) {
    const blockedKeys = new Set([
      "id",
      "userid",
      "membershipid",
      "actormembershipid",
      "targetmembershipid",
      "invitationid",
      "sessionid",
      "jwtid",
      "securityversion",
      "tokenhash",
      "tokendigest",
      "rawtoken",
      "secret",
      "encryptedsecret",
      "secretiv",
      "secretauthtag",
      "codehash",
      "password",
      "passwordhash",
      "submittedcode",
      "accesstoken",
      "refreshtoken",
    ]);

    const visit = (input: unknown, depth: number): unknown => {
      if (depth > 5) return "[nested evidence omitted]";
      if (
        input === null ||
        typeof input === "string" ||
        typeof input === "number" ||
        typeof input === "boolean"
      ) {
        return input;
      }
      if (Array.isArray(input)) {
        return input.slice(0, 50).map((item) => visit(item, depth + 1));
      }
      if (typeof input !== "object") return String(input);

      const output: Record<string, unknown> = {};
      for (const [key, item] of Object.entries(input)) {
        const normalizedKey = key.toLowerCase().replace(/[^a-z0-9]/g, "");
        if (blockedKeys.has(normalizedKey)) continue;
        if (
          normalizedKey.includes("secret") ||
          normalizedKey.includes("password") ||
          normalizedKey.includes("tokenhash") ||
          normalizedKey.includes("codehash")
        ) {
          continue;
        }
        output[key] = visit(item, depth + 1);
      }
      return output;
    };

    return value === null ? null : visit(value, 0);
  }

  private assertCanViewTeam(actor: PlatformTeamActor) {
    const role = String(
      actor.platformMembership?.role || "",
    ) as PlatformStaffRole;
    const allowed =
      role === PlatformStaffRole.PLATFORM_OWNER ||
      role === PlatformStaffRole.SUPER_ADMIN ||
      role === PlatformStaffRole.PLATFORM_ADMIN ||
      role === PlatformStaffRole.SUPPORT_ADMIN ||
      role === PlatformStaffRole.AUDITOR;

    if (!allowed) {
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
        "Only the Platform Owner can manage platform sessions.",
      );
    }

    if (targetRole === PlatformStaffRole.SUPER_ADMIN) {
      throw new ForbiddenException(
        "Legacy Super Admin sessions cannot be managed through the normal workspace.",
      );
    }
  }

  private roleRank(role: PlatformStaffRole) {
    const ranks: Record<PlatformStaffRole, number> = {
      [PlatformStaffRole.PLATFORM_OWNER]: 100,
      [PlatformStaffRole.SUPER_ADMIN]: 90,
      [PlatformStaffRole.PLATFORM_ADMIN]: 70,
      [PlatformStaffRole.FINANCE_ADMIN]: 60,
      [PlatformStaffRole.SALES_ADMIN]: 50,
      [PlatformStaffRole.SUPPORT_ADMIN]: 40,
      [PlatformStaffRole.AUDITOR]: 10,
    };
    return ranks[role] ?? 0;
  }

  private roleLabel(role: PlatformStaffRole) {
    return String(role)
      .toLowerCase()
      .split("_")
      .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
      .join(" ");
  }

  private actionLabel(action: PlatformAccessEventAction) {
    return String(action)
      .toLowerCase()
      .split("_")
      .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
      .join(" ");
  }

  private cleanNullable(value: unknown, max: number) {
    const cleaned = String(value ?? "").trim();
    if (!cleaned) return null;
    return cleaned.slice(0, max);
  }

  private cleanRequired(value: unknown, max: number) {
    const cleaned = String(value ?? "").trim();
    if (cleaned.length < 8) {
      throw new BadRequestException("A clear reason is required.");
    }
    if (cleaned.length > max) {
      throw new BadRequestException(
        `Reason must be ${max} characters or fewer.`,
      );
    }
    return cleaned;
  }
}
