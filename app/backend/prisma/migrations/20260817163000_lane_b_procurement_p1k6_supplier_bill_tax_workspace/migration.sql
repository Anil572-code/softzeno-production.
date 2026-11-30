BEGIN;

-- SoftZeno Lane B - Procurement P1K.6
-- Supplier Bill Tax & Workspace Authority
-- Nepal VAT handling: system-controlled standard VAT, explicit tax treatment,
-- VAT-included / VAT-excluded price basis, and supplier invoice reconciliation.

ALTER TABLE "ProcurementSupplierBill"
  ADD COLUMN "defaultTaxTreatment" TEXT NOT NULL DEFAULT 'NON_VAT',
  ADD COLUMN "priceBasis" TEXT NOT NULL DEFAULT 'NOT_APPLICABLE',
  ADD COLUMN "supplierInvoiceTotal" DECIMAL(18,2),
  ADD COLUMN "reconciliationDifference" DECIMAL(18,2) NOT NULL DEFAULT 0,
  ADD COLUMN "reconciliationStatus" TEXT NOT NULL DEFAULT 'NOT_CHECKED';

ALTER TABLE "ProcurementSupplierBillLine"
  ADD COLUMN "enteredUnitCost" DECIMAL(18,6) NOT NULL DEFAULT 0,
  ADD COLUMN "taxTreatment" TEXT NOT NULL DEFAULT 'NON_VAT',
  ADD COLUMN "priceBasis" TEXT NOT NULL DEFAULT 'NOT_APPLICABLE';

-- Historical Supplier Bill rows were created before explicit tax treatment and
-- invoice-total reconciliation existed. Preserve their financial amounts exactly.
-- Do not guess whether a historical zero-VAT VAT invoice was exempt or zero-rated.
UPDATE "ProcurementSupplierBillLine" AS line
SET
  "enteredUnitCost" = line."unitCost",
  "taxTreatment" = CASE
    WHEN line."taxRate" > 0 THEN 'STANDARD_VAT'
    WHEN bill."documentType" = 'VAT_INVOICE' THEN 'LEGACY_UNCLASSIFIED_ZERO'
    ELSE 'NON_VAT'
  END,
  "priceBasis" = CASE
    WHEN line."taxRate" > 0 THEN 'VAT_EXCLUDED'
    ELSE 'NOT_APPLICABLE'
  END
FROM "ProcurementSupplierBill" AS bill
WHERE bill."id" = line."supplierBillId";

UPDATE "ProcurementSupplierBill"
SET
  "defaultTaxTreatment" = CASE
    WHEN "documentType" = 'VAT_INVOICE' AND "taxAmount" > 0 THEN 'STANDARD_VAT'
    WHEN "documentType" = 'VAT_INVOICE' THEN 'LEGACY_UNCLASSIFIED_ZERO'
    ELSE 'NON_VAT'
  END,
  "priceBasis" = CASE
    WHEN "documentType" = 'VAT_INVOICE' AND "taxAmount" > 0 THEN 'VAT_EXCLUDED'
    ELSE 'NOT_APPLICABLE'
  END,
  "supplierInvoiceTotal" = "totalAmount",
  "reconciliationDifference" = 0,
  "reconciliationStatus" = 'LEGACY_BASELINE';

-- Database-level guards keep new tax metadata inside the controlled vocabulary.
-- LEGACY_UNCLASSIFIED_ZERO is allowed only so historical zero-VAT VAT invoices
-- can remain honest until a user reviews the original evidence.
ALTER TABLE "ProcurementSupplierBill"
  ADD CONSTRAINT "ProcurementSupplierBill_defaultTaxTreatment_check"
    CHECK ("defaultTaxTreatment" IN ('STANDARD_VAT','VAT_EXEMPT','ZERO_RATED','NON_VAT','LEGACY_UNCLASSIFIED_ZERO')),
  ADD CONSTRAINT "ProcurementSupplierBill_priceBasis_check"
    CHECK ("priceBasis" IN ('VAT_INCLUDED','VAT_EXCLUDED','NOT_APPLICABLE')),
  ADD CONSTRAINT "ProcurementSupplierBill_reconciliationStatus_check"
    CHECK ("reconciliationStatus" IN ('NOT_CHECKED','MATCHED','VARIANCE','LEGACY_BASELINE')),
  ADD CONSTRAINT "ProcurementSupplierBill_supplierInvoiceTotal_check"
    CHECK ("supplierInvoiceTotal" IS NULL OR "supplierInvoiceTotal" >= 0);

ALTER TABLE "ProcurementSupplierBillLine"
  ADD CONSTRAINT "ProcurementSupplierBillLine_taxTreatment_check"
    CHECK ("taxTreatment" IN ('STANDARD_VAT','VAT_EXEMPT','ZERO_RATED','NON_VAT','LEGACY_UNCLASSIFIED_ZERO')),
  ADD CONSTRAINT "ProcurementSupplierBillLine_priceBasis_check"
    CHECK ("priceBasis" IN ('VAT_INCLUDED','VAT_EXCLUDED','NOT_APPLICABLE'));

COMMIT;
