import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import {
  AccountingEventStatus,
  FinanceAccountClass,
  FinanceAccountStatus,
  FinanceAccountingPeriod,
  FinanceAccountingPeriodEventType,
  FinanceAccountingPeriodStatus,
  FinanceJournalStatus,
  FinanceJournalType,
  FinanceMigrationStatus,
  FinanceOpeningBalanceStatus,
  Prisma,
} from "@prisma/client";
import { createHash } from "crypto";
import { PrismaService } from "../../../database/prisma/prisma.service";
import {
  FINANCE_ACCOUNTING_PERIOD_ACTIONS,
  FINANCE_PERIOD_BLOCKER_CODES,
  FINANCE_PERIOD_KEY_PATTERN,
} from "../constants/finance-accounting-period.constants";
import {
  CloseFinanceAccountingPeriodInput,
  CreateFinanceAccountingPeriodInput,
  FinanceAccountingPeriodActorContext,
  FinanceAccountingPeriodQuery,
  FinancePeriodCloseImpact,
  ReopenFinanceAccountingPeriodInput,
} from "../contracts/finance-accounting-period.contract";
import { FINANCE_ACCOUNT_ROLES } from "../constants/finance-foundation.constants";
import { FinanceJournalSequenceService } from "./finance-journal-sequence.service";
import { FinanceFixedAssetAuthorityService } from "./finance-fixed-asset-authority.service";
import { FinanceAccrualAuthorityService } from "./finance-accrual-authority.service";
import { FinanceWithholdingTaxAuthorityService } from "./finance-withholding-tax-authority.service";

type FiscalYearClosingPlanLine = {
  accountId: string;
  accountCode: string;
  accountName: string;
  debitAmount: Prisma.Decimal;
  creditAmount: Prisma.Decimal;
  dimensions: Array<{
    dimensionId: string;
    dimensionType: string;
  }>;
};

type FiscalYearClosingPlan = {
  isFiscalYearEnd: boolean;
  required: boolean;
  closingAccountLineCount: number;
  retainedEarningsLineCount: number;
  dimensionGroupCount: number;
  totalRevenue: Prisma.Decimal;
  totalExpenses: Prisma.Decimal;
  netProfitOrLoss: Prisma.Decimal;
  retainedEarningsRoleMapped: boolean;
  retainedEarningsAccountId?: string;
  retainedEarningsAccountCode?: string;
  earlierUnclosedPeriodCount: number;
  activeClosingJournalCount: number;
  fingerprint: string;
  lines: FiscalYearClosingPlanLine[];
  fiscalYearName?: string;
};

@Injectable()
export class FinanceAccountingPeriodAuthorityService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly sequence: FinanceJournalSequenceService,
    private readonly fixedAssets: FinanceFixedAssetAuthorityService,
    private readonly accruals: FinanceAccrualAuthorityService,
    private readonly withholdingTax: FinanceWithholdingTaxAuthorityService,
  ) {}

  list(businessId: string, query: FinanceAccountingPeriodQuery = {}) {
    return this.prisma.financeAccountingPeriod.findMany({
      where: {
        businessId,
        fiscalYearId: query.fiscalYearId,
        status: query.status,
      },
      orderBy: [{ startsAt: "asc" }, { periodKey: "asc" }],
      include: {
        fiscalYear: { select: { id: true, name: true, startsAt: true, endsAt: true, isActive: true } },
        _count: { select: { journals: true, openingBalanceBatches: true, events: true } },
      },
    });
  }

  async getRequired(businessId: string, accountingPeriodId: string): Promise<FinanceAccountingPeriod> {
    const period = await this.prisma.financeAccountingPeriod.findFirst({
      where: { id: accountingPeriodId, businessId },
    });
    if (!period) throw new NotFoundException("Finance accounting period not found.");
    return period;
  }

  async create(
    businessId: string,
    input: CreateFinanceAccountingPeriodInput,
    actor: FinanceAccountingPeriodActorContext = {},
  ): Promise<FinanceAccountingPeriod> {
    const periodKey = this.normalizePeriodKey(input.periodKey);
    const name = this.normalizeName(input.name);
    const startsAt = this.parseDate(input.startsAt, "startsAt");
    const endsAt = this.parseDate(input.endsAt, "endsAt");
    if (startsAt.getTime() > endsAt.getTime()) {
      throw new BadRequestException("Finance accounting period startsAt must be on or before endsAt.");
    }

    return this.prisma.$transaction(async (tx) => {
      const business = await tx.business.findUnique({ where: { id: businessId }, select: { id: true } });
      if (!business) throw new NotFoundException("Business not found.");

      const fiscalYear = await tx.fiscalYear.findFirst({
        where: { id: input.fiscalYearId, businessId },
        select: { id: true, startsAt: true, endsAt: true },
      });
      if (!fiscalYear) throw new NotFoundException("Fiscal year not found for this business.");
      if (startsAt < fiscalYear.startsAt || endsAt > fiscalYear.endsAt) {
        throw new BadRequestException("Finance accounting period must be fully contained inside its fiscal year.");
      }

      const duplicate = await tx.financeAccountingPeriod.findUnique({
        where: { businessId_periodKey: { businessId, periodKey } },
        select: { id: true },
      });
      if (duplicate) throw new ConflictException("Finance accounting period key already exists.");

      const overlap = await tx.financeAccountingPeriod.findFirst({
        where: {
          businessId,
          startsAt: { lte: endsAt },
          endsAt: { gte: startsAt },
        },
        select: { id: true, periodKey: true },
      });
      if (overlap) {
        throw new ConflictException(`Finance accounting period overlaps existing period ${overlap.periodKey}.`);
      }

      const created = await tx.financeAccountingPeriod.create({
        data: {
          businessId,
          fiscalYearId: fiscalYear.id,
          periodKey,
          name,
          startsAt,
          endsAt,
          status: FinanceAccountingPeriodStatus.OPEN,
        },
      });

      await tx.financeAccountingPeriodEvent.create({
        data: {
          businessId,
          accountingPeriodId: created.id,
          type: FinanceAccountingPeriodEventType.CREATED,
          fromStatus: null,
          toStatus: FinanceAccountingPeriodStatus.OPEN,
          actorUserId: actor.actorUserId,
          actorName: actor.actorName,
          reason: actor.reason?.trim() || null,
          impactSnapshot: this.toJson({ periodKey, startsAt: startsAt.toISOString(), endsAt: endsAt.toISOString() }),
        },
      });
      await this.audit(
        tx,
        businessId,
        created.id,
        FINANCE_ACCOUNTING_PERIOD_ACTIONS.CREATED,
        actor,
        null,
        created,
      );
      return created;
    });
  }

  async previewCloseImpact(
    businessId: string,
    accountingPeriodId: string,
  ): Promise<FinancePeriodCloseImpact> {
    return this.prisma.$transaction((tx) => this.buildCloseImpact(tx, businessId, accountingPeriodId));
  }

  async close(
    businessId: string,
    accountingPeriodId: string,
    input: CloseFinanceAccountingPeriodInput,
    actor: FinanceAccountingPeriodActorContext = {},
  ): Promise<FinanceAccountingPeriod> {
    this.assertExpectedVersion(input.expectedVersion);
    const reason = this.requireReason(input.reason || actor.reason, "Close reason");
    const expectedFingerprint = input.expectedImpactFingerprint?.trim();
    if (!expectedFingerprint) {
      throw new BadRequestException("Close impact fingerprint is required. Preview the period before closing.");
    }

    return this.prisma.$transaction(async (tx) => {
      const current = await tx.financeAccountingPeriod.findFirst({
        where: { id: accountingPeriodId, businessId },
      });
      if (!current) throw new NotFoundException("Finance accounting period not found.");
      if (current.status !== FinanceAccountingPeriodStatus.OPEN) {
        throw new ConflictException("Only an OPEN Finance accounting period can be closed.");
      }
      if (current.version !== input.expectedVersion) {
        throw new ConflictException("Finance accounting period changed concurrently. Refresh and preview again.");
      }

      const impact = await this.buildCloseImpact(tx, businessId, accountingPeriodId);
      if (impact.fingerprint !== expectedFingerprint) {
        throw new ConflictException("Finance period close impact changed. Refresh the impact preview before closing.");
      }
      if (!impact.canClose) {
        throw new ConflictException(
          `Finance accounting period cannot close while ${impact.blockerCount} blocking item(s) remain.`,
        );
      }

      const closing = await tx.financeAccountingPeriod.updateMany({
        where: {
          id: current.id,
          businessId,
          version: input.expectedVersion,
          status: FinanceAccountingPeriodStatus.OPEN,
        },
        data: {
          status: FinanceAccountingPeriodStatus.CLOSING,
          closeReason: reason,
          version: { increment: 1 },
        },
      });
      if (closing.count !== 1) {
        throw new ConflictException("Finance accounting period changed concurrently. Refresh and retry.");
      }

      await tx.financeAccountingPeriodEvent.create({
        data: {
          businessId,
          accountingPeriodId: current.id,
          type: FinanceAccountingPeriodEventType.CLOSE_STARTED,
          fromStatus: FinanceAccountingPeriodStatus.OPEN,
          toStatus: FinanceAccountingPeriodStatus.CLOSING,
          actorUserId: actor.actorUserId,
          actorName: actor.actorName,
          reason,
          impactSnapshot: this.toJson(impact),
        },
      });

      const freshYearEndPlan = await this.buildFiscalYearClosingPlan(
        tx,
        businessId,
        current,
      );
      if (freshYearEndPlan.fingerprint !== impact.yearEndClosing.fingerprint) {
        throw new ConflictException(
          "Fiscal-year closing balances changed. Refresh the period close preview before closing.",
        );
      }
      const yearEndJournal = await this.postFiscalYearClosingJournal(
        tx,
        businessId,
        current,
        freshYearEndPlan,
        { ...actor, reason },
      );

      const closedAt = new Date();
      const closed = await tx.financeAccountingPeriod.updateMany({
        where: {
          id: current.id,
          businessId,
          version: input.expectedVersion + 1,
          status: FinanceAccountingPeriodStatus.CLOSING,
        },
        data: {
          status: FinanceAccountingPeriodStatus.CLOSED,
          closedAt,
          closedById: actor.actorUserId,
          closedByName: actor.actorName,
          closeReason: reason,
          version: { increment: 1 },
        },
      });
      if (closed.count !== 1) {
        throw new ConflictException("Finance accounting period close could not be finalized atomically.");
      }

      const result = await tx.financeAccountingPeriod.findUniqueOrThrow({ where: { id: current.id } });
      await tx.financeAccountingPeriodEvent.create({
        data: {
          businessId,
          accountingPeriodId: current.id,
          type: FinanceAccountingPeriodEventType.CLOSED,
          fromStatus: FinanceAccountingPeriodStatus.CLOSING,
          toStatus: FinanceAccountingPeriodStatus.CLOSED,
          actorUserId: actor.actorUserId,
          actorName: actor.actorName,
          reason,
          impactSnapshot: this.toJson(impact),
        },
      });
      await this.audit(
        tx,
        businessId,
        current.id,
        FINANCE_ACCOUNTING_PERIOD_ACTIONS.CLOSED,
        { ...actor, reason },
        current,
        result,
        {
          impactFingerprint: impact.fingerprint,
          impact,
          fiscalYearClosingJournalId: yearEndJournal?.id ?? null,
          fiscalYearClosingJournalNumber: yearEndJournal?.journalNumber ?? null,
        },
      );
      return result;
    });
  }

  async reopen(
    businessId: string,
    accountingPeriodId: string,
    input: ReopenFinanceAccountingPeriodInput,
    actor: FinanceAccountingPeriodActorContext = {},
  ): Promise<FinanceAccountingPeriod> {
    this.assertExpectedVersion(input.expectedVersion);
    const reason = this.requireReason(input.reason || actor.reason, "Reopen reason");

    return this.prisma.$transaction(async (tx) => {
      const current = await tx.financeAccountingPeriod.findFirst({
        where: { id: accountingPeriodId, businessId },
      });
      if (!current) throw new NotFoundException("Finance accounting period not found.");
      if (current.status !== FinanceAccountingPeriodStatus.CLOSED) {
        throw new ConflictException("Only a CLOSED Finance accounting period can be reopened.");
      }
      if (current.version !== input.expectedVersion) {
        throw new ConflictException("Finance accounting period changed concurrently. Refresh and retry.");
      }

      const laterControlledPeriod = await tx.financeAccountingPeriod.findFirst({
        where: {
          businessId,
          startsAt: { gt: current.endsAt },
          status: { in: [FinanceAccountingPeriodStatus.CLOSING, FinanceAccountingPeriodStatus.CLOSED] },
        },
        orderBy: { startsAt: "asc" },
        select: { periodKey: true, status: true },
      });
      if (laterControlledPeriod) {
        throw new ConflictException(
          `Reopen later controlled period ${laterControlledPeriod.periodKey} (${laterControlledPeriod.status}) first.`,
        );
      }

      const fiscalYearClosingReversal =
        await this.reverseFiscalYearClosingJournalIfPresent(
          tx,
          businessId,
          current,
          { ...actor, reason },
        );

      const changed = await tx.financeAccountingPeriod.updateMany({
        where: {
          id: current.id,
          businessId,
          version: input.expectedVersion,
          status: FinanceAccountingPeriodStatus.CLOSED,
        },
        data: {
          status: FinanceAccountingPeriodStatus.OPEN,
          reopenedAt: new Date(),
          reopenedById: actor.actorUserId,
          reopenedByName: actor.actorName,
          reopenReason: reason,
          version: { increment: 1 },
        },
      });
      if (changed.count !== 1) {
        throw new ConflictException("Finance accounting period changed concurrently. Refresh and retry.");
      }

      const result = await tx.financeAccountingPeriod.findUniqueOrThrow({ where: { id: current.id } });
      await tx.financeAccountingPeriodEvent.create({
        data: {
          businessId,
          accountingPeriodId: current.id,
          type: FinanceAccountingPeriodEventType.REOPENED,
          fromStatus: FinanceAccountingPeriodStatus.CLOSED,
          toStatus: FinanceAccountingPeriodStatus.OPEN,
          actorUserId: actor.actorUserId,
          actorName: actor.actorName,
          reason,
          impactSnapshot: this.toJson({
            reopenedAt: result.reopenedAt?.toISOString(),
            fiscalYearClosingReversalJournalId:
              fiscalYearClosingReversal?.id ?? null,
            fiscalYearClosingReversalJournalNumber:
              fiscalYearClosingReversal?.journalNumber ?? null,
          }),
        },
      });
      await this.audit(
        tx,
        businessId,
        current.id,
        FINANCE_ACCOUNTING_PERIOD_ACTIONS.REOPENED,
        { ...actor, reason },
        current,
        result,
        {
          fiscalYearClosingReversalJournalId:
            fiscalYearClosingReversal?.id ?? null,
          fiscalYearClosingReversalJournalNumber:
            fiscalYearClosingReversal?.journalNumber ?? null,
        },
      );
      return result;
    });
  }

  async resolveOpenPeriodForPosting(
    businessId: string,
    postingDateInput: Date | string,
  ): Promise<FinanceAccountingPeriod> {
    const postingDate = this.parseDate(postingDateInput, "postingDate");
    const matches = await this.prisma.financeAccountingPeriod.findMany({
      where: {
        businessId,
        startsAt: { lte: postingDate },
        endsAt: { gte: postingDate },
      },
      take: 2,
      orderBy: { startsAt: "asc" },
    });
    if (matches.length === 0) {
      throw new ConflictException("No Finance accounting period covers the posting date.");
    }
    if (matches.length > 1) {
      throw new ConflictException("Finance accounting period integrity error: posting date matches multiple periods.");
    }
    if (matches[0].status !== FinanceAccountingPeriodStatus.OPEN) {
      throw new ConflictException(
        `Finance accounting period ${matches[0].periodKey} is ${matches[0].status}; posting is blocked.`,
      );
    }
    return matches[0];
  }

  async assertPeriodOpen(
    businessId: string,
    accountingPeriodId: string,
  ): Promise<FinanceAccountingPeriod> {
    const period = await this.getRequired(businessId, accountingPeriodId);
    if (period.status !== FinanceAccountingPeriodStatus.OPEN) {
      throw new ConflictException(
        `Finance accounting period ${period.periodKey} is ${period.status}; posting is blocked.`,
      );
    }
    return period;
  }

  private async buildCloseImpact(
    tx: Prisma.TransactionClient,
    businessId: string,
    accountingPeriodId: string,
  ): Promise<FinancePeriodCloseImpact> {
    const period = await tx.financeAccountingPeriod.findFirst({
      where: { id: accountingPeriodId, businessId },
    });
    if (!period) throw new NotFoundException("Finance accounting period not found.");

    const [
      draftJournals,
      approvedUnpostedJournals,
      postedJournals,
      receivedAccountingEvents,
      failedAccountingEvents,
      openingBalanceBatches,
      activeMigrationBatches,
      fixedAssetDepreciation,
      accrualPrepayment,
      withholdingTax,
      yearEndPlan,
    ] = await Promise.all([
      tx.financeJournal.count({
        where: { businessId, accountingPeriodId, status: FinanceJournalStatus.DRAFT },
      }),
      tx.financeJournal.count({
        where: { businessId, accountingPeriodId, status: FinanceJournalStatus.APPROVED },
      }),
      tx.financeJournal.count({
        where: { businessId, accountingPeriodId, status: FinanceJournalStatus.POSTED },
      }),
      tx.accountingEvent.count({
        where: {
          businessId,
          postingDate: { gte: period.startsAt, lte: period.endsAt },
          status: AccountingEventStatus.RECEIVED,
        },
      }),
      tx.accountingEvent.count({
        where: {
          businessId,
          postingDate: { gte: period.startsAt, lte: period.endsAt },
          status: AccountingEventStatus.FAILED,
        },
      }),
      tx.financeOpeningBalanceBatch.count({
        where: {
          businessId,
          accountingPeriodId,
          status: {
            in: [
              FinanceOpeningBalanceStatus.DRAFT,
              FinanceOpeningBalanceStatus.VALIDATED,
              FinanceOpeningBalanceStatus.APPROVED,
            ],
          },
        },
      }),
      tx.financeMigrationBatch.count({
        where: {
          businessId,
          cutoverDate: { gte: period.startsAt, lte: period.endsAt },
          status: {
            in: [
              FinanceMigrationStatus.DRAFT,
              FinanceMigrationStatus.VALIDATED,
              FinanceMigrationStatus.APPROVED,
            ],
          },
        },
      }),
      this.fixedAssets.periodCloseReadiness(
        tx,
        businessId,
        period.id,
      ),
      this.accruals.periodCloseReadiness(
        tx,
        businessId,
        period.id,
      ),
      this.withholdingTax.periodCloseReadiness(
        tx,
        businessId,
        period.id,
      ),
      this.buildFiscalYearClosingPlan(tx, businessId, period),
    ]);

    const counts = {
      draftJournals,
      approvedUnpostedJournals,
      postedJournals,
      receivedAccountingEvents,
      failedAccountingEvents,
      openingBalanceBatches,
      activeMigrationBatches,
      fixedAssetDepreciationDueAssets:
        fixedAssetDepreciation.dueAssetCount,
      fixedAssetPendingDisposals:
        fixedAssetDepreciation.pendingDisposalCount,
      accrualPrepaymentDueSchedules:
        accrualPrepayment.dueScheduleCount,
      accrualPrepaymentPendingRuns:
        accrualPrepayment.pendingRunCount,
      withholdingTaxUnregisteredGlLines:
        withholdingTax.unregisteredSourceLineCount,
      withholdingTaxDraftEntries:
        withholdingTax.draftEntryCount,
      withholdingTaxPendingSettlements:
        withholdingTax.pendingSettlementCount,
    };
    const retainedEarningsRoleMissing =
      yearEndPlan.isFiscalYearEnd &&
      yearEndPlan.required &&
      !yearEndPlan.retainedEarningsRoleMapped
        ? 1
        : 0;
    const blockers = [
      { code: FINANCE_PERIOD_BLOCKER_CODES.DRAFT_JOURNALS, count: draftJournals, blocking: true },
      { code: FINANCE_PERIOD_BLOCKER_CODES.APPROVED_UNPOSTED_JOURNALS, count: approvedUnpostedJournals, blocking: true },
      { code: FINANCE_PERIOD_BLOCKER_CODES.RECEIVED_ACCOUNTING_EVENTS, count: receivedAccountingEvents, blocking: true },
      { code: FINANCE_PERIOD_BLOCKER_CODES.FAILED_ACCOUNTING_EVENTS, count: failedAccountingEvents, blocking: true },
      { code: FINANCE_PERIOD_BLOCKER_CODES.OPENING_BALANCE_BATCHES, count: openingBalanceBatches, blocking: true },
      { code: FINANCE_PERIOD_BLOCKER_CODES.ACTIVE_MIGRATION_BATCHES, count: activeMigrationBatches, blocking: true },
      {
        code: FINANCE_PERIOD_BLOCKER_CODES.FIXED_ASSET_DEPRECIATION_DUE,
        count: fixedAssetDepreciation.dueAssetCount,
        blocking: true,
      },
      {
        code: FINANCE_PERIOD_BLOCKER_CODES.FIXED_ASSET_PENDING_DISPOSALS,
        count: fixedAssetDepreciation.pendingDisposalCount,
        blocking: true,
      },
      {
        code: FINANCE_PERIOD_BLOCKER_CODES.ACCRUAL_PREPAYMENT_RECOGNITION_DUE,
        count: accrualPrepayment.dueScheduleCount,
        blocking: true,
      },
      {
        code: FINANCE_PERIOD_BLOCKER_CODES.ACCRUAL_PREPAYMENT_PENDING_RUNS,
        count: accrualPrepayment.pendingRunCount,
        blocking: true,
      },
      {
        code: FINANCE_PERIOD_BLOCKER_CODES.WITHHOLDING_TAX_UNREGISTERED_GL,
        count: withholdingTax.unregisteredSourceLineCount,
        blocking: true,
      },
      {
        code: FINANCE_PERIOD_BLOCKER_CODES.WITHHOLDING_TAX_DRAFT_ENTRIES,
        count: withholdingTax.draftEntryCount,
        blocking: true,
      },
      {
        code: FINANCE_PERIOD_BLOCKER_CODES.WITHHOLDING_TAX_PENDING_SETTLEMENTS,
        count: withholdingTax.pendingSettlementCount,
        blocking: true,
      },
      {
        code: FINANCE_PERIOD_BLOCKER_CODES.EARLIER_FISCAL_PERIODS_NOT_CLOSED,
        count: yearEndPlan.earlierUnclosedPeriodCount,
        blocking: yearEndPlan.isFiscalYearEnd,
      },
      {
        code: FINANCE_PERIOD_BLOCKER_CODES.RETAINED_EARNINGS_ROLE_MISSING,
        count: retainedEarningsRoleMissing,
        blocking: yearEndPlan.isFiscalYearEnd,
      },
      {
        code: FINANCE_PERIOD_BLOCKER_CODES.ACTIVE_FISCAL_YEAR_CLOSING_JOURNAL,
        count: yearEndPlan.activeClosingJournalCount,
        blocking: yearEndPlan.isFiscalYearEnd,
      },
    ];
    const blockerCount = blockers.reduce(
      (sum, item) => sum + (item.blocking ? item.count : 0),
      0,
    );
    const yearEndClosing = {
      isFiscalYearEnd: yearEndPlan.isFiscalYearEnd,
      required: yearEndPlan.required,
      closingAccountLineCount: yearEndPlan.closingAccountLineCount,
      retainedEarningsLineCount: yearEndPlan.retainedEarningsLineCount,
      dimensionGroupCount: yearEndPlan.dimensionGroupCount,
      totalRevenue: yearEndPlan.totalRevenue.toFixed(2),
      totalExpenses: yearEndPlan.totalExpenses.toFixed(2),
      netProfitOrLoss: yearEndPlan.netProfitOrLoss.toFixed(2),
      retainedEarningsRoleMapped: yearEndPlan.retainedEarningsRoleMapped,
      retainedEarningsAccountCode: yearEndPlan.retainedEarningsAccountCode,
      earlierUnclosedPeriodCount: yearEndPlan.earlierUnclosedPeriodCount,
      activeClosingJournalCount: yearEndPlan.activeClosingJournalCount,
      fingerprint: yearEndPlan.fingerprint,
    };
    const base = {
      businessId,
      accountingPeriodId: period.id,
      periodKey: period.periodKey,
      periodVersion: period.version,
      status: period.status,
      startsAt: period.startsAt.toISOString(),
      endsAt: period.endsAt.toISOString(),
      counts,
      blockers,
      blockerCount,
      fixedAssetDepreciation: {
        dueAssetCount: fixedAssetDepreciation.dueAssetCount,
        dueAmount: fixedAssetDepreciation.dueAmount,
        pendingDisposalCount:
          fixedAssetDepreciation.pendingDisposalCount,
        fingerprint: fixedAssetDepreciation.fingerprint,
      },
      accrualPrepayment: {
        dueScheduleCount: accrualPrepayment.dueScheduleCount,
        dueAmount: accrualPrepayment.dueAmount,
        pendingRunCount: accrualPrepayment.pendingRunCount,
        fingerprint: accrualPrepayment.fingerprint,
      },
      withholdingTax: {
        configured: withholdingTax.configured,
        unregisteredSourceLineCount: withholdingTax.unregisteredSourceLineCount,
        draftEntryCount: withholdingTax.draftEntryCount,
        pendingSettlementCount: withholdingTax.pendingSettlementCount,
        fingerprint: withholdingTax.fingerprint,
      },
      yearEndClosing,
      canClose:
        period.status === FinanceAccountingPeriodStatus.OPEN &&
        blockerCount === 0,
    };
    const fingerprint = createHash("sha256").update(JSON.stringify(base)).digest("hex");
    return { ...base, fingerprint };
  }

  private async buildFiscalYearClosingPlan(
    tx: Prisma.TransactionClient,
    businessId: string,
    period: FinanceAccountingPeriod,
  ): Promise<FiscalYearClosingPlan> {
    const fiscalYear = await tx.fiscalYear.findFirst({
      where: { id: period.fiscalYearId, businessId },
      select: {
        id: true,
        name: true,
        startsAt: true,
        endsAt: true,
      },
    });
    if (!fiscalYear) {
      throw new ConflictException(
        "Finance accounting period Fiscal Year was not found.",
      );
    }

    const sameBusinessDate = (left: Date, right: Date) =>
      left.toISOString().slice(0, 10) ===
      right.toISOString().slice(0, 10);

    const isFiscalYearEnd = sameBusinessDate(
      period.endsAt,
      fiscalYear.endsAt,
    );

    if (!isFiscalYearEnd) {
      const base = {
        isFiscalYearEnd: false,
        required: false,
        closingAccountLineCount: 0,
        retainedEarningsLineCount: 0,
        dimensionGroupCount: 0,
        totalRevenue: new Prisma.Decimal(0),
        totalExpenses: new Prisma.Decimal(0),
        netProfitOrLoss: new Prisma.Decimal(0),
        retainedEarningsRoleMapped: true,
        retainedEarningsAccountId: undefined,
        retainedEarningsAccountCode: undefined,
        earlierUnclosedPeriodCount: 0,
        activeClosingJournalCount: 0,
        lines: [] as FiscalYearClosingPlanLine[],
        fiscalYearName: fiscalYear.name,
      };
      const fingerprint = createHash("sha256")
        .update(
          JSON.stringify({
            ...base,
            totalRevenue: "0.00",
            totalExpenses: "0.00",
            netProfitOrLoss: "0.00",
            lines: [],
          }),
        )
        .digest("hex");
      return { ...base, fingerprint };
    }

    const [
      earlierUnclosedPeriodCount,
      activeClosingJournalCount,
      retainedRole,
      pnlLines,
    ] = await Promise.all([
      tx.financeAccountingPeriod.count({
        where: {
          businessId,
          fiscalYearId: fiscalYear.id,
          startsAt: { lt: period.startsAt },
          status: {
            not: FinanceAccountingPeriodStatus.CLOSED,
          },
        },
      }),
      tx.financeJournal.count({
        where: {
          businessId,
          accountingPeriodId: period.id,
          type: FinanceJournalType.CLOSING,
          status: FinanceJournalStatus.POSTED,
          sourceDocumentType: "FISCAL_YEAR_CLOSE",
        },
      }),
      tx.financeAccountRoleMap.findFirst({
        where: {
          businessId,
          roleKey: FINANCE_ACCOUNT_ROLES.RETAINED_EARNINGS,
          isActive: true,
          account: {
            status: FinanceAccountStatus.ACTIVE,
            isPostingAccount: true,
          },
        },
        select: {
          accountId: true,
          account: {
            select: {
              code: true,
            },
          },
        },
      }),
      tx.financeJournalLine.findMany({
        where: {
          account: {
            businessId,
            status: {
              not: FinanceAccountStatus.ARCHIVED,
            },
            class: {
              in: [
                FinanceAccountClass.REVENUE,
                FinanceAccountClass.EXPENSE,
              ],
            },
          },
          journal: {
            businessId,
            status: {
              in: [
                FinanceJournalStatus.POSTED,
                FinanceJournalStatus.REVERSED,
              ],
            },
            postingDate: {
              gte: fiscalYear.startsAt,
              lte: fiscalYear.endsAt,
            },
            OR: [
              { sourceDocumentType: null },
              {
                sourceDocumentType: {
                  notIn: [
                    "FISCAL_YEAR_CLOSE",
                    "FISCAL_YEAR_CLOSE_REVERSAL",
                  ],
                },
              },
            ],
          },
        },
        select: {
          accountId: true,
          debitAmount: true,
          creditAmount: true,
          account: {
            select: {
              code: true,
              name: true,
              class: true,
            },
          },
          dimensions: {
            select: {
              dimensionId: true,
              dimensionType: true,
            },
          },
        },
      }),
    ]);

    type Bucket = {
      accountId: string;
      accountCode: string;
      accountName: string;
      accountClass: FinanceAccountClass;
      debit: Prisma.Decimal;
      credit: Prisma.Decimal;
      dimensions: Array<{
        dimensionId: string;
        dimensionType: string;
      }>;
      dimensionKey: string;
    };

    const buckets = new Map<string, Bucket>();

    for (const line of pnlLines) {
      const dimensions = [...line.dimensions]
        .map((binding) => ({
          dimensionId: binding.dimensionId,
          dimensionType: String(binding.dimensionType),
        }))
        .sort((a, b) =>
          `${a.dimensionType}:${a.dimensionId}`.localeCompare(
            `${b.dimensionType}:${b.dimensionId}`,
          ),
        );
      const dimensionKey =
        dimensions
          .map(
            (binding) =>
              `${binding.dimensionType}:${binding.dimensionId}`,
          )
          .join("|") || "__UNDIMENSIONED__";
      const key = `${line.accountId}::${dimensionKey}`;
      const current = buckets.get(key) ?? {
        accountId: line.accountId,
        accountCode: line.account.code,
        accountName: line.account.name,
        accountClass: line.account.class,
        debit: new Prisma.Decimal(0),
        credit: new Prisma.Decimal(0),
        dimensions,
        dimensionKey,
      };
      current.debit = current.debit.add(line.debitAmount);
      current.credit = current.credit.add(line.creditAmount);
      buckets.set(key, current);
    }

    const lines: FiscalYearClosingPlanLine[] = [];
    const netByDimension = new Map<string, Prisma.Decimal>();
    const dimensionsByKey = new Map<
      string,
      Array<{ dimensionId: string; dimensionType: string }>
    >();

    let totalRevenue = new Prisma.Decimal(0);
    let totalExpenses = new Prisma.Decimal(0);

    for (const bucket of [...buckets.values()].sort((a, b) => {
      const accountCompare = a.accountCode.localeCompare(b.accountCode);
      return accountCompare !== 0
        ? accountCompare
        : a.dimensionKey.localeCompare(b.dimensionKey);
    })) {
      const natural =
        bucket.accountClass === FinanceAccountClass.REVENUE
          ? bucket.credit.sub(bucket.debit)
          : bucket.debit.sub(bucket.credit);

      if (natural.equals(0)) continue;

      if (bucket.accountClass === FinanceAccountClass.REVENUE) {
        totalRevenue = totalRevenue.add(natural);
      } else {
        totalExpenses = totalExpenses.add(natural);
      }

      const netContribution =
        bucket.accountClass === FinanceAccountClass.REVENUE
          ? natural
          : natural.negated();

      netByDimension.set(
        bucket.dimensionKey,
        (netByDimension.get(bucket.dimensionKey) ??
          new Prisma.Decimal(0)).add(netContribution),
      );
      dimensionsByKey.set(
        bucket.dimensionKey,
        bucket.dimensions,
      );

      lines.push({
        accountId: bucket.accountId,
        accountCode: bucket.accountCode,
        accountName: bucket.accountName,
        debitAmount:
          natural.greaterThan(0)
            ? bucket.accountClass === FinanceAccountClass.REVENUE
              ? natural
              : new Prisma.Decimal(0)
            : bucket.accountClass === FinanceAccountClass.EXPENSE
              ? natural.abs()
              : new Prisma.Decimal(0),
        creditAmount:
          natural.greaterThan(0)
            ? bucket.accountClass === FinanceAccountClass.EXPENSE
              ? natural
              : new Prisma.Decimal(0)
            : bucket.accountClass === FinanceAccountClass.REVENUE
              ? natural.abs()
              : new Prisma.Decimal(0),
        dimensions: bucket.dimensions,
      });
    }

    const closingAccountLineCount = lines.length;
    let retainedEarningsLineCount = 0;

    if (retainedRole) {
      for (const [dimensionKey, netProfitOrLoss] of [
        ...netByDimension.entries(),
      ].sort(([left], [right]) => left.localeCompare(right))) {
        if (netProfitOrLoss.equals(0)) continue;

        retainedEarningsLineCount += 1;
        lines.push({
          accountId: retainedRole.accountId,
          accountCode: retainedRole.account.code,
          accountName: "Retained Earnings",
          debitAmount: netProfitOrLoss.lessThan(0)
            ? netProfitOrLoss.abs()
            : new Prisma.Decimal(0),
          creditAmount: netProfitOrLoss.greaterThan(0)
            ? netProfitOrLoss
            : new Prisma.Decimal(0),
          dimensions: dimensionsByKey.get(dimensionKey) ?? [],
        });
      }
    }

    const netProfitOrLoss = totalRevenue.sub(totalExpenses);
    const required = closingAccountLineCount > 0;
    const dimensionGroupCount = new Set(
      [...buckets.values()]
        .filter((bucket) => {
          const natural =
            bucket.accountClass === FinanceAccountClass.REVENUE
              ? bucket.credit.sub(bucket.debit)
              : bucket.debit.sub(bucket.credit);
          return !natural.equals(0);
        })
        .map((bucket) => bucket.dimensionKey),
    ).size;

    const fingerprintPayload = {
      fiscalYearId: fiscalYear.id,
      fiscalYearName: fiscalYear.name,
      periodId: period.id,
      isFiscalYearEnd,
      required,
      totalRevenue: totalRevenue.toFixed(2),
      totalExpenses: totalExpenses.toFixed(2),
      netProfitOrLoss: netProfitOrLoss.toFixed(2),
      retainedEarningsRoleMapped: Boolean(retainedRole),
      retainedEarningsAccountId: retainedRole?.accountId ?? null,
      earlierUnclosedPeriodCount,
      activeClosingJournalCount,
      lines: lines.map((line) => ({
        accountId: line.accountId,
        debitAmount: line.debitAmount.toFixed(2),
        creditAmount: line.creditAmount.toFixed(2),
        dimensions: line.dimensions,
      })),
    };

    const fingerprint = createHash("sha256")
      .update(JSON.stringify(fingerprintPayload))
      .digest("hex");

    return {
      isFiscalYearEnd,
      required,
      closingAccountLineCount,
      retainedEarningsLineCount,
      dimensionGroupCount,
      totalRevenue,
      totalExpenses,
      netProfitOrLoss,
      retainedEarningsRoleMapped: Boolean(retainedRole),
      retainedEarningsAccountId: retainedRole?.accountId,
      retainedEarningsAccountCode:
        retainedRole?.account.code,
      earlierUnclosedPeriodCount,
      activeClosingJournalCount,
      fingerprint,
      lines,
      fiscalYearName: fiscalYear.name,
    };
  }

  private async postFiscalYearClosingJournal(
    tx: Prisma.TransactionClient,
    businessId: string,
    period: FinanceAccountingPeriod,
    plan: FiscalYearClosingPlan,
    actor: FinanceAccountingPeriodActorContext,
  ) {
    if (!plan.isFiscalYearEnd || !plan.required) {
      return null;
    }
    if (!plan.retainedEarningsRoleMapped) {
      throw new ConflictException(
        "Retained Earnings canonical Finance account role must be mapped before Fiscal Year close.",
      );
    }
    if (plan.earlierUnclosedPeriodCount > 0) {
      throw new ConflictException(
        "Earlier Finance accounting periods in this Fiscal Year must be CLOSED first.",
      );
    }
    if (plan.activeClosingJournalCount > 0) {
      throw new ConflictException(
        "An active Fiscal Year closing journal already exists for this accounting period.",
      );
    }

    const totalDebit = plan.lines.reduce(
      (sum, line) => sum.add(line.debitAmount),
      new Prisma.Decimal(0),
    );
    const totalCredit = plan.lines.reduce(
      (sum, line) => sum.add(line.creditAmount),
      new Prisma.Decimal(0),
    );

    if (!totalDebit.equals(totalCredit) || !totalDebit.greaterThan(0)) {
      throw new ConflictException(
        "Fiscal Year closing plan is not a positive balanced journal.",
      );
    }

    const fiscalYear = await tx.fiscalYear.findFirst({
      where: {
        id: period.fiscalYearId,
        businessId,
      },
      select: {
        id: true,
        name: true,
      },
    });
    if (!fiscalYear) {
      throw new ConflictException(
        "Fiscal Year is unavailable during close.",
      );
    }

    const number = await this.sequence.next(
      tx,
      businessId,
      fiscalYear.id,
      fiscalYear.name,
    );

    const journal = await tx.financeJournal.create({
      data: {
        businessId,
        accountingPeriodId: period.id,
        journalNumber: number.journalNumber,
        sequenceNumber: number.sequenceNumber,
        type: FinanceJournalType.CLOSING,
        status: FinanceJournalStatus.POSTED,
        businessDate: period.endsAt,
        postingDate: period.endsAt,
        currency: "NPR",
        sourceModule: "FINANCE",
        sourceDocumentType: "FISCAL_YEAR_CLOSE",
        sourceDocumentId: fiscalYear.id,
        sourceDocumentNumber: `FY-CLOSE-${fiscalYear.name}`,
        postingRuleKey: "FISCAL_YEAR_CLOSE@1",
        postingRuleVersion: 1,
        description:
          `Fiscal Year ${fiscalYear.name} closing transfer to Retained Earnings`,
        totalDebit,
        totalCredit,
        postedAt: new Date(),
        postedById: actor.actorUserId,
        postedByName: actor.actorName,
        createdById: actor.actorUserId,
        createdByName: actor.actorName,
      },
    });

    let lineNumber = 1;
    for (const planned of plan.lines) {
      const line = await tx.financeJournalLine.create({
        data: {
          journalId: journal.id,
          lineNumber,
          accountId: planned.accountId,
          description:
            planned.accountId === plan.retainedEarningsAccountId
              ? "Fiscal Year result transferred to Retained Earnings"
              : `Fiscal Year close: ${planned.accountCode} ${planned.accountName}`,
          debitAmount: planned.debitAmount,
          creditAmount: planned.creditAmount,
          sourceLineRef: `FY_CLOSE:${planned.accountCode}:${lineNumber}`,
          metadata: {
            authority: "C-W4B",
            fiscalYearId: fiscalYear.id,
            periodId: period.id,
            planFingerprint: plan.fingerprint,
          },
        },
      });

      for (const binding of planned.dimensions) {
        await tx.financeJournalLineDimension.create({
          data: {
            journalLineId: line.id,
            dimensionId: binding.dimensionId,
            dimensionType: binding.dimensionType as any,
          },
        });
      }

      lineNumber += 1;
    }

    await tx.financeAuditEvent.create({
      data: {
        businessId,
        entityType: "FINANCE_FISCAL_YEAR_CLOSE",
        entityId: journal.id,
        action:
          FINANCE_ACCOUNTING_PERIOD_ACTIONS
            .FISCAL_YEAR_CLOSING_JOURNAL_POSTED,
        actorUserId: actor.actorUserId,
        actorName: actor.actorName,
        reason: actor.reason,
        afterState: this.toJson({
          journalId: journal.id,
          journalNumber: journal.journalNumber,
          fiscalYearId: fiscalYear.id,
          fiscalYearName: fiscalYear.name,
          accountingPeriodId: period.id,
          totalRevenue: plan.totalRevenue.toFixed(2),
          totalExpenses: plan.totalExpenses.toFixed(2),
          netProfitOrLoss: plan.netProfitOrLoss.toFixed(2),
          totalDebit: totalDebit.toFixed(2),
          totalCredit: totalCredit.toFixed(2),
          closingAccountLineCount:
            plan.closingAccountLineCount,
          retainedEarningsLineCount:
            plan.retainedEarningsLineCount,
          dimensionGroupCount: plan.dimensionGroupCount,
          planFingerprint: plan.fingerprint,
        }),
      },
    });

    return journal;
  }

  private async reverseFiscalYearClosingJournalIfPresent(
    tx: Prisma.TransactionClient,
    businessId: string,
    period: FinanceAccountingPeriod,
    actor: FinanceAccountingPeriodActorContext,
  ) {
    const original = await tx.financeJournal.findFirst({
      where: {
        businessId,
        accountingPeriodId: period.id,
        type: FinanceJournalType.CLOSING,
        status: FinanceJournalStatus.POSTED,
        sourceDocumentType: "FISCAL_YEAR_CLOSE",
      },
      include: {
        lines: {
          orderBy: {
            lineNumber: "asc",
          },
          include: {
            dimensions: true,
          },
        },
      },
      orderBy: {
        postedAt: "desc",
      },
    });

    if (!original) {
      return null;
    }

    const fiscalYear = await tx.fiscalYear.findFirst({
      where: {
        id: period.fiscalYearId,
        businessId,
      },
      select: {
        id: true,
        name: true,
      },
    });
    if (!fiscalYear) {
      throw new ConflictException(
        "Fiscal Year is unavailable during reopen.",
      );
    }

    const existingReversal = await tx.financeJournal.findFirst({
      where: {
        businessId,
        reversalOfJournalId: original.id,
      },
      select: {
        id: true,
      },
    });
    if (existingReversal) {
      throw new ConflictException(
        "Fiscal Year closing journal already has a reversal.",
      );
    }

    const number = await this.sequence.next(
      tx,
      businessId,
      fiscalYear.id,
      fiscalYear.name,
    );

    const reversal = await tx.financeJournal.create({
      data: {
        businessId,
        accountingPeriodId: period.id,
        journalNumber: number.journalNumber,
        sequenceNumber: number.sequenceNumber,
        type: FinanceJournalType.REVERSAL,
        status: FinanceJournalStatus.POSTED,
        businessDate: period.endsAt,
        postingDate: period.endsAt,
        currency: original.currency,
        sourceModule: "FINANCE",
        sourceDocumentType:
          "FISCAL_YEAR_CLOSE_REVERSAL",
        sourceDocumentId: fiscalYear.id,
        sourceDocumentNumber:
          `FY-REOPEN-${fiscalYear.name}`,
        postingRuleKey: "FISCAL_YEAR_CLOSE_REVERSAL@1",
        postingRuleVersion: 1,
        description:
          `Reversal of ${original.journalNumber} for governed Fiscal Year reopen`,
        totalDebit: original.totalCredit,
        totalCredit: original.totalDebit,
        postedAt: new Date(),
        postedById: actor.actorUserId,
        postedByName: actor.actorName,
        reversalOfJournalId: original.id,
        createdById: actor.actorUserId,
        createdByName: actor.actorName,
      },
    });

    for (const originalLine of original.lines) {
      const line = await tx.financeJournalLine.create({
        data: {
          journalId: reversal.id,
          lineNumber: originalLine.lineNumber,
          accountId: originalLine.accountId,
          description:
            `Fiscal Year reopen reversal: ${originalLine.description}`,
          debitAmount: originalLine.creditAmount,
          creditAmount: originalLine.debitAmount,
          counterpartyKind:
            originalLine.counterpartyKind,
          counterpartyId:
            originalLine.counterpartyId,
          counterpartyName:
            originalLine.counterpartyName,
          sourceLineRef:
            originalLine.sourceLineRef,
          taxCode: originalLine.taxCode,
          taxRate: originalLine.taxRate,
          taxAmount: originalLine.taxAmount
            ? originalLine.taxAmount.negated()
            : null,
          metadata:
            originalLine.metadata as Prisma.InputJsonValue,
        },
      });

      for (const binding of originalLine.dimensions) {
        await tx.financeJournalLineDimension.create({
          data: {
            journalLineId: line.id,
            dimensionId: binding.dimensionId,
            dimensionType: binding.dimensionType,
          },
        });
      }
    }

    const changed = await tx.financeJournal.updateMany({
      where: {
        id: original.id,
        businessId,
        status: FinanceJournalStatus.POSTED,
      },
      data: {
        status: FinanceJournalStatus.REVERSED,
        reversedAt: new Date(),
        reversedById: actor.actorUserId,
        reversedByName: actor.actorName,
        reversalReason:
          actor.reason ??
          "Governed Fiscal Year reopen",
        version: {
          increment: 1,
        },
      },
    });
    if (changed.count !== 1) {
      throw new ConflictException(
        "Fiscal Year closing journal changed concurrently during reopen.",
      );
    }

    await tx.financeAuditEvent.create({
      data: {
        businessId,
        entityType: "FINANCE_FISCAL_YEAR_CLOSE",
        entityId: original.id,
        action:
          FINANCE_ACCOUNTING_PERIOD_ACTIONS
            .FISCAL_YEAR_CLOSING_JOURNAL_REVERSED,
        actorUserId: actor.actorUserId,
        actorName: actor.actorName,
        reason: actor.reason,
        beforeState: this.toJson({
          journalId: original.id,
          journalNumber: original.journalNumber,
          status: FinanceJournalStatus.POSTED,
        }),
        afterState: this.toJson({
          status: FinanceJournalStatus.REVERSED,
          reversalJournalId: reversal.id,
          reversalJournalNumber:
            reversal.journalNumber,
        }),
      },
    });

    return reversal;
  }

  private normalizePeriodKey(value: string): string {
    const normalized = value?.trim().toUpperCase();
    if (!normalized || !FINANCE_PERIOD_KEY_PATTERN.test(normalized)) {
      throw new BadRequestException(
        "Finance accounting period key must be 1-48 characters using letters, numbers, dot, underscore or dash.",
      );
    }
    return normalized;
  }

  private normalizeName(value: string): string {
    const normalized = value?.trim();
    if (!normalized || normalized.length < 2 || normalized.length > 80) {
      throw new BadRequestException("Finance accounting period name must be 2-80 characters.");
    }
    return normalized;
  }

  private parseDate(value: Date | string, label: string): Date {
    const parsed = value instanceof Date ? new Date(value.getTime()) : new Date(value);
    if (Number.isNaN(parsed.getTime())) {
      throw new BadRequestException(`Finance accounting period ${label} is invalid.`);
    }
    return parsed;
  }

  private assertExpectedVersion(expectedVersion: number): void {
    if (!Number.isInteger(expectedVersion) || expectedVersion < 1) {
      throw new BadRequestException("Finance accounting period expectedVersion is required.");
    }
  }

  private requireReason(value: string | undefined, label: string): string {
    const reason = value?.trim();
    if (!reason || reason.length < 3 || reason.length > 500) {
      throw new BadRequestException(`${label} must be 3-500 characters.`);
    }
    return reason;
  }

  private toJson(value: unknown): Prisma.InputJsonValue {
    return JSON.parse(JSON.stringify(value)) as Prisma.InputJsonValue;
  }

  private async audit(
    tx: Prisma.TransactionClient,
    businessId: string,
    entityId: string,
    action: string,
    actor: FinanceAccountingPeriodActorContext,
    beforeState: unknown,
    afterState: unknown,
    metadata?: unknown,
  ): Promise<void> {
    await tx.financeAuditEvent.create({
      data: {
        businessId,
        entityType: "FINANCE_ACCOUNTING_PERIOD",
        entityId,
        action,
        actorUserId: actor.actorUserId,
        actorName: actor.actorName,
        reason: actor.reason?.trim() || null,
        beforeState: beforeState == null ? undefined : this.toJson(beforeState),
        afterState: afterState == null ? undefined : this.toJson(afterState),
        metadata: metadata === undefined ? undefined : this.toJson(metadata),
      },
    });
  }
}
