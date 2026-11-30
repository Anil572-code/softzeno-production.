import {
  ACCOUNTING_EVENT_SCHEMA_VERSION,
  AccountingEventSourceModule,
} from "../constants/finance-foundation.constants";

export type AccountingCounterpartyKind =
  | "CUSTOMER"
  | "SUPPLIER"
  | "STAFF"
  | "OWNER"
  | "OTHER";

export type AccountingEventMoney = string;

export type AccountingEventComponentV1 = {
  code: string;
  amount: AccountingEventMoney;
  taxTreatment?: string;
  taxRate?: AccountingEventMoney;
  metadata?: Record<string, unknown>;
};

/**
 * Canonical economic-fact envelope consumed by Finance.
 *
 * IMPORTANT:
 * - Producers supply economic facts, not GL account ids.
 * - Producers supply no debit/credit rows.
 * - Finance resolves posting rules and semantic account roles internally.
 * - Money is transported as decimal strings to avoid binary floating-point drift.
 */
export type AccountingEventV1 = {
  schemaVersion: typeof ACCOUNTING_EVENT_SCHEMA_VERSION;
  eventId: string;
  businessId: string;
  idempotencyKey: string;
  eventType: string;
  source: {
    module: AccountingEventSourceModule;
    documentType: string;
    documentId: string;
    documentNumber?: string;
    sourceRevision?: number;
  };
  dates: {
    businessDate: string;
    postingDate: string;
    occurredAt: string;
  };
  currency: string;
  dimensions: {
    outletId?: string;
    propertyRef?: string;
    departmentRef?: string;
    costCenterRef?: string;
    revenueCenterRef?: string;
  };
  counterparty?: {
    kind: AccountingCounterpartyKind;
    sourceEntityId?: string;
    legacyLedgerAccountId?: string;
    nameSnapshot?: string;
    panOrVatSnapshot?: string;
  };
  totals: {
    netAmount?: AccountingEventMoney;
    taxableAmount?: AccountingEventMoney;
    nonTaxableAmount?: AccountingEventMoney;
    inputVatAmount?: AccountingEventMoney;
    outputVatAmount?: AccountingEventMoney;
    grossAmount: AccountingEventMoney;
  };
  components: AccountingEventComponentV1[];
  relationship?: {
    reversesEventId?: string;
    correctsEventId?: string;
  };
  metadataSnapshot: Record<string, unknown>;
};
