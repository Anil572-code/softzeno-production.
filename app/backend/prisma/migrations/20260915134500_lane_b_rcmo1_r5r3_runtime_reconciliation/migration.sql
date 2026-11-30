-- SOFTZENO LANE-B RC-MO-1 R5-R3
-- Runtime reconciliation + explicit Recipe outlet assignment provenance.
--
-- Purpose:
-- 1. Distinguish deliberate current-outlet Recipe usage from the conservative R5 legacy backfill.
-- 2. Retain one deterministic legacy operational outlet per pre-R5 Recipe.
-- 3. Deactivate compatibility-only duplicate outlet assignments so Add From Another Outlet becomes meaningful.
-- 4. Preserve Recipe identity, versions, Menu authority, Inventory authority, snapshots and history.

CREATE TYPE "RecipeCostingOutletAssignmentOrigin" AS ENUM (
  'CREATED_IN_OUTLET',
  'REUSED_FROM_OUTLET',
  'LEGACY_RETAINED',
  'LEGACY_COMPATIBILITY'
);

ALTER TABLE "RecipeCostingOutletAssignment"
  ADD COLUMN "origin" "RecipeCostingOutletAssignmentOrigin" NOT NULL DEFAULT 'LEGACY_COMPATIBILITY';

-- Classify any deliberate assignments created after R5 installation before this reconciliation.
UPDATE "RecipeCostingOutletAssignment"
SET "origin" = CASE
  WHEN "sourceOutletId" IS NOT NULL THEN 'REUSED_FROM_OUTLET'::"RecipeCostingOutletAssignmentOrigin"
  WHEN "assignedByUserId" IS NOT NULL AND "id" NOT LIKE 'rcmo1_%'
    THEN 'CREATED_IN_OUTLET'::"RecipeCostingOutletAssignmentOrigin"
  ELSE 'LEGACY_COMPATIBILITY'::"RecipeCostingOutletAssignmentOrigin"
END;

-- If a Recipe already has a deliberate active assignment, compatibility-only rows are no longer authority.
UPDATE "RecipeCostingOutletAssignment" legacy
SET
  "isActive" = false,
  "recordVersion" = legacy."recordVersion" + 1,
  "unassignedAt" = CURRENT_TIMESTAMP,
  "unassignedByUserId" = NULL,
  "unassignReason" = 'RC-MO-1 R5-R3 legacy compatibility reconciliation: superseded by an explicit Recipe outlet assignment.',
  "updatedAt" = CURRENT_TIMESTAMP
WHERE legacy."origin" = 'LEGACY_COMPATIBILITY'
  AND legacy."isActive" = true
  AND EXISTS (
    SELECT 1
    FROM "RecipeCostingOutletAssignment" explicit_assignment
    WHERE explicit_assignment."businessId" = legacy."businessId"
      AND explicit_assignment."recipeId" = legacy."recipeId"
      AND explicit_assignment."isActive" = true
      AND explicit_assignment."origin" IN ('CREATED_IN_OUTLET', 'REUSED_FROM_OUTLET')
  );

-- For Recipes that only have R5 compatibility rows, retain one deterministic operational outlet.
-- Priority: Business default outlet -> currently available Menu assignment -> oldest Menu assignment -> outlet ordering.
WITH ranked_legacy AS (
  SELECT
    rcoa."id",
    ROW_NUMBER() OVER (
      PARTITION BY rcoa."businessId", rcoa."recipeId"
      ORDER BY
        CASE WHEN o."isDefault" = true THEN 0 ELSE 1 END,
        CASE WHEN moa."isAvailable" = true THEN 0 ELSE 1 END,
        moa."createdAt" ASC NULLS LAST,
        o."sortOrder" ASC,
        o."createdAt" ASC,
        rcoa."outletId" ASC
    ) AS rn
  FROM "RecipeCostingOutletAssignment" rcoa
  JOIN "RecipeCostingRecipe" r
    ON r."id" = rcoa."recipeId"
   AND r."businessId" = rcoa."businessId"
  JOIN "Outlet" o
    ON o."id" = rcoa."outletId"
   AND o."businessId" = rcoa."businessId"
  LEFT JOIN "MenuItemOutletAssignment" moa
    ON moa."businessId" = r."businessId"
   AND moa."menuItemId" = r."menuItemId"
   AND moa."outletId" = rcoa."outletId"
  WHERE rcoa."origin" = 'LEGACY_COMPATIBILITY'
    AND rcoa."isActive" = true
)
UPDATE "RecipeCostingOutletAssignment" rcoa
SET
  "origin" = 'LEGACY_RETAINED',
  "updatedAt" = CURRENT_TIMESTAMP
FROM ranked_legacy ranked
WHERE ranked."id" = rcoa."id"
  AND ranked.rn = 1;

-- Remaining active compatibility rows are duplicate preservation rows, not deliberate outlet usage.
UPDATE "RecipeCostingOutletAssignment"
SET
  "isActive" = false,
  "recordVersion" = "recordVersion" + 1,
  "unassignedAt" = CURRENT_TIMESTAMP,
  "unassignedByUserId" = NULL,
  "unassignReason" = 'RC-MO-1 R5-R3 legacy compatibility reconciliation: retained one deterministic operational outlet; re-add this Recipe through Add From Another Outlet when required.',
  "updatedAt" = CURRENT_TIMESTAMP
WHERE "origin" = 'LEGACY_COMPATIBILITY'
  AND "isActive" = true;

ALTER TABLE "RecipeCostingOutletAssignment"
  ALTER COLUMN "origin" SET DEFAULT 'CREATED_IN_OUTLET';

CREATE INDEX "RCOA_business_outlet_origin_active_idx"
  ON "RecipeCostingOutletAssignment"("businessId", "outletId", "origin", "isActive");

-- Record an immutable system audit event for every Recipe touched by compatibility reconciliation.
INSERT INTO "RecipeCostingAuditEvent" (
  "id",
  "businessId",
  "recipeId",
  "versionId",
  "action",
  "actorUserId",
  "reason",
  "before",
  "after",
  "metadata",
  "createdAt"
)
SELECT
  'r5r3_' || substr(md5(rcoa."businessId" || ':' || rcoa."recipeId"), 1, 24),
  rcoa."businessId",
  rcoa."recipeId",
  NULL,
  'RECIPE_OUTLET_COMPATIBILITY_RECONCILED',
  NULL,
  'R5 compatibility assignments reconciled into explicit outlet operational authority.',
  NULL,
  jsonb_build_object(
    'retainedOutletIds', COALESCE(
      jsonb_agg(rcoa."outletId") FILTER (WHERE rcoa."origin" = 'LEGACY_RETAINED' AND rcoa."isActive" = true),
      '[]'::jsonb
    ),
    'deactivatedCompatibilityOutletIds', COALESCE(
      jsonb_agg(rcoa."outletId") FILTER (
        WHERE rcoa."origin" = 'LEGACY_COMPATIBILITY'
          AND rcoa."isActive" = false
          AND rcoa."unassignReason" LIKE 'RC-MO-1 R5-R3 legacy compatibility reconciliation:%'
      ),
      '[]'::jsonb
    )
  ),
  jsonb_build_object(
    'authority', 'LANE_B_RECIPE_OUTLET_ASSIGNMENT',
    'reconciliation', 'RC_MO_1_R5_R3',
    'retentionRule', 'DEFAULT_OUTLET_THEN_AVAILABLE_MENU_THEN_OLDEST_MENU_ASSIGNMENT',
    'recipeIdentityChanged', false,
    'menuAuthorityChanged', false,
    'inventoryAuthorityChanged', false,
    'costingHistoryChanged', false
  ),
  CURRENT_TIMESTAMP
FROM "RecipeCostingOutletAssignment" rcoa
WHERE rcoa."origin" = 'LEGACY_RETAINED'
   OR (
     rcoa."origin" = 'LEGACY_COMPATIBILITY'
     AND rcoa."isActive" = false
     AND rcoa."unassignReason" LIKE 'RC-MO-1 R5-R3 legacy compatibility reconciliation:%'
   )
GROUP BY rcoa."businessId", rcoa."recipeId"
ON CONFLICT ("id") DO NOTHING;

DO $$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM "RecipeCostingOutletAssignment"
    WHERE "origin" = 'LEGACY_COMPATIBILITY'
      AND "isActive" = true
  ) THEN
    RAISE EXCEPTION 'RC-MO-1 R5-R3 reconciliation left active LEGACY_COMPATIBILITY Recipe outlet assignments';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM "RecipeCostingOutletAssignment"
    WHERE "origin" = 'REUSED_FROM_OUTLET'
      AND "isActive" = true
      AND "sourceOutletId" IS NULL
  ) THEN
    RAISE EXCEPTION 'RC-MO-1 R5-R3 found REUSED_FROM_OUTLET assignment without source outlet provenance';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM "RecipeCostingOutletAssignment"
    WHERE "origin" = 'LEGACY_RETAINED'
      AND "isActive" = true
    GROUP BY "businessId", "recipeId"
    HAVING COUNT(*) > 1
  ) THEN
    RAISE EXCEPTION 'RC-MO-1 R5-R3 retained more than one legacy operational outlet for a Recipe';
  END IF;
END $$;
