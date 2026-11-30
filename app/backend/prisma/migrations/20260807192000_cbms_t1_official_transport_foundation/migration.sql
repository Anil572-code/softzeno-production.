BEGIN;

CREATE TYPE "CbmsOfficialDocumentType" AS ENUM (
  'BILL',
  'BILL_RETURN'
);

CREATE TYPE "CbmsSubmissionAttemptOutcome" AS ENUM (
  'PREPARED',
  'ACCEPTED',
  'REJECTED',
  'TRANSPORT_ERROR',
  'AMBIGUOUS'
);

ALTER TABLE "CbmsSyncLog"
  ADD COLUMN "officialDocumentType" "CbmsOfficialDocumentType",
  ADD COLUMN "idempotencyKey" TEXT,
  ADD COLUMN "officialResponseCode" INTEGER,
  ADD COLUMN "officialExternalReference" TEXT,
  ADD COLUMN "lastAttemptAt" TIMESTAMP(3),
  ADD COLUMN "nextRetryAt" TIMESTAMP(3),
  ADD COLUMN "ambiguousSince" TIMESTAMP(3),
  ADD COLUMN "transportVersion" TEXT;

CREATE UNIQUE INDEX "CbmsSyncLog_idempotencyKey_key"
  ON "CbmsSyncLog"("idempotencyKey");

CREATE INDEX "CbmsSyncLog_officialDocumentType_idx"
  ON "CbmsSyncLog"("officialDocumentType");

CREATE INDEX "CbmsSyncLog_nextRetryAt_idx"
  ON "CbmsSyncLog"("nextRetryAt");

CREATE INDEX "CbmsSyncLog_ambiguousSince_idx"
  ON "CbmsSyncLog"("ambiguousSince");

CREATE TABLE "CbmsSubmissionAttempt" (
  "id" TEXT NOT NULL,
  "businessId" TEXT NOT NULL,
  "cbmsSyncLogId" TEXT NOT NULL,
  "attemptNumber" INTEGER NOT NULL,
  "documentType" "CbmsOfficialDocumentType" NOT NULL,
  "endpoint" TEXT NOT NULL,
  "idempotencyKey" TEXT NOT NULL,
  "requestSha256" TEXT NOT NULL,
  "sanitizedRequestPayload" JSONB NOT NULL,
  "startedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "completedAt" TIMESTAMP(3),
  "httpStatus" INTEGER,
  "officialResponseCode" INTEGER,
  "outcome" "CbmsSubmissionAttemptOutcome" NOT NULL DEFAULT 'PREPARED',
  "responsePayload" JSONB,
  "transportError" TEXT,
  "officialExternalReference" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT "CbmsSubmissionAttempt_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "CbmsSubmissionAttempt_log_attempt_key"
  ON "CbmsSubmissionAttempt"("cbmsSyncLogId", "attemptNumber");

CREATE INDEX "CbmsSubmissionAttempt_businessId_createdAt_idx"
  ON "CbmsSubmissionAttempt"("businessId", "createdAt");

CREATE INDEX "CbmsSubmissionAttempt_idempotencyKey_idx"
  ON "CbmsSubmissionAttempt"("idempotencyKey");

CREATE INDEX "CbmsSubmissionAttempt_outcome_idx"
  ON "CbmsSubmissionAttempt"("outcome");

ALTER TABLE "CbmsSubmissionAttempt"
  ADD CONSTRAINT "CbmsSubmissionAttempt_businessId_fkey"
  FOREIGN KEY ("businessId")
  REFERENCES "Business"("id")
  ON DELETE CASCADE
  ON UPDATE CASCADE;

ALTER TABLE "CbmsSubmissionAttempt"
  ADD CONSTRAINT "CbmsSubmissionAttempt_cbmsSyncLogId_fkey"
  FOREIGN KEY ("cbmsSyncLogId")
  REFERENCES "CbmsSyncLog"("id")
  ON DELETE CASCADE
  ON UPDATE CASCADE;

COMMIT;