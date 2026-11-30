BEGIN;

ALTER TYPE "PrintableDocumentType" ADD VALUE IF NOT EXISTS 'CUSTOMER_RECEIPT';

ALTER TYPE "AuditAction" ADD VALUE IF NOT EXISTS 'CUSTOMER_DOCUMENT_POLICY_UPDATED';
ALTER TYPE "AuditAction" ADD VALUE IF NOT EXISTS 'PROVISIONAL_BILL_PRINTED';
ALTER TYPE "AuditAction" ADD VALUE IF NOT EXISTS 'CUSTOMER_RECEIPT_PRINTED';

CREATE TABLE "CustomerDocumentPolicy" (
    "id" TEXT NOT NULL,
    "businessId" TEXT NOT NULL,
    "allowCustomerReceipt" BOOLEAN NOT NULL DEFAULT true,
    "offerCustomerReceiptWhenFiscalCopyUnavailable" BOOLEAN NOT NULL DEFAULT true,
    "allowProvisionalBillBeforeFinalization" BOOLEAN NOT NULL DEFAULT true,
    "updatedByUserId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "CustomerDocumentPolicy_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "CustomerDocumentPolicy_businessId_key"
ON "CustomerDocumentPolicy"("businessId");

CREATE INDEX "CustomerDocumentPolicy_businessId_idx"
ON "CustomerDocumentPolicy"("businessId");

CREATE INDEX "CustomerDocumentPolicy_updatedAt_idx"
ON "CustomerDocumentPolicy"("updatedAt");

ALTER TABLE "CustomerDocumentPolicy"
ADD CONSTRAINT "CustomerDocumentPolicy_businessId_fkey"
FOREIGN KEY ("businessId")
REFERENCES "Business"("id")
ON DELETE CASCADE
ON UPDATE CASCADE;

COMMIT;
