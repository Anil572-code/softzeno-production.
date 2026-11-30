-- SoftZeno Lane-A Take-Away / Delivery Production Completion v1.0.0
-- Additive operational fulfillment authority for non-table POS orders.
-- Existing fiscal, order, production, payment, and cancellation records are preserved.

BEGIN;

CREATE TYPE "TakeawayFulfillmentType" AS ENUM (
  'PICKUP',
  'DELIVERY'
);

CREATE TYPE "TakeawayOrderChannel" AS ENUM (
  'WALK_IN',
  'PHONE',
  'ONLINE'
);

ALTER TABLE "Order"
  ADD COLUMN "fulfillmentType" "TakeawayFulfillmentType",
  ADD COLUMN "orderChannel" "TakeawayOrderChannel",
  ADD COLUMN "requestedFulfillmentAt" TIMESTAMP(3),
  ADD COLUMN "fulfillmentNote" TEXT,
  ADD COLUMN "deliveryAddress" TEXT,
  ADD COLUMN "deliveryArea" TEXT;

-- Historical non-table orders were previously represented only by tableId = NULL.
-- Backfill safe operational defaults without changing fiscal or lifecycle state.
UPDATE "Order"
SET
  "fulfillmentType" = 'PICKUP'::"TakeawayFulfillmentType",
  "orderChannel" = 'WALK_IN'::"TakeawayOrderChannel",
  "fulfillmentNote" = NULLIF(BTRIM("note"), '')
WHERE "tableId" IS NULL
  AND "fulfillmentType" IS NULL;

CREATE INDEX "Order_fulfillmentType_idx"
  ON "Order"("fulfillmentType");

CREATE INDEX "Order_orderChannel_idx"
  ON "Order"("orderChannel");

CREATE INDEX "Order_requestedFulfillmentAt_idx"
  ON "Order"("requestedFulfillmentAt");

COMMIT;
