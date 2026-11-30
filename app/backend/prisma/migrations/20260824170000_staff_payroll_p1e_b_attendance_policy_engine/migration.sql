BEGIN;

ALTER TABLE "WorkforceStaffPayrollSettings"
  ADD COLUMN "attendancePolicyEnabled" BOOLEAN NOT NULL DEFAULT TRUE,
  ADD COLUMN "attendancePresentThresholdPercent" INTEGER NOT NULL DEFAULT 75,
  ADD COLUMN "attendanceMinimumPartialMinutes" INTEGER NOT NULL DEFAULT 60,
  ADD COLUMN "attendancePunchWindowBeforeMinutes" INTEGER NOT NULL DEFAULT 180,
  ADD COLUMN "attendancePunchWindowAfterMinutes" INTEGER NOT NULL DEFAULT 240,
  ADD COLUMN "attendanceAutoAbsentEnabled" BOOLEAN NOT NULL DEFAULT FALSE;

ALTER TABLE "WorkforceStaffPayrollSettings"
  ADD CONSTRAINT "WorkforceStaffPayrollSettings_attendancePresentThresholdPercent_check"
  CHECK (
    "attendancePresentThresholdPercent" >= 1
    AND "attendancePresentThresholdPercent" <= 100
  );

ALTER TABLE "WorkforceStaffPayrollSettings"
  ADD CONSTRAINT "WorkforceStaffPayrollSettings_attendanceMinimumPartialMinutes_check"
  CHECK (
    "attendanceMinimumPartialMinutes" >= 1
    AND "attendanceMinimumPartialMinutes" <= 720
  );

ALTER TABLE "WorkforceStaffPayrollSettings"
  ADD CONSTRAINT "WorkforceStaffPayrollSettings_attendancePunchWindowBeforeMinutes_check"
  CHECK (
    "attendancePunchWindowBeforeMinutes" >= 0
    AND "attendancePunchWindowBeforeMinutes" <= 720
  );

ALTER TABLE "WorkforceStaffPayrollSettings"
  ADD CONSTRAINT "WorkforceStaffPayrollSettings_attendancePunchWindowAfterMinutes_check"
  CHECK (
    "attendancePunchWindowAfterMinutes" >= 0
    AND "attendancePunchWindowAfterMinutes" <= 720
  );

COMMIT;
