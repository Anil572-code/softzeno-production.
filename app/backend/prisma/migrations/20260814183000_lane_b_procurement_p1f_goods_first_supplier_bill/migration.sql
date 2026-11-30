BEGIN;

-- SoftZeno Lane B W1 Procurement P1F
-- Professional goods-first purchasing:
-- supplier may remain pending on an internal goods order until Supplier Bill,
-- and non-VAT/receipt documents may have no formal invoice number.

ALTER TABLE "ProcurementPurchaseOrder"
  ALTER COLUMN "supplierId" DROP NOT NULL;

ALTER TABLE "ProcurementSupplierBill"
  ALTER COLUMN "vendorInvoiceNumber" DROP NOT NULL,
  ADD COLUMN "documentType" TEXT NOT NULL DEFAULT 'VAT_INVOICE';

COMMIT;
