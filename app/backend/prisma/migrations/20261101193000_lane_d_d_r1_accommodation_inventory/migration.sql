-- D-R1 migration uses a PostgreSQL transaction to avoid partial DDL on errors.
BEGIN;
-- Lane-D D-R1: additive accommodation inventory foundation, no restaurant objects changed.
CREATE TABLE "AccommodationProperty" (
  "id" TEXT NOT NULL, "businessId" TEXT NOT NULL, "code" TEXT NOT NULL,
  "name" TEXT NOT NULL, "address" TEXT, "timezone" TEXT NOT NULL DEFAULT 'Asia/Kathmandu',
  "isActive" BOOLEAN NOT NULL DEFAULT true,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "AccommodationProperty_pkey" PRIMARY KEY ("id")
);
CREATE TABLE "AccommodationUnitType" (
  "id" TEXT NOT NULL, "businessId" TEXT NOT NULL, "propertyId" TEXT NOT NULL,
  "code" TEXT NOT NULL, "name" TEXT NOT NULL, "description" TEXT,
  "maxGuests" INTEGER NOT NULL, "baseRate" DECIMAL(12,2) NOT NULL,
  "currency" TEXT NOT NULL DEFAULT 'NPR', "isActive" BOOLEAN NOT NULL DEFAULT true,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "AccommodationUnitType_pkey" PRIMARY KEY ("id")
);
CREATE TABLE "AccommodationUnit" (
  "id" TEXT NOT NULL, "businessId" TEXT NOT NULL, "propertyId" TEXT NOT NULL,
  "unitTypeId" TEXT NOT NULL, "code" TEXT NOT NULL, "floor" TEXT,
  "description" TEXT, "isActive" BOOLEAN NOT NULL DEFAULT true,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "AccommodationUnit_pkey" PRIMARY KEY ("id")
);
CREATE TABLE "AccommodationUnitBlock" (
  "id" TEXT NOT NULL, "businessId" TEXT NOT NULL, "propertyId" TEXT NOT NULL,
  "unitId" TEXT NOT NULL, "startsAt" TIMESTAMP(3) NOT NULL,
  "endsAt" TIMESTAMP(3) NOT NULL, "reason" TEXT NOT NULL,
  "cancelledAt" TIMESTAMP(3), "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "AccommodationUnitBlock_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "AccommodationUnitBlock_valid_dates" CHECK ("startsAt" < "endsAt")
);
CREATE UNIQUE INDEX "AccommodationProperty_businessId_code_key" ON "AccommodationProperty"("businessId", "code");
CREATE UNIQUE INDEX "AccommodationProperty_id_businessId_key" ON "AccommodationProperty"("id", "businessId");
CREATE INDEX "AccommodationProperty_businessId_isActive_idx" ON "AccommodationProperty"("businessId", "isActive");
CREATE UNIQUE INDEX "AccommodationUnitType_propertyId_code_key" ON "AccommodationUnitType"("propertyId", "code");
CREATE UNIQUE INDEX "AccommodationUnitType_id_businessId_propertyId_key" ON "AccommodationUnitType"("id", "businessId", "propertyId");
CREATE INDEX "AccommodationUnitType_businessId_propertyId_isActive_idx" ON "AccommodationUnitType"("businessId", "propertyId", "isActive");
CREATE UNIQUE INDEX "AccommodationUnit_propertyId_code_key" ON "AccommodationUnit"("propertyId", "code");
CREATE UNIQUE INDEX "AccommodationUnit_id_businessId_propertyId_key" ON "AccommodationUnit"("id", "businessId", "propertyId");
CREATE INDEX "AccommodationUnit_businessId_propertyId_isActive_idx" ON "AccommodationUnit"("businessId", "propertyId", "isActive");
CREATE INDEX "AccommodationUnit_unitTypeId_idx" ON "AccommodationUnit"("unitTypeId");
CREATE INDEX "AccommodationUnitBlock_businessId_propertyId_idx" ON "AccommodationUnitBlock"("businessId", "propertyId");
CREATE INDEX "AccommodationUnitBlock_unitId_startsAt_endsAt_idx" ON "AccommodationUnitBlock"("unitId", "startsAt", "endsAt");
ALTER TABLE "AccommodationProperty" ADD CONSTRAINT "AccommodationProperty_businessId_fkey" FOREIGN KEY ("businessId") REFERENCES "Business"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "AccommodationUnitType" ADD CONSTRAINT "AccommodationUnitType_propertyId_businessId_fkey" FOREIGN KEY ("propertyId", "businessId") REFERENCES "AccommodationProperty"("id", "businessId") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "AccommodationUnit" ADD CONSTRAINT "AccommodationUnit_propertyId_businessId_fkey" FOREIGN KEY ("propertyId", "businessId") REFERENCES "AccommodationProperty"("id", "businessId") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "AccommodationUnit" ADD CONSTRAINT "AccommodationUnit_unitTypeId_businessId_propertyId_fkey" FOREIGN KEY ("unitTypeId", "businessId", "propertyId") REFERENCES "AccommodationUnitType"("id", "businessId", "propertyId") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "AccommodationUnitBlock" ADD CONSTRAINT "AccommodationUnitBlock_unitId_businessId_propertyId_fkey" FOREIGN KEY ("unitId", "businessId", "propertyId") REFERENCES "AccommodationUnit"("id", "businessId", "propertyId") ON DELETE RESTRICT ON UPDATE CASCADE;
COMMIT;
