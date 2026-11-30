-- SoftZeno Lane B W1 Procurement P1I
-- Preserve the default receipt/return location at header level while giving
-- each accepted Goods Receipt line and each Supplier Return line its own
-- authoritative Inventory location.
BEGIN;

ALTER TABLE "ProcurementGoodsReceiptLine"
  ADD COLUMN "destinationLocationId" TEXT;

UPDATE "ProcurementGoodsReceiptLine" gl
SET "destinationLocationId" = gr."destinationLocationId"
FROM "ProcurementGoodsReceipt" gr
WHERE gr."id" = gl."goodsReceiptId"
  AND gl."destinationLocationId" IS NULL;

ALTER TABLE "ProcurementGoodsReceiptLine"
  ALTER COLUMN "destinationLocationId" SET NOT NULL;

ALTER TABLE "ProcurementGoodsReceiptLine"
  ADD CONSTRAINT "ProcurementGoodsReceiptLine_destinationLocationId_fkey"
  FOREIGN KEY ("destinationLocationId")
  REFERENCES "InventoryLocation"("id")
  ON DELETE RESTRICT
  ON UPDATE CASCADE;

CREATE INDEX "ProcurementGoodsReceiptLine_destinationLocationId_idx"
  ON "ProcurementGoodsReceiptLine"("destinationLocationId");

ALTER TABLE "ProcurementSupplierReturnLine"
  ADD COLUMN "sourceLocationId" TEXT;

UPDATE "ProcurementSupplierReturnLine" rl
SET "sourceLocationId" = r."sourceLocationId"
FROM "ProcurementSupplierReturn" r
WHERE r."id" = rl."supplierReturnId"
  AND rl."sourceLocationId" IS NULL;

ALTER TABLE "ProcurementSupplierReturnLine"
  ALTER COLUMN "sourceLocationId" SET NOT NULL;

ALTER TABLE "ProcurementSupplierReturnLine"
  ADD CONSTRAINT "ProcurementSupplierReturnLine_sourceLocationId_fkey"
  FOREIGN KEY ("sourceLocationId")
  REFERENCES "InventoryLocation"("id")
  ON DELETE RESTRICT
  ON UPDATE CASCADE;

CREATE INDEX "ProcurementSupplierReturnLine_sourceLocationId_idx"
  ON "ProcurementSupplierReturnLine"("sourceLocationId");

COMMIT;
