BEGIN;

ALTER TABLE "PaymentAuditLog"
ADD COLUMN "outletId" TEXT;

-- Derive durable outlet ownership from the audited entity when possible.
UPDATE "PaymentAuditLog" AS audit
SET "outletId" = payment."outletId"
FROM "PaymentReceipt" AS payment
WHERE audit."outletId" IS NULL
  AND audit."businessId" = payment."businessId"
  AND audit."entityType" = 'PaymentReceipt'
  AND audit."entityId" = payment."id"
  AND payment."outletId" IS NOT NULL;

UPDATE "PaymentAuditLog" AS audit
SET "outletId" = session."outletId"
FROM "CashSession" AS session
WHERE audit."outletId" IS NULL
  AND audit."businessId" = session."businessId"
  AND audit."entityType" = 'CashSession'
  AND audit."entityId" = session."id"
  AND session."outletId" IS NOT NULL;

UPDATE "PaymentAuditLog" AS audit
SET "outletId" = batch."outletId"
FROM "PaymentSettlementBatch" AS batch
WHERE audit."outletId" IS NULL
  AND audit."businessId" = batch."businessId"
  AND audit."entityType" = 'PaymentSettlementBatch'
  AND audit."entityId" = batch."id"
  AND batch."outletId" IS NOT NULL;

-- Older audit payloads already captured outletId for several cash/settlement events.
-- Use that evidence only when it resolves to an Outlet owned by the same business.
UPDATE "PaymentAuditLog" AS audit
SET "outletId" = outlet."id"
FROM "Outlet" AS outlet
WHERE audit."outletId" IS NULL
  AND outlet."businessId" = audit."businessId"
  AND outlet."id" = COALESCE(
    NULLIF(audit."afterData" ->> 'outletId', ''),
    NULLIF(audit."beforeData" ->> 'outletId', '')
  );

CREATE INDEX "PaymentAuditLog_outletId_idx"
ON "PaymentAuditLog"("outletId");

CREATE INDEX "PaymentAuditLog_businessId_outletId_createdAt_idx"
ON "PaymentAuditLog"("businessId", "outletId", "createdAt");

ALTER TABLE "PaymentAuditLog"
ADD CONSTRAINT "PaymentAuditLog_outletId_fkey"
FOREIGN KEY ("outletId") REFERENCES "Outlet"("id")
ON DELETE RESTRICT ON UPDATE CASCADE;

COMMIT;
