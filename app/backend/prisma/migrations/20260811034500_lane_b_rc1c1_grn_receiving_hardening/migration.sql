BEGIN;

ALTER TABLE "ProcurementGoodsReceiptLine"
  ADD COLUMN IF NOT EXISTS "rejectedQuantity" DECIMAL(18,6) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS "rejectionReason" TEXT;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'ProcurementGoodsReceiptLine_rejectedQuantity_nonnegative'
  ) THEN
    ALTER TABLE "ProcurementGoodsReceiptLine"
      ADD CONSTRAINT "ProcurementGoodsReceiptLine_rejectedQuantity_nonnegative"
      CHECK ("rejectedQuantity" >= 0);
  END IF;
END $$;

COMMIT;
