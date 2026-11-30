-- SoftZeno Lane-B RC-MO-2 R2A
-- Professional Recipe Exchange foundation:
-- outlet Menu mapping, exact-version pinning, reusable ingredient bindings,
-- resumable exchange drafts, and repeat cross-outlet configuration.

CREATE TYPE "RecipeCostingOutletProfileMode" AS ENUM (
  'FOLLOW_BUSINESS_STANDARD',
  'PINNED_VERSION',
  'OUTLET_VARIANT'
);

CREATE TYPE "RecipeCostingExchangeStatus" AS ENUM (
  'DRAFT',
  'READY',
  'APPLIED',
  'CANCELLED'
);

ALTER TABLE "RecipeCostingOutletAssignment"
  ADD COLUMN "profileMode" "RecipeCostingOutletProfileMode" NOT NULL DEFAULT 'FOLLOW_BUSINESS_STANDARD',
  ADD COLUMN "outletMenuItemId" TEXT,
  ADD COLUMN "pinnedVersionId" TEXT,
  ADD COLUMN "sourceVersionId" TEXT;

-- Preserve the current operational behavior exactly for installed assignments.
UPDATE "RecipeCostingOutletAssignment" rcoa
SET
  "outletMenuItemId" = r."menuItemId",
  "sourceVersionId" = v."id"
FROM "RecipeCostingRecipe" r
LEFT JOIN "RecipeCostingVersion" v
  ON v."businessId" = r."businessId"
 AND v."recipeId" = r."id"
 AND v."versionNo" = r."currentVersionNo"
WHERE r."businessId" = rcoa."businessId"
  AND r."id" = rcoa."recipeId";

ALTER TABLE "RecipeCostingOutletAssignment"
  ADD CONSTRAINT "RCOA_outlet_menu_item_fkey"
    FOREIGN KEY ("outletMenuItemId") REFERENCES "MenuItem"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "RCOA_pinned_version_fkey"
    FOREIGN KEY ("pinnedVersionId") REFERENCES "RecipeCostingVersion"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "RCOA_source_version_fkey"
    FOREIGN KEY ("sourceVersionId") REFERENCES "RecipeCostingVersion"("id") ON DELETE SET NULL ON UPDATE CASCADE;

CREATE INDEX "RCOA_business_outlet_menu_idx"
  ON "RecipeCostingOutletAssignment"("businessId", "outletId", "outletMenuItemId");
CREATE INDEX "RCOA_business_outlet_mode_idx"
  ON "RecipeCostingOutletAssignment"("businessId", "outletId", "profileMode");
CREATE INDEX "RCOA_pinned_version_idx"
  ON "RecipeCostingOutletAssignment"("pinnedVersionId");

CREATE TABLE "RecipeCostingIngredientBinding" (
  "id" TEXT NOT NULL,
  "businessId" TEXT NOT NULL,
  "outletId" TEXT NOT NULL,
  "sourceInventoryItemId" TEXT NOT NULL,
  "destinationInventoryItemId" TEXT NOT NULL,
  "conversionFactor" DECIMAL(18,8) NOT NULL DEFAULT 1,
  "yieldPercent" DECIMAL(9,4) NOT NULL DEFAULT 100,
  "note" TEXT,
  "isActive" BOOLEAN NOT NULL DEFAULT true,
  "recordVersion" INTEGER NOT NULL DEFAULT 1,
  "confirmedByUserId" TEXT,
  "confirmedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "RecipeCostingIngredientBinding_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "RCIB_business_fkey" FOREIGN KEY ("businessId") REFERENCES "Business"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "RCIB_outlet_fkey" FOREIGN KEY ("outletId") REFERENCES "Outlet"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "RCIB_source_item_fkey" FOREIGN KEY ("sourceInventoryItemId") REFERENCES "InventoryItem"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "RCIB_destination_item_fkey" FOREIGN KEY ("destinationInventoryItemId") REFERENCES "InventoryItem"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

CREATE UNIQUE INDEX "RCIB_business_outlet_source_key"
  ON "RecipeCostingIngredientBinding"("businessId", "outletId", "sourceInventoryItemId");
CREATE INDEX "RCIB_business_outlet_active_idx"
  ON "RecipeCostingIngredientBinding"("businessId", "outletId", "isActive");
CREATE INDEX "RCIB_destination_item_idx"
  ON "RecipeCostingIngredientBinding"("destinationInventoryItemId");

CREATE TABLE "RecipeCostingExchangeDraft" (
  "id" TEXT NOT NULL,
  "businessId" TEXT NOT NULL,
  "recipeId" TEXT NOT NULL,
  "sourceOutletId" TEXT NOT NULL,
  "targetOutletId" TEXT NOT NULL,
  "sourceVersionId" TEXT NOT NULL,
  "destinationMenuItemId" TEXT,
  "profileMode" "RecipeCostingOutletProfileMode" NOT NULL DEFAULT 'PINNED_VERSION',
  "status" "RecipeCostingExchangeStatus" NOT NULL DEFAULT 'DRAFT',
  "ingredientMappings" JSONB NOT NULL DEFAULT '[]'::jsonb,
  "reason" TEXT,
  "recordVersion" INTEGER NOT NULL DEFAULT 1,
  "createdByUserId" TEXT,
  "updatedByUserId" TEXT,
  "appliedAt" TIMESTAMPTZ(3),
  "cancelledAt" TIMESTAMPTZ(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "RecipeCostingExchangeDraft_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "RCED_business_fkey" FOREIGN KEY ("businessId") REFERENCES "Business"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "RCED_recipe_fkey" FOREIGN KEY ("recipeId") REFERENCES "RecipeCostingRecipe"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "RCED_source_outlet_fkey" FOREIGN KEY ("sourceOutletId") REFERENCES "Outlet"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "RCED_target_outlet_fkey" FOREIGN KEY ("targetOutletId") REFERENCES "Outlet"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "RCED_source_version_fkey" FOREIGN KEY ("sourceVersionId") REFERENCES "RecipeCostingVersion"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "RCED_destination_menu_fkey" FOREIGN KEY ("destinationMenuItemId") REFERENCES "MenuItem"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

CREATE INDEX "RCED_business_target_status_idx"
  ON "RecipeCostingExchangeDraft"("businessId", "targetOutletId", "status");
CREATE INDEX "RCED_business_recipe_target_idx"
  ON "RecipeCostingExchangeDraft"("businessId", "recipeId", "targetOutletId");
CREATE INDEX "RCED_source_outlet_idx"
  ON "RecipeCostingExchangeDraft"("sourceOutletId");
CREATE INDEX "RCED_source_version_idx"
  ON "RecipeCostingExchangeDraft"("sourceVersionId");

-- At most one resumable exchange setup per Recipe/current outlet.
CREATE UNIQUE INDEX "RCED_open_business_recipe_target_key"
  ON "RecipeCostingExchangeDraft"("businessId", "recipeId", "targetOutletId")
  WHERE "status" IN ('DRAFT', 'READY');

-- Database-level sanity checks for governed mapping math.
ALTER TABLE "RecipeCostingIngredientBinding"
  ADD CONSTRAINT "RCIB_conversion_factor_positive" CHECK ("conversionFactor" > 0),
  ADD CONSTRAINT "RCIB_yield_percent_valid" CHECK ("yieldPercent" > 0 AND "yieldPercent" <= 100);
