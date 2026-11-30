-- SoftZeno Super Admin SA3A
-- Plan catalogue, subscription lifecycle, effective limits and entitlements.

ALTER TYPE "SubscriptionStatus" ADD VALUE IF NOT EXISTS 'GRACE';

CREATE TYPE "SubscriptionPlanStatus" AS ENUM ('ACTIVE', 'RETIRED');
CREATE TYPE "PlanBillingInterval" AS ENUM ('MONTHLY', 'YEARLY', 'CUSTOM');
CREATE TYPE "SubscriptionEventAction" AS ENUM (
  'ASSIGN',
  'START_TRIAL',
  'ACTIVATE',
  'RENEW',
  'EXTEND',
  'CHANGE_PLAN',
  'ENTER_GRACE',
  'SUSPEND',
  'CANCEL',
  'EXPIRE',
  'OVERRIDE_ADD',
  'OVERRIDE_REVOKE'
);
CREATE TYPE "SubscriptionOverrideKind" AS ENUM ('LIMIT', 'MODULE');
CREATE TYPE "SubscriptionLimitType" AS ENUM ('OUTLETS', 'TERMINALS', 'USERS');

CREATE TABLE "SubscriptionPlan" (
  "id" TEXT NOT NULL,
  "code" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "description" TEXT,
  "status" "SubscriptionPlanStatus" NOT NULL DEFAULT 'ACTIVE',
  "createdByUserId" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "SubscriptionPlan_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "SubscriptionPlanVersion" (
  "id" TEXT NOT NULL,
  "planId" TEXT NOT NULL,
  "version" INTEGER NOT NULL,
  "billingInterval" "PlanBillingInterval" NOT NULL DEFAULT 'MONTHLY',
  "price" DECIMAL(65,30) NOT NULL DEFAULT 0,
  "currency" TEXT NOT NULL DEFAULT 'NPR',
  "trialDays" INTEGER NOT NULL DEFAULT 0,
  "maxOutlets" INTEGER,
  "maxTerminals" INTEGER,
  "maxUsers" INTEGER,
  "moduleKeys" "PlatformModuleKey"[] NOT NULL DEFAULT ARRAY[]::"PlatformModuleKey"[],
  "effectiveAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "retiredAt" TIMESTAMP(3),
  "isActive" BOOLEAN NOT NULL DEFAULT true,
  "createdByUserId" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "SubscriptionPlanVersion_pkey" PRIMARY KEY ("id")
);

ALTER TABLE "Subscription"
  ADD COLUMN "planVersionId" TEXT,
  ADD COLUMN "billingInterval" "PlanBillingInterval" NOT NULL DEFAULT 'CUSTOM',
  ADD COLUMN "currency" TEXT NOT NULL DEFAULT 'NPR',
  ADD COLUMN "unitPrice" DECIMAL(65,30) NOT NULL DEFAULT 0,
  ADD COLUMN "maxOutlets" INTEGER,
  ADD COLUMN "maxTerminals" INTEGER,
  ADD COLUMN "maxUsers" INTEGER,
  ADD COLUMN "moduleKeys" "PlatformModuleKey"[] NOT NULL DEFAULT ARRAY[]::"PlatformModuleKey"[],
  ADD COLUMN "graceEndsAt" TIMESTAMP(3),
  ADD COLUMN "version" INTEGER NOT NULL DEFAULT 1,
  ADD COLUMN "changeReason" TEXT,
  ADD COLUMN "assignedByUserId" TEXT,
  ADD COLUMN "cancelledAt" TIMESTAMP(3);

ALTER TABLE "ClientOnboardingDraft"
  ADD COLUMN "planVersionId" TEXT;

CREATE TABLE "SubscriptionEvent" (
  "id" TEXT NOT NULL,
  "subscriptionId" TEXT NOT NULL,
  "businessId" TEXT NOT NULL,
  "actorUserId" TEXT,
  "action" "SubscriptionEventAction" NOT NULL,
  "versionBefore" INTEGER NOT NULL,
  "versionAfter" INTEGER NOT NULL,
  "reason" TEXT NOT NULL,
  "idempotencyKey" TEXT NOT NULL,
  "requestFingerprint" TEXT NOT NULL,
  "beforeState" JSONB,
  "afterState" JSONB,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "SubscriptionEvent_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "SubscriptionOverride" (
  "id" TEXT NOT NULL,
  "subscriptionId" TEXT NOT NULL,
  "businessId" TEXT NOT NULL,
  "kind" "SubscriptionOverrideKind" NOT NULL,
  "limitType" "SubscriptionLimitType",
  "limitValue" INTEGER,
  "moduleKey" "PlatformModuleKey",
  "moduleEnabled" BOOLEAN,
  "startsAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "endsAt" TIMESTAMP(3) NOT NULL,
  "reason" TEXT NOT NULL,
  "createdByUserId" TEXT,
  "revokedAt" TIMESTAMP(3),
  "revokedByUserId" TEXT,
  "revokeReason" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "SubscriptionOverride_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "SubscriptionPlan_code_key" ON "SubscriptionPlan"("code");
CREATE INDEX "SubscriptionPlan_status_idx" ON "SubscriptionPlan"("status");
CREATE INDEX "SubscriptionPlan_createdAt_idx" ON "SubscriptionPlan"("createdAt");
CREATE UNIQUE INDEX "SubscriptionPlanVersion_planId_version_key" ON "SubscriptionPlanVersion"("planId", "version");
CREATE INDEX "SubscriptionPlanVersion_planId_isActive_idx" ON "SubscriptionPlanVersion"("planId", "isActive");
CREATE INDEX "SubscriptionPlanVersion_effectiveAt_idx" ON "SubscriptionPlanVersion"("effectiveAt");

CREATE INDEX "Subscription_businessId_createdAt_idx" ON "Subscription"("businessId", "createdAt");
CREATE INDEX "Subscription_planVersionId_idx" ON "Subscription"("planVersionId");
CREATE INDEX "Subscription_status_idx" ON "Subscription"("status");
CREATE INDEX "Subscription_startsAt_idx" ON "Subscription"("startsAt");
CREATE INDEX "Subscription_endsAt_idx" ON "Subscription"("endsAt");
CREATE INDEX "Subscription_graceEndsAt_idx" ON "Subscription"("graceEndsAt");
CREATE INDEX "Subscription_assignedByUserId_idx" ON "Subscription"("assignedByUserId");
CREATE INDEX "ClientOnboardingDraft_planVersionId_idx" ON "ClientOnboardingDraft"("planVersionId");

CREATE UNIQUE INDEX "SubscriptionEvent_idempotencyKey_key" ON "SubscriptionEvent"("idempotencyKey");
CREATE INDEX "SubscriptionEvent_subscriptionId_createdAt_idx" ON "SubscriptionEvent"("subscriptionId", "createdAt");
CREATE INDEX "SubscriptionEvent_businessId_createdAt_idx" ON "SubscriptionEvent"("businessId", "createdAt");
CREATE INDEX "SubscriptionEvent_actorUserId_idx" ON "SubscriptionEvent"("actorUserId");
CREATE INDEX "SubscriptionEvent_action_idx" ON "SubscriptionEvent"("action");

CREATE INDEX "SubscriptionOverride_subscriptionId_createdAt_idx" ON "SubscriptionOverride"("subscriptionId", "createdAt");
CREATE INDEX "SubscriptionOverride_businessId_createdAt_idx" ON "SubscriptionOverride"("businessId", "createdAt");
CREATE INDEX "SubscriptionOverride_kind_idx" ON "SubscriptionOverride"("kind");
CREATE INDEX "SubscriptionOverride_limitType_idx" ON "SubscriptionOverride"("limitType");
CREATE INDEX "SubscriptionOverride_moduleKey_idx" ON "SubscriptionOverride"("moduleKey");
CREATE INDEX "SubscriptionOverride_endsAt_idx" ON "SubscriptionOverride"("endsAt");
CREATE INDEX "SubscriptionOverride_revokedAt_idx" ON "SubscriptionOverride"("revokedAt");

ALTER TABLE "SubscriptionPlanVersion"
  ADD CONSTRAINT "SubscriptionPlanVersion_planId_fkey"
  FOREIGN KEY ("planId") REFERENCES "SubscriptionPlan"("id")
  ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "Subscription"
  ADD CONSTRAINT "Subscription_planVersionId_fkey"
  FOREIGN KEY ("planVersionId") REFERENCES "SubscriptionPlanVersion"("id")
  ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "Subscription"
  ADD CONSTRAINT "Subscription_assignedByUserId_fkey"
  FOREIGN KEY ("assignedByUserId") REFERENCES "User"("id")
  ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "ClientOnboardingDraft"
  ADD CONSTRAINT "ClientOnboardingDraft_planVersionId_fkey"
  FOREIGN KEY ("planVersionId") REFERENCES "SubscriptionPlanVersion"("id")
  ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "SubscriptionEvent"
  ADD CONSTRAINT "SubscriptionEvent_subscriptionId_fkey"
  FOREIGN KEY ("subscriptionId") REFERENCES "Subscription"("id")
  ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "SubscriptionEvent"
  ADD CONSTRAINT "SubscriptionEvent_businessId_fkey"
  FOREIGN KEY ("businessId") REFERENCES "Business"("id")
  ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "SubscriptionEvent"
  ADD CONSTRAINT "SubscriptionEvent_actorUserId_fkey"
  FOREIGN KEY ("actorUserId") REFERENCES "User"("id")
  ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "SubscriptionOverride"
  ADD CONSTRAINT "SubscriptionOverride_subscriptionId_fkey"
  FOREIGN KEY ("subscriptionId") REFERENCES "Subscription"("id")
  ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "SubscriptionOverride"
  ADD CONSTRAINT "SubscriptionOverride_businessId_fkey"
  FOREIGN KEY ("businessId") REFERENCES "Business"("id")
  ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "SubscriptionOverride"
  ADD CONSTRAINT "SubscriptionOverride_createdByUserId_fkey"
  FOREIGN KEY ("createdByUserId") REFERENCES "User"("id")
  ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "SubscriptionOverride"
  ADD CONSTRAINT "SubscriptionOverride_revokedByUserId_fkey"
  FOREIGN KEY ("revokedByUserId") REFERENCES "User"("id")
  ON DELETE SET NULL ON UPDATE CASCADE;

-- Canonical catalogue records. Prices intentionally start at zero until
-- commercial pricing is explicitly approved in the control plane.
INSERT INTO "SubscriptionPlan" (
  "id", "code", "name", "description", "status", "updatedAt"
) VALUES
  ('sa3a-plan-trial', 'TRIAL', 'Trial', 'Time-limited evaluation plan.', 'ACTIVE', CURRENT_TIMESTAMP),
  ('sa3a-plan-starter', 'STARTER', 'Starter', 'Single-location entry plan.', 'ACTIVE', CURRENT_TIMESTAMP),
  ('sa3a-plan-standard', 'STANDARD', 'Standard', 'Multi-terminal restaurant plan.', 'ACTIVE', CURRENT_TIMESTAMP),
  ('sa3a-plan-professional', 'PROFESSIONAL', 'Professional', 'Expanded multi-location plan.', 'ACTIVE', CURRENT_TIMESTAMP),
  ('sa3a-plan-enterprise', 'ENTERPRISE', 'Enterprise', 'High-capacity negotiated plan.', 'ACTIVE', CURRENT_TIMESTAMP),
  ('sa3a-plan-custom', 'CUSTOM', 'Custom', 'Individually configured commercial plan.', 'ACTIVE', CURRENT_TIMESTAMP)
ON CONFLICT ("code") DO NOTHING;

INSERT INTO "SubscriptionPlanVersion" (
  "id", "planId", "version", "billingInterval", "price", "currency",
  "trialDays", "maxOutlets", "maxTerminals", "maxUsers", "moduleKeys",
  "effectiveAt", "isActive", "updatedAt"
) VALUES
(
  'sa3a-plan-version-trial-1', 'sa3a-plan-trial', 1, 'MONTHLY', 0, 'NPR',
  14, 1, 1, 5,
  ARRAY[
    'CORE_DASHBOARD','OPERATIONS','POS','ORDERS','MENU','PAYMENTS',
    'REPORTS','SETTINGS','STAFF_ROLES'
  ]::"PlatformModuleKey"[],
  CURRENT_TIMESTAMP, true, CURRENT_TIMESTAMP
),
(
  'sa3a-plan-version-starter-1', 'sa3a-plan-starter', 1, 'MONTHLY', 0, 'NPR',
  0, 1, 2, 10,
  ARRAY[
    'CORE_DASHBOARD','OPERATIONS','POS','TAKEAWAY','ORDERS','MENU',
    'KOT_BOT','PAYMENTS','BILL_ARCHIVE','REPORTS','SETTINGS','STAFF_ROLES'
  ]::"PlatformModuleKey"[],
  CURRENT_TIMESTAMP, true, CURRENT_TIMESTAMP
),
(
  'sa3a-plan-version-standard-1', 'sa3a-plan-standard', 1, 'YEARLY', 0, 'NPR',
  0, 3, 5, 20,
  ARRAY[
    'CORE_DASHBOARD','OPERATIONS','POS','TABLES','TAKEAWAY','ORDERS',
    'MENU','KOT_BOT','INVENTORY','PAYMENTS','LEDGER','BILL_ARCHIVE',
    'IRD_FISCAL','REPORTS','SETTINGS','STAFF_ROLES'
  ]::"PlatformModuleKey"[],
  CURRENT_TIMESTAMP, true, CURRENT_TIMESTAMP
),
(
  'sa3a-plan-version-professional-1', 'sa3a-plan-professional', 1, 'YEARLY', 0, 'NPR',
  0, 10, 20, 100,
  ARRAY[
    'CORE_DASHBOARD','OPERATIONS','POS','TABLES','TAKEAWAY','ORDERS',
    'MENU','KOT_BOT','INVENTORY','PAYMENTS','LEDGER','BILL_ARCHIVE',
    'IRD_FISCAL','REPORTS','SETTINGS','STAFF_ROLES','HOTEL_ROOMS',
    'HOTEL_FOLIOS','HOUSEKEEPING','RESERVATIONS','CUSTOMER_CRM','AI_ASSISTANT'
  ]::"PlatformModuleKey"[],
  CURRENT_TIMESTAMP, true, CURRENT_TIMESTAMP
),
(
  'sa3a-plan-version-enterprise-1', 'sa3a-plan-enterprise', 1, 'CUSTOM', 0, 'NPR',
  0, NULL, NULL, NULL,
  ARRAY[
    'CORE_DASHBOARD','OPERATIONS','POS','TABLES','TAKEAWAY','ORDERS',
    'MENU','KOT_BOT','INVENTORY','PAYMENTS','LEDGER','BILL_ARCHIVE',
    'IRD_FISCAL','REPORTS','SETTINGS','STAFF_ROLES','HOTEL_ROOMS',
    'HOTEL_FOLIOS','HOUSEKEEPING','RESERVATIONS','CUSTOMER_CRM','AI_ASSISTANT'
  ]::"PlatformModuleKey"[],
  CURRENT_TIMESTAMP, true, CURRENT_TIMESTAMP
),
(
  'sa3a-plan-version-custom-1', 'sa3a-plan-custom', 1, 'CUSTOM', 0, 'NPR',
  0, NULL, NULL, NULL,
  ARRAY[
    'CORE_DASHBOARD','OPERATIONS','POS','TABLES','TAKEAWAY','ORDERS',
    'MENU','KOT_BOT','INVENTORY','PAYMENTS','LEDGER','BILL_ARCHIVE',
    'IRD_FISCAL','REPORTS','SETTINGS','STAFF_ROLES','HOTEL_ROOMS',
    'HOTEL_FOLIOS','HOUSEKEEPING','RESERVATIONS','CUSTOMER_CRM','AI_ASSISTANT'
  ]::"PlatformModuleKey"[],
  CURRENT_TIMESTAMP, true, CURRENT_TIMESTAMP
)
ON CONFLICT ("planId", "version") DO NOTHING;

-- Map legacy subscription names to canonical plan versions and snapshot their
-- effective entitlements/limits so historical subscriptions remain stable.
UPDATE "Subscription" AS subscription
SET
  "planVersionId" = version."id",
  "billingInterval" = version."billingInterval",
  "currency" = version."currency",
  "unitPrice" = version."price",
  "maxOutlets" = version."maxOutlets",
  "maxTerminals" = version."maxTerminals",
  "maxUsers" = version."maxUsers",
  "moduleKeys" = version."moduleKeys",
  "changeReason" = COALESCE(
    subscription."changeReason",
    'Existing subscription mapped during SA3A migration'
  )
FROM "SubscriptionPlanVersion" AS version
JOIN "SubscriptionPlan" AS plan ON plan."id" = version."planId"
WHERE version."version" = 1
  AND plan."code" = CASE
    WHEN UPPER(TRIM(subscription."planName")) IN (
      'TRIAL','STARTER','STANDARD','PROFESSIONAL','ENTERPRISE','CUSTOM'
    ) THEN UPPER(TRIM(subscription."planName"))
    ELSE 'CUSTOM'
  END;

UPDATE "ClientOnboardingDraft" AS draft
SET "planVersionId" = version."id"
FROM "SubscriptionPlanVersion" AS version
JOIN "SubscriptionPlan" AS plan ON plan."id" = version."planId"
WHERE version."version" = 1
  AND plan."code" = CASE
    WHEN UPPER(TRIM(COALESCE(draft."planName", 'STANDARD'))) IN (
      'TRIAL','STARTER','STANDARD','PROFESSIONAL','ENTERPRISE','CUSTOM'
    ) THEN UPPER(TRIM(COALESCE(draft."planName", 'STANDARD')))
    ELSE 'CUSTOM'
  END;

-- Preserve one immutable migration event per existing subscription.
INSERT INTO "SubscriptionEvent" (
  "id", "subscriptionId", "businessId", "actorUserId", "action",
  "versionBefore", "versionAfter", "reason", "idempotencyKey",
  "requestFingerprint", "beforeState", "afterState", "createdAt"
)
SELECT
  'sa3a-event-' || subscription."id",
  subscription."id",
  subscription."businessId",
  NULL,
  'ASSIGN',
  0,
  subscription."version",
  'Existing subscription imported into SA3A management',
  'sa3a-migration:' || subscription."id",
  'migration:' || subscription."id",
  NULL,
  jsonb_build_object(
    'subscriptionId', subscription."id",
    'planName', subscription."planName",
    'status', subscription."status",
    'startsAt', subscription."startsAt",
    'endsAt', subscription."endsAt",
    'version', subscription."version",
    'migrated', true
  ),
  CURRENT_TIMESTAMP
FROM "Subscription" AS subscription
ON CONFLICT ("idempotencyKey") DO NOTHING;
