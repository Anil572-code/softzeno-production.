BEGIN;

-- SoftZeno Super Admin SA3A.2A
-- Safe catalogue authoring, immutable draft publication, impact preview and commercial command idempotency.

CREATE TYPE "SubscriptionPlanDraftStatus" AS ENUM (
  'DRAFT',
  'IN_REVIEW',
  'APPROVED',
  'PUBLISHED',
  'DISCARDED'
);

CREATE TYPE "SubscriptionPublicationScope" AS ENUM (
  'NEW_SUBSCRIPTIONS_ONLY'
);

ALTER TABLE "SubscriptionPlan"
  ADD COLUMN "identityRevision" INTEGER NOT NULL DEFAULT 1;

ALTER TABLE "SubscriptionPlanVersion"
  ADD COLUMN "publicationReason" TEXT,
  ADD COLUMN "publicationScope" "SubscriptionPublicationScope" NOT NULL DEFAULT 'NEW_SUBSCRIPTIONS_ONLY',
  ADD COLUMN "sourceDraftId" TEXT;

ALTER TABLE "PlatformAuditLog"
  ADD COLUMN "planId" TEXT;

CREATE TABLE "SubscriptionPlanVersionDraft" (
  "id" TEXT NOT NULL,
  "planId" TEXT NOT NULL,
  "baseVersionId" TEXT,
  "revision" INTEGER NOT NULL DEFAULT 1,
  "status" "SubscriptionPlanDraftStatus" NOT NULL DEFAULT 'DRAFT',
  "billingInterval" "PlanBillingInterval" NOT NULL DEFAULT 'MONTHLY',
  "price" DECIMAL(65,30) NOT NULL DEFAULT 0,
  "currency" TEXT NOT NULL DEFAULT 'NPR',
  "trialDays" INTEGER NOT NULL DEFAULT 0,
  "maxOutlets" INTEGER,
  "maxTerminals" INTEGER,
  "maxUsers" INTEGER,
  "moduleKeys" "PlatformModuleKey"[] NOT NULL DEFAULT ARRAY[]::"PlatformModuleKey"[],
  "proposedEffectiveAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "publicationScope" "SubscriptionPublicationScope" NOT NULL DEFAULT 'NEW_SUBSCRIPTIONS_ONLY',
  "changeReason" TEXT,
  "reviewReason" TEXT,
  "approvalReason" TEXT,
  "createdByUserId" TEXT,
  "updatedByUserId" TEXT,
  "submittedByUserId" TEXT,
  "approvedByUserId" TEXT,
  "discardedByUserId" TEXT,
  "publishedByUserId" TEXT,
  "submittedAt" TIMESTAMP(3),
  "approvedAt" TIMESTAMP(3),
  "discardedAt" TIMESTAMP(3),
  "publishedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "SubscriptionPlanVersionDraft_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "CommercialCommandReceipt" (
  "id" TEXT NOT NULL,
  "idempotencyKey" TEXT NOT NULL,
  "requestFingerprint" TEXT NOT NULL,
  "action" TEXT NOT NULL,
  "actorUserId" TEXT,
  "planId" TEXT,
  "draftId" TEXT,
  "versionId" TEXT,
  "response" JSONB NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "CommercialCommandReceipt_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "SubscriptionPlanVersion_sourceDraftId_key"
  ON "SubscriptionPlanVersion"("sourceDraftId");
CREATE INDEX "SubscriptionPlanVersion_publicationScope_idx"
  ON "SubscriptionPlanVersion"("publicationScope");

CREATE UNIQUE INDEX "SubscriptionPlanVersionDraft_one_open_per_plan_key"
  ON "SubscriptionPlanVersionDraft"("planId")
  WHERE "status" IN ('DRAFT', 'IN_REVIEW', 'APPROVED');

CREATE INDEX "SubscriptionPlanVersionDraft_planId_status_idx"
  ON "SubscriptionPlanVersionDraft"("planId", "status");
CREATE INDEX "SubscriptionPlanVersionDraft_baseVersionId_idx"
  ON "SubscriptionPlanVersionDraft"("baseVersionId");
CREATE INDEX "SubscriptionPlanVersionDraft_proposedEffectiveAt_idx"
  ON "SubscriptionPlanVersionDraft"("proposedEffectiveAt");
CREATE INDEX "SubscriptionPlanVersionDraft_createdAt_idx"
  ON "SubscriptionPlanVersionDraft"("createdAt");

CREATE UNIQUE INDEX "CommercialCommandReceipt_idempotencyKey_key"
  ON "CommercialCommandReceipt"("idempotencyKey");
CREATE INDEX "CommercialCommandReceipt_actorUserId_idx"
  ON "CommercialCommandReceipt"("actorUserId");
CREATE INDEX "CommercialCommandReceipt_planId_idx"
  ON "CommercialCommandReceipt"("planId");
CREATE INDEX "CommercialCommandReceipt_draftId_idx"
  ON "CommercialCommandReceipt"("draftId");
CREATE INDEX "CommercialCommandReceipt_versionId_idx"
  ON "CommercialCommandReceipt"("versionId");
CREATE INDEX "CommercialCommandReceipt_action_idx"
  ON "CommercialCommandReceipt"("action");
CREATE INDEX "CommercialCommandReceipt_createdAt_idx"
  ON "CommercialCommandReceipt"("createdAt");

CREATE INDEX "PlatformAuditLog_planId_createdAt_idx"
  ON "PlatformAuditLog"("planId", "createdAt");

ALTER TABLE "SubscriptionPlanVersionDraft"
  ADD CONSTRAINT "SubscriptionPlanVersionDraft_planId_fkey"
  FOREIGN KEY ("planId") REFERENCES "SubscriptionPlan"("id")
  ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "SubscriptionPlanVersionDraft"
  ADD CONSTRAINT "SubscriptionPlanVersionDraft_baseVersionId_fkey"
  FOREIGN KEY ("baseVersionId") REFERENCES "SubscriptionPlanVersion"("id")
  ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "SubscriptionPlanVersion"
  ADD CONSTRAINT "SubscriptionPlanVersion_sourceDraftId_fkey"
  FOREIGN KEY ("sourceDraftId") REFERENCES "SubscriptionPlanVersionDraft"("id")
  ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "PlatformAuditLog"
  ADD CONSTRAINT "PlatformAuditLog_planId_fkey"
  FOREIGN KEY ("planId") REFERENCES "SubscriptionPlan"("id")
  ON DELETE SET NULL ON UPDATE CASCADE;

-- Backfill the plan link for historical catalogue audit entries.
UPDATE "PlatformAuditLog" AS audit
SET "planId" = audit."entityId"
WHERE audit."entityType" = 'SubscriptionPlan'
  AND EXISTS (
    SELECT 1
    FROM "SubscriptionPlan" AS plan
    WHERE plan."id" = audit."entityId"
  );

UPDATE "PlatformAuditLog" AS audit
SET "planId" = version."planId"
FROM "SubscriptionPlanVersion" AS version
WHERE audit."entityType" = 'SubscriptionPlanVersion'
  AND audit."entityId" = version."id"
  AND audit."planId" IS NULL;

COMMIT;
