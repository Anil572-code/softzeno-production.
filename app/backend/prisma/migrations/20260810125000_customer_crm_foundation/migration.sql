CREATE TYPE "CustomerStatus" AS ENUM ('ACTIVE', 'ARCHIVED', 'MERGED');

CREATE TABLE "Customer" (
    "id" TEXT NOT NULL,
    "businessId" TEXT NOT NULL,
    "customerNumber" INTEGER NOT NULL,
    "displayName" TEXT NOT NULL,
    "normalizedName" TEXT NOT NULL,
    "phone" TEXT,
    "normalizedPhone" TEXT,
    "email" TEXT,
    "normalizedEmail" TEXT,
    "panOrVat" TEXT,
    "address" TEXT,
    "dateOfBirth" TIMESTAMP(3),
    "anniversary" TIMESTAMP(3),
    "preferences" JSONB,
    "tags" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "notes" TEXT,
    "marketingConsent" BOOLEAN NOT NULL DEFAULT false,
    "marketingConsentAt" TIMESTAMP(3),
    "status" "CustomerStatus" NOT NULL DEFAULT 'ACTIVE',
    "mergedIntoCustomerId" TEXT,
    "archivedAt" TIMESTAMP(3),
    "archivedByUserId" TEXT,
    "archiveReason" TEXT,
    "createdByUserId" TEXT,
    "updatedByUserId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Customer_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "CustomerAuditEvent" (
    "id" TEXT NOT NULL,
    "businessId" TEXT NOT NULL,
    "customerId" TEXT NOT NULL,
    "actorUserId" TEXT,
    "action" TEXT NOT NULL,
    "reason" TEXT,
    "beforeState" JSONB,
    "afterState" JSONB,
    "metadata" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CustomerAuditEvent_pkey" PRIMARY KEY ("id")
);

ALTER TABLE "Order" ADD COLUMN "customerId" TEXT;
ALTER TABLE "TableReservation" ADD COLUMN "customerId" TEXT;

CREATE UNIQUE INDEX "Customer_businessId_customerNumber_key"
ON "Customer"("businessId", "customerNumber");

CREATE UNIQUE INDEX "Customer_businessId_normalizedPhone_key"
ON "Customer"("businessId", "normalizedPhone");

CREATE UNIQUE INDEX "Customer_businessId_normalizedEmail_key"
ON "Customer"("businessId", "normalizedEmail");

CREATE INDEX "Customer_businessId_status_idx"
ON "Customer"("businessId", "status");

CREATE INDEX "Customer_businessId_displayName_idx"
ON "Customer"("businessId", "displayName");

CREATE INDEX "Customer_businessId_normalizedName_idx"
ON "Customer"("businessId", "normalizedName");

CREATE INDEX "Customer_mergedIntoCustomerId_idx"
ON "Customer"("mergedIntoCustomerId");

CREATE INDEX "Customer_createdAt_idx"
ON "Customer"("createdAt");

CREATE INDEX "CustomerAuditEvent_businessId_createdAt_idx"
ON "CustomerAuditEvent"("businessId", "createdAt");

CREATE INDEX "CustomerAuditEvent_customerId_createdAt_idx"
ON "CustomerAuditEvent"("customerId", "createdAt");

CREATE INDEX "CustomerAuditEvent_action_idx"
ON "CustomerAuditEvent"("action");

CREATE INDEX "Order_customerId_idx"
ON "Order"("customerId");

CREATE INDEX "TableReservation_customerId_idx"
ON "TableReservation"("customerId");

ALTER TABLE "Customer"
ADD CONSTRAINT "Customer_businessId_fkey"
FOREIGN KEY ("businessId")
REFERENCES "Business"("id")
ON DELETE RESTRICT
ON UPDATE CASCADE;

ALTER TABLE "Customer"
ADD CONSTRAINT "Customer_mergedIntoCustomerId_fkey"
FOREIGN KEY ("mergedIntoCustomerId")
REFERENCES "Customer"("id")
ON DELETE SET NULL
ON UPDATE CASCADE;

ALTER TABLE "CustomerAuditEvent"
ADD CONSTRAINT "CustomerAuditEvent_businessId_fkey"
FOREIGN KEY ("businessId")
REFERENCES "Business"("id")
ON DELETE RESTRICT
ON UPDATE CASCADE;

ALTER TABLE "CustomerAuditEvent"
ADD CONSTRAINT "CustomerAuditEvent_customerId_fkey"
FOREIGN KEY ("customerId")
REFERENCES "Customer"("id")
ON DELETE CASCADE
ON UPDATE CASCADE;

ALTER TABLE "Order"
ADD CONSTRAINT "Order_customerId_fkey"
FOREIGN KEY ("customerId")
REFERENCES "Customer"("id")
ON DELETE SET NULL
ON UPDATE CASCADE;

ALTER TABLE "TableReservation"
ADD CONSTRAINT "TableReservation_customerId_fkey"
FOREIGN KEY ("customerId")
REFERENCES "Customer"("id")
ON DELETE SET NULL
ON UPDATE CASCADE;
