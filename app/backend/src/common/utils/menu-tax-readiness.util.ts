import {
  Prisma,
  TaxClassificationSource,
  TaxTreatment,
} from '@prisma/client';

export type MenuItemTaxReadinessInput = {
  taxTreatment: TaxTreatment | null;
  taxRate: Prisma.Decimal | number | string | null;
  taxClassificationSource: TaxClassificationSource | null;
  taxClassificationVersion: number | null;
  taxClassificationEffectiveFrom: Date | string | null;
};

export type MenuItemTaxReadiness = {
  ready: boolean;
  code: string | null;
};

function decimalRate(
  value: Prisma.Decimal | number | string | null,
): Prisma.Decimal | null {
  if (value === null || value === undefined) return null;
  try {
    return new Prisma.Decimal(value).toDecimalPlaces(6);
  } catch {
    return null;
  }
}

export function getMenuItemTaxReadiness(
  item: MenuItemTaxReadinessInput,
): MenuItemTaxReadiness {
  const treatment = item.taxTreatment ?? null;

  if (!treatment) {
    return {
      ready: false,
      code: 'TAX_TREATMENT_REQUIRED',
    };
  }

  if (
    !item.taxClassificationSource ||
    !item.taxClassificationEffectiveFrom ||
    !Number.isInteger(item.taxClassificationVersion) ||
    Number(item.taxClassificationVersion) < 1
  ) {
    return {
      ready: false,
      code: 'TAX_CLASSIFICATION_METADATA_INCOMPLETE',
    };
  }

  const rate = decimalRate(item.taxRate);

  if (treatment === TaxTreatment.TAXABLE) {
    if (rate === null || !rate.greaterThan(0) || rate.greaterThan(1)) {
      return {
        ready: false,
        code: 'TAXABLE_RATE_INVALID',
      };
    }
  } else if (treatment === TaxTreatment.ZERO_RATED) {
    if (rate === null || !rate.equals(0)) {
      return {
        ready: false,
        code: 'ZERO_RATE_INVALID',
      };
    }
  } else if (
    treatment === TaxTreatment.NON_TAXABLE ||
    treatment === TaxTreatment.EXEMPT
  ) {
    if (rate !== null && !rate.equals(0)) {
      return {
        ready: false,
        code: 'NON_TAXABLE_RATE_INVALID',
      };
    }
  }

  return {
    ready: true,
    code: null,
  };
}

export function isMenuItemTaxReadyForPOS(
  item: MenuItemTaxReadinessInput,
) {
  return getMenuItemTaxReadiness(item).ready;
}

export function buildMenuItemPosTaxReadyWhere(): Prisma.MenuItemWhereInput {
  return {
    taxClassificationSource: { not: null },
    taxClassificationVersion: { gte: 1 },
    taxClassificationEffectiveFrom: { not: null },
    OR: [
      {
        taxTreatment: TaxTreatment.TAXABLE,
        taxRate: {
          gt: 0,
          lte: 1,
        },
      },
      {
        taxTreatment: TaxTreatment.ZERO_RATED,
        taxRate: 0,
      },
      {
        taxTreatment: {
          in: [
            TaxTreatment.NON_TAXABLE,
            TaxTreatment.EXEMPT,
          ],
        },
        OR: [
          { taxRate: null },
          { taxRate: 0 },
        ],
      },
    ],
  };
}
