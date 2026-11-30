-- CreateEnum
CREATE TYPE "ProductionTicketItemStatus" AS ENUM ('PENDING', 'IN_PROGRESS', 'COMPLETED', 'CANCEL_REQUESTED', 'CANCEL_CONFIRMED', 'CANCEL_REJECTED');

-- CreateEnum
CREATE TYPE "ProductionExceptionStatus" AS ENUM ('PENDING_FRONT_DESK', 'RESOLVED', 'REJECTED');

-- CreateEnum
CREATE TYPE "ProductionExceptionResolution" AS ENUM ('VOIDED', 'KEPT', 'REPLACED');

-- AlterTable
ALTER TABLE "ProductionTicketItem" ADD COLUMN     "cancelNote" TEXT,
ADD COLUMN     "cancelReason" TEXT,
ADD COLUMN     "cancelRequestedAt" TIMESTAMP(3),
ADD COLUMN     "cancelRequestedByUserId" TEXT,
ADD COLUMN     "cancelRequestedQty" INTEGER,
ADD COLUMN     "completedAt" TIMESTAMP(3),
ADD COLUMN     "completedByUserId" TEXT,
ADD COLUMN     "frontDeskResolution" "ProductionExceptionResolution",
ADD COLUMN     "frontDeskResolvedAt" TIMESTAMP(3),
ADD COLUMN     "frontDeskResolvedByUserId" TEXT,
ADD COLUMN     "startedAt" TIMESTAMP(3),
ADD COLUMN     "startedByUserId" TEXT,
ADD COLUMN     "status" "ProductionTicketItemStatus" NOT NULL DEFAULT 'PENDING',
ADD COLUMN     "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP;

-- CreateTable
CREATE TABLE "ProductionException" (
    "id" TEXT NOT NULL,
    "businessId" TEXT NOT NULL,
    "businessDayId" TEXT,
    "productionTicketId" TEXT NOT NULL,
    "productionTicketItemId" TEXT NOT NULL,
    "orderId" TEXT NOT NULL,
    "orderItemId" TEXT NOT NULL,
    "itemName" TEXT NOT NULL,
    "requestedQty" INTEGER NOT NULL,
    "reason" TEXT NOT NULL,
    "note" TEXT,
    "status" "ProductionExceptionStatus" NOT NULL DEFAULT 'PENDING_FRONT_DESK',
    "requestedByUserId" TEXT,
    "requestedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "resolvedByUserId" TEXT,
    "resolvedAt" TIMESTAMP(3),
    "resolutionType" "ProductionExceptionResolution",
    "resolutionNote" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ProductionException_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "ProductionException_businessId_idx" ON "ProductionException"("businessId");

-- CreateIndex
CREATE INDEX "ProductionException_businessDayId_idx" ON "ProductionException"("businessDayId");

-- CreateIndex
CREATE INDEX "ProductionException_productionTicketId_idx" ON "ProductionException"("productionTicketId");

-- CreateIndex
CREATE INDEX "ProductionException_productionTicketItemId_idx" ON "ProductionException"("productionTicketItemId");

-- CreateIndex
CREATE INDEX "ProductionException_orderId_idx" ON "ProductionException"("orderId");

-- CreateIndex
CREATE INDEX "ProductionException_orderItemId_idx" ON "ProductionException"("orderItemId");

-- CreateIndex
CREATE INDEX "ProductionException_status_idx" ON "ProductionException"("status");

-- CreateIndex
CREATE INDEX "ProductionException_requestedAt_idx" ON "ProductionException"("requestedAt");

-- CreateIndex
CREATE INDEX "ProductionException_resolvedAt_idx" ON "ProductionException"("resolvedAt");

-- CreateIndex
CREATE INDEX "ProductionTicketItem_status_idx" ON "ProductionTicketItem"("status");

-- CreateIndex
CREATE INDEX "ProductionTicketItem_startedAt_idx" ON "ProductionTicketItem"("startedAt");

-- CreateIndex
CREATE INDEX "ProductionTicketItem_completedAt_idx" ON "ProductionTicketItem"("completedAt");

-- CreateIndex
CREATE INDEX "ProductionTicketItem_cancelRequestedAt_idx" ON "ProductionTicketItem"("cancelRequestedAt");

-- CreateIndex
CREATE INDEX "ProductionTicketItem_frontDeskResolvedAt_idx" ON "ProductionTicketItem"("frontDeskResolvedAt");
