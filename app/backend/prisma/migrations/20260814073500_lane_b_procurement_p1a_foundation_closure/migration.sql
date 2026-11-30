-- SoftZeno Lane B Wave 1 Procurement P1A foundation closure.
-- Additive only: supplier profile enrichment, purchase classification,
-- Purchase Request destination evidence, and explicit Goods Receipt links on Supplier Bills.

ALTER TABLE "ProcurementVendorProfile"
  ADD COLUMN "legalName" TEXT,
  ADD COLUMN "panNumber" TEXT,
  ADD COLUMN "vatNumber" TEXT,
  ADD COLUMN "website" TEXT,
  ADD COLUMN "preferredPaymentMethod" TEXT,
  ADD COLUMN "tdsConfiguration" JSONB,
  ADD COLUMN "contacts" JSONB,
  ADD COLUMN "bankAccounts" JSONB,
  ADD COLUMN "documents" JSONB,
  ADD COLUMN "suppliedCategories" JSONB;

ALTER TABLE "ProcurementPurchaseRequest"
  ADD COLUMN "destinationLocationId" TEXT,
  ADD COLUMN "requestingDepartment" TEXT;

ALTER TABLE "ProcurementPurchaseRequestLine"
  ADD COLUMN "purchaseClass" TEXT NOT NULL DEFAULT 'STOCK';

ALTER TABLE "ProcurementPurchaseOrderLine"
  ADD COLUMN "purchaseClass" TEXT NOT NULL DEFAULT 'STOCK';

ALTER TABLE "ProcurementSupplierBill"
  ADD COLUMN "goodsReceiptIds" JSONB;

ALTER TABLE "ProcurementSupplierBillLine"
  ADD COLUMN "purchaseClass" TEXT NOT NULL DEFAULT 'STOCK';

-- Preserve existing semantics. Inventory lines are stock. Historical non-stock lines
-- become ordinary non-stock expense until a user/Finance classification is refined.
UPDATE "ProcurementPurchaseRequestLine"
SET "purchaseClass" = CASE
  WHEN "lineType"::text = 'INVENTORY_ITEM' THEN 'STOCK'
  ELSE 'NON_STOCK_EXPENSE'
END;

UPDATE "ProcurementPurchaseOrderLine" pol
SET "purchaseClass" = COALESCE(prl."purchaseClass", CASE WHEN pol."inventoryItemId" IS NULL THEN 'NON_STOCK_EXPENSE' ELSE 'STOCK' END)
FROM "ProcurementPurchaseRequestLine" prl
WHERE prl."id" = pol."purchaseRequestLineId";

UPDATE "ProcurementPurchaseOrderLine"
SET "purchaseClass" = CASE WHEN "inventoryItemId" IS NULL THEN 'NON_STOCK_EXPENSE' ELSE 'STOCK' END
WHERE "purchaseClass" IS NULL OR "purchaseClass" = '';

UPDATE "ProcurementSupplierBillLine" bl
SET "purchaseClass" = COALESCE(pol."purchaseClass", CASE WHEN bl."inventoryItemId" IS NULL THEN 'NON_STOCK_EXPENSE' ELSE 'STOCK' END)
FROM "ProcurementPurchaseOrderLine" pol
WHERE pol."id" = bl."purchaseOrderLineId";

-- Existing Supplier Bills predate explicit Goods Receipt links. Do not fabricate
-- historical receipt-to-bill relationships. Their goodsReceiptIds remain NULL so
-- runtime can present them honestly as legacy/unknown until a governed edit establishes
-- explicit links. New bills store an explicit JSON array (including [] when none).

ALTER TABLE "ProcurementPurchaseRequestLine"
  ADD CONSTRAINT "ProcurementPurchaseRequestLine_purchaseClass_check"
  CHECK ("purchaseClass" IN ('STOCK', 'NON_STOCK_EXPENSE', 'SERVICE', 'CAPITAL_ASSET'));

ALTER TABLE "ProcurementPurchaseOrderLine"
  ADD CONSTRAINT "ProcurementPurchaseOrderLine_purchaseClass_check"
  CHECK ("purchaseClass" IN ('STOCK', 'NON_STOCK_EXPENSE', 'SERVICE', 'CAPITAL_ASSET'));

ALTER TABLE "ProcurementSupplierBillLine"
  ADD CONSTRAINT "ProcurementSupplierBillLine_purchaseClass_check"
  CHECK ("purchaseClass" IN ('STOCK', 'NON_STOCK_EXPENSE', 'SERVICE', 'CAPITAL_ASSET'));

CREATE INDEX "ProcurementVendorProfile_panNumber_idx"
  ON "ProcurementVendorProfile"("panNumber");
CREATE INDEX "ProcurementVendorProfile_vatNumber_idx"
  ON "ProcurementVendorProfile"("vatNumber");
CREATE INDEX "ProcurementPurchaseRequest_businessId_destinationLocationId_status_idx"
  ON "ProcurementPurchaseRequest"("businessId", "destinationLocationId", "status");
