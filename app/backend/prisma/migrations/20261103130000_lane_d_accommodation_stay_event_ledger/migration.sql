-- Accommodation R2: append-only reservation/stay transition evidence.
-- No guest PII is duplicated; no POS, billing, ledger or entitlement changes.
BEGIN;
CREATE TYPE "AccommodationStayEventType" AS ENUM ('RESERVED', 'CANCELLED', 'CHECKED_IN', 'CHECKED_OUT');
CREATE TABLE "AccommodationStayEvent" (
  "id" TEXT NOT NULL,
  "businessId" TEXT NOT NULL,
  "propertyId" TEXT NOT NULL,
  "reservationId" TEXT NOT NULL,
  "unitId" TEXT NOT NULL,
  "type" "AccommodationStayEventType" NOT NULL,
  "previousStatus" "AccommodationReservationStatus",
  "nextStatus" "AccommodationReservationStatus" NOT NULL,
  "actorUserId" TEXT NOT NULL,
  "occurredAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "AccommodationStayEvent_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "AccommodationStayEvent_actor_required" CHECK (length("actorUserId") > 0),
  CONSTRAINT "AccommodationStayEvent_reservationId_businessId_propertyId_fkey"
    FOREIGN KEY ("reservationId", "businessId", "propertyId")
    REFERENCES "AccommodationReservation"("id", "businessId", "propertyId") ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE INDEX "AccommodationStayEvent_businessId_propertyId_reservationId_occurredAt_idx"
  ON "AccommodationStayEvent"("businessId", "propertyId", "reservationId", "occurredAt");
CREATE INDEX "AccommodationStayEvent_businessId_propertyId_occurredAt_idx"
  ON "AccommodationStayEvent"("businessId", "propertyId", "occurredAt");
-- Ordinary application roles cannot erase or rewrite operational events.
CREATE FUNCTION "accommodation_stay_event_reject_mutation"() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'Accommodation stay events are append-only';
END;
$$ LANGUAGE plpgsql;
CREATE TRIGGER "AccommodationStayEvent_immutable"
BEFORE UPDATE OR DELETE ON "AccommodationStayEvent"
FOR EACH ROW EXECUTE FUNCTION "accommodation_stay_event_reject_mutation"();
COMMIT;
