BEGIN;

-- Lane B RC1C2: canonical Procurement Supplier Returns.
-- Additive only. No existing purchasing, Inventory, Supplier, Ledger, or Finance history is rewritten.

CREATE TYPE "ProcurementSupplierReturnStatus" AS ENUM (
  'DRAFT',
  'SUBMITTED',
  'APPROVED',
  'POSTED',
  'REJECTED',
  'CANCELLED',
  'REVERSED'
);

CREATE TYPE "ProcurementSupplierReturnResolution" AS ENUM (
  'REPLACEMENT',
  'SUPPLIER_CREDIT'
);

CREATE TYPE "ProcurementSupplierReturnResolutionStatus" AS ENUM (
  'PENDING',
  'RESOLVED'
);

CREATE TABLE "ProcurementSupplierReturn" (
  "id" TEXT NOT NULL,
  "businessId" TEXT NOT NULL,
  "returnNumber" TEXT NOT NULL,
  "supplierId" TEXT NOT NULL,
  "purchaseOrderId" TEXT NOT NULL,
  "goodsReceiptId" TEXT NOT NULL,
  "sourceLocationId" TEXT NOT NULL,
  "outletId" TEXT,
  "inventoryDocumentId" TEXT,
  "replacementInventoryDocumentId" TEXT,
  "status" "ProcurementSupplierReturnStatus" NOT NULL DEFAULT 'DRAFT',
  "resolution" "ProcurementSupplierReturnResolution" NOT NULL,
  "resolutionStatus" "ProcurementSupplierReturnResolutionStatus" NOT NULL DEFAULT 'PENDING',
  "returnDate" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "supplierReturnReference" TEXT,
  "reason" TEXT NOT NULL,
  "notes" TEXT,
  "expectedCreditAmount" DECIMAL(18,2) NOT NULL DEFAULT 0,
  "supplierCreditNoteNumber" TEXT,
  "supplierCreditAmount" DECIMAL(18,2),
  "supplierCreditDate" TIMESTAMP(3),
  "createdByUserId" TEXT NOT NULL,
  "submittedAt" TIMESTAMP(3),
  "submittedByUserId" TEXT,
  "approvedAt" TIMESTAMP(3),
  "approvedByUserId" TEXT,
  "rejectedAt" TIMESTAMP(3),
  "rejectedByUserId" TEXT,
  "rejectReason" TEXT,
  "postedAt" TIMESTAMP(3),
  "postedByUserId" TEXT,
  "cancelledAt" TIMESTAMP(3),
  "cancelledByUserId" TEXT,
  "cancelReason" TEXT,
  "reversedAt" TIMESTAMP(3),
  "reversedByUserId" TEXT,
  "reversalReason" TEXT,
  "replacementReceiptDate" TIMESTAMP(3),
  "replacementSupplierDeliveryNote" TEXT,
  "replacementNotes" TEXT,
  "replacementReceivedAt" TIMESTAMP(3),
  "replacementReceivedByUserId" TEXT,
  "version" INTEGER NOT NULL DEFAULT 1,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "ProcurementSupplierReturn_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "ProcurementSupplierReturn_reason_check" CHECK (length(btrim("reason")) > 0),
  CONSTRAINT "ProcurementSupplierReturn_expectedCreditAmount_check" CHECK ("expectedCreditAmount" >= 0),
  CONSTRAINT "ProcurementSupplierReturn_supplierCreditAmount_check" CHECK ("supplierCreditAmount" IS NULL OR "supplierCreditAmount" > 0)
);

CREATE TABLE "ProcurementSupplierReturnLine" (
  "id" TEXT NOT NULL,
  "supplierReturnId" TEXT NOT NULL,
  "goodsReceiptLineId" TEXT NOT NULL,
  "purchaseOrderLineId" TEXT NOT NULL,
  "inventoryItemId" TEXT NOT NULL,
  "inventoryBatchId" TEXT,
  "sourceUnitId" TEXT,
  "returnQuantity" DECIMAL(18,6) NOT NULL,
  "unitCost" DECIMAL(18,6) NOT NULL,
  "expectedCreditAmount" DECIMAL(18,2) NOT NULL DEFAULT 0,
  "note" TEXT,
  "sortOrder" INTEGER NOT NULL DEFAULT 0,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "ProcurementSupplierReturnLine_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "ProcurementSupplierReturnLine_returnQuantity_check" CHECK ("returnQuantity" > 0),
  CONSTRAINT "ProcurementSupplierReturnLine_expectedCreditAmount_check" CHECK ("expectedCreditAmount" >= 0)
);

CREATE TABLE "ProcurementSupplierReturnFinanceHandoff" (
  "id" TEXT NOT NULL,
  "businessId" TEXT NOT NULL,
  "supplierReturnId" TEXT NOT NULL,
  "eventType" TEXT NOT NULL,
  "eventId" TEXT NOT NULL,
  "idempotencyKey" TEXT NOT NULL,
  "sourceVersion" INTEGER NOT NULL,
  "payload" JSONB NOT NULL,
  "status" "ProcurementFinanceHandoffStatus" NOT NULL DEFAULT 'READY',
  "acceptedAccountingEventId" TEXT,
  "postedJournalId" TEXT,
  "failureMessage" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "ProcurementSupplierReturnFinanceHandoff_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "ProcurementSupplierReturn_businessId_returnNumber_key"
  ON "ProcurementSupplierReturn"("businessId", "returnNumber");
CREATE UNIQUE INDEX "ProcurementSupplierReturn_businessId_supplierId_supplierCreditNoteNumber_key"
  ON "ProcurementSupplierReturn"("businessId", "supplierId", "supplierCreditNoteNumber");
CREATE UNIQUE INDEX "ProcurementSupplierReturn_inventoryDocumentId_key"
  ON "ProcurementSupplierReturn"("inventoryDocumentId");
CREATE UNIQUE INDEX "ProcurementSupplierReturn_replacementInventoryDocumentId_key"
  ON "ProcurementSupplierReturn"("replacementInventoryDocumentId");
CREATE INDEX "ProcurementSupplierReturn_businessId_status_returnDate_idx"
  ON "ProcurementSupplierReturn"("businessId", "status", "returnDate");
CREATE INDEX "ProcurementSupplierReturn_supplierId_returnDate_idx"
  ON "ProcurementSupplierReturn"("supplierId", "returnDate");
CREATE INDEX "ProcurementSupplierReturn_purchaseOrderId_status_idx"
  ON "ProcurementSupplierReturn"("purchaseOrderId", "status");
CREATE INDEX "ProcurementSupplierReturn_goodsReceiptId_status_idx"
  ON "ProcurementSupplierReturn"("goodsReceiptId", "status");
CREATE INDEX "ProcurementSupplierReturn_sourceLocationId_status_idx"
  ON "ProcurementSupplierReturn"("sourceLocationId", "status");
CREATE INDEX "ProcurementSupplierReturn_outletId_status_idx"
  ON "ProcurementSupplierReturn"("outletId", "status");

CREATE UNIQUE INDEX "ProcurementSupplierReturnLine_supplierReturnId_goodsReceiptLineId_key"
  ON "ProcurementSupplierReturnLine"("supplierReturnId", "goodsReceiptLineId");
CREATE INDEX "ProcurementSupplierReturnLine_goodsReceiptLineId_idx"
  ON "ProcurementSupplierReturnLine"("goodsReceiptLineId");
CREATE INDEX "ProcurementSupplierReturnLine_purchaseOrderLineId_idx"
  ON "ProcurementSupplierReturnLine"("purchaseOrderLineId");
CREATE INDEX "ProcurementSupplierReturnLine_inventoryItemId_idx"
  ON "ProcurementSupplierReturnLine"("inventoryItemId");
CREATE INDEX "ProcurementSupplierReturnLine_inventoryBatchId_idx"
  ON "ProcurementSupplierReturnLine"("inventoryBatchId");

CREATE UNIQUE INDEX "ProcurementSupplierReturnFinanceHandoff_supplierReturnId_key"
  ON "ProcurementSupplierReturnFinanceHandoff"("supplierReturnId");
CREATE UNIQUE INDEX "ProcurementSupplierReturnFinanceHandoff_businessId_eventId_key"
  ON "ProcurementSupplierReturnFinanceHandoff"("businessId", "eventId");
CREATE UNIQUE INDEX "ProcurementSupplierReturnFinanceHandoff_businessId_idempotencyKey_key"
  ON "ProcurementSupplierReturnFinanceHandoff"("businessId", "idempotencyKey");
CREATE INDEX "ProcurementSupplierReturnFinanceHandoff_businessId_status_createdAt_idx"
  ON "ProcurementSupplierReturnFinanceHandoff"("businessId", "status", "createdAt");

ALTER TABLE "ProcurementSupplierReturn"
  ADD CONSTRAINT "ProcurementSupplierReturn_businessId_fkey"
  FOREIGN KEY ("businessId") REFERENCES "Business"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ProcurementSupplierReturn"
  ADD CONSTRAINT "ProcurementSupplierReturn_supplierId_fkey"
  FOREIGN KEY ("supplierId") REFERENCES "InventorySupplier"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "ProcurementSupplierReturn"
  ADD CONSTRAINT "ProcurementSupplierReturn_purchaseOrderId_fkey"
  FOREIGN KEY ("purchaseOrderId") REFERENCES "ProcurementPurchaseOrder"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "ProcurementSupplierReturn"
  ADD CONSTRAINT "ProcurementSupplierReturn_goodsReceiptId_fkey"
  FOREIGN KEY ("goodsReceiptId") REFERENCES "ProcurementGoodsReceipt"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "ProcurementSupplierReturn"
  ADD CONSTRAINT "ProcurementSupplierReturn_sourceLocationId_fkey"
  FOREIGN KEY ("sourceLocationId") REFERENCES "InventoryLocation"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "ProcurementSupplierReturn"
  ADD CONSTRAINT "ProcurementSupplierReturn_inventoryDocumentId_fkey"
  FOREIGN KEY ("inventoryDocumentId") REFERENCES "InventoryStockDocument"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "ProcurementSupplierReturn"
  ADD CONSTRAINT "ProcurementSupplierReturn_replacementInventoryDocumentId_fkey"
  FOREIGN KEY ("replacementInventoryDocumentId") REFERENCES "InventoryStockDocument"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "ProcurementSupplierReturnLine"
  ADD CONSTRAINT "ProcurementSupplierReturnLine_supplierReturnId_fkey"
  FOREIGN KEY ("supplierReturnId") REFERENCES "ProcurementSupplierReturn"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ProcurementSupplierReturnLine"
  ADD CONSTRAINT "ProcurementSupplierReturnLine_goodsReceiptLineId_fkey"
  FOREIGN KEY ("goodsReceiptLineId") REFERENCES "ProcurementGoodsReceiptLine"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "ProcurementSupplierReturnLine"
  ADD CONSTRAINT "ProcurementSupplierReturnLine_purchaseOrderLineId_fkey"
  FOREIGN KEY ("purchaseOrderLineId") REFERENCES "ProcurementPurchaseOrderLine"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "ProcurementSupplierReturnLine"
  ADD CONSTRAINT "ProcurementSupplierReturnLine_inventoryItemId_fkey"
  FOREIGN KEY ("inventoryItemId") REFERENCES "InventoryItem"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "ProcurementSupplierReturnLine"
  ADD CONSTRAINT "ProcurementSupplierReturnLine_inventoryBatchId_fkey"
  FOREIGN KEY ("inventoryBatchId") REFERENCES "InventoryStockBatch"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "ProcurementSupplierReturnLine"
  ADD CONSTRAINT "ProcurementSupplierReturnLine_sourceUnitId_fkey"
  FOREIGN KEY ("sourceUnitId") REFERENCES "InventoryUnit"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "ProcurementSupplierReturnFinanceHandoff"
  ADD CONSTRAINT "ProcurementSupplierReturnFinanceHandoff_businessId_fkey"
  FOREIGN KEY ("businessId") REFERENCES "Business"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ProcurementSupplierReturnFinanceHandoff"
  ADD CONSTRAINT "ProcurementSupplierReturnFinanceHandoff_supplierReturnId_fkey"
  FOREIGN KEY ("supplierReturnId") REFERENCES "ProcurementSupplierReturn"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

COMMIT;
