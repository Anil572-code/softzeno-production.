-- SoftZeno Staff / Roles COMP-B3
-- Optional canonical WorkforceEmployee <-> Staff Ledger integration and salary receivable recovery.
-- PartyLedgerIdentityLink remains the canonical identity bridge; this migration adds settlement evidence only.

CREATE TYPE "PayrollLedgerRecoveryStatus" AS ENUM (
  'PENDING','POSTED','REVERSAL_PENDING','RECONCILE_REQUIRED','FAILED','REVERSED'
);

CREATE TABLE "PayrollEmployeeLedgerRecovery" (
  "id" TEXT NOT NULL,
  "businessId" TEXT NOT NULL,
  "payrollRunId" TEXT NOT NULL,
  "payrollRunEmployeeId" TEXT NOT NULL,
  "employeeId" TEXT NOT NULL,
  "ledgerAccountId" TEXT NOT NULL,
  "identityLinkIdSnapshot" TEXT NOT NULL,
  "identityLinkVersionSnapshot" INTEGER NOT NULL,
  "recoveryNumber" TEXT NOT NULL,
  "status" "PayrollLedgerRecoveryStatus" NOT NULL DEFAULT 'PENDING',
  "currency" TEXT NOT NULL DEFAULT 'NPR',
  "amount" DECIMAL(18,2) NOT NULL,
  "employeeNetPaySnapshot" DECIMAL(18,2) NOT NULL,
  "ledgerBalanceBeforeSnapshot" DECIMAL(18,2) NOT NULL,
  "runAvailableBeforeSnapshot" DECIMAL(18,2) NOT NULL,
  "postingDate" TIMESTAMP(3) NOT NULL,
  "reason" TEXT NOT NULL,
  "idempotencyKey" TEXT NOT NULL,
  "employeeNumberSnapshot" TEXT NOT NULL,
  "employeeNameSnapshot" TEXT NOT NULL,
  "ledgerAccountCodeSnapshot" TEXT NOT NULL,
  "ledgerAccountNameSnapshot" TEXT NOT NULL,
  "ledgerEntryId" TEXT,
  "failureCompensationLedgerEntryId" TEXT,
  "accountingEventId" TEXT,
  "financeJournalId" TEXT,
  "reversalIdempotencyKey" TEXT,
  "reversalPostingDate" TIMESTAMP(3),
  "reversalLedgerEntryId" TEXT,
  "reversalAccountingEventId" TEXT,
  "reversalFinanceJournalId" TEXT,
  "failureMessage" TEXT,
  "reversalReason" TEXT,
  "reversedAt" TIMESTAMP(3),
  "reversedByUserId" TEXT,
  "version" INTEGER NOT NULL DEFAULT 1,
  "createdByUserId" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "PayrollEmployeeLedgerRecovery_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "PayrollEmployeeLedgerRecovery_businessId_recoveryNumber_key" ON "PayrollEmployeeLedgerRecovery"("businessId","recoveryNumber");
CREATE UNIQUE INDEX "PayrollEmployeeLedgerRecovery_businessId_idempotencyKey_key" ON "PayrollEmployeeLedgerRecovery"("businessId","idempotencyKey");
CREATE UNIQUE INDEX "PayrollEmployeeLedgerRecovery_ledgerEntryId_key" ON "PayrollEmployeeLedgerRecovery"("ledgerEntryId");
CREATE UNIQUE INDEX "PayrollEmployeeLedgerRecovery_failureCompensationLedgerEntryId_key" ON "PayrollEmployeeLedgerRecovery"("failureCompensationLedgerEntryId");
CREATE UNIQUE INDEX "PayrollEmployeeLedgerRecovery_accountingEventId_key" ON "PayrollEmployeeLedgerRecovery"("accountingEventId");
CREATE UNIQUE INDEX "PayrollEmployeeLedgerRecovery_financeJournalId_key" ON "PayrollEmployeeLedgerRecovery"("financeJournalId");
CREATE UNIQUE INDEX "PayrollEmployeeLedgerRecovery_reversalLedgerEntryId_key" ON "PayrollEmployeeLedgerRecovery"("reversalLedgerEntryId");
CREATE UNIQUE INDEX "PayrollEmployeeLedgerRecovery_reversalAccountingEventId_key" ON "PayrollEmployeeLedgerRecovery"("reversalAccountingEventId");
CREATE UNIQUE INDEX "PayrollEmployeeLedgerRecovery_reversalFinanceJournalId_key" ON "PayrollEmployeeLedgerRecovery"("reversalFinanceJournalId");
CREATE INDEX "PayrollEmployeeLedgerRecovery_businessId_payrollRunId_status_idx" ON "PayrollEmployeeLedgerRecovery"("businessId","payrollRunId","status");
CREATE INDEX "PayrollEmployeeLedgerRecovery_businessId_payrollRunEmployeeId_status_idx" ON "PayrollEmployeeLedgerRecovery"("businessId","payrollRunEmployeeId","status");
CREATE INDEX "PayrollEmployeeLedgerRecovery_businessId_employeeId_createdAt_idx" ON "PayrollEmployeeLedgerRecovery"("businessId","employeeId","createdAt");
CREATE INDEX "PayrollEmployeeLedgerRecovery_businessId_ledgerAccountId_createdAt_idx" ON "PayrollEmployeeLedgerRecovery"("businessId","ledgerAccountId","createdAt");

ALTER TABLE "PayrollEmployeeLedgerRecovery" ADD CONSTRAINT "PayrollEmployeeLedgerRecovery_businessId_fkey" FOREIGN KEY ("businessId") REFERENCES "Business"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "PayrollEmployeeLedgerRecovery" ADD CONSTRAINT "PayrollEmployeeLedgerRecovery_payrollRunId_fkey" FOREIGN KEY ("payrollRunId") REFERENCES "PayrollRun"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "PayrollEmployeeLedgerRecovery" ADD CONSTRAINT "PayrollEmployeeLedgerRecovery_payrollRunEmployeeId_fkey" FOREIGN KEY ("payrollRunEmployeeId") REFERENCES "PayrollRunEmployee"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "PayrollEmployeeLedgerRecovery" ADD CONSTRAINT "PayrollEmployeeLedgerRecovery_employeeId_fkey" FOREIGN KEY ("employeeId") REFERENCES "WorkforceEmployee"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "PayrollEmployeeLedgerRecovery" ADD CONSTRAINT "PayrollEmployeeLedgerRecovery_ledgerAccountId_fkey" FOREIGN KEY ("ledgerAccountId") REFERENCES "LedgerAccount"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
