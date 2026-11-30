BEGIN;

-- Safety: a category already used by more than one production department
-- cannot be assigned automatically without changing business meaning.
DO $$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM "MenuItem"
    GROUP BY "businessId", "categoryId"
    HAVING COUNT(DISTINCT "departmentId") > 1
  ) THEN
    RAISE EXCEPTION 'MENU_M11_AMBIGUOUS_CATEGORY_USAGE: at least one menu category is used by multiple production departments. Migration stopped before any schema change.';
  END IF;
END $$;

-- Add canonical category -> production department authority.
ALTER TABLE "MenuCategory"
ADD COLUMN "departmentId" TEXT;

-- Backfill every category whose existing item usage proves exactly one department.
WITH "CategoryDepartmentEvidence" AS (
  SELECT
    "businessId",
    "categoryId",
    MIN("departmentId") AS "departmentId"
  FROM "MenuItem"
  GROUP BY "businessId", "categoryId"
  HAVING COUNT(DISTINCT "departmentId") = 1
)
UPDATE "MenuCategory" AS c
SET "departmentId" = e."departmentId"
FROM "CategoryDepartmentEvidence" AS e
WHERE c."id" = e."categoryId"
  AND c."businessId" = e."businessId";

-- Category names are now unique inside a department instead of across the
-- whole business. Null department rows are legacy/setup-required records.
DROP INDEX "MenuCategory_businessId_name_key";
CREATE UNIQUE INDEX "MenuCategory_businessId_departmentId_name_key"
ON "MenuCategory"("businessId", "departmentId", "name");

CREATE INDEX "MenuCategory_departmentId_idx"
ON "MenuCategory"("departmentId");

CREATE INDEX "MenuCategory_businessId_departmentId_idx"
ON "MenuCategory"("businessId", "departmentId");

ALTER TABLE "MenuCategory"
ADD CONSTRAINT "MenuCategory_departmentId_fkey"
FOREIGN KEY ("departmentId") REFERENCES "ProductionDepartment"("id")
ON DELETE RESTRICT ON UPDATE CASCADE;

-- Safety: every category that has items must now have been backfilled and
-- every item must agree with its category department.
DO $$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM "MenuCategory" c
    WHERE c."departmentId" IS NULL
      AND EXISTS (
        SELECT 1
        FROM "MenuItem" i
        WHERE i."businessId" = c."businessId"
          AND i."categoryId" = c."id"
      )
  ) THEN
    RAISE EXCEPTION 'MENU_M11_BACKFILL_INCOMPLETE: an in-use category could not be assigned to a production department.';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM "MenuItem" i
    JOIN "MenuCategory" c
      ON c."id" = i."categoryId"
     AND c."businessId" = i."businessId"
    WHERE c."departmentId" IS DISTINCT FROM i."departmentId"
  ) THEN
    RAISE EXCEPTION 'MENU_M11_ITEM_CATEGORY_DEPARTMENT_MISMATCH: migrated item/category department authority is inconsistent.';
  END IF;
END $$;

COMMIT;
