"use client";

import { apiRequest } from "../../services/api";
import {
  Archive,
  AlertTriangle,
  Printer,
  Ban,
  Banknote,
  Check,
  Clock3,
  Download,
  FileText,
  History,
  Lock,
  MessageCircle,
  Pencil,
  Plus,
  RotateCcw,
  Search,
  ShieldCheck,
  Sparkles,
  Unlock,
  UserRound,
  WalletCards,
  Trash2,
  ChevronDown,
  X,
} from "lucide-react";
import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";


type BackendLedgerAccountStatus = "Active" | "Blocked" | "Archived";
type BackendPaymentMethod = "Cash" | "QR" | "Card";

type BackendLedgerEntry = {
  id: string;
  accountId: string;
  createdAt?: string;
  date?: string;
  dueDate?: string | null;
  sourceReference?: string | null;
  invoiceNumber?: string | null;
  reference?: string | null;
  kind: string;
  description: string;
  direction?: "Debit" | "Credit";
  debitAmount?: string | number;
  creditAmount?: string | number;
  debit?: string | number;
  credit?: string | number;
  balanceAfter?: string | number;
  paymentMethod?: BackendPaymentMethod | null;
  handledByName?: string | null;
  createdByName?: string | null;
  note?: string | null;
  allocations?: Array<{
    id: string;
    paymentEntryId?: string;
    targetEntryId: string;
    targetReference?: string;
    appliedAmount?: string | number;
    amount?: string | number;
  }>;
  isVoided?: boolean;
  voidReason?: string | null;
  voidedById?: string | null;
  voidedByName?: string | null;
  voidedAt?: string | null;
  invoiceId?: string | null;
  taxInvoiceId?: string | null;
};

type BackendLedgerAccount = {
  id: string;
  type: LedgerType;
  status?: BackendLedgerAccountStatus;
  code?: string;
  name: string;
  phone?: string | null;
  email?: string | null;
  panOrVat?: string | null;
  address?: string | null;
  contactPerson?: string | null;
  creditLimit?: string | number;
  openingBalance?: string | number;
  currentBalance?: string | number;
  notes?: string | null;
  note?: string | null;
  nextFollowUpDate?: string | null;
  lastContactedAt?: string | null;
  reminderCount?: number;
  blockedReason?: string | null;
  archivedAt?: string | null;
  archivedReason?: string | null;
  createdAt?: string;
  updatedAt?: string;
  isCreditBlocked?: boolean;
  isActive?: boolean;
  isArchived?: boolean;
  entries?: BackendLedgerEntry[];
};

type BackendLedgerAccountsResponse = {
  accounts: BackendLedgerAccount[];
};

type BackendLedgerLogsResponse = {
  logs: BackendLedgerEntry[];
};

const api = {
  async ledgerAccounts(): Promise<BackendLedgerAccountsResponse> {
    const [accountResponse, logsResponse] = await Promise.all([
      apiRequest<BackendLedgerAccountsResponse>("/ledger/accounts", { method: "GET" }),
      apiRequest<BackendLedgerLogsResponse>("/ledger/logs?take=500", { method: "GET" }),
    ]);

    const logs = logsResponse.logs ?? [];

    return {
      accounts: (accountResponse.accounts ?? []).map((account) => {
        const accountEntries = logs.filter((entry) => entry.accountId === account.id);
        return {
          ...account,
          entries: accountEntries,
          isCreditBlocked: account.status === "Blocked",
          isArchived: account.status === "Archived",
          isActive: account.status !== "Archived",
        };
      }),
    };
  },

  async createLedgerAccount(input: {
    name: string;
    type: LedgerType;
    phone?: string;
    email?: string;
    address?: string;
    creditLimit?: number | string;
  }) {
    return apiRequest<BackendLedgerAccount>("/ledger/accounts", {
      method: "POST",
      body: JSON.stringify({
        type: input.type,
        name: input.name,
        phone: input.phone,
        email: input.email,
        address: input.address,
        creditLimit: input.creditLimit ?? 0,
        openingBalance: 0,
      }),
    });
  },

  async updateLedgerAccount(
    id: string,
    input: Partial<BackendLedgerAccount> & { isCreditBlocked?: boolean; isActive?: boolean },
  ) {
    if (input.isCreditBlocked === true) {
      return apiRequest<BackendLedgerAccount>(`/ledger/accounts/${id}/block`, {
        method: "PATCH",
        body: JSON.stringify({ reason: input.blockedReason || "Blocked from Ledger page" }),
      });
    }

    if (input.isCreditBlocked === false && input.blockedReason !== undefined) {
      return apiRequest<BackendLedgerAccount>(`/ledger/accounts/${id}/unblock`, {
        method: "PATCH",
      });
    }

    return apiRequest<BackendLedgerAccount>(`/ledger/accounts/${id}`, {
      method: "PATCH",
      body: JSON.stringify({
        name: input.name,
        phone: input.phone,
        email: input.email,
        address: input.address,
        creditLimit: input.creditLimit,
        notes: input.notes ?? input.note,
      }),
    });
  },

  async collectLedgerPayment(input: {
    accountId: string;
    amount: number | string;
    method: BackendPaymentMethod;
    provider?: string;
    referenceNumber?: string;
    bankName?: string;
    note?: string;
    allocations?: unknown[];
  }) {
    const accounts = await api.ledgerAccounts();
    const account = accounts.accounts.find((item) => item.id === input.accountId);
    const body = {
      accountId: input.accountId,
      amount: input.amount,
      method: input.method,
      provider: input.provider,
      referenceNumber: input.referenceNumber,
      bankName: input.bankName,
      note: input.note,
    };

    if (account?.type === "Supplier") {
      return apiRequest(`/ledger/supplier-payment`, {
        method: "POST",
        body: JSON.stringify(body),
      });
    }

    return apiRequest(`/ledger/collect-payment`, {
      method: "POST",
      body: JSON.stringify(body),
    });
  },

  async manualLedgerAdjustment(input: {
    accountId: string;
    direction: "Debit" | "Credit";
    amount: number | string;
    description: string;
    note?: string;
    dueDate?: string;
  }) {
    return apiRequest(`/ledger/manual-adjustment`, {
      method: "POST",
      body: JSON.stringify(input),
    });
  },

  async archiveLedgerAccount(id: string, reason?: string) {
    return apiRequest<BackendLedgerAccount>(`/ledger/accounts/${id}/archive`, {
      method: "PATCH",
      body: JSON.stringify({ reason }),
    });
  },

  async restoreLedgerAccount(id: string) {
    return apiRequest<BackendLedgerAccount>(`/ledger/accounts/${id}/restore`, {
      method: "PATCH",
    });
  },

  async voidLedgerEntry(id: string, reason: string) {
    return apiRequest(`/ledger/entries/${id}/void`, {
      method: "POST",
      body: JSON.stringify({ reason }),
    });
  },

  async updateLedgerFollowUp(id: string, note?: string) {
    const next = new Date();
    next.setDate(next.getDate() + 7);
    return apiRequest<BackendLedgerAccount>(`/ledger/accounts/${id}/follow-up`, {
      method: "PATCH",
      body: JSON.stringify({
        contactedAt: new Date().toISOString(),
        nextFollowUpDate: next.toISOString(),
        incrementReminder: false,
        note: note || "Follow-up marked done from Ledger page.",
      }),
    });
  },

  async invoiceRegisterDetail(_invoiceId?: string): Promise<never> {
    throw new Error("Invoice detail hydration is not enabled for Ledger Phase 2B yet.");
  },
};

function BodyPortal({ children }: { children: ReactNode }) {
  return <>{children}</>;
}

function HydrationSafeInput(props: any) {
  return <input {...props} />;
}

type LedgerType = "Customer" | "Staff" | "Supplier" | "Owner" | "Other";
type LedgerStatus = "Clear" | "Due" | "Overdue" | "Blocked" | "Archived" | "Inactive";
type RiskLevel = "Low" | "Medium" | "High" | "Critical";
type PaymentMethod = "Cash" | "QR" | "Card";
type LedgerSettlementFlow = "CustomerPayment" | "StaffRepayment" | "SupplierPayment";
type QuickFilter = "all" | "outstanding" | "todayCollection" | "overdue" | "blocked";
type StatementPrintSize = "Thermal" | "A4";
type StatementPrintDetail = "Summary" | "Detailed";

type StatementPrintOptions = {
  accountId: string;
  size: StatementPrintSize;
  detail: StatementPrintDetail;
};
type EntryKind =
  | "POS Credit Bill"
  | "Supplier Purchase"
  | "Payment"
  | "Manual Adjustment"
  | "Opening Balance"
  | "Correction";

type SortMode =
  | "Highest Due"
  | "Lowest Due"
  | "Name A-Z"
  | "Risk High-Low"
  | "Due Date";

type LedgerAccount = {
  id: string;
  name: string;
  type: LedgerType;
  phone: string;
  email?: string;
  address?: string;
  creditLimit: number;
  isCreditBlocked: boolean;
  isActive: boolean;
  isArchived?: boolean;
  archivedAt?: string;
  archivedReason?: string;
  blockedReason?: string;
  nextFollowUpDate?: string;
  lastContactedAt?: string;
  reminderCount: number;
  note?: string;
  createdAt: string;
};
type LedgerBillItem = {
  id: string;
  name: string;
  qty: number;
  rate: number;
  amount: number;
  category?: string;
  kotNumber?: string;
};

type CbmsStatus = "Pending" | "Synced" | "Failed" | "Exempt";

type LedgerBillDetails = {
  invoiceNumber: string;
  fiscalYear: string;
  branchId: string;
  terminalId: string;
  invoiceType: "Tax Invoice" | "Credit Note" | "Debit Note" | "Void Note";
  cbmsStatus: CbmsStatus;
  cbmsSyncedAt?: string;
  cbmsResponseCode?: string;
  cbmsErrorMessage?: string;
  retryCount: number;
  lastRetryAt?: string;

  billNumber: string;
  orderNumber: string;
  kotNumbers: string[];
  tableName?: string;
  openedAt: string;
  closedAt: string;
  cashier: string;
  server?: string;
  items: LedgerBillItem[];
  grossTotal: number;
  taxableSubtotal: number;
  discountAmount: number;
  vatIncluded: number;
  grandTotal: number;
  paidAmount: number;
  creditAmount: number;
  paymentMode: "Cash" | "QR" | "Card" | "Credit" | "Mixed";
  reprintCount: number;
  lastPrintedAt?: string;
};
type BackendInvoiceDetail = {
  id: string;
  businessId?: string;
  branchId?: string;
  terminalId?: string;
  fiscalYearId?: string;
  invoiceNumber: string;
  invoiceDate?: string;
  invoiceType: "TaxInvoice" | "CreditNote" | "DebitNote" | "VoidNote" | string;
  status?: string;
  paymentStatus?: string;
  paymentMode?: "Cash" | "QR" | "Card" | "Credit" | "Mixed" | string;

  orderId?: string;
  orderNumber?: string;
  tableId?: string | null;
  tableName?: string | null;

  customer?: {
    id: string | null;
    name: string | null;
    phone: string | null;
    panVat: string | null;
  };

  table?: {
    id: string | null;
    name: string | null;
  };

  totals?: {
    grossTotal: string | number;
    discountAmount: string | number;
    taxableSubtotal: string | number;
    vatRate: string | number;
    vatAmount: string | number;
    grandTotal: string | number;
  };

  payment?: {
    paymentMode: string;
    paymentStatus: string;
    paidAmount: string | number;
    creditAmount: string | number;
    creditClearedAmount?: string | number;
    creditRemainingAmount?: string | number;
    settlementBadge?: string;
  };

  cbms?: {
    status: "Pending" | "Synced" | "Failed" | "Retrying" | "Exempt" | string;
    syncedAt: string | null;
    responseCode: string | null;
    errorMessage: string | null;
    retryCount: number;
  };

  print?: {
    printCount: string | number;
    lastPrintedAt: string | null;
  };

  customerId?: string | null;
  customerName?: string | null;
  customerPhone?: string | null;

  grossTotal?: string | number;
  discountAmount?: string | number;
  taxableSubtotal?: string | number;
  vatRate?: string | number;
  vatAmount?: string | number;
  grandTotal?: string | number;
  paidAmount?: string | number;
  creditAmount?: string | number;

  cashierId?: string;
  cashierName?: string;
  serverId?: string | null;
  serverName?: string | null;
  finalizedAt?: string;

  printCount?: string | number;
  lastPrintedAt?: string | null;

  cbmsStatus?: "Pending" | "Synced" | "Failed" | "Retrying" | "Exempt" | string;
  cbmsSyncedAt?: string | null;
  cbmsResponseCode?: string | null;
  cbmsErrorMessage?: string | null;
  cbmsRetryCount?: number;

  items: Array<{
    id: string;
    name: string;
    category: string | null;
    qty: string | number;
    rate: string | number;
    grossAmount?: string | number;
    discountAmount?: string | number;
    taxableAmount?: string | number;
    vatAmount?: string | number;
    netAmount?: string | number;
    amount?: string | number;
    kotNumber: string | null;
  }>;
};
type PaymentAllocation = {
  id: string;
  paymentEntryId: string;
  targetEntryId: string;
  targetReference: string;
  appliedAmount: number;
};

export type LedgerEntry = {
  id: string;
  accountId: string;
  date: string;
  dueDate?: string;
  reference: string;
  kind: EntryKind;
  description: string;
  debit: number;
  credit: number;
  paymentMethod?: PaymentMethod;
  handledBy: string;
  note?: string;
  billDetails?: LedgerBillDetails;
  allocations?: PaymentAllocation[];
  isVoided?: boolean;
  voidReason?: string;
  voidedBy?: string;
  voidedAt?: string;
};

export type LedgerLog = {
  id: string;
  action: string;
  accountName: string;
  message: string;
  performedBy: string;
  time: string;
};

type AccountForm = {
  id?: string;
  name: string;
  type: LedgerType;
  phone: string;
  email: string;
  address: string;
  creditLimit: string;
  isActive: boolean;
  note: string;
};

type PaymentForm = {
  accountId: string;
  amount: string;
  method: PaymentMethod;
  reference: string;
  note: string;
  flow?: LedgerSettlementFlow;
};

type AdjustmentForm = {
  accountId: string;
  kind: "Manual Adjustment" | "Opening Balance" | "Correction";
  amount: string;
  mode: "Debit" | "Credit";
  dueDate: string;
  reference: string;
  reason: string;
};

type ConfirmAction = {
  title: string;
  message: string;
  tone?: "blue" | "green" | "amber" | "red";
  confirmLabel?: string;
  details?: Array<{
    label: string;
    value: string;
    tone?: "normal" | "success" | "warning" | "danger";
  }>;
  onConfirm: () => void;
} | null;

type EnrichedLedgerAccount = LedgerAccount & {
  totalDebit: number;
  totalCredit: number;
  balanceDue: number;
  lastTransaction?: string;
  status: LedgerStatus;
  risk: RiskLevel;
  dueDate?: string;
  remainingCredit: number;
  creditUsedPercent: number;
};

type AccountFormValidation = {
  isValid: boolean;
  errors: string[];
};

const DEMO_TODAY = "2026-05-08";
const DEMO_TIME = "May 08, 2026, 08:00 PM";

const paymentMethods: PaymentMethod[] = ["Cash", "QR", "Card"];

const ledgerTypes: Array<"All" | LedgerType> = [
  "All",
  "Customer",
  "Staff",
  "Supplier",
  "Owner",
  "Other",
];

const ledgerStatuses: Array<"All" | LedgerStatus> = [
  "All",
  "Clear",
  "Due",
  "Overdue",
  "Blocked",
  "Archived",
  "Inactive",
];

const sortModes: SortMode[] = [
  "Highest Due",
  "Lowest Due",
  "Name A-Z",
  "Risk High-Low",
  "Due Date",
];

function dateOffset(days: number) {
  const base = new Date(`${DEMO_TODAY}T00:00:00`);
  base.setDate(base.getDate() + days);
  return base.toISOString().slice(0, 10);
}

function formatMoney(value: number) {
  return `Rs. ${value.toLocaleString("en-NP", { maximumFractionDigits: 0 })}`;
}

function formatDate(value?: string) {
  if (!value) return "Not set";
  return new Date(`${value}T00:00:00`).toLocaleDateString([], {
    month: "short",
    day: "2-digit",
    year: "numeric",
  });
}
function formatDateTime(value?: string) {
  if (!value) return "Not set";

  return new Date(value).toLocaleString([], {
    month: "short",
    day: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function escapeHtml(value: unknown) {
  return String(value ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#039;");
}
function digitsOnly(value: string, maxLength?: number) {
  const cleaned = value.replace(/\D/g, "");
  return typeof maxLength === "number" ? cleaned.slice(0, maxLength) : cleaned;
}

function numericText(value: string, allowDecimal = false) {
  const safe = value.replace(allowDecimal ? /[^0-9.]/g : /[^0-9]/g, "");
  if (!allowDecimal) return safe;

  const parts = safe.split(".");
  if (parts.length <= 1) return safe;
  return `${parts[0]}.${parts.slice(1).join("")}`;
}

function toNumber(value: string) {
  const parsed = Number(value);
  if (Number.isNaN(parsed)) return 0;
  return Math.max(parsed, 0);
}

function toMoneyNumber(value: string | number | null | undefined) {
  const parsed = Number(value ?? 0);
  if (Number.isNaN(parsed)) return 0;
  return Math.max(parsed, 0);
}

function mapBackendEntryKind(kind: BackendLedgerEntry["kind"]): EntryKind {
  if (kind === "CreditSale" || kind === "PosCreditBill") return "POS Credit Bill";
  if (kind === "SupplierPurchase") return "Supplier Purchase";
  if (kind === "DueCollection" || kind === "SupplierPayment") return "Payment";
  if (kind === "ManualAdjustment") return "Manual Adjustment";
  if (kind === "OpeningBalance") return "Opening Balance";
  if (kind === "Refund" || kind === "Void") return "Correction";
  return "Correction";
}

function normalizeBackendDate(value?: string | null) {
  if (!value) return DEMO_TODAY;

  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return DEMO_TODAY;

  return date.toISOString().slice(0, 10);
}

function mapBackendLedgerEntry(entry: BackendLedgerEntry): LedgerEntry {
  const debit = entry.debitAmount ?? entry.debit ?? (entry.direction === "Debit" ? entry.balanceAfter : 0);
  const credit = entry.creditAmount ?? entry.credit ?? (entry.direction === "Credit" ? entry.balanceAfter : 0);

  return {
    id: entry.id,
    accountId: entry.accountId,
    date: normalizeBackendDate(entry.createdAt ?? entry.date ?? new Date().toISOString()),
    dueDate: entry.dueDate ? normalizeBackendDate(entry.dueDate) : undefined,
    reference: entry.sourceReference ?? entry.invoiceNumber ?? entry.reference ?? entry.id,
    kind: mapBackendEntryKind(entry.kind),
    description: entry.description,
    debit: toMoneyNumber(debit),
    credit: toMoneyNumber(credit),
    paymentMethod:
      entry.paymentMethod === "Cash" ||
      entry.paymentMethod === "QR" ||
      entry.paymentMethod === "Card"
        ? entry.paymentMethod
        : undefined,
    handledBy: entry.handledByName ?? entry.createdByName ?? "System",
    note: entry.note ?? undefined,
    allocations: entry.allocations?.map((allocation) => ({
      id: allocation.id,
      paymentEntryId: allocation.paymentEntryId ?? entry.id,
      targetEntryId: allocation.targetEntryId,
      targetReference: allocation.targetReference ?? "",
      appliedAmount: toMoneyNumber(allocation.appliedAmount ?? allocation.amount),
    })),
    isVoided: Boolean(entry.isVoided),
    voidReason: entry.voidReason ?? undefined,
    voidedBy: entry.voidedByName ?? entry.voidedById ?? undefined,
    voidedAt: entry.voidedAt ?? undefined,
  };
}
function safeNumber(value: unknown, fallback = 0) {
  const numberValue = Number(value);
  return Number.isFinite(numberValue) ? numberValue : fallback;
}

function safeText(value: unknown, fallback = "-") {
  if (typeof value === "string" && value.trim()) return value;
  return fallback;
}
function firstValidNumber(...values: unknown[]) {
  for (const value of values) {
    const numberValue = Number(value);
    if (Number.isFinite(numberValue) && numberValue > 0) {
      return numberValue;
    }
  }

  return 0;
}
type LedgerBillFallback = {
  invoiceNumber?: string | null;
  reference?: string | null;
  amount?: number;
  date?: string;
  handledBy?: string;
};
function mapInvoiceDetailToLedgerBillDetails(
  invoice: BackendInvoiceDetail,
  fallback: LedgerBillFallback = {},
): LedgerBillDetails {
  const kotNumbers = Array.from(
    new Set(
      invoice.items
        .map((item) => item.kotNumber)
        .filter((value): value is string => Boolean(value)),
    ),
  );

  const invoiceType =
    invoice.invoiceType === "CreditNote"
      ? "Credit Note"
      : invoice.invoiceType === "DebitNote"
        ? "Debit Note"
        : invoice.invoiceType === "VoidNote"
          ? "Void Note"
          : "Tax Invoice";

  const cbmsStatusRaw = invoice.cbms?.status ?? invoice.cbmsStatus ?? "Pending";
  const cbmsStatus =
    cbmsStatusRaw === "Retrying" ? "Pending" : cbmsStatusRaw;

  const printCount = safeNumber(
    invoice.print?.printCount ?? invoice.printCount,
    0,
  );
  const itemTotal = invoice.items.reduce((sum, item) => {
  return sum + safeNumber(item.netAmount ?? item.amount ?? item.grossAmount);
}, 0);

const grossTotal = firstValidNumber(
  invoice.totals?.grossTotal,
  invoice.grossTotal,
  itemTotal,
);

const taxableSubtotal = firstValidNumber(
  invoice.totals?.taxableSubtotal,
  invoice.taxableSubtotal,
  grossTotal > 0 ? grossTotal / 1.13 : 0,
);

const discountAmount = safeNumber(
  invoice.totals?.discountAmount ?? invoice.discountAmount,
);

const vatIncluded = firstValidNumber(
  invoice.totals?.vatAmount,
  invoice.vatAmount,
  grossTotal > 0 ? grossTotal - taxableSubtotal : 0,
);

const grandTotal = firstValidNumber(
  invoice.totals?.grandTotal,
  invoice.grandTotal,
  grossTotal,
);

const paidAmount = safeNumber(
  invoice.payment?.paidAmount ?? invoice.paidAmount,
);

const creditAmount = firstValidNumber(
  invoice.payment?.creditAmount,
  invoice.creditAmount,
  grandTotal - paidAmount,
);
const resolvedInvoiceNumber = safeText(
  invoice.invoiceNumber ?? fallback.invoiceNumber ?? fallback.reference,
);

const resolvedBillNumber = safeText(
  invoice.invoiceNumber ?? fallback.invoiceNumber ?? fallback.reference,
);

const resolvedGrandTotal = firstValidNumber(
  grandTotal,
  fallback.amount,
);

const resolvedGrossTotal = firstValidNumber(
  grossTotal,
  resolvedGrandTotal,
  fallback.amount,
);

const resolvedTaxableSubtotal = firstValidNumber(
  taxableSubtotal,
  resolvedGrossTotal > 0 ? resolvedGrossTotal / 1.13 : 0,
);

const resolvedVatIncluded = firstValidNumber(
  vatIncluded,
  resolvedGrossTotal > 0 ? resolvedGrossTotal - resolvedTaxableSubtotal : 0,
);

const resolvedCreditAmount = firstValidNumber(
  creditAmount,
  resolvedGrandTotal - paidAmount,
  fallback.amount,
);
  return {
    invoiceNumber: resolvedInvoiceNumber,
    fiscalYear: safeText(invoice.fiscalYearId, "-"),
    branchId: safeText(invoice.branchId, "-"),
    terminalId: safeText(invoice.terminalId, "-"),
    invoiceType,
    cbmsStatus:
      cbmsStatus === "Synced" ||
      cbmsStatus === "Failed" ||
      cbmsStatus === "Exempt" ||
      cbmsStatus === "Pending"
        ? cbmsStatus
        : "Pending",
    cbmsSyncedAt: invoice.cbms?.syncedAt ?? invoice.cbmsSyncedAt ?? undefined,
    cbmsResponseCode:
      invoice.cbms?.responseCode ?? invoice.cbmsResponseCode ?? undefined,
    cbmsErrorMessage:
      invoice.cbms?.errorMessage ?? invoice.cbmsErrorMessage ?? undefined,
    retryCount: safeNumber(invoice.cbms?.retryCount ?? invoice.cbmsRetryCount, 0),
    lastRetryAt: undefined,

    billNumber: resolvedBillNumber,
    orderNumber: safeText(invoice.orderNumber ?? fallback.reference, "-"),
    kotNumbers,
    tableName: invoice.table?.name ?? invoice.tableName ?? undefined,
    openedAt: invoice.finalizedAt ?? invoice.invoiceDate ?? fallback.date ?? "",
closedAt: invoice.finalizedAt ?? invoice.invoiceDate ?? fallback.date ?? "",
cashier: safeText(invoice.cashierName ?? fallback.handledBy, "-"),
    server: invoice.serverName ?? undefined,

    items: invoice.items.map((item) => ({
      id: item.id,
      name: item.name,
      qty: safeNumber(item.qty),
      rate: safeNumber(item.rate),
      amount: safeNumber(item.netAmount ?? item.amount ?? item.grossAmount),
      category: item.category ?? undefined,
      kotNumber: item.kotNumber ?? undefined,
    })),

    grossTotal: resolvedGrossTotal,
taxableSubtotal: resolvedTaxableSubtotal,
discountAmount,
vatIncluded: resolvedVatIncluded,
grandTotal: resolvedGrandTotal,
paidAmount,
creditAmount: resolvedCreditAmount,
    paymentMode:
      invoice.payment?.paymentMode === "Cash" ||
      invoice.payment?.paymentMode === "QR" ||
      invoice.payment?.paymentMode === "Card" ||
      invoice.payment?.paymentMode === "Credit" ||
      invoice.payment?.paymentMode === "Mixed"
        ? invoice.payment.paymentMode
        : invoice.paymentMode === "Cash" ||
            invoice.paymentMode === "QR" ||
            invoice.paymentMode === "Card" ||
            invoice.paymentMode === "Credit" ||
            invoice.paymentMode === "Mixed"
          ? invoice.paymentMode
          : "Credit",

    reprintCount: printCount,
    lastPrintedAt:
      invoice.print?.lastPrintedAt ?? invoice.lastPrintedAt ?? undefined,
  };
}

function mapBackendLedgerAccount(account: BackendLedgerAccount): LedgerAccount {
  const status = account.status ?? (account.isArchived ? "Archived" : account.isCreditBlocked ? "Blocked" : "Active");

  return {
    id: account.id,
    name: account.name,
    type: account.type,
    phone: account.phone ?? "",
    email: account.email ?? undefined,
    address: account.address ?? undefined,
    creditLimit: toMoneyNumber(account.creditLimit ?? 0),
    isCreditBlocked: status === "Blocked",
    isActive: status !== "Archived",
    isArchived: status === "Archived",
    archivedAt: account.archivedAt ?? undefined,
    archivedReason: account.archivedReason ?? undefined,
    blockedReason: account.blockedReason ?? undefined,
    nextFollowUpDate: account.nextFollowUpDate ?? undefined,
    lastContactedAt: account.lastContactedAt ?? undefined,
    reminderCount: account.reminderCount ?? 0,
    note: account.notes ?? account.note ?? undefined,
    createdAt: normalizeBackendDate(account.createdAt ?? new Date().toISOString()),
  };
}

function daysBetween(dateA: string, dateB: string) {
  const a = new Date(`${dateA}T00:00:00`).getTime();
  const b = new Date(`${dateB}T00:00:00`).getTime();
  return Math.round((a - b) / 86_400_000);
}

function getNewId(prefix: string, existingIds: string[]) {
  const maxNumber = existingIds.reduce((max, id) => {
    const numeric = Number(id.replace(`${prefix}-`, ""));
    return Number.isNaN(numeric) ? max : Math.max(max, numeric);
  }, 0);

  return `${prefix}-${String(maxNumber + 1).padStart(3, "0")}`;
}

function accountEntries(accountId: string, entries: LedgerEntry[]) {
  return entries.filter((entry) => entry.accountId === accountId && !entry.isVoided);
}

function accountTotals(accountId: string, entries: LedgerEntry[]) {
  const usable = accountEntries(accountId, entries);
  const totalDebit = usable.reduce((sum, entry) => sum + entry.debit, 0);
  const totalCredit = usable.reduce((sum, entry) => sum + entry.credit, 0);
  const balanceDue = Math.max(totalDebit - totalCredit, 0);
  const lastEntry = [...usable].sort((a, b) => b.date.localeCompare(a.date))[0];

  return {
    totalDebit,
    totalCredit,
    balanceDue,
    lastTransaction: lastEntry?.date,
  };
}

function getEntryBaseDue(entry: LedgerEntry) {
  return Math.max(entry.debit - entry.credit, 0);
}

function getEntryAllocatedAmount(entry: LedgerEntry, entries: LedgerEntry[]) {
  return entries
    .filter((candidate) => !candidate.isVoided)
    .flatMap((candidate) => candidate.allocations ?? [])
    .filter((allocation) => allocation.targetEntryId === entry.id)
    .reduce((sum, allocation) => sum + allocation.appliedAmount, 0);
}

function getEntryPaidAmount(entry: LedgerEntry, entries: LedgerEntry[]) {
  return Math.min(entry.debit, entry.credit + getEntryAllocatedAmount(entry, entries));
}

function getEntryRemainingAmount(entry: LedgerEntry, entries: LedgerEntry[]) {
  return Math.max(getEntryBaseDue(entry) - getEntryAllocatedAmount(entry, entries), 0);
}

function getOpenAllocationTargets(accountId: string, entries: LedgerEntry[]) {
  return entries
    .filter((entry) => !entry.isVoided && entry.accountId === accountId && entry.debit > 0)
    .map((entry) => ({
      entry,
      remainingAmount: getEntryRemainingAmount(entry, entries),
    }))
    .filter((item) => item.remainingAmount > 0)
    .sort((a, b) => {
      const aDate = a.entry.dueDate ?? a.entry.date;
      const bDate = b.entry.dueDate ?? b.entry.date;
      const dateCompare = aDate.localeCompare(bDate);
      if (dateCompare !== 0) return dateCompare;
      return a.entry.reference.localeCompare(b.entry.reference);
    });
}

function buildAutoPaymentAllocations({
  accountId,
  amount,
  entries,
  paymentEntryId,
}: {
  accountId: string;
  amount: number;
  entries: LedgerEntry[];
  paymentEntryId: string;
}) {
  let remainingAmount = amount;
  const allocations: PaymentAllocation[] = [];

  for (const target of getOpenAllocationTargets(accountId, entries)) {
    if (remainingAmount <= 0) break;

    const appliedAmount = Math.min(target.remainingAmount, remainingAmount);
    allocations.push({
      id: `${paymentEntryId}-ALLOC-${String(allocations.length + 1).padStart(2, "0")}`,
      paymentEntryId,
      targetEntryId: target.entry.id,
      targetReference: target.entry.reference,
      appliedAmount,
    });

    remainingAmount = Math.max(remainingAmount - appliedAmount, 0);
  }

  return {
    allocations,
    allocatedAmount: allocations.reduce((sum, allocation) => sum + allocation.appliedAmount, 0),
    unallocatedAmount: remainingAmount,
  };
}

function formatAllocationSummary(allocations: PaymentAllocation[]) {
  if (allocations.length === 0) return "No bill allocation";
  return allocations
    .map((allocation) => `${allocation.targetReference}: ${formatMoney(allocation.appliedAmount)}`)
    .join(" Ã¢â‚¬Â¢ ");
}

function hasOverdue(accountId: string, entries: LedgerEntry[]) {
  const totals = accountTotals(accountId, entries);
  if (totals.balanceDue <= 0) return false;

  return accountEntries(accountId, entries).some(
    (entry) => entry.debit > 0 && entry.dueDate && entry.dueDate < DEMO_TODAY,
  );
}

function earliestDueDate(accountId: string, entries: LedgerEntry[]) {
  const totals = accountTotals(accountId, entries);
  if (totals.balanceDue <= 0) return undefined;

  return accountEntries(accountId, entries)
    .filter((entry) => entry.debit > 0 && entry.dueDate)
    .sort((a, b) => (a.dueDate ?? "").localeCompare(b.dueDate ?? ""))[0]?.dueDate;
}

function getLedgerStatus(account: LedgerAccount, entries: LedgerEntry[]): LedgerStatus {
  const totals = accountTotals(account.id, entries);
  if (account.isArchived) return "Archived";
  if (!account.isActive) return "Inactive";
  if (account.isCreditBlocked) return "Blocked";
  if (totals.balanceDue <= 0) return "Clear";
  if (hasOverdue(account.id, entries)) return "Overdue";
  return "Due";
}

function getRiskLevel(account: LedgerAccount, entries: LedgerEntry[]): RiskLevel {
  const totals = accountTotals(account.id, entries);
  const dueDate = earliestDueDate(account.id, entries);
  const overdueDays = dueDate && dueDate < DEMO_TODAY ? Math.abs(daysBetween(dueDate, DEMO_TODAY)) : 0;
  const creditUse = account.creditLimit > 0 ? totals.balanceDue / account.creditLimit : 0;

  if (account.isCreditBlocked || overdueDays > 15 || creditUse >= 1 || account.reminderCount >= 4) return "Critical";
  if (overdueDays >= 7 || creditUse >= 0.8 || account.reminderCount >= 3) return "High";
  if (overdueDays > 0 || creditUse >= 0.55 || account.reminderCount >= 1) return "Medium";
  return "Low";
}

function emptyAccountForm(): AccountForm {
  return {
    name: "",
    type: "Customer",
    phone: "",
    email: "",
    address: "",
    creditLimit: "0",
    isActive: true,
    note: "",
  };
}

function formFromAccount(account: LedgerAccount): AccountForm {
  return {
    id: account.id,
    name: account.name,
    type: account.type,
    phone: digitsOnly(account.phone, 10),
    email: account.email ?? "",
    address: account.address ?? "",
    creditLimit: String(account.creditLimit),
    isActive: account.isActive,
    note: account.note ?? "",
  };
}

function normalizeAccountFormForCompare(form: AccountForm) {
  return {
    name: form.name.trim(),
    type: form.type,
    phone: digitsOnly(form.phone, 10),
    email: form.email.trim(),
    address: form.address.trim(),
    creditLimit: String(toNumber(form.creditLimit)),
    isActive: form.isActive,
    note: form.note.trim(),
  };
}

function isAccountFormChanged(form: AccountForm, account?: LedgerAccount) {
  if (!account) return true;

  const current = normalizeAccountFormForCompare(form);
  const original = {
    name: account.name.trim(),
    type: account.type,
    phone: digitsOnly(account.phone, 10),
    email: account.email?.trim() ?? "",
    address: account.address?.trim() ?? "",
    creditLimit: String(account.creditLimit),
    isActive: account.isActive,
    note: account.note?.trim() ?? "",
  };

  return JSON.stringify(current) !== JSON.stringify(original);
}

function validateAccountForm(form: AccountForm, accounts: LedgerAccount[]): AccountFormValidation {
  const errors: string[] = [];
  const name = form.name.trim();
  const phone = digitsOnly(form.phone, 10);
  const creditLimit = form.creditLimit.trim();

  if (name.length < 2) {
    errors.push("Name must be at least 2 characters.");
  }

  if (phone.length !== 10) {
    errors.push("Phone number must be exactly 10 digits.");
  }

  if (creditLimit === "") {
    errors.push("Credit limit is required.");
  } else if (!/^\d+$/.test(creditLimit)) {
    errors.push("Credit limit must be a valid number.");
  } else if (Number(creditLimit) < 0) {
    errors.push("Credit limit cannot be negative.");
  }

  const duplicate = accounts.some(
    (account) =>
      account.id !== form.id &&
      account.type === form.type &&
      account.name.trim().toLowerCase() === name.toLowerCase(),
  );

  if (duplicate) {
    errors.push(`Another ${form.type.toLowerCase()} account already uses this name.`);
  }

  return {
    isValid: errors.length === 0,
    errors,
  };
}

function statusClass(status: LedgerStatus) {
  if (status === "Clear") return "border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-400/20 dark:bg-emerald-500/10 dark:text-emerald-300";
  if (status === "Due") return "border-amber-200 bg-amber-50 text-amber-700 dark:border-amber-400/20 dark:bg-amber-500/10 dark:text-amber-300";
  if (status === "Overdue") return "border-red-200 bg-red-50 text-red-700 dark:border-red-400/20 dark:bg-red-500/10 dark:text-red-300";
  if (status === "Blocked") return "border-red-300 bg-red-100 text-red-800 dark:border-red-400/30 dark:bg-red-500/15 dark:text-red-200";
  if (status === "Archived") return "border-slate-300 bg-slate-100 text-slate-700 dark:border-white/15 dark:bg-white/10 dark:text-white/60";
  return "border-slate-200 bg-slate-100 text-slate-600 dark:border-white/10 dark:bg-white/10 dark:text-white/50";
}

function riskClass(risk: RiskLevel) {
  if (risk === "Low") return "border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-400/20 dark:bg-emerald-500/10 dark:text-emerald-300";
  if (risk === "Medium") return "border-amber-200 bg-amber-50 text-amber-700 dark:border-amber-400/20 dark:bg-amber-500/10 dark:text-amber-300";
  if (risk === "High") return "border-red-200 bg-red-50 text-red-700 dark:border-red-400/20 dark:bg-red-500/10 dark:text-red-300";
  return "border-red-300 bg-red-100 text-red-800 dark:border-red-300/30 dark:bg-red-500/20 dark:text-red-100";
}

function typeClass(type: LedgerType) {
  if (type === "Customer") return "border-blue-200 bg-blue-50 text-blue-700 dark:border-blue-400/20 dark:bg-blue-500/10 dark:text-blue-300";
  if (type === "Staff") return "border-purple-200 bg-purple-50 text-purple-700 dark:border-purple-400/20 dark:bg-purple-500/10 dark:text-purple-300";
  return "border-cyan-200 bg-cyan-50 text-cyan-700 dark:border-cyan-400/20 dark:bg-cyan-500/10 dark:text-cyan-300";
}

function getRecommendation(account: LedgerAccount, entries: LedgerEntry[]) {
  const totals = accountTotals(account.id, entries);
  const risk = getRiskLevel(account, entries);
  const status = getLedgerStatus(account, entries);
  const dueDate = earliestDueDate(account.id, entries);

  if (status === "Archived") return "This account is archived. Keep it for reports/statements, but hide it from active POS credit selection.";
  if (status === "Blocked") return "Credit is blocked. Collect payments only until backend approval rules are added.";
  if (risk === "Critical") return "Call today, collect partial payment, and avoid new credit.";
  if (risk === "High") return "Send a firm reminder and request a payment date.";
  if (risk === "Medium") return "Monitor this account and send a soft reminder before due date.";
  if (totals.balanceDue > 0) return dueDate ? `Balance due by ${formatDate(dueDate)}.` : "Balance due. Follow up normally.";
  return "No urgent action needed.";
}

function quickFilterLabel(filter: QuickFilter) {
  if (filter === "outstanding") return "Outstanding";
  if (filter === "todayCollection") return "Today Collection";
  if (filter === "overdue") return "Overdue";
  if (filter === "blocked") return "Blocked";
  return "All";
}

function getDefaultSettlementFlow(type: LedgerType): LedgerSettlementFlow {
  if (type === "Supplier") return "SupplierPayment";
  if (type === "Staff") return "StaffRepayment";
  return "CustomerPayment";
}

function getAccountBalanceLabel(type: LedgerType) {
  if (type === "Supplier") return "Payable Balance";
  if (type === "Staff") return "Staff Due";
  return "Balance Due";
}

function getAccountRemainingLabel(type: LedgerType) {
  if (type === "Supplier") return "Terms Left";
  if (type === "Staff") return "Limit Left";
  return "Remaining";
}

function getAccountLimitLabel(type: LedgerType) {
  if (type === "Supplier") return "Payable Limit";
  if (type === "Staff") return "Staff Limit";
  return "Credit Limit";
}

function getPrimaryLedgerActionLabel(type: LedgerType) {
  if (type === "Supplier") return "Pay Supplier";
  if (type === "Staff") return "Staff Settlement";
  return "Receive Payment";
}

function getCompactLedgerActionLabel(type: LedgerType) {
  if (type === "Supplier") return "Pay";
  if (type === "Staff") return "Settle";
  return "Receive";
}

function getStatementLabel(type: LedgerType) {
  if (type === "Supplier") return "Purchase Statement";
  if (type === "Staff") return "Staff Statement";
  return "Statement";
}

function getBlockActionLabel(type: LedgerType) {
  if (type === "Supplier") return "Hold Supplier";
  if (type === "Staff") return "Block Staff Credit";
  return "Block Credit";
}

function getUnblockActionLabel(type: LedgerType) {
  if (type === "Supplier") return "Release Supplier Hold";
  if (type === "Staff") return "Unblock Staff Credit";
  return "Unblock Credit";
}

function getFollowUpActionLabel(type: LedgerType) {
  if (type === "Supplier") return "Mark Supplier Follow-up Done";
  if (type === "Staff") return "Mark Staff Follow-up Done";
  return "Mark Follow-up Done";
}

function getSettlementCopy(type: LedgerType, flow?: LedgerSettlementFlow) {
  const resolvedFlow = flow ?? getDefaultSettlementFlow(type);

  if (resolvedFlow === "SupplierPayment") {
    return {
      title: "Pay supplier",
      descriptionPrefix: "Supplier payable",
      readyText: "Ready to pay supplier.",
      invalidText: "Enter a supplier payment amount within payable balance.",
      submitLabel: "Pay Supplier",
      confirmTitle: "Pay supplier?",
      confirmMessage: "This will reduce supplier payable and create a supplier payment entry.",
      confirmLabel: "Pay Supplier",
      currentLabel: "Current payable",
      afterLabel: "After payment",
      noBalanceTitle: "No payable balance",
      noBalanceMessage: "This supplier has no payable balance to clear.",
      overpayMessage: "Supplier payment cannot exceed current payable balance. Advance supplier payment support will be added later.",
      referencePrefix: "SUP-PAY",
      entryDescription: "Supplier payment made",
      logAction: "Supplier Paid",
      logMessageVerb: "paid to supplier through",
    };
  }

  if (resolvedFlow === "StaffRepayment") {
    return {
      title: "Staff settlement",
      descriptionPrefix: "Staff due",
      readyText: "Ready to settle staff due.",
      invalidText: "Enter a staff settlement amount within current staff due.",
      submitLabel: "Settle Staff Due",
      confirmTitle: "Settle staff due?",
      confirmMessage: "This will reduce staff advance/meal credit balance. Salary deduction will connect to Payroll later.",
      confirmLabel: "Settle Staff Due",
      currentLabel: "Current staff due",
      afterLabel: "After settlement",
      noBalanceTitle: "No staff due",
      noBalanceMessage: "This staff account has no due balance to settle.",
      overpayMessage: "Staff settlement cannot exceed current staff due. Advance salary/payment workflow will be added in Payroll.",
      referencePrefix: "STAFF-PAY",
      entryDescription: "Staff repayment / settlement",
      logAction: "Staff Settlement",
      logMessageVerb: "settled through",
    };
  }

  return {
    title: "Receive customer payment",
    descriptionPrefix: "Customer due",
    readyText: "Ready to receive customer payment.",
    invalidText: "Enter a customer payment amount within current due.",
    submitLabel: "Receive Payment",
    confirmTitle: "Receive customer payment?",
    confirmMessage: "This will reduce customer receivable and create a payment entry.",
    confirmLabel: "Receive Payment",
    currentLabel: "Current due",
    afterLabel: "After payment",
    noBalanceTitle: "No due balance",
    noBalanceMessage: "This customer account has no outstanding balance to collect.",
    overpayMessage: "Customer payment cannot exceed current balance due. Advance balance support will be added later.",
    referencePrefix: "PAY",
    entryDescription: "Customer payment received",
    logAction: "Payment Received",
    logMessageVerb: "received through",
  };
}
const previewActionBase =
  "inline-flex h-12 w-full items-center justify-center gap-2 rounded-2xl border text-sm font-semibold transition-all duration-200 focus:outline-none focus:ring-2 focus:ring-offset-2 focus:ring-offset-white dark:focus:ring-offset-[#070A12]";

export default function LedgerPage() {
  const [accounts, setAccounts] = useState<LedgerAccount[]>([]);
  const [entries, setEntries] = useState<LedgerEntry[]>([]);
  const [isBackendLoading, setIsBackendLoading] = useState(true);
  const [backendError, setBackendError] = useState<string | null>(null);
  const [logs, setLogs] = useState<LedgerLog[]>([
    {
      id: "LLOG-001",
      action: "Ledger Ready",
      accountName: "System",
      message: "Ledger & Credit Control initialized with POS-compatible credit accounts.",
      performedBy: "Admin",
      time: DEMO_TIME,
    },
  ]);

  const [searchTerm, setSearchTerm] = useState("");
  const [selectedType, setSelectedType] = useState<"All" | LedgerType>("All");
  const [selectedStatus, setSelectedStatus] = useState<"All" | LedgerStatus>("All");
  const [sortMode, setSortMode] = useState<SortMode>("Highest Due");
  const [quickFilter, setQuickFilter] = useState<QuickFilter>("all");
  const [selectedAccountId, setSelectedAccountId] = useState<string | null>(null);
  const [isMobilePreviewOpen, setIsMobilePreviewOpen] = useState(false);

  const [accountEditor, setAccountEditor] = useState<{ mode: "create" | "edit"; form: AccountForm } | null>(null);
  const [paymentModal, setPaymentModal] = useState<PaymentForm | null>(null);
  const [adjustmentModal, setAdjustmentModal] = useState<AdjustmentForm | null>(null);
  const [blockModal, setBlockModal] = useState<{ accountId: string; reason: string } | null>(null);
  const [archiveModal, setArchiveModal] = useState<{ accountId: string; reason: string } | null>(null);
  const [deleteModal, setDeleteModal] = useState<{ accountId: string; confirmText: string } | null>(null);
  const [voidModal, setVoidModal] = useState<{ entryId: string; reason: string } | null>(null);
  const [statementAccountId, setStatementAccountId] = useState<string | null>(null);
  const [showLogs, setShowLogs] = useState(false);
const [statementPrintOptions, setStatementPrintOptions] =
  useState<StatementPrintOptions | null>(null);
const [confirmAction, setConfirmAction] = useState<ConfirmAction>(null);

  const anyOverlayOpen =
    accountEditor !== null ||
    paymentModal !== null ||
    adjustmentModal !== null ||
    blockModal !== null ||
    archiveModal !== null ||
    deleteModal !== null ||
    voidModal !== null ||
    statementAccountId !== null ||
    showLogs ||
statementPrintOptions !== null ||
confirmAction !== null ||
    isMobilePreviewOpen;
    async function hydrateLedgerBillDetails(
  ledgerEntries: LedgerEntry[],
  backendEntries: BackendLedgerEntry[],
) {
  const creditEntries = ledgerEntries.filter(
    (entry) => entry.kind === "POS Credit Bill",
  );

  if (creditEntries.length === 0) return ledgerEntries;

  const details = await Promise.all(
    creditEntries.map(async (entry) => {
      const backendEntry = backendEntries.find((item) => item.id === entry.id);
      const invoiceId = backendEntry?.invoiceId ?? backendEntry?.taxInvoiceId;

      if (!invoiceId) return null;

      try {
        const invoice = await api.invoiceRegisterDetail(invoiceId);
        return {
          entryId: entry.id,
          billDetails: mapInvoiceDetailToLedgerBillDetails(
  invoice as BackendInvoiceDetail,
  {
    invoiceNumber: backendEntry?.invoiceNumber ?? entry.reference ?? "-",
    reference: backendEntry?.reference ?? entry.reference ?? "-",
    amount: entry.debit,
    date: entry.date,
    handledBy: entry.handledBy,
  },
),
        };
      } catch {
        return null;
      }
    }),
  );

  const detailsByEntryId = new Map(
    details
      .filter(
        (
          detail,
        ): detail is { entryId: string; billDetails: LedgerBillDetails } =>
          Boolean(detail),
      )
      .map((detail) => [detail.entryId, detail.billDetails]),
  );

  return ledgerEntries.map((entry) => ({
    ...entry,
    billDetails: detailsByEntryId.get(entry.id) ?? entry.billDetails,
  }));
}

  useEffect(() => {
    if (!anyOverlayOpen) return;

    const previousHtmlOverflow = document.documentElement.style.overflow;
    const previousBodyOverflow = document.body.style.overflow;

    document.documentElement.style.overflow = "hidden";
    document.body.style.overflow = "hidden";

    return () => {
      document.documentElement.style.overflow = previousHtmlOverflow;
      document.body.style.overflow = previousBodyOverflow;
    };
  }, [anyOverlayOpen]);  // Ledger Escape closes all open page portals.
  useEffect(() => {
    if (!anyOverlayOpen) return;
    const handleLedgerEscape = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      event.stopPropagation();
      setConfirmAction(null);
      setStatementPrintOptions(null);
      setShowLogs(false);
      setStatementAccountId(null);
      setVoidModal(null);
      setDeleteModal(null);
      setArchiveModal(null);
      setBlockModal(null);
      setAdjustmentModal(null);
      setPaymentModal(null);
      setAccountEditor(null);
      setIsMobilePreviewOpen(false);
    };
    window.addEventListener("keydown", handleLedgerEscape, true);
    return () => {
      window.removeEventListener("keydown", handleLedgerEscape, true);
    };
  }, [anyOverlayOpen]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      async function loadBackendLedger() {
        try {
          setIsBackendLoading(true);
          setBackendError(null);

          const response = await api.ledgerAccounts();

          const backendAccounts = response.accounts.map(mapBackendLedgerAccount);
          const rawBackendEntries = response.accounts.flatMap(
  (account: BackendLedgerAccount) => account.entries ?? [],
);

const backendEntries = rawBackendEntries.map((entry: BackendLedgerEntry) =>
  mapBackendLedgerEntry(entry),
);

const hydratedEntries = await hydrateLedgerBillDetails(
  backendEntries,
  rawBackendEntries,
);

setAccounts(backendAccounts);
setEntries(hydratedEntries);

          setSelectedAccountId((current) => {
  if (
    current &&
    backendAccounts.some((account: LedgerAccount) => account.id === current)
  ) {
    return current;
  }
  return backendAccounts[0]?.id ?? null;
});
        } catch (error) {
          setBackendError(
            error instanceof Error
              ? error.message
              : "Failed to load backend ledger.",
          );
        } finally {
          setIsBackendLoading(false);
        }
      }

      void loadBackendLedger();
    }, 0);

    return () => window.clearTimeout(timer);
  }, []);

  const enrichedAccounts = useMemo<EnrichedLedgerAccount[]>(() => {
    return accounts.map((account) => {
      const totals = accountTotals(account.id, entries);
      const status = getLedgerStatus(account, entries);
      const risk = getRiskLevel(account, entries);
      const dueDate = earliestDueDate(account.id, entries);
      const remainingCredit = Math.max(account.creditLimit - totals.balanceDue, 0);
      const creditUsedPercent = account.creditLimit > 0 ? Math.min(Math.round((totals.balanceDue / account.creditLimit) * 100), 999) : 0;

      return {
        ...account,
        ...totals,
        status,
        risk,
        dueDate,
        remainingCredit,
        creditUsedPercent,
      };
    });
  }, [accounts, entries]);

  const filteredAccounts = useMemo(() => {
    const query = searchTerm.trim().toLowerCase();

    const filtered = enrichedAccounts.filter((account) => {
      const matchesSearch =
        !query ||
        account.name.toLowerCase().includes(query) ||
        account.phone.toLowerCase().includes(query) ||
        account.type.toLowerCase().includes(query);

      const matchesType = selectedType === "All" || account.type === selectedType;
      const matchesStatus = selectedStatus === "All" || account.status === selectedStatus;

      const hasPaymentToday = entries.some(
        (entry) =>
          !entry.isVoided &&
          entry.accountId === account.id &&
          entry.date === DEMO_TODAY &&
          entry.credit > 0,
      );

      const matchesQuickFilter =
        quickFilter === "all" ||
        (quickFilter === "outstanding" && account.balanceDue > 0) ||
        (quickFilter === "todayCollection" && hasPaymentToday) ||
        (quickFilter === "overdue" && account.status === "Overdue") ||
        (quickFilter === "blocked" && account.status === "Blocked");

      return matchesSearch && matchesType && matchesStatus && matchesQuickFilter;
    });

    const riskRank: Record<RiskLevel, number> = {
      Low: 1,
      Medium: 2,
      High: 3,
      Critical: 4,
    };

    return [...filtered].sort((a, b) => {
      if (sortMode === "Highest Due") return b.balanceDue - a.balanceDue;
      if (sortMode === "Lowest Due") return a.balanceDue - b.balanceDue;
      if (sortMode === "Name A-Z") return a.name.localeCompare(b.name);
      if (sortMode === "Risk High-Low") return riskRank[b.risk] - riskRank[a.risk];
      if (sortMode === "Due Date") return (a.dueDate ?? "9999-12-31").localeCompare(b.dueDate ?? "9999-12-31");
      return 0;
    });
  }, [enrichedAccounts, entries, quickFilter, searchTerm, selectedStatus, selectedType, sortMode]);

  const selectedAccount = useMemo(() => {
  if (!selectedAccountId) return enrichedAccounts[0] ?? null;
  return (
    enrichedAccounts.find((account) => account.id === selectedAccountId) ??
    enrichedAccounts[0] ??
    null
  );
}, [enrichedAccounts, selectedAccountId]);

  const statementAccount = useMemo(() => {
    return accounts.find((account) => account.id === statementAccountId) ?? null;
  }, [accounts, statementAccountId]);

  const stats = useMemo(() => {
    const outstanding = enrichedAccounts.reduce((sum, account) => sum + account.balanceDue, 0);
    const todayCollection = entries
      .filter((entry) => !entry.isVoided && entry.date === DEMO_TODAY && entry.credit > 0)
      .reduce((sum, entry) => sum + entry.credit, 0);
    const overdue = enrichedAccounts.filter((account) => account.status === "Overdue").length;
    const blocked = enrichedAccounts.filter((account) => account.status === "Blocked").length;
    const dueToday = enrichedAccounts.filter((account) => account.dueDate === DEMO_TODAY && account.balanceDue > 0).length;
    const highRisk = enrichedAccounts.filter((account) => account.risk === "High" || account.risk === "Critical").length;

    return {
      outstanding,
      todayCollection,
      overdue,
      blocked,
      dueToday,
      highRisk,
      totalAccounts: enrichedAccounts.length,
    };
  }, [enrichedAccounts, entries]);

  const hasFilters =
    searchTerm.trim() !== "" ||
    selectedType !== "All" ||
    selectedStatus !== "All" ||
    sortMode !== "Highest Due" ||
    quickFilter !== "all";

  function toggleQuickFilter(nextFilter: QuickFilter) {
    setQuickFilter((current) => (current === nextFilter ? "all" : nextFilter));
  }

  function addLog(action: string, accountName: string, message: string) {
    setLogs((current) => [
      {
        id: `LLOG-${String(current.length + 1).padStart(3, "0")}`,
        action,
        accountName,
        message,
        performedBy: "Admin",
        time: DEMO_TIME,
      },
      ...current,
    ]);
  }

  function resetFilters() {
    setSearchTerm("");
    setSelectedType("All");
    setSelectedStatus("All");
    setSortMode("Highest Due");
    setQuickFilter("all");
  }

  function requestSaveAccount() {
    if (!accountEditor) return;

    const validation = validateAccountForm(accountEditor.form, accounts);

    if (!validation.isValid) {
      setConfirmAction({
        title: "Cannot save account",
        message: validation.errors[0] ?? "Please check account details.",
        tone: "red",
        confirmLabel: "Okay",
        onConfirm: () => setConfirmAction(null),
      });
      return;
    }

    const form = {
      ...accountEditor.form,
      name: accountEditor.form.name.trim(),
      phone: digitsOnly(accountEditor.form.phone, 10),
      creditLimit: numericText(accountEditor.form.creditLimit),
    };

    const isEdit = Boolean(form.id);

    setConfirmAction({
      title: isEdit ? "Save ledger account?" : "Create ledger account?",
      message: "POS credit should only use verified ledger accounts with valid 10-digit phone numbers.",
      tone: isEdit ? "blue" : "green",
      confirmLabel: isEdit ? "Save Changes" : "Create Account",
      details: [
        { label: "Name", value: form.name },
        ...(isEdit ? [] : [{ label: "Type", value: form.type }]),
        { label: "Phone", value: form.phone },
        { label: "Limit", value: formatMoney(toNumber(form.creditLimit)) },
      ],
      onConfirm: async () => {
  try {
    const payload = {
  name: form.name.trim(),
  type: form.type,
  phone: form.phone.trim() || undefined,
  email: form.email.trim() || undefined,
  address: form.address.trim() || undefined,
  creditLimit: toNumber(form.creditLimit),
};
    const updatePayload = {
  name: form.name.trim(),
  phone: form.phone.trim() || undefined,
  email: form.email.trim() || undefined,
  address: form.address.trim() || undefined,
  creditLimit: toNumber(form.creditLimit),
};

    if (form.id) {
  const updatedBackendAccount = await api.updateLedgerAccount(
    form.id,
    {
      ...updatePayload,
      isActive: form.isActive,
    },
  );

  const updatedAccount = mapBackendLedgerAccount(updatedBackendAccount);

  setAccounts((current) =>
    current.map((account) =>
      account.id === updatedAccount.id ? updatedAccount : account,
    ),
  );

  setSelectedAccountId(updatedAccount.id);

  addLog(
    "Account Updated",
    updatedAccount.name,
    `${updatedAccount.name} was updated successfully.`,
  );
} else {
      const createdAccount = await api.createLedgerAccount(payload);
      const response = await api.ledgerAccounts();

      const backendAccounts = response.accounts.map(mapBackendLedgerAccount);
      const rawBackendEntries = response.accounts.flatMap(
  (account: BackendLedgerAccount) => account.entries ?? [],
);

const backendEntries = rawBackendEntries.map((entry: BackendLedgerEntry) =>
  mapBackendLedgerEntry(entry),
);

const hydratedEntries = await hydrateLedgerBillDetails(
  backendEntries,
  rawBackendEntries,
);

setAccounts(backendAccounts);
setEntries(hydratedEntries);
      setSelectedAccountId(createdAccount.id);

      addLog(
        "Account Created",
        createdAccount.name,
        `${createdAccount.name} was saved to backend ledger.`,
      );
    }

    setAccountEditor(null);
    setConfirmAction(null);
  } catch (error) {
    setConfirmAction({
      title: "Backend account save failed",
      message:
        error instanceof Error
          ? error.message
          : "Could not save ledger account.",
      tone: "red",
      confirmLabel: "Okay",
      onConfirm: () => setConfirmAction(null),
    });
  }
},
    });
  }

  function requestReceivePayment(form: PaymentForm) {
    const account = accounts.find((item) => item.id === form.accountId);
    if (!account) return;

    const flow = form.flow ?? getDefaultSettlementFlow(account.type);
    const copy = getSettlementCopy(account.type, flow);

    if (account.isArchived) {
      setConfirmAction({
        title: "Archived account",
        message: "Archived accounts cannot use the active settlement flow. Restore the account first if a settlement is required.",
        tone: "red",
        confirmLabel: "Okay",
        onConfirm: () => setConfirmAction(null),
      });
      return;
    }

    const amount = toNumber(form.amount);
    const totals = accountTotals(account.id, entries);
    const paymentEntryId = getNewId("ENT", entries.map((item) => item.id));
    const allocationResult = buildAutoPaymentAllocations({
      accountId: account.id,
      amount,
      entries,
      paymentEntryId,
    });

    if (amount <= 0) {
      setConfirmAction({
        title: "Invalid amount",
        message: "Settlement amount must be greater than 0.",
        tone: "red",
        confirmLabel: "Okay",
        onConfirm: () => setConfirmAction(null),
      });
      return;
    }

    if (totals.balanceDue <= 0) {
      setConfirmAction({
        title: copy.noBalanceTitle,
        message: copy.noBalanceMessage,
        tone: "red",
        confirmLabel: "Okay",
        onConfirm: () => setConfirmAction(null),
      });
      return;
    }

    if (amount > totals.balanceDue) {
      setConfirmAction({
        title: "Overpayment blocked",
        message: copy.overpayMessage,
        tone: "red",
        confirmLabel: "Okay",
        details: [
          { label: copy.currentLabel, value: formatMoney(totals.balanceDue) },
          { label: "Entered amount", value: formatMoney(amount), tone: "danger" },
        ],
        onConfirm: () => setConfirmAction(null),
      });
      return;
    }

    setConfirmAction({
      title: copy.confirmTitle,
      message: copy.confirmMessage,
      tone: "green",
      confirmLabel: copy.confirmLabel,
      details: [
        { label: "Account", value: account.name },
        { label: "Type", value: account.type },
        { label: "Method", value: form.method },
        { label: "Amount", value: formatMoney(amount), tone: "success" },
        { label: copy.currentLabel, value: formatMoney(totals.balanceDue) },
        { label: copy.afterLabel, value: formatMoney(Math.max(totals.balanceDue - amount, 0)), tone: "success" },
        { label: "Auto allocation", value: formatAllocationSummary(allocationResult.allocations), tone: "success" },
      ],
      onConfirm: async () => {
        try {
          const allocations = allocationResult.allocations.map((allocation) => ({
            targetEntryId: allocation.targetEntryId,
            amount: allocation.appliedAmount,
          }));

          await api.collectLedgerPayment({
            accountId: account.id,
            amount,
            method: form.method,
            provider:
              form.method === "QR"
                ? "Fonepay"
                : form.method === "Card"
                  ? "Card POS"
                  : "Cash Counter",
            referenceNumber: form.reference.trim() || undefined,
            bankName:
              form.method === "QR" || form.method === "Card"
                ? "Backend Settlement Pending"
                : undefined,
            note: form.note.trim() || undefined,
            allocations,
          });

          const response = await api.ledgerAccounts();

          const backendAccounts = response.accounts.map(mapBackendLedgerAccount);

const rawBackendEntries = response.accounts.flatMap(
  (account: BackendLedgerAccount) => account.entries ?? [],
);

const backendEntries = rawBackendEntries.map((entry: BackendLedgerEntry) =>
  mapBackendLedgerEntry(entry),
);

const hydratedEntries = await hydrateLedgerBillDetails(
  backendEntries,
  rawBackendEntries,
);

setAccounts(backendAccounts);
setEntries(hydratedEntries);
          setSelectedAccountId(account.id);

          addLog(
            copy.logAction,
            account.name,
            `${formatMoney(amount)} ${copy.logMessageVerb} ${form.method}. Backend ledger collection completed.`,
          );

          setPaymentModal(null);
          setConfirmAction(null);
        } catch (error) {
          setConfirmAction({
            title: "Backend payment failed",
            message:
              error instanceof Error
                ? error.message
                : "Could not collect ledger payment.",
            tone: "red",
            confirmLabel: "Okay",
            onConfirm: () => setConfirmAction(null),
          });
        }
      },
    });
  }

  function requestManualAdjustment(form: AdjustmentForm) {
    const account = accounts.find((item) => item.id === form.accountId);
    if (!account) return;

    if (account.isArchived) {
      setConfirmAction({
        title: "Archived account",
        message: "Archived accounts cannot receive manual adjustments. Restore the account first if correction is required.",
        tone: "red",
        confirmLabel: "Okay",
        onConfirm: () => setConfirmAction(null),
      });
      return;
    }

    const amount = toNumber(form.amount);
    const totals = accountTotals(account.id, entries);
    const isDebit = form.mode === "Debit";
    const afterDue = isDebit ? totals.balanceDue + amount : Math.max(totals.balanceDue - amount, 0);
    const exceedsLimit = isDebit && account.creditLimit > 0 && afterDue > account.creditLimit;

    if (amount <= 0) {
      setConfirmAction({
        title: "Invalid amount",
        message: "Adjustment amount must be greater than 0.",
        tone: "red",
        confirmLabel: "Okay",
        onConfirm: () => setConfirmAction(null),
      });
      return;
    }

    if (!form.reason.trim()) {
      setConfirmAction({
        title: "Reason required",
        message: "Manual ledger adjustment requires a reason.",
        tone: "red",
        confirmLabel: "Okay",
        onConfirm: () => setConfirmAction(null),
      });
      return;
    }

    if (isDebit && account.isCreditBlocked) {
      setConfirmAction({
        title: "Credit blocked",
        message: "This account is blocked. New debit or POS credit cannot be added until credit access is restored.",
        tone: "red",
        confirmLabel: "Okay",
        onConfirm: () => setConfirmAction(null),
      });
      return;
    }

    if (exceedsLimit) {
      setConfirmAction({
        title: "Credit limit exceeded",
        message: "This adjustment exceeds the credit limit. Backend manager approval will be required in production.",
        tone: "red",
        confirmLabel: "Okay",
        details: [
          { label: "Account", value: account.name },
          { label: "Current due", value: formatMoney(totals.balanceDue) },
          { label: "After adjustment", value: formatMoney(afterDue), tone: "danger" },
          { label: "Credit limit", value: formatMoney(account.creditLimit) },
        ],
        onConfirm: () => setConfirmAction(null),
      });
      return;
    }

    setConfirmAction({
      title: "Save manual adjustment?",
      message: "This creates an auditable ledger entry. Normal POS credit should come from POS bills later.",
      tone: isDebit ? "amber" : "green",
      confirmLabel: "Save Adjustment",
      details: [
        { label: "Account", value: account.name },
        { label: "Type", value: form.kind },
        { label: "Mode", value: form.mode },
        { label: "Amount", value: formatMoney(amount), tone: isDebit ? "warning" : "success" },
        { label: "After balance", value: formatMoney(afterDue) },
        { label: "Reason", value: form.reason.trim() },
      ],
      onConfirm: () => {
        const entry: LedgerEntry = {
          id: getNewId("ENT", entries.map((item) => item.id)),
          accountId: account.id,
          date: DEMO_TODAY,
          dueDate: isDebit ? form.dueDate || undefined : undefined,
          reference: form.reference.trim() || `ADJ-${String(entries.length + 201).padStart(4, "0")}`,
          kind: form.kind,
          description: form.reason.trim(),
          debit: isDebit ? amount : 0,
          credit: isDebit ? 0 : amount,
          handledBy: "Admin",
          note: form.reason.trim(),
        };

        setEntries((current) => [entry, ...current]);
        addLog("Manual Adjustment", account.name, `${form.mode} adjustment of ${formatMoney(amount)} saved.`);
        setAdjustmentModal(null);
        setConfirmAction(null);
      },
    });
  }

  function requestBlockCredit(accountId: string, reason: string) {
    const account = accounts.find((item) => item.id === accountId);
    if (!account) return;

    if (!reason.trim()) {
      setConfirmAction({
        title: "Reason required",
        message: "Please enter a reason before blocking credit.",
        tone: "red",
        confirmLabel: "Okay",
        onConfirm: () => setConfirmAction(null),
      });
      return;
    }

    setConfirmAction({
      title: `${getBlockActionLabel(account.type)}?`,
      message: account.type === "Supplier" ? "Held suppliers should not receive new purchases or payable entries until resolved." : "Blocked accounts cannot receive new POS credit or manual debit entries.",
      tone: "red",
      confirmLabel: getBlockActionLabel(account.type),
      details: [
        { label: "Account", value: account.name },
        { label: "Reason", value: reason.trim(), tone: "danger" },
      ],
      onConfirm: async () => {
        try {
          const updatedBackendAccount = await api.updateLedgerAccount(
            account.id,
            {
              isCreditBlocked: true,
              blockedReason: reason.trim(),
            },
          );
          const updatedAccount = mapBackendLedgerAccount(updatedBackendAccount);

          setAccounts((current) => current.map((item) => (item.id === updatedAccount.id ? updatedAccount : item)));
          addLog("Credit Blocked", account.name, `${account.name} credit was blocked. Reason: ${reason.trim()}.`);
          setBlockModal(null);
          setConfirmAction(null);
        } catch (error) {
          addLog(
            "Credit Block Failed",
            account.name,
            error instanceof Error ? error.message : "Failed to block credit.",
          );
        }
      },
    });
  }

  function requestUnblockCredit(accountId: string) {
    const account = accounts.find((item) => item.id === accountId);
    if (!account) return;

    setConfirmAction({
      title: `${getUnblockActionLabel(account.type)}?`,
      message: "This restores backend credit access for this ledger account. Keep the reason trail in audit notes.",
      tone: "green",
      confirmLabel: getUnblockActionLabel(account.type),
      details: [
        { label: "Account", value: account.name },
        { label: "Current reason", value: account.blockedReason || "No reason added" },
      ],
      onConfirm: async () => {
        try {
          const updatedBackendAccount = await api.updateLedgerAccount(
            account.id,
            {
              isCreditBlocked: false,
              blockedReason: "",
            },
          );
          const updatedAccount = mapBackendLedgerAccount(updatedBackendAccount);

          setAccounts((current) => current.map((item) => (item.id === updatedAccount.id ? updatedAccount : item)));
          addLog("Credit Unblocked", account.name, `${account.name} credit access was restored.`);
          setConfirmAction(null);
        } catch (error) {
          addLog(
            "Credit Unblock Failed",
            account.name,
            error instanceof Error ? error.message : "Failed to restore credit access.",
          );
        }
      },
    });
  }

  function requestArchiveAccount(accountId: string, reason: string) {
    const account = accounts.find((item) => item.id === accountId);
    if (!account) return;

    const totals = accountTotals(account.id, entries);
    const historyCount = entries.filter((entry) => entry.accountId === account.id).length;

    if (totals.balanceDue > 0) {
      setConfirmAction({
        title: "Cannot archive account",
        message: "This account has an unpaid balance. Settle the amount, create an approved write-off later, or block credit instead.",
        tone: "red",
        confirmLabel: "Okay",
        details: [
          { label: "Account", value: account.name },
          { label: "Outstanding", value: formatMoney(totals.balanceDue), tone: "danger" },
        ],
        onConfirm: () => setConfirmAction(null),
      });
      return;
    }

    if (historyCount === 0) {
      setConfirmAction({
        title: "Empty account",
        message: "This account has no ledger history. Use Delete Account for mistaken empty accounts instead of archiving.",
        tone: "amber",
        confirmLabel: "Okay",
        onConfirm: () => setConfirmAction(null),
      });
      return;
    }

    if (!reason.trim()) {
      setConfirmAction({
        title: "Reason required",
        message: "Please enter a reason before archiving this account.",
        tone: "red",
        confirmLabel: "Okay",
        onConfirm: () => setConfirmAction(null),
      });
      return;
    }

    setConfirmAction({
      title: "Archive account?",
      message: "This account will be hidden from active POS credit selection but kept for statements, reports, invoices, and audit history.",
      tone: "amber",
      confirmLabel: "Archive Account",
      details: [
        { label: "Account", value: account.name },
        { label: "Balance", value: formatMoney(totals.balanceDue), tone: "success" },
        { label: "Ledger entries", value: String(historyCount) },
        { label: "Reason", value: reason.trim(), tone: "warning" },
      ],
      onConfirm: () => {
        setAccounts((current) =>
          current.map((item) =>
            item.id === account.id
              ? {
                  ...item,
                  isArchived: true,
                  isActive: false,
                  isCreditBlocked: false,
                  archivedAt: DEMO_TIME,
                  archivedReason: reason.trim(),
                  blockedReason: undefined,
                }
              : item,
          ),
        );
        addLog("Account Archived", account.name, `${account.name} was archived. Reason: ${reason.trim()}.`);
        setArchiveModal(null);
        setConfirmAction(null);
      },
    });
  }

  function requestRestoreAccount(accountId: string) {
    const account = accounts.find((item) => item.id === accountId);
    if (!account) return;

    setConfirmAction({
      title: "Restore account?",
      message: "This will return the account to active ledger use. POS credit eligibility should still depend on credit limits and backend approval rules later.",
      tone: "green",
      confirmLabel: "Restore Account",
      details: [
        { label: "Account", value: account.name },
        { label: "Archived reason", value: account.archivedReason || "No reason recorded" },
      ],
      onConfirm: () => {
        setAccounts((current) =>
          current.map((item) =>
            item.id === account.id
              ? {
                  ...item,
                  isArchived: false,
                  isActive: true,
                  archivedAt: undefined,
                  archivedReason: undefined,
                }
              : item,
          ),
        );
        addLog("Account Restored", account.name, `${account.name} was restored from archive.`);
        setConfirmAction(null);
      },
    });
  }

  function requestDeleteAccount(accountId: string, confirmText: string) {
    const account = accounts.find((item) => item.id === accountId);
    if (!account) return;

    const totals = accountTotals(account.id, entries);
    const historyCount = entries.filter((entry) => entry.accountId === account.id).length;

    if (totals.balanceDue > 0) {
      setConfirmAction({
        title: "Cannot delete account",
        message: "This account has an unpaid balance. Settle the amount or use an approved write-off flow later.",
        tone: "red",
        confirmLabel: "Okay",
        details: [
          { label: "Account", value: account.name },
          { label: "Outstanding", value: formatMoney(totals.balanceDue), tone: "danger" },
        ],
        onConfirm: () => setConfirmAction(null),
      });
      return;
    }

    if (historyCount > 0) {
      setConfirmAction({
        title: "Cannot delete account",
        message: "This account has ledger history. Archive it instead so statements, invoices, and audit records remain intact.",
        tone: "red",
        confirmLabel: "Okay",
        details: [
          { label: "Account", value: account.name },
          { label: "Ledger entries", value: String(historyCount), tone: "danger" },
        ],
        onConfirm: () => setConfirmAction(null),
      });
      return;
    }

    if (confirmText !== "DELETE") {
      setConfirmAction({
        title: "Type DELETE",
        message: "To delete an empty mistaken account, type DELETE exactly in the confirmation field.",
        tone: "red",
        confirmLabel: "Okay",
        onConfirm: () => setConfirmAction(null),
      });
      return;
    }

    setConfirmAction({
      title: "Delete empty account?",
      message: "This account has no balance and no ledger entries. This is the only case where hard delete is allowed.",
      tone: "red",
      confirmLabel: "Delete Account",
      details: [
        { label: "Account", value: account.name },
        { label: "Ledger entries", value: "0", tone: "success" },
        { label: "Balance", value: formatMoney(0), tone: "success" },
      ],
      onConfirm: () => {
        setAccounts((current) => current.filter((item) => item.id !== account.id));
        setSelectedAccountId((current) => (current === account.id ? null : current));
        addLog("Account Deleted", account.name, `${account.name} was deleted as an empty mistaken account.`);
        setDeleteModal(null);
        setConfirmAction(null);
      },
    });
  }

  function requestVoidEntry(entryId: string, reason: string) {
    const entry = entries.find((item) => item.id === entryId);
    if (!entry) return;

    const account = accounts.find((item) => item.id === entry.accountId);
    if (!account) return;

    if (!reason.trim()) {
      setConfirmAction({
        title: "Reason required",
        message: "Please enter a reason before voiding this entry.",
        tone: "red",
        confirmLabel: "Okay",
        onConfirm: () => setConfirmAction(null),
      });
      return;
    }

    setConfirmAction({
      title: "Void ledger entry?",
      message: "Ledger entries should not be deleted. Voiding keeps audit history and removes this entry from active balance.",
      tone: "red",
      confirmLabel: "Void Entry",
      details: [
        { label: "Account", value: account.name },
        { label: "Reference", value: entry.reference },
        { label: "Debit", value: formatMoney(entry.debit) },
        { label: "Credit", value: formatMoney(entry.credit) },
        { label: "Reason", value: reason.trim(), tone: "danger" },
      ],
      onConfirm: () => {
        setEntries((current) =>
          current.map((item) =>
            item.id === entry.id
              ? {
                  ...item,
                  isVoided: true,
                  voidReason: reason.trim(),
                  voidedBy: "Admin",
                  voidedAt: DEMO_TIME,
                }
              : item,
          ),
        );

        addLog("Entry Voided", account.name, `${entry.reference} was voided. Reason: ${reason.trim()}.`);
        setVoidModal(null);
        setConfirmAction(null);
      },
    });
  }

  function markFollowUpDone(accountId: string) {
    const account = accounts.find((item) => item.id === accountId);
    if (!account) return;

    setAccounts((current) =>
      current.map((item) =>
        item.id === accountId
          ? {
              ...item,
              lastContactedAt: DEMO_TODAY,
              nextFollowUpDate: dateOffset(3),
              reminderCount: item.reminderCount + 1,
            }
          : item,
      ),
    );

    addLog("Follow-up Done", account.name, `${account.name} was marked as contacted. Next follow-up set after 3 days.`);
  }

  function downloadCsv(filename: string, rows: Array<Array<string | number>>) {
    const csv = rows.map((row) => row.map((cell) => `"${String(cell).replace(/"/g, '""')}"`).join(",")).join("\n");
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");

    link.href = url;
    link.download = filename;
    link.click();

    URL.revokeObjectURL(url);
  }

  function exportLedgerAccounts() {
    const headers = ["ID", "Name", "Type", "Phone", "Status", "Risk", "Debit", "Credit", "Balance", "Limit", "Due Date", "Blocked"];
    const rows = enrichedAccounts.map((account) => [
      account.id,
      account.name,
      account.type,
      account.phone,
      account.status,
      account.risk,
      account.totalDebit,
      account.totalCredit,
      account.balanceDue,
      account.creditLimit,
      account.dueDate || "",
      account.isCreditBlocked ? "Yes" : "No",
    ]);

    downloadCsv("softzeno-ledger-accounts.csv", [headers, ...rows]);
  }
function requestPrintStatement(account: LedgerAccount) {
  setStatementPrintOptions({
    accountId: account.id,
    size: "A4",
    detail: "Summary",
  });
}
  function exportStatement(account: LedgerAccount) {
    const totals = accountTotals(account.id, entries);
    const headers = ["Date", "Reference", "Kind", "Description", "Debit", "Credit", "Method", "Due Date", "Handled By", "Voided"];
    const rows = entries
      .filter((entry) => entry.accountId === account.id)
      .sort((a, b) => a.date.localeCompare(b.date))
      .map((entry) => [
        entry.date,
        entry.reference,
        entry.kind,
        entry.description,
        entry.debit,
        entry.credit,
        entry.paymentMethod || "",
        entry.dueDate || "",
        entry.handledBy,
        entry.isVoided ? "Yes" : "No",
      ]);

    downloadCsv(`${account.id}-${account.name.replace(/\s+/g, "-").toLowerCase()}-statement.csv`, [
      ["Ledger Statement"],
      ["Account", account.name],
      ["Balance Due", totals.balanceDue],
      [],
      headers,
      ...rows,
    ]);
  }
function openPrintableBill(entry: LedgerEntry, account: LedgerAccount | undefined, nextReprintCount: number) {
  if (!entry.billDetails) return;

  const bill = entry.billDetails;
  const printWindow = window.open("", "_blank", "width=420,height=720");

  if (!printWindow) {
    setConfirmAction({
      title: "Popup blocked",
      message: "Please allow popups to print or reprint this bill.",
      tone: "red",
      confirmLabel: "Okay",
      onConfirm: () => setConfirmAction(null),
    });
    return;
  }

  const itemsHtml = bill.items
    .map(
      (item) => `
        <tr>
          <td>${escapeHtml(item.name)}</td>
          <td style="text-align:center;">${item.qty}</td>
          <td style="text-align:right;">${formatMoney(item.rate)}</td>
          <td style="text-align:right;">${formatMoney(item.amount)}</td>
        </tr>
      `,
    )
    .join("");

  printWindow.document.write(`
    <!doctype html>
    <html>
      <head>
        <title>${escapeHtml(bill.billNumber)}</title>
        <style>
          body {
            font-family: Arial, sans-serif;
            padding: 18px;
            color: #111827;
            max-width: 380px;
            margin: 0 auto;
          }

          h1, h2, p {
            margin: 0;
          }

          .center {
            text-align: center;
          }

          .muted {
            color: #6b7280;
            font-size: 12px;
          }

          .line {
            border-top: 1px dashed #9ca3af;
            margin: 12px 0;
          }

          table {
            width: 100%;
            border-collapse: collapse;
            font-size: 12px;
          }

          th {
            text-align: left;
            border-bottom: 1px solid #e5e7eb;
            padding-bottom: 6px;
          }

          td {
            padding: 6px 0;
            border-bottom: 1px solid #f3f4f6;
          }

          .row {
            display: flex;
            justify-content: space-between;
            gap: 12px;
            font-size: 13px;
            margin: 6px 0;
          }

          .total {
            font-weight: 700;
            font-size: 15px;
          }

          .stamp {
            margin-top: 12px;
            border: 1px solid #111827;
            padding: 8px;
            text-align: center;
            font-weight: 700;
          }

          @media print {
            body {
              padding: 0;
            }
          }
        </style>
      </head>

      <body>
        <div class="center">
          <h2>Softzeno POS</h2>
          <p class="muted">Bill Reprint</p>
        </div>

        <div class="line"></div>

        <div class="row">
          <span>Invoice No.</span>
          <strong>${escapeHtml(bill.invoiceNumber)}</strong>
        </div>

        <div class="row">
          <span>Fiscal Year</span>
          <strong>${escapeHtml(bill.fiscalYear)}</strong>
        </div>

        <div class="row">
          <span>Bill No.</span>
          <strong>${escapeHtml(bill.billNumber)}</strong>
        </div>

        <div class="row">
          <span>Order No.</span>
          <strong>${escapeHtml(bill.orderNumber)}</strong>
        </div>

        <div class="row">
          <span>Account</span>
          <strong>${escapeHtml(account?.name ?? "Unknown")}</strong>
        </div>

        <div class="row">
          <span>Phone</span>
          <strong>${escapeHtml(account?.phone ?? "-")}</strong>
        </div>

        <div class="row">
          <span>Table</span>
          <strong>${escapeHtml(bill.tableName ?? "-")}</strong>
        </div>

        <div class="row">
          <span>Cashier</span>
          <strong>${escapeHtml(bill.cashier)}</strong>
        </div>

        <div class="row">
          <span>Closed</span>
          <strong>${escapeHtml(formatDateTime(bill.closedAt))}</strong>
        </div>

        <div class="line"></div>

        <table>
          <thead>
            <tr>
              <th>Item</th>
              <th style="text-align:center;">Qty</th>
              <th style="text-align:right;">Rate</th>
              <th style="text-align:right;">Amt</th>
            </tr>
          </thead>
          <tbody>${itemsHtml}</tbody>
        </table>

        <div class="line"></div>

        <div class="row">
          <span>Gross Total</span>
          <strong>${formatMoney(bill.grossTotal)}</strong>
        </div>

        <div class="row">
          <span>Taxable Subtotal</span>
          <strong>${formatMoney(bill.taxableSubtotal)}</strong>
        </div>

        <div class="row">
          <span>Discount</span>
          <strong>${formatMoney(bill.discountAmount)}</strong>
        </div>

        <div class="row">
          <span>VAT Included 13%</span>
          <strong>${formatMoney(bill.vatIncluded)}</strong>
        </div>

        <div class="row total">
          <span>Grand Total</span>
          <strong>${formatMoney(bill.grandTotal)}</strong>
        </div>

        <div class="row">
          <span>Paid</span>
          <strong>${formatMoney(bill.paidAmount)}</strong>
        </div>

        <div class="row total">
          <span>Credit Due</span>
          <strong>${formatMoney(bill.creditAmount)}</strong>
        </div>

        <div class="stamp">
          REPRINT #${nextReprintCount}
        </div>

        <p class="center muted" style="margin-top:12px;">
          Reprinted from Softzeno Ledger
        </p>

        <script>
          window.onload = function () {
            window.print();
          };
        </script>
      </body>
    </html>
  `);

  printWindow.document.close();
}
function openPrintableStatement(
  account: LedgerAccount,
  options: StatementPrintOptions,
) {
  const accountLedgerEntries = entries
    .filter((entry) => entry.accountId === account.id)
    .sort((a, b) => a.date.localeCompare(b.date));

  const totals = accountTotals(account.id, entries);
  const isThermal = options.size === "Thermal";
  const isDetailed = options.detail === "Detailed";

  const printWindow = window.open(
    "",
    "_blank",
    isThermal ? "width=420,height=720" : "width=1000,height=720",
  );

  if (!printWindow) {
    setConfirmAction({
      title: "Popup blocked",
      message: "Please allow popups to print this statement.",
      tone: "red",
      confirmLabel: "Okay",
      onConfirm: () => setConfirmAction(null),
    });
    return;
  }

  const rowsHtml = accountLedgerEntries
    .map((entry) => {
      const billItemsHtml =
        isDetailed && entry.billDetails?.items?.length
          ? `
            <tr>
              <td colspan="7" style="padding:0 9px 10px 9px;">
                <table class="items-table">
                  <thead>
                    <tr>
                      <th>Item</th>
                      <th style="text-align:center;">Qty</th>
                      <th style="text-align:right;">Rate</th>
                      <th style="text-align:right;">Amount</th>
                    </tr>
                  </thead>
                  <tbody>
                    ${entry.billDetails.items
                      .map(
                        (item) => `
                          <tr>
                            <td>${escapeHtml(item.name)}</td>
                            <td style="text-align:center;">${item.qty}</td>
                            <td style="text-align:right;">${formatMoney(item.rate)}</td>
                            <td style="text-align:right;">${formatMoney(item.amount)}</td>
                          </tr>
                        `,
                      )
                      .join("")}
                  </tbody>
                </table>
              </td>
            </tr>
          `
          : "";

      return `
        <tr>
          <td>${escapeHtml(formatDate(entry.date))}</td>
          <td>${escapeHtml(entry.reference)}</td>
          <td>${escapeHtml(entry.kind)}</td>
          <td>${escapeHtml(entry.description)}</td>
          <td style="text-align:right;">${formatMoney(entry.debit)}</td>
          <td style="text-align:right;">${formatMoney(entry.credit)}</td>
          <td>${entry.isVoided ? "Voided" : "Active"}</td>
        </tr>
        ${billItemsHtml}
      `;
    })
    .join("");

  const thermalRowsHtml = accountLedgerEntries
    .map((entry) => {
      const billItemsHtml =
        isDetailed && entry.billDetails?.items?.length
          ? `
            <div class="line"></div>
            ${entry.billDetails.items
              .map(
                (item) => `
                  <div class="mini-row">
                    <span>${escapeHtml(item.name)} Ãƒâ€”${item.qty}</span>
                    <strong>${formatMoney(item.amount)}</strong>
                  </div>
                `,
              )
              .join("")}
          `
          : "";

      return `
        <div class="entry">
          <div class="mini-row">
            <strong>${escapeHtml(entry.reference)}</strong>
            <strong>${entry.debit > 0 ? formatMoney(entry.debit) : formatMoney(entry.credit)}</strong>
          </div>
          <p class="muted">${escapeHtml(formatDate(entry.date))} Ã¢â‚¬Â¢ ${escapeHtml(entry.kind)}</p>
          <p class="muted">${escapeHtml(entry.description)}</p>
          ${billItemsHtml}
        </div>
      `;
    })
    .join("");

  const documentHtml = isThermal
    ? `
      <!doctype html>
      <html>
        <head>
          <title>${escapeHtml(account.name)} Statement</title>
          <style>
            body {
              font-family: Arial, sans-serif;
              max-width: 380px;
              margin: 0 auto;
              padding: 16px;
              color: #111827;
            }
            h1, h2, p { margin: 0; }
            .center { text-align: center; }
            .muted { color: #6b7280; font-size: 12px; }
            .line { border-top: 1px dashed #9ca3af; margin: 10px 0; }
            .mini-row {
              display: flex;
              justify-content: space-between;
              gap: 10px;
              font-size: 13px;
              margin: 5px 0;
            }
            .entry {
              border-bottom: 1px dashed #d1d5db;
              padding: 8px 0;
            }
            .total {
              font-weight: 700;
              font-size: 15px;
            }
            @media print {
              body { padding: 0; }
            }
          </style>
        </head>
        <body>
          <div class="center">
            <h2>Softzeno POS</h2>
            <p class="muted">Ledger Statement Ã¢â‚¬Â¢ ${escapeHtml(options.detail)}</p>
          </div>

          <div class="line"></div>

          <div class="mini-row">
            <span>Account</span>
            <strong>${escapeHtml(account.name)}</strong>
          </div>
          <div class="mini-row">
            <span>Phone</span>
            <strong>${escapeHtml(account.phone)}</strong>
          </div>
          <div class="mini-row">
            <span>Type</span>
            <strong>${escapeHtml(account.type)}</strong>
          </div>

          <div class="line"></div>

          ${thermalRowsHtml}

          <div class="line"></div>

          <div class="mini-row">
            <span>Total Debit</span>
            <strong>${formatMoney(totals.totalDebit)}</strong>
          </div>
          <div class="mini-row">
            <span>Total Credit</span>
            <strong>${formatMoney(totals.totalCredit)}</strong>
          </div>
          <div class="mini-row total">
            <span>Balance Due</span>
            <strong>${formatMoney(totals.balanceDue)}</strong>
          </div>

          <p class="center muted" style="margin-top:12px;">
            Printed from Softzeno Ledger
          </p>

          <script>
            window.onload = function () {
              window.print();
            };
          </script>
        </body>
      </html>
    `
    : `
      <!doctype html>
      <html>
        <head>
          <title>${escapeHtml(account.name)} Statement</title>
          <style>
            body {
              font-family: Arial, sans-serif;
              padding: 28px;
              color: #111827;
            }
            h1, h2, p { margin: 0; }
            .muted { color: #6b7280; font-size: 12px; }
            .header {
              display: flex;
              justify-content: space-between;
              gap: 24px;
              border-bottom: 1px solid #e5e7eb;
              padding-bottom: 16px;
              margin-bottom: 18px;
            }
            .summary {
              display: grid;
              grid-template-columns: repeat(3, 1fr);
              gap: 12px;
              margin-bottom: 18px;
            }
            .card {
              border: 1px solid #e5e7eb;
              border-radius: 12px;
              padding: 12px;
            }
            table {
              width: 100%;
              border-collapse: collapse;
              font-size: 12px;
            }
            th {
              text-align: left;
              background: #f9fafb;
              border-bottom: 1px solid #e5e7eb;
              padding: 9px;
            }
            td {
              border-bottom: 1px solid #f3f4f6;
              padding: 9px;
              vertical-align: top;
            }
            .items-table {
              margin-top: 4px;
              border: 1px solid #e5e7eb;
              background: #fcfcfd;
            }
            .items-table th {
              background: #f3f4f6;
              padding: 6px;
            }
            .items-table td {
              padding: 6px;
            }
            @media print {
              body { padding: 0; }
            }
          </style>
        </head>
        <body>
          <div class="header">
            <div>
              <h1>Ledger Statement</h1>
              <p class="muted">${escapeHtml(account.name)} Ã¢â‚¬Â¢ ${escapeHtml(account.id)} Ã¢â‚¬Â¢ ${escapeHtml(account.phone)}</p>
              <p class="muted">Mode: ${escapeHtml(options.detail)}</p>
            </div>
            <div style="text-align:right;">
              <p><strong>Softzeno POS</strong></p>
              <p class="muted">Printed from Ledger</p>
            </div>
          </div>

          <div class="summary">
            <div class="card">
              <p class="muted">Total Debit</p>
              <h2>${formatMoney(totals.totalDebit)}</h2>
            </div>
            <div class="card">
              <p class="muted">Total Credit</p>
              <h2>${formatMoney(totals.totalCredit)}</h2>
            </div>
            <div class="card">
              <p class="muted">Balance Due</p>
              <h2>${formatMoney(totals.balanceDue)}</h2>
            </div>
          </div>

          <table>
            <thead>
              <tr>
                <th>Date</th>
                <th>Reference</th>
                <th>Type</th>
                <th>Description</th>
                <th style="text-align:right;">Debit</th>
                <th style="text-align:right;">Credit</th>
                <th>Status</th>
              </tr>
            </thead>
            <tbody>${rowsHtml}</tbody>
          </table>

          <script>
            window.onload = function () {
              window.print();
            };
          </script>
        </body>
      </html>
    `;

  printWindow.document.write(documentHtml);
  printWindow.document.close();
}

function requestReprintBill(entry: LedgerEntry) {
  if (!entry.billDetails) return;

  const account = accounts.find((item) => item.id === entry.accountId);
  const currentReprintCount = safeNumber(entry.billDetails.reprintCount, 0);
const nextReprintCount = currentReprintCount + 1;

  setConfirmAction({
    title: "Reprint bill?",
    message: "This will create a reprint audit entry and open the bill print view.",
    tone: "amber",
    confirmLabel: "Reprint Bill",
    details: [
      { label: "Invoice", value: entry.billDetails.invoiceNumber },
      { label: "Bill", value: entry.billDetails.billNumber },
      { label: "Account", value: account?.name ?? "Unknown account" },
      { label: "Current reprints", value: String(currentReprintCount) },
      { label: "After this", value: String(nextReprintCount), tone: "warning" },
    ],
    onConfirm: () => {
      setEntries((current) =>
        current.map((item) =>
          item.id === entry.id && item.billDetails
            ? {
                ...item,
                billDetails: {
                  ...item.billDetails,
                  reprintCount: nextReprintCount,
                  lastPrintedAt: DEMO_TIME,
                },
              }
            : item,
        ),
      );

      addLog(
        "Bill Reprinted",
        account?.name ?? "Unknown Account",
        `${entry.billDetails?.billNumber ?? entry.reference} was reprinted. Reprint count: ${nextReprintCount}.`,
      );

      setConfirmAction(null);
      openPrintableBill(entry, account, nextReprintCount);
    },
  });
}
  return (
    <div className="w-full min-w-0 pb-4 text-slate-950 dark:text-slate-100">
      <div className="relative w-full xl:pr-[390px]">
        <section className="min-w-0 space-y-3">
          <div className="rounded-none border-0 bg-transparent p-0 shadow-none backdrop-blur-0 dark:border-0 dark:bg-transparent dark:shadow-none sm:p-0">
            <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
              <div className="min-w-0">
                <span className="inline-flex h-7 items-center gap-2 rounded-full border border-blue-200 bg-blue-50 px-3 text-[11px] font-semibold uppercase tracking-[0.16em] text-blue-700 dark:border-blue-400/20 dark:bg-blue-500/10 dark:text-blue-300">
                  <ShieldCheck className="h-3.5 w-3.5" />
                  Ledger
                </span>

                <h1 className="mt-2 text-[1.42rem] font-black leading-tight tracking-tight text-slate-950 dark:text-white sm:text-[1.72rem]">
                  Ledger & Credit Control
                </h1>

                <p className="mt-1 max-w-3xl text-sm font-semibold leading-6 text-slate-500 dark:text-slate-400">
                  Track POS credit, dues, collections, statements, and follow-up activity.
                </p>
              </div>

              <div className="flex shrink-0 flex-wrap gap-2 lg:justify-end">
                <SecondaryButton icon={<Download className="h-4 w-4" />} label="Export" onClick={exportLedgerAccounts} />
                <SecondaryButton icon={<History className="h-4 w-4" />} label="Logs" onClick={() => setShowLogs(true)} />
                <PrimaryButton icon={<Plus className="h-4 w-4" />} label="New" onClick={() => setAccountEditor({ mode: "create", form: emptyAccountForm() })} />
              </div>
            </div>

            {backendError ? (
              <div className="mt-5 rounded-[22px] border border-red-200 bg-red-50 px-4 py-3 text-sm font-semibold text-red-700 dark:border-red-400/20 dark:bg-red-500/10 dark:text-red-200">
                {backendError}
              </div>
            ) : null}

            {isBackendLoading ? (
              <div className="mt-5 rounded-[22px] border border-blue-200 bg-blue-50 px-4 py-3 text-sm font-semibold text-blue-700 dark:border-blue-400/20 dark:bg-blue-500/10 dark:text-blue-200">
                Loading backend ledger accounts...
              </div>
            ) : null}

            <div className="mt-3 grid gap-3 sm:grid-cols-2 2xl:grid-cols-4">
              <MetricCard
                label="Outstanding"
                value={formatMoney(stats.outstanding)}
                hint={`${stats.totalAccounts} accounts`}
                tone="red"
                icon={<AlertTriangle className="h-4 w-4" />}
                active={quickFilter === "outstanding"}
                onClick={() => toggleQuickFilter("outstanding")}
              />

              <MetricCard
                label="Today Collection"
                value={formatMoney(stats.todayCollection)}
                hint="Received today"
                tone="green"
                icon={<WalletCards className="h-4 w-4" />}
                active={quickFilter === "todayCollection"}
                onClick={() => toggleQuickFilter("todayCollection")}
              />

              <MetricCard
                label="Overdue"
                value={String(stats.overdue)}
                hint={`${stats.dueToday} due today`}
                tone="amber"
                icon={<Clock3 className="h-4 w-4" />}
                active={quickFilter === "overdue"}
                onClick={() => toggleQuickFilter("overdue")}
              />

              <MetricCard
                label="Blocked"
                value={String(stats.blocked)}
                hint={`${stats.highRisk} high risk`}
                tone="purple"
                icon={<Ban className="h-4 w-4" />}
                active={quickFilter === "blocked"}
                onClick={() => toggleQuickFilter("blocked")}
              />
            </div>

            <div className="mt-3 rounded-[20px] border border-slate-200/80 bg-slate-50/80 px-3.5 py-2.5 dark:border-slate-700/60 dark:bg-[#0d1320]">
              <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
                <div className="flex items-start gap-3">
                  <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-purple-50 text-purple-700 dark:bg-purple-500/15 dark:text-purple-200">
                    <Sparkles className="h-4.5 w-4.5" />
                  </div>

                  <div>
                    <p className="text-sm font-black text-slate-950 dark:text-white">Credit attention</p>
                    <p className="mt-0.5 text-xs font-medium leading-5 text-slate-500 dark:text-slate-400">
                      {stats.overdue} overdue account, {stats.highRisk} high-risk accounts, and {stats.blocked} blocked account need review.
                    </p>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => toggleQuickFilter("overdue")}
                  className="inline-flex h-9 items-center justify-center rounded-2xl border border-slate-200 bg-white px-4 text-xs font-semibold text-slate-700 transition hover:border-blue-300 hover:bg-blue-50 hover:text-blue-700 dark:border-white/10 dark:bg-white/[0.055] dark:text-slate-300 dark:hover:border-blue-400/25 dark:hover:bg-blue-500/10 dark:hover:text-blue-200"
                >
                  View Overdue
                </button>
              </div>
            </div>
          </div>

          <section className="min-w-0 rounded-[26px] border border-slate-200/80 bg-white p-3.5 shadow-sm shadow-slate-200/40 backdrop-blur-xl dark:border-white/[0.08] dark:bg-[#101722]/95 dark:shadow-none">
            <div className="flex flex-col gap-3 2xl:flex-row 2xl:items-center 2xl:justify-between">
              <div className="flex min-w-0 flex-1 items-center gap-3 rounded-2xl border border-slate-200/80 bg-slate-50/80 px-4 py-2.5 transition focus-within:border-blue-400 dark:border-slate-700/60 dark:bg-[#0d1320]">
                <Search className="h-4 w-4 shrink-0 text-slate-400" />

                <HydrationSafeInput
                  type="search"
                  inputMode="search"
                  value={searchTerm}
                  onChange={(event) => setSearchTerm(event.target.value)}
                  autoComplete="off"
                  placeholder="Search account, phone, or type..."
                  className="w-full bg-transparent text-sm font-medium text-slate-900 outline-none placeholder:text-slate-400 dark:text-white dark:placeholder:text-white/30"
                />
              </div>

              <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 2xl:flex">
                <InlineSearchSelect
  value={selectedType}
  options={ledgerTypes}
  onChange={(value) => setSelectedType(value as "All" | LedgerType)}
  placeholder="Type..."
  widthClass="w-[132px]"
/>

<InlineSearchSelect
  value={selectedStatus}
  options={ledgerStatuses}
  onChange={(value) => setSelectedStatus(value as "All" | LedgerStatus)}
  placeholder="Status..."
  widthClass="w-[132px]"
/>

<InlineSearchSelect
  value={sortMode}
  options={sortModes}
  onChange={(value) => setSortMode(value as SortMode)}
  placeholder="Sort..."
  widthClass="w-[150px]"
/>

                {hasFilters ? (
                  <button
                    type="button"
                    onClick={resetFilters}
                    className="inline-flex h-11 items-center justify-center gap-2 rounded-2xl border border-red-200 bg-red-50 px-3 text-xs font-semibold text-red-700 transition hover:border-red-300 hover:bg-red-100 dark:border-red-400/20 dark:bg-red-500/10 dark:text-red-200 dark:hover:bg-red-500/18"
                  >
                    <RotateCcw className="h-4 w-4" />
                    Reset
                  </button>
                ) : (
                  <div className="hidden sm:block" />
                )}
              </div>
            </div>

            <div className="mt-3 flex items-center justify-between rounded-2xl border border-slate-200/80 bg-slate-50/80 px-4 py-2.5 text-xs font-semibold text-slate-500 dark:border-slate-700/60 dark:bg-[#0d1320] dark:text-slate-400">
              <span>
                Showing <strong className="font-semibold text-slate-950 dark:text-white">{filteredAccounts.length}</strong> of{" "}
                <strong className="font-semibold text-slate-950 dark:text-white">{enrichedAccounts.length}</strong>
              </span>

              <span>
                {quickFilter !== "all" ? `${quickFilterLabel(quickFilter)} Ã¢â‚¬Â¢ ` : ""}
                {sortMode}
              </span>
            </div>

            <div className="mt-3 hidden overflow-hidden rounded-2xl border border-slate-200/80 dark:border-white/[0.08] lg:block">
              <table className="w-full text-left">
                <thead className="border-b border-slate-200/80 bg-slate-50 text-xs font-black uppercase tracking-[0.16em] text-slate-400 dark:border-slate-700/60 dark:bg-[#0d1320] dark:text-slate-500">
                  <tr>
                    <th className="px-4 py-3">Account</th>
                    <th className="px-4 py-3">Balance</th>
                    <th className="px-4 py-3">Due</th>
                    <th className="px-4 py-3">Status</th>
                    <th className="w-[124px] px-4 py-3 text-right">Action</th>
                  </tr>
                </thead>

                <tbody className="divide-y divide-slate-200/80 dark:divide-white/[0.06]">
                  {filteredAccounts.map((account) => (
                    <LedgerRow
                      key={account.id}
                      account={account}
                      isSelected={selectedAccount?.id === account.id}
                      onSelect={() => setSelectedAccountId(account.id)}
                      onReceive={() =>
                        setPaymentModal({
                          accountId: account.id,
                          amount: "",
                          method: "Cash",
                          reference: "",
                          note: "",
                        })
                      }
                    />
                  ))}
                </tbody>
              </table>
            </div>

            <div className="mt-3 grid gap-3 lg:hidden">
              {filteredAccounts.map((account) => (
                <LedgerCard
                  key={account.id}
                  account={account}
                  isSelected={selectedAccount?.id === account.id}
                  onSelect={() => {
                    setSelectedAccountId(account.id);
                    setIsMobilePreviewOpen(true);
                  }}
                  onReceive={() =>
                    setPaymentModal({
                      accountId: account.id,
                      amount: "",
                      method: "Cash",
                      reference: "",
                      note: "",
                    })
                  }
                  onStatement={() => setStatementAccountId(account.id)}
                />
              ))}
            </div>
          </section>
        </section>

        <aside className="fixed bottom-5 right-5 top-[calc(var(--topbar-height)+16px)] z-40 hidden w-[368px] xl:block">
          <AccountPreview
            account={selectedAccount}
            entries={entries}
            onReceive={(account) =>
              setPaymentModal({
                accountId: account.id,
                amount: "",
                method: "Cash",
                reference: "",
                note: "",
              })
            }
            onEdit={(account) => setAccountEditor({ mode: "edit", form: formFromAccount(account) })}
            onAdjust={(account) =>
              setAdjustmentModal({
                accountId: account.id,
                kind: "Manual Adjustment",
                amount: "",
                mode: "Debit",
                dueDate: dateOffset(7),
                reference: "",
                reason: "",
              })
            }
            onBlock={(account) => setBlockModal({ accountId: account.id, reason: "" })}
            onUnblock={(account) => requestUnblockCredit(account.id)}
            onArchive={(account) => setArchiveModal({ accountId: account.id, reason: "" })}
            onRestore={(account) => requestRestoreAccount(account.id)}
            onDelete={(account) => setDeleteModal({ accountId: account.id, confirmText: "" })}
            onStatement={(account) => setStatementAccountId(account.id)}
            onFollowUp={(account) => markFollowUpDone(account.id)}
          />
        </aside>
      </div>

      {isMobilePreviewOpen && selectedAccount ? (
        <MobileAccountPreviewSheet
          account={selectedAccount}
          entries={entries}
          onClose={() => setIsMobilePreviewOpen(false)}
          onReceive={(account) => {
            setIsMobilePreviewOpen(false);
            setPaymentModal({
              accountId: account.id,
              amount: "",
              method: "Cash",
              reference: "",
              note: "",
            });
          }}
          onEdit={(account) => {
            setIsMobilePreviewOpen(false);
            setAccountEditor({ mode: "edit", form: formFromAccount(account) });
          }}
          onAdjust={(account) => {
            setIsMobilePreviewOpen(false);
            setAdjustmentModal({
              accountId: account.id,
              kind: "Manual Adjustment",
              amount: "",
              mode: "Debit",
              dueDate: dateOffset(7),
              reference: "",
              reason: "",
            });
          }}
          onBlock={(account) => {
            setIsMobilePreviewOpen(false);
            setBlockModal({ accountId: account.id, reason: "" });
          }}
          onUnblock={(account) => {
            setIsMobilePreviewOpen(false);
            requestUnblockCredit(account.id);
          }}
          onArchive={(account) => {
            setIsMobilePreviewOpen(false);
            setArchiveModal({ accountId: account.id, reason: "" });
          }}
          onRestore={(account) => {
            setIsMobilePreviewOpen(false);
            requestRestoreAccount(account.id);
          }}
          onDelete={(account) => {
            setIsMobilePreviewOpen(false);
            setDeleteModal({ accountId: account.id, confirmText: "" });
          }}
          onStatement={(account) => {
            setIsMobilePreviewOpen(false);
            setStatementAccountId(account.id);
          }}
          onFollowUp={(account) => markFollowUpDone(account.id)}
        />
      ) : null}

      {accountEditor ? (
        <AccountEditorModal
          editor={accountEditor}
          accounts={accounts}
          onClose={() => setAccountEditor(null)}
          onPatch={(patch) =>
            setAccountEditor((current) =>
              current ? { ...current, form: { ...current.form, ...patch } } : current,
            )
          }
          onSave={requestSaveAccount}
        />
      ) : null}

      {paymentModal ? (
        <ReceivePaymentModal
          form={paymentModal}
          account={accounts.find((account) => account.id === paymentModal.accountId) ?? null}
          entries={entries}
          onClose={() => setPaymentModal(null)}
          onPatch={(patch) =>
            setPaymentModal((current) => (current ? { ...current, ...patch } : current))
          }
          onSubmit={() => requestReceivePayment(paymentModal)}
        />
      ) : null}

      {adjustmentModal ? (
        <AdjustmentModal
          form={adjustmentModal}
          account={accounts.find((account) => account.id === adjustmentModal.accountId) ?? null}
          entries={entries}
          onClose={() => setAdjustmentModal(null)}
          onPatch={(patch) =>
            setAdjustmentModal((current) => (current ? { ...current, ...patch } : current))
          }
          onSubmit={() => requestManualAdjustment(adjustmentModal)}
        />
      ) : null}

      {blockModal ? (
        <BlockCreditModal
          account={accounts.find((account) => account.id === blockModal.accountId) ?? null}
          reason={blockModal.reason}
          onReasonChange={(reason) =>
            setBlockModal((current) => (current ? { ...current, reason } : current))
          }
          onClose={() => setBlockModal(null)}
          onSubmit={() => requestBlockCredit(blockModal.accountId, blockModal.reason)}
        />
      ) : null}

      {archiveModal ? (
        <ArchiveAccountModal
          account={accounts.find((account) => account.id === archiveModal.accountId) ?? null}
          entries={entries}
          reason={archiveModal.reason}
          onReasonChange={(reason) =>
            setArchiveModal((current) => (current ? { ...current, reason } : current))
          }
          onClose={() => setArchiveModal(null)}
          onSubmit={() => requestArchiveAccount(archiveModal.accountId, archiveModal.reason)}
        />
      ) : null}

      {deleteModal ? (
        <DeleteAccountModal
          account={accounts.find((account) => account.id === deleteModal.accountId) ?? null}
          entries={entries}
          confirmText={deleteModal.confirmText}
          onConfirmTextChange={(confirmText) =>
            setDeleteModal((current) => (current ? { ...current, confirmText } : current))
          }
          onClose={() => setDeleteModal(null)}
          onSubmit={() => requestDeleteAccount(deleteModal.accountId, deleteModal.confirmText)}
        />
      ) : null}

      {voidModal ? (
        <VoidEntryModal
          entry={entries.find((entry) => entry.id === voidModal.entryId) ?? null}
          reason={voidModal.reason}
          onReasonChange={(reason) =>
            setVoidModal((current) => (current ? { ...current, reason } : current))
          }
          onClose={() => setVoidModal(null)}
          onSubmit={() => requestVoidEntry(voidModal.entryId, voidModal.reason)}
        />
      ) : null}

      {statementAccount ? (
  <LedgerStatementView
  account={statementAccount}
  entries={entries}
  onClose={() => setStatementAccountId(null)}
  onExport={() => exportStatement(statementAccount)}
  onPrintStatement={() => requestPrintStatement(statementAccount)}
  onVoid={(entry) => setVoidModal({ entryId: entry.id, reason: "" })}
  onReprint={requestReprintBill}
/>
) : null}

      {showLogs ? <LogsDrawer logs={logs} onClose={() => setShowLogs(false)} /> : null}

{statementPrintOptions ? (
  <StatementPrintOptionsModal
    options={statementPrintOptions}
    account={
      accounts.find((account) => account.id === statementPrintOptions.accountId) ??
      null
    }
    onClose={() => setStatementPrintOptions(null)}
    onPatch={(patch) =>
      setStatementPrintOptions((current) =>
        current ? { ...current, ...patch } : current,
      )
    }
    onPrint={() => {
      const account = accounts.find(
        (item) => item.id === statementPrintOptions.accountId,
      );

      if (!account) return;

      openPrintableStatement(account, statementPrintOptions);
      addLog(
        "Statement Printed",
        account.name,
        `${account.name} ledger statement was printed as ${statementPrintOptions.size} / ${statementPrintOptions.detail}.`,
      );
      setStatementPrintOptions(null);
    }}
  />
) : null}

{confirmAction ? (
        <ConfirmModal action={confirmAction} onClose={() => setConfirmAction(null)} />
      ) : null}
    </div>
  );
}

function MetricCard({
  label,
  value,
  hint,
  icon,
  tone,
  active,
  onClick,
}: {
  label: string;
  value: string;
  hint: string;
  icon: ReactNode;
  tone: "red" | "green" | "amber" | "purple";
  active: boolean;
  onClick: () => void;
}) {
  const toneClass = {
    red: "bg-red-500/10 text-red-600 dark:text-red-300",
    green: "bg-emerald-500/10 text-emerald-600 dark:text-emerald-300",
    amber: "bg-amber-500/10 text-amber-600 dark:text-amber-300",
    purple: "bg-purple-500/10 text-purple-600 dark:text-purple-300",
  }[tone];

  const activeClass = active
    ? "border-blue-300 bg-blue-50/80 ring-1 ring-blue-300/70 dark:border-blue-400/25 dark:bg-blue-500/[0.08] dark:ring-blue-400/25"
    : "border-slate-200/80 bg-white/86 hover:border-blue-200 hover:bg-blue-50/40 dark:border-white/[0.075] dark:bg-[#101722]/95 dark:hover:border-blue-400/20 dark:hover:bg-blue-500/[0.06]";

  return (
    <button
      type="button"
      onClick={onClick}
      className={`group rounded-[24px] border p-4 text-left shadow-sm shadow-slate-200/45 backdrop-blur-xl transition hover:-translate-y-0.5 dark:shadow-none ${activeClass}`}
    >
      <div className="flex items-center justify-between">
        <div className={`flex h-9 w-9 items-center justify-center rounded-2xl ${toneClass}`}>{icon}</div>
        <span className="rounded-full bg-slate-100 px-2.5 py-1 text-[10px] font-semibold uppercase tracking-[0.08em] text-slate-500 dark:bg-white/[0.06] dark:text-slate-400">
          {active ? "Active" : "Live"}
        </span>
      </div>

      <p className="mt-4 text-xs font-semibold text-slate-400 dark:text-slate-400">{label}</p>
      <p className="mt-1 text-xl font-bold tracking-tight text-slate-950 dark:text-white sm:text-2xl">{value}</p>
      <p className="mt-1 text-xs font-semibold text-slate-500 dark:text-slate-400">{hint}</p>
    </button>
  );
}

function LedgerRow({
  account,
  isSelected,
  onSelect,
  onReceive,
}: {
  account: EnrichedLedgerAccount;
  isSelected: boolean;
  onSelect: () => void;
  onReceive: () => void;
}) {
  const canReceive = account.balanceDue > 0;

  return (
    <tr
      onClick={onSelect}
      className={`cursor-pointer text-sm transition ${
        isSelected ? "bg-blue-50/80 dark:bg-blue-500/[0.045]" : "hover:bg-slate-50 dark:hover:bg-white/[0.025]"
      }`}
    >
      <td className="px-4 py-3">
        <div className="flex items-center gap-3">
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-2xl bg-blue-500/10 text-blue-600 dark:text-blue-300">
            <UserRound className="h-4.5 w-4.5" />
          </div>

          <div className="min-w-0">
            <p className="truncate font-black text-slate-950 dark:text-white">{account.name}</p>
            <p className="mt-0.5 text-xs font-semibold text-slate-500 dark:text-slate-500">
              {account.phone || "No phone"} Ã¢â‚¬Â¢ {account.type}
            </p>
          </div>
        </div>
      </td>

      <td className="px-4 py-3">
        <p className={account.balanceDue > 0 ? "font-semibold text-orange-600 dark:text-orange-300" : "font-semibold text-emerald-600 dark:text-emerald-300"}>
          {formatMoney(account.balanceDue)}
        </p>
        <p className="mt-0.5 text-xs text-slate-400 dark:text-white/30">{account.type === "Supplier" ? "Paid" : "Received"} {formatMoney(account.totalCredit)}</p>
      </td>

      <td className="px-4 py-3">
        <p className="font-medium text-slate-700 dark:text-slate-300">{formatDate(account.dueDate)}</p>
      </td>

      <td className="px-4 py-3">
        <Badge className={statusClass(account.status)}>{account.status}</Badge>
      </td>

      <td className="w-[124px] px-4 py-3.5 text-right">
        <button
          type="button"
          disabled={!canReceive}
          onClick={(event) => {
            event.stopPropagation();
            if (canReceive) onReceive();
          }}
          className={`inline-flex h-9 min-w-[82px] items-center justify-center rounded-full border px-4 text-xs font-semibold transition ${
            canReceive
              ? "border-blue-400/30 bg-blue-500/10 text-blue-700 hover:border-blue-400/50 hover:bg-blue-500/15 dark:text-blue-200"
              : "cursor-not-allowed border-slate-200 bg-slate-100 text-slate-400 dark:border-white/10 dark:bg-white/[0.035] dark:text-white/25"
          }`}
        >
          {getCompactLedgerActionLabel(account.type)}
        </button>
      </td>
    </tr>
  );
}

function LedgerCard({
  account,
  isSelected,
  onSelect,
  onReceive,
  onStatement,
}: {
  account: EnrichedLedgerAccount;
  isSelected: boolean;
  onSelect: () => void;
  onReceive: () => void;
  onStatement: () => void;
}) {
  const canReceive = account.balanceDue > 0;

  return (
    <div
      className={`rounded-[24px] border p-4 text-left transition ${
        isSelected
          ? "border-blue-300 bg-blue-50 dark:border-blue-400/30 dark:bg-blue-500/[0.08]"
          : "border-slate-200 bg-white/75 dark:border-white/10 dark:bg-white/[0.04]"
      }`}
    >
      <button type="button" onClick={onSelect} className="block w-full text-left">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <p className="truncate text-sm font-semibold text-slate-950 dark:text-white">{account.name}</p>
            <p className="mt-1 text-xs font-semibold text-slate-500 dark:text-slate-400">
              {account.phone || "No phone"}
            </p>
          </div>

          <Badge className={typeClass(account.type)}>{account.type}</Badge>
        </div>

        <div className="mt-4 grid grid-cols-2 gap-2">
          <InfoPill label={getAccountBalanceLabel(account.type)} value={formatMoney(account.balanceDue)} />
          <InfoPill label="Date" value={formatDate(account.dueDate)} />
        </div>

        <div className="mt-3 flex flex-wrap gap-2">
          <Badge className={statusClass(account.status)}>{account.status}</Badge>
          <Badge className={riskClass(account.risk)}>{account.risk}</Badge>
        </div>
      </button>

      <div className="mt-4 grid grid-cols-2 gap-2">
        <button
          type="button"
          disabled={!canReceive}
          onClick={() => {
            if (canReceive) onReceive();
          }}
          className={`h-9 rounded-2xl border text-xs font-semibold ${
            canReceive
              ? "border-blue-200 bg-blue-50 text-blue-700 dark:border-blue-400/20 dark:bg-blue-500/15 dark:text-blue-200"
              : "cursor-not-allowed border-slate-200 bg-slate-100 text-slate-400 dark:border-white/10 dark:bg-white/[0.035] dark:text-white/25"
          }`}
        >
          {getCompactLedgerActionLabel(account.type)}
        </button>

        <button
          type="button"
          onClick={onStatement}
          className="h-9 rounded-2xl border border-slate-200 bg-slate-50 px-3 text-xs font-semibold text-slate-700 dark:border-white/10 dark:bg-white/[0.04] dark:text-slate-300"
        >
          Statement
        </button>
      </div>
    </div>
  );
}

function AccountPreview({
  account,
  entries,
  onReceive,
  onEdit,
  onAdjust,
  onBlock,
  onUnblock,
  onArchive,
  onRestore,
  onDelete,
  onStatement,
  onFollowUp,
  className = "",
}: {
  account: EnrichedLedgerAccount | null;
  entries: LedgerEntry[];
  onReceive: (account: LedgerAccount) => void;
  onEdit: (account: LedgerAccount) => void;
  onAdjust: (account: LedgerAccount) => void;
  onBlock: (account: LedgerAccount) => void;
  onUnblock: (account: LedgerAccount) => void;
  onArchive: (account: LedgerAccount) => void;
  onRestore: (account: LedgerAccount) => void;
  onDelete: (account: LedgerAccount) => void;
  onStatement: (account: LedgerAccount) => void;
  onFollowUp: (account: LedgerAccount) => void;
  
  className?: string;
}) {
  if (!account) {
    return (
      <div className={`softzeno-scrollbar flex h-full overflow-y-auto overscroll-contain rounded-[26px] border border-slate-200/80 bg-white/95 p-5 shadow-sm shadow-slate-200/40 backdrop-blur-xl dark:border-slate-700/70 dark:bg-[#101722] dark:shadow-[0_24px_80px_rgba(0,0,0,0.45)] ${className}`}>
        <div className="flex min-h-full w-full flex-col">
          <div>
            <p className="text-xs font-black uppercase tracking-[0.18em] text-slate-400 dark:text-slate-500">
              Account Preview
            </p>
            <h2 className="mt-2 text-xl font-black tracking-tight text-slate-950 dark:text-white">
              No account selected
            </h2>
            <p className="mt-2 text-sm font-semibold leading-6 text-slate-500 dark:text-slate-400">
              Select an account from the ledger table to view balance, statement, credit risk, follow-up, and account actions.
            </p>
          </div>
          <div className="mt-5 grid grid-cols-2 gap-2">
            <div className="rounded-2xl border border-slate-200/80 bg-slate-50/80 p-3 dark:border-slate-700/60 dark:bg-[#0d1320]">
              <p className="text-[11px] font-black uppercase tracking-[0.12em] text-slate-400 dark:text-slate-500">
                Preview
              </p>
              <p className="mt-2 text-sm font-black text-slate-700 dark:text-slate-200">
                Balance
              </p>
            </div>
            <div className="rounded-2xl border border-slate-200/80 bg-slate-50/80 p-3 dark:border-slate-700/60 dark:bg-[#0d1320]">
              <p className="text-[11px] font-black uppercase tracking-[0.12em] text-slate-400 dark:text-slate-500">
                Risk
              </p>
              <p className="mt-2 text-sm font-black text-slate-700 dark:text-slate-200">
                Credit limit
              </p>
            </div>
            <div className="rounded-2xl border border-slate-200/80 bg-slate-50/80 p-3 dark:border-slate-700/60 dark:bg-[#0d1320]">
              <p className="text-[11px] font-black uppercase tracking-[0.12em] text-slate-400 dark:text-slate-500">
                Statement
              </p>
              <p className="mt-2 text-sm font-black text-slate-700 dark:text-slate-200">
                Entries
              </p>
            </div>
            <div className="rounded-2xl border border-slate-200/80 bg-slate-50/80 p-3 dark:border-slate-700/60 dark:bg-[#0d1320]">
              <p className="text-[11px] font-black uppercase tracking-[0.12em] text-slate-400 dark:text-slate-500">
                Follow-up
              </p>
              <p className="mt-2 text-sm font-black text-slate-700 dark:text-slate-200">
                Reminders
              </p>
            </div>
          </div>
          <div className="mt-5 rounded-3xl border border-blue-200/70 bg-blue-50/80 p-4 dark:border-blue-400/20 dark:bg-blue-500/10">
            <div className="flex gap-3">
              <div className="grid h-10 w-10 shrink-0 place-items-center rounded-2xl bg-white text-blue-600 shadow-sm dark:bg-blue-500/15 dark:text-blue-200">
                <UserRound className="h-5 w-5" />
              </div>
              <div>
                <p className="text-sm font-black text-blue-700 dark:text-blue-200">
                  Choose an account
                </p>
                <p className="mt-1 text-xs font-semibold leading-5 text-blue-600/80 dark:text-blue-100/75">
                  The right panel will stay useful even before selection and will automatically open the first account after backend data loads.
                </p>
              </div>
            </div>
          </div>
          <div className="mt-auto pt-5">
            <div className="rounded-3xl border border-slate-200/80 bg-slate-50/80 p-4 dark:border-slate-700/60 dark:bg-[#0d1320]">
              <p className="text-xs font-black uppercase tracking-[0.16em] text-slate-400 dark:text-slate-500">
                
              </p>
              <p className="mt-2 text-sm font-semibold leading-6 text-slate-600 dark:text-slate-300">
                Ledger accounts are never hard-deleted in production. Use archive and restore to preserve audit history.
              </p>
            </div>
          </div>
        </div>
      </div>
    );
  }

  const accountHistoryCount = entries.filter((entry) => entry.accountId === account.id).length;
  const balanceLabel = getAccountBalanceLabel(account.type);
  const remainingLabel = getAccountRemainingLabel(account.type);
  const limitLabel = getAccountLimitLabel(account.type);
  const primaryActionLabel = getPrimaryLedgerActionLabel(account.type);
  const statementLabel = getStatementLabel(account.type);
  const blockActionLabel = account ? getBlockActionLabel(account.type) : "Block Credit";
  const unblockActionLabel = getUnblockActionLabel(account.type);
  const followUpActionLabel = getFollowUpActionLabel(account.type);
  const canReceive = account.balanceDue > 0 && !account.isArchived;
  const canArchive = !account.isArchived && account.balanceDue <= 0 && accountHistoryCount > 0;
  const canDelete = false;

  const recentEntries = entries
    .filter((entry) => entry.accountId === account.id)
    .sort((a, b) => b.date.localeCompare(a.date))
    .slice(0, 4);

  return (
    <div className={`softzeno-scrollbar h-full overflow-y-auto overscroll-contain rounded-[26px] border border-slate-200/80 bg-white p-4 shadow-sm shadow-slate-200/40 backdrop-blur-xl dark:border-white/[0.08] dark:bg-[#101722]/95 dark:shadow-none ${className}`}>
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-xs font-black text-slate-400 dark:text-slate-500">Account Preview</p>
          <h2 className="mt-2 truncate text-lg font-black tracking-tight text-slate-950 dark:text-white">{account.name}</h2>
          <p className="mt-1 text-xs font-semibold text-slate-500 dark:text-slate-400">
            {account.phone || "No phone"}
          </p>
        </div>

        <Badge className={typeClass(account.type)}>{account.type}</Badge>
      </div>

      <div className="mt-4 grid grid-cols-2 gap-2">
        <InfoPill label={balanceLabel} value={formatMoney(account.balanceDue)} strong />
        <InfoPill label={remainingLabel} value={formatMoney(account.remainingCredit)} />
        <InfoPill label={limitLabel} value={formatMoney(account.creditLimit)} />
        <InfoPill label="Used" value={`${account.creditUsedPercent}%`} />
      </div>

      <div className="mt-3 flex flex-wrap gap-2">
        <Badge className={statusClass(account.status)}>{account.status}</Badge>
        <Badge className={riskClass(account.risk)}>{account.risk}</Badge>
      </div>

      <div className="mt-4 rounded-2xl border border-purple-200 bg-purple-50 p-3 dark:border-purple-400/20 dark:bg-purple-500/10">
        <div className="flex gap-2">
          <Sparkles className="mt-0.5 h-4 w-4 shrink-0 text-purple-600 dark:text-purple-300" />
          <div>
            <p className="text-xs font-semibold text-purple-900 dark:text-purple-100">Suggestion</p>
            <p className="mt-1 text-xs font-medium leading-5 text-purple-700/80 dark:text-purple-100/80">
              {getRecommendation(account, entries)}
            </p>
          </div>
        </div>
      </div>

      {account.isCreditBlocked ? (
        <div className="mt-3 rounded-2xl border border-red-200 bg-red-50 p-3 text-xs font-medium leading-5 text-red-700 dark:border-red-400/20 dark:bg-red-500/10 dark:text-red-200">
          <strong>Blocked:</strong> {account.blockedReason || "No reason added."}
        </div>
      ) : null}

      {account.isArchived ? (
        <div className="mt-3 rounded-2xl border border-slate-200 bg-slate-50 p-3 text-xs font-medium leading-5 text-slate-600 dark:border-white/10 dark:bg-[#101722]/95 dark:text-slate-300">
          <strong>Archived:</strong> {account.archivedReason || "Kept for statements, reports, invoices, and audit history."}
        </div>
      ) : null}

      <div className="mt-4 grid gap-3">
  <button
    type="button"
    disabled={!canReceive}
    onClick={() => {
      if (canReceive) onReceive(account);
    }}
    className={`${previewActionBase} ${
      canReceive
        ? account.type === "Supplier"
          ? "border-transparent bg-gradient-to-r from-blue-600 to-cyan-500 text-white shadow-[0_10px_30px_rgba(37,99,235,0.28)] hover:from-blue-500 hover:to-cyan-400 focus:ring-blue-500"
          : account.type === "Staff"
            ? "border-transparent bg-gradient-to-r from-purple-600 to-fuchsia-500 text-white shadow-[0_10px_30px_rgba(147,51,234,0.24)] hover:from-purple-500 hover:to-fuchsia-400 focus:ring-purple-500"
            : "border-transparent bg-gradient-to-r from-blue-600 to-indigo-600 text-white shadow-[0_10px_30px_rgba(37,99,235,0.28)] hover:from-blue-500 hover:to-indigo-500 focus:ring-blue-500"
        : "cursor-not-allowed border-slate-200 bg-slate-100 text-slate-400 shadow-none dark:border-white/10 dark:bg-white/[0.05] dark:text-white/25"
    }`}
  >
    <Banknote className="h-4 w-4" />
    <span>{primaryActionLabel}</span>
  </button>

  <button
    type="button"
    onClick={() => onStatement(account)}
    className={`${previewActionBase} ${
      account.type === "Supplier"
        ? "border-cyan-200 bg-cyan-50 text-cyan-800 hover:border-cyan-300 hover:bg-cyan-100 focus:ring-cyan-400 dark:border-cyan-500/20 dark:bg-cyan-500/10 dark:text-cyan-200 dark:hover:border-cyan-400/30 dark:hover:bg-cyan-500/15"
        : account.type === "Staff"
          ? "border-purple-200 bg-purple-50 text-purple-800 hover:border-purple-300 hover:bg-purple-100 focus:ring-purple-400 dark:border-purple-500/20 dark:bg-purple-500/10 dark:text-purple-200 dark:hover:border-purple-400/30 dark:hover:bg-purple-500/15"
          : "border-blue-200 bg-blue-50 text-blue-800 hover:border-blue-300 hover:bg-blue-100 focus:ring-blue-400 dark:border-blue-500/20 dark:bg-blue-500/10 dark:text-blue-200 dark:hover:border-blue-400/30 dark:hover:bg-blue-500/15"
    }`}
  >
    <FileText className="h-4 w-4" />
    <span>{statementLabel}</span>
  </button>

  <div className="grid grid-cols-2 gap-3">
    <button
      type="button"
      disabled={account.isArchived}
      onClick={() => {
        if (!account.isArchived) onAdjust(account);
      }}
      className={`${previewActionBase} ${
        account.isArchived
          ? "cursor-not-allowed border-slate-200 bg-slate-100 text-slate-400 dark:border-white/10 dark:bg-white/[0.05] dark:text-white/25"
          : "border-amber-200 bg-amber-50 text-amber-800 hover:border-amber-300 hover:bg-amber-100 focus:ring-amber-400 dark:border-amber-500/20 dark:bg-amber-500/10 dark:text-amber-200 dark:hover:border-amber-400/30 dark:hover:bg-amber-500/15"
      }`}
    >
      <WalletCards className="h-4 w-4" />
      <span>{account.type === "Staff" ? "Give Advance" : "Adjust"}</span>
    </button>

    <button
      type="button"
      disabled={account.isArchived}
      onClick={() => {
        if (!account.isArchived) onEdit(account);
      }}
      className={`${previewActionBase} ${
        account.isArchived
          ? "cursor-not-allowed border-slate-200 bg-slate-100 text-slate-400 dark:border-white/10 dark:bg-white/[0.05] dark:text-white/25"
          : "border-violet-200 bg-violet-50 text-violet-800 hover:border-violet-300 hover:bg-violet-100 focus:ring-violet-400 dark:border-violet-500/20 dark:bg-violet-500/10 dark:text-violet-200 dark:hover:border-violet-400/30 dark:hover:bg-violet-500/15"
      }`}
    >
      <Pencil className="h-4 w-4" />
      <span>Edit</span>
    </button>
  </div>

  {account.isArchived ? (
    <button
      type="button"
      onClick={() => onRestore(account)}
      className={`${previewActionBase} border-emerald-200 bg-emerald-50 text-emerald-800 hover:border-emerald-300 hover:bg-emerald-100 focus:ring-emerald-400 dark:border-emerald-400/20 dark:bg-emerald-500/10 dark:text-emerald-200 dark:hover:bg-emerald-500/15`}
    >
      <Unlock className="h-4 w-4" />
      <span>Restore Account</span>
    </button>
  ) : account.isCreditBlocked ? (
    <button
      type="button"
      onClick={() => onUnblock(account)}
      className={`${previewActionBase} border-emerald-200 bg-emerald-50 text-emerald-800 hover:border-emerald-300 hover:bg-emerald-100 focus:ring-emerald-400 dark:border-emerald-400/20 dark:bg-emerald-500/10 dark:text-emerald-200 dark:hover:bg-emerald-500/15`}
    >
      <Unlock className="h-4 w-4" />
      <span>{unblockActionLabel}</span>
    </button>
  ) : (
    <button
      type="button"
      onClick={() => onBlock(account)}
      className={`${previewActionBase} border-red-200 bg-red-50 text-red-800 hover:border-red-300 hover:bg-red-100 focus:ring-red-400 dark:border-red-400/20 dark:bg-red-500/10 dark:text-red-200 dark:hover:bg-red-500/15`}
    >
      <Lock className="h-4 w-4" />
      <span>{blockActionLabel}</span>
    </button>
  )}

  {canArchive ? (
    <button
      type="button"
      onClick={() => onArchive(account)}
      className={`${previewActionBase} h-11 border-orange-200 bg-orange-50 text-orange-800 hover:border-orange-300 hover:bg-orange-100 focus:ring-orange-400 dark:border-orange-400/20 dark:bg-orange-500/10 dark:text-orange-200 dark:hover:bg-orange-500/15`}
    >
      <Archive className="h-4 w-4" />
      <span>Archive Account</span>
    </button>
  ) : null}

  {canDelete ? (
    <button
      type="button"
      onClick={() => onDelete(account)}
      className={`${previewActionBase} h-11 border-rose-200 bg-rose-50 text-rose-800 hover:border-rose-300 hover:bg-rose-100 focus:ring-rose-400 dark:border-rose-400/20 dark:bg-rose-500/10 dark:text-rose-200 dark:hover:bg-rose-500/15`}
    >
      <Trash2 className="h-4 w-4" />
      <span>Delete Empty Account</span>
    </button>
  ) : null}
</div>

      {account.balanceDue > 0 ? (
        <div className="mt-2 rounded-2xl border border-orange-200 bg-orange-50 p-3 text-xs font-medium leading-5 text-orange-700 dark:border-orange-400/20 dark:bg-orange-500/10 dark:text-orange-200">
          {account.type === "Supplier" ? "Cannot delete or archive while payable balance exists. Pay supplier, adjust, or use approved write-off later." : account.type === "Staff" ? "Cannot delete or archive while staff due exists. Settle staff due, adjust, or use approved write-off later." : "Cannot delete or archive while unpaid balance exists. Receive payment, adjust, or use approved write-off later."}
        </div>
      ) : accountHistoryCount > 0 && !account.isArchived ? (
        <div className="mt-2 rounded-2xl border border-slate-200 bg-slate-50 p-3 text-xs font-medium leading-5 text-slate-500 dark:border-white/10 dark:bg-[#0d1320] dark:text-slate-400">
          This account has ledger history, so it cannot be hard-deleted. Archive only.
        </div>
      ) : null}

      <button
        type="button"
        disabled={account.isArchived}
        onClick={() => {
          if (!account.isArchived) onFollowUp(account);
        }}
        className="mt-2 inline-flex h-10 w-full items-center justify-center gap-2 rounded-2xl border border-slate-200 bg-slate-50 text-xs font-semibold text-slate-700 transition hover:border-blue-300 hover:bg-blue-50 hover:text-blue-700 dark:border-white/10 dark:bg-white/[0.04] dark:text-slate-200 dark:hover:border-blue-400/25 dark:hover:bg-blue-500/10 dark:hover:text-blue-200"
      >
        <MessageCircle className="h-4 w-4" />
        {followUpActionLabel}
      </button>

      <div className="mt-5">
        <p className="mb-2 text-xs font-semibold text-slate-400 dark:text-slate-400">Recent Entries</p>
        <div className="space-y-2">
          {recentEntries.map((entry) => (
            <div key={entry.id} className="rounded-2xl border border-slate-200/80 bg-slate-50/70 p-3 dark:border-white/10 dark:bg-[#0d1320]">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="truncate text-xs font-semibold text-slate-900 dark:text-white">{entry.reference}</p>
                  <p className="mt-0.5 truncate text-xs font-medium text-slate-500 dark:text-slate-400">{entry.kind}</p>
                </div>

                <p className={entry.debit > 0 ? "text-xs font-semibold text-orange-600 dark:text-orange-300" : "text-xs font-semibold text-emerald-600 dark:text-emerald-300"}>
                  {entry.debit > 0 ? formatMoney(entry.debit) : formatMoney(entry.credit)}
                </p>
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

function MobileAccountPreviewSheet({
  account,
  entries,
  onClose,
  onReceive,
  onEdit,
  onAdjust,
  onBlock,
  onUnblock,
  onArchive,
  onRestore,
  onDelete,
  onStatement,
  onFollowUp,
}: {
  account: EnrichedLedgerAccount;
  entries: LedgerEntry[];
  onClose: () => void;
  onReceive: (account: LedgerAccount) => void;
  onEdit: (account: LedgerAccount) => void;
  onAdjust: (account: LedgerAccount) => void;
  onBlock: (account: LedgerAccount) => void;
  onUnblock: (account: LedgerAccount) => void;
  onArchive: (account: LedgerAccount) => void;
  onRestore: (account: LedgerAccount) => void;
  onDelete: (account: LedgerAccount) => void;
  onStatement: (account: LedgerAccount) => void;
  onFollowUp: (account: LedgerAccount) => void;
}) {
  return (
    <BodyPortal>
      <div className="fixed inset-0 z-[99999] flex items-end bg-slate-950/55 p-0 backdrop-blur-sm lg:hidden">
        <div className="flex max-h-[88dvh] w-full flex-col overflow-hidden rounded-t-[30px] border border-slate-200/80 bg-white shadow-[0_-24px_80px_rgba(15,23,42,0.28)] dark:border-white/10 dark:bg-[#090d19]">
          <div className="flex shrink-0 items-center justify-between border-b border-slate-200/80 px-4 py-3 dark:border-white/10">
            <div className="min-w-0">
              <p className="text-xs font-semibold uppercase tracking-[0.14em] text-blue-600 dark:text-blue-300">
                Ledger Account
              </p>
              <p className="mt-0.5 max-w-[240px] truncate text-sm font-semibold text-slate-950 dark:text-white">
                {account.name}
              </p>
            </div>

            <button data-ledger-portal-close="true"
              type="button"
              onClick={onClose}
              className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl border border-slate-200 bg-slate-50 text-slate-500 transition hover:bg-slate-100 dark:border-white/10 dark:bg-white/[0.05] dark:text-white/60 dark:hover:bg-white/[0.08]"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          <div className="softzeno-scrollbar min-h-0 flex-1 overflow-y-auto overscroll-contain p-3 pb-[calc(env(safe-area-inset-bottom)+20px)] [-webkit-overflow-scrolling:touch]">
            <AccountPreview
              account={account}
              entries={entries}
              onReceive={onReceive}
              onEdit={onEdit}
              onAdjust={onAdjust}
              onBlock={onBlock}
              onUnblock={onUnblock}
              onArchive={onArchive}
              onRestore={onRestore}
              onDelete={onDelete}
              onStatement={onStatement}
              onFollowUp={onFollowUp}
              className="h-auto min-h-full overflow-visible rounded-[24px] border-0 shadow-none"
            />
          </div>
        </div>
      </div>
    </BodyPortal>
  );
}

function InlineSearchSelect({
  value,
  options,
  onChange,
  placeholder = "Search...",
  widthClass = "w-[150px]",
}: {
  value: string;
  options: string[];
  onChange: (value: string) => void;
  placeholder?: string;
  widthClass?: string;
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const wrapperRef = useRef<HTMLDivElement | null>(null);

  const filteredOptions = query.trim()
    ? options.filter((option) =>
        option.toLowerCase().includes(query.trim().toLowerCase()),
      )
    : options;

  function openDropdown() {
    setOpen(true);
    setQuery("");
  }

  function closeAndRestore() {
    setOpen(false);
    setQuery("");
  }

  function selectOption(option: string) {
    onChange(option);
    setOpen(false);
    setQuery("");
  }

  useEffect(() => {
    function handleOutside(event: MouseEvent) {
      if (wrapperRef.current && !wrapperRef.current.contains(event.target as Node)) {
        closeAndRestore();
      }
    }

    document.addEventListener("mousedown", handleOutside);
    return () => document.removeEventListener("mousedown", handleOutside);
  }, []);

  return (
    <div ref={wrapperRef} className={`relative ${widthClass}`}>
      <div
        onClick={openDropdown}
        className={`group flex h-11 ${widthClass} cursor-pointer items-center justify-between gap-2 rounded-2xl border px-3 transition ${
          open
            ? "border-blue-400 bg-blue-50 text-slate-900 dark:border-blue-400/35 dark:bg-blue-500/10 dark:text-white"
            : "border-slate-200 bg-white text-slate-600 hover:border-blue-300 hover:bg-blue-50/70 dark:border-white/10 dark:bg-[#101722]/95 dark:text-slate-300 dark:hover:border-blue-400/25 dark:hover:bg-blue-500/10 dark:hover:text-blue-200"
        }`}
      >
        <HydrationSafeInput
          type="text"
          value={open ? query : value}
          onFocus={openDropdown}
          onChange={(event) => {
            setQuery(event.target.value);
            setOpen(true);
          }}
          onKeyDown={(event) => {
            if (event.key === "Escape") {
              closeAndRestore();
            }

            if (event.key === "Enter" && filteredOptions[0]) {
              selectOption(filteredOptions[0]);
            }

            if (event.key === "Tab") {
              closeAndRestore();
            }
          }}
          placeholder={open ? placeholder : ""}
          autoComplete="off"
          spellCheck={false}
          className={`h-full min-w-0 flex-1 cursor-pointer bg-transparent text-sm font-medium outline-none placeholder:text-slate-400 focus:cursor-text dark:placeholder:text-white/25 ${
            open ? "text-slate-900 dark:text-white" : "text-slate-600 dark:text-slate-300"
          }`}
        />

        <ChevronDown
          className={`h-4 w-4 shrink-0 text-slate-400 transition group-hover:text-blue-500 dark:group-hover:text-blue-300 ${
            open ? "rotate-180" : ""
          }`}
        />
      </div>

      {open ? (
        <div className="absolute right-0 top-[calc(100%+8px)] z-50 w-[180px] overflow-hidden rounded-2xl border border-slate-200 bg-white p-2 shadow-[0_20px_60px_rgba(15,23,42,0.18)] dark:border-white/10 dark:bg-[#090d19]">
          <div className="softzeno-scrollbar max-h-52 overflow-y-auto overscroll-contain">
            {filteredOptions.length > 0 ? (
              filteredOptions.map((option) => (
                <button
                  key={option}
                  type="button"
                  onMouseDown={(event) => event.preventDefault()}
                  onClick={() => selectOption(option)}
                  className={`flex w-full cursor-pointer items-center justify-between rounded-xl px-3 py-2 text-left text-sm font-medium transition ${
                    value === option
                      ? "bg-blue-50 text-blue-700 dark:bg-blue-500/15 dark:text-blue-200"
                      : "text-slate-600 hover:bg-slate-50 dark:text-slate-300 dark:hover:bg-white/[0.055]"
                  }`}
                >
                  <span className="truncate">{option}</span>
                  {value === option ? <Check className="h-4 w-4" /> : null}
                </button>
              ))
            ) : (
              <div className="px-3 py-2 text-sm font-medium text-slate-400 dark:text-slate-400">
                No result found
              </div>
            )}
          </div>
        </div>
      ) : null}
    </div>
  );
}

function Badge({ className, children }: { className: string; children: ReactNode }) {
  return (
    <span className={`inline-flex w-max items-center rounded-full border px-2.5 py-1 text-[10px] font-semibold uppercase tracking-[0.08em] ${className}`}>
      {children}
    </span>
  );
}

function InfoPill({ label, value, strong = false }: { label: string; value: string; strong?: boolean }) {
  return (
    <div className="rounded-2xl border border-slate-200/80 bg-slate-50/80 p-3 dark:border-slate-700/60 dark:bg-[#0d1320]">
      <p className="text-[11px] font-black uppercase tracking-[0.12em] text-slate-400 dark:text-slate-500">{label}</p>
      <p className={`mt-1 truncate text-sm ${strong ? "font-black text-slate-950 dark:text-white" : "font-semibold text-slate-700 dark:text-slate-300"}`}>
        {value}
      </p>
    </div>
  );
}

function PrimaryButton({ icon, label, onClick }: { icon: ReactNode; label: string; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="inline-flex h-10 items-center justify-center gap-2 rounded-2xl border border-blue-500/20 bg-blue-600 px-5 text-sm font-black text-white shadow-[0_14px_34px_rgba(37,99,235,0.22)] transition hover:-translate-y-0.5 hover:border-blue-600 hover:bg-blue-700 active:scale-[0.98] dark:border-blue-400/25 dark:bg-blue-500 dark:text-white dark:hover:bg-blue-400"
    >
      {icon}
      {label}
    </button>
  );
}

function SecondaryButton({ icon, label, onClick }: { icon: ReactNode; label: string; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="inline-flex h-10 items-center justify-center gap-2 rounded-2xl border border-slate-200 bg-white px-4 text-sm font-bold text-slate-700 shadow-sm transition hover:-translate-y-0.5 hover:border-blue-300 hover:bg-blue-50 hover:text-blue-700 dark:border-white/[0.08] dark:bg-[#101722] dark:text-slate-300 dark:hover:border-blue-400/25 dark:hover:bg-blue-500/10 dark:hover:text-blue-200"
    >
      {icon}
      {label}
    </button>
  );
}

function ModalShell({
  title,
  description,
  children,
  footer,
  onClose,
  wide = false,
}: {
  title: string;
  description?: string;
  children: ReactNode;
  footer?: ReactNode;
  onClose: () => void;
  wide?: boolean;
}) {
  return (
    <BodyPortal>
      <div className="fixed inset-0 z-[99999] overflow-hidden bg-slate-950/50 backdrop-blur-sm">
        <div className="flex h-full min-h-0 items-end justify-center p-3 sm:items-center">
          <div
            className={`flex max-h-[calc(100dvh-24px)] w-full min-h-0 flex-col overflow-hidden rounded-[28px] border border-slate-200 bg-white shadow-[0_30px_90px_rgba(15,23,42,0.25)] dark:border-white/10 dark:bg-[#080b14] ${
              wide ? "max-w-3xl" : "max-w-xl"
            }`}
          >
            <div className="flex shrink-0 items-start justify-between gap-3 border-b border-slate-200/80 p-4 dark:border-white/10">
              <div className="min-w-0">
                <h2 className="text-lg font-semibold tracking-tight text-slate-950 dark:text-white">{title}</h2>
                {description ? <p className="mt-1 text-sm font-medium leading-5 text-slate-500 dark:text-slate-400">{description}</p> : null}
              </div>

              <button data-ledger-portal-close="true"
                type="button"
                onClick={onClose}
                className="flex h-9 w-9 shrink-0 items-center justify-center rounded-2xl border border-slate-200 text-slate-500 transition hover:bg-slate-100 dark:border-white/10 dark:text-slate-300 dark:hover:bg-white/[0.06]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="softzeno-scrollbar min-h-0 flex-1 overflow-y-auto overscroll-contain p-4 [-webkit-overflow-scrolling:touch]">{children}</div>

            {footer ? <div className="shrink-0 border-t border-slate-200/80 p-4 dark:border-white/10">{footer}</div> : null}
          </div>
        </div>
      </div>
    </BodyPortal>
  );
}

function Field({
  label,
  value,
  onChange,
  placeholder,
  type = "text",
  inputMode,
  maxLength,
  autoComplete = "off",
  name,
  id,
  readOnlyOnMount = false,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  type?: string;
  inputMode?: "text" | "numeric" | "decimal" | "tel" | "email" | "search";
  maxLength?: number;
  autoComplete?: string;
  name?: string;
  id?: string;
  readOnlyOnMount?: boolean;
}) {
  return (
    <label className="block">
      <span className="text-xs font-medium text-slate-500 dark:text-slate-400">
        {label}
      </span>

      <HydrationSafeInput
  id={id}
  name={name}
  type={type}
  readOnly={readOnlyOnMount}
  onFocus={(event) => {
    if (readOnlyOnMount) {
      event.currentTarget.readOnly = false;
    }
  }}
  inputMode={inputMode}
  value={value}
  maxLength={maxLength}
  autoComplete={autoComplete}
  spellCheck={false}
  onChange={(event) => onChange(event.target.value)}
  placeholder={placeholder}
  data-lpignore="true"
  data-form-type="other"
  className="mt-2 h-11 w-full rounded-2xl border border-slate-200 bg-slate-50 px-4 text-sm font-medium text-slate-900 outline-none transition placeholder:text-slate-400 focus:border-blue-400 dark:border-white/10 dark:bg-[#0d1320] dark:text-white dark:placeholder:text-white/25"
/>
    </label>
  );
}
function getAccountEditorCopy(type: LedgerType, mode: "create" | "edit") {
  if (type === "Supplier") {
    return {
      title: mode === "create" ? "New supplier account" : "Edit supplier account",
      description:
        "Create a supplier account for purchases, payable tracking, and supplier payments.",
      nameLabel: "Supplier Name",
      namePlaceholder: "Supplier or vendor name",
      limitLabel: "Payable Limit",
      limitHelp: "Maximum payable exposure allowed for this supplier.",
      submitLabel: mode === "create" ? "Create Supplier" : "Save Supplier",
      activeLabel: "Active Supplier",
      inactiveLabel: "Inactive Supplier",
      detailsTitle: "Supplier Details",
    };
  }

  if (type === "Staff") {
    return {
      title: mode === "create" ? "New staff ledger account" : "Edit staff ledger account",
      description: "Track staff meal credit, advances, and repayments.",
      nameLabel: "Staff Name",
      namePlaceholder: "Staff member name",
      limitLabel: "Staff Limit",
      limitHelp: "Maximum staff due or advance exposure allowed.",
      submitLabel: mode === "create" ? "Create Staff Account" : "Save Staff Account",
      activeLabel: "Active Staff Account",
      inactiveLabel: "Inactive Staff Account",
      detailsTitle: "Staff Details",
    };
  }

  return {
    title: mode === "create" ? "New customer credit account" : "Edit customer credit account",
    description: "Create a verified customer account for POS credit billing and collections.",
    nameLabel: "Customer Name",
    namePlaceholder: "Customer name",
    limitLabel: "Credit Limit",
    limitHelp: "Maximum POS credit allowed for this customer.",
    submitLabel: mode === "create" ? "Create Customer" : "Save Customer",
    activeLabel: "Active Customer",
    inactiveLabel: "Inactive Customer",
    detailsTitle: "Customer Details",
  };
}
function AccountEditorModal({
  editor,
  accounts,
  onClose,
  onPatch,
  onSave,
}: {
  editor: { mode: "create" | "edit"; form: AccountForm };
  accounts: LedgerAccount[];
  onClose: () => void;
  onPatch: (patch: Partial<AccountForm>) => void;
  onSave: () => void;
}) {
  const form = editor.form;
  const isEditMode = editor.mode === "edit";
  const copy = getAccountEditorCopy(form.type, editor.mode);
  const originalAccount = form.id ? accounts.find((account) => account.id === form.id) : undefined;
  const validation = validateAccountForm(form, accounts);
  const firstError = validation.errors[0];
  const hasChanges = editor.mode === "create" || isAccountFormChanged(form, originalAccount);
  const canSave = validation.isValid && hasChanges;

  const footerMessage = !validation.isValid
    ? firstError?.replace("Name", copy.nameLabel) || "Please check account details."
    : hasChanges
      ? "Ready to save."
      : "No changes made.";

  return (
    <ModalShell
      title={copy.title}
      description={copy.description}
      onClose={onClose}
      wide
      footer={
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <p
            className={`text-[11px] font-semibold ${
              canSave
                ? "text-emerald-600 dark:text-emerald-300"
                : validation.isValid
                  ? "text-slate-500 dark:text-slate-400"
                  : "text-red-600 dark:text-red-300"
            }`}
          >
            {footerMessage}
          </p>

          <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <button
              type="button"
              onClick={onClose}
              className="h-11 rounded-2xl border border-slate-200 px-5 text-sm font-semibold text-slate-700 transition hover:bg-slate-50 dark:border-white/10 dark:text-slate-300 dark:hover:bg-white/[0.055]"
            >
              Cancel
            </button>

            <button
              type="button"
              disabled={!canSave}
              onClick={onSave}
              className={`h-11 rounded-2xl border px-5 text-sm font-bold shadow-sm transition ${
                canSave
                  ? form.type === "Supplier"
                    ? "border-cyan-500/20 bg-cyan-600 text-white shadow-cyan-500/20 hover:bg-cyan-700 dark:border-cyan-400/25 dark:bg-cyan-500/90"
                    : form.type === "Staff"
                      ? "border-purple-500/20 bg-purple-600 text-white shadow-purple-500/20 hover:bg-purple-700 dark:border-purple-400/25 dark:bg-purple-500/90"
                      : "border-blue-500/20 bg-blue-600 text-white shadow-blue-500/20 hover:bg-blue-700 dark:border-blue-400/25 dark:bg-blue-500/90"
                  : "cursor-not-allowed border-slate-200 bg-slate-100 text-slate-400 shadow-none dark:border-white/10 dark:bg-white/[0.035] dark:text-white/25"
              }`}
            >
              {copy.submitLabel}
            </button>
          </div>
        </div>
      }
    >
      <div className="space-y-3">
        {!isEditMode ? (
          <section>
            <div className="grid grid-cols-3 gap-2">
              {(["Customer", "Staff", "Supplier"] as LedgerType[]).map((type) => {
                const selected = form.type === type;
                return (
                  <button
                    key={type}
                    type="button"
                    onClick={() => onPatch({ type })}
                    className={`h-14 rounded-2xl border px-3 text-left transition ${
                      selected
                        ? type === "Supplier"
                          ? "border-cyan-300 bg-cyan-50 text-cyan-800 dark:border-cyan-400/30 dark:bg-cyan-500/15 dark:text-cyan-100"
                          : type === "Staff"
                            ? "border-purple-300 bg-purple-50 text-purple-800 dark:border-purple-400/30 dark:bg-purple-500/15 dark:text-purple-100"
                            : "border-blue-300 bg-blue-50 text-blue-800 dark:border-blue-400/30 dark:bg-blue-500/15 dark:text-blue-100"
                        : "border-slate-200 bg-white text-slate-600 hover:border-blue-200 hover:bg-blue-50/50 dark:border-white/10 dark:bg-white/[0.04] dark:text-white/55 dark:hover:border-blue-400/20 dark:hover:bg-blue-500/10"
                    }`}
                  >
                    <p className="text-sm font-bold">{type}</p>
                    <p className="mt-0.5 truncate text-[11px] font-medium opacity-70">
                      {type === "Supplier"
                        ? "Payables"
                        : type === "Staff"
                          ? "Staff dues"
                          : "POS credit"}
                    </p>
                  </button>
                );
              })}
            </div>
          </section>
        ) : null}

        <section className="rounded-[22px] border border-slate-200 bg-white/80 p-3 dark:border-white/10 dark:bg-white/[0.035]">
          <div className="mb-3">
            <p className="text-xs font-black uppercase tracking-[0.16em] text-slate-400 dark:text-slate-400">
              {copy.detailsTitle}
            </p>
            <p className="mt-1 text-sm font-semibold text-slate-950 dark:text-white">
              Basic identity and contact information.
            </p>
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <Field
  label={copy.nameLabel}
  value={form.name}
  onChange={(value) => onPatch({ name: value })}
  placeholder={copy.namePlaceholder}
  autoComplete="new-password"
  name="softzeno_ledger_entity_title"
  id="softzeno-ledger-entity-title"
  readOnlyOnMount
/>

            <Field
  label="Phone Number"
  value={form.phone}
  onChange={(value) => onPatch({ phone: digitsOnly(value, 10) })}
  placeholder="10 digit contact number"
  inputMode="tel"
  maxLength={10}
  autoComplete="new-password"
  name="softzeno_ledger_contact_digits"
  id="softzeno-ledger-contact-digits"
  readOnlyOnMount
/>

            <div>
              <Field
  label={copy.limitLabel}
  value={form.creditLimit}
  onChange={(value) => onPatch({ creditLimit: numericText(value) })}
  placeholder="0"
  inputMode="numeric"
  autoComplete="new-password"
  name="softzeno_ledger_limit_value"
  id="softzeno-ledger-limit-value"
  readOnlyOnMount
/>
              <p className="mt-1.5 text-[11px] font-medium leading-4 text-slate-400 dark:text-white/30">
                {copy.limitHelp}
              </p>
            </div>

            <Field
  label="Email"
  value={form.email}
  onChange={(value) => onPatch({ email: value })}
  placeholder="optional"
  inputMode="email"
  autoComplete="new-password"
  name="softzeno_ledger_email_optional"
  id="softzeno-ledger-email-optional"
  readOnlyOnMount
/>

            <div className="sm:col-span-2">
              <Field
  label="Address"
  value={form.address}
  onChange={(value) => onPatch({ address: value })}
  placeholder="optional"
  autoComplete="new-password"
  name="softzeno_ledger_location_optional"
  id="softzeno-ledger-location-optional"
  readOnlyOnMount
/>
            </div>
          </div>

          <label className="mt-3 block">
            <span className="text-xs font-medium text-slate-500 dark:text-slate-400">
              Note
            </span>
            <textarea
              value={form.note}
              onChange={(event) => onPatch({ note: event.target.value })}
              placeholder={
                form.type === "Supplier"
                  ? "Supplier terms, delivery notes, payment preference..."
                  : form.type === "Staff"
                    ? "Staff credit note, department, advance terms..."
                    : "Customer credit note, billing preference..."
              }
              className="mt-2 min-h-24 w-full resize-none rounded-2xl border border-slate-200 bg-slate-50 px-4 py-3 text-sm font-medium text-slate-900 outline-none transition placeholder:text-slate-400 focus:border-blue-400 dark:border-white/10 dark:bg-[#0d1320] dark:text-white dark:placeholder:text-white/25"
            />
          </label>
        </section>

        <section className="flex items-center justify-between gap-3 rounded-[22px] border border-slate-200 bg-slate-50/80 p-3 dark:border-white/10 dark:bg-[#0d1320]">
  <div>
    <p className="text-sm font-bold text-slate-950 dark:text-white">
      Account Status
    </p>
    <p className="mt-0.5 text-xs font-medium text-slate-500 dark:text-slate-400">
      Inactive accounts stay in reports only.
    </p>
  </div>

  <button
    type="button"
    onClick={() => onPatch({ isActive: !form.isActive })}
    className={`inline-flex h-10 shrink-0 items-center justify-center rounded-2xl border px-4 text-sm font-bold transition ${
      form.isActive
        ? "border-emerald-200 bg-emerald-50 text-emerald-700 hover:bg-emerald-100 dark:border-emerald-400/20 dark:bg-emerald-500/10 dark:text-emerald-200 dark:hover:bg-emerald-500/15"
        : "border-red-200 bg-red-50 text-red-700 hover:bg-red-100 dark:border-red-400/20 dark:bg-red-500/10 dark:text-red-200 dark:hover:bg-red-500/15"
    }`}
  >
    {form.isActive ? copy.activeLabel : copy.inactiveLabel}
  </button>
</section>
      </div>
    </ModalShell>
  );
}

function ReceivePaymentModal({
  form,
  account,
  entries,
  onClose,
  onPatch,
  onSubmit,
}: {
  form: PaymentForm;
  account: LedgerAccount | null;
  entries: LedgerEntry[];
  onClose: () => void;
  onPatch: (patch: Partial<PaymentForm>) => void;
  onSubmit: () => void;
}) {
  const totals = account ? accountTotals(account.id, entries) : { balanceDue: 0 };
  const flow = account ? form.flow ?? getDefaultSettlementFlow(account.type) : form.flow;
  const copy = account
    ? getSettlementCopy(account.type, flow)
    : getSettlementCopy("Customer", flow);
  const amount = toNumber(form.amount);
  const after =
  amount > totals.balanceDue ? totals.balanceDue : Math.max(totals.balanceDue - amount, 0);
  const allocationPreview = account && amount > 0
    ? buildAutoPaymentAllocations({
        accountId: account.id,
        amount,
        entries,
        paymentEntryId: "PREVIEW-PAYMENT",
      })
    : { allocations: [], allocatedAmount: 0, unallocatedAmount: 0 };
  const canSubmit = amount > 0 && amount <= totals.balanceDue;

  return (
    <ModalShell
      title={copy.title}
      description={account ? `${account.name} Ã¢â‚¬Â¢ ${copy.descriptionPrefix} ${formatMoney(totals.balanceDue)}` : "Account not found"}
      onClose={onClose}
      wide={account?.type === "Supplier"}
      footer={
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <p className={`text-xs font-medium ${canSubmit ? "text-emerald-600 dark:text-emerald-300" : "text-red-600 dark:text-red-300"}`}>
            {canSubmit ? copy.readyText : copy.invalidText}
          </p>

          <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <button type="button" onClick={onClose} className="h-10 rounded-2xl border border-slate-200 px-4 text-sm font-medium text-slate-700 dark:border-white/10 dark:text-slate-300">
              Cancel
            </button>
            <button
              type="button"
              disabled={!canSubmit}
              onClick={onSubmit}
              className={`h-10 rounded-2xl border px-4 text-sm font-semibold shadow-sm ${
                canSubmit
                  ? "border-blue-500/20 bg-blue-600 text-white shadow-blue-500/20 dark:border-blue-400/25 dark:bg-blue-500/90"
                  : "cursor-not-allowed border-slate-200 bg-slate-100 text-slate-400 shadow-none dark:border-white/10 dark:bg-white/[0.035] dark:text-white/25"
              }`}
            >
              {copy.submitLabel}
            </button>
          </div>
        </div>
      }
    >
      {account ? (
        <div className="rounded-3xl border border-blue-200 bg-blue-50 p-4 dark:border-blue-400/20 dark:bg-blue-500/10">
          <div className="flex items-start justify-between gap-3">
            <div>
              <p className="text-sm font-bold text-blue-900 dark:text-blue-100">{account.name}</p>
              <p className="mt-1 text-xs font-medium text-blue-700/70 dark:text-blue-100/60">
                {account.type} Ã¢â‚¬Â¢ {copy.descriptionPrefix}: {formatMoney(totals.balanceDue)}
              </p>
            </div>
            <Badge className={typeClass(account.type)}>{account.type}</Badge>
          </div>

          {account.type === "Staff" ? (
            <p className="mt-3 text-xs font-medium leading-5 text-blue-700/75 dark:text-blue-100/60">
              Staff settlement currently records repayment against staff due. Salary deduction will connect to Payroll later.
            </p>
          ) : account.type === "Supplier" ? (
            <p className="mt-3 text-xs font-medium leading-5 text-blue-700/75 dark:text-blue-100/60">
              Supplier payment clears payable balance. Supplier invoice creation will come from Purchases later.
            </p>
          ) : null}
        </div>
      ) : null}

      <div className="grid gap-3 sm:grid-cols-2">
        <InfoPill label={copy.currentLabel} value={formatMoney(totals.balanceDue)} strong />
        <InfoPill label={copy.afterLabel} value={formatMoney(after)} strong />
        <Field label="Amount" value={form.amount} onChange={(value) => onPatch({ amount: numericText(value) })} placeholder="0" inputMode="numeric" />
        <Field label="Reference" value={form.reference} onChange={(value) => onPatch({ reference: value })} placeholder="optional" />
      </div>

      {account && amount > 0 ? (
        <div className="mt-3 rounded-3xl border border-slate-200 bg-slate-50 p-4 dark:border-white/10 dark:bg-[#0d1320]">
          <div className="flex items-start justify-between gap-3">
            <div>
              <p className="text-sm font-semibold text-slate-950 dark:text-white">Auto allocation</p>
              <p className="mt-1 text-xs font-medium text-slate-500 dark:text-slate-400">
                Oldest pending entries are cleared first. Manual allocation can be added later.
              </p>
            </div>
            <Badge className="border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-400/20 dark:bg-emerald-500/10 dark:text-emerald-300">
              {formatMoney(allocationPreview.allocatedAmount)}
            </Badge>
          </div>

          <div className="mt-3 space-y-2">
            {allocationPreview.allocations.length > 0 ? (
              allocationPreview.allocations.map((allocation) => (
                <div
                  key={allocation.id}
                  className="flex items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold dark:border-white/10 dark:bg-[#101722]/95"
                >
                  <span className="truncate text-slate-600 dark:text-slate-300">{allocation.targetReference}</span>
                  <span className="text-emerald-700 dark:text-emerald-300">{formatMoney(allocation.appliedAmount)}</span>
                </div>
              ))
            ) : (
              <p className="text-xs font-medium text-slate-500 dark:text-slate-400">No pending entries selected.</p>
            )}
          </div>
        </div>
      ) : null}

      <div className="mt-3">
        <span className="text-xs font-medium text-slate-500 dark:text-slate-400">Payment Method</span>
        <div className="mt-2 grid grid-cols-3 gap-2">
          {paymentMethods.map((method) => (
            <button
              key={method}
              type="button"
              onClick={() => onPatch({ method })}
              className={`h-11 rounded-2xl border text-xs font-medium transition ${
                form.method === method
                  ? "border-blue-300 bg-blue-50 text-blue-700 dark:border-blue-400/30 dark:bg-blue-500/15 dark:text-blue-200"
                  : "border-slate-200 bg-slate-50 text-slate-500 dark:border-white/10 dark:bg-[#0d1320] dark:text-slate-400"
              }`}
            >
              {method}
            </button>
          ))}
        </div>
      </div>

      <Field label="Note" value={form.note} onChange={(value) => onPatch({ note: value })} placeholder="optional" />
    </ModalShell>
  );
}

function AdjustmentModal({
  form,
  account,
  entries,
  onClose,
  onPatch,
  onSubmit,
}: {
  form: AdjustmentForm;
  account: LedgerAccount | null;
  entries: LedgerEntry[];
  onClose: () => void;
  onPatch: (patch: Partial<AdjustmentForm>) => void;
  onSubmit: () => void;
}) {
  const totals = account ? accountTotals(account.id, entries) : { balanceDue: 0 };
  const amount = toNumber(form.amount);
  const reason = form.reason.trim();
  const after = form.mode === "Debit" ? totals.balanceDue + amount : Math.max(totals.balanceDue - amount, 0);
  const canSubmit = Boolean(account) && amount > 0 && reason.length > 0;

  return (
    <ModalShell
      title="Manual adjustment"
      description="Admin-only correction for opening balance, approved write-off, migration correction, or settlement correction. Normal POS credit must come from POS bills."
      onClose={onClose}
      footer={
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <p className={`text-xs font-medium ${canSubmit ? "text-emerald-600 dark:text-emerald-300" : "text-red-600 dark:text-red-300"}`}>
            {canSubmit ? "Ready to save adjustment." : amount <= 0 ? "Enter an amount greater than 0." : "Reason is required for audit."}
          </p>

          <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <button
              type="button"
              onClick={onClose}
              className="h-10 rounded-2xl border border-slate-200 px-4 text-sm font-medium text-slate-700 transition hover:bg-slate-50 dark:border-white/10 dark:text-slate-300 dark:hover:bg-white/[0.055]"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={!canSubmit}
              onClick={onSubmit}
              className={`h-10 rounded-2xl border px-4 text-sm font-semibold shadow-sm transition ${
                canSubmit
                  ? "border-blue-500/20 bg-blue-600 text-white shadow-blue-500/20 hover:bg-blue-700 dark:border-blue-400/25 dark:bg-blue-500/90"
                  : "cursor-not-allowed border-slate-200 bg-slate-100 text-slate-400 shadow-none dark:border-white/10 dark:bg-white/[0.035] dark:text-white/25"
              }`}
            >
              Save Adjustment
            </button>
          </div>
        </div>
      }
    >
      <div className="rounded-2xl border border-amber-200 bg-amber-50/70 p-3 text-xs font-medium leading-5 text-amber-800 dark:border-amber-400/20 dark:bg-amber-500/10 dark:text-amber-200">
        Manual adjustment changes account balance without a POS bill. Use it only for migration opening balance, approved correction, write-off, or settlement correction.
      </div>

      <div className="mt-3 grid gap-3 sm:grid-cols-2">
        <InfoPill label="Current Due" value={formatMoney(totals.balanceDue)} strong />
        <InfoPill label="After Adjustment" value={formatMoney(after)} strong />
      </div>

      <div className="mt-3 grid gap-3 sm:grid-cols-2">
        <div>
          <span className="text-xs font-medium text-slate-500 dark:text-slate-400">Mode</span>
          <div className="mt-2 grid grid-cols-2 gap-2">
            {(["Debit", "Credit"] as const).map((mode) => (
              <button
                key={mode}
                type="button"
                onClick={() => onPatch({ mode })}
                className={`h-11 rounded-2xl border text-xs font-medium transition ${
                  form.mode === mode
                    ? "border-blue-300 bg-blue-50 text-blue-700 dark:border-blue-400/30 dark:bg-blue-500/15 dark:text-blue-200"
                    : "border-slate-200 bg-slate-50 text-slate-500 hover:bg-slate-100 dark:border-white/10 dark:bg-[#0d1320] dark:text-slate-400 dark:hover:bg-white/[0.055]"
                }`}
              >
                {mode}
              </button>
            ))}
          </div>
        </div>

        <Field label="Amount" value={form.amount} onChange={(value) => onPatch({ amount: numericText(value) })} placeholder="0" inputMode="numeric" />
        <Field label="Due Date" type="date" value={form.dueDate} onChange={(value) => onPatch({ dueDate: value })} />
        <Field label="Reference" value={form.reference} onChange={(value) => onPatch({ reference: value })} placeholder="optional" />
      </div>

      <Field label="Reason" value={form.reason} onChange={(value) => onPatch({ reason: value })} placeholder="Required audit reason" />
    </ModalShell>
  );
}

function BlockCreditModal({
  account,
  reason,
  onReasonChange,
  onClose,
  onSubmit,
}: {
  account: LedgerAccount | null;
  reason: string;
  onReasonChange: (reason: string) => void;
  onClose: () => void;
  onSubmit: () => void;
}) {
  const blockActionLabel = account
    ? getBlockActionLabel(account.type)
    : "Block Credit";

  const blockDescription = account
    ? account.type === "Supplier"
      ? `${account.name} will be placed on supplier hold and should not receive new purchases/payable entries until resolved.`
      : `${account.name} will not be allowed to receive new POS credit.`
    : "Account not found";

  return (
    <ModalShell
      title={blockActionLabel}
      description={blockDescription}
      onClose={onClose}
      footer={
        <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <button
            type="button"
            onClick={onClose}
            className="h-10 rounded-2xl border border-slate-200 px-4 text-sm font-medium text-slate-700 dark:border-white/10 dark:text-slate-300"
          >
            Cancel
          </button>

          <button
            type="button"
            onClick={onSubmit}
            disabled={!account}
            className="h-10 rounded-2xl bg-red-600 px-4 text-sm font-semibold text-white disabled:cursor-not-allowed disabled:bg-slate-300 disabled:text-slate-500 dark:disabled:bg-white/10 dark:disabled:text-white/30"
          >
            {blockActionLabel}
          </button>
        </div>
      }
    >
      <Field
        label="Reason"
        value={reason}
        onChange={onReasonChange}
        placeholder="Required reason"
      />
    </ModalShell>
  );
}

function ArchiveAccountModal({
  account,
  entries,
  reason,
  onReasonChange,
  onClose,
  onSubmit,
}: {
  account: LedgerAccount | null;
  entries: LedgerEntry[];
  reason: string;
  onReasonChange: (reason: string) => void;
  onClose: () => void;
  onSubmit: () => void;
}) {
  const totals = account ? accountTotals(account.id, entries) : { balanceDue: 0 };
  const historyCount = account ? entries.filter((entry) => entry.accountId === account.id).length : 0;
  const canArchive = Boolean(account && totals.balanceDue <= 0 && historyCount > 0 && reason.trim());

  return (
    <ModalShell
      title="Archive account"
      description={
        account
          ? `${account.name} will be hidden from active POS credit selection but kept for reports and statements.`
          : "Account not found"
      }
      onClose={onClose}
      footer={
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <p className={`text-xs font-medium ${canArchive ? "text-emerald-600 dark:text-emerald-300" : "text-red-600 dark:text-red-300"}`}>
            {totals.balanceDue > 0
              ? "Cannot archive account with unpaid balance."
              : historyCount === 0
                ? "Empty accounts should be deleted, not archived."
                : reason.trim()
                  ? "Ready to archive."
                  : "Archive reason is required."}
          </p>

          <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <button type="button" onClick={onClose} className="h-10 rounded-2xl border border-slate-200 px-4 text-sm font-medium text-slate-700 dark:border-white/10 dark:text-slate-300">
              Cancel
            </button>
            <button
              type="button"
              disabled={!canArchive}
              onClick={onSubmit}
              className={`h-10 rounded-2xl border px-4 text-sm font-semibold ${
                canArchive
                  ? "border-amber-500/20 bg-amber-600 text-white shadow-sm shadow-amber-500/20 hover:bg-amber-700 dark:border-amber-400/25 dark:bg-amber-500/90"
                  : "cursor-not-allowed border-slate-200 bg-slate-100 text-slate-400 dark:border-white/10 dark:bg-white/[0.035] dark:text-white/25"
              }`}
            >
              Archive Account
            </button>
          </div>
        </div>
      }
    >
      <div className="grid gap-3 sm:grid-cols-2">
        <InfoPill label="Balance" value={formatMoney(totals.balanceDue)} strong />
        <InfoPill label="Ledger Entries" value={String(historyCount)} />
      </div>

      <Field label="Archive Reason" value={reason} onChange={onReasonChange} placeholder="Required reason" />
    </ModalShell>
  );
}

function DeleteAccountModal({
  account,
  entries,
  confirmText,
  onConfirmTextChange,
  onClose,
  onSubmit,
}: {
  account: LedgerAccount | null;
  entries: LedgerEntry[];
  confirmText: string;
  onConfirmTextChange: (confirmText: string) => void;
  onClose: () => void;
  onSubmit: () => void;
}) {
  const totals = account ? accountTotals(account.id, entries) : { balanceDue: 0 };
  const historyCount = account ? entries.filter((entry) => entry.accountId === account.id).length : 0;
  const canDelete = Boolean(account && totals.balanceDue <= 0 && historyCount === 0 && confirmText === "DELETE");

  return (
    <ModalShell
      title="Delete empty account"
      description={
        account
          ? `${account.name} can be deleted only if it has zero balance and zero ledger entries.`
          : "Account not found"
      }
      onClose={onClose}
      footer={
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <p className={`text-xs font-medium ${canDelete ? "text-emerald-600 dark:text-emerald-300" : "text-red-600 dark:text-red-300"}`}>
            {totals.balanceDue > 0
              ? "Cannot delete account with unpaid balance."
              : historyCount > 0
                ? "Cannot delete account with ledger history. Archive it instead."
                : confirmText === "DELETE"
                  ? "Ready to delete empty account."
                  : "Type DELETE exactly to confirm."}
          </p>

          <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <button type="button" onClick={onClose} className="h-10 rounded-2xl border border-slate-200 px-4 text-sm font-medium text-slate-700 dark:border-white/10 dark:text-slate-300">
              Cancel
            </button>
            <button
              type="button"
              disabled={!canDelete}
              onClick={onSubmit}
              className={`h-10 rounded-2xl border px-4 text-sm font-semibold ${
                canDelete
                  ? "border-red-500/20 bg-red-600 text-white shadow-sm shadow-red-500/20 hover:bg-red-700 dark:border-red-400/25 dark:bg-red-500/90"
                  : "cursor-not-allowed border-slate-200 bg-slate-100 text-slate-400 dark:border-white/10 dark:bg-white/[0.035] dark:text-white/25"
              }`}
            >
              Delete Account
            </button>
          </div>
        </div>
      }
    >
      <div className="grid gap-3 sm:grid-cols-2">
        <InfoPill label="Balance" value={formatMoney(totals.balanceDue)} strong />
        <InfoPill label="Ledger Entries" value={String(historyCount)} />
      </div>

      <Field label="Confirmation" value={confirmText} onChange={onConfirmTextChange} placeholder="Type DELETE" autoComplete="off" />
    </ModalShell>
  );
}

function VoidEntryModal({
  entry,
  reason,
  onReasonChange,
  onClose,
  onSubmit,
}: {
  entry: LedgerEntry | null;
  reason: string;
  onReasonChange: (reason: string) => void;
  onClose: () => void;
  onSubmit: () => void;
}) {
  return (
    <ModalShell
      title="Void ledger entry"
      description={entry ? `${entry.reference} Ã¢â‚¬Â¢ ${entry.kind}` : "Entry not found"}
      onClose={onClose}
      footer={
        <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <button type="button" onClick={onClose} className="h-10 rounded-2xl border border-slate-200 px-4 text-sm font-medium text-slate-700 dark:border-white/10 dark:text-slate-300">
            Cancel
          </button>
          <button type="button" onClick={onSubmit} className="h-10 rounded-2xl bg-red-600 px-4 text-sm font-semibold text-white">
            Void Entry
          </button>
        </div>
      }
    >
      <Field label="Reason" value={reason} onChange={onReasonChange} placeholder="Required reason" />
    </ModalShell>
  );
}

function LedgerStatementView({
  account,
  entries,
  onClose,
  onExport,
  onPrintStatement,
  onVoid,
  onReprint,
}: {
  account: LedgerAccount;
  entries: LedgerEntry[];
  onClose: () => void;
  onExport: () => void;
  onPrintStatement: () => void;
  onVoid: (entry: LedgerEntry) => void;
  onReprint: (entry: LedgerEntry) => void;
}) {
  const accountLedgerEntries = entries
    .filter((entry) => entry.accountId === account.id)
    .sort((a, b) => b.date.localeCompare(a.date));

  const activeEntries = accountLedgerEntries.filter((entry) => !entry.isVoided);
  const creditBillEntries = accountLedgerEntries.filter((entry) => entry.kind === "POS Credit Bill");
const supplierPurchaseEntries = accountLedgerEntries.filter((entry) => entry.kind === "Supplier Purchase");
const paymentEntries = accountLedgerEntries.filter((entry) => entry.kind === "Payment");
  const adjustmentEntries = accountLedgerEntries.filter(
    (entry) =>
      entry.kind === "Manual Adjustment" ||
      entry.kind === "Opening Balance" ||
      entry.kind === "Correction",
  );

  const totals = accountTotals(account.id, entries);

  const overdueAmount = activeEntries
    .filter((entry) => entry.debit > 0 && entry.dueDate && entry.dueDate < DEMO_TODAY)
    .reduce((sum, entry) => sum + entry.debit - entry.credit, 0);

  const [selectedEntryId, setSelectedEntryId] = useState<string | null>(
    creditBillEntries.find((entry) => entry.billDetails)?.id ?? null,
  );

  const selectedBillEntry =
    creditBillEntries.find((entry) => entry.id === selectedEntryId && entry.billDetails) ??
    creditBillEntries.find((entry) => entry.billDetails) ??
    null;

  const selectedBill = selectedBillEntry?.billDetails;

  return (
    <BodyPortal>
      <div className="fixed inset-0 z-[99999] bg-slate-950/55 backdrop-blur-sm">
        <div className="grid h-full w-full grid-cols-1 overflow-hidden bg-slate-50 text-slate-950 dark:bg-[#070a12] dark:text-white xl:grid-cols-[minmax(0,1fr)_430px]">
          <section className="flex min-h-0 min-w-0 flex-col overflow-hidden border-r border-slate-200/80 dark:border-white/10">
            <header className="shrink-0 border-b border-slate-200/80 bg-white/90 px-4 py-3 backdrop-blur-xl dark:border-white/10 dark:bg-[#090d19]/95 sm:px-5">
              <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="inline-flex h-7 items-center rounded-full border border-blue-200 bg-blue-50 px-3 text-[11px] font-semibold uppercase tracking-[0.16em] text-blue-700 dark:border-blue-400/20 dark:bg-blue-500/10 dark:text-blue-300">
                      Account Statement
                    </span>

                    <Badge className={typeClass(account.type)}>{account.type}</Badge>
                  </div>

                  <h2 className="mt-2 truncate text-xl font-bold tracking-tight text-slate-950 dark:text-white">
                    {account.name}
                  </h2>

                  <p className="mt-1 text-sm font-medium text-slate-500 dark:text-slate-400">
                    {account.phone || "No phone"} Ã¢â‚¬Â¢ Balance {formatMoney(totals.balanceDue)}
                  </p>
                </div>

                <div className="flex shrink-0 flex-wrap gap-2 lg:justify-end">
                  <SecondaryButton icon={<Download className="h-4 w-4" />} label="Export" onClick={onExport} />
                  <SecondaryButton icon={<Printer className="h-4 w-4" />} label="Print Statement" onClick={onPrintStatement} />

                  <button data-ledger-portal-close="true"
                    type="button"
                    onClick={onClose}
                    className="inline-flex h-10 w-10 items-center justify-center rounded-2xl border border-slate-200 bg-white text-slate-500 transition hover:bg-slate-100 dark:border-white/10 dark:bg-[#101722]/95 dark:text-white/65 dark:hover:bg-white/[0.08]"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>
              </div>
            </header>

            <main className="softzeno-scrollbar min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 pb-8 pt-4 sm:px-5 [-webkit-overflow-scrolling:touch]">
              <div className="space-y-4">
                <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
                  <InfoPill
  label={account.type === "Supplier" ? "Total Purchases" : "Total Credit Bills"}
  value={formatMoney(
    account.type === "Supplier"
      ? supplierPurchaseEntries.reduce((sum, entry) => sum + entry.debit, 0)
      : creditBillEntries.reduce((sum, entry) => sum + entry.debit, 0),
  )}
/>
<InfoPill
  label={account.type === "Supplier" ? "Total Paid" : "Total Paid"}
  value={formatMoney(totals.totalCredit)}
/>
<InfoPill
  label={account.type === "Supplier" ? "Current Payable" : "Current Due"}
  value={formatMoney(totals.balanceDue)}
  strong
/>
                  <InfoPill label="Overdue Amount" value={formatMoney(Math.max(overdueAmount, 0))} />
                  <InfoPill
  label={account.type === "Supplier" ? "Payable Limit" : "Credit Limit"}
  value={formatMoney(account.creditLimit)}
/>
                  <InfoPill
                    label="Used"
                    value={`${account.creditLimit > 0 ? Math.round((totals.balanceDue / account.creditLimit) * 100) : 0}%`}
                  />
                </div>

                <section className="rounded-[28px] border border-slate-200/80 bg-white/88 p-4 shadow-sm shadow-slate-200/40 dark:border-white/[0.075] dark:bg-[#101722]/95 dark:shadow-none">
                  <div className="flex items-center justify-between gap-3">
                    <div>
                      <h3 className="text-sm font-semibold text-slate-950 dark:text-white">
  {account.type === "Supplier" ? "Purchase History" : "Credit Bill History"}
</h3>
<p className="mt-1 text-xs font-medium text-slate-500 dark:text-slate-400">
  {account.type === "Supplier"
    ? "Supplier purchase entries created from Inventory stock actions."
    : "POS credit bills with item-level billing details."}
</p>
                    </div>

                    <span className="rounded-full bg-blue-50 px-3 py-1 text-xs font-semibold text-blue-700 dark:bg-blue-500/10 dark:text-blue-300">
                      {account.type === "Supplier"
  ? `${supplierPurchaseEntries.length} purchases`
  : `${creditBillEntries.length} bills`}
                    </span>
                  </div>

                  <div className="mt-4 space-y-3">
                    {account.type === "Supplier" ? (
  supplierPurchaseEntries.length > 0 ? (
    supplierPurchaseEntries.map((entry) => {
      const paidAmount = getEntryPaidAmount(entry, entries);
      const remainingAmount = getEntryRemainingAmount(entry, entries);

      return (
        <div
          key={entry.id}
          className="rounded-2xl border border-slate-200 bg-slate-50/80 p-4 dark:border-white/10 dark:bg-[#0d1320]"
        >
          <div className="flex flex-col gap-3 lg:flex-row lg:items-start lg:justify-between">
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <p className="text-sm font-semibold text-slate-950 dark:text-white">
                  {entry.reference}
                </p>

                <Badge className="border-cyan-200 bg-cyan-50 text-cyan-700 dark:border-cyan-400/20 dark:bg-cyan-500/10 dark:text-cyan-200">
                  Supplier Purchase
                </Badge>
              </div>

              <p className="mt-1 text-xs font-medium text-slate-500 dark:text-slate-400">
                {formatDate(entry.date)} Ã¢â‚¬Â¢ {entry.handledBy}
              </p>

              <p className="mt-2 text-xs font-medium text-slate-500 dark:text-slate-400">
                {entry.description}
              </p>
            </div>

            <div className="text-left lg:text-right">
              <p className="text-sm font-semibold text-slate-950 dark:text-white">
                {formatMoney(entry.debit)}
              </p>

              <p className="mt-1 text-xs font-medium text-emerald-600 dark:text-emerald-300">
                Paid {formatMoney(paidAmount)}
              </p>

              <p className="mt-1 text-xs font-medium text-orange-600 dark:text-orange-300">
                Payable {formatMoney(remainingAmount)}
              </p>
            </div>
          </div>
        </div>
      );
    })
  ) : (
    <EmptyState
      title="No supplier purchases"
      description="This supplier does not have purchase history yet."
    />
  )
) : creditBillEntries.length > 0 ? (
  creditBillEntries.map((entry) => {
                        const bill = entry.billDetails;
                        const selected = selectedBillEntry?.id === entry.id;
                        const paidAmount = getEntryPaidAmount(entry, entries);
                        const remainingAmount = getEntryRemainingAmount(entry, entries);

                        return (
                          <div
                            key={entry.id}
                            className={`rounded-2xl border p-4 transition ${
                              selected
                                ? "border-blue-300 bg-blue-50 dark:border-blue-400/30 dark:bg-blue-500/[0.08]"
                                : "border-slate-200 bg-slate-50/80 hover:border-blue-200 dark:border-white/10 dark:bg-[#0d1320] dark:hover:border-blue-400/20"
                            }`}
                          >
                            <div className="flex flex-col gap-3 lg:flex-row lg:items-start lg:justify-between">
                              <div className="min-w-0">
                                <div className="flex flex-wrap items-center gap-2">
                                  <p className="text-sm font-semibold text-slate-950 dark:text-white">
                                    {bill?.billNumber ?? entry.reference}
                                  </p>

                                  {entry.isVoided ? (
                                    <Badge className="border-red-200 bg-red-50 text-red-700 dark:border-red-400/20 dark:bg-red-500/10 dark:text-red-200">
                                      Voided
                                    </Badge>
                                  ) : (
                                    <Badge className="border-orange-200 bg-orange-50 text-orange-700 dark:border-orange-400/20 dark:bg-orange-500/10 dark:text-orange-200">
                                      Credit Bill
                                    </Badge>
                                  )}
                                </div>

                                <p className="mt-1 text-xs font-medium text-slate-500 dark:text-slate-400">
                                  {bill ? formatDateTime(bill.closedAt) : formatDate(entry.date)}
                                  {" "}Ã¢â‚¬Â¢ Table {bill?.tableName ?? "-"}
                                  {" "}Ã¢â‚¬Â¢ {bill?.cashier ?? entry.handledBy}
                                </p>

                                <p className="mt-2 text-xs font-medium text-slate-500 dark:text-slate-400">
                                  {bill?.items.length ?? 0} items Ã¢â‚¬Â¢ KOT {bill?.kotNumbers.join(", ") || "-"}
                                </p>
                              </div>

                              <div className="text-left lg:text-right">
                                <p className="text-sm font-semibold text-slate-950 dark:text-white">
                                  {formatMoney(bill?.grandTotal ?? entry.debit)}
                                </p>

                                <p className="mt-1 text-xs font-medium text-emerald-600 dark:text-emerald-300">
                                  Paid {formatMoney(paidAmount)}
                                </p>

                                <p className="mt-1 text-xs font-medium text-orange-600 dark:text-orange-300">
                                  Remaining {formatMoney(remainingAmount)}
                                </p>
                              </div>
                            </div>

                            <div className="mt-4 flex flex-wrap gap-2">
                              <button
  type="button"
  disabled={!bill}
  onClick={() => {
    if (bill) setSelectedEntryId(entry.id);
  }}
  
                                className="inline-flex h-9 items-center justify-center rounded-2xl border border-blue-200 bg-blue-50 px-4 text-xs font-semibold text-blue-700 transition hover:bg-blue-100 dark:border-blue-400/20 dark:bg-blue-500/10 dark:text-blue-200 dark:hover:bg-blue-500/18"
                              >
                                View Bill
                              </button>

                              {bill ? (
                                <button
                                  type="button"
                                  onClick={() => onReprint(entry)}
                                  className="inline-flex h-9 items-center justify-center gap-2 rounded-2xl border border-slate-200 bg-white px-4 text-xs font-semibold text-slate-700 transition hover:border-blue-300 hover:bg-blue-50 hover:text-blue-700 dark:border-white/10 dark:bg-[#101722]/95 dark:text-slate-300 dark:hover:border-blue-400/25 dark:hover:bg-blue-500/10 dark:hover:text-blue-200"
                                >
                                  <Printer className="h-3.5 w-3.5" />
                                  Reprint
                                </button>
                              ) : null}

                              {!entry.isVoided ? (
                                <span className="inline-flex h-9 items-center justify-center rounded-2xl border border-amber-200 bg-amber-50 px-4 text-xs font-semibold text-amber-700 dark:border-amber-400/20 dark:bg-amber-500/10 dark:text-amber-200">
                                  Void from Billing only
                                </span>
                              ) : null}
                            </div>
                          </div>
                        );
                      })
                    ) : (
                      <EmptyState
                        title="No POS credit bills"
                        description="This account does not have any POS credit bill history yet."
                      />
                    )}
                  </div>
                </section>

                <section className="grid items-start gap-4 lg:grid-cols-2">
                  <StatementGroup
  title={account.type === "Supplier" ? "Supplier Payments" : "Payments"}
  description={
    account.type === "Supplier"
      ? "Payments made to this supplier."
      : "Collections received against this ledger account."
  }
  entries={paymentEntries}
  emptyTitle={account.type === "Supplier" ? "No supplier payments" : "No payments"}
  onVoid={onVoid}
/>

                  <StatementGroup
                    title="Adjustments"
                    description="Opening balance, corrections, and manual changes."
                    entries={adjustmentEntries}
                    emptyTitle="No adjustments"
                    onVoid={onVoid}
                  />
                </section>
              </div>
            </main>
          </section>

          <aside className="hidden min-h-0 min-w-0 bg-slate-50/80 p-4 dark:bg-[#070a12] xl:block">
            <section className="flex h-full min-h-0 flex-col overflow-hidden rounded-[28px] border border-slate-200/80 bg-white/90 shadow-sm shadow-slate-200/40 dark:border-white/[0.075] dark:bg-[#101722]/95 dark:shadow-none">
              {selectedBill && selectedBillEntry ? (
                <BillDetailPanel entry={selectedBillEntry} bill={selectedBill} entries={entries} onReprint={onReprint} />
              ) : (
                <div className="p-4">
                  <EmptyState
  title={account.type === "Supplier" ? "Supplier purchase details" : "Select a bill"}
  description={
    account.type === "Supplier"
      ? "Supplier purchase item-level details will connect here when inventory purchase details are stored."
      : "Choose a credit bill from the history list to view item-level details."
  }
/>
                </div>
              )}
            </section>
          </aside>
        </div>
      </div>
    </BodyPortal>
  );
}
function StatementGroup({
  title,
  description,
  entries,
  emptyTitle,
  onVoid,
}: {
  title: string;
  description: string;
  entries: LedgerEntry[];
  emptyTitle: string;
  onVoid: (entry: LedgerEntry) => void;
}) {
  return (
    <section className="rounded-[28px] border border-slate-200/80 bg-white/88 p-4 shadow-sm shadow-slate-200/40 dark:border-white/[0.075] dark:bg-[#101722]/95 dark:shadow-none">
      <div>
        <h3 className="text-sm font-semibold text-slate-950 dark:text-white">{title}</h3>
        <p className="mt-1 text-xs font-medium text-slate-500 dark:text-slate-400">{description}</p>
      </div>

      <div className="mt-4 space-y-2">
        {entries.length > 0 ? (
          entries.map((entry) => (
            <div
              key={entry.id}
              className={`rounded-2xl border p-3 ${
                entry.isVoided
                  ? "border-red-200 bg-red-50/70 opacity-75 dark:border-red-400/20 dark:bg-red-500/10"
                  : "border-slate-200 bg-slate-50/80 dark:border-white/10 dark:bg-[#0d1320]"
              }`}
            >
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="truncate text-sm font-semibold text-slate-950 dark:text-white">
                    {entry.reference} {entry.isVoided ? <span className="text-red-500">(Voided)</span> : null}
                  </p>

                  <p className="mt-1 text-xs font-medium text-slate-500 dark:text-slate-400">
                    {formatDate(entry.date)} Ã¢â‚¬Â¢ {entry.kind} Ã¢â‚¬Â¢ {entry.handledBy}
                  </p>

                  <p className="mt-1 text-xs font-semibold text-slate-500 dark:text-slate-400">
                    {entry.description}
                  </p>

                  {entry.allocations?.length ? (
                    <div className="mt-2 space-y-1">
                      {entry.allocations.map((allocation) => (
                        <p key={allocation.id} className="text-xs font-semibold text-emerald-600 dark:text-emerald-300">
                          Allocated to {allocation.targetReference}: {formatMoney(allocation.appliedAmount)}
                        </p>
                      ))}
                    </div>
                  ) : null}
                </div>

                <div className="shrink-0 text-right">
                  {entry.debit > 0 ? (
                    <p className="text-xs font-semibold text-orange-600 dark:text-orange-300">
                      Dr {formatMoney(entry.debit)}
                    </p>
                  ) : null}

                  {entry.credit > 0 ? (
                    <p className="mt-1 text-xs font-semibold text-emerald-600 dark:text-emerald-300">
                      Cr {formatMoney(entry.credit)}
                    </p>
                  ) : null}
                </div>
              </div>

              {!entry.isVoided ? (
                <button
                  type="button"
                  onClick={() => onVoid(entry)}
                  className="mt-3 inline-flex h-8 items-center rounded-xl border border-red-200 px-3 text-xs font-medium text-red-700 transition hover:bg-red-600 hover:text-white dark:border-red-400/20 dark:text-red-200"
                >
                  Void
                </button>
              ) : (
                <p className="mt-2 text-xs font-medium text-red-600 dark:text-red-300">
                  Reason: {entry.voidReason || "No reason"}
                </p>
              )}
            </div>
          ))
        ) : (
          <EmptyState title={emptyTitle} description="No records found in this section." />
        )}
      </div>
    </section>
  );
}

function BillDetailPanel({
  entry,
  bill,
  entries,
  onReprint,
}: {
  entry: LedgerEntry;
  bill: LedgerBillDetails;
  entries: LedgerEntry[];
  onReprint: (entry: LedgerEntry) => void;
}) {
  const paidAmount = getEntryPaidAmount(entry, entries);
  const remainingAmount = getEntryRemainingAmount(entry, entries);
  const allocatedAmount = getEntryAllocatedAmount(entry, entries);

  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
      <div className="shrink-0 border-b border-slate-200/80 p-4 dark:border-white/10">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <p className="text-xs font-semibold text-slate-400 dark:text-slate-400">
              Selected Bill
            </p>

            <h3 className="mt-2 truncate text-lg font-semibold text-slate-950 dark:text-white">
              {bill.billNumber}
            </h3>

            <p className="mt-1 text-xs font-medium text-slate-500 dark:text-slate-400">
              {bill.invoiceNumber} Ã¢â‚¬Â¢ {bill.tableName ?? "No table"}
            </p>
          </div>

          <button
            type="button"
            onClick={() => onReprint(entry)}
            className="inline-flex h-9 shrink-0 items-center justify-center gap-2 rounded-2xl border border-blue-200 bg-blue-50 px-3 text-xs font-semibold text-blue-700 transition hover:bg-blue-100 dark:border-blue-400/20 dark:bg-blue-500/10 dark:text-blue-200 dark:hover:bg-blue-500/18"
          >
            <Printer className="h-3.5 w-3.5" />
            Reprint
          </button>
        </div>
      </div>

      <div className="softzeno-scrollbar min-h-0 flex-1 overflow-y-auto overscroll-contain p-4 pb-8 [-webkit-overflow-scrolling:touch]">
        <div className="grid grid-cols-2 gap-2">
          <InfoPill label="Fiscal Year" value={bill.fiscalYear} />
          <InfoPill label="Terminal" value={bill.terminalId} />
          <InfoPill label="CBMS" value={bill.cbmsStatus} />
          <InfoPill label="Invoice Type" value={bill.invoiceType} />
          <InfoPill label="Paid" value={formatMoney(paidAmount)} />
          <InfoPill label="Remaining" value={formatMoney(remainingAmount)} strong />
          <InfoPill label="Allocated" value={formatMoney(allocatedAmount)} />
          <InfoPill label="Cashier" value={bill.cashier} />
          <InfoPill label="Server" value={bill.server ?? "-"} />
          <InfoPill label="Opened" value={formatDateTime(bill.openedAt)} />
          <InfoPill label="Closed" value={formatDateTime(bill.closedAt)} />
        </div>

        <div className="mt-4 rounded-2xl border border-slate-200/80 dark:border-white/10">
          <div className="border-b border-slate-200/80 px-3 py-2 dark:border-white/10">
            <p className="text-xs font-semibold text-slate-500 dark:text-slate-400">
              Bill Items
            </p>
          </div>

          <div className="divide-y divide-slate-200/80 dark:divide-white/10">
            {bill.items.map((item) => (
              <div
                key={item.id}
                className="grid grid-cols-[minmax(0,1fr)_48px_80px] gap-2 px-3 py-3 text-sm"
              >
                <div className="min-w-0">
                  <p className="truncate font-semibold text-slate-950 dark:text-white">
                    {item.name}
                  </p>
                  <p className="mt-0.5 text-xs font-semibold text-slate-500 dark:text-slate-500">
                    {item.category ?? "Item"} {item.kotNumber ? `Ã¢â‚¬Â¢ ${item.kotNumber}` : ""}
                  </p>
                </div>

                <p className="text-center font-medium text-slate-600 dark:text-white/60">
                  Ãƒâ€”{item.qty}
                </p>

                <p className="text-right font-semibold text-slate-950 dark:text-white">
                  {formatMoney(item.amount)}
                </p>
              </div>
            ))}
          </div>
        </div>

        <div className="mt-4 space-y-2 rounded-2xl border border-slate-200/80 bg-slate-50/70 p-3 dark:border-white/10 dark:bg-[#0d1320]">
          <BillTotalRow label="Gross Total" value={bill.grossTotal} />
          <BillTotalRow label="Taxable Subtotal" value={bill.taxableSubtotal} />
          <BillTotalRow label="Discount" value={bill.discountAmount} />
          <BillTotalRow label="VAT Included 13%" value={bill.vatIncluded} />
          <BillTotalRow label="Grand Total" value={bill.grandTotal} strong />
          <BillTotalRow label="Paid" value={bill.paidAmount} success />
          <BillTotalRow label="Credit Amount" value={bill.creditAmount} danger strong />
        </div>

        <div className="mt-4 rounded-2xl border border-slate-200/80 bg-slate-50/70 p-3 dark:border-white/10 dark:bg-[#0d1320]">
          <p className="text-xs font-semibold text-slate-500 dark:text-slate-400">
            Print Audit
          </p>

          <p className="mt-2 text-sm font-medium text-slate-700 dark:text-slate-300">
            Reprint count: <strong>{safeNumber(bill.reprintCount, 0)}</strong>
          </p>

          <p className="mt-1 text-xs font-semibold text-slate-500 dark:text-slate-400">
            Last printed: {bill.lastPrintedAt ? formatDateTime(bill.lastPrintedAt) : "Not reprinted yet"}
          </p>
        </div>
      </div>
    </div>
  );
}

function BillTotalRow({
  label,
  value,
  strong = false,
  success = false,
  danger = false,
}: {
  label: string;
  value: number;
  strong?: boolean;
  success?: boolean;
  danger?: boolean;
}) {
  return (
    <div className="flex items-center justify-between gap-3 text-sm">
      <span className="font-medium text-slate-500 dark:text-slate-400">{label}</span>
      <span
        className={`font-semibold ${
          success
            ? "text-emerald-600 dark:text-emerald-300"
            : danger
              ? "text-orange-600 dark:text-orange-300"
              : strong
                ? "text-slate-950 dark:text-white"
                : "text-slate-700 dark:text-slate-300"
        }`}
      >
        {formatMoney(value)}
      </span>
    </div>
  );
}

function EmptyState({ title, description }: { title: string; description: string }) {
  return (
    <div className="rounded-2xl border border-dashed border-slate-200 bg-slate-50/70 p-5 text-center dark:border-white/10 dark:bg-[#0d1320]">
      <p className="text-sm font-semibold text-slate-950 dark:text-white">{title}</p>
      <p className="mt-1 text-xs font-medium leading-5 text-slate-500 dark:text-slate-400">{description}</p>
    </div>
  );
}
function StatementPrintOptionsModal({
  options,
  account,
  onClose,
  onPatch,
  onPrint,
}: {
  options: StatementPrintOptions;
  account: LedgerAccount | null;
  onClose: () => void;
  onPatch: (patch: Partial<StatementPrintOptions>) => void;
  onPrint: () => void;
}) {
  return (
    <ModalShell
      title="Print statement"
      description={
        account
          ? `${account.name} Ã¢â‚¬Â¢ choose statement size and detail level.`
          : "Account not found"
      }
      onClose={onClose}
      footer={
        <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <button
            type="button"
            onClick={onClose}
            className="h-10 rounded-2xl border border-slate-200 px-4 text-sm font-medium text-slate-700 dark:border-white/10 dark:text-slate-300"
          >
            Cancel
          </button>

          <button
            type="button"
            disabled={!account}
            onClick={onPrint}
            className="h-10 rounded-2xl border border-blue-500/20 bg-blue-600 px-4 text-sm font-semibold text-white shadow-sm shadow-blue-500/20 disabled:cursor-not-allowed disabled:border-slate-200 disabled:bg-slate-100 disabled:text-slate-400 dark:border-blue-400/25 dark:bg-blue-500/90 dark:disabled:border-white/10 dark:disabled:bg-white/[0.035] dark:disabled:text-white/25"
          >
            Print Statement
          </button>
        </div>
      }
    >
      <div className="space-y-4">
        <section>
          <p className="text-xs font-semibold uppercase tracking-[0.14em] text-slate-400 dark:text-slate-400">
            Print Size
          </p>

          <div className="mt-2 grid grid-cols-2 gap-2">
            {(["Thermal", "A4"] as StatementPrintSize[]).map((size) => (
              <button
                key={size}
                type="button"
                onClick={() => onPatch({ size })}
                className={`h-16 rounded-2xl border px-4 text-left transition ${
                  options.size === size
                    ? "border-blue-300 bg-blue-50 text-blue-800 dark:border-blue-400/30 dark:bg-blue-500/15 dark:text-blue-100"
                    : "border-slate-200 bg-slate-50 text-slate-600 hover:border-blue-200 hover:bg-blue-50/50 dark:border-white/10 dark:bg-[#0d1320] dark:text-slate-300"
                }`}
              >
                <p className="text-sm font-bold">{size}</p>
                <p className="mt-1 text-xs font-medium opacity-70">
                  {size === "Thermal" ? "Receipt printer" : "Full page report"}
                </p>
              </button>
            ))}
          </div>
        </section>

        <section>
          <p className="text-xs font-semibold uppercase tracking-[0.14em] text-slate-400 dark:text-slate-400">
            Statement Detail
          </p>

          <div className="mt-2 grid grid-cols-2 gap-2">
            {(["Summary", "Detailed"] as StatementPrintDetail[]).map((detail) => (
              <button
                key={detail}
                type="button"
                onClick={() => onPatch({ detail })}
                className={`h-16 rounded-2xl border px-4 text-left transition ${
                  options.detail === detail
                    ? "border-emerald-300 bg-emerald-50 text-emerald-800 dark:border-emerald-400/30 dark:bg-emerald-500/15 dark:text-emerald-100"
                    : "border-slate-200 bg-slate-50 text-slate-600 hover:border-emerald-200 hover:bg-emerald-50/50 dark:border-white/10 dark:bg-[#0d1320] dark:text-slate-300"
                }`}
              >
                <p className="text-sm font-bold">{detail}</p>
                <p className="mt-1 text-xs font-medium opacity-70">
                  {detail === "Detailed"
                    ? "Include bill items"
                    : "Only bill totals"}
                </p>
              </button>
            ))}
          </div>
        </section>
      </div>
    </ModalShell>
  );
}
function LogsDrawer({ logs, onClose }: { logs: LedgerLog[]; onClose: () => void }) {
  return (
    <BodyPortal>
      <div className="fixed inset-0 z-[99999] bg-slate-950/50 backdrop-blur-sm">
        <div className="ml-auto flex h-full w-full max-w-xl flex-col border-l border-slate-200 bg-white shadow-[0_30px_90px_rgba(15,23,42,0.25)] dark:border-white/10 dark:bg-[#080b14]">
          <div className="flex items-start justify-between gap-3 border-b border-slate-200/80 p-4 dark:border-white/10">
            <div>
              <h2 className="text-lg font-semibold text-slate-950 dark:text-white">Ledger Logs</h2>
              <p className="mt-1 text-sm font-medium text-slate-500 dark:text-slate-400">Recent account and credit control activity.</p>
            </div>
            <button data-ledger-portal-close="true" type="button" onClick={onClose} className="flex h-9 w-9 items-center justify-center rounded-2xl border border-slate-200 text-slate-500 dark:border-white/10 dark:text-slate-300">
              <X className="h-4 w-4" />
            </button>
          </div>

          <div className="softzeno-scrollbar flex-1 overflow-y-auto overscroll-contain p-4 [-webkit-overflow-scrolling:touch]">
            <div className="space-y-2">
              {logs.map((log) => (
                <div key={log.id} className="rounded-2xl border border-slate-200 bg-slate-50 p-3 dark:border-white/10 dark:bg-[#0d1320]">
                  <p className="text-sm font-semibold text-slate-950 dark:text-white">{log.action}</p>
                  <p className="mt-1 text-xs font-medium text-slate-500 dark:text-slate-400">
                    {log.accountName} Ã¢â‚¬Â¢ {log.time}
                  </p>
                  <p className="mt-2 text-sm leading-5 text-slate-600 dark:text-white/60">{log.message}</p>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
    </BodyPortal>
  );
}

function ConfirmModal({ action, onClose }: { action: NonNullable<ConfirmAction>; onClose: () => void }) {
  const toneClass = {
    blue: "bg-blue-500/10 text-blue-700 dark:text-blue-300",
    green: "bg-emerald-500/10 text-emerald-700 dark:text-emerald-300",
    amber: "bg-amber-500/10 text-amber-700 dark:text-amber-300",
    red: "bg-red-500/10 text-red-700 dark:text-red-300",
  }[action.tone ?? "blue"];

  return (
    <ModalShell
      title={action.title}
      description={action.message}
      onClose={onClose}
      footer={
        <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <button type="button" onClick={onClose} className="h-10 rounded-2xl border border-slate-200 px-4 text-sm font-medium text-slate-700 dark:border-white/10 dark:text-slate-300">
            Cancel
          </button>
          <button type="button" onClick={action.onConfirm} className="h-10 rounded-2xl border border-blue-500/20 bg-blue-600 px-4 text-sm font-semibold text-white shadow-sm shadow-blue-500/20 dark:border-blue-400/25 dark:bg-blue-500/90">
            {action.confirmLabel ?? "Confirm"}
          </button>
        </div>
      }
    >
      <div className={`inline-flex rounded-2xl p-4 ${toneClass}`}>
        <AlertTriangle className="h-5 w-5" />
      </div>

      {action.details?.length ? (
        <div className="mt-4 space-y-2">
          {action.details.map((detail) => (
            <div key={detail.label} className="flex items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-slate-50 px-4 py-3 dark:border-white/10 dark:bg-[#0d1320]">
              <span className="text-xs font-medium text-slate-400 dark:text-white/30">{detail.label}</span>
              <span
                className={`text-right text-sm font-semibold ${
                  detail.tone === "success"
                    ? "text-emerald-600 dark:text-emerald-300"
                    : detail.tone === "warning"
                      ? "text-amber-600 dark:text-amber-300"
                      : detail.tone === "danger"
                        ? "text-red-600 dark:text-red-300"
                        : "text-slate-950 dark:text-white"
                }`}
              >
                {detail.value}
              </span>
            </div>
          ))}
        </div>
      ) : null}
    </ModalShell>
  );
}