BEGIN;

-- Lane B B1A
-- Inventory Data Authority Foundation
-- Additive migration only.
-- No historical InventoryStockMovement, InventoryStockBatch, or
-- InventoryStockReservation business evidence is deleted or rewritten.

-- ---------------------------------------------------------------------------
-- ENUMS
-- ---------------------------------------------------------------------------

CREATE TYPE "public"."InventoryItemClass" AS ENUM (
  'INGREDIENT',
  'CONSUMABLE',
  'PACKAGING',
  'MERCHANDISE'
);

CREATE TYPE "public"."InventoryLocationScope" AS ENUM (
  'BUSINESS',
  'OUTLET'
);

CREATE TYPE "public"."InventoryLocationKind" AS ENUM (
  'CENTRAL_STORE',
  'OUTLET_STORE',
  'KITCHEN',
  'BAR',
  'DRY_STORE',
  'COLD_STORE',
  'FREEZER',
  'WAREHOUSE',
  'PRODUCTION',
  'OTHER'
);

CREATE TYPE "public"."InventoryUnitDimension" AS ENUM (
  'COUNT',
  'MASS',
  'VOLUME',
  'LENGTH',
  'OTHER'
);

CREATE TYPE "public"."InventoryNegativeStockPolicy" AS ENUM (
  'BLOCK',
  'ALLOW_WITH_PERMISSION'
);

CREATE TYPE "public"."InventoryStockDocumentType" AS ENUM (
  'OPENING_STOCK',
  'RECEIPT',
  'ISSUE',
  'CONSUMPTION',
  'TRANSFER',
  'RETURN_TO_SUPPLIER',
  'WASTAGE',
  'ADJUSTMENT',
  'STOCK_COUNT_VARIANCE',
  'REVERSAL'
);

CREATE TYPE "public"."InventoryStockDocumentStatus" AS ENUM (
  'DRAFT',
  'SUBMITTED',
  'APPROVED',
  'REJECTED',
  'POSTED',
  'CANCELLED',
  'REVERSED'
);

CREATE TYPE "public"."InventoryStockMovementKind" AS ENUM (
  'OPENING_STOCK',
  'RECEIPT',
  'ISSUE',
  'CONSUMPTION',
  'TRANSFER_OUT',
  'TRANSFER_IN',
  'RETURN_TO_SUPPLIER',
  'WASTAGE',
  'ADJUSTMENT_IN',
  'ADJUSTMENT_OUT',
  'STOCK_COUNT_VARIANCE_IN',
  'STOCK_COUNT_VARIANCE_OUT',
  'REVERSAL'
);

CREATE TYPE "public"."InventoryStockCountStatus" AS ENUM (
  'DRAFT',
  'IN_PROGRESS',
  'SUBMITTED',
  'APPROVED',
  'POSTED',
  'CANCELLED'
);

-- ---------------------------------------------------------------------------
-- ADDITIVE COLUMNS ON EXISTING INVENTORY AUTHORITIES
-- ---------------------------------------------------------------------------

ALTER TABLE "public"."InventoryLocation"
  ADD COLUMN "outletId" TEXT,
  ADD COLUMN "code" TEXT,
  ADD COLUMN "scope" "public"."InventoryLocationScope" NOT NULL DEFAULT 'BUSINESS',
  ADD COLUMN "kind" "public"."InventoryLocationKind" NOT NULL DEFAULT 'OTHER',
  ADD COLUMN "negativeStockPolicy" "public"."InventoryNegativeStockPolicy" NOT NULL DEFAULT 'BLOCK',
  ADD COLUMN "version" INTEGER NOT NULL DEFAULT 1;

ALTER TABLE "public"."InventoryUnit"
  ADD COLUMN "dimension" "public"."InventoryUnitDimension";

ALTER TABLE "public"."InventoryItem"
  ADD COLUMN "stockUnitId" TEXT,
  ADD COLUMN "purchaseUnitId" TEXT,
  ADD COLUMN "consumptionUnitId" TEXT,
  ADD COLUMN "classification" "public"."InventoryItemClass",
  ADD COLUMN "negativeStockPolicyOverride" "public"."InventoryNegativeStockPolicy";

ALTER TABLE "public"."InventoryStockMovement"
  ADD COLUMN "locationId" TEXT,
  ADD COLUMN "documentLineId" TEXT,
  ADD COLUMN "sourceUnitId" TEXT,
  ADD COLUMN "stockUnitId" TEXT,
  ADD COLUMN "reversalOfMovementId" TEXT,
  ADD COLUMN "movementKind" "public"."InventoryStockMovementKind",
  ADD COLUMN "sourceQuantity" DECIMAL(65,30);

ALTER TABLE "public"."InventoryStockReservation"
  ADD COLUMN "locationId" TEXT,
  ADD COLUMN "unitId" TEXT;

-- ---------------------------------------------------------------------------
-- NEW CANONICAL INVENTORY TABLES
-- ---------------------------------------------------------------------------

CREATE TABLE "public"."InventoryUnitConversion" (
  "id" TEXT NOT NULL,
  "businessId" TEXT NOT NULL,
  "fromUnitId" TEXT NOT NULL,
  "toUnitId" TEXT NOT NULL,
  "factor" DECIMAL(65,30) NOT NULL,
  "isActive" BOOLEAN NOT NULL DEFAULT true,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "InventoryUnitConversion_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "public"."InventoryItemUnitConversion" (
  "id" TEXT NOT NULL,
  "businessId" TEXT NOT NULL,
  "itemId" TEXT NOT NULL,
  "fromUnitId" TEXT NOT NULL,
  "toUnitId" TEXT NOT NULL,
  "factor" DECIMAL(65,30) NOT NULL,
  "isActive" BOOLEAN NOT NULL DEFAULT true,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "InventoryItemUnitConversion_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "public"."InventoryStockBalance" (
  "id" TEXT NOT NULL,
  "businessId" TEXT NOT NULL,
  "itemId" TEXT NOT NULL,
  "locationId" TEXT NOT NULL,
  "quantityOnHand" DECIMAL(65,30) NOT NULL DEFAULT 0,
  "quantityReserved" DECIMAL(65,30) NOT NULL DEFAULT 0,
  "averageUnitCost" DECIMAL(65,30) NOT NULL DEFAULT 0,
  "version" INTEGER NOT NULL DEFAULT 1,
  "lastMovementAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "InventoryStockBalance_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "public"."InventoryStockDocument" (
  "id" TEXT NOT NULL,
  "businessId" TEXT NOT NULL,
  "outletId" TEXT,
  "documentNo" TEXT NOT NULL,
  "documentType" "public"."InventoryStockDocumentType" NOT NULL,
  "status" "public"."InventoryStockDocumentStatus" NOT NULL DEFAULT 'DRAFT',
  "sourceLocationId" TEXT,
  "destinationLocationId" TEXT,
  "documentDate" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "referenceType" TEXT,
  "referenceId" TEXT,
  "reason" TEXT,
  "note" TEXT,
  "idempotencyKey" TEXT,
  "createdByUserId" TEXT,
  "submittedByUserId" TEXT,
  "approvedByUserId" TEXT,
  "postedByUserId" TEXT,
  "rejectedByUserId" TEXT,
  "cancelledByUserId" TEXT,
  "createdByName" TEXT,
  "postedByName" TEXT,
  "submittedAt" TIMESTAMP(3),
  "approvedAt" TIMESTAMP(3),
  "rejectedAt" TIMESTAMP(3),
  "postedAt" TIMESTAMP(3),
  "cancelledAt" TIMESTAMP(3),
  "reversalOfDocumentId" TEXT,
  "version" INTEGER NOT NULL DEFAULT 1,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "InventoryStockDocument_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "public"."InventoryStockDocumentLine" (
  "id" TEXT NOT NULL,
  "businessId" TEXT NOT NULL,
  "documentId" TEXT NOT NULL,
  "lineNo" INTEGER NOT NULL,
  "itemId" TEXT NOT NULL,
  "sourceLocationId" TEXT,
  "destinationLocationId" TEXT,
  "sourceQuantity" DECIMAL(65,30) NOT NULL,
  "sourceUnitId" TEXT,
  "stockQuantity" DECIMAL(65,30) NOT NULL,
  "stockUnitId" TEXT,
  "unitCost" DECIMAL(65,30) NOT NULL DEFAULT 0,
  "totalCost" DECIMAL(65,30) NOT NULL DEFAULT 0,
  "batchNo" TEXT,
  "expiryDate" TIMESTAMP(3),
  "reasonId" TEXT,
  "note" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "InventoryStockDocumentLine_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "public"."InventoryMovementBatchAllocation" (
  "id" TEXT NOT NULL,
  "movementId" TEXT NOT NULL,
  "batchId" TEXT NOT NULL,
  "quantity" DECIMAL(65,30) NOT NULL,
  "unitCost" DECIMAL(65,30) NOT NULL DEFAULT 0,
  "totalCost" DECIMAL(65,30) NOT NULL DEFAULT 0,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "InventoryMovementBatchAllocation_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "public"."InventoryReorderPolicy" (
  "id" TEXT NOT NULL,
  "businessId" TEXT NOT NULL,
  "itemId" TEXT NOT NULL,
  "locationId" TEXT NOT NULL,
  "minimumQuantity" DECIMAL(65,30) NOT NULL DEFAULT 0,
  "maximumQuantity" DECIMAL(65,30),
  "parQuantity" DECIMAL(65,30),
  "reorderPoint" DECIMAL(65,30) NOT NULL DEFAULT 0,
  "reorderQuantity" DECIMAL(65,30),
  "isActive" BOOLEAN NOT NULL DEFAULT true,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "InventoryReorderPolicy_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "public"."InventoryStockCount" (
  "id" TEXT NOT NULL,
  "businessId" TEXT NOT NULL,
  "outletId" TEXT,
  "locationId" TEXT NOT NULL,
  "countNo" TEXT NOT NULL,
  "status" "public"."InventoryStockCountStatus" NOT NULL DEFAULT 'DRAFT',
  "snapshotAt" TIMESTAMP(3),
  "startedAt" TIMESTAMP(3),
  "submittedAt" TIMESTAMP(3),
  "approvedAt" TIMESTAMP(3),
  "postedAt" TIMESTAMP(3),
  "cancelledAt" TIMESTAMP(3),
  "createdByUserId" TEXT,
  "submittedByUserId" TEXT,
  "approvedByUserId" TEXT,
  "postedByUserId" TEXT,
  "note" TEXT,
  "postedDocumentId" TEXT,
  "version" INTEGER NOT NULL DEFAULT 1,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "InventoryStockCount_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "public"."InventoryStockCountLine" (
  "id" TEXT NOT NULL,
  "businessId" TEXT NOT NULL,
  "stockCountId" TEXT NOT NULL,
  "itemId" TEXT NOT NULL,
  "unitId" TEXT,
  "expectedQuantity" DECIMAL(65,30) NOT NULL,
  "countedQuantity" DECIMAL(65,30),
  "varianceQuantity" DECIMAL(65,30),
  "expectedUnitCost" DECIMAL(65,30) NOT NULL DEFAULT 0,
  "note" TEXT,
  "countedByUserId" TEXT,
  "countedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "InventoryStockCountLine_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "public"."InventoryDocumentSequence" (
  "id" TEXT NOT NULL,
  "businessId" TEXT NOT NULL,
  "documentType" "public"."InventoryStockDocumentType" NOT NULL,
  "prefix" TEXT NOT NULL,
  "currentValue" INTEGER NOT NULL DEFAULT 0,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "InventoryDocumentSequence_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "public"."InventoryAuditEvent" (
  "id" TEXT NOT NULL,
  "businessId" TEXT NOT NULL,
  "outletId" TEXT,
  "locationId" TEXT,
  "entityType" TEXT NOT NULL,
  "entityId" TEXT NOT NULL,
  "action" TEXT NOT NULL,
  "reason" TEXT,
  "actorUserId" TEXT,
  "actorName" TEXT,
  "before" JSONB,
  "after" JSONB,
  "metadata" JSONB,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "InventoryAuditEvent_pkey" PRIMARY KEY ("id")
);

-- ---------------------------------------------------------------------------
-- INDEXES / UNIQUENESS
-- ---------------------------------------------------------------------------

CREATE UNIQUE INDEX "InventoryLocation_businessId_code_key"
  ON "public"."InventoryLocation"("businessId", "code");
CREATE INDEX "InventoryLocation_businessId_outletId_idx"
  ON "public"."InventoryLocation"("businessId", "outletId");
CREATE INDEX "InventoryLocation_outletId_idx"
  ON "public"."InventoryLocation"("outletId");
CREATE INDEX "InventoryLocation_scope_idx"
  ON "public"."InventoryLocation"("scope");
CREATE INDEX "InventoryLocation_kind_idx"
  ON "public"."InventoryLocation"("kind");

CREATE INDEX "InventoryUnit_dimension_idx"
  ON "public"."InventoryUnit"("dimension");

CREATE INDEX "InventoryItem_stockUnitId_idx"
  ON "public"."InventoryItem"("stockUnitId");
CREATE INDEX "InventoryItem_purchaseUnitId_idx"
  ON "public"."InventoryItem"("purchaseUnitId");
CREATE INDEX "InventoryItem_consumptionUnitId_idx"
  ON "public"."InventoryItem"("consumptionUnitId");
CREATE INDEX "InventoryItem_classification_idx"
  ON "public"."InventoryItem"("classification");

CREATE UNIQUE INDEX "InventoryStockMovement_reversalOfMovementId_key"
  ON "public"."InventoryStockMovement"("reversalOfMovementId");
CREATE INDEX "InventoryStockMovement_locationId_idx"
  ON "public"."InventoryStockMovement"("locationId");
CREATE INDEX "InventoryStockMovement_documentLineId_idx"
  ON "public"."InventoryStockMovement"("documentLineId");
CREATE INDEX "InventoryStockMovement_sourceUnitId_idx"
  ON "public"."InventoryStockMovement"("sourceUnitId");
CREATE INDEX "InventoryStockMovement_stockUnitId_idx"
  ON "public"."InventoryStockMovement"("stockUnitId");
CREATE INDEX "InventoryStockMovement_movementKind_idx"
  ON "public"."InventoryStockMovement"("movementKind");

CREATE INDEX "InventoryStockReservation_locationId_idx"
  ON "public"."InventoryStockReservation"("locationId");
CREATE INDEX "InventoryStockReservation_unitId_idx"
  ON "public"."InventoryStockReservation"("unitId");

CREATE UNIQUE INDEX "InventoryUnitConversion_businessId_fromUnitId_toUnitId_key"
  ON "public"."InventoryUnitConversion"("businessId", "fromUnitId", "toUnitId");
CREATE INDEX "InventoryUnitConversion_businessId_idx"
  ON "public"."InventoryUnitConversion"("businessId");
CREATE INDEX "InventoryUnitConversion_fromUnitId_idx"
  ON "public"."InventoryUnitConversion"("fromUnitId");
CREATE INDEX "InventoryUnitConversion_toUnitId_idx"
  ON "public"."InventoryUnitConversion"("toUnitId");

CREATE UNIQUE INDEX "InventoryItemUnitConversion_businessId_itemId_fromUnitId_toUnitId_key"
  ON "public"."InventoryItemUnitConversion"("businessId", "itemId", "fromUnitId", "toUnitId");
CREATE INDEX "InventoryItemUnitConversion_businessId_idx"
  ON "public"."InventoryItemUnitConversion"("businessId");
CREATE INDEX "InventoryItemUnitConversion_itemId_idx"
  ON "public"."InventoryItemUnitConversion"("itemId");
CREATE INDEX "InventoryItemUnitConversion_fromUnitId_idx"
  ON "public"."InventoryItemUnitConversion"("fromUnitId");
CREATE INDEX "InventoryItemUnitConversion_toUnitId_idx"
  ON "public"."InventoryItemUnitConversion"("toUnitId");

CREATE UNIQUE INDEX "InventoryStockBalance_businessId_itemId_locationId_key"
  ON "public"."InventoryStockBalance"("businessId", "itemId", "locationId");
CREATE INDEX "InventoryStockBalance_businessId_locationId_idx"
  ON "public"."InventoryStockBalance"("businessId", "locationId");
CREATE INDEX "InventoryStockBalance_businessId_itemId_idx"
  ON "public"."InventoryStockBalance"("businessId", "itemId");

CREATE UNIQUE INDEX "InventoryStockDocument_businessId_documentNo_key"
  ON "public"."InventoryStockDocument"("businessId", "documentNo");
CREATE UNIQUE INDEX "InventoryStockDocument_businessId_idempotencyKey_key"
  ON "public"."InventoryStockDocument"("businessId", "idempotencyKey");
CREATE UNIQUE INDEX "InventoryStockDocument_reversalOfDocumentId_key"
  ON "public"."InventoryStockDocument"("reversalOfDocumentId");
CREATE INDEX "InventoryStockDocument_businessId_status_documentType_documentDate_idx"
  ON "public"."InventoryStockDocument"("businessId", "status", "documentType", "documentDate");
CREATE INDEX "InventoryStockDocument_outletId_idx"
  ON "public"."InventoryStockDocument"("outletId");
CREATE INDEX "InventoryStockDocument_sourceLocationId_idx"
  ON "public"."InventoryStockDocument"("sourceLocationId");
CREATE INDEX "InventoryStockDocument_destinationLocationId_idx"
  ON "public"."InventoryStockDocument"("destinationLocationId");
CREATE INDEX "InventoryStockDocument_referenceType_referenceId_idx"
  ON "public"."InventoryStockDocument"("referenceType", "referenceId");

CREATE UNIQUE INDEX "InventoryStockDocumentLine_documentId_lineNo_key"
  ON "public"."InventoryStockDocumentLine"("documentId", "lineNo");
CREATE INDEX "InventoryStockDocumentLine_businessId_idx"
  ON "public"."InventoryStockDocumentLine"("businessId");
CREATE INDEX "InventoryStockDocumentLine_documentId_idx"
  ON "public"."InventoryStockDocumentLine"("documentId");
CREATE INDEX "InventoryStockDocumentLine_itemId_idx"
  ON "public"."InventoryStockDocumentLine"("itemId");
CREATE INDEX "InventoryStockDocumentLine_sourceLocationId_idx"
  ON "public"."InventoryStockDocumentLine"("sourceLocationId");
CREATE INDEX "InventoryStockDocumentLine_destinationLocationId_idx"
  ON "public"."InventoryStockDocumentLine"("destinationLocationId");
CREATE INDEX "InventoryStockDocumentLine_reasonId_idx"
  ON "public"."InventoryStockDocumentLine"("reasonId");

CREATE UNIQUE INDEX "InventoryMovementBatchAllocation_movementId_batchId_key"
  ON "public"."InventoryMovementBatchAllocation"("movementId", "batchId");
CREATE INDEX "InventoryMovementBatchAllocation_batchId_idx"
  ON "public"."InventoryMovementBatchAllocation"("batchId");

CREATE UNIQUE INDEX "InventoryReorderPolicy_businessId_itemId_locationId_key"
  ON "public"."InventoryReorderPolicy"("businessId", "itemId", "locationId");
CREATE INDEX "InventoryReorderPolicy_businessId_idx"
  ON "public"."InventoryReorderPolicy"("businessId");
CREATE INDEX "InventoryReorderPolicy_locationId_idx"
  ON "public"."InventoryReorderPolicy"("locationId");
CREATE INDEX "InventoryReorderPolicy_itemId_idx"
  ON "public"."InventoryReorderPolicy"("itemId");
CREATE INDEX "InventoryReorderPolicy_isActive_idx"
  ON "public"."InventoryReorderPolicy"("isActive");

CREATE UNIQUE INDEX "InventoryStockCount_businessId_countNo_key"
  ON "public"."InventoryStockCount"("businessId", "countNo");
CREATE INDEX "InventoryStockCount_businessId_idx"
  ON "public"."InventoryStockCount"("businessId");
CREATE INDEX "InventoryStockCount_locationId_idx"
  ON "public"."InventoryStockCount"("locationId");
CREATE INDEX "InventoryStockCount_status_idx"
  ON "public"."InventoryStockCount"("status");
CREATE INDEX "InventoryStockCount_createdAt_idx"
  ON "public"."InventoryStockCount"("createdAt");

CREATE UNIQUE INDEX "InventoryStockCountLine_stockCountId_itemId_key"
  ON "public"."InventoryStockCountLine"("stockCountId", "itemId");
CREATE INDEX "InventoryStockCountLine_businessId_idx"
  ON "public"."InventoryStockCountLine"("businessId");
CREATE INDEX "InventoryStockCountLine_stockCountId_idx"
  ON "public"."InventoryStockCountLine"("stockCountId");
CREATE INDEX "InventoryStockCountLine_itemId_idx"
  ON "public"."InventoryStockCountLine"("itemId");
CREATE INDEX "InventoryStockCountLine_unitId_idx"
  ON "public"."InventoryStockCountLine"("unitId");

CREATE UNIQUE INDEX "InventoryDocumentSequence_businessId_documentType_key"
  ON "public"."InventoryDocumentSequence"("businessId", "documentType");
CREATE INDEX "InventoryDocumentSequence_businessId_idx"
  ON "public"."InventoryDocumentSequence"("businessId");

CREATE INDEX "InventoryAuditEvent_businessId_createdAt_idx"
  ON "public"."InventoryAuditEvent"("businessId", "createdAt");
CREATE INDEX "InventoryAuditEvent_entityType_entityId_idx"
  ON "public"."InventoryAuditEvent"("entityType", "entityId");
CREATE INDEX "InventoryAuditEvent_outletId_idx"
  ON "public"."InventoryAuditEvent"("outletId");
CREATE INDEX "InventoryAuditEvent_locationId_idx"
  ON "public"."InventoryAuditEvent"("locationId");
CREATE INDEX "InventoryAuditEvent_actorUserId_idx"
  ON "public"."InventoryAuditEvent"("actorUserId");

-- ---------------------------------------------------------------------------
-- FOREIGN KEYS
-- ---------------------------------------------------------------------------

ALTER TABLE "public"."InventoryLocation"
  ADD CONSTRAINT "InventoryLocation_outletId_fkey"
  FOREIGN KEY ("outletId") REFERENCES "public"."Outlet"("id")
  ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "public"."InventoryItem"
  ADD CONSTRAINT "InventoryItem_stockUnitId_fkey"
  FOREIGN KEY ("stockUnitId") REFERENCES "public"."InventoryUnit"("id")
  ON DELETE SET NULL ON UPDATE CASCADE,
  ADD CONSTRAINT "InventoryItem_purchaseUnitId_fkey"
  FOREIGN KEY ("purchaseUnitId") REFERENCES "public"."InventoryUnit"("id")
  ON DELETE SET NULL ON UPDATE CASCADE,
  ADD CONSTRAINT "InventoryItem_consumptionUnitId_fkey"
  FOREIGN KEY ("consumptionUnitId") REFERENCES "public"."InventoryUnit"("id")
  ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "public"."InventoryStockMovement"
  ADD CONSTRAINT "InventoryStockMovement_locationId_fkey"
  FOREIGN KEY ("locationId") REFERENCES "public"."InventoryLocation"("id")
  ON DELETE SET NULL ON UPDATE CASCADE,
  ADD CONSTRAINT "InventoryStockMovement_documentLineId_fkey"
  FOREIGN KEY ("documentLineId") REFERENCES "public"."InventoryStockDocumentLine"("id")
  ON DELETE SET NULL ON UPDATE CASCADE,
  ADD CONSTRAINT "InventoryStockMovement_sourceUnitId_fkey"
  FOREIGN KEY ("sourceUnitId") REFERENCES "public"."InventoryUnit"("id")
  ON DELETE SET NULL ON UPDATE CASCADE,
  ADD CONSTRAINT "InventoryStockMovement_stockUnitId_fkey"
  FOREIGN KEY ("stockUnitId") REFERENCES "public"."InventoryUnit"("id")
  ON DELETE SET NULL ON UPDATE CASCADE,
  ADD CONSTRAINT "InventoryStockMovement_reversalOfMovementId_fkey"
  FOREIGN KEY ("reversalOfMovementId") REFERENCES "public"."InventoryStockMovement"("id")
  ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "public"."InventoryStockReservation"
  ADD CONSTRAINT "InventoryStockReservation_locationId_fkey"
  FOREIGN KEY ("locationId") REFERENCES "public"."InventoryLocation"("id")
  ON DELETE SET NULL ON UPDATE CASCADE,
  ADD CONSTRAINT "InventoryStockReservation_unitId_fkey"
  FOREIGN KEY ("unitId") REFERENCES "public"."InventoryUnit"("id")
  ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "public"."InventoryUnitConversion"
  ADD CONSTRAINT "InventoryUnitConversion_businessId_fkey"
  FOREIGN KEY ("businessId") REFERENCES "public"."Business"("id")
  ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "InventoryUnitConversion_fromUnitId_fkey"
  FOREIGN KEY ("fromUnitId") REFERENCES "public"."InventoryUnit"("id")
  ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "InventoryUnitConversion_toUnitId_fkey"
  FOREIGN KEY ("toUnitId") REFERENCES "public"."InventoryUnit"("id")
  ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "public"."InventoryItemUnitConversion"
  ADD CONSTRAINT "InventoryItemUnitConversion_businessId_fkey"
  FOREIGN KEY ("businessId") REFERENCES "public"."Business"("id")
  ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "InventoryItemUnitConversion_itemId_fkey"
  FOREIGN KEY ("itemId") REFERENCES "public"."InventoryItem"("id")
  ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "InventoryItemUnitConversion_fromUnitId_fkey"
  FOREIGN KEY ("fromUnitId") REFERENCES "public"."InventoryUnit"("id")
  ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "InventoryItemUnitConversion_toUnitId_fkey"
  FOREIGN KEY ("toUnitId") REFERENCES "public"."InventoryUnit"("id")
  ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "public"."InventoryStockBalance"
  ADD CONSTRAINT "InventoryStockBalance_businessId_fkey"
  FOREIGN KEY ("businessId") REFERENCES "public"."Business"("id")
  ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "InventoryStockBalance_itemId_fkey"
  FOREIGN KEY ("itemId") REFERENCES "public"."InventoryItem"("id")
  ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "InventoryStockBalance_locationId_fkey"
  FOREIGN KEY ("locationId") REFERENCES "public"."InventoryLocation"("id")
  ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "public"."InventoryStockDocument"
  ADD CONSTRAINT "InventoryStockDocument_businessId_fkey"
  FOREIGN KEY ("businessId") REFERENCES "public"."Business"("id")
  ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "InventoryStockDocument_outletId_fkey"
  FOREIGN KEY ("outletId") REFERENCES "public"."Outlet"("id")
  ON DELETE SET NULL ON UPDATE CASCADE,
  ADD CONSTRAINT "InventoryStockDocument_sourceLocationId_fkey"
  FOREIGN KEY ("sourceLocationId") REFERENCES "public"."InventoryLocation"("id")
  ON DELETE SET NULL ON UPDATE CASCADE,
  ADD CONSTRAINT "InventoryStockDocument_destinationLocationId_fkey"
  FOREIGN KEY ("destinationLocationId") REFERENCES "public"."InventoryLocation"("id")
  ON DELETE SET NULL ON UPDATE CASCADE,
  ADD CONSTRAINT "InventoryStockDocument_reversalOfDocumentId_fkey"
  FOREIGN KEY ("reversalOfDocumentId") REFERENCES "public"."InventoryStockDocument"("id")
  ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "public"."InventoryStockDocumentLine"
  ADD CONSTRAINT "InventoryStockDocumentLine_documentId_fkey"
  FOREIGN KEY ("documentId") REFERENCES "public"."InventoryStockDocument"("id")
  ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "InventoryStockDocumentLine_itemId_fkey"
  FOREIGN KEY ("itemId") REFERENCES "public"."InventoryItem"("id")
  ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "InventoryStockDocumentLine_sourceLocationId_fkey"
  FOREIGN KEY ("sourceLocationId") REFERENCES "public"."InventoryLocation"("id")
  ON DELETE SET NULL ON UPDATE CASCADE,
  ADD CONSTRAINT "InventoryStockDocumentLine_destinationLocationId_fkey"
  FOREIGN KEY ("destinationLocationId") REFERENCES "public"."InventoryLocation"("id")
  ON DELETE SET NULL ON UPDATE CASCADE,
  ADD CONSTRAINT "InventoryStockDocumentLine_sourceUnitId_fkey"
  FOREIGN KEY ("sourceUnitId") REFERENCES "public"."InventoryUnit"("id")
  ON DELETE SET NULL ON UPDATE CASCADE,
  ADD CONSTRAINT "InventoryStockDocumentLine_stockUnitId_fkey"
  FOREIGN KEY ("stockUnitId") REFERENCES "public"."InventoryUnit"("id")
  ON DELETE SET NULL ON UPDATE CASCADE,
  ADD CONSTRAINT "InventoryStockDocumentLine_reasonId_fkey"
  FOREIGN KEY ("reasonId") REFERENCES "public"."InventoryStockActionReason"("id")
  ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "public"."InventoryMovementBatchAllocation"
  ADD CONSTRAINT "InventoryMovementBatchAllocation_movementId_fkey"
  FOREIGN KEY ("movementId") REFERENCES "public"."InventoryStockMovement"("id")
  ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "InventoryMovementBatchAllocation_batchId_fkey"
  FOREIGN KEY ("batchId") REFERENCES "public"."InventoryStockBatch"("id")
  ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "public"."InventoryReorderPolicy"
  ADD CONSTRAINT "InventoryReorderPolicy_businessId_fkey"
  FOREIGN KEY ("businessId") REFERENCES "public"."Business"("id")
  ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "InventoryReorderPolicy_itemId_fkey"
  FOREIGN KEY ("itemId") REFERENCES "public"."InventoryItem"("id")
  ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "InventoryReorderPolicy_locationId_fkey"
  FOREIGN KEY ("locationId") REFERENCES "public"."InventoryLocation"("id")
  ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "public"."InventoryStockCount"
  ADD CONSTRAINT "InventoryStockCount_businessId_fkey"
  FOREIGN KEY ("businessId") REFERENCES "public"."Business"("id")
  ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "InventoryStockCount_outletId_fkey"
  FOREIGN KEY ("outletId") REFERENCES "public"."Outlet"("id")
  ON DELETE SET NULL ON UPDATE CASCADE,
  ADD CONSTRAINT "InventoryStockCount_locationId_fkey"
  FOREIGN KEY ("locationId") REFERENCES "public"."InventoryLocation"("id")
  ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "public"."InventoryStockCountLine"
  ADD CONSTRAINT "InventoryStockCountLine_stockCountId_fkey"
  FOREIGN KEY ("stockCountId") REFERENCES "public"."InventoryStockCount"("id")
  ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "InventoryStockCountLine_itemId_fkey"
  FOREIGN KEY ("itemId") REFERENCES "public"."InventoryItem"("id")
  ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "InventoryStockCountLine_unitId_fkey"
  FOREIGN KEY ("unitId") REFERENCES "public"."InventoryUnit"("id")
  ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "public"."InventoryDocumentSequence"
  ADD CONSTRAINT "InventoryDocumentSequence_businessId_fkey"
  FOREIGN KEY ("businessId") REFERENCES "public"."Business"("id")
  ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "public"."InventoryAuditEvent"
  ADD CONSTRAINT "InventoryAuditEvent_businessId_fkey"
  FOREIGN KEY ("businessId") REFERENCES "public"."Business"("id")
  ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "InventoryAuditEvent_outletId_fkey"
  FOREIGN KEY ("outletId") REFERENCES "public"."Outlet"("id")
  ON DELETE SET NULL ON UPDATE CASCADE,
  ADD CONSTRAINT "InventoryAuditEvent_locationId_fkey"
  FOREIGN KEY ("locationId") REFERENCES "public"."InventoryLocation"("id")
  ON DELETE SET NULL ON UPDATE CASCADE;

-- ---------------------------------------------------------------------------
-- DETERMINISTIC BACKFILL
-- ---------------------------------------------------------------------------

-- Classify existing standard units without changing their legacy value/name.
UPDATE "public"."InventoryUnit"
SET "dimension" = CASE
  WHEN lower(trim("value")) IN ('kg', 'g', 'gram', 'grams', 'kilogram', 'kilograms') THEN 'MASS'::"public"."InventoryUnitDimension"
  WHEN lower(trim("value")) IN ('l', 'lt', 'liter', 'litre', 'liters', 'litres', 'ml', 'milliliter', 'millilitre') THEN 'VOLUME'::"public"."InventoryUnitDimension"
  WHEN lower(trim("value")) IN ('m', 'meter', 'metre', 'cm', 'mm') THEN 'LENGTH'::"public"."InventoryUnitDimension"
  WHEN lower(trim("value")) IN ('pcs', 'pc', 'piece', 'pieces', 'packet', 'pack', 'box', 'bottle', 'can', 'glass') THEN 'COUNT'::"public"."InventoryUnitDimension"
  ELSE COALESCE("dimension", 'OTHER'::"public"."InventoryUnitDimension")
END
WHERE "dimension" IS NULL;

-- Give existing locations a deterministic professional kind when it is
-- supported by their existing name/section. Unknown locations remain OTHER.
UPDATE "public"."InventoryLocation"
SET "kind" = CASE
  WHEN lower("name") LIKE '%freezer%' THEN 'FREEZER'::"public"."InventoryLocationKind"
  WHEN lower("name") LIKE '%cold%' THEN 'COLD_STORE'::"public"."InventoryLocationKind"
  WHEN lower("name") LIKE '%dry%' THEN 'DRY_STORE'::"public"."InventoryLocationKind"
  WHEN lower("name") LIKE '%warehouse%' THEN 'WAREHOUSE'::"public"."InventoryLocationKind"
  WHEN "section" = 'Kitchen'::"public"."InventorySection" THEN 'KITCHEN'::"public"."InventoryLocationKind"
  WHEN "section" = 'Bar'::"public"."InventorySection" THEN 'BAR'::"public"."InventoryLocationKind"
  ELSE 'OTHER'::"public"."InventoryLocationKind"
END;

-- Create one explicit compatibility location only for businesses that have
-- legacy items with no location. This avoids inventing a real store identity.
INSERT INTO "public"."InventoryLocation" (
  "id", "businessId", "name", "description", "section",
  "scope", "kind", "negativeStockPolicy", "version",
  "isActive", "sortOrder", "createdAt", "updatedAt"
)
SELECT
  'b1loc_' || md5(x."businessId" || ':unassigned-legacy-stock'),
  x."businessId",
  'Unassigned Legacy Stock',
  'System-created by Lane B B1A to preserve legacy stock that had no location. Assign it to a real store later through governed inventory setup.',
  'Store'::"public"."InventorySection",
  'BUSINESS'::"public"."InventoryLocationScope",
  'OTHER'::"public"."InventoryLocationKind",
  'BLOCK'::"public"."InventoryNegativeStockPolicy",
  1,
  true,
  9999,
  CURRENT_TIMESTAMP,
  CURRENT_TIMESTAMP
FROM (
  SELECT DISTINCT "businessId"
  FROM "public"."InventoryItem"
  WHERE "locationId" IS NULL
) x
WHERE NOT EXISTS (
  SELECT 1
  FROM "public"."InventoryLocation" l
  WHERE l."businessId" = x."businessId"
    AND l."name" = 'Unassigned Legacy Stock'
);

-- Audit the only legacy-master location assignment before applying it.
INSERT INTO "public"."InventoryAuditEvent" (
  "id", "businessId", "locationId", "entityType", "entityId",
  "action", "reason", "before", "after", "metadata", "createdAt"
)
SELECT
  'b1audit_loc_' || md5(i."id"),
  i."businessId",
  l."id",
  'InventoryItem',
  i."id",
  'B1_LOCATION_BACKFILL',
  'Legacy inventory item had no location; assigned to the explicit compatibility location without rewriting historical movements.',
  jsonb_build_object('locationId', NULL),
  jsonb_build_object('locationId', l."id", 'locationName', l."name"),
  jsonb_build_object('migration', 'B1A', 'source', 'InventoryItem.locationId'),
  CURRENT_TIMESTAMP
FROM "public"."InventoryItem" i
JOIN "public"."InventoryLocation" l
  ON l."businessId" = i."businessId"
 AND l."name" = 'Unassigned Legacy Stock'
WHERE i."locationId" IS NULL;

UPDATE "public"."InventoryItem" i
SET "locationId" = l."id"
FROM "public"."InventoryLocation" l
WHERE i."locationId" IS NULL
  AND l."businessId" = i."businessId"
  AND l."name" = 'Unassigned Legacy Stock';

-- Guarantee a standardized unit record exists for every legacy item.unit.
INSERT INTO "public"."InventoryUnit" (
  "id", "businessId", "name", "value", "description", "section",
  "dimension", "isActive", "sortOrder", "createdAt", "updatedAt"
)
SELECT
  'b1unit_' || md5(x."businessId" || ':' || x."normalizedValue"),
  x."businessId",
  CASE
    WHEN x."normalizedValue" = 'kg' THEN 'Kilogram'
    WHEN x."normalizedValue" = 'g' THEN 'Gram'
    WHEN x."normalizedValue" IN ('l','lt','liter','litre') THEN 'Liter'
    WHEN x."normalizedValue" = 'ml' THEN 'Milliliter'
    WHEN x."normalizedValue" IN ('pcs','pc','piece','pieces') THEN 'Pieces'
    ELSE initcap(x."normalizedValue")
  END,
  x."normalizedValue",
  'System-normalized from legacy InventoryItem.unit during Lane B B1A.',
  NULL,
  CASE
    WHEN x."normalizedValue" IN ('kg','g','gram','grams','kilogram','kilograms') THEN 'MASS'::"public"."InventoryUnitDimension"
    WHEN x."normalizedValue" IN ('l','lt','liter','litre','liters','litres','ml','milliliter','millilitre') THEN 'VOLUME'::"public"."InventoryUnitDimension"
    WHEN x."normalizedValue" IN ('m','meter','metre','cm','mm') THEN 'LENGTH'::"public"."InventoryUnitDimension"
    WHEN x."normalizedValue" IN ('pcs','pc','piece','pieces','packet','pack','box','bottle','can','glass') THEN 'COUNT'::"public"."InventoryUnitDimension"
    ELSE 'OTHER'::"public"."InventoryUnitDimension"
  END,
  true,
  9999,
  CURRENT_TIMESTAMP,
  CURRENT_TIMESTAMP
FROM (
  SELECT DISTINCT
    i."businessId",
    lower(COALESCE(NULLIF(trim(i."unit"), ''), 'pcs')) AS "normalizedValue"
  FROM "public"."InventoryItem" i
) x
WHERE NOT EXISTS (
  SELECT 1
  FROM "public"."InventoryUnit" u
  WHERE u."businessId" = x."businessId"
    AND lower(trim(u."value")) = x."normalizedValue"
);

-- Map legacy item.unit to the canonical stock/purchase/consumption UOM.
-- Because legacy data stored only one unit, using it for all three roles is
-- the only deterministic no-guess backfill.
WITH "unit_map" AS (
  SELECT
    i."id" AS "itemId",
    (
      SELECT u."id"
      FROM "public"."InventoryUnit" u
      WHERE u."businessId" = i."businessId"
        AND lower(trim(u."value")) =
            lower(COALESCE(NULLIF(trim(i."unit"), ''), 'pcs'))
      ORDER BY
        CASE
          WHEN u."value" = COALESCE(NULLIF(trim(i."unit"), ''), 'pcs')
          THEN 0 ELSE 1
        END,
        u."createdAt",
        u."id"
      LIMIT 1
    ) AS "unitId"
  FROM "public"."InventoryItem" i
)
UPDATE "public"."InventoryItem" i
SET
  "stockUnitId" = COALESCE(i."stockUnitId", m."unitId"),
  "purchaseUnitId" = COALESCE(i."purchaseUnitId", m."unitId"),
  "consumptionUnitId" = COALESCE(i."consumptionUnitId", m."unitId")
FROM "unit_map" m
WHERE m."itemId" = i."id";

-- Standard global conversions that are mathematically authoritative.
INSERT INTO "public"."InventoryUnitConversion" (
  "id", "businessId", "fromUnitId", "toUnitId", "factor",
  "isActive", "createdAt", "updatedAt"
)
SELECT
  'b1uc_' || md5(a."businessId" || ':' || a."id" || ':' || b."id"),
  a."businessId", a."id", b."id", 1000,
  true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP
FROM "public"."InventoryUnit" a
JOIN "public"."InventoryUnit" b
  ON b."businessId" = a."businessId"
WHERE lower(trim(a."value")) IN ('kg','kilogram','kilograms')
  AND lower(trim(b."value")) IN ('g','gram','grams')
ON CONFLICT ("businessId", "fromUnitId", "toUnitId") DO NOTHING;

INSERT INTO "public"."InventoryUnitConversion" (
  "id", "businessId", "fromUnitId", "toUnitId", "factor",
  "isActive", "createdAt", "updatedAt"
)
SELECT
  'b1uc_' || md5(a."businessId" || ':' || a."id" || ':' || b."id"),
  a."businessId", a."id", b."id", 0.001,
  true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP
FROM "public"."InventoryUnit" a
JOIN "public"."InventoryUnit" b
  ON b."businessId" = a."businessId"
WHERE lower(trim(a."value")) IN ('g','gram','grams')
  AND lower(trim(b."value")) IN ('kg','kilogram','kilograms')
ON CONFLICT ("businessId", "fromUnitId", "toUnitId") DO NOTHING;

INSERT INTO "public"."InventoryUnitConversion" (
  "id", "businessId", "fromUnitId", "toUnitId", "factor",
  "isActive", "createdAt", "updatedAt"
)
SELECT
  'b1uc_' || md5(a."businessId" || ':' || a."id" || ':' || b."id"),
  a."businessId", a."id", b."id", 1000,
  true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP
FROM "public"."InventoryUnit" a
JOIN "public"."InventoryUnit" b
  ON b."businessId" = a."businessId"
WHERE lower(trim(a."value")) IN ('l','lt','liter','litre','liters','litres')
  AND lower(trim(b."value")) IN ('ml','milliliter','millilitre')
ON CONFLICT ("businessId", "fromUnitId", "toUnitId") DO NOTHING;

INSERT INTO "public"."InventoryUnitConversion" (
  "id", "businessId", "fromUnitId", "toUnitId", "factor",
  "isActive", "createdAt", "updatedAt"
)
SELECT
  'b1uc_' || md5(a."businessId" || ':' || a."id" || ':' || b."id"),
  a."businessId", a."id", b."id", 0.001,
  true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP
FROM "public"."InventoryUnit" a
JOIN "public"."InventoryUnit" b
  ON b."businessId" = a."businessId"
WHERE lower(trim(a."value")) IN ('ml','milliliter','millilitre')
  AND lower(trim(b."value")) IN ('l','lt','liter','litre','liters','litres')
ON CONFLICT ("businessId", "fromUnitId", "toUnitId") DO NOTHING;

-- Attach only ACTIVE/DRAFT reservations to the item's current compatibility
-- location. Completed/released historical reservations remain location-null
-- because historical store ownership was never captured.
UPDATE "public"."InventoryStockReservation" r
SET "locationId" = i."locationId"
FROM "public"."InventoryItem" i
WHERE r."inventoryItemId" = i."id"
  AND r."businessId" = i."businessId"
  AND r."status" = 'DRAFT'::"public"."InventoryReservationStatus"
  AND r."locationId" IS NULL;

-- Enrich movementKind only where the legacy actionType/direction proves it.
-- No legacy movement quantity, price, stock-before/after, batch, reference,
-- timestamp, or actionType is changed.
UPDATE "public"."InventoryStockMovement"
SET "movementKind" = CASE
  WHEN "actionType" = 'OPENING_STOCK' THEN 'OPENING_STOCK'::"public"."InventoryStockMovementKind"
  WHEN "actionType" = 'PURCHASE' THEN 'RECEIPT'::"public"."InventoryStockMovementKind"
  WHEN "actionType" = 'CONSUMPTION' THEN 'CONSUMPTION'::"public"."InventoryStockMovementKind"
  WHEN "actionType" = 'WASTAGE' THEN 'WASTAGE'::"public"."InventoryStockMovementKind"
  WHEN "actionType" = 'RETURN_TO_SUPPLIER' THEN 'RETURN_TO_SUPPLIER'::"public"."InventoryStockMovementKind"
  WHEN "actionType" = 'ADJUSTMENT' AND "stockAfter" > "stockBefore"
    THEN 'ADJUSTMENT_IN'::"public"."InventoryStockMovementKind"
  WHEN "actionType" = 'ADJUSTMENT' AND "stockAfter" < "stockBefore"
    THEN 'ADJUSTMENT_OUT'::"public"."InventoryStockMovementKind"
  ELSE NULL
END
WHERE "movementKind" IS NULL;

-- Canonical current balances: one deterministic balance at each item's
-- compatibility/default location. InventoryItem.currentStock remains intact
-- as a transition projection; it is not deleted or recalculated here.
INSERT INTO "public"."InventoryStockBalance" (
  "id", "businessId", "itemId", "locationId",
  "quantityOnHand", "quantityReserved", "averageUnitCost",
  "version", "lastMovementAt", "createdAt", "updatedAt"
)
SELECT
  'b1bal_' || md5(i."businessId" || ':' || i."id" || ':' || i."locationId"),
  i."businessId",
  i."id",
  i."locationId",
  i."currentStock",
  COALESCE((
    SELECT SUM(r."quantity")
    FROM "public"."InventoryStockReservation" r
    WHERE r."businessId" = i."businessId"
      AND r."inventoryItemId" = i."id"
      AND r."status" = 'DRAFT'::"public"."InventoryReservationStatus"
  ), 0),
  i."costPrice",
  1,
  (
    SELECT MAX(m."createdAt")
    FROM "public"."InventoryStockMovement" m
    WHERE m."businessId" = i."businessId"
      AND m."itemId" = i."id"
  ),
  CURRENT_TIMESTAMP,
  CURRENT_TIMESTAMP
FROM "public"."InventoryItem" i
WHERE i."locationId" IS NOT NULL
ON CONFLICT ("businessId", "itemId", "locationId") DO NOTHING;

-- Preserve existing low-stock semantics as the initial per-location
-- reorder/minimum policy. No new max/par/reorder quantity is guessed.
INSERT INTO "public"."InventoryReorderPolicy" (
  "id", "businessId", "itemId", "locationId",
  "minimumQuantity", "maximumQuantity", "parQuantity",
  "reorderPoint", "reorderQuantity",
  "isActive", "createdAt", "updatedAt"
)
SELECT
  'b1rop_' || md5(i."businessId" || ':' || i."id" || ':' || i."locationId"),
  i."businessId",
  i."id",
  i."locationId",
  i."lowStockLimit",
  NULL,
  NULL,
  i."lowStockLimit",
  NULL,
  true,
  CURRENT_TIMESTAMP,
  CURRENT_TIMESTAMP
FROM "public"."InventoryItem" i
WHERE i."locationId" IS NOT NULL
ON CONFLICT ("businessId", "itemId", "locationId") DO NOTHING;

-- Seed stock-document sequences. These are new operational authorities and do
-- not renumber or reinterpret any legacy movement.
INSERT INTO "public"."InventoryDocumentSequence" (
  "id", "businessId", "documentType", "prefix",
  "currentValue", "createdAt", "updatedAt"
)
SELECT
  'b1seq_' || md5(b."id" || ':' || d."documentType"::text),
  b."id",
  d."documentType",
  d."prefix",
  0,
  CURRENT_TIMESTAMP,
  CURRENT_TIMESTAMP
FROM "public"."Business" b
CROSS JOIN (
  VALUES
    ('OPENING_STOCK'::"public"."InventoryStockDocumentType", 'OS'),
    ('RECEIPT'::"public"."InventoryStockDocumentType", 'RCV'),
    ('ISSUE'::"public"."InventoryStockDocumentType", 'ISS'),
    ('CONSUMPTION'::"public"."InventoryStockDocumentType", 'CON'),
    ('TRANSFER'::"public"."InventoryStockDocumentType", 'TRF'),
    ('RETURN_TO_SUPPLIER'::"public"."InventoryStockDocumentType", 'RTS'),
    ('WASTAGE'::"public"."InventoryStockDocumentType", 'WST'),
    ('ADJUSTMENT'::"public"."InventoryStockDocumentType", 'ADJ'),
    ('STOCK_COUNT_VARIANCE'::"public"."InventoryStockDocumentType", 'SCV'),
    ('REVERSAL'::"public"."InventoryStockDocumentType", 'REV')
) AS d("documentType", "prefix")
ON CONFLICT ("businessId", "documentType") DO NOTHING;

-- Auditable evidence for each canonical balance created from legacy current
-- state. This is additive evidence, not a historical rewrite.
INSERT INTO "public"."InventoryAuditEvent" (
  "id", "businessId", "locationId", "entityType", "entityId",
  "action", "reason", "before", "after", "metadata", "createdAt"
)
SELECT
  'b1audit_bal_' || md5(bal."id"),
  bal."businessId",
  bal."locationId",
  'InventoryStockBalance',
  bal."id",
  'B1_BALANCE_BACKFILL',
  'Canonical item/location balance initialized from the current legacy InventoryItem stock projection.',
  NULL,
  jsonb_build_object(
    'itemId', bal."itemId",
    'locationId', bal."locationId",
    'quantityOnHand', bal."quantityOnHand",
    'quantityReserved', bal."quantityReserved",
    'averageUnitCost', bal."averageUnitCost"
  ),
  jsonb_build_object(
    'migration', 'B1A',
    'legacyAuthority', 'InventoryItem.currentStock',
    'historicalMovementRowsRewritten', false
  ),
  CURRENT_TIMESTAMP
FROM "public"."InventoryStockBalance" bal
WHERE NOT EXISTS (
  SELECT 1
  FROM "public"."InventoryAuditEvent" ae
  WHERE ae."id" = 'b1audit_bal_' || md5(bal."id")
);

COMMIT;
