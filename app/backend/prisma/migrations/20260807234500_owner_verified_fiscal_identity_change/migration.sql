BEGIN;

ALTER TYPE "AuditAction"
ADD VALUE IF NOT EXISTS 'FISCAL_IDENTITY_VERIFIED_CHANGE_APPLIED';

ALTER TABLE "BusinessTaxProfile"
ADD COLUMN "version" INTEGER NOT NULL DEFAULT 1;

CREATE TABLE "FiscalIdentityChangeEvent" (
    "id" TEXT NOT NULL,
    "businessId" TEXT NOT NULL,
    "businessProfileId" TEXT NOT NULL,
    "ownerUserId" TEXT NOT NULL,
    "previousVersion" INTEGER NOT NULL,
    "nextVersion" INTEGER NOT NULL,
    "changedFields" TEXT[] NOT NULL,
    "beforeState" JSONB NOT NULL,
    "afterState" JSONB NOT NULL,
    "reason" TEXT NOT NULL,
    "impactFingerprint" TEXT NOT NULL,
    "verificationMethod" TEXT NOT NULL DEFAULT 'CURRENT_PASSWORD',
    "appliedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "FiscalIdentityChangeEvent_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "FiscalIdentityChangeEvent_businessId_appliedAt_idx"
ON "FiscalIdentityChangeEvent"("businessId", "appliedAt");

CREATE INDEX "FiscalIdentityChangeEvent_businessProfileId_appliedAt_idx"
ON "FiscalIdentityChangeEvent"("businessProfileId", "appliedAt");

CREATE INDEX "FiscalIdentityChangeEvent_ownerUserId_appliedAt_idx"
ON "FiscalIdentityChangeEvent"("ownerUserId", "appliedAt");

CREATE INDEX "FiscalIdentityChangeEvent_impactFingerprint_idx"
ON "FiscalIdentityChangeEvent"("impactFingerprint");

ALTER TABLE "FiscalIdentityChangeEvent"
ADD CONSTRAINT "FiscalIdentityChangeEvent_businessId_fkey"
FOREIGN KEY ("businessId") REFERENCES "Business"("id")
ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "FiscalIdentityChangeEvent"
ADD CONSTRAINT "FiscalIdentityChangeEvent_businessProfileId_fkey"
FOREIGN KEY ("businessProfileId") REFERENCES "BusinessTaxProfile"("id")
ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "FiscalIdentityChangeEvent"
ADD CONSTRAINT "FiscalIdentityChangeEvent_ownerUserId_fkey"
FOREIGN KEY ("ownerUserId") REFERENCES "User"("id")
ON DELETE RESTRICT ON UPDATE CASCADE;

COMMIT;
