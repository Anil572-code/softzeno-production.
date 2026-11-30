BEGIN;

CREATE TYPE "RecipeCostingRecipeStatus" AS ENUM ('DRAFT','ACTIVE','ARCHIVED');
CREATE TYPE "RecipeCostingVersionStatus" AS ENUM ('DRAFT','SUBMITTED','APPROVED','RETIRED');
CREATE TYPE "RecipeCostingComponentType" AS ENUM ('INVENTORY_ITEM','SUB_RECIPE');

CREATE TABLE "RecipeCostingRecipe" (
  "id" TEXT NOT NULL,
  "businessId" TEXT NOT NULL,
  "menuItemId" TEXT NOT NULL,
  "recipeCode" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "status" "RecipeCostingRecipeStatus" NOT NULL DEFAULT 'DRAFT',
  "currentVersionNo" INTEGER,
  "recordVersion" INTEGER NOT NULL DEFAULT 1,
  "createdByUserId" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "RecipeCostingRecipe_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "RecipeCostingVersion" (
  "id" TEXT NOT NULL,
  "businessId" TEXT NOT NULL,
  "recipeId" TEXT NOT NULL,
  "versionNo" INTEGER NOT NULL,
  "status" "RecipeCostingVersionStatus" NOT NULL DEFAULT 'DRAFT',
  "outputQuantity" DECIMAL(18,6) NOT NULL DEFAULT 1,
  "outputUnitId" TEXT,
  "outputUnitLabel" TEXT,
  "portionCount" DECIMAL(18,6) NOT NULL DEFAULT 1,
  "preparationLossPercent" DECIMAL(9,4) NOT NULL DEFAULT 0,
  "notes" TEXT,
  "recordVersion" INTEGER NOT NULL DEFAULT 1,
  "createdByUserId" TEXT,
  "submittedAt" TIMESTAMP(3),
  "submittedByUserId" TEXT,
  "approvedAt" TIMESTAMP(3),
  "approvedByUserId" TEXT,
  "decisionReason" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "RecipeCostingVersion_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "RecipeCostingIngredient" (
  "id" TEXT NOT NULL,
  "businessId" TEXT NOT NULL,
  "recipeVersionId" TEXT NOT NULL,
  "componentType" "RecipeCostingComponentType" NOT NULL,
  "inventoryItemId" TEXT,
  "subRecipeId" TEXT,
  "quantity" DECIMAL(18,6) NOT NULL,
  "unitId" TEXT,
  "unitLabel" TEXT,
  "wastePercent" DECIMAL(9,4) NOT NULL DEFAULT 0,
  "sortOrder" INTEGER NOT NULL DEFAULT 0,
  "note" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "RecipeCostingIngredient_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "RecipeCostingSnapshot" (
  "id" TEXT NOT NULL,
  "businessId" TEXT NOT NULL,
  "recipeId" TEXT NOT NULL,
  "recipeVersionId" TEXT NOT NULL,
  "ingredientCost" DECIMAL(18,6) NOT NULL DEFAULT 0,
  "adjustedBatchCost" DECIMAL(18,6) NOT NULL DEFAULT 0,
  "outputUnitCost" DECIMAL(18,6) NOT NULL DEFAULT 0,
  "portionCost" DECIMAL(18,6) NOT NULL DEFAULT 0,
  "menuPrice" DECIMAL(18,2) NOT NULL DEFAULT 0,
  "foodCostPercent" DECIMAL(9,4) NOT NULL DEFAULT 0,
  "grossMarginAmount" DECIMAL(18,6) NOT NULL DEFAULT 0,
  "grossMarginPercent" DECIMAL(9,4) NOT NULL DEFAULT 0,
  "sourceFingerprint" TEXT NOT NULL,
  "breakdown" JSONB NOT NULL,
  "calculatedByUserId" TEXT,
  "calculatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "RecipeCostingSnapshot_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "RecipeCostingAuditEvent" (
  "id" TEXT NOT NULL,
  "businessId" TEXT NOT NULL,
  "recipeId" TEXT,
  "versionId" TEXT,
  "action" TEXT NOT NULL,
  "actorUserId" TEXT,
  "reason" TEXT,
  "before" JSONB,
  "after" JSONB,
  "metadata" JSONB,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "RecipeCostingAuditEvent_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "RecipeCostingSequence" (
  "id" TEXT NOT NULL,
  "businessId" TEXT NOT NULL,
  "documentType" TEXT NOT NULL,
  "scopeKey" TEXT NOT NULL,
  "nextNumber" INTEGER NOT NULL DEFAULT 1,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "RecipeCostingSequence_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "RecipeCostingRecipe_businessId_menuItemId_key"
 ON "RecipeCostingRecipe"("businessId","menuItemId");
CREATE UNIQUE INDEX "RecipeCostingRecipe_businessId_recipeCode_key"
 ON "RecipeCostingRecipe"("businessId","recipeCode");
CREATE INDEX "RecipeCostingRecipe_businessId_status_idx"
 ON "RecipeCostingRecipe"("businessId","status");
CREATE INDEX "RecipeCostingRecipe_menuItemId_idx"
 ON "RecipeCostingRecipe"("menuItemId");

CREATE UNIQUE INDEX "RecipeCostingVersion_businessId_recipeId_versionNo_key"
 ON "RecipeCostingVersion"("businessId","recipeId","versionNo");
CREATE INDEX "RecipeCostingVersion_businessId_status_idx"
 ON "RecipeCostingVersion"("businessId","status");
CREATE INDEX "RecipeCostingVersion_recipeId_status_idx"
 ON "RecipeCostingVersion"("recipeId","status");

CREATE INDEX "RecipeCostingIngredient_businessId_recipeVersionId_idx"
 ON "RecipeCostingIngredient"("businessId","recipeVersionId");
CREATE INDEX "RecipeCostingIngredient_inventoryItemId_idx"
 ON "RecipeCostingIngredient"("inventoryItemId");
CREATE INDEX "RecipeCostingIngredient_subRecipeId_idx"
 ON "RecipeCostingIngredient"("subRecipeId");

CREATE INDEX "RecipeCostingSnapshot_businessId_calculatedAt_idx"
 ON "RecipeCostingSnapshot"("businessId","calculatedAt");
CREATE INDEX "RecipeCostingSnapshot_recipeId_calculatedAt_idx"
 ON "RecipeCostingSnapshot"("recipeId","calculatedAt");
CREATE INDEX "RecipeCostingSnapshot_recipeVersionId_calculatedAt_idx"
 ON "RecipeCostingSnapshot"("recipeVersionId","calculatedAt");

CREATE INDEX "RecipeCostingAuditEvent_businessId_createdAt_idx"
 ON "RecipeCostingAuditEvent"("businessId","createdAt");
CREATE INDEX "RecipeCostingAuditEvent_recipeId_createdAt_idx"
 ON "RecipeCostingAuditEvent"("recipeId","createdAt");
CREATE INDEX "RecipeCostingAuditEvent_versionId_createdAt_idx"
 ON "RecipeCostingAuditEvent"("versionId","createdAt");
CREATE INDEX "RecipeCostingAuditEvent_actorUserId_idx"
 ON "RecipeCostingAuditEvent"("actorUserId");

CREATE UNIQUE INDEX "RecipeCostingSequence_businessId_documentType_scopeKey_key"
 ON "RecipeCostingSequence"("businessId","documentType","scopeKey");
CREATE INDEX "RecipeCostingSequence_businessId_idx"
 ON "RecipeCostingSequence"("businessId");

-- Copy the live mutable recipe projection into immutable version-1 authority.
WITH menu_keys AS (
  SELECT DISTINCT r."businessId", r."menuItemId"
  FROM "InventoryRecipeIngredient" r
  WHERE r."isActive" = TRUE
),
menus AS (
  SELECT mk."businessId", mk."menuItemId",
         ROW_NUMBER() OVER (
           PARTITION BY mk."businessId"
           ORDER BY mk."menuItemId"
         ) AS rn
  FROM menu_keys mk
),
recipe_rows AS (
  SELECT
    'rcp_legacy_' || substr(md5(m."businessId" || ':' || m."menuItemId"),1,20) AS id,
    m."businessId",
    m."menuItemId",
    'RCP-LGC-' || lpad(m.rn::text,6,'0') AS code
  FROM menus m
)
INSERT INTO "RecipeCostingRecipe"
 ("id","businessId","menuItemId","recipeCode","name","status",
  "currentVersionNo","recordVersion","createdAt","updatedAt")
SELECT
 rr.id, rr."businessId", rr."menuItemId", rr.code,
 COALESCE(mi."name",'Legacy recipe'),
 'ACTIVE',1,1,CURRENT_TIMESTAMP,CURRENT_TIMESTAMP
FROM recipe_rows rr
JOIN "MenuItem" mi
 ON mi.id = rr."menuItemId" AND mi."businessId" = rr."businessId"
ON CONFLICT ("businessId","menuItemId") DO NOTHING;

INSERT INTO "RecipeCostingVersion"
 ("id","businessId","recipeId","versionNo","status",
  "outputQuantity","outputUnitLabel","portionCount","preparationLossPercent",
  "notes","recordVersion","decisionReason","createdAt","updatedAt")
SELECT
 'rcv_legacy_' || substr(md5(r."businessId" || ':' || r.id || ':1'),1,20),
 r."businessId",r.id,1,'APPROVED',
 1,'portion',1,0,
 'Backfilled from legacy InventoryRecipeIngredient compatibility mapping.',
 1,'SYSTEM_LEGACY_BACKFILL',CURRENT_TIMESTAMP,CURRENT_TIMESTAMP
FROM "RecipeCostingRecipe" r
WHERE r."currentVersionNo" = 1
  AND NOT EXISTS (
    SELECT 1
    FROM "RecipeCostingVersion" v
    WHERE v."businessId" = r."businessId"
      AND v."recipeId" = r.id
      AND v."versionNo" = 1
  );

INSERT INTO "RecipeCostingIngredient"
 ("id","businessId","recipeVersionId","componentType","inventoryItemId",
  "quantity","unitId","unitLabel","wastePercent","sortOrder","note",
  "createdAt","updatedAt")
SELECT
 'rci_legacy_' || substr(md5(i."businessId" || ':' || i.id),1,20),
 i."businessId",
 v.id,
 'INVENTORY_ITEM',
 i."inventoryItemId",
 i.quantity,
 (
   SELECT u.id
   FROM "InventoryUnit" u
   WHERE u."businessId" = i."businessId"
     AND (
       lower(u.value) = lower(i.unit)
       OR lower(u.name) = lower(i.unit)
     )
   ORDER BY
     CASE WHEN lower(u.value) = lower(i.unit) THEN 0 ELSE 1 END,
     u.id
   LIMIT 1
 ),
 i.unit,
 i."wastePercent",
 (
   ROW_NUMBER() OVER (
     PARTITION BY i."businessId",i."menuItemId"
     ORDER BY i."createdAt",i.id
   ) - 1
 )::int,
 'Legacy compatibility ingredient backfill',
 CURRENT_TIMESTAMP,CURRENT_TIMESTAMP
FROM "InventoryRecipeIngredient" i
JOIN "RecipeCostingRecipe" r
 ON r."businessId" = i."businessId"
AND r."menuItemId" = i."menuItemId"
JOIN "RecipeCostingVersion" v
 ON v."businessId" = r."businessId"
AND v."recipeId" = r.id
AND v."versionNo" = 1
WHERE i."isActive" = TRUE;

INSERT INTO "RecipeCostingAuditEvent"
 ("id","businessId","recipeId","versionId","action","reason","metadata","createdAt")
SELECT
 'rca_legacy_' || substr(md5(r."businessId" || ':' || r.id),1,20),
 r."businessId",r.id,v.id,
 'LEGACY_BACKFILL','SYSTEM_LEGACY_BACKFILL',
 jsonb_build_object(
   'source','InventoryRecipeIngredient',
   'legacyRowsPreserved',true
 ),
 CURRENT_TIMESTAMP
FROM "RecipeCostingRecipe" r
JOIN "RecipeCostingVersion" v
 ON v."businessId" = r."businessId"
AND v."recipeId" = r.id
AND v."versionNo" = 1;

COMMIT;
