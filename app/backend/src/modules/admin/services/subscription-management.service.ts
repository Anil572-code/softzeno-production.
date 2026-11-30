import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import {
  PlanBillingInterval,
  PlatformModuleKey,
  Prisma,
  SubscriptionEventAction,
  SubscriptionOverrideKind,
  SubscriptionPlanDraftStatus,
  SubscriptionPlanStatus,
  SubscriptionPublicationScope,
  SubscriptionStatus,
} from "@prisma/client";
import { createHash } from "crypto";
import {
  buildPaginationMeta,
  parsePagination,
  resolvePaginationForTotal,
} from "../../../common/utils/pagination.util";
import { PrismaService } from "../../../database/prisma/prisma.service";
import {
  getModuleDisplayName,
  getModuleGovernanceCatalogue,
  getModuleGovernanceDefinition,
  getModuleSuiteCatalogue,
  getPlanSelectableModuleKeys,
  isClientOverrideAllowed,
  isGovernedHospitalityModule,
  isPlanSelectableModule,
  resolveModuleEntitlementDependencies,
} from "../../subscriptions/module-governance.registry";
import { SubscriptionPolicyService } from "../../subscriptions/subscription-policy.service";
import { AdminSubscriptionsQueryDto } from "../dto/admin-subscriptions-query.dto";
import { CreateSubscriptionOverrideDto, RevokeSubscriptionOverrideDto } from "../dto/create-subscription-override.dto";
import { CreateSubscriptionPlanDto } from "../dto/create-subscription-plan.dto";
import { CreateSubscriptionPlanVersionDto } from "../dto/create-subscription-plan-version.dto";
import { UpdateSubscriptionPlanIdentityDto } from "../dto/update-subscription-plan-identity.dto";
import {
  ApproveSubscriptionPlanDraftDto,
  CreateSubscriptionPlanDraftDto,
  DiscardSubscriptionPlanDraftDto,
  PublishSubscriptionPlanDraftDto,
  ReturnSubscriptionPlanDraftDto,
  SaveSubscriptionPlanDraftDto,
  SubmitSubscriptionPlanDraftDto,
} from "../dto/subscription-plan-draft.dto";
import {
  RetireSubscriptionPlanVersionDto,
  SubscriptionPlanTransitionAction,
  TransitionSubscriptionPlanDto,
} from "../dto/transition-subscription-plan.dto";
import {
  SubscriptionTransitionAction,
  TransitionSubscriptionDto,
} from "../dto/transition-subscription.dto";

type PlatformActor = {
  userId: string;
  email: string;
  role: string;
  businessId: string | null;
};

type TransactionClient = Prisma.TransactionClient;

@Injectable()
export class SubscriptionManagementService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly policy: SubscriptionPolicyService,
  ) {}

  async listPlans() {
    const plans = await this.prisma.subscriptionPlan.findMany({
      orderBy: [{ status: "asc" }, { name: "asc" }],
      include: {
        versions: {
          orderBy: [{ effectiveAt: "desc" }, { version: "desc" }],
        },
        versionDrafts: {
          orderBy: [{ updatedAt: "desc" }],
          include: {
            baseVersion: true,
            publishedVersion: true,
          },
        },
      },
    });

    const now = new Date();
    return {
      items: plans.map((plan) => {
        const { versions, versionDrafts, ...identity } = plan;
        const latestEffective = versions
          .filter((version) => version.effectiveAt.getTime() <= now.getTime())
          .sort((left, right) => {
            const effectiveDifference =
              right.effectiveAt.getTime() - left.effectiveAt.getTime();
            return effectiveDifference || right.version - left.version;
          })[0];

        const current =
          latestEffective?.isActive && !latestEffective.retiredAt
            ? latestEffective
            : undefined;

        const scheduled = versions
          .filter(
            (version) =>
              version.isActive &&
              !version.retiredAt &&
              version.effectiveAt.getTime() > now.getTime(),
          )
          .sort((left, right) => {
            const effectiveDifference =
              left.effectiveAt.getTime() - right.effectiveAt.getTime();
            return effectiveDifference || left.version - right.version;
          })[0];

        return {
          ...identity,
          currentVersionId: current?.id ?? null,
          scheduledVersionId: scheduled?.id ?? null,
          nextVersion:
            Math.max(0, ...versions.map((item) => item.version)) + 1,
          versions: versions.map((version) => ({
            ...version,
            isCurrent: version.id === current?.id,
            state: this.resolvePlanVersionState(
              version,
              current?.id ?? null,
              now,
            ),
          })),
          drafts: versionDrafts.map((draft) =>
            this.planDraftSnapshot(draft),
          ),
        };
      }),
      moduleKeys: getPlanSelectableModuleKeys(),
      moduleCatalogue: getModuleGovernanceCatalogue(),
      moduleSuites: getModuleSuiteCatalogue(),
      generatedAt: now.toISOString(),
    };
  }


  async createPlan(
    actor: PlatformActor,
    dto: CreateSubscriptionPlanDto,
    idempotencyKey?: string,
  ) {
    const code = this.normalizeCode(dto.code);
    const name = this.normalizePlanName(dto.name);

    try {
      return await this.executeCommercialCommand(
        actor,
        idempotencyKey,
        "SUBSCRIPTION_PLAN_CREATED",
        null,
        null,
        null,
        { ...dto, code, name },
        async (tx) => {
          await this.assertUniquePlanName(tx, name);
          const created = await tx.subscriptionPlan.create({
            data: {
              code,
              name,
              description: this.cleanNullable(dto.description, 500),
              status: SubscriptionPlanStatus.ACTIVE,
              createdByUserId: actor.userId,
            },
          });

          await tx.platformAuditLog.create({
            data: {
              actorUserId: actor.userId,
              planId: created.id,
              action: "SUBSCRIPTION_PLAN_CREATED",
              entityType: "SubscriptionPlan",
              entityId: created.id,
              description: `Subscription plan ${created.code} created.`,
              afterState: this.planIdentitySnapshot(created),
              metadata: {
                actorRole: actor.role,
                planCodeImmutable: true,
              },
            },
          });

          return { plan: created, message: "Subscription plan created." };
        },
      );
    } catch (error) {
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === "P2002"
      ) {
        throw new ConflictException("A plan with this code already exists.");
      }
      throw error;
    }
  }


  async updatePlanIdentity(
    actor: PlatformActor,
    planId: string,
    dto: UpdateSubscriptionPlanIdentityDto,
    idempotencyKey?: string,
  ) {
    return this.executeCommercialCommand(
      actor,
      idempotencyKey,
      "SUBSCRIPTION_PLAN_IDENTITY_UPDATED",
      planId,
      null,
      null,
      dto,
      async (tx) => {
        const plan = await tx.subscriptionPlan.findUnique({
          where: { id: planId },
        });
        if (!plan) {
          throw new NotFoundException("Subscription plan not found.");
        }
        this.requireConfirmation(dto.confirmation, `UPDATE ${plan.code}`);
        if (plan.identityRevision !== dto.expectedRevision) {
          throw new ConflictException(
            "The plan identity changed after this form was loaded. Refresh and review the latest values.",
          );
        }

        const name = this.normalizePlanName(dto.name);
        await this.assertUniquePlanName(tx, name, plan.id);
        const description = this.cleanNullable(dto.description, 500);
        const beforeState = this.planIdentitySnapshot(plan);
        const result = await tx.subscriptionPlan.updateMany({
          where: {
            id: plan.id,
            identityRevision: dto.expectedRevision,
          },
          data: {
            name,
            description,
            identityRevision: { increment: 1 },
          },
        });
        if (result.count !== 1) {
          throw new ConflictException(
            "The plan identity changed during this update. Refresh and try again.",
          );
        }
        const updated = await tx.subscriptionPlan.findUniqueOrThrow({
          where: { id: plan.id },
        });
        await tx.platformAuditLog.create({
          data: {
            actorUserId: actor.userId,
            planId: plan.id,
            action: "SUBSCRIPTION_PLAN_IDENTITY_UPDATED",
            entityType: "SubscriptionPlan",
            entityId: plan.id,
            description: `Subscription plan ${plan.code} identity updated.`,
            beforeState,
            afterState: this.planIdentitySnapshot(updated),
            metadata: {
              actorRole: actor.role,
              reason: dto.reason.trim(),
              planCodeImmutable: true,
              confirmationMatched: true,
            },
          },
        });
        return {
          plan: updated,
          message: "Plan name and description updated. The plan code was not changed.",
        };
      },
    );
  }

  async listPlanAudit(planId: string) {
    const plan = await this.prisma.subscriptionPlan.findUnique({
      where: { id: planId },
      select: { id: true, code: true, name: true },
    });
    if (!plan) {
      throw new NotFoundException("Subscription plan not found.");
    }
    const items = await this.prisma.platformAuditLog.findMany({
      where: { planId },
      orderBy: { createdAt: "desc" },
      take: 100,
      include: {
        actor: {
          select: { id: true, name: true, email: true, role: true },
        },
      },
    });
    return { plan, items };
  }

  async listPlanDrafts(planId: string) {
    await this.requirePlan(planId);
    const drafts = await this.prisma.subscriptionPlanVersionDraft.findMany({
      where: { planId },
      orderBy: [{ updatedAt: "desc" }],
      include: {
        baseVersion: true,
        publishedVersion: true,
      },
    });
    return { items: drafts.map((draft) => this.planDraftSnapshot(draft)) };
  }

  async getPlanDraft(planId: string, draftId: string) {
    const draft = await this.requirePlanDraft(this.prisma, planId, draftId);
    return { draft: this.planDraftSnapshot(draft) };
  }

  async createPlanDraft(
    actor: PlatformActor,
    planId: string,
    dto: CreateSubscriptionPlanDraftDto,
    idempotencyKey?: string,
  ) {
    return this.executeCommercialCommand(
      actor,
      idempotencyKey,
      "SUBSCRIPTION_PLAN_DRAFT_CREATED",
      planId,
      null,
      null,
      dto,
      async (tx) => {
        const plan = await tx.subscriptionPlan.findUnique({
          where: { id: planId },
          include: {
            versions: {
              orderBy: [{ effectiveAt: "desc" }, { version: "desc" }],
            },
          },
        });
        if (!plan) {
          throw new NotFoundException("Subscription plan not found.");
        }
        if (plan.status !== SubscriptionPlanStatus.ACTIVE) {
          throw new ConflictException(
            "Retired plans cannot receive commercial drafts.",
          );
        }
        const openDraft = await tx.subscriptionPlanVersionDraft.findFirst({
          where: {
            planId,
            status: {
              in: [
                SubscriptionPlanDraftStatus.DRAFT,
                SubscriptionPlanDraftStatus.IN_REVIEW,
                SubscriptionPlanDraftStatus.APPROVED,
              ],
            },
          },
          orderBy: { updatedAt: "desc" },
        });
        if (openDraft) {
          throw new ConflictException(
            "This plan already has an open commercial draft. Complete, return, or discard it before creating another.",
          );
        }

        let baseVersion = null as any;
        if (dto.baseVersionId) {
          baseVersion = await tx.subscriptionPlanVersion.findUnique({
            where: { id: dto.baseVersionId },
          });
          if (!baseVersion || baseVersion.planId !== planId) {
            throw new NotFoundException(
              "The selected base plan version was not found.",
            );
          }
        } else {
          baseVersion = this.selectCurrentPlanVersion(plan.versions, new Date());
        }

        let draft: any;
        try {
          draft = await tx.subscriptionPlanVersionDraft.create({
            data: {
              planId,
              baseVersionId: baseVersion?.id ?? null,
              status: SubscriptionPlanDraftStatus.DRAFT,
              billingInterval:
                baseVersion?.billingInterval ?? PlanBillingInterval.MONTHLY,
              price: baseVersion?.price ?? new Prisma.Decimal(0),
              currency: baseVersion?.currency ?? "NPR",
              trialDays: baseVersion?.trialDays ?? 0,
              maxOutlets: baseVersion?.maxOutlets ?? null,
              maxTerminals: baseVersion?.maxTerminals ?? null,
              maxUsers: baseVersion?.maxUsers ?? null,
              moduleKeys:
                baseVersion?.moduleKeys?.length > 0
                  ? baseVersion.moduleKeys
                  : [PlatformModuleKey.CORE_DASHBOARD],
              proposedEffectiveAt: new Date(),
              publicationScope:
                SubscriptionPublicationScope.NEW_SUBSCRIPTIONS_ONLY,
              createdByUserId: actor.userId,
              updatedByUserId: actor.userId,
            },
            include: { baseVersion: true, publishedVersion: true },
          });
        } catch (error) {
          if (
            error instanceof Prisma.PrismaClientKnownRequestError &&
            error.code === "P2002"
          ) {
            throw new ConflictException(
              "Another open commercial draft was created for this plan. Refresh and use that draft instead.",
            );
          }
          throw error;
        }
        await tx.platformAuditLog.create({
          data: {
            actorUserId: actor.userId,
            planId,
            action: "SUBSCRIPTION_PLAN_DRAFT_CREATED",
            entityType: "SubscriptionPlanVersionDraft",
            entityId: draft.id,
            description: `${plan.code} commercial draft created.`,
            afterState: this.planDraftSnapshot(draft),
            metadata: {
              actorRole: actor.role,
              baseVersionId: baseVersion?.id ?? null,
              baseVersion: baseVersion?.version ?? null,
              publicationScope:
                SubscriptionPublicationScope.NEW_SUBSCRIPTIONS_ONLY,
            },
          },
        });
        return {
          draft: this.planDraftSnapshot(draft),
          message: baseVersion
            ? `Draft copied from ${plan.code} v${baseVersion.version}.`
            : `Blank commercial draft created for ${plan.code}.`,
        };
      },
    );
  }

  async savePlanDraft(
    actor: PlatformActor,
    planId: string,
    draftId: string,
    dto: SaveSubscriptionPlanDraftDto,
    idempotencyKey?: string,
  ) {
    return this.executeCommercialCommand(
      actor,
      idempotencyKey,
      "SUBSCRIPTION_PLAN_DRAFT_SAVED",
      planId,
      draftId,
      null,
      dto,
      async (tx) => {
        const draft = await this.requirePlanDraft(tx, planId, draftId);
        if (draft.status !== SubscriptionPlanDraftStatus.DRAFT) {
          throw new ConflictException(
            "Only a draft in DRAFT status may be edited. Return it to draft before changing commercial fields.",
          );
        }
        this.assertDraftRevision(draft.revision, dto.expectedRevision);
        this.validateDraftCommercialTerms(dto);
        const proposedEffectiveAt = new Date(dto.proposedEffectiveAt);
        const beforeState = this.planDraftSnapshot(draft);
        const update = await tx.subscriptionPlanVersionDraft.updateMany({
          where: {
            id: draft.id,
            planId,
            status: SubscriptionPlanDraftStatus.DRAFT,
            revision: dto.expectedRevision,
          },
          data: {
            billingInterval: dto.billingInterval,
            price: new Prisma.Decimal(dto.price),
            currency: this.normalizeCurrency(dto.currency),
            trialDays: dto.trialDays,
            maxOutlets: dto.maxOutlets ?? null,
            maxTerminals: dto.maxTerminals ?? null,
            maxUsers: dto.maxUsers ?? null,
            moduleKeys: Array.from(new Set(dto.moduleKeys)),
            proposedEffectiveAt,
            publicationScope: dto.publicationScope,
            changeReason: dto.changeReason.trim(),
            updatedByUserId: actor.userId,
            revision: { increment: 1 },
          },
        });
        if (update.count !== 1) {
          throw new ConflictException(
            "The draft changed during this save. Refresh and compare the latest revision.",
          );
        }
        const updated = await this.requirePlanDraft(tx, planId, draftId);
        await tx.platformAuditLog.create({
          data: {
            actorUserId: actor.userId,
            planId,
            action: "SUBSCRIPTION_PLAN_DRAFT_SAVED",
            entityType: "SubscriptionPlanVersionDraft",
            entityId: draft.id,
            description: `${draft.plan.code} commercial draft saved.`,
            beforeState,
            afterState: this.planDraftSnapshot(updated),
            metadata: {
              actorRole: actor.role,
              previousRevision: dto.expectedRevision,
              newRevision: updated.revision,
              publicationScope: updated.publicationScope,
            },
          },
        });
        return {
          draft: this.planDraftSnapshot(updated),
          message: `Draft revision ${updated.revision} saved.`,
        };
      },
    );
  }

  async previewPlanDraft(planId: string, draftId: string) {
    const draft = await this.requirePlanDraft(this.prisma, planId, draftId);
    return this.buildPlanDraftPreview(this.prisma, draft);
  }

  async submitPlanDraft(
    actor: PlatformActor,
    planId: string,
    draftId: string,
    dto: SubmitSubscriptionPlanDraftDto,
    idempotencyKey?: string,
  ) {
    return this.transitionPlanDraft(
      actor,
      planId,
      draftId,
      idempotencyKey,
      "SUBSCRIPTION_PLAN_DRAFT_SUBMITTED",
      dto,
      SubscriptionPlanDraftStatus.DRAFT,
      SubscriptionPlanDraftStatus.IN_REVIEW,
      async (draft, tx) => {
        if (!draft.changeReason || draft.changeReason.trim().length < 8) {
          throw new BadRequestException(
            "Save a clear commercial change reason before submitting the draft.",
          );
        }
        const preview = await this.buildPlanDraftPreview(tx, draft);
        if (preview.blockers.length > 0) {
          throw new ConflictException(preview.blockers.join(" "));
        }
        return {
          reviewReason: dto.reviewReason.trim(),
          submittedByUserId: actor.userId,
          submittedAt: new Date(),
        };
      },
    );
  }

  async approvePlanDraft(
    actor: PlatformActor,
    planId: string,
    draftId: string,
    dto: ApproveSubscriptionPlanDraftDto,
    idempotencyKey?: string,
  ) {
    return this.transitionPlanDraft(
      actor,
      planId,
      draftId,
      idempotencyKey,
      "SUBSCRIPTION_PLAN_DRAFT_APPROVED",
      dto,
      SubscriptionPlanDraftStatus.IN_REVIEW,
      SubscriptionPlanDraftStatus.APPROVED,
      async (draft) => {
        this.requireConfirmation(
          dto.confirmation,
          `APPROVE ${draft.plan.code} DRAFT`,
        );
        return {
          approvalReason: dto.approvalReason.trim(),
          approvedByUserId: actor.userId,
          approvedAt: new Date(),
        };
      },
    );
  }

  async returnPlanDraft(
    actor: PlatformActor,
    planId: string,
    draftId: string,
    dto: ReturnSubscriptionPlanDraftDto,
    idempotencyKey?: string,
  ) {
    return this.executeCommercialCommand(
      actor,
      idempotencyKey,
      "SUBSCRIPTION_PLAN_DRAFT_RETURNED",
      planId,
      draftId,
      null,
      dto,
      async (tx) => {
        const draft = await this.requirePlanDraft(tx, planId, draftId);
        if (
          ![
            SubscriptionPlanDraftStatus.IN_REVIEW,
            SubscriptionPlanDraftStatus.APPROVED,
          ].includes(draft.status)
        ) {
          throw new ConflictException(
            "Only an in-review or approved draft can be returned to editing.",
          );
        }
        this.assertDraftRevision(draft.revision, dto.expectedRevision);
        const beforeState = this.planDraftSnapshot(draft);
        const changed = await tx.subscriptionPlanVersionDraft.updateMany({
          where: {
            id: draft.id,
            planId,
            status: draft.status,
            revision: dto.expectedRevision,
          },
          data: {
            status: SubscriptionPlanDraftStatus.DRAFT,
            reviewReason: dto.reason.trim(),
            approvalReason: null,
            approvedByUserId: null,
            approvedAt: null,
            updatedByUserId: actor.userId,
            revision: { increment: 1 },
          },
        });
        if (changed.count !== 1) {
          throw new ConflictException(
            "The draft changed while it was being returned. Refresh and review the latest revision.",
          );
        }
        const updated = await this.requirePlanDraft(tx, planId, draftId);
        await this.auditDraftTransition(
          tx,
          actor,
          draft,
          updated,
          "SUBSCRIPTION_PLAN_DRAFT_RETURNED",
          dto.reason.trim(),
        );
        return {
          draft: this.planDraftSnapshot(updated),
          message: "Draft returned to editable status.",
        };
      },
    );
  }

  async discardPlanDraft(
    actor: PlatformActor,
    planId: string,
    draftId: string,
    dto: DiscardSubscriptionPlanDraftDto,
    idempotencyKey?: string,
  ) {
    return this.executeCommercialCommand(
      actor,
      idempotencyKey,
      "SUBSCRIPTION_PLAN_DRAFT_DISCARDED",
      planId,
      draftId,
      null,
      dto,
      async (tx) => {
        const draft = await this.requirePlanDraft(tx, planId, draftId);
        if (
          [
            SubscriptionPlanDraftStatus.PUBLISHED,
            SubscriptionPlanDraftStatus.DISCARDED,
          ].includes(draft.status)
        ) {
          throw new ConflictException(
            "Published or already discarded drafts cannot be discarded again.",
          );
        }
        this.assertDraftRevision(draft.revision, dto.expectedRevision);
        this.requireConfirmation(
          dto.confirmation,
          `DISCARD ${draft.plan.code} DRAFT`,
        );
        const beforeState = this.planDraftSnapshot(draft);
        const changed = await tx.subscriptionPlanVersionDraft.updateMany({
          where: {
            id: draft.id,
            planId,
            status: draft.status,
            revision: dto.expectedRevision,
          },
          data: {
            status: SubscriptionPlanDraftStatus.DISCARDED,
            discardedByUserId: actor.userId,
            discardedAt: new Date(),
            updatedByUserId: actor.userId,
            reviewReason: dto.reason.trim(),
            revision: { increment: 1 },
          },
        });
        if (changed.count !== 1) {
          throw new ConflictException(
            "The draft changed while it was being discarded. Refresh and review the latest revision.",
          );
        }
        const updated = await this.requirePlanDraft(tx, planId, draftId);
        await this.auditDraftTransition(
          tx,
          actor,
          draft,
          updated,
          "SUBSCRIPTION_PLAN_DRAFT_DISCARDED",
          dto.reason.trim(),
        );
        return {
          draft: this.planDraftSnapshot(updated),
          message: "Draft discarded. No commercial version was changed.",
        };
      },
    );
  }

  async publishPlanDraft(
    actor: PlatformActor,
    planId: string,
    draftId: string,
    dto: PublishSubscriptionPlanDraftDto,
    idempotencyKey?: string,
  ) {
    return this.executeCommercialCommand(
      actor,
      idempotencyKey,
      "SUBSCRIPTION_PLAN_DRAFT_PUBLISHED",
      planId,
      draftId,
      null,
      dto,
      async (tx) => {
        const draft = await this.requirePlanDraft(tx, planId, draftId);
        if (draft.status !== SubscriptionPlanDraftStatus.APPROVED) {
          throw new ConflictException(
            "Only an approved commercial draft may be published.",
          );
        }
        this.assertDraftRevision(draft.revision, dto.expectedRevision);
        const preview = await this.buildPlanDraftPreview(tx, draft);
        if (preview.blockers.length > 0) {
          throw new ConflictException(preview.blockers.join(" "));
        }
        if (preview.nextVersion !== dto.expectedVersion) {
          throw new ConflictException(
            `The next version changed from v${dto.expectedVersion} to v${preview.nextVersion}. Refresh and review the new publication confirmation.`,
          );
        }
        this.requireConfirmation(
          dto.confirmation,
          `PUBLISH ${draft.plan.code} V${preview.nextVersion}`,
        );
        const isScheduled =
          draft.proposedEffectiveAt.getTime() > Date.now();
        let version: any;
        try {
          version = await tx.subscriptionPlanVersion.create({
            data: {
              planId,
              version: preview.nextVersion,
              billingInterval: draft.billingInterval,
              price: draft.price,
              currency: draft.currency,
              trialDays: draft.trialDays,
              maxOutlets: draft.maxOutlets,
              maxTerminals: draft.maxTerminals,
              maxUsers: draft.maxUsers,
              moduleKeys: draft.moduleKeys,
              effectiveAt: draft.proposedEffectiveAt,
              publicationReason: dto.publicationReason.trim(),
              publicationScope: draft.publicationScope,
              sourceDraftId: draft.id,
              isActive: true,
              createdByUserId: actor.userId,
            },
            include: { plan: true, sourceDraft: true },
          });
        } catch (error) {
          if (
            error instanceof Prisma.PrismaClientKnownRequestError &&
            error.code === "P2002"
          ) {
            throw new ConflictException(
              "This draft or version number was published concurrently. Refresh the catalogue before continuing.",
            );
          }
          throw error;
        }
        const changed = await tx.subscriptionPlanVersionDraft.updateMany({
          where: {
            id: draft.id,
            planId,
            status: SubscriptionPlanDraftStatus.APPROVED,
            revision: dto.expectedRevision,
          },
          data: {
            status: SubscriptionPlanDraftStatus.PUBLISHED,
            publishedByUserId: actor.userId,
            publishedAt: new Date(),
            updatedByUserId: actor.userId,
            revision: { increment: 1 },
          },
        });
        if (changed.count !== 1) {
          throw new ConflictException(
            "The approved draft changed during publication. No version was published; refresh and review the latest revision.",
          );
        }
        const updatedDraft = await this.requirePlanDraft(tx, planId, draftId);
        await tx.platformAuditLog.create({
          data: {
            actorUserId: actor.userId,
            planId,
            action: "SUBSCRIPTION_PLAN_DRAFT_PUBLISHED",
            entityType: "SubscriptionPlanVersion",
            entityId: version.id,
            description: `${draft.plan.code} version ${version.version} ${
              isScheduled ? "scheduled" : "published"
            } from approved draft.`,
            beforeState: this.planDraftSnapshot(draft),
            afterState: this.planVersionSnapshot(version),
            metadata: {
              actorRole: actor.role,
              draftId: draft.id,
              publicationReason: dto.publicationReason.trim(),
              publicationScope: draft.publicationScope,
              existingSubscriptionsMigrated: 0,
              sameActorApproval:
                Boolean(draft.approvedByUserId) &&
                draft.approvedByUserId === draft.createdByUserId,
              confirmationMatched: true,
              impact: preview.impact.summary,
            },
          },
        });
        return {
          draft: this.planDraftSnapshot(updatedDraft),
          version: {
            ...this.planVersionSnapshot(version),
            isCurrent: !isScheduled,
            state: isScheduled ? "SCHEDULED" : "CURRENT",
          },
          impact: preview.impact,
          message: isScheduled
            ? `Plan version v${version.version} scheduled for new subscriptions only.`
            : `Plan version v${version.version} published for new subscriptions only.`,
        };
      },
    );
  }

  async createPlanVersion(
    _actor: PlatformActor,
    _planId: string,
    _dto: CreateSubscriptionPlanVersionDto,
  ) {
    throw new ConflictException(
      "Direct plan-version publication is disabled. Create, review, approve, and publish a commercial draft instead.",
    );
  }

  async transitionPlan(
    actor: PlatformActor,
    planId: string,
    dto: TransitionSubscriptionPlanDto,
    idempotencyKey?: string,
  ) {
    const action =
      dto.action === SubscriptionPlanTransitionAction.RETIRE
        ? "SUBSCRIPTION_PLAN_RETIRED"
        : "SUBSCRIPTION_PLAN_REACTIVATED";
    return this.executeCommercialCommand(
      actor,
      idempotencyKey,
      action,
      planId,
      null,
      null,
      dto,
      async (tx) => {
        const plan = await tx.subscriptionPlan.findUnique({
          where: { id: planId },
          include: { versions: true },
        });
        if (!plan) {
          throw new NotFoundException("Subscription plan not found.");
        }

        const beforeState = this.planIdentitySnapshot(plan);

        if (dto.action === SubscriptionPlanTransitionAction.RETIRE) {
          if (plan.status === SubscriptionPlanStatus.RETIRED) {
            throw new ConflictException("Subscription plan is already retired.");
          }
          this.requireConfirmation(dto.confirmation, `RETIRE ${plan.code}`);
          const now = new Date();
          const updated = await tx.subscriptionPlan.update({
            where: { id: plan.id },
            data: { status: SubscriptionPlanStatus.RETIRED },
          });
          const retiredVersions = await tx.subscriptionPlanVersion.updateMany({
            where: { planId: plan.id, isActive: true },
            data: { isActive: false, retiredAt: now },
          });
          const discardedDrafts =
            await tx.subscriptionPlanVersionDraft.updateMany({
              where: {
                planId: plan.id,
                status: {
                  in: [
                    SubscriptionPlanDraftStatus.DRAFT,
                    SubscriptionPlanDraftStatus.IN_REVIEW,
                    SubscriptionPlanDraftStatus.APPROVED,
                  ],
                },
              },
              data: {
                status: SubscriptionPlanDraftStatus.DISCARDED,
                discardedByUserId: actor.userId,
                discardedAt: now,
                updatedByUserId: actor.userId,
                reviewReason: dto.reason.trim(),
                revision: { increment: 1 },
              },
            });
          await tx.platformAuditLog.create({
            data: {
              actorUserId: actor.userId,
              planId: plan.id,
              action,
              entityType: "SubscriptionPlan",
              entityId: plan.id,
              description: `Subscription plan ${plan.code} retired.`,
              beforeState,
              afterState: this.planIdentitySnapshot(updated),
              metadata: {
                actorRole: actor.role,
                reason: dto.reason.trim(),
                retiredVersionCount: retiredVersions.count,
                discardedOpenDraftCount: discardedDrafts.count,
                confirmationMatched: true,
              },
            },
          });
          return { plan: updated, message: "Subscription plan retired." };
        }

        if (plan.status === SubscriptionPlanStatus.ACTIVE) {
          throw new ConflictException("Subscription plan is already active.");
        }
        this.requireConfirmation(dto.confirmation, `REACTIVATE ${plan.code}`);
        const updated = await tx.subscriptionPlan.update({
          where: { id: plan.id },
          data: { status: SubscriptionPlanStatus.ACTIVE },
        });
        await tx.platformAuditLog.create({
          data: {
            actorUserId: actor.userId,
            planId: plan.id,
            action,
            entityType: "SubscriptionPlan",
            entityId: plan.id,
            description: `Subscription plan ${plan.code} reactivated.`,
            beforeState,
            afterState: this.planIdentitySnapshot(updated),
            metadata: {
              actorRole: actor.role,
              reason: dto.reason.trim(),
              versionsReactivated: 0,
              confirmationMatched: true,
            },
          },
        });
        return {
          plan: updated,
          message:
            "Subscription plan reactivated. Create and publish a reviewed draft before assigning it.",
        };
      },
    );
  }

  async retirePlanVersion(
    actor: PlatformActor,
    planId: string,
    versionId: string,
    dto: RetireSubscriptionPlanVersionDto,
    idempotencyKey?: string,
  ) {
    return this.executeCommercialCommand(
      actor,
      idempotencyKey,
      "SUBSCRIPTION_PLAN_VERSION_RETIRED",
      planId,
      null,
      versionId,
      dto,
      async (tx) => {
        const version = await tx.subscriptionPlanVersion.findUnique({
          where: { id: versionId },
          include: { plan: true },
        });
        if (!version || version.planId !== planId) {
          throw new NotFoundException("Subscription plan version not found.");
        }
        if (!version.isActive || version.retiredAt) {
          throw new ConflictException(
            "Subscription plan version is already retired.",
          );
        }
        this.requireConfirmation(
          dto.confirmation,
          `RETIRE ${version.plan.code} V${version.version}`,
        );

        const beforeState = this.planVersionSnapshot(version);
        const changed = await tx.subscriptionPlanVersion.updateMany({
          where: {
            id: version.id,
            planId,
            isActive: true,
            retiredAt: null,
          },
          data: { isActive: false, retiredAt: new Date() },
        });
        if (changed.count !== 1) {
          throw new ConflictException(
            "The plan version changed during retirement. Refresh and review its current state.",
          );
        }
        const updated = await tx.subscriptionPlanVersion.findUniqueOrThrow({
          where: { id: version.id },
          include: { plan: true },
        });
        await tx.platformAuditLog.create({
          data: {
            actorUserId: actor.userId,
            planId: version.planId,
            action: "SUBSCRIPTION_PLAN_VERSION_RETIRED",
            entityType: "SubscriptionPlanVersion",
            entityId: version.id,
            description: `${version.plan.code} version ${version.version} retired.`,
            beforeState,
            afterState: this.planVersionSnapshot(updated),
            metadata: {
              actorRole: actor.role,
              reason: dto.reason.trim(),
              confirmationMatched: true,
            },
          },
        });
        return {
          version: updated,
          message: `Plan version v${version.version} retired. No older version was reactivated.`,
        };
      },
    );
  }


  async listSubscriptions(query: AdminSubscriptionsQueryDto = {}) {
    const parsed = parsePagination(query, {
      defaultPage: 1,
      defaultPageSize: 25,
      maxPageSize: 100,
    });
    const search = String(query.search || "").trim();
    const where: Prisma.SubscriptionWhereInput = {
      ...(query.status ? { status: query.status } : {}),
      ...(search
        ? {
            OR: [
              { planName: { contains: search, mode: "insensitive" } },
              {
                business: {
                  OR: [
                    { name: { contains: search, mode: "insensitive" } },
                    { legalName: { contains: search, mode: "insensitive" } },
                    { panOrVat: { contains: search, mode: "insensitive" } },
                  ],
                },
              },
            ],
          }
        : {}),
    };

    const total = await this.prisma.subscription.count({ where });
    const resolved = resolvePaginationForTotal(parsed, total);
    const rows = await this.prisma.subscription.findMany({
      where,
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      skip: resolved.skip,
      take: resolved.pageSize,
      include: {
        business: {
          select: {
            id: true,
            name: true,
            legalName: true,
            lifecycleStatus: true,
          },
        },
        planVersion: {
          include: {
            plan: true,
          },
        },
      },
    });

    const items = await Promise.all(
      rows.map(async (subscription) => {
        const policy = await this.policy.resolveForBusiness(
          subscription.businessId,
        );
        return {
          ...subscription,
          unitPrice: Number(subscription.unitPrice),
          effectiveStatus: policy.effectiveStatus,
          usage: policy.usage,
          limits: policy.limits,
          business: subscription.business,
        };
      }),
    );

    return {
      items,
      pagination: buildPaginationMeta({
        page: resolved.page,
        pageSize: resolved.pageSize,
        total,
        itemCount: rows.length,
      }),
      filters: {
        search,
        status: query.status || null,
      },
    };
  }

  async getBusinessSubscription(businessId: string) {
    const business = await this.prisma.business.findUnique({
      where: { id: businessId },
      select: {
        id: true,
        name: true,
        legalName: true,
        lifecycleStatus: true,
      },
    });
    if (!business) {
      throw new NotFoundException("Client business not found.");
    }

    const [policy, plans, events, overrides] = await Promise.all([
      this.policy.resolveForBusiness(businessId),
      this.prisma.subscriptionPlan.findMany({
        where: { status: SubscriptionPlanStatus.ACTIVE },
        orderBy: { name: "asc" },
        include: {
          versions: {
            where: {
              effectiveAt: { lte: new Date() },
            },
            orderBy: [
              { effectiveAt: "desc" },
              { version: "desc" },
            ],
            take: 1,
          },
        },
      }),
      this.prisma.subscriptionEvent.findMany({
        where: { businessId },
        orderBy: [{ createdAt: "desc" }, { id: "desc" }],
        take: 100,
        include: {
          actor: {
            select: {
              id: true,
              name: true,
              email: true,
              role: true,
            },
          },
        },
      }),
      this.prisma.subscriptionOverride.findMany({
        where: { businessId },
        orderBy: [{ createdAt: "desc" }, { id: "desc" }],
        take: 100,
        include: {
          createdBy: {
            select: {
              name: true,
              email: true,
            },
          },
          revokedBy: {
            select: {
              name: true,
              email: true,
            },
          },
        },
      }),
    ]);

    return {
      business,
      current: policy.subscription
        ? this.subscriptionSnapshot(policy.subscription)
        : null,
      effectiveStatus: policy.effectiveStatus,
      accessAllowed: policy.accessAllowed,
      accessMessage: policy.accessMessage,
      usage: policy.usage,
      limits: policy.limits,
      moduleKeys: policy.moduleKeys,
      moduleCatalogue: getModuleGovernanceCatalogue(),
      activeOverrides: policy.activeOverrides,
      plans: plans
        .map((plan) => ({
          ...plan,
          versions: plan.versions.filter(
            (version) => version.isActive && !version.retiredAt,
          ),
        }))
        .filter((plan) => plan.versions.length > 0),
      events,
      overrides,
      confirmation: {
        examples: {
          ASSIGN: `ASSIGN ${business.name}`,
          START_TRIAL: `START_TRIAL ${business.name}`,
          ACTIVATE: `ACTIVATE ${business.name}`,
          RENEW: `RENEW ${business.name}`,
          EXTEND: `EXTEND ${business.name}`,
          CHANGE_PLAN: `CHANGE_PLAN ${business.name}`,
          ENTER_GRACE: `ENTER_GRACE ${business.name}`,
          SUSPEND: `SUSPEND ${business.name}`,
          CANCEL: `CANCEL ${business.name}`,
          EXPIRE: `EXPIRE ${business.name}`,
          OVERRIDE: `OVERRIDE ${business.name}`,
          REVOKE_OVERRIDE: `REVOKE OVERRIDE ${business.name}`,
        },
      },
    };
  }

  async transition(
    actor: PlatformActor,
    businessId: string,
    dto: TransitionSubscriptionDto,
    idempotencyKey?: string,
  ) {
    const requestKey = this.requireIdempotencyKey(idempotencyKey);
    const requestFingerprint = this.requestFingerprint({
      operation: "TRANSITION",
      businessId,
      action: dto.action,
      expectedVersion: dto.expectedVersion,
      planVersionId: dto.planVersionId || null,
      startsAt: dto.startsAt || null,
      endsAt: dto.endsAt || null,
      extensionDays: dto.extensionDays ?? null,
      graceEndsAt: dto.graceEndsAt || null,
      reason: dto.reason.trim(),
      confirmation: dto.confirmation.trim(),
    });
    const replay = await this.prisma.subscriptionEvent.findUnique({
      where: { idempotencyKey: requestKey },
      include: { subscription: true },
    });
    if (replay) {
      this.assertIdempotentReplay(
        replay,
        businessId,
        dto.action as unknown as SubscriptionEventAction,
        requestFingerprint,
      );
      return {
        event: replay,
        subscription: this.subscriptionSnapshot(replay.subscription),
        idempotentReplay: true,
        policy: await this.policy.resolveForBusiness(businessId),
      };
    }

    const result = await this.prisma.$transaction(
      async (tx) => {
        const business = await tx.business.findUnique({
          where: { id: businessId },
          select: {
            id: true,
            name: true,
            lifecycleStatus: true,
          },
        });
        if (!business) {
          throw new NotFoundException("Client business not found.");
        }

        this.requireConfirmation(
          dto.confirmation,
          `${dto.action} ${business.name}`,
        );

        const current = await tx.subscription.findFirst({
          where: { businessId },
          orderBy: [{ createdAt: "desc" }, { id: "desc" }],
          include: {
            planVersion: {
              include: { plan: true },
            },
          },
        });

        const currentVersion = current?.version || 0;
        if (currentVersion !== dto.expectedVersion) {
          throw new ConflictException(
            "Subscription version changed. Refresh before retrying.",
          );
        }

        this.assertTransitionAllowed(current?.status ?? null, dto.action);

        const planVersion = await this.resolvePlanVersion(
          tx,
          dto.planVersionId,
          dto.action,
        );
        if (planVersion) {
          await this.assertPlanCapacity(tx, businessId, planVersion);
        }

        const beforeState = current
          ? this.subscriptionSnapshot(current)
          : null;

        const subscription = await this.applyTransition(
          tx,
          actor,
          business,
          current,
          planVersion,
          dto,
        );
        const afterState = this.subscriptionSnapshot(subscription);
        const action = dto.action as unknown as SubscriptionEventAction;

        const event = await tx.subscriptionEvent.create({
          data: {
            subscriptionId: subscription.id,
            businessId,
            actorUserId: actor.userId,
            action,
            versionBefore: currentVersion,
            versionAfter: subscription.version,
            reason: dto.reason.trim(),
            idempotencyKey: requestKey,
            requestFingerprint,
            beforeState: beforeState
              ? (beforeState as Prisma.InputJsonValue)
              : Prisma.JsonNull,
            afterState: afterState as Prisma.InputJsonValue,
          },
        });

        await tx.platformAuditLog.create({
          data: {
            actorUserId: actor.userId,
            targetBusinessId: businessId,
            action: `CLIENT_SUBSCRIPTION_${dto.action}`,
            entityType: "Subscription",
            entityId: subscription.id,
            description: dto.reason.trim(),
            beforeState: beforeState
              ? (beforeState as Prisma.InputJsonValue)
              : Prisma.JsonNull,
            afterState: afterState as Prisma.InputJsonValue,
            metadata: {
              actorRole: actor.role,
              idempotencyKeyFingerprint: this.fingerprint(requestKey),
              rawIdempotencyKeyPersistedInAudit: false,
              extensionDays:
                dto.action === SubscriptionTransitionAction.EXTEND
                  ? dto.extensionDays ?? null
                  : null,
            },
          },
        });

        await this.policy.synchronizeModuleSettings(
          businessId,
          {
            userId: actor.userId,
            email: actor.email,
          },
          tx,
        );

        return { subscription, event };
      },
      {
        isolationLevel: Prisma.TransactionIsolationLevel.Serializable,
        timeout: 20_000,
      },
    );

    return {
      subscription: this.subscriptionSnapshot(result.subscription),
      event: result.event,
      idempotentReplay: false,
      policy: await this.policy.resolveForBusiness(businessId),
    };
  }

  async createOverride(
    actor: PlatformActor,
    businessId: string,
    dto: CreateSubscriptionOverrideDto,
    idempotencyKey?: string,
  ) {
    const requestKey = this.requireIdempotencyKey(idempotencyKey);
    const requestFingerprint = this.requestFingerprint({
      operation: "OVERRIDE_ADD",
      businessId,
      expectedVersion: dto.expectedVersion,
      kind: dto.kind,
      limitType: dto.limitType || null,
      limitValue: dto.limitValue ?? null,
      moduleKey: dto.moduleKey || null,
      moduleEnabled: dto.moduleEnabled ?? null,
      startsAt: dto.startsAt || null,
      endsAt: dto.endsAt,
      reason: dto.reason.trim(),
      confirmation: dto.confirmation.trim(),
    });
    const replay = await this.prisma.subscriptionEvent.findUnique({
      where: { idempotencyKey: requestKey },
    });
    if (replay) {
      this.assertIdempotentReplay(
        replay,
        businessId,
        SubscriptionEventAction.OVERRIDE_ADD,
        requestFingerprint,
      );
      return {
        event: replay,
        idempotentReplay: true,
        policy: await this.policy.resolveForBusiness(businessId),
      };
    }

    const result = await this.prisma.$transaction(
      async (tx) => {
        const business = await tx.business.findUnique({
          where: { id: businessId },
          select: { id: true, name: true },
        });
        if (!business) {
          throw new NotFoundException("Client business not found.");
        }
        this.requireConfirmation(
          dto.confirmation,
          `OVERRIDE ${business.name}`,
        );

        const subscription = await tx.subscription.findFirst({
          where: { businessId },
          orderBy: [{ createdAt: "desc" }, { id: "desc" }],
        });
        if (!subscription) {
          throw new ConflictException(
            "A subscription is required before creating an override.",
          );
        }
        if (subscription.version !== dto.expectedVersion) {
          throw new ConflictException(
            "Subscription version changed. Refresh before retrying.",
          );
        }

        this.validateOverride(dto);
        const startsAt = dto.startsAt ? new Date(dto.startsAt) : new Date();
        const endsAt = new Date(dto.endsAt);
        if (endsAt.getTime() <= startsAt.getTime()) {
          throw new BadRequestException(
            "Override end time must be after its start time.",
          );
        }

        const updated = await tx.subscription.updateMany({
          where: {
            id: subscription.id,
            version: dto.expectedVersion,
          },
          data: {
            version: { increment: 1 },
            changeReason: dto.reason.trim(),
          },
        });
        if (updated.count !== 1) {
          throw new ConflictException(
            "Subscription version changed. Refresh before retrying.",
          );
        }

        const override = await tx.subscriptionOverride.create({
          data: {
            subscriptionId: subscription.id,
            businessId,
            kind: dto.kind,
            limitType:
              dto.kind === SubscriptionOverrideKind.LIMIT
                ? dto.limitType
                : null,
            limitValue:
              dto.kind === SubscriptionOverrideKind.LIMIT
                ? dto.limitValue
                : null,
            moduleKey:
              dto.kind === SubscriptionOverrideKind.MODULE
                ? dto.moduleKey
                : null,
            moduleEnabled:
              dto.kind === SubscriptionOverrideKind.MODULE
                ? dto.moduleEnabled
                : null,
            startsAt,
            endsAt,
            reason: dto.reason.trim(),
            createdByUserId: actor.userId,
          },
        });

        const refreshed = await tx.subscription.findUniqueOrThrow({
          where: { id: subscription.id },
        });
        const beforeState = this.subscriptionSnapshot(subscription);
        const afterState = {
          subscription: this.subscriptionSnapshot(refreshed),
          override,
        };

        const event = await tx.subscriptionEvent.create({
          data: {
            subscriptionId: subscription.id,
            businessId,
            actorUserId: actor.userId,
            action: SubscriptionEventAction.OVERRIDE_ADD,
            versionBefore: subscription.version,
            versionAfter: refreshed.version,
            reason: dto.reason.trim(),
            idempotencyKey: requestKey,
            requestFingerprint,
            beforeState: beforeState as Prisma.InputJsonValue,
            afterState: afterState as unknown as Prisma.InputJsonValue,
          },
        });

        await tx.platformAuditLog.create({
          data: {
            actorUserId: actor.userId,
            targetBusinessId: businessId,
            action: "CLIENT_SUBSCRIPTION_OVERRIDE_ADDED",
            entityType: "SubscriptionOverride",
            entityId: override.id,
            description: dto.reason.trim(),
            beforeState: beforeState as Prisma.InputJsonValue,
            afterState: afterState as unknown as Prisma.InputJsonValue,
            metadata: {
              actorRole: actor.role,
              idempotencyKeyFingerprint: this.fingerprint(requestKey),
              temporary: true,
              expiresAt: endsAt.toISOString(),
            },
          },
        });

        // Permanent client-level release evidence, written only by the
        // existing authenticated Super Admin subscription command. The
        // subscription policy requires this record in addition to a live
        // override; older dormant grants cannot activate by catalogue change.
        if (dto.kind === SubscriptionOverrideKind.MODULE &&
            dto.moduleKey && isGovernedHospitalityModule(dto.moduleKey)) {
          await tx.platformAuditLog.create({
            data: {
              actorUserId: actor.userId,
              targetBusinessId: businessId,
              action: dto.moduleEnabled
                ? "HOSPITALITY_MODULE_ACTIVATED"
                : "HOSPITALITY_MODULE_REVOKED",
              entityType: "HospitalityModuleEntitlement",
              entityId: dto.moduleKey,
              description: dto.reason.trim(),
              beforeState: { source: "EXPLICIT_SUPER_ADMIN_OVERRIDE_REQUIRED" },
              afterState: {
                subscriptionId: subscription.id,
                overrideId: override.id,
                moduleKey: dto.moduleKey,
                enabled: dto.moduleEnabled === true,
                expiresAt: endsAt.toISOString(),
              },
              metadata: {
                actorRole: actor.role,
                governed: true,
                idempotencyKeyFingerprint: this.fingerprint(requestKey),
              },
            },
          });
        }

        await this.policy.synchronizeModuleSettings(
          businessId,
          {
            userId: actor.userId,
            email: actor.email,
          },
          tx,
        );

        return { override, event };
      },
      {
        isolationLevel: Prisma.TransactionIsolationLevel.Serializable,
        timeout: 20_000,
      },
    );

    return {
      ...result,
      idempotentReplay: false,
      policy: await this.policy.resolveForBusiness(businessId),
    };
  }

  async revokeOverride(
    actor: PlatformActor,
    businessId: string,
    overrideId: string,
    dto: RevokeSubscriptionOverrideDto,
    idempotencyKey?: string,
  ) {
    const requestKey = this.requireIdempotencyKey(idempotencyKey);
    const requestFingerprint = this.requestFingerprint({
      operation: "OVERRIDE_REVOKE",
      businessId,
      overrideId,
      expectedVersion: dto.expectedVersion,
      reason: dto.reason.trim(),
      confirmation: dto.confirmation.trim(),
    });
    const replay = await this.prisma.subscriptionEvent.findUnique({
      where: { idempotencyKey: requestKey },
    });
    if (replay) {
      this.assertIdempotentReplay(
        replay,
        businessId,
        SubscriptionEventAction.OVERRIDE_REVOKE,
        requestFingerprint,
      );
      return {
        event: replay,
        idempotentReplay: true,
        policy: await this.policy.resolveForBusiness(businessId),
      };
    }

    const result = await this.prisma.$transaction(
      async (tx) => {
        const business = await tx.business.findUnique({
          where: { id: businessId },
          select: { id: true, name: true },
        });
        if (!business) {
          throw new NotFoundException("Client business not found.");
        }
        this.requireConfirmation(
          dto.confirmation,
          `REVOKE OVERRIDE ${business.name}`,
        );

        const override = await tx.subscriptionOverride.findFirst({
          where: {
            id: overrideId,
            businessId,
          },
          include: { subscription: true },
        });
        if (!override) {
          throw new NotFoundException("Subscription override not found.");
        }
        if (override.revokedAt) {
          throw new ConflictException("Subscription override is already revoked.");
        }
        if (override.subscription.version !== dto.expectedVersion) {
          throw new ConflictException(
            "Subscription version changed. Refresh before retrying.",
          );
        }

        const updated = await tx.subscription.updateMany({
          where: {
            id: override.subscriptionId,
            version: dto.expectedVersion,
          },
          data: {
            version: { increment: 1 },
            changeReason: dto.reason.trim(),
          },
        });
        if (updated.count !== 1) {
          throw new ConflictException(
            "Subscription version changed. Refresh before retrying.",
          );
        }

        const revoked = await tx.subscriptionOverride.update({
          where: { id: override.id },
          data: {
            revokedAt: new Date(),
            revokedByUserId: actor.userId,
            revokeReason: dto.reason.trim(),
          },
        });
        const subscription = await tx.subscription.findUniqueOrThrow({
          where: { id: override.subscriptionId },
        });
        const beforeState = {
          subscription: this.subscriptionSnapshot(override.subscription),
          override,
        };
        const afterState = {
          subscription: this.subscriptionSnapshot(subscription),
          override: revoked,
        };

        const event = await tx.subscriptionEvent.create({
          data: {
            subscriptionId: subscription.id,
            businessId,
            actorUserId: actor.userId,
            action: SubscriptionEventAction.OVERRIDE_REVOKE,
            versionBefore: override.subscription.version,
            versionAfter: subscription.version,
            reason: dto.reason.trim(),
            idempotencyKey: requestKey,
            requestFingerprint,
            beforeState: beforeState as unknown as Prisma.InputJsonValue,
            afterState: afterState as unknown as Prisma.InputJsonValue,
          },
        });

        await tx.platformAuditLog.create({
          data: {
            actorUserId: actor.userId,
            targetBusinessId: businessId,
            action: "CLIENT_SUBSCRIPTION_OVERRIDE_REVOKED",
            entityType: "SubscriptionOverride",
            entityId: revoked.id,
            description: dto.reason.trim(),
            beforeState: beforeState as unknown as Prisma.InputJsonValue,
            afterState: afterState as unknown as Prisma.InputJsonValue,
            metadata: {
              actorRole: actor.role,
              idempotencyKeyFingerprint: this.fingerprint(requestKey),
            },
          },
        });

        if (override.kind === SubscriptionOverrideKind.MODULE &&
            override.moduleKey && isGovernedHospitalityModule(override.moduleKey)) {
          await tx.platformAuditLog.create({
            data: {
              actorUserId: actor.userId,
              targetBusinessId: businessId,
              action: "HOSPITALITY_MODULE_REVOKED",
              entityType: "HospitalityModuleEntitlement",
              entityId: override.moduleKey,
              description: dto.reason.trim(),
              beforeState: {
                subscriptionId: subscription.id,
                overrideId: override.id,
                enabled: override.moduleEnabled === true,
              },
              afterState: {
                subscriptionId: subscription.id,
                overrideId: revoked.id,
                enabled: false,
              },
              metadata: { actorRole: actor.role, governed: true },
            },
          });
        }

        await this.policy.synchronizeModuleSettings(
          businessId,
          {
            userId: actor.userId,
            email: actor.email,
          },
          tx,
        );

        return { override: revoked, event };
      },
      {
        isolationLevel: Prisma.TransactionIsolationLevel.Serializable,
        timeout: 20_000,
      },
    );

    return {
      ...result,
      idempotentReplay: false,
      policy: await this.policy.resolveForBusiness(businessId),
    };
  }

  private async requirePlan(planId: string) {
    const plan = await this.prisma.subscriptionPlan.findUnique({
      where: { id: planId },
    });
    if (!plan) {
      throw new NotFoundException("Subscription plan not found.");
    }
    return plan;
  }

  private async requirePlanDraft(
    client: any,
    planId: string,
    draftId: string,
  ) {
    const draft = await client.subscriptionPlanVersionDraft.findUnique({
      where: { id: draftId },
      include: {
        plan: true,
        baseVersion: true,
        publishedVersion: true,
      },
    });
    if (!draft || draft.planId !== planId) {
      throw new NotFoundException("Subscription plan draft not found.");
    }
    return draft;
  }

  private assertDraftRevision(actual: number, expected: number) {
    if (actual !== expected) {
      throw new ConflictException(
        `Draft revision ${actual} is newer than revision ${expected}. Refresh and review the latest draft before continuing.`,
      );
    }
  }

  private validateDraftCommercialTerms(dto: {
    moduleKeys: PlatformModuleKey[];
    proposedEffectiveAt: string;
    publicationScope: SubscriptionPublicationScope;
  }) {
    if (!dto.moduleKeys.length) {
      throw new BadRequestException(
        "At least one module entitlement is required.",
      );
    }
    const unavailableModules = dto.moduleKeys.filter(
      (moduleKey) => !isPlanSelectableModule(moduleKey),
    );
    if (unavailableModules.length > 0) {
      throw new BadRequestException(
        `Plan versions cannot include unavailable or platform-baseline modules: ${unavailableModules
          .map((moduleKey) => getModuleDisplayName(moduleKey))
          .join(", ")}.`,
      );
    }
    const dependencyResolution =
      resolveModuleEntitlementDependencies(dto.moduleKeys);

    if (dependencyResolution.suppressedByDependency.length > 0) {
      throw new BadRequestException({
        code: "MODULE_DEPENDENCY_REQUIRED",
        message:
          "Plan module dependencies must be complete before the commercial draft can be saved.",
        dependencies: dependencyResolution.suppressedByDependency.map(
          (suppressed) => ({
            moduleKey: suppressed.moduleKey,
            moduleLabel: getModuleDisplayName(suppressed.moduleKey),
            missingRequiredModuleKeys: suppressed.missingRequiredModuleKeys,
            missingRequiredModuleLabels:
              suppressed.missingRequiredModuleKeys.map((moduleKey) =>
                getModuleDisplayName(moduleKey),
              ),
          }),
        ),
      });
    }
    if (
      dto.publicationScope !==
      SubscriptionPublicationScope.NEW_SUBSCRIPTIONS_ONLY
    ) {
      throw new BadRequestException(
        "SA3A.2A supports publication for new subscriptions only.",
      );
    }
    const effectiveAt = new Date(dto.proposedEffectiveAt);
    if (Number.isNaN(effectiveAt.getTime())) {
      throw new BadRequestException("A valid effective date is required.");
    }
    const now = Date.now();
    const minimumEffectiveDate = now - 5 * 60 * 1_000;
    const maximumFutureDate = now + 730 * 24 * 60 * 60 * 1_000;
    if (effectiveAt.getTime() < minimumEffectiveDate) {
      throw new BadRequestException(
        "The effective date cannot be more than five minutes in the past.",
      );
    }
    if (effectiveAt.getTime() > maximumFutureDate) {
      throw new BadRequestException(
        "Plan versions may be scheduled at most 730 days in advance.",
      );
    }
  }

  private selectCurrentPlanVersion(versions: any[], now: Date) {
    const latestEffective = [...versions]
      .filter((version) => version.effectiveAt.getTime() <= now.getTime())
      .sort((left, right) => {
        const effectiveDifference =
          right.effectiveAt.getTime() - left.effectiveAt.getTime();
        return effectiveDifference || right.version - left.version;
      })[0];
    return latestEffective?.isActive && !latestEffective.retiredAt
      ? latestEffective
      : null;
  }

  private async buildPlanDraftPreview(client: any, draftInput: any) {
    const draft = draftInput.plan
      ? draftInput
      : await this.requirePlanDraft(
          client,
          draftInput.planId,
          draftInput.id,
        );
    const versions = await client.subscriptionPlanVersion.findMany({
      where: { planId: draft.planId },
      orderBy: [{ effectiveAt: "desc" }, { version: "desc" }],
    });
    const now = new Date();
    const currentVersion = this.selectCurrentPlanVersion(versions, now);
    const nextVersion = Math.max(0, ...versions.map((item: any) => item.version)) + 1;
    const blockers: string[] = [];

    if (draft.plan.status !== SubscriptionPlanStatus.ACTIVE) {
      blockers.push("The plan is retired and cannot publish a new version.");
    }
    if (
      [
        SubscriptionPlanDraftStatus.PUBLISHED,
        SubscriptionPlanDraftStatus.DISCARDED,
      ].includes(draft.status)
    ) {
      blockers.push("Published or discarded drafts cannot be published again.");
    }
    if (!draft.moduleKeys.length) {
      blockers.push("At least one module entitlement is required.");
    }
    const unavailableDraftModules = draft.moduleKeys.filter(
      (moduleKey: PlatformModuleKey) => !isPlanSelectableModule(moduleKey),
    );
    if (unavailableDraftModules.length > 0) {
      blockers.push(
        `Remove unavailable or platform-baseline modules before publishing: ${unavailableDraftModules
          .map((moduleKey: PlatformModuleKey) => getModuleDisplayName(moduleKey))
          .join(", ")}.`,
      );
    }
    const dependencyResolution =
      resolveModuleEntitlementDependencies(draft.moduleKeys);

    for (const suppressed of dependencyResolution.suppressedByDependency) {
      blockers.push(
        `${getModuleDisplayName(suppressed.moduleKey)} requires ${suppressed.missingRequiredModuleKeys
          .map((moduleKey) => getModuleDisplayName(moduleKey))
          .join(" + ")} before this plan can be published.`,
      );
    }
    if (
      draft.publicationScope !==
      SubscriptionPublicationScope.NEW_SUBSCRIPTIONS_ONLY
    ) {
      blockers.push("Only new-subscription publication is supported in this phase.");
    }
    const minimumEffectiveDate = now.getTime() - 5 * 60 * 1_000;
    const maximumFutureDate =
      now.getTime() + 730 * 24 * 60 * 60 * 1_000;
    if (draft.proposedEffectiveAt.getTime() < minimumEffectiveDate) {
      blockers.push(
        "The effective date is more than five minutes in the past. Return the draft to editing and choose a current or future time.",
      );
    }
    if (draft.proposedEffectiveAt.getTime() > maximumFutureDate) {
      blockers.push("The effective date is more than 730 days in the future.");
    }
    const latestEffective = [...versions]
      .filter((version: any) => version.effectiveAt.getTime() <= now.getTime())
      .sort((left: any, right: any) => {
        const effectiveDifference =
          right.effectiveAt.getTime() - left.effectiveAt.getTime();
        return effectiveDifference || right.version - left.version;
      })[0];
    if (
      latestEffective &&
      draft.proposedEffectiveAt.getTime() < latestEffective.effectiveAt.getTime()
    ) {
      blockers.push(
        `The effective date must not be earlier than the latest effective version v${latestEffective.version}. Choose a later time so the new version cannot be hidden behind historical catalogue state.`,
      );
    }

    const isScheduled =
      draft.proposedEffectiveAt.getTime() > now.getTime();
    const existingScheduled = versions.find(
      (version: any) =>
        version.isActive &&
        !version.retiredAt &&
        version.effectiveAt.getTime() > now.getTime(),
    );
    if (existingScheduled) {
      blockers.push(
        `${draft.plan.code} already has scheduled version v${existingScheduled.version}. Retire it before publishing any other version, including an immediate version, so the scheduled version cannot later roll back newer terms.`,
      );
    }

    const comparison = this.buildPlanDraftComparison(
      draft.baseVersion ?? currentVersion,
      draft,
    );
    if (
      (draft.baseVersion ?? currentVersion) &&
      comparison.commercialChangedFieldCount === 0
    ) {
      blockers.push(
        "No commercial term changed from the base version. Do not publish a duplicate version solely to change its effective timestamp.",
      );
    }
    const impact = await this.buildPlanDraftImpact(client, draft);

    return {
      draft: this.planDraftSnapshot(draft),
      currentVersion: currentVersion
        ? this.planVersionSnapshot({ ...currentVersion, plan: draft.plan })
        : null,
      nextVersion,
      expectedConfirmation: `PUBLISH ${draft.plan.code} V${nextVersion}`,
      publicationScope: draft.publicationScope,
      existingSubscriptionsWillChange: false,
      comparison,
      impact,
      blockers,
      canPublish:
        draft.status === SubscriptionPlanDraftStatus.APPROVED &&
        blockers.length === 0,
      generatedAt: now.toISOString(),
    };
  }

  private buildPlanDraftComparison(baseVersion: any, draft: any) {
    type ChangeDirection =
      | "ADDED"
      | "REMOVED"
      | "INCREASED"
      | "DECREASED"
      | "CHANGED";
    const changes: Array<{
      field: string;
      before: unknown;
      after: unknown;
      direction: ChangeDirection;
    }> = [];

    const addChange = (
      field: string,
      before: unknown,
      after: unknown,
      explicitDirection?: ChangeDirection,
    ) => {
      if (JSON.stringify(before) === JSON.stringify(after)) return;
      let direction: ChangeDirection = explicitDirection ?? "CHANGED";
      if (!explicitDirection) {
        if (before === null || before === undefined) direction = "ADDED";
        else if (after === null || after === undefined) direction = "REMOVED";
        else if (typeof before === "number" && typeof after === "number") {
          direction = after > before ? "INCREASED" : "DECREASED";
        }
      }
      changes.push({ field, before, after, direction });
    };

    const addLimitChange = (
      field: string,
      before: number | null | undefined,
      after: number | null,
    ) => {
      if (before === after) return;
      if (before === null && after !== null) {
        addChange(field, before, after, "DECREASED");
        return;
      }
      if ((before === undefined || before !== null) && after === null) {
        addChange(field, before ?? null, after, "INCREASED");
        return;
      }
      addChange(field, before ?? null, after);
    };

    addChange(
      "billingInterval",
      baseVersion?.billingInterval ?? null,
      draft.billingInterval,
    );
    addChange(
      "price",
      baseVersion ? Number(baseVersion.price) : null,
      Number(draft.price),
    );
    addChange("currency", baseVersion?.currency ?? null, draft.currency);
    addChange("trialDays", baseVersion?.trialDays ?? null, draft.trialDays);
    addLimitChange("maxOutlets", baseVersion?.maxOutlets, draft.maxOutlets);
    addLimitChange(
      "maxTerminals",
      baseVersion?.maxTerminals,
      draft.maxTerminals,
    );
    addLimitChange("maxUsers", baseVersion?.maxUsers, draft.maxUsers);

    const baseModules = new Set<string>(baseVersion?.moduleKeys ?? []);
    const draftModules = new Set<string>(draft.moduleKeys ?? []);
    const modulesAdded = [...draftModules].filter(
      (item) => !baseModules.has(item),
    );
    const modulesRemoved = [...baseModules].filter(
      (item) => !draftModules.has(item),
    );
    if (modulesAdded.length || modulesRemoved.length) {
      const direction: ChangeDirection =
        modulesAdded.length && modulesRemoved.length
          ? "CHANGED"
          : modulesRemoved.length
            ? "REMOVED"
            : "ADDED";
      changes.push({
        field: "moduleKeys",
        before: [...baseModules].sort(),
        after: [...draftModules].sort(),
        direction,
      });
    }

    const commercialChangedFieldCount = changes.length;
    addChange(
      "effectiveAt",
      baseVersion?.effectiveAt?.toISOString?.() ?? null,
      draft.proposedEffectiveAt.toISOString(),
    );

    return {
      baseVersion: baseVersion?.version ?? null,
      changes,
      changedFieldCount: changes.length,
      commercialChangedFieldCount,
      modulesAdded,
      modulesRemoved,
    };
  }


  private async buildPlanDraftImpact(client: any, draft: any) {
    const versions = await client.subscriptionPlanVersion.findMany({
      where: { planId: draft.planId },
      select: { id: true },
    });
    const versionIds = versions.map((version: any) => version.id);
    const subscriptions = versionIds.length
      ? await client.subscription.findMany({
          where: {
            planVersionId: { in: versionIds },
            status: {
              in: [
                SubscriptionStatus.TRIAL,
                SubscriptionStatus.ACTIVE,
                SubscriptionStatus.GRACE,
                SubscriptionStatus.SUSPENDED,
              ],
            },
          },
          orderBy: { createdAt: "desc" },
          select: {
            id: true,
            businessId: true,
            planVersionId: true,
            status: true,
            business: { select: { name: true } },
          },
        })
      : [];

    const latestByBusiness = new Map<string, any>();
    for (const subscription of subscriptions) {
      if (!latestByBusiness.has(subscription.businessId)) {
        latestByBusiness.set(subscription.businessId, subscription);
      }
    }
    const activeSubscriptions = [...latestByBusiness.values()];
    const businessIds = activeSubscriptions.map((item) => item.businessId);
    const countMap = (rows: any[]) =>
      new Map(rows.map((row) => [row.businessId, row._count._all]));
    const [outletRows, terminalRows, userRows] = businessIds.length
      ? await Promise.all([
          client.outlet.groupBy({
            by: ["businessId"],
            where: { businessId: { in: businessIds }, status: { not: "ARCHIVED" } },
            _count: { _all: true },
          }),
          client.terminal.groupBy({
            by: ["businessId"],
            where: { businessId: { in: businessIds }, status: { not: "ARCHIVED" } },
            _count: { _all: true },
          }),
          client.user.groupBy({
            by: ["businessId"],
            where: { businessId: { in: businessIds }, status: { not: "SUSPENDED" } },
            _count: { _all: true },
          }),
        ])
      : [[], [], []];
    const outlets = countMap(outletRows);
    const terminals = countMap(terminalRows);
    const users = countMap(userRows);
    const warnings = activeSubscriptions
      .map((subscription) => {
        const usage = {
          outlets: outlets.get(subscription.businessId) ?? 0,
          terminals: terminals.get(subscription.businessId) ?? 0,
          users: users.get(subscription.businessId) ?? 0,
        };
        const violations = [
          draft.maxOutlets !== null && usage.outlets > draft.maxOutlets
            ? `outlets ${usage.outlets}/${draft.maxOutlets}`
            : null,
          draft.maxTerminals !== null && usage.terminals > draft.maxTerminals
            ? `terminals ${usage.terminals}/${draft.maxTerminals}`
            : null,
          draft.maxUsers !== null && usage.users > draft.maxUsers
            ? `users ${usage.users}/${draft.maxUsers}`
            : null,
        ].filter(Boolean);
        return violations.length
          ? {
              businessId: subscription.businessId,
              businessName: subscription.business.name,
              subscriptionId: subscription.id,
              usage,
              violations,
            }
          : null;
      })
      .filter(Boolean);

    const baseVersionSubscriptions = draft.baseVersionId
      ? activeSubscriptions.filter(
          (item) => item.planVersionId === draft.baseVersionId,
        ).length
      : 0;
    return {
      summary: {
        activeBusinessesUsingPlan: activeSubscriptions.length,
        activeBusinessesUsingBaseVersion: baseVersionSubscriptions,
        businessesOverProposedLimits: warnings.length,
        existingSubscriptionsMigratedByPublication: 0,
      },
      warningSamples: warnings.slice(0, 25),
      warningSampleTruncated: warnings.length > 25,
      note:
        "Publication applies to new subscriptions only. Existing subscriptions retain their stored commercial snapshots until a separate migration is explicitly approved.",
    };
  }

  private async transitionPlanDraft(
    actor: PlatformActor,
    planId: string,
    draftId: string,
    idempotencyKey: string | undefined,
    action: string,
    dto: { expectedRevision: number },
    fromStatus: SubscriptionPlanDraftStatus,
    toStatus: SubscriptionPlanDraftStatus,
    extraData: (
      draft: any,
      tx: TransactionClient,
    ) => Promise<Record<string, unknown>> | Record<string, unknown>,
  ) {
    return this.executeCommercialCommand(
      actor,
      idempotencyKey,
      action,
      planId,
      draftId,
      null,
      dto,
      async (tx) => {
        const draft = await this.requirePlanDraft(tx, planId, draftId);
        if (draft.status !== fromStatus) {
          throw new ConflictException(
            `Draft status must be ${fromStatus} before this action.`,
          );
        }
        this.assertDraftRevision(draft.revision, dto.expectedRevision);
        const beforeState = this.planDraftSnapshot(draft);
        const data = await extraData(draft, tx);
        const changed = await tx.subscriptionPlanVersionDraft.updateMany({
          where: {
            id: draft.id,
            planId,
            status: fromStatus,
            revision: dto.expectedRevision,
          },
          data: {
            ...data,
            status: toStatus,
            updatedByUserId: actor.userId,
            revision: { increment: 1 },
          },
        });
        if (changed.count !== 1) {
          throw new ConflictException(
            "The draft changed during this workflow action. Refresh and review the latest revision.",
          );
        }
        const updated = await this.requirePlanDraft(tx, planId, draftId);
        await this.auditDraftTransition(
          tx,
          actor,
          draft,
          updated,
          action,
          String(
            (data as any).reviewReason ??
              (data as any).approvalReason ??
              "Draft workflow transition.",
          ),
          beforeState,
        );
        return {
          draft: this.planDraftSnapshot(updated),
          message: `Draft moved to ${toStatus}.`,
        };
      },
    );
  }


  private async auditDraftTransition(
    tx: TransactionClient,
    actor: PlatformActor,
    before: any,
    after: any,
    action: string,
    reason: string,
    beforeState = this.planDraftSnapshot(before),
  ) {
    await tx.platformAuditLog.create({
      data: {
        actorUserId: actor.userId,
        planId: before.planId,
        action,
        entityType: "SubscriptionPlanVersionDraft",
        entityId: before.id,
        description: `${before.plan.code} draft moved from ${before.status} to ${after.status}.`,
        beforeState,
        afterState: this.planDraftSnapshot(after),
        metadata: {
          actorRole: actor.role,
          reason,
          previousRevision: before.revision,
          newRevision: after.revision,
          sameActorApproval:
            action === "SUBSCRIPTION_PLAN_DRAFT_APPROVED" &&
            before.createdByUserId === actor.userId,
        },
      },
    });
  }

  private async executeCommercialCommand<T>(
    actor: PlatformActor,
    idempotencyKey: string | undefined,
    action: string,
    planId: string | null,
    draftId: string | null,
    versionId: string | null,
    payload: unknown,
    operation: (tx: TransactionClient) => Promise<T>,
  ): Promise<T> {
    const key = this.requireIdempotencyKey(idempotencyKey);
    const fingerprint = this.requestFingerprint({
      actorUserId: actor.userId,
      action,
      planId,
      draftId,
      versionId,
      payload,
    });
    const replay = await this.prisma.commercialCommandReceipt.findUnique({
      where: { idempotencyKey: key },
    });
    if (replay) {
      return this.assertCommercialCommandReplay<T>(replay, fingerprint);
    }

    try {
      return await this.prisma.$transaction(
        async (tx) => {
          const insideReplay = await tx.commercialCommandReceipt.findUnique({
            where: { idempotencyKey: key },
          });
          if (insideReplay) {
            return this.assertCommercialCommandReplay<T>(
              insideReplay,
              fingerprint,
            );
          }
          const response = await operation(tx);
          const safeResponse = this.toJson(response) as T;
          await tx.commercialCommandReceipt.create({
            data: {
              idempotencyKey: key,
              requestFingerprint: fingerprint,
              action,
              actorUserId: actor.userId,
              planId,
              draftId,
              versionId,
              response: safeResponse as Prisma.InputJsonValue,
            },
          });
          return safeResponse;
        },
        {
          isolationLevel: Prisma.TransactionIsolationLevel.Serializable,
          timeout: 20_000,
        },
      );
    } catch (error) {
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === "P2002"
      ) {
        const racedReplay =
          await this.prisma.commercialCommandReceipt.findUnique({
            where: { idempotencyKey: key },
          });
        if (racedReplay) {
          return this.assertCommercialCommandReplay<T>(
            racedReplay,
            fingerprint,
          );
        }
      }
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === "P2034"
      ) {
        throw new ConflictException(
          "Commercial state changed concurrently. Refresh, review the latest state, and submit the action again with a new idempotency key.",
        );
      }
      throw error;
    }
  }

  private assertCommercialCommandReplay<T>(
    receipt: { requestFingerprint: string; response: unknown },
    fingerprint: string,
  ) {
    if (receipt.requestFingerprint !== fingerprint) {
      throw new ConflictException(
        "This idempotency key was already used for a different commercial command.",
      );
    }
    return receipt.response as T;
  }

  private toJson(value: unknown) {
    return JSON.parse(JSON.stringify(value));
  }

  private planIdentitySnapshot(plan: any) {
    return {
      id: plan.id,
      code: plan.code,
      name: plan.name,
      description: plan.description,
      status: plan.status,
      identityRevision: plan.identityRevision,
      updatedAt: plan.updatedAt,
    };
  }

  private planDraftSnapshot(draft: any) {
    return {
      id: draft.id,
      planId: draft.planId,
      planCode: draft.plan?.code,
      planName: draft.plan?.name,
      baseVersionId: draft.baseVersionId,
      baseVersion: draft.baseVersion?.version ?? null,
      publishedVersionId: draft.publishedVersion?.id ?? null,
      publishedVersion: draft.publishedVersion?.version ?? null,
      revision: draft.revision,
      status: draft.status,
      billingInterval: draft.billingInterval,
      price: Number(draft.price),
      currency: draft.currency,
      trialDays: draft.trialDays,
      maxOutlets: draft.maxOutlets,
      maxTerminals: draft.maxTerminals,
      maxUsers: draft.maxUsers,
      moduleKeys: draft.moduleKeys,
      proposedEffectiveAt: draft.proposedEffectiveAt,
      publicationScope: draft.publicationScope,
      changeReason: draft.changeReason,
      reviewReason: draft.reviewReason,
      approvalReason: draft.approvalReason,
      createdByUserId: draft.createdByUserId,
      updatedByUserId: draft.updatedByUserId,
      submittedByUserId: draft.submittedByUserId,
      approvedByUserId: draft.approvedByUserId,
      discardedByUserId: draft.discardedByUserId,
      publishedByUserId: draft.publishedByUserId,
      submittedAt: draft.submittedAt,
      approvedAt: draft.approvedAt,
      discardedAt: draft.discardedAt,
      publishedAt: draft.publishedAt,
      createdAt: draft.createdAt,
      updatedAt: draft.updatedAt,
    };
  }

  private async applyTransition(
    tx: TransactionClient,
    actor: PlatformActor,
    business: {
      id: string;
      name: string;
    },
    current: any | null,
    planVersion: any | null,
    dto: TransitionSubscriptionDto,
  ) {
    const action = dto.action;
    const reason = dto.reason.trim();

    if (
      action === SubscriptionTransitionAction.ASSIGN ||
      action === SubscriptionTransitionAction.START_TRIAL
    ) {
      const currentAllowsReplacement =
        !current ||
        current.status === SubscriptionStatus.CANCELLED ||
        current.status === SubscriptionStatus.EXPIRED;

      if (!currentAllowsReplacement) {
        throw new ConflictException(
          "The client already has a current subscription.",
        );
      }
      if (!planVersion) {
        throw new BadRequestException("A plan version is required.");
      }

      const startsAt = dto.startsAt ? new Date(dto.startsAt) : new Date();
      const status =
        action === SubscriptionTransitionAction.START_TRIAL
          ? SubscriptionStatus.TRIAL
          : SubscriptionStatus.ACTIVE;
      const endsAt = this.resolveEndsAt(
        startsAt,
        dto.endsAt,
        planVersion,
        status,
      );

      return tx.subscription.create({
        data: {
          businessId: business.id,
          planVersionId: planVersion.id,
          planName: planVersion.plan.name,
          status,
          billingInterval: planVersion.billingInterval,
          currency: planVersion.currency,
          unitPrice: planVersion.price,
          maxOutlets: planVersion.maxOutlets,
          maxTerminals: planVersion.maxTerminals,
          maxUsers: planVersion.maxUsers,
          moduleKeys: planVersion.moduleKeys,
          startsAt,
          endsAt,
          version: 1,
          changeReason: reason,
          assignedByUserId: actor.userId,
        },
      });
    }

    if (!current) {
      throw new ConflictException(
        "The client does not have a subscription to update.",
      );
    }

    if (action === SubscriptionTransitionAction.RENEW) {
      if (!planVersion) {
        throw new BadRequestException(
          "An active plan version is required to renew this subscription.",
        );
      }
      const renewalStartsAt = new Date(
        Math.max(current.endsAt.getTime(), Date.now()),
      );
      const renewalEndsAt = this.resolveEndsAt(
        renewalStartsAt,
        dto.endsAt,
        planVersion,
        SubscriptionStatus.ACTIVE,
      );
      const update = await tx.subscription.updateMany({
        where: {
          id: current.id,
          version: dto.expectedVersion,
        },
        data: {
          planVersionId: planVersion.id,
          planName: planVersion.plan.name,
          status: SubscriptionStatus.ACTIVE,
          billingInterval: planVersion.billingInterval,
          currency: planVersion.currency,
          unitPrice: planVersion.price,
          maxOutlets: planVersion.maxOutlets,
          maxTerminals: planVersion.maxTerminals,
          maxUsers: planVersion.maxUsers,
          moduleKeys: planVersion.moduleKeys,
          endsAt: renewalEndsAt,
          graceEndsAt: null,
          cancelledAt: null,
          changeReason: reason,
          assignedByUserId: actor.userId,
          version: { increment: 1 },
        },
      });
      if (update.count !== 1) {
        throw new ConflictException(
          "Subscription version changed. Refresh before retrying.",
        );
      }
      return tx.subscription.findUniqueOrThrow({
        where: { id: current.id },
      });
    }

    if (action === SubscriptionTransitionAction.CHANGE_PLAN) {
      if (!planVersion) {
        throw new BadRequestException("A target plan version is required.");
      }
      const startsAt = dto.startsAt ? new Date(dto.startsAt) : new Date();
      if (startsAt.getTime() > Date.now() + 60_000) {
        throw new BadRequestException(
          "Future-dated plan changes are not supported in this phase.",
        );
      }
      await tx.subscription.update({
        where: { id: current.id },
        data: {
          status: SubscriptionStatus.CANCELLED,
          cancelledAt: new Date(),
          changeReason: `Replaced by plan change: ${reason}`,
          version: { increment: 1 },
        },
      });
      return tx.subscription.create({
        data: {
          businessId: business.id,
          planVersionId: planVersion.id,
          planName: planVersion.plan.name,
          status: SubscriptionStatus.ACTIVE,
          billingInterval: planVersion.billingInterval,
          currency: planVersion.currency,
          unitPrice: planVersion.price,
          maxOutlets: planVersion.maxOutlets,
          maxTerminals: planVersion.maxTerminals,
          maxUsers: planVersion.maxUsers,
          moduleKeys: planVersion.moduleKeys,
          startsAt,
          endsAt: this.resolveEndsAt(
            startsAt,
            dto.endsAt,
            planVersion,
            SubscriptionStatus.ACTIVE,
          ),
          version: 1,
          changeReason: reason,
          assignedByUserId: actor.userId,
        },
      });
    }

    const data: Prisma.SubscriptionUncheckedUpdateManyInput = {
      changeReason: reason,
      assignedByUserId: actor.userId,
      version: { increment: 1 },
    };

    if (action === SubscriptionTransitionAction.ACTIVATE) {
      data.status = SubscriptionStatus.ACTIVE;
      data.startsAt = dto.startsAt
        ? new Date(dto.startsAt)
        : current.startsAt;
      data.endsAt = dto.endsAt
        ? new Date(dto.endsAt)
        : current.endsAt;
      data.graceEndsAt = null;
      data.cancelledAt = null;
    } else if (action === SubscriptionTransitionAction.EXTEND) {
      if (dto.extensionDays && dto.endsAt) {
        throw new BadRequestException(
          "Choose either extension days or an explicit end date, not both.",
        );
      }
      if (!dto.extensionDays && !dto.endsAt) {
        throw new BadRequestException(
          "Extension days or a new subscription end date is required.",
        );
      }

      const now = Date.now();
      const entitlementBoundary = Math.max(
        current.endsAt.getTime(),
        current.graceEndsAt?.getTime() ?? 0,
        now,
      );
      const endsAt = dto.extensionDays
        ? new Date(
            entitlementBoundary + dto.extensionDays * 86_400_000,
          )
        : new Date(dto.endsAt!);

      if (endsAt.getTime() <= entitlementBoundary) {
        throw new BadRequestException(
          "The extended end date must be later than the current entitlement boundary.",
        );
      }

      data.endsAt = endsAt;
      data.graceEndsAt = null;
      if (
        current.status === SubscriptionStatus.GRACE ||
        current.status === SubscriptionStatus.EXPIRED
      ) {
        data.status = SubscriptionStatus.ACTIVE;
      }
    } else if (action === SubscriptionTransitionAction.ENTER_GRACE) {
      if (!dto.graceEndsAt) {
        throw new BadRequestException("A grace end date is required.");
      }
      const graceEndsAt = new Date(dto.graceEndsAt);
      if (graceEndsAt.getTime() <= Date.now()) {
        throw new BadRequestException(
          "Grace end date must be in the future.",
        );
      }
      data.status = SubscriptionStatus.GRACE;
      data.graceEndsAt = graceEndsAt;
    } else if (action === SubscriptionTransitionAction.SUSPEND) {
      data.status = SubscriptionStatus.SUSPENDED;
    } else if (action === SubscriptionTransitionAction.CANCEL) {
      data.status = SubscriptionStatus.CANCELLED;
      data.cancelledAt = new Date();
    } else if (action === SubscriptionTransitionAction.EXPIRE) {
      data.status = SubscriptionStatus.EXPIRED;
      data.endsAt = new Date();
    } else {
      throw new BadRequestException("Unsupported subscription action.");
    }

    const update = await tx.subscription.updateMany({
      where: {
        id: current.id,
        version: dto.expectedVersion,
      },
      data,
    });
    if (update.count !== 1) {
      throw new ConflictException(
        "Subscription version changed. Refresh before retrying.",
      );
    }

    return tx.subscription.findUniqueOrThrow({
      where: { id: current.id },
    });
  }

  private assertTransitionAllowed(
    status: SubscriptionStatus | null,
    action: SubscriptionTransitionAction,
  ) {
    if (
      action === SubscriptionTransitionAction.ASSIGN ||
      action === SubscriptionTransitionAction.START_TRIAL
    ) {
      if (
        status &&
        status !== SubscriptionStatus.CANCELLED &&
        status !== SubscriptionStatus.EXPIRED
      ) {
        throw new ConflictException(
          "A current subscription already exists for this client.",
        );
      }
      return;
    }

    if (!status) {
      throw new ConflictException(
        "A subscription must be assigned before this action.",
      );
    }

    const activeLike =
      status === SubscriptionStatus.ACTIVE ||
      status === SubscriptionStatus.TRIAL ||
      status === SubscriptionStatus.GRACE;

    if (action === SubscriptionTransitionAction.EXTEND) {
      if (!(activeLike || status === SubscriptionStatus.EXPIRED)) {
        throw new ConflictException(
          `${action} is not valid from ${status}.`,
        );
      }
      return;
    }

    if (
      action === SubscriptionTransitionAction.CHANGE_PLAN ||
      action === SubscriptionTransitionAction.SUSPEND
    ) {
      if (!activeLike) {
        throw new ConflictException(
          `${action} is not valid from ${status}.`,
        );
      }
      return;
    }

    if (
      action === SubscriptionTransitionAction.ENTER_GRACE &&
      !(
        activeLike ||
        status === SubscriptionStatus.EXPIRED
      )
    ) {
      throw new ConflictException(
        `ENTER_GRACE is not valid from ${status}.`,
      );
    }

    if (
      action === SubscriptionTransitionAction.CANCEL &&
      status === SubscriptionStatus.CANCELLED
    ) {
      throw new ConflictException("Subscription is already cancelled.");
    }

    if (
      action === SubscriptionTransitionAction.EXPIRE &&
      status === SubscriptionStatus.EXPIRED
    ) {
      throw new ConflictException("Subscription is already expired.");
    }
  }

  private async resolvePlanVersion(
    tx: TransactionClient,
    requestedId: string | undefined,
    action: SubscriptionTransitionAction,
  ) {
    const required =
      action === SubscriptionTransitionAction.ASSIGN ||
      action === SubscriptionTransitionAction.START_TRIAL ||
      action === SubscriptionTransitionAction.RENEW ||
      action === SubscriptionTransitionAction.CHANGE_PLAN;
    const id = requestedId;
    if (!id) {
      if (required) {
        throw new BadRequestException("An active plan version is required.");
      }
      return null;
    }

    const version = await tx.subscriptionPlanVersion.findUnique({
      where: { id },
      include: { plan: true },
    });
    if (
      !version ||
      !version.isActive ||
      version.retiredAt ||
      version.effectiveAt.getTime() > Date.now()
    ) {
      throw new NotFoundException("Active plan version not found.");
    }
    if (version.plan.status !== SubscriptionPlanStatus.ACTIVE) {
      throw new ConflictException("The selected plan is retired.");
    }

    const latestEffective = await tx.subscriptionPlanVersion.findFirst({
      where: {
        planId: version.planId,
        effectiveAt: { lte: new Date() },
      },
      orderBy: [
        { effectiveAt: "desc" },
        { version: "desc" },
      ],
    });
    const current =
      latestEffective?.isActive && !latestEffective.retiredAt
        ? latestEffective
        : null;
    if (!current || current.id !== version.id) {
      throw new ConflictException(
        "Only the current effective plan version can be assigned.",
      );
    }
    return version;
  }

  private async assertPlanCapacity(
    tx: TransactionClient,
    businessId: string,
    planVersion: {
      maxOutlets: number | null;
      maxTerminals: number | null;
      maxUsers: number | null;
    },
  ) {
    const [outlets, terminals, users] = await Promise.all([
      tx.outlet.count({
        where: { businessId, status: { not: "ARCHIVED" } },
      }),
      tx.terminal.count({
        where: { businessId, status: { not: "ARCHIVED" } },
      }),
      tx.user.count({
        where: { businessId, status: { not: "SUSPENDED" } },
      }),
    ]);

    const violations = [
      planVersion.maxOutlets !== null && outlets > planVersion.maxOutlets
        ? `outlets ${outlets}/${planVersion.maxOutlets}`
        : null,
      planVersion.maxTerminals !== null && terminals > planVersion.maxTerminals
        ? `terminals ${terminals}/${planVersion.maxTerminals}`
        : null,
      planVersion.maxUsers !== null && users > planVersion.maxUsers
        ? `users ${users}/${planVersion.maxUsers}`
        : null,
    ].filter(Boolean);

    if (violations.length) {
      throw new ConflictException(
        `Selected plan is below current usage: ${violations.join(", ")}.`,
      );
    }
  }

  private assertIdempotentReplay(
    replay: {
      businessId: string;
      action: SubscriptionEventAction;
      requestFingerprint: string;
    },
    businessId: string,
    action: SubscriptionEventAction,
    requestFingerprint: string,
  ) {
    if (
      replay.businessId !== businessId ||
      replay.action !== action ||
      replay.requestFingerprint !== requestFingerprint
    ) {
      throw new ConflictException(
        "Idempotency-Key was already used for a different request.",
      );
    }
  }

  private requestFingerprint(value: Record<string, unknown>) {
    return this.fingerprint(JSON.stringify(value));
  }

  private resolveEndsAt(
    startsAt: Date,
    suppliedEndsAt: string | undefined,
    planVersion: {
      billingInterval: PlanBillingInterval;
      trialDays: number;
    },
    status: SubscriptionStatus,
  ) {
    if (suppliedEndsAt) {
      const endsAt = new Date(suppliedEndsAt);
      if (endsAt.getTime() <= startsAt.getTime()) {
        throw new BadRequestException(
          "Subscription end date must be after the start date.",
        );
      }
      return endsAt;
    }

    const endsAt = new Date(startsAt);
    if (
      status === SubscriptionStatus.TRIAL &&
      planVersion.trialDays > 0
    ) {
      endsAt.setUTCDate(endsAt.getUTCDate() + planVersion.trialDays);
      return endsAt;
    }
    if (planVersion.billingInterval === PlanBillingInterval.MONTHLY) {
      endsAt.setUTCMonth(endsAt.getUTCMonth() + 1);
      return endsAt;
    }
    if (planVersion.billingInterval === PlanBillingInterval.YEARLY) {
      endsAt.setUTCFullYear(endsAt.getUTCFullYear() + 1);
      return endsAt;
    }

    throw new BadRequestException(
      "A custom plan requires an explicit subscription end date.",
    );
  }

  private validateOverride(dto: CreateSubscriptionOverrideDto) {
    if (dto.kind === SubscriptionOverrideKind.LIMIT) {
      if (!dto.limitType || dto.limitValue === undefined) {
        throw new BadRequestException(
          "Limit overrides require a resource and value.",
        );
      }
      return;
    }

    if (
      dto.kind === SubscriptionOverrideKind.MODULE &&
      (!dto.moduleKey || dto.moduleEnabled === undefined)
    ) {
      throw new BadRequestException(
        "Module overrides require a module and enabled state.",
      );
    }

    if (dto.kind === SubscriptionOverrideKind.MODULE && dto.moduleKey) {
      const definition = getModuleGovernanceDefinition(dto.moduleKey);
      if (!definition || definition.productStatus !== "ACTIVE") {
        throw new BadRequestException(
          `${getModuleDisplayName(dto.moduleKey)} is inactive and cannot receive a client override.`,
        );
      }
      if (!isClientOverrideAllowed(dto.moduleKey)) {
        throw new BadRequestException(
          `${getModuleDisplayName(dto.moduleKey)} does not support client-specific overrides.`,
        );
      }
    }
  }

  private requireConfirmation(actual: string, expected: string) {
    if (String(actual || "").trim() !== expected) {
      throw new BadRequestException(
        `Typed confirmation must exactly match: ${expected}`,
      );
    }
  }

  private requireIdempotencyKey(value?: string) {
    const key = String(value || "").trim();
    if (key.length < 16 || key.length > 180) {
      throw new BadRequestException(
        "A stable Idempotency-Key of 16 to 180 characters is required.",
      );
    }
    return key;
  }

  private normalizeCode(value: string) {
    const code = String(value || "")
      .trim()
      .toUpperCase()
      .replace(/[^A-Z0-9]+/g, "_")
      .replace(/^_+|_+$/g, "")
      .slice(0, 40);
    if (!code) {
      throw new BadRequestException("Plan code is required.");
    }
    return code;
  }

  private normalizePlanName(value: unknown) {
    const name = this.cleanRequired(value, "Plan name is required.")
      .replace(/\s+/g, " ")
      .slice(0, 120);
    if (name.length < 2) {
      throw new BadRequestException(
        "Plan name must contain at least 2 characters.",
      );
    }
    return name;
  }

  private async assertUniquePlanName(
    tx: TransactionClient,
    name: string,
    excludePlanId?: string,
  ) {
    const normalizedName = name.toLocaleLowerCase("en-US");
    const plans = await tx.subscriptionPlan.findMany({
      where: excludePlanId ? { id: { not: excludePlanId } } : undefined,
      select: { name: true },
    });
    const duplicate = plans.some(
      (plan) =>
        String(plan.name || "")
          .trim()
          .replace(/\s+/g, " ")
          .toLocaleLowerCase("en-US") === normalizedName,
    );
    if (duplicate) {
      throw new ConflictException(
        "A subscription plan with this display name already exists. Choose a unique name.",
      );
    }
  }

  private normalizeCurrency(value?: string) {
    const currency = String(value || "NPR").trim().toUpperCase();
    if (!/^[A-Z]{3}$/.test(currency)) {
      throw new BadRequestException(
        "Currency must be an exact three-letter alphabetic code.",
      );
    }
    return currency;
  }

  private cleanRequired(value: unknown, message: string) {
    const clean = String(value || "").trim();
    if (!clean) {
      throw new BadRequestException(message);
    }
    return clean;
  }

  private cleanNullable(value: unknown, maxLength: number) {
    const clean = String(value || "").trim();
    return clean ? clean.slice(0, maxLength) : null;
  }

  private fingerprint(value: string) {
    return createHash("sha256").update(value).digest("hex");
  }

  private resolvePlanVersionState(
    version: {
      id: string;
      effectiveAt: Date;
      retiredAt: Date | null;
      isActive: boolean;
    },
    currentVersionId: string | null,
    now: Date,
  ) {
    if (!version.isActive || version.retiredAt) {
      return "RETIRED" as const;
    }
    if (version.effectiveAt.getTime() > now.getTime()) {
      return "SCHEDULED" as const;
    }
    if (version.id === currentVersionId) {
      return "CURRENT" as const;
    }
    return "SUPERSEDED" as const;
  }

  private planVersionSnapshot(version: any) {
    return {
      id: version.id,
      planId: version.planId,
      planCode: version.plan?.code,
      planName: version.plan?.name,
      version: version.version,
      billingInterval: version.billingInterval,
      price: Number(version.price),
      currency: version.currency,
      trialDays: version.trialDays,
      maxOutlets: version.maxOutlets,
      maxTerminals: version.maxTerminals,
      maxUsers: version.maxUsers,
      moduleKeys: version.moduleKeys,
      effectiveAt: version.effectiveAt,
      publicationReason: version.publicationReason ?? null,
      publicationScope:
        version.publicationScope ??
        SubscriptionPublicationScope.NEW_SUBSCRIPTIONS_ONLY,
      sourceDraftId: version.sourceDraftId ?? null,
      retiredAt: version.retiredAt ?? null,
      isActive: version.isActive,
    };
  }

  private subscriptionSnapshot(subscription: any) {
    return {
      id: subscription.id,
      businessId: subscription.businessId,
      planVersionId: subscription.planVersionId,
      planName: subscription.planName,
      status: subscription.status,
      billingInterval: subscription.billingInterval,
      currency: subscription.currency,
      unitPrice: Number(subscription.unitPrice || 0),
      maxOutlets: subscription.maxOutlets,
      maxTerminals: subscription.maxTerminals,
      maxUsers: subscription.maxUsers,
      moduleKeys: subscription.moduleKeys || [],
      startsAt: subscription.startsAt,
      endsAt: subscription.endsAt,
      graceEndsAt: subscription.graceEndsAt,
      version: subscription.version,
      changeReason: subscription.changeReason,
      assignedByUserId: subscription.assignedByUserId,
      cancelledAt: subscription.cancelledAt,
      createdAt: subscription.createdAt,
      updatedAt: subscription.updatedAt,
    };
  }
}
