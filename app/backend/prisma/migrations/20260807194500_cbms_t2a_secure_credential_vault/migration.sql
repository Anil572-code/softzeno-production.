ALTER TYPE "AuditAction"
  ADD VALUE IF NOT EXISTS 'CBMS_CREDENTIAL_CONFIGURED';

ALTER TYPE "AuditAction"
  ADD VALUE IF NOT EXISTS 'CBMS_CREDENTIAL_ROTATED';

ALTER TYPE "AuditAction"
  ADD VALUE IF NOT EXISTS 'CBMS_CREDENTIAL_REMOVED';

CREATE TABLE "CbmsConnectionCredential" (
  "id" TEXT NOT NULL,
  "businessId" TEXT NOT NULL,
  "encryptedUsername" TEXT NOT NULL,
  "usernameIv" TEXT NOT NULL,
  "usernameAuthTag" TEXT NOT NULL,
  "encryptedPassword" TEXT NOT NULL,
  "passwordIv" TEXT NOT NULL,
  "passwordAuthTag" TEXT NOT NULL,
  "encryptionKeyVersion" INTEGER NOT NULL,
  "usernameHint" TEXT,
  "credentialFingerprint" TEXT NOT NULL,
  "configuredAt" TIMESTAMP(3) NOT NULL,
  "configuredByUserId" TEXT,
  "configuredByEmail" TEXT,
  "rotatedAt" TIMESTAMP(3),
  "disabledAt" TIMESTAMP(3),
  "disabledReason" TEXT,
  "liveEnabled" BOOLEAN NOT NULL DEFAULT FALSE,
  "lastUsedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,

  CONSTRAINT "CbmsConnectionCredential_pkey"
    PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "CbmsConnectionCredential_businessId_key"
  ON "CbmsConnectionCredential"("businessId");

CREATE INDEX "CbmsConnectionCredential_liveEnabled_idx"
  ON "CbmsConnectionCredential"("liveEnabled");

CREATE INDEX "CbmsConnectionCredential_configuredAt_idx"
  ON "CbmsConnectionCredential"("configuredAt");

ALTER TABLE "CbmsConnectionCredential"
  ADD CONSTRAINT "CbmsConnectionCredential_businessId_fkey"
  FOREIGN KEY ("businessId")
  REFERENCES "Business"("id")
  ON DELETE CASCADE
  ON UPDATE CASCADE;