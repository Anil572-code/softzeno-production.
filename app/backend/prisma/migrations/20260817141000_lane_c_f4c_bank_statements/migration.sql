BEGIN;

-- C-W1-F4C — Bank Statements + immutable statement lines
-- External bank evidence only. No GL posting and no historical settlement rewrite.

CREATE TYPE "FinanceBankStatementStatus" AS ENUM ('IMPORTED', 'VOIDED');
CREATE TYPE "FinanceBankStatementSource" AS ENUM ('CSV', 'MANUAL');
CREATE TYPE "FinanceBankStatementDirection" AS ENUM ('DEBIT', 'CREDIT');

CREATE TABLE "FinanceBankStatement" (
    "id" TEXT NOT NULL,
    "businessId" TEXT NOT NULL,
    "bankAccountId" TEXT NOT NULL,
    "statementNumber" TEXT NOT NULL,
    "source" "FinanceBankStatementSource" NOT NULL,
    "sourceFileName" TEXT,
    "sourceFileSha256" TEXT,
    "sourceFingerprint" TEXT NOT NULL,
    "periodStart" TIMESTAMP(3) NOT NULL,
    "periodEnd" TIMESTAMP(3) NOT NULL,
    "openingBalance" DECIMAL(18,2) NOT NULL,
    "closingBalance" DECIMAL(18,2) NOT NULL,
    "totalDebits" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "totalCredits" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "lineCount" INTEGER NOT NULL,
    "status" "FinanceBankStatementStatus" NOT NULL DEFAULT 'IMPORTED',
    "note" TEXT,
    "importedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "importedById" TEXT,
    "importedByName" TEXT,
    "voidedAt" TIMESTAMP(3),
    "voidedById" TEXT,
    "voidedByName" TEXT,
    "voidReason" TEXT,
    "version" INTEGER NOT NULL DEFAULT 1,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "FinanceBankStatement_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "FinanceBankStatement_period_check" CHECK ("periodEnd" >= "periodStart"),
    CONSTRAINT "FinanceBankStatement_line_count_check" CHECK ("lineCount" > 0),
    CONSTRAINT "FinanceBankStatement_balance_equation_check"
      CHECK ("closingBalance" = "openingBalance" + "totalCredits" - "totalDebits")
);

CREATE TABLE "FinanceBankStatementLine" (
    "id" TEXT NOT NULL,
    "businessId" TEXT NOT NULL,
    "statementId" TEXT NOT NULL,
    "lineNumber" INTEGER NOT NULL,
    "transactionDate" TIMESTAMP(3) NOT NULL,
    "valueDate" TIMESTAMP(3),
    "direction" "FinanceBankStatementDirection" NOT NULL,
    "amount" DECIMAL(18,2) NOT NULL,
    "description" TEXT NOT NULL,
    "reference" TEXT,
    "externalTransactionId" TEXT,
    "runningBalance" DECIMAL(18,2),
    "lineFingerprint" TEXT NOT NULL,
    "sourceRowNumber" INTEGER,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "FinanceBankStatementLine_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "FinanceBankStatementLine_amount_positive_check" CHECK ("amount" > 0),
    CONSTRAINT "FinanceBankStatementLine_line_number_check" CHECK ("lineNumber" > 0),
    CONSTRAINT "FinanceBankStatementLine_source_row_check" CHECK ("sourceRowNumber" IS NULL OR "sourceRowNumber" > 0)
);

CREATE UNIQUE INDEX "FinanceBankStatement_businessId_statementNumber_key"
ON "FinanceBankStatement"("businessId", "statementNumber");

CREATE UNIQUE INDEX "FinanceBankStatement_business_bank_fingerprint_key"
ON "FinanceBankStatement"("businessId", "bankAccountId", "sourceFingerprint");

CREATE INDEX "FinanceBankStatement_businessId_idx"
ON "FinanceBankStatement"("businessId");

CREATE INDEX "FinanceBankStatement_businessId_status_idx"
ON "FinanceBankStatement"("businessId", "status");

CREATE INDEX "FinanceBankStatement_business_bank_period_idx"
ON "FinanceBankStatement"("businessId", "bankAccountId", "periodStart", "periodEnd");

CREATE INDEX "FinanceBankStatement_bankAccountId_idx"
ON "FinanceBankStatement"("bankAccountId");

CREATE INDEX "FinanceBankStatement_sourceFileSha256_idx"
ON "FinanceBankStatement"("sourceFileSha256");

CREATE INDEX "FinanceBankStatement_period_idx"
ON "FinanceBankStatement"("periodStart", "periodEnd");

CREATE UNIQUE INDEX "FinanceBankStatementLine_statement_line_key"
ON "FinanceBankStatementLine"("statementId", "lineNumber");

CREATE INDEX "FinanceBankStatementLine_businessId_idx"
ON "FinanceBankStatementLine"("businessId");

CREATE INDEX "FinanceBankStatementLine_statementId_idx"
ON "FinanceBankStatementLine"("statementId");

CREATE INDEX "FinanceBankStatementLine_business_transactionDate_idx"
ON "FinanceBankStatementLine"("businessId", "transactionDate");

CREATE INDEX "FinanceBankStatementLine_externalTransactionId_idx"
ON "FinanceBankStatementLine"("externalTransactionId");

CREATE INDEX "FinanceBankStatementLine_lineFingerprint_idx"
ON "FinanceBankStatementLine"("lineFingerprint");

ALTER TABLE "FinanceBankStatement"
ADD CONSTRAINT "FinanceBankStatement_businessId_fkey"
FOREIGN KEY ("businessId")
REFERENCES "Business"("id")
ON DELETE RESTRICT
ON UPDATE CASCADE;

ALTER TABLE "FinanceBankStatement"
ADD CONSTRAINT "FinanceBankStatement_bankAccountId_fkey"
FOREIGN KEY ("bankAccountId")
REFERENCES "FinanceBankAccount"("id")
ON DELETE RESTRICT
ON UPDATE CASCADE;

ALTER TABLE "FinanceBankStatementLine"
ADD CONSTRAINT "FinanceBankStatementLine_businessId_fkey"
FOREIGN KEY ("businessId")
REFERENCES "Business"("id")
ON DELETE RESTRICT
ON UPDATE CASCADE;

ALTER TABLE "FinanceBankStatementLine"
ADD CONSTRAINT "FinanceBankStatementLine_statementId_fkey"
FOREIGN KEY ("statementId")
REFERENCES "FinanceBankStatement"("id")
ON DELETE RESTRICT
ON UPDATE CASCADE;

COMMIT;
