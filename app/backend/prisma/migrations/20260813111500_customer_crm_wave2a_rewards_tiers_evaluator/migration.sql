-- SoftZeno Lane A Customer CRM Wave 2A
-- Rewards runtime + Tiers authority
-- Additive only.

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_type WHERE typname = 'CustomerTierQualificationType'
  ) THEN
    CREATE TYPE "CustomerTierQualificationType" AS ENUM (
      'LIFETIME_SPEND',
      'VISITS',
      'LIFETIME_POINTS'
    );
  END IF;
END
$$;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_type WHERE typname = 'CustomerTierMembershipSource'
  ) THEN
    CREATE TYPE "CustomerTierMembershipSource" AS ENUM (
      'AUTOMATIC',
      'MANUAL'
    );
  END IF;
END
$$;

CREATE TABLE IF NOT EXISTS "CustomerLoyaltyTier" (
  "id" TEXT NOT NULL,
  "businessId" TEXT NOT NULL,
  "code" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "description" TEXT,
  "rank" INTEGER NOT NULL DEFAULT 100,
  "qualificationType" "CustomerTierQualificationType" NOT NULL,
  "threshold" DECIMAL(65,30) NOT NULL,
  "pointMultiplier" DECIMAL(65,30) NOT NULL DEFAULT 1,
  "benefits" JSONB,
  "isActive" BOOLEAN NOT NULL DEFAULT true,
  "archivedAt" TIMESTAMP(3),
  "archivedByUserId" TEXT,
  "archiveReason" TEXT,
  "createdByUserId" TEXT,
  "updatedByUserId" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "CustomerLoyaltyTier_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "CustomerLoyaltyTier_businessId_code_key"
ON "CustomerLoyaltyTier"("businessId", "code");

CREATE INDEX IF NOT EXISTS "CustomerLoyaltyTier_businessId_isActive_rank_idx"
ON "CustomerLoyaltyTier"("businessId", "isActive", "rank");

CREATE INDEX IF NOT EXISTS "CustomerLoyaltyTier_qualificationType_idx"
ON "CustomerLoyaltyTier"("qualificationType");

CREATE TABLE IF NOT EXISTS "CustomerLoyaltyTierMembership" (
  "id" TEXT NOT NULL,
  "businessId" TEXT NOT NULL,
  "customerId" TEXT NOT NULL,
  "tierId" TEXT NOT NULL,
  "qualificationValue" DECIMAL(65,30) NOT NULL,
  "source" "CustomerTierMembershipSource" NOT NULL DEFAULT 'AUTOMATIC',
  "reason" TEXT,
  "assignedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "evaluatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "CustomerLoyaltyTierMembership_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "CustomerLoyaltyTierMembership_customerId_key"
ON "CustomerLoyaltyTierMembership"("customerId");

CREATE INDEX IF NOT EXISTS "CustomerLoyaltyTierMembership_businessId_tierId_idx"
ON "CustomerLoyaltyTierMembership"("businessId", "tierId");

CREATE INDEX IF NOT EXISTS "CustomerLoyaltyTierMembership_businessId_source_idx"
ON "CustomerLoyaltyTierMembership"("businessId", "source");

CREATE INDEX IF NOT EXISTS "CustomerLoyaltyTierMembership_evaluatedAt_idx"
ON "CustomerLoyaltyTierMembership"("evaluatedAt");

CREATE TABLE IF NOT EXISTS "CustomerLoyaltyTierAuditEvent" (
  "id" TEXT NOT NULL,
  "businessId" TEXT NOT NULL,
  "tierId" TEXT,
  "customerId" TEXT,
  "actorUserId" TEXT,
  "action" TEXT NOT NULL,
  "reason" TEXT,
  "beforeState" JSONB,
  "afterState" JSONB,
  "metadata" JSONB,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "CustomerLoyaltyTierAuditEvent_pkey" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "CustomerLoyaltyTierAuditEvent_businessId_createdAt_idx"
ON "CustomerLoyaltyTierAuditEvent"("businessId", "createdAt");

CREATE INDEX IF NOT EXISTS "CustomerLoyaltyTierAuditEvent_tierId_createdAt_idx"
ON "CustomerLoyaltyTierAuditEvent"("tierId", "createdAt");

CREATE INDEX IF NOT EXISTS "CustomerLoyaltyTierAuditEvent_customerId_createdAt_idx"
ON "CustomerLoyaltyTierAuditEvent"("customerId", "createdAt");

CREATE INDEX IF NOT EXISTS "CustomerLoyaltyTierAuditEvent_action_idx"
ON "CustomerLoyaltyTierAuditEvent"("action");

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'CustomerLoyaltyTier_businessId_fkey'
  ) THEN
    ALTER TABLE "CustomerLoyaltyTier"
    ADD CONSTRAINT "CustomerLoyaltyTier_businessId_fkey"
    FOREIGN KEY ("businessId") REFERENCES "Business"("id")
    ON DELETE RESTRICT ON UPDATE CASCADE;
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'CustomerLoyaltyTierMembership_businessId_fkey'
  ) THEN
    ALTER TABLE "CustomerLoyaltyTierMembership"
    ADD CONSTRAINT "CustomerLoyaltyTierMembership_businessId_fkey"
    FOREIGN KEY ("businessId") REFERENCES "Business"("id")
    ON DELETE RESTRICT ON UPDATE CASCADE;
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'CustomerLoyaltyTierMembership_customerId_fkey'
  ) THEN
    ALTER TABLE "CustomerLoyaltyTierMembership"
    ADD CONSTRAINT "CustomerLoyaltyTierMembership_customerId_fkey"
    FOREIGN KEY ("customerId") REFERENCES "Customer"("id")
    ON DELETE RESTRICT ON UPDATE CASCADE;
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'CustomerLoyaltyTierMembership_tierId_fkey'
  ) THEN
    ALTER TABLE "CustomerLoyaltyTierMembership"
    ADD CONSTRAINT "CustomerLoyaltyTierMembership_tierId_fkey"
    FOREIGN KEY ("tierId") REFERENCES "CustomerLoyaltyTier"("id")
    ON DELETE RESTRICT ON UPDATE CASCADE;
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'CustomerLoyaltyTierAuditEvent_businessId_fkey'
  ) THEN
    ALTER TABLE "CustomerLoyaltyTierAuditEvent"
    ADD CONSTRAINT "CustomerLoyaltyTierAuditEvent_businessId_fkey"
    FOREIGN KEY ("businessId") REFERENCES "Business"("id")
    ON DELETE RESTRICT ON UPDATE CASCADE;
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'CustomerLoyaltyTierAuditEvent_tierId_fkey'
  ) THEN
    ALTER TABLE "CustomerLoyaltyTierAuditEvent"
    ADD CONSTRAINT "CustomerLoyaltyTierAuditEvent_tierId_fkey"
    FOREIGN KEY ("tierId") REFERENCES "CustomerLoyaltyTier"("id")
    ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'CustomerLoyaltyTierAuditEvent_customerId_fkey'
  ) THEN
    ALTER TABLE "CustomerLoyaltyTierAuditEvent"
    ADD CONSTRAINT "CustomerLoyaltyTierAuditEvent_customerId_fkey"
    FOREIGN KEY ("customerId") REFERENCES "Customer"("id")
    ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
END
$$;
