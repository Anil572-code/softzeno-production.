-- PAY1-G3 governed Customer / Company / Staff POS credit authority.
-- Additive only: no historical receivable or payment row is rewritten.

CREATE TYPE "CustomerReceivablePartyKind" AS ENUM ('INDIVIDUAL', 'COMPANY');
CREATE TYPE "PosCreditPartyType" AS ENUM ('CUSTOMER', 'COMPANY', 'STAFF');

ALTER TABLE "LedgerAccount"
ADD COLUMN "customerReceivablePartyKind" "CustomerReceivablePartyKind";

ALTER TABLE "PaymentReceipt"
ADD COLUMN "creditPartyType" "PosCreditPartyType",
ADD COLUMN "creditPartyEntityId" TEXT,
ADD COLUMN "creditPartyDisplayName" TEXT,
ADD COLUMN "creditPartyReference" TEXT,
ADD COLUMN "creditPartyPanOrVat" TEXT,
ADD COLUMN "creditLimitSnapshot" DECIMAL(65,30),
ADD COLUMN "creditBalanceBefore" DECIMAL(65,30),
ADD COLUMN "creditAvailableBefore" DECIMAL(65,30),
ADD COLUMN "creditAppliedAmount" DECIMAL(65,30);

CREATE INDEX "PaymentReceipt_creditPartyType_idx"
ON "PaymentReceipt"("creditPartyType");

CREATE INDEX "PaymentReceipt_creditPartyEntityId_idx"
ON "PaymentReceipt"("creditPartyEntityId");
