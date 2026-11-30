-- CreateEnum
CREATE TYPE "BusinessDayStatus" AS ENUM ('OPEN', 'CLOSING', 'CLOSED');

-- AlterTable
ALTER TABLE "CashMovement" ADD COLUMN     "businessDayId" TEXT;

-- AlterTable
ALTER TABLE "CashSession" ADD COLUMN     "businessDayId" TEXT;

-- AlterTable
ALTER TABLE "CreditNote" ADD COLUMN     "businessDayId" TEXT;

-- AlterTable
ALTER TABLE "LedgerEntry" ADD COLUMN     "businessDayId" TEXT;

-- AlterTable
ALTER TABLE "Order" ADD COLUMN     "businessDayId" TEXT;

-- AlterTable
ALTER TABLE "PaymentReceipt" ADD COLUMN     "businessDayId" TEXT;

-- AlterTable
ALTER TABLE "PrintableDocument" ADD COLUMN     "businessDayId" TEXT;

-- AlterTable
ALTER TABLE "ProductionTicket" ADD COLUMN     "businessDayId" TEXT;

-- AlterTable
ALTER TABLE "SalesReturn" ADD COLUMN     "businessDayId" TEXT;

-- AlterTable
ALTER TABLE "TaxInvoice" ADD COLUMN     "businessDayId" TEXT;

-- CreateTable
CREATE TABLE "BusinessDay" (
    "id" TEXT NOT NULL,
    "businessId" TEXT NOT NULL,
    "businessDate" TIMESTAMP(3) NOT NULL,
    "status" "BusinessDayStatus" NOT NULL DEFAULT 'OPEN',
    "openingTime" TEXT NOT NULL DEFAULT '04:00',
    "cutoffTime" TEXT NOT NULL DEFAULT '04:00',
    "timezone" TEXT,
    "openedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "closedAt" TIMESTAMP(3),
    "openedById" TEXT,
    "openedByName" TEXT,
    "closedById" TEXT,
    "closedByName" TEXT,
    "openingCash" DECIMAL(65,30) NOT NULL DEFAULT 0,
    "expectedCash" DECIMAL(65,30) NOT NULL DEFAULT 0,
    "countedCash" DECIMAL(65,30),
    "cashDifference" DECIMAL(65,30),
    "unresolvedCount" INTEGER NOT NULL DEFAULT 0,
    "closeNote" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "BusinessDay_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "BusinessDay_businessId_idx" ON "BusinessDay"("businessId");

-- CreateIndex
CREATE INDEX "BusinessDay_businessDate_idx" ON "BusinessDay"("businessDate");

-- CreateIndex
CREATE INDEX "BusinessDay_status_idx" ON "BusinessDay"("status");

-- CreateIndex
CREATE INDEX "BusinessDay_openedAt_idx" ON "BusinessDay"("openedAt");

-- CreateIndex
CREATE INDEX "BusinessDay_closedAt_idx" ON "BusinessDay"("closedAt");

-- CreateIndex
CREATE UNIQUE INDEX "BusinessDay_businessId_businessDate_key" ON "BusinessDay"("businessId", "businessDate");

-- CreateIndex
CREATE INDEX "CashMovement_businessDayId_idx" ON "CashMovement"("businessDayId");

-- CreateIndex
CREATE INDEX "CashSession_businessDayId_idx" ON "CashSession"("businessDayId");

-- CreateIndex
CREATE INDEX "CreditNote_businessDayId_idx" ON "CreditNote"("businessDayId");

-- CreateIndex
CREATE INDEX "LedgerEntry_businessDayId_idx" ON "LedgerEntry"("businessDayId");

-- CreateIndex
CREATE INDEX "Order_businessDayId_idx" ON "Order"("businessDayId");

-- CreateIndex
CREATE INDEX "PaymentReceipt_businessDayId_idx" ON "PaymentReceipt"("businessDayId");

-- CreateIndex
CREATE INDEX "PrintableDocument_businessDayId_idx" ON "PrintableDocument"("businessDayId");

-- CreateIndex
CREATE INDEX "ProductionTicket_businessDayId_idx" ON "ProductionTicket"("businessDayId");

-- CreateIndex
CREATE INDEX "SalesReturn_businessDayId_idx" ON "SalesReturn"("businessDayId");

-- CreateIndex
CREATE INDEX "TaxInvoice_businessDayId_idx" ON "TaxInvoice"("businessDayId");

-- AddForeignKey
ALTER TABLE "BusinessDay" ADD CONSTRAINT "BusinessDay_businessId_fkey" FOREIGN KEY ("businessId") REFERENCES "Business"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Order" ADD CONSTRAINT "Order_businessDayId_fkey" FOREIGN KEY ("businessDayId") REFERENCES "BusinessDay"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProductionTicket" ADD CONSTRAINT "ProductionTicket_businessDayId_fkey" FOREIGN KEY ("businessDayId") REFERENCES "BusinessDay"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TaxInvoice" ADD CONSTRAINT "TaxInvoice_businessDayId_fkey" FOREIGN KEY ("businessDayId") REFERENCES "BusinessDay"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PrintableDocument" ADD CONSTRAINT "PrintableDocument_businessDayId_fkey" FOREIGN KEY ("businessDayId") REFERENCES "BusinessDay"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CreditNote" ADD CONSTRAINT "CreditNote_businessDayId_fkey" FOREIGN KEY ("businessDayId") REFERENCES "BusinessDay"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SalesReturn" ADD CONSTRAINT "SalesReturn_businessDayId_fkey" FOREIGN KEY ("businessDayId") REFERENCES "BusinessDay"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LedgerEntry" ADD CONSTRAINT "LedgerEntry_businessDayId_fkey" FOREIGN KEY ("businessDayId") REFERENCES "BusinessDay"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PaymentReceipt" ADD CONSTRAINT "PaymentReceipt_businessDayId_fkey" FOREIGN KEY ("businessDayId") REFERENCES "BusinessDay"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CashSession" ADD CONSTRAINT "CashSession_businessDayId_fkey" FOREIGN KEY ("businessDayId") REFERENCES "BusinessDay"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CashMovement" ADD CONSTRAINT "CashMovement_businessDayId_fkey" FOREIGN KEY ("businessDayId") REFERENCES "BusinessDay"("id") ON DELETE SET NULL ON UPDATE CASCADE;
