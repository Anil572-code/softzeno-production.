-- SoftZeno Lane-B RC-2B-R4
-- Exact Effective-Time + Automatic Activation Authority
-- Canonical timestamp fields use TIMESTAMPTZ(3); legacy DATE fields remain for compatibility.

ALTER TABLE "RecipeCostingVersion"
  ADD COLUMN "scheduledEffectiveAt" TIMESTAMPTZ(3),
  ADD COLUMN "effectiveFromAt" TIMESTAMPTZ(3),
  ADD COLUMN "effectiveToAt" TIMESTAMPTZ(3),
  ADD COLUMN "activationAttemptCount" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN "activationLastAttemptAt" TIMESTAMPTZ(3),
  ADD COLUMN "activationError" TEXT;

-- Fail closed when a Recipe business cannot resolve the same outlet calendar
-- authority used operationally by SoftZeno. Existing date-only lifecycle rows
-- must not be guessed into canonical instants without timezone/cutoff authority.
DO $$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM "RecipeCostingVersion" v
    WHERE (
      v."scheduledEffectiveDate" IS NOT NULL
      OR v."effectiveFrom" IS NOT NULL
      OR v."effectiveTo" IS NOT NULL
    )
    AND NOT EXISTS (
      SELECT 1
      FROM (
        SELECT o."timezone", o."defaultCutoffTime"
        FROM "Outlet" o
        WHERE o."businessId" = v."businessId"
          AND o."status" = 'ACTIVE'
        ORDER BY o."isDefault" DESC, o."sortOrder" ASC, o."createdAt" ASC
        LIMIT 1
      ) chosen
      WHERE COALESCE(NULLIF(BTRIM(chosen."timezone"), ''), '') <> ''
        AND EXISTS (
          SELECT 1 FROM pg_timezone_names z
          WHERE z.name = chosen."timezone"
        )
        AND COALESCE(NULLIF(BTRIM(chosen."defaultCutoffTime"), ''), '') ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'
    )
  ) THEN
    RAISE EXCEPTION 'RC-2B-R4 preflight: Recipe lifecycle rows exist without valid active Outlet timezone/cutoff authority';
  END IF;
END $$;

WITH ranked_authority AS (
  SELECT
    o."businessId",
    o."timezone",
    o."defaultCutoffTime",
    ROW_NUMBER() OVER (
      PARTITION BY o."businessId"
      ORDER BY o."isDefault" DESC, o."sortOrder" ASC, o."createdAt" ASC
    ) AS rn
  FROM "Outlet" o
  WHERE o."status" = 'ACTIVE'
), authority AS (
  SELECT "businessId", "timezone", "defaultCutoffTime"
  FROM ranked_authority
  WHERE rn = 1
)
UPDATE "RecipeCostingVersion" v
SET "scheduledEffectiveAt" =
  ((v."scheduledEffectiveDate"::date + a."defaultCutoffTime"::time) AT TIME ZONE a."timezone")
FROM authority a
WHERE a."businessId" = v."businessId"
  AND v."scheduledEffectiveDate" IS NOT NULL
  AND v."scheduledEffectiveAt" IS NULL;

WITH ranked_authority AS (
  SELECT
    o."businessId",
    o."timezone",
    o."defaultCutoffTime",
    ROW_NUMBER() OVER (
      PARTITION BY o."businessId"
      ORDER BY o."isDefault" DESC, o."sortOrder" ASC, o."createdAt" ASC
    ) AS rn
  FROM "Outlet" o
  WHERE o."status" = 'ACTIVE'
), authority AS (
  SELECT "businessId", "timezone", "defaultCutoffTime"
  FROM ranked_authority
  WHERE rn = 1
)
UPDATE "RecipeCostingVersion" v
SET "effectiveFromAt" =
  ((v."effectiveFrom"::date + a."defaultCutoffTime"::time) AT TIME ZONE a."timezone")
FROM authority a
WHERE a."businessId" = v."businessId"
  AND v."effectiveFrom" IS NOT NULL
  AND v."effectiveFromAt" IS NULL;

-- Legacy effectiveTo DATE was inclusive. Convert it to the exclusive exact
-- boundary at the following business-day cutoff.
WITH ranked_authority AS (
  SELECT
    o."businessId",
    o."timezone",
    o."defaultCutoffTime",
    ROW_NUMBER() OVER (
      PARTITION BY o."businessId"
      ORDER BY o."isDefault" DESC, o."sortOrder" ASC, o."createdAt" ASC
    ) AS rn
  FROM "Outlet" o
  WHERE o."status" = 'ACTIVE'
), authority AS (
  SELECT "businessId", "timezone", "defaultCutoffTime"
  FROM ranked_authority
  WHERE rn = 1
)
UPDATE "RecipeCostingVersion" v
SET "effectiveToAt" =
  ((v."effectiveTo"::date + 1 + a."defaultCutoffTime"::time) AT TIME ZONE a."timezone")
FROM authority a
WHERE a."businessId" = v."businessId"
  AND v."effectiveTo" IS NOT NULL
  AND v."effectiveToAt" IS NULL;

DO $$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM "RecipeCostingVersion"
    WHERE "activationAttemptCount" < 0
  ) THEN
    RAISE EXCEPTION 'RC-2B-R4 preflight: negative activation attempt count detected';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM "RecipeCostingVersion"
    WHERE "effectiveToAt" IS NOT NULL
      AND ("effectiveFromAt" IS NULL OR "effectiveToAt" <= "effectiveFromAt")
  ) THEN
    RAISE EXCEPTION 'RC-2B-R4 preflight: invalid exact effective interval detected';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM "RecipeCostingVersion"
    WHERE "status" = 'APPROVED'
      AND "effectiveFromAt" IS NULL
      AND "scheduledEffectiveAt" IS NULL
  ) THEN
    RAISE EXCEPTION 'RC-2B-R4 preflight: approved version has neither current nor scheduled exact-time authority';
  END IF;

  IF EXISTS (
    SELECT "businessId", "recipeId"
    FROM "RecipeCostingVersion"
    WHERE "status" = 'APPROVED'
      AND "effectiveFromAt" IS NOT NULL
      AND "effectiveToAt" IS NULL
    GROUP BY "businessId", "recipeId"
    HAVING COUNT(*) > 1
  ) THEN
    RAISE EXCEPTION 'RC-2B-R4 preflight: multiple current approved versions detected';
  END IF;

  IF EXISTS (
    SELECT "businessId", "recipeId"
    FROM "RecipeCostingVersion"
    WHERE "status" = 'APPROVED'
      AND "effectiveFromAt" IS NULL
      AND "scheduledEffectiveAt" IS NOT NULL
    GROUP BY "businessId", "recipeId"
    HAVING COUNT(*) > 1
  ) THEN
    RAISE EXCEPTION 'RC-2B-R4 preflight: multiple scheduled approved versions detected';
  END IF;
END $$;

ALTER TABLE "RecipeCostingVersion"
  ADD CONSTRAINT "RCVersion_activation_attempt_count_chk"
    CHECK ("activationAttemptCount" >= 0),
  ADD CONSTRAINT "RCVersion_exact_effective_interval_chk"
    CHECK (
      "effectiveToAt" IS NULL
      OR (
        "effectiveFromAt" IS NOT NULL
        AND "effectiveToAt" > "effectiveFromAt"
      )
    ),
  ADD CONSTRAINT "RCVersion_approved_exact_authority_chk"
    CHECK (
      "status" <> 'APPROVED'
      OR "effectiveFromAt" IS NOT NULL
      OR "scheduledEffectiveAt" IS NOT NULL
    );

CREATE INDEX "RCVersion_business_status_scheduled_at_idx"
  ON "RecipeCostingVersion" ("businessId", "status", "scheduledEffectiveAt");

CREATE INDEX "RCVersion_business_recipe_effective_at_idx"
  ON "RecipeCostingVersion" ("businessId", "recipeId", "effectiveFromAt", "effectiveToAt");

CREATE UNIQUE INDEX "RCVersion_one_current_per_recipe_uidx"
  ON "RecipeCostingVersion" ("businessId", "recipeId")
  WHERE "status" = 'APPROVED'
    AND "effectiveFromAt" IS NOT NULL
    AND "effectiveToAt" IS NULL;

CREATE UNIQUE INDEX "RCVersion_one_scheduled_per_recipe_uidx"
  ON "RecipeCostingVersion" ("businessId", "recipeId")
  WHERE "status" = 'APPROVED'
    AND "effectiveFromAt" IS NULL
    AND "scheduledEffectiveAt" IS NOT NULL;
