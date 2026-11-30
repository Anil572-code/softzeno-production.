-- SoftZeno Super Admin SA2C: client lifecycle and access enforcement

CREATE TYPE "BusinessLifecycleStatus" AS ENUM ('DRAFT', 'ACTIVE', 'SUSPENDED', 'ARCHIVED');

ALTER TABLE "Business"
  ADD COLUMN "lifecycleStatus" "BusinessLifecycleStatus" NOT NULL DEFAULT 'DRAFT',
  ADD COLUMN "lifecycleVersion" INTEGER NOT NULL DEFAULT 1,
  ADD COLUMN "lifecycleChangedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  ADD COLUMN "lifecycleChangedByUserId" TEXT,
  ADD COLUMN "lifecycleReason" TEXT;

-- Existing clients that already have a usable owner, outlet, terminal and
-- current ACTIVE/TRIAL subscription are inferred as ACTIVE. Incomplete legacy
-- records remain DRAFT and must pass controlled onboarding/lifecycle review.
UPDATE "Business" AS business
SET
  "lifecycleStatus" = 'ACTIVE',
  "lifecycleReason" = 'Existing client inferred active during SA2C migration',
  "lifecycleChangedAt" = CURRENT_TIMESTAMP
WHERE
  EXISTS (
    SELECT 1
    FROM "User" AS owner
    WHERE owner."businessId" = business."id"
      AND owner."role" = 'OWNER'
      AND owner."status" IN ('ACTIVE', 'PENDING_PASSWORD_CHANGE')
  )
  AND EXISTS (
    SELECT 1
    FROM "Outlet" AS outlet
    WHERE outlet."businessId" = business."id"
      AND outlet."status" = 'ACTIVE'
  )
  AND EXISTS (
    SELECT 1
    FROM "Terminal" AS terminal
    WHERE terminal."businessId" = business."id"
      AND terminal."status" = 'ACTIVE'
  )
  AND EXISTS (
    SELECT 1
    FROM "Subscription" AS subscription
    WHERE subscription."businessId" = business."id"
      AND subscription."status" IN ('ACTIVE', 'TRIAL')
      AND subscription."startsAt" <= CURRENT_TIMESTAMP
      AND subscription."endsAt" > CURRENT_TIMESTAMP
  );

ALTER TABLE "Business"
  ADD CONSTRAINT "Business_lifecycleChangedByUserId_fkey"
  FOREIGN KEY ("lifecycleChangedByUserId") REFERENCES "User"("id")
  ON DELETE SET NULL ON UPDATE CASCADE;

CREATE TABLE "ClientLifecycleEvent" (
  "id" TEXT NOT NULL,
  "businessId" TEXT NOT NULL,
  "actorUserId" TEXT,
  "action" TEXT NOT NULL,
  "fromStatus" "BusinessLifecycleStatus" NOT NULL,
  "toStatus" "BusinessLifecycleStatus" NOT NULL,
  "versionBefore" INTEGER NOT NULL,
  "versionAfter" INTEGER NOT NULL,
  "reason" TEXT NOT NULL,
  "idempotencyKey" TEXT NOT NULL,
  "actorEmail" TEXT NOT NULL,
  "actorRole" TEXT NOT NULL,
  "beforeState" JSONB,
  "afterState" JSONB,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT "ClientLifecycleEvent_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "ClientLifecycleEvent_idempotencyKey_key"
  ON "ClientLifecycleEvent"("idempotencyKey");
CREATE INDEX "Business_lifecycleStatus_idx" ON "Business"("lifecycleStatus");
CREATE INDEX "Business_lifecycleChangedByUserId_idx" ON "Business"("lifecycleChangedByUserId");
CREATE INDEX "ClientLifecycleEvent_businessId_createdAt_idx" ON "ClientLifecycleEvent"("businessId", "createdAt");
CREATE INDEX "ClientLifecycleEvent_actorUserId_idx" ON "ClientLifecycleEvent"("actorUserId");
CREATE INDEX "ClientLifecycleEvent_fromStatus_idx" ON "ClientLifecycleEvent"("fromStatus");
CREATE INDEX "ClientLifecycleEvent_toStatus_idx" ON "ClientLifecycleEvent"("toStatus");
CREATE INDEX "ClientLifecycleEvent_createdAt_idx" ON "ClientLifecycleEvent"("createdAt");

ALTER TABLE "ClientLifecycleEvent"
  ADD CONSTRAINT "ClientLifecycleEvent_businessId_fkey"
  FOREIGN KEY ("businessId") REFERENCES "Business"("id")
  ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "ClientLifecycleEvent"
  ADD CONSTRAINT "ClientLifecycleEvent_actorUserId_fkey"
  FOREIGN KEY ("actorUserId") REFERENCES "User"("id")
  ON DELETE SET NULL ON UPDATE CASCADE;
