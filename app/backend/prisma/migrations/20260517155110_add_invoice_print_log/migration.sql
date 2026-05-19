-- CreateTable
CREATE TABLE "InvoicePrintLog" (
    "id" TEXT NOT NULL,
    "businessId" TEXT NOT NULL,
    "taxInvoiceId" TEXT NOT NULL,
    "printNumber" INTEGER NOT NULL,
    "printedByUserId" TEXT,
    "printedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "note" TEXT,

    CONSTRAINT "InvoicePrintLog_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "InvoicePrintLog_businessId_idx" ON "InvoicePrintLog"("businessId");

-- CreateIndex
CREATE INDEX "InvoicePrintLog_taxInvoiceId_idx" ON "InvoicePrintLog"("taxInvoiceId");

-- CreateIndex
CREATE INDEX "InvoicePrintLog_printedByUserId_idx" ON "InvoicePrintLog"("printedByUserId");

-- CreateIndex
CREATE UNIQUE INDEX "InvoicePrintLog_taxInvoiceId_printNumber_key" ON "InvoicePrintLog"("taxInvoiceId", "printNumber");

-- AddForeignKey
ALTER TABLE "InvoicePrintLog" ADD CONSTRAINT "InvoicePrintLog_businessId_fkey" FOREIGN KEY ("businessId") REFERENCES "Business"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "InvoicePrintLog" ADD CONSTRAINT "InvoicePrintLog_taxInvoiceId_fkey" FOREIGN KEY ("taxInvoiceId") REFERENCES "TaxInvoice"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "InvoicePrintLog" ADD CONSTRAINT "InvoicePrintLog_printedByUserId_fkey" FOREIGN KEY ("printedByUserId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
