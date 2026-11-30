-- SOFTZENO LANE-C MULTI-OUTLET PROFESSIONAL CLOSURE
-- Adds governed equivalent-item mappings and auditable outlet setup imports.
-- Existing transfer lines are backfilled to preserve direct same-master identity.

CREATE TYPE "InventoryOutletItemMappingStatus" AS ENUM ('ACTIVE', 'DISABLED');

CREATE TABLE "InventoryOutletItemMapping" (
  "id" TEXT NOT NULL,
  "businessId" TEXT NOT NULL,
  "sourceOutletId" TEXT NOT NULL,
  "destinationOutletId" TEXT NOT NULL,
  "sourceItemId" TEXT NOT NULL,
  "destinationItemId" TEXT NOT NULL,
  "sourceStockUnitId" TEXT,
  "destinationStockUnitId" TEXT,
  "conversionFactor" DECIMAL(65,30) NOT NULL DEFAULT 1,
  "status" "InventoryOutletItemMappingStatus" NOT NULL DEFAULT 'ACTIVE',
  "reason" TEXT NOT NULL,
  "createdByUserId" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "InventoryOutletItemMapping_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "InventoryOutletItemMapping_businessId_sourceOutletId_destinationOutletId_sourceItemId_key"
  ON "InventoryOutletItemMapping"("businessId", "sourceOutletId", "destinationOutletId", "sourceItemId");
CREATE INDEX "InventoryOutletItemMapping_businessId_destinationOutletId_destinationItemId_idx"
  ON "InventoryOutletItemMapping"("businessId", "destinationOutletId", "destinationItemId");
CREATE INDEX "InventoryOutletItemMapping_businessId_status_idx"
  ON "InventoryOutletItemMapping"("businessId", "status");

ALTER TABLE "InventoryOutletItemMapping"
  ADD CONSTRAINT "InventoryOutletItemMapping_businessId_fkey"
  FOREIGN KEY ("businessId") REFERENCES "Business"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "InventoryOutletItemMapping"
  ADD CONSTRAINT "InventoryOutletItemMapping_sourceOutletId_fkey"
  FOREIGN KEY ("sourceOutletId") REFERENCES "Outlet"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "InventoryOutletItemMapping"
  ADD CONSTRAINT "InventoryOutletItemMapping_destinationOutletId_fkey"
  FOREIGN KEY ("destinationOutletId") REFERENCES "Outlet"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "InventoryOutletItemMapping"
  ADD CONSTRAINT "InventoryOutletItemMapping_sourceItemId_fkey"
  FOREIGN KEY ("sourceItemId") REFERENCES "InventoryItem"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "InventoryOutletItemMapping"
  ADD CONSTRAINT "InventoryOutletItemMapping_destinationItemId_fkey"
  FOREIGN KEY ("destinationItemId") REFERENCES "InventoryItem"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TABLE "InventoryOutletSetupImport" (
  "id" TEXT NOT NULL,
  "businessId" TEXT NOT NULL,
  "sourceOutletId" TEXT NOT NULL,
  "destinationOutletId" TEXT NOT NULL,
  "options" JSONB NOT NULL,
  "summary" JSONB NOT NULL,
  "createdByUserId" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "InventoryOutletSetupImport_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "InventoryOutletSetupImport_businessId_destinationOutletId_createdAt_idx"
  ON "InventoryOutletSetupImport"("businessId", "destinationOutletId", "createdAt");
CREATE INDEX "InventoryOutletSetupImport_businessId_sourceOutletId_createdAt_idx"
  ON "InventoryOutletSetupImport"("businessId", "sourceOutletId", "createdAt");

ALTER TABLE "InventoryOutletSetupImport"
  ADD CONSTRAINT "InventoryOutletSetupImport_businessId_fkey"
  FOREIGN KEY ("businessId") REFERENCES "Business"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "InventoryOutletSetupImport"
  ADD CONSTRAINT "InventoryOutletSetupImport_sourceOutletId_fkey"
  FOREIGN KEY ("sourceOutletId") REFERENCES "Outlet"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "InventoryOutletSetupImport"
  ADD CONSTRAINT "InventoryOutletSetupImport_destinationOutletId_fkey"
  FOREIGN KEY ("destinationOutletId") REFERENCES "Outlet"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "InventoryInterOutletTransferLine"
  ADD COLUMN "destinationItemId" TEXT,
  ADD COLUMN "itemMappingId" TEXT,
  ADD COLUMN "destinationStockUnitId" TEXT,
  ADD COLUMN "conversionFactor" DECIMAL(65,30) NOT NULL DEFAULT 1,
  ADD COLUMN "destinationReceivedQuantity" DECIMAL(65,30) NOT NULL DEFAULT 0;

-- Existing transfer history used the same business Inventory master at both ends.
-- Backfill only identity/receipt metadata; no stock balance, batch, value or movement is changed.
UPDATE "InventoryInterOutletTransferLine"
SET
  "destinationItemId" = "itemId",
  "destinationStockUnitId" = "stockUnitId",
  "destinationReceivedQuantity" = "receivedQuantity";

CREATE INDEX "InventoryInterOutletTransferLine_businessId_destinationItemId_idx"
  ON "InventoryInterOutletTransferLine"("businessId", "destinationItemId");
CREATE INDEX "InventoryInterOutletTransferLine_itemMappingId_idx"
  ON "InventoryInterOutletTransferLine"("itemMappingId");

ALTER TABLE "InventoryInterOutletTransferLine"
  ADD CONSTRAINT "InventoryInterOutletTransferLine_destinationItemId_fkey"
  FOREIGN KEY ("destinationItemId") REFERENCES "InventoryItem"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "InventoryInterOutletTransferLine"
  ADD CONSTRAINT "InventoryInterOutletTransferLine_itemMappingId_fkey"
  FOREIGN KEY ("itemMappingId") REFERENCES "InventoryOutletItemMapping"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
