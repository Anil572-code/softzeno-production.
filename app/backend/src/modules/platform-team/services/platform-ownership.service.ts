import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  UnauthorizedException,
} from "@nestjs/common";
import {
  PlatformAccessEventAction,
  PlatformStaffRole,
  PlatformStaffStatus,
  Prisma,
  UserStatus,
} from "@prisma/client";
import { createHash } from "crypto";
import * as bcrypt from "bcrypt";
import { PrismaService } from "../../../database/prisma/prisma.service";
import { BootstrapPlatformOwnerDto } from "../dto/bootstrap-platform-owner.dto";

type PlatformActor = {
  userId: string;
  email: string;
  role: string;
  businessId: string | null;
  platformMembership?: {
    id: string;
    reference: string;
    role: string;
    status: string;
    accessExpiresAt: Date | string | null;
    securityVersion: number;
    version: number;
  } | null;
};

const OWNER_CONFIRMATION = "CLAIM PLATFORM OWNERSHIP";
const MAX_IDEMPOTENCY_KEY_LENGTH = 160;

@Injectable()
export class PlatformOwnershipService {
  constructor(private readonly prisma: PrismaService) {}

  async getOwnershipStatus(actor: PlatformActor) {
    const now = new Date();
    const [membership, activeOwnerCount] = await Promise.all([
      this.prisma.platformStaffMembership.findUnique({
        where: { userId: actor.userId },
        select: {
          id: true,
          reference: true,
          role: true,
          status: true,
          accessExpiresAt: true,
          securityVersion: true,
          version: true,
          createdAt: true,
          updatedAt: true,
        },
      }),
      this.prisma.platformStaffMembership.count({
        where: {
          role: PlatformStaffRole.PLATFORM_OWNER,
          status: PlatformStaffStatus.ACTIVE,
          OR: [
            { accessExpiresAt: null },
            { accessExpiresAt: { gt: now } },
          ],
        },
      }),
    ]);

    if (!membership) {
      throw new ForbiddenException(
        "Platform access is not configured for this account.",
      );
    }

    return {
      ownershipAssigned: activeOwnerCount > 0,
      activeOwnerCount,
      canClaim:
        activeOwnerCount === 0 &&
        membership.status === PlatformStaffStatus.ACTIVE &&
        membership.role === PlatformStaffRole.SUPER_ADMIN &&
        !this.isExpired(membership.accessExpiresAt),
      requiredConfirmation: OWNER_CONFIRMATION,
      currentMembership: this.serializeMembership(membership),
    };
  }

  async bootstrapOwner(
    actor: PlatformActor,
    dto: BootstrapPlatformOwnerDto,
    idempotencyKeyHeader?: string,
  ) {
    const idempotencyKey = this.requireIdempotencyKey(idempotencyKeyHeader);
    const reason = this.cleanRequired(
      dto.reason,
      "Ownership reason is required.",
      500,
    );

    if (dto.confirmation !== OWNER_CONFIRMATION) {
      throw new BadRequestException({
        code: "PLATFORM_OWNER_CONFIRMATION_MISMATCH",
        message: `Type ${OWNER_CONFIRMATION} exactly to continue.`,
        requiredConfirmation: OWNER_CONFIRMATION,
      });
    }

    const requestFingerprint = this.fingerprintPayload({
      action: "BOOTSTRAP_PLATFORM_OWNER",
      actorUserId: actor.userId,
      expectedMembershipVersion: dto.expectedMembershipVersion,
      reason,
      confirmation: dto.confirmation,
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
      this.assertReplayMatches(
        replay,
        actor.userId,
        requestFingerprint,
      );
      return replay.response;
    }

    const actorRecord = await this.prisma.user.findUnique({
      where: { id: actor.userId },
      select: {
        id: true,
        email: true,
        name: true,
        password: true,
        role: true,
        status: true,
        businessId: true,
        platformMembership: {
          select: {
            id: true,
            reference: true,
            role: true,
            status: true,
            accessExpiresAt: true,
            securityVersion: true,
            version: true,
          },
        },
      },
    });

    if (!actorRecord) {
      throw new UnauthorizedException("Platform account was not found.");
    }
    if (actorRecord.businessId) {
      throw new ForbiddenException(
        "Tenant accounts cannot claim platform ownership.",
      );
    }
    if (actorRecord.status === UserStatus.SUSPENDED) {
      throw new ForbiddenException("User account is suspended.");
    }

    const membership = actorRecord.platformMembership;
    if (!membership) {
      throw new ForbiddenException(
        "Platform access is not configured for this account.",
      );
    }
    this.assertMembershipCanClaim(membership);

    const passwordMatches = await bcrypt.compare(
      dto.currentPassword,
      actorRecord.password,
    );
    if (!passwordMatches) {
      throw new UnauthorizedException("Current password is incorrect.");
    }

    try {
      return await this.prisma.$transaction(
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
            this.assertReplayMatches(
              transactionReplay,
              actor.userId,
              requestFingerprint,
            );
            return transactionReplay.response;
          }

          const now = new Date();
          const activeOwnerCount =
            await tx.platformStaffMembership.count({
              where: {
                role: PlatformStaffRole.PLATFORM_OWNER,
                status: PlatformStaffStatus.ACTIVE,
                OR: [
                  { accessExpiresAt: null },
                  { accessExpiresAt: { gt: now } },
                ],
              },
            });

          if (activeOwnerCount > 0) {
            throw new ConflictException({
              code: "PLATFORM_OWNER_ALREADY_ASSIGNED",
              message:
                "Platform ownership has already been assigned. Refresh Team & access.",
            });
          }

          const currentMembership =
            await tx.platformStaffMembership.findUnique({
              where: { userId: actor.userId },
              select: {
                id: true,
                reference: true,
                role: true,
                status: true,
                accessExpiresAt: true,
                securityVersion: true,
                version: true,
                createdAt: true,
                updatedAt: true,
              },
            });

          if (!currentMembership) {
            throw new ForbiddenException(
              "Platform access is not configured for this account.",
            );
          }
          this.assertMembershipCanClaim(currentMembership);

          if (
            currentMembership.version !== dto.expectedMembershipVersion
          ) {
            throw new ConflictException({
              code: "PLATFORM_MEMBERSHIP_VERSION_CONFLICT",
              message:
                "Your platform access changed in another session. Refresh before claiming ownership.",
              currentVersion: currentMembership.version,
              suppliedVersion: dto.expectedMembershipVersion,
            });
          }

          const beforeState = this.serializeMembership(currentMembership);
          const update = await tx.platformStaffMembership.updateMany({
            where: {
              id: currentMembership.id,
              version: currentMembership.version,
              role: PlatformStaffRole.SUPER_ADMIN,
              status: PlatformStaffStatus.ACTIVE,
            },
            data: {
              role: PlatformStaffRole.PLATFORM_OWNER,
              version: { increment: 1 },
              securityVersion: { increment: 1 },
              lastActiveAt: now,
            },
          });

          if (update.count !== 1) {
            throw new ConflictException({
              code: "PLATFORM_MEMBERSHIP_VERSION_CONFLICT",
              message:
                "Your platform access changed in another session. Refresh before claiming ownership.",
            });
          }

          const updatedMembership =
            await tx.platformStaffMembership.findUniqueOrThrow({
              where: { id: currentMembership.id },
              select: {
                id: true,
                reference: true,
                role: true,
                status: true,
                accessExpiresAt: true,
                securityVersion: true,
                version: true,
                createdAt: true,
                updatedAt: true,
              },
            });

          const afterState = this.serializeMembership(updatedMembership);

          const accessEvent = await tx.platformAccessEvent.create({
            data: {
              action: PlatformAccessEventAction.OWNER_BOOTSTRAPPED,
              actorUserId: actor.userId,
              actorMembershipId: updatedMembership.id,
              targetUserId: actor.userId,
              targetMembershipId: updatedMembership.id,
              reason,
              beforeState: beforeState as Prisma.InputJsonValue,
              afterState: afterState as Prisma.InputJsonValue,
              metadata: {
                currentPasswordPersisted: false,
                automaticOwnerSelection: false,
                activeOwnerCountBefore: 0,
              },
            },
          });

          await tx.platformAuditLog.create({
            data: {
              actorUserId: actor.userId,
              action: "PLATFORM_OWNER_BOOTSTRAPPED",
              entityType: "PlatformStaffMembership",
              entityId: updatedMembership.id,
              description:
                "The first Platform Owner was assigned through the authenticated one-time bootstrap.",
              beforeState: beforeState as Prisma.InputJsonValue,
              afterState: afterState as Prisma.InputJsonValue,
              metadata: {
                accessEventId: accessEvent.id,
                actorEmail: actorRecord.email,
                actorLegacyRole: actorRecord.role,
                actorPlatformRole:
                  PlatformStaffRole.PLATFORM_OWNER,
                reason,
                idempotencyKeyFingerprint:
                  this.fingerprintText(idempotencyKey),
                rawIdempotencyKeyPersistedInAudit: false,
                currentPasswordPersistedInAudit: false,
              },
            },
          });

          const response = {
            replay: false,
            ownershipAssigned: true,
            activeOwnerCount: 1,
            message:
              "Platform ownership was assigned successfully.",
            membership: afterState,
            refreshSessionProfile: true,
          };

          await tx.platformAccessCommandReceipt.create({
            data: {
              idempotencyKey,
              requestFingerprint,
              action: "BOOTSTRAP_PLATFORM_OWNER",
              actorUserId: actor.userId,
              targetUserId: actor.userId,
              targetMembershipId: updatedMembership.id,
              response: response as Prisma.InputJsonValue,
            },
          });

          return response;
        },
        {
          isolationLevel: Prisma.TransactionIsolationLevel.Serializable,
          timeout: 20_000,
        },
      );
    } catch (error) {
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === "P2034"
      ) {
        throw new ConflictException({
          code: "PLATFORM_OWNER_BOOTSTRAP_CONFLICT",
          message:
            "Platform ownership changed in another session. Refresh and review the latest state.",
        });
      }
      throw error;
    }
  }

  private assertMembershipCanClaim(membership: {
    role: PlatformStaffRole;
    status: PlatformStaffStatus;
    accessExpiresAt: Date | null;
  }) {
    if (membership.status !== PlatformStaffStatus.ACTIVE) {
      throw new ForbiddenException(
        "Only an active platform member can claim ownership.",
      );
    }
    if (this.isExpired(membership.accessExpiresAt)) {
      throw new ForbiddenException("Platform access has expired.");
    }
    if (membership.role !== PlatformStaffRole.SUPER_ADMIN) {
      throw new ForbiddenException(
        "Only an existing Super Admin can claim the first Platform Owner role.",
      );
    }
  }

  private assertReplayMatches(
    replay: {
      actorUserId: string | null;
      requestFingerprint: string;
    },
    actorUserId: string,
    requestFingerprint: string,
  ) {
    if (
      replay.actorUserId !== actorUserId ||
      replay.requestFingerprint !== requestFingerprint
    ) {
      throw new ConflictException({
        code: "IDEMPOTENCY_KEY_REUSED",
        message:
          "This idempotency key was already used for a different platform-access request.",
      });
    }
  }

  private serializeMembership(membership: {
    id: string;
    reference: string;
    role: PlatformStaffRole;
    status: PlatformStaffStatus;
    accessExpiresAt: Date | null;
    securityVersion: number;
    version: number;
    createdAt?: Date;
    updatedAt?: Date;
  }) {
    return {
      id: membership.id,
      reference: membership.reference,
      role: membership.role,
      status: membership.status,
      accessExpiresAt:
        membership.accessExpiresAt?.toISOString() ?? null,
      securityVersion: membership.securityVersion,
      version: membership.version,
      createdAt: membership.createdAt?.toISOString() ?? null,
      updatedAt: membership.updatedAt?.toISOString() ?? null,
    };
  }

  private requireIdempotencyKey(value?: string) {
    const key = String(value || "").trim();
    if (!key) {
      throw new BadRequestException(
        "An idempotency-key header is required.",
      );
    }
    if (key.length > MAX_IDEMPOTENCY_KEY_LENGTH) {
      throw new BadRequestException(
        `The idempotency key must not exceed ${MAX_IDEMPOTENCY_KEY_LENGTH} characters.`,
      );
    }
    return key;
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

  private fingerprintPayload(payload: Record<string, unknown>) {
    return createHash("sha256")
      .update(JSON.stringify(payload))
      .digest("hex");
  }

  private fingerprintText(value: string) {
    return createHash("sha256").update(value).digest("hex");
  }

  private isExpired(value: Date | null) {
    return Boolean(value && value.getTime() <= Date.now());
  }
}
