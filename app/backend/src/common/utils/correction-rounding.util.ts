import { BadRequestException } from '@nestjs/common';
import { Prisma } from '@prisma/client';

export type CorrectionMoneySnapshot = {
  totalPrice?: Prisma.Decimal | number | string | null;
  taxableAmount?: Prisma.Decimal | number | string | null;
  nonTaxableAmount?: Prisma.Decimal | number | string | null;
  vatAmount?: Prisma.Decimal | number | string | null;
};

export type CorrectionLineAllocation = {
  totalPrice: Prisma.Decimal;
  taxableAmount: Prisma.Decimal;
  nonTaxableAmount: Prisma.Decimal;
  vatAmount: Prisma.Decimal;
  discountAmount: Prisma.Decimal;
  grandTotal: Prisma.Decimal;
};

function failCorrectionIntegrity(message: string): never {
  throw new BadRequestException({
    code: 'CORRECTION_MONETARY_INTEGRITY_FAILED',
    message,
  });
}

export function correctionMoneyToPaisa(
  value: Prisma.Decimal | number | string | null | undefined,
  label = 'Correction amount',
): bigint {
  let decimal: Prisma.Decimal;
  try {
    decimal = new Prisma.Decimal(value ?? 0);
  } catch {
    return failCorrectionIntegrity(`${label} is not a valid monetary amount.`);
  }
  if (!decimal.isFinite() || decimal.lt(0)) {
    return failCorrectionIntegrity(`${label} must be a finite non-negative amount.`);
  }
  const fixed = decimal
    .toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP)
    .toFixed(2);
  const [whole, fraction = '00'] = fixed.split('.');
  return BigInt(whole) * 100n + BigInt(fraction.padEnd(2, '0').slice(0, 2));
}

export function correctionPaisaToDecimal(value: bigint): Prisma.Decimal {
  if (value < 0n) {
    return failCorrectionIntegrity('Correction paisa cannot be negative.');
  }
  const whole = value / 100n;
  const fraction = (value % 100n).toString().padStart(2, '0');
  return new Prisma.Decimal(`${whole.toString()}.${fraction}`);
}

export function correctionLineGrandPaisa(
  snapshot: Pick<
    CorrectionMoneySnapshot,
    'taxableAmount' | 'nonTaxableAmount' | 'vatAmount'
  >,
): bigint {
  return (
    correctionMoneyToPaisa(snapshot.taxableAmount, 'Correction taxable amount') +
    correctionMoneyToPaisa(
      snapshot.nonTaxableAmount,
      'Correction non-taxable amount',
    ) +
    correctionMoneyToPaisa(snapshot.vatAmount, 'Correction VAT amount')
  );
}

function allocateByQuantity(input: {
  remainingPaisa: bigint;
  remainingQuantity: number;
  requestedQuantity: number;
}) {
  if (input.requestedQuantity === input.remainingQuantity) {
    return input.remainingPaisa;
  }
  return (
    input.remainingPaisa * BigInt(input.requestedQuantity)
  ) / BigInt(input.remainingQuantity);
}

function allocateByWeights(totalPaisa: bigint, weights: bigint[]) {
  if (totalPaisa < 0n || weights.some((weight) => weight < 0n)) {
    return failCorrectionIntegrity(
      'Correction allocation received a negative monetary component.',
    );
  }
  const weightTotal = weights.reduce((sum, weight) => sum + weight, 0n);
  if (totalPaisa === 0n) {
    return weights.map(() => 0n);
  }
  if (weightTotal < totalPaisa || weightTotal === 0n) {
    return failCorrectionIntegrity(
      'Correction allocation components do not cover the requested monetary total.',
    );
  }

  const allocated = weights.map((weight) =>
    (totalPaisa * weight) / weightTotal,
  );
  let unallocated =
    totalPaisa - allocated.reduce((sum, value) => sum + value, 0n);
  const ranking = weights
    .map((weight, index) => ({
      index,
      remainder: (totalPaisa * weight) % weightTotal,
    }))
    .sort((first, second) => {
      if (first.remainder === second.remainder) {
        return first.index - second.index;
      }
      return first.remainder > second.remainder ? -1 : 1;
    });

  for (const entry of ranking) {
    if (unallocated <= 0n) break;
    if (allocated[entry.index] < weights[entry.index]) {
      allocated[entry.index] += 1n;
      unallocated -= 1n;
    }
  }
  if (unallocated !== 0n) {
    return failCorrectionIntegrity(
      'Correction allocation could not distribute the final paisa safely.',
    );
  }
  return allocated;
}

export function allocateRemainingCorrectionLine(input: {
  sourceQuantity: number;
  previouslyCorrectedQuantity: number;
  requestedQuantity: number;
  source: CorrectionMoneySnapshot;
  previous: CorrectionMoneySnapshot;
  vatIncluded: boolean;
  itemLabel: string;
}): CorrectionLineAllocation {
  const {
    sourceQuantity,
    previouslyCorrectedQuantity,
    requestedQuantity,
    source,
    previous,
    vatIncluded,
    itemLabel,
  } = input;

  if (!Number.isInteger(sourceQuantity) || sourceQuantity <= 0) {
    return failCorrectionIntegrity(
      `Source invoice quantity for "${itemLabel}" is invalid.`,
    );
  }
  if (
    !Number.isInteger(previouslyCorrectedQuantity) ||
    previouslyCorrectedQuantity < 0
  ) {
    return failCorrectionIntegrity(
      `Previously corrected quantity for "${itemLabel}" is invalid.`,
    );
  }
  if (!Number.isInteger(requestedQuantity) || requestedQuantity <= 0) {
    return failCorrectionIntegrity(
      `Requested correction quantity for "${itemLabel}" must be a positive whole number.`,
    );
  }

  const remainingQuantity = sourceQuantity - previouslyCorrectedQuantity;
  if (remainingQuantity <= 0 || requestedQuantity > remainingQuantity) {
    return failCorrectionIntegrity(
      `Requested correction quantity for "${itemLabel}" exceeds the remaining invoice quantity of ${Math.max(remainingQuantity, 0)}.`,
    );
  }

  const sourcePaisa = {
    totalPrice: correctionMoneyToPaisa(
      source.totalPrice,
      `Source line subtotal for "${itemLabel}"`,
    ),
    taxableAmount: correctionMoneyToPaisa(
      source.taxableAmount,
      `Source taxable amount for "${itemLabel}"`,
    ),
    nonTaxableAmount: correctionMoneyToPaisa(
      source.nonTaxableAmount,
      `Source non-taxable amount for "${itemLabel}"`,
    ),
    vatAmount: correctionMoneyToPaisa(
      source.vatAmount,
      `Source VAT amount for "${itemLabel}"`,
    ),
  };
  const previousPaisa = {
    totalPrice: correctionMoneyToPaisa(
      previous.totalPrice,
      `Previously corrected line subtotal for "${itemLabel}"`,
    ),
    taxableAmount: correctionMoneyToPaisa(
      previous.taxableAmount,
      `Previously corrected taxable amount for "${itemLabel}"`,
    ),
    nonTaxableAmount: correctionMoneyToPaisa(
      previous.nonTaxableAmount,
      `Previously corrected non-taxable amount for "${itemLabel}"`,
    ),
    vatAmount: correctionMoneyToPaisa(
      previous.vatAmount,
      `Previously corrected VAT amount for "${itemLabel}"`,
    ),
  };

  for (const key of Object.keys(sourcePaisa) as Array<keyof typeof sourcePaisa>) {
    if (previousPaisa[key] > sourcePaisa[key]) {
      return failCorrectionIntegrity(
        `${key} already allocated by earlier corrections for "${itemLabel}" exceeds the source invoice amount.`,
      );
    }
  }

  const remaining = {
    totalPrice: sourcePaisa.totalPrice - previousPaisa.totalPrice,
    taxableAmount: sourcePaisa.taxableAmount - previousPaisa.taxableAmount,
    nonTaxableAmount:
      sourcePaisa.nonTaxableAmount - previousPaisa.nonTaxableAmount,
    vatAmount: sourcePaisa.vatAmount - previousPaisa.vatAmount,
  };

  const totalPricePaisa = allocateByQuantity({
    remainingPaisa: remaining.totalPrice,
    remainingQuantity,
    requestedQuantity,
  });

  let taxableAmountPaisa: bigint;
  let nonTaxableAmountPaisa: bigint;
  let vatAmountPaisa: bigint;
  let grandTotalPaisa: bigint;
  let discountAmountPaisa: bigint;

  if (vatIncluded) {
    const remainingGrandPaisa =
      remaining.taxableAmount +
      remaining.nonTaxableAmount +
      remaining.vatAmount;
    grandTotalPaisa = allocateByQuantity({
      remainingPaisa: remainingGrandPaisa,
      remainingQuantity,
      requestedQuantity,
    });
    [taxableAmountPaisa, nonTaxableAmountPaisa, vatAmountPaisa] =
      allocateByWeights(grandTotalPaisa, [
        remaining.taxableAmount,
        remaining.nonTaxableAmount,
        remaining.vatAmount,
      ]);
    if (grandTotalPaisa > totalPricePaisa) {
      return failCorrectionIntegrity(
        `Allocated VAT-inclusive total for "${itemLabel}" exceeds its line subtotal.`,
      );
    }
    discountAmountPaisa = totalPricePaisa - grandTotalPaisa;
  } else {
    const remainingPreTaxPaisa =
      remaining.taxableAmount + remaining.nonTaxableAmount;
    const preTaxPaisa = allocateByQuantity({
      remainingPaisa: remainingPreTaxPaisa,
      remainingQuantity,
      requestedQuantity,
    });
    [taxableAmountPaisa, nonTaxableAmountPaisa] = allocateByWeights(
      preTaxPaisa,
      [remaining.taxableAmount, remaining.nonTaxableAmount],
    );
    vatAmountPaisa = allocateByQuantity({
      remainingPaisa: remaining.vatAmount,
      remainingQuantity,
      requestedQuantity,
    });
    grandTotalPaisa = preTaxPaisa + vatAmountPaisa;
    if (preTaxPaisa > totalPricePaisa) {
      return failCorrectionIntegrity(
        `Allocated pre-tax total for "${itemLabel}" exceeds its line subtotal.`,
      );
    }
    discountAmountPaisa = totalPricePaisa - preTaxPaisa;
  }

  return {
    totalPrice: correctionPaisaToDecimal(totalPricePaisa),
    taxableAmount: correctionPaisaToDecimal(taxableAmountPaisa),
    nonTaxableAmount: correctionPaisaToDecimal(nonTaxableAmountPaisa),
    vatAmount: correctionPaisaToDecimal(vatAmountPaisa),
    discountAmount: correctionPaisaToDecimal(discountAmountPaisa),
    grandTotal: correctionPaisaToDecimal(grandTotalPaisa),
  };
}
