-- Transactional rollback companion for Lane B Procurement P1B.
DROP INDEX IF EXISTS "ProcurementPurchaseOrder_replacementPurchaseOrderId_idx";
DROP INDEX IF EXISTS "ProcurementPurchaseOrder_replacesPurchaseOrderId_idx";

ALTER TABLE "ProcurementPurchaseOrderLine"
  DROP CONSTRAINT IF EXISTS "ProcurementPurchaseOrderLine_notSuppliedQuantity_check";

ALTER TABLE "ProcurementPurchaseOrderLine"
  DROP COLUMN IF EXISTS "notSuppliedByUserId",
  DROP COLUMN IF EXISTS "notSuppliedAt",
  DROP COLUMN IF EXISTS "notSuppliedReason",
  DROP COLUMN IF EXISTS "notSuppliedQuantity";

ALTER TABLE "ProcurementPurchaseOrder"
  DROP COLUMN IF EXISTS "supplierSubstitutedByUserId",
  DROP COLUMN IF EXISTS "supplierSubstitutedAt",
  DROP COLUMN IF EXISTS "supplierSubstitutionReason",
  DROP COLUMN IF EXISTS "replacementPurchaseOrderId",
  DROP COLUMN IF EXISTS "replacesPurchaseOrderId";

DELETE FROM "_prisma_migrations"
WHERE "migration_name" = '20260814080000_lane_b_procurement_p1b_supplier_substitution';
