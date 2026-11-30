-- C-W3-B3 Payroll Reversal / Correction / Adjustment Authority
-- Additive only. No historical Payroll or Finance rows are rewritten.

ALTER TYPE "PayrollFinanceHandoffStatus"
ADD VALUE IF NOT EXISTS 'REVERSED';

ALTER TABLE "PayrollRun"
ADD COLUMN IF NOT EXISTS "correctionOfRunId" TEXT;

CREATE UNIQUE INDEX IF NOT EXISTS "PayrollRun_correctionOfRunId_key"
ON "PayrollRun"("correctionOfRunId");

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'PayrollRun_correctionOfRunId_fkey'
  ) THEN
    ALTER TABLE "PayrollRun"
    ADD CONSTRAINT "PayrollRun_correctionOfRunId_fkey"
    FOREIGN KEY ("correctionOfRunId")
    REFERENCES "PayrollRun"("id")
    ON DELETE RESTRICT
    ON UPDATE CASCADE;
  END IF;
END
$$;
