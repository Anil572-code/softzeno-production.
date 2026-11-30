-- SoftZeno IRD R1B: imported / HS classification authority.
-- Additive only. Existing MenuItem.hsCode values are preserved and migrated
-- into a business-scoped reusable classification catalogue.

CREATE TYPE "MenuItemFiscalOrigin" AS ENUM (
  'LOCAL_PREPARED',
  'IMPORTED_HS_APPLICABLE'
);

CREATE TYPE "HsClassificationScope" AS ENUM (
  'PLATFORM',
  'BUSINESS'
);

CREATE TYPE "HsClassificationSourceType" AS ENUM (
  'NEPAL_CUSTOMS_TARIFF',
  'CUSTOMS_DECLARATION',
  'SUPPLIER_DOCUMENT',
  'IMPORT_DOCUMENT',
  'OTHER_VERIFIED'
);

CREATE TABLE "HsClassification" (
  "id" TEXT NOT NULL,
  "businessId" TEXT,
  "scope" "HsClassificationScope" NOT NULL DEFAULT 'BUSINESS',
  "code" TEXT NOT NULL,
  "description" TEXT NOT NULL,
  "aliases" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  "searchText" TEXT NOT NULL,
  "tariffVersion" TEXT,
  "sourceType" "HsClassificationSourceType" NOT NULL,
  "sourceReference" TEXT,
  "confirmedByUserId" TEXT,
  "confirmedAt" TIMESTAMP(3),
  "isActive" BOOLEAN NOT NULL DEFAULT true,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "HsClassification_pkey" PRIMARY KEY ("id")
);

ALTER TABLE "MenuItem"
  ADD COLUMN "fiscalOrigin" "MenuItemFiscalOrigin" NOT NULL DEFAULT 'LOCAL_PREPARED',
  ADD COLUMN "hsClassificationId" TEXT;

CREATE UNIQUE INDEX "HsClassification_business_scope_code_key"
  ON "HsClassification"("businessId", "scope", "code");
CREATE INDEX "HsClassification_business_active_idx"
  ON "HsClassification"("businessId", "isActive");
CREATE INDEX "HsClassification_scope_active_idx"
  ON "HsClassification"("scope", "isActive");
CREATE INDEX "HsClassification_code_idx"
  ON "HsClassification"("code");
CREATE INDEX "MenuItem_businessId_fiscalOrigin_idx"
  ON "MenuItem"("businessId", "fiscalOrigin");
CREATE INDEX "MenuItem_hsClassificationId_idx"
  ON "MenuItem"("hsClassificationId");

ALTER TABLE "HsClassification"
  ADD CONSTRAINT "HsClassification_businessId_fkey"
  FOREIGN KEY ("businessId") REFERENCES "Business"("id")
  ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "MenuItem"
  ADD CONSTRAINT "MenuItem_hsClassificationId_fkey"
  FOREIGN KEY ("hsClassificationId") REFERENCES "HsClassification"("id")
  ON DELETE RESTRICT ON UPDATE CASCADE;

-- Preserve every existing HS code and make it reusable inside its business.
INSERT INTO "HsClassification" (
  "id",
  "businessId",
  "scope",
  "code",
  "description",
  "aliases",
  "searchText",
  "tariffVersion",
  "sourceType",
  "sourceReference",
  "confirmedByUserId",
  "confirmedAt",
  "isActive",
  "createdAt",
  "updatedAt"
)
SELECT
  'legacy_' || md5(m."businessId" || ':' || m."hsCode"),
  m."businessId",
  'BUSINESS'::"HsClassificationScope",
  m."hsCode",
  'Migrated existing Menu Item HS classification',
  ARRAY_AGG(DISTINCT m."name")::TEXT[],
  lower(m."hsCode" || ' ' || string_agg(DISTINCT m."name", ' ')),
  NULL,
  'OTHER_VERIFIED'::"HsClassificationSourceType",
  'Migrated from existing Menu Item HS Code',
  NULL,
  CURRENT_TIMESTAMP,
  true,
  CURRENT_TIMESTAMP,
  CURRENT_TIMESTAMP
FROM "MenuItem" m
WHERE m."hsCode" IS NOT NULL
  AND btrim(m."hsCode") <> ''
GROUP BY m."businessId", m."hsCode"
ON CONFLICT ("businessId", "scope", "code") DO NOTHING;

UPDATE "MenuItem" m
SET
  "fiscalOrigin" = 'IMPORTED_HS_APPLICABLE'::"MenuItemFiscalOrigin",
  "hsClassificationId" = h."id"
FROM "HsClassification" h
WHERE m."hsCode" IS NOT NULL
  AND btrim(m."hsCode") <> ''
  AND h."businessId" = m."businessId"
  AND h."scope" = 'BUSINESS'::"HsClassificationScope"
  AND h."code" = m."hsCode";
