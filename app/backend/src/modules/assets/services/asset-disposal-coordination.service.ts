import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  AssetCustodyAssignmentStatus,
  AssetDisposalCaseStatus,
  AssetDisposalIntegrationStatus,
  AssetLifecycleStatus,
  FinanceFixedAssetDisposalStatus,
  PlatformModuleKey,
  Prisma,
} from '@prisma/client';
import { PrismaService } from '../../../database/prisma/prisma.service';
import { FinanceFixedAssetAuthorityService } from '../../finance/services/finance-fixed-asset-authority.service';
import {
  AssetDisposalActionDto,
  CreateAssetDisposalCaseDto,
  ReverseAssetDisposalDto,
} from '../dto/assets.dto';

export const ASSET_DISPOSAL_COORDINATION_CONTRACT_V1 =
  'FINANCE_COORDINATE_PHYSICAL_ASSET_DISPOSAL_V1' as const;

type Actor = {
  userId: string;
  email?: string | null;
  role?: string | null;
};

@Injectable()
export class AssetDisposalCoordinationService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly financeFixedAssets: FinanceFixedAssetAuthorityService,
  ) {}

  async list(businessId: string, assetId?: string) {
    return this.prisma.assetDisposalCase.findMany({
      where: {
        businessId,
        ...(assetId ? { assetId } : {}),
      },
      orderBy: { createdAt: 'desc' },
      take: 200,
    });
  }

  async status(businessId: string, assetId: string) {
    const asset = await this.requireAsset(businessId, assetId);
    await this.assertAssetsEnabled(businessId, asset.outletId || null);

    const current = await this.prisma.assetDisposalCase.findFirst({
      where: {
        businessId,
        assetId,
      },
      orderBy: { attemptNumber: 'desc' },
    });

    return {
      contractVersion: ASSET_DISPOSAL_COORDINATION_CONTRACT_V1,
      lifecycleStatus: asset.lifecycleStatus,
      current,
    };
  }

  async create(
    businessId: string,
    actor: Actor,
    assetId: string,
    dto: CreateAssetDisposalCaseDto,
  ) {
    this.assertActor(actor);

    const asset = await this.requireAsset(businessId, assetId);
    await this.assertAssetsEnabled(businessId, asset.outletId || null);

    const eligible =
      asset.lifecycleStatus === AssetLifecycleStatus.ACTIVE ||
      asset.lifecycleStatus === AssetLifecycleStatus.INACTIVE;

    if (!eligible) {
      throw new ConflictException(
        `Only ACTIVE or INACTIVE physical Assets can enter disposal. Current status: ${asset.lifecycleStatus}.`,
      );
    }

    if (
      dto.expectedAssetVersion !== undefined &&
      dto.expectedAssetVersion !== asset.version
    ) {
      throw new ConflictException(
        'Physical Asset changed concurrently. Refresh and retry.',
      );
    }

    await this.assertNoOpenTransfer(businessId, asset.id);

    const open = await this.prisma.assetDisposalCase.findFirst({
      where: { businessId, assetId: asset.id, openSlot: 'OPEN' },
    });
    if (open) {
      throw new ConflictException(
        'Physical Asset already has an open disposal case.',
      );
    }

    const latest = await this.prisma.assetDisposalCase.findFirst({
      where: { businessId, assetId: asset.id },
      orderBy: { attemptNumber: 'desc' },
      select: { attemptNumber: true },
    });

    const proceedsAmount = this.money(
      dto.proceedsAmount ?? '0',
      'proceedsAmount',
    );
    if (proceedsAmount.lessThan(0)) {
      throw new BadRequestException(
        'Disposal proceeds cannot be negative.',
      );
    }

    const row = await this.prisma.assetDisposalCase.create({
      data: {
        businessId,
        assetId: asset.id,
        attemptNumber: (latest?.attemptNumber ?? 0) + 1,
        method: dto.method,
        disposalDate: this.date(dto.disposalDate, 'disposalDate'),
        proceedsAmount,
        proceedsAccountId: this.optionalText(dto.proceedsAccountId, 120),
        note: this.optionalText(dto.note, 1000),
        preDisposalLifecycleStatus: asset.lifecycleStatus,
        createdById: actor.userId,
        createdByName: actor.email || null,
      },
    });

    await this.audit(
      businessId,
      asset.id,
      row.id,
      'ASSET_DISPOSAL_CASE_CREATED',
      actor,
      null,
      null,
      this.snapshot(row),
    );

    return {
      contractVersion: ASSET_DISPOSAL_COORDINATION_CONTRACT_V1,
      case: row,
    };
  }

  async submit(
    businessId: string,
    actor: Actor,
    caseId: string,
    dto: AssetDisposalActionDto,
  ) {
    this.assertActor(actor);

    const current = await this.requireCase(businessId, caseId);
    await this.assertAssetsEnabled(
      businessId,
      current.asset.outletId || null,
    );

    if (current.status === AssetDisposalCaseStatus.SUBMITTED) {
      return {
        contractVersion: ASSET_DISPOSAL_COORDINATION_CONTRACT_V1,
        integrationStatus: current.integrationStatus,
        case: current,
      };
    }
    if (current.status !== AssetDisposalCaseStatus.DRAFT) {
      throw new ConflictException(
        'Only a DRAFT disposal case can be submitted.',
      );
    }

    this.assertVersion(current.version, dto.expectedCaseVersion);
    await this.assertNoOpenTransfer(businessId, current.assetId);

    const accounting = await this.findAccountingLink(
      businessId,
      current.assetId,
    );
    const financeEnabled = await this.isFinanceEnabled(businessId);

    let financeRequired = false;
    let integrationStatus: AssetDisposalIntegrationStatus =
      financeEnabled
        ? AssetDisposalIntegrationStatus.NOT_LINKED
        : AssetDisposalIntegrationStatus.NOT_ENABLED;

    let financeDisposal: any = null;

    if (accounting) {
      financeRequired = true;

      if (financeEnabled) {
        financeDisposal = await this.ensureFinanceDisposalDraft(
          businessId,
          accounting.financeFixedAssetId,
          accounting.financeAssetCode,
          current,
          actor,
        );
        integrationStatus = this.financeStatus(financeDisposal.status);
      }
    }

    const updated = await this.prisma.assetDisposalCase.update({
      where: { id: current.id },
      data: {
        status: AssetDisposalCaseStatus.SUBMITTED,
        financeRequired,
        integrationStatus,
        financeLinkType: accounting?.linkType || null,
        financeFixedAssetId: accounting?.financeFixedAssetId || null,
        financeAssetCode: accounting?.financeAssetCode || null,
        financeDisposalId: financeDisposal?.id || null,
        financeDisposalNumber: financeDisposal?.disposalNumber || null,
        financeDisposalStatus: financeDisposal?.status || null,
        financeDisposalVersion: financeDisposal?.version ?? null,
        submittedAt: new Date(),
        submittedById: actor.userId,
        submittedByName: actor.email || null,
        lastError: null,
        version: { increment: 1 },
      },
    });

    await this.audit(
      businessId,
      current.assetId,
      current.id,
      'ASSET_DISPOSAL_CASE_SUBMITTED',
      actor,
      dto.reason,
      this.snapshot(current),
      this.snapshot(updated),
    );

    return {
      contractVersion: ASSET_DISPOSAL_COORDINATION_CONTRACT_V1,
      integrationStatus: updated.integrationStatus,
      case: updated,
    };
  }

  async approve(
    businessId: string,
    actor: Actor,
    caseId: string,
    dto: AssetDisposalActionDto,
  ) {
    this.assertApprovalActor(actor);

    const current = await this.requireCase(businessId, caseId);
    await this.assertAssetsEnabled(
      businessId,
      current.asset.outletId || null,
    );

    if (current.status === AssetDisposalCaseStatus.APPROVED) {
      return {
        contractVersion: ASSET_DISPOSAL_COORDINATION_CONTRACT_V1,
        integrationStatus: current.integrationStatus,
        case: current,
      };
    }
    if (current.status !== AssetDisposalCaseStatus.SUBMITTED) {
      throw new ConflictException(
        'Only a SUBMITTED disposal case can be approved.',
      );
    }

    this.assertVersion(current.version, dto.expectedCaseVersion);

    if (
      current.submittedById === actor.userId &&
      String(actor.role || '').toUpperCase() !== 'OWNER'
    ) {
      throw new ConflictException(
        'Asset disposal maker-checker requires a different approver. OWNER retains the governed override.',
      );
    }

    let integrationStatus = current.integrationStatus;
    let financeDisposalId = current.financeDisposalId;
    let financeDisposalNumber = current.financeDisposalNumber;
    let financeDisposalStatus = current.financeDisposalStatus;
    let financeDisposalVersion = current.financeDisposalVersion;

    if (current.financeRequired) {
      if (!await this.isFinanceEnabled(businessId)) {
        return {
          contractVersion: ASSET_DISPOSAL_COORDINATION_CONTRACT_V1,
          integrationStatus: AssetDisposalIntegrationStatus.NOT_ENABLED,
          case: current,
        };
      }

      if (!current.financeFixedAssetId || !current.financeAssetCode) {
        throw new ConflictException(
          'Finance-linked disposal is missing canonical fixed-asset identity.',
        );
      }

      const maker: Actor = {
        userId: current.submittedById || current.createdById,
        email: current.submittedByName || current.createdByName,
        role: 'ACCOUNTANT',
      };

      const draft = await this.ensureFinanceDisposalDraft(
        businessId,
        current.financeFixedAssetId,
        current.financeAssetCode,
        current,
        maker,
      );

      const approved =
        draft.status === FinanceFixedAssetDisposalStatus.APPROVED
          ? draft
          : await this.financeFixedAssets.approveDisposal(
              businessId,
              draft.id,
              {
                expectedVersion: draft.version,
                reason: dto.reason,
              },
              this.financeActor(actor, dto.reason),
            );

      integrationStatus = AssetDisposalIntegrationStatus.APPROVED;
      financeDisposalId = approved.id;
      financeDisposalNumber = approved.disposalNumber;
      financeDisposalStatus = approved.status;
      financeDisposalVersion = approved.version;
    }

    const updated = await this.prisma.assetDisposalCase.update({
      where: { id: current.id },
      data: {
        status: AssetDisposalCaseStatus.APPROVED,
        integrationStatus,
        financeDisposalId,
        financeDisposalNumber,
        financeDisposalStatus,
        financeDisposalVersion,
        approvedAt: new Date(),
        approvedById: actor.userId,
        approvedByName: actor.email || null,
        version: { increment: 1 },
      },
    });

    await this.audit(
      businessId,
      current.assetId,
      current.id,
      'ASSET_DISPOSAL_CASE_APPROVED',
      actor,
      dto.reason,
      this.snapshot(current),
      this.snapshot(updated),
    );

    return {
      contractVersion: ASSET_DISPOSAL_COORDINATION_CONTRACT_V1,
      integrationStatus: updated.integrationStatus,
      case: updated,
    };
  }

  async finalize(
    businessId: string,
    actor: Actor,
    caseId: string,
    dto: AssetDisposalActionDto,
  ) {
    this.assertApprovalActor(actor);

    const current = await this.requireCase(businessId, caseId);
    await this.assertAssetsEnabled(
      businessId,
      current.asset.outletId || null,
    );

    if (current.status === AssetDisposalCaseStatus.COMPLETED) {
      return {
        contractVersion: ASSET_DISPOSAL_COORDINATION_CONTRACT_V1,
        integrationStatus: current.integrationStatus,
        case: current,
        asset: current.asset,
      };
    }
    if (current.status !== AssetDisposalCaseStatus.APPROVED) {
      throw new ConflictException(
        'Only an APPROVED disposal case can be finalized.',
      );
    }

    this.assertVersion(current.version, dto.expectedCaseVersion);
    await this.assertNoOpenTransfer(businessId, current.assetId);

    let integrationStatus = current.integrationStatus;
    let financeDisposalStatus = current.financeDisposalStatus;
    let financeDisposalVersion = current.financeDisposalVersion;

    if (current.financeRequired) {
      if (!await this.isFinanceEnabled(businessId)) {
        return {
          contractVersion: ASSET_DISPOSAL_COORDINATION_CONTRACT_V1,
          integrationStatus: AssetDisposalIntegrationStatus.NOT_ENABLED,
          case: current,
        };
      }

      if (
        !current.financeFixedAssetId ||
        !current.financeAssetCode ||
        !current.financeDisposalId
      ) {
        throw new ConflictException(
          'Finance-linked disposal lacks canonical Finance disposal identity.',
        );
      }

      const financeDisposal = await this.currentFinanceDisposal(
        businessId,
        current.financeFixedAssetId,
        current.financeAssetCode,
      );

      if (
        !financeDisposal ||
        financeDisposal.id !== current.financeDisposalId
      ) {
        throw new ConflictException(
          'Canonical Finance disposal cannot be recovered.',
        );
      }

      const posted =
        financeDisposal.status === FinanceFixedAssetDisposalStatus.POSTED
          ? financeDisposal
          : await this.financeFixedAssets.postDisposal(
              businessId,
              financeDisposal.id,
              {
                expectedVersion: financeDisposal.version,
                reason: dto.reason,
              },
              this.financeActor(actor, dto.reason),
            );

      integrationStatus = AssetDisposalIntegrationStatus.POSTED;
      financeDisposalStatus = posted.status;
      financeDisposalVersion = posted.version;
    }

    const result = await this.prisma.$transaction(async (tx) => {
      const asset = await tx.asset.findFirst({
        where: { id: current.assetId, businessId },
      });
      if (!asset) {
        throw new NotFoundException(
          'Physical Asset not found during disposal finalization.',
        );
      }

      if (
        asset.lifecycleStatus !== AssetLifecycleStatus.ACTIVE &&
        asset.lifecycleStatus !== AssetLifecycleStatus.INACTIVE &&
        asset.lifecycleStatus !== AssetLifecycleStatus.DISPOSED
      ) {
        throw new ConflictException(
          `Physical Asset lifecycle changed before disposal finalization: ${asset.lifecycleStatus}.`,
        );
      }

      if (asset.lifecycleStatus !== AssetLifecycleStatus.DISPOSED) {
        await tx.asset.update({
          where: { id: asset.id },
          data: {
            lifecycleStatus: AssetLifecycleStatus.DISPOSED,
            disposedAt: current.disposalDate,
            version: { increment: 1 },
          },
        });

        await tx.assetCustodyAssignment.updateMany({
          where: {
            businessId,
            assetId: asset.id,
            status: AssetCustodyAssignmentStatus.ACTIVE,
            activeSlot: 'ACTIVE',
          },
          data: {
            status: AssetCustodyAssignmentStatus.ENDED,
            activeSlot: null,
            endedAt: new Date(),
            endedById: actor.userId,
            endedReason: `Asset disposed: ${dto.reason}`,
            version: { increment: 1 },
          },
        });
      }

      const updatedCase = await tx.assetDisposalCase.update({
        where: { id: current.id },
        data: {
          status: AssetDisposalCaseStatus.COMPLETED,
          openSlot: null,
          integrationStatus,
          financeDisposalStatus,
          financeDisposalVersion,
          completedAt: new Date(),
          completedById: actor.userId,
          completedByName: actor.email || null,
          version: { increment: 1 },
        },
      });

      const updatedAsset = await tx.asset.findUniqueOrThrow({
        where: { id: asset.id },
      });

      return { updatedCase, updatedAsset };
    });

    await this.audit(
      businessId,
      current.assetId,
      current.id,
      'ASSET_DISPOSAL_FINALIZED',
      actor,
      dto.reason,
      this.snapshot(current),
      this.snapshot(result.updatedCase),
    );

    return {
      contractVersion: ASSET_DISPOSAL_COORDINATION_CONTRACT_V1,
      integrationStatus: result.updatedCase.integrationStatus,
      case: result.updatedCase,
      asset: result.updatedAsset,
    };
  }

  async cancel(
    businessId: string,
    actor: Actor,
    caseId: string,
    dto: AssetDisposalActionDto,
  ) {
    this.assertActor(actor);

    const current = await this.requireCase(businessId, caseId);
    await this.assertAssetsEnabled(
      businessId,
      current.asset.outletId || null,
    );

    if (current.status === AssetDisposalCaseStatus.CANCELLED) {
      return {
        contractVersion: ASSET_DISPOSAL_COORDINATION_CONTRACT_V1,
        integrationStatus: current.integrationStatus,
        case: current,
      };
    }

    const finalState =
      current.status === AssetDisposalCaseStatus.COMPLETED ||
      current.status === AssetDisposalCaseStatus.REVERSED;

    if (finalState) {
      throw new ConflictException(
        'Cancel is unavailable after physical disposal finalization. Use governed reversal.',
      );
    }

    this.assertVersion(current.version, dto.expectedCaseVersion);

    let integrationStatus = current.integrationStatus;
    let financeDisposalStatus = current.financeDisposalStatus;
    let financeDisposalVersion = current.financeDisposalVersion;

    if (
      current.financeRequired &&
      current.financeFixedAssetId &&
      current.financeAssetCode
    ) {
      const financeDisposal = await this.currentFinanceDisposal(
        businessId,
        current.financeFixedAssetId,
        current.financeAssetCode,
      );

      if (
        financeDisposal?.status === FinanceFixedAssetDisposalStatus.POSTED
      ) {
        throw new ConflictException(
          'Finance disposal is already POSTED. Recover physical finalization and use governed reversal.',
        );
      }

      if (
        financeDisposal &&
        (
          financeDisposal.status === FinanceFixedAssetDisposalStatus.DRAFT ||
          financeDisposal.status === FinanceFixedAssetDisposalStatus.APPROVED
        )
      ) {
        const cancelled = await this.financeFixedAssets.cancelDisposal(
          businessId,
          financeDisposal.id,
          {
            expectedVersion: financeDisposal.version,
            reason: dto.reason,
          },
          this.financeActor(actor, dto.reason),
        );

        integrationStatus = AssetDisposalIntegrationStatus.CANCELLED;
        financeDisposalStatus = cancelled.status;
        financeDisposalVersion = cancelled.version;
      }
    }

    const updated = await this.prisma.assetDisposalCase.update({
      where: { id: current.id },
      data: {
        status: AssetDisposalCaseStatus.CANCELLED,
        openSlot: null,
        integrationStatus,
        financeDisposalStatus,
        financeDisposalVersion,
        cancelledAt: new Date(),
        cancelledById: actor.userId,
        cancelledByName: actor.email || null,
        cancellationReason: dto.reason,
        version: { increment: 1 },
      },
    });

    await this.audit(
      businessId,
      current.assetId,
      current.id,
      'ASSET_DISPOSAL_CANCELLED',
      actor,
      dto.reason,
      this.snapshot(current),
      this.snapshot(updated),
    );

    return {
      contractVersion: ASSET_DISPOSAL_COORDINATION_CONTRACT_V1,
      integrationStatus: updated.integrationStatus,
      case: updated,
    };
  }

  async reverse(
    businessId: string,
    actor: Actor,
    caseId: string,
    dto: ReverseAssetDisposalDto,
  ) {
    this.assertApprovalActor(actor);

    const current = await this.requireCase(businessId, caseId);
    await this.assertAssetsEnabled(
      businessId,
      current.asset.outletId || null,
    );

    if (current.status === AssetDisposalCaseStatus.REVERSED) {
      return {
        contractVersion: ASSET_DISPOSAL_COORDINATION_CONTRACT_V1,
        integrationStatus: current.integrationStatus,
        case: current,
        asset: current.asset,
      };
    }
    if (current.status !== AssetDisposalCaseStatus.COMPLETED) {
      throw new ConflictException(
        'Only a COMPLETED physical disposal can be reversed.',
      );
    }

    this.assertVersion(current.version, dto.expectedCaseVersion);
    const postingDate = this.date(dto.postingDate, 'postingDate');

    let integrationStatus = current.integrationStatus;
    let financeDisposalStatus = current.financeDisposalStatus;
    let financeDisposalVersion = current.financeDisposalVersion;

    if (current.financeRequired) {
      if (!await this.isFinanceEnabled(businessId)) {
        return {
          contractVersion: ASSET_DISPOSAL_COORDINATION_CONTRACT_V1,
          integrationStatus: AssetDisposalIntegrationStatus.NOT_ENABLED,
          case: current,
        };
      }

      if (
        !current.financeFixedAssetId ||
        !current.financeAssetCode ||
        !current.financeDisposalId
      ) {
        throw new ConflictException(
          'Completed Finance-linked disposal lacks canonical Finance identity.',
        );
      }

      const financeDisposal = await this.currentFinanceDisposal(
        businessId,
        current.financeFixedAssetId,
        current.financeAssetCode,
      );

      if (
        !financeDisposal ||
        financeDisposal.id !== current.financeDisposalId
      ) {
        throw new ConflictException(
          'Canonical Finance disposal cannot be recovered.',
        );
      }

      const reversed =
        financeDisposal.status === FinanceFixedAssetDisposalStatus.REVERSED
          ? financeDisposal
          : await this.financeFixedAssets.reverseDisposal(
              businessId,
              financeDisposal.id,
              {
                expectedVersion: financeDisposal.version,
                reason: dto.reason,
                postingDate,
              },
              this.financeActor(actor, dto.reason),
            );

      integrationStatus = AssetDisposalIntegrationStatus.REVERSED;
      financeDisposalStatus = reversed.status;
      financeDisposalVersion = reversed.version;
    }

    const result = await this.prisma.$transaction(async (tx) => {
      const asset = await tx.asset.findFirst({
        where: { id: current.assetId, businessId },
      });
      if (!asset) {
        throw new NotFoundException(
          'Physical Asset not found during disposal reversal.',
        );
      }
      if (asset.lifecycleStatus !== AssetLifecycleStatus.DISPOSED) {
        throw new ConflictException(
          `Physical Asset is not DISPOSED. Current status: ${asset.lifecycleStatus}.`,
        );
      }

      const restoredAsset = await tx.asset.update({
        where: { id: asset.id },
        data: {
          lifecycleStatus: current.preDisposalLifecycleStatus,
          disposedAt: null,
          version: { increment: 1 },
        },
      });

      const reversedCase = await tx.assetDisposalCase.update({
        where: { id: current.id },
        data: {
          status: AssetDisposalCaseStatus.REVERSED,
          integrationStatus,
          financeDisposalStatus,
          financeDisposalVersion,
          reversedAt: new Date(),
          reversedById: actor.userId,
          reversedByName: actor.email || null,
          reversalReason: dto.reason,
          reversalPostingDate: postingDate,
          version: { increment: 1 },
        },
      });

      return { restoredAsset, reversedCase };
    });

    await this.audit(
      businessId,
      current.assetId,
      current.id,
      'ASSET_DISPOSAL_REVERSED',
      actor,
      dto.reason,
      this.snapshot(current),
      this.snapshot(result.reversedCase),
    );

    return {
      contractVersion: ASSET_DISPOSAL_COORDINATION_CONTRACT_V1,
      integrationStatus: result.reversedCase.integrationStatus,
      case: result.reversedCase,
      asset: result.restoredAsset,
    };
  }

  private async ensureFinanceDisposalDraft(
    businessId: string,
    financeFixedAssetId: string,
    financeAssetCode: string,
    current: any,
    actor: Actor,
  ) {
    const existing = await this.currentFinanceDisposal(
      businessId,
      financeFixedAssetId,
      financeAssetCode,
    );

    if (existing) {
      if (
        existing.disposalDate.toISOString() !== current.disposalDate.toISOString() ||
        new Prisma.Decimal(existing.proceedsAmount).toFixed(2) !==
          current.proceedsAmount.toFixed(2) ||
        (existing.proceedsAccountId || null) !==
          (current.proceedsAccountId || null)
      ) {
        throw new ConflictException(
          'Existing canonical Finance disposal does not match this physical disposal case.',
        );
      }

      if (
        existing.status === FinanceFixedAssetDisposalStatus.CANCELLED ||
        existing.status === FinanceFixedAssetDisposalStatus.REVERSED
      ) {
        throw new ConflictException(
          `Existing Finance disposal is ${existing.status}; prepare a new physical disposal attempt.`,
        );
      }

      return existing;
    }

    return this.financeFixedAssets.createDisposal(
      businessId,
      financeFixedAssetId,
      {
        disposalDate: current.disposalDate,
        proceedsAmount: current.proceedsAmount.toFixed(2),
        proceedsAccountId: current.proceedsAccountId || undefined,
        note: current.note || `Physical Asset disposal ${current.id}`,
      },
      this.financeActor(actor, 'Physical Asset disposal submission'),
    );
  }

  private async currentFinanceDisposal(
    businessId: string,
    financeFixedAssetId: string,
    financeAssetCode: string,
  ) {
    const rows = await this.financeFixedAssets.list(
      businessId,
      { search: financeAssetCode },
    );

    const financeAsset = rows.find(
      (row: any) => row.id === financeFixedAssetId,
    );

    return financeAsset?.activeDisposal || null;
  }

  private async findAccountingLink(
    businessId: string,
    assetId: string,
  ) {
    const normal = await this.prisma.assetFinancialLink.findFirst({
      where: {
        businessId,
        assetId,
        activeSlot: 'ACTIVE',
        status: 'ACTIVE_LINKED',
        financeFixedAssetId: { not: null },
      },
      select: {
        financeFixedAssetId: true,
        financeAssetCode: true,
      },
    });

    const opening = await this.prisma.assetOpeningFinancialLink.findFirst({
      where: {
        businessId,
        activatedAssetId: assetId,
        activeSlot: 'ACTIVE',
        status: 'ACTIVE',
        financeFixedAssetId: { not: null },
      },
      select: {
        financeFixedAssetId: true,
        financeAssetCode: true,
      },
    });

    if (normal && opening) {
      throw new ConflictException(
        'Physical Asset has multiple active Finance fixed-asset links. Resolve accounting identity before disposal.',
      );
    }

    if (normal?.financeFixedAssetId) {
      return {
        linkType: 'NORMAL',
        financeFixedAssetId: normal.financeFixedAssetId,
        financeAssetCode: normal.financeAssetCode,
      };
    }

    if (opening?.financeFixedAssetId) {
      return {
        linkType: 'OPENING',
        financeFixedAssetId: opening.financeFixedAssetId,
        financeAssetCode: opening.financeAssetCode,
      };
    }

    return null;
  }

  private async requireAsset(businessId: string, assetId: string) {
    const asset = await this.prisma.asset.findFirst({
      where: { id: assetId, businessId },
    });
    if (!asset) {
      throw new NotFoundException('Physical Asset not found.');
    }
    return asset;
  }

  private async requireCase(businessId: string, caseId: string) {
    const row = await this.prisma.assetDisposalCase.findFirst({
      where: { id: caseId, businessId },
      include: { asset: true },
    });
    if (!row) {
      throw new NotFoundException('Asset disposal case not found.');
    }
    return row;
  }

  private async assertNoOpenTransfer(
    businessId: string,
    assetId: string,
  ) {
    const transfer = await this.prisma.assetTransfer.findFirst({
      where: { businessId, assetId, openSlot: 'OPEN' },
      select: { transferNumber: true },
    });
    if (transfer) {
      throw new ConflictException(
        `Asset has open transfer ${transfer.transferNumber}. Complete or cancel transfer before disposal.`,
      );
    }
  }

  private async assertAssetsEnabled(
    businessId: string,
    outletId: string | null,
  ) {
    const setting = await this.prisma.businessModuleSetting.findUnique({
      where: {
        businessId_moduleKey: {
          businessId,
          moduleKey: PlatformModuleKey.ASSETS,
        },
      },
      select: { isEnabled: true },
    });

    if (!setting?.isEnabled) {
      throw new ForbiddenException(
        'Assets module is not enabled for this business.',
      );
    }

    if (outletId) {
      const outletSetting = await this.prisma.outletModuleSetting.findUnique({
        where: {
          outletId_moduleKey: {
            outletId,
            moduleKey: PlatformModuleKey.ASSETS,
          },
        },
        select: { businessId: true, isEnabled: true },
      });

      if (
        outletSetting &&
        (
          outletSetting.businessId !== businessId ||
          !outletSetting.isEnabled
        )
      ) {
        throw new ForbiddenException(
          'Assets module is not enabled for this outlet.',
        );
      }
    }
  }

  private async isFinanceEnabled(businessId: string) {
    const setting = await this.prisma.businessModuleSetting.findUnique({
      where: {
        businessId_moduleKey: {
          businessId,
          moduleKey: PlatformModuleKey.FINANCE_CORE,
        },
      },
      select: { isEnabled: true },
    });
    return setting?.isEnabled === true;
  }

  private financeStatus(value: unknown) {
    switch (String(value || '').toUpperCase()) {
      case 'DRAFT':
        return AssetDisposalIntegrationStatus.DRAFT;
      case 'APPROVED':
        return AssetDisposalIntegrationStatus.APPROVED;
      case 'POSTED':
        return AssetDisposalIntegrationStatus.POSTED;
      case 'CANCELLED':
        return AssetDisposalIntegrationStatus.CANCELLED;
      case 'REVERSED':
        return AssetDisposalIntegrationStatus.REVERSED;
      default:
        return AssetDisposalIntegrationStatus.ERROR;
    }
  }

  private assertActor(actor: Actor) {
    if (!actor.userId) {
      throw new ForbiddenException(
        'Asset disposal actor is required.',
      );
    }
  }

  private assertApprovalActor(actor: Actor) {
    if (
      String(actor.role || '').toUpperCase() !== 'OWNER' &&
      String(actor.role || '').toUpperCase() !== 'MANAGER' &&
      String(actor.role || '').toUpperCase() !== 'ACCOUNTANT'
    ) {
      throw new ForbiddenException(
        'Asset disposal approval/finalization/reversal requires OWNER, MANAGER, or ACCOUNTANT authority.',
      );
    }
  }

  private financeActor(actor: Actor, reason?: string) {
    return {
      actorUserId: actor.userId,
      actorName: actor.email || undefined,
      actorRole: actor.role || undefined,
      reason: reason || undefined,
    };
  }

  private assertVersion(actual: number, expected?: number) {
    if (expected !== undefined && actual !== expected) {
      throw new ConflictException(
        'Asset disposal case changed concurrently. Refresh and retry.',
      );
    }
  }

  private date(value: unknown, label: string) {
    const parsed = new Date(String(value ?? ''));
    if (Number.isNaN(parsed.getTime())) {
      throw new BadRequestException(`${label} is invalid.`);
    }
    return parsed;
  }

  private money(value: unknown, label: string) {
    try {
      const amount = new Prisma.Decimal(
        String(value ?? ''),
      ).toDecimalPlaces(2);
      if (!amount.isFinite()) {
        throw new Error('not finite');
      }
      return amount;
    } catch {
      throw new BadRequestException(`${label} is invalid.`);
    }
  }

  private optionalText(value: unknown, max: number) {
    const text = String(value ?? '').trim().slice(0, max);
    return text || null;
  }

  private snapshot(row: any) {
    return {
      id: row.id,
      assetId: row.assetId,
      attemptNumber: row.attemptNumber,
      status: row.status,
      method: row.method,
      disposalDate: row.disposalDate,
      proceedsAmount:
        row.proceedsAmount?.toString?.() ?? String(row.proceedsAmount),
      financeRequired: row.financeRequired,
      integrationStatus: row.integrationStatus,
      financeFixedAssetId: row.financeFixedAssetId,
      financeDisposalId: row.financeDisposalId,
      financeDisposalStatus: row.financeDisposalStatus,
      version: row.version,
    };
  }

  private async audit(
    businessId: string,
    assetId: string,
    entityId: string,
    eventType: string,
    actor: Actor,
    reason?: string | null,
    beforeSnapshot?: unknown,
    afterSnapshot?: unknown,
  ) {
    await this.prisma.assetAuditEvent.create({
      data: {
        businessId,
        assetId,
        entityType: 'ASSET_DISPOSAL_CASE',
        entityId,
        eventType,
        actorUserId: actor.userId,
        reason: reason || null,
        beforeSnapshot:
          beforeSnapshot
            ? beforeSnapshot as Prisma.InputJsonValue
            : undefined,
        afterSnapshot:
          afterSnapshot
            ? afterSnapshot as Prisma.InputJsonValue
            : undefined,
        sourceModule: 'ASSETS',
        sourceReference: ASSET_DISPOSAL_COORDINATION_CONTRACT_V1,
      },
    });
  }
}
