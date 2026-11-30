-- CreateEnum
CREATE TYPE "PrintableDocumentType" AS ENUM ('PROVISIONAL_BILL', 'REGULAR_BILL', 'FINAL_TAX_INVOICE', 'FINAL_TAX_INVOICE_COPY', 'PAYMENT_RECEIPT', 'CREDIT_NOTE', 'SALES_RETURN', 'KOT', 'BOT');

-- CreateTable
CREATE TABLE "PrintableDocument" (
    "id" TEXT NOT NULL,
    "businessId" TEXT NOT NULL,
    "orderId" TEXT,
    "taxInvoiceId" TEXT,
    "paymentReceiptId" TEXT,
    "fiscalYearId" TEXT,
    "documentType" "PrintableDocumentType" NOT NULL,
    "documentNumber" TEXT,
    "printNumber" INTEGER NOT NULL DEFAULT 1,
    "title" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'ACTIVE',
    "businessSnapshot" JSONB NOT NULL,
    "customerSnapshot" JSONB,
    "itemSnapshot" JSONB,
    "totalsSnapshot" JSONB,
    "paymentSnapshot" JSONB,
    "taxSnapshot" JSONB,
    "renderData" JSONB NOT NULL,
    "contentHash" TEXT NOT NULL,
    "sourceHash" TEXT,
    "printedByUserId" TEXT,
    "printedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PrintableDocument_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "PrintableDocument_businessId_idx" ON "PrintableDocument"("businessId");

-- CreateIndex
CREATE INDEX "PrintableDocument_orderId_idx" ON "PrintableDocument"("orderId");

-- CreateIndex
CREATE INDEX "PrintableDocument_taxInvoiceId_idx" ON "PrintableDocument"("taxInvoiceId");

-- CreateIndex
CREATE INDEX "PrintableDocument_paymentReceiptId_idx" ON "PrintableDocument"("paymentReceiptId");

-- CreateIndex
CREATE INDEX "PrintableDocument_documentType_idx" ON "PrintableDocument"("documentType");

-- CreateIndex
CREATE INDEX "PrintableDocument_documentNumber_idx" ON "PrintableDocument"("documentNumber");

-- CreateIndex
CREATE INDEX "PrintableDocument_printNumber_idx" ON "PrintableDocument"("printNumber");

-- CreateIndex
CREATE INDEX "PrintableDocument_printedByUserId_idx" ON "PrintableDocument"("printedByUserId");

-- CreateIndex
CREATE INDEX "PrintableDocument_printedAt_idx" ON "PrintableDocument"("printedAt");

-- CreateIndex
CREATE INDEX "PrintableDocument_createdAt_idx" ON "PrintableDocument"("createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "PrintableDocument_businessId_documentType_documentNumber_pr_key" ON "PrintableDocument"("businessId", "documentType", "documentNumber", "printNumber");

-- AddForeignKey
ALTER TABLE "PrintableDocument" ADD CONSTRAINT "PrintableDocument_businessId_fkey" FOREIGN KEY ("businessId") REFERENCES "Business"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PrintableDocument" ADD CONSTRAINT "PrintableDocument_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "Order"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PrintableDocument" ADD CONSTRAINT "PrintableDocument_taxInvoiceId_fkey" FOREIGN KEY ("taxInvoiceId") REFERENCES "TaxInvoice"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PrintableDocument" ADD CONSTRAINT "PrintableDocument_paymentReceiptId_fkey" FOREIGN KEY ("paymentReceiptId") REFERENCES "PaymentReceipt"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PrintableDocument" ADD CONSTRAINT "PrintableDocument_printedByUserId_fkey" FOREIGN KEY ("printedByUserId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
