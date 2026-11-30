import {
  FinanceAccountClass,
  FinanceCashFlowClass,
  FinanceDimensionType,
  FinanceJournalStatus,
  FinanceJournalType,
  FinanceNormalBalance,
} from "@prisma/client";

export interface FinanceReportingDimensionFilter {
  type: FinanceDimensionType;
  dimensionIds: string[];
}

export interface FinanceReportingScope {
  fromPostingDate?: Date | string;
  toPostingDate: Date | string;
  accountingPeriodIds?: string[];
  dimensionFilters?: FinanceReportingDimensionFilter[];
  sourceModule?: string;
}

export interface FinanceTrialBalanceQuery extends FinanceReportingScope {
  includeZeroAccounts?: boolean;
}

export interface FinanceTrialBalanceRow {
  accountId: string;
  code: string;
  name: string;
  accountClass: FinanceAccountClass;
  normalBalance: FinanceNormalBalance;
  hierarchyPath: string[];
  openingDebit: string;
  openingCredit: string;
  periodDebit: string;
  periodCredit: string;
  closingDebit: string;
  closingCredit: string;
}

export interface FinanceTrialBalanceResult {
  generatedAt: string;
  fromPostingDate?: string;
  toPostingDate: string;
  rows: FinanceTrialBalanceRow[];
  totals: {
    openingDebit: string;
    openingCredit: string;
    periodDebit: string;
    periodCredit: string;
    closingDebit: string;
    closingCredit: string;
    closingDifference: string;
  };
  balanced: boolean;
}

export interface FinanceGeneralLedgerQuery extends FinanceReportingScope {
  accountId: string;
  page?: number;
  pageSize?: number;
}

export interface FinanceGeneralLedgerEntry {
  journalLineId: string;
  journalId: string;
  journalNumber: string;
  journalType: FinanceJournalType;
  journalStatus: FinanceJournalStatus;
  postingDate: string;
  businessDate: string;
  description: string;
  debit: string;
  credit: string;
  runningDebit: string;
  runningCredit: string;
  sourceModule?: string;
  sourceDocumentType?: string;
  sourceDocumentId?: string;
  sourceDocumentNumber?: string;
  accountingEventId?: string;
  accountingEventExternalId?: string;
  dimensions: Array<{
    type: FinanceDimensionType;
    dimensionId: string;
    code: string;
    name: string;
  }>;
}

export interface FinanceGeneralLedgerResult {
  generatedAt: string;
  account: {
    id: string;
    code: string;
    name: string;
    accountClass: FinanceAccountClass;
    normalBalance: FinanceNormalBalance;
  };
  fromPostingDate?: string;
  toPostingDate: string;
  openingDebit: string;
  openingCredit: string;
  page: number;
  pageSize: number;
  totalEntries: number;
  entries: FinanceGeneralLedgerEntry[];
  periodDebit: string;
  periodCredit: string;
  closingDebit: string;
  closingCredit: string;
}

export interface FinanceProfitAndLossQuery extends FinanceReportingScope {}

export interface FinanceProfitAndLossRow {
  accountId: string;
  code: string;
  name: string;
  accountClass: Extract<FinanceAccountClass, "REVENUE" | "EXPENSE">;
  hierarchyPath: string[];
  amount: string;
}

export interface FinanceProfitAndLossResult {
  generatedAt: string;
  fromPostingDate?: string;
  toPostingDate: string;
  revenue: FinanceProfitAndLossRow[];
  expenses: FinanceProfitAndLossRow[];
  totalRevenue: string;
  totalExpenses: string;
  netProfitOrLoss: string;
}

export interface FinanceBalanceSheetQuery {
  asOfPostingDate: Date | string;
  accountingPeriodIds?: string[];
  dimensionFilters?: FinanceReportingDimensionFilter[];
}

export interface FinanceBalanceSheetRow {
  accountId: string;
  code: string;
  name: string;
  accountClass: Extract<FinanceAccountClass, "ASSET" | "LIABILITY" | "EQUITY">;
  hierarchyPath: string[];
  amount: string;
}

export interface FinanceBalanceSheetResult {
  generatedAt: string;
  asOfPostingDate: string;
  assets: FinanceBalanceSheetRow[];
  liabilities: FinanceBalanceSheetRow[];
  equity: FinanceBalanceSheetRow[];
  totalAssets: string;
  totalLiabilities: string;
  totalEquityBeforeCurrentEarnings: string;
  unclosedCurrentEarnings: string;
  totalEquityIncludingCurrentEarnings: string;
  liabilitiesAndEquity: string;
  difference: string;
  balanced: boolean;
}

export interface FinanceCashFlowQuery extends FinanceReportingScope {
  /** Optional future Module-10 override. If absent, canonical CASH_ON_HAND/BANK role roots and descendants are used. */
  cashAccountIds?: string[];
}

export interface FinanceCashFlowClassRow {
  classification: FinanceCashFlowClass;
  amount: string;
}

export interface FinanceCashFlowResult {
  generatedAt: string;
  fromPostingDate?: string;
  toPostingDate: string;
  operating: string;
  investing: string;
  financing: string;
  unclassified: string;
  netCashMovement: string;
  cashAccountIds: string[];
  authoritative: boolean;
  warnings: string[];
}

export interface FinanceJournalRegisterQuery extends FinanceReportingScope {
  page?: number;
  pageSize?: number;
  type?: FinanceJournalType;
  status?: FinanceJournalStatus;
}
