CREATE TYPE "AssetCustodyPartyType" AS ENUM (
  'USER',
  'WORKFORCE_EMPLOYEE',
  'DEPARTMENT',
  'EXTERNAL_PERSON',
  'OTHER'
);

CREATE TYPE "AssetCustodyAssignmentStatus" AS ENUM (
  'ACTIVE',
  'ENDED'
);

CREATE TYPE "AssetTransferStatus" AS ENUM (
  'DRAFT',
  'SUBMITTED',
  'APPROVED',
  'IN_TRANSIT',
  'RECEIVED',
  'CANCELLED'
);

CREATE TABLE "AssetTransfer" (
  "id" TEXT NOT NULL,
  "businessId" TEXT NOT NULL,
  "assetId" TEXT NOT NULL,
  "transferNumber" TEXT NOT NULL,
  "fromOutletId" TEXT,
  "toOutletId" TEXT,
  "fromLocationId" TEXT,
  "toLocationId" TEXT,
  "toCustodianType" "AssetCustodyPartyType",
  "toCustodianRefId" TEXT,
  "toCustodianName" TEXT,
  "reason" TEXT NOT NULL,
  "notes" TEXT,
  "status" "AssetTransferStatus" NOT NULL DEFAULT 'DRAFT',
  "openSlot" TEXT DEFAULT 'OPEN',
  "createdById" TEXT NOT NULL,
  "submittedAt" TIMESTAMP(3),
  "submittedById" TEXT,
  "approvedAt" TIMESTAMP(3),
  "approvedById" TEXT,
  "dispatchedAt" TIMESTAMP(3),
  "dispatchedById" TEXT,
  "receivedAt" TIMESTAMP(3),
  "receivedById" TEXT,
  "cancelledAt" TIMESTAMP(3),
  "cancelledById" TEXT,
  "cancellationReason" TEXT,
  "version" INTEGER NOT NULL DEFAULT 1,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,

  CONSTRAINT "AssetTransfer_pkey"
    PRIMARY KEY ("id")
);

CREATE TABLE "AssetCustodyAssignment" (
  "id" TEXT NOT NULL,
  "businessId" TEXT NOT NULL,
  "assetId" TEXT NOT NULL,
  "custodianType" "AssetCustodyPartyType" NOT NULL,
  "custodianRefId" TEXT,
  "custodianName" TEXT NOT NULL,
  "status" "AssetCustodyAssignmentStatus" NOT NULL DEFAULT 'ACTIVE',
  "activeSlot" TEXT DEFAULT 'ACTIVE',
  "assignedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "assignedById" TEXT NOT NULL,
  "endedAt" TIMESTAMP(3),
  "endedById" TEXT,
  "endedReason" TEXT,
  "sourceTransferId" TEXT,
  "version" INTEGER NOT NULL DEFAULT 1,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,

  CONSTRAINT "AssetCustodyAssignment_pkey"
    PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "AssetTransfer_business_number_key"
ON "AssetTransfer"("businessId", "transferNumber");

CREATE UNIQUE INDEX "AssetTransfer_asset_openSlot_key"
ON "AssetTransfer"("assetId", "openSlot");

CREATE INDEX "AssetTransfer_business_status_created_idx"
ON "AssetTransfer"("businessId", "status", "createdAt");

CREATE INDEX "AssetTransfer_fromLocation_idx"
ON "AssetTransfer"("fromLocationId");

CREATE INDEX "AssetTransfer_toLocation_idx"
ON "AssetTransfer"("toLocationId");

CREATE UNIQUE INDEX "AssetCustody_asset_activeSlot_key"
ON "AssetCustodyAssignment"("assetId", "activeSlot");

CREATE INDEX "AssetCustody_business_status_idx"
ON "AssetCustodyAssignment"("businessId", "status");

CREATE INDEX "AssetCustody_business_party_idx"
ON "AssetCustodyAssignment"(
  "businessId",
  "custodianType",
  "custodianRefId"
);

CREATE INDEX "AssetCustody_sourceTransfer_idx"
ON "AssetCustodyAssignment"("sourceTransferId");

ALTER TABLE "AssetTransfer"
ADD CONSTRAINT "AssetTransfer_business_fkey"
FOREIGN KEY ("businessId")
REFERENCES "Business"("id")
ON DELETE CASCADE
ON UPDATE CASCADE;

ALTER TABLE "AssetTransfer"
ADD CONSTRAINT "AssetTransfer_asset_fkey"
FOREIGN KEY ("assetId")
REFERENCES "Asset"("id")
ON DELETE CASCADE
ON UPDATE CASCADE;

ALTER TABLE "AssetTransfer"
ADD CONSTRAINT "AssetTransfer_fromLocation_fkey"
FOREIGN KEY ("fromLocationId")
REFERENCES "OperationalLocation"("id")
ON DELETE SET NULL
ON UPDATE CASCADE;

ALTER TABLE "AssetTransfer"
ADD CONSTRAINT "AssetTransfer_toLocation_fkey"
FOREIGN KEY ("toLocationId")
REFERENCES "OperationalLocation"("id")
ON DELETE SET NULL
ON UPDATE CASCADE;

ALTER TABLE "AssetCustodyAssignment"
ADD CONSTRAINT "AssetCustody_business_fkey"
FOREIGN KEY ("businessId")
REFERENCES "Business"("id")
ON DELETE CASCADE
ON UPDATE CASCADE;

ALTER TABLE "AssetCustodyAssignment"
ADD CONSTRAINT "AssetCustody_asset_fkey"
FOREIGN KEY ("assetId")
REFERENCES "Asset"("id")
ON DELETE CASCADE
ON UPDATE CASCADE;

ALTER TABLE "AssetCustodyAssignment"
ADD CONSTRAINT "AssetCustody_sourceTransfer_fkey"
FOREIGN KEY ("sourceTransferId")
REFERENCES "AssetTransfer"("id")
ON DELETE SET NULL
ON UPDATE CASCADE;
