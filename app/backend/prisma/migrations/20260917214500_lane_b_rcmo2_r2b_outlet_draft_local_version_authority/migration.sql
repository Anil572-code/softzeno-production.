-- SoftZeno Lane-B RC-MO-2 R2B FINAL - Recovery Phase B
-- Structural Outlet Draft + Local Recipe Version authority.
-- RecipeCostingVersionScope and MATERIALIZED were committed by the immediately prior migration.

BEGIN;

ALTER TABLE "RecipeCostingOutletAssignment"
  ADD COLUMN IF NOT EXISTS "activeOutletVersionId" TEXT;

ALTER TABLE "RecipeCostingExchangeDraft"
  ADD COLUMN IF NOT EXISTS "materializedVersionId" TEXT,
  ADD COLUMN IF NOT EXISTS "materializedAt" TIMESTAMP(3);

ALTER TABLE "RecipeCostingVersion"
  ADD COLUMN IF NOT EXISTS "scope" "RecipeCostingVersionScope" NOT NULL DEFAULT 'BUSINESS',
  ADD COLUMN IF NOT EXISTS "outletId" TEXT,
  ADD COLUMN IF NOT EXISTS "outletVersionNo" INTEGER,
  ADD COLUMN IF NOT EXISTS "sourceVersionId" TEXT,
  ADD COLUMN IF NOT EXISTS "sourceOutletId" TEXT,
  ADD COLUMN IF NOT EXISTS "exchangeDraftId" TEXT,
  ADD COLUMN IF NOT EXISTS "destinationMenuItemId" TEXT,
  ADD COLUMN IF NOT EXISTS "outletProfileMode" "RecipeCostingOutletProfileMode";

ALTER TABLE "RecipeCostingIngredient"
  ADD COLUMN IF NOT EXISTS "sourceComponentId" TEXT,
  ADD COLUMN IF NOT EXISTS "sourceInventoryItemId" TEXT,
  ADD COLUMN IF NOT EXISTS "sourceSubRecipeId" TEXT,
  ADD COLUMN IF NOT EXISTS "sourceSubRecipeVersionId" TEXT,
  ADD COLUMN IF NOT EXISTS "mappingConversionFactor" DECIMAL(18,8) NOT NULL DEFAULT 1,
  ADD COLUMN IF NOT EXISTS "yieldPercent" DECIMAL(9,4) NOT NULL DEFAULT 100,
  ADD COLUMN IF NOT EXISTS "mappingConfirmed" BOOLEAN NOT NULL DEFAULT true;

ALTER TABLE "RecipeCostingSnapshot"
  ADD COLUMN IF NOT EXISTS "provenance" JSONB;

-- Existing history is Business history. Never invent historical outlet provenance.
UPDATE "RecipeCostingVersion"
SET "scope" = 'BUSINESS'
WHERE "scope" IS NULL;

-- Remove the pre-R2B global sequence / lifecycle indexes before installing scoped authority.
DROP INDEX IF EXISTS "RecipeCostingVersion_businessId_recipeId_versionNo_key";
DROP INDEX IF EXISTS "RecipeCostingVersion_one_working_per_recipe";
DROP INDEX IF EXISTS "RecipeCostingVersion_one_effective_approved_per_recipe";
DROP INDEX IF EXISTS "RecipeCostingVersion_one_scheduled_approved_per_recipe";

CREATE UNIQUE INDEX IF NOT EXISTS "RCVersion_business_public_version_key"
  ON "RecipeCostingVersion" ("businessId", "recipeId", "versionNo")
  WHERE "scope" = 'BUSINESS' AND "versionNo" > 0;

CREATE UNIQUE INDEX IF NOT EXISTS "RCVersion_outlet_public_version_key"
  ON "RecipeCostingVersion" ("businessId", "recipeId", "outletId", "versionNo")
  WHERE "scope" = 'OUTLET' AND "outletId" IS NOT NULL AND "versionNo" > 0;

CREATE UNIQUE INDEX IF NOT EXISTS "RCVersion_business_one_working_idx"
  ON "RecipeCostingVersion" ("businessId", "recipeId")
  WHERE "scope" = 'BUSINESS' AND "status" IN ('DRAFT','SUBMITTED');

CREATE UNIQUE INDEX IF NOT EXISTS "RCVersion_outlet_one_working_idx"
  ON "RecipeCostingVersion" ("businessId", "recipeId", "outletId")
  WHERE "scope" = 'OUTLET' AND "outletId" IS NOT NULL AND "status" IN ('DRAFT','SUBMITTED');

CREATE UNIQUE INDEX IF NOT EXISTS "RCVersion_business_one_effective_idx"
  ON "RecipeCostingVersion" ("businessId", "recipeId")
  WHERE "scope" = 'BUSINESS'
    AND "status" = 'APPROVED'
    AND "effectiveFromAt" IS NOT NULL
    AND "effectiveToAt" IS NULL;

CREATE UNIQUE INDEX IF NOT EXISTS "RCVersion_outlet_one_effective_idx"
  ON "RecipeCostingVersion" ("businessId", "recipeId", "outletId")
  WHERE "scope" = 'OUTLET'
    AND "outletId" IS NOT NULL
    AND "status" = 'APPROVED'
    AND "effectiveFromAt" IS NOT NULL
    AND "effectiveToAt" IS NULL;

CREATE UNIQUE INDEX IF NOT EXISTS "RCVersion_business_one_scheduled_idx"
  ON "RecipeCostingVersion" ("businessId", "recipeId")
  WHERE "scope" = 'BUSINESS'
    AND "status" = 'APPROVED'
    AND "effectiveFromAt" IS NULL
    AND "scheduledEffectiveAt" IS NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS "RCVersion_outlet_one_scheduled_idx"
  ON "RecipeCostingVersion" ("businessId", "recipeId", "outletId")
  WHERE "scope" = 'OUTLET'
    AND "outletId" IS NOT NULL
    AND "status" = 'APPROVED'
    AND "effectiveFromAt" IS NULL
    AND "scheduledEffectiveAt" IS NOT NULL;

CREATE INDEX IF NOT EXISTS "RCOA_active_outlet_version_idx"
  ON "RecipeCostingOutletAssignment" ("activeOutletVersionId");
CREATE INDEX IF NOT EXISTS "RCED_materialized_version_idx"
  ON "RecipeCostingExchangeDraft" ("materializedVersionId");
CREATE INDEX IF NOT EXISTS "RCVersion_business_recipe_scope_outlet_status_idx"
  ON "RecipeCostingVersion" ("businessId", "recipeId", "scope", "outletId", "status");
CREATE INDEX IF NOT EXISTS "RCVersion_business_recipe_scope_outlet_version_idx"
  ON "RecipeCostingVersion" ("businessId", "recipeId", "scope", "outletId", "versionNo");
CREATE INDEX IF NOT EXISTS "RCVersion_source_version_idx"
  ON "RecipeCostingVersion" ("sourceVersionId");
CREATE INDEX IF NOT EXISTS "RCVersion_source_outlet_idx"
  ON "RecipeCostingVersion" ("sourceOutletId");
CREATE INDEX IF NOT EXISTS "RCVersion_exchange_draft_idx"
  ON "RecipeCostingVersion" ("exchangeDraftId");
CREATE INDEX IF NOT EXISTS "RCVersion_destination_menu_idx"
  ON "RecipeCostingVersion" ("destinationMenuItemId");
CREATE INDEX IF NOT EXISTS "RCIngredient_source_inventory_idx"
  ON "RecipeCostingIngredient" ("sourceInventoryItemId");
CREATE INDEX IF NOT EXISTS "RCIngredient_source_subrecipe_idx"
  ON "RecipeCostingIngredient" ("sourceSubRecipeId");

ALTER TABLE "RecipeCostingVersion"
  DROP CONSTRAINT IF EXISTS "RCVersion_scope_shape_check";
ALTER TABLE "RecipeCostingVersion"
  ADD CONSTRAINT "RCVersion_scope_shape_check"
  CHECK (
    ("scope" = 'BUSINESS' AND "outletId" IS NULL AND "outletVersionNo" IS NULL)
    OR
    ("scope" = 'OUTLET' AND "outletId" IS NOT NULL)
  );

ALTER TABLE "RecipeCostingVersion"
  DROP CONSTRAINT IF EXISTS "RCVersion_outlet_authority_check";
ALTER TABLE "RecipeCostingVersion"
  ADD CONSTRAINT "RCVersion_outlet_authority_check"
  CHECK (
    "scope" <> 'OUTLET'
    OR (
      "outletId" IS NOT NULL
      AND "sourceVersionId" IS NOT NULL
      AND "destinationMenuItemId" IS NOT NULL
      AND "outletProfileMode" IS NOT NULL
    )
  );

ALTER TABLE "RecipeCostingExchangeDraft"
  DROP CONSTRAINT IF EXISTS "RCED_materialized_link_check";
ALTER TABLE "RecipeCostingExchangeDraft"
  ADD CONSTRAINT "RCED_materialized_link_check"
  CHECK (
    "status" <> 'MATERIALIZED'
    OR ("materializedVersionId" IS NOT NULL AND "materializedAt" IS NOT NULL)
  );

ALTER TABLE "RecipeCostingVersion"
  DROP CONSTRAINT IF EXISTS "RCVersion_working_number_check";
ALTER TABLE "RecipeCostingVersion"
  ADD CONSTRAINT "RCVersion_working_number_check"
  CHECK (
    ("status" IN ('DRAFT','SUBMITTED') AND "versionNo" = 0 AND "outletVersionNo" IS NULL)
    OR
    ("status" NOT IN ('DRAFT','SUBMITTED'))
  );

ALTER TABLE "RecipeCostingVersion"
  DROP CONSTRAINT IF EXISTS "RCVersion_outlet_permanent_number_check";
ALTER TABLE "RecipeCostingVersion"
  ADD CONSTRAINT "RCVersion_outlet_permanent_number_check"
  CHECK (
    "scope" <> 'OUTLET'
    OR "status" IN ('DRAFT','SUBMITTED')
    OR ("versionNo" > 0 AND "outletVersionNo" = "versionNo")
  );

ALTER TABLE "RecipeCostingIngredient"
  DROP CONSTRAINT IF EXISTS "RCIngredient_mapping_conversion_check";
ALTER TABLE "RecipeCostingIngredient"
  ADD CONSTRAINT "RCIngredient_mapping_conversion_check"
  CHECK ("mappingConversionFactor" > 0 AND "yieldPercent" > 0 AND "yieldPercent" <= 100);

-- Fail closed if legacy data is not compatible with the new scoped Business authority.
DO $$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM "RecipeCostingVersion"
    WHERE "scope" = 'BUSINESS' AND "outletId" IS NOT NULL
  ) THEN
    RAISE EXCEPTION 'R2B precondition failed: legacy Business version unexpectedly has outletId';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM "RecipeCostingVersion"
    WHERE "status" IN ('DRAFT','SUBMITTED') AND "versionNo" <> 0
  ) THEN
    RAISE EXCEPTION 'R2B precondition failed: working Recipe version owns a permanent number';
  END IF;
END $$;

COMMIT;
