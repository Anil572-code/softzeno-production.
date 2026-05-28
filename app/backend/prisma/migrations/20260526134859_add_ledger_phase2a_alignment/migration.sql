-- AlterTable
ALTER TABLE "LedgerAccount" ADD COLUMN     "archivedReason" TEXT,
ADD COLUMN     "lastContactedAt" TIMESTAMP(3),
ADD COLUMN     "nextFollowUpDate" TIMESTAMP(3),
ADD COLUMN     "reminderCount" INTEGER NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "LedgerEntry" ADD COLUMN     "dueDate" TIMESTAMP(3),
ADD COLUMN     "handledByName" TEXT,
ADD COLUMN     "isVoided" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "paymentMethod" "PaymentMethod",
ADD COLUMN     "voidReason" TEXT,
ADD COLUMN     "voidedAt" TIMESTAMP(3),
ADD COLUMN     "voidedById" TEXT,
ADD COLUMN     "voidedByName" TEXT;

-- CreateTable
CREATE TABLE "LedgerEntryAllocation" (
    "id" TEXT NOT NULL,
    "businessId" TEXT NOT NULL,
    "accountId" TEXT NOT NULL,
    "sourceEntryId" TEXT NOT NULL,
    "targetEntryId" TEXT NOT NULL,
    "amount" DECIMAL(65,30) NOT NULL DEFAULT 0,
    "note" TEXT,
    "createdById" TEXT,
    "createdByName" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "LedgerEntryAllocation_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "LedgerEntryAllocation_businessId_idx" ON "LedgerEntryAllocation"("businessId");

-- CreateIndex
CREATE INDEX "LedgerEntryAllocation_accountId_idx" ON "LedgerEntryAllocation"("accountId");

-- CreateIndex
CREATE INDEX "LedgerEntryAllocation_sourceEntryId_idx" ON "LedgerEntryAllocation"("sourceEntryId");

-- CreateIndex
CREATE INDEX "LedgerEntryAllocation_targetEntryId_idx" ON "LedgerEntryAllocation"("targetEntryId");

-- CreateIndex
CREATE INDEX "LedgerEntryAllocation_createdAt_idx" ON "LedgerEntryAllocation"("createdAt");

-- CreateIndex
CREATE INDEX "LedgerAccount_nextFollowUpDate_idx" ON "LedgerAccount"("nextFollowUpDate");

-- CreateIndex
CREATE INDEX "LedgerAccount_lastContactedAt_idx" ON "LedgerAccount"("lastContactedAt");

-- CreateIndex
CREATE INDEX "LedgerEntry_dueDate_idx" ON "LedgerEntry"("dueDate");

-- CreateIndex
CREATE INDEX "LedgerEntry_paymentMethod_idx" ON "LedgerEntry"("paymentMethod");

-- CreateIndex
CREATE INDEX "LedgerEntry_isVoided_idx" ON "LedgerEntry"("isVoided");

-- CreateIndex
CREATE INDEX "LedgerEntry_voidedAt_idx" ON "LedgerEntry"("voidedAt");

-- AddForeignKey
ALTER TABLE "LedgerEntryAllocation" ADD CONSTRAINT "LedgerEntryAllocation_accountId_fkey" FOREIGN KEY ("accountId") REFERENCES "LedgerAccount"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LedgerEntryAllocation" ADD CONSTRAINT "LedgerEntryAllocation_sourceEntryId_fkey" FOREIGN KEY ("sourceEntryId") REFERENCES "LedgerEntry"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LedgerEntryAllocation" ADD CONSTRAINT "LedgerEntryAllocation_targetEntryId_fkey" FOREIGN KEY ("targetEntryId") REFERENCES "LedgerEntry"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
