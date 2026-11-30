-- Staff & Payroll COMP-B1
-- Organization masters + Leave + Holiday calendar authority.
-- Additive only. Does not alter certified Payroll calculation/posting tables.

CREATE TYPE "WorkforceMasterStatus" AS ENUM ('ACTIVE', 'INACTIVE');
CREATE TYPE "WorkforceLeaveRequestStatus" AS ENUM ('DRAFT', 'SUBMITTED', 'APPROVED', 'REJECTED', 'CANCELLED');

CREATE TABLE "WorkforceDepartment" (
    "id" TEXT NOT NULL,
    "businessId" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "status" "WorkforceMasterStatus" NOT NULL DEFAULT 'ACTIVE',
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "version" INTEGER NOT NULL DEFAULT 1,
    "createdByUserId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "WorkforceDepartment_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "WorkforceDesignation" (
    "id" TEXT NOT NULL,
    "businessId" TEXT NOT NULL,
    "departmentId" TEXT,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "status" "WorkforceMasterStatus" NOT NULL DEFAULT 'ACTIVE',
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "version" INTEGER NOT NULL DEFAULT 1,
    "createdByUserId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "WorkforceDesignation_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "WorkforceLeaveType" (
    "id" TEXT NOT NULL,
    "businessId" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "isPaid" BOOLEAN NOT NULL DEFAULT false,
    "entitlementDays" DECIMAL(8,2),
    "carryForwardAllowed" BOOLEAN NOT NULL DEFAULT false,
    "status" "WorkforceMasterStatus" NOT NULL DEFAULT 'ACTIVE',
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "version" INTEGER NOT NULL DEFAULT 1,
    "createdByUserId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "WorkforceLeaveType_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "WorkforceLeaveRequest" (
    "id" TEXT NOT NULL,
    "businessId" TEXT NOT NULL,
    "employeeId" TEXT NOT NULL,
    "leaveTypeId" TEXT NOT NULL,
    "outletId" TEXT,
    "startDate" TIMESTAMP(3) NOT NULL,
    "endDate" TIMESTAMP(3) NOT NULL,
    "requestedDays" DECIMAL(8,2) NOT NULL,
    "status" "WorkforceLeaveRequestStatus" NOT NULL DEFAULT 'DRAFT',
    "reason" TEXT NOT NULL,
    "submittedAt" TIMESTAMP(3),
    "submittedByUserId" TEXT,
    "approvedAt" TIMESTAMP(3),
    "approvedByUserId" TEXT,
    "rejectedAt" TIMESTAMP(3),
    "rejectedByUserId" TEXT,
    "cancelledAt" TIMESTAMP(3),
    "cancelledByUserId" TEXT,
    "decisionReason" TEXT,
    "makerCheckerOverride" BOOLEAN NOT NULL DEFAULT false,
    "makerCheckerOverrideReason" TEXT,
    "version" INTEGER NOT NULL DEFAULT 1,
    "createdByUserId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "WorkforceLeaveRequest_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "WorkforceHoliday" (
    "id" TEXT NOT NULL,
    "businessId" TEXT NOT NULL,
    "outletId" TEXT,
    "holidayDate" TIMESTAMP(3) NOT NULL,
    "name" TEXT NOT NULL,
    "note" TEXT,
    "status" "WorkforceMasterStatus" NOT NULL DEFAULT 'ACTIVE',
    "version" INTEGER NOT NULL DEFAULT 1,
    "createdByUserId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "WorkforceHoliday_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "WorkforceDepartment_businessId_code_key" ON "WorkforceDepartment"("businessId", "code");
CREATE UNIQUE INDEX "WorkforceDepartment_businessId_name_key" ON "WorkforceDepartment"("businessId", "name");
CREATE INDEX "WorkforceDepartment_businessId_status_sortOrder_idx" ON "WorkforceDepartment"("businessId", "status", "sortOrder");

CREATE UNIQUE INDEX "WorkforceDesignation_businessId_code_key" ON "WorkforceDesignation"("businessId", "code");
CREATE UNIQUE INDEX "WorkforceDesignation_businessId_name_key" ON "WorkforceDesignation"("businessId", "name");
CREATE INDEX "WorkforceDesignation_businessId_departmentId_status_sortOrder_idx" ON "WorkforceDesignation"("businessId", "departmentId", "status", "sortOrder");

CREATE UNIQUE INDEX "WorkforceLeaveType_businessId_code_key" ON "WorkforceLeaveType"("businessId", "code");
CREATE UNIQUE INDEX "WorkforceLeaveType_businessId_name_key" ON "WorkforceLeaveType"("businessId", "name");
CREATE INDEX "WorkforceLeaveType_businessId_status_sortOrder_idx" ON "WorkforceLeaveType"("businessId", "status", "sortOrder");

CREATE INDEX "WorkforceLeaveRequest_businessId_employeeId_startDate_endDate_idx" ON "WorkforceLeaveRequest"("businessId", "employeeId", "startDate", "endDate");
CREATE INDEX "WorkforceLeaveRequest_businessId_status_startDate_idx" ON "WorkforceLeaveRequest"("businessId", "status", "startDate");
CREATE INDEX "WorkforceLeaveRequest_businessId_leaveTypeId_status_idx" ON "WorkforceLeaveRequest"("businessId", "leaveTypeId", "status");
CREATE INDEX "WorkforceLeaveRequest_businessId_outletId_startDate_idx" ON "WorkforceLeaveRequest"("businessId", "outletId", "startDate");

CREATE INDEX "WorkforceHoliday_businessId_holidayDate_status_idx" ON "WorkforceHoliday"("businessId", "holidayDate", "status");
CREATE INDEX "WorkforceHoliday_businessId_outletId_holidayDate_idx" ON "WorkforceHoliday"("businessId", "outletId", "holidayDate");

ALTER TABLE "WorkforceDepartment"
  ADD CONSTRAINT "WorkforceDepartment_businessId_fkey"
  FOREIGN KEY ("businessId") REFERENCES "Business"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "WorkforceDesignation"
  ADD CONSTRAINT "WorkforceDesignation_businessId_fkey"
  FOREIGN KEY ("businessId") REFERENCES "Business"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "WorkforceDesignation"
  ADD CONSTRAINT "WorkforceDesignation_departmentId_fkey"
  FOREIGN KEY ("departmentId") REFERENCES "WorkforceDepartment"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "WorkforceLeaveType"
  ADD CONSTRAINT "WorkforceLeaveType_businessId_fkey"
  FOREIGN KEY ("businessId") REFERENCES "Business"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "WorkforceLeaveRequest"
  ADD CONSTRAINT "WorkforceLeaveRequest_businessId_fkey"
  FOREIGN KEY ("businessId") REFERENCES "Business"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "WorkforceLeaveRequest"
  ADD CONSTRAINT "WorkforceLeaveRequest_employeeId_fkey"
  FOREIGN KEY ("employeeId") REFERENCES "WorkforceEmployee"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "WorkforceLeaveRequest"
  ADD CONSTRAINT "WorkforceLeaveRequest_leaveTypeId_fkey"
  FOREIGN KEY ("leaveTypeId") REFERENCES "WorkforceLeaveType"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "WorkforceLeaveRequest"
  ADD CONSTRAINT "WorkforceLeaveRequest_outletId_fkey"
  FOREIGN KEY ("outletId") REFERENCES "Outlet"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "WorkforceHoliday"
  ADD CONSTRAINT "WorkforceHoliday_businessId_fkey"
  FOREIGN KEY ("businessId") REFERENCES "Business"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "WorkforceHoliday"
  ADD CONSTRAINT "WorkforceHoliday_outletId_fkey"
  FOREIGN KEY ("outletId") REFERENCES "Outlet"("id") ON DELETE SET NULL ON UPDATE CASCADE;
