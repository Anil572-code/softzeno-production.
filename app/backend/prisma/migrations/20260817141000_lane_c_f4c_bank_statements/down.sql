BEGIN;

ALTER TABLE "FinanceBankStatementLine"
DROP CONSTRAINT IF EXISTS "FinanceBankStatementLine_statementId_fkey";

ALTER TABLE "FinanceBankStatementLine"
DROP CONSTRAINT IF EXISTS "FinanceBankStatementLine_businessId_fkey";

ALTER TABLE "FinanceBankStatement"
DROP CONSTRAINT IF EXISTS "FinanceBankStatement_bankAccountId_fkey";

ALTER TABLE "FinanceBankStatement"
DROP CONSTRAINT IF EXISTS "FinanceBankStatement_businessId_fkey";

DROP TABLE IF EXISTS "FinanceBankStatementLine";
DROP TABLE IF EXISTS "FinanceBankStatement";

DROP TYPE IF EXISTS "FinanceBankStatementDirection";
DROP TYPE IF EXISTS "FinanceBankStatementSource";
DROP TYPE IF EXISTS "FinanceBankStatementStatus";

COMMIT;
