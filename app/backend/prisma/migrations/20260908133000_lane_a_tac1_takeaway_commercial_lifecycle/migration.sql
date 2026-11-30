-- SoftZeno Lane-A TA-C1 Take-Away Commercial Lifecycle Closure
-- Additive authority only: advance draft, independent fulfillment milestones,
-- and explicit TakeawayAdvance payment source. Existing fiscal/KOT/payment history is preserved.

BEGIN;

ALTER TYPE "PaymentSource" ADD VALUE IF NOT EXISTS 'TakeawayAdvance';

ALTER TABLE "Order"
  ADD COLUMN "takeawayAdvanceDraftAmount" DECIMAL(65,30),
  ADD COLUMN "takeawayHandedOverAt" TIMESTAMP(3),
  ADD COLUMN "takeawayHandedOverByUserId" TEXT,
  ADD COLUMN "takeawayDispatchedAt" TIMESTAMP(3),
  ADD COLUMN "takeawayDispatchedByUserId" TEXT,
  ADD COLUMN "takeawayDeliveredAt" TIMESTAMP(3),
  ADD COLUMN "takeawayDeliveredByUserId" TEXT;

CREATE INDEX "Order_takeawayHandedOverAt_idx"
  ON "Order"("takeawayHandedOverAt");

CREATE INDEX "Order_takeawayDispatchedAt_idx"
  ON "Order"("takeawayDispatchedAt");

CREATE INDEX "Order_takeawayDeliveredAt_idx"
  ON "Order"("takeawayDeliveredAt");

COMMIT;
