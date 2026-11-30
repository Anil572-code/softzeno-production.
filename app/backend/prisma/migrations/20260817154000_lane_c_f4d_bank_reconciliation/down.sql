BEGIN;

DROP TABLE IF EXISTS "FinanceBankReconciliationJournalAllocation";
DROP TABLE IF EXISTS "FinanceBankReconciliationStatementAllocation";
DROP TABLE IF EXISTS "FinanceBankReconciliationMatch";
DROP TABLE IF EXISTS "FinanceBankReconciliation";

DROP TYPE IF EXISTS "FinanceBankReconciliationConfidence";
DROP TYPE IF EXISTS "FinanceBankReconciliationMatchType";
DROP TYPE IF EXISTS "FinanceBankReconciliationMatchStatus";
DROP TYPE IF EXISTS "FinanceBankReconciliationStatus";

COMMIT;
