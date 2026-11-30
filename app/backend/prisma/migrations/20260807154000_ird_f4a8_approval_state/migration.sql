BEGIN;

CREATE TYPE "IrdSoftwareApprovalStatus" AS ENUM (
  'NOT_SUBMITTED',
  'SUBMITTED',
  'APPROVED',
  'REJECTED'
);

CREATE TABLE "IrdSoftwareApproval" (
  "id" TEXT NOT NULL,
  "businessId" TEXT NOT NULL,
  "status" "IrdSoftwareApprovalStatus" NOT NULL DEFAULT 'NOT_SUBMITTED',
  "submissionVersion" INTEGER NOT NULL DEFAULT 0,
  "applicationReference" TEXT,
  "submittedAt" TIMESTAMP(3),
  "softwareVersion" TEXT,
  "submissionEvidenceReference" TEXT,
  "submissionEvidenceNote" TEXT,
  "decisionReference" TEXT,
  "decidedAt" TIMESTAMP(3),
  "approvedAt" TIMESTAMP(3),
  "expiresAt" TIMESTAMP(3),
  "decisionEvidenceReference" TEXT,
  "decisionEvidenceNote" TEXT,
  "lastReason" TEXT,
  "updatedByUserId" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,

  CONSTRAINT "IrdSoftwareApproval_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "IrdSoftwareApprovalEvent" (
  "id" TEXT NOT NULL,
  "businessId" TEXT NOT NULL,
  "approvalId" TEXT NOT NULL,
  "statusBefore" "IrdSoftwareApprovalStatus",
  "statusAfter" "IrdSoftwareApprovalStatus" NOT NULL,
  "submissionVersion" INTEGER NOT NULL DEFAULT 0,
  "actorUserId" TEXT,
  "actorEmail" TEXT,
  "actorRole" TEXT,
  "reason" TEXT NOT NULL,
  "applicationReference" TEXT,
  "softwareVersion" TEXT,
  "externalReference" TEXT,
  "evidenceReference" TEXT,
  "evidenceNote" TEXT,
  "effectiveAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT "IrdSoftwareApprovalEvent_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "IrdSoftwareApproval_businessId_key"
  ON "IrdSoftwareApproval"("businessId");

CREATE INDEX "IrdSoftwareApproval_status_idx"
  ON "IrdSoftwareApproval"("status");

CREATE INDEX "IrdSoftwareApprovalEvent_businessId_createdAt_idx"
  ON "IrdSoftwareApprovalEvent"("businessId", "createdAt");

CREATE INDEX "IrdSoftwareApprovalEvent_approvalId_createdAt_idx"
  ON "IrdSoftwareApprovalEvent"("approvalId", "createdAt");

ALTER TABLE "IrdSoftwareApproval"
  ADD CONSTRAINT "IrdSoftwareApproval_businessId_fkey"
  FOREIGN KEY ("businessId")
  REFERENCES "Business"("id")
  ON DELETE CASCADE
  ON UPDATE CASCADE;

ALTER TABLE "IrdSoftwareApprovalEvent"
  ADD CONSTRAINT "IrdSoftwareApprovalEvent_businessId_fkey"
  FOREIGN KEY ("businessId")
  REFERENCES "Business"("id")
  ON DELETE CASCADE
  ON UPDATE CASCADE;

ALTER TABLE "IrdSoftwareApprovalEvent"
  ADD CONSTRAINT "IrdSoftwareApprovalEvent_approvalId_fkey"
  FOREIGN KEY ("approvalId")
  REFERENCES "IrdSoftwareApproval"("id")
  ON DELETE CASCADE
  ON UPDATE CASCADE;

COMMIT;