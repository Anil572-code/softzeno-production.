import { Prisma } from "@prisma/client";

export const FINANCIAL_CURRENCY_SCALE = 2 as const;
export const FINANCIAL_CURRENCY_ROUNDING = Prisma.Decimal.ROUND_HALF_UP;

export class FinancialMoneyAuthorityError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "FinancialMoneyAuthorityError";
  }
}

function normalizeCurrencyInput(value: unknown) {
  if (value === null || value === undefined || value === "") return "0";
  if (typeof value === "bigint") return value.toString();
  if (Prisma.Decimal.isDecimal(value)) return value;
  if (typeof value === "number" && !Number.isFinite(value)) {
    throw new FinancialMoneyAuthorityError(
      "Currency amount must be a finite number.",
    );
  }
  return value as Prisma.Decimal.Value;
}

export function financialCurrencyDecimal(value: unknown): Prisma.Decimal {
  try {
    const decimal = new Prisma.Decimal(normalizeCurrencyInput(value));
    if (!decimal.isFinite()) {
      throw new FinancialMoneyAuthorityError("Currency amount must be finite.");
    }
    return decimal;
  } catch (error) {
    if (error instanceof FinancialMoneyAuthorityError) throw error;
    throw new FinancialMoneyAuthorityError(
      "Currency amount is not a valid decimal value.",
    );
  }
}

export function roundFinancialCurrency(value: unknown): Prisma.Decimal {
  return financialCurrencyDecimal(value).toDecimalPlaces(
    FINANCIAL_CURRENCY_SCALE,
    FINANCIAL_CURRENCY_ROUNDING,
  );
}

export function financialCurrencyNumber(value: unknown): number {
  return Number(roundFinancialCurrency(value).toFixed(FINANCIAL_CURRENCY_SCALE));
}

export function financialCurrencyToPaisa(value: unknown): bigint {
  const fixed = roundFinancialCurrency(value).toFixed(FINANCIAL_CURRENCY_SCALE);
  const negative = fixed.startsWith("-");
  const unsigned = negative ? fixed.slice(1) : fixed;
  const [whole, fraction = "00"] = unsigned.split(".");
  const paisa =
    BigInt(whole || "0") * 100n +
    BigInt(fraction.padEnd(2, "0").slice(0, 2));
  return negative ? -paisa : paisa;
}

export function financialPaisaToDecimal(value: bigint): Prisma.Decimal {
  const negative = value < 0n;
  const absolute = negative ? -value : value;
  const whole = absolute / 100n;
  const fraction = (absolute % 100n).toString().padStart(2, "0");
  return new Prisma.Decimal(
    `${negative ? "-" : ""}${whole.toString()}.${fraction}`,
  );
}

export function financialCurrencyToMinorUnits(value: unknown): number {
  const paisa = financialCurrencyToPaisa(value);
  const maximum = BigInt(Number.MAX_SAFE_INTEGER);
  if (paisa > maximum || paisa < -maximum) {
    throw new FinancialMoneyAuthorityError(
      "Currency amount exceeds the supported safe minor-unit range.",
    );
  }
  return Number(paisa);
}

export function financialMinorUnitsToNumber(value: number): number {
  if (!Number.isSafeInteger(value)) {
    throw new FinancialMoneyAuthorityError(
      "Currency minor-unit value must be a safe integer.",
    );
  }
  return Number(
    financialPaisaToDecimal(BigInt(value)).toFixed(FINANCIAL_CURRENCY_SCALE),
  );
}

export function allocateFinancialMinorUnits(
  totalMinor: number,
  weights: number[],
): number[] {
  if (!Number.isSafeInteger(totalMinor) || totalMinor < 0) {
    throw new FinancialMoneyAuthorityError(
      "Allocation total must be a non-negative safe minor-unit integer.",
    );
  }

  const safeWeights = weights.map((weight) => {
    if (!Number.isSafeInteger(weight) || weight < 0) {
      throw new FinancialMoneyAuthorityError(
        "Allocation weights must be non-negative safe minor-unit integers.",
      );
    }
    return weight;
  });

  if (safeWeights.length === 0) return [];

  const total = BigInt(totalMinor);
  const weightValues = safeWeights.map((weight) => BigInt(weight));
  const weightTotal = weightValues.reduce((sum, weight) => sum + weight, 0n);

  if (total === 0n || weightTotal === 0n) {
    return safeWeights.map(() => 0);
  }

  const allocated = weightValues.map((weight) => (total * weight) / weightTotal);
  let remaining =
    total - allocated.reduce((sum, value) => sum + value, 0n);

  const ranking = weightValues
    .map((weight, index) => ({
      index,
      remainder: (total * weight) % weightTotal,
    }))
    .sort((first, second) => {
      if (first.remainder === second.remainder) return first.index - second.index;
      return first.remainder > second.remainder ? -1 : 1;
    });

  for (const entry of ranking) {
    if (remaining <= 0n) break;
    allocated[entry.index] += 1n;
    remaining -= 1n;
  }

  if (remaining !== 0n) {
    throw new FinancialMoneyAuthorityError(
      "Currency allocation could not reconcile to the requested total.",
    );
  }

  return allocated.map((value) => Number(value));
}
