"use client";
import {
  AlertTriangle,
  Banknote,
  CheckCircle2,
  ChevronDown,
  CreditCard,
  Eye,
  FileSpreadsheet,
  Landmark,
  LockKeyhole,
  Printer,
  QrCode,
  ReceiptText,
  RefreshCcw,
  RotateCcw,
  Search,
  ShieldCheck,
  SplitSquareHorizontal,
  Trash2,
  WalletCards,
  X,
} from "lucide-react";
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
  type InputHTMLAttributes,
  type ReactNode,
  type WheelEvent,
} from "react";
import { createPortal } from "react-dom";
import { api } from "../../services/api";
import {
  ModalFooterActions,
  ModalInfoGrid,
  ModalWarning,
  ProfessionalModal,
} from "../../components/ui";
/* ─── Local types ─────────────────────────────────────────────────────────── */
type PaymentView =
  | "Payments"
  | "Cash Drawer"
  | "Settlement"
  | "Audit"
  | "Reports";
type PaymentMethod = "Cash" | "QR" | "Card" | "Credit" | "Mixed";
type PaymentSource =
  | "POS Invoice"
  | "Ledger Collection"
  | "Supplier Payment"
  | "Staff Settlement"
  | "Manual";
type PaymentStatus =
  | "Pending"
  | "Completed"
  | "Voided"
  | "Refunded"
  | "Partially Settled"
  | "Settled"
  | "Failed";
type SettlementStatus =
  | "Not Required"
  | "Pending"
  | "Processing"
  | "Partially Settled"
  | "Settled"
  | "Failed"
  | "Disputed";
type PaymentProvider =
  | "eSewa"
  | "Khalti"
  | "Fonepay"
  | "IME Pay"
  | "Bank QR"
  | "Card POS"
  | "Other";
type PaymentDirection = "Cash In" | "Cash Out" | "No Cash Impact";
type CashMovementModalType = "Cash In" | "Cash Out";
type SourceBillPending = {
  payment: PaymentRecord;
  reason: string;
};
type PosBillReceipt = {
  billType: string;
  label: string;
  sourceReference: string;
  paymentReceipt: {
    id: string;
    receiptNumber: string;
    method: string;
    amount: number | string;
    receivedAmount?: number | string;
    changeReturn?: number | string;
    settlementStatus: string;
    receivedBy?: string;
    receivedAt: string;
  };
  invoice: {
    id: string;
    invoiceNumber?: string | number;
    invoiceCode?: string;
    status: string;
    fiscalYear?: string;
    finalizedAt?: string | null;
    customerName?: string | null;
    customerPhone?: string | null;
    customerPanOrVat?: string | null;
    tableName?: string | null;
    orderNumber?: string | null;
    orderId?: string | null;
    createdBy?: string | null;
  };
  items: {
    id: string;
    name: string;
    description?: string | null;
    quantity: number | string;
    rate: number | string;
    total: number | string;
    taxableAmount?: number | string;
    nonTaxableAmount?: number | string;
    vatAmount?: number | string;
    vatIncluded?: boolean;
  }[];
  totals: {
    subtotal: number | string;
    taxableAmount?: number | string;
    nonTaxableAmount?: number | string;
    discount: number | string;
    serviceCharge: number | string;
    tax: number | string;
    grandTotal: number | string;
    paidAmount: number | string;
    dueAmount: number | string;
  };
  payments: {
    paymentReceiptId?: string;
    receiptNumber?: string;
    method: string;
    amount: number | string;
    referenceNumber?: string | null;
    provider?: string | null;
    bankName?: string | null;
    settlementStatus?: string | null;
    receivedAt?: string;
  }[];
  paymentSummary: {
    cash: number | string;
    qr: number | string;
    card: number | string;
    credit: number | string;
    paidAmount: number | string;
    dueAmount: number | string;
    status: string;
  };
};
type SourceBillModalState = {
  payment: PaymentRecord;
  receipt?: PosBillReceipt;
  isLoading: boolean;
  error?: string | null;
};
type TopPaymentAction = "export" | "print" | "settle";
type PrintMode = "thermal" | "a4";
type CashDrawerConfirmAction =
  | { type: "open-drawer" }
  | { type: "print-statement" }
  | { type: "print-voucher"; movement: CashDrawerMovement };
type CashDateFilter = "Today" | "This Week" | "This Month" | "All" | "Custom";
type SelectOption<T extends string> = {
  label: string;
  value: T;
};
type PaymentPart = {
  id: string;
  method: Exclude<PaymentMethod, "Credit" | "Mixed">;
  amount: number;
  referenceNumber?: string;
  provider?: PaymentProvider;
  bankName?: string;
};
type PaymentRecord = {
  id: string;
  receiptNumber: string;
  source: PaymentSource;
  sourceReference: string;
  accountId?: string;
  accountName?: string;
  method: PaymentMethod;
  amount: number;
  receivedAmount?: number;
  changeReturn?: number;
  referenceNumber?: string;
  provider?: PaymentProvider;
  bankName?: string;
  terminalId?: string;
  status: PaymentStatus;
  settlementStatus: SettlementStatus;
  receivedBy: string;
  receivedAt: string;
  cashSessionId?: string;
  parts?: PaymentPart[];
  settlementBatchId?: string;
  settlementReference?: string;
  settledAt?: string;
  settledBy?: string;
  settlementNote?: string;
  voidReason?: string;
  voidedBy?: string;
  voidedAt?: string;
  refundReason?: string;
  refundedBy?: string;
  refundedAt?: string;
  refundedAmount?: number;
  note?: string;
};
type BackendPendingAction =
  | "refund"
  | "void"
  | "settlement"
  | "cash-drawer"
  | "audit"
  | "settings";
type BackendPendingModalState = {
  title: string;
  message: string;
  action: BackendPendingAction;
};
type PaymentAuditLogRecord = {
  id: string;
  businessId?: string;
  userId?: string | null;
  userName?: string | null;
  action: string;
  entityType: string;
  entityId: string;
  reason?: string | null;
  beforeData?: unknown;
  afterData?: unknown;
  createdAt: string;
};
/* ─── Local portal/input helpers ──────────────────────────────────────────── */
function BodyPortal({ children }: { children: ReactNode }) {
  const [mounted, setMounted] = useState(false);
  useEffect(() => {
    setMounted(true);
  }, []);
  if (!mounted || typeof document === "undefined") return null;
  return createPortal(children, document.body);
}
type HydrationSafeInputProps = InputHTMLAttributes<HTMLInputElement>;
function HydrationSafeInput(props: HydrationSafeInputProps) {
  const handleWheel = (event: WheelEvent<HTMLInputElement>) => {
    if (props.type === "number") {
      event.preventDefault();
      event.currentTarget.blur();
      return;
    }
    props.onWheel?.(event);
  };
  return <input {...props} onWheel={handleWheel} />;
}
/* ─── Backend API wrapper ─────────────────────────────────────────────────── */
type BackendPaymentPart = {
  id: string;
  method: string;
  amount: number | string;
  referenceNumber?: string | null;
  provider?: string | null;
  bankName?: string | null;
};
type BackendPaymentReceipt = {
  id: string;
  receiptNumber: string;
  source: string;
  sourceReference: string;
  accountId?: string | null;
  accountName?: string | null;
  method: string;
  amount: number | string;
  receivedAmount?: number | string | null;
  changeReturn?: number | string | null;
  referenceNumber?: string | null;
  provider?: string | null;
  bankName?: string | null;
  terminalId?: string;
  status: string;
  settlementStatus: string;
  receivedByName: string;
  receivedAt: string;
  cashSessionId?: string | null;
  parts?: BackendPaymentPart[];
  settlementBatchId?: string | null;
  settlementReference?: string | null;
  settledAt?: string | null;
  settledByName?: string | null;
  settlementNote?: string | null;
  voidReason?: string | null;
  voidedById?: string | null;
  voidedAt?: string | null;
  refundReason?: string | null;
  refundedById?: string | null;
  refundedAt?: string | null;
  refundedAmount?: number | string | null;
};
type BackendCashSession = {
  id: string;
  sessionNumber: string;
  status: "OPEN" | "CLOSED" | string;
  terminalId?: string | null;
  openingCash: number | string;
  expectedCash: number | string;
  countedCash?: number | string | null;
  cashIn?: number | string | null;
  cashOut?: number | string | null;
  difference?: number | string | null;
  openedAt: string;
  closedAt?: string | null;
  openedByName?: string | null;
};
type BackendCashMovement = {
  id: string;
  businessId?: string;
  cashSessionId: string;
  direction: string;
  sourceReference?: string | null;
  amount: number | string;
  note?: string | null;
  userId?: string | null;
  userName?: string | null;
  createdAt: string;
  updatedAt?: string | null;
};
type CashDrawerMovement = {
  id: string;
  cashSessionId: string;
  direction: CashMovementModalType;
  amount: number;
  reason: string;
  counterpartyName?: string;
  referenceNumber?: string;
  note?: string;
  userName?: string;
  createdAt: string;
};
type CreateCashMovementPayload = {
  direction: CashMovementModalType;
  amount: number;
  reason: string;
  counterpartyName?: string;
  referenceNumber?: string;
  note?: string;
};
function toApiArray<T>(value: unknown): T[] {
  if (Array.isArray(value)) return value as T[];
  if (value && typeof value === "object") {
    const record = value as Record<string, unknown>;
    if (Array.isArray(record.data)) return record.data as T[];
    if (Array.isArray(record.items)) return record.items as T[];
    if (Array.isArray(record.results)) return record.results as T[];
    if (Array.isArray(record.payments)) return record.payments as T[];
    if (Array.isArray(record.sessions)) return record.sessions as T[];
  }
  return [];
}
const softzenoApi = api;
/* ─── Payment helpers ─────────────────────────────────────────────────────── */
function roundMoney(value: number | string | null | undefined) {
  const numericValue = toNumber(value);
  return Math.round((numericValue + Number.EPSILON) * 100) / 100;
}
function blurActiveElement() {
  if (typeof document === "undefined") return;
  const activeElement = document.activeElement;
  if (activeElement instanceof HTMLElement) {
    activeElement.blur();
  }
}

function formatMoney(value: number | string | null | undefined) {
  const numericValue = toNumber(value);
  return `Rs. ${numericValue.toLocaleString("en-IN", {
    maximumFractionDigits: 2,
  })}`;
}
function toNumber(value: string | number | null | undefined, fallback = 0) {
  const parsed = typeof value === "number" ? value : Number(value ?? fallback);
  if (Number.isNaN(parsed)) return fallback;
  return parsed;
}
function toPositiveNumber(
  value: string | number | null | undefined,
  fallback = 0,
) {
  return Math.max(toNumber(value, fallback), 0);
}
function asString(value: unknown) {
  return String(value ?? "");
}
function normalizeBackendSettlementStatus(
  status: BackendPaymentReceipt["settlementStatus"],
): SettlementStatus {
  const value = asString(status);
  if (value === "NotRequired") return "Not Required";
  if (value === "PartiallySettled") return "Partially Settled";
  const allowed: SettlementStatus[] = [
    "Not Required",
    "Pending",
    "Processing",
    "Partially Settled",
    "Settled",
    "Failed",
    "Disputed",
  ];
  return allowed.includes(value as SettlementStatus)
    ? (value as SettlementStatus)
    : "Pending";
}
function normalizeBackendSource(
  source: BackendPaymentReceipt["source"],
): PaymentSource {
  const value = asString(source);
  if (value === "PosInvoice") return "POS Invoice";
  if (value === "LedgerCollection") return "Ledger Collection";
  if (value === "SupplierPayment") return "Supplier Payment";
  if (value === "StaffSettlement") return "Staff Settlement";
  const allowed: PaymentSource[] = [
    "POS Invoice",
    "Ledger Collection",
    "Supplier Payment",
    "Staff Settlement",
    "Manual",
  ];
  return allowed.includes(value as PaymentSource)
    ? (value as PaymentSource)
    : "Manual";
}
function normalizeBackendStatus(
  status: BackendPaymentReceipt["status"],
): PaymentStatus {
  const value = asString(status);
  if (value === "PartiallySettled") return "Partially Settled";
  const allowed: PaymentStatus[] = [
    "Pending",
    "Completed",
    "Voided",
    "Refunded",
    "Partially Settled",
    "Settled",
    "Failed",
  ];
  return allowed.includes(value as PaymentStatus)
    ? (value as PaymentStatus)
    : "Pending";
}
function normalizeBackendMethod(
  method: BackendPaymentReceipt["method"],
): PaymentMethod {
  const value = asString(method);
  const allowed: PaymentMethod[] = ["Cash", "QR", "Card", "Credit", "Mixed"];
  return allowed.includes(value as PaymentMethod)
    ? (value as PaymentMethod)
    : "Cash";
}
function normalizeBackendProvider(
  provider: string | null | undefined,
): PaymentProvider | undefined {
  const value = provider ?? undefined;
  const allowedProviders: PaymentProvider[] = [
    "eSewa",
    "Khalti",
    "Fonepay",
    "IME Pay",
    "Bank QR",
    "Card POS",
    "Other",
  ];
  if (!value) return undefined;
  return allowedProviders.includes(value as PaymentProvider)
    ? (value as PaymentProvider)
    : "Other";
}
function isPaymentPartMethod(
  method: BackendPaymentReceipt["method"],
): method is "Cash" | "QR" | "Card" {
  const value = asString(method);
  return value === "Cash" || value === "QR" || value === "Card";
}
function mapBackendPaymentToPaymentRecord(
  payment: BackendPaymentReceipt,
): PaymentRecord {
  return {
    id: payment.id,
    receiptNumber: payment.receiptNumber,
    source: normalizeBackendSource(payment.source),
    sourceReference: payment.sourceReference,
    accountId: payment.accountId ?? undefined,
    accountName: payment.accountName ?? undefined,
    method: normalizeBackendMethod(payment.method),
    amount: toPositiveNumber(payment.amount),
    receivedAmount: toPositiveNumber(payment.receivedAmount ?? payment.amount),
    changeReturn: toPositiveNumber(payment.changeReturn ?? 0),
    provider: normalizeBackendProvider(payment.provider),
    referenceNumber: payment.referenceNumber ?? undefined,
    bankName: payment.bankName ?? undefined,
    cashSessionId: payment.cashSessionId ?? undefined,
    status: normalizeBackendStatus(payment.status),
    settlementStatus: normalizeBackendSettlementStatus(payment.settlementStatus),
    settlementBatchId: payment.settlementBatchId ?? undefined,
    settlementReference: payment.settlementReference ?? undefined,
    settledAt: payment.settledAt ?? undefined,
    settledBy: payment.settledByName ?? undefined,
    settlementNote: payment.settlementNote ?? undefined,
    receivedBy: payment.receivedByName,
    receivedAt: payment.receivedAt,
    terminalId: payment.terminalId,
    parts: (payment.parts ?? []).flatMap((part) => {
      if (!isPaymentPartMethod(part.method)) return [];
      return [
        {
          id: part.id,
          method: asString(part.method) as Exclude<
            PaymentMethod,
            "Credit" | "Mixed"
          >,
          amount: toPositiveNumber(part.amount),
          provider: normalizeBackendProvider(part.provider),
          referenceNumber: part.referenceNumber ?? undefined,
          bankName: part.bankName ?? undefined,
        },
      ];
    }),
    voidedAt: payment.voidedAt ?? undefined,
    voidedBy: payment.voidedById ?? undefined,
    voidReason: payment.voidReason ?? undefined,
    refundedAt: payment.refundedAt ?? undefined,
    refundedBy: payment.refundedById ?? undefined,
    refundReason: payment.refundReason ?? undefined,
    refundedAmount:
      payment.refundedAmount !== null && payment.refundedAmount !== undefined
        ? toPositiveNumber(payment.refundedAmount)
        : undefined,
  };
}
function isPositivePayment(payment: PaymentRecord) {
  return (
    payment.status !== "Voided" &&
    payment.status !== "Refunded" &&
    payment.status !== "Failed"
  );
}
function getCashComponent(payment: PaymentRecord) {
  if (payment.method === "Cash") return payment.amount;
  if (payment.method === "Mixed") {
    return (
      payment.parts
        ?.filter((part) => part.method === "Cash")
        .reduce((sum, part) => sum + part.amount, 0) ?? 0
    );
  }
  return 0;
}
function getQrComponent(payment: PaymentRecord) {
  if (payment.method === "QR") return payment.amount;
  if (payment.method === "Mixed") {
    return (
      payment.parts
        ?.filter((part) => part.method === "QR")
        .reduce((sum, part) => sum + part.amount, 0) ?? 0
    );
  }
  return 0;
}
function getCardComponent(payment: PaymentRecord) {
  if (payment.method === "Card") return payment.amount;
  if (payment.method === "Mixed") {
    return (
      payment.parts
        ?.filter((part) => part.method === "Card")
        .reduce((sum, part) => sum + part.amount, 0) ?? 0
    );
  }
  return 0;
}
function getPaymentDirection(payment: PaymentRecord): PaymentDirection {
  if (payment.status === "Voided" || payment.status === "Failed") {
    return "No Cash Impact";
  }
  if (payment.status === "Refunded") return "Cash Out";
  if (payment.method === "Credit") return "No Cash Impact";
  if (payment.source === "Supplier Payment") return "Cash Out";
  if (payment.source === "Staff Settlement") return "Cash Out";
  return "Cash In";
}
function getCashInAmount(payment: PaymentRecord) {
  if (!isPositivePayment(payment)) return 0;
  if (getPaymentDirection(payment) !== "Cash In") return 0;
  return getCashComponent(payment);
}
function getCashOutAmount(payment: PaymentRecord) {
  if (payment.status === "Refunded") {
    const refundBase = payment.refundedAmount ?? payment.amount;
    const originalCash = getCashComponent({
      ...payment,
      status: "Completed",
    });
    if (originalCash <= 0) return 0;
    return Math.min(refundBase, originalCash);
  }
  if (!isPositivePayment(payment)) return 0;
  if (getPaymentDirection(payment) !== "Cash Out") return 0;
  return getCashComponent(payment);
}
function getQrInAmount(payment: PaymentRecord) {
  if (!isPositivePayment(payment)) return 0;
  if (getPaymentDirection(payment) !== "Cash In") return 0;
  return getQrComponent(payment);
}
function getCardInAmount(payment: PaymentRecord) {
  if (!isPositivePayment(payment)) return 0;
  if (getPaymentDirection(payment) !== "Cash In") return 0;
  return getCardComponent(payment);
}
function isSettlementCandidate(payment: PaymentRecord) {
  if (payment.status !== "Completed" && payment.status !== "Partially Settled") {
    return false;
  }
  if (
    payment.settlementStatus !== "Pending" &&
    payment.settlementStatus !== "Partially Settled"
  ) {
    return false;
  }
  return (
    getPaymentDirection(payment) === "Cash In" &&
    (payment.method === "QR" ||
      payment.method === "Card" ||
      payment.method === "Mixed")
  );
}
function getSettlementEligibleAmount(
  payment: PaymentRecord,
  method: "QR" | "Card",
) {
  if (!isSettlementCandidate(payment)) return 0;
  if (method === "QR") return getQrComponent(payment);
  return getCardComponent(payment);
}
function startOfDay(date: Date) {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate());
}
function matchesCashDateFilter(
  value: string | null | undefined,
  filter: "Today" | "This Week" | "This Month" | "All" | "Custom",
  customDate = "",
) {
  if (filter === "All") return true;
  if (!value) return false;
  const recordDate = new Date(value);
  if (Number.isNaN(recordDate.getTime())) return false;
  const now = new Date();
  const todayStart = startOfDay(now);
  const recordDayStart = startOfDay(recordDate);
  if (filter === "Today") {
    return recordDayStart.getTime() === todayStart.getTime();
  }
  if (filter === "Custom") {
    if (!customDate) return true;
    const selectedDate = new Date(`${customDate}T00:00:00`);
    if (Number.isNaN(selectedDate.getTime())) return true;
    return recordDayStart.getTime() === startOfDay(selectedDate).getTime();
  }
  if (filter === "This Week") {
    const day = todayStart.getDay();
    const mondayOffset = day === 0 ? -6 : 1 - day;
    const weekStart = new Date(todayStart);
    weekStart.setDate(todayStart.getDate() + mondayOffset);
    return recordDate >= weekStart;
  }
  if (filter === "This Month") {
    return (
      recordDate.getFullYear() === now.getFullYear() &&
      recordDate.getMonth() === now.getMonth()
    );
  }
  return true;
}
function compactDate(value: string) {
  if (!value) return "N/A";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return date.toLocaleString("en-IN", {
    month: "short",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  });
}
function unwrapBackendPaymentRows(
  response: unknown,
): BackendPaymentReceipt[] {
  if (Array.isArray(response)) {
    return response as BackendPaymentReceipt[];
  }
  if (response && typeof response === "object") {
    const record = response as {
      payments?: unknown;
      data?: unknown;
      items?: unknown;
      results?: unknown;
    };
    if (Array.isArray(record.payments)) {
      return record.payments as BackendPaymentReceipt[];
    }
    if (Array.isArray(record.data)) {
      return record.data as BackendPaymentReceipt[];
    }
    if (Array.isArray(record.items)) {
      return record.items as BackendPaymentReceipt[];
    }
    if (Array.isArray(record.results)) {
      return record.results as BackendPaymentReceipt[];
    }
  }
  return [];
}
function unwrapBackendCashSessionPayload(response: unknown): {
  session: BackendCashSession | null;
  payments: BackendPaymentReceipt[];
  movements: BackendCashMovement[];
} {
  if (response && typeof response === "object" && !Array.isArray(response)) {
    const record = response as {
      session?: unknown;
      currentSession?: unknown;
      cashSession?: unknown;
      payments?: unknown;
      movements?: unknown;
      data?: unknown;
      items?: unknown;
    };
    return {
      session: (record.session ||
        record.currentSession ||
        record.cashSession ||
        null) as BackendCashSession | null,
      payments: unwrapBackendPaymentRows(
        record.payments || record.data || record.items || [],
      ),
      movements: Array.isArray(record.movements)
        ? (record.movements as BackendCashMovement[])
        : [],
    };
  }
  return {
    session: null,
    payments: unwrapBackendPaymentRows(response),
    movements: [],
  };
}
function mapBackendCashMovementToCashDrawerMovement(
  movement: BackendCashMovement,
): CashDrawerMovement {
  const note = movement.note ?? "";
  const reasonMatch = note.match(/Reason:\s*([^|]+)/i);
  const paidToMatch = note.match(/Paid to:\s*([^|]+)/i);
  const receivedFromMatch = note.match(/Received from:\s*([^|]+)/i);
  const referenceMatch = note.match(/Reference:\s*([^|]+)/i);
  const noteMatch = note.match(/Note:\s*([^|]+)/i);
  const directionValue = asString(movement.direction).replace(/[\s_-]/g, "").toLowerCase();
  const direction: CashMovementModalType =
    directionValue === "cashout" ? "Cash Out" : "Cash In";
  return {
    id: movement.id,
    cashSessionId: movement.cashSessionId,
    direction,
    amount: toPositiveNumber(movement.amount),
    reason: reasonMatch?.[1]?.trim() || "Manual Movement",
    counterpartyName:
      paidToMatch?.[1]?.trim() || receivedFromMatch?.[1]?.trim() || undefined,
    referenceNumber:
      movement.sourceReference ||
      referenceMatch?.[1]?.trim() ||
      undefined,
    note: noteMatch?.[1]?.trim() || note || undefined,
    userName: movement.userName ?? undefined,
    createdAt: movement.createdAt,
  };
}
function unwrapBackendCashSessionRows(
  response: unknown,
): BackendCashSession[] {
  if (Array.isArray(response)) {
    return response as BackendCashSession[];
  }
  if (response && typeof response === "object") {
    const record = response as {
      sessions?: unknown;
      data?: unknown;
      items?: unknown;
      results?: unknown;
    };
    if (Array.isArray(record.sessions)) {
      return record.sessions as BackendCashSession[];
    }
    if (Array.isArray(record.data)) {
      return record.data as BackendCashSession[];
    }
    if (Array.isArray(record.items)) {
      return record.items as BackendCashSession[];
    }
    if (Array.isArray(record.results)) {
      return record.results as BackendCashSession[];
    }
  }
  return [];
}
/* ─── UI style helpers ────────────────────────────────────────────────────── */
function methodClass(method: PaymentMethod) {
  const map: Record<PaymentMethod, string> = {
    Cash: "border-sky-200/80 bg-sky-50 text-sky-700 dark:border-sky-400/20 dark:bg-sky-500/[0.06] dark:text-sky-300",
    QR: "border-violet-200/80 bg-violet-50 text-violet-700 dark:border-violet-400/20 dark:bg-violet-500/[0.06] dark:text-violet-300",
    Card: "border-teal-200/80 bg-teal-50 text-teal-700 dark:border-teal-400/20 dark:bg-teal-500/10 dark:text-teal-300",
    Credit:
      "border-amber-200/80 bg-amber-50 text-amber-700 dark:border-amber-400/20 dark:bg-amber-500/[0.06] dark:text-amber-300",
    Mixed:
      "border-rose-200/80 bg-rose-50 text-rose-700 dark:border-rose-400/20 dark:bg-rose-500/10 dark:text-rose-300",
  };
  return map[method] ?? map.Mixed;
}
function statusClass(status: PaymentStatus) {
  if (status === "Completed" || status === "Settled") {
    return "border-emerald-200/80 bg-emerald-50 text-emerald-700 dark:border-emerald-400/20 dark:bg-emerald-500/[0.06] dark:text-emerald-300";
  }
  if (status === "Pending" || status === "Partially Settled") {
    return "border-amber-200/80 bg-amber-50 text-amber-700 dark:border-amber-400/20 dark:bg-amber-500/[0.06] dark:text-amber-300";
  }
  if (status === "Refunded") {
    return "border-violet-200/80 bg-violet-50 text-violet-700 dark:border-violet-400/20 dark:bg-violet-500/[0.06] dark:text-violet-300";
  }
  return "border-red-200/80 bg-red-50 text-red-700 dark:border-red-400/20 dark:bg-red-500/[0.06] dark:text-red-300";
}
function settlementClass(status: SettlementStatus) {
  if (status === "Settled") {
    return "border-emerald-200/80 bg-emerald-50 text-emerald-700 dark:border-emerald-400/20 dark:bg-emerald-500/[0.06] dark:text-emerald-300";
  }
  if (status === "Not Required") {
    return "border-slate-200/60 bg-slate-50 text-slate-500 dark:border-white/10 dark:bg-white/[0.04] dark:text-white/40";
  }
  if (
    status === "Pending" ||
    status === "Processing" ||
    status === "Partially Settled"
  ) {
    return "border-amber-200/80 bg-amber-50 text-amber-700 dark:border-amber-400/20 dark:bg-amber-500/[0.06] dark:text-amber-300";
  }
  if (status === "Disputed") {
    return "border-violet-200/80 bg-violet-50 text-violet-700 dark:border-violet-400/20 dark:bg-violet-500/[0.06] dark:text-violet-300";
  }
  return "border-red-200/80 bg-red-50 text-red-700 dark:border-red-400/20 dark:bg-red-500/[0.06] dark:text-red-300";
}
function directionClass(direction: PaymentDirection) {
  if (direction === "Cash In") {
    return "border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-400/20 dark:bg-emerald-500/[0.06] dark:text-emerald-300";
  }
  if (direction === "Cash Out") {
    return "border-red-200 bg-red-50 text-red-700 dark:border-red-400/20 dark:bg-red-500/[0.06] dark:text-red-300";
  }
  return "border-slate-200/60 bg-slate-50 text-slate-500 dark:border-white/10 dark:bg-white/[0.04] dark:text-white/40";
}
function MethodIcon({ method }: { method: PaymentMethod }) {
  const icons: Record<PaymentMethod, ReactNode> = {
    Cash: <Banknote className="h-4 w-4" />,
    QR: <QrCode className="h-4 w-4" />,
    Card: <CreditCard className="h-4 w-4" />,
    Credit: <Landmark className="h-4 w-4" />,
    Mixed: <SplitSquareHorizontal className="h-4 w-4" />,
  };
  return <>{icons[method]}</>;
}
/* ─── Payment options/config ──────────────────────────────────────────────── */
const paymentMethodOptions: SelectOption<"All" | PaymentMethod>[] = [
  { label: "All methods", value: "All" },
  { label: "Cash", value: "Cash" },
  { label: "QR", value: "QR" },
  { label: "Card", value: "Card" },
  { label: "Credit", value: "Credit" },
  { label: "Mixed", value: "Mixed" },
];
const paymentStatusOptions: SelectOption<"All" | PaymentStatus>[] = [
  { label: "All status", value: "All" },
  { label: "Pending", value: "Pending" },
  { label: "Completed", value: "Completed" },
  { label: "Partially Settled", value: "Partially Settled" },
  { label: "Settled", value: "Settled" },
  { label: "Refunded", value: "Refunded" },
  { label: "Voided", value: "Voided" },
  { label: "Failed", value: "Failed" },
];
const settlementStatusOptions: SelectOption<"All" | SettlementStatus>[] = [
  { label: "All settlement", value: "All" },
  { label: "Not Required", value: "Not Required" },
  { label: "Pending", value: "Pending" },
  { label: "Processing", value: "Processing" },
  { label: "Partially Settled", value: "Partially Settled" },
  { label: "Settled", value: "Settled" },
  { label: "Failed", value: "Failed" },
  { label: "Disputed", value: "Disputed" },
];
const paymentDateOptions: SelectOption<CashDateFilter>[] = [
  { label: "All dates", value: "All" },
  { label: "Today", value: "Today" },
  { label: "This Week", value: "This Week" },
  { label: "This Month", value: "This Month" },
  { label: "Custom Date", value: "Custom" },
];
const sourceOptions: SelectOption<"All" | PaymentSource>[] = [
  { label: "All sources", value: "All" },
  { label: "POS Invoice", value: "POS Invoice" },
  { label: "Ledger Collection", value: "Ledger Collection" },
  { label: "Supplier Payment", value: "Supplier Payment" },
  { label: "Staff Settlement", value: "Staff Settlement" },
  { label: "Manual", value: "Manual" },
];
const viewItems: { key: PaymentView; label: string; icon: ReactNode }[] = [
  {
    key: "Payments",
    label: "Payments",
    icon: <ReceiptText className="h-4 w-4" />,
  },
  {
    key: "Cash Drawer",
    label: "Cash Drawer",
    icon: <Banknote className="h-4 w-4" />,
  },
  {
    key: "Settlement",
    label: "Settlement",
    icon: <ShieldCheck className="h-4 w-4" />,
  },
  {
    key: "Audit",
    label: "Audit",
    icon: <FileSpreadsheet className="h-4 w-4" />,
  },
  {
    key: "Reports",
    label: "Reports",
    icon: <WalletCards className="h-4 w-4" />,
  },
];
const viewToneStyles: Record<
  PaymentView,
  {
    active: string;
    icon: string;
  }
> = {
  Payments: {
    active:
      "border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-400/16 dark:bg-emerald-500/[0.07] dark:text-emerald-300",
    icon: "text-emerald-600 dark:text-emerald-300",
  },
  "Cash Drawer": {
    active:
      "border-sky-200 bg-sky-50 text-sky-700 dark:border-sky-400/16 dark:bg-sky-500/[0.07] dark:text-sky-300",
    icon: "text-sky-600 dark:text-sky-300",
  },
  Settlement: {
    active:
      "border-amber-200 bg-amber-50 text-amber-700 dark:border-amber-400/16 dark:bg-amber-500/[0.07] dark:text-amber-300",
    icon: "text-amber-600 dark:text-amber-300",
  },
  Audit: {
    active:
      "border-violet-200 bg-violet-50 text-violet-700 dark:border-violet-400/16 dark:bg-violet-500/[0.07] dark:text-violet-300",
    icon: "text-violet-600 dark:text-violet-300",
  },
  Reports: {
    active:
      "border-cyan-200 bg-cyan-50 text-cyan-700 dark:border-cyan-400/16 dark:bg-cyan-500/[0.07] dark:text-cyan-300",
    icon: "text-cyan-600 dark:text-cyan-300",
  },
};
/* ─── Shared UI primitives ────────────────────────────────────────────────── */
function FieldLabel({ children }: { children: ReactNode }) {
  return (
    <label className="mb-1.5 block text-[10px] font-black uppercase tracking-[0.2em] text-slate-400 dark:text-white/30">
      {children}
    </label>
  );
}
function SelectMenu<T extends string>({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: T;
  options: SelectOption<T>[];
  onChange: (value: T) => void;
}) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    function handleOutsideClick(event: MouseEvent) {
      if (!ref.current?.contains(event.target as Node)) setOpen(false);
    }
    function handleEscape(event: KeyboardEvent) {
      if (event.key !== "Escape") return;
      if (open) {
        event.preventDefault();
        event.stopPropagation();
        setOpen(false);
      }
    }
    document.addEventListener("mousedown", handleOutsideClick);
    document.addEventListener("keydown", handleEscape);
    return () => {
      document.removeEventListener("mousedown", handleOutsideClick);
      document.removeEventListener("keydown", handleEscape);
    };
  }, []);
  const selected = options.find((option) => option.value === value);
  return (
    <div ref={ref} className={`relative ${open ? "z-[300]" : "z-[20]"}`}>
      {label ? <FieldLabel>{label}</FieldLabel> : null}
      <button
        type="button"
        onClick={() => setOpen((current) => !current)}
        className="flex h-11 w-full items-center justify-between gap-2 rounded-xl border border-slate-200 bg-white px-3.5 text-left text-sm font-semibold text-slate-700 outline-none transition hover:border-slate-300 hover:bg-slate-50 dark:border-white/10 dark:bg-white/[0.04] dark:text-white/65 dark:hover:border-white/15 dark:hover:bg-white/[0.07]"
      >
        <span className="truncate">{selected?.label ?? value}</span>
        <ChevronDown
          className={`h-3.5 w-3.5 shrink-0 text-slate-400 transition-transform duration-200 dark:text-white/30 ${
            open ? "rotate-180" : ""
          }`}
        />
      </button>
      {open ? (
        <div className="absolute left-0 right-0 top-[calc(100%+8px)] z-[400] max-h-72 min-w-[180px] overflow-y-auto rounded-xl border border-slate-200/80 bg-white p-1.5 shadow-xl shadow-slate-300/30 dark:border-white/10 dark:bg-[#0d1117] dark:shadow-black/50">
          {options.map((option) => {
            const isSelected = option.value === value;
            return (
              <button
                key={option.value}
                type="button"
                onClick={() => {
                  onChange(option.value);
                  setOpen(false);
                }}
                className={`flex w-full items-center justify-between rounded-lg px-3 py-2 text-left text-sm font-semibold transition ${
                  isSelected
                    ? "bg-emerald-50 text-emerald-700 dark:bg-emerald-500/[0.06] dark:text-emerald-300"
                    : "text-slate-600 hover:bg-slate-50 hover:text-slate-900 dark:text-white/60 dark:hover:bg-white/[0.05] dark:hover:text-white"
                }`}
              >
                <span>{option.label}</span>
                {isSelected ? <CheckCircle2 className="h-3.5 w-3.5" /> : null}
              </button>
            );
          })}
        </div>
      ) : null}
    </div>
  );
}
function Btn({
  children,
  onClick,
  variant = "primary",
  disabled,
}: {
  children: ReactNode;
  onClick?: () => void;
  variant?: "primary" | "secondary" | "danger" | "orange" | "purple" | "green";
  disabled?: boolean;
}) {
  const styles: Record<string, string> = {
    primary:
      "bg-slate-900 text-white shadow-sm shadow-slate-900/20 hover:bg-slate-800 dark:bg-white dark:text-slate-900 dark:hover:bg-white/90",
    secondary:
      "border border-slate-200 bg-white text-slate-700 hover:border-slate-300 hover:bg-slate-50 dark:border-white/10 dark:bg-white/[0.05] dark:text-white/65 dark:hover:border-white/15 dark:hover:bg-white/[0.08]",
    danger:
      "border border-red-200 bg-red-50 text-red-700 hover:bg-red-100 dark:border-red-400/20 dark:bg-red-500/[0.06] dark:text-red-300 dark:hover:bg-red-500/15",
    orange:
      "border border-amber-200 bg-amber-50 text-amber-700 hover:bg-amber-100 dark:border-amber-400/20 dark:bg-amber-500/[0.06] dark:text-amber-300 dark:hover:bg-amber-500/15",
    purple:
      "border border-violet-200 bg-violet-50 text-violet-700 hover:bg-violet-100 dark:border-violet-400/20 dark:bg-violet-500/[0.06] dark:text-violet-300 dark:hover:bg-violet-500/15",
    green:
      "border border-emerald-200 bg-emerald-50 text-emerald-700 hover:bg-emerald-100 dark:border-emerald-400/20 dark:bg-emerald-500/[0.06] dark:text-emerald-300 dark:hover:bg-emerald-500/15",
  };
  return (
    <button
      type="button"
      onClick={() => { blurActiveElement(); onClick?.(); }}
      disabled={disabled}
      className={`inline-flex items-center justify-center gap-2 rounded-xl px-4 py-2.5 text-sm font-bold transition active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-40 ${styles[variant]}`}
    >
      {children}
    </button>
  );
}
function IconBtn({
  icon,
  title,
  onClick,
  danger,
  disabled,
}: {
  icon: ReactNode;
  title: string;
  onClick: () => void;
  danger?: boolean;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      title={title}
      disabled={disabled}
      onClick={() => { blurActiveElement(); onClick(); }}
      className={`flex h-8 w-8 items-center justify-center rounded-lg border transition duration-150 active:scale-[0.95] disabled:cursor-not-allowed disabled:opacity-35 ${
        danger
          ? "border-transparent bg-transparent text-slate-400 hover:border-red-200 hover:bg-red-50 hover:text-red-600 dark:text-white/30 dark:hover:border-red-400/20 dark:hover:bg-red-500/10 dark:hover:text-red-300"
          : "border-transparent bg-transparent text-slate-400 hover:border-slate-200 hover:bg-slate-50 hover:text-slate-700 dark:text-white/30 dark:hover:border-white/10 dark:hover:bg-white/[0.06] dark:hover:text-white/70"
      }`}
    >
      {icon}
    </button>
  );
}
type EyebrowTone = "blue" | "emerald" | "purple" | "orange" | "red" | "cyan";
const eyebrowToneClass: Record<EyebrowTone, string> = {
  blue: "text-sky-600 dark:text-sky-400",
  emerald: "text-emerald-600 dark:text-emerald-400",
  purple: "text-violet-600 dark:text-violet-400",
  orange: "text-amber-600 dark:text-amber-400",
  red: "text-red-600 dark:text-red-400",
  cyan: "text-teal-600 dark:text-teal-400",
};
function Card({
  children,
  eyebrow,
  eyebrowTone,
  title,
  subtitle,
  headerRight,
  className,
}: {
  children: ReactNode;
  eyebrow: string;
  eyebrowTone: EyebrowTone;
  title: string;
  subtitle?: string;
  headerRight?: ReactNode;
  className?: string;
}) {
  return (
    <div
      className={`rounded-2xl border border-slate-200/70 bg-white p-4 shadow-sm shadow-slate-200/25 dark:border-white/[0.07] dark:bg-[#0d1117] dark:shadow-none ${
        className ?? ""
      }`}
    >
      <div className="mb-4 flex flex-col gap-2.5 sm:flex-row sm:items-start sm:justify-between">
        <div className="min-w-0">
          <p
            className={`text-[9px] font-black uppercase tracking-[0.2em] ${eyebrowToneClass[eyebrowTone]}`}
          >
            {eyebrow}
          </p>
          <h2 className="mt-1 text-base font-extrabold tracking-tight text-slate-900 dark:text-white">
            {title}
          </h2>
          {subtitle ? (
            <p className="mt-1 text-[11px] font-medium leading-5 text-slate-400 dark:text-white/30">
              {subtitle}
            </p>
          ) : null}
        </div>
        {headerRight ? <div className="shrink-0">{headerRight}</div> : null}
      </div>
      {children}
    </div>
  );
}
function StatTile({
  label,
  value,
  danger,
}: {
  label: string;
  value: string;
  danger?: boolean;
}) {
  return (
    <div
      className={`rounded-xl border p-3.5 ${
        danger
          ? "border-amber-200/70 bg-amber-50/60 dark:border-amber-400/15 dark:bg-amber-500/[0.06]"
          : "border-slate-100 bg-slate-50/60 dark:border-white/[0.05] dark:bg-white/[0.02]"
      }`}
    >
      <p
        className={`text-[10px] font-bold uppercase tracking-[0.14em] ${
          danger
            ? "text-amber-600 dark:text-amber-400"
            : "text-slate-400 dark:text-white/28"
        }`}
      >
        {label}
      </p>
      <p
        className={`mt-1.5 truncate text-lg font-black tracking-tight ${
          danger
            ? "text-amber-700 dark:text-amber-300"
            : "text-slate-900 dark:text-white"
        }`}
      >
        {value}
      </p>
    </div>
  );
}
function StatusBadge({
  status,
  className,
}: {
  status: PaymentStatus | SettlementStatus;
  className?: string;
}) {
  const style =
    status === "Pending" ||
    status === "Processing" ||
    status === "Partially Settled" ||
    status === "Not Required" ||
    status === "Settled" ||
    status === "Failed" ||
    status === "Disputed"
      ? settlementClass(status as SettlementStatus)
      : statusClass(status as PaymentStatus);
  return (
    <span
      className={`inline-flex items-center whitespace-nowrap rounded-full border px-2.5 py-0.5 text-[11px] font-bold ${style} ${
        className ?? ""
      }`}
    >
      {status}
    </span>
  );
}
function Modal({
  children,
  title,
  eyebrow,
  onClose,
  tone,
  wide,
}: {
  children: ReactNode;
  title: string;
  eyebrow: string;
  onClose: () => void;
  tone: "blue" | "red" | "purple";
  wide?: boolean;
}) {
  const toneClass = {
    blue: "text-sky-600 dark:text-sky-400",
    red: "text-red-600 dark:text-red-400",
    purple: "text-violet-600 dark:text-violet-400",
  }[tone];
  useEffect(() => {
    function handleEscape(event: KeyboardEvent) {
      if (event.key !== "Escape") return;
      const activeElement = document.activeElement;
      const isNativeSelectOpen =
        activeElement instanceof HTMLSelectElement ||
        activeElement?.getAttribute("data-softzeno-menu-open") === "true";
      if (isNativeSelectOpen) return;
      event.preventDefault();
      onClose();
    }
    document.addEventListener("keydown", handleEscape, true);
    return () => {
      document.removeEventListener("keydown", handleEscape, true);
    };
  }, [onClose]);
  return (
    <BodyPortal>
      <div className="fixed inset-0 z-[160] flex items-center justify-center p-4">
        <button
          type="button"
          aria-label="Close"
          onClick={() => { blurActiveElement(); onClose(); }}
          className="absolute inset-0 bg-slate-950/78 backdrop-blur-md"
        />
        <div
          className={`relative w-full ${
            wide ? "max-w-xl" : "max-w-md"
          } rounded-2xl border border-slate-200/70 bg-white p-5 shadow-2xl dark:border-white/[0.08] dark:bg-[#080c14]`}
        >
          <div className="flex items-start justify-between gap-4">
            <div>
              <p
                className={`text-[9px] font-black uppercase tracking-[0.2em] ${toneClass}`}
              >
                {eyebrow}
              </p>
              <h2 className="mt-1.5 text-xl font-black tracking-tight text-slate-900 dark:text-white">
                {title}
              </h2>
            </div>
            <button
              type="button"
              onClick={() => { blurActiveElement(); onClose(); }}
              className="rounded-xl border border-slate-200 bg-slate-50 p-2.5 text-slate-500 transition hover:bg-slate-100 dark:border-white/10 dark:bg-white/[0.05] dark:text-white/50 dark:hover:bg-white/[0.08]"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
          <div className="mt-4">{children}</div>
        </div>
      </div>
    </BodyPortal>
  );
}
function EmptyState({ title, message }: { title: string; message: string }) {
  return (
    <div className="rounded-2xl border border-dashed border-slate-200 bg-slate-50/50 p-8 text-center dark:border-white/[0.06] dark:bg-white/[0.01]">
      <div className="mx-auto flex h-10 w-10 items-center justify-center rounded-xl border border-slate-200 bg-white text-slate-300 dark:border-white/[0.07] dark:bg-white/[0.04] dark:text-white/20">
        <ReceiptText className="h-5 w-5" />
      </div>
      <p className="mt-3 text-sm font-bold text-slate-600 dark:text-white/45">
        {title}
      </p>
      <p className="mt-1 text-xs font-medium text-slate-400 dark:text-white/25">
        {message}
      </p>
    </div>
  );
}
/* ─── KPI card ────────────────────────────────────────────────────────────── */
type KpiTone = "blue" | "purple" | "emerald" | "orange" | "red" | "cyan";
const kpiStyles: Record<
  KpiTone,
  {
    selected: string;
    idle: string;
    iconSelected: string;
    iconIdle: string;
    dot: string;
  }
> = {
  emerald: {
    selected:
      "border-emerald-200 bg-emerald-50/70 ring-1 ring-emerald-100 dark:border-emerald-400/16 dark:bg-emerald-500/[0.055] dark:ring-emerald-400/10",
    idle:
      "border-slate-200/70 bg-white hover:border-emerald-200 hover:bg-emerald-50/25 dark:border-white/[0.07] dark:bg-[#0d1117] dark:hover:border-emerald-400/12 dark:hover:bg-emerald-500/[0.025]",
    iconSelected:
      "border-emerald-200 bg-emerald-100/70 text-emerald-700 dark:border-emerald-400/14 dark:bg-emerald-500/[0.09] dark:text-emerald-300",
    iconIdle:
      "border-emerald-100 bg-emerald-50/70 text-emerald-600 dark:border-emerald-400/10 dark:bg-emerald-500/[0.07] dark:text-emerald-300",
    dot: "bg-emerald-500",
  },
  blue: {
    selected:
      "border-sky-200 bg-sky-50/70 ring-1 ring-sky-100 dark:border-sky-400/16 dark:bg-sky-500/[0.055] dark:ring-sky-400/10",
    idle:
      "border-slate-200/70 bg-white hover:border-sky-200 hover:bg-sky-50/25 dark:border-white/[0.07] dark:bg-[#0d1117] dark:hover:border-sky-400/12 dark:hover:bg-sky-500/[0.025]",
    iconSelected:
      "border-sky-200 bg-sky-100/70 text-sky-700 dark:border-sky-400/14 dark:bg-sky-500/[0.09] dark:text-sky-300",
    iconIdle:
      "border-sky-100 bg-sky-50/70 text-sky-600 dark:border-sky-400/10 dark:bg-sky-500/[0.07] dark:text-sky-300",
    dot: "bg-sky-500",
  },
  orange: {
    selected:
      "border-amber-200 bg-amber-50/70 ring-1 ring-amber-100 dark:border-amber-400/16 dark:bg-amber-500/[0.055] dark:ring-amber-400/10",
    idle:
      "border-slate-200/70 bg-white hover:border-amber-200 hover:bg-amber-50/25 dark:border-white/[0.07] dark:bg-[#0d1117] dark:hover:border-amber-400/12 dark:hover:bg-amber-500/[0.025]",
    iconSelected:
      "border-amber-200 bg-amber-100/70 text-amber-700 dark:border-amber-400/14 dark:bg-amber-500/[0.09] dark:text-amber-300",
    iconIdle:
      "border-amber-100 bg-amber-50/70 text-amber-600 dark:border-amber-400/10 dark:bg-amber-500/[0.07] dark:text-amber-300",
    dot: "bg-amber-500",
  },
  purple: {
    selected:
      "border-violet-200 bg-violet-50/70 ring-1 ring-violet-100 dark:border-violet-400/16 dark:bg-violet-500/[0.055] dark:ring-violet-400/10",
    idle:
      "border-slate-200/70 bg-white hover:border-violet-200 hover:bg-violet-50/25 dark:border-white/[0.07] dark:bg-[#0d1117] dark:hover:border-violet-400/12 dark:hover:bg-violet-500/[0.025]",
    iconSelected:
      "border-violet-200 bg-violet-100/70 text-violet-700 dark:border-violet-400/14 dark:bg-violet-500/[0.09] dark:text-violet-300",
    iconIdle:
      "border-violet-100 bg-violet-50/70 text-violet-600 dark:border-violet-400/10 dark:bg-violet-500/[0.07] dark:text-violet-300",
    dot: "bg-violet-500",
  },
  red: {
    selected:
      "border-red-200 bg-red-50/70 ring-1 ring-red-100 dark:border-red-400/16 dark:bg-red-500/[0.055] dark:ring-red-400/10",
    idle:
      "border-slate-200/70 bg-white hover:border-red-200 hover:bg-red-50/25 dark:border-white/[0.07] dark:bg-[#0d1117] dark:hover:border-red-400/12 dark:hover:bg-red-500/[0.025]",
    iconSelected:
      "border-red-200 bg-red-100/70 text-red-700 dark:border-red-400/14 dark:bg-red-500/[0.09] dark:text-red-300",
    iconIdle:
      "border-red-100 bg-red-50/70 text-red-600 dark:border-red-400/10 dark:bg-red-500/[0.07] dark:text-red-300",
    dot: "bg-red-500",
  },
  cyan: {
    selected:
      "border-cyan-200 bg-cyan-50/70 ring-1 ring-cyan-100 dark:border-cyan-400/16 dark:bg-cyan-500/[0.055] dark:ring-cyan-400/10",
    idle:
      "border-slate-200/70 bg-white hover:border-cyan-200 hover:bg-cyan-50/25 dark:border-white/[0.07] dark:bg-[#0d1117] dark:hover:border-cyan-400/12 dark:hover:bg-cyan-500/[0.025]",
    iconSelected:
      "border-cyan-200 bg-cyan-100/70 text-cyan-700 dark:border-cyan-400/14 dark:bg-cyan-500/[0.09] dark:text-cyan-300",
    iconIdle:
      "border-cyan-100 bg-cyan-50/70 text-cyan-600 dark:border-cyan-400/10 dark:bg-cyan-500/[0.07] dark:text-cyan-300",
    dot: "bg-cyan-500",
  },
};
function KpiCard({
  title,
  value,
  helper,
  badge,
  icon,
  tone,
  selected,
  onClick,
}: {
  title: string;
  value: string;
  helper: string;
  badge: string;
  icon: ReactNode;
  tone: KpiTone;
  selected?: boolean;
  onClick?: () => void;
}) {
  const style = kpiStyles[tone];
  return (
    <button
      type="button"
      onClick={() => { blurActiveElement(); onClick?.(); }}
      disabled={!onClick}
      className={`group rounded-2xl border p-4 text-left shadow-sm transition duration-200 active:scale-[0.99] disabled:pointer-events-none dark:shadow-none ${
        selected ? style.selected : style.idle
      } ${onClick ? "cursor-pointer hover:-translate-y-0.5" : "cursor-default"}`}
    >
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-[9px] font-extrabold uppercase tracking-[0.18em] text-slate-400 dark:text-white/26">
            {title}
          </p>
          <h2 className="mt-2.5 text-[1.35rem] font-extrabold leading-none tracking-tight text-slate-900 dark:text-white sm:text-[1.5rem]">
            {value}
          </h2>
          <p className="mt-1.5 text-[11px] font-medium leading-4 text-slate-500 dark:text-white/36">
            {helper}
          </p>
        </div>
        <div
          className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border transition ${
            selected ? style.iconSelected : style.iconIdle
          }`}
        >
          {icon}
        </div>
      </div>
      <div className="mt-4 flex items-center gap-2">
        <span className={`h-1.5 w-1.5 rounded-full ${style.dot}`} />
        <span className="text-[10px] font-semibold text-slate-400 dark:text-white/26">
          {badge}
        </span>
      </div>
    </button>
  );
}
/* ──────────────────────────────────────────────────────────────────────────────
   Backend-only Payments page
   - No mockPaymentStore import
   - /billing/payments is the source of truth
   - Backend-missing modules are shown as pending/disabled, not faked
────────────────────────────────────────────────────────────────────────────── */

function escapePrintHtml(value: unknown) {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#039;");
}
function openPrintHtml(html: string, windowName = "softzeno-print") {
  const printWindow = window.open("", windowName, "width=420,height=720");
  if (!printWindow) return;
  printWindow.document.write(html);
  printWindow.document.close();
}
function paymentPrintRows(payment: PaymentRecord, reprintReason?: string) {
  const direction = getPaymentDirection(payment);
  return [
    ["Receipt No", payment.receiptNumber],
    ["Source", payment.source],
    ["Source Ref", payment.sourceReference],
    ["Account", payment.accountName || "Walk-in / Direct"],
    ["Direction", direction],
    ["Method", payment.method],
    ["Reference", payment.referenceNumber || "N/A"],
    ["Provider", payment.provider || "N/A"],
    ["Bank / Terminal", payment.bankName || payment.terminalId || "N/A"],
    ["Received By", payment.receivedBy || "Staff"],
    ["Received At", compactDate(payment.receivedAt)],
    ["Settlement", payment.settlementStatus],
    ...(reprintReason ? [["Reprint Reason", reprintReason]] : []),
  ];
}
function printPaymentReceipt(
  payment: PaymentRecord,
  reprintReason?: string,
  mode: PrintMode = "thermal",
) {
  if (mode === "a4") {
    printPaymentReceiptA4(payment, reprintReason);
    return;
  }
  printPaymentReceiptThermal(payment, reprintReason);
}
function printPaymentReceiptThermal(
  payment: PaymentRecord,
  reprintReason?: string,
) {
  const printedAt = new Date().toLocaleString();
  const direction = getPaymentDirection(payment);
  const rows = paymentPrintRows(payment, reprintReason)
    .map(
      ([label, value]) => `
        <div class="row">
          <span>${escapePrintHtml(label)}</span>
          <strong>${escapePrintHtml(value)}</strong>
        </div>
      `,
    )
    .join("");
  const html = `<!doctype html>
<html>
<head>
  <title>Payment Receipt - ${escapePrintHtml(payment.receiptNumber)}</title>
  <style>
    * {
      box-sizing: border-box;
    }
    @page {
      size: 80mm auto;
      margin: 0;
    }
    html,
    body {
      margin: 0;
      padding: 0;
      background: #ffffff;
      color: #111827;
      font-family: Arial, Helvetica, sans-serif;
      -webkit-print-color-adjust: exact;
      print-color-adjust: exact;
    }
    body {
      width: 80mm;
      padding: 8px 7px 10px;
      font-size: 11px;
      line-height: 1.35;
    }
    .receipt {
      width: 100%;
    }
    .center {
      text-align: center;
    }
    .brand {
      font-size: 16px;
      font-weight: 900;
      letter-spacing: 0.02em;
    }
    .sub {
      margin-top: 2px;
      color: #4b5563;
      font-size: 10px;
      font-weight: 700;
    }
    .title {
      margin-top: 7px;
      padding: 5px 0;
      border-top: 1px dashed #9ca3af;
      border-bottom: 1px dashed #9ca3af;
      font-size: 11px;
      font-weight: 900;
      letter-spacing: 0.16em;
      text-transform: uppercase;
    }
    .copy {
      margin-top: 6px;
      border: 1px solid #111827;
      padding: 4px;
      text-align: center;
      font-size: 10px;
      font-weight: 900;
      letter-spacing: 0.14em;
      text-transform: uppercase;
    }
    .rows {
      margin-top: 8px;
    }
    .row {
      display: flex;
      justify-content: space-between;
      gap: 8px;
      border-bottom: 1px dotted #d1d5db;
      padding: 4px 0;
    }
    .row span {
      min-width: 27mm;
      color: #4b5563;
      font-weight: 700;
    }
    .row strong {
      max-width: 42mm;
      text-align: right;
      color: #111827;
      font-weight: 900;
      word-break: break-word;
    }
    .amount {
      margin-top: 10px;
      border-top: 1px dashed #111827;
      border-bottom: 1px dashed #111827;
      padding: 8px 0;
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
    }
    .amount span {
      font-size: 11px;
      font-weight: 900;
      letter-spacing: 0.14em;
      text-transform: uppercase;
    }
    .amount strong {
      font-size: 22px;
      font-weight: 900;
      letter-spacing: -0.04em;
    }
    .badges {
      margin-top: 8px;
      display: flex;
      flex-wrap: wrap;
      gap: 4px;
      justify-content: center;
    }
    .badge {
      border: 1px solid #9ca3af;
      border-radius: 999px;
      padding: 2px 6px;
      font-size: 9px;
      font-weight: 900;
      text-transform: uppercase;
    }
    .footer {
      margin-top: 10px;
      border-top: 1px dashed #9ca3af;
      padding-top: 7px;
      text-align: center;
      color: #4b5563;
      font-size: 9.5px;
      font-weight: 700;
    }
    .note {
      margin-top: 5px;
      font-size: 9px;
      color: #6b7280;
    }
    @media print {
      body {
        width: 80mm;
      }
    }
  </style>
</head>
<body>
  <main class="receipt">
    <div class="center">
      <div class="brand">Softzeno POS</div>
      <div class="sub">Restaurant Payment Receipt</div>
      <div class="sub">Printed: ${escapePrintHtml(printedAt)}</div>
      <div class="title">Payment Receipt</div>
      ${reprintReason ? `<div class="copy">Reprint Copy</div>` : ""}
    </div>
    <div class="badges">
      <span class="badge">${escapePrintHtml(direction)}</span>
      <span class="badge">${escapePrintHtml(payment.method)}</span>
      <span class="badge">${escapePrintHtml(payment.status)}</span>
      <span class="badge">${escapePrintHtml(payment.settlementStatus)}</span>
    </div>
    <section class="rows">
      ${rows}
    </section>
    <section class="amount">
      <span>Total Paid</span>
      <strong>${escapePrintHtml(formatMoney(payment.amount))}</strong>
    </section>
    <footer class="footer">
      Thank you for your payment.<br />
      This is a payment receipt, not a tax invoice.
      <div class="note">
        For original food/item bill reprint, use the source bill linked to
        ${escapePrintHtml(payment.sourceReference)}.
      </div>
    </footer>
  </main>
  <script>
    window.onload = function () {
      window.focus();
      window.print();
    };
  </script>
</body>
</html>`;
  openPrintHtml(html, "softzeno-thermal-payment-receipt");
}
function printPaymentReceiptA4(
  payment: PaymentRecord,
  reprintReason?: string,
) {
  const printedAt = new Date().toLocaleString();
  const rows = paymentPrintRows(payment, reprintReason)
    .map(
      ([label, value]) => `
        <tr>
          <td>${escapePrintHtml(label)}</td>
          <td>${escapePrintHtml(value)}</td>
        </tr>
      `,
    )
    .join("");
  const html = `<!doctype html>
<html>
<head>
  <title>Payment Receipt - ${escapePrintHtml(payment.receiptNumber)}</title>
  <style>
    * {
      box-sizing: border-box;
    }
    body {
      margin: 0;
      background: #f8fafc;
      color: #0f172a;
      font-family: Arial, Helvetica, sans-serif;
      padding: 28px;
    }
    .sheet {
      max-width: 720px;
      margin: 0 auto;
      background: #ffffff;
      border: 1px solid #e2e8f0;
      border-radius: 22px;
      padding: 28px;
      box-shadow: 0 20px 60px rgba(15, 23, 42, 0.08);
    }
    .top {
      display: flex;
      justify-content: space-between;
      gap: 24px;
      border-bottom: 1px solid #e2e8f0;
      padding-bottom: 18px;
    }
    .brand {
      color: #047857;
      font-size: 13px;
      font-weight: 900;
      letter-spacing: 0.18em;
      text-transform: uppercase;
    }
    h1 {
      margin: 7px 0 0;
      font-size: 26px;
      letter-spacing: -0.04em;
    }
    .muted {
      color: #64748b;
      font-size: 12px;
      font-weight: 700;
      line-height: 1.6;
    }
    .copy {
      margin-top: 14px;
      border: 1px solid #f59e0b;
      background: #fffbeb;
      color: #92400e;
      border-radius: 14px;
      padding: 10px 12px;
      font-size: 12px;
      font-weight: 900;
      letter-spacing: 0.12em;
      text-transform: uppercase;
    }
    table {
      width: 100%;
      border-collapse: collapse;
      margin-top: 22px;
    }
    td {
      border-bottom: 1px solid #eef2f7;
      padding: 10px 0;
      font-size: 13px;
    }
    td:first-child {
      color: #64748b;
      font-weight: 700;
    }
    td:last-child {
      text-align: right;
      color: #0f172a;
      font-weight: 900;
    }
    .total {
      margin-top: 24px;
      border: 1px solid #bbf7d0;
      background: #ecfdf5;
      border-radius: 18px;
      padding: 18px;
      display: flex;
      justify-content: space-between;
      align-items: center;
      gap: 16px;
    }
    .total span {
      color: #047857;
      font-size: 12px;
      font-weight: 900;
      letter-spacing: 0.14em;
      text-transform: uppercase;
    }
    .total strong {
      color: #065f46;
      font-size: 30px;
      font-weight: 900;
      letter-spacing: -0.05em;
    }
    .footer {
      margin-top: 24px;
      border-top: 1px solid #e2e8f0;
      padding-top: 16px;
      color: #94a3b8;
      font-size: 11px;
      text-align: center;
      line-height: 1.7;
    }
    @media print {
      body {
        background: white;
        padding: 0;
      }
      .sheet {
        border: none;
        border-radius: 0;
        max-width: none;
        box-shadow: none;
      }
    }
  </style>
</head>
<body>
  <main class="sheet">
    <section class="top">
      <div>
        <div class="brand">Softzeno POS</div>
        <h1>Payment Receipt</h1>
        <p class="muted">
          Receipt: ${escapePrintHtml(payment.receiptNumber)}<br />
          Printed: ${escapePrintHtml(printedAt)}
        </p>
      </div>
      <div class="muted" style="text-align:right;">
        ${escapePrintHtml(payment.source)}<br />
        ${escapePrintHtml(payment.sourceReference)}
      </div>
    </section>
    ${reprintReason ? `<div class="copy">Reprint Copy</div>` : ""}
    <table>
      <tbody>${rows}</tbody>
    </table>
    <section class="total">
      <span>Total Paid</span>
      <strong>${escapePrintHtml(formatMoney(payment.amount))}</strong>
    </section>
    <footer class="footer">
      This is a payment receipt generated from backend payment data.<br />
      It is not a sales invoice or tax invoice. Original bill must come from
      the source invoice/order record.
    </footer>
  </main>
  <script>
    window.onload = function () {
      window.focus();
      window.print();
    };
  </script>
</body>
</html>`;
  openPrintHtml(html, "softzeno-a4-payment-receipt");
}

function printOriginalPosBillThermal(receipt: PosBillReceipt, reprintReason?: string) {
  const printedAt = new Date().toLocaleString();
  const invoiceCode =
    receipt.invoice.invoiceCode ||
    String(receipt.invoice.invoiceNumber ?? receipt.sourceReference);
  const subtotalValue = toNumber(receipt.totals.subtotal);
  const discountValue = toNumber(receipt.totals.discount);
  const serviceChargeValue = toNumber(receipt.totals.serviceCharge);
  const taxValue = toNumber(receipt.totals.tax);
  const grandTotalValue = toNumber(receipt.totals.grandTotal);
  const dueValue = toNumber(receipt.paymentSummary.dueAmount);
  const taxLooksIncluded =
    taxValue > 0 &&
    Math.abs(grandTotalValue - (subtotalValue - discountValue + serviceChargeValue)) < 0.5;
  const totalRows = [
    ["Subtotal", receipt.totals.subtotal],
    ...(discountValue > 0 ? [["Discount", receipt.totals.discount]] : []),
    ...(serviceChargeValue > 0
      ? [["Service Charge", receipt.totals.serviceCharge]]
      : []),
    ...(taxValue > 0
      ? [[taxLooksIncluded ? "VAT Included" : "VAT / Tax", receipt.totals.tax]]
      : []),
  ];
  const paymentMethodRows = [
    ["Cash", receipt.paymentSummary.cash],
    ["QR", receipt.paymentSummary.qr],
    ["Card", receipt.paymentSummary.card],
    ["Credit", receipt.paymentSummary.credit],
  ].filter(([, amount]) => toNumber(amount) > 0);
  const paymentReferenceRows = receipt.payments
    .filter(
      (payment) =>
        payment.referenceNumber ||
        payment.provider ||
        payment.bankName ||
        payment.settlementStatus,
    )
    .map(
      (payment) => `
        <div class="subrow">
          ${escapePrintHtml(payment.method)}
          ${payment.provider ? ` · ${escapePrintHtml(payment.provider)}` : ""}
          ${payment.bankName ? ` · ${escapePrintHtml(payment.bankName)}` : ""}
          ${payment.referenceNumber ? ` · Ref: ${escapePrintHtml(payment.referenceNumber)}` : ""}
          ${payment.settlementStatus ? ` · ${escapePrintHtml(payment.settlementStatus)}` : ""}
        </div>
      `,
    )
    .join("");
  const itemRows = receipt.items
    .map(
      (item) => `
        <tr>
          <td class="item">
            <strong>${escapePrintHtml(item.name)}</strong>
            ${
              item.description
                ? `<small>${escapePrintHtml(item.description)}</small>`
                : ""
            }
          </td>
          <td class="center">${escapePrintHtml(item.quantity)}</td>
          <td class="right">${escapePrintHtml(formatMoney(item.rate))}</td>
          <td class="right">${escapePrintHtml(formatMoney(item.total))}</td>
        </tr>
      `,
    )
    .join("");
  const html = `<!doctype html>
<html>
<head>
  <title>POS Bill - ${escapePrintHtml(invoiceCode)}</title>
  <style>
    * { box-sizing: border-box; }
    @page {
      size: 80mm auto;
      margin: 0;
    }
    html,
    body {
      margin: 0;
      padding: 0;
      background: #ffffff;
      color: #111827;
      font-family: Arial, Helvetica, sans-serif;
      -webkit-print-color-adjust: exact;
      print-color-adjust: exact;
    }
    body {
      width: 80mm;
      padding: 8px 7px 10px;
      font-size: 10.5px;
      line-height: 1.35;
    }
    .center { text-align: center; }
    .brand {
      font-size: 16px;
      font-weight: 900;
      letter-spacing: 0.02em;
    }
    .business {
      margin-top: 2px;
      color: #111827;
      font-size: 10px;
      font-weight: 800;
    }
    .sub {
      margin-top: 2px;
      color: #4b5563;
      font-size: 9.5px;
      font-weight: 700;
    }
    .title {
      margin-top: 7px;
      padding: 5px 0;
      border-top: 1px dashed #9ca3af;
      border-bottom: 1px dashed #9ca3af;
      font-size: 10.5px;
      font-weight: 900;
      letter-spacing: 0.14em;
      text-transform: uppercase;
    }
    .copy {
      margin-top: 6px;
      border: 1px solid #111827;
      padding: 4px;
      text-align: center;
      font-size: 9.5px;
      font-weight: 900;
      letter-spacing: 0.14em;
      text-transform: uppercase;
    }
    .meta {
      margin-top: 8px;
      border-bottom: 1px dashed #d1d5db;
      padding-bottom: 6px;
    }
    .row {
      display: flex;
      justify-content: space-between;
      gap: 8px;
      padding: 2.5px 0;
    }
    .row span {
      color: #4b5563;
      font-weight: 700;
    }
    .row strong {
      text-align: right;
      color: #111827;
      font-weight: 900;
      word-break: break-word;
    }
    .subrow {
      color: #6b7280;
      font-size: 8.8px;
      font-weight: 700;
      text-align: right;
      margin-top: 1px;
      margin-bottom: 2px;
    }
    table {
      width: 100%;
      border-collapse: collapse;
      margin-top: 8px;
    }
    th {
      border-bottom: 1px dashed #9ca3af;
      padding: 4px 0;
      color: #4b5563;
      font-size: 8.5px;
      font-weight: 900;
      text-transform: uppercase;
    }
    td {
      border-bottom: 1px dotted #d1d5db;
      padding: 4px 0;
      vertical-align: top;
      font-size: 9.5px;
      font-weight: 700;
    }
    .item strong {
      display: block;
      font-size: 9.8px;
      font-weight: 900;
    }
    .item small {
      display: block;
      color: #6b7280;
      font-size: 8.5px;
      font-weight: 600;
    }
    .right { text-align: right; }
    .totals {
      margin-top: 8px;
      border-top: 1px dashed #111827;
      padding-top: 5px;
    }
    .grand {
      margin-top: 5px;
      border-top: 1px dashed #111827;
      border-bottom: 1px dashed #111827;
      padding: 7px 0;
      display: flex;
      justify-content: space-between;
      gap: 8px;
      align-items: center;
    }
    .grand span {
      font-size: 10px;
      font-weight: 900;
      letter-spacing: 0.12em;
      text-transform: uppercase;
    }
    .grand strong {
      font-size: 20px;
      font-weight: 900;
      letter-spacing: -0.04em;
    }
    .section-title {
      margin-top: 8px;
      padding-top: 6px;
      border-top: 1px dashed #d1d5db;
      color: #374151;
      font-size: 9px;
      font-weight: 900;
      letter-spacing: 0.12em;
      text-transform: uppercase;
    }
    .status {
      margin-top: 6px;
      border: 1px solid #111827;
      padding: 4px;
      text-align: center;
      font-size: 9.5px;
      font-weight: 900;
      text-transform: uppercase;
    }
    .footer {
      margin-top: 10px;
      border-top: 1px dashed #9ca3af;
      padding-top: 7px;
      text-align: center;
      color: #4b5563;
      font-size: 9px;
      font-weight: 700;
    }
    @media print {
      body { width: 80mm; }
    }
  </style>
</head>
<body>
  <main>
    <div class="center">
      <div class="brand">Softzeno POS</div>
      <div class="business">Customer Bill</div>
      <div class="sub">Printed: ${escapePrintHtml(printedAt)}</div>
      <div class="title">${escapePrintHtml(receipt.label || "Tax Invoice")}</div>
      ${reprintReason ? `<div class="copy">Reprint Copy</div>` : ""}
    </div>
    <section class="meta">
      <div class="row"><span>Bill No</span><strong>${escapePrintHtml(invoiceCode)}</strong></div>
      <div class="row"><span>Order</span><strong>${escapePrintHtml(receipt.invoice.orderNumber || receipt.sourceReference)}</strong></div>
      <div class="row"><span>Table</span><strong>${escapePrintHtml(receipt.invoice.tableName || "N/A")}</strong></div>
      <div class="row"><span>Customer</span><strong>${escapePrintHtml(receipt.invoice.customerName || "Walk-in")}</strong></div>
      <div class="row"><span>Cashier</span><strong>${escapePrintHtml(receipt.invoice.createdBy || receipt.paymentReceipt.receivedBy || "Staff")}</strong></div>
      ${
        receipt.invoice.customerPanOrVat
          ? `<div class="row"><span>PAN/VAT</span><strong>${escapePrintHtml(receipt.invoice.customerPanOrVat)}</strong></div>`
          : ""
      }
    </section>
    <table>
      <thead>
        <tr>
          <th class="item">Item</th>
          <th class="center">Qty</th>
          <th class="right">Rate</th>
          <th class="right">Total</th>
        </tr>
      </thead>
      <tbody>${itemRows || `<tr><td colspan="4">No bill items found</td></tr>`}</tbody>
    </table>
    <section class="totals">
      ${totalRows
        .map(
          ([label, amount]) =>
            `<div class="row"><span>${escapePrintHtml(label)}</span><strong>${escapePrintHtml(formatMoney(amount))}</strong></div>`,
        )
        .join("")}
    </section>
    <section class="grand">
      <span>Grand Total</span>
      <strong>${escapePrintHtml(formatMoney(receipt.totals.grandTotal))}</strong>
    </section>
    <div class="section-title">Payment Summary</div>
    <section>
      ${
        paymentMethodRows.length > 0
          ? paymentMethodRows
              .map(
                ([label, amount]) =>
                  `<div class="row"><span>${escapePrintHtml(label)}</span><strong>${escapePrintHtml(formatMoney(amount))}</strong></div>`,
              )
              .join("")
          : `<div class="row"><span>Payment</span><strong>${escapePrintHtml(formatMoney(receipt.paymentSummary.paidAmount))}</strong></div>`
      }
      ${paymentReferenceRows}
      <div class="row"><span>Paid</span><strong>${escapePrintHtml(formatMoney(receipt.paymentSummary.paidAmount))}</strong></div>
      <div class="row"><span>Due</span><strong>${escapePrintHtml(formatMoney(receipt.paymentSummary.dueAmount))}</strong></div>
    </section>
    <div class="status">${escapePrintHtml(dueValue > 0 ? "Credit Pending" : receipt.paymentSummary.status)}</div>
    ${
      reprintReason
        ? `<div class="section-title">Reprint Reason</div><div class="sub">${escapePrintHtml(reprintReason)}</div>`
        : ""
    }
    <footer class="footer">
      Thank you for your visit.<br />
      Keep this bill for your records.
    </footer>
  </main>
  <script>
    window.onload = function () {
      window.focus();
      window.print();
    };
  </script>
</body>
</html>`;
  openPrintHtml(html, "softzeno-original-pos-bill");
}
function printDailyPaymentSummary(
  totals: {
    totalReceived: number;
    cashIn: number;
    cashOut: number;
    netCash: number;
    qrTotal: number;
    cardTotal: number;
    pendingSettlement: number;
    refundVoidAmount: number;
    failedOrDisputedCount: number;
  },
  paymentCount: number,
  payments: PaymentRecord[],
) {
  const generatedAt = new Date().toLocaleString();
  const completedPayments = payments.filter((payment) =>
    isPositivePayment(payment),
  );
  const rows = [
    ["Generated At", generatedAt],
    ["Total Records", String(paymentCount)],
    ["Completed/Positive Records", String(completedPayments.length)],
    ["Total Received", formatMoney(totals.totalReceived)],
    ["Cash In", formatMoney(totals.cashIn)],
    ["Cash Out", formatMoney(totals.cashOut)],
    ["Net Cash", formatMoney(totals.netCash)],
    ["QR Total", formatMoney(totals.qrTotal)],
    ["Card Total", formatMoney(totals.cardTotal)],
    ["Pending Settlement", formatMoney(totals.pendingSettlement)],
    ["Void / Refund Amount", formatMoney(totals.refundVoidAmount)],
    ["Audit Alerts", String(totals.failedOrDisputedCount)],
  ]
    .map(
      ([label, value]) =>
        `<tr><td>${label}</td><td>${value}</td></tr>`,
    )
    .join("");
  const methodRows = [
    ["Cash", totals.cashIn],
    ["QR", totals.qrTotal],
    ["Card", totals.cardTotal],
    ["Cash Out", totals.cashOut],
    ["Pending Settlement", totals.pendingSettlement],
  ]
    .map(
      ([label, value]) =>
        `<tr><td>${label}</td><td>${formatMoney(Number(value))}</td></tr>`,
    )
    .join("");
  const recentRows = payments
    .slice(0, 20)
    .map(
      (payment) => `
        <tr>
          <td>${payment.receiptNumber}</td>
          <td>${payment.source}</td>
          <td>${payment.method}</td>
          <td>${payment.status}</td>
          <td>${payment.settlementStatus}</td>
          <td class="right">${formatMoney(payment.amount)}</td>
        </tr>
      `,
    )
    .join("");
  const html = `<!doctype html>
<html>
<head>
  <title>Daily Payment Summary</title>
  <style>
    * { box-sizing: border-box; }
    body {
      margin: 0;
      background: #f8fafc;
      color: #0f172a;
      font-family: Arial, sans-serif;
      padding: 28px;
    }
    .sheet {
      max-width: 920px;
      margin: 0 auto;
      background: #ffffff;
      border: 1px solid #e2e8f0;
      border-radius: 18px;
      padding: 28px;
    }
    .header {
      display: flex;
      justify-content: space-between;
      gap: 18px;
      border-bottom: 1px solid #e2e8f0;
      padding-bottom: 18px;
      margin-bottom: 22px;
    }
    .brand {
      font-size: 14px;
      font-weight: 800;
      color: #059669;
      letter-spacing: 0.12em;
      text-transform: uppercase;
    }
    h1 {
      margin: 8px 0 0;
      font-size: 26px;
      letter-spacing: -0.03em;
    }
    .muted {
      color: #64748b;
      font-size: 12px;
      font-weight: 600;
      line-height: 1.6;
    }
    .grid {
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: 18px;
      margin-bottom: 22px;
    }
    .card {
      border: 1px solid #e2e8f0;
      border-radius: 14px;
      padding: 16px;
      background: #f8fafc;
    }
    .card h2 {
      margin: 0 0 12px;
      font-size: 13px;
      text-transform: uppercase;
      letter-spacing: 0.12em;
      color: #475569;
    }
    table {
      width: 100%;
      border-collapse: collapse;
    }
    td, th {
      padding: 9px 0;
      border-bottom: 1px solid #e2e8f0;
      font-size: 13px;
      text-align: left;
    }
    td:last-child,
    th:last-child,
    .right {
      text-align: right;
      font-weight: 800;
    }
    th {
      color: #64748b;
      font-size: 11px;
      text-transform: uppercase;
      letter-spacing: 0.08em;
    }
    .total {
      margin: 18px 0 22px;
      display: flex;
      justify-content: space-between;
      align-items: center;
      gap: 18px;
      border-radius: 16px;
      background: #ecfdf5;
      border: 1px solid #bbf7d0;
      padding: 18px;
    }
    .total span:first-child {
      color: #047857;
      font-size: 12px;
      font-weight: 800;
      text-transform: uppercase;
      letter-spacing: 0.12em;
    }
    .total span:last-child {
      color: #065f46;
      font-size: 28px;
      font-weight: 900;
      letter-spacing: -0.04em;
    }
    .footer {
      margin-top: 22px;
      color: #94a3b8;
      font-size: 11px;
      text-align: center;
      line-height: 1.6;
    }
    @media print {
      body { background: white; padding: 0; }
      .sheet { border: none; border-radius: 0; max-width: none; }
    }
  </style>
</head>
<body>
  <div class="sheet">
    <div class="header">
      <div>
        <div class="brand">Softzeno POS</div>
        <h1>Daily Payment Summary</h1>
        <p class="muted">Backend payment control statement generated from /billing/payments.</p>
      </div>
      <div class="muted right">
        Printed: ${generatedAt}<br />
        Records: ${paymentCount}
      </div>
    </div>
    <div class="total">
      <span>Total Received</span>
      <span>${formatMoney(totals.totalReceived)}</span>
    </div>
    <div class="grid">
      <div class="card">
        <h2>Summary</h2>
        <table>${rows}</table>
      </div>
      <div class="card">
        <h2>Method Breakdown</h2>
        <table>${methodRows}</table>
      </div>
    </div>
    <div class="card">
      <h2>Recent Payment Records</h2>
      <table>
        <thead>
          <tr>
            <th>Receipt</th>
            <th>Source</th>
            <th>Method</th>
            <th>Status</th>
            <th>Settlement</th>
            <th>Amount</th>
          </tr>
        </thead>
        <tbody>${recentRows || "<tr><td colspan='6'>No records found</td></tr>"}</tbody>
      </table>
    </div>
    <div class="footer">
      This is a payment statement, not a sales invoice or tax invoice.<br />
      Official compliance reports should be generated from backend audit/report endpoints.
    </div>
  </div>
  <script>window.onload = function () { window.print(); };</script>
</body>
</html>`;
  const printWindow = window.open("", "_blank", "width=980,height=760");
  if (!printWindow) return;
  printWindow.document.write(html);
  printWindow.document.close();
}
function printCashMovementVoucher(movement: CashDrawerMovement) {
  const isCashOut = movement.direction === "Cash Out";
  const printedAt = new Date().toLocaleString();
  const rows = [
    ["Voucher ID", movement.id],
    ["Session ID", movement.cashSessionId],
    ["Direction", movement.direction],
    ["Reason", movement.reason],
    [isCashOut ? "Paid To" : "Received From", movement.counterpartyName || "N/A"],
    ["Reference", movement.referenceNumber || "N/A"],
    ["Amount", formatMoney(movement.amount)],
    ["Recorded By", movement.userName || "Staff"],
    ["Recorded At", movement.createdAt],
    ["Note", movement.note || "N/A"],
  ]
    .map(
      ([label, value]) =>
        `<tr><td>${label}</td><td>${value}</td></tr>`,
    )
    .join("");
  const html = `<!doctype html>
<html>
<head>
  <title>Cash Movement Voucher</title>
  <style>
    * { box-sizing: border-box; }
    body {
      margin: 0;
      background: #f8fafc;
      color: #0f172a;
      font-family: Arial, sans-serif;
      padding: 28px;
    }
    .voucher {
      max-width: 520px;
      margin: 0 auto;
      background: #ffffff;
      border: 1px solid #e2e8f0;
      border-radius: 20px;
      padding: 28px;
      box-shadow: 0 18px 50px rgba(15, 23, 42, 0.08);
    }
    .brand {
      color: ${isCashOut ? "#dc2626" : "#059669"};
      font-size: 12px;
      font-weight: 900;
      letter-spacing: 0.18em;
      text-transform: uppercase;
    }
    h1 {
      margin: 8px 0 4px;
      font-size: 24px;
      letter-spacing: -0.04em;
    }
    .muted {
      color: #64748b;
      font-size: 12px;
      font-weight: 600;
      line-height: 1.6;
    }
    .amount {
      margin: 20px 0;
      display: flex;
      justify-content: space-between;
      align-items: center;
      border-radius: 16px;
      border: 1px solid ${isCashOut ? "#fecaca" : "#bbf7d0"};
      background: ${isCashOut ? "#fef2f2" : "#ecfdf5"};
      padding: 18px;
    }
    .amount span:first-child {
      color: ${isCashOut ? "#b91c1c" : "#047857"};
      font-size: 12px;
      font-weight: 900;
      text-transform: uppercase;
      letter-spacing: 0.14em;
    }
    .amount span:last-child {
      color: ${isCashOut ? "#991b1b" : "#065f46"};
      font-size: 28px;
      font-weight: 900;
      letter-spacing: -0.04em;
    }
    table {
      width: 100%;
      border-collapse: collapse;
    }
    td {
      padding: 10px 0;
      border-bottom: 1px solid #e2e8f0;
      font-size: 13px;
    }
    td:first-child {
      color: #64748b;
      font-weight: 700;
    }
    td:last-child {
      text-align: right;
      color: #0f172a;
      font-weight: 900;
    }
    .footer {
      margin-top: 22px;
      border-top: 1px solid #f1f5f9;
      padding-top: 16px;
      color: #94a3b8;
      font-size: 11px;
      text-align: center;
      line-height: 1.6;
    }
    @media print {
      body { background: white; padding: 0; }
      .voucher { border: none; box-shadow: none; border-radius: 0; max-width: none; }
    }
  </style>
</head>
<body>
  <div class="voucher">
    <div class="brand">Softzeno POS</div>
    <h1>${movement.direction} Voucher</h1>
    <p class="muted">Manual drawer movement voucher generated from backend cash movement data.</p>
    <div class="amount">
      <span>${movement.direction}</span>
      <span>${formatMoney(movement.amount)}</span>
    </div>
    <table>${rows}</table>
    <div class="footer">
      This is a drawer movement voucher, not a tax invoice.<br />
      Printed: ${printedAt}
    </div>
  </div>
  <script>window.onload = function () { window.print(); };</script>
</body>
</html>`;
  const printWindow = window.open("", "_blank", "width=620,height=760");
  if (!printWindow) return;
  printWindow.document.write(html);
  printWindow.document.close();
}
function printCashDrawerStatement(
  session: BackendCashSession,
  cashInPayments: PaymentRecord[],
  cashOutPayments: PaymentRecord[],
  movements: CashDrawerMovement[],
) {
  const printedAt = new Date().toLocaleString();
  const manualCashIn = movements
    .filter((movement) => movement.direction === "Cash In")
    .reduce((sum, movement) => sum + movement.amount, 0);
  const manualCashOut = movements
    .filter((movement) => movement.direction === "Cash Out")
    .reduce((sum, movement) => sum + movement.amount, 0);
  const paymentCashIn = cashInPayments.reduce(
    (sum, payment) => sum + getCashInAmount(payment),
    0,
  );
  const paymentCashOut = cashOutPayments.reduce(
    (sum, payment) => sum + getCashOutAmount(payment),
    0,
  );
  const summaryRows = [
    ["Session Number", session.sessionNumber],
    ["Status", session.status],
    ["Opened By", session.openedByName || "Staff"],
    ["Opened At", session.openedAt],
    ["Opening Cash", formatMoney(session.openingCash)],
    ["Payment Cash In", formatMoney(paymentCashIn)],
    ["Manual Cash In", formatMoney(manualCashIn)],
    ["Payment Cash Out", formatMoney(paymentCashOut)],
    ["Manual Cash Out", formatMoney(manualCashOut)],
    ["Backend Cash In", formatMoney(session.cashIn)],
    ["Backend Cash Out", formatMoney(session.cashOut)],
    ["Expected Cash", formatMoney(session.expectedCash)],
    ["Movement Records", String(movements.length)],
  ]
    .map(
      ([label, value]) =>
        `<tr><td>${label}</td><td>${value}</td></tr>`,
    )
    .join("");
  const movementRows = movements
    .slice(0, 50)
    .map(
      (movement) => `
        <tr>
          <td>${compactDate(movement.createdAt)}</td>
          <td>${movement.direction}</td>
          <td>${movement.reason}</td>
          <td>${movement.counterpartyName || "N/A"}</td>
          <td>${movement.referenceNumber || "N/A"}</td>
          <td>${movement.note || "N/A"}</td>
          <td class="right">${formatMoney(movement.amount)}</td>
        </tr>
      `,
    )
    .join("");
  const html = `<!doctype html>
<html>
<head>
  <title>Cash Drawer Statement</title>
  <style>
    * { box-sizing: border-box; }
    body {
      margin: 0;
      background: #f8fafc;
      color: #0f172a;
      font-family: Arial, sans-serif;
      padding: 28px;
    }
    .sheet {
      max-width: 960px;
      margin: 0 auto;
      background: #ffffff;
      border: 1px solid #e2e8f0;
      border-radius: 18px;
      padding: 28px;
    }
    .header {
      display: flex;
      justify-content: space-between;
      gap: 18px;
      border-bottom: 1px solid #e2e8f0;
      padding-bottom: 18px;
      margin-bottom: 22px;
    }
    .brand {
      font-size: 13px;
      font-weight: 900;
      color: #0284c7;
      letter-spacing: 0.16em;
      text-transform: uppercase;
    }
    h1 {
      margin: 8px 0 0;
      font-size: 26px;
      letter-spacing: -0.04em;
    }
    .muted {
      color: #64748b;
      font-size: 12px;
      font-weight: 600;
      line-height: 1.6;
    }
    .total {
      margin: 18px 0 22px;
      display: flex;
      justify-content: space-between;
      align-items: center;
      gap: 18px;
      border-radius: 16px;
      background: #eff6ff;
      border: 1px solid #bfdbfe;
      padding: 18px;
    }
    .total span:first-child {
      color: #0369a1;
      font-size: 12px;
      font-weight: 900;
      text-transform: uppercase;
      letter-spacing: 0.14em;
    }
    .total span:last-child {
      color: #075985;
      font-size: 28px;
      font-weight: 900;
      letter-spacing: -0.04em;
    }
    .grid {
      display: grid;
      grid-template-columns: 1fr;
      gap: 18px;
      margin-bottom: 22px;
    }
    .card {
      border: 1px solid #e2e8f0;
      border-radius: 14px;
      padding: 16px;
      background: #f8fafc;
    }
    .card h2 {
      margin: 0 0 12px;
      font-size: 12px;
      text-transform: uppercase;
      letter-spacing: 0.14em;
      color: #475569;
    }
    table {
      width: 100%;
      border-collapse: collapse;
    }
    td, th {
      padding: 9px 0;
      border-bottom: 1px solid #e2e8f0;
      font-size: 13px;
      text-align: left;
    }
    td:last-child,
    th:last-child,
    .right {
      text-align: right;
      font-weight: 900;
    }
    th {
      color: #64748b;
      font-size: 11px;
      text-transform: uppercase;
      letter-spacing: 0.08em;
    }
    .footer {
      margin-top: 22px;
      color: #94a3b8;
      font-size: 11px;
      text-align: center;
      line-height: 1.6;
    }
    @media print {
      body { background: white; padding: 0; }
      .sheet { border: none; border-radius: 0; max-width: none; }
    }
  </style>
</head>
<body>
  <div class="sheet">
    <div class="header">
      <div>
        <div class="brand">Softzeno POS</div>
        <h1>Cash Drawer Statement</h1>
        <p class="muted">Backend-connected cash session statement.</p>
      </div>
      <div class="muted right">
        Printed: ${printedAt}<br />
        Session: ${session.sessionNumber}
      </div>
    </div>
    <div class="total">
      <span>Expected Cash</span>
      <span>${formatMoney(session.expectedCash)}</span>
    </div>
    <div class="grid">
      <div class="card">
        <h2>Session Summary</h2>
        <table>${summaryRows}</table>
      </div>
      <div class="card">
        <h2>Manual Drawer Movements</h2>
        <table>
          <thead>
            <tr>
              <th>Time</th>
              <th>Direction</th>
              <th>Reason</th>
              <th>Party</th>
              <th>Reference</th>
              <th>Note</th>
              <th>Amount</th>
            </tr>
          </thead>
          <tbody>${movementRows || "<tr><td colspan='7'>No manual movements found</td></tr>"}</tbody>
        </table>
      </div>
    </div>
    <div class="footer">
      This is a drawer control statement, not a sales invoice or tax invoice.<br />
      Official compliance reports should be generated by backend reporting endpoints.
    </div>
  </div>
  <script>window.onload = function () { window.print(); };</script>
</body>
</html>`;
  const printWindow = window.open("", "_blank", "width=980,height=760");
  if (!printWindow) return;
  printWindow.document.write(html);
  printWindow.document.close();
}

/* ─── Main page ───────────────────────────────────────────────────────────── */

export default function PaymentsPage() {
  const paymentsPageTopRef = useRef<HTMLDivElement | null>(null);
  const [activeView, setActiveView] = useState<PaymentView>("Payments");
  function switchPaymentView(nextView: PaymentView) {
    setActiveView(nextView);
    window.requestAnimationFrame(() => {
      paymentsPageTopRef.current?.scrollIntoView({
        behavior: "smooth",
        block: "start",
      });
      window.scrollTo({
        top: 0,
        behavior: "smooth",
      });
    });
  }
  const [payments, setPayments] = useState<PaymentRecord[]>([]);
  const [isBackendLoading, setIsBackendLoading] = useState(true);
  const [backendError, setBackendError] = useState<string | null>(null);
  const [currentCashSession, setCurrentCashSession] =
  useState<BackendCashSession | null>(null);
  const [cashSessions, setCashSessions] = useState<BackendCashSession[]>([]);
  const [cashSessionPayments, setCashSessionPayments] = useState<PaymentRecord[]>(
  [],
);
  const [cashMovements, setCashMovements] = useState<CashDrawerMovement[]>([]);
  const [isCashDrawerLoading, setIsCashDrawerLoading] = useState(true);
  const [cashDrawerError, setCashDrawerError] = useState<string | null>(null);
  const [openingCash, setOpeningCash] = useState("5000");
  const [countedCash, setCountedCash] = useState("");
  const [closeNote, setCloseNote] = useState("");

  const [searchTerm, setSearchTerm] = useState("");
  const [methodFilter, setMethodFilter] = useState<"All" | PaymentMethod>("All");
  const [statusFilter, setStatusFilter] = useState<"All" | PaymentStatus>("All");
  const [settlementFilter, setSettlementFilter] = useState<
    "All" | SettlementStatus
  >("All");
  const [sourceFilter, setSourceFilter] = useState<"All" | PaymentSource>("All");
  const [paymentDateFilter, setPaymentDateFilter] =
    useState<CashDateFilter>("All");
  const [paymentCustomDate, setPaymentCustomDate] = useState("");
  const [topActionConfirm, setTopActionConfirm] =
    useState<TopPaymentAction | null>(null);

  const [selectedPayment, setSelectedPayment] = useState<PaymentRecord | null>(
    null,
  );
  const [reprintRequest, setReprintRequest] = useState<{
    payment: PaymentRecord;
    reason: string;
  } | null>(null);
  const [reprintError, setReprintError] = useState<string | null>(null);
  const [sourceBillPending, setSourceBillPending] =
    useState<SourceBillPending | null>(null);
  const [sourceBillModal, setSourceBillModal] =
    useState<SourceBillModalState | null>(null);
  const [backendPending, setBackendPending] =
    useState<BackendPendingModalState | null>(null);
  const [actionConfirm, setActionConfirm] = useState<{
    payment: PaymentRecord;
    action: "void" | "refund";
  } | null>(null);
  const [pageNotice, setPageNotice] = useState<{
    tone: "success" | "warning" | "error" | "info";
    message: string;
  } | null>(null);
  const [paymentAuditLogs, setPaymentAuditLogs] = useState<PaymentAuditLogRecord[]>([]);
  const [isAuditLoading, setIsAuditLoading] = useState(false);
  const [auditError, setAuditError] = useState<string | null>(null);
  useEffect(() => {
    if (!pageNotice) return;
    const timeout = window.setTimeout(() => {
      setPageNotice(null);
    }, 6000);
    return () => {
      window.clearTimeout(timeout);
    };
  }, [pageNotice]);

  useEffect(() => {
    function handlePaymentsButtonFocusCleanup(event: PointerEvent) {
      const target = event.target;
      if (!(target instanceof HTMLElement)) return;
      const button = target.closest("button");
      if (!(button instanceof HTMLButtonElement)) return;
      window.setTimeout(() => {
        button.blur();
      }, 0);
    }
    document.addEventListener("pointerup", handlePaymentsButtonFocusCleanup, true);
    return () => {
      document.removeEventListener(
        "pointerup",
        handlePaymentsButtonFocusCleanup,
        true,
      );
    };
  }, []);

  const loadBackendPayments = useCallback(async () => {
    try {
      setIsBackendLoading(true);
      setBackendError(null);

      const response = await softzenoApi.billingPayments();
      setPayments(
        unwrapBackendPaymentRows(response).map(mapBackendPaymentToPaymentRecord),
      );
    } catch (error) {
      setBackendError(
        error instanceof Error
          ? error.message
          : "Failed to load backend payments.",
      );
    } finally {
      setIsBackendLoading(false);
    }
  }, []);

  const loadPaymentAuditLogs = useCallback(async () => {
    try {
      setIsAuditLoading(true);
      setAuditError(null);
      const response = await softzenoApi.paymentAuditLogs<{
        logs?: PaymentAuditLogRecord[];
      }>();
      setPaymentAuditLogs(Array.isArray(response?.logs) ? response.logs : []);
    } catch (error) {
      const message =
        error instanceof Error
          ? error.message
          : "Failed to load backend payment audit logs.";
      setAuditError(message);
    } finally {
      setIsAuditLoading(false);
    }
  }, []);
  useEffect(() => {
    if (!selectedPayment) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      // If another portal is open above payment detail, only that top portal should close.
      if (actionConfirm || backendPending || reprintRequest || topActionConfirm || sourceBillModal) return;
      event.preventDefault();
      setSelectedPayment(null);
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => {
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [selectedPayment, actionConfirm, backendPending, reprintRequest, topActionConfirm, sourceBillModal]);
  const loadCashDrawer = useCallback(async () => {
  try {
    setIsCashDrawerLoading(true);
    setCashDrawerError(null);

    const [currentResponse, historyResponse] = await Promise.all([
      softzenoApi.currentCashSession(),
      softzenoApi.cashSessions(),
    ]);

    const currentPayload = unwrapBackendCashSessionPayload(currentResponse);
    setCurrentCashSession(currentPayload.session);
    setCashSessionPayments(
      currentPayload.payments.map(mapBackendPaymentToPaymentRecord),
    );
    setCashMovements(
      currentPayload.movements.map(mapBackendCashMovementToCashDrawerMovement),
    );
    setCashSessions(unwrapBackendCashSessionRows(historyResponse));
  } catch (error) {
    setCashDrawerError(
      error instanceof Error
        ? error.message
        : "Failed to load cash drawer session.",
    );
  } finally {
    setIsCashDrawerLoading(false);
  }
}, []);

  useEffect(() => {
  let isMounted = true;

  async function loadInitialData() {
    try {
      const [paymentsResponse, currentCashResponse, cashHistoryResponse, auditLogsResponse] =
        await Promise.all([
          softzenoApi.billingPayments(),
          softzenoApi.currentCashSession(),
          softzenoApi.cashSessions(),
          softzenoApi.paymentAuditLogs<{ logs?: PaymentAuditLogRecord[] }>(),
        ]);

      if (!isMounted) return;

      const currentPayload = unwrapBackendCashSessionPayload(currentCashResponse);
      setPayments(
        unwrapBackendPaymentRows(paymentsResponse).map(mapBackendPaymentToPaymentRecord),
      );
      setCurrentCashSession(currentPayload.session);
      setCashSessionPayments(
        currentPayload.payments.map(mapBackendPaymentToPaymentRecord),
      );
      setCashMovements(
        currentPayload.movements.map(mapBackendCashMovementToCashDrawerMovement),
      );
      setCashSessions(unwrapBackendCashSessionRows(cashHistoryResponse));
      setPaymentAuditLogs(
        Array.isArray(auditLogsResponse?.logs) ? auditLogsResponse.logs : [],
      );
    } catch (error) {
      if (!isMounted) return;

      const message =
        error instanceof Error
          ? error.message
          : "Failed to load backend payments.";

      setBackendError(message);
      setCashDrawerError(message);
    } finally {
      if (!isMounted) return;

      setIsBackendLoading(false);
      setIsCashDrawerLoading(false);
    }
  }

  void loadInitialData();

  return () => {
    isMounted = false;
  };
}, []);

  const settlementCandidates = useMemo(
    () => payments.filter(isSettlementCandidate),
    [payments],
  );

  const qrSettlementCandidates = useMemo(
    () =>
      settlementCandidates.filter(
        (payment) => getSettlementEligibleAmount(payment, "QR") > 0,
      ),
    [settlementCandidates],
  );

  const cardSettlementCandidates = useMemo(
    () =>
      settlementCandidates.filter(
        (payment) => getSettlementEligibleAmount(payment, "Card") > 0,
      ),
    [settlementCandidates],
  );

  const correctionPayments = useMemo(
    () =>
      payments.filter(
        (payment) =>
          payment.status === "Refunded" ||
          payment.status === "Voided" ||
          Boolean(payment.refundReason) ||
          Boolean(payment.voidReason),
      ),
    [payments],
  );

  const totals = useMemo(() => {
    const valid = payments.filter(isPositivePayment);

    const cashIn = payments.reduce((sum, payment) => sum + getCashInAmount(payment), 0);
    const cashOut = payments.reduce(
      (sum, payment) => sum + getCashOutAmount(payment),
      0,
    );

    const qrTotal = valid.reduce((sum, payment) => sum + getQrInAmount(payment), 0);
    const cardTotal = valid.reduce(
      (sum, payment) => sum + getCardInAmount(payment),
      0,
    );

    const creditTracked = valid
      .filter((payment) => payment.method === "Credit")
      .reduce((sum, payment) => sum + payment.amount, 0);

    const creditCollected = valid
      .filter((payment) => payment.source === "Ledger Collection")
      .reduce((sum, payment) => sum + payment.amount, 0);

    const pendingSettlement = valid
      .filter(
        (payment) =>
          payment.settlementStatus === "Pending" ||
          payment.settlementStatus === "Partially Settled",
      )
      .reduce(
        (sum, payment) => sum + getQrInAmount(payment) + getCardInAmount(payment),
        0,
      );

    const supplierPaid = valid
      .filter((payment) => payment.source === "Supplier Payment")
      .reduce((sum, payment) => sum + payment.amount, 0);

    const refundVoidAmount = correctionPayments.reduce(
      (sum, payment) => sum + (payment.refundedAmount ?? payment.amount),
      0,
    );

    const failedOrDisputedCount =
      payments.filter(
        (payment) =>
          payment.status === "Failed" ||
          payment.settlementStatus === "Failed" ||
          payment.settlementStatus === "Disputed",
      ).length + correctionPayments.length;
      

    return {
      totalReceived: cashIn + qrTotal + cardTotal,
      cashIn,
      cashOut,
      netCash: cashIn - cashOut,
      qrTotal,
      cardTotal,
      creditTracked,
      creditCollected,
      pendingSettlement,
      supplierPaid,
      refundVoidAmount,
      failedOrDisputedCount,
      paymentCount: payments.length,
    };
  }, [payments, correctionPayments]);
  async function handleOpenCashSession() {
  const parsedOpeningCash = toNumber(openingCash);

  if (parsedOpeningCash < 0) {
    const message = "Opening cash cannot be negative.";
    setCashDrawerError(message);
    setPageNotice({ tone: "warning", message });
    return;
  }

  try {
    setIsCashDrawerLoading(true);
    setCashDrawerError(null);

    await softzenoApi.openCashSession({
      openingCash: parsedOpeningCash,
    });

    setCountedCash("");
    setCloseNote("");

    await Promise.all([loadCashDrawer(), loadBackendPayments(), loadPaymentAuditLogs()]);
    setPageNotice({
      tone: "success",
      message: "Cash drawer opened and live backend data refreshed.",
    });
  } catch (error) {
    setCashDrawerError(
      error instanceof Error ? error.message : "Failed to open cash drawer.",
    );
  } finally {
    setIsCashDrawerLoading(false);
  }
}

async function handleCloseCashSession() {
  const parsedCountedCash = toNumber(countedCash);

  if (!currentCashSession) {
    const message = "No open cash session found.";
    setCashDrawerError(message);
    setPageNotice({ tone: "warning", message });
    return;
  }

  if (parsedCountedCash < 0) {
    const message = "Counted cash cannot be negative.";
    setCashDrawerError(message);
    setPageNotice({ tone: "warning", message });
    return;
  }

  try {
    setIsCashDrawerLoading(true);
    setCashDrawerError(null);

    await softzenoApi.closeCashSession({
      countedCash: parsedCountedCash,
      closeNote: closeNote.trim() || undefined,
    });

    setCountedCash("");
    setCloseNote("");

    await Promise.all([loadCashDrawer(), loadBackendPayments(), loadPaymentAuditLogs()]);
    setPageNotice({
      tone: "success",
      message: "Cash drawer closed and payment records refreshed.",
    });
  } catch (error) {
    setCashDrawerError(
      error instanceof Error ? error.message : "Failed to close cash drawer.",
    );
  } finally {
    setIsCashDrawerLoading(false);
  }
}
async function handleCreateCashMovement(payload: CreateCashMovementPayload) {
  try {
    setIsCashDrawerLoading(true);
    setCashDrawerError(null);
    setPageNotice(null);
    await softzenoApi.createCashMovement(payload);
    await Promise.all([loadCashDrawer(), loadBackendPayments(), loadPaymentAuditLogs()]);
    setPageNotice({
      tone: "success",
      message: `${payload.direction} saved and drawer expected cash refreshed.`,
    });
  } catch (error) {
    const message =
      error instanceof Error
        ? error.message
        : "Failed to save cash drawer movement.";
    setCashDrawerError(message);
    setPageNotice({ tone: "error", message });
    throw error;
  } finally {
    setIsCashDrawerLoading(false);
  }
}
async function handleVoidCashMovement(
  movement: CashDrawerMovement,
  reason: string,
) {
  try {
    setIsCashDrawerLoading(true);
    setCashDrawerError(null);
    setPageNotice(null);
    await softzenoApi.voidCashMovement(movement.id, { reason });
    await Promise.all([loadCashDrawer(), loadBackendPayments(), loadPaymentAuditLogs()]);
    setPageNotice({
      tone: "success",
      message: `${movement.direction} movement voided with backend reversal entry.`,
    });
  } catch (error) {
    const message =
      error instanceof Error
        ? error.message
        : "Failed to void cash drawer movement.";
    setCashDrawerError(message);
    setPageNotice({ tone: "error", message });
    throw error;
  } finally {
    setIsCashDrawerLoading(false);
  }
}
  const filteredPayments = useMemo(() => {
    const query = searchTerm.trim().toLowerCase();

    return payments.filter((payment) => {
      const matchesSearch =
        !query ||
        payment.id.toLowerCase().includes(query) ||
        payment.receiptNumber.toLowerCase().includes(query) ||
        payment.sourceReference.toLowerCase().includes(query) ||
        payment.accountName?.toLowerCase().includes(query) ||
        payment.referenceNumber?.toLowerCase().includes(query) ||
        payment.receivedBy.toLowerCase().includes(query);

      return (
        matchesSearch &&
        (methodFilter === "All" || payment.method === methodFilter) &&
        (statusFilter === "All" || payment.status === statusFilter) &&
        (settlementFilter === "All" ||
          payment.settlementStatus === settlementFilter) &&
        (sourceFilter === "All" || payment.source === sourceFilter) &&
        matchesCashDateFilter(
          payment.receivedAt,
          paymentDateFilter,
          paymentCustomDate,
        )
      );
    });
  }, [
    payments,
    searchTerm,
    methodFilter,
    statusFilter,
    settlementFilter,
    sourceFilter,
    paymentDateFilter,
    paymentCustomDate,
  ]);

  function handleResetFilters() {
    setSearchTerm("");
    setMethodFilter("All");
    setStatusFilter("All");
    setSettlementFilter("All");
    setSourceFilter("All");
    setPaymentDateFilter("All");
    setPaymentCustomDate("");
  }

  function exportPaymentsCsv() {
    const rows = [
      [
        "Payment ID",
        "Receipt Number",
        "Source",
        "Source Reference",
        "Account",
        "Direction",
        "Method",
        "Amount",
        "Reference",
        "Status",
        "Settlement",
        "Received By",
        "Received At",
      ],
      ...filteredPayments.map((payment) => [
        payment.id,
        payment.receiptNumber,
        payment.source,
        payment.sourceReference,
        payment.accountName || "",
        getPaymentDirection(payment),
        payment.method,
        payment.amount,
        payment.referenceNumber || "",
        payment.status,
        payment.settlementStatus,
        payment.receivedBy,
        payment.receivedAt,
      ]),
    ];

    const csv = rows
      .map((row) =>
        row.map((cell) => `"${String(cell).replace(/"/g, '""')}"`).join(","),
      )
      .join("\n");

    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");

    anchor.href = url;
    anchor.download = "softzeno-payments-backend.csv";
    anchor.click();

    URL.revokeObjectURL(url);
  }

  function openBackendPending(action: BackendPendingAction, label?: string) {
    const copy: Record<BackendPendingAction, BackendPendingModalState> = {
      refund: {
        action: "refund",
        title: "Refund action unavailable",
        message:
          "Refund is handled by backend payment APIs with reason and audit persistence. Refresh payments and try again if this action is unavailable.",
      },
      void: {
        action: "void",
        title: "Void action unavailable",
        message:
          "Void is handled by backend payment APIs with reason and audit persistence. Refresh payments and try again if this action is unavailable.",
      },
      settlement: {
        action: "settlement",
        title: "Settlement endpoint required",
        message:
          "QR/Card settlement batch creation needs backend endpoints for batch number, bank reference, dispute state, and payment settlement updates.",
      },
      "cash-drawer": {
        action: "cash-drawer",
        title: "Cash session endpoint required",
        message:
          "Cash drawer needs backend sessions for opening cash, counted cash, close approval, shortage/overage, and terminal ownership.",
      },
      audit: {
        action: "audit",
        title: "Audit rules",
        message:
          "Audit logs are loaded from backend PaymentAuditLog records. Refund, void, settlement, cash session, and payment actions must remain immutable and reviewable.",
      },
      settings: {
        action: "settings",
        title: "Payment settings endpoint required",
        message:
          "Payment methods, providers, terminals, print rules, and approval rules need backend settings endpoints.",
      },
    };

    const next = copy[action];

    setBackendPending({
      ...next,
      message: label ? `${label}\n\n${next.message}` : next.message,
    });
  }

  function requestPaymentAction(payment: PaymentRecord, action: "void" | "refund") {
    setPageNotice(null);
    setActionConfirm({ payment, action });
  }
  async function confirmPaymentAction(reason: string) {
    if (!actionConfirm) return;
    const { payment, action } = actionConfirm;
    const cleanReason = reason.trim();
    setActionConfirm(null);
    setBackendError(null);
    setPageNotice(null);
    try {
      if (action === "void") {
        await softzenoApi.voidPayment(payment.id, { reason: cleanReason });
      } else {
        await softzenoApi.refundPayment(payment.id, { reason: cleanReason });
      }
      await Promise.all([loadBackendPayments(), loadCashDrawer(), loadPaymentAuditLogs()]);
      setSelectedPayment(null);
      setPageNotice({
        tone: "success",
        message:
          action === "void"
            ? `Payment ${payment.receiptNumber} was voided and backend audit was saved.`
            : `Payment ${payment.receiptNumber} was refunded and backend audit was saved.`,
      });
    } catch (error) {
      const message =
        error instanceof Error
          ? error.message
          : action === "void"
            ? "Failed to void payment."
            : "Failed to refund payment.";
      setBackendError(message);
      setPageNotice({
        tone: "error",
        message,
      });
    }
  }
  function confirmTopPaymentAction() {
    if (!topActionConfirm) return;
    const action = topActionConfirm;
    setTopActionConfirm(null);
    if (action === "export") {
      exportPaymentsCsv();
      return;
    }
    if (action === "print") {
      printDailyPaymentSummary(totals, filteredPayments.length, filteredPayments);
      return;
    }
    switchPaymentView("Settlement");
  }
  function isPosInvoicePaymentSource(source: unknown) {
  const normalized = String(source ?? "")
    .trim()
    .toLowerCase()
    .replace(/[\s_-]+/g, "");
  return normalized === "posinvoice";
}

async function requestSourceBillReprint(payment: PaymentRecord) {
    const isPosInvoice = isPosInvoicePaymentSource(payment.source);
    if (!isPosInvoice) {
      setBackendPending({
        action: "settings",
        title: "Original bill not available",
        message:
          "This payment was not created from a POS invoice. Use the payment receipt, ledger receipt, supplier voucher, or related source voucher instead.",
      });
      return;
    }
    setSourceBillModal({
      payment,
      isLoading: true,
      error: null,
    });
    try {
      const receipt = await softzenoApi.sourceBillReceipt(payment.sourceReference);
      setSourceBillModal({
        payment,
        receipt,
        isLoading: false,
        error: null,
      });
    } catch (error) {
      setSourceBillModal({
        payment,
        isLoading: false,
        error:
          error instanceof Error
            ? error.message
            : "Failed to load original POS bill.",
      });
    }
  }

  function handleReprintReceipt() {
    if (!reprintRequest) return;
    const reason = reprintRequest.reason.trim();
    if (!reason) {
      setPageNotice(null);
      setReprintError("Reprint reason is required before printing another receipt.");
      return;
    }
    printPaymentReceipt(reprintRequest.payment, reason, "thermal");
    setReprintError(null);
    setReprintRequest(null);
    setPageNotice({
      tone: "success",
      message: "Thermal payment receipt reprint prepared with audit reason.",
    });
  }
  return (
    <div
      ref={paymentsPageTopRef}
      data-softzeno-payments-page-top
      className="w-full min-w-0 pb-12 text-slate-950 dark:text-white"
    >
      <header className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <div className="min-w-0">
          <div className="flex items-center gap-3">
            <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-200 bg-emerald-50 px-3 py-1 text-[10px] font-black uppercase tracking-[0.22em] text-emerald-700 dark:border-emerald-400/20 dark:bg-emerald-500/[0.06] dark:text-emerald-400">
              <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
              Payments
            </span>
          </div>

          <h1 className="mt-2 text-[1.65rem] font-extrabold leading-tight tracking-[-0.025em] text-slate-900 dark:text-white sm:text-[2rem]">Payment Control Center</h1>

          <p className="mt-1.5 max-w-2xl text-[13px] font-medium leading-6 text-slate-500 dark:text-white/40">Backend-connected payment records with correct cash in, cash out, settlement, reprint, refund, and audit boundaries.</p>
        </div>

        <div className="flex shrink-0 flex-wrap items-center gap-2">
          <Btn
  variant="secondary"
  onClick={() => {
    void loadBackendPayments();
    void loadCashDrawer();
    void loadPaymentAuditLogs();
  }}
>
            <RefreshCcw className="h-4 w-4" />
            Refresh
          </Btn>

          <Btn variant="secondary" onClick={() => setTopActionConfirm("export")}>
            <FileSpreadsheet className="h-4 w-4" />
            Export
          </Btn>

          <Btn variant="secondary" onClick={() => setTopActionConfirm("print")}>
            <Printer className="h-4 w-4" />
            Print
          </Btn>

          <Btn variant="orange" onClick={() => setTopActionConfirm("settle")}>
            <ShieldCheck className="h-4 w-4" />
            Settle
          </Btn>
        </div>
      </header>

      {backendError ? (
        <div className="mt-4 flex items-center gap-3 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm font-semibold text-red-700 dark:border-red-400/20 dark:bg-red-500/[0.06] dark:text-red-300">
          <AlertTriangle className="h-4 w-4 shrink-0" />
          {backendError}
        </div>
      ) : null}
      {pageNotice ? (
        <div
          className={`mt-4 flex items-start justify-between gap-3 rounded-xl border px-4 py-3 text-sm font-semibold ${
            pageNotice.tone === "success"
              ? "border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-400/20 dark:bg-emerald-500/[0.06] dark:text-emerald-300"
              : pageNotice.tone === "warning"
                ? "border-amber-200 bg-amber-50 text-amber-700 dark:border-amber-400/20 dark:bg-amber-500/[0.06] dark:text-amber-300"
                : pageNotice.tone === "error"
                  ? "border-red-200 bg-red-50 text-red-700 dark:border-red-400/20 dark:bg-red-500/[0.06] dark:text-red-300"
                  : "border-sky-200 bg-sky-50 text-sky-700 dark:border-sky-400/20 dark:bg-sky-500/[0.06] dark:text-sky-300"
          }`}
        >
          <div className="flex items-center gap-3">
            {pageNotice.tone === "success" ? (
              <CheckCircle2 className="h-4 w-4 shrink-0" />
            ) : (
              <AlertTriangle className="h-4 w-4 shrink-0" />
            )}
            <span>{pageNotice.message}</span>
          </div>
          <button
            type="button"
            onClick={() => setPageNotice(null)}
            className="rounded-lg p-1 opacity-70 transition hover:bg-black/5 hover:opacity-100 dark:hover:bg-white/10"
            aria-label="Dismiss message"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      ) : null}

      {isBackendLoading ? (
        <div className="mt-4 flex items-center gap-3 rounded-xl border border-sky-200 bg-sky-50 px-4 py-3 text-sm font-semibold text-sky-700 dark:border-sky-400/20 dark:bg-sky-500/[0.06] dark:text-sky-300">
          <div className="h-4 w-4 shrink-0 animate-spin rounded-full border-2 border-sky-600 border-t-transparent dark:border-sky-400 dark:border-t-transparent" />
          Loading backend payment records…
        </div>
      ) : null}

      <section className="mt-3 rounded-2xl border border-slate-200/70 bg-white p-1 shadow-sm shadow-slate-200/20 dark:border-white/[0.07] dark:bg-[#0d1117] dark:shadow-none">
  <div className="grid auto-cols-max grid-flow-col gap-1 overflow-x-auto xl:grid-flow-row xl:grid-cols-5">
    {viewItems.map((item) => {
      const active = activeView === item.key;
      const tone = viewToneStyles[item.key];
      return (
        <button
          key={item.key}
          type="button"
          onClick={() => switchPaymentView(item.key)}
          className={`flex min-w-max items-center justify-center gap-2 rounded-xl border px-3.5 py-2 text-[13px] font-semibold transition duration-150 active:scale-[0.99] ${
            active
              ? tone.active
              : "border-transparent bg-transparent text-slate-500 hover:border-slate-200 hover:bg-slate-50 hover:text-slate-800 dark:text-white/38 dark:hover:border-white/[0.08] dark:hover:bg-white/[0.04] dark:hover:text-white/75"
          }`}
        >
          <span
            className={`transition ${
              active ? tone.icon : "text-slate-400 dark:text-white/28"
            }`}
          >
            {item.icon}
          </span>
          <span>{item.label}</span>
        </button>
      );
    })}
  </div>
</section>

      {activeView === "Payments" ? (
        <PaymentsWorkspace
          payments={filteredPayments}
          allPayments={payments}
          searchTerm={searchTerm}
          setSearchTerm={setSearchTerm}
          methodFilter={methodFilter}
          setMethodFilter={setMethodFilter}
          statusFilter={statusFilter}
          setStatusFilter={setStatusFilter}
          settlementFilter={settlementFilter}
          setSettlementFilter={setSettlementFilter}
          sourceFilter={sourceFilter}
          setSourceFilter={setSourceFilter}
          paymentDateFilter={paymentDateFilter}
          setPaymentDateFilter={setPaymentDateFilter}
          paymentCustomDate={paymentCustomDate}
          setPaymentCustomDate={setPaymentCustomDate}
          resetFilters={handleResetFilters}
          onView={setSelectedPayment}
          onVoid={(payment) => requestPaymentAction(payment, "void")}
          onRefund={(payment) => requestPaymentAction(payment, "refund")}
          onReprint={(payment) => { setPageNotice(null); setReprintError(null); setReprintRequest({ payment, reason: "" }); }}
          onSourceBillReprint={(payment) => {
            void requestSourceBillReprint(payment);
          }}
        />
      ) : null}

      {activeView === "Cash Drawer" ? (
        <CashDrawerWorkspace
  payments={payments}
  sessionPayments={cashSessionPayments}
  cashMovements={cashMovements}
  currentSession={currentCashSession}
  sessions={cashSessions}
  isLoading={isCashDrawerLoading}
  error={cashDrawerError}
  openingCash={openingCash}
  setOpeningCash={setOpeningCash}
  countedCash={countedCash}
  setCountedCash={setCountedCash}
  closeNote={closeNote}
  setCloseNote={setCloseNote}
  onOpenSession={handleOpenCashSession}
  onCloseSession={handleCloseCashSession}
  onCreateCashMovement={handleCreateCashMovement}
  onVoidCashMovement={handleVoidCashMovement}
  onReload={loadCashDrawer}
/>
      ) : null}

      {activeView === "Settlement" ? (
  <SettlementWorkspace
    qrCandidates={qrSettlementCandidates}
    cardCandidates={cardSettlementCandidates}
    onView={setSelectedPayment}
    onSettled={async () => {
      await Promise.all([loadBackendPayments(), loadCashDrawer(), loadPaymentAuditLogs()]);
      setPageNotice({
        tone: "success",
        message: "Selected QR/Card payments were marked settled and backend data refreshed.",
      });
    }}
  />
) : null}

      {activeView === "Audit" ? (
        <AuditWorkspace
          payments={payments}
          correctionPayments={correctionPayments}
          auditLogs={paymentAuditLogs}
          isAuditLoading={isAuditLoading}
          auditError={auditError}
          onReloadAuditLogs={loadPaymentAuditLogs}
          onBackendPending={() => openBackendPending("audit")}
          onView={setSelectedPayment}
          onReprint={(payment) => { setPageNotice(null); setReprintError(null); setReprintRequest({ payment, reason: "" }); }}
          onSourceBillReprint={(payment) => {
            void requestSourceBillReprint(payment);
          }}
        />
      ) : null}

      {activeView === "Reports" ? (
        <ReportsWorkspace
          totals={totals}
          paymentCount={payments.length}
          auditLogs={paymentAuditLogs}
          onOpenPayments={() => switchPaymentView("Payments")}
          onOpenCashDrawer={() => switchPaymentView("Cash Drawer")}
          onOpenSettlement={() => switchPaymentView("Settlement")}
          onOpenAudit={() => switchPaymentView("Audit")}
          onPrintSummary={() => setTopActionConfirm("print")}
          onExportPayments={() => setTopActionConfirm("export")}
        />
      ) : null}      {topActionConfirm ? (
        <TopPaymentActionConfirmModal
          action={topActionConfirm}
          recordCount={filteredPayments.length}
          onClose={() => setTopActionConfirm(null)}
          onConfirm={confirmTopPaymentAction}
        />
      ) : null}
      {sourceBillModal ? (
        <SourceBillDetailModal
          state={sourceBillModal}
          onClose={() => setSourceBillModal(null)}
          onRetry={() => {
            void requestSourceBillReprint(sourceBillModal.payment);
          }}
          onPrint={(receipt) => {
            printOriginalPosBillThermal(receipt, "Customer requested original bill reprint");
          }}
        />
      ) : null}
      {sourceBillPending ? (
        <SourceBillRequiredModal
          payment={sourceBillPending.payment}
          reason={sourceBillPending.reason}
          onClose={() => setSourceBillPending(null)}
        />
      ) : null}
      {selectedPayment ? (
        <PaymentDetailModal
          payment={selectedPayment}
          closeOnEscape={!actionConfirm && !backendPending && !reprintRequest && !topActionConfirm && !sourceBillModal}
          onClose={() => setSelectedPayment(null)}
          onVoid={() => {
            requestPaymentAction(selectedPayment, "void");
          }}
          onRefund={() => {
            requestPaymentAction(selectedPayment, "refund");
          }}
          onReprint={() => {
            setReprintError(null);
            setReprintRequest({ payment: selectedPayment, reason: "" });
          }}
          onSourceBillReprint={() => requestSourceBillReprint(selectedPayment)}
        />
      ) : null}
      

      {reprintRequest ? (
        <ReprintModal
          request={reprintRequest}
          error={reprintError}
          setRequest={(nextRequest) => {
            setReprintError(null);
            setReprintRequest(nextRequest);
          }}
          onClose={() => {
            setReprintError(null);
            setReprintRequest(null);
          }}
          onConfirm={handleReprintReceipt}
        />
      ) : null}

      {actionConfirm ? (
        <PaymentActionConfirmModal
          payment={actionConfirm.payment}
          action={actionConfirm.action}
          onClose={() => setActionConfirm(null)}
          onConfirm={confirmPaymentAction}
        />
      ) : null}
      {backendPending ? (
        <BackendPendingModal
          state={backendPending}
          onClose={() => setBackendPending(null)}
        />
      ) : null}
    </div>
  );
}

function SourceBillDetailModal({
  state,
  onClose,
  onRetry,
  onPrint,
}: {
  state: SourceBillModalState;
  onClose: () => void;
  onRetry: () => void;
  onPrint: (receipt: PosBillReceipt) => void;
}) {
  const receipt = state.receipt;
  return (
    <ProfessionalModal
      title={
        receipt
          ? receipt.invoice.invoiceCode || `Bill ${receipt.sourceReference}`
          : "Original POS bill"
      }
      eyebrow="Full Billing Details"
      tone={state.error ? "danger" : "success"}
      size="lg"
      zIndex={245}
      strongBackdrop
      onClose={onClose}
      description={
        receipt
          ? "Full customer bill with items, totals, payment breakdown, and credit/due status."
          : "Loading original billing details from backend invoice endpoint."
      }
      footer={
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
          <button
            type="button"
            onClick={onClose}
            className="inline-flex h-10 items-center justify-center rounded-xl border border-slate-200/80 bg-slate-100 px-4 text-xs font-black text-slate-600 transition hover:border-slate-300 hover:bg-slate-200/70 active:scale-[0.98] dark:border-white/[0.08] dark:bg-white/[0.04] dark:text-white/60 dark:hover:bg-white/[0.07]"
          >
            Close
          </button>
          {state.error ? (
            <button
              type="button"
              onClick={onRetry}
              className="inline-flex h-10 items-center justify-center gap-2 rounded-xl border border-amber-300/40 bg-amber-500/10 px-4 text-xs font-black text-amber-700 transition hover:bg-amber-500/15 active:scale-[0.98] dark:border-amber-400/25 dark:bg-amber-500/[0.06] dark:text-amber-300"
            >
              <RefreshCcw className="h-3.5 w-3.5" />
              Retry
            </button>
          ) : null}
          {receipt ? (
            <button
              type="button"
              onClick={() => onPrint(receipt)}
              className="inline-flex h-10 items-center justify-center gap-2 rounded-xl border border-cyan-300/40 bg-cyan-500/10 px-4 text-xs font-black text-cyan-700 transition hover:bg-cyan-500/15 active:scale-[0.98] dark:border-cyan-400/25 dark:bg-cyan-500/[0.06] dark:text-cyan-300"
            >
              <Printer className="h-3.5 w-3.5" />
              Thermal Print
            </button>
          ) : null}
        </div>
      }
    >
      {state.isLoading ? (
        <div className="rounded-xl border border-sky-200 bg-sky-50 p-4 text-sm font-bold text-sky-700 dark:border-sky-400/20 dark:bg-sky-500/[0.06] dark:text-sky-300">
          Loading full bill items and payment breakdown…
        </div>
      ) : null}
      {state.error ? (
        <ModalWarning title="Could not load original bill" tone="danger">
          {state.error}
        </ModalWarning>
      ) : null}
      {receipt ? (
        <div className="space-y-4">
          <ModalInfoGrid
            rows={[
              { label: "Invoice", value: receipt.invoice.invoiceCode || receipt.sourceReference },
              { label: "Order", value: receipt.invoice.orderNumber || receipt.sourceReference },
              { label: "Table", value: receipt.invoice.tableName || "N/A" },
              { label: "Customer", value: receipt.invoice.customerName || "Walk-in" },
              { label: "Cashier", value: receipt.invoice.createdBy || receipt.paymentReceipt.receivedBy || "Staff" },
              { label: "Status", value: receipt.paymentSummary.status },
              { label: "Grand Total", value: formatMoney(receipt.totals.grandTotal) },
              { label: "Paid", value: formatMoney(receipt.paymentSummary.paidAmount) },
              { label: "Due", value: formatMoney(receipt.paymentSummary.dueAmount) },
            ]}
          />
          <div className="rounded-xl border border-slate-100 bg-slate-50/80 p-3 dark:border-white/[0.06] dark:bg-white/[0.03]">
            <p className="text-[10px] font-black uppercase tracking-[0.16em] text-slate-400 dark:text-white/25">
              Bill Items
            </p>
            <div className="mt-2 space-y-2">
              {receipt.items.map((item) => (
                <div
                  key={item.id}
                  className="grid grid-cols-[1fr_64px_90px] items-center gap-3 rounded-lg bg-white px-3 py-2 text-xs dark:bg-black/20"
                >
                  <div className="min-w-0">
                    <p className="truncate font-black text-slate-800 dark:text-white/80">
                      {item.name}
                    </p>
                    <p className="mt-0.5 text-[11px] font-semibold text-slate-400 dark:text-white/30">
                      {item.quantity} × {formatMoney(item.rate)}
                    </p>
                  </div>
                  <p className="text-center font-bold text-slate-500 dark:text-white/45">
                    Qty {item.quantity}
                  </p>
                  <p className="text-right font-black text-slate-900 dark:text-white">
                    {formatMoney(item.total)}
                  </p>
                </div>
              ))}
            </div>
          </div>
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
            <ModalInfoGrid
              rows={[
                { label: "Subtotal", value: formatMoney(receipt.totals.subtotal) },
                { label: "Discount", value: formatMoney(receipt.totals.discount) },
                { label: "Service Charge", value: formatMoney(receipt.totals.serviceCharge) },
                { label: "VAT / Tax", value: formatMoney(receipt.totals.tax) },
                { label: "Grand Total", value: formatMoney(receipt.totals.grandTotal) },
              ]}
            />
            <ModalInfoGrid
              rows={[
                { label: "Cash", value: formatMoney(receipt.paymentSummary.cash) },
                { label: "QR", value: formatMoney(receipt.paymentSummary.qr) },
                { label: "Card", value: formatMoney(receipt.paymentSummary.card) },
                { label: "Credit", value: formatMoney(receipt.paymentSummary.credit) },
                { label: "Due", value: formatMoney(receipt.paymentSummary.dueAmount) },
              ]}
            />
          </div>
          {toNumber(receipt.paymentSummary.dueAmount) > 0 ? (
            <ModalWarning title="Credit / due pending" tone="warning">
              This bill still has pending due amount. Confirm ledger/customer
              credit collection before marking this customer as fully settled.
            </ModalWarning>
          ) : (
            <ModalWarning title="Bill fully paid">
              This bill is fully paid according to the backend payment summary.
            </ModalWarning>
          )}
        </div>
      ) : null}
    </ProfessionalModal>
  );
}

function SourceBillRequiredModal({
  payment,
  reason,
  onClose,
}: {
  payment: PaymentRecord;
  reason: string;
  onClose: () => void;
}) {
  return (
    <ProfessionalModal
      title="Original POS bill endpoint required"
      eyebrow="Source Bill Reprint"
      tone="warning"
      size="sm"
      zIndex={240}
      strongBackdrop
      onClose={onClose}
      description="Payment receipt can print from payment data, but original customer bill must come from the POS invoice/order record."
      footer={
        <ModalFooterActions
          cancelLabel="Close"
          confirmLabel="Understood"
          tone="warning"
          onCancel={onClose}
          onConfirm={onClose}
          confirmIcon={<ReceiptText className="h-4 w-4" />}
        />
      }
    >
      <div className="space-y-4">
        <ModalInfoGrid
          rows={[
            { label: "Payment Receipt", value: payment.receiptNumber },
            { label: "Source", value: payment.source },
            { label: "Source Ref", value: payment.sourceReference },
            { label: "Payment Method", value: payment.method },
            { label: "Paid Amount", value: formatMoney(payment.amount) },
          ]}
        />
        <ModalWarning title="Why backend is required" tone="warning">
          {reason}
        </ModalWarning>
        <div className="rounded-xl border border-slate-100 bg-slate-50/80 p-3 dark:border-white/[0.06] dark:bg-white/[0.03]">
          <p className="text-[10px] font-black uppercase tracking-[0.16em] text-slate-400 dark:text-white/25">
            Required backend endpoint
          </p>
          <pre className="mt-2 whitespace-pre-wrap rounded-lg bg-white p-3 text-xs font-bold text-slate-600 dark:bg-black/20 dark:text-white/60">
{`GET /billing/invoices/${payment.sourceReference}/receipt
Must return:
- bill/invoice details
- table/customer/waiter
- item lines with qty/rate/total
- subtotal, discount, service charge, VAT/tax, grand total
- payment breakdown: cash, QR, card, credit
- paid amount, due amount, pending credit status
- settlement status for QR/card`}
          </pre>
        </div>
      </div>
    </ProfessionalModal>
  );
}

function PaymentDetailModal({
  payment,
  closeOnEscape,
  onClose,
  onVoid,
  onRefund,
  onReprint,
  onSourceBillReprint,
}: {
  payment: PaymentRecord;
  closeOnEscape: boolean;
  onClose: () => void;
  onVoid: () => void;
  onRefund: () => void;
  onReprint: () => void;
  onSourceBillReprint: () => void;
}) {
  const direction = getPaymentDirection(payment);
  const canRefund =
    payment.method !== "Credit" &&
    payment.status !== "Voided" &&
    payment.status !== "Refunded";
  const canVoid = payment.status !== "Voided" && payment.status !== "Refunded";
  return (
    <ProfessionalModal
      title={payment.receiptNumber}
      eyebrow="Payment Detail"
      tone="success"
      size="lg"
      zIndex={120}
      closeOnEscape={closeOnEscape}
      onClose={onClose}
      description={
        <span>
          {payment.sourceReference} · {compactDate(payment.receivedAt)}
        </span>
      }
      footer={
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-5">
          <button
            type="button"
            onClick={() => { blurActiveElement(); onReprint(); }}
            className="inline-flex h-10 items-center justify-center gap-2 rounded-xl border border-slate-200/80 bg-white px-4 text-xs font-black text-slate-600 transition hover:border-slate-300 hover:bg-slate-50 active:scale-[0.98] dark:border-white/[0.08] dark:bg-white/[0.04] dark:text-white/60 dark:hover:bg-white/[0.07]"
          >
            <Printer className="h-3.5 w-3.5" />
            Reprint
          </button>
          <button
            type="button"
            onClick={() => { blurActiveElement(); onSourceBillReprint(); }}
            className="inline-flex h-10 items-center justify-center gap-2 rounded-xl border border-cyan-300/40 bg-cyan-500/10 px-4 text-xs font-black text-cyan-700 transition hover:bg-cyan-500/15 active:scale-[0.98] dark:border-cyan-400/25 dark:bg-cyan-500/[0.06] dark:text-cyan-300 dark:hover:bg-cyan-500/12"
          >
            <ReceiptText className="h-3.5 w-3.5" />
            Bill
          </button>
          <button
            type="button"
            disabled={!canRefund}
            onClick={() => { blurActiveElement(); onRefund(); }}
            className="inline-flex h-10 items-center justify-center gap-2 rounded-xl border border-violet-300/40 bg-violet-500/10 px-4 text-xs font-black text-violet-700 transition hover:bg-violet-500/15 active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-35 dark:border-violet-400/25 dark:bg-violet-500/[0.06] dark:text-violet-300 dark:hover:bg-violet-500/12"
          >
            <RefreshCcw className="h-3.5 w-3.5" />
            Refund
          </button>
          <button
            type="button"
            disabled={!canVoid}
            onClick={() => { blurActiveElement(); onVoid(); }}
            className="inline-flex h-10 items-center justify-center gap-2 rounded-xl border border-red-300/40 bg-red-500/10 px-4 text-xs font-black text-red-700 transition hover:bg-red-500/15 active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-35 dark:border-red-400/25 dark:bg-red-500/[0.06] dark:text-red-300 dark:hover:bg-red-500/12"
          >
            <Trash2 className="h-3.5 w-3.5" />
            Void
          </button>
          <button
            type="button"
            onClick={() => { blurActiveElement(); onClose(); }}
            className="inline-flex h-10 items-center justify-center rounded-xl border border-slate-200/80 bg-slate-100 px-4 text-xs font-black text-slate-600 transition hover:border-slate-300 hover:bg-slate-200/70 active:scale-[0.98] dark:border-white/[0.08] dark:bg-white/[0.04] dark:text-white/60 dark:hover:bg-white/[0.07]"
          >
            Close
          </button>
        </div>
      }
    >
      <div className="space-y-4">
        <div className="rounded-xl border border-slate-100 bg-slate-50/80 p-3 dark:border-white/[0.06] dark:bg-white/[0.03]">
          <div className="flex flex-wrap gap-1.5">
            <span
              className={`rounded-full border px-2.5 py-0.5 text-[11px] font-bold ${directionClass(
                direction,
              )}`}
            >
              {direction}
            </span>
            <span
              className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[11px] font-bold ${methodClass(
                payment.method,
              )}`}
            >
              <MethodIcon method={payment.method} />
              {payment.method}
            </span>
            <span
              className={`rounded-full border px-2.5 py-0.5 text-[11px] font-bold ${statusClass(
                payment.status,
              )}`}
            >
              {payment.status}
            </span>
            <span
              className={`rounded-full border px-2.5 py-0.5 text-[11px] font-bold ${settlementClass(
                payment.settlementStatus,
              )}`}
            >
              {payment.settlementStatus}
            </span>
          </div>
          <div className="mt-3 flex flex-col gap-1 sm:flex-row sm:items-end sm:justify-between">
            <div>
              <p className="text-[10px] font-black uppercase tracking-[0.16em] text-slate-400 dark:text-white/25">
                Amount
              </p>
              <p className="mt-1 text-2xl font-black tracking-tight text-slate-950 dark:text-white">
                {formatMoney(payment.amount)}
              </p>
            </div>
            <p className="text-xs font-semibold text-slate-400 dark:text-white/30">
              Received by {payment.receivedBy}
            </p>
          </div>
        </div>
        <ModalInfoGrid
          rows={[
            { label: "Receipt", value: payment.receiptNumber },
            { label: "Source", value: payment.source },
            { label: "Source Ref", value: payment.sourceReference },
            { label: "Account", value: payment.accountName || "Walk-in / Direct" },
            { label: "Direction", value: direction },
            { label: "Reference", value: payment.referenceNumber || "N/A" },
            { label: "Provider", value: payment.provider || "N/A" },
            { label: "Bank", value: payment.bankName || "N/A" },
            { label: "Terminal", value: payment.terminalId || "N/A" },
            { label: "Settlement", value: payment.settlementStatus },
            { label: "Received At", value: compactDate(payment.receivedAt) },
            { label: "Cash Session", value: payment.cashSessionId || "N/A" },
          ]}
        />
        {payment.parts?.length ? (
          <div className="rounded-xl border border-slate-100 bg-slate-50/80 p-3 dark:border-white/[0.06] dark:bg-white/[0.03]">
            <p className="text-[10px] font-black uppercase tracking-[0.16em] text-slate-400 dark:text-white/25">
              Mixed Payment Parts
            </p>
            <div className="mt-2 space-y-2">
              {payment.parts.map((part) => (
                <div
                  key={part.id}
                  className="flex items-center justify-between gap-3 rounded-lg bg-white px-3 py-2 text-xs dark:bg-black/20"
                >
                  <span className="font-bold text-slate-600 dark:text-white/60">
                    {part.method}
                    {part.provider ? ` · ${part.provider}` : ""}
                    {part.referenceNumber ? ` · ${part.referenceNumber}` : ""}
                  </span>
                  <span className="font-black text-slate-900 dark:text-white">
                    {formatMoney(part.amount)}
                  </span>
                </div>
              ))}
            </div>
          </div>
        ) : null}
        {(payment.voidReason || payment.refundReason) ? (
          <ModalWarning
            title={payment.voidReason ? "Void record" : "Refund record"}
            tone="danger"
          >
            {payment.voidReason || payment.refundReason}
          </ModalWarning>
        ) : (
          <ModalWarning title="Audit rule">
            Refund and void actions require confirmation, reason, role permission,
            and backend audit persistence before final processing.
          </ModalWarning>
        )}
      </div>
    </ProfessionalModal>
  );
}

function TopPaymentActionConfirmModal({
  action,
  recordCount,
  onClose,
  onConfirm,
}: {
  action: TopPaymentAction;
  recordCount: number;
  onClose: () => void;
  onConfirm: () => void;
}) {
  const isExport = action === "export";
  const isPrint = action === "print";
  const title = isExport
    ? "Confirm payment export"
    : isPrint
      ? "Confirm payment print"
      : "Open settlement workspace";
  const description = isExport
    ? "This will export the currently filtered payment records as a CSV file."
    : isPrint
      ? "This will generate a printable payment summary for the currently filtered records."
      : "This will move you to the QR/Card settlement workspace.";
  const confirmLabel = isExport
    ? "Export Records"
    : isPrint
      ? "Print Summary"
      : "Open Settlement";
  const tone = isExport ? "info" : isPrint ? "default" : "warning";
  return (
    <ProfessionalModal
      title={title}
      eyebrow="Action Confirmation"
      tone={tone}
      size="sm"
      zIndex={210}
      strongBackdrop
      onClose={onClose}
      description={description}
      footer={
        <ModalFooterActions
          cancelLabel="Cancel"
          confirmLabel={confirmLabel}
          tone={tone}
          onCancel={onClose}
          onConfirm={onConfirm}
          confirmIcon={
            isExport ? (
              <FileSpreadsheet className="h-4 w-4" />
            ) : isPrint ? (
              <Printer className="h-4 w-4" />
            ) : (
              <ShieldCheck className="h-4 w-4" />
            )
          }
        />
      }
    >
      <ModalInfoGrid
        rows={[
          {
            label: "Current Records",
            value: recordCount,
          },
          {
            label: "Date/Filter Scope",
            value: "Current filtered view",
          },
          {
            label: "Action Type",
            value: isExport ? "CSV Export" : isPrint ? "Print Statement" : "Settlement",
          },
        ]}
      />
      <div className="mt-4">
        <ModalWarning title="Review before continuing">
          Make sure the current filters and date range are correct before
          continuing with this payment action.
        </ModalWarning>
      </div>
    </ProfessionalModal>
  );
}

function PaymentActionConfirmModal({
  payment,
  action,
  onClose,
  onConfirm,
}: {
  payment: PaymentRecord;
  action: "void" | "refund";
  onClose: () => void;
  onConfirm: (reason: string) => void;
}) {
  const [reason, setReason] = useState("");
  const [error, setError] = useState<string | null>(null);
  const isVoid = action === "void";
  const cleanReason = reason.trim();
  const canContinue = cleanReason.length >= 4;
  const tone: "danger" | "violet" = isVoid ? "danger" : "violet";
  const eyebrow = isVoid ? "Void Approval" : "Refund Approval";
  const title = isVoid ? "Confirm payment void" : "Confirm payment refund";
  const confirmLabel = isVoid ? "Continue Void" : "Continue Refund";
  const helperText = isVoid
    ? "Use void only for wrong, duplicate, cancelled, or invalid payment records."
    : "Use refund only when money is returned or adjusted with approval.";
  function handleConfirm() {
    if (!canContinue) {
      setError("Reason must be at least 4 characters before continuing.");
      return;
    }
    onConfirm(cleanReason);
  }
  return (
    <ProfessionalModal
      title={title}
      eyebrow={eyebrow}
      tone={tone}
      size="sm"
      zIndex={230}
      strongBackdrop
      onClose={onClose}
      description={
        <span>
          {helperText} This action will update the backend payment status and
          save an immutable audit log with your reason.
        </span>
      }
      footer={
        <ModalFooterActions
          cancelLabel="Cancel"
          confirmLabel={confirmLabel}
          tone={tone}
          disabled={!canContinue}
          onCancel={onClose}
          onConfirm={handleConfirm}
          confirmIcon={
            isVoid ? (
              <LockKeyhole className="h-4 w-4" />
            ) : (
              <RefreshCcw className="h-4 w-4" />
            )
          }
        />
      }
    >
      <div className="space-y-4">
        <ModalInfoGrid
          rows={[
            {
              label: "Receipt",
              value: payment.receiptNumber,
            },
            {
              label: "Account",
              value: payment.accountName || "Direct",
            },
            {
              label: "Method",
              value: payment.method,
            },
            {
              label: "Amount",
              value: formatMoney(payment.amount),
            },
            {
              label: "Settlement",
              value: payment.settlementStatus,
            },
          ]}
        />
        <div>
          <FieldLabel>{isVoid ? "Void Reason" : "Refund Reason"}</FieldLabel>
          <textarea
            rows={4}
            value={reason}
            onChange={(event) => {
              setError(null);
              setReason(event.target.value);
            }}
            placeholder={
              isVoid
                ? "Example: Duplicate payment / wrong payment entry / order cancelled..."
                : "Example: Customer refund / overpaid amount / payment correction..."
            }
            className="w-full resize-none rounded-xl border border-slate-200 bg-white px-3.5 py-3 text-sm font-medium text-slate-900 outline-none transition placeholder:text-slate-400/70 focus:border-slate-400 focus:ring-3 focus:ring-slate-500/10 dark:border-white/10 dark:bg-white/[0.04] dark:text-white dark:placeholder:text-white/25 dark:focus:border-white/20"
          />
          {error ? (
            <p className="mt-2 text-xs font-bold text-red-600 dark:text-red-300">
              {error}
            </p>
          ) : (
            <p className="mt-2 text-xs font-medium text-slate-400 dark:text-white/25">
              Minimum 4 characters. This reason will be saved in the backend
              payment audit log.
            </p>
          )}
        </div>
        <ModalWarning
          title={isVoid ? "Void control rule" : "Refund control rule"}
          tone={isVoid ? "danger" : "warning"}
        >
          {isVoid
            ? "Void will not delete payment data. The original payment remains immutable and the reason is saved in backend audit logs."
            : "Refund requires a reason and saves refund metadata with backend audit history."}
        </ModalWarning>
      </div>
    </ProfessionalModal>
  );
}

/* ─── Payments workspace ──────────────────────────────────────────────────── */

function PaymentDateFilterDropdown({
  value,
  customDate,
  onChange,
  onCustomDateChange,
}: {
  value: CashDateFilter;
  customDate: string;
  onChange: (value: CashDateFilter) => void;
  onCustomDateChange: (value: string) => void;
}) {
  const hiddenDateRef = useRef<HTMLInputElement | null>(null);
  function openCalendar() {
    window.setTimeout(() => {
      hiddenDateRef.current?.focus();
      (
        hiddenDateRef.current as HTMLInputElement & {
          showPicker?: () => void;
        }
      )?.showPicker?.();
      hiddenDateRef.current?.click();
    }, 0);
  }
  return (
    <div className="relative">
      <SelectMenu
        label=""
        value={value}
        options={paymentDateOptions}
        onChange={(nextValue) => {
          onChange(nextValue);
          if (nextValue === "Custom") {
            openCalendar();
          }
        }}
      />
      <input
        ref={hiddenDateRef}
        data-ui="payment-custom-date-hidden-input"
        type="date"
        value={customDate}
        onChange={(event) => {
          onChange("Custom");
          onCustomDateChange(event.target.value);
        }}
        className="pointer-events-none absolute bottom-0 left-0 h-px w-px opacity-0"
        tabIndex={-1}
      />
    </div>
  );
}

function PaymentsWorkspace({ payments, allPayments, searchTerm, setSearchTerm, methodFilter, setMethodFilter, statusFilter, setStatusFilter, settlementFilter, setSettlementFilter, sourceFilter, setSourceFilter, paymentDateFilter, setPaymentDateFilter, paymentCustomDate, setPaymentCustomDate, resetFilters, onView, onVoid, onRefund, onReprint, onSourceBillReprint, }: {
  payments: PaymentRecord[];
  allPayments: PaymentRecord[];
  searchTerm: string;
  setSearchTerm: (value: string) => void;
  methodFilter: "All" | PaymentMethod;
  setMethodFilter: (value: "All" | PaymentMethod) => void;
  statusFilter: "All" | PaymentStatus;
  setStatusFilter: (value: "All" | PaymentStatus) => void;
  settlementFilter: "All" | SettlementStatus;
  setSettlementFilter: (value: "All" | SettlementStatus) => void;
  sourceFilter: "All" | PaymentSource;
  setSourceFilter: (value: "All" | PaymentSource) => void;
  paymentDateFilter: CashDateFilter;
  setPaymentDateFilter: (value: CashDateFilter) => void;
  paymentCustomDate: string;
  setPaymentCustomDate: (value: string) => void;
  resetFilters: () => void;
  onView: (payment: PaymentRecord) => void;
  onVoid: (payment: PaymentRecord) => void;
  onRefund: (payment: PaymentRecord) => void;
  onReprint: (payment: PaymentRecord) => void;
onSourceBillReprint: (payment: PaymentRecord) => void;
}) {
  const hasFilters =
    searchTerm.trim() !== "" ||
    methodFilter !== "All" ||
    statusFilter !== "All" ||
    settlementFilter !== "All" ||
    sourceFilter !== "All" ||
    paymentDateFilter !== "All" ||
    paymentCustomDate.trim() !== "";

  return (
    <>
      <section className="relative z-[80] mt-4">
        <div className="rounded-2xl border border-slate-200/70 bg-white p-4 shadow-sm shadow-slate-200/30 dark:border-white/[0.07] dark:bg-[#0d1117] dark:shadow-none">
          <div className="grid grid-cols-1 gap-2.5 xl:grid-cols-[1fr_145px_145px_160px_145px_145px_auto] xl:items-center">
            <div className="flex h-11 items-center gap-2.5 rounded-xl border border-slate-200 bg-slate-50/60 px-3.5 transition focus-within:border-emerald-400 focus-within:bg-white focus-within:ring-3 focus-within:ring-emerald-500/10 dark:border-white/10 dark:bg-white/[0.03] dark:focus-within:border-emerald-400/40 dark:focus-within:bg-white/[0.05]">
              <Search className="h-4 w-4 shrink-0 text-slate-400 dark:text-white/25" />
              <HydrationSafeInput
                value={searchTerm}
                onChange={(event: ChangeEvent<HTMLInputElement>) =>
                  setSearchTerm(event.target.value)
                }
                placeholder="Search receipts, invoices, accounts..."
                className="w-full bg-transparent text-sm font-medium text-slate-900 outline-none placeholder:text-slate-400/70 dark:text-white dark:placeholder:text-white/25"
              />
              {searchTerm ? (
                <button
                  type="button"
                  onClick={() => setSearchTerm("")}
                  className="text-slate-400 hover:text-slate-600 dark:text-white/25 dark:hover:text-white/50"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              ) : null}
            </div>

            <SelectMenu
              label=""
              value={methodFilter}
              options={paymentMethodOptions}
              onChange={setMethodFilter}
            />

            <SelectMenu
              label=""
              value={statusFilter}
              options={paymentStatusOptions}
              onChange={setStatusFilter}
            />

            <SelectMenu
              label=""
              value={settlementFilter}
              options={settlementStatusOptions}
              onChange={setSettlementFilter}
            />

            <SelectMenu
              label=""
              value={sourceFilter}
              options={sourceOptions}
              onChange={setSourceFilter}
            />

            <PaymentDateFilterDropdown
              value={paymentDateFilter}
              customDate={paymentCustomDate}
              onChange={setPaymentDateFilter}
              onCustomDateChange={setPaymentCustomDate}
            />


            <button
              type="button"
              onClick={resetFilters}
              disabled={!hasFilters}
              className={`flex h-11 items-center justify-center gap-1.5 rounded-xl px-4 text-sm font-bold transition ${
                hasFilters
                  ? "border border-red-200 bg-red-50 text-red-600 hover:bg-red-100 dark:border-red-400/20 dark:bg-red-500/[0.06] dark:text-red-400 dark:hover:bg-red-500/15"
                  : "cursor-default border border-slate-200 bg-slate-50/40 text-slate-400/50 dark:border-white/[0.06] dark:bg-white/[0.02] dark:text-white/20"
              }`}
            >
              <RotateCcw className="h-3.5 w-3.5" />
              Reset
            </button>
          </div>

          <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-3 dark:border-white/[0.05]">
            <span className="text-xs text-slate-500 dark:text-white/35">
              <span className="font-bold text-slate-800 dark:text-white">
                {payments.length}
              </span>{" "}
              of{" "}
              <span className="font-bold text-slate-800 dark:text-white">
                {allPayments.length}
              </span>{" "}
              records
            </span>
<div className="flex flex-wrap gap-1.5">
              {[methodFilter, statusFilter, settlementFilter, sourceFilter, paymentDateFilter]
                .filter((filter) => filter !== "All")
                .map((filter) => (
                  <span
                    key={filter}
                    className="rounded-full border border-slate-200/80 bg-slate-100/70 px-2.5 py-0.5 text-[11px] font-bold text-slate-600 dark:border-white/10 dark:bg-white/[0.06] dark:text-white/45"
                  >
                    {filter}
                  </span>
                ))}
            </div>
          </div>
        </div>
      </section>

      <PaymentsTable
        payments={payments}
        onView={onView}
        onVoid={onVoid}
        onRefund={onRefund}
        onReprint={onReprint}
        onSourceBillReprint={onSourceBillReprint}
      />

      <PaymentsMobileList
        payments={payments}
        onView={onView}
        onVoid={onVoid}
        onRefund={onRefund}
        onReprint={onReprint}
        onSourceBillReprint={onSourceBillReprint}
      />
    </>
  );
}

function PaymentsTable({ payments, onView, onVoid, onRefund, onReprint, onSourceBillReprint, }: {
  payments: PaymentRecord[];
  onView: (payment: PaymentRecord) => void;
  onVoid: (payment: PaymentRecord) => void;
  onRefund: (payment: PaymentRecord) => void;
  onReprint: (payment: PaymentRecord) => void;
onSourceBillReprint: (payment: PaymentRecord) => void;
}) {
  const gridCols =
    "grid-cols-[minmax(210px,1.2fr)_minmax(170px,0.9fr)_minmax(190px,1fr)_120px_110px_minmax(135px,0.75fr)_145px_118px]";

  return (
    <section className="relative z-0 mt-4 hidden overflow-hidden rounded-2xl border border-slate-200/70 bg-white shadow-sm shadow-slate-200/30 dark:border-white/[0.07] dark:bg-[#0d1117] dark:shadow-none xl:block">
      <div
        className={`grid ${gridCols} items-center border-b border-slate-100 px-4 py-3 dark:border-white/[0.06]`}
      >
        {[
          "Receipt",
          "Source",
          "Account",
          "Direction",
          "Method",
          "Amount",
          "Status",
          "Actions",
        ].map((heading, index) => (
          <div
            key={heading}
            className={`text-[10px] font-black uppercase tracking-[0.16em] text-slate-400 dark:text-white/25 ${
              index === 3 || index === 4 ? "text-center" : ""
            } ${index === 7 ? "text-right" : ""}`}
          >
            {heading}
          </div>
        ))}
      </div>

      <div className="divide-y divide-slate-100/80 dark:divide-white/[0.04]">
        {payments.map((payment) => {
          const direction = getPaymentDirection(payment);

          return (
            <div
              key={payment.id}
              className={`grid ${gridCols} items-center px-4 py-4 text-sm transition-colors duration-100 hover:bg-slate-50/80 dark:hover:bg-white/[0.025]`}
            >
              <div className="min-w-0 pr-4">
                <div className="truncate font-bold text-slate-900 dark:text-white">
                  {payment.receiptNumber}
                </div>
                <div className="mt-0.5 truncate text-[11px] font-medium text-slate-400 dark:text-white/25">
                  {compactDate(payment.receivedAt)} · {payment.id}
                </div>
              </div>

              <div className="min-w-0 pr-4">
                <div className="truncate font-semibold text-slate-700 dark:text-white/65">
                  {payment.source}
                </div>
                <div className="mt-0.5 truncate text-[11px] font-medium text-slate-400 dark:text-white/25">
                  {payment.sourceReference}
                </div>
              </div>

              <div className="min-w-0 pr-4">
                <div className="truncate font-semibold text-slate-700 dark:text-white/65">
                  {payment.accountName || "Direct"}
                </div>
                <div className="mt-0.5 truncate text-[11px] font-medium text-slate-400 dark:text-white/25">
                  {payment.accountId || "No ledger"}
                </div>
              </div>

              <div className="flex justify-center">
                <span
                  className={`inline-flex h-7 items-center justify-center whitespace-nowrap rounded-full border px-2.5 text-[11px] font-bold leading-none ${directionClass(
                    direction,
                  )}`}
                >
                  {direction}
                </span>
              </div>

              <div className="flex justify-center">
                <span
                  className={`inline-flex h-7 items-center justify-center gap-1.5 whitespace-nowrap rounded-full border px-2.5 text-[11px] font-bold leading-none ${methodClass(
                    payment.method,
                  )}`}
                >
                  <MethodIcon method={payment.method} />
                  {payment.method}
                </span>
              </div>

              <div className="min-w-0 pr-4">
                <div className="truncate font-black text-slate-900 dark:text-white">
                  {formatMoney(payment.amount)}
                </div>
                <div className="mt-0.5 truncate text-[11px] font-medium text-slate-400 dark:text-white/25">
                  {payment.referenceNumber ||
                    payment.provider ||
                    payment.bankName ||
                    "No reference"}
                </div>
              </div>

              <div className="min-w-0 pr-3">
                <div className="flex min-w-0 flex-col items-start gap-1.5">
                  <span
                    className={`inline-flex h-7 max-w-full items-center whitespace-nowrap rounded-full border px-2.5 text-[11px] font-bold leading-none ${statusClass(
                      payment.status,
                    )}`}
                  >
                    {payment.status}
                  </span>

                  <span
                    className={`inline-flex h-6 max-w-full items-center whitespace-nowrap rounded-full border px-2 text-[10px] font-bold leading-none ${settlementClass(
                      payment.settlementStatus,
                    )}`}
                  >
                    {payment.settlementStatus}
                  </span>
                </div>
              </div>

              <div className="flex min-w-[118px] items-center justify-end gap-1">
                <IconBtn
                  title="View detail"
                  onClick={() => onView(payment)}
                  icon={<Eye className="h-3.5 w-3.5" />}
                />

                <IconBtn
                  title="View original POS bill"
                  onClick={() => onSourceBillReprint(payment)}
                  icon={<ReceiptText className="h-3.5 w-3.5" />}
                />
                <IconBtn
                  title="Print payment receipt"
                  onClick={() => onReprint(payment)}
                  icon={<Printer className="h-3.5 w-3.5" />}
                />

                <IconBtn
                  title="Refund payment"
                  onClick={() => onRefund(payment)}
                  icon={<RefreshCcw className="h-3.5 w-3.5" />}
                  disabled={
                    payment.method === "Credit" ||
                    payment.status === "Voided" ||
                    payment.status === "Refunded"
                  }
                />

                <IconBtn
                  title="Void payment record"
                  onClick={() => onVoid(payment)}
                  icon={<LockKeyhole className="h-3.5 w-3.5" />}
                  danger
                  disabled={
                    payment.status === "Voided" ||
                    payment.status === "Refunded"
                  }
                />
              </div>
            </div>
          );
        })}
      </div>

      {payments.length === 0 ? (
        <EmptyState
          title="No payment records found"
          message="Adjust search/filter options or create a backend payment record."
        />
      ) : null}
    </section>
  );
}

function PaymentsMobileList({ payments, onView, onVoid, onRefund, onReprint, onSourceBillReprint, }: {
  payments: PaymentRecord[];
  onView: (payment: PaymentRecord) => void;
  onVoid: (payment: PaymentRecord) => void;
  onRefund: (payment: PaymentRecord) => void;
  onReprint: (payment: PaymentRecord) => void;
onSourceBillReprint: (payment: PaymentRecord) => void;
}) {
  return (
    <section className="mt-4 space-y-3 xl:hidden">
      {payments.map((payment) => {
        const direction = getPaymentDirection(payment);

        return (
          <div
            key={payment.id}
            className="rounded-2xl border border-slate-200/70 bg-white p-4 shadow-sm shadow-slate-200/30 dark:border-white/[0.07] dark:bg-[#0d1117] dark:shadow-none"
          >
            <div className="flex items-start justify-between gap-4">
              <div className="flex min-w-0 items-start gap-3">
                <div
                  className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border ${methodClass(
                    payment.method,
                  )}`}
                >
                  <MethodIcon method={payment.method} />
                </div>

                <div className="min-w-0">
                  <h3 className="truncate text-sm font-bold text-slate-900 dark:text-white">
                    {payment.receiptNumber}
                  </h3>
                  <p className="mt-0.5 text-[11px] font-medium text-slate-400 dark:text-white/30">
                    {payment.sourceReference}
                  </p>
                </div>
              </div>

              <p className="shrink-0 text-sm font-bold text-slate-900 dark:text-white">
                {formatMoney(payment.amount)}
              </p>
            </div>

            <div className="mt-3 flex flex-wrap gap-1.5">
              <span
                className={`rounded-full border px-2.5 py-0.5 text-[11px] font-bold ${directionClass(
                  direction,
                )}`}
              >
                {direction}
              </span>

              <span
                className={`rounded-full border px-2.5 py-0.5 text-[11px] font-bold ${methodClass(
                  payment.method,
                )}`}
              >
                {payment.method}
              </span>

              <span
                className={`rounded-full border px-2.5 py-0.5 text-[11px] font-bold ${statusClass(
                  payment.status,
                )}`}
              >
                {payment.status}
              </span>

              <span
                className={`rounded-full border px-2.5 py-0.5 text-[11px] font-bold ${settlementClass(
                  payment.settlementStatus,
                )}`}
              >
                {payment.settlementStatus}
              </span>
            </div>

            <div className="mt-3 rounded-xl border border-slate-100 bg-slate-50/60 px-3 py-2.5 dark:border-white/[0.05] dark:bg-white/[0.02]">
              {[
                ["Account", payment.accountName || "Direct"],
                ["Reference", payment.referenceNumber || "—"],
                ["Received", compactDate(payment.receivedAt)],
              ].map(([label, value]) => (
                <div
                  key={label}
                  className="flex items-center justify-between gap-4 py-0.5 text-xs"
                >
                  <span className="font-medium text-slate-400 dark:text-white/28">
                    {label}
                  </span>
                  <span className="truncate font-semibold text-slate-700 dark:text-white/65">
                    {value}
                  </span>
                </div>
              ))}
            </div>

            <div className="mt-3 grid grid-cols-5 gap-2">
              <button
                type="button"
                onClick={() => onView(payment)}
                className="rounded-xl bg-slate-900 px-2 py-2.5 text-xs font-bold text-white transition active:scale-[0.97] dark:bg-white dark:text-slate-900"
              >
                View
              </button>

              <button
                type="button"
                onClick={() => onSourceBillReprint(payment)}
                className="rounded-xl border border-cyan-200 bg-cyan-50 px-2 py-2.5 text-xs font-bold text-cyan-700 transition active:scale-[0.97] dark:border-cyan-400/20 dark:bg-cyan-500/[0.06] dark:text-cyan-300"
              >
                Bill
              </button>
              <button
                type="button"
                onClick={() => onReprint(payment)}
                className="rounded-xl border border-slate-200 bg-white px-2 py-2.5 text-xs font-bold text-slate-700 transition active:scale-[0.97] dark:border-white/10 dark:bg-white/[0.05] dark:text-white/65"
              >
                Print
              </button>

              <button
                type="button"
                onClick={() => onRefund(payment)}
                disabled={
                  payment.method === "Credit" ||
                  payment.status === "Voided" ||
                  payment.status === "Refunded"
                }
                className="rounded-xl border border-violet-200 bg-violet-50 px-2 py-2.5 text-xs font-bold text-violet-700 transition active:scale-[0.97] disabled:cursor-not-allowed disabled:opacity-35 dark:border-violet-400/20 dark:bg-violet-500/[0.06] dark:text-violet-300"
              >
                Refund
              </button>

              <button
                type="button"
                onClick={() => onVoid(payment)}
                disabled={
                  payment.status === "Voided" || payment.status === "Refunded"
                }
                className="rounded-xl border border-red-200 bg-red-50 px-2 py-2.5 text-xs font-bold text-red-700 transition active:scale-[0.97] disabled:cursor-not-allowed disabled:opacity-35 dark:border-red-400/20 dark:bg-red-500/[0.06] dark:text-red-300"
              >
                Void
              </button>
            </div>
          </div>
        );
      })}

      {payments.length === 0 ? (
        <EmptyState
          title="No payment records found"
          message="Adjust search/filter options or create a backend payment record."
        />
      ) : null}
    </section>
  );
}

/* ─── Cash drawer / Settlement / Audit / Reports ─────────────────────────── */

function CashDrawerWorkspace({
  payments,
  sessionPayments,
  cashMovements,
  currentSession,
  sessions,
  isLoading,
  error,
  openingCash,
  setOpeningCash,
  countedCash,
  setCountedCash,
  closeNote,
  setCloseNote,
  onOpenSession,
  onCloseSession,
  onCreateCashMovement,
  onVoidCashMovement,
  onReload,
}: {
  payments: PaymentRecord[];
  sessionPayments: PaymentRecord[];
  cashMovements: CashDrawerMovement[];
  currentSession: BackendCashSession | null;
  sessions: BackendCashSession[];
  isLoading: boolean;
  error: string | null;
  openingCash: string;
  setOpeningCash: (value: string) => void;
  countedCash: string;
  setCountedCash: (value: string) => void;
  closeNote: string;
  setCloseNote: (value: string) => void;
  onOpenSession: () => void;
  onCloseSession: () => void;
  onCreateCashMovement: (payload: CreateCashMovementPayload) => Promise<void>;
  onVoidCashMovement: (movement: CashDrawerMovement, reason: string) => Promise<void>;
  onReload: () => void;
}) {
  const [movementModal, setMovementModal] =
    useState<CashMovementModalType | null>(null);
  const [manualMovementModal, setManualMovementModal] =
    useState<CashMovementModalType | null>(null);
  const [movementDateFilter, setMovementDateFilter] =
    useState<CashDateFilter>("All");
  const [movementCustomDate, setMovementCustomDate] = useState("");
  const [sessionDateFilter, setSessionDateFilter] =
    useState<CashDateFilter>("All");
  const [sessionCustomDate, setSessionCustomDate] = useState("");
  const [isCloseConfirmOpen, setIsCloseConfirmOpen] = useState(false);
  const [cashDrawerConfirm, setCashDrawerConfirm] =
    useState<CashDrawerConfirmAction | null>(null);
  const cashInRecords = currentSession
    ? sessionPayments.filter((payment) => getCashInAmount(payment) > 0)
    : payments.filter((payment) => getCashInAmount(payment) > 0);
  const cashOutRecords = currentSession
    ? sessionPayments.filter((payment) => getCashOutAmount(payment) > 0)
    : payments.filter((payment) => getCashOutAmount(payment) > 0);
  const countedValue = toNumber(countedCash);
  const previewDifference = currentSession
    ? roundMoney(countedValue - toNumber(currentSession.expectedCash))
    : 0;
  const filteredCashSessions = sessions.filter((session) =>
    matchesCashDateFilter(
      session.openedAt,
      sessionDateFilter,
      sessionCustomDate,
    ),
  );
  const movementRecords =
    movementModal === "Cash In" ? cashInRecords : cashOutRecords;
  const filteredMovementRecords = movementRecords.filter((payment) =>
    matchesCashDateFilter(
      payment.receivedAt,
      movementDateFilter,
      movementCustomDate,
    ),
  );
  const manualMovementRecords = cashMovements.filter(
    (movement) =>
      movement.direction === movementModal &&
      matchesCashDateFilter(
        movement.createdAt,
        movementDateFilter,
        movementCustomDate,
      ),
  );
  function confirmCashDrawerAction() {
    if (!cashDrawerConfirm) return;
    const action = cashDrawerConfirm;
    setCashDrawerConfirm(null);
    if (action.type === "open-drawer") {
      onOpenSession();
      return;
    }
    if (action.type === "print-statement") {
      if (!currentSession) return;
      printCashDrawerStatement(
        currentSession,
        cashInRecords,
        cashOutRecords,
        cashMovements,
      );
      return;
    }
    printCashMovementVoucher(action.movement);
  }
  return (
    <section className="mt-4 space-y-4">
      {error ? (
        <div className="flex items-start gap-3 rounded-2xl border border-red-200 bg-red-50 px-4 py-3 text-sm font-semibold text-red-700 dark:border-red-400/20 dark:bg-red-500/[0.06] dark:text-red-300">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
          <span>{error}</span>
        </div>
      ) : null}
      {currentSession ? (
        <>
          <div className="rounded-2xl border border-slate-200/70 bg-white p-4 shadow-sm shadow-slate-200/25 dark:border-white/[0.07] dark:bg-[#0d1117] dark:shadow-none">
            <div className="flex flex-col gap-4 xl:flex-row xl:items-center xl:justify-between">
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="inline-flex items-center gap-1.5 rounded-full border border-sky-200 bg-sky-50 px-2.5 py-1 text-[10px] font-black uppercase tracking-[0.18em] text-sky-700 dark:border-sky-400/20 dark:bg-sky-500/[0.06] dark:text-sky-300">
                    <span className="h-1.5 w-1.5 rounded-full bg-sky-500" />
                    Active Drawer
                  </span>
                  <span className="inline-flex rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-1 text-[10px] font-black uppercase tracking-[0.14em] text-emerald-700 dark:border-emerald-400/20 dark:bg-emerald-500/[0.06] dark:text-emerald-300">
                    {currentSession.status}
                  </span>
                </div>
                <h2 className="mt-2 truncate text-lg font-black tracking-tight text-slate-900 dark:text-white">
                  {currentSession.sessionNumber}
                </h2>
                <p className="mt-1 text-xs font-medium text-slate-500 dark:text-white/35">
                  {currentSession.terminalId || "Terminal"} ·{" "}
                  {currentSession.openedByName || "Staff"} · Opened{" "}
                  {compactDate(currentSession.openedAt)}
                </p>
              </div>
              <button
                type="button"
                onClick={onReload}
                className="inline-flex h-10 shrink-0 items-center justify-center gap-2 rounded-xl border border-slate-200 bg-slate-50 px-3.5 text-xs font-black text-slate-600 transition hover:border-slate-300 hover:bg-white active:scale-[0.98] dark:border-white/10 dark:bg-white/[0.04] dark:text-white/55 dark:hover:border-white/15 dark:hover:bg-white/[0.07]"
              >
                <RefreshCcw
                  className={`h-3.5 w-3.5 ${isLoading ? "animate-spin" : ""}`}
                />
                Reload
              </button>
            </div>
            <div className="mt-4 grid grid-cols-2 gap-2.5 xl:grid-cols-4">
              <StatTile
                label="Opening Cash"
                value={formatMoney(currentSession.openingCash)}
              />
              <StatTile label="Cash In" value={formatMoney(currentSession.cashIn)} />
              <StatTile
                label="Cash Out"
                value={formatMoney(currentSession.cashOut)}
              />
              <StatTile
                label="Expected Cash"
                value={formatMoney(currentSession.expectedCash)}
              />
            </div>
          </div>
          <div className="grid grid-cols-1 gap-4 xl:grid-cols-[0.78fr_1.22fr]">
            <div className="rounded-2xl border border-slate-200/70 bg-white p-4 shadow-sm shadow-slate-200/25 dark:border-white/[0.07] dark:bg-[#0d1117] dark:shadow-none">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-[9px] font-black uppercase tracking-[0.2em] text-sky-600 dark:text-sky-400">
                    Drawer Control
                  </p>
                  <h3 className="mt-1 text-base font-black tracking-tight text-slate-900 dark:text-white">
                    Cash Operations
                  </h3>
                  <p className="mt-1 text-[11px] font-medium leading-5 text-slate-500 dark:text-white/35">
                    Record petty cash, urgent purchases, owner deposits, and drawer close.
                  </p>
                </div>
              </div>
              <div className="mt-4 grid grid-cols-2 gap-2.5">
                <button
                  type="button"
                  onClick={() => setManualMovementModal("Cash In")}
                  className="inline-flex h-11 items-center justify-center gap-2 rounded-xl border border-emerald-200/80 bg-emerald-50 text-xs font-black text-emerald-700 transition hover:bg-emerald-100 active:scale-[0.98] dark:border-emerald-400/20 dark:bg-emerald-500/[0.06] dark:text-emerald-300 dark:hover:bg-emerald-500/15"
                >
                  <Banknote className="h-3.5 w-3.5" />
                  Cash In
                </button>
                <button
                  type="button"
                  onClick={() => setManualMovementModal("Cash Out")}
                  className="inline-flex h-11 items-center justify-center gap-2 rounded-xl border border-red-200/80 bg-red-50 text-xs font-black text-red-700 transition hover:bg-red-100 active:scale-[0.98] dark:border-red-400/20 dark:bg-red-500/[0.06] dark:text-red-300 dark:hover:bg-red-500/15"
                >
                  <Landmark className="h-3.5 w-3.5" />
                  Cash Out
                </button>
                <button
                  type="button"
                  onClick={() => setCashDrawerConfirm({ type: "print-statement" })}
                  className="col-span-2 inline-flex h-11 items-center justify-center gap-2 rounded-xl border border-sky-200/80 bg-sky-50 text-xs font-black text-sky-700 transition hover:bg-sky-100 active:scale-[0.98] dark:border-sky-400/20 dark:bg-sky-500/[0.06] dark:text-sky-300 dark:hover:bg-sky-500/15"
                >
                  <Printer className="h-3.5 w-3.5" />
                  Print Statement
                </button>
              </div>
              <div>
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-[1fr_auto] sm:items-end">
                  <div>
                    <FieldLabel>Counted Cash</FieldLabel>
                    <HydrationSafeInput
                      type="number"
                      value={countedCash}
                      onChange={(event: ChangeEvent<HTMLInputElement>) =>
                        setCountedCash(event.target.value)
                      }
                      placeholder="Enter counted cash"
                      className="h-11 w-full rounded-xl border border-slate-200 bg-slate-50/70 px-3.5 text-sm font-bold text-slate-900 outline-none transition placeholder:text-slate-400/70 focus:border-emerald-400 focus:bg-white focus:ring-3 focus:ring-emerald-500/10 dark:border-white/10 dark:bg-white/[0.04] dark:text-white dark:placeholder:text-white/25 dark:focus:border-emerald-400/50 dark:focus:bg-white/[0.06]"
                    />
                  </div>
                  <button
                    type="button"
                    onClick={() => setCountedCash(String(currentSession.expectedCash))}
                    className="inline-flex h-11 items-center justify-center rounded-xl border border-slate-200 bg-white px-3.5 text-xs font-black text-slate-600 transition hover:bg-slate-50 active:scale-[0.98] dark:border-white/10 dark:bg-white/[0.04] dark:text-white/60 dark:hover:bg-white/[0.07]"
                  >
                    Use Expected
                  </button>
                </div>
                <div className="mt-3">
                  <FieldLabel>Close Note</FieldLabel>
                  <textarea
                    rows={3}
                    value={closeNote}
                    onChange={(event) => setCloseNote(event.target.value)}
                    placeholder="Optional note for drawer close..."
                    className="w-full resize-none rounded-xl border border-slate-200 bg-slate-50/70 px-3.5 py-2.5 text-sm font-medium text-slate-900 outline-none transition placeholder:text-slate-400/70 focus:border-emerald-400 focus:bg-white focus:ring-3 focus:ring-emerald-500/10 dark:border-white/10 dark:bg-white/[0.04] dark:text-white dark:placeholder:text-white/25 dark:focus:border-emerald-400/50 dark:focus:bg-white/[0.06]"
                  />
                </div>
                <div className="mt-3 grid grid-cols-2 gap-2.5">
                  <StatTile
                    label="Difference"
                    value={countedCash ? formatMoney(previewDifference) : "Not counted"}
                    danger={Boolean(countedCash) && previewDifference !== 0}
                  />
                  <StatTile
                    label="Records"
                    value={String(
                      cashInRecords.length +
                        cashOutRecords.length +
                        cashMovements.length,
                    )}
                  />
                </div>
                <button
                  type="button"
                  disabled={!countedCash || isLoading}
                  onClick={() => setIsCloseConfirmOpen(true)}
                  className="mt-4 inline-flex h-11 w-full items-center justify-center gap-2 rounded-xl bg-white px-4 text-sm font-black text-slate-900 shadow-sm shadow-slate-300/30 transition hover:bg-slate-100 active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-40 dark:bg-white dark:text-slate-950 dark:shadow-none dark:hover:bg-white/90"
                >
                  <ShieldCheck className="h-4 w-4" />
                  Close Drawer
                </button>
              </div>
            </div>
            <div className="rounded-2xl border border-slate-200/70 bg-white p-4 shadow-sm shadow-slate-200/25 dark:border-white/[0.07] dark:bg-[#0d1117] dark:shadow-none">
              <div className="mb-4 flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
                <div className="min-w-0">
                  <p className="text-[9px] font-black uppercase tracking-[0.2em] text-emerald-600 dark:text-emerald-400">
                    Current Session
                  </p>
                  <h3 className="mt-1 text-base font-black tracking-tight text-slate-900 dark:text-white">
                    Cash Movement Records
                  </h3>
                  <p className="mt-1 text-[11px] font-medium leading-5 text-slate-500 dark:text-white/35">
                    Backend cash-in, cash-out, and manual drawer movements.
                  </p>
                </div>
                <div className="flex shrink-0 gap-2">
                  <span className="rounded-full border border-emerald-200/70 bg-emerald-50 px-3 py-1.5 text-[11px] font-black text-emerald-700 dark:border-emerald-400/20 dark:bg-emerald-500/[0.06] dark:text-emerald-300">
                    In {formatMoney(
                      cashMovements
                        .filter((movement) => movement.direction === "Cash In")
                        .reduce((sum, movement) => sum + movement.amount, 0),
                    )}
                  </span>
                  <span className="rounded-full border border-red-200/70 bg-red-50 px-3 py-1.5 text-[11px] font-black text-red-700 dark:border-red-400/20 dark:bg-red-500/[0.06] dark:text-red-300">
                    Out {formatMoney(
                      cashMovements
                        .filter((movement) => movement.direction === "Cash Out")
                        .reduce((sum, movement) => sum + movement.amount, 0),
                    )}
                  </span>
                </div>
              </div>
              <ManualCashMovementPanel
                movements={cashMovements}
                onPrintMovement={(movement) =>
                  setCashDrawerConfirm({ type: "print-voucher", movement })
                }
                onVoidMovement={onVoidCashMovement}
              />
              <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
                <MiniPaymentPanel
                  title="Cash In"
                  payments={cashInRecords}
                  manualMovements={cashMovements.filter(
                    (movement) => movement.direction === "Cash In",
                  )}
                  amountGetter={getCashInAmount}
                  onOpen={() => {
                    setMovementModal("Cash In");
                    setMovementDateFilter("All");
                    setMovementCustomDate("");
                  }}
                />
                <MiniPaymentPanel
                  title="Cash Out"
                  payments={cashOutRecords}
                  manualMovements={cashMovements.filter(
                    (movement) => movement.direction === "Cash Out",
                  )}
                  amountGetter={getCashOutAmount}
                  onOpen={() => {
                    setMovementModal("Cash Out");
                    setMovementDateFilter("All");
                    setMovementCustomDate("");
                  }}
                />
              </div>
            </div>
          </div>
        </>
      ) : (
        <div className="rounded-2xl border border-slate-200/70 bg-white p-5 shadow-sm shadow-slate-200/25 dark:border-white/[0.07] dark:bg-[#0d1117] dark:shadow-none">
          <div className="grid grid-cols-1 gap-4 xl:grid-cols-[1fr_420px] xl:items-center">
            <div className="min-w-0">
              <span className="inline-flex items-center gap-1.5 rounded-full border border-amber-200 bg-amber-50 px-2.5 py-1 text-[10px] font-black uppercase tracking-[0.18em] text-amber-700 dark:border-amber-400/20 dark:bg-amber-500/[0.06] dark:text-amber-300">
                <LockKeyhole className="h-3.5 w-3.5" />
                Drawer Closed
              </span>
              <h2 className="mt-3 text-xl font-black tracking-tight text-slate-900 dark:text-white">
                Open Cash Drawer
              </h2>
              <p className="mt-1 max-w-2xl text-sm font-medium leading-6 text-slate-500 dark:text-white/35">
                No drawer is open for this terminal. Open a backend cash session before daily cash operations.
              </p>
            </div>
            <div className="rounded-2xl border border-slate-100 bg-slate-50/70 p-4 dark:border-white/[0.05] dark:bg-white/[0.02]">
              <FieldLabel>Opening Cash</FieldLabel>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-[1fr_auto]">
                <HydrationSafeInput
                  type="number"
                  value={openingCash}
                  onChange={(event: ChangeEvent<HTMLInputElement>) =>
                    setOpeningCash(event.target.value)
                  }
                  placeholder="Opening cash amount"
                  className="h-11 w-full rounded-xl border border-slate-200 bg-white px-3.5 text-sm font-bold text-slate-900 outline-none transition placeholder:text-slate-400/70 focus:border-emerald-400 focus:ring-3 focus:ring-emerald-500/10 dark:border-white/10 dark:bg-white/[0.05] dark:text-white dark:placeholder:text-white/25 dark:focus:border-emerald-400/50"
                />
                <button
                  type="button"
                  disabled={isLoading || openingCash.trim() === ""}
                  onClick={() => setCashDrawerConfirm({ type: "open-drawer" })}
                  className="inline-flex h-11 items-center justify-center gap-2 rounded-xl bg-slate-900 px-4 text-sm font-black text-white transition hover:bg-slate-800 active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-40 dark:bg-white dark:text-slate-950 dark:hover:bg-white/90"
                >
                  <Banknote className="h-4 w-4" />
                  Open
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
      <div className="rounded-2xl border border-slate-200/70 bg-white p-4 shadow-sm shadow-slate-200/25 dark:border-white/[0.07] dark:bg-[#0d1117] dark:shadow-none">
        <div className="mb-4 flex flex-col gap-3 lg:flex-row lg:items-start lg:justify-between">
          <div className="min-w-0">
            <p className="text-[9px] font-black uppercase tracking-[0.2em] text-violet-600 dark:text-violet-400">
              Session History
            </p>
            <h3 className="mt-1 text-base font-black tracking-tight text-slate-900 dark:text-white">
              Cash Drawer History
            </h3>
            <p className="mt-1 text-[11px] font-medium leading-5 text-slate-500 dark:text-white/35">
              Backend-stored drawer open and close records with date filtering.
            </p>
          </div>
          <CashDateFilterControls
            value={sessionDateFilter}
            customDate={sessionCustomDate}
            onChange={setSessionDateFilter}
            onCustomDateChange={(value) => {
              setSessionCustomDate(value);
              setSessionDateFilter("Custom");
            }}
          />
        </div>
        <div className="grid grid-cols-1 gap-2.5 xl:grid-cols-2">
          {filteredCashSessions.slice(0, 12).map((session) => (
            <div
              key={session.id}
              className="rounded-xl border border-slate-100 bg-slate-50/60 p-3.5 dark:border-white/[0.05] dark:bg-white/[0.02]"
            >
              <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
                <div className="min-w-0">
                  <p className="truncate text-sm font-bold text-slate-900 dark:text-white">
                    {session.sessionNumber}
                  </p>
                  <p className="mt-0.5 text-[11px] font-medium text-slate-400 dark:text-white/30">
                    {compactDate(session.openedAt)} · {session.openedByName}
                    {session.closedAt ? ` · Closed ${compactDate(session.closedAt)}` : ""}
                  </p>
                </div>
                <span
                  className={`w-fit rounded-full border px-2.5 py-0.5 text-[11px] font-bold ${
                    String(session.status).toUpperCase() === "OPEN"
                      ? "border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-400/20 dark:bg-emerald-500/[0.06] dark:text-emerald-300"
                      : "border-slate-200 bg-slate-50 text-slate-600 dark:border-white/10 dark:bg-white/[0.04] dark:text-white/45"
                  }`}
                >
                  {session.status}
                </span>
              </div>
              <div className="mt-3 grid grid-cols-2 gap-2 text-xs sm:grid-cols-4">
                <div>
                  <p className="font-bold text-slate-400 dark:text-white/25">
                    Opening
                  </p>
                  <p className="mt-0.5 font-black text-slate-800 dark:text-white/75">
                    {formatMoney(session.openingCash)}
                  </p>
                </div>
                <div>
                  <p className="font-bold text-slate-400 dark:text-white/25">
                    Expected
                  </p>
                  <p className="mt-0.5 font-black text-slate-800 dark:text-white/75">
                    {formatMoney(session.expectedCash)}
                  </p>
                </div>
                <div>
                  <p className="font-bold text-slate-400 dark:text-white/25">
                    Counted
                  </p>
                  <p className="mt-0.5 font-black text-slate-800 dark:text-white/75">
                    {session.countedCash === null
                      ? "—"
                      : formatMoney(session.countedCash)}
                  </p>
                </div>
                <div>
                  <p className="font-bold text-slate-400 dark:text-white/25">
                    Difference
                  </p>
                  <p
                    className={`mt-0.5 font-black ${
                      Number(session.difference ?? 0) !== 0
                        ? "text-amber-600 dark:text-amber-300"
                        : "text-slate-800 dark:text-white/75"
                    }`}
                  >
                    {session.difference === null
                      ? "—"
                      : formatMoney(session.difference)}
                  </p>
                </div>
              </div>
            </div>
          ))}
          {filteredCashSessions.length === 0 ? (
            <div className="xl:col-span-2">
              <EmptyState
                title="No cash sessions found"
                message="No drawer sessions found for the selected date filter."
              />
            </div>
          ) : null}
        </div>
      </div>
      {cashDrawerConfirm ? (
        <CashDrawerActionConfirmModal
          action={cashDrawerConfirm}
          session={currentSession}
          onClose={() => setCashDrawerConfirm(null)}
          onConfirm={confirmCashDrawerAction}
        />
      ) : null}
      {manualMovementModal ? (
        <CreateCashMovementModal
          type={manualMovementModal}
          onSubmit={onCreateCashMovement}
          onClose={() => setManualMovementModal(null)}
        />
      ) : null}
      {movementModal ? (
        <CashMovementHistoryModal
          type={movementModal}
          payments={filteredMovementRecords}
          manualMovements={manualMovementRecords}
          total={
            filteredMovementRecords.reduce(
              (sum, payment) =>
                sum +
                (movementModal === "Cash In"
                  ? getCashInAmount(payment)
                  : getCashOutAmount(payment)),
              0,
            ) +
            manualMovementRecords.reduce(
              (sum, movement) => sum + movement.amount,
              0,
            )
          }
          dateFilter={movementDateFilter}
          customDate={movementCustomDate}
          amountGetter={
            movementModal === "Cash In" ? getCashInAmount : getCashOutAmount
          }
          onDateFilterChange={setMovementDateFilter}
          onCustomDateChange={(value) => {
            setMovementCustomDate(value);
            setMovementDateFilter("Custom");
          }}
          onClose={() => setMovementModal(null)}
        />
      ) : null}
    
      {isCloseConfirmOpen && currentSession ? (
        <CloseDrawerConfirmModal
          session={currentSession}
          countedCash={countedCash}
          closeNote={closeNote}
          previewDifference={previewDifference}
          isLoading={isLoading}
          onClose={() => setIsCloseConfirmOpen(false)}
          onConfirm={() => {
            setIsCloseConfirmOpen(false);
            onCloseSession();
          }}
        />
      ) : null}
    </section>
  );
}

function CashDrawerActionConfirmModal({
  action,
  session,
  onClose,
  onConfirm,
}: {
  action: CashDrawerConfirmAction;
  session: BackendCashSession | null;
  onClose: () => void;
  onConfirm: () => void;
}) {
  const isOpenDrawer = action.type === "open-drawer";
  const isStatement = action.type === "print-statement";
  const isVoucher = action.type === "print-voucher";
  const title = isOpenDrawer
    ? "Confirm open cash drawer"
    : isStatement
      ? "Confirm cash drawer statement print"
      : "Confirm movement voucher print";
  const description = isOpenDrawer
    ? "This will open a backend cash session for this terminal. Confirm the opening cash before continuing."
    : isStatement
      ? "This will print the cash drawer statement for the active session."
      : "This will print a cash movement voucher for this manual drawer movement.";
  const confirmLabel = isOpenDrawer
    ? "Open Drawer"
    : isStatement
      ? "Print Statement"
      : "Print Voucher";
  return (
    <ProfessionalModal
      title={title}
      eyebrow="Cash Drawer Confirmation"
      tone={isOpenDrawer ? "warning" : "info"}
      size="sm"
      zIndex={220}
      strongBackdrop
      onClose={onClose}
      description={description}
      footer={
        <ModalFooterActions
          cancelLabel="Cancel"
          confirmLabel={confirmLabel}
          tone={isOpenDrawer ? "warning" : "info"}
          onCancel={onClose}
          onConfirm={onConfirm}
          confirmIcon={
            isOpenDrawer ? (
              <Banknote className="h-4 w-4" />
            ) : (
              <Printer className="h-4 w-4" />
            )
          }
        />
      }
    >
      <ModalInfoGrid
        rows={
          isVoucher
            ? [
                {
                  label: "Movement",
                  value: action.movement.direction,
                },
                {
                  label: "Reason",
                  value: action.movement.reason,
                },
                {
                  label: "Party",
                  value: action.movement.counterpartyName || "N/A",
                },
                {
                  label: "Reference",
                  value: action.movement.referenceNumber || "N/A",
                },
                {
                  label: "Amount",
                  value: formatMoney(action.movement.amount),
                },
              ]
            : [
                {
                  label: "Session",
                  value: session?.sessionNumber || "New session",
                },
                {
                  label: "Status",
                  value: session?.status || "Not opened",
                },
                {
                  label: "Scope",
                  value: isStatement ? "Active drawer session" : "Backend cash session",
                },
              ]
        }
      />
      <div className="mt-4">
        <ModalWarning title="Review before continuing" tone="warning">
          {isOpenDrawer
            ? "Opening cash should match the real drawer cash counted at the start of the shift."
            : "Printed drawer documents should be used for internal cash control, not as a sales or tax invoice."}
        </ModalWarning>
      </div>
    </ProfessionalModal>
  );
}

function CloseDrawerConfirmModal({
  session,
  countedCash,
  closeNote,
  previewDifference,
  isLoading,
  onClose,
  onConfirm,
}: {
  session: BackendCashSession;
  countedCash: string;
  closeNote: string;
  previewDifference: number;
  isLoading: boolean;
  onClose: () => void;
  onConfirm: () => void;
}) {
  const countedValue = toNumber(countedCash);
  const expectedValue = toNumber(session.expectedCash);
  const needsDifferenceNote =
    countedCash.trim().length > 0 &&
    previewDifference !== 0 &&
    closeNote.trim().length === 0;
  useEffect(() => {
    function handleEscape(event: KeyboardEvent) {
      if (event.key !== "Escape") return;
      event.preventDefault();
      event.stopPropagation();
      event.stopImmediatePropagation();
      if (!isLoading) onClose();
    }
    document.addEventListener("keydown", handleEscape, true);
    return () => {
      document.removeEventListener("keydown", handleEscape, true);
    };
  }, [isLoading, onClose]);
  return (
    <BodyPortal>
      <div className="fixed inset-0 z-[190] flex items-center justify-center p-4">
        <button
          type="button"
          aria-label="Close drawer confirmation"
          onClick={() => { blurActiveElement(); onClose(); }}
          disabled={isLoading}
          className="absolute inset-0 bg-slate-950/58 backdrop-blur-[2px] disabled:cursor-not-allowed"
        />
        <div className="relative w-full max-w-[500px] overflow-hidden rounded-2xl border border-slate-200/70 bg-white shadow-2xl shadow-slate-950/15 dark:border-white/[0.08] dark:bg-[#090d14] dark:shadow-black/60">
          <div className="border-b border-slate-100 p-5 dark:border-white/[0.07]">
            <p className="text-[10px] font-black uppercase tracking-[0.22em] text-amber-600 dark:text-amber-400">
              Final Drawer Close
            </p>
            <h3 className="mt-2 text-xl font-black tracking-tight text-slate-900 dark:text-white">
              Confirm close cash drawer?
            </h3>
            <p className="mt-2 text-sm font-medium leading-6 text-slate-500 dark:text-white/40">
              This will close session{" "}
              <span className="font-black text-slate-900 dark:text-white">
                {session.sessionNumber}
              </span>{" "}
              with counted cash{" "}
              <span className="font-black text-slate-900 dark:text-white">
                {formatMoney(countedValue)}
              </span>
              .
            </p>
            <div className="mt-4 grid grid-cols-2 gap-2.5">
              <StatTile label="Expected" value={formatMoney(expectedValue)} />
              <StatTile label="Counted" value={formatMoney(countedValue)} />
              <StatTile
                label="Difference"
                value={formatMoney(previewDifference)}
                danger={previewDifference !== 0}
              />
              <StatTile label="Status" value={previewDifference === 0 ? "Matched" : "Mismatch"} danger={previewDifference !== 0} />
            </div>
            {needsDifferenceNote ? (
              <div className="mt-4 flex items-start gap-3 rounded-xl border border-amber-200 bg-amber-50 p-3.5 text-sm font-bold text-amber-700 dark:border-amber-400/20 dark:bg-amber-500/[0.06] dark:text-amber-300">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                <span>Difference found. Add a close note before closing this drawer.</span>
              </div>
            ) : null}
          </div>
          <div className="grid grid-cols-2 gap-3 p-5">
            <button
              type="button"
              disabled={isLoading}
              onClick={() => { blurActiveElement(); onClose(); }}
              className="inline-flex h-12 items-center justify-center rounded-2xl border border-slate-200/80 bg-slate-100 px-5 text-sm font-black text-slate-700 transition hover:border-slate-300 hover:bg-slate-200/80 active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-40 dark:border-white/[0.08] dark:bg-white/[0.05] dark:text-white/78 dark:hover:border-white/[0.12] dark:hover:bg-white/[0.08]"
            >
              Go Back
            </button>
            <button
              type="button"
              disabled={isLoading || countedCash.trim() === "" || needsDifferenceNote}
              onClick={onConfirm}
              className="inline-flex h-12 items-center justify-center gap-2 rounded-2xl border border-amber-300/30 bg-amber-500/12 px-5 text-sm font-black text-amber-700 transition hover:border-amber-300/50 hover:bg-amber-500/18 active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-40 dark:border-amber-400/25 dark:bg-amber-500/[0.06] dark:text-amber-300 dark:hover:bg-amber-500/15"
            >
              <ShieldCheck className="h-4 w-4" />
              {isLoading ? "Closing..." : "Yes, Close"}
            </button>
          </div>
        </div>
      </div>
    </BodyPortal>
  );
}

function ManualCashMovementPanel({
  movements,
  onPrintMovement,
  onVoidMovement,
}: {
  movements: CashDrawerMovement[];
  onPrintMovement: (movement: CashDrawerMovement) => void;
  onVoidMovement: (movement: CashDrawerMovement, reason: string) => Promise<void>;
}) {
  const latestMovements = movements.slice(0, 8);
  const [voidRequest, setVoidRequest] = useState<CashDrawerMovement | null>(null);
  const manualCashIn = movements
    .filter((movement) => movement.direction === "Cash In")
    .reduce((sum, movement) => sum + movement.amount, 0);
  const manualCashOut = movements
    .filter((movement) => movement.direction === "Cash Out")
    .reduce((sum, movement) => sum + movement.amount, 0);
  function isVoidReversal(movement: CashDrawerMovement) {
    const text = `${movement.reason} ${movement.note ?? ""}`.toLowerCase();
    return text.includes("void reversal");
  }
  return (
    <div className="mb-3 rounded-2xl border border-slate-100 bg-slate-50/60 p-4 dark:border-white/[0.05] dark:bg-white/[0.02]">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div className="min-w-0">
          <p className="text-sm font-black text-slate-900 dark:text-white">
            Manual Drawer Movements
          </p>
          <p className="mt-1 text-xs font-medium leading-5 text-slate-500 dark:text-white/35">
            Petty cash, urgent purchases, owner withdrawals, bank deposits, void reversals, and drawer corrections from backend.
          </p>
        </div>
        <div className="flex shrink-0 flex-wrap gap-2">
          <span className="inline-flex items-center gap-2 rounded-full border border-emerald-200/70 bg-emerald-50 px-3 py-1.5 text-[11px] font-black text-emerald-700 dark:border-emerald-400/20 dark:bg-emerald-500/[0.06] dark:text-emerald-300">
            <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
            In {formatMoney(manualCashIn)}
          </span>
          <span className="inline-flex items-center gap-2 rounded-full border border-red-200/70 bg-red-50 px-3 py-1.5 text-[11px] font-black text-red-700 dark:border-red-400/20 dark:bg-red-500/[0.06] dark:text-red-300">
            <span className="h-1.5 w-1.5 rounded-full bg-red-500" />
            Out {formatMoney(manualCashOut)}
          </span>
        </div>
      </div>
      <div className="mt-3 space-y-2">
        {latestMovements.map((movement) => {
          const reversal = isVoidReversal(movement);
          return (
            <div
              key={movement.id}
              className={`flex flex-col gap-2 rounded-xl border px-3 py-2.5 text-xs sm:flex-row sm:items-center sm:justify-between ${
                reversal
                  ? "border-amber-200 bg-amber-50/70 dark:border-amber-400/15 dark:bg-amber-500/[0.06]"
                  : "border-white bg-white dark:border-white/[0.05] dark:bg-black/20"
              }`}
            >
              <div className="min-w-0">
                <p className="truncate font-black text-slate-800 dark:text-white/80">
                  {movement.reason}
                  {movement.counterpartyName ? ` · ${movement.counterpartyName}` : ""}
                </p>
                {reversal ? (
                  <span className="mt-1 inline-flex w-fit rounded-full border border-amber-200 bg-amber-50 px-2 py-0.5 text-[10px] font-black uppercase tracking-[0.12em] text-amber-700 dark:border-amber-400/20 dark:bg-amber-500/[0.06] dark:text-amber-300">
                    Reversal Entry
                  </span>
                ) : null}
                <p className="mt-0.5 truncate font-medium text-slate-400 dark:text-white/25">
                  {compactDate(movement.createdAt)} · {movement.userName || "Staff"}
                  {movement.referenceNumber ? ` · Ref ${movement.referenceNumber}` : ""}
                </p>
              </div>
              <div className="flex shrink-0 items-center gap-2">
                <button
                  type="button"
                  title="Print movement voucher"
                  onClick={() => onPrintMovement(movement)}
                  className="inline-flex h-7 w-7 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-500 transition hover:border-slate-300 hover:bg-slate-50 hover:text-slate-800 dark:border-white/10 dark:bg-white/[0.04] dark:text-white/45 dark:hover:border-white/15 dark:hover:bg-white/[0.07] dark:hover:text-white/75"
                >
                  <Printer className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  title={reversal ? "Reversal entries cannot be voided" : "Void movement"}
                  disabled={reversal}
                  onClick={() => setVoidRequest(movement)}
                  className="inline-flex h-7 w-7 items-center justify-center rounded-lg border border-red-200 bg-red-50 text-red-600 transition hover:bg-red-100 disabled:cursor-not-allowed disabled:opacity-30 dark:border-red-400/20 dark:bg-red-500/[0.06] dark:text-red-300 dark:hover:bg-red-500/15"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
                <span
                  className={`rounded-full border px-2.5 py-1 text-[11px] font-black ${
                    movement.direction === "Cash In"
                      ? "border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-400/20 dark:bg-emerald-500/[0.06] dark:text-emerald-300"
                      : "border-red-200 bg-red-50 text-red-700 dark:border-red-400/20 dark:bg-red-500/[0.06] dark:text-red-300"
                  }`}
                >
                  {movement.direction === "Cash In" ? "+" : "-"}
                  {formatMoney(movement.amount)}
                </span>
              </div>
            </div>
          );
        })}
        {latestMovements.length === 0 ? (
          <p className="rounded-xl border border-dashed border-slate-200 bg-white/60 px-3 py-4 text-center text-xs font-semibold text-slate-400 dark:border-white/[0.06] dark:bg-white/[0.02] dark:text-white/25">
            No manual drawer movement recorded for this session.
          </p>
        ) : null}
      </div>
      {voidRequest ? (
        <VoidCashMovementModal
          movement={voidRequest}
          onClose={() => setVoidRequest(null)}
          onConfirm={async (reason) => {
            await onVoidMovement(voidRequest, reason);
            setVoidRequest(null);
          }}
        />
      ) : null}
    </div>
  );
}
function VoidCashMovementModal({
  movement,
  onClose,
  onConfirm,
}: {
  movement: CashDrawerMovement;
  onClose: () => void;
  onConfirm: (reason: string) => Promise<void>;
}) {
  const [reason, setReason] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [isVoiding, setIsVoiding] = useState(false);
  const canConfirm = reason.trim().length >= 4;
  useEffect(() => {
    function handleEscape(event: KeyboardEvent) {
      if (event.key !== "Escape") return;
      event.preventDefault();
      event.stopPropagation();
      event.stopImmediatePropagation();
      if (!isVoiding) onClose();
    }
    document.addEventListener("keydown", handleEscape, true);
    return () => {
      document.removeEventListener("keydown", handleEscape, true);
    };
  }, [isVoiding, onClose]);
  async function handleConfirm() {
    const finalReason = reason.trim();
    if (finalReason.length < 4) {
      setError("Void reason must be at least 4 characters.");
      return;
    }
    try {
      setIsVoiding(true);
      setError(null);
      await onConfirm(finalReason);
    } catch (submitError) {
      setError(
        submitError instanceof Error
          ? submitError.message
          : "Failed to void cash movement.",
      );
    } finally {
      setIsVoiding(false);
    }
  }
  return (
    <BodyPortal>
      <div className="fixed inset-0 z-[190] flex items-center justify-center p-4">
        <button
          type="button"
          aria-label="Close void confirmation"
          onClick={() => { blurActiveElement(); onClose(); }}
          disabled={isVoiding}
          className="absolute inset-0 bg-slate-950/58 backdrop-blur-[2px] disabled:cursor-not-allowed"
        />
        <div className="relative w-full max-w-[500px] overflow-hidden rounded-2xl border border-slate-200/70 bg-white shadow-2xl shadow-slate-950/15 dark:border-white/[0.08] dark:bg-[#090d14] dark:shadow-black/60">
          <div className="border-b border-slate-100 p-5 dark:border-white/[0.07]">
            <p className="text-[10px] font-black uppercase tracking-[0.22em] text-red-600 dark:text-red-400">
              Void Drawer Movement
            </p>
            <h3 className="mt-2 text-xl font-black tracking-tight text-slate-900 dark:text-white">
              Confirm movement void?
            </h3>
            <p className="mt-2 text-sm font-medium leading-6 text-slate-500 dark:text-white/40">
              This will create a backend reversal entry for{" "}
              <span className="font-black text-slate-900 dark:text-white">
                {movement.direction}
              </span>{" "}
              of{" "}
              <span className="font-black text-slate-900 dark:text-white">
                {formatMoney(movement.amount)}
              </span>
              . Original movement will remain for audit.
            </p>
            <div className="mt-4 rounded-xl border border-slate-100 bg-slate-50 p-3 text-xs font-semibold text-slate-500 dark:border-white/[0.06] dark:bg-white/[0.03] dark:text-white/35">
              <div className="flex justify-between gap-3 py-1">
                <span>Movement Reason</span>
                <span className="text-right font-black text-slate-800 dark:text-white/75">
                  {movement.reason}
                </span>
              </div>
              <div className="flex justify-between gap-3 py-1">
                <span>Party</span>
                <span className="text-right font-black text-slate-800 dark:text-white/75">
                  {movement.counterpartyName || "N/A"}
                </span>
              </div>
              <div className="flex justify-between gap-3 py-1">
                <span>Reference</span>
                <span className="text-right font-black text-slate-800 dark:text-white/75">
                  {movement.referenceNumber || "N/A"}
                </span>
              </div>
            </div>
            {error ? (
              <div className="mt-4 flex items-start gap-3 rounded-xl border border-red-200 bg-red-50 p-3.5 text-sm font-bold text-red-700 dark:border-red-400/20 dark:bg-red-500/[0.06] dark:text-red-300">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                <span>{error}</span>
              </div>
            ) : null}
            <div className="mt-4">
              <FieldLabel>Void Reason</FieldLabel>
              <textarea
                rows={3}
                value={reason}
                onChange={(event) => {
                  setError(null);
                  setReason(event.target.value);
                }}
                placeholder="Example: Wrong entry / duplicate entry / incorrect amount..."
                className="w-full resize-none rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-sm font-medium text-slate-900 outline-none transition placeholder:text-slate-400/70 focus:border-red-400 focus:ring-3 focus:ring-red-500/10 dark:border-white/10 dark:bg-white/[0.05] dark:text-white dark:placeholder:text-white/25 dark:focus:border-red-400/50"
              />
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3 p-5">
            <button
              type="button"
              disabled={isVoiding}
              onClick={() => { blurActiveElement(); onClose(); }}
              className="inline-flex h-12 items-center justify-center rounded-2xl border border-slate-200/80 bg-slate-100 px-5 text-sm font-black text-slate-700 transition hover:border-slate-300 hover:bg-slate-200/80 active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-40 dark:border-white/[0.08] dark:bg-white/[0.05] dark:text-white/78 dark:hover:border-white/[0.12] dark:hover:bg-white/[0.08]"
            >
              Go Back
            </button>
            <button
              type="button"
              disabled={!canConfirm || isVoiding}
              onClick={handleConfirm}
              className="inline-flex h-12 items-center justify-center gap-2 rounded-2xl border border-red-300/40 bg-red-500/10 px-5 text-sm font-black text-red-700 transition hover:border-red-300/60 hover:bg-red-500/15 active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-40 dark:border-red-400/25 dark:bg-red-500/[0.06] dark:text-red-300 dark:hover:bg-red-500/15"
            >
              <Trash2 className="h-4 w-4" />
              {isVoiding ? "Voiding..." : "Yes, Void"}
            </button>
          </div>
        </div>
      </div>
    </BodyPortal>
  );
}

function CreateCashMovementModal({
  type,
  onSubmit,
  onClose,
}: {
  type: CashMovementModalType;
  onSubmit: (payload: CreateCashMovementPayload) => Promise<void>;
  onClose: () => void;
}) {
  const isCashOut = type === "Cash Out";
  const [amount, setAmount] = useState("");
  const [reason, setReason] = useState(
    isCashOut ? "Kitchen Emergency Purchase" : "Extra Cash Added",
  );
  const [counterpartyName, setCounterpartyName] = useState("");
  const [referenceNumber, setReferenceNumber] = useState("");
  const [note, setNote] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  const [isConfirmOpen, setIsConfirmOpen] = useState(false);
  const reasonOptions = isCashOut
    ? [
        "Kitchen Emergency Purchase",
        "Market Purchase",
        "Petty Cash Expense",
        "Staff Advance",
        "Supplier Cash Payment",
        "Owner Withdrawal",
        "Bank Deposit",
        "Cash Transfer To Safe",
        "Delivery Change",
        "Other",
      ]
    : [
        "Extra Cash Added",
        "Owner Deposit",
        "Safe Transfer In",
        "Cash Correction",
        "Customer Balance Received",
        "Other",
      ];
  const parsedAmount = toNumber(amount);
  const isFormComplete =
    parsedAmount > 0 &&
    reason.trim().length > 0 &&
    counterpartyName.trim().length > 0 &&
    referenceNumber.trim().length > 0 &&
    (reason !== "Other" || note.trim().length > 0);
  useEffect(() => {
    function handleEscape(event: KeyboardEvent) {
      if (event.key !== "Escape") return;
      event.preventDefault();
      event.stopPropagation();
      event.stopImmediatePropagation();
      if (isSaving) return;
      if (isConfirmOpen) {
        setIsConfirmOpen(false);
        return;
      }
      onClose();
    }
    document.addEventListener("keydown", handleEscape, true);
    return () => {
      document.removeEventListener("keydown", handleEscape, true);
    };
  }, [isConfirmOpen, isSaving, onClose]);
  function requestConfirm() {
    if (isSaving) return;
    if (!isFormComplete) {
      setError(
        reason === "Other"
          ? "Amount, reason, paid/received person, reference, and note are required."
          : "Amount, reason, paid/received person, and reference are required.",
      );
      return;
    }
    setError(null);
    setIsConfirmOpen(true);
  }
  async function handleSubmit() {
    if (!isFormComplete) {
      requestConfirm();
      return;
    }
    try {
      setIsSaving(true);
      setError(null);
      await onSubmit({
        direction: type,
        amount: parsedAmount,
        reason: reason.trim(),
        counterpartyName: counterpartyName.trim(),
        referenceNumber: referenceNumber.trim(),
        note: note.trim() || undefined,
      });
      setIsConfirmOpen(false);
      onClose();
    } catch (submitError) {
      setIsConfirmOpen(false);
      setError(
        submitError instanceof Error
          ? submitError.message
          : "Failed to save drawer movement.",
      );
    } finally {
      setIsSaving(false);
    }
  }
  return (
    <Modal
      title={isCashOut ? "Add Cash Out" : "Add Cash In"}
      eyebrow="Drawer Movement"
      onClose={onClose}
      tone={isCashOut ? "red" : "blue"}
      wide
    >
      <div className="rounded-xl border border-slate-200/70 bg-slate-50/70 p-3.5 text-sm font-medium leading-6 text-slate-600 dark:border-white/[0.07] dark:bg-white/[0.03] dark:text-white/45">
        {isCashOut
          ? "Use this when staff takes cash from drawer for urgent purchase, petty expense, bank deposit, owner withdrawal, staff advance, or cash transfer."
          : "Use this when extra cash is added to drawer, owner deposits cash, safe transfer comes in, or a cash correction is needed."}
      </div>
      {error ? (
        <div className="mt-4 flex items-start gap-3 rounded-xl border border-red-200 bg-red-50 p-3.5 text-sm font-bold text-red-700 dark:border-red-400/20 dark:bg-red-500/[0.06] dark:text-red-300">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
          <span>{error}</span>
        </div>
      ) : null}
      <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2">
        <div>
          <FieldLabel>Amount</FieldLabel>
          <HydrationSafeInput
            type="number"
            value={amount}
            onChange={(event: ChangeEvent<HTMLInputElement>) => {
              setError(null);
              setAmount(event.target.value);
            }}
            placeholder="Enter amount"
            className="h-11 w-full rounded-xl border border-slate-200 bg-white px-3.5 text-sm font-bold text-slate-900 outline-none transition placeholder:text-slate-400/70 focus:border-emerald-400 focus:ring-3 focus:ring-emerald-500/10 dark:border-white/10 dark:bg-white/[0.05] dark:text-white dark:placeholder:text-white/25 dark:focus:border-emerald-400/50"
          />
        </div>
        <div>
          <SelectMenu
            label="Reason"
            value={reason}
            options={reasonOptions.map((option) => ({
              label: option,
              value: option,
            }))}
            onChange={(nextReason) => {
              setError(null);
              setReason(nextReason);
            }}
          />
        </div>
        <div>
          <FieldLabel>{isCashOut ? "Paid To" : "Received From"}</FieldLabel>
          <HydrationSafeInput
            value={counterpartyName}
            onChange={(event: ChangeEvent<HTMLInputElement>) => {
              setError(null);
              setCounterpartyName(event.target.value);
            }}
            placeholder={isCashOut ? "Staff / supplier / owner" : "Owner / cashier / safe"}
            className="h-11 w-full rounded-xl border border-slate-200 bg-white px-3.5 text-sm font-bold text-slate-900 outline-none transition placeholder:text-slate-400/70 focus:border-emerald-400 focus:ring-3 focus:ring-emerald-500/10 dark:border-white/10 dark:bg-white/[0.05] dark:text-white dark:placeholder:text-white/25 dark:focus:border-emerald-400/50"
          />
        </div>
        <div>
          <FieldLabel>Reference</FieldLabel>
          <HydrationSafeInput
            value={referenceNumber}
            onChange={(event: ChangeEvent<HTMLInputElement>) => {
              setError(null);
              setReferenceNumber(event.target.value);
            }}
            placeholder="Bill no / voucher no"
            className="h-11 w-full rounded-xl border border-slate-200 bg-white px-3.5 text-sm font-bold text-slate-900 outline-none transition placeholder:text-slate-400/70 focus:border-emerald-400 focus:ring-3 focus:ring-emerald-500/10 dark:border-white/10 dark:bg-white/[0.05] dark:text-white dark:placeholder:text-white/25 dark:focus:border-emerald-400/50"
          />
        </div>
      </div>
      <div className="mt-3">
        <FieldLabel>{reason === "Other" ? "Note Required" : "Note"}</FieldLabel>
        <textarea
          rows={3}
          value={note}
          onChange={(event) => {
            setError(null);
            setNote(event.target.value);
          }}
          placeholder={isCashOut ? "Example: Bought vegetables for kitchen emergency..." : "Example: Owner added extra cash to drawer..."}
          className="w-full resize-none rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-sm font-medium text-slate-900 outline-none transition placeholder:text-slate-400/70 focus:border-emerald-400 focus:ring-3 focus:ring-emerald-500/10 dark:border-white/10 dark:bg-white/[0.05] dark:text-white dark:placeholder:text-white/25 dark:focus:border-emerald-400/50"
        />
      </div>
      <div className="mt-4 grid grid-cols-2 gap-3">
        <Btn variant="secondary" disabled={isSaving} onClick={() => { blurActiveElement(); onClose(); }}>
          Cancel
        </Btn>
        <button
          type="button"
          disabled={!isFormComplete || isSaving}
          onClick={requestConfirm}
          className={`inline-flex items-center justify-center gap-2 rounded-xl border px-4 py-2.5 text-sm font-black transition active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-35 ${
            isCashOut
              ? "border-red-200 bg-red-50 text-red-700 hover:bg-red-100 dark:border-red-400/20 dark:bg-red-500/[0.06] dark:text-red-300 dark:hover:bg-red-500/15"
              : "border-emerald-200 bg-emerald-50 text-emerald-700 hover:bg-emerald-100 dark:border-emerald-400/20 dark:bg-emerald-500/[0.06] dark:text-emerald-300 dark:hover:bg-emerald-500/15"
          }`}
        >
          {isCashOut ? (
            <Landmark className="h-4 w-4" />
          ) : (
            <Banknote className="h-4 w-4" />
          )}
          {isSaving ? "Saving..." : `Save ${type}`}
        </button>
      </div>
      {isConfirmOpen ? (
        <BodyPortal>
          <div className="fixed inset-0 z-[190] flex items-center justify-center p-4">
            <button
              type="button"
              aria-label="Close confirmation"
              onClick={() => setIsConfirmOpen(false)}
              className="absolute inset-0 bg-slate-950/58 backdrop-blur-[2px]"
            />
            <div className="relative w-full max-w-md overflow-hidden rounded-2xl border border-slate-200/70 bg-white shadow-2xl shadow-slate-950/10 dark:border-white/[0.08] dark:bg-[#0b0f17] dark:shadow-black/45">
              <div className="border-b border-slate-100 p-5 dark:border-white/[0.07]">
                <p
                  className={`text-[10px] font-black uppercase tracking-[0.22em] ${
                    isCashOut
                      ? "text-red-600 dark:text-red-400"
                      : "text-emerald-600 dark:text-emerald-400"
                  }`}
                >
                  Final Confirmation
                </p>
                <h3 className="mt-2 text-xl font-black tracking-tight text-slate-900 dark:text-white">
                  Confirm {type}?
                </h3>
                <p className="mt-2 text-sm font-medium leading-6 text-slate-500 dark:text-white/40">
                  This will record{" "}
                  <span className="font-black text-slate-900 dark:text-white">
                    {formatMoney(parsedAmount)}
                  </span>{" "}
                  as {type.toLowerCase()} for{" "}
                  <span className="font-black text-slate-900 dark:text-white">
                    {reason}
                  </span>
                  . The drawer expected cash will update from backend.
                </p>
                <div className="mt-4 rounded-xl border border-slate-100 bg-slate-50 p-3 text-xs font-semibold text-slate-500 dark:border-white/[0.06] dark:bg-white/[0.03] dark:text-white/35">
                  <div className="flex justify-between gap-3 py-1">
                    <span>{isCashOut ? "Paid To" : "Received From"}</span>
                    <span className="text-right font-black text-slate-800 dark:text-white/75">
                      {counterpartyName}
                    </span>
                  </div>
                  <div className="flex justify-between gap-3 py-1">
                    <span>Reference</span>
                    <span className="text-right font-black text-slate-800 dark:text-white/75">
                      {referenceNumber}
                    </span>
                  </div>
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3 p-5">
                <button
                  type="button"
                  disabled={isSaving}
                  onClick={() => setIsConfirmOpen(false)}
                  className="inline-flex h-12 items-center justify-center rounded-2xl border border-red-200/80 bg-red-50 px-5 text-sm font-black text-red-700 transition hover:border-red-300 hover:bg-red-100 active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-40 dark:border-red-400/20 dark:bg-red-500/[0.06] dark:text-red-300 dark:hover:bg-red-500/15"
                >
                  Go Back
                </button>
                <button
                  type="button"
                  disabled={isSaving}
                  onClick={handleSubmit}
                  className="inline-flex h-12 items-center justify-center gap-2 rounded-2xl border border-emerald-200/80 bg-emerald-50 px-5 text-sm font-black text-emerald-700 shadow-sm shadow-emerald-500/10 transition hover:border-emerald-300 hover:bg-emerald-100 active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-40 dark:border-emerald-400/20 dark:bg-emerald-500/[0.08] dark:text-emerald-300 dark:shadow-none dark:hover:border-emerald-400/30 dark:hover:bg-emerald-500/[0.12]"
                >
                  <ShieldCheck className="h-4 w-4" />
                  {isSaving ? "Saving..." : "Yes, Save"}
                </button>
              </div>
            </div>
          </div>
        </BodyPortal>
      ) : null}
    </Modal>
  );
}
function SettlementWorkspace({
  qrCandidates,
  cardCandidates,
  onView,
  onSettled,
}: {
  qrCandidates: PaymentRecord[];
  cardCandidates: PaymentRecord[];
  onView: (payment: PaymentRecord) => void;
  onSettled: () => Promise<void>;
}) {
  const [selectedQrIds, setSelectedQrIds] = useState<string[]>([]);
const [selectedCardIds, setSelectedCardIds] = useState<string[]>([]);
const [settlementModalMethod, setSettlementModalMethod] =
  useState<"QR" | "Card" | null>(null);
  const [settlementReference, setSettlementReference] = useState("");
  const [settlementBankName, setSettlementBankName] = useState("");
  const [settlementDate, setSettlementDate] = useState(() =>
    new Date().toISOString().slice(0, 10),
  );
  const [settlementNote, setSettlementNote] = useState("");
  const [isSettling, setIsSettling] = useState(false);
  const [settlementError, setSettlementError] = useState<string | null>(null);

  const qrTotal = qrCandidates.reduce(
    (sum, payment) => sum + getSettlementEligibleAmount(payment, "QR"),
    0,
  );
  const cardTotal = cardCandidates.reduce(
    (sum, payment) => sum + getSettlementEligibleAmount(payment, "Card"),
    0,
  );

  const modalSelectedIds =
  settlementModalMethod === "QR"
    ? selectedQrIds
    : settlementModalMethod === "Card"
      ? selectedCardIds
      : [];

const activeCandidates =
  settlementModalMethod === "QR"
    ? qrCandidates
    : settlementModalMethod === "Card"
      ? cardCandidates
      : [];

const selectedPayments = activeCandidates.filter((payment) =>
  modalSelectedIds.includes(payment.id),
);

  const selectedTotal = selectedPayments.reduce(
    (sum, payment) =>
      sum +
      getSettlementEligibleAmount(
        payment,
        settlementModalMethod === "Card" ? "Card" : "QR",
      ),
    0,
  );

  function openSettlementModal(method: "QR" | "Card") {
  const ids = method === "QR" ? selectedQrIds : selectedCardIds;

  if (ids.length === 0) return;

  setSettlementModalMethod(method);
  setSettlementReference("");
  setSettlementBankName("");
  setSettlementDate(new Date().toISOString().slice(0, 10));
  setSettlementNote("");
  setSettlementError(null);
}

  function closeSettlementModal() {
  if (isSettling) return;

  setSettlementModalMethod(null);
  setSettlementReference("");
  setSettlementBankName("");
  setSettlementDate(new Date().toISOString().slice(0, 10));
  setSettlementNote("");
  setSettlementError(null);
}

  async function confirmSettlement() {
    if (!settlementModalMethod) return;

    const reference = settlementReference.trim();

    if (!reference) {
      setSettlementError("Settlement reference is required.");
      return;
    }

    if (modalSelectedIds.length === 0) {
  setSettlementError("Select at least one payment to settle.");
  return;
}

    try {
      setIsSettling(true);
      setSettlementError(null);

      const combinedSettlementNote = [
        settlementDate ? `Settlement date: ${settlementDate}` : "",
        settlementNote.trim(),
      ]
        .filter(Boolean)
        .join("\n");
      await softzenoApi.markPaymentsSettled({
        paymentIds: modalSelectedIds,
        settlementReference: reference,
        bankName: settlementBankName.trim() || undefined,
        settlementNote: combinedSettlementNote || undefined,
      });

      await onSettled();
      if (settlementModalMethod === "QR") {
  setSelectedQrIds([]);
}

if (settlementModalMethod === "Card") {
  setSelectedCardIds([]);
}
      closeSettlementModal();
    } catch (error) {
      setSettlementError(
        error instanceof Error
          ? error.message
          : "Failed to mark selected payments as settled.",
      );
    } finally {
      setIsSettling(false);
    }
  }

  return (
    <section className="mt-5 grid grid-cols-1 gap-4 xl:grid-cols-2">
      <SettlementQueue
        title="QR Settlement Queue"
        method="QR"
        payments={qrCandidates}
        total={qrTotal}
        selectedIds={selectedQrIds}
        selectedTotal={qrCandidates
  .filter((payment) => selectedQrIds.includes(payment.id))
  .reduce(
    (sum, payment) => sum + getSettlementEligibleAmount(payment, "QR"),
    0,
  )}
        activeMethod="QR"
        onView={onView}
        onToggle={(paymentId) => {
  setSelectedQrIds((current) =>
    current.includes(paymentId)
      ? current.filter((id) => id !== paymentId)
      : [...current, paymentId],
  );
}}
        onOpenBatch={() => openSettlementModal("QR")}
      />

      <SettlementQueue
        title="Card Settlement Queue"
        method="Card"
        payments={cardCandidates}
        total={cardTotal}
        selectedIds={selectedCardIds}
  selectedTotal={cardCandidates
  .filter((payment) => selectedCardIds.includes(payment.id))
  .reduce(
    (sum, payment) => sum + getSettlementEligibleAmount(payment, "Card"),
    0,
  )}
        activeMethod="Card"
        onView={onView}
        onToggle={(paymentId) => {
  setSelectedCardIds((current) =>
    current.includes(paymentId)
      ? current.filter((id) => id !== paymentId)
      : [...current, paymentId],
  );
}}
        onOpenBatch={() => openSettlementModal("Card")}
      />

      <Card
        eyebrow="Settlement Batches"
        eyebrowTone="purple"
        title="Settlement History"
        subtitle="Settled QR/Card payments are saved with reference, bank, settled date, and audit trail."
        className="xl:col-span-2"
      >
        <div className="rounded-2xl border border-emerald-200/70 bg-emerald-50/60 p-4 dark:border-emerald-400/15 dark:bg-emerald-500/[0.06]">
          <div className="flex items-start gap-3">
            <ShieldCheck className="mt-0.5 h-5 w-5 shrink-0 text-emerald-600 dark:text-emerald-400" />
            <div>
              <h3 className="text-sm font-black text-slate-900 dark:text-white">
                Backend settlement is active
              </h3>
              <p className="mt-1 text-sm font-medium leading-6 text-emerald-700 dark:text-emerald-300">
                Pending QR/Card payments can now be marked settled with bank reference and audit persistence.
              </p>
            </div>
          </div>
        </div>
      </Card>

      {settlementModalMethod ? (
  <SettlementConfirmModal
    method={settlementModalMethod}
          payments={selectedPayments}
          total={selectedTotal}
          selectedIds={modalSelectedIds}
          reference={settlementReference}
          bankName={settlementBankName}
          settlementDate={settlementDate}
          note={settlementNote}
          error={settlementError}
          isSubmitting={isSettling}
          onReferenceChange={setSettlementReference}
          onBankNameChange={setSettlementBankName}
          onSettlementDateChange={setSettlementDate}
          onNoteChange={setSettlementNote}
          onTogglePayment={(paymentId) => {
  if (settlementModalMethod === "QR") {
    setSelectedQrIds((current) =>
      current.includes(paymentId)
        ? current.filter((id) => id !== paymentId)
        : [...current, paymentId],
    );
    return;
  }

  if (settlementModalMethod === "Card") {
    setSelectedCardIds((current) =>
      current.includes(paymentId)
        ? current.filter((id) => id !== paymentId)
        : [...current, paymentId],
    );
  }
}}
          onClose={closeSettlementModal}
          onConfirm={confirmSettlement}
        />
      ) : null}
    </section>
  );
}

function SettlementQueue({
  title,
  method,
  payments,
  total,
  selectedIds,
  selectedTotal,
  activeMethod,
  onView,
  onToggle,
  onOpenBatch,
}: {
  title: string;
  method: "QR" | "Card";
  payments: PaymentRecord[];
  total: number;
  selectedIds: string[];
  selectedTotal: number;
  activeMethod: "QR" | "Card" | null;
  onView: (payment: PaymentRecord) => void;
  onToggle: (paymentId: string) => void;
  onOpenBatch: () => void;
}) {
  const isActiveMethod = activeMethod === method;
  const selectedCount = isActiveMethod ? selectedIds.length : 0;

  return (
    <Card
      eyebrow={`${method} Queue`}
      eyebrowTone={method === "QR" ? "purple" : "cyan"}
      title={title}
      subtitle={`Manually select ${method} receipts to settle as one batch.`}
      headerRight={
        <div className="flex flex-col items-end gap-1">
          <span className="rounded-xl border border-amber-200/70 bg-amber-50 px-3 py-1.5 text-xs font-bold text-amber-700 dark:border-amber-400/15 dark:bg-amber-500/[0.06] dark:text-amber-300">
            {formatMoney(total)}
          </span>

          {selectedCount > 0 ? (
            <span className="text-[11px] font-bold text-violet-600 dark:text-violet-300">
              {selectedCount} selected · {formatMoney(selectedTotal)}
            </span>
          ) : (
            <span className="text-[11px] font-bold text-slate-400 dark:text-white/25">
              No receipts selected
            </span>
          )}
        </div>
      }
    >
      <div className="overflow-hidden rounded-2xl border border-slate-100 bg-slate-50/40 dark:border-white/[0.05] dark:bg-white/[0.015]">
        <div className="grid grid-cols-[44px_minmax(0,1fr)_110px] items-center border-b border-slate-100 px-3 py-3 text-[10px] font-black uppercase tracking-[0.16em] text-slate-400 dark:border-white/[0.05] dark:text-white/25">
          <span>Select</span>
          <span>Receipt</span>
          <span className="text-right">Amount</span>
        </div>

        <div className="divide-y divide-slate-100 dark:divide-white/[0.04]">
          {payments.map((payment) => {
            const checked = isActiveMethod && selectedIds.includes(payment.id);

            return (
              <div
  key={payment.id}
  role="button"
  tabIndex={0}
  onClick={() => onView(payment)}
  onKeyDown={(event) => {
    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      onView(payment);
    }
  }}
  className={`grid cursor-pointer grid-cols-[44px_minmax(0,1fr)_110px] items-center gap-3 px-3 py-3.5 transition ${
    checked
      ? "bg-violet-50/80 dark:bg-violet-500/[0.06]"
      : "hover:bg-white dark:hover:bg-white/[0.03]"
  }`}
>
  <button
    type="button"
    aria-label={checked ? "Unselect payment" : "Select payment"}
    onClick={(event) => {
      event.preventDefault();
      event.stopPropagation();
      onToggle(payment.id);
    }}
    className={`flex h-6 w-6 items-center justify-center rounded-md border transition ${
      checked
        ? "border-violet-500 bg-violet-500 text-white"
        : "border-slate-300 bg-white text-transparent hover:border-violet-400 dark:border-white/20 dark:bg-white/[0.04]"
    }`}
  >
    <CheckCircle2 className="h-4 w-4" />
  </button>

  <div className="min-w-0">
    <p className="truncate text-sm font-black text-slate-900 dark:text-white">
      {payment.receiptNumber}
    </p>
    <p className="mt-0.5 truncate text-[11px] font-semibold text-slate-500 dark:text-white/35">
      {payment.sourceReference}
    </p>
    <p className="mt-0.5 truncate text-[11px] font-medium text-slate-400 dark:text-white/25">
      {payment.accountName || "Direct"} ·{" "}
      {payment.referenceNumber || "No ref"} ·{" "}
      {payment.provider || payment.bankName || "No provider"} ·{" "}
      {compactDate(payment.receivedAt)}
    </p>
  </div>

  <div className="text-right">
    <p className="text-sm font-black text-slate-900 dark:text-white">
      {formatMoney(getSettlementEligibleAmount(payment, method))}
    </p>
    <StatusBadge status={payment.settlementStatus} className="mt-1.5" />
  </div>
</div>
            );
          })}

          {payments.length === 0 ? (
            <EmptyState
              title={`No pending ${method} settlement`}
              message="Pending QR/Card records from backend will appear here."
            />
          ) : null}
        </div>
      </div>

      <div className="mt-4 rounded-2xl border border-slate-100 bg-slate-50/60 p-3.5 dark:border-white/[0.05] dark:bg-white/[0.02]">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <p className="text-sm font-black text-slate-900 dark:text-white">
              {selectedCount} receipt{selectedCount === 1 ? "" : "s"} selected
            </p>
            <p className="mt-0.5 text-xs font-medium text-slate-400 dark:text-white/30">
              Selected total: {formatMoney(selectedTotal)}
            </p>
          </div>

          <Btn
            variant={method === "QR" ? "purple" : "green"}
            disabled={payments.length === 0 || selectedCount === 0}
            onClick={onOpenBatch}
          >
            <ShieldCheck className="h-4 w-4" />
            Settle Selected {method}
          </Btn>
        </div>
      </div>
    </Card>
  );
}

function SettlementConfirmModal({
  method,
  payments,
  total,
  selectedIds,
  reference,
  bankName,
  settlementDate,
  note,
  error,
  isSubmitting,
  onReferenceChange,
  onBankNameChange,
  onSettlementDateChange,
  onNoteChange,
  onTogglePayment,
  onClose,
  onConfirm,
}: {
  method: "QR" | "Card";
  payments: PaymentRecord[];
  total: number;
  selectedIds: string[];
  reference: string;
  bankName: string;
  settlementDate: string;
  note: string;
  error: string | null;
  isSubmitting: boolean;
  onReferenceChange: (value: string) => void;
  onBankNameChange: (value: string) => void;
  onSettlementDateChange: (value: string) => void;
  onNoteChange: (value: string) => void;
  onTogglePayment: (paymentId: string) => void;
  onClose: () => void;
  onConfirm: () => void;
}) {
  const [isFinalConfirmOpen, setIsFinalConfirmOpen] = useState(false);

  useEffect(() => {
    function handleEscape(event: KeyboardEvent) {
      if (event.key !== "Escape") return;
      event.preventDefault();
      event.stopPropagation();
      event.stopImmediatePropagation();

      if (isSubmitting) return;

      if (isFinalConfirmOpen) {
        setIsFinalConfirmOpen(false);
        return;
      }

      onClose();
    }

    document.addEventListener("keydown", handleEscape);

    return () => {
      document.removeEventListener("keydown", handleEscape);
    };
  }, [isFinalConfirmOpen, isSubmitting, onClose]);

  function requestFinalConfirm() {
    if (isSubmitting || selectedIds.length === 0) return;
    setIsFinalConfirmOpen(true);
  }

  function confirmFinalSettlement() {
    if (isSubmitting) return;

    setIsFinalConfirmOpen(false);
    onConfirm();
  }

  return (
    <BodyPortal>
      <div className="fixed inset-0 z-[160] flex items-center justify-center p-4">
        <button
          type="button"
          aria-label="Close"
          onClick={() => { blurActiveElement(); onClose(); }}
          className="absolute inset-0 bg-slate-950/78 backdrop-blur-md"
        />

        <div className="relative flex max-h-[90vh] w-full max-w-3xl flex-col overflow-hidden rounded-2xl border border-slate-200/70 bg-white shadow-2xl dark:border-white/[0.08] dark:bg-[#080c14]">
          <div className="flex items-start justify-between gap-4 border-b border-slate-100 p-5 dark:border-white/[0.07]">
            <div>
              <p className="text-[10px] font-black uppercase tracking-[0.22em] text-violet-600 dark:text-violet-400">
                Settlement Batch
              </p>
              <h2 className="mt-1.5 text-2xl font-black tracking-tight text-slate-900 dark:text-white">
                Mark {method} Payments Settled
              </h2>
              <p className="mt-1 text-xs font-medium text-slate-400 dark:text-white/30">
                {selectedIds.length} selected · Total {formatMoney(total)}
              </p>
            </div>

            <button
              type="button"
              onClick={() => { blurActiveElement(); onClose(); }}
              disabled={isSubmitting}
              className="rounded-xl border border-slate-200 bg-slate-50 p-2.5 text-slate-500 transition hover:bg-slate-100 disabled:opacity-40 dark:border-white/10 dark:bg-white/[0.05] dark:text-white/50 dark:hover:bg-white/[0.08]"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          <div className="flex-1 overflow-y-auto p-5">
            {error ? (
              <div className="mb-4 flex items-start gap-3 rounded-xl border border-red-200 bg-red-50 p-3.5 text-sm font-semibold text-red-700 dark:border-red-400/20 dark:bg-red-500/[0.06] dark:text-red-300">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                {error}
              </div>
            ) : null}

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <FieldLabel>Settlement Reference</FieldLabel>
                <HydrationSafeInput
                  value={reference}
                  onChange={(event: ChangeEvent<HTMLInputElement>) =>
                    onReferenceChange(event.target.value)
                  }
                  placeholder="Bank / statement reference"
                  className="h-11 w-full rounded-xl border border-slate-200 bg-white px-3.5 text-sm font-bold text-slate-900 outline-none transition placeholder:text-slate-400/70 focus:border-violet-400 focus:ring-3 focus:ring-violet-500/10 dark:border-white/10 dark:bg-white/[0.05] dark:text-white dark:placeholder:text-white/25 dark:focus:border-violet-400/50"
                />
              </div>

              <div>
                <FieldLabel>Bank Name</FieldLabel>
                <HydrationSafeInput
                  value={bankName}
                  onChange={(event: ChangeEvent<HTMLInputElement>) =>
                    onBankNameChange(event.target.value)
                  }
                  placeholder="e.g. Nabil Bank, Global IME"
                  className="h-11 w-full rounded-xl border border-slate-200 bg-white px-3.5 text-sm font-bold text-slate-900 outline-none transition placeholder:text-slate-400/70 focus:border-violet-400 focus:ring-3 focus:ring-violet-500/10 dark:border-white/10 dark:bg-white/[0.05] dark:text-white dark:placeholder:text-white/25 dark:focus:border-violet-400/50"
                />
              </div>

              <div>
                <FieldLabel>Settlement Date</FieldLabel>
                <input
                  type="date"
                  value={settlementDate}
                  onChange={(event) => onSettlementDateChange(event.target.value)}
                  className="h-11 w-full rounded-xl border border-slate-200 bg-white px-3.5 text-sm font-bold text-slate-900 outline-none transition focus:border-violet-400 focus:ring-3 focus:ring-violet-500/10 dark:border-white/10 dark:bg-white/[0.05] dark:text-white dark:[color-scheme:dark]"
                />
              </div>

              <StatTile label="Selected Total" value={formatMoney(total)} />
            </div>

            <div className="mt-4">
              <FieldLabel>Settlement Note</FieldLabel>
              <textarea
                rows={3}
                value={note}
                onChange={(event) => onNoteChange(event.target.value)}
                placeholder="Optional settlement note..."
                className="w-full resize-none rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-sm font-medium text-slate-900 outline-none transition placeholder:text-slate-400/70 focus:border-violet-400 focus:ring-3 focus:ring-violet-500/10 dark:border-white/10 dark:bg-white/[0.05] dark:text-white dark:placeholder:text-white/25 dark:focus:border-violet-400/50"
              />
            </div>

            <div className="mt-4 overflow-hidden rounded-2xl border border-slate-100 bg-slate-50/60 dark:border-white/[0.05] dark:bg-white/[0.02]">
              <div className="border-b border-slate-100 px-4 py-3 text-[10px] font-black uppercase tracking-[0.16em] text-slate-400 dark:border-white/[0.05] dark:text-white/25">
                Selected Receipts
              </div>

              <div className="divide-y divide-slate-100 dark:divide-white/[0.04]">{payments.map((payment) => (
                  <button
                    key={payment.id}
                    type="button"
                    onClick={() => onTogglePayment(payment.id)}
                    className="flex w-full items-center justify-between gap-3 px-4 py-3 text-left transition hover:bg-white dark:hover:bg-white/[0.03]"
                  >
                    <div className="min-w-0">
                      <p className="truncate text-sm font-black text-slate-900 dark:text-white">
                        {payment.receiptNumber}
                      </p>
                      <p className="mt-0.5 truncate text-[11px] font-medium text-slate-400 dark:text-white/25">
                        {payment.sourceReference} · {payment.provider || payment.bankName || method}
                      </p>
                    </div>

                    <p className="shrink-0 text-sm font-black text-slate-900 dark:text-white">
                      {formatMoney(getSettlementEligibleAmount(payment, method))}
                    </p>
                  </button>
                ))}

                {payments.length === 0 ? (
                  <EmptyState
                    title="No selected payments"
                    message="Select at least one payment before confirming settlement."
                  />
                ) : null}
              </div>
            </div>
          </div>

          <div className="grid shrink-0 grid-cols-2 gap-3 border-t border-slate-100 p-5 dark:border-white/[0.07]">
  <button
    type="button"
    disabled={isSubmitting}
    onClick={() => { blurActiveElement(); onClose(); }}
    className="inline-flex h-12 items-center justify-center rounded-2xl border border-slate-200/80 bg-slate-100 px-5 text-sm font-black text-slate-700 shadow-sm shadow-slate-300/10 transition hover:border-slate-300 hover:bg-slate-200/80 active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-40 dark:border-white/[0.08] dark:bg-white/[0.05] dark:text-white/78 dark:hover:border-white/[0.12] dark:hover:bg-white/[0.08]"
  >
    Cancel
  </button>
  <button
    type="button"
    disabled={isSubmitting || selectedIds.length === 0}
    onClick={requestFinalConfirm}
    className="inline-flex h-12 items-center justify-center gap-2 rounded-2xl border border-emerald-400/25 bg-gradient-to-r from-emerald-500 to-teal-500 px-5 text-sm font-black text-white shadow-[0_14px_34px_rgba(16,185,129,0.24)] transition hover:from-emerald-400 hover:to-teal-400 hover:shadow-[0_16px_38px_rgba(16,185,129,0.30)] active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-40 dark:border-emerald-300/20 dark:from-emerald-500 dark:to-teal-500"
  >
    <ShieldCheck className="h-4 w-4" />
    {isSubmitting ? "Settling..." : "Confirm Settlement"}
  </button>
</div>
        </div>
        {isFinalConfirmOpen ? (
          <div className="fixed inset-0 z-[120] flex items-center justify-center p-4">
            <button
              type="button"
              aria-label="Close final confirmation"
              onClick={() => setIsFinalConfirmOpen(false)}
              className="absolute inset-0 bg-slate-950/58 backdrop-blur-[2px]"
            />

            <div className="relative w-full max-w-md overflow-hidden rounded-2xl border border-slate-200/70 bg-white shadow-2xl shadow-slate-950/10 dark:border-white/[0.08] dark:bg-[#0b0f17] dark:shadow-black/45">
              <div className="border-b border-slate-100 p-5 dark:border-white/[0.07]">
                <p className="text-[10px] font-black uppercase tracking-[0.22em] text-emerald-600 dark:text-emerald-400">
                  Final Confirmation
                </p>

                <h3 className="mt-2 text-xl font-black tracking-tight text-slate-900 dark:text-white">
                  Confirm bank settlement?
                </h3>

                <p className="mt-2 text-sm font-medium leading-6 text-slate-500 dark:text-white/40">
                  This will mark {selectedIds.length} {method} receipt
                  {selectedIds.length === 1 ? "" : "s"} as settled for{" "}
                  <span className="font-black text-slate-900 dark:text-white">
                    {formatMoney(total)}
                  </span>
                  . This action will be saved to backend settlement records.
                </p>
              </div>

              <div className="grid grid-cols-2 gap-3 p-5">
                <button
                  type="button"
                  disabled={isSubmitting}
                  onClick={() => setIsFinalConfirmOpen(false)}
                  className="inline-flex h-12 items-center justify-center rounded-2xl border border-red-200/80 bg-red-50 px-5 text-sm font-black text-red-700 shadow-sm shadow-red-500/5 transition hover:border-red-300 hover:bg-red-100 hover:shadow-red-500/10 active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-40 dark:border-red-400/20 dark:bg-red-500/[0.06] dark:text-red-300 dark:hover:border-red-400/30 dark:hover:bg-red-500/15"
                >
                  Go Back
                </button>

                <button
                  type="button"
                  disabled={isSubmitting}
                  onClick={confirmFinalSettlement}
                  className="inline-flex h-12 items-center justify-center gap-2 rounded-2xl border border-emerald-200/80 bg-emerald-50 px-5 text-sm font-black text-emerald-700 shadow-sm shadow-emerald-500/10 transition hover:border-emerald-300 hover:bg-emerald-100 hover:shadow-emerald-500/15 active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-40 dark:border-emerald-400/25 dark:bg-emerald-500/12 dark:text-emerald-300 dark:hover:border-emerald-400/35 dark:hover:bg-emerald-500/18"
                >
                  <ShieldCheck className="h-4 w-4" />
                  Yes, Settle
                </button>
              </div>
            </div>
          </div>
        ) : null}
      </div>
    </BodyPortal>
  );
}

function AuditWorkspace({
  payments,
  correctionPayments,
  auditLogs,
  isAuditLoading,
  auditError,
  onReloadAuditLogs,
  onBackendPending,
  onView,
  onReprint,
  onSourceBillReprint,
}: {
  payments: PaymentRecord[];
  correctionPayments: PaymentRecord[];
  auditLogs: PaymentAuditLogRecord[];
  isAuditLoading: boolean;
  auditError: string | null;
  onReloadAuditLogs: () => void;
  onBackendPending: () => void;
  onView: (payment: PaymentRecord) => void;
  onReprint: (payment: PaymentRecord) => void;
  onSourceBillReprint: (payment: PaymentRecord) => void;
}) {
  const [auditSearch, setAuditSearch] = useState("");
  const [selectedAuditLog, setSelectedAuditLog] =
    useState<PaymentAuditLogRecord | null>(null);
  const [isSensitiveReviewOpen, setIsSensitiveReviewOpen] = useState(false);
  const [auditTypeFilter, setAuditTypeFilter] = useState<
    | "All"
    | "Payment"
    | "Settlement"
    | "Cash Drawer"
    | "Refund/Void"
  >("All");
  const [auditDateFilter, setAuditDateFilter] =
    useState<CashDateFilter>("All");
  const [auditCustomDate, setAuditCustomDate] = useState("");  useEffect(() => {
    if (!selectedAuditLog) return;
    function handleAuditDetailEscape(event: KeyboardEvent) {
      if (event.key === "Escape") {
        event.stopPropagation();
        setSelectedAuditLog(null);
      }
    }
    window.addEventListener("keydown", handleAuditDetailEscape, true);
    return () => {
      window.removeEventListener("keydown", handleAuditDetailEscape, true);
    };
  }, [selectedAuditLog]);
  useEffect(() => {
    if (!isSensitiveReviewOpen) return;
    function handleSensitiveReviewEscape(event: KeyboardEvent) {
      if (event.key === "Escape") {
        event.stopPropagation();
        setIsSensitiveReviewOpen(false);
      }
    }
    window.addEventListener("keydown", handleSensitiveReviewEscape, true);
    return () => {
      window.removeEventListener("keydown", handleSensitiveReviewEscape, true);
    };
  }, [isSensitiveReviewOpen]);
  const sensitivePayments = payments.filter(
    (payment) =>
      payment.status === "Failed" ||
      payment.status === "Voided" ||
      payment.status === "Refunded" ||
      payment.settlementStatus === "Failed" ||
      payment.settlementStatus === "Disputed" ||
      Boolean(payment.voidReason) ||
      Boolean(payment.refundReason),
  );
  const filteredAuditLogs = auditLogs.filter((log) => {
    const query = auditSearch.trim().toLowerCase();
    const action = String(log.action ?? "");
    const entityType = String(log.entityType ?? "");
    const reason = String(log.reason ?? "");
    const userName = String(log.userName ?? "");
    const matchingPayment = payments.find(
      (payment) => payment.id === log.entityId,
    );
    const beforeText =
      log.beforeData === null || log.beforeData === undefined
        ? ""
        : JSON.stringify(log.beforeData);
    const afterText =
      log.afterData === null || log.afterData === undefined
        ? ""
        : JSON.stringify(log.afterData);
    const afterData = log.afterData as
      | {
          receiptNumber?: string;
          sourceReference?: string;
          amount?: string | number;
          status?: string;
          settlementStatus?: string;
          method?: string;
          accountName?: string | null;
          receivedByName?: string | null;
        }
      | undefined;
    const searchableText = [
      action,
      entityType,
      log.entityId,
      reason,
      userName,
      beforeText,
      afterText,
      afterData?.receiptNumber,
      afterData?.sourceReference,
      afterData?.amount,
      afterData?.status,
      afterData?.settlementStatus,
      afterData?.method,
      afterData?.accountName,
      afterData?.receivedByName,
      matchingPayment?.id,
      matchingPayment?.receiptNumber,
      matchingPayment?.sourceReference,
      matchingPayment?.source,
      matchingPayment?.method,
      matchingPayment?.amount,
      matchingPayment?.status,
      matchingPayment?.settlementStatus,
      matchingPayment?.accountName,
      matchingPayment?.receivedBy,
      matchingPayment?.referenceNumber,
      matchingPayment?.provider,
      matchingPayment?.bankName,
      matchingPayment?.voidReason,
      matchingPayment?.refundReason,
    ]
      .filter(Boolean)
      .join(" ")
      .toLowerCase();
    const searchTokens = query
      .split(/\s+/)
      .map((token) => token.trim())
      .filter(Boolean);
    const matchesSearch =
      searchTokens.length === 0 ||
      searchTokens.every((token) => searchableText.includes(token));
    const matchesType =
      auditTypeFilter === "All" ||
      (auditTypeFilter === "Payment" && action.startsWith("Payment")) ||
      (auditTypeFilter === "Settlement" && action.includes("Settled")) ||
      (auditTypeFilter === "Cash Drawer" && action.startsWith("CashSession")) ||
      (auditTypeFilter === "Refund/Void" &&
        (action.includes("Refund") || action.includes("Void")));
    const matchesDate = matchesCashDateFilter(
      log.createdAt,
      auditDateFilter,
      auditCustomDate,
    );
    return matchesSearch && matchesType && matchesDate;
  });
  const actionTone = (action: string) => {
    if (action.includes("Refund") || action.includes("Void")) {
      return "border-red-200 bg-red-50 text-red-700 dark:border-red-400/20 dark:bg-red-500/[0.06] dark:text-red-300";
    }
    if (action.includes("Settled")) {
      return "border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-400/20 dark:bg-emerald-500/[0.06] dark:text-emerald-300";
    }
    if (action.startsWith("CashSession")) {
      return "border-sky-200 bg-sky-50 text-sky-700 dark:border-sky-400/20 dark:bg-sky-500/[0.06] dark:text-sky-300";
    }
    return "border-violet-200 bg-violet-50 text-violet-700 dark:border-violet-400/20 dark:bg-violet-500/[0.06] dark:text-violet-300";
  };
  const getAuditAfterData = (log: PaymentAuditLogRecord) =>
    log.afterData as
      | {
          receiptNumber?: string;
          sourceReference?: string;
          amount?: string | number;
          status?: string;
          settlementStatus?: string;
          method?: string;
        }
      | undefined;
  const csvEscape = (value: unknown) => {
    const text =
      value === null || value === undefined
        ? ""
        : typeof value === "object"
          ? JSON.stringify(value)
          : String(value);
    return `"${text.replace(/"/g, '""')}"`;
  };
  const exportAuditCsv = () => {
    const rows = filteredAuditLogs.map((log) => {
      const matchingPayment = payments.find((payment) => payment.id === log.entityId);
      const afterData = getAuditAfterData(log);
      return [
        log.createdAt,
        log.action,
        log.entityType,
        log.entityId,
        afterData?.receiptNumber || matchingPayment?.receiptNumber || "",
        afterData?.method || matchingPayment?.method || "",
        afterData?.amount ?? matchingPayment?.amount ?? "",
        afterData?.status || matchingPayment?.status || "",
        afterData?.settlementStatus || matchingPayment?.settlementStatus || "",
        log.reason || "",
        log.userName || "System",
      ];
    });
    const csv = [
      [
        "Created At",
        "Action",
        "Entity Type",
        "Entity ID",
        "Receipt",
        "Method",
        "Amount",
        "Status",
        "Settlement",
        "Reason",
        "User",
      ],
      ...rows,
    ]
      .map((row) => row.map(csvEscape).join(","))
      .join("\n");
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    const stamp = new Date().toISOString().slice(0, 10);
    link.href = url;
    link.download = `softzeno-payment-audit-${stamp}.csv`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 500);
  };
  const printAuditReport = () => {
    const rows = filteredAuditLogs
      .map((log) => {
        const matchingPayment = payments.find((payment) => payment.id === log.entityId);
        const afterData = getAuditAfterData(log);
        return `
          <tr>
            <td>${compactDate(log.createdAt)}</td>
            <td>${log.action}</td>
            <td>${log.entityType}</td>
            <td>${afterData?.receiptNumber || matchingPayment?.receiptNumber || log.entityId}</td>
            <td>${afterData?.status || matchingPayment?.status || "-"}</td>
            <td>${afterData?.settlementStatus || matchingPayment?.settlementStatus || "-"}</td>
            <td>${afterData?.amount !== undefined ? formatMoney(afterData.amount) : matchingPayment ? formatMoney(matchingPayment.amount) : "-"}</td>
            <td>${log.reason || "-"}</td>
            <td>${log.userName || "System"}</td>
          </tr>
        `;
      })
      .join("");
    const win = window.open("", "_blank", "width=900,height=700");
    if (!win) return;
    win.document.write(`
      <!doctype html>
      <html>
        <head>
          <title>Softzeno Payment Audit Report</title>
          <style>
            body {
              font-family: Arial, sans-serif;
              padding: 24px;
              color: #111827;
            }
            h1 {
              margin: 0 0 4px;
              font-size: 22px;
            }
            .muted {
              color: #6b7280;
              font-size: 12px;
              margin-bottom: 18px;
            }
            table {
              width: 100%;
              border-collapse: collapse;
              font-size: 11px;
            }
            th, td {
              border: 1px solid #e5e7eb;
              padding: 7px;
              text-align: left;
              vertical-align: top;
            }
            th {
              background: #f9fafb;
              font-size: 10px;
              text-transform: uppercase;
              letter-spacing: .08em;
            }
            @media print {
              button {
                display: none;
              }
            }
          </style>
        </head>
        <body>
          <h1>Softzeno Payment Audit Report</h1>
          <div class="muted">
            Generated ${new Date().toLocaleString()} · ${filteredAuditLogs.length} rows
          </div>
          <table>
            <thead>
              <tr>
                <th>Date</th>
                <th>Action</th>
                <th>Entity</th>
                <th>Receipt / ID</th>
                <th>Status</th>
                <th>Settlement</th>
                <th>Amount</th>
                <th>Reason</th>
                <th>User</th>
              </tr>
            </thead>
            <tbody>${rows}</tbody>
          </table>
          <script>
            window.onload = function () {
              window.print();
            };
          </script>
        </body>
      </html>
    `);
    win.document.close();
  };
  const JsonBlock = ({
    title,
    value,
  }: {
    title: string;
    value: unknown;
  }) => (
    <div className="rounded-2xl border border-slate-200 bg-slate-50 p-3 dark:border-white/10 dark:bg-black/20">
      <p className="mb-2 text-[11px] font-black uppercase tracking-[0.18em] text-slate-400 dark:text-white/30">
        {title}
      </p>
      <pre className="max-h-72 overflow-auto whitespace-pre-wrap break-words rounded-xl bg-white p-3 text-[11px] font-semibold leading-relaxed text-slate-700 dark:bg-black/30 dark:text-white/60">
        {JSON.stringify(value ?? {}, null, 2)}
      </pre>
    </div>
  );
  return (
    <section className="mt-4 space-y-4">
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-[0.7fr_1.3fr] xl:items-start">
        <div className="xl:sticky xl:top-24">
          <Card
            eyebrow="Audit Control"
            eyebrowTone="purple"
            title="Backend Payment Audit"
            subtitle="Real immutable payment audit logs loaded from backend PaymentAuditLog records."
          >
            <div className="grid grid-cols-2 gap-2.5">
              <StatTile label="Payment Records" value={String(payments.length)} />
              <StatTile
                label="Audit Logs"
                value={String(auditLogs.length)}
                danger={auditLogs.length === 0}
              />
              <StatTile
                label="Sensitive Records"
                value={String(sensitivePayments.length)}
                danger={sensitivePayments.length > 0}
              />
              <StatTile
                label="Corrections"
                value={String(correctionPayments.length)}
                danger={correctionPayments.length > 0}
              />
            </div>
            <div className="mt-4 grid grid-cols-1 gap-2">
              <Btn variant="secondary" onClick={onReloadAuditLogs}>
                <RefreshCcw
                  className={`h-4 w-4 ${isAuditLoading ? "animate-spin" : ""}`}
                />
                Reload Audit Logs
              </Btn>
              <Btn variant="secondary" onClick={exportAuditCsv}>
                <FileSpreadsheet className="h-4 w-4" />
                Export Audit CSV
              </Btn>
              <Btn variant="secondary" onClick={printAuditReport}>
                <Printer className="h-4 w-4" />
                Print Audit Report
              </Btn>
              <button
                type="button"
                onClick={() => setIsSensitiveReviewOpen(true)}
                className="inline-flex h-11 w-full items-center justify-center gap-2 rounded-xl border border-red-400/25 bg-red-500/[0.08] px-4 text-sm font-black text-red-400 transition hover:border-red-400/45 hover:bg-red-500/[0.12] active:scale-[0.98] dark:border-red-400/20 dark:bg-red-500/[0.07] dark:text-red-300 dark:hover:bg-red-500/[0.11]"
              >
                <AlertTriangle className="h-4 w-4" />
                <span>Sensitive Review</span>
                <span className="rounded-full border border-red-400/25 bg-red-500/[0.10] px-2 py-0.5 text-[11px] font-black text-red-300">
                  {sensitivePayments.length}
                </span>
              </button>
              <Btn variant="purple" onClick={onBackendPending}>
                <FileSpreadsheet className="h-4 w-4" />
                Audit Rules
              </Btn>
            </div>
            {auditError ? (
              <div className="mt-4 rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-xs font-bold text-red-700 dark:border-red-400/20 dark:bg-red-500/[0.06] dark:text-red-300">
                {auditError}
              </div>
            ) : null}
          </Card>
        </div>

        <Card
          eyebrow="Immutable Logs"
          eyebrowTone="cyan"
          title="Payment Audit Log Timeline"
          subtitle="Void, refund, settlement, payment creation, and cash session changes from backend."
          headerRight={
            <span className="rounded-full border border-slate-200 bg-slate-50 px-3 py-1.5 text-[11px] font-black text-slate-500 dark:border-white/10 dark:bg-white/[0.04] dark:text-white/40">
              {filteredAuditLogs.length} rows
            </span>
          }
        >
          <div className="grid grid-cols-1 gap-2.5 xl:grid-cols-[1fr_180px_180px_auto]">
            <div className="flex h-11 items-center gap-2.5 rounded-xl border border-slate-200 bg-slate-50/60 px-3.5 transition focus-within:border-violet-400 focus-within:bg-white focus-within:ring-3 focus-within:ring-violet-500/10 dark:border-white/10 dark:bg-white/[0.03] dark:focus-within:border-violet-400/40 dark:focus-within:bg-white/[0.05]">
              <Search className="h-4 w-4 shrink-0 text-slate-400 dark:text-white/25" />
              <HydrationSafeInput
                value={auditSearch}
                onChange={(event: ChangeEvent<HTMLInputElement>) =>
                  setAuditSearch(event.target.value)
                }
                placeholder="Search action, entity, reason, user..."
                className="w-full bg-transparent text-sm font-medium text-slate-900 outline-none placeholder:text-slate-400/70 dark:text-white dark:placeholder:text-white/25"
              />
            </div>
            <SelectMenu
              label=""
              value={auditTypeFilter}
              options={[
                { label: "All logs", value: "All" },
                { label: "Payment", value: "Payment" },
                { label: "Settlement", value: "Settlement" },
                { label: "Cash Drawer", value: "Cash Drawer" },
                { label: "Refund / Void", value: "Refund/Void" },
              ]}
              onChange={(value) =>
                setAuditTypeFilter(
                  value as
                    | "All"
                    | "Payment"
                    | "Settlement"
                    | "Cash Drawer"
                    | "Refund/Void",
                )
              }
            />            <PaymentDateFilterDropdown
              value={auditDateFilter}
              customDate={auditCustomDate}
              onChange={setAuditDateFilter}
              onCustomDateChange={setAuditCustomDate}
            />
            <button
              type="button"
              onClick={() => {
                setAuditSearch("");
                setAuditTypeFilter("All");
                setAuditDateFilter("All");
                setAuditCustomDate("");
              }}
              className="inline-flex h-11 items-center justify-center gap-1.5 rounded-xl border border-slate-200 bg-white px-4 text-sm font-bold text-slate-600 transition hover:bg-slate-50 active:scale-[0.98] dark:border-white/10 dark:bg-white/[0.04] dark:text-white/55 dark:hover:bg-white/[0.07]"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              Reset
            </button>
          </div>
          <div className="mt-4 space-y-2.5">
            {isAuditLoading ? (
              <div className="rounded-xl border border-sky-200 bg-sky-50 p-4 text-sm font-bold text-sky-700 dark:border-sky-400/20 dark:bg-sky-500/[0.06] dark:text-sky-300">
                Loading backend audit logs…
              </div>
            ) : null}
            {filteredAuditLogs.map((log) => {
              const matchingPayment = payments.find(
                (payment) => payment.id === log.entityId,
              );
              const afterData = getAuditAfterData(log);
              return (
                <div
                  key={log.id}
                  className="rounded-xl border border-slate-100 bg-slate-50/70 p-3.5 dark:border-white/[0.05] dark:bg-white/[0.02]"
                >
                  <div className="flex flex-col gap-3 md:flex-row md:items-start md:justify-between">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <span
                          className={`rounded-full border px-2.5 py-0.5 text-[11px] font-black ${actionTone(
                            log.action,
                          )}`}
                        >
                          {log.action}
                        </span>
                        <span className="rounded-full border border-slate-200 bg-white px-2.5 py-0.5 text-[11px] font-bold text-slate-500 dark:border-white/10 dark:bg-white/[0.04] dark:text-white/40">
                          {log.entityType}
                        </span>
                      </div>
                      <p className="mt-2 truncate text-sm font-black text-slate-900 dark:text-white">
                        {afterData?.receiptNumber ||
                          matchingPayment?.receiptNumber ||
                          log.entityId}
                      </p>
                      <p className="mt-1 text-xs font-semibold text-slate-400 dark:text-white/30">
                        {compactDate(log.createdAt)} · {log.userName || "System"}
                      </p>
                      {log.reason ? (
                        <p className="mt-2 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-600 dark:border-white/10 dark:bg-black/20 dark:text-white/55">
                          {log.reason}
                        </p>
                      ) : null}
                    </div>
                    <div className="flex shrink-0 flex-wrap justify-end gap-1.5">
                      <IconBtn
                        title="View audit log detail"
                        onClick={() => setSelectedAuditLog(log)}
                        icon={<Eye className="h-3.5 w-3.5" />}
                      />
                      {matchingPayment ? (
                        <>
                          <IconBtn
                            title="View payment"
                            onClick={() => onView(matchingPayment)}
                            icon={<ReceiptText className="h-3.5 w-3.5" />}
                          />
                          <IconBtn
                            title="View original POS bill"
                            onClick={() => onSourceBillReprint(matchingPayment)}
                            icon={<FileSpreadsheet className="h-3.5 w-3.5" />}
                          />
                          <IconBtn
                            title="Print payment receipt"
                            onClick={() => onReprint(matchingPayment)}
                            icon={<Printer className="h-3.5 w-3.5" />}
                          />
                        </>
                      ) : null}
                    </div>
                  </div>
                  <div className="mt-3 grid grid-cols-2 gap-2 text-xs md:grid-cols-4">
                    <div>
                      <p className="font-bold text-slate-400 dark:text-white/25">
                        Entity ID
                      </p>
                      <p className="mt-0.5 truncate font-black text-slate-700 dark:text-white/65">
                        {log.entityId}
                      </p>
                    </div>
                    <div>
                      <p className="font-bold text-slate-400 dark:text-white/25">
                        Status
                      </p>
                      <p className="mt-0.5 truncate font-black text-slate-700 dark:text-white/65">
                        {afterData?.status || matchingPayment?.status || "—"}
                      </p>
                    </div>
                    <div>
                      <p className="font-bold text-slate-400 dark:text-white/25">
                        Settlement
                      </p>
                      <p className="mt-0.5 truncate font-black text-slate-700 dark:text-white/65">
                        {afterData?.settlementStatus ||
                          matchingPayment?.settlementStatus ||
                          "—"}
                      </p>
                    </div>
                    <div>
                      <p className="font-bold text-slate-400 dark:text-white/25">
                        Amount
                      </p>
                      <p className="mt-0.5 truncate font-black text-slate-700 dark:text-white/65">
                        {afterData?.amount !== undefined
                          ? formatMoney(afterData.amount)
                          : matchingPayment
                            ? formatMoney(matchingPayment.amount)
                            : "—"}
                      </p>
                    </div>
                  </div>
                </div>
              );
            })}
            {!isAuditLoading && filteredAuditLogs.length === 0 ? (
              <EmptyState
                title="No backend audit logs found"
                message="Try another filter or perform a payment action such as void, refund, or settlement."
              />
            ) : null}
          </div>
        </Card>
      </div>
      {isSensitiveReviewOpen ? (
        <div
          className="fixed inset-0 z-[999] flex items-center justify-center bg-slate-950/85 p-4 backdrop-blur-md"
          role="dialog"
          aria-modal="true"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) {
              setIsSensitiveReviewOpen(false);
            }
          }}
        >
          <div className="max-h-[88vh] w-full max-w-6xl overflow-hidden rounded-3xl border border-red-400/15 bg-white shadow-2xl shadow-black/30 dark:bg-[#080b12]">
            <div className="flex items-start justify-between gap-4 border-b border-red-400/10 bg-red-500/[0.035] p-5">
              <div>
                <p className="text-[11px] font-black uppercase tracking-[0.22em] text-red-400">
                  Sensitive Review
                </p>
                <h3 className="mt-1 text-xl font-black text-slate-950 dark:text-white">
                  Payment Correction Review
                </h3>
                <p className="mt-1 text-xs font-semibold text-slate-500 dark:text-white/40">
                  All void, refund, failed, and disputed payment records from backend payment status.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setIsSensitiveReviewOpen(false)}
                className="rounded-2xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm font-black text-slate-500 transition hover:bg-slate-100 dark:border-white/10 dark:bg-white/[0.04] dark:text-white/60 dark:hover:bg-white/[0.08]"
              >
                Close
              </button>
            </div>
            <div className="max-h-[calc(88vh-96px)] overflow-auto p-5">
              <div className="mb-4 grid grid-cols-2 gap-3 lg:grid-cols-4">
                <StatTile label="Sensitive Records" value={String(sensitivePayments.length)} danger />
                <StatTile label="Corrections" value={String(correctionPayments.length)} danger={correctionPayments.length > 0} />
                <StatTile
                  label="Refunded"
                  value={String(sensitivePayments.filter((payment) => payment.status === "Refunded").length)}
                />
                <StatTile
                  label="Voided"
                  value={String(sensitivePayments.filter((payment) => payment.status === "Voided").length)}
                />
              </div>
              <div className="grid grid-cols-1 gap-3 xl:grid-cols-2">
                {sensitivePayments.map((payment) => (
                  <div
                    key={payment.id}
                    className="rounded-2xl border border-red-400/15 bg-red-500/[0.035] p-4 dark:bg-red-500/[0.04]"
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <p className="truncate text-base font-black text-slate-950 dark:text-white">
                          {payment.receiptNumber}
                        </p>
                        <p className="mt-0.5 truncate text-xs font-semibold text-slate-500 dark:text-white/35">
                          {payment.sourceReference} · {compactDate(payment.receivedAt)}
                        </p>
                      </div>
                      <div className="flex shrink-0 gap-1">
                        <IconBtn
                          title="View payment"
                          onClick={() => onView(payment)}
                          icon={<Eye className="h-3.5 w-3.5" />}
                        />
                        <IconBtn
                          title="View original POS bill"
                          onClick={() => onSourceBillReprint(payment)}
                          icon={<ReceiptText className="h-3.5 w-3.5" />}
                        />
                        <IconBtn
                          title="Print receipt"
                          onClick={() => onReprint(payment)}
                          icon={<Printer className="h-3.5 w-3.5" />}
                        />
                      </div>
                    </div>
                    <div className="mt-3 flex flex-wrap gap-1.5">
                      <StatusBadge status={payment.status} />
                      <StatusBadge status={payment.settlementStatus} />
                      <span className="rounded-full border border-slate-200 bg-white px-2.5 py-0.5 text-[11px] font-black text-slate-500 dark:border-white/10 dark:bg-white/[0.04] dark:text-white/45">
                        {payment.method}
                      </span>
                      <span className="rounded-full border border-slate-200 bg-white px-2.5 py-0.5 text-[11px] font-black text-slate-500 dark:border-white/10 dark:bg-white/[0.04] dark:text-white/45">
                        {formatMoney(payment.amount)}
                      </span>
                    </div>
                    {(payment.voidReason || payment.refundReason) ? (
                      <p className="mt-3 rounded-xl border border-red-400/20 bg-red-500/[0.07] px-3 py-2 text-xs font-bold text-red-500 dark:text-red-300">
                        {payment.voidReason || payment.refundReason}
                      </p>
                    ) : null}
                  </div>
                ))}
                {sensitivePayments.length === 0 ? (
                  <div className="xl:col-span-2">
                    <EmptyState
                      title="No sensitive payment records"
                      message="Void, refund, failed, or disputed payments will appear here."
                    />
                  </div>
                ) : null}
              </div>
            </div>
          </div>
        </div>
      ) : null}
      {selectedAuditLog ? (
        <div
          className="fixed inset-0 z-[1000] flex items-center justify-center bg-slate-950/85 p-4 backdrop-blur-md"
          role="dialog"
          aria-modal="true"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) {
              setSelectedAuditLog(null);
            }
          }}
        >
          <div className="max-h-[88vh] w-full max-w-5xl overflow-hidden rounded-3xl border border-white/10 bg-white shadow-2xl dark:bg-[#080b12]">
            <div className="flex items-start justify-between gap-4 border-b border-slate-200 p-5 dark:border-white/10">
              <div>
                <p className="text-[11px] font-black uppercase tracking-[0.22em] text-violet-500">
                  Audit Log Detail
                </p>
                <h3 className="mt-1 text-xl font-black text-slate-950 dark:text-white">
                  {selectedAuditLog.action}
                </h3>
                <p className="mt-1 text-xs font-semibold text-slate-500 dark:text-white/40">
                  {selectedAuditLog.entityType} · {selectedAuditLog.entityId}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSelectedAuditLog(null)}
                className="rounded-2xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm font-black text-slate-500 transition hover:bg-slate-100 dark:border-white/10 dark:bg-white/[0.04] dark:text-white/60 dark:hover:bg-white/[0.08]"
              >
                Close
              </button>
            </div>
            <div className="max-h-[calc(88vh-96px)] overflow-auto p-5">
              <div className="grid grid-cols-2 gap-3 text-sm lg:grid-cols-4">
                <StatTile label="Action" value={selectedAuditLog.action} />
                <StatTile label="Entity" value={selectedAuditLog.entityType} />
                <StatTile
                  label="User"
                  value={selectedAuditLog.userName || "System"}
                />
                <StatTile
                  label="Created"
                  value={compactDate(selectedAuditLog.createdAt)}
                />
              </div>
              {selectedAuditLog.reason ? (
                <div className="mt-4 rounded-2xl border border-amber-200 bg-amber-50 p-4 text-sm font-bold text-amber-800 dark:border-amber-400/20 dark:bg-amber-500/[0.07] dark:text-amber-200">
                  {selectedAuditLog.reason}
                </div>
              ) : null}
              <div className="mt-4 grid grid-cols-1 gap-4 xl:grid-cols-2">
                <JsonBlock title="Before Data" value={selectedAuditLog.beforeData} />
                <JsonBlock title="After Data" value={selectedAuditLog.afterData} />
              </div>
            </div>
          </div>
        </div>
      ):null}
      </section>
  );
}
function ReportsWorkspace({
  totals,
  paymentCount,
  auditLogs,
  onOpenPayments,
  onOpenCashDrawer,
  onOpenSettlement,
  onOpenAudit,
  onPrintSummary,
  onExportPayments,
}: {
  totals: {
    totalReceived: number;
    cashIn: number;
    cashOut: number;
    netCash: number;
    qrTotal: number;
    cardTotal: number;
    pendingSettlement: number;
    refundVoidAmount: number;
    failedOrDisputedCount: number;
  };
  paymentCount: number;
  auditLogs: PaymentAuditLogRecord[];
  onOpenPayments: () => void;
  onOpenCashDrawer: () => void;
  onOpenSettlement: () => void;
  onOpenAudit: () => void;
  onPrintSummary: () => void;
  onExportPayments: () => void;
}) {
  const refundLogCount = auditLogs.filter((log) =>
    log.action.toLowerCase().includes("refund"),
  ).length;
  const voidLogCount = auditLogs.filter((log) =>
    log.action.toLowerCase().includes("void"),
  ).length;
  const settlementLogCount = auditLogs.filter((log) =>
    log.action.toLowerCase().includes("settled"),
  ).length;
  const cashDrawerLogCount = auditLogs.filter((log) =>
    log.action.toLowerCase().startsWith("cashsession"),
  ).length;
  const correctionLogCount = refundLogCount + voidLogCount;
  const actionButtonBase =
    "inline-flex h-11 w-full items-center justify-center gap-2 rounded-xl border px-4 text-sm font-black transition active:scale-[0.99]";
  return (
    <section className="mt-4 space-y-4">
      <Card
        eyebrow="Reports"
        eyebrowTone="cyan"
        title="Payments & Audit Overview"
        subtitle="Compact backend summary of payments, settlements, and audit activity."
      >
        <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
          <KpiCard
            title="Total Received"
            value={formatMoney(totals.totalReceived)}
            helper="Cash + QR + Card"
            badge="Today"
            tone="emerald"
            icon={<ReceiptText className="h-5 w-5" />}
            onClick={onOpenPayments}
          />
          <KpiCard
            title="Cash In"
            value={formatMoney(totals.cashIn)}
            helper="Cash collected"
            badge="Drawer"
            tone="blue"
            icon={<Banknote className="h-5 w-5" />}
            onClick={onOpenCashDrawer}
          />
          <KpiCard
            title="Net Cash"
            value={formatMoney(totals.netCash)}
            helper="Cash in - cash out"
            badge="Live"
            tone={totals.netCash < 0 ? "red" : "emerald"}
            icon={<Banknote className="h-5 w-5" />}
            onClick={onOpenCashDrawer}
          />
          <KpiCard
            title="Pending Settlement"
            value={formatMoney(totals.pendingSettlement)}
            helper="QR/Card pending"
            badge="Queue"
            tone="orange"
            icon={<ShieldCheck className="h-5 w-5" />}
            onClick={onOpenSettlement}
          />
          <KpiCard
            title="QR Total"
            value={formatMoney(totals.qrTotal)}
            helper="QR received"
            badge="QR"
            tone="purple"
            icon={<QrCode className="h-5 w-5" />}
            onClick={onOpenSettlement}
          />
          <KpiCard
            title="Card Total"
            value={formatMoney(totals.cardTotal)}
            helper="Card received"
            badge="Card"
            tone="cyan"
            icon={<CreditCard className="h-5 w-5" />}
            onClick={onOpenSettlement}
          />
          <KpiCard
            title="Adjustments"
            value={formatMoney(totals.refundVoidAmount)}
            helper="Refund / void impact"
            badge="Audit"
            tone="red"
            icon={<RefreshCcw className="h-5 w-5" />}
            onClick={onOpenAudit}
          />
          <KpiCard
            title="Audit Alerts"
            value={String(totals.failedOrDisputedCount)}
            helper="Sensitive records"
            badge="Watch"
            tone="orange"
            icon={<AlertTriangle className="h-5 w-5" />}
            onClick={onOpenAudit}
          />
        </div>
        <div className="mt-4 grid grid-cols-1 gap-4 xl:grid-cols-[1.45fr_0.75fr]">
          <div className="rounded-2xl border border-white/8 bg-white/[0.02] p-4 dark:border-white/8 dark:bg-white/[0.02]">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
              <div>
                <p className="text-[10px] font-black uppercase tracking-[0.18em] text-red-400">
                  Audit Snapshot
                </p>
                <h3 className="mt-1 text-[17px] font-black leading-tight text-slate-900 dark:text-white">
                  Immutable backend audit summary
                </h3>
                <p className="mt-1 text-xs font-medium text-slate-500 dark:text-white/40">
                  Compact view of refund, void, settlement, and cash drawer logs.
                </p>
              </div>
              <button
                type="button"
                onClick={onOpenAudit}
                className="inline-flex h-10 items-center justify-center rounded-xl border border-red-400/20 bg-red-500/[0.07] px-4 text-xs font-black text-red-300 transition hover:border-red-400/35 hover:bg-red-500/[0.12]"
              >
                Open Audit
              </button>
            </div>
            <div className="mt-4 grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
              <StatTile label="Payments" value={String(paymentCount)} />
              <StatTile label="Audit Logs" value={String(auditLogs.length)} />
              <StatTile
                label="Refunds"
                value={String(refundLogCount)}
                danger={refundLogCount > 0}
              />
              <StatTile
                label="Voids"
                value={String(voidLogCount)}
                danger={voidLogCount > 0}
              />
              <StatTile
                label="Settlements"
                value={String(settlementLogCount)}
              />
              <StatTile
                label="Cash Sessions"
                value={String(cashDrawerLogCount)}
              />
            </div>
            <div className="mt-4 flex flex-wrap gap-2">
              <div className="inline-flex items-center gap-2 rounded-xl border border-amber-400/15 bg-amber-500/[0.05] px-3 py-2 text-xs font-black text-amber-300">
                <span className="uppercase tracking-[0.16em] text-[10px]">
                  Corrections
                </span>
                <span className="text-sm">{correctionLogCount}</span>
              </div>
              <div className="inline-flex items-center gap-2 rounded-xl border border-red-400/15 bg-red-500/[0.05] px-3 py-2 text-xs font-black text-red-300">
                <span className="uppercase tracking-[0.16em] text-[10px]">
                  Review Needed
                </span>
                <span className="text-sm">
                  {totals.failedOrDisputedCount}
                </span>
              </div>
              <div className="inline-flex items-center gap-2 rounded-xl border border-emerald-400/15 bg-emerald-500/[0.05] px-3 py-2 text-xs font-black text-emerald-300">
                <span className="uppercase tracking-[0.16em] text-[10px]">
                  Status
                </span>
                <span className="text-sm">Ready</span>
              </div>
            </div>
          </div>
          <div className="rounded-2xl border border-white/8 bg-white/[0.02] p-4 dark:border-white/8 dark:bg-white/[0.02]">
            <p className="text-[10px] font-black uppercase tracking-[0.18em] text-cyan-400">
              Actions
            </p>
            <h3 className="mt-1 text-[17px] font-black leading-tight text-slate-900 dark:text-white">
              Quick report actions
            </h3>
            <p className="mt-1 text-xs font-medium text-slate-500 dark:text-white/40">
              Export, print, and jump directly to each payment workspace.
            </p>
            <div className="mt-4 grid grid-cols-1 gap-2">
              <button
                type="button"
                onClick={onExportPayments}
                className={`${actionButtonBase} border-cyan-400/20 bg-cyan-500/[0.08] text-cyan-300 hover:border-cyan-400/35 hover:bg-cyan-500/[0.12]`}
              >
                <FileSpreadsheet className="h-4 w-4" />
                Export Payments CSV
              </button>
              <button
                type="button"
                onClick={onPrintSummary}
                className={`${actionButtonBase} border-slate-300/12 bg-slate-500/[0.08] text-slate-200 hover:border-slate-300/25 hover:bg-slate-500/[0.12]`}
              >
                <Printer className="h-4 w-4" />
                Print Payment Summary
              </button>
              <button
                type="button"
                onClick={onOpenPayments}
                className={`${actionButtonBase} border-emerald-400/20 bg-emerald-500/[0.08] text-emerald-300 hover:border-emerald-400/35 hover:bg-emerald-500/[0.12]`}
              >
                <ReceiptText className="h-4 w-4" />
                Open Payments
              </button>
              <button
                type="button"
                onClick={onOpenCashDrawer}
                className={`${actionButtonBase} border-sky-400/20 bg-sky-500/[0.08] text-sky-300 hover:border-sky-400/35 hover:bg-sky-500/[0.12]`}
              >
                <Banknote className="h-4 w-4" />
                Open Cash Drawer
              </button>
              <button
                type="button"
                onClick={onOpenSettlement}
                className={`${actionButtonBase} border-amber-400/20 bg-amber-500/[0.08] text-amber-300 hover:border-amber-400/35 hover:bg-amber-500/[0.12]`}
              >
                <ShieldCheck className="h-4 w-4" />
                Open Settlement
              </button>
              <button
                type="button"
                onClick={onOpenAudit}
                className={`${actionButtonBase} border-red-400/20 bg-red-500/[0.08] text-red-300 hover:border-red-400/35 hover:bg-red-500/[0.12]`}
              >
                <AlertTriangle className="h-4 w-4" />
                Open Audit Review
              </button>
            </div>
          </div>
        </div>
      </Card>
    </section>
  );
}
function CashDateFilterControls({
  value,
  customDate,
  onChange,
  onCustomDateChange,
}: {
  value: CashDateFilter;
  customDate: string;
  onChange: (value: CashDateFilter) => void;
  onCustomDateChange: (value: string) => void;
}) {
  const filters: CashDateFilter[] = ["Today", "This Week", "This Month", "All"];

  return (
    <div className="flex flex-col gap-2 sm:items-end">
      <div className="flex rounded-lg border border-slate-200/80 bg-white p-0.5 dark:border-white/[0.07] dark:bg-white/[0.03]">
        {filters.map((filter) => {
          const active = value === filter;

          return (
            <button
              key={filter}
              type="button"
              onClick={() => onChange(filter)}
              className={`rounded-md px-2.5 py-1.5 text-[11px] font-bold transition ${
                active
                  ? "bg-violet-500/12 text-violet-700 shadow-sm dark:bg-violet-500/15 dark:text-violet-200"
                  : "text-slate-400 hover:text-slate-700 dark:text-white/30 dark:hover:text-white/60"
              }`}
            >
              {filter}
            </button>
          );
        })}
      </div>

      <input
        type="date"
        value={customDate}
        onChange={(event) => onCustomDateChange(event.target.value)}
        className="h-8 w-full rounded-lg border border-slate-200/80 bg-white px-3 text-[12px] font-bold text-slate-700 outline-none transition focus:border-violet-400 sm:w-[160px] dark:border-white/[0.08] dark:bg-white/[0.03] dark:text-white/70 dark:[color-scheme:dark]"
      />
    </div>
  );
}
function CashMovementHistoryModal({
  type,
  payments,
  manualMovements = [],
  total,
  dateFilter,
  customDate,
  amountGetter,
  onDateFilterChange,
  onCustomDateChange,
  onClose,
}: {
  type: CashMovementModalType;
  payments: PaymentRecord[];
  manualMovements?: CashDrawerMovement[];
  total: number;
  dateFilter: CashDateFilter;
  customDate: string;
  amountGetter: (payment: PaymentRecord) => number;
  onDateFilterChange: (value: CashDateFilter) => void;
  onCustomDateChange: (value: string) => void;
  onClose: () => void;
}) {
  const isCashIn = type === "Cash In";

  return (
    <BodyPortal>
      <div className="fixed inset-0 z-[95] flex items-center justify-center p-4">
        <button
          type="button"
          aria-label="Close"
          onClick={onClose}
          className="absolute inset-0 bg-slate-950/60 backdrop-blur-[2px]"
        />

        <div className="relative flex max-h-[88vh] w-full max-w-4xl flex-col overflow-hidden rounded-2xl border border-slate-200/70 bg-white shadow-2xl dark:border-white/[0.08] dark:bg-[#080c14]">
          <div className="flex flex-col gap-4 border-b border-slate-100 p-5 dark:border-white/[0.07] lg:flex-row lg:items-start lg:justify-between">
            <div>
              <p
                className={`text-[9px] font-black uppercase tracking-[0.2em] ${
                  isCashIn
                    ? "text-emerald-600 dark:text-emerald-400"
                    : "text-red-600 dark:text-red-400"
                }`}
              >
                Cash Movement History
              </p>

              <h2 className="mt-1.5 text-2xl font-black tracking-tight text-slate-900 dark:text-white">
                {type} Records
              </h2>

              <p className="mt-1 text-xs font-medium text-slate-400 dark:text-white/30">
                {payments.length + manualMovements.length} record{payments.length + manualMovements.length === 1 ? "" : "s"} ·{" "}
                {dateFilter} · Total {formatMoney(total)}
              </p>
            </div>

            <div className="flex flex-col gap-3 sm:flex-row sm:items-start">
              <CashDateFilterControls
                value={dateFilter}
                customDate={customDate}
                onChange={onDateFilterChange}
                onCustomDateChange={onCustomDateChange}
              />

              <button
                type="button"
                onClick={onClose}
                className="rounded-xl border border-slate-200 bg-slate-50 p-2.5 text-slate-500 transition hover:bg-slate-100 dark:border-white/10 dark:bg-white/[0.05] dark:text-white/50 dark:hover:bg-white/[0.08]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          </div>

          <div className="flex-1 overflow-y-auto p-5">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <StatTile
                label="Records"
                value={String(payments.length + manualMovements.length)}
              />
              <StatTile
                label={type}
                value={formatMoney(total)}
                danger={!isCashIn && total > 0}
              />
              <StatTile
                label="Filter"
                value={dateFilter === "Custom" && customDate ? customDate : dateFilter}
              />
            </div>

            <div className="mt-4 overflow-hidden rounded-2xl border border-slate-100 bg-slate-50/60 dark:border-white/[0.05] dark:bg-white/[0.02]">
              <div className="hidden grid-cols-[1.1fr_1fr_0.8fr_0.8fr] border-b border-slate-100 px-4 py-3 text-[10px] font-black uppercase tracking-[0.16em] text-slate-400 dark:border-white/[0.05] dark:text-white/25 lg:grid">
                <span>Receipt</span>
                <span>Source</span>
                <span>Time</span>
                <span className="text-right">Amount</span>
              </div>

              <div className="divide-y divide-slate-100 dark:divide-white/[0.04]">
                {manualMovements.map((movement) => (
                  <div
                    key={movement.id}
                    className="grid w-full grid-cols-1 gap-2 px-4 py-3.5 text-left lg:grid-cols-[1.1fr_1fr_0.8fr_0.8fr] lg:items-center"
                  >
                    <div className="min-w-0">
                      <p className="truncate text-sm font-black text-slate-900 dark:text-white">
                        Manual Movement
                      </p>
                      <p className="mt-0.5 truncate text-[11px] font-medium text-slate-400 dark:text-white/25">
                        {movement.counterpartyName || "No counterparty"} · {movement.userName || "Staff"}
                      </p>
                    </div>
                    <div className="min-w-0">
                      <p className="truncate text-sm font-bold text-slate-700 dark:text-white/65">
                        {movement.reason}
                      </p>
                      <p className="mt-0.5 truncate text-[11px] font-medium text-slate-400 dark:text-white/25">
                        {movement.referenceNumber || "No reference"}
                        {movement.note ? ` · ${movement.note}` : ""}
                      </p>
                    </div>
                    <div>
                      <p className="text-sm font-bold text-slate-700 dark:text-white/65">
                        {compactDate(movement.createdAt)}
                      </p>
                      <p className="mt-0.5 text-[11px] text-slate-400 dark:text-white/25">
                        Manual
                      </p>
                    </div>
                    <p
                      className={`text-left text-sm font-black lg:text-right ${
                        isCashIn
                          ? "text-emerald-700 dark:text-emerald-300"
                          : "text-red-700 dark:text-red-300"
                      }`}
                    >
                      {formatMoney(movement.amount)}
                    </p>
                  </div>
                ))}
                {payments.map((payment) => (
                  <button
                    key={payment.id}
                    type="button"
                    className="grid w-full grid-cols-1 gap-2 px-4 py-3.5 text-left transition hover:bg-white dark:hover:bg-white/[0.03] lg:grid-cols-[1.1fr_1fr_0.8fr_0.8fr] lg:items-center"
                  >
                    <div className="min-w-0">
                      <p className="truncate text-sm font-black text-slate-900 dark:text-white">
                        {payment.receiptNumber}
                      </p>
                      <p className="mt-0.5 truncate text-[11px] font-medium text-slate-400 dark:text-white/25">
                        {payment.accountName || "Direct"} · {payment.receivedBy}
                      </p>
                    </div>

                    <div className="min-w-0">
                      <p className="truncate text-sm font-bold text-slate-700 dark:text-white/65">
                        {payment.source === "Ledger Collection"
                          ? "Ledger Collection"
                          : payment.source === "POS Invoice"
                            ? "POS Cash Payment"
                            : payment.source}
                      </p>
                      <p className="mt-0.5 truncate text-[11px] font-medium text-slate-400 dark:text-white/25">
                        {payment.sourceReference}
                      </p>
                    </div>

                    <div>
                      <p className="text-sm font-bold text-slate-700 dark:text-white/65">
                        {compactDate(payment.receivedAt)}
                      </p>
                      <p className="mt-0.5 text-[11px] text-slate-400 dark:text-white/25">
                        {payment.method}
                      </p>
                    </div>

                    <p
                      className={`text-left text-sm font-black lg:text-right ${
                        isCashIn
                          ? "text-emerald-700 dark:text-emerald-300"
                          : "text-red-700 dark:text-red-300"
                      }`}
                    >
                      {formatMoney(amountGetter(payment))}
                    </p>
                  </button>
                ))}

                {payments.length + manualMovements.length === 0 ? (
                  <EmptyState
                    title={`No ${type.toLowerCase()} records`}
                    message="No records found for the selected date filter."
                  />
                ) : null}
              </div>
            </div>
          </div>
        </div>
      </div>
    </BodyPortal>
  );
}
function MiniPaymentPanel({
  title,
  payments,
  manualMovements = [],
  amountGetter,
  onOpen,
}: {
  title: string;
  payments: PaymentRecord[];
  manualMovements?: CashDrawerMovement[];
  amountGetter: (payment: PaymentRecord) => number;
  onOpen?: () => void;
}) {
  const paymentTotal = payments.reduce(
    (sum, payment) => sum + amountGetter(payment),
    0,
  );
  const manualTotal = manualMovements.reduce(
    (sum, movement) => sum + movement.amount,
    0,
  );
  const total = paymentTotal + manualTotal;
  const hasRecords = payments.length > 0 || manualMovements.length > 0;
  return (
    <button
      type="button"
      onClick={onOpen}
      className="group rounded-xl border border-slate-100 bg-slate-50/60 p-4 text-left transition-all duration-200 hover:-translate-y-0.5 hover:border-slate-200 hover:bg-white hover:shadow-lg hover:shadow-slate-200/40 dark:border-white/[0.05] dark:bg-white/[0.02] dark:hover:border-white/[0.09] dark:hover:bg-white/[0.04] dark:hover:shadow-black/20"
    >
      <div className="flex items-center justify-between gap-3">
        <div>
          <p className="font-bold text-slate-900 dark:text-white">{title}</p>
          <p className="mt-1 text-[11px] font-semibold text-slate-400 dark:text-white/25">
            Click to view full history
          </p>
        </div>
        <span className="text-sm font-black text-slate-900 dark:text-white">
          {formatMoney(total)}
        </span>
      </div>
      <div className="mt-3 space-y-2">
        {manualMovements.slice(0, 6).map((movement) => (
          <div
            key={movement.id}
            className="flex items-center justify-between gap-3 rounded-lg bg-white px-3 py-2 text-xs dark:bg-black/20"
          >
            <span className="min-w-0 truncate font-semibold text-slate-600 dark:text-white/60">
              Manual · {movement.reason}
              {movement.counterpartyName ? ` · ${movement.counterpartyName}` : ""}
            </span>
            <span className="shrink-0 font-bold text-slate-900 dark:text-white">
              {formatMoney(movement.amount)}
            </span>
          </div>
        ))}
        {payments
          .slice(0, Math.max(0, 6 - manualMovements.length))
          .map((payment) => (
            <div
              key={payment.id}
              className="flex items-center justify-between gap-3 rounded-lg bg-white px-3 py-2 text-xs dark:bg-black/20"
            >
              <span className="min-w-0 truncate font-semibold text-slate-600 dark:text-white/60">
                {payment.source === "Ledger Collection"
                  ? "Ledger Collection"
                  : payment.source === "POS Invoice"
                    ? "POS Cash Payment"
                    : payment.source}{" "}
                · {payment.receiptNumber}
              </span>
              <span className="shrink-0 font-bold text-slate-900 dark:text-white">
                {formatMoney(amountGetter(payment))}
              </span>
            </div>
          ))}
        {!hasRecords ? (
          <p className="rounded-lg border border-dashed border-slate-200 bg-white/60 px-3 py-4 text-center text-xs font-semibold text-slate-400 dark:border-white/[0.06] dark:bg-white/[0.02] dark:text-white/25">
            No records
          </p>
        ) : null}
      </div>
      {payments.length + manualMovements.length > 6 ? (
        <p className="mt-3 text-center text-[11px] font-bold text-slate-400 transition group-hover:text-slate-600 dark:text-white/25 dark:group-hover:text-white/45">
          +{payments.length + manualMovements.length - 6} more records
        </p>
      ) : null}
    </button>
  );
}
function PaymentDetailDrawer({
  payment,
  onClose,
  onVoid,
  onRefund,
  onReprint,
}: {
  payment: PaymentRecord;
  onClose: () => void;
  onVoid: () => void;
  onRefund: () => void;
  onReprint: () => void;
}) {
  const direction = getPaymentDirection(payment);

      return (
    <div className="flex max-h-[calc(100vh-96px)] w-full flex-col">
      <div className="flex items-start justify-between gap-3 border-b border-slate-100 p-4 dark:border-white/[0.07]">
        <div>
          <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-0.5 text-[10px] font-black uppercase tracking-[0.18em] text-emerald-700 dark:border-emerald-400/20 dark:bg-emerald-500/10 dark:text-emerald-400">
            Payment Detail
          </span>

          <h2 className="mt-2 text-xl font-black tracking-tight text-slate-900 dark:text-white">
            {payment.receiptNumber}
          </h2>

          <p className="mt-1 text-[11px] font-medium text-slate-400 dark:text-white/30">
            {payment.sourceReference} · {compactDate(payment.receivedAt)}
          </p>
        </div>

        <button
          type="button"
          onClick={onClose}
          className="rounded-xl border border-slate-200 bg-slate-50 p-2.5 text-slate-500 transition hover:bg-slate-100 dark:border-white/10 dark:bg-white/[0.05] dark:text-white/50 dark:hover:bg-white/[0.08]"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      <div className="flex-1 space-y-3 p-4">
        <div className="rounded-2xl border border-slate-100 bg-slate-50/70 p-3 dark:border-white/[0.06] dark:bg-white/[0.03]">
          <div className="flex flex-wrap gap-1.5">
            <span
              className={`rounded-full border px-2.5 py-0.5 text-[11px] font-bold ${directionClass(
                direction,
              )}`}
            >
              {direction}
            </span>

            <span
              className={`rounded-full border px-2.5 py-0.5 text-[11px] font-bold ${methodClass(
                payment.method,
              )}`}
            >
              {payment.method}
            </span>

            <span
              className={`rounded-full border px-2.5 py-0.5 text-[11px] font-bold ${statusClass(
                payment.status,
              )}`}
            >
              {payment.status}
            </span>

            <span
              className={`rounded-full border px-2.5 py-0.5 text-[11px] font-bold ${settlementClass(
                payment.settlementStatus,
              )}`}
            >
              {payment.settlementStatus}
            </span>
          </div>

          <h3 className="mt-2 text-base font-black text-slate-900 dark:text-white">
            {payment.accountName || "Direct Payment"}
          </h3>

          <p className="mt-1 text-[11px] font-medium leading-5 text-slate-400 dark:text-white/30">
            {payment.source} · {payment.sourceReference} · Received by{" "}
            {payment.receivedBy}
          </p>
        </div>

        <div className="grid grid-cols-2 gap-2">
          <StatTile label="Amount" value={formatMoney(payment.amount)} />
          <StatTile label="Reference" value={payment.referenceNumber || "—"} />
          <StatTile label="Provider" value={payment.provider || "—"} />
          <StatTile
            label="Bank / Terminal"
            value={payment.bankName || payment.terminalId || "—"}
          />
        </div>

        {payment.parts?.length ? (
          <div className="rounded-2xl border border-slate-100 bg-slate-50/70 p-3 dark:border-white/[0.06] dark:bg-white/[0.03]">
            <p className="text-[10px] font-black uppercase tracking-[0.18em] text-slate-400 dark:text-white/28">
              Mixed Payment Parts
            </p>

            <div className="mt-2 space-y-2">
              {payment.parts.map((part) => (
                <div
                  key={part.id}
                  className="flex items-center justify-between rounded-lg bg-white px-3 py-2 text-sm dark:bg-black/20"
                >
                  <span className="font-semibold text-slate-700 dark:text-white/65">
                    {part.method}
                  </span>
                  <span className="font-bold text-slate-900 dark:text-white">
                    {formatMoney(part.amount)}
                    {part.referenceNumber ? ` · ${part.referenceNumber}` : ""}
                  </span>
                </div>
              ))}
            </div>
          </div>
        ) : null}

        <div className="rounded-2xl border border-amber-200/70 bg-amber-50/60 p-3 dark:border-amber-400/15 dark:bg-amber-500/10">
          <div className="flex items-start gap-3">
            <LockKeyhole className="mt-0.5 h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400" />
            <div>
              <p className="text-sm font-bold text-slate-800 dark:text-white">
                Backend action boundary
              </p>
              <p className="mt-1 text-[11px] font-medium leading-5 text-amber-700 dark:text-amber-300">
                Reprint can print locally, but refund/void must be enabled
                only after backend endpoints and audit persistence are ready.
              </p>
            </div>
          </div>
        </div>

        {payment.method === "Credit" ? (
          <div className="flex items-start gap-3 rounded-2xl border border-amber-200/70 bg-amber-50/60 p-3 dark:border-amber-400/15 dark:bg-amber-500/10">
            <Landmark className="mt-0.5 h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400" />
            <div>
              <p className="text-sm font-bold text-slate-800 dark:text-white">
                Credit rule
              </p>
              <p className="mt-1 text-[11px] font-medium leading-5 text-amber-700 dark:text-amber-300">
                Credit is ledger-only. It is not counted as received cash or
                bank settlement.
              </p>
            </div>
          </div>
        ) : null}

        <div className="grid grid-cols-3 gap-2">
          <Btn variant="secondary" onClick={onReprint}>
            <Printer className="h-4 w-4" />
            Reprint
          </Btn>

          <Btn
            variant="purple"
            disabled={
              payment.method === "Credit" ||
              payment.status === "Voided" ||
              payment.status === "Refunded"
            }
            onClick={onRefund}
          >
            <RefreshCcw className="h-4 w-4" />
            Refund
          </Btn>

          <Btn
            variant="danger"
            disabled={payment.status === "Voided" || payment.status === "Refunded"}
            onClick={onVoid}
          >
            <Trash2 className="h-4 w-4" />
            Void
          </Btn>
        </div>
      </div>
    </div>
  );
}

function ReprintModal({
  request,
  error,
  setRequest,
  onClose,
  onConfirm,
}: {
  request: {
    payment: PaymentRecord;
    reason: string;
  };
  error: string | null;
  setRequest: (request: { payment: PaymentRecord; reason: string } | null) => void;
  onClose: () => void;
  onConfirm: () => void;
}) {
  return (
    <Modal
      title="Reprint Receipt"
      eyebrow={request.payment.receiptNumber}
      onClose={onClose}
      tone="blue"
    >
      <div className="rounded-xl border border-amber-200/70 bg-amber-50/60 p-3.5 text-sm dark:border-amber-400/15 dark:bg-amber-500/10">
        <p className="font-medium leading-5 text-amber-700 dark:text-amber-300">
          This prints a local receipt copy. Backend reprint audit persistence
          should be added before using it as final compliance logging.
        </p>
      </div>

      {error ? (
        <div className="mt-4 flex items-start gap-3 rounded-xl border border-amber-300/80 bg-amber-50 p-3.5 text-sm font-bold text-amber-800 shadow-sm dark:border-amber-400/25 dark:bg-amber-500/10 dark:text-amber-200">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
          <span>{error}</span>
        </div>
      ) : null}
      <div className="mt-4">
        <FieldLabel>Reprint Reason</FieldLabel>
        <textarea
          rows={4}
          value={request.reason}
          onChange={(event) =>
            setRequest({ ...request, reason: event.target.value })
          }
          placeholder="Customer requested copy, printer failed..."
          className="w-full resize-none rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-sm font-medium text-slate-900 outline-none transition placeholder:text-slate-400/70 focus:border-emerald-400 focus:ring-3 focus:ring-emerald-500/10 dark:border-white/10 dark:bg-white/[0.05] dark:text-white dark:placeholder:text-white/25 dark:focus:border-emerald-400/50"
        />
      </div>

      <div className="mt-4">
        <Btn onClick={onConfirm}>
          <Printer className="h-4 w-4" />
          Print Receipt
        </Btn>
      </div>
    </Modal>
  );
}

function BackendPendingModal({
  state,
  onClose,
}: {
  state: BackendPendingModalState;
  onClose: () => void;
}) {
  return (
    <Modal title={state.title} eyebrow="Backend Required" onClose={onClose} tone="purple">
      <div className="rounded-xl border border-violet-200/70 bg-violet-50/60 p-4 text-sm font-semibold leading-6 text-violet-700 dark:border-violet-400/15 dark:bg-violet-500/10 dark:text-violet-300">
        {state.message.split("\n").map((line) => (
          <p key={line || "break"} className={line ? "" : "h-2"}>
            {line}
          </p>
        ))}
      </div>

      <div className="mt-4">
        <Btn variant="secondary" onClick={onClose}>
          Close
        </Btn>
      </div>
    </Modal>
  );
}