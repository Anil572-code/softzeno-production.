BEGIN;

ALTER TABLE "InventoryCategory"
  ADD COLUMN "isTrashed" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN "trashedAt" TIMESTAMP(3);

ALTER TABLE "InventoryItemType"
  ADD COLUMN "isTrashed" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN "trashedAt" TIMESTAMP(3);

ALTER TABLE "InventoryLocation"
  ADD COLUMN "isTrashed" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN "trashedAt" TIMESTAMP(3);

ALTER TABLE "InventoryUnit"
  ADD COLUMN "isTrashed" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN "trashedAt" TIMESTAMP(3);

ALTER TABLE "InventoryStockActionReason"
  ADD COLUMN "isTrashed" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN "trashedAt" TIMESTAMP(3);

ALTER TABLE "InventoryItemUnitConversion"
  ADD COLUMN "isTrashed" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN "trashedAt" TIMESTAMP(3);

CREATE INDEX "InventoryCategory_isTrashed_idx" ON "InventoryCategory"("isTrashed");
CREATE INDEX "InventoryItemType_isTrashed_idx" ON "InventoryItemType"("isTrashed");
CREATE INDEX "InventoryLocation_isTrashed_idx" ON "InventoryLocation"("isTrashed");
CREATE INDEX "InventoryUnit_isTrashed_idx" ON "InventoryUnit"("isTrashed");
CREATE INDEX "InventoryStockActionReason_isTrashed_idx" ON "InventoryStockActionReason"("isTrashed");
CREATE INDEX "InventoryItemUnitConversion_isTrashed_idx" ON "InventoryItemUnitConversion"("isTrashed");

COMMIT;
