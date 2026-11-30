-- CreateEnum
CREATE TYPE "HospitalityBusinessType" AS ENUM ('CAFE', 'RESTAURANT', 'BAR_LOUNGE', 'CLOUD_KITCHEN', 'HOTEL', 'HYBRID', 'OTHER');

-- CreateEnum
CREATE TYPE "PlatformModuleKey" AS ENUM ('CORE_DASHBOARD', 'OPERATIONS', 'POS', 'TABLES', 'TAKEAWAY', 'ORDERS', 'MENU', 'KOT_BOT', 'INVENTORY', 'PAYMENTS', 'LEDGER', 'BILL_ARCHIVE', 'IRD_FISCAL', 'REPORTS', 'SETTINGS', 'STAFF_ROLES', 'HOTEL_ROOMS', 'HOTEL_FOLIOS', 'HOUSEKEEPING', 'RESERVATIONS', 'CUSTOMER_CRM');

-- CreateEnum
CREATE TYPE "ModuleSettingSource" AS ENUM ('PRESET', 'SUBSCRIPTION', 'MANUAL', 'SYSTEM');

-- CreateEnum
CREATE TYPE "OutletType" AS ENUM ('RESTAURANT', 'CAFE', 'BAR', 'HOTEL', 'CLOUD_KITCHEN', 'STORE', 'WAREHOUSE', 'OTHER');

-- CreateEnum
CREATE TYPE "OutletStatus" AS ENUM ('ACTIVE', 'INACTIVE', 'ARCHIVED');

-- CreateEnum
CREATE TYPE "TerminalStatus" AS ENUM ('ACTIVE', 'INACTIVE', 'ARCHIVED');

-- AlterTable
ALTER TABLE "Business" ADD COLUMN     "businessType" "HospitalityBusinessType" NOT NULL DEFAULT 'RESTAURANT';

-- CreateTable
CREATE TABLE "BusinessModuleSetting" (
    "id" TEXT NOT NULL,
    "businessId" TEXT NOT NULL,
    "moduleKey" "PlatformModuleKey" NOT NULL,
    "isEnabled" BOOLEAN NOT NULL DEFAULT true,
    "source" "ModuleSettingSource" NOT NULL DEFAULT 'PRESET',
    "config" JSONB,
    "enabledAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "disabledAt" TIMESTAMP(3),
    "updatedByUserId" TEXT,
    "updatedByName" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "BusinessModuleSetting_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Outlet" (
    "id" TEXT NOT NULL,
    "businessId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "type" "OutletType" NOT NULL DEFAULT 'RESTAURANT',
    "status" "OutletStatus" NOT NULL DEFAULT 'ACTIVE',
    "address" TEXT,
    "phone" TEXT,
    "email" TEXT,
    "timezone" TEXT NOT NULL DEFAULT 'Asia/Kathmandu',
    "defaultCutoffTime" TEXT NOT NULL DEFAULT '04:00',
    "isDefault" BOOLEAN NOT NULL DEFAULT false,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Outlet_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "OutletModuleSetting" (
    "id" TEXT NOT NULL,
    "businessId" TEXT NOT NULL,
    "outletId" TEXT NOT NULL,
    "moduleKey" "PlatformModuleKey" NOT NULL,
    "isEnabled" BOOLEAN NOT NULL DEFAULT true,
    "source" "ModuleSettingSource" NOT NULL DEFAULT 'PRESET',
    "config" JSONB,
    "enabledAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "disabledAt" TIMESTAMP(3),
    "updatedByUserId" TEXT,
    "updatedByName" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "OutletModuleSetting_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Terminal" (
    "id" TEXT NOT NULL,
    "businessId" TEXT NOT NULL,
    "outletId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "terminalType" TEXT NOT NULL DEFAULT 'POS',
    "deviceCode" TEXT,
    "status" "TerminalStatus" NOT NULL DEFAULT 'ACTIVE',
    "isDefault" BOOLEAN NOT NULL DEFAULT false,
    "lastSeenAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Terminal_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "UserOutletAccess" (
    "id" TEXT NOT NULL,
    "businessId" TEXT NOT NULL,
    "outletId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "role" "UserRole",
    "permissions" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "isPrimary" BOOLEAN NOT NULL DEFAULT false,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "UserOutletAccess_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "BusinessModuleSetting_businessId_idx" ON "BusinessModuleSetting"("businessId");

-- CreateIndex
CREATE INDEX "BusinessModuleSetting_moduleKey_idx" ON "BusinessModuleSetting"("moduleKey");

-- CreateIndex
CREATE INDEX "BusinessModuleSetting_isEnabled_idx" ON "BusinessModuleSetting"("isEnabled");

-- CreateIndex
CREATE INDEX "BusinessModuleSetting_source_idx" ON "BusinessModuleSetting"("source");

-- CreateIndex
CREATE UNIQUE INDEX "BusinessModuleSetting_businessId_moduleKey_key" ON "BusinessModuleSetting"("businessId", "moduleKey");

-- CreateIndex
CREATE INDEX "Outlet_businessId_idx" ON "Outlet"("businessId");

-- CreateIndex
CREATE INDEX "Outlet_type_idx" ON "Outlet"("type");

-- CreateIndex
CREATE INDEX "Outlet_status_idx" ON "Outlet"("status");

-- CreateIndex
CREATE INDEX "Outlet_isDefault_idx" ON "Outlet"("isDefault");

-- CreateIndex
CREATE INDEX "Outlet_sortOrder_idx" ON "Outlet"("sortOrder");

-- CreateIndex
CREATE UNIQUE INDEX "Outlet_businessId_code_key" ON "Outlet"("businessId", "code");

-- CreateIndex
CREATE UNIQUE INDEX "Outlet_businessId_name_key" ON "Outlet"("businessId", "name");

-- CreateIndex
CREATE INDEX "OutletModuleSetting_businessId_idx" ON "OutletModuleSetting"("businessId");

-- CreateIndex
CREATE INDEX "OutletModuleSetting_outletId_idx" ON "OutletModuleSetting"("outletId");

-- CreateIndex
CREATE INDEX "OutletModuleSetting_moduleKey_idx" ON "OutletModuleSetting"("moduleKey");

-- CreateIndex
CREATE INDEX "OutletModuleSetting_isEnabled_idx" ON "OutletModuleSetting"("isEnabled");

-- CreateIndex
CREATE INDEX "OutletModuleSetting_source_idx" ON "OutletModuleSetting"("source");

-- CreateIndex
CREATE UNIQUE INDEX "OutletModuleSetting_outletId_moduleKey_key" ON "OutletModuleSetting"("outletId", "moduleKey");

-- CreateIndex
CREATE INDEX "Terminal_businessId_idx" ON "Terminal"("businessId");

-- CreateIndex
CREATE INDEX "Terminal_outletId_idx" ON "Terminal"("outletId");

-- CreateIndex
CREATE INDEX "Terminal_status_idx" ON "Terminal"("status");

-- CreateIndex
CREATE INDEX "Terminal_isDefault_idx" ON "Terminal"("isDefault");

-- CreateIndex
CREATE INDEX "Terminal_lastSeenAt_idx" ON "Terminal"("lastSeenAt");

-- CreateIndex
CREATE UNIQUE INDEX "Terminal_businessId_code_key" ON "Terminal"("businessId", "code");

-- CreateIndex
CREATE UNIQUE INDEX "Terminal_outletId_name_key" ON "Terminal"("outletId", "name");

-- CreateIndex
CREATE INDEX "UserOutletAccess_businessId_idx" ON "UserOutletAccess"("businessId");

-- CreateIndex
CREATE INDEX "UserOutletAccess_outletId_idx" ON "UserOutletAccess"("outletId");

-- CreateIndex
CREATE INDEX "UserOutletAccess_userId_idx" ON "UserOutletAccess"("userId");

-- CreateIndex
CREATE INDEX "UserOutletAccess_role_idx" ON "UserOutletAccess"("role");

-- CreateIndex
CREATE INDEX "UserOutletAccess_isPrimary_idx" ON "UserOutletAccess"("isPrimary");

-- CreateIndex
CREATE INDEX "UserOutletAccess_isActive_idx" ON "UserOutletAccess"("isActive");

-- CreateIndex
CREATE UNIQUE INDEX "UserOutletAccess_userId_outletId_key" ON "UserOutletAccess"("userId", "outletId");

-- AddForeignKey
ALTER TABLE "BusinessModuleSetting" ADD CONSTRAINT "BusinessModuleSetting_businessId_fkey" FOREIGN KEY ("businessId") REFERENCES "Business"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Outlet" ADD CONSTRAINT "Outlet_businessId_fkey" FOREIGN KEY ("businessId") REFERENCES "Business"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OutletModuleSetting" ADD CONSTRAINT "OutletModuleSetting_businessId_fkey" FOREIGN KEY ("businessId") REFERENCES "Business"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OutletModuleSetting" ADD CONSTRAINT "OutletModuleSetting_outletId_fkey" FOREIGN KEY ("outletId") REFERENCES "Outlet"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Terminal" ADD CONSTRAINT "Terminal_businessId_fkey" FOREIGN KEY ("businessId") REFERENCES "Business"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Terminal" ADD CONSTRAINT "Terminal_outletId_fkey" FOREIGN KEY ("outletId") REFERENCES "Outlet"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "UserOutletAccess" ADD CONSTRAINT "UserOutletAccess_businessId_fkey" FOREIGN KEY ("businessId") REFERENCES "Business"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "UserOutletAccess" ADD CONSTRAINT "UserOutletAccess_outletId_fkey" FOREIGN KEY ("outletId") REFERENCES "Outlet"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "UserOutletAccess" ADD CONSTRAINT "UserOutletAccess_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
