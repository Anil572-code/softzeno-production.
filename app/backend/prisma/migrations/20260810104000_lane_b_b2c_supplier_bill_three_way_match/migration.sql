BEGIN;

CREATE TYPE "ProcurementSupplierBillStatus" AS ENUM ('DRAFT','SUBMITTED','VARIANCE_REVIEW','APPROVED','REJECTED','CANCELLED');
CREATE TYPE "ProcurementBillMatchStatus" AS ENUM ('MATCHED','VARIANCE_REVIEW','OVERRIDE_APPROVED');
CREATE TYPE "ProcurementFinanceHandoffStatus" AS ENUM ('READY','ACCEPTED','POSTED','FAILED');

CREATE TABLE "ProcurementSupplierBill" (
  "id" TEXT NOT NULL,
  "businessId" TEXT NOT NULL,
  "billNumber" TEXT NOT NULL,
  "supplierId" TEXT NOT NULL,
  "purchaseOrderId" TEXT NOT NULL,
  "outletId" TEXT,
  "vendorInvoiceNumber" TEXT NOT NULL,
  "invoiceDate" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "dueDate" TIMESTAMP(3),
  "currency" TEXT NOT NULL DEFAULT 'NPR',
  "subtotal" DECIMAL(18,2) NOT NULL DEFAULT 0,
  "taxableAmount" DECIMAL(18,2) NOT NULL DEFAULT 0,
  "nonTaxableAmount" DECIMAL(18,2) NOT NULL DEFAULT 0,
  "taxAmount" DECIMAL(18,2) NOT NULL DEFAULT 0,
  "totalAmount" DECIMAL(18,2) NOT NULL DEFAULT 0,
  "matchStatus" "ProcurementBillMatchStatus" NOT NULL DEFAULT 'MATCHED',
  "status" "ProcurementSupplierBillStatus" NOT NULL DEFAULT 'DRAFT',
  "notes" TEXT,
  "createdByUserId" TEXT NOT NULL,
  "submittedAt" TIMESTAMP(3),
  "submittedByUserId" TEXT,
  "approvedAt" TIMESTAMP(3),
  "approvedByUserId" TEXT,
  "rejectedAt" TIMESTAMP(3),
  "rejectedByUserId" TEXT,
  "decisionReason" TEXT,
  "varianceOverrideAt" TIMESTAMP(3),
  "varianceOverrideByUserId" TEXT,
  "varianceOverrideReason" TEXT,
  "cancelledAt" TIMESTAMP(3),
  "cancelledByUserId" TEXT,
  "cancelReason" TEXT,
  "version" INTEGER NOT NULL DEFAULT 1,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "ProcurementSupplierBill_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "ProcurementSupplierBillLine" (
  "id" TEXT NOT NULL,
  "supplierBillId" TEXT NOT NULL,
  "purchaseOrderLineId" TEXT NOT NULL,
  "inventoryItemId" TEXT,
  "description" TEXT NOT NULL,
  "unitLabel" TEXT,
  "billedQuantity" DECIMAL(18,6) NOT NULL,
  "unitCost" DECIMAL(18,6) NOT NULL,
  "netAmount" DECIMAL(18,2) NOT NULL,
  "taxableAmount" DECIMAL(18,2) NOT NULL DEFAULT 0,
  "nonTaxableAmount" DECIMAL(18,2) NOT NULL DEFAULT 0,
  "taxRate" DECIMAL(9,6) NOT NULL DEFAULT 0,
  "taxAmount" DECIMAL(18,2) NOT NULL DEFAULT 0,
  "grossAmount" DECIMAL(18,2) NOT NULL,
  "orderedQuantitySnapshot" DECIMAL(18,6) NOT NULL,
  "receivedQuantitySnapshot" DECIMAL(18,6) NOT NULL,
  "previouslyBilledQuantitySnapshot" DECIMAL(18,6) NOT NULL DEFAULT 0,
  "availableToBillQuantitySnapshot" DECIMAL(18,6) NOT NULL DEFAULT 0,
  "poUnitCostSnapshot" DECIMAL(18,6) NOT NULL,
  "quantityVariance" DECIMAL(18,6) NOT NULL DEFAULT 0,
  "priceVariance" DECIMAL(18,6) NOT NULL DEFAULT 0,
  "matchStatus" "ProcurementBillMatchStatus" NOT NULL DEFAULT 'MATCHED',
  "note" TEXT,
  "sortOrder" INTEGER NOT NULL DEFAULT 0,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "ProcurementSupplierBillLine_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "ProcurementFinanceHandoff" (
  "id" TEXT NOT NULL,
  "businessId" TEXT NOT NULL,
  "supplierBillId" TEXT NOT NULL,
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
  CONSTRAINT "ProcurementFinanceHandoff_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "ProcurementSupplierBill_businessId_billNumber_key" ON "ProcurementSupplierBill"("businessId","billNumber");
CREATE UNIQUE INDEX "ProcurementSupplierBill_businessId_supplierId_vendorInvoiceNumber_key" ON "ProcurementSupplierBill"("businessId","supplierId","vendorInvoiceNumber");
CREATE UNIQUE INDEX "ProcurementSupplierBill_business_supplier_vendorInvoice_ci_key" ON "ProcurementSupplierBill"("businessId","supplierId",LOWER("vendorInvoiceNumber"));
CREATE INDEX "ProcurementSupplierBill_businessId_status_invoiceDate_idx" ON "ProcurementSupplierBill"("businessId","status","invoiceDate");
CREATE INDEX "ProcurementSupplierBill_purchaseOrderId_status_idx" ON "ProcurementSupplierBill"("purchaseOrderId","status");
CREATE INDEX "ProcurementSupplierBill_supplierId_invoiceDate_idx" ON "ProcurementSupplierBill"("supplierId","invoiceDate");
CREATE INDEX "ProcurementSupplierBill_outletId_status_idx" ON "ProcurementSupplierBill"("outletId","status");
CREATE UNIQUE INDEX "ProcurementSupplierBillLine_supplierBillId_purchaseOrderLineId_key" ON "ProcurementSupplierBillLine"("supplierBillId","purchaseOrderLineId");
CREATE INDEX "ProcurementSupplierBillLine_purchaseOrderLineId_idx" ON "ProcurementSupplierBillLine"("purchaseOrderLineId");
CREATE INDEX "ProcurementSupplierBillLine_inventoryItemId_idx" ON "ProcurementSupplierBillLine"("inventoryItemId");
CREATE INDEX "ProcurementSupplierBillLine_matchStatus_idx" ON "ProcurementSupplierBillLine"("matchStatus");
CREATE UNIQUE INDEX "ProcurementFinanceHandoff_supplierBillId_key" ON "ProcurementFinanceHandoff"("supplierBillId");
CREATE UNIQUE INDEX "ProcurementFinanceHandoff_businessId_eventId_key" ON "ProcurementFinanceHandoff"("businessId","eventId");
CREATE UNIQUE INDEX "ProcurementFinanceHandoff_businessId_idempotencyKey_key" ON "ProcurementFinanceHandoff"("businessId","idempotencyKey");
CREATE INDEX "ProcurementFinanceHandoff_businessId_status_createdAt_idx" ON "ProcurementFinanceHandoff"("businessId","status","createdAt");

ALTER TABLE "ProcurementSupplierBill" ADD CONSTRAINT "ProcurementSupplierBill_businessId_fkey" FOREIGN KEY ("businessId") REFERENCES "Business"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ProcurementSupplierBill" ADD CONSTRAINT "ProcurementSupplierBill_supplierId_fkey" FOREIGN KEY ("supplierId") REFERENCES "InventorySupplier"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "ProcurementSupplierBill" ADD CONSTRAINT "ProcurementSupplierBill_purchaseOrderId_fkey" FOREIGN KEY ("purchaseOrderId") REFERENCES "ProcurementPurchaseOrder"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "ProcurementSupplierBillLine" ADD CONSTRAINT "ProcurementSupplierBillLine_supplierBillId_fkey" FOREIGN KEY ("supplierBillId") REFERENCES "ProcurementSupplierBill"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ProcurementSupplierBillLine" ADD CONSTRAINT "ProcurementSupplierBillLine_purchaseOrderLineId_fkey" FOREIGN KEY ("purchaseOrderLineId") REFERENCES "ProcurementPurchaseOrderLine"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "ProcurementSupplierBillLine" ADD CONSTRAINT "ProcurementSupplierBillLine_inventoryItemId_fkey" FOREIGN KEY ("inventoryItemId") REFERENCES "InventoryItem"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "ProcurementFinanceHandoff" ADD CONSTRAINT "ProcurementFinanceHandoff_businessId_fkey" FOREIGN KEY ("businessId") REFERENCES "Business"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ProcurementFinanceHandoff" ADD CONSTRAINT "ProcurementFinanceHandoff_supplierBillId_fkey" FOREIGN KEY ("supplierBillId") REFERENCES "ProcurementSupplierBill"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

COMMIT;
