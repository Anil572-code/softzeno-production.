import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  UnauthorizedException,
} from "@nestjs/common";
import {
  PlatformAccessEventAction,
  PlatformMfaChallengePurpose,
  PlatformMfaChallengeStatus,
  PlatformMfaEnrollmentStatus,
  PlatformSessionStatus,
  PlatformStaffRole,
  PlatformStaffStatus,
  Prisma,
} from "@prisma/client";
import * as bcrypt from "bcrypt";
import {
  createCipheriv,
  createDecipheriv,
  createHash,
  createHmac,
  randomBytes,
  randomUUID,
  timingSafeEqual,
} from "crypto";
import { getRuntimeEnvironment } from "../config/environment";
import { PrismaService } from "../database/prisma/prisma.service";
import { PlatformLoginMetadata } from "./platform-session.service";

const CHALLENGE_TTL_MS = 10 * 60 * 1000;
const MFA_FAILURE_WINDOW_MS = 15 * 60 * 1000;
const MFA_LOCK_MS = 15 * 60 * 1000;
const MFA_MAX_FAILED_ATTEMPTS = 5;
const TOTP_PERIOD_SECONDS = 30;
const TOTP_DIGITS = 6;
const TOTP_WINDOW = 1;
const RECOVERY_CODE_COUNT = 10;
const RECOVERY_CONFIRMATION = "REGENERATE MY MFA RECOVERY CODES";
const BASE32_ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";

const MANDATORY_MFA_ROLES = new Set<PlatformStaffRole>([
  PlatformStaffRole.PLATFORM_OWNER,
  PlatformStaffRole.PLATFORM_ADMIN,
  PlatformStaffRole.FINANCE_ADMIN,
]);

type ChallengeRecord = Prisma.PlatformMfaChallengeGetPayload<{
  include: {
    enrollment: true;
    membership: {
      select: {
        id: true;
        userId: true;
        role: true;
        status: true;
        accessExpiresAt: true;
        mfaRequired: true;
      };
    };
    user: {
      select: {
        id: true;
        name: true;
        email: true;
        businessId: true;
      };
    };
  };
}>;

export type PlatformMfaLoginRequirement = {
  status: "ENROLLMENT_REQUIRED" | "VERIFICATION_REQUIRED";
  challengeToken: string;
  challengeReference: string;
  expiresAt: Date;
  methods: Array<"TOTP" | "RECOVERY_CODE">;
  account: {
    name: string;
    email: string;
    role: PlatformStaffRole;
  };
};

@Injectable()
export class PlatformMfaService {
  constructor(private readonly prisma: PrismaService) {}

  isRoleMfaRequired(role: PlatformStaffRole) {
    return MANDATORY_MFA_ROLES.has(role);
  }

  async createLoginRequirement(input: {
    userId: string;
    name: string;
    email: string;
    membership: {
      id: string;
      role: PlatformStaffRole;
      status: PlatformStaffStatus;
      accessExpiresAt: Date | null;
      mfaRequired: boolean;
    };
    metadata: PlatformLoginMetadata;
  }): Promise<PlatformMfaLoginRequirement | null> {
    if (
      getRuntimeEnvironment().platformMfaEnforcement ===
      "disabled"
    ) {
      return null;
    }

    const required =
      input.membership.mfaRequired ||
      this.isRoleMfaRequired(input.membership.role);

    if (!required) return null;

    const enrollment = await this.prisma.platformMfaEnrollment.findUnique({
      where: { membershipId: input.membership.id },
      select: {
        id: true,
        status: true,
      },
    });

    const purpose =
      enrollment?.status === PlatformMfaEnrollmentStatus.ACTIVE
        ? PlatformMfaChallengePurpose.LOGIN
        : PlatformMfaChallengePurpose.ENROLLMENT;

    const now = new Date();
    const expiresAt = new Date(now.getTime() + CHALLENGE_TTL_MS);
    const rawToken = randomBytes(32).toString("base64url");
    const tokenHash = this.hashToken(rawToken);
    const reference = this.makeReference("PMC");

    await this.prisma.$transaction(async (tx) => {
      await tx.platformMfaChallenge.updateMany({
        where: {
          userId: input.userId,
          status: PlatformMfaChallengeStatus.PENDING,
          expiresAt: { lte: now },
        },
        data: {
          status: PlatformMfaChallengeStatus.EXPIRED,
        },
      });

      await tx.platformMfaChallenge.updateMany({
        where: {
          userId: input.userId,
          purpose,
          status: PlatformMfaChallengeStatus.PENDING,
          expiresAt: { gt: now },
        },
        data: {
          status: PlatformMfaChallengeStatus.REVOKED,
          consumedAt: now,
        },
      });

      await tx.platformMfaChallenge.create({
        data: {
          reference,
          tokenHash,
          userId: input.userId,
          membershipId: input.membership.id,
          enrollmentId: enrollment?.id ?? null,
          purpose,
          expiresAt,
          userAgent: this.cleanMetadataValue(input.metadata.userAgent, 500),
          ipAddress: this.cleanMetadataValue(input.metadata.ipAddress, 120),
        },
      });
    });

    return {
      status:
        purpose === PlatformMfaChallengePurpose.ENROLLMENT
          ? "ENROLLMENT_REQUIRED"
          : "VERIFICATION_REQUIRED",
      challengeToken: rawToken,
      challengeReference: reference,
      expiresAt,
      methods:
        purpose === PlatformMfaChallengePurpose.ENROLLMENT
          ? ["TOTP"]
          : ["TOTP", "RECOVERY_CODE"],
      account: {
        name: input.name,
        email: input.email,
        role: input.membership.role,
      },
    };
  }

  async startEnrollment(challengeToken: string) {
    const challenge = await this.requireChallenge(
      challengeToken,
      PlatformMfaChallengePurpose.ENROLLMENT,
    );

    if (
      challenge.membership.status !== PlatformStaffStatus.ACTIVE ||
      challenge.membership.userId !== challenge.userId
    ) {
      throw new ForbiddenException("Platform access is not active.");
    }

    if (
      challenge.membership.accessExpiresAt &&
      challenge.membership.accessExpiresAt.getTime() <= Date.now()
    ) {
      throw new ForbiddenException("Platform access has expired.");
    }

    if (
      challenge.enrollment?.status === PlatformMfaEnrollmentStatus.ACTIVE
    ) {
      throw new ConflictException("Authenticator MFA is already active.");
    }

    const secret = this.base32Encode(randomBytes(20));
    const encrypted = this.encryptSecret(
      secret,
      challenge.membershipId,
    );
    const now = new Date();
    const reference =
      challenge.enrollment?.reference || this.makeReference("PME");

    const enrollment = await this.prisma.$transaction(async (tx) => {
      const saved = await tx.platformMfaEnrollment.upsert({
        where: { membershipId: challenge.membershipId },
        create: {
          reference,
          userId: challenge.userId,
          membershipId: challenge.membershipId,
          status: PlatformMfaEnrollmentStatus.PENDING,
          encryptedSecret: encrypted.ciphertext,
          secretIv: encrypted.iv,
          secretAuthTag: encrypted.authTag,
          encryptionKeyVersion: encrypted.keyVersion,
        },
        update: {
          status: PlatformMfaEnrollmentStatus.PENDING,
          encryptedSecret: encrypted.ciphertext,
          secretIv: encrypted.iv,
          secretAuthTag: encrypted.authTag,
          encryptionKeyVersion: encrypted.keyVersion,
          activatedAt: null,
          disabledAt: null,
          failedAttemptCount: 0,
          firstFailedAttemptAt: null,
          lockedUntil: null,
          version: { increment: 1 },
        },
        select: {
          id: true,
          reference: true,
        },
      });

      await tx.platformMfaChallenge.update({
        where: { id: challenge.id },
        data: { enrollmentId: saved.id },
      });

      await tx.platformAccessEvent.create({
        data: {
          action: PlatformAccessEventAction.MFA_ENROLLMENT_STARTED,
          targetUserId: challenge.userId,
          targetMembershipId: challenge.membershipId,
          reason: "Authenticator MFA enrollment started after password verification.",
          metadata: {
            challengeReference: challenge.reference,
            enrollmentReference: saved.reference,
            secretPersistedPlaintext: false,
          },
        },
      });

      return saved;
    });

    const issuer = "SoftZeno";
    const label = `${issuer}:${challenge.user.email}`;
    const otpauthUri =
      `otpauth://totp/${encodeURIComponent(label)}` +
      `?secret=${secret}` +
      `&issuer=${encodeURIComponent(issuer)}` +
      `&algorithm=SHA1&digits=${TOTP_DIGITS}&period=${TOTP_PERIOD_SECONDS}`;

    return {
      enrollmentReference: enrollment.reference,
      setupKey: secret,
      otpauthUri,
      issuer,
      accountName: challenge.user.email,
      algorithm: "SHA1" as const,
      digits: TOTP_DIGITS,
      periodSeconds: TOTP_PERIOD_SECONDS,
      expiresAt: challenge.expiresAt,
      message:
        "Scan the QR code or enter the setup key manually, then confirm the current six-digit code.",
    };
  }

  async confirmEnrollment(challengeToken: string, code: string) {
    const challenge = await this.requireChallenge(
      challengeToken,
      PlatformMfaChallengePurpose.ENROLLMENT,
    );

    const enrollment = await this.requireEnrollmentForChallenge(challenge);
    this.assertEnrollmentNotLocked(enrollment);

    const secret = this.decryptSecret(enrollment, challenge.membershipId);

    if (!this.verifyTotp(secret, code)) {
      await this.recordVerificationFailure(challenge, enrollment.id);
      throw new UnauthorizedException("The authenticator code is invalid.");
    }

    const recoveryCodes = this.generateRecoveryCodes();
    const now = new Date();

    await this.prisma.$transaction(async (tx) => {
      const consumedChallenge = await tx.platformMfaChallenge.updateMany({
        where: {
          id: challenge.id,
          status: PlatformMfaChallengeStatus.PENDING,
          expiresAt: { gt: now },
        },
        data: {
          status: PlatformMfaChallengeStatus.CONSUMED,
          verifiedAt: now,
          consumedAt: now,
        },
      });

      if (consumedChallenge.count !== 1) {
        throw new ConflictException(
          "The MFA challenge was already used in another request.",
        );
      }

      await tx.platformMfaRecoveryCode.updateMany({
        where: {
          enrollmentId: enrollment.id,
          revokedAt: null,
        },
        data: {
          revokedAt: now,
          revocationReason: "MFA enrollment completed with a new recovery-code set.",
        },
      });

      await tx.platformMfaRecoveryCode.createMany({
        data: recoveryCodes.map((recoveryCode) => ({
          enrollmentId: enrollment.id,
          codeHash: this.hashRecoveryCode(recoveryCode),
        })),
      });

      await tx.platformMfaEnrollment.update({
        where: { id: enrollment.id },
        data: {
          status: PlatformMfaEnrollmentStatus.ACTIVE,
          activatedAt: now,
          disabledAt: null,
          lastVerifiedAt: now,
          failedAttemptCount: 0,
          firstFailedAttemptAt: null,
          lockedUntil: null,
          recoveryCodesGeneratedAt: now,
          version: { increment: 1 },
        },
      });

      await tx.platformAccessEvent.create({
        data: {
          action: PlatformAccessEventAction.MFA_ENABLED,
          actorUserId: challenge.userId,
          actorMembershipId: challenge.membershipId,
          targetUserId: challenge.userId,
          targetMembershipId: challenge.membershipId,
          reason: "Authenticator MFA enabled for the platform account.",
          afterState: {
            enrollmentStatus: PlatformMfaEnrollmentStatus.ACTIVE,
            recoveryCodeCount: recoveryCodes.length,
          },
          metadata: {
            challengeReference: challenge.reference,
            secretPersistedPlaintext: false,
            recoveryCodesPersistedPlaintext: false,
          },
        },
      });

      await tx.platformAuditLog.create({
        data: {
          actorUserId: challenge.userId,
          action: "PLATFORM_MFA_ENABLED",
          entityType: "PlatformMfaEnrollment",
          entityId: enrollment.id,
          description: "Authenticator MFA enabled and recovery codes generated.",
          metadata: {
            recoveryCodeCount: recoveryCodes.length,
            plaintextPersisted: false,
          },
        },
      });
    });

    return {
      userId: challenge.userId,
      membershipId: challenge.membershipId,
      recoveryCodes,
      recoveryCodesReturnedOnce: true,
    };
  }

  async verifyLogin(input: {
    challengeToken: string;
    code?: string;
    recoveryCode?: string;
  }) {
    if (!input.code && !input.recoveryCode) {
      throw new BadRequestException(
        "Enter an authenticator code or a recovery code.",
      );
    }

    if (input.code && input.recoveryCode) {
      throw new BadRequestException(
        "Use either an authenticator code or a recovery code, not both.",
      );
    }

    const challenge = await this.requireChallenge(
      input.challengeToken,
      PlatformMfaChallengePurpose.LOGIN,
    );
    const enrollment = await this.requireEnrollmentForChallenge(challenge);

    if (enrollment.status !== PlatformMfaEnrollmentStatus.ACTIVE) {
      throw new ForbiddenException("Authenticator MFA enrollment is not active.");
    }

    this.assertEnrollmentNotLocked(enrollment);

    let recoveryCodeId: string | null = null;
    let recoveryCodeUsed = false;

    if (input.code) {
      const secret = this.decryptSecret(enrollment, challenge.membershipId);

      if (!this.verifyTotp(secret, input.code)) {
        await this.recordVerificationFailure(challenge, enrollment.id);
        throw new UnauthorizedException("The authenticator code is invalid.");
      }
    } else {
      const codeHash = this.hashRecoveryCode(input.recoveryCode || "");
      const recoveryCode = await this.prisma.platformMfaRecoveryCode.findUnique({
        where: {
          enrollmentId_codeHash: {
            enrollmentId: enrollment.id,
            codeHash,
          },
        },
        select: {
          id: true,
          consumedAt: true,
          revokedAt: true,
        },
      });

      if (
        !recoveryCode ||
        recoveryCode.consumedAt ||
        recoveryCode.revokedAt
      ) {
        await this.recordVerificationFailure(challenge, enrollment.id);
        throw new UnauthorizedException("The recovery code is invalid or already used.");
      }

      recoveryCodeId = recoveryCode.id;
      recoveryCodeUsed = true;
    }

    const now = new Date();

    await this.prisma.$transaction(async (tx) => {
      const consumedChallenge = await tx.platformMfaChallenge.updateMany({
        where: {
          id: challenge.id,
          status: PlatformMfaChallengeStatus.PENDING,
          expiresAt: { gt: now },
        },
        data: {
          status: PlatformMfaChallengeStatus.CONSUMED,
          verifiedAt: now,
          consumedAt: now,
        },
      });

      if (consumedChallenge.count !== 1) {
        throw new ConflictException(
          "The MFA challenge was already used in another request.",
        );
      }

      if (recoveryCodeId) {
        const consumed = await tx.platformMfaRecoveryCode.updateMany({
          where: {
            id: recoveryCodeId,
            consumedAt: null,
            revokedAt: null,
          },
          data: { consumedAt: now },
        });

        if (consumed.count !== 1) {
          throw new ConflictException(
            "The recovery code was already used in another request.",
          );
        }
      }

      await tx.platformMfaEnrollment.update({
        where: { id: enrollment.id },
        data: {
          lastVerifiedAt: now,
          failedAttemptCount: 0,
          firstFailedAttemptAt: null,
          lockedUntil: null,
        },
      });

      await tx.platformAccessEvent.create({
        data: {
          action: recoveryCodeUsed
            ? PlatformAccessEventAction.MFA_RECOVERY_CODE_USED
            : PlatformAccessEventAction.MFA_VERIFIED,
          actorUserId: challenge.userId,
          actorMembershipId: challenge.membershipId,
          targetUserId: challenge.userId,
          targetMembershipId: challenge.membershipId,
          reason: recoveryCodeUsed
            ? "Platform MFA verified with a one-time recovery code."
            : "Platform MFA verified with an authenticator code.",
          metadata: {
            challengeReference: challenge.reference,
            recoveryCodeUsed,
            submittedCodePersisted: false,
          },
        },
      });
    });

    return {
      userId: challenge.userId,
      membershipId: challenge.membershipId,
      recoveryCodeUsed,
    };
  }

  async getStatus(userId: string, membershipId: string) {
    const membership = await this.prisma.platformStaffMembership.findUnique({
      where: { id: membershipId },
      select: {
        id: true,
        userId: true,
        role: true,
        status: true,
        mfaRequired: true,
        mfaEnrollment: {
          select: {
            id: true,
            reference: true,
            status: true,
            activatedAt: true,
            lastVerifiedAt: true,
            recoveryCodesGeneratedAt: true,
            lockedUntil: true,
            version: true,
            _count: {
              select: {
                recoveryCodes: {
                  where: {
                    consumedAt: null,
                    revokedAt: null,
                  },
                },
              },
            },
          },
        },
      },
    });

    if (!membership || membership.userId !== userId) {
      throw new NotFoundException("Platform MFA status is not available.");
    }

    const environment = getRuntimeEnvironment();
    const required =
      membership.mfaRequired || this.isRoleMfaRequired(membership.role);
    const enrollment = membership.mfaEnrollment;

    return {
      required,
      enforcement: environment.platformMfaEnforcement,
      deploymentMode: environment.deploymentMode,
      role: membership.role,
      status: enrollment?.status ?? "NOT_ENROLLED",
      active: enrollment?.status === PlatformMfaEnrollmentStatus.ACTIVE,
      enrollmentReference: enrollment?.reference ?? null,
      activatedAt: enrollment?.activatedAt ?? null,
      lastVerifiedAt: enrollment?.lastVerifiedAt ?? null,
      recoveryCodesGeneratedAt:
        enrollment?.recoveryCodesGeneratedAt ?? null,
      recoveryCodesRemaining:
        enrollment?._count.recoveryCodes ?? 0,
      lockedUntil: enrollment?.lockedUntil ?? null,
      version: enrollment?.version ?? null,
      methods:
        enrollment?.status === PlatformMfaEnrollmentStatus.ACTIVE
          ? (["TOTP", "RECOVERY_CODE"] as const)
          : ([] as const),
    };
  }

  async regenerateRecoveryCodes(input: {
    userId: string;
    membershipId: string;
    currentSessionId?: string | null;
    currentPassword: string;
    code: string;
    confirmation: string;
  }) {
    if (input.confirmation !== RECOVERY_CONFIRMATION) {
      throw new BadRequestException(
        `Type ${RECOVERY_CONFIRMATION} to continue.`,
      );
    }

    const user = await this.prisma.user.findUnique({
      where: { id: input.userId },
      select: {
        id: true,
        password: true,
        platformMembership: {
          select: {
            id: true,
            status: true,
            mfaEnrollment: true,
          },
        },
      },
    });

    if (
      !user ||
      !user.platformMembership ||
      user.platformMembership.id !== input.membershipId
    ) {
      throw new ForbiddenException("Platform MFA management is unavailable.");
    }

    if (user.platformMembership.status !== PlatformStaffStatus.ACTIVE) {
      throw new ForbiddenException("Platform access is not active.");
    }

    const passwordMatch = await bcrypt.compare(
      input.currentPassword,
      user.password,
    );

    if (!passwordMatch) {
      await this.recordAuthenticatedVerificationFailure({
        userId: input.userId,
        membershipId: input.membershipId,
        enrollmentId: user.platformMembership.mfaEnrollment?.id ?? null,
        factor: "PASSWORD",
      });
      throw new ForbiddenException(
        "Current password or authenticator code is incorrect.",
      );
    }

    const enrollment = user.platformMembership.mfaEnrollment;

    if (!enrollment || enrollment.status !== PlatformMfaEnrollmentStatus.ACTIVE) {
      throw new ForbiddenException("Authenticator MFA is not active.");
    }

    this.assertEnrollmentNotLocked(enrollment);
    const secret = this.decryptSecret(enrollment, input.membershipId);

    if (!this.verifyTotp(secret, input.code)) {
      await this.recordAuthenticatedVerificationFailure({
        userId: input.userId,
        membershipId: input.membershipId,
        enrollmentId: enrollment.id,
        factor: "TOTP",
      });
      throw new ForbiddenException(
        "Current password or authenticator code is incorrect.",
      );
    }

    const recoveryCodes = this.generateRecoveryCodes();
    const now = new Date();
    const normalizedCurrentSessionId = String(
      input.currentSessionId || "",
    ).trim();

    const result = await this.prisma.$transaction(async (tx) => {
      await tx.platformMfaRecoveryCode.updateMany({
        where: {
          enrollmentId: enrollment.id,
          revokedAt: null,
        },
        data: {
          revokedAt: now,
          revocationReason: "Recovery-code set regenerated.",
        },
      });

      await tx.platformMfaRecoveryCode.createMany({
        data: recoveryCodes.map((recoveryCode) => ({
          enrollmentId: enrollment.id,
          codeHash: this.hashRecoveryCode(recoveryCode),
        })),
      });

      await tx.platformMfaEnrollment.update({
        where: { id: enrollment.id },
        data: {
          recoveryCodesGeneratedAt: now,
          lastVerifiedAt: now,
          failedAttemptCount: 0,
          firstFailedAttemptAt: null,
          lockedUntil: null,
          version: { increment: 1 },
        },
      });

      const revoked = await tx.platformSession.updateMany({
        where: {
          userId: input.userId,
          status: PlatformSessionStatus.ACTIVE,
          ...(normalizedCurrentSessionId
            ? { sessionId: { not: normalizedCurrentSessionId } }
            : {}),
        },
        data: {
          status: PlatformSessionStatus.REVOKED,
          revokedAt: now,
          revokedByUserId: input.userId,
          revocationReason: "MFA recovery codes regenerated.",
        },
      });

      await tx.platformAccessEvent.create({
        data: {
          action: PlatformAccessEventAction.MFA_RECOVERY_CODES_REGENERATED,
          actorUserId: input.userId,
          actorMembershipId: input.membershipId,
          targetUserId: input.userId,
          targetMembershipId: input.membershipId,
          reason: "Platform MFA recovery codes regenerated.",
          metadata: {
            recoveryCodeCount: recoveryCodes.length,
            revokedOtherSessionCount: revoked.count,
            currentSessionPreserved: Boolean(normalizedCurrentSessionId),
            recoveryCodesPersistedPlaintext: false,
          },
        },
      });

      await tx.platformAuditLog.create({
        data: {
          actorUserId: input.userId,
          action: "PLATFORM_MFA_RECOVERY_CODES_REGENERATED",
          entityType: "PlatformMfaEnrollment",
          entityId: enrollment.id,
          description:
            "MFA recovery codes regenerated and other platform sessions revoked.",
          metadata: {
            recoveryCodeCount: recoveryCodes.length,
            revokedOtherSessionCount: revoked.count,
            plaintextPersisted: false,
          },
        },
      });

      return { revokedOtherSessionCount: revoked.count };
    });

    return {
      recoveryCodes,
      recoveryCodesReturnedOnce: true,
      ...result,
      message:
        "New recovery codes created. Previous recovery codes are no longer valid.",
    };
  }

  private async requireChallenge(
    rawToken: string,
    purpose: PlatformMfaChallengePurpose,
  ): Promise<ChallengeRecord> {
    const normalized = String(rawToken || "").trim();

    if (normalized.length < 32) {
      throw new NotFoundException("MFA challenge is invalid or expired.");
    }

    const challenge = await this.prisma.platformMfaChallenge.findUnique({
      where: { tokenHash: this.hashToken(normalized) },
      include: {
        enrollment: true,
        membership: {
          select: {
            id: true,
            userId: true,
            role: true,
            status: true,
            accessExpiresAt: true,
            mfaRequired: true,
          },
        },
        user: {
          select: {
            id: true,
            name: true,
            email: true,
            businessId: true,
          },
        },
      },
    });

    if (!challenge || challenge.purpose !== purpose) {
      throw new NotFoundException("MFA challenge is invalid or expired.");
    }

    if (challenge.status !== PlatformMfaChallengeStatus.PENDING) {
      throw new ConflictException("MFA challenge is no longer available.");
    }

    if (challenge.expiresAt.getTime() <= Date.now()) {
      await this.prisma.platformMfaChallenge.updateMany({
        where: {
          id: challenge.id,
          status: PlatformMfaChallengeStatus.PENDING,
        },
        data: { status: PlatformMfaChallengeStatus.EXPIRED },
      });
      throw new ForbiddenException("MFA challenge has expired.");
    }

    if (challenge.user.businessId) {
      throw new ForbiddenException(
        "Platform MFA challenges are available only to platform accounts.",
      );
    }

    return challenge;
  }

  private async requireEnrollmentForChallenge(challenge: ChallengeRecord) {
    const enrollment =
      challenge.enrollment ||
      (await this.prisma.platformMfaEnrollment.findUnique({
        where: { membershipId: challenge.membershipId },
      }));

    if (!enrollment || enrollment.userId !== challenge.userId) {
      throw new NotFoundException("MFA enrollment is not available.");
    }

    return enrollment;
  }

  private assertEnrollmentNotLocked(enrollment: {
    lockedUntil: Date | null;
  }) {
    if (
      enrollment.lockedUntil &&
      enrollment.lockedUntil.getTime() > Date.now()
    ) {
      throw new ForbiddenException({
        code: "PLATFORM_MFA_TEMPORARILY_LOCKED",
        message:
          "Too many invalid MFA attempts. Please try again after the lock expires.",
        lockedUntil: enrollment.lockedUntil,
      });
    }
  }

  private async recordVerificationFailure(
    challenge: ChallengeRecord,
    enrollmentId: string,
  ) {
    const now = new Date();

    await this.prisma.$transaction(async (tx) => {
      const enrollment = await tx.platformMfaEnrollment.findUnique({
        where: { id: enrollmentId },
        select: {
          failedAttemptCount: true,
          firstFailedAttemptAt: true,
          lockedUntil: true,
        },
      });

      if (!enrollment) return;

      const windowExpired =
        !enrollment.firstFailedAttemptAt ||
        now.getTime() - enrollment.firstFailedAttemptAt.getTime() >
          MFA_FAILURE_WINDOW_MS;
      const failedAttemptCount = windowExpired
        ? 1
        : enrollment.failedAttemptCount + 1;
      const firstFailedAttemptAt = windowExpired
        ? now
        : enrollment.firstFailedAttemptAt;
      const lockedUntil =
        failedAttemptCount >= MFA_MAX_FAILED_ATTEMPTS
          ? new Date(now.getTime() + MFA_LOCK_MS)
          : enrollment.lockedUntil &&
              enrollment.lockedUntil.getTime() > now.getTime()
            ? enrollment.lockedUntil
            : null;

      await tx.platformMfaEnrollment.update({
        where: { id: enrollmentId },
        data: {
          failedAttemptCount,
          firstFailedAttemptAt,
          lockedUntil,
        },
      });

      await tx.platformMfaChallenge.update({
        where: { id: challenge.id },
        data: {
          failedAttemptCount: { increment: 1 },
          ...(failedAttemptCount >= MFA_MAX_FAILED_ATTEMPTS
            ? {
                status: PlatformMfaChallengeStatus.REVOKED,
                consumedAt: now,
              }
            : {}),
        },
      });

      await tx.platformAccessEvent.create({
        data: {
          action: PlatformAccessEventAction.MFA_CHALLENGE_FAILED,
          targetUserId: challenge.userId,
          targetMembershipId: challenge.membershipId,
          reason: lockedUntil
            ? "Platform MFA verification locked after repeated invalid attempts."
            : "Platform MFA verification failed.",
          metadata: {
            challengeReference: challenge.reference,
            failedAttemptCount,
            lockedUntil: lockedUntil?.toISOString() ?? null,
            submittedCodePersisted: false,
          },
        },
      });
    });
  }

  private async recordAuthenticatedVerificationFailure(input: {
    userId: string;
    membershipId: string;
    enrollmentId: string | null;
    factor: "PASSWORD" | "TOTP";
  }) {
    const now = new Date();

    await this.prisma.$transaction(async (tx) => {
      let failedAttemptCount: number | null = null;
      let lockedUntil: Date | null = null;

      if (input.factor === "TOTP" && input.enrollmentId) {
        const enrollment = await tx.platformMfaEnrollment.findUnique({
          where: { id: input.enrollmentId },
          select: {
            failedAttemptCount: true,
            firstFailedAttemptAt: true,
            lockedUntil: true,
          },
        });

        if (enrollment) {
          const windowExpired =
            !enrollment.firstFailedAttemptAt ||
            now.getTime() - enrollment.firstFailedAttemptAt.getTime() >
              MFA_FAILURE_WINDOW_MS;
          const nextFailedAttemptCount = windowExpired
            ? 1
            : enrollment.failedAttemptCount + 1;
          failedAttemptCount = nextFailedAttemptCount;
          const firstFailedAttemptAt = windowExpired
            ? now
            : enrollment.firstFailedAttemptAt;
          lockedUntil =
            nextFailedAttemptCount >= MFA_MAX_FAILED_ATTEMPTS
              ? new Date(now.getTime() + MFA_LOCK_MS)
              : enrollment.lockedUntil &&
                  enrollment.lockedUntil.getTime() > now.getTime()
                ? enrollment.lockedUntil
                : null;

          await tx.platformMfaEnrollment.update({
            where: { id: input.enrollmentId },
            data: {
              failedAttemptCount,
              firstFailedAttemptAt,
              lockedUntil,
            },
          });
        }
      }

      await tx.platformAccessEvent.create({
        data: {
          action: PlatformAccessEventAction.MFA_CHALLENGE_FAILED,
          actorUserId: input.userId,
          actorMembershipId: input.membershipId,
          targetUserId: input.userId,
          targetMembershipId: input.membershipId,
          reason:
            input.factor === "TOTP" && lockedUntil
              ? "Recovery-code regeneration locked after repeated invalid authenticator codes."
              : "Recovery-code regeneration reauthentication failed.",
          metadata: {
            context: "RECOVERY_CODE_REGENERATION",
            factor: input.factor,
            failedAttemptCount,
            lockedUntil: lockedUntil?.toISOString() ?? null,
            submittedCredentialPersisted: false,
          },
        },
      });
    });
  }

  private encryptSecret(secret: string, membershipId: string) {
    const environment = getRuntimeEnvironment();
    const iv = randomBytes(12);
    const cipher = createCipheriv(
      "aes-256-gcm",
      environment.platformMfaEncryptionKey,
      iv,
    );
    cipher.setAAD(Buffer.from(membershipId, "utf8"));
    const encrypted = Buffer.concat([
      cipher.update(secret, "utf8"),
      cipher.final(),
    ]);

    return {
      ciphertext: encrypted.toString("base64"),
      iv: iv.toString("base64"),
      authTag: cipher.getAuthTag().toString("base64"),
      keyVersion: environment.platformMfaEncryptionKeyVersion,
    };
  }

  private decryptSecret(
    enrollment: {
      encryptedSecret: string;
      secretIv: string;
      secretAuthTag: string;
      encryptionKeyVersion: number;
    },
    membershipId: string,
  ) {
    const environment = getRuntimeEnvironment();

    if (
      enrollment.encryptionKeyVersion !==
      environment.platformMfaEncryptionKeyVersion
    ) {
      throw new ForbiddenException(
        "MFA encryption-key version mismatch. Use the controlled recovery procedure.",
      );
    }

    try {
      const decipher = createDecipheriv(
        "aes-256-gcm",
        environment.platformMfaEncryptionKey,
        Buffer.from(enrollment.secretIv, "base64"),
      );
      decipher.setAAD(Buffer.from(membershipId, "utf8"));
      decipher.setAuthTag(
        Buffer.from(enrollment.secretAuthTag, "base64"),
      );
      const plaintext = Buffer.concat([
        decipher.update(
          Buffer.from(enrollment.encryptedSecret, "base64"),
        ),
        decipher.final(),
      ]);
      return plaintext.toString("utf8");
    } catch {
      throw new ForbiddenException(
        "MFA secret could not be decrypted. Use the controlled recovery procedure.",
      );
    }
  }

  private verifyTotp(secret: string, submittedCode: string) {
    const normalizedCode = String(submittedCode || "").replace(/\s+/g, "");

    if (!/^\d{6}$/.test(normalizedCode)) return false;

    const counter = Math.floor(Date.now() / 1000 / TOTP_PERIOD_SECONDS);

    for (let offset = -TOTP_WINDOW; offset <= TOTP_WINDOW; offset += 1) {
      const expected = this.totp(secret, counter + offset);
      const expectedBuffer = Buffer.from(expected, "utf8");
      const submittedBuffer = Buffer.from(normalizedCode, "utf8");

      if (
        expectedBuffer.length === submittedBuffer.length &&
        timingSafeEqual(expectedBuffer, submittedBuffer)
      ) {
        return true;
      }
    }

    return false;
  }

  private totp(secret: string, counter: number) {
    const key = this.base32Decode(secret);
    const counterBuffer = Buffer.alloc(8);
    counterBuffer.writeBigUInt64BE(BigInt(counter));
    const digest = createHmac("sha1", key).update(counterBuffer).digest();
    const offset = digest[digest.length - 1] & 0x0f;
    const binary =
      ((digest[offset] & 0x7f) << 24) |
      ((digest[offset + 1] & 0xff) << 16) |
      ((digest[offset + 2] & 0xff) << 8) |
      (digest[offset + 3] & 0xff);
    return String(binary % 10 ** TOTP_DIGITS).padStart(
      TOTP_DIGITS,
      "0",
    );
  }

  private base32Encode(input: Buffer) {
    let bits = 0;
    let value = 0;
    let output = "";

    for (const byte of input) {
      value = (value << 8) | byte;
      bits += 8;

      while (bits >= 5) {
        output += BASE32_ALPHABET[(value >>> (bits - 5)) & 31];
        bits -= 5;
      }
    }

    if (bits > 0) {
      output += BASE32_ALPHABET[(value << (5 - bits)) & 31];
    }

    return output;
  }

  private base32Decode(input: string) {
    const normalized = String(input || "")
      .toUpperCase()
      .replace(/=+$/g, "")
      .replace(/[^A-Z2-7]/g, "");
    let bits = 0;
    let value = 0;
    const bytes: number[] = [];

    for (const character of normalized) {
      const index = BASE32_ALPHABET.indexOf(character);
      if (index < 0) continue;
      value = (value << 5) | index;
      bits += 5;

      if (bits >= 8) {
        bytes.push((value >>> (bits - 8)) & 0xff);
        bits -= 8;
      }
    }

    return Buffer.from(bytes);
  }

  private generateRecoveryCodes() {
    return Array.from({ length: RECOVERY_CODE_COUNT }, () => {
      const value = randomBytes(8).toString("hex").toUpperCase();
      return `SZ-${value.slice(0, 4)}-${value.slice(4, 8)}-${value.slice(8, 12)}-${value.slice(12, 16)}`;
    });
  }

  private hashRecoveryCode(code: string) {
    const environment = getRuntimeEnvironment();
    const normalized = String(code || "")
      .trim()
      .toUpperCase()
      .replace(/[^A-Z0-9]/g, "");
    return createHmac(
      "sha256",
      environment.platformMfaEncryptionKey,
    )
      .update(`platform-mfa-recovery-v1:${normalized}`, "utf8")
      .digest("hex");
  }

  private hashToken(token: string) {
    return createHash("sha256").update(token, "utf8").digest("hex");
  }

  private makeReference(prefix: string) {
    return `${prefix}-${randomUUID().replace(/-/g, "").slice(0, 12).toUpperCase()}`;
  }

  private cleanMetadataValue(
    value: string | null | undefined,
    maximumLength: number,
  ) {
    const normalized = String(value || "").trim();
    return normalized ? normalized.slice(0, maximumLength) : null;
  }
}
