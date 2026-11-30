import { FinanceJournalStatus } from "@prisma/client";

export const FINANCE_REPORTING_VERSION = "C7-1.0.0" as const;

/**
 * REVERSED journals were previously POSTED and remain accounting history.
 * Their reversing journal is a separate POSTED journal. Financial statements
 * therefore include both statuses so the original + reversal net correctly.
 */
export const FINANCE_AUTHORITATIVE_JOURNAL_STATUSES = [
  FinanceJournalStatus.POSTED,
  FinanceJournalStatus.REVERSED,
] as const;

export const FINANCE_REPORTING_LIMITS = {
  JOURNAL_REGISTER_PAGE_SIZE: 250,
  GENERAL_LEDGER_PAGE_SIZE: 500,
  GENERAL_LEDGER_MAX_SCAN_LINES: 25_000,
} as const;
