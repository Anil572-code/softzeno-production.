-- CreateTable
CREATE TABLE "PosOrderControlSetting" (
    "id" TEXT NOT NULL,
    "businessId" TEXT NOT NULL,
    "voidTimeLimitMinutes" INTEGER NOT NULL DEFAULT 60,
    "voidAllowedRoles" TEXT[] DEFAULT ARRAY['OWNER', 'MANAGER']::TEXT[],
    "voidAllowedUserIds" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "transferAllowedRoles" TEXT[] DEFAULT ARRAY['OWNER', 'MANAGER', 'CASHIER', 'WAITER']::TEXT[],
    "mergeAllowedRoles" TEXT[] DEFAULT ARRAY['OWNER', 'MANAGER', 'CASHIER']::TEXT[],
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PosOrderControlSetting_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "PosOrderControlSetting_businessId_key" ON "PosOrderControlSetting"("businessId");

-- CreateIndex
CREATE INDEX "PosOrderControlSetting_businessId_idx" ON "PosOrderControlSetting"("businessId");

-- AddForeignKey
ALTER TABLE "PosOrderControlSetting" ADD CONSTRAINT "PosOrderControlSetting_businessId_fkey" FOREIGN KEY ("businessId") REFERENCES "Business"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
