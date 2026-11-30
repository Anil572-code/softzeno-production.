CREATE TYPE "AssetDisposalMethod" AS ENUM ('SALE','SCRAP','DONATION','WRITE_OFF','OTHER');

CREATE TYPE "AssetDisposalCaseStatus" AS ENUM (
  'DRAFT','SUBMITTED','APPROVED','COMPLETED','CANCELLED','REVERSED'
);

CREATE TYPE "AssetDisposalIntegrationStatus" AS ENUM (
  'NOT_REQUIRED','NOT_ENABLED','NOT_LINKED','DRAFT','APPROVED','POSTED','CANCELLED','REVERSED','ERROR'
);

CREATE TABLE "AssetDisposalCase" (
  "id" TEXT NOT NULL,
  "businessId" TEXT NOT NULL,
  "assetId" TEXT NOT NULL,
  "attemptNumber" INTEGER NOT NULL,
  "status" "AssetDisposalCaseStatus" NOT NULL DEFAULT 'DRAFT',
  "openSlot" TEXT DEFAULT 'OPEN',
  "method" "AssetDisposalMethod" NOT NULL,
  "disposalDate" TIMESTAMP(3) NOT NULL,
  "proceedsAmount" DECIMAL(18,2) NOT NULL DEFAULT 0,
  "proceedsAccountId" TEXT,
  "note" TEXT,
  "preDisposalLifecycleStatus" "AssetLifecycleStatus" NOT NULL,
  "financeRequired" BOOLEAN NOT NULL DEFAULT false,
  "integrationStatus" "AssetDisposalIntegrationStatus" NOT NULL DEFAULT 'NOT_REQUIRED',
  "financeLinkType" TEXT,
  "financeFixedAssetId" TEXT,
  "financeAssetCode" TEXT,
  "financeDisposalId" TEXT,
  "financeDisposalNumber" TEXT,
  "financeDisposalStatus" TEXT,
  "financeDisposalVersion" INTEGER,
  "lastError" TEXT,
  "createdById" TEXT NOT NULL,
  "createdByName" TEXT,
  "submittedAt" TIMESTAMP(3),
  "submittedById" TEXT,
  "submittedByName" TEXT,
  "approvedAt" TIMESTAMP(3),
  "approvedById" TEXT,
  "approvedByName" TEXT,
  "completedAt" TIMESTAMP(3),
  "completedById" TEXT,
  "completedByName" TEXT,
  "cancelledAt" TIMESTAMP(3),
  "cancelledById" TEXT,
  "cancelledByName" TEXT,
  "cancellationReason" TEXT,
  "reversedAt" TIMESTAMP(3),
  "reversedById" TEXT,
  "reversedByName" TEXT,
  "reversalReason" TEXT,
  "reversalPostingDate" TIMESTAMP(3),
  "version" INTEGER NOT NULL DEFAULT 1,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "AssetDisposalCase_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "AssetDisposalCase_business_asset_attempt_key"
ON "AssetDisposalCase"("businessId","assetId","attemptNumber");

CREATE UNIQUE INDEX "AssetDisposalCase_asset_openSlot_key"
ON "AssetDisposalCase"("assetId","openSlot");

CREATE INDEX "AssetDisposalCase_business_status_created_idx"
ON "AssetDisposalCase"("businessId","status","createdAt");

CREATE INDEX "AssetDisposalCase_asset_status_idx"
ON "AssetDisposalCase"("assetId","status");

CREATE INDEX "AssetDisposalCase_business_financeDisposal_idx"
ON "AssetDisposalCase"("businessId","financeDisposalId");

ALTER TABLE "AssetDisposalCase"
ADD CONSTRAINT "AssetDisposalCase_business_fkey"
FOREIGN KEY ("businessId") REFERENCES "Business"("id")
ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "AssetDisposalCase"
ADD CONSTRAINT "AssetDisposalCase_asset_fkey"
FOREIGN KEY ("assetId") REFERENCES "Asset"("id")
ON DELETE RESTRICT ON UPDATE CASCADE;
