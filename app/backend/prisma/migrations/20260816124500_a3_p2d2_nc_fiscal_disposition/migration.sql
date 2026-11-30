BEGIN;

ALTER TABLE "TaxInvoice"
  ADD COLUMN IF NOT EXISTS "customerReliefAmount" DECIMAL(65,30) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS "customerPayableAmount" DECIMAL(65,30),
  ADD COLUMN IF NOT EXISTS "fiscalDispositionCode" TEXT,
  ADD COLUMN IF NOT EXISTS "fiscalRuleVersion" TEXT,
  ADD COLUMN IF NOT EXISTS "fiscalResolvedAt" TIMESTAMP(3),
  ADD COLUMN IF NOT EXISTS "fiscalResolvedByUserId" TEXT,
  ADD COLUMN IF NOT EXISTS "chargeTreatmentSummarySnapshot" JSONB;

ALTER TABLE "TaxInvoiceItem"
  ADD COLUMN IF NOT EXISTS "originalQuantity" INTEGER,
  ADD COLUMN IF NOT EXISTS "originalUnitPrice" DECIMAL(65,30),
  ADD COLUMN IF NOT EXISTS "originalGrossValue" DECIMAL(65,30),
  ADD COLUMN IF NOT EXISTS "chargeTreatment" TEXT,
  ADD COLUMN IF NOT EXISTS "treatedQuantity" INTEGER,
  ADD COLUMN IF NOT EXISTS "reasonCode" TEXT,
  ADD COLUMN IF NOT EXISTS "reasonDetails" TEXT,
  ADD COLUMN IF NOT EXISTS "treatmentAppliedByUserId" TEXT,
  ADD COLUMN IF NOT EXISTS "treatmentAppliedAt" TIMESTAMP(3),
  ADD COLUMN IF NOT EXISTS "customerReliefAmount" DECIMAL(65,30) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS "customerChargeAmount" DECIMAL(65,30),
  ADD COLUMN IF NOT EXISTS "fiscalDispositionCode" TEXT,
  ADD COLUMN IF NOT EXISTS "fiscalRuleVersion" TEXT,
  ADD COLUMN IF NOT EXISTS "fiscalResolvedAt" TIMESTAMP(3),
  ADD COLUMN IF NOT EXISTS "fiscalResolvedByUserId" TEXT,
  ADD COLUMN IF NOT EXISTS "operationalTreatmentContractVersion" TEXT,
  ADD COLUMN IF NOT EXISTS "productionIdentitySnapshot" JSONB;

CREATE INDEX IF NOT EXISTS "TaxInvoice_fiscalDispositionCode_idx"
  ON "TaxInvoice"("fiscalDispositionCode");

CREATE INDEX IF NOT EXISTS "TaxInvoiceItem_chargeTreatment_idx"
  ON "TaxInvoiceItem"("chargeTreatment");

CREATE INDEX IF NOT EXISTS "TaxInvoiceItem_fiscalDispositionCode_idx"
  ON "TaxInvoiceItem"("fiscalDispositionCode");

COMMIT;
