import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import {
  BusinessLifecycleStatus,
  ClientOwnerInvitationStatus,
  Prisma,
  SubscriptionStatus,
  UserRole,
  UserStatus,
} from "@prisma/client";
import { PrismaService } from "../../../database/prisma/prisma.service";
import {
  ClientLifecycleAction,
  TransitionClientLifecycleDto,
} from "../dto/transition-client-lifecycle.dto";

type PlatformActor = {
  userId: string;
  email: string;
  role: string;
};

type TransactionClient = Prisma.TransactionClient;

const MAX_IDEMPOTENCY_KEY_LENGTH = 160;
const LIFECYCLE_HISTORY_LIMIT = 100;

@Injectable()
export class ClientLifecycleService {
  constructor(private readonly prisma: PrismaService) {}

  async getLifecycle(businessId: string) {
    const business = await this.prisma.business.findUnique({
      where: { id: businessId },
      select: {
        id: true,
        name: true,
        lifecycleStatus: true,
        lifecycleVersion: true,
        lifecycleChangedAt: true,
        lifecycleReason: true,
        lifecycleChangedBy: {
          select: {
            id: true,
            name: true,
            email: true,
            role: true,
          },
        },
        lifecycleEvents: {
          orderBy: [{ createdAt: "desc" }, { id: "desc" }],
          take: LIFECYCLE_HISTORY_LIMIT,
          select: {
            id: true,
            action: true,
            fromStatus: true,
            toStatus: true,
            versionBefore: true,
            versionAfter: true,
            reason: true,
            actorEmail: true,
            actorRole: true,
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
        },
      },
    });

    if (!business) {
      throw new NotFoundException("Client business not found");
    }

    const activationBlockers =
      business.lifecycleStatus === BusinessLifecycleStatus.DRAFT
        ? await this.prisma.$transaction((tx) =>
            this.getActivationBlockers(tx, business.id),
          )
        : [];

    return this.serializeLifecycle(business, activationBlockers);
  }

  async transition(
    actor: PlatformActor,
    businessId: string,
    dto: TransitionClientLifecycleDto,
    idempotencyKeyHeader?: string,
  ) {
    const idempotencyKey = this.requireIdempotencyKey(idempotencyKeyHeader);
    const reason = this.cleanRequired(dto.reason, "Lifecycle reason is required.", 500);

    const result = await this.prisma.$transaction(
      async (tx) => {
        const replay = await tx.clientLifecycleEvent.findUnique({
          where: { idempotencyKey },
          select: {
            businessId: true,
            action: true,
            afterState: true,
          },
        });

        if (replay) {
          if (
            replay.businessId !== businessId ||
            replay.action !== dto.action
          ) {
            throw new ConflictException({
              code: "IDEMPOTENCY_KEY_REUSED",
              message:
                "This idempotency key was already used for a different lifecycle request.",
            });
          }
          return {
            replay: true as const,
            lifecycle: replay.afterState,
          };
        }

        const business = await tx.business.findUnique({
          where: { id: businessId },
          select: {
            id: true,
            name: true,
            lifecycleStatus: true,
            lifecycleVersion: true,
            lifecycleChangedAt: true,
            lifecycleReason: true,
          },
        });

        if (!business) {
          throw new NotFoundException("Client business not found");
        }

        if (business.lifecycleVersion !== dto.expectedVersion) {
          throw new ConflictException({
            code: "CLIENT_LIFECYCLE_VERSION_CONFLICT",
            message:
              "The client lifecycle changed in another session. Refresh before continuing.",
            currentVersion: business.lifecycleVersion,
            suppliedVersion: dto.expectedVersion,
          });
        }

        // An archived business may only be restored to the exact recorded
        // non-active state from its current ARCHIVE event. Missing provenance
        // is a hard stop, not a reason to guess a prior lifecycle state.
        let archivedFrom: BusinessLifecycleStatus | null = null;
        if (dto.action === ClientLifecycleAction.RESTORE) {
          if (business.lifecycleStatus !== BusinessLifecycleStatus.ARCHIVED) {
            throw new ConflictException({
              code: "INVALID_CLIENT_LIFECYCLE_TRANSITION",
              message: "Only archived clients can be restored.",
              currentStatus: business.lifecycleStatus,
            });
          }
          const archiveEvent = await tx.clientLifecycleEvent.findFirst({
            where: {
              businessId: business.id,
              action: ClientLifecycleAction.ARCHIVE,
              toStatus: BusinessLifecycleStatus.ARCHIVED,
              versionAfter: business.lifecycleVersion,
            },
            select: { fromStatus: true },
            orderBy: [{ createdAt: "desc" }, { id: "desc" }],
          });
          if (
            archiveEvent?.fromStatus !== BusinessLifecycleStatus.DRAFT &&
            archiveEvent?.fromStatus !== BusinessLifecycleStatus.SUSPENDED
          ) {
            throw new ConflictException({
              code: "CLIENT_RESTORE_ARCHIVE_PROVENANCE_REQUIRED",
              message: "Archived state has no verified prior non-active state. Automatic restoration is blocked.",
            });
          }
          archivedFrom = archiveEvent.fromStatus;
        }

        const targetStatus = this.resolveTargetStatus(
          business.lifecycleStatus,
          dto.action,
          archivedFrom,
        );
        this.assertConfirmation(dto.action, business.name, dto.confirmation);

        const activationBlockers =
          dto.action === ClientLifecycleAction.ACTIVATE
            ? await this.getActivationBlockers(tx, business.id)
            : [];

        if (activationBlockers.length > 0) {
          throw new BadRequestException({
            code: "CLIENT_ACTIVATION_BLOCKED",
            message:
              "The client foundation is incomplete. Resolve all activation blockers first.",
            blockers: activationBlockers,
          });
        }

        const changedAt = new Date();
        const versionAfter = business.lifecycleVersion + 1;
        const beforeState = this.lifecycleSnapshot(business);

        const update = await tx.business.updateMany({
          where: {
            id: business.id,
            lifecycleStatus: business.lifecycleStatus,
            lifecycleVersion: business.lifecycleVersion,
          },
          data: {
            lifecycleStatus: targetStatus,
            lifecycleVersion: { increment: 1 },
            lifecycleChangedAt: changedAt,
            lifecycleChangedByUserId: actor.userId,
            lifecycleReason: reason,
          },
        });

        if (update.count !== 1) {
          throw new ConflictException({
            code: "CLIENT_LIFECYCLE_VERSION_CONFLICT",
            message:
              "The client lifecycle changed in another session. Refresh before continuing.",
          });
        }

        if (targetStatus === BusinessLifecycleStatus.ARCHIVED) {
          await tx.clientOwnerInvitation.updateMany({
            where: {
              businessId: business.id,
              status: ClientOwnerInvitationStatus.PENDING,
            },
            data: {
              status: ClientOwnerInvitationStatus.REVOKED,
              revokedAt: changedAt,
            },
          });
        }

        const afterState = {
          businessId: business.id,
          businessName: business.name,
          status: targetStatus,
          version: versionAfter,
          changedAt: changedAt.toISOString(),
          reason,
          changedBy: {
            userId: actor.userId,
            email: actor.email,
            role: actor.role,
          },
          allowedActions: this.allowedActions(
            targetStatus,
            dto.action === ClientLifecycleAction.ARCHIVE
              ? business.lifecycleStatus
              : null,
          ),
          restorationTarget:
            dto.action === ClientLifecycleAction.ARCHIVE
              ? business.lifecycleStatus
              : null,
          activationBlockers: [],
        };

        const event = await tx.clientLifecycleEvent.create({
          data: {
            businessId: business.id,
            actorUserId: actor.userId,
            action: dto.action,
            fromStatus: business.lifecycleStatus,
            toStatus: targetStatus,
            versionBefore: business.lifecycleVersion,
            versionAfter,
            reason,
            idempotencyKey,
            actorEmail: actor.email,
            actorRole: actor.role,
            beforeState: beforeState as Prisma.InputJsonValue,
            afterState: afterState as Prisma.InputJsonValue,
          },
        });

        await tx.platformAuditLog.create({
          data: {
            actorUserId: actor.userId,
            targetBusinessId: business.id,
            action: `CLIENT_LIFECYCLE_${dto.action}`,
            entityType: "Business",
            entityId: business.id,
            description: `Client lifecycle changed from ${business.lifecycleStatus} to ${targetStatus}.`,
            beforeState: beforeState as Prisma.InputJsonValue,
            afterState: afterState as Prisma.InputJsonValue,
            metadata: {
              lifecycleEventId: event.id,
              actorRole: actor.role,
              reason,
              idempotencyKeyFingerprint: this.fingerprint(idempotencyKey),
              rawIdempotencyKeyPersistedInAudit: false,
            },
          },
        });

        return {
          replay: false as const,
          lifecycle: afterState,
        };
      },
      {
        isolationLevel: Prisma.TransactionIsolationLevel.Serializable,
        timeout: 20_000,
      },
    );

    return {
      replay: result.replay,
      lifecycle: result.lifecycle,
    };
  }

  private resolveTargetStatus(
    current: BusinessLifecycleStatus,
    action: ClientLifecycleAction,
    archivedFrom: BusinessLifecycleStatus | null = null,
  ) {
    if (
      current === BusinessLifecycleStatus.DRAFT &&
      action === ClientLifecycleAction.ACTIVATE
    ) {
      return BusinessLifecycleStatus.ACTIVE;
    }
    if (
      current === BusinessLifecycleStatus.DRAFT &&
      action === ClientLifecycleAction.ARCHIVE
    ) {
      return BusinessLifecycleStatus.ARCHIVED;
    }
    if (
      current === BusinessLifecycleStatus.ACTIVE &&
      action === ClientLifecycleAction.SUSPEND
    ) {
      return BusinessLifecycleStatus.SUSPENDED;
    }
    if (
      current === BusinessLifecycleStatus.SUSPENDED &&
      action === ClientLifecycleAction.REACTIVATE
    ) {
      return BusinessLifecycleStatus.ACTIVE;
    }
    if (
      current === BusinessLifecycleStatus.SUSPENDED &&
      action === ClientLifecycleAction.ARCHIVE
    ) {
      return BusinessLifecycleStatus.ARCHIVED;
    }

    if (
      current === BusinessLifecycleStatus.ARCHIVED &&
      action === ClientLifecycleAction.RESTORE &&
      (archivedFrom === BusinessLifecycleStatus.DRAFT ||
        archivedFrom === BusinessLifecycleStatus.SUSPENDED)
    ) {
      return archivedFrom;
    }

    throw new ConflictException({
      code: "INVALID_CLIENT_LIFECYCLE_TRANSITION",
      message: `Action ${action} is not permitted while the client is ${current}.`,
      currentStatus: current,
      allowedActions: this.allowedActions(current),
    });
  }

  private allowedActions(
    status: BusinessLifecycleStatus,
    restorationTarget: BusinessLifecycleStatus | null = null,
  ) {
    switch (status) {
      case BusinessLifecycleStatus.DRAFT:
        return [ClientLifecycleAction.ACTIVATE, ClientLifecycleAction.ARCHIVE];
      case BusinessLifecycleStatus.ACTIVE:
        return [ClientLifecycleAction.SUSPEND];
      case BusinessLifecycleStatus.SUSPENDED:
        return [
          ClientLifecycleAction.REACTIVATE,
          ClientLifecycleAction.ARCHIVE,
        ];
      case BusinessLifecycleStatus.ARCHIVED:
        return restorationTarget === BusinessLifecycleStatus.DRAFT ||
          restorationTarget === BusinessLifecycleStatus.SUSPENDED
          ? [ClientLifecycleAction.RESTORE]
          : [];
      default:
        return [];
    }
  }

  private async getActivationBlockers(
    tx: TransactionClient,
    businessId: string,
  ) {
    const now = new Date();
    const business = await tx.business.findUnique({
      where: { id: businessId },
      select: {
        name: true,
        legalName: true,
        users: {
          where: { role: UserRole.OWNER },
          orderBy: { createdAt: "asc" },
          take: 1,
          select: { id: true, status: true },
        },
        outlets: {
          where: { status: "ACTIVE" },
          take: 1,
          select: { id: true },
        },
        terminals: {
          where: { status: "ACTIVE" },
          take: 1,
          select: { id: true },
        },
        subscriptions: {
          orderBy: [{ createdAt: "desc" }, { id: "desc" }],
          take: 1,
          select: {
            status: true,
            startsAt: true,
            endsAt: true,
          },
        },
        businessModuleSettings: {
          where: { isEnabled: true },
          take: 1,
          select: { id: true },
        },
      },
    });

    if (!business) {
      throw new NotFoundException("Client business not found");
    }

    const blockers: Array<{
      code: string;
      label: string;
      message: string;
    }> = [];

    if (!business.name.trim() || !business.legalName?.trim()) {
      blockers.push({
        code: "BUSINESS_IDENTITY_INCOMPLETE",
        label: "Business identity",
        message: "Business name and legal name are required.",
      });
    }

    const owner = business.users[0];
    if (!owner) {
      blockers.push({
        code: "OWNER_MISSING",
        label: "Primary owner",
        message: "A primary OWNER account is required.",
      });
    } else if (owner.status === UserStatus.SUSPENDED) {
      blockers.push({
        code: "OWNER_SUSPENDED",
        label: "Primary owner",
        message: "The primary OWNER account is suspended.",
      });
    }

    if (!business.outlets.length) {
      blockers.push({
        code: "ACTIVE_OUTLET_MISSING",
        label: "Outlet",
        message: "At least one active outlet is required.",
      });
    }

    if (!business.terminals.length) {
      blockers.push({
        code: "ACTIVE_TERMINAL_MISSING",
        label: "Operational station",
        message: "At least one active Main POS or front-desk station is required.",
      });
    }

    const subscription = business.subscriptions[0];
    const subscriptionStatusAllowed =
      subscription?.status === SubscriptionStatus.ACTIVE ||
      subscription?.status === SubscriptionStatus.TRIAL;
    const subscriptionDateAllowed = Boolean(
      subscription &&
        subscription.startsAt <= now &&
        subscription.endsAt > now,
    );

    if (!subscription || !subscriptionStatusAllowed || !subscriptionDateAllowed) {
      blockers.push({
        code: "ACTIVE_SUBSCRIPTION_MISSING",
        label: "Subscription",
        message: "A current ACTIVE or TRIAL subscription is required.",
      });
    }

    if (!business.businessModuleSettings.length) {
      blockers.push({
        code: "MODULE_ENTITLEMENTS_MISSING",
        label: "Module entitlements",
        message: "At least one enabled business module is required.",
      });
    }

    return blockers;
  }

  private serializeLifecycle(
    business: {
      id: string;
      name: string;
      lifecycleStatus: BusinessLifecycleStatus;
      lifecycleVersion: number;
      lifecycleChangedAt: Date;
      lifecycleReason: string | null;
      lifecycleChangedBy: {
        id: string;
        name: string;
        email: string;
        role: UserRole;
      } | null;
      lifecycleEvents: Array<{
        id: string;
        action: string;
        fromStatus: BusinessLifecycleStatus;
        toStatus: BusinessLifecycleStatus;
        versionBefore: number;
        versionAfter: number;
        reason: string;
        actorEmail: string;
        actorRole: string;
        createdAt: Date;
        actor: {
          id: string;
          name: string;
          email: string;
          role: UserRole;
        } | null;
      }>;
    },
    activationBlockers: Array<{
      code: string;
      label: string;
      message: string;
    }>,
  ) {
    const recordedArchive =
      business.lifecycleStatus === BusinessLifecycleStatus.ARCHIVED
        ? business.lifecycleEvents.find(
            (event) =>
              event.action === ClientLifecycleAction.ARCHIVE &&
              event.toStatus === BusinessLifecycleStatus.ARCHIVED &&
              event.versionAfter === business.lifecycleVersion &&
              (event.fromStatus === BusinessLifecycleStatus.DRAFT ||
                event.fromStatus === BusinessLifecycleStatus.SUSPENDED),
          )
        : null;
    const restorationTarget = recordedArchive?.fromStatus ?? null;

    return {
      businessId: business.id,
      businessName: business.name,
      status: business.lifecycleStatus,
      version: business.lifecycleVersion,
      changedAt: business.lifecycleChangedAt,
      reason: business.lifecycleReason,
      changedBy: business.lifecycleChangedBy,
      allowedActions: this.allowedActions(business.lifecycleStatus, restorationTarget),
      restorationTarget,
      activationBlockers,
      events: business.lifecycleEvents.length
        ? business.lifecycleEvents.map((event) => ({
            ...event,
            isBaseline: false,
            source: event.actor
              ? ("PLATFORM_ADMIN" as const)
              : ("SYSTEM_OR_LEGACY" as const),
          }))
        : [
            {
              id: `baseline:${business.id}:${business.lifecycleVersion}`,
              action: "BASELINE_IMPORTED",
              fromStatus: business.lifecycleStatus,
              toStatus: business.lifecycleStatus,
              versionBefore: business.lifecycleVersion,
              versionAfter: business.lifecycleVersion,
              reason:
                business.lifecycleReason ||
                "Current lifecycle state imported as the authoritative baseline.",
              actorEmail: null,
              actorRole: "SYSTEM",
              createdAt: business.lifecycleChangedAt,
              actor: null,
              isBaseline: true,
              source: "IMPORTED_BASELINE" as const,
            },
          ],
      security: {
        archivedIsTerminal:
          business.lifecycleStatus === BusinessLifecycleStatus.ARCHIVED &&
          restorationTarget === null,
        restorationRequiresRecordedArchive: true,
        restoreNeverReactivates: true,
        activeToArchiveDirectlyAllowed: false,
        existingSessionsRevalidated: true,
        tenantHistoryPreserved: true,
      },
    };
  }

  private lifecycleSnapshot(business: {
    id: string;
    name: string;
    lifecycleStatus: BusinessLifecycleStatus;
    lifecycleVersion: number;
    lifecycleChangedAt: Date;
    lifecycleReason: string | null;
  }) {
    return {
      businessId: business.id,
      businessName: business.name,
      status: business.lifecycleStatus,
      version: business.lifecycleVersion,
      changedAt: business.lifecycleChangedAt.toISOString(),
      reason: business.lifecycleReason,
    };
  }

  private assertConfirmation(
    action: ClientLifecycleAction,
    businessName: string,
    supplied: string,
  ) {
    const expected = `${action} ${businessName}`;
    if (String(supplied || "").trim() !== expected) {
      throw new BadRequestException({
        code: "CLIENT_LIFECYCLE_CONFIRMATION_MISMATCH",
        message: `Type exactly: ${expected}`,
        expectedConfirmation: expected,
      });
    }
  }

  private requireIdempotencyKey(value: string | undefined) {
    const key = String(value || "").trim();
    if (key.length < 16 || key.length > MAX_IDEMPOTENCY_KEY_LENGTH) {
      throw new BadRequestException({
        code: "IDEMPOTENCY_KEY_REQUIRED",
        message:
          "Idempotency-Key header must contain 16 to 160 characters.",
      });
    }
    return key;
  }

  private cleanRequired(value: unknown, message: string, maxLength: number) {
    const cleaned = String(value ?? "").trim().slice(0, maxLength);
    if (!cleaned) {
      throw new BadRequestException(message);
    }
    return cleaned;
  }

  private fingerprint(value: string) {
    let hash = 2166136261;
    for (let index = 0; index < value.length; index += 1) {
      hash ^= value.charCodeAt(index);
      hash = Math.imul(hash, 16777619);
    }
    return `fnv1a-${(hash >>> 0).toString(16).padStart(8, "0")}`;
  }
}
