-- Lane-C C-W4D — Accruals + Prepayments Authority
-- Additive, explicit transaction, short stable PostgreSQL identifiers.
BEGIN;

CREATE TYPE "FinanceAccrualScheduleType" AS ENUM ('ACCRUED_EXPENSE','ACCRUED_INCOME','PREPAID_EXPENSE');
CREATE TYPE "FinanceAccrualScheduleStatus" AS ENUM ('DRAFT','ACTIVE','COMPLETED','CANCELLED');
CREATE TYPE "FinanceAccrualRunStatus" AS ENUM ('DRAFT','APPROVED','POSTED','CANCELLED','REVERSED');

CREATE TABLE "FinanceAccrualSchedule" (
  "id" TEXT NOT NULL,
  "businessId" TEXT NOT NULL,
  "scheduleNumber" TEXT NOT NULL,
  "type" "FinanceAccrualScheduleType" NOT NULL,
  "status" "FinanceAccrualScheduleStatus" NOT NULL DEFAULT 'DRAFT',
  "name" TEXT NOT NULL,
  "description" TEXT,
  "totalAmount" DECIMAL(18,2) NOT NULL,
  "recognitionStartDate" TIMESTAMP(3) NOT NULL,
  "termMonths" INTEGER,
  "debitAccountId" TEXT NOT NULL,
  "debitAccountCodeSnapshot" TEXT NOT NULL,
  "debitAccountNameSnapshot" TEXT NOT NULL,
  "creditAccountId" TEXT NOT NULL,
  "creditAccountCodeSnapshot" TEXT NOT NULL,
  "creditAccountNameSnapshot" TEXT NOT NULL,
  "sourceJournalId" TEXT,
  "sourceJournalLineId" TEXT,
  "sourceJournalNumber" TEXT,
  "sourceDocumentType" TEXT,
  "sourceDocumentId" TEXT,
  "sourceDocumentNumber" TEXT,
  "dimensionSnapshot" JSONB,
  "activatedAt" TIMESTAMP(3),
  "activatedById" TEXT,
  "activatedByName" TEXT,
  "completedAt" TIMESTAMP(3),
  "cancelledAt" TIMESTAMP(3),
  "cancelledById" TEXT,
  "cancelledByName" TEXT,
  "cancelReason" TEXT,
  "version" INTEGER NOT NULL DEFAULT 1,
  "createdById" TEXT,
  "createdByName" TEXT,
  "updatedById" TEXT,
  "updatedByName" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "FAS_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "FinanceAccrualRun" (
  "id" TEXT NOT NULL,
  "businessId" TEXT NOT NULL,
  "accountingPeriodId" TEXT NOT NULL,
  "fiscalYearId" TEXT NOT NULL,
  "periodKeySnapshot" TEXT NOT NULL,
  "periodNameSnapshot" TEXT NOT NULL,
  "periodStartsAtSnapshot" TIMESTAMP(3) NOT NULL,
  "periodEndsAtSnapshot" TIMESTAMP(3) NOT NULL,
  "revision" INTEGER NOT NULL,
  "runNumber" TEXT NOT NULL,
  "status" "FinanceAccrualRunStatus" NOT NULL DEFAULT 'DRAFT',
  "lineCount" INTEGER NOT NULL DEFAULT 0,
  "totalRecognition" DECIMAL(18,2) NOT NULL DEFAULT 0,
  "calculationFingerprint" TEXT NOT NULL,
  "createdById" TEXT,
  "createdByName" TEXT,
  "approvedAt" TIMESTAMP(3),
  "approvedById" TEXT,
  "approvedByName" TEXT,
  "postedAt" TIMESTAMP(3),
  "postedById" TEXT,
  "postedByName" TEXT,
  "postedJournalId" TEXT,
  "postedJournalNumber" TEXT,
  "cancelledAt" TIMESTAMP(3),
  "cancelledById" TEXT,
  "cancelledByName" TEXT,
  "cancelReason" TEXT,
  "reversedAt" TIMESTAMP(3),
  "reversedById" TEXT,
  "reversedByName" TEXT,
  "reversalReason" TEXT,
  "reversalJournalId" TEXT,
  "reversalJournalNumber" TEXT,
  "version" INTEGER NOT NULL DEFAULT 1,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "FAR_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "FinanceAccrualRunLine" (
  "id" TEXT NOT NULL,
  "businessId" TEXT NOT NULL,
  "runId" TEXT NOT NULL,
  "scheduleId" TEXT NOT NULL,
  "scheduleNumberSnapshot" TEXT NOT NULL,
  "scheduleTypeSnapshot" "FinanceAccrualScheduleType" NOT NULL,
  "scheduleNameSnapshot" TEXT NOT NULL,
  "totalAmountSnapshot" DECIMAL(18,2) NOT NULL,
  "recognitionStartDateSnapshot" TIMESTAMP(3) NOT NULL,
  "termMonthsSnapshot" INTEGER,
  "debitAccountId" TEXT NOT NULL,
  "debitAccountCodeSnapshot" TEXT NOT NULL,
  "debitAccountNameSnapshot" TEXT NOT NULL,
  "creditAccountId" TEXT NOT NULL,
  "creditAccountCodeSnapshot" TEXT NOT NULL,
  "creditAccountNameSnapshot" TEXT NOT NULL,
  "openingRecognized" DECIMAL(18,2) NOT NULL,
  "recognitionAmount" DECIMAL(18,2) NOT NULL,
  "closingRecognized" DECIMAL(18,2) NOT NULL,
  "remainingAmount" DECIMAL(18,2) NOT NULL,
  "dimensionSnapshot" JSONB,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "FARL_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "FAS_business_number_key" ON "FinanceAccrualSchedule"("businessId","scheduleNumber");
CREATE INDEX "FAS_business_status_idx" ON "FinanceAccrualSchedule"("businessId","status");
CREATE INDEX "FAS_business_type_idx" ON "FinanceAccrualSchedule"("businessId","type");
CREATE INDEX "FAS_business_start_idx" ON "FinanceAccrualSchedule"("businessId","recognitionStartDate");
CREATE INDEX "FAS_business_source_line_idx" ON "FinanceAccrualSchedule"("businessId","sourceJournalLineId");
CREATE UNIQUE INDEX "FAR_business_number_key" ON "FinanceAccrualRun"("businessId","runNumber");
CREATE UNIQUE INDEX "FAR_business_period_revision_key" ON "FinanceAccrualRun"("businessId","accountingPeriodId","revision");
CREATE INDEX "FAR_business_status_idx" ON "FinanceAccrualRun"("businessId","status");
CREATE INDEX "FAR_business_period_idx" ON "FinanceAccrualRun"("businessId","accountingPeriodId");
CREATE INDEX "FAR_business_period_end_idx" ON "FinanceAccrualRun"("businessId","periodEndsAtSnapshot");
CREATE INDEX "FAR_posted_journal_idx" ON "FinanceAccrualRun"("postedJournalId");
CREATE UNIQUE INDEX "FARL_run_schedule_key" ON "FinanceAccrualRunLine"("runId","scheduleId");
CREATE INDEX "FARL_business_run_idx" ON "FinanceAccrualRunLine"("businessId","runId");
CREATE INDEX "FARL_business_schedule_idx" ON "FinanceAccrualRunLine"("businessId","scheduleId");

ALTER TABLE "FinanceAccrualSchedule" ADD CONSTRAINT "FAS_business_fkey" FOREIGN KEY ("businessId") REFERENCES "Business"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "FinanceAccrualSchedule" ADD CONSTRAINT "FAS_debit_fkey" FOREIGN KEY ("debitAccountId") REFERENCES "FinanceAccount"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "FinanceAccrualSchedule" ADD CONSTRAINT "FAS_credit_fkey" FOREIGN KEY ("creditAccountId") REFERENCES "FinanceAccount"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "FinanceAccrualSchedule" ADD CONSTRAINT "FAS_source_journal_fkey" FOREIGN KEY ("sourceJournalId") REFERENCES "FinanceJournal"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "FinanceAccrualSchedule" ADD CONSTRAINT "FAS_source_line_fkey" FOREIGN KEY ("sourceJournalLineId") REFERENCES "FinanceJournalLine"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "FinanceAccrualRun" ADD CONSTRAINT "FAR_business_fkey" FOREIGN KEY ("businessId") REFERENCES "Business"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "FinanceAccrualRun" ADD CONSTRAINT "FAR_period_fkey" FOREIGN KEY ("accountingPeriodId") REFERENCES "FinanceAccountingPeriod"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "FinanceAccrualRun" ADD CONSTRAINT "FAR_fiscal_year_fkey" FOREIGN KEY ("fiscalYearId") REFERENCES "FiscalYear"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "FinanceAccrualRun" ADD CONSTRAINT "FAR_post_journal_fkey" FOREIGN KEY ("postedJournalId") REFERENCES "FinanceJournal"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "FinanceAccrualRun" ADD CONSTRAINT "FAR_rev_journal_fkey" FOREIGN KEY ("reversalJournalId") REFERENCES "FinanceJournal"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "FinanceAccrualRunLine" ADD CONSTRAINT "FARL_business_fkey" FOREIGN KEY ("businessId") REFERENCES "Business"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "FinanceAccrualRunLine" ADD CONSTRAINT "FARL_run_fkey" FOREIGN KEY ("runId") REFERENCES "FinanceAccrualRun"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "FinanceAccrualRunLine" ADD CONSTRAINT "FARL_schedule_fkey" FOREIGN KEY ("scheduleId") REFERENCES "FinanceAccrualSchedule"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "FinanceAccrualRunLine" ADD CONSTRAINT "FARL_debit_fkey" FOREIGN KEY ("debitAccountId") REFERENCES "FinanceAccount"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "FinanceAccrualRunLine" ADD CONSTRAINT "FARL_credit_fkey" FOREIGN KEY ("creditAccountId") REFERENCES "FinanceAccount"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

COMMIT;
