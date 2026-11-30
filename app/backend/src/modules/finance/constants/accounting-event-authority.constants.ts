import { AccountingEventSourceModule } from "./finance-foundation.constants";

export const ACCOUNTING_EVENT_AUTHORITY_VERSION = "C2-1.0.0" as const;
export const ACCOUNTING_EVENT_IDEMPOTENCY_PREFIX = "AE1" as const;
export const ACCOUNTING_EVENT_MAX_COMPONENTS = 200;
export const ACCOUNTING_EVENT_MAX_METADATA_BYTES = 131_072;
export const ACCOUNTING_EVENT_MAX_COMPONENT_METADATA_BYTES = 32_768;

export type AccountingEventTypeDefinition = {
  allowedSourceModules: readonly AccountingEventSourceModule[];
  description: string;
};

/**
 * Stable economic event vocabulary. This registry is deliberately broader than
 * the currently connected producers so Lane A/B and future Hotel/Banquet can
 * integrate without inventing their own GL-write contracts.
 */
export const ACCOUNTING_EVENT_TYPES = {
  POS_INVOICE_FINALIZED: {
    allowedSourceModules: ["POS_BILLING"],
    description: "Finalized fiscal POS invoice economic fact.",
  },
  POS_CREDIT_NOTE_FINALIZED: {
    allowedSourceModules: ["POS_BILLING"],
    description: "Finalized fiscal credit-note economic fact.",
  },
  POS_SALES_RETURN_FINALIZED: {
    allowedSourceModules: ["POS_BILLING"],
    description: "Finalized fiscal sales-return economic fact.",
  },
  PAYMENT_SETTLED: {
    allowedSourceModules: ["PAYMENTS"],
    description: "Completed operational payment settlement.",
  },
  PAYMENT_VOIDED: {
    allowedSourceModules: ["PAYMENTS"],
    description: "Governed payment void economic fact.",
  },
  PAYMENT_REFUNDED: {
    allowedSourceModules: ["PAYMENTS"],
    description: "Governed payment refund economic fact.",
  },
  PAYMENT_PROCESSOR_SETTLED: {
    allowedSourceModules: ["PAYMENTS"],
    description: "Governed QR/card/digital processor settlement or cheque clearance into canonical Bank Control.",
  },
  BANK_DEPOSIT_POSTED: {
    allowedSourceModules: ["CASH_BANK"],
    description: "Governed bank deposit economic fact.",
  },
  BANK_WITHDRAWAL_POSTED: {
    allowedSourceModules: ["CASH_BANK"],
    description: "Governed bank withdrawal economic fact.",
  },
  BANK_TRANSFER_POSTED: {
    allowedSourceModules: ["CASH_BANK"],
    description: "Governed cash/bank transfer economic fact.",
  },
  BANK_CHARGE_POSTED: {
    allowedSourceModules: ["CASH_BANK"],
    description: "Governed bank charge or fee economic fact.",
  },
  BANK_INTEREST_POSTED: {
    allowedSourceModules: ["CASH_BANK"],
    description: "Governed bank interest income economic fact.",
  },
  BANK_DEPOSIT_REVERSED: {
    allowedSourceModules: ["CASH_BANK"],
    description: "Governed reversal of a cash-to-bank deposit.",
  },
  BANK_WITHDRAWAL_REVERSED: {
    allowedSourceModules: ["CASH_BANK"],
    description: "Governed reversal of a bank-to-cash withdrawal.",
  },
  BANK_TRANSFER_REVERSED: {
    allowedSourceModules: ["CASH_BANK"],
    description: "Governed reversal of a bank-to-bank transfer.",
  },
  BANK_CHARGE_REVERSED: {
    allowedSourceModules: ["CASH_BANK"],
    description: "Governed reversal of a bank charge or fee.",
  },
  BANK_INTEREST_REVERSED: {
    allowedSourceModules: ["CASH_BANK"],
    description: "Governed reversal of bank interest income.",
  },
  PAYROLL_PAYMENT_POSTED: {
    allowedSourceModules: ["CASH_BANK"],
    description: "Governed bank settlement of posted Salary & Wages Payable.",
  },
  PAYROLL_PAYMENT_REVERSED: {
    allowedSourceModules: ["CASH_BANK"],
    description: "Governed reversal of a Payroll bank settlement.",
  },
  PAYROLL_LEDGER_RECOVERY_POSTED: {
    allowedSourceModules: ["PAYROLL"],
    description: "Governed salary-settlement recovery of a Staff receivable against Salary & Wages Payable.",
  },
  PAYROLL_LEDGER_RECOVERY_REVERSED: {
    allowedSourceModules: ["PAYROLL"],
    description: "Governed reversal of a salary-settlement Staff receivable recovery.",
  },
  CASH_MOVEMENT_POSTED: {
    allowedSourceModules: ["PAYMENTS"],
    description: "Governed cash-in/cash-out movement economic fact.",
  },
  INVENTORY_RECEIPT: {
    allowedSourceModules: ["INVENTORY", "PROCUREMENT"],
    description: "Inventory receipt/value recognition economic fact.",
  },
  INVENTORY_CONSUMPTION: {
    allowedSourceModules: ["INVENTORY", "COSTING"],
    description: "Inventory consumption/COGS economic fact.",
  },
  INVENTORY_ADJUSTMENT: {
    allowedSourceModules: ["INVENTORY"],
    description: "Governed inventory adjustment economic fact.",
  },
  INVENTORY_SALES_RETURN_RESTORATION: {
    allowedSourceModules: ["INVENTORY"],
    description: "Governed historical sealed-goods physical receipt and partial COGS correction.",
  },
  INVENTORY_WASTAGE: {
    allowedSourceModules: ["INVENTORY", "COSTING"],
    description: "Inventory wastage economic fact.",
  },
  INVENTORY_TRANSFER: {
    allowedSourceModules: ["INVENTORY"],
    description: "Inventory transfer economic fact when Finance dimensions require recognition.",
  },
  SUPPLIER_BILL_POSTED: {
    allowedSourceModules: ["AP", "PROCUREMENT"],
    description: "Approved supplier bill/payable economic fact.",
  },
  SUPPLIER_DEBIT_NOTE_POSTED: {
    allowedSourceModules: ["AP", "PROCUREMENT"],
    description: "Approved supplier debit-note economic fact.",
  },
  SUPPLIER_PAYMENT_ALLOCATED: {
    allowedSourceModules: ["AP", "PAYMENTS"],
    description: "Supplier payable settlement/allocation economic fact.",
  },
  SUPPLIER_PAYMENT_REVERSED: {
    allowedSourceModules: ["AP", "PAYMENTS"],
    description: "Governed reversal of a previously allocated supplier payment.",
  },
  SUPPLIER_ADVANCE_PAID: {
    allowedSourceModules: ["AP", "PAYMENTS"],
    description: "Supplier advance/deposit payment before or beyond an open payable.",
  },
  SUPPLIER_ADVANCE_REVERSED: {
    allowedSourceModules: ["AP", "PAYMENTS"],
    description: "Governed reversal of an unallocated supplier advance/deposit payment.",
  },
  SUPPLIER_ADVANCE_APPLIED: {
    allowedSourceModules: ["AP"],
    description: "Supplier advance applied against one or more Finance-posted approved payables.",
  },
  SUPPLIER_ADVANCE_APPLICATION_REVERSED: {
    allowedSourceModules: ["AP"],
    description: "Governed reversal of a supplier advance application.",
  },
  AR_RECEIVABLE_RECOGNIZED: {
    allowedSourceModules: ["AR", "POS_BILLING", "HOTEL", "BANQUET"],
    description: "Receivable recognition economic fact.",
  },
  CUSTOMER_COLLECTION_ALLOCATED: {
    allowedSourceModules: ["AR", "PAYMENTS", "HOTEL"],
    description: "Customer/corporate collection allocation economic fact.",
  },
  CUSTOMER_COLLECTION_REVERSED: {
    allowedSourceModules: ["AR", "PAYMENTS", "HOTEL"],
    description: "Governed reversal of a previously allocated customer/corporate collection.",
  },
  CUSTOMER_ADVANCE_RECEIVED: {
    allowedSourceModules: ["AR", "PAYMENTS", "HOTEL", "BANQUET"],
    description: "Customer advance/deposit economic fact.",
  },
  CUSTOMER_ADVANCE_REVERSED: {
    allowedSourceModules: ["AR", "PAYMENTS", "HOTEL", "BANQUET"],
    description: "Governed reversal of a customer advance/deposit economic fact.",
  },
  CUSTOMER_ADVANCE_APPLIED: {
    allowedSourceModules: ["AR", "HOTEL", "BANQUET"],
    description: "Customer advance applied against an open receivable.",
  },
  CUSTOMER_ADVANCE_APPLICATION_REVERSED: {
    allowedSourceModules: ["AR", "HOTEL", "BANQUET"],
    description: "Governed reversal of a customer advance application.",
  },
  AR_WRITE_OFF_POSTED: {
    allowedSourceModules: ["AR", "HOTEL"],
    description: "Governed receivable write-off economic fact.",
  },
  AR_WRITE_OFF_REVERSED: {
    allowedSourceModules: ["AR", "HOTEL"],
    description: "Governed reversal of a previously posted receivable write-off.",
  },
  PAYROLL_POSTED: {
    allowedSourceModules: ["PAYROLL"],
    description: "Approved payroll economic fact.",
  },
  PAYROLL_REVERSED: {
    allowedSourceModules: ["PAYROLL"],
    description: "Governed reversal of a previously posted Payroll accrual.",
  },
  EXPENSE_POSTED: {
    allowedSourceModules: ["EXPENSES", "AP"],
    description: "Approved direct/non-stock expense economic fact.",
  },
  FIXED_ASSET_CAPITALIZED: {
    allowedSourceModules: ["FIXED_ASSETS", "AP"],
    description: "Fixed asset capitalization economic fact.",
  },
  DEPRECIATION_POSTED: {
    allowedSourceModules: ["FIXED_ASSETS"],
    description: "Approved depreciation-run economic fact.",
  },
  FIXED_ASSET_DISPOSED: {
    allowedSourceModules: ["FIXED_ASSETS"],
    description: "Governed fixed-asset disposal economic fact.",
  },
  HOTEL_FINANCIAL_EVENT: {
    allowedSourceModules: ["HOTEL"],
    description: "Reserved future Hotel economic fact family.",
  },
  BANQUET_FINANCIAL_EVENT: {
    allowedSourceModules: ["BANQUET"],
    description: "Reserved future Banquet economic fact family.",
  },
  MIGRATION_OPENING_BALANCE: {
    allowedSourceModules: ["MIGRATION"],
    description: "Controlled migration/opening-balance economic fact.",
  },
} as const satisfies Record<string, AccountingEventTypeDefinition>;

export type RegisteredAccountingEventType = keyof typeof ACCOUNTING_EVENT_TYPES;

/** Exact keys that would let a producer bypass Finance posting-rule authority. */
export const ACCOUNTING_EVENT_FORBIDDEN_GL_KEYS = new Set([
  "debitaccountid",
  "creditaccountid",
  "glaccountid",
  "financeaccountid",
  "postingaccountid",
  "journalid",
  "journallines",
  "journalline",
  "debitlines",
  "creditlines",
  "debitamount",
  "creditamount",
  "accountrole",
  "accountrolekey",
]);
