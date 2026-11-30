BEGIN;

CREATE TYPE "InventoryQuarantineStatus" AS ENUM ('ACTIVE','RELEASED','RESOLVED');
CREATE TYPE "InventoryInterOutletTransferStatus" AS ENUM ('DRAFT','SUBMITTED','APPROVED','DISPATCHED','PARTIALLY_RECEIVED','RECEIVED','RETURNED','CANCELLED');

CREATE TABLE "InventoryQuarantineHold" (
  "id" TEXT NOT NULL,
  "businessId" TEXT NOT NULL,
  "outletId" TEXT NOT NULL,
  "locationId" TEXT NOT NULL,
  "itemId" TEXT NOT NULL,
  "batchId" TEXT NOT NULL,
  "quantity" DECIMAL(65,30) NOT NULL,
  "status" "InventoryQuarantineStatus" NOT NULL DEFAULT 'ACTIVE',
  "reason" TEXT NOT NULL,
  "evidenceSource" TEXT,
  "evidenceReference" TEXT,
  "resolutionType" TEXT,
  "resolutionReferenceId" TEXT,
  "createdByUserId" TEXT,
  "releasedByUserId" TEXT,
  "resolvedByUserId" TEXT,
  "releasedAt" TIMESTAMP(3),
  "resolvedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "InventoryQuarantineHold_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "InventoryQuarantineHold_businessId_status_createdAt_idx" ON "InventoryQuarantineHold"("businessId","status","createdAt");
CREATE INDEX "InventoryQuarantineHold_businessId_batchId_status_idx" ON "InventoryQuarantineHold"("businessId","batchId","status");
CREATE INDEX "InventoryQuarantineHold_businessId_locationId_itemId_status_idx" ON "InventoryQuarantineHold"("businessId","locationId","itemId","status");
CREATE INDEX "InventoryQuarantineHold_outletId_status_idx" ON "InventoryQuarantineHold"("outletId","status");
ALTER TABLE "InventoryQuarantineHold" ADD CONSTRAINT "InventoryQuarantineHold_businessId_fkey" FOREIGN KEY ("businessId") REFERENCES "Business"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "InventoryQuarantineHold" ADD CONSTRAINT "InventoryQuarantineHold_outletId_fkey" FOREIGN KEY ("outletId") REFERENCES "Outlet"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "InventoryQuarantineHold" ADD CONSTRAINT "InventoryQuarantineHold_locationId_fkey" FOREIGN KEY ("locationId") REFERENCES "InventoryLocation"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "InventoryQuarantineHold" ADD CONSTRAINT "InventoryQuarantineHold_itemId_fkey" FOREIGN KEY ("itemId") REFERENCES "InventoryItem"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "InventoryQuarantineHold" ADD CONSTRAINT "InventoryQuarantineHold_batchId_fkey" FOREIGN KEY ("batchId") REFERENCES "InventoryStockBatch"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TABLE "InventoryBatchExpiryCorrection" (
  "id" TEXT NOT NULL,
  "businessId" TEXT NOT NULL,
  "outletId" TEXT NOT NULL,
  "locationId" TEXT NOT NULL,
  "itemId" TEXT NOT NULL,
  "batchId" TEXT NOT NULL,
  "oldExpiryDate" TIMESTAMP(3),
  "newExpiryDate" TIMESTAMP(3) NOT NULL,
  "reason" TEXT NOT NULL,
  "evidenceSource" TEXT NOT NULL,
  "evidenceReference" TEXT,
  "createdByUserId" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "InventoryBatchExpiryCorrection_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "InventoryBatchExpiryCorrection_businessId_batchId_createdAt_idx" ON "InventoryBatchExpiryCorrection"("businessId","batchId","createdAt");
CREATE INDEX "InventoryBatchExpiryCorrection_businessId_outletId_createdAt_idx" ON "InventoryBatchExpiryCorrection"("businessId","outletId","createdAt");
ALTER TABLE "InventoryBatchExpiryCorrection" ADD CONSTRAINT "InventoryBatchExpiryCorrection_businessId_fkey" FOREIGN KEY ("businessId") REFERENCES "Business"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "InventoryBatchExpiryCorrection" ADD CONSTRAINT "InventoryBatchExpiryCorrection_outletId_fkey" FOREIGN KEY ("outletId") REFERENCES "Outlet"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "InventoryBatchExpiryCorrection" ADD CONSTRAINT "InventoryBatchExpiryCorrection_locationId_fkey" FOREIGN KEY ("locationId") REFERENCES "InventoryLocation"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "InventoryBatchExpiryCorrection" ADD CONSTRAINT "InventoryBatchExpiryCorrection_itemId_fkey" FOREIGN KEY ("itemId") REFERENCES "InventoryItem"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "InventoryBatchExpiryCorrection" ADD CONSTRAINT "InventoryBatchExpiryCorrection_batchId_fkey" FOREIGN KEY ("batchId") REFERENCES "InventoryStockBatch"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TABLE "InventoryInterOutletTransfer" (
  "id" TEXT NOT NULL,
  "businessId" TEXT NOT NULL,
  "transferNo" TEXT NOT NULL,
  "status" "InventoryInterOutletTransferStatus" NOT NULL DEFAULT 'DRAFT',
  "sourceOutletId" TEXT NOT NULL,
  "destinationOutletId" TEXT NOT NULL,
  "sourceLocationId" TEXT NOT NULL,
  "destinationLocationId" TEXT NOT NULL,
  "reason" TEXT NOT NULL,
  "note" TEXT,
  "createdByUserId" TEXT,
  "submittedByUserId" TEXT,
  "approvedByUserId" TEXT,
  "dispatchedByUserId" TEXT,
  "receivedByUserId" TEXT,
  "returnedByUserId" TEXT,
  "cancelledByUserId" TEXT,
  "submittedAt" TIMESTAMP(3),
  "approvedAt" TIMESTAMP(3),
  "dispatchedAt" TIMESTAMP(3),
  "receivedAt" TIMESTAMP(3),
  "returnedAt" TIMESTAMP(3),
  "cancelledAt" TIMESTAMP(3),
  "version" INTEGER NOT NULL DEFAULT 1,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "InventoryInterOutletTransfer_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "InventoryInterOutletTransfer_businessId_transferNo_key" ON "InventoryInterOutletTransfer"("businessId","transferNo");
CREATE INDEX "InventoryInterOutletTransfer_businessId_status_createdAt_idx" ON "InventoryInterOutletTransfer"("businessId","status","createdAt");
CREATE INDEX "InventoryInterOutletTransfer_sourceOutletId_status_idx" ON "InventoryInterOutletTransfer"("sourceOutletId","status");
CREATE INDEX "InventoryInterOutletTransfer_destinationOutletId_status_idx" ON "InventoryInterOutletTransfer"("destinationOutletId","status");
ALTER TABLE "InventoryInterOutletTransfer" ADD CONSTRAINT "InventoryInterOutletTransfer_businessId_fkey" FOREIGN KEY ("businessId") REFERENCES "Business"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "InventoryInterOutletTransfer" ADD CONSTRAINT "InventoryInterOutletTransfer_sourceOutletId_fkey" FOREIGN KEY ("sourceOutletId") REFERENCES "Outlet"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "InventoryInterOutletTransfer" ADD CONSTRAINT "InventoryInterOutletTransfer_destinationOutletId_fkey" FOREIGN KEY ("destinationOutletId") REFERENCES "Outlet"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "InventoryInterOutletTransfer" ADD CONSTRAINT "InventoryInterOutletTransfer_sourceLocationId_fkey" FOREIGN KEY ("sourceLocationId") REFERENCES "InventoryLocation"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "InventoryInterOutletTransfer" ADD CONSTRAINT "InventoryInterOutletTransfer_destinationLocationId_fkey" FOREIGN KEY ("destinationLocationId") REFERENCES "InventoryLocation"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TABLE "InventoryInterOutletTransferLine" (
  "id" TEXT NOT NULL,
  "transferId" TEXT NOT NULL,
  "businessId" TEXT NOT NULL,
  "itemId" TEXT NOT NULL,
  "stockUnitId" TEXT,
  "requestedQuantity" DECIMAL(65,30) NOT NULL,
  "dispatchedQuantity" DECIMAL(65,30) NOT NULL DEFAULT 0,
  "receivedQuantity" DECIMAL(65,30) NOT NULL DEFAULT 0,
  "rejectedQuantity" DECIMAL(65,30) NOT NULL DEFAULT 0,
  "returnedQuantity" DECIMAL(65,30) NOT NULL DEFAULT 0,
  "unitCost" DECIMAL(65,30) NOT NULL DEFAULT 0,
  "totalCost" DECIMAL(65,30) NOT NULL DEFAULT 0,
  "note" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "InventoryInterOutletTransferLine_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "InventoryInterOutletTransferLine_transferId_idx" ON "InventoryInterOutletTransferLine"("transferId");
CREATE INDEX "InventoryInterOutletTransferLine_businessId_itemId_idx" ON "InventoryInterOutletTransferLine"("businessId","itemId");
ALTER TABLE "InventoryInterOutletTransferLine" ADD CONSTRAINT "InventoryInterOutletTransferLine_transferId_fkey" FOREIGN KEY ("transferId") REFERENCES "InventoryInterOutletTransfer"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "InventoryInterOutletTransferLine" ADD CONSTRAINT "InventoryInterOutletTransferLine_itemId_fkey" FOREIGN KEY ("itemId") REFERENCES "InventoryItem"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TABLE "InventoryInterOutletTransferAllocation" (
  "id" TEXT NOT NULL,
  "transferLineId" TEXT NOT NULL,
  "businessId" TEXT NOT NULL,
  "sourceBatchId" TEXT,
  "batchNo" TEXT,
  "expiryDate" TIMESTAMP(3),
  "supplierId" TEXT,
  "quantityDispatched" DECIMAL(65,30) NOT NULL,
  "quantityReceived" DECIMAL(65,30) NOT NULL DEFAULT 0,
  "quantityReturned" DECIMAL(65,30) NOT NULL DEFAULT 0,
  "unitCost" DECIMAL(65,30) NOT NULL,
  "totalCost" DECIMAL(65,30) NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "InventoryInterOutletTransferAllocation_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "InventoryInterOutletTransferAllocation_transferLineId_idx" ON "InventoryInterOutletTransferAllocation"("transferLineId");
CREATE INDEX "InventoryInterOutletTransferAllocation_businessId_sourceBatchId_idx" ON "InventoryInterOutletTransferAllocation"("businessId","sourceBatchId");
ALTER TABLE "InventoryInterOutletTransferAllocation" ADD CONSTRAINT "InventoryInterOutletTransferAllocation_transferLineId_fkey" FOREIGN KEY ("transferLineId") REFERENCES "InventoryInterOutletTransferLine"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "InventoryInterOutletTransferAllocation" ADD CONSTRAINT "InventoryInterOutletTransferAllocation_sourceBatchId_fkey" FOREIGN KEY ("sourceBatchId") REFERENCES "InventoryStockBatch"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

COMMIT;
