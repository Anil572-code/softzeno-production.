BEGIN;

CREATE TYPE "PayrollEmployeeBalanceType" AS ENUM (
  'ADVANCE',
  'LOAN',
  'RECOVERABLE_EXPENSE',
  'OTHER'
);

CREATE TYPE "PayrollEmployeeBalanceStatus" AS ENUM (
  'ACTIVE',
  'SETTLED',
  'REVERSED'
);

CREATE TYPE "PayrollEmployeeBalanceMovementType" AS ENUM (
  'OPENING',
  'PAYROLL_RECOVERY',
  'REVERSAL'
);

CREATE TYPE "PayrollEmployeeBalanceMovementStatus" AS ENUM (
  'POSTED',
  'REVERSED'
);

CREATE TABLE "PayrollEmployeeBalance" (
  "id" TEXT NOT NULL,
  "businessId" TEXT NOT NULL,
  "employeeId" TEXT NOT NULL,
  "balanceNumber" TEXT NOT NULL,
  "type" "PayrollEmployeeBalanceType" NOT NULL,
  "status" "PayrollEmployeeBalanceStatus" NOT NULL DEFAULT 'ACTIVE',
  "currency" TEXT NOT NULL DEFAULT 'NPR',
  "originalAmount" DECIMAL(18,2) NOT NULL,
  "outstandingAmount" DECIMAL(18,2) NOT NULL,
  "openedDate" TIMESTAMP(3) NOT NULL,
  "referenceNumber" TEXT NOT NULL,
  "reason" TEXT NOT NULL,
  "note" TEXT,
  "idempotencyKey" TEXT NOT NULL,
  "version" INTEGER NOT NULL DEFAULT 1,
  "createdByUserId" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  "reversedAt" TIMESTAMP(3),
  "reversedByUserId" TEXT,
  "reversalReason" TEXT,

  CONSTRAINT "PayrollEmployeeBalance_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "PayrollEmployeeBalanceMovement" (
  "id" TEXT NOT NULL,
  "businessId" TEXT NOT NULL,
  "balanceId" TEXT NOT NULL,
  "employeeId" TEXT NOT NULL,
  "payrollRunId" TEXT,
  "payrollRunEmployeeId" TEXT,
  "movementNumber" TEXT NOT NULL,
  "type" "PayrollEmployeeBalanceMovementType" NOT NULL,
  "status" "PayrollEmployeeBalanceMovementStatus" NOT NULL DEFAULT 'POSTED',
  "currency" TEXT NOT NULL DEFAULT 'NPR',
  "amount" DECIMAL(18,2) NOT NULL,
  "postingDate" TIMESTAMP(3) NOT NULL,
  "referenceNumber" TEXT NOT NULL,
  "reason" TEXT NOT NULL,
  "idempotencyKey" TEXT NOT NULL,
  "reversalOfId" TEXT,
  "version" INTEGER NOT NULL DEFAULT 1,
  "createdByUserId" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "reversedAt" TIMESTAMP(3),
  "reversedByUserId" TEXT,
  "reversalReason" TEXT,

  CONSTRAINT "PayrollEmployeeBalanceMovement_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "PayrollEmployeeBalance_businessId_balanceNumber_key"
  ON "PayrollEmployeeBalance"("businessId", "balanceNumber");

CREATE UNIQUE INDEX "PayrollEmployeeBalance_businessId_idempotencyKey_key"
  ON "PayrollEmployeeBalance"("businessId", "idempotencyKey");

CREATE INDEX "PayrollEmployeeBalance_businessId_employeeId_status_openedDate_idx"
  ON "PayrollEmployeeBalance"("businessId", "employeeId", "status", "openedDate");

CREATE INDEX "PayrollEmployeeBalance_businessId_type_status_idx"
  ON "PayrollEmployeeBalance"("businessId", "type", "status");

CREATE UNIQUE INDEX "PayrollEmployeeBalanceMovement_businessId_movementNumber_key"
  ON "PayrollEmployeeBalanceMovement"("businessId", "movementNumber");

CREATE UNIQUE INDEX "PayrollEmployeeBalanceMovement_businessId_idempotencyKey_key"
  ON "PayrollEmployeeBalanceMovement"("businessId", "idempotencyKey");

CREATE UNIQUE INDEX "PayrollEmployeeBalanceMovement_reversalOfId_key"
  ON "PayrollEmployeeBalanceMovement"("reversalOfId");

CREATE INDEX "PayrollEmployeeBalanceMovement_businessId_balanceId_status_postingDate_idx"
  ON "PayrollEmployeeBalanceMovement"("businessId", "balanceId", "status", "postingDate");

CREATE INDEX "PayrollEmployeeBalanceMovement_businessId_employeeId_type_status_idx"
  ON "PayrollEmployeeBalanceMovement"("businessId", "employeeId", "type", "status");

CREATE INDEX "PayrollEmployeeBalanceMovement_businessId_payrollRunId_type_status_idx"
  ON "PayrollEmployeeBalanceMovement"("businessId", "payrollRunId", "type", "status");

ALTER TABLE "PayrollEmployeeBalance"
  ADD CONSTRAINT "PayrollEmployeeBalance_businessId_fkey"
  FOREIGN KEY ("businessId") REFERENCES "Business"("id")
  ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "PayrollEmployeeBalance"
  ADD CONSTRAINT "PayrollEmployeeBalance_employeeId_fkey"
  FOREIGN KEY ("employeeId") REFERENCES "WorkforceEmployee"("id")
  ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "PayrollEmployeeBalanceMovement"
  ADD CONSTRAINT "PayrollEmployeeBalanceMovement_businessId_fkey"
  FOREIGN KEY ("businessId") REFERENCES "Business"("id")
  ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "PayrollEmployeeBalanceMovement"
  ADD CONSTRAINT "PayrollEmployeeBalanceMovement_balanceId_fkey"
  FOREIGN KEY ("balanceId") REFERENCES "PayrollEmployeeBalance"("id")
  ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "PayrollEmployeeBalanceMovement"
  ADD CONSTRAINT "PayrollEmployeeBalanceMovement_employeeId_fkey"
  FOREIGN KEY ("employeeId") REFERENCES "WorkforceEmployee"("id")
  ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "PayrollEmployeeBalanceMovement"
  ADD CONSTRAINT "PayrollEmployeeBalanceMovement_payrollRunId_fkey"
  FOREIGN KEY ("payrollRunId") REFERENCES "PayrollRun"("id")
  ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "PayrollEmployeeBalanceMovement"
  ADD CONSTRAINT "PayrollEmployeeBalanceMovement_payrollRunEmployeeId_fkey"
  FOREIGN KEY ("payrollRunEmployeeId") REFERENCES "PayrollRunEmployee"("id")
  ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "PayrollEmployeeBalanceMovement"
  ADD CONSTRAINT "PayrollEmployeeBalanceMovement_reversalOfId_fkey"
  FOREIGN KEY ("reversalOfId") REFERENCES "PayrollEmployeeBalanceMovement"("id")
  ON DELETE RESTRICT ON UPDATE CASCADE;

COMMIT;
