import { receiptRefundPosition } from "./receipt-refund-position.util";
import {
  allocateFinancialMinorUnits,
  financialCurrencyToMinorUnits,
  financialMinorUnitsToNumber,
} from "./financial-money-authority.util";

export type CanonicalReportingPaymentPart = {
  method?: unknown;
  amount?: unknown;
  settlementStatus?: unknown;
};

export type CanonicalReportingPayment = {
  id?: unknown;
  status?: unknown;
  source?: unknown;
  method?: unknown;
  amount?: unknown;
  refundedAmount?: unknown;
  settlementStatus?: unknown;
  receivedAt?: unknown;
  parts?: CanonicalReportingPaymentPart[] | null;
};

export type CanonicalReportingGroupedTotal = {
  count: number;
  amount: number;
};

export type CanonicalPaymentReportingSummary = {
  recordCount: number;
  receiptCount: number;
  collectedReceiptCount: number;
  outgoingReceiptCount: number;
  total: number;
  collected: number;
  tendered: number;
  outgoing: number;
  cash: number;
  nonCash: number;
  qr: number;
  card: number;
  credit: number;
  mixed: number;
  cashIn: number;
  cashOut: number;
  netCash: number;
  pendingSettlement: number;
  pendingSettlementCount: number;
  refunded: number;
  refundedCount: number;
  voided: number;
  voidedCount: number;
  failedCount: number;
  excludedCount: number;
  creditTracked: number;
  creditCollected: number;
  supplierPaid: number;
  staffSettled: number;
  refundVoidAmount: number;
  failedOrDisputedCount: number;
  byMethod: Record<string, CanonicalReportingGroupedTotal>;
  bySettlement: Record<string, CanonicalReportingGroupedTotal>;
  bySource: Record<string, CanonicalReportingGroupedTotal>;
};

const ACTIVE_PAYMENT_STATUSES = new Set([
  "completed",
  "partiallysettled",
  "settled",
  "refunded",
]);

const OUTGOING_PAYMENT_SOURCES = new Set([
  "supplierpayment",
  "staffsettlement",
]);

const PENDING_SETTLEMENT_STATUSES = new Set([
  "pending",
  "processing",
  "partiallysettled",
]);

const FAILED_SETTLEMENT_STATUSES = new Set(["failed", "disputed"]);

const COLLECTED_METHODS = new Set(["Cash", "QR", "Card", "DigitalPayment", "BankTransfer", "Cheque"]);

function normalizeToken(value: unknown) {
  return String(value ?? "")
    .trim()
    .toLowerCase()
    .replace(/[\s_-]+/g, "");
}

function canonicalMethod(value: unknown) {
  const token = normalizeToken(value);
  if (token === "cash") return "Cash";
  if (token === "qr") return "QR";
  if (token === "card") return "Card";
  if (token === "digitalpayment") return "DigitalPayment";
  if (token === "banktransfer") return "BankTransfer";
  if (token === "cheque" || token === "check") return "Cheque";
  if (token === "credit") return "Credit";
  if (token === "mixed") return "Mixed";
  return String(value ?? "Unknown").trim() || "Unknown";
}

function canonicalSource(value: unknown) {
  const token = normalizeToken(value);
  if (token === "posinvoice") return "PosInvoice";
  if (token === "ledgercollection") return "LedgerCollection";
  if (token === "supplierpayment") return "SupplierPayment";
  if (token === "staffsettlement") return "StaffSettlement";
  if (token === "manual") return "Manual";
  return String(value ?? "Unknown").trim() || "Unknown";
}

function canonicalSettlement(value: unknown) {
  const token = normalizeToken(value);
  if (token === "notrequired") return "NotRequired";
  if (token === "pending") return "Pending";
  if (token === "processing") return "Processing";
  if (token === "partiallysettled") return "PartiallySettled";
  if (token === "settled") return "Settled";
  if (token === "failed") return "Failed";
  if (token === "disputed") return "Disputed";
  return String(value ?? "Unknown").trim() || "Unknown";
}

function toMinorUnits(value: unknown) {
  try {
    return Math.max(0, financialCurrencyToMinorUnits(value));
  } catch {
    return 0;
  }
}

function fromMinorUnits(value: number) {
  return financialMinorUnitsToNumber(value);
}

function allocateMinorUnits(totalMinor: number, weights: number[]) {
  return allocateFinancialMinorUnits(totalMinor, weights);
}

type PaymentComponent = {
  method: string;
  settlementStatus: string;
  grossMinor: number;
  refundMinor: number;
  netMinor: number;
};

function paymentComponents(payment: CanonicalReportingPayment) {
  const receiptMinor = toMinorUnits(payment.amount);
  const rawParts = Array.isArray(payment.parts) ? payment.parts : [];
  const parts = rawParts
    .map((part) => ({
      method: canonicalMethod(part.method),
      settlementStatus: canonicalSettlement(
        part.settlementStatus ?? payment.settlementStatus,
      ),
      amountMinor: toMinorUnits(part.amount),
    }))
    .filter((part) => part.amountMinor > 0);

  const partsTotalMinor = parts.reduce(
    (sum, part) => sum + part.amountMinor,
    0,
  );
  const grossMinor = receiptMinor > 0 ? receiptMinor : partsTotalMinor;

  let normalizedParts = parts;
  if (normalizedParts.length === 0 && grossMinor > 0) {
    normalizedParts = [
      {
        method: canonicalMethod(payment.method),
        settlementStatus: canonicalSettlement(payment.settlementStatus),
        amountMinor: grossMinor,
      },
    ];
  } else if (partsTotalMinor !== grossMinor && grossMinor > 0) {
    if (partsTotalMinor > grossMinor) {
      const allocated = allocateMinorUnits(
        grossMinor,
        normalizedParts.map((part) => part.amountMinor),
      );
      normalizedParts = normalizedParts.map((part, index) => ({
        ...part,
        amountMinor: allocated[index],
      }));
    } else {
      normalizedParts = [
        ...normalizedParts,
        {
          method: canonicalMethod(payment.method),
          settlementStatus: canonicalSettlement(payment.settlementStatus),
          amountMinor: grossMinor - partsTotalMinor,
        },
      ];
    }
  }

  const status = normalizeToken(payment.status);
  const requestedRefundMinor =
    toMinorUnits(payment.refundedAmount) ||
    (status === "refunded" ? grossMinor : 0);
  const refundMinor = Math.min(grossMinor, requestedRefundMinor);
  const refundAllocations = allocateMinorUnits(
    refundMinor,
    normalizedParts.map((part) => part.amountMinor),
  );

  const components: PaymentComponent[] = normalizedParts.map((part, index) => {
    const componentRefundMinor = Math.min(
      part.amountMinor,
      refundAllocations[index] ?? 0,
    );
    return {
      method: part.method,
      settlementStatus: part.settlementStatus,
      grossMinor: part.amountMinor,
      refundMinor: componentRefundMinor,
      netMinor: Math.max(0, part.amountMinor - componentRefundMinor),
    };
  });

  return { grossMinor, refundMinor, components };
}

function addGroupedMinor(
  target: Map<string, { count: number; amountMinor: number }>,
  key: string,
  amountMinor: number,
  count = 0,
) {
  const current = target.get(key) ?? { count: 0, amountMinor: 0 };
  current.amountMinor += amountMinor;
  current.count += count;
  target.set(key, current);
}

function groupedResult(
  source: Map<string, { count: number; amountMinor: number }>,
) {
  return Object.fromEntries(
    Array.from(source.entries()).map(([key, value]) => [
      key,
      { count: value.count, amount: fromMinorUnits(value.amountMinor) },
    ]),
  );
}

export function canonicalPaymentNetAmount(
  payment: CanonicalReportingPayment,
) {
  const status = normalizeToken(payment.status);
  if (!ACTIVE_PAYMENT_STATUSES.has(status)) return 0;
  const { grossMinor, refundMinor } = paymentComponents(payment);
  return fromMinorUnits(Math.max(0, grossMinor - refundMinor));
}


export function canonicalPaymentCollectedAmount(
  payment: CanonicalReportingPayment,
) {
  return summarizeCanonicalPayments([payment]).total;
}

export function summarizeCanonicalPayments(
  payments: CanonicalReportingPayment[] | null | undefined,
): CanonicalPaymentReportingSummary {
  const rows = payments ?? [];
  let receiptCount = 0;
  let collectedReceiptCount = 0;
  let outgoingReceiptCount = 0;
  let tenderedMinor = 0;
  let collectedMinor = 0;
  let outgoingMinor = 0;
  let cashMinor = 0;
  let qrMinor = 0;
  let cardMinor = 0;
  let creditMinor = 0;
  let mixedMinor = 0;
  let cashInMinor = 0;
  let cashOutMinor = 0;
  let pendingSettlementMinor = 0;
  let pendingSettlementCount = 0;
  let refundedMinor = 0;
  let refundedCount = 0;
  let voidedMinor = 0;
  let voidedCount = 0;
  let failedCount = 0;
  let excludedCount = 0;
  let creditCollectedMinor = 0;
  let supplierPaidMinor = 0;
  let staffSettledMinor = 0;
  let failedOrDisputedCount = 0;

  const byMethod = new Map<string, { count: number; amountMinor: number }>();
  const bySettlement = new Map<string, { count: number; amountMinor: number }>();
  const bySource = new Map<string, { count: number; amountMinor: number }>();

  rows.forEach((payment) => {
    const status = normalizeToken(payment.status);
    const sourceToken = normalizeToken(payment.source);
    const source = canonicalSource(payment.source);
    const outgoingSource = OUTGOING_PAYMENT_SOURCES.has(sourceToken);
    const { grossMinor, refundMinor, components } = paymentComponents(payment);
    const active = ACTIVE_PAYMENT_STATUSES.has(status);
    const netMinor = active
      ? components.reduce((sum, component) => sum + component.netMinor, 0)
      : 0;

    if (status === "voided") {
      voidedMinor += grossMinor;
      voidedCount += 1;
      excludedCount += 1;
      failedOrDisputedCount += 1;
      return;
    }
    if (status === "failed") {
      failedCount += 1;
      excludedCount += 1;
      failedOrDisputedCount += 1;
      return;
    }
    if (status === "pending") {
      excludedCount += 1;
      return;
    }
    if (!active) {
      excludedCount += 1;
      return;
    }

    let reviewRecord = false;
    if (refundMinor > 0) {
      refundedMinor += refundMinor;
      refundedCount += 1;
      reviewRecord = true;
    }

    const settlementReview = components.some((component) =>
      FAILED_SETTLEMENT_STATUSES.has(normalizeToken(component.settlementStatus)),
    );
    if (settlementReview) reviewRecord = true;
    if (reviewRecord) failedOrDisputedCount += 1;

    if (netMinor > 0) {
      if (outgoingSource) {
        outgoingReceiptCount += 1;
        outgoingMinor += netMinor;
      } else {
        receiptCount += 1;
        tenderedMinor += netMinor;
      }
      addGroupedMinor(bySource, source, netMinor, 1);
    }

    let paymentCollectedMinor = 0;
    let paymentHasPendingSettlement = false;
    const countedMethods = new Set<string>();
    const countedSettlements = new Set<string>();

    for (const component of components) {
      const method = component.method;
      const settlement = component.settlementStatus;
      const netComponentMinor = component.netMinor;
      const grossCashMinor =
        component.method === "Cash" ? component.grossMinor : 0;
      const refundCashMinor =
        component.method === "Cash" ? component.refundMinor : 0;

      if (grossCashMinor > 0) {
        if (outgoingSource) cashOutMinor += grossCashMinor;
        else cashInMinor += grossCashMinor;
      }
      if (refundCashMinor > 0) {
        if (outgoingSource) cashInMinor += refundCashMinor;
        else cashOutMinor += refundCashMinor;
      }

      if (netComponentMinor <= 0) continue;

      if (!outgoingSource) {
        addGroupedMinor(
          byMethod,
          method,
          netComponentMinor,
          countedMethods.has(method) ? 0 : 1,
        );
        countedMethods.add(method);

        if (method === "Cash") cashMinor += netComponentMinor;
        else if (method === "QR") qrMinor += netComponentMinor;
        else if (method === "Card") cardMinor += netComponentMinor;
        else if (method === "Credit") creditMinor += netComponentMinor;
        else if (method === "Mixed") mixedMinor += netComponentMinor;

        if (COLLECTED_METHODS.has(method)) {
          paymentCollectedMinor += netComponentMinor;
        }
      }

      addGroupedMinor(
        bySettlement,
        settlement,
        netComponentMinor,
        countedSettlements.has(settlement) ? 0 : 1,
      );
      countedSettlements.add(settlement);

      const settlementToken = normalizeToken(settlement);
      if (
        (method === "QR" || method === "Card" || method === "DigitalPayment" || method === "Cheque") &&
        PENDING_SETTLEMENT_STATUSES.has(settlementToken)
      ) {
        pendingSettlementMinor += netComponentMinor;
        paymentHasPendingSettlement = true;
      }
    }

    if (!outgoingSource && paymentCollectedMinor > 0) {
      collectedMinor += paymentCollectedMinor;
      collectedReceiptCount += 1;
    }
    if (paymentHasPendingSettlement) pendingSettlementCount += 1;

    if (!outgoingSource && source === "LedgerCollection") {
      creditCollectedMinor += paymentCollectedMinor;
    }
    if (source === "SupplierPayment") supplierPaidMinor += netMinor;
    if (source === "StaffSettlement") staffSettledMinor += netMinor;
  });

  return {
    recordCount: rows.length,
    receiptCount,
    collectedReceiptCount,
    outgoingReceiptCount,
    total: fromMinorUnits(collectedMinor),
    collected: fromMinorUnits(collectedMinor),
    tendered: fromMinorUnits(tenderedMinor),
    outgoing: fromMinorUnits(outgoingMinor),
    cash: fromMinorUnits(cashMinor),
    nonCash: fromMinorUnits(
      qrMinor +
        cardMinor +
        (byMethod.get("DigitalPayment")?.amountMinor ?? 0) +
        (byMethod.get("BankTransfer")?.amountMinor ?? 0) +
        (byMethod.get("Cheque")?.amountMinor ?? 0),
    ),
    qr: fromMinorUnits(qrMinor),
    card: fromMinorUnits(cardMinor),
    credit: fromMinorUnits(creditMinor),
    mixed: fromMinorUnits(mixedMinor),
    cashIn: fromMinorUnits(cashInMinor),
    cashOut: fromMinorUnits(cashOutMinor),
    netCash: fromMinorUnits(cashInMinor - cashOutMinor),
    pendingSettlement: fromMinorUnits(pendingSettlementMinor),
    pendingSettlementCount,
    refunded: fromMinorUnits(refundedMinor),
    refundedCount,
    voided: fromMinorUnits(voidedMinor),
    voidedCount,
    failedCount,
    excludedCount,
    creditTracked: fromMinorUnits(creditMinor),
    creditCollected: fromMinorUnits(creditCollectedMinor),
    supplierPaid: fromMinorUnits(supplierPaidMinor),
    staffSettled: fromMinorUnits(staffSettledMinor),
    refundVoidAmount: fromMinorUnits(refundedMinor + voidedMinor),
    failedOrDisputedCount,
    byMethod: groupedResult(byMethod),
    bySettlement: groupedResult(bySettlement),
    bySource: groupedResult(bySource),
  };
}

/** Invoice lifetime view only. Existing period summaries intentionally remain unchanged. */
export function canonicalPaymentLifetimeCollectedAmount(
  payment: CanonicalReportingPayment & Parameters<typeof receiptRefundPosition>[0],
): number {
  const collected = canonicalPaymentCollectedAmount(payment);
  if (!payment.refundTransactions.length) return collected;
  const position = receiptRefundPosition(payment);
  if (position.lifetimeRefundBasis !== "DURABLE_CONFIRMED" || position.lifetimeRefundedAmount === null) {
    throw new Error("PAYMENT_LIFETIME_REFUND_REVIEW_REQUIRED");
  }
  const collectedMinor = financialCurrencyToMinorUnits(collected);
  const refundMinor = financialCurrencyToMinorUnits(position.lifetimeRefundedAmount);
  if (refundMinor > collectedMinor) throw new Error("PAYMENT_LIFETIME_COLLECTED_LIMIT");
  return financialMinorUnitsToNumber(collectedMinor - refundMinor);
}
