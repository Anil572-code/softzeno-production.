import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import {
  FinanceAccountStatus,
  FinanceAccountingPeriodStatus,
  FinanceFixedAssetDepreciationMethod,
  FinanceFixedAssetDepreciationRunStatus,
  FinanceFixedAssetDisposalStatus,
  FinanceFixedAssetStatus,
  FinanceJournalStatus,
  FinanceJournalType,
  Prisma,
} from "@prisma/client";
import { createHash } from "node:crypto";
import { PrismaService } from "../../../database/prisma/prisma.service";
import { FINANCE_ACCOUNT_ROLES } from "../constants/finance-foundation.constants";
import {
  FINANCE_FIXED_ASSET_ACTIONS,
  FINANCE_FIXED_ASSET_RULES,
  FINANCE_FIXED_ASSET_SOURCE_TYPES,
} from "../constants/finance-fixed-asset.constants";
import type {
  FinanceFixedAssetActorContext,
  FinanceFixedAssetDepreciationRunInput,
  FinanceFixedAssetDisposalInput,
  FinanceFixedAssetDraftInput,
  FinanceFixedAssetQuery,
  FinanceFixedAssetReversalInput,
  FinanceFixedAssetVersionInput,
} from "../contracts/finance-fixed-asset.contract";
import { FinanceJournalSequenceService } from "./finance-journal-sequence.service";

type RoleAccount = { id: string; code: string; name: string };
type DimensionBinding = { dimensionId: string; dimensionType: string };
type PeriodWithFiscalYear = {
  id: string;
  fiscalYearId: string;
  periodKey: string;
  name: string;
  startsAt: Date;
  endsAt: Date;
  status: FinanceAccountingPeriodStatus;
  fiscalYear: { id: string; name: string };
};
type DepLine = {
  assetId: string;
  assetCode: string;
  assetName: string;
  acquisitionCost: Prisma.Decimal;
  residualValue: Prisma.Decimal;
  method: FinanceFixedAssetDepreciationMethod;
  usefulLifeMonths: number;
  annualRatePercent: Prisma.Decimal | null;
  elapsedMonths: number;
  openingAccumulated: Prisma.Decimal;
  depreciationAmount: Prisma.Decimal;
  closingAccumulated: Prisma.Decimal;
  closingNetBookValue: Prisma.Decimal;
  dimensions: DimensionBinding[];
};
type DepPlan = {
  period: PeriodWithFiscalYear;
  lines: DepLine[];
  totalDepreciation: Prisma.Decimal;
  fingerprint: string;
};

@Injectable()
export class FinanceFixedAssetAuthorityService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly sequence: FinanceJournalSequenceService,
  ) {}

  async list(businessId: string, query: FinanceFixedAssetQuery = {}) {
    const status = this.assetStatus(query.status);
    const search = this.optionalText(query.search, 120);
    const rows = await this.prisma.financeFixedAsset.findMany({
      where: {
        businessId,
        ...(status ? { status } : {}),
        ...(search
          ? {
              OR: [
                { assetCode: { contains: search, mode: "insensitive" } },
                { name: { contains: search, mode: "insensitive" } },
                { category: { contains: search, mode: "insensitive" } },
                { sourceJournalNumber: { contains: search, mode: "insensitive" } },
              ],
            }
          : {}),
      },
      orderBy: [{ status: "asc" }, { assetCode: "asc" }],
      take: 500,
    });
    if (!rows.length) return [];

    const assetIds = rows.map((row) => row.id);
    const postedRuns = await this.prisma.financeFixedAssetDepreciationRun.findMany({
      where: { businessId, status: FinanceFixedAssetDepreciationRunStatus.POSTED },
      select: { id: true, runNumber: true, periodEndsAtSnapshot: true },
    });
    const runIds = postedRuns.map((row) => row.id);
    const depLines = runIds.length
      ? await this.prisma.financeFixedAssetDepreciationRunLine.findMany({
          where: { businessId, assetId: { in: assetIds }, runId: { in: runIds } },
          select: { assetId: true, runId: true, depreciationAmount: true },
        })
      : [];
    const runMap = new Map(postedRuns.map((row) => [row.id, row]));
    const accum = new Map<string, Prisma.Decimal>();
    const last = new Map<string, { through: Date; runNumber: string }>();
    for (const line of depLines) {
      accum.set(
        line.assetId,
        (accum.get(line.assetId) ?? this.zero()).add(line.depreciationAmount),
      );
      const run = runMap.get(line.runId);
      const existing = last.get(line.assetId);
      if (run && (!existing || run.periodEndsAtSnapshot > existing.through)) {
        last.set(line.assetId, { through: run.periodEndsAtSnapshot, runNumber: run.runNumber });
      }
    }

    const disposals = await this.prisma.financeFixedAssetDisposal.findMany({
      where: {
        businessId,
        assetId: { in: assetIds },
        status: {
          in: [
            FinanceFixedAssetDisposalStatus.DRAFT,
            FinanceFixedAssetDisposalStatus.APPROVED,
            FinanceFixedAssetDisposalStatus.POSTED,
          ],
        },
      },
      orderBy: [{ assetId: "asc" }, { revision: "desc" }],
    });
    const disposalMap = new Map<string, (typeof disposals)[number]>();
    for (const row of disposals) if (!disposalMap.has(row.assetId)) disposalMap.set(row.assetId, row);

    return rows.map((row) => {
      const accumulated = row.openingAccumulatedDepreciation
        .add(accum.get(row.id) ?? this.zero())
        .toDecimalPlaces(2);
      const computedNbv = row.acquisitionCost.minus(accumulated).toDecimalPlaces(2);
      const nbv = computedNbv.lessThan(row.residualValue) ? row.residualValue : computedNbv;
      const lastRun = last.get(row.id);
      const disposal = disposalMap.get(row.id);
      return {
        ...row,
        acquisitionCost: row.acquisitionCost.toFixed(2),
        residualValue: row.residualValue.toFixed(2),
        annualRatePercent: row.annualRatePercent?.toFixed(4) ?? null,
        accumulatedDepreciation: accumulated.toFixed(2),
        netBookValue: nbv.toFixed(2),
        lastDepreciationThrough: lastRun?.through.toISOString() ?? null,
        lastDepreciationRunNumber: lastRun?.runNumber ?? null,
        activeDisposal: disposal ? this.disposalResponse(disposal) : null,
      };
    });
  }

  async sourceLines(businessId: string, search?: unknown) {
    const query = this.optionalText(search, 120);
    const fixedAssetsMap = await this.prisma.financeAccountRoleMap.findFirst({
      where: {
        businessId,
        roleKey: FINANCE_ACCOUNT_ROLES.FIXED_ASSETS,
        isActive: true,
        account: { status: FinanceAccountStatus.ACTIVE, isPostingAccount: true },
      },
      select: { accountId: true },
    });
    if (!fixedAssetsMap) {
      throw new ConflictException("Canonical Fixed Assets Finance account role must be mapped first.");
    }

    const lines = await this.prisma.financeJournalLine.findMany({
      where: {
        accountId: fixedAssetsMap.accountId,
        debitAmount: { gt: 0 },
        creditAmount: { equals: 0 },
        journal: {
          businessId,
          status: FinanceJournalStatus.POSTED,
          ...(query
            ? {
                OR: [
                  { journalNumber: { contains: query, mode: "insensitive" } },
                  { sourceDocumentNumber: { contains: query, mode: "insensitive" } },
                  { description: { contains: query, mode: "insensitive" } },
                ],
              }
            : {}),
        },
      },
      include: {
        journal: {
          select: {
            id: true,
            journalNumber: true,
            postingDate: true,
            sourceModule: true,
            sourceDocumentType: true,
            sourceDocumentId: true,
            sourceDocumentNumber: true,
            description: true,
          },
        },
        dimensions: { select: { dimensionId: true, dimensionType: true } },
      },
      take: 250,
    });
    const ids = lines.map((line) => line.id);
    const allocations = ids.length
      ? await this.prisma.financeFixedAsset.groupBy({
          by: ["sourceJournalLineId"],
          where: {
            businessId,
            sourceJournalLineId: { in: ids },
            status: { not: FinanceFixedAssetStatus.CANCELLED },
          },
          _sum: { acquisitionCost: true },
        })
      : [];
    const allocatedMap = new Map(
      allocations.map((row) => [row.sourceJournalLineId, row._sum.acquisitionCost ?? this.zero()]),
    );
    return lines
      .filter(
        (line) =>
          line.journal.sourceDocumentType !==
            FINANCE_FIXED_ASSET_SOURCE_TYPES.DISPOSAL_REVERSAL &&
          line.journal.sourceDocumentType !== "OPENING_BALANCE",
      )
      .map((line) => {
        const allocated = allocatedMap.get(line.id) ?? this.zero();
        const rawAvailable = line.debitAmount.minus(allocated).toDecimalPlaces(2);
        const available = rawAvailable.lessThan(0) ? this.zero() : rawAvailable;
        return {
          id: line.id,
          journalId: line.journal.id,
          journalNumber: line.journal.journalNumber,
          postingDate: line.journal.postingDate.toISOString(),
          sourceModule: line.journal.sourceModule,
          sourceDocumentType: line.journal.sourceDocumentType,
          sourceDocumentId: line.journal.sourceDocumentId,
          sourceDocumentNumber: line.journal.sourceDocumentNumber,
          journalDescription: line.journal.description,
          debitAmount: line.debitAmount.toFixed(2),
          allocatedAmount: allocated.toFixed(2),
          availableAmount: available.toFixed(2),
          dimensions: line.dimensions.map((binding) => ({
            dimensionId: binding.dimensionId,
            dimensionType: String(binding.dimensionType),
          })),
        };
      })
      .filter((line) => new Prisma.Decimal(line.availableAmount).greaterThan(0))
      .sort((a, b) => new Date(b.postingDate).getTime() - new Date(a.postingDate).getTime());
  }

  async settlementAccounts(businessId: string) {
    const roleMaps = await this.prisma.financeAccountRoleMap.findMany({
      where: {
        businessId,
        roleKey: {
          in: [FINANCE_ACCOUNT_ROLES.CASH_ON_HAND, FINANCE_ACCOUNT_ROLES.ACCOUNTS_RECEIVABLE_CONTROL],
        },
        isActive: true,
        account: { status: FinanceAccountStatus.ACTIVE, isPostingAccount: true },
      },
      include: { account: true },
    });
    const banks = await this.prisma.financeBankAccount.findMany({
      where: {
        businessId,
        status: "ACTIVE",
        financeControlAccount: { status: FinanceAccountStatus.ACTIVE, isPostingAccount: true },
      },
      include: { financeControlAccount: true },
      orderBy: [{ isPrimary: "desc" }, { code: "asc" }],
    });
    const output = new Map<string, { accountId: string; code: string; name: string; kind: string }>();
    for (const map of roleMaps) {
      output.set(map.accountId, {
        accountId: map.accountId,
        code: map.account.code,
        name: map.account.name,
        kind: map.roleKey === FINANCE_ACCOUNT_ROLES.CASH_ON_HAND ? "CASH" : "RECEIVABLE",
      });
    }
    for (const bank of banks) {
      output.set(bank.financeControlAccountId, {
        accountId: bank.financeControlAccountId,
        code: bank.financeControlAccount.code,
        name: `${bank.bankName} · ${bank.accountName}`,
        kind: "BANK",
      });
    }
    return [...output.values()].sort((a, b) => a.kind.localeCompare(b.kind) || a.code.localeCompare(b.code));
  }

  async createDraft(
    businessId: string,
    input: FinanceFixedAssetDraftInput,
    actor: FinanceFixedAssetActorContext = {},
  ) {
    return this.prisma.$transaction(async (tx) => {
      const assetCode = this.requiredText(input.assetCode, "Asset code", 60)
        .toUpperCase()
        .replace(/\s+/g, "-");
      const name = this.requiredText(input.name, "Asset name", 180);
      const sourceJournalLineId = this.requiredText(input.sourceJournalLineId, "sourceJournalLineId", 100);
      const acquisitionDate = this.date(input.acquisitionDate, "acquisitionDate");
      const depreciationStartDate = this.date(input.depreciationStartDate, "depreciationStartDate");
      const acquisitionCost = this.money(input.acquisitionCost, "acquisitionCost");
      const residualValue = this.money(input.residualValue ?? 0, "residualValue");
      if (!acquisitionCost.greaterThan(0)) {
        throw new BadRequestException("Asset acquisition cost must be greater than zero.");
      }
      if (residualValue.lessThan(0) || residualValue.greaterThan(acquisitionCost)) {
        throw new BadRequestException("Residual value must be between zero and acquisition cost.");
      }
      const method = this.depreciationMethod(input.depreciationMethod);
      const usefulLifeMonths = this.positiveInt(input.usefulLifeMonths, "usefulLifeMonths", 1, 1200);
      let annualRatePercent: Prisma.Decimal | null = null;
      if (method === FinanceFixedAssetDepreciationMethod.DECLINING_BALANCE) {
        annualRatePercent = this.decimal(input.annualRatePercent, "annualRatePercent").toDecimalPlaces(4);
        if (!annualRatePercent.greaterThan(0) || annualRatePercent.greaterThan(100)) {
          throw new BadRequestException("Declining-balance annual rate must be greater than 0 and no more than 100 percent.");
        }
      }
      const duplicate = await tx.financeFixedAsset.findFirst({ where: { businessId, assetCode } });
      if (duplicate) throw new ConflictException("Fixed asset code already exists.");

      // Allocation validation intentionally lives inside this SERIALIZABLE transaction.
      const source = await this.validateSourceLine(tx, businessId, sourceJournalLineId, acquisitionCost);
      if (acquisitionDate > source.journal.postingDate) {
        throw new BadRequestException("Acquisition date cannot be after the linked capitalization journal posting date.");
      }
      if (depreciationStartDate < source.journal.postingDate) {
        throw new BadRequestException("Depreciation start date cannot be before capitalization is recognized in Finance.");
      }

      const asset = await tx.financeFixedAsset.create({
        data: {
          businessId,
          assetCode,
          name,
          category: this.optionalText(input.category, 120),
          description: this.optionalText(input.description, 1000),
          sourceJournalId: source.journal.id,
          sourceJournalLineId: source.id,
          sourceJournalNumber: source.journal.journalNumber,
          sourceDocumentType: source.journal.sourceDocumentType,
          sourceDocumentId: source.journal.sourceDocumentId,
          sourceDocumentNumber: source.journal.sourceDocumentNumber,
          acquisitionDate,
          capitalizationDate: source.journal.postingDate,
          depreciationStartDate,
          acquisitionCost,
          residualValue,
          depreciationMethod: method,
          usefulLifeMonths,
          annualRatePercent,
          dimensionSnapshot: source.dimensions.map((binding) => ({
            dimensionId: binding.dimensionId,
            dimensionType: String(binding.dimensionType),
          })) as unknown as Prisma.InputJsonValue,
          createdById: actor.actorUserId,
          createdByName: actor.actorName,
        },
      });
      await this.audit(tx, businessId, "FINANCE_FIXED_ASSET", asset.id, FINANCE_FIXED_ASSET_ACTIONS.DRAFT_CREATED, actor, null, this.assetState(asset));
      return asset;
    }, this.serializable());
  }

  async activate(
    businessId: string,
    assetId: string,
    input: FinanceFixedAssetVersionInput,
    actor: FinanceFixedAssetActorContext = {},
  ) {
    const expectedVersion = this.requiredVersion(input.expectedVersion);
    const reason = this.reason(input.reason ?? actor.reason, "Activation reason");
    return this.prisma.$transaction(async (tx) => {
      const current = await tx.financeFixedAsset.findFirst({ where: { id: assetId, businessId } });
      if (!current) throw new NotFoundException("Finance fixed asset not found.");
      if (current.status === FinanceFixedAssetStatus.ACTIVE) return current;
      if (current.status !== FinanceFixedAssetStatus.DRAFT) {
        throw new ConflictException("Only a DRAFT fixed asset can be activated.");
      }
      if (current.version !== expectedVersion) throw new ConflictException("Fixed asset changed concurrently. Refresh and retry.");
      await this.validateSourceLine(tx, businessId, current.sourceJournalLineId, current.acquisitionCost, current.id);
      const changed = await tx.financeFixedAsset.updateMany({
        where: { id: current.id, businessId, version: expectedVersion, status: FinanceFixedAssetStatus.DRAFT },
        data: {
          status: FinanceFixedAssetStatus.ACTIVE,
          activatedAt: new Date(),
          activatedById: actor.actorUserId,
          activatedByName: actor.actorName,
          version: { increment: 1 },
        },
      });
      if (changed.count !== 1) throw new ConflictException("Fixed asset changed concurrently. Refresh and retry.");
      const updated = await tx.financeFixedAsset.findUniqueOrThrow({ where: { id: current.id } });
      await this.audit(
        tx, businessId, "FINANCE_FIXED_ASSET", current.id, FINANCE_FIXED_ASSET_ACTIONS.ACTIVATED,
        { ...actor, reason }, this.assetState(current), this.assetState(updated),
        {
          accountingTreatment: "GL_LINKED_NO_DUPLICATE_CAPITALIZATION",
          sourceJournalId: current.sourceJournalId,
          sourceJournalLineId: current.sourceJournalLineId,
        },
      );
      return updated;
    }, this.serializable());
  }

  async cancelDraft(
    businessId: string,
    assetId: string,
    input: FinanceFixedAssetVersionInput,
    actor: FinanceFixedAssetActorContext = {},
  ) {
    const expectedVersion = this.requiredVersion(input.expectedVersion);
    const reason = this.reason(input.reason ?? actor.reason, "Cancellation reason");
    return this.prisma.$transaction(async (tx) => {
      const current = await tx.financeFixedAsset.findFirst({ where: { id: assetId, businessId } });
      if (!current) throw new NotFoundException("Finance fixed asset not found.");
      if (current.status === FinanceFixedAssetStatus.CANCELLED) return current;
      if (current.status !== FinanceFixedAssetStatus.DRAFT) {
        throw new ConflictException("Cancel is available only before asset activation. Posted financial history requires governed reversal/correction.");
      }
      if (current.version !== expectedVersion) throw new ConflictException("Fixed asset changed concurrently. Refresh and retry.");
      const changed = await tx.financeFixedAsset.updateMany({
        where: { id: current.id, businessId, version: expectedVersion, status: FinanceFixedAssetStatus.DRAFT },
        data: {
          status: FinanceFixedAssetStatus.CANCELLED,
          cancelledAt: new Date(),
          cancelledById: actor.actorUserId,
          cancelledByName: actor.actorName,
          cancelReason: reason,
          version: { increment: 1 },
        },
      });
      if (changed.count !== 1) throw new ConflictException("Fixed asset changed concurrently. Refresh and retry.");
      const updated = await tx.financeFixedAsset.findUniqueOrThrow({ where: { id: current.id } });
      await this.audit(tx, businessId, "FINANCE_FIXED_ASSET", current.id, FINANCE_FIXED_ASSET_ACTIONS.CANCELLED, { ...actor, reason }, this.assetState(current), this.assetState(updated));
      return updated;
    }, this.serializable());
  }

  async periodCloseReadiness(
    tx: Prisma.TransactionClient,
    businessId: string,
    accountingPeriodId: string,
  ) {
    const period = await tx.financeAccountingPeriod.findFirst({
      where: { id: accountingPeriodId, businessId },
      select: { id: true, periodKey: true, endsAt: true },
    });
    if (!period) {
      throw new NotFoundException("Finance accounting period not found for Fixed Assets close-readiness check.");
    }

    const assets = await tx.financeFixedAsset.findMany({
      where: {
        businessId,
        status: FinanceFixedAssetStatus.ACTIVE,
        depreciationStartDate: { lte: period.endsAt },
      },
      orderBy: { assetCode: "asc" },
    });
    const postedRuns = await tx.financeFixedAssetDepreciationRun.findMany({
      where: {
        businessId,
        status: FinanceFixedAssetDepreciationRunStatus.POSTED,
        periodEndsAtSnapshot: { lte: period.endsAt },
      },
      select: { id: true },
    });
    const postedLines = postedRuns.length && assets.length
      ? await tx.financeFixedAssetDepreciationRunLine.findMany({
          where: {
            businessId,
            runId: { in: postedRuns.map((row) => row.id) },
            assetId: { in: assets.map((row) => row.id) },
          },
          select: { assetId: true, depreciationAmount: true },
        })
      : [];
    const postedByAsset = new Map<string, Prisma.Decimal>();
    for (const row of postedLines) {
      postedByAsset.set(
        row.assetId,
        (postedByAsset.get(row.assetId) ?? this.zero()).add(row.depreciationAmount),
      );
    }

    const pendingDisposalCount = await tx.financeFixedAssetDisposal.count({
      where: {
        businessId,
        disposalDate: { lte: period.endsAt },
        status: {
          in: [
            FinanceFixedAssetDisposalStatus.DRAFT,
            FinanceFixedAssetDisposalStatus.APPROVED,
          ],
        },
      },
    });

    let dueAssetCount = 0;
    let dueAmount = this.zero();
    const due: Array<{ assetId: string; amount: string }> = [];
    for (const asset of assets) {
      const elapsed = Math.min(
        asset.usefulLifeMonths,
        this.monthCountInclusive(asset.depreciationStartDate, period.endsAt),
      );
      const futureDepreciationBasis = asset.acquisitionCost
        .minus(asset.openingAccumulatedDepreciation)
        .toDecimalPlaces(2);
      const entitlement = this.cumulativeEntitlement(
        futureDepreciationBasis,
        asset.residualValue,
        asset.depreciationMethod,
        asset.usefulLifeMonths,
        asset.annualRatePercent,
        elapsed,
      );
      const posted = (postedByAsset.get(asset.id) ?? this.zero()).toDecimalPlaces(2);
      if (posted.greaterThan(entitlement)) {
        throw new ConflictException(
          `Posted depreciation exceeds deterministic entitlement for asset ${asset.assetCode}; period close is blocked pending correction.`,
        );
      }
      const amount = entitlement.minus(posted).toDecimalPlaces(2);
      if (amount.greaterThan(0)) {
        dueAssetCount += 1;
        dueAmount = dueAmount.add(amount).toDecimalPlaces(2);
        due.push({ assetId: asset.id, amount: amount.toFixed(2) });
      }
    }
    const fingerprint = createHash("sha256")
      .update(
        JSON.stringify({
          accountingPeriodId,
          periodKey: period.periodKey,
          due,
          pendingDisposalCount,
        }),
      )
      .digest("hex");
    return {
      dueAssetCount,
      dueAmount: dueAmount.toFixed(2),
      pendingDisposalCount,
      fingerprint,
    };
  }

  async previewDepreciationRun(businessId: string, input: FinanceFixedAssetDepreciationRunInput) {
    const accountingPeriodId = this.requiredText(input.accountingPeriodId, "accountingPeriodId", 100);
    const plan = await this.prisma.$transaction(
      (tx) => this.buildDepreciationPlan(tx, businessId, accountingPeriodId),
      this.serializable(),
    );
    return this.planResponse(plan);
  }

  listDepreciationRuns(businessId: string) {
    return this.prisma.financeFixedAssetDepreciationRun.findMany({
      where: { businessId },
      orderBy: [{ periodEndsAtSnapshot: "desc" }, { revision: "desc" }],
      take: 250,
    });
  }

  async createDepreciationRun(
    businessId: string,
    input: FinanceFixedAssetDepreciationRunInput,
    actor: FinanceFixedAssetActorContext = {},
  ) {
    const accountingPeriodId = this.requiredText(input.accountingPeriodId, "accountingPeriodId", 100);
    return this.prisma.$transaction(async (tx) => {
      const plan = await this.buildDepreciationPlan(tx, businessId, accountingPeriodId);
      if (!plan.lines.length) throw new ConflictException("No depreciation is due through this accounting period.");
      const latest = await tx.financeFixedAssetDepreciationRun.findFirst({
        where: { businessId, accountingPeriodId },
        orderBy: { revision: "desc" },
        select: { revision: true },
      });
      const revision = (latest?.revision ?? 0) + 1;
      const token = plan.period.periodKey.replace(/[^A-Za-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 40);
      const runNumber = `DEP-${token || plan.period.id.slice(-8)}-${String(revision).padStart(2, "0")}`;
      const run = await tx.financeFixedAssetDepreciationRun.create({
        data: {
          businessId,
          accountingPeriodId: plan.period.id,
          fiscalYearId: plan.period.fiscalYearId,
          periodKeySnapshot: plan.period.periodKey,
          periodNameSnapshot: plan.period.name,
          periodStartsAtSnapshot: plan.period.startsAt,
          periodEndsAtSnapshot: plan.period.endsAt,
          revision,
          runNumber,
          lineCount: plan.lines.length,
          totalDepreciation: plan.totalDepreciation,
          calculationFingerprint: plan.fingerprint,
          createdById: actor.actorUserId,
          createdByName: actor.actorName,
        },
      });
      for (const line of plan.lines) {
        await tx.financeFixedAssetDepreciationRunLine.create({
          data: {
            businessId,
            runId: run.id,
            assetId: line.assetId,
            assetCodeSnapshot: line.assetCode,
            assetNameSnapshot: line.assetName,
            acquisitionCostSnapshot: line.acquisitionCost,
            residualValueSnapshot: line.residualValue,
            usefulLifeMonthsSnapshot: line.usefulLifeMonths,
            annualRatePercentSnapshot: line.annualRatePercent,
            depreciationMethodSnapshot: line.method,
            elapsedMonthsThroughPeriod: line.elapsedMonths,
            openingAccumulatedDepreciation: line.openingAccumulated,
            depreciationAmount: line.depreciationAmount,
            closingAccumulatedDepreciation: line.closingAccumulated,
            closingNetBookValue: line.closingNetBookValue,
            dimensionSnapshot: line.dimensions as unknown as Prisma.InputJsonValue,
          },
        });
      }
      await this.audit(tx, businessId, "FINANCE_FIXED_ASSET_DEPRECIATION_RUN", run.id, FINANCE_FIXED_ASSET_ACTIONS.DEPRECIATION_RUN_CREATED, actor, null, {
        runNumber, lineCount: plan.lines.length, totalDepreciation: plan.totalDepreciation.toFixed(2), calculationFingerprint: plan.fingerprint,
      });
      return this.runDetail(tx, businessId, run.id);
    }, this.serializable());
  }

  async approveDepreciationRun(
    businessId: string,
    runId: string,
    input: FinanceFixedAssetVersionInput,
    actor: FinanceFixedAssetActorContext = {},
  ) {
    const expectedVersion = this.requiredVersion(input.expectedVersion);
    return this.prisma.$transaction(async (tx) => {
      const current = await tx.financeFixedAssetDepreciationRun.findFirst({ where: { id: runId, businessId } });
      if (!current) throw new NotFoundException("Fixed-asset depreciation run not found.");
      if (current.status === FinanceFixedAssetDepreciationRunStatus.APPROVED) return current;
      if (current.status !== FinanceFixedAssetDepreciationRunStatus.DRAFT) throw new ConflictException("Only a DRAFT depreciation run can be approved.");
      if (current.version !== expectedVersion) throw new ConflictException("Depreciation run changed concurrently. Refresh and retry.");
      this.assertMakerChecker(current.createdById, actor);
      const changed = await tx.financeFixedAssetDepreciationRun.updateMany({
        where: { id: current.id, businessId, version: expectedVersion, status: FinanceFixedAssetDepreciationRunStatus.DRAFT },
        data: {
          status: FinanceFixedAssetDepreciationRunStatus.APPROVED,
          approvedAt: new Date(), approvedById: actor.actorUserId, approvedByName: actor.actorName,
          version: { increment: 1 },
        },
      });
      if (changed.count !== 1) throw new ConflictException("Depreciation run changed concurrently. Refresh and retry.");
      const updated = await tx.financeFixedAssetDepreciationRun.findUniqueOrThrow({ where: { id: current.id } });
      await this.audit(tx, businessId, "FINANCE_FIXED_ASSET_DEPRECIATION_RUN", current.id, FINANCE_FIXED_ASSET_ACTIONS.DEPRECIATION_RUN_APPROVED, actor, this.runState(current), this.runState(updated), {
        makerChecker: current.createdById !== actor.actorUserId,
        ownerOverride: current.createdById === actor.actorUserId && String(actor.actorRole ?? "").toUpperCase() === "OWNER",
      });
      return updated;
    }, this.serializable());
  }

  async cancelDepreciationRun(
    businessId: string,
    runId: string,
    input: FinanceFixedAssetVersionInput,
    actor: FinanceFixedAssetActorContext = {},
  ) {
    const expectedVersion = this.requiredVersion(input.expectedVersion);
    const reason = this.reason(input.reason ?? actor.reason, "Cancellation reason");
    return this.prisma.$transaction(async (tx) => {
      const current = await tx.financeFixedAssetDepreciationRun.findFirst({ where: { id: runId, businessId } });
      if (!current) throw new NotFoundException("Fixed-asset depreciation run not found.");
      if (current.status === FinanceFixedAssetDepreciationRunStatus.CANCELLED) return current;
      if (
        current.status !== FinanceFixedAssetDepreciationRunStatus.DRAFT &&
        current.status !== FinanceFixedAssetDepreciationRunStatus.APPROVED
      ) {
        throw new ConflictException("Cancel is available only before depreciation posting. Posted depreciation requires governed reversal.");
      }
      if (current.version !== expectedVersion) throw new ConflictException("Depreciation run changed concurrently. Refresh and retry.");
      const changed = await tx.financeFixedAssetDepreciationRun.updateMany({
        where: { id: current.id, businessId, version: expectedVersion, status: current.status },
        data: {
          status: FinanceFixedAssetDepreciationRunStatus.CANCELLED,
          cancelledAt: new Date(), cancelledById: actor.actorUserId, cancelledByName: actor.actorName,
          cancelReason: reason, version: { increment: 1 },
        },
      });
      if (changed.count !== 1) throw new ConflictException("Depreciation run changed concurrently. Refresh and retry.");
      const updated = await tx.financeFixedAssetDepreciationRun.findUniqueOrThrow({ where: { id: current.id } });
      await this.audit(tx, businessId, "FINANCE_FIXED_ASSET_DEPRECIATION_RUN", current.id, FINANCE_FIXED_ASSET_ACTIONS.DEPRECIATION_RUN_CANCELLED, { ...actor, reason }, this.runState(current), this.runState(updated));
      return updated;
    }, this.serializable());
  }

  async postDepreciationRun(
    businessId: string,
    runId: string,
    input: FinanceFixedAssetVersionInput,
    actor: FinanceFixedAssetActorContext = {},
  ) {
    const expectedVersion = this.requiredVersion(input.expectedVersion);
    const reason = this.reason(input.reason ?? actor.reason, "Posting reason");
    return this.prisma.$transaction(async (tx) => {
      const current = await tx.financeFixedAssetDepreciationRun.findFirst({ where: { id: runId, businessId } });
      if (!current) throw new NotFoundException("Fixed-asset depreciation run not found.");
      if (current.status === FinanceFixedAssetDepreciationRunStatus.POSTED) return current;
      if (current.status !== FinanceFixedAssetDepreciationRunStatus.APPROVED) throw new ConflictException("Only an APPROVED depreciation run can be posted.");
      if (current.version !== expectedVersion) throw new ConflictException("Depreciation run changed concurrently. Refresh and retry.");

      const plan = await this.buildDepreciationPlan(tx, businessId, current.accountingPeriodId, current.id);
      if (plan.fingerprint !== current.calculationFingerprint) {
        throw new ConflictException("Fixed-asset depreciation economics changed after run creation. Cancel this run and create a fresh one.");
      }
      const stored = await tx.financeFixedAssetDepreciationRunLine.findMany({
        where: { businessId, runId: current.id }, orderBy: { assetCodeSnapshot: "asc" },
      });
      if (stored.length !== plan.lines.length) throw new ConflictException("Depreciation run lines no longer match deterministic calculation.");

      const expense = await this.roleAccount(tx, businessId, FINANCE_ACCOUNT_ROLES.DEPRECIATION_EXPENSE);
      const accumulated = await this.roleAccount(tx, businessId, FINANCE_ACCOUNT_ROLES.ACCUMULATED_DEPRECIATION);
      const period = await this.openPeriodById(tx, businessId, current.accountingPeriodId);
      const number = await this.sequence.next(tx, businessId, period.fiscalYearId, period.fiscalYear.name);
      const journal = await tx.financeJournal.create({
        data: {
          businessId, accountingPeriodId: period.id, journalNumber: number.journalNumber, sequenceNumber: number.sequenceNumber,
          type: FinanceJournalType.AUTOMATIC, status: FinanceJournalStatus.POSTED,
          businessDate: period.endsAt, postingDate: period.endsAt, currency: "NPR",
          sourceModule: "FIXED_ASSETS", sourceDocumentType: FINANCE_FIXED_ASSET_SOURCE_TYPES.DEPRECIATION_RUN,
          sourceDocumentId: current.id, sourceDocumentNumber: current.runNumber,
          postingRuleKey: FINANCE_FIXED_ASSET_RULES.DEPRECIATION, postingRuleVersion: 1,
          description: `Fixed asset depreciation ${current.runNumber}`,
          totalDebit: current.totalDepreciation, totalCredit: current.totalDepreciation,
          postedAt: new Date(), postedById: actor.actorUserId, postedByName: actor.actorName,
          createdById: current.createdById, createdByName: current.createdByName,
        },
      });
      let lineNumber = 1;
      for (const line of stored) {
        const dims = this.dimensionSnapshot(line.dimensionSnapshot);
        await this.createJournalLine(tx, journal.id, lineNumber++, expense.id, `Depreciation expense · ${line.assetCodeSnapshot} ${line.assetNameSnapshot}`, line.depreciationAmount, this.zero(), dims, { authority: "C-W4C", assetId: line.assetId, runId: current.id });
        await this.createJournalLine(tx, journal.id, lineNumber++, accumulated.id, `Accumulated depreciation · ${line.assetCodeSnapshot} ${line.assetNameSnapshot}`, this.zero(), line.depreciationAmount, dims, { authority: "C-W4C", assetId: line.assetId, runId: current.id });
      }
      const changed = await tx.financeFixedAssetDepreciationRun.updateMany({
        where: { id: current.id, businessId, version: expectedVersion, status: FinanceFixedAssetDepreciationRunStatus.APPROVED },
        data: {
          status: FinanceFixedAssetDepreciationRunStatus.POSTED,
          postedAt: new Date(), postedById: actor.actorUserId, postedByName: actor.actorName,
          postedJournalId: journal.id, postedJournalNumber: journal.journalNumber,
          version: { increment: 1 },
        },
      });
      if (changed.count !== 1) throw new ConflictException("Depreciation run changed concurrently. Refresh and retry.");
      const updated = await tx.financeFixedAssetDepreciationRun.findUniqueOrThrow({ where: { id: current.id } });
      await this.audit(tx, businessId, "FINANCE_FIXED_ASSET_DEPRECIATION_RUN", current.id, FINANCE_FIXED_ASSET_ACTIONS.DEPRECIATION_RUN_POSTED, { ...actor, reason }, this.runState(current), this.runState(updated), {
        journalId: journal.id, journalNumber: journal.journalNumber, totalDepreciation: current.totalDepreciation.toFixed(2), calculationFingerprint: current.calculationFingerprint,
      });
      return updated;
    }, this.serializable());
  }

  async reverseDepreciationRun(
    businessId: string,
    runId: string,
    input: FinanceFixedAssetReversalInput,
    actor: FinanceFixedAssetActorContext = {},
  ) {
    const expectedVersion = this.requiredVersion(input.expectedVersion);
    const reason = this.reason(input.reason ?? actor.reason, "Reversal reason");
    const postingDate = this.date(input.postingDate, "postingDate");
    return this.prisma.$transaction(async (tx) => {
      const current = await tx.financeFixedAssetDepreciationRun.findFirst({ where: { id: runId, businessId } });
      if (!current) throw new NotFoundException("Fixed-asset depreciation run not found.");
      if (current.status === FinanceFixedAssetDepreciationRunStatus.REVERSED) return current;
      if (current.status !== FinanceFixedAssetDepreciationRunStatus.POSTED || !current.postedJournalId) {
        throw new ConflictException("Only a POSTED depreciation run can be reversed.");
      }
      if (current.version !== expectedVersion) throw new ConflictException("Depreciation run changed concurrently. Refresh and retry.");
      const lineAssetIds = await tx.financeFixedAssetDepreciationRunLine.findMany({
        where: { businessId, runId: current.id }, select: { assetId: true },
      });
      if (lineAssetIds.length) {
        const assetIds = lineAssetIds.map((row) => row.assetId);
        const disposal = await tx.financeFixedAssetDisposal.findFirst({
          where: {
            businessId,
            assetId: { in: assetIds },
            status: FinanceFixedAssetDisposalStatus.POSTED,
          },
        });
        if (disposal) {
          throw new ConflictException("Reverse dependent posted asset disposal before reversing depreciation that contributed to its net book value.");
        }
        const laterRuns = await tx.financeFixedAssetDepreciationRun.findMany({
          where: {
            businessId,
            status: FinanceFixedAssetDepreciationRunStatus.POSTED,
            periodEndsAtSnapshot: { gt: current.periodEndsAtSnapshot },
          },
          select: { id: true, runNumber: true },
        });
        if (laterRuns.length) {
          const laterLine = await tx.financeFixedAssetDepreciationRunLine.findFirst({
            where: {
              businessId,
              assetId: { in: assetIds },
              runId: { in: laterRuns.map((row) => row.id) },
            },
          });
          if (laterLine) {
            throw new ConflictException("Reverse later posted depreciation runs for the affected assets before reversing this earlier run.");
          }
        }
      }
      const reversal = await this.reverseGeneratedJournal(
        tx, businessId, current.postedJournalId, postingDate,
        FINANCE_FIXED_ASSET_SOURCE_TYPES.DEPRECIATION_REVERSAL,
        FINANCE_FIXED_ASSET_RULES.DEPRECIATION_REVERSAL,
        reason, actor,
      );
      const changed = await tx.financeFixedAssetDepreciationRun.updateMany({
        where: { id: current.id, businessId, version: expectedVersion, status: FinanceFixedAssetDepreciationRunStatus.POSTED },
        data: {
          status: FinanceFixedAssetDepreciationRunStatus.REVERSED,
          reversedAt: new Date(), reversedById: actor.actorUserId, reversedByName: actor.actorName,
          reversalReason: reason, reversalJournalId: reversal.id, reversalJournalNumber: reversal.journalNumber,
          version: { increment: 1 },
        },
      });
      if (changed.count !== 1) throw new ConflictException("Depreciation run changed concurrently. Refresh and retry.");
      const updated = await tx.financeFixedAssetDepreciationRun.findUniqueOrThrow({ where: { id: current.id } });
      await this.audit(tx, businessId, "FINANCE_FIXED_ASSET_DEPRECIATION_RUN", current.id, FINANCE_FIXED_ASSET_ACTIONS.DEPRECIATION_RUN_REVERSED, { ...actor, reason }, this.runState(current), this.runState(updated), { reversalJournalId: reversal.id, reversalJournalNumber: reversal.journalNumber });
      return updated;
    }, this.serializable());
  }

  async createDisposal(
    businessId: string,
    assetId: string,
    input: FinanceFixedAssetDisposalInput,
    actor: FinanceFixedAssetActorContext = {},
  ) {
    return this.prisma.$transaction(async (tx) => {
      const asset = await tx.financeFixedAsset.findFirst({ where: { id: assetId, businessId } });
      if (!asset) throw new NotFoundException("Finance fixed asset not found.");
      if (asset.status !== FinanceFixedAssetStatus.ACTIVE) throw new ConflictException("Only an ACTIVE fixed asset can enter disposal.");
      const active = await tx.financeFixedAssetDisposal.findFirst({
        where: {
          businessId, assetId,
          status: { in: [FinanceFixedAssetDisposalStatus.DRAFT, FinanceFixedAssetDisposalStatus.APPROVED, FinanceFixedAssetDisposalStatus.POSTED] },
        },
      });
      if (active) throw new ConflictException(`Asset already has an active disposal (${active.disposalNumber}).`);

      const disposalDate = this.date(input.disposalDate, "disposalDate");
      const proceedsAmount = this.money(input.proceedsAmount ?? 0, "proceedsAmount");
      if (proceedsAmount.lessThan(0)) throw new BadRequestException("Disposal proceeds cannot be negative.");
      const plan = await this.disposalPlan(tx, businessId, asset, disposalDate, proceedsAmount, input.proceedsAccountId);
      const latest = await tx.financeFixedAssetDisposal.findFirst({
        where: { businessId, assetId }, orderBy: { revision: "desc" }, select: { revision: true },
      });
      const revision = (latest?.revision ?? 0) + 1;
      const disposalNumber = `DISP-${asset.assetCode}-${String(revision).padStart(2, "0")}`.replace(/\s+/g, "-").slice(0, 100);
      const row = await tx.financeFixedAssetDisposal.create({
        data: {
          businessId, assetId, revision, disposalNumber, disposalDate,
          proceedsAmount, proceedsAccountId: plan.proceedsAccount?.id,
          proceedsAccountCode: plan.proceedsAccount?.code, proceedsAccountName: plan.proceedsAccount?.name,
          acquisitionCostSnapshot: asset.acquisitionCost,
          accumulatedDepreciation: plan.accumulatedDepreciation,
          netBookValue: plan.netBookValue,
          gainAmount: plan.gainAmount, lossAmount: plan.lossAmount,
          calculationFingerprint: plan.fingerprint,
          note: this.optionalText(input.note, 500),
          createdById: actor.actorUserId, createdByName: actor.actorName,
        },
      });
      await this.audit(tx, businessId, "FINANCE_FIXED_ASSET_DISPOSAL", row.id, FINANCE_FIXED_ASSET_ACTIONS.DISPOSAL_CREATED, actor, null, this.disposalState(row));
      return this.disposalResponse(row);
    }, this.serializable());
  }

  async approveDisposal(
    businessId: string,
    disposalId: string,
    input: FinanceFixedAssetVersionInput,
    actor: FinanceFixedAssetActorContext = {},
  ) {
    const expectedVersion = this.requiredVersion(input.expectedVersion);
    return this.prisma.$transaction(async (tx) => {
      const current = await tx.financeFixedAssetDisposal.findFirst({ where: { id: disposalId, businessId } });
      if (!current) throw new NotFoundException("Fixed-asset disposal not found.");
      if (current.status === FinanceFixedAssetDisposalStatus.APPROVED) return this.disposalResponse(current);
      if (current.status !== FinanceFixedAssetDisposalStatus.DRAFT) throw new ConflictException("Only a DRAFT asset disposal can be approved.");
      if (current.version !== expectedVersion) throw new ConflictException("Asset disposal changed concurrently. Refresh and retry.");
      this.assertMakerChecker(current.createdById, actor);
      const changed = await tx.financeFixedAssetDisposal.updateMany({
        where: { id: current.id, businessId, version: expectedVersion, status: FinanceFixedAssetDisposalStatus.DRAFT },
        data: {
          status: FinanceFixedAssetDisposalStatus.APPROVED,
          approvedAt: new Date(), approvedById: actor.actorUserId, approvedByName: actor.actorName,
          version: { increment: 1 },
        },
      });
      if (changed.count !== 1) throw new ConflictException("Asset disposal changed concurrently. Refresh and retry.");
      const updated = await tx.financeFixedAssetDisposal.findUniqueOrThrow({ where: { id: current.id } });
      await this.audit(tx, businessId, "FINANCE_FIXED_ASSET_DISPOSAL", current.id, FINANCE_FIXED_ASSET_ACTIONS.DISPOSAL_APPROVED, actor, this.disposalState(current), this.disposalState(updated), {
        makerChecker: current.createdById !== actor.actorUserId,
        ownerOverride: current.createdById === actor.actorUserId && String(actor.actorRole ?? "").toUpperCase() === "OWNER",
      });
      return this.disposalResponse(updated);
    }, this.serializable());
  }

  async cancelDisposal(
    businessId: string,
    disposalId: string,
    input: FinanceFixedAssetVersionInput,
    actor: FinanceFixedAssetActorContext = {},
  ) {
    const expectedVersion = this.requiredVersion(input.expectedVersion);
    const reason = this.reason(input.reason ?? actor.reason, "Cancellation reason");
    return this.prisma.$transaction(async (tx) => {
      const current = await tx.financeFixedAssetDisposal.findFirst({ where: { id: disposalId, businessId } });
      if (!current) throw new NotFoundException("Fixed-asset disposal not found.");
      if (current.status === FinanceFixedAssetDisposalStatus.CANCELLED) return this.disposalResponse(current);
      if (
        current.status !== FinanceFixedAssetDisposalStatus.DRAFT &&
        current.status !== FinanceFixedAssetDisposalStatus.APPROVED
      ) {
        throw new ConflictException("Cancel is available only before disposal posting. Posted disposal requires governed reversal.");
      }
      if (current.version !== expectedVersion) throw new ConflictException("Asset disposal changed concurrently. Refresh and retry.");
      const changed = await tx.financeFixedAssetDisposal.updateMany({
        where: { id: current.id, businessId, version: expectedVersion, status: current.status },
        data: {
          status: FinanceFixedAssetDisposalStatus.CANCELLED,
          cancelledAt: new Date(), cancelledById: actor.actorUserId, cancelledByName: actor.actorName,
          cancelReason: reason, version: { increment: 1 },
        },
      });
      if (changed.count !== 1) throw new ConflictException("Asset disposal changed concurrently. Refresh and retry.");
      const updated = await tx.financeFixedAssetDisposal.findUniqueOrThrow({ where: { id: current.id } });
      await this.audit(tx, businessId, "FINANCE_FIXED_ASSET_DISPOSAL", current.id, FINANCE_FIXED_ASSET_ACTIONS.DISPOSAL_CANCELLED, { ...actor, reason }, this.disposalState(current), this.disposalState(updated));
      return this.disposalResponse(updated);
    }, this.serializable());
  }

  async postDisposal(
    businessId: string,
    disposalId: string,
    input: FinanceFixedAssetVersionInput,
    actor: FinanceFixedAssetActorContext = {},
  ) {
    const expectedVersion = this.requiredVersion(input.expectedVersion);
    const reason = this.reason(input.reason ?? actor.reason, "Posting reason");
    return this.prisma.$transaction(async (tx) => {
      const current = await tx.financeFixedAssetDisposal.findFirst({ where: { id: disposalId, businessId } });
      if (!current) throw new NotFoundException("Fixed-asset disposal not found.");
      if (current.status === FinanceFixedAssetDisposalStatus.POSTED) return this.disposalResponse(current);
      if (current.status !== FinanceFixedAssetDisposalStatus.APPROVED) throw new ConflictException("Only an APPROVED asset disposal can be posted.");
      if (current.version !== expectedVersion) throw new ConflictException("Asset disposal changed concurrently. Refresh and retry.");
      const asset = await tx.financeFixedAsset.findFirst({ where: { id: current.assetId, businessId } });
      if (!asset) throw new ConflictException("Asset record is unavailable during disposal posting.");
      if (asset.status !== FinanceFixedAssetStatus.ACTIVE) throw new ConflictException("Asset is no longer ACTIVE.");

      const plan = await this.disposalPlan(tx, businessId, asset, current.disposalDate, current.proceedsAmount, current.proceedsAccountId);
      if (plan.fingerprint !== current.calculationFingerprint) {
        throw new ConflictException("Asset net book value or disposal economics changed after approval. Cancel this disposal and prepare a fresh one.");
      }
      const period = await this.openPeriodForDate(tx, businessId, current.disposalDate);
      const fixedAssets = await this.roleAccount(tx, businessId, FINANCE_ACCOUNT_ROLES.FIXED_ASSETS);
      const accumulated = await this.roleAccount(tx, businessId, FINANCE_ACCOUNT_ROLES.ACCUMULATED_DEPRECIATION);
      const gain = plan.gainAmount.greaterThan(0) ? await this.roleAccount(tx, businessId, FINANCE_ACCOUNT_ROLES.GAIN_ON_ASSET_DISPOSAL) : null;
      const loss = plan.lossAmount.greaterThan(0) ? await this.roleAccount(tx, businessId, FINANCE_ACCOUNT_ROLES.LOSS_ON_ASSET_DISPOSAL) : null;
      const debit = plan.proceedsAmount.add(plan.accumulatedDepreciation).add(plan.lossAmount).toDecimalPlaces(2);
      const credit = asset.acquisitionCost.add(plan.gainAmount).toDecimalPlaces(2);
      if (!debit.equals(credit)) throw new ConflictException("Asset disposal journal is not balanced.");

      const number = await this.sequence.next(tx, businessId, period.fiscalYearId, period.fiscalYear.name);
      const journal = await tx.financeJournal.create({
        data: {
          businessId, accountingPeriodId: period.id, journalNumber: number.journalNumber, sequenceNumber: number.sequenceNumber,
          type: FinanceJournalType.AUTOMATIC, status: FinanceJournalStatus.POSTED,
          businessDate: current.disposalDate, postingDate: current.disposalDate, currency: "NPR",
          sourceModule: "FIXED_ASSETS", sourceDocumentType: FINANCE_FIXED_ASSET_SOURCE_TYPES.DISPOSAL,
          sourceDocumentId: current.id, sourceDocumentNumber: current.disposalNumber,
          postingRuleKey: FINANCE_FIXED_ASSET_RULES.DISPOSAL, postingRuleVersion: 1,
          description: `Fixed asset disposal ${asset.assetCode} · ${asset.name}`,
          totalDebit: debit, totalCredit: credit,
          postedAt: new Date(), postedById: actor.actorUserId, postedByName: actor.actorName,
          createdById: current.createdById, createdByName: current.createdByName,
        },
      });
      const dims = this.dimensionSnapshot(asset.dimensionSnapshot);
      let n = 1;
      if (plan.proceedsAmount.greaterThan(0) && plan.proceedsAccount) {
        await this.createJournalLine(tx, journal.id, n++, plan.proceedsAccount.id, `Disposal proceeds · ${asset.assetCode}`, plan.proceedsAmount, this.zero(), [], { authority: "C-W4C", assetId: asset.id, disposalId: current.id });
      }
      if (plan.accumulatedDepreciation.greaterThan(0)) {
        await this.createJournalLine(tx, journal.id, n++, accumulated.id, `Derecognize accumulated depreciation · ${asset.assetCode}`, plan.accumulatedDepreciation, this.zero(), dims, { authority: "C-W4C", assetId: asset.id, disposalId: current.id });
      }
      if (plan.lossAmount.greaterThan(0) && loss) {
        await this.createJournalLine(tx, journal.id, n++, loss.id, `Loss on asset disposal · ${asset.assetCode}`, plan.lossAmount, this.zero(), dims, { authority: "C-W4C", assetId: asset.id, disposalId: current.id });
      }
      await this.createJournalLine(tx, journal.id, n++, fixedAssets.id, `Derecognize fixed asset cost · ${asset.assetCode}`, this.zero(), asset.acquisitionCost, dims, { authority: "C-W4C", assetId: asset.id, disposalId: current.id });
      if (plan.gainAmount.greaterThan(0) && gain) {
        await this.createJournalLine(tx, journal.id, n++, gain.id, `Gain on asset disposal · ${asset.assetCode}`, this.zero(), plan.gainAmount, dims, { authority: "C-W4C", assetId: asset.id, disposalId: current.id });
      }

      const disposalChanged = await tx.financeFixedAssetDisposal.updateMany({
        where: { id: current.id, businessId, version: expectedVersion, status: FinanceFixedAssetDisposalStatus.APPROVED },
        data: {
          status: FinanceFixedAssetDisposalStatus.POSTED,
          postedAt: new Date(), postedById: actor.actorUserId, postedByName: actor.actorName,
          postedJournalId: journal.id, postedJournalNumber: journal.journalNumber,
          version: { increment: 1 },
        },
      });
      if (disposalChanged.count !== 1) throw new ConflictException("Asset disposal changed concurrently. Refresh and retry.");
      const assetChanged = await tx.financeFixedAsset.updateMany({
        where: { id: asset.id, businessId, status: FinanceFixedAssetStatus.ACTIVE },
        data: {
          status: FinanceFixedAssetStatus.DISPOSED,
          disposedAt: current.disposalDate, disposedById: actor.actorUserId, disposedByName: actor.actorName,
          version: { increment: 1 },
        },
      });
      if (assetChanged.count !== 1) throw new ConflictException("Asset lifecycle changed concurrently. Refresh and retry.");
      const updated = await tx.financeFixedAssetDisposal.findUniqueOrThrow({ where: { id: current.id } });
      await this.audit(tx, businessId, "FINANCE_FIXED_ASSET_DISPOSAL", current.id, FINANCE_FIXED_ASSET_ACTIONS.DISPOSAL_POSTED, { ...actor, reason }, this.disposalState(current), this.disposalState(updated), {
        journalId: journal.id, journalNumber: journal.journalNumber,
        acquisitionCost: asset.acquisitionCost.toFixed(2), accumulatedDepreciation: plan.accumulatedDepreciation.toFixed(2),
        netBookValue: plan.netBookValue.toFixed(2), proceedsAmount: plan.proceedsAmount.toFixed(2),
        gainAmount: plan.gainAmount.toFixed(2), lossAmount: plan.lossAmount.toFixed(2),
      });
      return this.disposalResponse(updated);
    }, this.serializable());
  }

  async reverseDisposal(
    businessId: string,
    disposalId: string,
    input: FinanceFixedAssetReversalInput,
    actor: FinanceFixedAssetActorContext = {},
  ) {
    const expectedVersion = this.requiredVersion(input.expectedVersion);
    const reason = this.reason(input.reason ?? actor.reason, "Reversal reason");
    const postingDate = this.date(input.postingDate, "postingDate");
    return this.prisma.$transaction(async (tx) => {
      const current = await tx.financeFixedAssetDisposal.findFirst({ where: { id: disposalId, businessId } });
      if (!current) throw new NotFoundException("Fixed-asset disposal not found.");
      if (current.status === FinanceFixedAssetDisposalStatus.REVERSED) return this.disposalResponse(current);
      if (current.status !== FinanceFixedAssetDisposalStatus.POSTED || !current.postedJournalId) throw new ConflictException("Only a POSTED asset disposal can be reversed.");
      if (current.version !== expectedVersion) throw new ConflictException("Asset disposal changed concurrently. Refresh and retry.");
      const asset = await tx.financeFixedAsset.findFirst({ where: { id: current.assetId, businessId } });
      if (!asset || asset.status !== FinanceFixedAssetStatus.DISPOSED) throw new ConflictException("Asset is not in DISPOSED status.");
      const reversal = await this.reverseGeneratedJournal(
        tx, businessId, current.postedJournalId, postingDate,
        FINANCE_FIXED_ASSET_SOURCE_TYPES.DISPOSAL_REVERSAL,
        FINANCE_FIXED_ASSET_RULES.DISPOSAL_REVERSAL,
        reason, actor,
      );
      const disposalChanged = await tx.financeFixedAssetDisposal.updateMany({
        where: { id: current.id, businessId, version: expectedVersion, status: FinanceFixedAssetDisposalStatus.POSTED },
        data: {
          status: FinanceFixedAssetDisposalStatus.REVERSED,
          reversedAt: new Date(), reversedById: actor.actorUserId, reversedByName: actor.actorName,
          reversalReason: reason, reversalJournalId: reversal.id, reversalJournalNumber: reversal.journalNumber,
          version: { increment: 1 },
        },
      });
      if (disposalChanged.count !== 1) throw new ConflictException("Asset disposal changed concurrently. Refresh and retry.");
      const assetChanged = await tx.financeFixedAsset.updateMany({
        where: { id: asset.id, businessId, status: FinanceFixedAssetStatus.DISPOSED },
        data: { status: FinanceFixedAssetStatus.ACTIVE, disposedAt: null, disposedById: null, disposedByName: null, version: { increment: 1 } },
      });
      if (assetChanged.count !== 1) throw new ConflictException("Asset lifecycle changed concurrently. Refresh and retry.");
      const updated = await tx.financeFixedAssetDisposal.findUniqueOrThrow({ where: { id: current.id } });
      await this.audit(tx, businessId, "FINANCE_FIXED_ASSET_DISPOSAL", current.id, FINANCE_FIXED_ASSET_ACTIONS.DISPOSAL_REVERSED, { ...actor, reason }, this.disposalState(current), this.disposalState(updated), { reversalJournalId: reversal.id, reversalJournalNumber: reversal.journalNumber });
      return this.disposalResponse(updated);
    }, this.serializable());
  }

  private async validateSourceLine(
    tx: Prisma.TransactionClient,
    businessId: string,
    sourceJournalLineId: string,
    acquisitionCost: Prisma.Decimal,
    excludeAssetId?: string,
  ) {
    const fixedAssets = await this.roleAccount(tx, businessId, FINANCE_ACCOUNT_ROLES.FIXED_ASSETS);
    const source = await tx.financeJournalLine.findFirst({
      where: {
        id: sourceJournalLineId,
        accountId: fixedAssets.id,
        debitAmount: { gt: 0 },
        creditAmount: { equals: 0 },
        journal: { businessId, status: FinanceJournalStatus.POSTED },
      },
      include: { journal: true, dimensions: true },
    });
    if (!source) {
      throw new ConflictException("Asset must link to a POSTED Finance journal line that debits the canonical Fixed Assets account.");
    }
    if (source.journal.sourceDocumentType === FINANCE_FIXED_ASSET_SOURCE_TYPES.DISPOSAL_REVERSAL) {
      throw new ConflictException("A Fixed Asset disposal-reversal journal restores an existing asset and cannot be reused to register a new asset.");
    }
    if (source.journal.sourceDocumentType === "OPENING_BALANCE") {
      throw new ConflictException(
        "Opening-balance journals must be registered through the dedicated Finance opening fixed-asset authority.",
      );
    }
    const allocation = await tx.financeFixedAsset.aggregate({
      where: {
        businessId,
        sourceJournalLineId,
        status: { not: FinanceFixedAssetStatus.CANCELLED },
        ...(excludeAssetId ? { id: { not: excludeAssetId } } : {}),
      },
      _sum: { acquisitionCost: true },
    });
    const used = allocation._sum.acquisitionCost ?? this.zero();
    if (used.add(acquisitionCost).greaterThan(source.debitAmount)) {
      throw new ConflictException(
        `Asset allocation exceeds linked Fixed Assets GL debit. Posted=${source.debitAmount.toFixed(2)} Allocated=${used.toFixed(2)} Requested=${acquisitionCost.toFixed(2)}.`,
      );
    }
    return source;
  }

  private async buildDepreciationPlan(
    tx: Prisma.TransactionClient,
    businessId: string,
    accountingPeriodId: string,
    excludeRunId?: string,
  ): Promise<DepPlan> {
    const period = await this.openPeriodById(tx, businessId, accountingPeriodId);
    const active = await tx.financeFixedAssetDepreciationRun.findFirst({
      where: {
        businessId,
        accountingPeriodId,
        ...(excludeRunId ? { id: { not: excludeRunId } } : {}),
        status: {
          in: [
            FinanceFixedAssetDepreciationRunStatus.DRAFT,
            FinanceFixedAssetDepreciationRunStatus.APPROVED,
            FinanceFixedAssetDepreciationRunStatus.POSTED,
          ],
        },
      },
    });
    if (active) throw new ConflictException(`An active depreciation run (${active.runNumber}) already exists for this accounting period.`);
    const later = await tx.financeFixedAssetDepreciationRun.findFirst({
      where: {
        businessId,
        status: FinanceFixedAssetDepreciationRunStatus.POSTED,
        periodEndsAtSnapshot: { gt: period.endsAt },
      },
    });
    if (later) throw new ConflictException(`Depreciation is already posted through later period ${later.periodKeySnapshot}. Reverse later depreciation first.`);

    const assets = await tx.financeFixedAsset.findMany({
      where: {
        businessId,
        status: FinanceFixedAssetStatus.ACTIVE,
        depreciationStartDate: { lte: period.endsAt },
      },
      orderBy: { assetCode: "asc" },
    });
    const postedRuns = await tx.financeFixedAssetDepreciationRun.findMany({
      where: {
        businessId,
        status: FinanceFixedAssetDepreciationRunStatus.POSTED,
        periodEndsAtSnapshot: { lte: period.endsAt },
      },
      select: { id: true },
    });
    const postedLines = postedRuns.length && assets.length
      ? await tx.financeFixedAssetDepreciationRunLine.findMany({
          where: {
            businessId,
            runId: { in: postedRuns.map((row) => row.id) },
            assetId: { in: assets.map((row) => row.id) },
          },
          select: { assetId: true, depreciationAmount: true },
        })
      : [];
    const already = new Map<string, Prisma.Decimal>();
    for (const row of postedLines) {
      already.set(row.assetId, (already.get(row.assetId) ?? this.zero()).add(row.depreciationAmount));
    }

    const lines: DepLine[] = [];
    let total = this.zero();
    for (const asset of assets) {
      const elapsed = Math.min(asset.usefulLifeMonths, this.monthCountInclusive(asset.depreciationStartDate, period.endsAt));
      if (elapsed <= 0) continue;
      const futureDepreciationBasis = asset.acquisitionCost
        .minus(asset.openingAccumulatedDepreciation)
        .toDecimalPlaces(2);
      const entitlement = this.cumulativeEntitlement(
        futureDepreciationBasis,
        asset.residualValue,
        asset.depreciationMethod,
        asset.usefulLifeMonths,
        asset.annualRatePercent,
        elapsed,
      );
      const posted = (already.get(asset.id) ?? this.zero()).toDecimalPlaces(2);
      if (posted.greaterThan(entitlement)) {
        throw new ConflictException(`Posted depreciation exceeds deterministic entitlement for asset ${asset.assetCode}.`);
      }
      const amount = entitlement.minus(posted).toDecimalPlaces(2);
      if (!amount.greaterThan(0)) continue;
      const openingAccumulated = asset.openingAccumulatedDepreciation
        .add(posted)
        .toDecimalPlaces(2);
      const closingAccumulated = openingAccumulated.add(amount).toDecimalPlaces(2);
      const rawNbv = asset.acquisitionCost.minus(closingAccumulated).toDecimalPlaces(2);
      const closingNbv = rawNbv.lessThan(asset.residualValue) ? asset.residualValue : rawNbv;
      lines.push({
        assetId: asset.id,
        assetCode: asset.assetCode,
        assetName: asset.name,
        acquisitionCost: asset.acquisitionCost,
        residualValue: asset.residualValue,
        method: asset.depreciationMethod,
        usefulLifeMonths: asset.usefulLifeMonths,
        annualRatePercent: asset.annualRatePercent,
        elapsedMonths: elapsed,
        openingAccumulated,
        depreciationAmount: amount,
        closingAccumulated,
        closingNetBookValue: closingNbv,
        dimensions: this.dimensionSnapshot(asset.dimensionSnapshot),
      });
      total = total.add(amount);
    }
    total = total.toDecimalPlaces(2);
    const fingerprint = createHash("sha256")
      .update(JSON.stringify({
        periodId: period.id,
        periodKey: period.periodKey,
        periodEndsAt: period.endsAt.toISOString(),
        total: total.toFixed(2),
        lines: lines.map((line) => ({
          assetId: line.assetId,
          elapsed: line.elapsedMonths,
          opening: line.openingAccumulated.toFixed(2),
          amount: line.depreciationAmount.toFixed(2),
          closing: line.closingAccumulated.toFixed(2),
          nbv: line.closingNetBookValue.toFixed(2),
          dimensions: line.dimensions,
        })),
      }))
      .digest("hex");
    return { period, lines, totalDepreciation: total, fingerprint };
  }

  private cumulativeEntitlement(
    cost: Prisma.Decimal,
    residual: Prisma.Decimal,
    method: FinanceFixedAssetDepreciationMethod,
    usefulLifeMonths: number,
    annualRatePercent: Prisma.Decimal | null,
    elapsedMonths: number,
  ) {
    const depreciable = cost.minus(residual).toDecimalPlaces(2);
    if (!depreciable.greaterThan(0)) return this.zero();
    const months = Math.min(usefulLifeMonths, Math.max(0, elapsedMonths));
    if (!months) return this.zero();
    if (method === FinanceFixedAssetDepreciationMethod.STRAIGHT_LINE) {
      if (months >= usefulLifeMonths) return depreciable;
      return depreciable.mul(months).div(usefulLifeMonths).toDecimalPlaces(2);
    }
    if (!annualRatePercent) throw new ConflictException("Declining-balance asset is missing annual depreciation rate.");
    const monthlyRate = annualRatePercent.div(1200);
    let accumulated = this.zero();
    for (let month = 1; month <= months; month += 1) {
      const nbv = cost.minus(accumulated).toDecimalPlaces(2);
      const remaining = nbv.minus(residual).toDecimalPlaces(2);
      if (!remaining.greaterThan(0)) break;
      let amount = month === usefulLifeMonths ? remaining : nbv.mul(monthlyRate).toDecimalPlaces(2);
      if (amount.lessThan(0)) amount = this.zero();
      if (amount.greaterThan(remaining)) amount = remaining;
      accumulated = accumulated.add(amount).toDecimalPlaces(2);
    }
    return accumulated.greaterThan(depreciable) ? depreciable : accumulated;
  }

  private async disposalPlan(
    tx: Prisma.TransactionClient,
    businessId: string,
    asset: {
      id: string;
      assetCode: string;
      acquisitionCost: Prisma.Decimal;
      openingAccumulatedDepreciation: Prisma.Decimal;
      dimensionSnapshot: Prisma.JsonValue | null;
    },
    disposalDate: Date,
    proceedsAmount: Prisma.Decimal,
    proceedsAccountId?: unknown,
  ) {
    const runs = await tx.financeFixedAssetDepreciationRun.findMany({
      where: { businessId, status: FinanceFixedAssetDepreciationRunStatus.POSTED },
      select: { id: true, periodEndsAtSnapshot: true, periodKeySnapshot: true },
    });
    for (const run of runs.filter((row) => row.periodEndsAtSnapshot > disposalDate)) {
      const dependent = await tx.financeFixedAssetDepreciationRunLine.findFirst({
        where: { businessId, runId: run.id, assetId: asset.id },
      });
      if (dependent) throw new ConflictException(`Asset ${asset.assetCode} has depreciation posted after disposal date (${run.periodKeySnapshot}). Reverse later depreciation first.`);
    }
    const eligibleRunIds = runs.filter((row) => row.periodEndsAtSnapshot <= disposalDate).map((row) => row.id);
    const aggregate = eligibleRunIds.length
      ? await tx.financeFixedAssetDepreciationRunLine.aggregate({
          where: { businessId, assetId: asset.id, runId: { in: eligibleRunIds } },
          _sum: { depreciationAmount: true },
        })
      : null;
    const accumulated = asset.openingAccumulatedDepreciation
      .add(aggregate?._sum.depreciationAmount ?? this.zero())
      .toDecimalPlaces(2);
    if (accumulated.greaterThan(asset.acquisitionCost)) throw new ConflictException("Asset accumulated depreciation exceeds acquisition cost.");
    const nbv = asset.acquisitionCost.minus(accumulated).toDecimalPlaces(2);
    const delta = proceedsAmount.minus(nbv).toDecimalPlaces(2);
    const gain = delta.greaterThan(0) ? delta : this.zero();
    const loss = delta.lessThan(0) ? delta.abs() : this.zero();
    const proceedsAccount = proceedsAmount.greaterThan(0)
      ? await this.proceedsAccount(tx, businessId, proceedsAccountId)
      : null;
    const dimensions = this.dimensionSnapshot(asset.dimensionSnapshot);
    const fingerprint = createHash("sha256")
      .update(JSON.stringify({
        assetId: asset.id,
        disposalDate: disposalDate.toISOString(),
        proceedsAmount: proceedsAmount.toFixed(2),
        proceedsAccountId: proceedsAccount?.id ?? null,
        cost: asset.acquisitionCost.toFixed(2),
        accumulated: accumulated.toFixed(2),
        nbv: nbv.toFixed(2),
        gain: gain.toFixed(2),
        loss: loss.toFixed(2),
        dimensions,
      }))
      .digest("hex");
    return { accumulatedDepreciation: accumulated, netBookValue: nbv, gainAmount: gain, lossAmount: loss, proceedsAmount, proceedsAccount, dimensions, fingerprint };
  }

  private async proceedsAccount(tx: Prisma.TransactionClient, businessId: string, value: unknown): Promise<RoleAccount> {
    const accountId = this.requiredText(value, "proceedsAccountId", 100);
    const allowedRoles = await tx.financeAccountRoleMap.findMany({
      where: {
        businessId,
        roleKey: { in: [FINANCE_ACCOUNT_ROLES.CASH_ON_HAND, FINANCE_ACCOUNT_ROLES.ACCOUNTS_RECEIVABLE_CONTROL] },
        isActive: true,
      },
      select: { accountId: true },
    });
    const bank = await tx.financeBankAccount.findFirst({
      where: { businessId, financeControlAccountId: accountId, status: "ACTIVE" },
      select: { financeControlAccountId: true },
    });
    const allowed = new Set(allowedRoles.map((row) => row.accountId));
    if (bank) allowed.add(bank.financeControlAccountId);
    if (!allowed.has(accountId)) {
      throw new BadRequestException("Disposal proceeds account must be canonical Cash, Accounts Receivable, or an active Finance Bank control account.");
    }
    const account = await tx.financeAccount.findFirst({
      where: { id: accountId, businessId, status: FinanceAccountStatus.ACTIVE, isPostingAccount: true },
      select: { id: true, code: true, name: true },
    });
    if (!account) throw new BadRequestException("Disposal proceeds Finance account is unavailable.");
    return account;
  }

  private async reverseGeneratedJournal(
    tx: Prisma.TransactionClient,
    businessId: string,
    journalId: string,
    postingDate: Date,
    sourceDocumentType: string,
    postingRuleKey: string,
    reason: string,
    actor: FinanceFixedAssetActorContext,
  ) {
    const original = await tx.financeJournal.findFirst({
      where: { id: journalId, businessId, status: FinanceJournalStatus.POSTED },
      include: { lines: { orderBy: { lineNumber: "asc" }, include: { dimensions: true } }, reversalJournal: true },
    });
    if (!original) throw new ConflictException("Original fixed-asset Finance journal is unavailable or no longer POSTED.");
    if (original.reversalJournal) throw new ConflictException("Original fixed-asset Finance journal already has a reversal.");
    const period = await this.openPeriodForDate(tx, businessId, postingDate);
    const number = await this.sequence.next(tx, businessId, period.fiscalYearId, period.fiscalYear.name);
    const reversal = await tx.financeJournal.create({
      data: {
        businessId, accountingPeriodId: period.id, journalNumber: number.journalNumber, sequenceNumber: number.sequenceNumber,
        type: FinanceJournalType.REVERSAL, status: FinanceJournalStatus.POSTED,
        businessDate: postingDate, postingDate, currency: original.currency,
        sourceModule: "FIXED_ASSETS", sourceDocumentType,
        sourceDocumentId: original.sourceDocumentId, sourceDocumentNumber: original.sourceDocumentNumber,
        postingRuleKey, postingRuleVersion: 1,
        description: `Reversal of ${original.journalNumber}: ${reason}`,
        totalDebit: original.totalCredit, totalCredit: original.totalDebit,
        postedAt: new Date(), postedById: actor.actorUserId, postedByName: actor.actorName,
        reversalOfJournalId: original.id, createdById: actor.actorUserId, createdByName: actor.actorName,
      },
    });
    for (const source of original.lines) {
      const line = await tx.financeJournalLine.create({
        data: {
          journalId: reversal.id, lineNumber: source.lineNumber, accountId: source.accountId,
          description: `Reversal: ${source.description}`,
          debitAmount: source.creditAmount, creditAmount: source.debitAmount,
          counterpartyKind: source.counterpartyKind, counterpartyId: source.counterpartyId, counterpartyName: source.counterpartyName,
          sourceLineRef: source.sourceLineRef, taxCode: source.taxCode, taxRate: source.taxRate,
          taxAmount: source.taxAmount ? source.taxAmount.negated() : null,
          metadata: source.metadata as Prisma.InputJsonValue,
        },
      });
      for (const dim of source.dimensions) {
        await tx.financeJournalLineDimension.create({
          data: { journalLineId: line.id, dimensionId: dim.dimensionId, dimensionType: dim.dimensionType },
        });
      }
    }
    const changed = await tx.financeJournal.updateMany({
      where: { id: original.id, businessId, status: FinanceJournalStatus.POSTED },
      data: {
        status: FinanceJournalStatus.REVERSED,
        reversedAt: new Date(), reversedById: actor.actorUserId, reversedByName: actor.actorName,
        reversalReason: reason, version: { increment: 1 },
      },
    });
    if (changed.count !== 1) throw new ConflictException("Original fixed-asset Finance journal changed concurrently.");
    return reversal;
  }

  private async roleAccount(tx: Prisma.TransactionClient, businessId: string, roleKey: string): Promise<RoleAccount> {
    const map = await tx.financeAccountRoleMap.findFirst({
      where: {
        businessId, roleKey, isActive: true,
        account: { status: FinanceAccountStatus.ACTIVE, isPostingAccount: true },
      },
      include: { account: true },
    });
    if (!map) throw new ConflictException(`Canonical Finance role ${roleKey} must be mapped to an active posting account.`);
    return { id: map.accountId, code: map.account.code, name: map.account.name };
  }

  private async openPeriodById(tx: Prisma.TransactionClient, businessId: string, accountingPeriodId: string): Promise<PeriodWithFiscalYear> {
    const period = await tx.financeAccountingPeriod.findFirst({
      where: { id: accountingPeriodId, businessId },
      include: { fiscalYear: { select: { id: true, name: true } } },
    });
    if (!period) throw new NotFoundException("Finance accounting period not found.");
    if (period.status !== FinanceAccountingPeriodStatus.OPEN) {
      throw new ConflictException(`Finance accounting period ${period.periodKey} is ${period.status}. Fixed-asset posting requires an OPEN period.`);
    }
    return period;
  }

  private async openPeriodForDate(tx: Prisma.TransactionClient, businessId: string, postingDate: Date): Promise<PeriodWithFiscalYear> {
    const period = await tx.financeAccountingPeriod.findFirst({
      where: { businessId, startsAt: { lte: postingDate }, endsAt: { gte: postingDate } },
      include: { fiscalYear: { select: { id: true, name: true } } },
      orderBy: { startsAt: "desc" },
    });
    if (!period) throw new ConflictException("No Finance accounting period covers the requested posting date.");
    if (period.status !== FinanceAccountingPeriodStatus.OPEN) throw new ConflictException(`Finance accounting period ${period.periodKey} is ${period.status}.`);
    return period;
  }

  private async createJournalLine(
    tx: Prisma.TransactionClient,
    journalId: string,
    lineNumber: number,
    accountId: string,
    description: string,
    debitAmount: Prisma.Decimal,
    creditAmount: Prisma.Decimal,
    dimensions: DimensionBinding[],
    metadata: Record<string, unknown>,
  ) {
    const line = await tx.financeJournalLine.create({
      data: { journalId, lineNumber, accountId, description, debitAmount: debitAmount.toDecimalPlaces(2), creditAmount: creditAmount.toDecimalPlaces(2), metadata: metadata as Prisma.InputJsonValue },
    });
    for (const dim of dimensions) {
      await tx.financeJournalLineDimension.create({
        data: { journalLineId: line.id, dimensionId: dim.dimensionId, dimensionType: dim.dimensionType as any },
      });
    }
    return line;
  }

  private async runDetail(tx: Prisma.TransactionClient, businessId: string, runId: string) {
    const run = await tx.financeFixedAssetDepreciationRun.findFirst({ where: { id: runId, businessId } });
    if (!run) throw new NotFoundException("Fixed-asset depreciation run not found.");
    const lines = await tx.financeFixedAssetDepreciationRunLine.findMany({ where: { businessId, runId }, orderBy: { assetCodeSnapshot: "asc" } });
    return {
      ...run,
      totalDepreciation: run.totalDepreciation.toFixed(2),
      lines: lines.map((line) => ({
        ...line,
        acquisitionCostSnapshot: line.acquisitionCostSnapshot.toFixed(2),
        residualValueSnapshot: line.residualValueSnapshot.toFixed(2),
        annualRatePercentSnapshot: line.annualRatePercentSnapshot?.toFixed(4) ?? null,
        openingAccumulatedDepreciation: line.openingAccumulatedDepreciation.toFixed(2),
        depreciationAmount: line.depreciationAmount.toFixed(2),
        closingAccumulatedDepreciation: line.closingAccumulatedDepreciation.toFixed(2),
        closingNetBookValue: line.closingNetBookValue.toFixed(2),
      })),
    };
  }

  private planResponse(plan: DepPlan) {
    return {
      accountingPeriodId: plan.period.id,
      periodKey: plan.period.periodKey,
      periodName: plan.period.name,
      periodStartsAt: plan.period.startsAt.toISOString(),
      periodEndsAt: plan.period.endsAt.toISOString(),
      lineCount: plan.lines.length,
      totalDepreciation: plan.totalDepreciation.toFixed(2),
      calculationFingerprint: plan.fingerprint,
      lines: plan.lines.map((line) => ({
        assetId: line.assetId, assetCode: line.assetCode, assetName: line.assetName,
        acquisitionCost: line.acquisitionCost.toFixed(2), residualValue: line.residualValue.toFixed(2),
        method: line.method, usefulLifeMonths: line.usefulLifeMonths,
        annualRatePercent: line.annualRatePercent?.toFixed(4) ?? null,
        elapsedMonths: line.elapsedMonths, openingAccumulated: line.openingAccumulated.toFixed(2),
        depreciationAmount: line.depreciationAmount.toFixed(2), closingAccumulated: line.closingAccumulated.toFixed(2),
        closingNetBookValue: line.closingNetBookValue.toFixed(2),
      })),
    };
  }

  private disposalResponse<T extends { proceedsAmount: Prisma.Decimal; acquisitionCostSnapshot: Prisma.Decimal; accumulatedDepreciation: Prisma.Decimal; netBookValue: Prisma.Decimal; gainAmount: Prisma.Decimal; lossAmount: Prisma.Decimal }>(row: T) {
    return {
      ...row,
      proceedsAmount: row.proceedsAmount.toFixed(2),
      acquisitionCostSnapshot: row.acquisitionCostSnapshot.toFixed(2),
      accumulatedDepreciation: row.accumulatedDepreciation.toFixed(2),
      netBookValue: row.netBookValue.toFixed(2),
      gainAmount: row.gainAmount.toFixed(2),
      lossAmount: row.lossAmount.toFixed(2),
    };
  }

  private async audit(
    tx: Prisma.TransactionClient,
    businessId: string,
    entityType: string,
    entityId: string,
    action: string,
    actor: FinanceFixedAssetActorContext,
    beforeState?: unknown,
    afterState?: unknown,
    metadata?: unknown,
  ) {
    await tx.financeAuditEvent.create({
      data: {
        businessId, entityType, entityId, action,
        actorUserId: actor.actorUserId, actorName: actor.actorName, reason: actor.reason,
        beforeState: beforeState == null ? undefined : (beforeState as Prisma.InputJsonValue),
        afterState: afterState == null ? undefined : (afterState as Prisma.InputJsonValue),
        metadata: metadata == null ? undefined : (metadata as Prisma.InputJsonValue),
      },
    });
  }

  private assetState(row: any) {
    return {
      assetCode: row.assetCode, name: row.name, status: row.status, originType: row.originType,
      openingBalanceBatchId: row.openingBalanceBatchId,
      openingAccumulatedDepreciation: row.openingAccumulatedDepreciation?.toFixed?.(2) ?? "0.00",
      openingCarryingAmount: row.openingCarryingAmount?.toFixed?.(2) ?? null,
      sourceJournalId: row.sourceJournalId, sourceJournalLineId: row.sourceJournalLineId,
      acquisitionDate: row.acquisitionDate.toISOString(), capitalizationDate: row.capitalizationDate.toISOString(),
      depreciationStartDate: row.depreciationStartDate.toISOString(), acquisitionCost: row.acquisitionCost.toFixed(2),
      residualValue: row.residualValue.toFixed(2), depreciationMethod: row.depreciationMethod,
      usefulLifeMonths: row.usefulLifeMonths, annualRatePercent: row.annualRatePercent?.toFixed(4) ?? null,
      version: row.version,
    };
  }
  private runState(row: any) {
    return {
      runNumber: row.runNumber, periodKey: row.periodKeySnapshot, status: row.status,
      lineCount: row.lineCount, totalDepreciation: row.totalDepreciation.toFixed(2),
      calculationFingerprint: row.calculationFingerprint, postedJournalNumber: row.postedJournalNumber,
      version: row.version,
    };
  }
  private disposalState(row: any) {
    return {
      disposalNumber: row.disposalNumber, assetId: row.assetId, status: row.status,
      disposalDate: row.disposalDate.toISOString(), proceedsAmount: row.proceedsAmount.toFixed(2),
      acquisitionCost: row.acquisitionCostSnapshot.toFixed(2), accumulatedDepreciation: row.accumulatedDepreciation.toFixed(2),
      netBookValue: row.netBookValue.toFixed(2), gainAmount: row.gainAmount.toFixed(2), lossAmount: row.lossAmount.toFixed(2),
      calculationFingerprint: row.calculationFingerprint, postedJournalNumber: row.postedJournalNumber,
      version: row.version,
    };
  }

  private assertMakerChecker(createdById: string | null, actor: FinanceFixedAssetActorContext) {
    if (
      createdById &&
      createdById === actor.actorUserId &&
      String(actor.actorRole ?? "").toUpperCase() !== "OWNER"
    ) {
      throw new ConflictException("Maker-checker control requires another authorized user to approve this Finance fixed-asset action.");
    }
  }

  private dimensionSnapshot(value: Prisma.JsonValue | null | undefined): DimensionBinding[] {
    if (!Array.isArray(value)) return [];
    const output: DimensionBinding[] = [];
    for (const entry of value) {
      if (!entry || typeof entry !== "object" || Array.isArray(entry)) continue;
      const row = entry as Record<string, unknown>;
      const dimensionId = String(row.dimensionId ?? "").trim();
      const dimensionType = String(row.dimensionType ?? "").trim();
      if (dimensionId && dimensionType) output.push({ dimensionId, dimensionType });
    }
    return output.sort((a, b) => `${a.dimensionType}:${a.dimensionId}`.localeCompare(`${b.dimensionType}:${b.dimensionId}`));
  }

  private monthCountInclusive(start: Date, end: Date) {
    if (end < start) return 0;
    return Math.max(0, end.getUTCFullYear() * 12 + end.getUTCMonth() - (start.getUTCFullYear() * 12 + start.getUTCMonth()) + 1);
  }
  private depreciationMethod(value: unknown) {
    const text = this.requiredText(value, "depreciationMethod", 60).toUpperCase();
    if (text === FinanceFixedAssetDepreciationMethod.STRAIGHT_LINE) return FinanceFixedAssetDepreciationMethod.STRAIGHT_LINE;
    if (text === FinanceFixedAssetDepreciationMethod.DECLINING_BALANCE) return FinanceFixedAssetDepreciationMethod.DECLINING_BALANCE;
    throw new BadRequestException("Depreciation method must be STRAIGHT_LINE or DECLINING_BALANCE.");
  }
  private assetStatus(value?: unknown): FinanceFixedAssetStatus | undefined {
    const text = String(value ?? "").trim().toUpperCase();
    if (!text) return undefined;
    if (text === FinanceFixedAssetStatus.DRAFT) return FinanceFixedAssetStatus.DRAFT;
    if (text === FinanceFixedAssetStatus.ACTIVE) return FinanceFixedAssetStatus.ACTIVE;
    if (text === FinanceFixedAssetStatus.DISPOSED) return FinanceFixedAssetStatus.DISPOSED;
    if (text === FinanceFixedAssetStatus.CANCELLED) return FinanceFixedAssetStatus.CANCELLED;
    if (text === FinanceFixedAssetStatus.REVERSED) return FinanceFixedAssetStatus.REVERSED;
    throw new BadRequestException("Invalid fixed asset status.");
  }
  private requiredText(value: unknown, label: string, max: number) {
    const text = String(value ?? "").trim();
    if (!text) throw new BadRequestException(`${label} is required.`);
    if (text.length > max) throw new BadRequestException(`${label} is too long.`);
    return text;
  }
  private optionalText(value: unknown, max: number) {
    const text = String(value ?? "").trim();
    return text ? text.slice(0, max) : undefined;
  }
  private decimal(value: unknown, label: string) {
    try {
      const d = new Prisma.Decimal(String(value ?? "").trim());
      if (!d.isFinite()) throw new Error("not finite");
      return d;
    } catch {
      throw new BadRequestException(`${label} must be a valid number.`);
    }
  }
  private money(value: unknown, label: string) {
    return this.decimal(value, label).toDecimalPlaces(2);
  }
  private positiveInt(value: unknown, label: string, min: number, max: number) {
    const n = Number(value);
    if (!Number.isInteger(n) || n < min || n > max) throw new BadRequestException(`${label} must be an integer between ${min} and ${max}.`);
    return n;
  }
  private requiredVersion(value: unknown) {
    return this.positiveInt(value, "expectedVersion", 1, 1000000000);
  }
  private date(value: unknown, label: string) {
    const date = new Date(this.requiredText(value, label, 80));
    if (Number.isNaN(date.getTime())) throw new BadRequestException(`${label} must be a valid date.`);
    return date;
  }
  private reason(value: unknown, label: string) {
    const text = this.requiredText(value, label, 1000);
    if (text.length < 3) throw new BadRequestException(`${label} must contain at least 3 characters.`);
    return text;
  }
  private zero() { return new Prisma.Decimal(0); }
  private serializable() {
    return { maxWait: 10000, timeout: 60000, isolationLevel: Prisma.TransactionIsolationLevel.Serializable } as const;
  }
}
