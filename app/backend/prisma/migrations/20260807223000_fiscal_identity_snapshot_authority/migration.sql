BEGIN;

ALTER TABLE "TaxInvoice"
ADD COLUMN "sellerSnapshot" JSONB;

COMMIT;
