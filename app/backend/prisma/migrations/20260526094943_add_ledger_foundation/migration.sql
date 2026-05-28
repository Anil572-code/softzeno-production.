-- CreateEnum
CREATE TYPE "LedgerAccountType" AS ENUM ('Customer', 'Supplier', 'Staff', 'Owner', 'Other');

-- CreateEnum
CREATE TYPE "LedgerAccountStatus" AS ENUM ('Active', 'Blocked', 'Archived');

-- CreateEnum
CREATE TYPE "LedgerEntryDirection" AS ENUM ('Debit', 'Credit');

-- CreateEnum
CREATE TYPE "LedgerEntryKind" AS ENUM ('OpeningBalance', 'CreditSale', 'DueCollection', 'SupplierPurchase', 'SupplierPayment', 'ManualAdjustment', 'Refund', 'Void');

-- CreateEnum
CREATE TYPE "LedgerSourceType" AS ENUM ('PosInvoice', 'TaxInvoice', 'PaymentReceipt', 'SupplierBill', 'Manual');

-- CreateTable
CREATE TABLE "LedgerAccount" (
    "id" TEXT NOT NULL,
    "businessId" TEXT NOT NULL,
    "type" "LedgerAccountType" NOT NULL,
    "status" "LedgerAccountStatus" NOT NULL DEFAULT 'Active',
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "phone" TEXT,
    "email" TEXT,
    "panOrVat" TEXT,
    "address" TEXT,
    "contactPerson" TEXT,
    "creditLimit" DECIMAL(65,30) NOT NULL DEFAULT 0,
    "openingBalance" DECIMAL(65,30) NOT NULL DEFAULT 0,
    "currentBalance" DECIMAL(65,30) NOT NULL DEFAULT 0,
    "notes" TEXT,
    "blockedReason" TEXT,
    "archivedAt" TIMESTAMP(3),
    "createdById" TEXT,
    "createdByName" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "LedgerAccount_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "LedgerEntry" (
    "id" TEXT NOT NULL,
    "businessId" TEXT NOT NULL,
    "accountId" TEXT NOT NULL,
    "direction" "LedgerEntryDirection" NOT NULL,
    "kind" "LedgerEntryKind" NOT NULL,
    "sourceType" "LedgerSourceType" NOT NULL,
    "sourceId" TEXT,
    "sourceReference" TEXT,
    "debitAmount" DECIMAL(65,30) NOT NULL DEFAULT 0,
    "creditAmount" DECIMAL(65,30) NOT NULL DEFAULT 0,
    "balanceAfter" DECIMAL(65,30) NOT NULL DEFAULT 0,
    "paymentReceiptId" TEXT,
    "taxInvoiceId" TEXT,
    "orderId" TEXT,
    "description" TEXT NOT NULL,
    "note" TEXT,
    "createdById" TEXT,
    "createdByName" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "LedgerEntry_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "LedgerAccount_businessId_idx" ON "LedgerAccount"("businessId");

-- CreateIndex
CREATE INDEX "LedgerAccount_type_idx" ON "LedgerAccount"("type");

-- CreateIndex
CREATE INDEX "LedgerAccount_status_idx" ON "LedgerAccount"("status");

-- CreateIndex
CREATE INDEX "LedgerAccount_name_idx" ON "LedgerAccount"("name");

-- CreateIndex
CREATE INDEX "LedgerAccount_phone_idx" ON "LedgerAccount"("phone");

-- CreateIndex
CREATE UNIQUE INDEX "LedgerAccount_businessId_code_key" ON "LedgerAccount"("businessId", "code");

-- CreateIndex
CREATE INDEX "LedgerEntry_businessId_idx" ON "LedgerEntry"("businessId");

-- CreateIndex
CREATE INDEX "LedgerEntry_accountId_idx" ON "LedgerEntry"("accountId");

-- CreateIndex
CREATE INDEX "LedgerEntry_kind_idx" ON "LedgerEntry"("kind");

-- CreateIndex
CREATE INDEX "LedgerEntry_sourceType_idx" ON "LedgerEntry"("sourceType");

-- CreateIndex
CREATE INDEX "LedgerEntry_sourceId_idx" ON "LedgerEntry"("sourceId");

-- CreateIndex
CREATE INDEX "LedgerEntry_paymentReceiptId_idx" ON "LedgerEntry"("paymentReceiptId");

-- CreateIndex
CREATE INDEX "LedgerEntry_taxInvoiceId_idx" ON "LedgerEntry"("taxInvoiceId");

-- CreateIndex
CREATE INDEX "LedgerEntry_orderId_idx" ON "LedgerEntry"("orderId");

-- CreateIndex
CREATE INDEX "LedgerEntry_createdAt_idx" ON "LedgerEntry"("createdAt");

-- AddForeignKey
ALTER TABLE "LedgerEntry" ADD CONSTRAINT "LedgerEntry_accountId_fkey" FOREIGN KEY ("accountId") REFERENCES "LedgerAccount"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
