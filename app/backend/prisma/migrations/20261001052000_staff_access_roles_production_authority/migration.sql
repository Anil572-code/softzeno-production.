BEGIN;

CREATE TABLE "StaffAccessRole" (
    "id" TEXT NOT NULL,
    "businessId" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "baseRole" "UserRole" NOT NULL,
    "permissions" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "stationProfile" TEXT,
    "isSystem" BOOLEAN NOT NULL DEFAULT false,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdByUserId" TEXT,
    "createdByName" TEXT,
    "updatedByUserId" TEXT,
    "updatedByName" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "StaffAccessRole_pkey" PRIMARY KEY ("id")
);

ALTER TABLE "UserOutletAccess"
ADD COLUMN "staffAccessRoleId" TEXT;

CREATE UNIQUE INDEX "StaffAccessRole_businessId_code_key"
ON "StaffAccessRole"("businessId", "code");

CREATE UNIQUE INDEX "StaffAccessRole_businessId_name_key"
ON "StaffAccessRole"("businessId", "name");

CREATE INDEX "StaffAccessRole_businessId_idx"
ON "StaffAccessRole"("businessId");

CREATE INDEX "StaffAccessRole_baseRole_idx"
ON "StaffAccessRole"("baseRole");

CREATE INDEX "StaffAccessRole_isSystem_idx"
ON "StaffAccessRole"("isSystem");

CREATE INDEX "StaffAccessRole_isActive_idx"
ON "StaffAccessRole"("isActive");

CREATE INDEX "UserOutletAccess_staffAccessRoleId_idx"
ON "UserOutletAccess"("staffAccessRoleId");

ALTER TABLE "StaffAccessRole"
ADD CONSTRAINT "StaffAccessRole_businessId_fkey"
FOREIGN KEY ("businessId") REFERENCES "Business"("id")
ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "UserOutletAccess"
ADD CONSTRAINT "UserOutletAccess_staffAccessRoleId_fkey"
FOREIGN KEY ("staffAccessRoleId") REFERENCES "StaffAccessRole"("id")
ON DELETE SET NULL ON UPDATE CASCADE;

COMMIT;
