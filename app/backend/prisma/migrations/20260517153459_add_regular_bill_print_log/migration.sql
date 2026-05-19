-- CreateTable
CREATE TABLE "BillPrintLog" (
    "id" TEXT NOT NULL,
    "businessId" TEXT NOT NULL,
    "orderId" TEXT NOT NULL,
    "printNumber" INTEGER NOT NULL,
    "printedByUserId" TEXT,
    "printedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "note" TEXT,

    CONSTRAINT "BillPrintLog_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "BillPrintLog_businessId_idx" ON "BillPrintLog"("businessId");

-- CreateIndex
CREATE INDEX "BillPrintLog_orderId_idx" ON "BillPrintLog"("orderId");

-- CreateIndex
CREATE INDEX "BillPrintLog_printedByUserId_idx" ON "BillPrintLog"("printedByUserId");

-- CreateIndex
CREATE UNIQUE INDEX "BillPrintLog_orderId_printNumber_key" ON "BillPrintLog"("orderId", "printNumber");

-- AddForeignKey
ALTER TABLE "BillPrintLog" ADD CONSTRAINT "BillPrintLog_businessId_fkey" FOREIGN KEY ("businessId") REFERENCES "Business"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BillPrintLog" ADD CONSTRAINT "BillPrintLog_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "Order"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BillPrintLog" ADD CONSTRAINT "BillPrintLog_printedByUserId_fkey" FOREIGN KEY ("printedByUserId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
