-- CreateEnum
CREATE TYPE "TaxInvoiceStatus" AS ENUM ('FINALIZED', 'VOIDED');

-- CreateTable
CREATE TABLE "FiscalYear" (
    "id" TEXT NOT NULL,
    "businessId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "startsAt" TIMESTAMP(3) NOT NULL,
    "endsAt" TIMESTAMP(3) NOT NULL,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "FiscalYear_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "InvoiceSequence" (
    "id" TEXT NOT NULL,
    "businessId" TEXT NOT NULL,
    "fiscalYearId" TEXT NOT NULL,
    "prefix" TEXT,
    "currentNumber" INTEGER NOT NULL DEFAULT 0,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "InvoiceSequence_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "TaxInvoice" (
    "id" TEXT NOT NULL,
    "businessId" TEXT NOT NULL,
    "orderId" TEXT NOT NULL,
    "fiscalYearId" TEXT NOT NULL,
    "invoiceNumber" INTEGER NOT NULL,
    "invoiceCode" TEXT NOT NULL,
    "status" "TaxInvoiceStatus" NOT NULL DEFAULT 'FINALIZED',
    "customerName" TEXT,
    "customerPhone" TEXT,
    "customerPanOrVat" TEXT,
    "subtotal" DECIMAL(65,30) NOT NULL,
    "taxableAmount" DECIMAL(65,30) NOT NULL,
    "nonTaxableAmount" DECIMAL(65,30) NOT NULL,
    "vatRate" DECIMAL(65,30) NOT NULL DEFAULT 0.13,
    "vatAmount" DECIMAL(65,30) NOT NULL,
    "discountAmount" DECIMAL(65,30) NOT NULL DEFAULT 0,
    "grandTotal" DECIMAL(65,30) NOT NULL,
    "createdByUserId" TEXT,
    "finalizedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "voidedAt" TIMESTAMP(3),
    "voidReason" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "TaxInvoice_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "TaxInvoiceItem" (
    "id" TEXT NOT NULL,
    "taxInvoiceId" TEXT NOT NULL,
    "orderItemId" TEXT,
    "menuItemId" TEXT,
    "itemName" TEXT NOT NULL,
    "itemDescription" TEXT,
    "quantity" INTEGER NOT NULL,
    "unitPrice" DECIMAL(65,30) NOT NULL,
    "totalPrice" DECIMAL(65,30) NOT NULL,
    "vatIncluded" BOOLEAN NOT NULL,
    "taxableAmount" DECIMAL(65,30) NOT NULL,
    "nonTaxableAmount" DECIMAL(65,30) NOT NULL,
    "vatAmount" DECIMAL(65,30) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "TaxInvoiceItem_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "FiscalYear_businessId_idx" ON "FiscalYear"("businessId");

-- CreateIndex
CREATE INDEX "FiscalYear_isActive_idx" ON "FiscalYear"("isActive");

-- CreateIndex
CREATE UNIQUE INDEX "FiscalYear_businessId_name_key" ON "FiscalYear"("businessId", "name");

-- CreateIndex
CREATE INDEX "InvoiceSequence_businessId_idx" ON "InvoiceSequence"("businessId");

-- CreateIndex
CREATE INDEX "InvoiceSequence_fiscalYearId_idx" ON "InvoiceSequence"("fiscalYearId");

-- CreateIndex
CREATE INDEX "InvoiceSequence_isActive_idx" ON "InvoiceSequence"("isActive");

-- CreateIndex
CREATE UNIQUE INDEX "InvoiceSequence_businessId_fiscalYearId_key" ON "InvoiceSequence"("businessId", "fiscalYearId");

-- CreateIndex
CREATE UNIQUE INDEX "TaxInvoice_orderId_key" ON "TaxInvoice"("orderId");

-- CreateIndex
CREATE INDEX "TaxInvoice_businessId_idx" ON "TaxInvoice"("businessId");

-- CreateIndex
CREATE INDEX "TaxInvoice_orderId_idx" ON "TaxInvoice"("orderId");

-- CreateIndex
CREATE INDEX "TaxInvoice_fiscalYearId_idx" ON "TaxInvoice"("fiscalYearId");

-- CreateIndex
CREATE INDEX "TaxInvoice_status_idx" ON "TaxInvoice"("status");

-- CreateIndex
CREATE INDEX "TaxInvoice_createdByUserId_idx" ON "TaxInvoice"("createdByUserId");

-- CreateIndex
CREATE UNIQUE INDEX "TaxInvoice_businessId_fiscalYearId_invoiceNumber_key" ON "TaxInvoice"("businessId", "fiscalYearId", "invoiceNumber");

-- CreateIndex
CREATE UNIQUE INDEX "TaxInvoice_businessId_invoiceCode_key" ON "TaxInvoice"("businessId", "invoiceCode");

-- CreateIndex
CREATE INDEX "TaxInvoiceItem_taxInvoiceId_idx" ON "TaxInvoiceItem"("taxInvoiceId");

-- CreateIndex
CREATE INDEX "TaxInvoiceItem_orderItemId_idx" ON "TaxInvoiceItem"("orderItemId");

-- CreateIndex
CREATE INDEX "TaxInvoiceItem_menuItemId_idx" ON "TaxInvoiceItem"("menuItemId");

-- AddForeignKey
ALTER TABLE "FiscalYear" ADD CONSTRAINT "FiscalYear_businessId_fkey" FOREIGN KEY ("businessId") REFERENCES "Business"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "InvoiceSequence" ADD CONSTRAINT "InvoiceSequence_businessId_fkey" FOREIGN KEY ("businessId") REFERENCES "Business"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "InvoiceSequence" ADD CONSTRAINT "InvoiceSequence_fiscalYearId_fkey" FOREIGN KEY ("fiscalYearId") REFERENCES "FiscalYear"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TaxInvoice" ADD CONSTRAINT "TaxInvoice_businessId_fkey" FOREIGN KEY ("businessId") REFERENCES "Business"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TaxInvoice" ADD CONSTRAINT "TaxInvoice_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "Order"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TaxInvoice" ADD CONSTRAINT "TaxInvoice_fiscalYearId_fkey" FOREIGN KEY ("fiscalYearId") REFERENCES "FiscalYear"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TaxInvoice" ADD CONSTRAINT "TaxInvoice_createdByUserId_fkey" FOREIGN KEY ("createdByUserId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TaxInvoiceItem" ADD CONSTRAINT "TaxInvoiceItem_taxInvoiceId_fkey" FOREIGN KEY ("taxInvoiceId") REFERENCES "TaxInvoice"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
