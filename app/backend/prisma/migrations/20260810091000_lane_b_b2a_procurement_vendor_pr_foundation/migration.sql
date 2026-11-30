-- Softzeno Lane B B2A
-- Procurement & Vendor Management foundation.
-- Additive only: no existing table/column is dropped or rewritten.

CREATE TYPE "ProcurementVendorStatus" AS ENUM ('ACTIVE', 'INACTIVE', 'ON_HOLD');
CREATE TYPE "ProcurementRequestPriority" AS ENUM ('ROUTINE', 'URGENT', 'CRITICAL');
CREATE TYPE "ProcurementPurchaseRequestStatus" AS ENUM ('DRAFT', 'SUBMITTED', 'APPROVED', 'REJECTED', 'CANCELLED');
CREATE TYPE "ProcurementRequestLineType" AS ENUM ('INVENTORY_ITEM', 'NON_STOCK');

CREATE TABLE "ProcurementVendorProfile" (
  "id" TEXT NOT NULL,
  "businessId" TEXT NOT NULL,
  "supplierId" TEXT NOT NULL,
  "vendorCode" TEXT NOT NULL,
  "category" TEXT,
  "taxRegistrationNumber" TEXT,
  "contactPerson" TEXT,
  "paymentTermDays" INTEGER NOT NULL DEFAULT 0,
  "creditLimit" DECIMAL(18,2) NOT NULL DEFAULT 0,
  "leadTimeDays" INTEGER NOT NULL DEFAULT 0,
  "status" "ProcurementVendorStatus" NOT NULL DEFAULT 'ACTIVE',
  "approvedAt" TIMESTAMP(3),
  "approvedByUserId" TEXT,
  "version" INTEGER NOT NULL DEFAULT 1,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "ProcurementVendorProfile_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "ProcurementVendorProfile_businessId_fkey"
    FOREIGN KEY ("businessId") REFERENCES "Business"("id")
    ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "ProcurementVendorProfile_supplierId_fkey"
    FOREIGN KEY ("supplierId") REFERENCES "InventorySupplier"("id")
    ON DELETE RESTRICT ON UPDATE CASCADE
);

CREATE UNIQUE INDEX "ProcurementVendorProfile_supplierId_key"
  ON "ProcurementVendorProfile"("supplierId");
CREATE UNIQUE INDEX "ProcurementVendorProfile_businessId_vendorCode_key"
  ON "ProcurementVendorProfile"("businessId", "vendorCode");
CREATE INDEX "ProcurementVendorProfile_businessId_status_idx"
  ON "ProcurementVendorProfile"("businessId", "status");
CREATE INDEX "ProcurementVendorProfile_taxRegistrationNumber_idx"
  ON "ProcurementVendorProfile"("taxRegistrationNumber");

CREATE TABLE "ProcurementPurchaseRequest" (
  "id" TEXT NOT NULL,
  "businessId" TEXT NOT NULL,
  "requestNumber" TEXT NOT NULL,
  "outletId" TEXT,
  "requestedByUserId" TEXT NOT NULL,
  "requestedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "requiredByDate" TIMESTAMP(3),
  "priority" "ProcurementRequestPriority" NOT NULL DEFAULT 'ROUTINE',
  "status" "ProcurementPurchaseRequestStatus" NOT NULL DEFAULT 'DRAFT',
  "purpose" TEXT NOT NULL,
  "notes" TEXT,
  "currency" TEXT NOT NULL DEFAULT 'NPR',
  "estimatedTotal" DECIMAL(18,2) NOT NULL DEFAULT 0,
  "submittedAt" TIMESTAMP(3),
  "approvedAt" TIMESTAMP(3),
  "approvedByUserId" TEXT,
  "rejectedAt" TIMESTAMP(3),
  "rejectedByUserId" TEXT,
  "decisionReason" TEXT,
  "cancelledAt" TIMESTAMP(3),
  "cancelledByUserId" TEXT,
  "version" INTEGER NOT NULL DEFAULT 1,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "ProcurementPurchaseRequest_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "ProcurementPurchaseRequest_businessId_fkey"
    FOREIGN KEY ("businessId") REFERENCES "Business"("id")
    ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE UNIQUE INDEX "ProcurementPurchaseRequest_businessId_requestNumber_key"
  ON "ProcurementPurchaseRequest"("businessId", "requestNumber");
CREATE INDEX "ProcurementPurchaseRequest_businessId_status_requestedAt_idx"
  ON "ProcurementPurchaseRequest"("businessId", "status", "requestedAt");
CREATE INDEX "ProcurementPurchaseRequest_businessId_outletId_status_idx"
  ON "ProcurementPurchaseRequest"("businessId", "outletId", "status");
CREATE INDEX "ProcurementPurchaseRequest_requestedByUserId_idx"
  ON "ProcurementPurchaseRequest"("requestedByUserId");

CREATE TABLE "ProcurementPurchaseRequestLine" (
  "id" TEXT NOT NULL,
  "purchaseRequestId" TEXT NOT NULL,
  "lineType" "ProcurementRequestLineType" NOT NULL DEFAULT 'INVENTORY_ITEM',
  "inventoryItemId" TEXT,
  "preferredSupplierId" TEXT,
  "description" TEXT NOT NULL,
  "requestedQuantity" DECIMAL(18,6) NOT NULL,
  "unitLabel" TEXT,
  "estimatedUnitCost" DECIMAL(18,6),
  "estimatedLineTotal" DECIMAL(18,2) NOT NULL DEFAULT 0,
  "note" TEXT,
  "sortOrder" INTEGER NOT NULL DEFAULT 0,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "ProcurementPurchaseRequestLine_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "ProcurementPurchaseRequestLine_purchaseRequestId_fkey"
    FOREIGN KEY ("purchaseRequestId") REFERENCES "ProcurementPurchaseRequest"("id")
    ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "ProcurementPurchaseRequestLine_inventoryItemId_fkey"
    FOREIGN KEY ("inventoryItemId") REFERENCES "InventoryItem"("id")
    ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "ProcurementPurchaseRequestLine_preferredSupplierId_fkey"
    FOREIGN KEY ("preferredSupplierId") REFERENCES "InventorySupplier"("id")
    ON DELETE RESTRICT ON UPDATE CASCADE
);

CREATE INDEX "ProcurementPurchaseRequestLine_purchaseRequestId_sortOrder_idx"
  ON "ProcurementPurchaseRequestLine"("purchaseRequestId", "sortOrder");
CREATE INDEX "ProcurementPurchaseRequestLine_inventoryItemId_idx"
  ON "ProcurementPurchaseRequestLine"("inventoryItemId");
CREATE INDEX "ProcurementPurchaseRequestLine_preferredSupplierId_idx"
  ON "ProcurementPurchaseRequestLine"("preferredSupplierId");

CREATE TABLE "ProcurementDocumentSequence" (
  "id" TEXT NOT NULL,
  "businessId" TEXT NOT NULL,
  "documentType" TEXT NOT NULL,
  "scopeKey" TEXT NOT NULL,
  "nextNumber" INTEGER NOT NULL DEFAULT 1,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "ProcurementDocumentSequence_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "ProcurementDocumentSequence_businessId_fkey"
    FOREIGN KEY ("businessId") REFERENCES "Business"("id")
    ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE UNIQUE INDEX "ProcurementDocumentSequence_businessId_documentType_scopeKey_key"
  ON "ProcurementDocumentSequence"("businessId", "documentType", "scopeKey");
CREATE INDEX "ProcurementDocumentSequence_businessId_documentType_idx"
  ON "ProcurementDocumentSequence"("businessId", "documentType");

CREATE TABLE "ProcurementAuditEvent" (
  "id" TEXT NOT NULL,
  "businessId" TEXT NOT NULL,
  "entityType" TEXT NOT NULL,
  "entityId" TEXT NOT NULL,
  "action" TEXT NOT NULL,
  "actorUserId" TEXT,
  "previousState" JSONB,
  "nextState" JSONB,
  "reason" TEXT,
  "metadata" JSONB,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "ProcurementAuditEvent_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "ProcurementAuditEvent_businessId_fkey"
    FOREIGN KEY ("businessId") REFERENCES "Business"("id")
    ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE INDEX "ProcurementAuditEvent_businessId_entityType_entityId_createdAt_idx"
  ON "ProcurementAuditEvent"("businessId", "entityType", "entityId", "createdAt");
CREATE INDEX "ProcurementAuditEvent_businessId_action_createdAt_idx"
  ON "ProcurementAuditEvent"("businessId", "action", "createdAt");

-- Preserve every existing InventorySupplier identity as the canonical vendor identity.
-- Vendor codes are deterministic per business and do not alter supplier history.
WITH ranked AS (
  SELECT
    s."id",
    s."businessId",
    s."createdAt",
    ROW_NUMBER() OVER (
      PARTITION BY s."businessId"
      ORDER BY s."createdAt" ASC, s."id" ASC
    ) AS rn
  FROM "InventorySupplier" s
)
INSERT INTO "ProcurementVendorProfile"
  (
    "id", "businessId", "supplierId", "vendorCode", "category",
    "paymentTermDays", "creditLimit", "leadTimeDays", "status",
    "version", "createdAt", "updatedAt"
  )
SELECT
  'pv_' || md5(r."id"),
  r."businessId",
  r."id",
  'VEN-' || lpad(r.rn::text, 6, '0'),
  'Inventory Supplier',
  0,
  0,
  0,
  'ACTIVE'::"ProcurementVendorStatus",
  1,
  r."createdAt",
  CURRENT_TIMESTAMP
FROM ranked r;

INSERT INTO "ProcurementAuditEvent"
  (
    "id", "businessId", "entityType", "entityId", "action",
    "actorUserId", "previousState", "nextState", "reason",
    "metadata", "createdAt"
  )
SELECT
  'pa_' || md5(p."supplierId" || ':B2A_BACKFILL'),
  p."businessId",
  'VENDOR',
  p."id",
  'VENDOR_PROFILE_BACKFILLED',
  NULL,
  NULL,
  jsonb_build_object(
    'supplierId', p."supplierId",
    'vendorCode', p."vendorCode",
    'status', p."status"
  ),
  'Legacy supplier identity preserved during Procurement B2A foundation',
  jsonb_build_object(
    'source', 'InventorySupplier',
    'strategy', 'IDENTITY_PRESERVING_BACKFILL'
  ),
  CURRENT_TIMESTAMP
FROM "ProcurementVendorProfile" p;

INSERT INTO "ProcurementDocumentSequence"
  (
    "id", "businessId", "documentType", "scopeKey",
    "nextNumber", "createdAt", "updatedAt"
  )
SELECT
  'pseq_' || md5(s."businessId" || ':VENDOR:GLOBAL'),
  s."businessId",
  'VENDOR',
  'GLOBAL',
  COUNT(*)::int + 1,
  CURRENT_TIMESTAMP,
  CURRENT_TIMESTAMP
FROM "InventorySupplier" s
GROUP BY s."businessId";
