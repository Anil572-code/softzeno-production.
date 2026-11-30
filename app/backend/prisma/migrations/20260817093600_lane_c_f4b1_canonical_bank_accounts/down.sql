BEGIN;

ALTER TABLE "PaymentSettlementBatch"
DROP CONSTRAINT IF EXISTS "PaymentSettlementBatch_bankAccountId_fkey";

ALTER TABLE "PaymentSettlementBatch"
DROP COLUMN IF EXISTS "bankAccountId";

DROP TABLE IF EXISTS "FinanceBankAccount";

DROP TYPE IF EXISTS "FinanceBankAccountType";
DROP TYPE IF EXISTS "FinanceBankAccountStatus";

COMMIT;
