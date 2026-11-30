-- Transactional rollback companion for P1I receiving/return line locations.
-- Application servers are required to be stopped during installation, so no
-- new multi-location receipt/return line can be created inside the build window.
BEGIN;

DROP INDEX IF EXISTS "ProcurementSupplierReturnLine_sourceLocationId_idx";

ALTER TABLE "ProcurementSupplierReturnLine"
  DROP CONSTRAINT IF EXISTS "ProcurementSupplierReturnLine_sourceLocationId_fkey";

ALTER TABLE "ProcurementSupplierReturnLine"
  DROP COLUMN IF EXISTS "sourceLocationId";

DROP INDEX IF EXISTS "ProcurementGoodsReceiptLine_destinationLocationId_idx";

ALTER TABLE "ProcurementGoodsReceiptLine"
  DROP CONSTRAINT IF EXISTS "ProcurementGoodsReceiptLine_destinationLocationId_fkey";

ALTER TABLE "ProcurementGoodsReceiptLine"
  DROP COLUMN IF EXISTS "destinationLocationId";

DELETE FROM "_prisma_migrations"
WHERE "migration_name" = '20260815142000_lane_b_procurement_p1i_receiving_line_locations';

COMMIT;
