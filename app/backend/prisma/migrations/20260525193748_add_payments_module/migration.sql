-- CreateEnum
CREATE TYPE "PaymentMethod" AS ENUM ('Cash', 'QR', 'Card', 'Credit', 'Mixed');

-- CreateEnum
CREATE TYPE "PaymentSource" AS ENUM ('PosInvoice', 'LedgerCollection', 'SupplierPayment', 'StaffSettlement', 'Manual');

-- CreateEnum
CREATE TYPE "PaymentStatus" AS ENUM ('Pending', 'Completed', 'Voided', 'Refunded', 'PartiallySettled', 'Settled', 'Failed');

-- CreateEnum
CREATE TYPE "PaymentSettlementStatus" AS ENUM ('NotRequired', 'Pending', 'Processing', 'PartiallySettled', 'Settled', 'Failed', 'Disputed');

-- CreateEnum
CREATE TYPE "CashSessionStatus" AS ENUM ('Open', 'Closed');

-- CreateEnum
CREATE TYPE "CashMovementDirection" AS ENUM ('CashIn', 'CashOut');

-- CreateEnum
CREATE TYPE "PaymentAuditAction" AS ENUM ('PaymentCreated', 'PaymentSettled', 'PaymentRefunded', 'PaymentVoided', 'CashSessionOpened', 'CashSessionClosed', 'ReceiptReprinted');

-- CreateTable
CREATE TABLE "PaymentReceipt" (
    "id" TEXT NOT NULL,
    "businessId" TEXT NOT NULL,
    "orderId" TEXT,
    "taxInvoiceId" TEXT,
    "receiptNumber" TEXT NOT NULL,
    "source" "PaymentSource" NOT NULL,
    "sourceReference" TEXT NOT NULL,
    "accountId" TEXT,
    "accountName" TEXT,
    "method" "PaymentMethod" NOT NULL,
    "amount" DECIMAL(65,30) NOT NULL DEFAULT 0,
    "receivedAmount" DECIMAL(65,30),
    "changeReturn" DECIMAL(65,30),
    "referenceNumber" TEXT,
    "provider" TEXT,
    "bankName" TEXT,
    "terminalId" TEXT,
    "status" "PaymentStatus" NOT NULL DEFAULT 'Completed',
    "settlementStatus" "PaymentSettlementStatus" NOT NULL DEFAULT 'NotRequired',
    "receivedById" TEXT,
    "receivedByName" TEXT NOT NULL DEFAULT 'System',
    "receivedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "cashSessionId" TEXT,
    "settlementBatchId" TEXT,
    "settlementReference" TEXT,
    "settledAt" TIMESTAMP(3),
    "settledById" TEXT,
    "settledByName" TEXT,
    "settlementNote" TEXT,
    "voidReason" TEXT,
    "voidedById" TEXT,
    "voidedAt" TIMESTAMP(3),
    "refundReason" TEXT,
    "refundedById" TEXT,
    "refundedAt" TIMESTAMP(3),
    "refundedAmount" DECIMAL(65,30),
    "note" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PaymentReceipt_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PaymentPart" (
    "id" TEXT NOT NULL,
    "paymentReceiptId" TEXT NOT NULL,
    "method" "PaymentMethod" NOT NULL,
    "amount" DECIMAL(65,30) NOT NULL DEFAULT 0,
    "referenceNumber" TEXT,
    "provider" TEXT,
    "bankName" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PaymentPart_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CashSession" (
    "id" TEXT NOT NULL,
    "businessId" TEXT NOT NULL,
    "sessionNumber" TEXT NOT NULL,
    "status" "CashSessionStatus" NOT NULL DEFAULT 'Open',
    "terminalId" TEXT,
    "openingCash" DECIMAL(65,30) NOT NULL DEFAULT 0,
    "expectedCash" DECIMAL(65,30) NOT NULL DEFAULT 0,
    "countedCash" DECIMAL(65,30),
    "cashIn" DECIMAL(65,30) NOT NULL DEFAULT 0,
    "cashOut" DECIMAL(65,30) NOT NULL DEFAULT 0,
    "difference" DECIMAL(65,30),
    "openedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "closedAt" TIMESTAMP(3),
    "openedById" TEXT,
    "openedByName" TEXT,
    "closedById" TEXT,
    "closedByName" TEXT,
    "closeNote" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "CashSession_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CashMovement" (
    "id" TEXT NOT NULL,
    "businessId" TEXT NOT NULL,
    "cashSessionId" TEXT,
    "direction" "CashMovementDirection" NOT NULL,
    "source" "PaymentSource",
    "sourceReference" TEXT,
    "amount" DECIMAL(65,30) NOT NULL DEFAULT 0,
    "note" TEXT,
    "userId" TEXT,
    "userName" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CashMovement_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PaymentSettlementBatch" (
    "id" TEXT NOT NULL,
    "businessId" TEXT NOT NULL,
    "batchNumber" TEXT NOT NULL,
    "method" "PaymentMethod" NOT NULL,
    "bankName" TEXT,
    "settlementReference" TEXT NOT NULL,
    "totalAmount" DECIMAL(65,30) NOT NULL DEFAULT 0,
    "status" "PaymentSettlementStatus" NOT NULL DEFAULT 'Settled',
    "settledAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "settledById" TEXT,
    "settledByName" TEXT,
    "note" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PaymentSettlementBatch_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PaymentAuditLog" (
    "id" TEXT NOT NULL,
    "businessId" TEXT NOT NULL,
    "userId" TEXT,
    "userName" TEXT,
    "action" "PaymentAuditAction" NOT NULL,
    "entityType" TEXT NOT NULL,
    "entityId" TEXT NOT NULL,
    "reason" TEXT,
    "beforeData" JSONB,
    "afterData" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PaymentAuditLog_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "PaymentReceipt_businessId_idx" ON "PaymentReceipt"("businessId");

-- CreateIndex
CREATE INDEX "PaymentReceipt_orderId_idx" ON "PaymentReceipt"("orderId");

-- CreateIndex
CREATE INDEX "PaymentReceipt_taxInvoiceId_idx" ON "PaymentReceipt"("taxInvoiceId");

-- CreateIndex
CREATE INDEX "PaymentReceipt_cashSessionId_idx" ON "PaymentReceipt"("cashSessionId");

-- CreateIndex
CREATE INDEX "PaymentReceipt_settlementBatchId_idx" ON "PaymentReceipt"("settlementBatchId");

-- CreateIndex
CREATE INDEX "PaymentReceipt_source_idx" ON "PaymentReceipt"("source");

-- CreateIndex
CREATE INDEX "PaymentReceipt_method_idx" ON "PaymentReceipt"("method");

-- CreateIndex
CREATE INDEX "PaymentReceipt_status_idx" ON "PaymentReceipt"("status");

-- CreateIndex
CREATE INDEX "PaymentReceipt_settlementStatus_idx" ON "PaymentReceipt"("settlementStatus");

-- CreateIndex
CREATE INDEX "PaymentReceipt_receivedAt_idx" ON "PaymentReceipt"("receivedAt");

-- CreateIndex
CREATE UNIQUE INDEX "PaymentReceipt_businessId_receiptNumber_key" ON "PaymentReceipt"("businessId", "receiptNumber");

-- CreateIndex
CREATE INDEX "PaymentPart_paymentReceiptId_idx" ON "PaymentPart"("paymentReceiptId");

-- CreateIndex
CREATE INDEX "PaymentPart_method_idx" ON "PaymentPart"("method");

-- CreateIndex
CREATE INDEX "CashSession_businessId_idx" ON "CashSession"("businessId");

-- CreateIndex
CREATE INDEX "CashSession_status_idx" ON "CashSession"("status");

-- CreateIndex
CREATE INDEX "CashSession_terminalId_idx" ON "CashSession"("terminalId");

-- CreateIndex
CREATE INDEX "CashSession_openedAt_idx" ON "CashSession"("openedAt");

-- CreateIndex
CREATE INDEX "CashSession_closedAt_idx" ON "CashSession"("closedAt");

-- CreateIndex
CREATE UNIQUE INDEX "CashSession_businessId_sessionNumber_key" ON "CashSession"("businessId", "sessionNumber");

-- CreateIndex
CREATE INDEX "CashMovement_businessId_idx" ON "CashMovement"("businessId");

-- CreateIndex
CREATE INDEX "CashMovement_cashSessionId_idx" ON "CashMovement"("cashSessionId");

-- CreateIndex
CREATE INDEX "CashMovement_direction_idx" ON "CashMovement"("direction");

-- CreateIndex
CREATE INDEX "CashMovement_createdAt_idx" ON "CashMovement"("createdAt");

-- CreateIndex
CREATE INDEX "PaymentSettlementBatch_businessId_idx" ON "PaymentSettlementBatch"("businessId");

-- CreateIndex
CREATE INDEX "PaymentSettlementBatch_method_idx" ON "PaymentSettlementBatch"("method");

-- CreateIndex
CREATE INDEX "PaymentSettlementBatch_status_idx" ON "PaymentSettlementBatch"("status");

-- CreateIndex
CREATE INDEX "PaymentSettlementBatch_settledAt_idx" ON "PaymentSettlementBatch"("settledAt");

-- CreateIndex
CREATE UNIQUE INDEX "PaymentSettlementBatch_businessId_batchNumber_key" ON "PaymentSettlementBatch"("businessId", "batchNumber");

-- CreateIndex
CREATE INDEX "PaymentAuditLog_businessId_idx" ON "PaymentAuditLog"("businessId");

-- CreateIndex
CREATE INDEX "PaymentAuditLog_userId_idx" ON "PaymentAuditLog"("userId");

-- CreateIndex
CREATE INDEX "PaymentAuditLog_action_idx" ON "PaymentAuditLog"("action");

-- CreateIndex
CREATE INDEX "PaymentAuditLog_entityType_entityId_idx" ON "PaymentAuditLog"("entityType", "entityId");

-- CreateIndex
CREATE INDEX "PaymentAuditLog_createdAt_idx" ON "PaymentAuditLog"("createdAt");

-- AddForeignKey
ALTER TABLE "PaymentPart" ADD CONSTRAINT "PaymentPart_paymentReceiptId_fkey" FOREIGN KEY ("paymentReceiptId") REFERENCES "PaymentReceipt"("id") ON DELETE CASCADE ON UPDATE CASCADE;
