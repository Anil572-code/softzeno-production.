import type {
  BackendCashSession,
  BackendPaymentReceipt,
} from "./payments-api";
import type {
  PaymentDirection,
  PaymentMethod,
  PaymentProvider,
  PaymentRecord,
  PaymentSource,
  PaymentStatus,
  SettlementStatus,
} from "./payment-types";
export function roundMoney(value: number | string | null | undefined) {
  const numericValue = toNumber(value);
  return Math.round((numericValue + Number.EPSILON) * 100) / 100;
}
export function formatMoney(value: number | string | null | undefined) {
  const numericValue = toNumber(value);
  return `Rs. ${numericValue.toLocaleString("en-IN", {
    maximumFractionDigits: 2,
  })}`;
}
export function toNumber(value: string | number | null | undefined, fallback = 0) {
  const parsed = typeof value === "number" ? value : Number(value ?? fallback);
  if (Number.isNaN(parsed)) return fallback;
  return parsed;
}
export function toPositiveNumber(
  value: string | number | null | undefined,
  fallback = 0,
) {
  return Math.max(toNumber(value, fallback), 0);
}
export function asString(value: unknown) {
  return String(value ?? "");
}
export function normalizeBackendSettlementStatus(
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
export function normalizeBackendSource(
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
export function normalizeBackendStatus(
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
export function normalizeBackendMethod(
  method: BackendPaymentReceipt["method"],
): PaymentMethod {
  const value = asString(method);
  const allowed: PaymentMethod[] = ["Cash", "QR", "Card", "Credit", "Mixed"];
  return allowed.includes(value as PaymentMethod)
    ? (value as PaymentMethod)
    : "Cash";
}
export function normalizeBackendProvider(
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
export function isPaymentPartMethod(
  method: BackendPaymentReceipt["method"],
): method is "Cash" | "QR" | "Card" {
  const value = asString(method);
  return value === "Cash" || value === "QR" || value === "Card";
}
export function mapBackendPaymentToPaymentRecord(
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
export function isPositivePayment(payment: PaymentRecord) {
  return (
    payment.status !== "Voided" &&
    payment.status !== "Refunded" &&
    payment.status !== "Failed"
  );
}
export function getCashComponent(payment: PaymentRecord) {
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
export function getQrComponent(payment: PaymentRecord) {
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
export function getCardComponent(payment: PaymentRecord) {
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
export function getPaymentDirection(payment: PaymentRecord): PaymentDirection {
  if (payment.status === "Voided" || payment.status === "Failed") {
    return "No Cash Impact";
  }
  if (payment.status === "Refunded") return "Cash Out";
  if (payment.method === "Credit") return "No Cash Impact";
  if (payment.source === "Supplier Payment") return "Cash Out";
  if (payment.source === "Staff Settlement") return "Cash Out";
  return "Cash In";
}
export function getCashInAmount(payment: PaymentRecord) {
  if (!isPositivePayment(payment)) return 0;
  if (getPaymentDirection(payment) !== "Cash In") return 0;
  return getCashComponent(payment);
}
export function getCashOutAmount(payment: PaymentRecord) {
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
export function getQrInAmount(payment: PaymentRecord) {
  if (!isPositivePayment(payment)) return 0;
  if (getPaymentDirection(payment) !== "Cash In") return 0;
  return getQrComponent(payment);
}
export function getCardInAmount(payment: PaymentRecord) {
  if (!isPositivePayment(payment)) return 0;
  if (getPaymentDirection(payment) !== "Cash In") return 0;
  return getCardComponent(payment);
}
export function isSettlementCandidate(payment: PaymentRecord) {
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
export function getSettlementEligibleAmount(
  payment: PaymentRecord,
  method: "QR" | "Card",
) {
  if (!isSettlementCandidate(payment)) return 0;
  if (method === "QR") return getQrComponent(payment);
  return getCardComponent(payment);
}
export function startOfDay(date: Date) {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate());
}
export function matchesCashDateFilter(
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
export function compactDate(value: string) {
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
export function unwrapBackendPaymentRows(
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
export function unwrapBackendCashSessionPayload(response: unknown): {
  session: BackendCashSession | null;
  payments: BackendPaymentReceipt[];
} {
  if (response && typeof response === "object" && !Array.isArray(response)) {
    const record = response as {
      session?: unknown;
      currentSession?: unknown;
      cashSession?: unknown;
      payments?: unknown;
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
    };
  }
  return {
    session: null,
    payments: unwrapBackendPaymentRows(response),
  };
}
export function unwrapBackendCashSessionRows(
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
