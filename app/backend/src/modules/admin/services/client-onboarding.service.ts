import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import {
  BusinessLifecycleStatus,
  ClientOnboardingStatus,
  ClientOwnerInvitationStatus,
  HospitalityBusinessType,
  ModuleSettingSource,
  OutletStatus,
  OutletType,
  PlatformModuleKey,
  Prisma,
  SubscriptionStatus,
  TerminalStatus,
  UserRole,
  UserStatus,
} from "@prisma/client";
import * as bcrypt from "bcrypt";
import { createHash, randomBytes } from "crypto";
import {
  buildPaginationMeta,
  parsePagination,
  resolvePaginationForTotal,
} from "../../../common/utils/pagination.util";
import { PrismaService } from "../../../database/prisma/prisma.service";
import {
  getModuleDisplayName,
  getPlatformBaselineModuleKeys,
  isPlanSelectableModule,
  resolveModuleEntitlementDependencies,
} from "../../subscriptions/module-governance.registry";
import { defaultPermissionsForUserRole } from "../../staff/permissions/staff-permissions.registry";
import { SubscriptionPolicyService } from "../../subscriptions/subscription-policy.service";
import { ActivateClientOnboardingDto } from "../dto/activate-client-onboarding.dto";
import { AdminOnboardingQueryDto } from "../dto/admin-onboarding-query.dto";
import { CancelClientOnboardingDto } from "../dto/cancel-client-onboarding.dto";
import { CreateClientOnboardingDraftDto } from "../dto/create-client-onboarding-draft.dto";
import { UpdateClientOnboardingDraftDto } from "../dto/update-client-onboarding-draft.dto";

type PlatformActor = {
  userId: string;
  email: string;
  role: string;
};

type ValidationSeverity = "ERROR" | "WARNING";
type ValidationIssue = {
  code: string;
  field: string;
  severity: ValidationSeverity;
  message: string;
};

type ValidationResult = {
  generatedAt: string;
  valid: boolean;
  errors: ValidationIssue[];
  warnings: ValidationIssue[];
};

type TransactionClient = Prisma.TransactionClient;

const DEFAULT_TIMEZONE = "Asia/Kathmandu";
const DEFAULT_CUTOFF = "04:00";
const INVITATION_TTL_HOURS = 72;
const MAX_IDEMPOTENCY_KEY_LENGTH = 160;

@Injectable()
export class ClientOnboardingService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly subscriptionPolicy: SubscriptionPolicyService,
  ) {}

  async listDrafts(query: AdminOnboardingQueryDto = {}) {
    const parsed = parsePagination(query, {
      defaultPage: 1,
      defaultPageSize: 25,
      maxPageSize: 100,
    });
    const search = this.cleanText(query.search, 160);

    const where: Prisma.ClientOnboardingDraftWhereInput = {
      status: query.status
        ? query.status
        : {
            in: [
              ClientOnboardingStatus.DRAFT,
              ClientOnboardingStatus.READY,
              ClientOnboardingStatus.FAILED,
            ],
          },
      ...(search
        ? {
            OR: [
              { businessName: { contains: search, mode: "insensitive" } },
              { legalName: { contains: search, mode: "insensitive" } },
              { panOrVat: { contains: search, mode: "insensitive" } },
              { ownerName: { contains: search, mode: "insensitive" } },
              { ownerEmail: { contains: search, mode: "insensitive" } },
              { business: { name: { contains: search, mode: "insensitive" } } },
            ],
          }
        : {}),
    };

    const total = await this.prisma.clientOnboardingDraft.count({ where });
    const resolved = resolvePaginationForTotal(parsed, total);

    const drafts = await this.prisma.clientOnboardingDraft.findMany({
      where,
      orderBy: [{ updatedAt: "desc" }, { id: "desc" }],
      skip: resolved.skip,
      take: resolved.pageSize,
      include: this.draftInclude(),
    });

    return {
      items: drafts.map((draft) => this.serializeDraft(draft)),
      pagination: buildPaginationMeta({
        page: resolved.page,
        pageSize: resolved.pageSize,
        total,
        itemCount: drafts.length,
      }),
      filters: {
        search,
        status: query.status ?? null,
      },
    };
  }

  async createDraft(
    actor: PlatformActor,
    dto: CreateClientOnboardingDraftDto,
    requestKey: string | undefined,
  ) {
    const createRequestKey = this.requireIdempotencyKey(requestKey);
    const existingByRequest =
      await this.prisma.clientOnboardingDraft.findUnique({
        where: { createRequestKey },
        include: this.draftInclude(),
      });

    if (existingByRequest) {
      return {
        draft: this.serializeDraft(existingByRequest),
        idempotentReplay: true,
      };
    }

    const existingBusinessId = this.cleanText(dto.existingBusinessId, 80) || null;
    let prefill: Prisma.ClientOnboardingDraftUncheckedCreateInput;

    if (existingBusinessId) {
      const currentDraft = await this.prisma.clientOnboardingDraft.findFirst({
        where: {
          businessId: existingBusinessId,
          status: {
            in: [
              ClientOnboardingStatus.DRAFT,
              ClientOnboardingStatus.READY,
              ClientOnboardingStatus.FAILED,
            ],
          },
        },
        include: this.draftInclude(),
      });

      if (currentDraft) {
        return {
          draft: this.serializeDraft(currentDraft),
          idempotentReplay: true,
          reusedExistingBusinessDraft: true,
        };
      }

      prefill = await this.buildExistingBusinessPrefill(
        existingBusinessId,
        actor,
        createRequestKey,
      );
    } else {
      const defaultPlanVersion =
        await this.prisma.subscriptionPlanVersion.findFirst({
          where: {
            isActive: true,
            plan: {
              code: "STANDARD",
              status: "ACTIVE",
            },
          },
          orderBy: { version: "desc" },
          include: { plan: true },
        });
      if (!defaultPlanVersion) {
        throw new ConflictException(
          "The STANDARD plan catalogue version is not available.",
        );
      }
      const now = new Date();
      const trialDays = Math.max(defaultPlanVersion.trialDays || 14, 1);
      const trialEnd = new Date(
        now.getTime() + trialDays * 24 * 60 * 60 * 1000,
      );
      prefill = {
        createRequestKey,
        createdByUserId: actor.userId,
        updatedByUserId: actor.userId,
        businessType: HospitalityBusinessType.RESTAURANT,
        outletType: OutletType.RESTAURANT,
        timezone: DEFAULT_TIMEZONE,
        cutoffTime: DEFAULT_CUTOFF,
        terminalName: "Main POS",
        terminalCode: "MAIN-POS",
        terminalType: "POS",
        planName: defaultPlanVersion.plan.name,
        planVersionId: defaultPlanVersion.id,
        subscriptionStatus: SubscriptionStatus.TRIAL,
        subscriptionStartsAt: now,
        subscriptionEndsAt: trialEnd,
        selectedModuleKeys: defaultPlanVersion.moduleKeys.filter(
          (moduleKey: PlatformModuleKey) => isPlanSelectableModule(moduleKey),
        ),
        branchCode: "MAIN",
        defaultVatRate: new Prisma.Decimal(13),
        cbmsEnabled: false,
      };
    }

    try {
      const created = await this.prisma.$transaction(async (tx) => {
        const draft = await tx.clientOnboardingDraft.create({
          data: prefill,
          include: this.draftInclude(),
        });

        await this.writeAudit(tx, {
          actorUserId: actor.userId,
          targetBusinessId: draft.businessId,
          action: "CLIENT_ONBOARDING_DRAFT_CREATED",
          entityType: "ClientOnboardingDraft",
          entityId: draft.id,
          description: existingBusinessId
            ? "Client onboarding draft created for an existing incomplete business."
            : "New client onboarding draft created.",
          afterState: this.auditDraftSnapshot(draft),
          metadata: {
            actorRole: actor.role,
            idempotencyKeyFingerprint: this.fingerprint(createRequestKey),
          },
        });

        return draft;
      });

      return {
        draft: this.serializeDraft(created),
        idempotentReplay: false,
      };
    } catch (error) {
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === "P2002"
      ) {
        const replay = await this.prisma.clientOnboardingDraft.findUnique({
          where: { createRequestKey },
          include: this.draftInclude(),
        });
        if (replay) {
          return {
            draft: this.serializeDraft(replay),
            idempotentReplay: true,
          };
        }
      }
      throw error;
    }
  }

  async getDraft(draftId: string) {
    const draft = await this.prisma.clientOnboardingDraft.findUnique({
      where: { id: draftId },
      include: this.draftInclude(),
    });

    if (!draft) {
      throw new NotFoundException("Client onboarding draft not found");
    }

    return this.serializeDraft(draft);
  }

  async updateDraft(
    actor: PlatformActor,
    draftId: string,
    dto: UpdateClientOnboardingDraftDto,
  ) {
    return this.prisma.$transaction(async (tx) => {
      const before = await tx.clientOnboardingDraft.findUnique({
        where: { id: draftId },
        include: this.draftInclude(),
      });
      if (!before) {
        throw new NotFoundException("Client onboarding draft not found");
      }
      this.assertEditableStatus(before.status);
      this.assertVersion(before.version, dto.version);
      this.assertDraftUpdateRange(before, dto);

      const result = await tx.clientOnboardingDraft.updateMany({
        where: {
          id: draftId,
          version: dto.version,
          status: {
            in: [
              ClientOnboardingStatus.DRAFT,
              ClientOnboardingStatus.READY,
              ClientOnboardingStatus.FAILED,
            ],
          },
        },
        data: {
          ...this.buildUpdateData(dto),
          status: ClientOnboardingStatus.DRAFT,
          validation: Prisma.DbNull,
          lastError: null,
          updatedByUserId: actor.userId,
          version: { increment: 1 },
        },
      });

      if (result.count !== 1) {
        throw new ConflictException(
          "The onboarding draft changed in another session. Refresh before saving again.",
        );
      }

      const updated = await tx.clientOnboardingDraft.findUniqueOrThrow({
        where: { id: draftId },
        include: this.draftInclude(),
      });

      await this.writeAudit(tx, {
        actorUserId: actor.userId,
        targetBusinessId: updated.businessId,
        action: "CLIENT_ONBOARDING_DRAFT_UPDATED",
        entityType: "ClientOnboardingDraft",
        entityId: updated.id,
        description: "Client onboarding draft details updated.",
        beforeState: this.auditDraftSnapshot(before),
        afterState: this.auditDraftSnapshot(updated),
        metadata: {
          actorRole: actor.role,
          previousVersion: before.version,
          nextVersion: updated.version,
        },
      });

      return this.serializeDraft(updated);
    });
  }

  async validateDraft(actor: PlatformActor, draftId: string, version: number) {
    const draft = await this.requireEditableDraft(draftId);
    this.assertVersion(draft.version, version);
    const validation = await this.buildValidation(draft);
    const nextStatus = validation.valid
      ? ClientOnboardingStatus.READY
      : ClientOnboardingStatus.DRAFT;

    return this.prisma.$transaction(async (tx) => {
      const result = await tx.clientOnboardingDraft.updateMany({
        where: {
          id: draftId,
          version,
          status: {
            in: [
              ClientOnboardingStatus.DRAFT,
              ClientOnboardingStatus.READY,
              ClientOnboardingStatus.FAILED,
            ],
          },
        },
        data: {
          status: nextStatus,
          validation: validation as unknown as Prisma.InputJsonValue,
          updatedByUserId: actor.userId,
          lastError: null,
          version: { increment: 1 },
        },
      });

      if (result.count !== 1) {
        throw new ConflictException(
          "The onboarding draft changed in another session. Refresh and validate again.",
        );
      }

      const updated = await tx.clientOnboardingDraft.findUniqueOrThrow({
        where: { id: draftId },
        include: this.draftInclude(),
      });

      await this.writeAudit(tx, {
        actorUserId: actor.userId,
        targetBusinessId: updated.businessId,
        action: "CLIENT_ONBOARDING_DRAFT_VALIDATED",
        entityType: "ClientOnboardingDraft",
        entityId: updated.id,
        description: validation.valid
          ? "Client onboarding validation passed."
          : "Client onboarding validation found blockers.",
        afterState: validation as unknown as Prisma.InputJsonValue,
        metadata: {
          actorRole: actor.role,
          errorCount: validation.errors.length,
          warningCount: validation.warnings.length,
        },
      });

      return {
        draft: this.serializeDraft(updated),
        validation,
      };
    });
  }

  async activateDraft(
    actor: PlatformActor,
    draftId: string,
    dto: ActivateClientOnboardingDto,
    requestKey: string | undefined,
  ) {
    const activationRequestKey = this.requireIdempotencyKey(requestKey);
    const draft = await this.prisma.clientOnboardingDraft.findUnique({
      where: { id: draftId },
      include: this.draftInclude(),
    });

    if (!draft) {
      throw new NotFoundException("Client onboarding draft not found");
    }

    if (draft.status === ClientOnboardingStatus.COMPLETED) {
      if (draft.activationRequestKey === activationRequestKey) {
        return {
          receipt: draft.completionReceipt,
          idempotentReplay: true,
          ownerSetup: null,
          setupLinkAlreadyIssued: true,
        };
      }
      throw new ConflictException("This onboarding draft is already completed.");
    }

    this.assertVersion(draft.version, dto.version);
    const expectedConfirmation = `ACTIVATE ${this.cleanRequired(
      draft.businessName,
      "Business name is required before activation.",
    )}`;

    if (dto.confirmation.trim() !== expectedConfirmation) {
      throw new BadRequestException({
        code: "ACTIVATION_CONFIRMATION_MISMATCH",
        message: `Type exactly: ${expectedConfirmation}`,
      });
    }

    if (dto.reason.trim().length < 8) {
      throw new BadRequestException(
        "Activation reason must contain at least 8 characters.",
      );
    }

    const validation = await this.buildValidation(draft);
    if (!validation.valid) {
      throw new BadRequestException({
        code: "ONBOARDING_VALIDATION_FAILED",
        message: "Resolve all onboarding blockers before activation.",
        validation,
      });
    }

    const rawSetupToken = randomBytes(32).toString("base64url");
    const tokenHash = this.hashToken(rawSetupToken);
    const invitationExpiresAt = new Date(
      Date.now() + INVITATION_TTL_HOURS * 60 * 60 * 1000,
    );
    const inaccessibleRandomPassword = randomBytes(48).toString("base64url");
    const inaccessiblePasswordHash = await bcrypt.hash(
      inaccessibleRandomPassword,
      12,
    );

    let transactionResult:
      | { replay: true; receipt: Prisma.JsonValue | null }
      | {
          replay: false;
          receipt: Record<string, unknown>;
          ownerInvitationRequired: boolean;
        };

    try {
        transactionResult = await this.prisma.$transaction(
        async (tx) => {
          const lockedDraft = await tx.clientOnboardingDraft.findUnique({
            where: { id: draftId },
          });

          if (!lockedDraft) {
            throw new NotFoundException("Client onboarding draft not found");
          }

          if (lockedDraft.status === ClientOnboardingStatus.COMPLETED) {
            if (lockedDraft.activationRequestKey === activationRequestKey) {
              return {
                replay: true as const,
                receipt: lockedDraft.completionReceipt,
              };
            }
            throw new ConflictException(
              "This onboarding draft was completed by another request.",
            );
          }

          this.assertVersion(lockedDraft.version, dto.version);

          const business = await this.createOrCompleteBusiness(tx, lockedDraft);
          const ownerResolution = await this.createOrResolveOwner(
            tx,
            lockedDraft,
            business.id,
            inaccessiblePasswordHash,
          );
          const owner = ownerResolution.user;
          const outlet = await this.createOrResolveOutlet(
            tx,
            lockedDraft,
            business.id,
          );
          const terminal = await this.createOrResolveTerminal(
            tx,
            lockedDraft,
            business.id,
            outlet.id,
          );

          await tx.userOutletAccess.upsert({
            where: {
              userId_outletId: {
                userId: owner.id,
                outletId: outlet.id,
              },
            },
            create: {
              businessId: business.id,
              outletId: outlet.id,
              userId: owner.id,
              role: UserRole.OWNER,
              permissions: defaultPermissionsForUserRole(UserRole.OWNER),
              isPrimary: true,
              isActive: true,
            },
            update: {
              businessId: business.id,
              role: UserRole.OWNER,
              permissions: defaultPermissionsForUserRole(UserRole.OWNER),
              isPrimary: true,
              isActive: true,
            },
          });

          const subscription = await this.createOrResolveSubscription(
            tx,
            lockedDraft,
            business.id,
          );
          await this.subscriptionPolicy.synchronizeModuleSettings(
            business.id,
            {
              userId: actor.userId,
              email: actor.email,
            },
            tx,
          );

          const subscriptionEventRequestFingerprint =
            this.requestFingerprint({
              operation: "CLIENT_ONBOARDING_SUBSCRIPTION",
              draftId: lockedDraft.id,
              businessId: business.id,
              subscriptionId: subscription.id,
              planVersionId: subscription.planVersionId,
              status: subscription.status,
              startsAt: subscription.startsAt.toISOString(),
              endsAt: subscription.endsAt.toISOString(),
              reason: dto.reason.trim(),
              activationRequestKey,
            });

          await tx.subscriptionEvent.create({
            data: {
              subscriptionId: subscription.id,
              businessId: business.id,
              actorUserId: actor.userId,
              action:
                subscription.status === SubscriptionStatus.TRIAL
                  ? "START_TRIAL"
                  : "ASSIGN",
              versionBefore: 0,
              versionAfter: subscription.version,
              reason: dto.reason.trim(),
              idempotencyKey: createHash("sha256")
                .update(`client-onboarding-subscription:${activationRequestKey}`)
                .digest("hex"),
              requestFingerprint: subscriptionEventRequestFingerprint,
              afterState: {
                subscriptionId: subscription.id,
                planVersionId: subscription.planVersionId,
                planName: subscription.planName,
                status: subscription.status,
                startsAt: subscription.startsAt.toISOString(),
                endsAt: subscription.endsAt.toISOString(),
                version: subscription.version,
                source: "CLIENT_ONBOARDING",
              },
            },
          });
          await this.ensureProductionDepartments(tx, business.id);
          const fiscal = await this.createFiscalFoundation(
            tx,
            lockedDraft,
            business.id,
            actor.userId,
          );
          const lifecycle = await this.activateBusinessLifecycleFromOnboarding(
            tx,
            business,
            actor,
            dto.reason.trim(),
            activationRequestKey,
          );

          let invitation: { id: string; expiresAt: Date } | null = null;
          if (ownerResolution.invitationRequired) {
            await tx.clientOwnerInvitation.updateMany({
              where: {
                userId: owner.id,
                status: ClientOwnerInvitationStatus.PENDING,
              },
              data: {
                status: ClientOwnerInvitationStatus.REVOKED,
                revokedAt: new Date(),
              },
            });

            invitation = await tx.clientOwnerInvitation.create({
              data: {
                businessId: business.id,
                userId: owner.id,
                onboardingDraftId: lockedDraft.id,
                tokenHash,
                status: ClientOwnerInvitationStatus.PENDING,
                expiresAt: invitationExpiresAt,
                createdByUserId: actor.userId,
              },
              select: {
                id: true,
                expiresAt: true,
              },
            });
          }

          const receipt = {
            completedAt: new Date().toISOString(),
            draftId: lockedDraft.id,
            business: {
              id: business.id,
              name: business.name,
            },
            owner: {
              id: owner.id,
              name: owner.name,
              email: owner.email,
              status: owner.status,
            },
            outlet: {
              id: outlet.id,
              name: outlet.name,
              code: outlet.code,
            },
            terminal: {
              id: terminal.id,
              name: terminal.name,
              code: terminal.code,
            },
            subscription: {
              id: subscription.id,
              planName: subscription.planName,
              planVersionId: subscription.planVersionId,
              status: subscription.status,
              version: subscription.version,
              limits: {
                outlets: subscription.maxOutlets,
                terminals: subscription.maxTerminals,
                users: subscription.maxUsers,
              },
              moduleKeys: subscription.moduleKeys,
              startsAt: subscription.startsAt.toISOString(),
              endsAt: subscription.endsAt.toISOString(),
            },
            fiscal,
            lifecycle,
            ownerInvitation: invitation
              ? {
                  required: true,
                  id: invitation.id,
                  expiresAt: invitation.expiresAt.toISOString(),
                  deliveryMode: "MANUAL_SECURE_LINK",
                }
              : {
                  required: false,
                  deliveryMode: "EXISTING_ACTIVE_OWNER",
                },
            activationReason: dto.reason.trim(),
            activatedBy: {
              userId: actor.userId,
              email: actor.email,
              role: actor.role,
            },
          };

          const completedDraft = await tx.clientOnboardingDraft.update({
            where: { id: lockedDraft.id },
            data: {
              status: ClientOnboardingStatus.COMPLETED,
              activationRequestKey,
              businessId: business.id,
              completedOwnerUserId: owner.id,
              completedOutletId: outlet.id,
              completedTerminalId: terminal.id,
              completedSubscriptionId: subscription.id,
              completedAt: new Date(),
              completionReceipt: receipt as unknown as Prisma.InputJsonValue,
              validation: validation as unknown as Prisma.InputJsonValue,
              updatedByUserId: actor.userId,
              version: { increment: 1 },
              lastError: null,
            },
          });

          await this.writeAudit(tx, {
            actorUserId: actor.userId,
            targetBusinessId: business.id,
            action: "CLIENT_ONBOARDING_ACTIVATED",
            entityType: "ClientOnboardingDraft",
            entityId: completedDraft.id,
            description:
              "Client onboarding activated transactionally with owner, outlet, terminal, subscription, modules and fiscal foundation.",
            beforeState: this.auditDraftSnapshot(lockedDraft),
            afterState: receipt,
            metadata: {
              actorRole: actor.role,
              activationReason: dto.reason.trim(),
              idempotencyKeyFingerprint: this.fingerprint(
                activationRequestKey,
              ),
              ownerInvitationTokenPersisted: false,
            },
          });

          return {
            replay: false as const,
            receipt,
            ownerInvitationRequired: ownerResolution.invitationRequired,
          };
        },
        {
          isolationLevel: Prisma.TransactionIsolationLevel.Serializable,
          timeout: 30_000,
        },
      );

    } catch (error) {
      try {
        await this.recordActivationFailure(actor, draft, error);
      } catch {
        // Preserve the primary activation error. Failure evidence is best-effort
        // only when the follow-up audit transaction itself is unavailable.
      }
      throw error;
    }

    if (transactionResult.replay) {
      return {
        receipt: transactionResult.receipt,
        idempotentReplay: true,
        ownerSetup: null,
        setupLinkAlreadyIssued: true,
      };
    }

    return {
      receipt: transactionResult.receipt,
      idempotentReplay: false,
      ownerSetup: transactionResult.ownerInvitationRequired
        ? {
            token: rawSetupToken,
            path: `/activate-owner?token=${encodeURIComponent(rawSetupToken)}`,
            expiresAt: invitationExpiresAt.toISOString(),
            displayedOnce: true as const,
          }
        : null,
      setupLinkAlreadyIssued: !transactionResult.ownerInvitationRequired,
    };
  }

  async reissueOwnerInvitation(actor: PlatformActor, draftId: string) {
    const draft = await this.prisma.clientOnboardingDraft.findUnique({
      where: { id: draftId },
    });

    if (!draft || draft.status !== ClientOnboardingStatus.COMPLETED) {
      throw new BadRequestException(
        "Owner setup can only be reissued for a completed onboarding draft.",
      );
    }

    if (!draft.businessId || !draft.completedOwnerUserId) {
      throw new BadRequestException(
        "The completed onboarding receipt does not contain an owner account.",
      );
    }

    const owner = await this.prisma.user.findUnique({
      where: { id: draft.completedOwnerUserId },
      select: {
        id: true,
        status: true,
        mustChangePassword: true,
      },
    });

    if (!owner) {
      throw new NotFoundException("Completed owner account no longer exists.");
    }
    if (owner.status === UserStatus.SUSPENDED) {
      throw new ConflictException(
        "A suspended owner account cannot receive a setup invitation.",
      );
    }
    if (owner.status === UserStatus.ACTIVE && !owner.mustChangePassword) {
      throw new ConflictException(
        "The owner account is already active. Use the audited password-reset flow instead of an onboarding invitation.",
      );
    }

    const rawSetupToken = randomBytes(32).toString("base64url");
    const tokenHash = this.hashToken(rawSetupToken);
    const expiresAt = new Date(
      Date.now() + INVITATION_TTL_HOURS * 60 * 60 * 1000,
    );

    const invitation = await this.prisma.$transaction(async (tx) => {
      await tx.clientOwnerInvitation.updateMany({
        where: {
          userId: draft.completedOwnerUserId!,
          status: ClientOwnerInvitationStatus.PENDING,
        },
        data: {
          status: ClientOwnerInvitationStatus.REVOKED,
          revokedAt: new Date(),
        },
      });

      const created = await tx.clientOwnerInvitation.create({
        data: {
          businessId: draft.businessId!,
          userId: draft.completedOwnerUserId!,
          onboardingDraftId: draft.id,
          tokenHash,
          status: ClientOwnerInvitationStatus.PENDING,
          expiresAt,
          createdByUserId: actor.userId,
        },
        select: {
          id: true,
          expiresAt: true,
        },
      });

      await this.writeAudit(tx, {
        actorUserId: actor.userId,
        targetBusinessId: draft.businessId,
        action: "CLIENT_OWNER_INVITATION_REISSUED",
        entityType: "ClientOwnerInvitation",
        entityId: created.id,
        description: "A replacement one-time owner setup invitation was issued.",
        metadata: {
          onboardingDraftId: draft.id,
          actorRole: actor.role,
          tokenPersisted: false,
        },
      });

      return created;
    });

    return {
      invitationId: invitation.id,
      ownerSetup: {
        token: rawSetupToken,
        path: `/activate-owner?token=${encodeURIComponent(rawSetupToken)}`,
        expiresAt: invitation.expiresAt.toISOString(),
        displayedOnce: true,
      },
    };
  }

  async cancelDraft(
    actor: PlatformActor,
    draftId: string,
    dto: CancelClientOnboardingDto,
  ) {
    return this.prisma.$transaction(async (tx) => {
      const draft = await tx.clientOnboardingDraft.findUnique({
        where: { id: draftId },
        include: this.draftInclude(),
      });
      if (!draft) {
        throw new NotFoundException("Client onboarding draft not found");
      }
      this.assertEditableStatus(draft.status);
      this.assertVersion(draft.version, dto.version);

      const result = await tx.clientOnboardingDraft.updateMany({
        where: {
          id: draft.id,
          version: dto.version,
          status: {
            in: [
              ClientOnboardingStatus.DRAFT,
              ClientOnboardingStatus.READY,
              ClientOnboardingStatus.FAILED,
            ],
          },
        },
        data: {
          status: ClientOnboardingStatus.CANCELLED,
          cancelledAt: new Date(),
          updatedByUserId: actor.userId,
          lastError: dto.reason.trim(),
          version: { increment: 1 },
        },
      });

      if (result.count !== 1) {
        throw new ConflictException(
          "The onboarding draft changed in another session. Refresh before cancelling.",
        );
      }

      const updated = await tx.clientOnboardingDraft.findUniqueOrThrow({
        where: { id: draftId },
        include: this.draftInclude(),
      });

      await this.writeAudit(tx, {
        actorUserId: actor.userId,
        targetBusinessId: updated.businessId,
        action: "CLIENT_ONBOARDING_CANCELLED",
        entityType: "ClientOnboardingDraft",
        entityId: updated.id,
        description: dto.reason.trim(),
        beforeState: this.auditDraftSnapshot(draft),
        afterState: this.auditDraftSnapshot(updated),
        metadata: { actorRole: actor.role },
      });

      return this.serializeDraft(updated);
    });
  }

  private async buildExistingBusinessPrefill(
    businessId: string,
    actor: PlatformActor,
    createRequestKey: string,
  ): Promise<Prisma.ClientOnboardingDraftUncheckedCreateInput> {
    const business = await this.prisma.business.findUnique({
      where: { id: businessId },
      select: {
        id: true,
        name: true,
        legalName: true,
        panOrVat: true,
        businessType: true,
        phone: true,
        address: true,
        businessTaxProfile: true,
        users: {
          where: { role: UserRole.OWNER },
          orderBy: { createdAt: "asc" },
          take: 1,
        },
        outlets: {
          orderBy: [{ isDefault: "desc" }, { createdAt: "asc" }],
          take: 1,
          include: {
            terminals: {
              orderBy: [{ isDefault: "desc" }, { createdAt: "asc" }],
              take: 1,
            },
          },
        },
        subscriptions: {
          orderBy: { createdAt: "desc" },
          take: 1,
        },
        fiscalYears: {
          orderBy: [{ isActive: "desc" }, { startsAt: "desc" }],
          take: 1,
        },
        businessModuleSettings: {
          where: { isEnabled: true },
          select: { moduleKey: true },
        },
      },
    });

    if (!business) {
      throw new NotFoundException("Existing client business was not found");
    }

    const owner = business.users[0];
    const outlet = business.outlets[0];
    const terminal = outlet?.terminals[0];
    const subscription = business.subscriptions[0];
    const fiscalYear = business.fiscalYears[0];
    const taxProfile = business.businessTaxProfile;
    const now = new Date();
    const fallbackEnd = new Date(now.getTime() + 14 * 24 * 60 * 60 * 1000);

    return {
      createRequestKey,
      businessId: business.id,
      businessName: business.name,
      legalName: business.legalName,
      panOrVat: business.panOrVat,
      businessType: business.businessType,
      businessPhone: business.phone,
      businessAddress: business.address,
      ownerName: owner?.name ?? null,
      ownerEmail: owner?.email ?? null,
      outletName: outlet?.name ?? "Main Outlet",
      outletCode: outlet?.code ?? "MAIN",
      outletType: outlet?.type ?? this.defaultOutletType(business.businessType),
      outletAddress: outlet?.address ?? business.address,
      outletPhone: outlet?.phone ?? business.phone,
      outletEmail: outlet?.email ?? null,
      timezone: outlet?.timezone ?? DEFAULT_TIMEZONE,
      cutoffTime: outlet?.defaultCutoffTime ?? DEFAULT_CUTOFF,
      terminalName: terminal?.name ?? "Main POS",
      terminalCode: terminal?.code ?? "MAIN-POS",
      terminalType: terminal?.terminalType ?? "POS",
      planName: subscription?.planName ?? "STANDARD",
      planVersionId: subscription?.planVersionId ?? null,
      subscriptionStatus: subscription?.status ?? SubscriptionStatus.TRIAL,
      subscriptionStartsAt: subscription?.startsAt ?? now,
      subscriptionEndsAt: subscription?.endsAt ?? fallbackEnd,
      selectedModuleKeys: Array.from(
        new Set<PlatformModuleKey>(
          (
            subscription?.moduleKeys?.length
              ? subscription.moduleKeys
              : business.businessModuleSettings.map((item) => item.moduleKey)
          ).filter((moduleKey: PlatformModuleKey) =>
            isPlanSelectableModule(moduleKey),
          ),
        ),
      ),
      fiscalEnabled: Boolean(taxProfile),
      fiscalLegalName: taxProfile?.legalName ?? business.legalName,
      fiscalTradeName: taxProfile?.tradeName ?? business.name,
      fiscalPanVatNo: taxProfile?.panVatNo ?? business.panOrVat,
      vatRegistered: taxProfile?.vatRegistered ?? true,
      registeredAddress: taxProfile?.registeredAddress ?? business.address,
      province: taxProfile?.province ?? null,
      district: taxProfile?.district ?? null,
      municipality: taxProfile?.municipality ?? null,
      wardNo: taxProfile?.wardNo ?? null,
      fiscalPhone: taxProfile?.phone ?? business.phone,
      fiscalEmail: taxProfile?.email ?? owner?.email ?? null,
      branchCode: taxProfile?.branchCode ?? outlet?.code ?? "MAIN",
      fiscalYearName: fiscalYear?.name ?? taxProfile?.fiscalYear ?? null,
      fiscalYearStartsAt: fiscalYear?.startsAt ?? null,
      fiscalYearEndsAt: fiscalYear?.endsAt ?? null,
      invoicePrefix: taxProfile?.invoicePrefix ?? null,
      defaultVatRate: taxProfile?.defaultVatRate ?? new Prisma.Decimal(13),
      cbmsEnabled: taxProfile?.cbmsEnabled ?? false,
      createdByUserId: actor.userId,
      updatedByUserId: actor.userId,
    };
  }

  private async buildValidation(draft: any): Promise<ValidationResult> {
    const issues: ValidationIssue[] = [];
    const add = (
      severity: ValidationSeverity,
      code: string,
      field: string,
      message: string,
    ) => issues.push({ severity, code, field, message });

    const required = [
      ["businessName", draft.businessName, "Business trading name"],
      ["ownerName", draft.ownerName, "Owner name"],
      ["ownerEmail", draft.ownerEmail, "Owner email"],
      ["outletName", draft.outletName, "First outlet name"],
      ["outletCode", draft.outletCode, "First outlet code"],
      ["terminalName", draft.terminalName, "First terminal name"],
      ["terminalCode", draft.terminalCode, "First terminal code"],
      ["planName", draft.planName, "Subscription plan"],
      ["planVersionId", draft.planVersionId, "Subscription plan version"],
    ] as const;

    for (const [field, value, label] of required) {
      if (!this.cleanText(value, 300)) {
        add("ERROR", "REQUIRED_FIELD", field, `${label} is required.`);
      }
    }

    if (
      draft.ownerEmail &&
      !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(draft.ownerEmail))
    ) {
      add("ERROR", "INVALID_EMAIL", "ownerEmail", "Owner email is invalid.");
    }

    if (!/^([01]\d|2[0-3]):([0-5]\d)$/.test(String(draft.cutoffTime))) {
      add(
        "ERROR",
        "INVALID_CUTOFF_TIME",
        "cutoffTime",
        "Business cutoff time must use HH:mm format.",
      );
    }

    try {
      new Intl.DateTimeFormat("en-US", {
        timeZone: String(draft.timezone || DEFAULT_TIMEZONE),
      }).format(new Date());
    } catch {
      add("ERROR", "INVALID_TIMEZONE", "timezone", "Timezone is invalid.");
    }

    if (!Array.isArray(draft.selectedModuleKeys) || draft.selectedModuleKeys.length === 0) {
      add(
        "ERROR",
        "MODULES_REQUIRED",
        "selectedModuleKeys",
        "At least one platform module must be enabled.",
      );
    }

    if (!draft.subscriptionStartsAt || !draft.subscriptionEndsAt) {
      add(
        "ERROR",
        "SUBSCRIPTION_DATES_REQUIRED",
        "subscriptionEndsAt",
        "Subscription start and end dates are required.",
      );
    } else if (
      new Date(draft.subscriptionEndsAt).getTime() <
      new Date(draft.subscriptionStartsAt).getTime()
    ) {
      add(
        "ERROR",
        "INVALID_SUBSCRIPTION_RANGE",
        "subscriptionEndsAt",
        "Subscription end date must not be before the start date.",
      );
    }

    const isInitialSubscriptionStatusAllowed =
      draft.subscriptionStatus === SubscriptionStatus.ACTIVE ||
      draft.subscriptionStatus === SubscriptionStatus.TRIAL;

    if (!isInitialSubscriptionStatusAllowed) {
      add(
        "ERROR",
        "INVALID_INITIAL_SUBSCRIPTION_STATUS",
        "subscriptionStatus",
        "Initial onboarding subscription must be ACTIVE or TRIAL.",
      );
    }

    const planVersion = draft.planVersionId
      ? await this.prisma.subscriptionPlanVersion.findUnique({
          where: { id: draft.planVersionId },
          include: { plan: true },
        })
      : null;

    const currentPlanVersion = planVersion
      ? await this.prisma.subscriptionPlanVersion.findFirst({
          where: {
            planId: planVersion.planId,
            isActive: true,
            retiredAt: null,
            effectiveAt: { lte: new Date() },
          },
          orderBy: [
            { effectiveAt: "desc" },
            { version: "desc" },
          ],
        })
      : null;

    if (
      !planVersion ||
      !planVersion.isActive ||
      planVersion.retiredAt ||
      planVersion.plan.status !== "ACTIVE" ||
      currentPlanVersion?.id !== planVersion.id
    ) {
      add(
        "ERROR",
        "INVALID_PLAN_VERSION",
        "planVersionId",
        "Select the current effective plan version from the platform catalogue.",
      );
    } else {
      const unavailableModules = (draft.selectedModuleKeys || []).filter(
        (moduleKey: PlatformModuleKey) => !isPlanSelectableModule(moduleKey),
      );
      if (unavailableModules.length > 0) {
        add(
          "ERROR",
          "MODULE_UNAVAILABLE",
          "selectedModuleKeys",
          `Unavailable modules must be removed: ${unavailableModules
            .map((moduleKey: PlatformModuleKey) => getModuleDisplayName(moduleKey))
            .join(", ")}.`,
        );
      }
      const entitled = new Set(
        planVersion.moduleKeys.filter((moduleKey: PlatformModuleKey) =>
          isPlanSelectableModule(moduleKey),
        ),
      );
      const invalidModules = (draft.selectedModuleKeys || []).filter(
        (moduleKey: PlatformModuleKey) => !entitled.has(moduleKey),
      );
      if (invalidModules.length > 0) {
        add(
          "ERROR",
          "MODULE_NOT_ENTITLED",
          "selectedModuleKeys",
          `Selected modules are not included in the plan: ${invalidModules.join(", ")}.`,
        );
      }
      const dependencyResolution = resolveModuleEntitlementDependencies(
        (draft.selectedModuleKeys || []).filter(
          (moduleKey: PlatformModuleKey) => isPlanSelectableModule(moduleKey),
        ),
      );

      for (const suppressed of dependencyResolution.suppressedByDependency) {
        add(
          "ERROR",
          "MODULE_DEPENDENCY_REQUIRED",
          "selectedModuleKeys",
          `${getModuleDisplayName(suppressed.moduleKey)} requires ${suppressed.missingRequiredModuleKeys
            .map((moduleKey) => getModuleDisplayName(moduleKey))
            .join(" + ")}. Add the required module${suppressed.missingRequiredModuleKeys.length === 1 ? "" : "s"} before activation.`,
        );
      }
      if (
        planVersion.maxOutlets !== null &&
        planVersion.maxOutlets < 1
      ) {
        add("ERROR", "PLAN_OUTLET_LIMIT", "planVersionId", "Plan must allow at least one outlet.");
      }
      if (
        planVersion.maxTerminals !== null &&
        planVersion.maxTerminals < 1
      ) {
        add("ERROR", "PLAN_TERMINAL_LIMIT", "planVersionId", "Plan must allow at least one terminal.");
      }
      if (
        planVersion.maxUsers !== null &&
        planVersion.maxUsers < 1
      ) {
        add("ERROR", "PLAN_USER_LIMIT", "planVersionId", "Plan must allow at least one owner user.");
      }
    }

    const businessId = draft.businessId ?? undefined;
    const ownerEmail = this.cleanText(draft.ownerEmail, 180).toLowerCase();
    const panOrVat = this.cleanText(draft.panOrVat, 80);
    const fiscalPan = this.cleanText(draft.fiscalPanVatNo, 80);

    const [emailOwner, businessPanMatch, taxPanMatch, existingBusiness] =
      await Promise.all([
        ownerEmail
          ? this.prisma.user.findUnique({
              where: { email: ownerEmail },
              select: { id: true, businessId: true, role: true },
            })
          : null,
        panOrVat
          ? this.prisma.business.findFirst({
              where: {
                panOrVat: { equals: panOrVat, mode: "insensitive" },
                ...(businessId ? { id: { not: businessId } } : {}),
              },
              select: { id: true, name: true },
            })
          : null,
        fiscalPan
          ? this.prisma.businessTaxProfile.findFirst({
              where: {
                panVatNo: { equals: fiscalPan, mode: "insensitive" },
                ...(businessId ? { businessId: { not: businessId } } : {}),
              },
              select: { businessId: true, tradeName: true },
            })
          : null,
        businessId
          ? this.prisma.business.findUnique({
              where: { id: businessId },
              select: {
                id: true,
                businessTaxProfile: true,
                _count: {
                  select: {
                    taxInvoices: true,
                    outlets: true,
                    terminals: true,
                    users: true,
                  },
                },
              },
            })
          : null,
      ]);

    if (planVersion && existingBusiness) {
      if (
        planVersion.maxOutlets !== null &&
        existingBusiness._count.outlets > planVersion.maxOutlets
      ) {
        add(
          "ERROR",
          "OUTLET_LIMIT_EXCEEDED",
          "planVersionId",
          `Existing outlet usage (${existingBusiness._count.outlets}) exceeds the selected plan limit (${planVersion.maxOutlets}).`,
        );
      }
      if (
        planVersion.maxTerminals !== null &&
        existingBusiness._count.terminals > planVersion.maxTerminals
      ) {
        add(
          "ERROR",
          "TERMINAL_LIMIT_EXCEEDED",
          "planVersionId",
          `Existing terminal usage (${existingBusiness._count.terminals}) exceeds the selected plan limit (${planVersion.maxTerminals}).`,
        );
      }
      if (
        planVersion.maxUsers !== null &&
        existingBusiness._count.users > planVersion.maxUsers
      ) {
        add(
          "ERROR",
          "USER_LIMIT_EXCEEDED",
          "planVersionId",
          `Existing user usage (${existingBusiness._count.users}) exceeds the selected plan limit (${planVersion.maxUsers}).`,
        );
      }
    }

    if (
      emailOwner &&
      (!businessId || emailOwner.businessId !== businessId || emailOwner.role !== UserRole.OWNER)
    ) {
      add(
        "ERROR",
        "OWNER_EMAIL_ALREADY_USED",
        "ownerEmail",
        "Owner email is already assigned to another account.",
      );
    }

    if (businessPanMatch || taxPanMatch) {
      add(
        "ERROR",
        "PAN_VAT_ALREADY_USED",
        "panOrVat",
        "PAN/VAT is already assigned to another client.",
      );
    }

    if (draft.fiscalEnabled) {
      const fiscalRequired = [
        ["fiscalLegalName", draft.fiscalLegalName, "Fiscal legal name"],
        ["fiscalPanVatNo", draft.fiscalPanVatNo, "Fiscal PAN/VAT"],
        ["registeredAddress", draft.registeredAddress, "Registered address"],
        ["district", draft.district, "District"],
        ["municipality", draft.municipality, "Municipality"],
        ["fiscalPhone", draft.fiscalPhone, "Fiscal phone"],
        ["branchCode", draft.branchCode, "Branch code"],
        ["fiscalYearName", draft.fiscalYearName, "Fiscal year name"],
      ] as const;

      for (const [field, value, label] of fiscalRequired) {
        if (!this.cleanText(value, 300)) {
          add("ERROR", "FISCAL_FIELD_REQUIRED", field, `${label} is required.`);
        }
      }

      if (!draft.fiscalYearStartsAt || !draft.fiscalYearEndsAt) {
        add(
          "ERROR",
          "FISCAL_YEAR_DATES_REQUIRED",
          "fiscalYearEndsAt",
          "Fiscal year start and end dates are required.",
        );
      } else if (
        new Date(draft.fiscalYearEndsAt).getTime() <=
        new Date(draft.fiscalYearStartsAt).getTime()
      ) {
        add(
          "ERROR",
          "INVALID_FISCAL_YEAR_RANGE",
          "fiscalYearEndsAt",
          "Fiscal year end date must be after the start date.",
        );
      }

      if (draft.cbmsEnabled && !existingBusiness?.businessTaxProfile?.cbmsEnabled) {
        add(
          "ERROR",
          "CBMS_CREDENTIALS_REQUIRED",
          "cbmsEnabled",
          "CBMS cannot be enabled during onboarding without an existing verified CBMS configuration.",
        );
      }

      if (
        existingBusiness &&
        existingBusiness._count.taxInvoices > 0 &&
        existingBusiness.businessTaxProfile
      ) {
        add(
          "WARNING",
          "EXISTING_FISCAL_HISTORY_PRESERVED",
          "fiscalEnabled",
          "Existing fiscal identity and invoice history will be preserved and will not be overwritten by onboarding.",
        );
      }
    } else {
      add(
        "WARNING",
        "FISCAL_DEFERRED",
        "fiscalEnabled",
        "Fiscal identity is deferred. The client will remain not fiscal-ready until configured.",
      );
    }

    if (!draft.panOrVat) {
      add(
        "WARNING",
        "BUSINESS_PAN_VAT_MISSING",
        "panOrVat",
        "Business PAN/VAT is not configured.",
      );
    }

    const errors = issues.filter((issue) => issue.severity === "ERROR");
    const warnings = issues.filter((issue) => issue.severity === "WARNING");

    return {
      generatedAt: new Date().toISOString(),
      valid: errors.length === 0,
      errors,
      warnings,
    };
  }

  private assertEditableStatus(status: ClientOnboardingStatus) {
    const isEditable =
      status === ClientOnboardingStatus.DRAFT ||
      status === ClientOnboardingStatus.READY ||
      status === ClientOnboardingStatus.FAILED;

    if (!isEditable) {
      throw new ConflictException(
        "This onboarding draft is no longer editable.",
      );
    }
  }

  private async recordActivationFailure(
    actor: PlatformActor,
    draft: any,
    error: unknown,
  ) {
    const safeMessage = this.sanitizeActivationError(error);
    await this.prisma.$transaction(async (tx) => {
      const result = await tx.clientOnboardingDraft.updateMany({
        where: {
          id: draft.id,
          version: draft.version,
          status: {
            in: [
              ClientOnboardingStatus.DRAFT,
              ClientOnboardingStatus.READY,
              ClientOnboardingStatus.FAILED,
            ],
          },
        },
        data: {
          status: ClientOnboardingStatus.FAILED,
          lastError: safeMessage,
          updatedByUserId: actor.userId,
          version: { increment: 1 },
        },
      });

      if (result.count !== 1) return;

      await this.writeAudit(tx, {
        actorUserId: actor.userId,
        targetBusinessId: draft.businessId,
        action: "CLIENT_ONBOARDING_ACTIVATION_FAILED",
        entityType: "ClientOnboardingDraft",
        entityId: draft.id,
        description: safeMessage,
        beforeState: this.auditDraftSnapshot(draft),
        metadata: {
          actorRole: actor.role,
          rawErrorPersisted: false,
        },
      });
    });
  }

  private sanitizeActivationError(error: unknown) {
    if (
      error instanceof BadRequestException ||
      error instanceof ConflictException ||
      error instanceof NotFoundException
    ) {
      const response = error.getResponse();
      const message =
        typeof response === "string"
          ? response
          : typeof response === "object" &&
              response &&
              "message" in response
            ? String((response as { message?: unknown }).message || "")
            : "";
      return this.cleanText(message, 500) || "Client activation failed.";
    }
    return "Client activation failed during the database transaction. Review conflicts and retry safely.";
  }

  private async createOrCompleteBusiness(
    tx: TransactionClient,
    draft: any,
  ) {
    const data = {
      name: this.cleanRequired(draft.businessName, "Business name is required."),
      legalName: this.cleanNullable(draft.legalName, 220),
      panOrVat: this.cleanNullable(draft.panOrVat, 80),
      phone: this.cleanNullable(draft.businessPhone, 40),
      address: this.cleanNullable(draft.businessAddress, 300),
      businessType: draft.businessType,
    };

    if (draft.businessId) {
      const existing = await tx.business.findUnique({
        where: { id: draft.businessId },
      });
      if (!existing) {
        throw new NotFoundException("Existing client business no longer exists.");
      }
      if (
        existing.lifecycleStatus === BusinessLifecycleStatus.ARCHIVED ||
        existing.lifecycleStatus === BusinessLifecycleStatus.SUSPENDED
      ) {
        throw new ConflictException(
          "Archived or suspended clients cannot be completed through onboarding.",
        );
      }
      return tx.business.update({
        where: { id: draft.businessId },
        data,
      });
    }

    return tx.business.create({ data });
  }

  private async activateBusinessLifecycleFromOnboarding(
    tx: TransactionClient,
    business: {
      id: string;
      name: string;
      lifecycleStatus: BusinessLifecycleStatus;
      lifecycleVersion: number;
      lifecycleChangedAt: Date;
      lifecycleReason: string | null;
    },
    actor: PlatformActor,
    reason: string,
    activationRequestKey: string,
  ) {
    if (business.lifecycleStatus === BusinessLifecycleStatus.ACTIVE) {
      return {
        status: business.lifecycleStatus,
        version: business.lifecycleVersion,
        changedAt: business.lifecycleChangedAt.toISOString(),
        reason: business.lifecycleReason,
      };
    }

    if (business.lifecycleStatus !== BusinessLifecycleStatus.DRAFT) {
      throw new ConflictException(
        `Client onboarding cannot activate a ${business.lifecycleStatus} client.`,
      );
    }

    const changedAt = new Date();
    const versionAfter = business.lifecycleVersion + 1;
    const lifecycleReason = this.cleanText(reason, 500);
    const lifecycleEventKey = createHash("sha256")
      .update(`client-onboarding-lifecycle:${activationRequestKey}`)
      .digest("hex");
    const beforeState = {
      businessId: business.id,
      businessName: business.name,
      status: business.lifecycleStatus,
      version: business.lifecycleVersion,
      changedAt: business.lifecycleChangedAt.toISOString(),
      reason: business.lifecycleReason,
    };
    const afterState = {
      businessId: business.id,
      businessName: business.name,
      status: BusinessLifecycleStatus.ACTIVE,
      version: versionAfter,
      changedAt: changedAt.toISOString(),
      reason: lifecycleReason,
      changedBy: {
        userId: actor.userId,
        email: actor.email,
        role: actor.role,
      },
    };

    const update = await tx.business.updateMany({
      where: {
        id: business.id,
        lifecycleStatus: BusinessLifecycleStatus.DRAFT,
        lifecycleVersion: business.lifecycleVersion,
      },
      data: {
        lifecycleStatus: BusinessLifecycleStatus.ACTIVE,
        lifecycleVersion: { increment: 1 },
        lifecycleChangedAt: changedAt,
        lifecycleChangedByUserId: actor.userId,
        lifecycleReason,
      },
    });

    if (update.count !== 1) {
      throw new ConflictException(
        "Client lifecycle changed while onboarding was activating. Refresh and retry.",
      );
    }

    await tx.clientLifecycleEvent.create({
      data: {
        businessId: business.id,
        actorUserId: actor.userId,
        action: "ACTIVATE",
        fromStatus: BusinessLifecycleStatus.DRAFT,
        toStatus: BusinessLifecycleStatus.ACTIVE,
        versionBefore: business.lifecycleVersion,
        versionAfter,
        reason: lifecycleReason,
        idempotencyKey: lifecycleEventKey,
        actorEmail: actor.email,
        actorRole: actor.role,
        beforeState: beforeState as Prisma.InputJsonValue,
        afterState: afterState as Prisma.InputJsonValue,
      },
    });

    return afterState;
  }

  private async createOrResolveOwner(
    tx: TransactionClient,
    draft: any,
    businessId: string,
    inaccessiblePasswordHash: string,
  ) {
    const email = this.cleanRequired(
      draft.ownerEmail,
      "Owner email is required.",
    ).toLowerCase();
    const ownerName = this.cleanRequired(
      draft.ownerName,
      "Owner name is required.",
    );
    const existingByEmail = await tx.user.findUnique({ where: { email } });

    if (existingByEmail) {
      if (
        existingByEmail.businessId !== businessId ||
        existingByEmail.role !== UserRole.OWNER
      ) {
        throw new ConflictException(
          "Owner email is already assigned to another account.",
        );
      }
      const user = await tx.user.update({
        where: { id: existingByEmail.id },
        data: { name: ownerName },
      });
      return {
        user,
        invitationRequired:
          user.status === UserStatus.PENDING_PASSWORD_CHANGE ||
          user.mustChangePassword,
      };
    }

    const existingOwner = await tx.user.findFirst({
      where: { businessId, role: UserRole.OWNER },
      orderBy: { createdAt: "asc" },
    });

    if (existingOwner) {
      if (existingOwner.email !== email) {
        throw new ConflictException(
          "An OWNER account already exists for this client with a different email.",
        );
      }
      return {
        user: existingOwner,
        invitationRequired:
          existingOwner.status === UserStatus.PENDING_PASSWORD_CHANGE ||
          existingOwner.mustChangePassword,
      };
    }

    const user = await tx.user.create({
      data: {
        businessId,
        name: ownerName,
        email,
        password: inaccessiblePasswordHash,
        role: UserRole.OWNER,
        status: UserStatus.PENDING_PASSWORD_CHANGE,
        mustChangePassword: true,
      },
    });

    return { user, invitationRequired: true };
  }

  private async createOrResolveOutlet(
    tx: TransactionClient,
    draft: any,
    businessId: string,
  ) {
    const existing = await tx.outlet.findFirst({
      where: {
        businessId,
        status: { not: OutletStatus.ARCHIVED },
      },
      orderBy: [{ isDefault: "desc" }, { createdAt: "asc" }],
    });

    if (existing) {
      return existing;
    }

    return tx.outlet.create({
      data: {
        businessId,
        name: this.cleanRequired(draft.outletName, "Outlet name is required."),
        code: this.normalizeCode(draft.outletCode || draft.outletName),
        type: draft.outletType,
        status: OutletStatus.ACTIVE,
        address: this.cleanNullable(draft.outletAddress, 300),
        phone: this.cleanNullable(draft.outletPhone, 40),
        email: this.cleanNullable(draft.outletEmail, 180),
        timezone: this.normalizeTimezone(draft.timezone),
        defaultCutoffTime: this.normalizeTime(draft.cutoffTime),
        isDefault: true,
        sortOrder: 0,
      },
    });
  }

  private async createOrResolveTerminal(
    tx: TransactionClient,
    draft: any,
    businessId: string,
    outletId: string,
  ) {
    const existing = await tx.terminal.findFirst({
      where: {
        businessId,
        outletId,
        status: { not: TerminalStatus.ARCHIVED },
      },
      orderBy: [{ isDefault: "desc" }, { createdAt: "asc" }],
    });

    if (existing) {
      return existing;
    }

    return tx.terminal.create({
      data: {
        businessId,
        outletId,
        name: this.cleanRequired(
          draft.terminalName,
          "Terminal name is required.",
        ),
        code: this.normalizeCode(draft.terminalCode || "MAIN-POS"),
        terminalType: this.cleanText(draft.terminalType, 40) || "POS",
        status: TerminalStatus.ACTIVE,
        isDefault: true,
      },
    });
  }

  private async createOrResolveSubscription(
    tx: TransactionClient,
    draft: any,
    businessId: string,
  ) {
    const now = new Date();
    const existing = await tx.subscription.findFirst({
      where: {
        businessId,
        status: {
          in: [
            SubscriptionStatus.ACTIVE,
            SubscriptionStatus.TRIAL,
            SubscriptionStatus.GRACE,
          ],
        },
        OR: [
          { endsAt: { gt: now } },
          { graceEndsAt: { gt: now } },
        ],
      },
      orderBy: { createdAt: "desc" },
    });

    if (existing) {
      return existing;
    }

    const planVersion = await tx.subscriptionPlanVersion.findUnique({
      where: {
        id: this.cleanRequired(
          draft.planVersionId,
          "Plan version is required.",
        ),
      },
      include: { plan: true },
    });
    const currentPlanVersion = planVersion
      ? await tx.subscriptionPlanVersion.findFirst({
          where: {
            planId: planVersion.planId,
            isActive: true,
            retiredAt: null,
            effectiveAt: { lte: new Date() },
          },
          orderBy: [
            { effectiveAt: "desc" },
            { version: "desc" },
          ],
        })
      : null;
    if (
      !planVersion ||
      !planVersion.isActive ||
      planVersion.retiredAt ||
      planVersion.plan.status !== "ACTIVE" ||
      currentPlanVersion?.id !== planVersion.id
    ) {
      throw new ConflictException(
        "The selected subscription plan version is not the current effective version.",
      );
    }

    const selectedModules = Array.from(
      new Set<PlatformModuleKey>(draft.selectedModuleKeys || []),
    ).filter((moduleKey) => isPlanSelectableModule(moduleKey));
    const entitled = new Set(
      planVersion.moduleKeys.filter((moduleKey: PlatformModuleKey) =>
        isPlanSelectableModule(moduleKey),
      ),
    );
    const unauthorized = selectedModules.filter(
      (moduleKey) => !entitled.has(moduleKey),
    );
    if (unauthorized.length > 0) {
      throw new ConflictException(
        `Selected modules are not included in the plan: ${unauthorized.join(", ")}.`,
      );
    }

    const dependencyResolution =
      resolveModuleEntitlementDependencies(selectedModules);

    if (dependencyResolution.suppressedByDependency.length > 0) {
      const message = dependencyResolution.suppressedByDependency
        .map(
          (suppressed) =>
            `${getModuleDisplayName(suppressed.moduleKey)} requires ${suppressed.missingRequiredModuleKeys
              .map((moduleKey) => getModuleDisplayName(moduleKey))
              .join(" + ")}`,
        )
        .join("; ");

      throw new ConflictException({
        code: "MODULE_DEPENDENCY_REQUIRED",
        message: `The selected module configuration is incomplete: ${message}.`,
        dependencies: dependencyResolution.suppressedByDependency,
      });
    }

    return tx.subscription.create({
      data: {
        businessId,
        planVersionId: planVersion.id,
        planName: planVersion.plan.name,
        status: draft.subscriptionStatus,
        billingInterval: planVersion.billingInterval,
        currency: planVersion.currency,
        unitPrice: planVersion.price,
        maxOutlets: planVersion.maxOutlets,
        maxTerminals: planVersion.maxTerminals,
        maxUsers: planVersion.maxUsers,
        moduleKeys: selectedModules,
        startsAt: new Date(draft.subscriptionStartsAt),
        endsAt: new Date(draft.subscriptionEndsAt),
        version: 1,
        changeReason: "Initial subscription created through onboarding.",
        assignedByUserId: draft.updatedByUserId,
      },
    });
  }

  private async applyModuleEntitlements(
    tx: TransactionClient,
    draft: any,
    businessId: string,
    outletId: string,
    actor: PlatformActor,
  ) {
    const moduleKeys = Array.from(
      new Set<PlatformModuleKey>([
        ...(draft.selectedModuleKeys || []).filter(
          (moduleKey: PlatformModuleKey) => isPlanSelectableModule(moduleKey),
        ),
        ...getPlatformBaselineModuleKeys(),
      ]),
    );

    for (const moduleKey of moduleKeys) {
      await tx.businessModuleSetting.upsert({
        where: {
          businessId_moduleKey: {
            businessId,
            moduleKey,
          },
        },
        create: {
          businessId,
          moduleKey,
          isEnabled: true,
          source: ModuleSettingSource.SUBSCRIPTION,
          updatedByUserId: actor.userId,
          updatedByName: actor.email,
        },
        update: {
          isEnabled: true,
          source: ModuleSettingSource.SUBSCRIPTION,
          enabledAt: new Date(),
          disabledAt: null,
          updatedByUserId: actor.userId,
          updatedByName: actor.email,
        },
      });

      await tx.outletModuleSetting.upsert({
        where: {
          outletId_moduleKey: {
            outletId,
            moduleKey,
          },
        },
        create: {
          businessId,
          outletId,
          moduleKey,
          isEnabled: true,
          source: ModuleSettingSource.SUBSCRIPTION,
          updatedByUserId: actor.userId,
          updatedByName: actor.email,
        },
        update: {
          businessId,
          isEnabled: true,
          source: ModuleSettingSource.SUBSCRIPTION,
          enabledAt: new Date(),
          disabledAt: null,
          updatedByUserId: actor.userId,
          updatedByName: actor.email,
        },
      });
    }
  }

  private async ensureProductionDepartments(
    tx: TransactionClient,
    businessId: string,
  ) {
    await tx.productionDepartment.createMany({
      data: [
        {
          businessId,
          name: "Kitchen",
          ticketType: "KOT",
          sortOrder: 0,
          isActive: true,
        },
        {
          businessId,
          name: "Bar",
          ticketType: "BOT",
          sortOrder: 1,
          isActive: true,
        },
      ],
      skipDuplicates: true,
    });
  }

  private async createFiscalFoundation(
    tx: TransactionClient,
    draft: any,
    businessId: string,
    actorUserId: string,
  ) {
    if (!draft.fiscalEnabled) {
      return {
        configured: false,
        cbmsEnabled: false,
        deferred: true,
      };
    }

    const existingProfile = await tx.businessTaxProfile.findUnique({
      where: { businessId },
    });

    const profile =
      existingProfile ??
      (await tx.businessTaxProfile.create({
        data: {
          businessId,
          legalName: this.cleanRequired(
            draft.fiscalLegalName,
            "Fiscal legal name is required.",
          ),
          // Prisma retains this legacy non-null column for backward compatibility.
          // New tenants use the legal seller name as the compatibility alias.
          tradeName: this.cleanRequired(
            draft.fiscalLegalName,
            "Fiscal legal name is required.",
          ),
          panVatNo: this.cleanRequired(
            draft.fiscalPanVatNo,
            "Fiscal PAN/VAT is required.",
          ),
          vatRegistered: Boolean(draft.vatRegistered),
          registeredAddress: this.cleanRequired(
            draft.registeredAddress,
            "Registered address is required.",
          ),
          province: this.cleanNullable(draft.province, 120),
          district: this.cleanRequired(draft.district, "District is required."),
          municipality: this.cleanRequired(
            draft.municipality,
            "Municipality is required.",
          ),
          wardNo: this.cleanNullable(draft.wardNo, 30),
          phone: this.cleanRequired(draft.fiscalPhone, "Fiscal phone is required."),
          email: this.cleanNullable(draft.fiscalEmail, 180),
          branchCode: this.normalizeCode(draft.branchCode || "MAIN"),
          fiscalYear: this.cleanRequired(
            draft.fiscalYearName,
            "Fiscal year is required.",
          ),
          invoicePrefix: this.cleanNullable(draft.invoicePrefix, 30),
          defaultVatRate: new Prisma.Decimal(draft.defaultVatRate || 13),
          cbmsEnabled: false,
          createdByUserId: actorUserId,
          updatedByUserId: actorUserId,
        },
      }));

    let fiscalYear = await tx.fiscalYear.findFirst({
      where: {
        businessId,
        isActive: true,
      },
      orderBy: { startsAt: "desc" },
    });

    if (!fiscalYear) {
      fiscalYear = await tx.fiscalYear.create({
        data: {
          businessId,
          name: this.cleanRequired(
            draft.fiscalYearName,
            "Fiscal year is required.",
          ),
          startsAt: new Date(draft.fiscalYearStartsAt),
          endsAt: new Date(draft.fiscalYearEndsAt),
          isActive: true,
        },
      });
    }

    const sequence = await tx.invoiceSequence.upsert({
      where: {
        businessId_fiscalYearId: {
          businessId,
          fiscalYearId: fiscalYear.id,
        },
      },
      create: {
        businessId,
        fiscalYearId: fiscalYear.id,
        prefix: this.cleanNullable(draft.invoicePrefix, 30),
        currentNumber: 0,
        isActive: true,
      },
      update: {
        isActive: true,
      },
    });

    return {
      configured: true,
      profileId: profile.id,
      fiscalYearId: fiscalYear.id,
      invoiceSequenceId: sequence.id,
      cbmsEnabled: profile.cbmsEnabled,
      preservedExistingProfile: Boolean(existingProfile),
    };
  }

  private buildUpdateData(dto: UpdateClientOnboardingDraftDto) {
    const data: Prisma.ClientOnboardingDraftUncheckedUpdateManyInput = {};
    const assignText = (
      key: keyof Prisma.ClientOnboardingDraftUncheckedUpdateManyInput,
      value: unknown,
      maxLength: number,
    ) => {
      if (value !== undefined) {
        (data as any)[key] = this.cleanNullable(value, maxLength);
      }
    };

    if (dto.currentStep !== undefined) data.currentStep = dto.currentStep;
    assignText("businessName", dto.businessName, 180);
    assignText("legalName", dto.legalName, 220);
    assignText("panOrVat", dto.panOrVat, 80);
    if (dto.businessType !== undefined) data.businessType = dto.businessType;
    assignText("businessPhone", dto.businessPhone, 40);
    assignText("businessAddress", dto.businessAddress, 300);
    assignText("ownerName", dto.ownerName, 180);
    if (dto.ownerEmail !== undefined) {
      data.ownerEmail = this.cleanText(dto.ownerEmail, 180).toLowerCase() || null;
    }
    assignText("outletName", dto.outletName, 180);
    if (dto.outletCode !== undefined) {
      data.outletCode = this.normalizeCode(dto.outletCode);
    }
    if (dto.outletType !== undefined) data.outletType = dto.outletType;
    assignText("outletAddress", dto.outletAddress, 300);
    assignText("outletPhone", dto.outletPhone, 40);
    assignText("outletEmail", dto.outletEmail, 180);
    if (dto.timezone !== undefined) data.timezone = this.normalizeTimezone(dto.timezone);
    if (dto.cutoffTime !== undefined) data.cutoffTime = this.normalizeTime(dto.cutoffTime);
    assignText("terminalName", dto.terminalName, 180);
    if (dto.terminalCode !== undefined) {
      data.terminalCode = this.normalizeCode(dto.terminalCode);
    }
    assignText("terminalType", dto.terminalType, 40);
    if (dto.planName !== undefined) data.planName = this.cleanText(dto.planName, 80) || null;
    if (dto.planVersionId !== undefined) {
      data.planVersionId = this.cleanText(dto.planVersionId, 100) || null;
    }
    if (dto.subscriptionStatus !== undefined) {
      data.subscriptionStatus = dto.subscriptionStatus;
    }
    if (dto.subscriptionStartsAt !== undefined) {
      data.subscriptionStartsAt = new Date(dto.subscriptionStartsAt);
    }
    if (dto.subscriptionEndsAt !== undefined) {
      data.subscriptionEndsAt = new Date(dto.subscriptionEndsAt);
    }
    if (dto.selectedModuleKeys !== undefined) {
      data.selectedModuleKeys = Array.from(
        new Set(
          dto.selectedModuleKeys.filter((moduleKey) =>
            isPlanSelectableModule(moduleKey),
          ),
        ),
      );
    }
    if (dto.fiscalEnabled !== undefined) data.fiscalEnabled = dto.fiscalEnabled;
    assignText("fiscalLegalName", dto.fiscalLegalName, 220);
    assignText("fiscalTradeName", dto.fiscalTradeName, 180);
    assignText("fiscalPanVatNo", dto.fiscalPanVatNo, 80);
    if (dto.vatRegistered !== undefined) data.vatRegistered = dto.vatRegistered;
    assignText("registeredAddress", dto.registeredAddress, 300);
    assignText("province", dto.province, 120);
    assignText("district", dto.district, 120);
    assignText("municipality", dto.municipality, 160);
    assignText("wardNo", dto.wardNo, 30);
    assignText("fiscalPhone", dto.fiscalPhone, 40);
    assignText("fiscalEmail", dto.fiscalEmail, 180);
    if (dto.branchCode !== undefined) {
      data.branchCode = this.normalizeCode(dto.branchCode);
    }
    assignText("fiscalYearName", dto.fiscalYearName, 60);
    if (dto.fiscalYearStartsAt !== undefined) {
      data.fiscalYearStartsAt = new Date(dto.fiscalYearStartsAt);
    }
    if (dto.fiscalYearEndsAt !== undefined) {
      data.fiscalYearEndsAt = new Date(dto.fiscalYearEndsAt);
    }
    if (dto.invoicePrefix !== undefined) {
      data.invoicePrefix = this.cleanNullable(dto.invoicePrefix, 30)?.toUpperCase() ?? null;
    }
    if (dto.defaultVatRate !== undefined) {
      data.defaultVatRate = new Prisma.Decimal(dto.defaultVatRate);
    }
    if (dto.cbmsEnabled !== undefined) data.cbmsEnabled = dto.cbmsEnabled;

    return data;
  }

  private assertDraftUpdateRange(
    current: { subscriptionStartsAt: Date | null; subscriptionEndsAt: Date | null },
    dto: UpdateClientOnboardingDraftDto,
  ) {
    const startsAt =
      dto.subscriptionStartsAt !== undefined
        ? new Date(dto.subscriptionStartsAt)
        : current.subscriptionStartsAt;
    const endsAt =
      dto.subscriptionEndsAt !== undefined
        ? new Date(dto.subscriptionEndsAt)
        : current.subscriptionEndsAt;

    if (
      startsAt &&
      endsAt &&
      endsAt.getTime() < startsAt.getTime()
    ) {
      throw new BadRequestException({
        code: "INVALID_SUBSCRIPTION_RANGE",
        field: "subscriptionEndsAt",
        message:
          "Subscription end date must not be before the start date.",
      });
    }
  }

  private async requireEditableDraft(draftId: string) {
    const draft = await this.prisma.clientOnboardingDraft.findUnique({
      where: { id: draftId },
      include: this.draftInclude(),
    });
    if (!draft) {
      throw new NotFoundException("Client onboarding draft not found");
    }
    if (
      draft.status === ClientOnboardingStatus.COMPLETED ||
      draft.status === ClientOnboardingStatus.CANCELLED
    ) {
      throw new ConflictException(
        `This onboarding draft is ${draft.status.toLowerCase()} and cannot be edited.`,
      );
    }
    return draft;
  }

  private draftInclude() {
    return {
      business: {
        select: {
          id: true,
          name: true,
          legalName: true,
        },
      },
      createdBy: {
        select: {
          id: true,
          name: true,
          email: true,
          role: true,
        },
      },
      updatedBy: {
        select: {
          id: true,
          name: true,
          email: true,
          role: true,
        },
      },
      planVersion: {
        include: {
          plan: true,
        },
      },
      ownerInvitations: {
        orderBy: { createdAt: "desc" as const },
        take: 5,
        select: {
          id: true,
          status: true,
          expiresAt: true,
          acceptedAt: true,
          revokedAt: true,
          createdAt: true,
        },
      },
    } satisfies Prisma.ClientOnboardingDraftInclude;
  }

  private ownerActivationSnapshot(draft: any) {
    const receipt =
      draft.completionReceipt && typeof draft.completionReceipt === "object"
        ? (draft.completionReceipt as Record<string, any>)
        : null;
    const invitationRequired = Boolean(
      receipt?.ownerInvitation &&
        typeof receipt.ownerInvitation === "object" &&
        receipt.ownerInvitation.required === true,
    );
    const invitations = Array.isArray(draft.ownerInvitations)
      ? draft.ownerInvitations
      : [];
    const accepted = invitations.find(
      (invitation: any) =>
        invitation?.status === ClientOwnerInvitationStatus.ACCEPTED ||
        Boolean(invitation?.acceptedAt),
    );
    const latest = invitations[0] ?? null;

    if (!invitationRequired || accepted) {
      return {
        status: "ACTIVE" as const,
        invitationStatus: invitationRequired ? "ACCEPTED" : "NOT_REQUIRED",
        expiresAt: accepted?.expiresAt ?? null,
        activatedAt: accepted?.acceptedAt ?? draft.completedAt ?? null,
      };
    }

    const latestStatus = latest
      ? latest.status === ClientOwnerInvitationStatus.PENDING &&
        latest.expiresAt &&
        new Date(latest.expiresAt).getTime() <= Date.now()
        ? "EXPIRED"
        : String(latest.status)
      : "NOT_ISSUED";

    return {
      status: "ACTIVATION_REQUIRED" as const,
      invitationStatus: latestStatus,
      expiresAt: latest?.expiresAt ?? null,
      activatedAt: null,
    };
  }

  private serializeDraft(draft: any) {
    return {
      id: draft.id,
      status: draft.status,
      currentStep: draft.currentStep,
      version: draft.version,
      businessId: draft.businessId,
      business: draft.business ?? null,
      businessName: draft.businessName,
      legalName: draft.legalName,
      panOrVat: draft.panOrVat,
      businessType: draft.businessType,
      businessPhone: draft.businessPhone,
      businessAddress: draft.businessAddress,
      ownerName: draft.ownerName,
      ownerEmail: draft.ownerEmail,
      outletName: draft.outletName,
      outletCode: draft.outletCode,
      outletType: draft.outletType,
      outletAddress: draft.outletAddress,
      outletPhone: draft.outletPhone,
      outletEmail: draft.outletEmail,
      timezone: draft.timezone,
      cutoffTime: draft.cutoffTime,
      terminalName: draft.terminalName,
      terminalCode: draft.terminalCode,
      terminalType: draft.terminalType,
      planName: draft.planName,
      planVersionId: draft.planVersionId,
      planVersion: draft.planVersion
        ? {
            id: draft.planVersion.id,
            version: draft.planVersion.version,
            billingInterval: draft.planVersion.billingInterval,
            price: Number(draft.planVersion.price),
            currency: draft.planVersion.currency,
            trialDays: draft.planVersion.trialDays,
            maxOutlets: draft.planVersion.maxOutlets,
            maxTerminals: draft.planVersion.maxTerminals,
            maxUsers: draft.planVersion.maxUsers,
            moduleKeys: draft.planVersion.moduleKeys,
            plan: {
              id: draft.planVersion.plan.id,
              code: draft.planVersion.plan.code,
              name: draft.planVersion.plan.name,
            },
          }
        : null,
      subscriptionStatus: draft.subscriptionStatus,
      subscriptionStartsAt: draft.subscriptionStartsAt,
      subscriptionEndsAt: draft.subscriptionEndsAt,
      selectedModuleKeys: draft.selectedModuleKeys,
      fiscalEnabled: draft.fiscalEnabled,
      fiscalLegalName: draft.fiscalLegalName,
      fiscalTradeName: draft.fiscalTradeName,
      fiscalPanVatNo: draft.fiscalPanVatNo,
      vatRegistered: draft.vatRegistered,
      registeredAddress: draft.registeredAddress,
      province: draft.province,
      district: draft.district,
      municipality: draft.municipality,
      wardNo: draft.wardNo,
      fiscalPhone: draft.fiscalPhone,
      fiscalEmail: draft.fiscalEmail,
      branchCode: draft.branchCode,
      fiscalYearName: draft.fiscalYearName,
      fiscalYearStartsAt: draft.fiscalYearStartsAt,
      fiscalYearEndsAt: draft.fiscalYearEndsAt,
      invoicePrefix: draft.invoicePrefix,
      defaultVatRate: String(draft.defaultVatRate ?? 13),
      cbmsEnabled: draft.cbmsEnabled,
      validation: draft.validation,
      completionReceipt: draft.completionReceipt,
      completedAt: draft.completedAt,
      cancelledAt: draft.cancelledAt,
      lastError: draft.lastError,
      createdAt: draft.createdAt,
      updatedAt: draft.updatedAt,
      createdBy: draft.createdBy,
      updatedBy: draft.updatedBy,
      ownerInvitations: draft.ownerInvitations ?? [],
      ownerActivation: this.ownerActivationSnapshot(draft),
      security: {
        rawInvitationTokenStored: false,
        passwordStoredInDraft: false,
      },
    };
  }

  private auditDraftSnapshot(draft: any) {
    return {
      id: draft.id,
      status: draft.status,
      version: draft.version,
      businessId: draft.businessId,
      businessName: draft.businessName,
      legalName: draft.legalName,
      panOrVat: draft.panOrVat,
      businessType: draft.businessType,
      ownerEmail: draft.ownerEmail,
      outletCode: draft.outletCode,
      terminalCode: draft.terminalCode,
      planName: draft.planName,
      planVersionId: draft.planVersionId,
      subscriptionStatus: draft.subscriptionStatus,
      selectedModuleKeys: draft.selectedModuleKeys,
      fiscalEnabled: draft.fiscalEnabled,
      fiscalYearName: draft.fiscalYearName,
      cbmsEnabled: draft.cbmsEnabled,
      currentStep: draft.currentStep,
      updatedAt: draft.updatedAt,
    } as Prisma.InputJsonValue;
  }

  private async writeAudit(
    tx: TransactionClient,
    input: {
      actorUserId?: string | null;
      targetBusinessId?: string | null;
      action: string;
      entityType: string;
      entityId: string;
      description?: string;
      beforeState?: unknown;
      afterState?: unknown;
      metadata?: unknown;
    },
  ) {
    await tx.platformAuditLog.create({
      data: {
        actorUserId: input.actorUserId ?? null,
        targetBusinessId: input.targetBusinessId ?? null,
        action: input.action,
        entityType: input.entityType,
        entityId: input.entityId,
        description: input.description,
        beforeState:
          input.beforeState === undefined
            ? undefined
            : (input.beforeState as Prisma.InputJsonValue),
        afterState:
          input.afterState === undefined
            ? undefined
            : (input.afterState as Prisma.InputJsonValue),
        metadata:
          input.metadata === undefined
            ? undefined
            : (input.metadata as Prisma.InputJsonValue),
      },
    });
  }

  private assertVersion(actual: number, supplied: number) {
    if (actual !== supplied) {
      throw new ConflictException({
        code: "ONBOARDING_VERSION_CONFLICT",
        message:
          "The onboarding draft changed in another session. Refresh before continuing.",
        currentVersion: actual,
        suppliedVersion: supplied,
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

  private cleanText(value: unknown, maxLength: number) {
    return String(value ?? "").trim().slice(0, maxLength);
  }

  private cleanNullable(value: unknown, maxLength: number) {
    const clean = this.cleanText(value, maxLength);
    return clean || null;
  }

  private cleanRequired(value: unknown, message: string) {
    const clean = this.cleanText(value, 300);
    if (!clean) {
      throw new BadRequestException(message);
    }
    return clean;
  }

  private normalizeCode(value: unknown) {
    const normalized = this.cleanText(value, 50)
      .toUpperCase()
      .replace(/[^A-Z0-9_-]+/g, "-")
      .replace(/^-+|-+$/g, "");
    if (!normalized) {
      throw new BadRequestException("A valid code is required.");
    }
    return normalized;
  }

  private normalizeTime(value: unknown) {
    const time = this.cleanText(value, 5) || DEFAULT_CUTOFF;
    if (!/^([01]\d|2[0-3]):([0-5]\d)$/.test(time)) {
      throw new BadRequestException(
        "Business cutoff time must use HH:mm format.",
      );
    }
    return time;
  }

  private normalizeTimezone(value: unknown) {
    const timezone = this.cleanText(value, 80) || DEFAULT_TIMEZONE;
    try {
      new Intl.DateTimeFormat("en-US", { timeZone: timezone }).format(
        new Date(),
      );
    } catch {
      throw new BadRequestException("Invalid business timezone.");
    }
    return timezone;
  }

  private defaultOutletType(businessType: HospitalityBusinessType) {
    switch (businessType) {
      case HospitalityBusinessType.CAFE:
        return OutletType.CAFE;
      case HospitalityBusinessType.BAR_LOUNGE:
        return OutletType.BAR;
      case HospitalityBusinessType.HOTEL:
        return OutletType.HOTEL;
      case HospitalityBusinessType.CLOUD_KITCHEN:
        return OutletType.CLOUD_KITCHEN;
      default:
        return OutletType.RESTAURANT;
    }
  }

  private hashToken(token: string) {
    return createHash("sha256").update(token).digest("hex");
  }

  private requestFingerprint(value: Record<string, unknown>) {
    return createHash("sha256")
      .update(JSON.stringify(value))
      .digest("hex");
  }

  private fingerprint(value: string) {
    return createHash("sha256").update(value).digest("hex").slice(0, 16);
  }
}
