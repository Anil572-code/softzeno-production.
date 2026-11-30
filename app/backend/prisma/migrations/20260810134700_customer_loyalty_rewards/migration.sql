CREATE TYPE "LoyaltyAccountStatus" AS ENUM ('ACTIVE', 'MERGED');
CREATE TYPE "LoyaltyTransactionType" AS ENUM ('EARN', 'REDEEM', 'REVERSAL', 'ADJUSTMENT', 'MERGE_IN', 'MERGE_OUT');
CREATE TYPE "LoyaltySourceType" AS ENUM ('TAX_INVOICE', 'REDEMPTION', 'MANUAL', 'CUSTOMER_MERGE');
CREATE TYPE "LoyaltyRedemptionStatus" AS ENUM ('RESERVED', 'COMMITTED', 'CANCELLED');

CREATE TABLE "CustomerLoyaltyProgram" (
    "id" TEXT NOT NULL,
    "businessId" TEXT NOT NULL,
    "name" TEXT NOT NULL DEFAULT 'SoftZeno Rewards',
    "isActive" BOOLEAN NOT NULL DEFAULT false,
    "currencyAmountPerPoint" DECIMAL(65,30) NOT NULL DEFAULT 100,
    "redemptionValuePerPoint" DECIMAL(65,30) NOT NULL DEFAULT 1,
    "minimumRedeemPoints" INTEGER NOT NULL DEFAULT 1,
    "maximumRedeemPercent" DECIMAL(65,30) NOT NULL DEFAULT 100,
    "createdByUserId" TEXT,
    "updatedByUserId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "CustomerLoyaltyProgram_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "CustomerLoyaltyAccount" (
    "id" TEXT NOT NULL,
    "businessId" TEXT NOT NULL,
    "customerId" TEXT NOT NULL,
    "status" "LoyaltyAccountStatus" NOT NULL DEFAULT 'ACTIVE',
    "pointsBalance" INTEGER NOT NULL DEFAULT 0,
    "reservedPoints" INTEGER NOT NULL DEFAULT 0,
    "lifetimeEarned" INTEGER NOT NULL DEFAULT 0,
    "lifetimeRedeemed" INTEGER NOT NULL DEFAULT 0,
    "lifetimeReversed" INTEGER NOT NULL DEFAULT 0,
    "manualAdjustmentNet" INTEGER NOT NULL DEFAULT 0,
    "mergedIntoAccountId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "CustomerLoyaltyAccount_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "CustomerLoyaltyTransaction" (
    "id" TEXT NOT NULL,
    "businessId" TEXT NOT NULL,
    "customerId" TEXT NOT NULL,
    "accountId" TEXT NOT NULL,
    "taxInvoiceId" TEXT,
    "type" "LoyaltyTransactionType" NOT NULL,
    "pointsDelta" INTEGER NOT NULL,
    "balanceAfter" INTEGER NOT NULL,
    "reservedAfter" INTEGER NOT NULL,
    "sourceType" "LoyaltySourceType" NOT NULL,
    "sourceId" TEXT,
    "referenceKey" TEXT NOT NULL,
    "moneyAmount" DECIMAL(65,30),
    "pointValueAmount" DECIMAL(65,30),
    "reversesTransactionId" TEXT,
    "actorUserId" TEXT,
    "reason" TEXT,
    "metadata" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "CustomerLoyaltyTransaction_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "CustomerLoyaltyRedemption" (
    "id" TEXT NOT NULL,
    "businessId" TEXT NOT NULL,
    "customerId" TEXT NOT NULL,
    "accountId" TEXT NOT NULL,
    "orderId" TEXT NOT NULL,
    "taxInvoiceId" TEXT,
    "status" "LoyaltyRedemptionStatus" NOT NULL DEFAULT 'RESERVED',
    "points" INTEGER NOT NULL,
    "monetaryValue" DECIMAL(65,30) NOT NULL,
    "pointValueSnapshot" DECIMAL(65,30) NOT NULL,
    "reason" TEXT,
    "createdByUserId" TEXT,
    "committedByUserId" TEXT,
    "cancelledByUserId" TEXT,
    "reservedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "committedAt" TIMESTAMP(3),
    "cancelledAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "CustomerLoyaltyRedemption_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "LoyaltyAuditEvent" (
    "id" TEXT NOT NULL,
    "businessId" TEXT NOT NULL,
    "customerId" TEXT,
    "accountId" TEXT,
    "redemptionId" TEXT,
    "actorUserId" TEXT,
    "action" TEXT NOT NULL,
    "reason" TEXT,
    "beforeState" JSONB,
    "afterState" JSONB,
    "metadata" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "LoyaltyAuditEvent_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "CustomerLoyaltyProgram_businessId_key"
ON "CustomerLoyaltyProgram"("businessId");

CREATE INDEX "CustomerLoyaltyProgram_isActive_idx"
ON "CustomerLoyaltyProgram"("isActive");

CREATE UNIQUE INDEX "CustomerLoyaltyAccount_customerId_key"
ON "CustomerLoyaltyAccount"("customerId");

CREATE INDEX "CustomerLoyaltyAccount_businessId_status_idx"
ON "CustomerLoyaltyAccount"("businessId", "status");

CREATE INDEX "CustomerLoyaltyAccount_mergedIntoAccountId_idx"
ON "CustomerLoyaltyAccount"("mergedIntoAccountId");

CREATE UNIQUE INDEX "CustomerLoyaltyTransaction_businessId_referenceKey_key"
ON "CustomerLoyaltyTransaction"("businessId", "referenceKey");

CREATE INDEX "CustomerLoyaltyTransaction_businessId_customerId_createdAt_idx"
ON "CustomerLoyaltyTransaction"("businessId", "customerId", "createdAt");

CREATE INDEX "CustomerLoyaltyTransaction_accountId_createdAt_idx"
ON "CustomerLoyaltyTransaction"("accountId", "createdAt");

CREATE INDEX "CustomerLoyaltyTransaction_taxInvoiceId_idx"
ON "CustomerLoyaltyTransaction"("taxInvoiceId");

CREATE INDEX "CustomerLoyaltyTransaction_type_idx"
ON "CustomerLoyaltyTransaction"("type");

CREATE INDEX "CustomerLoyaltyTransaction_sourceType_sourceId_idx"
ON "CustomerLoyaltyTransaction"("sourceType", "sourceId");

CREATE INDEX "CustomerLoyaltyTransaction_reversesTransactionId_idx"
ON "CustomerLoyaltyTransaction"("reversesTransactionId");

CREATE UNIQUE INDEX "CustomerLoyaltyRedemption_taxInvoiceId_key"
ON "CustomerLoyaltyRedemption"("taxInvoiceId");

CREATE INDEX "CustomerLoyaltyRedemption_businessId_customerId_status_idx"
ON "CustomerLoyaltyRedemption"("businessId", "customerId", "status");

CREATE INDEX "CustomerLoyaltyRedemption_accountId_status_idx"
ON "CustomerLoyaltyRedemption"("accountId", "status");

CREATE INDEX "CustomerLoyaltyRedemption_orderId_status_idx"
ON "CustomerLoyaltyRedemption"("orderId", "status");

CREATE INDEX "CustomerLoyaltyRedemption_reservedAt_idx"
ON "CustomerLoyaltyRedemption"("reservedAt");

CREATE INDEX "LoyaltyAuditEvent_businessId_createdAt_idx"
ON "LoyaltyAuditEvent"("businessId", "createdAt");

CREATE INDEX "LoyaltyAuditEvent_customerId_createdAt_idx"
ON "LoyaltyAuditEvent"("customerId", "createdAt");

CREATE INDEX "LoyaltyAuditEvent_accountId_createdAt_idx"
ON "LoyaltyAuditEvent"("accountId", "createdAt");

CREATE INDEX "LoyaltyAuditEvent_redemptionId_idx"
ON "LoyaltyAuditEvent"("redemptionId");

CREATE INDEX "LoyaltyAuditEvent_action_idx"
ON "LoyaltyAuditEvent"("action");

ALTER TABLE "CustomerLoyaltyProgram"
ADD CONSTRAINT "CustomerLoyaltyProgram_businessId_fkey"
FOREIGN KEY ("businessId") REFERENCES "Business"("id")
ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "CustomerLoyaltyAccount"
ADD CONSTRAINT "CustomerLoyaltyAccount_businessId_fkey"
FOREIGN KEY ("businessId") REFERENCES "Business"("id")
ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "CustomerLoyaltyAccount"
ADD CONSTRAINT "CustomerLoyaltyAccount_customerId_fkey"
FOREIGN KEY ("customerId") REFERENCES "Customer"("id")
ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "CustomerLoyaltyAccount"
ADD CONSTRAINT "CustomerLoyaltyAccount_mergedIntoAccountId_fkey"
FOREIGN KEY ("mergedIntoAccountId") REFERENCES "CustomerLoyaltyAccount"("id")
ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "CustomerLoyaltyTransaction"
ADD CONSTRAINT "CustomerLoyaltyTransaction_businessId_fkey"
FOREIGN KEY ("businessId") REFERENCES "Business"("id")
ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "CustomerLoyaltyTransaction"
ADD CONSTRAINT "CustomerLoyaltyTransaction_customerId_fkey"
FOREIGN KEY ("customerId") REFERENCES "Customer"("id")
ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "CustomerLoyaltyTransaction"
ADD CONSTRAINT "CustomerLoyaltyTransaction_accountId_fkey"
FOREIGN KEY ("accountId") REFERENCES "CustomerLoyaltyAccount"("id")
ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "CustomerLoyaltyTransaction"
ADD CONSTRAINT "CustomerLoyaltyTransaction_taxInvoiceId_fkey"
FOREIGN KEY ("taxInvoiceId") REFERENCES "TaxInvoice"("id")
ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "CustomerLoyaltyTransaction"
ADD CONSTRAINT "CustomerLoyaltyTransaction_reversesTransactionId_fkey"
FOREIGN KEY ("reversesTransactionId") REFERENCES "CustomerLoyaltyTransaction"("id")
ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "CustomerLoyaltyRedemption"
ADD CONSTRAINT "CustomerLoyaltyRedemption_businessId_fkey"
FOREIGN KEY ("businessId") REFERENCES "Business"("id")
ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "CustomerLoyaltyRedemption"
ADD CONSTRAINT "CustomerLoyaltyRedemption_customerId_fkey"
FOREIGN KEY ("customerId") REFERENCES "Customer"("id")
ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "CustomerLoyaltyRedemption"
ADD CONSTRAINT "CustomerLoyaltyRedemption_accountId_fkey"
FOREIGN KEY ("accountId") REFERENCES "CustomerLoyaltyAccount"("id")
ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "CustomerLoyaltyRedemption"
ADD CONSTRAINT "CustomerLoyaltyRedemption_orderId_fkey"
FOREIGN KEY ("orderId") REFERENCES "Order"("id")
ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "CustomerLoyaltyRedemption"
ADD CONSTRAINT "CustomerLoyaltyRedemption_taxInvoiceId_fkey"
FOREIGN KEY ("taxInvoiceId") REFERENCES "TaxInvoice"("id")
ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "LoyaltyAuditEvent"
ADD CONSTRAINT "LoyaltyAuditEvent_businessId_fkey"
FOREIGN KEY ("businessId") REFERENCES "Business"("id")
ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "LoyaltyAuditEvent"
ADD CONSTRAINT "LoyaltyAuditEvent_customerId_fkey"
FOREIGN KEY ("customerId") REFERENCES "Customer"("id")
ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "LoyaltyAuditEvent"
ADD CONSTRAINT "LoyaltyAuditEvent_accountId_fkey"
FOREIGN KEY ("accountId") REFERENCES "CustomerLoyaltyAccount"("id")
ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "LoyaltyAuditEvent"
ADD CONSTRAINT "LoyaltyAuditEvent_redemptionId_fkey"
FOREIGN KEY ("redemptionId") REFERENCES "CustomerLoyaltyRedemption"("id")
ON DELETE SET NULL ON UPDATE CASCADE;
