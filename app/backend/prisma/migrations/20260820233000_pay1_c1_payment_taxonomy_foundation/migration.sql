-- PAY1-C1: additive payment taxonomy / compatibility foundation
-- No historical payment rows are rewritten or deleted.

ALTER TYPE "PaymentMethod" ADD VALUE IF NOT EXISTS 'DigitalPayment';
ALTER TYPE "PaymentMethod" ADD VALUE IF NOT EXISTS 'BankTransfer';
ALTER TYPE "PaymentMethod" ADD VALUE IF NOT EXISTS 'Cheque';

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_type
    WHERE typname = 'PaymentChannel'
  ) THEN
    CREATE TYPE "PaymentChannel" AS ENUM (
      'CashDrawer',
      'CardTerminal',
      'QR',
      'Wallet',
      'MobileBanking',
      'InternetBanking',
      'ConnectIPS',
      'ManualBankTransfer',
      'Cheque',
      'OtherElectronic',
      'Legacy'
    );
  END IF;
END
$$;

ALTER TABLE "PaymentPart"
  ADD COLUMN IF NOT EXISTS "channel" "PaymentChannel",
  ADD COLUMN IF NOT EXISTS "bankAccountId" TEXT;

CREATE INDEX IF NOT EXISTS "PaymentPart_channel_idx"
  ON "PaymentPart"("channel");

CREATE INDEX IF NOT EXISTS "PaymentPart_bankAccountId_idx"
  ON "PaymentPart"("bankAccountId");

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'PaymentPart_bankAccountId_fkey'
  ) THEN
    ALTER TABLE "PaymentPart"
      ADD CONSTRAINT "PaymentPart_bankAccountId_fkey"
      FOREIGN KEY ("bankAccountId")
      REFERENCES "FinanceBankAccount"("id")
      ON DELETE RESTRICT
      ON UPDATE CASCADE;
  END IF;
END
$$;
