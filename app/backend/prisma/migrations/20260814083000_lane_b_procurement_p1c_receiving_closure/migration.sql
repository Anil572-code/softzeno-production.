-- SoftZeno Lane B W1 Procurement P1C
-- Additive receiving-tolerance evidence only.
ALTER TABLE "ProcurementGoodsReceiptLine"
  ADD COLUMN "overReceiptQuantity" DECIMAL(18,6) NOT NULL DEFAULT 0,
  ADD COLUMN "overReceiptTolerancePercent" DECIMAL(9,4) NOT NULL DEFAULT 0,
  ADD COLUMN "overReceiptReason" TEXT;
