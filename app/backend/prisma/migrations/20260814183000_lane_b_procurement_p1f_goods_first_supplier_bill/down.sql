-- Transactional rollback companion for 20260814183000_lane_b_procurement_p1f_goods_first_supplier_bill
-- The installer requires application servers stopped before mutation, so no
-- runtime rows can acquire new NULL values during the build window.
BEGIN;

ALTER TABLE "ProcurementSupplierBill"
  DROP COLUMN IF EXISTS "documentType";

ALTER TABLE "ProcurementSupplierBill"
  ALTER COLUMN "vendorInvoiceNumber" SET NOT NULL;

ALTER TABLE "ProcurementPurchaseOrder"
  ALTER COLUMN "supplierId" SET NOT NULL;

DELETE FROM "_prisma_migrations"
WHERE "migration_name" = '20260814183000_lane_b_procurement_p1f_goods_first_supplier_bill';

COMMIT;
