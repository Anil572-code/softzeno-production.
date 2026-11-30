import {
  financialCurrencyToMinorUnits,
  financialMinorUnitsToNumber,
} from "./financial-money-authority.util";

export type CanonicalCashPaymentPart = {
  method?: unknown;
  amount?: unknown;
};

export type CanonicalCashPayment = {
  status?: unknown;
  source?: unknown;
  method?: unknown;
  amount?: unknown;
  refundedAmount?: unknown;
  parts?: CanonicalCashPaymentPart[] | null;
};

export type CanonicalCashMovement = {
  direction?: unknown;
  amount?: unknown;
  note?: unknown;
};

export type CanonicalCashAuthorityInput = {
  openingCash?: unknown;
  payments?: CanonicalCashPayment[] | null;
  movements?: CanonicalCashMovement[] | null;
};

export type CanonicalCashAuthorityTotals = {
  openingCash: number;
  paymentCashIn: number;
  paymentCashOut: number;
  refundCashIn: number;
  refundCashOut: number;
  movementCashIn: number;
  movementCashOut: number;
  cashIn: number;
  cashOut: number;
  expectedCash: number;
};

const ACTIVE_PAYMENT_STATUSES = new Set([
  "completed",
  "partiallysettled",
  "settled",
]);

const CASH_OUT_PAYMENT_SOURCES = new Set([
  "supplierpayment",
  "staffsettlement",
]);

function normalizeToken(value: unknown) {
  return String(value ?? "")
    .trim()
    .toLowerCase()
    .replace(/[\s_-]+/g, "");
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

function cashPartMinorUnits(payment: CanonicalCashPayment) {
  const parts = Array.isArray(payment.parts) ? payment.parts : [];
  if (parts.length > 0) {
    return parts
      .filter((part) => normalizeToken(part.method) === "cash")
      .reduce((sum, part) => sum + toMinorUnits(part.amount), 0);
  }
  return normalizeToken(payment.method) === "cash"
    ? toMinorUnits(payment.amount)
    : 0;
}

function isOpeningMovement(note: unknown) {
  const normalized = String(note ?? "").trim().toLowerCase();
  return (
    normalized === "opening cash" ||
    normalized === "resume opening cash" ||
    normalized.startsWith("opening cash |") ||
    normalized.startsWith("resume opening cash |")
  );
}

export function calculateCanonicalCashTotals(
  input: CanonicalCashAuthorityInput,
): CanonicalCashAuthorityTotals {
  const openingCashMinor = toMinorUnits(input.openingCash);
  let paymentCashInMinor = 0;
  let paymentCashOutMinor = 0;
  let refundCashInMinor = 0;
  let refundCashOutMinor = 0;
  let movementCashInMinor = 0;
  let movementCashOutMinor = 0;

  for (const payment of input.payments ?? []) {
    const status = normalizeToken(payment.status);
    const source = normalizeToken(payment.source);
    const originalCashMinor = cashPartMinorUnits(payment);
    if (originalCashMinor <= 0) continue;

    const isCashOutSource = CASH_OUT_PAYMENT_SOURCES.has(source);
    if (ACTIVE_PAYMENT_STATUSES.has(status)) {
      if (isCashOutSource) {
        paymentCashOutMinor += originalCashMinor;
      } else {
        paymentCashInMinor += originalCashMinor;
      }
      continue;
    }

    if (status === "refunded") {
      if (isCashOutSource) {
        paymentCashOutMinor += originalCashMinor;
      } else {
        paymentCashInMinor += originalCashMinor;
      }

      const requestedRefundMinor = toMinorUnits(
        payment.refundedAmount ?? payment.amount,
      );
      const cashRefundMinor = Math.min(
        requestedRefundMinor,
        originalCashMinor,
      );
      if (isCashOutSource) {
        refundCashInMinor += cashRefundMinor;
      } else {
        refundCashOutMinor += cashRefundMinor;
      }
    }
  }

  for (const movement of input.movements ?? []) {
    if (isOpeningMovement(movement.note)) continue;
    const amountMinor = toMinorUnits(movement.amount);
    if (amountMinor <= 0) continue;
    const direction = normalizeToken(movement.direction);
    if (direction === "cashin") {
      movementCashInMinor += amountMinor;
    } else if (direction === "cashout") {
      movementCashOutMinor += amountMinor;
    }
  }

  const cashInMinor =
    paymentCashInMinor + refundCashInMinor + movementCashInMinor;
  const cashOutMinor =
    paymentCashOutMinor + refundCashOutMinor + movementCashOutMinor;
  const expectedCashMinor = openingCashMinor + cashInMinor - cashOutMinor;

  return {
    openingCash: fromMinorUnits(openingCashMinor),
    paymentCashIn: fromMinorUnits(paymentCashInMinor),
    paymentCashOut: fromMinorUnits(paymentCashOutMinor),
    refundCashIn: fromMinorUnits(refundCashInMinor),
    refundCashOut: fromMinorUnits(refundCashOutMinor),
    movementCashIn: fromMinorUnits(movementCashInMinor),
    movementCashOut: fromMinorUnits(movementCashOutMinor),
    cashIn: fromMinorUnits(cashInMinor),
    cashOut: fromMinorUnits(cashOutMinor),
    expectedCash: fromMinorUnits(expectedCashMinor),
  };
}
