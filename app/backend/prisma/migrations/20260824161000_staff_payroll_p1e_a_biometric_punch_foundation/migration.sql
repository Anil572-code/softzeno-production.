BEGIN;

CREATE TYPE "WorkforceAttendanceDeviceType" AS ENUM (
  'VIRTUAL',
  'BIOMETRIC_GATEWAY'
);

CREATE TYPE "WorkforceAttendanceDeviceStatus" AS ENUM (
  'ACTIVE',
  'INACTIVE'
);

CREATE TYPE "WorkforceBiometricMappingStatus" AS ENUM (
  'ACTIVE',
  'INACTIVE'
);

CREATE TYPE "WorkforceAttendancePunchDirection" AS ENUM (
  'IN',
  'OUT',
  'UNKNOWN'
);

CREATE TYPE "WorkforceAttendancePunchSource" AS ENUM (
  'VIRTUAL',
  'DEVICE_GATEWAY'
);

CREATE TYPE "WorkforceAttendancePunchResolution" AS ENUM (
  'MAPPED',
  'UNMAPPED',
  'DEVICE_INACTIVE',
  'MAPPING_INACTIVE',
  'EMPLOYEE_INACTIVE',
  'CLOCK_SKEW_EXCEEDED'
);

CREATE TABLE "WorkforceAttendanceDevice" (
  "id" TEXT NOT NULL,
  "businessId" TEXT NOT NULL,
  "outletId" TEXT,
  "code" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "type" "WorkforceAttendanceDeviceType" NOT NULL DEFAULT 'VIRTUAL',
  "status" "WorkforceAttendanceDeviceStatus" NOT NULL DEFAULT 'ACTIVE',
  "externalDeviceRef" TEXT,
  "clockSkewToleranceSeconds" INTEGER NOT NULL DEFAULT 300,
  "lastSeenAt" TIMESTAMP(3),
  "version" INTEGER NOT NULL DEFAULT 1,
  "createdByUserId" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,

  CONSTRAINT "WorkforceAttendanceDevice_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "WorkforceBiometricMapping" (
  "id" TEXT NOT NULL,
  "businessId" TEXT NOT NULL,
  "deviceId" TEXT NOT NULL,
  "employeeId" TEXT NOT NULL,
  "externalTemplateId" TEXT NOT NULL,
  "status" "WorkforceBiometricMappingStatus" NOT NULL DEFAULT 'ACTIVE',
  "version" INTEGER NOT NULL DEFAULT 1,
  "createdByUserId" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,

  CONSTRAINT "WorkforceBiometricMapping_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "WorkforceAttendancePunch" (
  "id" TEXT NOT NULL,
  "businessId" TEXT NOT NULL,
  "outletId" TEXT,
  "deviceId" TEXT NOT NULL,
  "mappingId" TEXT,
  "employeeId" TEXT,
  "externalEventId" TEXT NOT NULL,
  "externalTemplateId" TEXT,
  "direction" "WorkforceAttendancePunchDirection" NOT NULL,
  "source" "WorkforceAttendancePunchSource" NOT NULL,
  "resolution" "WorkforceAttendancePunchResolution" NOT NULL,
  "capturedAt" TIMESTAMP(3) NOT NULL,
  "receivedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "clockSkewSeconds" INTEGER NOT NULL DEFAULT 0,
  "payloadFingerprint" TEXT NOT NULL,
  "rawPayload" JSONB,
  "createdByUserId" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT "WorkforceAttendancePunch_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "WorkforceAttendanceDevice_businessId_code_key"
  ON "WorkforceAttendanceDevice"("businessId", "code");

CREATE INDEX "WorkforceAttendanceDevice_businessId_outletId_status_idx"
  ON "WorkforceAttendanceDevice"("businessId", "outletId", "status");

CREATE INDEX "WorkforceAttendanceDevice_businessId_type_status_idx"
  ON "WorkforceAttendanceDevice"("businessId", "type", "status");

CREATE INDEX "WorkforceAttendanceDevice_businessId_lastSeenAt_idx"
  ON "WorkforceAttendanceDevice"("businessId", "lastSeenAt");

CREATE UNIQUE INDEX "WorkforceBiometricMapping_businessId_deviceId_externalTemplateId_key"
  ON "WorkforceBiometricMapping"("businessId", "deviceId", "externalTemplateId");

CREATE UNIQUE INDEX "WorkforceBiometricMapping_businessId_deviceId_employeeId_key"
  ON "WorkforceBiometricMapping"("businessId", "deviceId", "employeeId");

CREATE INDEX "WorkforceBiometricMapping_businessId_employeeId_status_idx"
  ON "WorkforceBiometricMapping"("businessId", "employeeId", "status");

CREATE INDEX "WorkforceBiometricMapping_businessId_deviceId_status_idx"
  ON "WorkforceBiometricMapping"("businessId", "deviceId", "status");

CREATE UNIQUE INDEX "WorkforceAttendancePunch_businessId_deviceId_externalEventId_key"
  ON "WorkforceAttendancePunch"("businessId", "deviceId", "externalEventId");

CREATE INDEX "WorkforceAttendancePunch_businessId_outletId_capturedAt_idx"
  ON "WorkforceAttendancePunch"("businessId", "outletId", "capturedAt");

CREATE INDEX "WorkforceAttendancePunch_businessId_employeeId_capturedAt_idx"
  ON "WorkforceAttendancePunch"("businessId", "employeeId", "capturedAt");

CREATE INDEX "WorkforceAttendancePunch_businessId_deviceId_capturedAt_idx"
  ON "WorkforceAttendancePunch"("businessId", "deviceId", "capturedAt");

CREATE INDEX "WorkforceAttendancePunch_businessId_resolution_capturedAt_idx"
  ON "WorkforceAttendancePunch"("businessId", "resolution", "capturedAt");

ALTER TABLE "WorkforceAttendanceDevice"
  ADD CONSTRAINT "WorkforceAttendanceDevice_businessId_fkey"
  FOREIGN KEY ("businessId") REFERENCES "Business"("id")
  ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "WorkforceAttendanceDevice"
  ADD CONSTRAINT "WorkforceAttendanceDevice_outletId_fkey"
  FOREIGN KEY ("outletId") REFERENCES "Outlet"("id")
  ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "WorkforceBiometricMapping"
  ADD CONSTRAINT "WorkforceBiometricMapping_businessId_fkey"
  FOREIGN KEY ("businessId") REFERENCES "Business"("id")
  ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "WorkforceBiometricMapping"
  ADD CONSTRAINT "WorkforceBiometricMapping_deviceId_fkey"
  FOREIGN KEY ("deviceId") REFERENCES "WorkforceAttendanceDevice"("id")
  ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "WorkforceBiometricMapping"
  ADD CONSTRAINT "WorkforceBiometricMapping_employeeId_fkey"
  FOREIGN KEY ("employeeId") REFERENCES "WorkforceEmployee"("id")
  ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "WorkforceAttendancePunch"
  ADD CONSTRAINT "WorkforceAttendancePunch_businessId_fkey"
  FOREIGN KEY ("businessId") REFERENCES "Business"("id")
  ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "WorkforceAttendancePunch"
  ADD CONSTRAINT "WorkforceAttendancePunch_outletId_fkey"
  FOREIGN KEY ("outletId") REFERENCES "Outlet"("id")
  ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "WorkforceAttendancePunch"
  ADD CONSTRAINT "WorkforceAttendancePunch_deviceId_fkey"
  FOREIGN KEY ("deviceId") REFERENCES "WorkforceAttendanceDevice"("id")
  ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "WorkforceAttendancePunch"
  ADD CONSTRAINT "WorkforceAttendancePunch_mappingId_fkey"
  FOREIGN KEY ("mappingId") REFERENCES "WorkforceBiometricMapping"("id")
  ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "WorkforceAttendancePunch"
  ADD CONSTRAINT "WorkforceAttendancePunch_employeeId_fkey"
  FOREIGN KEY ("employeeId") REFERENCES "WorkforceEmployee"("id")
  ON DELETE SET NULL ON UPDATE CASCADE;

COMMIT;
