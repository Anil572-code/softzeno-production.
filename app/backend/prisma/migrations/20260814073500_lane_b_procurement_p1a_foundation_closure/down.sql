-- Transactional rollback companion for the Lane B P1A installer.
DROP INDEX IF EXISTS "ProcurementPurchaseRequest_businessId_destinationLocationId_status_idx";
DROP INDEX IF EXISTS "ProcurementVendorProfile_vatNumber_idx";
DROP INDEX IF EXISTS "ProcurementVendorProfile_panNumber_idx";

ALTER TABLE "ProcurementSupplierBillLine"
  DROP CONSTRAINT IF EXISTS "ProcurementSupplierBillLine_purchaseClass_check";
ALTER TABLE "ProcurementPurchaseOrderLine"
  DROP CONSTRAINT IF EXISTS "ProcurementPurchaseOrderLine_purchaseClass_check";
ALTER TABLE "ProcurementPurchaseRequestLine"
  DROP CONSTRAINT IF EXISTS "ProcurementPurchaseRequestLine_purchaseClass_check";

ALTER TABLE "ProcurementSupplierBillLine"
  DROP COLUMN IF EXISTS "purchaseClass";
ALTER TABLE "ProcurementSupplierBill"
  DROP COLUMN IF EXISTS "goodsReceiptIds";
ALTER TABLE "ProcurementPurchaseOrderLine"
  DROP COLUMN IF EXISTS "purchaseClass";
ALTER TABLE "ProcurementPurchaseRequestLine"
  DROP COLUMN IF EXISTS "purchaseClass";
ALTER TABLE "ProcurementPurchaseRequest"
  DROP COLUMN IF EXISTS "requestingDepartment",
  DROP COLUMN IF EXISTS "destinationLocationId";
ALTER TABLE "ProcurementVendorProfile"
  DROP COLUMN IF EXISTS "suppliedCategories",
  DROP COLUMN IF EXISTS "documents",
  DROP COLUMN IF EXISTS "bankAccounts",
  DROP COLUMN IF EXISTS "contacts",
  DROP COLUMN IF EXISTS "tdsConfiguration",
  DROP COLUMN IF EXISTS "preferredPaymentMethod",
  DROP COLUMN IF EXISTS "website",
  DROP COLUMN IF EXISTS "vatNumber",
  DROP COLUMN IF EXISTS "panNumber",
  DROP COLUMN IF EXISTS "legalName";

DELETE FROM "_prisma_migrations"
WHERE "migration_name" = '20260814073500_lane_b_procurement_p1a_foundation_closure';
