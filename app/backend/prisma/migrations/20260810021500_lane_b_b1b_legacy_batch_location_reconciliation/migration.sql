-- Softzeno Lane B B1B legacy batch-location reconciliation
--
-- Purpose:
--   B1A deliberately preserved legacy InventoryStockBatch rows byte-for-byte,
--   including the newly-added locationId column as NULL because the old model
--   had no per-batch location authority. B1B runtime requires every tracked
--   batch to belong to the canonical item/location balance.
--
-- This migration performs only deterministic metadata enrichment:
--   NULL InventoryStockBatch.locationId -> current canonical InventoryItem.locationId
-- but only when the complete batch quantity for the item exactly reconciles to
-- the one canonical balance created by B1A. It never changes batch quantity,
-- cost, expiry, supplier, batch number, movement, reservation, or item stock.
-- Every enriched batch receives explicit InventoryAuditEvent evidence.

BEGIN;

DO $$
DECLARE
  v_bad BIGINT;
BEGIN
  -- Business ownership must already be internally consistent.
  SELECT COUNT(*) INTO v_bad
  FROM "InventoryStockBatch" b
  JOIN "InventoryItem" i ON i."id" = b."itemId"
  WHERE i."batchTracking" = true
    AND b."businessId" <> i."businessId";

  IF v_bad <> 0 THEN
    RAISE EXCEPTION 'B1B batch reconciliation blocked: % batch rows have cross-business item ownership', v_bad;
  END IF;

  -- Every legacy NULL-location tracked batch must have a canonical item location.
  SELECT COUNT(*) INTO v_bad
  FROM "InventoryStockBatch" b
  JOIN "InventoryItem" i
    ON i."id" = b."itemId"
   AND i."businessId" = b."businessId"
  WHERE i."batchTracking" = true
    AND b."locationId" IS NULL
    AND i."locationId" IS NULL;

  IF v_bad <> 0 THEN
    RAISE EXCEPTION 'B1B batch reconciliation blocked: % tracked batch rows belong to items without a canonical location', v_bad;
  END IF;

  -- Before B1B runtime, any already-located legacy batch for an affected item
  -- must agree with the item's sole compatibility location. A different store
  -- would be real multi-store evidence and must not be guessed over.
  SELECT COUNT(*) INTO v_bad
  FROM "InventoryStockBatch" b
  JOIN "InventoryItem" i
    ON i."id" = b."itemId"
   AND i."businessId" = b."businessId"
  WHERE i."batchTracking" = true
    AND b."locationId" IS NOT NULL
    AND b."locationId" <> i."locationId"
    AND EXISTS (
      SELECT 1
      FROM "InventoryStockBatch" n
      WHERE n."businessId" = b."businessId"
        AND n."itemId" = b."itemId"
        AND n."locationId" IS NULL
    );

  IF v_bad <> 0 THEN
    RAISE EXCEPTION 'B1B batch reconciliation blocked: % existing batch rows already point to a different store', v_bad;
  END IF;

  -- Each affected item must still have exactly one canonical balance, and it
  -- must be at InventoryItem.locationId. This is the exact B1A transition state.
  WITH affected AS (
    SELECT DISTINCT b."businessId", b."itemId", i."locationId"
    FROM "InventoryStockBatch" b
    JOIN "InventoryItem" i
      ON i."id" = b."itemId"
     AND i."businessId" = b."businessId"
    WHERE i."batchTracking" = true
      AND b."locationId" IS NULL
  ), balance_counts AS (
    SELECT
      a."businessId",
      a."itemId",
      a."locationId",
      COUNT(sb."id") AS balance_count,
      COUNT(sb."id") FILTER (WHERE sb."locationId" = a."locationId") AS expected_location_count
    FROM affected a
    LEFT JOIN "InventoryStockBalance" sb
      ON sb."businessId" = a."businessId"
     AND sb."itemId" = a."itemId"
    GROUP BY a."businessId", a."itemId", a."locationId"
  )
  SELECT COUNT(*) INTO v_bad
  FROM balance_counts
  WHERE balance_count <> 1 OR expected_location_count <> 1;

  IF v_bad <> 0 THEN
    RAISE EXCEPTION 'B1B batch reconciliation blocked: % affected items are no longer in the one-balance B1A transition state', v_bad;
  END IF;

  -- Quantity conservation is the decisive safety gate: all remaining legacy
  -- batches for an affected item (NULL + already-same-location) must add up
  -- exactly to the canonical quantityOnHand. If not, stop rather than guess.
  WITH affected AS (
    SELECT DISTINCT b."businessId", b."itemId", i."locationId"
    FROM "InventoryStockBatch" b
    JOIN "InventoryItem" i
      ON i."id" = b."itemId"
     AND i."businessId" = b."businessId"
    WHERE i."batchTracking" = true
      AND b."locationId" IS NULL
  ), batch_totals AS (
    SELECT
      a."businessId",
      a."itemId",
      a."locationId",
      COALESCE(SUM(b."quantityRemaining"), 0) AS batch_qty
    FROM affected a
    JOIN "InventoryStockBatch" b
      ON b."businessId" = a."businessId"
     AND b."itemId" = a."itemId"
    GROUP BY a."businessId", a."itemId", a."locationId"
  )
  SELECT COUNT(*) INTO v_bad
  FROM batch_totals bt
  JOIN "InventoryStockBalance" sb
    ON sb."businessId" = bt."businessId"
   AND sb."itemId" = bt."itemId"
   AND sb."locationId" = bt."locationId"
  WHERE ABS(sb."quantityOnHand" - bt.batch_qty) > 0.000001;

  IF v_bad <> 0 THEN
    RAISE EXCEPTION 'B1B batch reconciliation blocked: % affected item balances do not equal remaining batch quantity', v_bad;
  END IF;
END $$;

-- Explicit, auditable metadata enrichment. The UPDATE is embedded in the CTE
-- so the exact changed batch rows are the rows that receive audit evidence.
WITH updated AS (
  UPDATE "InventoryStockBatch" b
  SET "locationId" = i."locationId"
  FROM "InventoryItem" i
  WHERE i."id" = b."itemId"
    AND i."businessId" = b."businessId"
    AND i."batchTracking" = true
    AND b."locationId" IS NULL
    AND i."locationId" IS NOT NULL
  RETURNING
    b."id" AS batch_id,
    b."businessId" AS business_id,
    b."itemId" AS item_id,
    b."batchNo" AS batch_no,
    b."quantityRemaining" AS quantity_remaining,
    b."unitCost" AS unit_cost,
    i."locationId" AS assigned_location_id
)
INSERT INTO "InventoryAuditEvent" (
  "id",
  "businessId",
  "locationId",
  "entityType",
  "entityId",
  "action",
  "reason",
  "before",
  "after",
  "metadata",
  "createdAt"
)
SELECT
  'b1b_batchloc_' || md5(u.batch_id || ':' || u.assigned_location_id),
  u.business_id,
  u.assigned_location_id,
  'InventoryStockBatch',
  u.batch_id,
  'B1B_LEGACY_BATCH_LOCATION_RECONCILIATION',
  'Legacy batch location metadata deterministically aligned to the B1A canonical item/store balance before B1B runtime activation.',
  jsonb_build_object(
    'locationId', NULL,
    'itemId', u.item_id,
    'batchNo', u.batch_no
  ),
  jsonb_build_object(
    'locationId', u.assigned_location_id,
    'itemId', u.item_id,
    'batchNo', u.batch_no
  ),
  jsonb_build_object(
    'migration', 'B1B',
    'legacyModelHadPerBatchLocationAuthority', false,
    'quantityChanged', false,
    'unitCostChanged', false,
    'quantityRemainingSnapshot', u.quantity_remaining,
    'unitCostSnapshot', u.unit_cost
  ),
  CURRENT_TIMESTAMP
FROM updated u
ON CONFLICT ("id") DO NOTHING;

DO $$
DECLARE
  v_bad BIGINT;
BEGIN
  -- All batch-controlled legacy batches are now location-scoped.
  SELECT COUNT(*) INTO v_bad
  FROM "InventoryStockBatch" b
  JOIN "InventoryItem" i
    ON i."id" = b."itemId"
   AND i."businessId" = b."businessId"
  WHERE i."batchTracking" = true
    AND b."locationId" IS NULL;

  IF v_bad <> 0 THEN
    RAISE EXCEPTION 'B1B batch reconciliation post-check failed: % tracked batch rows still have NULL location', v_bad;
  END IF;

  -- Every batch-controlled balance must reconcile to remaining batch quantity.
  WITH batches AS (
    SELECT
      b."businessId",
      b."itemId",
      b."locationId",
      COALESCE(SUM(b."quantityRemaining"), 0) AS qty
    FROM "InventoryStockBatch" b
    JOIN "InventoryItem" i
      ON i."id" = b."itemId"
     AND i."businessId" = b."businessId"
    WHERE i."batchTracking" = true
    GROUP BY b."businessId", b."itemId", b."locationId"
  )
  SELECT COUNT(*) INTO v_bad
  FROM "InventoryStockBalance" sb
  JOIN "InventoryItem" i
    ON i."id" = sb."itemId"
   AND i."businessId" = sb."businessId"
  LEFT JOIN batches b
    ON b."businessId" = sb."businessId"
   AND b."itemId" = sb."itemId"
   AND b."locationId" = sb."locationId"
  WHERE i."batchTracking" = true
    AND ABS(sb."quantityOnHand" - COALESCE(b.qty, 0)) > 0.000001;

  IF v_bad <> 0 THEN
    RAISE EXCEPTION 'B1B batch reconciliation post-check failed: % batch-controlled balances still drift from batch quantity', v_bad;
  END IF;
END $$;

COMMIT;
