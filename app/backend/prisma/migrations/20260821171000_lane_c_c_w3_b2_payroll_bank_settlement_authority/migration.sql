-- C-W3-B2 Payroll Bank Settlement Authority
-- Additive only. Existing Finance Bank Movement history is preserved.

ALTER TYPE "FinanceBankMovementType"
ADD VALUE IF NOT EXISTS 'PAYROLL_PAYMENT';

ALTER TABLE "FinanceBankMovement"
ADD COLUMN IF NOT EXISTS "sourcePayrollRunId" TEXT;

CREATE INDEX IF NOT EXISTS
"FinanceBankMovement_businessId_sourcePayrollRunId_status_idx"
ON "FinanceBankMovement"("businessId", "sourcePayrollRunId", "status");

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'FinanceBankMovement_sourcePayrollRunId_fkey'
  ) THEN
    ALTER TABLE "FinanceBankMovement"
    ADD CONSTRAINT "FinanceBankMovement_sourcePayrollRunId_fkey"
    FOREIGN KEY ("sourcePayrollRunId")
    REFERENCES "PayrollRun"("id")
    ON DELETE RESTRICT
    ON UPDATE CASCADE;
  END IF;
END
$$;
