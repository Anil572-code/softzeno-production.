-- SoftZeno Lane-C C-W3-B1A
-- Explicit Payroll -> Finance classification authority.
-- No statutory rates or deduction identities are inferred from names/codes.

BEGIN;

ALTER TYPE "WorkforceCompensationComponentType"
  ADD VALUE IF NOT EXISTS 'EMPLOYER_CONTRIBUTION';

ALTER TYPE "PayrollAdjustmentType"
  ADD VALUE IF NOT EXISTS 'EMPLOYER_CONTRIBUTION';

DO $$
BEGIN
  CREATE TYPE "WorkforcePayrollFinanceClassification" AS ENUM (
    'EARNING',
    'EMPLOYEE_INCOME_TAX',
    'EMPLOYEE_SSF',
    'EMPLOYEE_CIT',
    'OTHER_EMPLOYEE_DEDUCTION',
    'EMPLOYER_SSF',
    'EMPLOYER_CIT',
    'OTHER_EMPLOYER_CONTRIBUTION'
  );
EXCEPTION
  WHEN duplicate_object THEN NULL;
END
$$;

ALTER TABLE "WorkforceCompensationComponent"
  ADD COLUMN IF NOT EXISTS "financeClassification"
  "WorkforcePayrollFinanceClassification";

ALTER TABLE "PayrollRunAdjustment"
  ADD COLUMN IF NOT EXISTS "financeClassification"
  "WorkforcePayrollFinanceClassification";

-- The only historical classification that is semantically deterministic:
-- an EARNING remains an EARNING. Existing deductions are intentionally left
-- NULL and must be explicitly re-authored/classified before future payroll use.
UPDATE "WorkforceCompensationComponent"
SET "financeClassification" =
  'EARNING'::"WorkforcePayrollFinanceClassification"
WHERE "componentType" = 'EARNING'
  AND "financeClassification" IS NULL;

UPDATE "PayrollRunAdjustment"
SET "financeClassification" =
  'EARNING'::"WorkforcePayrollFinanceClassification"
WHERE "type" = 'EARNING'
  AND "financeClassification" IS NULL;

COMMIT;
