-- AlterTable
ALTER TABLE "PaymentPart" ADD COLUMN     "settledAt" TIMESTAMP(3),
ADD COLUMN     "settledById" TEXT,
ADD COLUMN     "settledByName" TEXT,
ADD COLUMN     "settlementBatchId" TEXT,
ADD COLUMN     "settlementNote" TEXT,
ADD COLUMN     "settlementReference" TEXT,
ADD COLUMN     "settlementStatus" "PaymentSettlementStatus" NOT NULL DEFAULT 'NotRequired';

-- CreateIndex
CREATE INDEX "PaymentPart_settlementStatus_idx" ON "PaymentPart"("settlementStatus");

-- CreateIndex
CREATE INDEX "PaymentPart_settlementBatchId_idx" ON "PaymentPart"("settlementBatchId");
