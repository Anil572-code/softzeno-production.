BEGIN;

ALTER TABLE "FloorArea"
  ADD COLUMN "outletId" TEXT;

ALTER TABLE "RestaurantTable"
  ADD COLUMN "outletId" TEXT;

DO $$
DECLARE
  bad_business RECORD;
BEGIN
  FOR bad_business IN
    WITH relevant_businesses AS (
      SELECT DISTINCT "businessId" FROM "FloorArea"
      UNION
      SELECT DISTINCT "businessId" FROM "RestaurantTable"
    ), counts AS (
      SELECT
        rb."businessId",
        COUNT(o."id") FILTER (WHERE o."status"::text = 'ACTIVE') AS active_count,
        COUNT(o."id") FILTER (
          WHERE o."status"::text = 'ACTIVE' AND o."isDefault" = TRUE
        ) AS active_default_count
      FROM relevant_businesses rb
      LEFT JOIN "Outlet" o ON o."businessId" = rb."businessId"
      GROUP BY rb."businessId"
    )
    SELECT *
    FROM counts
    WHERE active_count = 0
       OR active_default_count > 1
       OR (active_default_count = 0 AND active_count <> 1)
  LOOP
    RAISE EXCEPTION
      'MOA1-R3 cannot resolve legacy floor/table outlet ownership for business %. active outlets=%, active defaults=%',
      bad_business."businessId",
      bad_business.active_count,
      bad_business.active_default_count;
  END LOOP;
END $$;

WITH relevant_businesses AS (
  SELECT DISTINCT "businessId" FROM "FloorArea"
  UNION
  SELECT DISTINCT "businessId" FROM "RestaurantTable"
), chosen_outlet AS (
  SELECT
    rb."businessId",
    COALESCE(
      (
        SELECT o."id"
        FROM "Outlet" o
        WHERE o."businessId" = rb."businessId"
          AND o."status"::text = 'ACTIVE'
          AND o."isDefault" = TRUE
        ORDER BY o."sortOrder" ASC, o."createdAt" ASC, o."id" ASC
        LIMIT 1
      ),
      (
        SELECT o."id"
        FROM "Outlet" o
        WHERE o."businessId" = rb."businessId"
          AND o."status"::text = 'ACTIVE'
        ORDER BY o."sortOrder" ASC, o."createdAt" ASC, o."id" ASC
        LIMIT 1
      )
    ) AS "outletId"
  FROM relevant_businesses rb
)
UPDATE "FloorArea" fa
SET "outletId" = co."outletId"
FROM chosen_outlet co
WHERE co."businessId" = fa."businessId";

WITH relevant_businesses AS (
  SELECT DISTINCT "businessId" FROM "RestaurantTable"
), chosen_outlet AS (
  SELECT
    rb."businessId",
    COALESCE(
      (
        SELECT o."id"
        FROM "Outlet" o
        WHERE o."businessId" = rb."businessId"
          AND o."status"::text = 'ACTIVE'
          AND o."isDefault" = TRUE
        ORDER BY o."sortOrder" ASC, o."createdAt" ASC, o."id" ASC
        LIMIT 1
      ),
      (
        SELECT o."id"
        FROM "Outlet" o
        WHERE o."businessId" = rb."businessId"
          AND o."status"::text = 'ACTIVE'
        ORDER BY o."sortOrder" ASC, o."createdAt" ASC, o."id" ASC
        LIMIT 1
      )
    ) AS "outletId"
  FROM relevant_businesses rb
)
UPDATE "RestaurantTable" rt
SET "outletId" = fa."outletId"
FROM "FloorArea" fa
WHERE rt."areaId" = fa."id"
  AND rt."businessId" = fa."businessId";

WITH relevant_businesses AS (
  SELECT DISTINCT "businessId" FROM "RestaurantTable"
), chosen_outlet AS (
  SELECT
    rb."businessId",
    COALESCE(
      (
        SELECT o."id"
        FROM "Outlet" o
        WHERE o."businessId" = rb."businessId"
          AND o."status"::text = 'ACTIVE'
          AND o."isDefault" = TRUE
        ORDER BY o."sortOrder" ASC, o."createdAt" ASC, o."id" ASC
        LIMIT 1
      ),
      (
        SELECT o."id"
        FROM "Outlet" o
        WHERE o."businessId" = rb."businessId"
          AND o."status"::text = 'ACTIVE'
        ORDER BY o."sortOrder" ASC, o."createdAt" ASC, o."id" ASC
        LIMIT 1
      )
    ) AS "outletId"
  FROM relevant_businesses rb
)
UPDATE "RestaurantTable" rt
SET "outletId" = co."outletId"
FROM chosen_outlet co
WHERE rt."outletId" IS NULL
  AND co."businessId" = rt."businessId";

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM "FloorArea" WHERE "outletId" IS NULL) THEN
    RAISE EXCEPTION 'MOA1-R3 floor-area backfill left unresolved outlet ownership';
  END IF;

  IF EXISTS (SELECT 1 FROM "RestaurantTable" WHERE "outletId" IS NULL) THEN
    RAISE EXCEPTION 'MOA1-R3 table backfill left unresolved outlet ownership';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM "FloorArea" fa
    JOIN "Outlet" o ON o."id" = fa."outletId"
    WHERE o."businessId" <> fa."businessId"
  ) THEN
    RAISE EXCEPTION 'MOA1-R3 floor-area outlet/business mismatch detected';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM "RestaurantTable" rt
    JOIN "Outlet" o ON o."id" = rt."outletId"
    WHERE o."businessId" <> rt."businessId"
  ) THEN
    RAISE EXCEPTION 'MOA1-R3 table outlet/business mismatch detected';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM "RestaurantTable" rt
    JOIN "FloorArea" fa ON fa."id" = rt."areaId"
    WHERE rt."areaId" IS NOT NULL
      AND rt."outletId" <> fa."outletId"
  ) THEN
    RAISE EXCEPTION 'MOA1-R3 active table and floor-area outlet ownership mismatch detected';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM "Order" ord
    JOIN "BusinessDay" bd ON bd."id" = ord."businessDayId"
    JOIN "RestaurantTable" rt ON rt."id" = ord."tableId"
    WHERE ord."tableId" IS NOT NULL
      AND bd."outletId" <> rt."outletId"
  ) THEN
    RAISE EXCEPTION 'MOA1-R3 found historical order/table outlet conflicts; automatic migration is blocked for manual data review';
  END IF;
END $$;

ALTER TABLE "FloorArea"
  ALTER COLUMN "outletId" SET NOT NULL;

ALTER TABLE "RestaurantTable"
  ALTER COLUMN "outletId" SET NOT NULL;

ALTER TABLE "FloorArea"
  ADD CONSTRAINT "FloorArea_outletId_fkey"
  FOREIGN KEY ("outletId") REFERENCES "Outlet"("id")
  ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "RestaurantTable"
  ADD CONSTRAINT "RestaurantTable_outletId_fkey"
  FOREIGN KEY ("outletId") REFERENCES "Outlet"("id")
  ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE INDEX "FloorArea_outletId_idx"
  ON "FloorArea"("outletId");
CREATE INDEX "FloorArea_businessId_outletId_idx"
  ON "FloorArea"("businessId", "outletId");
CREATE INDEX "RestaurantTable_outletId_idx"
  ON "RestaurantTable"("outletId");
CREATE INDEX "RestaurantTable_businessId_outletId_idx"
  ON "RestaurantTable"("businessId", "outletId");

COMMIT;
