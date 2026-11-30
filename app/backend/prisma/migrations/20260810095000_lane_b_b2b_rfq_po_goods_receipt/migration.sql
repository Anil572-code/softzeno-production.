BEGIN;

-- Lane B B2B: RFQ / Purchase Order / Goods Receipt authority
-- Additive only. No destructive history mutation.

CREATE TYPE "ProcurementRfqStatus" AS ENUM ('DRAFT','ISSUED','CLOSED','CANCELLED');
CREATE TYPE "ProcurementQuotationStatus" AS ENUM ('SUBMITTED','SELECTED','NOT_SELECTED','WITHDRAWN');
CREATE TYPE "ProcurementPurchaseOrderStatus" AS ENUM ('DRAFT','SUBMITTED','APPROVED','REJECTED','ISSUED','PARTIALLY_RECEIVED','RECEIVED','CLOSED','CANCELLED');
CREATE TYPE "ProcurementGoodsReceiptStatus" AS ENUM ('DRAFT','SUBMITTED','APPROVED','POSTED','CANCELLED','REVERSED');

CREATE TABLE "ProcurementRequestForQuotation" (
  "id" TEXT NOT NULL,
  "businessId" TEXT NOT NULL,
  "rfqNumber" TEXT NOT NULL,
  "purchaseRequestId" TEXT NOT NULL,
  "outletId" TEXT,
  "status" "ProcurementRfqStatus" NOT NULL DEFAULT 'DRAFT',
  "dueDate" TIMESTAMP(3),
  "notes" TEXT,
  "createdByUserId" TEXT NOT NULL,
  "issuedAt" TIMESTAMP(3),
  "closedAt" TIMESTAMP(3),
  "cancelledAt" TIMESTAMP(3),
  "cancelledByUserId" TEXT,
  "cancelReason" TEXT,
  "version" INTEGER NOT NULL DEFAULT 1,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "ProcurementRequestForQuotation_pkey" PRIMARY KEY ("id")
);
CREATE TABLE "ProcurementRfqLine" (
  "id" TEXT NOT NULL,"rfqId" TEXT NOT NULL,"purchaseRequestLineId" TEXT NOT NULL,"inventoryItemId" TEXT,"description" TEXT NOT NULL,
  "requestedQuantity" DECIMAL(18,6) NOT NULL,"unitLabel" TEXT,"sortOrder" INTEGER NOT NULL DEFAULT 0,"createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "ProcurementRfqLine_pkey" PRIMARY KEY ("id")
);
CREATE TABLE "ProcurementRfqSupplier" (
  "id" TEXT NOT NULL,"rfqId" TEXT NOT NULL,"supplierId" TEXT NOT NULL,"invitedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "ProcurementRfqSupplier_pkey" PRIMARY KEY ("id")
);
CREATE TABLE "ProcurementSupplierQuotation" (
  "id" TEXT NOT NULL,"businessId" TEXT NOT NULL,"quotationNumber" TEXT NOT NULL,"rfqId" TEXT NOT NULL,"supplierId" TEXT NOT NULL,
  "status" "ProcurementQuotationStatus" NOT NULL DEFAULT 'SUBMITTED',"vendorReference" TEXT,"quotedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,"validUntil" TIMESTAMP(3),"currency" TEXT NOT NULL DEFAULT 'NPR',
  "subtotal" DECIMAL(18,2) NOT NULL DEFAULT 0,"discountAmount" DECIMAL(18,2) NOT NULL DEFAULT 0,"taxAmount" DECIMAL(18,2) NOT NULL DEFAULT 0,"totalAmount" DECIMAL(18,2) NOT NULL DEFAULT 0,
  "notes" TEXT,"recordedByUserId" TEXT NOT NULL,"selectedAt" TIMESTAMP(3),"selectedByUserId" TEXT,"version" INTEGER NOT NULL DEFAULT 1,"createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,"updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "ProcurementSupplierQuotation_pkey" PRIMARY KEY ("id")
);
CREATE TABLE "ProcurementQuotationLine" (
  "id" TEXT NOT NULL,"quotationId" TEXT NOT NULL,"rfqLineId" TEXT NOT NULL,"purchaseRequestLineId" TEXT NOT NULL,"inventoryItemId" TEXT,"description" TEXT NOT NULL,
  "quotedQuantity" DECIMAL(18,6) NOT NULL,"unitLabel" TEXT,"unitCost" DECIMAL(18,6) NOT NULL,"lineTotal" DECIMAL(18,2) NOT NULL,"leadTimeDays" INTEGER NOT NULL DEFAULT 0,"note" TEXT,"sortOrder" INTEGER NOT NULL DEFAULT 0,"createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "ProcurementQuotationLine_pkey" PRIMARY KEY ("id")
);
CREATE TABLE "ProcurementPurchaseOrder" (
  "id" TEXT NOT NULL,"businessId" TEXT NOT NULL,"poNumber" TEXT NOT NULL,"purchaseRequestId" TEXT NOT NULL,"quotationId" TEXT,"supplierId" TEXT NOT NULL,"outletId" TEXT,
  "status" "ProcurementPurchaseOrderStatus" NOT NULL DEFAULT 'DRAFT',"orderDate" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,"expectedDeliveryDate" TIMESTAMP(3),"currency" TEXT NOT NULL DEFAULT 'NPR',
  "subtotal" DECIMAL(18,2) NOT NULL DEFAULT 0,"discountAmount" DECIMAL(18,2) NOT NULL DEFAULT 0,"taxAmount" DECIMAL(18,2) NOT NULL DEFAULT 0,"totalAmount" DECIMAL(18,2) NOT NULL DEFAULT 0,"notes" TEXT,"decisionReason" TEXT,
  "createdByUserId" TEXT NOT NULL,"submittedAt" TIMESTAMP(3),"submittedByUserId" TEXT,"approvedAt" TIMESTAMP(3),"approvedByUserId" TEXT,"rejectedAt" TIMESTAMP(3),"rejectedByUserId" TEXT,"issuedAt" TIMESTAMP(3),"issuedByUserId" TEXT,"cancelledAt" TIMESTAMP(3),"cancelledByUserId" TEXT,"closedAt" TIMESTAMP(3),"closedByUserId" TEXT,
  "version" INTEGER NOT NULL DEFAULT 1,"createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,"updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "ProcurementPurchaseOrder_pkey" PRIMARY KEY ("id")
);
CREATE TABLE "ProcurementPurchaseOrderLine" (
  "id" TEXT NOT NULL,"purchaseOrderId" TEXT NOT NULL,"purchaseRequestLineId" TEXT NOT NULL,"inventoryItemId" TEXT,"description" TEXT NOT NULL,
  "orderedQuantity" DECIMAL(18,6) NOT NULL,"receivedQuantity" DECIMAL(18,6) NOT NULL DEFAULT 0,"sourceUnitId" TEXT,"unitLabel" TEXT,"unitCost" DECIMAL(18,6) NOT NULL,"lineTotal" DECIMAL(18,2) NOT NULL,"note" TEXT,"sortOrder" INTEGER NOT NULL DEFAULT 0,"createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,"updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "ProcurementPurchaseOrderLine_pkey" PRIMARY KEY ("id")
);
CREATE TABLE "ProcurementGoodsReceipt" (
  "id" TEXT NOT NULL,"businessId" TEXT NOT NULL,"receiptNumber" TEXT NOT NULL,"purchaseOrderId" TEXT NOT NULL,"inventoryDocumentId" TEXT,"destinationLocationId" TEXT NOT NULL,"outletId" TEXT,
  "status" "ProcurementGoodsReceiptStatus" NOT NULL DEFAULT 'DRAFT',"receiptDate" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,"supplierDeliveryNote" TEXT,"notes" TEXT,"initializationError" TEXT,"createdByUserId" TEXT NOT NULL,
  "submittedAt" TIMESTAMP(3),"submittedByUserId" TEXT,"approvedAt" TIMESTAMP(3),"approvedByUserId" TEXT,"postedAt" TIMESTAMP(3),"postedByUserId" TEXT,"cancelledAt" TIMESTAMP(3),"cancelledByUserId" TEXT,"cancelReason" TEXT,"reversedAt" TIMESTAMP(3),"reversedByUserId" TEXT,"reversalReason" TEXT,
  "version" INTEGER NOT NULL DEFAULT 1,"createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,"updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "ProcurementGoodsReceipt_pkey" PRIMARY KEY ("id")
);
CREATE TABLE "ProcurementGoodsReceiptLine" (
  "id" TEXT NOT NULL,"goodsReceiptId" TEXT NOT NULL,"purchaseOrderLineId" TEXT NOT NULL,"inventoryItemId" TEXT NOT NULL,"receivedQuantity" DECIMAL(18,6) NOT NULL,"sourceUnitId" TEXT,"unitCost" DECIMAL(18,6) NOT NULL,"batchNo" TEXT,"expiryDate" TIMESTAMP(3),"note" TEXT,"sortOrder" INTEGER NOT NULL DEFAULT 0,"createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "ProcurementGoodsReceiptLine_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "ProcurementRequestForQuotation_businessId_rfqNumber_key" ON "ProcurementRequestForQuotation"("businessId","rfqNumber");
CREATE INDEX "ProcurementRequestForQuotation_businessId_status_createdAt_idx" ON "ProcurementRequestForQuotation"("businessId","status","createdAt");
CREATE INDEX "ProcurementRequestForQuotation_purchaseRequestId_idx" ON "ProcurementRequestForQuotation"("purchaseRequestId");
CREATE INDEX "ProcurementRequestForQuotation_outletId_status_idx" ON "ProcurementRequestForQuotation"("outletId","status");
CREATE UNIQUE INDEX "ProcurementRfqLine_rfqId_purchaseRequestLineId_key" ON "ProcurementRfqLine"("rfqId","purchaseRequestLineId");
CREATE INDEX "ProcurementRfqLine_purchaseRequestLineId_idx" ON "ProcurementRfqLine"("purchaseRequestLineId");
CREATE INDEX "ProcurementRfqLine_inventoryItemId_idx" ON "ProcurementRfqLine"("inventoryItemId");
CREATE UNIQUE INDEX "ProcurementRfqSupplier_rfqId_supplierId_key" ON "ProcurementRfqSupplier"("rfqId","supplierId");
CREATE INDEX "ProcurementRfqSupplier_supplierId_idx" ON "ProcurementRfqSupplier"("supplierId");
CREATE UNIQUE INDEX "ProcurementSupplierQuotation_businessId_quotationNumber_key" ON "ProcurementSupplierQuotation"("businessId","quotationNumber");
CREATE INDEX "ProcurementSupplierQuotation_rfqId_status_idx" ON "ProcurementSupplierQuotation"("rfqId","status");
CREATE INDEX "ProcurementSupplierQuotation_supplierId_quotedAt_idx" ON "ProcurementSupplierQuotation"("supplierId","quotedAt");
CREATE UNIQUE INDEX "ProcurementQuotationLine_quotationId_rfqLineId_key" ON "ProcurementQuotationLine"("quotationId","rfqLineId");
CREATE INDEX "ProcurementQuotationLine_purchaseRequestLineId_idx" ON "ProcurementQuotationLine"("purchaseRequestLineId");
CREATE INDEX "ProcurementQuotationLine_inventoryItemId_idx" ON "ProcurementQuotationLine"("inventoryItemId");
CREATE UNIQUE INDEX "ProcurementPurchaseOrder_businessId_poNumber_key" ON "ProcurementPurchaseOrder"("businessId","poNumber");
CREATE INDEX "ProcurementPurchaseOrder_businessId_status_orderDate_idx" ON "ProcurementPurchaseOrder"("businessId","status","orderDate");
CREATE INDEX "ProcurementPurchaseOrder_purchaseRequestId_idx" ON "ProcurementPurchaseOrder"("purchaseRequestId");
CREATE INDEX "ProcurementPurchaseOrder_quotationId_idx" ON "ProcurementPurchaseOrder"("quotationId");
CREATE INDEX "ProcurementPurchaseOrder_supplierId_status_idx" ON "ProcurementPurchaseOrder"("supplierId","status");
CREATE INDEX "ProcurementPurchaseOrder_outletId_status_idx" ON "ProcurementPurchaseOrder"("outletId","status");
CREATE UNIQUE INDEX "ProcurementPurchaseOrderLine_purchaseOrderId_purchaseRequestLineId_key" ON "ProcurementPurchaseOrderLine"("purchaseOrderId","purchaseRequestLineId");
CREATE INDEX "ProcurementPurchaseOrderLine_purchaseRequestLineId_idx" ON "ProcurementPurchaseOrderLine"("purchaseRequestLineId");
CREATE INDEX "ProcurementPurchaseOrderLine_inventoryItemId_idx" ON "ProcurementPurchaseOrderLine"("inventoryItemId");
CREATE INDEX "ProcurementPurchaseOrderLine_sourceUnitId_idx" ON "ProcurementPurchaseOrderLine"("sourceUnitId");
CREATE UNIQUE INDEX "ProcurementGoodsReceipt_businessId_receiptNumber_key" ON "ProcurementGoodsReceipt"("businessId","receiptNumber");
CREATE UNIQUE INDEX "ProcurementGoodsReceipt_inventoryDocumentId_key" ON "ProcurementGoodsReceipt"("inventoryDocumentId");
CREATE INDEX "ProcurementGoodsReceipt_businessId_status_receiptDate_idx" ON "ProcurementGoodsReceipt"("businessId","status","receiptDate");
CREATE INDEX "ProcurementGoodsReceipt_purchaseOrderId_status_idx" ON "ProcurementGoodsReceipt"("purchaseOrderId","status");
CREATE INDEX "ProcurementGoodsReceipt_destinationLocationId_idx" ON "ProcurementGoodsReceipt"("destinationLocationId");
CREATE INDEX "ProcurementGoodsReceipt_outletId_status_idx" ON "ProcurementGoodsReceipt"("outletId","status");
CREATE UNIQUE INDEX "ProcurementGoodsReceiptLine_goodsReceiptId_purchaseOrderLineId_key" ON "ProcurementGoodsReceiptLine"("goodsReceiptId","purchaseOrderLineId");
CREATE INDEX "ProcurementGoodsReceiptLine_purchaseOrderLineId_idx" ON "ProcurementGoodsReceiptLine"("purchaseOrderLineId");
CREATE INDEX "ProcurementGoodsReceiptLine_inventoryItemId_idx" ON "ProcurementGoodsReceiptLine"("inventoryItemId");
CREATE INDEX "ProcurementGoodsReceiptLine_sourceUnitId_idx" ON "ProcurementGoodsReceiptLine"("sourceUnitId");

ALTER TABLE "ProcurementRequestForQuotation" ADD CONSTRAINT "ProcurementRequestForQuotation_businessId_fkey" FOREIGN KEY ("businessId") REFERENCES "Business"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ProcurementRequestForQuotation" ADD CONSTRAINT "ProcurementRequestForQuotation_purchaseRequestId_fkey" FOREIGN KEY ("purchaseRequestId") REFERENCES "ProcurementPurchaseRequest"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "ProcurementRfqLine" ADD CONSTRAINT "ProcurementRfqLine_rfqId_fkey" FOREIGN KEY ("rfqId") REFERENCES "ProcurementRequestForQuotation"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ProcurementRfqLine" ADD CONSTRAINT "ProcurementRfqLine_purchaseRequestLineId_fkey" FOREIGN KEY ("purchaseRequestLineId") REFERENCES "ProcurementPurchaseRequestLine"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "ProcurementRfqLine" ADD CONSTRAINT "ProcurementRfqLine_inventoryItemId_fkey" FOREIGN KEY ("inventoryItemId") REFERENCES "InventoryItem"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "ProcurementRfqSupplier" ADD CONSTRAINT "ProcurementRfqSupplier_rfqId_fkey" FOREIGN KEY ("rfqId") REFERENCES "ProcurementRequestForQuotation"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ProcurementRfqSupplier" ADD CONSTRAINT "ProcurementRfqSupplier_supplierId_fkey" FOREIGN KEY ("supplierId") REFERENCES "InventorySupplier"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "ProcurementSupplierQuotation" ADD CONSTRAINT "ProcurementSupplierQuotation_businessId_fkey" FOREIGN KEY ("businessId") REFERENCES "Business"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ProcurementSupplierQuotation" ADD CONSTRAINT "ProcurementSupplierQuotation_rfqId_fkey" FOREIGN KEY ("rfqId") REFERENCES "ProcurementRequestForQuotation"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "ProcurementSupplierQuotation" ADD CONSTRAINT "ProcurementSupplierQuotation_supplierId_fkey" FOREIGN KEY ("supplierId") REFERENCES "InventorySupplier"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "ProcurementQuotationLine" ADD CONSTRAINT "ProcurementQuotationLine_quotationId_fkey" FOREIGN KEY ("quotationId") REFERENCES "ProcurementSupplierQuotation"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ProcurementQuotationLine" ADD CONSTRAINT "ProcurementQuotationLine_rfqLineId_fkey" FOREIGN KEY ("rfqLineId") REFERENCES "ProcurementRfqLine"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "ProcurementQuotationLine" ADD CONSTRAINT "ProcurementQuotationLine_purchaseRequestLineId_fkey" FOREIGN KEY ("purchaseRequestLineId") REFERENCES "ProcurementPurchaseRequestLine"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "ProcurementQuotationLine" ADD CONSTRAINT "ProcurementQuotationLine_inventoryItemId_fkey" FOREIGN KEY ("inventoryItemId") REFERENCES "InventoryItem"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "ProcurementPurchaseOrder" ADD CONSTRAINT "ProcurementPurchaseOrder_businessId_fkey" FOREIGN KEY ("businessId") REFERENCES "Business"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ProcurementPurchaseOrder" ADD CONSTRAINT "ProcurementPurchaseOrder_purchaseRequestId_fkey" FOREIGN KEY ("purchaseRequestId") REFERENCES "ProcurementPurchaseRequest"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "ProcurementPurchaseOrder" ADD CONSTRAINT "ProcurementPurchaseOrder_quotationId_fkey" FOREIGN KEY ("quotationId") REFERENCES "ProcurementSupplierQuotation"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "ProcurementPurchaseOrder" ADD CONSTRAINT "ProcurementPurchaseOrder_supplierId_fkey" FOREIGN KEY ("supplierId") REFERENCES "InventorySupplier"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "ProcurementPurchaseOrderLine" ADD CONSTRAINT "ProcurementPurchaseOrderLine_purchaseOrderId_fkey" FOREIGN KEY ("purchaseOrderId") REFERENCES "ProcurementPurchaseOrder"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ProcurementPurchaseOrderLine" ADD CONSTRAINT "ProcurementPurchaseOrderLine_purchaseRequestLineId_fkey" FOREIGN KEY ("purchaseRequestLineId") REFERENCES "ProcurementPurchaseRequestLine"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "ProcurementPurchaseOrderLine" ADD CONSTRAINT "ProcurementPurchaseOrderLine_inventoryItemId_fkey" FOREIGN KEY ("inventoryItemId") REFERENCES "InventoryItem"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "ProcurementPurchaseOrderLine" ADD CONSTRAINT "ProcurementPurchaseOrderLine_sourceUnitId_fkey" FOREIGN KEY ("sourceUnitId") REFERENCES "InventoryUnit"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "ProcurementGoodsReceipt" ADD CONSTRAINT "ProcurementGoodsReceipt_businessId_fkey" FOREIGN KEY ("businessId") REFERENCES "Business"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ProcurementGoodsReceipt" ADD CONSTRAINT "ProcurementGoodsReceipt_purchaseOrderId_fkey" FOREIGN KEY ("purchaseOrderId") REFERENCES "ProcurementPurchaseOrder"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "ProcurementGoodsReceipt" ADD CONSTRAINT "ProcurementGoodsReceipt_inventoryDocumentId_fkey" FOREIGN KEY ("inventoryDocumentId") REFERENCES "InventoryStockDocument"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "ProcurementGoodsReceipt" ADD CONSTRAINT "ProcurementGoodsReceipt_destinationLocationId_fkey" FOREIGN KEY ("destinationLocationId") REFERENCES "InventoryLocation"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "ProcurementGoodsReceiptLine" ADD CONSTRAINT "ProcurementGoodsReceiptLine_goodsReceiptId_fkey" FOREIGN KEY ("goodsReceiptId") REFERENCES "ProcurementGoodsReceipt"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ProcurementGoodsReceiptLine" ADD CONSTRAINT "ProcurementGoodsReceiptLine_purchaseOrderLineId_fkey" FOREIGN KEY ("purchaseOrderLineId") REFERENCES "ProcurementPurchaseOrderLine"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "ProcurementGoodsReceiptLine" ADD CONSTRAINT "ProcurementGoodsReceiptLine_inventoryItemId_fkey" FOREIGN KEY ("inventoryItemId") REFERENCES "InventoryItem"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "ProcurementGoodsReceiptLine" ADD CONSTRAINT "ProcurementGoodsReceiptLine_sourceUnitId_fkey" FOREIGN KEY ("sourceUnitId") REFERENCES "InventoryUnit"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

COMMIT;
