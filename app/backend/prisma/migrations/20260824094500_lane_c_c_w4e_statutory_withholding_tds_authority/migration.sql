-- Lane-C C-W4E — Statutory Withholding / TDS Finance Authority
BEGIN;
CREATE TYPE "FinanceWithholdingTaxDirection" AS ENUM ('PAYABLE','RECEIVABLE');
CREATE TYPE "FinanceWithholdingTaxEntryStatus" AS ENUM ('DRAFT','ACTIVE','SETTLED','CANCELLED');
CREATE TYPE "FinanceWithholdingTaxSettlementStatus" AS ENUM ('DRAFT','APPROVED','POSTED','CANCELLED','REVERSED');
CREATE TABLE "FinanceWithholdingTaxProfile" (
 "id" TEXT NOT NULL,"businessId" TEXT NOT NULL,"payableAccountId" TEXT,"receivableAccountId" TEXT,"isActive" BOOLEAN NOT NULL DEFAULT true,"version" INTEGER NOT NULL DEFAULT 1,"updatedById" TEXT,"updatedByName" TEXT,"createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,"updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,CONSTRAINT "FinanceWithholdingTaxProfile_pkey" PRIMARY KEY ("id")
);
CREATE TABLE "FinanceWithholdingTaxEntry" (
 "id" TEXT NOT NULL,"businessId" TEXT NOT NULL,"entryNumber" TEXT NOT NULL,"direction" "FinanceWithholdingTaxDirection" NOT NULL,"status" "FinanceWithholdingTaxEntryStatus" NOT NULL DEFAULT 'DRAFT',"sourceJournalId" TEXT NOT NULL,"sourceJournalLineId" TEXT NOT NULL,"sourceJournalNumber" TEXT NOT NULL,"sourceDocumentNumber" TEXT,"sourcePostingDate" TIMESTAMP(3) NOT NULL,"taxCode" TEXT NOT NULL,"taxableBase" DECIMAL(18,2) NOT NULL,"ratePercent" DECIMAL(9,4) NOT NULL,"withholdingAmount" DECIMAL(18,2) NOT NULL,"withholdingAccountId" TEXT NOT NULL,"withholdingAccountCode" TEXT NOT NULL,"withholdingAccountName" TEXT NOT NULL,"counterpartyName" TEXT,"counterpartyPanOrVat" TEXT,"certificateReference" TEXT,"note" TEXT,"activatedAt" TIMESTAMP(3),"activatedById" TEXT,"activatedByName" TEXT,"cancelledAt" TIMESTAMP(3),"cancelledById" TEXT,"cancelledByName" TEXT,"cancelReason" TEXT,"version" INTEGER NOT NULL DEFAULT 1,"createdById" TEXT,"createdByName" TEXT,"createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,"updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,CONSTRAINT "FinanceWithholdingTaxEntry_pkey" PRIMARY KEY ("id")
);
CREATE TABLE "FinanceWithholdingTaxSettlement" (
 "id" TEXT NOT NULL,"businessId" TEXT NOT NULL,"entryId" TEXT NOT NULL,"revision" INTEGER NOT NULL,"settlementNumber" TEXT NOT NULL,"status" "FinanceWithholdingTaxSettlementStatus" NOT NULL DEFAULT 'DRAFT',"amount" DECIMAL(18,2) NOT NULL,"bankAccountId" TEXT NOT NULL,"bankControlAccountId" TEXT NOT NULL,"bankCodeSnapshot" TEXT NOT NULL,"bankNameSnapshot" TEXT NOT NULL,"bankAccountNameSnapshot" TEXT NOT NULL,"postingDate" TIMESTAMP(3) NOT NULL,"accountingPeriodId" TEXT NOT NULL,"calculationFingerprint" TEXT NOT NULL,"createdById" TEXT,"createdByName" TEXT,"approvedAt" TIMESTAMP(3),"approvedById" TEXT,"approvedByName" TEXT,"postedAt" TIMESTAMP(3),"postedById" TEXT,"postedByName" TEXT,"postedJournalId" TEXT,"postedJournalNumber" TEXT,"cancelledAt" TIMESTAMP(3),"cancelledById" TEXT,"cancelledByName" TEXT,"cancelReason" TEXT,"reversedAt" TIMESTAMP(3),"reversedById" TEXT,"reversedByName" TEXT,"reversalReason" TEXT,"reversalJournalId" TEXT,"reversalJournalNumber" TEXT,"version" INTEGER NOT NULL DEFAULT 1,"createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,"updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,CONSTRAINT "FinanceWithholdingTaxSettlement_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "FWTP_business_key" ON "FinanceWithholdingTaxProfile"("businessId");
CREATE INDEX "FWTP_business_active_idx" ON "FinanceWithholdingTaxProfile"("businessId","isActive");
CREATE UNIQUE INDEX "FWTE_business_number_key" ON "FinanceWithholdingTaxEntry"("businessId","entryNumber");
CREATE INDEX "FWTE_business_direction_status_idx" ON "FinanceWithholdingTaxEntry"("businessId","direction","status");
CREATE INDEX "FWTE_business_source_line_idx" ON "FinanceWithholdingTaxEntry"("businessId","sourceJournalLineId");
CREATE INDEX "FWTE_business_source_date_idx" ON "FinanceWithholdingTaxEntry"("businessId","sourcePostingDate");
CREATE INDEX "FWTE_account_idx" ON "FinanceWithholdingTaxEntry"("withholdingAccountId");
CREATE UNIQUE INDEX "FWTS_business_number_key" ON "FinanceWithholdingTaxSettlement"("businessId","settlementNumber");
CREATE UNIQUE INDEX "FWTS_business_entry_revision_key" ON "FinanceWithholdingTaxSettlement"("businessId","entryId","revision");
CREATE INDEX "FWTS_business_status_idx" ON "FinanceWithholdingTaxSettlement"("businessId","status");
CREATE INDEX "FWTS_business_period_idx" ON "FinanceWithholdingTaxSettlement"("businessId","accountingPeriodId");
CREATE INDEX "FWTS_business_posting_date_idx" ON "FinanceWithholdingTaxSettlement"("businessId","postingDate");
CREATE INDEX "FWTS_entry_idx" ON "FinanceWithholdingTaxSettlement"("entryId");
CREATE INDEX "FWTS_posted_journal_idx" ON "FinanceWithholdingTaxSettlement"("postedJournalId");
ALTER TABLE "FinanceWithholdingTaxProfile" ADD CONSTRAINT "FWTP_business_fkey" FOREIGN KEY ("businessId") REFERENCES "Business"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "FinanceWithholdingTaxProfile" ADD CONSTRAINT "FWTP_payable_fkey" FOREIGN KEY ("payableAccountId") REFERENCES "FinanceAccount"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "FinanceWithholdingTaxProfile" ADD CONSTRAINT "FWTP_receivable_fkey" FOREIGN KEY ("receivableAccountId") REFERENCES "FinanceAccount"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "FinanceWithholdingTaxEntry" ADD CONSTRAINT "FWTE_business_fkey" FOREIGN KEY ("businessId") REFERENCES "Business"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "FinanceWithholdingTaxEntry" ADD CONSTRAINT "FWTE_journal_fkey" FOREIGN KEY ("sourceJournalId") REFERENCES "FinanceJournal"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "FinanceWithholdingTaxEntry" ADD CONSTRAINT "FWTE_line_fkey" FOREIGN KEY ("sourceJournalLineId") REFERENCES "FinanceJournalLine"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "FinanceWithholdingTaxEntry" ADD CONSTRAINT "FWTE_account_fkey" FOREIGN KEY ("withholdingAccountId") REFERENCES "FinanceAccount"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "FinanceWithholdingTaxSettlement" ADD CONSTRAINT "FWTS_business_fkey" FOREIGN KEY ("businessId") REFERENCES "Business"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "FinanceWithholdingTaxSettlement" ADD CONSTRAINT "FWTS_entry_fkey" FOREIGN KEY ("entryId") REFERENCES "FinanceWithholdingTaxEntry"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "FinanceWithholdingTaxSettlement" ADD CONSTRAINT "FWTS_bank_fkey" FOREIGN KEY ("bankAccountId") REFERENCES "FinanceBankAccount"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "FinanceWithholdingTaxSettlement" ADD CONSTRAINT "FWTS_bank_control_fkey" FOREIGN KEY ("bankControlAccountId") REFERENCES "FinanceAccount"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "FinanceWithholdingTaxSettlement" ADD CONSTRAINT "FWTS_period_fkey" FOREIGN KEY ("accountingPeriodId") REFERENCES "FinanceAccountingPeriod"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "FinanceWithholdingTaxSettlement" ADD CONSTRAINT "FWTS_posted_journal_fkey" FOREIGN KEY ("postedJournalId") REFERENCES "FinanceJournal"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "FinanceWithholdingTaxSettlement" ADD CONSTRAINT "FWTS_reversal_journal_fkey" FOREIGN KEY ("reversalJournalId") REFERENCES "FinanceJournal"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
COMMIT;
