-- FAST-R1: additive accommodation booking with database-level double-booking prevention.
-- This migration changes ONLY new accommodation objects; no restaurant or financial tables.
BEGIN;
CREATE EXTENSION IF NOT EXISTS btree_gist;
CREATE TYPE "AccommodationReservationStatus" AS ENUM ('CONFIRMED', 'CHECKED_IN', 'CHECKED_OUT', 'CANCELLED');
CREATE TABLE "AccommodationReservation" (
  "id" TEXT NOT NULL,
  "businessId" TEXT NOT NULL,
  "propertyId" TEXT NOT NULL,
  "unitId" TEXT NOT NULL,
  "arrivalDate" DATE NOT NULL,
  "departureDate" DATE NOT NULL,
  "guestName" TEXT NOT NULL,
  "guestPhone" TEXT,
  "guestEmail" TEXT,
  "guestCount" INTEGER NOT NULL,
  "notes" TEXT,
  "nightlyRate" DECIMAL(12,2) NOT NULL,
  "estimatedTotal" DECIMAL(14,2) NOT NULL,
  "currency" TEXT NOT NULL,
  "status" "AccommodationReservationStatus" NOT NULL DEFAULT 'CONFIRMED',
  "createdByUserId" TEXT,
  "checkedInAt" TIMESTAMP(3),
  "checkedOutAt" TIMESTAMP(3),
  "cancelledAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "AccommodationReservation_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "AccommodationReservation_dates_valid" CHECK ("arrivalDate" < "departureDate"),
  CONSTRAINT "AccommodationReservation_guest_valid" CHECK ("guestCount" >= 1),
  CONSTRAINT "AccommodationReservation_price_valid" CHECK ("nightlyRate" >= 0 AND "estimatedTotal" >= 0)
);
CREATE INDEX "AccommodationReservation_businessId_propertyId_arrivalDate_idx"
  ON "AccommodationReservation"("businessId", "propertyId", "arrivalDate");
CREATE INDEX "AccommodationReservation_unitId_status_idx"
  ON "AccommodationReservation"("unitId", "status");
ALTER TABLE "AccommodationReservation" ADD CONSTRAINT "AccommodationReservation_businessId_fkey"
 FOREIGN KEY ("businessId") REFERENCES "Business"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "AccommodationReservation" ADD CONSTRAINT "AccommodationReservation_propertyId_businessId_fkey"
 FOREIGN KEY ("propertyId", "businessId") REFERENCES "AccommodationProperty"("id", "businessId") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "AccommodationReservation" ADD CONSTRAINT "AccommodationReservation_unitId_businessId_propertyId_fkey"
 FOREIGN KEY ("unitId", "businessId", "propertyId") REFERENCES "AccommodationUnit"("id", "businessId", "propertyId") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "AccommodationReservation" ADD CONSTRAINT "AccommodationReservation_no_overlapping_active_room"
 EXCLUDE USING gist ("unitId" WITH =, daterange("arrivalDate", "departureDate", '[)') WITH &&)
 WHERE ("status" IN ('CONFIRMED', 'CHECKED_IN', 'CHECKED_OUT'));
COMMIT;
