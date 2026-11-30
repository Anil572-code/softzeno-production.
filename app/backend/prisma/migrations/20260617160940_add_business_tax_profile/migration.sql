-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "AuditAction" ADD VALUE 'BUSINESS_TAX_PROFILE_CREATED';
ALTER TYPE "AuditAction" ADD VALUE 'BUSINESS_TAX_PROFILE_UPDATED';

-- CreateTable
CREATE TABLE "BusinessTaxProfile" (
    "id" TEXT NOT NULL,
    "businessId" TEXT NOT NULL,
    "legalName" TEXT NOT NULL,
    "tradeName" TEXT NOT NULL,
    "panVatNo" TEXT NOT NULL,
    "vatRegistered" BOOLEAN NOT NULL DEFAULT true,
    "registeredAddress" TEXT NOT NULL,
    "province" TEXT,
    "district" TEXT NOT NULL,
    "municipality" TEXT NOT NULL,
    "wardNo" TEXT,
    "phone" TEXT NOT NULL,
    "email" TEXT,
    "branchCode" TEXT NOT NULL DEFAULT 'MAIN',
    "fiscalYear" TEXT NOT NULL,
    "invoicePrefix" TEXT,
    "defaultVatRate" DECIMAL(65,30) NOT NULL DEFAULT 13,
    "cbmsEnabled" BOOLEAN NOT NULL DEFAULT false,
    "createdByUserId" TEXT,
    "updatedByUserId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "BusinessTaxProfile_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "BusinessTaxProfile_businessId_key" ON "BusinessTaxProfile"("businessId");

-- CreateIndex
CREATE INDEX "BusinessTaxProfile_businessId_idx" ON "BusinessTaxProfile"("businessId");

-- CreateIndex
CREATE INDEX "BusinessTaxProfile_panVatNo_idx" ON "BusinessTaxProfile"("panVatNo");

-- CreateIndex
CREATE INDEX "BusinessTaxProfile_branchCode_idx" ON "BusinessTaxProfile"("branchCode");

-- CreateIndex
CREATE INDEX "BusinessTaxProfile_fiscalYear_idx" ON "BusinessTaxProfile"("fiscalYear");

-- CreateIndex
CREATE INDEX "BusinessTaxProfile_updatedAt_idx" ON "BusinessTaxProfile"("updatedAt");

-- AddForeignKey
ALTER TABLE "BusinessTaxProfile" ADD CONSTRAINT "BusinessTaxProfile_businessId_fkey" FOREIGN KEY ("businessId") REFERENCES "Business"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
