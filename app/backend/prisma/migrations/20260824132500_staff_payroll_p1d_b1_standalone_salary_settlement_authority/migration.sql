BEGIN;

CREATE TYPE "PayrollStandaloneSettlementMethod" AS ENUM ('BANK_TRANSFER','CASH','CHEQUE','OTHER');
CREATE TYPE "PayrollStandaloneSettlementStatus" AS ENUM ('POSTED','REVERSED');

CREATE TABLE "PayrollStandaloneSettlement" (
  "id" TEXT NOT NULL,
  "businessId" TEXT NOT NULL,
  "payrollRunId" TEXT NOT NULL,
  "settlementNumber" TEXT NOT NULL,
  "status" "PayrollStandaloneSettlementStatus" NOT NULL DEFAULT 'POSTED',
  "method" "PayrollStandaloneSettlementMethod" NOT NULL,
  "currency" TEXT NOT NULL DEFAULT 'NPR',
  "amount" DECIMAL(18,2) NOT NULL,
  "postingDate" TIMESTAMP(3) NOT NULL,
  "referenceNumber" TEXT NOT NULL,
  "accountLabel" TEXT,
  "note" TEXT,
  "idempotencyKey" TEXT NOT NULL,
  "reversalOfId" TEXT,
  "version" INTEGER NOT NULL DEFAULT 1,
  "createdByUserId" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "reversedAt" TIMESTAMP(3),
  "reversedByUserId" TEXT,
  "reversalReason" TEXT,
  CONSTRAINT "PayrollStandaloneSettlement_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "PayrollStandaloneSettlement_businessId_settlementNumber_key" ON "PayrollStandaloneSettlement"("businessId","settlementNumber");
CREATE UNIQUE INDEX "PayrollStandaloneSettlement_businessId_idempotencyKey_key" ON "PayrollStandaloneSettlement"("businessId","idempotencyKey");
CREATE UNIQUE INDEX "PayrollStandaloneSettlement_reversalOfId_key" ON "PayrollStandaloneSettlement"("reversalOfId");
CREATE INDEX "PayrollStandaloneSettlement_businessId_payrollRunId_status_postingDate_idx" ON "PayrollStandaloneSettlement"("businessId","payrollRunId","status","postingDate");
CREATE INDEX "PayrollStandaloneSettlement_businessId_createdAt_idx" ON "PayrollStandaloneSettlement"("businessId","createdAt");
ALTER TABLE "PayrollStandaloneSettlement" ADD CONSTRAINT "PayrollStandaloneSettlement_businessId_fkey" FOREIGN KEY ("businessId") REFERENCES "Business"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "PayrollStandaloneSettlement" ADD CONSTRAINT "PayrollStandaloneSettlement_payrollRunId_fkey" FOREIGN KEY ("payrollRunId") REFERENCES "PayrollRun"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "PayrollStandaloneSettlement" ADD CONSTRAINT "PayrollStandaloneSettlement_reversalOfId_fkey" FOREIGN KEY ("reversalOfId") REFERENCES "PayrollStandaloneSettlement"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

COMMIT;
