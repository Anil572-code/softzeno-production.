BEGIN;

-- PTA1B — Secure platform-staff invitations and member lifecycle.
-- Additive only: invitation records, invitation audit links and lifecycle actions.
-- No account, member or invitation is seeded by this migration.

ALTER TYPE "PlatformAccessEventAction"
  ADD VALUE IF NOT EXISTS 'MEMBER_INVITED';
ALTER TYPE "PlatformAccessEventAction"
  ADD VALUE IF NOT EXISTS 'INVITATION_REISSUED';
ALTER TYPE "PlatformAccessEventAction"
  ADD VALUE IF NOT EXISTS 'INVITATION_REVOKED';
ALTER TYPE "PlatformAccessEventAction"
  ADD VALUE IF NOT EXISTS 'INVITATION_ACCEPTED';
ALTER TYPE "PlatformAccessEventAction"
  ADD VALUE IF NOT EXISTS 'MEMBER_ROLE_CHANGED';
ALTER TYPE "PlatformAccessEventAction"
  ADD VALUE IF NOT EXISTS 'MEMBER_SUSPENDED';
ALTER TYPE "PlatformAccessEventAction"
  ADD VALUE IF NOT EXISTS 'MEMBER_RESTORED';
ALTER TYPE "PlatformAccessEventAction"
  ADD VALUE IF NOT EXISTS 'MEMBER_ARCHIVED';
ALTER TYPE "PlatformAccessEventAction"
  ADD VALUE IF NOT EXISTS 'MEMBER_ACCESS_EXPIRY_CHANGED';

CREATE TYPE "PlatformStaffInvitationStatus" AS ENUM (
  'PENDING',
  'ACCEPTED',
  'REVOKED',
  'EXPIRED'
);

CREATE TABLE "PlatformStaffInvitation" (
  "id" TEXT NOT NULL,
  "reference" TEXT NOT NULL,
  "email" TEXT NOT NULL,
  "normalizedEmail" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "role" "PlatformStaffRole" NOT NULL,
  "status" "PlatformStaffInvitationStatus" NOT NULL DEFAULT 'PENDING',
  "tokenHash" TEXT NOT NULL,
  "inviteNote" TEXT,
  "accessExpiresAt" TIMESTAMP(3),
  "expiresAt" TIMESTAMP(3) NOT NULL,
  "acceptedAt" TIMESTAMP(3),
  "acceptedUserId" TEXT,
  "acceptedMembershipId" TEXT,
  "revokedAt" TIMESTAMP(3),
  "revokedByUserId" TEXT,
  "revocationReason" TEXT,
  "createdByUserId" TEXT NOT NULL,
  "resendOfInvitationId" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "PlatformStaffInvitation_pkey" PRIMARY KEY ("id")
);

ALTER TABLE "PlatformAccessEvent"
  ADD COLUMN "invitationId" TEXT;

CREATE UNIQUE INDEX "PlatformStaffInvitation_reference_key"
  ON "PlatformStaffInvitation"("reference");
CREATE UNIQUE INDEX "PlatformStaffInvitation_tokenHash_key"
  ON "PlatformStaffInvitation"("tokenHash");
CREATE UNIQUE INDEX "PlatformStaffInvitation_acceptedMembershipId_key"
  ON "PlatformStaffInvitation"("acceptedMembershipId");

CREATE INDEX "PlatformStaffInvitation_normalizedEmail_status_idx"
  ON "PlatformStaffInvitation"("normalizedEmail", "status");
CREATE INDEX "PlatformStaffInvitation_role_status_idx"
  ON "PlatformStaffInvitation"("role", "status");
CREATE INDEX "PlatformStaffInvitation_expiresAt_idx"
  ON "PlatformStaffInvitation"("expiresAt");
CREATE INDEX "PlatformStaffInvitation_createdByUserId_idx"
  ON "PlatformStaffInvitation"("createdByUserId");
CREATE INDEX "PlatformStaffInvitation_acceptedUserId_idx"
  ON "PlatformStaffInvitation"("acceptedUserId");
CREATE INDEX "PlatformStaffInvitation_resendOfInvitationId_idx"
  ON "PlatformStaffInvitation"("resendOfInvitationId");

CREATE UNIQUE INDEX "PlatformStaffInvitation_pending_email_key"
  ON "PlatformStaffInvitation"("normalizedEmail")
  WHERE "status" = 'PENDING';

CREATE INDEX "PlatformAccessEvent_invitationId_createdAt_idx"
  ON "PlatformAccessEvent"("invitationId", "createdAt");

ALTER TABLE "PlatformStaffInvitation"
  ADD CONSTRAINT "PlatformStaffInvitation_createdByUserId_fkey"
  FOREIGN KEY ("createdByUserId") REFERENCES "User"("id")
  ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "PlatformStaffInvitation"
  ADD CONSTRAINT "PlatformStaffInvitation_acceptedUserId_fkey"
  FOREIGN KEY ("acceptedUserId") REFERENCES "User"("id")
  ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "PlatformStaffInvitation"
  ADD CONSTRAINT "PlatformStaffInvitation_acceptedMembershipId_fkey"
  FOREIGN KEY ("acceptedMembershipId") REFERENCES "PlatformStaffMembership"("id")
  ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "PlatformStaffInvitation"
  ADD CONSTRAINT "PlatformStaffInvitation_resendOfInvitationId_fkey"
  FOREIGN KEY ("resendOfInvitationId") REFERENCES "PlatformStaffInvitation"("id")
  ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "PlatformAccessEvent"
  ADD CONSTRAINT "PlatformAccessEvent_invitationId_fkey"
  FOREIGN KEY ("invitationId") REFERENCES "PlatformStaffInvitation"("id")
  ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "PlatformStaffInvitation"
  ADD CONSTRAINT "PlatformStaffInvitation_expiry_check"
  CHECK ("expiresAt" > "createdAt");

ALTER TABLE "PlatformStaffInvitation"
  ADD CONSTRAINT "PlatformStaffInvitation_access_expiry_check"
  CHECK (
    "accessExpiresAt" IS NULL
    OR "accessExpiresAt" > "createdAt"
  );

ALTER TABLE "PlatformStaffInvitation"
  ADD CONSTRAINT "PlatformStaffInvitation_acceptance_shape_check"
  CHECK (
    ("status" <> 'ACCEPTED')
    OR (
      "acceptedAt" IS NOT NULL
      AND "acceptedUserId" IS NOT NULL
      AND "acceptedMembershipId" IS NOT NULL
    )
  );

ALTER TABLE "PlatformStaffInvitation"
  ADD CONSTRAINT "PlatformStaffInvitation_revocation_shape_check"
  CHECK (
    ("status" <> 'REVOKED')
    OR (
      "revokedAt" IS NOT NULL
      AND "revocationReason" IS NOT NULL
    )
  );

-- Harden the existing final-owner trigger so assigning any access-expiry date
-- to the final active owner is treated as removing final-owner protection.
CREATE OR REPLACE FUNCTION "softzeno_protect_final_platform_owner"()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  other_active_owner_count INTEGER;
  old_was_active_owner BOOLEAN;
  new_is_nonexpiring_active_owner BOOLEAN;
BEGIN
  old_was_active_owner :=
    OLD."role" = 'PLATFORM_OWNER'
    AND OLD."status" = 'ACTIVE'
    AND (
      OLD."accessExpiresAt" IS NULL
      OR OLD."accessExpiresAt" > CURRENT_TIMESTAMP
    );

  IF TG_OP = 'DELETE' THEN
    new_is_nonexpiring_active_owner := FALSE;
  ELSE
    new_is_nonexpiring_active_owner :=
      NEW."role" = 'PLATFORM_OWNER'
      AND NEW."status" = 'ACTIVE'
      AND NEW."accessExpiresAt" IS NULL;
  END IF;

  IF old_was_active_owner AND NOT new_is_nonexpiring_active_owner THEN
    SELECT COUNT(*)
    INTO other_active_owner_count
    FROM "PlatformStaffMembership"
    WHERE "id" <> OLD."id"
      AND "role" = 'PLATFORM_OWNER'
      AND "status" = 'ACTIVE'
      AND "accessExpiresAt" IS NULL;

    IF other_active_owner_count = 0 THEN
      RAISE EXCEPTION 'The final active Platform Owner cannot be removed.';
    END IF;
  END IF;

  IF TG_OP = 'DELETE' THEN
    RETURN OLD;
  END IF;

  RETURN NEW;
END;
$$;

COMMIT;
