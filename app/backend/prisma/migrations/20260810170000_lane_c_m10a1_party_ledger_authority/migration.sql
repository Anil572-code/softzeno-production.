-- Softzeno Lane C M10A1 — Party Ledger Authority Foundation
-- Additive only. Existing LedgerAccount/LedgerEntry/LedgerEntryAllocation history is untouched.

BEGIN;

CREATE TYPE "PartyLedgerIdentityType" AS ENUM (
  'CUSTOMER',
  'SUPPLIER',
  'WORKFORCE_EMPLOYEE',
  'OWNER',
  'OTHER_EXTERNAL'
);

CREATE TABLE "PartyLedgerIdentityLink" (
  "id" TEXT NOT NULL,
  "businessId" TEXT NOT NULL,
  "ledgerAccountId" TEXT NOT NULL,
  "identityType" "PartyLedgerIdentityType" NOT NULL,
  "sourceEntityId" TEXT NOT NULL,
  "sourceRevision" INTEGER NOT NULL DEFAULT 1,
  "linkedByUserId" TEXT,
  "linkedByName" TEXT,
  "linkReason" TEXT,
  "version" INTEGER NOT NULL DEFAULT 1,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,

  CONSTRAINT "PartyLedgerIdentityLink_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "PartyLedgerIdentityLink_sourceEntityId_nonblank"
    CHECK (length(btrim("sourceEntityId")) > 0),
  CONSTRAINT "PartyLedgerIdentityLink_sourceRevision_positive"
    CHECK ("sourceRevision" >= 1),
  CONSTRAINT "PartyLedgerIdentityLink_version_positive"
    CHECK ("version" >= 1)
);

CREATE TABLE "PartyLedgerAuditEvent" (
  "id" TEXT NOT NULL,
  "businessId" TEXT NOT NULL,
  "ledgerAccountId" TEXT,
  "action" TEXT NOT NULL,
  "actorUserId" TEXT,
  "actorName" TEXT,
  "reason" TEXT,
  "beforeState" JSONB,
  "afterState" JSONB,
  "metadata" JSONB,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT "PartyLedgerAuditEvent_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "PartyLedgerAuditEvent_action_nonblank"
    CHECK (length(btrim("action")) > 0)
);

CREATE UNIQUE INDEX "PartyLedgerIdentityLink_ledgerAccountId_key"
  ON "PartyLedgerIdentityLink"("ledgerAccountId");

CREATE UNIQUE INDEX "PartyLedgerIdentityLink_business_identity_source_key"
  ON "PartyLedgerIdentityLink"("businessId", "identityType", "sourceEntityId");

CREATE INDEX "PartyLedgerIdentityLink_business_identity_idx"
  ON "PartyLedgerIdentityLink"("businessId", "identityType");

CREATE INDEX "PartyLedgerIdentityLink_sourceEntityId_idx"
  ON "PartyLedgerIdentityLink"("sourceEntityId");

CREATE INDEX "PartyLedgerAuditEvent_business_createdAt_idx"
  ON "PartyLedgerAuditEvent"("businessId", "createdAt");

CREATE INDEX "PartyLedgerAuditEvent_account_createdAt_idx"
  ON "PartyLedgerAuditEvent"("ledgerAccountId", "createdAt");

CREATE INDEX "PartyLedgerAuditEvent_action_idx"
  ON "PartyLedgerAuditEvent"("action");

ALTER TABLE "PartyLedgerIdentityLink"
  ADD CONSTRAINT "PartyLedgerIdentityLink_ledgerAccountId_fkey"
  FOREIGN KEY ("ledgerAccountId") REFERENCES "LedgerAccount"("id")
  ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "PartyLedgerAuditEvent"
  ADD CONSTRAINT "PartyLedgerAuditEvent_ledgerAccountId_fkey"
  FOREIGN KEY ("ledgerAccountId") REFERENCES "LedgerAccount"("id")
  ON DELETE RESTRICT ON UPDATE CASCADE;

COMMIT;
