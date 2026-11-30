-- LA-R5-B2: separate short-lived, independently verified owner email challenges.
-- Additive-only. Do not silently delete or cascade client records.
BEGIN;

CREATE TABLE "ClientOwnerEmailChange" (
    "id" TEXT NOT NULL,
    "reference" TEXT NOT NULL,
    "businessId" TEXT NOT NULL,
    "ownerUserId" TEXT NOT NULL,
    "actorUserId" TEXT NOT NULL,
    "previousEmail" TEXT NOT NULL,
    "proposedEmail" TEXT NOT NULL,
    "oldProofHash" TEXT NOT NULL,
    "newProofHash" TEXT NOT NULL,
    "oldVerifiedAt" TIMESTAMP(3),
    "newVerifiedAt" TIMESTAMP(3),
    "oldFailures" INTEGER NOT NULL DEFAULT 0,
    "newFailures" INTEGER NOT NULL DEFAULT 0,
    "status" TEXT NOT NULL DEFAULT 'PENDING',
    "reason" TEXT NOT NULL,
    "ownerUpdatedAt" TIMESTAMP(3) NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "completedAt" TIMESTAMP(3),
    "cancelledAt" TIMESTAMP(3),
    CONSTRAINT "ClientOwnerEmailChange_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "ClientOwnerEmailChange_reference_key" ON "ClientOwnerEmailChange"("reference");
CREATE INDEX "ClientOwnerEmailChange_businessId_createdAt_idx" ON "ClientOwnerEmailChange"("businessId", "createdAt");
CREATE INDEX "ClientOwnerEmailChange_ownerUserId_status_expiresAt_idx" ON "ClientOwnerEmailChange"("ownerUserId", "status", "expiresAt");
CREATE INDEX "ClientOwnerEmailChange_actorUserId_createdAt_idx" ON "ClientOwnerEmailChange"("actorUserId", "createdAt");
CREATE INDEX "ClientOwnerEmailChange_status_expiresAt_idx" ON "ClientOwnerEmailChange"("status", "expiresAt");
ALTER TABLE "ClientOwnerEmailChange" ADD CONSTRAINT "ClientOwnerEmailChange_businessId_fkey"
  FOREIGN KEY ("businessId") REFERENCES "Business"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "ClientOwnerEmailChange" ADD CONSTRAINT "ClientOwnerEmailChange_ownerUserId_fkey"
  FOREIGN KEY ("ownerUserId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "ClientOwnerEmailChange" ADD CONSTRAINT "ClientOwnerEmailChange_actorUserId_fkey"
  FOREIGN KEY ("actorUserId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

COMMIT;
