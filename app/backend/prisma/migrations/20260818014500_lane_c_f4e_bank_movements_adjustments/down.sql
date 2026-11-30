BEGIN;

DROP TABLE IF EXISTS "FinanceBankMovement";
DROP INDEX IF EXISTS "CashMovement_businessId_financeBankMovementRequestId_key";
ALTER TABLE "CashMovement" DROP COLUMN IF EXISTS "financeBankMovementRequestId";
DROP TYPE IF EXISTS "FinanceBankMovementStatus";
DROP TYPE IF EXISTS "FinanceBankMovementType";

COMMIT;
