CREATE TYPE "AssetFinancialLinkStatus" AS ENUM (
  'REQUESTED',
  'DRAFT_LINKED',
  'ACTIVE_LINKED',
  'FAILED',
  'CANCELLED'
);

CREATE TABLE "AssetFinancialLink" (
  "id" TEXT NOT NULL,
  "businessId" TEXT NOT NULL,
  "assetId" TEXT NOT NULL,
  "contractVersion" TEXT NOT NULL DEFAULT 'FINANCE_LINK_PHYSICAL_ASSET_TO_FIXED_ASSET_V1',
  "attemptNumber" INTEGER NOT NULL,
  "status" "AssetFinancialLinkStatus" NOT NULL DEFAULT 'REQUESTED',
  "openSlot" TEXT DEFAULT 'OPEN',
  "activeSlot" TEXT,
  "financeFixedAssetId" TEXT,
  "financeAssetCode" TEXT NOT NULL,
  "sourceJournalLineId" TEXT NOT NULL,
  "sourceJournalId" TEXT,
  "sourceJournalNumber" TEXT,
  "acquisitionDate" TIMESTAMP(3) NOT NULL,
  "capitalizationDate" TIMESTAMP(3),
  "depreciationStartDate" TIMESTAMP(3) NOT NULL,
  "acquisitionCost" DECIMAL(18,2) NOT NULL,
  "residualValue" DECIMAL(18,2) NOT NULL DEFAULT 0,
  "depreciationMethod" "FinanceFixedAssetDepreciationMethod" NOT NULL,
  "usefulLifeMonths" INTEGER NOT NULL,
  "annualRatePercent" DECIMAL(9,4),
  "requestFingerprint" TEXT NOT NULL,
  "financeVersion" INTEGER,
  "lastError" TEXT,
  "requestedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "requestedById" TEXT NOT NULL,
  "requestedByName" TEXT,
  "linkedAt" TIMESTAMP(3),
  "linkedById" TEXT,
  "linkedByName" TEXT,
  "activatedAt" TIMESTAMP(3),
  "activatedById" TEXT,
  "activatedByName" TEXT,
  "cancelledAt" TIMESTAMP(3),
  "cancelledById" TEXT,
  "cancelledByName" TEXT,
  "cancellationReason" TEXT,
  "version" INTEGER NOT NULL DEFAULT 1,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,

  CONSTRAINT "AssetFinancialLink_pkey"
    PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "AssetFinancialLink_business_asset_attempt_key"
ON "AssetFinancialLink"("businessId","assetId","attemptNumber");

CREATE UNIQUE INDEX "AssetFinancialLink_asset_openSlot_key"
ON "AssetFinancialLink"("assetId","openSlot");

CREATE UNIQUE INDEX "AssetFinancialLink_asset_activeSlot_key"
ON "AssetFinancialLink"("assetId","activeSlot");

CREATE UNIQUE INDEX "AssetFinancialLink_business_financeFixedAssetId_key"
ON "AssetFinancialLink"("businessId","financeFixedAssetId");

CREATE INDEX "AssetFinancialLink_business_status_created_idx"
ON "AssetFinancialLink"("businessId","status","createdAt");

CREATE INDEX "AssetFinancialLink_asset_status_idx"
ON "AssetFinancialLink"("assetId","status");

CREATE INDEX "AssetFinancialLink_sourceJournalLine_idx"
ON "AssetFinancialLink"("sourceJournalLineId");

CREATE INDEX "AssetFinancialLink_requestFingerprint_idx"
ON "AssetFinancialLink"("requestFingerprint");

ALTER TABLE "AssetFinancialLink"
ADD CONSTRAINT "AssetFinancialLink_business_fkey"
FOREIGN KEY ("businessId")
REFERENCES "Business"("id")
ON DELETE CASCADE
ON UPDATE CASCADE;

ALTER TABLE "AssetFinancialLink"
ADD CONSTRAINT "AssetFinancialLink_asset_fkey"
FOREIGN KEY ("assetId")
REFERENCES "Asset"("id")
ON DELETE RESTRICT
ON UPDATE CASCADE;
