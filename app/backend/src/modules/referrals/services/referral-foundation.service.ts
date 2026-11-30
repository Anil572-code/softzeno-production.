import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import {
  BusinessLifecycleStatus,
  Prisma,
  ReferralCodeStatus,
  ReferralProgrammeDraftStatus,
  ReferralProgrammeStatus,
  ReferralStatus,
  ReferrerStatus,
  SubscriptionPlanStatus,
} from "@prisma/client";
import { createHash, randomBytes } from "crypto";
import {
  buildPaginationMeta,
  parsePagination,
  resolvePaginationForTotal,
} from "../../../common/utils/pagination.util";
import { PrismaService } from "../../../database/prisma/prisma.service";
import {
  ApproveReferralProgrammeDraftDto,
  CreateReferralProgrammeDraftDto,
  CreateReferralProgrammeDto,
  DiscardReferralProgrammeDraftDto,
  PublishReferralProgrammeDraftDto,
  ReferralProgrammeLifecycleDto,
  ReferralProgrammeVersionLifecycleDto,
  ReturnReferralProgrammeDraftDto,
  SaveReferralProgrammeDraftDto,
  SubmitReferralProgrammeDraftDto,
  UpdateReferralProgrammeIdentityDto,
} from "../dto/referral-programme.dto";
import {
  CreateCustomerReferrerDto,
  CreateReferralCodeDto,
  ReferralCodeLifecycleDto,
  ReferrerLifecycleDto,
  UpdateCustomerReferrerDto,
} from "../dto/referrer.dto";
import {
  ReferralActivityQueryDto,
  ReferralCodeQueryDto,
  ReferralProgrammeQueryDto,
  ReferralRecordQueryDto,
  ReferrerQueryDto,
} from "../dto/referral-query.dto";

type PlatformActor = {
  userId: string;
  email: string;
  role: string;
  businessId: string | null;
};

type TransactionClient = Prisma.TransactionClient;
type ReferrerTransition = "SUSPEND" | "RESTORE" | "ARCHIVE";
type ReferralCodeTransition = "SUSPEND" | "RESTORE" | "ARCHIVE";

type CommandLinks = {
  programmeId?: string | null;
  draftId?: string | null;
  versionId?: string | null;
  referrerId?: string | null;
  codeId?: string | null;
  attributionId?: string | null;
  referralId?: string | null;
};

@Injectable()
export class ReferralFoundationService {
  constructor(private readonly prisma: PrismaService) {}

  async getOverview() {
    const now = new Date();
    const [
      programmes,
      activeProgrammes,
      openDrafts,
      referrers,
      activeReferrers,
      activeCodes,
      referralCount,
      convertedCount,
      reviewCount,
    ] = await Promise.all([
      this.prisma.referralProgramme.count(),
      this.prisma.referralProgramme.count({ where: { status: ReferralProgrammeStatus.ACTIVE } }),
      this.prisma.referralProgrammeVersionDraft.count({
        where: { status: { in: [ReferralProgrammeDraftStatus.DRAFT, ReferralProgrammeDraftStatus.IN_REVIEW, ReferralProgrammeDraftStatus.APPROVED] } },
      }),
      this.prisma.referrer.count(),
      this.prisma.referrer.count({ where: { status: ReferrerStatus.ACTIVE } }),
      this.prisma.referralCode.count({
        where: {
          status: ReferralCodeStatus.ACTIVE,
          startsAt: { lte: now },
          OR: [{ expiresAt: null }, { expiresAt: { gt: now } }],
        },
      }),
      this.prisma.referral.count(),
      this.prisma.referral.count({ where: { status: ReferralStatus.CONVERTED } }),
      this.prisma.referral.count({ where: { status: ReferralStatus.REVIEW_REQUIRED } }),
    ]);

    return {
      programmes: { total: programmes, active: activeProgrammes, openDrafts },
      referrers: { total: referrers, active: activeReferrers },
      referralCodes: { active: activeCodes },
      referrals: { total: referralCount, converted: convertedCount, reviewRequired: reviewCount },
      generatedAt: now.toISOString(),
      foundationScope: "CUSTOMER_REFERRAL_ONLY",
      rewardApplicationEnabled: false,
    };
  }

  async listProgrammes(query: ReferralProgrammeQueryDto) {
    const parsed = parsePagination(query, { defaultPageSize: 25, maxPageSize: 100 });
    const search = this.cleanNullable(query.search, 120);
    const where: Prisma.ReferralProgrammeWhereInput = {
      ...(query.status ? { status: query.status } : {}),
      ...(search
        ? {
            OR: [
              { code: { contains: search, mode: "insensitive" } },
              { name: { contains: search, mode: "insensitive" } },
              { description: { contains: search, mode: "insensitive" } },
            ],
          }
        : {}),
    };
    const total = await this.prisma.referralProgramme.count({ where });
    const page = resolvePaginationForTotal(parsed, total);
    const programmes = await this.prisma.referralProgramme.findMany({
      where,
      orderBy: [{ status: "asc" }, { name: "asc" }],
      skip: page.skip,
      take: page.pageSize,
      include: {
        versions: {
          orderBy: [{ effectiveAt: "desc" }, { version: "desc" }],
          include: { eligiblePlans: { include: { plan: true } } },
        },
        versionDrafts: {
          orderBy: [{ updatedAt: "desc" }],
          include: { baseVersion: true, publishedVersion: true },
        },
      },
    });
    const now = new Date();
    const items = programmes.map((programme) => this.programmeSnapshot(programme, now));
    return {
      items,
      meta: buildPaginationMeta({ page: page.page, pageSize: page.pageSize, total, itemCount: items.length }),
      generatedAt: now.toISOString(),
    };
  }

  async createProgramme(actor: PlatformActor, dto: CreateReferralProgrammeDto, idempotencyKey?: string) {
    const code = this.normalizeProgrammeCode(dto.code);
    const name = this.cleanRequired(dto.name, "Programme name is required.");
    try {
      return await this.executeCommand(
        actor,
        idempotencyKey,
        "REFERRAL_PROGRAMME_CREATED",
        { programmeId: null },
        { ...dto, code, name },
        async (tx) => {
          const programme = await tx.referralProgramme.create({
            data: {
              code,
              name,
              description: this.cleanNullable(dto.description, 500),
              status: ReferralProgrammeStatus.ACTIVE,
              createdByUserId: actor.userId,
            },
          });
          await this.writeEvidence(tx, actor, {
            action: "REFERRAL_PROGRAMME_CREATED",
            entityType: "ReferralProgramme",
            entityId: programme.id,
            programmeId: programme.id,
            reason: "Referral programme identity created.",
            afterState: this.programmeIdentitySnapshot(programme),
            description: `Referral programme ${programme.code} created.`,
          });
          return { programme, message: "Referral programme created." };
        },
      );
    } catch (error) {
      this.rethrowUniqueConflict(error, "A referral programme with this code already exists.");
      throw error;
    }
  }

  async updateProgrammeIdentity(
    actor: PlatformActor,
    programmeId: string,
    dto: UpdateReferralProgrammeIdentityDto,
    idempotencyKey?: string,
  ) {
    return this.executeCommand(
      actor,
      idempotencyKey,
      "REFERRAL_PROGRAMME_IDENTITY_UPDATED",
      { programmeId },
      dto,
      async (tx) => {
        const programme = await this.requireProgramme(tx, programmeId);
        this.requireConfirmation(dto.confirmation, `UPDATE REFERRAL PROGRAMME ${programme.code}`);
        if (programme.identityRevision !== dto.expectedRevision) {
          throw new ConflictException("The programme changed while you were editing it. Refresh and review the latest values.");
        }
        const beforeState = this.programmeIdentitySnapshot(programme);
        const update = await tx.referralProgramme.updateMany({
          where: { id: programme.id, identityRevision: dto.expectedRevision },
          data: {
            name: this.cleanRequired(dto.name, "Programme name is required."),
            description: this.cleanNullable(dto.description, 500),
            identityRevision: { increment: 1 },
          },
        });
        if (update.count !== 1) {
          throw new ConflictException("The programme changed while you were editing it. Refresh and try again.");
        }
        const updated = await this.requireProgramme(tx, programme.id);
        await this.writeEvidence(tx, actor, {
          action: "REFERRAL_PROGRAMME_IDENTITY_UPDATED",
          entityType: "ReferralProgramme",
          entityId: programme.id,
          programmeId: programme.id,
          reason: dto.reason,
          beforeState,
          afterState: this.programmeIdentitySnapshot(updated),
          description: `Referral programme ${programme.code} details updated.`,
        });
        return { programme: updated, message: "Programme details updated." };
      },
    );
  }

  async listProgrammeDrafts(programmeId: string) {
    await this.requireProgramme(this.prisma, programmeId);
    const drafts = await this.prisma.referralProgrammeVersionDraft.findMany({
      where: { programmeId },
      orderBy: [{ updatedAt: "desc" }],
      include: { baseVersion: true, publishedVersion: true },
    });
    return { items: drafts.map((draft) => this.draftSnapshot(draft)) };
  }

  async createProgrammeDraft(
    actor: PlatformActor,
    programmeId: string,
    dto: CreateReferralProgrammeDraftDto,
    idempotencyKey?: string,
  ) {
    return this.executeCommand(
      actor,
      idempotencyKey,
      "REFERRAL_PROGRAMME_DRAFT_CREATED",
      { programmeId },
      dto,
      async (tx) => {
        const programme = await this.requireProgramme(tx, programmeId);
        if (programme.status !== ReferralProgrammeStatus.ACTIVE) {
          throw new ConflictException("Restore the programme before creating a draft.");
        }
        const openDraft = await tx.referralProgrammeVersionDraft.findFirst({
          where: { programmeId, status: { in: [ReferralProgrammeDraftStatus.DRAFT, ReferralProgrammeDraftStatus.IN_REVIEW, ReferralProgrammeDraftStatus.APPROVED] } },
        });
        if (openDraft) {
          throw new ConflictException("This programme already has pending changes. Open the existing draft instead.");
        }
        const baseVersion = dto.baseVersionId
          ? await tx.referralProgrammeVersion.findFirst({ where: { id: dto.baseVersionId, programmeId } })
          : await this.resolveCurrentProgrammeVersion(tx, programmeId, new Date());
        if (dto.baseVersionId && !baseVersion) {
          throw new BadRequestException("The selected base version does not belong to this programme.");
        }
        const eligiblePlanIds = baseVersion
          ? (await tx.referralProgrammeEligiblePlan.findMany({ where: { programmeVersionId: baseVersion.id }, select: { planId: true } })).map((item) => item.planId)
          : [];
        const draft = await tx.referralProgrammeVersionDraft.create({
          data: {
            programmeId,
            baseVersionId: baseVersion?.id ?? null,
            attributionWindowDays: baseVersion?.attributionWindowDays ?? 60,
            holdDays: baseVersion?.holdDays ?? 14,
            serviceExtensionDays: baseVersion?.serviceExtensionDays ?? 30,
            newClientsOnly: baseVersion?.newClientsOnly ?? true,
            proposedEffectiveAt: new Date(),
            endsAt: baseVersion?.endsAt ?? null,
            eligiblePlanIds,
            createdByUserId: actor.userId,
            updatedByUserId: actor.userId,
          },
        });
        await this.writeEvidence(tx, actor, {
          action: "REFERRAL_PROGRAMME_DRAFT_CREATED",
          entityType: "ReferralProgrammeVersionDraft",
          entityId: draft.id,
          programmeId,
          reason: "Programme draft created.",
          afterState: this.draftSnapshot(draft),
          description: `${programme.code} draft created.`,
        });
        return { draft: this.draftSnapshot(draft), message: "Programme draft created." };
      },
    );
  }

  async getProgrammeDraft(programmeId: string, draftId: string) {
    const draft = await this.prisma.referralProgrammeVersionDraft.findFirst({
      where: { id: draftId, programmeId },
      include: { baseVersion: true, publishedVersion: true, programme: true },
    });
    if (!draft) throw new NotFoundException("Referral programme draft not found.");
    return { draft: this.draftSnapshot(draft), preview: await this.buildDraftPreview(programmeId, draftId) };
  }

  async saveProgrammeDraft(
    actor: PlatformActor,
    programmeId: string,
    draftId: string,
    dto: SaveReferralProgrammeDraftDto,
    idempotencyKey?: string,
  ) {
    return this.executeCommand(actor, idempotencyKey, "REFERRAL_PROGRAMME_DRAFT_SAVED", { programmeId, draftId }, dto, async (tx) => {
      const draft = await this.requireDraft(tx, programmeId, draftId);
      if (draft.status !== ReferralProgrammeDraftStatus.DRAFT) {
        throw new ConflictException("Only a draft in Edit can be changed.");
      }
      if (draft.revision !== dto.expectedRevision) {
        throw new ConflictException("The draft changed while you were editing it. Refresh and review the latest revision.");
      }
      const effectiveAt = this.parseDate(dto.proposedEffectiveAt, "Effective date is invalid.");
      const endsAt = dto.endsAt ? this.parseDate(dto.endsAt, "End date is invalid.") : null;
      if (endsAt && endsAt.getTime() <= effectiveAt.getTime()) {
        throw new BadRequestException("Programme end date must be after its effective date.");
      }
      const eligiblePlanIds = [...new Set(dto.eligiblePlanIds.map((value) => String(value).trim()).filter(Boolean))];
      if (eligiblePlanIds.length === 0) {
        throw new BadRequestException("Select at least one eligible plan.");
      }
      const eligiblePlanCount = await tx.subscriptionPlan.count({
        where: { id: { in: eligiblePlanIds }, status: SubscriptionPlanStatus.ACTIVE },
      });
      if (eligiblePlanCount !== eligiblePlanIds.length) {
        throw new BadRequestException("One or more eligible plans are unavailable. Refresh the plan list.");
      }
      const beforeState = this.draftSnapshot(draft);
      const update = await tx.referralProgrammeVersionDraft.updateMany({
        where: { id: draft.id, revision: dto.expectedRevision, status: ReferralProgrammeDraftStatus.DRAFT },
        data: {
          attributionWindowDays: dto.attributionWindowDays,
          holdDays: dto.holdDays,
          serviceExtensionDays: dto.serviceExtensionDays,
          newClientsOnly: dto.newClientsOnly,
          proposedEffectiveAt: effectiveAt,
          endsAt,
          eligiblePlanIds,
          changeReason: this.cleanRequired(dto.changeReason, "Reason for change is required."),
          updatedByUserId: actor.userId,
          revision: { increment: 1 },
        },
      });
      if (update.count !== 1) {
        throw new ConflictException("The draft changed while you were editing it. Refresh and try again.");
      }
      const updated = await this.requireDraft(tx, programmeId, draftId);
      await this.writeEvidence(tx, actor, {
        action: "REFERRAL_PROGRAMME_DRAFT_SAVED",
        entityType: "ReferralProgrammeVersionDraft",
        entityId: draft.id,
        programmeId,
        reason: dto.changeReason,
        beforeState,
        afterState: this.draftSnapshot(updated),
        description: `${draft.programme.code} draft revision saved.`,
      });
      return { draft: this.draftSnapshot(updated), message: "Programme changes saved for later." };
    });
  }

  async previewProgrammeDraft(programmeId: string, draftId: string) {
    return this.buildDraftPreview(programmeId, draftId);
  }

  async submitProgrammeDraft(actor: PlatformActor, programmeId: string, draftId: string, dto: SubmitReferralProgrammeDraftDto, idempotencyKey?: string) {
    return this.transitionDraft(actor, programmeId, draftId, dto.expectedRevision, ReferralProgrammeDraftStatus.DRAFT, ReferralProgrammeDraftStatus.IN_REVIEW, "REFERRAL_PROGRAMME_DRAFT_SUBMITTED", dto.reviewReason, idempotencyKey);
  }

  async approveProgrammeDraft(actor: PlatformActor, programmeId: string, draftId: string, dto: ApproveReferralProgrammeDraftDto, idempotencyKey?: string) {
    const programme = await this.requireProgramme(this.prisma, programmeId);
    this.requireConfirmation(dto.confirmation, `APPROVE REFERRAL PROGRAMME ${programme.code} DRAFT`);
    return this.transitionDraft(actor, programmeId, draftId, dto.expectedRevision, ReferralProgrammeDraftStatus.IN_REVIEW, ReferralProgrammeDraftStatus.APPROVED, "REFERRAL_PROGRAMME_DRAFT_APPROVED", dto.approvalReason, idempotencyKey, { confirmation: dto.confirmation });
  }

  async returnProgrammeDraft(actor: PlatformActor, programmeId: string, draftId: string, dto: ReturnReferralProgrammeDraftDto, idempotencyKey?: string) {
    return this.executeCommand(actor, idempotencyKey, "REFERRAL_PROGRAMME_DRAFT_RETURNED", { programmeId, draftId }, dto, async (tx) => {
      const draft = await this.requireDraft(tx, programmeId, draftId);
      if (
        draft.status !== ReferralProgrammeDraftStatus.IN_REVIEW
        && draft.status !== ReferralProgrammeDraftStatus.APPROVED
      ) {
        throw new ConflictException("Only a draft in Review or Approved can return to editing.");
      }
      if (draft.revision !== dto.expectedRevision) throw new ConflictException("The draft changed. Refresh and try again.");
      const beforeState = this.draftSnapshot(draft);
      const updated = await tx.referralProgrammeVersionDraft.update({
        where: { id: draft.id },
        data: {
          status: ReferralProgrammeDraftStatus.DRAFT,
          reviewReason: null,
          approvalReason: null,
          submittedByUserId: null,
          approvedByUserId: null,
          submittedAt: null,
          approvedAt: null,
          updatedByUserId: actor.userId,
          revision: { increment: 1 },
        },
        include: { programme: true },
      });
      await this.writeEvidence(tx, actor, {
        action: "REFERRAL_PROGRAMME_DRAFT_RETURNED",
        entityType: "ReferralProgrammeVersionDraft",
        entityId: draft.id,
        programmeId,
        reason: dto.reason,
        beforeState,
        afterState: this.draftSnapshot(updated),
        description: `${draft.programme.code} draft returned to editing.`,
      });
      return { draft: this.draftSnapshot(updated), message: "Draft returned to editing." };
    });
  }

  async discardProgrammeDraft(actor: PlatformActor, programmeId: string, draftId: string, dto: DiscardReferralProgrammeDraftDto, idempotencyKey?: string) {
    const programme = await this.requireProgramme(this.prisma, programmeId);
    this.requireConfirmation(dto.confirmation, `DISCARD REFERRAL PROGRAMME ${programme.code} DRAFT`);
    return this.executeCommand(actor, idempotencyKey, "REFERRAL_PROGRAMME_DRAFT_DISCARDED", { programmeId, draftId }, dto, async (tx) => {
      const draft = await this.requireDraft(tx, programmeId, draftId);
      if (
        draft.status === ReferralProgrammeDraftStatus.PUBLISHED
        || draft.status === ReferralProgrammeDraftStatus.DISCARDED
      ) {
        throw new ConflictException("This draft is already closed.");
      }
      if (draft.revision !== dto.expectedRevision) throw new ConflictException("The draft changed. Refresh and try again.");
      const beforeState = this.draftSnapshot(draft);
      const updated = await tx.referralProgrammeVersionDraft.update({
        where: { id: draft.id },
        data: {
          status: ReferralProgrammeDraftStatus.DISCARDED,
          discardedByUserId: actor.userId,
          discardedAt: new Date(),
          updatedByUserId: actor.userId,
          revision: { increment: 1 },
        },
        include: { programme: true },
      });
      await this.writeEvidence(tx, actor, {
        action: "REFERRAL_PROGRAMME_DRAFT_DISCARDED",
        entityType: "ReferralProgrammeVersionDraft",
        entityId: draft.id,
        programmeId,
        reason: dto.reason,
        beforeState,
        afterState: this.draftSnapshot(updated),
        description: `${draft.programme.code} draft discarded.`,
      });
      return { draft: this.draftSnapshot(updated), message: "Draft discarded." };
    });
  }

  async publishProgrammeDraft(actor: PlatformActor, programmeId: string, draftId: string, dto: PublishReferralProgrammeDraftDto, idempotencyKey?: string) {
    return this.executeCommand(actor, idempotencyKey, "REFERRAL_PROGRAMME_DRAFT_PUBLISHED", { programmeId, draftId }, dto, async (tx) => {
      const draft = await this.requireDraft(tx, programmeId, draftId);
      if (draft.programme.status !== ReferralProgrammeStatus.ACTIVE) {
        throw new ConflictException("Restore the programme before publishing a version.");
      }
      if (draft.status !== ReferralProgrammeDraftStatus.APPROVED) {
        throw new ConflictException("Approve the programme changes before publishing.");
      }
      if (draft.revision !== dto.expectedRevision) throw new ConflictException("The draft changed. Refresh and review the latest revision.");
      if (!draft.changeReason) throw new BadRequestException("Save a reason for change before publishing.");
      if (draft.eligiblePlanIds.length === 0) throw new BadRequestException("Select at least one eligible plan.");
      const existingVersions = await tx.referralProgrammeVersion.findMany({ where: { programmeId }, orderBy: { version: "desc" } });
      const nextVersion = (existingVersions[0]?.version ?? 0) + 1;
      if (nextVersion !== dto.expectedVersion) {
        throw new ConflictException(`The next version changed to v${nextVersion}. Refresh and review the publication confirmation.`);
      }
      this.requireConfirmation(dto.confirmation, `ACTIVATE REFERRAL PROGRAMME ${draft.programme.code} V${nextVersion}`);
      const now = new Date();
      const scheduled = existingVersions.find(
        (version) =>
          version.isActive &&
          !version.retiredAt &&
          version.effectiveAt.getTime() > now.getTime(),
      );
      if (scheduled) {
        throw new ConflictException(
          "This programme already has an upcoming change. Withdraw it before publishing another version.",
        );
      }
      const activePlanCount = await tx.subscriptionPlan.count({
        where: { id: { in: draft.eligiblePlanIds }, status: SubscriptionPlanStatus.ACTIVE },
      });
      if (activePlanCount !== draft.eligiblePlanIds.length) throw new BadRequestException("One or more eligible plans are no longer available.");
      const version = await tx.referralProgrammeVersion.create({
        data: {
          programmeId,
          version: nextVersion,
          attributionWindowDays: draft.attributionWindowDays,
          holdDays: draft.holdDays,
          serviceExtensionDays: draft.serviceExtensionDays,
          newClientsOnly: draft.newClientsOnly,
          effectiveAt: draft.proposedEffectiveAt,
          endsAt: draft.endsAt,
          publicationReason: this.cleanRequired(dto.publicationReason, "Publication reason is required."),
          sourceDraftId: draft.id,
          createdByUserId: actor.userId,
          eligiblePlans: { create: draft.eligiblePlanIds.map((planId) => ({ planId })) },
        },
        include: { eligiblePlans: { include: { plan: true } } },
      });
      const updatedDraft = await tx.referralProgrammeVersionDraft.update({
        where: { id: draft.id },
        data: {
          status: ReferralProgrammeDraftStatus.PUBLISHED,
          publishedByUserId: actor.userId,
          publishedAt: now,
          revision: { increment: 1 },
        },
        include: { programme: true, baseVersion: true, publishedVersion: true },
      });
      await this.writeEvidence(tx, actor, {
        action: "REFERRAL_PROGRAMME_DRAFT_PUBLISHED",
        entityType: "ReferralProgrammeVersion",
        entityId: version.id,
        programmeId,
        reason: dto.publicationReason,
        afterState: this.versionSnapshot(version, version.effectiveAt.getTime() <= now.getTime() ? version.id : null, now),
        metadata: { sourceDraftId: draft.id, confirmationMatched: true, effectiveMode: version.effectiveAt.getTime() > now.getTime() ? "SCHEDULED" : "IMMEDIATE" },
        description: `${draft.programme.code} version ${version.version} published.`,
      });
      return { version: this.versionSnapshot(version, version.effectiveAt.getTime() <= now.getTime() ? version.id : null, now), draft: this.draftSnapshot(updatedDraft), message: version.effectiveAt.getTime() > now.getTime() ? "Programme version scheduled." : "Programme version activated." };
    });
  }

  async listProgrammeVersions(programmeId: string) {
    await this.requireProgramme(this.prisma, programmeId);
    const versions = await this.prisma.referralProgrammeVersion.findMany({
      where: { programmeId },
      orderBy: [{ effectiveAt: "desc" }, { version: "desc" }],
      include: { eligiblePlans: { include: { plan: true } } },
    });
    const now = new Date();
    const current = this.resolveCurrentFromVersions(versions, now);
    return { items: versions.map((version) => this.versionSnapshot(version, current?.id ?? null, now)), generatedAt: now.toISOString() };
  }

  async withdrawProgrammeVersion(actor: PlatformActor, programmeId: string, versionId: string, dto: ReferralProgrammeVersionLifecycleDto, idempotencyKey?: string) {
    return this.executeCommand(actor, idempotencyKey, "REFERRAL_PROGRAMME_VERSION_WITHDRAWN", { programmeId, versionId }, dto, async (tx) => {
      const version = await tx.referralProgrammeVersion.findFirst({ where: { id: versionId, programmeId }, include: { programme: true, eligiblePlans: { include: { plan: true } } } });
      if (!version) throw new NotFoundException("Referral programme version not found.");
      if (version.version !== dto.expectedVersion) throw new ConflictException("The programme version changed. Refresh and try again.");
      this.requireConfirmation(dto.confirmation, `WITHDRAW REFERRAL PROGRAMME ${version.programme.code} V${version.version}`);
      if (!version.isActive || version.retiredAt) throw new ConflictException("This programme version is already unavailable.");
      const now = new Date();
      const current = await this.resolveCurrentProgrammeVersion(tx, programmeId, now);
      const beforeState = this.versionSnapshot(version, current?.id ?? null, now);
      if (current?.id === version.id) {
        await tx.referralProgrammeVersion.updateMany({
          where: {
            programmeId,
            isActive: true,
            retiredAt: null,
            effectiveAt: { lte: now },
          },
          data: { isActive: false, retiredAt: now },
        });
      } else {
        await tx.referralProgrammeVersion.update({
          where: { id: version.id },
          data: { isActive: false, retiredAt: now },
        });
      }
      const updated = await tx.referralProgrammeVersion.findUnique({
        where: { id: version.id },
        include: { programme: true, eligiblePlans: { include: { plan: true } } },
      });
      if (!updated) throw new NotFoundException("Referral programme version not found after withdrawal.");
      await this.writeEvidence(tx, actor, {
        action: "REFERRAL_PROGRAMME_VERSION_WITHDRAWN",
        entityType: "ReferralProgrammeVersion",
        entityId: version.id,
        programmeId,
        reason: dto.reason,
        beforeState,
        afterState: this.versionSnapshot(updated, null, new Date()),
        description: `${version.programme.code} version ${version.version} withdrawn.`,
      });
      return { version: this.versionSnapshot(updated, null, new Date()), message: "Programme version withdrawn." };
    });
  }

  async archiveProgramme(actor: PlatformActor, programmeId: string, dto: ReferralProgrammeLifecycleDto, idempotencyKey?: string) {
    return this.executeCommand(actor, idempotencyKey, "REFERRAL_PROGRAMME_ARCHIVED", { programmeId }, dto, async (tx) => {
      const programme = await this.requireProgramme(tx, programmeId);
      this.requireConfirmation(dto.confirmation, `ARCHIVE REFERRAL PROGRAMME ${programme.code}`);
      if (programme.status === ReferralProgrammeStatus.ARCHIVED) throw new ConflictException("This programme is already archived.");
      const openDraft = await tx.referralProgrammeVersionDraft.findFirst({ where: { programmeId, status: { in: [ReferralProgrammeDraftStatus.DRAFT, ReferralProgrammeDraftStatus.IN_REVIEW, ReferralProgrammeDraftStatus.APPROVED] } } });
      if (openDraft) throw new ConflictException("Discard the pending programme changes before archiving this programme.");
      const beforeState = this.programmeIdentitySnapshot(programme);
      const now = new Date();
      await tx.referralProgrammeVersion.updateMany({ where: { programmeId, isActive: true }, data: { isActive: false, retiredAt: now } });
      await tx.referralCode.updateMany({ where: { programmeId, status: { not: ReferralCodeStatus.ARCHIVED } }, data: { status: ReferralCodeStatus.ARCHIVED, archivedAt: now, archiveReason: `Programme archived: ${dto.reason}` } });
      const updated = await tx.referralProgramme.update({ where: { id: programmeId }, data: { status: ReferralProgrammeStatus.ARCHIVED, archivedAt: now, archiveReason: dto.reason, identityRevision: { increment: 1 } } });
      await this.writeEvidence(tx, actor, {
        action: "REFERRAL_PROGRAMME_ARCHIVED",
        entityType: "ReferralProgramme",
        entityId: programmeId,
        programmeId,
        reason: dto.reason,
        beforeState,
        afterState: this.programmeIdentitySnapshot(updated),
        description: `Referral programme ${programme.code} archived.`,
      });
      return { programme: updated, message: "Referral programme archived." };
    });
  }

  async restoreProgramme(actor: PlatformActor, programmeId: string, dto: ReferralProgrammeLifecycleDto, idempotencyKey?: string) {
    return this.executeCommand(actor, idempotencyKey, "REFERRAL_PROGRAMME_RESTORED", { programmeId }, dto, async (tx) => {
      const programme = await this.requireProgramme(tx, programmeId);
      this.requireConfirmation(dto.confirmation, `RESTORE REFERRAL PROGRAMME ${programme.code}`);
      if (programme.status === ReferralProgrammeStatus.ACTIVE) throw new ConflictException("This programme is already active.");
      const beforeState = this.programmeIdentitySnapshot(programme);
      const updated = await tx.referralProgramme.update({ where: { id: programmeId }, data: { status: ReferralProgrammeStatus.ACTIVE, archivedAt: null, archiveReason: null, identityRevision: { increment: 1 } } });
      await this.writeEvidence(tx, actor, {
        action: "REFERRAL_PROGRAMME_RESTORED",
        entityType: "ReferralProgramme",
        entityId: programmeId,
        programmeId,
        reason: dto.reason,
        beforeState,
        afterState: this.programmeIdentitySnapshot(updated),
        metadata: { historicalVersionsRestored: false, historicalCodesRestored: false },
        description: `Referral programme ${programme.code} restored.`,
      });
      return { programme: updated, message: "Programme identity restored. Publish a new version and issue a new code before using it." };
    });
  }

  async listReferrers(query: ReferrerQueryDto) {
    const parsed = parsePagination(query, { defaultPageSize: 25, maxPageSize: 100 });
    const search = this.cleanNullable(query.search, 120);
    const where: Prisma.ReferrerWhereInput = {
      ...(query.status ? { status: query.status } : {}),
      ...(search ? { OR: [
        { reference: { contains: search, mode: "insensitive" } },
        { displayName: { contains: search, mode: "insensitive" } },
        { email: { contains: search, mode: "insensitive" } },
        { phone: { contains: search, mode: "insensitive" } },
        { business: { name: { contains: search, mode: "insensitive" } } },
      ] } : {}),
    };
    const total = await this.prisma.referrer.count({ where });
    const page = resolvePaginationForTotal(parsed, total);
    const items = await this.prisma.referrer.findMany({
      where,
      orderBy: [{ status: "asc" }, { displayName: "asc" }],
      skip: page.skip,
      take: page.pageSize,
      include: {
        business: { select: { id: true, name: true, legalName: true, panOrVat: true, lifecycleStatus: true } },
        referralCodes: { orderBy: { createdAt: "desc" } },
        _count: { select: { referrals: true } },
      },
    });
    return { items, meta: buildPaginationMeta({ page: page.page, pageSize: page.pageSize, total, itemCount: items.length }) };
  }

  async createReferrer(actor: PlatformActor, dto: CreateCustomerReferrerDto, idempotencyKey?: string) {
    return this.executeCommand(actor, idempotencyKey, "CUSTOMER_REFERRER_CREATED", { referrerId: null }, dto, async (tx) => {
      const business = await tx.business.findUnique({ where: { id: dto.businessId }, select: { id: true, name: true, legalName: true, phone: true, lifecycleStatus: true } });
      if (!business) throw new NotFoundException("Client business not found.");
      if (business.lifecycleStatus !== BusinessLifecycleStatus.ACTIVE) throw new ConflictException("Only an active client can become a customer referrer.");
      const existing = await tx.referrer.findUnique({ where: { businessId: business.id } });
      if (existing) throw new ConflictException("This client is already enrolled as a referrer.");
      const reference = await this.nextReference(tx, "REF", "referrer");
      const referrer = await tx.referrer.create({
        data: {
          reference,
          businessId: business.id,
          displayName: this.cleanNullable(dto.displayName, 200) ?? business.name,
          email: this.cleanNullable(dto.email, 200),
          phone: this.cleanNullable(dto.phone, 50) ?? business.phone,
          notes: this.cleanNullable(dto.notes, 1000),
          createdByUserId: actor.userId,
        },
        include: { business: true },
      });
      await this.writeEvidence(tx, actor, {
        action: "CUSTOMER_REFERRER_CREATED",
        entityType: "Referrer",
        entityId: referrer.id,
        referrerId: referrer.id,
        reason: dto.reason,
        afterState: this.referrerSnapshot(referrer),
        description: `${referrer.displayName} enrolled as a customer referrer.`,
      });
      return { referrer, message: "Customer referrer created." };
    });
  }

  async updateReferrer(actor: PlatformActor, referrerId: string, dto: UpdateCustomerReferrerDto, idempotencyKey?: string) {
    return this.executeCommand(actor, idempotencyKey, "CUSTOMER_REFERRER_UPDATED", { referrerId }, dto, async (tx) => {
      const referrer = await this.requireReferrer(tx, referrerId);
      if (referrer.revision !== dto.expectedRevision) throw new ConflictException("The referrer changed while you were editing it. Refresh and try again.");
      const beforeState = this.referrerSnapshot(referrer);
      const update = await tx.referrer.updateMany({
        where: { id: referrer.id, revision: dto.expectedRevision },
        data: {
          displayName: this.cleanRequired(dto.displayName, "Referrer name is required."),
          email: this.cleanNullable(dto.email, 200),
          phone: this.cleanNullable(dto.phone, 50),
          notes: this.cleanNullable(dto.notes, 1000),
          revision: { increment: 1 },
        },
      });
      if (update.count !== 1) throw new ConflictException("The referrer changed. Refresh and try again.");
      const updated = await this.requireReferrer(tx, referrer.id);
      await this.writeEvidence(tx, actor, {
        action: "CUSTOMER_REFERRER_UPDATED",
        entityType: "Referrer",
        entityId: referrer.id,
        referrerId: referrer.id,
        reason: dto.reason,
        beforeState,
        afterState: this.referrerSnapshot(updated),
        description: `${referrer.reference} referrer details updated.`,
      });
      return { referrer: updated, message: "Referrer details updated." };
    });
  }

  async transitionReferrer(actor: PlatformActor, referrerId: string, action: ReferrerTransition, dto: ReferrerLifecycleDto, idempotencyKey?: string) {
    const actionName = this.referrerActionName(action);
    return this.executeCommand(actor, idempotencyKey, actionName, { referrerId }, { action, ...dto }, async (tx) => {
      const referrer = await this.requireReferrer(tx, referrerId);
      const expectedConfirmation = `${action} REFERRER ${referrer.reference}`;
      this.requireConfirmation(dto.confirmation, expectedConfirmation);
      const beforeState = this.referrerSnapshot(referrer);
      const now = new Date();
      let status: ReferrerStatus;
      let data: Prisma.ReferrerUpdateInput;
      if (action === "SUSPEND") {
        if (referrer.status !== ReferrerStatus.ACTIVE) throw new ConflictException("Only an active referrer can be suspended.");
        status = ReferrerStatus.SUSPENDED;
        data = { status, suspendedAt: now, suspensionReason: dto.reason, revision: { increment: 1 } };
        await tx.referralCode.updateMany({ where: { referrerId, status: ReferralCodeStatus.ACTIVE }, data: { status: ReferralCodeStatus.SUSPENDED, suspendedAt: now, suspensionReason: `Referrer suspended: ${dto.reason}` } });
      } else if (action === "RESTORE") {
        if (referrer.status === ReferrerStatus.ACTIVE) throw new ConflictException("This referrer is already active.");
        status = ReferrerStatus.ACTIVE;
        data = { status, suspendedAt: null, suspensionReason: null, archivedAt: null, archiveReason: null, revision: { increment: 1 } };
      } else {
        if (referrer.status === ReferrerStatus.ARCHIVED) throw new ConflictException("This referrer is already archived.");
        status = ReferrerStatus.ARCHIVED;
        data = { status, archivedAt: now, archiveReason: dto.reason, revision: { increment: 1 } };
        await tx.referralCode.updateMany({ where: { referrerId, status: { not: ReferralCodeStatus.ARCHIVED } }, data: { status: ReferralCodeStatus.ARCHIVED, archivedAt: now, archiveReason: `Referrer archived: ${dto.reason}` } });
      }
      const updated = await tx.referrer.update({ where: { id: referrer.id }, data, include: { business: true } });
      await this.writeEvidence(tx, actor, {
        action: actionName,
        entityType: "Referrer",
        entityId: referrer.id,
        referrerId: referrer.id,
        reason: dto.reason,
        beforeState,
        afterState: this.referrerSnapshot(updated),
        metadata: { historicalCodesRestored: false },
        description: `${referrer.reference} referrer ${this.lifecyclePastTense(action)}.`,
      });
      return { referrer: updated, message: action === "RESTORE" ? "Referrer restored. Issue or restore a suitable referral code separately." : `Referrer ${this.lifecyclePastTense(action)}.` };
    });
  }

  async listReferralCodes(referrerId: string, query: ReferralCodeQueryDto) {
    await this.requireReferrer(this.prisma, referrerId);
    const parsed = parsePagination(query, { defaultPageSize: 25, maxPageSize: 100 });
    const search = this.cleanNullable(query.search, 120);
    const where: Prisma.ReferralCodeWhereInput = {
      referrerId,
      ...(query.status ? { status: query.status } : {}),
      ...(search ? { normalizedCode: { contains: search, mode: "insensitive" } } : {}),
    };
    const total = await this.prisma.referralCode.count({ where });
    const page = resolvePaginationForTotal(parsed, total);
    const items = await this.prisma.referralCode.findMany({
      where,
      orderBy: [{ status: "asc" }, { createdAt: "desc" }],
      skip: page.skip,
      take: page.pageSize,
      include: { programme: true, referrer: { include: { business: true } } },
    });
    return { items: items.map((code) => this.codeSnapshot(code)), meta: buildPaginationMeta({ page: page.page, pageSize: page.pageSize, total, itemCount: items.length }) };
  }

  async createReferralCode(actor: PlatformActor, referrerId: string, dto: CreateReferralCodeDto, idempotencyKey?: string) {
    return this.executeCommand(actor, idempotencyKey, "REFERRAL_CODE_CREATED", { programmeId: dto.programmeId, referrerId }, dto, async (tx) => {
      const referrer = await this.requireReferrer(tx, referrerId);
      if (referrer.status !== ReferrerStatus.ACTIVE) throw new ConflictException("Restore the referrer before issuing a code.");
      const programme = await this.requireProgramme(tx, dto.programmeId);
      if (programme.status !== ReferralProgrammeStatus.ACTIVE) throw new ConflictException("Restore the programme before issuing a code.");
      const now = new Date();
      const current = await this.resolveCurrentProgrammeVersion(tx, programme.id, now);
      const scheduled = await tx.referralProgrammeVersion.findFirst({ where: { programmeId: programme.id, isActive: true, retiredAt: null, effectiveAt: { gt: now } }, orderBy: { effectiveAt: "asc" } });
      if (!current && !scheduled) throw new ConflictException("Publish a programme version before issuing referral codes.");
      const activeCode = await tx.referralCode.findFirst({ where: { programmeId: programme.id, referrerId, status: ReferralCodeStatus.ACTIVE } });
      if (activeCode) throw new ConflictException("This referrer already has an active code for the programme.");
      const startsAt = dto.startsAt ? this.parseDate(dto.startsAt, "Code start date is invalid.") : now;
      const expiresAt = dto.expiresAt ? this.parseDate(dto.expiresAt, "Code expiry date is invalid.") : null;
      if (expiresAt && expiresAt.getTime() <= startsAt.getTime()) throw new BadRequestException("Code expiry must be after its start date.");
      const normalizedCode = dto.requestedCode ? this.normalizeReferralCode(dto.requestedCode) : this.generateReferralCode(programme.code);
      try {
        const code = await tx.referralCode.create({
          data: {
            programmeId: programme.id,
            referrerId,
            normalizedCode,
            startsAt,
            expiresAt,
            createdByUserId: actor.userId,
          },
          include: { programme: true, referrer: { include: { business: true } } },
        });
        await this.writeEvidence(tx, actor, {
          action: "REFERRAL_CODE_CREATED",
          entityType: "ReferralCode",
          entityId: code.id,
          programmeId: programme.id,
          referrerId,
          codeId: code.id,
          reason: dto.reason,
          afterState: this.codeSnapshot(code),
          description: `Referral code ${code.normalizedCode} issued.`,
        });
        return { referralCode: this.codeSnapshot(code), message: "Referral code issued." };
      } catch (error) {
        this.rethrowUniqueConflict(error, "This referral code is already in use.");
        throw error;
      }
    });
  }

  async transitionReferralCode(actor: PlatformActor, codeId: string, action: ReferralCodeTransition, dto: ReferralCodeLifecycleDto, idempotencyKey?: string) {
    const actionName = this.referralCodeActionName(action);
    return this.executeCommand(actor, idempotencyKey, actionName, { codeId }, { action, ...dto }, async (tx) => {
      const code = await tx.referralCode.findUnique({ where: { id: codeId }, include: { programme: true, referrer: { include: { business: true } } } });
      if (!code) throw new NotFoundException("Referral code not found.");
      this.requireConfirmation(dto.confirmation, `${action} REFERRAL CODE ${code.normalizedCode}`);
      const beforeState = this.codeSnapshot(code);
      const now = new Date();
      let data: Prisma.ReferralCodeUpdateInput;
      if (action === "SUSPEND") {
        if (code.status !== ReferralCodeStatus.ACTIVE) throw new ConflictException("Only an active code can be suspended.");
        data = { status: ReferralCodeStatus.SUSPENDED, suspendedAt: now, suspensionReason: dto.reason };
      } else if (action === "RESTORE") {
        if (code.status === ReferralCodeStatus.ACTIVE) throw new ConflictException("This code is already active.");
        if (code.status === ReferralCodeStatus.ARCHIVED) throw new ConflictException("Archived referral codes cannot be restored. Issue a new code instead.");
        if (code.referrer.status !== ReferrerStatus.ACTIVE) throw new ConflictException("Restore the referrer before restoring this code.");
        if (code.programme.status !== ReferralProgrammeStatus.ACTIVE) throw new ConflictException("Restore the programme before restoring this code.");
        if (code.expiresAt && code.expiresAt.getTime() <= now.getTime()) throw new ConflictException("This referral code has expired. Issue a new code instead.");
        const otherActive = await tx.referralCode.findFirst({ where: { id: { not: code.id }, programmeId: code.programmeId, referrerId: code.referrerId, status: ReferralCodeStatus.ACTIVE } });
        if (otherActive) throw new ConflictException("This referrer already has another active code for the programme.");
        data = { status: ReferralCodeStatus.ACTIVE, suspendedAt: null, suspensionReason: null };
      } else {
        if (code.status === ReferralCodeStatus.ARCHIVED) throw new ConflictException("This referral code is already archived.");
        data = { status: ReferralCodeStatus.ARCHIVED, archivedAt: now, archiveReason: dto.reason };
      }
      const updated = await tx.referralCode.update({ where: { id: code.id }, data, include: { programme: true, referrer: { include: { business: true } } } });
      await this.writeEvidence(tx, actor, {
        action: actionName,
        entityType: "ReferralCode",
        entityId: code.id,
        programmeId: code.programmeId,
        referrerId: code.referrerId,
        codeId: code.id,
        reason: dto.reason,
        beforeState,
        afterState: this.codeSnapshot(updated),
        description: `Referral code ${code.normalizedCode} ${this.lifecyclePastTense(action)}.`,
      });
      return { referralCode: this.codeSnapshot(updated), message: `Referral code ${this.lifecyclePastTense(action)}.` };
    });
  }

  async listReferralRecords(query: ReferralRecordQueryDto) {
    const parsed = parsePagination(query, { defaultPageSize: 25, maxPageSize: 100 });
    const search = this.cleanNullable(query.search, 120);
    const where: Prisma.ReferralWhereInput = {
      ...(query.status ? { status: query.status } : {}),
      ...(search ? { OR: [
        { reference: { contains: search, mode: "insensitive" } },
        { referrer: { displayName: { contains: search, mode: "insensitive" } } },
        { referredBusiness: { name: { contains: search, mode: "insensitive" } } },
      ] } : {}),
    };
    const total = await this.prisma.referral.count({ where });
    const page = resolvePaginationForTotal(parsed, total);
    const items = await this.prisma.referral.findMany({
      where,
      orderBy: { createdAt: "desc" },
      skip: page.skip,
      take: page.pageSize,
      include: {
        attribution: { include: { referralCode: true } },
        programmeVersion: { include: { programme: true, eligiblePlans: { include: { plan: true } } } },
        referrer: { include: { business: true } },
        referredBusiness: true,
        subscription: true,
      },
    });
    return { items, meta: buildPaginationMeta({ page: page.page, pageSize: page.pageSize, total, itemCount: items.length }) };
  }

  async listActivity(query: ReferralActivityQueryDto, scope: { programmeId?: string; referrerId?: string } = {}) {
    const parsed = parsePagination(query, { defaultPageSize: 50, maxPageSize: 100 });
    const search = this.cleanNullable(query.search, 120);
    const where: Prisma.ReferralActivityEventWhereInput = {
      ...(scope.programmeId ? { programmeId: scope.programmeId } : {}),
      ...(scope.referrerId ? { referrerId: scope.referrerId } : {}),
      ...(query.entityType ? { entityType: query.entityType } : {}),
      ...(search ? { OR: [
        { action: { contains: search, mode: "insensitive" } },
        { entityType: { contains: search, mode: "insensitive" } },
        { actorEmail: { contains: search, mode: "insensitive" } },
        { reason: { contains: search, mode: "insensitive" } },
      ] } : {}),
    };
    const total = await this.prisma.referralActivityEvent.count({ where });
    const page = resolvePaginationForTotal(parsed, total);
    const items = await this.prisma.referralActivityEvent.findMany({ where, orderBy: { createdAt: "desc" }, skip: page.skip, take: page.pageSize });
    return { items, meta: buildPaginationMeta({ page: page.page, pageSize: page.pageSize, total, itemCount: items.length }) };
  }

  async exportActivity(
    actor: PlatformActor,
    query: ReferralActivityQueryDto,
    requestedFormat: string,
  ) {
    const format = String(requestedFormat || "").trim().toLowerCase();
    if (format !== "csv" && format !== "json") {
      throw new BadRequestException(
        "Referral activity export format must be csv or json.",
      );
    }
    const search = this.cleanNullable(query.search, 120);
    const where: Prisma.ReferralActivityEventWhereInput = {
      ...(query.entityType ? { entityType: query.entityType } : {}),
      ...(search
        ? {
            OR: [
              { action: { contains: search, mode: "insensitive" } },
              { entityType: { contains: search, mode: "insensitive" } },
              { actorEmail: { contains: search, mode: "insensitive" } },
              { reason: { contains: search, mode: "insensitive" } },
            ],
          }
        : {}),
    };
    const total = await this.prisma.referralActivityEvent.count({ where });
    if (total > 10_000) {
      throw new BadRequestException(
        "Referral activity export exceeds 10,000 events. Narrow the active search or entity filter and try again.",
      );
    }
    const rows = await this.prisma.referralActivityEvent.findMany({
      where,
      orderBy: { createdAt: "desc" },
      take: 10_000,
      select: {
        id: true,
        action: true,
        entityType: true,
        entityId: true,
        programmeId: true,
        referrerId: true,
        codeId: true,
        attributionId: true,
        referralId: true,
        actorEmail: true,
        actorRole: true,
        reason: true,
        createdAt: true,
      },
    });
    const items = rows.map((row) => ({
      reference: createHash("sha256")
        .update(row.id)
        .digest("hex")
        .slice(0, 16),
      action: row.action,
      entityType: row.entityType,
      entityId: row.entityId,
      programmeId: row.programmeId,
      referrerId: row.referrerId,
      codeId: row.codeId,
      attributionId: row.attributionId,
      referralId: row.referralId,
      actorEmail: row.actorEmail,
      actorRole: row.actorRole,
      reason: row.reason,
      createdAt: row.createdAt.toISOString(),
    }));
    const generatedAt = new Date();
    const filters = {
      search,
      entityType: query.entityType ?? null,
    };
    const content =
      format === "json"
        ? JSON.stringify(
            {
              generatedAt: generatedAt.toISOString(),
              filters,
              count: items.length,
              items,
            },
            null,
            2,
          )
        : this.referralActivityCsv(items);
    const exportReference = createHash("sha256")
      .update(
        `${actor.userId}:${generatedAt.toISOString()}:${format}:${JSON.stringify(filters)}`,
      )
      .digest("hex")
      .slice(0, 20);

    await this.prisma.$transaction((tx) =>
      this.writeEvidence(tx, actor, {
        action: "REFERRAL_ACTIVITY_EXPORTED",
        entityType: "ReferralActivityExport",
        entityId: exportReference,
        reason: "Governed referral activity export requested.",
        metadata: {
          format: format.toUpperCase(),
          rowCount: items.length,
          filters,
          sensitiveFieldsExcluded: true,
          formulaInjectionProtected: format === "csv",
        },
        description: `${items.length} filtered referral activity events exported as ${format.toUpperCase()}.`,
      }),
    );

    const stamp = generatedAt.toISOString().slice(0, 10);
    return {
      filename: `referral-activity-${stamp}.${format}`,
      contentType:
        format === "json"
          ? "application/json;charset=utf-8"
          : "text/csv;charset=utf-8",
      content,
      rowCount: items.length,
      filters,
      auditReference: exportReference,
    };
  }

  private async transitionDraft(
    actor: PlatformActor,
    programmeId: string,
    draftId: string,
    expectedRevision: number,
    fromStatus: ReferralProgrammeDraftStatus,
    toStatus: ReferralProgrammeDraftStatus,
    action: string,
    reason: string,
    idempotencyKey?: string,
    payloadExtra: Record<string, unknown> = {},
  ) {
    return this.executeCommand(actor, idempotencyKey, action, { programmeId, draftId }, { expectedRevision, reason, ...payloadExtra }, async (tx) => {
      const draft = await this.requireDraft(tx, programmeId, draftId);
      if (draft.status !== fromStatus) throw new ConflictException(`This draft must be in ${this.readableDraftStatus(fromStatus)} before this action.`);
      if (draft.revision !== expectedRevision) throw new ConflictException("The draft changed. Refresh and try again.");
      if (!draft.changeReason || draft.eligiblePlanIds.length === 0) throw new BadRequestException("Complete and save the programme settings before review.");
      const beforeState = this.draftSnapshot(draft);
      const now = new Date();
      const data: Prisma.ReferralProgrammeVersionDraftUpdateInput = {
        status: toStatus,
        updatedByUserId: actor.userId,
        revision: { increment: 1 },
      };
      if (toStatus === ReferralProgrammeDraftStatus.IN_REVIEW) {
        data.reviewReason = reason;
        data.submittedByUserId = actor.userId;
        data.submittedAt = now;
      }
      if (toStatus === ReferralProgrammeDraftStatus.APPROVED) {
        data.approvalReason = reason;
        data.approvedByUserId = actor.userId;
        data.approvedAt = now;
      }
      const updated = await tx.referralProgrammeVersionDraft.update({ where: { id: draft.id }, data, include: { programme: true, baseVersion: true, publishedVersion: true } });
      await this.writeEvidence(tx, actor, {
        action,
        entityType: "ReferralProgrammeVersionDraft",
        entityId: draft.id,
        programmeId,
        reason,
        beforeState,
        afterState: this.draftSnapshot(updated),
        metadata: { sameActorApproval: toStatus === ReferralProgrammeDraftStatus.APPROVED && draft.createdByUserId === actor.userId },
        description: `${draft.programme.code} draft moved to ${this.readableDraftStatus(toStatus)}.`,
      });
      return { draft: this.draftSnapshot(updated), message: toStatus === ReferralProgrammeDraftStatus.IN_REVIEW ? "Programme changes submitted for review." : "Programme changes approved for publishing." };
    });
  }

  private async buildDraftPreview(programmeId: string, draftId: string) {
    const draft = await this.prisma.referralProgrammeVersionDraft.findFirst({
      where: { id: draftId, programmeId },
      include: { programme: true, baseVersion: { include: { eligiblePlans: true } }, publishedVersion: true },
    });
    if (!draft) throw new NotFoundException("Referral programme draft not found.");
    const versions = await this.prisma.referralProgrammeVersion.findMany({ where: { programmeId }, orderBy: { version: "desc" } });
    const nextVersion = (versions[0]?.version ?? 0) + 1;
    const now = new Date();
    const current = this.resolveCurrentFromVersions(versions, now);
    const scheduled = versions.filter((version) => version.isActive && !version.retiredAt && version.effectiveAt.getTime() > now.getTime()).sort((a, b) => a.effectiveAt.getTime() - b.effectiveAt.getTime())[0];
    const basePlanIds = draft.baseVersion ? draft.baseVersion.eligiblePlans.map((item) => item.planId).sort() : [];
    const draftPlanIds = [...draft.eligiblePlanIds].sort();
    return {
      programme: this.programmeIdentitySnapshot(draft.programme),
      draft: this.draftSnapshot(draft),
      nextVersion,
      currentVersion: current ? this.versionSnapshot(current, current.id, now) : null,
      scheduledVersion: scheduled ? this.versionSnapshot(scheduled, current?.id ?? null, now) : null,
      changes: {
        attributionWindowDays: { before: draft.baseVersion?.attributionWindowDays ?? null, after: draft.attributionWindowDays },
        holdDays: { before: draft.baseVersion?.holdDays ?? null, after: draft.holdDays },
        serviceExtensionDays: { before: draft.baseVersion?.serviceExtensionDays ?? null, after: draft.serviceExtensionDays },
        newClientsOnly: { before: draft.baseVersion?.newClientsOnly ?? null, after: draft.newClientsOnly },
        effectiveAt: { before: draft.baseVersion?.effectiveAt ?? null, after: draft.proposedEffectiveAt },
        endsAt: { before: draft.baseVersion?.endsAt ?? null, after: draft.endsAt },
        eligiblePlans: { added: draftPlanIds.filter((id) => !basePlanIds.includes(id)), removed: basePlanIds.filter((id) => !draftPlanIds.includes(id)) },
      },
      confirmation: {
        approve: `APPROVE REFERRAL PROGRAMME ${draft.programme.code} DRAFT`,
        publish: `ACTIVATE REFERRAL PROGRAMME ${draft.programme.code} V${nextVersion}`,
      },
      canSubmit: draft.status === ReferralProgrammeDraftStatus.DRAFT && Boolean(draft.changeReason) && draft.eligiblePlanIds.length > 0,
      canApprove: draft.status === ReferralProgrammeDraftStatus.IN_REVIEW,
      canPublish: draft.status === ReferralProgrammeDraftStatus.APPROVED && !draft.publishedVersion,
      blockers: [
        ...(!draft.changeReason ? ["Reason for change is required."] : []),
        ...(draft.eligiblePlanIds.length === 0 ? ["At least one eligible plan is required."] : []),
        ...(scheduled && draft.proposedEffectiveAt.getTime() > now.getTime() ? ["This programme already has an upcoming change."] : []),
      ],
      generatedAt: now.toISOString(),
    };
  }

  private async executeCommand<T>(
    actor: PlatformActor,
    idempotencyKey: string | undefined,
    action: string,
    links: CommandLinks,
    payload: unknown,
    operation: (tx: TransactionClient) => Promise<T>,
  ): Promise<T> {
    const key = this.requireIdempotencyKey(idempotencyKey);
    const fingerprint = this.requestFingerprint({ actorUserId: actor.userId, action, links, payload });
    const replay = await this.prisma.referralCommandReceipt.findUnique({ where: { idempotencyKey: key } });
    if (replay) return this.assertReplay<T>(replay, fingerprint);
    try {
      return await this.prisma.$transaction(async (tx) => {
        const insideReplay = await tx.referralCommandReceipt.findUnique({ where: { idempotencyKey: key } });
        if (insideReplay) return this.assertReplay<T>(insideReplay, fingerprint);
        const response = await operation(tx);
        const safeResponse = this.toJson(response) as T;
        await tx.referralCommandReceipt.create({
          data: {
            idempotencyKey: key,
            requestFingerprint: fingerprint,
            action,
            actorUserId: actor.userId,
            programmeId: links.programmeId ?? null,
            draftId: links.draftId ?? null,
            versionId: links.versionId ?? null,
            referrerId: links.referrerId ?? null,
            codeId: links.codeId ?? null,
            attributionId: links.attributionId ?? null,
            referralId: links.referralId ?? null,
            response: safeResponse as Prisma.InputJsonValue,
          },
        });
        return safeResponse;
      }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable, timeout: 20_000 });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
        const racedReplay = await this.prisma.referralCommandReceipt.findUnique({ where: { idempotencyKey: key } });
        if (racedReplay) return this.assertReplay<T>(racedReplay, fingerprint);
      }
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2034") {
        throw new ConflictException("Referral state changed concurrently. Refresh and submit the action again with a new idempotency key.");
      }
      throw error;
    }
  }

  private assertReplay<T>(receipt: { requestFingerprint: string; response: unknown }, fingerprint: string) {
    if (receipt.requestFingerprint !== fingerprint) throw new ConflictException("This idempotency key was already used for a different referral command.");
    return receipt.response as T;
  }

  private async writeEvidence(
    tx: TransactionClient,
    actor: PlatformActor,
    input: {
      action: string;
      entityType: string;
      entityId: string;
      programmeId?: string | null;
      referrerId?: string | null;
      codeId?: string | null;
      attributionId?: string | null;
      referralId?: string | null;
      reason?: string | null;
      beforeState?: unknown;
      afterState?: unknown;
      metadata?: Record<string, unknown>;
      description: string;
    },
  ) {
    await tx.referralActivityEvent.create({
      data: {
        action: input.action,
        entityType: input.entityType,
        entityId: input.entityId,
        programmeId: input.programmeId ?? null,
        referrerId: input.referrerId ?? null,
        codeId: input.codeId ?? null,
        attributionId: input.attributionId ?? null,
        referralId: input.referralId ?? null,
        actorUserId: actor.userId,
        actorEmail: actor.email,
        actorRole: actor.role,
        reason: input.reason ?? null,
        beforeState: input.beforeState ? (this.toJson(input.beforeState) as Prisma.InputJsonValue) : Prisma.JsonNull,
        afterState: input.afterState ? (this.toJson(input.afterState) as Prisma.InputJsonValue) : Prisma.JsonNull,
        metadata: input.metadata ? (this.toJson(input.metadata) as Prisma.InputJsonValue) : Prisma.JsonNull,
      },
    });
    await tx.platformAuditLog.create({
      data: {
        actorUserId: actor.userId,
        action: input.action,
        entityType: input.entityType,
        entityId: input.entityId,
        description: input.description,
        beforeState: input.beforeState ? (this.toJson(input.beforeState) as Prisma.InputJsonValue) : Prisma.JsonNull,
        afterState: input.afterState ? (this.toJson(input.afterState) as Prisma.InputJsonValue) : Prisma.JsonNull,
        metadata: this.toJson({
          referralFoundation: true,
          actorRole: actor.role,
          programmeId: input.programmeId ?? null,
          referrerId: input.referrerId ?? null,
          codeId: input.codeId ?? null,
          attributionId: input.attributionId ?? null,
          referralId: input.referralId ?? null,
          reason: input.reason ?? null,
          ...input.metadata,
        }) as Prisma.InputJsonValue,
      },
    });
  }

  private async requireProgramme(client: TransactionClient | PrismaService, programmeId: string) {
    const programme = await client.referralProgramme.findUnique({ where: { id: programmeId } });
    if (!programme) throw new NotFoundException("Referral programme not found.");
    return programme;
  }

  private async requireDraft(client: TransactionClient | PrismaService, programmeId: string, draftId: string) {
    const draft = await client.referralProgrammeVersionDraft.findFirst({ where: { id: draftId, programmeId }, include: { programme: true, baseVersion: true, publishedVersion: true } });
    if (!draft) throw new NotFoundException("Referral programme draft not found.");
    return draft;
  }

  private async requireReferrer(client: TransactionClient | PrismaService, referrerId: string) {
    const referrer = await client.referrer.findUnique({ where: { id: referrerId }, include: { business: true } });
    if (!referrer) throw new NotFoundException("Customer referrer not found.");
    return referrer;
  }

  private async resolveCurrentProgrammeVersion(client: TransactionClient | PrismaService, programmeId: string, now: Date) {
    const latestEffectiveVersion = await client.referralProgrammeVersion.findFirst({
      where: { programmeId, isActive: true, retiredAt: null, effectiveAt: { lte: now } },
      orderBy: [{ effectiveAt: "desc" }, { version: "desc" }],
      include: { eligiblePlans: { include: { plan: true } } },
    });
    if (!latestEffectiveVersion) return null;
    if (latestEffectiveVersion.endsAt && latestEffectiveVersion.endsAt.getTime() <= now.getTime()) return null;
    return latestEffectiveVersion;
  }

  private resolveCurrentFromVersions<T extends { id: string; effectiveAt: Date; endsAt: Date | null; isActive: boolean; retiredAt: Date | null; version: number }>(versions: T[], now: Date) {
    const latestEffectiveVersion = versions
      .filter((version) => version.isActive && !version.retiredAt && version.effectiveAt.getTime() <= now.getTime())
      .sort((a, b) => b.effectiveAt.getTime() - a.effectiveAt.getTime() || b.version - a.version)[0];
    if (!latestEffectiveVersion) return null;
    if (latestEffectiveVersion.endsAt && latestEffectiveVersion.endsAt.getTime() <= now.getTime()) return null;
    return latestEffectiveVersion;
  }

  private programmeSnapshot(programme: any, now: Date) {
    const current = this.resolveCurrentFromVersions(programme.versions, now);
    const scheduled = programme.versions.filter((version: any) => version.isActive && !version.retiredAt && version.effectiveAt.getTime() > now.getTime()).sort((a: any, b: any) => a.effectiveAt.getTime() - b.effectiveAt.getTime() || a.version - b.version)[0];
    return {
      ...this.programmeIdentitySnapshot(programme),
      currentVersionId: current?.id ?? null,
      scheduledVersionId: scheduled?.id ?? null,
      nextVersion: Math.max(0, ...programme.versions.map((version: any) => version.version)) + 1,
      versions: programme.versions.map((version: any) => this.versionSnapshot(version, current?.id ?? null, now)),
      drafts: programme.versionDrafts.map((draft: any) => this.draftSnapshot(draft)),
    };
  }

  private programmeIdentitySnapshot(programme: any) {
    return {
      id: programme.id,
      code: programme.code,
      name: programme.name,
      description: programme.description,
      status: programme.status,
      identityRevision: programme.identityRevision,
      archivedAt: programme.archivedAt,
      archiveReason: programme.archiveReason,
      createdAt: programme.createdAt,
      updatedAt: programme.updatedAt,
    };
  }

  private versionSnapshot(version: any, currentVersionId: string | null, now: Date) {
    return {
      id: version.id,
      programmeId: version.programmeId,
      version: version.version,
      attributionWindowDays: version.attributionWindowDays,
      holdDays: version.holdDays,
      serviceExtensionDays: version.serviceExtensionDays,
      newClientsOnly: version.newClientsOnly,
      effectiveAt: version.effectiveAt,
      endsAt: version.endsAt,
      publicationReason: version.publicationReason,
      isActive: version.isActive,
      retiredAt: version.retiredAt,
      sourceDraftId: version.sourceDraftId,
      eligiblePlans: version.eligiblePlans?.map((item: any) => ({ id: item.plan.id, code: item.plan.code, name: item.plan.name, status: item.plan.status })) ?? [],
      state: this.resolveVersionState(version, currentVersionId, now),
      createdAt: version.createdAt,
      updatedAt: version.updatedAt,
    };
  }

  private resolveVersionState(version: { id: string; isActive: boolean; retiredAt: Date | null; effectiveAt: Date; endsAt: Date | null }, currentVersionId: string | null, now: Date) {
    if (!version.isActive || version.retiredAt) return "WITHDRAWN" as const;
    if (version.effectiveAt.getTime() > now.getTime()) return "SCHEDULED" as const;
    if (version.endsAt && version.endsAt.getTime() <= now.getTime()) return "ENDED" as const;
    if (version.id === currentVersionId) return "CURRENT" as const;
    return "PREVIOUS" as const;
  }

  private draftSnapshot(draft: any) {
    return {
      id: draft.id,
      programmeId: draft.programmeId,
      baseVersionId: draft.baseVersionId,
      revision: draft.revision,
      status: draft.status,
      attributionWindowDays: draft.attributionWindowDays,
      holdDays: draft.holdDays,
      serviceExtensionDays: draft.serviceExtensionDays,
      newClientsOnly: draft.newClientsOnly,
      proposedEffectiveAt: draft.proposedEffectiveAt,
      endsAt: draft.endsAt,
      eligiblePlanIds: draft.eligiblePlanIds,
      changeReason: draft.changeReason,
      reviewReason: draft.reviewReason,
      approvalReason: draft.approvalReason,
      createdByUserId: draft.createdByUserId,
      updatedByUserId: draft.updatedByUserId,
      submittedByUserId: draft.submittedByUserId,
      approvedByUserId: draft.approvedByUserId,
      publishedByUserId: draft.publishedByUserId,
      submittedAt: draft.submittedAt,
      approvedAt: draft.approvedAt,
      discardedAt: draft.discardedAt,
      publishedAt: draft.publishedAt,
      publishedVersionId: draft.publishedVersion?.id ?? null,
      createdAt: draft.createdAt,
      updatedAt: draft.updatedAt,
    };
  }

  private referrerSnapshot(referrer: any) {
    return {
      id: referrer.id,
      reference: referrer.reference,
      businessId: referrer.businessId,
      displayName: referrer.displayName,
      email: referrer.email,
      phone: referrer.phone,
      status: referrer.status,
      revision: referrer.revision,
      notes: referrer.notes,
      suspendedAt: referrer.suspendedAt,
      suspensionReason: referrer.suspensionReason,
      archivedAt: referrer.archivedAt,
      archiveReason: referrer.archiveReason,
      business: referrer.business ? { id: referrer.business.id, name: referrer.business.name, lifecycleStatus: referrer.business.lifecycleStatus } : null,
      createdAt: referrer.createdAt,
      updatedAt: referrer.updatedAt,
    };
  }

  private codeSnapshot(code: any) {
    const now = new Date();
    return {
      id: code.id,
      programmeId: code.programmeId,
      referrerId: code.referrerId,
      code: code.normalizedCode,
      status: code.status,
      availability: code.status !== ReferralCodeStatus.ACTIVE ? code.status : code.startsAt.getTime() > now.getTime() ? "SCHEDULED" : code.expiresAt && code.expiresAt.getTime() <= now.getTime() ? "EXPIRED" : "AVAILABLE",
      startsAt: code.startsAt,
      expiresAt: code.expiresAt,
      suspendedAt: code.suspendedAt,
      suspensionReason: code.suspensionReason,
      archivedAt: code.archivedAt,
      archiveReason: code.archiveReason,
      programme: code.programme ? this.programmeIdentitySnapshot(code.programme) : null,
      referrer: code.referrer ? this.referrerSnapshot(code.referrer) : null,
      createdAt: code.createdAt,
      updatedAt: code.updatedAt,
    };
  }

  private referrerActionName(action: ReferrerTransition) {
    if (action === "SUSPEND") return "CUSTOMER_REFERRER_SUSPENDED";
    if (action === "RESTORE") return "CUSTOMER_REFERRER_RESTORED";
    return "CUSTOMER_REFERRER_ARCHIVED";
  }

  private referralCodeActionName(action: ReferralCodeTransition) {
    if (action === "SUSPEND") return "REFERRAL_CODE_SUSPENDED";
    if (action === "RESTORE") return "REFERRAL_CODE_RESTORED";
    return "REFERRAL_CODE_ARCHIVED";
  }

  private lifecyclePastTense(action: ReferrerTransition | ReferralCodeTransition) {
    if (action === "SUSPEND") return "suspended";
    if (action === "RESTORE") return "restored";
    return "archived";
  }

  private async nextReference(tx: TransactionClient, prefix: string, model: "referrer") {
    for (let attempt = 0; attempt < 20; attempt += 1) {
      const value = `${prefix}-${new Date().toISOString().slice(0, 7).replace("-", "")}-${randomBytes(4).toString("hex").toUpperCase()}`;
      const exists = model === "referrer" ? await tx.referrer.findUnique({ where: { reference: value }, select: { id: true } }) : null;
      if (!exists) return value;
    }
    throw new ConflictException("A unique reference could not be generated. Try again.");
  }

  private generateReferralCode(programmeCode: string) {
    const compact = programmeCode.replace(/[^A-Z0-9]/g, "").slice(0, 8) || "REF";
    return this.normalizeReferralCode(`${compact}-${randomBytes(4).toString("hex").toUpperCase()}`);
  }

  private normalizeProgrammeCode(value: string) {
    const code = String(value || "").trim().toUpperCase().replace(/[^A-Z0-9]+/g, "_").replace(/^_+|_+$/g, "").slice(0, 40);
    if (!code) throw new BadRequestException("Programme code is required.");
    return code;
  }

  private normalizeReferralCode(value: string) {
    const code = String(value || "").trim().toUpperCase().replace(/[^A-Z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 40);
    if (code.length < 4) throw new BadRequestException("Referral code must contain at least four letters or numbers.");
    return code;
  }

  private cleanRequired(value: unknown, message: string) {
    const clean = String(value ?? "").trim();
    if (!clean) throw new BadRequestException(message);
    return clean;
  }

  private cleanNullable(value: unknown, maxLength: number) {
    const clean = String(value ?? "").trim();
    return clean ? clean.slice(0, maxLength) : null;
  }

  private referralActivityCsv(
    items: Array<Record<string, unknown>>,
  ) {
    const columns = [
      "reference",
      "action",
      "entityType",
      "entityId",
      "programmeId",
      "referrerId",
      "codeId",
      "attributionId",
      "referralId",
      "actorEmail",
      "actorRole",
      "reason",
      "createdAt",
    ];
    const csvCell = (value: unknown) => {
      const text = value === null || value === undefined ? "" : String(value);
      const safe = /^[=+\-@\t\r]/.test(text) ? `'${text}` : text;
      return `"${safe.replace(/"/g, '""')}"`;
    };
    return [
      columns.map(csvCell).join(","),
      ...items.map((item) =>
        columns.map((column) => csvCell(item[column])).join(","),
      ),
    ].join("\r\n");
  }

  private parseDate(value: string, message: string) {
    const parsed = new Date(value);
    if (!Number.isFinite(parsed.getTime())) throw new BadRequestException(message);
    return parsed;
  }

  private requireConfirmation(actual: string, expected: string) {
    if (String(actual || "").trim() !== expected) throw new BadRequestException(`Typed confirmation must exactly match: ${expected}`);
  }

  private requireIdempotencyKey(value?: string) {
    const key = String(value || "").trim();
    if (key.length < 16 || key.length > 180) throw new BadRequestException("A stable Idempotency-Key of 16 to 180 characters is required.");
    return key;
  }

  private readableDraftStatus(status: ReferralProgrammeDraftStatus) {
    if (status === ReferralProgrammeDraftStatus.DRAFT) return "Edit";
    if (status === ReferralProgrammeDraftStatus.IN_REVIEW) return "Review";
    if (status === ReferralProgrammeDraftStatus.APPROVED) return "Approved";
    if (status === ReferralProgrammeDraftStatus.PUBLISHED) return "Published";
    return "Discarded";
  }

  private requestFingerprint(value: Record<string, unknown>) {
    return createHash("sha256").update(JSON.stringify(value)).digest("hex");
  }

  private toJson(value: unknown) {
    return JSON.parse(JSON.stringify(value));
  }

  private rethrowUniqueConflict(error: unknown, message: string): never | void {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") throw new ConflictException(message);
  }
}
