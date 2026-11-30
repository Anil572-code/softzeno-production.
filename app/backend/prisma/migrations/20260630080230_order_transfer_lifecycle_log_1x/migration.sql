-- CreateTable
CREATE TABLE "OrderLifecycleLog" (
    "id" TEXT NOT NULL,
    "businessId" TEXT NOT NULL,
    "orderId" TEXT NOT NULL,
    "action" TEXT NOT NULL,
    "fromTableId" TEXT,
    "toTableId" TEXT,
    "sourceOrderId" TEXT,
    "targetOrderId" TEXT,
    "reason" TEXT,
    "performedByUserId" TEXT,
    "metadata" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "OrderLifecycleLog_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "OrderLifecycleLog_businessId_idx" ON "OrderLifecycleLog"("businessId");

-- CreateIndex
CREATE INDEX "OrderLifecycleLog_orderId_idx" ON "OrderLifecycleLog"("orderId");

-- CreateIndex
CREATE INDEX "OrderLifecycleLog_action_idx" ON "OrderLifecycleLog"("action");

-- CreateIndex
CREATE INDEX "OrderLifecycleLog_fromTableId_idx" ON "OrderLifecycleLog"("fromTableId");

-- CreateIndex
CREATE INDEX "OrderLifecycleLog_toTableId_idx" ON "OrderLifecycleLog"("toTableId");

-- CreateIndex
CREATE INDEX "OrderLifecycleLog_performedByUserId_idx" ON "OrderLifecycleLog"("performedByUserId");

-- CreateIndex
CREATE INDEX "OrderLifecycleLog_createdAt_idx" ON "OrderLifecycleLog"("createdAt");
