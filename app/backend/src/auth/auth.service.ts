import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  UnauthorizedException,
} from "@nestjs/common";
import {
  BusinessLifecycleStatus,
  ClientOwnerInvitationStatus,
  PlatformAccessEventAction,
  PlatformSessionStatus,
  PlatformStaffStatus,
  Prisma,
  SubscriptionStatus,
  UserStatus,
} from "@prisma/client";
import { JwtService } from "@nestjs/jwt";
import { createHash, createHmac, randomUUID, timingSafeEqual } from "crypto";
import { getRuntimeEnvironment } from "../config/environment";
import { PrismaService } from "../database/prisma/prisma.service";
import { SubscriptionPolicyService } from "../modules/subscriptions/subscription-policy.service";
import { AcceptOwnerInvitationDto } from "./dto/accept-owner-invitation.dto";
import { LoginDto } from "./dto/login.dto";
import { ConfirmPlatformMfaEnrollmentDto } from "./dto/confirm-platform-mfa-enrollment.dto";
import { VerifyPlatformMfaDto } from "./dto/verify-platform-mfa.dto";
import { RegeneratePlatformMfaRecoveryCodesDto } from "./dto/regenerate-platform-mfa-recovery-codes.dto";
import { PlatformMfaService } from "./platform-mfa.service";
import {
  PlatformLoginMetadata,
  PlatformSessionService,
  PlatformSessionTokenContext,
} from "./platform-session.service";
import * as bcrypt from "bcrypt";
import { assertPasswordPolicy } from "./password-policy";

const LOGIN_WINDOW_MS = 15 * 60 * 1000;
const LOGIN_LOCK_MS = 15 * 60 * 1000;
const LOGIN_MAX_FAILED_ATTEMPTS = 5;

type LoginAttemptState = {
  failedCount: number;
  firstFailedAt: number;
  lockedUntil?: number;
};

const loginAttempts = new Map<string, LoginAttemptState>();

function normalizeLoginKey(email: string) {
  return String(email || "").trim().toLowerCase();
}

function nowMs() {
  return Date.now();
}

// An opaque, signed-token-only proof derived from the *current* password hash.
// Changing the password invalidates all previously issued business-user JWTs
// without changing the User database model or platform-session behavior.
function tenantPasswordRevision(userId: string, passwordHash: string) {
  const secret = getRuntimeEnvironment().jwtSecret;
  return createHmac("sha256", secret)
    .update("softzeno-tenant-password-revision:v1\0")
    .update(userId)
    .update("\0")
    .update(passwordHash)
    .digest("hex");
}

@Injectable()
export class AuthService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly jwtService: JwtService,
    private readonly subscriptionPolicy: SubscriptionPolicyService,
    private readonly platformSessions: PlatformSessionService,
    private readonly platformMfa: PlatformMfaService,
  ) {}

  private assertLoginAllowed(loginKey: string) {
    if (!loginKey) return;
    const attempt = loginAttempts.get(loginKey);
    if (!attempt?.lockedUntil) return;
    const now = nowMs();
    if (attempt.lockedUntil <= now) {
      loginAttempts.delete(loginKey);
      return;
    }
    throw new ForbiddenException(
      "Too many failed login attempts. Please try again later.",
    );
  }

  private recordLoginFailure(loginKey: string) {
    if (!loginKey) return;
    const now = nowMs();
    const current = loginAttempts.get(loginKey);
    if (!current || now - current.firstFailedAt > LOGIN_WINDOW_MS) {
      loginAttempts.set(loginKey, {
        failedCount: 1,
        firstFailedAt: now,
      });
      return;
    }
    const failedCount = current.failedCount + 1;
    loginAttempts.set(loginKey, {
      failedCount,
      firstFailedAt: current.firstFailedAt,
      lockedUntil:
        failedCount >= LOGIN_MAX_FAILED_ATTEMPTS
          ? now + LOGIN_LOCK_MS
          : current.lockedUntil,
    });
  }

  private clearLoginFailures(loginKey: string) {
    if (!loginKey) return;
    loginAttempts.delete(loginKey);
  }

  async login(dto: LoginDto, metadata: PlatformLoginMetadata = {}) {
    const loginKey = normalizeLoginKey(dto.email);
    const loginEmail = String(dto.email || "").trim().toLowerCase();

    const user = await this.prisma.user.findUnique({
      where: { email: loginEmail },
      include: {
        business: {
          include: {
            subscriptions: {
              orderBy: { createdAt: "desc" },
              take: 1,
            },
          },
        },
        platformMembership: {
          select: {
            id: true,
            reference: true,
            role: true,
            status: true,
            accessExpiresAt: true,
            securityVersion: true,
            mfaRequired: true,
            failedLoginCount: true,
            firstFailedLoginAt: true,
            lockedUntil: true,
            version: true,
          },
        },
      },
    });

    const isPlatformAccount = Boolean(
      user && !user.businessId && user.platformMembership,
    );

    if (isPlatformAccount) {
      this.platformSessions.assertLoginAllowed(user?.platformMembership!);
    } else {
      this.assertLoginAllowed(loginKey);
    }

    if (!user) {
      this.recordLoginFailure(loginKey);
      throw new UnauthorizedException("Invalid email or password");
    }

    const passwordMatch = await bcrypt.compare(dto.password, user.password);
    if (!passwordMatch) {
      if (isPlatformAccount && user.platformMembership) {
        await this.platformSessions.recordLoginFailure(
          user.platformMembership.id,
          user.id,
          metadata,
        );
      } else {
        this.recordLoginFailure(loginKey);
      }
      throw new UnauthorizedException("Invalid email or password");
    }

    await this.assertUserAndSubscriptionAccess(user);

    if (isPlatformAccount && user.platformMembership) {
      const mfa = await this.platformMfa.createLoginRequirement({
        userId: user.id,
        name: user.name,
        email: user.email,
        membership: {
          id: user.platformMembership.id,
          role: user.platformMembership.role,
          status: user.platformMembership.status,
          accessExpiresAt: user.platformMembership.accessExpiresAt,
          mfaRequired: user.platformMembership.mfaRequired,
        },
        metadata,
      });

      if (mfa) {
        return {
          accessToken: null,
          mustChangePassword: user.mustChangePassword,
          mfa,
          user: {
            id: user.id,
            name: user.name,
            email: user.email,
            role: user.role,
            status: user.status,
            businessId: user.businessId,
            platformRole: user.platformMembership.role,
            platformMembership: {
              id: user.platformMembership.id,
              reference: user.platformMembership.reference,
              role: user.platformMembership.role,
              status: user.platformMembership.status,
              accessExpiresAt: user.platformMembership.accessExpiresAt,
              securityVersion: user.platformMembership.securityVersion,
              mfaRequired: true,
              version: user.platformMembership.version,
            },
            platformSession: null,
          },
        };
      }
    } else {
      this.clearLoginFailures(loginKey);
    }

    return this.completeAuthenticatedLogin(user, metadata);
  }

  async startPlatformMfaEnrollment(challengeToken: string) {
    return this.platformMfa.startEnrollment(challengeToken);
  }

  async confirmPlatformMfaEnrollment(
    dto: ConfirmPlatformMfaEnrollmentDto,
    metadata: PlatformLoginMetadata = {},
  ) {
    const result = await this.platformMfa.confirmEnrollment(
      dto.challengeToken,
      dto.code,
    );
    const user = await this.requirePlatformLoginUser(
      result.userId,
      result.membershipId,
    );
    const authenticated = await this.completeAuthenticatedLogin(
      user,
      metadata,
      true,
    );

    return {
      ...authenticated,
      recoveryCodes: result.recoveryCodes,
      recoveryCodesReturnedOnce: result.recoveryCodesReturnedOnce,
    };
  }

  async verifyPlatformMfa(
    dto: VerifyPlatformMfaDto,
    metadata: PlatformLoginMetadata = {},
  ) {
    const result = await this.platformMfa.verifyLogin({
      challengeToken: dto.challengeToken,
      code: dto.code,
      recoveryCode: dto.recoveryCode,
    });
    const user = await this.requirePlatformLoginUser(
      result.userId,
      result.membershipId,
    );
    const authenticated = await this.completeAuthenticatedLogin(
      user,
      metadata,
      true,
    );

    return {
      ...authenticated,
      recoveryCodeUsed: result.recoveryCodeUsed,
    };
  }

  getPlatformMfaStatus(userId: string, membershipId: string) {
    return this.platformMfa.getStatus(userId, membershipId);
  }

  regeneratePlatformMfaRecoveryCodes(input: {
    userId: string;
    membershipId: string;
    currentSessionId?: string | null;
    dto: RegeneratePlatformMfaRecoveryCodesDto;
  }) {
    return this.platformMfa.regenerateRecoveryCodes({
      userId: input.userId,
      membershipId: input.membershipId,
      currentSessionId: input.currentSessionId,
      currentPassword: input.dto.currentPassword,
      code: input.dto.code,
      confirmation: input.dto.confirmation,
    });
  }

  private async requirePlatformLoginUser(
    userId: string,
    membershipId: string,
  ) {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      include: {
        business: {
          include: {
            subscriptions: {
              orderBy: { createdAt: "desc" },
              take: 1,
            },
          },
        },
        platformMembership: {
          select: {
            id: true,
            reference: true,
            role: true,
            status: true,
            accessExpiresAt: true,
            securityVersion: true,
            mfaRequired: true,
            failedLoginCount: true,
            firstFailedLoginAt: true,
            lockedUntil: true,
            version: true,
          },
        },
      },
    });

    if (
      !user ||
      user.businessId ||
      !user.platformMembership ||
      user.platformMembership.id !== membershipId
    ) {
      throw new UnauthorizedException(
        "Platform MFA challenge identity is no longer valid.",
      );
    }

    await this.assertUserAndSubscriptionAccess(user);
    return user;
  }

  private async completeAuthenticatedLogin(
    user: any,
    metadata: PlatformLoginMetadata,
    mfaVerified = false,
  ) {
    let platformSession: Awaited<
      ReturnType<PlatformSessionService["createLoginSession"]>
    > | null = null;

    if (!user.businessId && user.platformMembership) {
      platformSession = await this.platformSessions.createLoginSession({
        userId: user.id,
        membership: user.platformMembership,
        metadata,
        mfaVerified,
      });
    }

    // Business-user sessions are persisted so a single logout can revoke
    // one JWT without invalidating the user's other devices. Platform accounts
    // continue to use their existing PlatformSession infrastructure.
    let tenantSession: { sessionId: string; jwtId: string } | null = null;
    if (user.businessId) {
      const sessionId = randomUUID();
      const jwtId = randomUUID();
      const expiresAt = new Date(
        Date.now() + getRuntimeEnvironment().jwtExpiresInSeconds * 1000,
      );
      await this.prisma.tenantSession.create({
        data: {
          userId: user.id,
          businessId: user.businessId,
          sessionId,
          jwtId,
          expiresAt,
        },
      });
      tenantSession = { sessionId, jwtId };
    }

    const token = await this.jwtService.signAsync({
      sub: user.id,
      email: user.email,
      role: user.role,
      businessId: user.businessId,
      sid: platformSession?.sessionId ?? tenantSession?.sessionId ?? null,
      jti: platformSession?.jwtId ?? tenantSession?.jwtId ?? null,
      pmid: user.platformMembership?.id ?? null,
      sv: user.platformMembership?.securityVersion ?? null,
      mfa: Boolean(mfaVerified),
      pwd: Boolean(user.mustChangePassword),
      tpv: user.businessId
        ? tenantPasswordRevision(user.id, user.password)
        : null,
    });

    return {
      accessToken: token,
      mustChangePassword: user.mustChangePassword,
      mfa: null,
      user: {
        id: user.id,
        name: user.name,
        email: user.email,
        role: user.role,
        status: user.status,
        businessId: user.businessId,
        platformMembership: user.platformMembership
          ? {
              id: user.platformMembership.id,
              reference: user.platformMembership.reference,
              role: user.platformMembership.role,
              status: user.platformMembership.status,
              accessExpiresAt: user.platformMembership.accessExpiresAt,
              securityVersion: user.platformMembership.securityVersion,
              mfaRequired: Boolean(user.platformMembership.mfaRequired),
              version: user.platformMembership.version,
            }
          : null,
        platformRole: user.platformMembership?.role ?? null,
        platformSession: platformSession
          ? {
              reference: platformSession.reference,
              status: platformSession.status,
              deviceLabel: platformSession.deviceLabel,
              createdAt: platformSession.createdAt,
              expiresAt: platformSession.expiresAt,
              lastSeenAt: platformSession.lastSeenAt,
            }
          : null,
      },
    };
  }

  async getSessionUser(
    userId: string,
    tokenContext: PlatformSessionTokenContext & {
      tenantPasswordRevision?: string | null;
    } = {},
    includeInternalSessionId = false,
  ) {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      include: {
        business: {
          include: {
            subscriptions: {
              orderBy: { createdAt: "desc" },
              take: 1,
            },
          },
        },
        outletAccesses: {
          where: { isActive: true },
          select: {
            businessId: true,
            outletId: true,
            role: true,
            permissions: true,
            isPrimary: true,
            isActive: true,
          },
        },
        platformMembership: {
          select: {
            id: true,
            reference: true,
            role: true,
            status: true,
            accessExpiresAt: true,
            securityVersion: true,
            mfaRequired: true,
            version: true,
          },
        },
      },
    });

    if (!user) {
      throw new UnauthorizedException("Session user not found");
    }

    // JwtStrategy is the authorized entry point with includeInternalSessionId=true.
    // All authenticated tenant requests must carry a revision for the live
    // password. Existing JWTs without this claim require a one-time sign-in.
    // The /auth/me controller re-fetches the already-authenticated user with
    // includeInternalSessionId=false; it does not revalidate a second JWT.
    if (includeInternalSessionId && user.businessId) {
      const provided = tokenContext.tenantPasswordRevision;
      const expected = tenantPasswordRevision(user.id, user.password);
      if (
        typeof provided !== "string" ||
        !/^[a-f0-9]{64}$/.test(provided) ||
        !timingSafeEqual(Buffer.from(expected, "hex"), Buffer.from(provided, "hex"))
      ) {
        throw new UnauthorizedException("Session expired. Please sign in again.");
      }

      const sessionId = String(tokenContext.sessionId || "").trim();
      const jwtId = String(tokenContext.jwtId || "").trim();
      if (!sessionId || !jwtId) {
        throw new UnauthorizedException("Session expired. Please sign in again.");
      }
      const activeTenantSession = await this.prisma.tenantSession.findFirst({
        where: {
          userId: user.id,
          businessId: user.businessId,
          sessionId,
          jwtId,
          revokedAt: null,
          expiresAt: { gt: new Date() },
        },
        select: { id: true },
      });
      if (!activeTenantSession) {
        throw new UnauthorizedException("Session expired. Please sign in again.");
      }
    }

    // Do not use the mutable User.updatedAt timestamp as a tenant-session
    // revision. A normal user-record update can be newer than JWT iat and
    // incorrectly reject a freshly issued token on /auth/me.
    //
    // Security-sensitive owner recovery remains fail-closed below through the
    // live pending ClientOwnerInvitation + mustChangePassword check in
    // assertUserAndSubscriptionAccess(). User status, client lifecycle and
    // subscription access are also revalidated from the database on every
    // authenticated request.

    const commercialPolicy =
      await this.assertUserAndSubscriptionAccess(user);

    const platformSession =
      !user.businessId && user.platformMembership
        ? await this.platformSessions.validatePlatformSession({
            userId: user.id,
            liveMembership: {
              id: user.platformMembership.id,
              role: user.platformMembership.role,
              mfaRequired: Boolean(user.platformMembership.mfaRequired),
              securityVersion: user.platformMembership.securityVersion,
            },
            token: tokenContext,
          })
        : null;

    return {
      userId: user.id,
      id: user.id,
      name: user.name,
      email: user.email,
      role: user.role,
      status: user.status,
      businessId: user.businessId,
      mustChangePassword: user.mustChangePassword,
      outletAccesses: user.outletAccesses,
      platformMembership: user.platformMembership
        ? {
            id: user.platformMembership.id,
            reference: user.platformMembership.reference,
            role: user.platformMembership.role,
            status: user.platformMembership.status,
            accessExpiresAt: user.platformMembership.accessExpiresAt,
            securityVersion: user.platformMembership.securityVersion,
            mfaRequired: Boolean(user.platformMembership.mfaRequired),
            version: user.platformMembership.version,
          }
        : null,
      platformRole: user.platformMembership?.role ?? null,
      commercialAccess: commercialPolicy
        ? this.commercialAccessSnapshot(commercialPolicy)
        : null,
      platformSession,
      ...(includeInternalSessionId && (platformSession || user.businessId)
        ? {
            sessionId: String(tokenContext.sessionId || ""),
            platformMfaVerified: Boolean(platformSession && tokenContext.mfaVerified),
          }
        : {}),
    };
  }

  async logout(
    userId: string,
    sessionId?: string | null,
    businessId?: string | null,
  ) {
    if (businessId) {
      const normalizedSessionId = String(sessionId || "").trim();
      if (!normalizedSessionId) {
        throw new UnauthorizedException("Session expired. Please sign in again.");
      }
      // Only revoke the server-validated session belonging to this user and
      // business; concurrent sessions on other devices remain active.
      const changed = await this.prisma.tenantSession.updateMany({
        where: {
          userId,
          businessId,
          sessionId: normalizedSessionId,
          revokedAt: null,
        },
        data: { revokedAt: new Date() },
      });
      return {
        message: "Signed out successfully.",
        serverSessionRevoked: changed.count > 0,
      };
    }
    return this.platformSessions.logoutCurrentSession(userId, sessionId);
  }

  async listPlatformSessions(userId: string, currentSessionId?: string | null) {
    return this.platformSessions.listOwnSessions(userId, currentSessionId);
  }

  async revokePlatformSession(input: {
    userId: string;
    sessionReference: string;
    currentSessionId?: string | null;
    reason: string;
  }) {
    return this.platformSessions.revokeOwnSession(input);
  }

  async revokeAllPlatformSessions(input: {
    userId: string;
    membershipId: string;
    reason: string;
    confirmation: string;
  }) {
    return this.platformSessions.revokeAllOwnSessions(input);
  }

  async changePassword(
    userId: string,
    currentPassword: string,
    newPassword: string,
  ) {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: {
        id: true,
        businessId: true,
        email: true,
        name: true,
        password: true,
        platformMembership: {
          select: {
            id: true,
            securityVersion: true,
          },
        },
      },
    });
    if (!user) throw new UnauthorizedException("User not found");

    const passwordMatch = await bcrypt.compare(currentPassword, user.password);
    if (!passwordMatch) {
      throw new UnauthorizedException("Current password is incorrect");
    }

    assertPasswordPolicy(newPassword, user.email, user.name, "Password");
    if (await bcrypt.compare(newPassword, user.password)) {
      throw new BadRequestException(
        "Choose a new password that is different from the current password.",
      );
    }
    const hashedPassword = await bcrypt.hash(newPassword, 12);

    if (!user.businessId && user.platformMembership) {
      const now = new Date();
      const result = await this.prisma.$transaction(
        async (tx) => {
          await tx.user.update({
            where: { id: userId },
            data: {
              password: hashedPassword,
              mustChangePassword: false,
              status: UserStatus.ACTIVE,
            },
          });

          const membership = await tx.platformStaffMembership.update({
            where: { id: user.platformMembership!.id },
            data: {
              securityVersion: { increment: 1 },
              failedLoginCount: 0,
              firstFailedLoginAt: null,
              lockedUntil: null,
              version: { increment: 1 },
            },
            select: {
              id: true,
              securityVersion: true,
            },
          });

          const revoked = await tx.platformSession.updateMany({
            where: {
              userId,
              status: PlatformSessionStatus.ACTIVE,
            },
            data: {
              status: PlatformSessionStatus.REVOKED,
              revokedAt: now,
              revokedByUserId: userId,
              revocationReason: "Password changed.",
            },
          });

          await tx.platformAccessEvent.create({
            data: {
              action: PlatformAccessEventAction.PASSWORD_CHANGED,
              actorUserId: userId,
              actorMembershipId: membership.id,
              targetUserId: userId,
              targetMembershipId: membership.id,
              reason:
                "Platform password changed and all active sessions were revoked.",
              afterState: {
                securityVersion: membership.securityVersion,
              },
              metadata: {
                revokedSessionCount: revoked.count,
                passwordPersisted: false,
              },
            },
          });

          await tx.platformAuditLog.create({
            data: {
              actorUserId: userId,
              action: "PLATFORM_PASSWORD_CHANGED",
              entityType: "PlatformStaffMembership",
              entityId: membership.id,
              description:
                "Platform account password changed and active sessions were revoked.",
              afterState: {
                securityVersion: membership.securityVersion,
              },
              metadata: {
                revokedSessionCount: revoked.count,
                passwordPersisted: false,
              },
            },
          });

          return {
            securityVersion: membership.securityVersion,
            revokedSessionCount: revoked.count,
          };
        },
        {
          isolationLevel: Prisma.TransactionIsolationLevel.Serializable,
          timeout: 15_000,
        },
      );

      return {
        message: "Password changed successfully.",
        reauthenticationRequired: true,
        ...result,
      };
    }

    await this.prisma.user.update({
      where: { id: userId },
      data: {
        password: hashedPassword,
        mustChangePassword: false,
        status: UserStatus.ACTIVE,
      },
    });

    return {
      message: "Password changed successfully",
      reauthenticationRequired: true,
    };
  }

  async getOwnerInvitation(token: string) {
    const normalizedToken = String(token || "").trim();
    if (normalizedToken.length < 20) {
      throw new NotFoundException("Owner setup invitation is invalid or expired.");
    }

    const invitation = await this.prisma.clientOwnerInvitation.findUnique({
      where: { tokenHash: this.hashInvitationToken(normalizedToken) },
      select: {
        id: true,
        status: true,
        expiresAt: true,
        acceptedAt: true,
        onboardingDraftId: true,
        user: {
          select: {
            name: true,
            email: true,
            status: true,
            mustChangePassword: true,
          },
        },
        business: {
          select: {
            name: true,
            legalName: true,
            lifecycleStatus: true,
          },
        },
      },
    });

    if (!invitation) {
      throw new NotFoundException("Owner setup invitation is invalid or expired.");
    }

    const effectiveStatus =
      invitation.status === ClientOwnerInvitationStatus.PENDING &&
      invitation.expiresAt.getTime() <= Date.now()
        ? ClientOwnerInvitationStatus.EXPIRED
        : invitation.status;

    return {
      invitationId: invitation.id,
      status: effectiveStatus,
      expiresAt: invitation.expiresAt,
      acceptedAt: invitation.acceptedAt,
      purpose: invitation.onboardingDraftId ? "ACTIVATION" : "RECOVERY",
      owner: invitation.user,
      business: invitation.business,
      canAccept:
        effectiveStatus === ClientOwnerInvitationStatus.PENDING &&
        invitation.business.lifecycleStatus === BusinessLifecycleStatus.ACTIVE &&
        invitation.user.status !== UserStatus.SUSPENDED &&
        (invitation.user.status !== UserStatus.ACTIVE ||
          invitation.user.mustChangePassword),
    };
  }

  async acceptOwnerInvitation(dto: AcceptOwnerInvitationDto) {
    const token = String(dto.token || "").trim();
    if (token.length < 20) {
      throw new BadRequestException("Owner setup invitation is invalid or expired.");
    }

    const tokenHash = this.hashInvitationToken(token);
    const invitation = await this.prisma.clientOwnerInvitation.findUnique({
      where: { tokenHash },
      include: {
        user: true,
        business: {
          include: {
            subscriptions: {
              orderBy: { createdAt: "desc" },
              take: 1,
            },
          },
        },
      },
    });

    if (!invitation) {
      throw new NotFoundException("Owner setup invitation is invalid or expired.");
    }
    if (invitation.status !== ClientOwnerInvitationStatus.PENDING) {
      throw new ConflictException(
        "Owner setup invitation has already been used or revoked.",
      );
    }
    if (
      invitation.user.status === UserStatus.ACTIVE &&
      !invitation.user.mustChangePassword
    ) {
      throw new ConflictException(
        "The owner account is already active. Use the audited password-reset flow instead.",
      );
    }
    if (invitation.user.status === UserStatus.SUSPENDED) {
      throw new ForbiddenException(
        "A suspended owner account cannot be activated through onboarding.",
      );
    }
    if (invitation.expiresAt.getTime() <= Date.now()) {
      await this.prisma.clientOwnerInvitation.update({
        where: { id: invitation.id },
        data: { status: ClientOwnerInvitationStatus.EXPIRED },
      });
      throw new ForbiddenException("Owner setup invitation has expired.");
    }
    if (invitation.user.businessId !== invitation.businessId) {
      throw new ForbiddenException("Owner setup invitation is not valid for this client.");
    }

    await this.assertUserAndSubscriptionAccess(
      {
        ...invitation.user,
        business: invitation.business,
      },
      this.prisma,
      { allowPendingOwnerSetup: true },
    );

    this.assertStrongPassword(dto.password, invitation.user.email, invitation.user.name);

    if (
      invitation.onboardingDraftId === null &&
      invitation.user.password &&
      (await bcrypt.compare(dto.password, invitation.user.password))
    ) {
      throw new BadRequestException(
        "You are using your current password. Choose a different password to complete account recovery.",
      );
    }

    const passwordHash = await bcrypt.hash(dto.password, 12);

    const completed = await this.prisma.$transaction(
      async (tx) => {
        const current = await tx.clientOwnerInvitation.findUnique({
          where: { id: invitation.id },
          include: {
            user: {
              select: {
                status: true,
                mustChangePassword: true,
              },
            },
          },
        });
        if (!current || current.status !== ClientOwnerInvitationStatus.PENDING) {
          throw new ForbiddenException(
            "Owner setup invitation is no longer available.",
          );
        }
        if (
          current.user.status === UserStatus.ACTIVE &&
          !current.user.mustChangePassword
        ) {
          throw new ConflictException(
            "The owner account is already active. Use the audited password-reset flow instead.",
          );
        }
        if (current.user.status === UserStatus.SUSPENDED) {
          throw new ForbiddenException(
            "A suspended owner account cannot be activated through onboarding.",
          );
        }
        if (current.expiresAt.getTime() <= Date.now()) {
          await tx.clientOwnerInvitation.update({
            where: { id: current.id },
            data: { status: ClientOwnerInvitationStatus.EXPIRED },
          });
          throw new ForbiddenException("Owner setup invitation has expired.");
        }

        const currentBusiness = await tx.business.findUnique({
          where: { id: invitation.businessId },
          include: {
            subscriptions: {
              orderBy: { createdAt: "desc" },
              take: 1,
            },
          },
        });

        if (!currentBusiness) {
          throw new ForbiddenException("Client business is no longer available.");
        }

        await this.assertUserAndSubscriptionAccess(
          {
            id: invitation.userId,
            role: "OWNER",
            mustChangePassword: current.user.mustChangePassword,
            status: current.user.status,
            businessId: invitation.businessId,
            business: currentBusiness,
          },
          tx,
          { allowPendingOwnerSetup: true },
        );

        const user = await tx.user.update({
          where: { id: invitation.userId },
          data: {
            password: passwordHash,
            status: UserStatus.ACTIVE,
            mustChangePassword: false,
          },
          select: {
            id: true,
            name: true,
            email: true,
            role: true,
            status: true,
            businessId: true,
          },
        });

        await tx.clientOwnerInvitation.update({
          where: { id: current.id },
          data: {
            status: ClientOwnerInvitationStatus.ACCEPTED,
            acceptedAt: new Date(),
          },
        });

        await tx.clientOwnerInvitation.updateMany({
          where: {
            userId: invitation.userId,
            id: { not: current.id },
            status: ClientOwnerInvitationStatus.PENDING,
          },
          data: {
            status: ClientOwnerInvitationStatus.REVOKED,
            revokedAt: new Date(),
          },
        });

        await tx.platformAuditLog.create({
          data: {
            actorUserId: user.id,
            targetBusinessId: invitation.businessId,
            action: "CLIENT_OWNER_INVITATION_ACCEPTED",
            entityType: "ClientOwnerInvitation",
            entityId: current.id,
            description: "Client owner completed secure account activation.",
            afterState: {
              userId: user.id,
              email: user.email,
              role: user.role,
              status: user.status,
            },
            metadata: {
              passwordPersistedInAudit: false,
              invitationTokenPersisted: false,
            },
          },
        });

        return user;
      },
      {
        isolationLevel: Prisma.TransactionIsolationLevel.Serializable,
        timeout: 15_000,
      },
    );

    return {
      message: "Owner account activated successfully.",
      user: completed,
      loginPath: "/login",
    };
  }

  private async assertUserAndSubscriptionAccess(
    user: any,
    database: PrismaService | Prisma.TransactionClient = this.prisma,
    options: { allowPendingOwnerSetup?: boolean } = {},
  ) {
    if (user.status === UserStatus.SUSPENDED) {
      throw new ForbiddenException("User account is suspended");
    }

    if (!user.businessId) {
      this.assertPlatformAccess(user);
      return null;
    }

    if (
      !options.allowPendingOwnerSetup &&
      String(user.role || "") === "OWNER" &&
      Boolean(user.mustChangePassword) &&
      String(user.id || "").trim()
    ) {
      const pendingOwnerSetup =
        await database.clientOwnerInvitation.findFirst({
          where: {
            userId: String(user.id),
            status: ClientOwnerInvitationStatus.PENDING,
            expiresAt: { gt: new Date() },
          },
          select: { id: true },
        });
      if (pendingOwnerSetup) {
        throw new UnauthorizedException(
          "Owner account recovery is pending. Use the latest secure recovery link.",
        );
      }
    }

    const lifecycleStatus = user.business?.lifecycleStatus;
    if (lifecycleStatus !== BusinessLifecycleStatus.ACTIVE) {
      if (lifecycleStatus === BusinessLifecycleStatus.SUSPENDED) {
        throw new ForbiddenException(
          "Client access is suspended. Contact platform administration.",
        );
      }
      if (lifecycleStatus === BusinessLifecycleStatus.ARCHIVED) {
        throw new ForbiddenException(
          "Client access is archived and no longer available.",
        );
      }
      throw new ForbiddenException(
        "Client access is not active. Complete platform activation first.",
      );
    }

    return this.subscriptionPolicy.assertTenantAccess(
      user.businessId,
      database,
    );
  }

  private commercialAccessSnapshot(policy: any) {
    const now = Date.now();
    const subscription = policy?.subscription || null;
    const status = String(policy?.effectiveStatus || "UNSUBSCRIBED");
    const endsAt = subscription?.endsAt
      ? new Date(subscription.endsAt)
      : null;
    const graceEndsAt = subscription?.graceEndsAt
      ? new Date(subscription.graceEndsAt)
      : null;
    const effectiveEnd =
      status === "GRACE" && graceEndsAt ? graceEndsAt : endsAt;
    const millisecondsRemaining = effectiveEnd
      ? effectiveEnd.getTime() - now
      : null;
    const daysRemaining =
      millisecondsRemaining === null
        ? null
        : Math.max(0, Math.ceil(millisecondsRemaining / 86_400_000));
    const warningLevel =
      status === "GRACE"
        ? "GRACE"
        : daysRemaining === null || daysRemaining > 30
          ? "NONE"
          : daysRemaining <= 1
            ? "CRITICAL"
            : daysRemaining <= 7
              ? "URGENT"
              : "NOTICE";

    return {
      effectiveStatus: policy.effectiveStatus,
      accessAllowed: Boolean(policy.accessAllowed),
      accessMessage: String(policy.accessMessage || ""),
      planName: subscription?.planName ?? null,
      startsAt: subscription?.startsAt?.toISOString?.() ?? null,
      endsAt: endsAt?.toISOString() ?? null,
      graceEndsAt: graceEndsAt?.toISOString() ?? null,
      daysRemaining,
      warningLevel,
    };
  }

  private assertPlatformAccess(user: any) {
    const membership = user.platformMembership;
    if (!membership) {
      throw new ForbiddenException(
        "Platform access is not configured for this account.",
      );
    }

    if (membership.status !== PlatformStaffStatus.ACTIVE) {
      if (membership.status === PlatformStaffStatus.SUSPENDED) {
        throw new ForbiddenException("Platform access is suspended.");
      }
      throw new ForbiddenException("Platform access is archived.");
    }

    if (
      membership.accessExpiresAt &&
      new Date(membership.accessExpiresAt).getTime() <= Date.now()
    ) {
      throw new ForbiddenException("Platform access has expired.");
    }

    if (
      !["SUPER_ADMIN", "SUPPORT_ADMIN", "SALES_ADMIN"].includes(
        String(user.role || ""),
      )
    ) {
      throw new ForbiddenException(
        "This account role is not eligible for platform access.",
      );
    }
  }

  private assertStrongPassword(password: string, email: string, name: string) {
    if (password.length < 12) {
      throw new BadRequestException("Password must contain at least 12 characters.");
    }
    if (!/[a-z]/.test(password)) {
      throw new BadRequestException("Password must include a lowercase letter.");
    }
    if (!/[A-Z]/.test(password)) {
      throw new BadRequestException("Password must include an uppercase letter.");
    }
    if (!/[0-9]/.test(password)) {
      throw new BadRequestException("Password must include a number.");
    }
    if (!/[^A-Za-z0-9]/.test(password)) {
      throw new BadRequestException("Password must include a symbol.");
    }

    const lowered = password.toLowerCase();
    const emailLocal = String(email || "").split("@")[0]?.toLowerCase() || "";
    const compactName = String(name || "")
      .toLowerCase()
      .replace(/[^a-z0-9]/g, "");
    const compactPassword = lowered.replace(/[^a-z0-9]/g, "");

    if (emailLocal.length >= 4 && lowered.includes(emailLocal)) {
      throw new BadRequestException("Password must not contain the email name.");
    }
    if (compactName.length >= 4 && compactPassword.includes(compactName)) {
      throw new BadRequestException("Password must not contain the account name.");
    }
  }

  private hashInvitationToken(token: string) {
    return createHash("sha256").update(token).digest("hex");
  }
}

