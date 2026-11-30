-- SoftZeno Lane-A AEG2: durable Hold / Resume order continuity authority.
-- Additive only. Main OrderStatus remains unchanged by design.
BEGIN;

ALTER TABLE "Order"
  ADD COLUMN "isHeld" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN "heldAt" TIMESTAMP(3),
  ADD COLUMN "heldByUserId" TEXT,
  ADD COLUMN "holdReason" TEXT;

CREATE INDEX "Order_businessId_isHeld_idx"
  ON "Order"("businessId", "isHeld");

COMMIT;
