BEGIN;

CREATE TABLE "RecipeCostingAnalysisRun" (
  "id" TEXT NOT NULL,
  "businessId" TEXT NOT NULL,
  "analysisNo" TEXT NOT NULL,
  "dateFrom" DATE NOT NULL,
  "dateTo" DATE NOT NULL,
  "outletId" TEXT,
  "menuItemId" TEXT,
  "invoiceCount" INTEGER NOT NULL DEFAULT 0,
  "menuItemCount" INTEGER NOT NULL DEFAULT 0,
  "grossSalesRevenue" DECIMAL(18,2) NOT NULL DEFAULT 0,
  "creditNoteAmount" DECIMAL(18,2) NOT NULL DEFAULT 0,
  "salesReturnAmount" DECIMAL(18,2) NOT NULL DEFAULT 0,
  "netSales" DECIMAL(18,2) NOT NULL DEFAULT 0,
  "standardCost" DECIMAL(18,6) NOT NULL DEFAULT 0,
  "actualSalesCost" DECIMAL(18,6) NOT NULL DEFAULT 0,
  "replacementCostVariance" DECIMAL(18,6) NOT NULL DEFAULT 0,
  "lossVarianceCost" DECIMAL(18,6) NOT NULL DEFAULT 0,
  "actualRecordedCost" DECIMAL(18,6) NOT NULL DEFAULT 0,
  "foodCostPercent" DECIMAL(9,4) NOT NULL DEFAULT 0,
  "operationalFoodCostPercent" DECIMAL(9,4) NOT NULL DEFAULT 0,
  "grossProfit" DECIMAL(18,6) NOT NULL DEFAULT 0,
  "grossMarginPercent" DECIMAL(9,4) NOT NULL DEFAULT 0,
  "recipeCoveragePercent" DECIMAL(9,4) NOT NULL DEFAULT 0,
  "sourceFingerprint" TEXT NOT NULL,
  "result" JSONB NOT NULL,
  "calculatedByUserId" TEXT,
  "calculatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "RecipeCostingAnalysisRun_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "RecipeCostingAnalysisRun_date_range_check"
    CHECK ("dateFrom" <= "dateTo"),
  CONSTRAINT "RecipeCostingAnalysisRun_nonnegative_counts_check"
    CHECK ("invoiceCount" >= 0 AND "menuItemCount" >= 0)
);

CREATE UNIQUE INDEX "RecipeCostingAnalysisRun_businessId_analysisNo_key"
  ON "RecipeCostingAnalysisRun"("businessId","analysisNo");

CREATE INDEX "RecipeCostingAnalysisRun_businessId_calculatedAt_idx"
  ON "RecipeCostingAnalysisRun"("businessId","calculatedAt");

CREATE INDEX "RecipeCostingAnalysisRun_businessId_dateFrom_dateTo_idx"
  ON "RecipeCostingAnalysisRun"("businessId","dateFrom","dateTo");

CREATE INDEX "RecipeCostingAnalysisRun_outletId_idx"
  ON "RecipeCostingAnalysisRun"("outletId");

CREATE INDEX "RecipeCostingAnalysisRun_menuItemId_idx"
  ON "RecipeCostingAnalysisRun"("menuItemId");

CREATE INDEX "RecipeCostingAnalysisRun_sourceFingerprint_idx"
  ON "RecipeCostingAnalysisRun"("sourceFingerprint");

COMMIT;
