import { FinanceAccountingPeriodStatus } from "@prisma/client";

export interface FinanceAccountingPeriodActorContext {
  actorUserId?: string;
  actorName?: string;
  reason?: string;
}

export interface CreateFinanceAccountingPeriodInput {
  fiscalYearId: string;
  periodKey: string;
  name: string;
  startsAt: Date | string;
  endsAt: Date | string;
}

export interface FinanceAccountingPeriodQuery {
  fiscalYearId?: string;
  status?: FinanceAccountingPeriodStatus;
}

export interface FinancePeriodImpactCount {
  code: string;
  count: number;
  blocking: boolean;
}

export interface FinancePeriodCloseImpact {
  businessId: string;
  accountingPeriodId: string;
  periodKey: string;
  periodVersion: number;
  status: FinanceAccountingPeriodStatus;
  startsAt: string;
  endsAt: string;
  counts: {
    draftJournals: number;
    approvedUnpostedJournals: number;
    postedJournals: number;
    receivedAccountingEvents: number;
    failedAccountingEvents: number;
    openingBalanceBatches: number;
    activeMigrationBatches: number;
    fixedAssetDepreciationDueAssets: number;
    fixedAssetPendingDisposals: number;
    accrualPrepaymentDueSchedules: number;
    accrualPrepaymentPendingRuns: number;
    withholdingTaxUnregisteredGlLines: number;
    withholdingTaxDraftEntries: number;
    withholdingTaxPendingSettlements: number;
  };
  blockers: FinancePeriodImpactCount[];
  blockerCount: number;
  fixedAssetDepreciation: {
    dueAssetCount: number;
    dueAmount: string;
    pendingDisposalCount: number;
    fingerprint: string;
  };
  accrualPrepayment: {
    dueScheduleCount: number;
    dueAmount: string;
    pendingRunCount: number;
    fingerprint: string;
  };
  withholdingTax: {
    configured: boolean;
    unregisteredSourceLineCount: number;
    draftEntryCount: number;
    pendingSettlementCount: number;
    fingerprint: string;
  };
  yearEndClosing: {
    isFiscalYearEnd: boolean;
    required: boolean;
    closingAccountLineCount: number;
    retainedEarningsLineCount: number;
    dimensionGroupCount: number;
    totalRevenue: string;
    totalExpenses: string;
    netProfitOrLoss: string;
    retainedEarningsRoleMapped: boolean;
    retainedEarningsAccountCode?: string;
    earlierUnclosedPeriodCount: number;
    activeClosingJournalCount: number;
    fingerprint: string;
  };
  canClose: boolean;
  fingerprint: string;
}

export interface CloseFinanceAccountingPeriodInput {
  expectedVersion: number;
  expectedImpactFingerprint: string;
  reason: string;
}

export interface ReopenFinanceAccountingPeriodInput {
  expectedVersion: number;
  reason: string;
}
