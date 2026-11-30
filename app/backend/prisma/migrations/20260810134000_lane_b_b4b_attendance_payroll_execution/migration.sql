-- Lane B B4B: Attendance + Payroll execution + governed Finance handoff.
-- Additive only. No Finance/GL/payment tables are modified.

CREATE TYPE "WorkforceShiftStatus" AS ENUM ('ACTIVE', 'INACTIVE');
CREATE TYPE "WorkforceShiftAssignmentStatus" AS ENUM ('ACTIVE', 'INACTIVE');
CREATE TYPE "WorkforceAttendanceStatus" AS ENUM ('PRESENT', 'ABSENT', 'LEAVE', 'HOLIDAY', 'OFF_DAY', 'PARTIAL');
CREATE TYPE "WorkforceAttendanceSource" AS ENUM ('MANUAL', 'CLOCK_IMPORT', 'SYSTEM');
CREATE TYPE "WorkforceAttendanceCorrectionStatus" AS ENUM ('SUBMITTED', 'APPROVED', 'REJECTED', 'CANCELLED');
CREATE TYPE "PayrollPeriodStatus" AS ENUM ('OPEN', 'LOCKED', 'CLOSED');
CREATE TYPE "PayrollRunStatus" AS ENUM ('DRAFT', 'CALCULATED', 'SUBMITTED', 'APPROVED', 'REJECTED', 'CANCELLED', 'REVERSED');
CREATE TYPE "PayrollAdjustmentType" AS ENUM ('EARNING', 'DEDUCTION');
CREATE TYPE "PayrollPayslipStatus" AS ENUM ('ISSUED', 'VOIDED');
CREATE TYPE "PayrollFinanceHandoffStatus" AS ENUM ('READY', 'ACCEPTED', 'POSTED', 'FAILED', 'CANCELLED');

CREATE TABLE "WorkforceShiftDefinition" (
    "id" TEXT NOT NULL,
    "businessId" TEXT NOT NULL,
    "outletId" TEXT,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "startMinute" INTEGER NOT NULL,
    "endMinute" INTEGER NOT NULL,
    "breakMinutes" INTEGER NOT NULL DEFAULT 0,
    "lateGraceMinutes" INTEGER NOT NULL DEFAULT 0,
    "earlyGraceMinutes" INTEGER NOT NULL DEFAULT 0,
    "overtimeAfterMinutes" INTEGER,
    "status" "WorkforceShiftStatus" NOT NULL DEFAULT 'ACTIVE',
    "version" INTEGER NOT NULL DEFAULT 1,
    "createdByUserId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "WorkforceShiftDefinition_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "WorkforceShiftAssignment" (
    "id" TEXT NOT NULL,
    "businessId" TEXT NOT NULL,
    "employeeId" TEXT NOT NULL,
    "shiftId" TEXT NOT NULL,
    "outletId" TEXT,
    "effectiveFrom" TIMESTAMP(3) NOT NULL,
    "effectiveTo" TIMESTAMP(3),
    "status" "WorkforceShiftAssignmentStatus" NOT NULL DEFAULT 'ACTIVE',
    "version" INTEGER NOT NULL DEFAULT 1,
    "createdByUserId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "WorkforceShiftAssignment_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "WorkforceAttendanceRecord" (
    "id" TEXT NOT NULL,
    "businessId" TEXT NOT NULL,
    "employeeId" TEXT NOT NULL,
    "outletId" TEXT,
    "businessDate" TIMESTAMP(3) NOT NULL,
    "shiftAssignmentId" TEXT,
    "status" "WorkforceAttendanceStatus" NOT NULL,
    "source" "WorkforceAttendanceSource" NOT NULL DEFAULT 'MANUAL',
    "scheduledMinutes" INTEGER NOT NULL DEFAULT 0,
    "clockInAt" TIMESTAMP(3),
    "clockOutAt" TIMESTAMP(3),
    "regularMinutes" INTEGER NOT NULL DEFAULT 0,
    "overtimeMinutes" INTEGER NOT NULL DEFAULT 0,
    "lateMinutes" INTEGER NOT NULL DEFAULT 0,
    "earlyLeaveMinutes" INTEGER NOT NULL DEFAULT 0,
    "note" TEXT,
    "version" INTEGER NOT NULL DEFAULT 1,
    "updatedByUserId" TEXT,
    "payrollLockedAt" TIMESTAMP(3),
    "payrollLockedByRunId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "WorkforceAttendanceRecord_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "WorkforceAttendanceCorrection" (
    "id" TEXT NOT NULL,
    "businessId" TEXT NOT NULL,
    "attendanceRecordId" TEXT NOT NULL,
    "employeeId" TEXT NOT NULL,
    "proposedState" JSONB NOT NULL,
    "status" "WorkforceAttendanceCorrectionStatus" NOT NULL DEFAULT 'SUBMITTED',
    "reason" TEXT NOT NULL,
    "createdByUserId" TEXT NOT NULL,
    "approvedAt" TIMESTAMP(3),
    "approvedByUserId" TEXT,
    "rejectedAt" TIMESTAMP(3),
    "rejectedByUserId" TEXT,
    "decisionReason" TEXT,
    "makerCheckerOverride" BOOLEAN NOT NULL DEFAULT false,
    "makerCheckerOverrideReason" TEXT,
    "version" INTEGER NOT NULL DEFAULT 1,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "WorkforceAttendanceCorrection_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "PayrollPeriod" (
    "id" TEXT NOT NULL,
    "businessId" TEXT NOT NULL,
    "outletId" TEXT,
    "periodNumber" TEXT NOT NULL,
    "periodStart" TIMESTAMP(3) NOT NULL,
    "periodEnd" TIMESTAMP(3) NOT NULL,
    "payDate" TIMESTAMP(3) NOT NULL,
    "currency" TEXT NOT NULL DEFAULT 'NPR',
    "status" "PayrollPeriodStatus" NOT NULL DEFAULT 'OPEN',
    "version" INTEGER NOT NULL DEFAULT 1,
    "createdByUserId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "PayrollPeriod_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "PayrollRun" (
    "id" TEXT NOT NULL,
    "businessId" TEXT NOT NULL,
    "periodId" TEXT NOT NULL,
    "outletId" TEXT,
    "runNumber" TEXT NOT NULL,
    "revisionNo" INTEGER NOT NULL DEFAULT 1,
    "status" "PayrollRunStatus" NOT NULL DEFAULT 'DRAFT',
    "currency" TEXT NOT NULL DEFAULT 'NPR',
    "note" TEXT,
    "employeeCount" INTEGER NOT NULL DEFAULT 0,
    "basePayTotal" DECIMAL(18,4) NOT NULL DEFAULT 0,
    "recurringEarningsTotal" DECIMAL(18,4) NOT NULL DEFAULT 0,
    "adjustmentEarningsTotal" DECIMAL(18,4) NOT NULL DEFAULT 0,
    "grossEarningsTotal" DECIMAL(18,4) NOT NULL DEFAULT 0,
    "recurringDeductionsTotal" DECIMAL(18,4) NOT NULL DEFAULT 0,
    "adjustmentDeductionsTotal" DECIMAL(18,4) NOT NULL DEFAULT 0,
    "totalDeductions" DECIMAL(18,4) NOT NULL DEFAULT 0,
    "netPayTotal" DECIMAL(18,4) NOT NULL DEFAULT 0,
    "calculationFingerprint" TEXT,
    "calculatedAt" TIMESTAMP(3),
    "calculatedByUserId" TEXT,
    "submittedAt" TIMESTAMP(3),
    "submittedByUserId" TEXT,
    "approvedAt" TIMESTAMP(3),
    "approvedByUserId" TEXT,
    "rejectedAt" TIMESTAMP(3),
    "rejectedByUserId" TEXT,
    "cancelledAt" TIMESTAMP(3),
    "cancelledByUserId" TEXT,
    "reversedAt" TIMESTAMP(3),
    "reversedByUserId" TEXT,
    "decisionReason" TEXT,
    "makerCheckerOverride" BOOLEAN NOT NULL DEFAULT false,
    "makerCheckerOverrideReason" TEXT,
    "version" INTEGER NOT NULL DEFAULT 1,
    "createdByUserId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "PayrollRun_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "PayrollRunEmployee" (
    "id" TEXT NOT NULL,
    "businessId" TEXT NOT NULL,
    "payrollRunId" TEXT NOT NULL,
    "employeeId" TEXT NOT NULL,
    "employeeNumber" TEXT NOT NULL,
    "employeeName" TEXT NOT NULL,
    "department" TEXT,
    "designation" TEXT,
    "primaryOutletId" TEXT,
    "compensationRevisionId" TEXT NOT NULL,
    "salaryBasis" "WorkforceSalaryBasis" NOT NULL,
    "basePay" DECIMAL(18,4) NOT NULL,
    "recurringEarnings" DECIMAL(18,4) NOT NULL,
    "adjustmentEarnings" DECIMAL(18,4) NOT NULL,
    "grossEarnings" DECIMAL(18,4) NOT NULL,
    "recurringDeductions" DECIMAL(18,4) NOT NULL,
    "adjustmentDeductions" DECIMAL(18,4) NOT NULL,
    "totalDeductions" DECIMAL(18,4) NOT NULL,
    "netPay" DECIMAL(18,4) NOT NULL,
    "attendanceSnapshot" JSONB NOT NULL,
    "compensationSnapshot" JSONB NOT NULL,
    "componentSnapshot" JSONB NOT NULL,
    "calculationFingerprint" TEXT NOT NULL,
    "payslipNumber" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "PayrollRunEmployee_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "PayrollRunAdjustment" (
    "id" TEXT NOT NULL,
    "businessId" TEXT NOT NULL,
    "payrollRunId" TEXT NOT NULL,
    "employeeId" TEXT NOT NULL,
    "type" "PayrollAdjustmentType" NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "amount" DECIMAL(18,4) NOT NULL,
    "reason" TEXT NOT NULL,
    "createdByUserId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "PayrollRunAdjustment_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "PayrollPayslip" (
    "id" TEXT NOT NULL,
    "businessId" TEXT NOT NULL,
    "payrollRunId" TEXT NOT NULL,
    "payrollRunEmployeeId" TEXT NOT NULL,
    "employeeId" TEXT NOT NULL,
    "payslipNumber" TEXT NOT NULL,
    "status" "PayrollPayslipStatus" NOT NULL DEFAULT 'ISSUED',
    "periodStart" TIMESTAMP(3) NOT NULL,
    "periodEnd" TIMESTAMP(3) NOT NULL,
    "payDate" TIMESTAMP(3) NOT NULL,
    "currency" TEXT NOT NULL,
    "grossEarnings" DECIMAL(18,4) NOT NULL,
    "totalDeductions" DECIMAL(18,4) NOT NULL,
    "netPay" DECIMAL(18,4) NOT NULL,
    "snapshot" JSONB NOT NULL,
    "issuedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "voidedAt" TIMESTAMP(3),
    "voidReason" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "PayrollPayslip_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "PayrollFinanceHandoff" (
    "id" TEXT NOT NULL,
    "businessId" TEXT NOT NULL,
    "payrollRunId" TEXT NOT NULL,
    "status" "PayrollFinanceHandoffStatus" NOT NULL DEFAULT 'READY',
    "eventType" TEXT NOT NULL DEFAULT 'PAYROLL_POSTED',
    "sourceModule" TEXT NOT NULL DEFAULT 'PAYROLL',
    "payload" JSONB NOT NULL,
    "payloadFingerprint" TEXT NOT NULL,
    "readyAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "consumedAt" TIMESTAMP(3),
    "consumerReference" TEXT,
    "lastError" TEXT,
    "version" INTEGER NOT NULL DEFAULT 1,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "PayrollFinanceHandoff_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "PayrollSequence" (
    "id" TEXT NOT NULL,
    "businessId" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "periodKey" TEXT NOT NULL,
    "nextNumber" INTEGER NOT NULL DEFAULT 1,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "PayrollSequence_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "PayrollAuditEvent" (
    "id" TEXT NOT NULL,
    "businessId" TEXT NOT NULL,
    "entityType" TEXT NOT NULL,
    "entityId" TEXT NOT NULL,
    "action" TEXT NOT NULL,
    "actorUserId" TEXT,
    "reason" TEXT,
    "previousState" JSONB,
    "nextState" JSONB,
    "metadata" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "PayrollAuditEvent_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "WorkforceShiftDefinition_businessId_outletId_code_key"
ON "WorkforceShiftDefinition"("businessId", "outletId", "code");
CREATE INDEX "WorkforceShiftDefinition_businessId_status_idx"
ON "WorkforceShiftDefinition"("businessId", "status");
CREATE INDEX "WorkforceShiftDefinition_businessId_outletId_idx"
ON "WorkforceShiftDefinition"("businessId", "outletId");

CREATE INDEX "WorkforceShiftAssignment_businessId_employeeId_effectiveFrom_idx"
ON "WorkforceShiftAssignment"("businessId", "employeeId", "effectiveFrom");
CREATE INDEX "WorkforceShiftAssignment_businessId_shiftId_effectiveFrom_idx"
ON "WorkforceShiftAssignment"("businessId", "shiftId", "effectiveFrom");
CREATE INDEX "WorkforceShiftAssignment_businessId_outletId_effectiveFrom_idx"
ON "WorkforceShiftAssignment"("businessId", "outletId", "effectiveFrom");

CREATE UNIQUE INDEX "WorkforceAttendanceRecord_businessId_employeeId_businessDate_key"
ON "WorkforceAttendanceRecord"("businessId", "employeeId", "businessDate");
CREATE INDEX "WorkforceAttendanceRecord_businessId_businessDate_idx"
ON "WorkforceAttendanceRecord"("businessId", "businessDate");
CREATE INDEX "WorkforceAttendanceRecord_businessId_outletId_businessDate_idx"
ON "WorkforceAttendanceRecord"("businessId", "outletId", "businessDate");
CREATE INDEX "WorkforceAttendanceRecord_businessId_status_businessDate_idx"
ON "WorkforceAttendanceRecord"("businessId", "status", "businessDate");
CREATE INDEX "WorkforceAttendanceRecord_businessId_payrollLockedByRunId_idx"
ON "WorkforceAttendanceRecord"("businessId", "payrollLockedByRunId");

CREATE INDEX "WorkforceAttendanceCorrection_businessId_status_createdAt_idx"
ON "WorkforceAttendanceCorrection"("businessId", "status", "createdAt");
CREATE INDEX "WorkforceAttendanceCorrection_businessId_employeeId_createdAt_idx"
ON "WorkforceAttendanceCorrection"("businessId", "employeeId", "createdAt");
CREATE INDEX "WorkforceAttendanceCorrection_businessId_attendanceRecordId_idx"
ON "WorkforceAttendanceCorrection"("businessId", "attendanceRecordId");

CREATE UNIQUE INDEX "PayrollPeriod_businessId_periodNumber_key"
ON "PayrollPeriod"("businessId", "periodNumber");
CREATE INDEX "PayrollPeriod_businessId_periodStart_periodEnd_idx"
ON "PayrollPeriod"("businessId", "periodStart", "periodEnd");
CREATE INDEX "PayrollPeriod_businessId_outletId_status_idx"
ON "PayrollPeriod"("businessId", "outletId", "status");

CREATE UNIQUE INDEX "PayrollRun_businessId_runNumber_key"
ON "PayrollRun"("businessId", "runNumber");
CREATE UNIQUE INDEX "PayrollRun_businessId_periodId_revisionNo_key"
ON "PayrollRun"("businessId", "periodId", "revisionNo");
CREATE INDEX "PayrollRun_businessId_status_createdAt_idx"
ON "PayrollRun"("businessId", "status", "createdAt");
CREATE INDEX "PayrollRun_businessId_outletId_status_idx"
ON "PayrollRun"("businessId", "outletId", "status");

CREATE UNIQUE INDEX "PayrollRunEmployee_payrollRunId_employeeId_key"
ON "PayrollRunEmployee"("payrollRunId", "employeeId");
CREATE UNIQUE INDEX "PayrollRunEmployee_businessId_payslipNumber_key"
ON "PayrollRunEmployee"("businessId", "payslipNumber");
CREATE INDEX "PayrollRunEmployee_businessId_employeeId_createdAt_idx"
ON "PayrollRunEmployee"("businessId", "employeeId", "createdAt");
CREATE INDEX "PayrollRunEmployee_businessId_payrollRunId_idx"
ON "PayrollRunEmployee"("businessId", "payrollRunId");

CREATE INDEX "PayrollRunAdjustment_businessId_payrollRunId_employeeId_idx"
ON "PayrollRunAdjustment"("businessId", "payrollRunId", "employeeId");
CREATE INDEX "PayrollRunAdjustment_businessId_type_idx"
ON "PayrollRunAdjustment"("businessId", "type");

CREATE UNIQUE INDEX "PayrollPayslip_payrollRunEmployeeId_key"
ON "PayrollPayslip"("payrollRunEmployeeId");
CREATE UNIQUE INDEX "PayrollPayslip_businessId_payslipNumber_key"
ON "PayrollPayslip"("businessId", "payslipNumber");
CREATE INDEX "PayrollPayslip_businessId_employeeId_issuedAt_idx"
ON "PayrollPayslip"("businessId", "employeeId", "issuedAt");
CREATE INDEX "PayrollPayslip_businessId_payrollRunId_idx"
ON "PayrollPayslip"("businessId", "payrollRunId");

CREATE UNIQUE INDEX "PayrollFinanceHandoff_payrollRunId_key"
ON "PayrollFinanceHandoff"("payrollRunId");
CREATE INDEX "PayrollFinanceHandoff_businessId_status_readyAt_idx"
ON "PayrollFinanceHandoff"("businessId", "status", "readyAt");

CREATE UNIQUE INDEX "PayrollSequence_businessId_kind_periodKey_key"
ON "PayrollSequence"("businessId", "kind", "periodKey");

CREATE INDEX "PayrollAuditEvent_businessId_entityType_entityId_createdAt_idx"
ON "PayrollAuditEvent"("businessId", "entityType", "entityId", "createdAt");
CREATE INDEX "PayrollAuditEvent_businessId_action_createdAt_idx"
ON "PayrollAuditEvent"("businessId", "action", "createdAt");

ALTER TABLE "WorkforceShiftDefinition"
ADD CONSTRAINT "WorkforceShiftDefinition_businessId_fkey"
FOREIGN KEY ("businessId") REFERENCES "Business"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "WorkforceShiftDefinition"
ADD CONSTRAINT "WorkforceShiftDefinition_outletId_fkey"
FOREIGN KEY ("outletId") REFERENCES "Outlet"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "WorkforceShiftAssignment"
ADD CONSTRAINT "WorkforceShiftAssignment_businessId_fkey"
FOREIGN KEY ("businessId") REFERENCES "Business"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "WorkforceShiftAssignment"
ADD CONSTRAINT "WorkforceShiftAssignment_employeeId_fkey"
FOREIGN KEY ("employeeId") REFERENCES "WorkforceEmployee"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "WorkforceShiftAssignment"
ADD CONSTRAINT "WorkforceShiftAssignment_shiftId_fkey"
FOREIGN KEY ("shiftId") REFERENCES "WorkforceShiftDefinition"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "WorkforceShiftAssignment"
ADD CONSTRAINT "WorkforceShiftAssignment_outletId_fkey"
FOREIGN KEY ("outletId") REFERENCES "Outlet"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "WorkforceAttendanceRecord"
ADD CONSTRAINT "WorkforceAttendanceRecord_businessId_fkey"
FOREIGN KEY ("businessId") REFERENCES "Business"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "WorkforceAttendanceRecord"
ADD CONSTRAINT "WorkforceAttendanceRecord_employeeId_fkey"
FOREIGN KEY ("employeeId") REFERENCES "WorkforceEmployee"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "WorkforceAttendanceRecord"
ADD CONSTRAINT "WorkforceAttendanceRecord_outletId_fkey"
FOREIGN KEY ("outletId") REFERENCES "Outlet"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "WorkforceAttendanceRecord"
ADD CONSTRAINT "WorkforceAttendanceRecord_shiftAssignmentId_fkey"
FOREIGN KEY ("shiftAssignmentId") REFERENCES "WorkforceShiftAssignment"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "WorkforceAttendanceCorrection"
ADD CONSTRAINT "WorkforceAttendanceCorrection_businessId_fkey"
FOREIGN KEY ("businessId") REFERENCES "Business"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "WorkforceAttendanceCorrection"
ADD CONSTRAINT "WorkforceAttendanceCorrection_attendanceRecordId_fkey"
FOREIGN KEY ("attendanceRecordId") REFERENCES "WorkforceAttendanceRecord"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "WorkforceAttendanceCorrection"
ADD CONSTRAINT "WorkforceAttendanceCorrection_employeeId_fkey"
FOREIGN KEY ("employeeId") REFERENCES "WorkforceEmployee"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "PayrollPeriod"
ADD CONSTRAINT "PayrollPeriod_businessId_fkey"
FOREIGN KEY ("businessId") REFERENCES "Business"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "PayrollPeriod"
ADD CONSTRAINT "PayrollPeriod_outletId_fkey"
FOREIGN KEY ("outletId") REFERENCES "Outlet"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "PayrollRun"
ADD CONSTRAINT "PayrollRun_businessId_fkey"
FOREIGN KEY ("businessId") REFERENCES "Business"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "PayrollRun"
ADD CONSTRAINT "PayrollRun_periodId_fkey"
FOREIGN KEY ("periodId") REFERENCES "PayrollPeriod"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "PayrollRun"
ADD CONSTRAINT "PayrollRun_outletId_fkey"
FOREIGN KEY ("outletId") REFERENCES "Outlet"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "PayrollRunEmployee"
ADD CONSTRAINT "PayrollRunEmployee_businessId_fkey"
FOREIGN KEY ("businessId") REFERENCES "Business"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "PayrollRunEmployee"
ADD CONSTRAINT "PayrollRunEmployee_payrollRunId_fkey"
FOREIGN KEY ("payrollRunId") REFERENCES "PayrollRun"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "PayrollRunEmployee"
ADD CONSTRAINT "PayrollRunEmployee_employeeId_fkey"
FOREIGN KEY ("employeeId") REFERENCES "WorkforceEmployee"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "PayrollRunAdjustment"
ADD CONSTRAINT "PayrollRunAdjustment_businessId_fkey"
FOREIGN KEY ("businessId") REFERENCES "Business"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "PayrollRunAdjustment"
ADD CONSTRAINT "PayrollRunAdjustment_payrollRunId_fkey"
FOREIGN KEY ("payrollRunId") REFERENCES "PayrollRun"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "PayrollRunAdjustment"
ADD CONSTRAINT "PayrollRunAdjustment_employeeId_fkey"
FOREIGN KEY ("employeeId") REFERENCES "WorkforceEmployee"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "PayrollPayslip"
ADD CONSTRAINT "PayrollPayslip_businessId_fkey"
FOREIGN KEY ("businessId") REFERENCES "Business"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "PayrollPayslip"
ADD CONSTRAINT "PayrollPayslip_payrollRunId_fkey"
FOREIGN KEY ("payrollRunId") REFERENCES "PayrollRun"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "PayrollPayslip"
ADD CONSTRAINT "PayrollPayslip_payrollRunEmployeeId_fkey"
FOREIGN KEY ("payrollRunEmployeeId") REFERENCES "PayrollRunEmployee"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "PayrollPayslip"
ADD CONSTRAINT "PayrollPayslip_employeeId_fkey"
FOREIGN KEY ("employeeId") REFERENCES "WorkforceEmployee"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "PayrollFinanceHandoff"
ADD CONSTRAINT "PayrollFinanceHandoff_businessId_fkey"
FOREIGN KEY ("businessId") REFERENCES "Business"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "PayrollFinanceHandoff"
ADD CONSTRAINT "PayrollFinanceHandoff_payrollRunId_fkey"
FOREIGN KEY ("payrollRunId") REFERENCES "PayrollRun"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "PayrollSequence"
ADD CONSTRAINT "PayrollSequence_businessId_fkey"
FOREIGN KEY ("businessId") REFERENCES "Business"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "PayrollAuditEvent"
ADD CONSTRAINT "PayrollAuditEvent_businessId_fkey"
FOREIGN KEY ("businessId") REFERENCES "Business"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Hard database checks for values that must never be negative or structurally invalid.
ALTER TABLE "WorkforceShiftDefinition"
ADD CONSTRAINT "WorkforceShiftDefinition_minutes_check"
CHECK (
  "startMinute" BETWEEN 0 AND 1439
  AND "endMinute" BETWEEN 0 AND 1439
  AND "breakMinutes" >= 0
  AND "lateGraceMinutes" >= 0
  AND "earlyGraceMinutes" >= 0
  AND ("overtimeAfterMinutes" IS NULL OR "overtimeAfterMinutes" >= 0)
  AND "version" >= 1
);

ALTER TABLE "WorkforceAttendanceRecord"
ADD CONSTRAINT "WorkforceAttendanceRecord_minutes_check"
CHECK (
  "scheduledMinutes" >= 0
  AND "regularMinutes" >= 0
  AND "overtimeMinutes" >= 0
  AND "lateMinutes" >= 0
  AND "earlyLeaveMinutes" >= 0
  AND "version" >= 1
);

ALTER TABLE "PayrollPeriod"
ADD CONSTRAINT "PayrollPeriod_dates_check"
CHECK ("periodStart" <= "periodEnd" AND "version" >= 1);

ALTER TABLE "PayrollRun"
ADD CONSTRAINT "PayrollRun_amounts_check"
CHECK (
  "revisionNo" >= 1
  AND "employeeCount" >= 0
  AND "basePayTotal" >= 0
  AND "recurringEarningsTotal" >= 0
  AND "adjustmentEarningsTotal" >= 0
  AND "grossEarningsTotal" >= 0
  AND "recurringDeductionsTotal" >= 0
  AND "adjustmentDeductionsTotal" >= 0
  AND "totalDeductions" >= 0
  AND "netPayTotal" >= 0
  AND "version" >= 1
);

ALTER TABLE "PayrollRunEmployee"
ADD CONSTRAINT "PayrollRunEmployee_amounts_check"
CHECK (
  "basePay" >= 0
  AND "recurringEarnings" >= 0
  AND "adjustmentEarnings" >= 0
  AND "grossEarnings" >= 0
  AND "recurringDeductions" >= 0
  AND "adjustmentDeductions" >= 0
  AND "totalDeductions" >= 0
  AND "netPay" >= 0
);

ALTER TABLE "PayrollRunAdjustment"
ADD CONSTRAINT "PayrollRunAdjustment_amount_check"
CHECK ("amount" > 0);

ALTER TABLE "PayrollPayslip"
ADD CONSTRAINT "PayrollPayslip_amounts_check"
CHECK ("grossEarnings" >= 0 AND "totalDeductions" >= 0 AND "netPay" >= 0);

ALTER TABLE "PayrollFinanceHandoff"
ADD CONSTRAINT "PayrollFinanceHandoff_contract_check"
CHECK ("eventType" = 'PAYROLL_POSTED' AND "sourceModule" = 'PAYROLL' AND "version" >= 1);

ALTER TABLE "PayrollSequence"
ADD CONSTRAINT "PayrollSequence_nextNumber_check"
CHECK ("nextNumber" >= 1);
