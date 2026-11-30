-- SoftZeno Super Admin SA2B
-- Transactional client onboarding, owner setup invitations, and platform audit.

CREATE TYPE "ClientOnboardingStatus" AS ENUM (
  'DRAFT',
  'READY',
  'COMPLETED',
  'CANCELLED',
  'FAILED'
);

CREATE TYPE "ClientOwnerInvitationStatus" AS ENUM (
  'PENDING',
  'ACCEPTED',
  'REVOKED',
  'EXPIRED'
);

CREATE TABLE "ClientOnboardingDraft" (
  "id" TEXT NOT NULL,
  "status" "ClientOnboardingStatus" NOT NULL DEFAULT 'DRAFT',
  "currentStep" INTEGER NOT NULL DEFAULT 1,
  "version" INTEGER NOT NULL DEFAULT 1,
  "createRequestKey" TEXT NOT NULL,
  "activationRequestKey" TEXT,
  "businessId" TEXT,
  "businessName" TEXT,
  "legalName" TEXT,
  "panOrVat" TEXT,
  "businessType" "HospitalityBusinessType" NOT NULL DEFAULT 'RESTAURANT',
  "businessPhone" TEXT,
  "businessAddress" TEXT,
  "ownerName" TEXT,
  "ownerEmail" TEXT,
  "outletName" TEXT,
  "outletCode" TEXT,
  "outletType" "OutletType" NOT NULL DEFAULT 'RESTAURANT',
  "outletAddress" TEXT,
  "outletPhone" TEXT,
  "outletEmail" TEXT,
  "timezone" TEXT NOT NULL DEFAULT 'Asia/Kathmandu',
  "cutoffTime" TEXT NOT NULL DEFAULT '04:00',
  "terminalName" TEXT,
  "terminalCode" TEXT,
  "terminalType" TEXT NOT NULL DEFAULT 'POS',
  "planName" TEXT,
  "subscriptionStatus" "SubscriptionStatus" NOT NULL DEFAULT 'TRIAL',
  "subscriptionStartsAt" TIMESTAMP(3),
  "subscriptionEndsAt" TIMESTAMP(3),
  "selectedModuleKeys" "PlatformModuleKey"[] NOT NULL DEFAULT ARRAY[]::"PlatformModuleKey"[],
  "fiscalEnabled" BOOLEAN NOT NULL DEFAULT false,
  "fiscalLegalName" TEXT,
  "fiscalTradeName" TEXT,
  "fiscalPanVatNo" TEXT,
  "vatRegistered" BOOLEAN NOT NULL DEFAULT true,
  "registeredAddress" TEXT,
  "province" TEXT,
  "district" TEXT,
  "municipality" TEXT,
  "wardNo" TEXT,
  "fiscalPhone" TEXT,
  "fiscalEmail" TEXT,
  "branchCode" TEXT NOT NULL DEFAULT 'MAIN',
  "fiscalYearName" TEXT,
  "fiscalYearStartsAt" TIMESTAMP(3),
  "fiscalYearEndsAt" TIMESTAMP(3),
  "invoicePrefix" TEXT,
  "defaultVatRate" DECIMAL(65,30) NOT NULL DEFAULT 13,
  "cbmsEnabled" BOOLEAN NOT NULL DEFAULT false,
  "validation" JSONB,
  "completionReceipt" JSONB,
  "completedOwnerUserId" TEXT,
  "completedOutletId" TEXT,
  "completedTerminalId" TEXT,
  "completedSubscriptionId" TEXT,
  "completedAt" TIMESTAMP(3),
  "cancelledAt" TIMESTAMP(3),
  "lastError" TEXT,
  "createdByUserId" TEXT NOT NULL,
  "updatedByUserId" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "ClientOnboardingDraft_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "ClientOwnerInvitation" (
  "id" TEXT NOT NULL,
  "businessId" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "onboardingDraftId" TEXT,
  "tokenHash" TEXT NOT NULL,
  "status" "ClientOwnerInvitationStatus" NOT NULL DEFAULT 'PENDING',
  "expiresAt" TIMESTAMP(3) NOT NULL,
  "acceptedAt" TIMESTAMP(3),
  "revokedAt" TIMESTAMP(3),
  "createdByUserId" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "ClientOwnerInvitation_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "PlatformAuditLog" (
  "id" TEXT NOT NULL,
  "actorUserId" TEXT,
  "targetBusinessId" TEXT,
  "action" TEXT NOT NULL,
  "entityType" TEXT NOT NULL,
  "entityId" TEXT NOT NULL,
  "description" TEXT,
  "beforeState" JSONB,
  "afterState" JSONB,
  "metadata" JSONB,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "PlatformAuditLog_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "ClientOnboardingDraft_createRequestKey_key"
  ON "ClientOnboardingDraft"("createRequestKey");
CREATE UNIQUE INDEX "ClientOnboardingDraft_activationRequestKey_key"
  ON "ClientOnboardingDraft"("activationRequestKey");
CREATE INDEX "ClientOnboardingDraft_status_idx"
  ON "ClientOnboardingDraft"("status");
CREATE INDEX "ClientOnboardingDraft_businessId_idx"
  ON "ClientOnboardingDraft"("businessId");
CREATE INDEX "ClientOnboardingDraft_ownerEmail_idx"
  ON "ClientOnboardingDraft"("ownerEmail");
CREATE INDEX "ClientOnboardingDraft_createdByUserId_idx"
  ON "ClientOnboardingDraft"("createdByUserId");
CREATE INDEX "ClientOnboardingDraft_updatedByUserId_idx"
  ON "ClientOnboardingDraft"("updatedByUserId");
CREATE INDEX "ClientOnboardingDraft_createdAt_idx"
  ON "ClientOnboardingDraft"("createdAt");
CREATE INDEX "ClientOnboardingDraft_updatedAt_idx"
  ON "ClientOnboardingDraft"("updatedAt");

CREATE UNIQUE INDEX "ClientOwnerInvitation_tokenHash_key"
  ON "ClientOwnerInvitation"("tokenHash");
CREATE INDEX "ClientOwnerInvitation_businessId_idx"
  ON "ClientOwnerInvitation"("businessId");
CREATE INDEX "ClientOwnerInvitation_userId_idx"
  ON "ClientOwnerInvitation"("userId");
CREATE INDEX "ClientOwnerInvitation_onboardingDraftId_idx"
  ON "ClientOwnerInvitation"("onboardingDraftId");
CREATE INDEX "ClientOwnerInvitation_status_idx"
  ON "ClientOwnerInvitation"("status");
CREATE INDEX "ClientOwnerInvitation_expiresAt_idx"
  ON "ClientOwnerInvitation"("expiresAt");
CREATE INDEX "ClientOwnerInvitation_createdByUserId_idx"
  ON "ClientOwnerInvitation"("createdByUserId");

CREATE INDEX "PlatformAuditLog_actorUserId_idx"
  ON "PlatformAuditLog"("actorUserId");
CREATE INDEX "PlatformAuditLog_targetBusinessId_idx"
  ON "PlatformAuditLog"("targetBusinessId");
CREATE INDEX "PlatformAuditLog_action_idx"
  ON "PlatformAuditLog"("action");
CREATE INDEX "PlatformAuditLog_entityType_idx"
  ON "PlatformAuditLog"("entityType");
CREATE INDEX "PlatformAuditLog_entityId_idx"
  ON "PlatformAuditLog"("entityId");
CREATE INDEX "PlatformAuditLog_createdAt_idx"
  ON "PlatformAuditLog"("createdAt");

ALTER TABLE "ClientOnboardingDraft"
  ADD CONSTRAINT "ClientOnboardingDraft_businessId_fkey"
  FOREIGN KEY ("businessId") REFERENCES "Business"("id")
  ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "ClientOnboardingDraft"
  ADD CONSTRAINT "ClientOnboardingDraft_createdByUserId_fkey"
  FOREIGN KEY ("createdByUserId") REFERENCES "User"("id")
  ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "ClientOnboardingDraft"
  ADD CONSTRAINT "ClientOnboardingDraft_updatedByUserId_fkey"
  FOREIGN KEY ("updatedByUserId") REFERENCES "User"("id")
  ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "ClientOwnerInvitation"
  ADD CONSTRAINT "ClientOwnerInvitation_businessId_fkey"
  FOREIGN KEY ("businessId") REFERENCES "Business"("id")
  ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "ClientOwnerInvitation"
  ADD CONSTRAINT "ClientOwnerInvitation_userId_fkey"
  FOREIGN KEY ("userId") REFERENCES "User"("id")
  ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "ClientOwnerInvitation"
  ADD CONSTRAINT "ClientOwnerInvitation_onboardingDraftId_fkey"
  FOREIGN KEY ("onboardingDraftId") REFERENCES "ClientOnboardingDraft"("id")
  ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "ClientOwnerInvitation"
  ADD CONSTRAINT "ClientOwnerInvitation_createdByUserId_fkey"
  FOREIGN KEY ("createdByUserId") REFERENCES "User"("id")
  ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "PlatformAuditLog"
  ADD CONSTRAINT "PlatformAuditLog_actorUserId_fkey"
  FOREIGN KEY ("actorUserId") REFERENCES "User"("id")
  ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "PlatformAuditLog"
  ADD CONSTRAINT "PlatformAuditLog_targetBusinessId_fkey"
  FOREIGN KEY ("targetBusinessId") REFERENCES "Business"("id")
  ON DELETE SET NULL ON UPDATE CASCADE;
