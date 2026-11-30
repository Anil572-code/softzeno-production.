-- SoftZeno Staff & Payroll COMP-B2
-- Product completion settings authority.
-- Additive only. No Payroll calculation/posting table is altered.

CREATE TABLE "WorkforceStaffPayrollSettings" (
    "businessId" TEXT NOT NULL,
    "reportDefaultDays" INTEGER NOT NULL DEFAULT 31,
    "leaveBalanceWarningThresholdDays" DECIMAL(8,2),
    "showEmployerContributionsOnPayslip" BOOLEAN NOT NULL DEFAULT true,
    "showAttendanceSummaryOnPayslip" BOOLEAN NOT NULL DEFAULT true,
    "compactPayrollReview" BOOLEAN NOT NULL DEFAULT true,
    "payslipFooterNote" TEXT,
    "version" INTEGER NOT NULL DEFAULT 1,
    "updatedByUserId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "WorkforceStaffPayrollSettings_pkey" PRIMARY KEY ("businessId")
);

ALTER TABLE "WorkforceStaffPayrollSettings"
  ADD CONSTRAINT "WorkforceStaffPayrollSettings_businessId_fkey"
  FOREIGN KEY ("businessId") REFERENCES "Business"("id")
  ON DELETE RESTRICT ON UPDATE CASCADE;
