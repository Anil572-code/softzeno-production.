-- Transactional rollback companion for 20260814083000_lane_b_procurement_p1c_receiving_closure
BEGIN;

ALTER TABLE "ProcurementGoodsReceiptLine"
  DROP COLUMN IF EXISTS "overReceiptReason",
  DROP COLUMN IF EXISTS "overReceiptTolerancePercent",
  DROP COLUMN IF EXISTS "overReceiptQuantity";

DELETE FROM "_prisma_migrations"
WHERE "migration_name" = '20260814083000_lane_b_procurement_p1c_receiving_closure';

COMMIT;
