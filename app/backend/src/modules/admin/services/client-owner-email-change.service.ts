import {
  BadRequestException, ConflictException, ForbiddenException,
  Injectable, NotFoundException, ServiceUnavailableException,
} from "@nestjs/common";
import {
  PlatformMfaEnrollmentStatus, PlatformSessionStatus,
  PlatformStaffRole, PlatformStaffStatus, PlatformAccessEventAction, Prisma, UserRole,
  ClientOwnerInvitationStatus,
} from "@prisma/client";
import * as bcrypt from "bcrypt";
import { createHmac, randomBytes, randomUUID, timingSafeEqual } from "crypto";
import { PrismaService } from "../../../database/prisma/prisma.service";
import {
  RequestClientOwnerEmailChangeDto,
  CompleteClientOwnerEmailChangeDto,
  VerifyClientOwnerEmailProofDto,
} from "../dto/client-owner-email-change.dto";

const OPERATION_PERMISSION = "clients.owner_email.change";
const REQUEST_CONFIRM = "REQUEST OWNER EMAIL CHANGE";
const FINISH_CONFIRM = "CONFIRM OWNER EMAIL CHANGE";
const TTL_MS = 20 * 60 * 1000;
const MAX_PROOF_FAILURES = 5;
const FRESH_SESSION_MS = 10 * 60 * 1000;

type Actor = {
  userId: string; email: string; role: string; businessId: string | null;
  sessionId?: string | null; platformMfaVerified?: boolean;
  platformMembership?: { id: string; role: string; status: string } | null;
};

function hashProof(reference: string, channel: string, code: string) {
  const secret = String(process.env.JWT_SECRET || "").trim();
  if (secret.length < 16) throw new ServiceUnavailableException("Security configuration incomplete.");
  return createHmac("sha256", secret)
    .update(`owner-email-change:v1:${reference}:${channel}:${code}`, "utf8")
    .digest("hex");
}

function matchesHash(expected: string, actual: string) {
  return /^[a-f0-9]{64}$/.test(expected) && /^[a-f0-9]{64}$/.test(actual) &&
    timingSafeEqual(Buffer.from(expected, "hex"), Buffer.from(actual, "hex"));
}

function emailConfig() {
  const key = String(process.env.SOFTZENO_OWNER_EMAIL_RESEND_API_KEY || "").trim();
  const from = String(process.env.SOFTZENO_OWNER_EMAIL_FROM || "").trim();
  if (!key || !from || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(from)) {
    return null;
  }
  return { key, from };
}

@Injectable()
export class ClientOwnerEmailChangeService {
  constructor(private readonly prisma: PrismaService) {}

  // Fresh MFA must be proven by the *validated session* and not by an
  // untrusted boolean supplied by the browser. The sensitive authority also
  // requires an explicit manual grant, even for PLATFORM_OWNER/SUPER_ADMIN.
  private async requirePrivilegedActor(actor: Actor, currentPassword?: string) {
    if (actor.businessId || !actor.platformMembership?.id ||
        !actor.sessionId || !actor.platformMfaVerified) {
      throw new ForbiddenException("A fresh MFA-verified platform session is required.");
    }
    const member = await this.prisma.platformStaffMembership.findUnique({
      where: { id: actor.platformMembership.id },
      select: {
        id: true, userId: true, role: true, status: true,
        accessExpiresAt: true, permissionGrants: true, permissionDenials: true,
        failedLoginCount: true, firstFailedLoginAt: true, lockedUntil: true,
        mfaEnrollment: { select: { status: true } },
        user: { select: { password: true } },
      },
    });
    if (!member || member.userId !== actor.userId ||
        member.status !== PlatformStaffStatus.ACTIVE ||
        ![PlatformStaffRole.PLATFORM_OWNER, PlatformStaffRole.SUPER_ADMIN].includes(member.role as any) ||
        (member.accessExpiresAt && member.accessExpiresAt <= new Date()) ||
        !member.permissionGrants.includes(OPERATION_PERMISSION) ||
        member.permissionDenials.includes(OPERATION_PERMISSION) ||
        member.mfaEnrollment?.status !== PlatformMfaEnrollmentStatus.ACTIVE) {
      throw new ForbiddenException("Explicit owner-email authority and active MFA are required.");
    }
    if (member.lockedUntil && member.lockedUntil > new Date()) {
      throw new ForbiddenException("Platform authentication is temporarily locked.");
    }
    const session = await this.prisma.platformSession.findFirst({
      where: {
        sessionId: actor.sessionId, userId: actor.userId, membershipId: member.id,
        status: PlatformSessionStatus.ACTIVE,
        createdAt: { gte: new Date(Date.now() - FRESH_SESSION_MS) },
        expiresAt: { gt: new Date() },
      }, select: { id: true },
    });
    if (!session) throw new ForbiddenException("Sign in with MFA again before this sensitive action.");
    if (currentPassword !== undefined &&
        !(await bcrypt.compare(String(currentPassword || ""), member.user.password))) {
      const now = new Date();
      const resetWindow = !member.firstFailedLoginAt || now.getTime() - member.firstFailedLoginAt.getTime() > 15 * 60_000;
      const failures = resetWindow ? 1 : member.failedLoginCount + 1;
      await this.prisma.$transaction(async (tx) => {
        await tx.platformStaffMembership.update({
          where: { id: member.id },
          data: {
            failedLoginCount: failures,
            firstFailedLoginAt: resetWindow ? now : member.firstFailedLoginAt,
            lockedUntil: failures >= 5 ? new Date(now.getTime() + 15 * 60_000) : null,
          },
        });
        await tx.platformAccessEvent.create({ data: {
          action: failures >= 5 ? PlatformAccessEventAction.LOGIN_LOCKED : PlatformAccessEventAction.LOGIN_FAILED,
          targetUserId: actor.userId,
          targetMembershipId: member.id,
          reason: "Sensitive owner-email operation failed administrator password verification.",
          metadata: { passwordPersisted: false, attemptsInWindow: failures },
        }});
      });
      throw new ForbiddenException("Current administrator credentials could not be verified.");
    }
    return member;
  }

  async readiness(actor: Actor, businessId: string) {
    // Readiness is intentionally available only to platform Super Admins.
    if (actor.businessId || !["SUPER_ADMIN", "PLATFORM_OWNER"].includes(
      String(actor.platformMembership?.role || actor.role))) {
      throw new ForbiddenException("Platform administrator required.");
    }
    const owner = await this.prisma.user.findFirst({
      where: { businessId, role: UserRole.OWNER },
      select: { id: true, email: true, mustChangePassword: true },
    });
    if (!owner) throw new NotFoundException("Client owner account not found.");
    const membership = actor.platformMembership?.id
      ? await this.prisma.platformStaffMembership.findUnique({
          where: { id: actor.platformMembership.id },
          select: { permissionGrants: true, permissionDenials: true },
        }) : null;
    const configured = Boolean(emailConfig());
    const ownerInboxDeliverable = !owner.email.toLowerCase().endsWith(".invalid") && !owner.mustChangePassword;
    const granted = Boolean(membership?.permissionGrants.includes(OPERATION_PERMISSION) &&
      !membership.permissionDenials.includes(OPERATION_PERMISSION));
    return {
      ownerEmail: owner.email,
      deliveryConfigured: configured,
      explicitAuthorityGranted: granted,
      eligibleToRequest: configured && granted && ownerInboxDeliverable && Boolean(actor.platformMfaVerified),
      ownerInboxDeliverable,
      ownerRecoveryRequired: !ownerInboxDeliverable,
      verificationRequired: ["FRESH_PLATFORM_MFA_AND_PASSWORD", "OLD_INBOX_PROOF", "NEW_INBOX_PROOF", "FINAL_ADMIN_CONFIRMATION"],
      delivery: configured ? "RESEND_API_CONFIGURED" : "NOT_CONFIGURED",
    };
  }

  async initiate(actor: Actor, businessId: string, dto: RequestClientOwnerEmailChangeDto) {
    const config = emailConfig();
    if (!config) throw new ServiceUnavailableException({
      code: "OWNER_EMAIL_DELIVERY_NOT_CONFIGURED",
      message: "Verified owner-email change is disabled until a real email provider is configured.",
    });
    await this.requirePrivilegedActor(actor, dto.currentPassword);
    if (dto.confirmation !== REQUEST_CONFIRM) throw new BadRequestException(`Type ${REQUEST_CONFIRM} to continue.`);
    const proposedEmail = String(dto.proposedEmail || "").trim().toLowerCase();
    const reason = String(dto.reason || "").trim();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(proposedEmail) || proposedEmail.length > 180 || reason.length < 12 || reason.length > 500) {
      throw new BadRequestException("Provide a valid new email and a reason of 12–500 characters.");
    }
    const owner = await this.prisma.user.findFirst({
      where: { businessId, role: UserRole.OWNER },
      select: { id: true, email: true, updatedAt: true, mustChangePassword: true },
    });
    if (!owner) throw new NotFoundException("Client owner account not found.");
    if (owner.mustChangePassword || owner.email === proposedEmail ||
        owner.email.toLowerCase().endsWith(".invalid")) {
      throw new ConflictException("Owner must have a completed account and a deliverable existing email. Use controlled recovery for inaccessible addresses.");
    }
    if (await this.prisma.user.findUnique({ where: { email: proposedEmail }, select: { id: true } })) {
      throw new ConflictException("That email is already registered.");
    }
    const existing = await this.prisma.clientOwnerEmailChange.findFirst({
      where: { ownerUserId: owner.id,
        OR: [
          { status: { in: ["PENDING", "SENT"] }, expiresAt: { gt: new Date() } },
          { createdAt: { gt: new Date(Date.now() - 2 * 60_000) } },
        ],
      },
      select: { id: true },
    });
    if (existing) throw new ConflictException("An owner email change is pending or was requested too recently.");
    const reference = `OEC-${randomUUID().replace(/-/g, "").slice(0, 16).toUpperCase()}`;
    const oldCode = randomBytes(12).toString("base64url");
    const newCode = randomBytes(12).toString("base64url");
    const expiresAt = new Date(Date.now() + TTL_MS);
    const pending = await this.prisma.clientOwnerEmailChange.create({
      data: {
        reference, businessId, ownerUserId: owner.id, actorUserId: actor.userId,
        previousEmail: owner.email, proposedEmail,
        oldProofHash: hashProof(reference, "OLD", oldCode),
        newProofHash: hashProof(reference, "NEW", newCode),
        status: "PENDING", reason, ownerUpdatedAt: owner.updatedAt, expiresAt,
      }, select: { id: true, reference: true, expiresAt: true },
    });
    try {
      await this.deliver(config, owner.email, reference, "OLD", oldCode, expiresAt);
      await this.deliver(config, proposedEmail, reference, "NEW", newCode, expiresAt);
      await this.prisma.clientOwnerEmailChange.updateMany({
        where: { id: pending.id, status: "PENDING" }, data: { status: "SENT" },
      });
      await this.prisma.platformAuditLog.create({ data: {
        actorUserId: actor.userId, targetBusinessId: businessId,
        action: "CLIENT_OWNER_EMAIL_CHANGE_REQUESTED", entityType: "ClientOwnerEmailChange", entityId: pending.id,
        description: "Owner email replacement requested; independent inbox verification required.",
        metadata: { reference, reason, proofCodesStoredPlaintext: false, delivery: "provider_acknowledged", expiresAt: expiresAt.toISOString() },
      }});
    } catch {
      await this.prisma.$transaction(async (tx) => {
        await tx.clientOwnerEmailChange.updateMany({
          where: { id: pending.id, status: { in: ["PENDING", "SENT"] } },
          data: { status: "CANCELLED", cancelledAt: new Date() },
        });
        await tx.platformAuditLog.create({ data: {
          actorUserId: actor.userId, targetBusinessId: businessId,
          action: "CLIENT_OWNER_EMAIL_CHANGE_DELIVERY_FAILED", entityType: "ClientOwnerEmailChange",
          entityId: pending.id,
          description: "Owner email change request cancelled because verification delivery failed.",
          metadata: { reference, proofCodesStoredPlaintext: false, delivery: "failed", reason },
        }});
      });
      throw new ServiceUnavailableException("Email delivery did not complete. The request was cancelled; no owner email was changed.");
    }
    return { reference, expiresAt, status: "AWAITING_INBOX_PROOFS", messagesDispatched: 2, codesExposedToAdministrator: false };
  }

  async verifyProof(dto: VerifyClientOwnerEmailProofDto) {
    const reference = String(dto.reference || "").trim().toUpperCase();
    const channel = dto.channel;
    const code = String(dto.code || "").trim();
    if (!/^OEC-[A-F0-9]{16}$/.test(reference) || !["OLD", "NEW"].includes(channel) ||
      !/^[a-zA-Z0-9_-]{16}$/.test(code)) {
      throw new BadRequestException("Invalid or expired verification details.");
    }
    const item = await this.prisma.clientOwnerEmailChange.findUnique({ where: { reference } });
    if (!item || item.status !== "SENT" || item.expiresAt <= new Date()) {
      throw new BadRequestException("Invalid or expired verification details.");
    }
    const old = channel === "OLD";
    const failureCount = old ? item.oldFailures : item.newFailures;
    const verifiedAt = old ? item.oldVerifiedAt : item.newVerifiedAt;
    if (verifiedAt) {
      if (!matchesHash(old ? item.oldProofHash : item.newProofHash, hashProof(reference, channel, code))) {
        throw new BadRequestException("Invalid or expired verification details.");
      }
      return { verified: true, channel };
    }
    if (failureCount >= MAX_PROOF_FAILURES) throw new ForbiddenException("Verification attempts exceeded.");
    const expected = old ? item.oldProofHash : item.newProofHash;
    if (!matchesHash(expected, hashProof(reference, channel, code))) {
      await this.prisma.clientOwnerEmailChange.updateMany({
        where: { id: item.id, status: "SENT", expiresAt: { gt: new Date() },
          ...(old ? { oldFailures: { lt: MAX_PROOF_FAILURES } } : { newFailures: { lt: MAX_PROOF_FAILURES } }) },
        data: old ? { oldFailures: { increment: 1 } } : { newFailures: { increment: 1 } },
      });
      throw new BadRequestException("Invalid or expired verification details.");
    }
    const changed = await this.prisma.clientOwnerEmailChange.updateMany({
      where: { id: item.id, status: "SENT", expiresAt: { gt: new Date() },
        ...(old ? { oldVerifiedAt: null, oldFailures: { lt: MAX_PROOF_FAILURES } } :
          { newVerifiedAt: null, newFailures: { lt: MAX_PROOF_FAILURES } }) },
      data: old ? { oldVerifiedAt: new Date() } : { newVerifiedAt: new Date() },
    });
    if (changed.count !== 1) throw new ConflictException("Verification status changed. Refresh and retry.");
    return { verified: true, channel };
  }

  async status(actor: Actor, businessId: string, reference: string) {
    await this.requirePrivilegedActor(actor);
    const item = await this.prisma.clientOwnerEmailChange.findUnique({
      where: { reference },
      select: {
        businessId: true, reference: true, status: true, createdAt: true, expiresAt: true,
        previousEmail: true, proposedEmail: true, oldVerifiedAt: true, newVerifiedAt: true,
      },
    });
    if (!item || item.businessId !== businessId) throw new NotFoundException("Request not found.");
    return {
      reference: item.reference, status: item.status, expiresAt: item.expiresAt,
      oldInboxVerified: Boolean(item.oldVerifiedAt), newInboxVerified: Boolean(item.newVerifiedAt),
      readyToComplete: item.status === "SENT" && item.expiresAt > new Date() && Boolean(item.oldVerifiedAt && item.newVerifiedAt),
      previousEmail: item.previousEmail, proposedEmail: item.proposedEmail,
    };
  }

  async complete(actor: Actor, businessId: string, reference: string, dto: CompleteClientOwnerEmailChangeDto) {
    await this.requirePrivilegedActor(actor, dto.currentPassword);
    if (dto.confirmation !== FINISH_CONFIRM) throw new BadRequestException(`Type ${FINISH_CONFIRM} to continue.`);
    const now = new Date();
    return this.prisma.$transaction(async (tx) => {
      const item = await tx.clientOwnerEmailChange.findUnique({ where: { reference } });
      if (!item || item.businessId !== businessId || item.actorUserId !== actor.userId) {
        throw new NotFoundException("Owner email change request not found for this administrator.");
      }
      if (item.status !== "SENT" || item.expiresAt <= now || !item.oldVerifiedAt || !item.newVerifiedAt) {
        throw new ConflictException("Both inbox verifications must be complete and unexpired.");
      }
      const changed = await tx.clientOwnerEmailChange.updateMany({
        where: { id: item.id, status: "SENT", expiresAt: { gt: now },
          oldVerifiedAt: { not: null }, newVerifiedAt: { not: null } },
        data: { status: "COMPLETED", completedAt: now },
      });
      if (changed.count !== 1) throw new ConflictException("This request was already completed or revoked.");
      const oldOwner = await tx.user.findUnique({ where: { id: item.ownerUserId }, select: { id: true, email: true, businessId: true, role: true, updatedAt: true } });
      if (!oldOwner || oldOwner.businessId !== businessId || oldOwner.role !== UserRole.OWNER ||
          oldOwner.email !== item.previousEmail || oldOwner.updatedAt.getTime() !== item.ownerUpdatedAt.getTime()) {
        throw new ConflictException("Owner identity changed since the request was initiated. Restart verification.");
      }
      const collision = await tx.user.findUnique({ where: { email: item.proposedEmail }, select: { id: true } });
      if (collision) throw new ConflictException("The replacement email is now in use.");
      const updated = await tx.user.updateMany({
        where: { id: oldOwner.id, email: item.previousEmail, businessId, role: UserRole.OWNER, updatedAt: item.ownerUpdatedAt },
        data: { email: item.proposedEmail },
      });
      if (updated.count !== 1) throw new ConflictException("Owner identity changed during confirmation.");
      const sessions = await tx.tenantSession.updateMany({
        where: { userId: oldOwner.id, businessId, revokedAt: null }, data: { revokedAt: now },
      });
      await tx.clientOwnerInvitation.updateMany({
        where: { userId: oldOwner.id, status: ClientOwnerInvitationStatus.PENDING },
        data: { status: ClientOwnerInvitationStatus.REVOKED, revokedAt: now },
      });
      await tx.platformAuditLog.create({ data: {
        actorUserId: actor.userId, targetBusinessId: businessId,
        action: "CLIENT_OWNER_EMAIL_CHANGED", entityType: "User", entityId: oldOwner.id,
        description: "Verified owner login email changed and tenant sessions revoked.",
        beforeState: { ownerUserId: oldOwner.id, email: item.previousEmail },
        afterState: { ownerUserId: oldOwner.id, email: item.proposedEmail },
        metadata: { reference, reason: item.reason, oldInboxVerified: true,
          newInboxVerified: true, adminFreshMfa: true, tenantSessionsRevoked: sessions.count,
          rawVerificationCodesLogged: false },
      }});
      return { completed: true, reference, ownerEmail: item.proposedEmail,
        revokedTenantSessions: sessions.count, ownerMustSignInAgain: true };
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
  }

  private async deliver(config: { key: string; from: string }, recipient: string,
    reference: string, channel: "OLD" | "NEW", code: string, expiresAt: Date) {
    const response = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { "Authorization": `Bearer ${config.key}`, "Content-Type": "application/json" },
      body: JSON.stringify({ from: config.from, to: [recipient],
        subject: channel === "OLD" ? "SoftZeno: approve existing owner email" : "SoftZeno: verify replacement owner email",
        text: `A SoftZeno owner email change was requested.\nReference: ${reference}\nInbox: ${channel}\nVerification code: ${code}\nExpires: ${expiresAt.toISOString()}\n\nEnter the reference, inbox type, and code at the SoftZeno email verification page. Never share this code with an administrator. If you did not request this, contact SoftZeno support.`,
      }),
      signal: AbortSignal.timeout(10_000),
    });
    if (!response.ok) throw new Error("Delivery provider rejected the request.");
  }
}
