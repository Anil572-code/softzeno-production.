-- CreateEnum
CREATE TYPE "CreditNoteStatus" AS ENUM ('ISSUED', 'VOIDED');

-- CreateEnum
CREATE TYPE "SalesReturnStatus" AS ENUM ('ISSUED', 'VOIDED');

-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "AuditAction" ADD VALUE 'CREDIT_NOTE_CREATED';
ALTER TYPE "AuditAction" ADD VALUE 'CREDIT_NOTE_PRINTED';
ALTER TYPE "AuditAction" ADD VALUE 'CREDIT_NOTE_VOIDED';
ALTER TYPE "AuditAction" ADD VALUE 'SALES_RETURN_CREATED';
ALTER TYPE "AuditAction" ADD VALUE 'SALES_RETURN_PRINTED';
ALTER TYPE "AuditAction" ADD VALUE 'SALES_RETURN_VOIDED';
ALTER TYPE "AuditAction" ADD VALUE 'REFUND_REVERSAL_CREATED';

-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "LedgerEntryKind" ADD VALUE 'CreditNote';
ALTER TYPE "LedgerEntryKind" ADD VALUE 'SalesReturn';
ALTER TYPE "LedgerEntryKind" ADD VALUE 'RefundReversal';

-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "LedgerSourceType" ADD VALUE 'CreditNote';
ALTER TYPE "LedgerSourceType" ADD VALUE 'SalesReturn';

-- AlterTable
ALTER TABLE "PrintableDocument" ADD COLUMN     "creditNoteId" TEXT,
ADD COLUMN     "salesReturnId" TEXT;

-- CreateTable
CREATE TABLE "CreditNoteSequence" (
    "id" TEXT NOT NULL,
    "businessId" TEXT NOT NULL,
    "fiscalYearId" TEXT NOT NULL,
    "prefix" TEXT,
    "currentNumber" INTEGER NOT NULL DEFAULT 0,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "CreditNoteSequence_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SalesReturnSequence" (
    "id" TEXT NOT NULL,
    "businessId" TEXT NOT NULL,
    "fiscalYearId" TEXT NOT NULL,
    "prefix" TEXT,
    "currentNumber" INTEGER NOT NULL DEFAULT 0,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "SalesReturnSequence_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CreditNote" (
    "id" TEXT NOT NULL,
    "businessId" TEXT NOT NULL,
    "fiscalYearId" TEXT NOT NULL,
    "taxInvoiceId" TEXT NOT NULL,
    "orderId" TEXT,
    "paymentReceiptId" TEXT,
    "ledgerAccountId" TEXT,
    "creditNoteNumber" INTEGER NOT NULL,
    "creditNoteCode" TEXT NOT NULL,
    "status" "CreditNoteStatus" NOT NULL DEFAULT 'ISSUED',
    "reason" TEXT NOT NULL,
    "sourceInvoiceCode" TEXT,
    "customerName" TEXT,
    "customerPhone" TEXT,
    "customerPanOrVat" TEXT,
    "subtotal" DECIMAL(65,30) NOT NULL DEFAULT 0,
    "taxableAmount" DECIMAL(65,30) NOT NULL DEFAULT 0,
    "nonTaxableAmount" DECIMAL(65,30) NOT NULL DEFAULT 0,
    "vatRate" DECIMAL(65,30) NOT NULL DEFAULT 0.13,
    "vatAmount" DECIMAL(65,30) NOT NULL DEFAULT 0,
    "discountAmount" DECIMAL(65,30) NOT NULL DEFAULT 0,
    "grandTotal" DECIMAL(65,30) NOT NULL DEFAULT 0,
    "refundAmount" DECIMAL(65,30) NOT NULL DEFAULT 0,
    "creditAdjustmentAmount" DECIMAL(65,30) NOT NULL DEFAULT 0,
    "issuedByUserId" TEXT,
    "issuedByName" TEXT,
    "issuedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "voidedAt" TIMESTAMP(3),
    "voidReason" TEXT,
    "voidedByUserId" TEXT,
    "voidedByName" TEXT,
    "note" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "CreditNote_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CreditNoteItem" (
    "id" TEXT NOT NULL,
    "creditNoteId" TEXT NOT NULL,
    "taxInvoiceItemId" TEXT,
    "orderItemId" TEXT,
    "menuItemId" TEXT,
    "itemName" TEXT NOT NULL,
    "itemDescription" TEXT,
    "quantity" INTEGER NOT NULL,
    "unitPrice" DECIMAL(65,30) NOT NULL DEFAULT 0,
    "totalPrice" DECIMAL(65,30) NOT NULL DEFAULT 0,
    "vatIncluded" BOOLEAN NOT NULL DEFAULT true,
    "taxableAmount" DECIMAL(65,30) NOT NULL DEFAULT 0,
    "nonTaxableAmount" DECIMAL(65,30) NOT NULL DEFAULT 0,
    "vatAmount" DECIMAL(65,30) NOT NULL DEFAULT 0,
    "reason" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CreditNoteItem_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SalesReturn" (
    "id" TEXT NOT NULL,
    "businessId" TEXT NOT NULL,
    "fiscalYearId" TEXT NOT NULL,
    "taxInvoiceId" TEXT NOT NULL,
    "orderId" TEXT,
    "paymentReceiptId" TEXT,
    "creditNoteId" TEXT,
    "ledgerAccountId" TEXT,
    "salesReturnNumber" INTEGER NOT NULL,
    "salesReturnCode" TEXT NOT NULL,
    "status" "SalesReturnStatus" NOT NULL DEFAULT 'ISSUED',
    "reason" TEXT NOT NULL,
    "sourceInvoiceCode" TEXT,
    "customerName" TEXT,
    "customerPhone" TEXT,
    "customerPanOrVat" TEXT,
    "subtotal" DECIMAL(65,30) NOT NULL DEFAULT 0,
    "taxableAmount" DECIMAL(65,30) NOT NULL DEFAULT 0,
    "nonTaxableAmount" DECIMAL(65,30) NOT NULL DEFAULT 0,
    "vatRate" DECIMAL(65,30) NOT NULL DEFAULT 0.13,
    "vatAmount" DECIMAL(65,30) NOT NULL DEFAULT 0,
    "discountAmount" DECIMAL(65,30) NOT NULL DEFAULT 0,
    "grandTotal" DECIMAL(65,30) NOT NULL DEFAULT 0,
    "refundAmount" DECIMAL(65,30) NOT NULL DEFAULT 0,
    "creditAdjustmentAmount" DECIMAL(65,30) NOT NULL DEFAULT 0,
    "inventoryReturned" BOOLEAN NOT NULL DEFAULT false,
    "inventoryReturnedAt" TIMESTAMP(3),
    "issuedByUserId" TEXT,
    "issuedByName" TEXT,
    "issuedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "voidedAt" TIMESTAMP(3),
    "voidReason" TEXT,
    "voidedByUserId" TEXT,
    "voidedByName" TEXT,
    "note" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "SalesReturn_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SalesReturnItem" (
    "id" TEXT NOT NULL,
    "salesReturnId" TEXT NOT NULL,
    "taxInvoiceItemId" TEXT,
    "orderItemId" TEXT,
    "menuItemId" TEXT,
    "itemName" TEXT NOT NULL,
    "itemDescription" TEXT,
    "quantity" INTEGER NOT NULL,
    "unitPrice" DECIMAL(65,30) NOT NULL DEFAULT 0,
    "totalPrice" DECIMAL(65,30) NOT NULL DEFAULT 0,
    "vatIncluded" BOOLEAN NOT NULL DEFAULT true,
    "taxableAmount" DECIMAL(65,30) NOT NULL DEFAULT 0,
    "nonTaxableAmount" DECIMAL(65,30) NOT NULL DEFAULT 0,
    "vatAmount" DECIMAL(65,30) NOT NULL DEFAULT 0,
    "returnToStock" BOOLEAN NOT NULL DEFAULT false,
    "reason" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SalesReturnItem_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "CreditNoteSequence_businessId_idx" ON "CreditNoteSequence"("businessId");

-- CreateIndex
CREATE INDEX "CreditNoteSequence_fiscalYearId_idx" ON "CreditNoteSequence"("fiscalYearId");

-- CreateIndex
CREATE INDEX "CreditNoteSequence_isActive_idx" ON "CreditNoteSequence"("isActive");

-- CreateIndex
CREATE UNIQUE INDEX "CreditNoteSequence_businessId_fiscalYearId_key" ON "CreditNoteSequence"("businessId", "fiscalYearId");

-- CreateIndex
CREATE INDEX "SalesReturnSequence_businessId_idx" ON "SalesReturnSequence"("businessId");

-- CreateIndex
CREATE INDEX "SalesReturnSequence_fiscalYearId_idx" ON "SalesReturnSequence"("fiscalYearId");

-- CreateIndex
CREATE INDEX "SalesReturnSequence_isActive_idx" ON "SalesReturnSequence"("isActive");

-- CreateIndex
CREATE UNIQUE INDEX "SalesReturnSequence_businessId_fiscalYearId_key" ON "SalesReturnSequence"("businessId", "fiscalYearId");

-- CreateIndex
CREATE INDEX "CreditNote_businessId_idx" ON "CreditNote"("businessId");

-- CreateIndex
CREATE INDEX "CreditNote_fiscalYearId_idx" ON "CreditNote"("fiscalYearId");

-- CreateIndex
CREATE INDEX "CreditNote_taxInvoiceId_idx" ON "CreditNote"("taxInvoiceId");

-- CreateIndex
CREATE INDEX "CreditNote_orderId_idx" ON "CreditNote"("orderId");

-- CreateIndex
CREATE INDEX "CreditNote_paymentReceiptId_idx" ON "CreditNote"("paymentReceiptId");

-- CreateIndex
CREATE INDEX "CreditNote_ledgerAccountId_idx" ON "CreditNote"("ledgerAccountId");

-- CreateIndex
CREATE INDEX "CreditNote_status_idx" ON "CreditNote"("status");

-- CreateIndex
CREATE INDEX "CreditNote_issuedAt_idx" ON "CreditNote"("issuedAt");

-- CreateIndex
CREATE INDEX "CreditNote_createdAt_idx" ON "CreditNote"("createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "CreditNote_businessId_fiscalYearId_creditNoteNumber_key" ON "CreditNote"("businessId", "fiscalYearId", "creditNoteNumber");

-- CreateIndex
CREATE UNIQUE INDEX "CreditNote_businessId_creditNoteCode_key" ON "CreditNote"("businessId", "creditNoteCode");

-- CreateIndex
CREATE INDEX "CreditNoteItem_creditNoteId_idx" ON "CreditNoteItem"("creditNoteId");

-- CreateIndex
CREATE INDEX "CreditNoteItem_taxInvoiceItemId_idx" ON "CreditNoteItem"("taxInvoiceItemId");

-- CreateIndex
CREATE INDEX "CreditNoteItem_orderItemId_idx" ON "CreditNoteItem"("orderItemId");

-- CreateIndex
CREATE INDEX "CreditNoteItem_menuItemId_idx" ON "CreditNoteItem"("menuItemId");

-- CreateIndex
CREATE INDEX "SalesReturn_businessId_idx" ON "SalesReturn"("businessId");

-- CreateIndex
CREATE INDEX "SalesReturn_fiscalYearId_idx" ON "SalesReturn"("fiscalYearId");

-- CreateIndex
CREATE INDEX "SalesReturn_taxInvoiceId_idx" ON "SalesReturn"("taxInvoiceId");

-- CreateIndex
CREATE INDEX "SalesReturn_orderId_idx" ON "SalesReturn"("orderId");

-- CreateIndex
CREATE INDEX "SalesReturn_paymentReceiptId_idx" ON "SalesReturn"("paymentReceiptId");

-- CreateIndex
CREATE INDEX "SalesReturn_creditNoteId_idx" ON "SalesReturn"("creditNoteId");

-- CreateIndex
CREATE INDEX "SalesReturn_ledgerAccountId_idx" ON "SalesReturn"("ledgerAccountId");

-- CreateIndex
CREATE INDEX "SalesReturn_status_idx" ON "SalesReturn"("status");

-- CreateIndex
CREATE INDEX "SalesReturn_issuedAt_idx" ON "SalesReturn"("issuedAt");

-- CreateIndex
CREATE INDEX "SalesReturn_createdAt_idx" ON "SalesReturn"("createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "SalesReturn_businessId_fiscalYearId_salesReturnNumber_key" ON "SalesReturn"("businessId", "fiscalYearId", "salesReturnNumber");

-- CreateIndex
CREATE UNIQUE INDEX "SalesReturn_businessId_salesReturnCode_key" ON "SalesReturn"("businessId", "salesReturnCode");

-- CreateIndex
CREATE INDEX "SalesReturnItem_salesReturnId_idx" ON "SalesReturnItem"("salesReturnId");

-- CreateIndex
CREATE INDEX "SalesReturnItem_taxInvoiceItemId_idx" ON "SalesReturnItem"("taxInvoiceItemId");

-- CreateIndex
CREATE INDEX "SalesReturnItem_orderItemId_idx" ON "SalesReturnItem"("orderItemId");

-- CreateIndex
CREATE INDEX "SalesReturnItem_menuItemId_idx" ON "SalesReturnItem"("menuItemId");

-- CreateIndex
CREATE INDEX "SalesReturnItem_returnToStock_idx" ON "SalesReturnItem"("returnToStock");

-- CreateIndex
CREATE INDEX "PrintableDocument_creditNoteId_idx" ON "PrintableDocument"("creditNoteId");

-- CreateIndex
CREATE INDEX "PrintableDocument_salesReturnId_idx" ON "PrintableDocument"("salesReturnId");

-- AddForeignKey
ALTER TABLE "CreditNoteItem" ADD CONSTRAINT "CreditNoteItem_creditNoteId_fkey" FOREIGN KEY ("creditNoteId") REFERENCES "CreditNote"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SalesReturnItem" ADD CONSTRAINT "SalesReturnItem_salesReturnId_fkey" FOREIGN KEY ("salesReturnId") REFERENCES "SalesReturn"("id") ON DELETE CASCADE ON UPDATE CASCADE;
