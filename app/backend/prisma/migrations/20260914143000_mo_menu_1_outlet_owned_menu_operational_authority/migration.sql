BEGIN;

DO $$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM "MenuItemOutletAssignment" AS assignment
    LEFT JOIN "MenuItem" AS item
      ON item."id" = assignment."menuItemId"
     AND item."businessId" = assignment."businessId"
    WHERE assignment."priceOverride" IS NULL
      AND (
        item."id" IS NULL
        OR item."price" IS NULL
        OR item."price" <= 0
      )
  ) THEN
    RAISE EXCEPTION
      'MO-MENU-1 cannot backfill outlet selling price: one or more existing assignments have no valid positive MenuItem reference price.';
  END IF;
END
$$;

UPDATE "MenuItemOutletAssignment" AS assignment
SET "priceOverride" = item."price",
    "updatedAt" = CURRENT_TIMESTAMP
FROM "MenuItem" AS item
WHERE assignment."menuItemId" = item."id"
  AND assignment."businessId" = item."businessId"
  AND assignment."priceOverride" IS NULL;

DO $$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM "MenuItemOutletAssignment"
    WHERE "priceOverride" IS NULL
       OR "priceOverride" <= 0
  ) THEN
    RAISE EXCEPTION
      'MO-MENU-1 requires every existing outlet assignment to have a positive operational selling price.';
  END IF;
END
$$;

ALTER TABLE "MenuItemOutletAssignment"
  ALTER COLUMN "priceOverride" SET NOT NULL;

ALTER TABLE "MenuItemOutletAssignment"
  ADD CONSTRAINT "MIOA_price_override_positive_ck"
  CHECK ("priceOverride" > 0) NOT VALID;

ALTER TABLE "MenuItemOutletAssignment"
  VALIDATE CONSTRAINT "MIOA_price_override_positive_ck";

COMMIT;
