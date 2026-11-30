BEGIN;

-- SA3C.1A — Simple customer referral foundation.
-- Additive only: programmes, immutable versions/drafts, customer referrers,
-- referral codes, attribution, referral records, command receipts and activity.

CREATE TYPE "ReferralProgrammeStatus" AS ENUM ('ACTIVE', 'ARCHIVED');
CREATE TYPE "ReferralProgrammeDraftStatus" AS ENUM ('DRAFT', 'IN_REVIEW', 'APPROVED', 'PUBLISHED', 'DISCARDED');
CREATE TYPE "ReferrerStatus" AS ENUM ('ACTIVE', 'SUSPENDED', 'ARCHIVED');
CREATE TYPE "ReferralCodeStatus" AS ENUM ('ACTIVE', 'SUSPENDED', 'ARCHIVED');
CREATE TYPE "ReferralAttributionMethod" AS ENUM ('ONBOARDING_CODE', 'MANUAL');
CREATE TYPE "ReferralAttributionStatus" AS ENUM ('CAPTURED', 'LINKED', 'CONVERTED', 'EXPIRED', 'REJECTED', 'SUPERSEDED');
CREATE TYPE "ReferralStatus" AS ENUM ('LEAD', 'CONVERTED', 'QUALIFYING', 'QUALIFIED', 'REVIEW_REQUIRED', 'REJECTED', 'DUPLICATE', 'CANCELLED', 'EXPIRED');

CREATE TABLE "ReferralProgramme" (
  "id" TEXT NOT NULL,
  "code" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "description" TEXT,
  "status" "ReferralProgrammeStatus" NOT NULL DEFAULT 'ACTIVE',
  "identityRevision" INTEGER NOT NULL DEFAULT 1,
  "createdByUserId" TEXT,
  "archivedAt" TIMESTAMP(3),
  "archiveReason" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "ReferralProgramme_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "ReferralProgrammeVersion" (
  "id" TEXT NOT NULL,
  "programmeId" TEXT NOT NULL,
  "version" INTEGER NOT NULL,
  "attributionWindowDays" INTEGER NOT NULL DEFAULT 60,
  "holdDays" INTEGER NOT NULL DEFAULT 14,
  "serviceExtensionDays" INTEGER NOT NULL DEFAULT 30,
  "newClientsOnly" BOOLEAN NOT NULL DEFAULT true,
  "effectiveAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "endsAt" TIMESTAMP(3),
  "publicationReason" TEXT NOT NULL,
  "sourceDraftId" TEXT,
  "retiredAt" TIMESTAMP(3),
  "isActive" BOOLEAN NOT NULL DEFAULT true,
  "createdByUserId" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "ReferralProgrammeVersion_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "ReferralProgrammeVersionDraft" (
  "id" TEXT NOT NULL,
  "programmeId" TEXT NOT NULL,
  "baseVersionId" TEXT,
  "revision" INTEGER NOT NULL DEFAULT 1,
  "status" "ReferralProgrammeDraftStatus" NOT NULL DEFAULT 'DRAFT',
  "attributionWindowDays" INTEGER NOT NULL DEFAULT 60,
  "holdDays" INTEGER NOT NULL DEFAULT 14,
  "serviceExtensionDays" INTEGER NOT NULL DEFAULT 30,
  "newClientsOnly" BOOLEAN NOT NULL DEFAULT true,
  "proposedEffectiveAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "endsAt" TIMESTAMP(3),
  "eligiblePlanIds" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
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
  CONSTRAINT "ReferralProgrammeVersionDraft_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "ReferralProgrammeEligiblePlan" (
  "id" TEXT NOT NULL,
  "programmeVersionId" TEXT NOT NULL,
  "planId" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "ReferralProgrammeEligiblePlan_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "Referrer" (
  "id" TEXT NOT NULL,
  "reference" TEXT NOT NULL,
  "businessId" TEXT NOT NULL,
  "displayName" TEXT NOT NULL,
  "email" TEXT,
  "phone" TEXT,
  "status" "ReferrerStatus" NOT NULL DEFAULT 'ACTIVE',
  "revision" INTEGER NOT NULL DEFAULT 1,
  "notes" TEXT,
  "createdByUserId" TEXT,
  "suspendedAt" TIMESTAMP(3),
  "suspensionReason" TEXT,
  "archivedAt" TIMESTAMP(3),
  "archiveReason" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "Referrer_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "ReferralCode" (
  "id" TEXT NOT NULL,
  "programmeId" TEXT NOT NULL,
  "referrerId" TEXT NOT NULL,
  "normalizedCode" TEXT NOT NULL,
  "status" "ReferralCodeStatus" NOT NULL DEFAULT 'ACTIVE',
  "startsAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "expiresAt" TIMESTAMP(3),
  "createdByUserId" TEXT,
  "suspendedAt" TIMESTAMP(3),
  "suspensionReason" TEXT,
  "archivedAt" TIMESTAMP(3),
  "archiveReason" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "ReferralCode_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "ReferralAttribution" (
  "id" TEXT NOT NULL,
  "reference" TEXT NOT NULL,
  "programmeVersionId" TEXT NOT NULL,
  "referrerId" TEXT NOT NULL,
  "referralCodeId" TEXT,
  "onboardingDraftId" TEXT,
  "method" "ReferralAttributionMethod" NOT NULL,
  "status" "ReferralAttributionStatus" NOT NULL DEFAULT 'CAPTURED',
  "capturedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "expiresAt" TIMESTAMP(3) NOT NULL,
  "linkedAt" TIMESTAMP(3),
  "convertedAt" TIMESTAMP(3),
  "manualReason" TEXT,
  "manualActorUserId" TEXT,
  "rejectionReason" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "ReferralAttribution_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "Referral" (
  "id" TEXT NOT NULL,
  "reference" TEXT NOT NULL,
  "attributionId" TEXT NOT NULL,
  "programmeVersionId" TEXT NOT NULL,
  "referrerId" TEXT NOT NULL,
  "referredBusinessId" TEXT,
  "subscriptionId" TEXT,
  "status" "ReferralStatus" NOT NULL DEFAULT 'LEAD',
  "statusReason" TEXT,
  "convertedAt" TIMESTAMP(3),
  "qualifiedAt" TIMESTAMP(3),
  "version" INTEGER NOT NULL DEFAULT 1,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "Referral_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "ReferralCommandReceipt" (
  "id" TEXT NOT NULL,
  "idempotencyKey" TEXT NOT NULL,
  "requestFingerprint" TEXT NOT NULL,
  "action" TEXT NOT NULL,
  "actorUserId" TEXT,
  "programmeId" TEXT,
  "draftId" TEXT,
  "versionId" TEXT,
  "referrerId" TEXT,
  "codeId" TEXT,
  "attributionId" TEXT,
  "referralId" TEXT,
  "response" JSONB NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "ReferralCommandReceipt_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "ReferralActivityEvent" (
  "id" TEXT NOT NULL,
  "action" TEXT NOT NULL,
  "entityType" TEXT NOT NULL,
  "entityId" TEXT NOT NULL,
  "programmeId" TEXT,
  "referrerId" TEXT,
  "codeId" TEXT,
  "attributionId" TEXT,
  "referralId" TEXT,
  "actorUserId" TEXT,
  "actorEmail" TEXT NOT NULL,
  "actorRole" TEXT NOT NULL,
  "reason" TEXT,
  "beforeState" JSONB,
  "afterState" JSONB,
  "metadata" JSONB,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "ReferralActivityEvent_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "ReferralProgramme_code_key" ON "ReferralProgramme"("code");
CREATE INDEX "ReferralProgramme_status_idx" ON "ReferralProgramme"("status");
CREATE INDEX "ReferralProgramme_createdAt_idx" ON "ReferralProgramme"("createdAt");

CREATE UNIQUE INDEX "ReferralProgrammeVersion_sourceDraftId_key" ON "ReferralProgrammeVersion"("sourceDraftId");
CREATE UNIQUE INDEX "ReferralProgrammeVersion_programmeId_version_key" ON "ReferralProgrammeVersion"("programmeId", "version");
CREATE INDEX "ReferralProgrammeVersion_programmeId_isActive_idx" ON "ReferralProgrammeVersion"("programmeId", "isActive");
CREATE INDEX "ReferralProgrammeVersion_effectiveAt_idx" ON "ReferralProgrammeVersion"("effectiveAt");
CREATE INDEX "ReferralProgrammeVersion_endsAt_idx" ON "ReferralProgrammeVersion"("endsAt");

CREATE UNIQUE INDEX "ReferralProgrammeVersionDraft_one_open_per_programme_key"
  ON "ReferralProgrammeVersionDraft"("programmeId")
  WHERE "status" IN ('DRAFT', 'IN_REVIEW', 'APPROVED');
CREATE INDEX "ReferralProgrammeVersionDraft_programmeId_status_idx" ON "ReferralProgrammeVersionDraft"("programmeId", "status");
CREATE INDEX "ReferralProgrammeVersionDraft_baseVersionId_idx" ON "ReferralProgrammeVersionDraft"("baseVersionId");
CREATE INDEX "ReferralProgrammeVersionDraft_proposedEffectiveAt_idx" ON "ReferralProgrammeVersionDraft"("proposedEffectiveAt");
CREATE INDEX "ReferralProgrammeVersionDraft_createdAt_idx" ON "ReferralProgrammeVersionDraft"("createdAt");

CREATE UNIQUE INDEX "ReferralProgrammeEligiblePlan_programmeVersionId_planId_key" ON "ReferralProgrammeEligiblePlan"("programmeVersionId", "planId");
CREATE INDEX "ReferralProgrammeEligiblePlan_planId_idx" ON "ReferralProgrammeEligiblePlan"("planId");

CREATE UNIQUE INDEX "Referrer_reference_key" ON "Referrer"("reference");
CREATE UNIQUE INDEX "Referrer_businessId_key" ON "Referrer"("businessId");
CREATE INDEX "Referrer_status_idx" ON "Referrer"("status");
CREATE INDEX "Referrer_displayName_idx" ON "Referrer"("displayName");
CREATE INDEX "Referrer_email_idx" ON "Referrer"("email");
CREATE INDEX "Referrer_phone_idx" ON "Referrer"("phone");

CREATE UNIQUE INDEX "ReferralCode_normalizedCode_key" ON "ReferralCode"("normalizedCode");
CREATE UNIQUE INDEX "ReferralCode_one_active_per_referrer_programme_key"
  ON "ReferralCode"("referrerId", "programmeId")
  WHERE "status" = 'ACTIVE';
CREATE INDEX "ReferralCode_programmeId_status_idx" ON "ReferralCode"("programmeId", "status");
CREATE INDEX "ReferralCode_referrerId_status_idx" ON "ReferralCode"("referrerId", "status");
CREATE INDEX "ReferralCode_expiresAt_idx" ON "ReferralCode"("expiresAt");

CREATE UNIQUE INDEX "ReferralAttribution_reference_key" ON "ReferralAttribution"("reference");
CREATE UNIQUE INDEX "ReferralAttribution_onboardingDraftId_key" ON "ReferralAttribution"("onboardingDraftId");
CREATE INDEX "ReferralAttribution_programmeVersionId_status_idx" ON "ReferralAttribution"("programmeVersionId", "status");
CREATE INDEX "ReferralAttribution_referrerId_status_idx" ON "ReferralAttribution"("referrerId", "status");
CREATE INDEX "ReferralAttribution_referralCodeId_idx" ON "ReferralAttribution"("referralCodeId");
CREATE INDEX "ReferralAttribution_capturedAt_idx" ON "ReferralAttribution"("capturedAt");
CREATE INDEX "ReferralAttribution_expiresAt_idx" ON "ReferralAttribution"("expiresAt");

CREATE UNIQUE INDEX "Referral_reference_key" ON "Referral"("reference");
CREATE UNIQUE INDEX "Referral_attributionId_key" ON "Referral"("attributionId");
CREATE UNIQUE INDEX "Referral_referredBusinessId_key" ON "Referral"("referredBusinessId");
CREATE UNIQUE INDEX "Referral_subscriptionId_key" ON "Referral"("subscriptionId");
CREATE INDEX "Referral_programmeVersionId_status_idx" ON "Referral"("programmeVersionId", "status");
CREATE INDEX "Referral_referrerId_status_idx" ON "Referral"("referrerId", "status");
CREATE INDEX "Referral_convertedAt_idx" ON "Referral"("convertedAt");
CREATE INDEX "Referral_qualifiedAt_idx" ON "Referral"("qualifiedAt");
CREATE INDEX "Referral_createdAt_idx" ON "Referral"("createdAt");

CREATE UNIQUE INDEX "ReferralCommandReceipt_idempotencyKey_key" ON "ReferralCommandReceipt"("idempotencyKey");
CREATE INDEX "ReferralCommandReceipt_actorUserId_idx" ON "ReferralCommandReceipt"("actorUserId");
CREATE INDEX "ReferralCommandReceipt_programmeId_idx" ON "ReferralCommandReceipt"("programmeId");
CREATE INDEX "ReferralCommandReceipt_draftId_idx" ON "ReferralCommandReceipt"("draftId");
CREATE INDEX "ReferralCommandReceipt_versionId_idx" ON "ReferralCommandReceipt"("versionId");
CREATE INDEX "ReferralCommandReceipt_referrerId_idx" ON "ReferralCommandReceipt"("referrerId");
CREATE INDEX "ReferralCommandReceipt_codeId_idx" ON "ReferralCommandReceipt"("codeId");
CREATE INDEX "ReferralCommandReceipt_attributionId_idx" ON "ReferralCommandReceipt"("attributionId");
CREATE INDEX "ReferralCommandReceipt_referralId_idx" ON "ReferralCommandReceipt"("referralId");
CREATE INDEX "ReferralCommandReceipt_action_idx" ON "ReferralCommandReceipt"("action");
CREATE INDEX "ReferralCommandReceipt_createdAt_idx" ON "ReferralCommandReceipt"("createdAt");

CREATE INDEX "ReferralActivityEvent_programmeId_createdAt_idx" ON "ReferralActivityEvent"("programmeId", "createdAt");
CREATE INDEX "ReferralActivityEvent_referrerId_createdAt_idx" ON "ReferralActivityEvent"("referrerId", "createdAt");
CREATE INDEX "ReferralActivityEvent_codeId_createdAt_idx" ON "ReferralActivityEvent"("codeId", "createdAt");
CREATE INDEX "ReferralActivityEvent_attributionId_createdAt_idx" ON "ReferralActivityEvent"("attributionId", "createdAt");
CREATE INDEX "ReferralActivityEvent_referralId_createdAt_idx" ON "ReferralActivityEvent"("referralId", "createdAt");
CREATE INDEX "ReferralActivityEvent_action_idx" ON "ReferralActivityEvent"("action");
CREATE INDEX "ReferralActivityEvent_createdAt_idx" ON "ReferralActivityEvent"("createdAt");

ALTER TABLE "ReferralProgrammeVersion" ADD CONSTRAINT "ReferralProgrammeVersion_programmeId_fkey" FOREIGN KEY ("programmeId") REFERENCES "ReferralProgramme"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "ReferralProgrammeVersion" ADD CONSTRAINT "ReferralProgrammeVersion_sourceDraftId_fkey" FOREIGN KEY ("sourceDraftId") REFERENCES "ReferralProgrammeVersionDraft"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "ReferralProgrammeVersionDraft" ADD CONSTRAINT "ReferralProgrammeVersionDraft_programmeId_fkey" FOREIGN KEY ("programmeId") REFERENCES "ReferralProgramme"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "ReferralProgrammeVersionDraft" ADD CONSTRAINT "ReferralProgrammeVersionDraft_baseVersionId_fkey" FOREIGN KEY ("baseVersionId") REFERENCES "ReferralProgrammeVersion"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "ReferralProgrammeEligiblePlan" ADD CONSTRAINT "ReferralProgrammeEligiblePlan_programmeVersionId_fkey" FOREIGN KEY ("programmeVersionId") REFERENCES "ReferralProgrammeVersion"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "ReferralProgrammeEligiblePlan" ADD CONSTRAINT "ReferralProgrammeEligiblePlan_planId_fkey" FOREIGN KEY ("planId") REFERENCES "SubscriptionPlan"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "Referrer" ADD CONSTRAINT "Referrer_businessId_fkey" FOREIGN KEY ("businessId") REFERENCES "Business"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "ReferralCode" ADD CONSTRAINT "ReferralCode_programmeId_fkey" FOREIGN KEY ("programmeId") REFERENCES "ReferralProgramme"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "ReferralCode" ADD CONSTRAINT "ReferralCode_referrerId_fkey" FOREIGN KEY ("referrerId") REFERENCES "Referrer"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "ReferralAttribution" ADD CONSTRAINT "ReferralAttribution_programmeVersionId_fkey" FOREIGN KEY ("programmeVersionId") REFERENCES "ReferralProgrammeVersion"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "ReferralAttribution" ADD CONSTRAINT "ReferralAttribution_referrerId_fkey" FOREIGN KEY ("referrerId") REFERENCES "Referrer"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "ReferralAttribution" ADD CONSTRAINT "ReferralAttribution_referralCodeId_fkey" FOREIGN KEY ("referralCodeId") REFERENCES "ReferralCode"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "ReferralAttribution" ADD CONSTRAINT "ReferralAttribution_onboardingDraftId_fkey" FOREIGN KEY ("onboardingDraftId") REFERENCES "ClientOnboardingDraft"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "Referral" ADD CONSTRAINT "Referral_attributionId_fkey" FOREIGN KEY ("attributionId") REFERENCES "ReferralAttribution"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "Referral" ADD CONSTRAINT "Referral_programmeVersionId_fkey" FOREIGN KEY ("programmeVersionId") REFERENCES "ReferralProgrammeVersion"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "Referral" ADD CONSTRAINT "Referral_referrerId_fkey" FOREIGN KEY ("referrerId") REFERENCES "Referrer"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "Referral" ADD CONSTRAINT "Referral_referredBusinessId_fkey" FOREIGN KEY ("referredBusinessId") REFERENCES "Business"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "Referral" ADD CONSTRAINT "Referral_subscriptionId_fkey" FOREIGN KEY ("subscriptionId") REFERENCES "Subscription"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "ReferralProgrammeVersion"
  ADD CONSTRAINT "ReferralProgrammeVersion_positive_values_check"
  CHECK ("attributionWindowDays" BETWEEN 1 AND 365 AND "holdDays" BETWEEN 0 AND 365 AND "serviceExtensionDays" BETWEEN 1 AND 365);
ALTER TABLE "ReferralProgrammeVersion"
  ADD CONSTRAINT "ReferralProgrammeVersion_dates_check"
  CHECK ("endsAt" IS NULL OR "endsAt" > "effectiveAt");
ALTER TABLE "ReferralProgrammeVersionDraft"
  ADD CONSTRAINT "ReferralProgrammeVersionDraft_positive_values_check"
  CHECK ("attributionWindowDays" BETWEEN 1 AND 365 AND "holdDays" BETWEEN 0 AND 365 AND "serviceExtensionDays" BETWEEN 1 AND 365);
ALTER TABLE "ReferralProgrammeVersionDraft"
  ADD CONSTRAINT "ReferralProgrammeVersionDraft_dates_check"
  CHECK ("endsAt" IS NULL OR "endsAt" > "proposedEffectiveAt");
ALTER TABLE "ReferralCode"
  ADD CONSTRAINT "ReferralCode_dates_check"
  CHECK ("expiresAt" IS NULL OR "expiresAt" > "startsAt");
ALTER TABLE "ReferralAttribution"
  ADD CONSTRAINT "ReferralAttribution_dates_check"
  CHECK ("expiresAt" > "capturedAt");

COMMIT;
