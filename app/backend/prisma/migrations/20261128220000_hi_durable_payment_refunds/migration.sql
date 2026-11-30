-- HI-P4-D-R1B candidate only. DO NOT run this against the project database.
-- No backfill or modifications to existing receipts. Cross-row balances and
-- scope checks must be enforced by the transactional service before activation.
BEGIN;
CREATE TYPE "PaymentRefundState" AS ENUM ('REQUESTED','NEEDS_RECONCILIATION','CONFIRMED','FAILED');
CREATE TABLE "PaymentRefund" (
  "id" TEXT NOT NULL,
  "businessId" TEXT NOT NULL,
  "outletId" TEXT NOT NULL,
  "businessDayId" TEXT NOT NULL,
  "paymentReceiptId" TEXT NOT NULL,
  "requestKey" TEXT NOT NULL,
  "requestHash" TEXT NOT NULL,
  "reason" TEXT NOT NULL,
  "actorUserId" TEXT NOT NULL,
  "actorName" TEXT NOT NULL,
  "currency" TEXT NOT NULL DEFAULT 'NPR',
  "amount" DECIMAL(20,2) NOT NULL,
  "state" "PaymentRefundState" NOT NULL DEFAULT 'REQUESTED',
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  "confirmedAt" TIMESTAMP(3),
  CONSTRAINT "PaymentRefund_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "payment_refund_amount_check" CHECK ("amount" > 0 AND "currency" = 'NPR'),
  CONSTRAINT "payment_refund_request_check" CHECK (length(btrim("requestKey")) BETWEEN 1 AND 128 AND "requestHash" ~ '^[0-9a-fA-F]{64}$' AND length(btrim("reason")) BETWEEN 4 AND 500),
  CONSTRAINT "payment_refund_confirmed_check" CHECK (("state" = 'CONFIRMED') = ("confirmedAt" IS NOT NULL)),
  CONSTRAINT "PaymentRefund_businessId_fkey" FOREIGN KEY ("businessId") REFERENCES "Business"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "PaymentRefund_outletId_fkey" FOREIGN KEY ("outletId") REFERENCES "Outlet"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "PaymentRefund_businessDayId_fkey" FOREIGN KEY ("businessDayId") REFERENCES "BusinessDay"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "PaymentRefund_paymentReceiptId_fkey" FOREIGN KEY ("paymentReceiptId") REFERENCES "PaymentReceipt"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "PaymentRefund_businessId_requestKey_key" ON "PaymentRefund"("businessId", "requestKey");
CREATE INDEX "PaymentRefund_businessId_outletId_createdAt_idx" ON "PaymentRefund"("businessId", "outletId", "createdAt");
CREATE INDEX "PaymentRefund_paymentReceiptId_state_idx" ON "PaymentRefund"("paymentReceiptId", "state");
CREATE INDEX "PaymentRefund_businessDayId_state_idx" ON "PaymentRefund"("businessDayId", "state");
CREATE TABLE "PaymentRefundAllocation" (
  "id" TEXT NOT NULL,
  "refundId" TEXT NOT NULL,
  "allocationKey" TEXT NOT NULL,
  "paymentPartId" TEXT,
  "method" "PaymentMethod" NOT NULL,
  "amount" DECIMAL(20,2) NOT NULL,
  "cashSessionId" TEXT,
  "confirmationReference" TEXT,
  "confirmedAt" TIMESTAMP(3),
  CONSTRAINT "PaymentRefundAllocation_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "payment_refund_allocation_amount_check" CHECK ("amount" > 0 AND "method" NOT IN ('Credit','Mixed')),
  CONSTRAINT "payment_refund_allocation_cash_check" CHECK (("method" = 'Cash') = ("cashSessionId" IS NOT NULL)),
  CONSTRAINT "payment_refund_allocation_confirm_check" CHECK ("confirmedAt" IS NULL OR "method" = 'Cash' OR length(btrim(coalesce("confirmationReference", ''))) > 0),
  CONSTRAINT "PaymentRefundAllocation_refundId_fkey" FOREIGN KEY ("refundId") REFERENCES "PaymentRefund"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "PaymentRefundAllocation_paymentPartId_fkey" FOREIGN KEY ("paymentPartId") REFERENCES "PaymentPart"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "PaymentRefundAllocation_cashSessionId_fkey" FOREIGN KEY ("cashSessionId") REFERENCES "CashSession"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "PaymentRefundAllocation_refundId_allocationKey_key" ON "PaymentRefundAllocation"("refundId", "allocationKey");
CREATE INDEX "PaymentRefundAllocation_paymentPartId_idx" ON "PaymentRefundAllocation"("paymentPartId");
CREATE INDEX "PaymentRefundAllocation_cashSessionId_idx" ON "PaymentRefundAllocation"("cashSessionId");
COMMIT;
