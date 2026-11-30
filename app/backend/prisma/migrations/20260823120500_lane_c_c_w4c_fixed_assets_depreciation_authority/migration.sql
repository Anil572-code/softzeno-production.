-- Lane-C C-W4C-R1 recovery correction
-- PostgreSQL identifiers are limited to 63 bytes. C-W4C v1.0.0 had two long index names that truncated to the same relation name.
-- This migration uses explicit short stable index names and an explicit transaction.
BEGIN;

-- Lane-C C-W4C
-- Fixed Assets + Book Depreciation + Disposal Authority
-- Additive only. Existing Finance/GL/AR/AP/Banking/Payroll authorities remain unchanged.

CREATE TYPE "FinanceFixedAssetStatus" AS ENUM ('DRAFT','ACTIVE','DISPOSED','CANCELLED');
CREATE TYPE "FinanceFixedAssetDepreciationMethod" AS ENUM ('STRAIGHT_LINE','DECLINING_BALANCE');
CREATE TYPE "FinanceFixedAssetDepreciationRunStatus" AS ENUM ('DRAFT','APPROVED','POSTED','CANCELLED','REVERSED');
CREATE TYPE "FinanceFixedAssetDisposalStatus" AS ENUM ('DRAFT','APPROVED','POSTED','CANCELLED','REVERSED');

CREATE TABLE "FinanceFixedAsset" (
  "id" TEXT NOT NULL,
  "businessId" TEXT NOT NULL,
  "assetCode" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "category" TEXT,
  "description" TEXT,
  "status" "FinanceFixedAssetStatus" NOT NULL DEFAULT 'DRAFT',
  "sourceJournalId" TEXT NOT NULL,
  "sourceJournalLineId" TEXT NOT NULL,
  "sourceJournalNumber" TEXT NOT NULL,
  "sourceDocumentType" TEXT,
  "sourceDocumentId" TEXT,
  "sourceDocumentNumber" TEXT,
  "acquisitionDate" TIMESTAMP(3) NOT NULL,
  "capitalizationDate" TIMESTAMP(3) NOT NULL,
  "depreciationStartDate" TIMESTAMP(3) NOT NULL,
  "acquisitionCost" DECIMAL(18,2) NOT NULL,
  "residualValue" DECIMAL(18,2) NOT NULL DEFAULT 0,
  "depreciationMethod" "FinanceFixedAssetDepreciationMethod" NOT NULL,
  "usefulLifeMonths" INTEGER NOT NULL,
  "annualRatePercent" DECIMAL(9,4),
  "dimensionSnapshot" JSONB,
  "activatedAt" TIMESTAMP(3),
  "activatedById" TEXT,
  "activatedByName" TEXT,
  "cancelledAt" TIMESTAMP(3),
  "cancelledById" TEXT,
  "cancelledByName" TEXT,
  "cancelReason" TEXT,
  "disposedAt" TIMESTAMP(3),
  "disposedById" TEXT,
  "disposedByName" TEXT,
  "version" INTEGER NOT NULL DEFAULT 1,
  "createdById" TEXT,
  "createdByName" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "FinanceFixedAsset_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "FinanceFixedAssetDepreciationRun" (
  "id" TEXT NOT NULL,
  "businessId" TEXT NOT NULL,
  "accountingPeriodId" TEXT NOT NULL,
  "fiscalYearId" TEXT NOT NULL,
  "periodKeySnapshot" TEXT NOT NULL,
  "periodNameSnapshot" TEXT NOT NULL,
  "periodStartsAtSnapshot" TIMESTAMP(3) NOT NULL,
  "periodEndsAtSnapshot" TIMESTAMP(3) NOT NULL,
  "revision" INTEGER NOT NULL,
  "runNumber" TEXT NOT NULL,
  "status" "FinanceFixedAssetDepreciationRunStatus" NOT NULL DEFAULT 'DRAFT',
  "lineCount" INTEGER NOT NULL DEFAULT 0,
  "totalDepreciation" DECIMAL(18,2) NOT NULL DEFAULT 0,
  "calculationFingerprint" TEXT NOT NULL,
  "createdById" TEXT,
  "createdByName" TEXT,
  "approvedAt" TIMESTAMP(3),
  "approvedById" TEXT,
  "approvedByName" TEXT,
  "postedAt" TIMESTAMP(3),
  "postedById" TEXT,
  "postedByName" TEXT,
  "postedJournalId" TEXT,
  "postedJournalNumber" TEXT,
  "cancelledAt" TIMESTAMP(3),
  "cancelledById" TEXT,
  "cancelledByName" TEXT,
  "cancelReason" TEXT,
  "reversedAt" TIMESTAMP(3),
  "reversedById" TEXT,
  "reversedByName" TEXT,
  "reversalReason" TEXT,
  "reversalJournalId" TEXT,
  "reversalJournalNumber" TEXT,
  "version" INTEGER NOT NULL DEFAULT 1,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "FinanceFixedAssetDepreciationRun_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "FinanceFixedAssetDepreciationRunLine" (
  "id" TEXT NOT NULL,
  "businessId" TEXT NOT NULL,
  "runId" TEXT NOT NULL,
  "assetId" TEXT NOT NULL,
  "assetCodeSnapshot" TEXT NOT NULL,
  "assetNameSnapshot" TEXT NOT NULL,
  "acquisitionCostSnapshot" DECIMAL(18,2) NOT NULL,
  "residualValueSnapshot" DECIMAL(18,2) NOT NULL,
  "usefulLifeMonthsSnapshot" INTEGER NOT NULL,
  "annualRatePercentSnapshot" DECIMAL(9,4),
  "depreciationMethodSnapshot" "FinanceFixedAssetDepreciationMethod" NOT NULL,
  "elapsedMonthsThroughPeriod" INTEGER NOT NULL,
  "openingAccumulatedDepreciation" DECIMAL(18,2) NOT NULL,
  "depreciationAmount" DECIMAL(18,2) NOT NULL,
  "closingAccumulatedDepreciation" DECIMAL(18,2) NOT NULL,
  "closingNetBookValue" DECIMAL(18,2) NOT NULL,
  "dimensionSnapshot" JSONB,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "FinanceFixedAssetDepreciationRunLine_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "FinanceFixedAssetDisposal" (
  "id" TEXT NOT NULL,
  "businessId" TEXT NOT NULL,
  "assetId" TEXT NOT NULL,
  "revision" INTEGER NOT NULL,
  "disposalNumber" TEXT NOT NULL,
  "status" "FinanceFixedAssetDisposalStatus" NOT NULL DEFAULT 'DRAFT',
  "disposalDate" TIMESTAMP(3) NOT NULL,
  "proceedsAmount" DECIMAL(18,2) NOT NULL DEFAULT 0,
  "proceedsAccountId" TEXT,
  "proceedsAccountCode" TEXT,
  "proceedsAccountName" TEXT,
  "acquisitionCostSnapshot" DECIMAL(18,2) NOT NULL,
  "accumulatedDepreciation" DECIMAL(18,2) NOT NULL,
  "netBookValue" DECIMAL(18,2) NOT NULL,
  "gainAmount" DECIMAL(18,2) NOT NULL DEFAULT 0,
  "lossAmount" DECIMAL(18,2) NOT NULL DEFAULT 0,
  "calculationFingerprint" TEXT NOT NULL,
  "note" TEXT,
  "createdById" TEXT,
  "createdByName" TEXT,
  "approvedAt" TIMESTAMP(3),
  "approvedById" TEXT,
  "approvedByName" TEXT,
  "postedAt" TIMESTAMP(3),
  "postedById" TEXT,
  "postedByName" TEXT,
  "postedJournalId" TEXT,
  "postedJournalNumber" TEXT,
  "cancelledAt" TIMESTAMP(3),
  "cancelledById" TEXT,
  "cancelledByName" TEXT,
  "cancelReason" TEXT,
  "reversedAt" TIMESTAMP(3),
  "reversedById" TEXT,
  "reversedByName" TEXT,
  "reversalReason" TEXT,
  "reversalJournalId" TEXT,
  "reversalJournalNumber" TEXT,
  "version" INTEGER NOT NULL DEFAULT 1,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "FinanceFixedAssetDisposal_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "FinanceFixedAsset_businessId_assetCode_key" ON "FinanceFixedAsset"("businessId","assetCode");
CREATE INDEX "FinanceFixedAsset_businessId_status_idx" ON "FinanceFixedAsset"("businessId","status");
CREATE INDEX "FinanceFixedAsset_businessId_sourceJournalLineId_idx" ON "FinanceFixedAsset"("businessId","sourceJournalLineId");
CREATE INDEX "FinanceFixedAsset_businessId_depreciationStartDate_idx" ON "FinanceFixedAsset"("businessId","depreciationStartDate");
CREATE INDEX "FinanceFixedAsset_sourceJournalId_idx" ON "FinanceFixedAsset"("sourceJournalId");

CREATE UNIQUE INDEX "FinanceFixedAssetDepreciationRun_businessId_runNumber_key" ON "FinanceFixedAssetDepreciationRun"("businessId","runNumber");
CREATE UNIQUE INDEX "FFADR_business_period_revision_key" ON "FinanceFixedAssetDepreciationRun"("businessId","accountingPeriodId","revision");
CREATE INDEX "FinanceFixedAssetDepreciationRun_businessId_status_idx" ON "FinanceFixedAssetDepreciationRun"("businessId","status");
CREATE INDEX "FFADR_business_period_idx" ON "FinanceFixedAssetDepreciationRun"("businessId","accountingPeriodId");
CREATE INDEX "FFADR_business_period_end_idx" ON "FinanceFixedAssetDepreciationRun"("businessId","periodEndsAtSnapshot");
CREATE INDEX "FinanceFixedAssetDepreciationRun_postedJournalId_idx" ON "FinanceFixedAssetDepreciationRun"("postedJournalId");

CREATE UNIQUE INDEX "FinanceFixedAssetDepreciationRunLine_runId_assetId_key" ON "FinanceFixedAssetDepreciationRunLine"("runId","assetId");
CREATE INDEX "FinanceFixedAssetDepreciationRunLine_businessId_assetId_idx" ON "FinanceFixedAssetDepreciationRunLine"("businessId","assetId");
CREATE INDEX "FinanceFixedAssetDepreciationRunLine_businessId_runId_idx" ON "FinanceFixedAssetDepreciationRunLine"("businessId","runId");

CREATE UNIQUE INDEX "FinanceFixedAssetDisposal_businessId_disposalNumber_key" ON "FinanceFixedAssetDisposal"("businessId","disposalNumber");
CREATE UNIQUE INDEX "FinanceFixedAssetDisposal_businessId_assetId_revision_key" ON "FinanceFixedAssetDisposal"("businessId","assetId","revision");
CREATE INDEX "FinanceFixedAssetDisposal_businessId_status_idx" ON "FinanceFixedAssetDisposal"("businessId","status");
CREATE INDEX "FinanceFixedAssetDisposal_businessId_assetId_idx" ON "FinanceFixedAssetDisposal"("businessId","assetId");
CREATE INDEX "FinanceFixedAssetDisposal_businessId_disposalDate_idx" ON "FinanceFixedAssetDisposal"("businessId","disposalDate");
CREATE INDEX "FinanceFixedAssetDisposal_postedJournalId_idx" ON "FinanceFixedAssetDisposal"("postedJournalId");

ALTER TABLE "FinanceFixedAsset" ADD CONSTRAINT "FinanceFixedAsset_businessId_fkey" FOREIGN KEY ("businessId") REFERENCES "Business"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "FinanceFixedAsset" ADD CONSTRAINT "FinanceFixedAsset_sourceJournalId_fkey" FOREIGN KEY ("sourceJournalId") REFERENCES "FinanceJournal"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "FinanceFixedAsset" ADD CONSTRAINT "FinanceFixedAsset_sourceJournalLineId_fkey" FOREIGN KEY ("sourceJournalLineId") REFERENCES "FinanceJournalLine"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "FinanceFixedAssetDepreciationRun" ADD CONSTRAINT "FinanceFixedAssetDepreciationRun_businessId_fkey" FOREIGN KEY ("businessId") REFERENCES "Business"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "FinanceFixedAssetDepreciationRun" ADD CONSTRAINT "FinanceFixedAssetDepreciationRun_accountingPeriodId_fkey" FOREIGN KEY ("accountingPeriodId") REFERENCES "FinanceAccountingPeriod"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "FinanceFixedAssetDepreciationRun" ADD CONSTRAINT "FinanceFixedAssetDepreciationRun_fiscalYearId_fkey" FOREIGN KEY ("fiscalYearId") REFERENCES "FiscalYear"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "FinanceFixedAssetDepreciationRun" ADD CONSTRAINT "FinanceFixedAssetDepreciationRun_postedJournalId_fkey" FOREIGN KEY ("postedJournalId") REFERENCES "FinanceJournal"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "FinanceFixedAssetDepreciationRun" ADD CONSTRAINT "FinanceFixedAssetDepreciationRun_reversalJournalId_fkey" FOREIGN KEY ("reversalJournalId") REFERENCES "FinanceJournal"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "FinanceFixedAssetDepreciationRunLine" ADD CONSTRAINT "FinanceFixedAssetDepreciationRunLine_businessId_fkey" FOREIGN KEY ("businessId") REFERENCES "Business"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "FinanceFixedAssetDepreciationRunLine" ADD CONSTRAINT "FinanceFixedAssetDepreciationRunLine_runId_fkey" FOREIGN KEY ("runId") REFERENCES "FinanceFixedAssetDepreciationRun"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "FinanceFixedAssetDepreciationRunLine" ADD CONSTRAINT "FinanceFixedAssetDepreciationRunLine_assetId_fkey" FOREIGN KEY ("assetId") REFERENCES "FinanceFixedAsset"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "FinanceFixedAssetDisposal" ADD CONSTRAINT "FinanceFixedAssetDisposal_businessId_fkey" FOREIGN KEY ("businessId") REFERENCES "Business"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "FinanceFixedAssetDisposal" ADD CONSTRAINT "FinanceFixedAssetDisposal_assetId_fkey" FOREIGN KEY ("assetId") REFERENCES "FinanceFixedAsset"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "FinanceFixedAssetDisposal" ADD CONSTRAINT "FinanceFixedAssetDisposal_proceedsAccountId_fkey" FOREIGN KEY ("proceedsAccountId") REFERENCES "FinanceAccount"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "FinanceFixedAssetDisposal" ADD CONSTRAINT "FinanceFixedAssetDisposal_postedJournalId_fkey" FOREIGN KEY ("postedJournalId") REFERENCES "FinanceJournal"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "FinanceFixedAssetDisposal" ADD CONSTRAINT "FinanceFixedAssetDisposal_reversalJournalId_fkey" FOREIGN KEY ("reversalJournalId") REFERENCES "FinanceJournal"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

COMMIT;
