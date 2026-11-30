-- Accommodation R5B2B: operational requests and append-only request history.
-- This migration intentionally contains no POS, billing, charges, or customer PII copies.
BEGIN;
CREATE TYPE "AccommodationGuestServiceCategory" AS ENUM ('TOWELS', 'LAUNDRY', 'AMENITIES', 'ROOM_ASSISTANCE', 'OTHER');
CREATE TYPE "AccommodationGuestServiceStatus" AS ENUM ('REQUESTED', 'ASSIGNED', 'IN_PROGRESS', 'COMPLETED', 'CANCELLED');
CREATE TYPE "AccommodationGuestServiceEventType" AS ENUM ('CREATED', 'CLAIMED', 'STARTED', 'COMPLETED', 'CANCELLED');
CREATE TABLE "AccommodationGuestServiceRequest" (
  "id" TEXT NOT NULL,
  "businessId" TEXT NOT NULL,
  "propertyId" TEXT NOT NULL,
  "unitId" TEXT NOT NULL,
  "reservationId" TEXT NOT NULL,
  "requestKey" TEXT NOT NULL,
  "category" "AccommodationGuestServiceCategory" NOT NULL,
  "description" TEXT NOT NULL,
  "status" "AccommodationGuestServiceStatus" NOT NULL DEFAULT 'REQUESTED',
  "assignedToUserId" TEXT,
  "createdByUserId" TEXT NOT NULL,
  "completedAt" TIMESTAMP(3),
  "cancelledAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "AccommodationGuestServiceRequest_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "AccommodationGuestServiceRequest_description_nonempty" CHECK (length(trim("description")) >= 3),
  CONSTRAINT "AccommodationGuestServiceRequest_actor_nonempty" CHECK (length("createdByUserId") > 0),
  CONSTRAINT "AGSReq_unit_fk" FOREIGN KEY ("unitId", "businessId", "propertyId") REFERENCES "AccommodationUnit"("id", "businessId", "propertyId") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "AGSReq_reservation_fk" FOREIGN KEY ("reservationId", "businessId", "propertyId") REFERENCES "AccommodationReservation"("id", "businessId", "propertyId") ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "AGSReq_id_tenant_key" ON "AccommodationGuestServiceRequest"("id", "businessId", "propertyId");
CREATE UNIQUE INDEX "AGSReq_request_key" ON "AccommodationGuestServiceRequest"("businessId", "propertyId", "requestKey");
CREATE INDEX "AGSReq_room_created_idx" ON "AccommodationGuestServiceRequest"("businessId", "propertyId", "unitId", "createdAt");
CREATE INDEX "AGSReq_status_idx" ON "AccommodationGuestServiceRequest"("businessId", "propertyId", "status");
CREATE TABLE "AccommodationGuestServiceEvent" (
  "id" TEXT NOT NULL,
  "businessId" TEXT NOT NULL,
  "propertyId" TEXT NOT NULL,
  "requestId" TEXT NOT NULL,
  "type" "AccommodationGuestServiceEventType" NOT NULL,
  "previousStatus" "AccommodationGuestServiceStatus",
  "nextStatus" "AccommodationGuestServiceStatus" NOT NULL,
  "actorUserId" TEXT NOT NULL,
  "note" TEXT,
  "occurredAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "AccommodationGuestServiceEvent_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "AccommodationGuestServiceEvent_actor_required" CHECK (length("actorUserId") > 0),
  CONSTRAINT "AGSReqEvent_request_fk" FOREIGN KEY ("requestId", "businessId", "propertyId") REFERENCES "AccommodationGuestServiceRequest"("id", "businessId", "propertyId") ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE INDEX "AGSReqEvent_request_time_idx" ON "AccommodationGuestServiceEvent"("businessId", "propertyId", "requestId", "occurredAt");
CREATE INDEX "AGSReqEvent_tenant_time_idx" ON "AccommodationGuestServiceEvent"("businessId", "propertyId", "occurredAt");
CREATE FUNCTION "accommodation_guest_service_event_reject_mutation"() RETURNS trigger AS $$
BEGIN RAISE EXCEPTION 'Guest service events are append-only'; END;
$$ LANGUAGE plpgsql;
CREATE TRIGGER "AccommodationGuestServiceEvent_immutable"
BEFORE UPDATE OR DELETE ON "AccommodationGuestServiceEvent"
FOR EACH ROW EXECUTE FUNCTION "accommodation_guest_service_event_reject_mutation"();
COMMIT;
