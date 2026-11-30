CREATE TYPE "AssetWarrantyStatus" AS ENUM (
  'REGISTERED',
  'VOIDED'
);

CREATE TYPE "AssetEvidenceEntityType" AS ENUM (
  'ASSET',
  'WARRANTY',
  'OPENING_LINE',
  'INCIDENT',
  'VERIFICATION_LINE',
  'OTHER'
);

CREATE TYPE "AssetEvidenceType" AS ENUM (
  'PHOTO',
  'DOCUMENT',
  'RECEIPT',
  'SERIAL_PLATE',
  'WARRANTY_CARD',
  'OTHER'
);

CREATE TYPE "AssetEvidenceStatus" AS ENUM (
  'ACTIVE',
  'VOIDED'
);

CREATE TYPE "AssetOpeningSourceType" AS ENUM (
  'PHYSICAL_COUNT',
  'LEGACY_REGISTER',
  'IMPORT',
  'OTHER'
);

CREATE TYPE "AssetOpeningBatchStatus" AS ENUM (
  'DRAFT',
  'IN_VERIFICATION',
  'VERIFIED',
  'CANCELLED'
);

CREATE TYPE "AssetOpeningLineStatus" AS ENUM (
  'STAGED',
  'VERIFIED',
  'REJECTED'
);

CREATE TABLE "AssetWarranty" (
  "id" TEXT NOT NULL,
  "businessId" TEXT NOT NULL,
  "assetId" TEXT NOT NULL,
  "providerName" TEXT NOT NULL,
  "warrantyNumber" TEXT,
  "coverageStartDate" TIMESTAMP(3) NOT NULL,
  "coverageEndDate" TIMESTAMP(3),
  "contactName" TEXT,
  "contactPhone" TEXT,
  "contactEmail" TEXT,
  "termsSummary" TEXT,
  "status" "AssetWarrantyStatus" NOT NULL DEFAULT 'REGISTERED',
  "registeredById" TEXT NOT NULL,
  "voidedAt" TIMESTAMP(3),
  "voidedById" TEXT,
  "voidReason" TEXT,
  "version" INTEGER NOT NULL DEFAULT 1,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "AssetWarranty_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "AssetEvidence" (
  "id" TEXT NOT NULL,
  "businessId" TEXT NOT NULL,
  "assetId" TEXT,
  "entityType" "AssetEvidenceEntityType" NOT NULL,
  "entityId" TEXT NOT NULL,
  "type" "AssetEvidenceType" NOT NULL,
  "status" "AssetEvidenceStatus" NOT NULL DEFAULT 'ACTIVE',
  "title" TEXT NOT NULL,
  "description" TEXT,
  "fileName" TEXT NOT NULL,
  "mimeType" TEXT,
  "sizeBytes" INTEGER,
  "storageProvider" TEXT NOT NULL,
  "storageKey" TEXT NOT NULL,
  "checksumSha256" TEXT,
  "capturedAt" TIMESTAMP(3),
  "createdById" TEXT NOT NULL,
  "voidedAt" TIMESTAMP(3),
  "voidedById" TEXT,
  "voidReason" TEXT,
  "version" INTEGER NOT NULL DEFAULT 1,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "AssetEvidence_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "AssetOpeningBatch" (
  "id" TEXT NOT NULL,
  "businessId" TEXT NOT NULL,
  "batchNumber" TEXT NOT NULL,
  "outletId" TEXT,
  "sourceType" "AssetOpeningSourceType" NOT NULL,
  "sourceReference" TEXT,
  "notes" TEXT,
  "status" "AssetOpeningBatchStatus" NOT NULL DEFAULT 'DRAFT',
  "createdById" TEXT NOT NULL,
  "verificationStartedAt" TIMESTAMP(3),
  "verificationStartedById" TEXT,
  "verifiedAt" TIMESTAMP(3),
  "verifiedById" TEXT,
  "cancelledAt" TIMESTAMP(3),
  "cancelledById" TEXT,
  "cancellationReason" TEXT,
  "version" INTEGER NOT NULL DEFAULT 1,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "AssetOpeningBatch_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "AssetOpeningLine" (
  "id" TEXT NOT NULL,
  "businessId" TEXT NOT NULL,
  "batchId" TEXT NOT NULL,
  "categoryId" TEXT NOT NULL,
  "outletId" TEXT,
  "locationId" TEXT,
  "assetTag" TEXT,
  "name" TEXT NOT NULL,
  "description" TEXT,
  "manufacturer" TEXT,
  "model" TEXT,
  "serialNumber" TEXT,
  "ownershipType" "AssetOwnershipType" NOT NULL DEFAULT 'OWNED',
  "observedCondition" "AssetCondition" NOT NULL DEFAULT 'UNKNOWN',
  "status" "AssetOpeningLineStatus" NOT NULL DEFAULT 'STAGED',
  "verificationNote" TEXT,
  "verifiedAt" TIMESTAMP(3),
  "verifiedById" TEXT,
  "rejectionReason" TEXT,
  "activatedAssetId" TEXT,
  "sortOrder" INTEGER NOT NULL DEFAULT 0,
  "version" INTEGER NOT NULL DEFAULT 1,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "AssetOpeningLine_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "AssetWarranty_business_status_end_idx"
ON "AssetWarranty"("businessId","status","coverageEndDate");

CREATE INDEX "AssetWarranty_asset_status_idx"
ON "AssetWarranty"("assetId","status");

CREATE INDEX "AssetWarranty_business_number_idx"
ON "AssetWarranty"("businessId","warrantyNumber");

CREATE INDEX "AssetEvidence_entity_idx"
ON "AssetEvidence"("businessId","entityType","entityId","status");

CREATE INDEX "AssetEvidence_asset_status_idx"
ON "AssetEvidence"("assetId","status");

CREATE INDEX "AssetEvidence_business_created_idx"
ON "AssetEvidence"("businessId","createdAt");

CREATE INDEX "AssetEvidence_checksum_idx"
ON "AssetEvidence"("checksumSha256");

CREATE UNIQUE INDEX "AssetOpeningBatch_business_number_key"
ON "AssetOpeningBatch"("businessId","batchNumber");

CREATE INDEX "AssetOpeningBatch_business_status_idx"
ON "AssetOpeningBatch"("businessId","status","createdAt");

CREATE INDEX "AssetOpeningBatch_outlet_status_idx"
ON "AssetOpeningBatch"("outletId","status");

CREATE UNIQUE INDEX "AssetOpeningLine_activatedAssetId_key"
ON "AssetOpeningLine"("activatedAssetId");

CREATE INDEX "AssetOpeningLine_business_status_idx"
ON "AssetOpeningLine"("businessId","status");

CREATE INDEX "AssetOpeningLine_batch_status_idx"
ON "AssetOpeningLine"("batchId","status");

CREATE INDEX "AssetOpeningLine_category_idx"
ON "AssetOpeningLine"("categoryId");

CREATE INDEX "AssetOpeningLine_location_idx"
ON "AssetOpeningLine"("locationId");

CREATE INDEX "AssetOpeningLine_business_tag_idx"
ON "AssetOpeningLine"("businessId","assetTag");

ALTER TABLE "AssetWarranty"
ADD CONSTRAINT "AssetWarranty_business_fkey"
FOREIGN KEY ("businessId") REFERENCES "Business"("id")
ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "AssetWarranty"
ADD CONSTRAINT "AssetWarranty_asset_fkey"
FOREIGN KEY ("assetId") REFERENCES "Asset"("id")
ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "AssetEvidence"
ADD CONSTRAINT "AssetEvidence_business_fkey"
FOREIGN KEY ("businessId") REFERENCES "Business"("id")
ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "AssetEvidence"
ADD CONSTRAINT "AssetEvidence_asset_fkey"
FOREIGN KEY ("assetId") REFERENCES "Asset"("id")
ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "AssetOpeningBatch"
ADD CONSTRAINT "AssetOpeningBatch_business_fkey"
FOREIGN KEY ("businessId") REFERENCES "Business"("id")
ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "AssetOpeningLine"
ADD CONSTRAINT "AssetOpeningLine_business_fkey"
FOREIGN KEY ("businessId") REFERENCES "Business"("id")
ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "AssetOpeningLine"
ADD CONSTRAINT "AssetOpeningLine_batch_fkey"
FOREIGN KEY ("batchId") REFERENCES "AssetOpeningBatch"("id")
ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "AssetOpeningLine"
ADD CONSTRAINT "AssetOpeningLine_category_fkey"
FOREIGN KEY ("categoryId") REFERENCES "AssetCategory"("id")
ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "AssetOpeningLine"
ADD CONSTRAINT "AssetOpeningLine_location_fkey"
FOREIGN KEY ("locationId") REFERENCES "OperationalLocation"("id")
ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "AssetOpeningLine"
ADD CONSTRAINT "AssetOpeningLine_activatedAsset_fkey"
FOREIGN KEY ("activatedAssetId") REFERENCES "Asset"("id")
ON DELETE SET NULL ON UPDATE CASCADE;
