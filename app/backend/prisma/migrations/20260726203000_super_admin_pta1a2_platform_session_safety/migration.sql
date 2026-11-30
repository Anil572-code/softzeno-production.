BEGIN;

-- PTA1A.2 — Server-side platform-session safety.
-- Additive only: durable platform sessions, durable failed-login state,
-- security-version validation and server-side revocation evidence.

ALTER TYPE "PlatformAccessEventAction" ADD VALUE IF NOT EXISTS 'LOGIN_FAILED';
ALTER TYPE "PlatformAccessEventAction" ADD VALUE IF NOT EXISTS 'LOGIN_LOCKED';
ALTER TYPE "PlatformAccessEventAction" ADD VALUE IF NOT EXISTS 'SESSION_CREATED';
ALTER TYPE "PlatformAccessEventAction" ADD VALUE IF NOT EXISTS 'SESSION_REVOKED';
ALTER TYPE "PlatformAccessEventAction" ADD VALUE IF NOT EXISTS 'ALL_SESSIONS_REVOKED';
ALTER TYPE "PlatformAccessEventAction" ADD VALUE IF NOT EXISTS 'PASSWORD_CHANGED';

CREATE TYPE "PlatformSessionStatus" AS ENUM (
  'ACTIVE',
  'REVOKED',
  'EXPIRED'
);

ALTER TABLE "PlatformStaffMembership"
  ADD COLUMN "failedLoginCount" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN "firstFailedLoginAt" TIMESTAMP(3),
  ADD COLUMN "lockedUntil" TIMESTAMP(3),
  ADD COLUMN "lastLoginAt" TIMESTAMP(3);

ALTER TABLE "PlatformAccessEvent"
  ADD COLUMN "sessionId" TEXT;

CREATE TABLE "PlatformSession" (
  "id" TEXT NOT NULL,
  "reference" TEXT NOT NULL,
  "sessionId" TEXT NOT NULL,
  "jwtId" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "membershipId" TEXT NOT NULL,
  "status" "PlatformSessionStatus" NOT NULL DEFAULT 'ACTIVE',
  "securityVersion" INTEGER NOT NULL,
  "userAgent" TEXT,
  "ipAddress" TEXT,
  "deviceLabel" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "expiresAt" TIMESTAMP(3) NOT NULL,
  "lastSeenAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "revokedAt" TIMESTAMP(3),
  "revokedByUserId" TEXT,
  "revocationReason" TEXT,
  CONSTRAINT "PlatformSession_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "PlatformSession_reference_key"
  ON "PlatformSession"("reference");
CREATE UNIQUE INDEX "PlatformSession_sessionId_key"
  ON "PlatformSession"("sessionId");
CREATE UNIQUE INDEX "PlatformSession_jwtId_key"
  ON "PlatformSession"("jwtId");
CREATE INDEX "PlatformSession_userId_status_idx"
  ON "PlatformSession"("userId", "status");
CREATE INDEX "PlatformSession_membershipId_status_idx"
  ON "PlatformSession"("membershipId", "status");
CREATE INDEX "PlatformSession_status_expiresAt_idx"
  ON "PlatformSession"("status", "expiresAt");
CREATE INDEX "PlatformSession_lastSeenAt_idx"
  ON "PlatformSession"("lastSeenAt");
CREATE INDEX "PlatformSession_createdAt_idx"
  ON "PlatformSession"("createdAt");

CREATE INDEX "PlatformStaffMembership_lockedUntil_idx"
  ON "PlatformStaffMembership"("lockedUntil");
CREATE INDEX "PlatformAccessEvent_sessionId_createdAt_idx"
  ON "PlatformAccessEvent"("sessionId", "createdAt");

ALTER TABLE "PlatformSession"
  ADD CONSTRAINT "PlatformSession_userId_fkey"
  FOREIGN KEY ("userId") REFERENCES "User"("id")
  ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "PlatformSession"
  ADD CONSTRAINT "PlatformSession_membershipId_fkey"
  FOREIGN KEY ("membershipId") REFERENCES "PlatformStaffMembership"("id")
  ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "PlatformAccessEvent"
  ADD CONSTRAINT "PlatformAccessEvent_sessionId_fkey"
  FOREIGN KEY ("sessionId") REFERENCES "PlatformSession"("id")
  ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "PlatformStaffMembership"
  ADD CONSTRAINT "PlatformStaffMembership_failedLoginCount_check"
  CHECK ("failedLoginCount" >= 0);

ALTER TABLE "PlatformSession"
  ADD CONSTRAINT "PlatformSession_securityVersion_check"
  CHECK ("securityVersion" >= 1);

ALTER TABLE "PlatformSession"
  ADD CONSTRAINT "PlatformSession_expiry_check"
  CHECK ("expiresAt" > "createdAt");

CREATE OR REPLACE FUNCTION "softzeno_validate_platform_session_identity"()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  membership_user_id TEXT;
  membership_status TEXT;
BEGIN
  SELECT "userId", "status"::TEXT
  INTO membership_user_id, membership_status
  FROM "PlatformStaffMembership"
  WHERE "id" = NEW."membershipId";

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Platform session membership does not exist.';
  END IF;

  IF membership_user_id <> NEW."userId" THEN
    RAISE EXCEPTION 'Platform session user does not match its membership.';
  END IF;

  IF membership_status <> 'ACTIVE' THEN
    RAISE EXCEPTION 'Platform session cannot be created for inactive access.';
  END IF;

  RETURN NEW;
END;
$$;

CREATE TRIGGER "PlatformSession_validate_identity_trigger"
BEFORE INSERT OR UPDATE OF "userId", "membershipId"
ON "PlatformSession"
FOR EACH ROW
EXECUTE FUNCTION "softzeno_validate_platform_session_identity"();

COMMIT;
