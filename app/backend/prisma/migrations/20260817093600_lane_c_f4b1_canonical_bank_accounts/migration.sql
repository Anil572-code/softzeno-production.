BEGIN;

-- C-W1-F4B1 — Canonical Bank Account foundation
-- Additive only. Historical PaymentSettlementBatch rows remain unlinked.

CREATE TYPE "FinanceBankAccountStatus" AS ENUM ('ACTIVE', 'INACTIVE', 'ARCHIVED');
CREATE TYPE "FinanceBankAccountType" AS ENUM ('CURRENT', 'SAVINGS', 'WALLET', 'OTHER');

CREATE TABLE "FinanceBankAccount" (
    "id" TEXT NOT NULL,
    "businessId" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "bankName" TEXT NOT NULL,
    "accountName" TEXT NOT NULL,
    "accountNumber" TEXT,
    "branchName" TEXT,
    "accountType" "FinanceBankAccountType" NOT NULL DEFAULT 'CURRENT',
    "currency" TEXT NOT NULL DEFAULT 'NPR',
    "financeControlAccountId" TEXT NOT NULL,
    "isPrimary" BOOLEAN NOT NULL DEFAULT false,
    "status" "FinanceBankAccountStatus" NOT NULL DEFAULT 'ACTIVE',
    "note" TEXT,
    "archivedAt" TIMESTAMP(3),
    "archivedReason" TEXT,
    "version" INTEGER NOT NULL DEFAULT 1,
    "createdById" TEXT,
    "createdByName" TEXT,
    "updatedById" TEXT,
    "updatedByName" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "FinanceBankAccount_pkey" PRIMARY KEY ("id")
);

ALTER TABLE "PaymentSettlementBatch"
ADD COLUMN "bankAccountId" TEXT;

CREATE UNIQUE INDEX "FinanceBankAccount_businessId_code_key"
ON "FinanceBankAccount"("businessId", "code");

CREATE UNIQUE INDEX "FinanceBankAccount_one_primary_active_key"
ON "FinanceBankAccount"("businessId")
WHERE "isPrimary" = true AND "status" = 'ACTIVE';

CREATE INDEX "FinanceBankAccount_businessId_idx"
ON "FinanceBankAccount"("businessId");

CREATE INDEX "FinanceBankAccount_businessId_status_idx"
ON "FinanceBankAccount"("businessId", "status");

CREATE INDEX "FinanceBankAccount_businessId_isPrimary_idx"
ON "FinanceBankAccount"("businessId", "isPrimary");

CREATE INDEX "FinanceBankAccount_financeControlAccountId_idx"
ON "FinanceBankAccount"("financeControlAccountId");

CREATE INDEX "FinanceBankAccount_bankName_idx"
ON "FinanceBankAccount"("bankName");

CREATE INDEX "FinanceBankAccount_accountNumber_idx"
ON "FinanceBankAccount"("accountNumber");

CREATE INDEX "PaymentSettlementBatch_bankAccountId_idx"
ON "PaymentSettlementBatch"("bankAccountId");

ALTER TABLE "FinanceBankAccount"
ADD CONSTRAINT "FinanceBankAccount_businessId_fkey"
FOREIGN KEY ("businessId")
REFERENCES "Business"("id")
ON DELETE RESTRICT
ON UPDATE CASCADE;

ALTER TABLE "FinanceBankAccount"
ADD CONSTRAINT "FinanceBankAccount_financeControlAccountId_fkey"
FOREIGN KEY ("financeControlAccountId")
REFERENCES "FinanceAccount"("id")
ON DELETE RESTRICT
ON UPDATE CASCADE;

ALTER TABLE "PaymentSettlementBatch"
ADD CONSTRAINT "PaymentSettlementBatch_bankAccountId_fkey"
FOREIGN KEY ("bankAccountId")
REFERENCES "FinanceBankAccount"("id")
ON DELETE RESTRICT
ON UPDATE CASCADE;

COMMIT;
