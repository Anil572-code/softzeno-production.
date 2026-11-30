-- SoftZeno Lane-A AEG3-A1
-- FOH Context Data & Authority Kernel
-- Additive only. Existing orders remain truthful: no guessed creator,
-- attendant, or historical cover count is backfilled.

BEGIN;

ALTER TABLE "Order"
  ADD COLUMN "coverCount" INTEGER,
  ADD COLUMN "createdByUserId" TEXT,
  ADD COLUMN "assignedAttendantUserId" TEXT;

CREATE INDEX "Order_createdByUserId_idx"
  ON "Order"("createdByUserId");

CREATE INDEX "Order_assignedAttendantUserId_idx"
  ON "Order"("assignedAttendantUserId");

ALTER TABLE "Order"
  ADD CONSTRAINT "Order_createdByUserId_fkey"
  FOREIGN KEY ("createdByUserId")
  REFERENCES "User"("id")
  ON DELETE SET NULL
  ON UPDATE CASCADE;

ALTER TABLE "Order"
  ADD CONSTRAINT "Order_assignedAttendantUserId_fkey"
  FOREIGN KEY ("assignedAttendantUserId")
  REFERENCES "User"("id")
  ON DELETE SET NULL
  ON UPDATE CASCADE;

COMMIT;
