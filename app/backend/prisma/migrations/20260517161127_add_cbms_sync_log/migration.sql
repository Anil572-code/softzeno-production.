-- CreateEnum
CREATE TYPE "CbmsSyncStatus" AS ENUM ('PENDING', 'SUCCESS', 'FAILED', 'SKIPPED');

-- CreateTable
CREATE TABLE "CbmsSyncLog" (
    "id" TEXT NOT NULL,
    "businessId" TEXT NOT NULL,
    "taxInvoiceId" TEXT NOT NULL,
    "status" "CbmsSyncStatus" NOT NULL DEFAULT 'PENDING',
    "requestPayload" JSONB,
    "responsePayload" JSONB,
    "retryCount" INTEGER NOT NULL DEFAULT 0,
    "lastError" TEXT,
    "syncedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "CbmsSyncLog_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "CbmsSyncLog_businessId_idx" ON "CbmsSyncLog"("businessId");

-- CreateIndex
CREATE INDEX "CbmsSyncLog_taxInvoiceId_idx" ON "CbmsSyncLog"("taxInvoiceId");

-- CreateIndex
CREATE INDEX "CbmsSyncLog_status_idx" ON "CbmsSyncLog"("status");

-- CreateIndex
CREATE INDEX "CbmsSyncLog_createdAt_idx" ON "CbmsSyncLog"("createdAt");

-- AddForeignKey
ALTER TABLE "CbmsSyncLog" ADD CONSTRAINT "CbmsSyncLog_businessId_fkey" FOREIGN KEY ("businessId") REFERENCES "Business"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CbmsSyncLog" ADD CONSTRAINT "CbmsSyncLog_taxInvoiceId_fkey" FOREIGN KEY ("taxInvoiceId") REFERENCES "TaxInvoice"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
