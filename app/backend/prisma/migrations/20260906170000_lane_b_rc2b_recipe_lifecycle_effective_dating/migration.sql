BEGIN;

ALTER TYPE "RecipeCostingVersionStatus" ADD VALUE IF NOT EXISTS 'CANCELLED';

ALTER TABLE "RecipeCostingRecipe"
  ADD COLUMN IF NOT EXISTS "archivedAt" TIMESTAMP(3),
  ADD COLUMN IF NOT EXISTS "archivedByUserId" TEXT,
  ADD COLUMN IF NOT EXISTS "archiveReason" TEXT;

ALTER TABLE "RecipeCostingVersion"
  ADD COLUMN IF NOT EXISTS "scheduledEffectiveDate" DATE,
  ADD COLUMN IF NOT EXISTS "effectiveFrom" DATE,
  ADD COLUMN IF NOT EXISTS "effectiveTo" DATE,
  ADD COLUMN IF NOT EXISTS "activatedAt" TIMESTAMP(3),
  ADD COLUMN IF NOT EXISTS "activatedByUserId" TEXT,
  ADD COLUMN IF NOT EXISTS "cancelledAt" TIMESTAMP(3),
  ADD COLUMN IF NOT EXISTS "cancelledByUserId" TEXT,
  ADD COLUMN IF NOT EXISTS "cancelReason" TEXT;

-- Preserve existing approved history as effective history without rewriting recipe content.
WITH ordered_versions AS (
  SELECT
    v."id",
    v."businessId",
    v."recipeId",
    v."status",
    COALESCE(v."approvedAt"::date, v."createdAt"::date) AS approved_date,
    LEAD(COALESCE(v."approvedAt"::date, v."createdAt"::date)) OVER (
      PARTITION BY v."businessId", v."recipeId"
      ORDER BY v."versionNo"
    ) AS next_approved_date
  FROM "RecipeCostingVersion" v
  WHERE v."status" IN ('APPROVED', 'RETIRED')
)
UPDATE "RecipeCostingVersion" v
SET
  "scheduledEffectiveDate" = COALESCE(v."scheduledEffectiveDate", o.approved_date),
  "effectiveFrom" = COALESCE(v."effectiveFrom", o.approved_date),
  "effectiveTo" = CASE
    WHEN v."status" = 'RETIRED'
      AND v."effectiveTo" IS NULL
      AND o.next_approved_date IS NOT NULL
    THEN GREATEST(o.approved_date, o.next_approved_date - INTERVAL '1 day')::date
    ELSE v."effectiveTo"
  END,
  "activatedAt" = COALESCE(v."activatedAt", v."approvedAt", v."createdAt"),
  "activatedByUserId" = COALESCE(v."activatedByUserId", v."approvedByUserId")
FROM ordered_versions o
WHERE o."id" = v."id";

CREATE UNIQUE INDEX IF NOT EXISTS "RecipeCostingVersion_one_working_per_recipe"
  ON "RecipeCostingVersion" ("businessId", "recipeId")
  WHERE "status" IN ('DRAFT', 'SUBMITTED');

CREATE UNIQUE INDEX IF NOT EXISTS "RecipeCostingVersion_one_effective_approved_per_recipe"
  ON "RecipeCostingVersion" ("businessId", "recipeId")
  WHERE "status" = 'APPROVED'
    AND "effectiveFrom" IS NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS "RecipeCostingVersion_one_scheduled_approved_per_recipe"
  ON "RecipeCostingVersion" ("businessId", "recipeId")
  WHERE "status" = 'APPROVED'
    AND "effectiveFrom" IS NULL
    AND "scheduledEffectiveDate" IS NOT NULL;

CREATE INDEX IF NOT EXISTS "RecipeCostingVersion_business_recipe_schedule_idx"
  ON "RecipeCostingVersion" ("businessId", "recipeId", "scheduledEffectiveDate");

CREATE INDEX IF NOT EXISTS "RecipeCostingVersion_business_recipe_effective_idx"
  ON "RecipeCostingVersion" ("businessId", "recipeId", "effectiveFrom", "effectiveTo");

ALTER TABLE "RecipeCostingVersion"
  DROP CONSTRAINT IF EXISTS "RecipeCostingVersion_approved_effective_shape_check";
ALTER TABLE "RecipeCostingVersion"
  ADD CONSTRAINT "RecipeCostingVersion_approved_effective_shape_check"
  CHECK (
    "status" <> 'APPROVED'
    OR (
      ("effectiveFrom" IS NOT NULL OR "scheduledEffectiveDate" IS NOT NULL)
      AND "effectiveTo" IS NULL
    )
  );


ALTER TABLE "RecipeCostingVersion"
  DROP CONSTRAINT IF EXISTS "RecipeCostingVersion_effective_range_check";
ALTER TABLE "RecipeCostingVersion"
  ADD CONSTRAINT "RecipeCostingVersion_effective_range_check"
  CHECK (
    "effectiveTo" IS NULL
    OR "effectiveFrom" IS NULL
    OR "effectiveTo" >= "effectiveFrom"
  );

COMMIT;
