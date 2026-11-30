import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  UnauthorizedException,
} from "@nestjs/common";
import {
  PlatformAccessEventAction,
  PlatformMfaEnrollmentStatus,
  PlatformSessionStatus,
  PlatformStaffRole,
  PlatformStaffStatus,
  Prisma,
} from "@prisma/client";
import { randomUUID } from "crypto";
import { getRuntimeEnvironment } from "../config/environment";
import { PrismaService } from "../database/prisma/prisma.service";

const LOGIN_WINDOW_MS = 15 * 60 * 1000;
const LOGIN_LOCK_MS = 15 * 60 * 1000;
const LOGIN_MAX_FAILED_ATTEMPTS = 5;
const LAST_SEEN_WRITE_INTERVAL_MS = 5 * 60 * 1000;
const REVOKE_ALL_CONFIRMATION = "REVOKE ALL MY PLATFORM SESSIONS";

export type PlatformLoginMetadata = {
  userAgent?: string | null;
  ipAddress?: string | null;
};

export type PlatformSessionTokenContext = {
  sessionId?: string | null;
  membershipId?: string | null;
  securityVersion?: number | null;
  jwtId?: string | null;
  mfaVerified?: boolean | null;
  issuedAt?: number | null;
};

type MembershipForLogin = {
  id: string;
  reference: string;
  role: string;
  status: string;
  accessExpiresAt: Date | string | null;
  securityVersion: number;
  failedLoginCount?: number | null;
  firstFailedLoginAt?: Date | string | null;
  lockedUntil?: Date | string | null;
};

@Injectable()
export class PlatformSessionService {
  constructor(private readonly prisma: PrismaService) {}

  assertLoginAllowed(membership: MembershipForLogin) {
    const lockedUntil = membership.lockedUntil
      ? new Date(membership.lockedUntil)
      : null;

    if (!lockedUntil || lockedUntil.getTime() <= Date.now()) {
      return;
    }

    throw new ForbiddenException({
      code: "PLATFORM_LOGIN_TEMPORARILY_LOCKED",
      message: "Too many failed login attempts. Please try again later.",
      lockedUntil,
    });
  }

  async recordLoginFailure(
    membershipId: string,
    userId: string,
    metadata: PlatformLoginMetadata,
  ) {
    await this.prisma.$transaction(
      async (tx) => {
        const membership = await tx.platformStaffMembership.findUnique({
          where: { id: membershipId },
          select: {
            id: true,
            failedLoginCount: true,
            firstFailedLoginAt: true,
            lockedUntil: true,
          },
        });

        if (!membership) return;

        const now = new Date();
        const windowExpired =
          !membership.firstFailedLoginAt ||
          now.getTime() - membership.firstFailedLoginAt.getTime() >
            LOGIN_WINDOW_MS;
        const failedLoginCount = windowExpired
          ? 1
          : membership.failedLoginCount + 1;
        const firstFailedLoginAt = windowExpired
          ? now
          : membership.firstFailedLoginAt;
        const lockedUntil =
          failedLoginCount >= LOGIN_MAX_FAILED_ATTEMPTS
            ? new Date(now.getTime() + LOGIN_LOCK_MS)
            : membership.lockedUntil &&
                membership.lockedUntil.getTime() > now.getTime()
              ? membership.lockedUntil
              : null;
        const action = lockedUntil
          ? PlatformAccessEventAction.LOGIN_LOCKED
          : PlatformAccessEventAction.LOGIN_FAILED;

        await tx.platformStaffMembership.update({
          where: { id: membership.id },
          data: {
            failedLoginCount,
            firstFailedLoginAt,
            lockedUntil,
          },
        });

        await tx.platformAccessEvent.create({
          data: {
            action,
            targetUserId: userId,
            targetMembershipId: membership.id,
            reason: lockedUntil
              ? "Platform login locked after repeated failed attempts."
              : "Platform login attempt failed.",
            metadata: {
              failedLoginCount,
              lockedUntil: lockedUntil?.toISOString() ?? null,
              ipAddress: this.cleanMetadataValue(metadata.ipAddress, 120),
              deviceLabel: this.describeDevice(metadata.userAgent),
              passwordPersisted: false,
            },
          },
        });
      },
      {
        isolationLevel: Prisma.TransactionIsolationLevel.Serializable,
        timeout: 15_000,
      },
    );
  }

  async createLoginSession(input: {
    userId: string;
    membership: MembershipForLogin;
    metadata: PlatformLoginMetadata;
    mfaVerified?: boolean;
  }) {
    const environment = getRuntimeEnvironment();
    const now = new Date();
    const expiresAt = new Date(
      now.getTime() + environment.jwtExpiresInSeconds * 1000,
    );
    const sessionId = randomUUID();
    const jwtId = randomUUID();
    const reference = `PTS-${randomUUID().replace(/-/g, "").slice(0, 12).toUpperCase()}`;
    const userAgent = this.cleanMetadataValue(input.metadata.userAgent, 500);
    const ipAddress = this.cleanMetadataValue(input.metadata.ipAddress, 120);
    const deviceLabel = this.describeDevice(userAgent);

    return this.prisma.$transaction(
      async (tx) => {
        const membership = await tx.platformStaffMembership.findUnique({
          where: { id: input.membership.id },
          select: {
            id: true,
            userId: true,
            role: true,
            status: true,
            accessExpiresAt: true,
            securityVersion: true,
            mfaRequired: true,
            lockedUntil: true,
            mfaEnrollment: {
              select: { status: true },
            },
          },
        });

        if (!membership || membership.userId !== input.userId) {
          throw new UnauthorizedException(
            "Platform membership is no longer available.",
          );
        }
        if (membership.status !== PlatformStaffStatus.ACTIVE) {
          throw new ForbiddenException("Platform access is not active.");
        }
        if (
          membership.accessExpiresAt &&
          membership.accessExpiresAt.getTime() <= now.getTime()
        ) {
          throw new ForbiddenException("Platform access has expired.");
        }
        if (
          membership.lockedUntil &&
          membership.lockedUntil.getTime() > now.getTime()
        ) {
          throw new ForbiddenException({
            code: "PLATFORM_LOGIN_TEMPORARILY_LOCKED",
            message: "Too many failed login attempts. Please try again later.",
            lockedUntil: membership.lockedUntil,
          });
        }

        const mandatoryMfaRole =
          membership.role === PlatformStaffRole.PLATFORM_OWNER ||
          membership.role === PlatformStaffRole.PLATFORM_ADMIN ||
          membership.role === PlatformStaffRole.FINANCE_ADMIN;
        const mfaRequired = membership.mfaRequired || mandatoryMfaRole;
        const mfaEnforced =
          environment.platformMfaEnforcement === "required";

        if (mfaEnforced && mfaRequired) {
          if (
            membership.mfaEnrollment?.status !==
            PlatformMfaEnrollmentStatus.ACTIVE
          ) {
            throw new ForbiddenException({
              code: "PLATFORM_MFA_ENROLLMENT_REQUIRED",
              message: "Authenticator MFA enrollment is required.",
            });
          }

          if (!input.mfaVerified) {
            throw new UnauthorizedException({
              code: "PLATFORM_MFA_VERIFICATION_REQUIRED",
              message: "MFA verification is required before creating a platform session.",
            });
          }
        }

        const session = await tx.platformSession.create({
          data: {
            reference,
            sessionId,
            jwtId,
            userId: input.userId,
            membershipId: membership.id,
            securityVersion: membership.securityVersion,
            userAgent,
            ipAddress,
            deviceLabel,
            expiresAt,
            lastSeenAt: now,
          },
          select: {
            id: true,
            reference: true,
            sessionId: true,
            jwtId: true,
            membershipId: true,
            securityVersion: true,
            status: true,
            deviceLabel: true,
            createdAt: true,
            expiresAt: true,
            lastSeenAt: true,
          },
        });

        await tx.platformStaffMembership.update({
          where: { id: membership.id },
          data: {
            failedLoginCount: 0,
            firstFailedLoginAt: null,
            lockedUntil: null,
            lastLoginAt: now,
            lastActiveAt: now,
          },
        });

        await tx.platformAccessEvent.create({
          data: {
            action: PlatformAccessEventAction.SESSION_CREATED,
            actorUserId: input.userId,
            actorMembershipId: membership.id,
            targetUserId: input.userId,
            targetMembershipId: membership.id,
            sessionId: session.id,
            reason: "Platform login created a server-side session.",
            afterState: {
              sessionReference: session.reference,
              status: session.status,
              securityVersion: session.securityVersion,
              expiresAt: session.expiresAt.toISOString(),
            },
            metadata: {
              ipAddress,
              deviceLabel,
              bearerTokenPersisted: false,
            },
          },
        });

        return session;
      },
      {
        isolationLevel: Prisma.TransactionIsolationLevel.Serializable,
        timeout: 15_000,
      },
    );
  }

  async validatePlatformSession(input: {
    userId: string;
    liveMembership: {
      id: string;
      role: string;
      mfaRequired: boolean;
      securityVersion: number;
    };
    token: PlatformSessionTokenContext;
  }) {
    const sessionId = String(input.token.sessionId || "").trim();
    const membershipId = String(input.token.membershipId || "").trim();
    const securityVersion = Number(input.token.securityVersion);

    if (
      !sessionId ||
      !membershipId ||
      !Number.isInteger(securityVersion)
    ) {
      throw new UnauthorizedException(
        "Platform session upgrade required. Sign in again.",
      );
    }

    const session = await this.prisma.platformSession.findUnique({
      where: { sessionId },
      select: {
        id: true,
        reference: true,
        sessionId: true,
        jwtId: true,
        userId: true,
        membershipId: true,
        status: true,
        securityVersion: true,
        deviceLabel: true,
        createdAt: true,
        expiresAt: true,
        lastSeenAt: true,
        revokedAt: true,
        revocationReason: true,
      },
    });

    if (!session) {
      throw new UnauthorizedException("Platform session is no longer valid.");
    }
    if (
      session.userId !== input.userId ||
      session.membershipId !== membershipId ||
      session.membershipId !== input.liveMembership.id
    ) {
      throw new UnauthorizedException("Platform session identity is invalid.");
    }
    if (session.status !== PlatformSessionStatus.ACTIVE) {
      throw new UnauthorizedException("Platform session has been revoked.");
    }

    const now = new Date();
    if (session.expiresAt.getTime() <= now.getTime()) {
      await this.prisma.platformSession.updateMany({
        where: {
          id: session.id,
          status: PlatformSessionStatus.ACTIVE,
        },
        data: {
          status: PlatformSessionStatus.EXPIRED,
        },
      });
      throw new UnauthorizedException("Platform session has expired.");
    }

    const environment = getRuntimeEnvironment();
    const mandatoryMfaRole =
      input.liveMembership.role === PlatformStaffRole.PLATFORM_OWNER ||
      input.liveMembership.role === PlatformStaffRole.PLATFORM_ADMIN ||
      input.liveMembership.role === PlatformStaffRole.FINANCE_ADMIN;
    const mfaRequired =
      input.liveMembership.mfaRequired || mandatoryMfaRole;

    if (
      environment.platformMfaEnforcement === "required" &&
      mfaRequired &&
      input.token.mfaVerified !== true
    ) {
      await this.prisma.platformSession.updateMany({
        where: {
          id: session.id,
          status: PlatformSessionStatus.ACTIVE,
        },
        data: {
          status: PlatformSessionStatus.REVOKED,
          revokedAt: now,
          revokedByUserId: input.userId,
          revocationReason:
            "MFA verification is required by the current deployment policy.",
        },
      });

      throw new UnauthorizedException({
        code: "PLATFORM_MFA_VERIFICATION_REQUIRED",
        message:
          "MFA verification is required before using this platform session.",
      });
    }

    if (
      securityVersion !== input.liveMembership.securityVersion ||
      session.securityVersion !== input.liveMembership.securityVersion
    ) {
      await this.prisma.platformSession.updateMany({
        where: {
          id: session.id,
          status: PlatformSessionStatus.ACTIVE,
        },
        data: {
          status: PlatformSessionStatus.REVOKED,
          revokedAt: now,
          revokedByUserId: input.userId,
          revocationReason: "Platform security version changed.",
        },
      });
      throw new UnauthorizedException(
        "Platform access changed. Sign in again.",
      );
    }

    if (
      now.getTime() - session.lastSeenAt.getTime() >=
      LAST_SEEN_WRITE_INTERVAL_MS
    ) {
      await this.prisma.$transaction([
        this.prisma.platformSession.updateMany({
          where: {
            id: session.id,
            status: PlatformSessionStatus.ACTIVE,
            lastSeenAt: session.lastSeenAt,
          },
          data: { lastSeenAt: now },
        }),
        this.prisma.platformStaffMembership.updateMany({
          where: {
            id: input.liveMembership.id,
            status: PlatformStaffStatus.ACTIVE,
          },
          data: { lastActiveAt: now },
        }),
      ]);
      session.lastSeenAt = now;
    }

    return this.serializeSession(session);
  }

  async logoutCurrentSession(userId: string, sessionId?: string | null) {
    const normalizedSessionId = String(sessionId || "").trim();
    if (!normalizedSessionId) {
      return {
        message: "Signed out successfully.",
        serverSessionRevoked: false,
      };
    }

    const session = await this.prisma.platformSession.findUnique({
      where: { sessionId: normalizedSessionId },
      select: {
        id: true,
        userId: true,
        membershipId: true,
        reference: true,
        status: true,
      },
    });

    if (!session || session.userId !== userId) {
      return {
        message: "Signed out successfully.",
        serverSessionRevoked: false,
      };
    }

    const now = new Date();
    await this.prisma.$transaction(async (tx) => {
      const changed = await tx.platformSession.updateMany({
        where: {
          id: session.id,
          status: PlatformSessionStatus.ACTIVE,
        },
        data: {
          status: PlatformSessionStatus.REVOKED,
          revokedAt: now,
          revokedByUserId: userId,
          revocationReason: "User signed out.",
        },
      });

      if (changed.count > 0) {
        await tx.platformAccessEvent.create({
          data: {
            action: PlatformAccessEventAction.SESSION_REVOKED,
            actorUserId: userId,
            actorMembershipId: session.membershipId,
            targetUserId: userId,
            targetMembershipId: session.membershipId,
            sessionId: session.id,
            reason: "User signed out and revoked the current platform session.",
            afterState: {
              sessionReference: session.reference,
              status: PlatformSessionStatus.REVOKED,
            },
          },
        });
      }
    });

    return {
      message: "Signed out successfully.",
      serverSessionRevoked: true,
    };
  }

  async listOwnSessions(userId: string, currentSessionId?: string | null) {
    const sessions = await this.prisma.platformSession.findMany({
      where: { userId },
      orderBy: [{ status: "asc" }, { lastSeenAt: "desc" }],
      select: {
        id: true,
        reference: true,
        sessionId: true,
        status: true,
        deviceLabel: true,
        ipAddress: true,
        createdAt: true,
        expiresAt: true,
        lastSeenAt: true,
        revokedAt: true,
        revocationReason: true,
      },
    });

    const normalizedCurrentSessionId = String(currentSessionId || "").trim();

    return {
      sessions: sessions.map((session) => ({
        reference: session.reference,
        status: this.effectiveSessionStatus(session.status, session.expiresAt),
        deviceLabel: session.deviceLabel,
        ipAddress: session.ipAddress,
        createdAt: session.createdAt,
        expiresAt: session.expiresAt,
        lastSeenAt: session.lastSeenAt,
        revokedAt: session.revokedAt,
        revocationReason: session.revocationReason,
        current: session.sessionId === normalizedCurrentSessionId,
      })),
    };
  }

  async revokeOwnSession(input: {
    userId: string;
    sessionReference: string;
    currentSessionId?: string | null;
    reason: string;
  }) {
    const reason = this.cleanRequiredReason(input.reason);
    const session = await this.prisma.platformSession.findUnique({
      where: { reference: input.sessionReference },
      select: {
        id: true,
        reference: true,
        sessionId: true,
        userId: true,
        membershipId: true,
        status: true,
      },
    });

    if (!session || session.userId !== input.userId) {
      throw new NotFoundException("Platform session was not found.");
    }

    if (session.status !== PlatformSessionStatus.ACTIVE) {
      return {
        message: "Platform session is already inactive.",
        sessionReference: session.reference,
        currentSessionRevoked:
          session.sessionId === String(input.currentSessionId || ""),
      };
    }

    const now = new Date();
    await this.prisma.$transaction(async (tx) => {
      await tx.platformSession.update({
        where: { id: session.id },
        data: {
          status: PlatformSessionStatus.REVOKED,
          revokedAt: now,
          revokedByUserId: input.userId,
          revocationReason: reason,
        },
      });
      await tx.platformAccessEvent.create({
        data: {
          action: PlatformAccessEventAction.SESSION_REVOKED,
          actorUserId: input.userId,
          actorMembershipId: session.membershipId,
          targetUserId: input.userId,
          targetMembershipId: session.membershipId,
          sessionId: session.id,
          reason,
          afterState: {
            sessionReference: session.reference,
            status: PlatformSessionStatus.REVOKED,
          },
        },
      });
    });

    return {
      message: "Platform session revoked successfully.",
      sessionReference: session.reference,
      currentSessionRevoked:
        session.sessionId === String(input.currentSessionId || ""),
    };
  }

  async revokeAllOwnSessions(input: {
    userId: string;
    membershipId: string;
    reason: string;
    confirmation: string;
  }) {
    if (input.confirmation !== REVOKE_ALL_CONFIRMATION) {
      throw new BadRequestException({
        code: "PLATFORM_SESSION_CONFIRMATION_MISMATCH",
        message: `Type ${REVOKE_ALL_CONFIRMATION} exactly to continue.`,
        requiredConfirmation: REVOKE_ALL_CONFIRMATION,
      });
    }

    const reason = this.cleanRequiredReason(input.reason);
    const now = new Date();

    const revokedCount = await this.prisma.$transaction(async (tx) => {
      const changed = await tx.platformSession.updateMany({
        where: {
          userId: input.userId,
          membershipId: input.membershipId,
          status: PlatformSessionStatus.ACTIVE,
        },
        data: {
          status: PlatformSessionStatus.REVOKED,
          revokedAt: now,
          revokedByUserId: input.userId,
          revocationReason: reason,
        },
      });

      await tx.platformAccessEvent.create({
        data: {
          action: PlatformAccessEventAction.ALL_SESSIONS_REVOKED,
          actorUserId: input.userId,
          actorMembershipId: input.membershipId,
          targetUserId: input.userId,
          targetMembershipId: input.membershipId,
          reason,
          metadata: {
            revokedSessionCount: changed.count,
          },
        },
      });

      return changed.count;
    });

    return {
      message: "All active platform sessions were revoked.",
      revokedSessionCount: revokedCount,
      reauthenticationRequired: true,
    };
  }

  private serializeSession(session: {
    reference: string;
    status: PlatformSessionStatus;
    deviceLabel: string | null;
    createdAt: Date;
    expiresAt: Date;
    lastSeenAt: Date;
    revokedAt?: Date | null;
    revocationReason?: string | null;
  }) {
    return {
      reference: session.reference,
      status: this.effectiveSessionStatus(session.status, session.expiresAt),
      deviceLabel: session.deviceLabel,
      createdAt: session.createdAt,
      expiresAt: session.expiresAt,
      lastSeenAt: session.lastSeenAt,
      revokedAt: session.revokedAt ?? null,
      revocationReason: session.revocationReason ?? null,
    };
  }

  private effectiveSessionStatus(
    status: PlatformSessionStatus,
    expiresAt: Date,
  ) {
    if (
      status === PlatformSessionStatus.ACTIVE &&
      expiresAt.getTime() <= Date.now()
    ) {
      return PlatformSessionStatus.EXPIRED;
    }
    return status;
  }

  private cleanRequiredReason(value: string) {
    const reason = String(value || "").trim();
    if (reason.length < 8) {
      throw new BadRequestException(
        "A clear session-revocation reason is required.",
      );
    }
    if (reason.length > 500) {
      throw new BadRequestException(
        "Session-revocation reason must be 500 characters or fewer.",
      );
    }
    return reason;
  }

  private cleanMetadataValue(value: string | null | undefined, max: number) {
    const cleaned = String(value || "").trim();
    return cleaned ? cleaned.slice(0, max) : null;
  }

  private describeDevice(userAgent: string | null | undefined) {
    const value = String(userAgent || "");
    if (!value) return "Unknown device";

    const browser = value.includes("Edg/")
      ? "Edge"
      : value.includes("Chrome/")
        ? "Chrome"
        : value.includes("Firefox/")
          ? "Firefox"
          : value.includes("Safari/")
            ? "Safari"
            : "Browser";
    const system = value.includes("Windows")
      ? "Windows"
      : value.includes("Mac OS")
        ? "macOS"
        : value.includes("Android")
          ? "Android"
          : value.includes("iPhone") || value.includes("iPad")
            ? "iOS"
            : value.includes("Linux")
              ? "Linux"
              : "device";

    return `${browser} on ${system}`;
  }
}
