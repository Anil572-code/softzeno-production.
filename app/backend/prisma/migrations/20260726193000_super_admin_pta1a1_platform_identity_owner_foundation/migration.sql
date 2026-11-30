BEGIN;

-- PTA1A.1 — Platform identity and owner foundation.
-- Additive only: platform memberships, access events, command receipts,
-- eligible existing-platform-user backfill, tenant-boundary enforcement,
-- and final-owner database protection.

CREATE TYPE "PlatformStaffRole" AS ENUM (
  'PLATFORM_OWNER',
  'SUPER_ADMIN',
  'PLATFORM_ADMIN',
  'SALES_ADMIN',
  'SUPPORT_ADMIN',
  'FINANCE_ADMIN',
  'AUDITOR'
);

CREATE TYPE "PlatformStaffStatus" AS ENUM (
  'ACTIVE',
  'SUSPENDED',
  'ARCHIVED'
);

CREATE TYPE "PlatformAccessEventAction" AS ENUM (
  'MEMBERSHIP_BACKFILLED',
  'OWNER_BOOTSTRAPPED'
);

CREATE TABLE "PlatformStaffMembership" (
  "id" TEXT NOT NULL,
  "reference" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "role" "PlatformStaffRole" NOT NULL,
  "status" "PlatformStaffStatus" NOT NULL DEFAULT 'ACTIVE',
  "accessExpiresAt" TIMESTAMP(3),
  "securityVersion" INTEGER NOT NULL DEFAULT 1,
  "lastActiveAt" TIMESTAMP(3),
  "suspendedAt" TIMESTAMP(3),
  "suspendedByUserId" TEXT,
  "suspensionReason" TEXT,
  "archivedAt" TIMESTAMP(3),
  "archivedByUserId" TEXT,
  "archiveReason" TEXT,
  "version" INTEGER NOT NULL DEFAULT 1,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "PlatformStaffMembership_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "PlatformAccessEvent" (
  "id" TEXT NOT NULL,
  "action" "PlatformAccessEventAction" NOT NULL,
  "actorUserId" TEXT,
  "actorMembershipId" TEXT,
  "targetUserId" TEXT,
  "targetMembershipId" TEXT,
  "reason" TEXT,
  "beforeState" JSONB,
  "afterState" JSONB,
  "metadata" JSONB,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "PlatformAccessEvent_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "PlatformAccessCommandReceipt" (
  "id" TEXT NOT NULL,
  "idempotencyKey" TEXT NOT NULL,
  "requestFingerprint" TEXT NOT NULL,
  "action" TEXT NOT NULL,
  "actorUserId" TEXT,
  "targetUserId" TEXT,
  "targetMembershipId" TEXT,
  "response" JSONB NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "PlatformAccessCommandReceipt_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "PlatformStaffMembership_reference_key"
  ON "PlatformStaffMembership"("reference");
CREATE UNIQUE INDEX "PlatformStaffMembership_userId_key"
  ON "PlatformStaffMembership"("userId");
CREATE INDEX "PlatformStaffMembership_role_status_idx"
  ON "PlatformStaffMembership"("role", "status");
CREATE INDEX "PlatformStaffMembership_status_accessExpiresAt_idx"
  ON "PlatformStaffMembership"("status", "accessExpiresAt");
CREATE INDEX "PlatformStaffMembership_lastActiveAt_idx"
  ON "PlatformStaffMembership"("lastActiveAt");

CREATE INDEX "PlatformAccessEvent_actorUserId_createdAt_idx"
  ON "PlatformAccessEvent"("actorUserId", "createdAt");
CREATE INDEX "PlatformAccessEvent_actorMembershipId_createdAt_idx"
  ON "PlatformAccessEvent"("actorMembershipId", "createdAt");
CREATE INDEX "PlatformAccessEvent_targetUserId_createdAt_idx"
  ON "PlatformAccessEvent"("targetUserId", "createdAt");
CREATE INDEX "PlatformAccessEvent_targetMembershipId_createdAt_idx"
  ON "PlatformAccessEvent"("targetMembershipId", "createdAt");
CREATE INDEX "PlatformAccessEvent_action_createdAt_idx"
  ON "PlatformAccessEvent"("action", "createdAt");
CREATE INDEX "PlatformAccessEvent_createdAt_idx"
  ON "PlatformAccessEvent"("createdAt");

CREATE UNIQUE INDEX "PlatformAccessCommandReceipt_idempotencyKey_key"
  ON "PlatformAccessCommandReceipt"("idempotencyKey");
CREATE INDEX "PlatformAccessCommandReceipt_actorUserId_idx"
  ON "PlatformAccessCommandReceipt"("actorUserId");
CREATE INDEX "PlatformAccessCommandReceipt_targetUserId_idx"
  ON "PlatformAccessCommandReceipt"("targetUserId");
CREATE INDEX "PlatformAccessCommandReceipt_targetMembershipId_idx"
  ON "PlatformAccessCommandReceipt"("targetMembershipId");
CREATE INDEX "PlatformAccessCommandReceipt_action_idx"
  ON "PlatformAccessCommandReceipt"("action");
CREATE INDEX "PlatformAccessCommandReceipt_createdAt_idx"
  ON "PlatformAccessCommandReceipt"("createdAt");

ALTER TABLE "PlatformStaffMembership"
  ADD CONSTRAINT "PlatformStaffMembership_userId_fkey"
  FOREIGN KEY ("userId") REFERENCES "User"("id")
  ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "PlatformAccessEvent"
  ADD CONSTRAINT "PlatformAccessEvent_actorMembershipId_fkey"
  FOREIGN KEY ("actorMembershipId") REFERENCES "PlatformStaffMembership"("id")
  ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "PlatformAccessEvent"
  ADD CONSTRAINT "PlatformAccessEvent_targetMembershipId_fkey"
  FOREIGN KEY ("targetMembershipId") REFERENCES "PlatformStaffMembership"("id")
  ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "PlatformStaffMembership"
  ADD CONSTRAINT "PlatformStaffMembership_securityVersion_check"
  CHECK ("securityVersion" >= 1);

ALTER TABLE "PlatformStaffMembership"
  ADD CONSTRAINT "PlatformStaffMembership_version_check"
  CHECK ("version" >= 1);

ALTER TABLE "PlatformStaffMembership"
  ADD CONSTRAINT "PlatformStaffMembership_access_expiry_check"
  CHECK ("accessExpiresAt" IS NULL OR "accessExpiresAt" > "createdAt");

CREATE OR REPLACE FUNCTION "softzeno_validate_platform_membership_user"()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  user_business_id TEXT;
  user_role TEXT;
BEGIN
  SELECT "businessId", "role"::TEXT
  INTO user_business_id, user_role
  FROM "User"
  WHERE "id" = NEW."userId";

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Platform membership user does not exist.';
  END IF;

  IF user_business_id IS NOT NULL THEN
    RAISE EXCEPTION 'Tenant users cannot receive platform membership.';
  END IF;

  IF user_role NOT IN ('SUPER_ADMIN', 'SUPPORT_ADMIN', 'SALES_ADMIN') THEN
    RAISE EXCEPTION 'User role is not eligible for PTA1A.1 platform membership.';
  END IF;

  RETURN NEW;
END;
$$;

CREATE TRIGGER "PlatformStaffMembership_validate_user_trigger"
BEFORE INSERT OR UPDATE OF "userId"
ON "PlatformStaffMembership"
FOR EACH ROW
EXECUTE FUNCTION "softzeno_validate_platform_membership_user"();

CREATE OR REPLACE FUNCTION "softzeno_protect_final_platform_owner"()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  other_active_owner_count INTEGER;
  old_was_active_owner BOOLEAN;
  new_is_active_owner BOOLEAN;
BEGIN
  old_was_active_owner :=
    OLD."role" = 'PLATFORM_OWNER'
    AND OLD."status" = 'ACTIVE'
    AND (
      OLD."accessExpiresAt" IS NULL
      OR OLD."accessExpiresAt" > CURRENT_TIMESTAMP
    );

  IF TG_OP = 'DELETE' THEN
    new_is_active_owner := FALSE;
  ELSE
    new_is_active_owner :=
      NEW."role" = 'PLATFORM_OWNER'
      AND NEW."status" = 'ACTIVE'
      AND (
        NEW."accessExpiresAt" IS NULL
        OR NEW."accessExpiresAt" > CURRENT_TIMESTAMP
      );
  END IF;

  IF old_was_active_owner AND NOT new_is_active_owner THEN
    SELECT COUNT(*)
    INTO other_active_owner_count
    FROM "PlatformStaffMembership"
    WHERE "id" <> OLD."id"
      AND "role" = 'PLATFORM_OWNER'
      AND "status" = 'ACTIVE'
      AND (
        "accessExpiresAt" IS NULL
        OR "accessExpiresAt" > CURRENT_TIMESTAMP
      );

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

CREATE TRIGGER "PlatformStaffMembership_protect_final_owner_update_trigger"
BEFORE UPDATE OF "role", "status", "accessExpiresAt"
ON "PlatformStaffMembership"
FOR EACH ROW
EXECUTE FUNCTION "softzeno_protect_final_platform_owner"();

CREATE TRIGGER "PlatformStaffMembership_protect_final_owner_delete_trigger"
BEFORE DELETE
ON "PlatformStaffMembership"
FOR EACH ROW
EXECUTE FUNCTION "softzeno_protect_final_platform_owner"();

INSERT INTO "PlatformStaffMembership" (
  "id",
  "reference",
  "userId",
  "role",
  "status",
  "securityVersion",
  "version",
  "createdAt",
  "updatedAt"
)
SELECT
  'ptam_' || SUBSTRING(MD5("id" || ':PTA1A1') FROM 1 FOR 24),
  'PTM-' || UPPER(SUBSTRING(MD5("id" || ':PTA1A1-REFERENCE') FROM 1 FOR 12)),
  "id",
  CASE "role"::TEXT
    WHEN 'SUPER_ADMIN' THEN 'SUPER_ADMIN'::"PlatformStaffRole"
    WHEN 'SUPPORT_ADMIN' THEN 'SUPPORT_ADMIN'::"PlatformStaffRole"
    WHEN 'SALES_ADMIN' THEN 'SALES_ADMIN'::"PlatformStaffRole"
  END,
  CASE
    WHEN "status"::TEXT = 'SUSPENDED'
      THEN 'SUSPENDED'::"PlatformStaffStatus"
    ELSE 'ACTIVE'::"PlatformStaffStatus"
  END,
  1,
  1,
  CURRENT_TIMESTAMP,
  CURRENT_TIMESTAMP
FROM "User"
WHERE "businessId" IS NULL
  AND "role"::TEXT IN ('SUPER_ADMIN', 'SUPPORT_ADMIN', 'SALES_ADMIN')
ON CONFLICT ("userId") DO NOTHING;

INSERT INTO "PlatformAccessEvent" (
  "id",
  "action",
  "targetUserId",
  "targetMembershipId",
  "reason",
  "afterState",
  "metadata",
  "createdAt"
)
SELECT
  'ptae_' || SUBSTRING(MD5(m."id" || ':PTA1A1-BACKFILL-EVENT') FROM 1 FOR 24),
  'MEMBERSHIP_BACKFILLED'::"PlatformAccessEventAction",
  m."userId",
  m."id",
  'Existing eligible platform identity received an additive platform membership.',
  JSONB_BUILD_OBJECT(
    'membershipId', m."id",
    'reference', m."reference",
    'role', m."role",
    'status', m."status",
    'version', m."version"
  ),
  JSONB_BUILD_OBJECT(
    'migration', '20260726193000_super_admin_pta1a1_platform_identity_owner_foundation',
    'automaticOwnerSelection', FALSE,
    'tenantUserPromotion', FALSE
  ),
  CURRENT_TIMESTAMP
FROM "PlatformStaffMembership" m
WHERE NOT EXISTS (
  SELECT 1
  FROM "PlatformAccessEvent" e
  WHERE e."id" =
    'ptae_' || SUBSTRING(MD5(m."id" || ':PTA1A1-BACKFILL-EVENT') FROM 1 FOR 24)
);

COMMIT;
