BEGIN;

ALTER TABLE "RecipeCostingVersion"
  ADD COLUMN IF NOT EXISTS "lastEditedByUserId" TEXT;

ALTER TABLE "RecipeCostingIngredient"
  ADD COLUMN IF NOT EXISTS "subRecipeVersionId" TEXT;

-- Recover the strongest available historical maker identity from the existing
-- audit trail. When a version has never been updated, its creator is its last
-- known editor by definition.
UPDATE "RecipeCostingVersion" v
SET "lastEditedByUserId" = COALESCE(
  (
    SELECT a."actorUserId"
    FROM "RecipeCostingAuditEvent" a
    WHERE a."businessId" = v."businessId"
      AND a."versionId" = v."id"
      AND a."action" = 'VERSION_UPDATED'
      AND a."actorUserId" IS NOT NULL
    ORDER BY a."createdAt" DESC, a."id" DESC
    LIMIT 1
  ),
  v."createdByUserId"
)
WHERE v."lastEditedByUserId" IS NULL;

CREATE INDEX IF NOT EXISTS "RecipeCostingIngredient_subRecipeVersionId_idx"
  ON "RecipeCostingIngredient"("subRecipeVersionId");

-- Freeze the CURRENT pre-RC1A dependency resolution for every historical
-- non-draft sub-recipe row. This does not claim to reconstruct the version
-- used at the original historical approval time; it prevents any further
-- dependency drift from the installation point forward.
WITH resolved AS (
  SELECT
    i."id" AS ingredient_id,
    (
      SELECT sv."id"
      FROM "RecipeCostingVersion" sv
      WHERE sv."businessId" = i."businessId"
        AND sv."recipeId" = i."subRecipeId"
        AND sv."status" = 'APPROVED'
      ORDER BY sv."versionNo" DESC
      LIMIT 1
    ) AS pinned_version_id
  FROM "RecipeCostingIngredient" i
  JOIN "RecipeCostingVersion" parent
    ON parent."id" = i."recipeVersionId"
   AND parent."businessId" = i."businessId"
  WHERE i."componentType" = 'SUB_RECIPE'
    AND i."subRecipeVersionId" IS NULL
    AND parent."status" IN ('SUBMITTED','APPROVED','RETIRED')
)
UPDATE "RecipeCostingIngredient" i
SET "subRecipeVersionId" = resolved.pinned_version_id,
    "updatedAt" = CURRENT_TIMESTAMP
FROM resolved
WHERE i."id" = resolved.ingredient_id
  AND resolved.pinned_version_id IS NOT NULL;

DO $$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM "RecipeCostingIngredient" i
    JOIN "RecipeCostingVersion" parent
      ON parent."id" = i."recipeVersionId"
     AND parent."businessId" = i."businessId"
    WHERE i."componentType" = 'SUB_RECIPE'
      AND parent."status" IN ('SUBMITTED','APPROVED','RETIRED')
      AND i."subRecipeVersionId" IS NULL
  ) THEN
    RAISE EXCEPTION
      'RC1A preflight failed: a historical non-draft sub-recipe dependency has no approved version to freeze';
  END IF;
END $$;

INSERT INTO "RecipeCostingAuditEvent"
  ("id","businessId","recipeId","versionId","action","actorUserId",
   "reason","metadata","createdAt")
SELECT
  'rc1a_dep_' || substr(md5(parent."businessId" || ':' || parent."id"), 1, 20),
  parent."businessId",
  parent."recipeId",
  parent."id",
  'RC1A_LEGACY_DEPENDENCY_FREEZE',
  NULL,
  'RC1A froze the dependency versions that the pre-RC1A runtime resolved at migration time; original historical dependency provenance was not reconstructed.',
  jsonb_build_object(
    'migration','20260904041500_lane_b_rc1a_recipe_dependency_governance',
    'semantics','CURRENT_RESOLUTION_FREEZE_BASELINE',
    'pinnedSubRecipeCount',COUNT(i."id")
  ),
  CURRENT_TIMESTAMP
FROM "RecipeCostingVersion" parent
JOIN "RecipeCostingIngredient" i
  ON i."businessId" = parent."businessId"
 AND i."recipeVersionId" = parent."id"
WHERE parent."status" IN ('SUBMITTED','APPROVED','RETIRED')
  AND i."componentType" = 'SUB_RECIPE'
  AND i."subRecipeVersionId" IS NOT NULL
GROUP BY parent."businessId", parent."recipeId", parent."id"
ON CONFLICT ("id") DO NOTHING;

COMMIT;
