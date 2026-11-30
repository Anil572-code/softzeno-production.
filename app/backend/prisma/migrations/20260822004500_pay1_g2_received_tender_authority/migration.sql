-- PAY1-G2 received-tender authority completion
-- Additive structured settlement evidence only. Existing payment rows are not rewritten.
BEGIN;

ALTER TABLE "PaymentPart"
  ADD COLUMN "acceptanceProfileId" TEXT,
  ADD COLUMN "merchantReference" TEXT,
  ADD COLUMN "terminalReference" TEXT,
  ADD COLUMN "chequeDate" DATE,
  ADD COLUMN "chequeBranchName" TEXT;

CREATE INDEX "PaymentPart_acceptanceProfileId_idx"
  ON "PaymentPart"("acceptanceProfileId");

CREATE INDEX "PaymentPart_chequeDate_idx"
  ON "PaymentPart"("chequeDate");

COMMIT;
