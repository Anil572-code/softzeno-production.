BEGIN;

ALTER TABLE "LedgerEntry"
  ADD COLUMN "outletId" TEXT,
  ADD COLUMN "outletBalanceAfter" DECIMAL(65,30);

ALTER TABLE "LedgerEntryAllocation"
  ADD COLUMN "outletId" TEXT;

ALTER TABLE "PartyLedgerAuditEvent"
  ADD COLUMN "outletId" TEXT;

UPDATE "LedgerEntry" e
SET "outletId" = bd."outletId"
FROM "BusinessDay" bd
WHERE e."outletId" IS NULL
  AND e."businessDayId" = bd."id"
  AND e."businessId" = bd."businessId"
  AND bd."outletId" IS NOT NULL;

UPDATE "LedgerEntry" e
SET "outletId" = pr."outletId"
FROM "PaymentReceipt" pr
WHERE e."outletId" IS NULL
  AND e."paymentReceiptId" = pr."id"
  AND e."businessId" = pr."businessId"
  AND pr."outletId" IS NOT NULL;

UPDATE "LedgerEntry" e
SET "outletId" = bd."outletId"
FROM "TaxInvoice" ti
JOIN "BusinessDay" bd ON bd."id" = ti."businessDayId"
WHERE e."outletId" IS NULL
  AND e."taxInvoiceId" = ti."id"
  AND e."businessId" = ti."businessId"
  AND bd."outletId" IS NOT NULL;

UPDATE "LedgerEntry" e
SET "outletId" = bd."outletId"
FROM "Order" o
JOIN "BusinessDay" bd ON bd."id" = o."businessDayId"
WHERE e."outletId" IS NULL
  AND e."orderId" = o."id"
  AND e."businessId" = o."businessId"
  AND bd."outletId" IS NOT NULL;

UPDATE "LedgerEntry" e
SET "outletId" = sb."outletId"
FROM "ProcurementSupplierBill" sb
WHERE e."outletId" IS NULL
  AND e."sourceType" = 'SupplierBill'::"LedgerSourceType"
  AND e."sourceId" = sb."id"
  AND e."businessId" = sb."businessId"
  AND sb."outletId" IS NOT NULL;

UPDATE "LedgerEntry" e
SET "outletId" = sr."outletId"
FROM "ProcurementSupplierReturn" sr
WHERE e."outletId" IS NULL
  AND e."sourceType" = 'CreditNote'::"LedgerSourceType"
  AND e."sourceId" = sr."id"
  AND e."businessId" = sr."businessId"
  AND sr."outletId" IS NOT NULL;

UPDATE "LedgerEntry" e
SET "outletId" = bd."outletId"
FROM "CreditNote" cn
JOIN "BusinessDay" bd ON bd."id" = cn."businessDayId"
WHERE e."outletId" IS NULL
  AND e."sourceType" = 'CreditNote'::"LedgerSourceType"
  AND e."sourceId" = cn."id"
  AND e."businessId" = cn."businessId"
  AND bd."outletId" IS NOT NULL;

UPDATE "LedgerEntry" e
SET "outletId" = bd."outletId"
FROM "SalesReturn" sr
JOIN "BusinessDay" bd ON bd."id" = sr."businessDayId"
WHERE e."outletId" IS NULL
  AND e."sourceType" = 'SalesReturn'::"LedgerSourceType"
  AND e."sourceId" = sr."id"
  AND e."businessId" = sr."businessId"
  AND bd."outletId" IS NOT NULL;

UPDATE "LedgerEntryAllocation" a
SET "outletId" = source."outletId"
FROM "LedgerEntry" source,
     "LedgerEntry" target
WHERE a."sourceEntryId" = source."id"
  AND a."targetEntryId" = target."id"
  AND source."outletId" IS NOT NULL
  AND source."outletId" = target."outletId";

UPDATE "PartyLedgerAuditEvent" a
SET "outletId" = e."outletId"
FROM "LedgerEntry" e
WHERE a."outletId" IS NULL
  AND a."metadata" IS NOT NULL
  AND a."metadata"->>'ledgerEntryId' = e."id"
  AND e."outletId" IS NOT NULL;

WITH running AS (
  SELECT
    e."id",
    SUM(e."debitAmount" - e."creditAmount") OVER (
      PARTITION BY e."businessId", e."outletId", e."accountId"
      ORDER BY e."createdAt", e."id"
      ROWS BETWEEN UNBOUNDED PRECEDING AND CURRENT ROW
    ) AS "outletBalanceAfter"
  FROM "LedgerEntry" e
  WHERE e."outletId" IS NOT NULL
)
UPDATE "LedgerEntry" e
SET "outletBalanceAfter" = running."outletBalanceAfter"
FROM running
WHERE e."id" = running."id";

CREATE INDEX "LedgerEntry_outletId_idx"
  ON "LedgerEntry"("outletId");

CREATE INDEX "LedgerEntry_businessId_outletId_accountId_idx"
  ON "LedgerEntry"("businessId", "outletId", "accountId");

CREATE INDEX "LedgerEntryAllocation_outletId_idx"
  ON "LedgerEntryAllocation"("outletId");

CREATE INDEX "LedgerEntryAllocation_businessId_outletId_accountId_idx"
  ON "LedgerEntryAllocation"("businessId", "outletId", "accountId");

CREATE INDEX "PartyLedgerAuditEvent_outletId_createdAt_idx"
  ON "PartyLedgerAuditEvent"("outletId", "createdAt");

CREATE INDEX "PartyLedgerAuditEvent_businessId_outletId_createdAt_idx"
  ON "PartyLedgerAuditEvent"("businessId", "outletId", "createdAt");

ALTER TABLE "LedgerEntry"
  ADD CONSTRAINT "LedgerEntry_outletId_fkey"
  FOREIGN KEY ("outletId")
  REFERENCES "Outlet"("id")
  ON DELETE RESTRICT
  ON UPDATE CASCADE;

ALTER TABLE "LedgerEntryAllocation"
  ADD CONSTRAINT "LedgerEntryAllocation_outletId_fkey"
  FOREIGN KEY ("outletId")
  REFERENCES "Outlet"("id")
  ON DELETE RESTRICT
  ON UPDATE CASCADE;

ALTER TABLE "PartyLedgerAuditEvent"
  ADD CONSTRAINT "PartyLedgerAuditEvent_outletId_fkey"
  FOREIGN KEY ("outletId")
  REFERENCES "Outlet"("id")
  ON DELETE RESTRICT
  ON UPDATE CASCADE;

COMMIT;
