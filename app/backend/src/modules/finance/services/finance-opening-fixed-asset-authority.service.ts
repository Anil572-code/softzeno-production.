import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import {
  FinanceAccountStatus,
  FinanceFixedAssetDepreciationMethod,
  FinanceFixedAssetDepreciationRunStatus,
  FinanceFixedAssetDisposalStatus,
  FinanceFixedAssetOriginType,
  FinanceFixedAssetStatus,
  FinanceOpeningBalanceStatus,
  Prisma,
} from "@prisma/client";
import { PrismaService } from "../../../database/prisma/prisma.service";
import { FINANCE_ACCOUNT_ROLES } from "../constants/finance-foundation.constants";
import { FINANCE_FIXED_ASSET_ACTIONS } from "../constants/finance-fixed-asset.constants";
import { FinanceOpeningBalanceAuthorityService } from "./finance-opening-balance-authority.service";

export const FINANCE_REGISTER_OPENING_FIXED_ASSET_V1 =
  "FINANCE_REGISTER_OPENING_FIXED_ASSET_V1" as const;

export type FinanceOpeningFixedAssetActor = {
  actorUserId?: string;
  actorName?: string;
  actorRole?: string;
  reason?: string;
};

export type FinanceOpeningFixedAssetPrepareInput = {
  openingLineId: string;
  requestFingerprint: string;
  batchNumber: string;
  assetCode: string;
  name: string;
  category?: string;
  description?: string;
  fiscalYearId: string;
  accountingPeriodId: string;
  cutoverDate: Date;
  acquisitionDate: Date;
  depreciationResumeDate: Date;
  acquisitionCost: Prisma.Decimal;
  openingAccumulatedDepreciation: Prisma.Decimal;
  residualValue: Prisma.Decimal;
  depreciationMethod: FinanceFixedAssetDepreciationMethod;
  remainingUsefulLifeMonths: number;
  annualRatePercent: Prisma.Decimal | null;
};

type RoleAccount = {
  id: string;
  code: string;
  name: string;
};

@Injectable()
export class FinanceOpeningFixedAssetAuthorityService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly openingBalances: FinanceOpeningBalanceAuthorityService,
  ) {}

  async prepare(
    businessId: string,
    input: FinanceOpeningFixedAssetPrepareInput,
    actor: FinanceOpeningFixedAssetActor,
  ) {
    this.requireActor(actor);
    this.validateEconomics(input);

    const sourceDescription = this.sourceDescription(
      input.openingLineId,
      input.requestFingerprint,
    );

    const existing = await this.prisma.financeOpeningBalanceBatch.findFirst({
      where: {
        businessId,
        batchNumber: input.batchNumber,
      },
    });

    if (existing) {
      this.assertOwnedBatch(
        existing.sourceDescription,
        input.openingLineId,
        input.requestFingerprint,
      );

      if (
        existing.status === FinanceOpeningBalanceStatus.CANCELLED ||
        existing.status === FinanceOpeningBalanceStatus.REVERSED
      ) {
        throw new ConflictException(
          `Existing I9 Finance opening batch is ${existing.status}; create a new Assets opening-Finance attempt.`,
        );
      }

      if (existing.status === FinanceOpeningBalanceStatus.DRAFT) {
        const validated = await this.openingBalances.validateBatch(
          businessId,
          existing.id,
          { expectedVersion: existing.version },
          actor,
        );
        return {
          batch: validated,
          recovered: true,
        };
      }

      return {
        batch: existing,
        recovered: true,
      };
    }

    const [fixedAssets, accumulated, clearing] = await Promise.all([
      this.roleAccount(
        businessId,
        FINANCE_ACCOUNT_ROLES.FIXED_ASSETS,
      ),
      this.roleAccount(
        businessId,
        FINANCE_ACCOUNT_ROLES.ACCUMULATED_DEPRECIATION,
      ),
      this.roleAccount(
        businessId,
        FINANCE_ACCOUNT_ROLES.OPENING_BALANCE_CLEARING,
      ),
    ]);

    const lines: Array<{
      accountId: string;
      description: string;
      debitAmount?: string;
      creditAmount?: string;
      sourceReference?: string;
      metadata?: Record<string, unknown>;
    }> = [
      {
        accountId: fixedAssets.id,
        description: `Opening historical cost · ${input.assetCode} · ${input.name}`,
        debitAmount: input.acquisitionCost.toFixed(2),
        sourceReference: this.sourceRef("COST", input.openingLineId),
        metadata: this.lineMetadata(
          input,
          "HISTORICAL_COST",
        ),
      },
    ];

    if (input.openingAccumulatedDepreciation.greaterThan(0)) {
      lines.push({
        accountId: accumulated.id,
        description: `Opening accumulated depreciation · ${input.assetCode} · ${input.name}`,
        creditAmount: input.openingAccumulatedDepreciation.toFixed(2),
        sourceReference: this.sourceRef("ACCUM", input.openingLineId),
        metadata: this.lineMetadata(
          input,
          "OPENING_ACCUMULATED_DEPRECIATION",
        ),
      });
    }

    const carrying = input.acquisitionCost
      .minus(input.openingAccumulatedDepreciation)
      .toDecimalPlaces(2);

    lines.push({
      accountId: clearing.id,
      description: `Opening carrying amount · ${input.assetCode} · ${input.name}`,
      creditAmount: carrying.toFixed(2),
      sourceReference: this.sourceRef("CLEARING", input.openingLineId),
      metadata: this.lineMetadata(
        input,
        "OPENING_CARRYING_AMOUNT",
      ),
    });

    const draft = await this.openingBalances.createDraft(
      businessId,
      {
        batchNumber: input.batchNumber,
        fiscalYearId: input.fiscalYearId,
        accountingPeriodId: input.accountingPeriodId,
        cutoverDate: input.cutoverDate.toISOString(),
        sourceDescription,
        lines,
      },
      actor,
    );

    const validated = await this.openingBalances.validateBatch(
      businessId,
      draft.id,
      { expectedVersion: draft.version },
      actor,
    );

    return {
      batch: validated,
      recovered: false,
    };
  }

  async finalize(
    businessId: string,
    input: FinanceOpeningFixedAssetPrepareInput & {
      financeOpeningBalanceBatchId: string;
    },
    actor: FinanceOpeningFixedAssetActor,
  ) {
    this.requireActor(actor);
    this.validateEconomics(input);

    let batch = await this.openingBalances.getRequired(
      businessId,
      input.financeOpeningBalanceBatchId,
    );

    this.assertOwnedBatch(
      batch.sourceDescription,
      input.openingLineId,
      input.requestFingerprint,
    );

    if (
      batch.status === FinanceOpeningBalanceStatus.CANCELLED ||
      batch.status === FinanceOpeningBalanceStatus.REVERSED
    ) {
      throw new ConflictException(
        `I9 Finance opening batch is ${batch.status} and cannot be finalized.`,
      );
    }

    if (batch.status === FinanceOpeningBalanceStatus.DRAFT) {
      await this.openingBalances.validateBatch(
        businessId,
        batch.id,
        { expectedVersion: batch.version },
        actor,
      );
      batch = await this.openingBalances.getRequired(
        businessId,
        batch.id,
      );
    }

    if (
      batch.createdById &&
      batch.createdById === actor.actorUserId
    ) {
      throw new ConflictException(
        "ASSET-I9 maker-checker control requires a different authorized user to approve/finalize opening fixed-asset accounting.",
      );
    }

    if (batch.status === FinanceOpeningBalanceStatus.VALIDATED) {
      await this.openingBalances.approve(
        businessId,
        batch.id,
        { expectedVersion: batch.version },
        actor,
      );
      batch = await this.openingBalances.getRequired(
        businessId,
        batch.id,
      );
    }

    if (
      batch.approvedById &&
      batch.createdById &&
      batch.approvedById === batch.createdById
    ) {
      throw new ConflictException(
        "ASSET-I9 maker-checker verification failed: the Finance opening batch was approved by its maker.",
      );
    }

    if (batch.status === FinanceOpeningBalanceStatus.APPROVED) {
      await this.openingBalances.post(
        businessId,
        batch.id,
        { expectedVersion: batch.version },
        actor,
      );
      batch = await this.openingBalances.getRequired(
        businessId,
        batch.id,
      );
    }

    if (
      batch.status !== FinanceOpeningBalanceStatus.POSTED ||
      !batch.postedJournalId
    ) {
      throw new ConflictException(
        `ASSET-I9 Finance opening batch must be POSTED before fixed-asset registration; current status=${batch.status}.`,
      );
    }

    const postedJournalId = batch.postedJournalId;
    const postedOpeningBatchId = batch.id;

    return this.prisma.$transaction(async (tx) => {
      const existingByBatch = await tx.financeFixedAsset.findFirst({
        where: {
          businessId,
          openingBalanceBatchId: postedOpeningBatchId,
        },
      });

      if (existingByBatch) {
        this.assertExistingAssetMatches(
          existingByBatch,
          input,
        );
        if (existingByBatch.status === FinanceFixedAssetStatus.REVERSED) {
          throw new ConflictException(
            "Opening Finance fixed asset was already reversed and cannot be re-finalized.",
          );
        }
        return existingByBatch;
      }

      const duplicateCode = await tx.financeFixedAsset.findFirst({
        where: {
          businessId,
          assetCode: input.assetCode,
        },
      });
      if (duplicateCode) {
        throw new ConflictException(
          `Finance fixed asset code ${input.assetCode} already exists and is not linked to this opening batch.`,
        );
      }

      const [fixedAssets, accumulated, clearing] = await Promise.all([
        this.roleAccountTx(
          tx,
          businessId,
          FINANCE_ACCOUNT_ROLES.FIXED_ASSETS,
        ),
        this.roleAccountTx(
          tx,
          businessId,
          FINANCE_ACCOUNT_ROLES.ACCUMULATED_DEPRECIATION,
        ),
        this.roleAccountTx(
          tx,
          businessId,
          FINANCE_ACCOUNT_ROLES.OPENING_BALANCE_CLEARING,
        ),
      ]);

      const journal = await tx.financeJournal.findFirst({
        where: {
          id: postedJournalId,
          businessId,
          status: "POSTED",
          sourceDocumentType: "OPENING_BALANCE",
          sourceDocumentId: batch.id,
        },
      });
      if (!journal) {
        throw new ConflictException(
          "Posted ASSET-I9 opening journal is missing or no longer canonical.",
        );
      }

      const journalLines = await tx.financeJournalLine.findMany({
        where: {
          journalId: journal.id,
        },
        include: {
          dimensions: true,
        },
        orderBy: {
          lineNumber: "asc",
        },
      });

      const costLine = journalLines.find(
        (line) =>
          line.accountId === fixedAssets.id &&
          line.sourceLineRef ===
            this.sourceRef("COST", input.openingLineId),
      );
      if (
        !costLine ||
        !costLine.debitAmount.equals(input.acquisitionCost) ||
        !costLine.creditAmount.equals(0)
      ) {
        throw new ConflictException(
          "Posted opening historical-cost line does not match the I9 fixed-asset request.",
        );
      }

      const accumulationLine = journalLines.find(
        (line) =>
          line.accountId === accumulated.id &&
          line.sourceLineRef ===
            this.sourceRef("ACCUM", input.openingLineId),
      );

      if (input.openingAccumulatedDepreciation.greaterThan(0)) {
        if (
          !accumulationLine ||
          !accumulationLine.creditAmount.equals(
            input.openingAccumulatedDepreciation,
          ) ||
          !accumulationLine.debitAmount.equals(0)
        ) {
          throw new ConflictException(
            "Posted opening accumulated-depreciation line does not match the I9 fixed-asset request.",
          );
        }
      } else if (accumulationLine) {
        throw new ConflictException(
          "Unexpected accumulated-depreciation opening line exists for a zero-seed request.",
        );
      }

      const carrying = input.acquisitionCost
        .minus(input.openingAccumulatedDepreciation)
        .toDecimalPlaces(2);

      const clearingLine = journalLines.find(
        (line) =>
          line.accountId === clearing.id &&
          line.sourceLineRef ===
            this.sourceRef("CLEARING", input.openingLineId),
      );
      if (
        !clearingLine ||
        !clearingLine.creditAmount.equals(carrying) ||
        !clearingLine.debitAmount.equals(0)
      ) {
        throw new ConflictException(
          "Posted opening carrying-amount line does not match the I9 fixed-asset request.",
        );
      }

      const asset = await tx.financeFixedAsset.create({
        data: {
          businessId,
          assetCode: input.assetCode,
          name: input.name,
          category: input.category?.trim() || null,
          description: input.description?.trim() || null,
          status: FinanceFixedAssetStatus.ACTIVE,
          originType: FinanceFixedAssetOriginType.OPENING,
          openingBalanceBatchId: postedOpeningBatchId,
          openingAccumulatedDepreciation:
            input.openingAccumulatedDepreciation,
          openingCarryingAmount: carrying,
          openingRegisteredAt: new Date(),
          sourceJournalId: journal.id,
          sourceJournalLineId: costLine.id,
          sourceJournalNumber: journal.journalNumber,
          sourceDocumentType: journal.sourceDocumentType,
          sourceDocumentId: journal.sourceDocumentId,
          sourceDocumentNumber: journal.sourceDocumentNumber,
          acquisitionDate: input.acquisitionDate,
          capitalizationDate: journal.postingDate,
          depreciationStartDate: input.depreciationResumeDate,
          acquisitionCost: input.acquisitionCost,
          residualValue: input.residualValue,
          depreciationMethod: input.depreciationMethod,
          usefulLifeMonths: input.remainingUsefulLifeMonths,
          annualRatePercent: input.annualRatePercent,
          dimensionSnapshot: costLine.dimensions.map((binding) => ({
            dimensionId: binding.dimensionId,
            dimensionType: String(binding.dimensionType),
          })) as unknown as Prisma.InputJsonValue,
          activatedAt: new Date(),
          activatedById: actor.actorUserId,
          activatedByName: actor.actorName,
          createdById: batch.createdById,
          createdByName: batch.createdByName,
        },
      });

      await this.audit(
        tx,
        businessId,
        asset.id,
        FINANCE_FIXED_ASSET_ACTIONS.OPENING_REGISTERED,
        actor,
        null,
        {
          assetCode: asset.assetCode,
          status: asset.status,
          originType: asset.originType,
          openingBalanceBatchId: asset.openingBalanceBatchId,
          acquisitionCost: asset.acquisitionCost.toFixed(2),
          openingAccumulatedDepreciation:
            asset.openingAccumulatedDepreciation.toFixed(2),
          openingCarryingAmount:
            asset.openingCarryingAmount?.toFixed(2) ?? null,
          depreciationStartDate:
            asset.depreciationStartDate.toISOString(),
          remainingUsefulLifeMonths:
            asset.usefulLifeMonths,
          sourceJournalId: asset.sourceJournalId,
          sourceJournalLineId: asset.sourceJournalLineId,
        },
        {
          contractVersion:
            FINANCE_REGISTER_OPENING_FIXED_ASSET_V1,
          openingLineId: input.openingLineId,
          requestFingerprint: input.requestFingerprint,
          makerUserId: batch.createdById,
          checkerUserId: actor.actorUserId,
        },
      );

      return asset;
    });
  }

  async cancel(
    businessId: string,
    input: {
      financeOpeningBalanceBatchId?: string;
      financeOpeningBalanceBatchNumber: string;
      openingLineId: string;
      requestFingerprint: string;
      expectedVersion?: number;
      reason: string;
    },
    actor: FinanceOpeningFixedAssetActor,
  ) {
    this.requireActor(actor);

    const batch = input.financeOpeningBalanceBatchId
      ? await this.prisma.financeOpeningBalanceBatch.findFirst({
          where: {
            id: input.financeOpeningBalanceBatchId,
            businessId,
          },
        })
      : await this.prisma.financeOpeningBalanceBatch.findFirst({
          where: {
            businessId,
            batchNumber: input.financeOpeningBalanceBatchNumber,
          },
        });

    if (!batch) {
      return null;
    }

    this.assertOwnedBatch(
      batch.sourceDescription,
      input.openingLineId,
      input.requestFingerprint,
    );

    if (
      input.expectedVersion !== undefined &&
      input.expectedVersion !== batch.version
    ) {
      throw new ConflictException(
        "Finance opening-balance batch changed concurrently before cancellation.",
      );
    }

    if (batch.status === FinanceOpeningBalanceStatus.CANCELLED) {
      return batch;
    }

    return this.openingBalances.cancel(
      businessId,
      batch.id,
      {
        expectedVersion: batch.version,
        reason: input.reason,
      },
      {
        ...actor,
        reason: input.reason,
      },
    );
  }

  async reverse(
    businessId: string,
    input: {
      financeFixedAssetId: string;
      openingLineId: string;
      requestFingerprint: string;
      postingDate: Date;
      reason: string;
    },
    actor: FinanceOpeningFixedAssetActor,
  ) {
    this.requireActor(actor);

    const foundAsset = await this.prisma.financeFixedAsset.findFirst({
      where: {
        id: input.financeFixedAssetId,
        businessId,
      },
    });
    if (!foundAsset) {
      throw new NotFoundException(
        "Finance opening fixed asset not found.",
      );
    }

    let currentAsset = foundAsset;

    if (
      currentAsset.originType !== FinanceFixedAssetOriginType.OPENING ||
      !currentAsset.openingBalanceBatchId
    ) {
      throw new ConflictException(
        "Only an ASSET-I9 opening fixed asset can be reversed through this authority.",
      );
    }

    const batch = await this.openingBalances.getRequired(
      businessId,
      currentAsset.openingBalanceBatchId,
    );
    this.assertOwnedBatch(
      batch.sourceDescription,
      input.openingLineId,
      input.requestFingerprint,
    );

    if (currentAsset.status === FinanceFixedAssetStatus.REVERSED) {
      return currentAsset;
    }
    if (currentAsset.status !== FinanceFixedAssetStatus.ACTIVE) {
      throw new ConflictException(
        `Opening fixed asset must be ACTIVE before opening-accounting reversal; current status=${currentAsset.status}.`,
      );
    }

    const postedRuns =
      await this.prisma.financeFixedAssetDepreciationRun.findMany({
        where: {
          businessId,
          status: FinanceFixedAssetDepreciationRunStatus.POSTED,
        },
        select: {
          id: true,
        },
      });

    if (postedRuns.length) {
      const dependent =
        await this.prisma.financeFixedAssetDepreciationRunLine.findFirst({
          where: {
            businessId,
            assetId: currentAsset.id,
            runId: {
              in: postedRuns.map((row) => row.id),
            },
          },
          select: {
            id: true,
          },
        });
      if (dependent) {
        throw new ConflictException(
          "Reverse posted depreciation for this opening fixed asset before reversing its opening accounting.",
        );
      }
    }

    const dependentDisposal =
      await this.prisma.financeFixedAssetDisposal.findFirst({
        where: {
          businessId,
          assetId: currentAsset.id,
          status: {
            in: [
              FinanceFixedAssetDisposalStatus.DRAFT,
              FinanceFixedAssetDisposalStatus.APPROVED,
              FinanceFixedAssetDisposalStatus.POSTED,
            ],
          },
        },
        select: {
          id: true,
          status: true,
        },
      });
    if (dependentDisposal) {
      throw new ConflictException(
        `Opening accounting cannot be reversed while fixed-asset disposal ${dependentDisposal.status} exists.`,
      );
    }

    if (batch.status === FinanceOpeningBalanceStatus.POSTED) {
      await this.openingBalances.reverse(
        businessId,
        batch.id,
        {
          expectedVersion: batch.version,
          postingDate: input.postingDate.toISOString(),
          reason: input.reason,
        },
        {
          ...actor,
          reason: input.reason,
        },
      );
    } else if (batch.status !== FinanceOpeningBalanceStatus.REVERSED) {
      throw new ConflictException(
        `Opening balance must be POSTED or already REVERSED before opening fixed-asset reversal; current status=${batch.status}.`,
      );
    }

    currentAsset = await this.prisma.$transaction(async (tx) => {
      const current = await tx.financeFixedAsset.findFirst({
        where: {
          id: currentAsset.id,
          businessId,
        },
      });
      if (!current) {
        throw new NotFoundException(
          "Finance opening fixed asset not found.",
        );
      }
      if (current.status === FinanceFixedAssetStatus.REVERSED) {
        return current;
      }
      if (current.status !== FinanceFixedAssetStatus.ACTIVE) {
        throw new ConflictException(
          "Finance opening fixed asset lifecycle changed before reversal completion.",
        );
      }

      const changed = await tx.financeFixedAsset.updateMany({
        where: {
          id: current.id,
          businessId,
          status: FinanceFixedAssetStatus.ACTIVE,
          version: current.version,
        },
        data: {
          status: FinanceFixedAssetStatus.REVERSED,
          openingReversedAt: new Date(),
          openingReversalReason: input.reason,
          version: {
            increment: 1,
          },
        },
      });
      if (changed.count !== 1) {
        throw new ConflictException(
          "Finance opening fixed asset changed concurrently during reversal.",
        );
      }

      const updated = await tx.financeFixedAsset.findUniqueOrThrow({
        where: {
          id: current.id,
        },
      });

      await this.audit(
        tx,
        businessId,
        updated.id,
        FINANCE_FIXED_ASSET_ACTIONS.OPENING_REVERSED,
        {
          ...actor,
          reason: input.reason,
        },
        {
          status: current.status,
          version: current.version,
        },
        {
          status: updated.status,
          version: updated.version,
          openingReversedAt:
            updated.openingReversedAt?.toISOString() ?? null,
        },
        {
          contractVersion:
            FINANCE_REGISTER_OPENING_FIXED_ASSET_V1,
          openingLineId: input.openingLineId,
          requestFingerprint: input.requestFingerprint,
          openingBalanceBatchId: current.openingBalanceBatchId,
        },
      );

      return updated;
    });

    return currentAsset;
  }

  private validateEconomics(
    input: FinanceOpeningFixedAssetPrepareInput,
  ) {
    if (!input.acquisitionCost.greaterThan(0)) {
      throw new BadRequestException(
        "Historical acquisition cost must be greater than zero.",
      );
    }
    if (input.openingAccumulatedDepreciation.lessThan(0)) {
      throw new BadRequestException(
        "Opening accumulated depreciation cannot be negative.",
      );
    }
    if (
      input.residualValue.lessThan(0) ||
      input.residualValue.greaterThan(input.acquisitionCost)
    ) {
      throw new BadRequestException(
        "Residual value must be between zero and historical acquisition cost.",
      );
    }

    const maximumSeed = input.acquisitionCost
      .minus(input.residualValue)
      .toDecimalPlaces(2);
    if (
      input.openingAccumulatedDepreciation.greaterThan(
        maximumSeed,
      )
    ) {
      throw new BadRequestException(
        "Opening accumulated depreciation cannot reduce carrying amount below residual value.",
      );
    }

    if (
      !Number.isInteger(input.remainingUsefulLifeMonths) ||
      input.remainingUsefulLifeMonths < 1 ||
      input.remainingUsefulLifeMonths > 1200
    ) {
      throw new BadRequestException(
        "Remaining useful life must be between 1 and 1200 months.",
      );
    }

    if (input.acquisitionDate > input.cutoverDate) {
      throw new BadRequestException(
        "Historical acquisition date cannot be after the opening cutover date.",
      );
    }
    if (input.depreciationResumeDate < input.cutoverDate) {
      throw new BadRequestException(
        "Opening depreciation resume date cannot be before the opening cutover date.",
      );
    }

    if (
      input.depreciationMethod ===
      FinanceFixedAssetDepreciationMethod.DECLINING_BALANCE
    ) {
      if (
        !input.annualRatePercent ||
        !input.annualRatePercent.greaterThan(0) ||
        input.annualRatePercent.greaterThan(100)
      ) {
        throw new BadRequestException(
          "Declining-balance opening fixed asset requires an annual rate greater than 0 and no more than 100 percent.",
        );
      }
    }
  }

  private sourceDescription(
    openingLineId: string,
    requestFingerprint: string,
  ) {
    return (
      `ASSET-I9|CONTRACT=${FINANCE_REGISTER_OPENING_FIXED_ASSET_V1}` +
      `|OPENING_LINE=${openingLineId}|FP=${requestFingerprint}`
    ).slice(0, 500);
  }

  private assertOwnedBatch(
    sourceDescription: string,
    openingLineId: string,
    requestFingerprint: string,
  ) {
    const expected = this.sourceDescription(
      openingLineId,
      requestFingerprint,
    );
    if (sourceDescription !== expected) {
      throw new ConflictException(
        "Existing Finance opening-balance batch does not belong to this exact ASSET-I9 opening-line request.",
      );
    }
  }

  private sourceRef(
    component: "COST" | "ACCUM" | "CLEARING",
    openingLineId: string,
  ) {
    return `ASSET-I9:${component}:${openingLineId}`.slice(
      0,
      180,
    );
  }

  private lineMetadata(
    input: FinanceOpeningFixedAssetPrepareInput,
    component: string,
  ) {
    return {
      authority: "ASSET-I9",
      contractVersion:
        FINANCE_REGISTER_OPENING_FIXED_ASSET_V1,
      openingLineId: input.openingLineId,
      requestFingerprint: input.requestFingerprint,
      component,
      assetCode: input.assetCode,
    };
  }

  private assertExistingAssetMatches(
    asset: any,
    input: FinanceOpeningFixedAssetPrepareInput,
  ) {
    if (
      asset.originType !== FinanceFixedAssetOriginType.OPENING ||
      asset.assetCode !== input.assetCode ||
      !asset.acquisitionCost.equals(input.acquisitionCost) ||
      !asset.openingAccumulatedDepreciation.equals(
        input.openingAccumulatedDepreciation,
      ) ||
      !asset.residualValue.equals(input.residualValue) ||
      asset.depreciationMethod !== input.depreciationMethod ||
      asset.usefulLifeMonths !== input.remainingUsefulLifeMonths ||
      asset.depreciationStartDate.getTime() !==
        input.depreciationResumeDate.getTime()
    ) {
      throw new ConflictException(
        "Existing Finance opening fixed asset does not match the deterministic ASSET-I9 request.",
      );
    }
  }

  private async roleAccount(
    businessId: string,
    roleKey: string,
  ): Promise<RoleAccount> {
    const map = await this.prisma.financeAccountRoleMap.findFirst({
      where: {
        businessId,
        roleKey,
        isActive: true,
        account: {
          status: FinanceAccountStatus.ACTIVE,
          isPostingAccount: true,
        },
      },
      include: {
        account: true,
      },
    });
    if (!map) {
      throw new ConflictException(
        `Canonical Finance role ${roleKey} must be mapped to an active posting account before opening fixed-asset reconciliation.`,
      );
    }
    return {
      id: map.accountId,
      code: map.account.code,
      name: map.account.name,
    };
  }

  private async roleAccountTx(
    tx: Prisma.TransactionClient,
    businessId: string,
    roleKey: string,
  ): Promise<RoleAccount> {
    const map = await tx.financeAccountRoleMap.findFirst({
      where: {
        businessId,
        roleKey,
        isActive: true,
        account: {
          status: FinanceAccountStatus.ACTIVE,
          isPostingAccount: true,
        },
      },
      include: {
        account: true,
      },
    });
    if (!map) {
      throw new ConflictException(
        `Canonical Finance role ${roleKey} must be mapped to an active posting account.`,
      );
    }
    return {
      id: map.accountId,
      code: map.account.code,
      name: map.account.name,
    };
  }

  private requireActor(
    actor: FinanceOpeningFixedAssetActor,
  ) {
    if (!actor.actorUserId) {
      throw new BadRequestException(
        "Authenticated Finance actor is required.",
      );
    }
    const role = String(
      actor.actorRole || "",
    ).toUpperCase();
    if (
      ![
        "OWNER",
        "MANAGER",
        "ACCOUNTANT",
      ].includes(role)
    ) {
      throw new ConflictException(
        "Opening fixed-asset Finance authority requires OWNER, MANAGER, or ACCOUNTANT role.",
      );
    }
  }

  private async audit(
    tx: Prisma.TransactionClient,
    businessId: string,
    entityId: string,
    action: string,
    actor: FinanceOpeningFixedAssetActor,
    beforeState?: unknown,
    afterState?: unknown,
    metadata?: unknown,
  ) {
    await tx.financeAuditEvent.create({
      data: {
        businessId,
        entityType: "FINANCE_FIXED_ASSET",
        entityId,
        action,
        actorUserId: actor.actorUserId,
        actorName: actor.actorName,
        reason: actor.reason,
        beforeState:
          beforeState == null
            ? undefined
            : (beforeState as Prisma.InputJsonValue),
        afterState:
          afterState == null
            ? undefined
            : (afterState as Prisma.InputJsonValue),
        metadata:
          metadata == null
            ? undefined
            : (metadata as Prisma.InputJsonValue),
      },
    });
  }
}
