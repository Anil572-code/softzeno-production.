-- SoftZeno Lane-B RC-2B-R8
-- Approved-Version Authority + Draft Workspace Governance
-- Public Recipe version numbers are allocated only on approval.
-- Working DRAFT/SUBMITTED rows use versionNo = 0 and never enter permanent version history.
-- Unapproved CANCELLED draft rows are reduced to audit evidence and removed.

BEGIN;

-- Fail closed if legacy data violates the one-working-draft authority.
DO $$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM "RecipeCostingVersion"
    WHERE "status" IN ('DRAFT','SUBMITTED')
    GROUP BY "businessId", "recipeId"
    HAVING COUNT(*) > 1
  ) THEN
    RAISE EXCEPTION 'RC2B-R8 precondition failed: more than one working DRAFT/SUBMITTED row exists for a recipe';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM "RecipeCostingVersion"
    WHERE "versionNo" = 0
      AND "status" NOT IN ('DRAFT','SUBMITTED')
  ) THEN
    RAISE EXCEPTION 'RC2B-R8 precondition failed: versionNo 0 is already used by a non-working Recipe version';
  END IF;
END $$;

-- Preserve a lightweight audit marker for legacy cancelled drafts before removing their full payload.
UPDATE "RecipeCostingAuditEvent" a
SET "metadata" = COALESCE(a."metadata", '{}'::jsonb) || jsonb_build_object(
      'rc2bR8LegacyDraftPurged', true,
      'legacyInternalVersionNo', v."versionNo",
      'approvedVersion', false
    )
FROM "RecipeCostingVersion" v
WHERE a."versionId" = v."id"
  AND a."businessId" = v."businessId"
  AND v."status" = 'CANCELLED'
  AND v."approvedAt" IS NULL;

DELETE FROM "RecipeCostingSnapshot" s
USING "RecipeCostingVersion" v
WHERE s."businessId" = v."businessId"
  AND s."recipeVersionId" = v."id"
  AND v."status" = 'CANCELLED'
  AND v."approvedAt" IS NULL;

DELETE FROM "RecipeCostingIngredient" i
USING "RecipeCostingVersion" v
WHERE i."businessId" = v."businessId"
  AND i."recipeVersionId" = v."id"
  AND v."status" = 'CANCELLED'
  AND v."approvedAt" IS NULL;

DELETE FROM "RecipeCostingVersion"
WHERE "status" = 'CANCELLED'
  AND "approvedAt" IS NULL;

-- Cost previews for unreleased working material are transient. Only approved
-- Recipe Versions may retain immutable costing snapshots.
DELETE FROM "RecipeCostingSnapshot" s
USING "RecipeCostingVersion" v
WHERE s."businessId" = v."businessId"
  AND s."recipeVersionId" = v."id"
  AND v."status" IN ('DRAFT','SUBMITTED')
  AND v."approvedAt" IS NULL;

-- Working material is deliberately unversioned. 0 is an internal workspace sentinel,
-- never a public Recipe Version number.
UPDATE "RecipeCostingVersion"
SET "versionNo" = 0,
    "updatedAt" = CURRENT_TIMESTAMP
WHERE "status" IN ('DRAFT','SUBMITTED')
  AND "versionNo" <> 0;

-- Remove unreleased empty Recipe masters that only existed to hold now-purged abandoned drafts.
-- Audit events intentionally remain as lightweight governance evidence.
WITH unreleased AS (
  SELECT r."id", r."businessId", r."menuItemId"
  FROM "RecipeCostingRecipe" r
  WHERE r."currentVersionNo" IS NULL
    AND NOT EXISTS (
      SELECT 1
      FROM "RecipeCostingVersion" v
      WHERE v."businessId" = r."businessId"
        AND v."recipeId" = r."id"
    )
)
UPDATE "InventoryRecipeIngredient" iri
SET "isActive" = false,
    "updatedAt" = CURRENT_TIMESTAMP
FROM unreleased u
WHERE iri."businessId" = u."businessId"
  AND iri."menuItemId" = u."menuItemId"
  AND iri."isActive" = true;

DELETE FROM "RecipeCostingRecipe" r
WHERE r."currentVersionNo" IS NULL
  AND NOT EXISTS (
    SELECT 1
    FROM "RecipeCostingVersion" v
    WHERE v."businessId" = r."businessId"
      AND v."recipeId" = r."id"
  );

-- Current pointer is allowed to reference only a permanent approved/effective history row.
UPDATE "RecipeCostingRecipe" r
SET "currentVersionNo" = NULL,
    "updatedAt" = CURRENT_TIMESTAMP
WHERE r."currentVersionNo" IS NOT NULL
  AND NOT EXISTS (
    SELECT 1
    FROM "RecipeCostingVersion" v
    WHERE v."businessId" = r."businessId"
      AND v."recipeId" = r."id"
      AND v."versionNo" = r."currentVersionNo"
      AND v."versionNo" > 0
      AND v."status" IN ('APPROVED','RETIRED')
  );

-- Final data contract checks.
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM "RecipeCostingVersion"
    WHERE "status" IN ('DRAFT','SUBMITTED') AND "versionNo" <> 0
  ) THEN
    RAISE EXCEPTION 'RC2B-R8 certification failed: working draft owns a public version number';
  END IF;

  IF EXISTS (
    SELECT 1 FROM "RecipeCostingVersion"
    WHERE "versionNo" = 0 AND "status" NOT IN ('DRAFT','SUBMITTED')
  ) THEN
    RAISE EXCEPTION 'RC2B-R8 certification failed: permanent version uses working-draft sentinel 0';
  END IF;

  IF EXISTS (
    SELECT 1 FROM "RecipeCostingVersion"
    WHERE "status" = 'CANCELLED' AND "approvedAt" IS NULL
  ) THEN
    RAISE EXCEPTION 'RC2B-R8 certification failed: full cancelled unapproved draft record remains';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM "RecipeCostingSnapshot" s
    JOIN "RecipeCostingVersion" v
      ON v."businessId" = s."businessId"
     AND v."id" = s."recipeVersionId"
    WHERE v."status" IN ('DRAFT','SUBMITTED')
  ) THEN
    RAISE EXCEPTION 'RC2B-R8 certification failed: working draft owns an immutable costing snapshot';
  END IF;
END $$;

COMMIT;
