-- SoftZeno Lane A Customer CRM Completion Sprint B
-- Governed Marketing authority + Customer Analytics support.
-- Additive only. No Billing/Fiscal/IRD/Finance authority changes.

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_type WHERE typname = 'CustomerMarketingCampaignStatus'
  ) THEN
    CREATE TYPE "CustomerMarketingCampaignStatus" AS ENUM (
      'DRAFT',
      'SCHEDULED',
      'ACTIVE',
      'PAUSED',
      'ENDED',
      'ARCHIVED'
    );
  END IF;
END
$$;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_type WHERE typname = 'CustomerMarketingOfferStatus'
  ) THEN
    CREATE TYPE "CustomerMarketingOfferStatus" AS ENUM (
      'DRAFT',
      'SCHEDULED',
      'ACTIVE',
      'PAUSED',
      'ENDED',
      'ARCHIVED'
    );
  END IF;
END
$$;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_type WHERE typname = 'CustomerMarketingOfferMode'
  ) THEN
    CREATE TYPE "CustomerMarketingOfferMode" AS ENUM (
      'COUPON',
      'AUTOMATIC'
    );
  END IF;
END
$$;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_type WHERE typname = 'CustomerMarketingOfferKind'
  ) THEN
    CREATE TYPE "CustomerMarketingOfferKind" AS ENUM (
      'PERCENT_DISCOUNT',
      'FIXED_DISCOUNT',
      'FREE_ITEM',
      'FREE_CATEGORY_ITEM',
      'VOUCHER'
    );
  END IF;
END
$$;

CREATE TABLE IF NOT EXISTS "CustomerMarketingCampaign" (
  "id" TEXT NOT NULL,
  "businessId" TEXT NOT NULL,
  "code" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "description" TEXT,
  "objective" TEXT,
  "status" "CustomerMarketingCampaignStatus" NOT NULL DEFAULT 'DRAFT',
  "segmentId" TEXT,
  "outletIds" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  "consentRequired" BOOLEAN NOT NULL DEFAULT true,
  "startsAt" TIMESTAMP(3),
  "endsAt" TIMESTAMP(3),
  "daysOfWeek" INTEGER[] NOT NULL DEFAULT ARRAY[]::INTEGER[],
  "startTime" TEXT,
  "endTime" TEXT,
  "blackoutDates" TIMESTAMP(3)[] NOT NULL DEFAULT ARRAY[]::TIMESTAMP(3)[],
  "offerId" TEXT,
  "rewardProgrammeId" TEXT,
  "audienceSnapshotCount" INTEGER,
  "activatedAt" TIMESTAMP(3),
  "pausedAt" TIMESTAMP(3),
  "endedAt" TIMESTAMP(3),
  "archivedAt" TIMESTAMP(3),
  "archiveReason" TEXT,
  "createdByUserId" TEXT,
  "updatedByUserId" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "CustomerMarketingCampaign_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "CustomerMarketingCampaign_businessId_code_key"
ON "CustomerMarketingCampaign"("businessId", "code");

CREATE INDEX IF NOT EXISTS "CustomerMarketingCampaign_businessId_status_updatedAt_idx"
ON "CustomerMarketingCampaign"("businessId", "status", "updatedAt");

CREATE INDEX IF NOT EXISTS "CustomerMarketingCampaign_businessId_segmentId_idx"
ON "CustomerMarketingCampaign"("businessId", "segmentId");

CREATE INDEX IF NOT EXISTS "CustomerMarketingCampaign_businessId_startsAt_endsAt_idx"
ON "CustomerMarketingCampaign"("businessId", "startsAt", "endsAt");

CREATE TABLE IF NOT EXISTS "CustomerMarketingOffer" (
  "id" TEXT NOT NULL,
  "businessId" TEXT NOT NULL,
  "code" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "description" TEXT,
  "mode" "CustomerMarketingOfferMode" NOT NULL,
  "kind" "CustomerMarketingOfferKind" NOT NULL,
  "status" "CustomerMarketingOfferStatus" NOT NULL DEFAULT 'DRAFT',
  "couponCode" TEXT,
  "discountPercent" DECIMAL(65,30),
  "discountAmount" DECIMAL(65,30),
  "minimumSpend" DECIMAL(65,30) NOT NULL DEFAULT 0,
  "targetConfig" JSONB,
  "segmentId" TEXT,
  "outletIds" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  "startsAt" TIMESTAMP(3),
  "endsAt" TIMESTAMP(3),
  "maxTotalUses" INTEGER,
  "maxUsesPerCustomer" INTEGER,
  "stackingAllowed" BOOLEAN NOT NULL DEFAULT false,
  "activatedAt" TIMESTAMP(3),
  "pausedAt" TIMESTAMP(3),
  "endedAt" TIMESTAMP(3),
  "archivedAt" TIMESTAMP(3),
  "archiveReason" TEXT,
  "createdByUserId" TEXT,
  "updatedByUserId" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "CustomerMarketingOffer_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "CustomerMarketingOffer_businessId_code_key"
ON "CustomerMarketingOffer"("businessId", "code");

CREATE UNIQUE INDEX IF NOT EXISTS "CustomerMarketingOffer_businessId_couponCode_key"
ON "CustomerMarketingOffer"("businessId", "couponCode");

CREATE INDEX IF NOT EXISTS "CustomerMarketingOffer_businessId_status_updatedAt_idx"
ON "CustomerMarketingOffer"("businessId", "status", "updatedAt");

CREATE INDEX IF NOT EXISTS "CustomerMarketingOffer_businessId_segmentId_idx"
ON "CustomerMarketingOffer"("businessId", "segmentId");

CREATE INDEX IF NOT EXISTS "CustomerMarketingOffer_businessId_startsAt_endsAt_idx"
ON "CustomerMarketingOffer"("businessId", "startsAt", "endsAt");

CREATE TABLE IF NOT EXISTS "CustomerMarketingAuditEvent" (
  "id" TEXT NOT NULL,
  "businessId" TEXT NOT NULL,
  "entityType" TEXT NOT NULL,
  "entityId" TEXT,
  "actorUserId" TEXT,
  "action" TEXT NOT NULL,
  "reason" TEXT,
  "beforeState" JSONB,
  "afterState" JSONB,
  "metadata" JSONB,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "CustomerMarketingAuditEvent_pkey" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "CustomerMarketingAuditEvent_businessId_createdAt_idx"
ON "CustomerMarketingAuditEvent"("businessId", "createdAt");

CREATE INDEX IF NOT EXISTS "CustomerMarketingAuditEvent_businessId_entityType_entityId_createdAt_idx"
ON "CustomerMarketingAuditEvent"("businessId", "entityType", "entityId", "createdAt");

CREATE INDEX IF NOT EXISTS "CustomerMarketingAuditEvent_action_idx"
ON "CustomerMarketingAuditEvent"("action");

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'CustomerMarketingCampaign_businessId_fkey'
  ) THEN
    ALTER TABLE "CustomerMarketingCampaign"
      ADD CONSTRAINT "CustomerMarketingCampaign_businessId_fkey"
      FOREIGN KEY ("businessId") REFERENCES "Business"("id")
      ON DELETE RESTRICT ON UPDATE CASCADE;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'CustomerMarketingOffer_businessId_fkey'
  ) THEN
    ALTER TABLE "CustomerMarketingOffer"
      ADD CONSTRAINT "CustomerMarketingOffer_businessId_fkey"
      FOREIGN KEY ("businessId") REFERENCES "Business"("id")
      ON DELETE RESTRICT ON UPDATE CASCADE;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'CustomerMarketingAuditEvent_businessId_fkey'
  ) THEN
    ALTER TABLE "CustomerMarketingAuditEvent"
      ADD CONSTRAINT "CustomerMarketingAuditEvent_businessId_fkey"
      FOREIGN KEY ("businessId") REFERENCES "Business"("id")
      ON DELETE RESTRICT ON UPDATE CASCADE;
  END IF;
END
$$;
