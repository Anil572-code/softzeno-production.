-- R5C1: administrative hotel -> POS outlet routing configuration only.
-- Additive and nullable: existing hotels remain unconnected until an operator confirms mapping.
ALTER TABLE "AccommodationProperty" ADD COLUMN "posOutletId" TEXT;
CREATE INDEX "AccommodationProperty_posOutletId_idx" ON "AccommodationProperty"("posOutletId");
ALTER TABLE "AccommodationProperty" ADD CONSTRAINT "AccommodationProperty_posOutletId_fkey"
  FOREIGN KEY ("posOutletId") REFERENCES "Outlet"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TABLE "AccommodationPosOutletBindingEvent" (
  "id" TEXT NOT NULL,
  "businessId" TEXT NOT NULL,
  "propertyId" TEXT NOT NULL,
  "previousOutletId" TEXT,
  "nextOutletId" TEXT,
  "actorUserId" TEXT NOT NULL,
  "occurredAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "AccommodationPosOutletBindingEvent_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "AccPosOutletBinding_business_property_time_idx"
  ON "AccommodationPosOutletBindingEvent"("businessId", "propertyId", "occurredAt");
ALTER TABLE "AccommodationPosOutletBindingEvent"
  ADD CONSTRAINT "AccommodationPosOutletBindingEvent_propertyId_businessId_fkey"
  FOREIGN KEY ("propertyId", "businessId") REFERENCES "AccommodationProperty"("id", "businessId")
  ON DELETE RESTRICT ON UPDATE CASCADE;
