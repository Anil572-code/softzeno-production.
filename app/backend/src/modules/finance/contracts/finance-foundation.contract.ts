export type FinanceFoundationDescriptor = {
  version: string;
  accountingEventSchemaVersion: string;
  defaultCurrency: string;
  architecture: readonly [
    "ACCOUNTING_EVENT",
    "POSTING_RULE",
    "JOURNAL",
    "SUBLEDGER",
    "GENERAL_LEDGER",
    "FINANCIAL_STATEMENTS",
  ];
  invariants: readonly string[];
};
