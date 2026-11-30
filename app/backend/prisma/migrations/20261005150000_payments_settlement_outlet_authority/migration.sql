-- SoftZeno RMS
-- Payments Settlement Multi-Outlet Authority P2
-- Additive outlet ownership for settlement batches.
-- Historical batches are backfilled only when every linked receipt/part resolves
-- to exactly one non-null outlet. Ambiguous/unlinked legacy batches remain NULL
-- and are excluded from outlet workspaces.

ALTER TABLE "PaymentSettlementBatch"
ADD COLUMN "outletId" TEXT;

WITH "SettlementLinks" AS (
  SELECT
    pr."settlementBatchId" AS "batchId",
    pr."outletId" AS "outletId"
  FROM "PaymentReceipt" pr
  WHERE pr."settlementBatchId" IS NOT NULL

  UNION ALL

  SELECT
    pp."settlementBatchId" AS "batchId",
    pr."outletId" AS "outletId"
  FROM "PaymentPart" pp
  INNER JOIN "PaymentReceipt" pr
    ON pr."id" = pp."paymentReceiptId"
  WHERE pp."settlementBatchId" IS NOT NULL
),
"ResolvedOutlet" AS (
  SELECT
    sl."batchId",
    MAX(sl."outletId") AS "outletId"
  FROM "SettlementLinks" sl
  GROUP BY sl."batchId"
  HAVING
    COUNT(DISTINCT sl."outletId") = 1
    AND COUNT(*) FILTER (WHERE sl."outletId" IS NULL) = 0
)
UPDATE "PaymentSettlementBatch" batch
SET "outletId" = resolved."outletId"
FROM "ResolvedOutlet" resolved
WHERE batch."id" = resolved."batchId";

CREATE INDEX "PaymentSettlementBatch_outletId_idx"
ON "PaymentSettlementBatch"("outletId");

CREATE INDEX "PaymentSettlementBatch_businessId_outletId_settledAt_idx"
ON "PaymentSettlementBatch"("businessId", "outletId", "settledAt");

ALTER TABLE "PaymentSettlementBatch"
ADD CONSTRAINT "PaymentSettlementBatch_outletId_fkey"
FOREIGN KEY ("outletId")
REFERENCES "Outlet"("id")
ON DELETE RESTRICT
ON UPDATE CASCADE;
