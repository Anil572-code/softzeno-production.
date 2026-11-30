CREATE TYPE "InventoryFinanceHandoffStatus" AS ENUM (
  'READY',
  'ACCEPTED',
  'POSTED',
  'FAILED'
);

CREATE TABLE "InventoryFinanceHandoff" (
  "id" TEXT NOT NULL,
  "businessId" TEXT NOT NULL,
  "inventoryStockDocumentId" TEXT NOT NULL,
  "eventType" TEXT NOT NULL,
  "eventId" TEXT,
  "idempotencyKey" TEXT,
  "status" "InventoryFinanceHandoffStatus" NOT NULL DEFAULT 'READY',
  "acceptedAccountingEventId" TEXT,
  "postedJournalId" TEXT,
  "failureMessage" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "InventoryFinanceHandoff_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "InventoryFinanceHandoff_inventoryStockDocumentId_fkey"
    FOREIGN KEY ("inventoryStockDocumentId")
    REFERENCES "InventoryStockDocument"("id")
    ON DELETE RESTRICT
    ON UPDATE CASCADE
);

CREATE UNIQUE INDEX "InventoryFinanceHandoff_inventoryStockDocumentId_key"
  ON "InventoryFinanceHandoff"("inventoryStockDocumentId");

CREATE UNIQUE INDEX "InventoryFinanceHandoff_businessId_eventId_key"
  ON "InventoryFinanceHandoff"("businessId", "eventId");

CREATE UNIQUE INDEX "InventoryFinanceHandoff_businessId_idempotencyKey_key"
  ON "InventoryFinanceHandoff"("businessId", "idempotencyKey");

CREATE INDEX "InventoryFinanceHandoff_businessId_status_createdAt_idx"
  ON "InventoryFinanceHandoff"("businessId", "status", "createdAt");
