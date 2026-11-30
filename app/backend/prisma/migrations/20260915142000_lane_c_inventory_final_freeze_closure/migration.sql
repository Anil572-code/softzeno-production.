-- LANE-C Inventory final freeze closure
-- Inventory store identity is outlet-owned. Different outlets may use the same
-- professional store name/code without colliding at the Business tenant level.
-- Existing business-wide legacy/system holding rows remain compatible because
-- PostgreSQL unique indexes permit multiple NULL outletId values.

DROP INDEX IF EXISTS "InventoryLocation_businessId_name_key";
DROP INDEX IF EXISTS "InventoryLocation_businessId_code_key";

CREATE UNIQUE INDEX "InventoryLocation_businessId_outletId_name_key"
ON "InventoryLocation"("businessId", "outletId", "name");

CREATE UNIQUE INDEX "InventoryLocation_businessId_outletId_code_key"
ON "InventoryLocation"("businessId", "outletId", "code");
