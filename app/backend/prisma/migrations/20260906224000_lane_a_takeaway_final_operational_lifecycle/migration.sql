-- SoftZeno Lane-A Take-Away deterministic Ready / Completed lifecycle
-- Additive fulfillment-completion metadata only. No fiscal/order status rewrite.

ALTER TABLE "Order"
  ADD COLUMN "takeawayCompletedAt" TIMESTAMP(3),
  ADD COLUMN "takeawayCompletedByUserId" TEXT;

-- Preserve pre-existing settled/completed Take-Away history as already completed.
-- New orders created after this migration require explicit handoff completion.
UPDATE "Order"
SET "takeawayCompletedAt" = COALESCE("updatedAt", CURRENT_TIMESTAMP)
WHERE "tableId" IS NULL
  AND ("takeawayIntakeStartedAt" IS NOT NULL OR "fulfillmentType" IS NOT NULL)
  AND "takeawayCompletedAt" IS NULL
  AND "status" IN ('SETTLED', 'COMPLETED');

CREATE INDEX "Order_takeawayCompletedAt_idx"
  ON "Order"("takeawayCompletedAt");
