BEGIN;

CREATE TYPE "RewardProgrammeStatus" AS ENUM ('DRAFT', 'SCHEDULED', 'ACTIVE', 'PAUSED', 'ENDED', 'ARCHIVED');
CREATE TYPE "RewardTriggerType" AS ENUM ('SPEND', 'VISIT', 'QUANTITY', 'ITEM_PURCHASE', 'CATEGORY_PURCHASE', 'DEPARTMENT_PURCHASE', 'CUSTOMER_EVENT', 'CUSTOM');
CREATE TYPE "RewardBenefitType" AS ENUM ('POINTS', 'BONUS_POINTS', 'FREE_ITEM', 'FREE_CATEGORY_ITEM', 'PERCENT_DISCOUNT', 'FIXED_DISCOUNT', 'VOUCHER', 'TIER_UPGRADE', 'CUSTOM');
CREATE TYPE "RewardProgressScope" AS ENUM ('SHARED_ELIGIBLE_OUTLETS', 'PER_OUTLET');
CREATE TYPE "RewardProgressStatus" AS ENUM ('ACTIVE', 'COMPLETED', 'RESET', 'EXPIRED');
CREATE TYPE "RewardEntitlementStatus" AS ENUM ('AVAILABLE', 'RESERVED', 'REDEEMED', 'EXPIRED', 'CANCELLED', 'REVERSED');
CREATE TYPE "RewardEventType" AS ENUM ('SETTLED_INVOICE', 'INVOICE_REVERSAL', 'CUSTOMER_EVENT', 'MANUAL');

CREATE TABLE "CustomerRewardProgramme" (
  "id" TEXT NOT NULL,
  "businessId" TEXT NOT NULL,
  "code" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "description" TEXT,
  "customerMessage" TEXT,
  "status" "RewardProgrammeStatus" NOT NULL DEFAULT 'DRAFT',
  "priority" INTEGER NOT NULL DEFAULT 100,
  "currentVersionNumber" INTEGER NOT NULL DEFAULT 1,
  "startsAt" TIMESTAMP(3),
  "endsAt" TIMESTAMP(3),
  "archivedAt" TIMESTAMP(3),
  "archivedByUserId" TEXT,
  "archiveReason" TEXT,
  "createdByUserId" TEXT,
  "updatedByUserId" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "CustomerRewardProgramme_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "CustomerRewardProgrammeVersion" (
  "id" TEXT NOT NULL,
  "businessId" TEXT NOT NULL,
  "programmeId" TEXT NOT NULL,
  "versionNumber" INTEGER NOT NULL,
  "triggerType" "RewardTriggerType" NOT NULL,
  "benefitType" "RewardBenefitType" NOT NULL,
  "progressScope" "RewardProgressScope" NOT NULL DEFAULT 'SHARED_ELIGIBLE_OUTLETS',
  "triggerConfig" JSONB NOT NULL,
  "eligibilityConfig" JSONB NOT NULL,
  "rewardConfig" JSONB NOT NULL,
  "timingConfig" JSONB NOT NULL,
  "limitsConfig" JSONB NOT NULL,
  "stackingConfig" JSONB NOT NULL,
  "approvalConfig" JSONB NOT NULL,
  "scopeConfig" JSONB NOT NULL,
  "definitionFingerprint" TEXT NOT NULL,
  "isPublished" BOOLEAN NOT NULL DEFAULT false,
  "publishedAt" TIMESTAMP(3),
  "publishedByUserId" TEXT,
  "createdByUserId" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "CustomerRewardProgrammeVersion_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "CustomerRewardProgress" (
  "id" TEXT NOT NULL,
  "businessId" TEXT NOT NULL,
  "customerId" TEXT NOT NULL,
  "programmeId" TEXT NOT NULL,
  "versionId" TEXT NOT NULL,
  "scopeKey" TEXT NOT NULL DEFAULT 'BUSINESS',
  "outletId" TEXT,
  "cycleKey" TEXT NOT NULL DEFAULT 'LIFETIME',
  "status" "RewardProgressStatus" NOT NULL DEFAULT 'ACTIVE',
  "progressValue" DECIMAL(65,30) NOT NULL DEFAULT 0,
  "goalValue" DECIMAL(65,30) NOT NULL,
  "lastEventAt" TIMESTAMP(3),
  "completedAt" TIMESTAMP(3),
  "metadata" JSONB,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "CustomerRewardProgress_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "CustomerRewardEvent" (
  "id" TEXT NOT NULL,
  "businessId" TEXT NOT NULL,
  "customerId" TEXT,
  "programmeId" TEXT,
  "eventType" "RewardEventType" NOT NULL,
  "referenceKey" TEXT NOT NULL,
  "taxInvoiceId" TEXT,
  "outletId" TEXT,
  "reversesEventId" TEXT,
  "payload" JSONB NOT NULL,
  "occurredAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "processedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "CustomerRewardEvent_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "CustomerRewardEntitlement" (
  "id" TEXT NOT NULL,
  "businessId" TEXT NOT NULL,
  "customerId" TEXT NOT NULL,
  "programmeId" TEXT NOT NULL,
  "versionId" TEXT NOT NULL,
  "sourceEventId" TEXT,
  "entitlementCode" TEXT NOT NULL,
  "status" "RewardEntitlementStatus" NOT NULL DEFAULT 'AVAILABLE',
  "benefitType" "RewardBenefitType" NOT NULL,
  "quantity" DECIMAL(65,30) NOT NULL DEFAULT 1,
  "monetaryValue" DECIMAL(65,30),
  "percentageValue" DECIMAL(65,30),
  "pointsValue" INTEGER,
  "targetConfig" JSONB,
  "metadata" JSONB,
  "sourceReferenceKey" TEXT,
  "reservedOrderId" TEXT,
  "redeemedTaxInvoiceId" TEXT,
  "expiresAt" TIMESTAMP(3),
  "reservedAt" TIMESTAMP(3),
  "redeemedAt" TIMESTAMP(3),
  "cancelledAt" TIMESTAMP(3),
  "reversedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "CustomerRewardEntitlement_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "CustomerRewardAuditEvent" (
  "id" TEXT NOT NULL,
  "businessId" TEXT NOT NULL,
  "programmeId" TEXT,
  "versionId" TEXT,
  "customerId" TEXT,
  "entitlementId" TEXT,
  "actorUserId" TEXT,
  "action" TEXT NOT NULL,
  "reason" TEXT,
  "beforeState" JSONB,
  "afterState" JSONB,
  "metadata" JSONB,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "CustomerRewardAuditEvent_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "CustomerRewardProgramme_businessId_code_key" ON "CustomerRewardProgramme"("businessId", "code");
CREATE INDEX "CustomerRewardProgramme_businessId_status_priority_idx" ON "CustomerRewardProgramme"("businessId", "status", "priority");
CREATE INDEX "CustomerRewardProgramme_startsAt_idx" ON "CustomerRewardProgramme"("startsAt");
CREATE INDEX "CustomerRewardProgramme_endsAt_idx" ON "CustomerRewardProgramme"("endsAt");

CREATE UNIQUE INDEX "CustomerRewardProgrammeVersion_programmeId_versionNumber_key" ON "CustomerRewardProgrammeVersion"("programmeId", "versionNumber");
CREATE INDEX "CustomerRewardProgrammeVersion_businessId_isPublished_idx" ON "CustomerRewardProgrammeVersion"("businessId", "isPublished");
CREATE INDEX "CustomerRewardProgrammeVersion_businessId_triggerType_idx" ON "CustomerRewardProgrammeVersion"("businessId", "triggerType");
CREATE INDEX "CustomerRewardProgrammeVersion_businessId_benefitType_idx" ON "CustomerRewardProgrammeVersion"("businessId", "benefitType");

CREATE UNIQUE INDEX "CustomerRewardProgress_businessId_customerId_versionId_scopeKey_cycleKey_key" ON "CustomerRewardProgress"("businessId", "customerId", "versionId", "scopeKey", "cycleKey");
CREATE INDEX "CustomerRewardProgress_businessId_programmeId_status_idx" ON "CustomerRewardProgress"("businessId", "programmeId", "status");
CREATE INDEX "CustomerRewardProgress_customerId_status_idx" ON "CustomerRewardProgress"("customerId", "status");
CREATE INDEX "CustomerRewardProgress_outletId_idx" ON "CustomerRewardProgress"("outletId");

CREATE UNIQUE INDEX "CustomerRewardEvent_businessId_referenceKey_key" ON "CustomerRewardEvent"("businessId", "referenceKey");
CREATE INDEX "CustomerRewardEvent_businessId_eventType_occurredAt_idx" ON "CustomerRewardEvent"("businessId", "eventType", "occurredAt");
CREATE INDEX "CustomerRewardEvent_customerId_occurredAt_idx" ON "CustomerRewardEvent"("customerId", "occurredAt");
CREATE INDEX "CustomerRewardEvent_taxInvoiceId_idx" ON "CustomerRewardEvent"("taxInvoiceId");
CREATE INDEX "CustomerRewardEvent_outletId_idx" ON "CustomerRewardEvent"("outletId");
CREATE INDEX "CustomerRewardEvent_reversesEventId_idx" ON "CustomerRewardEvent"("reversesEventId");

CREATE UNIQUE INDEX "CustomerRewardEntitlement_businessId_entitlementCode_key" ON "CustomerRewardEntitlement"("businessId", "entitlementCode");
CREATE INDEX "CustomerRewardEntitlement_businessId_customerId_status_idx" ON "CustomerRewardEntitlement"("businessId", "customerId", "status");
CREATE INDEX "CustomerRewardEntitlement_programmeId_status_idx" ON "CustomerRewardEntitlement"("programmeId", "status");
CREATE INDEX "CustomerRewardEntitlement_versionId_idx" ON "CustomerRewardEntitlement"("versionId");
CREATE INDEX "CustomerRewardEntitlement_expiresAt_idx" ON "CustomerRewardEntitlement"("expiresAt");
CREATE INDEX "CustomerRewardEntitlement_reservedOrderId_idx" ON "CustomerRewardEntitlement"("reservedOrderId");
CREATE INDEX "CustomerRewardEntitlement_redeemedTaxInvoiceId_idx" ON "CustomerRewardEntitlement"("redeemedTaxInvoiceId");
CREATE INDEX "CustomerRewardEntitlement_sourceEventId_idx" ON "CustomerRewardEntitlement"("sourceEventId");

CREATE INDEX "CustomerRewardAuditEvent_businessId_createdAt_idx" ON "CustomerRewardAuditEvent"("businessId", "createdAt");
CREATE INDEX "CustomerRewardAuditEvent_programmeId_createdAt_idx" ON "CustomerRewardAuditEvent"("programmeId", "createdAt");
CREATE INDEX "CustomerRewardAuditEvent_customerId_createdAt_idx" ON "CustomerRewardAuditEvent"("customerId", "createdAt");
CREATE INDEX "CustomerRewardAuditEvent_entitlementId_createdAt_idx" ON "CustomerRewardAuditEvent"("entitlementId", "createdAt");
CREATE INDEX "CustomerRewardAuditEvent_action_idx" ON "CustomerRewardAuditEvent"("action");

ALTER TABLE "CustomerRewardProgramme"
  ADD CONSTRAINT "CustomerRewardProgramme_businessId_fkey"
  FOREIGN KEY ("businessId") REFERENCES "Business"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "CustomerRewardProgrammeVersion"
  ADD CONSTRAINT "CustomerRewardProgrammeVersion_businessId_fkey"
  FOREIGN KEY ("businessId") REFERENCES "Business"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "CustomerRewardProgrammeVersion"
  ADD CONSTRAINT "CustomerRewardProgrammeVersion_programmeId_fkey"
  FOREIGN KEY ("programmeId") REFERENCES "CustomerRewardProgramme"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "CustomerRewardProgress"
  ADD CONSTRAINT "CustomerRewardProgress_businessId_fkey"
  FOREIGN KEY ("businessId") REFERENCES "Business"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "CustomerRewardProgress"
  ADD CONSTRAINT "CustomerRewardProgress_customerId_fkey"
  FOREIGN KEY ("customerId") REFERENCES "Customer"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "CustomerRewardProgress"
  ADD CONSTRAINT "CustomerRewardProgress_programmeId_fkey"
  FOREIGN KEY ("programmeId") REFERENCES "CustomerRewardProgramme"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "CustomerRewardProgress"
  ADD CONSTRAINT "CustomerRewardProgress_versionId_fkey"
  FOREIGN KEY ("versionId") REFERENCES "CustomerRewardProgrammeVersion"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "CustomerRewardEvent"
  ADD CONSTRAINT "CustomerRewardEvent_businessId_fkey"
  FOREIGN KEY ("businessId") REFERENCES "Business"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "CustomerRewardEvent"
  ADD CONSTRAINT "CustomerRewardEvent_customerId_fkey"
  FOREIGN KEY ("customerId") REFERENCES "Customer"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "CustomerRewardEvent"
  ADD CONSTRAINT "CustomerRewardEvent_programmeId_fkey"
  FOREIGN KEY ("programmeId") REFERENCES "CustomerRewardProgramme"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "CustomerRewardEntitlement"
  ADD CONSTRAINT "CustomerRewardEntitlement_businessId_fkey"
  FOREIGN KEY ("businessId") REFERENCES "Business"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "CustomerRewardEntitlement"
  ADD CONSTRAINT "CustomerRewardEntitlement_customerId_fkey"
  FOREIGN KEY ("customerId") REFERENCES "Customer"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "CustomerRewardEntitlement"
  ADD CONSTRAINT "CustomerRewardEntitlement_programmeId_fkey"
  FOREIGN KEY ("programmeId") REFERENCES "CustomerRewardProgramme"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "CustomerRewardEntitlement"
  ADD CONSTRAINT "CustomerRewardEntitlement_versionId_fkey"
  FOREIGN KEY ("versionId") REFERENCES "CustomerRewardProgrammeVersion"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "CustomerRewardEntitlement"
  ADD CONSTRAINT "CustomerRewardEntitlement_sourceEventId_fkey"
  FOREIGN KEY ("sourceEventId") REFERENCES "CustomerRewardEvent"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "CustomerRewardAuditEvent"
  ADD CONSTRAINT "CustomerRewardAuditEvent_businessId_fkey"
  FOREIGN KEY ("businessId") REFERENCES "Business"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "CustomerRewardAuditEvent"
  ADD CONSTRAINT "CustomerRewardAuditEvent_programmeId_fkey"
  FOREIGN KEY ("programmeId") REFERENCES "CustomerRewardProgramme"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "CustomerRewardAuditEvent"
  ADD CONSTRAINT "CustomerRewardAuditEvent_versionId_fkey"
  FOREIGN KEY ("versionId") REFERENCES "CustomerRewardProgrammeVersion"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "CustomerRewardAuditEvent"
  ADD CONSTRAINT "CustomerRewardAuditEvent_customerId_fkey"
  FOREIGN KEY ("customerId") REFERENCES "Customer"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "CustomerRewardAuditEvent"
  ADD CONSTRAINT "CustomerRewardAuditEvent_entitlementId_fkey"
  FOREIGN KEY ("entitlementId") REFERENCES "CustomerRewardEntitlement"("id") ON DELETE SET NULL ON UPDATE CASCADE;

COMMIT;
