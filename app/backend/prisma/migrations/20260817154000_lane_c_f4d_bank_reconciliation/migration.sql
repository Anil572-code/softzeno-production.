BEGIN;

CREATE TYPE "FinanceBankReconciliationStatus" AS ENUM (
  'OPEN',
  'CLOSED',
  'VOIDED'
);

CREATE TYPE "FinanceBankReconciliationMatchStatus" AS ENUM (
  'ACTIVE',
  'VOIDED'
);

CREATE TYPE "FinanceBankReconciliationMatchType" AS ENUM (
  'ONE_TO_ONE',
  'MANY_TO_ONE',
  'ONE_TO_MANY',
  'MANY_TO_MANY'
);

CREATE TYPE "FinanceBankReconciliationConfidence" AS ENUM (
  'EXACT_REFERENCE',
  'EXACT_AMOUNT_DATE',
  'MANUAL'
);

CREATE TABLE "FinanceBankReconciliation" (
  "id" TEXT NOT NULL,
  "businessId" TEXT NOT NULL,
  "bankAccountId" TEXT NOT NULL,
  "statementId" TEXT NOT NULL,
  "reconciliationNumber" TEXT NOT NULL,
  "periodStart" TIMESTAMP(3) NOT NULL,
  "periodEnd" TIMESTAMP(3) NOT NULL,
  "statementOpeningBalance" DECIMAL(18,2) NOT NULL,
  "statementClosingBalance" DECIMAL(18,2) NOT NULL,
  "bookOpeningBalance" DECIMAL(18,2) NOT NULL,
  "bookClosingBalance" DECIMAL(18,2) NOT NULL,
  "varianceAmount" DECIMAL(18,2) NOT NULL DEFAULT 0,
  "status" "FinanceBankReconciliationStatus" NOT NULL DEFAULT 'OPEN',
  "closeSnapshot" JSONB,
  "createdById" TEXT,
  "createdByName" TEXT,
  "closedAt" TIMESTAMP(3),
  "closedById" TEXT,
  "closedByName" TEXT,
  "closeReason" TEXT,
  "reopenedAt" TIMESTAMP(3),
  "reopenedById" TEXT,
  "reopenedByName" TEXT,
  "reopenReason" TEXT,
  "voidedAt" TIMESTAMP(3),
  "voidedById" TEXT,
  "voidedByName" TEXT,
  "voidReason" TEXT,
  "version" INTEGER NOT NULL DEFAULT 1,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "FinanceBankReconciliation_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "FinanceBankReconciliation_period_check"
    CHECK ("periodEnd" >= "periodStart"),
  CONSTRAINT "FinanceBankReconciliation_version_check"
    CHECK ("version" > 0)
);

CREATE TABLE "FinanceBankReconciliationMatch" (
  "id" TEXT NOT NULL,
  "businessId" TEXT NOT NULL,
  "reconciliationId" TEXT NOT NULL,
  "matchNumber" INTEGER NOT NULL,
  "status" "FinanceBankReconciliationMatchStatus" NOT NULL DEFAULT 'ACTIVE',
  "matchType" "FinanceBankReconciliationMatchType" NOT NULL,
  "confidence" "FinanceBankReconciliationConfidence" NOT NULL,
  "statementAmount" DECIMAL(18,2) NOT NULL,
  "bookAmount" DECIMAL(18,2) NOT NULL,
  "varianceAmount" DECIMAL(18,2) NOT NULL DEFAULT 0,
  "note" TEXT,
  "matchedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "matchedById" TEXT,
  "matchedByName" TEXT,
  "voidedAt" TIMESTAMP(3),
  "voidedById" TEXT,
  "voidedByName" TEXT,
  "voidReason" TEXT,
  "version" INTEGER NOT NULL DEFAULT 1,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "FinanceBankReconciliationMatch_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "FinanceBankReconciliationMatch_amount_positive_check"
    CHECK ("statementAmount" > 0 AND "bookAmount" > 0),
  CONSTRAINT "FinanceBankReconciliationMatch_variance_check"
    CHECK ("varianceAmount" = "statementAmount" - "bookAmount"),
  CONSTRAINT "FinanceBankReconciliationMatch_version_check"
    CHECK ("version" > 0),
  CONSTRAINT "FinanceBankReconciliationMatch_match_number_check"
    CHECK ("matchNumber" > 0)
);

CREATE TABLE "FinanceBankReconciliationStatementAllocation" (
  "id" TEXT NOT NULL,
  "businessId" TEXT NOT NULL,
  "matchId" TEXT NOT NULL,
  "statementLineId" TEXT NOT NULL,
  "amount" DECIMAL(18,2) NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "FinanceBankReconciliationStatementAllocation_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "FinanceBankReconciliationStatementAllocation_amount_check"
    CHECK ("amount" > 0)
);

CREATE TABLE "FinanceBankReconciliationJournalAllocation" (
  "id" TEXT NOT NULL,
  "businessId" TEXT NOT NULL,
  "matchId" TEXT NOT NULL,
  "journalLineId" TEXT NOT NULL,
  "amount" DECIMAL(18,2) NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "FinanceBankReconciliationJournalAllocation_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "FinanceBankReconciliationJournalAllocation_amount_check"
    CHECK ("amount" > 0)
);

CREATE UNIQUE INDEX "FinanceBankReconciliation_businessId_reconciliationNumber_key"
  ON "FinanceBankReconciliation"("businessId", "reconciliationNumber");

CREATE UNIQUE INDEX "FinanceBankReconciliation_active_statement_key"
  ON "FinanceBankReconciliation"("statementId")
  WHERE "status" IN ('OPEN', 'CLOSED');

CREATE INDEX "FinanceBankReconciliation_businessId_idx"
  ON "FinanceBankReconciliation"("businessId");

CREATE INDEX "FinanceBankReconciliation_businessId_status_idx"
  ON "FinanceBankReconciliation"("businessId", "status");

CREATE INDEX "FinanceBankReconciliation_businessId_bankAccountId_periodStart_periodEnd_idx"
  ON "FinanceBankReconciliation"("businessId", "bankAccountId", "periodStart", "periodEnd");

CREATE INDEX "FinanceBankReconciliation_bankAccountId_idx"
  ON "FinanceBankReconciliation"("bankAccountId");

CREATE INDEX "FinanceBankReconciliation_statementId_idx"
  ON "FinanceBankReconciliation"("statementId");

CREATE INDEX "FinanceBankReconciliation_periodStart_periodEnd_idx"
  ON "FinanceBankReconciliation"("periodStart", "periodEnd");

CREATE UNIQUE INDEX "FinanceBankReconciliationMatch_reconciliationId_matchNumber_key"
  ON "FinanceBankReconciliationMatch"("reconciliationId", "matchNumber");

CREATE INDEX "FinanceBankReconciliationMatch_businessId_idx"
  ON "FinanceBankReconciliationMatch"("businessId");

CREATE INDEX "FinanceBankReconciliationMatch_reconciliationId_status_idx"
  ON "FinanceBankReconciliationMatch"("reconciliationId", "status");

CREATE INDEX "FinanceBankReconciliationMatch_matchedAt_idx"
  ON "FinanceBankReconciliationMatch"("matchedAt");

CREATE UNIQUE INDEX "FinanceBankReconciliationStatementAllocation_matchId_statementLineId_key"
  ON "FinanceBankReconciliationStatementAllocation"("matchId", "statementLineId");

CREATE INDEX "FinanceBankReconciliationStatementAllocation_businessId_idx"
  ON "FinanceBankReconciliationStatementAllocation"("businessId");

CREATE INDEX "FinanceBankReconciliationStatementAllocation_matchId_idx"
  ON "FinanceBankReconciliationStatementAllocation"("matchId");

CREATE INDEX "FinanceBankReconciliationStatementAllocation_statementLineId_idx"
  ON "FinanceBankReconciliationStatementAllocation"("statementLineId");

CREATE UNIQUE INDEX "FinanceBankReconciliationJournalAllocation_matchId_journalLineId_key"
  ON "FinanceBankReconciliationJournalAllocation"("matchId", "journalLineId");

CREATE INDEX "FinanceBankReconciliationJournalAllocation_businessId_idx"
  ON "FinanceBankReconciliationJournalAllocation"("businessId");

CREATE INDEX "FinanceBankReconciliationJournalAllocation_matchId_idx"
  ON "FinanceBankReconciliationJournalAllocation"("matchId");

CREATE INDEX "FinanceBankReconciliationJournalAllocation_journalLineId_idx"
  ON "FinanceBankReconciliationJournalAllocation"("journalLineId");

ALTER TABLE "FinanceBankReconciliation"
  ADD CONSTRAINT "FinanceBankReconciliation_businessId_fkey"
  FOREIGN KEY ("businessId") REFERENCES "Business"("id")
  ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "FinanceBankReconciliation"
  ADD CONSTRAINT "FinanceBankReconciliation_bankAccountId_fkey"
  FOREIGN KEY ("bankAccountId") REFERENCES "FinanceBankAccount"("id")
  ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "FinanceBankReconciliation"
  ADD CONSTRAINT "FinanceBankReconciliation_statementId_fkey"
  FOREIGN KEY ("statementId") REFERENCES "FinanceBankStatement"("id")
  ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "FinanceBankReconciliationMatch"
  ADD CONSTRAINT "FinanceBankReconciliationMatch_businessId_fkey"
  FOREIGN KEY ("businessId") REFERENCES "Business"("id")
  ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "FinanceBankReconciliationMatch"
  ADD CONSTRAINT "FinanceBankReconciliationMatch_reconciliationId_fkey"
  FOREIGN KEY ("reconciliationId") REFERENCES "FinanceBankReconciliation"("id")
  ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "FinanceBankReconciliationStatementAllocation"
  ADD CONSTRAINT "FinanceBankReconciliationStatementAllocation_businessId_fkey"
  FOREIGN KEY ("businessId") REFERENCES "Business"("id")
  ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "FinanceBankReconciliationStatementAllocation"
  ADD CONSTRAINT "FinanceBankReconciliationStatementAllocation_matchId_fkey"
  FOREIGN KEY ("matchId") REFERENCES "FinanceBankReconciliationMatch"("id")
  ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "FinanceBankReconciliationStatementAllocation"
  ADD CONSTRAINT "FinanceBankReconciliationStatementAllocation_statementLineId_fkey"
  FOREIGN KEY ("statementLineId") REFERENCES "FinanceBankStatementLine"("id")
  ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "FinanceBankReconciliationJournalAllocation"
  ADD CONSTRAINT "FinanceBankReconciliationJournalAllocation_businessId_fkey"
  FOREIGN KEY ("businessId") REFERENCES "Business"("id")
  ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "FinanceBankReconciliationJournalAllocation"
  ADD CONSTRAINT "FinanceBankReconciliationJournalAllocation_matchId_fkey"
  FOREIGN KEY ("matchId") REFERENCES "FinanceBankReconciliationMatch"("id")
  ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "FinanceBankReconciliationJournalAllocation"
  ADD CONSTRAINT "FinanceBankReconciliationJournalAllocation_journalLineId_fkey"
  FOREIGN KEY ("journalLineId") REFERENCES "FinanceJournalLine"("id")
  ON DELETE RESTRICT ON UPDATE CASCADE;

COMMIT;
