ALTER TABLE "AssetAcquisitionIntake"
ADD COLUMN "sourceKey" TEXT;

CREATE UNIQUE INDEX "AssetAcqIntake_business_sourceKey_key"
ON "AssetAcquisitionIntake"("businessId", "sourceKey");

CREATE TYPE "ProcurementCapitalAssetAcceptanceStatus" AS ENUM (
  'DRAFT',
  'POSTED',
  'CANCELLED'
);

CREATE TYPE "ProcurementAssetsHandoffStatus" AS ENUM (
  'PENDING',
  'NOT_ENABLED',
  'DELIVERED',
  'FAILED'
);

CREATE TABLE "ProcurementCapitalAssetAcceptance" (
  "id" TEXT NOT NULL,
  "businessId" TEXT NOT NULL,
  "acceptanceNumber" TEXT NOT NULL,
  "purchaseOrderId" TEXT NOT NULL,
  "outletId" TEXT,
  "acceptanceDate" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "supplierDeliveryNote" TEXT,
  "notes" TEXT,
  "status" "ProcurementCapitalAssetAcceptanceStatus" NOT NULL DEFAULT 'DRAFT',
  "assetsHandoffStatus" "ProcurementAssetsHandoffStatus" NOT NULL DEFAULT 'PENDING',
  "assetsHandoffFailure" TEXT,
  "createdByUserId" TEXT NOT NULL,
  "postedAt" TIMESTAMP(3),
  "postedByUserId" TEXT,
  "cancelledAt" TIMESTAMP(3),
  "cancelledByUserId" TEXT,
  "cancelReason" TEXT,
  "version" INTEGER NOT NULL DEFAULT 1,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,

  CONSTRAINT "ProcCapitalAssetAcceptance_pkey"
    PRIMARY KEY ("id")
);

CREATE TABLE "ProcurementCapitalAssetAcceptanceLine" (
  "id" TEXT NOT NULL,
  "acceptanceId" TEXT NOT NULL,
  "purchaseOrderLineId" TEXT NOT NULL,
  "acceptedQuantity" INTEGER NOT NULL,
  "rejectedQuantity" INTEGER NOT NULL DEFAULT 0,
  "rejectionReason" TEXT,
  "assetCategoryId" TEXT,
  "operationalLocationId" TEXT,
  "assetIntakeId" TEXT,
  "note" TEXT,
  "sortOrder" INTEGER NOT NULL DEFAULT 0,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT "ProcCapitalAssetAcceptanceLine_pkey"
    PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "ProcCapAccept_business_number_key"
ON "ProcurementCapitalAssetAcceptance"(
  "businessId",
  "acceptanceNumber"
);

CREATE INDEX "ProcCapAccept_business_status_date_idx"
ON "ProcurementCapitalAssetAcceptance"(
  "businessId",
  "status",
  "acceptanceDate"
);

CREATE INDEX "ProcCapAccept_po_status_idx"
ON "ProcurementCapitalAssetAcceptance"(
  "purchaseOrderId",
  "status"
);

CREATE INDEX "ProcCapAccept_outlet_status_idx"
ON "ProcurementCapitalAssetAcceptance"(
  "outletId",
  "status"
);

CREATE INDEX "ProcCapAccept_handoff_idx"
ON "ProcurementCapitalAssetAcceptance"(
  "businessId",
  "assetsHandoffStatus",
  "createdAt"
);

CREATE UNIQUE INDEX "ProcCapAcceptLine_acceptance_poLine_key"
ON "ProcurementCapitalAssetAcceptanceLine"(
  "acceptanceId",
  "purchaseOrderLineId"
);

CREATE INDEX "ProcCapAcceptLine_poLine_idx"
ON "ProcurementCapitalAssetAcceptanceLine"(
  "purchaseOrderLineId"
);

CREATE INDEX "ProcCapAcceptLine_assetIntake_idx"
ON "ProcurementCapitalAssetAcceptanceLine"(
  "assetIntakeId"
);

ALTER TABLE "ProcurementCapitalAssetAcceptance"
ADD CONSTRAINT "ProcCapAccept_business_fkey"
FOREIGN KEY ("businessId")
REFERENCES "Business"("id")
ON DELETE CASCADE
ON UPDATE CASCADE;

ALTER TABLE "ProcurementCapitalAssetAcceptance"
ADD CONSTRAINT "ProcCapAccept_po_fkey"
FOREIGN KEY ("purchaseOrderId")
REFERENCES "ProcurementPurchaseOrder"("id")
ON DELETE RESTRICT
ON UPDATE CASCADE;

ALTER TABLE "ProcurementCapitalAssetAcceptanceLine"
ADD CONSTRAINT "ProcCapAcceptLine_acceptance_fkey"
FOREIGN KEY ("acceptanceId")
REFERENCES "ProcurementCapitalAssetAcceptance"("id")
ON DELETE CASCADE
ON UPDATE CASCADE;

ALTER TABLE "ProcurementCapitalAssetAcceptanceLine"
ADD CONSTRAINT "ProcCapAcceptLine_poLine_fkey"
FOREIGN KEY ("purchaseOrderLineId")
REFERENCES "ProcurementPurchaseOrderLine"("id")
ON DELETE RESTRICT
ON UPDATE CASCADE;
