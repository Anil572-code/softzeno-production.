import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import {
  PlatformAccessEventAction,
  PlatformStaffInvitationStatus,
  PlatformStaffRole,
  PlatformStaffStatus,
  Prisma,
  UserRole,
  UserStatus,
} from "@prisma/client";
import { createHash, randomBytes, randomUUID } from "crypto";
import * as bcrypt from "bcrypt";
import {
  buildPaginationMeta,
  parsePagination,
  resolvePaginationForTotal,
} from "../../../common/utils/pagination.util";
import { PrismaService } from "../../../database/prisma/prisma.service";
import { AcceptPlatformInvitationDto } from "../dto/accept-platform-invitation.dto";
import { CreatePlatformInvitationDto } from "../dto/create-platform-invitation.dto";
import { PlatformInvitationQueryDto } from "../dto/platform-team-query.dto";
import { ReissuePlatformInvitationDto } from "../dto/reissue-platform-invitation.dto";
import { RevokePlatformInvitationDto } from "../dto/revoke-platform-invitation.dto";
import {
  PlatformAccessCommandService,
  PlatformTeamActor,
} from "./platform-access-command.service";

const INVITATION_LIFETIME_MS = 48 * 60 * 60 * 1000;

@Injectable()
export class PlatformStaffInvitationService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly commands: PlatformAccessCommandService,
  ) {}

  async listInvitations(
    actor: PlatformTeamActor,
    query: PlatformInvitationQueryDto,
  ) {
    this.assertCanViewTeam(actor);

    const parsed = parsePagination(query, {
      defaultPageSize: 25,
      maxPageSize: 100,
    });
    const search = this.cleanNullable(query.search, 120);
    const now = new Date();
    const effectiveStatusWhere: Prisma.PlatformStaffInvitationWhereInput =
      query.status === PlatformStaffInvitationStatus.PENDING
        ? {
            status: PlatformStaffInvitationStatus.PENDING,
            expiresAt: { gt: now },
          }
        : query.status === PlatformStaffInvitationStatus.EXPIRED
          ? {
              OR: [
                { status: PlatformStaffInvitationStatus.EXPIRED },
                {
                  status: PlatformStaffInvitationStatus.PENDING,
                  expiresAt: { lte: now },
                },
              ],
            }
          : query.status
            ? { status: query.status }
            : {};

    const where: Prisma.PlatformStaffInvitationWhereInput = {
      ...(query.role ? { role: query.role } : {}),
      ...effectiveStatusWhere,
      ...(search
        ? {
            OR: [
              { reference: { contains: search, mode: "insensitive" } },
              { email: { contains: search, mode: "insensitive" } },
              { name: { contains: search, mode: "insensitive" } },
            ],
          }
        : {}),
    };

    const total = await this.prisma.platformStaffInvitation.count({ where });
    const page = resolvePaginationForTotal(parsed, total);
    const rows = await this.prisma.platformStaffInvitation.findMany({
      where,
      orderBy: [{ createdAt: "desc" }],
      skip: page.skip,
      take: page.pageSize,
      select: {
        id: true,
        reference: true,
        email: true,
        name: true,
        role: true,
        status: true,
        inviteNote: true,
        accessExpiresAt: true,
        expiresAt: true,
        acceptedAt: true,
        revokedAt: true,
        revocationReason: true,
        createdByUserId: true,
        resendOfInvitationId: true,
        createdAt: true,
        updatedAt: true,
      },
    });

    const nowTimestamp = now.getTime();
    const items = rows.map((row) => ({
      ...row,
      effectiveStatus:
        row.status === PlatformStaffInvitationStatus.PENDING &&
        row.expiresAt.getTime() <= nowTimestamp
          ? PlatformStaffInvitationStatus.EXPIRED
          : row.status,
      secureLinkAvailable: false,
    }));

    const [allCount, pendingCount, acceptedCount, revokedCount, expiredCount] =
      await Promise.all([
        this.prisma.platformStaffInvitation.count(),
        this.prisma.platformStaffInvitation.count({
          where: {
            status: PlatformStaffInvitationStatus.PENDING,
            expiresAt: { gt: now },
          },
        }),
        this.prisma.platformStaffInvitation.count({
          where: { status: PlatformStaffInvitationStatus.ACCEPTED },
        }),
        this.prisma.platformStaffInvitation.count({
          where: { status: PlatformStaffInvitationStatus.REVOKED },
        }),
        this.prisma.platformStaffInvitation.count({
          where: {
            OR: [
              { status: PlatformStaffInvitationStatus.EXPIRED },
              {
                status: PlatformStaffInvitationStatus.PENDING,
                expiresAt: { lte: now },
              },
            ],
          },
        }),
      ]);

    return {
      items,
      summary: {
        total: allCount,
        pending: pendingCount,
        accepted: acceptedCount,
        revoked: revokedCount,
        expired: expiredCount,
      },
      meta: buildPaginationMeta({
        page: page.page,
        pageSize: page.pageSize,
        total,
        itemCount: items.length,
      }),
      generatedAt: new Date().toISOString(),
    };
  }

  async createInvitation(
    actor: PlatformTeamActor,
    dto: CreatePlatformInvitationDto,
    idempotencyKeyHeader?: string,
  ) {
    this.assertCanInviteRole(actor, dto.role);

    const idempotencyKey =
      this.commands.requireIdempotencyKey(idempotencyKeyHeader);
    const name = this.cleanRequired(
      dto.name,
      "Administrator name is required.",
      160,
    );
    const normalizedEmail = this.normalizeEmail(dto.email);
    const requiredConfirmation =
      `PROVISION PLATFORM ADMINISTRATOR ${normalizedEmail}`;
    this.requireImpactAcknowledgement(dto.impactAcknowledged);
    this.requireConfirmation(dto.confirmation, requiredConfirmation);
    const reason = this.cleanRequired(
      dto.reason,
      "Provisioning reason is required.",
      500,
    );
    const inviteNote = this.cleanNullable(dto.inviteNote, 500);
    const accessExpiresAt = this.parseFutureOptionalDate(
      dto.accessExpiresAt,
      "Access expiry must be in the future.",
    );
    const requestFingerprint = this.commands.fingerprintPayload({
      action: "PLATFORM_MEMBER_INVITED",
      actorUserId: actor.userId,
      name,
      normalizedEmail,
      role: dto.role,
      accessExpiresAt: accessExpiresAt?.toISOString() ?? null,
      inviteNote,
      reason,
      confirmation: dto.confirmation,
      impactAcknowledged: dto.impactAcknowledged,
    });

    const replay = await this.prisma.platformAccessCommandReceipt.findUnique({
      where: { idempotencyKey },
      select: {
        actorUserId: true,
        requestFingerprint: true,
        response: true,
      },
    });

    if (replay) {
      this.commands.assertReplayMatches(
        replay,
        actor.userId,
        requestFingerprint,
      );

      return {
        ...(replay.response as unknown as Record<string, unknown>),
        secureLinkAvailable: false,
        setupUrlPath: null,
        message:
          "Administrator access is already provisioned. Issue a new activation link to replace it.",
      };
    }

    const rawToken = randomBytes(32).toString("base64url");
    const tokenHash = this.hashToken(rawToken);
    const now = new Date();
    const expiresAt = new Date(now.getTime() + INVITATION_LIFETIME_MS);
    const reference = this.makeReference("PTI");
    const setupUrlPath =
      `/activate-platform-staff?token=${encodeURIComponent(rawToken)}`;

    const result = await this.prisma.$transaction(
      async (tx) => {
        const transactionReplay =
          await tx.platformAccessCommandReceipt.findUnique({
            where: { idempotencyKey },
            select: {
              actorUserId: true,
              requestFingerprint: true,
              response: true,
            },
          });

        if (transactionReplay) {
          this.commands.assertReplayMatches(
            transactionReplay,
            actor.userId,
            requestFingerprint,
          );

          return {
            stored: transactionReplay.response as unknown as Record<string, unknown>,
            replay: true,
          };
        }

        await tx.platformStaffInvitation.updateMany({
          where: {
            normalizedEmail,
            status: PlatformStaffInvitationStatus.PENDING,
            expiresAt: { lte: now },
          },
          data: {
            status: PlatformStaffInvitationStatus.EXPIRED,
          },
        });

        const existingUser = await tx.user.findUnique({
          where: { email: normalizedEmail },
          select: {
            id: true,
            businessId: true,
          },
        });

        if (existingUser) {
          throw new ConflictException(
            existingUser.businessId
              ? "This email belongs to a tenant account and cannot be promoted to platform access."
              : "A platform account already uses this email.",
          );
        }

        const pending = await tx.platformStaffInvitation.findFirst({
          where: {
            normalizedEmail,
            status: PlatformStaffInvitationStatus.PENDING,
            expiresAt: { gt: now },
          },
          select: { id: true, reference: true },
        });

        if (pending) {
          throw new ConflictException(
            "A pending administrator activation already exists for this email.",
          );
        }

        const invitation = await tx.platformStaffInvitation.create({
          data: {
            reference,
            email: normalizedEmail,
            normalizedEmail,
            name,
            role: dto.role,
            tokenHash,
            inviteNote,
            accessExpiresAt,
            expiresAt,
            createdByUserId: actor.userId,
          },
          select: {
            id: true,
            reference: true,
            email: true,
            name: true,
            role: true,
            status: true,
            accessExpiresAt: true,
            expiresAt: true,
            createdAt: true,
          },
        });

        await tx.platformAccessEvent.create({
          data: {
            action: PlatformAccessEventAction.MEMBER_INVITED,
            actorUserId: actor.userId,
            actorMembershipId: actor.platformMembership?.id ?? null,
            invitationId: invitation.id,
            reason,
            afterState: {
              reference: invitation.reference,
              email: invitation.email,
              name: invitation.name,
              role: invitation.role,
              status: invitation.status,
              accessExpiresAt:
                invitation.accessExpiresAt?.toISOString() ?? null,
              expiresAt: invitation.expiresAt.toISOString(),
            },
            metadata: {
              inviteNote,
              rawTokenPersisted: false,
              emailDeliveryClaimed: false,
              confirmationMatched: true,
              impactAcknowledged: true,
            },
          },
        });

        await tx.platformAuditLog.create({
          data: {
            actorUserId: actor.userId,
            action: "PLATFORM_MEMBER_INVITED",
            entityType: "PlatformStaffInvitation",
            entityId: invitation.id,
            description: `Administrator access ${invitation.reference} provisioned.`,
            afterState: {
              reference: invitation.reference,
              email: invitation.email,
              role: invitation.role,
              status: invitation.status,
              expiresAt: invitation.expiresAt.toISOString(),
            },
            metadata: {
              reason,
              rawTokenPersisted: false,
              emailDeliveryClaimed: false,
              confirmationMatched: true,
              impactAcknowledged: true,
            },
          },
        });

        const storedResponse = {
          replay: false,
          invitation,
          secureLinkAvailable: false,
          setupUrlPath: null,
          message: "Administrator access provisioned. Copy the one-time activation link now.",
        };

        await tx.platformAccessCommandReceipt.create({
          data: {
            idempotencyKey,
            requestFingerprint,
            action: "PLATFORM_MEMBER_INVITED",
            actorUserId: actor.userId,
            response: JSON.parse(JSON.stringify(storedResponse)) as Prisma.InputJsonValue,
          },
        });

        return {
          stored: storedResponse,
          replay: false,
        };
      },
      {
        isolationLevel: Prisma.TransactionIsolationLevel.Serializable,
        timeout: 20_000,
      },
    );

    if (result.replay) {
      return {
        ...result.stored,
        secureLinkAvailable: false,
        setupUrlPath: null,
        message:
          "Administrator access is already provisioned. Issue a new activation link to replace it.",
      };
    }

    return {
      ...result.stored,
      secureLinkAvailable: true,
      setupUrlPath,
      rawTokenReturnedOnce: true,
    };
  }

  async reissueInvitation(
    actor: PlatformTeamActor,
    invitationId: string,
    dto: ReissuePlatformInvitationDto,
    idempotencyKeyHeader?: string,
  ) {
    const current = await this.prisma.platformStaffInvitation.findUnique({
      where: { id: invitationId },
      select: {
        id: true,
        reference: true,
        role: true,
        status: true,
        normalizedEmail: true,
      },
    });

    if (!current) {
      throw new NotFoundException("Administrator activation record was not found.");
    }

    this.assertCanInviteRole(actor, current.role);
    const requiredConfirmation =
      `REISSUE ADMINISTRATOR ACTIVATION ${current.reference}`;
    this.requireImpactAcknowledgement(dto.impactAcknowledged);
    this.requireConfirmation(dto.confirmation, requiredConfirmation);
    const reason = this.cleanRequired(
      dto.reason,
      "Activation-link reissue reason is required.",
      500,
    );
    const idempotencyKey =
      this.commands.requireIdempotencyKey(idempotencyKeyHeader);
    const requestFingerprint = this.commands.fingerprintPayload({
      action: "PLATFORM_INVITATION_REISSUED",
      actorUserId: actor.userId,
      invitationId,
      reason,
      confirmation: dto.confirmation,
      impactAcknowledged: dto.impactAcknowledged,
    });

    const replay = await this.prisma.platformAccessCommandReceipt.findUnique({
      where: { idempotencyKey },
      select: {
        actorUserId: true,
        requestFingerprint: true,
        response: true,
      },
    });

    if (replay) {
      this.commands.assertReplayMatches(
        replay,
        actor.userId,
        requestFingerprint,
      );

      return {
        ...(replay.response as unknown as Record<string, unknown>),
        secureLinkAvailable: false,
        setupUrlPath: null,
        message:
          "A replacement activation link was already issued. Issue another link only when required.",
      };
    }

    const rawToken = randomBytes(32).toString("base64url");
    const tokenHash = this.hashToken(rawToken);
    const now = new Date();
    const expiresAt = new Date(now.getTime() + INVITATION_LIFETIME_MS);
    const setupUrlPath =
      `/activate-platform-staff?token=${encodeURIComponent(rawToken)}`;

    const result = await this.prisma.$transaction(
      async (tx) => {
        const transactionReplay =
          await tx.platformAccessCommandReceipt.findUnique({
            where: { idempotencyKey },
            select: {
              actorUserId: true,
              requestFingerprint: true,
              response: true,
            },
          });

        if (transactionReplay) {
          this.commands.assertReplayMatches(
            transactionReplay,
            actor.userId,
            requestFingerprint,
          );

          return {
            ...(transactionReplay.response as unknown as Record<string, unknown>),
            replay: true,
          };
        }

        const invitation = await tx.platformStaffInvitation.findUnique({
          where: { id: invitationId },
        });

        if (!invitation) {
          throw new NotFoundException("Administrator activation record was not found.");
        }

        if (
          invitation.status === PlatformStaffInvitationStatus.ACCEPTED
        ) {
          throw new ConflictException(
            "Activated administrator access cannot be reissued.",
          );
        }

        const duplicateUser = await tx.user.findUnique({
          where: { email: invitation.normalizedEmail },
          select: { id: true },
        });

        if (duplicateUser) {
          throw new ConflictException(
            "An account already exists for this email.",
          );
        }

        await tx.platformStaffInvitation.update({
          where: { id: invitation.id },
          data: {
            status: PlatformStaffInvitationStatus.REVOKED,
            revokedAt: now,
            revokedByUserId: actor.userId,
            revocationReason: reason,
          },
        });

        const replacement = await tx.platformStaffInvitation.create({
          data: {
            reference: this.makeReference("PTI"),
            email: invitation.email,
            normalizedEmail: invitation.normalizedEmail,
            name: invitation.name,
            role: invitation.role,
            tokenHash,
            inviteNote: invitation.inviteNote,
            accessExpiresAt: invitation.accessExpiresAt,
            expiresAt,
            createdByUserId: actor.userId,
            resendOfInvitationId: invitation.id,
          },
          select: {
            id: true,
            reference: true,
            email: true,
            name: true,
            role: true,
            status: true,
            accessExpiresAt: true,
            expiresAt: true,
            createdAt: true,
          },
        });

        await tx.platformAccessEvent.create({
          data: {
            action: PlatformAccessEventAction.INVITATION_REISSUED,
            actorUserId: actor.userId,
            actorMembershipId: actor.platformMembership?.id ?? null,
            invitationId: replacement.id,
            reason,
            beforeState: {
              invitationId: invitation.id,
              reference: invitation.reference,
              status: invitation.status,
            },
            afterState: {
              invitationId: replacement.id,
              reference: replacement.reference,
              status: replacement.status,
              expiresAt: replacement.expiresAt.toISOString(),
            },
            metadata: {
              previousInvitationId: invitation.id,
              rawTokenPersisted: false,
              confirmationMatched: true,
              impactAcknowledged: true,
              previousLinkInvalidated: true,
            },
          },
        });

        await tx.platformAuditLog.create({
          data: {
            actorUserId: actor.userId,
            action: "PLATFORM_INVITATION_REISSUED",
            entityType: "PlatformStaffInvitation",
            entityId: replacement.id,
            description: `Administrator activation link ${replacement.reference} reissued.`,
            metadata: {
              reason,
              previousInvitationId: invitation.id,
              rawTokenPersisted: false,
              confirmationMatched: true,
              impactAcknowledged: true,
              previousLinkInvalidated: true,
            },
          },
        });

        const storedResponse = {
          replay: false,
          invitation: replacement,
          secureLinkAvailable: false,
          setupUrlPath: null,
          message: "Administrator activation link reissued.",
        };

        await tx.platformAccessCommandReceipt.create({
          data: {
            idempotencyKey,
            requestFingerprint,
            action: "PLATFORM_INVITATION_REISSUED",
            actorUserId: actor.userId,
            response: JSON.parse(JSON.stringify(storedResponse)) as Prisma.InputJsonValue,
          },
        });

        return storedResponse;
      },
      {
        isolationLevel: Prisma.TransactionIsolationLevel.Serializable,
        timeout: 20_000,
      },
    );

    if (result.replay) {
      return {
        ...result,
        secureLinkAvailable: false,
        setupUrlPath: null,
        message:
          "A replacement activation link was already issued. Issue another link only when required.",
      };
    }

    return {
      ...result,
      secureLinkAvailable: true,
      setupUrlPath,
      rawTokenReturnedOnce: true,
    };
  }

  async revokeInvitation(
    actor: PlatformTeamActor,
    invitationId: string,
    dto: RevokePlatformInvitationDto,
    idempotencyKeyHeader?: string,
  ) {
    const current = await this.prisma.platformStaffInvitation.findUnique({
      where: { id: invitationId },
      select: {
        id: true,
        reference: true,
        role: true,
      },
    });

    if (!current) {
      throw new NotFoundException("Administrator activation record was not found.");
    }

    this.assertCanInviteRole(actor, current.role);
    const requiredConfirmation =
      `REVOKE ADMINISTRATOR ACTIVATION ${current.reference}`;
    this.requireImpactAcknowledgement(dto.impactAcknowledged);
    this.requireConfirmation(dto.confirmation, requiredConfirmation);
    const reason = this.cleanRequired(
      dto.reason,
      "Activation revocation reason is required.",
      500,
    );

    return this.commands.execute({
      actor,
      idempotencyKeyHeader,
      action: "PLATFORM_INVITATION_REVOKED",
      payload: {
        invitationId,
        reason,
        confirmation: dto.confirmation,
        impactAcknowledged: dto.impactAcknowledged,
      },
      handler: async (tx) => {
        const invitation = await tx.platformStaffInvitation.findUnique({
          where: { id: invitationId },
        });

        if (!invitation) {
          throw new NotFoundException("Administrator activation record was not found.");
        }

        if (
          invitation.status !== PlatformStaffInvitationStatus.PENDING
        ) {
          throw new ConflictException(
            "Only a pending administrator activation can be revoked.",
          );
        }

        const updated = await tx.platformStaffInvitation.update({
          where: { id: invitation.id },
          data: {
            status: PlatformStaffInvitationStatus.REVOKED,
            revokedAt: new Date(),
            revokedByUserId: actor.userId,
            revocationReason: reason,
          },
          select: {
            id: true,
            reference: true,
            status: true,
            revokedAt: true,
          },
        });

        await tx.platformAccessEvent.create({
          data: {
            action: PlatformAccessEventAction.INVITATION_REVOKED,
            actorUserId: actor.userId,
            actorMembershipId: actor.platformMembership?.id ?? null,
            invitationId: invitation.id,
            reason,
            beforeState: {
              status: invitation.status,
            },
            afterState: {
              status: updated.status,
              revokedAt: updated.revokedAt?.toISOString() ?? null,
            },
            metadata: {
              confirmationMatched: true,
              impactAcknowledged: true,
              activationLinkInvalidated: true,
            },
          },
        });

        await tx.platformAuditLog.create({
          data: {
            actorUserId: actor.userId,
            action: "PLATFORM_INVITATION_REVOKED",
            entityType: "PlatformStaffInvitation",
            entityId: invitation.id,
            description: `Administrator activation ${invitation.reference} revoked.`,
            metadata: {
              reason,
              confirmationMatched: true,
              impactAcknowledged: true,
              activationLinkInvalidated: true,
            },
          },
        });

        return {
          invitation: updated,
          message: "Administrator activation revoked.",
        };
      },
    });
  }

  async inspectInvitation(token: string) {
    const normalizedToken = String(token || "").trim();

    if (normalizedToken.length < 20) {
      throw new NotFoundException(
        "Administrator activation link is invalid or expired.",
      );
    }

    const invitation =
      await this.prisma.platformStaffInvitation.findUnique({
        where: { tokenHash: this.hashToken(normalizedToken) },
        select: {
          id: true,
          reference: true,
          name: true,
          email: true,
          role: true,
          status: true,
          accessExpiresAt: true,
          expiresAt: true,
          acceptedAt: true,
        },
      });

    if (!invitation) {
      throw new NotFoundException(
        "Administrator activation link is invalid or expired.",
      );
    }

    const effectiveStatus =
      invitation.status === PlatformStaffInvitationStatus.PENDING &&
      invitation.expiresAt.getTime() <= Date.now()
        ? PlatformStaffInvitationStatus.EXPIRED
        : invitation.status;

    return {
      reference: invitation.reference,
      name: invitation.name,
      email: invitation.email,
      role: invitation.role,
      roleLabel: this.roleLabel(invitation.role),
      status: effectiveStatus,
      accessExpiresAt: invitation.accessExpiresAt,
      expiresAt: invitation.expiresAt,
      acceptedAt: invitation.acceptedAt,
      canAccept:
        effectiveStatus === PlatformStaffInvitationStatus.PENDING,
    };
  }

  async acceptInvitation(dto: AcceptPlatformInvitationDto) {
    const token = String(dto.token || "").trim();

    if (token.length < 20) {
      throw new BadRequestException(
        "Administrator activation link is invalid or expired.",
      );
    }

    const tokenHash = this.hashToken(token);
    const invitation =
      await this.prisma.platformStaffInvitation.findUnique({
        where: { tokenHash },
      });

    if (!invitation) {
      throw new NotFoundException(
        "Administrator activation link is invalid or expired.",
      );
    }

    if (
      invitation.role === PlatformStaffRole.PLATFORM_OWNER ||
      invitation.role === PlatformStaffRole.SUPER_ADMIN
    ) {
      throw new ForbiddenException(
        "This activation uses a reserved platform authority role and cannot be completed.",
      );
    }

    if (
      invitation.status !== PlatformStaffInvitationStatus.PENDING
    ) {
      throw new ConflictException(
        "Administrator activation has already been completed or revoked.",
      );
    }

    if (invitation.expiresAt.getTime() <= Date.now()) {
      await this.prisma.platformStaffInvitation.update({
        where: { id: invitation.id },
        data: { status: PlatformStaffInvitationStatus.EXPIRED },
      });

      throw new ForbiddenException("Administrator activation link has expired.");
    }

    if (
      invitation.accessExpiresAt &&
      invitation.accessExpiresAt.getTime() <= Date.now()
    ) {
      throw new ForbiddenException(
        "The assigned platform access period has already expired.",
      );
    }

    this.assertStrongPassword(
      dto.password,
      invitation.email,
      invitation.name,
    );
    const passwordHash = await bcrypt.hash(dto.password, 12);

    try {
      return await this.prisma.$transaction(
        async (tx) => {
          const current =
            await tx.platformStaffInvitation.findUnique({
              where: { id: invitation.id },
            });

          if (!current) {
            throw new NotFoundException(
              "Administrator activation is no longer available.",
            );
          }

          if (
            current.role === PlatformStaffRole.PLATFORM_OWNER ||
            current.role === PlatformStaffRole.SUPER_ADMIN
          ) {
            throw new ForbiddenException(
              "This activation uses a reserved platform authority role and cannot be completed.",
            );
          }

          if (
            current.status !==
            PlatformStaffInvitationStatus.PENDING
          ) {
            throw new ConflictException(
              "Administrator activation has already been completed or revoked.",
            );
          }

          if (current.expiresAt.getTime() <= Date.now()) {
            await tx.platformStaffInvitation.update({
              where: { id: current.id },
              data: {
                status: PlatformStaffInvitationStatus.EXPIRED,
              },
            });

            throw new ForbiddenException(
              "Administrator activation link has expired.",
            );
          }

          const existingUser = await tx.user.findUnique({
            where: { email: current.normalizedEmail },
            select: {
              id: true,
              businessId: true,
            },
          });

          if (existingUser) {
            throw new ConflictException(
              existingUser.businessId
                ? "This email is already connected to a tenant account."
                : "A platform account already exists for this email.",
            );
          }

          const user = await tx.user.create({
            data: {
              email: current.normalizedEmail,
              password: passwordHash,
              name: current.name,
              role: this.legacyRoleFor(current.role),
              status: UserStatus.ACTIVE,
              mustChangePassword: false,
              businessId: null,
            },
            select: {
              id: true,
              name: true,
              email: true,
              role: true,
              status: true,
            },
          });

          const membership =
            await tx.platformStaffMembership.create({
              data: {
                reference: this.makeReference("PTM"),
                userId: user.id,
                role: current.role,
                status: PlatformStaffStatus.ACTIVE,
                accessExpiresAt: current.accessExpiresAt,
                mfaRequired: this.requiresMfa(current.role),
              },
              select: {
                id: true,
                reference: true,
                role: true,
                status: true,
                accessExpiresAt: true,
                securityVersion: true,
                version: true,
              },
            });

          const accepted =
            await tx.platformStaffInvitation.update({
              where: { id: current.id },
              data: {
                status:
                  PlatformStaffInvitationStatus.ACCEPTED,
                acceptedAt: new Date(),
                acceptedUserId: user.id,
                acceptedMembershipId: membership.id,
              },
              select: {
                id: true,
                reference: true,
                status: true,
                acceptedAt: true,
              },
            });

          await tx.platformAccessEvent.create({
            data: {
              action:
                PlatformAccessEventAction.INVITATION_ACCEPTED,
              targetUserId: user.id,
              targetMembershipId: membership.id,
              invitationId: current.id,
              reason:
                "Provisioned administrator completed the one-time account activation.",
              afterState: {
                userId: user.id,
                membershipReference: membership.reference,
                role: membership.role,
                status: membership.status,
                accessExpiresAt:
                  membership.accessExpiresAt?.toISOString() ??
                  null,
                invitationStatus: accepted.status,
              },
              metadata: {
                passwordPersistedInAudit: false,
                rawTokenPersisted: false,
                automaticSignIn: false,
              },
            },
          });

          await tx.platformAuditLog.create({
            data: {
              action: "PLATFORM_INVITATION_ACCEPTED",
              entityType: "PlatformStaffMembership",
              entityId: membership.id,
              description:
                `Administrator account ${current.reference} activated.`,
              afterState: {
                membershipReference: membership.reference,
                role: membership.role,
                status: membership.status,
              },
              metadata: {
                invitationId: current.id,
                invitedByUserId: current.createdByUserId,
                passwordPersistedInAudit: false,
                rawTokenPersisted: false,
              },
            },
          });

          return {
            accepted: true,
            message:
              "Platform account activated. Continue to sign in.",
            user: {
              name: user.name,
              email: user.email,
            },
            membership: {
              reference: membership.reference,
              role: membership.role,
              roleLabel: this.roleLabel(membership.role),
              status: membership.status,
              accessExpiresAt:
                membership.accessExpiresAt?.toISOString() ??
                null,
            },
            automaticSignIn: false,
          };
        },
        {
          isolationLevel:
            Prisma.TransactionIsolationLevel.Serializable,
          timeout: 20_000,
        },
      );
    } catch (error) {
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === "P2002"
      ) {
        throw new ConflictException(
          "This administrator activation was completed concurrently or the email is already in use.",
        );
      }

      throw error;
    }
  }

  private assertCanViewTeam(actor: PlatformTeamActor) {
    const role = String(actor.platformMembership?.role || "");

    const canViewTeam =
      role === PlatformStaffRole.PLATFORM_OWNER ||
      role === PlatformStaffRole.SUPER_ADMIN ||
      role === PlatformStaffRole.PLATFORM_ADMIN ||
      role === PlatformStaffRole.AUDITOR;

    if (!canViewTeam) {
      throw new ForbiddenException(
        "Your platform role cannot view administrator access provisioning.",
      );
    }
  }

  private assertCanInviteRole(
    actor: PlatformTeamActor,
    targetRole: PlatformStaffRole,
  ) {
    const actorRole = String(
      actor.platformMembership?.role || "",
    ) as PlatformStaffRole;

    if (actorRole !== PlatformStaffRole.PLATFORM_OWNER) {
      throw new ForbiddenException(
        "Only the Platform Owner can provision platform administrators.",
      );
    }

    const assignable =
      targetRole === PlatformStaffRole.PLATFORM_ADMIN ||
      targetRole === PlatformStaffRole.SALES_ADMIN ||
      targetRole === PlatformStaffRole.SUPPORT_ADMIN ||
      targetRole === PlatformStaffRole.FINANCE_ADMIN ||
      targetRole === PlatformStaffRole.AUDITOR;

    if (!assignable) {
      throw new ForbiddenException(
        "Platform Owner and Super Admin are reserved and cannot be assigned through administrator access provisioning.",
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

  private requireImpactAcknowledgement(value: boolean) {
    if (value !== true) {
      throw new BadRequestException(
        "The administrator access impact must be reviewed and acknowledged.",
      );
    }
  }

  private requireConfirmation(actual: string, expected: string) {
    if (String(actual || "").trim() !== expected) {
      throw new BadRequestException(
        `Type the confirmation exactly: ${expected}`,
      );
    }
  }

  private normalizeEmail(value: string) {
    const email = String(value || "").trim().toLowerCase();

    if (!email || !email.includes("@")) {
      throw new BadRequestException(
        "A valid work email is required.",
      );
    }

    return email;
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
    message: string,
  ) {
    if (!value) return null;

    const parsed = new Date(value);

    if (
      !Number.isFinite(parsed.getTime()) ||
      parsed.getTime() <= Date.now()
    ) {
      throw new BadRequestException(message);
    }

    return parsed;
  }

  private hashToken(token: string) {
    return createHash("sha256").update(token).digest("hex");
  }

  private makeReference(prefix: string) {
    return `${prefix}-${randomUUID()
      .replace(/-/g, "")
      .slice(0, 12)
      .toUpperCase()}`;
  }

  private roleLabel(role: PlatformStaffRole) {
    return role
      .toLowerCase()
      .split("_")
      .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
      .join(" ");
  }

  private assertStrongPassword(
    password: string,
    email: string,
    name: string,
  ) {
    if (password.length < 12) {
      throw new BadRequestException(
        "Password must contain at least 12 characters.",
      );
    }

    if (!/[a-z]/.test(password)) {
      throw new BadRequestException(
        "Password must include a lowercase letter.",
      );
    }

    if (!/[A-Z]/.test(password)) {
      throw new BadRequestException(
        "Password must include an uppercase letter.",
      );
    }

    if (!/[0-9]/.test(password)) {
      throw new BadRequestException(
        "Password must include a number.",
      );
    }

    if (!/[^A-Za-z0-9]/.test(password)) {
      throw new BadRequestException(
        "Password must include a symbol.",
      );
    }

    const lowered = password.toLowerCase();
    const emailLocal =
      String(email || "").split("@")[0]?.toLowerCase() || "";
    const compactName = String(name || "")
      .toLowerCase()
      .replace(/[^a-z0-9]/g, "");
    const compactPassword = lowered.replace(/[^a-z0-9]/g, "");

    if (emailLocal.length >= 4 && lowered.includes(emailLocal)) {
      throw new BadRequestException(
        "Password must not contain the email name.",
      );
    }

    if (
      compactName.length >= 4 &&
      compactPassword.includes(compactName)
    ) {
      throw new BadRequestException(
        "Password must not contain the account name.",
      );
    }
  }
}
