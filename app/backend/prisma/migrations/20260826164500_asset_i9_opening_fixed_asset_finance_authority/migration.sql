ALTER TYPE "FinanceOpeningBalanceStatus"
ADD VALUE IF NOT EXISTS 'CANCELLED';

ALTER TYPE "FinanceFixedAssetStatus"
ADD VALUE IF NOT EXISTS 'REVERSED';

ALTER TYPE "AssetOpeningBatchStatus"
ADD VALUE IF NOT EXISTS 'ACTIVATED';

CREATE TYPE "FinanceFixedAssetOriginType" AS ENUM (
  'NORMAL',
  'OPENING'
);

CREATE TYPE "AssetOpeningFinancialLinkStatus" AS ENUM (
  'REQUESTED',
  'PREPARED',
  'ACTIVE',
  'FAILED',
  'CANCELLED',
  'REVERSED'
);

ALTER TABLE "FinanceOpeningBalanceBatch"
ADD COLUMN "cancelledAt" TIMESTAMP(3),
ADD COLUMN "cancelledById" TEXT,
ADD COLUMN "cancelledByName" TEXT,
ADD COLUMN "cancellationReason" TEXT;

ALTER TABLE "FinanceFixedAsset"
ADD COLUMN "originType" "FinanceFixedAssetOriginType" NOT NULL DEFAULT 'NORMAL',
ADD COLUMN "openingBalanceBatchId" TEXT,
ADD COLUMN "openingAccumulatedDepreciation" DECIMAL(18,2) NOT NULL DEFAULT 0,
ADD COLUMN "openingCarryingAmount" DECIMAL(18,2),
ADD COLUMN "openingRegisteredAt" TIMESTAMP(3),
ADD COLUMN "openingReversedAt" TIMESTAMP(3),
ADD COLUMN "openingReversalReason" TEXT;

CREATE UNIQUE INDEX "FinanceFixedAsset_openingBalanceBatchId_key"
ON "FinanceFixedAsset"("openingBalanceBatchId");

ALTER TABLE "AssetOpeningBatch"
ADD COLUMN "activatedAt" TIMESTAMP(3),
ADD COLUMN "activatedById" TEXT;

CREATE TABLE "AssetOpeningFinancialLink" (
  "id" TEXT NOT NULL,
  "businessId" TEXT NOT NULL,
  "openingLineId" TEXT NOT NULL,
  "attemptNumber" INTEGER NOT NULL,
  "contractVersion" TEXT NOT NULL DEFAULT 'FINANCE_REGISTER_OPENING_FIXED_ASSET_V1',
  "status" "AssetOpeningFinancialLinkStatus" NOT NULL DEFAULT 'REQUESTED',
  "openSlot" TEXT DEFAULT 'OPEN',
  "activeSlot" TEXT,
  "activatedAssetId" TEXT,
  "financeOpeningBalanceBatchId" TEXT,
  "financeOpeningBalanceBatchNumber" TEXT NOT NULL,
  "financeOpeningBalanceVersion" INTEGER,
  "financeFixedAssetId" TEXT,
  "financeFixedAssetVersion" INTEGER,
  "financeAssetCode" TEXT NOT NULL,
  "assetNumber" TEXT NOT NULL,
  "availableForUseDate" TIMESTAMP(3) NOT NULL,
  "fiscalYearId" TEXT NOT NULL,
  "accountingPeriodId" TEXT NOT NULL,
  "cutoverDate" TIMESTAMP(3) NOT NULL,
  "acquisitionDate" TIMESTAMP(3) NOT NULL,
  "depreciationResumeDate" TIMESTAMP(3) NOT NULL,
  "acquisitionCost" DECIMAL(18,2) NOT NULL,
  "openingAccumulatedDepreciation" DECIMAL(18,2) NOT NULL DEFAULT 0,
  "residualValue" DECIMAL(18,2) NOT NULL DEFAULT 0,
  "depreciationMethod" "FinanceFixedAssetDepreciationMethod" NOT NULL,
  "remainingUsefulLifeMonths" INTEGER NOT NULL,
  "annualRatePercent" DECIMAL(9,4),
  "requestFingerprint" TEXT NOT NULL,
  "preparedAt" TIMESTAMP(3),
  "preparedById" TEXT NOT NULL,
  "preparedByName" TEXT,
  "finalizedAt" TIMESTAMP(3),
  "finalizedById" TEXT,
  "finalizedByName" TEXT,
  "cancelledAt" TIMESTAMP(3),
  "cancelledById" TEXT,
  "cancelledByName" TEXT,
  "cancellationReason" TEXT,
  "reversedAt" TIMESTAMP(3),
  "reversedById" TEXT,
  "reversedByName" TEXT,
  "reversalReason" TEXT,
  "lastError" TEXT,
  "version" INTEGER NOT NULL DEFAULT 1,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,

  CONSTRAINT "AssetOpeningFinancialLink_pkey"
    PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "AssetOpeningFinancialLink_line_attempt_key"
ON "AssetOpeningFinancialLink"("openingLineId","attemptNumber");

CREATE UNIQUE INDEX "AssetOpeningFinancialLink_line_openSlot_key"
ON "AssetOpeningFinancialLink"("openingLineId","openSlot");

CREATE UNIQUE INDEX "AssetOpeningFinancialLink_line_activeSlot_key"
ON "AssetOpeningFinancialLink"("openingLineId","activeSlot");

CREATE UNIQUE INDEX "AssetOpeningFinancialLink_business_financeOpeningBatch_key"
ON "AssetOpeningFinancialLink"("businessId","financeOpeningBalanceBatchId");

CREATE UNIQUE INDEX "AssetOpeningFinancialLink_business_financeFixedAsset_key"
ON "AssetOpeningFinancialLink"("businessId","financeFixedAssetId");

CREATE INDEX "AssetOpeningFinancialLink_business_status_created_idx"
ON "AssetOpeningFinancialLink"("businessId","status","createdAt");

CREATE INDEX "AssetOpeningFinancialLink_line_status_idx"
ON "AssetOpeningFinancialLink"("openingLineId","status");

CREATE INDEX "AssetOpeningFinancialLink_fingerprint_idx"
ON "AssetOpeningFinancialLink"("requestFingerprint");

CREATE INDEX "AssetOpeningFinancialLink_assetNumber_idx"
ON "AssetOpeningFinancialLink"("assetNumber");

ALTER TABLE "AssetOpeningFinancialLink"
ADD CONSTRAINT "AssetOpeningFinancialLink_business_fkey"
FOREIGN KEY ("businessId")
REFERENCES "Business"("id")
ON DELETE CASCADE
ON UPDATE CASCADE;

ALTER TABLE "AssetOpeningFinancialLink"
ADD CONSTRAINT "AssetOpeningFinancialLink_openingLine_fkey"
FOREIGN KEY ("openingLineId")
REFERENCES "AssetOpeningLine"("id")
ON DELETE RESTRICT
ON UPDATE CASCADE;

ALTER TABLE "AssetOpeningFinancialLink"
ADD CONSTRAINT "AssetOpeningFinancialLink_activatedAsset_fkey"
FOREIGN KEY ("activatedAssetId")
REFERENCES "Asset"("id")
ON DELETE SET NULL
ON UPDATE CASCADE;
