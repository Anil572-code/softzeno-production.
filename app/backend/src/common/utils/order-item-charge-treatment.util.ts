import { Prisma } from '@prisma/client';

export type OrderItemChargeTreatmentKind =
  | 'NON_CHARGEABLE'
  | 'COMPLIMENTARY';


export type NcFiscalCertificationCandidateKind =
  | 'PRICE_REDUCTION'
  | 'MARKET_VALUE_SUPPLY';

export type NcFiscalCertificationCandidate = {
  kind: NcFiscalCertificationCandidateKind;
  dispositionCode: string;
  ruleVersion: string;
  certificationStatus: 'CERTIFICATION_REVIEW_REQUIRED';
  reducesFiscalTaxableBasis: boolean;
};

export const NC_FISCAL_CERTIFICATION_RULE_VERSION =
  'BIR1_R5_NP_VAT_CUSTOMER_RELIEF_MARKET_VALUE_GUARD_V1';

export const NC_FISCAL_PRICE_REDUCTION_CANDIDATE =
  'NP_VAT_PRICE_REDUCTION_CERTIFICATION_CANDIDATE';

export const NC_FISCAL_MARKET_VALUE_CANDIDATE =
  'NP_VAT_MARKET_VALUE_CUSTOMER_RELIEF_GUARD';

export const NC_FISCAL_MIXED_CANDIDATE =
  'NP_VAT_MIXED_NC_CERTIFICATION_CANDIDATE';

/**
 * BIR1-R5 protected invariant:
 *
 * NC / Complimentary is an operational customer-relief treatment. It does not
 * itself change the immutable tax classification or taxable-value basis of the
 * supplied item. Genuine commercial price reductions must flow through the
 * governed Discount authority; items that were not actually supplied must flow
 * through cancellation / reversal / correction authorities.
 *
 * This conservative mapping remains a certification candidate for live CBMS.
 */
export function resolveNcFiscalCertificationCandidate(
  _reasonCode: string | null | undefined,
): NcFiscalCertificationCandidate {
  return {
    kind: 'MARKET_VALUE_SUPPLY',
    dispositionCode: NC_FISCAL_MARKET_VALUE_CANDIDATE,
    ruleVersion: NC_FISCAL_CERTIFICATION_RULE_VERSION,
    certificationStatus: 'CERTIFICATION_REVIEW_REQUIRED',
    reducesFiscalTaxableBasis: false,
  };
}

export function summarizeNcFiscalCertificationCandidates(
  candidates: Iterable<NcFiscalCertificationCandidate>,
) {
  const rows = Array.from(candidates);

  return {
    dispositionCode:
      rows.length > 0 ? NC_FISCAL_MARKET_VALUE_CANDIDATE : null,
    ruleVersion:
      rows.length > 0
        ? NC_FISCAL_CERTIFICATION_RULE_VERSION
        : null,
    certificationStatus:
      rows.length > 0
        ? ('CERTIFICATION_REVIEW_REQUIRED' as const)
        : null,
  };
}

export type ActiveOrderItemChargeTreatment = {
  orderItemId: string;
  treatment: OrderItemChargeTreatmentKind;
  reason: string;
  reasonCode: string | null;
  note: string | null;
  customerChargeIntent: string | null;
  inventoryDisposition: string | null;
  fiscalContractVersion: string | null;
  appliedByUserId: string | null;
  appliedAt: Date;
  originalUnitPrice: string | null;
  originalTotalPrice: string | null;
  originalQuantity: number | null;
  treatedQuantity: number | null;
  treatedValue: string | null;
};

type OrderLifecycleRawClient = Pick<
  Prisma.TransactionClient,
  '$queryRaw'
>;

type ChargeTreatmentLifecycleRow = {
  id: string;
  action: string;
  reason: string | null;
  performedByUserId: string | null;
  metadata: Prisma.JsonValue | null;
  createdAt: Date;
};

function asRecord(value: Prisma.JsonValue | null | undefined) {
  if (!value || Array.isArray(value) || typeof value !== 'object') {
    return null;
  }

  return value as Prisma.JsonObject;
}

function cleanText(value: unknown, maxLength = 300) {
  if (value === undefined || value === null) return '';
  return String(value).trim().slice(0, maxLength);
}

function toOptionalNumber(value: unknown) {
  const number = Number(value);

  if (!Number.isFinite(number)) {
    return null;
  }

  return number;
}

function toTreatment(
  value: unknown,
): OrderItemChargeTreatmentKind | null {
  const normalized = cleanText(value, 40).toUpperCase();

  if (
    normalized === 'NON_CHARGEABLE' ||
    normalized === 'COMPLIMENTARY'
  ) {
    return normalized;
  }

  return null;
}

function getMetadataItems(metadata: Prisma.JsonObject) {
  const rawItems = metadata.items;

  if (!Array.isArray(rawItems)) {
    return [];
  }

  return rawItems
    .map((item) => {
      const record = asRecord(item);

      if (!record) return null;

      const orderItemId = cleanText(record.orderItemId, 120);

      if (!orderItemId) return null;

      return {
        orderItemId,
        originalUnitPrice:
          cleanText(record.originalUnitPrice, 60) || null,
        originalTotalPrice:
          cleanText(record.originalTotalPrice, 60) || null,
        originalQuantity: toOptionalNumber(record.originalQuantity),
        treatedQuantity: toOptionalNumber(record.treatedQuantity),
        treatedValue: cleanText(record.treatedValue, 60) || null,
      };
    })
    .filter(
      (
        item,
      ): item is {
        orderItemId: string;
        originalUnitPrice: string | null;
        originalTotalPrice: string | null;
        originalQuantity: number | null;
        treatedQuantity: number | null;
        treatedValue: string | null;
      } => Boolean(item),
    );
}

export async function loadActiveOrderItemChargeTreatments(
  client: OrderLifecycleRawClient,
  businessId: string,
  orderId: string,
) {
  const rows = await client.$queryRaw<ChargeTreatmentLifecycleRow[]>(
    Prisma.sql`
      SELECT
        "id",
        "action",
        "reason",
        "performedByUserId",
        "metadata",
        "createdAt"
      FROM "OrderLifecycleLog"
      WHERE "businessId" = ${businessId}
        AND "orderId" = ${orderId}
        AND "action" IN (
          'ORDER_ITEM_CHARGE_TREATMENT_APPLIED',
          'ORDER_ITEM_CHARGE_TREATMENT_REVOKED',
          'ORDER_ITEM_CHARGE_TREATMENT_REBASED_AFTER_CANCELLATION'
        )
      ORDER BY "createdAt" ASC, "id" ASC
    `,
  );

  const active = new Map<
    string,
    ActiveOrderItemChargeTreatment
  >();

  for (const row of rows) {
    const metadata = asRecord(row.metadata);

    if (!metadata) continue;

    const items = getMetadataItems(metadata);

    if (
      row.action ===
      'ORDER_ITEM_CHARGE_TREATMENT_REBASED_AFTER_CANCELLATION'
    ) {
      for (const item of items) {
        const current = active.get(item.orderItemId);

        if (!current) continue;

        const nextTreatedQuantity = Math.max(
          0,
          Math.floor(Number(item.treatedQuantity ?? 0)),
        );

        if (nextTreatedQuantity <= 0) {
          active.delete(item.orderItemId);
          continue;
        }

        const unitPrice = Number(
          item.originalUnitPrice ??
            current.originalUnitPrice,
        );
        const treatedValue =
          item.treatedValue ??
          (Number.isFinite(unitPrice)
            ? (unitPrice * nextTreatedQuantity).toFixed(2)
            : current.treatedValue);

        active.set(item.orderItemId, {
          ...current,
          treatedQuantity: nextTreatedQuantity,
          treatedValue,
        });
      }

      continue;
    }

    if (
      row.action === 'ORDER_ITEM_CHARGE_TREATMENT_REVOKED'
    ) {
      for (const item of items) {
        active.delete(item.orderItemId);
      }

      continue;
    }

    if (
      row.action !== 'ORDER_ITEM_CHARGE_TREATMENT_APPLIED'
    ) {
      continue;
    }

    const treatment = toTreatment(metadata.treatment);

    if (!treatment) continue;

    const note = cleanText(metadata.note, 300) || null;
    const reasonCode =
      cleanText(metadata.reasonCode, 60).toUpperCase() || null;
    const customerChargeIntent =
      cleanText(metadata.customerChargeIntent, 60).toUpperCase() || null;
    const inventoryDisposition =
      cleanText(metadata.inventoryDisposition, 120).toUpperCase() || null;
    const fiscalContractVersion =
      cleanText(metadata.fiscalContractVersion, 60) || null;

    for (const item of items) {
      active.set(item.orderItemId, {
        orderItemId: item.orderItemId,
        treatment,
        reason: cleanText(row.reason, 220),
        reasonCode,
        note,
        customerChargeIntent,
        inventoryDisposition,
        fiscalContractVersion,
        appliedByUserId: row.performedByUserId,
        appliedAt: row.createdAt,
        originalUnitPrice: item.originalUnitPrice,
        originalTotalPrice: item.originalTotalPrice,
        originalQuantity: item.originalQuantity,
        treatedQuantity:
          item.treatedQuantity ?? item.originalQuantity,
        treatedValue:
          item.treatedValue ??
          (() => {
            const quantity =
              item.treatedQuantity ?? item.originalQuantity;
            const unitPrice = Number(item.originalUnitPrice);

            if (
              quantity === null ||
              !Number.isFinite(quantity) ||
              quantity <= 0 ||
              !Number.isFinite(unitPrice)
            ) {
              return null;
            }

            return (unitPrice * quantity).toFixed(2);
          })(),
      });
    }
  }

  if (active.size > 0) {
    const currentItems = await client.$queryRaw<Array<{ id: string }>>(
      Prisma.sql`
        SELECT "id"
        FROM "OrderItem"
        WHERE "businessId" = ${businessId}
          AND "orderId" = ${orderId}
          AND "status" <> 'CANCELLED'
      `,
    );
    const currentItemIds = new Set(
      currentItems.map((item) => String(item.id)),
    );

    for (const orderItemId of active.keys()) {
      if (!currentItemIds.has(orderItemId)) {
        active.delete(orderItemId);
      }
    }
  }

  return active;
}

export function serializeActiveOrderItemChargeTreatment(
  treatment: ActiveOrderItemChargeTreatment | undefined,
) {
  if (!treatment) {
    return null;
  }

  return {
    treatment: treatment.treatment,
    reason: treatment.reason,
    reasonCode: treatment.reasonCode,
    note: treatment.note,
    customerChargeIntent: treatment.customerChargeIntent,
    inventoryDisposition: treatment.inventoryDisposition,
    fiscalContractVersion: treatment.fiscalContractVersion,
    appliedByUserId: treatment.appliedByUserId,
    appliedAt: treatment.appliedAt,
    originalUnitPrice: treatment.originalUnitPrice,
    originalTotalPrice: treatment.originalTotalPrice,
    originalQuantity: treatment.originalQuantity,
    treatedQuantity: treatment.treatedQuantity,
    treatedValue: treatment.treatedValue,
    fiscalStatus: 'REVIEW_REQUIRED' as const,
  };
}
