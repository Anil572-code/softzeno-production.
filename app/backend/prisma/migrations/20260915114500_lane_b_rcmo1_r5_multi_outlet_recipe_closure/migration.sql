-- SOFTZENO LANE-B RC-MO-1 R5
-- Recipe outlet reuse + explicit outlet assignment + immutable costing scope provenance.
-- Additive only. Existing Recipe lifecycle/history is preserved.

CREATE TYPE "RecipeCostingSnapshotScope" AS ENUM ('BUSINESS', 'OUTLET');

CREATE TABLE "RecipeCostingOutletAssignment" (
  "id" TEXT NOT NULL,
  "businessId" TEXT NOT NULL,
  "recipeId" TEXT NOT NULL,
  "outletId" TEXT NOT NULL,
  "isActive" BOOLEAN NOT NULL DEFAULT true,
  "recordVersion" INTEGER NOT NULL DEFAULT 1,
  "sourceOutletId" TEXT,
  "assignedByUserId" TEXT,
  "assignedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "unassignedAt" TIMESTAMPTZ(3),
  "unassignedByUserId" TEXT,
  "unassignReason" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "RecipeCostingOutletAssignment_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "RCOA_business_recipe_outlet_key" UNIQUE ("businessId", "recipeId", "outletId"),
  CONSTRAINT "RCOA_business_fk" FOREIGN KEY ("businessId") REFERENCES "Business"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "RCOA_recipe_fk" FOREIGN KEY ("recipeId") REFERENCES "RecipeCostingRecipe"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "RCOA_outlet_fk" FOREIGN KEY ("outletId") REFERENCES "Outlet"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "RCOA_source_outlet_fk" FOREIGN KEY ("sourceOutletId") REFERENCES "Outlet"("id") ON DELETE SET NULL ON UPDATE CASCADE
);

CREATE INDEX "RCOA_business_outlet_active_idx"
  ON "RecipeCostingOutletAssignment"("businessId", "outletId", "isActive");
CREATE INDEX "RCOA_recipe_idx"
  ON "RecipeCostingOutletAssignment"("recipeId");
CREATE INDEX "RCOA_source_outlet_idx"
  ON "RecipeCostingOutletAssignment"("sourceOutletId");

-- Compatibility preservation only: every Recipe that was already reachable through
-- an outlet Menu assignment is explicitly recorded as in-use by that outlet.
-- This does NOT copy Recipe masters, Recipe versions, inventory, stock or costing history.
INSERT INTO "RecipeCostingOutletAssignment" (
  "id", "businessId", "recipeId", "outletId", "isActive", "recordVersion",
  "sourceOutletId", "assignedByUserId", "assignedAt", "createdAt", "updatedAt"
)
SELECT
  'rcmo1_' || substr(md5(r."businessId" || ':' || r."id" || ':' || moa."outletId"), 1, 24),
  r."businessId",
  r."id",
  moa."outletId",
  true,
  1,
  NULL,
  NULL,
  CURRENT_TIMESTAMP,
  CURRENT_TIMESTAMP,
  CURRENT_TIMESTAMP
FROM "RecipeCostingRecipe" r
JOIN "MenuItemOutletAssignment" moa
  ON moa."businessId" = r."businessId"
 AND moa."menuItemId" = r."menuItemId"
ON CONFLICT ("businessId", "recipeId", "outletId") DO NOTHING;

ALTER TABLE "RecipeCostingSnapshot"
  ADD COLUMN "scope" "RecipeCostingSnapshotScope" NOT NULL DEFAULT 'BUSINESS',
  ADD COLUMN "outletId" TEXT,
  ADD COLUMN "menuItemId" TEXT;

-- Historical snapshots were produced by the pre-RC-MO-1 Business analytical approval path.
-- Preserve those rows as BUSINESS evidence. Only stable Menu identity is backfilled.
UPDATE "RecipeCostingSnapshot" s
SET "menuItemId" = r."menuItemId"
FROM "RecipeCostingRecipe" r
WHERE r."id" = s."recipeId"
  AND r."businessId" = s."businessId"
  AND s."menuItemId" IS NULL;

DO $$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM "RecipeCostingSnapshot"
    WHERE "menuItemId" IS NULL
  ) THEN
    RAISE EXCEPTION 'RC-MO-1 cannot prove Menu identity for one or more historical RecipeCostingSnapshot rows';
  END IF;
END $$;

ALTER TABLE "RecipeCostingSnapshot"
  ALTER COLUMN "menuItemId" SET NOT NULL;

ALTER TABLE "RecipeCostingSnapshot"
  ADD CONSTRAINT "RCS_scope_outlet_ck"
  CHECK (
    ("scope" = 'BUSINESS' AND "outletId" IS NULL)
    OR
    ("scope" = 'OUTLET' AND "outletId" IS NOT NULL)
  );

CREATE INDEX "RCS_business_recipe_scope_outlet_at_idx"
  ON "RecipeCostingSnapshot"("businessId", "recipeId", "scope", "outletId", "calculatedAt");
CREATE INDEX "RCS_business_version_scope_outlet_idx"
  ON "RecipeCostingSnapshot"("businessId", "recipeVersionId", "scope", "outletId");
CREATE INDEX "RecipeCostingSnapshot_menuItemId_idx"
  ON "RecipeCostingSnapshot"("menuItemId");
