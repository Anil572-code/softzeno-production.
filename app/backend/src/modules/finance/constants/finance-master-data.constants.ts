import {
  FinanceAccountClass,
  FinanceCashFlowClass,
  FinanceNormalBalance,
} from "@prisma/client";
import {
  FINANCE_ACCOUNT_ROLES,
  FinanceAccountRoleKey,
} from "./finance-foundation.constants";

export const FINANCE_MASTER_DATA_VERSION = "C3-PAY1-1.1.0" as const;

export interface FinanceAccountRoleSpecification {
  roleKey: FinanceAccountRoleKey;
  accountClass: FinanceAccountClass;
  normalBalance: FinanceNormalBalance;
  description: string;
}

export const FINANCE_ACCOUNT_ROLE_SPECIFICATIONS: Readonly<
  Record<FinanceAccountRoleKey, FinanceAccountRoleSpecification>
> = {
  [FINANCE_ACCOUNT_ROLES.CASH_ON_HAND]: {
    roleKey: FINANCE_ACCOUNT_ROLES.CASH_ON_HAND,
    accountClass: FinanceAccountClass.ASSET,
    normalBalance: FinanceNormalBalance.DEBIT,
    description: "Physical cash-on-hand control account.",
  },
  [FINANCE_ACCOUNT_ROLES.BANK]: {
    roleKey: FINANCE_ACCOUNT_ROLES.BANK,
    accountClass: FinanceAccountClass.ASSET,
    normalBalance: FinanceNormalBalance.DEBIT,
    description: "Default bank control account; Module 10 may add bank-specific posting accounts.",
  },
  [FINANCE_ACCOUNT_ROLES.QR_CLEARING]: {
    roleKey: FINANCE_ACCOUNT_ROLES.QR_CLEARING,
    accountClass: FinanceAccountClass.ASSET,
    normalBalance: FinanceNormalBalance.DEBIT,
    description: "QR processor settlement clearing account.",
  },
  [FINANCE_ACCOUNT_ROLES.CARD_CLEARING]: {
    roleKey: FINANCE_ACCOUNT_ROLES.CARD_CLEARING,
    accountClass: FinanceAccountClass.ASSET,
    normalBalance: FinanceNormalBalance.DEBIT,
    description: "Card processor settlement clearing account.",
  },
  [FINANCE_ACCOUNT_ROLES.DIGITAL_PAYMENT_CLEARING]: {
    roleKey: FINANCE_ACCOUNT_ROLES.DIGITAL_PAYMENT_CLEARING,
    accountClass: FinanceAccountClass.ASSET,
    normalBalance: FinanceNormalBalance.DEBIT,
    description: "Canonical non-card digital-payment processor settlement clearing account.",
  },
  [FINANCE_ACCOUNT_ROLES.CHEQUE_CLEARING]: {
    roleKey: FINANCE_ACCOUNT_ROLES.CHEQUE_CLEARING,
    accountClass: FinanceAccountClass.ASSET,
    normalBalance: FinanceNormalBalance.DEBIT,
    description: "Cheques received and awaiting governed bank clearance.",
  },
  [FINANCE_ACCOUNT_ROLES.POS_RECEIVABLE_CLEARING]: {
    roleKey: FINANCE_ACCOUNT_ROLES.POS_RECEIVABLE_CLEARING,
    accountClass: FinanceAccountClass.ASSET,
    normalBalance: FinanceNormalBalance.DEBIT,
    description: "Temporary POS invoice receivable clearing between finalization and settlement.",
  },
  [FINANCE_ACCOUNT_ROLES.ACCOUNTS_RECEIVABLE_CONTROL]: {
    roleKey: FINANCE_ACCOUNT_ROLES.ACCOUNTS_RECEIVABLE_CONTROL,
    accountClass: FinanceAccountClass.ASSET,
    normalBalance: FinanceNormalBalance.DEBIT,
    description: "Canonical AR control account.",
  },
  [FINANCE_ACCOUNT_ROLES.INVENTORY]: {
    roleKey: FINANCE_ACCOUNT_ROLES.INVENTORY,
    accountClass: FinanceAccountClass.ASSET,
    normalBalance: FinanceNormalBalance.DEBIT,
    description: "Inventory control account.",
  },
  [FINANCE_ACCOUNT_ROLES.INPUT_VAT_RECOVERABLE]: {
    roleKey: FINANCE_ACCOUNT_ROLES.INPUT_VAT_RECOVERABLE,
    accountClass: FinanceAccountClass.ASSET,
    normalBalance: FinanceNormalBalance.DEBIT,
    description: "Recoverable input VAT control account.",
  },
  [FINANCE_ACCOUNT_ROLES.SUPPLIER_ADVANCES]: {
    roleKey: FINANCE_ACCOUNT_ROLES.SUPPLIER_ADVANCES,
    accountClass: FinanceAccountClass.ASSET,
    normalBalance: FinanceNormalBalance.DEBIT,
    description: "Unallocated advances and deposits paid to canonical Procurement suppliers.",
  },
  [FINANCE_ACCOUNT_ROLES.FIXED_ASSETS]: {
    roleKey: FINANCE_ACCOUNT_ROLES.FIXED_ASSETS,
    accountClass: FinanceAccountClass.ASSET,
    normalBalance: FinanceNormalBalance.DEBIT,
    description: "Default fixed-asset posting account.",
  },
  [FINANCE_ACCOUNT_ROLES.ACCUMULATED_DEPRECIATION]: {
    roleKey: FINANCE_ACCOUNT_ROLES.ACCUMULATED_DEPRECIATION,
    accountClass: FinanceAccountClass.ASSET,
    normalBalance: FinanceNormalBalance.CREDIT,
    description: "Accumulated depreciation contra-asset account.",
  },
  [FINANCE_ACCOUNT_ROLES.ACCOUNTS_PAYABLE_CONTROL]: {
    roleKey: FINANCE_ACCOUNT_ROLES.ACCOUNTS_PAYABLE_CONTROL,
    accountClass: FinanceAccountClass.LIABILITY,
    normalBalance: FinanceNormalBalance.CREDIT,
    description: "Canonical AP control account.",
  },
  [FINANCE_ACCOUNT_ROLES.OUTPUT_VAT_PAYABLE]: {
    roleKey: FINANCE_ACCOUNT_ROLES.OUTPUT_VAT_PAYABLE,
    accountClass: FinanceAccountClass.LIABILITY,
    normalBalance: FinanceNormalBalance.CREDIT,
    description: "Output VAT payable control account.",
  },
  [FINANCE_ACCOUNT_ROLES.CUSTOMER_ADVANCES]: {
    roleKey: FINANCE_ACCOUNT_ROLES.CUSTOMER_ADVANCES,
    accountClass: FinanceAccountClass.LIABILITY,
    normalBalance: FinanceNormalBalance.CREDIT,
    description: "Customer advances and deposits liability account.",
  },
  [FINANCE_ACCOUNT_ROLES.OWNER_EQUITY]: {
    roleKey: FINANCE_ACCOUNT_ROLES.OWNER_EQUITY,
    accountClass: FinanceAccountClass.EQUITY,
    normalBalance: FinanceNormalBalance.CREDIT,
    description: "Owner equity account.",
  },
  [FINANCE_ACCOUNT_ROLES.RETAINED_EARNINGS]: {
    roleKey: FINANCE_ACCOUNT_ROLES.RETAINED_EARNINGS,
    accountClass: FinanceAccountClass.EQUITY,
    normalBalance: FinanceNormalBalance.CREDIT,
    description: "Retained earnings account.",
  },
  [FINANCE_ACCOUNT_ROLES.OPENING_BALANCE_CLEARING]: {
    roleKey: FINANCE_ACCOUNT_ROLES.OPENING_BALANCE_CLEARING,
    accountClass: FinanceAccountClass.EQUITY,
    normalBalance: FinanceNormalBalance.CREDIT,
    description: "Governed opening-balance clearing account used only by migration/opening workflows.",
  },
  [FINANCE_ACCOUNT_ROLES.FOOD_SALES]: {
    roleKey: FINANCE_ACCOUNT_ROLES.FOOD_SALES,
    accountClass: FinanceAccountClass.REVENUE,
    normalBalance: FinanceNormalBalance.CREDIT,
    description: "Food sales revenue.",
  },
  [FINANCE_ACCOUNT_ROLES.BEVERAGE_SALES]: {
    roleKey: FINANCE_ACCOUNT_ROLES.BEVERAGE_SALES,
    accountClass: FinanceAccountClass.REVENUE,
    normalBalance: FinanceNormalBalance.CREDIT,
    description: "Beverage sales revenue.",
  },
  [FINANCE_ACCOUNT_ROLES.OTHER_SALES]: {
    roleKey: FINANCE_ACCOUNT_ROLES.OTHER_SALES,
    accountClass: FinanceAccountClass.REVENUE,
    normalBalance: FinanceNormalBalance.CREDIT,
    description: "Other hospitality sales revenue.",
  },
  [FINANCE_ACCOUNT_ROLES.INTEREST_INCOME]: {
    roleKey: FINANCE_ACCOUNT_ROLES.INTEREST_INCOME,
    accountClass: FinanceAccountClass.REVENUE,
    normalBalance: FinanceNormalBalance.CREDIT,
    description: "Governed bank interest income.",
  },
  [FINANCE_ACCOUNT_ROLES.NON_TAXABLE_SALES]: {
    roleKey: FINANCE_ACCOUNT_ROLES.NON_TAXABLE_SALES,
    accountClass: FinanceAccountClass.REVENUE,
    normalBalance: FinanceNormalBalance.CREDIT,
    description: "Non-taxable sales revenue.",
  },
  [FINANCE_ACCOUNT_ROLES.SALES_DISCOUNTS]: {
    roleKey: FINANCE_ACCOUNT_ROLES.SALES_DISCOUNTS,
    accountClass: FinanceAccountClass.REVENUE,
    normalBalance: FinanceNormalBalance.DEBIT,
    description: "Contra-revenue sales discounts.",
  },
  [FINANCE_ACCOUNT_ROLES.SALES_RETURNS]: {
    roleKey: FINANCE_ACCOUNT_ROLES.SALES_RETURNS,
    accountClass: FinanceAccountClass.REVENUE,
    normalBalance: FinanceNormalBalance.DEBIT,
    description: "Contra-revenue sales returns.",
  },
  [FINANCE_ACCOUNT_ROLES.FOOD_COGS]: {
    roleKey: FINANCE_ACCOUNT_ROLES.FOOD_COGS,
    accountClass: FinanceAccountClass.EXPENSE,
    normalBalance: FinanceNormalBalance.DEBIT,
    description: "Food cost of goods sold.",
  },
  [FINANCE_ACCOUNT_ROLES.BEVERAGE_COGS]: {
    roleKey: FINANCE_ACCOUNT_ROLES.BEVERAGE_COGS,
    accountClass: FinanceAccountClass.EXPENSE,
    normalBalance: FinanceNormalBalance.DEBIT,
    description: "Beverage cost of goods sold.",
  },
  [FINANCE_ACCOUNT_ROLES.OTHER_COGS]: {
    roleKey: FINANCE_ACCOUNT_ROLES.OTHER_COGS,
    accountClass: FinanceAccountClass.EXPENSE,
    normalBalance: FinanceNormalBalance.DEBIT,
    description: "Other cost of goods sold for non-kitchen/non-bar inventory consumption.",
  },
  [FINANCE_ACCOUNT_ROLES.INVENTORY_ADJUSTMENT_EXPENSE]: {
    roleKey: FINANCE_ACCOUNT_ROLES.INVENTORY_ADJUSTMENT_EXPENSE,
    accountClass: FinanceAccountClass.EXPENSE,
    normalBalance: FinanceNormalBalance.DEBIT,
    description: "Inventory wastage, shrinkage, and governed count/adjustment variance expense.",
  },
  [FINANCE_ACCOUNT_ROLES.GRNI]: {
    roleKey: FINANCE_ACCOUNT_ROLES.GRNI,
    accountClass: FinanceAccountClass.LIABILITY,
    normalBalance: FinanceNormalBalance.CREDIT,
    description: "Goods received not invoiced current-liability control account.",
  },
  [FINANCE_ACCOUNT_ROLES.SUPPLIER_RETURN_CLEARING]: {
    roleKey: FINANCE_ACCOUNT_ROLES.SUPPLIER_RETURN_CLEARING,
    accountClass: FinanceAccountClass.ASSET,
    normalBalance: FinanceNormalBalance.DEBIT,
    description: "Physical supplier-return receivable/clearing account pending credit or replacement.",
  },
  [FINANCE_ACCOUNT_ROLES.PURCHASE_PRICE_VARIANCE]: {
    roleKey: FINANCE_ACCOUNT_ROLES.PURCHASE_PRICE_VARIANCE,
    accountClass: FinanceAccountClass.EXPENSE,
    normalBalance: FinanceNormalBalance.DEBIT,
    description: "Receipt-basis versus approved supplier-document purchase-price variance.",
  },
  [FINANCE_ACCOUNT_ROLES.PAYROLL_EXPENSE]: {
    roleKey: FINANCE_ACCOUNT_ROLES.PAYROLL_EXPENSE,
    accountClass: FinanceAccountClass.EXPENSE,
    normalBalance: FinanceNormalBalance.DEBIT,
    description: "Approved gross payroll and labor expense.",
  },
  [FINANCE_ACCOUNT_ROLES.PAYROLL_EMPLOYER_CONTRIBUTION_EXPENSE]: {
    roleKey: FINANCE_ACCOUNT_ROLES.PAYROLL_EMPLOYER_CONTRIBUTION_EXPENSE,
    accountClass: FinanceAccountClass.EXPENSE,
    normalBalance: FinanceNormalBalance.DEBIT,
    description: "Approved employer payroll contribution expense from explicitly classified compensation components or adjustments.",
  },
  [FINANCE_ACCOUNT_ROLES.SALARY_PAYABLE]: {
    roleKey: FINANCE_ACCOUNT_ROLES.SALARY_PAYABLE,
    accountClass: FinanceAccountClass.LIABILITY,
    normalBalance: FinanceNormalBalance.CREDIT,
    description: "Approved payroll net salary and wage liability pending governed settlement.",
  },
  [FINANCE_ACCOUNT_ROLES.PAYROLL_WITHHOLDINGS_PAYABLE]: {
    roleKey: FINANCE_ACCOUNT_ROLES.PAYROLL_WITHHOLDINGS_PAYABLE,
    accountClass: FinanceAccountClass.LIABILITY,
    normalBalance: FinanceNormalBalance.CREDIT,
    description: "Legacy/unclassified payroll withholding liability retained for compatibility; new B1A payroll must post explicit classifications.",
  },
  [FINANCE_ACCOUNT_ROLES.PAYROLL_INCOME_TAX_PAYABLE]: {
    roleKey: FINANCE_ACCOUNT_ROLES.PAYROLL_INCOME_TAX_PAYABLE,
    accountClass: FinanceAccountClass.LIABILITY,
    normalBalance: FinanceNormalBalance.CREDIT,
    description: "Employee income tax withheld from approved payroll pending statutory settlement.",
  },
  [FINANCE_ACCOUNT_ROLES.PAYROLL_SSF_PAYABLE]: {
    roleKey: FINANCE_ACCOUNT_ROLES.PAYROLL_SSF_PAYABLE,
    accountClass: FinanceAccountClass.LIABILITY,
    normalBalance: FinanceNormalBalance.CREDIT,
    description: "Employee and employer SSF amounts explicitly classified in approved payroll pending settlement.",
  },
  [FINANCE_ACCOUNT_ROLES.PAYROLL_CIT_PAYABLE]: {
    roleKey: FINANCE_ACCOUNT_ROLES.PAYROLL_CIT_PAYABLE,
    accountClass: FinanceAccountClass.LIABILITY,
    normalBalance: FinanceNormalBalance.CREDIT,
    description: "Employee and employer CIT/retirement-fund amounts explicitly classified in approved payroll pending settlement.",
  },
  [FINANCE_ACCOUNT_ROLES.PAYROLL_OTHER_DEDUCTIONS_PAYABLE]: {
    roleKey: FINANCE_ACCOUNT_ROLES.PAYROLL_OTHER_DEDUCTIONS_PAYABLE,
    accountClass: FinanceAccountClass.LIABILITY,
    normalBalance: FinanceNormalBalance.CREDIT,
    description: "Other explicitly classified employee payroll deductions pending settlement.",
  },
  [FINANCE_ACCOUNT_ROLES.PAYROLL_OTHER_CONTRIBUTIONS_PAYABLE]: {
    roleKey: FINANCE_ACCOUNT_ROLES.PAYROLL_OTHER_CONTRIBUTIONS_PAYABLE,
    accountClass: FinanceAccountClass.LIABILITY,
    normalBalance: FinanceNormalBalance.CREDIT,
    description: "Other explicitly classified employer payroll contributions pending settlement.",
  },
  [FINANCE_ACCOUNT_ROLES.RENT_EXPENSE]: {
    roleKey: FINANCE_ACCOUNT_ROLES.RENT_EXPENSE,
    accountClass: FinanceAccountClass.EXPENSE,
    normalBalance: FinanceNormalBalance.DEBIT,
    description: "Rent expense.",
  },
  [FINANCE_ACCOUNT_ROLES.UTILITIES_EXPENSE]: {
    roleKey: FINANCE_ACCOUNT_ROLES.UTILITIES_EXPENSE,
    accountClass: FinanceAccountClass.EXPENSE,
    normalBalance: FinanceNormalBalance.DEBIT,
    description: "Utilities expense.",
  },
  [FINANCE_ACCOUNT_ROLES.REPAIRS_EXPENSE]: {
    roleKey: FINANCE_ACCOUNT_ROLES.REPAIRS_EXPENSE,
    accountClass: FinanceAccountClass.EXPENSE,
    normalBalance: FinanceNormalBalance.DEBIT,
    description: "Repairs and maintenance expense.",
  },
  [FINANCE_ACCOUNT_ROLES.GENERAL_OPERATING_EXPENSE]: {
    roleKey: FINANCE_ACCOUNT_ROLES.GENERAL_OPERATING_EXPENSE,
    accountClass: FinanceAccountClass.EXPENSE,
    normalBalance: FinanceNormalBalance.DEBIT,
    description: "General operating purchase expense for governed non-stock/service procurement.",
  },
  [FINANCE_ACCOUNT_ROLES.BANK_CHARGES_EXPENSE]: {
    roleKey: FINANCE_ACCOUNT_ROLES.BANK_CHARGES_EXPENSE,
    accountClass: FinanceAccountClass.EXPENSE,
    normalBalance: FinanceNormalBalance.DEBIT,
    description: "Governed bank charges and processor-independent banking fees expense.",
  },
  [FINANCE_ACCOUNT_ROLES.PROFESSIONAL_FEES_EXPENSE]: {
    roleKey: FINANCE_ACCOUNT_ROLES.PROFESSIONAL_FEES_EXPENSE,
    accountClass: FinanceAccountClass.EXPENSE,
    normalBalance: FinanceNormalBalance.DEBIT,
    description: "Professional fees expense.",
  },
  [FINANCE_ACCOUNT_ROLES.BAD_DEBT_EXPENSE]: {
    roleKey: FINANCE_ACCOUNT_ROLES.BAD_DEBT_EXPENSE,
    accountClass: FinanceAccountClass.EXPENSE,
    normalBalance: FinanceNormalBalance.DEBIT,
    description: "Governed receivable write-off / bad-debt expense.",
  },
  [FINANCE_ACCOUNT_ROLES.DEPRECIATION_EXPENSE]: {
    roleKey: FINANCE_ACCOUNT_ROLES.DEPRECIATION_EXPENSE,
    accountClass: FinanceAccountClass.EXPENSE,
    normalBalance: FinanceNormalBalance.DEBIT,
    description: "Depreciation expense.",
  },
  [FINANCE_ACCOUNT_ROLES.GAIN_ON_ASSET_DISPOSAL]: {
    roleKey: FINANCE_ACCOUNT_ROLES.GAIN_ON_ASSET_DISPOSAL,
    accountClass: FinanceAccountClass.REVENUE,
    normalBalance: FinanceNormalBalance.CREDIT,
    description: "Gain on disposal of fixed assets.",
  },
  [FINANCE_ACCOUNT_ROLES.LOSS_ON_ASSET_DISPOSAL]: {
    roleKey: FINANCE_ACCOUNT_ROLES.LOSS_ON_ASSET_DISPOSAL,
    accountClass: FinanceAccountClass.EXPENSE,
    normalBalance: FinanceNormalBalance.DEBIT,
    description: "Loss on disposal of fixed assets.",
  },
} as const;

export interface HospitalityCoaTemplateAccount {
  code: string;
  name: string;
  accountClass: FinanceAccountClass;
  normalBalance: FinanceNormalBalance;
  cashFlowClass?: FinanceCashFlowClass;
  parentCode?: string;
  isPostingAccount: boolean;
  allowManualPosting: boolean;
  roleKey?: FinanceAccountRoleKey;
}

export const HOSPITALITY_COA_TEMPLATE: readonly HospitalityCoaTemplateAccount[] = [
  { code: "1000", name: "Assets", accountClass: FinanceAccountClass.ASSET, normalBalance: FinanceNormalBalance.DEBIT, isPostingAccount: false, allowManualPosting: false },
  { code: "1100", name: "Current Assets", accountClass: FinanceAccountClass.ASSET, normalBalance: FinanceNormalBalance.DEBIT, parentCode: "1000", isPostingAccount: false, allowManualPosting: false },
  { code: "1110", name: "Cash on Hand", accountClass: FinanceAccountClass.ASSET, normalBalance: FinanceNormalBalance.DEBIT, cashFlowClass: FinanceCashFlowClass.OPERATING, parentCode: "1100", isPostingAccount: true, allowManualPosting: false, roleKey: FINANCE_ACCOUNT_ROLES.CASH_ON_HAND },
  { code: "1120", name: "Bank Control", accountClass: FinanceAccountClass.ASSET, normalBalance: FinanceNormalBalance.DEBIT, cashFlowClass: FinanceCashFlowClass.OPERATING, parentCode: "1100", isPostingAccount: true, allowManualPosting: false, roleKey: FINANCE_ACCOUNT_ROLES.BANK },
  { code: "1130", name: "QR Clearing", accountClass: FinanceAccountClass.ASSET, normalBalance: FinanceNormalBalance.DEBIT, cashFlowClass: FinanceCashFlowClass.OPERATING, parentCode: "1100", isPostingAccount: true, allowManualPosting: false, roleKey: FINANCE_ACCOUNT_ROLES.QR_CLEARING },
  { code: "1135", name: "Digital Payment Clearing", accountClass: FinanceAccountClass.ASSET, normalBalance: FinanceNormalBalance.DEBIT, cashFlowClass: FinanceCashFlowClass.OPERATING, parentCode: "1100", isPostingAccount: true, allowManualPosting: false, roleKey: FINANCE_ACCOUNT_ROLES.DIGITAL_PAYMENT_CLEARING },
  { code: "1140", name: "Card Clearing", accountClass: FinanceAccountClass.ASSET, normalBalance: FinanceNormalBalance.DEBIT, cashFlowClass: FinanceCashFlowClass.OPERATING, parentCode: "1100", isPostingAccount: true, allowManualPosting: false, roleKey: FINANCE_ACCOUNT_ROLES.CARD_CLEARING },
  { code: "1145", name: "Cheques in Hand", accountClass: FinanceAccountClass.ASSET, normalBalance: FinanceNormalBalance.DEBIT, cashFlowClass: FinanceCashFlowClass.OPERATING, parentCode: "1100", isPostingAccount: true, allowManualPosting: false, roleKey: FINANCE_ACCOUNT_ROLES.CHEQUE_CLEARING },
  { code: "1150", name: "POS Receivable Clearing", accountClass: FinanceAccountClass.ASSET, normalBalance: FinanceNormalBalance.DEBIT, cashFlowClass: FinanceCashFlowClass.OPERATING, parentCode: "1100", isPostingAccount: true, allowManualPosting: false, roleKey: FINANCE_ACCOUNT_ROLES.POS_RECEIVABLE_CLEARING },
  { code: "1160", name: "Accounts Receivable", accountClass: FinanceAccountClass.ASSET, normalBalance: FinanceNormalBalance.DEBIT, cashFlowClass: FinanceCashFlowClass.OPERATING, parentCode: "1100", isPostingAccount: true, allowManualPosting: false, roleKey: FINANCE_ACCOUNT_ROLES.ACCOUNTS_RECEIVABLE_CONTROL },
  { code: "1170", name: "Inventory", accountClass: FinanceAccountClass.ASSET, normalBalance: FinanceNormalBalance.DEBIT, cashFlowClass: FinanceCashFlowClass.OPERATING, parentCode: "1100", isPostingAccount: true, allowManualPosting: false, roleKey: FINANCE_ACCOUNT_ROLES.INVENTORY },
  { code: "1180", name: "Input VAT Recoverable", accountClass: FinanceAccountClass.ASSET, normalBalance: FinanceNormalBalance.DEBIT, cashFlowClass: FinanceCashFlowClass.OPERATING, parentCode: "1100", isPostingAccount: true, allowManualPosting: false, roleKey: FINANCE_ACCOUNT_ROLES.INPUT_VAT_RECOVERABLE },
  { code: "1190", name: "Supplier Advances", accountClass: FinanceAccountClass.ASSET, normalBalance: FinanceNormalBalance.DEBIT, cashFlowClass: FinanceCashFlowClass.OPERATING, parentCode: "1100", isPostingAccount: true, allowManualPosting: false, roleKey: FINANCE_ACCOUNT_ROLES.SUPPLIER_ADVANCES },
  { code: "1195", name: "Supplier Return Clearing", accountClass: FinanceAccountClass.ASSET, normalBalance: FinanceNormalBalance.DEBIT, cashFlowClass: FinanceCashFlowClass.OPERATING, parentCode: "1100", isPostingAccount: true, allowManualPosting: false, roleKey: FINANCE_ACCOUNT_ROLES.SUPPLIER_RETURN_CLEARING },
  { code: "1200", name: "Fixed Assets", accountClass: FinanceAccountClass.ASSET, normalBalance: FinanceNormalBalance.DEBIT, parentCode: "1000", isPostingAccount: false, allowManualPosting: false },
  { code: "1210", name: "Hospitality Fixed Assets", accountClass: FinanceAccountClass.ASSET, normalBalance: FinanceNormalBalance.DEBIT, cashFlowClass: FinanceCashFlowClass.INVESTING, parentCode: "1200", isPostingAccount: true, allowManualPosting: false, roleKey: FINANCE_ACCOUNT_ROLES.FIXED_ASSETS },
  { code: "1220", name: "Accumulated Depreciation", accountClass: FinanceAccountClass.ASSET, normalBalance: FinanceNormalBalance.CREDIT, cashFlowClass: FinanceCashFlowClass.NON_CASH, parentCode: "1200", isPostingAccount: true, allowManualPosting: false, roleKey: FINANCE_ACCOUNT_ROLES.ACCUMULATED_DEPRECIATION },

  { code: "2000", name: "Liabilities", accountClass: FinanceAccountClass.LIABILITY, normalBalance: FinanceNormalBalance.CREDIT, isPostingAccount: false, allowManualPosting: false },
  { code: "2100", name: "Current Liabilities", accountClass: FinanceAccountClass.LIABILITY, normalBalance: FinanceNormalBalance.CREDIT, parentCode: "2000", isPostingAccount: false, allowManualPosting: false },
  { code: "2110", name: "Accounts Payable", accountClass: FinanceAccountClass.LIABILITY, normalBalance: FinanceNormalBalance.CREDIT, cashFlowClass: FinanceCashFlowClass.OPERATING, parentCode: "2100", isPostingAccount: true, allowManualPosting: false, roleKey: FINANCE_ACCOUNT_ROLES.ACCOUNTS_PAYABLE_CONTROL },
  { code: "2120", name: "Output VAT Payable", accountClass: FinanceAccountClass.LIABILITY, normalBalance: FinanceNormalBalance.CREDIT, cashFlowClass: FinanceCashFlowClass.OPERATING, parentCode: "2100", isPostingAccount: true, allowManualPosting: false, roleKey: FINANCE_ACCOUNT_ROLES.OUTPUT_VAT_PAYABLE },
  { code: "2130", name: "Customer Advances", accountClass: FinanceAccountClass.LIABILITY, normalBalance: FinanceNormalBalance.CREDIT, cashFlowClass: FinanceCashFlowClass.OPERATING, parentCode: "2100", isPostingAccount: true, allowManualPosting: false, roleKey: FINANCE_ACCOUNT_ROLES.CUSTOMER_ADVANCES },

  { code: "2140", name: "Goods Received Not Invoiced", accountClass: FinanceAccountClass.LIABILITY, normalBalance: FinanceNormalBalance.CREDIT, cashFlowClass: FinanceCashFlowClass.OPERATING, parentCode: "2100", isPostingAccount: true, allowManualPosting: false, roleKey: FINANCE_ACCOUNT_ROLES.GRNI },
  { code: "2150", name: "Salary & Wages Payable", accountClass: FinanceAccountClass.LIABILITY, normalBalance: FinanceNormalBalance.CREDIT, cashFlowClass: FinanceCashFlowClass.OPERATING, parentCode: "2100", isPostingAccount: true, allowManualPosting: false, roleKey: FINANCE_ACCOUNT_ROLES.SALARY_PAYABLE },
  { code: "2160", name: "Payroll Withholdings Payable", accountClass: FinanceAccountClass.LIABILITY, normalBalance: FinanceNormalBalance.CREDIT, cashFlowClass: FinanceCashFlowClass.OPERATING, parentCode: "2100", isPostingAccount: true, allowManualPosting: false, roleKey: FINANCE_ACCOUNT_ROLES.PAYROLL_WITHHOLDINGS_PAYABLE },
  { code: "2161", name: "Employee Income Tax Payable", accountClass: FinanceAccountClass.LIABILITY, normalBalance: FinanceNormalBalance.CREDIT, cashFlowClass: FinanceCashFlowClass.OPERATING, parentCode: "2100", isPostingAccount: true, allowManualPosting: false, roleKey: FINANCE_ACCOUNT_ROLES.PAYROLL_INCOME_TAX_PAYABLE },
  { code: "2162", name: "SSF Payable", accountClass: FinanceAccountClass.LIABILITY, normalBalance: FinanceNormalBalance.CREDIT, cashFlowClass: FinanceCashFlowClass.OPERATING, parentCode: "2100", isPostingAccount: true, allowManualPosting: false, roleKey: FINANCE_ACCOUNT_ROLES.PAYROLL_SSF_PAYABLE },
  { code: "2163", name: "CIT / Retirement Fund Payable", accountClass: FinanceAccountClass.LIABILITY, normalBalance: FinanceNormalBalance.CREDIT, cashFlowClass: FinanceCashFlowClass.OPERATING, parentCode: "2100", isPostingAccount: true, allowManualPosting: false, roleKey: FINANCE_ACCOUNT_ROLES.PAYROLL_CIT_PAYABLE },
  { code: "2164", name: "Other Payroll Deductions Payable", accountClass: FinanceAccountClass.LIABILITY, normalBalance: FinanceNormalBalance.CREDIT, cashFlowClass: FinanceCashFlowClass.OPERATING, parentCode: "2100", isPostingAccount: true, allowManualPosting: false, roleKey: FINANCE_ACCOUNT_ROLES.PAYROLL_OTHER_DEDUCTIONS_PAYABLE },
  { code: "2165", name: "Other Employer Contributions Payable", accountClass: FinanceAccountClass.LIABILITY, normalBalance: FinanceNormalBalance.CREDIT, cashFlowClass: FinanceCashFlowClass.OPERATING, parentCode: "2100", isPostingAccount: true, allowManualPosting: false, roleKey: FINANCE_ACCOUNT_ROLES.PAYROLL_OTHER_CONTRIBUTIONS_PAYABLE },

  { code: "3000", name: "Equity", accountClass: FinanceAccountClass.EQUITY, normalBalance: FinanceNormalBalance.CREDIT, isPostingAccount: false, allowManualPosting: false },
  { code: "3100", name: "Owner Equity", accountClass: FinanceAccountClass.EQUITY, normalBalance: FinanceNormalBalance.CREDIT, cashFlowClass: FinanceCashFlowClass.FINANCING, parentCode: "3000", isPostingAccount: true, allowManualPosting: false, roleKey: FINANCE_ACCOUNT_ROLES.OWNER_EQUITY },
  { code: "3200", name: "Retained Earnings", accountClass: FinanceAccountClass.EQUITY, normalBalance: FinanceNormalBalance.CREDIT, cashFlowClass: FinanceCashFlowClass.NON_CASH, parentCode: "3000", isPostingAccount: true, allowManualPosting: false, roleKey: FINANCE_ACCOUNT_ROLES.RETAINED_EARNINGS },
  { code: "3300", name: "Opening Balance Clearing", accountClass: FinanceAccountClass.EQUITY, normalBalance: FinanceNormalBalance.CREDIT, cashFlowClass: FinanceCashFlowClass.NON_CASH, parentCode: "3000", isPostingAccount: true, allowManualPosting: false, roleKey: FINANCE_ACCOUNT_ROLES.OPENING_BALANCE_CLEARING },

  { code: "4000", name: "Revenue", accountClass: FinanceAccountClass.REVENUE, normalBalance: FinanceNormalBalance.CREDIT, isPostingAccount: false, allowManualPosting: false },
  { code: "4100", name: "Food Sales", accountClass: FinanceAccountClass.REVENUE, normalBalance: FinanceNormalBalance.CREDIT, cashFlowClass: FinanceCashFlowClass.OPERATING, parentCode: "4000", isPostingAccount: true, allowManualPosting: false, roleKey: FINANCE_ACCOUNT_ROLES.FOOD_SALES },
  { code: "4200", name: "Beverage Sales", accountClass: FinanceAccountClass.REVENUE, normalBalance: FinanceNormalBalance.CREDIT, cashFlowClass: FinanceCashFlowClass.OPERATING, parentCode: "4000", isPostingAccount: true, allowManualPosting: false, roleKey: FINANCE_ACCOUNT_ROLES.BEVERAGE_SALES },
  { code: "4300", name: "Other Sales", accountClass: FinanceAccountClass.REVENUE, normalBalance: FinanceNormalBalance.CREDIT, cashFlowClass: FinanceCashFlowClass.OPERATING, parentCode: "4000", isPostingAccount: true, allowManualPosting: false, roleKey: FINANCE_ACCOUNT_ROLES.OTHER_SALES },
  { code: "4310", name: "Bank Interest Income", accountClass: FinanceAccountClass.REVENUE, normalBalance: FinanceNormalBalance.CREDIT, cashFlowClass: FinanceCashFlowClass.OPERATING, parentCode: "4000", isPostingAccount: true, allowManualPosting: false, roleKey: FINANCE_ACCOUNT_ROLES.INTEREST_INCOME },
  { code: "4400", name: "Non-Taxable Sales", accountClass: FinanceAccountClass.REVENUE, normalBalance: FinanceNormalBalance.CREDIT, cashFlowClass: FinanceCashFlowClass.OPERATING, parentCode: "4000", isPostingAccount: true, allowManualPosting: false, roleKey: FINANCE_ACCOUNT_ROLES.NON_TAXABLE_SALES },
  { code: "4900", name: "Sales Discounts", accountClass: FinanceAccountClass.REVENUE, normalBalance: FinanceNormalBalance.DEBIT, cashFlowClass: FinanceCashFlowClass.OPERATING, parentCode: "4000", isPostingAccount: true, allowManualPosting: false, roleKey: FINANCE_ACCOUNT_ROLES.SALES_DISCOUNTS },
  { code: "4910", name: "Sales Returns", accountClass: FinanceAccountClass.REVENUE, normalBalance: FinanceNormalBalance.DEBIT, cashFlowClass: FinanceCashFlowClass.OPERATING, parentCode: "4000", isPostingAccount: true, allowManualPosting: false, roleKey: FINANCE_ACCOUNT_ROLES.SALES_RETURNS },

  { code: "5000", name: "Cost of Sales", accountClass: FinanceAccountClass.EXPENSE, normalBalance: FinanceNormalBalance.DEBIT, isPostingAccount: false, allowManualPosting: false },
  { code: "5100", name: "Food Cost of Sales", accountClass: FinanceAccountClass.EXPENSE, normalBalance: FinanceNormalBalance.DEBIT, cashFlowClass: FinanceCashFlowClass.OPERATING, parentCode: "5000", isPostingAccount: true, allowManualPosting: false, roleKey: FINANCE_ACCOUNT_ROLES.FOOD_COGS },
  { code: "5200", name: "Beverage Cost of Sales", accountClass: FinanceAccountClass.EXPENSE, normalBalance: FinanceNormalBalance.DEBIT, cashFlowClass: FinanceCashFlowClass.OPERATING, parentCode: "5000", isPostingAccount: true, allowManualPosting: false, roleKey: FINANCE_ACCOUNT_ROLES.BEVERAGE_COGS },
  { code: "5300", name: "Other Cost of Sales", accountClass: FinanceAccountClass.EXPENSE, normalBalance: FinanceNormalBalance.DEBIT, cashFlowClass: FinanceCashFlowClass.OPERATING, parentCode: "5000", isPostingAccount: true, allowManualPosting: false, roleKey: FINANCE_ACCOUNT_ROLES.OTHER_COGS },

  { code: "6000", name: "Operating Expenses", accountClass: FinanceAccountClass.EXPENSE, normalBalance: FinanceNormalBalance.DEBIT, isPostingAccount: false, allowManualPosting: false },
  { code: "6100", name: "Payroll Expense", accountClass: FinanceAccountClass.EXPENSE, normalBalance: FinanceNormalBalance.DEBIT, cashFlowClass: FinanceCashFlowClass.OPERATING, parentCode: "6000", isPostingAccount: true, allowManualPosting: true, roleKey: FINANCE_ACCOUNT_ROLES.PAYROLL_EXPENSE },
  { code: "6110", name: "Employer Payroll Contributions Expense", accountClass: FinanceAccountClass.EXPENSE, normalBalance: FinanceNormalBalance.DEBIT, cashFlowClass: FinanceCashFlowClass.OPERATING, parentCode: "6000", isPostingAccount: true, allowManualPosting: false, roleKey: FINANCE_ACCOUNT_ROLES.PAYROLL_EMPLOYER_CONTRIBUTION_EXPENSE },
  { code: "6200", name: "Rent Expense", accountClass: FinanceAccountClass.EXPENSE, normalBalance: FinanceNormalBalance.DEBIT, cashFlowClass: FinanceCashFlowClass.OPERATING, parentCode: "6000", isPostingAccount: true, allowManualPosting: true, roleKey: FINANCE_ACCOUNT_ROLES.RENT_EXPENSE },
  { code: "6300", name: "Utilities Expense", accountClass: FinanceAccountClass.EXPENSE, normalBalance: FinanceNormalBalance.DEBIT, cashFlowClass: FinanceCashFlowClass.OPERATING, parentCode: "6000", isPostingAccount: true, allowManualPosting: true, roleKey: FINANCE_ACCOUNT_ROLES.UTILITIES_EXPENSE },
  { code: "6400", name: "Repairs & Maintenance", accountClass: FinanceAccountClass.EXPENSE, normalBalance: FinanceNormalBalance.DEBIT, cashFlowClass: FinanceCashFlowClass.OPERATING, parentCode: "6000", isPostingAccount: true, allowManualPosting: true, roleKey: FINANCE_ACCOUNT_ROLES.REPAIRS_EXPENSE },
  { code: "6450", name: "General Operating Expense", accountClass: FinanceAccountClass.EXPENSE, normalBalance: FinanceNormalBalance.DEBIT, cashFlowClass: FinanceCashFlowClass.OPERATING, parentCode: "6000", isPostingAccount: true, allowManualPosting: true, roleKey: FINANCE_ACCOUNT_ROLES.GENERAL_OPERATING_EXPENSE },
  { code: "6460", name: "Bank Charges Expense", accountClass: FinanceAccountClass.EXPENSE, normalBalance: FinanceNormalBalance.DEBIT, cashFlowClass: FinanceCashFlowClass.OPERATING, parentCode: "6000", isPostingAccount: true, allowManualPosting: false, roleKey: FINANCE_ACCOUNT_ROLES.BANK_CHARGES_EXPENSE },
  { code: "6470", name: "Inventory Adjustment & Wastage", accountClass: FinanceAccountClass.EXPENSE, normalBalance: FinanceNormalBalance.DEBIT, cashFlowClass: FinanceCashFlowClass.OPERATING, parentCode: "6000", isPostingAccount: true, allowManualPosting: false, roleKey: FINANCE_ACCOUNT_ROLES.INVENTORY_ADJUSTMENT_EXPENSE },
  { code: "6480", name: "Purchase Price Variance", accountClass: FinanceAccountClass.EXPENSE, normalBalance: FinanceNormalBalance.DEBIT, cashFlowClass: FinanceCashFlowClass.OPERATING, parentCode: "6000", isPostingAccount: true, allowManualPosting: false, roleKey: FINANCE_ACCOUNT_ROLES.PURCHASE_PRICE_VARIANCE },
  { code: "6500", name: "Professional Fees", accountClass: FinanceAccountClass.EXPENSE, normalBalance: FinanceNormalBalance.DEBIT, cashFlowClass: FinanceCashFlowClass.OPERATING, parentCode: "6000", isPostingAccount: true, allowManualPosting: true, roleKey: FINANCE_ACCOUNT_ROLES.PROFESSIONAL_FEES_EXPENSE },
  { code: "6550", name: "Bad Debt Expense", accountClass: FinanceAccountClass.EXPENSE, normalBalance: FinanceNormalBalance.DEBIT, cashFlowClass: FinanceCashFlowClass.NON_CASH, parentCode: "6000", isPostingAccount: true, allowManualPosting: false, roleKey: FINANCE_ACCOUNT_ROLES.BAD_DEBT_EXPENSE },
  { code: "6600", name: "Depreciation Expense", accountClass: FinanceAccountClass.EXPENSE, normalBalance: FinanceNormalBalance.DEBIT, cashFlowClass: FinanceCashFlowClass.NON_CASH, parentCode: "6000", isPostingAccount: true, allowManualPosting: false, roleKey: FINANCE_ACCOUNT_ROLES.DEPRECIATION_EXPENSE },

  { code: "7000", name: "Other Income", accountClass: FinanceAccountClass.REVENUE, normalBalance: FinanceNormalBalance.CREDIT, isPostingAccount: false, allowManualPosting: false },
  { code: "7100", name: "Gain on Asset Disposal", accountClass: FinanceAccountClass.REVENUE, normalBalance: FinanceNormalBalance.CREDIT, cashFlowClass: FinanceCashFlowClass.INVESTING, parentCode: "7000", isPostingAccount: true, allowManualPosting: false, roleKey: FINANCE_ACCOUNT_ROLES.GAIN_ON_ASSET_DISPOSAL },
  { code: "8000", name: "Other Expenses", accountClass: FinanceAccountClass.EXPENSE, normalBalance: FinanceNormalBalance.DEBIT, isPostingAccount: false, allowManualPosting: false },
  { code: "8100", name: "Loss on Asset Disposal", accountClass: FinanceAccountClass.EXPENSE, normalBalance: FinanceNormalBalance.DEBIT, cashFlowClass: FinanceCashFlowClass.INVESTING, parentCode: "8000", isPostingAccount: true, allowManualPosting: false, roleKey: FINANCE_ACCOUNT_ROLES.LOSS_ON_ASSET_DISPOSAL },
] as const;
