CREATE TYPE "AssetOwnershipType" AS ENUM (
  'OWNED',
  'LEASED',
  'FINANCED',
  'BORROWED',
  'OTHER'
);

CREATE TYPE "AssetLifecycleStatus" AS ENUM (
  'DRAFT',
  'RECEIVED',
  'PENDING_INSTALLATION',
  'PENDING_COMMISSIONING',
  'AVAILABLE_FOR_USE',
  'ACTIVE',
  'INACTIVE',
  'MISSING',
  'DISPOSED',
  'CANCELLED'
);

CREATE TYPE "AssetCondition" AS ENUM (
  'NEW',
  'GOOD',
  'FAIR',
  'POOR',
  'DAMAGED',
  'UNUSABLE',
  'UNKNOWN'
);

CREATE TYPE "AssetSourceType" AS ENUM (
  'PROCUREMENT',
  'OPENING_MIGRATION',
  'MANUAL',
  'CAPITAL_PROJECT',
  'TRANSFER_IN',
  'LEASE'
);

CREATE TABLE "AssetCategory" (
  "id" TEXT NOT NULL,
  "businessId" TEXT NOT NULL,
  "parentCategoryId" TEXT,
  "code" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "description" TEXT,
  "isActive" BOOLEAN NOT NULL DEFAULT true,
  "tagRequired" BOOLEAN NOT NULL DEFAULT false,
  "serialNumberExpected" BOOLEAN NOT NULL DEFAULT false,
  "maintenanceEligible" BOOLEAN NOT NULL DEFAULT false,
  "verificationFrequencyDays" INTEGER,
  "defaultOwnershipType" "AssetOwnershipType",
  "createdById" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  "version" INTEGER NOT NULL DEFAULT 1,
  CONSTRAINT "AssetCategory_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "Asset" (
  "id" TEXT NOT NULL,
  "businessId" TEXT NOT NULL,
  "outletId" TEXT,
  "categoryId" TEXT NOT NULL,
  "currentLocationId" TEXT,
  "parentAssetId" TEXT,
  "assetNumber" TEXT NOT NULL,
  "assetTag" TEXT,
  "name" TEXT NOT NULL,
  "description" TEXT,
  "manufacturer" TEXT,
  "model" TEXT,
  "serialNumber" TEXT,
  "ownershipType" "AssetOwnershipType" NOT NULL DEFAULT 'OWNED',
  "lifecycleStatus" "AssetLifecycleStatus" NOT NULL DEFAULT 'DRAFT',
  "condition" "AssetCondition" NOT NULL DEFAULT 'UNKNOWN',
  "sourceType" "AssetSourceType" NOT NULL DEFAULT 'MANUAL',
  "availableForUseDate" TIMESTAMP(3),
  "installedAt" TIMESTAMP(3),
  "commissionedAt" TIMESTAMP(3),
  "activatedAt" TIMESTAMP(3),
  "inactiveAt" TIMESTAMP(3),
  "disposedAt" TIMESTAMP(3),
  "cancelledAt" TIMESTAMP(3),
  "cancelledById" TEXT,
  "cancellationReason" TEXT,
  "notes" TEXT,
  "createdById" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  "version" INTEGER NOT NULL DEFAULT 1,
  CONSTRAINT "Asset_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "AssetAuditEvent" (
  "id" TEXT NOT NULL,
  "businessId" TEXT NOT NULL,
  "assetId" TEXT,
  "entityType" TEXT NOT NULL,
  "entityId" TEXT NOT NULL,
  "eventType" TEXT NOT NULL,
  "actorUserId" TEXT,
  "reason" TEXT,
  "beforeSnapshot" JSONB,
  "afterSnapshot" JSONB,
  "sourceModule" TEXT,
  "sourceReference" TEXT,
  "occurredAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "AssetAuditEvent_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "AssetCategory_businessId_code_key"
ON "AssetCategory"("businessId", "code");

CREATE INDEX "AssetCategory_businessId_idx"
ON "AssetCategory"("businessId");

CREATE INDEX "AssetCategory_parentCategoryId_idx"
ON "AssetCategory"("parentCategoryId");

CREATE INDEX "AssetCategory_isActive_idx"
ON "AssetCategory"("isActive");

CREATE UNIQUE INDEX "Asset_businessId_assetNumber_key"
ON "Asset"("businessId", "assetNumber");

CREATE UNIQUE INDEX "Asset_businessId_assetTag_key"
ON "Asset"("businessId", "assetTag");

CREATE INDEX "Asset_businessId_lifecycleStatus_idx"
ON "Asset"("businessId", "lifecycleStatus");

CREATE INDEX "Asset_businessId_outletId_currentLocationId_idx"
ON "Asset"("businessId", "outletId", "currentLocationId");

CREATE INDEX "Asset_businessId_categoryId_idx"
ON "Asset"("businessId", "categoryId");

CREATE INDEX "Asset_businessId_serialNumber_idx"
ON "Asset"("businessId", "serialNumber");

CREATE INDEX "Asset_parentAssetId_idx"
ON "Asset"("parentAssetId");

CREATE INDEX "AssetAuditEvent_businessId_occurredAt_idx"
ON "AssetAuditEvent"("businessId", "occurredAt");

CREATE INDEX "AssetAuditEvent_assetId_occurredAt_idx"
ON "AssetAuditEvent"("assetId", "occurredAt");

CREATE INDEX "AssetAuditEvent_entityType_entityId_idx"
ON "AssetAuditEvent"("entityType", "entityId");

ALTER TABLE "AssetCategory"
ADD CONSTRAINT "AssetCategory_business_fkey"
FOREIGN KEY ("businessId")
REFERENCES "Business"("id")
ON DELETE CASCADE
ON UPDATE CASCADE;

ALTER TABLE "AssetCategory"
ADD CONSTRAINT "AssetCategory_parent_fkey"
FOREIGN KEY ("parentCategoryId")
REFERENCES "AssetCategory"("id")
ON DELETE RESTRICT
ON UPDATE CASCADE;

ALTER TABLE "Asset"
ADD CONSTRAINT "Asset_business_fkey"
FOREIGN KEY ("businessId")
REFERENCES "Business"("id")
ON DELETE CASCADE
ON UPDATE CASCADE;

ALTER TABLE "Asset"
ADD CONSTRAINT "Asset_outlet_fkey"
FOREIGN KEY ("outletId")
REFERENCES "Outlet"("id")
ON DELETE SET NULL
ON UPDATE CASCADE;

ALTER TABLE "Asset"
ADD CONSTRAINT "Asset_category_fkey"
FOREIGN KEY ("categoryId")
REFERENCES "AssetCategory"("id")
ON DELETE RESTRICT
ON UPDATE CASCADE;

ALTER TABLE "Asset"
ADD CONSTRAINT "Asset_location_fkey"
FOREIGN KEY ("currentLocationId")
REFERENCES "OperationalLocation"("id")
ON DELETE SET NULL
ON UPDATE CASCADE;

ALTER TABLE "Asset"
ADD CONSTRAINT "Asset_parent_fkey"
FOREIGN KEY ("parentAssetId")
REFERENCES "Asset"("id")
ON DELETE SET NULL
ON UPDATE CASCADE;

ALTER TABLE "AssetAuditEvent"
ADD CONSTRAINT "AssetAuditEvent_business_fkey"
FOREIGN KEY ("businessId")
REFERENCES "Business"("id")
ON DELETE CASCADE
ON UPDATE CASCADE;

ALTER TABLE "AssetAuditEvent"
ADD CONSTRAINT "AssetAuditEvent_asset_fkey"
FOREIGN KEY ("assetId")
REFERENCES "Asset"("id")
ON DELETE SET NULL
ON UPDATE CASCADE;
