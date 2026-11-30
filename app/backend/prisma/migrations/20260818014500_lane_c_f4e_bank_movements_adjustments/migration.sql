BEGIN;

CREATE TYPE "FinanceBankMovementType" AS ENUM (
  'CASH_DEPOSIT',
  'CASH_WITHDRAWAL',
  'BANK_TRANSFER',
  'BANK_CHARGE',
  'BANK_INTEREST'
);

CREATE TYPE "FinanceBankMovementStatus" AS ENUM (
  'PENDING',
  'POSTED',
  'FAILED',
  'REVERSED'
);

ALTER TABLE "CashMovement"
  ADD COLUMN "financeBankMovementRequestId" TEXT;

CREATE UNIQUE INDEX "CashMovement_businessId_financeBankMovementRequestId_key"
  ON "CashMovement"("businessId", "financeBankMovementRequestId");

CREATE TABLE "FinanceBankMovement" (
  "id" TEXT NOT NULL,
  "businessId" TEXT NOT NULL,
  "movementNumber" TEXT NOT NULL,
  "type" "FinanceBankMovementType" NOT NULL,
  "status" "FinanceBankMovementStatus" NOT NULL DEFAULT 'PENDING',
  "idempotencyKey" TEXT NOT NULL,
  "sourceCashMovementId" TEXT,
  "fromBankAccountId" TEXT,
  "toBankAccountId" TEXT,
  "amount" DECIMAL(18,2) NOT NULL,
  "referenceNumber" TEXT,
  "note" TEXT,
  "businessDate" TIMESTAMP(3) NOT NULL,
  "postingDate" TIMESTAMP(3) NOT NULL,
  "accountingEventId" TEXT,
  "financeJournalId" TEXT,
  "reversalOfId" TEXT,
  "failureCode" TEXT,
  "failureMessage" TEXT,
  "createdById" TEXT,
  "createdByName" TEXT,
  "reversedAt" TIMESTAMP(3),
  "reversedById" TEXT,
  "reversedByName" TEXT,
  "reversalReason" TEXT,
  "version" INTEGER NOT NULL DEFAULT 1,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "FinanceBankMovement_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "FinanceBankMovement_amount_positive_check" CHECK ("amount" > 0),
  CONSTRAINT "FinanceBankMovement_version_check" CHECK ("version" > 0),
  CONSTRAINT "FinanceBankMovement_bank_path_check" CHECK (
    "fromBankAccountId" IS NULL OR
    "toBankAccountId" IS NULL OR
    "fromBankAccountId" <> "toBankAccountId"
  )
);

CREATE UNIQUE INDEX "FinanceBankMovement_businessId_movementNumber_key"
  ON "FinanceBankMovement"("businessId", "movementNumber");

CREATE UNIQUE INDEX "FinanceBankMovement_businessId_idempotencyKey_key"
  ON "FinanceBankMovement"("businessId", "idempotencyKey");

CREATE UNIQUE INDEX "FinanceBankMovement_sourceCashMovementId_key"
  ON "FinanceBankMovement"("sourceCashMovementId");

CREATE UNIQUE INDEX "FinanceBankMovement_accountingEventId_key"
  ON "FinanceBankMovement"("accountingEventId");

CREATE UNIQUE INDEX "FinanceBankMovement_financeJournalId_key"
  ON "FinanceBankMovement"("financeJournalId");

CREATE UNIQUE INDEX "FinanceBankMovement_reversalOfId_key"
  ON "FinanceBankMovement"("reversalOfId");

CREATE INDEX "FinanceBankMovement_businessId_idx"
  ON "FinanceBankMovement"("businessId");

CREATE INDEX "FinanceBankMovement_businessId_status_idx"
  ON "FinanceBankMovement"("businessId", "status");

CREATE INDEX "FinanceBankMovement_businessId_type_postingDate_idx"
  ON "FinanceBankMovement"("businessId", "type", "postingDate");

CREATE INDEX "FinanceBankMovement_fromBankAccountId_idx"
  ON "FinanceBankMovement"("fromBankAccountId");

CREATE INDEX "FinanceBankMovement_toBankAccountId_idx"
  ON "FinanceBankMovement"("toBankAccountId");

CREATE INDEX "FinanceBankMovement_postingDate_idx"
  ON "FinanceBankMovement"("postingDate");

ALTER TABLE "FinanceBankMovement"
  ADD CONSTRAINT "FinanceBankMovement_businessId_fkey"
  FOREIGN KEY ("businessId") REFERENCES "Business"("id")
  ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "FinanceBankMovement"
  ADD CONSTRAINT "FinanceBankMovement_sourceCashMovementId_fkey"
  FOREIGN KEY ("sourceCashMovementId") REFERENCES "CashMovement"("id")
  ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "FinanceBankMovement"
  ADD CONSTRAINT "FinanceBankMovement_fromBankAccountId_fkey"
  FOREIGN KEY ("fromBankAccountId") REFERENCES "FinanceBankAccount"("id")
  ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "FinanceBankMovement"
  ADD CONSTRAINT "FinanceBankMovement_toBankAccountId_fkey"
  FOREIGN KEY ("toBankAccountId") REFERENCES "FinanceBankAccount"("id")
  ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "FinanceBankMovement"
  ADD CONSTRAINT "FinanceBankMovement_reversalOfId_fkey"
  FOREIGN KEY ("reversalOfId") REFERENCES "FinanceBankMovement"("id")
  ON DELETE RESTRICT ON UPDATE CASCADE;

COMMIT;
