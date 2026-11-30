-- SoftZeno Lane-A Take-Away / Delivery Final Lifecycle + Queue Polish v1.0.1
-- Additive queue-retention and archive authority for saved Take-Away / Delivery intake.
-- No fiscal, settlement, KOT/BOT, payment, or stock history is rewritten.

BEGIN;

ALTER TABLE "Order"
  ADD COLUMN "takeawayIntakeStartedAt" TIMESTAMP(3),
  ADD COLUMN "takeawayArchivedAt" TIMESTAMP(3),
  ADD COLUMN "takeawayArchivedByUserId" TEXT,
  ADD COLUMN "takeawayArchiveReason" TEXT;

-- Preserve meaningful Take-Away / Delivery intake created before this migration.
-- Old empty compatibility shells with no customer/fulfillment evidence stay excluded.
UPDATE "Order" o
SET "takeawayIntakeStartedAt" = COALESCE(o."createdAt", NOW())
WHERE o."tableId" IS NULL
  AND o."takeawayIntakeStartedAt" IS NULL
  AND (
    NULLIF(BTRIM(COALESCE(o."customerName", '')), '') IS NOT NULL
    OR NULLIF(BTRIM(COALESCE(o."customerPhone", '')), '') IS NOT NULL
    OR o."requestedFulfillmentAt" IS NOT NULL
    OR NULLIF(BTRIM(COALESCE(o."fulfillmentNote", '')), '') IS NOT NULL
    OR NULLIF(BTRIM(COALESCE(o."deliveryAddress", '')), '') IS NOT NULL
    OR NULLIF(BTRIM(COALESCE(o."deliveryArea", '')), '') IS NOT NULL
    OR EXISTS (
      SELECT 1
      FROM "OrderItem" oi
      WHERE oi."orderId" = o."id"
    )
    OR EXISTS (
      SELECT 1
      FROM "ProductionTicket" pt
      WHERE pt."orderId" = o."id"
    )
  );

CREATE INDEX "Order_takeawayIntakeStartedAt_idx"
  ON "Order"("takeawayIntakeStartedAt");

CREATE INDEX "Order_takeawayArchivedAt_idx"
  ON "Order"("takeawayArchivedAt");

COMMIT;
