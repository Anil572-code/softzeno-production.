-- Softzeno Lane C M10A3 Professional Ledger Architecture
-- Additive schema only. Existing Ledger balances/history are not rewritten.
BEGIN;

ALTER TYPE "LedgerAccountStatus" ADD VALUE IF NOT EXISTS 'Inactive';

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_type
    WHERE typname = 'LedgerTaxRegistrationType'
  ) THEN
    CREATE TYPE "LedgerTaxRegistrationType" AS ENUM ('NONE', 'PAN', 'VAT');
  END IF;
END
$$;

ALTER TABLE "LedgerAccount"
  ADD COLUMN IF NOT EXISTS "taxRegistrationType" "LedgerTaxRegistrationType" NOT NULL DEFAULT 'NONE',
  ADD COLUMN IF NOT EXISTS "creditDays" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS "version" INTEGER NOT NULL DEFAULT 1;

COMMIT;
