-- SoftZeno FISCAL / IRD Certification Readiness R1
-- Additive fiscal snapshot authority only. Existing fiscal documents remain immutable.

BEGIN;

DO $$ BEGIN
  CREATE TYPE "FiscalInvoicePaymentMode" AS ENUM ('CASH', 'CHEQUE', 'CREDIT', 'OTHER');
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

ALTER TABLE "MenuItem" ADD COLUMN IF NOT EXISTS "hsCode" TEXT;
ALTER TABLE "OrderItem" ADD COLUMN IF NOT EXISTS "hsCodeSnapshot" TEXT;
ALTER TABLE "TaxInvoiceItem" ADD COLUMN IF NOT EXISTS "hsCodeSnapshot" TEXT;

ALTER TABLE "TaxInvoice" ADD COLUMN IF NOT EXISTS "transactionAt" TIMESTAMP(3);
UPDATE "TaxInvoice"
SET "transactionAt" = COALESCE("transactionAt", "finalizedAt", "createdAt")
WHERE "transactionAt" IS NULL;
ALTER TABLE "TaxInvoice" ALTER COLUMN "transactionAt" SET NOT NULL;

ALTER TABLE "TaxInvoice" ADD COLUMN IF NOT EXISTS "paymentMode" "FiscalInvoicePaymentMode" NOT NULL DEFAULT 'OTHER';
ALTER TABLE "TaxInvoice" ADD COLUMN IF NOT EXISTS "discountRatePercent" DECIMAL(65,30) NOT NULL DEFAULT 0;

CREATE INDEX IF NOT EXISTS "TaxInvoice_transactionAt_idx" ON "TaxInvoice"("transactionAt");
CREATE INDEX IF NOT EXISTS "TaxInvoice_paymentMode_idx" ON "TaxInvoice"("paymentMode");

COMMIT;
