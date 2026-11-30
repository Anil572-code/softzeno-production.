CREATE TYPE "AssetAcquisitionIntakeStatus" AS ENUM (
  'PENDING',
  'PARTIALLY_REGISTERED',
  'COMPLETED',
  'CANCELLED'
);

ALTER TABLE "Asset"
ADD COLUMN "acquisitionIntakeId" TEXT;

CREATE TABLE "AssetAcquisitionIntake" (
  "id" TEXT NOT NULL,
  "businessId" TEXT NOT NULL,
  "outletId" TEXT,
  "categoryId" TEXT NOT NULL,
  "currentLocationId" TEXT,
  "sourceType" "AssetSourceType" NOT NULL DEFAULT 'MANUAL',
  "sourceModule" TEXT NOT NULL DEFAULT 'ASSETS',
  "sourceEntityType" TEXT,
  "sourceEntityId" TEXT,
  "sourceLineId" TEXT,
  "sourceReference" TEXT,
  "itemName" TEXT NOT NULL,
  "description" TEXT,
  "quantityExpected" INTEGER NOT NULL,
  "quantityRegistered" INTEGER NOT NULL DEFAULT 0,
  "ownershipType" "AssetOwnershipType" NOT NULL DEFAULT 'OWNED',
  "manufacturer" TEXT,
  "model" TEXT,
  "status" "AssetAcquisitionIntakeStatus" NOT NULL DEFAULT 'PENDING',
  "cancelledAt" TIMESTAMP(3),
  "cancelledById" TEXT,
  "cancellationReason" TEXT,
  "notes" TEXT,
  "createdById" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  "version" INTEGER NOT NULL DEFAULT 1,

  CONSTRAINT "AssetAcquisitionIntake_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "AssetSourceLink" (
  "id" TEXT NOT NULL,
  "businessId" TEXT NOT NULL,
  "assetId" TEXT NOT NULL,
  "acquisitionIntakeId" TEXT,
  "sourceModule" TEXT NOT NULL,
  "sourceEntityType" TEXT NOT NULL,
  "sourceEntityId" TEXT NOT NULL,
  "sourceLineId" TEXT,
  "sourceKey" TEXT NOT NULL,
  "sourceReference" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT "AssetSourceLink_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "Asset_acquisitionIntakeId_idx"
ON "Asset"("acquisitionIntakeId");

CREATE INDEX "AssetAcqIntake_business_status_idx"
ON "AssetAcquisitionIntake"("businessId", "status");

CREATE INDEX "AssetAcqIntake_business_outlet_idx"
ON "AssetAcquisitionIntake"("businessId", "outletId");

CREATE INDEX "AssetAcqIntake_business_category_idx"
ON "AssetAcquisitionIntake"("businessId", "categoryId");

CREATE INDEX "AssetAcqIntake_location_idx"
ON "AssetAcquisitionIntake"("currentLocationId");

CREATE INDEX "AssetAcqIntake_source_idx"
ON "AssetAcquisitionIntake"(
  "sourceModule",
  "sourceEntityType",
  "sourceEntityId"
);

CREATE UNIQUE INDEX "AssetSourceLink_business_sourceKey_key"
ON "AssetSourceLink"("businessId", "sourceKey");

CREATE INDEX "AssetSourceLink_asset_idx"
ON "AssetSourceLink"("assetId");

CREATE INDEX "AssetSourceLink_intake_idx"
ON "AssetSourceLink"("acquisitionIntakeId");

CREATE INDEX "AssetSourceLink_source_idx"
ON "AssetSourceLink"(
  "sourceModule",
  "sourceEntityType",
  "sourceEntityId"
);

ALTER TABLE "Asset"
ADD CONSTRAINT "Asset_acquisitionIntake_fkey"
FOREIGN KEY ("acquisitionIntakeId")
REFERENCES "AssetAcquisitionIntake"("id")
ON DELETE SET NULL
ON UPDATE CASCADE;

ALTER TABLE "AssetAcquisitionIntake"
ADD CONSTRAINT "AssetAcqIntake_business_fkey"
FOREIGN KEY ("businessId")
REFERENCES "Business"("id")
ON DELETE CASCADE
ON UPDATE CASCADE;

ALTER TABLE "AssetAcquisitionIntake"
ADD CONSTRAINT "AssetAcqIntake_outlet_fkey"
FOREIGN KEY ("outletId")
REFERENCES "Outlet"("id")
ON DELETE SET NULL
ON UPDATE CASCADE;

ALTER TABLE "AssetAcquisitionIntake"
ADD CONSTRAINT "AssetAcqIntake_category_fkey"
FOREIGN KEY ("categoryId")
REFERENCES "AssetCategory"("id")
ON DELETE RESTRICT
ON UPDATE CASCADE;

ALTER TABLE "AssetAcquisitionIntake"
ADD CONSTRAINT "AssetAcqIntake_location_fkey"
FOREIGN KEY ("currentLocationId")
REFERENCES "OperationalLocation"("id")
ON DELETE SET NULL
ON UPDATE CASCADE;

ALTER TABLE "AssetSourceLink"
ADD CONSTRAINT "AssetSourceLink_business_fkey"
FOREIGN KEY ("businessId")
REFERENCES "Business"("id")
ON DELETE CASCADE
ON UPDATE CASCADE;

ALTER TABLE "AssetSourceLink"
ADD CONSTRAINT "AssetSourceLink_asset_fkey"
FOREIGN KEY ("assetId")
REFERENCES "Asset"("id")
ON DELETE CASCADE
ON UPDATE CASCADE;

ALTER TABLE "AssetSourceLink"
ADD CONSTRAINT "AssetSourceLink_intake_fkey"
FOREIGN KEY ("acquisitionIntakeId")
REFERENCES "AssetAcquisitionIntake"("id")
ON DELETE SET NULL
ON UPDATE CASCADE;
