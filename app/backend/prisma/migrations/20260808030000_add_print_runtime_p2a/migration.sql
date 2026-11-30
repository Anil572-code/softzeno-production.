BEGIN;

ALTER TYPE "AuditAction" ADD VALUE IF NOT EXISTS 'PRINT_AGENT_CREATED';
ALTER TYPE "AuditAction" ADD VALUE IF NOT EXISTS 'PRINT_AGENT_SECRET_ROTATED';
ALTER TYPE "AuditAction" ADD VALUE IF NOT EXISTS 'PRINT_AGENT_DISABLED';
ALTER TYPE "AuditAction" ADD VALUE IF NOT EXISTS 'PRINT_AGENT_ENABLED';
ALTER TYPE "AuditAction" ADD VALUE IF NOT EXISTS 'PRINT_TEST_JOB_QUEUED';
ALTER TYPE "AuditAction" ADD VALUE IF NOT EXISTS 'PRINT_JOB_MANUAL_RETRY';
ALTER TYPE "AuditAction" ADD VALUE IF NOT EXISTS 'PRINT_JOB_CANCELLED';

CREATE TYPE "PrintAgentStatus" AS ENUM ('ACTIVE', 'DISABLED');

CREATE TYPE "PrintJobStatus" AS ENUM (
  'QUEUED',
  'CLAIMED',
  'PRINTING',
  'RETRY_PENDING',
  'PRINTED',
  'FAILED',
  'AMBIGUOUS',
  'CANCELLED'
);

CREATE TYPE "PrintJobKind" AS ENUM (
  'TEST',
  'KOT',
  'BOT',
  'CUSTOMER_RECEIPT',
  'PROVISIONAL_BILL',
  'FINAL_INVOICE',
  'FINAL_INVOICE_COPY',
  'PAYMENT_RECEIPT',
  'CREDIT_NOTE',
  'SALES_RETURN',
  'REPORT'
);

CREATE TABLE "PrintAgent" (
  "id" TEXT NOT NULL,
  "businessId" TEXT NOT NULL,
  "outletId" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "secretHash" TEXT NOT NULL,
  "status" "PrintAgentStatus" NOT NULL DEFAULT 'ACTIVE',
  "agentVersion" TEXT,
  "machineName" TEXT,
  "discoveredQueues" JSONB,
  "lastSeenAt" TIMESTAMP(3),
  "lastClaimedAt" TIMESTAMP(3),
  "createdByUserId" TEXT,
  "createdByName" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "PrintAgent_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "PrintJob" (
  "id" TEXT NOT NULL,
  "businessId" TEXT NOT NULL,
  "outletId" TEXT NOT NULL,
  "printerId" TEXT NOT NULL,
  "fallbackPrinterId" TEXT,
  "actualPrinterId" TEXT,
  "jobKind" "PrintJobKind" NOT NULL,
  "sourceType" TEXT,
  "sourceId" TEXT,
  "idempotencyKey" TEXT NOT NULL,
  "payload" JSONB NOT NULL,
  "payloadHash" TEXT NOT NULL,
  "status" "PrintJobStatus" NOT NULL DEFAULT 'QUEUED',
  "copies" INTEGER NOT NULL DEFAULT 1,
  "attemptCount" INTEGER NOT NULL DEFAULT 0,
  "maxAttempts" INTEGER NOT NULL DEFAULT 3,
  "claimedByAgentId" TEXT,
  "claimToken" TEXT,
  "claimExpiresAt" TIMESTAMP(3),
  "claimedAt" TIMESTAMP(3),
  "printingStartedAt" TIMESTAMP(3),
  "printedAt" TIMESTAMP(3),
  "failedAt" TIMESTAMP(3),
  "ambiguousAt" TIMESTAMP(3),
  "cancelledAt" TIMESTAMP(3),
  "nextAttemptAt" TIMESTAMP(3),
  "lastErrorCode" TEXT,
  "lastErrorMessage" TEXT,
  "createdByUserId" TEXT,
  "createdByName" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "PrintJob_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "PrintAgent_businessId_outletId_name_key"
  ON "PrintAgent"("businessId", "outletId", "name");

CREATE INDEX "PrintAgent_businessId_idx" ON "PrintAgent"("businessId");
CREATE INDEX "PrintAgent_outletId_idx" ON "PrintAgent"("outletId");
CREATE INDEX "PrintAgent_status_idx" ON "PrintAgent"("status");
CREATE INDEX "PrintAgent_lastSeenAt_idx" ON "PrintAgent"("lastSeenAt");

CREATE UNIQUE INDEX "PrintJob_businessId_idempotencyKey_key"
  ON "PrintJob"("businessId", "idempotencyKey");

CREATE INDEX "PrintJob_businessId_idx" ON "PrintJob"("businessId");
CREATE INDEX "PrintJob_outletId_idx" ON "PrintJob"("outletId");
CREATE INDEX "PrintJob_printerId_idx" ON "PrintJob"("printerId");
CREATE INDEX "PrintJob_fallbackPrinterId_idx" ON "PrintJob"("fallbackPrinterId");
CREATE INDEX "PrintJob_actualPrinterId_idx" ON "PrintJob"("actualPrinterId");
CREATE INDEX "PrintJob_jobKind_idx" ON "PrintJob"("jobKind");
CREATE INDEX "PrintJob_sourceType_sourceId_idx" ON "PrintJob"("sourceType", "sourceId");
CREATE INDEX "PrintJob_status_idx" ON "PrintJob"("status");
CREATE INDEX "PrintJob_claimedByAgentId_idx" ON "PrintJob"("claimedByAgentId");
CREATE INDEX "PrintJob_claimExpiresAt_idx" ON "PrintJob"("claimExpiresAt");
CREATE INDEX "PrintJob_nextAttemptAt_idx" ON "PrintJob"("nextAttemptAt");
CREATE INDEX "PrintJob_createdAt_idx" ON "PrintJob"("createdAt");

COMMIT;
