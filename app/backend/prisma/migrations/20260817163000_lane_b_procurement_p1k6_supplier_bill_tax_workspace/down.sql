-- Manual emergency rollback companion for P1K.6.
-- Use only under controlled database recovery; dropping these columns removes
-- P1K.6 tax-treatment/reconciliation metadata.

ALTER TABLE "ProcurementSupplierBillLine"
  DROP COLUMN IF EXISTS "priceBasis",
  DROP COLUMN IF EXISTS "taxTreatment",
  DROP COLUMN IF EXISTS "enteredUnitCost";

ALTER TABLE "ProcurementSupplierBill"
  DROP COLUMN IF EXISTS "reconciliationStatus",
  DROP COLUMN IF EXISTS "reconciliationDifference",
  DROP COLUMN IF EXISTS "supplierInvoiceTotal",
  DROP COLUMN IF EXISTS "priceBasis",
  DROP COLUMN IF EXISTS "defaultTaxTreatment";
