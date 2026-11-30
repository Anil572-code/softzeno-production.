/*
  Warnings:

  - A unique constraint covering the columns `[businessId,outletId,businessDate]` on the table `BusinessDay` will be added. If there are existing duplicate values, this will fail.

*/
-- DropIndex
DROP INDEX "BusinessDay_businessId_businessDate_key";

-- AlterTable
ALTER TABLE "BusinessDay" ADD COLUMN     "outletId" TEXT;

-- AlterTable
ALTER TABLE "CashMovement" ADD COLUMN     "outletId" TEXT;

-- AlterTable
ALTER TABLE "CashSession" ADD COLUMN     "outletId" TEXT;

-- AlterTable
ALTER TABLE "PaymentReceipt" ADD COLUMN     "outletId" TEXT;

-- CreateIndex
CREATE INDEX "BusinessDay_outletId_idx" ON "BusinessDay"("outletId");

-- CreateIndex
CREATE UNIQUE INDEX "BusinessDay_businessId_outletId_businessDate_key" ON "BusinessDay"("businessId", "outletId", "businessDate");

-- CreateIndex
CREATE INDEX "CashMovement_outletId_idx" ON "CashMovement"("outletId");

-- CreateIndex
CREATE INDEX "CashSession_outletId_idx" ON "CashSession"("outletId");

-- CreateIndex
CREATE INDEX "PaymentReceipt_outletId_idx" ON "PaymentReceipt"("outletId");

-- AddForeignKey
ALTER TABLE "BusinessDay" ADD CONSTRAINT "BusinessDay_outletId_fkey" FOREIGN KEY ("outletId") REFERENCES "Outlet"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PaymentReceipt" ADD CONSTRAINT "PaymentReceipt_outletId_fkey" FOREIGN KEY ("outletId") REFERENCES "Outlet"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CashSession" ADD CONSTRAINT "CashSession_outletId_fkey" FOREIGN KEY ("outletId") REFERENCES "Outlet"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CashMovement" ADD CONSTRAINT "CashMovement_outletId_fkey" FOREIGN KEY ("outletId") REFERENCES "Outlet"("id") ON DELETE SET NULL ON UPDATE CASCADE;
