-- PTA1C.1 — single platform authority and member profile evidence.
-- Additive and forward-only.

ALTER TYPE "PlatformAccessEventAction"
ADD VALUE IF NOT EXISTS 'MEMBER_PROFILE_UPDATED';

DO $$
DECLARE
  active_owner_count integer;
  non_archived_super_admin_count integer;
  pending_reserved_invitation_count integer;
BEGIN
  SELECT COUNT(*) INTO active_owner_count
  FROM "PlatformStaffMembership"
  WHERE "role" = 'PLATFORM_OWNER'::"PlatformStaffRole"
    AND "status" = 'ACTIVE'::"PlatformStaffStatus";

  IF active_owner_count <> 1 THEN
    RAISE EXCEPTION
      'PTA1C.1 requires exactly one active Platform Owner before enforcement. Found %.',
      active_owner_count;
  END IF;

  SELECT COUNT(*) INTO non_archived_super_admin_count
  FROM "PlatformStaffMembership"
  WHERE "role" = 'SUPER_ADMIN'::"PlatformStaffRole"
    AND "status" <> 'ARCHIVED'::"PlatformStaffStatus";

  IF non_archived_super_admin_count <> 0 THEN
    RAISE EXCEPTION
      'PTA1C.1 requires zero non-archived SUPER_ADMIN memberships. Found %.',
      non_archived_super_admin_count;
  END IF;

  SELECT COUNT(*) INTO pending_reserved_invitation_count
  FROM "PlatformStaffInvitation"
  WHERE "status" = 'PENDING'::"PlatformStaffInvitationStatus"
    AND "role" IN (
      'PLATFORM_OWNER'::"PlatformStaffRole",
      'SUPER_ADMIN'::"PlatformStaffRole"
    );

  IF pending_reserved_invitation_count <> 0 THEN
    RAISE EXCEPTION
      'PTA1C.1 requires zero pending Platform Owner or Super Admin invitations. Found %.',
      pending_reserved_invitation_count;
  END IF;
END $$;

CREATE UNIQUE INDEX IF NOT EXISTS
  "PlatformStaffMembership_single_active_owner_key"
ON "PlatformStaffMembership" ("role")
WHERE "role" = 'PLATFORM_OWNER'::"PlatformStaffRole"
  AND "status" = 'ACTIVE'::"PlatformStaffStatus";

CREATE OR REPLACE FUNCTION "enforce_single_platform_authority"()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF NEW."role" = 'SUPER_ADMIN'::"PlatformStaffRole" THEN
    RAISE EXCEPTION
      'SUPER_ADMIN is a reserved legacy role and cannot be assigned.';
  END IF;

  IF NEW."role" = 'PLATFORM_OWNER'::"PlatformStaffRole" THEN
    IF NEW."status" <> 'ACTIVE'::"PlatformStaffStatus" THEN
      RAISE EXCEPTION 'The Platform Owner must remain active.';
    END IF;

    IF NEW."accessExpiresAt" IS NOT NULL THEN
      RAISE EXCEPTION 'The Platform Owner cannot have an access expiry.';
    END IF;
  END IF;

  RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS
  "PlatformStaffMembership_single_authority_guard"
ON "PlatformStaffMembership";

CREATE TRIGGER "PlatformStaffMembership_single_authority_guard"
BEFORE INSERT OR UPDATE OF "role", "status", "accessExpiresAt"
ON "PlatformStaffMembership"
FOR EACH ROW
EXECUTE FUNCTION "enforce_single_platform_authority"();

CREATE OR REPLACE FUNCTION "enforce_assignable_platform_invitation_role"()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF NEW."role" IN (
    'PLATFORM_OWNER'::"PlatformStaffRole",
    'SUPER_ADMIN'::"PlatformStaffRole"
  ) THEN
    RAISE EXCEPTION
      'Platform Owner and Super Admin cannot be assigned through invitations.';
  END IF;

  RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS
  "PlatformStaffInvitation_assignable_role_guard"
ON "PlatformStaffInvitation";

CREATE TRIGGER "PlatformStaffInvitation_assignable_role_guard"
BEFORE INSERT OR UPDATE OF "role"
ON "PlatformStaffInvitation"
FOR EACH ROW
EXECUTE FUNCTION "enforce_assignable_platform_invitation_role"();
