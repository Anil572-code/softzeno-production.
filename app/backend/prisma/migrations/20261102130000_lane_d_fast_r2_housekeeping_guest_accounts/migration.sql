-- FAST-R2: additive accommodation-owned tables only; no changes to restaurant billing.
BEGIN;
CREATE TYPE "AccommodationRoomCondition" AS ENUM ('DIRTY', 'CLEAN', 'INSPECTED');
CREATE TYPE "AccommodationHousekeepingTaskStatus" AS ENUM ('OPEN','IN_PROGRESS','DONE','CANCELLED');
CREATE TYPE "AccommodationGuestEntryKind" AS ENUM ('CHARGE','CREDIT');
CREATE TABLE "AccommodationHousekeepingState" (
 "unitId" TEXT NOT NULL, "businessId" TEXT NOT NULL, "propertyId" TEXT NOT NULL,
 "condition" "AccommodationRoomCondition" NOT NULL DEFAULT 'DIRTY',
 "changedByUserId" TEXT, "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
 CONSTRAINT "AccommodationHousekeepingState_pkey" PRIMARY KEY ("unitId"),
 CONSTRAINT "AccommodationHousekeepingState_unitId_businessId_propertyId_key" UNIQUE ("unitId","businessId","propertyId"),
 CONSTRAINT "AccommodationHousekeepingState_unitId_businessId_propertyId_fkey" FOREIGN KEY ("unitId","businessId","propertyId")
 REFERENCES "AccommodationUnit"("id","businessId","propertyId") ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE INDEX "AccommodationHousekeepingState_businessId_propertyId_idx" ON "AccommodationHousekeepingState"("businessId","propertyId");
CREATE TABLE "AccommodationHousekeepingTask" (
 "id" TEXT NOT NULL, "businessId" TEXT NOT NULL, "propertyId" TEXT NOT NULL, "unitId" TEXT NOT NULL,
 "description" TEXT NOT NULL, "assignedToUserId" TEXT, "status" "AccommodationHousekeepingTaskStatus" NOT NULL DEFAULT 'OPEN',
 "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP, "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
 "completedAt" TIMESTAMP(3), "createdByUserId" TEXT,
 CONSTRAINT "AccommodationHousekeepingTask_pkey" PRIMARY KEY("id"),
 CONSTRAINT "AccommodationHousekeepingTask_unitId_businessId_propertyId_fkey" FOREIGN KEY("unitId","businessId","propertyId")
 REFERENCES "AccommodationUnit"("id","businessId","propertyId") ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE INDEX "AccommodationHousekeepingTask_businessId_propertyId_status_idx" ON "AccommodationHousekeepingTask"("businessId","propertyId","status");
CREATE INDEX "AccommodationHousekeepingTask_unitId_createdAt_idx" ON "AccommodationHousekeepingTask"("unitId","createdAt");
ALTER TABLE "AccommodationReservation" ADD CONSTRAINT "AccommodationReservation_id_businessId_propertyId_key" UNIQUE("id","businessId","propertyId");
CREATE TABLE "AccommodationGuestAccount" (
 "id" TEXT NOT NULL, "businessId" TEXT NOT NULL, "propertyId" TEXT NOT NULL,
 "reservationId" TEXT NOT NULL, "currency" TEXT NOT NULL,
 "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP, "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
 CONSTRAINT "AccommodationGuestAccount_pkey" PRIMARY KEY("id"),
 CONSTRAINT "AccommodationGuestAccount_reservationId_key" UNIQUE("reservationId"),
 CONSTRAINT "AccommodationGuestAccount_reservationId_businessId_propertyId_key" UNIQUE("reservationId","businessId","propertyId"),
 CONSTRAINT "AccommodationGuestAccount_reservationId_businessId_propertyId_fkey" FOREIGN KEY("reservationId","businessId","propertyId")
 REFERENCES "AccommodationReservation"("id","businessId","propertyId") ON DELETE RESTRICT ON UPDATE CASCADE,
 CONSTRAINT "AccommodationGuestAccount_id_businessId_propertyId_key" UNIQUE("id","businessId","propertyId")
);
CREATE INDEX "AccommodationGuestAccount_businessId_propertyId_idx" ON "AccommodationGuestAccount"("businessId","propertyId");
CREATE TABLE "AccommodationGuestEntry" (
 "id" TEXT NOT NULL, "businessId" TEXT NOT NULL, "propertyId" TEXT NOT NULL, "accountId" TEXT NOT NULL,
 "kind" "AccommodationGuestEntryKind" NOT NULL, "amount" DECIMAL(14,2) NOT NULL,
 "description" TEXT NOT NULL, "requestKey" TEXT NOT NULL, "createdByUserId" TEXT,
 "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
 CONSTRAINT "AccommodationGuestEntry_pkey" PRIMARY KEY("id"),
 CONSTRAINT "AccommodationGuestEntry_positive_amount" CHECK("amount" > 0),
 CONSTRAINT "AccommodationGuestEntry_accountId_requestKey_key" UNIQUE("accountId","requestKey"),
 CONSTRAINT "AccommodationGuestEntry_accountId_businessId_propertyId_fkey" FOREIGN KEY("accountId","businessId","propertyId")
 REFERENCES "AccommodationGuestAccount"("id","businessId","propertyId") ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE INDEX "AccommodationGuestEntry_businessId_propertyId_createdAt_idx" ON "AccommodationGuestEntry"("businessId","propertyId","createdAt");
COMMIT;
