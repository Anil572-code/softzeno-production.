ALTER TYPE "PlatformModuleKey" ADD VALUE 'ASSETS';

CREATE TYPE "OperationalLocationType" AS ENUM (
  'PROPERTY',
  'BUILDING',
  'FLOOR',
  'ROOM',
  'FUNCTIONAL_AREA',
  'OFFICE',
  'KITCHEN',
  'LAUNDRY',
  'ENGINEERING_AREA',
  'STORAGE_AREA',
  'OTHER'
);

CREATE TYPE "OperationalLocationStatus" AS ENUM (
  'ACTIVE',
  'INACTIVE',
  'ARCHIVED'
);

CREATE TABLE "OperationalLocation" (
  "id" TEXT NOT NULL,
  "businessId" TEXT NOT NULL,
  "outletId" TEXT,
  "parentId" TEXT,
  "code" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "type" "OperationalLocationType" NOT NULL,
  "status" "OperationalLocationStatus" NOT NULL DEFAULT 'ACTIVE',
  "sortOrder" INTEGER NOT NULL DEFAULT 0,
  "description" TEXT,
  "createdById" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  "version" INTEGER NOT NULL DEFAULT 1,

  CONSTRAINT "OperationalLocation_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "OperationalLocationExternalLink" (
  "id" TEXT NOT NULL,
  "operationalLocationId" TEXT NOT NULL,
  "sourceModule" TEXT NOT NULL,
  "sourceEntityType" TEXT NOT NULL,
  "sourceEntityId" TEXT NOT NULL,
  "sourceVersion" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT "OperationalLocationExternalLink_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "OperationalLocation_businessId_code_key"
ON "OperationalLocation"("businessId", "code");

CREATE INDEX "OperationalLocation_businessId_idx"
ON "OperationalLocation"("businessId");

CREATE INDEX "OperationalLocation_outletId_idx"
ON "OperationalLocation"("outletId");

CREATE INDEX "OperationalLocation_parentId_idx"
ON "OperationalLocation"("parentId");

CREATE INDEX "OperationalLocation_type_idx"
ON "OperationalLocation"("type");

CREATE INDEX "OperationalLocation_status_idx"
ON "OperationalLocation"("status");

CREATE INDEX "OperationalLocation_sortOrder_idx"
ON "OperationalLocation"("sortOrder");

CREATE UNIQUE INDEX "OpLocationExternalLink_source_key"
ON "OperationalLocationExternalLink"(
  "sourceModule",
  "sourceEntityType",
  "sourceEntityId"
);

CREATE INDEX "OpLocationExternalLink_location_idx"
ON "OperationalLocationExternalLink"("operationalLocationId");

ALTER TABLE "OperationalLocation"
ADD CONSTRAINT "OperationalLocation_business_fkey"
FOREIGN KEY ("businessId")
REFERENCES "Business"("id")
ON DELETE CASCADE
ON UPDATE CASCADE;

ALTER TABLE "OperationalLocation"
ADD CONSTRAINT "OperationalLocation_outlet_fkey"
FOREIGN KEY ("outletId")
REFERENCES "Outlet"("id")
ON DELETE SET NULL
ON UPDATE CASCADE;

ALTER TABLE "OperationalLocation"
ADD CONSTRAINT "OperationalLocation_parent_fkey"
FOREIGN KEY ("parentId")
REFERENCES "OperationalLocation"("id")
ON DELETE RESTRICT
ON UPDATE CASCADE;

ALTER TABLE "OperationalLocationExternalLink"
ADD CONSTRAINT "OperationalLocationExternalLink_location_fkey"
FOREIGN KEY ("operationalLocationId")
REFERENCES "OperationalLocation"("id")
ON DELETE CASCADE
ON UPDATE CASCADE;
