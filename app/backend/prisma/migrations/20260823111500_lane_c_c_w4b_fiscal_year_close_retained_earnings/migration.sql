-- Lane-C C-W4B
-- Fiscal Year Close + Retained Earnings Authority
-- Add a semantic journal type for system-generated year-end closing entries.

ALTER TYPE "FinanceJournalType" ADD VALUE IF NOT EXISTS 'CLOSING';
