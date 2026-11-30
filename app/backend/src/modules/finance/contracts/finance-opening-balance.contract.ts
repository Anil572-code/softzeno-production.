import {
  FinanceMigrationStatus,
  FinanceOpeningBalanceStatus,
} from "@prisma/client";

export type FinanceOpeningBalanceActorContext = {
  actorUserId?: string;
  actorName?: string;
  reason?: string;
};

export type FinanceOpeningBalanceLineInput = {
  accountId: string;
  description: string;
  debitAmount?: string;
  creditAmount?: string;
  dimensions?: Array<{ dimensionId: string }>;
  sourceReference?: string;
  legacyLedgerAccountId?: string;
  metadata?: Record<string, unknown>;
};

export type CreateFinanceOpeningBalanceBatchInput = {
  batchNumber: string;
  fiscalYearId: string;
  accountingPeriodId: string;
  cutoverDate: string;
  sourceDescription: string;
  lines: FinanceOpeningBalanceLineInput[];
};

export type ReplaceFinanceOpeningBalanceBatchInput = {
  expectedVersion: number;
  cutoverDate?: string;
  sourceDescription?: string;
  lines: FinanceOpeningBalanceLineInput[];
};

export type ValidateFinanceOpeningBalanceBatchInput = {
  expectedVersion: number;
};

export type ApproveFinanceOpeningBalanceBatchInput = {
  expectedVersion: number;
};

export type PostFinanceOpeningBalanceBatchInput = {
  expectedVersion: number;
};

export type CancelFinanceOpeningBalanceBatchInput = {
  expectedVersion: number;
  reason: string;
};

export type ReverseFinanceOpeningBalanceBatchInput = {
  expectedVersion: number;
  postingDate: string;
  reason: string;
};

export type FinanceOpeningBalanceQuery = {
  status?: FinanceOpeningBalanceStatus;
  fiscalYearId?: string;
  accountingPeriodId?: string;
};

export type CreateLegacyLedgerMigrationInput = {
  batchNumber: string;
  openingBalanceBatchId: string;
  cutoverDate: string;
  notes?: string;
};

export type ValidateLegacyLedgerMigrationInput = {
  expectedVersion: number;
};

export type ApproveLegacyLedgerMigrationInput = {
  expectedVersion: number;
};

export type PostLegacyLedgerMigrationInput = {
  expectedVersion: number;
  openingBalanceExpectedVersion: number;
};

export type ReverseLegacyLedgerMigrationInput = {
  expectedVersion: number;
  openingBalanceExpectedVersion: number;
  postingDate: string;
  reason: string;
};

export type FinanceMigrationQuery = {
  status?: FinanceMigrationStatus;
};

export type LegacyLedgerFinancialSnapshot = {
  generatedAt: string;
  accountCount: number;
  entryCount: number;
  voidedEntryCount: number;
  totalEntryDebits: string;
  totalEntryCredits: string;
  latestEntryAt?: string;
  outstandingByType: {
    Customer: string;
    Supplier: string;
    Staff: string;
    Owner: string;
    Other: string;
  };
  positiveBalanceAccountCountByType: {
    Customer: number;
    Supplier: number;
    Staff: number;
    Owner: number;
    Other: number;
  };
  sourceSnapshotHash: string;
};

export type LegacyLedgerReconciliationSnapshot = {
  sourceSnapshotHash: string;
  sourceRecordCount: number;
  openingBalanceBatchId: string;
  openingBalanceStatus: FinanceOpeningBalanceStatus;
  openingTotalDebit: string;
  openingTotalCredit: string;
  legacyOutstandingByType: LegacyLedgerFinancialSnapshot["outstandingByType"];
  linkedLegacyAccountCount: number;
  requiredLegacyAccountCount: number;
  missingLegacyAccountIds: string[];
  duplicateLegacyAccountIds: string[];
  unexpectedLegacyAccountIds: string[];
  amountMismatchLegacyAccountIds: string[];
  arControlTotal: string;
  apControlTotal: string;
  expectedArControlTotal: string;
  expectedApControlTotal: string;
  ambiguousLegacyResolutionCount: number;
  unresolvedAmbiguousLegacyAccountIds: string[];
  differenceAmount: string;
  canValidate: boolean;
};
